/**
 * GLB pişirme aracı (tarayıcıda, Playwright ile çalıştırılır).
 *  - horse: toynak düzeltmesi + kemikli kırbaç kolu + prosedürel çözücüden pişirilmiş animasyon klipleri
 *  - venue: ayrıntılı pist/çim dokuları + statik tribün kalabalığı + yarış koridoru temizlik raporu
 * Çıktılar window.__out içine base64 olarak yazılır; tools/bake/run.py dosyaya kaydeder.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addWhipArmRig, analyseGait, fixHooves, FOOTFALL, HorseAnimator, ARM_BONES } from '../../src/three/HorseAnimator';
import { strideHz } from '../../src/simulation/config';
import { enhanceVenueSurfaces, STAND } from '../../src/three/VenueDetail';
import { TrackModel } from '../../src/simulation/TrackModel';
import { mulberry32 } from '../../src/simulation/rng';

const out: Record<string, unknown> = {};
(window as unknown as { __out: unknown }).__out = out;

function toB64(buf: ArrayBuffer) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

async function exportGlb(scene: THREE.Object3D, animations: THREE.AnimationClip[]) {
  const ex = new GLTFExporter();
  const res = await ex.parseAsync(scene, { binary: true, animations, onlyVisible: true, maxTextureSize: 2048 });
  return res as ArrayBuffer;
}

// ------------------------------------------------------------------ AT
interface ClipSpec {
  name: string;
  v: number;
  cycles: number;
  rein?: boolean;
  urge?: number;
  tired?: number;
  whip?: boolean;
  push?: boolean;
  loop: boolean;
  note: string;
}
const CLIPS: ClipSpec[] = [
  { name: 'idle', v: 0, cycles: 1, loop: true, note: 'Ayakta bekleme (kapı / paddock)' },
  { name: 'walk', v: 1.6, cycles: 1, loop: true, note: 'Yürüyüş, 4 vuruş' },
  { name: 'trot', v: 3.8, cycles: 1, loop: true, note: 'Tırıs, çapraz çiftler' },
  { name: 'canter', v: 7.5, cycles: 1, loop: true, note: 'Canter, 3 vuruş (sağ lead)' },
  { name: 'gallop', v: 15, cycles: 1, loop: true, note: 'Dörtnala (transverse, sağ lead), yarış seyri' },
  { name: 'gallop_sprint', v: 17.5, cycles: 1, urge: 1, loop: true, note: 'Son düzlük sprinti: tam adım açıklığı, jokey pompalar' },
  { name: 'gallop_rein', v: 13.5, cycles: 1, rein: true, loop: true, note: 'Dizgin tutma: jokey doğrulur, tempo düşük' },
  { name: 'gallop_push', v: 16, cycles: 2, urge: 1, push: true, loop: true, note: 'Elle sürme (kırbaç hakkı bitince)' },
  { name: 'gallop_whip', v: 16.5, cycles: 2, urge: 0.6, whip: true, loop: false, note: 'Kırbaç: kol kalkar → geriye savrulur → dizgine döner (0.55 sn)' },
  { name: 'cooldown_trot_tired', v: 3.6, cycles: 2, tired: 1, loop: true, note: 'Finiş sonrası yorgun tırıs, baş aşağı' },
  { name: 'walk_tired', v: 1.5, cycles: 1, tired: 1, loop: true, note: 'Yorgun yürüyüş (soğuma sonu)' },
];
const FPS = 30;

async function bakeHorse() {
  const gltf = await new GLTFLoader().loadAsync('./in/horse.glb');
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const clip = gltf.animations.find((a) => a.name === 'gallop') ?? gltf.animations[0]!;
  fixHooves(scene);
  // forma kolu sınıflandırıcı: doku rengi (turuncu kol) — bu modelin forma dokusuna göre
  const pix = new Map<THREE.Texture, { d: Uint8ClampedArray; w: number; h: number }>();
  const sample = (m: THREE.SkinnedMesh, i: number) => {
    const map = (m.material as THREE.MeshStandardMaterial).map;
    const uv = m.geometry.getAttribute('uv');
    if (!map || !uv) return false;
    let P = pix.get(map);
    if (!P) {
      const img = map.image as CanvasImageSource & { width: number; height: number };
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      const cx = cv.getContext('2d')!;
      cx.drawImage(img, 0, 0);
      P = { d: cx.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height };
      pix.set(map, P);
    }
    const u = uv.getX(i), v = uv.getY(i);
    const x = Math.min(P.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * P.w)));
    const y = Math.min(P.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * P.h)));
    const k = (y * P.w + x) * 4;
    const r = P.d[k]!, g = P.d[k + 1]!, b = P.d[k + 2]!;
    return r > 150 && r - g > 60 && g > 30 && b < 120; // turuncu forma kolu
  };
  const armOk = addWhipArmRig(scene, sample);
  const gait = analyseGait(gltf, clip);
  // bind TRS'yi sakla
  const nodes: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) nodes.push(o);
  });
  const bind = new Map(nodes.map((n) => [n, { p: n.position.clone(), q: n.quaternion.clone(), s: n.scale.clone() }]));
  const anim = new HorseAnimator(scene, gait);
  // animatör bacak boyu düzeltmesi (ölçek) — modelin kalıcı parçası
  const legScale = new Map(nodes.map((n) => [n, n.scale.clone()]));
  const clips: THREE.AnimationClip[] = [];
  const meta: Record<string, unknown>[] = [];
  for (const c of CLIPS) {
    const hz = c.v > 0.15 ? strideHz(c.v) : 0;
    const T = c.v > 0.15 ? c.cycles / hz : 1;
    const N = Math.max(2, Math.round(T * FPS));
    const dt = T / N;
    let phase = 0;
    const input = (d: number) => ({ phase, v: c.v, hz, tempo: 0.7, rein: !!c.rein, urge: c.urge ?? 0, dt: d, tired: c.tired ?? 0 });
    // ısınma: yumuşatılmış parametreler otursun
    for (let i = 0; i < 5 * FPS * 2; i++) {
      phase = (phase + hz * (1 / (FPS * 2))) % 1;
      anim.update(input(1 / (FPS * 2)));
    }
    phase = 0;
    for (let i = 0; i < FPS; i++) anim.update(input(0)); // faz 0'a otur
    if (c.whip) anim.strike();
    const times: number[] = [];
    const qs = new Map<THREE.Object3D, number[]>(), ps = new Map<THREE.Object3D, number[]>();
    for (const n of nodes) {
      qs.set(n, []);
      ps.set(n, []);
    }
    for (let i = 0; i <= N; i++) {
      if (i > 0) {
        phase = (phase + hz * dt) % 1;
        if (c.push && Math.abs((phase * 2) % 1) < hz * dt * 2) anim.push();
        anim.update(input(dt));
      } else anim.update(input(0));
      times.push(i * dt);
      for (const n of nodes) {
        qs.get(n)!.push(n.quaternion.x, n.quaternion.y, n.quaternion.z, n.quaternion.w);
        ps.get(n)!.push(n.position.x, n.position.y, n.position.z);
      }
    }
    const tracks: THREE.KeyframeTrack[] = [];
    for (const n of nodes) {
      const q = qs.get(n)!, p = ps.get(n)!;
      const varies = (a: number[], st: number) => {
        for (let i = st; i < a.length; i += st) for (let k = 0; k < st; k++) if (Math.abs(a[i + k]! - a[k]!) > 1e-5) return true;
        return false;
      };
      const b = bind.get(n)!;
      const differsQ = Math.abs(q[0]! - b.q.x) + Math.abs(q[1]! - b.q.y) + Math.abs(q[2]! - b.q.z) + Math.abs(q[3]! - b.q.w) > 1e-5;
      // tüm kemikler her klipte tam poz taşır (motorlar arası tutarlılık; eksik iz bind pozuna düşmez)
      void differsQ;
      tracks.push(new THREE.QuaternionKeyframeTrack(`${n.name}.quaternion`, times, q));
      const differsP = Math.abs(p[0]! - b.p.x) + Math.abs(p[1]! - b.p.y) + Math.abs(p[2]! - b.p.z) > 1e-5;
      void differsP;
      if (varies(p, 3) || n.name === 'root' || /jockey|arm|hand/.test(n.name) || Math.abs(p[0]! - b.p.x) + Math.abs(p[1]! - b.p.y) + Math.abs(p[2]! - b.p.z) > 1e-6) tracks.push(new THREE.VectorKeyframeTrack(`${n.name}.position`, times, p));
    }
    const ac = new THREE.AnimationClip(c.name, T, tracks);
    clips.push(ac);
    meta.push({ name: c.name, loop: c.loop, durationSec: +T.toFixed(4), strideHz: +hz.toFixed(3), strides: c.cycles, speedMps: c.v, rootMotion: false, note: c.note });
  }
  // bind pozuna dön; bacak ölçeği kalıcı
  for (const n of nodes) {
    const b = bind.get(n)!;
    n.position.copy(b.p);
    n.quaternion.copy(b.q);
    n.scale.copy(legScale.get(n)!);
  }
  scene.updateMatrixWorld(true);
  // footfall bilgisi (ses/parçacık tetikleme için): her bacağın faz 0'a göre basış anı
  // sıfır ağırlıklı eklem indekslerini temizle (glTF doğrulayıcı uyarısı)
  scene.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    const si = sm.geometry.getAttribute('skinIndex'), sw = sm.geometry.getAttribute('skinWeight');
    const SI = new Uint16Array(si.count * 4), SW = new Float32Array(si.count * 4);
    for (let i = 0; i < si.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        SW[i * 4 + k] = w > 1e-4 ? w : 0;
        SI[i * 4 + k] = w > 1e-4 ? si.getComponent(i, k) : 0;
        sum += SW[i * 4 + k]!;
      }
      for (let k = 0; k < 4; k++) SW[i * 4 + k] = SW[i * 4 + k]! / (sum || 1);
    }
    sm.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
    sm.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  });
  // ayak basış fazları (faz 0 = arka-sol basışı); ses/parçacık tetiklemek için: clip zamanı = faz / strideHz
  scene.userData = { derbiArena: { version: '1.3', fps: FPS, clips: meta, footfallPhases: FOOTFALL, legOrder: ['fl', 'fr', 'rl', 'rr'], armRig: armOk, bones: ARM_BONES } };
  const glb = await exportGlb(scene, clips);
  out.horse = toB64(glb);
  out.horseMeta = scene.userData.derbiArena;
}

// ------------------------------------------------------------------ HİPODROM
function personGeo(kind: number, rnd: () => number) {
  const parts: THREE.BufferGeometry[] = [];
  const col = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const SH = [0xc0392b, 0x1f5fbf, 0xf1c40f, 0xffffff, 0x27ae60, 0xe67e22, 0x8e44ad, 0x2c3e50, 0xd35400, 0x16a085, 0xe84393, 0x111111];
  const SK = [0xf2c9a5, 0xe0ac7e, 0xc68b59, 0x8d5a3b, 0xf5d6b8];
  const PA = [0x1d2a44, 0x2f2f2f, 0x5a4a3a, 0x3b5f8a, 0xcfc6b4];
  const shirt = new THREE.Color(SH[Math.floor(rnd() * SH.length)]!), skin = new THREE.Color(SK[Math.floor(rnd() * SK.length)]!), pants = new THREE.Color(PA[Math.floor(rnd() * PA.length)]!);
  parts.push(col(new THREE.BoxGeometry(0.34, 0.82, 0.22).translate(0, 0.41, 0), pants));
  parts.push(col(new THREE.BoxGeometry(0.44, 0.6, 0.26).translate(0, 1.12, 0), shirt));
  parts.push(col(new THREE.SphereGeometry(0.125, 8, 6).translate(0, 1.58, 0), skin));
  for (const side of [-1, 1]) {
    // poz: 0 iki kol yukarı, 1 tek kol sallama, 2 alkış, 3 kollar aşağı
    let a = 0.12;
    if (kind === 0) a = 2.6;
    else if (kind === 1) a = side > 0 ? 2.9 : 0.2;
    else if (kind === 2) a = 1.1;
    const arm = new THREE.BoxGeometry(0.11, 0.58, 0.12).translate(0, -0.27, 0).rotateZ(a * side).translate(0.28 * side, 1.4, kind === 2 ? 0.08 : 0);
    parts.push(col(arm, shirt));
    if (kind === 1 && side > 0 && rnd() < 0.5) {
      // bayrak (kırmızı/beyaz)
      const flag = new THREE.PlaneGeometry(0.5, 0.32).translate(0.25, 0, 0).rotateZ(0.2).translate(0.28 + 0.5, 1.4 + 0.55, 0);
      parts.push(col(flag, new THREE.Color(rnd() < 0.5 ? 0xe30a17 : 0xffffff)));
    }
  }
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return g;
}

function buildStaticCrowd(count: number) {
  const rnd = mulberry32(2026);
  const seats: { x: number; y: number; z: number; w: number }[] = [];
  const edges = Array.from({ length: STAND.bays + 1 }, (_, i) => STAND.x0 + ((STAND.x1 - STAND.x0) * i) / STAND.bays);
  for (let k = 0; k < STAND.rows; k++) {
    const z = STAND.frontZ + 1 + k * STAND.depth + 0.48, y = STAND.baseY + k * STAND.rise;
    for (let j = 0; j < STAND.bays; j++)
      for (let x = edges[j]! + STAND.aisle + 0.35; x < edges[j + 1]! - STAND.aisle - 0.3; x += 0.62) seats.push({ x, y, z, w: Math.exp(-Math.abs(x - 30) / 110) });
  }
  const pick = seats.map((s) => ({ s, k: Math.pow(rnd(), 1 / Math.max(0.02, s.w)) })).sort((a, b) => b.k - a.k).slice(0, count);
  const geos: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  for (const { s } of pick) {
    const kind = rnd() < 0.35 ? 0 : rnd() < 0.5 ? 1 : rnd() < 0.5 ? 2 : 3;
    const g = personGeo(kind, rnd);
    const h = 0.9 + rnd() * 0.18;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI + (rnd() - 0.5) * 0.5);
    m.compose(new THREE.Vector3(s.x + (rnd() - 0.5) * 0.12, s.y, s.z), q, sc.set(h, h, h));
    geos.push(g.applyMatrix4(m));
  }
  // birkaç parçaya böl (kamera ayıklama için): tribün bölmeleri boyunca 8 ağ
  const groups = new THREE.Group();
  groups.name = 'crowd';
  const chunk = Math.ceil(geos.length / 8);
  const mat = new THREE.MeshStandardMaterial({ name: 'crowd_vertex_color', vertexColors: true, roughness: 0.9 });
  for (let i = 0; i < geos.length; i += chunk) {
    const g = mergeGeometries(geos.slice(i, i + chunk), false)!;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `crowd_${i / chunk}`;
    groups.add(mesh);
  }
  geos.forEach((g) => g.dispose());
  return groups;
}

async function bakeVenue() {
  const gltf = await new GLTFLoader().loadAsync('./in/hipodrom.glb');
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  // yarış koridoru temizlik raporu: kum ve çim koridorunda aşağı ışın; pist yüzeyi dışında çarpılan her şey kaydedilir
  const ray = new THREE.Raycaster();
  const hits: Record<string, number> = {};
  const allowed = /track_dirt|track_turf|marking|ground_grass|terrain/;
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const corridorReport: Record<string, unknown> = {};
  for (const surface of ['dirt', 'turf']) {
    const tm = TrackModel.forSurface(1600, surface);
    for (let u = 0; u < tm.L; u += 2) {
      for (let off = 0.6; off <= 14; off += 1.6) {
        const p = tm.pointAtU(u, off);
        ray.set(new THREE.Vector3(p.x, 3.2, p.z), new THREE.Vector3(0, -1, 0));
        ray.far = 3.0;
        for (const h of ray.intersectObjects(meshes, false)) {
          const nm = h.object.name || h.object.parent?.name || '?';
          if (allowed.test(nm)) continue;
          const key = `${surface}:${nm}`;
          hits[key] = (hits[key] ?? 0) + 1;
        }
      }
    }
  }
  corridorReport.intrusions = hits;
  // start kapıları: yarış koridorundadır (bilerek). Varsayılan görünmez; oyun yalnızca yarışın start kapısını açar.
  for (const n of ['start_gate_1200', 'start_gate_1600', 'start_gate_2000']) {
    const g = scene.getObjectByName(n);
    if (g) g.userData.derbiArena = { role: 'start_gate', note: 'Yalnızca o mesafedeki yarışta görünür yapın; çıkıştan 2 sn sonra pistten çekin.' };
  }
  // koridoru kesen diğer nesneler (kapı ve finiş direği hariç) kaldırılır
  const removed: string[] = [];
  for (const key of Object.keys(hits)) {
    const nm = key.split(':')[1]!;
    if (/start_gate|startgate|winning_post|rail_white|pole_metal|distance_signs/.test(nm)) continue;
    const o = scene.getObjectByName(nm);
    if (o && o.parent) {
      o.parent.remove(o);
      removed.push(nm);
    }
  }
  corridorReport.removed = removed;
  // ayrıntılı yüzeyler
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  scene.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh) mats.set((mm.material as THREE.Material).name, mm.material as THREE.MeshStandardMaterial);
  });
  enhanceVenueSurfaces(mats, 1024);
  // kalabalık
  scene.add(buildStaticCrowd(1800));
  scene.userData = { derbiArena: { version: '1.3', track: { centreRadius: 143, straight: 450, finishX: 30, dirtInnerRadius: 129, turfInnerRadius: 102 }, corridor: corridorReport } };
  const glb = await exportGlb(scene, []);
  out.venue = toB64(glb);
  out.venueMeta = scene.userData.derbiArena;
}

(async () => {
  try {
    const which = new URLSearchParams(location.search).get('what') ?? 'horse';
    if (which === 'horse') await bakeHorse();
    else await bakeVenue();
    out.done = true;
  } catch (e) {
    out.error = String((e as Error).stack ?? e);
    out.done = true;
  }
})();
