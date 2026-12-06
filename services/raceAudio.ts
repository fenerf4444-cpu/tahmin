/**
 * Procedural Web Audio API soundscape for the 3D Horse Race Broadcast:
 * - Starting Gate metallic bell
 * - Galloping hoofbeats synchronized to pack cadence
 * - Grandstand crowd roar swelling on the home stretch
 */
class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private nextHoofTime = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && this.crowdGain && this.ctx) {
      this.crowdGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playStartingBell() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Dual metallic bell harmonics
    [880, 1318.5, 1760, 2489].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.14 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.4);
    });

    this.startCrowdBed();
  }

  private startCrowdBed() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || this.crowdGain) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0.02;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.crowdFilter = filter;
    this.crowdGain = gain;
  }

  public updateLoop(isRunning: boolean, progress: number, speedRatio: number) {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    if (!isRunning) {
      if (this.crowdGain) {
        this.crowdGain.gain.setTargetAtTime(0.0, now, 0.2);
      }
      return;
    }

    // Swell stadium crowd roar as pack enters home straight (> 60%)
    if (this.crowdGain && this.crowdFilter) {
      const excitement = progress > 0.55 ? Math.min(1, (progress - 0.55) / 0.38) : 0.1;
      const targetVol = 0.03 + excitement * 0.16;
      this.crowdGain.gain.setTargetAtTime(targetVol, now, 0.15);
      this.crowdFilter.frequency.setTargetAtTime(480 + excitement * 750, now, 0.2);
    }

    // Trigger rhythmic hoof thuds
    if (now >= this.nextHoofTime && speedRatio > 0.2) {
      const interval = Math.max(0.085, 0.22 - speedRatio * 0.09);
      this.nextHoofTime = now + interval;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260 + Math.random() * 140;

      const gain = this.ctx.createGain();
      const vol = 0.06 + Math.random() * 0.04;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now, Math.random() * 1.2, 0.08);
    }
  }

  public playShutterClick() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // Sharp mechanical mirror/shutter transient (two quick clicks ~35ms apart)
    [0, 0.042].forEach((offset, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer!;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = idx === 0 ? 2400 : 1850;
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(idx === 0 ? 0.28 : 0.2, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + offset, 0.1 + idx * 0.2, 0.05);
    });
  }

  public playFinishChime() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.08, now + i * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + i * 0.07 + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.65);
    });
  }

  public stopAll() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.crowdGain = null;
      this.crowdFilter = null;
      this.noiseBuffer = null;
    }
  }
}

export const raceAudio = new RaceAudioEngine();
