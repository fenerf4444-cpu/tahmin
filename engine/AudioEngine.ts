import {
  CameraMode,
  CommentaryEvent,
  DynamicWeatherEventType,
  HorseSimState,
  RaceResultSummary,
  StartGateState,
  SurfaceType,
  WeatherType,
} from '../types/game';
import { analyzeRacePerformance } from './AnalysisEngine';
import { getInMemoryGeminiApiKey } from '../services/sessionSecrets';

let sharedAudioContext: AudioContext | null = null;
let sharedSilentUnlocked = false;

export function acquireSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext && sharedAudioContext.state === 'closed') {
    sharedAudioContext = null;
    sharedSilentUnlocked = false;
  }
  if (!sharedAudioContext) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioContext = new AudioCtx({ latencyHint: 'interactive' });
  }
  return sharedAudioContext;
}

export function unlockSharedAudioContext(): AudioContext | null {
  const ctx = acquireSharedAudioContext();
  if (!ctx) return null;
  if (!sharedSilentUnlocked) {
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      sharedSilentUnlocked = true;
    } catch {
      // Safe fallback
    }
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * CrowdAtmosphere: Multi-layered procedural stadium crowd synthesis tuned for
 * mobile + desktop audio stability (pre-baked clap buffers, zero per-clap filter allocations,
 * lookahead scheduling to eliminate crackling).
 */
export class CrowdAtmosphere {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private clapBuffer: AudioBuffer | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private crowdLowGain: GainNode | null = null;
  private crowdLowFilter: BiquadFilterNode | null = null;
  private crowdCheerGain: GainNode | null = null;
  private crowdCheerFormantA: BiquadFilterNode | null = null;

  private lastApplauseTime = 0;
  private lastCheerBurstTime = 0;
  private lastCloseAccentTime = 0;
  private stretchTriggered = { m400: false, m200: false, m100: false };

  public init(
    ctx: AudioContext,
    sfxGain: AudioNode,
    noiseBuffer: AudioBuffer,
    clapBuffer: AudioBuffer
  ) {
    this.ctx = ctx;
    this.sfxGain = sfxGain as GainNode;
    this.noiseBuffer = noiseBuffer;
    this.clapBuffer = clapBuffer;
    this.resetMilestones();

    // Layer 1: Warm Grandstand Low Bed with Gentle Crowd Surge Swell
    const crowdLowSrc = ctx.createBufferSource();
    crowdLowSrc.buffer = noiseBuffer;
    crowdLowSrc.loop = true;
    const crowdLowFilter = ctx.createBiquadFilter();
    crowdLowFilter.type = 'lowpass';
    crowdLowFilter.frequency.value = 380;
    crowdLowFilter.Q.value = 0.72;
    this.crowdLowFilter = crowdLowFilter;

    this.crowdLowGain = ctx.createGain();
    this.crowdLowGain.gain.value = 0.062;
    crowdLowSrc.connect(crowdLowFilter);
    crowdLowFilter.connect(this.crowdLowGain);
    this.crowdLowGain.connect(sfxGain);
    crowdLowSrc.start(ctx.currentTime + 0.02);

    // Layer 2: Multi-Formant Vocal Cheer Bank with Dual Organic Stadium Swell LFOs
    const crowdCheerSrc = ctx.createBufferSource();
    crowdCheerSrc.buffer = noiseBuffer;
    crowdCheerSrc.loop = true;
    crowdCheerSrc.playbackRate.value = 0.98;

    const cheerFormantA = ctx.createBiquadFilter();
    cheerFormantA.type = 'bandpass';
    cheerFormantA.frequency.value = 760;
    cheerFormantA.Q.value = 1.05;
    this.crowdCheerFormantA = cheerFormantA;

    const cheerFormantB = ctx.createBiquadFilter();
    cheerFormantB.type = 'bandpass';
    cheerFormantB.frequency.value = 1480;
    cheerFormantB.Q.value = 1.35;

    const cheerShelf = ctx.createBiquadFilter();
    cheerShelf.type = 'lowpass';
    cheerShelf.frequency.value = 3400;

    const cheerLfo = ctx.createOscillator();
    cheerLfo.frequency.value = 0.24;
    const cheerLfoDepth = ctx.createGain();
    cheerLfoDepth.gain.value = 135;
    cheerLfo.connect(cheerLfoDepth);
    cheerLfoDepth.connect(cheerFormantA.frequency);
    cheerLfo.start(ctx.currentTime + 0.02);

    this.crowdCheerGain = ctx.createGain();
    this.crowdCheerGain.gain.value = 0.036;
    crowdCheerSrc.connect(cheerFormantA);
    crowdCheerSrc.connect(cheerFormantB);
    cheerFormantA.connect(cheerShelf);
    cheerFormantB.connect(cheerShelf);
    cheerShelf.connect(this.crowdCheerGain);
    this.crowdCheerGain.connect(sfxGain);
    crowdCheerSrc.start(ctx.currentTime + 0.02);
  }

  public resetMilestones() {
    this.stretchTriggered = { m400: false, m200: false, m100: false };
    this.lastApplauseTime = 0;
    this.lastCheerBurstTime = 0;
    this.lastCloseAccentTime = 0;
  }

  private playCloseCheerAccent(intensity: number, pan: number, crowdVolume: number, duckLevel: number) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.015;
    const dur = 0.38 + Math.random() * 0.28;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 1.12 + Math.random() * 0.24;

    // Layer 3: Close grandstand vocal excitement ("Wooo!" / bright rail cheer crest)
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const baseF = 1150 + Math.random() * 480;
    bp.frequency.setValueAtTime(baseF, t);
    bp.frequency.exponentialRampToValueAtTime(baseF * 1.38, t + dur * 0.42);
    bp.frequency.exponentialRampToValueAtTime(baseF * 0.85, t + dur);
    bp.Q.value = 3.2;

    const g = this.ctx.createGain();
    const peak = Math.min(0.11, 0.042 + intensity * 0.068) * crowdVolume * duckLevel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0003, peak), t + dur * 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let panner: StereoPannerNode | null = null;
    src.connect(bp);
    bp.connect(g);
    if (typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      g.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      g.connect(this.sfxGain);
    }

    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
      panner?.disconnect();
    };
    src.start(t, Math.random() * 1.5, dur + 0.04);
  }

  private playApplauseClap(intensity: number, pan: number, crowdVolume: number, duckLevel: number) {
    if (!this.ctx || !this.sfxGain || !this.clapBuffer) return;
    if (this.ctx.state !== 'running') return;
    const baseTime = this.ctx.currentTime + 0.015;
    // Diffused 2-3 person cluster prevents single dry synthetic clicks and sounds like stadium clapping
    const clusterCount = intensity > 0.65 ? 3 : 2;
    for (let c = 0; c < clusterCount; c++) {
      const t = baseTime + c * (0.028 + Math.random() * 0.024);
      const src = this.ctx.createBufferSource();
      src.buffer = this.clapBuffer;
      src.playbackRate.value = 0.84 + Math.random() * 0.36;

      const warmFilter = this.ctx.createBiquadFilter();
      warmFilter.type = 'bandpass';
      warmFilter.frequency.value = 1050 + Math.random() * 750;
      warmFilter.Q.value = 0.85;

      const g = this.ctx.createGain();
      const peak =
        Math.min(0.088, 0.034 + intensity * 0.052) *
        (c === 0 ? 1.0 : 0.72) *
        crowdVolume *
        duckLevel;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.086);

      let panner: StereoPannerNode | null = null;
      src.connect(warmFilter);
      warmFilter.connect(g);
      if (typeof this.ctx.createStereoPanner === 'function') {
        panner = this.ctx.createStereoPanner();
        panner.pan.value = Math.max(-0.9, Math.min(0.9, pan + (Math.random() - 0.5) * 0.45));
        g.connect(panner);
        panner.connect(this.sfxGain);
      } else {
        g.connect(this.sfxGain);
      }

      src.onended = () => {
        src.disconnect();
        warmFilter.disconnect();
        g.disconnect();
        panner?.disconnect();
      };
      src.start(t);
    }
  }

  public triggerRoarWave(intensity: number, durationSec: number, crowdVolume: number, duckLevel: number) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.014;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(580 + Math.random() * 200, t);
    formant.frequency.linearRampToValueAtTime(1140 + intensity * 380, t + durationSec * 0.35);
    formant.Q.value = 1.2;

    const g = this.ctx.createGain();
    const peak = (0.092 + intensity * 0.165) * crowdVolume * duckLevel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + durationSec * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0005, t + durationSec);

    src.connect(formant);
    formant.connect(g);
    g.connect(this.sfxGain);
    src.onended = () => {
      src.disconnect();
      formant.disconnect();
      g.disconnect();
    };

    src.start(t, Math.random() * 1.4, durationSec + 0.06);
  }

  public update(params: {
    remainingMeters: number;
    isSprinting: boolean;
    gapToClosestSec: number;
    crowdDensity: number;
    crowdVolume: number;
    duckLevel: number;
    muted: boolean;
    playerRank?: number;
    totalRunners?: number;
    isLeading?: boolean;
    isNeckAndNeck?: boolean;
    horsesAheadCount?: number;
    mix?: DynamicMixerOutput;
  }) {
    if (!this.ctx || !this.crowdLowGain || !this.crowdCheerGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const rank = params.playerRank ?? 1;
    const total = Math.max(2, params.totalRunners ?? 10);
    const isLeading = params.isLeading ?? rank === 1;
    const isNeckAndNeck = params.isNeckAndNeck ?? params.gapToClosestSec < 0.28;
    const chaseFactor = params.mix?.chaseFactor ?? (isLeading ? 0 : Math.min(1, (rank - 1) / Math.max(1, total - 2)));

    const inFinal400 = params.remainingMeters <= 410;
    const stretchFactor = params.mix?.stretchFactor ?? (inFinal400 ? Math.max(0, 1 - params.remainingMeters / 410) : 0);
    const battleFactor = isNeckAndNeck ? 0.44 : params.gapToClosestSec < 0.7 ? 0.30 : 0;

    // Position-reactive crowd EQ & roar contour (driven by SpatialAudioEngine.dynamicMixer)
    const roleLowMult =
      params.mix?.crowdLowMultiplier ??
      (isLeading ? 1.12 : 0.92 + (1 - chaseFactor) * 0.18 + stretchFactor * 0.24);
    const roleCheerMult =
      params.mix?.crowdCheerMultiplier ??
      (isLeading
        ? 1.18
        : params.isSprinting || stretchFactor > 0.2
          ? 1.06
          : Math.max(0.68, 0.96 - chaseFactor * 0.25));

    if (this.crowdLowFilter) {
      const targetLowHz =
        params.mix?.crowdLowFreqHz ??
        (isLeading ? 345 : 248 + (1 - chaseFactor) * 52 + stretchFactor * 60);
      this.crowdLowFilter.frequency.setTargetAtTime(targetLowHz, now, 0.22);
    }
    if (this.crowdCheerFormantA) {
      const targetCheerHz =
        params.mix?.crowdCheerFormantHz ??
        (isLeading
          ? 990 + stretchFactor * 140
          : 810 + (1 - chaseFactor) * 90 + stretchFactor * 170);
      this.crowdCheerFormantA.frequency.setTargetAtTime(targetCheerHz, now, 0.24);
    }

    const lowTarget =
      (0.068 * params.crowdDensity + stretchFactor * 0.25 * params.crowdDensity + battleFactor * 0.085) *
      roleLowMult *
      params.crowdVolume *
      params.duckLevel;
    const cheerTarget =
      (0.036 * params.crowdDensity +
        stretchFactor * 0.28 * params.crowdDensity +
        (params.isSprinting ? 0.075 : 0) +
        battleFactor * 0.085) *
      roleCheerMult *
      params.crowdVolume *
      params.duckLevel;

    this.crowdLowGain.gain.setTargetAtTime(lowTarget, now, 0.16);
    this.crowdCheerGain.gain.setTargetAtTime(cheerTarget, now, 0.15);

    if (params.muted || params.crowdVolume <= 0.05) return;

    if (params.remainingMeters <= 400 && !this.stretchTriggered.m400) {
      this.stretchTriggered.m400 = true;
      this.triggerRoarWave(0.75, 1.4, params.crowdVolume, params.duckLevel);
    }
    if (params.remainingMeters <= 200 && !this.stretchTriggered.m200) {
      this.stretchTriggered.m200 = true;
      this.triggerRoarWave(0.88, 1.6, params.crowdVolume, params.duckLevel);
    }
    if (params.remainingMeters <= 100 && !this.stretchTriggered.m100) {
      this.stretchTriggered.m100 = true;
      this.triggerRoarWave(0.98, 1.8, params.crowdVolume, params.duckLevel);
    }

    // Mobile-safe applause cadence: smooth stereo claps without CPU audio-thread underruns
    const excitement = Math.min(
      1,
      stretchFactor * 0.9 +
        (params.isSprinting ? 0.24 : 0) +
        (isLeading ? 0.14 : 0) +
        (params.gapToClosestSec < 0.45 ? 0.24 : 0)
    );
    if (inFinal400 || excitement > 0.36) {
      const clapInterval = Math.max(0.095, 0.26 - excitement * 0.14);
      if (now - this.lastApplauseTime >= clapInterval) {
        this.lastApplauseTime = now;
        this.playApplauseClap(
          excitement,
          (Math.random() - 0.5) * 1.6,
          params.crowdVolume,
          params.duckLevel
        );
      }
      const swellInterval = Math.max(0.75, 1.65 - excitement * 0.75);
      if (now - this.lastCheerBurstTime >= swellInterval) {
        this.lastCheerBurstTime = now;
        this.triggerRoarWave(excitement, 0.95, params.crowdVolume, params.duckLevel);
      }
      if ((params.remainingMeters <= 260 || isNeckAndNeck) && now - this.lastCloseAccentTime >= Math.max(0.65, 1.45 - excitement * 0.6)) {
        this.lastCloseAccentTime = now;
        this.playCloseCheerAccent(
          excitement,
          (Math.random() - 0.5) * 1.5,
          params.crowdVolume,
          params.duckLevel
        );
      }
    }
  }
}

export type GallopAudioLayer = 'normal_gallop' | 'power_gallop';

export interface DynamicMixerInput {
  playerRank: number;
  totalRunners: number;
  gapToLeaderMeters?: number;
  gapToClosestSec: number;
  remainingMeters: number;
  isSprinting: boolean;
  isNeckAndNeck?: boolean;
  horsesAheadCount?: number;
  speedKmh: number;
  isRacing?: boolean;
}

export interface DynamicMixerOutput {
  role: 'leading' | 'dueling' | 'chasing';
  stateLabelTr: 'Lider' | 'Takip' | 'Mücadele';
  chaseFactor: number;
  stretchFactor: number;
  crowdIntensity: number;
  crowdLowMultiplier: number;
  crowdCheerMultiplier: number;
  crowdLowFreqHz: number;
  crowdCheerFormantHz: number;
  jockeyUrgeMode: 'steady' | 'chase_urge' | 'sprint_drive';
  jockeyIntensity: number;
  jockeyUrgeGainScale: number;
  jockeyUrgeCooldownSec: number;
  hoofPackBoost: number;
  hoofClarityScale: number;
}

/**
 * Pure position-reactive race audio mixer computing grandstand crowd EQ/intensity,
 * pack hoof focus, and jockey encouragement cadence for Lider / Takip / Mücadele states.
 */
export function dynamicMixer(input: DynamicMixerInput): DynamicMixerOutput {
  const total = Math.max(2, input.totalRunners);
  const rank = Math.max(1, Math.min(total, input.playerRank));
  const isLeading = rank === 1;
  const isNeckAndNeck = input.isNeckAndNeck ?? input.gapToClosestSec < 0.28;
  const chaseFactor = isLeading ? 0 : Math.min(1, (rank - 1) / Math.max(1, total - 1));
  const stretchFactor =
    input.remainingMeters <= 420 ? Math.max(0, 1 - input.remainingMeters / 420) : 0;
  const gapLeaderNorm = Math.min(1, Math.max(0, (input.gapToLeaderMeters ?? 0) / 36));
  const horsesAhead = input.horsesAheadCount ?? (isLeading ? 0 : Math.min(5, rank - 1));
  const speedNorm = Math.max(0, Math.min(1, (input.speedKmh - 25) / 40));

  const role: DynamicMixerOutput['role'] = isNeckAndNeck
    ? 'dueling'
    : isLeading
      ? 'leading'
      : 'chasing';

  const stateLabelTr: DynamicMixerOutput['stateLabelTr'] =
    role === 'leading' ? 'Lider' : role === 'dueling' ? 'Mücadele' : 'Takip';

  let crowdLowMultiplier = 1.0;
  let crowdCheerMultiplier = 1.0;
  let crowdLowFreqHz = 300;
  let crowdCheerFormantHz = 920;
  let crowdIntensity = 0.45;

  if (role === 'dueling') {
    crowdLowMultiplier = 1.2 + stretchFactor * 0.24;
    crowdCheerMultiplier = 1.3 + stretchFactor * 0.18 + (input.isSprinting ? 0.06 : 0);
    crowdLowFreqHz = 330 + stretchFactor * 58;
    crowdCheerFormantHz = 1060 + stretchFactor * 180;
    crowdIntensity = Math.min(1, 0.72 + stretchFactor * 0.24 + (input.isSprinting ? 0.08 : 0));
  } else if (role === 'leading') {
    crowdLowMultiplier = 1.12 + stretchFactor * 0.16;
    crowdCheerMultiplier = 1.22 + stretchFactor * 0.2;
    crowdLowFreqHz = 348 + stretchFactor * 44;
    crowdCheerFormantHz = 1015 + stretchFactor * 165;
    crowdIntensity = Math.min(1, 0.58 + stretchFactor * 0.34 + speedNorm * 0.08);
  } else {
    // Trailing / chasing: deeper tension murmur in stands, swelling brightly on late surge
    crowdLowMultiplier =
      0.98 + (1 - chaseFactor) * 0.16 + stretchFactor * 0.26 + gapLeaderNorm * 0.08;
    crowdCheerMultiplier =
      input.isSprinting || stretchFactor > 0.24
        ? 1.1 + stretchFactor * 0.16
        : Math.max(0.7, 0.94 - chaseFactor * 0.22);
    crowdLowFreqHz = 240 + (1 - chaseFactor) * 55 + stretchFactor * 68;
    crowdCheerFormantHz = 790 + (1 - chaseFactor) * 95 + stretchFactor * 185;
    crowdIntensity = Math.min(
      1,
      0.34 + (1 - chaseFactor) * 0.2 + stretchFactor * 0.34 + (input.isSprinting ? 0.12 : 0)
    );
  }

  const inFinalStretch = input.remainingMeters <= 420;
  const jockeyUrgeMode: DynamicMixerOutput['jockeyUrgeMode'] =
    input.isSprinting || isNeckAndNeck || (inFinalStretch && rank <= 4)
      ? 'sprint_drive'
      : !isLeading || horsesAhead >= 1 || gapLeaderNorm > 0.12
        ? 'chase_urge'
        : 'steady';

  const jockeyIntensity =
    jockeyUrgeMode === 'sprint_drive'
      ? Math.min(1, 0.82 + stretchFactor * 0.18)
      : jockeyUrgeMode === 'chase_urge'
        ? Math.min(0.85, 0.5 + chaseFactor * 0.24 + stretchFactor * 0.14)
        : 0.28 + stretchFactor * 0.24;

  const jockeyUrgeGainScale =
    role === 'dueling'
      ? 1.24
      : role === 'chasing'
        ? Math.min(1.28, 1.05 + chaseFactor * 0.16 + (input.isSprinting ? 0.12 : 0))
        : input.isSprinting || inFinalStretch
          ? 1.08
          : 0.78;

  const jockeyUrgeCooldownSec =
    jockeyUrgeMode === 'sprint_drive'
      ? isNeckAndNeck
        ? 2.05
        : 2.38
      : jockeyUrgeMode === 'chase_urge'
        ? Math.max(2.95, 3.85 - chaseFactor * 0.75)
        : 5.85;

  const hoofPackBoost = isLeading ? 0.94 : Math.min(1.3, 1.04 + horsesAhead * 0.055);
  const hoofClarityScale = isLeading ? 1.14 : 0.95;

  return {
    role,
    stateLabelTr,
    chaseFactor,
    stretchFactor,
    crowdIntensity,
    crowdLowMultiplier,
    crowdCheerMultiplier,
    crowdLowFreqHz,
    crowdCheerFormantHz,
    jockeyUrgeMode,
    jockeyIntensity,
    jockeyUrgeGainScale,
    jockeyUrgeCooldownSec,
    hoofPackBoost,
    hoofClarityScale,
  };
}

/**
 * Procedural Web Audio spatial sound engine with isolated Voice & SFX buses,
 * pre-baked transient buffers, lookahead scheduling (zero crackles), and mobile throttling.
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxMasterGain: GainNode | null = null;
  private sfxLimiter: DynamicsCompressorNode | null = null;
  private voiceMasterGain: GainNode | null = null;
  private voiceBus: GainNode | null = null;

  // Layered SFX Sub-Buses
  private hoofBus: GainNode | null = null;
  private wetReverbSend: GainNode | null = null;
  private breathBus: GainNode | null = null;
  private jockeyBus: GainNode | null = null;
  private crowdBus: GainNode | null = null;
  private crowdWeatherFilter: BiquadFilterNode | null = null;

  // Continuous Breath + Pant + Snort Subsystem
  private breathLoopGain: GainNode | null = null;
  private breathLoopFilter: BiquadFilterNode | null = null;
  private breathLfoOsc: OscillatorNode | null = null;
  private breathLfoGain: GainNode | null = null;
  private nextSnortAtSec = 0;

  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private clapBuffer: AudioBuffer | null = null;
  private hoofShearBuffer: AudioBuffer | null = null;
  private hoofImpactBuffer: AudioBuffer | null = null;

  public readonly crowdAtmosphere = new CrowdAtmosphere();

  private masterVolume = 0.75;
  private crowdVolume = 0.72;
  private muted = false;
  private duckLevel = 1.0;

  // Polyphony guard prevents Android Chrome audio-thread buffer underruns ("cızırtı")
  private hoofWindowStartSec = 0;
  private hoofWindowCount = 0;
  private activeHoofVoices = 0;
  private readonly maxConcurrentHoofVoices = 8;

  // Dynamic Race-Position & Camera Audio Mixer state
  private raceMixRole: 'leading' | 'dueling' | 'chasing' = 'leading';
  private hoofPackBoost = 1.0;
  private hoofClarityScale = 1.0;
  private lastJockeyUrgeSec = 0;
  private lastSaddleCreakSec = 0;
  private currentCameraMode: CameraMode = 'follow';
  private useSpatialPanner = false;
  private commentarySpeaking = false;
  private pausedSilenced = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public ensureStarted(): AudioContext | null {
    const sharedCtx = unlockSharedAudioContext();
    if (!sharedCtx) return null;

    if (!this.ctx || this.ctx !== sharedCtx) {
      this.ctx = sharedCtx;

      // 1. Isolated SFX Master Bus (Hoof, Breath, Jockey, Crowd, Wind) -> Safety Limiter
      this.sfxMasterGain = this.ctx.createGain();
      this.sfxMasterGain.gain.value = this.muted || this.pausedSilenced ? 0 : this.masterVolume * 1.0;

      this.sfxLimiter = this.ctx.createDynamicsCompressor();
      this.sfxLimiter.threshold.value = -4;
      this.sfxLimiter.knee.value = 14;
      this.sfxLimiter.ratio.value = 3.5;
      this.sfxLimiter.attack.value = 0.004;
      this.sfxLimiter.release.value = 0.16;

      this.sfxMasterGain.connect(this.sfxLimiter);
      this.sfxLimiter.connect(this.ctx.destination);

      // 1b. Dedicated Sub-Buses
      this.hoofBus = this.ctx.createGain();
      this.hoofBus.gain.value = 1.0;
      this.hoofBus.connect(this.sfxMasterGain);

      // Subtle Wet Track Reflection Delay/Reverb Return for Rain/Wet Hooves
      this.wetReverbSend = this.ctx.createGain();
      this.wetReverbSend.gain.value = 0.24;
      const wetDelay = this.ctx.createDelay(0.25);
      wetDelay.delayTime.value = 0.068;
      const wetFilter = this.ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 1420;
      const wetFeedback = this.ctx.createGain();
      wetFeedback.gain.value = 0.22;
      this.wetReverbSend.connect(wetDelay);
      wetDelay.connect(wetFilter);
      wetFilter.connect(this.hoofBus);
      wetFilter.connect(wetFeedback);
      wetFeedback.connect(wetDelay);

      this.breathBus = this.ctx.createGain();
      this.breathBus.gain.value = 0.92;
      this.breathBus.connect(this.sfxMasterGain);

      this.jockeyBus = this.ctx.createGain();
      this.jockeyBus.gain.value = 0.96;
      this.jockeyBus.connect(this.sfxMasterGain);

      this.crowdWeatherFilter = this.ctx.createBiquadFilter();
      this.crowdWeatherFilter.type = 'lowpass';
      this.crowdWeatherFilter.frequency.value = 14000;
      this.crowdBus = this.ctx.createGain();
      this.crowdBus.gain.value = 1.0;
      this.crowdBus.connect(this.crowdWeatherFilter);
      this.crowdWeatherFilter.connect(this.sfxMasterGain);

      // 2. Isolated Broadcast Studio Voice Bus (Never squashed or crackled by SFX peaks!)
      this.voiceMasterGain = this.ctx.createGain();
      this.voiceMasterGain.gain.value =
        this.muted || this.pausedSilenced ? 0 : Math.min(1.0, this.masterVolume * 1.15);
      this.voiceMasterGain.connect(this.ctx.destination);

      this.voiceBus = this.ctx.createGain();
      this.voiceBus.gain.value = 0.96;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;

      const warmth = this.ctx.createBiquadFilter();
      warmth.type = 'peaking';
      warmth.frequency.value = 185;
      warmth.Q.value = 1.0;
      warmth.gain.value = 2.0;

      const presence = this.ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2600;
      presence.Q.value = 1.05;
      presence.gain.value = 2.2;

      const voiceComp = this.ctx.createDynamicsCompressor();
      voiceComp.threshold.value = -14;
      voiceComp.knee.value = 12;
      voiceComp.ratio.value = 3.0;
      voiceComp.attack.value = 0.008;
      voiceComp.release.value = 0.16;

      this.voiceBus.connect(hp);
      hp.connect(warmth);
      warmth.connect(presence);
      presence.connect(voiceComp);
      voiceComp.connect(this.voiceMasterGain);

      // 3. Build 3-second Seamless Pink Noise Buffer
      const sr = this.ctx.sampleRate;
      const len = sr * 3;
      const fadeSamples = Math.min(2048, Math.floor(sr * 0.05));
      const rawLen = len + fadeSamples;
      const raw = new Float32Array(rawLen);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < rawLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        raw[i] = Math.max(-0.55, Math.min(0.55, (b0 + b1 + b2 + white * 0.1848) * 0.15));
      }

      this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = raw[i];
      }
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        data[i] = raw[i] * Math.sin(t * Math.PI * 0.5) + raw[len + i] * Math.cos(t * Math.PI * 0.5);
      }

      // 4. Pre-baked Applause Clap & Hoof Turf-Shear Buffers (zero dynamic edge pops)
      const clapLen = Math.floor(sr * 0.08);
      this.clapBuffer = this.ctx.createBuffer(1, clapLen, sr);
      const clapData = this.clapBuffer.getChannelData(0);
      let prevC = 0;
      for (let i = 0; i < clapLen; i++) {
        const t = i / clapLen;
        const env = Math.sin(Math.min(1, t / 0.12) * Math.PI * 0.5) * Math.pow(1 - t, 2.2);
        const w = Math.random() * 2 - 1;
        prevC = prevC * 0.48 + w * 0.52;
        clapData[i] = (w - prevC * 0.65) * env * 0.65;
      }

      const shearLen = Math.floor(sr * 0.095);
      this.hoofShearBuffer = this.ctx.createBuffer(1, shearLen, sr);
      const shearData = this.hoofShearBuffer.getChannelData(0);
      let prevS = 0;
      for (let i = 0; i < shearLen; i++) {
        const t = i / shearLen;
        const attack = t < 0.10 ? 0.5 - 0.5 * Math.cos((t / 0.10) * Math.PI) : 1;
        const decay = Math.pow(1 - t, 2.1);
        const w = Math.random() * 2 - 1;
        prevS = prevS * 0.80 + w * 0.20;
        shearData[i] = prevS * attack * decay * 0.68;
      }

      const impactLen = Math.floor(sr * 0.042);
      this.hoofImpactBuffer = this.ctx.createBuffer(1, impactLen, sr);
      const impactData = this.hoofImpactBuffer.getChannelData(0);
      let prevImp = 0;
      for (let i = 0; i < impactLen; i++) {
        const t = i / impactLen;
        const env = Math.sin(Math.min(1, t / 0.08) * Math.PI * 0.5) * Math.pow(1 - t, 3.0);
        const bodyWave = Math.sin(t * Math.PI * 2 * 3.1) * 0.55 + Math.sin(t * Math.PI * 2 * 6.4) * 0.24;
        const w = Math.random() * 2 - 1;
        prevImp = prevImp * 0.82 + w * 0.18;
        impactData[i] = (bodyWave * 0.65 + prevImp * 0.35) * env * 0.72;
      }

      // Initialize CrowdAtmosphere Subsystem on crowdBus
      this.crowdAtmosphere.init(this.ctx, this.crowdBus, this.noiseBuffer, this.clapBuffer);

      // Continuous Rhythmic Equine Breath & Pant Loop on breathBus
      const breathSrc = this.ctx.createBufferSource();
      breathSrc.buffer = this.noiseBuffer;
      breathSrc.loop = true;
      breathSrc.playbackRate.value = 0.88;
      this.breathLoopFilter = this.ctx.createBiquadFilter();
      this.breathLoopFilter.type = 'bandpass';
      this.breathLoopFilter.frequency.value = 440;
      this.breathLoopFilter.Q.value = 1.75;
      this.breathLoopGain = this.ctx.createGain();
      this.breathLoopGain.gain.value = 0.0001;
      this.breathLfoOsc = this.ctx.createOscillator();
      this.breathLfoOsc.frequency.value = 1.45;
      this.breathLfoGain = this.ctx.createGain();
      this.breathLfoGain.gain.value = 0.0;
      this.breathLfoOsc.connect(this.breathLfoGain);
      this.breathLfoGain.connect(this.breathLoopGain.gain);
      breathSrc.connect(this.breathLoopFilter);
      this.breathLoopFilter.connect(this.breathLoopGain);
      this.breathLoopGain.connect(this.breathBus);
      breathSrc.start(this.ctx.currentTime + 0.02);
      this.breathLfoOsc.start(this.ctx.currentTime + 0.02);
      this.nextSnortAtSec = this.ctx.currentTime + 4.5 + Math.random() * 3.5;

      // Continuous Wind Rush Loop
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 400;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.008;
      windSrc.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.sfxMasterGain);
      windSrc.start(this.ctx.currentTime + 0.02);
      this.lastJockeyUrgeSec = this.ctx.currentTime - 1.2;
      this.lastSaddleCreakSec = this.ctx.currentTime - 1.0;
    }

    this.pausedSilenced = false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    if (this.sfxMasterGain) {
      this.sfxMasterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume * 1.0, now, 0.03);
    }
    if (this.voiceMasterGain) {
      this.voiceMasterGain.gain.setTargetAtTime(
        this.muted ? 0 : Math.min(1.0, this.masterVolume * 1.15),
        now,
        0.03
      );
    }
    return this.ctx;
  }

  public getVoiceOutput(): { ctx: AudioContext; destination: AudioNode } | null {
    const ctx = this.ensureStarted();
    if (!ctx || !this.voiceBus) return null;
    return { ctx, destination: this.voiceBus };
  }

  public setVolumes(master: number, crowd: number, muted: boolean) {
    this.masterVolume = master;
    this.crowdVolume = crowd;
    this.muted = muted;
    this.pausedSilenced = false;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.sfxMasterGain) {
        this.sfxMasterGain.gain.setTargetAtTime(muted ? 0 : master * 1.0, now, 0.04);
      }
      if (this.voiceMasterGain) {
        this.voiceMasterGain.gain.setTargetAtTime(
          muted ? 0 : Math.min(1.0, master * 1.15),
          now,
          0.04
        );
      }
    }
  }

  public setCommentaryDucking(active: boolean) {
    this.commentarySpeaking = active;
    this.duckLevel = active ? 0.68 : 1.0;
  }

  /**
   * Dynamic race-position audio mixer: computes continuous grandstand murmur/cheer balance,
   * resonant frequency contours, hoof pack focus, and jockey vocal urge intensity/cadence
   * from current leaderboard standing (Lider / Takip / Mücadele).
   */
  public dynamicMixer(input: DynamicMixerInput): DynamicMixerOutput {
    return dynamicMixer(input);
  }

  public updateListener(
    pos: { x: number; y: number; z: number },
    forward: { x: number; y: number; z: number },
    cameraMode: CameraMode = 'follow'
  ) {
    this.currentCameraMode = cameraMode;
    this.useSpatialPanner = cameraMode === 'drone' || cameraMode === 'tv';
    if (!this.ctx || this.ctx.state !== 'running') return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(pos.x, now);
      listener.positionY.setValueAtTime(pos.y, now);
      listener.positionZ.setValueAtTime(pos.z, now);
      listener.forwardX.setValueAtTime(forward.x, now);
      listener.forwardY.setValueAtTime(forward.y, now);
      listener.forwardZ.setValueAtTime(forward.z, now);
      listener.upX.setValueAtTime(0, now);
      listener.upY.setValueAtTime(1, now);
      listener.upZ.setValueAtTime(0, now);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(pos.x, pos.y, pos.z);
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  public updateAtmosphere(params: {
    playerSpeedKmh: number;
    isSprinting: boolean;
    remainingMeters: number;
    gapToClosestSec: number;
    gapToLeaderMeters?: number;
    weather: WeatherType;
    crowdDensity: number;
    drizzleIntensity?: number;
    playerRank?: number;
    totalRunners?: number;
    isLeading?: boolean;
    horsesAheadCount?: number;
    isNeckAndNeck?: boolean;
    isRacing?: boolean;
    stamina?: number;
    cameraMode?: CameraMode;
  }) {
    if (!this.ctx || !this.windGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (params.cameraMode) {
      this.currentCameraMode = params.cameraMode;
      this.useSpatialPanner = params.cameraMode === 'drone' || params.cameraMode === 'tv';
    }

    const rank = params.playerRank ?? 1;
    const totalRunners = params.totalRunners ?? 10;
    const isLeading = params.isLeading ?? rank === 1;
    const isNeckAndNeck = params.isNeckAndNeck ?? params.gapToClosestSec < 0.28;
    const horsesAhead = params.horsesAheadCount ?? (isLeading ? 0 : Math.min(5, rank - 1));

    const mix = this.dynamicMixer({
      playerRank: rank,
      totalRunners,
      gapToLeaderMeters: params.gapToLeaderMeters,
      gapToClosestSec: params.gapToClosestSec,
      remainingMeters: params.remainingMeters,
      isSprinting: params.isSprinting,
      isNeckAndNeck,
      horsesAheadCount: horsesAhead,
      speedKmh: params.playerSpeedKmh,
      isRacing: params.isRacing,
    });

    // Apply dynamic stem mixer role
    this.raceMixRole = mix.role;
    this.hoofPackBoost = mix.hoofPackBoost;
    this.hoofClarityScale = mix.hoofClarityScale;

    this.crowdAtmosphere.update({
      remainingMeters: params.remainingMeters,
      isSprinting: params.isSprinting,
      gapToClosestSec: params.gapToClosestSec,
      crowdDensity: params.crowdDensity,
      crowdVolume: this.crowdVolume,
      duckLevel: this.duckLevel,
      muted: this.muted,
      playerRank: rank,
      totalRunners,
      isLeading,
      isNeckAndNeck,
      horsesAheadCount: horsesAhead,
      mix,
    });

    // Weather air-absorption attenuation on crowd (fog & rain soften high grandstand frequencies)
    if (this.crowdWeatherFilter) {
      const drizzle = params.drizzleIntensity ?? 0;
      let cutoff = 14000;
      if (params.weather === 'heavy_rain' || drizzle > 0.55) {
        cutoff = 3400;
      } else if (params.weather === 'light_rain' || drizzle > 0.12) {
        cutoff = 4800;
      } else if (params.weather === 'foggy' || params.weather === 'overcast') {
        cutoff = 6500;
      }
      this.crowdWeatherFilter.frequency.setTargetAtTime(cutoff, now, 0.35);
    }

    const speedFactor = Math.max(0, Math.min(1, (params.playerSpeedKmh - 20) / 45));
    const camWindScale =
      this.currentCameraMode === 'jockey'
        ? 1.25
        : this.currentCameraMode === 'drone' || this.currentCameraMode === 'tv'
          ? 0.65
          : 1.0;
    const windLevel =
      (0.018 + speedFactor * 0.075 + (params.isSprinting ? 0.075 : 0)) *
      camWindScale *
      this.duckLevel;
    this.windGain.gain.setTargetAtTime(windLevel, now, 0.14);

    // Jockey sub-bus balance by camera proximity
    if (this.jockeyBus) {
      const camJockeyScale =
        this.currentCameraMode === 'jockey'
          ? 1.08
          : this.currentCameraMode === 'follow'
            ? 0.96
            : this.currentCameraMode === 'drone' || this.currentCameraMode === 'tv'
              ? 0.55
              : 0.78;
      this.jockeyBus.gain.setTargetAtTime(camJockeyScale, now, 0.15);
    }

    // Continuous Rhythmic Equine Breath + Pant + Natural Random Snort (Secretariat-style proximity layer)
    if (this.breathLoopGain && this.breathLoopFilter && this.breathLfoOsc && this.breathLfoGain) {
      const stamina = params.stamina ?? 80;
      const fatigueFactor = stamina < 42 ? Math.min(1, (42 - stamina) / 42) : 0;
      const effort = Math.max(
        0,
        Math.min(1, speedFactor * 0.62 + (params.isSprinting ? 0.36 : 0) + fatigueFactor * 0.22)
      );
      const camBreathScale =
        !(params.isRacing ?? true) && params.playerSpeedKmh < 10
          ? 0.06
          : this.currentCameraMode === 'jockey'
            ? 1.28
            : this.currentCameraMode === 'follow'
              ? 0.88
              : this.currentCameraMode === 'sprint' || this.currentCameraMode === 'orbit360'
                ? 0.52
                : 0.18;
      const baseBreath =
        params.playerSpeedKmh > 12
          ? (0.014 + effort * 0.072 + (params.isSprinting ? 0.032 : 0)) * camBreathScale * this.duckLevel
          : 0.0001;
      const lfoDepth = params.playerSpeedKmh > 12 ? baseBreath * (0.45 - fatigueFactor * 0.15) : 0;
      const breathHz = Math.max(1.0, 1.35 + speedFactor * 1.25 + (params.isSprinting ? 0.45 : 0) - fatigueFactor * 0.35);
      const formantHz = Math.max(280, 420 + effort * 260 - fatigueFactor * 95);

      this.breathLoopGain.gain.setTargetAtTime(baseBreath, now, 0.15);
      this.breathLfoGain.gain.setTargetAtTime(lfoDepth, now, 0.15);
      this.breathLfoOsc.frequency.setTargetAtTime(breathHz, now, 0.18);
      this.breathLoopFilter.frequency.setTargetAtTime(formantHz, now, 0.18);

      if (
        (params.isRacing ?? true) &&
        !this.muted &&
        !this.pausedSilenced &&
        params.playerSpeedKmh > 22 &&
        camBreathScale >= 0.4 &&
        now >= this.nextSnortAtSec
      ) {
        this.nextSnortAtSec = now + 4.2 + Math.random() * 3.8;
        this.playHorseSnort(effort, (Math.random() - 0.5) * 0.24);
      }
    }

    // Dynamic Jockey Vocal Urges & Encouragement stem based on position & race phase
    if ((params.isRacing ?? true) && !this.muted && !this.pausedSilenced && params.playerSpeedKmh > 28) {
      if (now - this.lastJockeyUrgeSec >= mix.jockeyUrgeCooldownSec) {
        this.lastJockeyUrgeSec = now;
        this.playJockeyUrgeCue(mix.jockeyUrgeMode, mix.jockeyUrgeGainScale);
      }
    }
  }

  /**
   * Procedural Jockey Encouragement / Urge Cue ("Hadi!", "Haydi!", rhythmic drive):
   * Dual-formant vowel contour (/a/ -> /i/) + soft breath articulation, ducked cleanly under AI spiker.
   */
  public playJockeyUrgeCue(
    mode: 'steady' | 'chase_urge' | 'sprint_drive',
    gainScale = 1.0
  ) {
    const outBus = this.jockeyBus ?? this.sfxMasterGain;
    if (!this.ctx || !outBus || !this.noiseBuffer || this.muted || this.pausedSilenced) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const t = now + 0.014;
    const duckMult = this.commentarySpeaking ? 0.42 : 0.96;
    const burstCount = mode === 'sprint_drive' ? 2 : 1;

    for (let b = 0; b < burstCount; b++) {
      const bt = t + b * 0.165;
      const dur = mode === 'steady' ? 0.13 : mode === 'chase_urge' ? 0.15 : 0.165;
      const basePitch =
        mode === 'sprint_drive'
          ? 198 + b * 26 + Math.random() * 12
          : mode === 'chase_urge'
            ? 172 + Math.random() * 12
            : 142 + Math.random() * 10;

      // Glottal dual-formant vowel urge (F1 + F2 warm masculine projection sweeping /a/ -> /i/)
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(basePitch, bt);
      osc.frequency.linearRampToValueAtTime(
        basePitch * (mode === 'sprint_drive' ? 1.26 : mode === 'chase_urge' ? 1.16 : 0.98),
        bt + dur * 0.55
      );
      osc.frequency.exponentialRampToValueAtTime(basePitch * 0.85, bt + dur);

      const formantA = this.ctx.createBiquadFilter();
      formantA.type = 'bandpass';
      formantA.frequency.setValueAtTime(mode === 'sprint_drive' ? 920 : 790, bt);
      formantA.frequency.linearRampToValueAtTime(mode === 'sprint_drive' ? 1280 : 980, bt + dur * 0.62);
      formantA.Q.value = 3.2;

      const formantB = this.ctx.createBiquadFilter();
      formantB.type = 'bandpass';
      formantB.frequency.setValueAtTime(mode === 'sprint_drive' ? 1680 : 1480, bt);
      formantB.frequency.linearRampToValueAtTime(mode === 'sprint_drive' ? 2180 : 1850, bt + dur * 0.65);
      formantB.Q.value = 3.6;

      const vGain = this.ctx.createGain();
      const peak =
        (mode === 'sprint_drive' ? 0.128 : mode === 'chase_urge' ? 0.102 : 0.064) *
        Math.max(0.45, Math.min(1.45, gainScale)) *
        duckMult *
        this.duckLevel;
      vGain.gain.setValueAtTime(0.0001, bt);
      vGain.gain.linearRampToValueAtTime(Math.max(0.0005, peak), bt + 0.016);
      vGain.gain.exponentialRampToValueAtTime(0.0001, bt + dur);

      let panner: StereoPannerNode | null = null;
      osc.connect(formantA);
      osc.connect(formantB);
      formantA.connect(vGain);
      formantB.connect(vGain);
      if (typeof this.ctx.createStereoPanner === 'function') {
        panner = this.ctx.createStereoPanner();
        panner.pan.value = b === 0 ? -0.05 : 0.07;
        vGain.connect(panner);
        panner.connect(outBus);
      } else {
        vGain.connect(outBus);
      }

      osc.onended = () => {
        osc.disconnect();
        formantA.disconnect();
        formantB.disconnect();
        vGain.disconnect();
        panner?.disconnect();
      };
      osc.start(bt);
      osc.stop(bt + dur + 0.02);

      // Breath / urgent consonant air puff ("H-" onset)
      const breathSrc = this.ctx.createBufferSource();
      breathSrc.buffer = this.noiseBuffer;
      const breathFilter = this.ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.value = mode === 'sprint_drive' ? 2050 : 1620;
      breathFilter.Q.value = 1.65;
      const breathGain = this.ctx.createGain();
      breathGain.gain.setValueAtTime(0.0001, bt);
      breathGain.gain.linearRampToValueAtTime(peak * 0.44, bt + 0.012);
      breathGain.gain.exponentialRampToValueAtTime(0.0001, bt + dur * 0.68);
      breathSrc.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(outBus);
      breathSrc.onended = () => {
        breathSrc.disconnect();
        breathFilter.disconnect();
        breathGain.disconnect();
      };
      breathSrc.start(bt, Math.random() * 1.1, dur * 0.75);
    }
  }

  public playHoofbeat(
    surface: SurfaceType,
    isWet: boolean,
    pan: number,
    gainScale: number,
    speedKmh = 52,
    inFinalStretch = false,
    isSprinting = false,
    beatIdx = 0,
    spatialPos?: { x: number; y: number; z: number }
  ) {
    const hoofDest = this.hoofBus ?? this.sfxMasterGain;
    if (!this.ctx || !hoofDest || !this.hoofShearBuffer || this.muted || this.pausedSilenced) return;
    if (this.ctx.state !== 'running') return;

    // Hard voice-pool budget + rapid burst throttle prevents Android Chrome crackles
    if (this.activeHoofVoices >= this.maxConcurrentHoofVoices && gainScale < 0.75) return;
    const now = this.ctx.currentTime;
    if (now - this.hoofWindowStartSec > 0.028) {
      this.hoofWindowStartSec = now;
      this.hoofWindowCount = 0;
    }
    const maxPackVoices = this.raceMixRole === 'chasing' ? 3 : 2;
    if (this.hoofWindowCount >= maxPackVoices && gainScale < 0.70) return;
    if (this.hoofWindowCount >= 4) return;
    this.hoofWindowCount += 1;

    const t = now + 0.012 + Math.random() * 0.004;
    const layer: GallopAudioLayer =
      inFinalStretch || isSprinting || speedKmh >= 58 ? 'power_gallop' : 'normal_gallop';
    const powerBlend =
      layer === 'power_gallop'
        ? Math.min(
            1,
            (inFinalStretch ? 0.55 : 0) +
              (isSprinting ? 0.45 : 0) +
              Math.max(0, (speedKmh - 54) / 11) * 0.5
          )
        : 0;

    // Speed-reactive pitch progression (+0.92 .. +1.22) layered onto Muybridge 4-beat gallop cadence
    const speedPitch = 0.92 + Math.max(0, Math.min(1, (speedKmh - 24) / 42)) * 0.24;
    const beatPitchMult = [0.87, 0.96, 1.05, 1.13][Math.max(0, Math.min(3, beatIdx))];
    const beatWeightMult = beatIdx === 3 ? 1.16 : beatIdx === 0 ? 1.06 : beatIdx === 2 ? 0.98 : 0.89;
    const isPlayerApprox = gainScale >= 0.85 && Math.abs(pan) < 0.16;
    const stemGainMult = isPlayerApprox ? this.hoofClarityScale : this.hoofPackBoost;
    const clampedGain = Math.min(
      1.16,
      gainScale * stemGainMult * beatWeightMult * (0.86 + powerBlend * 0.26)
    );

    let spatialPanner: PannerNode | null = null;
    let stereoPanner: StereoPannerNode | null = null;
    if (
      spatialPos &&
      this.useSpatialPanner &&
      typeof this.ctx.createPanner === 'function'
    ) {
      spatialPanner = this.ctx.createPanner();
      spatialPanner.panningModel = 'equalpower';
      spatialPanner.distanceModel = 'inverse';
      spatialPanner.refDistance = 5.5;
      spatialPanner.maxDistance = 68;
      spatialPanner.rolloffFactor = 1.4;
      if (spatialPanner.positionX) {
        spatialPanner.positionX.setValueAtTime(spatialPos.x, t);
        spatialPanner.positionY.setValueAtTime(spatialPos.y, t);
        spatialPanner.positionZ.setValueAtTime(spatialPos.z, t);
      } else if (typeof spatialPanner.setPosition === 'function') {
        spatialPanner.setPosition(spatialPos.x, spatialPos.y, spatialPos.z);
      }
      spatialPanner.connect(hoofDest);
    } else if (typeof this.ctx.createStereoPanner === 'function') {
      stereoPanner = this.ctx.createStereoPanner();
      stereoPanner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      stereoPanner.connect(hoofDest);
    }
    const busOut: AudioNode = spatialPanner ?? stereoPanner ?? hoofDest;

    this.activeHoofVoices += 1;

    // Layer 1: Grounded Earth / Turf Chest Thud (zero step discontinuity)
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    const surfaceBaseFreq = surface === 'turf' ? 84 : surface === 'dirt' ? 112 : 102;
    const freq = surfaceBaseFreq * beatPitchMult * (0.94 + Math.random() * 0.12) * (0.94 + speedPitch * 0.08);
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(surface === 'turf' ? 31 : 36, t + 0.076);

    const thudVol = Math.max(0.002, (0.26 + powerBlend * 0.10) * clampedGain * this.duckLevel);
    oscGain.gain.setValueAtTime(0.0001, t);
    oscGain.gain.linearRampToValueAtTime(thudVol, t + 0.005);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
    osc.connect(oscGain);
    oscGain.connect(busOut);
    osc.onended = () => {
      osc.disconnect();
      oscGain.disconnect();
    };
    osc.start(t);
    osc.stop(t + 0.10);

    // Layer 1b: Pre-baked Organic Hoof-Cup Body Impact (soft 4ms attack prevents pops)
    if (this.hoofImpactBuffer) {
      const imp = this.ctx.createBufferSource();
      imp.buffer = this.hoofImpactBuffer;
      imp.playbackRate.value =
        (surface === 'dirt' ? 1.12 : surface === 'turf' ? 0.90 : 1.0) *
        beatPitchMult *
        (0.92 + (speedPitch - 0.92) * 0.65);
      const impFilter = this.ctx.createBiquadFilter();
      impFilter.type = isWet ? 'lowpass' : surface === 'synthetic' ? 'bandpass' : 'lowpass';
      impFilter.frequency.value = isWet
        ? 1850
        : surface === 'dirt'
          ? 1560
          : surface === 'turf'
            ? 980
            : 1240;
      impFilter.Q.value = surface === 'synthetic' && !isWet ? 0.85 : 0.72;
      const impGain = this.ctx.createGain();
      const impVol = Math.max(0.002, (0.27 + powerBlend * 0.09) * clampedGain * this.duckLevel);
      impGain.gain.setValueAtTime(0.0001, t);
      impGain.gain.linearRampToValueAtTime(impVol, t + 0.004);
      impGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
      imp.connect(impFilter);
      impFilter.connect(impGain);
      impGain.connect(busOut);
      imp.onended = () => {
        imp.disconnect();
        impFilter.disconnect();
        impGain.disconnect();
      };
      imp.start(t);
    }

    // Layer 2: Power Gallop Sub-Bass Earth Impact (Final Stretch / High Speed)
    if (powerBlend > 0.18 && clampedGain >= 0.45) {
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(56 * beatPitchMult, t);
      subOsc.frequency.exponentialRampToValueAtTime(26, t + 0.086);
      const subVol = Math.max(0.002, 0.18 * powerBlend * clampedGain * this.duckLevel);
      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(subVol, t + 0.006);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      subOsc.connect(subGain);
      subGain.connect(busOut);
      subOsc.onended = () => {
        subOsc.disconnect();
        subGain.disconnect();
      };
      subOsc.start(t);
      subOsc.stop(t + 0.105);
    }

    // Layer 3: Filtered Surface Turf Shear / Dirt Loam Spray / Wet Puddle Splash + Wet Reverb Send
    const grit = this.ctx.createBufferSource();
    grit.buffer = this.hoofShearBuffer;
    grit.playbackRate.value =
      (surface === 'dirt' ? 1.08 : isWet ? 1.18 : 0.90) *
      (0.95 + beatIdx * 0.035) *
      (0.94 + Math.random() * 0.12);
    const gritFilter = this.ctx.createBiquadFilter();
    gritFilter.type = isWet ? 'lowpass' : surface === 'dirt' ? 'bandpass' : 'lowpass';
    gritFilter.frequency.value = isWet ? 1800 : surface === 'dirt' ? 1380 : 980;
    gritFilter.Q.value = isWet ? 0.85 : 0.65;
    const gritGain = this.ctx.createGain();
    const gritVol = Math.max(
      0.002,
      (isWet ? 0.16 : surface === 'dirt' ? 0.145 : 0.12) *
        (1 + powerBlend * 0.30) *
        clampedGain *
        this.duckLevel
    );
    gritGain.gain.setValueAtTime(0.0001, t);
    gritGain.gain.linearRampToValueAtTime(gritVol, t + 0.005);
    gritGain.gain.exponentialRampToValueAtTime(0.0001, t + (isWet ? 0.12 : 0.098));
    grit.connect(gritFilter);
    gritFilter.connect(gritGain);
    gritGain.connect(busOut);
    if (isWet && this.wetReverbSend && clampedGain >= 0.4) {
      gritGain.connect(this.wetReverbSend);
    }
    grit.onended = () => {
      this.activeHoofVoices = Math.max(0, this.activeHoofVoices - 1);
      grit.disconnect();
      gritFilter.disconnect();
      gritGain.disconnect();
      spatialPanner?.disconnect();
      stereoPanner?.disconnect();
    };
    grit.start(t);
  }

  /**
   * Stride-synced equine nostril breath exhale/snort ("pff-hhh") during high-speed gallop or sprint.
   */
  public playHorseBreath(effort: number, pan = 0) {
    const outBus = this.breathBus ?? this.sfxMasterGain;
    if (!this.ctx || !outBus || !this.noiseBuffer || this.muted || this.pausedSilenced) return;
    if (this.ctx.state !== 'running') return;
    const e = Math.max(0.15, Math.min(1.0, effort));
    const t = this.ctx.currentTime + 0.01;
    const dur = 0.13 + e * 0.05;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(480 + e * 220, t);
    bp.frequency.exponentialRampToValueAtTime(290, t + dur);
    bp.Q.value = 1.9;

    const g = this.ctx.createGain();
    const peak = (0.048 + e * 0.052) * this.duckLevel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let panner: StereoPannerNode | null = null;
    src.connect(bp);
    bp.connect(g);
    if (typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.5, Math.min(0.5, pan));
      g.connect(panner);
      panner.connect(outBus);
    } else {
      g.connect(outBus);
    }
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
      panner?.disconnect();
    };
    src.start(t, Math.random() * 1.2, dur + 0.02);
  }

  /**
   * Organic equine nostril flutter/snort fired randomly every 4-8s or on explosive sprint surge.
   */
  public playHorseSnort(effort = 0.7, pan = 0) {
    const outBus = this.breathBus ?? this.sfxMasterGain;
    if (!this.ctx || !outBus || !this.noiseBuffer || this.muted || this.pausedSilenced) return;
    if (this.ctx.state !== 'running') return;

    const e = Math.max(0.25, Math.min(1.0, effort));
    const t = this.ctx.currentTime + 0.012;
    const dur = 0.24 + e * 0.08;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const nasal = this.ctx.createBiquadFilter();
    nasal.type = 'bandpass';
    nasal.frequency.setValueAtTime(340 + e * 140, t);
    nasal.frequency.exponentialRampToValueAtTime(520 + e * 120, t + dur * 0.4);
    nasal.frequency.exponentialRampToValueAtTime(270, t + dur);
    nasal.Q.value = 3.1;

    const flutterOsc = this.ctx.createOscillator();
    flutterOsc.frequency.value = 24;
    const flutterDepth = this.ctx.createGain();
    flutterDepth.gain.value = 0.028 * e * this.duckLevel;

    const g = this.ctx.createGain();
    const peak = (0.068 + e * 0.062) * this.duckLevel;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    flutterOsc.connect(flutterDepth);
    flutterDepth.connect(g.gain);

    let panner: StereoPannerNode | null = null;
    src.connect(nasal);
    nasal.connect(g);
    if (typeof this.ctx.createStereoPanner === 'function') {
      panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.5, Math.min(0.5, pan));
      g.connect(panner);
      panner.connect(outBus);
    } else {
      g.connect(outBus);
    }
    src.onended = () => {
      src.disconnect();
      nasal.disconnect();
      g.disconnect();
      flutterDepth.disconnect();
      panner?.disconnect();
    };
    flutterOsc.start(t);
    flutterOsc.stop(t + dur + 0.02);
    src.start(t, Math.random() * 1.1, dur + 0.03);
  }

  /**
   * Subtle low-frequency leather saddle creak on lean shifts, cornering weight change, or sprint push.
   */
  public playSaddleCreak(intensity = 0.65) {
    const outBus = this.jockeyBus ?? this.sfxMasterGain;
    if (!this.ctx || !outBus || !this.noiseBuffer || this.muted || this.pausedSilenced) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    if (now - this.lastSaddleCreakSec < 0.72) return;
    this.lastSaddleCreakSec = now;

    const t = now + 0.01;
    const dur = 0.14;
    const scale = Math.max(0.2, Math.min(1.0, intensity)) * this.duckLevel;

    // Warm low-mid leather groan
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const startF = 118 + Math.random() * 24;
    osc.frequency.setValueAtTime(startF, t);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.76, t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.055 * scale, t + 0.024);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(outBus);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t);
    osc.stop(t + dur + 0.02);

    // Subtle leather fiber friction resonance
    const rub = this.ctx.createBufferSource();
    rub.buffer = this.noiseBuffer;
    const rubFilter = this.ctx.createBiquadFilter();
    rubFilter.type = 'bandpass';
    rubFilter.frequency.value = 460;
    rubFilter.Q.value = 4.2;
    const rubGain = this.ctx.createGain();
    rubGain.gain.setValueAtTime(0.0001, t);
    rubGain.gain.linearRampToValueAtTime(0.032 * scale, t + 0.03);
    rubGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    rub.connect(rubFilter);
    rubFilter.connect(rubGain);
    rubGain.connect(outBus);
    rub.onended = () => {
      rub.disconnect();
      rubFilter.disconnect();
      rubGain.disconnect();
    };
    rub.start(t, Math.random() * 1.4, dur + 0.02);
  }

  /**
   * Crisp jockey whip swing + leather crop snap ("Kamçı Vur").
   */
  public playWhipCrack(gainScale = 1.0) {
    this.runWithRunningCtx(() => {
      const outBus = this.jockeyBus ?? this.sfxMasterGain;
      if (!this.ctx || !outBus || !this.noiseBuffer) return;
      const t = this.ctx.currentTime + 0.008;
      const pitchJitter = 0.92 + Math.random() * 0.16;
      const scale = Math.max(0.25, Math.min(1.15, gainScale)) * (0.86 + Math.random() * 0.22) * this.duckLevel;

      // 1. Pre-snap air swish
      const swish = this.ctx.createBufferSource();
      swish.buffer = this.noiseBuffer;
      const swishFilter = this.ctx.createBiquadFilter();
      swishFilter.type = 'bandpass';
      swishFilter.frequency.setValueAtTime(950 * pitchJitter, t);
      swishFilter.frequency.exponentialRampToValueAtTime(3400 * pitchJitter, t + 0.055);
      swishFilter.Q.value = 1.8;
      const swishGain = this.ctx.createGain();
      swishGain.gain.setValueAtTime(0.0001, t);
      swishGain.gain.linearRampToValueAtTime(0.16 * scale, t + 0.036);
      swishGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
      swish.connect(swishFilter);
      swishFilter.connect(swishGain);
      swishGain.connect(outBus);
      swish.onended = () => {
        swish.disconnect();
        swishFilter.disconnect();
        swishGain.disconnect();
      };
      swish.start(t, Math.random() * 0.6, 0.09);

      // 2. Sharp leather crop transient crack + low-mid body slap at t + 0.044s
      const snapTime = t + 0.044;
      const snap = this.ctx.createBufferSource();
      snap.buffer = this.clapBuffer ?? this.noiseBuffer;
      snap.playbackRate.value = pitchJitter;
      const snapFilter = this.ctx.createBiquadFilter();
      snapFilter.type = 'highpass';
      snapFilter.frequency.value = 1480;
      const snapGain = this.ctx.createGain();
      snapGain.gain.setValueAtTime(0.0001, snapTime);
      snapGain.gain.linearRampToValueAtTime(0.30 * scale, snapTime + 0.003);
      snapGain.gain.exponentialRampToValueAtTime(0.0001, snapTime + 0.072);
      snap.connect(snapFilter);
      snapFilter.connect(snapGain);
      snapGain.connect(outBus);
      snap.onended = () => {
        snap.disconnect();
        snapFilter.disconnect();
        snapGain.disconnect();
      };
      snap.start(snapTime, 0, 0.076);

      // 3. Weighty low-mid leather thwack impulse
      const slapOsc = this.ctx.createOscillator();
      slapOsc.type = 'triangle';
      slapOsc.frequency.setValueAtTime(210 * pitchJitter, snapTime);
      slapOsc.frequency.exponentialRampToValueAtTime(76, snapTime + 0.048);
      const slapGain = this.ctx.createGain();
      slapGain.gain.setValueAtTime(0.0001, snapTime);
      slapGain.gain.linearRampToValueAtTime(0.14 * scale, snapTime + 0.004);
      slapGain.gain.exponentialRampToValueAtTime(0.0001, snapTime + 0.052);
      slapOsc.connect(slapGain);
      slapGain.connect(outBus);
      slapOsc.onended = () => {
        slapOsc.disconnect();
        slapGain.disconnect();
      };
      slapOsc.start(snapTime);
      slapOsc.stop(snapTime + 0.058);
    });
  }

  private runWithRunningCtx(fn: () => void) {
    const ctx = this.ensureStarted();
    if (!ctx || this.muted || this.pausedSilenced) return;
    if (ctx.state === 'running') {
      fn();
    } else {
      ctx
        .resume()
        .then(() => {
          if (this.ctx?.state === 'running' && !this.muted && !this.pausedSilenced) fn();
        })
        .catch(() => {});
    }
  }

  public playGateBell() {
    this.runWithRunningCtx(() => {
      if (!this.ctx || !this.sfxMasterGain) return;
      const t = this.ctx.currentTime + 0.015;

      // Authentic mechanical starting-gate steel latch clank & spring snap
      if (this.noiseBuffer) {
        const clank = this.ctx.createBufferSource();
        clank.buffer = this.noiseBuffer;
        const clankFilter = this.ctx.createBiquadFilter();
        clankFilter.type = 'bandpass';
        clankFilter.frequency.setValueAtTime(920, t);
        clankFilter.Q.value = 2.4;
        const clankGain = this.ctx.createGain();
        clankGain.gain.setValueAtTime(0.0001, t);
        clankGain.gain.linearRampToValueAtTime(0.24 * this.duckLevel, t + 0.005);
        clankGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
        clank.connect(clankFilter);
        clankFilter.connect(clankGain);
        clankGain.connect(this.sfxMasterGain);
        clank.onended = () => {
          clank.disconnect();
          clankFilter.disconnect();
          clankGain.disconnect();
        };
        clank.start(t, Math.random() * 0.4, 0.11);
      }

      const latchPing = this.ctx.createOscillator();
      latchPing.type = 'triangle';
      latchPing.frequency.setValueAtTime(420, t);
      latchPing.frequency.exponentialRampToValueAtTime(260, t + 0.085);
      const latchGain = this.ctx.createGain();
      latchGain.gain.setValueAtTime(0.0001, t);
      latchGain.gain.linearRampToValueAtTime(0.16 * this.duckLevel, t + 0.004);
      latchGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      latchPing.connect(latchGain);
      latchGain.connect(this.sfxMasterGain);
      latchPing.onended = () => {
        latchPing.disconnect();
        latchGain.disconnect();
      };
      latchPing.start(t);
      latchPing.stop(t + 0.12);

      // Bronze starting bell harmonics
      for (const freq of [880, 1320, 1760]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + 0.01);
        g.gain.setValueAtTime(0.0001, t + 0.01);
        g.gain.linearRampToValueAtTime(0.165, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
        osc.connect(g);
        g.connect(this.sfxMasterGain);
        osc.onended = () => {
          osc.disconnect();
          g.disconnect();
        };
        osc.start(t + 0.01);
        osc.stop(t + 0.61);
      }
    });
  }

  public playRhythmCue(quality: 'early' | 'short' | 'good' | 'perfect') {
    this.runWithRunningCtx(() => {
      if (!this.ctx || !this.sfxMasterGain) return;
      const t = this.ctx.currentTime + 0.012;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = quality === 'perfect' ? 'sine' : 'triangle';
      const f = quality === 'perfect' ? 660 : quality === 'good' ? 520 : quality === 'short' ? 400 : 280;
      osc.frequency.setValueAtTime(f, t);
      if (quality === 'perfect') {
        osc.frequency.exponentialRampToValueAtTime(880, t + 0.09);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.145, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      osc.connect(g);
      g.connect(this.sfxMasterGain);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.165);
    });
  }

  public playSprintWhoosh() {
    this.runWithRunningCtx(() => {
      if (!this.ctx || !this.sfxMasterGain || !this.noiseBuffer) return;
      const t = this.ctx.currentTime + 0.014;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(320, t);
      filter.frequency.exponentialRampToValueAtTime(1180, t + 0.24);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxMasterGain);
      src.onended = () => {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      };
      src.start(t, 0.2, 0.48);
    });
  }

  public playReinCue() {
    this.runWithRunningCtx(() => {
      const outBus = this.jockeyBus ?? this.sfxMasterGain;
      if (!this.ctx || !outBus) return;
      const t = this.ctx.currentTime + 0.01;

      // 1. Tactile leather rein pull
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.exponentialRampToValueAtTime(195, t + 0.055);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.105 * this.duckLevel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.072);
      osc.connect(g);
      g.connect(outBus);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
      osc.start(t);
      osc.stop(t + 0.08);

      // 2. Subtle bridle metal bit-ring click
      const bitOsc = this.ctx.createOscillator();
      const bitGain = this.ctx.createGain();
      bitOsc.type = 'sine';
      bitOsc.frequency.setValueAtTime(2950 + Math.random() * 240, t + 0.008);
      bitOsc.frequency.exponentialRampToValueAtTime(1820, t + 0.032);
      bitGain.gain.setValueAtTime(0.0001, t + 0.008);
      bitGain.gain.linearRampToValueAtTime(0.036 * this.duckLevel, t + 0.011);
      bitGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
      bitOsc.connect(bitGain);
      bitGain.connect(outBus);
      bitOsc.onended = () => {
        bitOsc.disconnect();
        bitGain.disconnect();
      };
      bitOsc.start(t + 0.008);
      bitOsc.stop(t + 0.042);

      // 3. Companion leather saddle tension creak
      this.playSaddleCreak(0.55);
    });
  }

  public stopAll() {
    this.pausedSilenced = true;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.sfxMasterGain?.gain.setTargetAtTime(0.0001, now, 0.03);
      this.windGain?.gain.setTargetAtTime(0.0001, now, 0.03);
      this.breathLoopGain?.gain.setTargetAtTime(0.0001, now, 0.03);
      this.breathLfoGain?.gain.setTargetAtTime(0.0, now, 0.03);
    }
  }
}

export type SpeakerEmotion =
  | 'calm'
  | 'focused'
  | 'charged'
  | 'neck_and_neck_frenzy'
  | 'victory_photo'
  | 'victory_dominant'
  | 'victory_record';

interface QueuedCommentaryClip {
  text: string;
  priority: number;
  intensity: number;
  emotion: SpeakerEmotion;
  neckAndNeck: boolean;
}

export interface AiCommentaryPack {
  start?: string;
  backstretch?: string;
  finalTurn?: string;
  stretchDuel?: string;
  final200m?: string;
  darkHorseCall?: string;
  victoryCalls?: string[];
}

/**
 * CommentaryEngine: AI-assisted + Turkish live race announcer with Gemini TTS
 * audio queue, ducking, and natural horse + jockey callouts.
 */
export class CommentaryEngine {
  private lastCallTime = -10;
  private lastSpeechEndWallMs = 0;
  private currentPriority = 0;
  private isSpeaking = false;
  private triggeredMilestones = new Set<string>();
  private lastLeaderId = '';
  private lastOvertakeCheckTime = 0;
  private prevPlayerRank = 1;
  private lastSprintCallTime = -10;
  private lastRhythmCallTime = -10;
  private lastAiSprintCallTime = -10;
  private lastRankCallTime = -10;
  private lastPhotoProxCallTime = -10;
  private lastSprintIntensityCallTime = -10;
  private lastDuelShiftCallTime = -10;
  private postRaceCalled = false;
  private recentTexts: string[] = [];
  private aiPack: AiCommentaryPack | null = null;
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceGain: GainNode | null = null;
  private lastVoiceReqWallMs = 0;
  private voiceClipsTriggered = 0;
  private voiceFetchInFlight = false;

  private speakerEmotion: SpeakerEmotion = 'calm';
  private emotionalLevel = 0.25;
  private liveRankGapScore = 0;
  private liveSprintLoadScore = 0;
  private isNeckAndNeck = false;

  private queuedClip: QueuedCommentaryClip | null = null;
  private audioEngine: SpatialAudioEngine | null = null;
  private sessionSeq = 0;

  public voiceEnabled = false;
  public enabled = true;
  public onCommentary?: (ev: CommentaryEvent) => void;
  public onSpeakingChange?: (speaking: boolean) => void;
  public onVoiceError?: (msg: string | null) => void;

  public attachAudioEngine(engine: SpatialAudioEngine) {
    this.audioEngine = engine;
  }

  public reset() {
    this.sessionSeq += 1;
    this.lastCallTime = -10;
    this.lastSpeechEndWallMs = 0;
    this.currentPriority = 0;
    this.isSpeaking = false;
    this.queuedClip = null;
    this.triggeredMilestones.clear();
    this.lastLeaderId = '';
    this.lastOvertakeCheckTime = 0;
    this.prevPlayerRank = 1;
    this.lastSprintCallTime = -10;
    this.lastRhythmCallTime = -10;
    this.lastAiSprintCallTime = -10;
    this.lastRankCallTime = -10;
    this.lastPhotoProxCallTime = -10;
    this.lastSprintIntensityCallTime = -10;
    this.lastDuelShiftCallTime = -10;
    this.postRaceCalled = false;
    this.recentTexts = [];
    this.speakerEmotion = 'calm';
    this.emotionalLevel = 0.25;
    this.liveRankGapScore = 0;
    this.liveSprintLoadScore = 0;
    this.isNeckAndNeck = false;
    this.voiceClipsTriggered = 0;
    this.voiceFetchInFlight = false;
    this.stopCurrentVoiceImmediate();
  }

  public setAiCommentaryPack(pack: AiCommentaryPack | null) {
    this.aiPack = pack;
  }

  public updateEmotionalContext(params: {
    gap12Meters: number;
    playerGapMeters: number;
    playerClosestGapMeters?: number;
    activeSprinters: number;
    remainingMeters: number;
    distanceMeters: number;
    isFinished?: boolean;
  }) {
    const {
      gap12Meters,
      playerGapMeters,
      playerClosestGapMeters = playerGapMeters,
      activeSprinters,
      remainingMeters,
      isFinished = false,
    } = params;

    const effectiveClosestGap = Math.min(gap12Meters, Math.max(0.4, playerClosestGapMeters));
    const rankGapScore =
      effectiveClosestGap <= 1.6
        ? 1.0
        : effectiveClosestGap <= 2.6
          ? 0.82
          : effectiveClosestGap <= 5.0
            ? 0.56
            : effectiveClosestGap <= 9.0
              ? 0.30
              : 0.14;

    const sprintLoadScore =
      activeSprinters >= 3
        ? 1.0
        : activeSprinters === 2
          ? 0.76
          : activeSprinters === 1
            ? 0.44
            : 0.12;

    const stretchScore =
      remainingMeters <= 240
        ? 0.96
        : remainingMeters <= 440
          ? 0.74
          : remainingMeters <= 760
            ? 0.45
            : 0.16;

    this.liveRankGapScore = rankGapScore;
    this.liveSprintLoadScore = sprintLoadScore;

    const neckAndNeckByGap =
      (gap12Meters <= 2.35 && remainingMeters <= 480) ||
      (effectiveClosestGap <= 1.85 && remainingMeters <= 420) ||
      (gap12Meters <= 1.65 && activeSprinters >= 2);
    this.isNeckAndNeck = neckAndNeckByGap;

    let targetEmotionLevel = Math.min(
      1,
      0.42 * rankGapScore + 0.30 * sprintLoadScore + 0.28 * stretchScore
    );
    if (neckAndNeckByGap) {
      targetEmotionLevel = Math.max(targetEmotionLevel, 0.94);
    }
    if (isFinished && gap12Meters <= 2.5) {
      targetEmotionLevel = Math.max(targetEmotionLevel, 0.96);
    }

    // Fast rise on surging drama, gentle hysteresis decay so excitement carries naturally
    const alpha = targetEmotionLevel >= this.emotionalLevel ? 0.38 : 0.12;
    this.emotionalLevel = Math.max(
      0.18,
      Math.min(1, this.emotionalLevel + (targetEmotionLevel - this.emotionalLevel) * alpha)
    );

    if (this.isNeckAndNeck || this.emotionalLevel >= 0.85) {
      this.speakerEmotion = 'neck_and_neck_frenzy';
    } else if (this.emotionalLevel >= 0.62) {
      this.speakerEmotion = 'charged';
    } else if (this.emotionalLevel >= 0.40) {
      this.speakerEmotion = 'focused';
    } else {
      this.speakerEmotion = 'calm';
    }
  }

  public getSpeakerEmotionState(): {
    emotion: SpeakerEmotion;
    emotionalLevel: number;
    rankGapScore: number;
    sprintLoadScore: number;
    isNeckAndNeck: boolean;
  } {
    return {
      emotion: this.speakerEmotion,
      emotionalLevel: Math.round(this.emotionalLevel * 1000) / 1000,
      rankGapScore: Math.round(this.liveRankGapScore * 1000) / 1000,
      sprintLoadScore: Math.round(this.liveSprintLoadScore * 1000) / 1000,
      isNeckAndNeck: this.isNeckAndNeck,
    };
  }

  private computeEffectiveIntensity(
    baseIntensity: number,
    forceNeckAndNeck = false
  ): {
    intensity: number;
    emotion: SpeakerEmotion;
    neckAndNeck: boolean;
  } {
    const sprintAndGapBoost =
      (this.liveRankGapScore * 0.10) + (this.liveSprintLoadScore * 0.08);
    let intensity = Math.max(
      0.2,
      Math.min(1, baseIntensity * 0.68 + this.emotionalLevel * 0.24 + sprintAndGapBoost)
    );

    const neckAndNeck =
      forceNeckAndNeck ||
      this.isNeckAndNeck ||
      this.speakerEmotion === 'neck_and_neck_frenzy' ||
      baseIntensity >= 0.96;

    if (neckAndNeck) {
      intensity = Math.max(intensity, 0.93);
    }

    const emotion: SpeakerEmotion = neckAndNeck
      ? 'neck_and_neck_frenzy'
      : intensity >= 0.76
        ? 'charged'
        : intensity >= 0.56
          ? 'focused'
          : this.speakerEmotion;

    return {
      intensity: Math.round(intensity * 1000) / 1000,
      emotion,
      neckAndNeck,
    };
  }

  public preloadRaceClips(params: {
    playerName: string;
    raceName: string;
    distanceMeters: number;
  }) {
    void params;
    this.onVoiceError?.(null);
  }

  private clearWatchdog() {
    // Watchdog cleared automatically on voice buffer completion
  }

  private stopCurrentVoiceImmediate() {
    this.clearWatchdog();
    this.queuedClip = null;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.onended = null;
        this.activeVoiceSource.stop();
        this.activeVoiceSource.disconnect();
      } catch {
        // ignore stopped source
      }
      this.activeVoiceSource = null;
    }
    if (this.activeVoiceGain) {
      try {
        this.activeVoiceGain.disconnect();
      } catch {
        // ignore
      }
      this.activeVoiceGain = null;
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.currentPriority = 0;
      this.onSpeakingChange?.(false);
    }
  }

  private fadeOutActiveVoice(durationSec = 0.085) {
    void durationSec;
    this.stopCurrentVoiceImmediate();
  }

  private playVoiceViaAiTts(
    text: string,
    emotion: SpeakerEmotion,
    priority: number
  ) {
    if (!this.voiceEnabled || !this.enabled || !this.audioEngine || this.audioEngine.isMuted()) {
      return;
    }
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;

    const nowWall = performance.now();
    // Rate-limit live voice calls cleanly to key race beats (start, bend/400m, 200m/duel, finish)
    if (priority < 8) return;
    if (this.voiceClipsTriggered >= 6 && priority < 10) return;
    if (this.isSpeaking || this.voiceFetchInFlight) {
      if (priority < 10) return;
    }
    if (nowWall - this.lastVoiceReqWallMs < (priority >= 10 ? 2200 : 5200)) return;

    this.lastVoiceReqWallMs = nowWall;
    this.voiceClipsTriggered += 1;
    this.voiceFetchInFlight = true;
    const capturedSession = this.sessionSeq;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const userKey = getInMemoryGeminiApiKey();
    if (userKey) {
      headers['X-Gemini-Api-Key'] = userKey;
    }

    fetch('/api/race/ai-tts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, emotion }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          error?: string;
        };
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || `Spiker seslendirme hatası (${res.status})`);
        }
        return data.audioBase64;
      })
      .then(async (b64) => {
        if (capturedSession !== this.sessionSeq || !this.voiceEnabled || !this.audioEngine || this.audioEngine.isMuted()) {
          return;
        }
        const voiceOut = this.audioEngine.getVoiceOutput();
        if (!voiceOut) return;

        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const decoded = await voiceOut.ctx.decodeAudioData(bytes.buffer.slice(0));
        if (capturedSession !== this.sessionSeq || !this.voiceEnabled || this.audioEngine.isMuted()) {
          return;
        }

        if (this.activeVoiceSource) {
          try {
            this.activeVoiceSource.onended = null;
            this.activeVoiceSource.stop();
            this.activeVoiceSource.disconnect();
          } catch {
            // ignore
          }
          this.activeVoiceSource = null;
        }

        const src = voiceOut.ctx.createBufferSource();
        src.buffer = decoded;
        const g = voiceOut.ctx.createGain();
        g.gain.value = 1.05;
        src.connect(g);
        g.connect(voiceOut.destination);

        this.activeVoiceSource = src;
        this.activeVoiceGain = g;
        this.isSpeaking = true;
        this.currentPriority = priority;
        this.onSpeakingChange?.(true);
        this.onVoiceError?.(null);

        src.onended = () => {
          src.disconnect();
          g.disconnect();
          if (this.activeVoiceSource === src) {
            this.activeVoiceSource = null;
            this.activeVoiceGain = null;
            this.isSpeaking = false;
            this.currentPriority = 0;
            this.lastSpeechEndWallMs = performance.now();
            this.onSpeakingChange?.(false);
          }
        };
        src.start(voiceOut.ctx.currentTime + 0.02);
      })
      .catch((err: unknown) => {
        if (capturedSession !== this.sessionSeq) return;
        const msg = err instanceof Error ? err.message : 'Yapay zeka spiker sesi alınamadı.';
        this.onVoiceError?.(msg);
      })
      .finally(() => {
        if (capturedSession === this.sessionSeq) {
          this.voiceFetchInFlight = false;
        }
      });
  }

  public notifyWeatherShift(
    type: DynamicWeatherEventType,
    label: string,
    leaderName: string,
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (raceTimeSec - this.lastCallTime < 2.2) return;

    const templates =
      type === 'drizzle'
        ? [
            `Hipodrom üzerinde ${label.toLowerCase()} başladı; pist ağırlaşırken denge ve ayak tutuşu önem kazanıyor.`,
            `Yağış piste iniyor! ${leaderName} ön grupta zemin tutuşunu koruyarak liderliği sürdürüyor.`,
          ]
        : type === 'sun_glare'
          ? [
              `Bulutlar aralandı, karşı düzlükte güneş ışıkları piste vuruyor; tempo giderek yükseliyor.`,
              `Gün ışığı pisti aydınlattı! Safkanlar ön düzlüğe yaklaşırken adımlarını sıklaştırıyor.`,
            ]
          : [
              `Pist üzerinde hafif bir sis tabakası yoğunlaşıyor; jokeyler kulvar çizgisini dikkatle takip ediyor.`,
              `Hipodromda sis etkisini artırıyor, grup birbirine yakın bir düzende ilerliyor.`,
            ];

    this.emit(this.pickUnique(templates), 6, 0.70, raceTimeSec);
  }

  public notifyPlayerRhythm(
    quality: HorseSimState['rhythm']['lastQuality'],
    streak: number,
    player: HorseSimState,
    raceTimeSec: number
  ) {
    if (!this.enabled || quality !== 'perfect') return;
    if (raceTimeSec - this.lastRhythmCallTime < 5.0) return;
    this.lastRhythmCallTime = raceTimeSec;

    const templates =
      streak >= 2
        ? [
            `${player.jockey.name} ve ${player.profile.name} kusursuz bir dörtnal uyumu yakaladı; aksiyonları çok akıcı!`,
            `Üst üste ${streak}. tam isabet ritim! ${player.profile.name} enerjisini harcamadan hız kazanıyor!`,
          ]
        : [
            `${player.profile.name} dörtnal ritmine çok temiz oturdu, adımları su gibi akıyor.`,
            `Jokey ${player.jockey.name} temposunu tam ayarında tutuyor, ${player.profile.name} çok rahat ilerliyor.`,
          ];
    this.emit(this.pickUnique(templates), 6, 0.72, raceTimeSec);
  }

  public notifyStartGateReflex(
    quality: StartGateState['quality'],
    player: HorseSimState,
    leader: HorseSimState,
    raceTimeSec: number
  ) {
    if (!this.enabled || this.triggeredMilestones.has('start')) return;
    this.triggeredMilestones.add('start');
    this.lastLeaderId = leader.id;
    this.prevPlayerRank = player.rank;

    let text: string;
    let intensity = 0.78;
    if (this.aiPack?.start && quality !== 'perfect') {
      text = this.aiPack.start;
      intensity = 0.84;
    } else if (quality === 'perfect') {
      intensity = 0.88;
      text = `Start verildi ve şimşek gibi çıkış! ${player.profile.name}, jokeyi ${player.jockey.name} ile kapıdan fırlayıp öne atıldı!`;
    } else if (quality === 'good') {
      intensity = 0.78;
      text = `Kapılar açıldı, koşu başladı! ${player.profile.name} (${player.jockey.name}) temiz çıkış aldı, ${leader.profile.name} jokeyi ${leader.jockey.name} ile ön grupta!`;
    } else {
      intensity = 0.72;
      text = `Start verildi! ${leader.profile.name} jokeyi ${leader.jockey.name} ile öne çıkarken ${player.profile.name} (${player.jockey.name}) dengesini topluyor.`;
    }
    this.emit(text, 9, intensity, raceTimeSec);
  }

  public notifyRankChange(
    ev: {
      horseName: string;
      jockeyName: string;
      isPlayer: boolean;
      lane: number;
      fromRank: number;
      toRank: number;
      overtakenName?: string;
      gapMeters?: number;
      remainingMeters: number;
    },
    leader: HorseSimState,
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    const minSpacing = ev.toRank === 1 ? 1.8 : 2.8;
    if (raceTimeSec - this.lastRankCallTime < minSpacing) return;
    if (raceTimeSec - this.lastCallTime < 1.8 && ev.toRank !== 1) return;

    this.lastRankCallTime = raceTimeSec;
    const laneText = ev.lane < 2.1 ? 'iç kulvardan' : 'dıştan';
    const isFinal = ev.remainingMeters <= 320;
    const isMidLate = ev.remainingMeters <= 600;
    const rivalPart = ev.overtakenName ? ` ${ev.overtakenName}'i geçip` : '';

    if (ev.toRank === 1) {
      this.lastLeaderId = ev.horseName;
      const intensity = isFinal ? 0.98 : isMidLate ? 0.89 : 0.81;
      const text = ev.isPlayer
        ? isFinal
          ? this.pickUnique([
              `${ev.horseName}, jokeyi ${ev.jockeyName} ile ${laneText} liderliği kaptı!`,
              `Son metrelerde ${ev.jockeyName} ve ${ev.horseName} başa geçti!`,
            ])
          : this.pickUnique([
              `${ev.horseName} (${ev.jockeyName})${rivalPart} öne fırladı, yeni lider!`,
              `${ev.horseName}, jokeyi ${ev.jockeyName} ile ${laneText} liderliğe yerleşti!`,
            ])
        : this.pickUnique([
            `${ev.horseName} jokeyi ${ev.jockeyName} ile${rivalPart} liderliği devraldı!`,
            `Yeni lider ${ev.jockeyName} idaresindeki ${ev.horseName}!`,
          ]);
      this.emit(text, isFinal ? 9 : 8, intensity, raceTimeSec);
      return;
    }

    if (ev.isPlayer && ev.toRank < ev.fromRank) {
      this.prevPlayerRank = ev.toRank;
      const intensity = isFinal ? 0.90 : ev.toRank <= 3 ? 0.82 : 0.72;
      const text =
        ev.toRank <= 3
          ? this.pickUnique([
              `${ev.horseName} (${ev.jockeyName}) ${laneText} ${ev.toRank}. sıraya girdi!`,
              `${ev.jockeyName} ile ${ev.horseName}${rivalPart} podyuma tırmandı!`,
            ])
          : `${ev.horseName} jokeyi ${ev.jockeyName} ile ${ev.toRank}. sıraya yükseldi.`;
      this.emit(text, ev.toRank <= 3 ? 8 : 7, intensity, raceTimeSec);
      return;
    }

    if (ev.isPlayer && ev.toRank > ev.fromRank && ev.fromRank <= 3) {
      this.prevPlayerRank = ev.toRank;
      const intensity = isFinal ? 0.86 : 0.74;
      const passer = ev.overtakenName ? `${ev.overtakenName} öne geçti; ` : '';
      this.emit(
        `${passer}${ev.horseName} (${ev.jockeyName}) ${ev.toRank}. sıraya düştü.`,
        7,
        intensity,
        raceTimeSec
      );
      return;
    }

    if (!ev.isPlayer && ev.toRank <= 3 && ev.toRank < ev.fromRank) {
      const intensity = isFinal ? 0.88 : 0.79;
      this.emit(
        `${ev.horseName} jokeyi ${ev.jockeyName} ile ${ev.toRank}. sıraya sokuldu!`,
        7,
        intensity,
        raceTimeSec
      );
    }
  }

  public notifySprintIntensity(
    ev: {
      kind: 'single' | 'counter' | 'frenzy' | 'chain_fatigue';
      horseName: string;
      jockeyName: string;
      isPlayer: boolean;
      rivalName?: string;
      rank: number;
      activeSprinters: number;
      chainCount: number;
      stamina: number;
      remainingMeters: number;
    },
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (raceTimeSec - this.lastSprintIntensityCallTime < 3.4) return;
    if (raceTimeSec - this.lastCallTime < 1.8 && ev.kind !== 'frenzy') return;

    this.lastSprintIntensityCallTime = raceTimeSec;
    const isFinal = ev.remainingMeters <= 340;

    if (ev.kind === 'frenzy') {
      this.emit(
        `${ev.activeSprinters} safkan birden kamçıya sarıldı!`,
        8,
        isFinal ? 0.99 : 0.92,
        raceTimeSec
      );
      return;
    }

    if (ev.kind === 'counter') {
      this.emit(
        `${ev.horseName} kamçıyla yanıt verdi!`,
        8,
        isFinal ? 0.95 : 0.86,
        raceTimeSec
      );
      return;
    }

    if (ev.kind === 'chain_fatigue' && ev.isPlayer) {
      this.emit(
        `Üst üste kamçı! ${ev.horseName} yoruluyor (%${ev.stamina}).`,
        7,
        0.84,
        raceTimeSec
      );
    }
  }

  public notifyDuelShift(
    ev: {
      kind: 'shoulder_duel' | 'gap_closing';
      leaderName: string;
      challengerName: string;
      gapMeters: number;
      remainingMeters: number;
      involvesPlayer: boolean;
    },
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (raceTimeSec - this.lastDuelShiftCallTime < 5.5) return;
    if (raceTimeSec - this.lastCallTime < 2.2) return;

    this.lastDuelShiftCallTime = raceTimeSec;
    const isFinal = ev.remainingMeters <= 360;
    const intensity = isFinal ? 0.94 : 0.83;

    const text =
      ev.kind === 'shoulder_duel'
        ? `${ev.leaderName} ve ${ev.challengerName} omuz omuza!`
        : `${ev.challengerName} arayı ${ev.gapMeters.toFixed(1)} metreye indirdi!`;
    this.emit(text, ev.involvesPlayer ? 8 : 7, intensity, raceTimeSec);
  }

  public notifyPhotoFinishProximity(
    ev: {
      leaderName: string;
      secondName: string;
      playerName: string;
      playerRank: number;
      playerInvolved: boolean;
      gapMeters: number;
      remainingMeters: number;
    },
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (raceTimeSec - this.lastPhotoProxCallTime < 4.5) return;
    this.lastPhotoProxCallTime = raceTimeSec;

    const neckAndNeck = ev.gapMeters <= 1.85;
    const intensity = neckAndNeck ? 1.0 : 0.93;
    const text = neckAndNeck
      ? `${ev.leaderName} ve ${ev.secondName} burun buruna!`
      : `${ev.secondName} lider ${ev.leaderName}'i sıkıştırıyor!`;
    this.emit(text, 9, intensity, raceTimeSec, neckAndNeck);
  }

  public notifyDramaticPhotoMoment(
    ev: {
      stage: 'stretch_tension' | 'photo_approach' | 'wire_climax' | 'nose_swap';
      leaderName: string;
      challengerName: string;
      thirdName?: string;
      headToHeadCount: number;
      gapMeters: number;
      gapSec: number;
      remainingMeters: number;
      involvesPlayer: boolean;
    },
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (ev.stage !== 'wire_climax' && raceTimeSec - this.lastPhotoProxCallTime < 2.4) return;
    this.lastPhotoProxCallTime = raceTimeSec;

    let text = '';
    let intensity = 0.92;
    const closeBattle = ev.gapMeters <= 2.1 || ev.headToHeadCount >= 2;

    if (ev.stage === 'nose_swap') {
      intensity = 0.96;
      text = `Burun farkı değişti! ${ev.leaderName} öne uzandı!`;
    } else if (ev.stage === 'wire_climax') {
      intensity = 1.0;
      text =
        ev.headToHeadCount >= 3 && ev.thirdName
          ? `Üç safkan fotoya başa baş giriyor!`
          : `Fotofinişe başa baş! ${ev.leaderName} ve ${ev.challengerName}!`;
    } else if (ev.stage === 'photo_approach') {
      intensity = 0.95;
      text = `Son ${ev.remainingMeters}m! ${ev.leaderName} ve ${ev.challengerName} yan yana!`;
    } else {
      intensity = 0.9;
      text = `${ev.challengerName} son düzlükte ${ev.leaderName}'e yapıştı!`;
    }

    this.emit(text, 10, intensity, raceTimeSec, closeBattle);
  }

  public notifyAiSprint(
    ev: { horseName: string; rank: number; remainingMeters: number },
    raceTimeSec: number
  ) {
    if (!this.enabled) return;
    if (raceTimeSec < 4.5 || raceTimeSec - this.lastAiSprintCallTime < 6.0) return;
    if (raceTimeSec - this.lastCallTime < 2.5) return;

    this.lastAiSprintCallTime = raceTimeSec;
    const intensity = ev.remainingMeters <= 320 ? 0.92 : 0.78;
    const text =
      ev.remainingMeters <= 360
        ? `${ev.horseName} son metrelerde kamçı vurdu!`
        : `${ev.horseName} dıştan atağa kalktı.`;
    this.emit(text, 7, intensity, raceTimeSec);
  }

  public notifyPlayerSprint(
    player: HorseSimState,
    remainingMeters: number,
    raceTimeSec: number,
    gapToLeaderMeters = 0
  ) {
    if (!this.enabled) return;
    if (raceTimeSec - this.lastSprintCallTime < 3.6) return;
    this.lastSprintCallTime = raceTimeSec;

    const isFinalAttack = player.sprint.specialFinalActive;
    const intensity = isFinalAttack
      ? 1.0
      : remainingMeters <= 320
        ? 0.93
        : remainingMeters <= 600
          ? 0.83
          : 0.75;

    const templates = isFinalAttack
      ? [
          `${player.profile.name}, jokeyi ${player.jockey.name} ile final kamçısıyla fırladı!`,
          `${player.jockey.name} son hamleyi vurdu, ${player.profile.name} uçuyor!`,
        ]
      : player.rank === 1
        ? [
            `${player.profile.name} (${player.jockey.name}) önde kamçıyla hızlanıyor!`,
          ]
        : gapToLeaderMeters > 8
          ? [
              `${player.jockey.name} kamçıyı çekti, ${player.profile.name} farkı kapatıyor!`,
            ]
          : [
              `${player.profile.name} jokeyi ${player.jockey.name} ile öne yürüyor!`,
            ];
    this.emit(this.pickUnique(templates), 8, intensity, raceTimeSec);
  }

  public notifyPostRaceAnalysis(summary: RaceResultSummary) {
    if (!this.enabled || this.postRaceCalled) return;
    this.postRaceCalled = true;

    const analysis = analyzeRacePerformance(summary);
    const text = analysis.spikerDialogue;
    const neckAndNeck =
      analysis.victoryStyle === 'photo_cliffhanger' ||
      (summary.isPhotoFinish && summary.playerRank <= 2);
    const emotion: SpeakerEmotion = analysis.emotion;

    const ev: CommentaryEvent = {
      id: `cm_post_${Date.now()}`,
      text,
      priority: 9,
      intensity: analysis.intensity,
      timestamp: summary.totalTimeSec,
    };
    this.onCommentary?.(ev);
    void neckAndNeck;
    void emotion;
  }

  public update(params: {
    raceTimeSec: number;
    distanceMeters: number;
    horses: HorseSimState[];
    player: HorseSimState;
    isFinished: boolean;
  }) {
    if (!this.enabled) return;
    const { raceTimeSec, distanceMeters, horses, player, isFinished } = params;

    const sorted = [...horses].sort((a, b) => a.rank - b.rank);
    const leader = sorted[0];
    const second = sorted[1] ?? sorted[0];
    const third = sorted[2] ?? second;
    const remaining = Math.max(0, distanceMeters - leader.distance);
    const gap12Meters = Math.max(0, leader.distance - second.distance);
    const playerGapMeters = Math.max(0, leader.distance - player.distance);
    const activeSprinters = horses.reduce(
      (acc, h) => acc + (h.sprint.activeBoostRemaining > 0.08 ? 1 : 0),
      0
    );
    let playerClosestGapMeters = playerGapMeters;
    for (const h of horses) {
      if (h.id === player.id) continue;
      const d = Math.abs(h.distance - player.distance);
      if (d < playerClosestGapMeters) playerClosestGapMeters = d;
    }

    this.updateEmotionalContext({
      gap12Meters,
      playerGapMeters,
      playerClosestGapMeters,
      activeSprinters,
      remainingMeters: remaining,
      distanceMeters,
      isFinished,
    });

    const remFactor = Math.min(0.35, (1 - remaining / distanceMeters) * 0.35);
    const battleFactor = gap12Meters < 2.8 ? 0.25 : gap12Meters < 7 ? 0.12 : 0;
    const finishFactor = remaining < 250 ? 0.28 : remaining < 600 ? 0.15 : 0;
    const intensity = Math.min(
      1,
      Math.max(this.emotionalLevel, remFactor + battleFactor + finishFactor + 0.24)
    );

    if (isFinished && !this.triggeredMilestones.has('finish')) {
      this.triggeredMilestones.add('finish');
      // Synchronize announcement strictly with real physical gap at the wire!
      const marginSec =
        second.noseCrossTimeSec != null && leader.noseCrossTimeSec != null
          ? Math.max(0, second.noseCrossTimeSec - leader.noseCrossTimeSec)
          : gap12Meters / Math.max(13.5, second.speedMs);

      const estLengths = Math.max(1, Math.round((marginSec * Math.max(14, leader.speedMs)) / 2.4));
      const closeFinish = marginSec < 0.095 && gap12Meters < 1.8;

      let text: string;
      if (closeFinish) {
        text = this.pickUnique([
          `Fotofiniş! ${leader.profile.name}, jokeyi ${leader.jockey.name} ile ${second.profile.name}'i burun farkıyla geçip kazandı!`,
          `Aynayı önde gören ${leader.profile.name}! Jokeyi ${leader.jockey.name} nefes kesen finişte zafere uzandı!`,
        ]);
      } else if (marginSec < 0.34 && gap12Meters < 6.0) {
        text = `${leader.profile.name} (${leader.jockey.name}), ${second.profile.name} (${second.jockey.name}) önünde çizgiyi geçti!`;
      } else {
        text = `${leader.profile.name}, jokeyi ${leader.jockey.name} ile ${estLengths} boy farkla koşuyu kazandı!`;
      }
      const finishEmotion: SpeakerEmotion = closeFinish ? 'victory_photo' : 'victory_dominant';
      this.emit(text, 10, 1.0, raceTimeSec, closeFinish, finishEmotion);
      return;
    }

    if (raceTimeSec > 0.28 && !this.triggeredMilestones.has('start')) {
      this.triggeredMilestones.add('start');
      this.lastLeaderId = leader.id;
      this.prevPlayerRank = player.rank;
      const templates = [
        ...(this.aiPack?.start ? [this.aiPack.start] : []),
        `Start verildi! ${leader.profile.name} jokeyi ${leader.jockey.name} ile öne çıktı.`,
        `Kapılar açıldı! ${leader.jockey.name} idaresindeki ${leader.profile.name} başı çekiyor.`,
      ];
      this.emit(this.pickUnique(templates), 9, 0.78, raceTimeSec);
      return;
    }

    const milestones: {
      key: string;
      threshold: number;
      minTotal: number;
      priority: number;
      msg: () => string;
      int: number;
    }[] = [
      {
        key: '100m',
        threshold: 105,
        minTotal: 800,
        priority: 9,
        int: 0.99,
        msg: () =>
          gap12Meters < 2.2
            ? `Son 100 metre! ${leader.profile.name} (${leader.jockey.name}) ile ${second.profile.name} (${second.jockey.name}) başa baş!`
            : `Son 100 metre! ${leader.profile.name}, jokeyi ${leader.jockey.name} ile potoya doğru önde!`,
      },
      {
        key: '200m',
        threshold: 210,
        minTotal: 800,
        priority: 9,
        int: 0.96,
        msg: () =>
          this.aiPack?.final200m && gap12Meters < 4.5
            ? this.aiPack.final200m
            : gap12Meters < 3.6
              ? `Son 200 metre! ${leader.profile.name} (${leader.jockey.name}) ile ${second.profile.name} (${second.jockey.name}) kapışıyor!`
              : `Son 200 metre! ${leader.profile.name} jokeyi ${leader.jockey.name} ile finişe yürüyor.`,
      },
      {
        key: '300m',
        threshold: 315,
        minTotal: 900,
        priority: 8,
        int: 0.90,
        msg: () =>
          this.aiPack?.stretchDuel ||
          `Son 300 metre! ${player.jockey.name} ile ${player.profile.name} düzlük sprintinde, kamçılar konuşuyor!`,
      },
      {
        key: '400m',
        threshold: 415,
        minTotal: 900,
        priority: 8,
        int: 0.88,
        msg: () =>
          `Son 400 metre! ${leader.profile.name}, jokeyi ${leader.jockey.name} ile son düzlüğe önde girdi!`,
      },
      {
        key: '600m',
        threshold: 615,
        minTotal: 1000,
        priority: 8,
        int: 0.80,
        msg: () =>
          this.aiPack?.finalTurn ||
          `Son viraj dönülüyor, ${leader.profile.name} (${leader.jockey.name}) liderliğini koruyor.`,
      },
      {
        key: '800m',
        threshold: 820,
        minTotal: 1400,
        priority: 7,
        int: 0.74,
        msg: () =>
          this.aiPack?.backstretch ||
          `Karşı düzlük geçilirken son 800 metre! ${leader.profile.name} (${leader.jockey.name}) tempoyu yükseltiyor.`,
      },
    ];

    for (const m of milestones) {
      if (
        distanceMeters >= m.minTotal &&
        remaining <= m.threshold &&
        !this.triggeredMilestones.has(m.key)
      ) {
        this.triggeredMilestones.add(m.key);
        this.emit(m.msg(), m.priority, m.int, raceTimeSec);
        return;
      }
    }

    if (raceTimeSec > 2.8 && leader.id !== this.lastLeaderId) {
      this.lastLeaderId = leader.id;
      if (raceTimeSec - this.lastCallTime > 2.2) {
        const laneHint = leader.lane < 2.2 ? 'içten' : 'dıştan';
        const text = `Lider değişti! ${leader.profile.name} ${laneHint} başa geçti.`;
        this.emit(text, 8, Math.max(0.78, intensity), raceTimeSec);
        return;
      }
    }

    if (
      raceTimeSec > 5.0 &&
      raceTimeSec - this.lastAiSprintCallTime > 7.5 &&
      raceTimeSec - this.lastCallTime > 2.8
    ) {
      const surgingRival = sorted.find(
        (h) => !h.isPlayer && h.sprint.activeBoostRemaining > 0.8 && h.rank <= 3
      );
      if (surgingRival) {
        this.lastAiSprintCallTime = raceTimeSec;
        this.emit(
          `${surgingRival.profile.name} kamçıyla öne yükleniyor!`,
          6,
          Math.max(0.74, intensity),
          raceTimeSec
        );
        return;
      }
    }

    if (raceTimeSec - this.lastOvertakeCheckTime > 1.6) {
      this.lastOvertakeCheckTime = raceTimeSec;

      if (player.rank < this.prevPlayerRank && raceTimeSec - this.lastCallTime > 2.6) {
        const gained = this.prevPlayerRank - player.rank;
        this.prevPlayerRank = player.rank;
        if (gained >= 2 || (gained >= 1 && player.rank <= 3)) {
          const side = player.lane < 2 ? 'iç kulvardan' : 'dıştan';
          this.emit(
            `${player.profile.name} ${side} ${player.rank}. sıraya çıktı.`,
            6,
            Math.max(0.72, intensity),
            raceTimeSec
          );
          return;
        }
      }
      this.prevPlayerRank = player.rank;

      // Only speak between real actions if genuinely long silence & meaningful tactical action occurs
      const quietThreshold = remaining <= 300 ? 6.5 : 13.0;
      const sinceLast = raceTimeSec - this.lastCallTime;
      const sinceVoiceEndedSec = (performance.now() - this.lastSpeechEndWallMs) / 1000;

      if (
        raceTimeSec > 4.5 &&
        !this.isSpeaking &&
        sinceLast > quietThreshold &&
        sinceVoiceEndedSec > 1.2
      ) {
        if (player.blockedAhead) {
          this.emit(
            `${player.profile.name} önü kapandı, boş kulvar arıyor!`,
            6,
            intensity,
            raceTimeSec
          );
        } else if (remaining <= 340 && gap12Meters < 2.2) {
          this.emit(
            `${leader.profile.name} ve ${second.profile.name} omuz omuza finişe gidiyor!`,
            6,
            intensity,
            raceTimeSec
          );
        }
      }
    }
  }

  private pickUnique(list: string[]): string {
    const fresh = list.filter((s) => !this.recentTexts.includes(s));
    const pool = fresh.length > 0 ? fresh : list;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.recentTexts.push(chosen);
    if (this.recentTexts.length > 10) this.recentTexts.shift();
    return chosen;
  }

  private emit(
    text: string,
    priority: number,
    baseIntensity: number,
    raceTimeSec: number,
    forceNeckAndNeck = false,
    overrideEmotion?: SpeakerEmotion
  ) {
    if (this.isSpeaking && priority < this.currentPriority) return;
    if (raceTimeSec - this.lastCallTime < 1.25 && priority < 9) return;

    this.lastCallTime = raceTimeSec;
    const modulated = this.computeEffectiveIntensity(baseIntensity, forceNeckAndNeck);
    const emotion = overrideEmotion ?? modulated.emotion;

    const ev: CommentaryEvent = {
      id: `cm_${Date.now()}_${Math.random()}`,
      text,
      priority,
      intensity: modulated.intensity,
      emotion,
      timestamp: raceTimeSec,
    };
    this.onCommentary?.(ev);
    this.playVoiceViaAiTts(text, emotion, priority);
  }

  public getLastError(): string | null {
    return null;
  }
}

/**
 * MenuMusicEngine: Powerful cinematic orchestral soundtrack for the opening sequence
 * and main menus — deep cello/sub-bass, French horn brass swells, driving heroic
 * ostinato strings, timpani impacts, and concert-hall stereo ambience.
 */
export class MenuMusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private timerId: number | null = null;
  private active = false;
  private masterVolume = 0.8;
  private mood: 'intro' | 'title' | 'hub' | 'map' | 'stable' | 'training' | 'results' | 'calm_postrace' = 'title';
  private chordIndex = 0;

  // Heroic D-minor / F-major cinematic stadium chord cycle (4-bar dramatic progression)
  private readonly progression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      // Bar 1: Dm (add9) — Noble gravity
      bass: 73.42, // D2
      fifth: 110.0, // A2
      brass: [146.83, 220.0, 293.66], // D3, A3, D4
      pad: [293.66, 329.63, 349.23, 440.0], // D4, E4, F4, A4
      arp: [293.66, 440.0, 523.25, 440.0, 349.23, 440.0, 587.33, 440.0],
      timpaniBeat: true,
    },
    {
      // Bar 2: Bbmaj7 — Sweeping horizon lift
      bass: 58.27, // Bb1
      fifth: 87.31, // F2
      brass: [116.54, 174.61, 293.66], // Bb2, F3, D4
      pad: [233.08, 293.66, 349.23, 440.0], // Bb3, D4, F4, A4
      arp: [293.66, 349.23, 440.0, 587.33, 440.0, 349.23, 523.25, 440.0],
      timpaniBeat: false,
    },
    {
      // Bar 3: Csus4 -> C — Anthemic championship surge
      bass: 65.41, // C2
      fifth: 98.0, // G2
      brass: [130.81, 196.0, 261.63, 329.63], // C3, G3, C4, E4
      pad: [261.63, 329.63, 392.0, 523.25], // C4, E4, G4, C5
      arp: [261.63, 392.0, 523.25, 392.0, 329.63, 392.0, 587.33, 523.25],
      timpaniBeat: true,
    },
    {
      // Bar 4: Gm9 -> A7sus4 — Dramatic tension & resolve back to Dm
      bass: 55.0, // A1
      fifth: 82.41, // E2
      brass: [110.0, 164.81, 220.0, 329.63], // A2, E3, A3, E4
      pad: [220.0, 293.66, 329.63, 440.0], // A3, D4, E4, A4
      arp: [220.0, 329.63, 440.0, 349.23, 329.63, 440.0, 554.37, 440.0],
      timpaniBeat: true,
    },
  ];

  // Sweeping Em / G / C / D Grand Tour Anatolian Map Theme (adventurous & dignified)
  private readonly mapProgression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      bass: 82.41, // E2
      fifth: 123.47, // B2
      brass: [164.81, 246.94, 329.63], // E3, B3, E4
      pad: [246.94, 329.63, 392.0, 493.88], // B3, E4, G4, B4
      arp: [329.63, 392.0, 493.88, 659.25, 493.88, 392.0, 587.33, 493.88],
      timpaniBeat: true,
    },
    {
      bass: 65.41, // C2
      fifth: 98.0, // G2
      brass: [130.81, 196.0, 329.63],
      pad: [261.63, 329.63, 392.0, 493.88],
      arp: [261.63, 392.0, 493.88, 659.25, 587.33, 493.88, 392.0, 493.88],
      timpaniBeat: false,
    },
    {
      bass: 98.0, // G2
      fifth: 146.83, // D3
      brass: [196.0, 293.66, 392.0],
      pad: [246.94, 293.66, 392.0, 493.88],
      arp: [293.66, 392.0, 493.88, 587.33, 659.25, 587.33, 493.88, 392.0],
      timpaniBeat: true,
    },
    {
      bass: 73.42, // D2
      fifth: 110.0, // A2
      brass: [146.83, 220.0, 293.66, 369.99],
      pad: [220.0, 293.66, 369.99, 440.0],
      arp: [293.66, 369.99, 440.0, 587.33, 523.25, 440.0, 369.99, 440.0],
      timpaniBeat: true,
    },
  ];

  // Warm Intimate Stable / Paddock Acoustic Theme (Am / F / C / G — calm & noble)
  private readonly stableProgression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      bass: 55.0, // A1
      fifth: 82.41, // E2
      brass: [164.81, 220.0, 261.63],
      pad: [220.0, 261.63, 329.63, 392.0],
      arp: [220.0, 329.63, 392.0, 440.0, 523.25, 440.0, 329.63, 392.0],
      timpaniBeat: false,
    },
    {
      bass: 87.31, // F2
      fifth: 130.81, // C3
      brass: [174.61, 220.0, 329.63],
      pad: [220.0, 261.63, 349.23, 440.0],
      arp: [261.63, 349.23, 440.0, 523.25, 440.0, 349.23, 261.63, 349.23],
      timpaniBeat: false,
    },
    {
      bass: 65.41, // C2
      fifth: 98.0, // G2
      brass: [130.81, 196.0, 261.63],
      pad: [261.63, 329.63, 392.0, 493.88],
      arp: [261.63, 329.63, 392.0, 523.25, 493.88, 392.0, 329.63, 392.0],
      timpaniBeat: false,
    },
    {
      bass: 98.0, // G2
      fifth: 146.83, // D3
      brass: [146.83, 196.0, 246.94],
      pad: [246.94, 293.66, 392.0, 440.0],
      arp: [246.94, 293.66, 392.0, 440.0, 392.0, 293.66, 329.63, 246.94],
      timpaniBeat: true,
    },
  ];

  // Energetic F#m / D / A / E Conditioning & Training Rhythm
  private readonly trainingProgression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      bass: 92.5, // F#2
      fifth: 138.59, // C#3
      brass: [185.0, 277.18, 369.99],
      pad: [220.0, 277.18, 369.99, 440.0],
      arp: [369.99, 440.0, 554.37, 440.0, 369.99, 554.37, 659.25, 554.37],
      timpaniBeat: true,
    },
    {
      bass: 73.42, // D2
      fifth: 110.0, // A2
      brass: [146.83, 220.0, 293.66],
      pad: [220.0, 293.66, 369.99, 440.0],
      arp: [293.66, 369.99, 440.0, 587.33, 440.0, 369.99, 554.37, 440.0],
      timpaniBeat: true,
    },
    {
      bass: 55.0, // A1
      fifth: 82.41, // E2
      brass: [110.0, 164.81, 277.18, 329.63],
      pad: [220.0, 277.18, 329.63, 440.0],
      arp: [329.63, 440.0, 554.37, 659.25, 554.37, 440.0, 329.63, 440.0],
      timpaniBeat: true,
    },
    {
      bass: 82.41, // E2
      fifth: 123.47, // B2
      brass: [164.81, 246.94, 329.63, 415.3],
      pad: [246.94, 329.63, 415.3, 493.88],
      arp: [329.63, 415.3, 493.88, 659.25, 554.37, 493.88, 415.3, 493.88],
      timpaniBeat: true,
    },
  ];

  // Celebratory triumphant Bb-Major / Eb-Major post-race podium theme (distinct from menu theme!)
  private readonly resultsProgression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      // Bar 1: Bbmaj7 — Warm triumphant fanfare
      bass: 58.27, // Bb1
      fifth: 87.31, // F2
      brass: [116.54, 174.61, 293.66, 349.23], // Bb2, F3, D4, F4
      pad: [233.08, 293.66, 349.23, 440.0], // Bb3, D4, F4, A4
      arp: [349.23, 466.16, 587.33, 698.46, 587.33, 466.16, 440.0, 587.33],
      timpaniBeat: true,
    },
    {
      // Bar 2: Ebmaj9 — Radiant stadium celebration lift
      bass: 77.78, // Eb2
      fifth: 116.54, // Bb2
      brass: [155.56, 233.08, 311.13, 392.0], // Eb3, Bb3, Eb4, G4
      pad: [311.13, 349.23, 392.0, 466.16], // Eb4, F4, G4, Bb4
      arp: [392.0, 466.16, 622.25, 783.99, 698.46, 622.25, 466.16, 587.33],
      timpaniBeat: false,
    },
    {
      // Bar 3: Cm9 — Noble silver glow
      bass: 65.41, // C2
      fifth: 98.0, // G2
      brass: [130.81, 196.0, 293.66, 392.0], // C3, G3, D4, G4
      pad: [261.63, 311.13, 392.0, 466.16], // C4, Eb4, G4, Bb4
      arp: [311.13, 392.0, 523.25, 587.33, 523.25, 466.16, 392.0, 523.25],
      timpaniBeat: true,
    },
    {
      // Bar 4: F7sus4 -> F9 — Uplifting cadence back to Bbmaj7
      bass: 87.31, // F2
      fifth: 130.81, // C3
      brass: [174.61, 261.63, 349.23, 440.0], // F3, C4, F4, A4
      pad: [261.63, 349.23, 392.0, 466.16], // C4, F4, G4, Bb4
      arp: [349.23, 440.0, 523.25, 698.46, 587.33, 523.25, 440.0, 523.25],
      timpaniBeat: false,
    },
  ];

  // Peaceful soothing post-race acoustic ambience (Fmaj7 -> Dm9 -> Bbmaj7 -> Csus4)
  private readonly calmPostraceProgression: {
    bass: number;
    fifth: number;
    brass: number[];
    pad: number[];
    arp: number[];
    timpaniBeat: boolean;
  }[] = [
    {
      bass: 87.31, // F2
      fifth: 130.81, // C3
      brass: [],
      pad: [220.0, 261.63, 329.63, 349.23],
      arp: [261.63, 349.23, 440.0, 523.25, 440.0, 349.23],
      timpaniBeat: false,
    },
    {
      bass: 73.42, // D2
      fifth: 110.0, // A2
      brass: [],
      pad: [220.0, 261.63, 329.63, 392.0],
      arp: [261.63, 329.63, 440.0, 523.25, 440.0, 329.63],
      timpaniBeat: false,
    },
    {
      bass: 58.27, // Bb1
      fifth: 87.31, // F2
      brass: [],
      pad: [233.08, 293.66, 349.23, 440.0],
      arp: [293.66, 349.23, 440.0, 587.33, 440.0, 349.23],
      timpaniBeat: false,
    },
    {
      bass: 65.41, // C2
      fifth: 98.0, // G2
      brass: [],
      pad: [261.63, 329.63, 392.0, 440.0],
      arp: [261.63, 349.23, 392.0, 523.25, 440.0, 392.0],
      timpaniBeat: false,
    },
  ];

  private ensureContext(): AudioContext | null {
    const sharedCtx = acquireSharedAudioContext();
    if (!sharedCtx) return null;
    if (!this.ctx || this.ctx !== sharedCtx) {
      this.ctx = sharedCtx;

      this.filterNode = this.ctx.createBiquadFilter();
      this.filterNode.type = 'lowpass';
      this.filterNode.frequency.value = 3400;
      this.filterNode.Q.value = 0.7;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 3.2;
      this.compressor.attack.value = 0.012;
      this.compressor.release.value = 0.22;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.80;
      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.36;

      // Concert-hall stereo reflection loop (warm lowpassed dual delay)
      const delayL = this.ctx.createDelay(1.0);
      const delayR = this.ctx.createDelay(1.0);
      delayL.delayTime.value = 0.24;
      delayR.delayTime.value = 0.37;

      const hallDamp = this.ctx.createBiquadFilter();
      hallDamp.type = 'lowpass';
      hallDamp.frequency.value = 1550;

      const fbL = this.ctx.createGain();
      const fbR = this.ctx.createGain();
      fbL.gain.value = 0.32;
      fbR.gain.value = 0.28;

      this.filterNode.connect(this.dryGain);
      this.dryGain.connect(this.compressor);

      this.filterNode.connect(delayL);
      delayL.connect(hallDamp);
      hallDamp.connect(this.wetGain);
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);
      delayR.connect(this.wetGain);

      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Build soft filtered noise buffer for orchestral cymbal/air swells & timpani transient
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 2.0);
      const nBuf = this.ctx.createBuffer(1, len, sampleRate);
      const data = nBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nBuf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getTargetGain(): number {
    if (!this.active || this.masterVolume <= 0.01) return 0.0001;
    const moodMult =
      this.mood === 'title'
        ? 0.36
        : this.mood === 'intro'
          ? 0.38
          : this.mood === 'results'
            ? 0.32
            : this.mood === 'calm_postrace'
              ? 0.22
              : this.mood === 'map'
                ? 0.30
                : this.mood === 'training'
                  ? 0.29
                  : this.mood === 'stable'
                    ? 0.26
                    : 0.28;
    return moodMult * this.masterVolume;
  }

  public isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public setMood(
    mood: 'intro' | 'title' | 'hub' | 'map' | 'stable' | 'training' | 'results' | 'calm_postrace'
  ) {
    if (mood !== this.mood) {
      if (
        mood === 'results' ||
        mood === 'calm_postrace' ||
        mood === 'map' ||
        mood === 'stable' ||
        mood === 'training'
      ) {
        this.chordIndex = 0;
      }
    }
    this.mood = mood;
    if (this.ctx && this.filterNode && this.masterGain && this.active && this.ctx.state === 'running') {
      const targetCutoff =
        mood === 'calm_postrace'
          ? 1450
          : mood === 'stable'
            ? 2250
            : mood === 'training'
              ? 4000
              : mood === 'map'
                ? 3600
                : 3400;
      this.filterNode.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.4);
      this.masterGain.gain.setTargetAtTime(this.getTargetGain(), this.ctx.currentTime, 0.45);
    }
  }

  public unlock() {
    unlockSharedAudioContext();
    if (!this.active) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const onReady = () => {
      if (!this.active || !this.ctx || !this.masterGain) return;
      this.masterGain.gain.setTargetAtTime(this.getTargetGain(), this.ctx.currentTime, 0.25);
      this.startLoop();
    };
    if (ctx.state === 'running') {
      onReady();
    } else {
      ctx.resume().then(onReady).catch(() => {});
    }
  }

  /**
   * Dramatic orchestral impact & rising brass crest for the opening logo/title animation.
   */
  public playIntroStinger(masterVolume: number) {
    this.masterVolume = Math.max(0, Math.min(1, masterVolume));
    if (this.masterVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.filterNode || !this.masterGain) return;

    const trigger = () => {
      if (!this.ctx || !this.filterNode || !this.masterGain) return;
      const now = this.ctx.currentTime + 0.03;
      this.masterGain.gain.setTargetAtTime(Math.max(this.getTargetGain(), 0.24 * this.masterVolume), now, 0.12);

      // Deep cinematic sub-drop boom
      const boomOsc = this.ctx.createOscillator();
      const boomGain = this.ctx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(118, now);
      boomOsc.frequency.exponentialRampToValueAtTime(38, now + 0.72);
      boomGain.gain.setValueAtTime(0.0001, now);
      boomGain.gain.linearRampToValueAtTime(0.65, now + 0.025);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
      boomOsc.connect(boomGain);
      boomGain.connect(this.filterNode);
      boomOsc.start(now);
      boomOsc.stop(now + 1.9);

      // Heroic brass fifth swell (D2 - A2 - D3 - A3 - F4)
      [73.42, 110.0, 146.83, 220.0, 349.23].forEach((freq, i) => {
        if (!this.ctx || !this.filterNode) return;
        const osc = this.ctx.createOscillator();
        const voiceFilter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();

        osc.type = i < 2 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        osc.detune.setValueAtTime(i % 2 === 0 ? -4 : 4, now);

        voiceFilter.type = 'lowpass';
        voiceFilter.frequency.setValueAtTime(260, now);
        voiceFilter.frequency.exponentialRampToValueAtTime(1950, now + 0.75);
        voiceFilter.frequency.exponentialRampToValueAtTime(640, now + 2.6);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(i < 2 ? 0.22 : 0.14, now + 0.35 + i * 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

        osc.connect(voiceFilter);
        voiceFilter.connect(g);
        g.connect(this.filterNode);
        osc.start(now);
        osc.stop(now + 2.9);
      });

      // Shimmering cymbal crest
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2400, now);
        bp.Q.value = 0.85;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.0001, now);
        ng.gain.linearRampToValueAtTime(0.11, now + 0.45);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.filterNode);
        src.start(now);
        src.stop(now + 2.25);
      }
    };

    if (ctx.state === 'running') {
      trigger();
    } else {
      ctx.resume().then(trigger).catch(() => {});
    }
  }

  public setState(
    inMenu: boolean,
    masterVolume: number,
    mood?: 'intro' | 'title' | 'hub' | 'map' | 'stable' | 'training' | 'results' | 'calm_postrace'
  ) {
    this.active = inMenu;
    this.masterVolume = Math.max(0, Math.min(1, masterVolume));
    if (mood) {
      if (
        mood !== this.mood &&
        (mood === 'results' ||
          mood === 'calm_postrace' ||
          mood === 'map' ||
          mood === 'stable' ||
          mood === 'training')
      ) {
        this.chordIndex = 0;
      }
      this.mood = mood;
    }

    if (!inMenu) {
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
      }
      if (this.timerId !== null) {
        window.clearInterval(this.timerId);
        this.timerId = null;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(this.getTargetGain(), ctx.currentTime, 0.45);
    if (ctx.state === 'running') {
      this.startLoop();
    } else {
      ctx
        .resume()
        .then(() => {
          if (this.active && this.ctx && this.ctx.state === 'running' && this.masterGain) {
            this.masterGain.gain.setTargetAtTime(this.getTargetGain(), this.ctx.currentTime, 0.45);
            this.startLoop();
          }
        })
        .catch(() => {});
    }
  }

  private startLoop() {
    if (this.timerId !== null) return;
    this.triggerCinematicBar();
    this.timerId = window.setInterval(() => {
      if (!this.active || !this.ctx || this.ctx.state !== 'running') return;
      this.triggerCinematicBar();
    }, 2800);
  }

  private triggerTimpani(time: number, accent = 1.0) {
    if (!this.ctx || !this.filterNode) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.38);

    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.42 * accent, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.85);

    osc.connect(g);
    g.connect(this.filterNode);
    osc.start(time);
    osc.stop(time + 0.9);

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, time);
      ng.gain.linearRampToValueAtTime(0.11 * accent, time + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
      nSrc.connect(lp);
      lp.connect(ng);
      ng.connect(this.filterNode);
      nSrc.onended = () => {
        nSrc.disconnect();
        lp.disconnect();
        ng.disconnect();
      };
      nSrc.start(time);
      nSrc.stop(time + 0.16);
    }
  }

  private triggerCinematicBar() {
    if (!this.ctx || !this.filterNode || !this.active) return;
    if (this.ctx.state !== 'running') return;

    const activeProg =
      this.mood === 'calm_postrace'
        ? this.calmPostraceProgression
        : this.mood === 'results'
          ? this.resultsProgression
          : this.mood === 'map'
            ? this.mapProgression
            : this.mood === 'stable'
              ? this.stableProgression
              : this.mood === 'training'
                ? this.trainingProgression
                : this.progression;
    const bar = activeProg[this.chordIndex % activeProg.length];
    const barNum = this.chordIndex;
    this.chordIndex += 1;

    const isCalmPost = this.mood === 'calm_postrace';
    const isResultsMood = this.mood === 'results';
    const isStableMood = this.mood === 'stable' || isCalmPost;
    const isTrainingMood = this.mood === 'training';
    const now = this.ctx.currentTime + 0.04;
    const barDur = 2.8;
    const tailDur = 3.45;

    // 1. Deep Sub-Bass & Cello Octave Anchor
    [bar.bass, bar.fifth].forEach((freq, idx) => {
      if (!this.ctx || !this.filterNode) return;
      const subOsc = this.ctx.createOscillator();
      const celloOsc = this.ctx.createOscillator();
      const celloFilter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(freq, now);

      celloOsc.type = isResultsMood || isStableMood ? 'triangle' : 'sawtooth';
      celloOsc.frequency.setValueAtTime(freq * 2, now);
      celloOsc.detune.setValueAtTime(idx === 0 ? -4 : 4, now);

      celloFilter.type = 'lowpass';
      celloFilter.frequency.setValueAtTime(isStableMood ? 190 : 220, now);
      celloFilter.frequency.linearRampToValueAtTime(
        isResultsMood ? 880 : isStableMood ? 520 : 740,
        now + 0.95
      );
      celloFilter.frequency.linearRampToValueAtTime(280, now + tailDur);

      const peak =
        idx === 0
          ? isResultsMood
            ? 0.22
            : isStableMood
              ? 0.20
              : 0.28
          : isResultsMood || isStableMood
            ? 0.13
            : 0.16;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.28);
      g.gain.setValueAtTime(peak * 0.85, now + barDur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, now + tailDur);

      subOsc.connect(g);
      celloOsc.connect(celloFilter);
      celloFilter.connect(g);
      g.connect(this.filterNode);

      subOsc.start(now);
      celloOsc.start(now);
      subOsc.stop(now + tailDur + 0.05);
      celloOsc.stop(now + tailDur + 0.05);
    });

    // 2. Warm French Horn / Celebratory Brass Swells (attenuated in peaceful stable mood)
    const brassScale = isStableMood ? 0.55 : isTrainingMood ? 0.88 : 1.0;
    bar.brass.forEach((freq, idx) => {
      if (!this.ctx || !this.filterNode) return;
      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      const hornFilter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();

      oscA.type = isStableMood || (isResultsMood && idx >= 2) ? 'triangle' : 'sawtooth';
      oscB.type = isStableMood || (isResultsMood && idx >= 2) ? 'triangle' : 'sawtooth';
      oscA.frequency.setValueAtTime(freq, now);
      oscB.frequency.setValueAtTime(freq, now);
      oscA.detune.setValueAtTime(-5.5, now);
      oscB.detune.setValueAtTime(5.5, now);

      hornFilter.type = 'lowpass';
      hornFilter.Q.value = 1.05;
      hornFilter.frequency.setValueAtTime(isResultsMood ? 340 : 250, now);
      hornFilter.frequency.exponentialRampToValueAtTime(
        isResultsMood ? 1750 : isStableMood ? 920 : 1480,
        now + 1.05
      );
      hornFilter.frequency.exponentialRampToValueAtTime(520, now + tailDur);

      const peak = ((isResultsMood ? 0.056 : 0.064) - idx * 0.007) * brassScale;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(Math.max(0.016, peak), now + 0.52);
      g.gain.exponentialRampToValueAtTime(0.0001, now + tailDur);

      oscA.connect(hornFilter);
      oscB.connect(hornFilter);
      hornFilter.connect(g);
      g.connect(this.filterNode);

      oscA.onended = () => {
        oscA.disconnect();
        oscB.disconnect();
        hornFilter.disconnect();
        g.disconnect();
      };
      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + tailDur + 0.05);
      oscB.stop(now + tailDur + 0.05);
    });

    // 3. Lush Upper Strings / Choir Pad
    bar.pad.forEach((freq, idx) => {
      if (!this.ctx || !this.filterNode) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(idx % 2 === 0 ? 3.5 : -3.5, now);

      const delay = idx * 0.06;
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(
        isResultsMood ? 0.078 : isStableMood ? 0.082 : 0.068,
        now + delay + 0.65
      );
      g.gain.exponentialRampToValueAtTime(0.0001, now + tailDur);

      osc.connect(g);
      g.connect(this.filterNode);
      osc.start(now + delay);
      osc.stop(now + tailDur + 0.05);
    });

    // 4. Driving Equestrian String Ostinato / Harp Plucks / Bright Chimes
    const stepDur = barDur / bar.arp.length;
    bar.arp.forEach((freq, stepIdx) => {
      if (!this.ctx || !this.filterNode) return;
      const stepTime = now + stepIdx * stepDur;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isResultsMood || isStableMood ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, stepTime);

      const accent = stepIdx % 2 === 0 ? 1.0 : 0.72;
      const ostinatoLevel = isResultsMood ? 0.076 : isTrainingMood ? 0.084 : isStableMood ? 0.066 : 0.068;
      g.gain.setValueAtTime(0.0001, stepTime);
      g.gain.linearRampToValueAtTime(ostinatoLevel * accent, stepTime + 0.018);
      g.gain.exponentialRampToValueAtTime(
        0.0001,
        stepTime + stepDur * (isResultsMood || isStableMood ? 1.5 : 1.15)
      );

      osc.connect(g);
      g.connect(this.filterNode);
      osc.start(stepTime);
      osc.stop(stepTime + stepDur * 1.55);
    });

    // 5. Cinematic Timpani Pulse (disabled completely in calm_postrace mood)
    if (bar.timpaniBeat && !isCalmPost) {
      this.triggerTimpani(now, isResultsMood ? 0.62 : isStableMood ? 0.42 : 0.95);
    }
    if (isTrainingMood) {
      this.triggerTimpani(now + barDur * 0.5, 0.68);
    } else if (!isResultsMood && !isStableMood && !isCalmPost && barNum % 4 === 3) {
      this.triggerTimpani(now + barDur * 0.5, 0.65);
      this.triggerTimpani(now + barDur * 0.75, 0.85);
    }
  }
}

/**
 * Tactile console UI feedback click/confirm/back tones synchronized with the shared WebAudio context.
 */
export function playUiSound(
  kind: 'nav' | 'confirm' | 'back' | 'tab' = 'nav',
  masterVolume = 0.75,
  muted = false
) {
  if (muted || masterVolume <= 0.02) return;
  const ctx = unlockSharedAudioContext();
  if (!ctx) return;

  const fire = () => {
    if (ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.005;
    const vol = Math.min(0.18, 0.11 * masterVolume);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    if (kind === 'confirm') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(780, t + 0.085);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 1.15, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    } else if (kind === 'back') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.exponentialRampToValueAtTime(260, t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.9, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.095);
    } else if (kind === 'tab') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, t);
      osc.frequency.exponentialRampToValueAtTime(740, t + 0.045);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.72, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.065);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(480, t);
      osc.frequency.exponentialRampToValueAtTime(590, t + 0.055);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol * 0.85, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.08);
    }
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  };

  if (ctx.state === 'running') {
    fire();
  } else {
    ctx.resume().then(fire).catch(() => {});
  }
}

export const menuMusicEngine = new MenuMusicEngine();
export { CommentaryEngine as DynamicCommentaryEngine };
