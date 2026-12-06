import { BreedType, Hippodrome, Horse, PastRace, Race, WeatherInfo } from '../types';

export type GameVarianceMode = 'gercekci' | 'dengeli' | 'surprizli';
export type GamePowerMode = 'puana_gore' | 'esit_guc';
export type GamePlayMode = 'jockey' | 'spectator' | 'predict' | 'career' | 'free' | 'vs';
export type GameGraphicsQuality = 'low' | 'medium' | 'high';
export type GameRunningStyle = 'Önde' | 'Takipçi' | 'Sondan';
export type GameConditionStatus = 'Zirve' | 'İyi' | 'Yorgun / Ham' | 'Dinlenmeli';

export interface GamePowerWeights {
  form: number;
  classHp: number;
  distance: number;
  surface: number;
  weight: number;
  jockey: number;
  condition: number;
  gate: number;
}

export const DEFAULT_GAME_POWER_WEIGHTS: GamePowerWeights = {
  form: 24,
  classHp: 18,
  distance: 14,
  surface: 14,
  weight: 9,
  jockey: 8,
  condition: 8,
  gate: 5,
};

export interface GamePowerComponents {
  form: number;       // 0..100
  classHp: number;    // 0..100
  distance: number;   // 0..100
  surface: number;    // 0..100
  weight: number;     // 0..100
  jockey: number;     // 0..100
  condition: number;  // 0..100
  gate: number;       // 0..100
}

export interface GameHorsePhysicsTraits {
  maxSpeed: number;      // units/sec baseline (~19.2..21.2)
  acceleration: number;  // m/s^2 responsiveness
  stamina: number;       // 0..100
  sprintBoost: number;   // multiplier boost in final stretch
  cornering: number;     // turn grip 0..1
  gateReflex: number;    // start gate delay penalty (0..0.35s)
  runningStyle: GameRunningStyle;
}

export interface GamePowerProfile {
  horseId: string;
  startNumber: string;
  totalScore: number;        // 0..100
  rawScore: number;          // before variance/equal mode
  confidenceDots: number;    // 1..5
  confidenceLabel: string;   // 'Yüksek' | 'Orta' | 'Düşük'
  missingDataBadge: boolean;
  evaluatedFactorsCount?: number;
  confidenceFactorText?: string;
  conditionStatus?: GameConditionStatus;
  estimatedOdds?: number;
  estimatedLabel?: string;
  components: GamePowerComponents;
  explanation: string;       // "Bu puana neden?" Turkish text
  highlights: string[];
  traits: GameHorsePhysicsTraits;
  formPositions: number[];   // parsed last 6 positions (1 = best)
  coatHex: string;
  silkPrimary: string;
  silkSecondary: string;
  silkPattern: number;
  effectiveWeightKg?: number;
  weightDeltaKg?: number;
  breedType?: BreedType;
}

export interface CustomSilkConfig {
  primaryColor: string;
  secondaryColor: string;
  helmetColor: string;
  pattern: number; // 0..7
}

export interface HaraHorse {
  id: string;
  name: string;
  breed: BreedType;
  sex: 'Kısrak' | 'Aygır';
  coatColor: Horse['coatColor'];
  speedStat: number;
  staminaStat: number;
  accelStat: number;
  cornerStat: number;
  temperament: number;
  runningStyle: GameRunningStyle;
  conditionPct: number; // 20..100
  starts: number;
  wins: number;
  retired: boolean;
  pricePts: number;
  parentIds?: [string, string];
}

export interface CareerStandingsRow {
  horseId: string;
  name: string;
  isPlayer: boolean;
  points: number;
  wins: number;
  starts: number;
}

export interface CareerSeasonState {
  seasonNumber: number;
  week: number; // 1..12
  maxWeeks: number;
  selectedHorseId: string | null;
  restDaysUsed: number;
  standings: CareerStandingsRow[];
  completed: boolean;
}

export interface XpRankInfo {
  level: number;
  xp: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  progressPct: number;
  title: string;
}

export interface GameAudioMix {
  master: number; // 0..1
  crowd: number;  // 0..1
  hooves: number; // 0..1
  jockey: number; // 0..1
  muted: boolean;
  spikerFx?: boolean;
  ttsEnabled?: boolean;
}

export interface GameSettingsState {
  weights: GamePowerWeights;
  varianceMode: GameVarianceMode;
  powerMode: GamePowerMode;
  graphicsQuality: GameGraphicsQuality;
  showMarketInfo: boolean;
  audioMix: GameAudioMix;
  vibrationEnabled?: boolean;
  controlSensitivity?: number; // 0.6..1.5
}

export const DEFAULT_GAME_SETTINGS: GameSettingsState = {
  weights: { ...DEFAULT_GAME_POWER_WEIGHTS },
  varianceMode: 'dengeli',
  powerMode: 'puana_gore',
  graphicsQuality: 'medium',
  showMarketInfo: false,
  vibrationEnabled: true,
  controlSensitivity: 1.0,
  audioMix: {
    master: 0.85,
    crowd: 0.8,
    hooves: 0.9,
    jockey: 0.85,
    muted: false,
    spikerFx: true,
    ttsEnabled: false,
  },
};

export interface GameRunnerEntry {
  horse: Horse;
  power: GamePowerProfile;
  sourceRace: Race;
}

export interface GameRaceSnapshot {
  raceKey: string;
  dateStr: string;
  hippodromeName: string;
  city: string;
  raceNumber: number;
  raceTime: string;
  distanceMeters: number;
  surfaceLabel: string;
  surfaceType: PastRace['surfaceType'];
  trackCondition: string;
  raceType: string;
  breed?: BreedType;
  weather?: WeatherInfo;
  prizes: string[];
  runners: GameRunnerEntry[];
  sourceLabel: string;
  fetchedAtIso: string;
}

export interface GameReplayRunnerFrame {
  id: string;
  s: number;
  lateral: number;
  speed: number;
  gallopPhase: number;
  leanAngle: number;
  fatigue: number;
  sprinting: boolean;
  rank: number;
}

export interface GameReplayFrame {
  t: number; // elapsed race sec
  runners: GameReplayRunnerFrame[];
}

export interface RaceFieldRunnerInput {
  id: string;
  startNumber: string;
  name: string;
  silkPrimary: string;
  silkSecondary: string;
  s: number;
  distanceToFinishMeters: number;
  finishTimeMs: number | null;
  finished: boolean;
  isPlayer: boolean;
  powerScore: number;
}

export interface GameFinishRow {
  horseId: string;
  startNumber: string;
  name: string;
  jockey: string;
  silkPrimary: string;
  silkSecondary: string;
  rank: number;
  powerScore: number;
  effectiveRaceScore?: number;
  raceScoreDeltaPct?: number;
  powerRank: number;
  finishTimeMs: number;
  officialTimeStr: string;
  marginLabel: string;
  isPlayer: boolean;
  isPlayer2?: boolean;
  officialRealRank: number | null;
}

export interface GameRaceSummary {
  id: string;
  playedAt: number;
  raceKey: string;
  dateStr: string;
  hippodromeName: string;
  raceNumber: number;
  raceTime: string;
  distanceMeters: number;
  surfaceLabel: string;
  playMode: GamePlayMode;
  playerHorseId: string | null;
  playerHorseName: string | null;
  playerFinishRank: number | null;
  p2HorseId?: string | null;
  p2HorseName?: string | null;
  p2FinishRank?: number | null;
  predictedTop3Ids: string[];
  pointsEarned: number;
  xpEarned?: number;
  seed: number;
  modelTop3HitCount: number;
  realTop3MatchCount: number | null;
  results: GameFinishRow[];
  hasReplay: boolean;
  hasPhotoFinish: boolean;
}

export interface GameAchievement {
  id: string;
  title: string;
  description: string;
  unlockedAt: number;
}

export interface GameSaveProfile {
  points: number;
  xp?: number;
  level?: number;
  racesPlayed: number;
  wins: number;
  podiums: number;
  favoriteRaceKeys: string[];
  achievements: GameAchievement[];
  history: GameRaceSummary[];
  settings: GameSettingsState;
  customSilk?: CustomSilkConfig;
  haraHorses?: HaraHorse[];
  career?: CareerSeasonState;
}

export interface GameBulletinDataSource {
  id: 'tjk_app_live' | 'json_import' | 'demo_fallback';
  label: string;
  fetchedAtIso: string;
  hippodromes: Hippodrome[];
}
