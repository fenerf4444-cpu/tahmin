import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ALGORITHM_SETTINGS,
  Hippodrome,
  Horse,
  PastRace,
  PredictionSnapshot,
  Race,
} from '../types';
import {
  computeEngine2Confidence,
  evaluateEngine2Factors,
  runChronologicalEngine2Backtest,
  verifyStrictChronologicalPastRaces,
} from '../services/engine2';
import { runJointPlackettLuceMonteCarlo } from '../services/plackettLuceEngine';
import { scoreRaceHorses } from '../services/scoringEngine';
import {
  appendSnapshotOutcome,
  loadPredictionSnapshot,
  saveImmutablePredictionSnapshot,
} from '../services/localDb';
import {
  parseAltiliPayoutsFromHtml,
  parseAltiliPayoutsFromJson,
  parseTurkishTlAmount,
} from '../services/tjkService';
import { detectWinningCouponsForHippodrome } from '../services/winningCouponService';
import { buildHippodromeDashboard } from '../services/couponEngine';
import {
  computeCalibrationBenchmarkBundle,
  extractRaceFieldFeatureMatrix,
  sanitizeAndNormalizeAiCalibrationPatch,
} from '../services/calibrationService';
import { mergeGanyanBotCaches } from '../services/ganyanBotShareService';
import { analyzeHorsePastRaces } from '../services/pastRaceAnalysis';

function makePast(overrides: Partial<PastRace> = {}): PastRace {
  return {
    date: '10.11.2026',
    dateTimestamp: Date.UTC(2026, 10, 10),
    city: 'İstanbul',
    distance: 1400,
    surface: 'Kum',
    surfaceType: 'KUM',
    time: '1.26.40',
    timeSeconds: 86.4,
    speedPer100m: 6.17,
    position: 2,
    jockey: 'A.KAYA',
    weight: 58,
    equipment: 'DB SK',
    startGate: 3,
    ganyan: 4.5,
    group: 'Şartlı 4',
    raceClass: '4',
    handicap: 64,
    prize: '220.000',
    s20: 14,
    trackCondition: 'Normal',
    raceType: 'Şartlı 4',
    raceCode: 'R_PAST_1',
    raceRunnerCount: 8,
    ...overrides,
  };
}

function makeRunner(idx: number, overrides: Partial<Horse> = {}): Horse {
  return {
    id: String(10000 + idx),
    name: `AT_${idx}`,
    age: '4y k e',
    sex: 'Erkek',
    origin: 'KANEKO - MARE_X',
    breed: 'İngiliz',
    coatColor: 'doru',
    father: 'KANEKO',
    mother: 'MARE_X',
    broodmareSire: 'SRI PEKAN',
    jockey: idx % 2 === 0 ? 'G.KOCAKAYA' : 'H.KARATAŞ',
    trainer: `ANTRENOR_${idx}`,
    owner: `SAHIP_${idx}`,
    weight: 57,
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: String(idx),
    startGate: idx,
    handicap: 62,
    lastSix: '21K32K',
    lastSixClean: '2132',
    son20: 16,
    daysSinceLastRace: 16,
    equipment: 'DB SK',
    ganyan: 4.0 + idx * 0.8,
    agfPercentage: Math.max(4, 24 - idx * 2.5),
    agf2Percentage: Math.max(4, 24 - idx * 2.5),
    agfRank: idx,
    scratched: false,
    stablemate: false,
    predictionScore: 60,
    pastRaces: [makePast({ position: Math.min(8, idx) })],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 6,
        firsts: idx === 1 ? 3 : 1,
        seconds: 1,
        thirds: 1,
        fourths: 0,
        fifths: 0,
        earnings: '180.000',
        winRate: idx === 1 ? 50 : 16,
        placeRate: 66,
      },
    ],
    gallops: [
      {
        date: '02.12.2026',
        dateTimestamp: Date.UTC(2026, 11, 2),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'Ç',
        jockey: idx % 2 === 0 ? 'G.KOCAKAYA' : 'H.KARATAŞ',
        t1000: '1.03.5',
        t800: '0.50.1',
        t600: '0.37.2',
        t400: '0.24.4',
        pacePer200m: 12.2,
      },
    ],
    ...overrides,
  };
}

function makeRace(horses: Horse[], overrides: Partial<Race> = {}): Race {
  return {
    number: 1,
    code: '190001',
    time: '14:30',
    distance: '1400m',
    distanceMeters: 1400,
    surface: 'Kum',
    surfaceLabel: 'Kum: Normal',
    bestTime: '1.23.40',
    bestTimeDesc: 'Pist Rekoru',
    prizes: ['250.000', '100.000', '50.000'],
    type: 'Şartlı 4',
    groupInfo: '4 Yaşlı İngilizler',
    breed: 'İngiliz',
    raceDate: '2026-12-04',
    horses,
    agfOdds: Object.fromEntries(horses.map((h) => [h.startNumber, h.agfPercentage])),
    ...overrides,
  };
}

// 1. Strict AGF / Ganyan Isolation in Model A & Engine 2.0 Factors
test('Engine 2.0 Test 1: Model A and all 16 Engine 2.0 factors are strictly invariant to AGF & Ganyan mutations', () => {
  const horses = [1, 2, 3, 4, 5, 6].map((i) => makeRunner(i));
  const baseRace = makeRace(horses);

  const baseBundles = horses.map((h) =>
    evaluateEngine2Factors({
      horse: h,
      race: baseRace,
      hippodromeCity: 'İstanbul',
      raceBreed: 'İngiliz',
    })
  );
  const scoredBase = scoreRaceHorses(baseRace, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261204',
  });

  // Dramatically invert market pool / AGF / Ganyan
  const mutatedHorses = horses.map((h, i) => ({
    ...h,
    agfPercentage: i === 5 ? 62 : 7,
    agf2Percentage: i === 5 ? 61 : 7,
    agfRank: i === 5 ? 1 : i + 2,
    ganyan: i === 5 ? 1.25 : 28.0,
    pastRaces: h.pastRaces.map((p) => ({ ...p, ganyan: 99.9, agfPct: 80, agfRank: 1 })),
  }));
  const mutatedRace = makeRace(mutatedHorses, {
    agfOdds: Object.fromEntries(mutatedHorses.map((h) => [h.startNumber, h.agfPercentage])),
  });

  const mutatedBundles = mutatedHorses.map((h) =>
    evaluateEngine2Factors({
      horse: h,
      race: mutatedRace,
      hippodromeCity: 'İstanbul',
      raceBreed: 'İngiliz',
    })
  );
  const scoredMutated = scoreRaceHorses(mutatedRace, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261204',
  });

  for (let i = 0; i < horses.length; i++) {
    assert.equal(baseBundles[i].factors.length, 16);
    assert.deepEqual(
      mutatedBundles[i].factors.map((f) => f.normalizedScore),
      baseBundles[i].factors.map((f) => f.normalizedScore),
      `Engine 2.0 factors for runner ${i + 1} must be bitwise invariant to AGF/Ganyan`
    );
    assert.equal(
      scoredMutated.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      scoredBase.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      `Model A fundamentalWinProbPct for runner ${i + 1} must be untouched by AGF/Ganyan`
    );
  }
});

// 2. Missing Data Nullability & raceSon800 Non-Leakage Guard
test('Engine 2.0 Test 2: Missing gallops/pedigree return null and raceSon800 is guarded as RACE_LEVEL_UNVERIFIED', () => {
  const unverifiedHorse = makeRunner(1, {
    father: '',
    mother: '',
    broodmareSire: '',
    gallops: [],
    pastRaces: [
      makePast({
        timeSeconds: null,
        speedPer100m: null,
        raceSon800: '0.49.20-0.49.80',
        son800: '0.49.20-0.49.80',
      }),
    ],
  });
  const peer = makeRunner(2);
  const race = makeRace([unverifiedHorse, peer]);

  const evalRes = evaluateEngine2Factors({
    horse: unverifiedHorse,
    race,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });

  assert.equal(evalRes.validation.son800Scope, 'RACE_LEVEL_UNVERIFIED');
  const speed = evalRes.factors.find((f) => f.key === 'speedRating');
  const trackwork = evalRes.factors.find((f) => f.key === 'trackwork');
  const pedigree = evalRes.factors.find((f) => f.key === 'pedigree');

  assert.ok(speed && speed.normalizedScore === null && speed.isMissing);
  assert.ok(trackwork && trackwork.normalizedScore === null && trackwork.isMissing);
  assert.ok(pedigree && pedigree.normalizedScore === null && pedigree.isMissing);
});

// 3. Probability Simplex Conservation & Monotonicity (Win <= Top2 <= Top3 <= Top4)
test('Engine 2.0 Test 3: Plackett-Luce Monte Carlo conserves simplex totals and monotonic Win <= Top2 <= Top3 <= Top4', () => {
  const inputs = [1, 2, 3, 4, 5, 6, 7].map((i) => ({
    horseId: `h_${i}`,
    startNumber: String(i),
    mu: 2.2 - i * 0.35,
    sigma: 0.45 + (i % 3) * 0.12,
    paceBeta: (i - 4) * 0.1,
    expectedSec: 84 + i * 0.4,
  }));

  const mc = runJointPlackettLuceMonteCarlo(inputs, {
    raceId: '20261204_ist_R1',
    modelVersion: 'engine2_test',
    iterations: 3000,
  });

  const rows = Array.from(mc.byHorseId.values());
  const sumWin = rows.reduce((s, r) => s + r.winProbPct, 0);
  const sumTop2 = rows.reduce((s, r) => s + (r.top2ProbPct ?? 0), 0);
  const sumTop3 = rows.reduce((s, r) => s + r.top3ProbPct, 0);

  assert.ok(Math.abs(sumWin - 100) < 0.2, `Expected sum(winProbPct)=100, got ${sumWin}`);
  assert.ok(Math.abs(sumTop2 - 200) < 0.5, `Expected sum(top2ProbPct)=200, got ${sumTop2}`);
  assert.ok(Math.abs(sumTop3 - 300) < 0.8, `Expected sum(top3ProbPct)=300, got ${sumTop3}`);

  for (const r of rows) {
    const p2 = r.top2ProbPct ?? -1;
    assert.ok(
      r.winProbPct <= p2 && p2 <= r.top3ProbPct && r.top3ProbPct <= r.top4ProbPct,
      `Monotonicity violated for runner: win=${r.winProbPct}, top2=${p2}, top3=${r.top3ProbPct}, top4=${r.top4ProbPct}`
    );
  }
});

// 4. Independent Confidence Engine & Immutable PredictionSnapshot Freeze
test('Engine 2.0 Test 4: Confidence detects AGF divergence and PredictionSnapshot remains immutable post-freeze', async () => {
  const h = makeRunner(1);
  const race = makeRace([h, makeRunner(2)]);
  const bundle = evaluateEngine2Factors({
    horse: h,
    race,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });

  const conf = computeEngine2Confidence({
    factors: bundle.factors,
    validation: bundle.validation,
    fundamentalWinProbPct: 36.0,
    impliedWinProbPct: 12.0,
    hasMarketPool: true,
  });

  assert.ok(conf.confidenceScore >= 0 && conf.confidenceScore <= 100);
  assert.equal(conf.hasHighDivergenceWarning, true);
  assert.equal(conf.agfDivergencePct, 24.0);

  const snapId = `20261204_test_immutable_${Date.now()}`;
  const initialSnap: PredictionSnapshot = {
    snapshotId: snapId,
    raceId: snapId,
    raceDate: '20261204',
    hippoKey: 'istanbul',
    raceNumber: 1,
    cutoffUtc: '2026-12-04T11:30:00Z',
    createdAtUtc: '2026-12-04T11:00:00Z',
    ingestMode: 'LIVE',
    modelVersion: 'engine2_v1',
    modelHash: 'mh_1',
    rosterHash: 'rh_1',
    featureHash: 'fh_1',
    sourceHashes: ['sh_1'],
    seed: 1907,
    frozenRunners: [
      {
        horseId: '10001',
        startNumber: '1',
        name: 'AT_1',
        breed: 'İngiliz',
        pWin: 36,
        pTop2: 58,
        pTop3: 74,
        pTop4: 85,
        pFundamental: 36,
        pMarket: 12,
        expectedRank: 1.8,
        rankCI: [1, 4],
        dataQuality: 'A',
        v1LegacyScore: 82,
      },
    ],
  };

  const firstSave = await saveImmutablePredictionSnapshot(initialSnap);
  assert.equal(firstSave.saved, true);

  // Attempt to overwrite frozenRunners -> MUST be rejected (saved: false)
  const tamperedSnap: PredictionSnapshot = {
    ...initialSnap,
    frozenRunners: [{ ...initialSnap.frozenRunners[0], pWin: 99, name: 'HACKED' }],
  };
  const secondSave = await saveImmutablePredictionSnapshot(tamperedSnap);
  assert.equal(secondSave.saved, false);
  assert.equal(secondSave.snapshot.frozenRunners[0].pWin, 36);

  // Appending official outcome preserves frozenRunners and only resolves outcome once
  const resolved = await appendSnapshotOutcome(snapId, {
    resolvedAtUtc: '2026-12-04T12:00:00Z',
    officialRanksByHorseId: { '10001': 1 },
    winnerHorseId: '10001',
  });
  assert.ok(resolved?.outcomeResolution?.winnerHorseId === '10001');
  const reloaded = await loadPredictionSnapshot(snapId);
  assert.equal(reloaded?.frozenRunners[0].name, 'AT_1');
});

// 5. Chronological Leakage Rejection & Cold-Start Honest Research Status
test('Engine 2.0 Test 5: Chronological backtester blocks future leakage and reports honest research_only under 60 races', () => {
  assert.throws(
    () =>
      verifyStrictChronologicalPastRaces('2026-12-04', [
        makePast({ date: '04.12.2026', dateTimestamp: Date.UTC(2026, 11, 4) }),
      ]),
    /FUTURE_LEAKAGE_DETECTED/
  );

  const samples = [1, 2, 3, 4, 5, 6].map((dayIdx) => {
    const dayStr = `202611${String(10 + dayIdx).padStart(2, '0')}`;
    const runners = [1, 2, 3, 4].map((rIdx) =>
      makeRunner(rIdx, {
        pastRaces: [
          makePast({
            date: `0${dayIdx}.11.2026`,
            dateTimestamp: Date.UTC(2026, 10, dayIdx),
          }),
        ],
        predictionScore: 80 - rIdx * 10,
        officialResult: {
          rank: rIdx,
          time: '1.26.00',
          margin: '',
          ganyan: rIdx === 1 ? 3.2 : 8.5,
        },
      })
    );
    return {
      raceDate: dayStr,
      hippoKey: 'istanbul',
      race: makeRace(runners, { raceDate: dayStr, hasOfficialResults: true }),
    };
  });

  const bt = runChronologicalEngine2Backtest(samples);
  assert.equal(bt.calibrationStatus, 'research_only');
  assert.equal(bt.minSamplesThreshold, 60);
  // Strictly out-of-sample walk-forward: first warm-up train slice is never evaluated as test
  assert.ok(bt.totalRaces > 0 && bt.totalRaces < samples.length && bt.folds.length >= 2);
  assert.ok(bt.leakageCheckedCount > 0);
  assert.ok(Number.isFinite(bt.brierScore) && Number.isFinite(bt.logLoss) && Number.isFinite(bt.ecePct));
  assert.ok(Number.isFinite(bt.flatWinRoiPct) && Number.isFinite(bt.maxDrawdownPct));
});

// 6. Official Altili Ganyan Payout Extraction & Tutan Kuponlar (>= 20261204)
test('Engine 2.0 Test 6: Altili Ganyan payouts parse accurately and Tutan Kuponlar only captures >= 20261204', () => {
  assert.equal(parseTurkishTlAmount('14.520,85 TL'), 14520.85);
  assert.equal(parseTurkishTlAmount('185.400,00 ₺'), 185400);

  const jsonPayouts = parseAltiliPayoutsFromJson(
    {
      ikramiyeler: [
        { BAHIS: "1. 6'LI GANYAN", IKRAMIYE: '12.450,50', KAZANAN_ADET: '4' },
        { BAHIS: "2. 6'LI GANYAN", IKRAMIYE: '48.910,25', KAZANAN_ADET: '2' },
      ],
    },
    8
  );
  assert.equal(jsonPayouts?.first?.amountTl, 12450.5);
  assert.equal(jsonPayouts?.second?.amountTl, 48910.25);

  const htmlPayouts = parseAltiliPayoutsFromHtml(
    `<table><tr><td>6'lı Ganyan</td><td>93.120,40 TL</td></tr></table>`,
    6
  );
  assert.equal(htmlPayouts?.first?.amountTl, 93120.4);

  // Build a 6-race hippodrome where the #1 top-scored runner wins every race (guaranteeing all templates hit 6/6)
  const races: Race[] = [1, 2, 3, 4, 5, 6].map((rNum) => {
    const runners = [1, 2, 3, 4, 5].map((hIdx) =>
      makeRunner(hIdx, {
        id: `${rNum}00${hIdx}`,
        predictionScore: hIdx === 1 ? 92 : 55 - hIdx * 4,
        agfPercentage: hIdx === 1 ? 35 : 15,
        ganyan: hIdx === 1 ? 2.4 : 9.0,
        officialResult: {
          rank: hIdx,
          time: '1.25.10',
          margin: '',
          ganyan: hIdx === 1 ? 2.4 : 9.0,
        },
      })
    );
    const scored = scoreRaceHorses(
      makeRace(runners, { number: rNum, code: `190${rNum}`, hasOfficialResults: true }),
      'İstanbul',
      DEFAULT_ALGORITHM_SETTINGS,
      { monteCarloIterations: 0, referenceDateYmd: '20261204' }
    );
    // Ensure winner #1 stays ranked #1 on predictionScore as well
    return {
      ...scored,
      hasOfficialResults: true,
      horses: scored.horses.map((h) => ({
        ...h,
        officialResult: {
          rank: h.startNumber === '1' ? 1 : Number(h.startNumber),
          time: '1.25.10',
          margin: '',
          ganyan: h.startNumber === '1' ? 2.4 : 9.0,
        },
      })),
    };
  });

  // Sort each race's horses so the #1 scored runner is the winner for deterministic template inclusion
  const alignedRaces = races.map((r) => {
    const topScored = [...r.horses].sort((a, b) => b.predictionScore - a.predictionScore)[0];
    return {
      ...r,
      horses: r.horses.map((h) => ({
        ...h,
        officialResult: {
          rank: h.id === topScored.id ? 1 : 2,
          time: '1.25.10',
          margin: '',
          ganyan: h.id === topScored.id ? 2.8 : 8.0,
        },
      })),
    };
  });

  const pastHippo: Hippodrome = {
    key: 'istanbul',
    code: '1',
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    date: '20261203',
    races: alignedRaces,
    altiliPayouts: { first: { window: 'first', label: "6'lı Ganyan", amountTl: 25000 } },
  };
  assert.equal(detectWinningCouponsForHippodrome(pastHippo, 1.25).length, 0);

  const todayHippo: Hippodrome = {
    ...pastHippo,
    date: '20261204',
    altiliPayouts: { first: { window: 'first', label: "6'lı Ganyan", amountTl: 64250.75 } },
  };
  const captured = detectWinningCouponsForHippodrome(todayHippo, 1.25, 'admin_user');
  assert.ok(captured.length >= 1, 'Expected at least one winning Altili template when top pick wins all 6 legs');
  assert.equal(captured[0].dateStr, '20261204');
  assert.equal(captured[0].payoutTl, 64250.75);
  assert.equal(captured[0].legs.length, 6);
});

// 7. City x Surface x Breed x Distance-Band Two-Sided Standardization + 45+ Day Cycle Uplift in Engine 2.0
test('Engine 2.0 Test 7: Speed factor differentiates above vs below standard and recentForm rewards 45+ day cycle', () => {
  const fastOnStandard = makeRunner(1, {
    pastRaces: [
      makePast({
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1400,
        timeSeconds: 82.8,
        speedPer100m: 5.91,
        position: 2,
      }),
    ],
  });
  const slowOnStandard = makeRunner(2, {
    pastRaces: [
      makePast({
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1400,
        timeSeconds: 88.2,
        speedPer100m: 6.30,
        position: 4,
      }),
    ],
  });
  const post45Peak = makeRunner(3, {
    daysSinceLastRace: 16,
    pastRaces: [
      makePast({
        date: '18.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        position: 1,
      }),
      makePast({
        date: '01.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 1),
        position: 5,
      }),
      makePast({
        date: '10.09.2026',
        dateTimestamp: Date.UTC(2026, 8, 10),
        position: 4,
      }),
    ],
  });
  const steadyPeer = makeRunner(4, {
    daysSinceLastRace: 16,
    pastRaces: [
      makePast({
        date: '18.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        position: 1,
      }),
      makePast({
        date: '01.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 1),
        position: 5,
      }),
      makePast({
        date: '15.10.2026',
        dateTimestamp: Date.UTC(2026, 9, 15),
        position: 4,
      }),
    ],
  });

  const synthRace = makeRace([fastOnStandard, slowOnStandard, post45Peak, steadyPeer], {
    surface: 'Sentetik',
    surfaceLabel: 'Sentetik: Normal',
    distance: '1400m',
    distanceMeters: 1400,
  });

  const fastEval = evaluateEngine2Factors({
    horse: fastOnStandard,
    race: synthRace,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });
  const slowEval = evaluateEngine2Factors({
    horse: slowOnStandard,
    race: synthRace,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });
  const fastSpeed = fastEval.factors.find((f) => f.key === 'speedRating');
  const slowSpeed = slowEval.factors.find((f) => f.key === 'speedRating');
  assert.ok(
    fastSpeed?.normalizedScore && slowSpeed?.normalizedScore && fastSpeed.normalizedScore > slowSpeed.normalizedScore + 8,
    `Expected fast standard runner (${fastSpeed?.normalizedScore}) to clearly outscore slow runner (${slowSpeed?.normalizedScore})`
  );

  const post45Eval = evaluateEngine2Factors({
    horse: post45Peak,
    race: synthRace,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });
  const steadyEval = evaluateEngine2Factors({
    horse: steadyPeer,
    race: synthRace,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
  });
  const formPeak = post45Eval.factors.find((f) => f.key === 'recentForm');
  const formSteady = steadyEval.factors.find((f) => f.key === 'recentForm');
  assert.ok(
    formPeak?.normalizedScore && formSteady?.normalizedScore && formPeak.normalizedScore > formSteady.normalizedScore,
    `Expected POST_45 cycle runner (${formPeak?.normalizedScore}) to beat matched non-break peer (${formSteady?.normalizedScore})`
  );
});

// 8. Coupon Engine Tactical Guidance & Ganyan Invariance
test('Engine 2.0 Test 8: Dashboard emits Sağlam Banko and compact Favorite+Surprise tags while invariant to Ganyan', () => {
  const buildCard = (ganyanMult: number): Hippodrome => {
    const races: Race[] = [1, 2, 3, 4, 5, 6].map((rNum) => {
      const runners = [1, 2, 3, 4, 5, 6].map((hIdx) => {
        const isBankoLeg = rNum === 1;
        const isStandout = isBankoLeg && hIdx === 1;
        const isCloseSecond = !isBankoLeg && hIdx === 2;
        const isQualSurp = !isBankoLeg && hIdx === 4;
        const score = isStandout
          ? 90
          : hIdx === 1
            ? 74
            : isCloseSecond
              ? 72
              : isQualSurp
                ? 68
                : 54 - hIdx * 2;
        const wp = isStandout ? 46 : hIdx === 1 ? 26 : isCloseSecond ? 24 : isQualSurp ? 18 : 6;
        return makeRunner(hIdx, {
          id: `${rNum}0${hIdx}`,
          agfPercentage: isStandout ? 44 : hIdx === 1 ? 30 : isCloseSecond ? 24 : isQualSurp ? 7 : 8,
          agf2Percentage: isStandout ? 44 : hIdx === 1 ? 30 : isCloseSecond ? 24 : isQualSurp ? 7 : 8,
          agfRank: hIdx,
          ganyan: (hIdx === 1 ? 2.1 : 12.5) * ganyanMult,
          predictionScore: score,
          scoreBreakdown: {
            total: score,
            isHistoryEnriched: true,
            confidence: 'Yüksek',
            factors: [],
            insights: [],
            runningStyle: 'Takipçi',
            estimatedPacePer100m: 6.1,
            winProbPct: wp,
            top3ProbPct: 75,
            dataQualityGrade: 'A',
            uncertaintyLevel: 'Düşük',
            modelDisagreement: 12,
            surpriseIndex: isQualSurp ? 64 : 15,
            modelVsMarketEdgePct: isQualSurp ? 9.5 : 1.0,
            standardDeltaPer100m: isStandout || isQualSurp ? 0.08 : -0.02,
            reconciliationTag: isQualSurp ? 'Değerli Sürpriz' : isStandout ? 'Onaylı Favori' : 'Dengeli Aday',
          },
        });
      });
      return makeRace(runners, { number: rNum, code: `290${rNum}` });
    });
    return {
      key: 'istanbul',
      code: '1',
      name: 'İstanbul Veliefendi',
      city: 'İstanbul',
      date: '20261204',
      races,
    };
  };

  const dashA = buildHippodromeDashboard(buildCard(1.0), 'first');
  const dashB = buildHippodromeDashboard(buildCard(4.5), 'first');

  const ekoA = dashA.templates.find((t) => t.id === 'ekonomik')!;
  const ekoB = dashB.templates.find((t) => t.id === 'ekonomik')!;
  assert.ok(ekoA.legs.some((l) => l.isBanko && l.guidanceTag === 'Sağlam Banko'));
  assert.ok(ekoA.legs.some((l) => !l.isBanko && l.guidanceTag === 'Az Atla Favori + Sürpriz'));
  assert.deepEqual(
    ekoA.legs.map((l) => l.horses.map((h) => h.horse.startNumber)),
    ekoB.legs.map((l) => l.horses.map((h) => h.horse.startNumber)),
    'Coupon picks must stay invariant to live Ganyan when AGF is present'
  );
});

// 9. Multi-Engine Benchmark Matrix, Chronological Walk-Forward & Track Standards
test('Engine 2.0 Test 9: Multi-Engine Calibration Benchmark & Track Standards uphold anti-leakage', () => {
  const days = ['20261201', '20261202', '20261203', '20261204'];
  const dataset = days.flatMap((d, dIdx) =>
    [1, 2].map((rNum) => {
      const runners = [1, 2, 3, 4].map((hIdx) =>
        makeRunner(hIdx, {
          id: `${d}_${rNum}_${hIdx}`,
          agfPercentage: hIdx === 1 ? 42 : hIdx === 2 ? 26 : 16,
          agf2Percentage: hIdx === 1 ? 42 : hIdx === 2 ? 26 : 16,
          agfRank: hIdx,
          ganyan: hIdx === 1 ? 2.1 : 6.0,
          pastRaces: [
            makePast({
              date: '20.11.2026',
              city: 'İstanbul',
              distance: 1400,
              surface: 'Sentetik',
              surfaceType: 'SENTETİK',
              speedPer100m: hIdx === 1 ? 6.05 : 6.32,
              position: hIdx,
            }),
          ],
        })
      );
      const race = makeRace(runners, {
        number: rNum,
        raceDate: d,
        surface: 'Sentetik',
        surfaceLabel: 'Sentetik: Normal',
        distanceMeters: 1400,
      });
      const scored = scoreRaceHorses(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS);
      const officialMap = new Map<string, { rank: number; time: string; margin: string }>([
        [`${d}_${rNum}_1`, { rank: 1, time: '1.25.10', margin: '2 Boy' }],
        [`${d}_${rNum}_2`, { rank: 2, time: '1.25.45', margin: '1 Boy' }],
        [`${d}_${rNum}_3`, { rank: 3, time: '1.25.80', margin: '2 Boy' }],
      ]);
      return {
        id: `${d}_İstanbul_${rNum}`,
        date: d,
        dateFormatted: `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`,
        hippodromeName: 'İstanbul Veliefendi Hipodromu',
        city: 'İstanbul',
        race: scored,
        officialMap,
      };
    })
  );

  const bundle = computeCalibrationBenchmarkBundle(
    dataset,
    {
      agfWeight: 18,
      formCloseWeight: 22,
      layoffTargetWeight: 12,
      speedGalopWeight: 18,
      handicapCityWeight: 18,
      synergyWeight: 12,
    },
    0.90
  );

  assert.equal(bundle.totalRaces, 8);
  assert.equal(bundle.engines.length, 7);
  assert.ok(bundle.engines.some((e) => e.id === 'bilimsel_wf' && e.isWalkForward));
  assert.equal(bundle.hippoMatrix.length, 1);
  assert.equal(bundle.dailyMatrix.length, 4);
  assert.equal(bundle.learnedWeightsWalkForward.length, 15);
  assert.equal(bundle.learnedWeightsClassic.length, 15);
  const son800Feat = bundle.learnedWeightsWalkForward.find((f) => f.key === 'ata_ozel_son800');
  assert.equal(son800Feat?.delta, 0, 'Unverified race-level SON800 must stay at zero delta');
  assert.ok(bundle.trackStandards.length >= 1);
  assert.equal(bundle.trackStandards[0].meanSon800Sec, null);
  assert.ok(bundle.trackStandards[0].mean100mSec > 5 && bundle.trackStandards[0].std100mSec >= 0);
});

// 10. Learned Feature Weights & Late-Break Risk preserve Model A AGF/Ganyan Invariance + Shared Bot Merge
test('Engine 2.0 Test 10: Learned Feature Weights preserve Model A invariance and GanyanBot merge locks shared entries', () => {
  const repeatedLateBreaker = makeRunner(1, {
    agfPercentage: 25,
    agf2Percentage: 25,
    agfRank: 1,
    ganyan: 3.1,
    pastRaces: [
      makePast({ position: 8, lateBreak: '3 Boy Geç Çıktı', secondsBehindWinner: 3.1 }),
      makePast({ position: 7, lateBreak: '2 Boy Geç Çıktı', secondsBehindWinner: 2.6 }),
    ],
  });
  const cleanContender = makeRunner(2, {
    agfPercentage: 18,
    agf2Percentage: 18,
    agfRank: 2,
    ganyan: 4.5,
    pastRaces: [
      makePast({ position: 2, secondsBehindWinner: 0.25 }),
      makePast({ position: 1, secondsBehindWinner: 0.0 }),
    ],
  });
  const raceA = makeRace([repeatedLateBreaker, cleanContender]);
  const raceB = makeRace([
    { ...repeatedLateBreaker, agfPercentage: 65, agf2Percentage: 65, ganyan: 1.2 },
    { ...cleanContender, agfPercentage: 4, agf2Percentage: 4, ganyan: 28.0 },
  ]);

  const learnedSettings = {
    ...DEFAULT_ALGORITHM_SETTINGS,
    learnedWeightSource: 'walk_forward' as const,
    learnedFeatureWeights: {
      form_son6: 0.72,
      gec_cikis_riski: 0.25,
      birinciye_fark: 0.62,
    },
  };

  const outA = scoreRaceHorses(raceA, 'İstanbul', learnedSettings);
  const outB = scoreRaceHorses(raceB, 'İstanbul', learnedSettings);
  assert.equal(
    outA.horses[1].scoreBreakdown?.fundamentalWinProbPct,
    outB.horses[1].scoreBreakdown?.fundamentalWinProbPct,
    'Model A fundamentalWinProbPct must remain invariant even with learnedFeatureWeights'
  );
  assert.ok(
    outA.horses[0].scoreBreakdown?.insights.some((i) => i.includes('tekrarlayan geç çıkış')),
    'Repeated unrecovered late breaks must emit late-break risk warning'
  );

  const merged = mergeGanyanBotCaches(
    {
      '20261205_istanbul_second': {
        mode: 'altili',
        cacheKey: '20261205_istanbul_second',
        generatedAt: 1000,
        windowLabel: '2. Altılı',
        locked: false,
        result: {
          summary: 'Local',
          banko: { raceNumber: 5, startNumber: '1', horseName: 'A', reason: 'r' },
          surpriseAlert: { raceNumber: 6, startNumber: '2', horseName: 'B', reason: 'r' },
          ekonomikLegs: [],
          genisLegs: [],
        },
      },
    },
    {
      '20261205_istanbul_second': {
        mode: 'altili',
        cacheKey: '20261205_istanbul_second',
        generatedAt: 900,
        windowLabel: '2. Altılı',
        locked: true,
        sourceScope: 'shared',
        result: {
          summary: 'Shared',
          banko: { raceNumber: 5, startNumber: '1', horseName: 'A', reason: 'r' },
          surpriseAlert: { raceNumber: 6, startNumber: '2', horseName: 'B', reason: 'r' },
          ekonomikLegs: [],
          genisLegs: [],
        },
      },
    }
  );
  const mergedEntry = merged['20261205_istanbul_second'];
  assert.equal(mergedEntry.mode, 'altili');
  if (mergedEntry.mode === 'altili') {
    assert.equal(mergedEntry.result.summary, 'Shared');
  }
  assert.equal(mergedEntry.locked, true);
});

// 11. Official 6'lı Ganyan Payout Extraction (Skip Horse Combos & TEVZII Pool Totals)
test('Engine 2.0 Test 11: Official 6li Ganyan payout parser ignores horse combos and TEVZII pools', () => {
  const sampleHtml = `
    <table>
      <tr>
        <td>1. 6'LI GANYAN</td>
        <td>(4/1/7/2/9/5)</td>
        <td>Tevzii: 2.450.000,00 TL</td>
        <td>120 Kişi</td>
        <td>İkramiye: 18.420,55 TL</td>
      </tr>
      <tr>
        <td>2. 6'LI GANYAN</td>
        <td>(11/3/6/2/8/1)</td>
        <td>24 Kişi</td>
        <td>42.815,90 ₺</td>
      </tr>
      <tr>
        <td>5'Lİ GANYAN</td>
        <td>(3/6/2/8/1)</td>
        <td>3.110,00 TL</td>
      </tr>
    </table>
  `;
  const htmlParsed = parseAltiliPayoutsFromHtml(sampleHtml, 9);
  assert.equal(htmlParsed?.first?.amountTl, 18420.55);
  assert.equal(htmlParsed?.second?.amountTl, 42815.9);

  const sampleJson = {
    bahisler: [
      {
        BAHIS_ADI: "1. 6'LI GANYAN (4/1/7/2/9/5)",
        TEVZII: '3.200.000,00 TL',
        KAZANAN_ADET: 95,
        IKRAMIYE: '14.520,85 TL',
      },
      {
        BAHIS_ADI: "2. 6'LI GANYAN",
        KOMBINASYON: '11/3/6/2/8/1',
        IKRAMIYE: '27.310,40 TL',
      },
      {
        BAHIS_ADI: "5'LI GANYAN",
        IKRAMIYE: '9.999,00 TL',
      },
    ],
  };
  const jsonParsed = parseAltiliPayoutsFromJson(sampleJson, 9);
  assert.equal(jsonParsed?.first?.amountTl, 14520.85);
  assert.equal(jsonParsed?.second?.amountTl, 27310.4);
});

// 12. Deep Past-Race Analyzer (Hidden Close Form, Class Drop, Weight Drop, Same Jockey & AGF Invariance)
test('Engine 2.0 Test 12: analyzeHorsePastRaces detects hidden form, class/weight drops and stays AGF-invariant', () => {
  const hiddenRunner = makeRunner(1, {
    weight: 54.5,
    jockey: 'H.KARATAŞ',
    agfPercentage: 5,
    agfRank: 7,
    ganyan: 22.0,
    pastRaces: [
      makePast({
        date: '20.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 20),
        city: 'İstanbul',
        distance: 1400,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 6,
        secondsBehindWinner: 0.72,
        margin: '1 Boy',
        weight: 58,
        raceClass: 'KV-7',
        group: 'KV-7',
        fieldAvgHp: 78,
        lateBreak: '2 Boy Geç Çıktı',
        jockey: 'H.KARATAŞ',
        speedPer100m: 5.94,
      }),
      makePast({
        date: '02.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 2),
        city: 'İstanbul',
        distance: 1400,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 1,
        secondsBehindWinner: 0,
        weight: 57,
        raceClass: 'Şartlı 4',
        jockey: 'H.KARATAŞ',
        speedPer100m: 6.01,
      }),
    ],
  });

  const peer = makeRunner(2, { handicap: 58 });
  const race = makeRace([hiddenRunner, peer], {
    type: 'Şartlı 3',
    groupInfo: '4 Yaşlı İngilizler',
    distanceMeters: 1400,
    surface: 'Kum',
  });

  const analysis = analyzeHorsePastRaces({ horse: hiddenRunner, race });
  assert.equal(analysis.totalAnalyzed, 2);
  assert.equal(analysis.hiddenFormCount, 1);
  assert.equal(analysis.classAnalysis.trendLabel, 'Sınıf Düşüyor');
  assert.equal(analysis.weightAnalysis.deltaFromLastKg, 3.5);
  assert.equal(analysis.sameJockeyStats.starts, 2);
  assert.equal(analysis.sameJockeyStats.wins, 1);
  assert.equal(analysis.rowDiagnostics[0].isHiddenStrongRun, true);
  assert.equal(analysis.rowDiagnostics[0].classDiffLabel, 'Üst Grup');
  assert.ok(analysis.secretBullets.some((b) => b.title.includes('Gizli Form')));

  // Mutating AGF/Ganyan must not alter analytical deep past-race metrics
  const mutatedAnalysis = analyzeHorsePastRaces({
    horse: { ...hiddenRunner, agfPercentage: 55, agfRank: 1, ganyan: 1.4 },
    race,
  });
  assert.equal(mutatedAnalysis.hiddenFormCount, analysis.hiddenFormCount);
  assert.equal(mutatedAnalysis.classAnalysis.trendLabel, analysis.classAnalysis.trendLabel);
  assert.deepEqual(
    mutatedAnalysis.secretBullets.map((b) => b.title),
    analysis.secretBullets.map((b) => b.title)
  );
});

// 13. Engine 2 Empirical Priors Lookup + Chronological SON6 Fallback (Oldest -> Newest)
test('Engine 2.0 Test 13: resolves canonical empiricalPriors keys and weights newest SON6 finishes highest', () => {
  const risingForm = makeRunner(1, {
    pastRaces: [],
    lastSix: '987111',
    lastSixClean: '987111',
    jockey: 'H.KARATAŞ',
    jockeyCode: '412',
    trainer: 'M.KAYA',
    trainerCode: '88',
    father: 'LUXOR',
    sireCode: '305',
    agfPercentage: 4,
    ganyan: 20,
  });
  const fadingForm = makeRunner(2, {
    pastRaces: [],
    lastSix: '111789',
    lastSixClean: '111789',
    jockey: 'G.KOCAKAYA',
    jockeyCode: '413',
    trainer: 'B.YILMAZ',
    trainerCode: '89',
    father: 'TEST_WEAK_SIRE',
    sireCode: '306',
    agfPercentage: 45,
    ganyan: 1.5,
  });

  const priors = {
    jockeys: {
      'id:412': { key: 'id:412', label: 'H.KARATAŞ', starts: 40, wins: 14, top3: 28, winRatePct: 35, top3RatePct: 70, shrunkTop3EdgePct: 16 },
      'name:g kocakaya': { key: 'name:g kocakaya', label: 'G.KOCAKAYA', starts: 30, wins: 3, top3: 8, winRatePct: 10, top3RatePct: 26.7, shrunkTop3EdgePct: -4 },
    },
    trainers: {
      'id:88': { key: 'id:88', label: 'M.KAYA', starts: 25, wins: 8, top3: 16, winRatePct: 32, top3RatePct: 64, shrunkTop3EdgePct: 12 },
    },
    sires: {
      'name:luxor': { key: 'name:luxor', label: 'LUXOR', starts: 20, wins: 6, top3: 13, winRatePct: 30, top3RatePct: 65, shrunkTop3EdgePct: 14 },
    },
    computedAtMs: Date.now(),
    sampleRaces: 50,
  };

  const race = makeRace([risingForm, fadingForm]);
  const resRise = evaluateEngine2Factors({
    horse: risingForm,
    race,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
    empiricalPriors: priors,
  });
  const resFade = evaluateEngine2Factors({
    horse: fadingForm,
    race,
    hippodromeCity: 'İstanbul',
    raceBreed: 'İngiliz',
    empiricalPriors: priors,
  });

  const byKey = (b: typeof resRise, k: string) => b.factors.find((f) => f.key === k)!;
  assert.equal(byKey(resRise, 'jockeyPerformance').isMissing, false);
  assert.equal(byKey(resRise, 'trainerPerformance').isMissing, false);
  assert.equal(byKey(resRise, 'pedigree').isMissing, false);
  assert.ok(
    (byKey(resRise, 'recentForm').normalizedScore ?? 0) >
      (byKey(resFade, 'recentForm').normalizedScore ?? 100),
    'Newest 111 finish in SON6 (987111) must outscore oldest 111 finish (111789)'
  );
  assert.ok(
    (byKey(resRise, 'jockeyPerformance').normalizedScore ?? 0) >
      (byKey(resFade, 'jockeyPerformance').normalizedScore ?? 100)
  );
});

// 14. Calibration Feature Matrix SON6 Recency, Zero SON800 Leakage & ExternalInsights Patch Sanitizer
test('Engine 2.0 Test 14: calibration matrix preserves SON6 recency, zero SON800 leak, and sanitizes externalInsights', () => {
  const h1 = makeRunner(1, {
    lastSix: '98K11C',
    lastSixClean: '9811',
    pastRaces: [
      makePast({
        distance: 1200,
        surface: 'Çim',
        surfaceType: 'ÇİM',
        winnerTimeSeconds: 70.0,
        secondsBehindWinner: 0.4,
        speedPer100m: undefined as unknown as number,
        weight: 58,
      }),
    ],
  });
  const h2 = makeRunner(2, {
    lastSix: '11C98K',
    lastSixClean: '1198',
    pastRaces: [
      makePast({
        distance: 1200,
        surface: 'Kum',
        surfaceType: 'KUM',
        winnerTimeSeconds: 75.0,
        secondsBehindWinner: 1.5,
        speedPer100m: undefined as unknown as number,
        weight: 56,
      }),
    ],
  });
  const h3 = makeRunner(3, { lastSix: '5432', lastSixClean: '5432' });
  const race = makeRace([h1, h2, h3], { distanceMeters: 1600, surface: 'Çim', surfaceLabel: 'Çim' });
  const extracted = extractRaceFieldFeatureMatrix(
    {
      id: '20261210_ist_1',
      date: '20261210',
      dateFormatted: '10.12.2026',
      hippodromeName: 'İstanbul',
      city: 'İstanbul',
      race,
      officialMap: new Map([
        [h1.id, { rank: 1, margin: '', time: '1.35.00', ganyan: 4.5, agfRank: 3, agfPct: 12 }],
      ]),
    },
    new Map()
  );

  assert.ok(extracted);
  // Feature index 0 = son6Score; h1 (recent 11C on today's Çim) > h2 (recent 98K)
  assert.ok(extracted.matrix[0][0] > extracted.matrix[1][0], 'SON6 feature must reward recent wins on target surface');
  // Feature index 7 = speedZ; h1 fast turf sprint derived from winnerTimeSeconds+margin > h2 slower dirt
  assert.ok(extracted.matrix[0][7] > extracted.matrix[1][7], 'Normalized speedZ should derive from winnerTimeSeconds + margin');
  // Feature index 13 = ata_ozel_son800 MUST stay strictly 0 (zero race-level leakage)
  assert.equal(extracted.matrix[0][13], 0);
  assert.equal(extracted.matrix[1][13], 0);

  const sanitized = sanitizeAndNormalizeAiCalibrationPatch(
    {
      coreWeights: {
        agfWeight: 12,
        formCloseWeight: 26,
        layoffTargetWeight: 15,
        speedGalopWeight: 20,
        handicapCityWeight: 15,
        synergyWeight: 12,
      },
      externalInsights: [
        'İzmir kum pisti nemli yapıda ön gruba avantaj veriyor',
        '   ',
        'Gulfstream sentetik pistte iç kulvar kazanma oranı yüksek',
      ],
    },
    {
      agfWeight: 18,
      formCloseWeight: 22,
      layoffTargetWeight: 12,
      speedGalopWeight: 18,
      handicapCityWeight: 18,
      synergyWeight: 12,
    },
    0.9,
    {}
  );
  assert.deepEqual(sanitized.externalInsights, [
    'İzmir kum pisti nemli yapıda ön gruba avantaj veriyor',
    'Gulfstream sentetik pistte iç kulvar kazanma oranı yüksek',
  ]);
});




