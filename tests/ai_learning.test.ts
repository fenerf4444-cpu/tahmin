import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AiLearningMemoryState,
  AiPostRaceLessonRule,
  DEFAULT_ALGORITHM_SETTINGS,
  FullResponse,
  Horse,
  PastRace,
  Race,
} from '../types';
import { scoreRaceHorses } from '../services/scoringEngine';
import { recalculateAllPrograms } from '../services/tjkService';
import {
  computeDeterministicPostRaceDiagnostics,
  EMPTY_AI_LEARNING_MEMORY,
  mergeAiLearningMemory,
  recomputeActiveAdjustmentsFromRules,
} from '../services/aiLearningService';
import { analyzeHorsePastRaces } from '../services/pastRaceAnalysis';

function makePast(overrides: Partial<PastRace> = {}): PastRace {
  return {
    date: '20.11.2026',
    dateTimestamp: Date.UTC(2026, 10, 20),
    city: 'İzmir',
    distance: 1400,
    surface: 'Kum',
    surfaceType: 'KUM',
    time: '1.38.90',
    timeSeconds: 98.9,
    speedPer100m: 7.06,
    position: 5,
    jockey: 'M.M.KARABULUT',
    weight: 54,
    equipment: 'KG',
    startGate: 6,
    ganyan: 18.0,
    group: 'Maiden',
    raceClass: 'Maiden',
    handicap: 32,
    prize: '180.000',
    s20: 14,
    trackCondition: 'Normal',
    raceType: 'Maiden',
    raceCode: 'R_IZMIR_PAST',
    raceRunnerCount: 12,
    ...overrides,
  };
}

function makeRunner(idx: number, overrides: Partial<Horse> = {}): Horse {
  return {
    id: `h_${idx}`,
    name: `SAFKAN_${idx}`,
    age: '3y a d',
    sex: 'Dişi',
    origin: 'ARAP_BABA - ARAP_ANNE',
    breed: 'Arap',
    coatColor: 'al',
    father: 'ARAP_BABA',
    mother: 'ARAP_ANNE',
    broodmareSire: 'TURBO',
    jockey: idx % 2 === 0 ? 'Y.GÖKÇE' : 'A.YILDIZ',
    trainer: `ANTR_${idx}`,
    owner: `SAHIP_${idx}`,
    weight: 57,
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: String(idx),
    startGate: idx,
    handicap: 42,
    lastSix: '45324',
    lastSixClean: '45324',
    son20: 14,
    daysSinceLastRace: 14,
    equipment: 'KG DB',
    ganyan: 5.5 + idx * 1.2,
    agfPercentage: Math.max(2, 22 - idx * 2),
    agf2Percentage: Math.max(2, 22 - idx * 2),
    agfRank: idx,
    scratched: false,
    stablemate: false,
    predictionScore: 60,
    pastRaces: [makePast({ position: Math.min(8, idx + 1) })],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 5,
        firsts: idx === 1 ? 1 : 0,
        seconds: 1,
        thirds: 1,
        fourths: 1,
        fifths: 0,
        earnings: '120.000',
        winRate: idx === 1 ? 20 : 0,
        placeRate: 60,
      },
    ],
    gallops: [
      {
        date: '05.12.2026',
        dateTimestamp: Date.UTC(2026, 11, 5),
        hippodrome: 'İzmir',
        surface: 'Kum',
        workType: 'Galop',
        status: 'Ç',
        jockey: 'M.M.KARABULUT',
        t1000: '1.11.4',
        t800: '0.56.8',
        t600: '0.42.1',
        t400: '0.27.5',
        pacePer200m: 13.75,
      },
    ],
    ...overrides,
  };
}

function makeHandicapRace(horses: Horse[], overrides: Partial<Race> = {}): Race {
  return {
    number: 4,
    code: '294004',
    time: '16:00',
    distance: '1400m',
    distanceMeters: 1400,
    surface: 'Kum',
    surfaceLabel: 'Kum: Normal',
    bestTime: '1.35.10',
    bestTimeDesc: 'Pist Rekoru',
    prizes: ['220.000', '88.000', '44.000'],
    type: 'Handikap 14',
    groupInfo: '3 Yaşlı Araplar',
    breed: 'Arap',
    raceDate: '2026-12-10',
    horses,
    agfOdds: Object.fromEntries(horses.map((h) => [h.startNumber, h.agfPercentage])),
    ...overrides,
  };
}

function makeLessonRule(overrides: Partial<AiPostRaceLessonRule> = {}): AiPostRaceLessonRule {
  return {
    ruleId: 'rule_izmir_4',
    raceKey: '20261210_izmir_R4',
    raceDate: '20261210',
    city: 'İzmir',
    raceNumber: 4,
    raceType: 'Handikap 14',
    surface: 'Kum',
    distanceMeters: 1400,
    winnerName: 'BERRUNAZ',
    winnerStartNumber: '14',
    winnerGanyan: 48.0,
    winnerAgfPct: 1.6,
    predictedRank: 15,
    predictedScore: 39,
    patternTag: 'LIGHTWEIGHT_HANDICAP',
    ruleTitle: 'Handikap hafif siklet + takı sıçraması',
    missedReasonSummary: '53 kg hafif siklet ve takı değişikliği HP düşüklüğü nedeniyle gölgelendi.',
    futureGuidance: '52-54.5 kg handikap ve takı değişikliği olan safkanlara ek tolerans ver.',
    adjustments: {
      lightweightHandicapBoost: 4.2,
      classDropReboundBoost: 0,
      equipmentChangeBoost: 3.4,
      hiddenCloseEffortBoost: 2.8,
      closerPaceCollapseBoost: 0,
      sparseHistoryFloorBoost: 3.6,
    },
    confidence: 0.9,
    createdAtMs: Date.now(),
    ...overrides,
  };
}

test('AI Learning Test 1: Handicap 53kg low-HP runner receives Hafif siklet edge and Model A remains AGF/Ganyan invariant', () => {
  const heavyPeer1 = makeRunner(1, { weight: 60, handicap: 49, son20: 15, agfPercentage: 28, ganyan: 2.8 });
  const heavyPeer2 = makeRunner(2, { weight: 59, handicap: 47, son20: 15, agfPercentage: 22, ganyan: 3.6 });
  const midPeer = makeRunner(3, { weight: 57, handicap: 45, son20: 14, agfPercentage: 16, ganyan: 5.5 });
  const lightUpsetCandidate = makeRunner(14, {
    name: 'BERRUNAZ_TEST',
    weight: 53,
    handicap: 31, // well below avgHp (~43) - previously blocked lightweight edge & double penalized HP
    son20: 14,
    equipment: 'KG SK',
    agfPercentage: 1.6,
    agf2Percentage: 1.6,
    agfRank: 13,
    ganyan: 48.0,
    pastRaces: [
      makePast({
        position: 5,
        secondsBehindWinner: 1.4,
        equipment: 'KG',
        weight: 55,
      }),
    ],
  });

  const raceA = makeHandicapRace([heavyPeer1, heavyPeer2, midPeer, lightUpsetCandidate]);
  const scoredA = scoreRaceHorses(raceA, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  const scoredLight = scoredA.horses.find((h) => h.startNumber === '14')!;
  assert.ok(scoredLight, 'Runner #14 should exist in scored output');
  assert.ok(
    scoredLight.scoreBreakdown?.insights.some((line) => /Hafif siklet/i.test(line)),
    `Expected lightweight handicap insight on 53kg low-HP runner, got: ${JSON.stringify(scoredLight.scoreBreakdown?.insights)}`
  );

  // Extreme AGF/Ganyan mutation must leave Model A fundamentalWinProbPct bitwise identical
  const raceB = makeHandicapRace(
    raceA.horses.map((h) => ({
      ...h,
      agfPercentage: h.startNumber === '14' ? 58 : 14,
      agf2Percentage: h.startNumber === '14' ? 58 : 14,
      agfRank: h.startNumber === '14' ? 1 : 4,
      ganyan: h.startNumber === '14' ? 1.3 : 35.0,
    }))
  );
  const scoredB = scoreRaceHorses(raceB, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  for (let i = 0; i < scoredA.horses.length; i++) {
    assert.equal(
      scoredB.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      scoredA.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      `Model A fundamentalWinProbPct for horse #${scoredA.horses[i].startNumber} must stay strictly invariant to AGF/Ganyan`
    );
  }
});

test('AI Learning Test 2: Active learned rules boost matching future Handicap runners while finished races remain frozen', () => {
  const lightCandidate = makeRunner(14, {
    name: 'HAFIF_ADAY',
    weight: 52.5,
    handicap: 34,
    equipment: 'KG SK',
    agfPercentage: 2.0,
    ganyan: 36.0,
    pastRaces: [
      makePast({
        position: 5,
        secondsBehindWinner: 1.1,
        equipment: 'KG',
      }),
    ],
  });
  const topWeight = makeRunner(1, {
    weight: 60,
    handicap: 48,
    agfPercentage: 30,
    ganyan: 2.5,
  });

  const openRace = makeHandicapRace([topWeight, lightCandidate], { number: 4, hasOfficialResults: false });
  const finishedRace = makeHandicapRace(
    [
      {
        ...topWeight,
        id: 'fin_1',
        predictionScore: 77,
        officialResult: { rank: 2, time: '1.39.02', margin: '1 Boy', ganyan: 2.5 },
      },
      {
        ...lightCandidate,
        id: 'fin_14',
        predictionScore: 41,
        officialResult: { rank: 1, time: '1.38.75', margin: '1.5 Boy', ganyan: 48.0 },
      },
    ],
    { number: 3, hasOfficialResults: true }
  );

  const memoryWithLessons: AiLearningMemoryState = {
    version: 1,
    updatedAtMs: Date.now(),
    totalRacesAnalyzed: 1,
    activeAdjustments: {
      lightweightHandicapBoost: 4.2,
      classDropReboundBoost: 0,
      equipmentChangeBoost: 3.4,
      hiddenCloseEffortBoost: 2.8,
      closerPaceCollapseBoost: 0,
      sparseHistoryFloorBoost: 3.6,
    },
    rules: [makeLessonRule()],
    autopsies: {},
  };

  const baseScored = scoreRaceHorses(openRace, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
    aiLearningMemory: EMPTY_AI_LEARNING_MEMORY,
  });
  const boostedScored = scoreRaceHorses(openRace, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
    aiLearningMemory: memoryWithLessons,
  });

  const baseLight = baseScored.horses.find((h) => h.startNumber === '14')!;
  const boostedLight = boostedScored.horses.find((h) => h.startNumber === '14')!;

  assert.ok(
    boostedLight.predictionScore > baseLight.predictionScore,
    `Expected AI learning to boost predictionScore (${baseLight.predictionScore} -> ${boostedLight.predictionScore})`
  );
  assert.ok(
    (boostedLight.scoreBreakdown?.fundamentalWinProbPct ?? 0) >
      (baseLight.scoreBreakdown?.fundamentalWinProbPct ?? 100),
    `Expected AI learning to increase Model A fundamentalWinProbPct (${baseLight.scoreBreakdown?.fundamentalWinProbPct} -> ${boostedLight.scoreBreakdown?.fundamentalWinProbPct})`
  );
  assert.ok(
    boostedLight.scoreBreakdown?.insights.some((i) => i.startsWith('AI Öğrenme')),
    'Expected AI Öğrenme insight tag in scoreBreakdown'
  );

  // recalculateAllPrograms must freeze finished races while updating open races
  const response: FullResponse = {
    success: true,
    dateStr: '20261210',
    hippodromes: [
      {
        key: 'izmir',
        code: '3',
        name: 'İzmir Şirinyer Hipodromu',
        city: 'İzmir',
        date: '20261210',
        races: [finishedRace, openRace],
      },
    ],
  };

  const recalc = recalculateAllPrograms(response, DEFAULT_ALGORITHM_SETTINGS, {
    aiLearningMemory: memoryWithLessons,
  });
  const recalcFinished = recalc.hippodromes[0].races.find((r) => r.number === 3)!;
  const recalcOpen = recalc.hippodromes[0].races.find((r) => r.number === 4)!;

  assert.equal(
    recalcFinished.horses.find((h) => h.startNumber === '14')?.predictionScore,
    41,
    'Finished race historical predictionScore must remain strictly frozen'
  );
  assert.ok(
    (recalcOpen.horses.find((h) => h.startNumber === '14')?.predictionScore ?? 0) > baseLight.predictionScore,
    'Open race must reflect recalculated AI learning boost'
  );
});

test('AI Learning Test 3: computeDeterministicPostRaceDiagnostics captures İzmir-style upset & lightweight pattern', () => {
  const runners = [
    makeRunner(14, {
      name: 'Berrunaz',
      weight: 53,
      handicap: 32,
      equipment: 'KG SK',
      agfPercentage: 1.6,
      agfRank: 13,
      ganyan: 48.0,
      predictionScore: 39,
      officialResult: { rank: 1, time: '1.38.75', margin: '1,5 Boy', ganyan: 48.0, agfPct: 1.6 },
    }),
    makeRunner(7, {
      name: 'Hasgökçe',
      weight: 52,
      handicap: 34,
      agfPercentage: 11.4,
      agfRank: 3,
      ganyan: 7.4,
      predictionScore: 66,
      officialResult: { rank: 2, time: '1.39.02', margin: '3 Boy', ganyan: 7.4, agfPct: 11.4 },
    }),
    makeRunner(2, {
      name: 'Öke Hatun',
      weight: 58,
      handicap: 44,
      agfPercentage: 10.7,
      agfRank: 4,
      ganyan: 5.25,
      predictionScore: 59,
      officialResult: { rank: 3, time: '1.39.49', margin: '3 Boy', ganyan: 5.25, agfPct: 10.7 },
    }),
    makeRunner(6, {
      name: 'İzotop',
      weight: 54.5,
      handicap: 36,
      agfPercentage: 3.3,
      agfRank: 8,
      ganyan: 23.5,
      predictionScore: 48,
      officialResult: { rank: 4, time: '1.39.96', margin: '1 Boy', ganyan: 23.5, agfPct: 3.3 },
    }),
    makeRunner(15, {
      name: 'Özasyalı',
      weight: 53,
      handicap: 33,
      agfPercentage: 3.9,
      agfRank: 7,
      ganyan: 17.45,
      predictionScore: 47,
      officialResult: { rank: 5, time: '1.40.13', margin: '', ganyan: 17.45, agfPct: 3.9 },
    }),
    makeRunner(1, {
      name: 'Favori',
      weight: 60,
      handicap: 48,
      agfPercentage: 26,
      agfRank: 1,
      ganyan: 2.2,
      predictionScore: 81,
      officialResult: { rank: 7, time: '1.41.00', margin: '', ganyan: 2.2, agfPct: 26 },
    }),
  ];

  const race = makeHandicapRace(runners, { hasOfficialResults: true });
  const diag = computeDeterministicPostRaceDiagnostics(race, {
    date: '20261210',
    key: 'izmir',
    city: 'İzmir',
    name: 'İzmir Şirinyer',
  });

  assert.ok(diag, 'Diagnostics must be produced when official winner exists');
  assert.equal(diag.surpriseSeverity, 'MAJOR');
  assert.equal(diag.predictedRankOfWinner, 6);
  assert.equal(diag.lightweightTop5Count, 4);
  assert.equal(diag.isHandicapRace, true);
  assert.equal(diag.recommendedPatternHint, 'LIGHTWEIGHT_HANDICAP');
  assert.ok(diag.findings.some((f) => /hafif siklet|sürpriz|HP puanı/i.test(f)));
});

test('AI Learning Test 4: recomputeActiveAdjustmentsFromRules & mergeAiLearningMemory clamp to [0, 5] and prioritize fresh rules', () => {
  const now = Date.now();
  const adj = recomputeActiveAdjustmentsFromRules([
    makeLessonRule({
      ruleId: 'r1',
      adjustments: {
        lightweightHandicapBoost: 99, // over max, must clamp
        classDropReboundBoost: -4,   // negative, must clamp to 0
        equipmentChangeBoost: 2.5,
        hiddenCloseEffortBoost: 1.5,
        closerPaceCollapseBoost: 0,
        sparseHistoryFloorBoost: 3.0,
      },
      createdAtMs: now,
    }),
  ]);

  assert.ok(adj.lightweightHandicapBoost > 0 && adj.lightweightHandicapBoost <= 5);
  assert.equal(adj.classDropReboundBoost, 0);
  assert.ok(adj.equipmentChangeBoost > 0 && adj.equipmentChangeBoost <= 5);

  const localMem: AiLearningMemoryState = {
    version: 1,
    updatedAtMs: now - 10000,
    totalRacesAnalyzed: 1,
    activeAdjustments: adj,
    rules: [
      makeLessonRule({
        ruleId: 'r_local',
        raceKey: '20261209_istanbul_R2',
        raceDate: '20261209',
        city: 'İstanbul',
        raceNumber: 2,
        raceType: 'Şartlı 4',
        winnerName: 'LOCAL_WINNER',
        winnerStartNumber: '3',
        predictedRank: 7,
        patternTag: 'CLASS_DROP_REBOUND',
        ruleTitle: 'Sınıf düşüşü',
        futureGuidance: 'Test local',
        adjustments: {
          lightweightHandicapBoost: 0,
          classDropReboundBoost: 3.2,
          equipmentChangeBoost: 0,
          hiddenCloseEffortBoost: 1.1,
          closerPaceCollapseBoost: 0,
          sparseHistoryFloorBoost: 0,
        },
        confidence: 0.85,
        createdAtMs: now - 10000,
      }),
    ],
    autopsies: {},
  };

  const serverMem: AiLearningMemoryState = {
    version: 1,
    updatedAtMs: now,
    totalRacesAnalyzed: 1,
    activeAdjustments: adj,
    rules: [
      makeLessonRule({
        ruleId: 'r_server',
        adjustments: {
          lightweightHandicapBoost: 4.5,
          classDropReboundBoost: 0,
          equipmentChangeBoost: 2.0,
          hiddenCloseEffortBoost: 0,
          closerPaceCollapseBoost: 0,
          sparseHistoryFloorBoost: 2.5,
        },
        confidence: 0.92,
        createdAtMs: now,
      }),
    ],
    autopsies: {},
  };

  const merged = mergeAiLearningMemory(serverMem, localMem);
  assert.equal(merged.rules.length, 2);
  assert.equal(merged.rules[0].raceKey, '20261210_izmir_R4');
  assert.ok(merged.activeAdjustments.lightweightHandicapBoost > 0);
  assert.ok(merged.activeAdjustments.classDropReboundBoost > 0);
});

test('AI Learning Test 5: 60+ day unproven layoff (Son İzci) gets penalized & flagged while proven Dinçlik winner stays resilient, keeping Model A AGF-invariant', () => {
  const unprovenLayoffPast: PastRace[] = [
    makePast({
      date: '08.09.2026',
      dateTimestamp: Date.UTC(2026, 8, 8),
      position: 2,
      secondsBehindWinner: 0.4,
      speedPer100m: 6.95,
    }),
    makePast({
      date: '20.06.2026', // 80d gap before 08.09.2026 -> finished 6th (failed comeback)
      dateTimestamp: Date.UTC(2026, 5, 20),
      position: 6,
      secondsBehindWinner: 2.8,
    }),
    makePast({
      date: '15.05.2026',
      dateTimestamp: Date.UTC(2026, 4, 15),
      position: 1,
      secondsBehindWinner: 0,
    }),
  ];

  const dinclikProvenPast: PastRace[] = [
    makePast({
      date: '08.09.2026', // 80d after 20.06.2026 -> WON off 80d layoff!
      dateTimestamp: Date.UTC(2026, 8, 8),
      position: 1,
      secondsBehindWinner: 0,
      speedPer100m: 6.95,
    }),
    makePast({
      date: '20.06.2026',
      dateTimestamp: Date.UTC(2026, 5, 20),
      position: 4,
      secondsBehindWinner: 1.5,
    }),
    makePast({
      date: '15.05.2026',
      dateTimestamp: Date.UTC(2026, 4, 15),
      position: 3,
      secondsBehindWinner: 0.9,
    }),
  ];

  const sonIzci = makeRunner(6, {
    name: 'SON İZCİ',
    daysSinceLastRace: 93,
    agfPercentage: 29,
    agf2Percentage: 29,
    agfRank: 1,
    ganyan: 2.1,
    pastRaces: unprovenLayoffPast,
  });

  const dinclikWinner = makeRunner(2, {
    name: 'DİNÇLİK UZMANI',
    daysSinceLastRace: 93,
    agfPercentage: 12,
    agf2Percentage: 12,
    agfRank: 3,
    ganyan: 6.5,
    pastRaces: dinclikProvenPast,
  });

  const activeRival = makeRunner(1, {
    name: 'HAZIR RAKİP',
    daysSinceLastRace: 14,
    agfPercentage: 18,
    agf2Percentage: 18,
    agfRank: 2,
    ganyan: 4.0,
    pastRaces: [
      makePast({
        date: '26.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 26),
        position: 2,
        secondsBehindWinner: 0.3,
        speedPer100m: 6.95,
      }),
      makePast({
        date: '10.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 10),
        position: 1,
        secondsBehindWinner: 0,
        speedPer100m: 6.98,
      }),
    ],
  });

  const raceA = makeHandicapRace([activeRival, dinclikWinner, sonIzci], { raceDate: '2026-12-10' });
  const scoredA = scoreRaceHorses(raceA, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  const scoredUnproven = scoredA.horses.find((h) => h.startNumber === '6')!;
  const scoredDinclik = scoredA.horses.find((h) => h.startNumber === '2')!;
  const scoredActive = scoredA.horses.find((h) => h.startNumber === '1')!;

  assert.equal(scoredUnproven.scoreBreakdown?.longLayoffSeverity, 'risk');
  assert.ok(
    scoredUnproven.scoreBreakdown?.longLayoffWarning &&
      /dinçlik/i.test(scoredUnproven.scoreBreakdown.longLayoffWarning),
    `Unproven 93g runner must expose Dinçlik risk warning upfront, got: ${scoredUnproven.scoreBreakdown?.longLayoffWarning}`
  );
  assert.equal(scoredDinclik.scoreBreakdown?.longLayoffSeverity, 'dinclik');
  assert.ok(
    (scoredUnproven.scoreBreakdown?.fundamentalWinProbPct ?? 100) <
      (scoredActive.scoreBreakdown?.fundamentalWinProbPct ?? 0),
    `Expected unproven 93g layoff runner (${scoredUnproven.scoreBreakdown?.fundamentalWinProbPct}%) below active rival (${scoredActive.scoreBreakdown?.fundamentalWinProbPct}%)`
  );
  assert.ok(
    (scoredUnproven.scoreBreakdown?.fundamentalWinProbPct ?? 100) <
      (scoredDinclik.scoreBreakdown?.fundamentalWinProbPct ?? 0),
    `Expected unproven 93g layoff runner (${scoredUnproven.scoreBreakdown?.fundamentalWinProbPct}%) below proven Dinçlik runner (${scoredDinclik.scoreBreakdown?.fundamentalWinProbPct}%)`
  );

  // Model A invariance check under reversed AGF/Ganyan
  const raceB = makeHandicapRace(
    raceA.horses.map((h) => ({
      ...h,
      agfPercentage: h.startNumber === '6' ? 3 : 45,
      agf2Percentage: h.startNumber === '6' ? 3 : 45,
      agfRank: h.startNumber === '6' ? 3 : 1,
      ganyan: h.startNumber === '6' ? 28.0 : 1.5,
    })),
    { raceDate: '2026-12-10' }
  );
  const scoredB = scoreRaceHorses(raceB, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  for (let i = 0; i < scoredA.horses.length; i++) {
    assert.equal(
      scoredB.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      scoredA.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      `Model A must stay invariant for horse #${scoredA.horses[i].startNumber}`
    );
  }
});

test('AI Learning Test 6: Gizli Form ignores 8+ month old close runs while detecting recent <=120d close runs', () => {
  const oldRunHorse = makeRunner(6, {
    name: 'ESKİ_KOŞU',
    daysSinceLastRace: 273,
    pastRaces: [
      makePast({
        date: '12.03.2026', // ~273 days before 2026-12-10
        dateTimestamp: Date.UTC(2026, 2, 12),
        position: 5,
        secondsBehindWinner: 0.45,
      }),
    ],
  });

  const recentRunHorse = makeRunner(7, {
    name: 'YENİ_KOŞU',
    daysSinceLastRace: 21,
    pastRaces: [
      makePast({
        date: '19.11.2026', // ~21 days before 2026-12-10
        dateTimestamp: Date.UTC(2026, 10, 19),
        position: 5,
        secondsBehindWinner: 0.45,
      }),
    ],
  });

  const race = makeHandicapRace([oldRunHorse, recentRunHorse], { raceDate: '2026-12-10' });
  const oldDeep = analyzeHorsePastRaces({ horse: oldRunHorse, race, hippodromeCity: 'İzmir' });
  const recentDeep = analyzeHorsePastRaces({ horse: recentRunHorse, race, hippodromeCity: 'İzmir' });

  assert.equal(oldDeep.hiddenFormCount, 0, '8+ month old close run must NOT be tagged as Gizli Form');
  assert.equal(oldDeep.dinclikProven, false);
  assert.ok(
    oldDeep.secretBullets[0]?.title.includes('Uzun Ara Riski'),
    `Expected top secret bullet to highlight long layoff risk, got ${oldDeep.secretBullets[0]?.title}`
  );
  assert.equal(recentDeep.hiddenFormCount, 1, 'Recent (<=120d) close run must be tagged as Gizli Form');
});

test('AI Learning Test 7: bestTime peer comparison, sprint gate draw, course mastery, and equipment synergy strengthen Model A while keeping AGF invariance', () => {
  // Fast pre-enrichment horse with inside sprint draw & same-track bestTime vs peers
  const strongPre = makeRunner(2, {
    name: 'HIZLI_IC_KULVAR',
    startGate: 2,
    bestTime: '1.35.90',
    bestTimeDiffHippodrome: false,
    agfPercentage: 5,
    agf2Percentage: 5,
    agfRank: 9,
    ganyan: 18.0,
    pastRaces: [],
    gallops: [],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 10,
        firsts: 4,
        seconds: 2,
        thirds: 2,
        fourths: 1,
        fifths: 0,
        earnings: '450.000',
        winRate: 40,
        placeRate: 80,
      },
    ],
  });

  // Same bestTime string, but from a different hippodrome & wide gate 11
  const diffTrackWide = makeRunner(11, {
    name: 'DIS_KULVAR_FARKLI_PIST',
    startGate: 11,
    bestTime: '1.35.90',
    bestTimeDiffHippodrome: true,
    agfPercentage: 22,
    agf2Percentage: 22,
    agfRank: 1,
    ganyan: 2.8,
    pastRaces: [],
    gallops: [],
    surfaceStats: [
      {
        category: 'Kum',
        starts: 10,
        firsts: 0,
        seconds: 1,
        thirds: 1,
        fourths: 2,
        fifths: 1,
        earnings: '45.000',
        winRate: 0,
        placeRate: 20,
      },
    ],
  });

  const fillerPeers = Array.from({ length: 9 }, (_, i) => {
    const no = i + 3;
    return makeRunner(no, {
      id: `peer_${no}`,
      startNumber: String(no === 11 ? 12 : no),
      startGate: no === 11 ? 12 : no,
      bestTime: '1.38.40',
      bestTimeDiffHippodrome: false,
      pastRaces: [],
      gallops: [],
      surfaceStats: [],
    });
  });

  const sprintRaceA = makeHandicapRace([strongPre, diffTrackWide, ...fillerPeers], {
    distance: '1300m',
    distanceMeters: 1300,
    raceDate: '2026-12-10',
  });

  const scoredA = scoreRaceHorses(sprintRaceA, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  const sStrong = scoredA.horses.find((h) => h.name === 'HIZLI_IC_KULVAR')!;
  const sWide = scoredA.horses.find((h) => h.name === 'DIS_KULVAR_FARKLI_PIST')!;

  assert.ok(
    (sStrong.scoreBreakdown?.fundamentalWinProbPct ?? 0) >
      (sWide.scoreBreakdown?.fundamentalWinProbPct ?? 100),
    `Expected same-track inside-draw fast horse (${sStrong.scoreBreakdown?.fundamentalWinProbPct}%) to beat diff-hippo wide-draw peer (${sWide.scoreBreakdown?.fundamentalWinProbPct}%)`
  );

  // Flip AGF & Ganyan dramatically — Model A fundamentalWinProbPct must remain strictly identical
  const sprintRaceB = makeHandicapRace(
    sprintRaceA.horses.map((h) => ({
      ...h,
      agfPercentage: h.name === 'HIZLI_IC_KULVAR' ? 45 : 3,
      agf2Percentage: h.name === 'HIZLI_IC_KULVAR' ? 45 : 3,
      agfRank: h.name === 'HIZLI_IC_KULVAR' ? 1 : 10,
      ganyan: h.name === 'HIZLI_IC_KULVAR' ? 1.5 : 32.0,
    })),
    { distance: '1300m', distanceMeters: 1300, raceDate: '2026-12-10' }
  );

  const scoredB = scoreRaceHorses(sprintRaceB, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  for (let i = 0; i < scoredA.horses.length; i++) {
    assert.equal(
      scoredB.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      scoredA.horses[i].scoreBreakdown?.fundamentalWinProbPct,
      `Model A fundamentalWinProbPct must stay bitwise invariant to AGF/Ganyan for ${scoredA.horses[i].name}`
    );
  }
});

test('AI Learning Test 8: Course mastery and fresh equipment addition after a close finish boost Model A win probability', () => {
  const baseline = makeRunner(1, {
    name: 'SABIT_TAKILI',
    equipment: 'KG',
    pastRaces: [
      makePast({
        city: 'Ankara',
        position: 4,
        secondsBehindWinner: 0.7,
        equipment: 'KG',
        date: '25.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 25),
      }),
      makePast({
        city: 'Ankara',
        position: 4,
        secondsBehindWinner: 0.9,
        equipment: 'KG',
        date: '05.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 5),
      }),
    ],
  });

  const specialistWithEquip = makeRunner(2, {
    name: 'PIST_UZMANI_TAKI',
    equipment: 'KG DB',
    pastRaces: [
      makePast({
        city: 'İzmir',
        position: 2,
        secondsBehindWinner: 0.35,
        equipment: 'KG', // added DB after a close 2nd!
        date: '25.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 25),
      }),
      makePast({
        city: 'İzmir',
        position: 1,
        secondsBehindWinner: 0,
        equipment: 'KG',
        date: '05.11.2026',
        dateTimestamp: Date.UTC(2026, 10, 5),
      }),
    ],
  });

  const race = makeHandicapRace([baseline, specialistWithEquip], { raceDate: '2026-12-10' });
  const scored = scoreRaceHorses(race, 'İzmir', DEFAULT_ALGORITHM_SETTINGS, {
    monteCarloIterations: 0,
    referenceDateYmd: '20261210',
  });

  const sBase = scored.horses.find((h) => h.name === 'SABIT_TAKILI')!;
  const sSpec = scored.horses.find((h) => h.name === 'PIST_UZMANI_TAKI')!;

  assert.ok(
    (sSpec.scoreBreakdown?.fundamentalWinProbPct ?? 0) >
      (sBase.scoreBreakdown?.fundamentalWinProbPct ?? 100),
    `Expected İzmir course specialist with close effort + added equipment (${sSpec.scoreBreakdown?.fundamentalWinProbPct}%) to outrank baseline (${sBase.scoreBreakdown?.fundamentalWinProbPct}%)`
  );
});

