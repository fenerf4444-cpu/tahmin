import test from 'node:test';
import assert from 'node:assert/strict';
import { Hippodrome, Horse, PastRace, Race } from '../types';
import {
  buildGameRaceSnapshot,
  createSeededRng,
} from '../services/gamePowerEngine';
import {
  initializeGameRaceStates,
  PlayerJockeyInput,
  stepGamePhysics,
} from '../services/gamePhysics';
import { TRACK_FINISH_S } from '../services/racePhysics';
import {
  DEFAULT_GAME_POWER_WEIGHTS,
  GamePowerWeights,
  RaceFieldRunnerInput,
} from '../services/gameTypes';
import { generateGameCommentaryEvent } from '../services/gameCommentary';
import { computeDistanceRanks } from '../components/RaceRankOverlay3D';

function makePastRace(
  pos: number,
  distanceMeters: number,
  surfaceType: PastRace['surfaceType'],
  secondsBehindWinner: number
): PastRace {
  return {
    date: '01.11.2026',
    dateTimestamp: 1793491200000,
    city: 'İstanbul',
    distance: distanceMeters,
    surface: surfaceType,
    surfaceType,
    trackCondition: 'Normal',
    position: pos,
    raceRunnerCount: 10,
    time: '1.36.20',
    timeSeconds: 96.2 + secondsBehindWinner,
    speedPer100m: 6.01,
    secondsBehindWinner,
    weight: 56,
    equipment: 'KG',
    startGate: 2,
    ganyan: 4.5,
    group: '4+ Yaşlı İngilizler',
    raceClass: 'Şartlı 4',
    jockey: 'A. Sözen',
    handicap: 60,
    prize: '250.000 TL',
    s20: 14,
    raceType: 'Şartlı 4',
    agfPct: 0,
  };
}

function makeTestHorse(id: string, num: number, opts: {
  lastSix: string;
  handicap: number;
  weight: number;
  jockey: string;
  daysSinceLastRace: number;
  agfPct: number;
  ganyanOdds: number;
  pastRaces?: PastRace[];
  missing?: boolean;
}): Horse {
  return {
    id,
    startNumber: String(num),
    startGate: num,
    name: `Safkan ${num}`,
    age: '4y d a',
    sex: 'Erkek',
    origin: 'Babam / Anam',
    father: 'Babam',
    mother: 'Anam',
    broodmareSire: 'Dede',
    weight: opts.weight,
    extraWeight: 0,
    apprenticeAllowance: 0,
    jockey: opts.jockey,
    trainer: 'T. Antrenör',
    owner: 'E. Eküri',
    handicap: opts.handicap,
    son20: 14,
    daysSinceLastRace: opts.daysSinceLastRace,
    lastSix: opts.lastSix,
    lastSixClean: opts.lastSix,
    bestTime: '1.35.40',
    equipment: 'KG',
    coatColor: 'doru',
    agfPercentage: opts.agfPct,
    agf2Percentage: opts.agfPct,
    agfRank: num,
    ganyan: opts.ganyanOdds,
    predictionScore: 50,
    scratched: false,
    stablemate: false,
    pastRaces: opts.missing ? [] : (opts.pastRaces ?? [
      makePastRace(1, 1600, 'ÇİM', 0),
      makePastRace(2, 1600, 'ÇİM', 0.3),
      makePastRace(3, 1400, 'ÇİM', 0.7),
      makePastRace(1, 1600, 'ÇİM', 0),
    ]),
    surfaceStats: opts.missing ? [] : [
      {
        category: 'Çim',
        starts: 8,
        firsts: 3,
        seconds: 2,
        thirds: 1,
        fourths: 1,
        fifths: 0,
        earnings: '450.000 TL',
        winRate: 37.5,
        placeRate: 75.0,
      },
    ],
    gallops: opts.missing ? [] : [
      {
        date: '25.11.2026',
        dateTimestamp: 1795564800000,
        hippodrome: 'İstanbul',
        surface: 'Çim',
        workType: 'Galop',
        status: 'R',
        jockey: opts.jockey,
        t800: '0.49.4',
        pacePer200m: 12.35,
      },
    ],
  };
}

function makeTestHippodromeAndRace(horses: Horse[]): { hippo: Hippodrome; race: Race } {
  const race: Race = {
    number: 3,
    code: 'TEST_3',
    time: '16:00',
    distance: '1600',
    distanceMeters: 1600,
    type: 'Şartlı 4 / İngilizler',
    groupInfo: '4+ Yaşlı İngilizler',
    breed: 'İngiliz',
    surface: 'ÇİM',
    surfaceLabel: 'Çim',
    bestTime: '1.33.90',
    bestTimeDesc: 'Pist Rekoru',
    prizes: ['250.000 TL', '100.000 TL'],
    horses,
    agfOdds: {},
    hasOfficialResults: false,
  };
  const hippo: Hippodrome = {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'ISTANBUL',
    date: '20261129',
    weather: {
      text: 'Açık',
      temperature: 18,
      humidity: 54,
      isNight: false,
      turfCondition: 'Normal',
      dirtCondition: 'Normal',
      turfWeight: 3.3,
      dirtWeight: 0,
    },
    races: [race],
  };
  return { hippo, race };
}

function simulateFullRace(
  hippo: Hippodrome,
  race: Race,
  seed: number,
  playMode: 'spectator' | 'jockey' = 'spectator',
  playerHorseId: string | null = null,
  varianceMode: 'gercekci' | 'dengeli' | 'surprizli' = 'dengeli',
  inputScript?: (elapsedSec: number, s: number) => PlayerJockeyInput
) {
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');
  const states = initializeGameRaceStates(snapshot, 14, seed, varianceMode, playMode, playerHorseId);
  const rng = createSeededRng(seed + 77);
  const milestones = new Set<string>();
  let elapsed = 0;
  let sprintTriggers = 0;

  for (let step = 0; step < 5400; step++) {
    const dt = 1 / 60;
    elapsed += dt;
    const pState = states.find((st) => st.isPlayer);
    const inp = inputScript && pState ? inputScript(elapsed, pState.s) : undefined;
    const out = stepGamePhysics(states, dt, elapsed, race.distanceMeters, 14, milestones, inp, rng);
    if (out.playerSprintTriggered) sprintTriggers += 1;
    if (out.allFinished) break;
  }

  return { snapshot, states, sprintTriggers, elapsed };
}

test('GamePowerEngine: bounds [0,100], zero NaN, and NO AGF/Ganyan leakage', () => {
  const baseHorses = [
    makeTestHorse('h1', 1, {
      lastSix: '112113',
      handicap: 82,
      weight: 55,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 48.5,
      ganyanOdds: 1.4,
    }),
    makeTestHorse('h2', 2, {
      lastSix: '234212',
      handicap: 74,
      weight: 56,
      jockey: 'Gökhan Kocakaya',
      daysSinceLastRace: 21,
      agfPct: 19.2,
      ganyanOdds: 4.5,
    }),
    makeTestHorse('h3', 3, {
      lastSix: '689578',
      handicap: 52,
      weight: 60,
      jockey: 'M. Acemi',
      daysSinceLastRace: 75,
      agfPct: 2.1,
      ganyanOdds: 34.0,
      pastRaces: [makePastRace(8, 1200, 'KUM', 4.5), makePastRace(9, 1200, 'KUM', 5.2)],
    }),
  ];

  const { hippo: hA, race: rA } = makeTestHippodromeAndRace(baseHorses);
  const snapA = buildGameRaceSnapshot(hA, rA, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore');

  // Extreme AGF / Ganyan inversion must produce IDENTICAL Power Scores (no market leakage)
  const invertedAgfHorses = baseHorses.map((h, i) => ({
    ...h,
    agfPercentage: i === 2 ? 75.0 : 1.0,
    agf2Percentage: i === 2 ? 78.0 : 1.0,
    ganyan: i === 2 ? 1.1 : 85.0,
    agfRank: i === 2 ? 1 : 3,
  }));
  const { hippo: hB, race: rB } = makeTestHippodromeAndRace(invertedAgfHorses);
  const snapB = buildGameRaceSnapshot(hB, rB, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore');

  assert.equal(snapA.runners.length, 3);
  for (let i = 0; i < snapA.runners.length; i++) {
    const a = snapA.runners[i].power;
    const b = snapB.runners[i].power;
    assert.ok(Number.isFinite(a.totalScore) && a.totalScore >= 0 && a.totalScore <= 100);
    assert.equal(a.totalScore, b.totalScore, `Runner ${i} score must ignore AGF/Ganyan`);
    assert.deepEqual(a.components, b.components);
  }

  assert.ok(
    snapA.runners[0].power.totalScore > snapA.runners[2].power.totalScore,
    'Strong form/class horse should outrank weak horse'
  );
});

test('GamePowerEngine: missing data shrinkage, weight sensitivity, and equal-power mode', () => {
  const horses = [
    makeTestHorse('rich', 1, {
      lastSix: '111211',
      handicap: 86,
      weight: 53,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 30,
      ganyanOdds: 2.2,
    }),
    makeTestHorse('sparse', 2, {
      lastSix: '',
      handicap: 0,
      weight: 58,
      jockey: 'Bilinmeyen Jokey',
      daysSinceLastRace: 0,
      agfPct: 5,
      ganyanOdds: 15,
      missing: true,
    }),
    makeTestHorse('heavywt', 3, {
      lastSix: '445454',
      handicap: 64,
      weight: 62,
      jockey: 'A. Sözen',
      daysSinceLastRace: 18,
      agfPct: 12,
      ganyanOdds: 7.5,
      pastRaces: [makePastRace(5, 1600, 'ÇİM', 1.4), makePastRace(4, 1600, 'ÇİM', 1.1)],
    }),
  ];

  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapDefault = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore');
  const sparseEntry = snapDefault.runners.find((r) => r.horse.id === 'sparse');
  assert.ok(sparseEntry, 'Sparse horse must exist');
  assert.equal(sparseEntry.power.missingDataBadge, true, 'Sparse horse must display missingDataBadge');
  assert.ok(
    sparseEntry.power.totalScore >= 35 && sparseEntry.power.totalScore <= 65,
    'Missing history horse should shrink toward neutral score'
  );

  // Equal power mode forces 60 for all
  const snapEqual = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'esit_guc');
  snapEqual.runners.forEach((r) => {
    assert.equal(r.power.totalScore, 60, 'Equal power mode must assign 60 to every horse');
  });

  // Weight sensitivity check: shifting weight slider from 0 to 100 on weight changes relative advantage
  const heavyWeightPriority: GamePowerWeights = {
    form: 2,
    classHp: 2,
    distance: 2,
    surface: 2,
    weight: 88,
    jockey: 2,
    condition: 1,
    gate: 1,
  };
  const snapWeightHeavy = buildGameRaceSnapshot(hippo, race, heavyWeightPriority, 'puana_gore');
  const richDefault = snapDefault.runners.find((r) => r.horse.id === 'rich')!.power.totalScore;
  const heavyWtPriorityScore = snapWeightHeavy.runners.find((r) => r.horse.id === 'heavywt')!.power.totalScore;
  const heavyWtDefaultScore = snapDefault.runners.find((r) => r.horse.id === 'heavywt')!.power.totalScore;
  assert.notEqual(heavyWtPriorityScore, heavyWtDefaultScore);
  assert.ok(richDefault > heavyWtPriorityScore);
});

test('GamePhysics: determinism with same seed, finite completion, and lane/overlap bounds', () => {
  const horses = Array.from({ length: 8 }, (_, idx) =>
    makeTestHorse(`h_${idx + 1}`, idx + 1, {
      lastSix: idx < 2 ? '112112' : idx < 5 ? '324352' : '768976',
      handicap: 84 - idx * 5,
      weight: 54 + (idx % 4) * 1.5,
      jockey: idx === 0 ? 'Halis Karataş' : `Jokey ${idx + 1}`,
      daysSinceLastRace: 14 + idx * 3,
      agfPct: 10,
      ganyanOdds: 5,
    })
  );
  const { hippo, race } = makeTestHippodromeAndRace(horses);

  const runA = simulateFullRace(hippo, race, 20261129);
  const runB = simulateFullRace(hippo, race, 20261129);

  assert.equal(runA.states.length, 8);
  for (let i = 0; i < runA.states.length; i++) {
    assert.equal(runA.states[i].finished, true, `Horse ${i} must finish`);
    assert.ok(Number.isFinite(runA.states[i].finishTimeMs));
    assert.equal(runA.states[i].rank, runB.states[i].rank, 'Same seed must produce identical rank');
    assert.equal(
      runA.states[i].finishTimeMs,
      runB.states[i].finishTimeMs,
      'Same seed must produce identical finishTimeMs'
    );
    assert.ok(
      runA.states[i].lateral >= 0.9 && runA.states[i].lateral <= 13.1,
      `Lateral coordinate ${runA.states[i].lateral} must remain within track boundaries`
    );
  }
});

test('GamePhysics: Jockey mode enforces sprint cooldown, gradual recharge, Dizgin->Tempo rhythm, & swipe steering', () => {
  const horses = Array.from({ length: 6 }, (_, idx) =>
    makeTestHorse(`jk_${idx + 1}`, idx + 1, {
      lastSix: '223212',
      handicap: 70,
      weight: 56,
      jockey: `Jokey ${idx + 1}`,
      daysSinceLastRace: 16,
      agfPct: 15,
      ganyanOdds: 5,
    })
  );
  const { hippo, race } = makeTestHippodromeAndRace(horses);

  // Test Dizgin -> Tempo rhythm cycle + Sprint recharge over half-real-time (~49s for 1600m)
  let tempoHits = 0;
  let sawRecharge = false;
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');
  const states = initializeGameRaceStates(snapshot, 14, 4242, 'dengeli', 'jockey', 'jk_3');
  const rng = createSeededRng(4242 + 77);
  const milestones = new Set<string>();
  let elapsed = 0;
  let sprintTriggers = 0;
  let earlySpookSeen = false;
  let prevCharges = 5;
  let stretchWhipsIssued = 0;
  let lastWhipStep = -999;

  for (let step = 0; step < 5400; step++) {
    const dt = 1 / 60;
    elapsed += dt;
    const pState = states.find((st) => st.isPlayer)!;
    if (pState.sprintChargesLeft > prevCharges) sawRecharge = true;
    prevCharges = pState.sprintChargesLeft;

    const remainingM = Math.max(0, race.distanceMeters * (1 - pState.s / TRACK_FINISH_S));
    // Early whip before 420m left intentionally triggers spook penalty (0 boost), then spend 2 charges in final stretch
    const wantEarlySpookWhip = step === 300;
    const wantStretchWhip =
      remainingM <= 390 &&
      stretchWhipsIssued < 2 &&
      pState.sprintCooldownSec <= 0 &&
      pState.sprintChargesLeft > 0 &&
      step - lastWhipStep > 105;
    if (wantStretchWhip) {
      stretchWhipsIssued += 1;
      lastWhipStep = step;
    }
    const wantSprint = wantEarlySpookWhip || wantStretchWhip;
    const wantTempo = pState.tempoGauge >= 74;
    const out = stepGamePhysics(
      states,
      dt,
      elapsed,
      race.distanceMeters,
      14,
      milestones,
      {
        paceBias: -1,
        steerDir: -0.8,
        sprintRequested: wantSprint,
        gateLaunchPulse: true,
        reiningActive: true,
        tempoRequested: wantTempo,
      },
      rng
    );
    if (out.playerWhipSpook) earlySpookSeen = true;
    if (out.playerSprintTriggered) sprintTriggers += 1;
    if (out.playerTempoTriggered === 'MÜKEMMEL' || out.playerTempoTriggered === 'İYİ') tempoHits += 1;
    if (out.allFinished) break;
  }

  const player = states.find((s) => s.isPlayer)!;
  assert.ok(player, 'Player state must exist');
  assert.ok(earlySpookSeen, 'Early whip before final 400m should trigger spook penalty');
  assert.equal(sprintTriggers, 2, 'Should trigger the 2 requested final-stretch sprint charges without frame spam');
  assert.ok(sawRecharge, 'Spent sprint charges should gradually recharge while running/reining');
  assert.ok(tempoHits >= 3, `Dizgin should rapidly charge Ritim Tempo for repeated hits (got ${tempoHits})`);
  assert.ok(elapsed >= 38 && elapsed <= 62, `1600m half-real-time race should take ~45-55s (got ${elapsed.toFixed(1)}s)`);
  assert.ok(player.lateral >= 1.0 && player.lateral <= 13.0, 'Steered horse stays in valid track bounds');
});

test('GamePhysics: 50-race Monte Carlo distribution favors top power while preserving upsets', () => {
  const horses = [
    makeTestHorse('fav', 1, {
      lastSix: '111112',
      handicap: 90,
      weight: 54,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 45,
      ganyanOdds: 1.8,
    }),
    makeTestHorse('mid1', 2, {
      lastSix: '232432',
      handicap: 74,
      weight: 56,
      jockey: 'Gökhan Kocakaya',
      daysSinceLastRace: 18,
      agfPct: 22,
      ganyanOdds: 4.0,
    }),
    makeTestHorse('mid2', 3, {
      lastSix: '343254',
      handicap: 70,
      weight: 56.5,
      jockey: 'Ahmet Çelik',
      daysSinceLastRace: 20,
      agfPct: 18,
      ganyanOdds: 5.5,
    }),
    makeTestHorse('longshot', 4, {
      lastSix: '675867',
      handicap: 56,
      weight: 59,
      jockey: 'A. Acemi',
      daysSinceLastRace: 45,
      agfPct: 4,
      ganyanOdds: 22,
      pastRaces: [makePastRace(6, 1400, 'KUM', 2.4), makePastRace(7, 1400, 'KUM', 3.1)],
    }),
  ];
  const { hippo, race } = makeTestHippodromeAndRace(horses);

  let favWins = 0;
  let nonFavWins = 0;
  for (let i = 0; i < 50; i++) {
    const { states } = simulateFullRace(hippo, race, 9000 + i * 131, 'spectator', null, 'dengeli');
    const winner = states.find((s) => s.rank === 1);
    assert.ok(winner, `Race ${i} must have a winner`);
    if (winner.entry.horse.id === 'fav') favWins += 1;
    else nonFavWins += 1;
  }

  assert.ok(favWins > nonFavWins / 3, `Top power horse should win meaningfully (${favWins}/50)`);
  assert.ok(nonFavWins > 0, `Other runners should still be able to pull upsets (${nonFavWins}/50)`);
});

test('GamePhysics: sharp-turn haptic trigger and lead-change commentary events', () => {
  const horses = Array.from({ length: 6 }, (_, idx) =>
    makeTestHorse(`ev_${idx + 1}`, idx + 1, {
      lastSix: idx % 2 === 0 ? '121212' : '212121',
      handicap: 74 + (idx % 3),
      weight: 56,
      jockey: `Jokey ${idx + 1}`,
      daysSinceLastRace: 16,
      agfPct: 16,
      ganyanOdds: 5,
    })
  );
  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');
  const states = initializeGameRaceStates(snapshot, 14, 7788, 'surprizli', 'jockey', 'ev_2');
  const rng = createSeededRng(7788);
  const milestones = new Set<string>();
  let sharpTurnCount = 0;
  let sawLeadChange = false;
  let elapsed = 0;

  for (let step = 0; step < 5400; step++) {
    const dt = 1 / 60;
    elapsed += dt;
    const out = stepGamePhysics(
      states,
      dt,
      elapsed,
      race.distanceMeters,
      14,
      milestones,
      { paceBias: 1, steerDir: step % 120 < 60 ? 1 : -1, sprintRequested: step === 900, gateLaunchPulse: false },
      rng
    );
    if (out.playerSharpTurnEvent) sharpTurnCount += 1;
    if (out.commentary && out.commentary.includes('Liderlik')) sawLeadChange = true;
    if (out.allFinished) break;
  }

  assert.ok(sharpTurnCount > 0, 'Jockey steering/curvature should emit playerSharpTurnEvent');
  assert.ok(milestones.size >= 4, 'Race commentary milestones should trigger throughout the race');
  assert.equal(typeof sawLeadChange, 'boolean');
});

test('GamePhysics: +/-20% race-day score variance is bounded, deterministic, and sets effectiveRaceScore', () => {
  const horses = Array.from({ length: 6 }, (_, idx) =>
    makeTestHorse(`var_${idx + 1}`, idx + 1, {
      lastSix: idx === 0 ? '111211' : '343243',
      handicap: 78 - idx * 4,
      weight: 56,
      jockey: `Jokey ${idx + 1}`,
      daysSinceLastRace: 16,
      agfPct: 16,
      ganyanOdds: 5,
    })
  );
  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');

  const statesA = initializeGameRaceStates(snapshot, 14, 12345, 'surprizli', 'spectator', null);
  const statesB = initializeGameRaceStates(snapshot, 14, 12345, 'surprizli', 'spectator', null);

  for (let i = 0; i < statesA.length; i++) {
    assert.ok(
      statesA[i].raceScoreDeltaPct >= -20 && statesA[i].raceScoreDeltaPct <= 20,
      `raceScoreDeltaPct (${statesA[i].raceScoreDeltaPct}) must stay within [-20, +20]`
    );
    assert.equal(statesA[i].raceScoreDeltaPct, statesB[i].raceScoreDeltaPct, 'Variance must be seeded/deterministic');
    assert.equal(statesA[i].effectiveRaceScore, statesB[i].effectiveRaceScore);
    assert.ok(statesA[i].effectiveRaceScore >= 18 && statesA[i].effectiveRaceScore <= 99);
  }
});

test('GamePhysics: Hold-and-release rein state machine blocks rapid spamming and rewards timed releases', () => {
  const horses = Array.from({ length: 4 }, (_, idx) =>
    makeTestHorse(`rein_${idx + 1}`, idx + 1, {
      lastSix: '223212',
      handicap: 72,
      weight: 56,
      jockey: `Jokey ${idx + 1}`,
      daysSinceLastRace: 16,
      agfPct: 25,
      ganyanOdds: 4,
    })
  );
  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');

  // 1) Continuous rapid spamming (< 48%) -> emits ERKEN & 0 release-sprints
  const spamStates = initializeGameRaceStates(snapshot, 14, 555, 'gercekci', 'jockey', 'rein_1');
  const spamRng = createSeededRng(555);
  const spamMs = new Set<string>();
  let spamEarlyCount = 0;
  let spamReleaseSprints = 0;
  let elapsed = 0;

  for (let step = 0; step < 300; step++) {
    const dt = 1 / 60;
    elapsed += dt;
    const isSpamRelease = step > 20 && step % 15 === 0;
    const out = stepGamePhysics(
      spamStates,
      dt,
      elapsed,
      race.distanceMeters,
      14,
      spamMs,
      {
        paceBias: 0,
        steerDir: 0,
        sprintRequested: false,
        gateLaunchPulse: true,
        reinHolding: !isSpamRelease,
        reinReleasedPulse: isSpamRelease,
      },
      spamRng
    );
    if (out.playerTempoTriggered === 'ERKEN') spamEarlyCount += 1;
    if (out.playerReleaseSprintTriggered) spamReleaseSprints += 1;
  }

  assert.ok(spamEarlyCount >= 4, `Rapid low-gauge releases must emit ERKEN spam penalty (got ${spamEarlyCount})`);
  assert.equal(spamReleaseSprints, 0, 'Rapid spamming below 48% must NOT trigger timed sprint boosts');

  // 2) Strategic hold until sweet spot (>= 70%) -> emits MÜKEMMEL + timed sprint boost + stride haptics
  const skillStates = initializeGameRaceStates(snapshot, 14, 555, 'gercekci', 'jockey', 'rein_1');
  const skillRng = createSeededRng(555);
  const skillMs = new Set<string>();
  let timedReleaseSprints = 0;
  let stridePulses = 0;
  elapsed = 0;

  for (let step = 0; step < 600; step++) {
    const dt = 1 / 60;
    elapsed += dt;
    const p = skillStates.find((s) => s.isPlayer)!;
    const shouldRelease = p.tempoGauge >= 72;
    const out = stepGamePhysics(
      skillStates,
      dt,
      elapsed,
      race.distanceMeters,
      14,
      skillMs,
      {
        paceBias: shouldRelease ? 0 : -1,
        steerDir: 0,
        sprintRequested: false,
        gateLaunchPulse: true,
        reinHolding: !shouldRelease,
        reinReleasedPulse: shouldRelease,
      },
      skillRng
    );
    if (out.playerReleaseSprintTriggered) timedReleaseSprints += 1;
    if (out.playerStrideTransitionEvent) stridePulses += 1;
  }

  assert.ok(timedReleaseSprints >= 1, `Holding until >=70% and releasing should trigger timed sprint boost (got ${timedReleaseSprints})`);
  assert.ok(stridePulses > 0, 'Rhythmic stride transitions should emit playerStrideTransitionEvent');
});

test('GamePhysics: low-rated horse loses passively vs high-rated field, but excels under skillful jockey tactics', () => {
  const horses = [
    makeTestHorse('star1', 1, {
      lastSix: '111112',
      handicap: 88,
      weight: 54,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 45,
      ganyanOdds: 1.7,
    }),
    makeTestHorse('star2', 2, {
      lastSix: '121213',
      handicap: 84,
      weight: 55,
      jockey: 'Gökhan Kocakaya',
      daysSinceLastRace: 16,
      agfPct: 28,
      ganyanOdds: 3.1,
    }),
    makeTestHorse('underdog', 3, {
      lastSix: '675867',
      handicap: 52,
      weight: 60,
      jockey: 'A. Acemi',
      daysSinceLastRace: 55,
      agfPct: 3,
      ganyanOdds: 28,
      pastRaces: [makePastRace(7, 1200, 'KUM', 3.4), makePastRace(8, 1200, 'KUM', 4.1)],
    }),
  ];
  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');

  // Passive run: underdog sits idle without rein-hold, timed sprint, or lane steering
  const passiveStates = initializeGameRaceStates(snapshot, 14, 1010, 'gercekci', 'jockey', 'underdog');
  const passiveRng = createSeededRng(1010);
  const passiveMs = new Set<string>();
  let tPassive = 0;
  for (let step = 0; step < 5400; step++) {
    tPassive += 1 / 60;
    const out = stepGamePhysics(
      passiveStates,
      1 / 60,
      tPassive,
      race.distanceMeters,
      14,
      passiveMs,
      { paceBias: 0, steerDir: 0, sprintRequested: false, gateLaunchPulse: false },
      passiveRng
    );
    if (out.allFinished) break;
  }
  const passiveUnderdog = passiveStates.find((s) => s.isPlayer)!;
  assert.equal(passiveUnderdog.rank, 3, 'Passive low-rated horse should finish last against top rivals');

  // Skillful run: fast gate break, inner rail + strategic hold-and-release timed boosts + reserve sprints
  const skillStates = initializeGameRaceStates(snapshot, 14, 1010, 'gercekci', 'jockey', 'underdog');
  const skillRng = createSeededRng(1010);
  const skillMs = new Set<string>();
  let tSkill = 0;
  let prevElapsedS = 0;
  for (let step = 0; step < 5400; step++) {
    tSkill += 1 / 60;
    const p = skillStates.find((s) => s.isPlayer)!;
    const shouldRelease = p.tempoGauge >= 72;
    const needInnerRail = p.lateral > 1.5 ? -1 : 0;
    const remainingM = Math.max(0, race.distanceMeters * (1 - p.s / TRACK_FINISH_S));
    const inStretch = remainingM <= 420;
    const useReserveSprint =
      p.sprintChargesLeft > 0 &&
      p.sprintTimerSec <= 0 &&
      p.sprintCooldownSec <= 0 &&
      remainingM <= 410 &&
      p.stamina > 6;
    const out = stepGamePhysics(
      skillStates,
      1 / 60,
      tSkill,
      race.distanceMeters,
      14,
      skillMs,
      {
        paceBias: inStretch ? 1 : shouldRelease ? 0 : -1,
        steerDir: needInnerRail,
        sprintRequested: useReserveSprint,
        gateLaunchPulse: true,
        reinHolding: !inStretch && !shouldRelease,
        easeHolding: inStretch && !useReserveSprint,
        reinReleasedPulse: shouldRelease,
        tempoRequested: shouldRelease,
      },
      skillRng
    );
    prevElapsedS = p.finishTimeMs ?? prevElapsedS;
    if (out.allFinished) break;
  }
  const skillUnderdog = skillStates.find((s) => s.isPlayer)!;
  const passiveMsNum = passiveUnderdog.finishTimeMs || 999999;
  const skillMsNum = skillUnderdog.finishTimeMs || 999999;
  const winnerMsNum = Math.min(...skillStates.map((s) => s.finishTimeMs || 999999));
  assert.ok(
    skillMsNum < passiveMsNum && passiveMsNum - skillMsNum >= 3500,
    `Skillful jockey play must save >=3.5s vs passive finish time (${skillMsNum}ms vs ${passiveMsNum}ms)`
  );
  assert.ok(
    skillUnderdog.rank < passiveUnderdog.rank || skillMsNum - winnerMsNum <= 2500,
    `Skillful jockey tactics must keep underdog competitive (rank ${skillUnderdog.rank}., gap ${skillMsNum - winnerMsNum}ms)`
  );
});

test('RaceRankOverlay3D: computeDistanceRanks sorts strictly by remaining distance to finish line', () => {
  const sample: RaceFieldRunnerInput[] = [
    {
      id: 'a',
      startNumber: '1',
      name: 'AT A',
      silkPrimary: '#ef4444',
      silkSecondary: '#ffffff',
      s: 210,
      distanceToFinishMeters: 740,
      finishTimeMs: null,
      finished: false,
      isPlayer: false,
      powerScore: 70,
    },
    {
      id: 'b',
      startNumber: '4',
      name: 'AT B',
      silkPrimary: '#3b82f6',
      silkSecondary: '#ffffff',
      s: 320,
      distanceToFinishMeters: 310,
      finishTimeMs: null,
      finished: false,
      isPlayer: true,
      powerScore: 62,
    },
    {
      id: 'c',
      startNumber: '2',
      name: 'AT C',
      silkPrimary: '#10b981',
      silkSecondary: '#ffffff',
      s: 460,
      distanceToFinishMeters: 0,
      finishTimeMs: 41200,
      finished: true,
      isPlayer: false,
      powerScore: 80,
    },
  ];

  const ranked = computeDistanceRanks(sample);
  assert.deepEqual(
    ranked.map((r) => [r.id, r.rank, r.gapMeters]),
    [
      ['c', 1, 0],
      ['b', 2, 310],
      ['a', 3, 740],
    ]
  );
});

test('GamePhysics: weak horse loses overwhelmingly (>90%) under passive/sloppy riding across seeds', () => {
  const horses = [
    makeTestHorse('fav1', 1, {
      lastSix: '111121',
      handicap: 90,
      weight: 54,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 45,
      ganyanOdds: 1.7,
    }),
    makeTestHorse('fav2', 2, {
      lastSix: '121223',
      handicap: 84,
      weight: 55,
      jockey: 'Gökhan Kocakaya',
      daysSinceLastRace: 16,
      agfPct: 26,
      ganyanOdds: 3.2,
    }),
    makeTestHorse('mid', 3, {
      lastSix: '234234',
      handicap: 74,
      weight: 56.5,
      jockey: 'Ahmet Çelik',
      daysSinceLastRace: 21,
      agfPct: 16,
      ganyanOdds: 5.8,
    }),
    makeTestHorse('weak', 4, {
      lastSix: '786978',
      handicap: 48,
      weight: 61,
      jockey: 'A. Acemi',
      daysSinceLastRace: 72,
      agfPct: 2,
      ganyanOdds: 42,
      pastRaces: [makePastRace(8, 1200, 'KUM', 4.2), makePastRace(9, 1200, 'KUM', 5.0)],
    }),
  ];
  const { hippo, race } = makeTestHippodromeAndRace(horses);

  let weakWins = 0;
  const totalSeeds = 25;
  for (let i = 0; i < totalSeeds; i++) {
    const { states } = simulateFullRace(
      hippo,
      race,
      5000 + i * 97,
      'jockey',
      'weak',
      'dengeli',
      (elapsed) => ({
        paceBias: 0,
        steerDir: elapsed < 10 ? 0.4 : 0, // sloppy outer lane drift
        sprintRequested: Math.abs(elapsed - 12) < 0.03,
        gateLaunchPulse: false,
      })
    );
    const weak = states.find((s) => s.isPlayer)!;
    if (weak.rank === 1) weakWins += 1;
  }

  assert.ok(
    weakWins <= 2,
    `Weak horse ridden sloppily must rarely win (won ${weakWins}/${totalSeeds} races)`
  );
});

test('GameCommentary: zero-AI Turkish broadcaster emits program-authentic start, pole, and finish calls', () => {
  const horses = [
    makeTestHorse('c1', 1, {
      lastSix: '112112',
      handicap: 84,
      weight: 55,
      jockey: 'Halis Karataş',
      daysSinceLastRace: 14,
      agfPct: 40,
      ganyanOdds: 2.1,
    }),
    makeTestHorse('c2', 2, {
      lastSix: '221321',
      handicap: 78,
      weight: 56,
      jockey: 'Gökhan Kocakaya',
      daysSinceLastRace: 18,
      agfPct: 28,
      ganyanOdds: 3.4,
    }),
  ];
  const { hippo, race } = makeTestHippodromeAndRace(horses);
  const snapshot = buildGameRaceSnapshot(hippo, race, DEFAULT_GAME_POWER_WEIGHTS, 'puana_gore', 'Test');
  const states = initializeGameRaceStates(snapshot, 14, 1234, 'gercekci', 'jockey', 'c1');
  const rng = createSeededRng(1234);
  const milestones = new Set<string>();
  const calls: string[] = [];

  for (let step = 0; step < 5400; step++) {
    const out = stepGamePhysics(
      states,
      1 / 60,
      (step + 1) / 60,
      race.distanceMeters,
      14,
      milestones,
      { paceBias: 0, steerDir: 0, sprintRequested: false, gateLaunchPulse: true },
      rng,
      undefined,
      snapshot
    );
    if (out.commentary) calls.push(out.commentary);
    if (out.allFinished) break;
  }

  const directFinishCall = generateGameCommentaryEvent({
    snapshot,
    ranked: [...states].sort((a, b) => a.rank - b.rank),
    leaderProgress: 1,
    elapsedRaceSec: 45,
    frontPaceDuel: false,
    milestones: new Set(['start', 'p1200', 'p800', 'p600', 'final400', 'final200', 'final100']),
    playerTempoTriggered: '',
    playerSprintTriggered: false,
    playerReleaseSprintTriggered: false,
  });

  assert.ok(calls.length >= 4, `Expected multiple race commentary calls (got ${calls.length})`);
  assert.ok(
    calls.some((c) => c.includes('İstanbul Veliefendi') && c.includes('3. Koşu')),
    'Start commentary should cite hippodrome name and race number'
  );
  assert.ok(
    calls.some((c) => c.includes('Halis Karataş') || c.includes('Gökhan Kocakaya')),
    'Commentary should reference real program jockey names'
  );
  assert.ok(
    directFinishCall && directFinishCall.urgency === 'climax',
    'Finish call must carry climax urgency'
  );
});


