import {
  AltiliLegHorse,
  AltiliLegPick,
  AltiliTemplate,
  Hippodrome,
  Horse,
  LockedAltiliScratchSwapEntry,
  LockedAltiliTemplateHorsePick,
  LockedAltiliTemplateItem,
  LockedAltiliTemplateLegSnapshot,
  LockedAltiliTemplateRecord,
  Race,
} from '../types';
import { buildHippodromeDashboard } from './couponEngine';

export const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const LS_LOCKED_TEMPLATES_KEY = 'ganyanradar_locked_altili_templates_v1';
const memLockedTemplates = new Map<string, LockedAltiliTemplateRecord>();

export function buildAltiliTemplateLockKey(
  dateStr: string,
  hippoKey: string,
  window: 'first' | 'second'
): string {
  return `${dateStr}_${hippoKey}_${window}`;
}

function normalizeStartToken(raw: string | undefined): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  return digits ? String(Number(digits)) : String(raw || '').trim();
}

export function parseRaceUtcMs(dateStr: string, raceTime: string | undefined): number | null {
  if (!/^\d{8}$/.test(dateStr) || !raceTime) return null;
  const match = String(raceTime).trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!match) return null;
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(4, 6)) - 1;
  const day = Number(dateStr.slice(6, 8));
  const hourTr = Number(match[1]);
  const minTr = Number(match[2]);
  if (!Number.isFinite(hourTr) || !Number.isFinite(minTr)) return null;
  // Turkey operates on UTC+3 year-round
  return Date.UTC(year, month, day, hourTr - 3, minTr, 0);
}

export interface AltiliWindowTimingInfo {
  window: 'first' | 'second';
  startIdx: number;
  windowLabel: string;
  firstRaceNumber: number;
  firstRaceTime: string;
  firstRaceUtcMs: number | null;
  lockTriggerUtcMs: number | null;
  isWithinFourHours: boolean;
  minutesUntilLock: number | null;
}

export function computeAltiliWindowTiming(
  hippo: Hippodrome,
  window: 'first' | 'second',
  nowMs = Date.now()
): AltiliWindowTimingInfo | null {
  const races = hippo?.races || [];
  if (races.length < 6) return null;
  const hasDual = races.length >= 7;
  const effectiveWindow: 'first' | 'second' = hasDual ? window : 'first';
  const startIdx = effectiveWindow === 'second' && hasDual ? races.length - 6 : 0;
  const windowRaces = races.slice(startIdx, startIdx + 6);
  const firstRace = windowRaces[0];
  if (!firstRace) return null;

  const firstRaceUtcMs = parseRaceUtcMs(hippo.date, firstRace.time);
  const lockTriggerUtcMs = firstRaceUtcMs !== null ? firstRaceUtcMs - FOUR_HOURS_MS : null;
  const isWithinFourHours = lockTriggerUtcMs !== null ? nowMs >= lockTriggerUtcMs : false;
  const minutesUntilLock =
    lockTriggerUtcMs !== null ? Math.ceil((lockTriggerUtcMs - nowMs) / 60_000) : null;

  const lastRace = windowRaces[windowRaces.length - 1];
  const windowLabel = hasDual
    ? `${effectiveWindow === 'first' ? '1.' : '2.'} Altılı (${firstRace.number}-${lastRace?.number || firstRace.number + 5}. Koşu)`
    : `Altılı Ganyan (${firstRace.number}-${lastRace?.number || firstRace.number + 5}. Koşu)`;

  return {
    window: effectiveWindow,
    startIdx,
    windowLabel,
    firstRaceNumber: firstRace.number,
    firstRaceTime: firstRace.time || '00:00',
    firstRaceUtcMs,
    lockTriggerUtcMs,
    isWithinFourHours,
    minutesUntilLock,
  };
}

export function hasHippodromeWindowScoredHorses(
  hippo: Hippodrome,
  window: 'first' | 'second'
): boolean {
  const timing = computeAltiliWindowTiming(hippo, window);
  if (!timing) return false;
  const windowRaces = hippo.races.slice(timing.startIdx, timing.startIdx + 6);
  if (windowRaces.length < 6) return false;
  return windowRaces.every((r) =>
    r.horses.some((h) => !h.scratched && Number(h.predictionScore || 0) > 0)
  );
}

export function serializeAltiliTemplatesToLockedRecord(
  hippo: Hippodrome,
  window: 'first' | 'second',
  templates: AltiliTemplate[],
  lockedAtMs = Date.now()
): LockedAltiliTemplateRecord | null {
  const timing = computeAltiliWindowTiming(hippo, window, lockedAtMs);
  if (!timing || timing.firstRaceUtcMs === null || timing.lockTriggerUtcMs === null) {
    return null;
  }

  const targetTemplates = templates.filter(
    (t) => t.id === 'ekonomik' || t.id === 'genis' || t.id === 'riskli'
  );
  if (targetTemplates.length === 0) return null;

  const serializedTemplates: LockedAltiliTemplateItem[] = targetTemplates.map((tpl) => ({
    id: tpl.id,
    title: tpl.title,
    subtitle: tpl.subtitle,
    styleTag: tpl.styleTag,
    combinationCount: tpl.combinationCount,
    estimatedHitPct: tpl.estimatedHitPct,
    avgCoveragePct: tpl.avgCoveragePct,
    bankoCount: tpl.bankoCount,
    summaryNote: tpl.summaryNote,
    legs: tpl.legs.map((leg): LockedAltiliTemplateLegSnapshot => ({
      raceIndex: leg.raceIndex,
      raceNumber: leg.raceNumber,
      raceTime: leg.raceTime,
      distance: leg.distance,
      surfaceLabel: leg.surfaceLabel,
      isBanko: Boolean(leg.isBanko),
      legNote: leg.legNote,
      guidanceTag: leg.guidanceTag,
      coveragePct: leg.coveragePct,
      legDifficulty: leg.legDifficulty,
      horses: leg.horses.map((lh): LockedAltiliTemplateHorsePick => ({
        horseId: lh.horse.id,
        startNumber: lh.horse.startNumber,
        name: lh.horse.name,
        role: lh.role,
        predictionScore: Math.round(lh.horse.predictionScore || 0),
        winProbPct: lh.horse.scoreBreakdown?.winProbPct,
        agfPct: lh.horse.agfPercentage || lh.horse.agf2Percentage || 0,
      })),
    })),
  }));

  return {
    lockKey: buildAltiliTemplateLockKey(hippo.date, hippo.key, timing.window),
    dateStr: hippo.date,
    hippoKey: hippo.key,
    hippodromeName: hippo.name,
    window: timing.window,
    windowLabel: timing.windowLabel,
    firstRaceNumber: timing.firstRaceNumber,
    firstRaceTime: timing.firstRaceTime,
    firstRaceUtcMs: timing.firstRaceUtcMs,
    lockTriggerUtcMs: timing.lockTriggerUtcMs,
    lockedAtMs,
    scratchSwaps: [],
    templates: serializedTemplates,
  };
}

export function buildLockedAltiliRecordFromHippodrome(
  hippo: Hippodrome,
  window: 'first' | 'second',
  lockedAtMs = Date.now()
): LockedAltiliTemplateRecord | null {
  const dash = buildHippodromeDashboard(hippo, window);
  return serializeAltiliTemplatesToLockedRecord(hippo, window, dash.templates, lockedAtMs);
}

function findLiveRaceForLeg(hippo: Hippodrome, leg: LockedAltiliTemplateLegSnapshot): Race | undefined {
  return (
    hippo.races.find((r) => r.number === leg.raceNumber) ||
    hippo.races[leg.raceIndex]
  );
}

function matchLiveHorse(race: Race | undefined, pick: LockedAltiliTemplateHorsePick): Horse | undefined {
  if (!race) return undefined;
  const pickTok = normalizeStartToken(pick.startNumber);
  return race.horses.find(
    (h) =>
      (pick.horseId && h.id === pick.horseId) ||
      (pickTok && normalizeStartToken(h.startNumber) === pickTok)
  );
}

function normalizeTemplateRole(raw: unknown): LockedAltiliTemplateHorsePick['role'] {
  if (raw === 'Tek' || raw === 'Favori' || raw === 'Rakip' || raw === 'Sürpriz') return raw;
  return 'Rakip';
}

export function normalizeLockedAltiliTemplateRecord(
  raw: unknown
): LockedAltiliTemplateRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const lockKey = typeof obj.lockKey === 'string' ? obj.lockKey.trim() : '';
  const dateStr = typeof obj.dateStr === 'string' ? obj.dateStr.trim() : '';
  const win = obj.window === 'second' ? 'second' : obj.window === 'first' ? 'first' : null;
  if (!lockKey || !dateStr || !win || !Array.isArray(obj.templates)) return null;

  const normalizedTemplates: LockedAltiliTemplateItem[] = obj.templates
    .map((rawTpl): LockedAltiliTemplateItem | null => {
      if (!rawTpl || typeof rawTpl !== 'object') return null;
      const t = rawTpl as Record<string, unknown>;
      const id =
        t.id === 'ekonomik' || t.id === 'genis' || t.id === 'riskli' ? t.id : null;
      if (!id) return null;
      const rawLegs = Array.isArray(t.legs) ? t.legs : [];
      if (rawLegs.length === 0) return null;

      const legs: LockedAltiliTemplateLegSnapshot[] = rawLegs.map((rawLeg, legIdx) => {
        const l = (rawLeg && typeof rawLeg === 'object' ? rawLeg : {}) as Record<string, unknown>;
        const rawHorses = Array.isArray(l.horses)
          ? l.horses
          : Array.isArray(l.picks)
            ? l.picks
            : [];
        const horses: LockedAltiliTemplateHorsePick[] = rawHorses.map((rawPick) => {
          const pk = (rawPick && typeof rawPick === 'object' ? rawPick : {}) as Record<string, unknown>;
          return {
            horseId: String(pk.horseId ?? ''),
            startNumber: String(pk.startNumber ?? ''),
            name: String(pk.name ?? pk.horseName ?? '-'),
            role: normalizeTemplateRole(pk.role),
            predictionScore: Number(pk.predictionScore ?? pk.score ?? 0) || 0,
            winProbPct: typeof pk.winProbPct === 'number' ? pk.winProbPct : undefined,
            agfPct: typeof pk.agfPct === 'number' ? pk.agfPct : undefined,
          };
        });

        const raceNumber = Number(l.raceNumber ?? legIdx + 1) || legIdx + 1;
        return {
          raceIndex: typeof l.raceIndex === 'number' ? l.raceIndex : Math.max(0, raceNumber - 1),
          raceNumber,
          raceTime: String(l.raceTime ?? '00:00'),
          distance: String(
            l.distance ?? (typeof l.distanceMeters === 'number' ? `${l.distanceMeters}m` : '-')
          ),
          surfaceLabel: String(l.surfaceLabel ?? '-'),
          isBanko: Boolean(l.isBanko || horses.length === 1),
          legNote: String(l.legNote ?? ''),
          guidanceTag: l.guidanceTag as LockedAltiliTemplateLegSnapshot['guidanceTag'],
          coveragePct: typeof l.coveragePct === 'number' ? l.coveragePct : undefined,
          legDifficulty: l.legDifficulty as LockedAltiliTemplateLegSnapshot['legDifficulty'],
          horses,
        };
      });

      const combinationCount = Math.max(
        1,
        Number(t.combinationCount) ||
          legs.reduce((acc, lg) => acc * Math.max(1, lg.horses.length), 1)
      );

      return {
        id,
        title: String(t.title ?? id),
        subtitle: String(t.subtitle ?? t.description ?? ''),
        styleTag: String(t.styleTag ?? id),
        combinationCount,
        estimatedHitPct: typeof t.estimatedHitPct === 'number' ? t.estimatedHitPct : undefined,
        avgCoveragePct: typeof t.avgCoveragePct === 'number' ? t.avgCoveragePct : undefined,
        bankoCount:
          typeof t.bankoCount === 'number'
            ? t.bankoCount
            : legs.filter((lg) => lg.isBanko || lg.horses.length === 1).length,
        summaryNote: String(t.summaryNote ?? t.riskNote ?? ''),
        legs,
      };
    })
    .filter((x): x is LockedAltiliTemplateItem => x !== null);

  if (normalizedTemplates.length === 0) return null;

  const scratchSwaps: LockedAltiliScratchSwapEntry[] = Array.isArray(obj.scratchSwaps)
    ? obj.scratchSwaps.map((rawSw) => {
        const s = (rawSw && typeof rawSw === 'object' ? rawSw : {}) as Record<string, unknown>;
        const tplId =
          s.templateId === 'ekonomik' || s.templateId === 'genis' || s.templateId === 'riskli'
            ? s.templateId
            : 'ekonomik';
        return {
          templateId: tplId,
          raceNumber: Number(s.raceNumber ?? 1) || 1,
          removedHorseId: String(s.removedHorseId ?? ''),
          removedStartNumber: String(s.removedStartNumber ?? ''),
          removedHorseName: String(s.removedHorseName ?? ''),
          replacementHorseId: String(s.replacementHorseId ?? s.addedHorseId ?? ''),
          replacementStartNumber: String(s.replacementStartNumber ?? s.addedStartNumber ?? ''),
          replacementHorseName: String(s.replacementHorseName ?? s.addedHorseName ?? ''),
          swappedAtMs: Number(s.swappedAtMs ?? 0) || Date.now(),
        };
      })
    : [];

  return {
    lockKey,
    dateStr,
    hippoKey: String(obj.hippoKey ?? ''),
    hippodromeName: String(obj.hippodromeName ?? ''),
    window: win,
    windowLabel: String(obj.windowLabel ?? 'Altılı Ganyan'),
    firstRaceNumber:
      typeof obj.firstRaceNumber === 'number'
        ? obj.firstRaceNumber
        : normalizedTemplates[0]?.legs[0]?.raceNumber || 1,
    firstRaceTime: String(obj.firstRaceTime ?? '00:00'),
    firstRaceUtcMs: Number(obj.firstRaceUtcMs ?? 0) || 0,
    lockTriggerUtcMs: Number(obj.lockTriggerUtcMs ?? 0) || 0,
    lockedAtMs: Number(obj.lockedAtMs ?? 0) || Date.now(),
    lastScratchUpdatedAtMs:
      typeof obj.lastScratchUpdatedAtMs === 'number'
        ? obj.lastScratchUpdatedAtMs
        : typeof obj.lastScratchUpdateAtMs === 'number'
          ? obj.lastScratchUpdateAtMs
          : undefined,
    scratchSwaps,
    templates: normalizedTemplates,
  };
}

/**
 * Checks a locked template record against live hippodrome runners.
 * Strictly NEVER modifies the locked template UNLESS a horse already inside a locked leg
 * has become scratched (`scratched: true`). When that happens, swaps ONLY the scratched horse
 * with the single highest-scored active non-picked runner in that race.
 */
export function applyScratchOnlyReplacements(
  rawRecord: LockedAltiliTemplateRecord,
  hippo: Hippodrome,
  nowMs = Date.now()
): {
  record: LockedAltiliTemplateRecord;
  changed: boolean;
  swaps: LockedAltiliScratchSwapEntry[];
} {
  const record = normalizeLockedAltiliTemplateRecord(rawRecord);
  if (!record || !hippo || !Array.isArray(record.templates)) {
    return { record: rawRecord, changed: false, swaps: [] };
  }

  let changed = false;
  const newSwaps: LockedAltiliScratchSwapEntry[] = [];

  const nextTemplates: LockedAltiliTemplateItem[] = record.templates.map((tpl) => {
    let tplChanged = false;
    const safeLegs = Array.isArray(tpl.legs) ? tpl.legs : [];
    const nextLegs: LockedAltiliTemplateLegSnapshot[] = safeLegs.map((leg) => {
      const legHorses = Array.isArray(leg?.horses) ? leg.horses : [];
      const liveRace = findLiveRaceForLeg(hippo, leg);
      if (
        !liveRace ||
        !Array.isArray(liveRace.horses) ||
        liveRace.horses.length === 0 ||
        legHorses.length === 0
      ) {
        return { ...leg, horses: legHorses };
      }

      const scratchedInLeg = legHorses.filter((pick) => {
        const live = matchLiveHorse(liveRace, pick);
        return Boolean(live?.scratched);
      });

      if (scratchedInLeg.length === 0) {
        return { ...leg, horses: legHorses };
      }

      // Remove scratched horse(s) from the locked leg
      const scratchedIds = new Set(scratchedInLeg.map((s) => s.horseId));
      const scratchedTokens = new Set(
        scratchedInLeg.map((s) => normalizeStartToken(s.startNumber))
      );

      const survivingPicks = legHorses.filter(
        (p) =>
          !scratchedIds.has(p.horseId) &&
          !scratchedTokens.has(normalizeStartToken(p.startNumber))
      );

      const takenIds = new Set(survivingPicks.map((p) => p.horseId));
      const takenTokens = new Set(
        survivingPicks.map((p) => normalizeStartToken(p.startNumber))
      );

      // Rank available non-scratched replacements by model score & win probability
      const availableReplacements = liveRace.horses
        .filter(
          (h) =>
            !h.scratched &&
            !takenIds.has(h.id) &&
            !takenTokens.has(normalizeStartToken(h.startNumber))
        )
        .sort((a, b) => {
          const scoreDiff = (b.predictionScore || 0) - (a.predictionScore || 0);
          if (Math.abs(scoreDiff) > 0.25) return scoreDiff;
          const probDiff =
            (b.scoreBreakdown?.winProbPct || 0) - (a.scoreBreakdown?.winProbPct || 0);
          if (Math.abs(probDiff) > 0.1) return probDiff;
          return (a.agfRank || 99) - (b.agfRank || 99);
        });

      const updatedPicks: LockedAltiliTemplateHorsePick[] = [...survivingPicks];
      const swapNotes: string[] = [];

      scratchedInLeg.forEach((removed) => {
        const rep = availableReplacements.shift();
        if (!rep) {
          swapNotes.push(`Çıkan #${removed.startNumber} çıkarıldı`);
          return;
        }
        takenIds.add(rep.id);
        takenTokens.add(normalizeStartToken(rep.startNumber));
        updatedPicks.push({
          horseId: rep.id,
          startNumber: rep.startNumber,
          name: rep.name,
          role: removed.role,
          predictionScore: Math.round(rep.predictionScore || 0),
          winProbPct: rep.scoreBreakdown?.winProbPct,
          agfPct: rep.agfPercentage || rep.agf2Percentage || 0,
        });
        const swapEntry: LockedAltiliScratchSwapEntry = {
          templateId: tpl.id,
          raceNumber: leg.raceNumber,
          removedHorseId: removed.horseId,
          removedStartNumber: removed.startNumber,
          removedHorseName: removed.name,
          replacementHorseId: rep.id,
          replacementStartNumber: rep.startNumber,
          replacementHorseName: rep.name,
          swappedAtMs: nowMs,
        };
        newSwaps.push(swapEntry);
        swapNotes.push(`Çıkan #${removed.startNumber} yerine #${rep.startNumber}`);
      });

      if (updatedPicks.length === 0) {
        return leg;
      }

      changed = true;
      tplChanged = true;

      const updatedNote =
        swapNotes.length > 0
          ? `${leg.legNote ? `${leg.legNote} · ` : ''}[${swapNotes.join(', ')}]`
          : leg.legNote;

      return {
        ...leg,
        isBanko: updatedPicks.length === 1,
        legNote: updatedNote,
        horses: updatedPicks,
      };
    });

    if (!tplChanged) return tpl;
    const combinationCount = nextLegs.reduce(
      (acc, l) => acc * Math.max(1, l.horses.length),
      1
    );
    const bankoCount = nextLegs.filter((l) => l.isBanko || l.horses.length === 1).length;
    return {
      ...tpl,
      combinationCount,
      bankoCount,
      legs: nextLegs,
    };
  });

  if (!changed) {
    return { record, changed: false, swaps: [] };
  }

  return {
    changed: true,
    swaps: newSwaps,
    record: {
      ...record,
      lastScratchUpdatedAtMs: nowMs,
      scratchSwaps: [...(record.scratchSwaps || []), ...newSwaps].slice(-40),
      templates: nextTemplates,
    },
  };
}

function buildFallbackHorseStub(pick: LockedAltiliTemplateHorsePick): Horse {
  return {
    id: pick.horseId,
    name: pick.name,
    jockey: '-',
    origin: '',
    father: '',
    mother: '',
    broodmareSire: '',
    weight: 56,
    extraWeight: 0,
    apprenticeAllowance: 0,
    startNumber: pick.startNumber,
    startGate: Number(normalizeStartToken(pick.startNumber)) || 1,
    age: '',
    coatColor: 'doru',
    sex: '',
    equipment: '',
    lastSix: '',
    lastSixClean: '',
    son20: 0,
    agfPercentage: pick.agfPct || 0,
    agf2Percentage: 0,
    agfRank: 0,
    ganyan: 0,
    handicap: 0,
    daysSinceLastRace: 0,
    scratched: false,
    stablemate: false,
    predictionScore: pick.predictionScore || 0,
    scoreBreakdown:
      typeof pick.winProbPct === 'number'
        ? {
            total: pick.predictionScore || 0,
            isHistoryEnriched: false,
            confidence: 'Orta',
            factors: [],
            insights: [],
            runningStyle: 'Takipçi',
            estimatedPacePer100m: null,
            winProbPct: pick.winProbPct,
          }
        : undefined,
  };
}

export function hydrateLockedTemplatesForHippodrome(
  hippo: Hippodrome,
  rawRecord: LockedAltiliTemplateRecord
): AltiliTemplate[] {
  const record = normalizeLockedAltiliTemplateRecord(rawRecord);
  if (!record) return [];
  const races = Array.isArray(hippo?.races) ? hippo.races : [];

  return record.templates.map((tpl): AltiliTemplate => {
    const safeLegs = Array.isArray(tpl.legs) ? tpl.legs : [];
    const legs: AltiliLegPick[] = safeLegs.map((leg): AltiliLegPick => {
      const liveRaceIdx = races.findIndex((r) => r.number === leg.raceNumber);
      const safeRaceIdx = liveRaceIdx >= 0 ? liveRaceIdx : leg.raceIndex;
      const liveRace = races[safeRaceIdx];
      const legHorses = Array.isArray(leg.horses) ? leg.horses : [];

      const hydratedHorses: AltiliLegHorse[] = legHorses.map((pick) => {
        const liveHorse = matchLiveHorse(liveRace, pick);
        const resolvedHorse = liveHorse
          ? liveHorse
          : buildFallbackHorseStub(pick);
        return {
          horse: resolvedHorse,
          role: pick.role,
        };
      });

      return {
        raceIndex: safeRaceIdx,
        raceNumber: leg.raceNumber,
        raceTime: liveRace?.time || leg.raceTime,
        distance: liveRace?.distance || leg.distance,
        surfaceLabel: liveRace?.surfaceLabel || liveRace?.surface || leg.surfaceLabel,
        isBanko: Boolean(leg.isBanko || hydratedHorses.length === 1),
        legNote: leg.legNote,
        guidanceTag: leg.guidanceTag,
        coveragePct: leg.coveragePct,
        legDifficulty: leg.legDifficulty,
        horses: hydratedHorses,
      };
    });

    const combinationCount = legs.reduce(
      (acc, l) => acc * Math.max(1, l.horses.length),
      1
    );

    return {
      id: tpl.id,
      title: tpl.title,
      subtitle: tpl.subtitle,
      styleTag: tpl.styleTag,
      combinationCount,
      estimatedHitPct: tpl.estimatedHitPct,
      avgCoveragePct: tpl.avgCoveragePct,
      bankoCount: legs.filter((l) => l.isBanko || l.horses.length === 1).length,
      summaryNote: tpl.summaryNote,
      legs,
    };
  });
}

// --- Client Local Cache & Server Shared Sync ---

export function loadLocalLockedAltiliTemplates(): Record<string, LockedAltiliTemplateRecord> {
  const out: Record<string, LockedAltiliTemplateRecord> = {};
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LS_LOCKED_TEMPLATES_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          const norm = normalizeLockedAltiliTemplateRecord(v);
          if (norm) {
            out[k] = norm;
            memLockedTemplates.set(k, norm);
          }
        });
      }
    } catch {
      // Ignore storage errors
    }
  }
  memLockedTemplates.forEach((v, k) => {
    const norm = normalizeLockedAltiliTemplateRecord(v);
    if (norm) out[k] = norm;
  });
  return out;
}

export function persistLocalLockedAltiliTemplates(
  recordsMap: Record<string, LockedAltiliTemplateRecord>
): void {
  Object.entries(recordsMap).forEach(([k, v]) => {
    const norm = normalizeLockedAltiliTemplateRecord(v);
    if (norm) memLockedTemplates.set(k, norm);
  });
  if (typeof localStorage === 'undefined') return;
  try {
    const recent = Object.values(recordsMap)
      .map((r) => normalizeLockedAltiliTemplateRecord(r))
      .filter((r): r is LockedAltiliTemplateRecord => r !== null)
      .sort((a, b) => (b.lockedAtMs || 0) - (a.lockedAtMs || 0))
      .slice(0, 60);
    const trimmed: Record<string, LockedAltiliTemplateRecord> = {};
    recent.forEach((r) => {
      trimmed[r.lockKey] = r;
    });
    localStorage.setItem(LS_LOCKED_TEMPLATES_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeLockedAltiliTemplatesMap(
  primary: Record<string, LockedAltiliTemplateRecord>,
  secondary: Record<string, LockedAltiliTemplateRecord>
): Record<string, LockedAltiliTemplateRecord> {
  const merged: Record<string, LockedAltiliTemplateRecord> = {};
  Object.entries(secondary || {}).forEach(([k, v]) => {
    const norm = normalizeLockedAltiliTemplateRecord(v);
    if (norm) merged[k] = norm;
  });
  Object.entries(primary || {}).forEach(([k, rawInc]) => {
    const inc = normalizeLockedAltiliTemplateRecord(rawInc);
    if (!inc) return;
    const prev = merged[k];
    if (!prev) {
      merged[k] = inc;
      return;
    }
    // Earlier lockedAtMs is canonical; if same lock, keep whichever has more scratch swaps / newer scratch timestamp
    if ((inc.lockedAtMs || 0) < (prev.lockedAtMs || 0)) {
      merged[k] = inc;
    } else if (
      (inc.lastScratchUpdatedAtMs || 0) > (prev.lastScratchUpdatedAtMs || 0) ||
      (inc.scratchSwaps?.length || 0) > (prev.scratchSwaps?.length || 0)
    ) {
      merged[k] = inc;
    }
  });
  return merged;
}

export async function fetchServerLockedAltiliTemplates(
  dateStr?: string
): Promise<Record<string, LockedAltiliTemplateRecord>> {
  try {
    const qs =
      dateStr && /^\d{8}$/.test(dateStr) ? `?dateStr=${encodeURIComponent(dateStr)}` : '';
    const res = await fetch(`/api/locked-templates${qs}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return {};
    const json = (await res.json().catch(() => null)) as {
      records?: Record<string, unknown>;
    } | null;
    if (!json?.records || typeof json.records !== 'object') return {};
    const normalizedMap: Record<string, LockedAltiliTemplateRecord> = {};
    Object.entries(json.records).forEach(([k, raw]) => {
      const norm = normalizeLockedAltiliTemplateRecord(raw);
      if (norm) normalizedMap[k] = norm;
    });
    persistLocalLockedAltiliTemplates(normalizedMap);
    return normalizedMap;
  } catch {
    return {};
  }
}

export async function publishLockedAltiliTemplateToServer(
  record: LockedAltiliTemplateRecord,
  action: 'create' | 'scratch_update' = 'create'
): Promise<LockedAltiliTemplateRecord> {
  persistLocalLockedAltiliTemplates({ [record.lockKey]: record });
  try {
    const res = await fetch('/api/locked-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, record }),
    });
    if (!res.ok) return record;
    const json = (await res.json().catch(() => null)) as {
      record?: unknown;
    } | null;
    const norm = json?.record ? normalizeLockedAltiliTemplateRecord(json.record) : null;
    if (norm?.lockKey) {
      persistLocalLockedAltiliTemplates({ [norm.lockKey]: norm });
      return norm;
    }
  } catch {
    // Offline fallback stays in localStorage
  }
  return record;
}
