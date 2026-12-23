import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  Award,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Gamepad2,
  LayoutDashboard,
  Lock,
  MapPin,
  Moon,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import {
  enrichRaceWithHistories,
  fetchHorseHistoryDetail,
  fetchOfficialResultsForHippodrome,
  fetchRacingData,
  getDateString,
  pickClosestUpcomingRaceIndex,
  prefetchRaceHistories,
  raceHasOfficialResults,
  recalculateAllPrograms,
  sortHippodromesByClosestTime,
  toTitleCase,
  warmHorseHistoryCacheFromDb,
} from './services/tjkService';
import {
  CalibrationProgressDetail,
  runMultiDayCalibration,
} from './services/calibrationService';
import { buildHippodromeSurfaceBenchmarks, filterPastRacesBeforeRace } from './services/racingMetrics';
import { scoreRaceHorses } from './services/scoringEngine';
import { pickRaceSurpriseHorse } from './services/couponEngine';
import {
  clearLockedHippodromes,
  freezeOrLoadRaceSnapshot,
  listLockedHippodromes,
  loadBotLearningLedger,
  loadGanyanBotHistoryCache,
  loadLastCalibrationReport,
  loadModelRegistry,
  loadModelVersions,
  loadSameDayBulletinSnapshot,
  LockedHippodromeRecord,
  rollbackToModelVersion,
  saveBotLearningLedger,
  saveGanyanBotHistoryCache,
  saveLastCalibrationReport,
  saveLockedHippodrome,
  saveModelRegistry,
  saveSameDayBulletinSnapshot,
} from './services/localDb';
import {
  evaluateAndSaveWinningCouponsForHippodrome,
  mergeWinningCouponLists,
  pushLocalWinningCouponsToFirestore,
  subscribePublicWinningCoupons,
} from './services/winningCouponService';
import {
  applyScratchOnlyReplacements,
  buildAltiliTemplateLockKey,
  buildLockedAltiliRecordFromHippodrome,
  computeAltiliWindowTiming,
  fetchServerLockedAltiliTemplates,
  hasHippodromeWindowScoredHorses,
  loadLocalLockedAltiliTemplates,
  mergeLockedAltiliTemplatesMap,
  persistLocalLockedAltiliTemplates,
  publishLockedAltiliTemplateToServer,
} from './services/templateLockService';
import {
  fetchServerSharedGanyanBotAnalyses,
  mergeGanyanBotCaches,
  publishGanyanBotAnalysisToShared,
  subscribeSharedGanyanBotAnalyses,
} from './services/ganyanBotShareService';
import {
  createBotConfigFromSettings,
  deriveMainCalibrationImprovement,
  EMPTY_BOT_LEARNING_LEDGER,
  evaluateBotPredictionsAgainstBulletin,
  normalizeBotWeights,
} from './services/botCalibrationBridge';
import type { ConditionalLogitWeights } from './services/conditionalLogit';
import {
  getInMemoryAdminToken,
  getInMemoryGeminiApiKey,
  setInMemoryAdminToken,
  setInMemoryGeminiApiKey,
} from './services/sessionSecrets';
import {
  onFirebaseUserChanged,
  signInWithGooglePopup,
  signOutFirebase,
} from './services/firebaseClient';
import {
  archiveLiveHippodromeBulletin,
  archiveSimulationResult,
  fetchAndArchiveLatestFinishedDay,
  fetchServerPredictionHistory,
  loadAllLocalRaceArchives,
  loadAllLocalSimArchives,
  pushAllLocalArchivesToFirestore,
  subscribeUserArchives,
} from './services/archiveService';
import {
  buildBotHistoricalContextLines,
  buildHistoricalArchiveKnowledge,
  deriveArchiveEmpiricalPriors,
  getHorseArchiveAppearances,
  mergeEmpiricalEntityPriors,
} from './services/archiveLearningService';
import {
  buildRaceLearningKey,
  fetchServerAiLearningState,
  loadLocalAiLearningMemory,
  mergeAiLearningMemory,
  requestAiPostRaceAutopsy,
  saveLocalAiLearningMemory,
} from './services/aiLearningService';
import {
  AiLearningMemoryState,
  AlgorithmSettings,
  ArchivedRacePrediction,
  CalibrationReport,
  DEFAULT_ALGORITHM_SETTINGS,
  DEFAULT_GANYANBOT_CONFIG,
  EmpiricalEntityPriors,
  FullResponse,
  GallopRecord,
  GanyanBotAnalysisConfig,
  GanyanBotLearningLedger,
  Hippodrome,
  Horse,
  LockedAltiliTemplateRecord,
  ModelVersionEntry,
  PastRace,
  PublishedCalibrationRecord,
  Race,
  SimulatedRaceResult,
  SurfaceStat,
  UiThemeMode,
  WinningCouponRecord,
} from './types';
import DashboardPanel from './components/DashboardPanel';
import RaceTable from './components/RaceTable';
import Race3D, { requestMobileLandscapeFullscreen } from './components/Race3D';
import HorseDetailModal from './components/HorseDetailModal';
import AlgorithmSettingsPanel from './components/AlgorithmSettingsPanel';
import ResultsPanel from './components/ResultsPanel';
import GameHubPanel from './components/GameHubPanel';
import GanyanRadarLogo from './components/GanyanRadarLogo';
import GanyanBotPanel, {
  GanyanBotAltiliResult,
  GanyanBotCacheEntry,
  GanyanBotJobState,
  GanyanBotSingleRaceResult,
  GanyanBotStartParams,
  serializeRaceForBot,
} from './components/GanyanBotPanel';
import WeatherTrackBadge, { resolveWeatherVisual } from './components/WeatherTrackBadge';
import HippodromeCalibrationModal, {
  CalibrationModalStage,
} from './components/HippodromeCalibrationModal';
import { WinningTickerBanner } from './components/WinningTickerBanner';
import WinningCouponsTabPanel from './components/WinningCouponsTabPanel';

const SETTINGS_STORAGE_KEY = 'tjk_algo_settings_v2';
const UI_THEME_STORAGE_KEY = 'tjk_ui_theme_v1';
const STARRED_STORAGE_KEY = 'tjk_starred_horses_v1';
const CALIB_HANDLED_KEYS_STORAGE = 'tjk_calib_prompt_handled_v1';
const CALIBRATED_DATE_STORAGE = 'tjk_calibrated_day_v1';
const CALIB_LAST_TS_STORAGE = 'tjk_last_calib_ts_v1';
const CALIB_PUBLISHED_TS_STORAGE = 'tjk_published_calib_ts_v1';
const GANYANBOT_CACHE_STORAGE = 'tjk_ganyanbot_cache_v1';
const GANYANBOT_MODE_STORAGE = 'tjk_ganyanbot_mode_v1';
const GANYANBOT_WINDOW_STORAGE = 'tjk_ganyanbot_window_v1';
const GANYANBOT_CONFIG_STORAGE = 'tjk_ganyanbot_config_v1';

const DOMESTIC_TR_HIPPO_KEYS = new Set([
  'adana',
  'ankara',
  'antalya',
  'bursa',
  'diyarbakir',
  'elazig',
  'istanbul',
  'izmir',
  'kocaeli',
  'sanliurfa',
]);

function isDomesticHippodromeEntry(h: Hippodrome): boolean {
  const keyNorm = (h.key || '').toLowerCase();
  const cityNorm = (h.city || '').toLowerCase();
  const nameNorm = (h.name || '').toLowerCase();
  return (
    DOMESTIC_TR_HIPPO_KEYS.has(keyNorm) ||
    nameNorm.includes('hipodromu') ||
    DOMESTIC_TR_HIPPO_KEYS.has(cityNorm)
  );
}

function loadPublishedCalibTs(): number {
  try {
    const raw = localStorage.getItem(CALIB_PUBLISHED_TS_STORAGE);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function persistPublishedCalibTs(ts: number): void {
  try {
    localStorage.setItem(CALIB_PUBLISHED_TS_STORAGE, String(ts));
  } catch {
    // Ignore storage quota errors
  }
}

function loadLastCalibTs(): number {
  try {
    const raw = localStorage.getItem(CALIB_LAST_TS_STORAGE);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

function persistLastCalibTs(ts: number): void {
  try {
    localStorage.setItem(CALIB_LAST_TS_STORAGE, String(ts));
  } catch {
    // Ignore storage quota errors
  }
}

function loadHandledCalibKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(CALIB_HANDLED_KEYS_STORAGE);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function persistHandledCalibKey(lockKey: string): void {
  if (!lockKey) return;
  try {
    const existing = loadHandledCalibKeys();
    existing.add(lockKey);
    localStorage.setItem(
      CALIB_HANDLED_KEYS_STORAGE,
      JSON.stringify(Array.from(existing).slice(-24))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadCalibratedDateStr(): string | null {
  try {
    return localStorage.getItem(CALIBRATED_DATE_STORAGE);
  } catch {
    return null;
  }
}

function persistCalibratedDateStr(dateStr: string): void {
  if (!dateStr) return;
  try {
    localStorage.setItem(CALIBRATED_DATE_STORAGE, dateStr);
  } catch {
    // Ignore storage quota errors
  }
}

function loadGanyanBotCache(): Record<string, GanyanBotCacheEntry> {
  try {
    const raw = localStorage.getItem(GANYANBOT_CACHE_STORAGE);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, GanyanBotCacheEntry> = {};
    Object.entries(parsed).forEach(([k, v]) => {
      if (v && typeof v === 'object' && ('result' in (v as any))) {
        clean[k] = v as GanyanBotCacheEntry;
      }
    });
    return clean;
  } catch {
    return {};
  }
}

function persistGanyanBotCache(cache: Record<string, GanyanBotCacheEntry>): void {
  void saveGanyanBotHistoryCache(cache).catch(() => {});
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => (b[1]?.generatedAt || 0) - (a[1]?.generatedAt || 0))
      .slice(0, 48);
    localStorage.setItem(GANYANBOT_CACHE_STORAGE, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

function loadGanyanBotMode(): 'altili' | 'race' {
  try {
    return localStorage.getItem(GANYANBOT_MODE_STORAGE) === 'race' ? 'race' : 'altili';
  } catch {
    return 'altili';
  }
}

function persistGanyanBotMode(mode: 'altili' | 'race'): void {
  try {
    localStorage.setItem(GANYANBOT_MODE_STORAGE, mode);
  } catch {
    // Ignore storage quota errors
  }
}

function loadGanyanBotWindow(): 'first' | 'second' {
  try {
    return localStorage.getItem(GANYANBOT_WINDOW_STORAGE) === 'first' ? 'first' : 'second';
  } catch {
    return 'second';
  }
}

function persistGanyanBotWindow(win: 'first' | 'second'): void {
  try {
    localStorage.setItem(GANYANBOT_WINDOW_STORAGE, win);
  } catch {
    // Ignore storage quota errors
  }
}

function loadGanyanBotConfig(): GanyanBotAnalysisConfig {
  try {
    const raw = localStorage.getItem(GANYANBOT_CONFIG_STORAGE);
    if (!raw) return DEFAULT_GANYANBOT_CONFIG;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_GANYANBOT_CONFIG;
    const merged: GanyanBotAnalysisConfig = {
      ...DEFAULT_GANYANBOT_CONFIG,
      ...parsed,
    };
    const norm = normalizeBotWeights({
      agfWeight: merged.agfWeight,
      formCloseWeight: merged.formCloseWeight,
      layoffTargetWeight: merged.layoffTargetWeight,
      speedGalopWeight: merged.speedGalopWeight,
      handicapCityWeight: merged.handicapCityWeight,
      synergyWeight: merged.synergyWeight,
    });
    return { ...merged, ...norm };
  } catch {
    return DEFAULT_GANYANBOT_CONFIG;
  }
}

function persistGanyanBotConfig(cfg: GanyanBotAnalysisConfig): void {
  try {
    localStorage.setItem(GANYANBOT_CONFIG_STORAGE, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

function loadStarredMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadSavedSettings(): AlgorithmSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_ALGORITHM_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_ALGORITHM_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_ALGORITHM_SETTINGS;
  }
}

function loadSavedUiTheme(): UiThemeMode {
  try {
    const raw = localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (raw === 'rams' || raw === 'eink') return raw;
    return 'neumorphic';
  } catch {
    return 'neumorphic';
  }
}

function applyLockedRacesToHippodrome(
  hippo: Hippodrome,
  locked: LockedHippodromeRecord
): Hippodrome {
  const mergedRaces: Race[] = locked.lockedRaces.map((lockedRace) => {
    const liveRace = hippo.races.find(
      (r) =>
        (lockedRace.code && r.code === lockedRace.code) || r.number === lockedRace.number
    );
    if (!liveRace) return lockedRace;
    const mergedHorses = lockedRace.horses.map((lh) => {
      if (lh.officialResult) return lh;
      const liveHorse = liveRace.horses.find(
        (x) => x.id === lh.id || x.startNumber === lh.startNumber
      );
      return liveHorse?.officialResult
        ? { ...lh, officialResult: liveHorse.officialResult }
        : lh;
    });
    return {
      ...lockedRace,
      hasOfficialResults: Boolean(lockedRace.hasOfficialResults || liveRace.hasOfficialResults),
      horses: mergedHorses,
    };
  });
  return {
    ...hippo,
    races: mergedRaces,
  };
}

function applyLockedHippoOverrides(
  resp: FullResponse,
  locksMap: Record<string, LockedHippodromeRecord>
): FullResponse {
  if (!resp || Object.keys(locksMap).length === 0) return resp;
  return {
    ...resp,
    hippodromes: resp.hippodromes.map((h) => {
      const lockKey = `${h.date}_${h.key}`;
      const locked = locksMap[lockKey];
      return locked ? applyLockedRacesToHippodrome(h, locked) : h;
    }),
  };
}

function preserveFinishedRacePredictions(
  prevResp: FullResponse | null,
  nextResp: FullResponse
): FullResponse {
  if (!prevResp || !nextResp?.hippodromes?.length) return nextResp;

  const updatedHippos = nextResp.hippodromes.map((freshHippo) => {
    const prevHippo = prevResp.hippodromes.find(
      (h) => h.key === freshHippo.key && h.date === freshHippo.date
    );
    if (!prevHippo) return freshHippo;

    const mergedRaces = freshHippo.races.map((freshRace) => {
      const prevRace = prevHippo.races.find(
        (r) =>
          (freshRace.code && r.code === freshRace.code) ||
          r.number === freshRace.number
      );
      if (!prevRace) return freshRace;
      const prevHadScores = prevRace.horses.some((h) => h.predictionScore > 0);
      const isFinished =
        raceHasOfficialResults(prevRace) || raceHasOfficialResults(freshRace);
      if (!isFinished || !prevHadScores) return freshRace;

      return {
        ...freshRace,
        hasOfficialResults: Boolean(
          freshRace.hasOfficialResults || prevRace.hasOfficialResults
        ),
        paceScenario: prevRace.paceScenario ?? freshRace.paceScenario,
        paceScenarioProbs: prevRace.paceScenarioProbs ?? freshRace.paceScenarioProbs,
        trackVariantSec: prevRace.trackVariantSec ?? freshRace.trackVariantSec,
        monteCarloMeta: prevRace.monteCarloMeta ?? freshRace.monteCarloMeta,
        snapshotMeta: prevRace.snapshotMeta ?? freshRace.snapshotMeta,
        horses: freshRace.horses.map((fh) => {
          const ph = prevRace.horses.find(
            (x) => x.id === fh.id || x.startNumber === fh.startNumber
          );
          if (!ph || ph.predictionScore <= 0) return fh;
          return {
            ...fh,
            predictionScore: ph.predictionScore,
            scoreBreakdown: ph.scoreBreakdown,
            officialResult: fh.officialResult || ph.officialResult,
          };
        }),
      };
    });

    // Keep same-day races that vanished from fresh API response
    const freshRaceKeys = new Set(
      mergedRaces.map((r) => `${r.number}_${r.code || ''}`)
    );
    const vanishedRaces = prevHippo.races.filter(
      (pr) => !mergedRaces.some((mr) => (pr.code && mr.code === pr.code) || mr.number === pr.number)
    );
    void freshRaceKeys;
    const combinedRaces =
      vanishedRaces.length > 0
        ? [...mergedRaces, ...vanishedRaces].sort((a, b) => a.number - b.number)
        : mergedRaces;

    return {
      ...freshHippo,
      races: combinedRaces,
    };
  });

  // Never drop a same-day hippodrome until the day rolls over!
  const targetDate = nextResp.dateStr;
  const freshHippoKeys = new Set(updatedHippos.map((h) => `${h.date}_${h.key}`));
  const preservedSameDayHippos = (prevResp.hippodromes || []).filter(
    (ph) => ph.date === targetDate && !freshHippoKeys.has(`${ph.date}_${ph.key}`)
  );

  return {
    ...nextResp,
    hippodromes: [...updatedHippos, ...preservedSameDayHippos],
  };
}

function restoreSameDayLockedHippodromes(
  resp: FullResponse,
  locksMap: Record<string, LockedHippodromeRecord>
): FullResponse {
  if (!resp || !resp.dateStr || Object.keys(locksMap).length === 0) return resp;
  const existingKeys = new Set(resp.hippodromes.map((h) => `${h.date}_${h.key}`));
  const missingSameDay = Object.values(locksMap)
    .filter(
      (rec) =>
        rec.raceDate === resp.dateStr &&
        rec.lockedRaces?.length > 0 &&
        !existingKeys.has(`${rec.raceDate}_${rec.hippoKey}`)
    )
    .map(
      (rec): Hippodrome => ({
        key: rec.hippoKey,
        name: rec.hippodromeName,
        city: toTitleCase((rec.hippodromeName || '').split(' ')[0] || rec.hippoKey),
        code: rec.hippoKey,
        date: rec.raceDate,
        races: rec.lockedRaces,
      })
    );

  if (missingSameDay.length === 0) return resp;
  return {
    ...resp,
    hippodromes: [...resp.hippodromes, ...missingSameDay],
  };
}

type AppTab =
  | 'dashboard'
  | 'program'
  | 'altili'
  | 'ganyanbot'
  | 'winning'
  | 'game'
  | 'results'
  | 'settings';

const App: React.FC = () => {
  const [data, setData] = useState<FullResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMsg, setLoadingMsg] = useState<string>('Yarış programı yükleniyor...');
  const [error, setError] = useState<string | null>(null);

  // Algorithm & Simulation Settings (persisted)
  const [algorithmSettings, setAlgorithmSettings] = useState<AlgorithmSettings>(loadSavedSettings);
  const [uiTheme, setUiTheme] = useState<UiThemeMode>(loadSavedUiTheme);
  useEffect(() => {
    if (uiTheme === 'neumorphic') {
      delete document.documentElement.dataset.uiTheme;
    } else {
      document.documentElement.dataset.uiTheme = uiTheme;
    }
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.content =
        uiTheme === 'rams' ? '#14171c' : uiTheme === 'eink' ? '#f6f1e7' : '#edf0f5';
    }
    try {
      localStorage.setItem(UI_THEME_STORAGE_KEY, uiTheme);
    } catch {
      // Ignore storage quota errors
    }
  }, [uiTheme]);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const activeTabRef = useRef<AppTab>(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  const [hasChosenHippodrome, setHasChosenHippodrome] = useState<boolean>(true);
  const [ganyanBotCache, setGanyanBotCache] = useState<Record<string, GanyanBotCacheEntry>>(
    loadGanyanBotCache
  );
  const ganyanBotCacheRef = useRef<Record<string, GanyanBotCacheEntry>>(ganyanBotCache);
  useEffect(() => {
    ganyanBotCacheRef.current = ganyanBotCache;
  }, [ganyanBotCache]);
  const [ganyanBotMode, setGanyanBotMode] = useState<'altili' | 'race'>(loadGanyanBotMode);
  const [ganyanBotAltiliWindow, setGanyanBotAltiliWindow] = useState<'first' | 'second'>(
    loadGanyanBotWindow
  );
  const [ganyanBotJobs, setGanyanBotJobs] = useState<Record<string, GanyanBotJobState>>({});
  const ganyanBotJobsRef = useRef<Record<string, GanyanBotJobState>>({});
  const [botCompletionNotice, setBotCompletionNotice] = useState<{
    id: string;
    kind: 'success' | 'error';
    title: string;
    detail: string;
    targetHippoIdx: number;
    targetRaceIdx: number;
    mode: 'altili' | 'race';
    altiliWindow?: 'first' | 'second';
  } | null>(null);
  const [ganyanBotConfig, setGanyanBotConfig] = useState<GanyanBotAnalysisConfig>(
    loadGanyanBotConfig
  );
  const ganyanBotConfigRef = useRef<GanyanBotAnalysisConfig>(ganyanBotConfig);
  const [botLearningLedger, setBotLearningLedger] = useState<GanyanBotLearningLedger>(
    EMPTY_BOT_LEARNING_LEDGER
  );
  const botLearningLedgerRef = useRef<GanyanBotLearningLedger>(EMPTY_BOT_LEARNING_LEDGER);
  const [botLedgerReady, setBotLedgerReady] = useState<boolean>(false);
  const [botLearningStatusMsg, setBotLearningStatusMsg] = useState<string | null>(null);

  // AI Post-Race Autopsy & Continuous Learning Memory
  const [aiLearningMemory, setAiLearningMemory] = useState<AiLearningMemoryState>(
    loadLocalAiLearningMemory
  );
  const aiLearningMemoryRef = useRef<AiLearningMemoryState>(aiLearningMemory);
  useEffect(() => {
    aiLearningMemoryRef.current = aiLearningMemory;
  }, [aiLearningMemory]);
  const [aiLearningBusyKey, setAiLearningBusyKey] = useState<string | null>(null);
  const [aiLearningError, setAiLearningError] = useState<string | null>(null);
  const autoAnalyzedSurpriseKeysRef = useRef<Set<string>>(new Set());

  // V4 Model Registry & Ephemeral Session Credentials (never persisted to browser disk)
  const [modelVersions, setModelVersions] = useState<ModelVersionEntry[]>([]);
  const [activeModelVersionId, setActiveModelVersionId] = useState<string | null>(null);
  const [activeSegmentTemperatures, setActiveSegmentTemperatures] = useState<
    Record<string, number> | undefined
  >(undefined);
  const [activeConditionalLogitWeights, setActiveConditionalLogitWeights] = useState<
    Partial<ConditionalLogitWeights> | undefined
  >(undefined);
  const [activeEmpiricalPriors, setActiveEmpiricalPriors] = useState<
    EmpiricalEntityPriors | undefined
  >(undefined);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [userGeminiApiKey, setUserGeminiApiKey] = useState<string>('');
  const [publishedCalibAt, setPublishedCalibAt] = useState<number | null>(() => {
    const ts = loadPublishedCalibTs();
    return ts > 0 ? ts : null;
  });
  const [publishStatusMsg, setPublishStatusMsg] = useState<string | null>(null);
  const [publishedCalibSynced, setPublishedCalibSynced] = useState<boolean>(false);
  const [calibrationLocked, setCalibrationLocked] = useState<boolean>(false);
  const calibrationLockedRef = useRef<boolean>(false);
  useEffect(() => {
    calibrationLockedRef.current = calibrationLocked;
  }, [calibrationLocked]);
  const [calibrationLockedAt, setCalibrationLockedAt] = useState<number | null>(null);
  const [lockedAltiliTemplatesMap, setLockedAltiliTemplatesMap] = useState<
    Record<string, LockedAltiliTemplateRecord>
  >(loadLocalLockedAltiliTemplates);
  const lockedAltiliTemplatesRef = useRef<Record<string, LockedAltiliTemplateRecord>>(
    lockedAltiliTemplatesMap
  );
  useEffect(() => {
    lockedAltiliTemplatesRef.current = lockedAltiliTemplatesMap;
  }, [lockedAltiliTemplatesMap]);
  const inFlightTemplateLocksRef = useRef<Set<string>>(new Set());

  // Selections
  const [selectedHippodromeIndex, setSelectedHippodromeIndex] = useState<number>(0);
  const [selectedRaceIndex, setSelectedRaceIndex] = useState<number>(0);
  const [modalRaceIndex, setModalRaceIndex] = useState<number | null>(null);

  // Dashboard Full-Card Calibration & Refresh State
  const [dashCalibrating, setDashCalibrating] = useState<boolean>(false);
  const [dashCalibMsg, setDashCalibMsg] = useState<string>('');
  const [lastDashCalibratedAt, setLastDashCalibratedAt] = useState<number | null>(null);

  // History Enrichment State
  const [isEnriching, setIsEnriching] = useState<boolean>(false);
  const [enrichProgress, setEnrichProgress] = useState<{ loaded: number; total: number }>({
    loaded: 0,
    total: 0,
  });
  const enrichedRaceKeysRef = useRef<Set<string>>(new Set());
  const inFlightEnrichKeysRef = useRef<Set<string>>(new Set());
  const checkedOfficialHipposRef = useRef<Set<string>>(new Set());
  const autoResultsPollingRef = useRef<boolean>(false);
  const [revealedResultsKeys, setRevealedResultsKeys] = useState<Record<string, boolean>>({});
  const [resultsRefreshing, setResultsRefreshing] = useState<boolean>(false);
  const [lastAutoResultsSyncAt, setLastAutoResultsSyncAt] = useState<number | null>(null);

  // Simulation Results State (stored per raceKey)
  const [simResultsMap, setSimResultsMap] = useState<Record<string, SimulatedRaceResult>>({});

  // Winning 6/6 Coupons State (04.12.2026+)
  const [winningCoupons, setWinningCoupons] = useState<WinningCouponRecord[]>([]);
  const knownWinningIdsRef = useRef<Set<string>>(new Set());
  const [isWinningBannerClosed, setIsWinningBannerClosed] = useState<boolean>(false);
  const [resultsSubTabReq, setResultsSubTabReq] = useState<{
    tab: 'bulletin' | 'simulation' | 'winning' | 'archive';
    nonce: number;
  }>({ tab: 'bulletin', nonce: 0 });

  // Dual-Tier Archive & Firebase Cloud Sync State
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [raceArchives, setRaceArchives] = useState<ArchivedRacePrediction[]>([]);
  const raceArchivesRef = useRef<ArchivedRacePrediction[]>([]);
  useEffect(() => {
    raceArchivesRef.current = raceArchives;
  }, [raceArchives]);
  const [archiveSyncing, setArchiveSyncing] = useState<boolean>(false);
  const [archiveStatusMsg, setArchiveStatusMsg] = useState<string>('');
  const [archiveLatestDate, setArchiveLatestDate] = useState<string | null>(null);
  const [fatalCloudError, setFatalCloudError] = useState<Error | null>(null);

  // Background progressive sync status (non-blocking)
  const [bgSyncStatus, setBgSyncStatus] = useState<{
    active: boolean;
    phase: 'bulletins' | 'enriching';
    message: string;
    loaded: number;
    total: number;
  }>({ active: false, phase: 'bulletins', message: '', loaded: 0, total: 0 });
  const [slowBootHint, setSlowBootHint] = useState<boolean>(false);

  const firebaseUserRef = useRef<User | null>(null);
  const harvestedPastSessionRef = useRef<boolean>(false);
  const archivedHippoKeysRef = useRef<Set<string>>(new Set());
  const eodSavedHippoKeysRef = useRef<Set<string>>(new Set());
  const eodSelfLearnInFlightRef = useRef<boolean>(false);
  const bootTokenRef = useRef<number>(0);
  const userManuallyPickedHippoRef = useRef<boolean>(false);
  const sameDayCacheRef = useRef<FullResponse | null>(null);

  // Multi-Day Calibration & Permanent Hippodrome Lock State
  const [calibrationReport, setCalibrationReport] = useState<CalibrationReport | null>(null);
  const [calibrationRunning, setCalibrationRunning] = useState<boolean>(false);
  const [calibrationProgress, setCalibrationProgress] = useState<string>('');
  const [calibProgressDetail, setCalibProgressDetail] =
    useState<CalibrationProgressDetail | null>(null);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);
  const [lockedHipposMap, setLockedHipposMap] = useState<
    Record<string, LockedHippodromeRecord>
  >({});
  const lockedHipposRef = useRef<Record<string, LockedHippodromeRecord>>({});
  const [calibModalHippoIdx, setCalibModalHippoIdx] = useState<number | null>(null);
  const [calibModalStage, setCalibModalStage] = useState<CalibrationModalStage>('prompt');
  const [calibModalError, setCalibModalError] = useState<string | null>(null);
  const handledCalibKeysRef = useRef<Set<string>>(loadHandledCalibKeys());
  const calibratedDateRef = useRef<string | null>(loadCalibratedDateStr());
  const lastCalibTsRef = useRef<number>(loadLastCalibTs());

  // Starred / Favorite Horses State (persisted per race)
  const [starredMap, setStarredMap] = useState<Record<string, string[]>>(loadStarredMap);

  // Horse Detail Modal State
  const [selectedHorseId, setSelectedHorseId] = useState<string | null>(null);
  const selectedHorseIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedHorseIdRef.current = selectedHorseId;
  }, [selectedHorseId]);
  const [selectedHorseHistory, setSelectedHorseHistory] = useState<PastRace[]>([]);
  const [selectedHorseStats, setSelectedHorseStats] = useState<SurfaceStat[]>([]);
  const [selectedHorseGallops, setSelectedHorseGallops] = useState<GallopRecord[]>([]);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [modalLoading, setModalLoading] = useState<boolean>(false);

  // Broadcast Simulation Modal State
  const [isSimOpen, setIsSimOpen] = useState<boolean>(false);
  const [isMobileSimPickerOpen, setIsMobileSimPickerOpen] = useState<boolean>(false);

  const handleOpenSimulation = useCallback(() => {
    requestMobileLandscapeFullscreen();
    setIsSimOpen(true);
  }, []);

  const handleAdminTokenChange = useCallback((token: string | null) => {
    setAdminToken(token);
    setInMemoryAdminToken(token);
  }, []);

  const handleUserGeminiApiKeyChange = useCallback((key: string) => {
    setUserGeminiApiKey(key);
    setInMemoryGeminiApiKey(key);
  }, []);

  const settingsRef = useRef<AlgorithmSettings>(algorithmSettings);
  useEffect(() => {
    settingsRef.current = algorithmSettings;
  }, [algorithmSettings]);

  useEffect(() => {
    ganyanBotConfigRef.current = ganyanBotConfig;
  }, [ganyanBotConfig]);

  useEffect(() => {
    botLearningLedgerRef.current = botLearningLedger;
  }, [botLearningLedger]);

  const mergedEmpiricalPriors = useMemo(() => {
    const targetCutoff = data?.dateStr || getDateString(0);
    const archivePriors =
      raceArchives.length > 0 ? deriveArchiveEmpiricalPriors(raceArchives, targetCutoff) : null;
    return mergeEmpiricalEntityPriors(activeEmpiricalPriors, archivePriors);
  }, [activeEmpiricalPriors, raceArchives, data?.dateStr]);

  const historicalKnowledge = useMemo(
    () => buildHistoricalArchiveKnowledge(raceArchives, ganyanBotCache),
    [raceArchives, ganyanBotCache]
  );

  const intelOverridesRef = useRef<{
    empiricalPriors?: EmpiricalEntityPriors;
    segmentTemperatures?: Record<string, number>;
    conditionalLogitWeights?: Partial<ConditionalLogitWeights>;
    calibrationStatus?: 'calibrated' | 'research_only';
    modelVersion?: string;
    aiLearningMemory?: AiLearningMemoryState;
  }>({});
  useEffect(() => {
    intelOverridesRef.current = {
      empiricalPriors: mergedEmpiricalPriors,
      segmentTemperatures: activeSegmentTemperatures,
      conditionalLogitWeights: activeConditionalLogitWeights,
      calibrationStatus: activeModelVersionId ? 'calibrated' : 'research_only',
      modelVersion: activeModelVersionId || 'v4.0',
      aiLearningMemory,
    };
  }, [
    mergedEmpiricalPriors,
    activeSegmentTemperatures,
    activeConditionalLogitWeights,
    activeModelVersionId,
    aiLearningMemory,
  ]);

  const dataRef = useRef<FullResponse | null>(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const selectedHippodromeIndexRef = useRef<number>(selectedHippodromeIndex);
  useEffect(() => {
    selectedHippodromeIndexRef.current = selectedHippodromeIndex;
  }, [selectedHippodromeIndex]);

  const hasChosenHippodromeRef = useRef<boolean>(hasChosenHippodrome);
  useEffect(() => {
    hasChosenHippodromeRef.current = hasChosenHippodrome;
  }, [hasChosenHippodrome]);

  const stickyCityScrollRef = useRef<HTMLDivElement | null>(null);
  const stickyRaceScrollRef = useRef<HTMLDivElement | null>(null);
  const bulletinContentRef = useRef<HTMLElement | null>(null);

  const scrollBulletinIntoViewIfNeeded = useCallback(() => {
    const mainEl = bulletinContentRef.current;
    if (!mainEl) return;
    const rect = mainEl.getBoundingClientRect();
    if (rect.top < 60) {
      window.scrollTo({
        top: Math.max(0, window.scrollY + rect.top - 72),
        behavior: 'smooth',
      });
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'game' || activeTab === 'settings') return;
    const centerActiveButton = (container: HTMLDivElement | null) => {
      if (!container) return;
      const activeEl = container.querySelector<HTMLElement>('[data-sticky-active="true"]');
      if (!activeEl) return;
      const targetLeft =
        activeEl.offsetLeft - container.clientWidth / 2 + activeEl.clientWidth / 2;
      container.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: 'smooth',
      });
    };
    const raf = window.requestAnimationFrame(() => {
      centerActiveButton(stickyCityScrollRef.current);
      centerActiveButton(stickyRaceScrollRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab, selectedHippodromeIndex, selectedRaceIndex]);

  useEffect(() => {
    if (!loading) {
      setSlowBootHint(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowBootHint(true), 5500);
    return () => window.clearTimeout(timer);
  }, [loading]);

  const handleCloudError = useCallback((err: unknown) => {
    const errObj = err instanceof Error ? err : new Error(String(err));
    if (errObj.message.startsWith('{') && errObj.message.includes('"operationType"')) {
      setFatalCloudError(errObj);
    } else {
      console.error('Arşiv/Bulut senkronizasyon uyarısı:', errObj);
    }
  }, []);

  const handleSettingsChange = useCallback(
    (nextSettings: AlgorithmSettings, opts?: { bypassLock?: boolean }) => {
      if (!getInMemoryAdminToken()) return;
      if (calibrationLockedRef.current && !opts?.bypassLock) {
        setPublishStatusMsg(
          'Kalibrasyon kilitli — yeni kalibrasyon yapılana veya Yönetici Panelinden kilidi açılana kadar ayarlar sabit.'
        );
        window.setTimeout(() => setPublishStatusMsg(null), 4500);
        return;
      }
      settingsRef.current = nextSettings;
      setAlgorithmSettings(nextSettings);
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(nextSettings));
      } catch {
        // Ignore storage quota errors
      }
      if (ganyanBotConfigRef.current.presetId === 'sync_main') {
        const syncedCfg = createBotConfigFromSettings(
          nextSettings,
          ganyanBotConfigRef.current,
          'sync_main'
        );
        ganyanBotConfigRef.current = syncedCfg;
        setGanyanBotConfig(syncedCfg);
        persistGanyanBotConfig(syncedCfg);
      }
      setData((prev) => {
        if (!prev) return prev;
        const recalculated = recalculateAllPrograms(prev, nextSettings, intelOverridesRef.current);
        return applyLockedHippoOverrides(recalculated, lockedHipposRef.current);
      });
    },
    []
  );

  const publishCalibrationSnapshot = useCallback(
    async (params: {
      settings: AlgorithmSettings;
      modelVersionId?: string | null;
      calibrationStatus?: 'calibrated' | 'research_only';
      segmentTemperatures?: Record<string, number>;
      conditionalLogitWeights?: Record<string, number>;
      empiricalPriors?: EmpiricalEntityPriors;
      summaryReport?: CalibrationReport | null;
      calibrationLocked?: boolean;
      lockedAtMs?: number | null;
      explicitToken?: string | null;
    }): Promise<boolean> => {
      const tok = params.explicitToken || getInMemoryAdminToken();
      if (!tok) return false;
      const lockedFlag = params.calibrationLocked ?? true;
      const lockedTs = lockedFlag ? params.lockedAtMs ?? Date.now() : null;
      try {
        const resp = await fetch('/api/calibration/publish', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({
            settings: params.settings,
            modelVersionId: params.modelVersionId ?? null,
            calibrationStatus: params.calibrationStatus ?? 'research_only',
            segmentTemperatures: params.segmentTemperatures,
            conditionalLogitWeights: params.conditionalLogitWeights,
            empiricalPriors: params.empiricalPriors,
            summaryReport: params.summaryReport ?? null,
            calibrationLocked: lockedFlag,
            lockedAtMs: lockedTs,
          }),
        });
        const json = await resp.json().catch(() => null);
        if (resp.ok && json?.publishedAt) {
          const ts = Number(json.publishedAt);
          const nextLocked = Boolean(json.published?.calibrationLocked ?? lockedFlag);
          const nextLockedAt =
            typeof json.published?.lockedAtMs === 'number'
              ? json.published.lockedAtMs
              : nextLocked
                ? ts
                : null;
          calibrationLockedRef.current = nextLocked;
          setCalibrationLocked(nextLocked);
          setCalibrationLockedAt(nextLockedAt);
          persistPublishedCalibTs(ts);
          setPublishedCalibAt(ts);
          setPublishStatusMsg(
            nextLocked
              ? 'Son kalibrasyon kilitlendi ve tüm kullanıcılar için sunucuda yayınlandı.'
              : 'Son kalibrasyon tüm kullanıcılar için sunucuda yayınlandı.'
          );
          window.setTimeout(() => setPublishStatusMsg(null), 5000);
          return true;
        }
      } catch {
        // Non-blocking publish error
      }
      return false;
    },
    []
  );

  const handlePublishGlobalCalibration = useCallback(
    async (settingsOverride?: AlgorithmSettings): Promise<boolean> => {
      const ok = await publishCalibrationSnapshot({
        settings: settingsOverride || settingsRef.current,
        modelVersionId: activeModelVersionId,
        calibrationStatus: calibrationReport?.promotionGate?.promoted ? 'calibrated' : 'research_only',
        segmentTemperatures: activeSegmentTemperatures,
        conditionalLogitWeights: activeConditionalLogitWeights as Record<string, number> | undefined,
        empiricalPriors: activeEmpiricalPriors,
        summaryReport: calibrationReport,
      });
      if (!ok) {
        setPublishStatusMsg('Yayınlamak için Yönetici Paneli oturumunu (1907) açın.');
        window.setTimeout(() => setPublishStatusMsg(null), 4500);
      }
      return ok;
    },
    [
      activeConditionalLogitWeights,
      activeEmpiricalPriors,
      activeModelVersionId,
      activeSegmentTemperatures,
      calibrationReport,
      publishCalibrationSnapshot,
    ]
  );

  const handleChangeBotConfig = useCallback((nextCfg: GanyanBotAnalysisConfig) => {
    ganyanBotConfigRef.current = nextCfg;
    setGanyanBotConfig(nextCfg);
    persistGanyanBotConfig(nextCfg);
  }, []);

  const handleSyncBotConfigFromMain = useCallback(() => {
    const synced = createBotConfigFromSettings(
      settingsRef.current,
      ganyanBotConfigRef.current,
      'sync_main'
    );
    ganyanBotConfigRef.current = synced;
    setGanyanBotConfig(synced);
    persistGanyanBotConfig(synced);
  }, []);

  const handleToggleCalibrationLock = useCallback(async (locked: boolean): Promise<void> => {
    const tok = getInMemoryAdminToken();
    if (!tok) {
      setPublishStatusMsg('Kalibrasyon kilidini değiştirmek için Yönetici oturumunu açın.');
      window.setTimeout(() => setPublishStatusMsg(null), 4500);
      return;
    }
    const nextAt = locked ? Date.now() : null;
    calibrationLockedRef.current = locked;
    setCalibrationLocked(locked);
    setCalibrationLockedAt(nextAt);
    try {
      const reg = await loadModelRegistry();
      if (reg) {
        await saveModelRegistry({
          ...reg,
          calibrationLocked: locked,
          lockedAtMs: nextAt ?? undefined,
        });
      }
    } catch {
      // Non-blocking registry update
    }
    try {
      const resp = await fetch('/api/calibration/lock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({ locked }),
      });
      if (resp.ok) {
        const json = await resp.json().catch(() => null);
        const srvLocked = Boolean(json?.calibrationLocked ?? locked);
        const srvAt = typeof json?.lockedAtMs === 'number' ? json.lockedAtMs : nextAt;
        calibrationLockedRef.current = srvLocked;
        setCalibrationLocked(srvLocked);
        setCalibrationLockedAt(srvAt);
      }
    } catch {
      // Local lock state updated even if offline
    }
    setPublishStatusMsg(
      locked
        ? 'Kalibrasyon kilitlendi — yeni bir kalibrasyon çalıştırılana kadar sabit kalacak.'
        : 'Kalibrasyon kilidi açıldı — ayarlar yeniden düzenlenebilir.'
    );
    window.setTimeout(() => setPublishStatusMsg(null), 5000);
  }, []);

  const runBotLearningCheck = useCallback(
    (
      hippodromes: Hippodrome[],
      botCache: Record<string, GanyanBotCacheEntry>,
      forceManualApply = false
    ) => {
      if (forceManualApply && calibrationLockedRef.current) {
        setBotLearningStatusMsg(
          'Kalibrasyon kilitli olduğu için ağırlıklar değiştirilmedi. Yeni kalibrasyon yapabilir veya Yönetici Panelinden kilidi açabilirsiniz.'
        );
        return;
      }
      if (!hippodromes.length || Object.keys(botCache).length === 0) {
        if (forceManualApply && botLearningLedgerRef.current.goodCount > 0) {
          const { updatedSettings, changed, deltaSummary } = deriveMainCalibrationImprovement(
            settingsRef.current,
            botLearningLedgerRef.current
          );
          if (changed) {
            handleSettingsChange(updatedSettings);
            const updatedLedger: GanyanBotLearningLedger = {
              ...botLearningLedgerRef.current,
              lastAppliedGoodCount: botLearningLedgerRef.current.goodCount,
              lastAppliedAtMs: Date.now(),
              lastAppliedDeltaSummary: deltaSummary,
            };
            botLearningLedgerRef.current = updatedLedger;
            setBotLearningLedger(updatedLedger);
            saveBotLearningLedger(updatedLedger).catch(() => {});
            setBotLearningStatusMsg(
              `Bot öğrenimi ana kalibrasyona uygulandı: ${deltaSummary.join(' · ')}`
            );
          } else {
            setBotLearningStatusMsg('Ana kalibrasyon mevcut Bot önerileriyle zaten uyumlu.');
          }
        }
        return;
      }

      const hasAdminSession = Boolean(getInMemoryAdminToken());
      const evalRes = evaluateBotPredictionsAgainstBulletin(
        botCache,
        hippodromes,
        botLearningLedgerRef.current
      );

      let workingLedger = evalRes.ledger;
      const shouldAutoApply =
        !calibrationLockedRef.current &&
        hasAdminSession &&
        evalRes.newlyGoodCount > 0 &&
        ganyanBotConfigRef.current.autoLearnToMainCalibration;
      const allowManualApply = !calibrationLockedRef.current && hasAdminSession && forceManualApply;

      if (evalRes.newEntries.length > 0) {
        botLearningLedgerRef.current = workingLedger;
        setBotLearningLedger(workingLedger);
        saveBotLearningLedger(workingLedger).catch(() => {});
      }

      if ((shouldAutoApply || allowManualApply) && workingLedger.goodCount > 0) {
        const { updatedSettings, changed, deltaSummary } = deriveMainCalibrationImprovement(
          settingsRef.current,
          workingLedger
        );
        if (changed) {
          handleSettingsChange(updatedSettings);
          workingLedger = {
            ...workingLedger,
            lastAppliedGoodCount: workingLedger.goodCount,
            lastAppliedAtMs: Date.now(),
            lastAppliedDeltaSummary: deltaSummary,
          };
          botLearningLedgerRef.current = workingLedger;
          setBotLearningLedger(workingLedger);
          saveBotLearningLedger(workingLedger).catch(() => {});
          setBotLearningStatusMsg(
            `${evalRes.newlyGoodCount > 0 ? `${evalRes.newlyGoodCount} isabetli Bot tahmini işlendi · ` : ''}Ana kalibrasyon güncellendi: ${deltaSummary.join(' · ')}`
          );
        } else if (allowManualApply) {
          setBotLearningStatusMsg('Ana kalibrasyon mevcut Bot önerileriyle zaten uyumlu.');
        }
      }
    },
    [handleSettingsChange]
  );

  const handleResetSettings = useCallback(() => {
    if (calibrationLockedRef.current) {
      setPublishStatusMsg('Kalibrasyon kilitli — sıfırlamadan önce Yönetici Panelinden kilidi açın.');
      window.setTimeout(() => setPublishStatusMsg(null), 4500);
      return;
    }
    handleSettingsChange(DEFAULT_ALGORITHM_SETTINGS);
  }, [handleSettingsChange]);

  const mergeUpdatedHippodromeResults = useCallback(
    (updatedHippo: Hippodrome | null) => {
      if (!updatedHippo) return;

      const existingHippo = dataRef.current?.hippodromes.find(
        (h) => h.key === updatedHippo.key && h.date === updatedHippo.date
      );
      let newlyAddedOfficial = false;
      if (existingHippo) {
        for (const resRace of updatedHippo.races) {
          const exRace = existingHippo.races.find(
            (r) => (resRace.code && r.code === resRace.code) || r.number === resRace.number
          );
          if (!exRace) continue;
          const resHasOfficial = Boolean(
            resRace.hasOfficialResults ||
              resRace.horses.some((h) => h.officialResult && h.officialResult.rank > 0)
          );
          const exHasOfficial = Boolean(
            exRace.hasOfficialResults ||
              exRace.horses.some((h) => h.officialResult && h.officialResult.rank > 0)
          );
          if (resHasOfficial && !exHasOfficial) {
            newlyAddedOfficial = true;
            break;
          }
          const resOfficialCount = resRace.horses.filter(
            (h) => h.officialResult && h.officialResult.rank > 0
          ).length;
          const exOfficialCount = exRace.horses.filter(
            (h) => h.officialResult && h.officialResult.rank > 0
          ).length;
          if (resOfficialCount > exOfficialCount) {
            newlyAddedOfficial = true;
            break;
          }
        }
      }

      let newlyUpdatedPayouts = false;
      if (updatedHippo.altiliPayouts && existingHippo) {
        const prevFirst = existingHippo.altiliPayouts?.first?.amountTl;
        const prevSecond = existingHippo.altiliPayouts?.second?.amountTl;
        if (
          (updatedHippo.altiliPayouts.first?.amountTl &&
            updatedHippo.altiliPayouts.first.amountTl !== prevFirst) ||
          (updatedHippo.altiliPayouts.second?.amountTl &&
            updatedHippo.altiliPayouts.second.amountTl !== prevSecond)
        ) {
          newlyUpdatedPayouts = true;
        }
      }

      const mergeHippoWithResults = (h: Hippodrome): Hippodrome => {
        const mergedRaces = h.races.map((existingRace) => {
          const resRace = updatedHippo.races.find(
            (r) =>
              (existingRace.code && r.code === existingRace.code) ||
              r.number === existingRace.number
          );
          if (!resRace) return existingRace;
          return {
            ...existingRace,
            hasOfficialResults: Boolean(
              existingRace.hasOfficialResults || resRace.hasOfficialResults
            ),
            horses: existingRace.horses.map((eh) => {
              const rh = resRace.horses.find(
                (x) => x.id === eh.id || x.startNumber === eh.startNumber
              );
              return rh?.officialResult ? { ...eh, officialResult: rh.officialResult } : eh;
            }),
          };
        });
        const mergedPayouts =
          updatedHippo.altiliPayouts || h.altiliPayouts
            ? { ...(h.altiliPayouts || {}), ...(updatedHippo.altiliPayouts || {}) }
            : undefined;
        return {
          ...h,
          ...(mergedPayouts ? { altiliPayouts: mergedPayouts } : {}),
          races: mergedRaces,
        };
      };

      const mergedSnapshot: Hippodrome | null = existingHippo
        ? mergeHippoWithResults(existingHippo)
        : null;

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          hippodromes: prev.hippodromes.map((h) => {
            if (h.key !== updatedHippo.key || h.date !== updatedHippo.date) return h;
            return mergeHippoWithResults(h);
          }),
        };
      });

      const lockKey = `${updatedHippo.date}_${updatedHippo.key}`;
      const existingLock = lockedHipposRef.current[lockKey];
      if (existingLock && newlyAddedOfficial) {
        const updatedLockedRaces = existingLock.lockedRaces.map((lr) => {
          const resRace = updatedHippo.races.find(
            (r) => (lr.code && r.code === lr.code) || r.number === lr.number
          );
          if (!resRace) return lr;
          return {
            ...lr,
            hasOfficialResults: Boolean(lr.hasOfficialResults || resRace.hasOfficialResults),
            horses: lr.horses.map((lh) => {
              const rh = resRace.horses.find(
                (x) => x.id === lh.id || x.startNumber === lh.startNumber
              );
              return rh?.officialResult ? { ...lh, officialResult: rh.officialResult } : lh;
            }),
          };
        });
        const updatedLockRecord: LockedHippodromeRecord = {
          ...existingLock,
          lockedRaces: updatedLockedRaces,
        };
        lockedHipposRef.current = {
          ...lockedHipposRef.current,
          [lockKey]: updatedLockRecord,
        };
        setLockedHipposMap(lockedHipposRef.current);
        saveLockedHippodrome(updatedLockRecord, true).catch(() => {});
      }

      if ((newlyAddedOfficial || newlyUpdatedPayouts) && mergedSnapshot) {
        if (newlyAddedOfficial) {
          setRevealedResultsKeys((prev) => ({ ...prev, [lockKey]: true }));
          archiveLiveHippodromeBulletin(
            mergedSnapshot,
            settingsRef.current,
            firebaseUserRef.current?.uid
          )
            .then(setRaceArchives)
            .catch(handleCloudError);

          // Freeze immutable Engine 2.0 snapshots for finished races
          const snapHippo = mergedSnapshot;
          const modelVer = intelOverridesRef.current.modelVersion || 'e2_v4';
          snapHippo.races.forEach((raceItem) => {
            if (raceItem.hasOfficialResults) {
              void freezeOrLoadRaceSnapshot({
                race: raceItem,
                hippoKey: snapHippo.key,
                raceDate: snapHippo.date,
                modelVersion: modelVer,
              });
            }
          });
        }

        // Automatically record any 6/6 winning Altili template (GanyanRadar & GanyanBot >= 2026-12-04) with official payout
        void evaluateAndSaveWinningCouponsForHippodrome(
          mergedSnapshot,
          settingsRef.current.altiliUnitPrice ?? 1.25,
          firebaseUserRef.current?.uid,
          ganyanBotCacheRef.current,
          lockedAltiliTemplatesRef.current
        ).then((savedCoupons) => {
          if (savedCoupons.length > 0) {
            const hasNewWinner = savedCoupons.some((c) => !knownWinningIdsRef.current.has(c.couponId));
            savedCoupons.forEach((c) => knownWinningIdsRef.current.add(c.couponId));
            setWinningCoupons((prev) => mergeWinningCouponLists(savedCoupons, prev));
            if (hasNewWinner) setIsWinningBannerClosed(false);
          }
        });
      }
    },
    [handleCloudError]
  );

  const loadAllData = useCallback(async () => {
    const token = ++bootTokenRef.current;
    let uiOpened = false;

    setLoading(true);
    setSlowBootHint(false);
    setError(null);
    setBgSyncStatus({ active: false, phase: 'bulletins', message: '', loaded: 0, total: 0 });
    enrichedRaceKeysRef.current.clear();
    checkedOfficialHipposRef.current.clear();
    archivedHippoKeysRef.current.clear();
    setRevealedResultsKeys({});

    try {
      const todayKey = getDateString(0);
      void warmHorseHistoryCacheFromDb();
      const cachedSameDayHippos = await loadSameDayBulletinSnapshot(todayKey).catch(() => null);
      if (bootTokenRef.current !== token) return;
      if (cachedSameDayHippos && cachedSameDayHippos.length > 0) {
        sameDayCacheRef.current = {
          success: true,
          dateStr: todayKey,
          hippodromes: cachedSameDayHippos,
        };
        const restoredInstant = applyLockedHippoOverrides(
          restoreSameDayLockedHippodromes(sameDayCacheRef.current, lockedHipposRef.current),
          lockedHipposRef.current
        );
        restoredInstant.hippodromes = sortHippodromesByClosestTime(restoredInstant.hippodromes);
        if (restoredInstant.hippodromes.length > 0) {
          setData(restoredInstant);
          if (!userManuallyPickedHippoRef.current && restoredInstant.hippodromes[0]) {
            setSelectedHippodromeIndex(0);
            setSelectedRaceIndex(pickClosestUpcomingRaceIndex(restoredInstant.hippodromes[0]));
          }
          setHasChosenHippodrome(true);
          uiOpened = true;
          setLoading(false);
          setBgSyncStatus({
            active: true,
            phase: 'bulletins',
            message: 'Canlı TJK bülteni güncelleniyor...',
            loaded: 0,
            total: restoredInstant.hippodromes.length,
          });
        }
      } else {
        sameDayCacheRef.current = null;
      }

      const response = await fetchRacingData(
        (msg) => {
          if (bootTokenRef.current === token) setLoadingMsg(msg);
        },
        settingsRef.current,
        {
          onPartialReady: (partial, loadedCount, totalCount) => {
            if (bootTokenRef.current !== token) return;
            if (!partial.success || partial.hippodromes.length === 0) return;

            const activeKeyBefore = hasChosenHippodromeRef.current
              ? dataRef.current?.hippodromes?.[selectedHippodromeIndexRef.current]?.key
              : undefined;

            setData((prev) => {
              // Merge partial arrivals without overwriting already background-enriched tracks
              const mergedHippos = partial.hippodromes.map((freshHippo) => {
                const prevHippo = prev?.hippodromes.find(
                  (h) => h.key === freshHippo.key && h.date === freshHippo.date
                );
                if (!prevHippo) return freshHippo;
                return {
                  ...freshHippo,
                  weather: prevHippo.weather?.hourly ? prevHippo.weather : freshHippo.weather,
                  races: freshHippo.races.map((fr) => {
                    const pr = prevHippo.races.find(
                      (r) => (fr.code && r.code === fr.code) || r.number === fr.number
                    );
                    if (!pr) return fr;
                    const alreadyEnriched = enrichedRaceKeysRef.current.has(
                      `${freshHippo.key}_${fr.number}`
                    );
                    if (alreadyEnriched || (raceHasOfficialResults(pr) && pr.horses.some((h) => h.predictionScore > 0))) {
                      return pr;
                    }
                    // Keep higher-iteration scores if background enrichment already finished this hippo
                    if ((pr.monteCarloMeta?.iterations || 0) > (fr.monteCarloMeta?.iterations || 0)) {
                      return pr;
                    }
                    return fr;
                  }),
                };
              });
              const mergedResp: FullResponse = { ...partial, hippodromes: mergedHippos };
              const baselinePrev = prev ?? (
                sameDayCacheRef.current?.dateStr === mergedResp.dateStr ? sameDayCacheRef.current : null
              );
              const preserved = preserveFinishedRacePredictions(baselinePrev, mergedResp);
              const withLockedToday = restoreSameDayLockedHippodromes(
                preserved,
                lockedHipposRef.current
              );
              const secured = applyLockedHippoOverrides(withLockedToday, lockedHipposRef.current);
              secured.hippodromes.forEach((h) => {
                const lockKey = `${h.date}_${h.key}`;
                if (lockedHipposRef.current[lockKey]) {
                  h.races.forEach((r) => {
                    if (
                      r.horses.some(
                        (eh) => (eh.pastRaces?.length || 0) > 0 || (eh.gallops?.length || 0) > 0
                      )
                    ) {
                      enrichedRaceKeysRef.current.add(`${h.key}_${r.number}`);
                    }
                  });
                }
              });
              return secured;
            });

            if (activeKeyBefore && userManuallyPickedHippoRef.current) {
              const shiftedIdx = partial.hippodromes.findIndex((h) => h.key === activeKeyBefore);
              if (shiftedIdx >= 0 && shiftedIdx !== selectedHippodromeIndexRef.current) {
                setSelectedHippodromeIndex(shiftedIdx);
              }
            } else if (partial.hippodromes[0]) {
              setSelectedHippodromeIndex(0);
              setSelectedRaceIndex(pickClosestUpcomingRaceIndex(partial.hippodromes[0]));
            }

            if (!uiOpened) {
              uiOpened = true;
              setHasChosenHippodrome(true);
              setLoading(false);
            }

            setBgSyncStatus({
              active: true,
              phase: loadedCount < totalCount ? 'bulletins' : 'enriching',
              message:
                loadedCount < totalCount
                  ? `Diğer hipodromlar arka planda yükleniyor (${loadedCount}/${totalCount})...`
                  : `Hava durumu ve V4 derinlik analizi arka planda tamamlanıyor...`,
              loaded: loadedCount,
              total: totalCount,
            });
          },
          onBackgroundUpdate: (enrichedHippo, done, total) => {
            if (bootTokenRef.current !== token) return;
            setData((prev) => {
              if (!prev) return prev;
              const lockKey = `${enrichedHippo.date}_${enrichedHippo.key}`;
              const isLocked = Boolean(lockedHipposRef.current[lockKey]);

              return {
                ...prev,
                hippodromes: prev.hippodromes.map((h) => {
                  if (h.key !== enrichedHippo.key || h.date !== enrichedHippo.date) return h;
                  if (isLocked) {
                    return {
                      ...h,
                      weather: enrichedHippo.weather || h.weather,
                    };
                  }
                  return {
                    ...h,
                    weather: enrichedHippo.weather || h.weather,
                    races: h.races.map((existingRace) => {
                      const bgRace = enrichedHippo.races.find(
                        (r) =>
                          (existingRace.code && r.code === existingRace.code) ||
                          r.number === existingRace.number
                      );
                      if (!bgRace) return existingRace;
                      const raceKey = `${h.key}_${existingRace.number}`;
                      if (
                        raceHasOfficialResults(existingRace) ||
                        enrichedRaceKeysRef.current.has(raceKey)
                      ) {
                        return {
                          ...existingRace,
                          hasOfficialResults: Boolean(
                            existingRace.hasOfficialResults || bgRace.hasOfficialResults
                          ),
                          horses: existingRace.horses.map((eh) => {
                            const bh = bgRace.horses.find(
                              (x) => x.id === eh.id || x.startNumber === eh.startNumber
                            );
                            return bh?.officialResult && !eh.officialResult
                              ? { ...eh, officialResult: bh.officialResult }
                              : eh;
                          }),
                        };
                      }
                      return bgRace;
                    }),
                  };
                }),
              };
            });

            if (done < total) {
              setBgSyncStatus({
                active: true,
                phase: 'enriching',
                message: `${enrichedHippo.name} hava & piyasa analizi güncellendi (${done}/${total})`,
                loaded: done,
                total,
              });
            }
          },
          onBackgroundComplete: () => {
            if (bootTokenRef.current !== token) return;
            setBgSyncStatus({
              active: false,
              phase: 'enriching',
              message: '',
              loaded: 0,
              total: 0,
            });
            if (!userManuallyPickedHippoRef.current) {
              setData((prev) => {
                if (!prev || prev.hippodromes.length === 0) return prev;
                const reordered = sortHippodromesByClosestTime(prev.hippodromes);
                if (reordered[0]) {
                  setSelectedHippodromeIndex(0);
                  setSelectedRaceIndex(pickClosestUpcomingRaceIndex(reordered[0]));
                }
                return { ...prev, hippodromes: reordered };
              });
            }
          },
        }
      );

      if (bootTokenRef.current !== token) return;

      if (response.success && response.hippodromes.length > 0) {
        if (!uiOpened) {
          const baselinePrev = dataRef.current ?? (
            sameDayCacheRef.current?.dateStr === response.dateStr ? sameDayCacheRef.current : null
          );
          const preserved = preserveFinishedRacePredictions(baselinePrev, response);
          const withLockedToday = restoreSameDayLockedHippodromes(
            preserved,
            lockedHipposRef.current
          );
          const secured = applyLockedHippoOverrides(withLockedToday, lockedHipposRef.current);
          secured.hippodromes.forEach((h) => {
            const lockKey = `${h.date}_${h.key}`;
            if (lockedHipposRef.current[lockKey]) {
              h.races.forEach((r) => {
                if (
                  r.horses.some(
                    (eh) => (eh.pastRaces?.length || 0) > 0 || (eh.gallops?.length || 0) > 0
                  )
                ) {
                  enrichedRaceKeysRef.current.add(`${h.key}_${r.number}`);
                }
              });
            }
          });
          setData(secured);
          if (!userManuallyPickedHippoRef.current && secured.hippodromes[0]) {
            setSelectedHippodromeIndex(0);
            setSelectedRaceIndex(pickClosestUpcomingRaceIndex(secured.hippodromes[0]));
          }
          setHasChosenHippodrome(true);
          uiOpened = true;
          setLoading(false);
        }
      } else if (!uiOpened) {
        if (sameDayCacheRef.current && sameDayCacheRef.current.hippodromes.length > 0) {
          const restored = applyLockedHippoOverrides(
            restoreSameDayLockedHippodromes(sameDayCacheRef.current, lockedHipposRef.current),
            lockedHipposRef.current
          );
          restored.hippodromes = sortHippodromesByClosestTime(restored.hippodromes);
          setData(restored);
          if (restored.hippodromes[0]) {
            setSelectedHippodromeIndex(0);
            setSelectedRaceIndex(pickClosestUpcomingRaceIndex(restored.hippodromes[0]));
          }
          setHasChosenHippodrome(true);
          uiOpened = true;
          setLoading(false);
        } else {
          setError(response.error || 'Bugün için yarış programı bulunamadı.');
          setBgSyncStatus({ active: false, phase: 'bulletins', message: '', loaded: 0, total: 0 });
        }
      }
    } catch (e: any) {
      if (bootTokenRef.current === token && !uiOpened) {
        if (sameDayCacheRef.current && sameDayCacheRef.current.hippodromes.length > 0) {
          const restored = applyLockedHippoOverrides(
            restoreSameDayLockedHippodromes(sameDayCacheRef.current, lockedHipposRef.current),
            lockedHipposRef.current
          );
          restored.hippodromes = sortHippodromesByClosestTime(restored.hippodromes);
          setData(restored);
          if (restored.hippodromes[0]) {
            setSelectedHippodromeIndex(0);
            setSelectedRaceIndex(pickClosestUpcomingRaceIndex(restored.hippodromes[0]));
          }
          setHasChosenHippodrome(true);
          uiOpened = true;
        } else {
          setError(e?.message || 'Veri alınırken beklenmeyen bir hata oluştu.');
          setBgSyncStatus({ active: false, phase: 'bulletins', message: '', loaded: 0, total: 0 });
        }
      }
    } finally {
      if (bootTokenRef.current === token) {
        setLoading(false);
      }
    }
  }, []);

  const handleArchiveLatestFinishedDay = useCallback(
    async (excludeDateYmd?: string) => {
      setArchiveSyncing(true);
      setArchiveStatusMsg('Son biten yarış bültenleri, resmi sonuçlar ve 6/6 tutan kuponlar taranıyor...');
      try {
        const res = await fetchAndArchiveLatestFinishedDay(
          settingsRef.current,
          excludeDateYmd,
          firebaseUserRef.current?.uid,
          (msg) => setArchiveStatusMsg(msg),
          ganyanBotCacheRef.current,
          settingsRef.current.altiliUnitPrice ?? 1.25
        );
        setRaceArchives(res.allArchives);
        if (res.discoveredWinningCoupons.length > 0) {
          const hasNewWinner = res.discoveredWinningCoupons.some(
            (c) => !knownWinningIdsRef.current.has(c.couponId)
          );
          res.discoveredWinningCoupons.forEach((c) => knownWinningIdsRef.current.add(c.couponId));
          setWinningCoupons((prev) =>
            mergeWinningCouponLists(res.discoveredWinningCoupons, prev)
          );
          if (hasNewWinner) setIsWinningBannerClosed(false);
        }
        if (res.evaluatedHippos.length > 0 && Object.keys(ganyanBotCacheRef.current).length > 0) {
          runBotLearningCheck(res.evaluatedHippos, ganyanBotCacheRef.current, false);
        }
        if (res.archivedDate) {
          setArchiveLatestDate(res.archivedDate);
          const datesLabel = res.scannedDates
            .map((d) => `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`)
            .join(', ');
          const winSuffix =
            res.discoveredWinningCoupons.length > 0
              ? ` · ${res.discoveredWinningCoupons.length} adet 6/6 tutan kupon kaydedildi!`
              : '';
          setArchiveStatusMsg(
            `${datesLabel} bültenlerinden ${res.newRecordsCount} koşu tahmin + sonuç olarak arşivlendi${winSuffix}`
          );
        } else {
          setArchiveStatusMsg('Son 7 günde tamamlanmış ek bülten bulunamadı.');
        }
      } catch (err) {
        handleCloudError(err);
      } finally {
        setArchiveSyncing(false);
      }
    },
    [handleCloudError, runBotLearningCheck]
  );

  // Boot local IndexedDB archives (365-day IDB + shared server history + 1-year Bot cache) & Firebase Auth cloud sync
  useEffect(() => {
    let active = true;
    loadAllLocalRaceArchives()
      .then((rows) => {
        if (!active) return;
        setRaceArchives(rows);
        const pastRow = rows.find((r) => r.isYesterdayOrPast);
        if (pastRow) setArchiveLatestDate(pastRow.raceDate);
      })
      .catch(() => {});

    fetchServerPredictionHistory()
      .then((mergedRows) => {
        if (!active || mergedRows.length === 0) return;
        setRaceArchives(mergedRows);
        const pastRow = mergedRows.find((r) => r.isYesterdayOrPast);
        if (pastRow) setArchiveLatestDate(pastRow.raceDate);
      })
      .catch(() => {});

    loadGanyanBotHistoryCache()
      .then((idbBotCache) => {
        if (!active || Object.keys(idbBotCache).length === 0) return;
        setGanyanBotCache((prev) => mergeGanyanBotCaches(idbBotCache, prev));
      })
      .catch(() => {});

    loadAllLocalSimArchives()
      .then((sims) => {
        if (!active || sims.length === 0) return;
        setSimResultsMap((prev) => {
          const next = { ...prev };
          sims.forEach((s) => {
            if (!next[s.raceKey]) next[s.raceKey] = s;
          });
          return next;
        });
      })
      .catch(() => {});

    listLockedHippodromes()
      .then((records) => {
        if (!active || records.length === 0) return;
        const nextMap: Record<string, LockedHippodromeRecord> = {};
        records.forEach((rec) => {
          nextMap[rec.lockKey] = rec;
        });
        lockedHipposRef.current = nextMap;
        setLockedHipposMap(nextMap);
        const latestRec = records[0];
        if (latestRec?.lockedAtMs && latestRec.lockedAtMs > lastCalibTsRef.current) {
          lastCalibTsRef.current = latestRec.lockedAtMs;
          persistLastCalibTs(latestRec.lockedAtMs);
        }
        if (latestRec?.raceDate && !calibratedDateRef.current) {
          calibratedDateRef.current = latestRec.raceDate;
          persistCalibratedDateStr(latestRec.raceDate);
        }
        if (latestRec?.empiricalPriors) {
          setActiveEmpiricalPriors(latestRec.empiricalPriors);
        }
        setData((curr) =>
          curr
            ? applyLockedHippoOverrides(
                restoreSameDayLockedHippodromes(curr, nextMap),
                nextMap
              )
            : curr
        );
      })
      .catch(() => {});

    loadModelVersions()
      .then((versions) => {
        if (active) setModelVersions(versions);
      })
      .catch(() => {});

    loadLastCalibrationReport()
      .then((savedRep) => {
        if (active && savedRep) {
          setCalibrationReport((curr) => curr ?? savedRep);
        }
      })
      .catch(() => {});

    loadBotLearningLedger()
      .then((savedLedger) => {
        if (!active) return;
        if (savedLedger) {
          botLearningLedgerRef.current = savedLedger;
          setBotLearningLedger(savedLedger);
        }
        setBotLedgerReady(true);
      })
      .catch(() => {
        if (active) setBotLedgerReady(true);
      });

    fetchServerLockedAltiliTemplates()
      .then((serverRecords) => {
        if (!active || Object.keys(serverRecords).length === 0) return;
        setLockedAltiliTemplatesMap((prev) => {
          const merged = mergeLockedAltiliTemplatesMap(serverRecords, prev);
          lockedAltiliTemplatesRef.current = merged;
          persistLocalLockedAltiliTemplates(merged);
          return merged;
        });
      })
      .catch(() => {});

    loadModelRegistry()
      .then((registry) => {
        if (!active || !registry) return;
        const nextSegs = registry.segmentTemperatures;
        const nextCond = registry.conditionalLogitWeights as Partial<ConditionalLogitWeights> | undefined;
        const nextPriors = registry.empiricalPriors;
        const nextVer = registry.versionId || null;
        setActiveEmpiricalPriors(nextPriors);
        setActiveSegmentTemperatures(nextSegs);
        setActiveConditionalLogitWeights(nextCond);
        setActiveModelVersionId(nextVer);
        const regLocked = registry.calibrationLocked ?? true;
        calibrationLockedRef.current = regLocked;
        setCalibrationLocked(regLocked);
        setCalibrationLockedAt(registry.lockedAtMs ?? registry.updatedAt ?? null);
        if (registry.updatedAt && registry.updatedAt > lastCalibTsRef.current) {
          lastCalibTsRef.current = registry.updatedAt;
          persistLastCalibTs(registry.updatedAt);
        }

        const nextIntelOverrides = {
          empiricalPriors: nextPriors,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond,
          calibrationStatus: (nextVer ? 'calibrated' : 'research_only') as 'calibrated' | 'research_only',
          modelVersion: nextVer || 'v4.0',
          aiLearningMemory: aiLearningMemoryRef.current,
        };
        intelOverridesRef.current = nextIntelOverrides;

        const hasLocalSettings = Boolean(localStorage.getItem(SETTINGS_STORAGE_KEY));
        const hasIntelDiff = Boolean(nextPriors || nextSegs || nextCond);
        setAlgorithmSettings((prev) => {
          const next: AlgorithmSettings = hasLocalSettings
            ? {
                ...prev,
                softmaxTemperature:
                  prev.softmaxTemperature ?? registry.softmaxTemperature ?? DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature,
              }
            : {
                ...DEFAULT_ALGORITHM_SETTINGS,
                ...registry.calibratedSettings,
                softmaxTemperature:
                  registry.softmaxTemperature ?? DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature,
                simulationLuckPct: prev.simulationLuckPct,
              };
          if (!hasLocalSettings || hasIntelDiff) {
            setData((curr) =>
              curr
                ? applyLockedHippoOverrides(
                    recalculateAllPrograms(curr, next, nextIntelOverrides),
                    lockedHipposRef.current
                  )
                : curr
            );
          }
          return next;
        });
      })
      .catch(() => {});

    // Sync latest admin-published calibration from server so EVERY visitor receives the exact admin model
    fetch('/api/calibration/published')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { published?: PublishedCalibrationRecord | null } | null) => {
        if (!active || !payload?.published?.settings) return;
        const pub = payload.published;
        const pubLocked = pub.calibrationLocked ?? true;
        const pubLockedAt =
          typeof pub.lockedAtMs === 'number' ? pub.lockedAtMs : pubLocked ? pub.publishedAt : null;
        calibrationLockedRef.current = pubLocked;
        setCalibrationLocked(pubLocked);
        setCalibrationLockedAt(pubLockedAt);

        const localPublishedTs = loadPublishedCalibTs();
        const isAdminNow = Boolean(getInMemoryAdminToken());
        if (isAdminNow && pub.publishedAt <= localPublishedTs) {
          return;
        }

        const nextSegs = pub.segmentTemperatures;
        const nextCond = pub.conditionalLogitWeights as Partial<ConditionalLogitWeights> | undefined;
        const nextPriors = pub.empiricalPriors;
        const nextVer = pub.modelVersionId || null;

        if (nextPriors) setActiveEmpiricalPriors(nextPriors);
        if (nextSegs) setActiveSegmentTemperatures(nextSegs);
        if (nextCond) setActiveConditionalLogitWeights(nextCond);
        if (nextVer) setActiveModelVersionId(nextVer);
        if (pub.summaryReport) {
          setCalibrationReport(pub.summaryReport);
          saveLastCalibrationReport(pub.summaryReport).catch(() => {});
        }

        const nextIntelOverrides = {
          empiricalPriors: nextPriors,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond,
          calibrationStatus: pub.calibrationStatus || (nextVer ? 'calibrated' : 'research_only'),
          modelVersion: nextVer || 'v4.0',
          aiLearningMemory: aiLearningMemoryRef.current,
        };
        intelOverridesRef.current = nextIntelOverrides;

        persistPublishedCalibTs(pub.publishedAt);
        setPublishedCalibAt(pub.publishedAt);
        if (pub.publishedAt > lastCalibTsRef.current) {
          lastCalibTsRef.current = pub.publishedAt;
          persistLastCalibTs(pub.publishedAt);
          setLastDashCalibratedAt(pub.publishedAt);
        }

        // Purge any local stale locks older than newly published admin calibration (keep finished races frozen via preserveFinishedRacePredictions)
        const activeLocks = { ...lockedHipposRef.current };
        let locksUpdated = false;
        Object.entries(activeLocks).forEach(([k, rec]) => {
          if ((rec.lockedAtMs || 0) < pub.publishedAt) {
            delete activeLocks[k];
            locksUpdated = true;
          }
        });
        if (locksUpdated) {
          lockedHipposRef.current = activeLocks;
          setLockedHipposMap(activeLocks);
        }

        const merged: AlgorithmSettings = {
          ...DEFAULT_ALGORITHM_SETTINGS,
          ...pub.settings,
          altiliUnitPrice: pub.settings.altiliUnitPrice ?? DEFAULT_ALGORITHM_SETTINGS.altiliUnitPrice,
          simulationLuckPct: pub.settings.simulationLuckPct ?? DEFAULT_ALGORITHM_SETTINGS.simulationLuckPct,
        };
        settingsRef.current = merged;
        setAlgorithmSettings(merged);
        try {
          localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged));
        } catch {
          // Ignore storage quota errors
        }
        setData((curr) =>
          curr
            ? applyLockedHippoOverrides(
                recalculateAllPrograms(curr, merged, nextIntelOverrides),
                lockedHipposRef.current
              )
            : curr
        );
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPublishedCalibSynced(true);
      });

    let unsubCloud = () => {};
    const unsubAuth = onFirebaseUserChanged((user) => {
      firebaseUserRef.current = user;
      setFirebaseUser(user);
      unsubCloud();
      unsubCloud = () => {};

      if (user && user.emailVerified) {
        pushAllLocalArchivesToFirestore(user.uid, settingsRef.current).catch(handleCloudError);
        void pushLocalWinningCouponsToFirestore();

        unsubCloud = subscribeUserArchives(
          user.uid,
          (syncedRaces) => {
            if (active) setRaceArchives(syncedRaces);
          },
          (syncedSims) => {
            if (!active) return;
            setSimResultsMap((prev) => {
              const next = { ...prev };
              syncedSims.forEach((s) => {
                next[s.raceKey] = s;
              });
              return next;
            });
          }
        );
      }
    });

    fetchServerAiLearningState()
      .then((serverMem) => {
        if (!active || !serverMem) return;
        const merged = mergeAiLearningMemory(serverMem, aiLearningMemoryRef.current);
        aiLearningMemoryRef.current = merged;
        setAiLearningMemory(merged);
        saveLocalAiLearningMemory(merged);
        intelOverridesRef.current = {
          ...intelOverridesRef.current,
          aiLearningMemory: merged,
        };
        if (merged.totalRacesAnalyzed > 0) {
          setData((curr) =>
            curr
              ? applyLockedHippoOverrides(
                  recalculateAllPrograms(curr, settingsRef.current, intelOverridesRef.current),
                  lockedHipposRef.current
                )
              : curr
          );
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      unsubCloud();
      unsubAuth();
    };
  }, [handleCloudError]);

  const handleSignInGoogle = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithGooglePopup();
    } catch (e: any) {
      console.warn('Google giriş penceresi tamamlanamadı:', e?.message || e);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOutGoogle = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutFirebase();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const hasLoadedBulletin = Boolean(data && data.hippodromes.length > 0);
  const loadedDateKey = data?.dateStr || getDateString(0);

  // Automatically archive active bulletin races as each hippodrome streams in
  useEffect(() => {
    if (!data || data.hippodromes.length === 0) return;
    const unarchived = data.hippodromes.filter(
      (h) => !archivedHippoKeysRef.current.has(`${h.date}_${h.key}`)
    );
    if (unarchived.length === 0) return;
    unarchived.forEach((h) => archivedHippoKeysRef.current.add(`${h.date}_${h.key}`));

    Promise.all(
      unarchived.map((h) =>
        archiveLiveHippodromeBulletin(h, settingsRef.current, firebaseUserRef.current?.uid)
      )
    )
      .then((batches) => {
        const latest = batches[batches.length - 1];
        if (latest) setRaceArchives(latest);
      })
      .catch(handleCloudError);

    // Check already-finished hippodromes on load for winning 6/6 coupons
    unarchived.forEach((h) => {
      if (h.races.some((r) => raceHasOfficialResults(r))) {
        void evaluateAndSaveWinningCouponsForHippodrome(
          h,
          settingsRef.current.altiliUnitPrice ?? 1.25,
          firebaseUserRef.current?.uid,
          ganyanBotCacheRef.current,
          lockedAltiliTemplatesRef.current
        ).then((savedCoupons) => {
          if (savedCoupons.length > 0) {
            setWinningCoupons((prev) => mergeWinningCouponLists(savedCoupons, prev));
          }
        });
      }
    });
  }, [data, handleCloudError]);

  // Re-evaluate all finished 6/6 winning coupons (GanyanRadar & GanyanBot) whenever race results, payouts, locked templates, or bot predictions update
  const winningEvalSigRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!data?.hippodromes?.length) return;
    const botKeyCount = Object.keys(ganyanBotCache).length;
    const tplLockSig = Object.values(lockedAltiliTemplatesMap)
      .map((r) => `${r.lockKey}:${r.lastScratchUpdatedAtMs || r.lockedAtMs}`)
      .join('|');
    data.hippodromes.forEach((h) => {
      if (!h?.date || h.date < '20261204') return;
      const finishedCount = h.races.filter((r) => raceHasOfficialResults(r)).length;
      if (finishedCount < 6) return;
      const sig = `${finishedCount}:${h.altiliPayouts?.first?.amountTl ?? 0}:${h.altiliPayouts?.second?.amountTl ?? 0}:${botKeyCount}:${tplLockSig}`;
      const mapKey = `${h.date}_${h.key}`;
      if (winningEvalSigRef.current.get(mapKey) === sig) return;
      winningEvalSigRef.current.set(mapKey, sig);

      void evaluateAndSaveWinningCouponsForHippodrome(
        h,
        settingsRef.current.altiliUnitPrice ?? 1.25,
        firebaseUserRef.current?.uid,
        ganyanBotCache,
        lockedAltiliTemplatesMap
      ).then((savedCoupons) => {
        if (savedCoupons.length > 0) {
          const hasNewWinner = savedCoupons.some((c) => !knownWinningIdsRef.current.has(c.couponId));
          savedCoupons.forEach((c) => knownWinningIdsRef.current.add(c.couponId));
          setWinningCoupons((prev) => mergeWinningCouponLists(savedCoupons, prev));
          if (hasNewWinner) setIsWinningBannerClosed(false);
        }
      });
    });
  }, [data, ganyanBotCache, lockedAltiliTemplatesMap]);

  // Subscribe to public winning coupons feed (IndexedDB + Firestore /winningCoupons)
  useEffect(() => {
    return subscribePublicWinningCoupons((items) => {
      items.forEach((c) => knownWinningIdsRef.current.add(c.couponId));
      setWinningCoupons(items);
    });
  }, []);

  // Subscribe to shared run-once GanyanBot analyses across all users (365-day server store + Firestore)
  useEffect(() => {
    return subscribeSharedGanyanBotAnalyses(undefined, (sharedEntries) => {
      if (!sharedEntries || Object.keys(sharedEntries).length === 0) return;
      setGanyanBotCache((prev) => {
        const merged = mergeGanyanBotCaches(sharedEntries, prev);
        persistGanyanBotCache(merged);
        return merged;
      });
    });
  }, []);

  // Per-city 4-hour pre-Altılı template freeze & scratch-only replacement monitor
  useEffect(() => {
    if (!publishedCalibSynced || !data?.hippodromes?.length) return;

    const evaluateTemplateLocks = () => {
      const hippos = dataRef.current?.hippodromes || [];
      const nowMs = Date.now();
      for (const hippo of hippos) {
        if (!hippo?.races || hippo.races.length < 6) continue;
        const windows: Array<'first' | 'second'> =
          hippo.races.length >= 7 ? ['first', 'second'] : ['first'];

        for (const win of windows) {
          const timing = computeAltiliWindowTiming(hippo, win, nowMs);
          if (!timing || !timing.isWithinFourHours) continue;
          if (!hasHippodromeWindowScoredHorses(hippo, win)) continue;

          const lockKey = buildAltiliTemplateLockKey(hippo.date, hippo.key, win);
          const existing = lockedAltiliTemplatesRef.current[lockKey];

          if (!existing) {
            if (inFlightTemplateLocksRef.current.has(`create:${lockKey}`)) continue;
            const created = buildLockedAltiliRecordFromHippodrome(hippo, win, nowMs);
            if (!created) continue;
            inFlightTemplateLocksRef.current.add(`create:${lockKey}`);

            const nextMap = { ...lockedAltiliTemplatesRef.current, [lockKey]: created };
            lockedAltiliTemplatesRef.current = nextMap;
            persistLocalLockedAltiliTemplates(nextMap);
            setLockedAltiliTemplatesMap(nextMap);

            void publishLockedAltiliTemplateToServer(created, 'create')
              .then((canonical) => {
                setLockedAltiliTemplatesMap((prev) => {
                  const merged = mergeLockedAltiliTemplatesMap({ [lockKey]: canonical }, prev);
                  lockedAltiliTemplatesRef.current = merged;
                  persistLocalLockedAltiliTemplates(merged);
                  return merged;
                });
              })
              .finally(() => {
                inFlightTemplateLocksRef.current.delete(`create:${lockKey}`);
              });
          } else {
            const swapRes = applyScratchOnlyReplacements(existing, hippo);
            if (swapRes.changed) {
              const sig = `swap:${lockKey}:${swapRes.record.lastScratchUpdatedAtMs}`;
              if (inFlightTemplateLocksRef.current.has(sig)) continue;
              inFlightTemplateLocksRef.current.add(sig);

              const nextMap = { ...lockedAltiliTemplatesRef.current, [lockKey]: swapRes.record };
              lockedAltiliTemplatesRef.current = nextMap;
              persistLocalLockedAltiliTemplates(nextMap);
              setLockedAltiliTemplatesMap(nextMap);

              void publishLockedAltiliTemplateToServer(swapRes.record, 'scratch_update')
                .then((canonical) => {
                  setLockedAltiliTemplatesMap((prev) => {
                    const merged = mergeLockedAltiliTemplatesMap({ [lockKey]: canonical }, prev);
                    lockedAltiliTemplatesRef.current = merged;
                    persistLocalLockedAltiliTemplates(merged);
                    return merged;
                  });
                })
                .finally(() => {
                  inFlightTemplateLocksRef.current.delete(sig);
                });
            }
          }
        }
      }
    };

    evaluateTemplateLocks();
    const timer = window.setInterval(evaluateTemplateLocks, 60_000);
    return () => window.clearInterval(timer);
  }, [data, publishedCalibSynced]);

  // Persist same-day bulletin in IndexedDB (debounced to avoid rapid serialization overhead)
  useEffect(() => {
    if (!data || !data.dateStr || data.dateStr !== getDateString(0) || data.hippodromes.length === 0) {
      return;
    }
    const snapshotDate = data.dateStr;
    const snapshotHippos = data.hippodromes;
    const timer = window.setTimeout(() => {
      void saveSameDayBulletinSnapshot(snapshotDate, snapshotHippos);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [data]);

  // Quietly prefetch past race histories for the active race so clicking any horse opens instantaneously
  useEffect(() => {
    if (!data || data.hippodromes.length === 0) return;
    const activeHippo = data.hippodromes[selectedHippodromeIndex];
    const activeRace = activeHippo?.races?.[selectedRaceIndex];
    if (!activeHippo || !activeRace) return;

    const missingHorses = activeRace.horses.filter(
      (h) =>
        !h.scratched &&
        h.id &&
        h.id !== '0' &&
        /^\d+$/.test(h.id) &&
        (!h.pastRaces || h.pastRaces.length === 0)
    );
    if (missingHorses.length === 0) return;

    const enrichId = `${activeHippo.date}_${activeHippo.key}_${activeRace.number}`;
    if (inFlightEnrichKeysRef.current.has(enrichId)) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (inFlightEnrichKeysRef.current.has(enrichId)) return;
      void (async () => {
        const fetchedMap = new Map<string, Awaited<ReturnType<typeof fetchHorseHistoryDetail>>>();
        let cursor = 0;
        const worker = async () => {
          while (!cancelled && cursor < missingHorses.length) {
            const h = missingHorses[cursor++];
            try {
              const detail = await fetchHorseHistoryDetail(h.id, {
                raceDate: activeRace.raceDate || activeHippo.date,
                daysSinceLastRace: h.daysSinceLastRace,
              });
              if (
                !cancelled &&
                (detail.pastRaces.length > 0 || detail.gallops.length > 0 || detail.surfaceStats.length > 0)
              ) {
                fetchedMap.set(h.id, detail);
              }
            } catch {
              // Ignore single-horse prefetch errors silently
            }
          }
        };
        await Promise.all([worker()]);
        if (cancelled || fetchedMap.size === 0) return;

        setData((prev) => {
          if (!prev) return prev;
          let changed = false;
          const nextHippos = prev.hippodromes.map((hippo) => ({
            ...hippo,
            races: hippo.races.map((r) => {
              if (!r.horses.some((hr) => fetchedMap.has(hr.id))) return r;
              return {
                ...r,
                horses: r.horses.map((hr) => {
                  const detail = fetchedMap.get(hr.id);
                  if (!detail) return hr;
                  if ((hr.pastRaces?.length || 0) >= detail.pastRaces.length && hr.pastRaces && hr.pastRaces.length > 0) {
                    return hr;
                  }
                  changed = true;
                  const racePast = filterPastRacesBeforeRace(
                    detail.pastRaces,
                    r.raceDate || hippo.date,
                    r.code
                  );
                  return {
                    ...hr,
                    pastRaces: racePast,
                    surfaceStats: detail.surfaceStats,
                    gallops: detail.gallops,
                  };
                }),
              };
            }),
          }));
          return changed ? { ...prev, hippodromes: nextHippos } : prev;
        });
      })();
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [data?.dateStr, data?.hippodromes?.length, selectedHippodromeIndex, selectedRaceIndex]);

  // Harvest yesterday/latest finished racing day only after background bulletin sync settles
  useEffect(() => {
    if (!hasLoadedBulletin || bgSyncStatus.active || harvestedPastSessionRef.current) return;
    harvestedPastSessionRef.current = true;
    const timerId = window.setTimeout(() => {
      handleArchiveLatestFinishedDay(loadedDateKey);
    }, 2500);
    return () => window.clearTimeout(timerId);
  }, [hasLoadedBulletin, bgSyncStatus.active, loadedDateKey, handleArchiveLatestFinishedDay]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Quietly check whether any races in the active hippodrome have already officially finished on TJK
  useEffect(() => {
    if (!data || data.hippodromes.length === 0) return;
    const hippo = data.hippodromes[selectedHippodromeIndex];
    if (!hippo) return;
    const hKey = `${hippo.date}_${hippo.key}`;
    if (checkedOfficialHipposRef.current.has(hKey)) return;
    checkedOfficialHipposRef.current.add(hKey);

    let cancelled = false;
    fetchOfficialResultsForHippodrome(hippo)
      .then((updatedHippo) => {
        if (!cancelled) {
          setLastAutoResultsSyncAt(Date.now());
          if (updatedHippo) {
            mergeUpdatedHippodromeResults(updatedHippo);
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [data, selectedHippodromeIndex, mergeUpdatedHippodromeResults]);

  // Continuously auto-poll official TJK results every 60s for races whose scheduled Turkey post time has passed
  useEffect(() => {
    if (!hasLoadedBulletin) return;

    const shouldAutoPollHippodrome = (hippo: Hippodrome): boolean => {
      if (!hippo?.races?.length) return false;
      const trNow = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const trYmd = trNow.toISOString().slice(0, 10).replace(/-/g, '');
      const trMinutes = trNow.getUTCHours() * 60 + trNow.getUTCMinutes();
      if (hippo.date > trYmd) return false;
      const finishedCount = hippo.races.filter((r) => raceHasOfficialResults(r)).length;
      if (
        finishedCount >= 6 &&
        (!hippo.altiliPayouts?.first?.amountTl ||
          (hippo.races.length >= 7 && !hippo.altiliPayouts?.second?.amountTl))
      ) {
        return true;
      }
      return hippo.races.some((r) => {
        if (raceHasOfficialResults(r)) return false;
        if (hippo.date < trYmd) return true;
        const m = String(r.time || '').trim().match(/^(\d{1,2})[:.](\d{2})$/);
        if (!m) return false;
        const raceMin = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
        return trMinutes >= raceMin + 2;
      });
    };

    const runAutoResultsPoll = async () => {
      if (autoResultsPollingRef.current) return;
      const hippos = dataRef.current?.hippodromes || [];
      if (hippos.length === 0) return;

      const activeIdx = selectedHippodromeIndexRef.current;
      const orderedHippos = [
        ...(hippos[activeIdx] ? [hippos[activeIdx]] : []),
        ...hippos.filter((_, idx) => idx !== activeIdx),
      ];
      const candidates = orderedHippos.filter(shouldAutoPollHippodrome);
      if (candidates.length === 0) return;

      autoResultsPollingRef.current = true;
      try {
        // Prioritize active hippodrome + up to 4 other eligible hippodromes per cycle
        for (const hippo of candidates.slice(0, 5)) {
          const updatedHippo = await fetchOfficialResultsForHippodrome(hippo).catch(() => null);
          if (updatedHippo) {
            mergeUpdatedHippodromeResults(updatedHippo);
          }
        }
        setLastAutoResultsSyncAt(Date.now());
      } finally {
        autoResultsPollingRef.current = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runAutoResultsPoll();
    }, 3500);
    const intervalId = window.setInterval(() => {
      void runAutoResultsPoll();
    }, 60_000);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [hasLoadedBulletin, mergeUpdatedHippodromeResults]);

  // Evaluate cached GanyanBot predictions automatically when official TJK results arrive
  useEffect(() => {
    if (!botLedgerReady || !data?.hippodromes?.length || Object.keys(ganyanBotCache).length === 0) {
      return;
    }
    const hasAnyFinishedMatch = data.hippodromes.some(
      (h) =>
        Object.keys(ganyanBotCache).some((k) => k.startsWith(`${h.date}_${h.key}_`)) &&
        h.races.some((r) => raceHasOfficialResults(r))
    );
    if (!hasAnyFinishedMatch) return;
    runBotLearningCheck(data.hippodromes, ganyanBotCache, false);
  }, [botLedgerReady, data, ganyanBotCache, runBotLearningCheck]);

  // Automatic end-of-day results saving & self-learning calibration pass when cities complete
  useEffect(() => {
    if (!hasLoadedBulletin || !data?.hippodromes?.length) return;

    const completedHippos = data.hippodromes.filter(
      (h) => h.races.length > 0 && h.races.every((r) => raceHasOfficialResults(r))
    );
    if (completedHippos.length === 0) return;

    const unsavedCompleted = completedHippos.filter(
      (h) => !eodSavedHippoKeysRef.current.has(`${h.date}_${h.key}`)
    );

    if (unsavedCompleted.length > 0) {
      unsavedCompleted.forEach((h) => {
        eodSavedHippoKeysRef.current.add(`${h.date}_${h.key}`);
        void archiveLiveHippodromeBulletin(
          h,
          settingsRef.current,
          firebaseUserRef.current?.uid
        )
          .then((mergedRows) => {
            if (mergedRows?.length) setRaceArchives(mergedRows);
          })
          .catch(() => {});

        const modelVer = intelOverridesRef.current.modelVersion || 'e2_v4';
        h.races.forEach((raceItem) => {
          if (raceItem.hasOfficialResults) {
            void freezeOrLoadRaceSnapshot({
              race: raceItem,
              hippoKey: h.key,
              raceDate: h.date,
              modelVersion: modelVer,
            });
          }
        });

        void evaluateAndSaveWinningCouponsForHippodrome(
          h,
          settingsRef.current.altiliUnitPrice ?? 1.25,
          firebaseUserRef.current?.uid,
          ganyanBotCacheRef.current,
          lockedAltiliTemplatesRef.current
        ).then((savedCoupons) => {
          if (savedCoupons.length > 0) {
            savedCoupons.forEach((c) => knownWinningIdsRef.current.add(c.couponId));
            setWinningCoupons((prev) => mergeWinningCouponLists(savedCoupons, prev));
          }
        });
      });

      if (Object.keys(ganyanBotCacheRef.current).length > 0) {
        runBotLearningCheck(data.hippodromes, ganyanBotCacheRef.current, false);
      }
    }

    const learningSig = `${data.dateStr}_${completedHippos.map((h) => h.key).sort().join(',')}`;
    let alreadyLearnedSig = '';
    try {
      alreadyLearnedSig = localStorage.getItem('ganyanradar_eod_selflearn_sig_v1') || '';
    } catch {
      alreadyLearnedSig = '';
    }
    if (alreadyLearnedSig === learningSig || eodSelfLearnInFlightRef.current) return;

    eodSelfLearnInFlightRef.current = true;
    const runEodSelfLearn = async () => {
      try {
        // 1) Refresh empirical jockey/trainer/sire priors from latest 365-day archives
        const archiveRows = raceArchivesRef.current;
        if (archiveRows.length > 0) {
          const freshArchivePriors = deriveArchiveEmpiricalPriors(archiveRows);
          const mergedPriors = mergeEmpiricalEntityPriors(
            intelOverridesRef.current.empiricalPriors,
            freshArchivePriors
          );
          if (mergedPriors) {
            setActiveEmpiricalPriors(mergedPriors);
            intelOverridesRef.current = {
              ...intelOverridesRef.current,
              empiricalPriors: mergedPriors,
            };
          }
        }

        // 2) If admin calibration is NOT locked, execute background self-learning weight/conditional refinement
        if (!calibrationLockedRef.current) {
          const report = await runMultiDayCalibration(
            settingsRef.current,
            10,
            undefined,
            data.hippodromes,
            undefined,
            { useAiSync: false }
          ).catch(() => null);

          if (report) {
            setCalibrationReport(report);
            saveLastCalibrationReport(report).catch(() => {});
            const nextPriors = mergeEmpiricalEntityPriors(
              report.empiricalPriors,
              intelOverridesRef.current.empiricalPriors
            );
            const nextSegs = report.selfCalSummary?.segmentTemperatures;
            const nextCond = report.conditionalLogitWeights as
              | Partial<ConditionalLogitWeights>
              | undefined;
            const nextIntel = {
              empiricalPriors: nextPriors,
              segmentTemperatures: nextSegs,
              conditionalLogitWeights: nextCond,
              calibrationStatus: 'calibrated' as const,
              modelVersion: report.modelRegistryVersion || 'e2_eod',
            };
            intelOverridesRef.current = nextIntel;
            setActiveEmpiricalPriors(nextPriors);
            setActiveSegmentTemperatures(nextSegs);
            setActiveConditionalLogitWeights(nextCond);
            handleSettingsChange({
              ...report.calibratedSettings,
              simulationLuckPct: settingsRef.current.simulationLuckPct,
              altiliUnitPrice:
                settingsRef.current.altiliUnitPrice ?? DEFAULT_ALGORITHM_SETTINGS.altiliUnitPrice,
            });
          }
        }

        try {
          localStorage.setItem('ganyanradar_eod_selflearn_sig_v1', learningSig);
        } catch {
          // Ignore storage quota errors
        }
        setArchiveStatusMsg(
          `Gün sonu: ${completedHippos.length} hipodrom resmi sonuçları arşivlendi ve model öz-öğrenimi güncellendi.`
        );
      } finally {
        eodSelfLearnInFlightRef.current = false;
      }
    };

    const timer = window.setTimeout(() => {
      void runEodSelfLearn();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [hasLoadedBulletin, data, handleSettingsChange, runBotLearningCheck]);

  // Analyze a finished race (surprise autopsy) via AI and propagate learned AGF-free rules to upcoming races
  const handleAnalyzeRaceAutopsy = useCallback(
    async (raceIdx: number, hippoIdxOverride?: number, opts?: { silent?: boolean }) => {
      const targetHippoIdx =
        typeof hippoIdxOverride === 'number' ? hippoIdxOverride : selectedHippodromeIndexRef.current;
      const targetHippo = dataRef.current?.hippodromes?.[targetHippoIdx];
      const targetRace = targetHippo?.races?.[raceIdx];
      if (!targetHippo || !targetRace || !raceHasOfficialResults(targetRace)) return;

      const raceKey = buildRaceLearningKey(targetHippo, targetRace.number);
      if (!opts?.silent) {
        setAiLearningError(null);
      }
      setAiLearningBusyKey(raceKey);

      try {
        const res = await requestAiPostRaceAutopsy(targetRace, targetHippo, userGeminiApiKey);
        const mergedMem = mergeAiLearningMemory(res.memory, aiLearningMemoryRef.current);
        aiLearningMemoryRef.current = mergedMem;
        setAiLearningMemory(mergedMem);
        saveLocalAiLearningMemory(mergedMem);

        const nextIntel = {
          ...intelOverridesRef.current,
          aiLearningMemory: mergedMem,
        };
        intelOverridesRef.current = nextIntel;

        setData((curr) =>
          curr
            ? applyLockedHippoOverrides(
                recalculateAllPrograms(curr, settingsRef.current, nextIntel),
                lockedHipposRef.current
              )
            : curr
        );
      } catch (err: any) {
        if (!opts?.silent) {
          setAiLearningError(err?.message || 'AI sonuç analizi şu an tamamlanamadı.');
        }
      } finally {
        setAiLearningBusyKey((curr) => (curr === raceKey ? null : curr));
      }
    },
    [userGeminiApiKey]
  );

  // Automatic surprise detection when official TJK results arrive: analyze upset races in background
  useEffect(() => {
    if (!hasLoadedBulletin || !data?.hippodromes?.length) return;
    const candidates: Array<{ hippoIdx: number; raceIdx: number; raceKey: string }> = [];

    data.hippodromes.forEach((h, hIdx) => {
      h.races.forEach((r, rIdx) => {
        if (!raceHasOfficialResults(r)) return;
        const raceKey = buildRaceLearningKey(h, r.number);
        if (aiLearningMemoryRef.current.autopsies[raceKey]) return;
        if (autoAnalyzedSurpriseKeysRef.current.has(raceKey)) return;

        const active = (r.horses || []).filter((hs) => !hs.scratched);
        const winner = active.find((hs) => hs.officialResult?.rank === 1);
        if (!winner) return;
        const byPred = [...active].sort((a, b) => b.predictionScore - a.predictionScore);
        const predRank = byPred.findIndex((hs) => hs.id === winner.id) + 1;
        const gny = winner.officialResult?.ganyan || winner.ganyan || 0;
        if (predRank >= 5 || (predRank >= 4 && gny >= 8.0)) {
          candidates.push({ hippoIdx: hIdx, raceIdx: rIdx, raceKey });
        }
      });
    });

    if (candidates.length === 0) return;
    const first = candidates[0];
    autoAnalyzedSurpriseKeysRef.current.add(first.raceKey);
    const timer = window.setTimeout(() => {
      void handleAnalyzeRaceAutopsy(first.raceIdx, first.hippoIdx, { silent: true });
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [hasLoadedBulletin, data, handleAnalyzeRaceAutopsy]);

  // Fetch official TJK race results and reveal the table's "Sonuç" column when clicked
  const handleFetchOfficialResults = useCallback(
    async (hippo: Hippodrome) => {
      const hKey = `${hippo.date}_${hippo.key}`;
      setResultsRefreshing(true);
      try {
        const updatedHippo = await fetchOfficialResultsForHippodrome(hippo);
        setRevealedResultsKeys((prev) => ({ ...prev, [hKey]: true }));
        mergeUpdatedHippodromeResults(updatedHippo);
        setLastAutoResultsSyncAt(Date.now());
      } catch {
        // Non-fatal if results page hasn't populated yet
      } finally {
        setResultsRefreshing(false);
      }
    },
    [mergeUpdatedHippodromeResults]
  );

  // Lock ALL loaded hippodromes/bulletins globally with a calibrated model
  const lockAllHippodromesGlobally = useCallback(
    async (
      calibratedSettings: AlgorithmSettings,
      daysTarget: number,
      report: CalibrationReport | null,
      intelParams: {
        empiricalPriors?: EmpiricalEntityPriors;
        segmentTemperatures?: Record<string, number>;
        conditionalLogitWeights?: Partial<ConditionalLogitWeights>;
        calibrationStatus: 'calibrated' | 'research_only';
        modelVersion: string;
      },
      nowTs: number,
      overwrite = true
    ) => {
      const hippos = dataRef.current?.hippodromes || [];
      if (hippos.length === 0) return;

      const nextLocksMap: Record<string, LockedHippodromeRecord> = {
        ...lockedHipposRef.current,
      };

      for (let hIdx = 0; hIdx < hippos.length; hIdx++) {
        const hippo = hippos[hIdx];
        const lockKey = `${hippo.date}_${hippo.key}`;
        handledCalibKeysRef.current.add(lockKey);
        persistHandledCalibKey(lockKey);

        if (!overwrite && nextLocksMap[lockKey]) continue;

        const hippoBenchmarks = buildHippodromeSurfaceBenchmarks([hippo]);
        const causalRaces: Race[] = [];
        const lockedRaces = hippo.races.map((r) => {
          if (raceHasOfficialResults(r) && r.horses.some((h) => h.predictionScore > 0)) {
            causalRaces.push(r);
            enrichedRaceKeysRef.current.add(`${hippo.key}_${r.number}`);
            return r;
          }
          const scored = scoreRaceHorses(r, hippo.city, calibratedSettings, {
            causalCardRaces: causalRaces,
            hourlyWeather: hippo.weather?.hourly || null,
            hippoBenchmarks,
            referenceDateYmd: r.raceDate || hippo.date,
            empiricalPriors: intelParams.empiricalPriors,
            segmentTemperatures: intelParams.segmentTemperatures,
            conditionalLogitWeights: intelParams.conditionalLogitWeights,
            calibrationStatus: intelParams.calibrationStatus,
            modelVersion: intelParams.modelVersion,
            monteCarloIterations: 5000,
          });
          causalRaces.push(scored);
          enrichedRaceKeysRef.current.add(`${hippo.key}_${r.number}`);
          return scored;
        });

        const newRecord: LockedHippodromeRecord = {
          lockKey,
          raceDate: hippo.date,
          hippoKey: hippo.key,
          hippodromeName: hippo.name,
          lockedAtMs: nowTs,
          calibrationDays: daysTarget,
          modelVersionId: intelParams.modelVersion,
          calibratedSettings,
          softmaxTemperature:
            calibratedSettings.softmaxTemperature ?? report?.calibrationTemperature ?? 0.90,
          segmentTemperatures: intelParams.segmentTemperatures,
          conditionalLogitWeights: intelParams.conditionalLogitWeights as
            | Record<string, number>
            | undefined,
          empiricalPriors: intelParams.empiricalPriors,
          calibrationSummary: {
            daysAnalyzed: report?.daysAnalyzed ?? daysTarget,
            totalRacesAnalyzed: report?.totalRacesAnalyzed ?? 0,
            beforeLogLoss: report?.beforeMetrics.logLoss,
            afterLogLoss: report?.afterMetrics.logLoss,
            afterEcePct: report?.afterMetrics.ecePct,
            afterTop1PlaceRatePct: report?.afterMetrics.top1PlaceRatePct,
            afterTop3CoveragePct: report?.afterMetrics.top3CoveragePct,
          },
          lockedRaces,
        };

        const saved = await saveLockedHippodrome(newRecord, overwrite);
        nextLocksMap[lockKey] = saved.record;

        archiveLiveHippodromeBulletin(
          { ...hippo, races: saved.record.lockedRaces },
          calibratedSettings,
          firebaseUserRef.current?.uid
        )
          .then(setRaceArchives)
          .catch(handleCloudError);
      }

      lockedHipposRef.current = nextLocksMap;
      setLockedHipposMap(nextLocksMap);
      setData((prev) => (prev ? applyLockedHippoOverrides(prev, nextLocksMap) : prev));
    },
    [handleCloudError]
  );

  // Unlock all globally locked bulletins so live slider adjustments take effect across all hippodromes
  const handleUnlockAllBulletins = useCallback(async () => {
    await clearLockedHippodromes();
    lockedHipposRef.current = {};
    setLockedHipposMap({});
    setDashCalibMsg('Bülten kilidi açıldı — tüm hipodromlar güncel ayarlarla serbest.');
    setData((prev) =>
      prev ? recalculateAllPrograms(prev, settingsRef.current, intelOverridesRef.current) : prev
    );
  }, []);

  // Run Global Multi-Day Calibration against last 10 or 20 racing bulletins & lock ALL hippodromes (Admin-Only)
  const handleRunCalibration = useCallback(
    async (daysTarget = 20, opts?: { openLockboxNow?: boolean }) => {
      if (!getInMemoryAdminToken()) return;
      setCalibrationRunning(true);
      setDashCalibrating(true);
      setCalibrationError(null);
      setCalibrationProgress(`TJK son ${daysTarget} yarış günü ve günlük yarış sonuçları taranıyor...`);
      setDashCalibMsg(`Son ${daysTarget} gün taranıyor ve tüm bültenler kalibre ediliyor...`);
      setCalibProgressDetail({
        phase: 'scanning',
        progressPct: 4,
        daysScanned: 0,
        daysTarget,
        racesCollected: 0,
        stepLabel: 'Veri Tarama',
        message: `TJK son ${daysTarget} yarış günü ve günlük yarış sonuçları taranıyor...`,
      });
      try {
        const report = await runMultiDayCalibration(
          settingsRef.current,
          daysTarget,
          (msg) => {
            setCalibrationProgress(msg);
            setDashCalibMsg(msg);
          },
          dataRef.current?.hippodromes || [],
          (detail) => setCalibProgressDetail(detail),
          { openLockboxNow: opts?.openLockboxNow }
        );
        setCalibrationReport(report);
        saveLastCalibrationReport(report).catch(() => {});
        const nextCond = report.conditionalLogitWeights as Partial<ConditionalLogitWeights> | undefined;
        const nextSegs = report.segmentTemperatures;
        const nextPriors = report.empiricalPriors;
        const nextVer = report.modelVersionId || `v4_${daysTarget}d`;
        const nextCalibStatus: 'calibrated' | 'research_only' = report.promotionGate?.promoted
          ? 'calibrated'
          : 'research_only';
        const calibratedSettings: AlgorithmSettings = {
          ...report.calibratedSettings,
          simulationLuckPct: settingsRef.current.simulationLuckPct,
          altiliUnitPrice:
            settingsRef.current.altiliUnitPrice ?? DEFAULT_ALGORITHM_SETTINGS.altiliUnitPrice,
        };

        setActiveEmpiricalPriors(nextPriors);
        setActiveSegmentTemperatures(nextSegs);
        setActiveConditionalLogitWeights(nextCond);
        setActiveModelVersionId(nextVer);
        const nextIntel = {
          empiricalPriors: nextPriors,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond,
          calibrationStatus: nextCalibStatus,
          modelVersion: nextVer,
        };
        intelOverridesRef.current = nextIntel;
        handleSettingsChange(calibratedSettings, { bypassLock: true });
        loadModelVersions().then(setModelVersions).catch(() => {});

        const nowTs = Date.now();
        lastCalibTsRef.current = nowTs;
        persistLastCalibTs(nowTs);
        calibrationLockedRef.current = true;
        setCalibrationLocked(true);
        setCalibrationLockedAt(nowTs);
        const todayKey = dataRef.current?.dateStr || getDateString(0);
        calibratedDateRef.current = todayKey;
        persistCalibratedDateStr(todayKey);

        setCalibProgressDetail({
          phase: 'locking',
          progressPct: 92,
          daysScanned: report.daysAnalyzed,
          daysTarget,
          racesCollected: report.totalRacesAnalyzed,
          stepLabel: 'Tüm Bültenler Sabitleniyor',
          message: 'Kalibreli değerleme tüm hipodromlara ve Altılı şablonlarına uygulanıyor...',
        });

        await lockAllHippodromesGlobally(
          calibratedSettings,
          daysTarget,
          report,
          nextIntel,
          nowTs,
          true
        );

        await publishCalibrationSnapshot({
          settings: calibratedSettings,
          modelVersionId: nextVer,
          calibrationStatus: nextCalibStatus,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond as Record<string, number> | undefined,
          empiricalPriors: nextPriors,
          summaryReport: report,
          calibrationLocked: true,
          lockedAtMs: nowTs,
        });

        setLastDashCalibratedAt(nowTs);
        setDashCalibMsg(
          `${daysTarget} günlük global kalibrasyon tamamlandı — kalibrasyon ve tüm bültenler kilitlendi.`
        );
        setCalibProgressDetail({
          phase: 'done',
          progressPct: 100,
          daysScanned: report.daysAnalyzed,
          daysTarget,
          racesCollected: report.totalRacesAnalyzed,
          stepLabel: 'Tüm Bültenler Kilitlendi',
          message: `${report.daysAnalyzed} gün · ${report.totalRacesAnalyzed} koşu analizi tüm bültenlere uygulandı ve kilitlendi.`,
        });
      } catch (e: any) {
        const msg = e?.message || 'Kalibrasyon sırasında bir hata oluştu.';
        setCalibrationError(msg);
        setDashCalibMsg(msg);
      } finally {
        setCalibrationRunning(false);
        setDashCalibrating(false);
      }
    },
    [handleSettingsChange, lockAllHippodromesGlobally, publishCalibrationSnapshot]
  );

  const handleRollbackModelVersion = useCallback(
    async (versionId: string) => {
      const target = await rollbackToModelVersion(versionId);
      if (!target) return;
      const versions = await loadModelVersions();
      setModelVersions(versions);
      const nextCond = target.conditionalLogitWeights as Partial<ConditionalLogitWeights> | undefined;
      setActiveEmpiricalPriors(target.empiricalPriors);
      setActiveSegmentTemperatures(target.segmentTemperatures);
      setActiveConditionalLogitWeights(nextCond);
      setActiveModelVersionId(target.versionId);
      intelOverridesRef.current = {
        empiricalPriors: target.empiricalPriors,
        segmentTemperatures: target.segmentTemperatures,
        conditionalLogitWeights: nextCond,
        calibrationStatus: 'calibrated',
        modelVersion: target.versionId,
      };
      const nowTs = Date.now();
      lastCalibTsRef.current = nowTs;
      persistLastCalibTs(nowTs);
      calibrationLockedRef.current = true;
      setCalibrationLocked(true);
      setCalibrationLockedAt(nowTs);
      const nextSettings: AlgorithmSettings = {
        ...target.calibratedSettings,
        softmaxTemperature: target.softmaxTemperature,
        simulationLuckPct: settingsRef.current.simulationLuckPct,
      };
      handleSettingsChange(nextSettings, { bypassLock: true });
      await publishCalibrationSnapshot({
        settings: nextSettings,
        modelVersionId: target.versionId,
        calibrationStatus: 'calibrated',
        segmentTemperatures: target.segmentTemperatures,
        conditionalLogitWeights: nextCond as Record<string, number> | undefined,
        empiricalPriors: target.empiricalPriors,
        summaryReport: calibrationReport,
        calibrationLocked: true,
        lockedAtMs: nowTs,
      });
    },
    [calibrationReport, handleSettingsChange, publishCalibrationSnapshot]
  );

  // Automatically enrich the currently viewed race with real TJK past-race histories & gallops
  // Keyed strictly on the active race identity so background weather/bulletin updates NEVER cancel in-flight fetches!
  const activeEnrichHippo = data?.hippodromes?.[selectedHippodromeIndex];
  const activeEnrichRace = activeEnrichHippo?.races?.[selectedRaceIndex];
  const activeEnrichIdentity =
    activeEnrichHippo && activeEnrichRace
      ? `${activeEnrichHippo.date}_${activeEnrichHippo.key}_${activeEnrichRace.number}`
      : '';
  const activeEnrichNumericRunners = activeEnrichRace
    ? activeEnrichRace.horses.filter((h) => !h.scratched && h.id && h.id !== '0' && /^\d+$/.test(h.id))
    : [];
  const activeEnrichNumericIdsCount = activeEnrichNumericRunners.length;
  const activeEnrichAlreadyPopulated =
    activeEnrichNumericRunners.length > 0 &&
    activeEnrichNumericRunners.every(
      (h) =>
        Boolean(h.scoreBreakdown?.isHistoryEnriched) ||
        (h.pastRaces?.length || 0) > 0 ||
        (h.gallops?.length || 0) > 0
    );

  useEffect(() => {
    if (!activeEnrichIdentity || activeEnrichNumericIdsCount === 0) return;
    const hippo = dataRef.current?.hippodromes?.[selectedHippodromeIndex];
    const race = hippo?.races?.[selectedRaceIndex];
    if (!hippo || !race) return;

    const lockKey = `${hippo.date}_${hippo.key}`;
    const raceKey = `${hippo.key}_${race.number}`;
    const isLocked = Boolean(lockedHipposRef.current[lockKey]);

    if (activeEnrichAlreadyPopulated) {
      enrichedRaceKeysRef.current.add(raceKey);
      return;
    }
    if (enrichedRaceKeysRef.current.has(raceKey) || inFlightEnrichKeysRef.current.has(activeEnrichIdentity)) {
      return;
    }

    inFlightEnrichKeysRef.current.add(activeEnrichIdentity);
    setIsEnriching(true);
    setEnrichProgress({ loaded: 0, total: activeEnrichNumericIdsCount });

    const targetHippoIdx = selectedHippodromeIndex;
    const targetRaceIdx = selectedRaceIndex;

    enrichRaceWithHistories(
      race,
      hippo.city,
      settingsRef.current,
      (loaded, total) => {
        setEnrichProgress({ loaded, total });
      },
      {
        causalCardRaces: hippo.races,
        hourlyWeather: hippo.weather?.hourly || null,
        ...intelOverridesRef.current,
      }
    )
      .then((updatedRace) => {
        const hasAnyLoaded = updatedRace.horses.some(
          (h) => (h.pastRaces?.length || 0) > 0 || (h.gallops?.length || 0) > 0
        );
        if (hasAnyLoaded) {
          enrichedRaceKeysRef.current.add(raceKey);
        }
        let updatedHippoForArchive: Hippodrome | null = null;
        setData((prev) => {
          if (!prev) return prev;
          const nextHippos = prev.hippodromes.map((h, hIdx) => {
            if (hIdx !== targetHippoIdx) return h;
            const nextRaces = h.races.map((r, rIdx) => {
              if (rIdx !== targetRaceIdx) return r;
              if (isLocked || raceHasOfficialResults(r)) {
                // Hydrate display-only past races/gallops onto locked/finished horses without altering locked predictions
                return {
                  ...r,
                  horses: r.horses.map((eh) => {
                    const uh = updatedRace.horses.find((x) => x.id === eh.id);
                    if (!uh) return eh;
                    return {
                      ...eh,
                      pastRaces: uh.pastRaces,
                      surfaceStats: uh.surfaceStats,
                      gallops: uh.gallops,
                    };
                  }),
                };
              }
              return updatedRace;
            });
            const nextH: Hippodrome = { ...h, races: nextRaces };
            updatedHippoForArchive = nextH;
            return nextH;
          });
          return { ...prev, hippodromes: nextHippos };
        });
        if (updatedHippoForArchive && !isLocked && hasAnyLoaded) {
          archiveLiveHippodromeBulletin(
            updatedHippoForArchive,
            settingsRef.current,
            firebaseUserRef.current?.uid
          )
            .then(setRaceArchives)
            .catch(handleCloudError);
        }
        if (hasAnyLoaded) {
          const nextRace = hippo.races?.[targetRaceIdx + 1];
          if (nextRace) {
            prefetchRaceHistories(nextRace);
          }
        }
      })
      .finally(() => {
        inFlightEnrichKeysRef.current.delete(activeEnrichIdentity);
        setIsEnriching(false);
      });
  }, [
    activeEnrichIdentity,
    activeEnrichNumericIdsCount,
    activeEnrichAlreadyPopulated,
    selectedHippodromeIndex,
    selectedRaceIndex,
    handleCloudError,
  ]);

  // Enrich ALL races of a hippodrome in sequence so Dashboard templates & spotlights use real past races & gallops
  const enrichHippodromeAllRaces = useCallback(
    async (
      hippoIdx: number,
      targetResponse?: FullResponse | null,
      activeSettings?: AlgorithmSettings
    ) => {
      const sourceData = targetResponse || dataRef.current;
      const hippo = sourceData?.hippodromes?.[hippoIdx];
      if (!hippo) return;
      const lockKey = `${hippo.date}_${hippo.key}`;
      if (lockedHipposRef.current[lockKey]) return;

      const effectiveSettings = activeSettings || settingsRef.current;
      for (let rIdx = 0; rIdx < hippo.races.length; rIdx++) {
        if (lockedHipposRef.current[lockKey]) break;
        const race = hippo.races[rIdx];
        const raceKey = `${hippo.key}_${race.number}`;
        if (enrichedRaceKeysRef.current.has(raceKey)) continue;
        if (raceHasOfficialResults(race)) {
          enrichedRaceKeysRef.current.add(raceKey);
          continue;
        }

        setDashCalibMsg(`Koşular analiz ediliyor (${rIdx + 1}/${hippo.races.length})...`);
        try {
          const updatedRace = await enrichRaceWithHistories(
            race,
            hippo.city,
            effectiveSettings,
            undefined,
            {
              causalCardRaces: hippo.races,
              hourlyWeather: hippo.weather?.hourly || null,
              ...intelOverridesRef.current,
            }
          );
          enrichedRaceKeysRef.current.add(raceKey);
          setData((prev) => {
            if (!prev || lockedHipposRef.current[lockKey]) return prev;
            return {
              ...prev,
              hippodromes: prev.hippodromes.map((h, i) => {
                if (i !== hippoIdx) return h;
                return {
                  ...h,
                  races: h.races.map((r, ri) => (ri === rIdx ? updatedRace : r)),
                };
              }),
            };
          });
        } catch {
          // Keep going on individual race fetch issues
        }
      }
      setDashCalibMsg('');
    },
    []
  );

  // Calibrate 20 days globally and lock ALL hippodromes/bulletins permanently
  const handleStartCalibrateAndLock = useCallback(
    async (hippoIdx: number) => {
      const targetHippo = dataRef.current?.hippodromes?.[hippoIdx];
      if (!targetHippo) return;
      const lockKey = `${targetHippo.date}_${targetHippo.key}`;
      const allLocked = (dataRef.current?.hippodromes || []).every((h) =>
        Boolean(lockedHipposRef.current[`${h.date}_${h.key}`])
      );
      if (allLocked && lockedHipposRef.current[lockKey]) {
        setCalibModalStage('completed');
        return;
      }

      setCalibModalStage('running');
      setCalibModalError(null);
      setCalibProgressDetail({
        phase: 'scanning',
        progressPct: 4,
        daysScanned: 0,
        daysTarget: 20,
        racesCollected: 0,
        stepLabel: 'Son 20 Gün TJK Arşivi',
        message: 'Tüm bültenler için son 20 yarış günü ve resmi sonuçlar taranıyor...',
      });

      try {
        const report = await runMultiDayCalibration(
          settingsRef.current,
          20,
          (msg) => setCalibrationProgress(msg),
          dataRef.current?.hippodromes || [],
          (detail) => setCalibProgressDetail(detail)
        );
        setCalibrationReport(report);
        saveLastCalibrationReport(report).catch(() => {});
        loadModelVersions().then(setModelVersions).catch(() => {});

        const nextCond = report.conditionalLogitWeights as Partial<ConditionalLogitWeights> | undefined;
        const nextSegs = report.segmentTemperatures;
        const nextPriors = report.empiricalPriors;
        const nextVer = report.modelVersionId || 'v4_20d';
        const nextCalibStatus: 'calibrated' | 'research_only' = report.promotionGate?.promoted
          ? 'calibrated'
          : 'research_only';
        const calibratedSettings: AlgorithmSettings = {
          ...report.calibratedSettings,
          simulationLuckPct: settingsRef.current.simulationLuckPct,
          altiliUnitPrice: settingsRef.current.altiliUnitPrice ?? 1.25,
        };

        setActiveEmpiricalPriors(nextPriors);
        setActiveSegmentTemperatures(nextSegs);
        setActiveConditionalLogitWeights(nextCond);
        setActiveModelVersionId(nextVer);
        const nextIntel = {
          empiricalPriors: nextPriors,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond,
          calibrationStatus: nextCalibStatus,
          modelVersion: nextVer,
        };
        intelOverridesRef.current = nextIntel;
        handleSettingsChange(calibratedSettings, { bypassLock: true });

        // Enrich target hippodrome races BEFORE locking so locked scores use full pastRaces & gallops
        await enrichHippodromeAllRaces(hippoIdx, dataRef.current, calibratedSettings);

        const nowTs = Date.now();
        calibrationLockedRef.current = true;
        setCalibrationLocked(true);
        setCalibrationLockedAt(nowTs);

        await lockAllHippodromesGlobally(
          calibratedSettings,
          20,
          report,
          nextIntel,
          nowTs,
          true
        );

        await publishCalibrationSnapshot({
          settings: calibratedSettings,
          modelVersionId: nextVer,
          calibrationStatus: nextCalibStatus,
          segmentTemperatures: nextSegs,
          conditionalLogitWeights: nextCond as Record<string, number> | undefined,
          empiricalPriors: nextPriors,
          summaryReport: report,
          calibrationLocked: true,
          lockedAtMs: nowTs,
        });

        calibratedDateRef.current = targetHippo.date;
        persistCalibratedDateStr(targetHippo.date);
        lastCalibTsRef.current = nowTs;
        persistLastCalibTs(nowTs);

        setLastDashCalibratedAt(nowTs);
        setDashCalibMsg('20 günlük global kalibrasyon tüm bültenlere uygulandı ve sabitlendi.');
        setCalibProgressDetail({
          phase: 'done',
          progressPct: 100,
          daysScanned: report.daysAnalyzed,
          daysTarget: 20,
          racesCollected: report.totalRacesAnalyzed,
          stepLabel: 'Tüm Bültenler Kilitlendi',
          message: 'Tüm hipodrom tahminleri kalıcı olarak sabitlendi.',
        });
        setCalibModalStage('completed');
      } catch (e: any) {
        setCalibModalError(
          e?.message || '20 günlük TJK kalibrasyonu sırasında bir hata oluştu.'
        );
        setCalibModalStage('error');
      }
    },
    [handleSettingsChange, lockAllHippodromesGlobally, publishCalibrationSnapshot]
  );

  // Dashboard "Bülteni Yenile": Refreshes live TJK bulletin & results without mutating admin-published settings
  const handleDashboardRefreshAndCalibrate = useCallback(async () => {
    const activeHippo = dataRef.current?.hippodromes?.[selectedHippodromeIndex];
    const activeLockKey = activeHippo ? `${activeHippo.date}_${activeHippo.key}` : '';
    if (activeHippo && activeLockKey && lockedHipposRef.current[activeLockKey]) {
      setDashCalibrating(true);
      setDashCalibMsg('Tahminler sabit — yalnızca resmi TJK sonuçları kontrol ediliyor...');
      try {
        const updated = await fetchOfficialResultsForHippodrome(activeHippo);
        if (updated) mergeUpdatedHippodromeResults(updated);
        setDashCalibMsg('Tahminler sabit; resmi sonuçlar güncellendi.');
      } catch {
        setDashCalibMsg('Tahminler sabit; resmi sonuçlar henüz yayımlanmadı.');
      } finally {
        setDashCalibrating(false);
      }
      return;
    }

    setDashCalibrating(true);
    setDashCalibMsg('Güncel TJK bülteni, AGF oranları ve çıkan atlar yenileniyor...');
    const prevKey = activeHippo?.key;

    try {
      enrichedRaceKeysRef.current.clear();
      const freshResponse = await fetchRacingData(
        (msg) => setDashCalibMsg(msg),
        settingsRef.current
      );

      let nextHippoIdx = selectedHippodromeIndex;
      if (freshResponse.success && freshResponse.hippodromes.length > 0) {
        if (prevKey) {
          const foundIdx = freshResponse.hippodromes.findIndex((h) => h.key === prevKey);
          if (foundIdx >= 0) nextHippoIdx = foundIdx;
          else nextHippoIdx = 0;
        }
        setSelectedHippodromeIndex(nextHippoIdx);
        const preserved = preserveFinishedRacePredictions(dataRef.current, freshResponse);
        setData(applyLockedHippoOverrides(preserved, lockedHipposRef.current));
      }

      await enrichHippodromeAllRaces(nextHippoIdx, freshResponse, settingsRef.current);

      setLastDashCalibratedAt(Date.now());
      setDashCalibMsg('Bülten ve at verileri güncellendi.');
    } catch {
      setDashCalibMsg('Yenileme sırasında geçici bir bağlantı hatası oluştu.');
    } finally {
      setDashCalibrating(false);
    }
  }, [
    selectedHippodromeIndex,
    enrichHippodromeAllRaces,
    mergeUpdatedHippodromeResults,
  ]);

  // Silently apply active 20-day calibrated model and lock secondary hippodrome without re-prompting
  const autoLockSecondaryHippodrome = useCallback(
    async (hippoIdx: number) => {
      const targetHippo = dataRef.current?.hippodromes?.[hippoIdx];
      if (!targetHippo) return;
      const lockKey = `${targetHippo.date}_${targetHippo.key}`;
      if (lockedHipposRef.current[lockKey]) return;

      await enrichHippodromeAllRaces(hippoIdx);
      const latestHippo = dataRef.current?.hippodromes?.[hippoIdx] || targetHippo;
      const overrides = intelOverridesRef.current;
      const activeSettings = settingsRef.current;
      const causalRaces: Race[] = [];
      const lockedRaces = latestHippo.races.map((r) => {
        if (raceHasOfficialResults(r) && r.horses.some((h) => h.predictionScore > 0)) {
          causalRaces.push(r);
          return r;
        }
        const scored = scoreRaceHorses(r, latestHippo.city, activeSettings, {
          causalCardRaces: causalRaces,
          hourlyWeather: latestHippo.weather?.hourly || null,
          empiricalPriors: overrides.empiricalPriors,
          segmentTemperatures: overrides.segmentTemperatures,
          conditionalLogitWeights: overrides.conditionalLogitWeights,
          calibrationStatus: overrides.calibrationStatus,
          modelVersion: overrides.modelVersion,
          monteCarloIterations: 5000,
        });
        causalRaces.push(scored);
        return scored;
      });

      const newRecord: LockedHippodromeRecord = {
        lockKey,
        raceDate: latestHippo.date,
        hippoKey: latestHippo.key,
        hippodromeName: latestHippo.name,
        lockedAtMs: Date.now(),
        calibrationDays: 20,
        modelVersionId: overrides.modelVersion || 'v4_20d',
        calibratedSettings: activeSettings,
        softmaxTemperature: activeSettings.softmaxTemperature ?? 0.92,
        segmentTemperatures: overrides.segmentTemperatures,
        conditionalLogitWeights: overrides.conditionalLogitWeights as Record<string, number> | undefined,
        empiricalPriors: overrides.empiricalPriors,
        calibrationSummary: {
          daysAnalyzed: calibrationReport?.daysAnalyzed ?? 20,
          totalRacesAnalyzed: calibrationReport?.totalRacesAnalyzed ?? 0,
          beforeLogLoss: calibrationReport?.beforeMetrics.logLoss,
          afterLogLoss: calibrationReport?.afterMetrics.logLoss,
          afterEcePct: calibrationReport?.afterMetrics.ecePct,
          afterTop1PlaceRatePct: calibrationReport?.afterMetrics.top1PlaceRatePct,
          afterTop3CoveragePct: calibrationReport?.afterMetrics.top3CoveragePct,
        },
        lockedRaces,
      };

      const saved = await saveLockedHippodrome(newRecord);
      const nextLocksMap = { ...lockedHipposRef.current, [lockKey]: saved.record };
      lockedHipposRef.current = nextLocksMap;
      setLockedHipposMap(nextLocksMap);
      handledCalibKeysRef.current.add(lockKey);
      persistHandledCalibKey(lockKey);
      setData((prev) => (prev ? applyLockedHippoOverrides(prev, nextLocksMap) : prev));
    },
    [enrichHippodromeAllRaces, calibrationReport]
  );

  const handleSelectHippodromeEntry = useCallback(
    (hippoIdx: number, keepProgramTab = false) => {
      userManuallyPickedHippoRef.current = true;
      const targetHippo = dataRef.current?.hippodromes?.[hippoIdx];
      setSelectedHippodromeIndex(hippoIdx);
      setSelectedRaceIndex(targetHippo ? pickClosestUpcomingRaceIndex(targetHippo) : 0);
      setHasChosenHippodrome(true);
      setActiveTab((prevTab) => {
        if (keepProgramTab) return 'program';
        if (
          prevTab === 'altili' ||
          prevTab === 'ganyanbot' ||
          prevTab === 'results' ||
          prevTab === 'winning' ||
          prevTab === 'program'
        ) {
          return prevTab;
        }
        return 'dashboard';
      });
      setCalibModalHippoIdx(null);

      const hippo = dataRef.current?.hippodromes?.[hippoIdx];
      const lockKey = hippo ? `${hippo.date}_${hippo.key}` : '';
      const alreadyLocked = Boolean(lockKey && lockedHipposRef.current[lockKey]);
      const isCalibrationActive = Boolean(
        calibrationReport ||
          activeModelVersionId ||
          Date.now() - lastCalibTsRef.current < 24 * 3600_000 ||
          Object.keys(lockedHipposRef.current).length > 0
      );

      // Never pop up per-hippodrome calibration prompt when switching hippodromes or tabs
      if (!alreadyLocked) {
        if (isCalibrationActive) {
          autoLockSecondaryHippodrome(hippoIdx);
        } else {
          enrichHippodromeAllRaces(hippoIdx);
        }
      }
    },
    [calibrationReport, activeModelVersionId, enrichHippodromeAllRaces, autoLockSecondaryHippodrome]
  );

  // Open Horse Detail Modal with instant cached/progressive TJK past race history & gallops
  const handleHorseClick = useCallback(async (horse: Horse, raceIdxOverride?: number) => {
    if (!horse || !horse.id) return;
    const clickedHorseId = horse.id;
    setModalRaceIndex(typeof raceIdxOverride === 'number' ? raceIdxOverride : null);
    setSelectedHorseId(clickedHorseId);
    selectedHorseIdRef.current = clickedHorseId;
    setIsModalOpen(true);

    const activeHippo = dataRef.current?.hippodromes?.[selectedHippodromeIndex];
    const targetRaceIdx = typeof raceIdxOverride === 'number' ? raceIdxOverride : selectedRaceIndex;
    const targetRace = activeHippo?.races?.[targetRaceIdx];
    const targetDate = targetRace?.raceDate || activeHippo?.date;
    const targetCode = targetRace?.code;

    const applyHistoryToData = (detail: Awaited<ReturnType<typeof fetchHorseHistoryDetail>>) => {
      if (detail.pastRaces.length === 0 && detail.gallops.length === 0) return;
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          hippodromes: prev.hippodromes.map((hippo) => ({
            ...hippo,
            races: hippo.races.map((r) => {
              if (!r.horses.some((h) => h.id === clickedHorseId)) return r;
              const racePast = filterPastRacesBeforeRace(
                detail.pastRaces,
                r.raceDate || hippo.date,
                r.code
              );
              return {
                ...r,
                horses: r.horses.map((h) =>
                  h.id === clickedHorseId
                    ? {
                        ...h,
                        pastRaces: racePast,
                        surfaceStats: detail.surfaceStats,
                        gallops: detail.gallops,
                      }
                    : h
                ),
              };
            }),
          })),
        };
      });
    };

    if (horse.pastRaces && horse.pastRaces.length > 0) {
      setSelectedHorseHistory(filterPastRacesBeforeRace(horse.pastRaces, targetDate, targetCode));
      setSelectedHorseStats(horse.surfaceStats || []);
      setSelectedHorseGallops(horse.gallops || []);
      setModalLoading(false);
      // Silently upgrade with margin/HP/son800 details if not yet enriched
      void fetchHorseHistoryDetail(clickedHorseId, {
        progressive: true,
        raceDate: targetDate,
        daysSinceLastRace: horse.daysSinceLastRace,
        onEnriched: (enriched) => {
          if (selectedHorseIdRef.current === clickedHorseId) {
            setSelectedHorseHistory(
              filterPastRacesBeforeRace(enriched.pastRaces, targetDate, targetCode)
            );
            setSelectedHorseStats(enriched.surfaceStats);
            setSelectedHorseGallops(enriched.gallops);
          }
          applyHistoryToData(enriched);
        },
      });
      return;
    }

    setModalLoading(true);
    try {
      const detail = await fetchHorseHistoryDetail(clickedHorseId, {
        progressive: true,
        raceDate: targetDate,
        daysSinceLastRace: horse.daysSinceLastRace,
        onEnriched: (enriched) => {
          if (selectedHorseIdRef.current === clickedHorseId) {
            setSelectedHorseHistory(
              filterPastRacesBeforeRace(enriched.pastRaces, targetDate, targetCode)
            );
            setSelectedHorseStats(enriched.surfaceStats);
            setSelectedHorseGallops(enriched.gallops);
          }
          applyHistoryToData(enriched);
        },
      });
      if (selectedHorseIdRef.current === clickedHorseId) {
        const filteredPast = filterPastRacesBeforeRace(detail.pastRaces, targetDate, targetCode);
        setSelectedHorseHistory(filteredPast);
        setSelectedHorseStats(detail.surfaceStats);
        setSelectedHorseGallops(detail.gallops);
      }
      applyHistoryToData(detail);
    } catch {
      if (selectedHorseIdRef.current === clickedHorseId) {
        setSelectedHorseHistory([]);
        setSelectedHorseStats([]);
        setSelectedHorseGallops([]);
      }
    } finally {
      if (selectedHorseIdRef.current === clickedHorseId) {
        setModalLoading(false);
      }
    }
  }, [selectedHippodromeIndex, selectedRaceIndex]);

  const handleClearGanyanBotError = useCallback((cacheKey: string) => {
    setGanyanBotJobs((prev) => {
      const existing = prev[cacheKey];
      if (!existing || !existing.errorMsg) return prev;
      const next = { ...prev, [cacheKey]: { ...existing, errorMsg: null } };
      ganyanBotJobsRef.current = next;
      return next;
    });
  }, []);

  const handleStartGanyanBotAnalysis = useCallback(
    async (params: GanyanBotStartParams) => {
      const {
        cacheKey,
        mode,
        targetHippoIdx,
        targetRaceIdx,
        altiliWindow,
        windowLabel,
        targetIndices,
      } = params;
      if (ganyanBotJobsRef.current[cacheKey]?.busy) return;

      const targetHippo = dataRef.current?.hippodromes?.[targetHippoIdx];
      if (!targetHippo || targetHippo.races.length === 0) return;

      const targetRace = targetHippo.races[targetRaceIdx] || targetHippo.races[0];
      const jobLabel =
        mode === 'altili'
          ? windowLabel
          : `${targetRace?.number || 1}. Koşu`;

      const setJob = (patch: Partial<GanyanBotJobState>) => {
        setGanyanBotJobs((prev) => {
          const base: GanyanBotJobState = prev[cacheKey] || {
            cacheKey,
            busy: true,
            statusMsg: '',
            errorMsg: null,
            hippoName: targetHippo.name,
            mode,
            label: jobLabel,
            targetHippoIdx,
            targetRaceIdx,
            altiliWindow,
          };
          const next = { ...prev, [cacheKey]: { ...base, ...patch } };
          ganyanBotJobsRef.current = next;
          return next;
        });
      };

      setJob({
        busy: true,
        errorMsg: null,
        statusMsg: `${targetHippo.name} · ${jobLabel} hazırlanıyor...`,
      });

      try {
        const forceRefresh = Boolean(params.forceRefresh);

        // Run-once shared lock check: if any user already analyzed this race/altili, reuse it immediately
        if (!forceRefresh) {
          let existingLocked = ganyanBotCacheRef.current[cacheKey];
          if (!existingLocked) {
            const serverShared = await fetchServerSharedGanyanBotAnalyses(targetHippo.date);
            if (Object.keys(serverShared).length > 0) {
              setGanyanBotCache((prev) => {
                const merged = mergeGanyanBotCaches(serverShared, prev);
                persistGanyanBotCache(merged);
                return merged;
              });
              existingLocked = serverShared[cacheKey];
            }
          }
          if (existingLocked?.result) {
            setGanyanBotCache((prev) => {
              const lockedCopy: GanyanBotCacheEntry = {
                ...existingLocked,
                cacheKey,
                locked: true,
                sourceScope: existingLocked.sourceScope || 'shared',
              };
              const next = { ...prev, [cacheKey]: lockedCopy };
              persistGanyanBotCache(next);
              return next;
            });
            setJob({ busy: false, statusMsg: '', errorMsg: null });
            return;
          }
        }

        const lockKey = `${targetHippo.date}_${targetHippo.key}`;
        const isLocked = Boolean(lockedHipposRef.current[lockKey]);
        const currentSettings = settingsRef.current;
        const overrides = intelOverridesRef.current;
        const outRaces: Race[] = [];

        for (let i = 0; i < targetIndices.length; i++) {
          const rIdx = targetIndices[i];
          const liveHippo = dataRef.current?.hippodromes?.[targetHippoIdx] || targetHippo;
          const race = liveHippo.races[rIdx];
          if (!race) continue;

          const alreadyHasHistories = race.horses.some(
            (h) => !h.scratched && ((h.pastRaces?.length || 0) > 0 || (h.gallops?.length || 0) > 0)
          );
          if (alreadyHasHistories) {
            outRaces.push(race);
            continue;
          }

          setJob({
            statusMsg: `GanyanBot için ${race.number}. koşu geçmiş ve galop verileri toplanıyor (${i + 1}/${targetIndices.length})...`,
          });

          try {
            const enriched = await enrichRaceWithHistories(
              race,
              liveHippo.city,
              currentSettings,
              undefined,
              {
                causalCardRaces: liveHippo.races,
                hourlyWeather: liveHippo.weather?.hourly || null,
                ...overrides,
              }
            );
            if (!lockedHipposRef.current[lockKey] && !isLocked && !raceHasOfficialResults(race)) {
              enrichedRaceKeysRef.current.add(`${liveHippo.key}_${enriched.number}`);
              setData((prev) => {
                if (!prev || lockedHipposRef.current[lockKey]) return prev;
                return {
                  ...prev,
                  hippodromes: prev.hippodromes.map((h, hi) =>
                    hi !== targetHippoIdx
                      ? h
                      : {
                          ...h,
                          races: h.races.map((r, ri) => (ri === rIdx ? enriched : r)),
                        }
                  ),
                };
              });
            }
            outRaces.push(enriched);
          } catch {
            outRaces.push(race);
          }
        }

        const latestHippo = dataRef.current?.hippodromes?.[targetHippoIdx] || targetHippo;
        setJob({
          statusMsg:
            mode === 'altili'
              ? `GanyanBot ${latestHippo.name} için ${windowLabel} kurgusunu analiz ediyor...`
              : `GanyanBot ${latestHippo.name} ${targetRace?.number || 1}. koşu için en iyi sıralamayı çıkarıyor...`,
        });

        const activeBotConfigSnapshot: GanyanBotAnalysisConfig = {
          ...ganyanBotConfigRef.current,
        };
        const personalGeminiKey = getInMemoryGeminiApiKey();
        const botHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (personalGeminiKey) {
          botHeaders['X-Gemini-Api-Key'] = personalGeminiKey;
        }
        const historicalContext = buildBotHistoricalContextLines(
          latestHippo,
          outRaces,
          raceArchivesRef.current,
          ganyanBotCacheRef.current
        );
        const parseJsonTextSafe = (rawText: string) => {
          const trimmed = String(rawText || '').trim();
          if (!trimmed) return null;
          try {
            return JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            return null;
          }
        };

        const response = await fetch('/api/ganyanbot/analyze', {
          method: 'POST',
          headers: botHeaders,
          body: JSON.stringify({
            cacheKey,
            hippoKey: latestHippo.key,
            forceRefresh,
            mode,
            hippodromeName: latestHippo.name,
            dateStr: latestHippo.date,
            windowLabel: mode === 'altili' ? windowLabel : undefined,
            analysisConfig: activeBotConfigSnapshot,
            historicalContext,
            races: outRaces.map((r) => serializeRaceForBot(r, latestHippo)),
          }),
        });

        const initialText = await response.text().catch(() => '');
        let json = parseJsonTextSafe(initialText);

        if (!response.ok && response.status !== 202) {
          throw new Error(
            (typeof json?.error === 'string' && json.error) ||
              `GanyanBot analiz servisi hata döndürdü (HTTP ${response.status}).`
          );
        }

        if ((response.status === 202 || json?.status === 'pending') && typeof json?.jobId === 'string') {
          const jobId = json.jobId;
          const startedMs = Date.now();
          let consecutiveNetworkFails = 0;

          while (true) {
            await new Promise((resolve) => setTimeout(resolve, 1800));
            const elapsedSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
            setJob({
              statusMsg:
                mode === 'altili'
                  ? `GanyanBot ${latestHippo.name} ${windowLabel} analizini işliyor (${elapsedSec}sn) — uygulamada gezinmeye devam edebilirsiniz...`
                  : `GanyanBot ${latestHippo.name} ${targetRace?.number || 1}. koşuyu sıralıyor (${elapsedSec}sn) — uygulamada gezinmeye devam edebilirsiniz...`,
            });

            if (elapsedSec > 210) {
              throw new Error('GanyanBot analizi zaman aşımına uğradı. Lütfen tekrar deneyin.');
            }

            let pollRes: Response;
            try {
              pollRes = await fetch(`/api/ganyanbot/job/${encodeURIComponent(jobId)}`);
              consecutiveNetworkFails = 0;
            } catch {
              consecutiveNetworkFails += 1;
              if (consecutiveNetworkFails >= 4) {
                throw new Error('GanyanBot analiz durumuna bağlanılamadı. Lütfen tekrar deneyin.');
              }
              continue;
            }

            const pollText = await pollRes.text().catch(() => '');
            const pollJson = parseJsonTextSafe(pollText);
            if (!pollJson) {
              consecutiveNetworkFails += 1;
              if (consecutiveNetworkFails >= 4) {
                throw new Error('GanyanBot durum yanıtı çözümlenemedi. Lütfen tekrar deneyin.');
              }
              continue;
            }

            if (pollJson.status === 'pending') {
              continue;
            }
            if (pollJson.status === 'failed' || !pollRes.ok) {
              throw new Error(
                (typeof pollJson.error === 'string' && pollJson.error) ||
                  `GanyanBot analiz yanıtı alınamadı (HTTP ${pollRes.status}).`
              );
            }
            if (pollJson.status === 'completed' && pollJson.result) {
              json = pollJson;
              break;
            }
          }
        }

        if (!json || !json.success || !json.result) {
          throw new Error(
            (typeof json?.error === 'string' && json.error) ||
              'GanyanBot analiz yanıtı boş veya geçersiz döndü. Lütfen tekrar deneyin.'
          );
        }

        const rawEntry: GanyanBotCacheEntry =
          mode === 'altili'
            ? {
                mode: 'altili',
                cacheKey,
                dateStr: latestHippo.date,
                hippoKey: latestHippo.key,
                hippodromeName: latestHippo.name,
                generatedAt: typeof json.generatedAt === 'number' ? json.generatedAt : Date.now(),
                windowLabel,
                usedModel: typeof json.model === 'string' ? json.model : undefined,
                locked: true,
                sourceScope: 'shared',
                configSnapshot: activeBotConfigSnapshot,
                result: json.result as GanyanBotAltiliResult,
              }
            : {
                mode: 'race',
                cacheKey,
                dateStr: latestHippo.date,
                hippoKey: latestHippo.key,
                hippodromeName: latestHippo.name,
                generatedAt: typeof json.generatedAt === 'number' ? json.generatedAt : Date.now(),
                raceNumber: targetRace.number,
                usedModel: typeof json.model === 'string' ? json.model : undefined,
                locked: true,
                sourceScope: 'shared',
                configSnapshot: activeBotConfigSnapshot,
                result: json.result as GanyanBotSingleRaceResult,
              };

        const canonicalEntry = await publishGanyanBotAnalysisToShared(cacheKey, rawEntry, {
          dateStr: latestHippo.date,
          hippoKey: latestHippo.key,
          hippodromeName: latestHippo.name,
        }).catch(() => rawEntry);

        setGanyanBotCache((prev) => {
          const next = { ...prev, [cacheKey]: canonicalEntry };
          persistGanyanBotCache(next);
          return next;
        });

        if (latestHippo.date >= '20261204' && latestHippo.races.some((r) => raceHasOfficialResults(r))) {
          const singleCache = { ...ganyanBotCacheRef.current, [cacheKey]: canonicalEntry };
          void evaluateAndSaveWinningCouponsForHippodrome(
            latestHippo,
            settingsRef.current.altiliUnitPrice ?? 1.25,
            firebaseUserRef.current?.uid,
            singleCache,
            lockedAltiliTemplatesRef.current
          ).then((savedCoupons) => {
            if (savedCoupons.length > 0) {
              setWinningCoupons((prev) => mergeWinningCouponLists(savedCoupons, prev));
            }
          });
        }

        setJob({ busy: false, statusMsg: '', errorMsg: null });
        if (activeTabRef.current !== 'ganyanbot') {
          setBotCompletionNotice({
            id: `done_${Date.now()}`,
            kind: 'success',
            title: 'GanyanBot Analizi Tamamlandı',
            detail: `${latestHippo.name} · ${jobLabel} tahmini hazır.`,
            targetHippoIdx,
            targetRaceIdx,
            mode,
            altiliWindow,
          });
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'GanyanBot analizi sırasında beklenmeyen bir hata oluştu.';
        setJob({
          busy: false,
          statusMsg: '',
          errorMsg: message,
        });
        if (activeTabRef.current !== 'ganyanbot') {
          setBotCompletionNotice({
            id: `err_${Date.now()}`,
            kind: 'error',
            title: 'GanyanBot Analizi Tamamlanamadı',
            detail: message,
            targetHippoIdx,
            targetRaceIdx,
            mode,
            altiliWindow,
          });
        }
      }
    },
    []
  );

  const handleRaceSimComplete = useCallback(
    (result: SimulatedRaceResult) => {
      setSimResultsMap((prev) => ({
        ...prev,
        [result.raceKey]: result,
      }));
      archiveSimulationResult(result, firebaseUserRef.current?.uid).catch(handleCloudError);
    },
    [handleCloudError]
  );

  const currentHippodrome: Hippodrome | null =
    data?.hippodromes?.[selectedHippodromeIndex] || data?.hippodromes?.[0] || null;
  const currentRace =
    currentHippodrome?.races?.[selectedRaceIndex] || currentHippodrome?.races?.[0] || null;
  const modalRace =
    modalRaceIndex !== null
      ? currentHippodrome?.races?.[modalRaceIndex] || currentRace
      : currentRace;

  const currentRaceStarKey =
    currentHippodrome && currentRace
      ? `${currentHippodrome.date}_${currentHippodrome.key}_${currentRace.number}`
      : '';

  const currentStarredArray = useMemo(
    () => (currentRaceStarKey ? starredMap[currentRaceStarKey] || [] : []),
    [currentRaceStarKey, starredMap]
  );
  const currentStarredSet = useMemo(() => new Set(currentStarredArray), [currentStarredArray]);

  const handleToggleStarHorse = useCallback(
    (horseId: string) => {
      if (!currentRaceStarKey || !horseId) return;
      setStarredMap((prev) => {
        const existing = prev[currentRaceStarKey] || [];
        const nextList = existing.includes(horseId)
          ? existing.filter((id) => id !== horseId)
          : [...existing, horseId];
        const next = { ...prev, [currentRaceStarKey]: nextList };
        try {
          localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [currentRaceStarKey]
  );

  const handleGoHome = useCallback(() => {
    setCalibModalHippoIdx(null);
    setIsMobileSimPickerOpen(false);
    setIsModalOpen(false);
    setIsSimOpen(false);
    setActiveTab('dashboard');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Top 3 Candidates: 1. Aday, 2. Aday, and 3. Aday = Sürpriz Adayı!
  const top3Picks = useMemo(() => {
    if (!currentRace) return [];
    const sorted = [...currentRace.horses]
      .filter((h) => !h.scratched)
      .sort((a, b) => b.predictionScore - a.predictionScore);
    if (sorted.length === 0) return [];
    const pick1 = sorted[0];
    const pick2 = sorted[1];
    const top2Ids = new Set([pick1?.id, pick2?.id].filter(Boolean));
    const surprisePick = pickRaceSurpriseHorse(currentRace, top2Ids) || sorted[2];
    const result: Array<{ horse: Horse; isSurpriseSlot: boolean }> = [];
    if (pick1) result.push({ horse: pick1, isSurpriseSlot: false });
    if (pick2) result.push({ horse: pick2, isSurpriseSlot: false });
    if (surprisePick) result.push({ horse: surprisePick, isSurpriseSlot: true });
    return result;
  }, [currentRace]);

  const simCount = Object.keys(simResultsMap).length;
  const archiveBadgeCount = raceArchives.filter((r) => r.hasOfficialResults).length;
  const liveOfficialFinishedCount = useMemo(
    () =>
      (data?.hippodromes || []).reduce(
        (sum, h) => sum + h.races.filter((r) => raceHasOfficialResults(r)).length,
        0
      ),
    [data]
  );
  const resultsBadgeCount =
    liveOfficialFinishedCount > 0
      ? liveOfficialFinishedCount
      : simCount > 0
        ? simCount
        : archiveBadgeCount;
  const activeGanyanBotJob = useMemo(
    () => Object.values(ganyanBotJobs).find((j) => j.busy) || null,
    [ganyanBotJobs]
  );

  // Preserve closest-upcoming-race order (data.hippodromes is sorted by sortHippodromesByClosestTime)
  const orderedHippodromeEntries = useMemo(() => {
    return (data?.hippodromes || []).map((hippo, idx) => ({
      hippo,
      idx,
      domestic: isDomesticHippodromeEntry(hippo),
    }));
  }, [data?.hippodromes]);

  if (fatalCloudError) {
    throw fatalCloudError;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#e7ecf3] p-4">
        <div className="neu-card p-7 sm:p-8 rounded-2xl flex flex-col items-center gap-3.5 max-w-sm w-full text-center">
          <div className="flex items-center gap-2.5">
            <GanyanRadarLogo size={44} className="drop-shadow-sm" />
            <span className="font-display text-xl font-extrabold tracking-tight text-slate-900">
              Ganyan<span className="text-rose-600">Radar</span>
            </span>
          </div>
          <div className="w-8 h-8 border-4 border-rose-600 border-t-transparent rounded-full animate-spin" />
          <div className="space-y-1">
            <p className="text-slate-800 font-bold text-sm">{loadingMsg}</p>
            <p className="text-[11px] text-slate-500">
              İlk hipodrom geldiğinde panel hemen açılır, kalan veriler arka planda yüklenir.
            </p>
          </div>
          {slowBootHint && (
            <button
              type="button"
              onClick={loadAllData}
              className="mt-1 neu-btn px-4 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-rose-700 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Bağlantıyı Yenile</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#e7ecf3] p-4">
        <div className="neu-card p-8 rounded-2xl text-center max-w-md">
          <h2 className="font-display text-xl font-bold text-slate-900 mb-2">Veri Alınamadı</h2>
          <p className="text-sm text-slate-600 mb-5">{error}</p>
          <button
            onClick={loadAllData}
            className="neu-btn-active px-5 py-2.5 text-sm font-semibold rounded-xl transition"
          >
            Tekrar Dene
          </button>
        </div>
      </div>
    );
  }

  if (!data || data.hippodromes.length === 0 || !currentHippodrome) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#e7ecf3] p-8 text-center text-slate-600">
        Bugün için yarış programı bulunamadı.
      </div>
    );
  }

  const currentHippoKey = currentHippodrome
    ? `${currentHippodrome.date}_${currentHippodrome.key}`
    : '';
  const hasCurrentRaceOfficial = Boolean(
    currentRace &&
      (currentRace.hasOfficialResults ||
        currentRace.horses.some((h) => h.officialResult && h.officialResult.rank > 0))
  );
  const hasCurrentHippoOfficial = Boolean(
    currentHippodrome?.races?.some(
      (r) => r.hasOfficialResults || r.horses.some((h) => h.officialResult && h.officialResult.rank > 0)
    )
  );
  const showOfficialResults = Boolean(
    (currentHippoKey && revealedResultsKeys[currentHippoKey]) ||
      hasCurrentRaceOfficial ||
      hasCurrentHippoOfficial
  );

  return (
    <div className="min-h-screen bg-[#e7ecf3] pb-24 md:pb-12 overflow-x-clip">
      {/* Top Animated Red Winning Coupons Marquee Ribbon */}
      {!isWinningBannerClosed && winningCoupons.length > 0 && (
        <WinningTickerBanner
          coupons={winningCoupons}
          onDismiss={() => setIsWinningBannerClosed(true)}
        />
      )}

      {/* Compact Mobile / Desktop Header (hidden in dedicated 3D Game Mode) */}
      {activeTab !== 'game' && (
      <header className="pt-0 md:pt-4 px-0 md:px-6">
        <div className="max-w-7xl mx-auto neu-card rounded-none md:rounded-2xl border-x-0 md:border-x px-2.5 sm:px-5 py-1.5 sm:py-3 space-y-1.5 sm:space-y-2">
          {/* ROW 1: Brand + Date/Weather (left) & Compact Actions + Top-Right Home Logo (right) */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
              <button
                type="button"
                onClick={handleGoHome}
                title="Ana Sayfaya Dön"
                aria-label="GanyanRadar Ana Sayfa"
                className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 max-w-full overflow-hidden text-left rounded-xl px-1 py-0.5 -ml-1 hover:bg-slate-200/55 active:scale-[0.98] transition cursor-pointer"
              >
                <GanyanRadarLogo
                  size={30}
                  className="w-6 h-6 sm:w-9 sm:h-9 shrink-0 drop-shadow-sm"
                />
                <div className="min-w-0 overflow-hidden">
                  <span className="font-display text-[14.5px] sm:text-lg font-extrabold tracking-tight whitespace-nowrap truncate block leading-tight">
                    <span className="text-slate-900">Ganyan</span>
                    <span className="theme-brand-accent">Radar</span>
                  </span>
                  {/* Mobile ultra-compact date/weather subline */}
                  <div className="flex lg:hidden items-center gap-1 text-[10px] text-slate-600 whitespace-nowrap leading-none truncate max-w-full overflow-hidden mt-0.5">
                    <span className="shrink-0">
                      {new Date().toLocaleDateString('tr-TR', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                    {currentHippodrome.weather && (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <WeatherTrackBadge
                          weather={currentHippodrome.weather}
                          compact={true}
                          showTrackConditions={false}
                          className="text-[10px] truncate min-w-0"
                        />
                      </>
                    )}
                  </div>
                </div>
              </button>

              <div className="hidden xl:flex items-center gap-2 text-[11.5px] text-slate-600 whitespace-nowrap neu-inset-sm px-2.5 py-1 rounded-xl shrink-0">
                <span>
                  {new Date().toLocaleDateString('tr-TR', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
                {currentHippodrome.weather && (
                  <>
                    <span aria-hidden="true">·</span>
                    <WeatherTrackBadge
                      weather={currentHippodrome.weather}
                      showTrackConditions={true}
                      className="text-[11.5px]"
                    />
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Desktop Compact Utility Strip: GanyanBot, Oyun, Sonuç, Kalibrasyon, Ayarlar */}
              <nav
                aria-label="Yardımcı Araçlar"
                className="hidden md:flex items-center gap-1 shrink-0"
              >
                {(
                  [
                    { id: 'ganyanbot', label: 'GanyanBot', Icon: Bot },
                    { id: 'game', label: 'Oyun', Icon: Gamepad2 },
                    { id: 'results', label: resultsBadgeCount > 0 ? `Sonuç (${resultsBadgeCount})` : 'Sonuç', Icon: Trophy },
                    { id: 'settings', label: 'Ayarlar', Icon: SlidersHorizontal },
                  ] as Array<{ id: AppTab; label: string; Icon: React.ElementType }>
                ).map(({ id, label, Icon }) => {
                  const isBotRunning = id === 'ganyanbot' && Boolean(activeGanyanBotJob);
                  return (
                    <button
                      key={`util-${id}`}
                      type="button"
                      onClick={() => {
                        setHasChosenHippodrome(true);
                        setCalibModalHippoIdx(null);
                        if (id === 'results') {
                          setResultsSubTabReq((prev) => ({ tab: 'bulletin', nonce: prev.nonce + 1 }));
                        }
                        setActiveTab(id);
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all inline-flex items-center gap-1 ${
                        activeTab === id
                          ? 'neu-btn-active'
                          : 'neu-btn text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {isBotRunning ? (
                        <RefreshCw className="w-3 h-3 shrink-0 animate-spin text-rose-500" strokeWidth={2.3} />
                      ) : (
                        <Icon className="w-3 h-3 shrink-0" strokeWidth={2.1} />
                      )}
                      <span>{isBotRunning ? 'Bot...' : label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={handleGoHome}
                  title="Ana Sayfaya Dön"
                  aria-label="Ana Sayfaya Dön"
                  className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all inline-flex items-center gap-1.5 ${
                    activeTab === 'dashboard'
                      ? 'neu-btn-active'
                      : 'neu-btn text-slate-800 hover:text-rose-700'
                  }`}
                >
                  <GanyanRadarLogo size={20} className="w-5 h-5" />
                  <span className="hidden lg:inline">Ana Sayfa</span>
                </button>
              </nav>

              {/* Mobile Slim Utility Cluster (zero overlap even at 320px; Koşu Simülasyonu sits inside Program) */}
              <div className="flex md:hidden items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setHasChosenHippodrome(true);
                    setActiveTab('game');
                  }}
                  aria-label="3D Oyun"
                  title="3D Oyun"
                  className="h-8 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 neu-btn text-emerald-700 whitespace-nowrap shrink-0"
                >
                  <Gamepad2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
                  <span>3D</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHasChosenHippodrome(true);
                    setActiveTab('settings');
                  }}
                  aria-label="Ayarlar"
                  title="Ayarlar"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    activeTab === 'settings' ? 'neu-btn-active' : 'neu-btn text-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={2.1} />
                </button>
                <button
                  type="button"
                  onClick={loadAllData}
                  aria-label="Programı Yenile"
                  title="Programı Yenile"
                  className="neu-btn w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" strokeWidth={2.1} />
                </button>
              </div>
            </div>
          </div>

          {/* ROW 2: Primary Mode Tabs (Desktop) */}
          <div className="hidden md:flex items-center justify-between gap-3 pt-2 border-t border-slate-300/60">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <MapPin className="w-3.5 h-3.5 text-rose-600" strokeWidth={2.2} />
              <span>Bülten · {orderedHippodromeEntries.length} Hipodrom</span>
            </div>

            <nav
              aria-label="Ana Görünümler"
              className="flex items-center gap-1.5 shrink-0"
            >
              {(
                [
                  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
                  { id: 'program', label: 'Program', Icon: CalendarDays },
                  { id: 'altili', label: 'Altılı Tahmin', Icon: Ticket },
                ] as Array<{ id: AppTab; label: string; Icon: React.ElementType }>
              ).map(({ id, label, Icon }) => (
                <button
                  key={`primary-${id}`}
                  type="button"
                  onClick={() => {
                    if (id !== 'dashboard') setHasChosenHippodrome(true);
                    setCalibModalHippoIdx(null);
                    setActiveTab(id);
                  }}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all inline-flex items-center gap-1.5 ${
                    activeTab === id
                      ? 'neu-btn-active'
                      : 'neu-btn text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                  <span>{label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setHasChosenHippodrome(true);
                  setCalibModalHippoIdx(null);
                  setActiveTab('winning');
                }}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition-all inline-flex items-center gap-1.5 ${
                  activeTab === 'winning'
                    ? 'neu-btn-active'
                    : 'neu-btn text-amber-800 hover:text-amber-950'
                }`}
              >
                <Trophy className="w-3.5 h-3.5 shrink-0 text-amber-600" strokeWidth={2.2} />
                <span>
                  Tutanlar{winningCoupons.length > 0 ? ` (${winningCoupons.length})` : ''}
                </span>
              </button>
            </nav>
          </div>
        </div>
      </header>
      )}

      {/* Pinned Top Universal Sticky Hippodromes & Active Hippodrome Races Bar */}
      {activeTab !== 'game' && activeTab !== 'settings' && currentHippodrome && (
        <div
          aria-label="Sabit Hipodrom ve Koşu Seçici"
          className="sticky top-0 z-40 mt-0 md:mt-1 px-2 sm:px-6 py-1 md:py-1.5 theme-sticky-bar border-b md:border-y shadow-sm"
        >
          <div className="max-w-7xl mx-auto space-y-1 md:space-y-1.5">
            {/* Row 1: Hipodromlar */}
            <div
              ref={stickyCityScrollRef}
              className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar scroll-smooth py-0.5 pr-2"
            >
              {orderedHippodromeEntries.map(({ hippo: h, idx, domestic }) => {
                const isActiveCity = selectedHippodromeIndex === idx;
                const isHippoLocked = Boolean(lockedHipposMap[`${h.date}_${h.key}`]);
                const hippoWeatherVis = h.weather ? resolveWeatherVisual(h.weather) : null;
                const shortCity = h.name.replace(/\s+Hipodromu$/i, '').trim() || h.name;
                const firstRaceTime = String(h.races?.[0]?.time || '').trim();
                return (
                  <button
                    key={`sticky-city-${h.key}-${idx}`}
                    type="button"
                    data-sticky-active={isActiveCity ? 'true' : undefined}
                    onClick={() => {
                      handleSelectHippodromeEntry(idx, false);
                      if (activeTab === 'program') {
                        scrollBulletinIntoViewIfNeeded();
                      }
                    }}
                    className={`min-h-[30px] sm:min-h-[28px] px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all inline-flex items-center gap-1 shrink-0 ${
                      isActiveCity ? 'neu-btn-active' : 'neu-btn text-slate-700 hover:text-slate-900'
                    }`}
                    title={firstRaceTime ? `${h.name} · İlk Koşu ${firstRaceTime}` : h.name}
                  >
                    <MapPin
                      className={`w-3 h-3 shrink-0 ${
                        isActiveCity
                          ? 'text-amber-300'
                          : domestic
                            ? 'text-rose-600'
                            : 'text-slate-400'
                      }`}
                      strokeWidth={2.2}
                    />
                    <span>{shortCity}</span>
                    {firstRaceTime && (
                      <span
                        className={`font-mono text-[10px] sm:text-[9.5px] tabular-nums ${
                          isActiveCity ? 'text-slate-200' : 'text-slate-500'
                        }`}
                      >
                        {firstRaceTime}
                      </span>
                    )}
                    {isHippoLocked && (
                      <Lock
                        className={`w-2.5 h-2.5 shrink-0 ${
                          isActiveCity ? 'text-emerald-300' : 'text-emerald-600'
                        }`}
                        strokeWidth={2.3}
                      />
                    )}
                    {hippoWeatherVis && (
                      <hippoWeatherVis.Icon
                        className={`w-3 h-3 shrink-0 ${
                          isActiveCity ? 'text-amber-300' : hippoWeatherVis.colorClass
                        }`}
                        strokeWidth={2.1}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Row 2: Active Hippodrome's Races (Koşular — clicking opens Program tab directly) */}
            {currentHippodrome.races.length > 0 && (
              <div
                ref={stickyRaceScrollRef}
                className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar scroll-smooth pt-1 md:pt-1.5 pr-2 border-t border-slate-300/55"
              >
                {currentHippodrome.races.map((race, rIdx) => {
                  const isActiveRace = selectedRaceIndex === rIdx;
                  const isProgramRaceActive = isActiveRace && activeTab === 'program';
                  const isRaceFocusedElsewhere = isActiveRace && activeTab !== 'program' && activeTab !== 'results';
                  const isOfficial = Boolean(
                    race.hasOfficialResults || race.horses.some((h) => Boolean(h.officialResult))
                  );
                  const isSim = Boolean(
                    simResultsMap[`${currentHippodrome.date}_${currentHippodrome.key}_${race.number}`]
                  );
                  return (
                    <button
                      key={`sticky-race-${race.code || race.number}-${rIdx}`}
                      type="button"
                      data-sticky-active={isProgramRaceActive || isRaceFocusedElsewhere ? 'true' : undefined}
                      onClick={() => {
                        setHasChosenHippodrome(true);
                        setCalibModalHippoIdx(null);
                        setSelectedRaceIndex(rIdx);
                        setActiveTab('program');
                        window.requestAnimationFrame(() => {
                          scrollBulletinIntoViewIfNeeded();
                        });
                        window.setTimeout(() => {
                          scrollBulletinIntoViewIfNeeded();
                        }, 90);
                      }}
                      title={`${race.number}. Koşu · ${race.time} (${race.distance} ${race.surfaceLabel}) — Programı aç`}
                      className={`min-h-[28px] sm:min-h-[26px] px-2 rounded-md font-mono text-[10.5px] font-bold whitespace-nowrap transition-all inline-flex items-center gap-1 shrink-0 tabular-nums leading-none ${
                        isProgramRaceActive
                          ? 'neu-btn-accent'
                          : isRaceFocusedElsewhere
                            ? 'neu-btn-race-focus'
                            : 'neu-btn text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <span>
                        {race.number}.K · {race.time}
                      </span>
                      {isOfficial ? (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isProgramRaceActive ? 'bg-emerald-300' : 'bg-emerald-600'
                          }`}
                          aria-label="Resmi sonuç var"
                        />
                      ) : isSim ? (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isProgramRaceActive ? 'bg-amber-300' : 'bg-amber-500'
                          }`}
                          aria-label="Simüle edildi"
                        />
                      ) : null}
                    </button>
                  );
                })}
                {(() => {
                  const officialCount = currentHippodrome.races.filter((r) =>
                    Boolean(r.hasOfficialResults || r.horses.some((h) => Boolean(h.officialResult)))
                  ).length;
                  const isResultsTabActive = activeTab === 'results';
                  return (
                    <button
                      key={`sticky-results-${currentHippodrome.key}`}
                      type="button"
                      data-sticky-active={isResultsTabActive ? 'true' : undefined}
                      onClick={() => {
                        setHasChosenHippodrome(true);
                        setActiveTab('results');
                      }}
                      title={`${currentHippodrome.name} resmi sonuçlar ve karne ekranı`}
                      className={`min-h-[28px] sm:min-h-[26px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap transition-all inline-flex items-center gap-1 shrink-0 leading-none ${
                        isResultsTabActive
                          ? 'neu-btn-emerald'
                          : 'neu-btn text-emerald-800 hover:text-emerald-950'
                      }`}
                    >
                      <Trophy className="w-3 h-3 shrink-0" strokeWidth={2.3} />
                      <span>Sonuçlar</span>
                      {officialCount > 0 && (
                        <span
                          className={`font-mono text-[10px] sm:text-[9.5px] tabular-nums ${
                            isResultsTabActive ? 'text-emerald-100' : 'text-emerald-700'
                          }`}
                        >
                          {officialCount}/{currentHippodrome.races.length}
                        </span>
                      )}
                    </button>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      <main
        ref={bulletinContentRef}
        className={
          activeTab === 'game'
            ? 'w-full p-0'
            : `max-w-7xl mx-auto ${
                activeTab === 'program'
                  ? 'px-0 md:px-6 py-1.5 md:py-5 space-y-1.5 md:space-y-5'
                  : 'px-1.5 sm:px-6 py-2 sm:py-5 space-y-2.5 sm:space-y-5'
              }`
        }
      >
        {/* Non-blocking Background Sync Strip */}
        <AnimatePresence>
          {bgSyncStatus.active && (
            <motion.div
              key="bg-sync-bar"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.18 } }}
              transition={{ duration: 0.2 }}
              className="neu-card-sm rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 text-xs border border-slate-300/60"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-3.5 h-3.5 rounded-full border-2 border-rose-600 border-t-transparent animate-spin shrink-0" />
                <span className="font-semibold text-slate-700 truncate">
                  {bgSyncStatus.message}
                </span>
              </div>
              {bgSyncStatus.total > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <div className="w-20 sm:w-28 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        bgSyncStatus.phase === 'bulletins' ? 'bg-rose-600' : 'bg-emerald-600'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(8, Math.round((bgSyncStatus.loaded / bgSyncStatus.total) * 100))
                        )}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono text-[11px] font-bold text-slate-600 tabular-nums">
                    {bgSyncStatus.loaded}/{bgSyncStatus.total}
                  </span>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Background GanyanBot Analysis Strip when user switches tabs */}
        {activeGanyanBotJob && activeTab !== 'ganyanbot' && (
          <div className="neu-card-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs border border-rose-200/70">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-rose-600 border-t-transparent animate-spin shrink-0" />
              <span className="font-semibold text-slate-800 truncate">
                {activeGanyanBotJob.statusMsg ||
                  `GanyanBot çalışıyor: ${activeGanyanBotJob.hippoName} · ${activeGanyanBotJob.label}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedHippodromeIndex(activeGanyanBotJob.targetHippoIdx);
                setGanyanBotMode(activeGanyanBotJob.mode);
                if (activeGanyanBotJob.mode === 'altili' && activeGanyanBotJob.altiliWindow) {
                  setGanyanBotAltiliWindow(activeGanyanBotJob.altiliWindow);
                }
                if (activeGanyanBotJob.mode === 'race') {
                  setSelectedRaceIndex(activeGanyanBotJob.targetRaceIdx);
                }
                setActiveTab('ganyanbot');
              }}
              className="px-2.5 py-1 rounded-lg neu-btn text-[11px] font-bold text-rose-700 whitespace-nowrap shrink-0"
            >
              GanyanBot&apos;a Dön
            </button>
          </div>
        )}

        {/* Background GanyanBot Completion / Error Notification Banner */}
        {botCompletionNotice && activeTab !== 'ganyanbot' && (
          <div
            className={`neu-card-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs border ${
              botCompletionNotice.kind === 'success'
                ? 'border-emerald-300/80 bg-emerald-50/70'
                : 'border-rose-300/80 bg-rose-50/70'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {botCompletionNotice.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.2} />
              ) : (
                <Bot className="w-4 h-4 text-rose-700 shrink-0" strokeWidth={2.2} />
              )}
              <div className="min-w-0 truncate">
                <span className="font-extrabold text-slate-900 mr-1.5">
                  {botCompletionNotice.title}:
                </span>
                <span className="text-slate-700">{botCompletionNotice.detail}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const n = botCompletionNotice;
                  setSelectedHippodromeIndex(n.targetHippoIdx);
                  setGanyanBotMode(n.mode);
                  if (n.mode === 'altili' && n.altiliWindow) {
                    setGanyanBotAltiliWindow(n.altiliWindow);
                  }
                  if (n.mode === 'race') {
                    setSelectedRaceIndex(n.targetRaceIdx);
                  }
                  setBotCompletionNotice(null);
                  setActiveTab('ganyanbot');
                }}
                className="px-2.5 py-1 rounded-lg neu-btn text-[11px] font-bold text-slate-900 whitespace-nowrap"
              >
                {botCompletionNotice.kind === 'success' ? 'Sonucu Gör' : 'GanyanBot'}
              </button>
              <button
                type="button"
                onClick={() => setBotCompletionNotice(null)}
                aria-label="Bildirimi kapat"
                className="p-1 rounded-lg text-slate-500 hover:text-slate-900"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <MotionConfig reducedMotion="user">
        <AnimatePresence mode="wait">
        {activeTab === 'dashboard' || activeTab === 'altili' ? (
          <motion.div
            key={`tab-${activeTab}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
          <DashboardPanel
            hippodromes={data.hippodromes}
            selectedHippodromeIndex={selectedHippodromeIndex}
            selectedRaceIndex={selectedRaceIndex}
            hasChosenHippodrome={hasChosenHippodrome}
            altiliOnlyMode={activeTab === 'altili'}
            isRefreshingAndCalibrating={dashCalibrating}
            calibrationStatusMsg={dashCalibMsg}
            lastCalibratedAt={lastDashCalibratedAt}
            isGlobalCalibrated={Boolean(
              calibrationReport ||
                activeModelVersionId ||
                Date.now() - lastCalibTsRef.current < 24 * 3600_000 ||
                Object.keys(lockedHipposMap).length > 0
            )}
            lockedRecord={
              currentHippodrome
                ? lockedHipposMap[`${currentHippodrome.date}_${currentHippodrome.key}`] || null
                : null
            }
            lockedAltiliTemplatesMap={lockedAltiliTemplatesMap}
            onSelectHippodromeEntry={handleSelectHippodromeEntry}
            onOpenHippodromePicker={() => {
              setHasChosenHippodrome(false);
              setActiveTab('dashboard');
            }}
            onRefreshAndCalibrate={handleDashboardRefreshAndCalibrate}
            onInspectHorse={(rIdx, horse) => handleHorseClick(horse, rIdx)}
            onSelectRaceIndex={(rIdx) => setSelectedRaceIndex(rIdx)}
            onOpenProgramAtRace={(rIdx) => {
              setSelectedRaceIndex(rIdx);
              setHasChosenHippodrome(true);
              setActiveTab('program');
            }}
            onWatchSimulationAtRace={(rIdx) => {
              setSelectedRaceIndex(rIdx);
              setHasChosenHippodrome(true);
              handleOpenSimulation();
            }}
            onOpenResultsAtRace={(rIdx) => {
              setSelectedRaceIndex(rIdx);
              setHasChosenHippodrome(true);
              setActiveTab('results');
            }}
            onFetchOfficialResults={handleFetchOfficialResults}
            resultsRefreshing={resultsRefreshing}
            altiliUnitPrice={algorithmSettings.altiliUnitPrice ?? 1.25}
            winningCoupons={winningCoupons}
            onOpenWinningTab={() => {
              setHasChosenHippodrome(true);
              setActiveTab('winning');
            }}
            allowEdgeBadges={
              calibrationReport?.selfCalSummary?.scorecard?.vsMarket?.verdict === 'MODEL_BETTER'
            }
          />
          </motion.div>
        ) : activeTab === 'winning' ? (
          <motion.div
            key="tab-winning"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <WinningCouponsTabPanel
              winningCoupons={winningCoupons}
              onScanHistoryForWinners={() => handleArchiveLatestFinishedDay(data.dateStr)}
              scanningHistory={archiveSyncing}
              historyStatusMsg={archiveStatusMsg}
              onOpenAltiliTab={() => {
                setHasChosenHippodrome(true);
                setActiveTab('altili');
              }}
              onOpenGanyanBotTab={() => {
                setHasChosenHippodrome(true);
                setActiveTab('ganyanbot');
              }}
            />
          </motion.div>
        ) : activeTab === 'ganyanbot' ? (
          <motion.div
            key="tab-ganyanbot"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <GanyanBotPanel
              hippodromes={data.hippodromes}
              selectedHippodromeIndex={selectedHippodromeIndex}
              selectedRaceIndex={selectedRaceIndex}
              settings={algorithmSettings}
              altiliUnitPrice={algorithmSettings.altiliUnitPrice ?? 1.25}
              isCurrentHippoLocked={Boolean(
                currentHippodrome &&
                  lockedHipposMap[`${currentHippodrome.date}_${currentHippodrome.key}`]
              )}
              calibrationReport={calibrationReport}
              intelOverrides={intelOverridesRef.current}
              botMode={ganyanBotMode}
              onChangeBotMode={(mode) => {
                setGanyanBotMode(mode);
                persistGanyanBotMode(mode);
              }}
              altiliWindow={ganyanBotAltiliWindow}
              onChangeAltiliWindow={(win) => {
                setGanyanBotAltiliWindow(win);
                persistGanyanBotWindow(win);
              }}
              botConfig={ganyanBotConfig}
              onChangeBotConfig={handleChangeBotConfig}
              onSyncBotConfigFromMain={handleSyncBotConfigFromMain}
              botLearningLedger={botLearningLedger}
              onApplyBotLearningToMain={() => {
                runBotLearningCheck(data.hippodromes, ganyanBotCache, true);
              }}
              botLearningStatusMsg={botLearningStatusMsg}
              botCache={ganyanBotCache}
              activeJobs={ganyanBotJobs}
              onStartAnalysis={handleStartGanyanBotAnalysis}
              onClearJobError={handleClearGanyanBotError}
              onSelectHippodromeIndex={(idx) => {
                userManuallyPickedHippoRef.current = true;
                const h = data.hippodromes[idx];
                setSelectedHippodromeIndex(idx);
                setSelectedRaceIndex(h ? pickClosestUpcomingRaceIndex(h) : 0);
                setHasChosenHippodrome(true);
              }}
              onSelectRaceIndex={(rIdx) => setSelectedRaceIndex(rIdx)}
              onInspectHorse={(rIdx, horse) => handleHorseClick(horse, rIdx)}
              onOpenProgramAtRace={(rIdx) => {
                setSelectedRaceIndex(rIdx);
                setHasChosenHippodrome(true);
                setActiveTab('program');
              }}
              onWatchSimulationAtRace={(rIdx) => {
                setSelectedRaceIndex(rIdx);
                setHasChosenHippodrome(true);
                handleOpenSimulation();
              }}
              onFetchOfficialResults={handleFetchOfficialResults}
              resultsRefreshing={resultsRefreshing}
              userGeminiApiKey={userGeminiApiKey}
              onUserGeminiApiKeyChange={handleUserGeminiApiKeyChange}
              isAdmin={Boolean(adminToken)}
              raceArchives={raceArchives}
              onNavigateTab={(tab) => {
                setHasChosenHippodrome(true);
                setActiveTab(tab);
              }}
            />
          </motion.div>
        ) : activeTab === 'game' ? (
          <motion.div
            key="tab-game"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <GameHubPanel
              hippodromes={data.hippodromes}
              selectedHippodromeIndex={selectedHippodromeIndex}
              selectedRaceIndex={selectedRaceIndex}
              initialHorseId={selectedHorseId}
              dateStr={data.dateStr}
              onSelectHippodromeIndex={(idx) => {
                userManuallyPickedHippoRef.current = true;
                const h = data.hippodromes[idx];
                setSelectedHippodromeIndex(idx);
                setSelectedRaceIndex(h ? pickClosestUpcomingRaceIndex(h) : 0);
                setHasChosenHippodrome(true);
              }}
              onSelectRaceIndex={(rIdx) => setSelectedRaceIndex(rIdx)}
              onOpenBulletin={() => {
                setHasChosenHippodrome(true);
                setCalibModalHippoIdx(null);
                setActiveTab('program');
                if (typeof window !== 'undefined') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              onExitGameMode={handleGoHome}
            />
          </motion.div>
        ) : activeTab === 'settings' ? (
          <motion.div
            key="tab-settings"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
          <AlgorithmSettingsPanel
            settings={algorithmSettings}
            onChange={handleSettingsChange}
            onReset={handleResetSettings}
            uiTheme={uiTheme}
            onUiThemeChange={setUiTheme}
            calibrationReport={calibrationReport}
            calibrationRunning={calibrationRunning}
            calibProgressDetail={calibProgressDetail}
            calibrationProgress={calibrationProgress}
            calibrationError={calibrationError}
            activeBulletin={data?.hippodromes || []}
            modelVersions={modelVersions}
            activeModelVersionId={activeModelVersionId}
            lockedCount={
              data.hippodromes.filter((h) => Boolean(lockedHipposMap[`${h.date}_${h.key}`])).length
            }
            totalHippodromes={data.hippodromes.length}
            onRunGlobalCalibration={handleRunCalibration}
            onApplyCalibratedSettings={(next) => {
              handleSettingsChange(next);
              if (getInMemoryAdminToken()) {
                void handlePublishGlobalCalibration(next);
              }
            }}
            onRollbackVersion={handleRollbackModelVersion}
            onNavigateToRace={(hIdx, rIdx) => {
              setSelectedHippodromeIndex(hIdx);
              setSelectedRaceIndex(rIdx);
              setActiveTab('program');
            }}
            onUnlockAllBulletins={handleUnlockAllBulletins}
            onOpenDashboard={() => setActiveTab('dashboard')}
            adminToken={adminToken}
            onAdminTokenChange={handleAdminTokenChange}
            publishedCalibAt={publishedCalibAt}
            publishStatusMsg={publishStatusMsg}
            onPublishGlobalCalibration={handlePublishGlobalCalibration}
            calibrationLocked={calibrationLocked}
            calibrationLockedAt={calibrationLockedAt}
            onToggleCalibrationLock={handleToggleCalibrationLock}
          />
          </motion.div>
        ) : activeTab === 'results' ? (
          <motion.div
            key="tab-results"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
          <ResultsPanel
            hippodrome={currentHippodrome}
            selectedRace={currentRace}
            simResultsMap={simResultsMap}
            onFetchOfficialResults={handleFetchOfficialResults}
            resultsRefreshing={resultsRefreshing}
            lastAutoResultsSyncAt={lastAutoResultsSyncAt}
            onSelectRaceIndex={(idx) => {
              setSelectedRaceIndex(idx);
              setActiveTab('program');
            }}
            onSyncRaceIndex={(idx) => setSelectedRaceIndex(idx)}
            onStartSimulation={(rIdxOverride) => {
              if (typeof rIdxOverride === 'number') setSelectedRaceIndex(rIdxOverride);
              handleOpenSimulation();
            }}
            onInspectHorse={(rIdx, horse) => handleHorseClick(horse, rIdx)}
            raceArchives={raceArchives}
            archiveSyncing={archiveSyncing}
            archiveStatusMsg={archiveStatusMsg}
            archiveLatestDate={archiveLatestDate}
            onArchiveLatestDay={() => handleArchiveLatestFinishedDay(data.dateStr)}
            firebaseUser={firebaseUser}
            authBusy={authBusy}
            onSignInGoogle={handleSignInGoogle}
            onSignOutGoogle={handleSignOutGoogle}
            winningCoupons={winningCoupons}
            ganyanBotCache={ganyanBotCache}
            requestedSubTab={resultsSubTabReq.tab}
            requestedSubTabNonce={resultsSubTabReq.nonce}
            aiLearningMemory={aiLearningMemory}
            aiLearningBusyKey={aiLearningBusyKey}
            aiLearningError={aiLearningError}
            onAnalyzeRaceAutopsy={(rIdx) => handleAnalyzeRaceAutopsy(rIdx)}
          />
          </motion.div>
        ) : (
          <motion.div
            key="tab-program"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-1 md:space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 px-2 md:px-0">
              <div className="hidden md:flex items-center gap-2 text-xs text-slate-600">
                <span className="font-display text-sm font-extrabold text-slate-900">
                  {currentHippodrome.name} · {currentRace ? `${currentRace.number}. Koşu` : ''}
                </span>
                {currentRace && (
                  <span className="font-mono tabular-nums text-slate-600">
                    ({currentRace.time} · {currentRace.distance} {currentRace.surfaceLabel})
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  onClick={() => handleFetchOfficialResults(currentHippodrome)}
                  disabled={resultsRefreshing}
                  className={`min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition whitespace-nowrap disabled:opacity-60 inline-flex items-center justify-center gap-1.5 ${
                    showOfficialResults
                      ? 'neu-btn text-emerald-700 ring-1 ring-emerald-500/40 md:neu-btn-emerald md:ring-0'
                      : 'neu-btn text-slate-800'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 md:text-current" strokeWidth={2.2} />
                  <span>{resultsRefreshing ? 'Alınıyor...' : 'Resmi Sonuç'}</span>
                </button>
                <button
                  onClick={loadAllData}
                  className="hidden sm:inline-flex items-center justify-center gap-1.5 neu-btn min-h-[40px] px-3.5 rounded-xl text-slate-700 text-xs font-semibold whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" strokeWidth={2.1} />
                  <span>Yenile</span>
                </button>
                <button
                  onClick={handleOpenSimulation}
                  disabled={!currentRace}
                  className="neu-btn-active min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold tracking-wide whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                >
                  <Tv className="w-3.5 h-3.5 shrink-0 text-rose-400" strokeWidth={2.2} />
                  <span>Koşu Simülasyonu</span>
                </button>
              </div>
            </div>

            {/* Top 3 Picks: Compact horizontal chip rail on mobile so 4–5 RaceTable runners appear above the fold */}
            {top3Picks.length > 0 && (
              <section
                aria-label="Öne Çıkan Adaylar"
                className="flex md:grid md:grid-cols-3 gap-1.5 md:gap-2 overflow-x-auto no-scrollbar px-2 md:px-0 pb-0"
              >
                {top3Picks.map(({ horse: pick, isSurpriseSlot }, idx) => {
                  const winPct = pick.scoreBreakdown?.winProbPct ?? pick.scoreBreakdown?.impliedWinProbPct ?? 0;
                  const workoutNote = pick.scoreBreakdown?.workoutReadiness?.raceJockeyWorked
                    ? 'Kendi Jokeyi İdmanda'
                    : pick.scoreBreakdown?.workoutReadiness?.preRaceWorked
                      ? 'İdmanlı'
                      : null;
                  return (
                  <button
                    key={`${pick.id}-${idx}`}
                    onClick={() => handleHorseClick(pick)}
                    className={`neu-card-sm rounded-lg md:rounded-xl px-2 md:px-3 py-1 md:py-2.5 text-left transition hover:translate-y-[-1px] active:scale-[0.99] flex items-center justify-between gap-1.5 md:gap-2 shrink-0 min-w-[162px] md:min-w-0 ${
                      isSurpriseSlot ? 'ring-1 ring-amber-400/50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
                      <div
                        className={`w-5 h-5 md:w-7 md:h-7 rounded-md md:rounded-lg flex items-center justify-center shrink-0 font-mono text-[10px] md:text-xs font-extrabold ${
                          idx === 0
                            ? 'bg-emerald-600 text-white'
                            : idx === 1
                              ? 'bg-blue-600 text-white'
                              : 'bg-amber-600 text-white'
                        }`}
                      >
                        {isSurpriseSlot ? (
                          <Sparkles className="w-2.5 h-2.5 md:w-3.5 md:h-3.5" strokeWidth={2.3} />
                        ) : (
                          <Award className="w-2.5 h-2.5 md:w-3.5 md:h-3.5" strokeWidth={2.3} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9.5px] md:text-[10.5px] font-semibold text-slate-500 truncate leading-none md:leading-tight">
                          {isSurpriseSlot ? (
                            <span className="text-amber-800 font-bold">Sürpriz</span>
                          ) : (
                            <span>{idx + 1}. Aday</span>
                          )}{' '}
                          · #{pick.startNumber}
                          {workoutNote ? (
                            <span className="hidden md:inline"> · {workoutNote}</span>
                          ) : null}
                        </div>
                        <div className="font-display font-bold text-[11.5px] md:text-sm text-slate-900 truncate leading-tight mt-0.5 md:mt-0">
                          {pick.name}
                          <span className="hidden md:inline font-sans font-normal text-[11px] text-slate-600 ml-1.5">
                            {pick.jockey}
                            {pick.agfPercentage > 0 ? ` · AGF %${pick.agfPercentage.toFixed(1)}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <div className="text-right neu-inset-sm px-1.5 md:px-2.5 py-0.5 md:py-1 rounded-md md:rounded-lg font-mono tabular-nums">
                        <div
                          className={`text-[11px] md:text-sm font-extrabold leading-none ${
                            isSurpriseSlot ? 'text-amber-800' : 'text-emerald-700'
                          }`}
                        >
                          %{winPct.toFixed(1)}
                        </div>
                        <div className="hidden md:block text-[10px] font-bold text-slate-600 mt-0.5">
                          {Math.round(pick.predictionScore)}p
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 hidden" />
                    </div>
                  </button>
                  );
                })}
              </section>
            )}

            {/* Race Details Table */}
            {currentRace ? (
              <RaceTable
                race={currentRace}
                onHorseClick={handleHorseClick}
                starredHorseIds={currentStarredSet}
                onToggleStarHorse={handleToggleStarHorse}
                showOfficialResults={showOfficialResults}
                isEnriching={isEnriching}
                enrichingCount={enrichProgress.loaded}
                enrichedTotal={enrichProgress.total}
                allowEdgeBadges={
                  calibrationReport?.selfCalSummary?.scorecard?.vsMarket?.verdict === 'MODEL_BETTER'
                }
              />
            ) : (
              <div className="neu-card text-center py-12 text-slate-600 rounded-2xl">
                Bu hipodromda koşu verisi bulunamadı.
              </div>
            )}
          </motion.div>
        )}
        </AnimatePresence>
        </MotionConfig>
      </main>

      {/* Fixed Mobile Thumb-Zone Bottom Navigation Bar (< md) — 6 Ergonomic Tabs incl. Tutanlar */}
      {activeTab !== 'game' && (
      <nav
        aria-label="Mobil Alt Navigasyon"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 neu-bottom-bar pb-safe"
      >
        <div className="grid grid-cols-6 items-center px-1 pt-0.5 pb-1 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => {
              setCalibModalHippoIdx(null);
              setActiveTab('dashboard');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'dashboard' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            <LayoutDashboard
              className={`w-[18px] h-[18px] ${activeTab === 'dashboard' ? 'theme-nav-active-icon' : ''}`}
              strokeWidth={activeTab === 'dashboard' ? 2.4 : 1.9}
            />
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">Panel</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasChosenHippodrome(true);
              setCalibModalHippoIdx(null);
              setActiveTab('program');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'program' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            <CalendarDays
              className={`w-[18px] h-[18px] ${activeTab === 'program' ? 'theme-nav-active-icon' : ''}`}
              strokeWidth={activeTab === 'program' ? 2.4 : 1.9}
            />
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">Program</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasChosenHippodrome(true);
              setCalibModalHippoIdx(null);
              setActiveTab('altili');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'altili' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            <Ticket
              className={`w-[18px] h-[18px] ${activeTab === 'altili' ? 'theme-nav-active-icon' : ''}`}
              strokeWidth={activeTab === 'altili' ? 2.4 : 1.9}
            />
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">Altılı</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasChosenHippodrome(true);
              setCalibModalHippoIdx(null);
              setActiveTab('ganyanbot');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'ganyanbot' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            {activeGanyanBotJob ? (
              <RefreshCw
                className="w-[18px] h-[18px] theme-nav-active-icon animate-spin"
                strokeWidth={2.4}
              />
            ) : (
              <Bot
                className={`w-[18px] h-[18px] ${activeTab === 'ganyanbot' ? 'theme-nav-active-icon' : ''}`}
                strokeWidth={activeTab === 'ganyanbot' ? 2.4 : 1.9}
              />
            )}
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">
              {activeGanyanBotJob ? 'Çalışıyor' : 'Bot'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasChosenHippodrome(true);
              setCalibModalHippoIdx(null);
              setActiveTab('winning');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'winning' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            <div className="relative">
              <Award
                className={`w-[18px] h-[18px] ${activeTab === 'winning' ? 'text-emerald-600' : 'text-amber-600'}`}
                strokeWidth={activeTab === 'winning' ? 2.4 : 2.0}
              />
              {winningCoupons.length > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-1 rounded-full bg-emerald-600 text-white font-mono text-[8.5px] font-extrabold flex items-center justify-center">
                  {winningCoupons.length}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">Tutanlar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setHasChosenHippodrome(true);
              setCalibModalHippoIdx(null);
              setResultsSubTabReq((prev) => ({ tab: 'bulletin', nonce: prev.nonce + 1 }));
              setActiveTab('results');
            }}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              activeTab === 'results' ? 'theme-nav-active' : 'text-slate-500'
            }`}
          >
            <div className="relative">
              <Trophy
                className={`w-[18px] h-[18px] ${activeTab === 'results' ? 'theme-nav-active-icon' : ''}`}
                strokeWidth={activeTab === 'results' ? 2.4 : 1.9}
              />
              {resultsBadgeCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] px-1 rounded-full bg-rose-600 text-white font-mono text-[8.5px] font-extrabold flex items-center justify-center">
                  {resultsBadgeCount}
                </span>
              )}
            </div>
            <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">Sonuç</span>
          </button>
        </div>
      </nav>
      )}

      {/* Mobile Select-Race-First Simulation Picker Modal */}
      {isMobileSimPickerOpen && currentHippodrome && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Simüle Edilecek Koşuyu Seçin"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
          onClick={() => setIsMobileSimPickerOpen(false)}
        >
          <div
            className="w-full max-w-md neu-card rounded-2xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-300/60">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-900">
                  Önce Koşuyu Seçin · Simüle Et
                </h3>
                <p className="text-xs text-slate-600">
                  {currentHippodrome.name} · Simülasyonu başlatmak istediğiniz koşuya dokunun
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileSimPickerOpen(false)}
                aria-label="Kapat"
                className="neu-btn w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-0.5">
              {currentHippodrome.races.map((race, rIdx) => (
                <button
                  key={`mobile-sim-pick-${race.number}-${rIdx}`}
                  type="button"
                  onClick={() => {
                    setSelectedRaceIndex(rIdx);
                    setIsMobileSimPickerOpen(false);
                    handleOpenSimulation();
                  }}
                  className={`w-full rounded-xl p-3 text-left flex items-center justify-between gap-3 transition-all ${
                    selectedRaceIndex === rIdx ? 'neu-btn-active' : 'neu-inset hover:bg-white/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-extrabold tabular-nums">
                      {race.number}. Koşu · {race.time}
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        selectedRaceIndex === rIdx ? 'text-slate-200' : 'text-slate-600'
                      }`}
                    >
                      {race.distanceMeters || 1400}m {race.surfaceLabel || race.surface} ·{' '}
                      {race.horses.filter((h) => !h.scratched).length} At
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold shrink-0">
                    <Play className="w-3 h-3 fill-current" />
                    <span>Simüle Et</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Horse Detail & History Modal */}
      {isModalOpen && modalRace && (() => {
        const modalHorseObj = modalRace.horses.find((h) => h.id === selectedHorseId) || null;
        const modalArchiveAppearances = modalHorseObj
          ? getHorseArchiveAppearances(
              modalHorseObj,
              historicalKnowledge,
              currentHippodrome?.date
            )
          : [];
        return (
        <HorseDetailModal
          horse={modalHorseObj}
          race={modalRace}
          history={selectedHorseHistory}
          surfaceStats={selectedHorseStats}
          gallops={selectedHorseGallops}
          archiveAppearances={modalArchiveAppearances}
          loading={modalLoading}
          isStarred={Boolean(
            selectedHorseId &&
              (starredMap[
                `${currentHippodrome.date}_${currentHippodrome.key}_${modalRace.number}`
              ] || []).includes(selectedHorseId)
          )}
          onToggleStar={() => {
            if (!selectedHorseId) return;
            const modalStarKey = `${currentHippodrome.date}_${currentHippodrome.key}_${modalRace.number}`;
            setStarredMap((prev) => {
              const existing = prev[modalStarKey] || [];
              const nextList = existing.includes(selectedHorseId)
                ? existing.filter((id) => id !== selectedHorseId)
                : [...existing, selectedHorseId];
              const next = { ...prev, [modalStarKey]: nextList };
              try {
                localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify(next));
              } catch {
                // Ignore storage quota errors
              }
              return next;
            });
          }}
          onOpenRaceProgram={() => {
            const targetIdx =
              modalRaceIndex !== null
                ? modalRaceIndex
                : currentHippodrome.races.findIndex((r) => r.number === modalRace.number);
            if (targetIdx >= 0) setSelectedRaceIndex(targetIdx);
            setHasChosenHippodrome(true);
            setActiveTab('program');
          }}
          onSimulateRace={() => {
            const targetIdx =
              modalRaceIndex !== null
                ? modalRaceIndex
                : currentHippodrome.races.findIndex((r) => r.number === modalRace.number);
            if (targetIdx >= 0) setSelectedRaceIndex(targetIdx);
            setHasChosenHippodrome(true);
            handleOpenSimulation();
          }}
          onPlayInGame={() => {
            const targetIdx =
              modalRaceIndex !== null
                ? modalRaceIndex
                : currentHippodrome.races.findIndex((r) => r.number === modalRace.number);
            if (targetIdx >= 0) setSelectedRaceIndex(targetIdx);
            setHasChosenHippodrome(true);
            setActiveTab('game');
            if (typeof window !== 'undefined') {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          onClose={() => setIsModalOpen(false)}
        />
        );
      })()}

      {/* Full-Screen 3D Broadcast Simulation */}
      {isSimOpen && currentRace && (
        <Race3D
          horses={currentRace.horses}
          distance={currentRace.distanceMeters || 1400}
          surface={currentRace.surfaceLabel || currentRace.surface}
          raceNumber={currentRace.number}
          raceTime={currentRace.time}
          raceBestTime={currentRace.bestTime}
          hippodromeName={currentHippodrome.name}
          city={currentHippodrome.city}
          raceKey={currentRaceStarKey}
          isNightDefault={Boolean(currentHippodrome.weather?.isNight)}
          weatherText={currentHippodrome.weather?.text}
          trackCondition={
            /çim|cim/i.test(currentRace.surfaceLabel || currentRace.surface || '')
              ? currentHippodrome.weather?.turfCondition
              : currentHippodrome.weather?.dirtCondition
          }
          luckPct={algorithmSettings.simulationLuckPct}
          sampledOrders={currentRace.monteCarloMeta?.sampledOrders}
          raceSeed={currentRace.monteCarloMeta?.seed}
          starredHorseIds={currentStarredArray}
          onRaceComplete={handleRaceSimComplete}
          onClose={() => setIsSimOpen(false)}
        />
      )}

      {/* Pre-Prediction 20-Day Hippodrome Calibration & Lock Modal */}
      {calibModalHippoIdx !== null && data.hippodromes[calibModalHippoIdx] && (
        <HippodromeCalibrationModal
          hippodrome={data.hippodromes[calibModalHippoIdx]}
          stage={calibModalStage}
          progressDetail={calibProgressDetail}
          errorMsg={calibModalError}
          lockedRecord={
            lockedHipposMap[
              `${data.hippodromes[calibModalHippoIdx].date}_${data.hippodromes[calibModalHippoIdx].key}`
            ] || null
          }
          report={calibrationReport}
          onStartCalibrateAndLock={() => handleStartCalibrateAndLock(calibModalHippoIdx)}
          onSkipWithoutLock={() => {
            const skippedIdx = calibModalHippoIdx;
            const skippedHippo = data.hippodromes[skippedIdx];
            if (skippedHippo) {
              const skey = `${skippedHippo.date}_${skippedHippo.key}`;
              handledCalibKeysRef.current.add(skey);
              persistHandledCalibKey(skey);
            }
            setCalibModalHippoIdx(null);
            setCalibModalStage('prompt');
            enrichHippodromeAllRaces(skippedIdx);
          }}
          onCloseAfterComplete={() => {
            const doneHippo = data.hippodromes[calibModalHippoIdx];
            if (doneHippo) {
              const dkey = `${doneHippo.date}_${doneHippo.key}`;
              handledCalibKeysRef.current.add(dkey);
              persistHandledCalibKey(dkey);
              calibratedDateRef.current = doneHippo.date;
              persistCalibratedDateStr(doneHippo.date);
            }
            setCalibModalHippoIdx(null);
            setCalibModalStage('prompt');
          }}
        />
      )}
    </div>
  );
};

export default App;