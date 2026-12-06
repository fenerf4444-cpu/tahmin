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
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  GanyanBotAltiliLeg,
  GanyanBotCacheEntry,
  Hippodrome,
  WinningCouponLegRecord,
  WinningCouponRecord,
} from '../types';
import { buildHippodromeDashboard } from './couponEngine';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { loadWinningCoupons, saveWinningCoupon } from './localDb';

export const WINNING_COUPONS_MIN_DATE = '20261204';

function sanitizeId(raw: string, fallback = 'cpn'): string {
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

function formatYmdTurkish(ymd: string): string {
  if (!/^[0-9]{8}$/.test(ymd)) return '04.12.2026';
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;
}

export function formatTlCurrency(amount: number): string {
  return `${amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ₺`;
}

/**
 * Pure detector: extracts all 6/6 winning Altili coupon templates for a hippodrome on or after WINNING_COUPONS_MIN_DATE.
 */
export function detectWinningCouponsForHippodrome(
  hippo: Hippodrome,
  unitPrice: number,
  ownerId = 'local',
  minDateStr = WINNING_COUPONS_MIN_DATE
): WinningCouponRecord[] {
  if (!hippo || !hippo.date || hippo.date < minDateStr) return [];
  const races = hippo.races || [];
  if (races.length < 6) return [];

  const windows: Array<'first' | 'second'> = races.length >= 7 ? ['first', 'second'] : ['first'];
  const safeUnitPrice = Number.isFinite(unitPrice) && unitPrice > 0 ? Math.min(1000, unitPrice) : 1.25;
  const results: WinningCouponRecord[] = [];

  for (const win of windows) {
    const dashboard = buildHippodromeDashboard(hippo, win);
    const officialPayout = hippo.altiliPayouts?.[win];
    const payoutTl =
      officialPayout && Number.isFinite(officialPayout.amountTl) && officialPayout.amountTl > 0
        ? Math.round(officialPayout.amountTl * 100) / 100
        : null;
    const payoutLabel =
      payoutTl != null ? formatTlCurrency(payoutTl) : 'Resmi İkramiye Bekleniyor';

    for (const tpl of dashboard.templates) {
      if (tpl.legs.length !== 6) continue;
      if (
        tpl.id !== 'ekonomik' &&
        tpl.id !== 'genis' &&
        tpl.id !== 'riskli'
      ) {
        continue;
      }

      const legRecords: WinningCouponLegRecord[] = [];
      let allSixHit = true;

      for (let i = 0; i < tpl.legs.length; i++) {
        const leg = tpl.legs[i];
        const race = races.find((r) => r.number === leg.raceNumber);
        if (!race) {
          allSixHit = false;
          break;
        }
        const winner = race.horses.find((h) => h.officialResult?.rank === 1);
        if (!winner) {
          allSixHit = false;
          break;
        }
        const isHit = leg.horses.some(
          (lh) =>
            lh.horse.id === winner.id ||
            (lh.horse.startNumber && lh.horse.startNumber === winner.startNumber)
        );
        if (!isHit) {
          allSixHit = false;
          break;
        }

        const secondHorse = race.horses.find((h) => h.officialResult?.rank === 2);
        legRecords.push({
          legIndex: i + 1,
          raceNumber: race.number,
          raceTime: clipStr(race.time, 16),
          distance: clipStr(race.distance, 24),
          surfaceLabel: clipStr(race.surfaceLabel || race.surface, 32),
          isBanko: Boolean(leg.isBanko),
          winnerStartNumber: clipStr(winner.startNumber, 8),
          winnerName: clipStr(winner.name, 60),
          winnerGanyan:
            winner.officialResult?.ganyan ??
            (Number.isFinite(winner.ganyan) ? winner.ganyan : 0),
          picks: leg.horses.slice(0, 12).map((lh) => {
            const isWinPick =
              lh.horse.id === winner.id ||
              Boolean(lh.horse.startNumber && lh.horse.startNumber === winner.startNumber);
            const isSecPick =
              !isWinPick &&
              Boolean(
                lh.horse.officialResult?.rank === 2 ||
                  (secondHorse &&
                    (lh.horse.id === secondHorse.id ||
                      (lh.horse.startNumber && lh.horse.startNumber === secondHorse.startNumber)))
              );
            return {
              startNumber: clipStr(lh.horse.startNumber, 8),
              name: clipStr(lh.horse.name, 60),
              role: clipStr(lh.role, 24),
              isWinner: isWinPick,
              ...(isSecPick ? { isSecond: true } : {}),
            };
          }),
        });
      }

      if (!allSixHit || legRecords.length !== 6) continue;

      const couponId = sanitizeId(`${hippo.date}_${hippo.key}_${win}_${tpl.id}`);
      const safeComb = Math.max(1, Math.min(50000, Math.round(tpl.combinationCount || 1)));
      const totalCostTl = Math.round(safeComb * safeUnitPrice * 100) / 100;

      results.push({
        couponId,
        ownerId: sanitizeId(ownerId, 'local'),
        dateStr: hippo.date,
        dateFormatted: formatYmdTurkish(hippo.date),
        hippodromeKey: clipStr(hippo.key, 64),
        hippodromeName: clipStr(hippo.name, 100),
        city: clipStr(hippo.city, 80),
        window: win,
        windowLabel: clipStr(dashboard.altiliWindowLabel, 80),
        templateId: tpl.id,
        sourceLabel: 'GanyanRadar',
        templateTitle: clipStr(tpl.title, 60),
        styleTag: clipStr(tpl.styleTag, 40),
        combinationCount: safeComb,
        unitPrice: safeUnitPrice,
        totalCostTl,
        payoutTl,
        payoutLabel: clipStr(payoutLabel, 80),
        legs: legRecords,
        createdAtMs: Date.now(),
      });
    }
  }

  return results;
}

function normalizeNumToken(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits ? String(Number(digits)) : String(raw || '').trim();
}

/**
 * Pure detector: extracts any 6/6 winning GanyanBot AI Altili coupons (Ekonomik & Geniş/Sürpriz)
 * for a hippodrome on or after WINNING_COUPONS_MIN_DATE.
 */
export function detectWinningCouponsFromGanyanBot(
  hippo: Hippodrome,
  botCache: Record<string, GanyanBotCacheEntry> | undefined,
  unitPrice: number,
  ownerId = 'local',
  minDateStr = WINNING_COUPONS_MIN_DATE
): WinningCouponRecord[] {
  if (!hippo || !hippo.date || hippo.date < minDateStr || !botCache) return [];
  const races = hippo.races || [];
  if (races.length < 6) return [];

  const hasDualAltili = races.length >= 7;
  const safeUnitPrice = Number.isFinite(unitPrice) && unitPrice > 0 ? Math.min(1000, unitPrice) : 1.25;
  const results: WinningCouponRecord[] = [];

  const candidateKeys: Array<{
    cacheKey: string;
    window: 'first' | 'second';
  }> = hasDualAltili
    ? [
        { cacheKey: `${hippo.date}_${hippo.key}_altili_first`, window: 'first' },
        { cacheKey: `${hippo.date}_${hippo.key}_altili_second`, window: 'second' },
      ]
    : [
        { cacheKey: `${hippo.date}_${hippo.key}_altili_single`, window: 'first' },
        { cacheKey: `${hippo.date}_${hippo.key}_altili_first`, window: 'first' },
      ];

  const seenCouponIds = new Set<string>();

  for (const { cacheKey, window } of candidateKeys) {
    const entry = botCache[cacheKey];
    if (!entry || entry.mode !== 'altili' || !entry.result) continue;

    const officialPayout = hippo.altiliPayouts?.[window];
    const payoutTl =
      officialPayout && Number.isFinite(officialPayout.amountTl) && officialPayout.amountTl > 0
        ? Math.round(officialPayout.amountTl * 100) / 100
        : null;
    const payoutLabel =
      payoutTl != null ? formatTlCurrency(payoutTl) : 'Resmi İkramiye Bekleniyor';

    const templates: Array<{
      templateId: 'bot_ekonomik' | 'bot_genis';
      templateTitle: string;
      styleTag: string;
      legs: GanyanBotAltiliLeg[];
    }> = [
      {
        templateId: 'bot_ekonomik',
        templateTitle: 'GanyanBot Ekonomik Altılı',
        styleTag: 'GanyanBot AI · Ekonomik',
        legs: entry.result.ekonomikLegs || [],
      },
      {
        templateId: 'bot_genis',
        templateTitle: 'GanyanBot Geniş / Sürpriz Altılı',
        styleTag: 'GanyanBot AI · Geniş',
        legs: entry.result.genisLegs || [],
      },
    ];

    for (const tpl of templates) {
      if (tpl.legs.length !== 6) continue;

      const legRecords: WinningCouponLegRecord[] = [];
      let allSixHit = true;

      for (let i = 0; i < tpl.legs.length; i++) {
        const leg = tpl.legs[i];
        const race = races.find((r) => r.number === leg.raceNumber);
        if (!race) {
          allSixHit = false;
          break;
        }
        const winner = race.horses.find((h) => h.officialResult?.rank === 1);
        if (!winner) {
          allSixHit = false;
          break;
        }
        const winToken = normalizeNumToken(winner.startNumber);
        const startNums = Array.isArray(leg.startNumbers) ? leg.startNumbers : [];
        const isHit = startNums.some((num) => normalizeNumToken(num) === winToken);
        if (!isHit) {
          allSixHit = false;
          break;
        }

        const secondHorse = race.horses.find((h) => h.officialResult?.rank === 2);
        const secondToken = secondHorse ? normalizeNumToken(secondHorse.startNumber) : '';
        const isBankoLeg = Boolean(leg.isBanko || startNums.length === 1);
        legRecords.push({
          legIndex: i + 1,
          raceNumber: race.number,
          raceTime: clipStr(race.time, 16),
          distance: clipStr(race.distance, 24),
          surfaceLabel: clipStr(race.surfaceLabel || race.surface, 32),
          isBanko: isBankoLeg,
          winnerStartNumber: clipStr(winner.startNumber, 8),
          winnerName: clipStr(winner.name, 60),
          winnerGanyan:
            winner.officialResult?.ganyan ??
            (Number.isFinite(winner.ganyan) ? winner.ganyan : 0),
          picks: startNums.slice(0, 12).map((num) => {
            const norm = normalizeNumToken(num);
            const matchedHorse = race.horses.find(
              (h) => !h.scratched && normalizeNumToken(h.startNumber) === norm
            );
            const isWinnerPick = norm === winToken;
            const isSecondPick =
              !isWinnerPick &&
              Boolean(
                matchedHorse?.officialResult?.rank === 2 || (secondToken && norm === secondToken)
              );
            return {
              startNumber: clipStr(matchedHorse?.startNumber || num, 8),
              name: clipStr(matchedHorse?.name || `${num} No`, 60),
              role: isBankoLeg ? 'Tek' : 'AI Aday',
              isWinner: isWinnerPick,
              ...(isSecondPick ? { isSecond: true } : {}),
            };
          }),
        });
      }

      if (!allSixHit || legRecords.length !== 6) continue;

      const couponId = sanitizeId(`${hippo.date}_${hippo.key}_${window}_${tpl.templateId}`);
      if (seenCouponIds.has(couponId)) continue;
      seenCouponIds.add(couponId);

      const rawComb = tpl.legs.reduce((acc, l) => acc * Math.max(1, l.startNumbers?.length || 1), 1);
      const safeComb = Math.max(1, Math.min(50000, Math.round(rawComb)));
      const totalCostTl = Math.round(safeComb * safeUnitPrice * 100) / 100;

      results.push({
        couponId,
        ownerId: sanitizeId(ownerId, 'local'),
        dateStr: hippo.date,
        dateFormatted: formatYmdTurkish(hippo.date),
        hippodromeKey: clipStr(hippo.key, 64),
        hippodromeName: clipStr(hippo.name, 100),
        city: clipStr(hippo.city, 80),
        window,
        windowLabel: clipStr(entry.windowLabel || `${window === 'first' ? '1.' : '2.'} Altılı Ganyan`, 80),
        templateId: tpl.templateId,
        sourceLabel: 'GanyanBot AI',
        templateTitle: clipStr(tpl.templateTitle, 60),
        styleTag: clipStr(tpl.styleTag, 40),
        combinationCount: safeComb,
        unitPrice: safeUnitPrice,
        totalCostTl,
        payoutTl,
        payoutLabel: clipStr(payoutLabel, 80),
        legs: legRecords,
        createdAtMs: entry.generatedAt || Date.now(),
      });
    }
  }

  return results;
}

export async function syncWinningCouponToFirestore(record: WinningCouponRecord): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const couponId = sanitizeId(record.couponId);
  const ref = doc(db, 'winningCoupons', couponId);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        couponId,
        ownerId: sanitizeId(user.uid),
        dateStr: record.dateStr,
        dateFormatted: clipStr(record.dateFormatted, 16),
        hippodromeKey: clipStr(record.hippodromeKey, 64),
        hippodromeName: clipStr(record.hippodromeName, 100),
        city: clipStr(record.city, 80),
        window: record.window,
        windowLabel: clipStr(record.windowLabel, 80),
        templateId: record.templateId,
        sourceLabel:
          record.sourceLabel ||
          (record.templateId.startsWith('bot_') ? 'GanyanBot AI' : 'GanyanRadar'),
        templateTitle: clipStr(record.templateTitle, 60),
        styleTag: clipStr(record.styleTag, 40),
        combinationCount: record.combinationCount,
        unitPrice: record.unitPrice,
        totalCostTl: record.totalCostTl,
        payoutTl: record.payoutTl,
        payoutLabel: clipStr(record.payoutLabel, 80),
        legs: record.legs,
        createdAtMs: record.createdAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (
        existing?.ownerId === user.uid &&
        record.payoutTl != null &&
        existing?.payoutTl !== record.payoutTl
      ) {
        await updateDoc(ref, {
          payoutTl: record.payoutTl,
          payoutLabel: clipStr(record.payoutLabel, 80),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `winningCoupons/${couponId}`);
  }
}

export async function evaluateAndSaveWinningCouponsForHippodrome(
  hippo: Hippodrome,
  unitPrice: number,
  ownerUid?: string | null,
  botCache?: Record<string, GanyanBotCacheEntry>
): Promise<WinningCouponRecord[]> {
  const effectiveOwner = ownerUid || auth.currentUser?.uid || 'local';
  const radarDetected = detectWinningCouponsForHippodrome(
    hippo,
    unitPrice,
    effectiveOwner,
    WINNING_COUPONS_MIN_DATE
  );
  const botDetected = detectWinningCouponsFromGanyanBot(
    hippo,
    botCache,
    unitPrice,
    effectiveOwner,
    WINNING_COUPONS_MIN_DATE
  );
  const detected = [...radarDetected, ...botDetected];
  if (detected.length === 0) return [];

  const saved: WinningCouponRecord[] = [];
  for (const rec of detected) {
    const localSaved = await saveWinningCoupon(rec);
    saved.push(localSaved);
    try {
      await syncWinningCouponToFirestore(localSaved);
    } catch (err) {
      console.warn('Tutan kupon bulut senkronizasyonu atlandı:', err);
    }
  }
  return saved;
}

export async function pushLocalWinningCouponsToFirestore(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const localCoupons = await loadWinningCoupons(WINNING_COUPONS_MIN_DATE);
  for (const coupon of localCoupons) {
    try {
      await syncWinningCouponToFirestore(coupon);
    } catch (err) {
      console.warn('Yerel tutan kupon buluta aktarılamadı:', err);
    }
  }
}

export function mergeWinningCouponLists(
  primary: WinningCouponRecord[],
  secondary: WinningCouponRecord[]
): WinningCouponRecord[] {
  const map = new Map<string, WinningCouponRecord>();
  [...secondary, ...primary].forEach((c) => {
    if (!c || !c.couponId || c.dateStr < WINNING_COUPONS_MIN_DATE) return;
    const prev = map.get(c.couponId);
    if (!prev) {
      map.set(c.couponId, c);
    } else {
      map.set(c.couponId, {
        ...prev,
        ...c,
        payoutTl: c.payoutTl ?? prev.payoutTl,
        payoutLabel: c.payoutTl != null ? c.payoutLabel : prev.payoutLabel,
      });
    }
  });
  return Array.from(map.values()).sort((a, b) => {
    if (b.dateStr !== a.dateStr) return b.dateStr.localeCompare(a.dateStr);
    return b.createdAtMs - a.createdAtMs;
  });
}

export function subscribePublicWinningCoupons(
  onUpdate: (coupons: WinningCouponRecord[]) => void
): () => void {
  let localCache: WinningCouponRecord[] = [];
  let cloudCache: WinningCouponRecord[] = [];
  let unsubscribed = false;

  const emit = () => {
    if (unsubscribed) return;
    onUpdate(mergeWinningCouponLists(cloudCache, localCache));
  };

  void loadWinningCoupons(WINNING_COUPONS_MIN_DATE).then((rows) => {
    localCache = rows;
    emit();
  });

  try {
    const q = query(
      collection(db, 'winningCoupons'),
      where('dateStr', '>=', WINNING_COUPONS_MIN_DATE),
      orderBy('dateStr', 'desc'),
      limit(40)
    );
    const stopSnapshot = onSnapshot(
      q,
      (snap) => {
        const docs: WinningCouponRecord[] = [];
        snap.forEach((d) => {
          const data = d.data() as WinningCouponRecord;
          if (data && data.couponId && Array.isArray(data.legs) && data.legs.length === 6) {
            docs.push(data);
          }
        });
        cloudCache = docs;
        emit();
      },
      (error) => {
        console.warn('Tutan kuponlar akışı uyarı:', error?.message || error);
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
