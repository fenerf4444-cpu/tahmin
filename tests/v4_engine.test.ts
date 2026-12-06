import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ArchivedRacePrediction,
  DEFAULT_ALGORITHM_SETTINGS,
  DEFAULT_GANYANBOT_CONFIG,
  EmpiricalEntityPriors,
  GanyanBotCacheEntry,
  Hippodrome,
  Horse,
  HourlyWeatherMetrics,
  PastRace,
  PredictionSnapshot,
  Race,
} from '../types';
import {
  buildBotHistoricalContextLines,
  buildHistoricalArchiveKnowledge,
  deriveArchiveEmpiricalPriors,
  getHorseArchiveAppearances,
} from '../services/archiveLearningService';
import {
  detectWinningCouponsForHippodrome,
  detectWinningCouponsFromGanyanBot,
} from '../services/winningCouponService';
import { runJointPlackettLuceMonteCarlo } from '../services/plackettLuceEngine';
import {
  assertFundamentalOnly,
  FUNDAMENTAL_FEATURE_KEYS,
} from '../services/conditionalLogit';
import {
  buildEmpiricalEntityPriorsFromBuckets,
  computeCausalTrackVariant,
  computeHistoricalAgfTrend,
  EmpiricalCounterBucket,
  evaluateRaceIntelligence4,
} from '../services/raceIntelligence';
import { buildOpenMeteoUrl } from '../services/weatherService';
import { scoreRaceHorses } from '../services/scoringEngine';
import {
  enrichRaceWithHistories,
  fetchRacingData,
  getDateString,
  parseAtKosuBilgileriHTML,
  parseIdmanIstatistikleriHTML,
  pickClosestUpcomingRaceIndex,
  raceHasOfficialResults,
  recalculateAllPrograms,
  sortHippodromesByClosestTime,
} from '../services/tjkService';
import { buildHippodromeDashboard } from '../services/couponEngine';
import { initializeSimHorses } from '../services/racePhysics';
import {
  appendSnapshotOutcome,
  getRetentionCutoffDateStr,
  HISTORY_RETENTION_DAYS,
  loadLockedHippodrome,
  loadPredictionSnapshot,
  LockedHippodromeRecord,
  saveImmutablePredictionSnapshot,
  saveLockedHippodrome,
} from '../services/localDb';
import {
  discoverTjkLinks,
  getProviderStatus,
  parseTjkCsv,
  politeFetchText,
  resetProviderCircuitBreaker,
} from '../services/providerContract';
import {
  mergeAiCalibrationCandidate,
  sanitizeAndNormalizeAiCalibrationPatch,
  scoreHorsesWithCustomWeights,
} from '../services/calibrationService';
import {
  BOT_WEIGHT_BOUNDS,
  createBotConfigFromSettings,
  deriveMainCalibrationImprovement,
  EMPTY_BOT_LEARNING_LEDGER,
  evaluateBotPredictionsAgainstBulletin,
  GANYANBOT_PRESETS,
  normalizeBotWeights,
} from '../services/botCalibrationBridge';
import {
  buildHippodromeSurfaceBenchmarks,
  evaluatePostMonthLayoffState,
  evaluateWorkJockeyGallopSignal,
  filterPastRacesBeforeRace,
  filterPreRaceGallops,
  lookupHippodromeBenchmark,
} from '../services/racingMetrics';
import {
  buildGameRaceSnapshot,
  computeGameHorsePower,
  parseTjkTextProgram,
} from '../services/gamePowerEngine';
import { isHorseUnlockedForLevel } from '../services/gameStorage';
import {
  applyStartGateTiming,
  initializeGameRaceStates,
  stepGamePhysics,
} from '../services/gamePhysics';

function makePastRace(overrides: Partial<PastRace> = {}): PastRace {
  return {
    date: '01.11.2026',
    dateTimestamp: new Date('2026-11-01T12:00:00Z').getTime(),
    city: 'İstanbul',
    distance: 1400,
    surface: 'Kum',
    surfaceType: 'KUM',
    time: '1.25.40',
    timeSeconds: 85.4,
    speedPer100m: 6.1,
    position: 2,
    jockey: 'H.KARATAŞ',
    weight: 57,
    equipment: 'KG DB',
    startGate: 3,
    ganyan: 3.4,
    group: '3 Yaşlı İngilizler',
    raceClass: 'KV-6',
    handicap: 68,
    prize: '350.000 TL',
    s20: 15,
    trackCondition: 'Normal',
    raceType: 'KV-6',
    raceCode: '104501',
    raceRunnerCount: 8,
    ...overrides,
  };
}

function makeHorse(idx: number, overrides: Partial<Horse> = {}): Horse {
  return {
    id: String(9000 + idx),
    name: `AT_${idx}`,
    jockey: idx % 2 === 0 ? 'H.KARATAŞ' : 'G.KOCAKAYA',
    origin: 'TR',
    father: idx % 2 === 0 ? 'LUXOR' : 'MENDIP',
    mother: `KISRAK_${idx}`,
    broodmareSire: 'VICTORY GALLOP',
    breed: 'İngiliz',
    weight: 56 + (idx % 3),
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: String(idx),
    startGate: idx,
    age: '3y d e',
    coatColor: 'doru',
    sex: 'Erkek',
    equipment: 'KG DB',
    lastSix: '12K32C',
    lastSixClean: '1232',
    son20: 15 - (idx % 5),
    agfPercentage: Math.max(2, 32 - idx * 3),
    agf2Percentage: Math.max(2, 31 - idx * 3),
    agfRank: idx,
    ganyan: 2.2 + idx * 1.4,
    handicap: 65 - idx * 2,
    daysSinceLastRace: 16 + idx * 2,
    scratched: false,
    stablemate: false,
    predictionScore: 0,
    pastRaces: [
      makePastRace({ position: (idx % 4) + 1, timeSeconds: 85 + idx * 0.3, speedPer100m: 6.08 + idx * 0.02 }),
      makePastRace({
        date: '14.10.2026',
        dateTimestamp: new Date('2026-10-14T12:00:00Z').getTime(),
        position: ((idx + 1) % 5) + 1,
        raceCode: '103210',
      }),
    ],
    surfaceStats: [],
    gallops: [],
    ...overrides,
  };
}

function makeRace(horseCount: number, overrides: Partial<Race> = {}): Race {
  const horses = Array.from({ length: horseCount }, (_, i) => makeHorse(i + 1));
  return {
    number: 1,
    code: '998877',
    time: '14:30',
    distance: '1400m',
    distanceMeters: 1400,
    type: 'ŞARTLI 4',
    groupInfo: '3 Yaşlı İngilizler',
    breed: 'İngiliz',
    surface: 'Kum',
    surfaceLabel: 'Kum',
    bestTime: '1.23.10',
    bestTimeDesc: 'Pist Rekoru',
    prizes: ['250.000 TL'],
    horses,
    agfOdds: {},
    ...overrides,
  };
}

// 1. Plackett–Luce conservation across N = 1, 2, 4, 18 and scratched exclusion
test('Plackett-Luce probability conservation and ordering hold for N=1,2,4,18 and scratched runners', () => {
  for (const count of [1, 2, 4, 18]) {
    const runners = Array.from({ length: count }, (_, i) => ({
      horseId: `h_${i + 1}`,
      startNumber: String(i + 1),
      mu: 1.5 - i * 0.18,
      sigma: 0.4 + (i % 3) * 0.1,
      paceBeta: i % 3 === 0 ? -0.35 : i % 3 === 1 ? 0 : 0.35,
      expectedSec: 85.0 + i * 0.35,
    }));

    const out = runJointPlackettLuceMonteCarlo(runners, {
      raceId: `conservation_${count}`,
      iterations: 2000,
    });

    const summaries = runners.map((r) => out.byHorseId.get(r.horseId)!);
    const sumWin = summaries.reduce((s, m) => s + m.winProbPct, 0);
    const sumTop3 = summaries.reduce((s, m) => s + m.top3ProbPct, 0);
    const sumTop4 = summaries.reduce((s, m) => s + m.top4ProbPct, 0);

    assert.ok(Math.abs(sumWin - 100) <= 0.25, `N=${count}: sumWin=${sumWin}`);
    assert.ok(
      Math.abs(sumTop3 - Math.min(3, count) * 100) <= 0.35,
      `N=${count}: sumTop3=${sumTop3}`
    );
    assert.ok(
      Math.abs(sumTop4 - Math.min(4, count) * 100) <= 0.45,
      `N=${count}: sumTop4=${sumTop4}`
    );

    summaries.forEach((m, idx) => {
      assert.ok(
        m.winProbPct <= m.top3ProbPct + 0.05 && m.top3ProbPct <= m.top4ProbPct + 0.05,
        `N=${count} runner ${idx}: P_win (${m.winProbPct}) <= P_top3 (${m.top3ProbPct}) <= P_top4 (${m.top4ProbPct})`
      );
    });
  }

  // Scratched runner must receive exact 0% probabilities
  const raceWithScratch = makeRace(5);
  raceWithScratch.horses[2].scratched = true;
  const scored = scoreRaceHorses(raceWithScratch, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });
  const scratched = scored.horses[2];
  assert.equal(scratched.predictionScore, 0);
  assert.equal(scratched.scoreBreakdown?.winProbPct, 0);
  assert.equal(scratched.scoreBreakdown?.top3ProbPct, 0);
  assert.equal(scratched.scoreBreakdown?.fundamentalWinProbPct, 0);
});

// 2. Model A Fundamental isolation from AGF/Ganyan/Market drift + allowlist guard
test('Model A Fundamental probabilities and drivers are strictly invariant to AGF/Ganyan perturbations', () => {
  assert.throws(
    () => assertFundamentalOnly([...FUNDAMENTAL_FEATURE_KEYS, 'agfPercentage']),
    /FUNDAMENTAL_ISOLATION_VIOLATION/i
  );
  assert.throws(
    () => assertFundamentalOnly(['ganyan']),
    /FUNDAMENTAL_ISOLATION_VIOLATION/i
  );

  const raceBase = makeRace(6);
  const racePerturbed = makeRace(6);
  racePerturbed.horses[4] = {
    ...racePerturbed.horses[4],
    agfPercentage: 98,
    agf2Percentage: 99,
    agfRank: 1,
    ganyan: 1.05,
  };
  racePerturbed.horses[0] = {
    ...racePerturbed.horses[0],
    agfPercentage: 0.5,
    agf2Percentage: 0.4,
    agfRank: 6,
    ganyan: 45.0,
  };

  const outA = evaluateRaceIntelligence4(raceBase, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });
  const outB = evaluateRaceIntelligence4(racePerturbed, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });

  raceBase.horses.forEach((h) => {
    const a = outA.byHorseId.get(h.id)!;
    const b = outB.byHorseId.get(h.id)!;
    assert.equal(a.fundamentalWinProbPct, b.fundamentalWinProbPct);
    assert.deepEqual(a.drivers, b.drivers);
  });
});

// 3. Causal non-leakage (earlier races only) & Weather UTC routing
test('Causal track variant ignores unfinished or future races and Open-Meteo routes historical dates strictly to historical-forecast-api UTC', () => {
  const race1 = makeRace(4, { number: 1, surface: 'Kum', hasOfficialResults: false });
  const race2Unfinished = makeRace(4, { number: 2, surface: 'Kum', hasOfficialResults: false });
  const race2FinishedOutlier = makeRace(4, {
    number: 2,
    surface: 'Kum',
    hasOfficialResults: true,
    horses: makeRace(4).horses.map((h, i) =>
      i === 0 ? { ...h, officialResult: { rank: 1, time: '1.55.00', margin: '5 Boy' } } : h
    ),
  });

  const tvWithoutFuture = computeCausalTrackVariant(race1, [race1, race2Unfinished], null);
  const tvWithFuture = computeCausalTrackVariant(race1, [race1, race2FinishedOutlier], null);
  assert.equal(tvWithoutFuture, tvWithFuture);

  const hist = buildOpenMeteoUrl({
    lat: 41.0,
    lon: 28.8,
    startIso: '2026-10-10',
    endIso: '2026-10-12',
    isHistoricalReconstructed: true,
  });
  assert.ok(hist.url.startsWith('https://historical-forecast-api.open-meteo.com/v1/forecast'));
  assert.ok(hist.url.includes('timezone=UTC'));
  assert.equal(hist.source, 'OPEN_METEO_HIST_FORECAST');

  const live = buildOpenMeteoUrl({
    lat: 41.0,
    lon: 28.8,
    startIso: '2026-11-26',
    endIso: '2026-11-26',
    isHistoricalReconstructed: false,
  });
  assert.ok(live.url.startsWith('https://api.open-meteo.com/v1/forecast'));
  assert.ok(live.url.includes('timezone=UTC'));
  assert.equal(live.source, 'OPEN_METEO_FORECAST');
});

// 4. Empty-history UNKNOWN runningStyle, null pedigree, elevated uncertainty & 3D neutral physics
test('Empty-history runner yields UNKNOWN runningStyle, null pedigreePriorScore, higher uncertaintySigma, and neutral 3D pacing', () => {
  const richHorse = makeHorse(1);
  const emptyHorse = makeHorse(2, {
    pastRaces: [],
    lastSix: '',
    lastSixClean: '',
    gallops: [],
    surfaceStats: [],
    father: '',
    mother: '',
    broodmareSire: '',
    sireCode: undefined,
    bestTime: undefined,
  });

  const race = makeRace(2);
  race.horses = [richHorse, emptyHorse];
  const scored = scoreRaceHorses(race, 'Ankara', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });

  const richOut = scored.horses[0];
  const emptyOut = scored.horses[1];

  assert.equal(emptyOut.scoreBreakdown?.runningStyle, 'UNKNOWN');
  assert.equal(emptyOut.scoreBreakdown?.dna?.paceDistribution.known, false);
  assert.equal(emptyOut.scoreBreakdown?.dna?.pedigreePriorScore, null);
  assert.ok(
    (emptyOut.scoreBreakdown?.dna?.uncertaintySigma ?? 0) >
      (richOut.scoreBreakdown?.dna?.uncertaintySigma ?? 0)
  );

  const simHorses = initializeSimHorses(scored.horses, 18, 15, {
    scenarioMode: 'En Olası Senaryo',
  });
  const emptySim = simHorses.find((s) => s.horse.id === emptyOut.id)!;
  assert.equal(emptySim.runningStyle, 'UNKNOWN');
  assert.ok(emptySim.targetLateral > 2.0 && emptySim.targetLateral < 6.0);
});

// 5. startNumber immutability & immutable append-only PredictionSnapshot
test('startNumber is never modified and PredictionSnapshot is immutable with append-only outcomeResolution', async () => {
  const race = makeRace(3);
  race.horses[0].startNumber = '1A';
  race.horses[1].startNumber = '12';
  const scored = scoreRaceHorses(race, 'Bursa', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1000,
  });
  assert.equal(scored.horses[0].startNumber, '1A');
  assert.equal(scored.horses[1].startNumber, '12');

  const snapshotId = `test_snap_${Date.now()}`;
  const initialSnap: PredictionSnapshot = {
    snapshotId,
    raceId: '20261126_bursa_1',
    raceDate: '20261126',
    hippoKey: 'bursa',
    raceNumber: 1,
    cutoffUtc: '2026-11-26T12:00:00.000Z',
    createdAtUtc: '2026-11-26T11:30:00.000Z',
    ingestMode: 'LIVE',
    modelVersion: 'v4.0',
    modelHash: 'mh1',
    rosterHash: 'rh1',
    featureHash: 'fh1',
    sourceHashes: ['sh1'],
    seed: 4242,
    frozenRunners: [
      {
        horseId: '9001',
        startNumber: '1A',
        name: 'AT_1',
        breed: 'İngiliz',
        pWin: 44.2,
        pTop3: 78.1,
        pTop4: 89.5,
        pFundamental: 40.0,
        pMarket: 38.0,
        expectedRank: 1.9,
        rankCI: [1, 4],
        dataQuality: 'B',
        v1LegacyScore: 81,
      },
    ],
  };

  const firstSave = await saveImmutablePredictionSnapshot(initialSnap);
  assert.equal(firstSave.saved, true);

  // Attempt overwrite with tampered probabilities -> MUST reject overwrite
  const tamperedSnap: PredictionSnapshot = {
    ...initialSnap,
    frozenRunners: [{ ...initialSnap.frozenRunners[0], pWin: 99.9 }],
  };
  const secondSave = await saveImmutablePredictionSnapshot(tamperedSnap);
  assert.equal(secondSave.saved, false);
  assert.equal(secondSave.snapshot.frozenRunners[0].pWin, 44.2);

  // Append official outcome ONLY onto outcomeResolution
  const resolved = await appendSnapshotOutcome(snapshotId, {
    resolvedAtUtc: '2026-11-26T12:15:00.000Z',
    officialRanksByHorseId: { '9001': 2 },
    winnerHorseId: '9002',
  });
  assert.equal(resolved?.outcomeResolution?.winnerHorseId, '9002');
  const reloaded = await loadPredictionSnapshot(snapshotId);
  assert.equal(reloaded?.frozenRunners[0].pWin, 44.2);
  assert.equal(reloaded?.outcomeResolution?.officialRanksByHorseId['9001'], 2);
});

// 6. H2H strict raceCode matching (missing or mismatched raceCode MUST NOT match)
test('Head-to-head rival comparison requires exact matching non-empty raceCode', () => {
  const sharedRaceBase = makePastRace({
    date: '05.11.2026',
    city: 'İzmir',
    distance: 1600,
    surface: 'Çim',
    surfaceType: 'ÇİM',
  });

  // Case A: identical metadata but DIFFERENT raceCodes and MISSING raceCode -> zero H2H
  const hDiffA = makeHorse(1, {
    pastRaces: [{ ...sharedRaceBase, raceCode: 'RC_100', position: 1 }],
  });
  const hDiffB = makeHorse(2, {
    pastRaces: [{ ...sharedRaceBase, raceCode: 'RC_200', position: 3 }],
  });
  const hMissingCode = makeHorse(3, {
    pastRaces: [{ ...sharedRaceBase, raceCode: undefined, position: 4 }],
  });
  const raceDiff = makeRace(3);
  raceDiff.horses = [hDiffA, hDiffB, hMissingCode];
  const scoredDiff = scoreRaceHorses(raceDiff, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 500,
  });
  assert.equal(scoredDiff.horses[0].scoreBreakdown?.expertPerspective?.headToHead.length, 0);

  // Case B: exact matching raceCode -> H2H match recorded
  const hSameA = makeHorse(1, {
    pastRaces: [{ ...sharedRaceBase, raceCode: 'RC_EXACT_777', position: 1, timeSeconds: 95.1 }],
  });
  const hSameB = makeHorse(2, {
    pastRaces: [{ ...sharedRaceBase, raceCode: 'RC_EXACT_777', position: 3, timeSeconds: 95.8 }],
  });
  const raceSame = makeRace(2);
  raceSame.horses = [hSameA, hSameB];
  const scoredSame = scoreRaceHorses(raceSame, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 500,
  });
  const h2h = scoredSame.horses[0].scoreBreakdown?.expertPerspective?.headToHead || [];
  assert.equal(h2h.length, 1);
  assert.equal(h2h[0].raceCode, 'RC_EXACT_777');
  assert.equal(h2h[0].horseWonDuel, true);
});

// 7. Provider resilience (403 circuit-breaker, 429 cooldown, safe tjk.org discovery, CSV BOM/formula neutralization)
test('Provider contract enforces circuit-breakers, SSRF-safe tjk.org link discovery, and BOM/Turkish-decimal/formula-safe CSV parsing', async () => {
  resetProviderCircuitBreaker();

  // Mock 403 Forbidden -> immediate BLOCKED circuit-breaker
  const mock403Fetch = (async () =>
    new Response('Forbidden', { status: 403 })) as unknown as typeof fetch;
  const res403 = await politeFetchText('https://www.tjk.org/TR/test-403', {
    providerId: 'tjk_sonuc_html',
    hostKey: 'test-403-host',
    fetcher: mock403Fetch,
  });
  assert.equal(res403.ok, false);
  assert.equal(res403.circuitBlocked, true);
  assert.equal(getProviderStatus('tjk_sonuc_html')?.status, 'BLOCKED');

  // Subsequent call on tripped host skips network call immediately
  let secondCalled = false;
  const mockThrowIfCalled = (async () => {
    secondCalled = true;
    return new Response('ok', { status: 200 });
  }) as unknown as typeof fetch;
  const resBlocked = await politeFetchText('https://www.tjk.org/TR/test-403-again', {
    providerId: 'tjk_sonuc_html',
    hostKey: 'test-403-host',
    fetcher: mockThrowIfCalled,
  });
  assert.equal(secondCalled, false);
  assert.equal(resBlocked.circuitBlocked, true);

  // Mock 429 Rate Limit -> QUOTA_EXHAUSTED & cooldown active
  const mock429Fetch = (async () =>
    new Response('Too Many Requests', {
      status: 429,
      headers: { 'Retry-After': '10' },
    })) as unknown as typeof fetch;
  const res429 = await politeFetchText('https://www.tjk.org/TR/test-429', {
    providerId: 'tjk_idman',
    hostKey: 'test-429-host',
    fetcher: mock429Fetch,
  });
  assert.equal(res429.ok, false);
  assert.equal(res429.status, 429);
  assert.equal(getProviderStatus('tjk_idman')?.status, 'QUOTA_EXHAUSTED');

  resetProviderCircuitBreaker();

  // Safe tjk.org link discovery (accepts HTTPS tjk.org, rejects off-domain & javascript:)
  const sampleHtml = `
    <div>
      <a href="/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari?csv=1">Resmi CSV İndir</a>
      <a href="https://ebayi.tjk.org/kronometrik/rapor.csv">Kronometrik Dereceler</a>
      <a href="https://evil.example.com/stewards.csv">Sahte CSV</a>
      <a href="javascript:alert(1)">Komiser Raporu</a>
    </div>
  `;
  const links = discoverTjkLinks(sampleHtml, 'https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari');
  assert.equal(links.length, 2);
  assert.ok(links.every((l) => l.url.startsWith('https://') && l.url.includes('tjk.org')));

  // CSV BOM + semicolon delimiter + formula injection neutralization
  const rawCsv = '\uFEFFAt;Derece;Ganyan;Not\nAT_1;1.24,50;3,45;=CMD("calc")\nAT_2;1.25,10;+12,00;-DROP';
  const parsed = parseTjkCsv(rawCsv);
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.headers[0], 'At');
  assert.equal(parsed.rows[0].Ganyan, '3,45');
  assert.ok(parsed.rows[0].Not.startsWith("'="));
  assert.ok(parsed.rows[1].Ganyan.startsWith("'+"));
  assert.ok(parsed.rows[1].Not.startsWith("'-"));
});

// 8. Seeded determinism on identical inputs
test('evaluateRaceIntelligence4 produces deterministic probabilities, seed, rankCI, and sampledOrders', () => {
  const raceA = makeRace(7, { code: 'DET_404' });
  const raceB = makeRace(7, { code: 'DET_404' });

  const out1 = evaluateRaceIntelligence4(raceA, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 2000,
  });
  const out2 = evaluateRaceIntelligence4(raceB, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 2000,
  });

  assert.equal(out1.seed, out2.seed);
  assert.deepEqual(out1.sampledOrders, out2.sampledOrders);
  raceA.horses.forEach((h) => {
    const o1 = out1.byHorseId.get(h.id)!;
    const o2 = out2.byHorseId.get(h.id)!;
    assert.equal(o1.winProbPct, o2.winProbPct);
    assert.equal(o1.top3ProbPct, o2.top3ProbPct);
    assert.equal(o1.top4ProbPct, o2.top4ProbPct);
    assert.deepEqual(o1.rankCI, o2.rankCI);
  });
});

// 9. AGF-only Altili & race predictions remain invariant when live Ganyan drops
test('Altili templates, bombs, banko, and probabilities stay invariant when live ganyan drops while AGF is present', () => {
  const buildCard = (dropGanyan: boolean): Hippodrome => {
    const races: Race[] = Array.from({ length: 6 }, (_, rIdx) => {
      const base = makeRace(6, {
        number: rIdx + 1,
        code: `AGF_R_${rIdx + 1}`,
        time: `${14 + rIdx}:00`,
      });
      if (dropGanyan) {
        base.horses = base.horses.map((h, hIdx) => ({
          ...h,
          // Simulate live ganyan collapsing from 18.0 -> 1.3 once races begin
          ganyan: hIdx === 4 ? 1.25 : hIdx === 0 ? 18.5 : h.ganyan,
        }));
      }
      return scoreRaceHorses(base, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
        monteCarloIterations: 1500,
      });
    });

    return {
      name: 'İstanbul Veliefendi',
      city: 'İstanbul',
      key: 'istanbul',
      code: '1',
      date: '20261127',
      races,
    };
  };

  const hippoBefore = buildCard(false);
  const hippoAfterGanyanDrop = buildCard(true);

  hippoBefore.races.forEach((rBefore, idx) => {
    const rAfter = hippoAfterGanyanDrop.races[idx];
    rBefore.horses.forEach((hBefore, hIdx) => {
      const hAfter = rAfter.horses[hIdx];
      assert.equal(hBefore.predictionScore, hAfter.predictionScore);
      assert.equal(hBefore.scoreBreakdown?.winProbPct, hAfter.scoreBreakdown?.winProbPct);
      assert.equal(
        hBefore.scoreBreakdown?.impliedWinProbPct,
        hAfter.scoreBreakdown?.impliedWinProbPct
      );
    });
  });

  const dashBefore = buildHippodromeDashboard(hippoBefore, 'second');
  const dashAfter = buildHippodromeDashboard(hippoAfterGanyanDrop, 'second');

  assert.equal(dashBefore.topBanko?.horse.id, dashAfter.topBanko?.horse.id);
  assert.deepEqual(
    dashBefore.bombs.map((b) => b.horse.id),
    dashAfter.bombs.map((b) => b.horse.id)
  );
  assert.deepEqual(
    dashBefore.surpriseDoubles.map((d) => `${d.raceNumber}:${d.horseA.id},${d.horseB.id}`),
    dashAfter.surpriseDoubles.map((d) => `${d.raceNumber}:${d.horseA.id},${d.horseB.id}`)
  );
  assert.deepEqual(
    dashBefore.templates.map((t) =>
      t.legs.map((l) => `${l.raceNumber}:${l.horses.map((x) => x.horse.id).join(',')}`)
    ),
    dashAfter.templates.map((t) =>
      t.legs.map((l) => `${l.raceNumber}:${l.horses.map((x) => x.horse.id).join(',')}`)
    )
  );
});

// 10. LockedHippodromeRecord immutability prevents overwriting once calibrated & locked
test('saveLockedHippodrome locks calibrated predictions permanently and rejects overwrites', async () => {
  const uniqueKey = `test_hippo_${Date.now()}`;
  const scoredRace = scoreRaceHorses(makeRace(4, { code: 'LOCK_1' }), 'Ankara', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 800,
  });

  const originalLock: LockedHippodromeRecord = {
    lockKey: `20261127_${uniqueKey}`,
    raceDate: '20261127',
    hippoKey: uniqueKey,
    hippodromeName: 'Ankara 75. Yıl',
    lockedAtMs: Date.now(),
    calibrationDays: 20,
    modelVersionId: 'v4_test_lock',
    calibratedSettings: { ...DEFAULT_ALGORITHM_SETTINGS, softmaxTemperature: 0.88 },
    softmaxTemperature: 0.88,
    calibrationSummary: {
      daysAnalyzed: 20,
      totalRacesAnalyzed: 180,
      beforeLogLoss: 1.81,
      afterLogLoss: 1.62,
      afterEcePct: 2.1,
      afterTop1PlaceRatePct: 58.2,
      afterTop3CoveragePct: 54.4,
    },
    lockedRaces: [scoredRace],
  };

  const first = await saveLockedHippodrome(originalLock);
  assert.equal(first.saved, true);

  const tamperedLock: LockedHippodromeRecord = {
    ...originalLock,
    softmaxTemperature: 1.25,
    lockedRaces: [
      {
        ...scoredRace,
        horses: scoredRace.horses.map((h) => ({ ...h, predictionScore: 11 })),
      },
    ],
  };

  const second = await saveLockedHippodrome(tamperedLock);
  assert.equal(second.saved, false);
  assert.equal(second.record.softmaxTemperature, 0.88);
  assert.equal(
    second.record.lockedRaces[0].horses[0].predictionScore,
    scoredRace.horses[0].predictionScore
  );

  const loaded = await loadLockedHippodrome('20261127', uniqueKey);
  assert.equal(loaded?.modelVersionId, 'v4_test_lock');
  assert.equal(
    loaded?.lockedRaces[0].horses[0].predictionScore,
    scoredRace.horses[0].predictionScore
  );
});

// 11. Open-Meteo URL includes soil_moisture_0_to_7cm, wind_gusts_10m, surface_pressure
test('buildOpenMeteoUrl requests soil_moisture_0_to_7cm, wind_gusts_10m, and surface_pressure', () => {
  const futureReq = buildOpenMeteoUrl({
    lat: 40.985,
    lon: 28.887,
    startIso: '2026-11-27',
    endIso: '2026-11-28',
    isHistoricalReconstructed: false,
  });
  assert.ok(futureReq.url.includes('soil_moisture_0_to_7cm'));
  assert.ok(futureReq.url.includes('wind_gusts_10m'));
  assert.ok(futureReq.url.includes('surface_pressure'));

  const pastReq = buildOpenMeteoUrl({
    lat: 39.946,
    lon: 32.735,
    startIso: '2026-11-09',
    endIso: '2026-11-10',
    isHistoricalReconstructed: true,
  });
  assert.ok(pastReq.url.includes('historical-forecast-api.open-meteo.com'));
  assert.ok(pastReq.url.includes('soil_moisture_0_to_7cm'));
});

// 12. Empirical 20-day priors & soil moisture update valuation while keeping Model A strictly AGF-free
test('Empirical priors (Trainer/Jockey/Sire) and soil moisture impact logits cleanly without AGF leakage', () => {
  assert.equal(FUNDAMENTAL_FEATURE_KEYS.length, 20);
  assert.doesNotThrow(() => assertFundamentalOnly([...FUNDAMENTAL_FEATURE_KEYS]));

  const jockeys = new Map<string, EmpiricalCounterBucket>([
    ['id:100', { label: 'G.KOCAKAYA', starts: 20, wins: 8, top3: 14 }],
  ]);
  const trainers = new Map<string, EmpiricalCounterBucket>([
    ['name:a kaya', { label: 'A.KAYA', starts: 18, wins: 7, top3: 13 }],
  ]);
  const sires = new Map<string, EmpiricalCounterBucket>([
    ['name:turbo', { label: 'TURBO', starts: 25, wins: 9, top3: 16 }],
  ]);
  const priors: EmpiricalEntityPriors = buildEmpiricalEntityPriorsFromBuckets(
    jockeys,
    trainers,
    sires,
    40
  );

  const raceBase = makeRace(6, { code: 'EMP_2026', surface: 'ÇİM' });
  raceBase.horses = raceBase.horses.map((h, idx) =>
    idx === 1
      ? {
          ...h,
          jockey: 'G.KOCAKAYA',
          jockeyCode: '100',
          trainer: 'A.KAYA',
          father: 'TURBO',
          pastRaces: [
            makePastRace({
              surface: 'Çim (Ağır)',
              surfaceType: 'ÇİM',
              trackCondition: 'Ağır',
              position: 1,
            }),
          ],
        }
      : h
  );

  const wetWeather: HourlyWeatherMetrics = {
    rain3hMm: 2.0,
    rain6hMm: 4.5,
    rain24hMm: 8.5,
    rain72hMm: 14.0,
    windSpeedKmh: 26,
    windDirDeg: 210,
    windGustsKmh: 42,
    surfacePressureHpa: 1022,
    soilMoisture0to7cm: 0.37,
    tempC: 14,
    humidityPct: 86,
    surfaceModifier: 'Yağışlı / Ağır Pist',
    source: 'OPEN_METEO_FORECAST',
    fetchedAt: Date.now(),
  };

  const withoutPriors = evaluateRaceIntelligence4(raceBase, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 800,
  });
  const withPriorsAndMoisture = evaluateRaceIntelligence4(
    raceBase,
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    {
      monteCarloIterations: 800,
      empiricalPriors: priors,
      hourlyWeather: wetWeather,
    }
  );

  const h1Before = withoutPriors.byHorseId.get(raceBase.horses[1].id)!;
  const h1After = withPriorsAndMoisture.byHorseId.get(raceBase.horses[1].id)!;
  assert.ok(h1After.fundamentalLogit > h1Before.fundamentalLogit);
  assert.ok(withPriorsAndMoisture.trackVariantSec > withoutPriors.trackVariantSec);

  // Confirm Model A Fundamental probabilities remain 100% invariant if AGF/Ganyan is scrambled
  const raceMarketScrambled: Race = {
    ...raceBase,
    horses: raceBase.horses.map((h, idx) => ({
      ...h,
      agfPercentage: idx === 5 ? 65 : 1,
      ganyan: idx === 5 ? 1.2 : 45,
    })),
  };
  const outScrambled = evaluateRaceIntelligence4(
    raceMarketScrambled,
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    {
      monteCarloIterations: 800,
      empiricalPriors: priors,
      hourlyWeather: wetWeather,
    }
  );
  raceBase.horses.forEach((h) => {
    assert.equal(
      withPriorsAndMoisture.byHorseId.get(h.id)!.fundamentalWinProbPct,
      outScrambled.byHorseId.get(h.id)!.fundamentalWinProbPct
    );
  });
});

// 13. Anti-chalk valuation: evidence-backed low-AGF underdog (prep run + fast time + sharp gallop + weight/surface fit) climbs into Top-1/Top-2
test('Evidence-backed low-AGF runner climbs into Top-1 or Top-2 ahead of vulnerable high-AGF chalk while Model A stays AGF-free', () => {
  const chalkFavorite = makeHorse(1, {
    id: 'chalk_fav_1',
    name: 'AGIR_FAVORI',
    startNumber: '1',
    agfPercentage: 44,
    agf2Percentage: 42,
    agfRank: 1,
    ganyan: 1.75,
    weight: 61,
    handicap: 58,
    son20: 10,
    daysSinceLastRace: 95,
    lastSix: '156K54',
    lastSixClean: '15654',
    pastRaces: [
      makePastRace({
        distance: 1400,
        surface: 'Çim',
        surfaceType: 'ÇİM',
        position: 5,
        timeSeconds: 87.2,
        speedPer100m: 6.23,
        secondsBehindWinner: 2.1,
      }),
      makePastRace({
        date: '10.08.2026',
        dateTimestamp: new Date('2026-08-10T12:00:00Z').getTime(),
        distance: 1400,
        surface: 'Çim',
        surfaceType: 'ÇİM',
        position: 4,
        timeSeconds: 87.0,
        speedPer100m: 6.21,
        secondsBehindWinner: 1.8,
        raceCode: '88001',
      }),
    ],
    gallops: [],
  });

  const midRunners = [2, 3, 4, 5].map((idx) =>
    makeHorse(idx, {
      agfPercentage: 15 - idx,
      agf2Percentage: 14 - idx,
      agfRank: idx,
      ganyan: 4.5 + idx * 1.5,
      weight: 57,
      handicap: 62 - idx,
      son20: 13,
      daysSinceLastRace: 28,
      pastRaces: [
        makePastRace({
          distance: 1400,
          surface: 'Kum',
          surfaceType: 'KUM',
          position: 4,
          timeSeconds: 85.9 + idx * 0.25,
          speedPer100m: 6.14 + idx * 0.02,
          secondsBehindWinner: 1.1,
        }),
      ],
    })
  );

  const sharpUnderdog = makeHorse(6, {
    id: 'sharp_underdog_6',
    name: 'KESKIN_SUPRIZ',
    startNumber: '6',
    agfPercentage: 5,
    agf2Percentage: 5,
    agfRank: 6,
    ganyan: 16.5,
    weight: 53,
    handicap: 74,
    son20: 19,
    daysSinceLastRace: 21,
    lastSix: '62K12K',
    lastSixClean: '6212',
    pastRaces: [
      makePastRace({
        date: '05.11.2026',
        dateTimestamp: new Date('2026-11-05T12:00:00Z').getTime(),
        distance: 1400,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 2,
        timeSeconds: 82.3,
        speedPer100m: 5.88,
        secondsBehindWinner: 0.12,
        raceCode: '91001',
      }),
      makePastRace({
        date: '15.10.2026',
        dateTimestamp: new Date('2026-10-15T12:00:00Z').getTime(),
        distance: 1400,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 1,
        timeSeconds: 82.5,
        speedPer100m: 5.89,
        secondsBehindWinner: 0,
        raceCode: '91002',
      }),
      makePastRace({
        date: '12.08.2026',
        dateTimestamp: new Date('2026-08-12T12:00:00Z').getTime(),
        distance: 1400,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 6,
        timeSeconds: 84.8,
        speedPer100m: 6.06,
        secondsBehindWinner: 1.9,
        raceCode: '91003',
      }),
    ],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 6,
        firsts: 3,
        seconds: 2,
        thirds: 0,
        fourths: 0,
        fifths: 0,
        earnings: '650.000',
        winRate: 50,
        placeRate: 83,
      },
    ],
    gallops: [
      {
        date: '23.11.2026',
        dateTimestamp: new Date('2026-11-23T06:00:00Z').getTime(),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'Ç',
        jockey: 'G.KOCAKAYA',
        t800: '0.47.20',
        t400: '0.23.40',
        t200: '0.11.80',
        pacePer200m: 11.8,
      },
    ],
  });

  const race = makeRace(6, {
    code: 'ANTI_CHALK_13',
    surface: 'Kum',
    surfaceLabel: 'Kum',
    distance: '1400m',
    distanceMeters: 1400,
  });
  race.horses = [chalkFavorite, ...midRunners, sharpUnderdog];

  const scored = scoreRaceHorses(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 2000,
  });

  const byScore = [...scored.horses].sort((a, b) => b.predictionScore - a.predictionScore);
  const byWinProb = [...scored.horses].sort(
    (a, b) => (b.scoreBreakdown?.winProbPct ?? 0) - (a.scoreBreakdown?.winProbPct ?? 0)
  );

  const scoreRank = byScore.findIndex((h) => h.id === 'sharp_underdog_6') + 1;
  const probRank = byWinProb.findIndex((h) => h.id === 'sharp_underdog_6') + 1;

  assert.ok(scoreRank >= 1 && scoreRank <= 2, `Expected scoreRank <= 2, got ${scoreRank}`);
  assert.ok(probRank >= 1 && probRank <= 2, `Expected probRank <= 2, got ${probRank}`);

  // Model A fundamentalWinProbPct must remain strictly invariant to AGF changes
  const raceScrambled: Race = {
    ...race,
    horses: race.horses.map((h) => ({
      ...h,
      agfPercentage: h.id === 'sharp_underdog_6' ? 60 : 5,
      agfRank: h.id === 'sharp_underdog_6' ? 1 : 6,
      ganyan: h.id === 'sharp_underdog_6' ? 1.4 : 25,
    })),
  };
  const outBase = evaluateRaceIntelligence4(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });
  const outScrambled = evaluateRaceIntelligence4(raceScrambled, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });
  race.horses.forEach((h) => {
    assert.equal(
      outBase.byHorseId.get(h.id)!.fundamentalWinProbPct,
      outScrambled.byHorseId.get(h.id)!.fundamentalWinProbPct
    );
  });
});

// 14. Historical AGF shift & direction contribute to Model B & scoring while Model A stays 100% isolated
test('Historical AGF trend detects rising support & fallen-favorite value rebound without leaking into Model A', () => {
  const risingHorse = makeHorse(1, {
    id: 'agf_rise_1',
    agfPercentage: 24,
    agf2Percentage: 26,
    agfRank: 2,
    son20: 17,
    pastRaces: [
      makePastRace({ position: 2, agfPct: 9.5, ganyan: 8.6 }),
      makePastRace({ position: 3, agfPct: 8.0, ganyan: 10.2, raceCode: '103111' }),
    ],
  });

  const fallenFavHorse = makeHorse(2, {
    id: 'agf_rebound_2',
    agfPercentage: 7,
    agf2Percentage: 7.5,
    agfRank: 5,
    son20: 16,
    pastRaces: [
      makePastRace({ position: 2, secondsBehindWinner: 0.25, agfPct: 28, ganyan: 2.9 }),
      makePastRace({ position: 1, agfPct: 24, ganyan: 3.3, raceCode: '103112' }),
    ],
  });

  const steadyRunners = [3, 4, 5].map((idx) =>
    makeHorse(idx, {
      agfPercentage: 15,
      agf2Percentage: 15,
      agfRank: idx,
      pastRaces: [makePastRace({ position: 3, agfPct: 15, ganyan: 5.4 })],
    })
  );

  const race = makeRace(5, { code: 'AGF_TREND_14' });
  race.horses = [risingHorse, fallenFavHorse, ...steadyRunners];

  const riseTrend = computeHistoricalAgfTrend(risingHorse, race, true, true);
  assert.equal(riseTrend.direction, 'Yükselen');
  assert.equal(riseTrend.isConfirmedRise, true);
  assert.ok(riseTrend.agfShiftPct > 10);
  assert.ok(riseTrend.scoreContribution > 0);
  assert.ok(riseTrend.marketLogitDelta > 0);

  const reboundTrend = computeHistoricalAgfTrend(fallenFavHorse, race, true, true);
  assert.equal(reboundTrend.direction, 'Düşen');
  assert.equal(reboundTrend.isValueRebound, true);
  assert.ok(reboundTrend.agfShiftPct < -10);
  assert.ok(reboundTrend.scoreContribution > 0);
  assert.ok(reboundTrend.marketLogitDelta > 0);

  const scored = scoreRaceHorses(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1500,
  });
  const scoredRebound = scored.horses.find((h) => h.id === 'agf_rebound_2')!;
  assert.equal(scoredRebound.scoreBreakdown?.agfTrend?.isValueRebound, true);
  assert.ok(
    scoredRebound.scoreBreakdown?.surpriseSignals?.some((s) =>
      s.includes('Eski yüksek AGF')
    )
  );

  // Changing historical AGF / ganyan in pastRaces MUST NOT change Model A fundamentalWinProbPct
  const raceHistAltered: Race = {
    ...race,
    horses: race.horses.map((h) => ({
      ...h,
      agfPercentage: 18,
      agf2Percentage: 18,
      pastRaces: (h.pastRaces || []).map((pr) => ({
        ...pr,
        agfPct: 45,
        ganyan: 1.8,
      })),
    })),
  };
  const intelBase = evaluateRaceIntelligence4(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 1000,
  });
  const intelAltered = evaluateRaceIntelligence4(
    raceHistAltered,
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    { monteCarloIterations: 1000 }
  );
  race.horses.forEach((h) => {
    assert.equal(
      intelBase.byHorseId.get(h.id)!.fundamentalWinProbPct,
      intelAltered.byHorseId.get(h.id)!.fundamentalWinProbPct
    );
  });
});

// 15. Predictions never mutate automatically once official race results exist
test('Finished race predictions remain immutable under recalculateAllPrograms and enrichRaceWithHistories', async () => {
  const r1 = scoreRaceHorses(
    makeRace(5, { number: 1, code: 'FROZEN_1' }),
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    { monteCarloIterations: 900 }
  );
  const r2 = scoreRaceHorses(
    makeRace(5, { number: 2, code: 'OPEN_2' }),
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    { monteCarloIterations: 900 }
  );

  // Attach official results onto Race 1 only
  const finishedRace1: Race = {
    ...r1,
    hasOfficialResults: true,
    horses: r1.horses.map((h, idx) => ({
      ...h,
      officialResult: {
        rank: idx + 1,
        time: `1.24.${10 + idx * 5}`,
        margin: idx === 0 ? '' : '1 Boy',
      },
    })),
  };

  assert.equal(raceHasOfficialResults(finishedRace1), true);
  assert.equal(raceHasOfficialResults(r2), false);

  const response = {
    success: true,
    dateStr: '20261128',
    hippodromes: [
      {
        name: 'İstanbul Veliefendi',
        city: 'İstanbul',
        key: 'istanbul',
        code: '1',
        date: '20261128',
        races: [finishedRace1, r2],
      },
    ],
  };

  const mutatedSettings = {
    ...DEFAULT_ALGORITHM_SETTINGS,
    agfWeight: 100,
    formWeight: 0,
    speedWeight: 0,
    softmaxTemperature: 0.55,
  };

  const recalculated = recalculateAllPrograms(response, mutatedSettings);
  const afterR1 = recalculated.hippodromes[0].races[0];
  const afterR2 = recalculated.hippodromes[0].races[1];

  finishedRace1.horses.forEach((beforeH, idx) => {
    const afterH = afterR1.horses[idx];
    assert.equal(afterH.predictionScore, beforeH.predictionScore);
    assert.equal(afterH.scoreBreakdown?.winProbPct, beforeH.scoreBreakdown?.winProbPct);
    assert.equal(
      afterH.scoreBreakdown?.fundamentalWinProbPct,
      beforeH.scoreBreakdown?.fundamentalWinProbPct
    );
  });

  // Unfinished Race 2 should respond to setting changes
  const r2Changed = afterR2.horses.some(
    (h, idx) =>
      h.predictionScore !== r2.horses[idx].predictionScore ||
      h.scoreBreakdown?.winProbPct !== r2.horses[idx].scoreBreakdown?.winProbPct
  );
  assert.equal(r2Changed, true);

  // enrichRaceWithHistories must also leave finishedRace1 predictions untouched even if fetch runs
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('<html><body></body></html>', { status: 200 })) as typeof fetch;
  try {
    const enrichedFinished = await enrichRaceWithHistories(
      finishedRace1,
      'İstanbul',
      mutatedSettings
    );
    finishedRace1.horses.forEach((beforeH, idx) => {
      assert.equal(enrichedFinished.horses[idx].predictionScore, beforeH.predictionScore);
      assert.equal(
        enrichedFinished.horses[idx].scoreBreakdown?.winProbPct,
        beforeH.scoreBreakdown?.winProbPct
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// 16. Progressive instant-open streaming (Phase 1 onPartialReady + domestic-first order + Phase 2 background updates)
test('fetchRacingData streams domestic tracks first via onPartialReady and finishes weather/V4 enrichment in background', async () => {
  resetProviderCircuitBreaker();
  const originalFetch = globalThis.fetch;

  const makeMockFullJson = (cityName: string, raceNoStart: number) => ({
    hava: { HAVA_TR: 'Açık', SICAKLIK: 18, NEM: 52, GECE: false, KUM_TR: 'Normal' },
    KOSULAR: [
      {
        KOD: `${cityName}_${raceNoStart}`,
        KOSU_NO: 1,
        MESAFE: 1400,
        PIST: 'KUM',
        PISTADI_TR: 'Kum',
        SAAT: '14:30',
        CINSDETAY_TR: 'Handikap 15',
        ATLAR: [
          {
            KOD: `${cityName}_1`,
            NO: 1,
            AD: `${cityName.toUpperCase()} BIR`,
            YAS: '4y d a',
            KILO: '58',
            JOKEYADI: 'G.KOCAKAYA',
            AGF1: 35,
            AGFSIRA1: 1,
            HANDIKAP: 62,
            SON20: 15,
            KOSMAZ: false,
          },
          {
            KOD: `${cityName}_2`,
            NO: 2,
            AD: `${cityName.toUpperCase()} IKI`,
            YAS: '4y a a',
            KILO: '56',
            JOKEYADI: 'H.KARATAS',
            AGF1: 22,
            AGFSIRA1: 2,
            HANDIKAP: 58,
            SON20: 12,
            KOSMAZ: false,
          },
        ],
      },
    ],
  });

  globalThis.fetch = (async (input: string | URL | Request) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const decoded = decodeURIComponent(rawUrl);

    if (decoded.includes('open-meteo.com')) {
      return new Response(
        JSON.stringify({
          hourly: {
            time: ['2026-11-28T11:00'],
            precipitation: [0],
            wind_speed_10m: [10],
            wind_direction_10m: [180],
            wind_gusts_10m: [15],
            surface_pressure: [1014],
            soil_moisture_0_to_7cm: [0.18],
            temperature_2m: [19],
            relative_humidity_2m: [50],
          },
        }),
        { status: 200 }
      );
    }

    if (decoded.includes('/yarislar.json')) {
      return new Response(
        JSON.stringify([
          { KEY: 'gulfstream', KOD: '99', AD: 'Gulfstream Park ABD', YER: 'Gulfstream', YURTDISI: true },
          { KEY: 'istanbul', KOD: '1', AD: 'İstanbul Veliefendi', YER: 'İstanbul', GECE: false },
        ]),
        { status: 200 }
      );
    }

    if (decoded.includes('/full/gulfstream.json')) {
      await new Promise((r) => setTimeout(r, 90));
      return new Response(JSON.stringify(makeMockFullJson('Gulfstream', 1)), { status: 200 });
    }

    if (decoded.includes('/full/istanbul.json')) {
      return new Response(JSON.stringify(makeMockFullJson('İstanbul', 1)), { status: 200 });
    }

    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const partialSnapshots: Array<{ count: number; total: number; keys: string[] }> = [];
    const bgUpdatedKeys: string[] = [];

    let resolveBg!: () => void;
    const bgDonePromise = new Promise<void>((res) => {
      resolveBg = res;
    });

    const resp = await fetchRacingData(undefined, DEFAULT_ALGORITHM_SETTINGS, {
      onPartialReady: (partial, loadedCount, totalCount) => {
        partialSnapshots.push({
          count: loadedCount,
          total: totalCount,
          keys: partial.hippodromes.map((h) => h.key),
        });
      },
      onBackgroundUpdate: (hippo) => {
        bgUpdatedKeys.push(hippo.key);
      },
      onBackgroundComplete: () => {
        resolveBg();
      },
    });

    assert.equal(resp.success, true);
    assert.equal(resp.hippodromes.length, 2);
    // Domestic track must be ordered before foreign track
    assert.equal(resp.hippodromes[0].key, 'istanbul');
    assert.equal(resp.hippodromes[1].key, 'gulfstream');
    // At least an immediate partial snapshot arrived before full completion
    assert.ok(partialSnapshots.length >= 1);
    assert.equal(partialSnapshots[0].keys[0], 'istanbul');

    await bgDonePromise;
    assert.equal(bgUpdatedKeys.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// 17. Closest upcoming race time opens first ahead of evening/distant domestic and foreign bulletins
test('sortHippodromesByClosestTime prioritizes nearest active domestic track ahead of evening and foreign tracks', () => {
  const mkHippo = (key: string, name: string, city: string, times: string[], isNight = false): Hippodrome => ({
    key,
    name,
    city,
    code: key,
    date: '20261128',
    weather: {
      text: 'Açık',
      temperature: 18,
      humidity: 50,
      isNight,
      turfCondition: '',
      dirtCondition: 'Normal',
      turfWeight: 0,
      dirtWeight: 0,
    },
    races: times.map((time, idx) =>
      makeRace(4, { number: idx + 1, time, code: `${key}_${idx + 1}` })
    ),
  });

  const now1415 = 14 * 60 + 15; // 14:15 TR
  const adanaNight = mkHippo('adana', 'Adana Yeşiloba', 'Adana', ['18:30', '19:00', '19:30'], true);
  const ankaraDay = mkHippo('ankara', 'Ankara 75. Yıl', 'Ankara', ['13:30', '14:30', '15:00'], false);
  const izmirLate = mkHippo('izmir', 'İzmir Şirinyer', 'İzmir', ['15:30', '16:00'], false);
  const gulfstream = mkHippo('gulfstream', 'Gulfstream Park ABD', 'Gulfstream', ['14:20', '14:50'], false);

  const sorted = sortHippodromesByClosestTime(
    [adanaNight, gulfstream, izmirLate, ankaraDay],
    now1415
  );
  assert.deepEqual(
    sorted.map((h) => h.key),
    ['ankara', 'izmir', 'adana', 'gulfstream']
  );
  assert.equal(pickClosestUpcomingRaceIndex(ankaraDay, now1415), 1); // 14:30 race
});

// 18. High-AGF favorite (%62.5) with empty pastRaces is not inverted behind %1.0 unverified runner
test('Dominant %62.5 AGF standout stays ahead of %1.0 unverified runner when past histories are not loaded', () => {
  const race = makeRace(8, { code: 'LOW_HIST_GUARD', number: 2 });
  race.horses = race.horses.map((h, idx) => {
    if (idx === 0) {
      return {
        ...h,
        id: 'vekoma_10',
        name: 'VEKOMA LIGHT',
        startNumber: '10',
        agfPercentage: 62.5,
        agf2Percentage: 61.0,
        agfRank: 1,
        ganyan: 1.35,
        handicap: 42,
        son20: 15,
        pastRaces: [],
        gallops: [],
      };
    }
    return {
      ...h,
      id: `runner_${idx}`,
      name: `AT_${idx}`,
      startNumber: String(idx + 1),
      agfPercentage: idx === 1 ? 1.0 : 5.0,
      agf2Percentage: idx === 1 ? 1.0 : 5.0,
      agfRank: idx === 1 ? 8 : idx + 1,
      ganyan: idx === 1 ? 35 : 9,
      weight: idx === 1 ? 51 : 57,
      handicap: idx === 1 ? 45 : 40,
      son20: 12,
      pastRaces: [],
      gallops: [],
    };
  });

  const scored = scoreRaceHorses(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 900,
  });
  const ranked = [...scored.horses].sort((a, b) => b.predictionScore - a.predictionScore);
  assert.equal(ranked[0].startNumber, '10');
});

// 19. AI calibration patch clamps extreme values and strictly normalizes 6 core weights to sum=100
test('sanitizeAndNormalizeAiCalibrationPatch clamps bounds and normalizes weights to 100', () => {
  const quantWeights = {
    agfWeight: 16,
    formCloseWeight: 22,
    layoffTargetWeight: 12,
    speedGalopWeight: 19,
    handicapCityWeight: 19,
    synergyWeight: 12,
  };
  const patched = sanitizeAndNormalizeAiCalibrationPatch(
    {
      coreWeights: {
        agfWeight: 2, // below min 6 -> clamped to 6
        formCloseWeight: 60, // above max 32 -> clamped to 32
        layoffTargetWeight: 14,
        speedGalopWeight: 20,
        handicapCityWeight: 18,
        synergyWeight: 10,
      },
      advancedKnobs: {
        agfCeilingPct: 40, // clamped to 26
        surpriseSensitivity: 99, // clamped to 95
        kosuGormeSensitivity: 10, // clamped to 45
        gallopSharpnessWeight: 82,
        conditionFitSensitivity: 80,
        chalkPenaltyStrength: 75,
      },
      softmaxTemperature: 2.5, // clamped to 1.25
      strategySummary: 'Koşu görmüş ve idmanlı düşük AGF adayları öne çıkarıldı.',
      emphasisDirections: ['Koşu görmüşlük artırıldı'],
      knobChangesSummary: 'AGF tavanı dengelendi.',
      riskNote: 'İlk-4 koruması aktif.',
    },
    quantWeights,
    0.92,
    DEFAULT_ALGORITHM_SETTINGS
  );

  const sum = Object.values(patched.weights).reduce((a, b) => a + b, 0);
  assert.equal(sum, 100);
  assert.ok(patched.weights.agfWeight >= 4 && patched.weights.agfWeight <= 24);
  assert.equal(patched.knobs.agfCeilingPct, 26);
  assert.equal(patched.knobs.surpriseSensitivity, 95);
  assert.equal(patched.knobs.kosuGormeSensitivity, 45);
  assert.equal(patched.temperature, 1.25);

  const mergedEmpty = mergeAiCalibrationCandidate(
    [],
    quantWeights,
    0.92,
    DEFAULT_ALGORITHM_SETTINGS,
    patched
  );
  assert.equal(mergedEmpty.appliedVsQuantitative, true);
  assert.equal(mergedEmpty.knobs.gallopSharpnessWeight, 82);
});

// 20. Extended advanced calibration knobs modulate custom weight ranking deterministically
test('scoreHorsesWithCustomWeights responds to kosuGormeSensitivity and gallopSharpnessWeight knobs', () => {
  const race = makeRace(6, { code: 'KNOB_TEST', number: 4 });
  race.horses = race.horses.map((h, idx) => ({
    ...h,
    id: `knob_${idx}`,
    startNumber: String(idx + 1),
    agfPercentage: 12,
    agf2Percentage: 12,
    agfRank: 3,
    ganyan: 6.5,
    scoreBreakdown: {
      total: 60,
      isHistoryEnriched: true,
      confidence: 'Yüksek',
      insights: [],
      runningStyle: 'Takipçi',
      estimatedPacePer100m: 6.1,
      factors: [
        { key: 'agfWeight', label: 'AGF', score: 8, max: 16, ratio: 0.5, note: 'test' },
        {
          key: 'formCloseWeight',
          label: 'Koşu Görmüşlük',
          score: idx === 0 ? 21 : 8,
          max: 22,
          ratio: idx === 0 ? 0.95 : 0.36,
          note: 'test',
        },
        {
          key: 'layoffTargetWeight',
          label: 'Hedef',
          score: idx === 0 ? 11 : 5,
          max: 12,
          ratio: idx === 0 ? 0.92 : 0.42,
          note: 'test',
        },
        {
          key: 'speedGalopWeight',
          label: 'Galop',
          score: idx === 1 ? 18 : 7,
          max: 19,
          ratio: idx === 1 ? 0.95 : 0.37,
          note: 'test',
        },
        { key: 'handicapCityWeight', label: 'HP', score: 10, max: 19, ratio: 0.52, note: 'test' },
        { key: 'synergyWeight', label: 'Uyum', score: 7, max: 12, ratio: 0.58, note: 'test' },
      ],
    },
  }));

  const weights = {
    agfWeight: 16,
    formCloseWeight: 22,
    layoffTargetWeight: 12,
    speedGalopWeight: 19,
    handicapCityWeight: 19,
    synergyWeight: 12,
  };

  const formBoosted = scoreHorsesWithCustomWeights(race.horses, weights, 0.90, {
    kosuGormeSensitivity: 95,
    gallopSharpnessWeight: 45,
  });
  const gallopBoosted = scoreHorsesWithCustomWeights(race.horses, weights, 0.90, {
    kosuGormeSensitivity: 45,
    gallopSharpnessWeight: 95,
  });

  const horse0FormScore = formBoosted.find((x) => x.horse.id === 'knob_0')!.score;
  const horse0GallopScore = gallopBoosted.find((x) => x.horse.id === 'knob_0')!.score;
  assert.ok(horse0FormScore > horse0GallopScore);
});

// 21. Coupon engine selects verified reliable Banko over overhyped/high-uncertainty trap and builds coverage-calibrated Altılı templates
test('buildHippodromeDashboard picks safe Banko over fragile chalk trap and computes winning coverage metrics', () => {
  const buildRace = (raceNumber: number, mode: 'trap' | 'safe_banko' | 'chaotic'): Race => {
    const horses: Horse[] = Array.from({ length: mode === 'chaotic' ? 12 : 7 }, (_, i) => {
      const idx = i + 1;
      let score = 62 - idx * 3;
      let winProb = Math.max(3, 18 - idx * 2);
      let agf = Math.max(2, 16 - idx * 2);
      let uncertainty: 'Düşük' | 'Orta' | 'Yüksek' = 'Orta';
      let dq: 'A' | 'B' | 'C' | 'D' | 'E' = 'B';
      let isOverhypedRise = false;

      if (mode === 'trap' && idx === 1) {
        score = 80;
        winProb = 31;
        agf = 38;
        uncertainty = 'Yüksek';
        dq = 'D';
        isOverhypedRise = true;
      } else if (mode === 'trap' && idx === 2) {
        score = 73;
        winProb = 26;
        agf = 22;
      } else if (mode === 'safe_banko' && idx === 1) {
        score = 82;
        winProb = 41;
        agf = 36;
        uncertainty = 'Düşük';
        dq = 'A';
      } else if (mode === 'safe_banko' && idx === 2) {
        score = 67;
        winProb = 17;
        agf = 18;
      } else if (mode === 'chaotic') {
        score = 64 - idx * 1.1;
        winProb = 11 - idx * 0.4;
      }

      return makeHorse(idx, {
        id: `c_r${raceNumber}_h${idx}`,
        startNumber: String(idx),
        name: `AT_${raceNumber}_${idx}`,
        agfPercentage: agf,
        agf2Percentage: agf,
        agfRank: idx,
        ganyan: Number((85 / Math.max(2, agf)).toFixed(2)),
        predictionScore: score,
        scoreBreakdown: {
          total: score,
          isHistoryEnriched: true,
          confidence: uncertainty === 'Düşük' ? 'Yüksek' : 'Orta',
          insights: isOverhypedRise
            ? ['Riskli/şişmiş favori sinyali (2 kırılganlık: ağır siklet, tempo baskısı veya form açığı)']
            : [],
          runningStyle: 'Takipçi',
          estimatedPacePer100m: 6.1,
          winProbPct: winProb,
          top3ProbPct: Math.min(92, winProb * 2.1),
          top4ProbPct: Math.min(96, winProb * 2.3),
          dataQualityGrade: dq,
          uncertaintyLevel: uncertainty,
          modelDisagreement: uncertainty === 'Yüksek' ? 66 : 24,
          surpriseIndex: idx >= 4 ? 54 : 18,
          modelVsMarketEdgePct: idx === 4 ? 6.5 : 0,
          agfTrend: {
            todayAgfPct: agf,
            historicalAgfAvgPct: isOverhypedRise ? 10 : agf,
            previousAgfPct: agf,
            agfShiftPct: isOverhypedRise ? 28 : 0,
            agfRecentStepPct: 0,
            samePoolDeltaPct: 0,
            direction: isOverhypedRise ? 'Yükselen' : 'Sabit',
            historySamples: 3,
            scoreContribution: isOverhypedRise ? -2.2 : 1.0,
            marketLogitDelta: 0,
            isValueRebound: false,
            isConfirmedRise: mode === 'safe_banko' && idx === 1,
            isOverhypedRise,
            rationale: 'Test',
          },
          factors: [],
        },
      });
    });

    return {
      ...makeRace(horses.length, { number: raceNumber, code: `C_R_${raceNumber}`, time: `14:${10 + raceNumber * 5}` }),
      horses,
    };
  };

  const hippo: Hippodrome = {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'istanbul',
    code: '1',
    date: '20261129',
    races: [
      buildRace(1, 'trap'),
      buildRace(2, 'chaotic'),
      buildRace(3, 'safe_banko'),
      buildRace(4, 'chaotic'),
      buildRace(5, 'trap'),
      buildRace(6, 'chaotic'),
    ],
  };

  const dash = buildHippodromeDashboard(hippo, 'first');
  assert.ok(dash.topBanko, 'Top banko must be selected');
  // Race 3 is clean safe_banko (+24% prob gap, A-grade data) and MUST beat Race 1 trap (overhyped + Yüksek uncertainty)
  assert.equal(dash.topBanko.raceNumber, 3);

  const eko = dash.templates.find((t) => t.id === 'ekonomik')!;
  const gen = dash.templates.find((t) => t.id === 'genis')!;
  const risk = dash.templates.find((t) => t.id === 'riskli')!;

  assert.ok((eko.bankoCount ?? 0) >= 1);
  assert.equal(eko.legs.find((l) => l.raceNumber === 3)?.isBanko, true);
  assert.ok((gen.bankoCount ?? 0) >= 1, `Expected Geniş bankoCount >= 1, got ${gen.bankoCount}`);
  assert.ok(gen.combinationCount <= 432, `Expected Geniş combinations <= 432, got ${gen.combinationCount}`);
  assert.ok(
    (gen.avgCoveragePct ?? 0) >= (eko.avgCoveragePct ?? 0),
    `Expected Geniş avgCoveragePct (${gen.avgCoveragePct}) >= Eko (${eko.avgCoveragePct})`
  );
  assert.ok((gen.estimatedHitPct ?? 0) >= (eko.estimatedHitPct ?? 0));
  assert.equal(risk.legs.length, 6);

  // Confirm live Ganyan drop invariance inside couponEngine
  const mutatedLiveGny: Hippodrome = {
    ...hippo,
    races: hippo.races.map((r) => ({
      ...r,
      horses: r.horses.map((h) => ({ ...h, ganyan: h.startNumber === '5' ? 1.15 : 42 })),
    })),
  };
  const dashMutated = buildHippodromeDashboard(mutatedLiveGny, 'first');
  assert.equal(dashMutated.topBanko?.raceNumber, dash.topBanko?.raceNumber);
  assert.deepEqual(
    dashMutated.templates[0].legs.map((l) => l.horses.map((x) => x.horse.startNumber)),
    dash.templates[0].legs.map((l) => l.horses.map((x) => x.horse.startNumber))
  );
});

test('22. Pure-TS HTML parsers decode AtKosuBilgileri and IdmanIstatistikleri in Node without DOMParser', () => {
  assert.equal(typeof (globalThis as { DOMParser?: unknown }).DOMParser, 'undefined');

  const kosuHtml = `
    <html><body>
      <table id="istatistik">
        <tbody>
          <tr><td>Çim</td><td>6</td><td>3</td><td>2</td><td>0</td><td>0</td><td>1</td><td>950000t</td></tr>
          <tr><td>Kum</td><td>4</td><td>1</td><td>1</td><td>1</td><td>0</td><td>0</td><td>310000t</td></tr>
        </tbody>
      </table>
      <table id="queryTable">
        <tbody>
          <tr>
            <td>12.11.2026</td><td>İstanbul</td><td>1600</td><td>Çim : Normal</td>
            <td>1</td><td><a href="/Sonuclar/GunlukYarisSonuclari?KosuKodu=998877#998877">1.36.42</a></td><td>58,0</td><td>KG DB</td>
            <td>A. KURŞUN</td><td>4</td><td>3,45</td><td>G3</td><td>4+ İng</td><td>Şartlı 5</td>
            <td>10</td><td>-</td><td>88</td><td>420.000</td><td>18</td>
          </tr>
          <tr>
            <td>28.10.2026</td><td>Ankara</td><td>1400</td><td>Kum : Normal</td>
            <td>2</td><td>1.26.10</td><td>57,5</td><td>KG</td>
            <td>H. KARATAŞ</td><td>2</td><td>4,20</td><td>KV-6</td><td>3 Yaşlı</td><td>Şartlı 4</td>
            <td>8</td><td>-</td><td>85</td><td>280.000</td><td>16</td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;

  const parsedHistory = parseAtKosuBilgileriHTML(kosuHtml);
  assert.equal(parsedHistory.pastRaces.length, 2);
  assert.equal(parsedHistory.pastRaces[0].city, 'İstanbul');
  assert.equal(parsedHistory.pastRaces[0].distance, 1600);
  assert.equal(parsedHistory.pastRaces[0].position, 1);
  assert.equal(parsedHistory.pastRaces[0].ganyan, 3.45);
  assert.equal(parsedHistory.pastRaces[0].raceClass, 'Şartlı 5');
  assert.equal(parsedHistory.pastRaces[0].raceCode, '998877');
  assert.equal(parsedHistory.surfaceStats[0]?.category, 'Çim');
  assert.equal(parsedHistory.surfaceStats[0]?.firsts, 3);
  assert.equal(parsedHistory.surfaceStats[1]?.starts, 4);

  const idmanHtml = `
    <html><body>
      <table id="queryTable">
        <tbody>
          <tr>
            <td>TURBO</td><td>3y</td><td>İ</td><td>K</td>
            <td></td><td></td><td>1.03.50</td><td>0.49.80</td><td>0.36.40</td><td>0.23.60</td><td>0.11.70</td>
            <td>İyi</td><td>26.11.2026</td><td>İstanbul</td><td>İdman</td><td>Sentetik</td><td>Rahat</td><td>M. KAYA</td>
          </tr>
        </tbody>
      </table>
    </body></html>
  `;

  const parsedGallops = parseIdmanIstatistikleriHTML(idmanHtml);
  assert.equal(parsedGallops.length, 1);
  assert.equal(parsedGallops[0].date, '26.11.2026');
  assert.ok(parsedGallops[0].pacePer200m !== null && parsedGallops[0].pacePer200m > 11 && parsedGallops[0].pacePer200m < 14);
  assert.equal(parsedGallops[0].surface, 'Sentetik');
});

test('23. Ekonomik Altılı does not force a risky Tek when zero legs qualify as safe banko', () => {
  const buildChaoticRace = (raceNumber: number): Race => {
    const horses = Array.from({ length: 6 }, (_, idx) =>
      makeHorse(idx + 1, {
        name: `DENGE_${raceNumber}_${idx + 1}`,
        agfPercentage: 18 - idx,
        ganyan: 4.5 + idx * 0.6,
        predictionScore: 73 - idx * 1.1,
        scoreBreakdown: {
          total: 73 - idx * 1.1,
          isHistoryEnriched: true,
          confidence: 'Orta',
          insights: [],
          runningStyle: 'Takipçi',
          estimatedPacePer100m: 6.1,
          winProbPct: 19 - idx * 1.2,
          fundamentalWinProbPct: 18 - idx * 1.0,
          top3ProbPct: 45 - idx * 2,
          top4ProbPct: 55 - idx * 2,
          uncertaintyLevel: 'Yüksek',
          dataQualityGrade: 'B',
          modelDisagreement: 62,
          surpriseIndex: 48,
          factors: [],
        },
      })
    );
    return {
      ...makeRace(horses.length, { number: raceNumber, code: `CH_${raceNumber}`, time: `15:${10 + raceNumber * 5}` }),
      horses,
    };
  };

  const hippo: Hippodrome = {
    name: 'Adana Yeşiloba',
    city: 'Adana',
    key: 'adana',
    code: '2',
    date: '20261129',
    races: [1, 2, 3, 4, 5, 6].map((n) => buildChaoticRace(n)),
  };

  const dash = buildHippodromeDashboard(hippo, 'first');
  const eko = dash.templates.find((t) => t.id === 'ekonomik')!;
  assert.equal(eko.bankoCount, 0);
  assert.ok(
    eko.legs.every((leg) => !leg.isBanko && leg.horses.length >= 2),
    'Ekonomik Altılı must cover at least 2 horses per leg when no safe banko exists'
  );
});

test('24. fetchRacingData retains today card from sonuclar/{today} before midnight even if program/{today} is emptied early', async () => {
  resetProviderCircuitBreaker();
  const originalFetch = globalThis.fetch;
  const todayStr = getDateString(0);
  const tomorrowStr = getDateString(1);

  globalThis.fetch = (async (input: string | URL | Request) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const decoded = decodeURIComponent(rawUrl);

    if (decoded.includes(`/program/${todayStr}/yarislar.json`)) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (decoded.includes(`/program/${tomorrowStr}/yarislar.json`)) {
      return new Response(
        JSON.stringify([{ KEY: 'izmir', KOD: '3', AD: 'İzmir Şirinyer', YER: 'İzmir', GECE: false }]),
        { status: 200 }
      );
    }
    if (decoded.includes(`/sonuclar/${todayStr}/yarislar.json`)) {
      return new Response(
        JSON.stringify([{ KEY: 'bursa', KOD: '4', AD: 'Bursa Osmangazi', YER: 'Bursa', GECE: false }]),
        { status: 200 }
      );
    }
    if (decoded.includes(`/sonuclar/${todayStr}/full/bursa.json`)) {
      return new Response(
        JSON.stringify({
          HAVA: { DURUM: 'Açık', SICAKLIK: 18, NEM: 48, GECE: false },
          KOSULAR: [
            {
              KOD: '91001',
              NO: 1,
              SAAT: '14:30',
              MESAFE: 1400,
              PIST: 'Kum',
              CINS: 'Handikap 15',
              ATLAR: [
                {
                  KOD: '101',
                  NO: 1,
                  AD: 'SONSUZ RÜZGAR',
                  YAS: '4y a a',
                  KILO: '58',
                  JOKEYADI: 'A. KURŞUN',
                  AGF1: 42,
                  AGFSIRA1: 1,
                  HANDIKAP: 66,
                  SON20: 17,
                  SONUC: 1,
                  DERECE: '1.26.40',
                  GANYAN: '2,35',
                  KOSMAZ: false,
                },
                {
                  KOD: '102',
                  NO: 2,
                  AD: 'KARTAL CAN',
                  YAS: '4y d a',
                  KILO: '57',
                  JOKEYADI: 'H. KARATAŞ',
                  AGF1: 28,
                  AGFSIRA1: 2,
                  HANDIKAP: 62,
                  SON20: 14,
                  SONUC: 2,
                  DERECE: '1.26.85',
                  GANYAN: '3,80',
                  KOSMAZ: false,
                },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const resp = await fetchRacingData(undefined, DEFAULT_ALGORITHM_SETTINGS);
    assert.equal(resp.success, true);
    assert.equal(resp.dateStr, todayStr, 'Must stay on todayStr rather than jumping to tomorrow prematurely');
    assert.equal(resp.hippodromes.length, 1);
    assert.equal(resp.hippodromes[0].key, 'bursa');
    assert.equal(resp.hippodromes[0].races[0].hasOfficialResults, true);
    assert.equal(resp.hippodromes[0].races[0].horses[0].officialResult?.ganyan, 2.35);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// 19. Post-layoff Top-5/close finishes (1st-3rd races back) + race-jockey ridden gallops boost Model A & score without AGF leakage
test('Post-layoff Top-5/close finish + race-jockey gallop boosts Model A logit and Banko score AGF-free', () => {
  const baseRace = makeRace(8, { code: 'LAYOFF_WK_01', surface: 'KUM' });
  const targetIdx = 2;
  const targetHorseBase = baseRace.horses[targetIdx];

  // Control: same horse without race-jockey gallop match and with poor post-layoff finish
  const controlHorse: Horse = {
    ...targetHorseBase,
    jockey: 'G.KOCAKAYA',
    gallops: [
      {
        date: '29/11/2026',
        dateTimestamp: Date.UTC(2026, 10, 29),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'R',
        jockey: 'İ.AKYAVUZ',
        t800: '0.53.10',
        t400: '0.26.55',
        pacePer200m: 13.28,
      },
    ],
    pastRaces: [
      makePastRace({ date: '15/11/2026', position: 8, secondsBehindWinner: 6.4 }),
      makePastRace({ date: '01/09/2026', position: 4, secondsBehindWinner: 2.0 }),
    ],
  };

  // Upgraded: 1st race after >45d layoff finished 4th within 1.1s + sharp recent gallop ridden by race jockey G.KOCAKAYA
  const upgradedHorse: Horse = {
    ...targetHorseBase,
    jockey: 'G.KOCAKAYA',
    gallops: [
      {
        date: '29/11/2026',
        dateTimestamp: Date.UTC(2026, 10, 29),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'ÇR',
        jockey: 'G.KOCAKAYA',
        t800: '0.49.40',
        t400: '0.24.40',
        pacePer200m: 12.2,
      },
    ],
    pastRaces: [
      makePastRace({ date: '15/11/2026', position: 4, secondsBehindWinner: 1.1 }),
      makePastRace({ date: '01/09/2026', position: 3, secondsBehindWinner: 1.4 }),
    ],
  };

  const controlRace: Race = {
    ...baseRace,
    horses: baseRace.horses.map((h, i) => (i === targetIdx ? controlHorse : h)),
  };
  const upgradedRace: Race = {
    ...baseRace,
    horses: baseRace.horses.map((h, i) => (i === targetIdx ? upgradedHorse : h)),
  };

  const scoredControl = scoreRaceHorses(controlRace, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS);
  const scoredUpgraded = scoreRaceHorses(upgradedRace, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS);

  const cHorse = scoredControl.horses.find((h) => h.id === targetHorseBase.id)!;
  const uHorse = scoredUpgraded.horses.find((h) => h.id === targetHorseBase.id)!;

  assert.ok(uHorse.predictionScore > cHorse.predictionScore);
  assert.ok(
    (uHorse.scoreBreakdown?.fundamentalWinProbPct ?? 0) >
      (cHorse.scoreBreakdown?.fundamentalWinProbPct ?? 0),
    `Expected upgraded fundamentalWinProbPct (${uHorse.scoreBreakdown?.fundamentalWinProbPct}) > control (${cHorse.scoreBreakdown?.fundamentalWinProbPct})`
  );
  assert.ok(
    (uHorse.scoreBreakdown?.surpriseSignals || []).includes('İdman jokeyi yarışa da biniyor'),
    'Expected work-jockey match in surpriseSignals'
  );
  assert.ok(
    (uHorse.scoreBreakdown?.expertPerspective?.jockeySurfaceVerdict || '').includes(
      'son idmanında da bizzat çalıştı'
    ),
    'Expected work-jockey note in jockeySurfaceVerdict'
  );
});

// 20. Geniş Altılı always includes >= 1 Tek and keeps combinations <= 432 even with 14-runner competitive legs
test('Geniş Altılı always locks at least 1 Tek and caps combinations within affordable limit', async () => {
  const { buildHippodromeDashboard } = await import('../services/couponEngine');
  const hippo: Hippodrome = {
    key: 'adana',
    name: 'Adana',
    city: 'Adana',
    date: '2026-12-01',
    races: Array.from({ length: 6 }, (_, legIdx) => {
      const race = makeRace(12, { code: `GEN_${legIdx + 1}`, surface: 'KUM' });
      return {
        ...race,
        number: legIdx + 1,
        time: `${14 + legIdx}:00`,
        horses: race.horses.map((h, hIdx) => ({
          ...h,
          predictionScore: Math.max(40, 82 - hIdx * 2.5 - (legIdx === 2 && hIdx === 0 ? -8 : 0)),
        })),
      };
    }),
  };

  const dash = buildHippodromeDashboard(hippo, 'first');
  const genis = dash.templates.find((c) => c.id === 'genis');
  assert.ok(genis, 'Geniş Altılı coupon must exist');
  assert.ok(
    (genis!.bankoCount ?? 0) >= 1,
    `Expected >= 1 Tek in Geniş Altılı, got ${genis!.bankoCount}`
  );
  assert.ok(
    genis!.combinationCount <= 432,
    `Expected Geniş Altılı combinations <= 432, got ${genis!.combinationCount}`
  );
});

// 21. normalizeBotWeights enforces exact sum=100 and BOT_WEIGHT_BOUNDS
test('normalizeBotWeights clamps bounds and preserves exact 100% weight sum', () => {
  const normalized = normalizeBotWeights({
    agfWeight: 99,
    formCloseWeight: 2,
    layoffTargetWeight: 80,
    speedGalopWeight: 50,
    handicapCityWeight: 0,
    synergyWeight: 40,
  });

  const sum = Object.values(normalized).reduce((s, v) => s + v, 0);
  assert.equal(sum, 100);
  (Object.keys(BOT_WEIGHT_BOUNDS) as Array<keyof typeof BOT_WEIGHT_BOUNDS>).forEach((k) => {
    assert.ok(
      normalized[k] >= BOT_WEIGHT_BOUNDS[k].min && normalized[k] <= BOT_WEIGHT_BOUNDS[k].max,
      `Weight ${k}=${normalized[k]} outside bounds`
    );
  });

  const fromMain = createBotConfigFromSettings(DEFAULT_ALGORITHM_SETTINGS, undefined, 'sync_main');
  assert.equal(fromMain.presetId, 'sync_main');
  assert.equal(
    fromMain.agfWeight +
      fromMain.formCloseWeight +
      fromMain.layoffTargetWeight +
      fromMain.speedGalopWeight +
      fromMain.handicapCityWeight +
      fromMain.synergyWeight,
    100
  );
});

// 22. GanyanBot verified predictions trigger idempotent learning ledger + bounded main calibration updates
test('evaluateBotPredictionsAgainstBulletin & deriveMainCalibrationImprovement learn idempotently without exceeding bounds', () => {
  const race1 = scoreRaceHorses(makeRace(6, { number: 1, code: 'BOT_LEARN_1' }), 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 700,
  });
  const sortedMain = [...race1.horses].sort((a, b) => b.predictionScore - a.predictionScore);
  // Let main model's 4th pick (#4 / low AGF) actually win official race, while GanyanBot puts it Top-1
  const surpriseWinner = {
    ...sortedMain[3],
    agfRank: 5,
    ganyan: 11.4,
  };
  const finishedRace1: Race = {
    ...race1,
    hasOfficialResults: true,
    horses: race1.horses.map((h) =>
      h.id === surpriseWinner.id
        ? {
            ...h,
            agfRank: 5,
            ganyan: 11.4,
            officialResult: { rank: 1, time: '1.23.40', margin: '', ganyan: 11.4, agfRank: 5 },
          }
        : {
            ...h,
            officialResult: { rank: 2, time: '1.23.90', margin: '1 Boy' },
          }
    ),
  };

  const hippo: Hippodrome = {
    key: 'istanbul',
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    date: '20261202',
    races: [finishedRace1],
  };

  const botCache: Record<string, GanyanBotCacheEntry> = {
    '20261202_istanbul_race_1': {
      mode: 'race',
      generatedAt: Date.now(),
      raceNumber: 1,
      configSnapshot: {
        ...DEFAULT_GANYANBOT_CONFIG,
        presetId: 'surprise_prep',
        agfWeight: 12,
        formCloseWeight: 26,
        layoffTargetWeight: 14,
        speedGalopWeight: 20,
        handicapCityWeight: 17,
        synergyWeight: 11,
        agfCeilingPct: 12,
        surpriseSensitivity: 90,
        chalkPenaltyStrength: 80,
      },
      result: {
        raceHeadline: 'Sürpriz aday öne çıkıyor',
        paceVerdict: 'Orta tempo; koşu görmüş sprint adayına uygun',
        rankedPicks: [
          {
            rank: 1,
            startNumber: surpriseWinner.startNumber,
            horseName: surpriseWinner.name,
            tag: 'Banko Adayı',
            confidencePct: 74,
            reason: 'Koşu görmüş ve galop keskinliği yüksek.',
          },
        ],
        bettingPlan: 'Tek veya ikili merkez',
        surpriseWarning: 'Düşük AGF değerli aday',
      },
    },
  };

  const firstEval = evaluateBotPredictionsAgainstBulletin(
    botCache,
    [hippo],
    EMPTY_BOT_LEARNING_LEDGER
  );
  assert.equal(firstEval.newlyGoodCount, 1);
  assert.equal(firstEval.ledger.goodCount, 1);
  assert.equal(firstEval.ledger.beatMainAlgoCount, 1);
  assert.equal(firstEval.ledger.entries[0].outcomeType, 'race_top1_win');

  // Re-evaluating the same cache + results must be 100% idempotent
  const secondEval = evaluateBotPredictionsAgainstBulletin(botCache, [hippo], firstEval.ledger);
  assert.equal(secondEval.newEntries.length, 0);
  assert.equal(secondEval.newlyGoodCount, 0);
  assert.equal(secondEval.ledger.entries.length, 1);

  // Bounded live calibration improvement respects lockedParamKeys & sum=100
  const mainSettingsWithLock = {
    ...DEFAULT_ALGORITHM_SETTINGS,
    lockedParamKeys: ['agfWeight', 'surpriseSensitivity'],
  };
  const { updatedSettings, changed, deltaSummary } = deriveMainCalibrationImprovement(
    mainSettingsWithLock,
    firstEval.ledger
  );
  assert.equal(changed, true);
  assert.ok(deltaSummary.length > 0);
  assert.equal(
    updatedSettings.agfWeight +
      updatedSettings.formCloseWeight +
      updatedSettings.layoffTargetWeight +
      updatedSettings.speedGalopWeight +
      updatedSettings.handicapCityWeight +
      updatedSettings.synergyWeight,
    100
  );
  // Locked knob must stay untouched
  assert.equal(updatedSettings.surpriseSensitivity, DEFAULT_ALGORITHM_SETTINGS.surpriseSensitivity);
  // Every weight change is bounded cleanly
  assert.ok(Math.abs(updatedSettings.formCloseWeight - DEFAULT_ALGORITHM_SETTINGS.formCloseWeight) <= 2);
});

// 23. Upgraded Saf Güç rewards recency/surface speed figures, weight-drop, and calibrated non-AGF weights while staying 100% AGF-free
test('Saf Güç (Model A) rewards surface-matched speed, weight drop, and non-AGF weights with zero AGF leakage', () => {
  const baseRace = makeRace(6, { number: 2, code: 'SAFGUC_1', surface: 'Çim', distanceMeters: 1600 });

  // Runner #1: strong recent Çim 1600m SF, heavy weight drop (60kg -> 54kg), equipment change
  // Runner #2: slower older Kum form, gaining weight (54kg -> 60kg), yet huge market AGF favorite
  const craftedHorses = baseRace.horses.map((h, idx) => {
    if (idx === 0) {
      return {
        ...h,
        weight: 54,
        agfPercentage: 5.5,
        agf2Percentage: 5.0,
        agfRank: 5,
        ganyan: 14.5,
        handicap: 74,
        lastSix: '121213',
        lastSixClean: '121213',
        equipment: 'KG DB SK',
        gallops: [
          {
            date: '30.11.2026',
            dateTimestamp: new Date('2026-11-30T08:00:00Z').getTime(),
            hippodrome: 'İstanbul',
            surface: 'Çim',
            workType: 'Galop',
            status: 'R',
            jockey: 'H.KARATAŞ',
            t800: '0.47.80',
            t400: '0.23.60',
            pacePer200m: 11.8,
          },
        ],
        pastRaces: [
          makePastRace({
            date: '20.11.2026',
            dateTimestamp: new Date('2026-11-20T12:00:00Z').getTime(),
            surface: 'Çim',
            surfaceType: 'ÇİM',
            distance: 1600,
            time: '1.34.80',
            timeSeconds: 94.8,
            speedPer100m: 5.925,
            position: 1,
            weight: 60,
            equipment: 'KG DB',
            handicap: 76,
            raceCode: 'SG_R1',
          }),
          makePastRace({
            date: '05.11.2026',
            dateTimestamp: new Date('2026-11-05T12:00:00Z').getTime(),
            surface: 'Çim',
            surfaceType: 'ÇİM',
            distance: 1600,
            time: '1.35.10',
            timeSeconds: 95.1,
            speedPer100m: 5.944,
            position: 2,
            weight: 59,
            equipment: 'KG DB',
            handicap: 74,
            raceCode: 'SG_R2',
          }),
        ],
      };
    }
    if (idx === 1) {
      return {
        ...h,
        weight: 60,
        agfPercentage: 46.0,
        agf2Percentage: 44.0,
        agfRank: 1,
        ganyan: 1.65,
        handicap: 58,
        lastSix: '564056',
        lastSixClean: '564056',
        pastRaces: [
          makePastRace({
            date: '10.09.2026',
            dateTimestamp: new Date('2026-09-10T12:00:00Z').getTime(),
            surface: 'Kum',
            surfaceType: 'KUM',
            distance: 1200,
            time: '1.16.20',
            timeSeconds: 76.2,
            speedPer100m: 6.35,
            position: 6,
            weight: 54,
            handicap: 55,
            raceCode: 'SG_R3',
          }),
        ],
      };
    }
    return h;
  });

  const raceA: Race = { ...baseRace, horses: craftedHorses };
  const raceScrambledAgf: Race = {
    ...baseRace,
    horses: craftedHorses.map((h, i) => ({
      ...h,
      agfPercentage: i === 0 ? 48 : i === 1 ? 3 : 10,
      agf2Percentage: i === 0 ? 47 : i === 1 ? 3 : 10,
      agfRank: i === 0 ? 1 : i === 1 ? 6 : i + 1,
      ganyan: i === 0 ? 1.5 : i === 1 ? 22.0 : 8.0,
    })),
  };

  const scoredA = scoreRaceHorses(raceA, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 800,
  });
  const scoredB = scoreRaceHorses(raceScrambledAgf, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 800,
  });

  const runner1A = scoredA.horses.find((h) => h.startNumber === '1')!;
  const runner2A = scoredA.horses.find((h) => h.startNumber === '2')!;
  const runner1B = scoredB.horses.find((h) => h.startNumber === '1')!;
  const runner2B = scoredB.horses.find((h) => h.startNumber === '2')!;

  // Runner #1 must dominate Saf Güç despite being 5.5% AGF vs #2's 46% AGF
  assert.ok(
    (runner1A.scoreBreakdown?.fundamentalWinProbPct || 0) > (runner2A.scoreBreakdown?.fundamentalWinProbPct || 0)
  );
  assert.ok((runner1A.scoreBreakdown?.safGucScore || 0) > (runner2A.scoreBreakdown?.safGucScore || 0));

  // Strict AGF-invariance on BOTH fundamentalWinProbPct AND safGucScore
  assert.equal(runner1A.scoreBreakdown?.fundamentalWinProbPct, runner1B.scoreBreakdown?.fundamentalWinProbPct);
  assert.equal(runner2A.scoreBreakdown?.fundamentalWinProbPct, runner2B.scoreBreakdown?.fundamentalWinProbPct);
  assert.equal(runner1A.scoreBreakdown?.safGucScore, runner1B.scoreBreakdown?.safGucScore);
  assert.equal(runner2A.scoreBreakdown?.safGucScore, runner2B.scoreBreakdown?.safGucScore);

  const sumFund = scoredA.horses.reduce((s, h) => s + (h.scoreBreakdown?.fundamentalWinProbPct || 0), 0);
  assert.ok(Math.abs(sumFund - 100) <= 0.6);
});

// 24. Calibrated Olasılık merges Saf Güç + Piyasa AGF + Kalibrasyon Değerlemesi with conservation & sensitivity
test('Calibrated Olasılık (Model B + predictionScore) combines Saf Güç, AGF, and Calibration settings accurately', () => {
  const baseRace = makeRace(7, { number: 3, code: 'CALIB_PROB_1', surface: 'Kum', distanceMeters: 1400 });

  // Compare chalky favorite under balanced calibration vs aggressive chalk-penalty + surprise calibration
  const chalkSettings = {
    ...DEFAULT_ALGORITHM_SETTINGS,
    agfWeight: 32,
    formCloseWeight: 22,
    layoffTargetWeight: 12,
    speedGalopWeight: 14,
    handicapCityWeight: 10,
    synergyWeight: 10,
    chalkPenaltyStrength: 0,
    surpriseSensitivity: 15,
    agfCeilingPct: 45,
  };

  const precisionSettings = {
    ...DEFAULT_ALGORITHM_SETTINGS,
    agfWeight: 12,
    formCloseWeight: 26,
    layoffTargetWeight: 14,
    speedGalopWeight: 20,
    handicapCityWeight: 16,
    synergyWeight: 12,
    chalkPenaltyStrength: 88,
    surpriseSensitivity: 85,
    agfCeilingPct: 14,
  };

  const outChalk = scoreRaceHorses(baseRace, 'İstanbul', chalkSettings, { monteCarloIterations: 1000 });
  const outPrecision = scoreRaceHorses(baseRace, 'İstanbul', precisionSettings, { monteCarloIterations: 1000 });

  const sumChalk = outChalk.horses.reduce((s, h) => s + (h.scoreBreakdown?.winProbPct || 0), 0);
  const sumPrecision = outPrecision.horses.reduce((s, h) => s + (h.scoreBreakdown?.winProbPct || 0), 0);
  assert.ok(Math.abs(sumChalk - 100) <= 0.6);
  assert.ok(Math.abs(sumPrecision - 100) <= 0.6);

  const favChalk = outChalk.horses.find((h) => h.startNumber === '1')!;
  const favPrecision = outPrecision.horses.find((h) => h.startNumber === '1')!;

  // Chalk favorite has AGF=29%, rank=1; precision settings with agfCeiling=14 & chalkPenalty=88 should trim its share vs chalk settings
  assert.ok(
    (favPrecision.scoreBreakdown?.winProbPct || 0) < (favChalk.scoreBreakdown?.winProbPct || 0),
    'Precision calibration should trim heavy AGF favorite probability when chalk penalty & AGF ceiling are active'
  );

  // Every horse must carry bounded calibratedDetail attribution summing to ~100%
  for (const h of outPrecision.horses) {
    const bd = h.scoreBreakdown!;
    assert.ok(typeof bd.safGucScore === 'number' && bd.safGucScore >= 10 && bd.safGucScore <= 99);
    assert.ok(bd.calibratedDetail, 'calibratedDetail must be attached to ScoreBreakdown');
    assert.equal(
      bd.calibratedDetail!.safGucSharePct + bd.calibratedDetail!.marketSharePct,
      100
    );
    assert.ok(bd.calibratedDetail!.reconciliationSummary.includes('Saf Güç %'));
    assert.ok(bd.calibratedDetail!.reconciliationSummary.includes('AGF %'));
    assert.ok(bd.calibratedDetail!.reconciliationSummary.includes('Kalib.'));
    assert.ok(h.predictionScore >= 10 && h.predictionScore <= 99);
  }
});

// 25. Pre-race-only gallop filtering, race-jockey preference over clock times, and zero volume inflation
test('Only pre-race gallops count, race-jockey match beats fast stopwatch clock, and gallop count adds zero bonus', () => {
  const targetDate = '20261202';
  const baseRace = makeRace(6, {
    number: 4,
    code: 'PRE_WORK_ONLY',
    surface: 'Kum',
    distanceMeters: 1400,
    raceDate: targetDate,
  });

  const sharedPastRaces: PastRace[] = [
    makePastRace({
      date: '20/11/2026',
      dateTimestamp: Date.UTC(2026, 10, 20),
      position: 3,
      timeSeconds: 85.4,
      speedPer100m: 6.1,
      raceCode: 'PW_PREV_1',
    }),
    makePastRace({
      date: '02/11/2026',
      dateTimestamp: Date.UTC(2026, 10, 2),
      position: 4,
      timeSeconds: 86.0,
      speedPer100m: 6.14,
      raceCode: 'PW_PREV_2',
    }),
  ];

  // Horse 1: Only post-race gallop (05/12/2026) and pre-previous-race gallop (18/11/2026 <= 20/11/2026) -> 0 valid pre-race gallops
  const invalidWorkHorse = makeHorse(1, {
    id: 'pw_invalid',
    jockey: 'G.KOCAKAYA',
    daysSinceLastRace: 12,
    pastRaces: sharedPastRaces,
    gallops: [
      {
        date: '05/12/2026',
        dateTimestamp: Date.UTC(2026, 11, 5),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'ÇR',
        jockey: 'G.KOCAKAYA',
        t800: '0.47.50',
        t400: '0.23.50',
        pacePer200m: 11.75,
      },
      {
        date: '18/11/2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'ÇR',
        jockey: 'G.KOCAKAYA',
        t800: '0.48.20',
        t400: '0.24.00',
        pacePer200m: 12.0,
      },
    ],
  });

  const invalidFiltered = filterPreRaceGallops(invalidWorkHorse, targetDate, 24);
  assert.equal(invalidFiltered.hasPreRaceWork, false);
  assert.equal(invalidFiltered.preRaceGallops.length, 0);
  const invalidJockeySignal = evaluateWorkJockeyGallopSignal(invalidWorkHorse, targetDate);
  assert.equal(invalidJockeySignal.preRaceWorked, false);
  assert.equal(invalidJockeySignal.matched, false);
  assert.equal(invalidJockeySignal.signal, 0);

  // Horse 2: 1 valid pre-race gallop (29/11/2026) ridden by race jockey G.KOCAKAYA with slow stopwatch time
  const singleRaceJockeyHorse = makeHorse(1, {
    id: 'pw_single_jockey',
    jockey: 'G.KOCAKAYA',
    daysSinceLastRace: 12,
    pastRaces: sharedPastRaces,
    gallops: [
      {
        date: '29/11/2026',
        dateTimestamp: Date.UTC(2026, 10, 29),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Kenter',
        status: 'R',
        jockey: 'G.KOCAKAYA',
        t800: '0.53.20',
        t400: '0.26.60',
        pacePer200m: 13.3,
      },
    ],
  });

  // Horse 3: 7 fast-clocked valid pre-race gallops ridden by an exercise jockey (NOT G.KOCAKAYA)
  const sevenFastOtherJockeyHorse = makeHorse(1, {
    id: 'pw_seven_fast_other',
    jockey: 'G.KOCAKAYA',
    daysSinceLastRace: 12,
    pastRaces: sharedPastRaces,
    gallops: [22, 23, 24, 25, 26, 28, 29].map((day) => ({
      date: `${day}/11/2026`,
      dateTimestamp: Date.UTC(2026, 10, day),
      hippodrome: 'İstanbul',
      surface: 'Kum',
      workType: 'Galop',
      status: 'ÇR',
      jockey: 'İ.AKYAVUZ',
      t800: '0.46.80',
      t400: '0.23.30',
      pacePer200m: 11.65,
    })),
  });

  // Horse 4: Same 1 valid race-jockey gallop PLUS 6 extra pre-race gallops (testing zero volume inflation)
  const sevenWithRaceJockeyHorse = makeHorse(1, {
    id: 'pw_seven_with_jockey',
    jockey: 'G.KOCAKAYA',
    daysSinceLastRace: 12,
    pastRaces: sharedPastRaces,
    gallops: [
      {
        date: '29/11/2026',
        dateTimestamp: Date.UTC(2026, 10, 29),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Kenter',
        status: 'R',
        jockey: 'G.KOCAKAYA',
        t800: '0.53.20',
        t400: '0.26.60',
        pacePer200m: 13.3,
      },
      ...[22, 23, 24, 25, 26, 28].map((day) => ({
        date: `${day}/11/2026`,
        dateTimestamp: Date.UTC(2026, 10, day),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'ÇR',
        jockey: 'G.KOCAKAYA',
        t800: '0.48.20',
        t400: '0.24.00',
        pacePer200m: 12.0,
      })),
    ],
  });

  const runVariant = (candidate: Horse) =>
    scoreRaceHorses(
      {
        ...baseRace,
        horses: baseRace.horses.map((h, i) => (i === 0 ? candidate : h)),
      },
      'İstanbul',
      DEFAULT_ALGORITHM_SETTINGS,
      { monteCarloIterations: 900 }
    ).horses.find((h) => h.id === candidate.id)!;

  const outInvalid = runVariant(invalidWorkHorse);
  const outSingleJockey = runVariant(singleRaceJockeyHorse);
  const outSevenOther = runVariant(sevenFastOtherJockeyHorse);
  const outSevenJockey = runVariant(sevenWithRaceJockeyHorse);

  assert.equal(outInvalid.scoreBreakdown?.workoutReadiness?.preRaceWorked, false);
  assert.equal(outInvalid.scoreBreakdown?.workoutReadiness?.label, 'Güncel İdman Yok');

  assert.equal(outSingleJockey.scoreBreakdown?.workoutReadiness?.preRaceWorked, true);
  assert.equal(outSingleJockey.scoreBreakdown?.workoutReadiness?.raceJockeyWorked, true);
  assert.equal(outSingleJockey.scoreBreakdown?.workoutReadiness?.label, 'İdmanlı · Kendi Jokeyi');

  assert.equal(outSevenOther.scoreBreakdown?.workoutReadiness?.preRaceWorked, true);
  assert.equal(outSevenOther.scoreBreakdown?.workoutReadiness?.raceJockeyWorked, false);
  assert.equal(outSevenOther.scoreBreakdown?.workoutReadiness?.label, 'İdmanlı');

  // Pre-race workout > no valid pre-race workout
  assert.ok(
    (outSingleJockey.scoreBreakdown?.fundamentalWinProbPct || 0) >
      (outInvalid.scoreBreakdown?.fundamentalWinProbPct || 0)
  );
  assert.ok(outSingleJockey.predictionScore > outInvalid.predictionScore);

  // 1 slow race-jockey pre-race workout > 7 fast non-race-jockey workouts
  assert.ok(
    (outSingleJockey.scoreBreakdown?.fundamentalWinProbPct || 0) >=
      (outSevenOther.scoreBreakdown?.fundamentalWinProbPct || 0)
  );
  assert.ok(outSingleJockey.predictionScore > outSevenOther.predictionScore);

  // Zero volume inflation: 7 workouts does not meaningfully inflate Saf Güç or predictionScore over 1 workout
  const diffFund = Math.abs(
    (outSevenJockey.scoreBreakdown?.fundamentalWinProbPct || 0) -
      (outSingleJockey.scoreBreakdown?.fundamentalWinProbPct || 0)
  );
  const diffScore = Math.abs(outSevenJockey.predictionScore - outSingleJockey.predictionScore);
  assert.ok(diffFund <= 0.35, `Expected zero volume bonus on fundamentalWinProbPct, got diff=${diffFund}`);
  assert.ok(diffScore <= 0.6, `Expected zero volume bonus on predictionScore, got diff=${diffScore}`);
});

// 25. Same-day/future race leakage prevention (e.g. TJK AtKosuBilgileri adding 02.12.2026 live post-race)
test('filterPastRacesBeforeRace excludes same-day and matching raceCode runs to prevent 0g ara leakage', () => {
  const sameDayRace = makePastRace({
    date: '02.12.2026',
    dateTimestamp: Date.UTC(2026, 11, 2),
    position: 1,
    raceCode: 'TODAY_R4',
  });
  const priorWin = makePastRace({
    date: '18.11.2026',
    dateTimestamp: Date.UTC(2026, 10, 18),
    position: 1,
    raceCode: 'R_1811',
  });
  const priorFourth = makePastRace({
    date: '02.11.2026',
    dateTimestamp: Date.UTC(2026, 10, 2),
    position: 4,
    raceCode: 'R_0211',
  });
  const comebackEleventh = makePastRace({
    date: '19.10.2026',
    dateTimestamp: Date.UTC(2026, 9, 19),
    position: 11,
    raceCode: 'R_1910',
  });
  const beforeBreak = makePastRace({
    date: '15.07.2026',
    dateTimestamp: Date.UTC(2026, 6, 15),
    position: 3,
    raceCode: 'R_1507',
  });

  const filtered = filterPastRacesBeforeRace(
    [sameDayRace, priorWin, priorFourth, comebackEleventh, beforeBreak],
    '2026-12-02',
    'TODAY_R4'
  );

  assert.equal(filtered.length, 4);
  assert.equal(filtered[0].date, '18.11.2026');

  const horse = makeHorse(11, {
    id: 'dog_ayse_filter',
    name: 'DOĞAN AYŞE',
    daysSinceLastRace: 14,
    pastRaces: [sameDayRace, priorWin, priorFourth, comebackEleventh, beforeBreak],
  });
  const state = evaluatePostMonthLayoffState(horse, '2026-12-02', 'TODAY_R4');
  assert.equal(state.is45PlusLayoff, true);
  assert.equal(state.cyclePatternTag, 'POST_45_PEAK_WINNER');
  assert.equal(state.daysBeforeToday, 14);
  assert.ok((state.layoffCycleStrength || 0) >= 1.2);
});

// 26. 45+ day break -> comeback race (poor or top-4) -> 2nd & 3rd runs back strongly lift Model A & score in balanced groups
test('45+ day post-layoff 2nd and 3rd start cycle strongly lifts Model A Saf Güç and Banko eligibility in balanced groups', () => {
  const baseRace = makeRace(8, {
    code: 'POST45_BAL_01',
    raceDate: '2026-12-02',
    surface: 'KUM',
  });

  // Neutralize baseline horses into a genuinely balanced group
  const balancedBaseHorses = baseRace.horses.map((h, i) => ({
    ...h,
    handicap: 58,
    agfPercentage: 12.5,
    agf2Percentage: 12.5,
    agfRank: i + 1,
    son20: 14,
    lastSix: '343434',
    lastSixClean: '343434',
    daysSinceLastRace: 16,
    pastRaces: [
      makePastRace({ date: '16.11.2026', dateTimestamp: Date.UTC(2026, 10, 16), position: 4, secondsBehindWinner: 2.1, handicap: 58, raceCode: `BAL_${i}_1` }),
      makePastRace({ date: '01.11.2026', dateTimestamp: Date.UTC(2026, 10, 1), position: 3, secondsBehindWinner: 1.8, handicap: 58, raceCode: `BAL_${i}_2` }),
      makePastRace({ date: '18.10.2026', dateTimestamp: Date.UTC(2026, 9, 18), position: 4, secondsBehindWinner: 2.0, handicap: 58, raceCode: `BAL_${i}_3` }),
    ],
  }));

  const targetIdx = 4;
  const controlRunner: Horse = {
    ...balancedBaseHorses[targetIdx],
    id: 'post45_ctrl',
    daysSinceLastRace: 16,
  };

  // Same horse except 16d ago was its comeback race (10th) after a 65d break -> TODAY is 2nd start back!
  const secondRunAfter45: Horse = {
    ...balancedBaseHorses[targetIdx],
    id: 'post45_2nd',
    daysSinceLastRace: 16,
    pastRaces: [
      makePastRace({ date: '16.11.2026', dateTimestamp: Date.UTC(2026, 10, 16), position: 10, secondsBehindWinner: 4.5, handicap: 58, raceCode: 'P45_C1' }),
      makePastRace({ date: '12.09.2026', dateTimestamp: Date.UTC(2026, 8, 12), position: 3, secondsBehindWinner: 1.6, handicap: 58, raceCode: 'P45_C0' }),
    ],
  };

  // Comeback (11th after 90d break) -> 2nd run (4th) -> 3rd run (1st) -> peaking today
  const peakWinnerAfter45: Horse = {
    ...balancedBaseHorses[targetIdx],
    id: 'post45_peak',
    daysSinceLastRace: 14,
    pastRaces: [
      makePastRace({ date: '18.11.2026', dateTimestamp: Date.UTC(2026, 10, 18), position: 1, secondsBehindWinner: 0, handicap: 58, raceCode: 'P45_W3' }),
      makePastRace({ date: '02.11.2026', dateTimestamp: Date.UTC(2026, 10, 2), position: 4, secondsBehindWinner: 1.1, handicap: 58, raceCode: 'P45_W2' }),
      makePastRace({ date: '19.10.2026', dateTimestamp: Date.UTC(2026, 9, 19), position: 11, secondsBehindWinner: 5.2, handicap: 58, raceCode: 'P45_W1' }),
      makePastRace({ date: '15.07.2026', dateTimestamp: Date.UTC(2026, 6, 15), position: 2, secondsBehindWinner: 0.9, handicap: 58, raceCode: 'P45_W0' }),
    ],
  };

  const scoreOne = (candidate: Horse) =>
    scoreRaceHorses(
      {
        ...baseRace,
        horses: balancedBaseHorses.map((h, i) => (i === targetIdx ? candidate : h)),
      },
      'İstanbul',
      DEFAULT_ALGORITHM_SETTINGS,
      { monteCarloIterations: 1200, referenceDateYmd: '2026-12-02' }
    ).horses.find((h) => h.id === candidate.id)!;

  const resCtrl = scoreOne(controlRunner);
  const res2nd = scoreOne(secondRunAfter45);
  const resPeak = scoreOne(peakWinnerAfter45);

  assert.equal(res2nd.scoreBreakdown?.postMonthCycleTag, 'POST_45_2ND');
  assert.equal(resPeak.scoreBreakdown?.postMonthCycleTag, 'POST_45_PEAK_WINNER');
  assert.ok(
    (res2nd.scoreBreakdown?.fundamentalWinProbPct || 0) >
      (resCtrl.scoreBreakdown?.fundamentalWinProbPct || 0) + 3.0,
    `Expected 2nd run after 45+d break to meaningfully boost Model A win prob (${res2nd.scoreBreakdown?.fundamentalWinProbPct} vs ${resCtrl.scoreBreakdown?.fundamentalWinProbPct})`
  );
  assert.ok(res2nd.predictionScore >= resCtrl.predictionScore + 5);
  assert.ok(resPeak.predictionScore >= res2nd.predictionScore);
});

// 27. Historical Dinçlik specialist detection (>= 45g layoff winner returning fresh today)
test('Historical Dinçlik specialist returning after 45+ days gets boosted AGF-free without leaking AGF', () => {
  const baseRace = makeRace(8, {
    code: 'DINCLIK_01',
    raceDate: '2026-12-02',
    surface: 'KUM',
  });
  const targetIdx = 3;

  // Same 55d break today, no fresh wins vs prior 50d+ fresh win
  const nonDinclik: Horse = {
    ...baseRace.horses[targetIdx],
    id: 'din_ctrl',
    daysSinceLastRace: 55,
    pastRaces: [
      makePastRace({ date: '08.10.2026', dateTimestamp: Date.UTC(2026, 9, 8), position: 5, secondsBehindWinner: 2.5, raceCode: 'D_0' }),
      makePastRace({ date: '24.09.2026', dateTimestamp: Date.UTC(2026, 8, 24), position: 4, secondsBehindWinner: 2.2, raceCode: 'D_1' }),
    ],
  };

  const dinclikSpec: Horse = {
    ...baseRace.horses[targetIdx],
    id: 'din_spec',
    daysSinceLastRace: 55,
    pastRaces: [
      makePastRace({ date: '08.10.2026', dateTimestamp: Date.UTC(2026, 9, 8), position: 3, secondsBehindWinner: 1.5, raceCode: 'D_A' }),
      makePastRace({ date: '24.09.2026', dateTimestamp: Date.UTC(2026, 8, 24), position: 1, secondsBehindWinner: 0, raceCode: 'D_B' }),
      // Before D_B, there was a 55-day break (31.07.2026 -> 24.09.2026) and the horse WON fresh!
      makePastRace({ date: '31.07.2026', dateTimestamp: Date.UTC(2026, 6, 31), position: 2, secondsBehindWinner: 0.6, raceCode: 'D_C' }),
    ],
  };

  const scoreOne = (candidate: Horse) =>
    scoreRaceHorses(
      {
        ...baseRace,
        horses: baseRace.horses.map((h, i) => (i === targetIdx ? candidate : h)),
      },
      'İstanbul',
      DEFAULT_ALGORITHM_SETTINGS,
      { monteCarloIterations: 1200, referenceDateYmd: '2026-12-02' }
    ).horses.find((h) => h.id === candidate.id)!;

  const outNon = scoreOne(nonDinclik);
  const outSpec = scoreOne(dinclikSpec);

  assert.equal(outSpec.scoreBreakdown?.postMonthCycleTag, 'DINCLIK_UZMANI');
  assert.ok(
    (outSpec.scoreBreakdown?.surpriseSignals || []).includes('Dinçlik yarışı uzmanı'),
    'Expected Dinçlik yarışı uzmanı surprise signal'
  );
  assert.ok(
    (outSpec.scoreBreakdown?.fundamentalWinProbPct || 0) >
      (outNon.scoreBreakdown?.fundamentalWinProbPct || 0) + 2.5
  );
  assert.ok(outSpec.predictionScore > outNon.predictionScore + 4);
});

// 28. City × Surface × Breed × Distance-Band Speed & Son 800/600 Standards + Two-Sided AGF-Free Scoring + 2 Strategy Presets
test('City x Surface x Breed x Distance-Band standards reward above-standard runners, penalize slow runners, stay AGF-free, and expose strictly 2 GanyanBot presets', () => {
  // Strictly 2 strategy presets in GANYANBOT_PRESETS: Walk-Forward + Klasik
  assert.equal(GANYANBOT_PRESETS.length, 2);
  assert.ok(GANYANBOT_PRESETS.some((p) => p.name.includes('Walk-Forward')));
  assert.ok(GANYANBOT_PRESETS.some((p) => p.name.includes('Klasik')));

  const istIngilizRace = makeRace(8, {
    code: 'BENCH_IST_ING_1400',
    raceDate: '2026-12-03',
    surface: 'SENTETİK',
    surfaceLabel: 'Sentetik',
    distance: '1400m Sentetik',
    distanceMeters: 1400,
    type: 'ŞARTLI 4',
    groupInfo: '3+ Yaşlı İngilizler',
    breed: 'İngiliz',
  });
  const baseArapRace = makeRace(8, {
    code: 'BENCH_IST_ARAP_1400',
    raceDate: '2026-12-03',
    surface: 'KUM',
    surfaceLabel: 'Kum',
    distance: '1400m Kum',
    distanceMeters: 1400,
    type: 'ŞARTLI 4',
    groupInfo: '4+ Yaşlı Araplar',
    breed: 'Arap',
  });
  const istArapRace: Race = {
    ...baseArapRace,
    horses: baseArapRace.horses.map((h) => ({ ...h, breed: 'Arap' })),
  };

  // Neutralize baseline horses cleanly in Sentetik 1400m İngiliz race
  const baseHorses = istIngilizRace.horses.map((h, i) => ({
    ...h,
    handicap: 64,
    agfPercentage: 12.5,
    agf2Percentage: 12.5,
    agfRank: i + 1,
    son20: 14,
    lastSix: '334343',
    lastSixClean: '334343',
    daysSinceLastRace: 16,
    pastRaces: [
      makePastRace({
        date: '18.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1400,
        time: '1.25.40',
        timeSeconds: 85.4,
        speedPer100m: 6.10,
        son800: '0.47.80',
        position: 3,
        secondsBehindWinner: 0.7,
        handicap: 64,
        raceCode: `STD_BASE_${i}`,
      }),
    ],
  }));

  // Runner #1: clearly ABOVE İstanbul Sentetik İngiliz 1200-1600m standard (fast overall + fast Son 800)
  const fastStandardHorse: Horse = {
    ...baseHorses[2],
    id: 'std_fast',
    pastRaces: [
      makePastRace({
        date: '18.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1400,
        time: '1.22.60',
        timeSeconds: 82.6,
        speedPer100m: 5.90,
        son800: '0.45.20',
        position: 1,
        secondsBehindWinner: 0,
        handicap: 64,
        raceCode: 'STD_FAST_1',
      }),
      makePastRace({
        date: '04.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 4),
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1500,
        time: '1.28.80',
        timeSeconds: 88.8,
        speedPer100m: 5.92,
        son800: '0.45.60',
        position: 2,
        secondsBehindWinner: 0.2,
        handicap: 64,
        raceCode: 'STD_FAST_2',
      }),
    ],
  };

  // Runner #2: clearly BELOW standard (slow overall + slow Son 800)
  const slowStandardHorse: Horse = {
    ...baseHorses[4],
    id: 'std_slow',
    pastRaces: [
      makePastRace({
        date: '18.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 18),
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1400,
        time: '1.29.60',
        timeSeconds: 89.6,
        speedPer100m: 6.40,
        son800: '0.50.80',
        position: 7,
        secondsBehindWinner: 4.5,
        handicap: 64,
        raceCode: 'STD_SLOW_1',
      }),
      makePastRace({
        date: '04.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 4),
        city: 'İstanbul',
        surface: 'Sentetik',
        surfaceType: 'SENTETİK',
        distance: 1500,
        time: '1.36.60',
        timeSeconds: 96.6,
        speedPer100m: 6.44,
        son800: '0.51.20',
        position: 8,
        secondsBehindWinner: 5.2,
        handicap: 64,
        raceCode: 'STD_SLOW_2',
      }),
    ],
  };

  const testHorses = baseHorses.map((h, i) =>
    i === 2 ? fastStandardHorse : i === 4 ? slowStandardHorse : h
  );
  const testRace: Race = { ...istIngilizRace, horses: testHorses };

  const benches = buildHippodromeSurfaceBenchmarks([
    { key: 'istanbul', name: 'İstanbul Veliefendi', city: 'İstanbul', date: '20261203', races: [testRace, istArapRace] },
  ]);
  const ingBench = lookupHippodromeBenchmark(benches, 'İstanbul', 'Sentetik', 1400, 'İngiliz');
  const arapBench = lookupHippodromeBenchmark(benches, 'İstanbul', 'Kum', 1400, 'Arap');
  assert.equal(ingBench.breed, 'İngiliz');
  assert.equal(ingBench.distBandLabel, '1200–1600m');
  assert.equal(arapBench.breed, 'Arap');
  assert.ok(ingBench.avgSpeedPer100m < arapBench.avgSpeedPer100m);

  const scored = scoreRaceHorses(testRace, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    hippoBenchmarks: benches,
    monteCarloIterations: 1200,
    referenceDateYmd: '2026-12-03',
  });
  const scoredScrambledAgf = scoreRaceHorses(
    {
      ...testRace,
      horses: testRace.horses.map((h, idx) => ({
        ...h,
        agfPercentage: idx === 4 ? 55 : 6,
        agf2Percentage: idx === 4 ? 54 : 6,
        agfRank: idx === 4 ? 1 : idx + 2,
        ganyan: idx === 4 ? 1.3 : 16.0,
      })),
    },
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    {
      hippoBenchmarks: benches,
      monteCarloIterations: 1200,
      referenceDateYmd: '2026-12-03',
    }
  );

  assert.ok(scored.benchmarkSummary);
  assert.equal(scored.benchmarkSummary?.breed, 'İngiliz');
  assert.equal(scored.benchmarkSummary?.distBandLabel, '1200–1600m');

  const outFast = scored.horses.find((h) => h.id === 'std_fast')!;
  const outSlow = scored.horses.find((h) => h.id === 'std_slow')!;
  const outFastScrambled = scoredScrambledAgf.horses.find((h) => h.id === 'std_fast')!;

  assert.ok((outFast.scoreBreakdown?.standardDeltaPer100m || 0) > 0);
  assert.ok((outSlow.scoreBreakdown?.standardDeltaPer100m || 0) < 0);
  assert.ok((outFast.scoreBreakdown?.son600DeltaPer100m || 0) > (outSlow.scoreBreakdown?.son600DeltaPer100m || 0));
  assert.ok(
    (outFast.scoreBreakdown?.fundamentalWinProbPct || 0) >
      (outSlow.scoreBreakdown?.fundamentalWinProbPct || 0) + 2.0
  );
  assert.ok(outFast.predictionScore > outSlow.predictionScore + 4);
  // Model A Saf Güç remains 100% invariant to AGF scrambling
  assert.equal(outFast.scoreBreakdown?.safGucScore, outFastScrambled.scoreBreakdown?.safGucScore);
});

test('29. initializeSimHorses enforces ±20% symmetric modifier band on randomized scenarios', () => {
  const horses: Horse[] = Array.from({ length: 8 }, (_, idx) =>
    makeHorse(idx + 1, {
      id: `sim_h_${idx + 1}`,
      predictionScore: 52 + idx * 4,
      startGate: idx + 1,
    })
  );

  const simRandom = initializeSimHorses(horses, 18, 20, {
    scenarioMode: 'Tek Senaryo',
    raceSeed: 987654,
    runNonce: 3,
  });
  assert.equal(simRandom.length, 8);
  assert.ok(simRandom.every((s) => s.luckModifierPct >= -20 && s.luckModifierPct <= 20));
  assert.ok(simRandom.some((s) => Math.abs(s.luckModifierPct) > 0.5));

  const simNeutral = initializeSimHorses(horses, 18, 20, {
    scenarioMode: 'En Olası Senaryo',
    raceSeed: 987654,
  });
  assert.ok(simNeutral.every((s) => s.luckModifierPct === 0));
});

test('30. computeGameHorsePower & buildGameRaceSnapshot rescale weights when data is missing', () => {
  const richHorse = makeHorse(1, {
    id: 'gp_rich',
    handicap: 78,
    weight: 55,
    daysSinceLastRace: 21,
    pastRaces: [
      makePastRace({ position: 1, distance: 1400, surfaceType: 'KUM', jockey: 'H.KARATAŞ' }),
      makePastRace({ position: 2, distance: 1400, surfaceType: 'KUM', jockey: 'H.KARATAŞ' }),
    ],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 6,
        firsts: 3,
        seconds: 2,
        thirds: 0,
        fourths: 1,
        fifths: 0,
        earnings: '450.000 TL',
        winRate: 50,
        placeRate: 83,
      },
    ],
    gallops: [
      {
        date: '01.12.2026',
        dateTimestamp: new Date('2026-12-01T08:00:00Z').getTime(),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        jockey: 'H.KARATAŞ',
        status: 'Ç',
        t800: '0.49.60',
        pacePer200m: 12.4,
      },
    ],
  });
  const sparseHorse = makeHorse(2, {
    id: 'gp_sparse',
    handicap: 0,
    weight: 56,
    jockey: '',
    daysSinceLastRace: 0,
    lastSix: '',
    lastSixClean: '',
    son20: 0,
    pastRaces: [],
    surfaceStats: [],
    gallops: [],
  });

  const race: Race = {
    number: 3,
    code: 'GP_TEST',
    time: '15:30',
    distance: '1400',
    distanceMeters: 1400,
    type: 'Şartlı 4',
    groupInfo: 'İngiliz',
    breed: 'İngiliz',
    surface: 'Kum',
    surfaceLabel: 'Kum',
    bestTime: '',
    bestTimeDesc: '',
    prizes: [],
    agfOdds: {},
    horses: [richHorse, sparseHorse],
  };

  const hippo: Hippodrome = {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'ISTANBUL',
    date: '20261203',
    races: [race],
  };

  const richProfile = computeGameHorsePower(richHorse, race, 78, 55.5, ['H.KARATAŞ'], 'Normal');
  const sparseProfile = computeGameHorsePower(sparseHorse, race, 78, 55.5, ['H.KARATAŞ'], 'Normal');

  assert.equal(richProfile.evaluatedFactorsCount, 8);
  assert.equal(richProfile.confidenceFactorText, '8/8 faktörle hesaplandı');
  assert.ok(sparseProfile.evaluatedFactorsCount < 4);
  assert.equal(sparseProfile.missingDataBadge, true);
  assert.ok(richProfile.totalScore > sparseProfile.totalScore);

  const snapshot = buildGameRaceSnapshot(hippo, race);
  assert.equal(snapshot.runners.length, 2);
  assert.ok(snapshot.runners.every((r) => typeof r.power.estimatedOdds === 'number' && r.power.estimatedOdds >= 1.1));
});

test('31. isHorseUnlockedForLevel enforces lock boundaries across 8, 11, and 14 runners', () => {
  // 8 runners -> ceil(2)=2 (top 25% -> lvl 5), ceil(4)=4 (top 50% -> lvl 3), 5..8 -> lvl 1
  assert.equal(isHorseUnlockedForLevel(1, 8, 1).unlocked, false);
  assert.equal(isHorseUnlockedForLevel(2, 8, 3).unlocked, false);
  assert.equal(isHorseUnlockedForLevel(2, 8, 5).unlocked, true);
  assert.equal(isHorseUnlockedForLevel(3, 8, 3).unlocked, true);
  assert.equal(isHorseUnlockedForLevel(5, 8, 1).unlocked, true);

  // 11 runners -> ceil(2.75)=3 (lvl 5), ceil(5.5)=6 (lvl 3), 7..11 -> lvl 1
  assert.equal(isHorseUnlockedForLevel(3, 11, 3).requiredLevel, 5);
  assert.equal(isHorseUnlockedForLevel(4, 11, 3).unlocked, true);
  assert.equal(isHorseUnlockedForLevel(6, 11, 1).unlocked, false);
  assert.equal(isHorseUnlockedForLevel(7, 11, 1).unlocked, true);

  // 14 runners -> ceil(3.5)=4 (lvl 5), ceil(7)=7 (lvl 3), 8..14 -> lvl 1
  assert.equal(isHorseUnlockedForLevel(4, 14, 4).unlocked, false);
  assert.equal(isHorseUnlockedForLevel(4, 14, 5).unlocked, true);
  assert.equal(isHorseUnlockedForLevel(7, 14, 3).unlocked, true);
  assert.equal(isHorseUnlockedForLevel(8, 14, 1).unlocked, true);
});

test('32. stepGamePhysics handles start gate timing, whip spook/swerve, FLOW, boxed-in clearing, VS 2P, and bounded stamina', () => {
  const horses: Horse[] = Array.from({ length: 8 }, (_, idx) =>
    makeHorse(idx + 1, {
      id: `phys_h_${idx + 1}`,
      startGate: idx + 1,
      handicap: 68 - idx * 2,
      daysSinceLastRace: 21,
      lastSix: '123214',
      lastSixClean: '123214',
    })
  );
  const race: Race = {
    number: 1,
    code: 'PHYS_TEST',
    time: '15:00',
    distance: '1400',
    distanceMeters: 1400,
    type: 'KV-6',
    groupInfo: 'İngiliz',
    breed: 'İngiliz',
    surface: 'Kum',
    surfaceLabel: 'Kum',
    bestTime: '',
    bestTimeDesc: '',
    prizes: [],
    agfOdds: {},
    horses,
  };
  const hippo: Hippodrome = {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'IST',
    date: '20261203',
    races: [race],
  };

  const snapshot = buildGameRaceSnapshot(hippo, race);
  const states = initializeGameRaceStates(
    snapshot,
    18,
    4242,
    'dengeli',
    'vs',
    'phys_h_1',
    'phys_h_2'
  );
  const p1 = states.find((s) => s.isPlayer)!;
  const p2 = states.find((s) => s.isPlayer2)!;
  assert.ok(p1 && p2);

  // Start gate timing: early penalty vs perfect boost
  assert.equal(applyStartGateTiming(states, -260, false), 'ERKEN');
  assert.ok(p1.gateDelayRemaining > 0.2);
  assert.equal(applyStartGateTiming(states, 25, true), 'MÜKEMMEL ÇIKIŞ');
  assert.equal(p2.gateDelayRemaining, 0);

  const milestones = new Set<string>();
  const dt = 0.03;
  let elapsed = 0;

  // Release gate & advance into race
  for (let k = 0; k < 40; k++) {
    elapsed += dt;
    stepGamePhysics(states, dt, elapsed, 1400, 18, milestones, {
      paceBias: 0,
      steerDir: 0,
      sprintRequested: false,
      gateLaunchPulse: true,
      p2Input: {
        paceBias: 0,
        steerDir: 0,
        sprintRequested: false,
        gateLaunchPulse: true,
      },
    });
  }

  // Pre-400m whip triggers ÜRKME (spook)
  p1.s = 120;
  p1.sprintCooldownSec = 0;
  const spookOut = stepGamePhysics(states, dt, elapsed + dt, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
    leftWhipRequested: true,
  });
  assert.equal(spookOut.playerWhipSpook, true);
  assert.equal(p1.whipQuality, 'ÜRKME');

  // Final 400m consecutive same-side whips trigger SAVRULUYOR, opposite side straightens
  p1.s = 365;
  p1.sprintCooldownSec = 0;
  p1.tempoGauge = 78;
  stepGamePhysics(states, dt, elapsed + 0.1, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
    leftWhipRequested: true,
  });
  assert.equal(p1.swerveDir, 0);

  p1.sprintCooldownSec = 0;
  stepGamePhysics(states, dt, elapsed + 0.2, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
    leftWhipRequested: true,
  });
  assert.equal(p1.swerveDir, 1);

  p1.sprintCooldownSec = 0;
  stepGamePhysics(states, dt, elapsed + 0.3, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
    rightWhipRequested: true,
  });
  assert.equal(p1.swerveDir, 0);

  // Boxed-in corridor detection & immediate clearing when lane opens
  const blockerFront = states[2];
  const blockerLeft = states[3];
  const blockerRight = states[4];
  p1.s = 200;
  p1.lateral = 6.0;
  blockerFront.s = 201.5;
  blockerFront.lateral = 6.0;
  blockerLeft.s = 200.2;
  blockerLeft.lateral = 7.1;
  blockerRight.s = 200.2;
  blockerRight.lateral = 4.9;
  stepGamePhysics(states, dt, elapsed + 0.4, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
  });
  assert.equal(p1.isBoxedIn, true);

  blockerLeft.lateral = 12.0; // open inside/left corridor
  stepGamePhysics(states, dt, elapsed + 0.45, 1400, 18, milestones, {
    paceBias: 0,
    steerDir: 0,
    sprintRequested: false,
    gateLaunchPulse: false,
  });
  assert.equal(p1.isBoxedIn, false);

  // FLOW activation after >= 3s continuous in green pace zone
  p1.s = 150;
  p1.flowSec = 0;
  p1.inFlow = false;
  for (let step = 0; step < 120; step++) {
    p1.speed = p1.desiredPaceKmh / 3.15;
    stepGamePhysics(states, dt, elapsed + 1 + step * dt, 1400, 18, milestones, {
      paceBias: 0,
      steerDir: 0,
      sprintRequested: false,
      gateLaunchPulse: false,
    });
    if (p1.inFlow) break;
  }
  assert.equal(p1.inFlow, true);

  // 2,000-tick stress test: verify zero NaN and 0 <= stamina <= maxStamina on all runners + P2 control
  const stressStates = initializeGameRaceStates(
    snapshot,
    18,
    777,
    'dengeli',
    'vs',
    'phys_h_1',
    'phys_h_2'
  );
  const stressMilestones = new Set<string>();
  let t = 0;
  for (let tick = 0; tick < 2100; tick++) {
    t += 0.03;
    stepGamePhysics(stressStates, 0.03, t, 1400, 18, stressMilestones, {
      paceBias: tick % 90 < 30 ? -1 : tick % 90 < 60 ? 1 : 0,
      steerDir: Math.sin(tick * 0.05) * 0.4,
      sprintRequested: tick === 1500,
      gateLaunchPulse: tick === 1,
      reinHolding: tick % 90 < 30,
      easeHolding: tick % 90 >= 30 && tick % 90 < 60,
      p2Input: {
        paceBias: 0,
        steerDir: -0.2,
        sprintRequested: tick === 1600,
        gateLaunchPulse: tick === 1,
      },
    });
    for (const st of stressStates) {
      assert.ok(Number.isFinite(st.s) && Number.isFinite(st.lateral) && Number.isFinite(st.speed));
      assert.ok(Number.isFinite(st.stamina) && st.stamina >= 0 && st.stamina <= st.maxStamina);
    }
  }
});

test('33. parseTjkTextProgram parses TJK bulletin lines, equipment badges, and eküri pairs', () => {
  const sampleText = [
    'İstanbul Hipodromu',
    '1. Koşu 14:30 1600m. Çim Şartlı 4 İngiliz E.İ.D: 1.34.12',
    '1(3) KIZIL ŞAFAK KG DB 4y 58,5 H.KARATAŞ 78 21 121132',
    '2(1) ANADOLU BEYİ SKG 3y 55 A.ÇELİK 66 14 234121',
    '[1-2] ekuridir',
  ].join('\n');

  const parsed = parseTjkTextProgram(sampleText);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].city, 'İstanbul');
  assert.equal(parsed[0].races.length, 1);
  const r = parsed[0].races[0];
  assert.equal(r.distanceMeters, 1600);
  assert.equal(r.surfaceLabel, 'Çim');
  assert.equal(r.bestTime, '1.34.12');
  assert.equal(r.horses.length, 2);
  assert.equal(r.horses[0].name, 'KIZIL ŞAFAK');
  assert.equal(r.horses[0].equipment, 'KG DB');
  assert.equal(r.horses[0].weight, 58.5);
  assert.ok(Boolean(r.horses[0].stablemate));
  assert.equal(r.horses[1].equipment, 'SKG');
  assert.ok(Boolean(r.horses[1].stablemate));
});

test('34. 1-year retention cutoff helper enforces 365-day window and minFloorDate', () => {
  assert.equal(HISTORY_RETENTION_DAYS, 365);
  const cutoff = getRetentionCutoffDateStr(365);
  assert.match(cutoff, /^20\d{6}$/);
  const floored = getRetentionCutoffDateStr(365, '20261204');
  assert.ok(floored >= '20261204');
});

test('35. Causal historical archive learning derives priors & context strictly from prior dates without future leakage', () => {
  const mkArchive = (date: string, winnerName: string, jockeyName: string): ArchivedRacePrediction => ({
    archiveId: `${date}_istanbul_R1`,
    ownerId: 'local',
    raceDate: date,
    raceDateFormatted: `${date.slice(6, 8)}.${date.slice(4, 6)}.${date.slice(0, 4)}`,
    hippodromeKey: 'istanbul',
    hippodromeName: 'İstanbul Veliefendi',
    city: 'İstanbul',
    raceNumber: 1,
    raceTime: '14:00',
    distanceMeters: 1400,
    surface: 'Kum',
    isYesterdayOrPast: true,
    hasOfficialResults: true,
    top1WinHit: true,
    top1PlaceHit: true,
    top3InTop4Count: 2,
    top4Predictions: [
      {
        rank: 1,
        horseId: `h_${date}`,
        startNumber: '1',
        name: winnerName,
        jockey: jockeyName,
        score: 88,
        agfPct: 28,
        agfRank: 1,
        runningStyle: 'Takipçi',
        officialRank: 1,
      },
    ],
    officialTop6: [
      {
        rank: 1,
        horseId: `h_${date}`,
        startNumber: '1',
        name: winnerName,
        jockey: jockeyName,
        time: '1.24.10',
        margin: 'Kazanan',
        ganyan: 3.6,
        agfPct: 28,
        agfRank: 1,
        lateBreak: '',
        appPredRank: 1,
        appScore: 88,
      },
    ],
    settingsSnapshot: DEFAULT_ALGORITHM_SETTINGS,
    createdAtMs: Date.now() - 86_400_000,
    updatedAtMs: Date.now(),
  });

  const pastArchive = mkArchive('20261205', 'KARTAL_CAN', 'G.KOCAKAYA');
  const futureLeakArchive = mkArchive('20261206', 'GELECEK_AT', 'H.KARATAS');

  const priorsBeforeToday = deriveArchiveEmpiricalPriors([pastArchive, futureLeakArchive], '20261206');
  assert.ok(priorsBeforeToday.jockeys['name:g kocakaya']);
  assert.equal(priorsBeforeToday.jockeys['name:h karatas'], undefined);
  assert.equal(priorsBeforeToday.sampleRaces, 1);

  const knowledge = buildHistoricalArchiveKnowledge([pastArchive, futureLeakArchive], undefined, '20261206');
  assert.equal(knowledge.totalRacesAnalyzed, 1);

  const apps = getHorseArchiveAppearances({ id: 'x', name: 'KARTAL_CAN' }, knowledge, '20261206');
  assert.equal(apps.length, 1);
  assert.equal(apps[0].raceDate, '20261205');
  assert.equal(apps[0].officialRank, 1);

  const futureApps = getHorseArchiveAppearances({ id: 'y', name: 'GELECEK_AT' }, knowledge, '20261206');
  assert.equal(futureApps.length, 0);

  const targetRace = makeRace(3, { number: 1, code: 'CTX_1', raceDate: '20261206' });
  targetRace.horses[0] = { ...targetRace.horses[0], name: 'KARTAL_CAN', startNumber: '1' };
  const ctxLines = buildBotHistoricalContextLines(
    { name: 'İstanbul Veliefendi', city: 'İstanbul', key: 'istanbul', code: '1', date: '20261206', races: [targetRace] },
    [targetRace],
    [pastArchive, futureLeakArchive]
  );
  assert.ok(ctxLines.some((l) => l.includes('KARTAL_CAN')));
  assert.ok(!ctxLines.some((l) => l.includes('GELECEK_AT')));
});

test('36. Retroactive detector captures both GanyanRadar and GanyanBot 6/6 winners across Altili windows on 20261205', () => {
  const races: Race[] = Array.from({ length: 7 }, (_, idx) => {
    const r = makeRace(4, {
      number: idx + 1,
      code: `RETRO_${idx + 1}`,
      raceDate: '20261205',
      time: `${14 + idx}:00`,
      hasOfficialResults: true,
    });
    const scored = scoreRaceHorses(r, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
      monteCarloIterations: 500,
    });
    const ranked = [...scored.horses].sort((a, b) => b.predictionScore - a.predictionScore);
    const topPickId = ranked[0].id;
    return {
      ...scored,
      hasOfficialResults: true,
      horses: scored.horses.map((h) =>
        h.id === topPickId
          ? { ...h, officialResult: { rank: 1, time: '1.22.10', margin: '1 Boy', ganyan: 3.1 } }
          : { ...h, officialResult: { rank: 2, time: '1.22.50', margin: '1 Boy' } }
      ),
    };
  });

  const hippo: Hippodrome = {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'istanbul',
    code: '1',
    date: '20261205',
    altiliPayouts: {
      first: { window: 'first', label: "1. 6'lı Ganyan", amountTl: 12450.75 },
      second: { window: 'second', label: "2. 6'lı Ganyan", amountTl: 28900.25 },
    },
    races,
  };

  const radarWinners = detectWinningCouponsForHippodrome(hippo, 1.25);
  assert.ok(radarWinners.length >= 2);
  assert.ok(radarWinners.some((c) => c.window === 'first' && c.payoutTl === 12450.75));
  assert.ok(radarWinners.some((c) => c.window === 'second' && c.payoutTl === 28900.25));

  const botLegs = races.slice(1, 7).map((r, idx) => {
    const winner = r.horses.find((h) => h.officialResult?.rank === 1)!;
    return {
      legIndex: idx + 1,
      raceNumber: r.number,
      isBanko: true,
      startNumbers: [winner.startNumber],
      note: 'Test AI',
    };
  });
  const firstWinner = races[1].horses.find((h) => h.officialResult?.rank === 1)!;
  const botCache: Record<string, GanyanBotCacheEntry> = {
    '20261205_istanbul_altili_second': {
      mode: 'altili',
      cacheKey: '20261205_istanbul_altili_second',
      dateStr: '20261205',
      hippoKey: 'istanbul',
      hippodromeName: 'İstanbul Veliefendi',
      generatedAt: Date.now() - 3600_000,
      windowLabel: "2. Altılı Ganyan",
      result: {
        summary: 'Test özet',
        banko: {
          raceNumber: races[1].number,
          startNumber: firstWinner.startNumber,
          horseName: firstWinner.name,
          reason: 'Test banko',
        },
        surpriseAlert: {
          raceNumber: races[2].number,
          startNumber: '1',
          horseName: 'Test Sürpriz',
          reason: 'Test sürpriz',
        },
        ekonomikLegs: botLegs,
        genisLegs: botLegs,
      },
    },
  };

  const botWinners = detectWinningCouponsFromGanyanBot(hippo, botCache, 1.25);
  assert.equal(botWinners.length, 2); // bot_ekonomik + bot_genis
  assert.ok(botWinners.every((b) => b.sourceLabel === 'GanyanBot AI' && b.payoutTl === 28900.25));
});




