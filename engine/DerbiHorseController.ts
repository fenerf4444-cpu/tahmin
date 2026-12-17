import * as THREE from 'three';

export type FootfallLeg = 'fl' | 'fr' | 'rl' | 'rr';

export interface DerbiClipMeta {
  name: string;
  loop: boolean;
  durationSec: number;
  strideHz: number;
  strides: number;
  speedMps: number;
  rootMotion?: boolean;
  note?: string;
}

export interface DerbiMeta {
  version: string;
  fps: number;
  clips: DerbiClipMeta[];
  footfallPhases?: Record<'walk' | 'trot' | 'canter' | 'gallop', number[]>;
  legOrder?: FootfallLeg[];
  armRig?: boolean;
}

export interface HorseControlState {
  rein?: boolean;
  push?: boolean;
  sprint?: boolean;
  tired?: boolean;
}

export const GAIT_TABLE = [
  { name: 'walk' as const, v: [0, 2.5] as const, hz: [0.7, 1.1] as const },
  { name: 'trot' as const, v: [2.5, 5.5] as const, hz: [1.3, 1.6] as const },
  { name: 'canter' as const, v: [5.5, 9.5] as const, hz: [1.55, 1.9] as const },
  { name: 'gallop' as const, v: [9.5, 19] as const, hz: [2.05, 2.4] as const },
];

export function gaitFor(v: number): 'walk' | 'trot' | 'canter' | 'gallop' {
  for (const g of GAIT_TABLE) {
    if (v < g.v[1]) return g.name;
  }
  return 'gallop';
}

export function strideHz(v: number): number {
  for (const g of GAIT_TABLE) {
    if (v < g.v[1]) {
      const t = Math.min(1, Math.max(0, (v - g.v[0]) / (g.v[1] - g.v[0])));
      return g.hz[0] + (g.hz[1] - g.hz[0]) * t;
    }
  }
  return 2.4;
}

const FADE_GAIT_SEC = 0.18;
const FADE_GALLOP_SEC = 0.13;
const FADE_WHIP_SEC = 0.10;
const CLIP_HOLD_SEC = 0.095;

export class DerbiHorseController {
  public readonly model: THREE.Object3D;
  public readonly mixer: THREE.AnimationMixer;
  public readonly meta: DerbiMeta;
  public current: string | null = null;
  public whipping = false;
  public phase = 0;

  private readonly clipHz: Record<string, number>;
  private readonly clipStrides: Record<string, number>;
  private readonly actions: Record<string, THREE.AnimationAction> = {};
  private readonly footfallListeners: Array<(leg: FootfallLeg) => void> = [];
  private currentV = 0;
  private currentState: HorseControlState = {};
  private clipAgeSec = 1;
  private readonly onFinishedBound: (e: { action: THREE.AnimationAction }) => void;

  constructor(model: THREE.Object3D, clips: THREE.AnimationClip[], meta: DerbiMeta) {
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    this.meta = meta;
    this.clipHz = Object.fromEntries(meta.clips.map((c) => [c.name, c.strideHz || 1]));
    this.clipStrides = Object.fromEntries(meta.clips.map((c) => [c.name, c.strides || 1]));

    for (const c of clips) {
      const action = this.mixer.clipAction(c);
      const cm = meta.clips.find((x) => x.name === c.name);
      if (cm && !cm.loop) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = false;
      }
      this.actions[c.name] = action;
    }

    this.onFinishedBound = (e) => {
      if (e.action === this.actions.gallop_whip && this.whipping) {
        this.whipping = false;
        this.playClip(this.selectLocoClip(this.currentV, this.currentState), true);
      }
    };
    this.mixer.addEventListener('finished', this.onFinishedBound);
    this.playClip('idle', false);
  }

  public onFootfall(cb: (leg: FootfallLeg) => void): () => void {
    this.footfallListeners.push(cb);
    return () => {
      const idx = this.footfallListeners.indexOf(cb);
      if (idx >= 0) this.footfallListeners.splice(idx, 1);
    };
  }

  public whip(): boolean {
    if (this.whipping || this.currentV < 9.2) return false;
    if (!this.actions.gallop_whip) return false;
    this.whipping = true;
    this.playClip('gallop_whip', true);
    return true;
  }

  public update(rawDt: number, v: number, state: HorseControlState = {}): void {
    const dt = Math.max(0, Math.min(0.06, Number.isFinite(rawDt) ? rawDt : 0));
    this.currentV = v;
    this.currentState = state;
    this.clipAgeSec += dt;

    const hz = v > 0.15 ? strideHz(v) : 0;
    const prev = this.phase;
    if (dt > 0) {
      this.phase = (this.phase + hz * dt) % 1;
    }

    if (hz > 0 && dt > 0 && this.footfallListeners.length > 0) {
      const g = gaitFor(v);
      const ff = this.meta.footfallPhases?.[g];
      const order: FootfallLeg[] = this.meta.legOrder ?? ['fl', 'fr', 'rl', 'rr'];
      if (ff) {
        for (let i = 0; i < ff.length; i++) {
          const p = ff[i]!;
          const crossed =
            prev <= this.phase ? p > prev && p <= this.phase : p > prev || p <= this.phase;
          if (crossed) {
            const leg = order[i] ?? 'fl';
            for (let k = 0; k < this.footfallListeners.length; k++) {
              this.footfallListeners[k]!(leg);
            }
          }
        }
      }
    }

    if (this.whipping && (state.tired || v < 7.0)) {
      this.whipping = false;
    }

    if (!this.whipping) {
      const want = this.selectLocoClip(v, state);
      if (want !== this.current) {
        const urgentSwitch = this.current === 'idle' || want === 'idle' || Boolean(state.tired);
        if (urgentSwitch || this.clipAgeSec >= CLIP_HOLD_SEC) {
          this.playClip(want, true);
        }
      }
    }

    const active = this.current ? this.actions[this.current] : undefined;
    if (active && this.current) {
      const ch = this.clipHz[this.current] ?? 0;
      const ratio = hz > 0 && ch > 0 ? hz / ch : 1;
      active.timeScale = THREE.MathUtils.clamp(ratio, 0.68, 1.30);
    }
    this.mixer.update(dt);
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const jockeyHead = this.model.getObjectByName('jockey_head');
    if (jockeyHead) {
      jockeyHead.getWorldPosition(out);
      return out;
    }
    const horseHead = this.model.getObjectByName('head');
    if (horseHead) {
      horseHead.getWorldPosition(out);
      return out;
    }
    return this.model.getWorldPosition(out);
  }

  private selectLocoClip(v: number, s: HorseControlState): string {
    if (s.tired) {
      return v < 2.5 ? (v < 0.15 ? 'idle' : 'walk_tired') : 'cooldown_trot_tired';
    }
    if (v < 0.15) return 'idle';
    const g = gaitFor(v);
    if (g !== 'gallop') return g;
    if (s.rein) return 'gallop_rein';
    if (s.push) return 'gallop_push';
    if (s.sprint || v > 16.8) return 'gallop_sprint';
    return 'gallop';
  }

  private playClip(name: string, fade: boolean): void {
    const next = this.actions[name];
    if (!next) return;
    const prevName = this.current;
    const prev = prevName ? this.actions[prevName] : null;

    // Stop any older residual fading actions so >=3 clips never deform bone transforms
    for (const [k, act] of Object.entries(this.actions)) {
      if (k !== name && k !== prevName) {
        act.stop();
        act.setEffectiveWeight(0);
      }
    }

    next.reset();
    const strides = this.clipStrides[name] || 1;
    next.time =
      name === 'gallop_whip'
        ? 0
        : (this.phase / strides) * next.getClip().duration;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();

    if (prev && prev !== next && fade) {
      const bothGallop = prevName?.startsWith('gallop') && name.startsWith('gallop');
      const fadeSec =
        name === 'gallop_whip'
          ? FADE_WHIP_SEC
          : bothGallop
            ? FADE_GALLOP_SEC
            : FADE_GAIT_SEC;
      next.crossFadeFrom(prev, fadeSec, false);
    } else if (prev && prev !== next) {
      prev.stop();
      prev.setEffectiveWeight(0);
    }
    this.current = name;
    this.clipAgeSec = 0;
  }

  public dispose(): void {
    this.mixer.removeEventListener('finished', this.onFinishedBound);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
