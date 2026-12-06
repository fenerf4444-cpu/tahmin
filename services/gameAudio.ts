import { PastRace } from '../types';
import { CommentaryUrgency } from './gameCommentary';
import { GameAudioMix } from './gameTypes';

/**
 * Pure Web Audio 3-channel dynamic stadium mixer:
 * - Zero AI voice / zero synthetic TTS
 * - Call-to-post brass bugle fanfare, hydraulic gate latch + starting bell
 * - Surface & wetness-calibrated hoofbeats + mud splash
 * - Grandstand crowd swell + TV broadcast commentary ticker chime + photo-finish shutter
 */
class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private hoovesGain: GainNode | null = null;
  private jockeyGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private nextHoofTime = 0;

  private mix: GameAudioMix = {
    master: 0.85,
    crowd: 0.8,
    hooves: 0.9,
    jockey: 0.85,
    muted: false,
    spikerFx: true,
    ttsEnabled: false,
  };

  private ensureContext(): AudioContext | null {
    if (this.mix.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.masterGain || !this.compressor) {
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.005;
      comp.release.value = 0.18;

      const master = this.ctx.createGain();
      master.gain.value = this.mix.muted ? 0 : this.mix.master;

      const hoovesBus = this.ctx.createGain();
      hoovesBus.gain.value = this.mix.hooves;

      const jockeyBus = this.ctx.createGain();
      jockeyBus.gain.value = this.mix.jockey;

      hoovesBus.connect(master);
      jockeyBus.connect(master);
      master.connect(comp);
      comp.connect(this.ctx.destination);

      this.compressor = comp;
      this.masterGain = master;
      this.hoovesGain = hoovesBus;
      this.jockeyGain = jockeyBus;
    }

    if (!this.noiseBuffer) {
      const sr = this.ctx.sampleRate;
      const len = sr * 2;
      const buf = this.ctx.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099;
        b1 = 0.963 * b1 + w * 0.296;
        b2 = 0.57 * b2 + w * 1.052;
        ch[i] = (b0 + b1 + b2 + w * 0.184) * 0.12;
      }
      this.noiseBuffer = buf;
    }

    return this.ctx;
  }

  private lastNeighTime = 0;
  private lastHeartbeatTime = 0;
  private ttsDuckUntil = 0;

  public setMix(nextMix: GameAudioMix): void {
    this.mix = { ...nextMix };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(nextMix.muted ? 0 : nextMix.master, now, 0.06);
    }
    if (this.hoovesGain) {
      this.hoovesGain.gain.setTargetAtTime(nextMix.hooves, now, 0.06);
    }
    if (this.jockeyGain) {
      this.jockeyGain.gain.setTargetAtTime(nextMix.jockey, now, 0.06);
    }
    if (this.crowdGain && nextMix.muted) {
      this.crowdGain.gain.setTargetAtTime(0, now, 0.06);
    }
  }

  /** Classic hippodrome Call-to-Post brass bugle motif when countdown begins */
  public playCallToPostFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const notes: Array<[number, number, number]> = [
      [523.25, 0.0, 0.14],
      [659.25, 0.15, 0.14],
      [783.99, 0.30, 0.16],
      [1046.5, 0.48, 0.34],
    ];
    notes.forEach(([freq, offset, dur]) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + offset);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.linearRampToValueAtTime(0.055 * this.mix.crowd, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + offset + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.03);
    });
  }

  public playStartingBell(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Hydraulic start-gate latch snap
    if (this.noiseBuffer) {
      const latch = ctx.createBufferSource();
      latch.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 950;
      bp.Q.value = 1.4;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0.001, now);
      lg.gain.linearRampToValueAtTime(0.2, now + 0.01);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      latch.connect(bp);
      bp.connect(lg);
      lg.connect(this.masterGain);
      latch.start(now, 0.1, 0.16);
    }

    // Electric stadium starting bell
    [880, 1318.5, 1760, 2489].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.14 / (idx + 1), now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.35);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 1.4);
    });
    this.startCrowdBed();
  }

  private startCrowdBed(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain || this.crowdGain) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 500;
    filter.Q.value = 0.72;

    const gain = ctx.createGain();
    gain.gain.value = 0.02 * this.mix.crowd;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.crowdFilter = filter;
    this.crowdGain = gain;
  }

  /** Crisp broadcast ticker chime + optional Turkish Web Speech commentary (WebView-safe) */
  public playCommentaryCue(urgency: CommentaryUrgency = 'normal', text?: string): void {
    if (this.mix.muted) return;
    if (this.mix.spikerFx !== false) {
      const ctx = this.ensureContext();
      if (ctx && this.jockeyGain) {
        const now = ctx.currentTime;
        const freqs =
          urgency === 'climax'
            ? [880, 1174.66]
            : urgency === 'high'
              ? [740, 987.77]
              : [659.25];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + idx * 0.065);
          g.gain.setValueAtTime(0.0001, now + idx * 0.065);
          g.gain.linearRampToValueAtTime(urgency === 'climax' ? 0.065 : 0.042, now + idx * 0.065 + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0004, now + idx * 0.065 + 0.22);
          osc.connect(g);
          g.connect(this.jockeyGain!);
          osc.start(now + idx * 0.065);
          osc.stop(now + idx * 0.065 + 0.24);
        });
      }
    }
    if (text && this.mix.ttsEnabled) {
      this.speakCommentary(text);
    }
  }

  public speakCommentary(text: string): void {
    if (!this.mix.ttsEnabled || this.mix.muted || !text) return;
    try {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
      if (synth.speaking) {
        synth.cancel();
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'tr-TR';
      utter.rate = 1.08;
      utter.pitch = 1.02;
      utter.volume = Math.max(0.1, Math.min(1, this.mix.master));
      this.ttsDuckUntil = performance.now() + 2600;
      synth.speak(utter);
    } catch {
      // Safe fallback: subtitle strip continues if WebView/browser lacks Web Speech
    }
  }

  public playCountdownTick(isGreenWindow = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isGreenWindow ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGreenWindow ? 1046.5 : 587.33, now);
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(isGreenWindow ? 0.11 : 0.06, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, now + (isGreenWindow ? 0.2 : 0.12));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playHorseNeigh(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.jockeyGain) return;
    const now = ctx.currentTime;
    if (now - this.lastNeighTime < 6.0) return; // 6s cooldown per EK E
    this.lastNeighTime = now;

    const osc = ctx.createOscillator();
    const vibrato = ctx.createOscillator();
    const vibGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.linearRampToValueAtTime(740, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.45);

    vibrato.frequency.value = 18;
    vibGain.gain.value = 34;
    vibrato.connect(vibGain);
    vibGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.value = 1150;
    filter.Q.value = 2.4;

    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.48);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.jockeyGain);
    osc.start(now);
    vibrato.start(now);
    osc.stop(now + 0.5);
    vibrato.stop(now + 0.5);
  }

  public playHeartbeat(bpm: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.mix.muted) return;
    const now = ctx.currentTime;
    const period = 60 / Math.max(55, Math.min(165, bpm));
    if (now - this.lastHeartbeatTime < period) return;
    this.lastHeartbeatTime = now;

    [0, 0.14].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 64 : 54, now + offset);
      osc.frequency.exponentialRampToValueAtTime(34, now + offset + 0.11);
      g.gain.setValueAtTime(0.0005, now + offset);
      g.gain.linearRampToValueAtTime((idx === 0 ? 0.11 : 0.08) * this.mix.master, now + offset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.13);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.14);
    });
  }

  public playPhotoShutter(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    src.start(now, 0.2, 0.08);
  }

  public playJockeySprintCue(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.jockeyGain) return;
    const now = ctx.currentTime;

    // Crisp whip snap + saddle leather pop
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.frequency.exponentialRampToValueAtTime(2800, now + 0.09);
    bp.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.jockeyGain);
    src.start(now, Math.random() * 0.8, 0.16);
  }

  public playContactBump(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.hoovesGain) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.hoovesGain);
    src.start(now, Math.random() * 0.5, 0.13);
  }

  public playFinishChime(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.0005, now + i * 0.07);
      gain.gain.linearRampToValueAtTime(0.085, now + i * 0.07 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + i * 0.07 + 0.55);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.6);
    });
  }

  public updateLoop(
    isRunning: boolean,
    progress: number,
    speedRatio: number,
    surfaceType: PastRace['surfaceType'],
    isWet = false
  ): void {
    if (this.mix.muted || !this.ctx || !this.noiseBuffer || !this.hoovesGain) return;
    const now = this.ctx.currentTime;

    if (!isRunning) {
      if (this.crowdGain) {
        this.crowdGain.gain.setTargetAtTime(0, now, 0.15);
      }
      return;
    }

    if (this.crowdGain && this.crowdFilter) {
      const excitement = progress > 0.5 ? Math.min(1, (progress - 0.5) / 0.42) : 0.12;
      const duckFactor = typeof performance !== 'undefined' && performance.now() < this.ttsDuckUntil ? 0.62 : 1.0; // -4 dB during spiker TTS
      const targetVol = (0.025 + excitement * 0.15) * this.mix.crowd * duckFactor;
      this.crowdGain.gain.setTargetAtTime(targetVol, now, 0.14);
      this.crowdFilter.frequency.setTargetAtTime(460 + excitement * 780, now, 0.18);
    }

    // Surface- & wetness-sensitive hoofbeat cadence
    if (now >= this.nextHoofTime && speedRatio > 0.25) {
      const interval = Math.max(0.08, 0.21 - speedRatio * 0.088);
      this.nextHoofTime = now + interval;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      if (surfaceType === 'ÇİM') {
        filter.type = 'lowpass';
        filter.frequency.value = (isWet ? 280 : 210) + Math.random() * 90;
      } else if (surfaceType === 'SENTETİK') {
        filter.type = 'bandpass';
        filter.frequency.value = 420 + Math.random() * 160;
        filter.Q.value = 1.2;
      } else {
        filter.type = 'lowpass';
        filter.frequency.value = (isWet ? 380 : 310) + Math.random() * 140;
      }

      const gain = this.ctx.createGain();
      const vol = (0.065 + Math.random() * 0.04) * (surfaceType === 'ÇİM' ? 0.9 : 1.05);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isWet ? 0.095 : 0.075));

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.hoovesGain);
      src.start(now, Math.random() * 1.1, 0.1);
    }
  }

  public stopAll(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.compressor = null;
      this.masterGain = null;
      this.crowdGain = null;
      this.crowdFilter = null;
      this.hoovesGain = null;
      this.jockeyGain = null;
      this.noiseBuffer = null;
    }
  }
}

export const gameAudio = new GameAudioEngine();
