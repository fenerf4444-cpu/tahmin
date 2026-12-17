import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ALGORITHM_SETTINGS, Horse, PastRace, Race } from '../types';
import { ParamSpec, ParamStore } from '../services/selfcal/registry';
import {
  RaceOutcome,
  gumbelSample,
  meanLogLoss,
  mulberry32,
  normalSample,
  softmaxProbs,
} from '../services/selfcal/metrics';
import { calibrateWithValidation, patternSearch } from '../services/selfcal/optimize';
import {
  PageHinkley,
  groupAblation,
  permuteWinners,
  placeboLeak,
  psi,
  scorecard,
  segmentReport,
  timeShiftLeakCheck,
} from '../services/selfcal/audit';
import {
  detectPostPromotionRollback,
  evaluateColdStartReadiness,
  evaluateLifecycleTransition,
  runCanaryDeterminismCheck,
} from '../services/selfcal/stateMachine';
import { scoreRaceHorses } from '../services/scoringEngine';
import {
  buildHippodromeSurfaceBenchmarks,
  calendarDaysBetween,
  computeHorseHippodromeBenchmarkSummary,
  computePastRaceGaps,
  diffEquipment,
  evaluatePostMonthLayoffState,
  formatEquipmentDisplay,
  parseCalendarDateUtcMs,
  parseEquipmentTokens,
  parseRaceSon800RangeSec,
  sortPastRacesNewestFirst,
} from '../services/racingMetrics';
import { buildParamStoreFromSettings } from '../services/selfcal/registry';
import { runSelfCalibrationAuditPipeline } from '../services/selfcal/pipeline';

// --- Synthetic Race World Generator (Mega Prompt Section 14) ---
interface SynRace {
  x: number[][];
  n: number;
  seg: 'A' | 'B';
  winner: number;
  marketP: number[];
}

function makeWorld(
  nRaces: number,
  seed: number,
  trueB: [number, number, number] = [0.9, 0.4, 0.0],
  opts: { weakSegB?: boolean } = {}
): SynRace[] {
  const rng = mulberry32(seed);
  const races: SynRace[] = [];
  for (let i = 0; i < nRaces; i++) {
    const n = 8 + Math.floor(rng() * 5);
    const seg: 'A' | 'B' = i % 2 === 0 ? 'A' : 'B';
    const x: number[][] = Array.from({ length: n }, () => [
      normalSample(rng),
      normalSample(rng),
      normalSample(rng),
    ]);
    const scale = opts.weakSegB && seg === 'B' ? 0.35 : 1.0;
    const utilities = x.map(
      (f) => scale * (trueB[0] * f[0] + trueB[1] * f[1] + trueB[2] * f[2]) + gumbelSample(rng)
    );
    let winner = 0;
    for (let j = 1; j < n; j++) {
      if (utilities[j] > utilities[winner]) winner = j;
    }
    const marketP = softmaxProbs(x.map((f) => 0.45 * f[0] + 0.15 * f[1]), 1.0);
    races.push({ x, n, seg, winner, marketP });
  }
  return races;
}

function makeThreeParamStore(init: [number, number, number] = [0.3, 0.9, 0.4]): ParamStore {
  const specs: ParamSpec[] = [
    { key: 'g0.b0', group: 'g0', prior: init[0], priorSd: 0.5, lo: -2, hi: 2, step: 0.1, neutral: 0 },
    { key: 'g1.b1', group: 'g1', prior: init[1], priorSd: 0.5, lo: -2, hi: 2, step: 0.1, neutral: 0 },
    { key: 'g2.b2', group: 'g2', prior: init[2], priorSd: 0.5, lo: -2, hi: 2, step: 0.1, neutral: 0 },
  ];
  return new ParamStore(specs);
}

function makeEvalOutcomes(races: SynRace[], store: ParamStore): RaceOutcome[] {
  const b0 = store.get('g0.b0');
  const b1 = store.get('g1.b1');
  const b2 = store.get('g2.b2');
  return races.map((r) => ({
    p: softmaxProbs(r.x.map((f) => b0 * f[0] + b1 * f[1] + b2 * f[2]), 1.0),
    winner: r.winner,
  }));
}

function makeLossFn(races: SynRace[]) {
  return (store: ParamStore) => {
    const outs = makeEvalOutcomes(races, store);
    return outs.map((o) => -Math.log(Math.max(o.p[o.winner] ?? 0, 1e-9)));
  };
}

// --- TJK Race Fixtures ---
function makePast(overrides: Partial<PastRace> = {}): PastRace {
  return {
    date: '10.11.2026',
    dateTimestamp: new Date('2026-11-10T12:00:00Z').getTime(),
    city: 'İstanbul',
    distance: 1400,
    surface: 'Kum',
    surfaceType: 'KUM',
    time: '1.25.20',
    timeSeconds: 85.2,
    speedPer100m: 6.09,
    position: 2,
    jockey: 'H.KARATAŞ',
    weight: 57,
    equipment: 'KG DB',
    startGate: 3,
    ganyan: 4.5,
    group: '3 Yaşlı İngilizler',
    raceClass: 'KV-6',
    handicap: 68,
    prize: '300.000 TL',
    s20: 14,
    trackCondition: 'Normal',
    raceType: 'KV-6',
    raceCode: '991001',
    raceRunnerCount: 8,
    ...overrides,
  };
}

function makeTjkHorse(idx: number, overrides: Partial<Horse> = {}): Horse {
  return {
    id: String(5000 + idx),
    name: `SAF_${idx}`,
    jockey: idx % 2 === 0 ? 'H.KARATAŞ' : 'G.KOCAKAYA',
    origin: 'TR',
    father: 'LUXOR',
    mother: `KISRAK_${idx}`,
    broodmareSire: 'VICTORY GALLOP',
    breed: 'İngiliz',
    weight: 56,
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: String(idx),
    startGate: idx,
    age: '3y d e',
    coatColor: 'doru',
    sex: 'Erkek',
    equipment: 'KG DB',
    lastSix: '12K32K',
    lastSixClean: '1232',
    son20: 15,
    agfPercentage: 15,
    agf2Percentage: 15,
    agfRank: idx,
    ganyan: 5.0,
    handicap: 64,
    daysSinceLastRace: 16,
    scratched: false,
    stablemate: false,
    predictionScore: 0,
    pastRaces: [makePast({ position: 2, timeSeconds: 85.1, speedPer100m: 6.08 })],
    gallops: [
      {
        date: '22.11.2026',
        dateTimestamp: new Date('2026-11-22T07:00:00Z').getTime(),
        hippodrome: 'İstanbul',
        surface: 'Kum',
        workType: 'Galop',
        status: 'Ç',
        jockey: 'H.KARATAŞ',
        t400: '0.24.20',
        t200: '0.11.90',
        pacePer200m: 11.9,
      },
    ],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 6,
        firsts: 2,
        seconds: 2,
        thirds: 1,
        fourths: 0,
        fifths: 0,
        earnings: '450.000',
        winRate: 33,
        placeRate: 83,
      },
    ],
    ...overrides,
  };
}

function makeTjkRace(horses: Horse[]): Race {
  return {
    number: 1,
    code: '999001',
    time: '15:30',
    type: 'Handikap 16',
    groupInfo: '3 Yaşlı İngilizler',
    distance: '1400m',
    distanceMeters: 1400,
    surface: 'Kum',
    surfaceLabel: 'Kum',
    bestTime: '1.23.50',
    bestTimeDesc: 'Pist Rekoru',
    prizes: ['300.000'],
    agfOdds: {},
    horses,
  };
}

// --- TEST 1: Parameter recovery from wrong priors + validation improvement ---
test('SelfCal Test 1: recovers true weights from wrong priors and improves OOS log-loss', () => {
  const train = makeWorld(420, 101);
  const val = makeWorld(220, 202);
  const start = makeThreeParamStore([0.3, 0.9, 0.4]);

  const res = calibrateWithValidation(
    start,
    makeLossFn(train),
    makeLossFn(val),
    {
      stages: [4, 2, 1, 0.5],
      maxPasses: 6,
      lambda: 0.6,
      trust: 2.5,
      randomDirs: 10,
      minImprove: 1e-6,
      seed: 42,
    },
    { nTrials: 1, B: 400, alpha: 0.05, minRaces: 150 }
  );

  assert.equal(res.accepted, true, `Expected acceptance, got: ${res.reason}`);
  assert.ok(res.valAfter < res.valBefore, 'Validation log-loss must strictly drop');
  assert.ok(res.valDiff.hi < 0, 'Upper 95% CI of (new - old) must be < 0');
  assert.ok(res.candidate.get('g0.b0') > 0.6, 'b0 should climb toward 0.9');
  assert.ok(res.candidate.get('g1.b1') < 0.65, 'b1 should move down toward 0.4');
});

// --- TEST 2: Trust region clamps parameter drift ---
test('SelfCal Test 2: trust region prevents parameter shift beyond trust * priorSd', () => {
  const train = makeWorld(300, 303);
  const start = makeThreeParamStore([0.1, 0.1, 0.1]);
  const trust = 0.5;
  const out = patternSearch(start, makeLossFn(train), {
    stages: [4, 2, 1, 0.5],
    maxPasses: 5,
    lambda: 0.1,
    trust,
    randomDirs: 8,
    minImprove: 1e-6,
    seed: 19,
  });

  for (const k of start.keys()) {
    const sd = start.specs.get(k)!.priorSd;
    const diff = Math.abs(out.store.get(k) - start.get(k));
    assert.ok(diff <= trust * sd + 1e-9, `Param ${k} exceeded trust region (${diff} > ${trust * sd})`);
  }
});

// --- TEST 3: Group ablation flags useful vs useless components ---
test('SelfCal Test 3: groupAblation identifies useful g0/g1 and flags zero-signal g2 as USELESS', () => {
  const val = makeWorld(320, 404);
  const store = makeThreeParamStore([0.9, 0.4, 0.0]);
  const abl = groupAblation(store, makeLossFn(val), 400);

  const byGroup = new Map(abl.map((r) => [r.group, r]));
  assert.equal(byGroup.get('g0')?.verdict, 'USEFUL');
  assert.equal(byGroup.get('g1')?.verdict, 'USEFUL');
  assert.equal(byGroup.get('g2')?.verdict, 'USELESS');
});

// --- TEST 4: Placebo leak test ---
test('SelfCal Test 4: placeboLeak detects signal on true labels and passes (no leak) on permuted winners', () => {
  const val = makeWorld(250, 505);
  const store = makeThreeParamStore([0.9, 0.4, 0.0]);
  const outs = makeEvalOutcomes(val, store);

  const permuted = permuteWinners(
    outs.map((o) => ({ winner: o.winner, n: o.p.length })),
    99
  );
  const permLoss = outs.map((o, i) => -Math.log(Math.max(o.p[permuted[i].winner] ?? 0, 1e-9)));
  const nullLoss = outs.map((o) => Math.log(o.p.length));
  const cleanCheck = placeboLeak(permLoss, nullLoss, 400);
  assert.equal(cleanCheck.leak, false, 'Randomly permuted winners must NOT show leakage');

  const realLoss = outs.map((o) => -Math.log(Math.max(o.p[o.winner] ?? 0, 1e-9)));
  const realSignal = placeboLeak(realLoss, nullLoss, 400);
  assert.equal(realSignal.leak, true, 'Real winners should significantly beat uniform null');
});

// --- TEST 5 & 6: Time-shift leak check & Canary determinism ---
test('SelfCal Test 5 & 6: timeShiftLeakCheck rejects future shift & Canary produces identical hash', () => {
  const val = makeWorld(180, 606);
  const store = makeThreeParamStore([0.9, 0.4, 0.0]);
  const outs = makeEvalOutcomes(val, store);

  const ts = timeShiftLeakCheck(outs, 300);
  assert.equal(ts.leak, false, 'Shifted outcomes must not leak predictive gain');

  const c1 = runCanaryDeterminismCheck(store);
  const c2 = runCanaryDeterminismCheck(store.clone());
  assert.equal(c1.passed, true);
  assert.equal(c1.canaryHash, c2.canaryHash);
});

// --- TEST 7: Segment report detects overconfidence on weak-signal segment ---
test('SelfCal Test 7: segmentReport flags OVERCONFIDENT on weak segment B', () => {
  const races = makeWorld(400, 707, [0.9, 0.4, 0.0], { weakSegB: true });
  const store = makeThreeParamStore([0.9, 0.4, 0.0]);
  const outs = makeEvalOutcomes(races, store);
  const rows = segmentReport(outs, (i) => races[i].seg, 80, 0.15, 30);
  const segA = rows.find((r) => r.segment === 'A');
  const segB = rows.find((r) => r.segment === 'B');

  assert.ok(segA && segB);
  assert.equal(segB.flag, 'OVERCONFIDENT', `Expected OVERCONFIDENT on weak segB, got ${segB.flag} (slope=${segB.slope.toFixed(2)})`);
  assert.notEqual(segA.flag, 'OVERCONFIDENT');
});

// --- TEST 8: Drift detection (PSI & Standardized Page-Hinkley) ---
test('SelfCal Test 8: PSI stays calm on stable distributions and Page-Hinkley triggers on world shift without false alarm', () => {
  const stableA = makeWorld(300, 801);
  const stableB = makeWorld(300, 802);
  const store = makeThreeParamStore([0.9, 0.4, 0.0]);
  const probsA = makeEvalOutcomes(stableA, store).map((o) => o.p[o.winner]);
  const probsB = makeEvalOutcomes(stableB, store).map((o) => o.p[o.winner]);

  const calmPsi = psi(probsA, probsB);
  assert.ok(calmPsi < 0.15, `Expected low PSI on matching distribution, got ${calmPsi}`);

  const shiftedProbs = probsB.map((p) => Math.min(0.95, p * 0.3 + 0.45));
  const alarmPsi = psi(probsA, shiftedProbs);
  assert.ok(alarmPsi > 0.25, `Expected high PSI > 0.25 on shifted probs, got ${alarmPsi}`);

  // Page-Hinkley: calm stream of 500 races should NOT trigger
  const refLosses = makeLossFn(stableA)(store);
  const calmStream = makeLossFn(makeWorld(500, 803))(store);
  const noAlarm = detectPostPromotionRollback(refLosses, calmStream, 0.5, 20);
  assert.equal(noAlarm.triggered, false, 'Calm stream must not trigger false Page-Hinkley alarm');

  // Inverted world stream after index 300 MUST trigger
  const badRaces = makeWorld(180, 804, [-0.9, -0.4, 0.0]);
  const badStream = [...calmStream.slice(0, 100), ...makeLossFn(badRaces)(store)];
  const alarm = detectPostPromotionRollback(refLosses, badStream, 0.5, 20);
  assert.equal(alarm.triggered, true, 'Shifted world must trigger Page-Hinkley alarm');
  assert.ok((alarm.alarmIndex ?? 999) >= 100);
});

// --- TEST 9: Scorecard market verdict honesty ---
test('SelfCal Test 9: scorecard computes MODEL_BETTER, MARKET_BETTER, and NO_DIFFERENCE accurately', () => {
  const val = makeWorld(260, 909);
  const trueStore = makeThreeParamStore([0.9, 0.4, 0.0]);
  const weakStore = makeThreeParamStore([0.1, 0.05, 0.0]);
  const marketOutcomes: RaceOutcome[] = val.map((r) => ({ p: r.marketP, winner: r.winner }));

  const strongScore = scorecard(makeEvalOutcomes(val, trueStore), marketOutcomes);
  assert.equal(strongScore.vsMarket?.verdict, 'MODEL_BETTER');

  const weakScore = scorecard(makeEvalOutcomes(val, weakStore), marketOutcomes);
  assert.equal(weakScore.vsMarket?.verdict, 'MARKET_BETTER');

  const tieScore = scorecard(marketOutcomes, marketOutcomes);
  assert.equal(tieScore.vsMarket?.verdict, 'NO_DIFFERENCE');
});

// --- TEST 10: Lifecycle State Machine & Cold-Start & Automatic Rollback ---
test('SelfCal Test 10: lifecycle blocks cold-start, promotes after shadow, and rolls back on PH alarm', () => {
  const cold = evaluateColdStartReadiness(140);
  assert.equal(cold.overallReady, false);

  const observeRes = evaluateLifecycleTransition('OBSERVE', 'auto', {
    valRaceCount: 140,
    minRacesRequired: 300,
    bootstrapUpperCI: -0.02,
    eceDelta: 0,
    eceTol: 0.02,
    placeboLeakDetected: false,
    timeShiftLeakDetected: false,
    canaryPassed: true,
    hasMajorSegmentDegradation: false,
    paramsWithinBoundsAndTrust: true,
    parsimonyApplied: true,
    shadowCount: 0,
    shadowRequired: 40,
    shadowNotWorseThanChampion: true,
    postPromoPageHinkleyAlarm: false,
  });
  assert.equal(observeRes.nextState, 'OBSERVE');
  assert.equal(observeRes.shouldApplyCandidate, false);

  const shadowRes = evaluateLifecycleTransition('OBSERVE', 'auto', {
    valRaceCount: 320,
    minRacesRequired: 300,
    bootstrapUpperCI: -0.02,
    eceDelta: 0,
    eceTol: 0.02,
    placeboLeakDetected: false,
    timeShiftLeakDetected: false,
    canaryPassed: true,
    hasMajorSegmentDegradation: false,
    paramsWithinBoundsAndTrust: true,
    parsimonyApplied: true,
    shadowCount: 0,
    shadowRequired: 400,
    shadowNotWorseThanChampion: true,
    postPromoPageHinkleyAlarm: false,
  });
  assert.equal(shadowRes.nextState, 'SHADOW');

  const promoRes = evaluateLifecycleTransition('SHADOW', 'auto', {
    valRaceCount: 320,
    minRacesRequired: 300,
    bootstrapUpperCI: -0.02,
    eceDelta: 0,
    eceTol: 0.02,
    placeboLeakDetected: false,
    timeShiftLeakDetected: false,
    canaryPassed: true,
    hasMajorSegmentDegradation: false,
    paramsWithinBoundsAndTrust: true,
    parsimonyApplied: true,
    shadowCount: 120,
    shadowRequired: 40,
    shadowNotWorseThanChampion: true,
    postPromoPageHinkleyAlarm: false,
  });
  assert.equal(promoRes.nextState, 'PROMOTED');
  assert.equal(promoRes.shouldApplyCandidate, true);

  const rollbackRes = evaluateLifecycleTransition('PROMOTED', 'auto', {
    valRaceCount: 320,
    minRacesRequired: 300,
    bootstrapUpperCI: -0.02,
    eceDelta: 0,
    eceTol: 0.02,
    placeboLeakDetected: false,
    timeShiftLeakDetected: false,
    canaryPassed: true,
    hasMajorSegmentDegradation: false,
    paramsWithinBoundsAndTrust: true,
    parsimonyApplied: true,
    shadowCount: 0,
    shadowRequired: 40,
    shadowNotWorseThanChampion: true,
    postPromoPageHinkleyAlarm: true,
  });
  assert.equal(rollbackRes.nextState, 'ROLLED_BACK');
  assert.equal(rollbackRes.shouldRollback, true);
});

// --- TEST 11: End-to-End TJK Scoring: AGF-Free Saf Güç + Smart Reconciliation + Legacy Switch ---
test('SelfCal Test 11: scoreRaceHorses isolates Model A from AGF, tags Şişmiş Favori & Değerli Sürpriz, and conserves winProbPct=100', () => {
  // Vulnerable high-AGF chalk (poor recent form, high layoff, no gallops)
  const chalk = makeTjkHorse(1, {
    name: 'SISKIN_FAVORI',
    agfPercentage: 48,
    agf2Percentage: 47,
    ganyan: 1.5,
    lastSix: '78K96K',
    daysSinceLastRace: 165,
    pastRaces: [makePast({ position: 8, timeSeconds: 89.2, speedPer100m: 6.37 })],
    gallops: [],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 8,
        firsts: 0,
        seconds: 0,
        thirds: 1,
        fourths: 1,
        fifths: 1,
        earnings: '20.000',
        winRate: 0,
        placeRate: 13,
      },
    ],
  });

  // Strong athletic surprise runner ignored by AGF (sharp gallop, close recent finishes, 2nd race back)
  const underdog = makeTjkHorse(2, {
    name: 'DEGERLI_SURPRIZ',
    agfPercentage: 4,
    agf2Percentage: 4,
    ganyan: 18.5,
    lastSix: '21K22K',
    daysSinceLastRace: 14,
    pastRaces: [
      makePast({
        date: '15.11.2026',
        position: 2,
        timeSeconds: 84.3,
        speedPer100m: 6.02,
      }),
      makePast({
        date: '25.10.2026',
        position: 1,
        timeSeconds: 84.5,
        speedPer100m: 6.04,
      }),
    ],
  });

  const field = [
    chalk,
    underdog,
    makeTjkHorse(3, { agfPercentage: 16, ganyan: 5.5 }),
    makeTjkHorse(4, { agfPercentage: 14, ganyan: 6.5 }),
    makeTjkHorse(5, { agfPercentage: 10, ganyan: 9.0 }),
    makeTjkHorse(6, { agfPercentage: 8, ganyan: 11.0 }),
  ];

  const scoredA = scoreRaceHorses(makeTjkRace(field), 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
  });
  const totalProb = scoredA.horses.reduce((s, h) => s + (h.scoreBreakdown?.winProbPct ?? 0), 0);
  assert.ok(Math.abs(totalProb - 100) < 0.3, `Expected winProbPct sum ~100, got ${totalProb}`);

  const sChalk = scoredA.horses.find((h) => h.id === chalk.id)!;
  const sUnderdog = scoredA.horses.find((h) => h.id === underdog.id)!;

  assert.ok(
    (sUnderdog.scoreBreakdown?.fundamentalRank ?? 99) < (sChalk.scoreBreakdown?.fundamentalRank ?? 0),
    'Underdog must outrank bloated chalk in pure AGF-free fundamentalRank'
  );
  assert.equal(sUnderdog.scoreBreakdown?.reconciliationTag, 'Değerli Sürpriz');
  assert.equal(sChalk.scoreBreakdown?.reconciliationTag, 'Şişmiş Favori Riski');

  // Strict Model A invariance under dramatic AGF perturbation
  const mutatedField = field.map((h) =>
    h.id === underdog.id ? { ...h, agfPercentage: 52, agf2Percentage: 52, ganyan: 1.4 } : h
  );
  const scoredB = scoreRaceHorses(makeTjkRace(mutatedField), 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
  });
  const sUnderdogMut = scoredB.horses.find((h) => h.id === underdog.id)!;
  assert.equal(
    sUnderdogMut.scoreBreakdown?.fundamentalWinProbPct,
    sUnderdog.scoreBreakdown?.fundamentalWinProbPct,
    'Model A fundamentalWinProbPct must be 100% invariant to AGF/Ganyan changes'
  );

  // Legacy engineMode switch keeps pipeline working cleanly
  const legacyScored = scoreRaceHorses(
    makeTjkRace(field),
    'İstanbul',
    { ...DEFAULT_ALGORITHM_SETTINGS, engineMode: 'legacy' },
    { monteCarloIterations: 0 }
  );
  assert.ok(legacyScored.horses.every((h) => h.predictionScore > 0));
});

// --- TEST 12: Exact UTC Calendar Gaps, S800 Range Parsing & Equipment Token Diff ---
test('SelfCal Test 12: racingMetrics computes exact UTC calendar gaps, parses S800 ranges, and tokenizes/diffs equipment', () => {
  // Exact calendar day math across month boundaries and DST shifts
  const d1 = parseCalendarDateUtcMs('10.07.2026');
  const d2 = parseCalendarDateUtcMs('14.09.2026');
  assert.ok(d1 > 0 && d2 > d1);
  assert.equal(calendarDaysBetween('14.09.2026', '10.07.2026'), 66);
  assert.equal(calendarDaysBetween('28.09.2026', '14.09.2026'), 14);
  assert.equal(calendarDaysBetween('12.10.2026', '28.09.2026'), 14);
  assert.equal(calendarDaysBetween('11.11.2026', '12.10.2026'), 30);

  // Unsorted past races are sorted newest-first and gaps match calendar days
  const unsorted = [
    makePast({ date: '10.07.2026', dateTimestamp: 0 }),
    makePast({ date: '28.09.2026', dateTimestamp: 0 }),
    makePast({ date: '14.09.2026', dateTimestamp: 0 }),
  ];
  const sorted = sortPastRacesNewestFirst(unsorted);
  assert.deepEqual(
    sorted.map((r) => r.date),
    ['28.09.2026', '14.09.2026', '10.07.2026']
  );
  const { daysToTargetRace, gapsBeforeEachStart } = computePastRaceGaps(sorted, '28.10.2026');
  assert.equal(daysToTargetRace, 30);
  assert.deepEqual(gapsBeforeEachStart, [14, 66, null]);

  // S800 range parsing: "1.06.97-1.07.37" -> average 67.17s
  const parsedRange = parseRaceSon800RangeSec('1.06.97-1.07.37');
  assert.ok(parsedRange.midSec !== null && Math.abs(parsedRange.midSec - 67.17) < 0.01);
  const parsedSingle = parseRaceSon800RangeSec('0.49.50');
  assert.ok(parsedSingle.midSec !== null && Math.abs(parsedSingle.midSec - 49.5) < 0.01);

  // Equipment tokenization & change diffing
  assert.deepEqual(parseEquipmentTokens('DBSKGSK'), ['DB', 'SKG', 'SK']);
  assert.equal(formatEquipmentDisplay('DBSKGSK'), 'DB SKG SK');
  const eqDiff = diffEquipment('DB SKG SK', 'DB SK');
  assert.equal(eqDiff.changed, true);
  assert.deepEqual(eqDiff.added, ['SKG']);
  assert.deepEqual(eqDiff.removed, []);
  assert.deepEqual(eqDiff.tokens, ['DB', 'SKG', 'SK']);
});

// --- TEST 13: Hippodrome+Surface Benchmark Scoring & Model A AGF Invariance ---
test('SelfCal Test 13: Hippodrome benchmark evaluates Fark + Geç Çıkış + sn/100m + S800 without touching AGF', () => {
  const peerA = makeTjkHorse(1, {
    name: 'FAST_CLOSER',
    agfPercentage: 6,
    ganyan: 14.0,
    pastRaces: [
      makePast({
        date: '20.11.2026',
        city: 'Şanlıurfa',
        distance: 1800,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 2,
        speedPer100m: 6.45,
        secondsBehindWinner: 0.3,
        lateBreak: '2 Boy',
        raceSon800: '1.05.20-1.05.60',
      }),
      makePast({
        date: '05.11.2026',
        city: 'Şanlıurfa',
        distance: 1800,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 1,
        speedPer100m: 6.42,
        secondsBehindWinner: 0,
        raceSon800: '1.04.80-1.05.20',
      }),
    ],
  });

  const peerB = makeTjkHorse(2, {
    name: 'SLOW_FADE',
    agfPercentage: 42,
    ganyan: 1.8,
    pastRaces: [
      makePast({
        date: '20.11.2026',
        city: 'Şanlıurfa',
        distance: 1800,
        surface: 'Kum',
        surfaceType: 'KUM',
        position: 7,
        speedPer100m: 6.88,
        secondsBehindWinner: 5.5,
        raceSon800: '1.08.80-1.09.20',
      }),
    ],
  });

  const extra = [3, 4, 5, 6].map((idx) =>
    makeTjkHorse(idx, {
      pastRaces: [
        makePast({
          date: '18.11.2026',
          city: 'Şanlıurfa',
          distance: 1800,
          surface: 'Kum',
          surfaceType: 'KUM',
          position: 4,
          speedPer100m: 6.68,
          secondsBehindWinner: 2.2,
          raceSon800: '1.07.00-1.07.40',
        }),
      ],
    })
  );

  const race: Race = {
    ...makeTjkRace([peerA, peerB, ...extra]),
    surface: 'Kum',
    distanceMeters: 1800,
    distance: '1800m',
    raceDate: '2026-11-30',
  };

  const benchmarks = buildHippodromeSurfaceBenchmarks([race]);
  const sumA = computeHorseHippodromeBenchmarkSummary(peerA, race, benchmarks);
  const sumB = computeHorseHippodromeBenchmarkSummary(peerB, race, benchmarks);
  assert.ok(sumA.sampleCount >= 2);
  assert.ok(
    sumA.combinedSignal > sumB.combinedSignal,
    'Faster closer with late break compensation must beat slow peer against hippodrome+surface baseline'
  );

  const scored1 = scoreRaceHorses(race, 'Şanlıurfa', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    hippoBenchmarks: benchmarks,
    referenceDateYmd: '2026-11-30',
  });
  const s1A = scored1.horses.find((h) => h.id === peerA.id)!;
  const s1B = scored1.horses.find((h) => h.id === peerB.id)!;
  assert.ok((s1A.scoreBreakdown?.fundamentalWinProbPct ?? 0) > (s1B.scoreBreakdown?.fundamentalWinProbPct ?? 0));
  assert.ok(s1A.scoreBreakdown?.hippoBenchmarkNote);

  // Swap AGF/Ganyan completely — Model A must remain untouched
  const swapped: Race = {
    ...makeTjkRace(
      race.horses.map((h) =>
        h.id === peerA.id
          ? { ...h, agfPercentage: 45, agf2Percentage: 45, ganyan: 1.7 }
          : h.id === peerB.id
            ? { ...h, agfPercentage: 4, agf2Percentage: 4, ganyan: 16.0 }
            : h
      )
    ),
    surface: 'Kum',
    distanceMeters: 1800,
    distance: '1800m',
    raceDate: '2026-11-30',
  };
  const scored2 = scoreRaceHorses(swapped, 'Şanlıurfa', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    hippoBenchmarks: benchmarks,
    referenceDateYmd: '2026-11-30',
  });
  assert.equal(
    scored2.horses.find((h) => h.id === peerA.id)?.scoreBreakdown?.fundamentalWinProbPct,
    s1A.scoreBreakdown?.fundamentalWinProbPct
  );
});

// --- TEST 14: 1+ Month Post-Layoff Progressive Step-Up + Winner Boost + SelfCal Training ---
test('SelfCal Test 14: 1+ month post-layoff progressive scoring increases across starts and trains via SelfCal pipeline', () => {
  // Horse returning today from 42g break (stepIndex = 0)
  const hReturning = makeTjkHorse(1, {
    daysSinceLastRace: 42,
    pastRaces: [makePast({ date: '19.10.2026', position: 4 })],
  });
  // Horse running 2nd start after 42g break (stepIndex = 1)
  const hSecondBack = makeTjkHorse(2, {
    daysSinceLastRace: 14,
    pastRaces: [
      makePast({ date: '16.11.2026', position: 3 }),
      makePast({ date: '05.10.2026', position: 5 }),
    ],
  });
  // Horse running 3rd start after 42g break, AND won the previous start after the break! (stepIndex = 2, won = true)
  const hThirdBackWinner = makeTjkHorse(3, {
    daysSinceLastRace: 14,
    pastRaces: [
      makePast({ date: '16.11.2026', position: 1 }),
      makePast({ date: '02.11.2026', position: 3 }),
      makePast({ date: '20.09.2026', position: 4 }),
    ],
  });

  const eval0 = evaluatePostMonthLayoffState(hReturning, '30.11.2026');
  const eval1 = evaluatePostMonthLayoffState(hSecondBack, '30.11.2026');
  const eval2 = evaluatePostMonthLayoffState(hThirdBackWinner, '30.11.2026');

  assert.equal(eval0.stepIndexAfterMonthBreak, 0);
  assert.equal(eval1.stepIndexAfterMonthBreak, 1);
  assert.equal(eval2.stepIndexAfterMonthBreak, 2);
  assert.equal(eval2.wonAfterMonthBreak, true);

  // Scoring verifies progressive score ramp across post-1-month states (holding all else fixed)
  const field = [
    hReturning,
    hSecondBack,
    hThirdBackWinner,
    makeTjkHorse(4),
    makeTjkHorse(5),
    makeTjkHorse(6),
  ];
  const scored = scoreRaceHorses(
    { ...makeTjkRace(field), raceDate: '2026-11-30' },
    'İstanbul',
    DEFAULT_ALGORITHM_SETTINGS,
    { monteCarloIterations: 0, referenceDateYmd: '30.11.2026' }
  );
  const s0 = scored.horses.find((h) => h.id === hReturning.id)!;
  const s1 = scored.horses.find((h) => h.id === hSecondBack.id)!;
  const s2 = scored.horses.find((h) => h.id === hThirdBackWinner.id)!;
  const layoffFactor = (h: Horse) =>
    h.scoreBreakdown!.factors.find((f) => f.key === 'layoffTargetWeight')?.score ?? 0;
  assert.ok(
    layoffFactor(s0) < layoffFactor(s1) && layoffFactor(s1) < layoffFactor(s2),
    `Expected progressive layoff factor scores, got ${layoffFactor(s0)} -> ${layoffFactor(s1)} -> ${layoffFactor(s2)}`
  );
  assert.ok((s0.scoreBreakdown?.subModelProbs?.fitness ?? 0) < (s2.scoreBreakdown?.subModelProbs?.fitness ?? 0));
  assert.ok(s2.scoreBreakdown!.postMonthStateLabel?.includes('Kazandı'));

  // Verify SelfCal ParamStore includes the Part B parameters and pipeline trains safely
  const store = buildParamStoreFromSettings(DEFAULT_ALGORITHM_SETTINGS);
  assert.ok(store.has('form.postMonthStep1'));
  assert.ok(store.has('form.postMonthWinBoost'));
  assert.ok(store.has('speed.hippoBenchWeight'));

  const dates = ['2026-11-01', '2026-11-05', '2026-11-10', '2026-11-15', '2026-11-20', '2026-11-25'];
  const simRaces = dates.flatMap((d, di) =>
    [1, 2].map((rNum) => {
      const winnerIdx = (di + rNum) % 6;
      const horses = Array.from({ length: 6 }, (_, hi) =>
        makeTjkHorse(hi + 1, {
          agfPercentage: hi === winnerIdx ? 28 : 14,
          ganyan: hi === winnerIdx ? 2.8 : 6.5,
        })
      );
      return {
        id: `${d}_ist_${rNum}`,
        date: d,
        hippodromeName: 'İstanbul',
        race: makeTjkRace(horses),
        winnerHorseId: horses[winnerIdx].id,
      };
    })
  );

  const pipeRes = runSelfCalibrationAuditPipeline({
    races: simRaces,
    collectedDates: dates,
    currentSettings: DEFAULT_ALGORITHM_SETTINGS,
    candidateSettings: DEFAULT_ALGORITHM_SETTINGS,
    scoreRaceWithStore: (r, st) => {
      const winner = r.horses.findIndex((h) => h.agfPercentage > 20);
      const logits = r.horses.map(
        (h) => st.get('speed.hippoBenchWeight') * 0.1 + (h.agfPercentage > 20 ? 1.2 : 0.2)
      );
      return {
        modelProbs: softmaxProbs(logits, st.get('calib.temperature')),
        marketProbs: softmaxProbs(
          r.horses.map((h) => h.agfPercentage / 20),
          1
        ),
        winnerIdx: winner >= 0 ? winner : 0,
      };
    },
  });
  assert.ok(pipeRes.summary);
  assert.ok(pipeRes.recommendedSettings);
});

// --- TEST 15: Margin-Aware Pace Normalization & Cross-Distance bestTimeDesc Scaling ---
test('SelfCal Test 15: tight-finish 6th outperforms wide-beaten 6th and bestTimeDesc scales safely across distances', () => {
  const tightSixth = makeTjkHorse(1, {
    name: 'TIGHT_SIXTH',
    agfPercentage: 5,
    ganyan: 18.0,
    bestTime: '1.10.20',
    bestTimeDesc: '1200m Çim (10.10.2026)',
    pastRaces: [
      makePast({
        distance: 2000,
        surface: 'Çim',
        surfaceType: 'ÇİM',
        position: 6,
        winnerTimeSeconds: 123.0,
        secondsBehindWinner: 0.65,
        speedPer100m: undefined as unknown as number,
      }),
    ],
  });
  const farSixth = makeTjkHorse(2, {
    name: 'FAR_SIXTH',
    agfPercentage: 40,
    ganyan: 1.9,
    bestTime: '',
    pastRaces: [
      makePast({
        distance: 2000,
        surface: 'Çim',
        surfaceType: 'ÇİM',
        position: 6,
        winnerTimeSeconds: 123.0,
        secondsBehindWinner: 6.2,
        speedPer100m: undefined as unknown as number,
      }),
    ],
  });
  const peers = [3, 4, 5, 6].map((i) => makeTjkHorse(i, { agfPercentage: 14, ganyan: 6.5 }));
  const race = {
    ...makeTjkRace([tightSixth, farSixth, ...peers]),
    distance: '2000m',
    distanceMeters: 2000,
    surface: 'Çim',
    surfaceLabel: 'Çim',
  };

  const scoredA = scoreRaceHorses(race, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
  });
  const sTight = scoredA.horses.find((h) => h.id === tightSixth.id)!;
  const sFar = scoredA.horses.find((h) => h.id === farSixth.id)!;

  assert.ok(
    (sTight.scoreBreakdown?.fundamentalWinProbPct ?? 0) > (sFar.scoreBreakdown?.fundamentalWinProbPct ?? 0),
    'Close 0.65s 6th with 1200m->2000m bestTime must beat 6.2s beaten 6th'
  );

  const swapped = {
    ...makeTjkRace([
      { ...tightSixth, agfPercentage: 45, ganyan: 1.6 },
      { ...farSixth, agfPercentage: 4, ganyan: 19.0 },
      ...peers,
    ]),
    distance: '2000m',
    distanceMeters: 2000,
    surface: 'Çim',
    surfaceLabel: 'Çim',
  };
  const scoredB = scoreRaceHorses(swapped, 'İstanbul', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
  });
  assert.equal(
    scoredB.horses.find((h) => h.id === tightSixth.id)?.scoreBreakdown?.fundamentalWinProbPct,
    sTight.scoreBreakdown?.fundamentalWinProbPct
  );
});


