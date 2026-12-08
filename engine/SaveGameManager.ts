import { CAREER_STAGES, HORSES, JOCKEYS, SCENARIOS } from '../data/roster';
import {
  CareerSaveData,
  CosmeticGearItem,
  CosmeticGearSlot,
  GameSettings,
  HorseUpgradeState,
  PhotoFinishEntry,
  RaceHistoryEntry,
  RaceResultSummary,
  RegionalRaceProgress,
  ScenarioDef,
  TrophyGalleryEntry,
} from '../types/game';

const SAVE_KEY = 'hipodrom_legends_save_v1';
const SAVE_BACKUP_KEY = 'hipodrom_legends_save_backup_v1';
const SETTINGS_KEY = 'hipodrom_legends_settings_v1';
export const CURRENT_SAVE_SCHEMA_VERSION = 2;

export const DEFAULT_KEY_BINDINGS = {
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  rhythm: 'Space',
  rein: 'KeyE',
  sprint: 'ShiftLeft',
  ease: 'KeyS',
  camera: 'KeyC',
};

export const DAILY_BONUS_REWARDS = [120, 160, 200, 260, 320, 400, 550];

export const DEFAULT_UPGRADES: HorseUpgradeState = {
  speed: 0,
  stamina: 0,
  sprint: 0,
  acceleration: 0,
  cornering: 0,
  wetTrack: 0,
};

export function createInitialCareerSave(
  horseId = HORSES[2].id,
  jockeyId = JOCKEYS[0].id
): CareerSaveData {
  return {
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    activeCareer: true,
    selectedHorseId: horseId,
    selectedJockeyId: jockeyId,
    xp: 0,
    skillPoints: 2,
    tokens: 180,
    prestige: 0,
    highestUnlockedStage: 1,
    clearedStages: {},
    regionalProgress: {},
    horseUpgrades: {},
    horseRecords: {},
    unlockedAchievements: [],
    completedScenarios: [],
    raceHistory: [],
    trackRecords: {},
    photoFinishArchive: [],
    dailyBonus: {
      lastClaimDate: null,
      streak: 0,
      totalClaimed: 0,
    },
    unlockedGearIds: [],
    equippedGear: {},
    trophyGallery: [],
    jockeyRating: 500,
    jockeyRatingHistory: [500],
    tjkState: {
      xp: 0,
      pts: 0,
      wins: 0,
      races: 0,
      streak: 0,
      bestStreak: 0,
      surpriseWins: 0,
      lastDate: '',
    },
  };
}

export function createDefaultSettings(): GameSettings {
  return {
    graphicsQuality: 'high',
    adaptiveResolution: true,
    reducedCameraMotion: false,
    masterVolume: 0.75,
    crowdVolume: 0.72,
    commentaryEnabled: true,
    commentaryVoiceEnabled: false,
    leftHandedMobile: false,
    joystickSensitivity: 1.0,
    vibrationEnabled: true,
    autoAdvanceCareer: true,
    colorBlindPalette: 'none',
    hudTextScale: 'normal',
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

export function migrateCareerSave(rawParsed: unknown): CareerSaveData | null {
  if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
    return null;
  }
  const parsed = rawParsed as Partial<CareerSaveData>;
  const defaults = createInitialCareerSave();
  const safeNum = (v: unknown, fallback: number, min = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, v) : fallback;

  return {
    ...defaults,
    ...parsed,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    selectedHorseId:
      typeof parsed.selectedHorseId === 'string' && HORSES.some((h) => h.id === parsed.selectedHorseId)
        ? parsed.selectedHorseId
        : defaults.selectedHorseId,
    selectedJockeyId:
      typeof parsed.selectedJockeyId === 'string' && JOCKEYS.some((j) => j.id === parsed.selectedJockeyId)
        ? parsed.selectedJockeyId
        : defaults.selectedJockeyId,
    xp: safeNum(parsed.xp, defaults.xp),
    skillPoints: safeNum(parsed.skillPoints, defaults.skillPoints),
    tokens: safeNum(parsed.tokens, defaults.tokens),
    prestige: safeNum(parsed.prestige, defaults.prestige),
    highestUnlockedStage: Math.min(
      CAREER_STAGES.length,
      Math.max(1, Math.round(safeNum(parsed.highestUnlockedStage, defaults.highestUnlockedStage, 1)))
    ),
    clearedStages:
      parsed.clearedStages && typeof parsed.clearedStages === 'object' ? parsed.clearedStages : {},
    regionalProgress:
      parsed.regionalProgress && typeof parsed.regionalProgress === 'object'
        ? parsed.regionalProgress
        : {},
    horseUpgrades:
      parsed.horseUpgrades && typeof parsed.horseUpgrades === 'object' ? parsed.horseUpgrades : {},
    horseRecords:
      parsed.horseRecords && typeof parsed.horseRecords === 'object' ? parsed.horseRecords : {},
    unlockedAchievements: Array.isArray(parsed.unlockedAchievements) ? parsed.unlockedAchievements : [],
    completedScenarios: Array.isArray(parsed.completedScenarios) ? parsed.completedScenarios : [],
    raceHistory: Array.isArray(parsed.raceHistory) ? parsed.raceHistory : [],
    trackRecords:
      parsed.trackRecords && typeof parsed.trackRecords === 'object' ? parsed.trackRecords : {},
    photoFinishArchive: Array.isArray(parsed.photoFinishArchive) ? parsed.photoFinishArchive : [],
    dailyBonus: parsed.dailyBonus
      ? { ...defaults.dailyBonus, ...parsed.dailyBonus }
      : defaults.dailyBonus,
    unlockedGearIds: Array.isArray(parsed.unlockedGearIds) ? parsed.unlockedGearIds : [],
    equippedGear:
      parsed.equippedGear && typeof parsed.equippedGear === 'object' ? parsed.equippedGear : {},
    trophyGallery: Array.isArray(parsed.trophyGallery) ? parsed.trophyGallery : [],
    jockeyRating: Math.min(1000, Math.round(safeNum(parsed.jockeyRating, 500, 0))),
    jockeyRatingHistory: Array.isArray(parsed.jockeyRatingHistory)
      ? parsed.jockeyRatingHistory.slice(0, 30)
      : [500],
    tjkState:
      parsed.tjkState && typeof parsed.tjkState === 'object'
        ? {
            xp: safeNum(parsed.tjkState.xp, 0),
            pts: safeNum(parsed.tjkState.pts, 0),
            wins: safeNum(parsed.tjkState.wins, 0),
            races: safeNum(parsed.tjkState.races, 0),
            streak: safeNum(parsed.tjkState.streak, 0),
            bestStreak: safeNum(parsed.tjkState.bestStreak, 0),
            surpriseWins: safeNum(parsed.tjkState.surpriseWins, 0),
            lastDate: typeof parsed.tjkState.lastDate === 'string' ? parsed.tjkState.lastDate : '',
          }
        : defaults.tjkState,
  };
}

export function loadCareerSave(): CareerSaveData | null {
  const tryParseKey = (key: string): CareerSaveData | null => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return migrateCareerSave(JSON.parse(raw));
    } catch {
      return null;
    }
  };

  const primary = tryParseKey(SAVE_KEY);
  if (primary) return primary;

  // Corrupted primary fallback: transparently recover from backup key
  const backup = tryParseKey(SAVE_BACKUP_KEY);
  if (backup) {
    saveCareerData(backup);
    return backup;
  }
  return null;
}

export function saveCareerData(data: CareerSaveData): void {
  const payload: CareerSaveData = {
    ...data,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
  };
  const serialize = (d: CareerSaveData) => JSON.stringify(d);
  try {
    const existing = localStorage.getItem(SAVE_KEY);
    if (existing) {
      try {
        localStorage.setItem(SAVE_BACKUP_KEY, existing);
      } catch {
        // Ignore backup quota failure
      }
    }
    localStorage.setItem(SAVE_KEY, serialize(payload));
  } catch {
    // Trim heavy base64 snapshots if localStorage approaches quota
    try {
      const trimmed: CareerSaveData = {
        ...payload,
        photoFinishArchive: payload.photoFinishArchive.map((item, idx) =>
          idx < 8 ? item : { ...item, snapshotDataUrl: undefined }
        ),
        trophyGallery: payload.trophyGallery.slice(0, 12),
      };
      localStorage.setItem(SAVE_KEY, serialize(trimmed));
    } catch {
      // Final fallback keeping gallery <= 6
      try {
        const minimal: CareerSaveData = {
          ...payload,
          photoFinishArchive: payload.photoFinishArchive.map((item) => ({
            ...item,
            snapshotDataUrl: undefined,
          })),
          trophyGallery: payload.trophyGallery.slice(0, 6),
        };
        localStorage.setItem(SAVE_KEY, serialize(minimal));
      } catch {
        // Ignore storage exhaustion
      }
    }
  }
}

export function loadSettings(): GameSettings {
  const defaults = createDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...defaults,
      ...parsed,
      keyBindings: {
        ...DEFAULT_KEY_BINDINGS,
        ...(parsed.keyBindings ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateKey(now = new Date()): string {
  const prev = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return getTodayDateKey(prev);
}

export function canClaimDailyBonus(save: CareerSaveData, now = new Date()): boolean {
  const today = getTodayDateKey(now);
  return save.dailyBonus?.lastClaimDate !== today;
}

export function getNextDailyBonusPreview(
  save: CareerSaveData,
  now = new Date()
): { dayIndex: number; rewardTokens: number; isStreakContinued: boolean } {
  const db = save.dailyBonus ?? { lastClaimDate: null, streak: 0, totalClaimed: 0 };
  const yesterday = getYesterdayDateKey(now);
  const today = getTodayDateKey(now);
  const isStreakContinued = db.lastClaimDate === yesterday || db.lastClaimDate === today;
  const effectiveStreak = isStreakContinued ? db.streak : 0;
  const dayIndex = (effectiveStreak % DAILY_BONUS_REWARDS.length) + 1;
  const rewardTokens = DAILY_BONUS_REWARDS[dayIndex - 1];
  return { dayIndex, rewardTokens, isStreakContinued };
}

export function claimDailyBonus(
  save: CareerSaveData,
  now = new Date()
): { save: CareerSaveData; rewardTokens: number; dayIndex: number; claimed: boolean } {
  const today = getTodayDateKey(now);
  if (!canClaimDailyBonus(save, now)) {
    return {
      save,
      rewardTokens: 0,
      dayIndex: ((Math.max(1, save.dailyBonus.streak) - 1) % DAILY_BONUS_REWARDS.length) + 1,
      claimed: false,
    };
  }
  const { dayIndex, rewardTokens, isStreakContinued } = getNextDailyBonusPreview(save, now);
  const nextStreak = isStreakContinued ? save.dailyBonus.streak + 1 : 1;
  const next: CareerSaveData = {
    ...save,
    tokens: (save.tokens ?? 0) + rewardTokens,
    dailyBonus: {
      lastClaimDate: today,
      streak: nextStreak,
      totalClaimed: (save.dailyBonus?.totalClaimed ?? 0) + 1,
    },
  };
  saveCareerData(next);
  return { save: next, rewardTokens, dayIndex, claimed: true };
}

export function purchaseCosmeticGear(
  save: CareerSaveData,
  item: CosmeticGearItem
): { save: CareerSaveData; success: boolean } {
  if (save.unlockedGearIds.includes(item.id)) {
    return { save, success: true };
  }
  if ((save.tokens ?? 0) < item.priceTokens) {
    return { save, success: false };
  }
  const next: CareerSaveData = {
    ...save,
    tokens: save.tokens - item.priceTokens,
    unlockedGearIds: [...save.unlockedGearIds, item.id],
    equippedGear: {
      ...save.equippedGear,
      [item.slot]: item.id,
    },
  };
  saveCareerData(next);
  return { save: next, success: true };
}

export function equipCosmeticGear(
  save: CareerSaveData,
  slot: CosmeticGearSlot,
  itemId: string | null
): CareerSaveData {
  if (itemId && !save.unlockedGearIds.includes(itemId)) {
    return save;
  }
  const nextEquipped = { ...save.equippedGear };
  if (itemId) {
    nextEquipped[slot] = itemId;
  } else {
    delete nextEquipped[slot];
  }
  const next: CareerSaveData = {
    ...save,
    equippedGear: nextEquipped,
  };
  saveCareerData(next);
  return next;
}

export function getUpgradeCost(currentLevel: number): number {
  return 1 + Math.floor(currentLevel / 2);
}

export function getHorseUpgrades(save: CareerSaveData, horseId: string): HorseUpgradeState {
  return save.horseUpgrades[horseId] ?? { ...DEFAULT_UPGRADES };
}

export function getRegionalProgress(
  save: CareerSaveData,
  hippodromeId: string
): RegionalRaceProgress {
  const raw = save.regionalProgress?.[hippodromeId];
  return {
    highestUnlockedTier: Math.min(10, Math.max(1, raw?.highestUnlockedTier ?? 1)),
    races: raw?.races ? { ...raw.races } : {},
  };
}

export function isRegionalTierUnlocked(tier: number, highestUnlockedTier: number): boolean {
  return tier <= highestUnlockedTier;
}

export function isRegionalUnlockRankMet(tier: number, rank: number): boolean {
  if (tier <= 5) return rank <= 3;
  if (tier <= 8) return rank <= 2;
  return rank === 1;
}

export function recordRaceOutcome(
  save: CareerSaveData,
  params: {
    mode: 'career' | 'free' | 'scenario' | 'tjk_live';
    stageLevel?: number;
    regionalRace?: { hippodromeId: string; tier: number };
    hippodromeId: string;
    horseId: string;
    horseName: string;
    jockeyId: string;
    jockeyName: string;
    summary: RaceResultSummary;
    photoEntry: PhotoFinishEntry;
    victorySnapshotUrl?: string;
    scenarioId?: string;
  }
): CareerSaveData {
  const {
    mode,
    stageLevel,
    regionalRace,
    hippodromeId,
    horseId,
    horseName,
    jockeyId,
    jockeyName,
    summary,
    photoEntry,
    victorySnapshotUrl,
    scenarioId,
  } = params;

  const tokensEarned =
    summary.tokensEarned ??
    (summary.playerRank === 1 ? 65 : summary.playerRank === 2 ? 40 : summary.playerRank === 3 ? 25 : 12) +
      (summary.trophyWon ? 55 : 0);

  const nextGallery = [...(save.trophyGallery ?? [])];
  if (summary.trophyWon) {
    const gallerySnap = victorySnapshotUrl ?? photoEntry.snapshotDataUrl;
    if (gallerySnap) {
      const trophyEntry: TrophyGalleryEntry = {
        id: `gal_${Date.now()}`,
        timestamp: Date.now(),
        trophyName: summary.trophyWon,
        raceName: summary.raceName,
        hippodromeName: summary.hippodromeName,
        distanceMeters: summary.distanceMeters,
        surface: summary.surface,
        horseName,
        jockeyName,
        finishTimeSec: summary.totalTimeSec,
        marginSec: summary.photoFinishMarginSec,
        snapshotDataUrl: gallerySnap,
      };
      nextGallery.unshift(trophyEntry);
    }
  }

  const next: CareerSaveData = {
    ...save,
    tokens: (save.tokens ?? 0) + tokensEarned,
    clearedStages: { ...save.clearedStages },
    regionalProgress: { ...(save.regionalProgress ?? {}) },
    horseUpgrades: { ...save.horseUpgrades },
    horseRecords: { ...save.horseRecords },
    unlockedAchievements: [...save.unlockedAchievements],
    completedScenarios: [...save.completedScenarios],
    raceHistory: [...save.raceHistory],
    trackRecords: { ...save.trackRecords },
    photoFinishArchive: [photoEntry, ...save.photoFinishArchive].slice(0, 20),
    trophyGallery: nextGallery.slice(0, 16),
    jockeyRating: summary.drivingReport
      ? summary.drivingReport.ratingAfter
      : save.jockeyRating ?? 500,
    jockeyRatingHistory: summary.drivingReport
      ? [...(save.jockeyRatingHistory ?? [500]), summary.drivingReport.ratingAfter].slice(-30)
      : save.jockeyRatingHistory ?? [500],
  };

  // Update Horse Individual Record
  const prevRec = next.horseRecords[horseId] ?? {
    races: 0,
    wins: 0,
    podiums: 0,
    topSpeedKmh: 0,
    lastRank: null,
    trainingCount: 0,
  };
  next.horseRecords[horseId] = {
    ...prevRec,
    races: prevRec.races + 1,
    wins: prevRec.wins + (summary.playerRank === 1 ? 1 : 0),
    podiums: prevRec.podiums + (summary.playerRank <= 3 ? 1 : 0),
    topSpeedKmh: Math.max(prevRec.topSpeedKmh, summary.maxSpeedKmh),
    lastRank: summary.playerRank,
  };

  // Track Records
  const recKey = `${hippodromeId}_${summary.distanceMeters}_${summary.surface}`;
  const curRecord = next.trackRecords[recKey];
  if (
    summary.playerRank === 1 &&
    (!curRecord || summary.totalTimeSec < curRecord.bestTimeSec)
  ) {
    next.trackRecords[recKey] = {
      key: recKey,
      raceName: summary.raceName,
      hippodromeId,
      distanceMeters: summary.distanceMeters,
      surface: summary.surface,
      bestTimeSec: summary.totalTimeSec,
      horseName,
      jockeyName,
      achievedAt: Date.now(),
    };
  }

  // History Entry
  const histEntry: RaceHistoryEntry = {
    id: `rh_${Date.now()}`,
    timestamp: Date.now(),
    mode,
    stageLevel,
    regionalRace,
    raceName: summary.raceName,
    hippodromeName: summary.hippodromeName,
    distanceMeters: summary.distanceMeters,
    surface: summary.surface,
    weather: summary.weather,
    horseId,
    jockeyId,
    rank: summary.playerRank,
    finishTimeSec: summary.totalTimeSec,
    gapToWinnerSec: summary.gapToWinnerSec,
    maxSpeedKmh: summary.maxSpeedKmh,
    avgSpeedKmh: summary.avgSpeedKmh,
    perfectRhythmRate: summary.perfectRhythmRate,
    xpEarned: summary.totalXp,
  };
  next.raceHistory.unshift(histEntry);
  next.raceHistory = next.raceHistory.slice(0, 60);

  // Career, Scenario, Regional & TJK Live Progression + XP
  if (mode === 'tjk_live' && summary.tjkMeta) {
    const prevTjk = save.tjkState ?? {
      xp: 0,
      pts: 0,
      wins: 0,
      races: 0,
      streak: 0,
      bestStreak: 0,
      surpriseWins: 0,
      lastDate: '',
    };
    const nextStreak = summary.playerRank === 1 ? prevTjk.streak + 1 : 0;
    next.tjkState = {
      xp: prevTjk.xp + (summary.tjkMeta.xpEarned ?? summary.totalXp),
      pts: prevTjk.pts + (summary.tjkMeta.ptsEarned ?? 0),
      wins: prevTjk.wins + (summary.playerRank === 1 ? 1 : 0),
      races: prevTjk.races + 1,
      streak: nextStreak,
      bestStreak: Math.max(prevTjk.bestStreak, nextStreak),
      surpriseWins: prevTjk.surpriseWins + (summary.tjkMeta.surpriseBonus ? 1 : 0),
      lastDate: summary.tjkMeta.dateStr,
    };
    next.xp += summary.totalXp;
    next.prestige += summary.playerRank === 1 ? 80 : summary.playerRank <= 3 ? 30 : 10;
  } else if (mode === 'career' || mode === 'scenario' || regionalRace) {
    next.xp += summary.totalXp;
    next.skillPoints += summary.skillPointsEarned;
    next.prestige +=
      summary.playerRank === 1
        ? 95 + (regionalRace ? regionalRace.tier * 8 : 25)
        : summary.playerRank === 2
          ? 40
          : 15;
  }

  if (mode === 'career' && stageLevel) {
    const prevStage = next.clearedStages[stageLevel];
    const trophyNow = summary.playerRank === 1 || Boolean(prevStage?.trophyWon);
    const bestRank = prevStage ? Math.min(prevStage.bestRank, summary.playerRank) : summary.playerRank;
    const bestTime = prevStage
      ? Math.min(prevStage.bestTimeSec, summary.totalTimeSec)
      : summary.totalTimeSec;

    next.clearedStages[stageLevel] = {
      bestRank,
      trophyWon: trophyNow,
      bestTimeSec: bestTime,
    };

    if (summary.playerRank <= 2 && stageLevel >= next.highestUnlockedStage && stageLevel < CAREER_STAGES.length) {
      next.highestUnlockedStage = stageLevel + 1;
    }
  }

  if (regionalRace) {
    const curProg = getRegionalProgress(next, regionalRace.hippodromeId);
    const prevStat = curProg.races[regionalRace.tier];
    const updatedStat = {
      runs: (prevStat?.runs ?? 0) + 1,
      wins: (prevStat?.wins ?? 0) + (summary.playerRank === 1 ? 1 : 0),
      bestRank: prevStat ? Math.min(prevStat.bestRank, summary.playerRank) : summary.playerRank,
      bestTimeSec: prevStat
        ? Math.min(prevStat.bestTimeSec, summary.totalTimeSec)
        : summary.totalTimeSec,
    };
    let nextUnlocked = curProg.highestUnlockedTier;
    if (
      isRegionalUnlockRankMet(regionalRace.tier, summary.playerRank) &&
      regionalRace.tier >= nextUnlocked &&
      regionalRace.tier < 10
    ) {
      nextUnlocked = regionalRace.tier + 1;
    }
    next.regionalProgress![regionalRace.hippodromeId] = {
      highestUnlockedTier: nextUnlocked,
      races: {
        ...curProg.races,
        [regionalRace.tier]: updatedStat,
      },
    };
  }

  if (mode === 'scenario' && scenarioId) {
    const scenario = SCENARIOS.find((s) => s.id === scenarioId);
    const goalMet = scenario ? isScenarioGoalMet(scenario.conditionType, summary) : summary.playerRank === 1;
    if (goalMet && !next.completedScenarios.includes(scenarioId)) {
      next.completedScenarios.push(scenarioId);
      next.xp += scenario?.rewardXp ?? 0;
    }
  }

  // Merge unlocked achievements
  const achSet = new Set(next.unlockedAchievements);
  for (const a of summary.unlockedAchievements) {
    achSet.add(a);
  }
  const totalWins = next.raceHistory.filter((r) => r.rank === 1).length;
  if (totalWins >= 10) achSet.add('ten_wins');
  const turfWins = next.raceHistory.filter((r) => r.rank === 1 && r.surface === 'turf').length;
  if (turfWins >= 3) achSet.add('turf_champion');
  const dirtWins = next.raceHistory.filter((r) => r.rank === 1 && r.surface === 'dirt').length;
  if (dirtWins >= 3) achSet.add('dirt_champion');
  const wetWins = next.raceHistory.filter(
    (r) => r.rank === 1 && (r.weather === 'light_rain' || r.weather === 'heavy_rain')
  ).length;
  if (wetWins >= 2) achSet.add('wet_specialist');
  const wonSynthetic = next.raceHistory.some((r) => r.rank === 1 && r.surface === 'synthetic');
  if (turfWins >= 1 && dirtWins >= 1 && wonSynthetic) achSet.add('grand_slam');
  const last5 = next.raceHistory.slice(0, 5);
  if (last5.length === 5 && last5.every((r) => r.rank === 1)) achSet.add('unbeaten_bloodline');

  next.unlockedAchievements = Array.from(achSet);

  saveCareerData(next);
  return next;
}

function isScenarioGoalMet(
  conditionType: ScenarioDef['conditionType'],
  summary: RaceResultSummary
): boolean {
  switch (conditionType) {
    case 'marathon_stamina':
      return summary.playerRank === 1 && summary.remainingStamina > 15;
    case 'clean_race_win':
      return summary.playerRank === 1 && summary.contactCount === 0;
    case 'rhythm_master':
      return summary.playerRank <= 2 && summary.perfectRhythmRate >= 75;
    case 'late_400_comeback':
      return summary.playerRank === 1 && (summary.passedInLast400 ?? 0) >= 2;
    case 'bad_start_comeback':
    case 'beat_favorite':
    case 'rain_victory':
    case 'photo_finish_win':
    default:
      return summary.playerRank === 1;
  }
}

export function attachReplayToHistoryEntry(
  save: CareerSaveData,
  historyId: string,
  savedReplayId: string
): CareerSaveData {
  const next: CareerSaveData = {
    ...save,
    raceHistory: save.raceHistory.map((h) =>
      h.id === historyId ? { ...h, savedReplayId } : h
    ),
  };
  saveCareerData(next);
  return next;
}

export function toggleFavoriteHistoryEntry(
  save: CareerSaveData,
  historyId: string
): CareerSaveData {
  const next: CareerSaveData = {
    ...save,
    raceHistory: save.raceHistory.map((h) =>
      h.id === historyId ? { ...h, isFavorite: !h.isFavorite } : h
    ),
  };
  saveCareerData(next);
  return next;
}

export function deleteHistoryEntry(
  save: CareerSaveData,
  historyId: string
): { save: CareerSaveData; removedReplayId?: string } {
  const target = save.raceHistory.find((h) => h.id === historyId);
  const next: CareerSaveData = {
    ...save,
    raceHistory: save.raceHistory.filter((h) => h.id !== historyId),
  };
  saveCareerData(next);
  return { save: next, removedReplayId: target?.savedReplayId };
}
