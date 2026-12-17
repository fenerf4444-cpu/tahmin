/**
 * DERBİ ARENA — At & Jokey hareket denetleyicisi (three.js, motor bağımsız mantık)
 *
 * derbi_at_jokey.glb içindeki pişirilmiş klipleri hıza göre karıştırır:
 *   idle · walk · trot · canter · gallop · gallop_sprint · gallop_rein · gallop_push ·
 *   gallop_whip (tek seferlik) · cooldown_trot_tired · walk_tired
 *
 * Kurallar (başka motora taşırken de aynısını uygulayın):
 *  1) Klipler YERİNDE koşar (root motion yok). Atı oyun kodu ilerletir: konum += yön × hız × dt.
 *  2) Ayak kaymasın diye klip hızı adım frekansına bağlanır:
 *        timeScale = strideHz(v) / klip_strideHz      (klip_strideHz meta dosyasında)
 *  3) Gait eşikleri: walk < 2.5 m/s ≤ trot < 5.5 ≤ canter < 9.5 ≤ gallop. Geçişlerde 0.25 sn çapraz geçiş.
 *  4) Kırbaç: gallop_whip tek seferlik oynatılır, bitince dörtnala geri döner. Tüm klipler faz 0'da
 *     arka-sol toynak basışıyla başlar, bu yüzden faz korunarak geçilir (adım bozulmaz).
 *  5) Ses/toz: footfallPhases (meta) — bir bacak fazı geçince toynak sesi + toz çıkar.
 */
import * as THREE from 'three';

/** Gerçek at değerleri (Hz): hız → adım frekansı, gait içinde doğrusal. */
export const GAIT_TABLE = [
  { name: 'walk', v: [0, 2.5], hz: [0.7, 1.1] },
  { name: 'trot', v: [2.5, 5.5], hz: [1.3, 1.6] },
  { name: 'canter', v: [5.5, 9.5], hz: [1.55, 1.9] },
  { name: 'gallop', v: [9.5, 19], hz: [2.05, 2.4] },
];
export function gaitFor(v) {
  for (const g of GAIT_TABLE) if (v < g.v[1]) return g.name;
  return 'gallop';
}
export function strideHz(v) {
  for (const g of GAIT_TABLE) {
    if (v < g.v[1]) {
      const t = Math.min(1, Math.max(0, (v - g.v[0]) / (g.v[1] - g.v[0])));
      return g.hz[0] + (g.hz[1] - g.hz[0]) * t;
    }
  }
  return 2.4;
}

const FADE = 0.25;

export class HorseController {
  /**
   * @param {THREE.Object3D} model  SkeletonUtils.clone(gltf.scene) — her at için ayrı kopya
   * @param {THREE.AnimationClip[]} clips gltf.animations
   * @param {object} meta gltf.scene.userData.derbiArena (GLB içine gömülü) veya .meta.json
   */
  constructor(model, clips, meta) {
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    this.meta = meta;
    this.clipHz = Object.fromEntries(meta.clips.map((c) => [c.name, c.strideHz || 1]));
    this.clipStrides = Object.fromEntries(meta.clips.map((c) => [c.name, c.strides || 1]));
    this.actions = {};
    for (const c of clips) {
      const a = this.mixer.clipAction(c);
      const m = meta.clips.find((x) => x.name === c.name);
      if (m && !m.loop) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions[c.name] = a;
    }
    this.current = null;
    this.whipping = false;
    this.phase = 0; // adım fazı 0..1 (faz 0 = arka-sol basışı)
    this.listeners = { footfall: [] };
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.actions.gallop_whip) {
        this.whipping = false;
        this._play(this._locoClip(this._v, this._state), true);
      }
    });
    this._v = 0;
    this._state = {};
    this._play('idle', false);
  }

  /** Toynak basışı dinleyicisi: cb(legName) — 'fl' | 'fr' | 'rl' | 'rr' */
  onFootfall(cb) {
    this.listeners.footfall.push(cb);
  }

  /** Kırbaç (tek seferlik). Yalnızca dörtnalda anlamlıdır. */
  whip() {
    if (this.whipping || this._v < 9.5) return false;
    this.whipping = true;
    this._play('gallop_whip', true);
    return true;
  }

  /**
   * Her kare çağırın.
   * @param {number} dt saniye (yavaş çekimde ölçeklenmiş dt verin)
   * @param {number} v  m/s — oyunun/simülasyonun hızı
   * @param {{rein?:boolean, push?:boolean, sprint?:boolean, tired?:boolean}} state
   */
  update(dt, v, state = {}) {
    this._v = v;
    this._state = state;
    const hz = v > 0.15 ? strideHz(v) : 0;
    const prev = this.phase;
    this.phase = (this.phase + hz * dt) % 1;
    // ayak basış olayları
    if (hz > 0) {
      const g = gaitFor(v);
      const ff = this.meta.footfallPhases?.[g];
      const order = this.meta.legOrder || ['fl', 'fr', 'rl', 'rr'];
      if (ff)
        ff.forEach((p, i) => {
          const crossed = prev <= this.phase ? p > prev && p <= this.phase : p > prev || p <= this.phase;
          if (crossed) for (const cb of this.listeners.footfall) cb(order[i]);
        });
    }
    if (!this.whipping) {
      const want = this._locoClip(v, state);
      if (want !== this.current) this._play(want, true);
    }
    // ayak kaymasını önle: klip oynatma hızı = istenen adım frekansı / klibin adım frekansı
    const a = this.actions[this.current];
    if (a) {
      const ch = this.clipHz[this.current];
      a.timeScale = hz > 0 && ch > 0 ? hz / ch : 1;
    }
    this.mixer.update(dt);
  }

  _locoClip(v, s) {
    if (s.tired) return v < 2.5 ? (v < 0.15 ? 'idle' : 'walk_tired') : 'cooldown_trot_tired';
    if (v < 0.15) return 'idle';
    const g = gaitFor(v);
    if (g !== 'gallop') return g;
    if (s.rein) return 'gallop_rein';
    if (s.push) return 'gallop_push';
    if (s.sprint || v > 16.8) return 'gallop_sprint';
    return 'gallop';
  }

  _play(name, fade) {
    const next = this.actions[name];
    if (!next) return;
    const prev = this.current ? this.actions[this.current] : null;
    next.reset();
    // fazı koru: klip içindeki zamanı mevcut adım fazına hizala (kırbaç hemen başlar: zaman 0, kısa geçiş)
    const strides = this.clipStrides[name] || 1;
    next.time = name === 'gallop_whip' ? 0 : (this.phase / strides) * next.getClip().duration;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next && fade) next.crossFadeFrom(prev, name === 'gallop_whip' ? 0.12 : FADE, false);
    else if (prev && prev !== next) prev.stop();
    this.current = name;
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
