import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { GanyanBotAltiliResult, GanyanBotCacheEntry, GanyanBotSingleRaceResult } from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { getRetentionCutoffDateStr, HISTORY_RETENTION_DAYS } from './localDb';
import { getWinningCouponsRetentionMinDate, WINNING_COUPONS_MIN_DATE } from './winningCouponService';

function sanitizeAnalysisId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return /^[a-zA-Z0-9_-]{4,128}$/.test(cleaned) ? cleaned : '';
}

function clipText(raw: unknown, maxLen: number, fallback = '-'): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return fallback.slice(0, maxLen);
  return s.slice(0, maxLen);
}

function extractDateFromKey(key: string): string {
  const m = key.match(/^(20\d{6})_/);
  return m ? m[1] : '';
}

function extractHippoKeyFromKey(key: string): string {
  const m = key.match(/^20\d{6}_([a-zA-Z0-9-]+)_(?:altili|race)_/);
  return m ? m[1] : '';
}

export function mergeGanyanBotCaches(
  primary: Record<string, GanyanBotCacheEntry>,
  secondary: Record<string, GanyanBotCacheEntry>
): Record<string, GanyanBotCacheEntry> {
  const merged: Record<string, GanyanBotCacheEntry> = { ...secondary };
  Object.entries(primary).forEach(([key, incoming]) => {
    if (!incoming || !incoming.result) return;
    const existing = merged[key];
    if (!existing) {
      merged[key] = incoming;
      return;
    }
    // Shared/locked canonical record wins; if both shared/locked, earlier generatedAt wins (first-analysis lock)
    const existingShared = existing.sourceScope === 'shared' || existing.locked;
    const incomingShared = incoming.sourceScope === 'shared' || incoming.locked;
    if (incomingShared && !existingShared) {
      merged[key] = incoming;
    } else if (incomingShared && existingShared) {
      if ((incoming.generatedAt || Number.MAX_SAFE_INTEGER) < (existing.generatedAt || Number.MAX_SAFE_INTEGER)) {
        merged[key] = incoming;
      }
    } else if (!existingShared && (incoming.generatedAt || 0) >= (existing.generatedAt || 0)) {
      merged[key] = incoming;
    }
  });
  return merged;
}

export async function fetchServerSharedGanyanBotAnalyses(
  dateStr?: string
): Promise<Record<string, GanyanBotCacheEntry>> {
  try {
    const qs =
      dateStr && /^20\d{6}$/.test(dateStr) ? `?dateStr=${encodeURIComponent(dateStr)}` : '';
    const res = await fetch(`/api/ganyanbot/shared${qs}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return {};
    const json = (await res.json().catch(() => null)) as {
      entries?: Record<string, GanyanBotCacheEntry>;
    } | null;
    if (!json?.entries || typeof json.entries !== 'object') return {};

    const out: Record<string, GanyanBotCacheEntry> = {};
    Object.entries(json.entries).forEach(([k, v]) => {
      if (v && typeof v === 'object' && v.result) {
        out[k] = {
          ...v,
          cacheKey: k,
          locked: true,
          sourceScope: 'shared',
        };
      }
    });
    return out;
  } catch {
    return {};
  }
}

export async function publishGanyanBotAnalysisToShared(
  cacheKey: string,
  entry: GanyanBotCacheEntry,
  meta?: { dateStr?: string; hippoKey?: string; hippodromeName?: string }
): Promise<GanyanBotCacheEntry> {
  const safeId = sanitizeAnalysisId(cacheKey);
  if (!safeId) return entry;

  const resolvedDate =
    (meta?.dateStr && /^20\d{6}$/.test(meta.dateStr) ? meta.dateStr : '') ||
    (entry.dateStr && /^20\d{6}$/.test(entry.dateStr) ? entry.dateStr : '') ||
    extractDateFromKey(safeId);
  const resolvedHippoKey = meta?.hippoKey || entry.hippoKey || extractHippoKeyFromKey(safeId) || 'tjk';
  const resolvedHippoName = meta?.hippodromeName || entry.hippodromeName || resolvedHippoKey;

  const enrichedEntry: GanyanBotCacheEntry = {
    ...entry,
    cacheKey: safeId,
    dateStr: resolvedDate || entry.dateStr,
    hippoKey: resolvedHippoKey,
    hippodromeName: resolvedHippoName,
    locked: true,
    sourceScope: 'shared',
  };

  // 1) Server shared store (available to all visitors immediately, even before Firebase login)
  let serverCanonical: GanyanBotCacheEntry = enrichedEntry;
  try {
    const res = await fetch('/api/ganyanbot/shared', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cacheKey: safeId,
        entry: enrichedEntry,
      }),
    });
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as {
        entry?: GanyanBotCacheEntry;
      } | null;
      if (json?.entry?.result) {
        serverCanonical = {
          ...json.entry,
          cacheKey: safeId,
          locked: true,
          sourceScope: 'shared',
        };
      }
    }
  } catch {
    // Non-fatal; continue to Firestore sync if authenticated
  }

  // 2) Firestore public non-PII collection (if verified user is signed in & date >= minDate)
  const user = auth.currentUser;
  if (user && user.emailVerified && resolvedDate >= WINNING_COUPONS_MIN_DATE) {
    const ref = doc(db, 'ganyanBotAnalyses', safeId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        const payloadJson = JSON.stringify(serverCanonical.result);
        if (payloadJson.length <= 24000) {
          const summaryText =
            serverCanonical.mode === 'altili'
              ? clipText(serverCanonical.result.summary, 320)
              : clipText(serverCanonical.result.raceHeadline, 320);
          await setDoc(ref, {
            analysisId: safeId,
            ownerId: sanitizeAnalysisId(user.uid) || user.uid.slice(0, 128),
            dateStr: resolvedDate,
            hippoKey: clipText(resolvedHippoKey, 64),
            hippodromeName: clipText(resolvedHippoName, 100),
            mode: serverCanonical.mode,
            windowLabel:
              serverCanonical.mode === 'altili'
                ? clipText(serverCanonical.windowLabel, 80)
                : `${serverCanonical.raceNumber}. Koşu`,
            raceNumber: serverCanonical.mode === 'race' ? serverCanonical.raceNumber : 0,
            usedModel: clipText(serverCanonical.usedModel || 'gemini', 64),
            summaryText,
            payloadJson,
            generatedAtMs: Math.max(1, Math.round(serverCanonical.generatedAt || Date.now())),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `ganyanBotAnalyses/${safeId}`);
    }
  }

  return serverCanonical;
}

interface FirestoreSharedBotDoc {
  analysisId: string;
  dateStr: string;
  hippoKey: string;
  hippodromeName: string;
  mode: 'altili' | 'race';
  windowLabel: string;
  raceNumber: number;
  usedModel?: string;
  payloadJson: string;
  generatedAtMs: number;
}

function parseFirestoreSharedBotDoc(d: FirestoreSharedBotDoc): GanyanBotCacheEntry | null {
  try {
    if (!d || !d.analysisId || !d.payloadJson) return null;
    const parsedResult = JSON.parse(d.payloadJson);
    if (!parsedResult || typeof parsedResult !== 'object') return null;

    if (d.mode === 'altili') {
      return {
        mode: 'altili',
        cacheKey: d.analysisId,
        dateStr: d.dateStr,
        hippoKey: d.hippoKey,
        hippodromeName: d.hippodromeName,
        generatedAt: d.generatedAtMs || Date.now(),
        windowLabel: d.windowLabel || 'Altılı Ganyan',
        usedModel: d.usedModel,
        locked: true,
        sourceScope: 'shared',
        result: parsedResult as GanyanBotAltiliResult,
      };
    }

    return {
      mode: 'race',
      cacheKey: d.analysisId,
      dateStr: d.dateStr,
      hippoKey: d.hippoKey,
      hippodromeName: d.hippodromeName,
      generatedAt: d.generatedAtMs || Date.now(),
      raceNumber: d.raceNumber || 1,
      usedModel: d.usedModel,
      locked: true,
      sourceScope: 'shared',
      result: parsedResult as GanyanBotSingleRaceResult,
    };
  } catch {
    return null;
  }
}

export function subscribeSharedGanyanBotAnalyses(
  dateStr: string | undefined,
  onUpdate: (entries: Record<string, GanyanBotCacheEntry>) => void
): () => void {
  let serverEntries: Record<string, GanyanBotCacheEntry> = {};
  let cloudEntries: Record<string, GanyanBotCacheEntry> = {};
  let unsubscribed = false;

  const emit = () => {
    if (unsubscribed) return;
    onUpdate(mergeGanyanBotCaches(cloudEntries, serverEntries));
  };

  void fetchServerSharedGanyanBotAnalyses(dateStr).then((rows) => {
    serverEntries = rows;
    emit();
  });

  const minDate = getWinningCouponsRetentionMinDate() || getRetentionCutoffDateStr(HISTORY_RETENTION_DAYS, WINNING_COUPONS_MIN_DATE);

  try {
    const q = query(
      collection(db, 'ganyanBotAnalyses'),
      where('dateStr', '>=', minDate),
      orderBy('dateStr', 'desc'),
      limit(300)
    );
    const stopSnapshot = onSnapshot(
      q,
      (snap) => {
        const next: Record<string, GanyanBotCacheEntry> = {};
        snap.forEach((docSnap) => {
          const data = docSnap.data() as FirestoreSharedBotDoc;
          const entry = parseFirestoreSharedBotDoc(data);
          if (entry && data.analysisId) {
            next[data.analysisId] = entry;
          }
        });
        cloudEntries = next;
        emit();
      },
      (error) => {
        console.warn('Paylaşımlı GanyanBot akışı uyarı:', error?.message || error);
      }
    );

    return () => {
      unsubscribed = true;
      stopSnapshot();
    };
  } catch {
    return () => {
      unsubscribed = true;
    };
  }
}
