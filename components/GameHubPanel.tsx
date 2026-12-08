import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Calendar,
  Camera,
  ChevronRight,
  Coins,
  Compass,
  Flag,
  Flame,
  Gamepad2,
  Gift,
  History,
  Home,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Trophy,
  User,
  Zap,
} from 'lucide-react';
import { Hippodrome, Horse, Race } from '../types';
import {
  CAREER_STAGES,
  HIPPODROMES,
  HORSES,
  JOCKEYS,
  rollSeasonalWeather,
} from '../data/roster';
import { menuMusicEngine, playUiSound } from '../engine/AudioEngine';
import {
  attachReplayToHistoryEntry,
  canClaimDailyBonus,
  claimDailyBonus,
  createInitialCareerSave,
  DEFAULT_UPGRADES,
  deleteHistoryEntry,
  equipCosmeticGear,
  getHorseUpgrades,
  getUpgradeCost,
  loadCareerSave,
  loadSettings,
  purchaseCosmeticGear,
  recordRaceOutcome,
  saveCareerData,
  saveSettings,
  toggleFavoriteHistoryEntry,
} from '../engine/SaveGameManager';
import { RaceConfig } from '../engine/RaceSimulationEngine';
import {
  CareerSaveData,
  CareerStage,
  CosmeticGearItem,
  CosmeticGearSlot,
  CommentaryEvent,
  GameSettings,
  HorseProfile,
  HorseUpgradeState,
  HorseVisuals,
  JockeyProfile,
  MapRacePreferences,
  PhotoFinishEntry,
  RaceResultSummary,
  RegionalRaceDef,
  SavedRaceReplay,
  ScenarioDef,
  SeasonType,
  SurfaceType,
  TrackConditionType,
  WeatherType,
} from '../types/game';
import { CinematicIntroOverlay } from '../game/CinematicIntroOverlay';
import {
  CosmeticShopScreen,
  DailyBonusModal,
  TrophyGalleryScreen,
} from '../game/GalleryAndShopScreens';
import { PostRaceModal } from '../game/PostRaceModal';
import {
  HudSnapshot,
  RaceCanvas3D,
  RaceControllerHandle,
} from '../game/RaceCanvas3D';
import { RaceHudOverlay } from '../game/RaceHudOverlay';
import { SelectionStudioScreen } from '../game/SelectionStudioScreen';
import { Showcase3DCanvas } from '../game/Showcase3DCanvas';
import {
  CalendarScreen,
  FreeRaceScreen,
  HistoryAndRecordsScreen,
  PhotoFinishArchiveScreen,
  SettingsAndQAScreen,
  TrophiesAndScenariosScreen,
} from '../game/SubScreens';
import {
  CityCustomRaceConfig,
  TurkeyCareerMapScreen,
} from '../game/TurkeyCareerMapScreen';
import { TjkLaunchPayload, TjkLiveModeScreen } from '../game/TjkLiveModeScreen';
import { TrainingCenterScreen } from '../game/TrainingCenterScreen';

export interface GameHubPanelProps {
  hippodromes: Hippodrome[];
  selectedHippodromeIndex: number;
  selectedRaceIndex: number;
  dateStr?: string;
  onSelectHippodromeIndex?: (idx: number) => void;
  onSelectRaceIndex?: (idx: number) => void;
  onExitGameMode?: () => void;
}

type GameScreenId =
  | 'hub'
  | 'career_map'
  | 'tjk_live'
  | 'studio_horse'
  | 'studio_jockey'
  | 'studio_stable'
  | 'training'
  | 'shop'
  | 'gallery'
  | 'calendar'
  | 'trophies'
  | 'scenarios'
  | 'history'
  | 'photofinish'
  | 'free_race'
  | 'settings'
  | 'race';

const REPLAY_DB_NAME = 'hipodrom_legends_replays_v1';
const REPLAY_STORE_NAME = 'replays';

function openReplayDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(REPLAY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(REPLAY_STORE_NAME)) {
        db.createObjectStore(REPLAY_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveReplayToIdb(replay: SavedRaceReplay): Promise<void> {
  const db = await openReplayDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE_NAME, 'readwrite');
    tx.objectStore(REPLAY_STORE_NAME).put(replay);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadReplayFromIdb(id: string): Promise<SavedRaceReplay | null> {
  const db = await openReplayDb();
  const res = await new Promise<SavedRaceReplay | null>((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE_NAME, 'readonly');
    const req = tx.objectStore(REPLAY_STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as SavedRaceReplay | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return res;
}

async function deleteReplayFromIdb(id: string): Promise<void> {
  try {
    const db = await openReplayDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REPLAY_STORE_NAME, 'readwrite');
      tx.objectStore(REPLAY_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore cleanup error
  }
}

function normalizeIsoDateStr(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }
  return undefined;
}

function resolveOfficialWeatherForRace(
  hippoId: string,
  season: SeasonType,
  weatherOverride: WeatherType | 'official',
  fallback: WeatherType
): WeatherType {
  if (weatherOverride !== 'official') return weatherOverride;
  const hippoCfg = HIPPODROMES.find((h) => h.id === hippoId) ?? HIPPODROMES[0];
  return rollSeasonalWeather(hippoCfg, season, Date.now() % 10000).weather ?? fallback;
}

function stableHashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function normalizeTrText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function findGameHippoForBulletin(hippo: Hippodrome) {
  const hay = normalizeTrText(`${hippo.key} ${hippo.city} ${hippo.name}`);
  const match = HIPPODROMES.find((cfg) => {
    const cityNorm = normalizeTrText(cfg.city);
    const idNorm = normalizeTrText(cfg.id);
    return hay.includes(cityNorm) || hay.includes(idNorm);
  });
  return match ?? HIPPODROMES[0];
}

function mapBulletinSurface(race: Race): SurfaceType {
  const s = `${race.surface || ''} ${race.surfaceLabel || ''}`.toLocaleUpperCase('tr-TR');
  if (s.includes('ÇİM') || s.includes('CIM')) return 'turf';
  if (s.includes('SENTETİK') || s.includes('SENTETIK')) return 'synthetic';
  return 'dirt';
}

function mapBulletinWeather(hippo: Hippodrome): WeatherType {
  const txt = normalizeTrText(
    `${hippo.weather?.text || ''} ${hippo.weather?.hourly?.surfaceModifier || ''}`
  );
  if (txt.includes('saganak') || (txt.includes('yagmur') && txt.includes('agir'))) {
    return 'heavy_rain';
  }
  if (txt.includes('yagmur') || txt.includes('yagis')) return 'light_rain';
  if (txt.includes('sis')) return 'foggy';
  if (txt.includes('ruzgar') || txt.includes('firtina')) return 'windy';
  if (txt.includes('bulut') || txt.includes('kapali')) return 'overcast';
  if (hippo.weather?.isNight) return 'night';
  return 'sunny';
}

function mapBulletinTrackCondition(hippo: Hippodrome, surface: SurfaceType): TrackConditionType {
  const condStr = normalizeTrText(
    `${surface === 'turf' ? hippo.weather?.turfCondition || '' : hippo.weather?.dirtCondition || ''} ${
      hippo.weather?.text || ''
    }`
  );
  if (condStr.includes('agir') || condStr.includes('camur')) return 'agir';
  if (condStr.includes('islak') || condStr.includes('sulu')) return 'islak';
  if (condStr.includes('nemli') || condStr.includes('yumusak')) return 'nemli';
  return 'iyi';
}

function mapBulletinCoatVisuals(coatColor: Horse['coatColor'], seed: number): HorseVisuals {
  if (coatColor === 'al') {
    return {
      coat: 'al',
      coatHex: '#8d3b1b',
      secondaryCoatHex: '#5c220c',
      maneHex: '#632810',
      muzzleHex: '#4b1c0a',
      hasBlaze: seed % 3 === 0,
      socks: [seed % 2 === 0, seed % 4 === 0, false, seed % 3 === 0],
      dappleIntensity: 0.08,
    };
  }
  if (coatColor === 'kır') {
    return {
      coat: 'kir',
      coatHex: '#cbd5e1',
      secondaryCoatHex: '#94a3b8',
      maneHex: '#e2e8f0',
      muzzleHex: '#64748b',
      hasBlaze: false,
      socks: [false, false, false, false],
      dappleIntensity: 0.35,
    };
  }
  if (coatColor === 'yağız') {
    return {
      coat: 'yagiz',
      coatHex: '#1f1a18',
      secondaryCoatHex: '#0f0d0c',
      maneHex: '#0a0908',
      muzzleHex: '#120f0e',
      hasBlaze: seed % 4 === 0,
      socks: [seed % 3 === 0, false, seed % 5 === 0, false],
      dappleIntensity: 0.04,
    };
  }
  if (coatColor === 'yağız-doru') {
    return {
      coat: 'doru',
      coatHex: '#3f1e12',
      secondaryCoatHex: '#241008',
      maneHex: '#110d0b',
      muzzleHex: '#1a0c07',
      hasBlaze: seed % 3 === 1,
      socks: [false, seed % 2 === 0, false, seed % 3 === 0],
      dappleIntensity: 0.06,
    };
  }
  return {
    coat: 'doru',
    coatHex: '#6a2f16',
    secondaryCoatHex: '#3f1a0a',
    maneHex: '#14100e',
    muzzleHex: '#27120a',
    hasBlaze: seed % 2 === 0,
    socks: [seed % 2 === 0, seed % 3 === 0, false, seed % 4 === 0],
    dappleIntensity: 0.08,
  };
}

const SILK_PALETTE: Array<[string, string, string]> = [
  ['#ef4444', '#fef08a', '#b91c1c'],
  ['#0ea5e9', '#ffffff', '#0369a1'],
  ['#10b981', '#fef08a', '#047857'],
  ['#f59e0b', '#0f172a', '#b45309'],
  ['#8b5cf6', '#fde047', '#5b21b6'],
  ['#ec4899', '#ffffff', '#be185d'],
  ['#14b8a6', '#0f172a', '#0f766e'],
  ['#f97316', '#f8fafc', '#c2410c'],
  ['#3b82f6', '#fde047', '#1d4ed8'],
  ['#eab308', '#1e293b', '#a16207'],
];

function mapBulletinHorseToProfile(
  horse: Horse,
  raceSurface: SurfaceType,
  raceDistance: number
): HorseProfile {
  const h = stableHashStr(`${horse.id}_${horse.name}`);
  const power = Math.max(
    30,
    Math.min(98, Math.round(horse.predictionScore || horse.scoreBreakdown?.safGucScore || 58))
  );
  const baseStat = Math.max(58, Math.min(97, Math.round(58 + (power - 30) * 0.56)));
  const isArabian = horse.breed === 'Arap';
  const rs = horse.scoreBreakdown?.runningStyle;
  const style: HorseProfile['style'] =
    rs === 'Kaçak'
      ? 'front_runner'
      : rs === 'Sprinter'
        ? 'closer'
        : rs === 'Takipçi'
          ? 'stalker'
          : 'balanced';

  return {
    id: `bul_h_${horse.id}`,
    name: horse.name,
    title: `${horse.breed || 'Safkan'} · #${horse.startNumber} · ${horse.age || ''}`.trim(),
    style,
    idealRankRange: style === 'front_runner' ? [1, 3] : style === 'closer' ? [6, 10] : [3, 6],
    preferredDistances: [Math.max(1000, raceDistance - 300), raceDistance + 300],
    preferredSurfaces: [raceSurface],
    strengths: [`Son 6: ${horse.lastSixClean || '-'} · AGF %${horse.agfPercentage.toFixed(1)}`],
    weaknesses: [`Siklet: ${horse.weight.toFixed(1)} kg · Kulvar ${horse.startGate || horse.startNumber}`],
    bio: `${horse.father || '-'} - ${horse.mother || '-'} orijinli ${horse.name}.`,
    careerHighlights: [`Ganyan: ${horse.ganyan > 0 ? horse.ganyan.toFixed(2) : '-'}`, `Model: ${power}p`],
    stats: {
      speed: Math.round((baseStat + (isArabian ? -2 : 2) + (style === 'front_runner' ? 2 : 0)) * 10) / 10,
      stamina: Math.round((baseStat + (isArabian ? 4 : 0) + (style === 'closer' ? 3 : 0)) * 10) / 10,
      sprint: Math.round((baseStat + (style === 'closer' ? 4 : 1)) * 10) / 10,
      acceleration: Math.round((baseStat + (style === 'front_runner' ? 4 : 0)) * 10) / 10,
      cornering: Math.round((80 + (h % 14)) * 10) / 10,
      wetTrack: Math.round((78 + ((h >> 3) % 16)) * 10) / 10,
    },
    traits: {
      startReaction: Math.round(78 + (h % 18)),
      rhythmSkill: Math.round(80 + ((h >> 2) % 16)),
      jockeySync: Math.round(82 + ((h >> 4) % 14)),
      competitiveness: Math.round(82 + (power / 100) * 16),
      crowdComposure: Math.round(80 + ((h >> 5) % 15)),
      finalStretch: Math.round(78 + (power / 100) * 20),
      sprintRecovery: Math.round(80 + ((h >> 6) % 15)),
      speedRetention: Math.round(80 + (power / 100) * 16),
    },
    morphology: {
      breed: isArabian ? 'arap' : 'ingiliz',
      bodyLength: isArabian ? 0.96 : 1.03,
      neckLength: isArabian ? 0.98 : 1.04,
      muscleBulk: isArabian ? 0.96 : 1.01,
      legLength: isArabian ? 0.96 : 1.04,
      strideFrequencyBias: isArabian ? 1.04 : 0.99,
    },
    visuals: mapBulletinCoatVisuals(horse.coatColor, h),
  };
}

function mapBulletinJockeyToProfile(horse: Horse, index: number): JockeyProfile {
  const h = stableHashStr(`${horse.jockey}_${horse.id}`);
  const template = JOCKEYS[h % JOCKEYS.length] ?? JOCKEYS[0];
  const palette = SILK_PALETTE[(index + h) % SILK_PALETTE.length];
  const patterns: JockeyProfile['silkPattern'][] = ['sash', 'stripes', 'diamond', 'stars', 'halves'];
  return {
    ...template,
    id: `bul_j_${horse.id}`,
    name: horse.jockey || template.name,
    nickname: `Start #${horse.startNumber}`,
    silkPrimary: palette[0],
    silkSecondary: palette[1],
    helmetColor: palette[2],
    sleeveColor: palette[0],
    sleeveSecondary: palette[1],
    silkPattern: patterns[h % patterns.length],
    specialtyLabel: 'Bülten Resmi Binek',
    description: `${horse.jockey || 'Jokey'} · ${horse.trainer || 'Eküri'}`,
  };
}

function createEmptyHudSnapshot(raceConfig?: RaceConfig): HudSnapshot {
  return {
    phase: 'countdown',
    countdownSec: 3,
    cooldownRemainingSec: 0,
    raceTimeSec: 0,
    rank: 1,
    totalRunners: raceConfig?.customField?.length ?? (raceConfig ? raceConfig.opponentCount + 1 : 10),
    speedKmh: 0,
    remainingMeters: raceConfig?.distanceMeters ?? 1600,
    distanceMeters: raceConfig?.distanceMeters ?? 1600,
    gapToLeaderSec: 0,
    stamina: 100,
    harmony: 100,
    rhythmProgress: 0,
    rhythmLastQuality: 'none',
    rhythmStreak: 0,
    rhythmAttempts: 0,
    sprintCharges: 3,
    sprintRegenFrac: 0,
    isSprinting: false,
    whipSide: 'right',
    sameSideWhipWarn: false,
    tiredDriftDir: 0,
    specialFinalAvailable: false,
    draftingActive: false,
    blockedAhead: false,
    curvature: 0,
    laneAdvice: null,
    cameraMode: 'follow',
    minimapOutline: [],
    runners: [],
    replayProgressFrac: 0,
    isSlowMoReplay: false,
    replayPaused: false,
    replaySpeed: 0.65,
    replayScope: 'last100m',
    replayFocus: 'player',
    startGate: {
      cursor: 0.5,
      locked: false,
      quality: 'none',
      lockedCursor: 0.5,
      feedbackTimer: 0,
    },
    postFinishReady: false,
    contactSide: null,
    contactFlash: 0,
  };
}

export const GameHubPanel: React.FC<GameHubPanelProps> = ({
  hippodromes,
  selectedHippodromeIndex,
  selectedRaceIndex,
  dateStr,
  onSelectHippodromeIndex,
  onSelectRaceIndex,
  onExitGameMode,
}) => {
  const [save, setSave] = useState<CareerSaveData>(
    () => loadCareerSave() ?? createInitialCareerSave()
  );
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [showIntro, setShowIntro] = useState<boolean>(true);
  const [screen, setScreen] = useState<GameScreenId>('hub');
  const [dailyBonusOpen, setDailyBonusOpen] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // TJK Live deep-link context from Bulletin bridge
  const [tjkInitialContext, setTjkInitialContext] = useState<{
    dateStr?: string;
    hippoKey?: string;
    raceNo?: number;
  } | null>(null);

  // Active 3D race / replay runtime state
  const [activeRaceConfig, setActiveRaceConfig] = useState<RaceConfig | null>(null);
  const [activeSavedReplay, setActiveSavedReplay] = useState<SavedRaceReplay | null>(null);
  const [raceRunKey, setRaceRunKey] = useState<number>(0);
  const [hud, setHud] = useState<HudSnapshot>(() => createEmptyHudSnapshot());
  const [commentary, setCommentary] = useState<CommentaryEvent | null>(null);
  const [paused, setPaused] = useState<boolean>(false);
  const [raceResult, setRaceResult] = useState<{
    summary: RaceResultSummary;
    photoEntry: PhotoFinishEntry;
  } | null>(null);
  const [postModalHidden, setPostModalHidden] = useState<boolean>(false);
  const [replaySavedForCurrent, setReplaySavedForCurrent] = useState<boolean>(false);
  const [isTutorialRace, setIsTutorialRace] = useState<boolean>(false);
  const [tutorialStep, setTutorialStep] = useState<string | null>(null);

  const controllerRef = useRef<RaceControllerHandle | null>(null);
  const lastLaunchCtxRef = useRef<{
    scenarioId?: string;
    lastHistoryId?: string;
    backToTjkOnFinish?: boolean;
  }>({});

  const activeHorse = useMemo(
    () => HORSES.find((h) => h.id === save.selectedHorseId) ?? HORSES[0],
    [save.selectedHorseId]
  );
  const activeJockey = useMemo(
    () => JOCKEYS.find((j) => j.id === save.selectedJockeyId) ?? JOCKEYS[0],
    [save.selectedJockeyId]
  );
  const nextCareerStage = useMemo(
    () =>
      CAREER_STAGES.find((s) => s.level === save.highestUnlockedStage) ??
      CAREER_STAGES[CAREER_STAGES.length - 1],
    [save.highestUnlockedStage]
  );

  // Local fallback selection state if parent callbacks are omitted
  const [localHippoIdx, setLocalHippoIdx] = useState<number>(selectedHippodromeIndex);
  const [localRaceIdx, setLocalRaceIdx] = useState<number>(selectedRaceIndex);
  const [selectedBulletinHorseId, setSelectedBulletinHorseId] = useState<string | null>(null);

  useEffect(() => {
    setLocalHippoIdx(selectedHippodromeIndex);
  }, [selectedHippodromeIndex]);

  useEffect(() => {
    setLocalRaceIdx(selectedRaceIndex);
  }, [selectedRaceIndex]);

  const effectiveHippoIdx = onSelectHippodromeIndex ? selectedHippodromeIndex : localHippoIdx;
  const effectiveRaceIdx = onSelectRaceIndex ? selectedRaceIndex : localRaceIdx;

  const handleSelectBulletinHippo = useCallback(
    (idx: number) => {
      playUiSound('nav', settings.masterVolume, false);
      setLocalHippoIdx(idx);
      setLocalRaceIdx(0);
      setSelectedBulletinHorseId(null);
      if (onSelectHippodromeIndex) onSelectHippodromeIndex(idx);
      if (onSelectRaceIndex) onSelectRaceIndex(0);
    },
    [settings.masterVolume, onSelectHippodromeIndex, onSelectRaceIndex]
  );

  const handleSelectBulletinRace = useCallback(
    (idx: number) => {
      playUiSound('nav', settings.masterVolume, false);
      setLocalRaceIdx(idx);
      setSelectedBulletinHorseId(null);
      if (onSelectRaceIndex) onSelectRaceIndex(idx);
    },
    [settings.masterVolume, onSelectRaceIndex]
  );

  // Current bulletin hippodrome, race & active horses
  const bulletinHippo = hippodromes[effectiveHippoIdx] ?? hippodromes[0] ?? null;
  const bulletinRace =
    bulletinHippo?.races?.[effectiveRaceIdx] ?? bulletinHippo?.races?.[0] ?? null;
  const activeBulletinHorses = useMemo(
    () => (bulletinRace?.horses ?? []).filter((h) => !h.scratched),
    [bulletinRace]
  );
  const selectedBulletinHorse = useMemo(() => {
    if (activeBulletinHorses.length === 0) return null;
    if (selectedBulletinHorseId) {
      const found = activeBulletinHorses.find((h) => h.id === selectedBulletinHorseId);
      if (found) return found;
    }
    return [...activeBulletinHorses].sort(
      (a, b) => (b.predictionScore || 0) - (a.predictionScore || 0)
    )[0];
  }, [activeBulletinHorses, selectedBulletinHorseId]);

  // Sync menu music engine mood with active game screen
  useEffect(() => {
    const inRace = screen === 'race';
    const mood: 'intro' | 'title' | 'hub' | 'map' | 'stable' | 'training' | 'results' =
      showIntro
        ? 'intro'
        : raceResult && !postModalHidden
          ? 'results'
          : screen === 'career_map' || screen === 'calendar' || screen === 'tjk_live'
            ? 'map'
            : screen === 'studio_horse' ||
                screen === 'studio_jockey' ||
                screen === 'studio_stable' ||
                screen === 'shop'
              ? 'stable'
              : screen === 'training'
                ? 'training'
                : 'hub';

    menuMusicEngine.setState(
      settings.masterVolume > 0.02 && (!inRace || Boolean(raceResult && !postModalHidden)),
      settings.masterVolume,
      mood
    );
  }, [screen, showIntro, settings.masterVolume, raceResult, postModalHidden]);

  // Stop game menu music if user leaves Game tab
  useEffect(() => {
    return () => {
      menuMusicEngine.setState(false, 0);
    };
  }, []);

  // Auto-dismiss transient toast notice
  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  const navigate = useCallback((next: GameScreenId) => {
    playUiSound('nav', settings.masterVolume, false);
    setScreen(next);
  }, [settings.masterVolume]);

  const launchRaceConfig = useCallback(
    (
      config: RaceConfig,
      opts?: { tutorial?: boolean; scenarioId?: string; fromTjk?: boolean }
    ) => {
      playUiSound('confirm', settings.masterVolume, false);
      lastLaunchCtxRef.current = {
        scenarioId: opts?.scenarioId,
        backToTjkOnFinish: Boolean(opts?.fromTjk),
      };
      setActiveSavedReplay(null);
      setActiveRaceConfig(config);
      setHud(createEmptyHudSnapshot(config));
      setCommentary(null);
      setPaused(false);
      setRaceResult(null);
      setPostModalHidden(false);
      setReplaySavedForCurrent(false);
      setIsTutorialRace(Boolean(opts?.tutorial));
      setTutorialStep(
        opts?.tutorial
          ? 'START KAPISI: Işık yeşile dönerken dokun / SPACE ile çıkış yap!'
          : null
      );
      setRaceRunKey((k) => k + 1);
      setScreen('race');
    },
    [settings.masterVolume]
  );

  // Career Stage launcher
  const handleStartCareerStage = useCallback(
    (stage: CareerStage, prefs?: MapRacePreferences) => {
      const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
      const horseUpgrades = getHorseUpgrades(save, activeHorse.id);
      const season = prefs?.season ?? 'ilkbahar';
      const weather = prefs
        ? resolveOfficialWeatherForRace(hippo.id, season, prefs.weatherOverride, stage.weather)
        : stage.weather;
      const existingRec =
        save.trackRecords[`${hippo.id}_${stage.distanceMeters}_${stage.surface}`]?.bestTimeSec ?? null;

      launchRaceConfig({
        mode: 'career',
        raceName: stage.raceName,
        hippodrome: hippo,
        distanceMeters: stage.distanceMeters,
        surface: stage.surface,
        weather,
        trackCondition: prefs?.trackCondition ?? 'iyi',
        season,
        playerHorse: activeHorse,
        playerJockey: activeJockey,
        playerUpgrades: horseUpgrades,
        playerEquippedGear: save.equippedGear,
        opponentCount: 9,
        aiDifficulty: stage.aiDifficulty,
        stage,
        careerStageLevel: stage.level,
        playerCareerTier: stage.level,
        existingRecordSec: existingRec,
        alreadyWonTrophy: Boolean(save.clearedStages[stage.level]?.trophyWon),
        preferredGateZone: prefs?.gatePreference ?? 'auto',
        stakesTier: prefs?.stakesTier ?? 'standard',
        tacticalBriefing: prefs?.tacticalBriefing ?? 'balanced',
        rewardMultiplier: prefs?.rewardMultiplier ?? 1,
        jockeyRatingBefore: save.jockeyRating ?? 500,
      });
    },
    [save, activeHorse, activeJockey, launchRaceConfig]
  );

  // Regional Race launcher
  const handleStartRegionalRace = useCallback(
    (race: RegionalRaceDef, prefs: MapRacePreferences) => {
      const hippo = HIPPODROMES.find((h) => h.id === race.hippodromeId) ?? HIPPODROMES[0];
      const horseUpgrades = getHorseUpgrades(save, activeHorse.id);
      const weather = resolveOfficialWeatherForRace(
        hippo.id,
        prefs.season,
        prefs.weatherOverride,
        race.weather
      );
      const existingRec =
        save.trackRecords[`${hippo.id}_${race.distanceMeters}_${race.surface}`]?.bestTimeSec ?? null;

      launchRaceConfig({
        mode: 'career',
        raceName: race.raceName,
        hippodrome: hippo,
        distanceMeters: race.distanceMeters,
        surface: race.surface,
        weather,
        trackCondition: prefs.trackCondition,
        season: prefs.season,
        playerHorse: activeHorse,
        playerJockey: activeJockey,
        playerUpgrades: horseUpgrades,
        playerEquippedGear: save.equippedGear,
        opponentCount: 9,
        aiDifficulty: race.aiDifficulty,
        playerCareerTier: race.tier,
        existingRecordSec: existingRec,
        preferredGateZone: prefs.gatePreference,
        stakesTier: prefs.stakesTier,
        tacticalBriefing: prefs.tacticalBriefing,
        rewardMultiplier: prefs.rewardMultiplier,
        regionalRace: {
          hippodromeId: race.hippodromeId,
          tier: race.tier,
          rewardTokens: race.rewardTokens,
          rewardXp: race.rewardXp,
          trophyTitle: race.trophyTitle,
        },
        jockeyRatingBefore: save.jockeyRating ?? 500,
      });
    },
    [save, activeHorse, activeJockey, launchRaceConfig]
  );

  // City Custom Race launcher from Turkey Career Map
  const handleStartCityRace = useCallback(
    (cfg: CityCustomRaceConfig) => {
      const hippo = HIPPODROMES.find((h) => h.id === cfg.hippodromeId) ?? HIPPODROMES[0];
      const horseUpgrades = getHorseUpgrades(save, activeHorse.id);
      const existingRec =
        save.trackRecords[`${hippo.id}_${cfg.distanceMeters}_${cfg.surface}`]?.bestTimeSec ?? null;

      launchRaceConfig({
        mode: 'free',
        raceName: cfg.raceName,
        hippodrome: hippo,
        distanceMeters: cfg.distanceMeters,
        surface: cfg.surface,
        weather: cfg.weather,
        trackCondition: cfg.preferences.trackCondition,
        season: cfg.preferences.season,
        playerHorse: activeHorse,
        playerJockey: activeJockey,
        playerUpgrades: horseUpgrades,
        playerEquippedGear: save.equippedGear,
        opponentCount: 9,
        aiDifficulty: cfg.difficulty,
        existingRecordSec: existingRec,
        preferredGateZone: cfg.preferences.gatePreference,
        stakesTier: cfg.preferences.stakesTier,
        tacticalBriefing: cfg.preferences.tacticalBriefing,
        rewardMultiplier: cfg.preferences.rewardMultiplier,
        jockeyRatingBefore: save.jockeyRating ?? 500,
      });
    },
    [save, activeHorse, activeJockey, launchRaceConfig]
  );

  // Free Race launcher
  const handleStartFreeRace = useCallback(
    (cfg: {
      hippodromeId: string;
      surface: SurfaceType;
      distanceMeters: number;
      weather: WeatherType;
      trackCondition?: TrackConditionType;
      season?: SeasonType;
      opponentCount: number;
      difficulty: number;
      horseId: string;
      jockeyId: string;
    }) => {
      const hippo = HIPPODROMES.find((h) => h.id === cfg.hippodromeId) ?? HIPPODROMES[0];
      const horse = HORSES.find((h) => h.id === cfg.horseId) ?? activeHorse;
      const jockey = JOCKEYS.find((j) => j.id === cfg.jockeyId) ?? activeJockey;
      const horseUpgrades = getHorseUpgrades(save, horse.id);
      const existingRec =
        save.trackRecords[`${hippo.id}_${cfg.distanceMeters}_${cfg.surface}`]?.bestTimeSec ?? null;

      launchRaceConfig({
        mode: 'free',
        raceName: `${hippo.city} Serbest Koşu`,
        hippodrome: hippo,
        distanceMeters: cfg.distanceMeters,
        surface: cfg.surface,
        weather: cfg.weather,
        trackCondition: cfg.trackCondition ?? 'iyi',
        season: cfg.season ?? 'ilkbahar',
        playerHorse: horse,
        playerJockey: jockey,
        playerUpgrades: horseUpgrades,
        playerEquippedGear: save.equippedGear,
        opponentCount: cfg.opponentCount,
        aiDifficulty: cfg.difficulty,
        existingRecordSec: existingRec,
        jockeyRatingBefore: save.jockeyRating ?? 500,
      });
    },
    [save, activeHorse, activeJockey, launchRaceConfig]
  );

  // Scenario Race launcher
  const handleStartScenario = useCallback(
    (sc: ScenarioDef) => {
      const hippo = HIPPODROMES.find((h) => h.id === sc.hippodromeId) ?? HIPPODROMES[0];
      const horseUpgrades = getHorseUpgrades(save, activeHorse.id);
      launchRaceConfig(
        {
          mode: 'scenario',
          raceName: sc.title,
          hippodrome: hippo,
          distanceMeters: sc.distanceMeters,
          surface: sc.surface,
          weather: sc.weather,
          playerHorse: activeHorse,
          playerJockey: activeJockey,
          playerUpgrades: horseUpgrades,
          playerEquippedGear: save.equippedGear,
          opponentCount: 9,
          aiDifficulty: sc.aiDifficulty,
          badStartHandicap: sc.badStartHandicap,
          jockeyRatingBefore: save.jockeyRating ?? 500,
        },
        { scenarioId: sc.id }
      );
    },
    [save, activeHorse, activeJockey, launchRaceConfig]
  );

  // TJK Live Mode launcher
  const handleStartTjkRace = useCallback(
    (payload: TjkLaunchPayload) => {
      const hippo =
        HIPPODROMES.find((h) => h.id === payload.program.gameHippoId) ?? HIPPODROMES[0];
      const customField = payload.race.runners.map((r) => ({
        horse: r.gameHorse,
        jockey: r.gameJockey,
        gate: Math.max(0, (r.horse.startBox || r.horse.no) - 1),
        saddleNumber: r.horse.no,
        algoPower: r.power,
        winProb: r.pFinal,
        algoStyle: r.style,
        volatility: r.volatility,
        isPlayer: r.horse.no === payload.runner.horse.no,
      }));

      launchRaceConfig(
        {
          mode: 'tjk_live',
          raceName: `${payload.program.name} ${payload.race.no}. Koşu`,
          hippodrome: hippo,
          distanceMeters: payload.race.distanceMeters,
          surface: payload.race.surface,
          weather: payload.race.weather,
          trackCondition: payload.race.trackCondition ?? 'iyi',
          playerHorse: payload.runner.gameHorse,
          playerJockey: payload.runner.gameJockey,
          playerEquippedGear: save.equippedGear,
          opponentCount: Math.max(1, customField.length - 1),
          aiDifficulty: 0.84,
          customField,
          jockeyRatingBefore: save.jockeyRating ?? 500,
          tjkMeta: {
            dateStr: payload.dateStr,
            hippoKey: payload.program.key,
            hippoName: payload.program.name,
            race: payload.race,
            playerRunner: payload.runner,
            isRandomPick: payload.isRandomPick,
            prevTjkState: save.tjkState,
          },
        },
        { fromTjk: true }
      );
    },
    [save.equippedGear, save.jockeyRating, save.tjkState, launchRaceConfig]
  );

  // Interactive Tutorial Race launcher
  const handleStartTutorialRace = useCallback(() => {
    const hippo = HIPPODROMES[0];
    launchRaceConfig(
      {
        mode: 'free',
        raceName: 'İnteraktif Eğitim Koşusu',
        hippodrome: hippo,
        distanceMeters: 1200,
        surface: 'turf',
        weather: 'sunny',
        playerHorse: activeHorse,
        playerJockey: activeJockey,
        playerUpgrades: getHorseUpgrades(save, activeHorse.id),
        playerEquippedGear: save.equippedGear,
        opponentCount: 5,
        aiDifficulty: 0.48,
        jockeyRatingBefore: save.jockeyRating ?? 500,
      },
      { tutorial: true }
    );
  }, [activeHorse, activeJockey, save, launchRaceConfig]);

  // Dynamic Tutorial Coach Overlay Updater
  const handleTutorialHook = useCallback(
    (snap: HudSnapshot) => {
      if (!isTutorialRace) return;
      if (snap.phase === 'countdown') {
        setTutorialStep(
          snap.startGate.locked
            ? 'HARİKA ÇIKIŞ! Kapıların açılmasını bekle...'
            : 'START KAPISI: SPACE veya yeşil ÇIKIŞ tuşuyla kapı çıkış zamanlaması yap!'
        );
      } else if (snap.phase === 'racing') {
        if (snap.remainingMeters > 750) {
          setTutorialStep(
            'KULVAR & RİTİM: A/D veya sol joystick ile kulvar seç · SPACE ile ritim yakala!'
          );
        } else if (snap.remainingMeters > 350) {
          setTutorialStep(
            'DAYANIKLILIK & HAVA KORİDORU: Rüzgar koridorunda enerji biriktir (S = Tempo Tut)'
          );
        } else {
          setTutorialStep(
            'SON 350m FİNİŞ ATAĞI: SHIFT veya sağ/sol kırbaç tuşlarıyla sprint patlat!'
          );
        }
      } else {
        setTutorialStep(null);
      }
    },
    [isTutorialRace]
  );

  // Race Finish Persistence
  const handleRaceFinished = useCallback(
    (summary: RaceResultSummary, photoEntry: PhotoFinishEntry, victorySnapshotUrl?: string) => {
      setRaceResult({ summary, photoEntry });
      setPostModalHidden(false);
      setTutorialStep(null);

      // Don't overwrite career records if replaying an archived video
      if (activeSavedReplay) return;

      if (activeRaceConfig) {
        const nextSave = recordRaceOutcome(save, {
          mode: activeRaceConfig.mode,
          stageLevel: activeRaceConfig.careerStageLevel,
          regionalRace: activeRaceConfig.regionalRace
            ? {
                hippodromeId: activeRaceConfig.regionalRace.hippodromeId,
                tier: activeRaceConfig.regionalRace.tier,
              }
            : undefined,
          hippodromeId: activeRaceConfig.hippodrome.id,
          horseId: activeRaceConfig.playerHorse.id,
          horseName: activeRaceConfig.playerHorse.name,
          jockeyId: activeRaceConfig.playerJockey.id,
          jockeyName: activeRaceConfig.playerJockey.name,
          summary,
          photoEntry,
          victorySnapshotUrl,
          scenarioId: lastLaunchCtxRef.current.scenarioId,
        });
        lastLaunchCtxRef.current.lastHistoryId = nextSave.raceHistory[0]?.id;
        setSave(nextSave);
      }
    },
    [activeSavedReplay, activeRaceConfig, save]
  );

  // Save Last 10s Replay to IndexedDB
  const handleSaveReplay10s = useCallback(async () => {
    const replay = controllerRef.current?.buildLast10SecReplay();
    if (!replay) return false;
    try {
      await saveReplayToIdb(replay);
      const histId = lastLaunchCtxRef.current.lastHistoryId;
      if (histId) {
        setSave((prev) => attachReplayToHistoryEntry(prev, histId, replay.id));
      }
      setReplaySavedForCurrent(true);
      setStatusNotice('Son 10 saniye tekrarı arşivlendi.');
      return true;
    } catch {
      return false;
    }
  }, []);

  // Load & Play Saved Replay from History
  const handlePlaySavedReplay = useCallback(
    async (replayId: string) => {
      try {
        const replay = await loadReplayFromIdb(replayId);
        if (!replay) {
          setStatusNotice('Bu yarışın tekrar kaydı bulunamadı.');
          return;
        }
        playUiSound('confirm', settings.masterVolume, false);
        setActiveRaceConfig(null);
        setActiveSavedReplay(replay);
        setHud({
          ...createEmptyHudSnapshot(),
          phase: 'replay',
          isSavedReplay: true,
          distanceMeters: replay.distanceMeters,
          remainingMeters: 0,
        });
        setCommentary(null);
        setPaused(false);
        setRaceResult(null);
        setPostModalHidden(false);
        setIsTutorialRace(false);
        setTutorialStep(null);
        setRaceRunKey((k) => k + 1);
        setScreen('race');
      } catch {
        setStatusNotice('Tekrar yüklenirken hata oluştu.');
      }
    },
    [settings.masterVolume]
  );

  // Team Selection & Upgrades
  const handleSelectHorse = useCallback(
    (horseId: string) => {
      setSave((prev) => {
        const next = { ...prev, selectedHorseId: horseId };
        saveCareerData(next);
        return next;
      });
      setStatusNotice('Aktif safkan güncellendi.');
    },
    []
  );

  const handleSelectJockey = useCallback(
    (jockeyId: string) => {
      setSave((prev) => {
        const next = { ...prev, selectedJockeyId: jockeyId };
        saveCareerData(next);
        return next;
      });
      setStatusNotice('Aktif jokey güncellendi.');
    },
    []
  );

  const handleSelectTeam = useCallback((horseId: string, jockeyId: string) => {
    setSave((prev) => {
      const next = { ...prev, selectedHorseId: horseId, selectedJockeyId: jockeyId };
      saveCareerData(next);
      return next;
    });
    setStatusNotice('Eküri kombinasyonu kaydedildi.');
  }, []);

  const handleUpgradeStat = useCallback((horseId: string, stat: keyof HorseUpgradeState) => {
    setSave((prev) => {
      const curUpgrades = prev.horseUpgrades[horseId] ?? { ...DEFAULT_UPGRADES };
      const curLevel = curUpgrades[stat] ?? 0;
      const cost = getUpgradeCost(curLevel);
      if (curLevel >= 10 || prev.skillPoints < cost) return prev;
      const next: CareerSaveData = {
        ...prev,
        skillPoints: prev.skillPoints - cost,
        horseUpgrades: {
          ...prev.horseUpgrades,
          [horseId]: {
            ...curUpgrades,
            [stat]: curLevel + 1,
          },
        },
      };
      saveCareerData(next);
      return next;
    });
  }, []);

  const handleGrantTrainingReward = useCallback(
    (stat: keyof HorseUpgradeState, xpEarned: number) => {
      setSave((prev) => {
        const hid = prev.selectedHorseId;
        const curUp = prev.horseUpgrades[hid] ?? { ...DEFAULT_UPGRADES };
        const curLvl = curUp[stat] ?? 0;
        const bonusPoint = xpEarned >= 85 && curLvl < 10 ? 1 : 0;
        const prevRec = prev.horseRecords[hid] ?? {
          races: 0,
          wins: 0,
          podiums: 0,
          topSpeedKmh: 0,
          lastRank: null,
          trainingCount: 0,
        };
        const next: CareerSaveData = {
          ...prev,
          xp: prev.xp + xpEarned,
          skillPoints: prev.skillPoints + (xpEarned >= 70 ? 1 : 0),
          horseUpgrades: bonusPoint
            ? {
                ...prev.horseUpgrades,
                [hid]: { ...curUp, [stat]: Math.min(10, curLvl + 1) },
              }
            : prev.horseUpgrades,
          horseRecords: {
            ...prev.horseRecords,
            [hid]: { ...prevRec, trainingCount: prevRec.trainingCount + 1 },
          },
        };
        saveCareerData(next);
        return next;
      });
      setStatusNotice(`İdman tamamlandı: +${xpEarned} XP kazanıldı!`);
    },
    []
  );

  // Shop & Daily Bonus Handlers
  const handleClaimDailyBonus = useCallback(() => {
    const res = claimDailyBonus(save);
    if (res.claimed) {
      setSave(res.save);
      setStatusNotice(`Gün ${res.dayIndex} ödülü: +${res.rewardTokens} Jeton alındı!`);
    }
    return {
      rewardTokens: res.rewardTokens,
      dayIndex: res.dayIndex,
      claimed: res.claimed,
    };
  }, [save]);

  const handlePurchaseGear = useCallback(
    (item: CosmeticGearItem) => {
      const res = purchaseCosmeticGear(save, item);
      if (res.success) {
        setSave(res.save);
        setStatusNotice(`${item.name} satın alındı ve kuşanıldı.`);
      } else {
        setStatusNotice('Yeterli Bahis Jetonu yok.');
      }
    },
    [save]
  );

  const handleEquipGear = useCallback(
    (slot: CosmeticGearSlot, itemId: string | null) => {
      setSave((prev) => equipCosmeticGear(prev, slot, itemId));
    },
    []
  );

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleOpenCurrentBulletinRaceInTjkLive = useCallback(() => {
    const isoDate = normalizeIsoDateStr(dateStr);
    setTjkInitialContext({
      dateStr: isoDate,
      hippoKey: bulletinHippo?.key,
      raceNo: bulletinRace?.number,
    });
    navigate('tjk_live');
  }, [dateStr, bulletinHippo, bulletinRace, navigate]);

  const handleStartBulletinRace = useCallback(() => {
    if (!bulletinHippo || !bulletinRace || activeBulletinHorses.length === 0) {
      setStatusNotice('Bu koşu için aktif bülten safkanı bulunamadı.');
      return;
    }
    const chosenHorse = selectedBulletinHorse ?? activeBulletinHorses[0];
    const gameHippo = findGameHippoForBulletin(bulletinHippo);
    const surface = mapBulletinSurface(bulletinRace);
    const weather = mapBulletinWeather(bulletinHippo);
    const trackCondition = mapBulletinTrackCondition(bulletinHippo, surface);
    const distanceMeters = bulletinRace.distanceMeters || 1400;

    const totalProbRaw = activeBulletinHorses.reduce(
      (sum, h) => sum + Math.max(1, h.scoreBreakdown?.winProbPct ?? (h.agfPercentage || 100 / activeBulletinHorses.length)),
      0
    );

    const customField = activeBulletinHorses.map((h, idx) => {
      const horseProf = mapBulletinHorseToProfile(h, surface, distanceMeters);
      const jockeyProf = mapBulletinJockeyToProfile(h, idx);
      const parsedNo = parseInt(String(h.startNumber).replace(/[^\d]/g, ''), 10);
      const saddleNumber = Number.isFinite(parsedNo) && parsedNo > 0 ? parsedNo : idx + 1;
      const gate = Math.max(0, (h.startGate || saddleNumber) - 1);
      const algoPower = Math.max(
        25,
        Math.min(98, Math.round(h.predictionScore || h.scoreBreakdown?.safGucScore || 56))
      );
      const probRaw = Math.max(
        1,
        h.scoreBreakdown?.winProbPct ?? (h.agfPercentage || 100 / activeBulletinHorses.length)
      );
      const winProb = probRaw / Math.max(1, totalProbRaw);
      const rs = h.scoreBreakdown?.runningStyle;
      const algoStyle: 'KACAK' | 'ORTA' | 'BEKLEME' =
        rs === 'Kaçak' ? 'KACAK' : rs === 'Sprinter' ? 'BEKLEME' : 'ORTA';
      return {
        horse: horseProf,
        jockey: jockeyProf,
        gate,
        saddleNumber,
        algoPower,
        winProb,
        algoStyle,
        volatility: 0.14,
        isPlayer: h.id === chosenHorse.id,
      };
    });

    const playerEntry = customField.find((c) => c.isPlayer) ?? customField[0];
    if (!playerEntry) return;

    launchRaceConfig({
      mode: 'free',
      raceName: `${bulletinHippo.city} · ${bulletinRace.number}. Koşu`,
      hippodrome: gameHippo,
      distanceMeters,
      surface,
      weather,
      trackCondition,
      playerHorse: playerEntry.horse,
      playerJockey: playerEntry.jockey,
      playerEquippedGear: save.equippedGear,
      opponentCount: Math.max(1, customField.length - 1),
      aiDifficulty: 0.82,
      customField,
      jockeyRatingBefore: save.jockeyRating ?? 500,
    });
  }, [
    bulletinHippo,
    bulletinRace,
    activeBulletinHorses,
    selectedBulletinHorse,
    save.equippedGear,
    save.jockeyRating,
    launchRaceConfig,
  ]);

  const hasDailyBonusReady = canClaimDailyBonus(save);
  const wonTrophiesCount = useMemo(
    () => Object.values(save.clearedStages).filter((s) => s.trophyWon).length,
    [save.clearedStages]
  );

  // Active 3D Race Screen
  if (screen === 'race' && (activeRaceConfig || activeSavedReplay)) {
    const hasNextStage = Boolean(
      activeRaceConfig?.mode === 'career' &&
        activeRaceConfig.careerStageLevel &&
        CAREER_STAGES.some((s) => s.level === activeRaceConfig.careerStageLevel! + 1)
    );

    return (
      <div className="fixed inset-0 z-50 bg-slate-950 select-none overflow-hidden">
        <RaceCanvas3D
          key={`race-run-${raceRunKey}`}
          raceConfig={activeRaceConfig || undefined}
          savedReplay={activeSavedReplay || undefined}
          settings={settings}
          controllerRef={controllerRef}
          onHudUpdate={setHud}
          onCommentary={setCommentary}
          onRaceFinished={handleRaceFinished}
          onPauseToggle={() => {
            setPaused((p) => {
              const next = !p;
              controllerRef.current?.setPaused(next);
              return next;
            });
          }}
          tutorialHook={isTutorialRace ? handleTutorialHook : undefined}
        />

        <RaceHudOverlay
          hud={hud}
          commentary={commentary}
          settings={settings}
          controllerRef={controllerRef}
          onPause={() => {
            setPaused(true);
            controllerRef.current?.setPaused(true);
          }}
          onExitReplay={() => {
            controllerRef.current?.stopReplay();
            if (activeSavedReplay) {
              setActiveSavedReplay(null);
              setScreen('history');
            } else {
              setPostModalHidden(false);
            }
          }}
          onOpenResults={() => setPostModalHidden(false)}
          onMainMenu={() => {
            controllerRef.current?.silenceCommentaryAndSfx();
            setPaused(false);
            setRaceResult(null);
            setActiveRaceConfig(null);
            setActiveSavedReplay(null);
            setScreen('hub');
          }}
          tutorialStep={tutorialStep}
        />

        {/* Pause Overlay Modal */}
        {paused && (!raceResult || postModalHidden) && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-sm clay-card p-6 flex flex-col gap-4 text-center">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-600">
                  Yarış Duraklatıldı
                </div>
                <h3 className="font-display-turf font-black italic text-2xl text-slate-900 mt-0.5">
                  {activeRaceConfig?.raceName ?? activeSavedReplay?.raceName ?? 'Kayıt Tekrarı'}
                </h3>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPaused(false);
                    controllerRef.current?.setPaused(false);
                  }}
                  className="min-h-[46px] clay-btn-emerald clay-press text-sm font-black flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Devam Et</span>
                </button>

                {activeRaceConfig && !activeSavedReplay && (
                  <button
                    type="button"
                    onClick={() =>
                      launchRaceConfig(activeRaceConfig, {
                        tutorial: isTutorialRace,
                        scenarioId: lastLaunchCtxRef.current.scenarioId,
                        fromTjk: lastLaunchCtxRef.current.backToTjkOnFinish,
                      })
                    }
                    className="min-h-[44px] clay-btn-amber clay-press text-xs font-extrabold flex items-center justify-center gap-2"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Yarışı Yeniden Başlat</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    controllerRef.current?.cycleCamera();
                  }}
                  className="min-h-[44px] clay-btn-sky clay-press text-xs font-extrabold flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  <span>Kamera Açısı Değiştir</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    controllerRef.current?.silenceCommentaryAndSfx();
                    setPaused(false);
                    setRaceResult(null);
                    setActiveRaceConfig(null);
                    setActiveSavedReplay(null);
                    setScreen('hub');
                  }}
                  className="min-h-[44px] clay-btn-cream clay-press text-xs font-extrabold text-slate-700 flex items-center justify-center gap-2"
                >
                  <Home className="w-4 h-4 text-rose-500" />
                  <span>Oyun Ana Menüsüne Dön</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Post Race Results Modal */}
        {raceResult && !postModalHidden && !activeSavedReplay && (
          <PostRaceModal
            summary={raceResult.summary}
            photoEntry={raceResult.photoEntry}
            hasNextStage={hasNextStage}
            replaySaved={replaySavedForCurrent}
            onSaveReplay10s={handleSaveReplay10s}
            onNextStage={() => {
              const nextLv = (activeRaceConfig?.careerStageLevel ?? 0) + 1;
              const nextStage = CAREER_STAGES.find((s) => s.level === nextLv);
              if (nextStage) {
                handleStartCareerStage(nextStage);
              }
            }}
            onRetry={() => {
              if (activeRaceConfig) {
                launchRaceConfig(activeRaceConfig, {
                  tutorial: isTutorialRace,
                  scenarioId: lastLaunchCtxRef.current.scenarioId,
                  fromTjk: lastLaunchCtxRef.current.backToTjkOnFinish,
                });
              }
            }}
            onWatchReplay={(scope) => {
              setPostModalHidden(true);
              controllerRef.current?.startReplay(scope ?? 'last100m');
            }}
            onUpgradeHorse={() => {
              controllerRef.current?.silenceCommentaryAndSfx();
              setRaceResult(null);
              setActiveRaceConfig(null);
              setScreen('studio_stable');
            }}
            onMainMenu={() => {
              controllerRef.current?.silenceCommentaryAndSfx();
              setRaceResult(null);
              setActiveRaceConfig(null);
              setScreen('hub');
            }}
            onBackToTjkProgram={
              activeRaceConfig?.mode === 'tjk_live'
                ? () => {
                    controllerRef.current?.silenceCommentaryAndSfx();
                    setRaceResult(null);
                    setActiveRaceConfig(null);
                    setScreen('tjk_live');
                  }
                : undefined
            }
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full min-h-[100dvh] clay-screen-bg overflow-x-hidden">
      {showIntro && (
        <CinematicIntroOverlay
          masterVolume={settings.masterVolume}
          onComplete={() => setShowIntro(false)}
        />
      )}

      {/* Floating Transient Toast */}
      {statusNotice && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 clay-btn-amber text-xs font-extrabold shadow-xl pointer-events-none">
          {statusNotice}
        </div>
      )}

      {dailyBonusOpen && (
        <DailyBonusModal
          save={save}
          onClaim={handleClaimDailyBonus}
          onOpenShop={() => {
            setDailyBonusOpen(false);
            navigate('shop');
          }}
          onClose={() => setDailyBonusOpen(false)}
        />
      )}

      {screen === 'career_map' ? (
        <TurkeyCareerMapScreen
          save={save}
          onStartCareerStage={handleStartCareerStage}
          onStartRegionalRace={handleStartRegionalRace}
          onStartCityRace={handleStartCityRace}
          onSelectTeam={handleSelectTeam}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'tjk_live' ? (
        <TjkLiveModeScreen
          save={save}
          initialContext={tjkInitialContext}
          onStartTjkRace={handleStartTjkRace}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'studio_horse' || screen === 'studio_jockey' || screen === 'studio_stable' ? (
        <SelectionStudioScreen
          mode={
            screen === 'studio_horse'
              ? 'horse'
              : screen === 'studio_jockey'
                ? 'jockey'
                : 'stable'
          }
          save={save}
          onSelectHorse={handleSelectHorse}
          onSelectJockey={handleSelectJockey}
          onUpgradeStat={handleUpgradeStat}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'training' ? (
        <TrainingCenterScreen
          horseName={activeHorse.name}
          onGrantTrainingReward={handleGrantTrainingReward}
          onStartTutorialRace={handleStartTutorialRace}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'shop' ? (
        <CosmeticShopScreen
          save={save}
          onPurchaseGear={handlePurchaseGear}
          onEquipGear={handleEquipGear}
          onOpenDailyBonus={() => setDailyBonusOpen(true)}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'gallery' ? (
        <TrophyGalleryScreen
          save={save}
          onGoToCalendar={() => navigate('calendar')}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'calendar' ? (
        <CalendarScreen
          save={save}
          onStartStage={(stage) => handleStartCareerStage(stage)}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'trophies' || screen === 'scenarios' ? (
        <TrophiesAndScenariosScreen
          save={save}
          initialTab={screen === 'trophies' ? 'trophies' : 'scenarios'}
          onStartScenario={handleStartScenario}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'history' ? (
        <HistoryAndRecordsScreen
          save={save}
          initialTab="history"
          onPlaySavedReplay={handlePlaySavedReplay}
          onToggleFavoriteHistory={(id) =>
            setSave((prev) => toggleFavoriteHistoryEntry(prev, id))
          }
          onDeleteHistory={(id) => {
            const res = deleteHistoryEntry(save, id);
            setSave(res.save);
            if (res.removedReplayId) {
              void deleteReplayFromIdb(res.removedReplayId);
            }
          }}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'photofinish' ? (
        <PhotoFinishArchiveScreen save={save} onBack={() => navigate('hub')} />
      ) : screen === 'free_race' ? (
        <FreeRaceScreen
          save={save}
          defaultHorseId={activeHorse.id}
          defaultJockeyId={activeJockey.id}
          onStartFreeRace={handleStartFreeRace}
          onBack={() => navigate('hub')}
        />
      ) : screen === 'settings' ? (
        <SettingsAndQAScreen
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onBack={() => navigate('hub')}
        />
      ) : (
        /* MAIN GAME HUB SCREEN */
        <div className="anim-screen-enter w-full min-h-[100dvh] flex flex-col px-3 sm:px-6 lg:px-8 py-3 gap-3 max-w-[1440px] mx-auto">
          {/* Top Bar */}
          <header className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {onExitGameMode && (
                <button
                  type="button"
                  onClick={() => {
                    playUiSound('back', settings.masterVolume, false);
                    onExitGameMode();
                  }}
                  className="min-h-[42px] px-3.5 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 text-rose-500" />
                  <span>Bültene Dön</span>
                </button>
              )}

              <div className="flex items-center gap-2 min-w-0">
                <div className="w-10 h-10 rounded-2xl clay-btn-amber flex items-center justify-center shrink-0">
                  <Trophy className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-200 leading-none">
                    Türkiye Pist Şampiyonası · 3D
                  </div>
                  <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-white drop-shadow leading-tight truncate">
                    HİPODROM LEJANDLARI
                  </h1>
                </div>
              </div>
            </div>

            {/* Player Currency & Action Strip */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-h-[40px] px-3 py-1.5 clay-card-soft rounded-full flex items-center gap-1.5 text-xs font-mono font-black text-slate-900 tabular-nums">
                <Coins className="w-4 h-4 text-amber-500" />
                <span>{save.tokens ?? 0}</span>
              </div>
              <div className="min-h-[40px] px-3 py-1.5 clay-card-soft rounded-full flex items-center gap-1.5 text-xs font-mono font-black text-sky-700 tabular-nums">
                <Zap className="w-4 h-4 text-sky-500" />
                <span>{save.xp} XP</span>
              </div>
              <div className="min-h-[40px] px-3 py-1.5 clay-card-soft rounded-full flex items-center gap-1.5 text-xs font-mono font-black text-emerald-700 tabular-nums">
                <Shield className="w-4 h-4 text-emerald-600" />
                <span>Rating {save.jockeyRating ?? 500}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  playUiSound('nav', settings.masterVolume, false);
                  setDailyBonusOpen(true);
                }}
                className={`min-h-[40px] px-3 py-1.5 clay-press text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap ${
                  hasDailyBonusReady
                    ? 'clay-btn-amber animate-pulse'
                    : 'clay-btn-cream text-slate-800'
                }`}
              >
                <Gift className="w-4 h-4" />
                <span>{hasDailyBonusReady ? 'Günlük Bonus!' : 'Günlük Ödül'}</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('settings')}
                className="min-h-[40px] min-w-[40px] clay-btn-cream clay-press rounded-full flex items-center justify-center text-slate-800"
                title="Ayarlar ve QA Testi"
                aria-label="Ayarlar"
              >
                <Settings className="w-4 h-4 text-slate-700" />
              </button>
            </div>
          </header>

          {/* Main Asymmetric Grid: 3D Paddock Showcase + Command Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 flex-1 min-h-0">
            {/* Left / Center 3D Live Showcase Card */}
            <div className="lg:col-span-7 clay-card p-3 sm:p-4 flex flex-col gap-3 min-h-[340px] lg:min-h-[520px] relative overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 z-10">
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600">
                    Aktif Eküri Kombinasyonu
                  </div>
                  <div className="font-display-turf font-black italic text-lg sm:text-xl text-slate-900 truncate">
                    {activeHorse.name} · {activeJockey.name}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-extrabold">
                    GP: {save.skillPoints}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                    {wonTrophiesCount}/{CAREER_STAGES.length} Kupa
                  </span>
                </div>
              </div>

              <div className="relative flex-1 min-h-[230px] rounded-2xl overflow-hidden border border-sky-200/70">
                <Showcase3DCanvas
                  mode="hub"
                  horse={activeHorse}
                  jockey={activeJockey}
                  equippedGear={save.equippedGear}
                  autoRotate
                  onHorseTap={() => navigate('studio_horse')}
                />

                {/* Quick Team Switch Pills Overlaid */}
                <div className="absolute bottom-2.5 inset-x-2.5 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
                  <div className="flex items-center gap-1.5 pointer-events-auto">
                    <button
                      type="button"
                      onClick={() => navigate('studio_horse')}
                      className="min-h-[38px] px-3 py-1.5 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center gap-1.5"
                    >
                      <Flame className="w-3.5 h-3.5 text-amber-500" />
                      <span>Safkan Değiştir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('studio_jockey')}
                      className="min-h-[38px] px-3 py-1.5 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center gap-1.5"
                    >
                      <User className="w-3.5 h-3.5 text-sky-600" />
                      <span>Jokey Seç</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('studio_stable')}
                    className="pointer-events-auto min-h-[38px] px-3 py-1.5 clay-btn-amber clay-press text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ahır & Geliştir ({save.skillPoints} GP)</span>
                  </button>
                </div>
              </div>

              {/* Bulletin Race & Horse Selector + Direct 3D Launch */}
              {bulletinHippo && (
                <div className="clay-inset p-3 sm:p-3.5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
                        Bülten Koşu & At Seçimi · Gerçek Program
                      </div>
                      <div className="text-xs font-extrabold text-slate-800 truncate">
                        {bulletinHippo.city}
                        {bulletinRace
                          ? ` · ${bulletinRace.number}. Koşu (${bulletinRace.time}) · ${bulletinRace.distanceMeters}m ${bulletinRace.surfaceLabel}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleStartBulletinRace}
                        disabled={!selectedBulletinHorse}
                        className="min-h-[36px] px-3 py-1.5 clay-btn-emerald clay-press text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Seçili Atla 3D Koş</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenCurrentBulletinRaceInTjkLive}
                        className="min-h-[36px] px-2.5 py-1.5 clay-btn-sky clay-press text-[11px] font-extrabold flex items-center gap-1"
                        title="Lisanslı TJK Live kariyer modunda aç"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>TJK Live</span>
                      </button>
                    </div>
                  </div>

                  {/* City strip with first race time */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {hippodromes.map((h, idx) => {
                      const active = idx === effectiveHippoIdx;
                      const firstTime = h.races?.[0]?.time;
                      return (
                        <button
                          key={h.key || h.city}
                          type="button"
                          onClick={() => handleSelectBulletinHippo(idx)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-all flex items-center gap-1.5 border ${
                            active
                              ? 'bg-sky-600 text-white border-sky-700 shadow-sm'
                              : 'bg-white/85 text-slate-700 border-slate-200 hover:bg-sky-50'
                          }`}
                        >
                          <span>{h.city}</span>
                          {firstTime && (
                            <span
                              className={`text-[10px] font-mono tabular-nums ${
                                active ? 'text-sky-100' : 'text-amber-600'
                              }`}
                            >
                              {firstTime}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Race strip */}
                  {bulletinHippo.races.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      {bulletinHippo.races.map((r, rIdx) => {
                        const active = rIdx === effectiveRaceIdx;
                        return (
                          <button
                            key={r.code || `${r.number}_${rIdx}`}
                            type="button"
                            onClick={() => handleSelectBulletinRace(rIdx)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-all ${
                              active
                                ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                                : 'bg-white/80 text-slate-700 border-slate-200 hover:bg-amber-50'
                            }`}
                          >
                            {r.number}.K · {r.time} · {r.distanceMeters}m
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Active Horses Picker (No License Lock) */}
                  {activeBulletinHorses.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[188px] overflow-y-auto pr-0.5">
                      {activeBulletinHorses.map((horse) => {
                        const isSelected = selectedBulletinHorse?.id === horse.id;
                        return (
                          <button
                            key={horse.id}
                            type="button"
                            onClick={() => {
                              playUiSound('nav', settings.masterVolume, false);
                              setSelectedBulletinHorseId(horse.id);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-400 shadow-sm'
                                : 'bg-white/85 border-slate-200/90 hover:border-sky-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-800 text-amber-300'
                                }`}
                              >
                                {horse.startNumber}
                              </span>
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-slate-900 truncate">
                                  {horse.name}
                                </div>
                                <div className="text-[10px] font-semibold text-slate-500 truncate">
                                  {horse.jockey} · {horse.weight.toFixed(1)}kg · Son6:{' '}
                                  {horse.lastSixClean || '-'}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[11px] font-black text-emerald-700 tabular-nums">
                                {Math.round(horse.predictionScore)}p
                              </div>
                              <div className="text-[9px] font-bold text-slate-500 tabular-nums">
                                %{horse.agfPercentage.toFixed(1)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[11px] font-semibold text-slate-500 py-1">
                      Bu koşuda aktif safkan verisi bulunmuyor.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Primary Play Modes & Subsystems */}
            <div className="lg:col-span-5 flex flex-col gap-3">
              {/* Primary CTAs */}
              <div className="clay-card p-3.5 sm:p-4 flex flex-col gap-2.5">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-600">
                  Yarış Modları
                </div>

                {/* Continue Career CTA */}
                <button
                  type="button"
                  onClick={() => handleStartCareerStage(nextCareerStage)}
                  className="clay-btn-amber clay-press p-3.5 flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-80">
                      Kariyer Etap {nextCareerStage.level}/{CAREER_STAGES.length}
                    </div>
                    <div className="font-display-turf font-black italic text-lg leading-tight truncate">
                      {nextCareerStage.raceName}
                    </div>
                    <div className="text-[11px] font-bold opacity-85 truncate">
                      {nextCareerStage.distanceMeters}m · +{nextCareerStage.purseTokens} Jeton Ödül
                    </div>
                  </div>
                  <div className="w-11 h-11 rounded-2xl bg-white/35 flex items-center justify-center shrink-0">
                    <Play className="w-5 h-5 fill-current" />
                  </div>
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate('career_map')}
                    className="clay-btn-emerald clay-press p-3 flex flex-col items-start gap-1 text-left"
                  >
                    <div className="flex items-center justify-between w-full">
                      <MapIcon className="w-5 h-5" />
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="font-extrabold text-xs">Türkiye Haritası</div>
                    <div className="text-[10px] font-bold opacity-80">10 Hipodrom · Bölgesel</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTjkInitialContext(null);
                      navigate('tjk_live');
                    }}
                    className="clay-btn-sky clay-press p-3 flex flex-col items-start gap-1 text-left"
                  >
                    <div className="flex items-center justify-between w-full">
                      <Flag className="w-5 h-5" />
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="font-extrabold text-xs">Canlı TJK Modu</div>
                    <div className="text-[10px] font-bold opacity-80">Gerçek Programla Yarış</div>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate('free_race')}
                    className="clay-btn-coral clay-press p-3 flex flex-col items-start gap-1 text-left"
                  >
                    <div className="flex items-center justify-between w-full">
                      <Gamepad2 className="w-5 h-5" />
                      <ChevronRight className="w-4 h-4 opacity-70" />
                    </div>
                    <div className="font-extrabold text-xs">Serbest Koşu</div>
                    <div className="text-[10px] font-bold opacity-85">Özel Pist & Hava</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('training')}
                    className="clay-btn-cream clay-press p-3 flex flex-col items-start gap-1 text-left text-slate-900"
                  >
                    <div className="flex items-center justify-between w-full">
                      <Compass className="w-5 h-5 text-amber-500" />
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </div>
                    <div className="font-extrabold text-xs">İdman & Eğitim</div>
                    <div className="text-[10px] font-bold text-slate-500">6 Mini Egzersiz + Tutorial</div>
                  </button>
                </div>
              </div>

              {/* Secondary Screens Grid */}
              <div className="clay-card p-3.5 sm:p-4 flex flex-col gap-2">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-amber-600">
                  Kulüp & Arşiv
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('shop')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <ShoppingBag className="w-4 h-4 text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Mağaza</div>
                      <div className="text-[10px] text-slate-500 truncate">Koşum & Eyer</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('calendar')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <Calendar className="w-4 h-4 text-sky-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Takvim</div>
                      <div className="text-[10px] text-slate-500 truncate">12 Büyük Etap</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('gallery')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <Award className="w-4 h-4 text-amber-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Kupa Galerisi</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {save.trophyGallery.length} Foto
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('scenarios')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <Sparkles className="w-4 h-4 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Senaryolar</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {save.completedScenarios.length}/6 Tamam
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('history')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <History className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Geçmiş & Rekor</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {save.raceHistory.length} Koşu
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('photofinish')}
                    className="clay-btn-cream clay-press p-2.5 flex items-center gap-2 text-left text-slate-800"
                  >
                    <Camera className="w-4 h-4 text-indigo-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate">Fotofiniş</div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {save.photoFinishArchive.length} Kare
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GameHubPanel;
