import { GallopRecord, Hippodrome, Horse, PastRace, Race } from '../types';

export type CanonicalSurface = 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER';
export type CanonicalBenchmarkBreed = 'İngiliz' | 'Arap' | 'Genel';
export type DistanceBandKey = 'SHORT' | 'MID' | 'LONG';

export interface ParsedSon800Range {
  fastSec: number | null;
  slowSec: number | null;
  midSec: number | null;
  per100m: number | null;
}

export interface HippodromeSurfaceBenchmark {
  cityKey: string;
  cityLabel: string;
  surface: CanonicalSurface;
  breed: CanonicalBenchmarkBreed;
  distBand: DistanceBandKey;
  distBandLabel: string;
  distBucket: number; // rounded to 200m
  avgSpeedPer100m: number;
  avgSon800Per100m: number | null;
  avgSon600Per100m: number | null;
  avgMarginSec: number;
  sampleCount: number;
  scopeLabel: string;
}

export interface HippodromeBenchmarkIndex {
  byBreedBandCell: Map<string, HippodromeSurfaceBenchmark>;
  byCitySurfaceBreed: Map<string, HippodromeSurfaceBenchmark>;
  bySurfaceBreed: Map<string, HippodromeSurfaceBenchmark>;
  byCell: Map<string, HippodromeSurfaceBenchmark>;
  byCitySurface: Map<string, HippodromeSurfaceBenchmark>;
  bySurface: Map<CanonicalSurface, HippodromeSurfaceBenchmark>;
}

export interface PostMonthLayoffState {
  /** Total days between last past start and target race date (or horse.daysSinceLastRace fallback) */
  daysBeforeToday: number;
  /** Most recent layoff gap >= 30 days in history (or today if daysBeforeToday >= 30) */
  layoffDays: number;
  /** 0 = returning today from >=30d layoff; 1 = 2nd start back; 2 = 3rd start back; 3 = 4th start back; -1 = none */
  stepIndexAfterMonthBreak: number;
  /** True if horse won (pos === 1) in a start following the >=30d layoff */
  wonAfterMonthBreak: boolean;
  /** True if horse placed Top-3 or improved rank step-by-step after the >=30d layoff */
  progressiveImprovementAfterBreak: boolean;
  /** Number of consecutive starts logged after the >=30d layoff */
  runsAfterMonthBreak: number;
  /** Concise human-readable Turkish summary tag */
  label: string;
}

export interface PastRaceHippodromeEval {
  pacePer100m: number | null;
  effectivePacePer100m: number | null;
  closing100PacePer100m: number | null;
  lateBreakSec: number;
  marginSec: number;
  son800Per100m: number | null;
  son600Per100m: number | null;
  benchmarkSpeedPer100m: number;
  benchmarkSon800Per100m: number | null;
  benchmarkSon600Per100m: number | null;
  benchmarkScopeLabel: string;
  /** Positive = horse ran faster than hippodrome+surface+breed+distance standard (in s/100m) */
  speedVsHippoAvgSecPer100: number;
  /** Positive = stronger Son 100 closing performance vs standard */
  closing100VsHippoAvg: number;
  /** Positive = stronger race-level S800 pace vs standard */
  son800VsHippoAvg: number;
  /** Positive = stronger Son 600 closing pace vs standard */
  son600VsHippoAvg: number;
}

export interface EquipmentDiffSummary {
  tokens: string[];
  added: string[];
  removed: string[];
  changed: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function normalizeHippodromeCityKey(city?: string): string {
  return (city || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/hipodromu/g, '')
    .replace(/osmangazi|veliefendi|yeşiloba|şirinyer|kartepe|75\.?\s*yıl/gi, '')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z]/g, '')
    .trim();
}

export function canonicalSurfaceType(surface?: string): CanonicalSurface {
  const s = (surface || '').toUpperCase();
  if (s.includes('ÇİM') || s.includes('CIM') || s.startsWith('Ç:') || s.startsWith('C:')) return 'ÇİM';
  if (s.includes('SENTETİK') || s.includes('SENTETIK') || s.startsWith('S:')) return 'SENTETİK';
  if (s.includes('KUM') || s.startsWith('K:')) return 'KUM';
  return 'DİĞER';
}

/**
 * Parse DD.MM.YYYY or YYYYMMDD to UTC midnight timestamp so DST/timezones never shift calendar days.
 */
export function parseCalendarDateUtcMs(dateStr?: string): number {
  if (!dateStr) return 0;
  const clean = dateStr.trim();
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return 0;
    return Date.UTC(y, m - 1, d);
  }
  if (/^\d{8}$/.test(clean)) {
    const y = parseInt(clean.slice(0, 4), 10);
    const m = parseInt(clean.slice(4, 6), 10);
    const d = parseInt(clean.slice(6, 8), 10);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return 0;
    return Date.UTC(y, m - 1, d);
  }
  const parts = clean.split(/[./]/);
  if (parts.length === 3) {
    const d = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const y = parseInt(parts[2], 10);
    if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y)) return 0;
    const fullYear = y < 100 ? 2000 + y : y;
    return Date.UTC(fullYear, m - 1, d);
  }
  return 0;
}

/**
 * Normalize an arbitrary timestamp (e.g. legacy local midnight or UTC noon) to its UTC calendar day midnight.
 */
export function toUtcDayMidnight(ts: number): number {
  if (!ts || !Number.isFinite(ts)) return 0;
  // Add 12h buffer for legacy local midnight values (e.g. 21:00 UTC previous day in UTC+3)
  const d = new Date(ts + 12 * 3600_000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Exact calendar day difference (later - earlier), immune to DST & browser timezone offsets.
 */
export function calendarDaysBetween(
  laterDateOrTs: string | number | undefined,
  earlierDateOrTs: string | number | undefined
): number | null {
  const laterMs =
    typeof laterDateOrTs === 'string'
      ? parseCalendarDateUtcMs(laterDateOrTs)
      : toUtcDayMidnight(laterDateOrTs || 0);
  const earlierMs =
    typeof earlierDateOrTs === 'string'
      ? parseCalendarDateUtcMs(earlierDateOrTs)
      : toUtcDayMidnight(earlierDateOrTs || 0);

  if (!laterMs || !earlierMs) return null;
  const diff = Math.round((laterMs - earlierMs) / 86400_000);
  return diff >= 0 ? diff : null;
}

/**
 * Sort past races strictly newest-first by calendar date without mutating caller array.
 */
export function sortPastRacesNewestFirst(pastRaces: PastRace[] = []): PastRace[] {
  return [...pastRaces].sort((a, b) => {
    const tA = parseCalendarDateUtcMs(a.date) || toUtcDayMidnight(a.dateTimestamp);
    const tB = parseCalendarDateUtcMs(b.date) || toUtcDayMidnight(b.dateTimestamp);
    return tB - tA;
  });
}

/**
 * Filter out any race occurring on or after `targetDateYmdOrDot` (e.g. today's already-finished race
 * added live into TJK AtKosuBilgileri) or matching `excludeRaceCode`, sorted newest-first.
 */
export function filterPastRacesBeforeRace(
  pastRaces: PastRace[] = [],
  targetDateYmdOrDot?: string,
  excludeRaceCode?: string
): PastRace[] {
  if (!pastRaces || pastRaces.length === 0) return [];
  const targetDayMs = targetDateYmdOrDot ? parseCalendarDateUtcMs(targetDateYmdOrDot) : 0;
  const cleanCode = excludeRaceCode ? excludeRaceCode.trim() : '';

  const filtered = pastRaces.filter((pr) => {
    if (cleanCode && pr.raceCode && pr.raceCode.trim() === cleanCode) return false;
    if (targetDayMs > 0) {
      const prDayMs = parseCalendarDateUtcMs(pr.date) || toUtcDayMidnight(pr.dateTimestamp);
      if (prDayMs > 0 && prDayMs >= targetDayMs) return false;
    }
    return true;
  });

  return sortPastRacesNewestFirst(filtered);
}

/**
 * Compute consecutive gaps (days) for a sorted newest-first `pastRaces` array,
 * plus the incoming gap to today's target race date (`targetDateYmdOrDot`) when provided.
 */
export function computePastRaceGaps(
  pastRacesNewestFirst: PastRace[],
  targetDateYmdOrDot?: string
): {
  daysToTargetRace: number | null;
  gapsBeforeEachStart: Array<number | null>;
} {
  const daysToTargetRace =
    targetDateYmdOrDot && pastRacesNewestFirst.length > 0
      ? calendarDaysBetween(
          targetDateYmdOrDot,
          pastRacesNewestFirst[0].date || pastRacesNewestFirst[0].dateTimestamp
        )
      : null;

  const gapsBeforeEachStart = pastRacesNewestFirst.map((pr, idx) => {
    const prev = pastRacesNewestFirst[idx + 1];
    if (!prev) return null;
    return calendarDaysBetween(
      pr.date || pr.dateTimestamp,
      prev.date || prev.dateTimestamp
    );
  });

  return { daysToTargetRace, gapsBeforeEachStart };
}

/**
 * Parse a single TJK time string ("1.06.97", "48.52", "0.47.80") into seconds.
 */
export function parseTjkClockSeconds(timeStr?: string): number | null {
  if (!timeStr) return null;
  const clean = timeStr.trim();
  if (!/^[0-9.,:]+$/.test(clean)) return null;
  const parts = clean.replace(/,/g, '.').replace(/:/g, '.').split('.');
  if (parts.length === 3) {
    const mins = parseInt(parts[0], 10);
    const secs = parseInt(parts[1], 10);
    const hun = parseInt(parts[2].padEnd(2, '0').slice(0, 2), 10);
    if (isNaN(mins) || isNaN(secs) || isNaN(hun)) return null;
    return mins * 60 + secs + hun / 100;
  }
  if (parts.length === 2) {
    const secs = parseInt(parts[0], 10);
    const hun = parseInt(parts[1].padEnd(2, '0').slice(0, 2), 10);
    if (isNaN(secs) || isNaN(hun)) return null;
    return secs + hun / 100;
  }
  return null;
}

/**
 * Parse TJK `SON800` / `raceSon800` range strings like `"1.06.97-1.07.37"` or `"48.20"`!
 */
export function parseRaceSon800RangeSec(raw?: string): ParsedSon800Range {
  if (!raw) return { fastSec: null, slowSec: null, midSec: null, per100m: null };
  const tokens = raw
    .replace(/\s+/g, ' ')
    .split(/[-–/]+/)
    .map((t) => parseTjkClockSeconds(t.trim()))
    .filter((v): v is number => v !== null && v >= 36 && v <= 95);

  if (tokens.length === 0) {
    return { fastSec: null, slowSec: null, midSec: null, per100m: null };
  }
  const fastSec = Math.min(...tokens);
  const slowSec = Math.max(...tokens);
  const midSec = Number(((fastSec + slowSec) / 2).toFixed(2));
  // TJK SON800 is 800m split for <=~1600m or sometimes 1000m sectional when > 61s; normalize per 100m cleanly
  const nominalSpan100m = fastSec > 61 ? 10 : 8;
  const per100m = Number((midSec / nominalSpan100m).toFixed(3));
  return { fastSec, slowSec, midSec, per100m };
}

/**
 * Parse Turkish margin / late-break descriptions ("Yarım Boy", "2 Boy", "Boyun", "1,5B", "Burun", "Uzak") into seconds.
 * ~0.17s per length (boy) at finish pace.
 */
export function parseMarginToSeconds(raw?: string, position = 0): number {
  if (!raw) {
    return position === 1 ? 0 : position > 1 ? clamp((position - 1) * 0.35, 0.2, 4.5) : 0;
  }
  const s = raw.toLocaleLowerCase('tr-TR').replace(',', '.').trim();
  if (!s || s === '-' || s === 'kazanan') return 0;
  if (s.includes('burun')) return 0.03;
  if (s.includes('baş') || s.includes('bas')) return 0.05;
  if (s.includes('boyun')) return 0.08;
  if (s.includes('yarım') || s.includes('yarim')) return 0.11;
  if (s.includes('uzak')) return 1.85;
  if (s.includes('fark')) return 2.25;

  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    const lengths = parseFloat(numMatch[1]);
    if (Number.isFinite(lengths) && lengths > 0) {
      return Number(clamp(lengths * 0.17, 0.04, 6.0).toFixed(2));
    }
  }
  return position === 1 ? 0 : 0.25;
}

/**
 * Tokenize concatenated TJK equipment codes (`DBSKGSK` -> `['DB', 'SKG', 'SK']`) cleanly.
 */
export function parseEquipmentTokens(raw?: string): string[] {
  if (!raw) return [];
  const cleaned = raw
    .toLocaleUpperCase('tr-TR')
    .replace(/[^A-ZÇĞİÖŞÜ\s,;+/_-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-') return [];

  const words = cleaned.split(/[\s,;+/_-]+/).filter(Boolean);
  const tokens: string[] = [];
  const tokenRegex = /(SKG|GKR|KG|DB|SK|YP|ÖG|OG|DS|K)/g;
  for (const w of words) {
    const matches = w.match(tokenRegex);
    if (matches && matches.join('') === w) {
      tokens.push(...matches);
    } else if (matches && matches.length > 0 && w.length > 3) {
      tokens.push(...matches);
    } else {
      tokens.push(w);
    }
  }
  return Array.from(new Set(tokens));
}

export function formatEquipmentDisplay(raw?: string): string {
  const toks = parseEquipmentTokens(raw);
  return toks.length > 0 ? toks.join(' ') : '-';
}

/**
 * Compare current equipment against chronological prior equipment (`prevRaw`) for UI coloring & signaling.
 */
export function diffEquipment(currentRaw?: string, prevRaw?: string): EquipmentDiffSummary {
  const tokens = parseEquipmentTokens(currentRaw);
  const prevTokens = parseEquipmentTokens(prevRaw);
  if (prevRaw === undefined || (prevTokens.length === 0 && tokens.length === 0)) {
    return { tokens, added: [], removed: [], changed: false };
  }
  const prevSet = new Set(prevTokens);
  const currSet = new Set(tokens);
  const added = tokens.filter((t) => !prevSet.has(t));
  const removed = prevTokens.filter((t) => !currSet.has(t));
  return {
    tokens,
    added,
    removed,
    changed: added.length > 0 || removed.length > 0,
  };
}

function roundDistBucket(distanceMeters: number): number {
  const d = clamp(distanceMeters || 1400, 800, 2800);
  return Math.round(d / 200) * 200;
}

export function resolveDistanceBand(distanceMeters: number): {
  key: DistanceBandKey;
  label: string;
  anchorDist: number;
} {
  const d = clamp(distanceMeters || 1400, 800, 2800);
  if (d <= 1150) return { key: 'SHORT', label: '≤1150m', anchorDist: 1050 };
  if (d <= 1650) return { key: 'MID', label: '1200–1600m', anchorDist: 1400 };
  return { key: 'LONG', label: '1700m+', anchorDist: 1950 };
}

export function canonicalBenchmarkBreed(
  rawBreedOrText?: string,
  ageOrGroup?: string
): CanonicalBenchmarkBreed {
  const combined = `${rawBreedOrText || ''} ${ageOrGroup || ''}`.toLocaleLowerCase('tr-TR');
  if (
    combined.includes('arap') ||
    combined.includes('dhö') ||
    combined.includes('dht') ||
    /\b\d+\s*y\s*a\b/.test(combined) ||
    combined.includes('yaşlı arap') ||
    combined.includes('yasli arap')
  ) {
    return 'Arap';
  }
  if (
    combined.includes('ingiliz') ||
    combined.includes('i̇ngiliz') ||
    combined.includes('thoroughbred') ||
    /\b\d+\s*y\s*[iı]\b/.test(combined) ||
    combined.includes('yaşlı ingiliz') ||
    combined.includes('yasli ingiliz')
  ) {
    return 'İngiliz';
  }
  return 'Genel';
}

const DEFAULT_SURFACE_PACE: Record<CanonicalSurface, number> = {
  ÇİM: 6.12,
  SENTETİK: 6.24,
  KUM: 6.38,
  DİĞER: 6.30,
};

const DEFAULT_SURFACE_BREED_PACE: Record<CanonicalBenchmarkBreed, Record<CanonicalSurface, number>> = {
  İngiliz: { ÇİM: 5.98, SENTETİK: 6.10, KUM: 6.22, DİĞER: 6.15 },
  Arap: { ÇİM: 6.38, SENTETİK: 6.50, KUM: 6.64, DİĞER: 6.55 },
  Genel: { ÇİM: 6.12, SENTETİK: 6.24, KUM: 6.38, DİĞER: 6.30 },
};

function buildScopeLabel(
  cityLabel: string,
  surface: CanonicalSurface,
  breed: CanonicalBenchmarkBreed,
  distBandLabel: string
): string {
  const cleanCity = (cityLabel || 'Genel').replace(/hipodromu/gi, '').trim() || 'Genel';
  const surfTitle =
    surface === 'ÇİM' ? 'Çim' : surface === 'SENTETİK' ? 'Sentetik' : surface === 'KUM' ? 'Kum' : 'Diğer';
  const breedPart = breed === 'Genel' ? 'Karma' : breed;
  return `${cleanCity} · ${surfTitle} · ${breedPart} · ${distBandLabel}`;
}

function estimateDerivedSon600Per100m(
  avgSpeedPer100m: number,
  avgSon800Per100m: number | null,
  distMeters: number
): number {
  const s800 = avgSon800Per100m ?? Number((avgSpeedPer100m - 0.12).toFixed(3));
  // Final 600m sectional is slightly quicker per 100m than 800m avg, more so on sprint/mid distances
  const kickGain = distMeters <= 1150 ? 0.09 : distMeters <= 1650 ? 0.07 : 0.04;
  return Number(clamp(s800 * 0.72 + (avgSpeedPer100m - 0.14) * 0.28 - kickGain, 4.7, 8.2).toFixed(3));
}

/**
 * Build empirical Hippodrome × Surface × Breed (İngiliz/Arap) × Distance-Band (≤1150 / 1200-1600 / 1700m+)
 * benchmarks from card races, runners' past races, and optional historical races (100% AGF-free!).
 */
export function buildHippodromeSurfaceBenchmarks(
  racesOrHorses: Array<Race | Hippodrome>,
  shrinkK = 6
): HippodromeBenchmarkIndex {
  type Acc = {
    cityLabel: string;
    cityKey: string;
    surface: CanonicalSurface;
    breed: CanonicalBenchmarkBreed;
    distBand: DistanceBandKey;
    distBandLabel: string;
    distBucket: number;
    speedSum: number;
    speedN: number;
    son800Sum: number;
    son800N: number;
    son600Sum: number;
    son600N: number;
    marginSum: number;
    marginN: number;
  };

  const breedBandAcc = new Map<string, Acc>();
  const citySurfBreedAcc = new Map<string, Acc>();
  const surfBreedAcc = new Map<string, Acc>();
  const cellAcc = new Map<string, Acc>();
  const citySurfAcc = new Map<string, Acc>();
  const surfAcc = new Map<CanonicalSurface, Acc>();

  const makeAcc = (
    cityRaw: string,
    cityKey: string,
    surface: CanonicalSurface,
    breed: CanonicalBenchmarkBreed,
    distBand: DistanceBandKey,
    distBandLabel: string,
    distBucket: number
  ): Acc => ({
    cityLabel: cityRaw || cityKey,
    cityKey,
    surface,
    breed,
    distBand,
    distBandLabel,
    distBucket,
    speedSum: 0,
    speedN: 0,
    son800Sum: 0,
    son800N: 0,
    son600Sum: 0,
    son600N: 0,
    marginSum: 0,
    marginN: 0,
  });

  const accumulate = (
    acc: Acc,
    speedVal: number,
    s800: number | null,
    s600: number | null,
    marginSec: number
  ) => {
    acc.speedSum += speedVal;
    acc.speedN++;
    if (s800 && s800 >= 4.8 && s800 <= 8.2) {
      acc.son800Sum += s800;
      acc.son800N++;
    }
    if (s600 && s600 >= 4.7 && s600 <= 8.2) {
      acc.son600Sum += s600;
      acc.son600N++;
    }
    if (Number.isFinite(marginSec) && marginSec >= 0 && marginSec <= 10) {
      acc.marginSum += marginSec;
      acc.marginN++;
    }
  };

  const addSample = (
    cityRaw: string,
    surfaceRaw: string,
    dist: number,
    speedPer100m: number | null,
    son800Raw: string | undefined,
    marginSec: number,
    breed: CanonicalBenchmarkBreed
  ) => {
    if (!speedPer100m || speedPer100m < 5.0 || speedPer100m > 8.8) return;
    const cityKey = normalizeHippodromeCityKey(cityRaw) || 'genel';
    const surface = canonicalSurfaceType(surfaceRaw);
    const distBucket = roundDistBucket(dist);
    const band = resolveDistanceBand(dist);
    const s800 = parseRaceSon800RangeSec(son800Raw).per100m;
    const s600 = s800 !== null
      ? Number(clamp(s800 * 0.72 + (speedPer100m - 0.14) * 0.28 - (band.key === 'SHORT' ? 0.08 : band.key === 'MID' ? 0.06 : 0.04), 4.7, 8.2).toFixed(3))
      : null;

    const normSpeed1400 = speedPer100m - ((dist - 1400) / 100) * 0.044;
    const normSpeedBand = speedPer100m - ((dist - band.anchorDist) / 100) * 0.044;

    // 1. Exact Breed × City × Surface × DistanceBand
    if (breed !== 'Genel') {
      const bbKey = `${cityKey}|${surface}|${breed}|${band.key}`;
      let bb = breedBandAcc.get(bbKey);
      if (!bb) {
        bb = makeAcc(cityRaw, cityKey, surface, breed, band.key, band.label, band.anchorDist);
        breedBandAcc.set(bbKey, bb);
      }
      accumulate(bb, normSpeedBand, s800, s600, marginSec);

      const csbKey = `${cityKey}|${surface}|${breed}`;
      let csb = citySurfBreedAcc.get(csbKey);
      if (!csb) {
        csb = makeAcc(cityRaw, cityKey, surface, breed, 'MID', '1200–1600m', 1400);
        citySurfBreedAcc.set(csbKey, csb);
      }
      accumulate(csb, normSpeed1400, s800, s600, marginSec);

      const sbKey = `${surface}|${breed}`;
      let sb = surfBreedAcc.get(sbKey);
      if (!sb) {
        sb = makeAcc('Genel', 'genel', surface, breed, 'MID', '1200–1600m', 1400);
        surfBreedAcc.set(sbKey, sb);
      }
      accumulate(sb, normSpeed1400, s800, s600, marginSec);
    }

    // 2. Legacy/General City × Surface × DistBucket
    const cKey = `${cityKey}|${surface}|${distBucket}`;
    let cEntry = cellAcc.get(cKey);
    if (!cEntry) {
      cEntry = makeAcc(cityRaw, cityKey, surface, 'Genel', band.key, band.label, distBucket);
      cellAcc.set(cKey, cEntry);
    }
    accumulate(cEntry, speedPer100m, s800, s600, marginSec);

    const csKey = `${cityKey}|${surface}`;
    let cs = citySurfAcc.get(csKey);
    if (!cs) {
      cs = makeAcc(cityRaw, cityKey, surface, 'Genel', 'MID', '1200–1600m', 1400);
      citySurfAcc.set(csKey, cs);
    }
    accumulate(cs, normSpeed1400, s800, s600, marginSec);

    let sa = surfAcc.get(surface);
    if (!sa) {
      sa = makeAcc('Genel', 'genel', surface, 'Genel', 'MID', '1200–1600m', 1400);
      surfAcc.set(surface, sa);
    }
    accumulate(sa, normSpeed1400, s800, s600, marginSec);
  };

  const inspectRace = (r: Race, hippoCity?: string) => {
    const city = hippoCity || '';
    const raceBreed = canonicalBenchmarkBreed(
      `${r.breed || ''} ${r.type || ''} ${r.groupInfo || ''}`,
      r.horses?.[0]?.age || ''
    );
    (r.horses || []).forEach((h) => {
      if (h.scratched) return;
      const horseBreed = canonicalBenchmarkBreed(
        `${h.breed || ''} ${raceBreed}`,
        h.age || ''
      );
      const effectiveBreed = horseBreed !== 'Genel' ? horseBreed : raceBreed;

      if (h.officialResult?.time && r.distanceMeters >= 800) {
        const sec = parseTjkClockSeconds(h.officialResult.time);
        if (sec && sec > 35) {
          addSample(
            city,
            r.surface,
            r.distanceMeters,
            sec / (r.distanceMeters / 100),
            undefined,
            parseMarginToSeconds(h.officialResult.margin, h.officialResult.rank),
            effectiveBreed
          );
        }
      }
      (h.pastRaces || []).forEach((pr) => {
        if (pr.position <= 0 || pr.position > 12) return;
        const marginSec =
          pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined
            ? pr.secondsBehindWinner
            : parseMarginToSeconds(pr.margin, pr.position);
        const pace =
          pr.speedPer100m ||
          (pr.timeSeconds && pr.distance >= 800 ? pr.timeSeconds / (pr.distance / 100) : null);
        const prBreedExplicit = canonicalBenchmarkBreed(`${pr.raceType || ''} ${pr.group || ''}`);
        const prBreed = prBreedExplicit !== 'Genel' ? prBreedExplicit : effectiveBreed;
        addSample(
          pr.city,
          pr.surface,
          pr.distance,
          pace,
          pr.raceSon800 || pr.son800,
          marginSec,
          prBreed
        );
      });
    });
  };

  racesOrHorses.forEach((item) => {
    if ('races' in item) {
      (item.races || []).forEach((r) => inspectRace(r, item.city || item.name));
    } else {
      inspectRace(item, '');
    }
  });

  const bySurface = new Map<CanonicalSurface, HippodromeSurfaceBenchmark>();
  (['ÇİM', 'KUM', 'SENTETİK', 'DİĞER'] as CanonicalSurface[]).forEach((surf) => {
    const a = surfAcc.get(surf);
    const prior = DEFAULT_SURFACE_PACE[surf];
    const n = a?.speedN || 0;
    const avg = n > 0 ? (a!.speedSum + shrinkK * prior) / (n + shrinkK) : prior;
    const avgS800 = a && a.son800N > 0 ? Number((a.son800Sum / a.son800N).toFixed(3)) : null;
    const avgS600 =
      a && a.son600N > 0
        ? Number((a.son600Sum / a.son600N).toFixed(3))
        : estimateDerivedSon600Per100m(avg, avgS800, 1400);
    bySurface.set(surf, {
      cityKey: 'genel',
      cityLabel: 'Genel',
      surface: surf,
      breed: 'Genel',
      distBand: 'MID',
      distBandLabel: '1200–1600m',
      distBucket: 1400,
      avgSpeedPer100m: Number(avg.toFixed(3)),
      avgSon800Per100m: avgS800,
      avgSon600Per100m: avgS600,
      avgMarginSec: a && a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : 0.9,
      sampleCount: n,
      scopeLabel: buildScopeLabel('Genel', surf, 'Genel', '1200–1600m'),
    });
  });

  const byCitySurface = new Map<string, HippodromeSurfaceBenchmark>();
  citySurfAcc.forEach((a, key) => {
    const surfPrior = bySurface.get(a.surface)!;
    const avg = (a.speedSum + shrinkK * surfPrior.avgSpeedPer100m) / (a.speedN + shrinkK);
    const s800Avg =
      a.son800N >= 2
        ? (a.son800Sum + 2 * (surfPrior.avgSon800Per100m ?? avg - 0.12)) / (a.son800N + 2)
        : surfPrior.avgSon800Per100m;
    const s600Avg =
      a.son600N >= 2
        ? (a.son600Sum + 2 * (surfPrior.avgSon600Per100m ?? estimateDerivedSon600Per100m(avg, s800Avg, 1400))) /
          (a.son600N + 2)
        : estimateDerivedSon600Per100m(avg, s800Avg, 1400);
    byCitySurface.set(key, {
      cityKey: a.cityKey,
      cityLabel: a.cityLabel,
      surface: a.surface,
      breed: 'Genel',
      distBand: 'MID',
      distBandLabel: '1200–1600m',
      distBucket: 1400,
      avgSpeedPer100m: Number(avg.toFixed(3)),
      avgSon800Per100m: s800Avg ? Number(s800Avg.toFixed(3)) : null,
      avgSon600Per100m: Number(s600Avg.toFixed(3)),
      avgMarginSec: a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : surfPrior.avgMarginSec,
      sampleCount: a.speedN,
      scopeLabel: buildScopeLabel(a.cityLabel, a.surface, 'Genel', '1200–1600m'),
    });
  });

  const byCell = new Map<string, HippodromeSurfaceBenchmark>();
  cellAcc.forEach((a, key) => {
    const csPrior = byCitySurface.get(`${a.cityKey}|${a.surface}`) || bySurface.get(a.surface)!;
    const distAdjPrior = csPrior.avgSpeedPer100m + ((a.distBucket - 1400) / 100) * 0.044;
    const avg = (a.speedSum + shrinkK * distAdjPrior) / (a.speedN + shrinkK);
    const s800Avg =
      a.son800N >= 2
        ? (a.son800Sum + 2 * (csPrior.avgSon800Per100m ?? avg - 0.12)) / (a.son800N + 2)
        : csPrior.avgSon800Per100m;
    const s600Avg =
      a.son600N >= 2
        ? (a.son600Sum + 2 * (csPrior.avgSon600Per100m ?? estimateDerivedSon600Per100m(avg, s800Avg, a.distBucket))) /
          (a.son600N + 2)
        : estimateDerivedSon600Per100m(avg, s800Avg, a.distBucket);
    byCell.set(key, {
      cityKey: a.cityKey,
      cityLabel: a.cityLabel,
      surface: a.surface,
      breed: 'Genel',
      distBand: a.distBand,
      distBandLabel: a.distBandLabel,
      distBucket: a.distBucket,
      avgSpeedPer100m: Number(avg.toFixed(3)),
      avgSon800Per100m: s800Avg ? Number(s800Avg.toFixed(3)) : null,
      avgSon600Per100m: Number(s600Avg.toFixed(3)),
      avgMarginSec: a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : csPrior.avgMarginSec,
      sampleCount: a.speedN,
      scopeLabel: buildScopeLabel(a.cityLabel, a.surface, 'Genel', a.distBandLabel),
    });
  });

  // Breed-specific hierarchy: bySurfaceBreed -> byCitySurfaceBreed -> byBreedBandCell
  const bySurfaceBreed = new Map<string, HippodromeSurfaceBenchmark>();
  (['İngiliz', 'Arap'] as CanonicalBenchmarkBreed[]).forEach((breed) => {
    (['ÇİM', 'KUM', 'SENTETİK', 'DİĞER'] as CanonicalSurface[]).forEach((surf) => {
      const key = `${surf}|${breed}`;
      const a = surfBreedAcc.get(key);
      const breedPrior = DEFAULT_SURFACE_BREED_PACE[breed][surf];
      const n = a?.speedN || 0;
      const avg = n > 0 ? (a!.speedSum + shrinkK * breedPrior) / (n + shrinkK) : breedPrior;
      const surfGen = bySurface.get(surf)!;
      const s800Avg =
        a && a.son800N > 0
          ? (a.son800Sum + 2 * (breedPrior - 0.13)) / (a.son800N + 2)
          : surfGen.avgSon800Per100m !== null
            ? Number((surfGen.avgSon800Per100m + (breed === 'Arap' ? 0.24 : -0.14)).toFixed(3))
            : null;
      const s600Avg =
        a && a.son600N > 0
          ? (a.son600Sum + 2 * estimateDerivedSon600Per100m(avg, s800Avg, 1400)) / (a.son600N + 2)
          : estimateDerivedSon600Per100m(avg, s800Avg, 1400);
      bySurfaceBreed.set(key, {
        cityKey: 'genel',
        cityLabel: 'Genel',
        surface: surf,
        breed,
        distBand: 'MID',
        distBandLabel: '1200–1600m',
        distBucket: 1400,
        avgSpeedPer100m: Number(avg.toFixed(3)),
        avgSon800Per100m: s800Avg ? Number(s800Avg.toFixed(3)) : null,
        avgSon600Per100m: Number(s600Avg.toFixed(3)),
        avgMarginSec: a && a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : surfGen.avgMarginSec,
        sampleCount: n,
        scopeLabel: buildScopeLabel('Genel', surf, breed, '1200–1600m'),
      });
    });
  });

  const byCitySurfaceBreed = new Map<string, HippodromeSurfaceBenchmark>();
  citySurfBreedAcc.forEach((a, key) => {
    const sbPrior = bySurfaceBreed.get(`${a.surface}|${a.breed}`)!;
    const avg = (a.speedSum + shrinkK * sbPrior.avgSpeedPer100m) / (a.speedN + shrinkK);
    const s800Avg =
      a.son800N >= 2
        ? (a.son800Sum + 2 * (sbPrior.avgSon800Per100m ?? avg - 0.13)) / (a.son800N + 2)
        : sbPrior.avgSon800Per100m;
    const s600Avg =
      a.son600N >= 2
        ? (a.son600Sum + 2 * (sbPrior.avgSon600Per100m ?? estimateDerivedSon600Per100m(avg, s800Avg, 1400))) /
          (a.son600N + 2)
        : estimateDerivedSon600Per100m(avg, s800Avg, 1400);
    byCitySurfaceBreed.set(key, {
      cityKey: a.cityKey,
      cityLabel: a.cityLabel,
      surface: a.surface,
      breed: a.breed,
      distBand: 'MID',
      distBandLabel: '1200–1600m',
      distBucket: 1400,
      avgSpeedPer100m: Number(avg.toFixed(3)),
      avgSon800Per100m: s800Avg ? Number(s800Avg.toFixed(3)) : null,
      avgSon600Per100m: Number(s600Avg.toFixed(3)),
      avgMarginSec: a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : sbPrior.avgMarginSec,
      sampleCount: a.speedN,
      scopeLabel: buildScopeLabel(a.cityLabel, a.surface, a.breed, '1200–1600m'),
    });
  });

  const byBreedBandCell = new Map<string, HippodromeSurfaceBenchmark>();
  breedBandAcc.forEach((a, key) => {
    const csbPrior =
      byCitySurfaceBreed.get(`${a.cityKey}|${a.surface}|${a.breed}`) ||
      bySurfaceBreed.get(`${a.surface}|${a.breed}`)!;
    const bandPriorSpeed = csbPrior.avgSpeedPer100m + ((a.distBucket - 1400) / 100) * 0.044;
    const avg = (a.speedSum + shrinkK * bandPriorSpeed) / (a.speedN + shrinkK);
    const s800Avg =
      a.son800N >= 2
        ? (a.son800Sum + 2 * (csbPrior.avgSon800Per100m ?? avg - 0.13)) / (a.son800N + 2)
        : csbPrior.avgSon800Per100m;
    const s600Avg =
      a.son600N >= 2
        ? (a.son600Sum + 2 * (csbPrior.avgSon600Per100m ?? estimateDerivedSon600Per100m(avg, s800Avg, a.distBucket))) /
          (a.son600N + 2)
        : estimateDerivedSon600Per100m(avg, s800Avg, a.distBucket);
    byBreedBandCell.set(key, {
      cityKey: a.cityKey,
      cityLabel: a.cityLabel,
      surface: a.surface,
      breed: a.breed,
      distBand: a.distBand,
      distBandLabel: a.distBandLabel,
      distBucket: a.distBucket,
      avgSpeedPer100m: Number(avg.toFixed(3)),
      avgSon800Per100m: s800Avg ? Number(s800Avg.toFixed(3)) : null,
      avgSon600Per100m: Number(s600Avg.toFixed(3)),
      avgMarginSec: a.marginN > 0 ? Number((a.marginSum / a.marginN).toFixed(2)) : csbPrior.avgMarginSec,
      sampleCount: a.speedN,
      scopeLabel: buildScopeLabel(a.cityLabel, a.surface, a.breed, a.distBandLabel),
    });
  });

  return {
    byBreedBandCell,
    byCitySurfaceBreed,
    bySurfaceBreed,
    byCell,
    byCitySurface,
    bySurface,
  };
}

export function lookupHippodromeBenchmark(
  index: HippodromeBenchmarkIndex,
  cityRaw: string,
  surfaceRaw: string,
  distanceMeters: number,
  breed: CanonicalBenchmarkBreed = 'Genel'
): HippodromeSurfaceBenchmark {
  const cityKey = normalizeHippodromeCityKey(cityRaw) || 'genel';
  const surface = canonicalSurfaceType(surfaceRaw);
  const distBucket = roundDistBucket(distanceMeters);
  const band = resolveDistanceBand(distanceMeters);
  const displayCity = (cityRaw || '').replace(/hipodromu/gi, '').trim() || 'Genel';

  if (breed !== 'Genel') {
    const exactBreedBand = index.byBreedBandCell?.get(`${cityKey}|${surface}|${breed}|${band.key}`);
    if (exactBreedBand) {
      const distAdj = ((distanceMeters - exactBreedBand.distBucket) / 100) * 0.044;
      const adjSpeed = Number((exactBreedBand.avgSpeedPer100m + distAdj).toFixed(3));
      return {
        ...exactBreedBand,
        distBucket,
        avgSpeedPer100m: adjSpeed,
      };
    }
    const csb = index.byCitySurfaceBreed?.get(`${cityKey}|${surface}|${breed}`);
    if (csb) {
      const adjSpeed = Number((csb.avgSpeedPer100m + ((distanceMeters - 1400) / 100) * 0.044).toFixed(3));
      return {
        ...csb,
        distBand: band.key,
        distBandLabel: band.label,
        distBucket,
        avgSpeedPer100m: adjSpeed,
        avgSon600Per100m: estimateDerivedSon600Per100m(adjSpeed, csb.avgSon800Per100m, distanceMeters),
        scopeLabel: buildScopeLabel(displayCity, surface, breed, band.label),
      };
    }
    const sb = index.bySurfaceBreed?.get(`${surface}|${breed}`);
    if (sb) {
      const adjSpeed = Number((sb.avgSpeedPer100m + ((distanceMeters - 1400) / 100) * 0.044).toFixed(3));
      return {
        ...sb,
        cityKey,
        cityLabel: displayCity,
        distBand: band.key,
        distBandLabel: band.label,
        distBucket,
        avgSpeedPer100m: adjSpeed,
        avgSon600Per100m: estimateDerivedSon600Per100m(adjSpeed, sb.avgSon800Per100m, distanceMeters),
        scopeLabel: buildScopeLabel(displayCity, surface, breed, band.label),
      };
    }
  }

  const cell = index.byCell.get(`${cityKey}|${surface}|${distBucket}`);
  if (cell) return cell;
  const cs = index.byCitySurface.get(`${cityKey}|${surface}`);
  if (cs) {
    const adjSpeed = Number((cs.avgSpeedPer100m + ((distBucket - 1400) / 100) * 0.044).toFixed(3));
    return {
      ...cs,
      distBand: band.key,
      distBandLabel: band.label,
      distBucket,
      avgSpeedPer100m: adjSpeed,
      avgSon600Per100m: estimateDerivedSon600Per100m(adjSpeed, cs.avgSon800Per100m, distanceMeters),
      scopeLabel: buildScopeLabel(cs.cityLabel, surface, breed, band.label),
    };
  }
  const national = index.bySurface.get(surface) || index.bySurface.get('DİĞER')!;
  const adjSpeed = Number((national.avgSpeedPer100m + ((distBucket - 1400) / 100) * 0.044).toFixed(3));
  return {
    ...national,
    breed,
    distBand: band.key,
    distBandLabel: band.label,
    distBucket,
    avgSpeedPer100m: adjSpeed,
    avgSon600Per100m: estimateDerivedSon600Per100m(adjSpeed, national.avgSon800Per100m, distanceMeters),
    scopeLabel: buildScopeLabel(displayCity, surface, breed, band.label),
  };
}

/**
 * Evaluate a past race's Fark, Geç Çıkış, Son 100 closing kick, Yarış Geneli S800 & Son 600
 * relative to the raced Hippodrome × Surface × Breed × Distance-Band standard.
 */
export function evaluatePastRaceAgainstHippodrome(
  pr: PastRace,
  benchmarks: HippodromeBenchmarkIndex,
  lateBreakCompRatio = 0.55,
  fallbackBreed: CanonicalBenchmarkBreed = 'Genel'
): PastRaceHippodromeEval {
  const dist = Math.max(800, pr.distance || 1400);
  const prBreed = canonicalBenchmarkBreed(`${pr.raceType || ''} ${pr.group || ''}`);
  const effectiveBreed = prBreed !== 'Genel' ? prBreed : fallbackBreed;
  const bench = lookupHippodromeBenchmark(benchmarks, pr.city, pr.surface, dist, effectiveBreed);

  const rawPace =
    pr.speedPer100m ||
    (pr.timeSeconds && dist >= 800 ? Number((pr.timeSeconds / (dist / 100)).toFixed(3)) : null);
  const marginSec =
    pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined
      ? pr.secondsBehindWinner
      : parseMarginToSeconds(pr.margin, pr.position);
  const lateBreakSec = pr.lateBreak ? parseMarginToSeconds(pr.lateBreak, 2) : 0;

  const gateCreditPer100 =
    lateBreakSec > 0
      ? clamp((lateBreakSec * lateBreakCompRatio) / (dist / 100), 0, 0.22)
      : 0;
  const effectivePacePer100m =
    rawPace !== null ? Number((rawPace - gateCreditPer100).toFixed(3)) : null;

  const s800 = parseRaceSon800RangeSec(pr.raceSon800 || pr.son800);
  const son800Per100m = s800.per100m;
  const son800VsHippoAvg =
    son800Per100m !== null && bench.avgSon800Per100m !== null
      ? Number((bench.avgSon800Per100m - son800Per100m).toFixed(3))
      : 0;

  let closing100PacePer100m: number | null = null;
  if (effectivePacePer100m !== null) {
    const finishTightnessCredit =
      pr.position === 1
        ? 0.08
        : marginSec <= 0.45
          ? 0.06
          : marginSec <= 1.1
            ? 0.02
            : -clamp((marginSec - 1.1) * 0.025, 0, 0.14);
    const lateBreakKickCredit =
      lateBreakSec > 0 && (pr.position <= 5 || marginSec <= 1.8)
        ? clamp(lateBreakSec * 0.09, 0.02, 0.16)
        : 0;
    const s800KickAdj =
      son800Per100m !== null && marginSec <= 1.25 && son800VsHippoAvg > 0
        ? clamp(son800VsHippoAvg * 0.35, 0, 0.12)
        : 0;
    closing100PacePer100m = Number(
      (effectivePacePer100m - finishTightnessCredit - lateBreakKickCredit - s800KickAdj).toFixed(3)
    );
  }

  let son600Per100m: number | null = null;
  if (closing100PacePer100m !== null && effectivePacePer100m !== null) {
    const base600 =
      son800Per100m !== null
        ? son800Per100m * 0.56 + closing100PacePer100m * 0.44
        : effectivePacePer100m * 0.45 + closing100PacePer100m * 0.55;
    son600Per100m = Number(clamp(base600, 4.7, 8.3).toFixed(3));
  }

  const speedVsHippoAvgSecPer100 =
    effectivePacePer100m !== null
      ? Number((bench.avgSpeedPer100m - effectivePacePer100m).toFixed(3))
      : 0;
  const closing100VsHippoAvg =
    closing100PacePer100m !== null
      ? Number((bench.avgSpeedPer100m - closing100PacePer100m).toFixed(3))
      : 0;
  const son600VsHippoAvg =
    son600Per100m !== null && bench.avgSon600Per100m !== null
      ? Number((bench.avgSon600Per100m - son600Per100m).toFixed(3))
      : 0;

  return {
    pacePer100m: rawPace,
    effectivePacePer100m,
    closing100PacePer100m,
    lateBreakSec,
    marginSec,
    son800Per100m,
    son600Per100m,
    benchmarkSpeedPer100m: bench.avgSpeedPer100m,
    benchmarkSon800Per100m: bench.avgSon800Per100m,
    benchmarkSon600Per100m: bench.avgSon600Per100m,
    benchmarkScopeLabel: bench.scopeLabel,
    speedVsHippoAvgSecPer100,
    closing100VsHippoAvg,
    son800VsHippoAvg,
    son600VsHippoAvg,
  };
}

/**
 * Aggregate a horse's Hippodrome × Surface × Breed × Distance-Band standardized performance
 * with explicit TWO-SIDED valuation: beats standard (+bonus) vs misses standard (-penalty).
 */
export function computeHorseHippodromeBenchmarkSummary(
  horse: Horse,
  race: Race,
  benchmarks: HippodromeBenchmarkIndex,
  weights: {
    lateBreakComp?: number;
    closing100Weight?: number;
    son800Weight?: number;
    hippoCity?: string;
  } = {}
): {
  combinedSignal: number; // -1.4..1.5 (two-sided!)
  avgSpeedDeltaPer100: number | null;
  avgClosing100Delta: number | null;
  avgSon800Delta: number | null;
  avgSon600Delta: number | null;
  todayStandard: HippodromeSurfaceBenchmark;
  isAboveStandard: boolean;
  lateBreakRecoveryCount: number;
  sampleCount: number;
} {
  const past = sortPastRacesNewestFirst(horse.pastRaces || []);
  const targetSurf = canonicalSurfaceType(race.surface);
  const horseBreed = canonicalBenchmarkBreed(
    `${horse.breed || ''} ${race.breed || ''} ${race.type || ''} ${race.groupInfo || ''}`,
    horse.age || ''
  );
  const todayBand = resolveDistanceBand(race.distanceMeters || 1400);
  const todayStandard = lookupHippodromeBenchmark(
    benchmarks,
    weights.hippoCity || past[0]?.city || '',
    race.surface,
    race.distanceMeters || 1400,
    horseBreed
  );
  const lateBreakComp = weights.lateBreakComp ?? 0.55;
  const closingW = weights.closing100Weight ?? 0.24;
  const son800W = weights.son800Weight ?? 0.18;

  const recencyW = [0.40, 0.26, 0.16, 0.10, 0.05, 0.03];
  let wSum = 0;
  let speedAcc = 0;
  let closingAcc = 0;
  let s800Acc = 0;
  let s800WAcc = 0;
  let s600Acc = 0;
  let s600WAcc = 0;
  let lateBreakRecoveryCount = 0;
  let sampleCount = 0;

  past.slice(0, 6).forEach((pr, idx) => {
    if (pr.position <= 0 || pr.position > 14) return;
    const ev = evaluatePastRaceAgainstHippodrome(pr, benchmarks, lateBreakComp, horseBreed);
    if (ev.effectivePacePer100m === null) return;

    const sameSurfMult = pr.surfaceType === targetSurf ? 1.30 : 0.80;
    const prBand = resolveDistanceBand(pr.distance || 1400);
    const sameBandMult = prBand.key === todayBand.key ? 1.15 : 0.90;
    const w = (recencyW[idx] || 0.03) * sameSurfMult * sameBandMult;
    sampleCount++;
    wSum += w;
    speedAcc += ev.speedVsHippoAvgSecPer100 * w;
    closingAcc += ev.closing100VsHippoAvg * w;
    if (ev.son800Per100m !== null) {
      s800Acc += ev.son800VsHippoAvg * w;
      s800WAcc += w;
    }
    if (ev.son600Per100m !== null && ev.benchmarkSon600Per100m !== null) {
      s600Acc += ev.son600VsHippoAvg * w;
      s600WAcc += w;
    }
    if (ev.lateBreakSec > 0 && (pr.position <= 5 || ev.marginSec <= 1.6)) {
      lateBreakRecoveryCount++;
    }
  });

  if (wSum <= 0 || sampleCount === 0) {
    return {
      combinedSignal: 0,
      avgSpeedDeltaPer100: null,
      avgClosing100Delta: null,
      avgSon800Delta: null,
      avgSon600Delta: null,
      todayStandard,
      isAboveStandard: false,
      lateBreakRecoveryCount: 0,
      sampleCount: 0,
    };
  }

  const avgSpeedDelta = speedAcc / wSum;
  const avgClosingDelta = closingAcc / wSum;
  const avgSon800Delta = s800WAcc > 0 ? s800Acc / s800WAcc : 0;
  const avgSon600Delta = s600WAcc > 0 ? s600Acc / s600WAcc : 0;

  // Strictly two-sided: faster than standard earns bonus; slower than standard incurs deduction
  const speedNorm = clamp(avgSpeedDelta / 0.13, -1.35, 1.30);
  const closingNorm = clamp(avgClosingDelta / 0.15, -1.15, 1.25);
  const s800Norm = s800WAcc > 0 ? clamp(avgSon800Delta / 0.15, -1.0, 1.05) : 0;
  const s600Norm = s600WAcc > 0 ? clamp(avgSon600Delta / 0.15, -1.05, 1.10) : 0;
  const recoveryNorm = clamp(lateBreakRecoveryCount * 0.20, 0, 0.45);

  const combinedSignal = clamp(
    speedNorm * 0.50 + closingNorm * closingW + s800Norm * son800W + s600Norm * 0.18 + recoveryNorm,
    -1.4,
    1.5
  );

  return {
    combinedSignal: Number(combinedSignal.toFixed(3)),
    avgSpeedDeltaPer100: Number(avgSpeedDelta.toFixed(3)),
    avgClosing100Delta: Number(avgClosingDelta.toFixed(3)),
    avgSon800Delta: s800WAcc > 0 ? Number(avgSon800Delta.toFixed(3)) : null,
    avgSon600Delta: s600WAcc > 0 ? Number(avgSon600Delta.toFixed(3)) : null,
    todayStandard,
    isAboveStandard: avgSpeedDelta >= 0.03 || (s600WAcc > 0 && avgSon600Delta >= 0.04),
    lateBreakRecoveryCount,
    sampleCount,
  };
}

export type PostLayoffCycleTag =
  | 'DINCLIK_UZMANI'
  | 'POST_45_2ND'
  | 'POST_45_3RD'
  | 'POST_45_PEAK_WINNER'
  | 'POST_30_2ND'
  | 'POST_30_3RD'
  | 'POST_30_WINNER'
  | 'LAYOFF_RETURN'
  | 'NONE';

export interface PostMonthLayoffState {
  daysBeforeToday: number;
  layoffDays: number;
  stepIndexAfterMonthBreak: number; // -1 none, 0 returning today, 1 = 2nd run back, 2 = 3rd run back, 3 = 4th+
  wonAfterMonthBreak: boolean;
  progressiveImprovementAfterBreak: boolean;
  hadTop5OrCloseAfterBreak?: boolean;
  inFirstThreePostBreak?: boolean;
  runsAfterMonthBreak: number;
  label: string;
  is45PlusLayoff?: boolean;
  is60PlusLayoff?: boolean;
  isDinclikSpecialist?: boolean;
  cyclePatternTag?: PostLayoffCycleTag;
  layoffCycleStrength?: number; // 0..1.75 unified post-layoff & dinçlik cycle signal
  historicalDinclikWins45?: number;
  historicalDinclikWins60?: number;
  historicalDinclikTop2_45?: number;
  failed60PlusReturns?: number;
  longLayoffRiskLevel?: 'DINCLIK_PROVEN' | 'UNPROVEN_60D' | 'FAILED_60D' | 'NONE';
  historicalPost45Break2nd3rdWins?: number;
  historicalPost45Break2nd3rdTop4s?: number;
  historicalPost30Break2nd3rdWins?: number;
}

function normalizeTrAsciiTokens(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .replace(/İ/g, 'I')
    .replace(/I/g, 'i')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .toLowerCase()
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/ı/g, 'i')
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/**
 * Matches abbreviated Turkish racing jockey names like "H.KARATAŞ" or "A.KURŞUN"
 * against full/partial gallop rider names like "Akın Kurşun" or "HALİS KARATAŞ".
 */
export function doesJockeyNameMatch(raceJockey?: string, workJockey?: string): boolean {
  const raceTokens = normalizeTrAsciiTokens(raceJockey);
  const workTokens = normalizeTrAsciiTokens(workJockey);
  if (raceTokens.length === 0 || workTokens.length === 0) return false;

  const ignoreTokens = new Set(['ap', 'apr', 'apranti', 'jokey', 'idman', 'jokeyi', 'seyis']);
  const rClean = raceTokens.filter((t) => !ignoreTokens.has(t));
  const wClean = workTokens.filter((t) => !ignoreTokens.has(t));
  if (rClean.length === 0 || wClean.length === 0) return false;

  const rLast = rClean[rClean.length - 1];
  const wLast = wClean[wClean.length - 1];
  if (rLast.length < 3 || wLast.length < 3) return false;
  if (rLast !== wLast && !rLast.startsWith(wLast) && !wLast.startsWith(rLast)) return false;

  if (rClean.length >= 2 && wClean.length >= 2) {
    return rClean[0][0] === wClean[0][0];
  }
  return true;
}

export interface WorkJockeyGallopEvaluation {
  preRaceWorked: boolean;
  matched: boolean;
  matchCount: number;
  sharpMatchCount: number;
  latestWorkMatched: boolean;
  latestWorkDate: string | null;
  daysSinceLatestWork: number | null;
  signal: number; // 0..1.05
  label: string | null;
}

export interface PreRaceGallopFilterResult {
  preRaceGallops: GallopRecord[];
  latestPreRaceDate: string | null;
  daysSinceLatestWork: number | null;
  hasPreRaceWork: boolean;
}

/**
 * Filter gallops strictly to workouts completed BEFORE the target race (never post-race),
 * within the prep window [0..maxDaysWindow] days prior to race day, and AFTER the horse's
 * previous race when that previous race occurred inside the prep window.
 */
export function filterPreRaceGallops(
  horse: Horse,
  targetDateYmdOrDot?: string,
  maxDaysWindow = 24
): PreRaceGallopFilterResult {
  const gallops = horse.gallops || [];
  if (gallops.length === 0) {
    return {
      preRaceGallops: [],
      latestPreRaceDate: null,
      daysSinceLatestWork: null,
      hasPreRaceWork: false,
    };
  }

  const refDayMs =
    (targetDateYmdOrDot ? parseCalendarDateUtcMs(targetDateYmdOrDot) : 0) ||
    toUtcDayMidnight(Date.now());

  const pastSorted = sortPastRacesNewestFirst(horse.pastRaces || []);
  let lastPriorRaceDayMs = 0;
  for (const pr of pastSorted) {
    const prDay = parseCalendarDateUtcMs(pr.date) || toUtcDayMidnight(pr.dateTimestamp);
    if (prDay > 0 && prDay < refDayMs) {
      lastPriorRaceDayMs = prDay;
      break;
    }
  }

  const withDates = gallops
    .map((g) => {
      const gDayMs = parseCalendarDateUtcMs(g.date) || toUtcDayMidnight(g.dateTimestamp);
      return { g, gDayMs };
    })
    .filter(({ gDayMs }) => {
      if (gDayMs <= 0) return false;
      const diffDays = Math.round((refDayMs - gDayMs) / 86400_000);
      // Strictly reject workouts recorded AFTER the race day or stale beyond maxDaysWindow
      if (diffDays < 0 || diffDays > maxDaysWindow) return false;
      // If horse raced recently inside the window, ignore workouts done BEFORE that previous race
      if (lastPriorRaceDayMs > 0) {
        const lastRaceAge = Math.round((refDayMs - lastPriorRaceDayMs) / 86400_000);
        if (lastRaceAge <= maxDaysWindow && gDayMs <= lastPriorRaceDayMs) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => b.gDayMs - a.gDayMs);

  const preRaceGallops = withDates.map((x) => x.g);
  const latestDays =
    withDates.length > 0 ? Math.max(0, Math.round((refDayMs - withDates[0].gDayMs) / 86400_000)) : null;

  return {
    preRaceGallops,
    latestPreRaceDate: preRaceGallops[0]?.date || null,
    daysSinceLatestWork: latestDays,
    hasPreRaceWork: preRaceGallops.length > 0,
  };
}

export function evaluateWorkJockeyGallopSignal(
  horse: Horse,
  targetDateYmdOrDot?: string
): WorkJockeyGallopEvaluation {
  const { preRaceGallops, latestPreRaceDate, daysSinceLatestWork, hasPreRaceWork } =
    filterPreRaceGallops(horse, targetDateYmdOrDot, 24);

  if (!hasPreRaceWork) {
    return {
      preRaceWorked: false,
      matched: false,
      matchCount: 0,
      sharpMatchCount: 0,
      latestWorkMatched: false,
      latestWorkDate: null,
      daysSinceLatestWork: null,
      signal: 0,
      label: null,
    };
  }

  if (!horse.jockey) {
    return {
      preRaceWorked: true,
      matched: false,
      matchCount: 0,
      sharpMatchCount: 0,
      latestWorkMatched: false,
      latestWorkDate: latestPreRaceDate,
      daysSinceLatestWork,
      signal: 0,
      label: null,
    };
  }

  const matchedWorks = preRaceGallops.filter((g) => doesJockeyNameMatch(horse.jockey, g.jockey));
  if (matchedWorks.length === 0) {
    return {
      preRaceWorked: true,
      matched: false,
      matchCount: 0,
      sharpMatchCount: 0,
      latestWorkMatched: false,
      latestWorkDate: latestPreRaceDate,
      daysSinceLatestWork,
      signal: 0,
      label: null,
    };
  }

  const latestWorkMatched = doesJockeyNameMatch(horse.jockey, preRaceGallops[0]?.jockey);
  const sharpMatchCount = matchedWorks.filter((g) => /ç|r/i.test(g.status || '')).length;

  // Binary/plateau readiness + race jockey match:
  // NO volume stacking for doing 5+ workouts, NO heavy clock-time dominance.
  const sig = latestWorkMatched ? 0.96 : 0.70;

  return {
    preRaceWorked: true,
    matched: true,
    matchCount: matchedWorks.length,
    sharpMatchCount,
    latestWorkMatched,
    latestWorkDate: latestPreRaceDate,
    daysSinceLatestWork,
    signal: Number(sig.toFixed(3)),
    label: latestWorkMatched
      ? 'İdman jokeyi yarışa da biniyor (son idman)'
      : 'İdman jokeyi yarışa da biniyor',
  };
}

/**
 * Track 1+ Month (>= 30 days) & 45+ Day layoff cycles, progressive step-up across
 * 2nd / 3rd races after seeing a comeback race, and career-wide "Dinçlik Uzmanı"
 * (fresh off >=45d break winner/top-2) pattern detection strictly prior to target race.
 */
export function evaluatePostMonthLayoffState(
  horse: Horse,
  targetDateYmdOrDot?: string,
  excludeRaceCode?: string
): PostMonthLayoffState {
  const past = filterPastRacesBeforeRace(horse.pastRaces || [], targetDateYmdOrDot, excludeRaceCode);
  const { daysToTargetRace, gapsBeforeEachStart } = computePastRaceGaps(past, targetDateYmdOrDot);
  const effectiveTodayGap =
    daysToTargetRace !== null && daysToTargetRace >= 0
      ? daysToTargetRace
      : horse.daysSinceLastRace || 0;

  // Scan ENTIRE chronological history for proven career dinçlik & 2nd/3rd post-layoff patterns
  let historicalDinclikWins45 = 0;
  let historicalDinclikWins60 = 0;
  let historicalDinclikTop2_45 = 0;
  let historicalDinclikTop2_60 = 0;
  let historicalDinclikTop3_30 = 0;
  let failed60PlusReturns = 0;
  let historicalPost45Break2nd3rdWins = 0;
  let historicalPost45Break2nd3rdTop4s = 0;
  let historicalPost30Break2nd3rdWins = 0;

  for (let i = 0; i < gapsBeforeEachStart.length; i++) {
    const g = gapsBeforeEachStart[i];
    if (g === null || g < 30) continue;
    const comebackPos = past[i]?.position || 0;
    const is45Plus = g >= 45;
    const is60Plus = g >= 60;

    if (is45Plus) {
      if (comebackPos === 1) historicalDinclikWins45++;
      if (comebackPos >= 1 && comebackPos <= 2) historicalDinclikTop2_45++;
    }
    if (is60Plus) {
      if (comebackPos === 1) historicalDinclikWins60++;
      if (comebackPos >= 1 && comebackPos <= 2) historicalDinclikTop2_60++;
      if (comebackPos === 0 || comebackPos > 3) failed60PlusReturns++;
    }
    if (comebackPos >= 1 && comebackPos <= 3) {
      historicalDinclikTop3_30++;
    }

    // Check 2nd start back (i - 1) and 3rd start back (i - 2)
    for (const stepOffset of [1, 2]) {
      const subIdx = i - stepOffset;
      if (subIdx < 0) continue;
      const subRace = past[subIdx];
      const gapStep = gapsBeforeEachStart[subIdx];
      // Ensure horse didn't take another >=45d break before reaching 2nd/3rd start
      if (gapStep !== null && gapStep >= 45) break;
      if (subRace.position === 1) {
        if (is45Plus) historicalPost45Break2nd3rdWins++;
        else historicalPost30Break2nd3rdWins++;
      }
      const steppedUp =
        (subRace.position >= 1 && subRace.position <= 4) ||
        (subRace.position > 0 && comebackPos > 0 && subRace.position <= comebackPos - 2);
      if (is45Plus && steppedUp) {
        historicalPost45Break2nd3rdTop4s++;
      }
    }
  }

  // Case 0: Horse itself is returning today from a >= 30 day layoff (1st run back)
  if (effectiveTodayGap >= 30) {
    const is45Plus = effectiveTodayGap >= 45;
    const is60Plus = effectiveTodayGap >= 60;
    const preBreak = past[0];
    const preBreakCloseOrTop5 = Boolean(
      preBreak &&
        preBreak.position > 0 &&
        (preBreak.position <= 5 ||
          (preBreak.secondsBehindWinner !== null &&
            preBreak.secondsBehindWinner !== undefined &&
            preBreak.secondsBehindWinner <= 1.85))
    );
    // Strict Dinçlik gate for 60+ day absence (possible injury/treatment/withdrawal):
    // Requires genuine WIN off a >=45/60d break (or repeated Top-2s off 60+d), NOT a soft 30-45d place.
    const isDinclikSpecialist = is60Plus
      ? historicalDinclikWins60 >= 1 || historicalDinclikWins45 >= 1 || historicalDinclikTop2_60 >= 2
      : historicalDinclikWins45 >= 1 ||
        historicalDinclikTop2_45 >= 2 ||
        (is45Plus && historicalDinclikTop2_45 >= 1) ||
        historicalDinclikTop3_30 >= 2;

    const longLayoffRiskLevel: PostMonthLayoffState['longLayoffRiskLevel'] = is60Plus
      ? isDinclikSpecialist
        ? 'DINCLIK_PROVEN'
        : failed60PlusReturns > 0
          ? 'FAILED_60D'
          : 'UNPROVEN_60D'
      : 'NONE';

    const dinclikStrength = isDinclikSpecialist
      ? Number(
          clamp(
            (is45Plus ? 1.15 : 0.85) +
              (historicalDinclikWins60 >= 1 ? 0.40 : historicalDinclikWins45 >= 1 ? 0.35 : 0.12) +
              Math.min(0.25, Math.max(0, historicalDinclikTop2_45 - 1) * 0.14),
            0.85,
            1.65
          ).toFixed(3)
        )
      : 0;

    return {
      daysBeforeToday: effectiveTodayGap,
      layoffDays: effectiveTodayGap,
      stepIndexAfterMonthBreak: 0,
      wonAfterMonthBreak: false,
      progressiveImprovementAfterBreak: false,
      hadTop5OrCloseAfterBreak: preBreakCloseOrTop5,
      inFirstThreePostBreak: true,
      runsAfterMonthBreak: 0,
      is45PlusLayoff: is45Plus,
      is60PlusLayoff: is60Plus,
      isDinclikSpecialist,
      cyclePatternTag: isDinclikSpecialist ? 'DINCLIK_UZMANI' : 'LAYOFF_RETURN',
      layoffCycleStrength: dinclikStrength,
      historicalDinclikWins45,
      historicalDinclikWins60,
      historicalDinclikTop2_45,
      failed60PlusReturns,
      longLayoffRiskLevel,
      historicalPost45Break2nd3rdWins,
      historicalPost45Break2nd3rdTop4s,
      historicalPost30Break2nd3rdWins,
      label: isDinclikSpecialist
        ? `Dinçlik Uzmanı (${effectiveTodayGap}g Ara)`
        : is60Plus
          ? failed60PlusReturns > 0
            ? `${effectiveTodayGap}g Uzun Ara (Dinçlikte Başarısız)`
            : `${effectiveTodayGap}g Uzun Ara (Dinçlik Galibiyeti Yok)`
          : `${effectiveTodayGap}g (1+ Ay) Ara Dönüşü`,
    };
  }

  // Scan up to 4 most recent starts for a >= 30 day gap (preferring >= 45d break inside window if present)
  let breakIdx = -1;
  let breakDays = 0;
  for (let i = 0; i < Math.min(4, gapsBeforeEachStart.length); i++) {
    const g = gapsBeforeEachStart[i];
    if (g !== null && g >= 45) {
      breakIdx = i;
      breakDays = g;
      break;
    }
  }
  if (breakIdx < 0) {
    for (let i = 0; i < Math.min(4, gapsBeforeEachStart.length); i++) {
      const g = gapsBeforeEachStart[i];
      if (g !== null && g >= 30) {
        breakIdx = i;
        breakDays = g;
        break;
      }
    }
  }

  if (breakIdx < 0) {
    return {
      daysBeforeToday: effectiveTodayGap,
      layoffDays: 0,
      stepIndexAfterMonthBreak: -1,
      wonAfterMonthBreak: false,
      progressiveImprovementAfterBreak: false,
      hadTop5OrCloseAfterBreak: false,
      inFirstThreePostBreak: false,
      runsAfterMonthBreak: 0,
      is45PlusLayoff: false,
      is60PlusLayoff: false,
      isDinclikSpecialist: false,
      cyclePatternTag: 'NONE',
      layoffCycleStrength: 0,
      historicalDinclikWins45,
      historicalDinclikWins60,
      historicalDinclikTop2_45,
      failed60PlusReturns,
      longLayoffRiskLevel: 'NONE',
      historicalPost45Break2nd3rdWins,
      historicalPost45Break2nd3rdTop4s,
      historicalPost30Break2nd3rdWins,
      label: 'Standart Aralık',
    };
  }

  // runsAfterMonthBreak = how many races the horse has ALREADY completed since (and including) the comeback race
  // breakIdx === 0 -> completed 1 race since break (today is 2nd race back -> stepIndex = 1)
  // breakIdx === 1 -> completed 2 races since break (today is 3rd race back -> stepIndex = 2)
  // breakIdx >= 2 -> completed 3+ races since break (today is 4th+ race back -> stepIndex = 3)
  const is45Plus = breakDays >= 45;
  const runsAfterMonthBreak = breakIdx + 1;
  const stepIndexAfterMonthBreak = clamp(runsAfterMonthBreak, 1, 3);
  const postBreakStarts = past.slice(0, runsAfterMonthBreak); // newest -> comeback

  const wonAfterMonthBreak = postBreakStarts.some((r) => r.position === 1);
  const wonInPeak2nd3rd = postBreakStarts
    .slice(0, Math.max(1, postBreakStarts.length - 1))
    .some((r) => r.position === 1);
  const hadTop4AfterBreak = postBreakStarts.some((r) => r.position >= 1 && r.position <= 4);
  const hadTop5OrCloseAfterBreak = postBreakStarts.some(
    (r) =>
      r.position > 0 &&
      (r.position <= 5 ||
        (r.secondsBehindWinner !== null &&
          r.secondsBehindWinner !== undefined &&
          r.secondsBehindWinner <= 1.85))
  );
  const comebackRace = postBreakStarts[postBreakStarts.length - 1];
  const latestRace = postBreakStarts[0];

  const progressiveImprovementAfterBreak =
    postBreakStarts.length >= 2
      ? (latestRace.position > 0 &&
          comebackRace.position > 0 &&
          latestRace.position <= comebackRace.position) ||
        latestRace.position <= 5 ||
        (latestRace.secondsBehindWinner !== null &&
          latestRace.secondsBehindWinner !== undefined &&
          latestRace.secondsBehindWinner <= 1.85)
      : latestRace.position > 0 &&
        (latestRace.position <= 5 ||
          (latestRace.secondsBehindWinner !== null &&
            latestRace.secondsBehindWinner !== undefined &&
            latestRace.secondsBehindWinner <= 1.85));

  const careerPostBreakProven =
    historicalPost45Break2nd3rdWins > 0 ||
    historicalPost45Break2nd3rdTop4s > 0 ||
    historicalPost30Break2nd3rdWins > 0;

  // Compute strong post-layoff cycle strength (heaviest for >=45g 2nd/3rd start & post-break winner!)
  let cyclePatternTag: PostLayoffCycleTag = 'NONE';
  let cycleStrength = 0;

  if (is45Plus) {
    if (stepIndexAfterMonthBreak === 1) {
      // 2nd start after >=45g break (comeback saw race — whether poor or Top-4!)
      cyclePatternTag = 'POST_45_2ND';
      cycleStrength =
        1.18 +
        (hadTop4AfterBreak || hadTop5OrCloseAfterBreak ? 0.22 : 0.06) +
        (wonAfterMonthBreak ? 0.15 : 0) +
        (careerPostBreakProven ? 0.16 : 0);
    } else if (stepIndexAfterMonthBreak === 2) {
      // 3rd start after >=45g break (peak window!)
      cyclePatternTag = wonAfterMonthBreak ? 'POST_45_PEAK_WINNER' : 'POST_45_3RD';
      cycleStrength =
        1.36 +
        (wonAfterMonthBreak ? 0.28 : hadTop4AfterBreak || progressiveImprovementAfterBreak ? 0.20 : 0.08) +
        (careerPostBreakProven ? 0.14 : 0);
    } else {
      // 4th start back after >=45g break: strong carry-forward if won during 2nd/3rd race or keeps stepping up!
      if (wonInPeak2nd3rd || wonAfterMonthBreak) {
        cyclePatternTag = 'POST_45_PEAK_WINNER';
        cycleStrength =
          1.24 +
          (latestRace.position === 1 ? 0.22 : 0.06) +
          (careerPostBreakProven ? 0.12 : 0);
      } else if (progressiveImprovementAfterBreak || hadTop4AfterBreak) {
        cyclePatternTag = 'POST_45_3RD';
        cycleStrength = 0.62 + (careerPostBreakProven ? 0.12 : 0);
      } else {
        cyclePatternTag = 'NONE';
        cycleStrength = 0.22;
      }
    }
  } else {
    // 30..44 day layoff cycle (moderate boost)
    if (stepIndexAfterMonthBreak === 1) {
      cyclePatternTag = 'POST_30_2ND';
      cycleStrength =
        0.74 + (hadTop4AfterBreak || hadTop5OrCloseAfterBreak ? 0.18 : 0.04) + (careerPostBreakProven ? 0.12 : 0);
    } else if (stepIndexAfterMonthBreak === 2) {
      cyclePatternTag = wonAfterMonthBreak ? 'POST_30_WINNER' : 'POST_30_3RD';
      cycleStrength =
        0.92 +
        (wonAfterMonthBreak ? 0.22 : progressiveImprovementAfterBreak ? 0.14 : 0.05) +
        (careerPostBreakProven ? 0.12 : 0);
    } else if (wonAfterMonthBreak) {
      cyclePatternTag = 'POST_30_WINNER';
      cycleStrength = 0.88 + (careerPostBreakProven ? 0.10 : 0);
    } else {
      cycleStrength = progressiveImprovementAfterBreak ? 0.36 : 0.18;
    }
  }

  // Only stay fully active if layoff recovery cadence to today is reasonable (<= 38 days)
  if (effectiveTodayGap > 38) {
    cycleStrength *= 0.45;
  }

  const label = is45Plus
    ? wonAfterMonthBreak
      ? `45+ Gün Ara Sonrası Kazandı (${runsAfterMonthBreak + 1}. Koşu)`
      : stepIndexAfterMonthBreak === 1
        ? `45+ Gün Ara · 2. Koşu${hadTop4AfterBreak ? ' (İlk-4)' : hadTop5OrCloseAfterBreak ? ' (Yakın)' : ''}`
        : stepIndexAfterMonthBreak === 2
          ? `45+ Gün Ara · 3. Koşu (Zirve)`
          : `45+ Gün Ara · ${runsAfterMonthBreak + 1}. Koşu`
    : wonAfterMonthBreak
      ? `1. Ay Sonrası Kazandı (${runsAfterMonthBreak + 1}. Koşu)`
      : stepIndexAfterMonthBreak === 1
        ? `1. Ay Sonrası 2. Koşu${hadTop5OrCloseAfterBreak ? ' (İlk-5/Yakın)' : ''}`
        : stepIndexAfterMonthBreak === 2
          ? `1. Ay Sonrası 3. Koşu${hadTop5OrCloseAfterBreak ? ' (İlk-5/Yakın)' : ''}`
          : `1. Ay Sonrası 4. Koşu`;

  return {
    daysBeforeToday: effectiveTodayGap,
    layoffDays: breakDays,
    stepIndexAfterMonthBreak,
    wonAfterMonthBreak,
    progressiveImprovementAfterBreak,
    hadTop5OrCloseAfterBreak,
    inFirstThreePostBreak: stepIndexAfterMonthBreak >= 0 && stepIndexAfterMonthBreak <= 2,
    runsAfterMonthBreak,
    is45PlusLayoff: is45Plus,
    is60PlusLayoff: false,
    isDinclikSpecialist: false,
    cyclePatternTag,
    layoffCycleStrength: Number(clamp(cycleStrength, 0, 1.75).toFixed(3)),
    historicalDinclikWins45,
    historicalDinclikWins60,
    historicalDinclikTop2_45,
    failed60PlusReturns,
    longLayoffRiskLevel: 'NONE',
    historicalPost45Break2nd3rdWins,
    historicalPost45Break2nd3rdTop4s,
    historicalPost30Break2nd3rdWins,
    label,
  };
}

export interface FormTrajectoryProfile {
  slope: number;
  score: number; // -1..+1
  label: 'Güçlü Yükseliş' | 'Yükselen Form' | 'Dengeli' | 'Düşüş Eğilimi' | 'Belirgin Gerileme';
  analyzedCount: number;
  equipmentChangeNote: string | null;
  recentAvgPos: number | null;
  baselineAvgPos: number | null;
}

/**
 * Analyze up to 20 past starts (newest-first, with SON6 fallback when un-enriched)
 * to measure genuine form rise vs. decline, finish-margin tightening, speed slope,
 * and equipment changes without touching any market/AGF variables.
 */
export function computeFormTrajectoryProfile(
  horse: Horse,
  targetDateYmdOrDot?: string
): FormTrajectoryProfile {
  const past = filterPastRacesBeforeRace(horse.pastRaces || [], targetDateYmdOrDot).slice(0, 20);
  const validPast = past.filter((p) => p.position > 0 && p.position <= 18);

  const equipDiff =
    past.length > 0 && past[0].equipment
      ? diffEquipment(horse.equipment, past[0].equipment)
      : { tokens: [], added: [], removed: [], changed: false };
  const equipmentChangeNote = equipDiff.changed
    ? [
        ...equipDiff.added.map((t) => `+${t}`),
        ...equipDiff.removed.map((t) => `-${t}`),
      ].join(' ')
    : null;

  if (validPast.length >= 2) {
    const recentSlice = validPast.slice(0, Math.min(3, validPast.length));
    const baselineSlice =
      validPast.length >= 4 ? validPast.slice(3, 20) : validPast.slice(1, 20);
    const recentAvgPos =
      recentSlice.reduce((s, r) => s + r.position, 0) / recentSlice.length;
    const baselineAvgPos =
      baselineSlice.reduce((s, r) => s + r.position, 0) / baselineSlice.length;

    // Position delta: positive means recent finishes are BETTER (smaller rank number) than baseline
    const posImprovement = baselineAvgPos - recentAvgPos;

    // Step-by-step recent 3 direction: p[2] -> p[1] -> p[0]
    let stepSlope = 0;
    if (validPast.length >= 3) {
      stepSlope = (validPast[2].position - validPast[0].position) * 0.5 +
        (validPast[1].position - validPast[0].position) * 0.5;
    } else {
      stepSlope = validPast[1].position - validPast[0].position;
    }

    // Margin tightening across recent starts (seconds behind winner)
    const margins = validPast
      .slice(0, 6)
      .map((r) =>
        r.secondsBehindWinner !== null && r.secondsBehindWinner !== undefined
          ? r.secondsBehindWinner
          : parseMarginToSeconds(r.margin, r.position)
      );
    let marginTrend = 0;
    if (margins.length >= 2) {
      const recentMargin = margins[0];
      const priorAvgMargin =
        margins.slice(1).reduce((a, b) => a + b, 0) / (margins.length - 1);
      marginTrend = clamp((priorAvgMargin - recentMargin) / 1.4, -0.65, 0.65);
    }

    // Pace improvement across recent starts (smaller s/100m = faster)
    const validPaces = validPast
      .slice(0, 8)
      .map((r) =>
        r.speedPer100m && r.speedPer100m >= 5.0 && r.speedPer100m <= 9.0
          ? r.speedPer100m - ((r.distance - 1400) / 100) * 0.044
          : null
      )
      .filter((v): v is number => v !== null);
    let paceTrend = 0;
    if (validPaces.length >= 2) {
      const recentPace = validPaces[0];
      const priorPace =
        validPaces.slice(1).reduce((a, b) => a + b, 0) / (validPaces.length - 1);
      paceTrend = clamp((priorPace - recentPace) / 0.16, -0.55, 0.55);
    }

    // Close recent run credit (e.g. 2nd/3rd/4th within <= 0.7s)
    const latest = validPast[0];
    const latestMargin = margins[0] ?? 2.0;
    const tightFinishBoost =
      latest.position === 1
        ? 0.22
        : latest.position <= 4 && latestMargin <= 0.75
          ? 0.18
          : 0;
    const equipBoost = equipDiff.changed ? 0.1 : 0;

    // Detect sharp multi-race fade (e.g. won or placed 4+ starts ago, now finishing 5th-9th by widening margins)
    const sustainedFadePenalty =
      validPast.length >= 3 &&
      validPast[0].position >= 5 &&
      validPast[0].position > validPast[1].position &&
      validPast[1].position >= validPast[2].position &&
      latestMargin >= 1.25
        ? -0.28
        : 0;

    const rawSlope =
      posImprovement * 0.28 +
      stepSlope * 0.34 +
      marginTrend * 0.7 +
      paceTrend * 0.65 +
      tightFinishBoost +
      equipBoost +
      sustainedFadePenalty;

    const score = Number(clamp(rawSlope / 2.2, -1, 1).toFixed(3));
    const label: FormTrajectoryProfile['label'] =
      score >= 0.45
        ? 'Güçlü Yükseliş'
        : score >= 0.16
          ? 'Yükselen Form'
          : score <= -0.42
            ? 'Belirgin Gerileme'
            : score <= -0.15
              ? 'Düşüş Eğilimi'
              : 'Dengeli';

    return {
      slope: Number(clamp(rawSlope, -3, 3).toFixed(3)),
      score,
      label,
      analyzedCount: validPast.length,
      equipmentChangeNote,
      recentAvgPos: Number(recentAvgPos.toFixed(1)),
      baselineAvgPos: Number(baselineAvgPos.toFixed(1)),
    };
  }

  // Fallback to SON6 chronological sequence when full pastRaces not yet fetched
  const son6Matches = (horse.lastSixClean || horse.lastSix || '').match(/[0-9]/g) || [];
  const positions = son6Matches
    .map((d) => parseInt(d, 10))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 9);
  if (positions.length >= 2) {
    // SON6 is oldest -> newest
    const newest = positions[positions.length - 1];
    const prev = positions[positions.length - 2];
    const older = positions.length >= 3 ? positions[positions.length - 3] : prev;
    const oldestAvg =
      positions.slice(0, Math.max(1, positions.length - 2)).reduce((a, b) => a + b, 0) /
      Math.max(1, positions.length - 2);
    const recentAvg = (newest + prev) / 2;
    const seqDelta = (older - newest) * 0.35 + (prev - newest) * 0.4 + (oldestAvg - recentAvg) * 0.35;
    const score = Number(clamp(seqDelta / 2.4, -0.85, 0.85).toFixed(3));
    const label: FormTrajectoryProfile['label'] =
      score >= 0.42
        ? 'Güçlü Yükseliş'
        : score >= 0.16
          ? 'Yükselen Form'
          : score <= -0.42
            ? 'Belirgin Gerileme'
            : score <= -0.16
              ? 'Düşüş Eğilimi'
              : 'Dengeli';
    return {
      slope: Number(clamp(seqDelta, -2.4, 2.4).toFixed(3)),
      score,
      label,
      analyzedCount: positions.length,
      equipmentChangeNote,
      recentAvgPos: Number(recentAvg.toFixed(1)),
      baselineAvgPos: Number(oldestAvg.toFixed(1)),
    };
  }

  return {
    slope: 0,
    score: 0,
    label: 'Dengeli',
    analyzedCount: validPast.length,
    equipmentChangeNote,
    recentAvgPos: null,
    baselineAvgPos: null,
  };
}

export interface RaceCalendarProfile {
  daysSinceLast: number;
  recentGaps: number[];
  startsLast30d: number;
  startsLast60d: number;
  consistencyMatchesOptimalGap: boolean;
  optimalGapWindowDays: [number, number] | null;
  overworkedRisk: boolean;
  cadenceTag:
    | 'Taze Dinlenmiş'
    | 'İdeal Döngü'
    | 'Hedef Yarış (2./3. Koşu)'
    | 'Dinçlik Penceresi'
    | 'Sık Yarış Riski'
    | 'Uzun Ara Dönüşü'
    | 'İlk Start / Veri Az';
  readinessScore: number; // 0..100 pure fundamental calendar readiness
  summary: string;
}

/**
 * Purely fundamental racing calendar analyzer (zero AGF/Ganyan):
 * Evaluates exact race spacing cadence, 30d/60d workload density, winning-gap repeatability,
 * and post-layoff prep step timing.
 */
export function evaluateRaceCalendarProfile(
  horse: Horse,
  targetDateYmdOrDot?: string,
  excludeRaceCode?: string
): RaceCalendarProfile {
  const past = filterPastRacesBeforeRace(horse.pastRaces || [], targetDateYmdOrDot, excludeRaceCode);
  const { daysToTargetRace, gapsBeforeEachStart } = computePastRaceGaps(past, targetDateYmdOrDot);
  const daysSinceLast =
    daysToTargetRace !== null && daysToTargetRace >= 0
      ? daysToTargetRace
      : Math.max(0, horse.daysSinceLastRace || 0);

  const recentGaps = gapsBeforeEachStart
    .slice(0, 5)
    .filter((g): g is number => typeof g === 'number' && g >= 0);

  let startsLast30d = 0;
  let startsLast60d = 0;
  if (targetDateYmdOrDot && past.length > 0) {
    for (const pr of past) {
      const d = calendarDaysBetween(targetDateYmdOrDot, pr.date || pr.dateTimestamp);
      if (d === null) continue;
      if (d <= 30) startsLast30d++;
      if (d <= 60) startsLast60d++;
    }
  } else if (past.length > 0 && daysSinceLast > 0) {
    let acc = daysSinceLast;
    if (acc <= 30) startsLast30d++;
    if (acc <= 60) startsLast60d++;
    for (const g of gapsBeforeEachStart) {
      if (g === null) break;
      acc += g;
      if (acc <= 30) startsLast30d++;
      if (acc <= 60) startsLast60d++;
    }
  }

  // Find historical gaps preceding Top-2 finishes
  const winningGaps: number[] = [];
  for (let i = 0; i < past.length; i++) {
    const gap = gapsBeforeEachStart[i];
    if (gap !== null && gap >= 4 && gap <= 90 && past[i].position >= 1 && past[i].position <= 2) {
      winningGaps.push(gap);
    }
  }
  let optimalGapWindowDays: [number, number] | null = null;
  let consistencyMatchesOptimalGap = false;
  if (winningGaps.length > 0 && daysSinceLast > 0) {
    const minW = Math.min(...winningGaps);
    const maxW = Math.max(...winningGaps);
    const avgW = Math.round(winningGaps.reduce((a, b) => a + b, 0) / winningGaps.length);
    optimalGapWindowDays = [Math.max(5, Math.min(minW, avgW - 4)), Math.max(maxW, avgW + 4)];
    consistencyMatchesOptimalGap = winningGaps.some((wg) => Math.abs(wg - daysSinceLast) <= 6);
  }

  const overworkedRisk =
    startsLast30d >= 4 ||
    (daysSinceLast > 0 && daysSinceLast <= 5 && (recentGaps[0] ?? 99) <= 10) ||
    (startsLast60d >= 6 && daysSinceLast > 0 && daysSinceLast <= 8);

  const postMonth = evaluatePostMonthLayoffState(horse, targetDateYmdOrDot, excludeRaceCode);

  let cadenceTag: RaceCalendarProfile['cadenceTag'] = 'İdeal Döngü';
  let readinessScore = 62;

  if (past.length === 0 && daysSinceLast === 0) {
    cadenceTag = 'İlk Start / Veri Az';
    readinessScore = 54;
  } else if (postMonth.isDinclikSpecialist) {
    cadenceTag = 'Dinçlik Penceresi';
    readinessScore = 88;
  } else if (
    postMonth.stepIndexAfterMonthBreak >= 1 &&
    daysSinceLast >= 5 &&
    daysSinceLast <= 38
  ) {
    cadenceTag = 'Hedef Yarış (2./3. Koşu)';
    readinessScore = postMonth.wonAfterMonthBreak ? 90 : postMonth.hadTop5OrCloseAfterBreak ? 85 : 79;
  } else if (overworkedRisk) {
    cadenceTag = 'Sık Yarış Riski';
    readinessScore = 38;
  } else if (daysSinceLast >= 60) {
    cadenceTag = 'Uzun Ara Dönüşü';
    readinessScore = (postMonth.failed60PlusReturns ?? 0) > 0
      ? 24
      : (horse.gallops || []).length > 0
        ? 34
        : 26;
  } else if (daysSinceLast >= 45) {
    cadenceTag = 'Uzun Ara Dönüşü';
    readinessScore = (horse.gallops || []).length > 0 ? 58 : 42;
  } else if (daysSinceLast >= 18 && daysSinceLast <= 42) {
    cadenceTag = 'Taze Dinlenmiş';
    readinessScore = 80;
  } else if (daysSinceLast >= 10 && daysSinceLast <= 17) {
    cadenceTag = 'İdeal Döngü';
    readinessScore = 76;
  } else if (daysSinceLast > 0 && daysSinceLast <= 9) {
    cadenceTag = startsLast30d <= 2 ? 'İdeal Döngü' : 'Sık Yarış Riski';
    readinessScore = startsLast30d <= 2 ? 68 : 49;
  }

  if (consistencyMatchesOptimalGap && !overworkedRisk) {
    readinessScore = clamp(readinessScore + 8, 25, 96);
  }

  const gapChain = recentGaps.slice(0, 3).map((g) => `${g}g`).join(' → ');
  const parts: string[] = [];
  parts.push(daysSinceLast > 0 ? `${daysSinceLast}g ara` : 'İlk/veri sınırlı');
  if (startsLast60d > 0) parts.push(`60g'de ${startsLast60d} start`);
  if (gapChain) parts.push(`ritim: ${gapChain}`);
  if (consistencyMatchesOptimalGap && optimalGapWindowDays) {
    parts.push(`başarılı ${optimalGapWindowDays[0]}–${optimalGapWindowDays[1]}g aralığında`);
  } else if (overworkedRisk) {
    parts.push('yoğun takvim yorgunluk riski');
  } else if (cadenceTag === 'Hedef Yarış (2./3. Koşu)') {
    parts.push(postMonth.label);
  }

  return {
    daysSinceLast,
    recentGaps,
    startsLast30d,
    startsLast60d,
    consistencyMatchesOptimalGap,
    optimalGapWindowDays,
    overworkedRisk,
    cadenceTag,
    readinessScore: Math.round(clamp(readinessScore, 20, 98)),
    summary: parts.join(' · '),
  };
}

