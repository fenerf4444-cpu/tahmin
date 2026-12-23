export interface PastRace {
  date: string;
  dateTimestamp: number;
  city: string;
  distance: number;
  surface: string;
  surfaceType: 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER';
  time: string;
  timeSeconds: number | null;
  speedPer100m: number | null;
  position: number;
  jockey: string;
  weight: number;
  equipment: string;
  startGate: number;
  ganyan: number;
  group: string;
  raceClass: string;
  handicap: number;
  prize: string;
  s20: number;
  trackCondition: string;
  raceType: string;
  // Deep Race Detail from TJK GunlukYarisSonuclari / ebayi sonuclar JSON
  raceCode?: string;
  margin?: string;
  winnerTime?: string;
  winnerTimeSeconds?: number | null;
  secondsBehindWinner?: number | null;
  lateBreak?: string;
  son800?: string; // Legacy display string (race-level SON800 from TJK)
  raceSon800?: string; // Explicitly race-level last 800m sectional (not individual horse split)
  fieldAvgHp?: number;
  raceRunnerCount?: number;
  agfPct?: number;
  agfRank?: number;
  availableAt?: string;
}

export type BreedType = 'İngiliz' | 'Arap' | 'Bilinmiyor';
export type RunningStyleType = 'Kaçak' | 'Takipçi' | 'Sprinter' | 'UNKNOWN';
export type DataQualityGrade = 'A' | 'B' | 'C' | 'D' | 'E';
export type UncertaintyLevel = 'Düşük' | 'Orta' | 'Yüksek';
export type IngestMode = 'LIVE' | 'RECONSTRUCTED' | 'UNKNOWN';
export type EngineViewMode = 'v4' | 'compare';
export type SimScenarioMode = 'En Olası Senaryo' | 'Tek Senaryo' | 'Rastgele Çekim';

export type ProviderStatus =
  | 'AVAILABLE'
  | 'UNCONFIGURED'
  | 'BLOCKED'
  | 'STALE'
  | 'SCHEMA_CHANGED'
  | 'QUOTA_EXHAUSTED'
  | 'DISABLED';

export type LinkKind =
  | 'SECTIONAL'
  | 'STEWARDS'
  | 'CSV'
  | 'TRACK_REPORT'
  | 'PEDIGREE'
  | 'ENTRIES'
  | 'DECLARATIONS'
  | 'HANDICAP'
  | 'WORKOUT'
  | 'JOCKEY_STATS'
  | 'TRAINER_STATS'
  | 'REPLAY';

export interface TjkDiscoveredLink {
  kind: LinkKind;
  url: string;
  label: string;
  parentUrl: string;
}

export interface ProviderResult<T> {
  data: T | null;
  fetchedAt: string;
  eventAt: string | null;
  publishedAt: string | null;
  availableAt: string | null;
  availabilityEvidence: string;
  sourceType: string;
  ingestMode: IngestMode;
  quality: DataQualityGrade;
  rawHash: string;
  httpStatus?: number;
  errors: string[];
}

export interface ProviderMetaEntry {
  id: string;
  name: string;
  category: 'TJK_FREE' | 'WEATHER' | 'LICENSED_PAID' | 'LOCAL_ARCHIVE';
  status: ProviderStatus;
  verificationState: 'tested' | 'legacy_unverified' | 'indexed' | 'documented' | 'blocked' | 'disabled';
  endpointPattern: string;
  lastCheckedAt: string | null;
  lastHttpStatus: number | null;
  son800Scope?: 'RACE_LEVEL_UNVERIFIED' | 'INDIVIDUAL_VERIFIED';
  note: string;
}

export interface DataQualityLogEntry {
  id: string;
  providerId: string;
  raceKey?: string;
  timestampUtc: string;
  quality: DataQualityGrade;
  message: string;
  errors: string[];
}

export interface FeatureDriverItem {
  feature: string;
  label: string;
  contribution: number;
  direction: 'up' | 'down';
}

export interface HorseDrivers {
  up: FeatureDriverItem[];
  down: FeatureDriverItem[];
}

export interface PaceDistribution {
  frontRunner: number;  // 0..100
  earlyPresser: number; // 0..100
  stalker: number;      // 0..100
  midfield: number;     // 0..100
  deepCloser: number;   // 0..100
  confidence: number;   // 0..100
  known: boolean;
  dominantLabel: string;
}

export interface SpeedFigureSummary {
  latestSF: number | null;
  bestSF: number | null;
  weightedSF: number | null;
  trendSlope: number; // Points per race (+ rising, - fading)
  trendLabel: 'Yükselen Form' | 'Dengeli' | 'Gerileyen' | 'Bilinmiyor';
  trackVariantSec: number;
  expectedTimeSec: number | null;
  sigmaSec: number;
}

export interface DistanceCurvePoint {
  distance: number;
  index: number; // 0..100
  observed: boolean;
  sampleCount: number;
}

export interface FitnessFatigueState {
  fitness: number;   // 0..100
  fatigue: number;   // 0..100
  readiness: number; // -50..+100 (Fitness - Fatigue)
  workoutLoadTrend: 'Artıyor' | 'Dengeli' | 'Düşük' | 'Veri Yok';
  prepMatchesHistory: boolean;
  note: string;
}

export type StewardsIncidentType =
  | 'INTERFERENCE'
  | 'LATE_BREAK'
  | 'WIDE_TRIP'
  | 'DNF'
  | 'DISQUALIFIED'
  | 'HEALTH_EVENT'
  | 'PROTEST'
  | 'JOCKEY_PENALTY'
  | 'OTHER';

export interface StewardsIncident {
  horseId: string | null;
  horseName?: string;
  startNumber?: string;
  raceId: string | null;
  raceDate?: string;
  incidentType: StewardsIncidentType;
  racePhase: 'START' | 'EARLY' | 'TURN' | 'FINAL_STRAIGHT' | 'POST_RACE' | 'UNKNOWN';
  severity: number | null; // 0..1
  source: 'TJK_STEWARDS_REPORT' | 'TJK_SONUCLAR_JSON' | 'TJK_PENALTY_HTML';
  publishedAt: string | null;
  extractionConfidence: number; // 0..1
  verified: boolean;
  description: string;
}

export interface HourlyWeatherMetrics {
  rain3hMm: number;
  rain6hMm: number;
  rain24hMm: number;
  rain72hMm: number;
  windSpeedKmh: number;
  windDirDeg: number;
  windGustsKmh?: number | null;
  surfacePressureHpa?: number | null;
  soilMoisture0to7cm?: number | null;
  tempC: number | null;
  humidityPct: number | null;
  surfaceModifier: 'Kuru / Hızlı' | 'Hafif Nemli' | 'Nemli / Ağırlaşan' | 'Yağışlı / Ağır Pist';
  source: 'OPEN_METEO_HIST_FORECAST' | 'OPEN_METEO_ARCHIVE' | 'OPEN_METEO_FORECAST' | 'TJK_ONLY';
  ingestMode?: IngestMode;
  forecastIssuedAtUtc?: string;
  fetchedAt: number;
}

export interface EntityEmpiricalStat {
  key: string;
  label: string;
  starts: number;
  wins: number;
  top3: number;
  winRatePct: number;
  top3RatePct: number;
  shrunkTop3EdgePct: number;
}

export interface EmpiricalEntityPriors {
  jockeys: Record<string, EntityEmpiricalStat>;
  trainers: Record<string, EntityEmpiricalStat>;
  sires: Record<string, EntityEmpiricalStat>;
  computedAtMs: number;
  sampleRaces: number;
}

export interface MonteCarloScenarioSummary {
  iterations: number;
  seed?: number;
  winProbPct: number;
  top2ProbPct?: number;
  top3ProbPct: number;
  top4ProbPct: number;
  pWinCI?: [number, number];
  expectedRank?: number;
  rankCI?: [number, number];
  slowPaceWinPct: number;
  normalPaceWinPct: number;
  fastPaceWinPct: number;
  expectedFinishTimeSec: number;
  finishTimeStdSec: number;
}

export interface HorseDnaProfile {
  dynamicPower: number; // 0..100
  maxSpeedIndex: number;
  lateAccelerationIndex: number;
  surfaceAdaptationIndex: number;
  currentFitnessIndex: number;
  startReliabilityIndex: number;
  staminaIndex: number;
  distanceFlexibilityIndex: number;
  uncertaintySigma: number;
  dataQualityScore: number; // 0..100
  dataQualityGrade: DataQualityGrade;
  speedFigure: SpeedFigureSummary;
  paceDistribution: PaceDistribution;
  fitnessFatigue: FitnessFatigueState;
  distanceCurve: DistanceCurvePoint[];
  bradleyTerryRating: number; // centered ~1500
  jockeyResidualPct: number;
  pedigreePriorScore: number | null; // null when pedigree data missing (no fake 50!)
  pedigreeHasEvidence?: boolean;
  stewardsIncidents: StewardsIncident[];
  missingDataNotes: string[];
}

export interface MarketSnapshotEntry {
  snapshotId: string;
  date: string;
  hippoKey: string;
  raceNumber: number;
  capturedAt: number;
  scheduledRaceTime?: string;
  minutesBeforePost?: number | null;
  poolType: 'AGF1' | 'AGF2' | 'GANYAN';
  horses: Array<{
    horseId: string;
    startNumber: string;
    agf1: number;
    agf2: number;
    ganyan: number;
  }>;
}

export interface SamePoolLogitDriftEntry {
  deltaLogit: number;
  deltaPct: number;
  poolType: 'AGF1' | 'AGF2' | 'GANYAN';
  minutesBeforePost: number | null;
}

export interface GallopRecord {
  date: string;
  dateTimestamp: number;
  hippodrome: string;
  surface: string;
  workType: string; // Galop, Sprint, Kenter
  status: string; // R (Rahat), Ç (Çalışarak), HÇ
  jockey: string;
  t1400?: string;
  t1200?: string;
  t1000?: string;
  t800?: string;
  t600?: string;
  t400?: string;
  t200?: string;
  pacePer200m: number | null; // Seconds per 200m from fastest split
}

export interface SurfaceStat {
  category: string;
  starts: number;
  firsts: number;
  seconds: number;
  thirds: number;
  fourths: number;
  fifths: number;
  earnings: string;
  winRate: number;
  placeRate: number;
}

export interface HorseHistoryData {
  horseId: string;
  pastRaces: PastRace[];
  surfaceStats: SurfaceStat[];
  gallops: GallopRecord[];
  fetchedAt: number;
  rawHash?: string;
}

export type UiThemeMode = 'neumorphic' | 'rams' | 'eink';

export type EngineMode = 'legacy' | 'v3' | 'selfcal' | 'compare';
export type CalibrationControlMode = 'auto' | 'approved' | 'suggest_only' | 'locked';
export type SelfCalLifecycleState =
  | 'OBSERVE'
  | 'CANDIDATE'
  | 'SHADOW'
  | 'PROMOTED'
  | 'ROLLED_BACK'
  | 'REJECTED';
export type ModelVsMarketVerdict = 'MODEL_BETTER' | 'MARKET_BETTER' | 'NO_DIFFERENCE';
export type ReconciliationTag =
  | 'Onaylı Favori'
  | 'Değerli Sürpriz'
  | 'Şişmiş Favori Riski'
  | 'Dengeli Aday';

export interface AlgorithmSettings {
  agfWeight: number;          // AGF & Market foundation (default 18)
  formCloseWeight: number;    // Recent form & close-finish prep (default 22)
  layoffTargetWeight: number; // Race spacing & 45+ day target cycle (default 12)
  speedGalopWeight: number;   // Past speed figures & TJK gallops (default 18)
  handicapCityWeight: number; // HP, weight drops & city shipping (default 18)
  synergyWeight: number;      // Surface, distance, jockey & equipment (default 12)
  simulationLuckPct: number;  // Scenario variance multiplier in 3D simulation (default 20)
  softmaxTemperature?: number; // Learned probability calibration temperature T (default 0.90)
  // Advanced Calibration & Anti-Chalk Underdog Elevation Controls
  agfCeilingPct?: number;          // Max effective AGF share in Model B blend (5..35, default 16)
  surpriseSensitivity?: number;    // Evidence-backed low-AGF elevation (0..100, default 72)
  kosuGormeSensitivity?: number;   // Prep-run + close-margin/good-time sensitivity (0..100, default 74)
  gallopSharpnessWeight?: number;  // Sharp TJK idman/galop sensitivity (0..100, default 70)
  conditionFitSensitivity?: number;// Weight/HP/surface/distance/jockey fit (0..100, default 74)
  chalkPenaltyStrength?: number;   // Vulnerable high-AGF favorite dampening (0..100, default 62)
  // Self-Calibrating Registry Controls
  engineMode?: EngineMode;
  controlMode?: CalibrationControlMode;
  altiliUnitPrice?: number;
  paramOverrides?: Record<string, number>;
  lockedParamKeys?: string[];
  learnedFeatureWeights?: Record<string, number>;
  learnedWeightSource?: 'walk_forward' | 'classic';
}

export const DEFAULT_ALGORITHM_SETTINGS: AlgorithmSettings = {
  agfWeight: 26,
  formCloseWeight: 20,
  layoffTargetWeight: 11,
  speedGalopWeight: 16,
  handicapCityWeight: 16,
  synergyWeight: 11,
  simulationLuckPct: 20,
  softmaxTemperature: 0.90,
  agfCeilingPct: 28,
  surpriseSensitivity: 42,
  kosuGormeSensitivity: 74,
  gallopSharpnessWeight: 70,
  conditionFitSensitivity: 74,
  chalkPenaltyStrength: 38,
  altiliUnitPrice: 1.25,
};

export type AlgorithmWeightKey = keyof Omit<
  AlgorithmSettings,
  | 'simulationLuckPct'
  | 'softmaxTemperature'
  | 'agfCeilingPct'
  | 'surpriseSensitivity'
  | 'kosuGormeSensitivity'
  | 'gallopSharpnessWeight'
  | 'conditionFitSensitivity'
  | 'chalkPenaltyStrength'
  | 'engineMode'
  | 'controlMode'
  | 'altiliUnitPrice'
  | 'paramOverrides'
  | 'lockedParamKeys'
  | 'learnedFeatureWeights'
  | 'learnedWeightSource'
>;

export interface ScoreFactor {
  key?: AlgorithmWeightKey;
  label: string;
  score: number;
  max: number;
  ratio?: number; // 0..1 raw normalized criterion ratio before weight multiplication
  note: string;
}

export interface RivalComparisonNote {
  rivalStartNumber: string;
  rivalName: string;
  meetingDate: string;
  city: string;
  distance: number;
  surface: string;
  horsePos: number;
  rivalPos: number;
  horseTime?: string;
  rivalTime?: string;
  horseWeight?: number;
  rivalWeight?: number;
  horseWonDuel: boolean;
  deltaSec: number | null;
  weightSwingKg: number;
  raceCode: string; // Verified common TJK race code required
}

export interface ExpertPerspective {
  layoffVerdict: string;
  layoffDetail: string;
  gallopPostLayoffScore: 'Çok Değerli' | 'Değerli' | 'Standart' | 'Eksik';
  sameSurfaceSpeedRank: number | null;
  sameSurfaceSpeedTotal: number;
  sameSurfaceAvgPace: number | null;
  fieldBestPace: number | null;
  fieldBestHorseLabel?: string;
  sameSurfaceVerdict: string;
  jockeySurfaceVerdict: string;
  handicapAgfVerdict: string;
  headToHead: RivalComparisonNote[];
}

export interface AltiliLegHorse {
  horse: Horse;
  role: 'Tek' | 'Favori' | 'Rakip' | 'Sürpriz';
}

export type RacePowerBalanceLabel =
  | 'Net Favorili'
  | 'İki Atlı'
  | 'Dengeli'
  | 'Çok Dengeli'
  | 'Kaotik';

export interface AltiliLegPick {
  raceIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  isBanko: boolean;
  legNote: string;
  guidanceTag?: 'Sağlam Banko' | 'Az Atla Favori + Sürpriz' | 'Sürpriz Odaklı' | 'Dengeli Geçiş';
  coveragePct?: number;
  legDifficulty?: 'Banko' | 'Dengeli' | 'Zorlu';
  effectiveFieldSize?: number;
  powerBalanceLabel?: RacePowerBalanceLabel;
  marketConsensus?: boolean;
  horses: AltiliLegHorse[];
}

export interface AltiliTemplate {
  id: 'ekonomik' | 'genis' | 'riskli';
  title: string;
  subtitle: string;
  styleTag: string;
  combinationCount: number;
  estimatedHitPct?: number;
  avgCoveragePct?: number;
  bankoCount?: number;
  legs: AltiliLegPick[];
  summaryNote: string;
}

export interface DashboardSpotlightPick {
  type: 'banko' | 'bomba';
  raceIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  horse: Horse;
  headline: string;
  rationale: string;
  confidenceGapPct?: number;
  reliabilityLabel?: string;
}

export interface DashboardDoublePick {
  raceIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  horseA: Horse;
  horseB: Horse;
  headline: string;
  rationale: string;
}

export interface GanyanTemplatePick {
  raceIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  horse: Horse;
  category: 'Banko Ganyan' | 'Değerli Ganyan' | 'Bomba Ganyan';
  rationale: string;
}

export interface HippodromeDashboardSummary {
  altiliWindowLabel: string;
  hasDualAltili: boolean;
  templates: AltiliTemplate[];
  topBanko: DashboardSpotlightPick | null;
  bombs: DashboardSpotlightPick[];
  surpriseDoubles: DashboardDoublePick[];
  ganyanTemplates: GanyanTemplatePick[];
}

export interface ScoreBreakdown {
  total: number;
  v1LegacyScore?: number;
  isHistoryEnriched: boolean;
  confidence: 'Yüksek' | 'Orta' | 'Ön Analiz';
  factors: ScoreFactor[];
  insights: string[]; // Key analytical highlights
  runningStyle: RunningStyleType;
  estimatedPacePer100m: number | null;
  impliedWinProbPct?: number; // Vig-removed market probability
  winProbPct?: number;        // Model B calibrated win probability from joint PL (sums to 100%)
  fundamentalWinProbPct?: number; // Model A fundamental win probability (zero AGF/Ganyan, sums to 100%)
  top2ProbPct?: number;       // Joint PL calibrated Top-2 (İkili) probability
  top3ProbPct?: number;       // Joint PL calibrated Top-3 probability
  top4ProbPct?: number;       // Joint PL calibrated Top-4 probability
  pWinCI?: [number, number];
  expectedRank?: number;
  rankCI?: [number, number];
  modelVsMarketEdgePct?: number; // Model A - Vig-removed Market %
  dataQualityScore?: number;  // 0..100
  dataQualityGrade?: DataQualityGrade;
  uncertaintyLevel?: UncertaintyLevel;
  modelDisagreement?: number; // 0..100 dispersion across sub-models
  scenarioSensitivity?: { slow: number; normal: number; hot: number };
  drivers?: HorseDrivers;
  breed?: BreedType;
  calibrationStatus?: 'calibrated' | 'research_only';
  dna?: HorseDnaProfile;
  monteCarlo?: MonteCarloScenarioSummary;
  subModelProbs?: {
    speedClass: number;
    rating: number;
    pace: number;
    fitness: number;
    jockeyGenetics: number;
    conditionalLogit?: number;
    market: number;
  };
  calibrationTemperature?: number;
  fundamentalRank?: number;    // 1..N rank purely from AGF-free Model A
  safGucScore?: number;        // 10..99 calibrated pure AGF-free athletic strength score
  calibratedDetail?: {
    safGucSharePct: number;
    marketSharePct: number;
    calibrationDeltaPts: number;
    reconciliationSummary: string;
  };
  reconciliationTag?: ReconciliationTag; // Model A vs AGF verdict
  relativeScore?: number;      // clamp(5, 99, round(100 * P_win / max(P_win)))
  surpriseIndex?: number;     // 0..100 surprise/upset potential score
  surpriseSignals?: string[]; // Specific triggers why a longshot could upset favorites
  restCycleLabel?: string;    // Rest & prep-run status (e.g., Dinlendi + Koşu Gördü, Taze Dinlenmiş)
  workoutReadiness?: {
    preRaceWorked: boolean;
    raceJockeyWorked: boolean;
    latestWorkDate?: string | null;
    label: string;
  };
  postMonthStateLabel?: string; // 1+ Month (>=30g) progressive layoff tracker label
  postMonthCycleTag?: string;   // Cycle tag (DINCLIK_UZMANI, POST_45_2ND, POST_45_3RD, POST_45_PEAK_WINNER, etc.)
  longLayoffWarning?: string;   // Upfront alert for >=60d layoff lacking proven Dinçlik win (or confirmed Dinçlik note)
  longLayoffSeverity?: 'risk' | 'dinclik';
  hippoBenchmarkNote?: string;  // Hippodrome+Surface+Breed+Distance normalized speed/S800/S600 summary
  standardDeltaPer100m?: number | null;
  son800DeltaPer100m?: number | null;
  son600DeltaPer100m?: number | null;
  h2hSummary?: {
    wins: number;
    losses: number;
    ties: number;
    label: string;
  };
  formTrendScore?: number;      // -1..+1 multi-race (up to 20 starts) form trajectory score
  formTrajectoryLabel?: 'Güçlü Yükseliş' | 'Yükselen Form' | 'Dengeli' | 'Düşüş Eğilimi' | 'Belirgin Gerileme';
  engineCompareNote?: string;   // Cross-engine (SelfCal vs V4 Temel vs Legacy) spread & agreement note
  engineScores?: { selfcal: number; v3: number; legacy: number };
  agfTrend?: AgfTrendSummary; // Historical vs today AGF shift & scoring contribution
  expertPerspective?: ExpertPerspective;
  calendarProfile?: {
    daysSinceLast: number;
    recentGaps: number[];
    startsLast30d: number;
    startsLast60d: number;
    cadenceTag:
      | 'Taze Dinlenmiş'
      | 'İdeal Döngü'
      | 'Hedef Yarış (2./3. Koşu)'
      | 'Dinçlik Penceresi'
      | 'Sık Yarış Riski'
      | 'Uzun Ara Dönüşü'
      | 'İlk Start / Veri Az';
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

export interface AgfTrendSummary {
  todayAgfPct: number;
  historicalAgfAvgPct: number | null;
  previousAgfPct: number | null;
  agfShiftPct: number;          // todayAgfPct - historicalAgfAvgPct
  agfRecentStepPct: number;     // todayAgfPct - previousAgfPct
  samePoolDeltaPct: number;     // AGF2 - AGF1 + session drift
  direction: 'Yükselen' | 'Düşen' | 'Sabit';
  historySamples: number;
  scoreContribution: number;    // Points impact on v1/scoring layer
  marketLogitDelta: number;     // Bounded Model B logit impact
  isValueRebound: boolean;      // Former high-AGF horse now discounted in market
  isConfirmedRise: boolean;     // Rising AGF backed by form/recent runs
  isOverhypedRise: boolean;     // Sharp AGF spike without recent form backing
  rationale: string;
}

export interface OfficialHorseResult {
  rank: number;
  time: string;
  margin: string;
  ganyan?: number;
  agfPct?: number;
  agfRank?: number;
  lateBreak?: string;
}

export interface SimulatedResultRow {
  id: string;
  startNumber: string;
  name: string;
  jockey: string;
  color: string;
  rank: number;
  marginLabel: string;
  runningStyle: string;
  score: number;
  agfPct?: number;
  agfRank?: number;
  bulletinRank?: number;
  luckModifierPct: number;
  finishTimeMs: number | null;
  officialTimeStr: string;
}

export interface SimulatedRaceResult {
  raceKey: string;
  hippodromeName: string;
  city: string;
  raceNumber: number;
  raceTime: string;
  distanceMeters: number;
  surface: string;
  luckPct: number;
  scenarioMode?: SimScenarioMode;
  simulatedAt: number;
  rows: SimulatedResultRow[];
}

export interface Horse {
  id: string; // TJK KOD
  key?: string;
  name: string;
  jockey: string;
  jockeyCode?: string;
  origin: string;
  father: string;
  mother: string;
  sireCode?: string;
  broodmareSire: string;
  breed?: BreedType;
  weight: number;
  extraWeight: number;
  apprenticeAllowance: number;
  startNumber: string; // Original TJK Program No (never altered!)
  startGate: number;   // Start box / Kulvar
  age: string;
  coatColor: 'doru' | 'al' | 'kır' | 'yağız' | 'yağız-doru';
  sex: string;
  equipment: string;
  lastSix: string;
  lastSixClean: string;
  son20: number;
  agfPercentage: number;
  agf2Percentage: number;
  agfRank: number;
  ganyan: number;
  handicap: number;
  daysSinceLastRace: number; // KGS
  bestTime?: string; // Horse's own ENIYIDERECE
  bestTimeDesc?: string;
  bestTimeDiffHippodrome?: boolean;
  owner?: string;
  trainer?: string;
  trainerCode?: string;
  formaUrl?: string;
  scratched: boolean;
  stablemate: string | false;
  predictionScore: number;
  scoreBreakdown?: ScoreBreakdown;
  pastRaces?: PastRace[];
  surfaceStats?: SurfaceStat[];
  gallops?: GallopRecord[];
  officialResult?: OfficialHorseResult;
}

export interface Race {
  number: number;
  code: string;
  raceDate?: string;
  time: string;
  distance: string;
  distanceMeters: number;
  type: string;
  groupInfo: string;
  breed?: BreedType;
  surface: string;
  surfaceLabel: string;
  bestTime: string;
  bestTimeDesc: string;
  prizes: string[];
  horses: Horse[];
  agfOdds: Record<string, number>;
  paceScenario?: string;
  paceScenarioProbs?: { slow: number; normal: number; hot: number };
  hasOfficialResults?: boolean;
  trackVariantSec?: number;
  benchmarkSummary?: {
    scopeLabel: string;
    cityLabel: string;
    surface: string;
    breed: BreedType;
    distBandLabel: string;
    avgSpeedPer100m: number;
    avgSon800Sec: number | null;
    avgSon600Sec: number | null;
    sampleCount: number;
  };
  stewardsReports?: StewardsIncident[];
  chronometricLinks?: Array<{ label: string; url: string }>;
  discoveredLinks?: TjkDiscoveredLink[];
  samePoolAgfDrift?: Record<string, number>; // Horse ID -> same-pool AGF delta over session
  samePoolLogitDrift?: Record<string, SamePoolLogitDriftEntry>;
  dataQualitySummary?: {
    avgScore: number;
    grade: DataQualityGrade;
    lowConfidence: boolean;
    missingSummary: string[];
  };
  snapshotMeta?: {
    snapshotId: string;
    modelVersion: string;
    seed: number;
    ingestMode: IngestMode;
    predictionTimeIso: string;
  };
  monteCarloMeta?: {
    iterations: number;
    seed?: number;
    paceRegime: 'Yavaş' | 'Normal' | 'Sert';
    simulatedAt: number;
    sampledOrders?: {
      mostLikely: string[];
      singleDraw: string[];
      randomDraw: string[];
    };
  };
}

export interface WeatherInfo {
  text: string;
  temperature: number | null;
  humidity: number | null;
  isNight: boolean;
  turfCondition: string;
  dirtCondition: string;
  turfWeight: number;
  dirtWeight: number;
  hourly?: HourlyWeatherMetrics;
}

export interface AltiliPayoutInfo {
  window: 'first' | 'second';
  label: string;
  amountTl: number;
  winnersLabel?: string;
}

export interface Hippodrome {
  name: string;
  city: string;
  key: string;
  code?: string;
  date: string;
  weather?: WeatherInfo;
  races: Race[];
  altiliPayouts?: {
    first?: AltiliPayoutInfo;
    second?: AltiliPayoutInfo;
  };
}

export interface FullResponse {
  success: boolean;
  error?: string;
  dateStr?: string;
  hippodromes: Hippodrome[];
}

export interface PredictionSnapshotRunner {
  horseId: string;
  startNumber: string;
  name: string;
  breed: BreedType;
  pWin: number;
  pTop2?: number;
  pTop3: number;
  pTop4: number;
  pFundamental: number;
  pMarket: number;
  expectedRank: number;
  rankCI: [number, number];
  dataQuality: DataQualityGrade;
  v1LegacyScore: number;
}

export interface PredictionSnapshot {
  snapshotId: string;
  raceId: string;
  raceDate: string;
  hippoKey: string;
  raceNumber: number;
  cutoffUtc: string;
  createdAtUtc: string;
  ingestMode: IngestMode;
  modelVersion: string;
  modelHash: string;
  rosterHash: string;
  featureHash: string;
  sourceHashes: string[];
  seed: number;
  frozenRunners: PredictionSnapshotRunner[];
  outcomeResolution?: {
    resolvedAtUtc: string;
    officialRanksByHorseId: Record<string, number>;
    winnerHorseId: string | null;
  };
}

export interface ModelVersionEntry {
  versionId: string;
  status: 'champion' | 'challenger' | 'research_only' | 'rolled_back';
  createdAtMs: number;
  modelHash: string;
  calibratedSettings: AlgorithmSettings;
  softmaxTemperature: number;
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Record<string, number>;
  sampleCount: number;
  daysAnalyzed: number;
  afterLogLoss: number;
  marketLogLoss: number;
  afterBrier: number;
  ecePct: number;
  promotionReason: string;
  psiDriftScore?: number;
  empiricalPriors?: EmpiricalEntityPriors;
}

export interface CalibrationFactorStat {
  key: AlgorithmWeightKey;
  label: string;
  previousWeight: number;
  calibratedWeight: number;
  delta: number;
  winnerEdge: number;     // Average criterion advantage of Top-3 horses vs rest of field
  top3HitRatePct: number; // How often the field's #1 horse in this criterion finished Top-3
  rationale: string;
}

export interface CalibrationHorseReason {
  horseId: string;
  startNumber: string;
  name: string;
  jockey: string;
  officialRank: number;
  officialTime: string;
  officialMargin: string;
  ganyan: number;
  agfPct: number;
  agfRank: number;
  prevAlgoRank: number;
  calibratedAlgoRank: number;
  prevScore: number;
  calibratedScore: number;
  topReasons: string[];
  dominantFactorLabel: string;
}

export interface CalibrationRaceAnalysis {
  id: string;
  date: string;
  dateFormatted: string;
  hippodromeName: string;
  city: string;
  raceNumber: number;
  distanceMeters: number;
  surface: string;
  breed?: BreedType;
  raceType: string;
  runnerCount: number;
  winnerWasUpset: boolean;
  prevTop1Hit: boolean;
  calibratedTop1Hit: boolean;
  prevTop3CoverageCount: number; // How many of actual Top-3 were in algo Top-4
  calibratedTop3CoverageCount: number;
  top3Finishers: CalibrationHorseReason[];
  summaryNote: string;
}

export interface CalibrationMetrics {
  top1WinRatePct: number;
  top1PlaceRatePct: number; // Algo #1 finished Top-3
  top3CoveragePct: number;  // % of actual Top-3 horses ranked inside Algo Top-4
  meanWinnerRank: number;   // Average predicted rank of actual race winner (lower is better)
  logLoss?: number;         // -mean(log(p_winner))
  brierScore?: number;      // mean(sum((p_i - y_i)^2))
  ecePct?: number;          // Expected Calibration Error (%)
  mrr?: number;             // Mean Reciprocal Rank (0..1)
}

export interface CalibrationBucketStat {
  rangeLabel: string;
  predictedAvgPct: number;
  actualWinRatePct: number;
  sampleCount: number;
}

export interface WalkForwardFoldSummary {
  foldIndex: number;
  trainDatesLabel: string;
  testDatesLabel: string;
  testRaceCount: number;
  testLogLoss: number;
  marketLogLoss: number;
  testBrier: number;
  top1WinRatePct: number;
  top3CoveragePct: number;
}

export interface CalibrationFailureReason {
  id: string;
  title: string;
  count: number;
  sharePct: number;
  explanation: string;
  exampleRaces: string[];
}

export interface CalibrationWinningTrait {
  id: string;
  label: string;
  description: string;
  top4RatePct: number;
  restRatePct: number;
  edgePct: number;
  top4Count: number;
}

export interface CalibrationBulletinMatch {
  hippodromeIndex: number;
  raceIndex: number;
  hippodromeName: string;
  raceNumber: number;
  raceTime: string;
  distanceMeters: number;
  surface: string;
  horseId: string;
  startNumber: string;
  horseName: string;
  jockey: string;
  predictionScore: number;
  algoRank: number;
  agfPct: number;
  ganyan: number;
  kgs: number;
  restCycleLabel: string;
  matchedTraits: string[];
  matchStrength: number; // 0..100 combined DNA alignment + calibrated win prob
  winProbPct?: number;
}

export interface BootstrapConfidenceInterval {
  meanDeltaLogLossVsPrev: number;   // prev - after (>0 means improved)
  ci95VsPrev: [number, number];
  meanDeltaLogLossVsMarket: number; // market - after (>0 means beats market)
  ci95VsMarket: [number, number];
  resamples: number;
}

export interface PromotionGateResult {
  promoted: boolean;
  status: 'champion' | 'research_only';
  minSampleMet: boolean;
  logLossImproved: boolean;
  eceNotWorse: boolean;
  beatsMarketBaseline: boolean;
  reason: string;
}

export interface AiCalibrationSyncReport {
  status: 'synced' | 'error' | 'skipped';
  model?: string;
  generatedAt?: number;
  strategySummary: string;
  emphasisDirections: string[];
  humanIntuitionNotes?: string[];
  externalInsights?: string[];
  externalSources?: Array<{ title: string; url: string }>;
  knobChangesSummary: string;
  riskNote?: string;
  appliedVsQuantitative: boolean;
  errorMsg?: string;
}

export interface SelfCalSegmentSummary {
  dimension: string;
  segment: string;
  n: number;
  logLoss: number;
  slope: number;
  shrunkSlope: number;
  flag: 'OK' | 'OVERCONFIDENT' | 'UNDERCONFIDENT' | 'WORSE_THAN_OVERALL' | 'TOO_FEW';
}

export interface SelfCalAblationSummary {
  group: string;
  label: string;
  deltaLoss: number;
  lo: number;
  hi: number;
  verdict: 'USEFUL' | 'USELESS' | 'HARMFUL';
  prunedCandidate: boolean;
}

export interface SelfCalParamChangeSummary {
  key: string;
  group: string;
  from: number;
  to: number;
  deltaLogLossIfReverted: number | null;
  reason: string;
}

export interface SelfCalReadinessGroup {
  group: string;
  label: string;
  requiredRaces: number;
  currentRaces: number;
  poolingWeight: number;
  ready: boolean;
}

export interface SelfCalSummaryReport {
  state: SelfCalLifecycleState;
  stateReason: string;
  controlMode: CalibrationControlMode;
  engineMode: EngineMode;
  paramHash: string;
  nTrials: number;
  calibrationReady: boolean;
  readinessGroups: SelfCalReadinessGroup[];
  scorecard: {
    n: number;
    logLoss: number;
    brier: number;
    ece: number;
    top1: number;
    top3: number;
    top4: number;
    mrr: number;
    vsUniform: number;
    vsMarket?: {
      mean: number;
      lo: number;
      hi: number;
      verdict: ModelVsMarketVerdict;
    };
  };
  segments: SelfCalSegmentSummary[];
  ablations: SelfCalAblationSummary[];
  drift: {
    psiScore: number;
    psiStatus: 'calm' | 'warn' | 'alarm';
    pageHinkleyAlarm: boolean;
    pageHinkleyAlarmIndex: number | null;
    pageHinkleyMaxStat: number;
  };
  antiLeakAudit: {
    placeboPassed: boolean;
    placeboDiffLo: number;
    placeboDiffHi: number;
    timeShiftPassed: boolean;
    timeShiftGain: number;
    canaryPassed: boolean;
    canaryHash: string;
  };
  lockbox: {
    daysHeldOut: number;
    raceCount: number;
    datesLabel: string;
    openedQuarterly: boolean;
    logLoss: number | null;
    marketLogLoss: number | null;
    verdict: ModelVsMarketVerdict | 'LOCKED_UNOPENED';
  };
  paramChanges: SelfCalParamChangeSummary[];
  revertedParams: string[];
  surpriseErrorClusters: Array<{
    cluster: string;
    raceCount: number;
    meanSurprisal: number;
    lift: number;
  }>;
  shadowCount?: number;
  shadowRequired?: number;
}

export type CalibrationEngineId =
  | 'bilimsel'
  | 'usta'
  | 'form'
  | 'hiz_derece'
  | 'piyasa'
  | 'dengeli'
  | 'bilimsel_wf';

export interface CalibrationEngineSummary {
  id: CalibrationEngineId;
  label: string;
  subLabel: string;
  top1Pct: number;
  top3Pct: number;
  logLoss: number;
  raceCount: number;
  isWalkForward?: boolean;
}

export interface HippodromeEngineMatrixRow {
  hippodromeName: string;
  city: string;
  raceCount: number;
  rates: Record<CalibrationEngineId, number>;
  bestEngineId: CalibrationEngineId;
}

export interface DailyEngineMatrixRow {
  dateStr: string; // YYYYMMDD
  dateLabel: string; // DD.MM
  raceCount: number;
  rates: Record<CalibrationEngineId, number>;
  bestEngineId: CalibrationEngineId;
}

export interface LearnedFeatureWeightItem {
  key: string;
  label: string;
  initialWeight: number;
  learnedWeight: number;
  delta: number;
}

export interface TrackStandardRow {
  hippodrome: string;
  surface: string;
  breed: string;
  distanceMeters: number;
  raceCount: number;
  mean100mSec: number;
  std100mSec: number;
  meanSon800Sec: number | null;
}

export interface CalibrationBenchmarkBundle {
  generatedAt: number;
  totalRaces: number;
  daysAnalyzed: number;
  engines: CalibrationEngineSummary[];
  hippoMatrix: HippodromeEngineMatrixRow[];
  dailyMatrix: DailyEngineMatrixRow[];
  learnedWeightsClassic: LearnedFeatureWeightItem[];
  learnedWeightsWalkForward: LearnedFeatureWeightItem[];
  walkForwardLiveFeatureWeights: Record<string, number>;
  classicLiveFeatureWeights: Record<string, number>;
  trackStandards: TrackStandardRow[];
}

export interface CalibrationReport {
  generatedAt: number;
  daysAnalyzed: number;
  datesAnalyzed: string[];
  totalRacesAnalyzed: number;
  upsetRatePct: number;
  upsetTop4HitRatePct?: number;
  previousSettings: AlgorithmSettings;
  calibratedSettings: AlgorithmSettings;
  beforeMetrics: CalibrationMetrics;
  afterMetrics: CalibrationMetrics;
  marketBaselineMetrics?: CalibrationMetrics;
  calibrationTemperature?: number;
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Record<string, number>;
  bootstrapCI?: BootstrapConfidenceInterval;
  promotionGate?: PromotionGateResult;
  psiDriftScore?: number;
  modelVersionId?: string;
  walkForwardFolds?: WalkForwardFoldSummary[];
  calibrationCurveBuckets?: CalibrationBucketStat[];
  factorStats: CalibrationFactorStat[];
  winningTraits?: CalibrationWinningTrait[];
  bulletinMatches?: CalibrationBulletinMatch[];
  failureReasons?: CalibrationFailureReason[];
  raceAnalyses: CalibrationRaceAnalysis[];
  insights: string[];
  empiricalPriors?: EmpiricalEntityPriors;
  aiSync?: AiCalibrationSyncReport;
  selfCalSummary?: SelfCalSummaryReport;
  engine2Backtest?: Engine2BacktestSummary;
  benchmarkBundle?: CalibrationBenchmarkBundle;
}

export interface ArchivedPredictionEntry {
  rank: number; // 1..4
  horseId: string;
  startNumber: string;
  name: string;
  jockey: string;
  score: number;
  agfPct: number;
  agfRank: number;
  runningStyle: string;
  officialRank: number | null; // Resolved once official results arrive
}

export interface ArchivedOfficialFinish {
  rank: number; // 1..6
  horseId: string;
  startNumber: string;
  name: string;
  jockey: string;
  time: string;
  margin: string;
  ganyan: number;
  agfPct: number;
  agfRank: number;
  lateBreak: string;
  appPredRank: number | null; // 1..4 if horse was in App Top-4 predictions
  appScore: number | null;
}

export interface ArchivedRacePrediction {
  archiveId: string;
  ownerId: string;
  raceDate: string; // YYYYMMDD
  raceDateFormatted: string; // DD.MM.YYYY
  hippodromeKey: string;
  hippodromeName: string;
  city: string;
  raceNumber: number;
  raceTime: string;
  distanceMeters: number;
  surface: string;
  breed?: BreedType;
  ingestMode?: IngestMode;
  isYesterdayOrPast: boolean;
  hasOfficialResults: boolean;
  top1WinHit: boolean;
  top1PlaceHit: boolean;
  top3InTop4Count: number;
  top4Predictions: ArchivedPredictionEntry[];
  officialTop6: ArchivedOfficialFinish[];
  settingsSnapshot: AlgorithmSettings;
  createdAtMs: number;
  updatedAtMs: number;
}

export type GanyanBotPresetId =
  | 'sync_main'
  | 'balanced_expert'
  | 'surprise_prep'
  | 'target_gallop'
  | 'sharp_banko';

export interface GanyanBotAnalysisConfig {
  presetId: GanyanBotPresetId;
  agfWeight: number;
  formCloseWeight: number;
  layoffTargetWeight: number;
  speedGalopWeight: number;
  handicapCityWeight: number;
  synergyWeight: number;
  softmaxTemperature: number;
  agfCeilingPct: number;
  surpriseSensitivity: number;
  kosuGormeSensitivity: number;
  gallopSharpnessWeight: number;
  conditionFitSensitivity: number;
  chalkPenaltyStrength: number;
  reasoningDepth: 'standard' | 'deep';
  minBankoCount: 1 | 2;
  genisMaxCombinations: number;
  autoLearnToMainCalibration: boolean;
}

export const DEFAULT_GANYANBOT_CONFIG: GanyanBotAnalysisConfig = {
  presetId: 'sync_main',
  agfWeight: DEFAULT_ALGORITHM_SETTINGS.agfWeight,
  formCloseWeight: DEFAULT_ALGORITHM_SETTINGS.formCloseWeight,
  layoffTargetWeight: DEFAULT_ALGORITHM_SETTINGS.layoffTargetWeight,
  speedGalopWeight: DEFAULT_ALGORITHM_SETTINGS.speedGalopWeight,
  handicapCityWeight: DEFAULT_ALGORITHM_SETTINGS.handicapCityWeight,
  synergyWeight: DEFAULT_ALGORITHM_SETTINGS.synergyWeight,
  softmaxTemperature: DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature ?? 0.90,
  agfCeilingPct: DEFAULT_ALGORITHM_SETTINGS.agfCeilingPct ?? 16,
  surpriseSensitivity: DEFAULT_ALGORITHM_SETTINGS.surpriseSensitivity ?? 72,
  kosuGormeSensitivity: DEFAULT_ALGORITHM_SETTINGS.kosuGormeSensitivity ?? 74,
  gallopSharpnessWeight: DEFAULT_ALGORITHM_SETTINGS.gallopSharpnessWeight ?? 70,
  conditionFitSensitivity: DEFAULT_ALGORITHM_SETTINGS.conditionFitSensitivity ?? 74,
  chalkPenaltyStrength: DEFAULT_ALGORITHM_SETTINGS.chalkPenaltyStrength ?? 62,
  reasoningDepth: 'deep',
  minBankoCount: 1,
  genisMaxCombinations: 432,
  autoLearnToMainCalibration: true,
};

export type BotLearningOutcomeType =
  | 'race_top1_win'
  | 'race_top2_beat_main'
  | 'race_surprise_win'
  | 'race_top3_beat_main'
  | 'race_miss'
  | 'altili_banko_win'
  | 'altili_banko_miss'
  | 'altili_surprise_win'
  | 'altili_surprise_place'
  | 'altili_surprise_miss'
  | 'altili_card_hit'
  | 'altili_card_miss';

export interface GanyanBotLearningOutcomeEntry {
  evalKey: string;
  cacheKey: string;
  dateStr: string;
  hippoKey: string;
  hippodromeName: string;
  raceNumber: number;
  mode: 'altili' | 'race';
  outcomeType: BotLearningOutcomeType;
  isGoodPrediction: boolean;
  beatMainAlgo: boolean;
  qualityScore: number; // 0..1
  winnerHorseName: string;
  winnerStartNumber: string;
  winnerAgfRank: number;
  winnerGanyan: number;
  factorEdges?: Partial<Record<AlgorithmWeightKey, number>>;
  configSnapshot?: Partial<GanyanBotAnalysisConfig>;
  summaryNote: string;
  evaluatedAtMs: number;
}

export interface GanyanBotLearningLedger {
  version: number;
  totalEvaluated: number;
  goodCount: number;
  beatMainAlgoCount: number;
  bankoWins: number;
  bankoTotal: number;
  surpriseHits: number;
  surpriseTotal: number;
  altiliCardsHit: number;
  altiliCardsTotal: number;
  recommendedWeights: Record<AlgorithmWeightKey, number>;
  recommendedKnobs: Required<
    Pick<
      AlgorithmSettings,
      | 'agfCeilingPct'
      | 'surpriseSensitivity'
      | 'kosuGormeSensitivity'
      | 'gallopSharpnessWeight'
      | 'conditionFitSensitivity'
      | 'chalkPenaltyStrength'
    >
  > & { softmaxTemperature: number };
  lastAppliedGoodCount: number;
  lastAppliedAtMs: number | null;
  lastAppliedDeltaSummary: string[];
  entries: GanyanBotLearningOutcomeEntry[];
}

export interface GanyanBotAltiliLeg {
  legIndex: number;
  raceNumber: number;
  startNumbers: string[];
  isBanko: boolean;
  note: string;
}

export interface GanyanBotAltiliResult {
  summary: string;
  banko: {
    raceNumber: number;
    startNumber: string;
    horseName: string;
    reason: string;
  };
  surpriseAlert: {
    raceNumber: number;
    startNumber: string;
    horseName: string;
    reason: string;
  };
  ekonomikLegs: GanyanBotAltiliLeg[];
  genisLegs: GanyanBotAltiliLeg[];
}

export interface GanyanBotSingleRacePick {
  rank: number;
  startNumber: string;
  horseName: string;
  tag: string;
  confidencePct: number;
  reason: string;
}

export interface GanyanBotSingleRaceResult {
  raceHeadline: string;
  paceVerdict: string;
  rankedPicks: GanyanBotSingleRacePick[];
  bettingPlan: string;
  surpriseWarning: string;
}

export type GanyanBotCacheEntry =
  | {
      mode: 'altili';
      cacheKey?: string;
      dateStr?: string;
      hippoKey?: string;
      hippodromeName?: string;
      generatedAt: number;
      windowLabel: string;
      usedModel?: string;
      locked?: boolean;
      sourceScope?: 'shared' | 'local';
      configSnapshot?: GanyanBotAnalysisConfig;
      result: GanyanBotAltiliResult;
    }
  | {
      mode: 'race';
      cacheKey?: string;
      dateStr?: string;
      hippoKey?: string;
      hippodromeName?: string;
      generatedAt: number;
      raceNumber: number;
      usedModel?: string;
      locked?: boolean;
      sourceScope?: 'shared' | 'local';
      configSnapshot?: GanyanBotAnalysisConfig;
      result: GanyanBotSingleRaceResult;
    };

export interface PublishedCalibrationRecord {
  publishedAt: number;
  calibrationLocked?: boolean;
  lockedAtMs?: number | null;
  settings: AlgorithmSettings;
  modelVersionId?: string | null;
  calibrationStatus?: 'calibrated' | 'research_only';
  segmentTemperatures?: Record<string, number>;
  conditionalLogitWeights?: Record<string, number>;
  empiricalPriors?: EmpiricalEntityPriors;
  summaryReport?: CalibrationReport | null;
}

export type Engine2FactorKey =
  | 'recentForm'
  | 'speedRating'
  | 'distanceSuitability'
  | 'classOpposition'
  | 'trackwork'
  | 'courseSuitability'
  | 'goingSuitability'
  | 'jockeyPerformance'
  | 'trainerPerformance'
  | 'jockeyTrainerCombo'
  | 'raceIncidents'
  | 'ratingMovement'
  | 'headToHead'
  | 'paceRunningStyle'
  | 'drawAssessment'
  | 'pedigree';

export interface Engine2FactorEvaluation {
  key: Engine2FactorKey;
  label: string;
  sourceOk: boolean;
  dataSufficient: boolean;
  rawValue: string | number | null;
  normalizedScore: number | null;
  sampleSize: number;
  isMissing: boolean;
  explanation: string;
}

export interface Engine2ValidationSummary {
  runnerId: string;
  startNumber: string;
  source: 'TJK_ONLY' | 'TJK_PLUS_OPEN_METEO';
  son800Scope: 'RACE_LEVEL_UNVERIFIED' | 'INDIVIDUAL_VERIFIED';
  pastRacesTotal: number;
  pastRacesUsed: number;
  futureLeakageFilteredCount: number;
  gallopsTotal: number;
  preRaceGallopsCount: number;
  missingFields: string[];
  warnings: string[];
  snapshotHash: string;
}

export interface Engine2ConfidenceSummary {
  confidenceScore: number;
  dataCoveragePct: number;
  sufficientFactorCount: number;
  totalFactorCount: number;
  agfDivergencePct: number | null;
  hasHighDivergenceWarning: boolean;
  warningNotes: string[];
}

export interface Engine2BacktestFoldSummary {
  foldIndex: number;
  trainDatesLabel: string;
  testDatesLabel: string;
  testRaceCount: number;
  top1RatePct: number;
  top3RatePct: number;
  brierScore: number;
  logLoss: number;
  ecePct: number;
  flatWinRoiPct: number;
  valueWinRoiPct: number;
  maxDrawdownPct: number;
}

export interface Engine2BacktestSummary {
  totalRaces: number;
  evaluatedRunners: number;
  calibrationStatus: 'calibrated' | 'research_only';
  minSamplesThreshold: number;
  top1RatePct: number;
  top3RatePct: number;
  brierScore: number;
  logLoss: number;
  ecePct: number;
  flatWinRoiPct: number;
  valueWinRoiPct: number;
  maxDrawdownPct: number;
  folds: Engine2BacktestFoldSummary[];
  leakageCheckedCount: number;
}

export interface WinningCouponLegRecord {
  legIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  isBanko: boolean;
  winnerStartNumber: string;
  winnerName: string;
  winnerGanyan: number;
  picks: Array<{
    startNumber: string;
    name: string;
    role: string;
    isWinner: boolean;
    isSecond?: boolean;
  }>;
}

export interface WinningCouponRecord {
  couponId: string;
  ownerId: string;
  dateStr: string;
  dateFormatted: string;
  hippodromeKey: string;
  hippodromeName: string;
  city: string;
  window: 'first' | 'second';
  windowLabel: string;
  templateId: 'ekonomik' | 'genis' | 'riskli' | 'bot_ekonomik' | 'bot_genis';
  sourceLabel?: 'GanyanRadar' | 'GanyanBot AI';
  templateTitle: string;
  styleTag: string;
  combinationCount: number;
  unitPrice: number;
  totalCostTl: number;
  payoutTl: number | null;
  payoutLabel: string;
  legs: WinningCouponLegRecord[];
  createdAtMs: number;
}

export interface LockedAltiliTemplateHorsePick {
  horseId: string;
  startNumber: string;
  name: string;
  role: 'Tek' | 'Favori' | 'Rakip' | 'Sürpriz';
  predictionScore: number;
  winProbPct?: number;
  agfPct?: number;
}

export interface LockedAltiliTemplateLegSnapshot {
  raceIndex: number;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  isBanko: boolean;
  legNote: string;
  guidanceTag?: 'Sağlam Banko' | 'Az Atla Favori + Sürpriz' | 'Sürpriz Odaklı' | 'Dengeli Geçiş';
  coveragePct?: number;
  legDifficulty?: 'Banko' | 'Dengeli' | 'Zorlu';
  horses: LockedAltiliTemplateHorsePick[];
}

export interface LockedAltiliTemplateItem {
  id: 'ekonomik' | 'genis' | 'riskli';
  title: string;
  subtitle: string;
  styleTag: string;
  combinationCount: number;
  estimatedHitPct?: number;
  avgCoveragePct?: number;
  bankoCount?: number;
  summaryNote: string;
  legs: LockedAltiliTemplateLegSnapshot[];
}

export interface LockedAltiliScratchSwapEntry {
  templateId: 'ekonomik' | 'genis' | 'riskli';
  raceNumber: number;
  removedHorseId: string;
  removedStartNumber: string;
  removedHorseName: string;
  replacementHorseId: string;
  replacementStartNumber: string;
  replacementHorseName: string;
  swappedAtMs: number;
}

export interface LockedAltiliTemplateRecord {
  lockKey: string; // `${dateStr}_${hippoKey}_${window}`
  dateStr: string;
  hippoKey: string;
  hippodromeName: string;
  window: 'first' | 'second';
  windowLabel: string;
  firstRaceNumber: number;
  firstRaceTime: string;
  firstRaceUtcMs: number;
  lockTriggerUtcMs: number; // firstRaceUtcMs - 4 * 3600 * 1000
  lockedAtMs: number;
  lastScratchUpdatedAtMs?: number;
  scratchSwaps?: LockedAltiliScratchSwapEntry[];
  templates: LockedAltiliTemplateItem[];
}

export type AiPostRacePatternTag =
  | 'LIGHTWEIGHT_HANDICAP'
  | 'CLASS_DROP_REBOUND'
  | 'EQUIPMENT_SWITCH'
  | 'HIDDEN_CLOSE_EFFORT'
  | 'PACE_COLLAPSE_CLOSER'
  | 'SPARSE_HISTORY_DEVELOPING'
  | 'OTHER';

export interface AiPostRaceAdjustments {
  lightweightHandicapBoost: number;   // 0..5
  classDropReboundBoost: number;      // 0..5
  equipmentChangeBoost: number;       // 0..5
  hiddenCloseEffortBoost: number;     // 0..5
  closerPaceCollapseBoost: number;    // 0..5
  sparseHistoryFloorBoost: number;    // 0..5
}

export interface AiPostRaceLessonRule {
  ruleId: string;
  raceKey: string;
  raceDate: string;
  city: string;
  raceNumber: number;
  raceType: string;
  surface: string;
  distanceMeters: number;
  winnerName: string;
  winnerStartNumber: string;
  winnerGanyan: number;
  winnerAgfPct: number;
  predictedRank: number;
  predictedScore: number;
  patternTag: AiPostRacePatternTag;
  ruleTitle: string;
  missedReasonSummary: string;
  futureGuidance: string;
  adjustments: AiPostRaceAdjustments;
  confidence: number; // 0..1
  createdAtMs: number;
}

export interface RacePostRaceAutopsy {
  raceKey: string;
  raceDate: string;
  hippoKey: string;
  city: string;
  hippodromeName: string;
  raceNumber: number;
  raceLabel: string;
  winnerStartNumber: string;
  winnerName: string;
  winnerWeight: number;
  winnerHandicap: number;
  winnerGanyan: number;
  winnerAgfPct: number;
  predictedRank: number;
  predictedScore: number;
  top1PredictedName: string;
  surpriseSeverity: 'LOW' | 'MODERATE' | 'MAJOR';
  headline: string;
  whyMissed: string[];
  winnerHiddenSignals: string[];
  narrativeAnalysis: string;
  learnedRule: AiPostRaceLessonRule;
  model?: string;
  analyzedAtMs: number;
}

export interface AiLearningMemoryState {
  version: number;
  updatedAtMs: number;
  totalRacesAnalyzed: number;
  activeAdjustments: AiPostRaceAdjustments;
  rules: AiPostRaceLessonRule[];
  autopsies: Record<string, RacePostRaceAutopsy>;
}