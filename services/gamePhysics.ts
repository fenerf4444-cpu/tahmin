import {
  getTrackFrame,
  TRACK_FINISH_S,
  TRACK_TOTAL_MESH_LEN,
  TRACK_TURN_RADIUS,
} from './racePhysics';
import { createSeededRng, getVarianceMultiplier } from './gamePowerEngine';
import { CommentaryUrgency, generateGameCommentaryEvent } from './gameCommentary';
import {
  GamePlayMode,
  GameRaceSnapshot,
  GameReplayFrame,
  GameRunnerEntry,
  GameRunningStyle,
  GameVarianceMode,
} from './gameTypes';

export interface PlayerJockeyInput {
  paceBias: number;          // -1 (tut/dizginle) .. 0 (normal) .. +1 (sür/tempolu)
  steerDir: number;          // -1 .. +1 smooth swipe/key steering
  sprintRequested: boolean;
  gateLaunchPulse: boolean;
  reiningActive?: boolean;   // Toggle or hold rein active
  reinHolding?: boolean;     // Hold-to-pull rein state (DİZGİN)
  easeHolding?: boolean;     // Hold-to-urge state (GEVŞET)
  reinReleasedPulse?: boolean; // One-shot trigger on pointer release to unleash timed sprint boost
  tempoRequested?: boolean;  // Explicit tempo tap action
  leftWhipRequested?: boolean;  // SOL KAMÇI
  rightWhipRequested?: boolean; // SAĞ KAMÇI
  p2Input?: Omit<PlayerJockeyInput, 'p2Input'>;
}

export type TempoHitQuality = '' | 'MÜKEMMEL' | 'İYİ' | 'ERKEN';
export type WhipHitQuality = '' | 'MÜKEMMEL' | 'İYİ' | 'ZAYIF' | 'ÜRKME';
export type StartGateFeedback = '' | 'MÜKEMMEL ÇIKIŞ' | 'İYİ' | 'ERKEN' | 'GEÇ';
export type ReinControlState = 'idle' | 'reining' | 'easing' | 'sprinting' | 'cooldown';

export interface GameHorsePhysicsState {
  entry: GameRunnerEntry;
  index: number;
  startGate: number;
  isPlayer: boolean;
  isPlayer2?: boolean;
  runningStyle: GameRunningStyle;
  s: number;
  lateral: number;
  targetLateral: number;
  speed: number;
  baseAbility: number;
  effectiveRaceScore: number; // Base PowerScore adjusted by +/-20% race-day roll
  raceScoreDeltaPct: number;  // Seeded +/-20% variance for this run
  dailyFormFactor: number;    // seeded race-day form multiplier
  stamina: number;            // 0..maxStamina
  maxStamina: number;
  fatigue: number;            // 0..1 (drives sweating + deceleration)
  sprintChargesLeft: number;
  sprintMaxCharges: number;
  sprintRechargeProgress: number; // 0..1 gradual refill toward +1 charge
  sprintTimerSec: number;
  sprintCooldownSec: number;
  reinState: ReinControlState;
  reinCooldownSec: number;
  tempoGauge: number;         // 0..100 stamina/tempo charge meter
  tempoSurgeSec: number;      // active timed rhythm boost timer
  tempoCombo: number;         // consecutive well-timed tempo/release hits
  lastTempoFeedback: TempoHitQuality;
  lastTempoFeedbackSec: number;
  desiredPaceKmh: number;     // Dual-needle desired tempo km/h
  playerPaceOffsetKmh: number; // Accumulated player GEVŞET/DİZGİN offset
  paceZone: 'green' | 'yellow' | 'red';
  flowSec: number;
  inFlow: boolean;
  isCutOff: boolean;          // KESİLDİ badge when reserve == 0
  isBoxedIn: boolean;         // KAPALI KORİDOR badge
  swerveDir: -1 | 0 | 1;      // SAVRULUYOR arrow (-1 right drift, +1 left drift)
  lastWhipSide: 'left' | 'right' | null;
  consecutiveSameSideWhips: number;
  whipQuality: WhipHitQuality;
  whipFeedbackSec: number;
  startGateFeedback: StartGateFeedback;
  startGateFeedbackSec: number;
  lastStrideBucket: number;
  isDrafting: boolean;
  contactAlertSec: number;
  gateDelayRemaining: number;
  gallopPhase: number;
  leanAngle: number;
  surgePhase: number;
  surgeFreq: number;
  finished: boolean;
  finishTimeMs: number | null;
  rank: number;
  marginLabel: string;
}

export interface GamePhysicsStepOutput {
  leaderProgress: number; // 0..1
  allFinished: boolean;
  commentary: string | null;
  commentaryUrgency: CommentaryUrgency;
  playerContactEvent: boolean;
  playerSprintTriggered: boolean;
  playerReleaseSprintTriggered: boolean;
  playerTempoTriggered: TempoHitQuality;
  playerWhipSideTriggered?: 'left' | 'right' | null;
  playerWhipSpook?: boolean;
  playerFlowActivated?: boolean;
  playerEnteredGreenZone?: boolean;
  player2WhipSideTriggered?: 'left' | 'right' | null;
  playerSharpTurnEvent: boolean;
  playerStrideTransitionEvent: boolean;
  playerDrafting: boolean;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

function gaussianFromRng(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function formatGameMargin(lengths: number): string {
  if (lengths < 0.09) return 'Burun';
  if (lengths < 0.24) return 'Baş';
  if (lengths < 0.46) return 'Boyun';
  if (lengths < 0.72) return '1/2 Boy';
  if (lengths < 0.94) return '3/4 Boy';
  return `${lengths.toFixed(1)} Boy`;
}

export function applyStartGateTiming(
  states: GameHorsePhysicsState[],
  offsetMs: number,
  targetPlayer2 = false
): StartGateFeedback {
  const h = states.find((s) => (targetPlayer2 ? s.isPlayer2 : s.isPlayer));
  if (!h) return '';
  const absMs = Math.abs(offsetMs);
  if (absMs <= 80) {
    h.gateDelayRemaining = 0;
    h.tempoSurgeSec = Math.max(h.tempoSurgeSec, 1.2);
    h.startGateFeedback = 'MÜKEMMEL ÇIKIŞ';
    h.startGateFeedbackSec = 1.8;
    return 'MÜKEMMEL ÇIKIŞ';
  }
  if (absMs <= 180) {
    h.gateDelayRemaining = 0.04;
    h.startGateFeedback = 'İYİ';
    h.startGateFeedbackSec = 1.4;
    return 'İYİ';
  }
  if (offsetMs < -180) {
    h.gateDelayRemaining = 0.3;
    h.stamina = clamp(h.stamina - 6, 0, h.maxStamina);
    h.startGateFeedback = 'ERKEN';
    h.startGateFeedbackSec = 1.6;
    return 'ERKEN';
  }
  h.gateDelayRemaining = 0.22;
  h.startGateFeedback = 'GEÇ';
  h.startGateFeedbackSec = 1.4;
  return 'GEÇ';
}

export function initializeGameRaceStates(
  snapshot: GameRaceSnapshot,
  trackWidth: number,
  seed: number,
  varianceMode: GameVarianceMode,
  playMode: GamePlayMode,
  playerHorseId: string | null,
  p2HorseId: string | null = null
): GameHorsePhysicsState[] {
  const rng = createSeededRng(seed);
  const runners = snapshot.runners;
  const count = Math.max(1, runners.length);
  const usableWidth = Math.max(8, trackWidth - 2.4);
  const laneSpacing = usableWidth / count;
  const varMult = getVarianceMultiplier(varianceMode);

  // Track wetness factor (heavy/wet conditions reward surface-adapted horses)
  const condUpper = (snapshot.trackCondition || '').toLocaleUpperCase('tr-TR');
  const isHeavy = condUpper.includes('AĞIR') || condUpper.includes('ISLAK') || condUpper.includes('YAĞIŞ');
  const isHumanMode = playMode === 'jockey' || playMode === 'career' || playMode === 'free' || playMode === 'vs';

  return runners.map((entry, idx) => {
    const startLateral = 1.4 + laneSpacing * (idx + 0.5);
    const style = entry.power.traits.runningStyle;
    const isPlayer = isHumanMode && playerHorseId === entry.horse.id;
    const isPlayer2 = playMode === 'vs' && p2HorseId === entry.horse.id;

    // Seeded race-day +/-20% score variance algorithm:
    const rawSigned = varianceMode === 'surprizli'
      ? rng() * 2 - 1
      : (rng() * 0.55 + rng() * 0.45) * 2 - 1;
    const modeCapPct = varianceMode === 'gercekci' ? 14 : 20;
    const raceScoreDeltaPct = Number(clamp(rawSigned * modeCapPct, -20, 20).toFixed(1));
    const effectiveRaceScore = Math.round(
      clamp(entry.power.totalScore * (1 + raceScoreDeltaPct / 100), 18, 99)
    );
    const scoreNorm = clamp((effectiveRaceScore - 50) / 50, -0.75, 1.0);
    const dailyFormFactor = clamp(1 + (effectiveRaceScore - entry.power.totalScore) * 0.0045, 0.85, 1.15);

    const wetSurfaceDiff = entry.power.components.surface - 50;
    const wetBonus = isHeavy ? wetSurfaceDiff * 0.0065 : wetSurfaceDiff * 0.0018;
    const weightDelta = entry.power.weightDeltaKg || 0;
    const weightCarryPenalty = Math.max(-0.08, weightDelta * (isHeavy ? 0.022 : 0.01));

    const baseAbility = clamp(19.35 + scoreNorm * 1.62 + wetBonus - weightCarryPenalty, 17.55, 22.15);
    const scoreStamina = Math.round(
      clamp(entry.power.traits.stamina + scoreNorm * 10 - (isHeavy ? Math.max(0, weightDelta) * 0.6 : 0), 48, 99)
    );

    const styleTargetLat =
      style === 'Önde'
        ? 1.55 + (idx % 3) * 0.52
        : style === 'Takipçi'
          ? 2.4 + (idx % 4) * 0.78
          : 4.1 + (idx % 4) * 0.85;

    const gateJitter = (rng() - 0.5) * 0.08 * varMult;
    const gateDelay = isPlayer || isPlayer2 ? 0.06 : clamp(entry.power.traits.gateReflex + gateJitter, 0.02, 0.34);

    return {
      entry,
      index: idx,
      startGate: entry.horse.startGate || idx + 1,
      isPlayer,
      isPlayer2,
      runningStyle: style,
      s: -0.35,
      lateral: startLateral,
      targetLateral: clamp(styleTargetLat, 1.3, trackWidth - 1.6),
      speed: 0,
      baseAbility,
      effectiveRaceScore,
      raceScoreDeltaPct,
      dailyFormFactor,
      stamina: scoreStamina,
      maxStamina: scoreStamina,
      fatigue: 0,
      sprintChargesLeft: 5,
      sprintMaxCharges: 5,
      sprintRechargeProgress: 0,
      sprintTimerSec: 0,
      sprintCooldownSec: 0,
      reinState: 'idle',
      reinCooldownSec: 0,
      tempoGauge: 34,
      tempoSurgeSec: 0,
      tempoCombo: 0,
      lastTempoFeedback: '',
      lastTempoFeedbackSec: 0,
      desiredPaceKmh: 52,
      playerPaceOffsetKmh: 0,
      paceZone: 'green',
      flowSec: 0,
      inFlow: false,
      isCutOff: false,
      isBoxedIn: false,
      swerveDir: 0,
      lastWhipSide: null,
      consecutiveSameSideWhips: 0,
      whipQuality: '',
      whipFeedbackSec: 0,
      startGateFeedback: '',
      startGateFeedbackSec: 0,
      lastStrideBucket: 0,
      isDrafting: false,
      contactAlertSec: 0,
      gateDelayRemaining: gateDelay,
      gallopPhase: rng() * Math.PI * 2,
      leanAngle: 0,
      surgePhase: rng() * Math.PI * 2,
      surgeFreq: 1.5 + rng() * 0.75,
      finished: false,
      finishTimeMs: null,
      rank: idx + 1,
      marginLabel: '',
    };
  });
}

export function stepGamePhysics(
  states: GameHorsePhysicsState[],
  dt: number,
  elapsedRaceSec: number,
  distanceMeters: number,
  trackWidth: number,
  milestones: Set<string>,
  playerInput?: PlayerJockeyInput,
  rng: () => number = Math.random,
  targetDurationSec?: number,
  snapshot?: GameRaceSnapshot
): GamePhysicsStepOutput {
  const stepDt = clamp(dt, 0.001, 0.045);
  const distScale = clamp(1550 / Math.max(1000, distanceMeters), 0.9, 1.12);
  const distStaminaFactor = clamp(distanceMeters / 1550, 0.86, 1.28);
  // Half of real race duration: ~37s for 1200m, ~43s for 1400m, ~49s for 1600m, ~62s for 2000m
  const defaultHalfRealSec = clamp(distanceMeters * 0.0308, 28, 76);
  const goalDurationSec = clamp(targetDurationSec ?? defaultHalfRealSec, 24, 82);
  // Nominal unscaled duration at ~19.6 u/s is ~23.44s
  const paceTimeScale = clamp(23.44 / goalDurationSec, 0.28, 1.0);

  let commentary: string | null = null;
  let commentaryUrgency: CommentaryUrgency = 'normal';
  let playerContactEvent = false;
  let playerSprintTriggered = false;
  let playerReleaseSprintTriggered = false;
  let playerTempoTriggered: TempoHitQuality = '';
  let playerWhipSideTriggered: 'left' | 'right' | null = null;
  let playerWhipSpook = false;
  let playerFlowActivated = false;
  let playerEnteredGreenZone = false;
  let player2WhipSideTriggered: 'left' | 'right' | null = null;
  let playerSharpTurnEvent = false;
  let playerStrideTransitionEvent = false;
  let playerDrafting = false;

  let maxS = 0;
  let secondMaxS = 0;
  for (let i = 0; i < states.length; i++) {
    if (states[i].s > maxS) {
      secondMaxS = maxS;
      maxS = states[i].s;
    } else if (states[i].s > secondMaxS) {
      secondMaxS = states[i].s;
    }
  }
  const frontPaceDuel = maxS > 35 && maxS < 240 && maxS - secondMaxS < 1.85;

  for (let i = 0; i < states.length; i++) {
    const h = states[i];
    const progress = clamp(h.s / TRACK_FINISH_S, 0, 1.25);
    const remainingRaceMeters = Math.max(0, distanceMeters * (1 - progress));
    const humanInput = h.isPlayer ? playerInput : h.isPlayer2 ? playerInput?.p2Input : undefined;
    const isHumanControlled = Boolean((h.isPlayer || h.isPlayer2) && humanInput);

    // Per-tick reset of transient traffic flags (boxed corridor opens immediately when lane opens)
    h.isBoxedIn = false;

    if (h.s >= TRACK_FINISH_S && !h.finished) {
      h.finished = true;
      h.finishTimeMs = Math.round(elapsedRaceSec * 1000);
    }

    if (h.s >= TRACK_TOTAL_MESH_LEN - 4) {
      h.speed = damp(h.speed, 0, 4.0, stepDt);
      h.s += h.speed * paceTimeScale * stepDt;
      h.gallopPhase += h.speed * 0.52 * stepDt;
      continue;
    }

    // Starting Gate reaction delay
    if (h.gateDelayRemaining > 0) {
      if (isHumanControlled && humanInput?.gateLaunchPulse) {
        h.gateDelayRemaining = 0;
      } else {
        h.gateDelayRemaining = Math.max(0, h.gateDelayRemaining - stepDt);
        h.gallopPhase += 0.5 * stepDt;
        continue;
      }
    }

    if (h.contactAlertSec > 0) h.contactAlertSec = Math.max(0, h.contactAlertSec - stepDt);
    if (h.sprintCooldownSec > 0) h.sprintCooldownSec = Math.max(0, h.sprintCooldownSec - stepDt);
    if (h.reinCooldownSec > 0) h.reinCooldownSec = Math.max(0, h.reinCooldownSec - stepDt);
    if (h.sprintTimerSec > 0) h.sprintTimerSec = Math.max(0, h.sprintTimerSec - stepDt);
    if (h.tempoSurgeSec > 0) h.tempoSurgeSec = Math.max(0, h.tempoSurgeSec - stepDt);
    if (h.whipFeedbackSec > 0) {
      h.whipFeedbackSec = Math.max(0, h.whipFeedbackSec - stepDt);
      if (h.whipFeedbackSec === 0) h.whipQuality = '';
    }
    if (h.startGateFeedbackSec > 0) {
      h.startGateFeedbackSec = Math.max(0, h.startGateFeedbackSec - stepDt);
      if (h.startGateFeedbackSec === 0) h.startGateFeedback = '';
    }
    if (h.lastTempoFeedbackSec > 0) {
      h.lastTempoFeedbackSec = Math.max(0, h.lastTempoFeedbackSec - stepDt);
      if (h.lastTempoFeedbackSec === 0) h.lastTempoFeedback = '';
    }

    // Desired tempo needle by running style, phase, and breed
    const isArab = h.entry.power.breedType === 'Arap' || h.entry.horse.breed === 'Arap';
    const baseStyleKmh = isArab
      ? progress < 0.2 ? 44 : progress < 0.68 ? 48 : 57.5
      : progress < 0.2 ? 50 : progress < 0.68 ? 55 : 62.5;
    const styleShift =
      h.runningStyle === 'Önde'
        ? progress < 0.55 ? 2.6 : -1.2
        : h.runningStyle === 'Sondan'
          ? progress < 0.6 ? -2.2 : 3.1
          : 0.4;
    h.desiredPaceKmh = Number(clamp(baseStyleKmh + styleShift, 41, 66).toFixed(1));

    // Slipstream Drafting, Boxed-In Corridor & Eküri Yield Detection
    let draftSpeedBonus = 1.0;
    let draftCostFactor = 1.0;
    let aiPassOffset = 0;
    let frontBlockSpeed: number | null = null;
    let leftBlocked = false;
    let rightBlocked = false;
    let ekuriYieldOffset = 0;
    h.isDrafting = false;

    if (h.s > 12 && !h.finished) {
      const myOwner = (h.entry.horse.owner || '').trim().toLocaleUpperCase('tr-TR');
      for (let j = 0; j < states.length; j++) {
        if (i === j) continue;
        const other = states[j];
        const ds = other.s - h.s;
        const dlSigned = other.lateral - h.lateral;
        const dl = Math.abs(dlSigned);

        if (ds > 2.6 && ds <= 7.0 && dl < 1.15) {
          h.isDrafting = true;
          const draftPct = clamp(0.05 * (1 - (ds - 2.6) / 4.4), 0.008, 0.05);
          draftSpeedBonus = 1 + draftPct * (isHumanControlled ? 0.52 : 0.38);
          draftCostFactor = Math.max(0.45, 1 - 5.5 * draftPct);
          if (!isHumanControlled && ds < 4.5 && (h.baseAbility > other.baseAbility || progress > 0.66)) {
            aiPassOffset = Math.max(aiPassOffset, 1.9);
          }
        }
        // Close front traffic check (< 2.6m)
        if (ds > 0 && ds < 2.6 && dl < 0.95) {
          frontBlockSpeed = frontBlockSpeed === null ? other.speed : Math.min(frontBlockSpeed, other.speed);
          // Same owner / eküri tiring leader yields lane smoothly
          const otherOwner = (other.entry.horse.owner || '').trim().toLocaleUpperCase('tr-TR');
          if (myOwner.length >= 3 && myOwner === otherOwner && other.fatigue > 0.62) {
            ekuriYieldOffset = dlSigned >= 0 ? -1.4 : 1.4;
          }
        }
        // Lateral flank occupation for boxed-in detection
        if (Math.abs(ds) < 2.2) {
          if (dlSigned > 0.55 && dlSigned < 1.85) leftBlocked = true;
          if (dlSigned < -0.55 && dlSigned > -1.85) rightBlocked = true;
        }
      }
      if (frontBlockSpeed !== null && leftBlocked && rightBlocked) {
        h.isBoxedIn = true;
      }
    }
    if (h.isPlayer && h.isDrafting) {
      playerDrafting = true;
    }

    // Dual-mode Jockey Controls (Hold Dizgin / Hold Gevşet / Dual Left-Right Whip / Tempo Surge)
    let paceEffortMult = 1.0;
    let drainMult = 1.0;
    let lateralWhipNudge = 0;

    if (isHumanControlled && !h.finished && humanInput) {
      const reining = Boolean(humanInput.reinHolding || humanInput.reiningActive || humanInput.paceBias < 0);
      const easing = !reining && Boolean(humanInput.easeHolding || humanInput.paceBias > 0);
      const comboBonus = Math.min(0.042, h.tempoCombo * 0.0085);
      const tempoActiveBonus = h.tempoSurgeSec > 0 ? 0.052 + comboBonus : 0;

      // Dual-needle interactive pace adjuster: Gevşet raises target ~+6 km/h/s, Dizgin lowers ~-8 km/h/s, idle settles toward desiredPaceKmh
      if (easing) {
        h.playerPaceOffsetKmh = clamp(h.playerPaceOffsetKmh + 6.0 * stepDt, -8, 8);
      } else if (reining) {
        h.playerPaceOffsetKmh = clamp(h.playerPaceOffsetKmh - 8.0 * stepDt, -8, 8);
      } else {
        h.playerPaceOffsetKmh = damp(h.playerPaceOffsetKmh, 0, 1.8, stepDt);
      }

      if (reining) {
        paceEffortMult = h.tempoSurgeSec > 0 ? 1.0 + tempoActiveBonus : 0.985 + comboBonus * 0.25;
        drainMult = 0.28;
      } else if (easing) {
        paceEffortMult = 1.036 + tempoActiveBonus;
        drainMult = 1.32;
      } else {
        paceEffortMult = 1.0 + tempoActiveBonus;
        drainMult = h.tempoSurgeSec > 0 ? 0.72 : 0.92;
      }

      // Apply smooth pace offset from dual-needle adjuster
      paceEffortMult *= clamp(1 + h.playerPaceOffsetKmh * 0.0045, 0.96, 1.035);

      const cooldownFactor = h.reinCooldownSec > 0 ? 0.35 : 1.0;
      const tempoFillRate =
        (reining ? 16.2 : 5.0) *
        cooldownFactor *
        (h.isDrafting ? 1.28 : 1.0) *
        (h.tempoSurgeSec > 0 ? 0.75 : 1.0);
      h.tempoGauge = clamp(h.tempoGauge + tempoFillRate * stepDt, 0, 100);

      // Timed Release-Sprint / Tempo action
      const triggerAction = Boolean(humanInput.reinReleasedPulse || humanInput.tempoRequested);
      if (triggerAction) {
        if (h.reinCooldownSec > 0 && h.tempoGauge < 55) {
          h.lastTempoFeedback = 'ERKEN';
          h.lastTempoFeedbackSec = 1.2;
          h.tempoCombo = 0;
          h.reinCooldownSec = 1.15;
          h.stamina = clamp(h.stamina - 2.4, 0, h.maxStamina);
          if (h.isPlayer) playerTempoTriggered = 'ERKEN';
          h.tempoGauge = 10;
        } else if (h.tempoGauge >= 70 && h.tempoGauge <= 96) {
          h.lastTempoFeedback = 'MÜKEMMEL';
          h.lastTempoFeedbackSec = 1.45;
          h.tempoCombo = Math.min(5, h.tempoCombo + 1);
          h.tempoSurgeSec = 2.6;
          h.reinCooldownSec = 1.3;
          h.stamina = clamp(h.stamina + 3.0, 0, h.maxStamina);
          if (h.sprintChargesLeft < h.sprintMaxCharges) {
            h.sprintRechargeProgress += 0.18;
          }
          if (h.isPlayer) {
            playerTempoTriggered = 'MÜKEMMEL';
            playerReleaseSprintTriggered = true;
          }
          h.tempoGauge = 12;
        } else if (h.tempoGauge >= 48 && h.tempoGauge < 70) {
          h.lastTempoFeedback = 'İYİ';
          h.lastTempoFeedbackSec = 1.35;
          h.tempoCombo = Math.min(5, h.tempoCombo + 1);
          h.tempoSurgeSec = 1.55;
          h.reinCooldownSec = 1.25;
          h.stamina = clamp(h.stamina + 1.1, 0, h.maxStamina);
          if (h.sprintChargesLeft < h.sprintMaxCharges) {
            h.sprintRechargeProgress += 0.08;
          }
          if (h.isPlayer) {
            playerTempoTriggered = 'İYİ';
            playerReleaseSprintTriggered = true;
          }
          h.tempoGauge = 12;
        } else {
          h.lastTempoFeedback = 'ERKEN';
          h.lastTempoFeedbackSec = 1.25;
          h.tempoCombo = Math.max(0, h.tempoCombo - 1);
          h.reinCooldownSec = 1.15;
          h.stamina = clamp(h.stamina - 1.9, 0, h.maxStamina);
          if (h.isPlayer) playerTempoTriggered = 'ERKEN';
          h.tempoGauge = 10;
        }
      }

      // Gradual Whip / Sprint charge refill
      if (h.sprintChargesLeft < h.sprintMaxCharges) {
        const rechargeRatePerSec = (reining ? 0.082 : 0.048) * (h.tempoSurgeSec > 0 ? 1.12 : 1.0);
        h.sprintRechargeProgress += rechargeRatePerSec * stepDt;
        if (h.sprintRechargeProgress >= 1.0) {
          h.sprintChargesLeft = Math.min(h.sprintMaxCharges, h.sprintChargesLeft + 1);
          h.sprintRechargeProgress -= 1.0;
        }
      } else {
        h.sprintRechargeProgress = 0;
      }

      // Left / Right / Generic Whip Mechanics (5 charges, 1.6s cooldown, spook before last 400m, consecutive same-side penalty)
      const whipSideReq: 'left' | 'right' | null = humanInput.leftWhipRequested
        ? 'left'
        : humanInput.rightWhipRequested
          ? 'right'
          : humanInput.sprintRequested
            ? (h.lastWhipSide === 'right' ? 'left' : 'right')
            : null;

      if (
        whipSideReq &&
        h.sprintChargesLeft > 0 &&
        h.sprintCooldownSec <= 0 &&
        h.stamina > 3
      ) {
        h.sprintChargesLeft -= 1;
        h.sprintCooldownSec = 1.6;
        if (h.isPlayer) playerWhipSideTriggered = whipSideReq;
        else if (h.isPlayer2) player2WhipSideTriggered = whipSideReq;

        // Before final 400m -> Spook penalty (-8 reserve, 0 boost)
        if (remainingRaceMeters > 420 && distanceMeters > 600) {
          h.whipQuality = 'ÜRKME';
          h.whipFeedbackSec = 1.5;
          h.stamina = clamp(h.stamina - 8, 0, h.maxStamina);
          h.speed *= 0.975;
          if (h.isPlayer) playerWhipSpook = true;
        } else {
          // Final 400m whip activation
          const sameSidePenalty = h.lastWhipSide === whipSideReq;
          h.consecutiveSameSideWhips = sameSidePenalty ? h.consecutiveSameSideWhips + 1 : 1;
          h.lastWhipSide = whipSideReq;
          const sameScale = sameSidePenalty && h.consecutiveSameSideWhips >= 2 ? 0.6 : 1.0;
          const lowReserveScale = h.stamina / Math.max(1, h.maxStamina) < 0.15 ? 0.4 : 1.0;

          // Timing quality based on tempoGauge sweet-spot
          const q: WhipHitQuality =
            h.tempoGauge >= 66 ? 'MÜKEMMEL' : h.tempoGauge >= 42 ? 'İYİ' : 'ZAYIF';
          h.whipQuality = q;
          h.whipFeedbackSec = 1.35;
          const baseTimer = q === 'MÜKEMMEL' ? 1.55 : q === 'İYİ' ? 1.25 : 0.9;
          h.sprintTimerSec = baseTimer * sameScale * lowReserveScale;

          const extraDrain = sameSidePenalty && h.consecutiveSameSideWhips >= 2 ? 2.5 : 0;
          h.stamina = clamp(h.stamina - (4 + extraDrain), 0, h.maxStamina);

          // Left whip (+X) shifts slightly left (+0.35m); Right whip (-X) shifts slightly right (-0.35m)
          lateralWhipNudge = whipSideReq === 'left' ? 0.35 : -0.35;
          if (sameSidePenalty && h.consecutiveSameSideWhips >= 2) {
            h.swerveDir = whipSideReq === 'left' ? 1 : -1;
          } else {
            h.swerveDir = 0; // opposite side straightens swerve!
          }
          if (h.isPlayer) playerSprintTriggered = true;
        }
      }

      h.reinState =
        h.sprintTimerSec > 0 || h.tempoSurgeSec > 0
          ? 'sprinting'
          : reining
            ? 'reining'
            : easing
              ? 'easing'
              : h.reinCooldownSec > 0
                ? 'cooldown'
                : 'idle';
    } else if (!h.finished) {
      // Competitive AI Tactical Planner driven by RunningStyle, Power Score & Pace Duel scenarios
      const isFront = h.runningStyle === 'Önde';
      const isCloser = h.runningStyle === 'Sondan';
      const scoreEdge = clamp((h.effectiveRaceScore - 55) / 100, -0.25, 0.35);

      if (progress < 0.16) {
        paceEffortMult = isFront ? 1.055 : isCloser ? 0.968 : 1.015;
      } else if (progress < 0.48) {
        paceEffortMult = (isFront ? 1.028 : isCloser ? 0.988 : 1.006) + scoreEdge * 0.03;
        const duelBurn = isFront && frontPaceDuel ? 1.18 : 1.0;
        drainMult = (isFront ? 1.04 : isCloser ? 0.74 : 0.88) * duelBurn;
      } else if (progress < 0.68) {
        paceEffortMult = 1.016 + scoreEdge * 0.055;
      } else {
        const kick = smoothstep(progress, 0.68, 0.94);
        paceEffortMult = (isCloser ? 1.038 + kick * 0.072 : 1.02 + kick * 0.048) + scoreEdge * 0.05;
        if (
          h.sprintChargesLeft > 0 &&
          h.sprintTimerSec <= 0 &&
          h.sprintCooldownSec <= 0 &&
          h.stamina > 16 &&
          ((progress > 0.68 && (isCloser || h.effectiveRaceScore >= 65)) || (progress > 0.76 && h.rank <= 6))
        ) {
          h.sprintChargesLeft -= 1;
          h.sprintTimerSec = 1.42;
          h.sprintCooldownSec = 1.6;
        }
      }
      h.reinState = h.sprintTimerSec > 0 ? 'sprinting' : 'idle';
    } else {
      paceEffortMult = 0.62;
      h.reinState = 'idle';
    }

    if (h.isDrafting) {
      drainMult *= draftCostFactor; // Drafting saves stamina noticeably
    }

    // Track Dual-Needle Rhythm Zone + FLOW golden aura (3s continuous green -> +0.6%)
    const currentKmh = h.speed * 3.15;
    const paceDiffKmh = currentKmh - h.desiredPaceKmh;
    const prevZone = h.paceZone;
    if (h.s > 8 && !h.finished) {
      if (Math.abs(paceDiffKmh) <= 3.8) {
        h.paceZone = 'green';
        if (h.isPlayer && prevZone !== 'green') playerEnteredGreenZone = true;
        h.flowSec += stepDt;
        const wasFlow = h.inFlow;
        h.inFlow = h.flowSec >= 3.0;
        if (h.isPlayer && !wasFlow && h.inFlow) playerFlowActivated = true;
      } else if (paceDiffKmh > 3.8 && paceDiffKmh <= 7.2) {
        h.paceZone = 'yellow';
        h.flowSec = Math.max(0, h.flowSec - stepDt * 0.6);
        h.inFlow = h.flowSec >= 3.0;
      } else {
        h.paceZone = paceDiffKmh > 7.2 ? 'red' : 'yellow';
        h.flowSec = 0;
        h.inFlow = false;
      }
    }

    // Zone stamina burn multiplier (green 0.75, yellow 1.0, red 1.8)
    const zoneDrainMult = h.paceZone === 'green' ? 0.75 : h.paceZone === 'red' ? 1.8 : 1.0;

    // Cornering check & over-speed turn cost
    const frame = getTrackFrame(h.s, h.lateral);
    let curvePathScale = 1.0;
    let turnGripMult = 1.0;
    let cornerOverCost = 1.0;
    if (frame.curvature > 0) {
      curvePathScale = TRACK_TURN_RADIUS / (TRACK_TURN_RADIUS + Math.max(0, h.lateral - 1.2) * 0.55);
      turnGripMult = 0.975 + h.entry.power.traits.cornering * 0.025;
      if (h.speed > h.baseAbility * 1.02) {
        cornerOverCost = 1 + 4 * (h.speed / (h.baseAbility * 1.02) - 1);
      }
    }

    // Stamina drain & Sprint activation (scaled by real distance, weight, zone & turn cost)
    const sprintBoost =
      h.sprintTimerSec > 0 && h.stamina > 4
        ? h.entry.power.traits.sprintBoost * (h.whipQuality === 'MÜKEMMEL' ? 1.01 : 1.0)
        : 1.0;

    if (!h.finished && h.s > 4) {
      const weightDrainFactor = clamp(1 + (h.entry.power.weightDeltaKg || 0) * 0.018, 0.88, 1.16);
      const baseDrain =
        (h.sprintTimerSec > 0 ? 8.2 : 2.05) *
        drainMult *
        zoneDrainMult *
        cornerOverCost *
        distStaminaFactor *
        weightDrainFactor;
      const recoveryBonus = !isHumanControlled && h.runningStyle === 'Sondan' && progress < 0.55 ? 0.72 : 1.0;
      if (
        isHumanControlled &&
        (humanInput?.reinHolding || humanInput?.reiningActive || (humanInput?.paceBias ?? 0) < 0) &&
        h.sprintTimerSec <= 0
      ) {
        h.stamina = clamp(h.stamina + 1.65 * stepDt, 0, h.maxStamina);
      } else {
        h.stamina = clamp(h.stamina - baseDrain * recoveryBonus * stepDt, 0, h.maxStamina);
      }
    }

    h.fatigue = clamp(1 - h.stamina / Math.max(1, h.maxStamina), 0, 1);
    h.isCutOff = h.stamina <= 0.1 && !h.finished;
    const fatiguePenalty = h.isCutOff ? 0.925 : h.stamina < 16 ? 0.935 + (h.stamina / 16) * 0.065 : 1.0;

    // Fatigue-induced seeded swerve on tired horse if not yet swerving
    if (!h.finished && progress > 0.72 && h.fatigue > 0.78 && h.swerveDir === 0) {
      h.swerveDir = ((h.index + Math.floor(elapsedRaceSec * 2)) % 2 === 0 ? 1 : -1);
    }

    // Gate break curve
    const breakCurve = progress < 0.08 ? 0.72 + 0.28 * smoothstep(progress, 0, 0.07) : 1.0;

    // Adrenaline duel boost in final straight
    const duelGap = maxS - h.s;
    const duelBoost = !h.finished && progress > 0.72 && duelGap > 0.3 && duelGap < 10 ? 1.018 : 1.0;
    const flowBonusMult = h.inFlow ? 1.006 : 1.0;

    const organicWave = 1 + Math.sin(elapsedRaceSec * h.surgeFreq + h.surgePhase) * 0.02;
    let targetSpeed =
      h.baseAbility *
      distScale *
      breakCurve *
      paceEffortMult *
      sprintBoost *
      draftSpeedBonus *
      fatiguePenalty *
      turnGripMult *
      duelBoost *
      flowBonusMult *
      organicWave;

    // Boxed-in traffic cap (immediately clears when lane opens on next tick!)
    if (frontBlockSpeed !== null && h.isBoxedIn) {
      targetSpeed = Math.min(targetSpeed, Math.max(12, frontBlockSpeed * 0.995));
    }

    const accelDamp = 4.6 * h.entry.power.traits.acceleration;
    const nextSpeed = damp(h.speed, targetSpeed, accelDamp, stepDt);
    const safeSpeed =
      isHumanControlled && h.tempoSurgeSec > 0
        ? Math.max(nextSpeed, h.speed * (1 - 0.12 * stepDt))
        : nextSpeed;
    h.speed = Number.isFinite(safeSpeed) ? clamp(safeSpeed, 0, 32) : h.baseAbility;
    const nextS = h.s + h.speed * curvePathScale * paceTimeScale * stepDt;
    if (Number.isFinite(nextS)) h.s = nextS;
    h.gallopPhase += h.speed * 0.64 * stepDt;

    if (h.isPlayer && !h.finished && h.speed > 10) {
      const strideBucket = Math.floor(h.gallopPhase / (Math.PI * 2));
      if (strideBucket > h.lastStrideBucket) {
        h.lastStrideBucket = strideBucket;
        if (h.reinState === 'reining' || h.tempoSurgeSec > 0 || frame.curvature > 0) {
          playerStrideTransitionEvent = true;
        }
      }
    }

    // Lateral steering + whip drift + eküri yield + collision separation
    if (h.s > 8 && !h.finished) {
      let desiredLat = h.lateral + lateralWhipNudge + h.swerveDir * 0.32 * stepDt + ekuriYieldOffset * stepDt;
      if (isHumanControlled && humanInput) {
        desiredLat += clamp(humanInput.steerDir, -1.5, 1.5) * 6.4 * stepDt;
      } else {
        desiredLat = h.targetLateral + aiPassOffset + ekuriYieldOffset;
        if (progress > 0.66 && h.runningStyle === 'Sondan') {
          desiredLat = Math.min(trackWidth - 1.6, Math.max(desiredLat, h.targetLateral + 2.2));
        }
      }

      // Enforce collision separation so horses never pass through each other
      for (let j = 0; j < states.length; j++) {
        if (i === j) continue;
        const other = states[j];
        const ds = Math.abs(h.s - other.s);
        const dl = h.lateral - other.lateral;
        if (ds < 3.2 && Math.abs(dl) < 1.55) {
          const pushDir = dl >= 0 ? 1 : -1;
          const overlap = 1.55 - Math.abs(dl);
          desiredLat += pushDir * overlap * 1.9;
          h.speed *= 0.996; // Slight jostling friction
          if (h.contactAlertSec <= 0 && overlap > 0.35) {
            h.contactAlertSec = 1.1;
            if (h.isPlayer) playerContactEvent = true;
          }
        }
      }

      desiredLat = clamp(desiredLat, 1.15, trackWidth - 1.25);
      const nextLat = damp(h.lateral, desiredLat, isHumanControlled ? 9.5 : 3.1, stepDt);
      if (Number.isFinite(nextLat)) h.lateral = nextLat;
    }

    const targetLean = frame.curvature > 0 ? 0.16 : 0;
    h.leanAngle = damp(h.leanAngle, targetLean, 4.5, stepDt);

    if (h.isPlayer && !h.finished) {
      if (frame.curvature > 0 && !milestones.has('player_enter_turn')) {
        milestones.add('player_enter_turn');
        playerSharpTurnEvent = true;
      } else if (frame.curvature === 0 && milestones.has('player_enter_turn') && !milestones.has('player_exit_turn')) {
        milestones.add('player_exit_turn');
        playerSharpTurnEvent = true;
      } else if (humanInput && Math.abs(humanInput.steerDir) > 0.45) {
        const steerBucket = `steer_haptic:${Math.floor(elapsedRaceSec * 1.4)}`;
        if (!milestones.has(steerBucket)) {
          milestones.add(steerBucket);
          playerSharpTurnEvent = true;
        }
      }
    }
  }

  // Dynamic live rankings
  const ranked = [...states].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.s - a.s;
  });

  const leader = ranked[0];
  ranked.forEach((h, idx) => {
    h.rank = idx + 1;
    if (idx === 0) {
      h.marginLabel = 'Lider';
    } else if (leader.finished && h.finished && leader.finishTimeMs !== null && h.finishTimeMs !== null) {
      const gapSec = (h.finishTimeMs - leader.finishTimeMs) / 1000;
      h.marginLabel = formatGameMargin(gapSec * 6.72);
    } else {
      const gapUnits = Math.max(0, leader.s - h.s);
      h.marginLabel = formatGameMargin(gapUnits / 2.9);
    }
  });

  const leaderProgress = clamp(leader ? leader.s / TRACK_FINISH_S : 0, 0, 1);

  // Authentic Turkish live broadcast caller (Zero AI TTS)
  if (leader) {
    if (snapshot) {
      const call = generateGameCommentaryEvent({
        snapshot,
        ranked,
        leaderProgress,
        elapsedRaceSec,
        frontPaceDuel,
        milestones,
        playerTempoTriggered,
        playerSprintTriggered,
        playerReleaseSprintTriggered,
      });
      if (call) {
        commentary = call.text;
        commentaryUrgency = call.urgency;
      }
    } else {
      if (!milestones.has('start') && leaderProgress > 0.015) {
        milestones.add('start');
        commentary = `Start kapıları açıldı! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} (${leader.entry.horse.jockey}) en iyi çıkışı yaptı!`;
        commentaryUrgency = 'high';
      } else if (!milestones.has('backstretch') && leaderProgress > 0.24) {
        milestones.add('backstretch');
        const second = ranked[1];
        const story = leader.entry.power.highlights[0] || `${leader.entry.power.totalScore} güç puanı`;
        commentary = second
          ? `Karşı düzlük geçiliyor. ${story} ile öne çıkan #${leader.entry.horse.startNumber} ${leader.entry.horse.name} lider, arkasında #${second.entry.horse.startNumber} ${second.entry.horse.name}!`
          : `#${leader.entry.horse.startNumber} ${leader.entry.horse.name} tempoyu kuruyor!`;
      } else if (!milestones.has('turn') && leaderProgress > 0.48) {
        milestones.add('turn');
        const challenger = ranked.find((r) => r.rank >= 2 && r.rank <= 4);
        commentary = challenger
          ? `Son viraj dönülüyor! İçeride #${leader.entry.horse.startNumber} ${leader.entry.horse.name}, dış kulvardan #${challenger.entry.horse.startNumber} ${challenger.entry.horse.name} dolduruyor!`
          : `Son viraj dönülüyor! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} önde.`;
      } else if (!milestones.has('straight400') && leaderProgress > 0.67) {
        milestones.add('straight400');
        const closer =
          ranked.find((r) => r.rank >= 2 && r.rank <= 6 && r.runningStyle === 'Sondan') ||
          ranked[1];
        const highlight = closer?.entry.power.highlights[0] || 'son düzlük vuruşu';
        commentary = closer
          ? `Son 400 metre! ${highlight} dikkat çeken #${closer.entry.horse.startNumber} ${closer.entry.horse.name} dışarıdan kuvvetli geliyor!`
          : `Son 400 metrede nefes kesen tempo!`;
        commentaryUrgency = 'high';
      } else if (!milestones.has('final200') && leaderProgress > 0.85) {
        milestones.add('final200');
        const second = ranked[1];
        const closeFight = second && leader.s - second.s < 4.5;
        commentary = closeFight
          ? `Son 200 metre! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} ile #${second.entry.horse.startNumber} ${second.entry.horse.name} başa baş!`
          : `Son 200 geçildi! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} aynaya doğru liderliğini koruyor!`;
        commentaryUrgency = 'climax';
      } else if (!milestones.has('finish') && leader.finished) {
        milestones.add('finish');
        const second = ranked[1];
        const isPhoto =
          second && second.finished && Math.abs((second.finishTimeMs || 0) - (leader.finishTimeMs || 0)) < 110;
        commentary = isPhoto
          ? `Foto finiş! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} burun/baş farkıyla potoyu önde geçiyor!`
          : `Yarış sona erdi! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} (${leader.entry.horse.jockey}) fotoyu önde geçiyor!`;
        commentaryUrgency = 'climax';
      } else if (!milestones.has('pace_duel') && frontPaceDuel && leaderProgress > 0.28 && leaderProgress < 0.52) {
        milestones.add('pace_duel');
        commentary = `Ön grupta sert tempo düellosu yaşanıyor! Ritim koruyan ve arkadan gelen safkanlar için büyük fırsat doğuyor.`;
        commentaryUrgency = 'high';
      } else if (leaderProgress > 0.08 && leaderProgress < 0.94 && !leader.finished) {
        const leadKey = `lead_id:${leader.entry.horse.id}`;
        let prevLeadKey: string | null = null;
        milestones.forEach((m) => {
          if (m.startsWith('lead_id:')) prevLeadKey = m;
        });
        if (!prevLeadKey) {
          milestones.add(leadKey);
        } else if (prevLeadKey !== leadKey) {
          const bucket = `lead_cd:${Math.floor(elapsedRaceSec / 4)}`;
          if (!milestones.has(bucket)) {
            milestones.delete(prevLeadKey);
            milestones.add(leadKey);
            milestones.add(bucket);
            commentary = `Liderlik el değiştirdi! #${leader.entry.horse.startNumber} ${leader.entry.horse.name} ön sırayı devralıyor!`;
            commentaryUrgency = 'high';
          }
        }
      }
    }
  }

  void rng;
  return {
    leaderProgress,
    allFinished: states.every((h) => h.finished),
    commentary,
    commentaryUrgency,
    playerContactEvent,
    playerSprintTriggered,
    playerReleaseSprintTriggered,
    playerTempoTriggered,
    playerWhipSideTriggered,
    playerWhipSpook,
    playerFlowActivated,
    playerEnteredGreenZone,
    player2WhipSideTriggered,
    playerSharpTurnEvent,
    playerStrideTransitionEvent,
    playerDrafting,
  };
}

export function trimReplayBuffer(frames: GameReplayFrame[], maxSeconds = 11): GameReplayFrame[] {
  if (frames.length === 0) return frames;
  const latestT = frames[frames.length - 1].t;
  const cutoff = latestT - maxSeconds;
  const idx = frames.findIndex((f) => f.t >= cutoff);
  return idx > 0 ? frames.slice(idx) : frames;
}
