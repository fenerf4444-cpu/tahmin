import {
  AlgorithmSettings,
  ArchivedRacePrediction,
  CalibrationReport,
  DataQualityLogEntry,
  DEFAULT_ALGORITHM_SETTINGS,
  EmpiricalEntityPriors,
  GanyanBotCacheEntry,
  GanyanBotLearningLedger,
  Hippodrome,
  HorseHistoryData,
  HourlyWeatherMetrics,
  MarketSnapshotEntry,
  ModelVersionEntry,
  PredictionSnapshot,
  ProviderMetaEntry,
  Race,
  SamePoolLogitDriftEntry,
  SimulatedRaceResult,
  WinningCouponRecord,
} from '../types';

export const HISTORY_RETENTION_DAYS = 365;

export function getRetentionCutoffDateStr(
  days = HISTORY_RETENTION_DAYS,
  minFloorDate?: string
): string {
  const safeDays = Math.max(1, Math.round(days));
  const trNow = new Date(Date.now() + 3 * 60 * 60 * 1000 - safeDays * 86_400_000);
  const cutoff = trNow.toISOString().slice(0, 10).replace(/-/g, '');
  if (minFloorDate && /^\d{8}$/.test(minFloorDate)) {
    return cutoff < minFloorDate ? minFloorDate : cutoff;
  }
  return cutoff;
}
import { EMPTY_BOT_LEARNING_LEDGER } from './botCalibrationBridge';
import { buildEngine2PredictionSnapshot } from './engine2/confidenceAndSnapshots';

export const IDB_NAME = 'TjkArchiveDB';
export const IDB_VERSION = 4;

export const STORE_RACES = 'raceArchives';
export const STORE_SIMS = 'simArchives';
export const STORE_HISTORICAL_DAYS = 'historicalRaces';
export const STORE_MARKET_SNAPSHOTS = 'marketSnapshots';
export const STORE_WEATHER_HISTORY = 'weatherHistory';
export const STORE_MODEL_REGISTRY = 'modelRegistry';
export const STORE_PREDICTION_SNAPSHOTS = 'predictionSnapshots';
export const STORE_FEATURE_SNAPSHOTS = 'featureSnapshots';
export const STORE_PROVIDER_REGISTRY = 'providerRegistry';
export const STORE_DATA_QUALITY_LOGS = 'dataQualityLogs';
export const STORE_MODEL_VERSIONS = 'modelVersions';
export const STORE_HORSE_RATINGS = 'horseRatings';
export const STORE_WINNING_COUPONS = 'winningCoupons';

export interface CachedHistoricalDayPayload {
  id: string; // YYYYMMDD
  date: string;
  fetchedAt: number;
  hippodromes: Array<{
    key: string;
    code: string;
    cityName: string;
    shortCity: string;
    isNight: boolean;
    sonuclarFull: any;
    programAgf: any;
  }>;
}

export interface ModelRegistryEntry {
  key: string;
  versionId?: string;
  status?: 'champion' | 'research_only';
  calibratedSettings: AlgorithmSettings;
  softmaxTemperature: number;
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Record<string, number>;
  updatedAt: number;
  daysAnalyzed: number;
  totalRacesAnalyzed: number;
  afterLogLoss?: number;
  afterBrier?: number;
  empiricalPriors?: EmpiricalEntityPriors;
  calibrationLocked?: boolean;
  lockedAtMs?: number;
}

export interface FeatureSnapshotRecord {
  snapshotId: string;
  raceId: string;
  asOfUtc: string;
  featureHash: string;
  vectorsByHorseId: Record<string, Record<string, number | null>>;
}

export interface HorseRatingRecord {
  horseId: string;
  rating: number;
  sigma: number;
  updatedAtUtc: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function openArchiveDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(STORE_RACES)) {
          const store = dbInst.createObjectStore(STORE_RACES, { keyPath: 'archiveId' });
          store.createIndex('raceDate', 'raceDate', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_SIMS)) {
          const simStore = dbInst.createObjectStore(STORE_SIMS, { keyPath: 'simId' });
          simStore.createIndex('simulatedAt', 'simulatedAt', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_HISTORICAL_DAYS)) {
          const histStore = dbInst.createObjectStore(STORE_HISTORICAL_DAYS, { keyPath: 'id' });
          histStore.createIndex('date', 'date', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_MARKET_SNAPSHOTS)) {
          const snapStore = dbInst.createObjectStore(STORE_MARKET_SNAPSHOTS, {
            keyPath: 'snapshotId',
          });
          snapStore.createIndex('date', 'date', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_WEATHER_HISTORY)) {
          const weatherStore = dbInst.createObjectStore(STORE_WEATHER_HISTORY, {
            keyPath: 'cacheKey',
          });
          weatherStore.createIndex('fetchedAt', 'fetchedAt', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_MODEL_REGISTRY)) {
          dbInst.createObjectStore(STORE_MODEL_REGISTRY, { keyPath: 'key' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_PREDICTION_SNAPSHOTS)) {
          const ps = dbInst.createObjectStore(STORE_PREDICTION_SNAPSHOTS, { keyPath: 'snapshotId' });
          ps.createIndex('raceId', 'raceId', { unique: false });
          ps.createIndex('raceDate', 'raceDate', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_FEATURE_SNAPSHOTS)) {
          const fs = dbInst.createObjectStore(STORE_FEATURE_SNAPSHOTS, { keyPath: 'snapshotId' });
          fs.createIndex('raceId', 'raceId', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_PROVIDER_REGISTRY)) {
          dbInst.createObjectStore(STORE_PROVIDER_REGISTRY, { keyPath: 'id' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_DATA_QUALITY_LOGS)) {
          const dq = dbInst.createObjectStore(STORE_DATA_QUALITY_LOGS, { keyPath: 'id' });
          dq.createIndex('providerId', 'providerId', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_MODEL_VERSIONS)) {
          const mv = dbInst.createObjectStore(STORE_MODEL_VERSIONS, { keyPath: 'versionId' });
          mv.createIndex('createdAtMs', 'createdAtMs', { unique: false });
        }
        if (!dbInst.objectStoreNames.contains(STORE_HORSE_RATINGS)) {
          dbInst.createObjectStore(STORE_HORSE_RATINGS, { keyPath: 'horseId' });
        }
        if (!dbInst.objectStoreNames.contains(STORE_WINNING_COUPONS)) {
          const wc = dbInst.createObjectStore(STORE_WINNING_COUPONS, { keyPath: 'couponId' });
          wc.createIndex('dateStr', 'dateStr', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const idb = await openArchiveDb();
  if (!idb || !idb.objectStoreNames.contains(storeName)) return [];
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbGetOne<T>(storeName: string, key: string): Promise<T | null> {
  const idb = await openArchiveDb();
  if (!idb || !idb.objectStoreNames.contains(storeName)) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbPutMany<T>(storeName: string, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const idb = await openArchiveDb();
  if (!idb || !idb.objectStoreNames.contains(storeName)) return;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      items.forEach((item) => store.put(item));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Historical Day Cache for Walk-Forward Calibration ---

export async function loadCachedHistoricalDay(
  dateYmd: string
): Promise<CachedHistoricalDayPayload | null> {
  const rec = await idbGetOne<CachedHistoricalDayPayload>(STORE_HISTORICAL_DAYS, dateYmd);
  if (!rec) return null;
  const today = new Date();
  const todayYmd = `${today.getFullYear()}${String(nowMonth(today)).padStart(2, '0')}${String(
    today.getDate()
  ).padStart(2, '0')}`;
  if (dateYmd === todayYmd && Date.now() - rec.fetchedAt > 20 * 60 * 1000) {
    return null;
  }
  return rec;
}

function nowMonth(d: Date): number {
  return d.getMonth() + 1;
}

export async function saveCachedHistoricalDay(
  payload: CachedHistoricalDayPayload
): Promise<void> {
  await idbPutMany(STORE_HISTORICAL_DAYS, [payload]);
}

interface SameDayBulletinCacheEntry {
  cacheKey: string;
  dateStr: string;
  savedAt: number;
  hippodromes: Hippodrome[];
}

const SAME_DAY_BULLETIN_CACHE_KEY = 'same_day_bulletin_v1';

export async function saveSameDayBulletinSnapshot(
  dateStr: string,
  hippodromes: Hippodrome[]
): Promise<void> {
  if (!/^\d{8}$/.test(dateStr) || !Array.isArray(hippodromes) || hippodromes.length === 0) return;
  const entry: SameDayBulletinCacheEntry = {
    cacheKey: SAME_DAY_BULLETIN_CACHE_KEY,
    dateStr,
    savedAt: Date.now(),
    hippodromes,
  };
  await idbPutMany(STORE_WEATHER_HISTORY, [entry]);
}

export async function loadSameDayBulletinSnapshot(
  targetDateStr: string
): Promise<Hippodrome[] | null> {
  if (!/^\d{8}$/.test(targetDateStr)) return null;
  const rec = await idbGetOne<SameDayBulletinCacheEntry>(
    STORE_WEATHER_HISTORY,
    SAME_DAY_BULLETIN_CACHE_KEY
  );
  if (!rec || rec.dateStr !== targetDateStr || !Array.isArray(rec.hippodromes)) return null;
  return rec.hippodromes;
}

const HORSE_HISTORY_KEY_PREFIX = 'horse_hist_v1_';
const HORSE_HISTORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedHorseHistoryEntry {
  cacheKey: string;
  fetchedAt: number;
  data: HorseHistoryData;
}

export async function loadCachedHorseHistory(
  horseId: string
): Promise<HorseHistoryData | null> {
  if (!horseId || !/^\d+$/.test(horseId)) return null;
  const rec = await idbGetOne<CachedHorseHistoryEntry>(
    STORE_WEATHER_HISTORY,
    `${HORSE_HISTORY_KEY_PREFIX}${horseId}`
  );
  if (!rec || !rec.data || Date.now() - rec.fetchedAt > HORSE_HISTORY_CACHE_TTL_MS) {
    return null;
  }
  return rec.data;
}

export async function saveCachedHorseHistory(data: HorseHistoryData): Promise<void> {
  if (!data?.horseId || !/^\d+$/.test(data.horseId)) return;
  if (data.pastRaces.length === 0 && data.gallops.length === 0 && data.surfaceStats.length === 0) {
    return;
  }
  const entry: CachedHorseHistoryEntry = {
    cacheKey: `${HORSE_HISTORY_KEY_PREFIX}${data.horseId}`,
    fetchedAt: data.fetchedAt || Date.now(),
    data,
  };
  await idbPutMany(STORE_WEATHER_HISTORY, [entry]);
}

export async function loadAllCachedHorseHistories(
  maxEntries = 400
): Promise<HorseHistoryData[]> {
  const rows = await idbGetAll<Record<string, unknown>>(STORE_WEATHER_HISTORY);
  const now = Date.now();
  const valid: CachedHorseHistoryEntry[] = [];
  for (const row of rows) {
    const k = typeof row?.cacheKey === 'string' ? row.cacheKey : '';
    if (!k.startsWith(HORSE_HISTORY_KEY_PREFIX)) continue;
    const fetchedAt = typeof row.fetchedAt === 'number' ? row.fetchedAt : 0;
    const data = row.data as HorseHistoryData | undefined;
    if (!data?.horseId || now - fetchedAt > HORSE_HISTORY_CACHE_TTL_MS) continue;
    valid.push({ cacheKey: k, fetchedAt, data });
  }
  valid.sort((a, b) => b.fetchedAt - a.fetchedAt);
  return valid.slice(0, maxEntries).map((v) => v.data);
}

// --- Same-Pool Market Snapshots & Logit Drift ---

const SESSION_SNAPSHOT_FALLBACK = new Map<string, MarketSnapshotEntry[]>();

function computeMinutesBeforePost(
  dateYmd: string,
  scheduledRaceTime: string | undefined,
  capturedAtMs: number
): number | null {
  if (!scheduledRaceTime || !/^\d{8}$/.test(dateYmd)) return null;
  const match = scheduledRaceTime.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const year = Number(dateYmd.slice(0, 4));
  const month = Number(dateYmd.slice(4, 6)) - 1;
  const day = Number(dateYmd.slice(6, 8));
  const hourTr = Number(match[1]);
  const minTr = Number(match[2]);
  // Turkey is UTC+3 year-round -> convert race post time cleanly to UTC ms
  const postUtcMs = Date.UTC(year, month, day, hourTr - 3, minTr, 0);
  return Math.round((postUtcMs - capturedAtMs) / 60_000);
}

function logitProb(p: number): number {
  const clamped = Math.min(0.95, Math.max(0.008, p));
  return Math.log(clamped / (1 - clamped));
}

export async function recordMarketSnapshot(entry: MarketSnapshotEntry): Promise<void> {
  const key = `${entry.date}_${entry.hippoKey}_R${entry.raceNumber}_${entry.poolType}`;
  const existingMem = SESSION_SNAPSHOT_FALLBACK.get(key) || [];
  const lastMem = existingMem[existingMem.length - 1];
  if (lastMem && entry.capturedAt - lastMem.capturedAt < 90_000) {
    return;
  }
  const minutesBeforePost =
    entry.minutesBeforePost ??
    computeMinutesBeforePost(entry.date, entry.scheduledRaceTime, entry.capturedAt);
  const enriched: MarketSnapshotEntry = {
    ...entry,
    minutesBeforePost,
  };
  SESSION_SNAPSHOT_FALLBACK.set(key, [...existingMem.slice(-11), enriched]);
  await idbPutMany(STORE_MARKET_SNAPSHOTS, [enriched]);
}

export async function getSamePoolAgfDrift(
  date: string,
  hippoKey: string,
  raceNumber: number,
  poolType: 'AGF1' | 'AGF2' | 'GANYAN' = 'AGF1'
): Promise<Record<string, number>> {
  const logitMap = await getSamePoolLogitDrift(date, hippoKey, raceNumber, poolType);
  const out: Record<string, number> = {};
  Object.entries(logitMap).forEach(([horseId, info]) => {
    out[horseId] = info.deltaPct;
  });
  return out;
}

export async function getSamePoolLogitDrift(
  date: string,
  hippoKey: string,
  raceNumber: number,
  poolType: 'AGF1' | 'AGF2' | 'GANYAN' = 'AGF1'
): Promise<Record<string, SamePoolLogitDriftEntry>> {
  const all = await idbGetAll<MarketSnapshotEntry>(STORE_MARKET_SNAPSHOTS);
  const matching = all
    .filter(
      (s) =>
        s.date === date &&
        s.hippoKey === hippoKey &&
        s.raceNumber === raceNumber &&
        s.poolType === poolType
    )
    .sort((a, b) => a.capturedAt - b.capturedAt);

  const memKey = `${date}_${hippoKey}_R${raceNumber}_${poolType}`;
  const source = matching.length >= 2 ? matching : SESSION_SNAPSHOT_FALLBACK.get(memKey) || [];
  if (source.length < 2) return {};

  const earliest = source[0];
  const latest = source[source.length - 1];
  if (latest.capturedAt - earliest.capturedAt < 60_000) return {};

  const extractProb = (h: MarketSnapshotEntry['horses'][number]): number => {
    if (poolType === 'GANYAN') {
      return h.ganyan > 1 ? 1 / h.ganyan : 0;
    }
    const pct = poolType === 'AGF2' ? h.agf2 : h.agf1;
    return pct > 0 ? pct / 100 : 0;
  };

  const sumEarly = earliest.horses.reduce((s, h) => s + extractProb(h), 0) || 1;
  const sumLate = latest.horses.reduce((s, h) => s + extractProb(h), 0) || 1;

  const earlyByHorse = new Map<string, number>();
  earliest.horses.forEach((h) => {
    const p = extractProb(h) / sumEarly;
    if (p > 0) earlyByHorse.set(h.horseId, p);
  });

  const drift: Record<string, SamePoolLogitDriftEntry> = {};
  latest.horses.forEach((h) => {
    const pLate = extractProb(h) / sumLate;
    const pEarly = earlyByHorse.get(h.horseId);
    if (pLate > 0 && pEarly && pEarly > 0) {
      drift[h.horseId] = {
        deltaLogit: Number((logitProb(pLate) - logitProb(pEarly)).toFixed(3)),
        deltaPct: Number(((pLate - pEarly) * 100).toFixed(2)),
        poolType,
        minutesBeforePost: latest.minutesBeforePost ?? null,
      };
    }
  });
  return drift;
}

// --- Open-Meteo Weather Cache ---

interface WeatherCacheDoc {
  cacheKey: string;
  fetchedAt: number;
  metrics: HourlyWeatherMetrics;
}

export async function loadWeatherCache(cacheKey: string): Promise<HourlyWeatherMetrics | null> {
  const doc = await idbGetOne<WeatherCacheDoc>(STORE_WEATHER_HISTORY, cacheKey);
  if (!doc) return null;
  const isPastHist =
    doc.metrics.source === 'OPEN_METEO_HIST_FORECAST' ||
    doc.metrics.source === 'OPEN_METEO_ARCHIVE';
  const maxAgeMs = isPastHist ? 14 * 86400_000 : 60 * 60_000;
  if (Date.now() - doc.fetchedAt > maxAgeMs) return null;
  return doc.metrics;
}

export async function saveWeatherCache(
  cacheKey: string,
  metrics: HourlyWeatherMetrics
): Promise<void> {
  await idbPutMany<WeatherCacheDoc>(STORE_WEATHER_HISTORY, [
    { cacheKey, fetchedAt: Date.now(), metrics },
  ]);
}

// --- Immutable Pre-Race Prediction Snapshots (Append-Only) ---

const SESSION_SNAPSHOTS_MEM = new Map<string, PredictionSnapshot>();
const LS_IMMUTABLE_SNAPSHOTS = 'tjk_immutable_snapshots_v4';

function readSnapshotsFallback(): PredictionSnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_IMMUTABLE_SNAPSHOTS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSnapshotsFallback(items: PredictionSnapshot[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_IMMUTABLE_SNAPSHOTS, JSON.stringify(items.slice(-120)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadPredictionSnapshot(snapshotId: string): Promise<PredictionSnapshot | null> {
  if (SESSION_SNAPSHOTS_MEM.has(snapshotId)) {
    return SESSION_SNAPSHOTS_MEM.get(snapshotId)!;
  }
  const idbHit = await idbGetOne<PredictionSnapshot>(STORE_PREDICTION_SNAPSHOTS, snapshotId);
  if (idbHit) {
    SESSION_SNAPSHOTS_MEM.set(snapshotId, idbHit);
    return idbHit;
  }
  const lsHit = readSnapshotsFallback().find((s) => s.snapshotId === snapshotId) || null;
  if (lsHit) SESSION_SNAPSHOTS_MEM.set(snapshotId, lsHit);
  return lsHit;
}

/**
 * Append-only persistence for pre-race PredictionSnapshot:
 * Once frozen, `frozenRunners`, `seed`, `modelHash`, `featureHash`, and `rosterHash`
 * CANNOT be mutated or overwritten.
 */
export async function saveImmutablePredictionSnapshot(
  snapshot: PredictionSnapshot
): Promise<{ saved: boolean; snapshot: PredictionSnapshot }> {
  const existing = await loadPredictionSnapshot(snapshot.snapshotId);
  if (existing) {
    // Immutable contract: never alter frozen predictions once captured!
    return { saved: false, snapshot: existing };
  }
  SESSION_SNAPSHOTS_MEM.set(snapshot.snapshotId, snapshot);
  const allLs = readSnapshotsFallback().filter((s) => s.snapshotId !== snapshot.snapshotId);
  writeSnapshotsFallback([...allLs, snapshot]);
  await idbPutMany(STORE_PREDICTION_SNAPSHOTS, [snapshot]);
  return { saved: true, snapshot };
}

/**
 * Append official race outcome ONLY onto `outcomeResolution` without modifying `frozenRunners`.
 */
export async function appendSnapshotOutcome(
  snapshotId: string,
  outcome: NonNullable<PredictionSnapshot['outcomeResolution']>
): Promise<PredictionSnapshot | null> {
  const existing = await loadPredictionSnapshot(snapshotId);
  if (!existing) return null;
  if (existing.outcomeResolution) return existing; // Already resolved once
  const updated: PredictionSnapshot = {
    ...existing,
    outcomeResolution: outcome,
  };
  SESSION_SNAPSHOTS_MEM.set(snapshotId, updated);
  const allLs = readSnapshotsFallback().map((s) => (s.snapshotId === snapshotId ? updated : s));
  writeSnapshotsFallback(allLs);
  await idbPutMany(STORE_PREDICTION_SNAPSHOTS, [updated]);
  return updated;
}

export async function listPredictionSnapshots(): Promise<PredictionSnapshot[]> {
  const idbAll = await idbGetAll<PredictionSnapshot>(STORE_PREDICTION_SNAPSHOTS);
  const memAll = Array.from(SESSION_SNAPSHOTS_MEM.values());
  const byId = new Map<string, PredictionSnapshot>();
  readSnapshotsFallback().forEach((s) => byId.set(s.snapshotId, s));
  idbAll.forEach((s) => byId.set(s.snapshotId, s));
  memAll.forEach((s) => byId.set(s.snapshotId, s));
  return Array.from(byId.values()).sort((a, b) =>
    b.createdAtUtc.localeCompare(a.createdAtUtc)
  );
}

// --- Model Registry & Versioned Champion/Challenger Rollback ---

const MODEL_REGISTRY_KEY = 'active_calibration_v4';
const LS_MODEL_REGISTRY_KEY = 'tjk_model_registry_v4';
const LS_MODEL_VERSIONS_KEY = 'tjk_model_versions_v4';
const memModelVersions = new Map<string, ModelVersionEntry>();

export async function loadModelRegistry(): Promise<ModelRegistryEntry | null> {
  const fromIdb = await idbGetOne<ModelRegistryEntry>(STORE_MODEL_REGISTRY, MODEL_REGISTRY_KEY);
  if (fromIdb) return fromIdb;
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_MODEL_REGISTRY_KEY);
    return raw ? (JSON.parse(raw) as ModelRegistryEntry) : null;
  } catch {
    return null;
  }
}

export async function saveModelRegistry(entry: Omit<ModelRegistryEntry, 'key'>): Promise<void> {
  const full: ModelRegistryEntry = {
    key: MODEL_REGISTRY_KEY,
    ...entry,
    calibratedSettings: {
      ...DEFAULT_ALGORITHM_SETTINGS,
      ...entry.calibratedSettings,
      softmaxTemperature: entry.softmaxTemperature,
    },
  };
  if (typeof localStorage !== 'undefined') {
    try {
      const compactRegistry: ModelRegistryEntry = {
        ...full,
        empiricalPriors: undefined,
      };
      localStorage.setItem(LS_MODEL_REGISTRY_KEY, JSON.stringify(compactRegistry));
    } catch {
      // Ignore
    }
  }
  await idbPutMany(STORE_MODEL_REGISTRY, [full]);
}

export async function loadModelVersions(): Promise<ModelVersionEntry[]> {
  const idbRows = await idbGetAll<ModelVersionEntry>(STORE_MODEL_VERSIONS);
  let lsRows: ModelVersionEntry[] = [];
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LS_MODEL_VERSIONS_KEY);
      lsRows = raw ? (JSON.parse(raw) as ModelVersionEntry[]) : [];
    } catch {
      lsRows = [];
    }
  }
  const byId = new Map<string, ModelVersionEntry>();
  lsRows.forEach((v) => byId.set(v.versionId, v));
  idbRows.forEach((v) => byId.set(v.versionId, v));
  memModelVersions.forEach((v, k) => byId.set(k, v));
  return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function saveModelVersion(version: ModelVersionEntry): Promise<void> {
  memModelVersions.set(version.versionId, version);
  const existing = await loadModelVersions();
  const next = [version, ...existing.filter((v) => v.versionId !== version.versionId)].slice(0, 25);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LS_MODEL_VERSIONS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  await idbPutMany(STORE_MODEL_VERSIONS, next);
}

export async function rollbackToModelVersion(versionId: string): Promise<ModelVersionEntry | null> {
  const versions = await loadModelVersions();
  const target = versions.find((v) => v.versionId === versionId);
  if (!target) return null;

  const updatedVersions: ModelVersionEntry[] = versions.map((v) => ({
    ...v,
    status:
      v.versionId === versionId
        ? 'champion'
        : v.status === 'champion'
          ? 'rolled_back'
          : v.status,
  }));

  updatedVersions.forEach((v) => memModelVersions.set(v.versionId, v));
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LS_MODEL_VERSIONS_KEY, JSON.stringify(updatedVersions));
    } catch {
      // Ignore
    }
  }
  await idbPutMany(STORE_MODEL_VERSIONS, updatedVersions);

  await saveModelRegistry({
    versionId: target.versionId,
    status: 'champion',
    calibratedSettings: target.calibratedSettings,
    softmaxTemperature: target.softmaxTemperature,
    segmentTemperatures: target.segmentTemperatures,
    conditionalLogitWeights: target.conditionalLogitWeights,
    updatedAt: Date.now(),
    daysAnalyzed: target.daysAnalyzed,
    totalRacesAnalyzed: target.sampleCount,
    afterLogLoss: target.afterLogLoss,
    afterBrier: target.afterBrier,
    empiricalPriors: target.empiricalPriors,
  });

  return { ...target, status: 'champion' };
}

export async function persistProviderRegistry(entries: ProviderMetaEntry[]): Promise<void> {
  await idbPutMany(STORE_PROVIDER_REGISTRY, entries);
}

export async function persistQualityLogs(logs: DataQualityLogEntry[]): Promise<void> {
  await idbPutMany(STORE_DATA_QUALITY_LOGS, logs.slice(-50));
}

// --- Locked Hippodrome Calibrated Predictions (Immutable once locked) ---

export interface LockedHippodromeRecord {
  lockKey: string; // `${raceDate}_${hippoKey}`
  raceDate: string;
  hippoKey: string;
  hippodromeName: string;
  lockedAtMs: number;
  calibrationDays: number;
  modelVersionId: string;
  calibratedSettings: AlgorithmSettings;
  softmaxTemperature: number;
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Record<string, number>;
  calibrationSummary: {
    daysAnalyzed: number;
    totalRacesAnalyzed: number;
    beforeLogLoss?: number;
    afterLogLoss?: number;
    afterEcePct?: number;
    afterTop1PlaceRatePct?: number;
    afterTop3CoveragePct?: number;
  };
  empiricalPriors?: EmpiricalEntityPriors;
  lockedRaces: Race[];
}

const LS_LOCKED_HIPPOS_KEY = 'tjk_locked_hippo_predictions_v1';
const memLockedHippos = new Map<string, LockedHippodromeRecord>();

function readLockedHipposFromLs(): Record<string, LockedHippodromeRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LS_LOCKED_HIPPOS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function compactRecordForLocalStorage(rec: LockedHippodromeRecord): LockedHippodromeRecord {
  return {
    ...rec,
    empiricalPriors: undefined,
    lockedRaces: rec.lockedRaces.map((r) => ({
      ...r,
      horses: r.horses.map((h) => ({
        ...h,
        pastRaces: [],
        surfaceStats: [],
        gallops: [],
      })),
    })),
  };
}

function writeLockedHipposToLs(mapObj: Record<string, LockedHippodromeRecord>): void {
  if (typeof localStorage === 'undefined') return;
  const sorted = Object.values(mapObj)
    .sort((a, b) => b.lockedAtMs - a.lockedAtMs)
    .slice(0, 12);
  try {
    const compact: Record<string, LockedHippodromeRecord> = {};
    sorted.forEach((item) => {
      compact[item.lockKey] = compactRecordForLocalStorage(item);
    });
    localStorage.setItem(LS_LOCKED_HIPPOS_KEY, JSON.stringify(compact));
  } catch {
    try {
      // Fallback: keep only the 3 most recent locked hippodromes in localStorage
      const tiny: Record<string, LockedHippodromeRecord> = {};
      sorted.slice(0, 3).forEach((item) => {
        tiny[item.lockKey] = compactRecordForLocalStorage(item);
      });
      localStorage.setItem(LS_LOCKED_HIPPOS_KEY, JSON.stringify(tiny));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export async function loadLockedHippodrome(
  raceDate: string,
  hippoKey: string
): Promise<LockedHippodromeRecord | null> {
  const lockKey = `${raceDate}_${hippoKey}`;
  if (memLockedHippos.has(lockKey)) return memLockedHippos.get(lockKey)!;

  const idbDoc = await idbGetOne<{ key: string; record: LockedHippodromeRecord }>(
    STORE_MODEL_REGISTRY,
    `locked_hippo_${lockKey}`
  );
  if (idbDoc?.record) {
    memLockedHippos.set(lockKey, idbDoc.record);
    return idbDoc.record;
  }

  const lsMap = readLockedHipposFromLs();
  if (lsMap[lockKey]) {
    memLockedHippos.set(lockKey, lsMap[lockKey]);
    return lsMap[lockKey];
  }
  return null;
}

export async function saveLockedHippodrome(
  record: LockedHippodromeRecord,
  overwrite = false
): Promise<{ saved: boolean; record: LockedHippodromeRecord }> {
  // Never overwrite an already locked hippodrome record unless explicit global re-calibration requests overwrite=true
  if (!overwrite) {
    const existing = await loadLockedHippodrome(record.raceDate, record.hippoKey);
    if (existing) {
      return { saved: false, record: existing };
    }
  }
  memLockedHippos.set(record.lockKey, record);
  const lsMap = readLockedHipposFromLs();
  lsMap[record.lockKey] = record;
  writeLockedHipposToLs(lsMap);
  await idbPutMany(STORE_MODEL_REGISTRY, [
    { key: `locked_hippo_${record.lockKey}`, record },
  ]);
  return { saved: true, record };
}

export async function clearLockedHippodromes(): Promise<void> {
  memLockedHippos.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(LS_LOCKED_HIPPOS_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  try {
    const idbAll = await idbGetAll<{ key: string }>(STORE_MODEL_REGISTRY);
    const db = await openArchiveDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_MODEL_REGISTRY, 'readwrite');
        const store = tx.objectStore(STORE_MODEL_REGISTRY);
        idbAll.forEach((row) => {
          if (row?.key?.startsWith('locked_hippo_')) {
            store.delete(row.key);
          }
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // Ignore IDB clear errors
  }
}

export async function listLockedHippodromes(
  raceDate?: string
): Promise<LockedHippodromeRecord[]> {
  const byKey = new Map<string, LockedHippodromeRecord>();
  const lsMap = readLockedHipposFromLs();
  Object.values(lsMap).forEach((rec) => {
    if (!raceDate || rec.raceDate === raceDate) byKey.set(rec.lockKey, rec);
  });
  const idbAll = await idbGetAll<{ key: string; record?: LockedHippodromeRecord }>(
    STORE_MODEL_REGISTRY
  );
  idbAll.forEach((row) => {
    if (row?.key?.startsWith('locked_hippo_') && row.record) {
      if (!raceDate || row.record.raceDate === raceDate) {
        byKey.set(row.record.lockKey, row.record);
      }
    }
  });
  memLockedHippos.forEach((rec) => {
    if (!raceDate || rec.raceDate === raceDate) byKey.set(rec.lockKey, rec);
  });
  return Array.from(byKey.values()).sort((a, b) => b.lockedAtMs - a.lockedAtMs);
}

const LAST_CALIBRATION_REPORT_KEY = 'last_calibration_report_v4';
const LS_LAST_CALIBRATION_REPORT_KEY = 'tjk_last_calibration_report_v1';

export async function saveLastCalibrationReport(report: CalibrationReport): Promise<void> {
  const fullDoc = { key: LAST_CALIBRATION_REPORT_KEY, report };
  if (typeof localStorage !== 'undefined') {
    try {
      const compactReport: CalibrationReport = {
        ...report,
        empiricalPriors: undefined,
        raceAnalyses: report.raceAnalyses.slice(0, 35),
      };
      localStorage.setItem(LS_LAST_CALIBRATION_REPORT_KEY, JSON.stringify(compactReport));
    } catch {
      // Ignore storage quota errors
    }
  }
  await idbPutMany(STORE_MODEL_REGISTRY, [fullDoc]);
}

export async function loadLastCalibrationReport(): Promise<CalibrationReport | null> {
  const fromIdb = await idbGetOne<{ key: string; report?: CalibrationReport }>(
    STORE_MODEL_REGISTRY,
    LAST_CALIBRATION_REPORT_KEY
  );
  if (fromIdb?.report) return fromIdb.report;
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LS_LAST_CALIBRATION_REPORT_KEY);
    return raw ? (JSON.parse(raw) as CalibrationReport) : null;
  } catch {
    return null;
  }
}

const BOT_LEARNING_LEDGER_KEY = 'ganyanbot_learning_ledger_v1';
const LS_BOT_LEARNING_LEDGER_KEY = 'tjk_bot_learning_ledger_v1';

export async function saveBotLearningLedger(ledger: GanyanBotLearningLedger): Promise<void> {
  const doc = {
    key: BOT_LEARNING_LEDGER_KEY,
    ledger: {
      ...ledger,
      entries: ledger.entries.slice(0, 60),
    },
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        LS_BOT_LEARNING_LEDGER_KEY,
        JSON.stringify({
          ...doc.ledger,
          entries: doc.ledger.entries.slice(0, 30),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  await idbPutMany(STORE_MODEL_REGISTRY, [doc]);
}

export async function loadBotLearningLedger(): Promise<GanyanBotLearningLedger> {
  const fromIdb = await idbGetOne<{ key: string; ledger?: GanyanBotLearningLedger }>(
    STORE_MODEL_REGISTRY,
    BOT_LEARNING_LEDGER_KEY
  );
  if (fromIdb?.ledger && typeof fromIdb.ledger === 'object') {
    return {
      ...EMPTY_BOT_LEARNING_LEDGER,
      ...fromIdb.ledger,
      recommendedWeights: {
        ...EMPTY_BOT_LEARNING_LEDGER.recommendedWeights,
        ...(fromIdb.ledger.recommendedWeights || {}),
      },
      recommendedKnobs: {
        ...EMPTY_BOT_LEARNING_LEDGER.recommendedKnobs,
        ...(fromIdb.ledger.recommendedKnobs || {}),
      },
      entries: Array.isArray(fromIdb.ledger.entries) ? fromIdb.ledger.entries : [],
    };
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LS_BOT_LEARNING_LEDGER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GanyanBotLearningLedger;
        if (parsed && typeof parsed === 'object') {
          return {
            ...EMPTY_BOT_LEARNING_LEDGER,
            ...parsed,
            recommendedWeights: {
              ...EMPTY_BOT_LEARNING_LEDGER.recommendedWeights,
              ...(parsed.recommendedWeights || {}),
            },
            recommendedKnobs: {
              ...EMPTY_BOT_LEARNING_LEDGER.recommendedKnobs,
              ...(parsed.recommendedKnobs || {}),
            },
            entries: Array.isArray(parsed.entries) ? parsed.entries : [],
          };
        }
      }
    } catch {
      // Ignore
    }
  }
  return { ...EMPTY_BOT_LEARNING_LEDGER, entries: [] };
}

export async function freezeOrLoadRaceSnapshot(params: {
  race: Race;
  hippoKey: string;
  raceDate: string;
  modelVersion: string;
}): Promise<PredictionSnapshot> {
  const { race, hippoKey, raceDate, modelVersion } = params;
  const candidate = buildEngine2PredictionSnapshot({
    race,
    hippoKey,
    raceDate,
    modelVersion,
    ingestMode: race.snapshotMeta?.ingestMode || 'LIVE',
  });
  const savedRes = await saveImmutablePredictionSnapshot(candidate);
  let snap = savedRes.snapshot;
  if (race.hasOfficialResults && !snap.outcomeResolution && candidate.outcomeResolution) {
    const resolved = await appendSnapshotOutcome(snap.snapshotId, candidate.outcomeResolution);
    if (resolved) snap = resolved;
  }
  return snap;
}

const LS_WINNING_COUPONS_KEY = 'tjk_winning_coupons_v1';
const memWinningCoupons = new Map<string, WinningCouponRecord>();

function readWinningCouponsFallback(): WinningCouponRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LS_WINNING_COUPONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as WinningCouponRecord[]) : [];
  } catch {
    return [];
  }
}

function writeWinningCouponsFallback(items: WinningCouponRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_WINNING_COUPONS_KEY, JSON.stringify(items.slice(0, 120)));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadWinningCoupons(
  minDateStr = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS, '20261204')
): Promise<WinningCouponRecord[]> {
  const idbRows = await idbGetAll<WinningCouponRecord>(STORE_WINNING_COUPONS);
  const lsRows = readWinningCouponsFallback();
  const byId = new Map<string, WinningCouponRecord>();
  lsRows.forEach((r) => {
    if (r && r.couponId && r.dateStr >= minDateStr) byId.set(r.couponId, r);
  });
  idbRows.forEach((r) => {
    if (r && r.couponId && r.dateStr >= minDateStr) byId.set(r.couponId, r);
  });
  memWinningCoupons.forEach((r) => {
    if (r && r.couponId && r.dateStr >= minDateStr) byId.set(r.couponId, r);
  });
  return Array.from(byId.values()).sort((a, b) => {
    if (b.dateStr !== a.dateStr) return b.dateStr.localeCompare(a.dateStr);
    return b.createdAtMs - a.createdAtMs;
  });
}

function mergeCouponRecord(
  existing: WinningCouponRecord | undefined,
  incoming: WinningCouponRecord
): WinningCouponRecord {
  if (!existing) return incoming;
  return {
    ...existing,
    ...incoming,
    createdAtMs: Math.min(existing.createdAtMs || incoming.createdAtMs, incoming.createdAtMs || existing.createdAtMs),
    legs: Array.isArray(incoming.legs) && incoming.legs.length === 6 ? incoming.legs : existing.legs,
    payoutTl: incoming.payoutTl ?? existing.payoutTl,
    payoutLabel: incoming.payoutTl != null ? incoming.payoutLabel : existing.payoutLabel,
  };
}

export async function saveWinningCoupon(record: WinningCouponRecord): Promise<WinningCouponRecord> {
  const existing =
    memWinningCoupons.get(record.couponId) ||
    (await idbGetOne<WinningCouponRecord>(STORE_WINNING_COUPONS, record.couponId));
  const merged = mergeCouponRecord(existing ?? undefined, record);

  memWinningCoupons.set(merged.couponId, merged);
  const minDate = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS, '20261204');
  const all = await loadWinningCoupons(minDate);
  const next = [merged, ...all.filter((x) => x.couponId !== merged.couponId)].sort((a, b) => {
    if (b.dateStr !== a.dateStr) return b.dateStr.localeCompare(a.dateStr);
    return b.createdAtMs - a.createdAtMs;
  });
  writeWinningCouponsFallback(next);
  await idbPutMany(STORE_WINNING_COUPONS, [merged]);
  return merged;
}

export async function saveWinningCouponsBatch(
  records: WinningCouponRecord[]
): Promise<WinningCouponRecord[]> {
  if (records.length === 0) return [];
  const minDate = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS, '20261204');
  const existingRows = await loadWinningCoupons(minDate);
  const byId = new Map<string, WinningCouponRecord>();
  existingRows.forEach((r) => byId.set(r.couponId, r));

  const updatedItems: WinningCouponRecord[] = [];
  records.forEach((rec) => {
    if (!rec?.couponId || !rec.dateStr || rec.dateStr < minDate) return;
    const merged = mergeCouponRecord(byId.get(rec.couponId), rec);
    byId.set(merged.couponId, merged);
    memWinningCoupons.set(merged.couponId, merged);
    updatedItems.push(merged);
  });

  if (updatedItems.length === 0) return [];
  const next = Array.from(byId.values()).sort((a, b) => {
    if (b.dateStr !== a.dateStr) return b.dateStr.localeCompare(a.dateStr);
    return b.createdAtMs - a.createdAtMs;
  });
  writeWinningCouponsFallback(next);
  await idbPutMany(STORE_WINNING_COUPONS, updatedItems);
  return updatedItems;
}

const GANYANBOT_HISTORY_CACHE_KEY = 'ganyanbot_history_cache_v1';

export async function loadGanyanBotHistoryCache(
  minDateStr = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS)
): Promise<Record<string, GanyanBotCacheEntry>> {
  const doc = await idbGetOne<{
    key: string;
    entries?: Record<string, GanyanBotCacheEntry>;
  }>(STORE_MODEL_REGISTRY, GANYANBOT_HISTORY_CACHE_KEY);
  const out: Record<string, GanyanBotCacheEntry> = {};
  if (doc?.entries && typeof doc.entries === 'object') {
    Object.entries(doc.entries).forEach(([k, v]) => {
      if (!v || !v.result) return;
      const d = v.dateStr || k.match(/^(20\d{6})_/)?.[1] || '';
      if (d && d < minDateStr) return;
      out[k] = v;
    });
  }
  return out;
}

export async function saveGanyanBotHistoryCache(
  cache: Record<string, GanyanBotCacheEntry>,
  minDateStr = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS)
): Promise<void> {
  const pruned: Record<string, GanyanBotCacheEntry> = {};
  const ordered = Object.entries(cache)
    .filter(([k, v]) => {
      if (!v || !v.result) return false;
      const d = v.dateStr || k.match(/^(20\d{6})_/)?.[1] || '';
      return !d || d >= minDateStr;
    })
    .sort((a, b) => (b[1].generatedAt || 0) - (a[1].generatedAt || 0))
    .slice(0, 2500);
  ordered.forEach(([k, v]) => {
    pruned[k] = v;
  });
  await idbPutMany(STORE_MODEL_REGISTRY, [
    { key: GANYANBOT_HISTORY_CACHE_KEY, updatedAt: Date.now(), entries: pruned },
  ]);
}

export type { ArchivedRacePrediction, SimulatedRaceResult, WinningCouponRecord };
