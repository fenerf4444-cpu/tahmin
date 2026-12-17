import { TjkOfficialResultRow, TjkSaveState } from './tjk';

export type CameraMode = 'follow' | 'drone' | 'jockey' | 'tv' | 'orbit360' | 'sprint';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type ColorBlindPalette = 'none' | 'deuteranopia' | 'tritanopia';
export type SurfaceType = 'turf' | 'dirt' | 'synthetic';
export type SeasonType = 'ilkbahar' | 'yaz' | 'sonbahar' | 'kis';
export type TrackConditionType = 'iyi' | 'nemli' | 'islak' | 'agir';
export type StakesTier = 'standard' | 'elite' | 'legendary';
export type GateDrawPreference = 'auto' | 'inside' | 'middle' | 'outside';
export type TacticalBriefing = 'balanced' | 'front_push' | 'draft_stalk' | 'late_kick';

export interface RaceScenarioSummary {
  headline: string;
  expectedTempo: 'Hızlı' | 'Dengeli' | 'Taktik';
  frontRunnerCount: number;
  closerCount: number;
  playerRole: 'BANKO' | 'FAVORİ' | 'PLASE' | 'SÜRPRİZ' | 'BOMBA';
  playerAdvice: string;
  favoriteName: string;
  favoriteNumber: number;
  keyRivalName: string;
  keyRivalNumber: number;
}

export type WeatherType =
  | 'sunny'
  | 'partly_cloudy'
  | 'overcast'
  | 'light_rain'
  | 'heavy_rain'
  | 'foggy'
  | 'windy'
  | 'sunset'
  | 'night';

export type DynamicWeatherEventType = 'drizzle' | 'sun_glare' | 'mist';

export interface DynamicWeatherState {
  drizzleIntensity: number;
  sunGlareIntensity: number;
  mistDensity: number;
  trackWetness: number;
  activeEvent: DynamicWeatherEventType | null;
  eventLabel: string | null;
  currentWeather?: WeatherType;
  wetness?: number;
  windStrength?: number;
  windDirRad?: number;
  visibility?: number;
  sunGlare?: number;
  mistIntensity?: number;
  activeEventLabel?: string | null;
}

export type HorseAnimState =
  | 'gate_wait'
  | 'gate_break'
  | 'accelerate'
  | 'cruise'
  | 'rhythm'
  | 'corner'
  | 'lane_shift'
  | 'sprint'
  | 'finish_drive'
  | 'fatigued'
  | 'cooldown';

export type CosmeticGearSlot = 'bridle' | 'headgear' | 'leg_wraps' | 'saddle_pad';

export interface CosmeticGearItem {
  id: string;
  slot: CosmeticGearSlot;
  name: string;
  description: string;
  badgeLabel: string;
  priceTokens: number;
  primaryColor: string;
  accentColor: string;
  styleVariant: 'pro_leather' | 'ear_bonnet' | 'shadow_roll' | 'classic';
  expiresAtMs?: number;
}

export type EquippedHorseGear = Partial<Record<CosmeticGearSlot, string>>;

export interface KeyBindingConfig {
  steerLeft: string;
  steerRight: string;
  rhythm: string;
  rein: string;
  sprint: string;
  ease: string;
  camera: string;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  adaptiveResolution: boolean;
  reducedCameraMotion: boolean;
  masterVolume: number;
  crowdVolume: number;
  commentaryEnabled: boolean;
  commentaryVoiceEnabled: boolean;
  leftHandedMobile: boolean;
  joystickSensitivity: number;
  vibrationEnabled: boolean;
  autoAdvanceCareer: boolean;
  colorBlindPalette: ColorBlindPalette;
  hudTextScale: 'normal' | 'large';
  keyBindings: KeyBindingConfig;
}

export interface HorseBaseStats {
  speed: number;
  stamina: number;
  sprint: number;
  acceleration: number;
  cornering: number;
  wetTrack: number;
}

export type HorseUpgradeState = HorseBaseStats;

export interface HorseMorphology {
  breed: 'ingiliz' | 'arap';
  bodyLength: number;
  neckLength: number;
  muscleBulk: number;
  legLength: number;
  strideFrequencyBias: number;
}

export interface HorseVisuals {
  coat: 'doru' | 'al' | 'kir' | 'yagiz' | 'kula' | 'siyah' | 'boz';
  coatHex: string;
  secondaryCoatHex: string;
  maneHex: string;
  muzzleHex: string;
  hasBlaze: boolean;
  socks: [boolean, boolean, boolean, boolean];
  dappleIntensity: number;
}

export interface HorseTraits {
  startReaction: number;
  rhythmSkill: number;
  jockeySync: number;
  competitiveness: number;
  crowdComposure: number;
  finalStretch: number;
  sprintRecovery: number;
  speedRetention: number;
}

export interface HorseProfile {
  id: string;
  name: string;
  title: string;
  style: 'front_runner' | 'stalker' | 'balanced' | 'closer';
  idealRankRange: [number, number];
  preferredDistances: [number, number];
  preferredSurfaces: SurfaceType[];
  strengths: string[];
  weaknesses: string[];
  bio: string;
  careerHighlights: string[];
  stats: HorseBaseStats;
  traits: HorseTraits;
  morphology: HorseMorphology;
  visuals: HorseVisuals;
}

export interface JockeySpecialty {
  energyManagement: number;
  startTiming: number;
  paceControl: number;
  finalAttack: number;
  railStrategy: number;
  cornerControl: number;
  contactAvoidance: number;
  sprintEfficiency: number;
  horseHarmony: number;
}

export interface JockeyProfile {
  id: string;
  name: string;
  nickname: string;
  silkPrimary: string;
  silkSecondary: string;
  silkPattern: 'sash' | 'stripes' | 'diamond' | 'stars' | 'halves';
  extraSilkPattern?: 'solid' | 'checks' | 'dots' | 'stripes' | 'sash' | 'stars' | 'diamond' | 'halves';
  sleeveColor?: string;
  sleeveSecondary?: string;
  helmetColor?: string;
  specialtyLabel: string;
  description: string;
  experience: number;
  specialty: JockeySpecialty;
}

export interface HippodromeConfig {
  id: string;
  name: string;
  city: string;
  trackLengthMeters: number;
  straightRatio: number;
  turnRadius: number;
  trackWidth: number;
  laneCount: number;
  crowdBaseDensity: number;
  horizonColor: string;
  groundTint: string;
  adBoardColors: [string, string];
  environmentTheme: 'metropolis' | 'highland' | 'coastal' | 'arena' | 'steppe';
  grandstandStyle:
    | 'imperial_double'
    | 'modern_cantilever'
    | 'coastal_arch'
    | 'mountain_lodge'
    | 'arena_bowl'
    | 'classic_column';
  foliageType: 'cypress' | 'palm' | 'pine' | 'olive';
  coords?: { lat: number; lon: number };
  description?: string;
}

export interface CareerStage {
  level: number;
  hippodromeId: string;
  raceName: string;
  trophyName: string;
  raceCategory?: 'acik' | 'grup_3' | 'grup_2' | 'grup_1' | 'enternasyonal';
  categoryCode?: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  aiDifficulty: number;
  purseTokens: number;
  description: string;
}

export interface RegionalRaceDef {
  id: string;
  hippodromeId: string;
  tier: number;
  raceName: string;
  difficultyLabel: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  aiDifficulty: number;
  rewardTokens: number;
  rewardXp: number;
  trophyTitle?: string;
}

export interface MapRacePreferences {
  season: SeasonType;
  weatherOverride: WeatherType | 'official';
  trackCondition: TrackConditionType;
  stakesTier: StakesTier;
  gatePreference: GateDrawPreference;
  tacticalBriefing: TacticalBriefing;
  rewardMultiplier?: number;
  opponentCount?: number;
  rolledWeather?: WeatherType;
  kuraSeed?: number;
  surfaceOverride?: SurfaceType;
  distanceOverride?: number;
}

export interface StartGateState {
  cursor: number;
  locked: boolean;
  quality: 'perfect' | 'good' | 'late' | 'early' | 'missed' | 'none';
  lockedCursor: number;
  feedbackTimer: number;
}

export interface PlayerInputState {
  steer: number;
  rhythmJustPressed: boolean;
  sprintJustPressed: boolean;
  sprintSide?: 'left' | 'right';
  reinJustPressed?: boolean;
  startGateJustPressed?: boolean;
  easePaceHeld: boolean;
  pushHeld?: boolean;
  balanceHeld?: boolean;
  lookYaw: number;
}

export interface HorseSimState {
  id: string;
  index: number;
  isPlayer: boolean;
  profile: HorseProfile;
  jockey: JockeyProfile;
  effectiveStats: HorseBaseStats;
  equippedGear?: EquippedHorseGear;
  gateNumber: number;
  saddleNumber?: number;
  distance: number;
  lane: number;
  targetLane: number;
  lateralVelocity: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  headingRad: number;
  curvature: number;
  speedMs: number;
  speedKmh: number;
  targetSpeedKmh: number;
  accelerationMs2: number;
  maxSpeedReachedKmh: number;
  stamina: number;
  harmony: number;
  harmonySum: number;
  harmonySamples: number;
  rhythm: {
    progress: number;
    lastQuality: 'early' | 'short' | 'good' | 'perfect' | 'none';
    lastTriggerTime: number;
    bonusRemaining: number;
    bonusStrength: number;
    streak: number;
    totalAttempts: number;
    perfectCount: number;
    goodCount: number;
  };
  balance: {
    level: number;
    greenMin: number;
    greenMax: number;
    inGreen: boolean;
    greenTimeSec: number;
    cornerPoise: number;
    postCornerRushReady: boolean;
    postCornerRushActive: boolean;
  };
  sprint: {
    charges: number;
    maxCharges: number;
    regenTimer: number;
    activeBoostRemaining: number;
    chainCount: number;
    totalUsed: number;
    specialFinalAvailable: boolean;
    specialFinalActive: boolean;
    specialFinalUsed: boolean;
  };
  whipSide?: 'left' | 'right';
  lastWhipSide?: 'left' | 'right';
  sameSideWhipStreak?: number;
  tiredDriftDir?: number;
  rank: number;
  finished: boolean;
  finishTimeSec: number | null;
  noseCrossTimeSec: number | null;
  contactCount: number;
  contactPenaltyTimer: number;
  draftingActive: boolean;
  blockedAhead: boolean;
  animState: HorseAnimState;
  stridePhase: number;
  jockeyLean: number;
  jockeyLookYaw: number;
  jockeyCelebrate: number;
  isCheckingRein: boolean;
  isPushing?: boolean;
  lastFootStepQuarter: number;
  aiPlan: {
    archetype:
      | 'front_runner'
      | 'stalker'
      | 'late_closer'
      | 'explosive_sprinter'
      | 'balanced'
      | 'rail_saver'
      | 'mid_attacker'
      | 'stayer';
    nextDecisionTime: number;
    preferredLane: number;
    targetPaceOffset: number;
    aggression: number;
    skillLevel: number;
  };
}

export interface CommentaryEvent {
  id: string;
  text: string;
  priority: number | 'high' | 'normal' | 'low';
  intensity?: number;
  emotion?: string;
  speakerText?: string;
  timestamp: number;
}

export interface XpBreakdownItem {
  label: string;
  amount: number;
}

export type VictoryStyle =
  | 'record_breaker'
  | 'photo_cliffhanger'
  | 'dominant_runaway'
  | 'podium_battle'
  | 'brave_effort';

export interface RaceTelemetryPoint {
  timeSec: number;
  distanceMeters?: number;
  speedKmh: number;
  stamina: number;
  rank: number;
  harmony: number;
  sprintUsed?: boolean;
  rhythmHit?: string;
}

export interface StandingEntry {
  id: string;
  horseId?: string;
  gateNumber: number;
  saddleNumber?: number;
  horseName: string;
  jockeyName: string;
  rank: number;
  finishTimeSec: number;
  gapSec: number;
  isPlayer: boolean;
  silkColor: string;
}

export interface DrivingReport {
  idealTempoRate: number;
  remainingStamina: number;
  whipEfficiency: number;
  whipLeftCount: number;
  whipRightCount: number;
  sameSidePenaltyCount: number;
  laneChanges: number;
  boxedSec: number;
  ratingBefore: number;
  ratingDelta: number;
  ratingAfter: number;
  leagueTitle: string;
}

export interface RaceResultSummary {
  raceName: string;
  hippodromeName: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  playerRank: number;
  totalTimeSec: number;
  gapToWinnerSec: number;
  photoFinishMarginSec: number;
  isPhotoFinish: boolean;
  victoryStyle?: VictoryStyle;
  standings: StandingEntry[];
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  remainingStamina: number;
  sprintsUsed: number;
  perfectRhythmRate: number;
  avgHarmony: number;
  contactCount: number;
  xpBreakdown: XpBreakdownItem[];
  totalXp: number;
  skillPointsEarned: number;
  tokensEarned?: number;
  trophyWon: string | null;
  isNewRecord: boolean;
  unlockedNextStage: boolean;
  coachFeedback: string;
  telemetry: RaceTelemetryPoint[];
  unlockedAchievements: string[];
  passedInLast400?: number;
  drivingReport?: DrivingReport;
  tjkMeta?: {
    dateStr: string;
    hippoKey: string;
    hippoName: string;
    raceNo: number;
    breed: 'ARAP' | 'INGILIZ';
    groupLabel: string;
    isRandomPick: boolean;
    mountNo: number;
    mountWinProbPct: number;
    officialResults?: TjkOfficialResultRow[];
    xpEarned: number;
    ptsEarned: number;
    surpriseBonus: boolean;
    randomBonus: boolean;
    streakCount: number;
    licenseBeforeTitle: string;
    licenseAfterTitle: string;
    promoted: boolean;
  };
}

export interface PhotoFinishEntry {
  id: string;
  timestamp: number;
  raceName: string;
  hippodromeName: string;
  distanceMeters: number;
  winnerName: string;
  winnerNumber: number;
  winnerSilkColor: string;
  runnerUpName: string;
  runnerUpNumber: number;
  runnerUpSilkColor: string;
  marginSec: number;
  playerRank: number;
  snapshotDataUrl?: string;
}

export interface ReplayHorseSample {
  id: string;
  distance?: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  headingRad: number;
  curvature: number;
  speedKmh: number;
  accelerationMs2: number;
  stamina: number;
  rank: number;
  stridePhase: number;
  animState: HorseAnimState;
  jockeyLean: number;
  isCheckingRein: boolean;
  isSprinting: boolean;
  isPushing?: boolean;
  whipSide?: 'left' | 'right';
}

export interface ReplayFrame {
  raceTimeSec: number;
  leaderRemainingMeters: number;
  horses: ReplayHorseSample[];
}

export interface SavedReplayRunnerMeta {
  id: string;
  gateNumber: number;
  saddleNumber?: number;
  isPlayer: boolean;
  profile: HorseProfile;
  jockey: JockeyProfile;
}

export interface SavedRaceReplay {
  id: string;
  createdAt: number;
  raceName: string;
  hippodromeId: string;
  hippodromeName: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  playerHorseId: string;
  durationSec: number;
  horsesMeta: Array<{
    id: string;
    jockeyId: string;
    gateNumber: number;
    saddleNumber?: number;
    isPlayer: boolean;
    equippedGear?: EquippedHorseGear;
  }>;
  runners?: SavedReplayRunnerMeta[];
  frames: ReplayFrame[];
}

export interface ClearedStageStat {
  bestRank: number;
  trophyWon: boolean;
  bestTimeSec: number;
}

export interface RegionalRaceTierStat {
  runs: number;
  wins: number;
  bestRank: number;
  bestTimeSec: number;
}

export interface RegionalRaceProgress {
  highestUnlockedTier: number;
  races: Record<number, RegionalRaceTierStat>;
}

export interface HorseRecord {
  races: number;
  wins: number;
  podiums: number;
  topSpeedKmh: number;
  lastRank: number | null;
  trainingCount: number;
}

export interface TrackRecord {
  key: string;
  raceName: string;
  hippodromeId: string;
  distanceMeters: number;
  surface: SurfaceType;
  bestTimeSec: number;
  horseName: string;
  jockeyName: string;
  achievedAt: number;
}

export interface RaceHistoryEntry {
  id: string;
  timestamp: number;
  mode: 'career' | 'free' | 'scenario' | 'tjk_live';
  stageLevel?: number;
  regionalRace?: { hippodromeId: string; tier: number };
  raceName: string;
  hippodromeName: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  horseId: string;
  jockeyId: string;
  rank: number;
  finishTimeSec: number;
  gapToWinnerSec: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  perfectRhythmRate: number;
  xpEarned: number;
  isFavorite?: boolean;
  savedReplayId?: string;
}

export interface TrophyGalleryEntry {
  id: string;
  timestamp: number;
  trophyName: string;
  raceName: string;
  hippodromeName: string;
  distanceMeters: number;
  surface: SurfaceType;
  horseName: string;
  jockeyName: string;
  finishTimeSec: number;
  marginSec: number;
  snapshotDataUrl: string;
}

export interface ScenarioDef {
  id: string;
  title: string;
  description: string;
  goalSummary: string;
  hippodromeId: string;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  aiDifficulty: number;
  rewardXp: number;
  badStartHandicap?: boolean;
  conditionType:
    | 'marathon_stamina'
    | 'clean_race_win'
    | 'rhythm_master'
    | 'late_400_comeback'
    | 'bad_start_comeback'
    | 'beat_favorite'
    | 'rain_victory'
    | 'photo_finish_win';
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
}

export interface CareerSaveData {
  schemaVersion: number;
  activeCareer: boolean;
  selectedHorseId: string;
  selectedJockeyId: string;
  xp: number;
  skillPoints: number;
  tokens: number;
  prestige: number;
  highestUnlockedStage: number;
  clearedStages: Record<number, ClearedStageStat>;
  regionalProgress?: Record<string, RegionalRaceProgress>;
  horseUpgrades: Record<string, HorseUpgradeState>;
  horseRecords: Record<string, HorseRecord>;
  unlockedAchievements: string[];
  completedScenarios: string[];
  raceHistory: RaceHistoryEntry[];
  trackRecords: Record<string, TrackRecord>;
  photoFinishArchive: PhotoFinishEntry[];
  dailyBonus: {
    lastClaimDate: string | null;
    streak: number;
    totalClaimed: number;
  };
  unlockedGearIds: string[];
  equippedGear: EquippedHorseGear;
  trophyGallery: TrophyGalleryEntry[];
  jockeyRating: number;
  jockeyRatingHistory: number[];
  tjkState: TjkSaveState;
}
