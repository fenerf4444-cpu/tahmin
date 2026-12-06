import * as THREE from 'three';
import { Horse, RunningStyleType, SimScenarioMode } from '../types';

export type RunningStyle = RunningStyleType;

export interface SimHorseState {
  horse: Horse;
  index: number;
  startGate: number;
  color: string;
  secondaryColor: string;
  silkPattern: number;
  runningStyle: RunningStyle;
  // Track-space coordinates
  s: number; // Distance along centerline (0 = start gate, TRACK_LEN = finish)
  lateral: number; // Lateral offset from inside rail (meters/units)
  targetLateral: number;
  speed: number; // Current forward speed (units/sec)
  baseAbility: number; // Derived from predictionScore * (1 +/- luckPct)
  luckModifierPct: number; // Applied random luck factor in % (-luckPct .. +luckPct)
  effectiveScore: number; // Score after applying luck modifier
  surgePhase: number;
  surgeFreq: number;
  gallopPhase: number;
  leanAngle: number;
  finished: boolean;
  finishTimeMs: number | null;
  rank: number;
  marginLabel: string;
  attackTriggered: boolean;
}

export interface TrackFrame {
  x: number;
  z: number;
  tx: number; // Forward unit tangent X
  tz: number; // Forward unit tangent Z
  nx: number; // Outward unit normal X (toward outer rail)
  nz: number; // Outward unit normal Z
  curvature: number; // >0 when turning
}

// Track Layout Constants (Counter-clockwise oval turn into long home stretch)
export const TRACK_BACK_LEN = 95;
export const TRACK_TURN_RADIUS = 46;
export const TRACK_TURN_LEN = Math.PI * TRACK_TURN_RADIUS; // ~144.51
export const TRACK_HOME_LEN = 220;
export const TRACK_FINISH_S = TRACK_BACK_LEN + TRACK_TURN_LEN + TRACK_HOME_LEN; // ~459.51
export const TRACK_RUNOUT_LEN = 52;
export const TRACK_TOTAL_MESH_LEN = TRACK_FINISH_S + TRACK_RUNOUT_LEN;

const TURN_CENTER_X = -TRACK_TURN_RADIUS;
const TURN_CENTER_Z = -45;

/**
 * Evaluate exact position, tangent, outward normal, and curvature at arc-length s,
 * offset laterally from the inner rail by `lateral`.
 */
export function getTrackFrame(s: number, lateral = 0): TrackFrame {
  let cx = 0;
  let cz = 0;
  let tx = 0;
  let tz = 1;
  let nx = 1;
  let nz = 0;
  let curvature = 0;

  if (s < 0) {
    // Behind start gate
    cx = -2 * TRACK_TURN_RADIUS;
    cz = TURN_CENTER_Z + TRACK_BACK_LEN - s;
    tx = 0;
    tz = -1;
    nx = -1;
    nz = 0;
  } else if (s <= TRACK_BACK_LEN) {
    // Back straightaway heading -Z along x = -2R
    cx = -2 * TRACK_TURN_RADIUS;
    cz = TURN_CENTER_Z + TRACK_BACK_LEN - s;
    tx = 0;
    tz = -1;
    nx = -1; // Outside of track is toward -X
    nz = 0;
  } else if (s <= TRACK_BACK_LEN + TRACK_TURN_LEN) {
    // 180-degree sweeping bend (Son Viraj) around (-R, TURN_CENTER_Z)
    const arc = s - TRACK_BACK_LEN;
    const theta = Math.PI - arc / TRACK_TURN_RADIUS; // PI -> 0
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    cx = TURN_CENTER_X + TRACK_TURN_RADIUS * cosT;
    cz = TURN_CENTER_Z - TRACK_TURN_RADIUS * sinT;
    tx = sinT;
    tz = cosT;
    nx = cosT;
    nz = -sinT;
    curvature = 1 / TRACK_TURN_RADIUS;
  } else {
    // Long dramatic home stretch (Son Düzlük) heading +Z along x = 0
    const homeDist = s - (TRACK_BACK_LEN + TRACK_TURN_LEN);
    cx = 0;
    cz = TURN_CENTER_Z + homeDist;
    tx = 0;
    tz = 1;
    nx = 1; // Outside of track (grandstands) is toward +X
    nz = 0;
  }

  return {
    x: cx + nx * lateral,
    z: cz + nz * lateral,
    tx,
    tz,
    nx,
    nz,
    curvature,
  };
}

export function getFinishZ(): number {
  return TURN_CENTER_Z + TRACK_HOME_LEN;
}

export const SILK_PALETTE: Array<[string, string]> = [
  ['#dc2626', '#ffffff'], // Red / White
  ['#2563eb', '#facc15'], // Royal Blue / Gold
  ['#16a34a', '#ffffff'], // Emerald / White
  ['#f59e0b', '#1e293b'], // Amber / Navy
  ['#7c3aed', '#fde047'], // Violet / Yellow
  ['#0f172a', '#ef4444'], // Black / Crimson
  ['#0891b2', '#ffffff'], // Cyan / White
  ['#db2777', '#fef08a'], // Magenta / Cream
  ['#ea580c', '#0f172a'], // Orange / Charcoal
  ['#4f46e5', '#a5f3fc'], // Indigo / Sky
  ['#65a30d', '#14532d'], // Lime / Forest
  ['#be123c', '#fda4af'], // Rose / Pink
  ['#0d9488', '#f8fafc'], // Teal / Slate
  ['#b45309', '#fef3c7'], // Bronze / Cream
  ['#334155', '#38bdf8'], // Slate / Blue
  ['#991b1b', '#fbbf24'], // Maroon / Gold
];

function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianRandPhysics(rng: () => number = Math.random): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export interface SimInitOptions {
  scenarioMode?: SimScenarioMode;
  sampledOrders?: {
    mostLikely: string[];
    singleDraw: string[];
    randomDraw: string[];
  };
  raceSeed?: number;
  runNonce?: number;
}

export interface SimReplayRunnerSnapshot {
  id: string;
  s: number;
  lateral: number;
  speed: number;
  gallopPhase: number;
  leanAngle: number;
  rank: number;
  finished: boolean;
  marginLabel: string;
}

export interface SimReplayFrame {
  elapsedSec: number;
  leaderProgress: number;
  runners: SimReplayRunnerSnapshot[];
}

export function initializeSimHorses(
  horses: Horse[],
  trackWidth: number,
  luckPct = 20,
  options?: SimInitOptions
): SimHorseState[] {
  const active = horses.filter((h) => !h.scratched);
  const runners = active.length > 0 ? active : horses;
  const count = runners.length;
  const usableWidth = Math.max(8, trackWidth - 2.4);

  const mode: SimScenarioMode = options?.scenarioMode || 'Tek Senaryo';
  const baseSeed = options?.raceSeed ?? 20261126;
  const rng =
    mode === 'Rastgele Çekim'
      ? Math.random
      : createSeededRng(
          mode === 'En Olası Senaryo'
            ? baseSeed
            : baseSeed ^ ((options?.runNonce ?? 1) * 2654435761)
        );

  const targetOrderList =
    mode === 'En Olası Senaryo'
      ? options?.sampledOrders?.mostLikely
      : mode === 'Tek Senaryo' && (options?.runNonce ?? 0) === 0
        ? options?.sampledOrders?.singleDraw
        : mode === 'Rastgele Çekim' && (options?.runNonce ?? 0) === 0
          ? options?.sampledOrders?.randomDraw
          : undefined;
  const orderIndexMap = new Map<string, number>();
  if (targetOrderList && targetOrderList.length > 0) {
    targetOrderList.forEach((id, idx) => orderIndexMap.set(id, idx));
  }

  // Order lanes strictly by startGate (stall #1 inside rail) while preserving original horse.startNumber everywhere
  const sortedByGate = [...runners].sort((a, b) => (a.startGate || 99) - (b.startGate || 99));

  // Shared race pace-regime shock (Z_pace < 0 -> slow/tactical, Z_pace > 0 -> fast burn)
  const racePaceShock = mode === 'En Olası Senaryo' ? 0 : gaussianRandPhysics(rng);

  return sortedByGate.map((horse, i) => {
    const [primary, secondary] = SILK_PALETTE[i % SILK_PALETTE.length];
    const laneSpacing = usableWidth / Math.max(1, count);
    const startLateral = 1.4 + laneSpacing * (i + 0.5);

    const baseScore = Math.max(10, Math.min(99, horse.predictionScore || 45));
    const clampedLuckPct = Math.max(0, Math.min(35, luckPct));

    // Calibrated Gaussian shock scaled by horse uncertaintySigma + shared pace regime beta
    const pd = horse.scoreBreakdown?.dna?.paceDistribution;
    const hasPaceKnown = Boolean(pd && pd.known);
    const paceBeta = hasPaceKnown && pd ? ((pd.deepCloser - pd.frontRunner) / 100) * 0.55 : 0;
    const sigma = horse.scoreBreakdown?.dna?.uncertaintySigma ?? 0.68;

    let luckDeltaPct = 0;
    if (mode === 'En Olası Senaryo') {
      // Follow calibrated Monte Carlo expected / most-likely hierarchy with minimal jitter
      const rankIdx = orderIndexMap.get(horse.id);
      if (typeof rankIdx === 'number') {
        const normalizedRank = (count - 1 - rankIdx) / Math.max(1, count - 1);
        luckDeltaPct = Number(((normalizedRank - 0.5) * 4.5).toFixed(1));
      }
    } else if (clampedLuckPct > 0) {
      // Explicit ±luckPct% (default ±20%) symmetric random modifier rule blended with pace dynamics
      const uniformSwing = (rng() * 2 - 1) * clampedLuckPct;
      const combinedZ = paceBeta * racePaceShock + sigma * gaussianRandPhysics(rng);
      const tacticalNudge = THREE.MathUtils.clamp(combinedZ * 3.5, -clampedLuckPct * 0.2, clampedLuckPct * 0.2);
      const rawDeltaPct = uniformSwing * 0.85 + tacticalNudge;
      luckDeltaPct = THREE.MathUtils.clamp(rawDeltaPct, -clampedLuckPct, clampedLuckPct);
    }

    const effectiveScore = THREE.MathUtils.clamp(baseScore * (1 + luckDeltaPct / 100), 8, 130);

    // Competitive pack velocity spread (~19.5 u/s base — measured, readable broadcast race)
    const scoreVelocityOffset = (effectiveScore - 50) * 0.019;
    const strideMicroVariance =
      mode === 'En Olası Senaryo' ? 0 : gaussianRandPhysics(rng) * 0.07;
    const baseAbility = 19.5 + scoreVelocityOffset + strideMicroVariance;

    // Never fabricate pace style via index modulo — default to UNKNOWN when history is empty
    const style: RunningStyle = horse.scoreBreakdown?.runningStyle || 'UNKNOWN';

    // Tactical lane preference weighted continuously by PaceDistribution when observed; neutral for UNKNOWN
    const frontWeight = hasPaceKnown && pd
      ? (pd.frontRunner + pd.earlyPresser * 0.5) / 100
      : style === 'Kaçak'
        ? 0.8
        : style === 'UNKNOWN'
          ? 0.35
          : 0.25;
    const closerWeight = hasPaceKnown && pd
      ? (pd.deepCloser + pd.midfield * 0.5) / 100
      : style === 'Sprinter'
        ? 0.8
        : style === 'UNKNOWN'
          ? 0.35
          : 0.25;
    const targetLateral = THREE.MathUtils.clamp(
      1.6 + closerWeight * 4.4 - frontWeight * 1.1 + (i % 3) * 0.9,
      1.4,
      trackWidth - 2.0
    );

    return {
      horse,
      index: i,
      startGate: horse.startGate || i + 1,
      color: primary,
      secondaryColor: secondary,
      silkPattern: i % 5,
      runningStyle: style,
      s: -0.45,
      lateral: startLateral,
      targetLateral,
      speed: 0,
      baseAbility,
      luckModifierPct: Number(luckDeltaPct.toFixed(1)),
      effectiveScore: Number(effectiveScore.toFixed(1)),
      surgePhase: rng() * Math.PI * 2,
      surgeFreq: 1.45 + rng() * 0.85,
      gallopPhase: rng() * Math.PI * 2,
      leanAngle: 0,
      finished: false,
      finishTimeMs: null,
      rank: i + 1,
      marginLabel: '',
      attackTriggered: false,
    };
  });
}

export interface RaceStepResult {
  leaderS: number;
  leaderProgress: number; // 0..1
  allFinished: boolean;
  newCommentary: string | null;
}

export function stepRacePhysics(
  states: SimHorseState[],
  dt: number,
  elapsedRaceSec: number,
  distanceMeters: number,
  trackWidth: number,
  milestonesReached: Set<string>
): RaceStepResult {
  const clampedDt = Math.min(dt, 0.05);
  // Longer races run slightly more measured pace; sprints are snappier
  const distancePaceScale = THREE.MathUtils.clamp(1550 / Math.max(1000, distanceMeters), 0.90, 1.12);
  let newCommentary: string | null = null;
  let currentMaxS = 0;
  for (let k = 0; k < states.length; k++) {
    if (states[k].s > currentMaxS) currentMaxS = states[k].s;
  }

  for (let i = 0; i < states.length; i++) {
    const h = states[i];
    const progress = THREE.MathUtils.clamp(h.s / TRACK_FINISH_S, 0, 1.2);

    if (h.s >= TRACK_FINISH_S && !h.finished) {
      h.finished = true;
      h.finishTimeMs = Math.round(elapsedRaceSec * 1000);
    }

    if (h.s >= TRACK_TOTAL_MESH_LEN - 4) {
      // Decelerate smoothly after run-out
      h.speed = THREE.MathUtils.damp(h.speed, 0, 4, clampedDt);
      h.s += h.speed * clampedDt;
      h.gallopPhase += h.speed * 0.52 * clampedDt;
      continue;
    }

    // Tactical phase multiplier driven continuously by PaceDistribution (neutral 0.35/0.35 when UNKNOWN)
    const pd = h.horse.scoreBreakdown?.dna?.paceDistribution;
    const hasPaceKnown = Boolean(pd && pd.known);
    const frontProp = hasPaceKnown && pd
      ? (pd.frontRunner + pd.earlyPresser * 0.6) / 100
      : h.runningStyle === 'Kaçak'
        ? 0.72
        : h.runningStyle === 'Takipçi' || h.runningStyle === 'UNKNOWN'
          ? 0.35
          : 0.14;
    const closerProp = hasPaceKnown && pd
      ? (pd.deepCloser + pd.midfield * 0.55) / 100
      : h.runningStyle === 'Sprinter'
        ? 0.72
        : h.runningStyle === 'Takipçi'
          ? 0.38
          : h.runningStyle === 'UNKNOWN'
            ? 0.35
            : 0.14;

    let tacticalMult = 1.0;
    if (h.finished) {
      // Cool down smoothly past finish wire
      tacticalMult = 0.65;
    } else if (progress < 0.12) {
      // Gate break acceleration weighted continuously by front-running propensity
      const breakCurve = THREE.MathUtils.smoothstep(progress, 0, 0.07);
      const breakStyleBoost = 0.94 + frontProp * 0.18;
      tacticalMult = THREE.MathUtils.lerp(0.64, breakStyleBoost, breakCurve);
    } else if (progress < 0.45) {
      // Backstretch & entering turn
      tacticalMult = 0.96 + frontProp * 0.09 - closerProp * 0.02;
    } else if (progress < 0.70) {
      // Rounding the sweeping bend & entering home stretch
      tacticalMult = 1.01 + (1 - Math.abs(frontProp - closerProp)) * 0.02;
    } else {
      // Final 30% Home Stretch Sprint (Son Düzlük!)
      const kickFactor = THREE.MathUtils.smoothstep(progress, 0.70, 0.92);
      const peakKick = 0.985 + closerProp * 0.145;
      tacticalMult = THREE.MathUtils.lerp(1.015, peakKick, kickFactor);
      if (closerProp >= 0.42 || h.runningStyle === 'Sprinter') {
        h.attackTriggered = true;
      }

      // Adrenaline duel boost for horses battling within 12 units of the leader in the final stretch
      const gapBehindLeader = currentMaxS - h.s;
      if (gapBehindLeader > 0.3 && gapBehindLeader < 12.0) {
        tacticalMult += 0.024 * kickFactor;
      }
    }

    // Check pack slipstream & overtaking clearance
    let draftBoost = 1.0;
    let passOffsetLat = 0;
    if (h.s > 16 && !h.finished) {
      for (let j = 0; j < states.length; j++) {
        if (i === j) continue;
        const other = states[j];
        const sAhead = other.s - h.s;
        const latDiff = Math.abs(other.lateral - h.lateral);
        // Slipstream draft when tucked behind another horse
        if (sAhead > 1.4 && sAhead < 6.8 && latDiff < 1.9) {
          draftBoost = 1.016;
          // If we are faster and blocked close ahead, swing cleanly to the outside lane
          if (sAhead < 4.5 && (h.baseAbility > other.baseAbility || progress > 0.65)) {
            passOffsetLat = Math.max(passOffsetLat, 1.95);
          }
        }
      }
    }

    // Organic stride wave + subtle mid-race surges
    const organicWave = 1 + Math.sin(elapsedRaceSec * h.surgeFreq + h.surgePhase) * 0.026;
    const targetSpeed = h.baseAbility * distancePaceScale * tacticalMult * draftBoost * organicWave;

    h.speed = THREE.MathUtils.damp(h.speed, targetSpeed, 5.4, clampedDt);
    h.s += h.speed * clampedDt;
    h.gallopPhase += h.speed * 0.62 * clampedDt;

    // Lateral steering: smoothly drift from starting gate toward tactical lane + passing clearance
    if (h.s > 20 && !h.finished) {
      let desiredLat = h.targetLateral + passOffsetLat;

      // On the home straight, closers drift outward to find clear running room
      if (progress > 0.65 && h.runningStyle === 'Sprinter') {
        desiredLat = Math.min(trackWidth - 1.8, Math.max(desiredLat, h.targetLateral + 2.2));
      }

      // Soft collision avoidance against nearby horses
      for (let j = 0; j < states.length; j++) {
        if (i === j) continue;
        const other = states[j];
        const ds = Math.abs(h.s - other.s);
        const dl = h.lateral - other.lateral;
        if (ds < 3.6 && Math.abs(dl) < 1.65) {
          const pushDir = dl >= 0 ? 1 : -1;
          desiredLat += pushDir * (1.75 - Math.abs(dl)) * 1.45;
        }
      }

      desiredLat = THREE.MathUtils.clamp(desiredLat, 1.2, trackWidth - 1.4);
      h.lateral = THREE.MathUtils.damp(h.lateral, desiredLat, 2.7, clampedDt);
    }

    // Lean angle into the far turn
    const frame = getTrackFrame(h.s, h.lateral);
    const targetLean = frame.curvature > 0 ? 0.16 : 0;
    h.leanAngle = THREE.MathUtils.damp(h.leanAngle, targetLean, 4.5, clampedDt);
  }

  // Rank horses dynamically (finished horses sorted by finishTimeMs, active sorted by s)
  const ranked = [...states].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
    }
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
      const lengths = gapSec * 6.72; // Matches ~19.5 u/s over 2.9u horse length
      h.marginLabel = formatRaceMargin(lengths);
    } else {
      const gapUnits = Math.max(0, leader.s - h.s);
      const lengths = gapUnits / 2.9;
      h.marginLabel = formatRaceMargin(lengths);
    }
  });

  const leaderProgress = THREE.MathUtils.clamp(leader.s / TRACK_FINISH_S, 0, 1);

  // Trigger Live Turkish TV Commentary Milestones
  if (!milestonesReached.has('start') && leaderProgress > 0.01) {
    milestonesReached.add('start');
    newCommentary = `Start verildi! ${leader.horse.startNumber} numaralı ${leader.horse.name} iyi çıkış yaptı!`;
  } else if (!milestonesReached.has('backstretch') && leaderProgress > 0.22) {
    milestonesReached.add('backstretch');
    const second = ranked[1];
    newCommentary = second
      ? `Karşı düzlük geçiliyor. ${leader.horse.startNumber} numara ${leader.horse.name} önde, hemen dışında ${second.horse.startNumber} numara ${second.horse.name} takipte!`
      : `${leader.horse.name} tempoyu belirleyen isim!`;
  } else if (!milestonesReached.has('turn') && leaderProgress > 0.44) {
    milestonesReached.add('turn');
    newCommentary = `Son viraja giriliyor! ${leader.horse.startNumber} numaralı ${leader.horse.name} liderliğini koruyor.`;
  } else if (!milestonesReached.has('straight') && leaderProgress > 0.62) {
    milestonesReached.add('straight');
    const closer = ranked.find((r) => r.rank >= 2 && r.rank <= 5 && r.runningStyle === 'Sprinter') || ranked[1];
    newCommentary = closer
      ? `Son viraj dönüldü, son düzlüğe çıkıldı! Dış kulvardan ${closer.horse.startNumber} numaralı ${closer.horse.name} atağa kalktı!`
      : `Son düzlükte heyecan dorukta!`;
  } else if (!milestonesReached.has('final200') && leaderProgress > 0.84) {
    milestonesReached.add('final200');
    const second = ranked[1];
    const closeFight = second && leader.s - second.s < 4.5;
    newCommentary = closeFight
      ? `Son 200 metre! ${leader.horse.name} ile ${second.horse.name} arasında nefes kesen birincilik mücadelesi!`
      : `Son 200 metre geçiliyor! ${leader.horse.startNumber} numaralı ${leader.horse.name} farkı korumaya çalışıyor!`;
  } else if (!milestonesReached.has('finish') && leader.finished) {
    milestonesReached.add('finish');
    const second = ranked[1];
    const isPhoto = second && second.finished && ((second.finishTimeMs || 0) - (leader.finishTimeMs || 0)) < 105;
    newCommentary = isPhoto
      ? `Müthiş foto finiş! ${leader.horse.startNumber} numaralı ${leader.horse.name} burun/baş farkıyla kazanıyor!`
      : `Koşu bitti! ${leader.horse.startNumber} numaralı ${leader.horse.name} (${leader.horse.jockey}) potoyu önde geçiyor!`;
  }

  return {
    leaderS: leader.s,
    leaderProgress,
    allFinished: states.every((h) => h.finished),
    newCommentary,
  };
}

function formatRaceMargin(lengths: number): string {
  if (lengths < 0.08) return 'Burun';
  if (lengths < 0.22) return 'Baş';
  if (lengths < 0.42) return 'Boyun';
  if (lengths < 0.65) return '1/2 Boy';
  if (lengths < 0.88) return '3/4 Boy';
  return `${lengths.toFixed(1)} Boy`;
}
