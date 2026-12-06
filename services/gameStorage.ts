import { createSeededRng } from './gamePowerEngine';
import {
  CareerSeasonState,
  CustomSilkConfig,
  DEFAULT_GAME_SETTINGS,
  GameAchievement,
  GameRaceSummary,
  GameReplayFrame,
  GameSaveProfile,
  GameSettingsState,
  HaraHorse,
  XpRankInfo,
} from './gameTypes';

const SAVE_PROFILE_KEY = 'tjk_oyun_save_v1';
const IDB_NAME = 'tjk_oyun_media_v1';
const IDB_STORE_REPLAYS = 'replays';
const IDB_STORE_PHOTOS = 'photofinish';
const IDB_STORE_BULLETINS = 'bulletins';

export const XP_LEVEL_THRESHOLDS = [0, 150, 380, 720, 1200, 1850, 2700, 3800];

export function getXpRankTitle(level: number): string {
  if (level >= 7) return 'Efsane';
  if (level >= 5) return 'Şampiyon Jokey';
  if (level >= 3) return 'Usta Jokey';
  if (level >= 2) return 'Kalfa';
  return 'Apranti';
}

export function getXpRankInfo(xpInput: number): XpRankInfo {
  const xp = Math.max(0, Math.round(xpInput || 0));
  let level = 1;
  for (let i = 0; i < XP_LEVEL_THRESHOLDS.length; i++) {
    if (xp >= XP_LEVEL_THRESHOLDS[i]) level = i + 1;
  }
  const curFloor = XP_LEVEL_THRESHOLDS[Math.min(level - 1, XP_LEVEL_THRESHOLDS.length - 1)] || 0;
  const nextFloor =
    level < XP_LEVEL_THRESHOLDS.length
      ? XP_LEVEL_THRESHOLDS[level]
      : curFloor + 1200;
  const span = Math.max(1, nextFloor - curFloor);
  const progressPct = Math.max(0, Math.min(100, Math.round(((xp - curFloor) / span) * 100)));
  return {
    level,
    xp,
    currentLevelFloorXp: curFloor,
    nextLevelXp: nextFloor,
    progressPct,
    title: getXpRankTitle(level),
  };
}

/**
 * Mega Prompt v6 Rank Lock rule:
 * - Level 1-2: r > ceil(n * 0.50)
 * - Level 3-4: r > ceil(n * 0.25)
 * - Level 5+: all (r >= 1)
 */
export function isHorseUnlockedForLevel(
  powerRank: number,
  fieldSize: number,
  level: number
): { unlocked: boolean; requiredLevel: number } {
  const n = Math.max(2, fieldSize);
  const r = Math.max(1, Math.min(n, powerRank));
  const c25 = Math.ceil(n * 0.25);
  const c50 = Math.ceil(n * 0.5);
  const requiredLevel = r <= c25 ? 5 : r <= c50 ? 3 : 1;
  return {
    unlocked: level >= requiredLevel,
    requiredLevel,
  };
}

export const DEFAULT_CUSTOM_SILK: CustomSilkConfig = {
  primaryColor: '#dc2626',
  secondaryColor: '#facc15',
  helmetColor: '#0f172a',
  pattern: 1,
};

export const DEFAULT_STARTER_HARA: HaraHorse[] = [
  {
    id: 'hara_starter_1',
    name: 'ANADOLU BEYİ',
    breed: 'İngiliz',
    sex: 'Aygır',
    coatColor: 'doru',
    speedStat: 72,
    staminaStat: 74,
    accelStat: 71,
    cornerStat: 70,
    temperament: 76,
    runningStyle: 'Takipçi',
    conditionPct: 92,
    starts: 4,
    wins: 1,
    retired: false,
    pricePts: 0,
  },
];

export const DEFAULT_CAREER_SEASON: CareerSeasonState = {
  seasonNumber: 1,
  week: 1,
  maxWeeks: 12,
  selectedHorseId: 'hara_starter_1',
  restDaysUsed: 0,
  completed: false,
  standings: [
    { horseId: 'hara_starter_1', name: 'ANADOLU BEYİ (Sen)', isPlayer: true, points: 0, wins: 0, starts: 0 },
    { horseId: 'rival_1', name: 'BOZKIR KARTALI', isPlayer: false, points: 0, wins: 0, starts: 0 },
    { horseId: 'rival_2', name: 'GECE YILDIRIMI', isPlayer: false, points: 0, wins: 0, starts: 0 },
    { horseId: 'rival_3', name: 'MARMARA ŞAHİ', isPlayer: false, points: 0, wins: 0, starts: 0 },
    { horseId: 'rival_4', name: 'ALTIN RÜZGAR', isPlayer: false, points: 0, wins: 0, starts: 0 },
  ],
};

export const DEFAULT_SAVE_PROFILE: GameSaveProfile = {
  points: 250,
  xp: 0,
  level: 1,
  racesPlayed: 0,
  wins: 0,
  podiums: 0,
  favoriteRaceKeys: [],
  achievements: [],
  history: [],
  settings: DEFAULT_GAME_SETTINGS,
  customSilk: DEFAULT_CUSTOM_SILK,
  haraHorses: DEFAULT_STARTER_HARA,
  career: DEFAULT_CAREER_SEASON,
};

export function loadSaveProfile(): GameSaveProfile {
  try {
    const raw = localStorage.getItem(SAVE_PROFILE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SAVE_PROFILE,
        settings: {
          ...DEFAULT_GAME_SETTINGS,
          weights: { ...DEFAULT_GAME_SETTINGS.weights },
          audioMix: { ...DEFAULT_GAME_SETTINGS.audioMix },
        },
      };
    }
    const parsed = JSON.parse(raw) as Partial<GameSaveProfile>;
    const xp = typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) ? parsed.xp : 0;
    const rankInfo = getXpRankInfo(xp);
    return {
      points: typeof parsed.points === 'number' && Number.isFinite(parsed.points) ? parsed.points : 250,
      xp,
      level: rankInfo.level,
      racesPlayed: typeof parsed.racesPlayed === 'number' ? parsed.racesPlayed : 0,
      wins: typeof parsed.wins === 'number' ? parsed.wins : 0,
      podiums: typeof parsed.podiums === 'number' ? parsed.podiums : 0,
      favoriteRaceKeys: Array.isArray(parsed.favoriteRaceKeys) ? parsed.favoriteRaceKeys : [],
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 60) : [],
      customSilk: {
        ...DEFAULT_CUSTOM_SILK,
        ...(parsed.customSilk || {}),
      },
      haraHorses:
        Array.isArray(parsed.haraHorses) && parsed.haraHorses.length > 0
          ? parsed.haraHorses
          : DEFAULT_STARTER_HARA,
      career: parsed.career
        ? {
            ...DEFAULT_CAREER_SEASON,
            ...parsed.career,
            standings:
              Array.isArray(parsed.career.standings) && parsed.career.standings.length > 0
                ? parsed.career.standings
                : DEFAULT_CAREER_SEASON.standings,
          }
        : DEFAULT_CAREER_SEASON,
      settings: {
        ...DEFAULT_GAME_SETTINGS,
        ...(parsed.settings || {}),
        weights: {
          ...DEFAULT_GAME_SETTINGS.weights,
          ...(parsed.settings?.weights || {}),
        },
        audioMix: {
          ...DEFAULT_GAME_SETTINGS.audioMix,
          ...(parsed.settings?.audioMix || {}),
        },
      },
    };
  } catch {
    return { ...DEFAULT_SAVE_PROFILE };
  }
}

export function persistSaveProfile(profile: GameSaveProfile): void {
  try {
    const compact: GameSaveProfile = {
      ...profile,
      history: profile.history.slice(0, 60),
    };
    localStorage.setItem(SAVE_PROFILE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota failure safely
  }
}

export function updateGameSettingsInSave(settings: GameSettingsState): GameSaveProfile {
  const cur = loadSaveProfile();
  const next: GameSaveProfile = { ...cur, settings };
  persistSaveProfile(next);
  return next;
}

export function saveCustomSilkInProfile(customSilk: CustomSilkConfig): GameSaveProfile {
  const cur = loadSaveProfile();
  const next: GameSaveProfile = { ...cur, customSilk };
  persistSaveProfile(next);
  return next;
}

export function toggleFavoriteGameRace(raceKey: string): GameSaveProfile {
  const cur = loadSaveProfile();
  const exists = cur.favoriteRaceKeys.includes(raceKey);
  const nextKeys = exists
    ? cur.favoriteRaceKeys.filter((k) => k !== raceKey)
    : [...cur.favoriteRaceKeys, raceKey];
  const next: GameSaveProfile = { ...cur, favoriteRaceKeys: nextKeys };
  persistSaveProfile(next);
  return next;
}

export function generateHaraMarketHorses(seed = 2026): HaraHorse[] {
  const rng = createSeededRng(seed);
  const catalog: Array<Omit<HaraHorse, 'id'>> = [
    {
      name: 'KIZIL ŞAFAK',
      breed: 'İngiliz',
      sex: 'Kısrak',
      coatColor: 'al',
      speedStat: 78,
      staminaStat: 74,
      accelStat: 79,
      cornerStat: 75,
      temperament: 78,
      runningStyle: 'Önde',
      conditionPct: 95,
      starts: 0,
      wins: 0,
      retired: false,
      pricePts: 180,
    },
    {
      name: 'DEMİR KASIRGA',
      breed: 'Arap',
      sex: 'Aygır',
      coatColor: 'kır',
      speedStat: 75,
      staminaStat: 84,
      accelStat: 73,
      cornerStat: 79,
      temperament: 82,
      runningStyle: 'Takipçi',
      conditionPct: 96,
      starts: 0,
      wins: 0,
      retired: false,
      pricePts: 210,
    },
    {
      name: 'AY IŞIĞI',
      breed: 'Arap',
      sex: 'Kısrak',
      coatColor: 'kır',
      speedStat: 77,
      staminaStat: 82,
      accelStat: 76,
      cornerStat: 78,
      temperament: 80,
      runningStyle: 'Sondan',
      conditionPct: 94,
      starts: 20,
      wins: 6,
      retired: true,
      pricePts: 260,
    },
    {
      name: 'GÖKÇE FIRTINA',
      breed: 'İngiliz',
      sex: 'Aygır',
      coatColor: 'yağız',
      speedStat: 83,
      staminaStat: 76,
      accelStat: 81,
      cornerStat: 77,
      temperament: 74,
      runningStyle: 'Sondan',
      conditionPct: 98,
      starts: 21,
      wins: 7,
      retired: true,
      pricePts: 320,
    },
  ];
  return catalog.map((item, idx) => ({
    ...item,
    id: `market_${seed}_${idx}`,
    speedStat: Math.min(92, Math.max(66, Math.round(item.speedStat + (rng() - 0.5) * 4))),
  }));
}

export function buyHaraHorse(horse: HaraHorse): { ok: boolean; error?: string; profile: GameSaveProfile } {
  const cur = loadSaveProfile();
  if (cur.points < horse.pricePts) {
    return { ok: false, error: 'Yeterli PTS puanın yok.', profile: cur };
  }
  const owned: HaraHorse = {
    ...horse,
    id: `hara_${Date.now()}_${Math.floor(Math.random() * 999)}`,
  };
  const next: GameSaveProfile = {
    ...cur,
    points: cur.points - horse.pricePts,
    haraHorses: [...(cur.haraHorses || DEFAULT_STARTER_HARA), owned],
  };
  persistSaveProfile(next);
  return { ok: true, profile: next };
}

export function restAllHaraHorses(): GameSaveProfile {
  const cur = loadSaveProfile();
  const list = (cur.haraHorses || DEFAULT_STARTER_HARA).map((h) => ({
    ...h,
    conditionPct: Math.min(100, h.conditionPct + 18),
  }));
  const career = cur.career
    ? {
        ...cur.career,
        restDaysUsed: cur.career.restDaysUsed + 1,
        week: cur.career.week < cur.career.maxWeeks ? cur.career.week + 1 : cur.career.week,
      }
    : DEFAULT_CAREER_SEASON;
  const next: GameSaveProfile = { ...cur, haraHorses: list, career };
  persistSaveProfile(next);
  return next;
}

export function retireHaraHorse(horseId: string): { ok: boolean; error?: string; profile: GameSaveProfile } {
  const cur = loadSaveProfile();
  const list = cur.haraHorses || DEFAULT_STARTER_HARA;
  const target = list.find((h) => h.id === horseId);
  if (!target) return { ok: false, error: 'Safkan bulunamadı.', profile: cur };
  if (target.starts < 20) {
    return { ok: false, error: `Emeklilik için en az 20 koşu gerekir (Şu an: ${target.starts}/20).`, profile: cur };
  }
  const nextList = list.map((h) => (h.id === horseId ? { ...h, retired: true } : h));
  const next: GameSaveProfile = { ...cur, haraHorses: nextList };
  persistSaveProfile(next);
  return { ok: true, profile: next };
}

export function breedHaraPair(
  mareId: string,
  stallionId: string,
  foalNameInput: string,
  seed: number,
  feePts = 140
): { ok: boolean; error?: string; foal?: HaraHorse; profile: GameSaveProfile } {
  const cur = loadSaveProfile();
  const list = cur.haraHorses || DEFAULT_STARTER_HARA;
  const mare = list.find((h) => h.id === mareId);
  const stallion = list.find((h) => h.id === stallionId);
  if (!mare || !stallion) return { ok: false, error: 'Anne ve baba seçilmelidir.', profile: cur };
  if (mare.sex !== 'Kısrak' || stallion.sex !== 'Aygır') {
    return { ok: false, error: 'Bir Kısrak ve bir Aygır eşleştirilmelidir.', profile: cur };
  }
  if (!mare.retired || !stallion.retired) {
    return { ok: false, error: 'Çiftleştirme için iki at da emekli (20+ yarış) olmalıdır.', profile: cur };
  }
  if (mare.breed !== stallion.breed) {
    return { ok: false, error: 'Aynı ırktan (Arap+Arap veya İngiliz+İngiliz) eşleştirme yapılabilir.', profile: cur };
  }
  if (cur.points < feePts) {
    return { ok: false, error: `Çiftleştirme için ${feePts} PTS gereklidir.`, profile: cur };
  }

  const rng = createSeededRng(seed);
  const mixTrait = (a: number, b: number) =>
    Math.min(95, Math.max(52, Math.round((a + b) * 0.5 + (rng() * 16 - 8))));

  const cleanName = foalNameInput.trim().toLocaleUpperCase('tr-TR') || `${stallion.name.split(' ')[0]} TAY`;
  const foal: HaraHorse = {
    id: `foal_${Date.now()}`,
    name: cleanName,
    breed: mare.breed,
    sex: rng() > 0.5 ? 'Aygır' : 'Kısrak',
    coatColor: rng() > 0.5 ? mare.coatColor : stallion.coatColor,
    speedStat: mixTrait(mare.speedStat, stallion.speedStat),
    staminaStat: mixTrait(mare.staminaStat, stallion.staminaStat),
    accelStat: mixTrait(mare.accelStat, stallion.accelStat),
    cornerStat: mixTrait(mare.cornerStat, stallion.cornerStat),
    temperament: mixTrait(mare.temperament, stallion.temperament),
    runningStyle: rng() > 0.5 ? mare.runningStyle : stallion.runningStyle,
    conditionPct: 95,
    starts: 0,
    wins: 0,
    retired: false,
    pricePts: 0,
    parentIds: [mare.id, stallion.id],
  };

  const next: GameSaveProfile = {
    ...cur,
    points: cur.points - feePts,
    haraHorses: [...list, foal],
  };
  persistSaveProfile(next);
  return { ok: true, foal, profile: next };
}

export function selectCareerHorse(horseId: string): GameSaveProfile {
  const cur = loadSaveProfile();
  const career = cur.career || DEFAULT_CAREER_SEASON;
  const next: GameSaveProfile = {
    ...cur,
    career: { ...career, selectedHorseId: horseId },
  };
  persistSaveProfile(next);
  return next;
}

export function resetCareerSeason(): GameSaveProfile {
  const cur = loadSaveProfile();
  const prevSeason = cur.career?.seasonNumber || 1;
  const starterId = cur.career?.selectedHorseId || cur.haraHorses?.[0]?.id || 'hara_starter_1';
  const next: GameSaveProfile = {
    ...cur,
    career: {
      ...DEFAULT_CAREER_SEASON,
      seasonNumber: prevSeason + 1,
      selectedHorseId: starterId,
    },
  };
  persistSaveProfile(next);
  return next;
}

export function resetAllGameProgress(): GameSaveProfile {
  const fresh: GameSaveProfile = {
    ...DEFAULT_SAVE_PROFILE,
    settings: {
      ...DEFAULT_GAME_SETTINGS,
      weights: { ...DEFAULT_GAME_SETTINGS.weights },
      audioMix: { ...DEFAULT_GAME_SETTINGS.audioMix },
    },
  };
  persistSaveProfile(fresh);
  return fresh;
}

export function recordGameRaceOutcome(
  summary: GameRaceSummary,
  extra?: { underdogBonus?: boolean; randomMountBonus?: boolean }
): {
  profile: GameSaveProfile;
  newlyUnlocked: GameAchievement[];
  xpGained: number;
} {
  const cur = loadSaveProfile();
  const racesPlayed = cur.racesPlayed + 1;
  const won = summary.playerFinishRank === 1 || (summary.playMode === 'predict' && summary.pointsEarned >= 120);
  const podium = summary.playerFinishRank !== null && summary.playerFinishRank <= 3;

  const wins = cur.wins + (won ? 1 : 0);
  const podiums = cur.podiums + (podium ? 1 : 0);
  const points = cur.points + summary.pointsEarned;

  // XP progression (1.=150, 2.=90, 3.=60, others=30; +50 underdog top-3; +15% random mount)
  let baseXp = 30;
  if (summary.playerFinishRank === 1) baseXp = 150;
  else if (summary.playerFinishRank === 2) baseXp = 90;
  else if (summary.playerFinishRank === 3) baseXp = 60;
  if (podium && extra?.underdogBonus) baseXp += 50;
  if (extra?.randomMountBonus) baseXp = Math.round(baseXp * 1.15);
  const xpGained = summary.xpEarned ?? baseXp;
  const totalXp = (cur.xp || 0) + xpGained;
  const rankInfo = getXpRankInfo(totalXp);

  // Update Hara condition & Career week standings when riding in Career mode
  let nextHara = cur.haraHorses || DEFAULT_STARTER_HARA;
  let nextCareer = cur.career || DEFAULT_CAREER_SEASON;
  if (summary.playMode === 'career' && summary.playerHorseId) {
    nextHara = nextHara.map((h) =>
      h.id === summary.playerHorseId
        ? {
            ...h,
            starts: h.starts + 1,
            wins: h.wins + (summary.playerFinishRank === 1 ? 1 : 0),
            conditionPct: Math.max(25, h.conditionPct - 16),
          }
        : h
    );
    const playerCareerPts =
      summary.playerFinishRank === 1
        ? 10
        : summary.playerFinishRank === 2
          ? 6
          : summary.playerFinishRank === 3
            ? 4
            : summary.playerFinishRank === 4
              ? 2
              : 1;
    const rng = createSeededRng(summary.seed);
    const updatedStandings = nextCareer.standings
      .map((row) => {
        if (row.isPlayer) {
          return {
            ...row,
            points: row.points + playerCareerPts,
            wins: row.wins + (summary.playerFinishRank === 1 ? 1 : 0),
            starts: row.starts + 1,
          };
        }
        const npcPts = Math.floor(rng() * 8) + 1;
        return {
          ...row,
          points: row.points + npcPts,
          wins: row.wins + (npcPts >= 7 ? 1 : 0),
          starts: row.starts + 1,
        };
      })
      .sort((a, b) => b.points - a.points);

    const nextWeek = nextCareer.week + 1;
    nextCareer = {
      ...nextCareer,
      week: Math.min(nextCareer.maxWeeks, nextWeek),
      completed: nextWeek > nextCareer.maxWeeks,
      standings: updatedStandings,
    };
  }

  const enrichedSummary: GameRaceSummary = { ...summary, xpEarned: xpGained };
  const history = [enrichedSummary, ...cur.history.filter((h) => h.id !== summary.id)].slice(0, 60);

  const existingIds = new Set(cur.achievements.map((a) => a.id));
  const newlyUnlocked: GameAchievement[] = [];
  const tryUnlock = (id: string, title: string, description: string, cond: boolean) => {
    if (cond && !existingIds.has(id)) {
      const ach: GameAchievement = { id, title, description, unlockedAt: Date.now() };
      newlyUnlocked.push(ach);
      existingIds.add(id);
    }
  };

  tryUnlock('first_start', 'İlk Start', 'Bültendeki bir koşuyu oyunda tamamladın.', racesPlayed >= 1);
  tryUnlock('first_win', 'Potoyu Önde Geç', 'Jokey veya tahmin modunda birincilik sevinci yaşadın.', wins >= 1);
  tryUnlock('sharp_eye', 'İsabetli Güç Analizi', 'Güç Modeli ilk 3’ten en az 2 safkanı tutturdu.', summary.modelTop3HitCount >= 2);
  tryUnlock('veteran_jockey', 'Tecrübeli Jokey', 'Toplam 5 koşuyu tamamladın.', racesPlayed >= 5);
  tryUnlock('prediction_master', 'Usta Tahminci', 'Tahmin oyununda İlk 3 isabetiyle yüksek puan topladın.', summary.playMode === 'predict' && summary.pointsEarned >= 100);

  const next: GameSaveProfile = {
    ...cur,
    points,
    xp: totalXp,
    level: rankInfo.level,
    racesPlayed,
    wins,
    podiums,
    history,
    haraHorses: nextHara,
    career: nextCareer,
    achievements: [...newlyUnlocked, ...cur.achievements],
  };
  persistSaveProfile(next);
  return { profile: next, newlyUnlocked, xpGained };
}

function openGameIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_REPLAYS)) db.createObjectStore(IDB_STORE_REPLAYS);
        if (!db.objectStoreNames.contains(IDB_STORE_PHOTOS)) db.createObjectStore(IDB_STORE_PHOTOS);
        if (!db.objectStoreNames.contains(IDB_STORE_BULLETINS)) db.createObjectStore(IDB_STORE_BULLETINS);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveReplayToIdb(summaryId: string, frames: GameReplayFrame[]): Promise<void> {
  const db = await openGameIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE_REPLAYS, 'readwrite');
      tx.objectStore(IDB_STORE_REPLAYS).put(frames, summaryId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function loadReplayFromIdb(summaryId: string): Promise<GameReplayFrame[] | null> {
  const db = await openGameIdb();
  if (!db) return null;
  try {
    return await new Promise<GameReplayFrame[] | null>((resolve) => {
      const tx = db.transaction(IDB_STORE_REPLAYS, 'readonly');
      const req = tx.objectStore(IDB_STORE_REPLAYS).get(summaryId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as GameReplayFrame[]) : null);
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

export async function savePhotoFinishToIdb(summaryId: string, dataUrl: string): Promise<void> {
  const db = await openGameIdb();
  if (!db || !dataUrl) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE_PHOTOS, 'readwrite');
      tx.objectStore(IDB_STORE_PHOTOS).put(dataUrl, summaryId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function loadPhotoFinishFromIdb(summaryId: string): Promise<string | null> {
  const db = await openGameIdb();
  if (!db) return null;
  try {
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(IDB_STORE_PHOTOS, 'readonly');
      const req = tx.objectStore(IDB_STORE_PHOTOS).get(summaryId);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

export async function saveBulletinSnapshotToIdb(key: string, payload: unknown): Promise<void> {
  const db = await openGameIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE_BULLETINS, 'readwrite');
      tx.objectStore(IDB_STORE_BULLETINS).put(payload, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function clearGameMediaCache(): Promise<void> {
  const db = await openGameIdb();
  if (!db) return;
  try {
    await Promise.all(
      [IDB_STORE_REPLAYS, IDB_STORE_PHOTOS, IDB_STORE_BULLETINS].map(
        (store) =>
          new Promise<void>((resolve) => {
            const tx = db.transaction(store, 'readwrite');
            tx.objectStore(store).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          })
      )
    );
  } finally {
    db.close();
  }
}
