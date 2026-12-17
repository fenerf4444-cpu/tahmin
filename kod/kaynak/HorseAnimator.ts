import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gaitFor, type GaitName } from '../simulation/config';

/**
 * Prosedürel gait çözücü (GLB at+jokey için).
 *
 * GLB'deki 'gallop' klibinin bacak hareketi gerçekçi değil (ileri kinematikle ölçüldü: sol ön toynak yere hiç
 * değmiyor — en alçak 0.37 m; basıştaki toynaklar ~6 cm oynuyor; sağ arka basışta ileri kayıyor). Bu yüzden:
 *  1) Bacaklar IK ile sürülür: basışta toynak yere SABİTLENİR ve gövdeye göre tam koşu hızıyla geri gider
 *     (adım = v / f, basış süresi = duty / f → ayak kayması yok); salınımda bacak katlanıp öne taşınır.
 *     Ön bacakta diz öne, arka bacakta hock geri bükülür (anatomik pol vektörleri).
 *  2) Ayak sırası ve basış oranları gerçek at gait'lerinden: yürüyüş, tırıs, canter, dörtnala (sağ lead); geçişler yumuşak.
 *  3) Gövde salınımı ve öne-arkaya eğilme gait'e göre prosedürel; boyun/kuyruk/jokey klipten (genlik gait'e göre).
 *  4) Adım frekansı simülasyonun gait saatinden gelir (strideHz) → animasyon, toynak sesi ve kırbaç ritmi aynı saat.
 * Jokey: salınım izolasyonu (yay-sönümlü), gait'e göre eğilme, dizginde doğrulma, adımla senkron elle sürme,
 * kemiğe bağlı kırbaç modeli ve kaldır→savur→toparla animasyonu (soyut oyun komutu; ata temas tasvir edilmez).
 */

export const LEGS = ['fl', 'fr', 'rl', 'rr'] as const;

/** Ayak basış fazları (sağ lead) — bacak sırası: [fl, fr, rl, rr]. */
export const FOOTFALL: Record<GaitName, [number, number, number, number]> = {
  walk: [0.25, 0.75, 0.0, 0.5],
  trot: [0.0, 0.5, 0.5, 0.0],
  canter: [0.3, 0.56, 0.0, 0.3],
  gallop: [0.3, 0.42, 0.0, 0.12], // çapraz (transverse) dörtnala, sağ lead: arka-sol → arka-sağ → ön-sol → ön-sağ → uçuş
};
/** Gövde salınımının adım başına tekrar sayısı. */
const BOB_PER_STRIDE: Record<GaitName, number> = { walk: 2, trot: 2, canter: 1, gallop: 1 };
/** Gait kinematiği: basış oranı [ön, arka], toynak kalkışı (m), gövde salınımı [genlik, faz], eğilme genliği (rad). */
const GAIT_K: Record<GaitName, { duty: [number, number]; lift: number; bob: [number, number]; pitch: number; fold: [number, number]; body: number }> = {
  walk: { duty: [0.62, 0.62], lift: 0.09, bob: [0.012, 0.1], pitch: 0.02, fold: [0.7, 0.5], body: 0.25 },
  trot: { duty: [0.42, 0.42], lift: 0.16, bob: [0.03, 0.46], pitch: 0.02, fold: [1.1, 0.8], body: 0.45 },
  canter: { duty: [0.34, 0.4], lift: 0.23, bob: [0.04, 0.9], pitch: 0.045, fold: [1.5, 1.0], body: 0.75 },
  gallop: { duty: [0.19, 0.24], lift: 0.3, bob: [0.05, 0.87], pitch: 0.05, fold: [1.8, 1.2], body: 1 },
};
/** Bacak başına azami basış mesafesi (m) — uzun adımlarda basış oranını sınırlar. */
const STANCE_MAX = { fore: 0.95, hind: 1.0 };
/** Sürüş yüksekliği düşüşü (m): bind pozu dörtnala ortası olduğu için gövde basışta biraz alçalır. */
const RIDE_DROP = 0.06;

/** Bacak iskelet verisi (bind pozda, model uzayında ölçülür). */
export interface LegRig {
  upper: string;
  lower: string;
  hoof: string;
  fore: boolean;
  /** hoof kemiğinden toynak tabanına vektör (bind, model uzayı) */
  sole: [number, number, number];
  /** tabanı zemine düz oturtan toynak kemiği açısı (X ekseni, model uzayı) */
  flat: number;
  /** toynağın basış merkezinin z'si ve yanal x'i (model uzayı) */
  zc: number;
  x: number;
}

interface TrackRef {
  bone: string;
  prop: 'quaternion' | 'position';
  leg: number; // -1: gövde
  interp: THREE.Interpolant;
  neutral: number[];
}

export interface GaitData {
  duration: number;
  tracks: TrackRef[];
  touchdown: number[]; // her bacağın klipteki basış fazı
  duty: number[];
  midStance: number[];
  /** Klip genliğinde (k=1) adım başına gövde ilerlemesi (m) — basıştaki toynak geri-kayma hızından ölçülür. */
  clipStride: number;
  standPhase: number;
  rootNeutralY: number;
  legs: LegRig[];
  rootBindY: number;
}

function sampleTrack(t: TrackRef, time: number): number[] {
  return Array.from(t.interp.evaluate(time) as ArrayLike<number>);
}

/**
 * Toynak düzeltmesi (yükleme anında, paylaşılan geometri üzerinde bir kez).
 * Modelin bind pozu dörtnala ortası: sol-ön, sağ-ön ve sağ-arka toynaklar bileğe göre GERİYE katlanmış
 * modellenmiş (tırnak ucu arkayı gösteriyor, bilek yatay). Basışta bu, atın "tırnak ucunda" koşuyormuş gibi
 * görünmesine yol açar ve tek kemikle düzeltilemez. Çözüm: ucu öne bakan, bileği doğru eğimli toynak
 * (şablon; bu modelde sol-arka) seçilir ve diğer bacakların toynak segmentinin yerine konur
 * (sağ taraf için X'te aynalanır). Eski segment köşeleri bilek eklemine toplanıp gizlenir.
 */
export function fixHooves(scene: THREE.Object3D) {
  if (scene.userData.hoovesFixed) return;
  scene.userData.hoovesFixed = true;
  scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  if (!meshes.length) return;
  // Sıkıştırılmış (KHR_mesh_quantization / meshopt) köşe verisi: yazmadan önce Float32'ye aç
  for (const m of meshes)
    for (const name of ['position', 'normal']) {
      const a = m.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!a || (a.array instanceof Float32Array && !a.normalized && !(a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute)) continue;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
      m.geometry.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
  const sceneInv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const wp = (n: string) => scene.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(sceneInv);
  const dominant = (m: THREE.SkinnedMesh, i: number, bi: number) => {
    const si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight');
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
    return w;
  };
  // 1) her bacak için: toynak ucu bileğin önünde mi? (düz taban açısında kapsülün z'si ile bilek kesitinin z'si)
  type Info = { leg: (typeof LEGS)[number]; C: THREE.Vector3; forward: boolean; score: number };
  const infos: Info[] = [];
  for (const l of LEGS) {
    const hoofName = `leg_${l}_hoof`;
    if (!scene.getObjectByName(hoofName)) continue;
    const C = wp(hoofName);
    const pts: THREE.Vector3[] = [];
    for (const m of meshes) {
      const bi = m.skeleton.bones.findIndex((b) => b.name === hoofName);
      if (bi < 0) continue;
      const toModel = geoToModelMatrix(m, scene);
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) if (dominant(m, i, bi) > 0.5) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toModel).sub(C));
    }
    const fl = flatAngle(pts);
    if (!fl) continue;
    const c = Math.cos(fl.a), sn = Math.sin(fl.a);
    let capZ = 0, capN = 0, pz = 0, pN = 0;
    for (const q of pts) {
      const y = q.y * c - q.z * sn, z = q.y * sn + q.z * c;
      if (y < fl.m + 0.05) {
        capZ += z;
        capN++;
      } else if (y > fl.m + 0.09 && y < fl.m + 0.13) {
        pz += z;
        pN++;
      }
    }
    const forward = capN > 0 && pN > 0 && capZ / capN > pz / pN + 0.03;
    infos.push({ leg: l, C, forward, score: fl.n });
  }
  // Şablon: bu modelde sol-arka toynak (görsel olarak doğrulandı: taban düz, uç önde, bilek eğimi doğal).
  // Başka bir modelde yoksa sezgisel seçim: ucu önde olan ve en düz tabanlı bacak.
  const tpl = infos.find((i) => i.leg === 'rl') ?? infos.filter((i) => i.forward).sort((a, b) => b.score - a.score)[0];
  if (!tpl) return;
  // 2) şablon üçgenlerini topla
  const tplName = `leg_${tpl.leg}_hoof`;
  for (const m of meshes) {
    const bi = m.skeleton.bones.findIndex((b) => b.name === tplName);
    const g = m.geometry;
    const idx = g.getIndex();
    if (bi < 0 || !idx) continue;
    const toModel = geoToModelMatrix(m, scene);
    const nMat = new THREE.Matrix3().getNormalMatrix(toModel);
    const tris: number[] = [];
    const vt = new THREE.Vector3();
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), cc = idx.getX(t + 2);
      // sınırdaki üçgenler de alınır: bağlantı halkası boşluk bırakmasın
      const ok = (i: number) => dominant(m, i, bi) > 0.3 || vt.fromBufferAttribute(g.getAttribute('position'), i).applyMatrix4(toModel).distanceTo(tpl.C) < 0.07;
      if ((dominant(m, a, bi) > 0.5 || dominant(m, b, bi) > 0.5 || dominant(m, cc, bi) > 0.5) && ok(a) && ok(b) && ok(cc)) tris.push(a, b, cc);
    }
    if (!tris.length) continue;
    const pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
    for (const target of infos) {
      if (target.leg === tpl.leg) continue;
      const hoofName = `leg_${target.leg}_hoof`;
      const tbi = m.skeleton.bones.findIndex((b) => b.name === hoofName);
      if (tbi < 0) continue;
      // şablon bacağın kemiklerini hedef bacağın aynı adlı kemiklerine eşle
      const boneMap = m.skeleton.bones.map((b, i) => {
        if (!b.name.startsWith(`leg_${tpl.leg}_`)) return i;
        const j = m.skeleton.bones.findIndex((o) => o.name === b.name.replace(`leg_${tpl.leg}_`, `leg_${target.leg}_`));
        return j < 0 ? i : j;
      });
      const siA = g.getAttribute('skinIndex'), swA = g.getAttribute('skinWeight');
      const mirror = Math.sign(target.C.x) !== Math.sign(tpl.C.x);
      const n = tris.length;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
      const SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
      const extra: Record<string, { arr: Float32Array; size: number; src: THREE.BufferAttribute | THREE.InterleavedBufferAttribute }> = {};
      for (const name of Object.keys(g.attributes)) {
        if (['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) continue;
        const at = g.getAttribute(name);
        extra[name] = { arr: new Float32Array(n * at.itemSize), size: at.itemSize, src: at };
      }
      const v = new THREE.Vector3();
      for (let k = 0; k < n; k++) {
        // aynalamada üçgen yönü ters çevrilir
        const src = mirror ? tris[k - (k % 3) + (2 - (k % 3))]! : tris[k]!;
        v.fromBufferAttribute(pos, src).applyMatrix4(toModel).sub(tpl.C);
        if (mirror) v.x = -v.x;
        v.add(target.C);
        P.set([v.x, v.y, v.z], k * 3);
        if (nrm) {
          v.fromBufferAttribute(nrm, src).applyMatrix3(nMat).normalize();
          if (mirror) v.x = -v.x;
          N.set([v.x, v.y, v.z], k * 3);
        }
        for (let c = 0; c < 4; c++) {
          SI[k * 4 + c] = boneMap[siA.getComponent(src, c)] ?? tbi;
          SW[k * 4 + c] = swA.getComponent(src, c);
        }
        for (const e of Object.values(extra)) for (let c = 0; c < e.size; c++) e.arr[k * e.size + c] = e.src.getComponent(src, c);
      }
      const ng = new THREE.BufferGeometry();
      ng.setAttribute('position', new THREE.BufferAttribute(P, 3));
      if (nrm) ng.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      ng.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
      ng.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
      for (const [name, e] of Object.entries(extra)) ng.setAttribute(name, new THREE.BufferAttribute(e.arr, e.size));
      const sm = new THREE.SkinnedMesh(ng, m.material);
      sm.name = `hoof_fix_${target.leg}`;
      sm.frustumCulled = false;
      sm.castShadow = m.castShadow;
      scene.add(sm);
      sm.updateMatrixWorld(true);
      // geometri model uzayında; bind matrisi sahnenin bind dünyasına eşlenir
      // kendi iskeleti (standart ters bind matrisleri; nicemleme ölçeği içermez), aynı kemikler
      sm.bind(new THREE.Skeleton(m.skeleton.bones), new THREE.Matrix4().copy(scene.matrixWorld));
      // 3) eski segmenti bilek eklemine topla (gizle)
      const toGeo = new THREE.Matrix4().copy(toModel).invert();
      // bacağın içine, bilek ekleminin biraz üstüne topla: gerilen üçgenler kemik borusunun içinde kalır
      const B = wp(`leg_${target.leg}_lower`);
      const cG = target.C.clone().add(B.clone().sub(target.C).normalize().multiplyScalar(0.06)).applyMatrix4(toGeo);
      for (let i = 0; i < pos.count; i++) if (dominant(m, i, tbi) > 0.5) (pos as THREE.BufferAttribute).setXYZ(i, cG.x, cG.y, cG.z);
      pos.needsUpdate = true;
    }
  }
}

/**
 * Geometri uzayından bind (model) uzayına matris. Not: gltf-transform nicemleme (quantize) iskeletli ağlarda
 * ölçeği inverseBindMatrices'e gömer; bu yüzden bindMatrix tek başına yetmez: kemik_dünya × kemik⁻¹ × bindMatrix.
 */
export function geoToModelMatrix(mesh: THREE.SkinnedMesh, root: THREE.Object3D): THREE.Matrix4 {
  root.updateMatrixWorld(true);
  const b = mesh.skeleton.bones[0]!;
  return new THREE.Matrix4()
    .copy(root.matrixWorld)
    .invert()
    .multiply(b.matrixWorld)
    .multiply(mesh.skeleton.boneInverses[0]!)
    .multiply(mesh.bindMatrix);
}

/** Taban düzlemini zemine oturtan açı (X ekseni): en çok noktanın en alt düzleme değdiği açı. */
function flatAngle(rel: THREE.Vector3[]): { a: number; m: number; n: number } | null {
  let best: { a: number; m: number; n: number } | null = null;
  for (let deg = -180; deg < 180; deg += 1) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    let mn = Infinity;
    for (const q of rel) mn = Math.min(mn, q.y * c - q.z * sn);
    if (mn > -0.18) continue;
    let n = 0;
    for (const q of rel) if (q.y * c - q.z * sn < mn + 0.012) n++;
    if (!best || n > best.n) best = { a, m: mn, n };
  }
  return best;
}

/** Yükleme anında klibi örnekleyerek gait verisini ölçer. */
export function analyseGait(gltf: GLTF, clip: THREE.AnimationClip, samples = 96): GaitData {
  fixHooves(gltf.scene);
  const root = SkeletonUtils.clone(gltf.scene);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const hooves = LEGS.map((l) => root.getObjectByName(`leg_${l}_hoof`));
  const ys: number[][] = LEGS.map(() => []);
  const zs: number[][] = LEGS.map(() => []);
  const v = new THREE.Vector3();
  let best = { spread: Infinity, ph: 0 };
  for (let i = 0; i < samples; i++) {
    const ph = i / samples;
    action.time = ph * clip.duration;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const zz: number[] = [];
    hooves.forEach((b, k) => {
      b?.getWorldPosition(v);
      ys[k]!.push(v.y);
      zs[k]!.push(v.z);
      zz.push(v.z);
    });
    const spread = Math.max(...zz) - Math.min(...zz);
    if (spread < best.spread) best = { spread, ph };
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);

  const touchdown: number[] = [];
  const duty: number[] = [];
  const midStance: number[] = [];
  const strides: number[] = [];
  for (let k = 0; k < 4; k++) {
    const y = ys[k]!;
    const minY = Math.min(...y);
    const stance = y.map((yy) => yy < minY + 0.03);
    // basış başlangıcı: stance=false → true geçişi
    let td = 0;
    for (let i = 0; i < samples; i++) if (stance[i] && !stance[(i - 1 + samples) % samples]) td = i;
    let len = 0;
    while (len < samples && stance[(td + len) % samples]) len++;
    touchdown.push(td / samples);
    duty.push(len / samples);
    midStance.push(((td + len / 2) % samples) / samples);
    // basıştaki geri kayma: z değişimi / faz → adım başına gövde ilerlemesi
    if (len >= 2) {
      const z0 = zs[k]![td % samples]!, z1 = zs[k]![(td + len - 1) % samples]!;
      const dzPerPhase = (z0 - z1) / ((len - 1) / samples);
      if (dzPerPhase > 0) strides.push(dzPerPhase);
    }
  }
  strides.sort((a, b) => a - b);
  const clipStride = strides.length ? strides[Math.floor(strides.length / 2)]! : 2.5;

  const tracks: TrackRef[] = [];
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    const bone = tr.name.slice(0, dot);
    const prop = tr.name.slice(dot + 1) as TrackRef['prop'];
    if (prop !== 'quaternion' && prop !== 'position') continue;
    const m = /^leg_(fl|fr|rl|rr)_/.exec(bone);
    const leg = m ? LEGS.indexOf(m[1] as (typeof LEGS)[number]) : -1;
    const ref: TrackRef = { bone, prop, leg, interp: tr.createInterpolant(), neutral: [] };
    if (leg >= 0) {
      ref.neutral = sampleTrack(ref, midStance[leg]! * clip.duration);
    } else {
      // gövde: döngü ortalaması (dörtnala salınımının merkezi)
      const acc = new Array<number>(prop === 'quaternion' ? 4 : 3).fill(0);
      let ref0: number[] | null = null;
      for (let i = 0; i < 32; i++) {
        const s = sampleTrack(ref, (i / 32) * clip.duration);
        if (prop === 'quaternion') {
          ref0 ??= s;
          const sign = s[0]! * ref0[0]! + s[1]! * ref0[1]! + s[2]! * ref0[2]! + s[3]! * ref0[3]! < 0 ? -1 : 1;
          for (let j = 0; j < 4; j++) acc[j]! += s[j]! * sign;
        } else for (let j = 0; j < 3; j++) acc[j]! += s[j]!;
      }
      if (prop === 'quaternion') {
        const q = new THREE.Quaternion(acc[0], acc[1], acc[2], acc[3]).normalize();
        ref.neutral = [q.x, q.y, q.z, q.w];
      } else ref.neutral = acc.map((a) => a / 32);
    }
    tracks.push(ref);
  }
  const rootTrack = tracks.find((t) => t.bone === 'root' && t.prop === 'position');
  return {
    duration: clip.duration, tracks, touchdown, duty, midStance, clipStride, standPhase: best.ph, rootNeutralY: rootTrack?.neutral[1] ?? 0,
    legs: measureLegs(SkeletonUtils.clone(gltf.scene)), rootBindY: gltf.scene.getObjectByName('root')?.position.y ?? 1,
  };
}

/** Bind pozda her bacağın toynak tabanını deri ağırlıklarından ölçer. */
export function measureLegs(scene: THREE.Object3D): LegRig[] {
  scene.position.set(0, 0, 0);
  scene.quaternion.identity();
  scene.scale.setScalar(1);
  scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  const wp = (n: string) => scene.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
  return LEGS.map((l) => {
    const fore = l[0] === 'f';
    const hoofName = `leg_${l}_hoof`;
    const C = wp(hoofName), A = wp(`leg_${l}_upper`);
    let sole = new THREE.Vector3(C.x, 0.01, C.z + 0.05);
    let flat = 0;
    const rel: THREE.Vector3[] = [];
    for (const m of meshes) {
      const bi = m.skeleton.bones.findIndex((b) => b.name === hoofName);
      if (bi < 0) continue;
      // bind konumu: bindMatrix × köşe (eklenen toynak ağları model uzayında)
      const bm = geoToModelMatrix(m, scene);
      const pos = m.geometry.getAttribute('position');
      const si = m.geometry.getAttribute('skinIndex');
      const sw = m.geometry.getAttribute('skinWeight');
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
        if (w > 0.5) {
          const q = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(bm).sub(C);
          if (q.lengthSq() > 1e-8) rel.push(q); // gizlenmiş (toplanmış) köşeleri atla
        }
      }
    }
    const fa = rel.length ? flatAngle(rel) : null;
    if (fa) {
      flat = fa.a;
      const c = Math.cos(fa.a), sn = Math.sin(fa.a);
      const low = rel.filter((q) => q.y * c - q.z * sn < fa.m + 0.012);
      sole = low.reduce((acc, q) => acc.add(q), new THREE.Vector3()).multiplyScalar(1 / low.length).add(C);
    }
    const s = sole.clone().sub(C);
    return {
      upper: `leg_${l}_upper`, lower: `leg_${l}_lower`, hoof: hoofName, fore,
      sole: [s.x, s.y, s.z],
      flat,
      zc: A.z + (fore ? 0.14 : 0.02),
      x: sole.x,
    };
  });
}

/** Faz farkını (-0.5..0.5) döndürür. */
function wrapDelta(a: number): number {
  return ((((a + 0.5) % 1) + 1) % 1) - 0.5;
}

const qA = new THREE.Quaternion();
const qB = new THREE.Quaternion();
const qT = new THREE.Quaternion();
const vA = new THREE.Vector3();
const vB = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const mInv = new THREE.Matrix4();
const mP = new THREE.Matrix4();
const vS = new THREE.Vector3();

interface LegRuntime {
  rig: LegRig;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hoof: THREE.Object3D;
  /** 2B (y,z) kemik vektörlerinin bind açıları ve uzunlukları (ölçek dahil) */
  phiU: number;
  phiW: number;
  L1: number;
  L2: number;
  /** toynak tabanı vektörü (y,z), ölçek dahil */
  soleY: number;
  soleZ: number;
  /** model uzayında tabanı aşağı (hafif öne) çeviren toynak açısı */
  psi0: number;
}

/** (y,z) düzleminde açı: X ekseni etrafında θ dönüşü bu açıya θ ekler. */
const ang = (y: number, z: number) => Math.atan2(z, y);

// kırbaç: paylaşılan geometri/materyal
let whipGeo: { stick: THREE.CylinderGeometry; flap: THREE.BoxGeometry; matStick: THREE.MeshStandardMaterial; matFlap: THREE.MeshStandardMaterial } | null = null;
function whipShared() {
  whipGeo ??= {
    stick: new THREE.CylinderGeometry(0.009, 0.014, 0.66, 8).translate(0, 0.33, 0),
    flap: new THREE.BoxGeometry(0.05, 0.09, 0.012).translate(0, 0.7, 0),
    matStick: new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.5 }),
    matFlap: new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.6 }),
  };
  return whipGeo;
}
export function disposeWhipShared() {
  if (!whipGeo) return;
  whipGeo.stick.dispose();
  whipGeo.flap.dispose();
  whipGeo.matStick.dispose();
  whipGeo.matFlap.dispose();
  whipGeo = null;
}

// Kırbaç yönleri (jokey gövdesi yerelinde; +Z ileri, +Y yukarı). Kırbaç dış eldedir: model −X = pistin dış tarafı
// (atlar saat yönünün tersine koşar), böylece yayın/final kameralarından görünür.
const WHIP_REST = new THREE.Vector3(-0.14, -0.55, -0.82).normalize(); // omuz boyunca aşağı-geri, taşıma pozisyonu
const WHIP_UP = new THREE.Vector3(-0.3, 0.85, -0.42).normalize(); // kaldır
const WHIP_DOWN = new THREE.Vector3(-0.6, -0.35, -0.72).normalize(); // dışa-geri savur (ata değmez, soyut)

/**
 * Kırbaç kolu: jokeyin dış kolu ayrı kemiğe sahip değil (gövde kemiğine deri ağırlıklı). Kol, malzeme vertex
 * shader'ında omuz–el kapsülü maskesiyle omuz etrafında döndürülür (bind/model uzayı). Ölçüler bind pozdan.
 */
export const ARM = {
  shoulder: new THREE.Vector3(-0.17, 1.55, 0.12),
  hand: new THREE.Vector3(-0.1, 1.408, 0.403),
  radius: 0.07,
  torsoBind: new THREE.Vector3(0, 1.297, 0.221),
};
const ARM_REST = ARM.hand.clone().sub(ARM.shoulder).normalize();
const ARM_UP = new THREE.Vector3(-0.32, 0.9, 0.12).normalize(); // el omuzun üstünde, hafif dışarıda
const ARM_BACK = new THREE.Vector3(-0.42, -0.5, -0.75).normalize(); // savurma sonrası: el kalçanın yanında, geride
export interface ArmUniforms {
  axis: { value: THREE.Vector3 };
  angle: { value: number };
}
export function makeArmUniforms(): ArmUniforms {
  return { axis: { value: new THREE.Vector3(1, 0, 0) }, angle: { value: 0 } };
}
/** Kol deformasyonu shader parçaları (silk tint malzemesine eklenir). torsoIdx: iskelette jockey_torso indeksi. */
/** g2m: geoToModelMatrix — malzeme oluşturulurken (bind pozda) hesaplanmalı. */
export function armShader(sh: { vertexShader: string; uniforms: Record<string, { value: unknown }> }, u: ArmUniforms, torsoIdx: number, g2m: THREE.Matrix4) {
  // Not: 'attached' bağlama kipinde bindMatrixInverse her karede matrixWorld⁻¹ olur; bind⁻¹ ayrıca verilir.
  sh.uniforms.uGeo2Model = { value: g2m };
  sh.uniforms.uBindInv = { value: g2m.clone().invert() };
  sh.uniforms.uArmAxis = u.axis;
  sh.uniforms.uArmAngle = u.angle;
  sh.uniforms.uArmS = { value: ARM.shoulder };
  sh.uniforms.uArmH = { value: ARM.hand };
  sh.uniforms.uArmR = { value: ARM.radius };
  sh.uniforms.uTorsoIdx = { value: torsoIdx };
  sh.vertexShader = sh.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
uniform mat4 uBindInv; uniform mat4 uGeo2Model; uniform vec3 uArmAxis; uniform float uArmAngle; uniform vec3 uArmS; uniform vec3 uArmH; uniform float uArmR; uniform float uTorsoIdx;
vec3 armRot(vec3 v, float a) { vec3 k = uArmAxis; float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
float armMask(vec3 p) {
  vec3 ab = uArmH - uArmS; float t = clamp(dot(p - uArmS, ab) / dot(ab, ab), 0.0, 1.0);
  float d = length(p - (uArmS + ab * t));
  // sert maske: kol katı döner; omuz yakınında kısa bir geçiş, gövde ortası (x > −0.09) hariç
  float w = 1.0 - smoothstep(uArmR * 0.92, uArmR, d);
  w *= 1.0 - smoothstep(-0.1, -0.085, p.x + (1.0 - t) * 0.0);
  return w * smoothstep(0.0, 0.12, t);
}`,
    )
    .replace(
      '#include <skinbase_vertex>',
      `#include <skinbase_vertex>
#ifdef USE_SKINNING
  float armW = 0.0;
  if (abs(uArmAngle) > 1e-4) {
    float tw = 0.0;
    for (int k = 0; k < 4; k++) if (abs(skinIndex[k] - uTorsoIdx) < 0.5) tw += skinWeight[k];
    vec3 pm = (uGeo2Model * vec4(position, 1.0)).xyz;
    armW = armMask(pm) * step(0.5, tw);
  }
#endif`,
    )
    .replace(
      '#include <skinnormal_vertex>',
      `#ifdef USE_SKINNING
  if (armW > 0.0) objectNormal = normalize(mat3(uBindInv) * armRot(mat3(uGeo2Model) * objectNormal, uArmAngle * armW));
#endif
#include <skinnormal_vertex>`,
    )
    .replace(
      '#include <skinning_vertex>',
      `#ifdef USE_SKINNING
  if (armW > 0.0) {
    vec3 pm = (uGeo2Model * vec4(transformed, 1.0)).xyz;
    pm = uArmS + armRot(pm - uArmS, uArmAngle * armW);
    transformed = (uBindInv * vec4(pm, 1.0)).xyz;
  }
#endif
#include <skinning_vertex>`,
    );
}

/** Kemikli kırbaç kolu (GLB'ye gömülür). Model +Z'ye bakar; jokeyin sağ kolu = model −X. */
export const ARM_BONES = { upper: 'jockey_arm_upper_R', fore: 'jockey_arm_fore_R', hand: 'jockey_hand_R', whip: 'jockey_whip' };
const ARM_ELBOW = new THREE.Vector3(-0.2, 1.43, 0.27);
const UPPER_REST = ARM_ELBOW.clone().sub(ARM.shoulder).normalize();
const FORE_REST = ARM.hand.clone().sub(ARM_ELBOW).normalize();
// kırbaç fazları (gövde uzayında yönler)
const UPPER_UP = new THREE.Vector3(-0.38, 0.88, 0.05).normalize(); // dirsek omuz üstünde, dışarıda
const FORE_UP = new THREE.Vector3(-0.12, 0.72, -0.62).normalize(); // ön kol yukarı-geri: kırbaç kurulur
const UPPER_BACK = new THREE.Vector3(-0.45, -0.45, -0.6).normalize(); // savurma sonu: kol kalçanın yanında geride
const FORE_BACK = new THREE.Vector3(-0.3, -0.75, -0.5).normalize();

/**
 * Jokeye gerçek kol kemikleri ekler (omuz → dirsek → el) ve dış kol köşelerini bu kemiklere ağırlıklandırır.
 * Kırbaç, el kemiğine bağlı ayrı bir ağdır. Varlık hattında (GLB pişirme) bir kez çağrılır; sonuç her motorda
 * standart iskelet animasyonu olarak çalışır (shader deformasyonu gerekmez).
 */
export function addWhipArmRig(scene: THREE.Object3D, isSleeve?: (mesh: THREE.SkinnedMesh, i: number) => boolean): boolean {
  const torso = scene.getObjectByName('jockey_torso') as THREE.Bone | undefined;
  if (!torso || scene.getObjectByName(ARM_BONES.upper)) return false;
  scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.bones.some((b) => b.name === 'jockey_torso')) meshes.push(o as THREE.SkinnedMesh);
  });
  if (!meshes.length) return false;
  // Kol bölütleme: forma kolu (doku rengi) + el çevresi → omuz, dirsek, el noktaları köşe bulutundan bulunur.
  let S = ARM.shoulder.clone(), E = ARM_ELBOW.clone();
  let H = ARM.hand.clone();
  const armSet = new Map<THREE.SkinnedMesh, Set<number>>();
  if (isSleeve) {
    const cloud: THREE.Vector3[] = [];
    for (const m of meshes) {
      const set = new Set<number>();
      const g2m0 = geoToModelMatrix(m, scene);
      const pos0 = m.geometry.getAttribute('position'), si0 = m.geometry.getAttribute('skinIndex'), sw0 = m.geometry.getAttribute('skinWeight');
      const ti0 = m.skeleton.bones.findIndex((b) => b.name === 'jockey_torso');
      const q = new THREE.Vector3();
      for (let i = 0; i < pos0.count; i++) {
        let tw = 0;
        for (let k = 0; k < 4; k++) if (si0.getComponent(i, k) === ti0) tw += sw0.getComponent(i, k);
        if (tw < 0.5) continue;
        q.fromBufferAttribute(pos0, i).applyMatrix4(g2m0);
        if (q.x > -0.06) continue;
        if (isSleeve(m, i)) {
          set.add(i);
          cloud.push(q.clone());
        }
      }
      armSet.set(m, set);
    }
    if (cloud.length > 30) {
      // el: kolun en öndeki ucu (manşet) + 4 cm ileri; eldiven köşeleri buna göre eklenir
      const cuff = cloud.reduce((a, c) => (c.z > a.z ? c : a), cloud[0]!);
      H = cuff.clone().add(new THREE.Vector3(0.01, -0.01, 0.04));
      for (const m of meshes) {
        const set = armSet.get(m)!;
        const g2m0 = geoToModelMatrix(m, scene);
        const pos0 = m.geometry.getAttribute('position'), si0 = m.geometry.getAttribute('skinIndex'), sw0 = m.geometry.getAttribute('skinWeight');
        const ti0 = m.skeleton.bones.findIndex((b) => b.name === 'jockey_torso');
        const q = new THREE.Vector3();
        for (let i = 0; i < pos0.count; i++) {
          let tw = 0;
          for (let k = 0; k < 4; k++) if (si0.getComponent(i, k) === ti0) tw += sw0.getComponent(i, k);
          if (tw < 0.5) continue;
          q.fromBufferAttribute(pos0, i).applyMatrix4(g2m0);
          if (q.x < -0.025 && q.distanceTo(H) < 0.085) {
            set.add(i);
            cloud.push(q.clone());
          }
        }
      }
      const maxY = Math.max(...cloud.map((c) => c.y));
      const top = cloud.filter((c) => c.y > maxY - 0.05);
      S = top.reduce((a, c) => a.add(c), new THREE.Vector3()).multiplyScalar(1 / top.length);
      S.x = Math.min(S.x, -0.12);
      S.y -= 0.04; // eklem merkezi, yüzeyin altında
      // boşlukları kapat: (1) aynı konumdaki UV dikiş kopyaları, (2) kol çizgisine 8 cm içindeki komşu köşeler (2 halka)
      for (const m of meshes) {
        const set = armSet.get(m)!;
        const g2m0 = geoToModelMatrix(m, scene);
        const pos0 = m.geometry.getAttribute('position'), si0 = m.geometry.getAttribute('skinIndex'), sw0 = m.geometry.getAttribute('skinWeight');
        const ti0 = m.skeleton.bones.findIndex((b) => b.name === 'jockey_torso');
        const P0: THREE.Vector3[] = [];
        const torsoDom: boolean[] = [];
        for (let i = 0; i < pos0.count; i++) {
          P0.push(new THREE.Vector3().fromBufferAttribute(pos0, i).applyMatrix4(g2m0));
          let tw = 0;
          for (let k = 0; k < 4; k++) if (si0.getComponent(i, k) === ti0) tw += sw0.getComponent(i, k);
          torsoDom.push(tw >= 0.5);
        }
        const key = (v: THREE.Vector3) => `${Math.round(v.x * 2e4)},${Math.round(v.y * 2e4)},${Math.round(v.z * 2e4)}`;
        const byPos = new Map<string, number[]>();
        P0.forEach((v, i) => {
          const k = key(v);
          (byPos.get(k) ?? byPos.set(k, []).get(k)!).push(i);
        });
        const nearArm = (v: THREE.Vector3) => {
          const segD = (a: THREE.Vector3, b: THREE.Vector3) => {
            const ab = b.clone().sub(a);
            const t = Math.min(1, Math.max(0, v.clone().sub(a).dot(ab) / ab.lengthSq()));
            return v.distanceTo(a.clone().addScaledVector(ab, t));
          };
          return Math.min(segD(S, H), segD(S.clone().lerp(H, 0.5), H)) < 0.09 && v.x < -0.03;
        };
        const idx = m.geometry.getIndex();
        for (let ring = 0; ring < 3; ring++) {
          const add: number[] = [];
          for (const i of set) for (const j of byPos.get(key(P0[i]!)) ?? []) if (!set.has(j) && torsoDom[j]) add.push(j);
          if (idx && ring > 0)
            for (let t = 0; t < idx.count; t += 3) {
              const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
              if (!tri.some((v) => set.has(v))) continue;
              for (const v of tri) if (!set.has(v) && torsoDom[v] && nearArm(P0[v]!)) add.push(v);
            }
          add.forEach((v) => set.add(v));
        }
      }
      // dirsek: omuz–el doğrusuna en uzak nokta, içe doğru 3 cm
      const sh = H.clone().sub(S);
      let best = 0;
      for (const c of cloud) {
        const t = Math.min(1, Math.max(0, c.clone().sub(S).dot(sh) / sh.lengthSq()));
        const foot = S.clone().addScaledVector(sh, t);
        const d = c.distanceTo(foot);
        if (t > 0.2 && t < 0.8 && d > best) {
          best = d;
          E = c.clone().lerp(foot, 0.35);
        }
      }
    }
  }
  const toLocal = (p: THREE.Vector3, parent: THREE.Object3D) => parent.worldToLocal(p.clone().applyMatrix4(scene.matrixWorld));
  const upper = new THREE.Bone(), fore = new THREE.Bone(), hand = new THREE.Bone();
  upper.name = ARM_BONES.upper;
  fore.name = ARM_BONES.fore;
  hand.name = ARM_BONES.hand;
  upper.position.copy(toLocal(S, torso));
  torso.add(upper);
  upper.updateMatrixWorld(true);
  fore.position.copy(toLocal(E, upper));
  upper.add(fore);
  fore.updateMatrixWorld(true);
  hand.position.copy(toLocal(H, fore));
  fore.add(hand);
  scene.updateMatrixWorld(true);
  // kırbaç ağı (el kemiğine bağlı, kendi ağı): sap + uç deri
  const stickGeo = new THREE.CylinderGeometry(0.009, 0.014, 0.66, 8).translate(0, 0.33, 0);
  const flapGeo = new THREE.BoxGeometry(0.035, 0.07, 0.006).translate(0, 0.69, 0);
  const whip = new THREE.Group();
  whip.name = ARM_BONES.whip;
  const stick = new THREE.Mesh(stickGeo, new THREE.MeshStandardMaterial({ name: 'whip_shaft', color: 0x1a1a1a, roughness: 0.5 }));
  const flap = new THREE.Mesh(flapGeo, new THREE.MeshStandardMaterial({ name: 'whip_flap', color: 0x111111, roughness: 0.7 }));
  stick.name = 'whip_shaft';
  flap.name = 'whip_flap';
  whip.add(stick, flap);
  // kırbaç, dinlenmede omuz boyunca aşağı-geri (el uzayında)
  const handWorldQ = hand.getWorldQuaternion(new THREE.Quaternion());
  const restWorldDir = WHIP_REST.clone();
  whip.quaternion.copy(handWorldQ.invert()).multiply(new THREE.Quaternion().setFromUnitVectors(Y, restWorldDir));
  hand.add(whip);
  // deri ağırlıkları
  const ab = ARM.hand.clone().sub(ARM.shoulder);
  const ab2 = ab.lengthSq();
  const R = ARM.radius;
  const ss = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (const m of meshes) {
    const g = m.geometry;
    const bones = [...m.skeleton.bones, upper, fore, hand];
    const ti = bones.findIndex((b) => b.name === 'jockey_torso');
    const iu = bones.length - 3, iF = bones.length - 2;
    // Yeni kemiklerin ters bind matrisi, mevcut kemiklerin kuralıyla aynı olmalı (nicemleme ölçeği dahil):
    // inv_yeni = kemik_dünya⁻¹ × (kemik0_dünya × inv0)
    const ref = new THREE.Matrix4().copy(m.skeleton.bones[0]!.matrixWorld).multiply(m.skeleton.boneInverses[0]!);
    const inverses = [...m.skeleton.boneInverses];
    for (const b of [upper, fore, hand]) inverses.push(new THREE.Matrix4().copy(b.matrixWorld).invert().multiply(ref));
    const g2m = geoToModelMatrix(m, scene);
    const pos = g.getAttribute('position');
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const SI = new Uint16Array(pos.count * 4), SW = new Float32Array(pos.count * 4);
    const p = new THREE.Vector3();
    let moved = 0;
    for (let i = 0; i < pos.count; i++) {
      for (let k = 0; k < 4; k++) {
        SI[i * 4 + k] = si.getComponent(i, k);
        SW[i * 4 + k] = sw.getComponent(i, k);
      }
      let tw = 0;
      for (let k = 0; k < 4; k++) if (SI[i * 4 + k] === ti) tw += SW[i * 4 + k]!;
      if (tw < 0.5) continue;
      p.fromBufferAttribute(pos, i).applyMatrix4(g2m);
      let w: number, tf: number;
      const set = armSet.get(m);
      if (set && set.size) {
        if (!set.has(i)) continue;
        // iki parçalı kemik: omuz→dirsek, dirsek→el; dirsekte yumuşak geçiş, omuzda gövdeye karışım
        const se = E.clone().sub(S), eh = H.clone().sub(E);
        const tu = Math.min(1, Math.max(0, p.clone().sub(S).dot(se) / se.lengthSq()));
        const tF = Math.min(1, Math.max(0, p.clone().sub(E).dot(eh) / eh.lengthSq()));
        const dU = p.distanceTo(S.clone().addScaledVector(se, tu));
        const dF = p.distanceTo(E.clone().addScaledVector(eh, tF));
        tf = ss(-0.02, 0.02, dU - dF);
        w = ss(0.0, 0.35, tu + tf); // omuz başında gövdeyle karışır
      } else {
        if (p.x > -0.085) continue; // gövde ortası ve iç el hariç
        const t = Math.min(1, Math.max(0, p.clone().sub(ARM.shoulder).dot(ab) / ab2));
        const d = p.distanceTo(ARM.shoulder.clone().addScaledVector(ab, t));
        w = (1 - ss(R * 0.85, R, d)) * ss(0.0, 0.14, t);
        tf = ss(0.38, 0.55, t);
      }
      if (w <= 0.01) continue;
      SI.set([ti, iu, iF, 0], i * 4);
      SW.set([1 - w, w * (1 - tf), w * tf, 0], i * 4);
      moved++;
    }
    // El bölgesinde kolu dizgin/diğer elden AYIR: karışık üçgenler çoğunluk tarafına atanır, azınlık köşeleri
    // kopyalanır. Böylece kırbaç eli kalkınca dizgine uzanan gerilmiş üçgen şeritleri oluşmaz.
    const idx = g.getIndex();
    const armOf = (i: number) => {
      let a = 0;
      for (let k = 0; k < 4; k++) if (SI[i * 4 + k] === iu || SI[i * 4 + k] === iF) a += SW[i * 4 + k]!;
      return a;
    };
    let split = 0;
    if (idx) {
      const n0 = pos.count;
      const extra: number[] = []; // kopyalanan kaynak köşe indeksleri
      const extraSkin: { si: number[]; sw: number[] }[] = [];
      const copyKey = new Map<string, number>();
      const ix = Array.from({ length: idx.count }, (_, k) => idx.getX(k));
      const pm = new THREE.Vector3();
      const near = (i: number) => pm.fromBufferAttribute(pos, i).applyMatrix4(g2m).distanceTo(H) < 0.16;
      for (let t = 0; t < ix.length; t += 3) {
        const tri = [ix[t]!, ix[t + 1]!, ix[t + 2]!];
        const isArm = tri.map((v) => armOf(v) > 0.5);
        const nArm = isArm.filter(Boolean).length;
        if (nArm === 0 || nArm === 3 || !tri.some(near)) continue;
        const armSide = nArm >= 2;
        const donor = tri[isArm.findIndex((x) => x === armSide)]!;
        for (let c = 0; c < 3; c++) {
          if (isArm[c] === armSide) continue;
          const v = tri[c]!;
          const key = `${v}:${armSide ? 1 : 0}`;
          let nv = copyKey.get(key);
          if (nv === undefined) {
            nv = n0 + extra.length;
            extra.push(v);
            extraSkin.push({ si: Array.from(SI.subarray(donor * 4, donor * 4 + 4)), sw: Array.from(SW.subarray(donor * 4, donor * 4 + 4)) });
            copyKey.set(key, nv);
          }
          ix[t + c] = nv;
          split++;
        }
      }
      if (extra.length) {
        const total = n0 + extra.length;
        for (const name of Object.keys(g.attributes)) {
          if (name === 'skinIndex' || name === 'skinWeight') continue;
          const a = g.getAttribute(name);
          const arr = new Float32Array(total * a.itemSize);
          for (let i = 0; i < n0; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
          extra.forEach((src, k) => {
            for (let c = 0; c < a.itemSize; c++) arr[(n0 + k) * a.itemSize + c] = a.getComponent(src, c);
          });
          g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
        }
        const SI2 = new Uint16Array(total * 4), SW2 = new Float32Array(total * 4);
        SI2.set(SI);
        SW2.set(SW);
        extraSkin.forEach((e, k) => {
          SI2.set(e.si, (n0 + k) * 4);
          SW2.set(e.sw, (n0 + k) * 4);
        });
        g.setIndex(ix);
        g.setAttribute('skinIndex', new THREE.BufferAttribute(SI2, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(SW2, 4));
      } else {
        g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
        g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
      }
    } else {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    }
    m.userData.armSplit = split;
    m.bind(new THREE.Skeleton(bones, inverses), m.bindMatrix);
    m.userData.armVerts = moved;
  }
  return true;
}

export interface AnimInput {
  phase: number; // simülasyon gait fazı 0..1
  v: number; // m/s
  hz: number; // adım frekansı (strideHz)
  tempo: number;
  rein: boolean;
  urge: number; // 0..1 elle sürme yoğunluğu
  dt: number; // simülasyon zaman adımı (yavaş çekimde küçülür)
  /** 0..1 yorgunluk (finiş sonrası soğuma / düşük stamina): baş aşağı, jokey çöker */
  tired?: number;
}

export class HorseAnimator {
  private bones = new Map<string, THREE.Object3D>();
  private offsets: number[];
  private k = 0;
  private gait: GaitName = 'walk';
  private torso: THREE.Object3D | null;
  private armU: THREE.Object3D | null = null;
  private armF: THREE.Object3D | null = null;
  private armH: THREE.Object3D | null = null;
  private whipNode: THREE.Object3D | null = null;
  private neckB: THREE.Object3D | null = null;
  private headB: THREE.Object3D | null = null;
  private tired = 0;
  private upperRest = UPPER_REST.clone();
  private foreRest = FORE_REST.clone();
  private handRestWorld = new THREE.Quaternion();
  private head: THREE.Object3D | null;
  private whipPivot: THREE.Group | null = null;
  arm: ArmUniforms | null = null;
  private whipT = 1;
  private pushT = 1;
  private jy = 0;
  private jv = 0;
  private lean = 0;
  private amp = 0;
  private par = { dutyF: 0.62, dutyH: 0.62, lift: 0.09, foldF: 0.7, foldH: 0.5, bobA: 0.012, bobP: 0.1, pitch: 0.02, body: 0.25 };
  private legs: LegRuntime[] = [];
  readonly currentOffsets: number[];
  private rest = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion }>();

  constructor(private model: THREE.Object3D, private data: GaitData) {
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone || o.name) this.bones.set(o.name, o);
    });
    this.offsets = [...FOOTFALL.walk];
    for (const rig of data.legs) {
      const upper = this.bones.get(rig.upper), lower = this.bones.get(rig.lower), hoof = this.bones.get(rig.hoof);
      if (!upper || !lower || !hoof) continue;
      for (const b of [upper, lower, hoof]) b.quaternion.identity();
      const u = lower.position, w = hoof.position;
      let L1 = Math.hypot(u.y, u.z), L2 = Math.hypot(w.y, w.z);
      let soleY = rig.sole[1], soleZ = rig.sole[2];
      // Bacak boyu düzeltmesi: iskelet bacakları farklı uzunlukta; yere ulaşamayan bacak hafifçe ölçeklenir.
      const hip = data.rootBindY - RIDE_DROP + (upper.parent?.position.y ?? 0) + upper.position.y;
      const need = Math.hypot(hip, 0.42) * 1.02;
      const chain = L1 + L2 + Math.hypot(soleY, soleZ);
      const f = Math.min(1.22, Math.max(1, need / chain));
      upper.scale.setScalar(f);
      L1 *= f;
      L2 *= f;
      soleY *= f;
      soleZ *= f;
      this.legs.push({
        rig, upper, lower, hoof, L1, L2, soleY, soleZ,
        phiU: ang(u.y, u.z), phiW: ang(w.y, w.z),
        psi0: rig.flat,
      });
    }
    const root = this.bones.get('root');
    if (root) this.rest.set(root, { p: root.position.clone(), q: new THREE.Quaternion() });
    this.currentOffsets = this.offsets;
    this.torso = this.bones.get('jockey_torso') ?? null;
    this.head = this.bones.get('jockey_head') ?? null;
    for (const b of [this.torso, this.head]) if (b) this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });
    this.armU = this.bones.get(ARM_BONES.upper) ?? null;
    this.armF = this.bones.get(ARM_BONES.fore) ?? null;
    this.armH = this.bones.get(ARM_BONES.hand) ?? null;
    this.whipNode = this.bones.get(ARM_BONES.whip) ?? null;
    for (const b of [this.armU, this.armF, this.armH]) if (b) this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });
    if (this.armF && this.armH) {
      this.upperRest.copy(this.armF.position).normalize();
      this.foreRest.copy(this.armH.position).normalize();
    }
    const neck = this.bones.get('neck');
    const headB = this.bones.get('head');
    this.neckB = neck ?? null;
    this.headB = headB ?? null;
    for (const b of [this.neckB, this.headB]) if (b && !this.rest.has(b)) this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });
    if (this.torso && !this.armU) {
      const s = whipShared();
      const pivot = new THREE.Group();
      // eller (bind, model uzayı ≈ (0, 1.408, 0.403)); sağ el ~ x=+0.09; gövde kemiği kökü (0, 1.297, 0.221)
      pivot.position.set(-0.1, 0.111, 0.182);
      const stick = new THREE.Mesh(s.stick, s.matStick);
      const flap = new THREE.Mesh(s.flap, s.matFlap);
      stick.castShadow = true;
      pivot.add(stick, flap);
      pivot.quaternion.setFromUnitVectors(Y, WHIP_REST);
      this.torso.add(pivot);
      this.whipPivot = pivot;
    }
  }

  /**
   * Bir bacağı çözer. (sz, sy): toynak tabanı hedefi (model uzayı, y=0 zemin); flex: toynağın geri katlanması (rad);
   * liftC: bilek (fetlock) ek kalkışı. Düzlemsel 2 kemik IK, ebeveyn kemiğin uzayında; ön bacakta eklem öne, arkada geriye.
   */
  private solveLeg(L: LegRuntime, sz: number, sy: number, flex: number, liftC: number) {
    const parent = L.upper.parent!;
    // ebeveyn → model dönüşümü ve eğim açısı
    mP.multiplyMatrices(mInv, parent.matrixWorld);
    qT.setFromRotationMatrix(mP);
    const parentPitch = 2 * Math.atan2(qT.x, qT.w);
    mP.invert();
    vS.set(L.rig.x, sy, sz).applyMatrix4(mP); // taban hedefi, ebeveyn uzayında
    // toynak açısı (ebeveyn uzayında) ve bilek hedefi C = S − R(ψ)·taban
    const psi = L.psi0 + flex - parentPitch;
    const c = Math.cos(psi), sn = Math.sin(psi);
    const ry = L.soleY * c - L.soleZ * sn;
    const rz = L.soleY * sn + L.soleZ * c;
    // kalkış model "yukarı"sında: ebeveyn uzayına döndür
    const ly = liftC * Math.cos(parentPitch), lz = -liftC * Math.sin(parentPitch);
    const ty = vS.y - ry + ly - L.upper.position.y;
    const tz = vS.z - rz + lz - L.upper.position.z;
    const dRaw = Math.hypot(ty, tz);
    const d = Math.min(L.L1 + L.L2 - 1e-4, Math.max(Math.abs(L.L1 - L.L2) + 1e-3, dRaw));
    const cosA = (L.L1 * L.L1 + d * d - L.L2 * L.L2) / (2 * L.L1 * d);
    const A = Math.acos(Math.min(1, Math.max(-1, cosA)));
    const phiT = ang(ty, tz);
    // aşağı bakan bacakta φ azalırsa nokta öne (+z) gider: ön bacak eklemi öne, arka bacak eklemi geriye
    const phiB = L.rig.fore ? phiT - A : phiT + A;
    const by = L.L1 * Math.cos(phiB), bz = L.L1 * Math.sin(phiB);
    const th1 = phiB - L.phiU;
    const th2 = ang(ty - by, tz - bz) - th1 - L.phiW;
    const th3 = psi - th1 - th2;
    L.upper.quaternion.setFromAxisAngle(X, th1);
    L.lower.quaternion.setFromAxisAngle(X, th2);
    L.hoof.quaternion.setFromAxisAngle(X, th3);
  }

  /** Kırbaç vuruşu (kaldır → savur → toparla, 0.55 sn). */
  strike() {
    this.whipT = 0;
  }
  /** Elle sürme itişi (güçlü pompa). */
  push() {
    this.pushT = 0;
  }

  /** Basış (touchdown) fazları — mevcut gait'e göre; toynak sesi bunları kullanır. */
  contactPhases(): number[] {
    return this.offsets;
  }

  update(a: AnimInput) {
    const d = this.data;
    // her kare dinlenme pozundan başla (eklemeler birikmesin)
    for (const [b, r] of this.rest) {
      b.position.copy(r.p);
      b.quaternion.copy(r.q);
    }
    const target = gaitFor(a.v);
    this.gait = target;
    const bl = 1 - Math.exp(-a.dt * 5);
    // ayak sırası ve gait parametreleri yumuşak geçişli
    const want = FOOTFALL[target];
    for (let i = 0; i < 4; i++) this.offsets[i] = (this.offsets[i]! + wrapDelta(want[i]! - this.offsets[i]!) * bl + 1) % 1;
    const gk = GAIT_K[target];
    const P = this.par;
    P.dutyF += (gk.duty[0] - P.dutyF) * bl;
    P.dutyH += (gk.duty[1] - P.dutyH) * bl;
    P.lift += (gk.lift - P.lift) * bl;
    P.foldF += (gk.fold[0] - P.foldF) * bl;
    P.foldH += (gk.fold[1] - P.foldH) * bl;
    P.bobA += (gk.bob[0] - P.bobA) * bl;
    P.bobP += wrapDelta(gk.bob[1] - P.bobP) * bl;
    P.pitch += (gk.pitch - P.pitch) * bl;
    P.body += (gk.body - P.body) * bl;
    const moving = a.v > 0.15 && a.hz > 0;
    this.amp += ((moving ? Math.min(1, a.v / 0.9) : 0) - this.amp) * (1 - Math.exp(-a.dt * 6));
    const amp = this.amp;
    const bobMul = BOB_PER_STRIDE[target];

    // ---- Gövde: salınım + öne/arkaya eğilme (prosedürel) ----
    const bph = 2 * Math.PI * (a.phase * bobMul - P.bobP);
    const rootBob = P.bobA * amp * Math.cos(bph);
    const root = this.bones.get('root');
    if (root) {
      root.position.y = d.rootBindY - RIDE_DROP + rootBob;
      root.quaternion.setFromAxisAngle(X, P.pitch * amp * Math.sin(bph));
    }
    // omurga/boyun/baş/kuyruk/jokey: klipten (klibin arka-sol basışı bizim faz 0'a hizalanır)
    const clipPh = a.phase * (bobMul === 2 ? 2 : 1) + (d.touchdown[2] ?? 0);
    const bodyAmt = Math.min(1, amp) * P.body;
    for (const t of d.tracks) {
      if (t.leg >= 0 || t.bone === 'root') continue;
      const bone = this.bones.get(t.bone);
      if (!bone) continue;
      const s = sampleTrack(t, (((clipPh % 1) + 1) % 1) * d.duration);
      if (t.prop === 'quaternion') {
        qA.set(t.neutral[0]!, t.neutral[1]!, t.neutral[2]!, t.neutral[3]!);
        qB.set(s[0]!, s[1]!, s[2]!, s[3]!);
        bone.quaternion.copy(qA).slerp(qB, bodyAmt);
      } else {
        vA.set(t.neutral[0]!, t.neutral[1]!, t.neutral[2]!);
        vB.set(s[0]!, s[1]!, s[2]!);
        bone.position.copy(vA).lerp(vB, bodyAmt);
      }
    }

    // yorgunluk: baş ve boyun aşağı, kulak geride (kemik varsa)
    this.tired += ((a.tired ?? 0) - this.tired) * (1 - Math.exp(-a.dt * 1.5));
    if (this.tired > 0.01) {
      if (this.neckB) this.neckB.quaternion.multiply(qT.setFromAxisAngle(X, 0.38 * this.tired));
      if (this.headB) this.headB.quaternion.multiply(qT.setFromAxisAngle(X, 0.22 * this.tired));
    }

    // ---- Bacaklar: basışta yere sabit toynak, salınımda katlanma (2 kemik IK + toynak açısı) ----
    this.model.updateMatrixWorld(true);
    mInv.copy(this.model.matrixWorld).invert();
    for (let i = 0; i < this.legs.length; i++) {
      const L = this.legs[i]!;
      const ph = (((a.phase - this.offsets[i]!) % 1) + 1) % 1;
      const fore = L.rig.fore;
      let D = fore ? P.dutyF : P.dutyH;
      if (moving) D = Math.min(D, ((fore ? STANCE_MAX.fore : STANCE_MAX.hind) * a.hz) / a.v);
      D = Math.max(0.08, D);
      const stanceLen = moving ? (a.v * D) / a.hz : 0;
      let sz: number, sy = 0, flex = 0, liftC = 0;
      if (ph < D) {
        const s = ph / D;
        sz = L.rig.zc + stanceLen * (0.5 - s);
        // topuk kalkışı: basışın son çeyreğinde toynak ucu üzerinde döner
        flex = s > 0.72 ? ((s - 0.72) / 0.28) ** 2 * 0.2 * amp : 0;
        // yük altında bilek (fetlock) çöker: basış ortasında en derin, hızla artar
        liftC = -(fore ? 0.055 : 0.045) * Math.min(1, a.v / 15) * amp * Math.sin(Math.PI * s);
      } else {
        const s = (ph - D) / (1 - D);
        const e = s * s * (3 - 2 * s);
        sz = L.rig.zc + stanceLen * (-0.5 + e) + (fore ? 0.1 * amp * Math.sin(Math.PI * e) * e : 0);
        const fold = fore ? P.foldF : P.foldH;
        // ön bacak: katlanma salınımın ortasında zirve; arka: erken zirve (itiş sonrası)
        const sf = fore ? Math.sin(Math.PI * Math.pow(s, 0.85)) : Math.sin(Math.PI * Math.pow(s, 0.65));
        flex = (0.5 * (1 - s) ** 3 + fold * sf) * amp;
        liftC = P.lift * (fore ? 1.25 : 1) * amp * sf;
        sy = 0.02 * amp * Math.sin(Math.PI * s);
      }
      this.solveLeg(L, sz, sy, flex, liftC);
    }

    // ---- Jokey ----
    if (this.torso) {
      // yay-sönümlü pelvis: atın salınımını emer (jokey gövdesi sabit kalmaya çalışır)
      const wn = 2 * Math.PI * 2.2;
      const tgt = -rootBob * 0.75;
      const h = Math.min(a.dt, 0.02);
      this.jv += (wn * wn * (tgt - this.jy) - 2 * 0.7 * wn * this.jv) * h;
      this.jy += this.jv * h;
      // eğilme: dörtnalda kauçuk duruş, dizginde doğrulma
      const gaitLean = { walk: 0.05, trot: 0.12, canter: 0.22, gallop: 0.32 }[target];
      const leanWant = (a.rein ? gaitLean - 0.2 : gaitLean) + 0.06 * a.urge;
      this.lean += (leanWant - this.lean) * (1 - Math.exp(-a.dt * 4));
      // elle sürme: adımla senkron pompa (boyunla birlikte ileri-geri)
      this.pushT = Math.min(1, this.pushT + a.dt / 0.45);
      const pump = (0.05 * a.urge + 0.08 * Math.sin(Math.PI * this.pushT) * (this.pushT < 1 ? 1 : 0)) * Math.sin(2 * Math.PI * (a.phase - 0.15));
      // kırbaç: kaldır → savur → toparla
      this.whipT = Math.min(1, this.whipT + a.dt / 0.55);
      const w = this.whipT;
      let twist = 0;
      if (this.armU && this.armF && this.armH && this.whipNode) {
        const e = (t: number) => t * t * (3 - 2 * t);
        let uf = this.upperRest, ut = this.upperRest, ff = this.foreRest, ft = this.foreRest, wf = WHIP_REST, wt = WHIP_REST, ap = 0;
        if (w < 0.35) {
          ut = UPPER_UP;
          ft = FORE_UP;
          wt = WHIP_UP;
          ap = e(w / 0.35);
          twist = 0.2 * ap;
        } else if (w < 0.6) {
          uf = UPPER_UP;
          ff = FORE_UP;
          wf = WHIP_UP;
          ut = UPPER_BACK;
          ft = FORE_BACK;
          wt = WHIP_DOWN;
          ap = ((w - 0.35) / 0.25) ** 2; // savurma hızlanarak
          twist = 0.2 - 0.34 * ap;
        } else if (w < 1) {
          uf = UPPER_BACK;
          ff = FORE_BACK;
          wf = WHIP_DOWN;
          ap = e((w - 0.6) / 0.4);
          twist = -0.14 * (1 - ap);
        }
        // gövde uzayında hedef yönler → yerel kemik dönüşleri
        const qU = qA.setFromUnitVectors(this.upperRest, vA.copy(uf).lerp(ut, ap).normalize()).clone();
        const qF = new THREE.Quaternion().setFromUnitVectors(this.foreRest, vB.copy(ff).lerp(ft, ap).normalize());
        this.armU.quaternion.copy(qU);
        this.armF.quaternion.copy(qU.clone().invert().multiply(qF));
        // bilek: kırbacın gövde-uzayı yönünü tam kontrol et
        const qWhipWorld = new THREE.Quaternion().setFromUnitVectors(WHIP_REST, vS.copy(wf).lerp(wt, ap).normalize());
        // el kemiği gövde uzayında qF ile döner; kırbacın dinlenme yönü bind'de WHIP_REST → istenen: qWhip * WHIP_REST
        this.armH.quaternion.copy(qF.clone().invert().multiply(qWhipWorld));
      } else if (this.whipPivot) {
        const e = (t: number) => t * t * (3 - 2 * t);
        // kol: kaldır (el omuz üstüne) → geriye savur → dizgine dön
        let af = ARM_REST, at = ARM_REST, ap = 0;
        if (w < 0.35) {
          at = ARM_UP;
          ap = e(w / 0.35);
        } else if (w < 0.6) {
          af = ARM_UP;
          at = ARM_BACK;
          ap = e((w - 0.35) / 0.25);
        } else if (w < 1) {
          af = ARM_BACK;
          ap = e((w - 0.6) / 0.4);
        }
        vB.copy(af).lerp(at, ap).normalize();
        qB.setFromUnitVectors(ARM_REST, vB);
        const ang = 2 * Math.acos(Math.min(1, Math.abs(qB.w)));
        if (this.arm) {
          this.arm.angle.value = ang < 1e-4 ? 0 : ang * Math.sign(qB.w);
          if (ang >= 1e-4) this.arm.axis.value.set(qB.x, qB.y, qB.z).normalize();
        }
        // el (kırbaç tutma noktası) kolla birlikte döner; gövde kemiği yerelinde
        vS.copy(ARM.hand).sub(ARM.shoulder).applyQuaternion(qB).add(ARM.shoulder).sub(ARM.torsoBind);
        this.whipPivot.position.copy(vS);
        let from = WHIP_REST, to = WHIP_REST, p = 0;
        if (w < 0.35) {
          to = WHIP_UP;
          p = e(w / 0.35);
          twist = 0.18 * p;
        } else if (w < 0.6) {
          from = WHIP_UP;
          to = WHIP_DOWN;
          p = ((w - 0.35) / 0.25) ** 2;
          twist = 0.18 - 0.3 * p;
        } else if (w < 1) {
          from = WHIP_DOWN;
          p = e((w - 0.6) / 0.4);
          twist = -0.12 * (1 - p);
        }
        vA.copy(from).lerp(to, p).normalize();
        this.whipPivot.quaternion.setFromUnitVectors(Y, vA);
      }
      // yorgunluk: jokey doğrulup çöker
      if (this.tired > 0.01) this.lean -= this.tired * 0.25 * (1 - Math.exp(-a.dt * 3));
      this.torso.position.y += this.jy;
      this.torso.position.z += pump * 0.25;
      qT.setFromAxisAngle(X, this.lean + pump);
      this.torso.quaternion.multiply(qT);
      if (twist) this.torso.quaternion.multiply(qT.setFromAxisAngle(Y, twist));
      // baş ileri bakar: eğilmeyi kısmen telafi et
      if (this.head) this.head.quaternion.multiply(qT.setFromAxisAngle(X, -(this.lean + pump) * 0.7));
    }
  }
}
