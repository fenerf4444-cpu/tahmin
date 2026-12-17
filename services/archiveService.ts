import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlgorithmSettings,
  ArchivedOfficialFinish,
  ArchivedPredictionEntry,
  ArchivedRacePrediction,
  DEFAULT_ALGORITHM_SETTINGS,
  GanyanBotCacheEntry,
  Hippodrome,
  IngestMode,
  OfficialHorseResult,
  PredictionSnapshot,
  PredictionSnapshotRunner,
  Race,
  SimulatedRaceResult,
  WinningCouponRecord,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import {
  fastScoreHippodrome,
  fetchJsonFromTJK,
  fetchOfficialResultsForHippodrome,
  getDateString,
  parseAltiliPayoutsFromJson,
  parseHippodromeData,
  parseNumber,
  TJK_BASE as TJK_PROGRAM_BASE,
  TJK_SONUCLAR_BASE,
  toTitleCase,
} from './tjkService';

import {
  appendSnapshotOutcome,
  getRetentionCutoffDateStr,
  HISTORY_RETENTION_DAYS,
  idbGetAll,
  idbPutMany,
  loadLockedHippodrome,
  saveImmutablePredictionSnapshot,
  STORE_RACES,
  STORE_SIMS,
} from './localDb';
import { computeStableHash } from './providerContract';
import { evaluateAndSaveWinningCouponsForHippodrome } from './winningCouponService';

const LS_FALLBACK_RACES = 'tjk_archive_races_fallback_v1';
const LS_FALLBACK_SIMS = 'tjk_archive_sims_fallback_v1';

// --- SANITIZATION & BLUEPRINT CONSTRAINTS ---

function sanitizeId(raw: string, fallback = 'rec'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

function clipStr(raw: unknown, maxLen: number, fallback = '-'): string {
  const s = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return fallback.slice(0, maxLen);
  return s.slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && !isNaN(val) ? val : Number(val);
  if (isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function formatYmdToTurkish(ymd: string): string {
  if (!/^[0-9]{8}$/.test(ymd)) return '01.01.2026';
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;
}

export function sanitizeSettingsSnapshot(s: AlgorithmSettings): AlgorithmSettings {
  return {
    agfWeight: Math.round(clampNum(s?.agfWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.agfWeight)),
    formCloseWeight: Math.round(
      clampNum(s?.formCloseWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.formCloseWeight)
    ),
    layoffTargetWeight: Math.round(
      clampNum(s?.layoffTargetWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.layoffTargetWeight)
    ),
    speedGalopWeight: Math.round(
      clampNum(s?.speedGalopWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.speedGalopWeight)
    ),
    handicapCityWeight: Math.round(
      clampNum(s?.handicapCityWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.handicapCityWeight)
    ),
    synergyWeight: Math.round(
      clampNum(s?.synergyWeight, 0, 100, DEFAULT_ALGORITHM_SETTINGS.synergyWeight)
    ),
    simulationLuckPct: Math.round(
      clampNum(s?.simulationLuckPct, 0, 30, DEFAULT_ALGORITHM_SETTINGS.simulationLuckPct)
    ),
  };
}

export function makeRaceArchiveId(dateYmd: string, hippoKey: string, raceNumber: number): string {
  return sanitizeId(`${dateYmd}_${hippoKey}_R${raceNumber}`);
}

function readLocalStorageFallback<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalStorageFallback<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, 240)));
  } catch {
    // Ignore storage quota errors
  }
}

export function sortRaceArchives(records: ArchivedRacePrediction[]): ArchivedRacePrediction[] {
  return [...records].sort((a, b) => {
    if (b.raceDate !== a.raceDate) return b.raceDate.localeCompare(a.raceDate);
    if (a.hippodromeName !== b.hippodromeName) {
      return a.hippodromeName.localeCompare(b.hippodromeName, 'tr-TR');
    }
    return a.raceNumber - b.raceNumber;
  });
}

export async function loadAllLocalRaceArchives(): Promise<ArchivedRacePrediction[]> {
  const cutoff = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS);
  const rows = await idbGetAll<ArchivedRacePrediction>(STORE_RACES);
  if (rows.length === 0) {
    return sortRaceArchives(
      readLocalStorageFallback<ArchivedRacePrediction>(LS_FALLBACK_RACES).filter(
        (r) => r && r.raceDate >= cutoff
      )
    );
  }
  return sortRaceArchives(rows.filter((r) => r && r.raceDate >= cutoff));
}

/**
 * Merge incoming race archive with an existing local/cloud record,
 * preserving pre-race Top-4 predictions if official results arrived later.
 */
export function mergeRaceArchiveRecords(
  existing: ArchivedRacePrediction | undefined,
  incoming: ArchivedRacePrediction
): ArchivedRacePrediction {
  if (!existing) return incoming;

  // Never overwrite a race that already has official results with a skeleton lacking results
  if (existing.hasOfficialResults && !incoming.hasOfficialResults) {
    return existing;
  }

  // Always preserve previously captured Top-4 picks once official results arrive
  const shouldKeepExistingPreRace =
    existing.top4Predictions.length > 0 && incoming.hasOfficialResults;

  if (!shouldKeepExistingPreRace) {
    return {
      ...incoming,
      createdAtMs: existing.createdAtMs || incoming.createdAtMs,
    };
  }

  const officialByHorseId = new Map<string, ArchivedOfficialFinish>();
  const officialByStartNo = new Map<string, ArchivedOfficialFinish>();
  incoming.officialTop6.forEach((o) => {
    if (o.horseId) officialByHorseId.set(o.horseId, o);
    if (o.startNumber) officialByStartNo.set(o.startNumber, o);
  });

  const mergedTop4: ArchivedPredictionEntry[] = existing.top4Predictions.map((pred) => {
    const off =
      officialByHorseId.get(pred.horseId) || officialByStartNo.get(pred.startNumber) || null;
    return {
      ...pred,
      officialRank: off ? off.rank : pred.officialRank,
    };
  });

  const predByHorseId = new Map<string, ArchivedPredictionEntry>();
  const predByStartNo = new Map<string, ArchivedPredictionEntry>();
  mergedTop4.forEach((p) => {
    predByHorseId.set(p.horseId, p);
    predByStartNo.set(p.startNumber, p);
  });

  const mergedOfficialTop6: ArchivedOfficialFinish[] = incoming.officialTop6.map((off) => {
    const pred = predByHorseId.get(off.horseId) || predByStartNo.get(off.startNumber) || null;
    return {
      ...off,
      appPredRank: pred ? pred.rank : null,
      appScore: pred ? pred.score : null,
    };
  });

  const top1OfficialRank = mergedTop4[0]?.officialRank ?? null;
  const top1WinHit = top1OfficialRank === 1;
  const top1PlaceHit =
    top1OfficialRank !== null && top1OfficialRank >= 1 && top1OfficialRank <= 3;

  const top4Ids = new Set(mergedTop4.map((p) => p.horseId));
  const top4StartNos = new Set(mergedTop4.map((p) => p.startNumber));
  const top3InTop4Count = Math.min(
    3,
    mergedOfficialTop6
      .filter((o) => o.rank >= 1 && o.rank <= 3)
      .filter((o) => top4Ids.has(o.horseId) || top4StartNos.has(o.startNumber)).length
  );

  return {
    ...incoming,
    top4Predictions: mergedTop4,
    officialTop6: mergedOfficialTop6,
    top1WinHit,
    top1PlaceHit,
    top3InTop4Count,
    settingsSnapshot: existing.settingsSnapshot || incoming.settingsSnapshot,
    createdAtMs: existing.createdAtMs || incoming.createdAtMs,
    updatedAtMs: Date.now(),
  };
}

export async function saveLocalRaceArchives(
  incomingList: ArchivedRacePrediction[]
): Promise<ArchivedRacePrediction[]> {
  if (incomingList.length === 0) return loadAllLocalRaceArchives();

  const cutoff = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS);
  const existingList = await loadAllLocalRaceArchives();
  const byId = new Map<string, ArchivedRacePrediction>();
  existingList.forEach((r) => {
    if (r && r.raceDate >= cutoff) byId.set(r.archiveId, r);
  });

  const mergedBatch: ArchivedRacePrediction[] = [];
  incomingList.forEach((inc) => {
    if (!inc || !inc.raceDate || inc.raceDate < cutoff) return;
    const merged = mergeRaceArchiveRecords(byId.get(inc.archiveId), inc);
    byId.set(merged.archiveId, merged);
    mergedBatch.push(merged);
  });

  const allSorted = sortRaceArchives(Array.from(byId.values()));
  writeLocalStorageFallback(LS_FALLBACK_RACES, allSorted);
  if (mergedBatch.length > 0) {
    await idbPutMany(STORE_RACES, mergedBatch);
  }

  return allSorted;
}

export async function fetchServerPredictionHistory(): Promise<ArchivedRacePrediction[]> {
  try {
    const res = await fetch('/api/history/predictions', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as {
      records?: ArchivedRacePrediction[];
    } | null;
    if (!Array.isArray(json?.records) || json.records.length === 0) return [];
    return saveLocalRaceArchives(json.records);
  } catch {
    return [];
  }
}

export async function pushPredictionHistoryToServer(
  records: ArchivedRacePrediction[]
): Promise<void> {
  if (!Array.isArray(records) || records.length === 0) return;
  const cutoff = getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS);
  const valid = records.filter((r) => r && r.archiveId && r.raceDate >= cutoff);
  if (valid.length === 0) return;
  try {
    const chunkSize = 120;
    for (let i = 0; i < valid.length; i += chunkSize) {
      const chunk = valid.slice(i, i + chunkSize);
      await fetch('/api/history/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: chunk }),
      });
    }
  } catch {
    // Non-fatal; local IndexedDB & Firestore remain intact
  }
}

export async function loadAllLocalSimArchives(): Promise<SimulatedRaceResult[]> {
  const items = await idbGetAll<any>(STORE_SIMS);
  if (items.length === 0) {
    return readLocalStorageFallback<SimulatedRaceResult>(LS_FALLBACK_SIMS).sort(
      (a, b) => b.simulatedAt - a.simulatedAt
    );
  }
  return items
    .map((item: any) => {
      const { simId: _s, ownerId: _o, ...rest } = item || {};
      return rest as SimulatedRaceResult;
    })
    .sort((a, b) => b.simulatedAt - a.simulatedAt);
}

export async function saveLocalSimArchive(sim: SimulatedRaceResult): Promise<void> {
  const existing = await loadAllLocalSimArchives();
  const filtered = existing.filter((x) => x.raceKey !== sim.raceKey);
  const next = [sim, ...filtered].slice(0, 60);
  writeLocalStorageFallback(LS_FALLBACK_SIMS, next);

  await idbPutMany(STORE_SIMS, [
    {
      ...sim,
      simId: sanitizeId(sim.raceKey),
    },
  ]);
}

// --- RECORD BUILDER (PRE-RACE PREDICTIONS + OFFICIAL RESULTS) ---

export function buildArchivedRaceRecord(
  race: Race,
  hippo: Hippodrome,
  settings: AlgorithmSettings,
  isYesterdayOrPast: boolean,
  officialOverrideMap?: Map<string, OfficialHorseResult>,
  ownerId = 'local'
): ArchivedRacePrediction {
  const safeDate = /^[0-9]{8}$/.test(hippo.date || '') ? hippo.date : getDateString(0);
  const safeHippoKey = clipStr(hippo.key || hippo.code || hippo.city, 64, 'hippo');
  const safeRaceNum = Math.round(clampNum(race.number, 1, 20, 1));
  const archiveId = makeRaceArchiveId(safeDate, safeHippoKey, safeRaceNum);

  const activeRanked = [...race.horses]
    .filter((h) => !h.scratched)
    .sort((a, b) => b.predictionScore - a.predictionScore);

  const getOfficialForHorse = (
    horseId: string,
    startNumber: string,
    horseOff?: OfficialHorseResult
  ): OfficialHorseResult | undefined => {
    if (horseOff) return horseOff;
    const cleanId = horseId && horseId !== '0' ? String(horseId).trim() : '';
    const progKey = `${safeHippoKey}_${safeRaceNum}_${parseInt(startNumber, 10) || startNumber}`;
    return (
      (cleanId ? officialOverrideMap?.get(cleanId) : undefined) ||
      officialOverrideMap?.get(progKey) ||
      officialOverrideMap?.get(`no:${parseInt(startNumber, 10) || startNumber}`)
    );
  };

  const resolveUniqueHorseId = (horseId: string, startNumber: string, idxFallback: number): string => {
    const cleanId = horseId && horseId !== '0' ? String(horseId).trim() : '';
    if (cleanId) return cleanId;
    const noStr = String(parseInt(startNumber, 10) || startNumber || idxFallback + 1);
    return `${safeHippoKey}_R${safeRaceNum}_N${noStr}`;
  };

  const top4Predictions: ArchivedPredictionEntry[] = activeRanked.slice(0, 4).map((h, idx) => {
    const off = getOfficialForHorse(h.id, h.startNumber, h.officialResult);
    const uniqueId = resolveUniqueHorseId(h.id, h.startNumber, idx);
    return {
      rank: idx + 1,
      horseId: clipStr(uniqueId, 64, `h_${idx}`),
      startNumber: clipStr(h.startNumber, 8, String(idx + 1)),
      name: clipStr(h.name, 60, 'İsimsiz'),
      jockey: clipStr(h.jockey, 60, 'Belirsiz'),
      score: Math.round(h.predictionScore),
      agfPct: Number((off?.agfPct || h.agfPercentage || h.agf2Percentage || 0).toFixed(1)),
      agfRank: off?.agfRank || h.agfRank || 0,
      runningStyle: clipStr(h.scoreBreakdown?.runningStyle || 'UNKNOWN', 24, 'UNKNOWN'),
      officialRank: off && off.rank > 0 ? off.rank : null,
    };
  });

  const predByHorseId = new Map<string, ArchivedPredictionEntry>();
  const predByStartNo = new Map<string, ArchivedPredictionEntry>();
  top4Predictions.forEach((p) => {
    predByHorseId.set(p.horseId, p);
    predByStartNo.set(p.startNumber, p);
  });

  const rankedOfficialHorses = race.horses
    .map((h, idx) => ({
      horse: h,
      uniqueId: resolveUniqueHorseId(h.id, h.startNumber, idx),
      off: getOfficialForHorse(h.id, h.startNumber, h.officialResult),
    }))
    .filter((entry): entry is { horse: (typeof race.horses)[number]; uniqueId: string; off: OfficialHorseResult } =>
      Boolean(entry.off && entry.off.rank > 0)
    )
    .sort((a, b) => a.off.rank - b.off.rank);

  const officialTop6: ArchivedOfficialFinish[] = rankedOfficialHorses
    .slice(0, 6)
    .map(({ horse, uniqueId, off }) => {
      const pred = predByHorseId.get(uniqueId) || predByStartNo.get(clipStr(horse.startNumber, 8, '0'));
      const gny = off.ganyan || horse.ganyan || 0;
      return {
        rank: off.rank,
        horseId: clipStr(uniqueId, 64, '0'),
        startNumber: clipStr(horse.startNumber, 8, '0'),
        name: clipStr(horse.name, 60, 'İsimsiz'),
        jockey: clipStr(horse.jockey, 60, 'Belirsiz'),
        time: clipStr(off.time || '-', 24, '-'),
        margin: clipStr(off.margin || (off.rank === 1 ? 'Kazanan' : '-'), 40, '-'),
        ganyan: Number(gny.toFixed(2)),
        agfPct: Number((off.agfPct || horse.agfPercentage || 0).toFixed(1)),
        agfRank: off.agfRank || horse.agfRank || 0,
        lateBreak: clipStr(off.lateBreak || '', 32, ''),
        appPredRank: pred ? pred.rank : null,
        appScore: pred ? pred.score : null,
      };
    });

  const hasOfficialResults = officialTop6.length >= 2;
  const top1OfficialRank = top4Predictions[0]?.officialRank ?? null;
  const top1WinHit = hasOfficialResults && top1OfficialRank === 1;
  const top1PlaceHit =
    hasOfficialResults && top1OfficialRank !== null && top1OfficialRank >= 1 && top1OfficialRank <= 3;

  const top4Ids = new Set(top4Predictions.map((p) => p.horseId));
  const top3InTop4Count = hasOfficialResults
    ? Math.min(
        3,
        officialTop6
          .filter((o) => o.rank >= 1 && o.rank <= 3)
          .filter((o) => top4Ids.has(o.horseId)).length
      )
    : 0;

  const now = Date.now();
  return {
    archiveId,
    ownerId: sanitizeId(ownerId, 'local'),
    raceDate: safeDate,
    raceDateFormatted: formatYmdToTurkish(safeDate),
    hippodromeKey: safeHippoKey,
    hippodromeName: clipStr(hippo.name, 100, 'Hipodrom'),
    city: clipStr(hippo.city || hippo.name, 80, 'Şehir'),
    raceNumber: safeRaceNum,
    raceTime: clipStr(race.time || '00:00', 16, '00:00'),
    distanceMeters: Math.round(clampNum(race.distanceMeters, 400, 5000, 1400)),
    surface: clipStr(race.surfaceLabel || race.surface || 'Kum', 40, 'Kum'),
    isYesterdayOrPast: Boolean(isYesterdayOrPast),
    hasOfficialResults,
    top1WinHit,
    top1PlaceHit,
    top3InTop4Count,
    top4Predictions,
    officialTop6,
    settingsSnapshot: sanitizeSettingsSnapshot(settings),
    createdAtMs: now,
    updatedAtMs: now,
  };
}

// --- FIRESTORE SYNC LAYER (SIGNED-IN & EMAIL-VERIFIED USERS) ---

function isVerifiedFirebaseUser(uid?: string | null): uid is string {
  if (!uid) return false;
  const u = auth.currentUser;
  return Boolean(u && u.uid === uid && u.emailVerified === true);
}

function buildFirestoreRacePayload(rec: ArchivedRacePrediction, uid: string) {
  const safeDate = /^[0-9]{8}$/.test(rec.raceDate || '') ? rec.raceDate : getDateString(0);
  return {
    archiveId: sanitizeId(rec.archiveId),
    ownerId: uid,
    raceDate: safeDate,
    raceDateFormatted:
      rec.raceDateFormatted && rec.raceDateFormatted.trim().length >= 8
        ? clipStr(rec.raceDateFormatted, 16, formatYmdToTurkish(safeDate))
        : formatYmdToTurkish(safeDate),
    hippodromeKey: clipStr(rec.hippodromeKey, 64, 'hippo'),
    hippodromeName: clipStr(rec.hippodromeName, 100, 'Hipodrom'),
    city: clipStr(rec.city, 80, 'Şehir'),
    raceNumber: Math.round(clampNum(rec.raceNumber, 1, 20, 1)),
    raceTime: clipStr(rec.raceTime, 16, '00:00'),
    distanceMeters: Math.round(clampNum(rec.distanceMeters, 400, 5000, 1400)),
    surface: clipStr(rec.surface, 40, 'Kum'),
    isYesterdayOrPast: Boolean(rec.isYesterdayOrPast),
    hasOfficialResults: Boolean(rec.hasOfficialResults),
    top1WinHit: Boolean(rec.top1WinHit),
    top1PlaceHit: Boolean(rec.top1PlaceHit),
    top3InTop4Count: Math.round(clampNum(rec.top3InTop4Count, 0, 3, 0)),
    top4Predictions: rec.top4Predictions.slice(0, 4).map((p) => ({
      rank: p.rank,
      horseId: clipStr(p.horseId, 64, '0'),
      startNumber: clipStr(p.startNumber, 8, '0'),
      name: clipStr(p.name, 60, 'İsimsiz'),
      jockey: clipStr(p.jockey, 60, 'Belirsiz'),
      score: Math.round(p.score),
      agfPct: Number(p.agfPct || 0),
      agfRank: Number(p.agfRank || 0),
      runningStyle: clipStr(p.runningStyle, 24, 'Takipçi'),
      officialRank: p.officialRank ?? null,
    })),
    officialTop6: rec.officialTop6.slice(0, 6).map((o) => ({
      rank: o.rank,
      horseId: clipStr(o.horseId, 64, '0'),
      startNumber: clipStr(o.startNumber, 8, '0'),
      name: clipStr(o.name, 60, 'İsimsiz'),
      jockey: clipStr(o.jockey, 60, 'Belirsiz'),
      time: clipStr(o.time, 24, '-'),
      margin: clipStr(o.margin, 40, '-'),
      ganyan: Number(o.ganyan || 0),
      agfPct: Number(o.agfPct || 0),
      agfRank: Number(o.agfRank || 0),
      lateBreak: clipStr(o.lateBreak || '', 32, ''),
      appPredRank: o.appPredRank ?? null,
      appScore: o.appScore ?? null,
    })),
    settingsSnapshot: sanitizeSettingsSnapshot(rec.settingsSnapshot),
  };
}

let cloudSyncQueue: Promise<void> = Promise.resolve();

function enqueueCloudSync(task: () => Promise<void>): Promise<void> {
  const next = cloudSyncQueue.then(task);
  cloudSyncQueue = next.catch(() => {});
  return next;
}

export async function syncRaceArchivesToFirestore(
  uid: string,
  records: ArchivedRacePrediction[]
): Promise<void> {
  if (!isVerifiedFirebaseUser(uid) || records.length === 0) return;

  // Deduplicate incoming batch by sanitized archiveId so parallel chunk writes never race on the same doc
  const dedupedMap = new Map<string, ArchivedRacePrediction>();
  records.forEach((rec) => {
    if (!rec?.archiveId) return;
    const id = sanitizeId(rec.archiveId);
    dedupedMap.set(id, mergeRaceArchiveRecords(dedupedMap.get(id), rec));
  });
  const uniqueRecords = Array.from(dedupedMap.values());
  if (uniqueRecords.length === 0) return;

  return enqueueCloudSync(async () => {
    if (!isVerifiedFirebaseUser(uid)) return;

    const listPath = `users/${uid}/raceArchives`;
    const existingMap = new Map<string, boolean>();
    if (uniqueRecords.length > 20) {
      try {
        const snap = await getDocs(
          query(collection(db, 'users', uid, 'raceArchives'), where('ownerId', '==', uid), limit(500))
        );
        snap.forEach((d) => {
          const data = d.data() as Record<string, any>;
          existingMap.set(d.id, Boolean(data?.hasOfficialResults));
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, listPath);
      }
    }

    const chunkSize = 8;
    for (let i = 0; i < uniqueRecords.length; i += chunkSize) {
      const chunk = uniqueRecords.slice(i, i + chunkSize);
      await Promise.all(
        chunk.map(async (rec) => {
          const archiveId = sanitizeId(rec.archiveId);
          const path = `users/${uid}/raceArchives/${archiveId}`;
          const docRef = doc(db, 'users', uid, 'raceArchives', archiveId);
          const payload = buildFirestoreRacePayload(rec, uid);

          let docExists = existingMap.has(archiveId);
          let existingHasOfficial = existingMap.get(archiveId) ?? false;

          // Critical: If collection exceeds getDocs limit (or small batch skipped getDocs),
          // always verify existence via getDoc so we never call setDoc (create) on an existing doc.
          if (!docExists) {
            try {
              const existingSnap = await getDoc(docRef);
              if (existingSnap.exists()) {
                docExists = true;
                existingHasOfficial = Boolean(existingSnap.data()?.hasOfficialResults);
                existingMap.set(archiveId, existingHasOfficial);
              }
            } catch (error) {
              handleFirestoreError(error, OperationType.GET, path);
            }
          }

          if (!docExists) {
            try {
              await setDoc(docRef, {
                ...payload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              existingMap.set(archiveId, payload.hasOfficialResults);
            } catch (error) {
              handleFirestoreError(error, OperationType.CREATE, path);
            }
            return;
          }

          // Do not downgrade or redundantly rewrite already-finished past archives
          if (existingHasOfficial && (!payload.hasOfficialResults || payload.isYesterdayOrPast)) {
            return;
          }

          if (!existingHasOfficial) {
            try {
              await updateDoc(docRef, {
                top4Predictions: payload.top4Predictions,
                officialTop6: payload.officialTop6,
                hasOfficialResults: payload.hasOfficialResults,
                top1WinHit: payload.top1WinHit,
                top1PlaceHit: payload.top1PlaceHit,
                top3InTop4Count: payload.top3InTop4Count,
                settingsSnapshot: payload.settingsSnapshot,
                isYesterdayOrPast: payload.isYesterdayOrPast,
                updatedAt: serverTimestamp(),
              });
              existingMap.set(archiveId, payload.hasOfficialResults);
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, path);
            }
          } else {
            try {
              await updateDoc(docRef, {
                top4Predictions: payload.top4Predictions,
                officialTop6: payload.officialTop6,
                top1WinHit: payload.top1WinHit,
                top1PlaceHit: payload.top1PlaceHit,
                top3InTop4Count: payload.top3InTop4Count,
                settingsSnapshot: payload.settingsSnapshot,
                updatedAt: serverTimestamp(),
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, path);
            }
          }
        })
      );
    }
  });
}

export async function syncSimArchiveToFirestore(
  uid: string,
  sim: SimulatedRaceResult
): Promise<void> {
  if (!isVerifiedFirebaseUser(uid)) return;
  const simId = sanitizeId(sim.raceKey);
  const path = `users/${uid}/simArchives/${simId}`;
  const docRef = doc(db, 'users', uid, 'simArchives', simId);

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const cleanRows = sim.rows.slice(0, 24).map((r) => ({
    id: clipStr(r.id, 64, '0'),
    startNumber: clipStr(r.startNumber, 8, '0'),
    name: clipStr(r.name, 60, 'İsimsiz'),
    jockey: clipStr(r.jockey, 60, 'Belirsiz'),
    color: clipStr(r.color, 24, '#3b82f6'),
    rank: Number(r.rank || 1),
    marginLabel: clipStr(r.marginLabel, 32, '-'),
    runningStyle: clipStr(r.runningStyle, 24, 'Takipçi'),
    score: Math.round(Number(r.score || 0)),
    luckModifierPct: Number(r.luckModifierPct || 0),
    finishTimeMs: r.finishTimeMs ?? null,
    officialTimeStr: clipStr(r.officialTimeStr, 24, '-'),
  }));

  if (!existingSnap.exists()) {
    try {
      await setDoc(docRef, {
        simId,
        ownerId: uid,
        raceKey: clipStr(sim.raceKey, 128, simId),
        hippodromeName: clipStr(sim.hippodromeName, 100, 'Hipodrom'),
        city: clipStr(sim.city, 80, 'Şehir'),
        raceNumber: Math.round(clampNum(sim.raceNumber, 1, 20, 1)),
        raceTime: clipStr(sim.raceTime, 16, '00:00'),
        distanceMeters: Math.round(clampNum(sim.distanceMeters, 400, 5000, 1400)),
        surface: clipStr(sim.surface, 40, 'Kum'),
        luckPct: Math.round(clampNum(sim.luckPct, 0, 30, 20)),
        simulatedAt: Number(sim.simulatedAt || Date.now()),
        rows: cleanRows,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(docRef, {
        luckPct: Math.round(clampNum(sim.luckPct, 0, 30, 20)),
        simulatedAt: Number(sim.simulatedAt || Date.now()),
        rows: cleanRows,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function loadUserPreferencesFromFirestore(
  uid: string
): Promise<AlgorithmSettings | null> {
  if (!isVerifiedFirebaseUser(uid)) return null;
  const path = `users/${uid}/preferences/algorithm`;
  const docRef = doc(db, 'users', uid, 'preferences', 'algorithm');
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, any>;
    return sanitizeSettingsSnapshot({
      agfWeight: d.agfWeight,
      formCloseWeight: d.formCloseWeight,
      layoffTargetWeight: d.layoffTargetWeight,
      speedGalopWeight: d.speedGalopWeight,
      handicapCityWeight: d.handicapCityWeight,
      synergyWeight: d.synergyWeight,
      simulationLuckPct: d.simulationLuckPct,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserPreferencesToFirestore(
  uid: string,
  settings: AlgorithmSettings
): Promise<void> {
  if (!isVerifiedFirebaseUser(uid)) return;
  const path = `users/${uid}/preferences/algorithm`;
  const docRef = doc(db, 'users', uid, 'preferences', 'algorithm');
  const clean = sanitizeSettingsSnapshot(settings);

  let snap;
  try {
    snap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(docRef, {
        ownerId: uid,
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(docRef, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

function timestampToMs(ts: unknown, fallback = Date.now()): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (ts && typeof (ts as any).toMillis === 'function') return (ts as any).toMillis();
  return fallback;
}

export function subscribeUserArchives(
  uid: string,
  onRaces: (races: ArchivedRacePrediction[]) => void,
  onSims: (sims: SimulatedRaceResult[]) => void
): () => void {
  if (!isVerifiedFirebaseUser(uid)) {
    return () => {};
  }

  const racesPath = `users/${uid}/raceArchives`;
  const racesQ = query(
    collection(db, 'users', uid, 'raceArchives'),
    where('ownerId', '==', uid),
    limit(500)
  );

  const unsubRaces = onSnapshot(
    racesQ,
    (snapshot) => {
      const cloudRaces: ArchivedRacePrediction[] = snapshot.docs.map((d) => {
        const raw = d.data() as Record<string, any>;
        return {
          archiveId: String(raw.archiveId || d.id),
          ownerId: String(raw.ownerId || uid),
          raceDate: String(raw.raceDate || ''),
          raceDateFormatted: String(raw.raceDateFormatted || ''),
          hippodromeKey: String(raw.hippodromeKey || ''),
          hippodromeName: String(raw.hippodromeName || ''),
          city: String(raw.city || ''),
          raceNumber: Number(raw.raceNumber || 1),
          raceTime: String(raw.raceTime || '00:00'),
          distanceMeters: Number(raw.distanceMeters || 1400),
          surface: String(raw.surface || 'Kum'),
          isYesterdayOrPast: Boolean(raw.isYesterdayOrPast),
          hasOfficialResults: Boolean(raw.hasOfficialResults),
          top1WinHit: Boolean(raw.top1WinHit),
          top1PlaceHit: Boolean(raw.top1PlaceHit),
          top3InTop4Count: Number(raw.top3InTop4Count || 0),
          top4Predictions: Array.isArray(raw.top4Predictions) ? raw.top4Predictions : [],
          officialTop6: Array.isArray(raw.officialTop6) ? raw.officialTop6 : [],
          settingsSnapshot: sanitizeSettingsSnapshot(raw.settingsSnapshot || DEFAULT_ALGORITHM_SETTINGS),
          createdAtMs: timestampToMs(raw.createdAt),
          updatedAtMs: timestampToMs(raw.updatedAt),
        };
      });
      if (cloudRaces.length > 0) {
        saveLocalRaceArchives(cloudRaces).then(onRaces).catch(() => {});
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, racesPath);
    }
  );

  const simsPath = `users/${uid}/simArchives`;
  const simsQ = query(
    collection(db, 'users', uid, 'simArchives'),
    where('ownerId', '==', uid),
    limit(80)
  );

  const unsubSims = onSnapshot(
    simsQ,
    (snapshot) => {
      const cloudSims: SimulatedRaceResult[] = snapshot.docs
        .map((d) => {
          const raw = d.data() as Record<string, any>;
          return {
            raceKey: String(raw.raceKey || d.id),
            hippodromeName: String(raw.hippodromeName || ''),
            city: String(raw.city || ''),
            raceNumber: Number(raw.raceNumber || 1),
            raceTime: String(raw.raceTime || '00:00'),
            distanceMeters: Number(raw.distanceMeters || 1400),
            surface: String(raw.surface || 'Kum'),
            luckPct: Number(raw.luckPct || 20),
            simulatedAt: Number(raw.simulatedAt || Date.now()),
            rows: Array.isArray(raw.rows) ? raw.rows : [],
          };
        })
        .sort((a, b) => b.simulatedAt - a.simulatedAt);

      Promise.all(cloudSims.map((s) => saveLocalSimArchive(s)))
        .then(() => loadAllLocalSimArchives())
        .then(onSims)
        .catch(() => {});
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, simsPath);
    }
  );

  return () => {
    unsubRaces();
    unsubSims();
  };
}

// --- IMMUTABLE PRE-RACE SNAPSHOTS (APPEND-ONLY) ---

export function buildImmutablePredictionSnapshot(
  race: Race,
  hippo: Hippodrome,
  settings: AlgorithmSettings,
  ingestMode: IngestMode = 'LIVE'
): PredictionSnapshot {
  const safeDate = /^[0-9]{8}$/.test(hippo.date || '') ? hippo.date : getDateString(0);
  const safeHippoKey = clipStr(hippo.key || hippo.code || hippo.city, 64, 'hippo');
  const raceId = `${safeDate}_${safeHippoKey}_R${race.number}`;
  const snapshotId = `snap_${raceId}`;
  const modelVersion = race.snapshotMeta?.modelVersion || 'v4.0';

  const active = race.horses.filter((h) => !h.scratched);
  const frozenRunners: PredictionSnapshotRunner[] = active.map((h) => ({
    horseId: h.id,
    startNumber: h.startNumber,
    name: h.name,
    breed: h.breed || race.breed || 'Bilinmiyor',
    pWin: h.scoreBreakdown?.winProbPct ?? 0,
    pTop3: h.scoreBreakdown?.top3ProbPct ?? 0,
    pTop4: h.scoreBreakdown?.top4ProbPct ?? 0,
    pFundamental: h.scoreBreakdown?.fundamentalWinProbPct ?? 0,
    pMarket: h.scoreBreakdown?.impliedWinProbPct ?? 0,
    expectedRank: h.scoreBreakdown?.expectedRank ?? 0,
    rankCI: h.scoreBreakdown?.rankCI ?? [1, Math.max(1, active.length)],
    dataQuality: h.scoreBreakdown?.dataQualityGrade ?? 'E',
    v1LegacyScore: h.scoreBreakdown?.v1LegacyScore ?? h.predictionScore,
  }));

  const cutoffMatch = (race.time || '').match(/^(\d{1,2}):(\d{2})/);
  const cutoffUtc = cutoffMatch
    ? new Date(
        Date.UTC(
          Number(safeDate.slice(0, 4)),
          Number(safeDate.slice(4, 6)) - 1,
          Number(safeDate.slice(6, 8)),
          Number(cutoffMatch[1]) - 3,
          Number(cutoffMatch[2])
        )
      ).toISOString()
    : new Date().toISOString();

  return {
    snapshotId,
    raceId,
    raceDate: safeDate,
    hippoKey: safeHippoKey,
    raceNumber: race.number,
    cutoffUtc,
    createdAtUtc: race.snapshotMeta?.predictionTimeIso || new Date().toISOString(),
    ingestMode: race.snapshotMeta?.ingestMode || ingestMode,
    modelVersion,
    modelHash: computeStableHash({ settings, modelVersion }),
    rosterHash: computeStableHash(active.map((h) => `${h.id}:${h.startNumber}:${h.startGate}`)),
    featureHash: computeStableHash(
      active.map((h) => h.scoreBreakdown?.drivers?.up?.map((d) => d.contribution) || [])
    ),
    sourceHashes: [computeStableHash({ raceCode: race.code, date: safeDate })],
    seed: race.snapshotMeta?.seed || race.monteCarloMeta?.seed || 1337,
    frozenRunners,
  };
}

export async function freezePreRaceSnapshot(
  race: Race,
  hippo: Hippodrome,
  settings: AlgorithmSettings,
  ingestMode: IngestMode = 'LIVE'
): Promise<PredictionSnapshot> {
  const snap = buildImmutablePredictionSnapshot(race, hippo, settings, ingestMode);
  const { snapshot } = await saveImmutablePredictionSnapshot(snap);
  if (race.hasOfficialResults) {
    const ranksByHorseId: Record<string, number> = {};
    let winnerHorseId: string | null = null;
    race.horses.forEach((h) => {
      if (h.officialResult && h.officialResult.rank > 0) {
        ranksByHorseId[h.id] = h.officialResult.rank;
        if (h.officialResult.rank === 1) winnerHorseId = h.id;
      }
    });
    if (Object.keys(ranksByHorseId).length > 0) {
      const updated = await appendSnapshotOutcome(snapshot.snapshotId, {
        resolvedAtUtc: new Date().toISOString(),
        officialRanksByHorseId: ranksByHorseId,
        winnerHorseId,
      });
      if (updated) return updated;
    }
  }
  return snapshot;
}

/**
 * Persist all races in a live hippodrome bulletin (pre-race Top-4 predictions + official results if finished)
 * AND append-only freeze V4 immutable PredictionSnapshots.
 */
export async function archiveLiveHippodromeBulletin(
  hippo: Hippodrome,
  settings: AlgorithmSettings,
  uid?: string | null
): Promise<ArchivedRacePrediction[]> {
  const todayStr = getDateString(0);
  const isPast = Boolean(hippo.date && hippo.date < todayStr);
  const owner = isVerifiedFirebaseUser(uid) ? uid : 'local';
  const ingestMode: IngestMode = isPast ? 'RECONSTRUCTED' : 'LIVE';

  const validRaces = hippo.races.filter((r) => r.horses.length > 0);
  await Promise.all(
    validRaces.map((r) => freezePreRaceSnapshot(r, hippo, settings, ingestMode).catch(() => null))
  );

  const records = validRaces.map((race) =>
    buildArchivedRaceRecord(race, hippo, settings, isPast, undefined, owner)
  );

  const updatedAll = await saveLocalRaceArchives(records);

  // Persist to shared 365-day server store immediately
  const mergedBatch = records
    .map((r) => updatedAll.find((x) => x.archiveId === r.archiveId) || r);
  void pushPredictionHistoryToServer(mergedBatch).catch(() => {});

  if (isVerifiedFirebaseUser(uid)) {
    const mergedForCloud = records
      .map((r) => updatedAll.find((x) => x.archiveId === r.archiveId))
      .filter((x): x is ArchivedRacePrediction => Boolean(x));
    await syncRaceArchivesToFirestore(uid, mergedForCloud);
  }

  return updatedAll;
}

/**
 * Sweep recently finished racing days (yesterday + recent days up to 3 finished race days),
 * preserve any authentic locked pre-race predictions if present (otherwise deterministic zero-lookahead scoring),
 * attach official finishes & Altılı TL payouts, persist to 365-day archives (IDB + Server + Firestore),
 * and detect & persist ALL 6/6 winning coupon templates (GanyanRadar + GanyanBot AI) across all hippodromes.
 */
export async function fetchAndArchiveLatestFinishedDay(
  settings: AlgorithmSettings,
  excludeDateYmd?: string,
  uid?: string | null,
  onProgress?: (msg: string) => void,
  botCache?: Record<string, GanyanBotCacheEntry>,
  unitPrice = 1.25
): Promise<{
  archivedDate: string | null;
  scannedDates: string[];
  newRecordsCount: number;
  allArchives: ArchivedRacePrediction[];
  discoveredWinningCoupons: WinningCouponRecord[];
  evaluatedHippos: Hippodrome[];
}> {
  const owner = isVerifiedFirebaseUser(uid) ? uid : 'local';
  const offsetsToScan =
    excludeDateYmd && excludeDateYmd !== getDateString(0)
      ? [0, -1, -2, -3, -4, -5, -6, -7]
      : [-1, -2, -3, -4, -5, -6, -7];

  let primaryArchivedDate: string | null = null;
  const scannedDates: string[] = [];
  const allBatchRecords: ArchivedRacePrediction[] = [];
  const discoveredWinningCoupons: WinningCouponRecord[] = [];
  const evaluatedHippos: Hippodrome[] = [];
  let finishedDaysProcessed = 0;

  for (const offset of offsetsToScan) {
    if (finishedDaysProcessed >= 3) break;
    const ymd = getDateString(offset);
    if (excludeDateYmd && ymd === excludeDateYmd && offset === 0) continue;

    if (onProgress) {
      onProgress(`${formatYmdToTurkish(ymd)} bülten ve resmi sonuçları kontrol ediliyor...`);
    }

    const listJson = await fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/yarislar.json`).catch(() => null);
    const listArr = Array.isArray(listJson) ? listJson : listJson?.kosular || [];
    if (!Array.isArray(listArr) || listArr.length === 0) continue;

    const dayRecords: ArchivedRacePrediction[] = [];
    const dayHippos: Hippodrome[] = [];

    await Promise.all(
      listArr.filter(Boolean).map(async (h: any) => {
        const key = h.KEY || h.KOD;
        if (!key) return;
        const cityName = toTitleCase(h.AD || h.SEHIR || h.YER);
        const shortCity = toTitleCase(h.YER || h.SEHIR || cityName);
        const hippoCode = String(h.KOD || '');

        try {
          const [sonuclarFull, programAgf, lockedRec] = await Promise.all([
            fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/full/${key}.json`),
            fetchJsonFromTJK(`${TJK_PROGRAM_BASE}/${ymd}/agf/${key}.json`).catch(() => null),
            loadLockedHippodrome(ymd, key).catch(() => null),
          ]);
          if (!sonuclarFull) return;

          const officialByRaceNo = new Map<number, Map<string, OfficialHorseResult>>();
          const rawRaces = sonuclarFull.KOSULAR || sonuclarFull.kosular || [];
          if (!Array.isArray(rawRaces)) return;

          rawRaces.forEach((kr: any) => {
            const rNo = parseInt(String(kr?.NO || kr?.KOSU_NO || '0'), 10);
            const atlar = kr?.atlar || kr?.ATLAR || [];
            if (!rNo || !Array.isArray(atlar)) return;
            const oMap = new Map<string, OfficialHorseResult>();
            atlar.forEach((a: any) => {
              const rank = parseInt(String(a?.SONUC || '0'), 10);
              if (isNaN(rank) || rank <= 0) return;
              const rawKod = a?.KOD ? String(a.KOD).trim() : '';
              const progNo = parseInt(String(a?.NO || '0'), 10) || 0;
              const hId = rawKod && rawKod !== '0' ? rawKod : `${key}_${rNo}_${progNo}`;
              const offObj: OfficialHorseResult = {
                rank,
                time: a?.DERECE ? String(a.DERECE).trim() : '-',
                margin: a?.FARK ? String(a.FARK).replace(/\s+/g, ' ').trim() : '',
                ganyan: parseNumber(a?.GANYAN ?? a?.GNY ?? a?.GANYAN_ORANI ?? a?.ORAN) || undefined,
                agfPct: parseNumber(a?.AGF1 || a?.AGF2) || undefined,
                agfRank: parseInt(String(a?.AGFSIRA1 || a?.AGFSIRA2 || '0'), 10) || undefined,
                lateBreak: a?.GECCIKIS_BOY ? String(a.GECCIKIS_BOY).replace(/\s+/g, ' ').trim() : undefined,
              };
              if (rawKod && rawKod !== '0') oMap.set(`id:${rawKod}`, offObj);
              oMap.set(hId, offObj);
              if (progNo > 0) oMap.set(`no:${progNo}`, offObj);
            });
            if (oMap.size >= 2) {
              officialByRaceNo.set(rNo, oMap);
            }
          });

          if (officialByRaceNo.size === 0) return;

          const parsedNoScore = parseHippodromeData(
            cityName,
            shortCity,
            key,
            hippoCode,
            ymd,
            sonuclarFull,
            programAgf,
            Boolean(h.GECE),
            settings,
            'RECONSTRUCTED',
            { skipScoring: true }
          );

          // If this hippodrome already has locked authentic pre-race predictions for this date, reuse them!
          let scoredHippo: Hippodrome;
          if (lockedRec?.lockedRaces?.length) {
            const lockedByRaceNo = new Map<number, Race>(
              lockedRec.lockedRaces.map((r): [number, Race] => [r.number, r])
            );
            scoredHippo = {
              ...parsedNoScore,
              races: parsedNoScore.races.map((r) => {
                const locked = lockedByRaceNo.get(r.number);
                return locked && locked.horses.some((hr) => hr.predictionScore > 0) ? locked : r;
              }),
            };
            if (scoredHippo.races.some((r) => r.horses.every((hr) => hr.predictionScore === 0))) {
              scoredHippo = fastScoreHippodrome(scoredHippo, settings, 'RECONSTRUCTED');
            }
          } else {
            scoredHippo = fastScoreHippodrome(parsedNoScore, settings, 'RECONSTRUCTED');
          }

          const jsonPayouts = parseAltiliPayoutsFromJson(sonuclarFull, scoredHippo.races.length);

          // Attach official finishes directly onto each race/horse so couponEngine & bot learning read them cleanly
          let enrichedHippo: Hippodrome = {
            ...scoredHippo,
            ...(jsonPayouts ? { altiliPayouts: jsonPayouts } : {}),
            races: scoredHippo.races.map((race) => {
              const offMap = officialByRaceNo.get(race.number);
              if (!offMap || offMap.size < 2) return race;
              return {
                ...race,
                hasOfficialResults: true,
                horses: race.horses.map((hr) => {
                  const progNo = parseInt(hr.startNumber, 10) || 0;
                  const off =
                    offMap.get(`id:${hr.id}`) ||
                    offMap.get(hr.id) ||
                    (progNo > 0 ? offMap.get(`no:${progNo}`) : undefined) ||
                    hr.officialResult;
                  return off ? { ...hr, officialResult: off } : hr;
                }),
              };
            }),
          };

          // Fetch official TL Altili payout from TJK results HTML if missing on 6+ finished races
          const finishedCount = enrichedHippo.races.filter((r) => r.hasOfficialResults).length;
          const missingPayout =
            finishedCount >= 6 &&
            (!enrichedHippo.altiliPayouts?.first?.amountTl ||
              (enrichedHippo.races.length >= 7 && !enrichedHippo.altiliPayouts?.second?.amountTl));
          if (missingPayout && enrichedHippo.code) {
            const withPayout = await fetchOfficialResultsForHippodrome(enrichedHippo).catch(() => null);
            if (withPayout) {
              enrichedHippo = withPayout;
            }
          }

          dayHippos.push(enrichedHippo);
          enrichedHippo.races.forEach((race) => {
            const offMap = officialByRaceNo.get(race.number);
            if (!offMap || offMap.size < 2) return;
            dayRecords.push(
              buildArchivedRaceRecord(race, enrichedHippo, settings, true, offMap, owner)
            );
          });

          // Detect and persist all 6/6 winning templates (GanyanRadar + GanyanBot AI)
          if (finishedCount >= 6) {
            const savedWinners = await evaluateAndSaveWinningCouponsForHippodrome(
              enrichedHippo,
              unitPrice,
              owner,
              botCache
            );
            if (savedWinners.length > 0) {
              discoveredWinningCoupons.push(...savedWinners);
            }
          }
        } catch {
          // Skip unavailable hippodrome cleanly
        }
      })
    );

    if (dayRecords.length > 0) {
      if (!primaryArchivedDate) primaryArchivedDate = ymd;
      scannedDates.push(ymd);
      allBatchRecords.push(...dayRecords);
      evaluatedHippos.push(...dayHippos);
      finishedDaysProcessed += 1;
    }
  }

  if (allBatchRecords.length > 0) {
    const allArchives = await saveLocalRaceArchives(allBatchRecords);
    void pushPredictionHistoryToServer(
      allBatchRecords.map((r) => allArchives.find((x) => x.archiveId === r.archiveId) || r)
    ).catch(() => {});

    if (isVerifiedFirebaseUser(uid)) {
      const mergedForCloud = allBatchRecords
        .map((r) => allArchives.find((x) => x.archiveId === r.archiveId))
        .filter((x): x is ArchivedRacePrediction => Boolean(x));
      await syncRaceArchivesToFirestore(uid, mergedForCloud);
    }
    return {
      archivedDate: primaryArchivedDate,
      scannedDates,
      newRecordsCount: allBatchRecords.length,
      allArchives,
      discoveredWinningCoupons,
      evaluatedHippos,
    };
  }

  return {
    archivedDate: null,
    scannedDates: [],
    newRecordsCount: 0,
    allArchives: await loadAllLocalRaceArchives(),
    discoveredWinningCoupons: [],
    evaluatedHippos: [],
  };
}

export async function archiveSimulationResult(
  sim: SimulatedRaceResult,
  uid?: string | null
): Promise<SimulatedRaceResult[]> {
  await saveLocalSimArchive(sim);
  if (isVerifiedFirebaseUser(uid)) {
    await syncSimArchiveToFirestore(uid, sim);
  }
  return loadAllLocalSimArchives();
}

export async function pushAllLocalArchivesToFirestore(
  uid: string,
  settings: AlgorithmSettings
): Promise<void> {
  if (!isVerifiedFirebaseUser(uid)) return;
  const [localRaces, localSims] = await Promise.all([
    loadAllLocalRaceArchives(),
    loadAllLocalSimArchives(),
  ]);
  await syncRaceArchivesToFirestore(uid, localRaces.slice(0, 240));
  for (const sim of localSims.slice(0, 30)) {
    await syncSimArchiveToFirestore(uid, sim);
  }
  await saveUserPreferencesToFirestore(uid, settings);
}

/**
 * Helper to fetch full docs once if real-time subscription is initializing.
 */
export async function fetchCloudRaceArchivesOnce(
  uid: string
): Promise<ArchivedRacePrediction[]> {
  if (!isVerifiedFirebaseUser(uid)) return loadAllLocalRaceArchives();
  const path = `users/${uid}/raceArchives`;
  const q = query(
    collection(db, 'users', uid, 'raceArchives'),
    where('ownerId', '==', uid),
    limit(500)
  );
  try {
    const snap = await getDocs(q);
    const cloudRows: ArchivedRacePrediction[] = snap.docs.map((d) => {
      const raw = d.data() as Record<string, any>;
      return {
        archiveId: String(raw.archiveId || d.id),
        ownerId: String(raw.ownerId || uid),
        raceDate: String(raw.raceDate || ''),
        raceDateFormatted: String(raw.raceDateFormatted || ''),
        hippodromeKey: String(raw.hippodromeKey || ''),
        hippodromeName: String(raw.hippodromeName || ''),
        city: String(raw.city || ''),
        raceNumber: Number(raw.raceNumber || 1),
        raceTime: String(raw.raceTime || '00:00'),
        distanceMeters: Number(raw.distanceMeters || 1400),
        surface: String(raw.surface || 'Kum'),
        isYesterdayOrPast: Boolean(raw.isYesterdayOrPast),
        hasOfficialResults: Boolean(raw.hasOfficialResults),
        top1WinHit: Boolean(raw.top1WinHit),
        top1PlaceHit: Boolean(raw.top1PlaceHit),
        top3InTop4Count: Number(raw.top3InTop4Count || 0),
        top4Predictions: Array.isArray(raw.top4Predictions) ? raw.top4Predictions : [],
        officialTop6: Array.isArray(raw.officialTop6) ? raw.officialTop6 : [],
        settingsSnapshot: sanitizeSettingsSnapshot(raw.settingsSnapshot || DEFAULT_ALGORITHM_SETTINGS),
        createdAtMs: timestampToMs(raw.createdAt),
        updatedAtMs: timestampToMs(raw.updatedAt),
      };
    });
    if (cloudRows.length > 0) {
      return saveLocalRaceArchives(cloudRows);
    }
    return loadAllLocalRaceArchives();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
