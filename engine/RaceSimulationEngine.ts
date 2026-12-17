import { CAREER_STAGES, HORSES, JOCKEYS } from '../data/roster';
import {
  CareerStage,
  DynamicWeatherEventType,
  DynamicWeatherState,
  EquippedHorseGear,
  GateDrawPreference,
  HippodromeConfig,
  HorseAnimState,
  HorseBaseStats,
  HorseProfile,
  HorseSimState,
  HorseUpgradeState,
  JockeyProfile,
  PhotoFinishEntry,
  PlayerInputState,
  RaceResultSummary,
  RaceScenarioSummary,
  RaceTelemetryPoint,
  ReplayFrame,
  SavedRaceReplay,
  SeasonType,
  StakesTier,
  StartGateState,
  SurfaceType,
  TacticalBriefing,
  TrackConditionType,
  WeatherType,
  XpBreakdownItem,
} from '../types/game';
import { TrackGeometryEngine } from './TrackGeometryEngine';
import { calculateTjkReward, DEFAULT_TJK_SAVE } from './TjkAlgoEngine';
import { TjkComputedRunner, TjkRaceEntry, TjkSaveState } from '../types/tjk';

export interface RaceConfig {
  mode: 'career' | 'free' | 'scenario' | 'tjk_live';
  raceName: string;
  hippodrome: HippodromeConfig;
  distanceMeters: number;
  surface: SurfaceType;
  weather: WeatherType;
  trackCondition?: TrackConditionType;
  season?: SeasonType;
  playerHorse: HorseProfile;
  playerJockey: JockeyProfile;
  playerUpgrades?: HorseUpgradeState;
  playerEquippedGear?: EquippedHorseGear;
  playerCustomCoatHex?: string | null;
  playerCustomSilkHex?: string | null;
  opponentCount: number; // default 9 -> 10 runners total
  aiDifficulty: number; // 0.45 - 1.0
  seed?: number;
  stage?: CareerStage;
  careerStageLevel?: number;
  playerCareerTier?: number;
  badStartHandicap?: boolean; // for scenario
  existingRecordSec?: number | null;
  alreadyWonTrophy?: boolean;
  waitForVisualCooldown?: boolean;
  preferredGateZone?: GateDrawPreference;
  stakesTier?: StakesTier;
  tacticalBriefing?: TacticalBriefing;
  scenarioSummary?: RaceScenarioSummary;
  rewardMultiplier?: number;
  regionalRace?: {
    hippodromeId: string;
    tier: number;
    rewardTokens: number;
    rewardXp: number;
    trophyTitle?: string;
  };
  customField?: {
    horse: HorseProfile;
    jockey: JockeyProfile;
    gate: number;
    saddleNumber: number;
    algoPower: number;
    winProb: number;
    algoStyle: 'KACAK' | 'ORTA' | 'BEKLEME';
    algoRole?: 'BANKO' | 'FAVORİ' | 'PLASE' | 'SÜRPRİZ' | 'BOMBA';
    formTrend?: number;
    volatility: number;
    isPlayer: boolean;
    equippedGear?: EquippedHorseGear;
  }[];
  jockeyRatingBefore?: number;
  tjkMeta?: {
    dateStr: string;
    hippoKey: string;
    hippoName: string;
    race: TjkRaceEntry;
    playerRunner: TjkComputedRunner;
    isRandomPick: boolean;
    prevTjkState?: TjkSaveState;
  };
}

class SeededRandom {
  private s: number;
  constructor(seed: number) {
    this.s = seed % 2147483647;
    if (this.s <= 0) this.s += 2147483646;
  }
  next(): number {
    this.s = (this.s * 16807) % 2147483647;
    return (this.s - 1) / 2147483646;
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
}

export const FIXED_DT = 1 / 60;
const NOSE_OFFSET_METERS = 1.15;
const RHYTHM_CYCLE_SEC = 3.4;
const RHYTHM_PEAK_HOLD_SEC = 0.42;
const SPRINT_REGEN_SEC = 5.0;
const SPRINT_SURGE_SEC = 1.4;
const REPLAY_BUFFER_SEC = 26.0;

export function applyUpgradesToStats(
  base: HorseBaseStats,
  upgrades?: HorseUpgradeState,
  careerTier = 1
): HorseBaseStats {
  const careerBonus = Math.max(0, Math.min(9, careerTier - 1)) * 0.85;
  const calc = (val: number, lvl: number) => {
    let bonus = careerBonus;
    for (let i = 0; i < lvl; i++) {
      bonus += Math.max(0.4, 1.6 * Math.pow(0.84, i));
    }
    return Math.min(106, Math.round((val + bonus) * 10) / 10);
  };
  const up = upgrades ?? {
    speed: 0,
    stamina: 0,
    sprint: 0,
    acceleration: 0,
    cornering: 0,
    wetTrack: 0,
  };
  return {
    speed: calc(base.speed, up.speed),
    stamina: calc(base.stamina, up.stamina),
    sprint: calc(base.sprint, up.sprint),
    acceleration: calc(base.acceleration, up.acceleration),
    cornering: calc(base.cornering, up.cornering),
    wetTrack: calc(base.wetTrack, up.wetTrack),
  };
}

export class RaceSimulationEngine {
  public readonly config: RaceConfig;
  public readonly track: TrackGeometryEngine;
  public readonly rng: SeededRandom;

  public horses: HorseSimState[] = [];
  public phase: 'countdown' | 'racing' | 'cooldown' | 'finished' = 'countdown';
  public countdownTimer = 2.8; // gate wait countdown
  public cooldownTimer = 0;
  public postFinishReady = false;
  public raceTimeSec = 0;
  public replayFrames: ReplayFrame[] = [];
  public telemetry: RaceTelemetryPoint[] = [];
  public startGate: StartGateState = {
    cursor: 0,
    locked: false,
    quality: 'none',
    lockedCursor: 0,
    feedbackTimer: 0,
  };
  private lastTelemetrySampleTime = -1;
  private startOrderCaptured = false;
  private rankAtLast400: number | null = null;
  private passedInLast400 = 0;
  private prevPlayerRank = 1;
  private lastRankByHorse = new Map<string, number>();
  private lastRankEventByHorse = new Map<string, number>();
  private recentSprintTimes = new Map<string, { time: number; horseName: string; rank: number }>();
  private sprintIntensitySeq = 0;
  private lastSprintIntensityTime = -10;
  private duelShiftSeq = 0;
  private lastDuelShiftTime = -10;
  private lastDuelPairKey = '';
  private photoFinishAlertSent = false;
  private dramaticPhotoSeq = 0;
  private dramaticPhotoStageMask = 0;
  private lastDramaticLeaderId = '';
  private lastNoseSwapTime = -10;
  private slingshotTimers = new Map<string, number>();
  private wasDraftingMap = new Map<string, boolean>();
  private playerContactSide: 'left' | 'right' | 'both' | null = null;
  private playerContactFlashTimer = 0;
  private currentLeaderDist = 0;
  private currentSecondDist = 0;
  private playerWhipLeftCount = 0;
  private playerWhipRightCount = 0;
  private playerSameSidePenaltyCount = 0;
  private playerIdealTempoSec = 0;
  private playerBoxedSec = 0;
  private playerLaneChanges = 0;
  private playerLastLaneBand = -1;
  private playerSameSideWarnTimer = 0;

  public dynamicWeather: DynamicWeatherState;
  private weatherSchedule: {
    startFrac: number;
    endFrac: number;
    type: DynamicWeatherEventType;
    peak: number;
    label: string;
    announced: boolean;
  }[] = [];

  public events: {
    gateOpened: boolean;
    gateReflexQuality: StartGateState['quality'];
    playerRhythmFeedback: { quality: HorseSimState['rhythm']['lastQuality']; seq: number };
    playerSprintSeq: number;
    playerReinSeq: number;
    playerPushSeq: number;
    playerContactSeq: number;
    weatherEvent: { type: DynamicWeatherEventType | null; label: string | null; seq: number };
    photoFinishProximity: {
      seq: number;
      leaderName: string;
      secondName: string;
      playerName: string;
      playerRank: number;
      playerInvolved: boolean;
      gapMeters: number;
      remainingMeters: number;
    };
    dramaticPhotoEvents: {
      seq: number;
      stage: 'stretch_tension' | 'photo_approach' | 'wire_climax' | 'nose_swap';
      leaderName: string;
      challengerName: string;
      thirdName?: string;
      headToHeadCount: number;
      gapMeters: number;
      gapSec: number;
      remainingMeters: number;
      involvesPlayer: boolean;
    }[];
    rankChanges: {
      horseId: string;
      horseName: string;
      jockeyName: string;
      isPlayer: boolean;
      lane: number;
      fromRank: number;
      toRank: number;
      overtakenName?: string;
      gapMeters: number;
      remainingMeters: number;
    }[];
    aiSprintEvents: {
      horseId: string;
      horseName: string;
      rank: number;
      remainingMeters: number;
    }[];
    sprintIntensityEvents: {
      seq: number;
      kind: 'single' | 'counter' | 'frenzy' | 'chain_fatigue';
      horseId: string;
      horseName: string;
      jockeyName: string;
      isPlayer: boolean;
      rivalName?: string;
      rank: number;
      activeSprinters: number;
      chainCount: number;
      stamina: number;
      remainingMeters: number;
    }[];
    duelShiftEvents: {
      seq: number;
      kind: 'shoulder_duel' | 'gap_closing';
      leaderName: string;
      challengerName: string;
      gapMeters: number;
      remainingMeters: number;
      involvesPlayer: boolean;
    }[];
    hoofEvents: {
      horseId: string;
      surface: SurfaceType;
      isWet: boolean;
      pan: number;
      gain: number;
      speedKmh: number;
      inFinalStretch: boolean;
      isSprinting: boolean;
      beatIdx?: number;
      worldX?: number;
      worldY?: number;
      worldZ?: number;
    }[];
  } = {
    gateOpened: false,
    gateReflexQuality: 'none',
    playerRhythmFeedback: { quality: 'none', seq: 0 },
    playerSprintSeq: 0,
    playerReinSeq: 0,
    playerPushSeq: 0,
    playerContactSeq: 0,
    weatherEvent: { type: null, label: null, seq: 0 },
    photoFinishProximity: {
      seq: 0,
      leaderName: '',
      secondName: '',
      playerName: '',
      playerRank: 1,
      playerInvolved: false,
      gapMeters: 99,
      remainingMeters: 999,
    },
    dramaticPhotoEvents: [],
    rankChanges: [],
    aiSprintEvents: [],
    sprintIntensityEvents: [],
    duelShiftEvents: [],
    hoofEvents: [],
  };

  constructor(config: RaceConfig) {
    this.config = config;
    this.track = new TrackGeometryEngine(config.hippodrome, config.distanceMeters, config.surface);
    this.rng = new SeededRandom(config.seed ?? Math.floor(Date.now() % 1000000) + 1337);
    this.dynamicWeather = this.createInitialWeatherState(config.weather);
    this.initWeatherSchedule(config.weather);
    this.initRunners();
  }

  private getTrackConditionWetnessFloor(): number {
    if (this.config.trackCondition === 'agir') return 0.96;
    if (this.config.trackCondition === 'islak') return 0.72;
    if (this.config.trackCondition === 'nemli') return 0.34;
    return 0;
  }

  private createInitialWeatherState(weather: WeatherType): DynamicWeatherState {
    const isLightRain = weather === 'light_rain';
    const isHeavyRain = weather === 'heavy_rain';
    const isFoggy = weather === 'foggy';
    const isSunny = weather === 'sunny' || weather === 'sunset';
    const baseWetness = isHeavyRain ? 1.0 : isLightRain ? 0.68 : 0.0;

    return {
      drizzleIntensity: isHeavyRain ? 0.92 : isLightRain ? 0.52 : 0,
      sunGlareIntensity: weather === 'sunset' ? 0.55 : isSunny ? 0.25 : 0,
      mistDensity: isFoggy ? 0.65 : isLightRain ? 0.14 : isHeavyRain ? 0.24 : 0.03,
      trackWetness: Math.max(baseWetness, this.getTrackConditionWetnessFloor()),
      activeEvent: isLightRain ? 'drizzle' : isFoggy ? 'mist' : null,
      eventLabel: isLightRain ? 'Hafif Çiseleme' : isFoggy ? 'Sis' : null,
    };
  }

  private initWeatherSchedule(weather: WeatherType) {
    const roll = this.rng.next();
    if (weather === 'sunny' || weather === 'sunset') {
      this.weatherSchedule.push({
        startFrac: 0.26 + roll * 0.15,
        endFrac: 0.88,
        type: 'sun_glare',
        peak: weather === 'sunset' ? 0.95 : 0.82,
        label: 'Güneş Parlaması',
        announced: false,
      });
    } else if (weather === 'partly_cloudy' || weather === 'windy') {
      // Sun break glare followed or paired with brief light drizzle
      if (roll < 0.55) {
        this.weatherSchedule.push({
          startFrac: 0.22,
          endFrac: 0.62,
          type: 'sun_glare',
          peak: 0.72,
          label: 'Güneş Parlaması',
          announced: false,
        });
        this.weatherSchedule.push({
          startFrac: 0.60,
          endFrac: 0.98,
          type: 'drizzle',
          peak: 0.48,
          label: 'Hafif Çiseleme',
          announced: false,
        });
      } else {
        this.weatherSchedule.push({
          startFrac: 0.30,
          endFrac: 0.85,
          type: 'drizzle',
          peak: 0.52,
          label: 'Hafif Çiseleme',
          announced: false,
        });
      }
    } else if (weather === 'overcast') {
      this.weatherSchedule.push({
        startFrac: 0.24,
        endFrac: 0.66,
        type: 'mist',
        peak: 0.52,
        label: 'Sis',
        announced: false,
      });
      this.weatherSchedule.push({
        startFrac: 0.52,
        endFrac: 0.98,
        type: 'drizzle',
        peak: 0.58,
        label: 'Hafif Çiseleme',
        announced: false,
      });
    } else if (weather === 'light_rain') {
      this.weatherSchedule.push({
        startFrac: 0.28,
        endFrac: 0.82,
        type: 'drizzle',
        peak: 0.82,
        label: 'Hafif Çiseleme',
        announced: false,
      });
      this.weatherSchedule.push({
        startFrac: 0.45,
        endFrac: 0.95,
        type: 'mist',
        peak: 0.42,
        label: 'Sis',
        announced: false,
      });
    } else if (weather === 'foggy') {
      this.weatherSchedule.push({
        startFrac: 0.18,
        endFrac: 0.88,
        type: 'mist',
        peak: 0.92,
        label: 'Yoğun Sis',
        announced: false,
      });
    } else if (weather === 'night') {
      this.weatherSchedule.push({
        startFrac: 0.35,
        endFrac: 0.92,
        type: 'mist',
        peak: 0.44,
        label: 'Akşam Sisi',
        announced: false,
      });
    }
  }

  private initRunners() {
    if (this.config.customField && this.config.customField.length >= 2) {
      const customList = this.config.customField;
      const laneCap = Math.max(1, this.track.config.laneCount);
      const usedGates = new Set<number>();

      this.horses = customList.map((entry, idx) => {
        let g = Math.max(0, Math.min(laneCap - 1, entry.gate));
        if (usedGates.has(g)) {
          for (let cand = 0; cand < laneCap; cand++) {
            if (!usedGates.has(cand)) {
              g = cand;
              break;
            }
          }
        }
        usedGates.add(g);

        // Controlled dayForm variance + formTrend edge (Banko/Favori stay reliable; Surpriz/Bomba carry higher variance)
        const trendFactor = 1 + Math.max(-0.04, Math.min(0.04, (entry.formTrend ?? 0) * 0.03));
        const dayForm = (1 + (this.rng.next() * 2 - 1) * entry.volatility) * trendFactor;
        const baseStats = entry.horse.stats;
        const effectiveStats: HorseBaseStats = entry.isPlayer
          ? baseStats
          : {
              speed: Math.min(104, Math.round(baseStats.speed * dayForm * 10) / 10),
              stamina: Math.min(104, Math.round(baseStats.stamina * dayForm * 10) / 10),
              sprint: Math.min(104, Math.round(baseStats.sprint * dayForm * 10) / 10),
              acceleration: Math.min(104, Math.round(baseStats.acceleration * dayForm * 10) / 10),
              cornering: Math.min(102, Math.round(baseStats.cornering * dayForm * 10) / 10),
              wetTrack: Math.min(102, Math.round(baseStats.wetTrack * dayForm * 10) / 10),
            };

        const archetype: HorseSimState['aiPlan']['archetype'] =
          entry.algoStyle === 'KACAK'
            ? 'front_runner'
            : entry.algoStyle === 'BEKLEME'
              ? entry.algoRole === 'SÜRPRİZ' || entry.algoRole === 'BOMBA'
                ? 'explosive_sprinter'
                : idx % 2 === 0
                  ? 'late_closer'
                  : 'explosive_sprinter'
              : entry.algoRole === 'BANKO' || entry.algoRole === 'FAVORİ'
                ? 'stalker'
                : idx % 2 === 0
                  ? 'stalker'
                  : 'mid_attacker';

        const roleSkillBonus =
          entry.algoRole === 'BANKO'
            ? 0.06
            : entry.algoRole === 'FAVORİ'
              ? 0.03
              : entry.algoRole === 'BOMBA'
                ? -0.02
                : 0;
        const skillFromPower = Math.max(
          0.44,
          Math.min(1.06, 0.50 + (entry.algoPower / 100) * 0.52 + roleSkillBonus)
        );
        const frontCount = this.config.scenarioSummary?.frontRunnerCount ?? 0;
        const basePaceOffset =
          entry.algoStyle === 'KACAK'
            ? frontCount >= 2
              ? 0.65
              : 0.42
            : entry.algoStyle === 'BEKLEME'
              ? -0.45
              : this.rng.range(-0.22, 0.22);
        const startSample = this.track.sampleHorsePosition(0, g);

        return {
          id: entry.horse.id,
          index: idx,
          isPlayer: entry.isPlayer,
          profile: entry.horse,
          jockey: entry.jockey,
          effectiveStats,
          equippedGear: entry.equippedGear,
          gateNumber: g,
          saddleNumber: entry.saddleNumber,
          distance: 0,
          lane: g,
          targetLane: g,
          lateralVelocity: 0,
          worldX: startSample.x,
          worldY: startSample.y,
          worldZ: startSample.z,
          headingRad: startSample.headingRad,
          curvature: startSample.curvature,
          speedMs: 0,
          speedKmh: 0,
          targetSpeedKmh: 0,
          accelerationMs2: 0,
          maxSpeedReachedKmh: 0,
          stamina: 100,
          harmony: 58,
          harmonySum: 58,
          harmonySamples: 1,
          rhythm: {
            progress: this.rng.range(0, 22),
            lastQuality: 'none',
            lastTriggerTime: -10,
            bonusRemaining: 0,
            bonusStrength: 0,
            streak: 0,
            totalAttempts: 0,
            perfectCount: 0,
            goodCount: 0,
          },
          balance: {
            level: 54,
            greenMin: 42,
            greenMax: 68,
            inGreen: true,
            greenTimeSec: 0,
            cornerPoise: 0.25,
            postCornerRushReady: false,
            postCornerRushActive: false,
          },
          sprint: {
            charges: 5,
            maxCharges: 5,
            regenTimer: 0,
            activeBoostRemaining: 0,
            chainCount: 0,
            totalUsed: 0,
            specialFinalAvailable: false,
            specialFinalActive: false,
            specialFinalUsed: false,
          },
          rank: entry.saddleNumber,
          finished: false,
          finishTimeSec: null,
          noseCrossTimeSec: null,
          contactCount: 0,
          contactPenaltyTimer: 0,
          draftingActive: false,
          blockedAhead: false,
          animState: 'gate_wait',
          stridePhase: this.rng.next(),
          jockeyLean: 0.15,
          jockeyLookYaw: 0,
          jockeyCelebrate: 0,
          isCheckingRein: false,
          lastFootStepQuarter: 0,
          whipSide: 'right',
          sameSideWhipStreak: 0,
          tiredDriftDir: 0,
          aiPlan: {
            archetype,
            nextDecisionTime: this.rng.range(0.15, 0.55),
            preferredLane: entry.algoStyle === 'KACAK' ? Math.min(2, g) : Math.min(3, g),
            targetPaceOffset: basePaceOffset,
            aggression:
              entry.algoStyle === 'KACAK'
                ? this.rng.range(0.74, 0.96)
                : entry.algoRole === 'BANKO' || entry.algoRole === 'FAVORİ'
                  ? this.rng.range(0.62, 0.88)
                  : this.rng.range(0.42, 0.86),
            skillLevel: skillFromPower,
          },
        };
      });
      return;
    }

    const totalRunners = Math.min(10, Math.max(2, this.config.opponentCount + 1));
    // Pick opponents excluding player horse
    const pool = HORSES.filter((h) => h.id !== this.config.playerHorse.id);
    // Shuffle deterministically
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosenOpponents = pool.slice(0, totalRunners - 1);

    const jockeyPool = JOCKEYS.filter((j) => j.id !== this.config.playerJockey.id);
    for (let i = jockeyPool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [jockeyPool[i], jockeyPool[j]] = [jockeyPool[j], jockeyPool[i]];
    }

    // Assign gate slots 0..totalRunners-1
    const gates = Array.from({ length: totalRunners }, (_, i) => i);
    for (let i = gates.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [gates[i], gates[j]] = [gates[j], gates[i]];
    }

    // Pure chance gate draw ("Şans Kurası"), except badStartHandicap scenario
    let playerGate = gates[0];
    if (this.config.badStartHandicap) {
      playerGate = totalRunners - 1;
    }

    const remainingGates = gates.filter((g) => g !== playerGate);

    const runners: { horse: HorseProfile; jockey: JockeyProfile; isPlayer: boolean; gate: number }[] = [
      {
        horse: this.config.playerHorse,
        jockey: this.config.playerJockey,
        isPlayer: true,
        gate: playerGate,
      },
    ];

    chosenOpponents.forEach((h, idx) => {
      runners.push({
        horse: h,
        jockey: jockeyPool[idx % jockeyPool.length],
        isPlayer: false,
        gate: remainingGates[idx] ?? idx,
      });
    });

    // Ensure unique gate numbers 0..totalRunners-1
    const usedGates = new Set<number>();
    runners.forEach((r) => {
      if (usedGates.has(r.gate)) {
        for (let g = 0; g < totalRunners; g++) {
          if (!usedGates.has(g)) {
            r.gate = g;
            break;
          }
        }
      }
      usedGates.add(r.gate);
    });

    const archetypes: HorseSimState['aiPlan']['archetype'][] = [
      'front_runner',
      'stalker',
      'rail_saver',
      'mid_attacker',
      'stayer',
      'late_closer',
      'explosive_sprinter',
    ];

    const careerTier = this.config.playerCareerTier ?? this.config.careerStageLevel ?? this.config.stage?.level ?? 1;
    const careerStageLvl = this.config.careerStageLevel ?? this.config.stage?.level;

    this.horses = runners.map((r, idx) => {
      const effectiveStats = r.isPlayer
        ? applyUpgradesToStats(r.horse.stats, this.config.playerUpgrades, careerTier)
        : this.scaleAiStats(r.horse.stats, careerStageLvl);

      const startSample = this.track.sampleHorsePosition(0, r.gate);
      let archetype: HorseSimState['aiPlan']['archetype'] = 'stalker';
      if (!r.isPlayer && totalRunners >= 5 && (idx === totalRunners - 1 || idx === totalRunners - 2)) {
        // Guarantee dedicated late-closing sprinter threats in every field
        archetype = idx === totalRunners - 1 ? 'explosive_sprinter' : 'late_closer';
      } else if (r.horse.style === 'front_runner') {
        archetype = idx % 2 === 0 ? 'front_runner' : 'rail_saver';
      } else if (r.horse.style === 'closer') {
        archetype = idx % 2 === 0 ? 'late_closer' : 'explosive_sprinter';
      } else if (r.horse.style === 'balanced') {
        archetype = this.config.distanceMeters >= 2000 ? 'stayer' : 'mid_attacker';
      } else {
        archetype = archetypes[idx % archetypes.length];
      }

      return {
        id: r.horse.id,
        index: idx,
        isPlayer: r.isPlayer,
        profile: r.horse,
        jockey: r.jockey,
        effectiveStats,
        gateNumber: r.gate,
        distance: r.isPlayer && this.config.badStartHandicap ? -3.5 : 0,
        lane: r.gate,
        targetLane: r.gate,
        lateralVelocity: 0,
        worldX: startSample.x,
        worldY: startSample.y,
        worldZ: startSample.z,
        headingRad: startSample.headingRad,
        curvature: startSample.curvature,
        speedMs: 0,
        speedKmh: 0,
        targetSpeedKmh: 0,
        accelerationMs2: 0,
        maxSpeedReachedKmh: 0,
        stamina: 100,
        harmony:
          r.isPlayer && this.config.tacticalBriefing === 'front_push'
            ? 62
            : r.isPlayer && this.config.tacticalBriefing === 'draft_stalk'
              ? 60
              : r.isPlayer && this.config.tacticalBriefing === 'late_kick'
                ? 52
                : 55,
        harmonySum: 55,
        harmonySamples: 1,
        rhythm: {
          progress:
            r.isPlayer && this.config.tacticalBriefing === 'front_push'
              ? 55
              : this.rng.range(0, 20),
          lastQuality: 'none',
          lastTriggerTime: -10,
          bonusRemaining: 0,
          bonusStrength: 0,
          streak: 0,
          totalAttempts: 0,
          perfectCount: 0,
          goodCount: 0,
        },
        balance: {
          level: 54,
          greenMin: 42,
          greenMax: 68,
          inGreen: true,
          greenTimeSec: 0,
          cornerPoise: 0.25,
          postCornerRushReady: false,
          postCornerRushActive: false,
        },
        sprint: {
          charges: 5,
          maxCharges: 5,
          regenTimer: 0,
          activeBoostRemaining: 0,
          chainCount: 0,
          totalUsed: 0,
          specialFinalAvailable: false,
          specialFinalActive: false,
          specialFinalUsed: false,
        },
        rank: r.gate + 1,
        finished: false,
        finishTimeSec: null,
        noseCrossTimeSec: null,
        contactCount: 0,
        contactPenaltyTimer: 0,
        draftingActive: false,
        blockedAhead: false,
        animState: 'gate_wait',
        stridePhase: this.rng.next(),
        jockeyLean: 0.15,
        jockeyLookYaw: 0,
        jockeyCelebrate: 0,
        isCheckingRein: false,
        lastFootStepQuarter: 0,
        whipSide: 'right',
        sameSideWhipStreak: 0,
        tiredDriftDir: 0,
        aiPlan: {
          archetype,
          nextDecisionTime: this.rng.range(0.1, 0.5),
          preferredLane: Math.min(3, r.gate),
          targetPaceOffset: this.rng.range(-0.4, 0.4),
          aggression: this.rng.range(0.35, 0.95),
          skillLevel:
            careerStageLvl != null
              ? Math.min(
                  1.1,
                  (0.68 + ((careerStageLvl - 1) / Math.max(1, CAREER_STAGES.length - 1)) * 0.36) *
                    this.rng.range(0.95, 1.05) +
                    (this.config.stakesTier === 'legendary'
                      ? 0.08
                      : this.config.stakesTier === 'elite'
                        ? 0.04
                        : 0)
                )
              : Math.min(1.1, (0.28 + this.config.aiDifficulty * 0.72) * this.rng.range(0.94, 1.04)),
        },
      };
    });
  }

  private scaleAiStats(base: HorseBaseStats, stageLevel?: number): HorseBaseStats {
    const maxStageIdx = Math.max(1, CAREER_STAGES.length - 1);
    const stakesFactor =
      this.config.stakesTier === 'legendary'
        ? 1.05
        : this.config.stakesTier === 'elite'
          ? 1.025
          : 1.0;
    const baseFactor =
      stageLevel != null
        ? 0.935 + (Math.max(0, Math.min(maxStageIdx, stageLevel - 1)) / maxStageIdx) * 0.165
        : 0.945 + this.config.aiDifficulty * 0.135;
    const factor = baseFactor * stakesFactor;
    return {
      speed: Math.min(110, Math.round(base.speed * factor * 10) / 10),
      stamina: Math.min(110, Math.round(base.stamina * factor * 10) / 10),
      sprint: Math.min(110, Math.round(base.sprint * factor * 10) / 10),
      acceleration: Math.min(110, Math.round(base.acceleration * factor * 10) / 10),
      cornering: Math.min(110, Math.round(base.cornering * factor * 10) / 10),
      wetTrack: Math.min(110, Math.round(base.wetTrack * factor * 10) / 10),
    };
  }

  public step(dt: number, playerInput: PlayerInputState) {
    this.events.hoofEvents.length = 0;
    this.events.rankChanges.length = 0;
    this.events.aiSprintEvents.length = 0;
    this.events.sprintIntensityEvents.length = 0;
    this.events.duelShiftEvents.length = 0;
    this.events.dramaticPhotoEvents.length = 0;

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      // Rapid-fill Start Gate Reflex bar (0 -> 100 repeating cleanly every ~0.83s, sweet-spot 78..90%)
      if (!this.startGate.locked) {
        const fillSpeed = 120;
        this.startGate.cursor += fillSpeed * dt;
        if (this.startGate.cursor >= 100) {
          this.startGate.cursor = this.startGate.cursor % 100;
        }
        if (playerInput.rhythmJustPressed || playerInput.sprintJustPressed) {
          this.lockStartGateTiming();
        }
      }
      // Gate wait animations
      for (const h of this.horses) {
        h.animState = 'gate_wait';
        h.stridePhase = (h.stridePhase + dt * 0.5) % 1;
      }
      if (this.countdownTimer <= 0) {
        if (!this.startGate.locked) {
          this.startGate.locked = true;
          this.startGate.quality = 'missed';
          this.startGate.lockedCursor = this.startGate.cursor;
        }
        this.startGate.feedbackTimer = 1.9;
        this.phase = 'racing';
        this.events.gateOpened = true;
        this.events.gateReflexQuality = this.startGate.quality;
        this.applyGateBreak();
      }
      return;
    }

    if (this.phase === 'finished') {
      return;
    }

    this.raceTimeSec += dt;
    this.updateDynamicWeather(dt);

    if (this.playerContactFlashTimer > 0) {
      this.playerContactFlashTimer = Math.max(0, this.playerContactFlashTimer - dt);
      if (this.playerContactFlashTimer === 0) {
        this.playerContactSide = null;
      }
    }
    if (this.playerSameSideWarnTimer > 0) {
      this.playerSameSideWarnTimer = Math.max(0, this.playerSameSideWarnTimer - dt);
    }

    if (this.startGate.feedbackTimer > 0) {
      this.startGate.feedbackTimer = Math.max(0, this.startGate.feedbackTimer - dt);
    }

    if (this.phase === 'cooldown') {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);

      for (const h of this.horses) {
        if (h.finished) {
          this.stepCooldownHorse(h, dt);
        } else {
          this.processOpponentAI(h, dt);
          this.updateRhythmAndSprint(h, dt);
        }
      }

      this.evaluatePackRelations();
      for (const h of this.horses) {
        if (!h.finished) {
          this.stepHorsePhysics(h, dt);
        }
      }
      this.resolveCollisions(dt);

      for (const h of this.horses) {
        if (!h.finished) {
          this.updateSpatialTransform(h, dt);
          this.updateAnimationState(h, dt);
          this.checkFinishCrossing(h, dt);
        }
      }

      this.updateRankings();
      if (this.cooldownTimer > 2.2) {
        this.recordTelemetryAndReplay(false);
      }

      // Finalize race results smoothly after initial finish run-out, while KEEPING the 3D cooldown lap alive!
      if (this.cooldownTimer <= 0 && !this.postFinishReady) {
        this.finalizeRemainingRunners();
        this.postFinishReady = true;
      }
      return;
    }

    // 1. Process inputs (player + AI decisions)
    for (const h of this.horses) {
      if (h.finished) {
        this.stepCooldownHorse(h, dt);
        continue;
      }

      if (h.isPlayer) {
        this.processPlayerInput(h, playerInput, dt);
      } else {
        this.processOpponentAI(h, dt);
      }

      // 2. Update Rhythm timer & Sprint recharge
      this.updateRhythmAndSprint(h, dt);
    }

    // 3. Evaluate spatial relationships (drafting, blockedAhead, ranks)
    this.evaluatePackRelations();

    // 4. Update Speed Physics, Stamina, Harmony, and Integration
    for (const h of this.horses) {
      if (h.finished) continue;
      this.stepHorsePhysics(h, dt);
    }

    // 5. Resolve Lane & Horse-to-Horse Contact Physics (no pass-through!)
    this.resolveCollisions(dt);

    // 6. Update world transforms, animation state, hoofbeats & check finish crossings
    for (const h of this.horses) {
      if (!h.finished) {
        this.updateSpatialTransform(h, dt);
        this.updateAnimationState(h, dt);
        this.checkFinishCrossing(h, dt);
      }
    }

    this.updateRankings();
    this.recordTelemetryAndReplay(true);

    // 7. When player crosses: either enter live post-finish deceleration showcase or finalize immediately (headless QA)
    const player = this.getPlayerHorse();
    if (player.finished) {
      if (this.config.waitForVisualCooldown) {
        this.phase = 'cooldown';
        this.cooldownTimer = 4.6;
      } else {
        this.finalizeRemainingRunners();
        this.postFinishReady = true;
        this.phase = 'finished';
      }
    }
  }

  public lockStartGateTiming(): StartGateState['quality'] {
    if (this.phase !== 'countdown' || this.startGate.locked) {
      return this.startGate.quality;
    }
    const c = this.startGate.cursor;
    this.startGate.locked = true;
    this.startGate.lockedCursor = c;
    // Responsive Sweet-Spot Window: Perfect [75% .. 92%], Good [60% .. 96%]
    if (c >= 75 && c <= 92) {
      this.startGate.quality = 'perfect';
    } else if (c >= 60 && c <= 96) {
      this.startGate.quality = 'good';
    } else {
      this.startGate.quality = 'early';
    }
    return this.startGate.quality;
  }

  public completeCooldownNow() {
    if (!this.postFinishReady) {
      this.finalizeRemainingRunners();
      this.postFinishReady = true;
    }
    this.cooldownTimer = 0;
    this.phase = 'finished';
  }

  private stepCooldownHorse(h: HorseSimState, dt: number) {
    const sinceFinish = Math.max(0, this.raceTimeSec - (h.finishTimeSec ?? this.raceTimeSec));
    const decelRate = sinceFinish < 1.1 ? 5.2 : sinceFinish < 3.4 ? 9.4 : 4.6;
    const cruiseFloor = h.rank === 1 ? 17.5 : h.rank <= 3 ? 15.2 : 13.4;

    h.sprint.activeBoostRemaining = 0;
    h.speedKmh = Math.max(cruiseFloor, h.speedKmh - dt * decelRate);
    h.speedMs = h.speedKmh / 3.6;
    h.accelerationMs2 = h.speedKmh > cruiseFloor + 0.2 ? -decelRate / 3.6 : 0;
    h.isCheckingRein = h.speedKmh < 46;
    h.animState = h.speedKmh > 26 ? 'cruise' : 'cooldown';
    h.jockeyLean += (0.14 - h.jockeyLean) * Math.min(1, dt * 3.5);

    // Winner smoothly parades toward inner grandstand rail & sustains victory gesture
    if (h.rank === 1) {
      h.lane += (0.8 - h.lane) * Math.min(1, dt * 0.9);
      h.jockeyCelebrate = Math.max(0.88, h.jockeyCelebrate);
    } else if (h.rank <= 3) {
      h.jockeyCelebrate = Math.max(0.45, Math.min(0.62, h.jockeyCelebrate));
    } else {
      h.jockeyCelebrate = 0;
    }

    const curvatureRatio = this.track.getCurvatureProgressRatio(h.distance, h.lane);
    h.distance += h.speedMs * curvatureRatio * dt;
    this.updateSpatialTransform(h, dt);
  }

  private applyGateBreak() {
    for (const h of this.horses) {
      const startTrait = h.profile.traits.startReaction / 100;
      const jockeyStart = h.jockey.specialty.startTiming;
      let breakSpeed = 24 + startTrait * 6.5 * jockeyStart;
      if (h.isPlayer && this.config.badStartHandicap) {
        breakSpeed = 16;
      } else if (h.isPlayer) {
        if (this.config.tacticalBriefing === 'front_push') {
          breakSpeed += 1.8;
        }
        if (this.startGate.quality === 'perfect') {
          breakSpeed += 11.5;
          h.harmony = Math.min(100, h.harmony + 12);
          h.rhythm.bonusRemaining = 3.6;
          h.rhythm.bonusStrength = 3.0;
        } else if (this.startGate.quality === 'good') {
          breakSpeed += 5.2;
          h.harmony = Math.min(100, h.harmony + 4.5);
          h.rhythm.bonusRemaining = 2.2;
          h.rhythm.bonusStrength = 1.6;
        } else if (this.startGate.quality === 'early') {
          breakSpeed -= 1.8;
          h.harmony = Math.max(20, h.harmony - 3);
        }
      } else {
        breakSpeed *= 0.92 + h.aiPlan.skillLevel * 0.12;
      }
      h.speedKmh = breakSpeed;
      h.speedMs = breakSpeed / 3.6;
      h.animState = 'gate_break';
    }
  }

  private processPlayerInput(h: HorseSimState, input: PlayerInputState, dt: number) {
    // Smooth progressive lateral steering with responsive pocket-escape assist
    const steerMag = Math.abs(input.steer);
    const curvedSteer = Math.sign(input.steer) * Math.pow(steerMag, 1.28);
    const steerSensitivity = (h.effectiveStats.cornering / 100) * h.jockey.specialty.cornerControl;
    const pocketAssist = h.blockedAhead && steerMag > 0.12 ? 1.24 : 1.0;
    const maxLatRate = 2.75 * (0.90 + steerSensitivity * 0.24) * pocketAssist; // lanes per second
    const desiredLatVel = curvedSteer * maxLatRate;
    const latSnap = h.blockedAhead && steerMag > 0.12 ? 12.2 : 9.4;
    h.lateralVelocity += (desiredLatVel - h.lateralVelocity) * Math.min(1, dt * latSnap);

    // Subtle tired horse drift below 14% stamina; counterable via steering or opposite-side whip
    let driftPush = 0;
    if (h.stamina < 14 && this.phase === 'racing') {
      if (!h.tiredDriftDir || Math.abs(h.tiredDriftDir) < 0.05) {
        h.tiredDriftDir = h.lastWhipSide === 'left' ? 0.50 : -0.50;
      }
      if (steerMag > 0.22 && Math.sign(input.steer) !== Math.sign(h.tiredDriftDir)) {
        h.tiredDriftDir *= Math.max(0, 1 - dt * 2.8);
      } else {
        driftPush = h.tiredDriftDir * 0.24;
      }
    } else {
      h.tiredDriftDir = 0;
    }

    h.lane = Math.max(0, Math.min(this.track.config.laneCount - 1, h.lane + (h.lateralVelocity + driftPush) * dt));

    h.jockeyLookYaw += (input.lookYaw - h.jockeyLookYaw) * Math.min(1, dt * 10);

    // Interactive Rein ("Dizgin") tap: rapidly accelerates rhythm/tempo gauge & sharpens stride sync
    if (input.reinJustPressed) {
      this.events.playerReinSeq += 1;
      const boostStep = h.rhythm.progress >= 74 ? 9.0 : 16.5;
      h.rhythm.progress = Math.min(99.5, h.rhythm.progress + boostStep);
      h.harmony = Math.min(100, h.harmony + 0.8);
    }

    // Rhythm trigger (edge-triggered)
    if (input.rhythmJustPressed) {
      const quality = this.triggerRhythm(h);
      this.events.playerRhythmFeedback = {
        quality,
        seq: this.events.playerRhythmFeedback.seq + 1,
      };
    }

    // Sprint trigger (edge-triggered, 5 charges, left or right hand whip)
    if (input.sprintJustPressed) {
      if (this.triggerSprint(h, input.sprintSide)) {
        this.events.playerSprintSeq += 1;
      }
    }

    // Rein hold ("Dizgin basılı"): fills rhythm bar rapidly, gently steadies pace, conserves energy
    // Hand-push ("SÜR basılı"): urges horse into deeper gallop drive without spending whip charges
    if (input.easePaceHeld) {
      h.aiPlan.targetPaceOffset = -0.45;
      h.isCheckingRein = true;
      h.isPushing = false;
    } else if (input.pushHeld && this.phase === 'racing' && h.stamina > 6) {
      const wasPushing = Boolean(h.isPushing);
      h.aiPlan.targetPaceOffset = 0.28;
      h.isCheckingRein = false;
      h.isPushing = true;
      if (!wasPushing) {
        this.events.playerPushSeq += 1;
      }
    } else {
      h.aiPlan.targetPaceOffset = 0;
      h.isCheckingRein = false;
      h.isPushing = false;
    }

    // Denge Barı (Balance Bar): holding left control lifts gauge toward green zone (42..68)
    // Staying inside green zone saves stamina, holds turn line, and charges post-corner rush!
    if (this.phase === 'racing') {
      const strideOsc = Math.sin(this.raceTimeSec * 4.2 + h.stridePhase * Math.PI * 2) * 8.5;
      const cornerLoad = Math.abs(h.curvature) > 0.0012 ? 12.5 : 0;
      const naturalPull = -31.0 - cornerLoad + strideOsc;
      const liftForce = input.balanceHeld ? 62.0 : 0;
      const nextBal = h.balance.level + (naturalPull + liftForce) * dt;
      h.balance.level = Math.max(0, Math.min(100, nextBal));
      h.balance.inGreen =
        h.balance.level >= h.balance.greenMin && h.balance.level <= h.balance.greenMax;

      if (h.balance.inGreen) {
        h.balance.greenTimeSec += dt;
        const poiseGainRate = Math.abs(h.curvature) > 0.0012 ? 0.36 : 0.18;
        h.balance.cornerPoise = Math.min(1.0, h.balance.cornerPoise + dt * poiseGainRate);
        h.harmony = Math.min(100, h.harmony + dt * 1.45);
      } else {
        h.balance.cornerPoise = Math.max(0.15, h.balance.cornerPoise - dt * 0.06);
      }

      const remaining = Math.max(0, this.config.distanceMeters - h.distance);
      const progressFrac = h.distance / Math.max(100, this.config.distanceMeters);
      if (
        progressFrac >= 0.56 &&
        Math.abs(h.curvature) < 0.0016 &&
        remaining <= Math.min(720, this.config.distanceMeters * 0.45)
      ) {
        h.balance.postCornerRushReady = true;
      }
      h.balance.postCornerRushActive =
        h.balance.postCornerRushReady && h.sprint.activeBoostRemaining > 0;
    }

    if (this.phase === 'racing') {
      if (h.balance.inGreen || h.rhythm.progress >= 64 || h.rhythm.bonusRemaining > 0.1) {
        this.playerIdealTempoSec += dt;
      }
      if (h.blockedAhead) {
        this.playerBoxedSec += dt;
      }
      const curBand = Math.round(h.lane);
      if (this.raceTimeSec > 1.2) {
        if (this.playerLastLaneBand >= 0 && curBand !== this.playerLastLaneBand) {
          this.playerLaneChanges += 1;
        }
        this.playerLastLaneBand = curBand;
      }
    }
  }

  private triggerRhythm(h: HorseSimState): HorseSimState['rhythm']['lastQuality'] {
    const p = h.rhythm.progress;
    h.rhythm.totalAttempts += 1;
    h.rhythm.lastTriggerTime = this.raceTimeSec;

    let quality: HorseSimState['rhythm']['lastQuality'] = 'early';
    const skillFactor = 0.89 + (h.profile.traits.rhythmSkill / 100) * 0.22;
    const paceControl = h.jockey.specialty.paceControl;

    if (p >= 82) {
      quality = 'perfect';
      h.rhythm.perfectCount += 1;
      h.rhythm.streak += 1;
      const streakMult = Math.min(1.24, 1 + (h.rhythm.streak - 1) * 0.055);
      h.rhythm.bonusRemaining = 6.2;
      h.rhythm.bonusStrength = 2.65 * skillFactor * paceControl * streakMult;
      h.harmony = Math.min(100, h.harmony + (5.4 + h.rhythm.streak * 0.65) * h.jockey.specialty.horseHarmony);
      h.stamina = Math.min(100, h.stamina + 0.85);
    } else if (p >= 64) {
      quality = 'good';
      h.rhythm.goodCount += 1;
      h.rhythm.streak = Math.max(0, h.rhythm.streak);
      h.rhythm.bonusRemaining = 4.6;
      h.rhythm.bonusStrength = 1.72 * skillFactor * paceControl;
      h.harmony = Math.min(100, h.harmony + 2.6 * h.jockey.specialty.horseHarmony);
      h.stamina = Math.min(100, h.stamina + 0.35);
    } else if (p >= 38) {
      quality = 'short';
      h.rhythm.streak = 0;
      h.rhythm.bonusRemaining = 3.0;
      h.rhythm.bonusStrength = 0.9 * skillFactor;
      h.harmony = Math.min(100, h.harmony + 0.6);
    } else {
      quality = 'early';
      h.rhythm.streak = 0;
      h.rhythm.bonusRemaining = 1.5;
      h.rhythm.bonusStrength = 0.3;
      h.harmony = Math.max(15, h.harmony - 2.0);
      h.stamina = Math.max(0, h.stamina - 0.3);
    }

    h.rhythm.lastQuality = quality;
    h.rhythm.progress = 0; // Immediate reset on valid press!
    return quality;
  }

  private triggerSprint(h: HorseSimState, side?: 'left' | 'right'): boolean {
    if (h.sprint.charges < 1) return false;
    h.sprint.charges -= 1;
    h.sprint.totalUsed += 1;

    const chosenSide: 'left' | 'right' =
      side ?? (h.lastWhipSide === 'left' ? 'right' : h.lastWhipSide === 'right' ? 'left' : 'right');
    const isExplicitSameSide = Boolean(side && h.lastWhipSide === chosenSide);
    h.sameSideWhipStreak = isExplicitSameSide ? (h.sameSideWhipStreak ?? 1) + 1 : 1;
    h.whipSide = chosenSide;
    h.lastWhipSide = chosenSide;

    if (h.isPlayer) {
      if (chosenSide === 'left') this.playerWhipLeftCount += 1;
      else this.playerWhipRightCount += 1;

      if (isExplicitSameSide && h.sameSideWhipStreak >= 2) {
        this.playerSameSidePenaltyCount += 1;
        this.playerSameSideWarnTimer = 1.65;
        h.harmony = Math.max(15, h.harmony - 2.2);
        h.stamina = Math.max(0, h.stamina - 0.9);
      }

      if (h.stamina < 16) {
        h.tiredDriftDir = chosenSide === 'left' ? 0.65 : -0.65;
      }
    }

    // Detect consecutive sprint chaining
    if (h.sprint.activeBoostRemaining > -0.8) {
      h.sprint.chainCount += 1;
    } else {
      h.sprint.chainCount = 1;
    }

    h.sprint.activeBoostRemaining = SPRINT_SURGE_SEC;

    // Excessive sprint chaining damages rhythm & harmony & incurs extra stamina cost
    if (h.sprint.chainCount >= 3) {
      h.harmony = Math.max(15, h.harmony - 3.5);
      h.stamina = Math.max(0, h.stamina - 1.6 * (h.sprint.chainCount - 2));
    }

    // Check special final 250m attack
    const remaining = Math.max(0, this.config.distanceMeters - h.distance);
    if (remaining <= 250 && h.harmony >= 66 && !h.sprint.specialFinalUsed && h.stamina >= 10) {
      h.sprint.specialFinalActive = true;
      h.sprint.specialFinalUsed = true;
    }
    if (this.phase === 'racing') {
      const remMeters = Math.round(remaining);
      const activeSprinters = this.horses.filter(
        (x) => !x.finished && (x.id === h.id || x.sprint.activeBoostRemaining > 0.15)
      ).length;

      let rivalSprint: { horseName: string; rank: number } | undefined;
      let latestRivalTime = -1;
      for (const [id, info] of this.recentSprintTimes.entries()) {
        if (id === h.id) continue;
        if (this.raceTimeSec - info.time <= 2.6 && info.time > latestRivalTime && Math.abs(info.rank - h.rank) <= 3) {
          latestRivalTime = info.time;
          rivalSprint = { horseName: info.horseName, rank: info.rank };
        }
      }
      this.recentSprintTimes.set(h.id, {
        time: this.raceTimeSec,
        horseName: h.profile.name,
        rank: h.rank,
      });

      let kind: 'single' | 'counter' | 'frenzy' | 'chain_fatigue' = 'single';
      if (activeSprinters >= 3 && remMeters <= 780) {
        kind = 'frenzy';
      } else if (h.sprint.chainCount >= 2 && h.stamina < 38) {
        kind = 'chain_fatigue';
      } else if (rivalSprint) {
        kind = 'counter';
      }

      if (!h.isPlayer && h.rank <= 5) {
        this.events.aiSprintEvents.push({
          horseId: h.id,
          horseName: h.profile.name,
          rank: h.rank,
          remainingMeters: remMeters,
        });
      }

      const allowIntensityEmit =
        kind !== 'single'
          ? this.raceTimeSec - this.lastSprintIntensityTime > 1.85
          : (h.isPlayer || h.rank <= 6) && this.raceTimeSec - this.lastSprintIntensityTime > 2.6;

      if (allowIntensityEmit && this.raceTimeSec > 2.0) {
        this.lastSprintIntensityTime = this.raceTimeSec;
        this.sprintIntensitySeq += 1;
        this.events.sprintIntensityEvents.push({
          seq: this.sprintIntensitySeq,
          kind,
          horseId: h.id,
          horseName: h.profile.name,
          jockeyName: h.jockey.name,
          isPlayer: h.isPlayer,
          rivalName: rivalSprint?.horseName,
          rank: h.rank,
          activeSprinters,
          chainCount: h.sprint.chainCount,
          stamina: Math.round(h.stamina),
          remainingMeters: remMeters,
        });
      }
    }
    return true;
  }

  private updateRhythmAndSprint(h: HorseSimState, dt: number) {
    // Rhythm progress fills faster when player uses Dizgin (rein control), holding cleanly at peak
    const reinAccelMult = h.isCheckingRein ? 2.35 : 1.0;
    const fillRate = (100 / RHYTHM_CYCLE_SEC) * reinAccelMult;
    if (h.rhythm.progress < 100) {
      h.rhythm.progress = Math.min(100, h.rhythm.progress + fillRate * dt);
    } else {
      if (!this.peakTimers.has(h.id)) {
        this.peakTimers.set(h.id, RHYTHM_PEAK_HOLD_SEC);
      }
      const rem = (this.peakTimers.get(h.id) ?? 0) - dt;
      if (rem <= 0) {
        this.peakTimers.delete(h.id);
        h.rhythm.progress = 0;
      } else {
        this.peakTimers.set(h.id, rem);
      }
    }

    if (h.rhythm.bonusRemaining > 0) {
      h.rhythm.bonusRemaining = Math.max(0, h.rhythm.bonusRemaining - dt);
      if (h.rhythm.bonusRemaining === 0) h.rhythm.bonusStrength = 0;
    }

    const slipRem = this.slingshotTimers.get(h.id) ?? 0;
    if (slipRem > 0) {
      this.slingshotTimers.set(h.id, Math.max(0, slipRem - dt));
    }

    // Sprint 5-second recharge per charge (up to 5)
    if (h.sprint.charges < h.sprint.maxCharges) {
      const recoveryBoost = 0.94 + (h.profile.traits.sprintRecovery / 100) * 0.12;
      h.sprint.regenTimer += dt * recoveryBoost;
      if (h.sprint.regenTimer >= SPRINT_REGEN_SEC) {
        h.sprint.regenTimer -= SPRINT_REGEN_SEC;
        h.sprint.charges += 1;
      }
    } else {
      h.sprint.regenTimer = 0;
    }

    // Sprint surge timer (can go negative to track cooldown between chained sprints)
    if (h.sprint.activeBoostRemaining > -2.5) {
      h.sprint.activeBoostRemaining -= dt;
      if (h.sprint.activeBoostRemaining <= -1.2) {
        h.sprint.chainCount = 0;
        h.sprint.specialFinalActive = false;
      }
    }

    const remaining = this.config.distanceMeters - h.distance;
    h.sprint.specialFinalAvailable =
      remaining <= 250 && h.harmony >= 66 && !h.sprint.specialFinalUsed && h.sprint.charges >= 1;
  }

  private peakTimers = new Map<string, number>();

  private processOpponentAI(h: HorseSimState, dt: number) {
    const remaining = this.config.distanceMeters - h.distance;
    const progressFrac = h.distance / this.config.distanceMeters;
    const skill = h.aiPlan.skillLevel;

    // 1. Utility Rhythm decision
    // High-skill AI hits Good/Perfect rhythm more reliably (~68-94%)
    const targetTrigger = 62 + skill * 34 + (this.rng.next() - 0.5) * 10;
    if (h.rhythm.progress >= Math.min(98, targetTrigger) && h.rhythm.bonusRemaining < 1.2) {
      this.triggerRhythm(h);
    }

    // 2. Strategic Lane & Traffic Avoidance
    if (this.raceTimeSec >= h.aiPlan.nextDecisionTime) {
      h.aiPlan.nextDecisionTime = this.raceTimeSec + this.rng.range(0.35, 0.75);
      let desiredLane = h.lane;

      // Prefer inside rail in turns if rail_saver or front_runner
      const sample = this.track.sampleHorsePosition(h.distance, h.lane);
      if (h.blockedAhead) {
        // Look for an open lane inside or outside
        const insideClear = h.lane >= 1.2 && this.isLaneOpen(h, h.lane - 1.2);
        const outsideClear = h.lane <= this.track.config.laneCount - 2.2 && this.isLaneOpen(h, h.lane + 1.3);
        if (insideClear && (sample.curvature > 0 || h.aiPlan.archetype === 'rail_saver')) {
          desiredLane = Math.max(0.2, h.lane - 1.25);
        } else if (outsideClear) {
          desiredLane = Math.min(this.track.config.laneCount - 1.2, h.lane + 1.35);
        } else if (insideClear) {
          desiredLane = Math.max(0.2, h.lane - 1.25);
        }
      } else if (sample.curvature > 0 && skill > 0.6) {
        // Smart AI gravitates closer to inner rail on turns if unobstructed
        if (h.lane > 1.2 && this.isLaneOpen(h, h.lane - 1.0)) {
          desiredLane = Math.max(0.4, h.lane - 0.9);
        }
      } else if (h.aiPlan.archetype === 'late_closer' && remaining < 550) {
        // Swing wide for clean closing path
        desiredLane = Math.min(this.track.config.laneCount - 2, Math.max(2.5, h.lane));
      } else if (h.aiPlan.archetype === 'rail_saver') {
        desiredLane = Math.min(1.5, h.lane);
      }

      h.targetLane = desiredLane;

      // 3. Utility Sprint Decision
      const leaderDist = this.horses.reduce((m, o) => Math.max(m, o.distance), 0);
      const gapToLeader = leaderDist - h.distance;
      let sprintUtility = 0;

      const isCloser =
        h.aiPlan.archetype === 'late_closer' || h.aiPlan.archetype === 'explosive_sprinter';
      const minBoostGap = isCloser && remaining < 360 ? -0.15 : 0.05;

      if (h.sprint.charges >= 1 && h.sprint.activeBoostRemaining <= minBoostGap && !h.blockedAhead) {
        if (h.aiPlan.archetype === 'front_runner') {
          if (progressFrac < 0.25 && h.rank > 2 && h.stamina > 65) sprintUtility += 0.65;
          if (remaining < 460 && h.stamina > 20) sprintUtility += 0.84;
        } else if (h.aiPlan.archetype === 'mid_attacker') {
          if (progressFrac > 0.45 && progressFrac < 0.7 && h.stamina > 46) sprintUtility += 0.72;
          if (remaining < 400 && h.stamina > 16) sprintUtility += 0.88;
        } else if (isCloser) {
          if (remaining < 440 && h.stamina > 22) sprintUtility += 0.82;
          if (remaining < 260 && h.stamina > 7) sprintUtility += 1.04;
        } else {
          // stalker / rail_saver / stayer
          if (gapToLeader > 10 && remaining < 750 && h.stamina > 34) sprintUtility += 0.74;
          if (remaining < 380 && h.stamina > 15) sprintUtility += 0.90;
        }

        // Don't waste sprint if stamina is dangerously low early
        if (h.stamina < 25 && remaining > 420) sprintUtility *= 0.2;
        // Scale by skill and avoid unnecessary chaining if charges <= 1 before 200m
        if (h.sprint.charges === 1 && remaining > 240) sprintUtility *= 0.35;

        // Thrilling head-to-head counter-whip duel when player surges alongside inside final 350m
        if (remaining < 350 && !h.isPlayer) {
          const playerRef = this.horses.find((o) => o.isPlayer);
          if (
            playerRef &&
            playerRef.sprint.activeBoostRemaining > 0.15 &&
            Math.abs(playerRef.distance - h.distance) < 4.5 &&
            h.stamina > 12
          ) {
            sprintUtility += 0.22 * skill;
          }
        }

        if (sprintUtility > 0.62 - skill * 0.14) {
          this.triggerSprint(h);
        }
      }

      // Pace adjustment by archetype
      if (h.aiPlan.archetype === 'front_runner' && progressFrac < 0.50) {
        h.aiPlan.targetPaceOffset = 0.95;
        h.isCheckingRein = false;
      } else if (
        (isCloser || h.aiPlan.archetype === 'stayer') &&
        progressFrac < 0.56
      ) {
        h.aiPlan.targetPaceOffset = -0.65;
        h.isCheckingRein = true;
      } else {
        h.aiPlan.targetPaceOffset = 0;
        h.isCheckingRein = false;
      }
    }

    // Smooth lateral steering toward targetLane
    const laneDiff = h.targetLane - h.lane;
    const maxLatRate = 2.1 * (0.85 + (h.effectiveStats.cornering / 100) * 0.25);
    const desiredVel = Math.max(-maxLatRate, Math.min(maxLatRate, laneDiff * 2.2));
    h.lateralVelocity += (desiredVel - h.lateralVelocity) * Math.min(1, dt * 6);
    h.lane = Math.max(0, Math.min(this.track.config.laneCount - 1, h.lane + h.lateralVelocity * dt));
  }

  private isLaneOpen(self: HorseSimState, testLane: number): boolean {
    for (const other of this.horses) {
      if (other.id === self.id || other.finished) continue;
      if (Math.abs(other.lane - testLane) < 0.95 && Math.abs(other.distance - self.distance) < 4.5) {
        return false;
      }
    }
    return true;
  }

  private evaluatePackRelations() {
    let leadDist = 0;
    let secondDist = 0;
    for (const h of this.horses) {
      if (h.distance > leadDist) {
        secondDist = leadDist;
        leadDist = h.distance;
      } else if (h.distance > secondDist) {
        secondDist = h.distance;
      }
    }
    this.currentLeaderDist = leadDist;
    this.currentSecondDist = secondDist;

    for (const h of this.horses) {
      if (h.finished) continue;
      let drafting = false;
      let blocked = false;

      for (const other of this.horses) {
        if (other.id === h.id || other.finished) continue;
        const dAhead = other.distance - h.distance;
        const laneDiff = Math.abs(other.lane - h.lane);

        if (dAhead > 1.2 && dAhead < 8.0 && laneDiff < 1.05) {
          drafting = true;
        }
        if (dAhead > 0.3 && dAhead < 3.0 && laneDiff < 0.68 && other.speedKmh <= h.speedKmh + 0.5) {
          blocked = true;
        }
      }

      const prevDraft = this.wasDraftingMap.get(h.id) ?? false;
      if (prevDraft && !drafting && !blocked) {
        // Pulled out of slipstream into clean air -> trigger 1.5s slingshot burst!
        this.slingshotTimers.set(h.id, 1.5);
      }
      this.wasDraftingMap.set(h.id, drafting);

      h.draftingActive = drafting;
      h.blockedAhead = blocked;
    }
  }

  private stepHorsePhysics(h: HorseSimState, dt: number) {
    const stats = h.effectiveStats;
    const traits = h.profile.traits;
    const jockey = h.jockey.specialty;
    const surface = this.config.surface;
    const weather = this.config.weather;

    const isWet =
      weather === 'light_rain' ||
      weather === 'heavy_rain' ||
      this.dynamicWeather.trackWetness > 0.22;
    const isHeavyRain = weather === 'heavy_rain' || this.config.trackCondition === 'agir';
    const wetness = Math.max(this.dynamicWeather.trackWetness, this.getTrackConditionWetnessFloor());

    // 1. Natural Speed (56-58 km/h Thoroughbred, ~53-55 km/h Arabian in TJK Live) + Surface & Distance capabilities
    const speedNorm = (stats.speed - 80) / 20; // ~0.15 to 0.9
    const breedCruiseOffset =
      this.config.mode === 'tjk_live' && h.profile.morphology.breed === 'arap' ? -2.9 : 0;
    let naturalSpeed = 56.2 + breedCruiseOffset + speedNorm * 1.75;

    const surfaceMatch = h.profile.preferredSurfaces.includes(surface);
    naturalSpeed += surfaceMatch ? 0.60 : -0.45;

    const [minPrefDist, maxPrefDist] = h.profile.preferredDistances;
    const distOutGap =
      this.config.distanceMeters < minPrefDist
        ? minPrefDist - this.config.distanceMeters
        : this.config.distanceMeters > maxPrefDist
          ? this.config.distanceMeters - maxPrefDist
          : 0;
    if (distOutGap > 0) {
      naturalSpeed -= Math.min(0.45, distOutGap / 1400);
    }

    // 2. Rhythm Bonus (Good 58-59, Perfect 59-60)
    const rhythmBonus = h.rhythm.bonusRemaining > 0 ? h.rhythm.bonusStrength : 0;

    // 3. Sprint Bonus + Slipstream Slingshot + Rhythm-Sprint Timing Synergy
    let sprintBonus = 0;
    if (h.sprint.activeBoostRemaining > 0) {
      const sprintStatNorm = (stats.sprint - 78) / 22; // ~0..1
      const surgeProfile = Math.min(1, h.sprint.activeBoostRemaining / 0.35); // smooth ramp down at end
      const diminishing = h.sprint.chainCount <= 1 ? 1.0 : Math.pow(0.76, h.sprint.chainCount - 1);
      const sameSideMult = (h.sameSideWhipStreak ?? 1) >= 2 ? 0.85 : 1.0;
      const blockedFactor = h.blockedAhead ? 0.42 : 1.0;
      const rhythmComboMult = !h.blockedAhead && h.rhythm.bonusRemaining > 0.4 ? 1.12 : 1.0;
      const baseSprintGain = (5.5 + sprintStatNorm * 1.95) * jockey.sprintEfficiency * rhythmComboMult;
      sprintBonus = baseSprintGain * surgeProfile * diminishing * sameSideMult * blockedFactor;

      if (h.sprint.specialFinalActive) {
        sprintBonus += 1.25 * jockey.finalAttack;
      }

      // Post-corner home straightaway whip rush amplified by green-zone balance poise!
      if (h.isPlayer && h.balance.postCornerRushReady && !h.blockedAhead) {
        const rushBoost = (1.95 + h.balance.cornerPoise * 1.45) * surgeProfile;
        sprintBonus += rushBoost;
      }
    }

    const slingshotTimer = this.slingshotTimers.get(h.id) ?? 0;
    const slingshotBonus = slingshotTimer > 0 && !h.blockedAhead ? 1.55 * Math.min(1, slingshotTimer / 0.4) : 0;
    const pushBonus =
      h.isPushing && !h.isCheckingRein && h.stamina > 6
        ? (h.blockedAhead ? 0.65 : 1.55 * jockey.finalAttack)
        : 0;

    // 4. Penalties (Fatigue, Surface/Weather, Contact, Turn)
    // Fatigue penalty rises smoothly below 28% stamina
    let fatiguePenalty = 0;
    if (h.stamina < 28) {
      const fatFrac = 1 - h.stamina / 28;
      const retention = 0.85 + (traits.speedRetention / 100) * 0.25;
      fatiguePenalty = (Math.pow(fatFrac, 1.45) * 9.5) / retention;
    }

    // Surface & Dynamic Weather / TrackCondition penalty
    let surfacePenalty = 0;
    if (surface === 'dirt') surfacePenalty += 0.45;
    if (surface === 'synthetic') surfacePenalty += 0.15;
    if (wetness > 0.08) {
      const wetResist = stats.wetTrack / 100;
      const baseWet = isHeavyRain ? 2.45 : wetness * 1.65;
      const rawWetPenalty = baseWet * (1.38 - wetResist * 0.88);
      surfacePenalty += Math.max(0.05, rawWetPenalty);
    }

    // Contact penalty
    let contactPenalty = 0;
    if (h.contactPenaltyTimer > 0) {
      h.contactPenaltyTimer = Math.max(0, h.contactPenaltyTimer - dt);
      contactPenalty = 2.6 * (h.contactPenaltyTimer / 0.65);
    }

    // Turn penalty (sharp cornering slows on tight-turn hippodromes if cornering stat is low)
    const sample = this.track.sampleHorsePosition(h.distance, h.lane);
    h.curvature = sample.curvature;
    let turnPenalty = 0;
    if (sample.curvature > 0) {
      const cornerNorm = (stats.cornering / 100) * jockey.cornerControl;
      const tightTurnScale = this.config.hippodrome.turnRadius <= 128 ? 1.35 : 1.0;
      turnPenalty = Math.max(0.1, (1.18 - cornerNorm) * 2.2 * tightTurnScale);
      if (h.isPlayer && h.balance.inGreen) {
        turnPenalty *= 0.48;
      }
    }

    // Harmony subtle efficiency effect (never cripples, rewards mastery)
    const harmonyFactor = 0.985 + (h.harmony / 100) * 0.03;

    // Final stretch competitiveness + Tight-Pack / Late-Closer Thriller Engine
    const remaining = this.config.distanceMeters - h.distance;
    const progressFrac = h.distance / Math.max(100, this.config.distanceMeters);
    const leadGap = Math.max(0, this.currentLeaderDist - this.currentSecondDist);
    const gapToLeader = Math.max(0, this.currentLeaderDist - h.distance);

    // Aerodynamic solo-leader wind drag mid-race prevents effortless runaway gaps
    const soloLeadDrag =
      h.distance >= this.currentLeaderDist - 0.05 &&
      leadGap > 1.8 &&
      !h.draftingActive &&
      progressFrac > 0.10 &&
      progressFrac < 0.78
        ? Math.min(1.15, (leadGap - 1.8) * 0.24)
        : 0;

    // Contender pursuit drive & closing sprinter charge keep finishes dramatic
    let aiThrillerDrive = 0;
    if (!h.isPlayer) {
      if (progressFrac > 0.20 && progressFrac < 0.80 && gapToLeader > 2.2 && h.stamina > 22 && h.rank <= 6) {
        aiThrillerDrive += Math.min(1.40, (gapToLeader - 2.2) * 0.16) * (0.72 + h.aiPlan.skillLevel * 0.36);
      }
      if (remaining < 430 && h.stamina > 14 && h.rank <= 7) {
        const isCloserArch =
          h.aiPlan.archetype === 'explosive_sprinter' || h.aiPlan.archetype === 'late_closer';
        const closerBase = isCloserArch ? 1.12 : 0.58;
        aiThrillerDrive += closerBase * (0.76 + h.aiPlan.skillLevel * 0.34);
      }
    }

    const tacticFinalBonus =
      h.isPlayer &&
      this.config.tacticalBriefing === 'late_kick' &&
      remaining <= 400 &&
      h.sprint.activeBoostRemaining > 0
        ? 0.75
        : h.isPlayer && this.config.tacticalBriefing === 'draft_stalk' && h.draftingActive
          ? 0.35
          : 0;
    const stretchBonus =
      (remaining < 350 && h.stamina > 18
        ? ((traits.finalStretch - 85) / 100) * 1.4 * jockey.finalAttack
        : 0) + tacticFinalBonus;

    const rawTarget =
      (naturalSpeed +
        rhythmBonus +
        sprintBonus +
        slingshotBonus +
        pushBonus +
        stretchBonus +
        aiThrillerDrive +
        h.aiPlan.targetPaceOffset -
        soloLeadDrag -
        fatiguePenalty -
        surfacePenalty -
        contactPenalty -
        turnPenalty) *
      harmonyFactor;

    // Enforce realistic top speed cap (straightaway post-corner rush reaches ~67.8 km/h!)
    const maxSpeedCap = h.isPlayer && h.balance.postCornerRushActive ? 67.85 : 65.85;
    h.targetSpeedKmh = Math.max(36, Math.min(maxSpeedCap, rawTarget));

    // Smooth PS5-grade velocity convergence (clean-air rhythm+sprint kicks sharply)
    const accelNorm = stats.acceleration / 100;
    const comboAccelBoost =
      h.sprint.activeBoostRemaining > 0 && (h.rhythm.bonusRemaining > 0.4 || h.balance.postCornerRushActive)
        ? 1.18
        : 1.0;
    const accelRate =
      h.targetSpeedKmh > h.speedKmh
        ? (h.sprint.activeBoostRemaining > 0 ? 4.95 : 2.65) * (0.80 + accelNorm * 0.42) * comboAccelBoost
        : 2.75; // gradual deceleration when exiting sprint!

    const prevSpeedMs = h.speedMs;
    h.speedKmh += (h.targetSpeedKmh - h.speedKmh) * Math.min(1, dt * accelRate);
    h.speedKmh = Math.min(maxSpeedCap, Math.max(0, h.speedKmh));
    h.speedMs = h.speedKmh / 3.6;
    h.accelerationMs2 = (h.speedMs - prevSpeedMs) / dt;
    if (h.speedKmh > h.maxSpeedReachedKmh) {
      h.maxSpeedReachedKmh = h.speedKmh;
    }

    // 5. Harmony Update (Ideal Rank Position + Clean Ride)
    const [idealMin, idealMax] = h.profile.idealRankRange;
    if (h.rank >= idealMin && h.rank <= idealMax) {
      h.harmony = Math.min(100, h.harmony + dt * 1.8 * jockey.horseHarmony);
    } else {
      const distOut = h.rank < idealMin ? idealMin - h.rank : h.rank - idealMax;
      h.harmony = Math.max(20, h.harmony - dt * 0.45 * distOut);
    }
    h.harmonySum += h.harmony;
    h.harmonySamples += 1;

    // 6. Stamina Engine (Realistic progressive depletion: pacing & Dizgin preserve kick, reckless whipping fatigues)
    const baseDrain = 0.47; // % per second base at 1600m natural cruise
    const distanceFactor = Math.pow(1600 / Math.max(950, this.config.distanceMeters), 0.72);
    let surfaceFactor = surface === 'dirt' ? 1.09 : surface === 'synthetic' ? 0.98 : 1.0;
    surfaceFactor *= surfaceMatch ? 0.94 : 1.07;
    if (distOutGap > 0) {
      surfaceFactor *= 1 + Math.min(0.12, distOutGap / 3200);
    } else {
      surfaceFactor *= 0.96;
    }
    if (wetness > 0.08) {
      surfaceFactor *= isHeavyRain ? 1.14 : 1 + wetness * 0.09;
      surfaceFactor *= 1.04 + wetness * 0.11 - (stats.wetTrack / 100) * 0.28 * wetness;
    }
    // Dynamic Sun Glare & Mist conditioning effects
    const glareExposure = !h.draftingActive ? this.dynamicWeather.sunGlareIntensity * 0.04 : 0;
    const mistHumidity = this.dynamicWeather.mistDensity * 0.025;
    surfaceFactor *= 1 + glareExposure + mistHumidity;

    // Non-linear pace curve: rhythmic cruising is sustainable,
    // whipping/sprinting and chaining drain sharply, while rein-check ("Dizgin") saves energy.
    const speedExcess = Math.max(-5, h.speedKmh - 57.4);
    const paceFactor =
      speedExcess >= 0
        ? 1 + Math.pow(speedExcess / 4.5, 1.6) * 0.78
        : Math.max(0.45, 1 + speedExcess * 0.10);

    const sprintDrainMult =
      h.sprint.activeBoostRemaining > 0
        ? 1.62 + Math.max(0, h.sprint.chainCount - 1) * 0.52
        : 1.0;
    const staminaStatFactor = 1.28 - (stats.stamina / 100) * 0.56;
    const jockeyEfficiency = jockey.energyManagement;
    const harmonyEfficiency = 1.10 - (h.harmony / 100) * 0.24;
    const draftBonus = h.draftingActive ? 0.75 : 1.0;
    const reinSaveFactor = h.isCheckingRein ? 0.42 : h.isPushing ? 1.18 : 1.0;
    const balanceDrainFactor = h.isPlayer ? (h.balance.inGreen ? 0.54 : 1.14) : 1.0;
    const turnDrain = sample.curvature > 0 ? (h.isPlayer && h.balance.inGreen ? 0.96 : 1.04) : 1.0;

    const energyDrain =
      baseDrain *
      distanceFactor *
      surfaceFactor *
      paceFactor *
      sprintDrainMult *
      staminaStatFactor *
      jockeyEfficiency *
      harmonyEfficiency *
      draftBonus *
      reinSaveFactor *
      balanceDrainFactor *
      turnDrain;

    h.stamina = Math.max(0, h.stamina - energyDrain * dt);

    // 7. Advance Distance along Centerline (accounting for shorter inner lane radius on turns!)
    const curvatureRatio = this.track.getCurvatureProgressRatio(h.distance, h.lane);
    h.distance += h.speedMs * curvatureRatio * dt;
  }

  private resolveCollisions(dt: number) {
    const minDistLong = 2.65; // physical horse nose-to-tail buffer (meters)
    const minDistLane = 0.80; // physical shoulder-to-shoulder lane width buffer
    const maxLane = this.track.config.laneCount - 1;
    const hitThisStep = new Set<string>();

    // Multi-pass solid separation guarantees horses NEVER pass through one another
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < this.horses.length; i++) {
        const a = this.horses[i];
        if (a.finished) continue;
        for (let j = i + 1; j < this.horses.length; j++) {
          const b = this.horses[j];
          if (b.finished) continue;

          const dLong = a.distance - b.distance;
          const dLane = a.lane - b.lane;
          const absLong = Math.abs(dLong);
          const absLane = Math.abs(dLane);

          if (absLong < minDistLong && absLane < minDistLane) {
            const penLong = (minDistLong - absLong) / minDistLong;
            const penLane = (minDistLane - absLane) / minDistLane;

            if (penLane <= penLong * 1.15) {
              // Lateral separation (shoulder-to-shoulder / lane-change guard)
              const overlapLane = minDistLane - absLane;
              const pushDir = dLane >= 0 ? 1 : -1;
              const halfPush = overlapLane * 0.54;

              const prevA = a.lane;
              const prevB = b.lane;
              a.lane = Math.max(0, Math.min(maxLane, a.lane + pushDir * halfPush));
              b.lane = Math.max(0, Math.min(maxLane, b.lane - pushDir * halfPush));

              // If one horse is pinned against rail, transfer remainder to free horse
              const movedA = Math.abs(a.lane - prevA);
              const movedB = Math.abs(b.lane - prevB);
              const remainingSep = overlapLane - (movedA + movedB);
              if (remainingSep > 0.001) {
                if (movedA < halfPush * 0.5) {
                  b.lane = Math.max(0, Math.min(maxLane, b.lane - pushDir * remainingSep));
                } else if (movedB < halfPush * 0.5) {
                  a.lane = Math.max(0, Math.min(maxLane, a.lane + pushDir * remainingSep));
                }
              }

              // Damp converging lateral velocity so neither horse slices across
              if (a.lateralVelocity * pushDir < 0) a.lateralVelocity *= 0.22;
              if (b.lateralVelocity * pushDir > 0) b.lateralVelocity *= 0.22;
            } else {
              // Longitudinal separation (trailing horse blocked by horse directly ahead)
              const overlapLong = minDistLong - absLong;
              if (dLong >= 0) {
                b.distance = Math.min(b.distance, a.distance - minDistLong + overlapLong * 0.12);
                if (b.speedKmh > a.speedKmh) {
                  b.speedKmh = Math.max(32, a.speedKmh - 0.35);
                  b.speedMs = b.speedKmh / 3.6;
                }
              } else {
                a.distance = Math.min(a.distance, b.distance - minDistLong + overlapLong * 0.12);
                if (a.speedKmh > b.speedKmh) {
                  a.speedKmh = Math.max(32, b.speedKmh - 0.35);
                  a.speedMs = a.speedKmh / 3.6;
                }
              }
            }

            if (pass === 0) {
              // Track left/right screen edge contact indicator for player
              if (a.isPlayer || b.isPlayer) {
                const playerH = a.isPlayer ? a : b;
                const otherH = a.isPlayer ? b : a;
                const relLane = otherH.lane - playerH.lane;
                const hitSide: 'left' | 'right' | 'both' =
                  Math.abs(relLane) < 0.26 ? 'both' : relLane < 0 ? 'left' : 'right';

                if (
                  this.playerContactFlashTimer > 0.12 &&
                  this.playerContactSide &&
                  this.playerContactSide !== hitSide
                ) {
                  this.playerContactSide = 'both';
                } else {
                  this.playerContactSide = hitSide;
                }
                this.playerContactFlashTimer = 0.58;
              }

              const pairKey = i < j ? `${i}:${j}` : `${j}:${i}`;
              if (!hitThisStep.has(pairKey)) {
                hitThisStep.add(pairKey);
                const applyHit = (horse: HorseSimState) => {
                  if (horse.contactPenaltyTimer <= 0.1) {
                    horse.contactCount += 1;
                    const avoid = horse.jockey.specialty.contactAvoidance;
                    horse.contactPenaltyTimer = 0.58 / avoid;
                    horse.stamina = Math.max(0, horse.stamina - 0.85 / avoid);
                    horse.harmony = Math.max(15, horse.harmony - 2.2 / avoid);
                    if (horse.isPlayer) {
                      this.events.playerContactSeq += 1;
                    }
                  }
                };
                applyHit(a);
                applyHit(b);
              }
            }
          }
        }
      }
    }
    void dt;
  }

  public getPlayerContactEdge(): { side: 'left' | 'right' | 'both' | null; intensity: number } {
    if (this.playerContactFlashTimer <= 0 || !this.playerContactSide) {
      return { side: null, intensity: 0 };
    }
    return {
      side: this.playerContactSide,
      intensity: Math.min(1, this.playerContactFlashTimer / 0.52),
    };
  }

  private updateSpatialTransform(h: HorseSimState, dt: number) {
    const sample = this.track.sampleHorsePosition(h.distance, h.lane);
    h.worldX = sample.x;
    h.worldY = sample.y;
    h.worldZ = sample.z;
    h.headingRad = sample.headingRad;
    h.curvature = sample.curvature;

    // Advance stride phase proportional to speed & stride frequency bias (~2.1 to 2.75 strides/sec)
    const freq = (1.1 + (h.speedKmh / 65) * 1.6) * h.profile.morphology.strideFrequencyBias;
    const prevPhase = h.stridePhase;
    const nextPhase = (prevPhase + freq * dt) % 1;
    h.stridePhase = nextPhase;

    // Asymmetric 4-beat gallop footfalls (ta-ka-ta-TAK ... suspension gap)
    if (h.speedKmh > 12) {
      const footFalls = [0.02, 0.16, 0.34, 0.50];
      let beatIdx = -1;
      for (let i = 0; i < footFalls.length; i++) {
        const f = footFalls[i];
        const crossed =
          nextPhase >= prevPhase ? prevPhase < f && nextPhase >= f : prevPhase < f || nextPhase >= f;
        if (crossed) {
          beatIdx = i;
          break;
        }
      }
      if (beatIdx >= 0) {
        const player = this.getPlayerHorse();
        const dx = h.worldX - player.worldX;
        const dz = h.worldZ - player.worldZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 42) {
          const remaining = Math.max(0, this.config.distanceMeters - player.distance);
          const stretchPower = remaining <= 420 ? 1.0 + (1 - remaining / 420) * 0.45 : 0.72;
          const sprintBoost = h.sprint.activeBoostRemaining > 0 ? 1.22 : 1.0;
          const accent = beatIdx === 3 ? 1.18 : beatIdx === 0 ? 0.92 : 0.85;
          const prox = h.isPlayer ? 1.0 : Math.max(0.10, 1 - dist / 42) * 0.62;
          const gain = prox * stretchPower * sprintBoost * accent;

          const rightX = -Math.sin(player.headingRad);
          const rightZ = Math.cos(player.headingRad);
          const pan = h.isPlayer ? 0 : Math.max(-0.95, Math.min(0.95, (dx * rightX + dz * rightZ) / 14));
          const isWet =
            this.config.weather === 'light_rain' ||
            this.config.weather === 'heavy_rain' ||
            this.dynamicWeather.trackWetness > 0.25;
          this.events.hoofEvents.push({
            horseId: h.id,
            surface: this.config.surface,
            isWet,
            pan,
            gain,
            speedKmh: h.speedKmh,
            inFinalStretch: remaining <= 420,
            isSprinting: h.sprint.activeBoostRemaining > 0,
            beatIdx,
            worldX: h.worldX,
            worldY: h.worldY,
            worldZ: h.worldZ,
          });
        }
      }
    }
  }

  private updateAnimationState(h: HorseSimState, dt: number) {
    const remaining = this.config.distanceMeters - h.distance;
    let state: HorseAnimState = 'cruise';
    let targetLean = 0.58;

    if (this.raceTimeSec < 1.1) {
      state = 'gate_break';
      targetLean = 0.72;
    } else if (this.raceTimeSec < 3.2) {
      state = 'accelerate';
      targetLean = 0.68;
    } else if (h.sprint.activeBoostRemaining > 0) {
      state = remaining < 180 ? 'finish_drive' : 'sprint';
      targetLean = 0.96;
    } else if (h.stamina < 16) {
      state = 'fatigued';
      targetLean = 0.42;
    } else if (Math.abs(h.lateralVelocity) > 0.75) {
      state = 'lane_shift';
      targetLean = 0.62;
    } else if (h.curvature > 0) {
      state = 'corner';
      targetLean = 0.66;
    } else if (h.rhythm.bonusRemaining > 2.0 && h.rhythm.lastQuality === 'perfect') {
      state = 'rhythm';
      targetLean = 0.75;
    } else if (remaining < 160 && h.rank <= 3) {
      state = 'finish_drive';
      targetLean = 0.88;
    } else {
      state = 'cruise';
      targetLean = 0.55;
    }

    h.animState = state;
    h.jockeyLean += (targetLean - h.jockeyLean) * Math.min(1, dt * 6);
  }

  private checkFinishCrossing(h: HorseSimState, dt: number) {
    const noseDist = h.distance + NOSE_OFFSET_METERS;
    if (noseDist >= this.config.distanceMeters && !h.finished) {
      // Sub-frame interpolation independent of render FPS!
      const prevNoseDist = noseDist - h.speedMs * this.track.getCurvatureProgressRatio(h.distance, h.lane) * dt;
      const denom = Math.max(0.0001, noseDist - prevNoseDist);
      const frac = Math.max(0, Math.min(1, (this.config.distanceMeters - prevNoseDist) / denom));
      const exactTime = this.raceTimeSec - dt + frac * dt;

      h.finished = true;
      h.noseCrossTimeSec = exactTime;
      h.finishTimeSec = exactTime;
      h.jockeyCelebrate = h.rank === 1 ? 1 : h.rank <= 3 ? 0.5 : -0.6;
    }
  }

  private updateRankings() {
    const sorted = [...this.horses].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.noseCrossTimeSec ?? 9999) - (b.noseCrossTimeSec ?? 9999);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.distance - a.distance;
    });
    sorted.forEach((h, i) => {
      const nextRank = i + 1;
      const prevRank = this.lastRankByHorse.get(h.id);
      if (
        prevRank !== undefined &&
        nextRank !== prevRank &&
        this.phase === 'racing' &&
        this.raceTimeSec > 2.2
      ) {
        const lastEmit = this.lastRankEventByHorse.get(h.id) ?? -10;
        const important =
          h.isPlayer ||
          nextRank === 1 ||
          (nextRank <= 6 && nextRank < prevRank);
        if (important && this.raceTimeSec - lastEmit > 1.55) {
          this.lastRankEventByHorse.set(h.id, this.raceTimeSec);
          const counterpart =
            nextRank < prevRank
              ? sorted[i + 1]
              : sorted[Math.max(0, i - 1)];
          const gapMeters = counterpart
            ? Math.round(Math.abs(h.distance - counterpart.distance) * 10) / 10
            : 0;
          this.events.rankChanges.push({
            horseId: h.id,
            horseName: h.profile.name,
            jockeyName: h.jockey.name,
            isPlayer: h.isPlayer,
            lane: h.lane,
            fromRank: prevRank,
            toRank: nextRank,
            overtakenName: counterpart && counterpart.id !== h.id ? counterpart.profile.name : undefined,
            gapMeters,
            remainingMeters: Math.max(0, Math.round(this.config.distanceMeters - h.distance)),
          });
        }
      }
      this.lastRankByHorse.set(h.id, nextRank);
      h.rank = nextRank;
    });

    const leader = sorted[0];
    const second = sorted[1] ?? sorted[0];
    const leaderRemaining = this.config.distanceMeters - leader.distance;
    const gap12 = Math.max(0, leader.distance - second.distance);

    const player = this.getPlayerHorse();

    // Instantaneous shoulder-to-shoulder & gap-closing duel triggers in Top-4 or around player
    if (
      this.phase === 'racing' &&
      this.raceTimeSec > 3.2 &&
      leaderRemaining > 95 &&
      this.raceTimeSec - this.lastDuelShiftTime > 4.2
    ) {
      let duelPair: { a: HorseSimState; b: HorseSimState; gap: number; kind: 'shoulder_duel' | 'gap_closing' } | null = null;
      const topWatch = sorted.slice(0, Math.min(4, sorted.length));
      for (let idx = 0; idx < topWatch.length - 1; idx++) {
        const a = topWatch[idx];
        const b = topWatch[idx + 1];
        const dDist = Math.abs(a.distance - b.distance);
        const dLane = Math.abs(a.lane - b.lane);
        if (dDist < 0.72 && dLane < 2.3) {
          duelPair = { a, b, gap: dDist, kind: 'shoulder_duel' };
          break;
        }
        if (
          dDist < 1.75 &&
          b.speedKmh > a.speedKmh + 1.15 &&
          this.config.distanceMeters - a.distance < 800
        ) {
          duelPair = { a, b, gap: dDist, kind: 'gap_closing' };
          break;
        }
      }

      if (!duelPair && player.rank > 1 && player.rank <= 6) {
        const ahead = sorted[player.rank - 2];
        if (ahead) {
          const dDist = Math.abs(ahead.distance - player.distance);
          if (dDist < 1.35 && player.speedKmh > ahead.speedKmh + 0.9) {
            duelPair = { a: ahead, b: player, gap: dDist, kind: 'gap_closing' };
          }
        }
      }

      if (duelPair) {
        const pairKey = [duelPair.a.id, duelPair.b.id].sort().join(':');
        if (pairKey !== this.lastDuelPairKey || this.raceTimeSec - this.lastDuelShiftTime > 7.5) {
          this.lastDuelPairKey = pairKey;
          this.lastDuelShiftTime = this.raceTimeSec;
          this.duelShiftSeq += 1;
          this.events.duelShiftEvents.push({
            seq: this.duelShiftSeq,
            kind: duelPair.kind,
            leaderName: duelPair.a.profile.name,
            challengerName: duelPair.b.profile.name,
            gapMeters: Math.round(duelPair.gap * 100) / 100,
            remainingMeters: Math.max(0, Math.round(this.config.distanceMeters - duelPair.a.distance)),
            involvesPlayer: duelPair.a.isPlayer || duelPair.b.isPlayer,
          });
        }
      }
    }

    // High-Precision Dramatic Photo-Finish & Head-to-Head Tracking System
    if (this.phase === 'racing') {
      const third = sorted[2];
      const gapSec = Math.round((gap12 / Math.max(12, second.speedMs)) * 1000) / 1000;
      const headToHeadCount = sorted.filter(
        (h) => !h.finished && leader.distance - h.distance <= 2.65
      ).length;
      const involvesPlayer =
        leader.isPlayer ||
        second.isPlayer ||
        (Boolean(third?.isPlayer) && leader.distance - (third?.distance ?? 0) <= 2.65);

      const emitDramatic = (
        stage: 'stretch_tension' | 'photo_approach' | 'wire_climax' | 'nose_swap'
      ) => {
        this.dramaticPhotoSeq += 1;
        this.events.dramaticPhotoEvents.push({
          seq: this.dramaticPhotoSeq,
          stage,
          leaderName: leader.profile.name,
          challengerName: second.profile.name,
          thirdName: third && leader.distance - third.distance <= 2.65 ? third.profile.name : undefined,
          headToHeadCount,
          gapMeters: Math.round(gap12 * 100) / 100,
          gapSec,
          remainingMeters: Math.max(0, Math.round(leaderRemaining)),
          involvesPlayer,
        });
      };

      if (
        leaderRemaining <= 135 &&
        leaderRemaining > 12 &&
        this.lastDramaticLeaderId &&
        leader.id !== this.lastDramaticLeaderId &&
        gap12 <= 2.25 &&
        this.raceTimeSec - this.lastNoseSwapTime > 2.4
      ) {
        this.lastNoseSwapTime = this.raceTimeSec;
        emitDramatic('nose_swap');
      }
      this.lastDramaticLeaderId = leader.id;

      if (
        leaderRemaining <= 230 &&
        leaderRemaining > 120 &&
        (this.dramaticPhotoStageMask & 1) === 0 &&
        (gap12 <= 3.1 || (player.rank <= 3 && Math.abs(leader.distance - player.distance) <= 3.1))
      ) {
        this.dramaticPhotoStageMask |= 1;
        emitDramatic('stretch_tension');
      } else if (
        leaderRemaining <= 120 &&
        leaderRemaining > 38 &&
        (this.dramaticPhotoStageMask & 2) === 0 &&
        (gap12 <= 2.45 || (player.rank <= 3 && Math.abs(leader.distance - player.distance) <= 2.45))
      ) {
        this.dramaticPhotoStageMask |= 2;
        emitDramatic('photo_approach');
      } else if (
        leaderRemaining <= 38 &&
        leaderRemaining > 2.5 &&
        (this.dramaticPhotoStageMask & 4) === 0 &&
        gap12 <= 1.95
      ) {
        this.dramaticPhotoStageMask |= 4;
        emitDramatic('wire_climax');
      }
    }

    if (
      this.phase === 'racing' &&
      !this.photoFinishAlertSent &&
      leaderRemaining <= 132 &&
      leaderRemaining > 14 &&
      (gap12 <= 3.6 || (player.rank <= 3 && Math.abs(leader.distance - player.distance) <= 3.6))
    ) {
      this.photoFinishAlertSent = true;
      this.events.photoFinishProximity = {
        seq: this.events.photoFinishProximity.seq + 1,
        leaderName: leader.profile.name,
        secondName: second.profile.name,
        playerName: player.profile.name,
        playerRank: player.rank,
        playerInvolved: leader.isPlayer || second.isPlayer,
        gapMeters: Math.round(gap12 * 100) / 100,
        remainingMeters: Math.round(leaderRemaining),
      };
    }

    if (!this.startOrderCaptured && this.raceTimeSec > 1.5) {
      this.startOrderCaptured = true;
    }
    const remaining = this.config.distanceMeters - player.distance;
    if (remaining <= 400 && this.rankAtLast400 === null) {
      this.rankAtLast400 = player.rank;
      this.prevPlayerRank = player.rank;
    } else if (remaining <= 400 && player.rank < this.prevPlayerRank) {
      this.passedInLast400 += this.prevPlayerRank - player.rank;
      this.prevPlayerRank = player.rank;
    }
  }

  private finalizeRemainingRunners() {
    // Instantly finish any remaining AI runners cleanly using their remaining distance & current/sustainable pace
    // (Run headless simulation steps up to 15s max so exact nose-crossing order is 100% physically accurate!)
    const dummyInput: PlayerInputState = {
      steer: 0,
      rhythmJustPressed: false,
      sprintJustPressed: false,
      easePaceHeld: false,
      lookYaw: 0,
    };
    let guard = 0;
    while (this.horses.some((h) => !h.finished) && guard < 900) {
      guard++;
      this.raceTimeSec += FIXED_DT;
      for (const h of this.horses) {
        if (h.finished) continue;
        this.processOpponentAI(h, FIXED_DT);
        this.updateRhythmAndSprint(h, FIXED_DT);
      }
      this.evaluatePackRelations();
      for (const h of this.horses) {
        if (h.finished) continue;
        this.stepHorsePhysics(h, FIXED_DT);
        this.updateSpatialTransform(h, FIXED_DT);
        this.checkFinishCrossing(h, FIXED_DT);
      }
      void dummyInput;
    }
    // Fallback if any horse still hasn't crossed after 15s
    for (const h of this.horses) {
      if (!h.finished) {
        const rem = Math.max(0.1, this.config.distanceMeters - (h.distance + NOSE_OFFSET_METERS));
        h.finished = true;
        h.noseCrossTimeSec = this.raceTimeSec + rem / Math.max(10, h.speedMs);
        h.finishTimeSec = h.noseCrossTimeSec;
      }
    }
    this.updateRankings();
  }

  private updateDynamicWeather(dt: number) {
    const leaderDist = this.horses.reduce((m, h) => Math.max(m, h.distance), 0);
    const raceFrac = Math.max(0, Math.min(1, leaderDist / Math.max(100, this.config.distanceMeters)));

    const base = this.createInitialWeatherState(this.config.weather);
    let targetDrizzle = base.drizzleIntensity;
    let targetGlare = base.sunGlareIntensity;
    let targetMist = base.mistDensity;
    let currentEvent: DynamicWeatherEventType | null = null;
    let currentLabel: string | null = null;

    for (const seg of this.weatherSchedule) {
      if (raceFrac >= seg.startFrac && raceFrac <= seg.endFrac) {
        const span = Math.max(0.05, seg.endFrac - seg.startFrac);
        const u = (raceFrac - seg.startFrac) / span;
        const envelope = Math.sin(u * Math.PI); // smooth rise and fade
        const val = seg.peak * (0.35 + 0.65 * envelope);

        if (seg.type === 'drizzle') targetDrizzle = Math.max(targetDrizzle, val);
        if (seg.type === 'sun_glare') targetGlare = Math.max(targetGlare, val);
        if (seg.type === 'mist') targetMist = Math.max(targetMist, val);

        currentEvent = seg.type;
        currentLabel = seg.label;

        if (!seg.announced && u > 0.14) {
          seg.announced = true;
          this.events.weatherEvent = {
            type: seg.type,
            label: seg.label,
            seq: this.events.weatherEvent.seq + 1,
          };
        }
      }
    }

    const lerpRate = Math.min(1, dt * 1.2);
    this.dynamicWeather.drizzleIntensity += (targetDrizzle - this.dynamicWeather.drizzleIntensity) * lerpRate;
    this.dynamicWeather.sunGlareIntensity += (targetGlare - this.dynamicWeather.sunGlareIntensity) * lerpRate;
    this.dynamicWeather.mistDensity += (targetMist - this.dynamicWeather.mistDensity) * lerpRate;

    // Drizzle accumulates dampness on track surface; glare gently dries light dampness above condition floor
    const condFloor = this.getTrackConditionWetnessFloor();
    if (this.dynamicWeather.drizzleIntensity > 0.15) {
      this.dynamicWeather.trackWetness = Math.min(
        1,
        Math.max(condFloor, this.dynamicWeather.trackWetness + this.dynamicWeather.drizzleIntensity * dt * 0.045)
      );
    } else if (this.dynamicWeather.sunGlareIntensity > 0.35 && base.trackWetness < 0.2) {
      this.dynamicWeather.trackWetness = Math.max(condFloor, this.dynamicWeather.trackWetness - dt * 0.015);
    }

    this.dynamicWeather.activeEvent = currentEvent ?? base.activeEvent;
    this.dynamicWeather.eventLabel = currentLabel ?? base.eventLabel;
  }

  private recordTelemetryAndReplay(includeTelemetry = true) {
    const leaderDist = this.horses.reduce((m, h) => Math.max(m, h.distance), 0);
    // 12-second ring buffer at 60Hz (captures full last 100m + crossing + post-wire celebration)
    const frame: ReplayFrame = {
      raceTimeSec: this.raceTimeSec,
      leaderRemainingMeters: Math.max(0, this.config.distanceMeters - leaderDist),
      horses: this.horses.map((h) => ({
        id: h.id,
        worldX: h.worldX,
        worldY: h.worldY,
        worldZ: h.worldZ,
        headingRad: h.headingRad,
        speedKmh: h.speedKmh,
        stridePhase: h.stridePhase,
        animState: h.animState,
        jockeyLean: h.jockeyLean,
        isSprinting: h.sprint.activeBoostRemaining > 0,
        isPushing: Boolean(h.isPushing),
        whipSide: h.whipSide ?? 'right',
        isCheckingRein: h.isCheckingRein,
        stamina: h.stamina,
        accelerationMs2: h.accelerationMs2,
        rank: h.rank,
        curvature: h.curvature,
      })),
    };
    this.replayFrames.push(frame);
    const maxFrames = Math.ceil(REPLAY_BUFFER_SEC * 60);
    if (this.replayFrames.length > maxFrames) {
      this.replayFrames.shift();
    }

    // Telemetry sample every 0.5s
    if (includeTelemetry && this.raceTimeSec - this.lastTelemetrySampleTime >= 0.5) {
      this.lastTelemetrySampleTime = this.raceTimeSec;
      const p = this.getPlayerHorse();
      this.telemetry.push({
        timeSec: Math.round(this.raceTimeSec * 10) / 10,
        speedKmh: Math.round(p.speedKmh * 10) / 10,
        stamina: Math.round(p.stamina * 10) / 10,
        rank: p.rank,
        harmony: Math.round(p.harmony),
        sprintUsed: p.sprint.activeBoostRemaining > 0.8,
        rhythmHit: this.raceTimeSec - p.rhythm.lastTriggerTime < 0.6 ? p.rhythm.lastQuality : 'none',
      });
    }
  }

  public getPlayerHorse(): HorseSimState {
    return this.horses.find((h) => h.isPlayer) ?? this.horses[0];
  }

  public getPlayerSlingshotRemaining(): number {
    const p = this.getPlayerHorse();
    return this.slingshotTimers.get(p.id) ?? 0;
  }

  public getPlayerDrivingStatus(): {
    whipSide: 'left' | 'right';
    sameSideWhipWarn: boolean;
    tiredDriftDir: number;
  } {
    const p = this.getPlayerHorse();
    return {
      whipSide: p.whipSide ?? 'right',
      sameSideWhipWarn: this.playerSameSideWarnTimer > 0,
      tiredDriftDir: p.stamina < 24 ? (p.tiredDriftDir ?? 0) : 0,
    };
  }

  public getLeader(): HorseSimState {
    return this.horses.reduce((best, cur) => (cur.rank < best.rank ? cur : best), this.horses[0]);
  }

  public getRunnerUp(): HorseSimState {
    const sorted = [...this.horses].sort((a, b) => a.rank - b.rank);
    return sorted[1] ?? sorted[0];
  }

  public getLast10SecReplayData(equippedGear?: EquippedHorseGear): SavedRaceReplay | null {
    if (this.replayFrames.length < 4) return null;
    const latestTime = this.replayFrames[this.replayFrames.length - 1].raceTimeSec;
    const cutoffTime = Math.max(0, latestTime - 10.2);
    const windowFrames = this.replayFrames.filter((f) => f.raceTimeSec >= cutoffTime);
    const srcFrames = windowFrames.length >= 4 ? windowFrames : this.replayFrames;

    // Compact 30Hz downsample while preserving the exact final frame
    const frames: ReplayFrame[] = [];
    for (let i = 0; i < srcFrames.length; i += 2) {
      frames.push(srcFrames[i]);
    }
    const last = srcFrames[srcFrames.length - 1];
    if (frames[frames.length - 1] !== last) {
      frames.push(last);
    }

    const firstTime = frames[0]?.raceTimeSec ?? 0;
    const endTime = frames[frames.length - 1]?.raceTimeSec ?? firstTime;

    return {
      id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      raceName: this.config.raceName,
      hippodromeId: this.config.hippodrome.id,
      hippodromeName: this.config.hippodrome.name,
      distanceMeters: this.config.distanceMeters,
      surface: this.config.surface,
      weather: this.config.weather,
      playerHorseId: this.getPlayerHorse().id,
      durationSec: Math.round(Math.max(0.5, endTime - firstTime) * 10) / 10,
      horsesMeta: this.horses.map((h) => ({
        id: h.id,
        jockeyId: h.jockey.id,
        gateNumber: h.gateNumber,
        saddleNumber: h.saddleNumber,
        isPlayer: h.isPlayer,
        equippedGear: h.isPlayer ? equippedGear : undefined,
      })),
      frames,
    };
  }

  public buildResultSummary(snapshotDataUrl?: string): {
    summary: RaceResultSummary;
    photoEntry: PhotoFinishEntry;
  } {
    const sorted = [...this.horses].sort((a, b) => a.rank - b.rank);
    const winner = sorted[0];
    const runnerUp = sorted[1] ?? sorted[0];
    const player = this.getPlayerHorse();
    const winnerTime = winner.noseCrossTimeSec ?? this.raceTimeSec;
    const runnerUpTime = runnerUp.noseCrossTimeSec ?? winnerTime;
    const playerTime = player.noseCrossTimeSec ?? this.raceTimeSec;

    const marginSec = Math.max(0.001, runnerUpTime - winnerTime);
    const isPhotoFinish = marginSec < 0.18;

    const standings = sorted.map((h) => {
      const t = h.noseCrossTimeSec ?? this.raceTimeSec;
      return {
        id: h.id,
        gateNumber: h.gateNumber + 1,
        saddleNumber: h.saddleNumber,
        horseName: h.profile.name,
        jockeyName: h.jockey.name,
        rank: h.rank,
        finishTimeSec: Math.round(t * 1000) / 1000,
        gapSec: Math.round(Math.max(0, t - winnerTime) * 1000) / 1000,
        isPlayer: h.isPlayer,
        silkColor: h.jockey.silkPrimary,
      };
    });

    const avgSpeedKmh = (this.config.distanceMeters / Math.max(1, playerTime)) * 3.6;
    const perfectRhythmRate =
      player.rhythm.totalAttempts > 0
        ? Math.round((player.rhythm.perfectCount / player.rhythm.totalAttempts) * 100)
        : 0;
    const avgHarmony = Math.round(player.harmonySum / Math.max(1, player.harmonySamples));

    // XP Breakdown (Section 19)
    const basePlacementTable = [100, 42, 18, 10, 6, 4, 3, 2, 2, 1];
    const diffScale = 0.85 + this.config.aiDifficulty * 0.35;
    const baseXp = Math.round((basePlacementTable[player.rank - 1] ?? 1) * diffScale);
    const xpBreakdown: XpBreakdownItem[] = [{ label: `${player.rank}. Sıra Derece Puanı`, amount: baseXp }];

    if (player.rank === 1 && !this.config.alreadyWonTrophy && this.config.mode === 'career') {
      xpBreakdown.push({ label: 'İlk Kez Kupa Kazanma', amount: 25 });
    }
    if (player.contactCount <= 2) {
      const cleanXp = Math.max(4, 12 - player.contactCount * 4);
      xpBreakdown.push({ label: 'Temiz Yarış Bonusu', amount: cleanXp });
    }
    if (perfectRhythmRate >= 35) {
      const rhythmXp = Math.min(15, Math.round(perfectRhythmRate / 6));
      xpBreakdown.push({ label: 'Ritim İsabeti', amount: rhythmXp });
    }
    if (player.sprint.totalUsed >= 2 && player.sprint.totalUsed <= 7 && player.stamina > 8) {
      xpBreakdown.push({ label: 'Doğru Sprint Stratejisi', amount: 10 });
    }
    if (avgHarmony >= 68) {
      xpBreakdown.push({ label: 'Yüksek At-Jokey Uyumu', amount: Math.min(10, Math.round((avgHarmony - 55) / 3)) });
    }

    const isNewRecord =
      player.rank === 1 &&
      (this.config.existingRecordSec == null || playerTime < this.config.existingRecordSec);
    if (isNewRecord) {
      xpBreakdown.push({ label: 'Kişisel Pist Rekoru', amount: 15 });
    }
    if (
      (this.config.weather === 'heavy_rain' || this.config.weather === 'foggy') &&
      player.rank <= 2
    ) {
      xpBreakdown.push({ label: 'Zorlu Koşul Başarısı', amount: 12 });
    }

    const rewardMult = Math.max(1, this.config.rewardMultiplier ?? 1);
    const subtotalXp = xpBreakdown.reduce((acc, item) => acc + item.amount, 0);
    if (rewardMult > 1.01) {
      const bonusXp = Math.max(1, Math.round(subtotalXp * (rewardMult - 1)));
      xpBreakdown.push({
        label:
          this.config.stakesTier === 'legendary'
            ? 'Efsanevi İddia & Koşul Bonusu'
            : this.config.stakesTier === 'elite'
              ? 'Elit Rekabet & Koşul Bonusu'
              : 'Özel Yarış Koşulu Bonusu',
        amount: bonusXp,
      });
    }

    const reg = this.config.regionalRace;
    if (reg && player.rank <= 3) {
      const regXp =
        player.rank === 1
          ? Math.round(reg.rewardXp * 0.4)
          : player.rank === 2
            ? Math.round(reg.rewardXp * 0.25)
            : Math.round(reg.rewardXp * 0.15);
      xpBreakdown.push({ label: `Bölge Ligi (Seviye ${reg.tier})`, amount: regXp });
    }

    const totalXp = xpBreakdown.reduce((acc, item) => acc + item.amount, 0);
    const stageBonus = this.config.stage
      ? Math.floor((this.config.stage.level - 1) / 3)
      : reg
        ? Math.floor((reg.tier - 1) / 3)
        : 0;
    const skillPointsEarned =
      (player.rank === 1 ? 3 + stageBonus : player.rank === 2 ? 1 + (stageBonus > 0 ? 1 : 0) : totalXp >= 60 ? 1 : 0);

    // Personalized Coach Feedback
    const coachParts: string[] = [];
    if (player.stamina < 8) {
      coachParts.push(
        `Son metrelerde dayanıklılığın %${Math.round(player.stamina)} seviyesine düştü; sprint haklarını daha geç veya draft arkasında kullanmak son düzlük hızını korur.`
      );
    } else if (player.stamina > 35 && player.rank > 1) {
      coachParts.push(
        `Yarışı %${Math.round(player.stamina)} stamina fazlasıyla tamamladın; son 400 metrede elindeki sprint haklarını daha agresif değerlendirebilirsin.`
      );
    } else {
      coachParts.push(
        `Yarışı %${Math.round(player.stamina)} stamina ile dengeli bir enerji dağılımıyla bitirdin.`
      );
    }
    if (perfectRhythmRate >= 60) {
      coachParts.push(`%${perfectRhythmRate} mükemmel ritim oranı safkanın hız korumasını belirgin şekilde yükseltti.`);
    } else {
      coachParts.push(`Ritim çubuğunda %85+ bölgesini beklemek (%${perfectRhythmRate} isabet) ekstra 6 saniyelik ücretsiz tempo sağlar.`);
    }
    if (player.contactCount > 3) {
      coachParts.push(`Kalabalık içinde ${player.contactCount} kez temas yaşandı; boş kulvar arayışı sprint verimini artıracaktır.`);
    }

    const trophyWon =
      this.config.mode === 'career' && player.rank === 1 && this.config.stage
        ? this.config.stage.trophyName
        : reg && player.rank === 1 && reg.tier >= 5
          ? reg.trophyTitle ?? `${this.config.hippodrome.city} Seviye ${reg.tier} Kupası`
          : null;
    const basePurse = this.config.stage?.purseTokens ?? reg?.rewardTokens;
    const rawTokens =
      typeof basePurse === 'number' && basePurse > 0
        ? (player.rank === 1
            ? basePurse + (trophyWon ? 55 : 0)
            : player.rank === 2
              ? Math.round(basePurse * 0.62)
              : player.rank === 3
                ? Math.round(basePurse * 0.40)
                : Math.round(basePurse * 0.20))
        : (player.rank === 1 ? 65 : player.rank === 2 ? 40 : player.rank === 3 ? 25 : 12) +
          stageBonus * 12 +
          (trophyWon ? 55 : 0);
    const tokensEarned = Math.round(rawTokens * rewardMult);
    const regionalUnlockMet = reg
      ? reg.tier <= 5
        ? player.rank <= 3
        : reg.tier <= 8
          ? player.rank <= 2
          : player.rank === 1
      : false;
    const unlockedNextStage =
      (this.config.mode === 'career' && player.rank <= 2) ||
      (Boolean(reg) && reg!.tier < 10 && regionalUnlockMet);

    const unlockedAchievements: string[] = [];
    if (player.rank === 1) unlockedAchievements.push('first_trophy');
    if (perfectRhythmRate >= 70) unlockedAchievements.push('perfect_rhythm');
    if (player.rank === 1 && this.passedInLast400 >= 3) unlockedAchievements.push('final_stretch_master');
    if (player.rank === 1 && player.contactCount === 0) unlockedAchievements.push('corner_expert');
    if (player.rank === 1 && this.config.weather === 'night') unlockedAchievements.push('night_winner');
    if (player.rank === 1 && this.config.stage?.level === CAREER_STAGES.length) unlockedAchievements.push('legends_champion');

    const victoryStyle =
      player.rank === 1 && isNewRecord
        ? 'record_breaker'
        : (player.rank === 1 || player.rank === 2) && isPhotoFinish
          ? 'photo_cliffhanger'
          : player.rank === 1 && marginSec >= 0.42
            ? 'dominant_runaway'
            : player.rank <= 3
              ? 'podium_battle'
              : 'brave_effort';

    const tjkSummaryMeta =
      this.config.mode === 'tjk_live' && this.config.tjkMeta
        ? (() => {
            const tm = this.config.tjkMeta;
            const reward = calculateTjkReward({
              rank: player.rank,
              runner: tm.playerRunner,
              race: tm.race,
              avgHarmony,
              perfectRhythmRate,
              isRandomPick: tm.isRandomPick,
              prevState: tm.prevTjkState ?? DEFAULT_TJK_SAVE,
            });
            return {
              dateStr: tm.dateStr,
              hippoKey: tm.hippoKey,
              hippoName: tm.hippoName,
              raceNo: tm.race.no,
              breed: tm.race.breed,
              groupLabel: tm.race.groupLabel,
              isRandomPick: tm.isRandomPick,
              mountNo: reward.mountNo,
              mountWinProbPct: reward.mountWinProbPct,
              officialResults: reward.officialResults,
              xpEarned: reward.xpEarned,
              ptsEarned: reward.ptsEarned,
              surpriseBonus: reward.surpriseBonus,
              randomBonus: reward.randomBonus,
              streakCount: reward.streakCount,
              licenseBeforeTitle: reward.licenseBefore.title,
              licenseAfterTitle: reward.licenseAfter.title,
              promoted: reward.promoted,
            };
          })()
        : undefined;

    const totalWhipCount = Math.max(0, this.playerWhipLeftCount + this.playerWhipRightCount);
    const whipEfficiency =
      totalWhipCount > 0
        ? Math.max(25, Math.min(100, Math.round(((totalWhipCount - this.playerSameSidePenaltyCount * 0.6) / totalWhipCount) * 100)))
        : 100;
    const idealTempoRate = Math.min(100, Math.round((this.playerIdealTempoSec / Math.max(1, playerTime)) * 100));
    const ratingBefore = Math.max(0, Math.min(1000, Math.round(this.config.jockeyRatingBefore ?? 500)));
    const rankScore =
      player.rank === 1 ? 26 : player.rank === 2 ? 15 : player.rank === 3 ? 8 : player.rank <= 5 ? 2 : -10 - (player.rank - 6) * 3;
    const skillScore =
      (idealTempoRate >= 65 ? 5 : idealTempoRate < 35 ? -4 : 0) +
      (perfectRhythmRate >= 55 ? 4 : 0) +
      (player.contactCount === 0 ? 4 : -Math.min(12, player.contactCount * 2)) -
      Math.min(8, this.playerSameSidePenaltyCount * 3);
    const ratingDelta = Math.max(-28, Math.min(36, Math.round(rankScore + skillScore)));
    const ratingAfter = Math.max(0, Math.min(1000, ratingBefore + ratingDelta));
    const leagueTitle =
      ratingAfter >= 850
        ? 'Elit'
        : ratingAfter >= 700
          ? 'Usta'
          : ratingAfter >= 500
            ? 'İstikrarlı'
            : ratingAfter >= 350
              ? 'Gelişen'
              : 'Acemi';

    const summary: RaceResultSummary = {
      raceName: this.config.raceName,
      hippodromeName: this.config.hippodrome.name,
      distanceMeters: this.config.distanceMeters,
      surface: this.config.surface,
      weather: this.config.weather,
      playerRank: player.rank,
      totalTimeSec: Math.round(playerTime * 1000) / 1000,
      gapToWinnerSec: Math.round(Math.max(0, playerTime - winnerTime) * 1000) / 1000,
      photoFinishMarginSec: Math.round(marginSec * 1000) / 1000,
      isPhotoFinish,
      victoryStyle,
      standings,
      maxSpeedKmh: Math.round(player.maxSpeedReachedKmh * 10) / 10,
      avgSpeedKmh: Math.round(avgSpeedKmh * 10) / 10,
      remainingStamina: Math.round(player.stamina),
      sprintsUsed: player.sprint.totalUsed,
      perfectRhythmRate,
      avgHarmony,
      contactCount: player.contactCount,
      xpBreakdown,
      totalXp: tjkSummaryMeta?.xpEarned ?? totalXp,
      skillPointsEarned,
      tokensEarned: tjkSummaryMeta?.ptsEarned ?? tokensEarned,
      trophyWon,
      isNewRecord,
      unlockedNextStage,
      coachFeedback: coachParts.join(' '),
      telemetry: this.telemetry,
      unlockedAchievements,
      passedInLast400: this.passedInLast400,
      drivingReport: {
        idealTempoRate,
        remainingStamina: Math.round(player.stamina),
        whipEfficiency,
        whipLeftCount: this.playerWhipLeftCount,
        whipRightCount: this.playerWhipRightCount,
        sameSidePenaltyCount: this.playerSameSidePenaltyCount,
        laneChanges: this.playerLaneChanges,
        boxedSec: Math.round(this.playerBoxedSec * 10) / 10,
        ratingBefore,
        ratingDelta,
        ratingAfter,
        leagueTitle,
      },
      tjkMeta: tjkSummaryMeta,
    };

    const photoEntry: PhotoFinishEntry = {
      id: `pf_${Date.now()}`,
      timestamp: Date.now(),
      raceName: this.config.raceName,
      hippodromeName: this.config.hippodrome.name,
      distanceMeters: this.config.distanceMeters,
      winnerName: winner.profile.name,
      winnerNumber: winner.saddleNumber ?? winner.gateNumber + 1,
      winnerSilkColor: winner.jockey.silkPrimary,
      runnerUpName: runnerUp.profile.name,
      runnerUpNumber: runnerUp.saddleNumber ?? runnerUp.gateNumber + 1,
      runnerUpSilkColor: runnerUp.jockey.silkPrimary,
      marginSec: Math.round(marginSec * 1000) / 1000,
      playerRank: player.rank,
      snapshotDataUrl,
    };

    return { summary, photoEntry };
  }
}
