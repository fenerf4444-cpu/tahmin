import test from 'node:test';
import assert from 'node:assert/strict';
import { Hippodrome, Horse, LockedAltiliTemplateRecord, Race } from '../types';
import {
  applyScratchOnlyReplacements,
  buildAltiliTemplateLockKey,
  buildLockedAltiliRecordFromHippodrome,
  computeAltiliWindowTiming,
  hydrateLockedTemplatesForHippodrome,
  parseRaceUtcMs,
} from '../services/templateLockService';
import { detectWinningCouponsForHippodrome } from '../services/winningCouponService';

function makeHorse(raceNum: number, idx: number, score: number, overrides: Partial<Horse> = {}): Horse {
  return {
    id: `${raceNum}0${idx}`,
    name: `AT_${raceNum}_${idx}`,
    age: '4y k e',
    sex: 'Erkek',
    origin: 'KANEKO - MARE',
    breed: 'İngiliz',
    coatColor: 'doru',
    father: 'KANEKO',
    mother: 'MARE',
    broodmareSire: 'SRI PEKAN',
    jockey: 'A.KAYA',
    trainer: 'B.USTA',
    weight: 57,
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: String(idx),
    startGate: idx,
    handicap: 60,
    lastSix: '213212',
    lastSixClean: '213212',
    son20: 15,
    daysSinceLastRace: 18,
    equipment: 'DB SK',
    ganyan: 3.5 + idx,
    agfPercentage: Math.max(4, 28 - idx * 3),
    agf2Percentage: Math.max(4, 28 - idx * 3),
    agfRank: idx,
    scratched: false,
    stablemate: false,
    predictionScore: score,
    ...overrides,
  };
}

function makeRace(raceNum: number, timeStr: string, customScores?: number[]): Race {
  const scores = customScores || [92, 85, 78, 71, 64, 58, 50, 42];
  return {
    number: raceNum,
    code: `20261207_IST_${raceNum}`,
    raceDate: '20261207',
    time: timeStr,
    distance: '1400',
    distanceMeters: 1400,
    type: 'Şartlı 4',
    groupInfo: '3+ Yaşlı İngilizler',
    breed: 'İngiliz',
    surface: 'Kum',
    surfaceLabel: 'Kum',
    bestTime: '1.25.10',
    bestTimeDesc: '1.25.10',
    prizes: ['200.000 TL'],
    horses: scores.map((s, i) => makeHorse(raceNum, i + 1, s)),
    agfOdds: {},
  };
}

function makeSixRaceHippo(dateStr = '20261207', firstTime = '15:00'): Hippodrome {
  const races = [
    makeRace(1, firstTime, [96, 82, 74, 65, 58, 50]),
    makeRace(2, '15:30', [91, 86, 77, 68, 55, 48]),
    makeRace(3, '16:00', [89, 84, 79, 70, 62, 51]),
    makeRace(4, '16:30', [95, 81, 72, 66, 54, 46]),
    makeRace(5, '17:00', [90, 87, 80, 72, 60, 49]),
    makeRace(6, '17:30', [93, 85, 76, 67, 57, 45]),
  ];
  return {
    name: 'İstanbul Veliefendi',
    city: 'İstanbul',
    key: 'istanbul',
    date: dateStr,
    races,
  };
}

test('V4 Test 1: computeAltiliWindowTiming detects 4-hour pre-Altılı lock trigger accurately in UTC+3', () => {
  const hippo = makeSixRaceHippo('20261207', '15:00');
  const firstRaceUtc = parseRaceUtcMs('20261207', '15:00');
  assert.ok(firstRaceUtc !== null);

  // 5 hours before post time -> still dynamic (not locked)
  const beforeFiveHours = computeAltiliWindowTiming(hippo, 'first', firstRaceUtc - 5 * 3600_000);
  assert.ok(beforeFiveHours);
  assert.equal(beforeFiveHours.isWithinFourHours, false);
  assert.ok((beforeFiveHours.minutesUntilLock || 0) >= 59);

  // 3h 55m before post time -> inside 4h window, triggers lock
  const withinFourHours = computeAltiliWindowTiming(
    hippo,
    'first',
    firstRaceUtc - (3 * 60 + 55) * 60_000
  );
  assert.ok(withinFourHours);
  assert.equal(withinFourHours.isWithinFourHours, true);
  assert.ok((withinFourHours.minutesUntilLock || 0) <= 0);
});

test('V4 Test 2: locked Altılı templates ignore non-picked scratches & score drift, and swap only scratched picks', () => {
  const hippo = makeSixRaceHippo('20261207', '15:00');
  const firstRaceUtc = parseRaceUtcMs('20261207', '15:00')!;
  const lockedRecord = buildLockedAltiliRecordFromHippodrome(
    hippo,
    'first',
    firstRaceUtc - 3 * 3600_000
  );
  assert.ok(lockedRecord);
  assert.equal(lockedRecord.templates.length, 3);

  const eko = lockedRecord.templates.find((t) => t.id === 'ekonomik')!;
  assert.ok(eko);
  const leg2OriginalNums = eko.legs[1].horses.map((h) => h.startNumber);
  assert.ok(!leg2OriginalNums.includes('6'), 'Horse #6 should not be initially picked in Ekonomik');

  // Case A: Non-picked horse (#6) scratches and remaining scores shift wildly -> template stays 100% frozen
  const driftedHippo: Hippodrome = {
    ...hippo,
    races: hippo.races.map((r, idx) => {
      if (idx !== 1) return r;
      return {
        ...r,
        horses: r.horses.map((h) => {
          if (h.startNumber === '6') return { ...h, scratched: true };
          if (h.startNumber === '5') return { ...h, predictionScore: 99, agfPercentage: 45 };
          return h;
        }),
      };
    }),
  };

  const noSwapRes = applyScratchOnlyReplacements(lockedRecord, driftedHippo);
  assert.equal(noSwapRes.changed, false);
  assert.deepEqual(
    noSwapRes.record.templates.find((t) => t.id === 'ekonomik')!.legs[1].horses.map((h) => h.startNumber),
    leg2OriginalNums
  );

  // Case B: An actual picked horse in Leg 2 scratches (#1), #6 is already scratched, #5 has score 99 -> replaces #1 with #5 ONLY
  const pickedNumToScratch = leg2OriginalNums[0];
  const pickedScratchHippo: Hippodrome = {
    ...driftedHippo,
    races: driftedHippo.races.map((r, idx) => {
      if (idx !== 1) return r;
      return {
        ...r,
        horses: r.horses.map((h) =>
          h.startNumber === pickedNumToScratch ? { ...h, scratched: true } : h
        ),
      };
    }),
  };

  const swapRes = applyScratchOnlyReplacements(lockedRecord, pickedScratchHippo);
  assert.equal(swapRes.changed, true);
  assert.ok(swapRes.record.scratchSwaps.length > 0);
  const updatedLeg2Nums = swapRes.record.templates
    .find((t) => t.id === 'ekonomik')!
    .legs[1].horses.map((h) => h.startNumber);
  assert.equal(updatedLeg2Nums.includes(pickedNumToScratch), false);
  assert.equal(updatedLeg2Nums.includes('5'), true);
  assert.equal(updatedLeg2Nums.length, leg2OriginalNums.length);

  // Hydrated template preserves frozen count and marks replacement
  const hydrated = hydrateLockedTemplatesForHippodrome(pickedScratchHippo, swapRes.record);
  const hydratedEko = hydrated.find((t) => t.id === 'ekonomik')!;
  assert.equal(hydratedEko.legs[1].horses.some((h) => h.horse.startNumber === '5'), true);
});

test('V4 Test 3: detectWinningCouponsForHippodrome evaluates 6/6 winners against the 4-hour locked template', () => {
  const hippo = makeSixRaceHippo('20261207', '15:00');
  const firstRaceUtc = parseRaceUtcMs('20261207', '15:00')!;
  const lockedRecord = buildLockedAltiliRecordFromHippodrome(
    hippo,
    'first',
    firstRaceUtc - 3 * 3600_000
  ) as LockedAltiliTemplateRecord;
  const lockKey = buildAltiliTemplateLockKey(hippo.date, hippo.key, 'first');

  const ekoTpl = lockedRecord.templates.find((t) => t.id === 'ekonomik')!;
  const lockedWinNums = ekoTpl.legs.map((leg) => leg.horses[0].startNumber);

  // Simulate post-lock score drift where live engine would shift away, while official winner matches locked template pick #1
  const finishedHippo: Hippodrome = {
    ...hippo,
    altiliPayouts: {
      first: { window: 'first', label: "1. 6'lı Ganyan", amountTl: 24500 },
    },
    races: hippo.races.map((r, rIdx) => {
      const winnerNum = lockedWinNums[rIdx];
      return {
        ...r,
        hasOfficialResults: true,
        horses: r.horses.map((h) => {
          const isWin = h.startNumber === winnerNum;
          return {
            ...h,
            // Shift scores drastically in live data so unfrozen template wouldn't include winnerNum
            predictionScore: h.startNumber === '6' ? 99 : 30,
            officialResult: isWin
              ? { rank: 1, ganyan: 4.2, time: '1.24.90', margin: '1 Boy' }
              : { rank: Number(h.startNumber) === 1 ? 2 : 3, ganyan: 8.5, time: '1.25.80', margin: '2 Boy' },
          };
        }),
      };
    }),
  };

  // Without locked template map, drifted live template misses winner
  const withoutLockHits = detectWinningCouponsForHippodrome(finishedHippo, 1.25, 'local', '20261204');
  assert.equal(withoutLockHits.some((c) => c.templateId === 'ekonomik'), false);

  // With locked template map, frozen template hits 6/6 and records payout!
  const withLockHits = detectWinningCouponsForHippodrome(finishedHippo, 1.25, 'local', '20261204', {
    [lockKey]: lockedRecord,
  });
  const ekoHit = withLockHits.find((c) => c.templateId === 'ekonomik');
  assert.ok(ekoHit, 'Expected 6/6 hit on frozen Ekonomik template');
  assert.equal(ekoHit.payoutTl, 24500);
});

test('V4 Test 4: applyScratchOnlyReplacements and hydration handle legacy server picks schema and missing horses arrays safely', () => {
  const hippo = makeSixRaceHippo('20261207', '15:00');
  const legacyServerShape = {
    lockKey: '20261207_istanbul_first',
    dateStr: '20261207',
    hippoKey: 'istanbul',
    hippodromeName: 'İstanbul Veliefendi',
    window: 'first',
    windowLabel: 'Altılı Ganyan',
    firstRaceTime: '15:00',
    firstRaceUtcMs: 1796644800000,
    lockTriggerUtcMs: 1796630400000,
    lockedAtMs: 1796630500000,
    templates: [
      {
        id: 'ekonomik',
        title: 'Ekonomik',
        styleTag: 'Dengeli',
        combinationCount: 2,
        legs: [
          {
            raceNumber: 1,
            raceTime: '15:00',
            distanceMeters: 1400,
            surfaceLabel: 'Kum',
            isBanko: true,
            picks: [{ horseId: '101', startNumber: '1', horseName: 'AT_1_1', score: 96, role: 'Tek' }],
          },
          { raceNumber: 2, raceTime: '15:30', surfaceLabel: 'Kum', isBanko: false },
          { raceNumber: 3, raceTime: '16:00', surfaceLabel: 'Kum', isBanko: false, picks: [{ horseId: '301', startNumber: '1', horseName: 'AT_3_1', score: 89, role: 'Favori' }] },
          { raceNumber: 4, raceTime: '16:30', surfaceLabel: 'Kum', isBanko: true, picks: [{ horseId: '401', startNumber: '1', horseName: 'AT_4_1', score: 95, role: 'Tek' }] },
          { raceNumber: 5, raceTime: '17:00', surfaceLabel: 'Kum', isBanko: false, picks: [{ horseId: '501', startNumber: '1', horseName: 'AT_5_1', score: 90, role: 'Favori' }] },
          { raceNumber: 6, raceTime: '17:30', surfaceLabel: 'Kum', isBanko: false, picks: [{ horseId: '601', startNumber: '1', horseName: 'AT_6_1', score: 93, role: 'Favori' }] },
        ],
      },
    ],
  } as unknown as LockedAltiliTemplateRecord;

  const res = applyScratchOnlyReplacements(legacyServerShape, hippo);
  assert.equal(res.changed, false);
  assert.equal(res.record.templates[0].legs[0].horses[0].name, 'AT_1_1');
  assert.deepEqual(res.record.templates[0].legs[1].horses, []);

  const hydrated = hydrateLockedTemplatesForHippodrome(hippo, res.record);
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].legs[0].horses[0].horse.startNumber, '1');
});

