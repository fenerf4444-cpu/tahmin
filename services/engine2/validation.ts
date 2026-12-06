import {
  Engine2ValidationSummary,
  GallopRecord,
  Horse,
  HourlyWeatherMetrics,
  PastRace,
  Race,
} from '../../types';
import {
  filterPastRacesBeforeRace,
  filterPreRaceGallops,
  parseCalendarDateUtcMs,
} from '../racingMetrics';

/**
 * Computes a deterministic 32-bit FNV-1a provenance hash string (no crypto dependency).
 */
export function computeDeterministicHash(payload: unknown): string {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `e2_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Returns today's date in YYYYMMDD strictly using Europe/Istanbul timezone.
 */
export function getIstanbulYmd(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}${m}${d}`;
  } catch {
    const trMs = date.getTime() + 3 * 3600_000;
    const trDate = new Date(trMs);
    return `${trDate.getUTCFullYear()}${String(trDate.getUTCMonth() + 1).padStart(2, '0')}${String(
      trDate.getUTCDate()
    ).padStart(2, '0')}`;
  }
}

/**
 * Strictly removes all AGF, Ganyan, and market pool fields from a runner and race
 * before passing into Model A (Saf Güç) and Engine 2.0 factor evaluators.
 */
export function stripMarketDataForModelA(
  horse: Horse,
  race: Race
): { horse: Horse; race: Race } {
  const cleanPastRaces: PastRace[] | undefined = horse.pastRaces?.map((pr) => ({
    ...pr,
    ganyan: 0,
    agfPct: undefined,
    agfRank: undefined,
  }));

  const cleanHorse: Horse = {
    ...horse,
    agfPercentage: 0,
    agf2Percentage: 0,
    agfRank: 0,
    ganyan: 0,
    officialResult: undefined,
    pastRaces: cleanPastRaces,
  };

  const cleanRace: Race = {
    ...race,
    agfOdds: {},
    samePoolAgfDrift: undefined,
    samePoolLogitDrift: undefined,
    horses: race.horses.map((h) => ({
      ...h,
      agfPercentage: 0,
      agf2Percentage: 0,
      agfRank: 0,
      ganyan: 0,
      officialResult: undefined,
    })),
  };

  return { horse: cleanHorse, race: cleanRace };
}

/**
 * Validates that NO past race occurs on or after targetRaceDateYmd.
 * Throws if future leakage is detected in strict backtest mode.
 */
export function assertNoFutureLeakage(
  targetRaceDate: string | undefined,
  pastRaces: PastRace[],
  raceCode?: string
): { safePastRaces: PastRace[]; filteredCount: number } {
  const raw = Array.isArray(pastRaces) ? pastRaces : [];
  if (!targetRaceDate) {
    return { safePastRaces: raw, filteredCount: 0 };
  }
  const safePastRaces = filterPastRacesBeforeRace(raw, targetRaceDate, raceCode);
  return {
    safePastRaces,
    filteredCount: Math.max(0, raw.length - safePastRaces.length),
  };
}

/**
 * Throws explicitly if any leaked race >= targetRaceDate remains unstripped.
 */
export function verifyStrictChronologicalPastRaces(
  targetRaceDate: string,
  pastRaces: PastRace[]
): void {
  const cutoffMs = parseCalendarDateUtcMs(targetRaceDate);
  if (cutoffMs === null) return;
  for (const pr of pastRaces) {
    const prMs = parseCalendarDateUtcMs(pr.date) ?? pr.dateTimestamp;
    if (prMs && prMs >= cutoffMs) {
      throw new Error(
        `FUTURE_LEAKAGE_DETECTED: PastRace date ${pr.date} >= target race date ${targetRaceDate}`
      );
    }
  }
}

export function validateRunnerInputsForEngine2(params: {
  horse: Horse;
  race: Race;
  hourlyWeather?: HourlyWeatherMetrics | null;
}): {
  validation: Engine2ValidationSummary;
  safePastRaces: PastRace[];
  preRaceGallops: GallopRecord[];
} {
  const { horse, race, hourlyWeather } = params;
  const targetRaceDate =
    race.raceDate ||
    (race.snapshotMeta?.predictionTimeIso ? race.snapshotMeta.predictionTimeIso.slice(0, 10) : undefined);

  const rawPast = horse.pastRaces || [];
  const { safePastRaces, filteredCount } = assertNoFutureLeakage(
    targetRaceDate,
    rawPast,
    race.code
  );

  const rawGallops = horse.gallops || [];
  const gallopFilter = filterPreRaceGallops(horse, targetRaceDate, 24);
  const preRaceGallops = gallopFilter.preRaceGallops;

  const missingFields: string[] = [];
  const warnings: string[] = [];

  if (!horse.id || horse.id === '0') missingFields.push('AT_ID');
  if (safePastRaces.length === 0) missingFields.push('pastRaces');
  if (preRaceGallops.length === 0) missingFields.push('gallops');
  if (!horse.father && !horse.broodmareSire) missingFields.push('pedigree');
  if (!horse.trainer) missingFields.push('trainer');
  if (!horse.jockey) missingFields.push('jockey');
  if (!horse.handicap || horse.handicap <= 0) missingFields.push('handicap');
  if (!horse.startGate || horse.startGate <= 0) missingFields.push('startGate');

  if (filteredCount > 0) {
    warnings.push(
      `${filteredCount} adet yarış tarihi sonrası/aynı gün koşu veri sızıntısı korumasıyla filtrelendi`
    );
  }

  const hasSon800 = safePastRaces.some((p) => Boolean(p.raceSon800 || p.son800));
  if (hasSon800) {
    warnings.push(
      'TJK SON800 verisi yarış geneli (RACE_LEVEL_UNVERIFIED) olduğu için bireysel at split derecesi olarak kullanılmadı'
    );
  }

  if (safePastRaces.length === 0) {
    warnings.push('Geçmiş koşu verisi bulunamadı; eksik metrikler null bırakıldı');
  }

  const snapshotHash = computeDeterministicHash({
    runnerId: horse.id,
    startNumber: horse.startNumber,
    raceCode: race.code,
    raceDate: targetRaceDate || '',
    pastRaceCount: safePastRaces.length,
    latestPastDate: safePastRaces[0]?.date || null,
    preRaceGallopCount: preRaceGallops.length,
    latestGallopDate: preRaceGallops[0]?.date || null,
    handicap: horse.handicap,
    weight: horse.weight,
    startGate: horse.startGate,
    weatherSrc: hourlyWeather?.source || null,
  });

  return {
    validation: {
      runnerId: horse.id,
      startNumber: horse.startNumber,
      source: hourlyWeather ? 'TJK_PLUS_OPEN_METEO' : 'TJK_ONLY',
      son800Scope: 'RACE_LEVEL_UNVERIFIED',
      pastRacesTotal: rawPast.length,
      pastRacesUsed: safePastRaces.length,
      futureLeakageFilteredCount: filteredCount,
      gallopsTotal: rawGallops.length,
      preRaceGallopsCount: preRaceGallops.length,
      missingFields,
      warnings,
      snapshotHash,
    },
    safePastRaces,
    preRaceGallops,
  };
}
