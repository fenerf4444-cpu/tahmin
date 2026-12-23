import {
  AgfTrendSummary,
  AiLearningMemoryState,
  AlgorithmSettings,
  BreedType,
  DataQualityGrade,
  DEFAULT_ALGORITHM_SETTINGS,
  DistanceCurvePoint,
  EmpiricalEntityPriors,
  Engine2ConfidenceSummary,
  Engine2FactorEvaluation,
  Engine2ValidationSummary,
  EntityEmpiricalStat,
  FitnessFatigueState,
  GallopRecord,
  Horse,
  HorseDnaProfile,
  HorseDrivers,
  HourlyWeatherMetrics,
  IngestMode,
  MonteCarloScenarioSummary,
  PaceDistribution,
  Race,
  ReconciliationTag,
  RunningStyleType,
  SpeedFigureSummary,
  StewardsIncident,
  UncertaintyLevel,
} from '../types';
import { evaluateAiLearningBoostForHorse } from './aiLearningService';
import {
  computeEngine2Confidence,
  evaluateEngine2Factors,
} from './engine2';
import {
  computeFeatureDrivers,
  ConditionalLogitWeights,
  DEFAULT_CONDITIONAL_LOGIT_WEIGHTS,
  extractRaceFundamentalFeatures,
  FundamentalFeatureVector,
  FundamentalRaceInputs,
  scoreConditionalLogit,
} from './conditionalLogit';
import {
  normalizeToTargetTenths,
  runJointPlackettLuceMonteCarlo,
} from './plackettLuceEngine';
import { buildDeterministicSeed } from './providerContract';
import { buildParamStoreFromSettings, ParamStore } from './selfcal/registry';
import {
  buildHippodromeSurfaceBenchmarks,
  calendarDaysBetween,
  computeFormTrajectoryProfile,
  computeHorseHippodromeBenchmarkSummary,
  diffEquipment,
  doesJockeyNameMatch,
  evaluatePostMonthLayoffState,
  evaluateRaceCalendarProfile,
  evaluateWorkJockeyGallopSignal,
  filterPastRacesBeforeRace,
  filterPreRaceGallops,
  HippodromeBenchmarkIndex,
  normalizeHippodromeCityKey,
  parseCalendarDateUtcMs,
  RaceCalendarProfile,
  sortPastRacesNewestFirst,
} from './racingMetrics';

export interface IntelligenceContext {
  causalCardRaces?: Race[];
  hourlyWeather?: HourlyWeatherMetrics | null;
  empiricalPriors?: EmpiricalEntityPriors | null;
  hippoBenchmarks?: HippodromeBenchmarkIndex;
  referenceDateYmd?: string;
  monteCarloIterations?: number;
  temperature?: number;
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Partial<ConditionalLogitWeights>;
  calibrationStatus?: 'calibrated' | 'research_only';
  modelVersion?: string;
  ingestMode?: IngestMode;
  paramStore?: ParamStore;
  aiLearningMemory?: AiLearningMemoryState | null;
}

export interface HorseIntelligenceOutput {
  horseId: string;
  breed: BreedType;
  fundamentalLogit: number;
  marketLogit: number;
  fundamentalWinProbPct: number;
  fundamentalRank: number;
  safGucScore: number;
  calibratedDetail: {
    safGucSharePct: number;
    marketSharePct: number;
    calibrationDeltaPts: number;
    reconciliationSummary: string;
  };
  reconciliationTag: ReconciliationTag;
  winProbPct: number;
  top2ProbPct: number;
  top3ProbPct: number;
  top4ProbPct: number;
  pWinCI: [number, number];
  expectedRank: number;
  rankCI: [number, number];
  scenarioSensitivity: { slow: number; normal: number; hot: number };
  impliedWinProbPct: number;
  modelVsMarketEdgePct: number;
  runningStyle: RunningStyleType;
  estimatedPacePer100m: number | null;
  uncertaintyLevel: UncertaintyLevel;
  modelDisagreement: number;
  drivers: HorseDrivers;
  fundamentalVector: FundamentalFeatureVector;
  dna: HorseDnaProfile;
  monteCarlo: MonteCarloScenarioSummary;
  agfTrend: AgfTrendSummary;
  subModelProbs: {
    speedClass: number;
    rating: number;
    pace: number;
    fitness: number;
    jockeyGenetics: number;
    conditionalLogit: number;
    market: number;
  };
  workoutReadiness?: {
    preRaceWorked: boolean;
    raceJockeyWorked: boolean;
    latestWorkDate?: string | null;
    label: string;
  };
  postMonthStateLabel?: string;
  postMonthCycleTag?: string;
  calendarProfile?: {
    daysSinceLast: number;
    recentGaps: number[];
    startsLast30d: number;
    startsLast60d: number;
    cadenceTag: RaceCalendarProfile['cadenceTag'];
    readinessScore: number;
    summary: string;
  };
  fieldEdgeSummary?: {
    safGucGapVsNext: number;
    safGucGapVsLeader: number;
    speedEdgeSecPer100: number | null;
    hpKgEdge: number | null;
    summary: string;
  };
  engine2Factors?: Engine2FactorEvaluation[];
  engine2Confidence?: Engine2ConfidenceSummary;
  engine2Validation?: Engine2ValidationSummary;
}

export interface RaceIntelligenceOutput {
  raceBreed: BreedType;
  trackVariantSec: number;
  paceScenario: string;
  paceRegime: 'Yavaş' | 'Normal' | 'Sert';
  paceScenarioProbs: { slow: number; normal: number; hot: number };
  calibrationTemperature: number;
  monteCarloIterations: number;
  seed: number;
  sampledOrders: {
    mostLikely: string[];
    singleDraw: string[];
    randomDraw: string[];
  };
  dataQualitySummary: {
    avgScore: number;
    grade: DataQualityGrade;
    lowConfidence: boolean;
    missingSummary: string[];
  };
  byHorseId: Map<string, HorseIntelligenceOutput>;
}

const DISTANCE_ANCHORS = [1000, 1200, 1400, 1600, 1900, 2100, 2400];

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function normalizeEmpiricalEntityKey(raw?: string): string {
  if (!raw) return '';
  return raw
    .toLocaleLowerCase('tr-TR')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function lookupEmpiricalEntityStat(
  map: Record<string, EntityEmpiricalStat> | undefined,
  code?: string,
  name?: string
): EntityEmpiricalStat | null {
  if (!map) return null;
  if (code && code.trim() && code.trim() !== '0') {
    const byId = map[`id:${code.trim()}`];
    if (byId) return byId;
  }
  const norm = normalizeEmpiricalEntityKey(name);
  if (norm && norm !== 'belirsiz' && norm !== 'bilgi yok') {
    const byName = map[`name:${norm}`];
    if (byName) return byName;
    const lastToken = norm.split(' ').pop() || '';
    if (lastToken.length >= 4 && map[`name:${lastToken}`]) {
      return map[`name:${lastToken}`];
    }
  }
  return null;
}

export interface EmpiricalCounterBucket {
  label: string;
  starts: number;
  wins: number;
  top3: number;
}

export function buildEmpiricalEntityPriorsFromBuckets(
  jockeyCounts: Map<string, EmpiricalCounterBucket>,
  trainerCounts: Map<string, EmpiricalCounterBucket>,
  sireCounts: Map<string, EmpiricalCounterBucket>,
  sampleRaces: number
): EmpiricalEntityPriors {
  const finalizeMap = (
    src: Map<string, EmpiricalCounterBucket>,
    baselineTop3: number,
    priorStrength: number
  ): Record<string, EntityEmpiricalStat> => {
    const out: Record<string, EntityEmpiricalStat> = {};
    src.forEach((b, k) => {
      if (b.starts <= 0) return;
      const winRatePct = Number(((b.wins / b.starts) * 100).toFixed(1));
      const top3RatePct = Number(((b.top3 / b.starts) * 100).toFixed(1));
      const shrunkTop3 = (b.top3 + priorStrength * baselineTop3) / (b.starts + priorStrength);
      const shrunkTop3EdgePct = Number(((shrunkTop3 - baselineTop3) * 100).toFixed(1));
      out[k] = {
        key: k,
        label: b.label,
        starts: b.starts,
        wins: b.wins,
        top3: b.top3,
        winRatePct,
        top3RatePct,
        shrunkTop3EdgePct,
      };
    });
    return out;
  };

  return {
    jockeys: finalizeMap(jockeyCounts, 0.27, 8),
    trainers: finalizeMap(trainerCounts, 0.27, 9),
    sires: finalizeMap(sireCounts, 0.26, 10),
    computedAtMs: Date.now(),
    sampleRaces,
  };
}

function parseTimeSec(timeStr?: string): number | null {
  if (!timeStr) return null;
  const clean = timeStr.trim();
  if (!/^[0-9.:,]+$/.test(clean)) return null;
  const parts = clean.replace(/,/g, '.').split('.');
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

function normSurface(surface: string): 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER' {
  const s = (surface || '').toUpperCase();
  if (s.includes('ÇİM') || s.includes('CIM') || s.startsWith('Ç:') || s.startsWith('C:')) return 'ÇİM';
  if (s.includes('SENTETİK') || s.includes('SENTETIK') || s.startsWith('S:')) return 'SENTETİK';
  if (s.includes('KUM') || s.startsWith('K:')) return 'KUM';
  return 'DİĞER';
}

function parseSon6(raw: string): Array<{ surfaceCode: 'C' | 'K' | 'S' | null; pos: number }> {
  if (!raw) return [];
  const entries: Array<{ surfaceCode: 'C' | 'K' | 'S' | null; pos: number }> = [];
  const str = raw.toLocaleUpperCase('tr-TR').trim();
  const regex = /([CKSÇ])?([0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(str)) !== null) {
    let sc: 'C' | 'K' | 'S' | null = null;
    if (m[1] === 'C' || m[1] === 'Ç') sc = 'C';
    else if (m[1] === 'K') sc = 'K';
    else if (m[1] === 'S') sc = 'S';
    entries.push({ surfaceCode: sc, pos: parseInt(m[2], 10) });
  }
  return entries.slice(-6);
}

function inferClassScore(text: string): number {
  const s = (text || '').toUpperCase();
  if (!s) return 3.5;
  if (s.includes('G1') || s.includes('G 1') || s.includes('GRUP 1')) return 10;
  if (s.includes('G2') || s.includes('G 2') || s.includes('GRUP 2')) return 9;
  if (s.includes('G3') || s.includes('G 3') || s.includes('GRUP 3')) return 8;
  if (s.includes('A2') || s.includes('A3') || s.includes('KV-9') || s.includes('KV-8')) return 7;
  if (s.includes('KV')) return 6;
  if (s.includes('ŞARTLI 5') || s.includes('SARTLI 5') || s.includes('H20') || s.includes('H22')) return 5.4;
  if (s.includes('ŞARTLI 4') || s.includes('ŞARTLI 3') || s.includes('H16') || s.includes('H17')) return 4.5;
  if (s.includes('H15') || s.includes('HANDİKAP 15')) return 3.8;
  if (s.includes('MAİDEN') || s.includes('MAIDEN')) return 2.2;
  return 3.5;
}

export function resolveCanonicalBreed(
  raceText: string,
  ageOrBreed?: string,
  explicitBreed?: BreedType
): BreedType {
  if (explicitBreed && explicitBreed !== 'Bilinmiyor') return explicitBreed;
  const combined = `${raceText || ''} ${ageOrBreed || ''}`.toLocaleLowerCase('tr-TR');
  if (
    /\b(arap|dhö|dht|dhöw)\b/i.test(combined) ||
    combined.includes('arap') ||
    /\b\d+\s*y\s*(k|d|a|y)\s*a\b/i.test(combined)
  ) {
    return 'Arap';
  }
  if (
    /\b(ing|ingiliz)\b/i.test(combined) ||
    combined.includes('ingiliz') ||
    combined.includes('i̇ngiliz') ||
    /\b\d+\s*y\s*(d|a|y|k)\s*i\b/i.test(combined)
  ) {
    return 'İngiliz';
  }
  return 'Bilinmiyor';
}

export function resolveSegmentKey(breed: BreedType, fieldCount: number): string {
  const b = breed === 'Arap' ? 'ARAP' : breed === 'İngiliz' ? 'ING' : 'GEN';
  const sizeBucket = fieldCount <= 7 ? 'S' : fieldCount <= 11 ? 'M' : 'L';
  return `${b}_${sizeBucket}`;
}

/**
 * Reference finish time T_hat(distance, surface, class, weight, breed, weather) in seconds.
 * Strictly partitioned by Breed ('Arap' vs 'İngiliz').
 */
export function estimateReferenceTimeSec(
  distanceMeters: number,
  surface: string,
  raceMeta: string,
  weightKg = 56,
  ageStr = '',
  hourlyWeather?: HourlyWeatherMetrics | null,
  explicitBreed?: BreedType
): number {
  const dist = clamp(distanceMeters || 1400, 600, 3200);
  const surf = normSurface(surface);
  const breed = resolveCanonicalBreed(raceMeta, ageStr, explicitBreed);
  const basePer100 = surf === 'ÇİM' ? 6.08 : surf === 'SENTETİK' ? 6.18 : 6.32;
  const distDrag = ((dist - 1200) / 100) * 0.044;
  const arabPenaltyPer100 = breed === 'Arap' ? 0.35 : 0;
  const classTier = inferClassScore(raceMeta);
  const classAdjPer100 = (3.8 - classTier) * 0.028;
  const weightAdjTotal = (weightKg - 56) * 0.05 * (dist / 1400);

  let weatherAdj = 0;
  if (hourlyWeather) {
    const rainLoad =
      hourlyWeather.rain3hMm * 0.45 + hourlyWeather.rain24hMm * 0.25 + hourlyWeather.rain72hMm * 0.08;
    const rainSens = surf === 'ÇİM' ? 0.095 : surf === 'KUM' ? 0.065 : 0.015;
    weatherAdj += Math.min(3.5, rainLoad * rainSens) * (dist / 1400);

    // Sub-surface soil moisture (0-7cm volumetric m³/m³) softens turf/dirt traction
    if (
      typeof hourlyWeather.soilMoisture0to7cm === 'number' &&
      hourlyWeather.soilMoisture0to7cm > 0.24
    ) {
      const moistureExcess = Math.min(0.24, hourlyWeather.soilMoisture0to7cm - 0.24);
      const moistureSens = surf === 'ÇİM' ? 6.8 : surf === 'KUM' ? 4.2 : 0.8;
      weatherAdj += moistureExcess * moistureSens * (dist / 1400);
    }

    const effWind = Math.max(
      hourlyWeather.windSpeedKmh,
      (hourlyWeather.windSpeedKmh + (hourlyWeather.windGustsKmh ?? hourlyWeather.windSpeedKmh)) * 0.55
    );
    if (effWind >= 22) {
      weatherAdj += (effWind - 18) * 0.025 * (dist / 1400);
    }

    // High barometric pressure slightly increases aerodynamic drag in sprints
    if (
      typeof hourlyWeather.surfacePressureHpa === 'number' &&
      hourlyWeather.surfacePressureHpa > 1018
    ) {
      weatherAdj += Math.min(0.35, (hourlyWeather.surfacePressureHpa - 1018) * 0.012);
    }
  }

  return (
    (dist / 100) * (basePer100 + Math.max(-0.1, distDrag) + arabPenaltyPer100 + classAdjPer100) +
    weightAdjTotal +
    weatherAdj
  );
}

/**
 * Causal intra-day Track Variant: ONLY uses earlier completed races (`r.number < targetRace.number`)
 * on the same card & surface so zero future leakage is possible.
 */
export function computeCausalTrackVariant(
  targetRace: Race,
  allCardRaces?: Race[],
  hourlyWeather?: HourlyWeatherMetrics | null
): number {
  const targetSurf = normSurface(targetRace.surface);
  const earlierRaces = (allCardRaces || []).filter(
    (r) =>
      r.number < targetRace.number &&
      r.hasOfficialResults &&
      normSurface(r.surface) === targetSurf
  );

  const residuals: number[] = [];
  earlierRaces.forEach((r) => {
    const winner = r.horses.find((h) => !h.scratched && h.officialResult?.rank === 1);
    const winSec = winner?.officialResult?.time ? parseTimeSec(winner.officialResult.time) : null;
    if (!winSec || winSec < 35 || winSec > 260) return;
    const expectedSec = estimateReferenceTimeSec(
      r.distanceMeters || 1400,
      r.surface,
      `${r.type} ${r.groupInfo}`,
      winner.weight || 56,
      winner.age,
      hourlyWeather,
      r.breed || winner.breed
    );
    const normRes = ((winSec - expectedSec) / Math.max(800, r.distanceMeters || 1400)) * 1400;
    residuals.push(clamp(normRes, -3.5, 4.5));
  });

  if (residuals.length === 0) {
    if (!hourlyWeather) return 0;
    const rainPenalty =
      hourlyWeather.surfaceModifier === 'Yağışlı / Ağır Pist'
        ? 1.4
        : hourlyWeather.surfaceModifier === 'Nemli / Ağırlaşan'
          ? 0.65
          : hourlyWeather.surfaceModifier === 'Hafif Nemli'
            ? 0.25
            : 0;
    const moistureExtra =
      typeof hourlyWeather.soilMoisture0to7cm === 'number' &&
      hourlyWeather.soilMoisture0to7cm > 0.28 &&
      targetSurf !== 'SENTETİK'
        ? Math.min(0.6, (hourlyWeather.soilMoisture0to7cm - 0.28) * 3.5)
        : 0;
    return Number((rainPenalty + moistureExtra).toFixed(2));
  }

  const avg = residuals.reduce((a, b) => a + b, 0) / residuals.length;
  const shrink = residuals.length / (residuals.length + 1.5);
  return Number((avg * shrink).toFixed(2));
}

export function computeAdvancedSpeedFigures(
  horse: Horse,
  race: Race,
  trackVariantSec: number,
  hourlyWeather?: HourlyWeatherMetrics | null,
  referenceDateYmd?: string
): SpeedFigureSummary {
  const todayDist = race.distanceMeters || 1400;
  const todaySurf = normSurface(race.surface);
  const breed = resolveCanonicalBreed(`${race.type} ${race.groupInfo}`, horse.age, horse.breed || race.breed);
  const sigmaBase = Number(Math.max(0.95, 1.35 * (todayDist / 1400)).toFixed(2));
  const refDate = referenceDateYmd || race.raceDate;
  const past = filterPastRacesBeforeRace(horse.pastRaces || [], referenceDateYmd, race.code).filter(
    (pr) =>
      ((pr.timeSeconds && pr.timeSeconds > 35) ||
        (pr.winnerTimeSeconds && pr.winnerTimeSeconds > 35 && pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined)) &&
      pr.position > 0 &&
      pr.position <= 14
  );

  const raceExpectedSec = estimateReferenceTimeSec(
    todayDist,
    race.surface,
    `${race.type} ${race.groupInfo}`,
    horse.weight - (horse.apprenticeAllowance || 0),
    horse.age,
    hourlyWeather,
    breed
  );

  if (past.length === 0) {
    const btSec = parseTimeSec(horse.bestTime);
    if (btSec && btSec > 35) {
      const adjBtSec = btSec + (horse.bestTimeDiffHippodrome ? 0.85 : 0);
      const sfBest = clamp(100 + 10 * ((raceExpectedSec - adjBtSec) / sigmaBase), 45, 132);
      return {
        latestSF: null,
        bestSF: Number(sfBest.toFixed(1)),
        weightedSF: Number((sfBest * 0.94).toFixed(1)),
        trendSlope: 0,
        trendLabel: 'Bilinmiyor',
        trackVariantSec,
        expectedTimeSec: Number(raceExpectedSec.toFixed(2)),
        sigmaSec: sigmaBase,
      };
    }
    return {
      latestSF: null,
      bestSF: null,
      weightedSF: null,
      trendSlope: 0,
      trendLabel: 'Bilinmiyor',
      trackVariantSec,
      expectedTimeSec: Number(raceExpectedSec.toFixed(2)),
      sigmaSec: sigmaBase,
    };
  }

  const nowMs = parseCalendarDateUtcMs(refDate) || Date.now();
  const sfsWithWeight = past.slice(0, 8).map((pr, idx) => {
    const prDist = Math.max(800, pr.distance || todayDist);
    const prSigma = Math.max(0.85, 1.35 * (prDist / 1400));
    const prExpected = estimateReferenceTimeSec(
      prDist,
      pr.surface,
      `${pr.raceClass} ${pr.group}`,
      pr.weight || 56,
      horse.age,
      null,
      breed
    );
    const cond = (pr.trackCondition || pr.surface || '').toLowerCase();
    const goingCredit = cond.includes('ağır') ? 1.5 : cond.includes('nemli') || cond.includes('yumuşak') ? 0.7 : 0;
    const derivedFromWinner =
      pr.winnerTimeSeconds &&
      pr.winnerTimeSeconds > 35 &&
      pr.secondsBehindWinner !== null &&
      pr.secondsBehindWinner !== undefined
        ? pr.winnerTimeSeconds + Math.max(0, pr.secondsBehindWinner)
        : null;
    const observedTime =
      pr.timeSeconds && pr.timeSeconds > 35
        ? derivedFromWinner && Math.abs(pr.timeSeconds - derivedFromWinner) <= 1.8
          ? pr.timeSeconds * 0.75 + derivedFromWinner * 0.25
          : pr.timeSeconds
        : derivedFromWinner ?? prExpected;

    const closeFinishCredit =
      pr.position >= 2 &&
      pr.position <= 5 &&
      pr.secondsBehindWinner !== null &&
      pr.secondsBehindWinner !== undefined &&
      pr.secondsBehindWinner <= 0.85
        ? 0.25
        : 0;

    const adjTime = observedTime - goingCredit - closeFinishCredit;
    const rawSf = 100 + 10 * ((prExpected - adjTime) / prSigma);
    const sf = Number(clamp(rawSf, 38, 138).toFixed(1));

    const calDays = refDate ? calendarDaysBetween(refDate, pr.date || pr.dateTimestamp) : null;
    const daysAgo =
      calDays !== null
        ? Math.max(2, calDays)
        : pr.dateTimestamp > 0
          ? Math.max(2, (nowMs - pr.dateTimestamp) / 86400_000)
          : (idx + 1) * 21;

    const recencyW = Math.exp(-daysAgo / 75);
    const surfW = normSurface(pr.surface) === todaySurf ? 1.38 : 0.72;
    const distW = 0.45 + 0.55 * Math.exp(-Math.pow((prDist - todayDist) / 420, 2));
    const idxDecay = Math.pow(0.76, idx);
    const combinedW = (recencyW * 0.65 + idxDecay * 0.35) * surfW * distW;

    return {
      sf,
      sameSurf: normSurface(pr.surface) === todaySurf,
      w: Math.max(0.02, combinedW),
    };
  });

  let wNum = 0;
  let wDen = 0;
  let sameSurfNum = 0;
  let sameSurfDen = 0;
  sfsWithWeight.forEach(({ sf, sameSurf, w }) => {
    wNum += sf * w;
    wDen += w;
    if (sameSurf) {
      sameSurfNum += sf * w;
      sameSurfDen += w;
    }
  });

  const latestSF = sfsWithWeight[0]?.sf ?? null;
  const bestSF = sfsWithWeight.length > 0 ? Math.max(...sfsWithWeight.map((x) => x.sf)) : null;
  const baseWeightedSF = wDen > 0 ? wNum / wDen : null;
  const sameSurfSF = sameSurfDen > 0 ? sameSurfNum / sameSurfDen : null;
  const weightedSF =
    baseWeightedSF !== null
      ? Number(
          (sameSurfSF !== null ? baseWeightedSF * 0.72 + sameSurfSF * 0.28 : baseWeightedSF).toFixed(1)
        )
      : null;

  let trendSlope = 0;
  if (sfsWithWeight.length >= 2) {
    const chrono = [...sfsWithWeight.slice(0, 4).map((x) => x.sf)].reverse();
    const n = chrono.length;
    const meanX = (n - 1) / 2;
    const meanY = chrono.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (i - meanX) * (chrono[i] - meanY);
      den += (i - meanX) ** 2;
    }
    trendSlope = den > 0 ? Number((num / den).toFixed(2)) : 0;
  }

  const trendLabel: SpeedFigureSummary['trendLabel'] =
    sfsWithWeight.length < 2
      ? 'Bilinmiyor'
      : trendSlope >= 1.6
        ? 'Yükselen Form'
        : trendSlope <= -1.8
          ? 'Gerileyen'
          : 'Dengeli';

  return {
    latestSF,
    bestSF,
    weightedSF,
    trendSlope,
    trendLabel,
    trackVariantSec,
    expectedTimeSec: Number(raceExpectedSec.toFixed(2)),
    sigmaSec: sigmaBase,
  };
}

/**
 * Dynamic Competitor Strength Rating via iterative Bradley–Terry network.
 * Strictly requires matching `raceCode` for direct pairwise duels (zero guesswork matching),
 * and incorporates weight-carried swings & past-field HP quality.
 */
export function computeBradleyTerryRatings(race: Race): Map<string, number> {
  const active = race.horses.filter((h) => !h.scratched);
  const ratings = new Map<string, number>();
  if (active.length === 0) return ratings;

  const avgHp =
    active.filter((h) => h.handicap > 0).reduce((s, h) => s + h.handicap, 0) /
    Math.max(1, active.filter((h) => h.handicap > 0).length);

  active.forEach((h) => {
    const hpPrior = h.handicap > 0 && avgHp > 0 ? (h.handicap - avgHp) * 4.5 : 0;
    const son20Prior = h.son20 > 0 ? (h.son20 - 14) * 5 : 0;
    ratings.set(h.id, 1500 + hpPrior + son20Prior);
  });

  const duels: Array<{ winnerId: string; loserId: string; weight: number }> = [];
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    const pastA = a.pastRaces || [];
    if (pastA.length === 0) continue;
    const effTodayA = (a.weight || 56) - (a.apprenticeAllowance || 0);
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      const pastB = b.pastRaces || [];
      if (pastB.length === 0) continue;
      const effTodayB = (b.weight || 56) - (b.apprenticeAllowance || 0);

      for (const prA of pastA.slice(0, 12)) {
        if (!prA.raceCode || prA.position <= 0) continue;
        const matchB = pastB.find(
          (prB) => prB.raceCode && prB.raceCode === prA.raceCode && prB.position > 0
        );
        if (!matchB || prA.position === matchB.position) continue;
        const rawTimeGap =
          prA.timeSeconds && matchB.timeSeconds
            ? Math.abs(prA.timeSeconds - matchB.timeSeconds)
            : Math.abs(prA.position - matchB.position) * 0.35;
        // Weight swing: 1kg ≈ ~0.12s over middle distances; account for today's reversal
        const pastWeightSwingA = (prA.weight || 56) - (matchB.weight || 56);
        const todayWeightSwingA = effTodayA - effTodayB;
        const weightCreditForA = (pastWeightSwingA - todayWeightSwingA) * 0.10;
        const aWonDuel = prA.position < matchB.position;
        const signedGap = (aWonDuel ? rawTimeGap : -rawTimeGap) + weightCreditForA;

        const marginWeight = clamp(Math.abs(signedGap) * 0.50 + 0.45, 0.45, 1.9);
        if (signedGap >= 0) {
          duels.push({ winnerId: a.id, loserId: b.id, weight: marginWeight });
        } else {
          duels.push({ winnerId: b.id, loserId: a.id, weight: marginWeight });
        }
      }
    }
  }

  active.forEach((h) => {
    const pastFieldBonus = (h.pastRaces || []).slice(0, 4).reduce((acc, pr, idx) => {
      if (pr.position <= 0) return acc;
      const recMult = Math.pow(0.75, idx);
      const qualityDiff = pr.fieldAvgHp && avgHp > 0 ? pr.fieldAvgHp - avgHp : 0;
      const closeCredit =
        pr.position <= 4 && pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined && pr.secondsBehindWinner <= 1.0
          ? 5.0
          : 0;
      const perfBonus = pr.position <= 3 ? (4 - pr.position) * 7 : -(pr.position - 4) * 2.8;
      return acc + (qualityDiff * 0.62 + perfBonus * 0.35 + closeCredit) * recMult;
    }, 0);
    ratings.set(h.id, (ratings.get(h.id) || 1500) + clamp(pastFieldBonus, -45, 60));
  });

  const scale = 135;
  for (let iter = 0; iter < 12 && duels.length > 0; iter++) {
    const deltas = new Map<string, number>();
    duels.forEach(({ winnerId, loserId, weight }) => {
      const rw = ratings.get(winnerId) || 1500;
      const rl = ratings.get(loserId) || 1500;
      const pWin = 1 / (1 + Math.exp(-(rw - rl) / scale));
      const step = 28 * weight * (1 - pWin);
      deltas.set(winnerId, (deltas.get(winnerId) || 0) + step);
      deltas.set(loserId, (deltas.get(loserId) || 0) - step);
    });
    deltas.forEach((d, id) => {
      ratings.set(id, clamp((ratings.get(id) || 1500) + d, 1280, 1760));
    });
  }

  return ratings;
}

/**
 * Zero-Hash Pace Intelligence:
 * If NO observational history (`pastRaces` + `lastSix`) exists, returns `known: false` and `dominantLabel: 'UNKNOWN'`.
 * Never uses gate/ID/string hash to guess style!
 */
export function inferZeroHashPaceDistribution(
  horse: Horse,
  race: Race
): PaceDistribution {
  const past = horse.pastRaces || [];
  const son6 = parseSon6(horse.lastSix);
  const sampleCount = Math.max(past.length, son6.length);

  if (sampleCount === 0) {
    return {
      frontRunner: 20,
      earlyPresser: 20,
      stalker: 20,
      midfield: 20,
      deepCloser: 20,
      confidence: 0,
      known: false,
      dominantLabel: 'UNKNOWN',
    };
  }

  let wFront = 14;
  let wPresser = 22;
  let wStalker = 28;
  let wMid = 20;
  let wCloser = 16;

  const sprintTop2 = past.filter((pr) => pr.distance <= 1300 && pr.position >= 1 && pr.position <= 2).length;
  const routeStrong = past.filter((pr) => pr.distance >= 1700 && pr.position >= 1 && pr.position <= 3).length;
  const lateBreakCount = past.filter((pr) => Boolean(pr.lateBreak && pr.lateBreak.trim())).length;
  const recentWinsOr2nds = son6.slice(-3).filter((e) => e.pos >= 1 && e.pos <= 2).length;
  const closeFinishesBehind = past.filter(
    (pr) =>
      pr.position >= 2 &&
      pr.position <= 5 &&
      pr.secondsBehindWinner !== null &&
      pr.secondsBehindWinner !== undefined &&
      pr.secondsBehindWinner <= 0.75
  ).length;

  if (sprintTop2 >= 1) {
    wFront += sprintTop2 * 14;
    wPresser += sprintTop2 * 7;
  }
  if (recentWinsOr2nds >= 2 && (race.distanceMeters || 1400) <= 1500) {
    wFront += 12;
    wPresser += 10;
  }
  if (horse.startGate >= 1 && horse.startGate <= 3 && recentWinsOr2nds >= 1) {
    wFront += 8;
  }

  if (lateBreakCount > 0) {
    wCloser += lateBreakCount * 16;
    wMid += lateBreakCount * 9;
    wFront = Math.max(4, wFront - lateBreakCount * 8);
  }
  if (closeFinishesBehind >= 1) {
    wStalker += 10;
    wCloser += 11;
  }
  if (routeStrong >= 1 && sprintTop2 === 0) {
    wStalker += 11;
    wCloser += 10;
  }

  const total = wFront + wPresser + wStalker + wMid + wCloser;
  const frontRunner = Math.round((wFront / total) * 100);
  const earlyPresser = Math.round((wPresser / total) * 100);
  const stalker = Math.round((wStalker / total) * 100);
  const midfield = Math.round((wMid / total) * 100);
  const deepCloser = Math.max(1, 100 - frontRunner - earlyPresser - stalker - midfield);

  const pairs: Array<[string, number]> = [
    ['Kaçak', frontRunner],
    ['Ön Pres', earlyPresser],
    ['Takipçi', stalker],
    ['Orta Grup', midfield],
    ['Sprinter', deepCloser],
  ];
  pairs.sort((a, b) => b[1] - a[1]);

  const confidence = clamp(28 + past.length * 10 + son6.length * 4, 30, 94);
  return {
    frontRunner,
    earlyPresser,
    stalker,
    midfield,
    deepCloser,
    confidence,
    known: true,
    dominantLabel: pairs[0][0],
  };
}

function paceDistToRunningStyle(pd: PaceDistribution): RunningStyleType {
  if (!pd.known) return 'UNKNOWN';
  const frontMass = pd.frontRunner + pd.earlyPresser * 0.55;
  const closerMass = pd.deepCloser + pd.midfield * 0.45;
  if (frontMass >= 40) return 'Kaçak';
  if (closerMass >= 40) return 'Sprinter';
  return 'Takipçi';
}

export function computeContinuousDistanceCurve(
  horse: Horse,
  race: Race
): {
  curve: DistanceCurvePoint[];
  targetDistIndex: number;
  flexibilityIndex: number;
  staminaIndex: number;
} {
  const past = horse.pastRaces || [];
  const targetDist = race.distanceMeters || 1400;
  const targetSurf = normSurface(race.surface);
  const breed = resolveCanonicalBreed(`${race.type} ${race.groupInfo}`, horse.age, horse.breed || race.breed);
  const bandwidth = 260;

  const pedText = `${horse.father || ''} ${horse.broodmareSire || ''}`.toLowerCase();
  const hasPedigreeText = pedText.trim().length > 2;
  const hasStayerPedigree =
    hasPedigreeText &&
    /victory gallop|kafkaslı|turbo|özhakan|luxor|mendip|kaneko|smart robin|authorized|sea the stars|galileo|torok|scarface|kardeşcan|baba mevlan|karaüzüm|ayabakan|altaha|serhantay|haberkan|kurtoğlu|powerscourt|king david|myboycharlie|dubawi|frankel|shamardal|lope de vega|kingman|churchill/i.test(
      pedText
    );
  const priorPeakDist = hasStayerPedigree ? 1900 : breed === 'Arap' ? 1600 : 1500;

  const evalAtDistance = (d: number): DistanceCurvePoint => {
    let wSum = 0;
    let scoreSum = 0;
    let directHits = 0;

    past.forEach((pr) => {
      if (!pr.distance || pr.position <= 0) return;
      const distDiff = d - pr.distance;
      const kDist = Math.exp(-(distDiff * distDiff) / (2 * bandwidth * bandwidth));
      const surfMult = pr.surfaceType === targetSurf ? 1.25 : 0.72;
      const w = kDist * surfMult;
      if (w < 0.04) return;
      if (Math.abs(distDiff) <= 220) directHits++;

      const posScore =
        pr.position === 1
          ? 96
          : pr.position === 2
            ? 84
            : pr.position === 3
              ? 73
              : pr.position === 4
                ? 62
                : pr.position <= 6
                  ? 46
                  : 28;
      wSum += w;
      scoreSum += posScore * w;
    });

    const priorScore = clamp(62 - Math.abs(d - priorPeakDist) / 55, 36, 68);
    const shrinkAlpha = wSum / (wSum + 1.35);
    const index = Math.round(
      clamp((scoreSum / Math.max(0.001, wSum)) * shrinkAlpha + priorScore * (1 - shrinkAlpha), 22, 98)
    );

    return {
      distance: d,
      index,
      observed: directHits > 0,
      sampleCount: directHits,
    };
  };

  const curve = DISTANCE_ANCHORS.map(evalAtDistance);
  const targetPoint = evalAtDistance(targetDist);
  const staminaPoint = evalAtDistance(Math.max(1800, targetDist));
  const observedPoints = curve.filter((c) => c.observed);
  const flexibilityIndex =
    observedPoints.length >= 2
      ? Math.round(clamp(observedPoints.filter((c) => c.index >= 60).length * 22 + 32, 35, 95))
      : 48;

  return {
    curve,
    targetDistIndex: targetPoint.index,
    flexibilityIndex,
    staminaIndex: staminaPoint.index,
  };
}

export function computeBanisterFitnessFatigue(
  horse: Horse,
  race: Race,
  referenceDateYmd?: string
): FitnessFatigueState {
  const refDate = referenceDateYmd || race.raceDate;
  const now = parseCalendarDateUtcMs(refDate) || Date.now();
  const past = filterPastRacesBeforeRace(horse.pastRaces || [], refDate, race.code);
  const gallops = horse.gallops || [];
  const exactKgs =
    refDate && past.length > 0
      ? calendarDaysBetween(refDate, past[0].date || past[0].dateTimestamp)
      : null;
  const kgs = exactKgs !== null && exactKgs >= 0 ? exactKgs : horse.daysSinceLastRace || 0;

  let fitnessRaw = 0;
  let fatigueRaw = 0;

  if (past.length > 0) {
    past.slice(0, 10).forEach((pr, idx) => {
      const calDays = refDate ? calendarDaysBetween(refDate, pr.date || pr.dateTimestamp) : null;
      const daysAgo =
        calDays !== null
          ? Math.max(1, calDays)
          : pr.dateTimestamp > 0
            ? Math.max(1, (now - pr.dateTimestamp) / 86400_000)
            : kgs + idx * 21;
      if (daysAgo > 180) return;
      const raceLoad = 1.0 + clamp((pr.distance - 1000) / 1400, 0, 0.45) + (pr.position <= 3 ? 0.15 : 0);
      fitnessRaw += raceLoad * 24 * Math.exp(-daysAgo / 28);
      fatigueRaw += raceLoad * 28 * Math.exp(-daysAgo / 6.5);
    });
  } else if (kgs > 0) {
    fitnessRaw += 26 * Math.exp(-kgs / 28);
    fatigueRaw += 28 * Math.exp(-kgs / 6.5);
  }

  const { preRaceGallops, hasPreRaceWork } = filterPreRaceGallops(horse, refDate, 30);
  // Single freshest/best pre-race work contribution — doing many gallops must NEVER accumulate higher fitness
  let peakGallopFitness = 0;
  let peakGallopFatigue = 0;
  if (hasPreRaceWork) {
    const latestWork = preRaceGallops[0];
    const calG = refDate ? calendarDaysBetween(refDate, latestWork.date || latestWork.dateTimestamp) : null;
    const daysAgo =
      calG !== null
        ? Math.max(1, calG)
        : latestWork.dateTimestamp > 0
          ? Math.max(1, (now - latestWork.dateTimestamp) / 86400_000)
          : 7;
    peakGallopFitness = 14 * Math.exp(-daysAgo / 24);
    peakGallopFatigue = 6 * Math.exp(-daysAgo / 5.5);
  }
  fitnessRaw += peakGallopFitness;
  fatigueRaw += peakGallopFatigue;

  const postMonthFit = evaluatePostMonthLayoffState(horse, refDate, race.code);
  const postMonthPeakReady = (postMonthFit.layoffCycleStrength || 0) >= 0.72;
  const isUnproven60Day =
    (postMonthFit.daysBeforeToday >= 60 || kgs >= 60) && !postMonthFit.isDinclikSpecialist;
  const failed60Plus = (postMonthFit.failed60PlusReturns ?? 0) > 0;
  const postMonthFitnessBonus = postMonthPeakReady
    ? Math.round(clamp((postMonthFit.layoffCycleStrength || 0) * 10, 6, 18))
    : isUnproven60Day
      ? failed60Plus
        ? -18
        : -13
      : 0;

  const fitness = Math.round(
    clamp(
      28 + fitnessRaw + (postMonthPeakReady ? postMonthFitnessBonus * 0.55 : isUnproven60Day ? -8 : 0),
      18,
      99
    )
  );
  const fatigue = Math.round(clamp(fatigueRaw, 4, 92));
  const readiness = Math.round(clamp(fitness - fatigue * 0.85 + postMonthFitnessBonus, -35, 95));

  const workoutLoadTrend: FitnessFatigueState['workoutLoadTrend'] = !hasPreRaceWork
    ? postMonthPeakReady
      ? 'Artıyor'
      : 'Veri Yok'
    : (kgs >= 30 && !isUnproven60Day) || postMonthPeakReady
      ? 'Artıyor'
      : 'Dengeli';

  let prepMatchesHistory = false;
  if (past.length >= 2 && kgs > 0) {
    for (let i = 0; i < past.length - 1; i++) {
      if (past[i].position > 2) continue;
      const gap = calendarDaysBetween(
        past[i].date || past[i].dateTimestamp,
        past[i + 1].date || past[i + 1].dateTimestamp
      );
      if (gap !== null && Math.abs(gap - kgs) <= 9) {
        prepMatchesHistory = true;
        break;
      }
    }
  }

  let note = 'Dengeli kondisyon ve tazelik profili.';
  if (kgs >= 60 && postMonthFit.isDinclikSpecialist) {
    note = `${kgs}g ara sonrası kariyerinde dinçlik galibiyeti bulunan nadir profil.`;
  } else if (isUnproven60Day) {
    note = `${Math.max(kgs, postMonthFit.daysBeforeToday)}g ara sonrası geçmişinde dinçlik galibiyeti yok (geri çekilme/form eksiği riski).`;
  } else if (kgs >= 45 && hasPreRaceWork) {
    note = `${kgs}g ara sonrası yarış öncesi güncel idmanla taze hazırlanıyor.`;
  } else if (fatigue >= 45 && kgs <= 6) {
    note = `Çok sık yarış (${kgs}g) nedeniyle yorgunluk riski yüksek.`;
  } else if (readiness >= 55 && prepMatchesHistory) {
    note = `Önceki başarılı derecelerindeki KGS aralığıyla (${kgs}g) tam hazır.`;
  } else if (readiness >= 52) {
    note = `Yüksek kondisyon (${fitness}) ve düşük yorgunluk (${fatigue}) dengesi.`;
  }

  void gallops;

  void race;
  return {
    fitness,
    fatigue,
    readiness,
    workoutLoadTrend,
    prepMatchesHistory,
    note,
  };
}

/**
 * Assess empirical Jockey residual, honest Pedigree (null when missing — NO fake 50/52!),
 * and 5-tier Data Quality Grade A..E (completely market-free for Fundamental integrity).
 */
function evaluateJockeyPedigreeAndQuality(
  horse: Horse,
  race: Race,
  empiricalPriors?: EmpiricalEntityPriors | null
): {
  jockeyResidualPct: number;
  trainerEdgePct: number | null;
  pedigreePriorScore: number | null;
  pedigreeHasEvidence: boolean;
  dataQualityScore: number;
  dataQualityGrade: DataQualityGrade;
  uncertaintySigma: number;
  missingDataNotes: string[];
} {
  const past = horse.pastRaces || [];
  const withJockey = past.filter((pr) => doesJockeyNameMatch(horse.jockey, pr.jockey));

  const rawRate =
    withJockey.length > 0
      ? withJockey.filter((pr) => pr.position >= 1 && pr.position <= 3).length / withJockey.length
      : 0.27;
  const horseJockeyEdgePct = ((withJockey.length * rawRate + 6 * 0.27) / (withJockey.length + 6) - 0.27) * 100;

  const empJockey = lookupEmpiricalEntityStat(
    empiricalPriors?.jockeys,
    horse.jockeyCode,
    horse.jockey
  );
  const jockeyResidualPct = empJockey
    ? Number((horseJockeyEdgePct * 0.55 + empJockey.shrunkTop3EdgePct * 0.45).toFixed(1))
    : Number(horseJockeyEdgePct.toFixed(1));

  const empTrainer = lookupEmpiricalEntityStat(
    empiricalPriors?.trainers,
    horse.trainerCode,
    horse.trainer
  );
  const trainerEdgePct = empTrainer && empTrainer.starts >= 2 ? empTrainer.shrunkTop3EdgePct : null;

  const empSire = lookupEmpiricalEntityStat(
    empiricalPriors?.sires,
    horse.sireCode,
    horse.father
  );

  const missingDataNotes: string[] = [];
  const hasSireEvidence = Boolean((horse.father && horse.father.trim()) || (horse.sireCode && horse.sireCode.trim()));
  const hasBmsEvidence = Boolean(horse.broodmareSire && horse.broodmareSire.trim());
  const pedigreeHasEvidence = hasSireEvidence || hasBmsEvidence;

  let pedigreePriorScore: number | null = null;
  if (pedigreeHasEvidence) {
    let pedScore = 52;
    const pedStr = `${horse.father} ${horse.broodmareSire}`.toLocaleLowerCase('tr-TR');
    if (
      /turbo|kafkaslı|özhakan|victory gallop|luxor|mendip|kaneko|hakeem|native khan|torok|cappucino|tamerinoğlu|berksoy|scarface|kardeşcan|baba mevlan|karaüzüm|ayabakan|altaha|serhantay|haberkan|kurtoğlu|powerscourt|king david|myboycharlie|dubawi|frankel|shamardal|lope de vega|into mischief|kingman|churchill|siyah beyaz|bilgin|baba mevlüt/i.test(
        pedStr
      )
    ) {
      pedScore += 14;
    }
    if (horse.son20 >= 16) pedScore += 8;
    else if (horse.son20 >= 12) pedScore += 4;
    if (hasSireEvidence && hasBmsEvidence) pedScore += 4;
    if (empSire && empSire.starts >= 3) {
      pedScore += clamp(empSire.shrunkTop3EdgePct * 0.75, -10, 12);
    }
    pedigreePriorScore = clamp(pedScore, 35, 90);
  } else {
    missingDataNotes.push('TJK soy bilgisi (baba/kısrak babası) henüz programda yok');
  }

  // Data Quality Grade A-E based on verifiable racing evidence (NOT market odds)
  let dq = 24;
  if (past.length >= 5) dq += 34;
  else if (past.length >= 2) dq += 22;
  else if (past.length === 1) dq += 12;
  else missingDataNotes.push('Geçmiş koşu kaydı yok');

  const hasPreRaceWorkDq = filterPreRaceGallops(horse, race.raceDate, 30).hasPreRaceWork;
  if (hasPreRaceWorkDq) dq += 14;
  else if ((horse.gallops || []).length > 0) dq += 4;
  else missingDataNotes.push('Yarış öncesi güncel idman verisi yok');

  if ((horse.surfaceStats || []).length > 0) dq += 8;
  if (horse.bestTime) dq += 7;
  else missingDataNotes.push('Pist derecesi eksik');

  if (horse.handicap > 0) dq += 6;
  if (pedigreeHasEvidence) dq += 5;

  if (horse.agfPercentage === 0 && horse.ganyan === 0) {
    missingDataNotes.push('AGF/Ganyan piyasa oranı henüz yok');
  }

  const dataQualityScore = Math.round(clamp(dq, 15, 100));
  const dataQualityGrade: DataQualityGrade =
    dataQualityScore >= 82
      ? 'A'
      : dataQualityScore >= 65
        ? 'B'
        : dataQualityScore >= 48
          ? 'C'
          : dataQualityScore >= 30
            ? 'D'
            : 'E';

  const uncertaintySigma = Number(
    clamp(
      0.42 +
        ((100 - dataQualityScore) / 100) * 0.9 +
        (past.length === 0 ? 0.35 : 0) +
        (!pedigreeHasEvidence ? 0.14 : 0),
      0.38,
      1.95
    ).toFixed(2)
  );

  void race;
  return {
    jockeyResidualPct,
    trainerEdgePct,
    pedigreePriorScore,
    pedigreeHasEvidence,
    dataQualityScore,
    dataQualityGrade,
    uncertaintySigma,
    missingDataNotes,
  };
}

/**
 * Evaluate full Race Intelligence 4.0 probabilistic ensemble for a race.
 * - Strict Fundamental (Model A) vs Market-Aware (Model B) isolation
 * - Breed partitioning & UNKNOWN pace style
 * - Unified Joint Plackett–Luce + Monte Carlo distribution
 */
export function evaluateRaceIntelligence4(
  race: Race,
  hippodromeCity: string,
  settings: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS,
  context: IntelligenceContext = {}
): RaceIntelligenceOutput {
  const active = race.horses.filter((h) => !h.scratched);
  const raceBreed = resolveCanonicalBreed(
    `${race.type} ${race.groupInfo}`,
    active[0]?.age || '',
    race.breed || active[0]?.breed
  );
  const segKey = resolveSegmentKey(raceBreed, active.length);
  const segTemp = context.segmentTemperatures?.[segKey];
  const temperature = clamp(
    segTemp ?? context.temperature ?? settings.softmaxTemperature ?? 0.92,
    0.45,
    1.85
  );
  const mcIterations = context.monteCarloIterations ?? 5000;
  const modelVersion = context.modelVersion || 'v4.0';
  const raceId = `${race.code || race.number}_${race.distanceMeters}_${raceBreed}`;

  const trackVariantSec = computeCausalTrackVariant(
    race,
    context.causalCardRaces,
    context.hourlyWeather
  );

  const btRatings = computeBradleyTerryRatings(race);
  const paceDists = new Map<string, PaceDistribution>();
  active.forEach((h) => {
    paceDists.set(h.id, inferZeroHashPaceDistribution(h, race));
  });

  let expectedFrontRunners = 0;
  let knownPaceCount = 0;
  paceDists.forEach((pd) => {
    if (pd.known) {
      knownPaceCount++;
      expectedFrontRunners += pd.frontRunner / 100 + (pd.earlyPresser / 100) * 0.45;
    }
  });

  const paceRegime: 'Yavaş' | 'Normal' | 'Sert' =
    knownPaceCount === 0
      ? 'Normal'
      : expectedFrontRunners < 1.35
        ? 'Yavaş'
        : expectedFrontRunners >= 2.75
          ? 'Sert'
          : 'Normal';

  const paceScenarioProbs =
    paceRegime === 'Yavaş'
      ? { slow: 0.5, normal: 0.36, hot: 0.14 }
      : paceRegime === 'Sert'
        ? { slow: 0.14, normal: 0.36, hot: 0.5 }
        : { slow: 0.25, normal: 0.5, hot: 0.25 };

  const paceScenario =
    knownPaceCount === 0
      ? 'Belirsiz Tempo (Koşu geçmişi henüz yok)'
      : paceRegime === 'Yavaş'
        ? 'Düşük Tempo (Kaçak baskısı az — ön grup avantajlı)'
        : paceRegime === 'Sert'
          ? 'Sert Tempo / Pace Savaşı (Ön taraf kalabalık — sprinterlere avantaj)'
          : expectedFrontRunners >= 1.35 && expectedFrontRunners < 1.85
            ? 'Tek Kaçak Senaryosu (Lider tempoyu kontrol edebilir)'
            : 'Dengeli Tempo (Standart Dağılım)';

  const store = context.paramStore || buildParamStoreFromSettings(settings);
  const targetDateYmd = context.referenceDateYmd || race.raceDate;
  const hippoBenchmarks =
    context.hippoBenchmarks ||
    buildHippodromeSurfaceBenchmarks(
      [...(context.causalCardRaces || []), race],
      store.get('speed.hippoBenchK')
    );
  const hippoBenchWeight = store.get('speed.hippoBenchWeight');
  const lateBreakComp = store.get('form.lateBreakComp');
  const closing100Weight = store.get('form.closing100Weight');
  const son800Weight = store.get('form.son800Weight');
  const postMonthStep1 = store.get('form.postMonthStep1');
  const postMonthStep2 = store.get('form.postMonthStep2');
  const postMonthStep3 = store.get('form.postMonthStep3');
  const postMonthWinBoost = store.get('form.postMonthWinBoost');

  const avgFieldHp =
    active.filter((x) => x.handicap > 0).reduce((s, x) => s + x.handicap, 0) /
    Math.max(1, active.filter((x) => x.handicap > 0).length);
  const avgFieldSon20 =
    active.filter((x) => x.son20 > 0).reduce((s, x) => s + x.son20, 0) /
    Math.max(1, active.filter((x) => x.son20 > 0).length);
  const todayCityKey = normalizeHippodromeCityKey(hippodromeCity);
  const todayClassTier = inferClassScore(`${race.type} ${race.groupInfo}`);
  const isHandicapRace = /HANDİKAP|HANDIKAP|\bH\s*\d+/i.test(`${race.type || ''} ${race.groupInfo || ''}`);

  // Build pure Fundamental sub-components per runner (ZERO AGF/GANYAN)
  const perHorseFundamental = active.map((horse) => {
    const sf = computeAdvancedSpeedFigures(
      horse,
      race,
      trackVariantSec,
      context.hourlyWeather,
      targetDateYmd
    );
    const pd = paceDists.get(horse.id)!;
    const distInfo = computeContinuousDistanceCurve(horse, race);
    const fitness = computeBanisterFitnessFatigue(horse, race, targetDateYmd);
    const jq = evaluateJockeyPedigreeAndQuality(horse, race, context.empiricalPriors);
    const btRating = btRatings.get(horse.id) ?? 1500;
    const runningStyle = paceDistToRunningStyle(pd);
    const hippoBench = computeHorseHippodromeBenchmarkSummary(horse, race, hippoBenchmarks, {
      lateBreakComp,
      closing100Weight,
      son800Weight,
      hippoCity: hippodromeCity,
    });
    const postMonth = evaluatePostMonthLayoffState(horse, targetDateYmd, race.code);
    const workJockeyEval = evaluateWorkJockeyGallopSignal(horse, targetDateYmd);
    const postMonthBase =
      postMonth.stepIndexAfterMonthBreak === 1
        ? postMonthStep1
        : postMonth.stepIndexAfterMonthBreak === 2
          ? postMonthStep2
          : postMonth.stepIndexAfterMonthBreak >= 3
            ? postMonthStep3
            : 0;
    const postMonthWinBonus =
      postMonth.stepIndexAfterMonthBreak >= 1
        ? postMonth.wonAfterMonthBreak
          ? postMonthWinBoost
          : postMonth.progressiveImprovementAfterBreak
            ? postMonthWinBoost * 0.52
            : 0
        : 0;
    const postMonthTop5CloseBonus =
      postMonth.inFirstThreePostBreak && postMonth.hadTop5OrCloseAfterBreak
        ? 0.24
        : 0;
    const legacyCycleBoost = postMonthBase + postMonthWinBonus + postMonthTop5CloseBonus;
    const rawCycleStrength = postMonth.layoffCycleStrength || 0;
    const postMonthStepBoost = Number(
      (rawCycleStrength > 0
        ? Math.max(legacyCycleBoost, rawCycleStrength) + (workJockeyEval.matched ? 0.14 : 0)
        : legacyCycleBoost
      ).toFixed(3)
    );

    const trajectory = computeFormTrajectoryProfile(horse, targetDateYmd);
    const effectiveTrendSlope =
      sf.trendSlope !== 0 ? sf.trendSlope * 0.62 + trajectory.slope * 0.85 : trajectory.slope * 1.1;

    const sfScore =
      sf.weightedSF !== null
        ? clamp((sf.weightedSF - 65) * 1.45, 18, 96)
        : clamp(horse.son20 * 3.1, 28, 76);
    const slopeBonus =
      effectiveTrendSlope > 1.0 ? 7.5 : effectiveTrendSlope > 0.35 ? 3.8 : effectiveTrendSlope < -1.2 ? -6.5 : 0;
    const hippoBenchBonus = hippoBench.sampleCount > 0 ? hippoBench.combinedSignal * hippoBenchWeight * 30 : 0;
    const speedClassScore = clamp(sfScore + slopeBonus + hippoBenchBonus, 18, 98);

    const effWeightNow = (horse.weight || 56) - (horse.apprenticeAllowance || 0);
    const pastRacesList = filterPastRacesBeforeRace(horse.pastRaces || [], targetDateYmd, race.code);
    const weightDropKg =
      pastRacesList.length > 0 && pastRacesList[0].weight > 0
        ? pastRacesList[0].weight - effWeightNow
        : 0;
    const weightDropRatingDelta =
      weightDropKg >= 2.0 ? clamp((weightDropKg - 1.0) * (isHandicapRace ? 1.8 : 1.2), 0, 7.5) : 0;
    const ratingScore = clamp(52 + (btRating - 1500) * 0.36 + weightDropRatingDelta, 18, 98);

    let paceFit = 52;
    if (pd.known) {
      if (paceRegime === 'Yavaş') {
        paceFit += (pd.frontRunner + pd.earlyPresser * 0.7 - pd.deepCloser) * 0.42;
      } else if (paceRegime === 'Sert') {
        paceFit += (pd.deepCloser + pd.stalker * 0.6 - pd.frontRunner) * 0.42;
      } else {
        paceFit += (pd.stalker + pd.earlyPresser * 0.5) * 0.25;
      }
    }
    const paceScore = clamp(paceFit * 0.48 + distInfo.targetDistIndex * 0.52, 20, 97);

    const eqDiff =
      pastRacesList.length > 0
        ? diffEquipment(horse.equipment, pastRacesList[0]?.equipment)
        : { tokens: [], added: [], removed: [], changed: false };
    const equipBonus = eqDiff.added.length > 0 ? 3.5 : eqDiff.changed ? 2.0 : 0;

    const calendarProfile = evaluateRaceCalendarProfile(horse, targetDateYmd, race.code);
    const calendarBonus =
      (calendarProfile.consistencyMatchesOptimalGap && !calendarProfile.overworkedRisk ? 4.5 : 0) +
      (calendarProfile.readinessScore >= 82 ? 3.5 : calendarProfile.overworkedRisk ? -5.5 : 0);

    const fitnessScore = clamp(
      50 +
        fitness.readiness * 0.65 +
        (fitness.prepMatchesHistory ? 8 : 0) +
        (fitness.workoutLoadTrend === 'Artıyor' ? 5 : 0) +
        trajectory.score * 6 +
        equipBonus +
        calendarBonus,
      20,
      97
    );

    const lastCityKey = pastRacesList.length > 0 ? normalizeHippodromeCityKey(pastRacesList[0].city) : '';
    const isCityShipper = Boolean(
      todayCityKey &&
        lastCityKey &&
        !lastCityKey.includes(todayCityKey.slice(0, 4)) &&
        !todayCityKey.includes(lastCityKey.slice(0, 4))
    );
    const cameFromMajorShipper =
      isCityShipper && /istanbul|ankara|izmir|adana|bursa/.test(lastCityKey);
    const cityShipContribution = cameFromMajorShipper ? 4.5 : isCityShipper ? 2.5 : 0;

    const pedContribution =
      jq.pedigreePriorScore !== null ? (jq.pedigreePriorScore - 52) * 0.65 : 0;
    const trainerContribution = jq.trainerEdgePct !== null ? jq.trainerEdgePct * 0.85 : 0;
    const jockeyGeneticsScore = clamp(
      50 + jq.jockeyResidualPct * 1.25 + trainerContribution + pedContribution + cityShipContribution,
      22,
      96
    );

    // Track Surface & Soil Moisture Affinity (-1..1, null when insufficient evidence)
    const todaySurfNorm = normSurface(race.surface);
    const weather = context.hourlyWeather;
    const isWetTrack = Boolean(
      weather &&
        (weather.surfaceModifier === 'Yağışlı / Ağır Pist' ||
          weather.surfaceModifier === 'Nemli / Ağırlaşan' ||
          (typeof weather.soilMoisture0to7cm === 'number' && weather.soilMoisture0to7cm >= 0.28) ||
          weather.rain24hMm >= 2.5)
    );
    const surfStatMatch = (horse.surfaceStats || []).find((st) => {
      const c = st.category.toUpperCase();
      if (todaySurfNorm === 'ÇİM') return c.includes('ÇİM') || c.includes('CIM');
      if (todaySurfNorm === 'SENTETİK') return c.includes('SENTETİK');
      return c.includes('KUM');
    });
    const wetRuns = pastRacesList.filter((pr) =>
      /nemli|ağır|yumuşak|ıslak|sulu/i.test(`${pr.trackCondition || ''} ${pr.surface || ''}`)
    );
    const sameSurfRuns = pastRacesList.filter((pr) => pr.surfaceType === todaySurfNorm);
    let surfaceMoistureFit: number | null = null;
    if (surfStatMatch && surfStatMatch.starts > 0) {
      const baseSurfEdge = clamp((surfStatMatch.placeRate - 34) / 45, -0.7, 0.7);
      if (isWetTrack && wetRuns.length > 0) {
        const wetTop3 = wetRuns.filter((r) => r.position >= 1 && r.position <= 3).length / wetRuns.length;
        surfaceMoistureFit = clamp(baseSurfEdge * 0.5 + (wetTop3 - 0.3) * 1.1, -1, 1);
      } else {
        surfaceMoistureFit = baseSurfEdge;
      }
    } else if (sameSurfRuns.length > 0 || (isWetTrack && wetRuns.length > 0)) {
      const pool = isWetTrack && wetRuns.length > 0 ? wetRuns : sameSurfRuns;
      const top3Rate = pool.filter((r) => r.position >= 1 && r.position <= 3).length / pool.length;
      surfaceMoistureFit = clamp((top3Rate - 0.32) * 1.25, -0.85, 0.9);
    }

    // Brohamer Early/Late Energy Balance & Finishing Kick (-1..1, null when no history)
    let energyBalance: number | null = null;
    if (pastRacesList.length > 0) {
      const recent3 = pastRacesList.slice(0, 3);
      const closeFinishes = recent3.filter(
        (r) =>
          r.position >= 1 &&
          r.position <= 4 &&
          (r.position === 1 || (r.secondsBehindWinner !== null && r.secondsBehindWinner !== undefined && r.secondsBehindWinner <= 0.85))
      ).length;
      const recoveredLate = recent3.filter((r) => Boolean(r.lateBreak && r.position <= 5)).length;
      const distStaminaFit =
        (race.distanceMeters || 1400) >= 1700 ? (distInfo.staminaIndex - 54) / 40 : (distInfo.targetDistIndex - 54) / 45;
      energyBalance = clamp(
        (closeFinishes / recent3.length - 0.35) * 0.85 +
          recoveredLate * 0.25 +
          clamp(effectiveTrendSlope / 4, -0.35, 0.35) +
          trajectory.score * 0.25 +
          distStaminaFit * 0.45,
        -1,
        1
      );
    }

    const { preRaceGallops, hasPreRaceWork, latestPreRaceDate } = filterPreRaceGallops(
      horse,
      targetDateYmd,
      24
    );
    const kgs = Math.max(horse.daysSinceLastRace || 0, postMonth.daysBeforeToday || 0);
    const kgsSignal =
      kgs >= 18 && kgs <= 42
        ? 0.85
        : kgs >= 12 && kgs <= 17
          ? 0.45
          : kgs >= 60
            ? postMonth.isDinclikSpecialist
              ? 0.78
              : (postMonth.failed60PlusReturns ?? 0) > 0
                ? -1.08
                : hasPreRaceWork
                  ? -0.68
                  : -0.98
            : kgs >= 45 && fitness.workoutLoadTrend === 'Artıyor'
              ? 0.55
              : kgs > 0 && kgs <= 5
                ? -0.75
                : 0;
    const hasTinyClockEdge =
      hasPreRaceWork &&
      preRaceGallops.some(
        (g) => (g.pacePer200m !== null && g.pacePer200m <= 12.1) || /ç|r/i.test(g.status || '')
      );
    // Score ONLY pre-race workouts:
    // - Doing many gallops has ZERO count advantage (1 valid pre-race work == 10 works)
    // - Primary focus: (1) is horse worked before race? (2) did the actual race jockey ride the work?
    const galopSignal = !hasPreRaceWork
      ? 0
      : Number(
          clamp(
            0.58 +
              (workJockeyEval.matched ? (workJockeyEval.latestWorkMatched ? 0.56 : 0.40) : 0) +
              (hasTinyClockEdge ? 0.05 : 0),
            0,
            1.22
          ).toFixed(3)
        );
    const workoutReadiness = {
      preRaceWorked: hasPreRaceWork,
      raceJockeyWorked: workJockeyEval.matched,
      latestWorkDate: latestPreRaceDate,
      label: hasPreRaceWork
        ? workJockeyEval.matched
          ? 'İdmanlı · Kendi Jokeyi'
          : 'İdmanlı'
        : 'Güncel İdman Yok',
    };

    let classDropBoost = 0;
    if (pastRacesList.length > 0) {
      const recentTier =
        pastRacesList
          .slice(0, 2)
          .reduce((acc, r) => acc + inferClassScore(`${r.raceClass} ${r.group}`), 0) /
        Math.min(2, pastRacesList.length);
      const tierDrop = recentTier - todayClassTier;
      const pastHps = pastRacesList
        .slice(0, 3)
        .map((r) => r.fieldAvgHp)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const pastFieldHpAvg =
        pastHps.length > 0 ? pastHps.reduce((a, b) => a + b, 0) / pastHps.length : 0;
      const hpDropDelta = avgFieldHp > 0 && pastFieldHpAvg > 0 ? pastFieldHpAvg - avgFieldHp : 0;
      if (tierDrop >= 0.8 || hpDropDelta >= 5) {
        classDropBoost = clamp(tierDrop * 0.35 + Math.max(0, hpDropDelta) * 0.045, 0.25, 1.35);
      } else if (tierDrop <= -2.0 && pastRacesList[0].position > 3) {
        classDropBoost = -0.35;
      }
    }

    // Koşu görmüşlük + son koşularda yakın/başarılı derece + yükselen form tespiti (AGF'siz!)
    const recent3Past = pastRacesList.slice(0, 3);
    const hasPostLayoffPrep =
      pastRacesList.length >= 2 &&
      pastRacesList[0].dateTimestamp > 0 &&
      pastRacesList[1].dateTimestamp > 0 &&
      (pastRacesList[0].dateTimestamp - pastRacesList[1].dateTimestamp) / 86400_000 >= 40 &&
      kgs > 0 &&
      kgs <= 35;
    const hasCloseOrFastRecentRun = recent3Past.some(
      (pr) =>
        pr.position <= 3 ||
        (pr.position <= 5 &&
          ((pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined && pr.secondsBehindWinner <= 1.65) ||
            Boolean(pr.lateBreak)))
    );
    const son6TopRun = parseSon6(horse.lastSix).slice(-3).some((p) => p.pos >= 1 && p.pos <= 3);
    const hasKosuGormePlusForm =
      ((hasPostLayoffPrep || (pastRacesList.length >= 1 && kgs >= 8 && kgs <= 38)) &&
        (hasCloseOrFastRecentRun ||
          Boolean(postMonth.inFirstThreePostBreak && postMonth.hadTop5OrCloseAfterBreak) ||
          effectiveTrendSlope >= 0.65 ||
          (sf.weightedSF !== null && sf.weightedSF >= 74))) ||
      (pastRacesList.length === 0 && trajectory.score >= 0.35 && son6TopRun);

    const hasConditionSynergy =
      (surfaceMoistureFit !== null && surfaceMoistureFit >= 0.14) ||
      distInfo.targetDistIndex >= 64 ||
      jq.jockeyResidualPct >= 2.0 ||
      workJockeyEval.matched ||
      (jq.trainerEdgePct !== null && jq.trainerEdgePct >= 2.5) ||
      classDropBoost >= 0.35 ||
      weightDropKg >= 2.5 ||
      isCityShipper ||
      eqDiff.changed ||
      Boolean(trajectory.equipmentChangeNote) ||
      (horse.handicap > 0 && effWeightNow <= 55.5);

    const fundInput: FundamentalRaceInputs = {
      horse,
      weightedSF: sf.weightedSF,
      trendSlope: effectiveTrendSlope,
      btRating,
      paceFit,
      targetDistIndex: distInfo.targetDistIndex,
      readiness: fitness.readiness,
      jockeyResidualPct: jq.jockeyResidualPct,
      classDropBoost,
      kgsSignal,
      galopSignal,
      trainerEdgePct: jq.trainerEdgePct,
      surfaceMoistureFit,
      energyBalance,
      hippoBenchEdge: hippoBench.combinedSignal,
      postMonthStepBoost,
      workJockeySignal: workJockeyEval.signal,
    };

    const estimatedPacePer100m =
      sf.expectedTimeSec && sf.weightedSF !== null
        ? Number(
            clamp(
              (sf.expectedTimeSec - ((sf.weightedSF - 100) / 10) * sf.sigmaSec) /
                Math.max(8, (race.distanceMeters || 1400) / 100),
              5.1,
              8.6
            ).toFixed(2)
          )
        : null;

    const stewardsForHorse: StewardsIncident[] = (race.stewardsReports || []).filter(
      (inc) => inc.horseId === horse.id || inc.startNumber === horse.startNumber
    );

    const dynamicPower = Math.round(
      clamp(
        speedClassScore * 0.3 +
          ratingScore * 0.22 +
          paceScore * 0.18 +
          fitnessScore * 0.18 +
          jockeyGeneticsScore * 0.12,
        15,
        98
      )
    );

    const dna: HorseDnaProfile = {
      dynamicPower,
      maxSpeedIndex: Math.round(speedClassScore),
      lateAccelerationIndex: Math.round(
        clamp(pd.deepCloser * 0.65 + pd.stalker * 0.35 + (sf.trendSlope > 0 ? 12 : 0), 18, 97)
      ),
      surfaceAdaptationIndex: Math.round(distInfo.targetDistIndex),
      currentFitnessIndex: fitness.fitness,
      startReliabilityIndex: Math.round(
        clamp(84 - (horse.pastRaces || []).filter((p) => p.lateBreak).length * 14, 25, 96)
      ),
      staminaIndex: distInfo.staminaIndex,
      distanceFlexibilityIndex: distInfo.flexibilityIndex,
      uncertaintySigma: jq.uncertaintySigma,
      dataQualityScore: jq.dataQualityScore,
      dataQualityGrade: jq.dataQualityGrade,
      speedFigure: sf,
      paceDistribution: pd,
      fitnessFatigue: fitness,
      distanceCurve: distInfo.curve,
      bradleyTerryRating: Math.round(btRating),
      jockeyResidualPct: jq.jockeyResidualPct,
      pedigreePriorScore: jq.pedigreePriorScore,
      pedigreeHasEvidence: jq.pedigreeHasEvidence,
      stewardsIncidents: stewardsForHorse,
      missingDataNotes: jq.missingDataNotes,
    };

    const paceBeta = pd.known
      ? Number((((pd.deepCloser - pd.frontRunner) / 100) * 0.55).toFixed(3))
      : 0;

    const rawBtSec = parseTimeSec(horse.bestTime);
    const adjBestTimeSec =
      rawBtSec && rawBtSec > 35 ? rawBtSec + (horse.bestTimeDiffHippodrome ? 0.85 : 0) : null;

    const targetDistMeters = race.distanceMeters || 1400;
    const sameHippoSurfDistRuns = pastRacesList.filter((pr) => {
      const prCity = normalizeHippodromeCityKey(pr.city);
      const cityMatches = Boolean(
        todayCityKey &&
          prCity &&
          (prCity === todayCityKey ||
            prCity.includes(todayCityKey.slice(0, 4)) ||
            todayCityKey.includes(prCity.slice(0, 4)))
      );
      const distMatches = Math.abs((pr.distance || targetDistMeters) - targetDistMeters) <= 250;
      return cityMatches && pr.surfaceType === todaySurfNorm && distMatches;
    });
    let courseMasteryLogit = 0;
    if (sameHippoSurfDistRuns.length >= 2) {
      const nRuns = sameHippoSurfDistRuns.length;
      const wins = sameHippoSurfDistRuns.filter((r) => r.position === 1).length;
      const top3 = sameHippoSurfDistRuns.filter((r) => r.position >= 1 && r.position <= 3).length;
      courseMasteryLogit = clamp(
        (wins / nRuns - 0.14) * 0.28 + (top3 / nRuns - 0.36) * 0.16,
        -0.1,
        0.18
      );
    } else if (pastRacesList.length === 0 && surfStatMatch && surfStatMatch.starts >= 3) {
      const firstsCount = Number.isFinite(surfStatMatch.firsts) ? surfStatMatch.firsts : 0;
      const placeRatePct = Number.isFinite(surfStatMatch.placeRate) ? surfStatMatch.placeRate : 0;
      const shrunkWin = (firstsCount + 0.5) / (surfStatMatch.starts + 4);
      const shrunkPlace =
        ((surfStatMatch.starts * placeRatePct) / 100 + 1.2) /
        (surfStatMatch.starts + 4);
      courseMasteryLogit = clamp(
        (shrunkWin - 0.12) * 0.32 + (shrunkPlace - 0.33) * 0.16,
        -0.09,
        0.14
      );
    }

    const equipCloseSynergyLogit =
      eqDiff.added.length > 0 &&
      pastRacesList.length > 0 &&
      pastRacesList[0].position >= 1 &&
      pastRacesList[0].position <= 5 &&
      (pastRacesList[0].position <= 3 ||
        (pastRacesList[0].secondsBehindWinner !== null &&
          pastRacesList[0].secondsBehindWinner !== undefined &&
          pastRacesList[0].secondsBehindWinner <= 1.4))
        ? 0.09
        : 0;

    return {
      horse,
      breed: resolveCanonicalBreed(`${race.type} ${race.groupInfo}`, horse.age, horse.breed || raceBreed),
      fundInput,
      sf,
      pd,
      fitness,
      jq,
      surfaceMoistureFit,
      energyBalance,
      adjBestTimeSec,
      courseMasteryLogit,
      equipCloseSynergyLogit,
      galopSignal,
      workoutReadiness,
      workJockeySignal: workJockeyEval.signal,
      hasKosuGormePlusForm,
      hasConditionSynergy,
      hasClassDrop: classDropBoost >= 0.25,
      hasEquipmentSwitch: eqDiff.changed,
      effWeightNow,
      runningStyle,
      estimatedPacePer100m,
      dna,
      paceBeta,
      hippoBenchSignal: hippoBench.combinedSignal,
      hippoBenchClosingDelta: hippoBench.avgClosing100Delta,
      postMonth,
      postMonthStepBoost,
      calendarProfile,
      trajectory,
      expectedSec:
        sf.expectedTimeSec ||
        estimateReferenceTimeSec(
          race.distanceMeters || 1400,
          race.surface,
          race.type,
          horse.weight || 56,
          horse.age,
          context.hourlyWeather,
          raceBreed
        ),
      speedClassScore,
      ratingScore,
      paceScore,
      fitnessScore,
      jockeyGeneticsScore,
    };
  });

  // Compute AGF-free Group Balance Factor & Average Field Weight
  const avgFieldWeight =
    perHorseFundamental.reduce((s, x) => s + (x.effWeightNow || 56), 0) /
    Math.max(1, perHorseFundamental.length);
  const validSpeedScores = perHorseFundamental.map((x) => x.speedClassScore);
  const meanSpeedScore =
    validSpeedScores.reduce((a, b) => a + b, 0) / Math.max(1, validSpeedScores.length);
  const speedStd = Math.sqrt(
    validSpeedScores.reduce((s, v) => s + (v - meanSpeedScore) ** 2, 0) /
      Math.max(1, validSpeedScores.length)
  );
  const validHpsField = active.map((h) => h.handicap).filter((v) => v > 0);
  const meanHpField =
    validHpsField.reduce((a, b) => a + b, 0) / Math.max(1, validHpsField.length);
  const hpStdField = Math.sqrt(
    validHpsField.reduce((s, v) => s + (v - meanHpField) ** 2, 0) /
      Math.max(1, validHpsField.length)
  );
  const isBalancedGroup =
    active.length >= 5 && (speedStd <= 12.0 || (validHpsField.length >= 4 && hpStdField <= 8.0) || isHandicapRace);
  const groupBalanceFactor = isBalancedGroup
    ? clamp(1.26 - Math.max(0, speedStd - 6.5) * 0.025, 1.06, 1.28)
    : clamp(0.96 - Math.max(0, speedStd - 12.5) * 0.02, 0.78, 0.98);

  perHorseFundamental.forEach((item) => {
    if (item.postMonthStepBoost > 0) {
      item.postMonthStepBoost = Number((item.postMonthStepBoost * groupBalanceFactor).toFixed(3));
      item.fundInput.postMonthStepBoost = item.postMonthStepBoost;
    }
  });

  // Extract pure Model A Fundamental vectors (assertFundamentalOnly runs inside!)
  const fundamentalVectors = extractRaceFundamentalFeatures(
    race,
    perHorseFundamental.map((x) => x.fundInput)
  );
  const condWeights = context.conditionalLogitWeights || DEFAULT_CONDITIONAL_LOGIT_WEIGHTS;

  // Pure racing sensitivity multipliers (strictly AGF-free for Model A integrity, sourced from ParamStore)
  const kosuGormeMult = 0.72 + clamp(store.get('form.kosuGormeSens'), 0, 100) / 145;
  const gallopMult = 0.72 + clamp(store.get('speed.galopSharpness'), 0, 100) / 145;
  const condMult = 0.72 + clamp(store.get('people.conditionFitSens'), 0, 100) / 145;
  const fundWeight = store.get('ensemble.fundWeight');
  const clogitWeight = store.get('ensemble.clogitWeight');
  const agfShareCfg = store.get('market.agfShare');

  // Market Vig-Removed Probabilities (Strictly isolated to Model B!)
  const rawGnyImplied = active.map((h) => (h.ganyan > 1 ? 1 / h.ganyan : 0));
  const sumGny = rawGnyImplied.reduce((a, b) => a + b, 0);
  const sumAgf = active.reduce((a, h) => a + Math.max(h.agfPercentage || 0, h.agf2Percentage || 0), 0);

  const weightSum = Math.max(
    1,
    settings.agfWeight +
      settings.formCloseWeight +
      settings.layoffTargetWeight +
      settings.speedGalopWeight +
      settings.handicapCityWeight +
      settings.synergyWeight
  );
  const rawMarketShare = clamp(settings.agfWeight / weightSum, 0.04, 0.36);
  const ceilingShare = clamp(store.get('market.agfCeilingPct') / 100, 0.04, 0.36);
  const marketShare = Math.min(rawMarketShare, ceilingShare);

  const fieldFundHistoryCoverage =
    perHorseFundamental.filter(
      (x) => (x.horse.pastRaces?.length || 0) > 0 || (x.horse.gallops?.length || 0) > 0
    ).length / Math.max(1, perHorseFundamental.length);

  // Couple Model A pillar weights to the 5 calibrated non-AGF core weights (strictly AGF-free!)
  const wForm5 = Math.max(4, settings.formCloseWeight);
  const wLayoff5 = Math.max(4, settings.layoffTargetWeight);
  const wSpeed5 = Math.max(4, settings.speedGalopWeight);
  const wHp5 = Math.max(4, settings.handicapCityWeight);
  const wSyn5 = Math.max(4, settings.synergyWeight);
  const avgNonAgfW = Math.max(1, (wForm5 + wLayoff5 + wSpeed5 + wHp5 + wSyn5) / 5);
  const speedWeightMult = clamp(wSpeed5 / avgNonAgfW, 0.72, 1.38);
  const hpWeightMult = clamp(wHp5 / avgNonAgfW, 0.72, 1.38);
  const fitnessWeightMult = clamp((wForm5 * 0.65 + wLayoff5 * 0.35) / avgNonAgfW, 0.72, 1.38);
  const synWeightMult = clamp(wSyn5 / avgNonAgfW, 0.72, 1.38);
  const paceWeightMult = clamp((wForm5 * 0.45 + wSyn5 * 0.55) / avgNonAgfW, 0.75, 1.32);

  const validBestTimeSecs = perHorseFundamental
    .map((x) => x.adjBestTimeSec)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 35)
    .sort((a, b) => a - b);
  const medianBestTimeSec =
    validBestTimeSecs.length >= 3
      ? validBestTimeSecs[Math.floor(validBestTimeSecs.length / 2)]
      : null;

  const frontRunnerVals = perHorseFundamental
    .map((x) => (x.pd.known ? x.pd.frontRunner : 0))
    .sort((a, b) => b - a);
  const maxFrontRunner = frontRunnerVals[0] ?? 0;
  const secondFrontRunner = frontRunnerVals[1] ?? 0;

  const preCombined = perHorseFundamental.map((item, idx) => {
    const fVec = fundamentalVectors[idx];
    const condLogit = scoreConditionalLogit(fVec, condWeights);
    const drivers = computeFeatureDrivers(fVec, condWeights);
    const condSubScore = clamp(52 + condLogit * 16, 15, 97);

    // Pure Model A fundamental logit (zero AGF/Ganyan/Legacy!)
    // Responds cleanly to calibrated non-AGF weights & precision racing evidence.
    const handFundamental =
      (item.speedClassScore - 52) * 0.021 * speedWeightMult +
      (item.ratingScore - 52) * 0.017 * hpWeightMult +
      (item.paceScore - 52) * 0.013 * paceWeightMult +
      (item.fitnessScore - 52) * 0.013 * fitnessWeightMult * kosuGormeMult +
      (item.jockeyGeneticsScore - 52) * 0.011 * synWeightMult * condMult;

    const trajectoryBoost =
      item.trajectory.score >= 0.35
        ? item.trajectory.score * 0.13
        : item.trajectory.score <= -0.35
          ? item.trajectory.score * 0.13
          : 0;

    // Non-linear verified catalyst interactions (strictly AGF-free)
    const isElitePostLayoffCycle =
      item.postMonth.isDinclikSpecialist ||
      item.postMonth.cyclePatternTag === 'POST_45_2ND' ||
      item.postMonth.cyclePatternTag === 'POST_45_3RD' ||
      item.postMonth.cyclePatternTag === 'POST_45_PEAK_WINNER';
    const multiPillarCombo =
      item.hasKosuGormePlusForm && item.galopSignal >= 0.55 ? 0.11 * kosuGormeMult : 0;
    const calendarEdgeLogit =
      (item.calendarProfile.consistencyMatchesOptimalGap && !item.calendarProfile.overworkedRisk
        ? 0.09
        : 0) +
      (item.calendarProfile.readinessScore >= 84
        ? 0.06
        : item.calendarProfile.overworkedRisk
          ? -0.09
          : 0);
    const evidenceSynergyBoost =
      multiPillarCombo +
      (item.hasKosuGormePlusForm ? 0.09 * kosuGormeMult : 0) +
      (item.galopSignal >= 0.55 ? 0.08 * gallopMult : 0) +
      (item.workJockeySignal > 0 ? item.workJockeySignal * 0.14 * gallopMult : 0) +
      (item.hasConditionSynergy ? 0.06 * condMult : 0) +
      item.postMonthStepBoost * 0.44 * kosuGormeMult +
      (isElitePostLayoffCycle ? 0.16 * kosuGormeMult : 0) +
      item.hippoBenchSignal * hippoBenchWeight * 0.28 +
      trajectoryBoost +
      calendarEdgeLogit +
      item.equipCloseSynergyLogit;

    const runnerHasHistory =
      (item.horse.pastRaces?.length || 0) > 0 || (item.horse.gallops?.length || 0) > 0;
    const aiLearnBoost = evaluateAiLearningBoostForHorse(
      item.horse,
      race,
      context.aiLearningMemory,
      {
        avgWeight: avgFieldWeight,
        avgHp: avgFieldHp,
        avgSon20: avgFieldSon20,
        isHandicapRace,
        isHotPace: paceRegime === 'Sert',
        runningStyle: item.runningStyle,
        hasClassDrop: item.hasClassDrop,
        hasEquipmentSwitch: item.hasEquipmentSwitch,
        postMonthStepBoost: item.postMonthStepBoost,
      }
    );

    // Pure AGF-free Handicap Weight Physics Compensation (lightweight relief vs heavy burden)
    let handicapWeightLogit = 0;
    if (isHandicapRace) {
      const weightEdge = avgFieldWeight - item.effWeightNow;
      if (item.effWeightNow <= 54.5 && weightEdge >= 1.5) {
        handicapWeightLogit = clamp(weightEdge * 0.045 + (item.effWeightNow <= 53.2 ? 0.04 : 0), 0.06, 0.22);
      } else if (item.effWeightNow >= 59.5 && -weightEdge >= 2.5) {
        handicapWeightLogit = -clamp((-weightEdge - 1.5) * 0.03, 0.03, 0.13);
      }
    }

    // Cross-field Best Time peer comparison (especially sharp pre-enrichment, also reinforces history)
    let bestTimePeerLogit = 0;
    if (medianBestTimeSec !== null && item.adjBestTimeSec !== null) {
      const rawBtEdge = clamp(
        ((medianBestTimeSec - item.adjBestTimeSec) / Math.max(0.85, item.sf.sigmaSec)) * 0.08,
        -0.14,
        0.14
      );
      bestTimePeerLogit = (item.horse.pastRaces?.length || 0) > 0 ? rawBtEdge * 0.65 : rawBtEdge;
    }

    // Start Gate / Draw Bias vs Distance & Field Size (AGF-free)
    let drawGateLogit = 0;
    const distMetersNow = race.distanceMeters || 1400;
    const gateNo = item.horse.startGate || 0;
    if (distMetersNow <= 1450 && active.length >= 9 && gateNo > 0) {
      if (gateNo <= 4) {
        const earlySpeed = item.pd.known ? item.pd.frontRunner + item.pd.earlyPresser * 0.6 : 0;
        drawGateLogit = earlySpeed >= 35 ? 0.09 : 0.04;
      } else if (gateNo >= 11 && active.length >= 11) {
        const isCloser = item.pd.known && item.pd.deepCloser >= 34;
        drawGateLogit = isCloser ? -0.02 : -0.09;
      }
    } else if (distMetersNow >= 1900 && active.length >= 11 && gateNo >= 12) {
      const isCloser = item.pd.known && item.pd.deepCloser >= 34;
      drawGateLogit = isCloser ? 0 : -0.04;
    }

    // Tactical Pace Regime Payoff (AGF-free)
    let paceTacticalLogit = 0;
    if (item.pd.known) {
      if (paceRegime === 'Sert') {
        if (item.pd.frontRunner >= 44 && item.pd.deepCloser <= 25) {
          paceTacticalLogit = -0.11;
        } else if (
          item.pd.deepCloser >= 34 &&
          ((item.energyBalance !== null && item.energyBalance >= 0.12) ||
            item.hippoBenchClosingDelta >= 0.03)
        ) {
          paceTacticalLogit = 0.12;
        }
      } else if (paceRegime === 'Yavaş') {
        if (
          item.pd.frontRunner >= 40 &&
          item.pd.frontRunner === maxFrontRunner &&
          maxFrontRunner >= Math.max(22, secondFrontRunner * 1.45)
        ) {
          paceTacticalLogit = 0.13;
        }
      }
    }

    const effectiveGapDays = Math.max(item.horse.daysSinceLastRace || 0, item.postMonth?.daysBeforeToday || 0);
    const isUnproven60Day = effectiveGapDays >= 60 && !item.postMonth?.isDinclikSpecialist;
    const failed60Plus = (item.postMonth?.failed60PlusReturns ?? 0) > 0;
    const longLayoffRustLogit = isUnproven60Day
      ? failed60Plus
        ? -0.58
        : item.galopSignal >= 0.55
          ? -0.36
          : -0.48
      : 0;

    const baseDqScale = runnerHasHistory
      ? clamp(0.76 + (item.dna.dataQualityScore - 48) / 220, 0.72, 1.02)
      : fieldFundHistoryCoverage >= 0.35
        ? 0.56
        : 0.44;
    const dqEvidenceScale = clamp(baseDqScale + aiLearnBoost.sparseHistoryScaleBonus, 0.44, 1.04);

    const fundamentalLogit = Number(
      (
        (handFundamental * fundWeight +
          condLogit * clogitWeight +
          evidenceSynergyBoost +
          handicapWeightLogit +
          bestTimePeerLogit +
          drawGateLogit +
          item.courseMasteryLogit +
          paceTacticalLogit +
          longLayoffRustLogit +
          aiLearnBoost.logitBoost) *
        dqEvidenceScale
      ).toFixed(4)
    );

    // Market sub-model (Model B ONLY) — prioritize AGF over live dropping Ganyan!
    const rawAgf = Math.max(item.horse.agfPercentage || 0, item.horse.agf2Percentage || 0);
    const normAgf = sumAgf > 0 ? (rawAgf / sumAgf) * 100 : 0;
    const normGny = sumGny > 0 ? (rawGnyImplied[idx] / sumGny) * 100 : 0;
    const impliedWinProbPct =
      sumAgf > 0
        ? normAgf * agfShareCfg + (normGny > 0 ? normGny : normAgf) * (1 - agfShareCfg)
        : normGny || 100 / Math.max(1, active.length);
    // Keep AGF invariant when live ganyan drops once AGF pool exists
    const stableImpliedWinProbPct =
      sumAgf > 0 ? normAgf : normGny || 100 / Math.max(1, active.length);
    void impliedWinProbPct;

    const logitDrift = race.samePoolLogitDrift?.[item.horse.id]?.deltaLogit ?? 0;
    const marketScore = clamp(Math.pow(stableImpliedWinProbPct / 54, 0.62) * 95, 18, 98);
    const marketLogit =
      Math.log(clamp(stableImpliedWinProbPct / 100, 0.015, 0.88)) +
      clamp(logitDrift * 0.35, -0.35, 0.35);

    return {
      ...item,
      fVec,
      drivers,
      condSubScore,
      fundamentalLogit,
      marketLogit,
      impliedWinProbPct: stableImpliedWinProbPct,
      marketScore,
      rawAgf,
    };
  });

  // Model A Win Probs: dispersion-calibrated softmax on Fundamental Logits (ZERO market leakage, sums strictly to 100.0%)
  const modelAMax = preCombined.length > 0 ? Math.max(...preCombined.map((x) => x.fundamentalLogit)) : 0;
  const fundT = clamp(temperature * 0.86, 0.68, 1.30);
  const rawFundExps = preCombined.map((x) =>
    Math.exp(clamp((x.fundamentalLogit - modelAMax) / fundT, -25, 25))
  );
  const sumFundExps = rawFundExps.reduce((a, b) => a + b, 0) || 1;
  const modelAProbsPct = normalizeToTargetTenths(
    rawFundExps.map((e) => (e / sumFundExps) * 100),
    100
  );

  // Pure AGF-free Model A rank (1..N) & Saf Güç Score (12..99)
  const maxFundProbPct = Math.max(1, ...modelAProbsPct);
  const fundamentalRankByHorseId = new Map<string, number>();
  [...preCombined]
    .map((item, idx) => ({ id: item.horse.id, prob: modelAProbsPct[idx] ?? 0, logit: item.fundamentalLogit }))
    .sort((a, b) => (b.prob !== a.prob ? b.prob - a.prob : b.logit - a.logit))
    .forEach((entry, rankIdx) => {
      fundamentalRankByHorseId.set(entry.id, rankIdx + 1);
    });

  // Center & soft-cap market logit so inflated AGF chalk cannot bury strong low-AGF runners
  const meanMarketLogit =
    preCombined.length > 0
      ? preCombined.reduce((s, x) => s + x.marketLogit, 0) / preCombined.length
      : 0;
  const meanFundLogit =
    preCombined.length > 0
      ? preCombined.reduce((s, x) => s + x.fundamentalLogit, 0) / preCombined.length
      : 0;

  const surpFactor = clamp(store.get('market.surpriseSens') / 62, 0.0, 1.35);
  const chalkFactor = clamp(store.get('market.chalkPenalty') / 52, 0.0, 1.35);
  const underdogMaxLift = Math.min(0.58, store.get('market.underdogMaxLift'));
  const chalkMaxPenalty = Math.min(0.55, store.get('market.chalkMaxPenalty'));
  const edgeHighlightPct = store.get('ui.edgeHighlightPct');
  const fieldHistoryCoverage = fieldFundHistoryCoverage;

  const combinedItems = preCombined.map((item, idx) => {
    const fundamentalWinProbPct = modelAProbsPct[idx] ?? 0;
    const fundamentalRank = fundamentalRankByHorseId.get(item.horse.id) ?? idx + 1;
    const postLayoffSafGucLift = Math.round(
      Math.min(16, (item.postMonth?.layoffCycleStrength || 0) * 8.5 * (groupBalanceFactor >= 1 ? 1.08 : 0.85))
    );
    const effGapModelB = Math.max(item.horse.daysSinceLastRace || 0, item.postMonth?.daysBeforeToday || 0);
    const isUnproven60DayModelB = effGapModelB >= 60 && !item.postMonth?.isDinclikSpecialist;
    const failed60PlusModelB = (item.postMonth?.failed60PlusReturns ?? 0) > 0;

    const safGucScore = Math.round(
      clamp(
        26 +
          Math.pow(Math.max(0.2, fundamentalWinProbPct) / Math.max(14, maxFundProbPct * 1.05), 0.56) * 48 +
          (item.dna.dynamicPower - 50) * 0.34 +
          postLayoffSafGucLift +
          (fundamentalRank === 1 ? 3 : fundamentalRank === 2 ? 1 : 0) -
          (isUnproven60DayModelB ? (failed60PlusModelB ? 11 : 8) : 0),
        12,
        99
      )
    );
    // Preserve true market odds range so dominant 40-55% favorites are not artificially chopped down
    const centeredMarketLogit =
      isHandicapRace || isBalancedGroup
        ? clamp(item.marketLogit - meanMarketLogit, -2.05, 2.05)
        : clamp(item.marketLogit - meanMarketLogit, -2.35, 2.35);

    const hasPastOrGallop =
      (item.horse.pastRaces?.length || 0) > 0 || (item.horse.gallops?.length || 0) > 0;
    const preEnrichSon6Riser =
      !hasPastOrGallop &&
      parseSon6(item.horse.lastSix).length >= 2 &&
      (item.trajectory.score >= 0.32 || item.horse.son20 >= 14);
    const hasSubstantiveForm =
      hasPastOrGallop ||
      (parseSon6(item.horse.lastSix).length >= 2 && item.horse.son20 >= 14) ||
      preEnrichSon6Riser;

    const isLowAgf =
      (item.rawAgf > 0 && item.rawAgf < 17) ||
      item.horse.agfRank >= 4 ||
      (item.rawAgf === 0 && item.horse.ganyan >= 5.2);

    // Evidence-backed Dark Horse Lift: requires genuine performance pillars, never flat-prior artifacts
    let evidenceCount = 0;
    if (item.hasKosuGormePlusForm) evidenceCount++;
    if (item.galopSignal >= 0.55) evidenceCount++;
    if (item.hasConditionSynergy && hasSubstantiveForm) evidenceCount++;
    if (item.trajectory.score >= 0.30 && hasSubstantiveForm) evidenceCount++;
    if (item.fundamentalLogit >= meanFundLogit + 0.14 && hasSubstantiveForm) evidenceCount++;
    if (
      hasPastOrGallop &&
      item.fundamentalLogit >= meanFundLogit + 0.08 &&
      fundamentalWinProbPct >= item.impliedWinProbPct + 3.0
    ) {
      evidenceCount++;
    }

    let underdogLift = 0;
    if (isLowAgf && !isUnproven60DayModelB && evidenceCount >= 2 && hasSubstantiveForm) {
      const fundEdgeRatio = clamp((fundamentalWinProbPct - item.impliedWinProbPct) / 14, 0, 1.15);
      const pillarStrength =
        (item.hasKosuGormePlusForm ? 0.32 * kosuGormeMult : 0) +
        (item.galopSignal >= 0.55 ? 0.26 * gallopMult : 0) +
        (item.hasConditionSynergy ? 0.18 * condMult : 0) +
        (item.trajectory.score >= 0.30 ? item.trajectory.score * 0.28 : 0) +
        fundEdgeRatio * 0.38 +
        (fundamentalRank <= 2 && hasPastOrGallop ? 0.18 : 0);
      const historyConfidenceMult = hasPastOrGallop
        ? 0.92
        : isHandicapRace && item.effWeightNow <= 54.5
          ? 0.44
          : item.rawAgf > 0 && item.rawAgf < 4.0
            ? 0.14
            : 0.28;
      underdogLift = clamp(pillarStrength * surpFactor * historyConfidenceMult, 0, underdogMaxLift);
    }

    // Vulnerable High-AGF Favorite Dampening — STRICTLY gated on verified fragility or fading evidence
    const isChalkFav = item.horse.agfRank <= 2 || item.rawAgf >= 23;
    let chalkPenalty = 0;
    let chalkFragile = false;
    if (isChalkFav && chalkFactor > 0) {
      const overBetGap = Math.max(0, item.impliedWinProbPct - fundamentalWinProbPct);
      const fatigueOrHeavy =
        isUnproven60DayModelB ||
        (item.effWeightNow >= 60.5 && item.speedClassScore < 68) ||
        (item.horse.daysSinceLastRace > 0 && item.horse.daysSinceLastRace <= 5 && item.fitness.fatigue >= 44) ||
        item.sf.trendSlope <= -1.4 ||
        item.trajectory.score <= -0.38;
      const modelFragile = item.fundamentalLogit < meanFundLogit - 0.08 && fundamentalRank >= 5;
      if (fatigueOrHeavy || (hasPastOrGallop && modelFragile && overBetGap >= 11)) {
        chalkFragile = true;
        const gapPenalty =
          overBetGap >= 11
            ? ((overBetGap - 8.0) / 36) * 0.42 * (modelFragile || fatigueOrHeavy ? 1.0 : 0.45)
            : 0;
        const layoffFragilityBoost = isUnproven60DayModelB ? (failed60PlusModelB ? 0.36 : 0.28) : 0;
        chalkPenalty = clamp(
          (gapPenalty + (fatigueOrHeavy ? 0.34 : 0) + layoffFragilityBoost) * chalkFactor,
          0,
          chalkMaxPenalty + (isUnproven60DayModelB ? 0.18 : 0)
        );
      } else if (!hasPastOrGallop && overBetGap >= 18 && modelFragile && item.trajectory.score <= -0.35) {
        chalkFragile = true;
        chalkPenalty = clamp(((overBetGap - 15) / 45) * 0.18 * chalkFactor, 0, 0.22);
      }
    } else if (isUnproven60DayModelB) {
      chalkPenalty = failed60PlusModelB ? 0.28 : 0.18;
    }

    const agfTrend = computeHistoricalAgfTrend(
      item.horse,
      race,
      sumAgf > 0,
      hasSubstantiveForm &&
        (item.hasKosuGormePlusForm ||
          item.galopSignal >= 0.55 ||
          item.hasConditionSynergy ||
          fundamentalWinProbPct >= item.impliedWinProbPct + 2.5)
    );

    if (agfTrend.isOverhypedRise && (hasPastOrGallop || item.impliedWinProbPct >= 24)) {
      chalkFragile = true;
      chalkPenalty = clamp(chalkPenalty + 0.16 * chalkFactor, 0, chalkMaxPenalty + 0.04);
    }

    // Precision 5-Gate Alignment Check inside Model B (syncs probabilistic PL with calibrated precision rules)
    let precisionGates = 0;
    if ((item.horse.daysSinceLastRace >= 14 && item.horse.daysSinceLastRace <= 42) || item.postMonthStepBoost > 0) {
      precisionGates++;
    }
    if (item.horse.son20 > 0 ? item.horse.son20 >= avgFieldSon20 : item.speedClassScore >= 56) precisionGates++;
    if (item.horse.handicap > 0 ? item.horse.handicap >= avgFieldHp : item.ratingScore >= 55) precisionGates++;
    if (item.hasConditionSynergy) precisionGates++;
    if (item.hasKosuGormePlusForm || item.speedClassScore >= 60) precisionGates++;
    const precisionLogitNudge = hasPastOrGallop
      ? precisionGates === 5
        ? 0.14
        : precisionGates === 4
          ? 0.08
          : precisionGates <= 1
            ? -0.09
            : 0
      : 0;

    // Intelligent Model A <-> AGF Reconciliation Verdict
    let reconciliationTag: ReconciliationTag = 'Dengeli Aday';
    if (chalkFragile && chalkPenalty >= 0.18) {
      reconciliationTag = 'Şişmiş Favori Riski';
    } else if (
      isLowAgf &&
      ((fundamentalWinProbPct >= item.impliedWinProbPct + edgeHighlightPct && evidenceCount >= 2 && hasPastOrGallop) ||
        (fundamentalRank <= 3 && hasPastOrGallop && evidenceCount >= 2) ||
        agfTrend.isValueRebound)
    ) {
      reconciliationTag = 'Değerli Sürpriz';
    } else if ((isChalkFav || item.impliedWinProbPct >= 18) && fundamentalRank <= 4 && !chalkFragile) {
      reconciliationTag = 'Onaylı Favori';
    }

    // Calibrated Coverage- & Surface-Adaptive Bayesian Fusion (Bill Benter style)
    // Market odds serve as a strong prior; fundamental logit nudges proportionally to real data coverage.
    // Retrospective audit (n=260): overriding market without strong history dropped #1 win rate from 29.2% to 12.6%.
    const hasAnyMarketPool = sumAgf > 0 || sumGny > 0;
    const surfNormUpper = String(race.surface || race.surfaceLabel || '').toLocaleUpperCase('tr-TR');
    const isTurfOrSynthSurface =
      surfNormUpper.includes('ÇİM') ||
      surfNormUpper.includes('CIM') ||
      surfNormUpper.includes('TURF') ||
      surfNormUpper.includes('SENTET') ||
      surfNormUpper.includes('POLY');
    const surfaceTrustMult =
      isTurfOrSynthSurface && fieldHistoryCoverage < 0.78 ? 0.80 : 1.0;

    const baseMarketAnchor = hasAnyMarketPool
      ? fieldHistoryCoverage >= 0.55
        ? 1.02
        : 1.38
      : 0;
    const totalMarketWeight = baseMarketAnchor + marketShare * 0.65;
    const dqConfidence = hasPastOrGallop
      ? clamp(0.80 + (item.dna.dataQualityScore - 55) / 200, 0.68, 1.06)
      : 0.42;
    const fundamentalMixWeight =
      (hasAnyMarketPool
        ? fieldHistoryCoverage >= 0.55
          ? 0.50
          : 0.24
        : fieldHistoryCoverage >= 0.5
          ? 0.98
          : 0.68) *
      dqConfidence *
      surfaceTrustMult;

    // Only allow subtle, evidence-backed calibration nudges (no +1.48 logit leaps over healthy AGF #1)
    const calAdjustScale = hasAnyMarketPool
      ? fieldHistoryCoverage >= 0.55 && hasPastOrGallop
        ? 0.58
        : 0.28
      : 1.0;
    const calAdjustLogit =
      (underdogLift - chalkPenalty) * calAdjustScale +
      agfTrend.marketLogitDelta * 0.65 +
      precisionLogitNudge * 0.65;
    const modelBLogit =
      item.fundamentalLogit * fundamentalMixWeight +
      centeredMarketLogit * totalMarketWeight +
      calAdjustLogit;

    // Attribution breakdown for UI transparency (Saf Güç % vs AGF % vs Calibration Delta)
    const fundMass = fundamentalMixWeight * (0.65 + Math.abs(item.fundamentalLogit) * 0.55);
    const mktMass = hasAnyMarketPool
      ? totalMarketWeight * (0.65 + Math.abs(centeredMarketLogit) * 0.45)
      : 0;
    const denomMass = Math.max(0.01, fundMass + mktMass);
    const safGucSharePct = Math.round((fundMass / denomMass) * 100);
    const marketSharePct = hasAnyMarketPool ? Math.max(0, 100 - safGucSharePct) : 0;
    const calibrationDeltaPts = Number((calAdjustLogit * 14).toFixed(1));
    const calSign = calibrationDeltaPts >= 0 ? '+' : '';
    const reconciliationSummary = hasAnyMarketPool
      ? `Saf Güç %${safGucSharePct} · AGF %${marketSharePct} · Kalib. ${calSign}${calibrationDeltaPts}p`
      : `Saf Güç %100 · Kalib. ${calSign}${calibrationDeltaPts}p`;

    const calibratedDetail = {
      safGucSharePct,
      marketSharePct,
      calibrationDeltaPts,
      reconciliationSummary,
    };

    // Sub-model dispersion (0..100) for Low-Confidence warning
    const subScores = [
      item.speedClassScore,
      item.ratingScore,
      item.paceScore,
      item.fitnessScore,
      item.jockeyGeneticsScore,
      item.condSubScore,
    ];
    const meanSub = subScores.reduce((a, b) => a + b, 0) / subScores.length;
    const subStd = Math.sqrt(
      subScores.reduce((s, v) => s + (v - meanSub) ** 2, 0) / subScores.length
    );
    const modelDisagreement = Math.round(clamp(subStd * 3.1, 4, 98));

    const uncertaintyLevel: UncertaintyLevel =
      item.dna.dataQualityGrade === 'D' ||
      item.dna.dataQualityGrade === 'E' ||
      modelDisagreement >= 58 ||
      item.dna.uncertaintySigma >= 1.1
        ? 'Yüksek'
        : item.dna.dataQualityGrade === 'A' && modelDisagreement < 36
          ? 'Düşük'
          : 'Orta';

    return {
      ...item,
      fundamentalWinProbPct,
      fundamentalRank,
      safGucScore,
      calibratedDetail,
      reconciliationTag,
      modelBLogit,
      modelDisagreement,
      uncertaintyLevel,
      agfTrend,
    };
  });

  // Unified Joint Calibrated Plackett–Luce + Monte Carlo Distribution for Model B!
  const plOutput = runJointPlackettLuceMonteCarlo(
    combinedItems.map((x) => ({
      horseId: x.horse.id,
      startNumber: x.horse.startNumber,
      mu: x.modelBLogit / temperature,
      sigma: clamp((x.dna.uncertaintySigma * 0.68 - 0.03) * store.get('sim.sigmaScale'), 0.34, 1.42),
      paceBeta: x.paceBeta,
      expectedSec: x.expectedSec,
    })),
    {
      raceId,
      modelVersion,
      iterations: Math.max(500, mcIterations || 5000),
      paceRegimeWeights: paceScenarioProbs,
    }
  );

  // Compute pure fundamental field superiority gaps across active runners (zero AGF!)
  const safGucSortedDesc = [...combinedItems]
    .map((x) => x.safGucScore)
    .sort((a, b) => b - a);
  const topSafGuc = safGucSortedDesc[0] ?? 50;
  const secondSafGuc = safGucSortedDesc[1] ?? topSafGuc;
  const validPaceVals = combinedItems
    .map((x) => x.estimatedPacePer100m)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const fieldMeanPaceVal =
    validPaceVals.length > 0
      ? validPaceVals.reduce((a, b) => a + b, 0) / validPaceVals.length
      : null;
  const validHpKgVals = combinedItems
    .map((x) => (x.horse.handicap > 0 ? x.horse.handicap / Math.max(46, x.effWeightNow) : 0))
    .filter((v) => v > 0);
  const fieldMeanHpKg =
    validHpKgVals.length > 0
      ? validHpKgVals.reduce((a, b) => a + b, 0) / validHpKgVals.length
      : null;

  const byHorseId = new Map<string, HorseIntelligenceOutput>();
  combinedItems.forEach((item, idx) => {
    const mc = plOutput.byHorseId.get(item.horse.id)!;
    const fundamentalWinProbPct = modelAProbsPct[idx] ?? 0;
    const modelVsMarketEdgePct = Number(
      (fundamentalWinProbPct - item.impliedWinProbPct).toFixed(1)
    );
    const safGucGapVsLeader = item.safGucScore - topSafGuc;
    const safGucGapVsNext =
      item.fundamentalRank === 1 ? item.safGucScore - secondSafGuc : item.safGucScore - topSafGuc;
    const speedEdgeSecPer100 =
      item.estimatedPacePer100m !== null && fieldMeanPaceVal !== null
        ? Number((fieldMeanPaceVal - item.estimatedPacePer100m).toFixed(2))
        : null;
    const horseHpKg =
      item.horse.handicap > 0 ? item.horse.handicap / Math.max(46, item.effWeightNow) : 0;
    const hpKgEdge =
      horseHpKg > 0 && fieldMeanHpKg !== null && fieldMeanHpKg > 0
        ? Number((((horseHpKg - fieldMeanHpKg) / fieldMeanHpKg) * 100).toFixed(1))
        : null;
    const edgeParts: string[] = [];
    if (item.fundamentalRank === 1 && safGucGapVsNext >= 3) {
      edgeParts.push(`Saf Güç #1 (2. adaya +${safGucGapVsNext}p fark)`);
    } else if (safGucGapVsLeader >= -3) {
      edgeParts.push(`Liderle kafa kafaya (${safGucGapVsLeader}p)`);
    } else {
      edgeParts.push(`Liderin ${Math.abs(safGucGapVsLeader)}p gerisinde`);
    }
    if (speedEdgeSecPer100 !== null && Math.abs(speedEdgeSecPer100) >= 0.04) {
      edgeParts.push(
        `hız ${speedEdgeSecPer100 >= 0 ? '+' : ''}${speedEdgeSecPer100.toFixed(2)} sn/100m`
      );
    }
    if (hpKgEdge !== null && Math.abs(hpKgEdge) >= 4) {
      edgeParts.push(`HP/kg ${hpKgEdge >= 0 ? '+' : ''}%${hpKgEdge.toFixed(0)}`);
    }
    const fieldEdgeSummary = {
      safGucGapVsNext,
      safGucGapVsLeader,
      speedEdgeSecPer100,
      hpKgEdge,
      summary: edgeParts.join(' · '),
    };
    const calendarProfileSummary = {
      daysSinceLast: item.calendarProfile.daysSinceLast,
      recentGaps: item.calendarProfile.recentGaps,
      startsLast30d: item.calendarProfile.startsLast30d,
      startsLast60d: item.calendarProfile.startsLast60d,
      cadenceTag: item.calendarProfile.cadenceTag,
      readinessScore: item.calendarProfile.readinessScore,
      summary: item.calendarProfile.summary,
    };

    const e2Bundle = evaluateEngine2Factors({
      horse: item.horse,
      race,
      hippodromeCity,
      raceBreed,
      hourlyWeather: context.hourlyWeather,
      empiricalPriors: context.empiricalPriors,
      stewardsReports: race.stewardsReports,
    });
    const e2Confidence = computeEngine2Confidence({
      factors: e2Bundle.factors,
      validation: e2Bundle.validation,
      fundamentalWinProbPct,
      impliedWinProbPct: Number(item.impliedWinProbPct.toFixed(1)),
      hasMarketPool: sumAgf > 0 || sumGny > 0,
    });

    byHorseId.set(item.horse.id, {
      horseId: item.horse.id,
      breed: item.breed,
      fundamentalLogit: item.fundamentalLogit,
      marketLogit: item.marketLogit,
      fundamentalWinProbPct,
      fundamentalRank: item.fundamentalRank,
      safGucScore: item.safGucScore,
      calibratedDetail: item.calibratedDetail,
      workoutReadiness: item.workoutReadiness,
      postMonthStateLabel:
        item.postMonth.label !== 'Standart Aralık' ? item.postMonth.label : undefined,
      postMonthCycleTag: item.postMonth.cyclePatternTag,
      calendarProfile: calendarProfileSummary,
      fieldEdgeSummary,
      reconciliationTag: item.reconciliationTag,
      winProbPct: mc.winProbPct,
      top2ProbPct: mc.top2ProbPct ?? Math.max(mc.winProbPct, Number((mc.winProbPct * 1.65).toFixed(1))),
      top3ProbPct: mc.top3ProbPct,
      top4ProbPct: mc.top4ProbPct,
      pWinCI: mc.pWinCI || [mc.winProbPct, mc.winProbPct],
      expectedRank: mc.expectedRank || idx + 1,
      rankCI: mc.rankCI || [1, Math.max(1, active.length)],
      scenarioSensitivity: {
        slow: mc.slowPaceWinPct,
        normal: mc.normalPaceWinPct,
        hot: mc.fastPaceWinPct,
      },
      impliedWinProbPct: Number(item.impliedWinProbPct.toFixed(1)),
      modelVsMarketEdgePct,
      runningStyle: item.runningStyle,
      estimatedPacePer100m: item.estimatedPacePer100m,
      uncertaintyLevel: item.uncertaintyLevel,
      modelDisagreement: item.modelDisagreement,
      drivers: item.drivers,
      fundamentalVector: item.fVec,
      dna: item.dna,
      monteCarlo: mc,
      agfTrend: item.agfTrend,
      subModelProbs: {
        speedClass: Math.round(item.speedClassScore),
        rating: Math.round(item.ratingScore),
        pace: Math.round(item.paceScore),
        fitness: Math.round(item.fitnessScore),
        jockeyGenetics: Math.round(item.jockeyGeneticsScore),
        conditionalLogit: Math.round(item.condSubScore),
        market: Math.round(item.marketScore),
      },
      engine2Factors: e2Bundle.factors,
      engine2Confidence: e2Confidence,
      engine2Validation: e2Bundle.validation,
    });
  });

  // Race-level data quality summary
  const avgDQ =
    combinedItems.length > 0
      ? Math.round(
          combinedItems.reduce((s, x) => s + x.dna.dataQualityScore, 0) / combinedItems.length
        )
      : 0;
  const avgDisagree =
    combinedItems.length > 0
      ? combinedItems.reduce((s, x) => s + x.modelDisagreement, 0) / combinedItems.length
      : 0;
  const raceDQGrade: DataQualityGrade =
    avgDQ >= 82 ? 'A' : avgDQ >= 65 ? 'B' : avgDQ >= 48 ? 'C' : avgDQ >= 30 ? 'D' : 'E';
  const missingCounter = new Map<string, number>();
  combinedItems.forEach((x) => {
    x.dna.missingDataNotes.forEach((n) => {
      missingCounter.set(n, (missingCounter.get(n) || 0) + 1);
    });
  });
  const missingSummary = Array.from(missingCounter.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([msg, cnt]) => `${msg} (${cnt}/${combinedItems.length})`);

  void hippodromeCity;
  void buildDeterministicSeed;
  return {
    raceBreed,
    trackVariantSec,
    paceScenario,
    paceRegime,
    paceScenarioProbs,
    calibrationTemperature: Number(temperature.toFixed(2)),
    monteCarloIterations: plOutput.iterations,
    seed: plOutput.seed,
    sampledOrders: plOutput.sampledOrders,
    dataQualitySummary: {
      avgScore: avgDQ,
      grade: raceDQGrade,
      lowConfidence: avgDQ < 52 || avgDisagree >= 55,
      missingSummary,
    },
    byHorseId,
  };
}

/**
 * Computes historical vs. today AGF support shift and direction strictly for the
 * Market / Model B layer & Scoring Layer (NEVER called inside Model A fundamentals).
 * Uses `pastRaces[].agfPct` (when enriched) or takeout-adjusted implied AGF `82 / ganyan`,
 * and stays invariant to live today `horse.ganyan` whenever the race has an AGF pool.
 */
export function computeHistoricalAgfTrend(
  horse: Horse,
  race?: Race,
  hasRaceAgfPool?: boolean,
  hasSolidFormOverride?: boolean
): AgfTrendSummary {
  const poolExists =
    typeof hasRaceAgfPool === 'boolean'
      ? hasRaceAgfPool
      : Boolean(race?.horses?.some((h) => !h.scratched && (h.agfPercentage > 0 || h.agf2Percentage > 0)));

  const rawTodayAgf = Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
  const todayAgfPct = Number(
    (poolExists
      ? rawTodayAgf
      : rawTodayAgf > 0
        ? rawTodayAgf
        : horse.ganyan > 1
          ? Math.min(65, Math.max(1, 82 / Math.max(1.15, horse.ganyan)))
          : 0
    ).toFixed(1)
  );

  const pastRaces = horse.pastRaces || [];
  const recencyWeights = [1.55, 1.3, 1.05, 0.85, 0.7, 0.55];
  let weightedSum = 0;
  let weightTotal = 0;
  let previousAgfPct: number | null = null;
  let historySamples = 0;

  pastRaces.slice(0, 6).forEach((pr, idx) => {
    const sampleAgf =
      pr.agfPct && pr.agfPct > 0
        ? Math.min(72, Math.max(0.5, pr.agfPct))
        : pr.ganyan > 1
          ? Math.min(65, Math.max(1, 82 / Math.max(1.15, pr.ganyan)))
          : null;
    if (sampleAgf === null) return;
    if (previousAgfPct === null) previousAgfPct = Number(sampleAgf.toFixed(1));
    const w = recencyWeights[idx] ?? 0.55;
    weightedSum += sampleAgf * w;
    weightTotal += w;
    historySamples++;
  });

  const historicalAgfAvgPct =
    weightTotal > 0 ? Number((weightedSum / weightTotal).toFixed(1)) : null;

  const agf2MinusAgf1 =
    horse.agfPercentage > 0 && horse.agf2Percentage > 0
      ? horse.agf2Percentage - horse.agfPercentage
      : 0;
  const sessionDrift = race?.samePoolAgfDrift?.[horse.id] ?? 0;
  const samePoolDeltaPct = Number((agf2MinusAgf1 + sessionDrift).toFixed(1));

  const agfShiftPct =
    historicalAgfAvgPct !== null
      ? Number((todayAgfPct - historicalAgfAvgPct).toFixed(1))
      : samePoolDeltaPct;

  const agfRecentStepPct =
    previousAgfPct !== null
      ? Number((todayAgfPct - previousAgfPct).toFixed(1))
      : samePoolDeltaPct;

  const effectiveShift = agfShiftPct + samePoolDeltaPct * 0.45;
  const direction: AgfTrendSummary['direction'] =
    effectiveShift >= 2.0 ? 'Yükselen' : effectiveShift <= -2.0 ? 'Düşen' : 'Sabit';

  const recentRuns = pastRaces.slice(0, 3);
  const recentTop4Count = recentRuns.filter((r) => r.position >= 1 && r.position <= 4).length;
  const hasCloseRecent = recentRuns.some(
    (r) =>
      r.position <= 3 ||
      (r.secondsBehindWinner !== null &&
        r.secondsBehindWinner !== undefined &&
        r.secondsBehindWinner <= 1.35)
  );
  const hasSolidForm =
    typeof hasSolidFormOverride === 'boolean'
      ? hasSolidFormOverride
      : recentTop4Count >= 1 || hasCloseRecent || horse.son20 >= 14;

  let scoreContribution = 0;
  let marketLogitDelta = 0;
  let isValueRebound = false;
  let isConfirmedRise = false;
  let isOverhypedRise = false;
  let rationale = 'AGF desteği önceki koşularıyla dengeli seyrediyor';

  if (historicalAgfAvgPct !== null) {
    const hasStepAcceleration =
      previousAgfPct !== null && todayAgfPct >= previousAgfPct + 2.0 && agfShiftPct >= 2.5;
    if (effectiveShift >= 2.5 && (hasSolidForm || samePoolDeltaPct >= 0.7)) {
      isConfirmedRise = true;
      const strength = Math.min(1, effectiveShift / 13);
      const stepBoost = hasStepAcceleration ? 0.55 : 0;
      const poolBoost = samePoolDeltaPct >= 1.2 ? 0.45 : 0;
      scoreContribution = Number((1.15 + strength * 2.7 + stepBoost + poolBoost).toFixed(1));
      marketLogitDelta = Number(
        Math.min(0.38, 0.10 + strength * 0.24 + (hasStepAcceleration ? 0.04 : 0)).toFixed(3)
      );
      rationale = `Önceki koşulardaki %${historicalAgfAvgPct.toFixed(1)} ortalamadan bugün %${todayAgfPct.toFixed(1)}'e form destekli piyasa yükselişi (+${agfShiftPct.toFixed(1)})`;
    } else if (effectiveShift >= 8.0 && todayAgfPct >= 22 && !hasSolidForm) {
      isOverhypedRise = true;
      const bloat = Math.min(1, (effectiveShift - 7) / 14);
      scoreContribution = Number((-1.4 - bloat * 1.8).toFixed(1));
      marketLogitDelta = Number((-0.16 - bloat * 0.18).toFixed(3));
      rationale = `Eski AGF normuna (%${historicalAgfAvgPct.toFixed(1)}) göre şişkin yükseliş (+${agfShiftPct.toFixed(1)}), ancak son form zayıf`;
    } else if (historicalAgfAvgPct >= 13.0 && agfShiftPct <= -3.5 && todayAgfPct < 17 && hasSolidForm) {
      isValueRebound = true;
      const discount = Math.min(1, Math.abs(agfShiftPct) / 15);
      scoreContribution = Number((1.8 + discount * 2.6).toFixed(1));
      marketLogitDelta = Number((0.18 + discount * 0.22).toFixed(3));
      rationale = `Eski yüksek AGF (%${historicalAgfAvgPct.toFixed(1)}) → bugün %${todayAgfPct.toFixed(1)} ile unutulmuş değer adayı`;
    } else if (agfShiftPct <= -3.0 && !hasSolidForm && todayAgfPct < 10) {
      scoreContribution = -0.8;
      marketLogitDelta = -0.08;
      rationale = `AGF desteği önceki ortalamasına (%${historicalAgfAvgPct.toFixed(1)}) göre geriliyor (${agfShiftPct.toFixed(1)})`;
    } else if (samePoolDeltaPct >= 0.8) {
      isConfirmedRise = true;
      const poolStrength = Math.min(1, samePoolDeltaPct / 4);
      scoreContribution = Number((0.9 + poolStrength * 1.1).toFixed(1));
      marketLogitDelta = Number((0.09 + poolStrength * 0.11).toFixed(3));
      rationale = `Seans içi AGF havuzunda taze yükseliş (+${samePoolDeltaPct.toFixed(1)})`;
    }
  } else if (samePoolDeltaPct >= 0.8) {
    isConfirmedRise = true;
    const poolStrength = Math.min(1, samePoolDeltaPct / 4);
    scoreContribution = Number((1.0 + poolStrength * 1.1).toFixed(1));
    marketLogitDelta = Number((0.10 + poolStrength * 0.11).toFixed(3));
    rationale = `2. AGF ve havuz akışında +${samePoolDeltaPct.toFixed(1)} puanlık yükselen ilgi`;
  } else if (samePoolDeltaPct <= -1.2) {
    scoreContribution = -0.6;
    marketLogitDelta = -0.06;
    rationale = `Havuz içinde AGF desteği hafif geriliyor (${samePoolDeltaPct.toFixed(1)})`;
  }

  return {
    todayAgfPct,
    historicalAgfAvgPct,
    previousAgfPct,
    agfShiftPct,
    agfRecentStepPct,
    samePoolDeltaPct,
    direction,
    historySamples,
    scoreContribution,
    marketLogitDelta,
    isValueRebound,
    isConfirmedRise,
    isOverhypedRise,
    rationale,
  };
}

// Keep backward-compatible alias export for any legacy callers
export const evaluateRaceIntelligence2 = evaluateRaceIntelligence4;
