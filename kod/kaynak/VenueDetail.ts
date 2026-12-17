import * as THREE from 'three';
import { mulberry32 } from '../simulation/rng';

/**
 * Hipodrom ayrıntıları (tamamı prosedürel; dış görsel/lisans gerektirmez):
 *  - Tribünde 3D seyirciler (InstancedMesh + vertex shader animasyonu: zıplama, kol sallama, alkış).
 *  - Toynakların kaldırdığı kum/çim parçacıkları.
 *  - Pist ve çim için ayrıntılı dokular (tırmık izleri, toynak izleri, biçme şeritleri) + normal haritaları.
 *  - Bulutlu gökyüzü (eşdikdörtgen panorama).
 * Tribün ölçüleri assets/hipodrom_manifest.json ve tools/hipodrom/hippo_build.py ile aynıdır.
 */

export const STAND = { x0: -78, x1: 138, frontZ: 175, rows: 18, depth: 0.95, rise: 0.42, baseY: 1.1, bays: 8, aisle: 1.1 };

// ---------------------------------------------------------------- Seyirciler

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** Tek seyirci: bacak, gövde (forma rengi), baş, iki kol. part: 0 bacak, 1 gövde, 2 baş, 3 sol kol, 4 sağ kol. */
function personGeometry(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [
    [box(0.34, 0.82, 0.22, 0, 0.41, 0), 0],
    [box(0.44, 0.6, 0.26, 0, 1.12, 0), 1],
    [new THREE.IcosahedronGeometry(0.125, 0).translate(0, 1.58, 0), 2],
    [box(0.11, 0.58, 0.12, -0.28, 1.12, 0), 3],
    [box(0.11, 0.58, 0.12, 0.28, 1.12, 0), 4],
  ];
  const pos: number[] = [], nrm: number[] = [], part: number[] = [];
  for (const [g0, p] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const a = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i), a.getY(i), a.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      part.push(p);
    }
    g0.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

export interface Crowd {
  mesh: THREE.InstancedMesh;
  /** t: saniye; excite 0..1 (son düzlük/finişte 1) */
  update(t: number, excite: number): void;
  setCount(n: number): void;
  dispose(): void;
}

const SHIRTS = [0xc0392b, 0x1f5fbf, 0xf1c40f, 0xffffff, 0x27ae60, 0xe67e22, 0x8e44ad, 0x2c3e50, 0xd35400, 0x16a085, 0xe84393, 0x111111];
const SKINS = [0xf2c9a5, 0xe0ac7e, 0xc68b59, 0x8d5a3b, 0xf5d6b8];
const PANTS = [0x1d2a44, 0x2f2f2f, 0x5a4a3a, 0x3b5f8a, 0xcfc6b4];

/**
 * Tribün basamaklarına seyirci yerleştirir. Finiş direğine (x=30) yakın koltuklar daha dolu.
 * count: kalite profiline göre (0 → seyirci yok, yalnızca GLB'deki tribün dokusu).
 */
export function createCrowd(maxCount: number, seed = 1): Crowd {
  const rnd = mulberry32(seed ^ 0xc40d);
  const seats: { x: number; y: number; z: number; w: number }[] = [];
  const edges = Array.from({ length: STAND.bays + 1 }, (_, i) => STAND.x0 + ((STAND.x1 - STAND.x0) * i) / STAND.bays);
  for (let k = 0; k < STAND.rows; k++) {
    const z = STAND.frontZ + 1 + k * STAND.depth + 0.48;
    const y = STAND.baseY + k * STAND.rise;
    for (let j = 0; j < STAND.bays; j++) {
      for (let x = edges[j]! + STAND.aisle + 0.35; x < edges[j + 1]! - STAND.aisle - 0.3; x += 0.62) {
        seats.push({ x, y, z, w: Math.exp(-Math.abs(x - 30) / 110) * (1 - k * 0.012) });
      }
    }
  }
  // ağırlıklı örnekleme (anahtar = r^(1/w))
  const keyed = seats.map((s) => ({ s, k: Math.pow(rnd(), 1 / Math.max(0.02, s.w)) })).sort((a, b) => b.k - a.k);
  const n = Math.min(maxCount, keyed.length);
  const geo = personGeometry();
  const seedAttr = new Float32Array(n * 4);
  const skin = new Float32Array(n * 3), pants = new Float32Array(n * 3);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uni = { uTime: { value: 0 }, uExcite: { value: 0.3 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uni.uTime;
    sh.uniforms.uExcite = uni.uExcite;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aPart; attribute vec4 aSeed; attribute vec3 aSkin; attribute vec3 aPants;
uniform float uTime; uniform float uExcite;
varying vec3 vCrowdCol;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float ph = aSeed.x * 6.2831, kind = aSeed.y, energy = aSeed.z;
  float ex = clamp(uExcite * (0.55 + 0.45 * energy), 0.0, 1.0);
  float t = uTime * (1.6 + aSeed.w * 0.9) + ph;
  // kollar: omuzdan kaldır + salla (tür 0: iki kol yukarı, tür 1: tek kol bayrak gibi, tür 2: alkış)
  if (aPart > 2.5) {
    float side = aPart < 3.5 ? -1.0 : 1.0;
    vec3 piv = vec3(0.28 * side, 1.38, 0.0);
    float raise;
    if (kind < 0.45) raise = ex * (2.5 + 0.35 * sin(t * 3.0));
    else if (kind < 0.75) raise = side > 0.0 ? ex * (2.7 + 0.5 * sin(t * 5.0)) : 0.15 * ex;
    else raise = ex * 1.2 + 0.25 * ex * abs(sin(t * 7.0));
    raise += 0.12 + 0.08 * sin(t * 0.7);
    float a = raise * -side;
    vec3 p = transformed - piv;
    transformed = piv + vec3(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a), p.z);
    if (kind >= 0.75) transformed.x -= side * 0.12 * ex * (0.5 + 0.5 * sin(t * 7.0)); // alkış: eller içe
  }
  // zıplama ve gövde salınımı
  float jump = ex * ex * max(0.0, sin(t * 2.2)) * (kind < 0.45 ? 0.22 : 0.08);
  transformed.y += jump;
  transformed.x += sin(t * 0.9) * 0.03 * transformed.y;
}`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
vCrowdCol = aPart < 0.5 ? aPants : (aPart > 1.5 && aPart < 2.5) ? aSkin : vec3(1.0);
#ifdef USE_INSTANCING_COLOR
if (!(aPart < 0.5 || (aPart > 1.5 && aPart < 2.5))) vCrowdCol = instanceColor.rgb;
#endif`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowdCol;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vCrowdCol;');
  };
  mat.customProgramCacheKey = () => 'crowd-v1';
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  mesh.name = 'crowd3d';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const st = keyed[i]!.s;
    const h = 0.9 + rnd() * 0.18;
    s.set(h, h, h);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI + (rnd() - 0.5) * 0.5); // piste (−Z) bakar
    p.set(st.x + (rnd() - 0.5) * 0.12, st.y, st.z + (rnd() - 0.5) * 0.1);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(SHIRTS[Math.floor(rnd() * SHIRTS.length)]!));
    seedAttr.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    c.setHex(SKINS[Math.floor(rnd() * SKINS.length)]!);
    skin.set([c.r, c.g, c.b], i * 3);
    c.setHex(PANTS[Math.floor(rnd() * PANTS.length)]!);
    pants.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedAttr, 4));
  geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
  geo.setAttribute('aPants', new THREE.InstancedBufferAttribute(pants, 3));
  mesh.count = n;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.needsUpdate = true;
  return {
    mesh,
    update(t, excite) {
      uni.uTime.value = t;
      uni.uExcite.value += (excite - uni.uExcite.value) * 0.05;
    },
    setCount(c2) {
      mesh.count = Math.min(n, Math.max(0, c2));
      mesh.visible = mesh.count > 0;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      mesh.dispose();
    },
  };
}

// ---------------------------------------------------------------- Toynak parçacıkları

export class HoofDust {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private size: Float32Array;
  private col: Float32Array;
  private next = 0;
  private rnd = mulberry32(0xd057);

  constructor(private max = 700) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute float aLife; attribute float aSize; attribute vec3 aCol; uniform float uScale;
        varying float vA; varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float grow = 1.0 + (1.0 - aLife) * 1.6;
          gl_PointSize = aLife > 0.0 ? aSize * grow * uScale / max(0.5, -mv.z) : 0.0;
          vA = aLife; vC = aCol;
        }`,
      fragmentShader: `varying float vA; varying vec3 vC;
        void main() {
          vec2 d = gl_PointCoord - 0.5; float r = dot(d, d);
          if (r > 0.25 || vA <= 0.0) discard;
          gl_FragColor = vec4(vC, (1.0 - r * 4.0) * min(1.0, vA * 2.2) * 0.75);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.name = 'hoofDust';
  }

  /** Bir toynak basışı: (x,z) atın konumu, heading TrackModel yönü (fx = cos h, fz = sin h), v m/s. */
  emit(x: number, z: number, heading: number, v: number, surface: string, wet: boolean, n = 3) {
    const fx = Math.cos(heading), fz = Math.sin(heading);
    const turf = surface === 'turf' || surface === 'çim';
    const r = this.rnd;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const back = -0.4 - r() * 1.1, side = (r() - 0.5) * 0.8;
      this.pos[i * 3] = x + fx * back - fz * side;
      this.pos[i * 3 + 1] = 0.05 + r() * 0.1;
      this.pos[i * 3 + 2] = z + fz * back + fx * side;
      const kick = 0.25 + r() * 0.35;
      this.vel[i * 3] = -fx * v * kick + (r() - 0.5) * 1.2;
      this.vel[i * 3 + 1] = 1.2 + r() * 2.2;
      this.vel[i * 3 + 2] = -fz * v * kick + (r() - 0.5) * 1.2;
      this.life[i] = 1;
      this.size[i] = turf ? 0.05 + r() * 0.06 : 0.07 + r() * 0.12;
      const shade = 0.85 + r() * 0.3;
      const base = turf ? (r() < 0.6 ? [0.29, 0.42, 0.2] : [0.4, 0.31, 0.21]) : wet ? [0.36, 0.26, 0.18] : [0.62, 0.49, 0.36];
      this.col.set([base[0]! * shade, base[1]! * shade, base[2]! * shade], i * 3);
    }
    const g = this.points.geometry;
    g.getAttribute('aSize').needsUpdate = true;
    g.getAttribute('aCol').needsUpdate = true;
  }

  update(dt: number, pixelScale: number) {
    if (dt <= 0) return;
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale!.value = pixelScale;
    const drag = Math.exp(-dt * 2.2);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i] = this.life[i]! - dt * 1.4;
      this.vel[i * 3]! *= drag;
      this.vel[i * 3 + 2]! *= drag;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! - 9.8 * dt * 0.8;
      this.pos[i * 3] = this.pos[i * 3]! + this.vel[i * 3]! * dt;
      this.pos[i * 3 + 1] = Math.max(0.02, this.pos[i * 3 + 1]! + this.vel[i * 3 + 1]! * dt);
      this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! + this.vel[i * 3 + 2]! * dt;
    }
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('aLife').needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

// ---------------------------------------------------------------- Dokular

function hash(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Döşenebilir değer gürültüsü (periyot p hücre). */
function vnoise(x: number, y: number, p: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(((xi % p) + p) % p, ((yi % p) + p) % p, s), b = hash((((xi + 1) % p) + p) % p, ((yi % p) + p) % p, s);
  const c = hash(((xi % p) + p) % p, (((yi + 1) % p) + p) % p, s), d = hash((((xi + 1) % p) + p) % p, (((yi + 1) % p) + p) % p, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, p: number, oct: number, s: number) {
  let v = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) {
    v += a * vnoise(x * f, y * f, p * f, s + o);
    a *= 0.5;
    f *= 2;
  }
  return v;
}

interface SurfaceMaps {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
}

/** Yükseklik + renk alanından renk ve normal haritası üretir (u = pist boyunca). */
function bake(
  size: number,
  fn: (u: number, v: number) => [number, number, number, number],
  normalStrength: number,
  post?: (H: Float32Array, rgba: Uint8ClampedArray, size: number) => void,
): SurfaceMaps {
  const col = document.createElement('canvas');
  col.width = col.height = size;
  const nrm = document.createElement('canvas');
  nrm.width = nrm.height = size;
  const cg = col.getContext('2d')!, ng = nrm.getContext('2d')!;
  const ci = cg.createImageData(size, size), ni = ng.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b, h] = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      ci.data[i] = r;
      ci.data[i + 1] = g;
      ci.data[i + 2] = b;
      ci.data[i + 3] = 255;
      H[y * size + x] = h;
    }
  post?.(H, ci.data, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const hl = H[y * size + ((x - 1 + size) % size)]!, hr = H[y * size + ((x + 1) % size)]!;
      const hd = H[((y - 1 + size) % size) * size + x]!, hu = H[((y + 1) % size) * size + x]!;
      let nx = (hl - hr) * normalStrength, ny = (hd - hu) * normalStrength;
      const l = Math.hypot(nx, ny, 1);
      nx /= l;
      ny /= l;
      const i = (y * size + x) * 4;
      ni.data[i] = (nx * 0.5 + 0.5) * 255;
      ni.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      ni.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      ni.data[i + 3] = 255;
    }
  cg.putImageData(ci, 0, 0);
  ng.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(nrm);
  for (const t of [map, normal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
  }
  return { map, normal };
}

/** Yarış kumu: 8×8 m karo. Tırmık oluk çizgileri pist boyunca, toynak izleri, ince kum gürültüsü. */
function dirtMaps(size: number): SurfaceMaps {
  const grooves = 64; // 8 m / 64 ≈ 12.5 cm aralık
  return bake(
    size,
    (u, v) => {
      const lo = fbm(u * 4, v * 4, 4, 3, 3);
      const fine = fbm(u * 64, v * 64, 64, 2, 7);
      const wob = (fbm(u * 8, v * 2, 8, 2, 11) - 0.5) * 0.35;
      const g = Math.sin((v * grooves + wob) * Math.PI * 2);
      const h = 0.5 + g * 0.18 * (0.6 + lo) + (fine - 0.5) * 0.35;
      const shade = 0.86 + (lo - 0.5) * 0.25 + (fine - 0.5) * 0.18 + g * 0.04;
      return [168 * shade, 128 * shade, 90 * shade, h];
    },
    2.2,
    (H, rgba, n) => {
      // toynak izleri: ~12 cm hilal çukurlar (karo kenarında sarar)
      const r = mulberry32(91);
      const rad = Math.max(2, Math.round(n / 64 * 1.2));
      for (let k = 0; k < 260; k++) {
        const cx = r() * n, cy = r() * n, a = r() * Math.PI * 2;
        for (let dy = -rad; dy <= rad; dy++)
          for (let dx = -rad; dx <= rad; dx++) {
            const d = Math.hypot(dx, dy) / rad;
            if (d >= 1) continue;
            const crescent = Math.cos(Math.atan2(dy, dx) - a) > -0.4 ? 1 : 0.3;
            const w = (1 - d) * crescent;
            const x = (Math.floor(cx + dx) + n) % n, y = (Math.floor(cy + dy) + n) % n;
            const i = y * n + x;
            H[i] = H[i]! - w * 0.5;
            const f = 1 - w * 0.22;
            rgba[i * 4] = rgba[i * 4]! * f;
            rgba[i * 4 + 1] = rgba[i * 4 + 1]! * f;
            rgba[i * 4 + 2] = rgba[i * 4 + 2]! * f;
          }
      }
    },
  );
}

/** Çim: ince yaprak gürültüsü + iki biçme şeridi (v boyunca, pistin şeritleriyle aynı yön). */
function turfMaps(size: number, stripes = true): SurfaceMaps {
  return bake(
    size,
    (u, v) => {
      const blade = fbm(u * 128, v * 48, 128, 2, 21);
      const clump = fbm(u * 8, v * 8, 8, 3, 23);
      const stripe = stripes ? (v < 0.5 ? 1.07 : 0.93) : 1;
      const shade = (0.78 + blade * 0.32 + (clump - 0.5) * 0.25) * stripe;
      const dry = Math.max(0, clump - 0.62) * 1.6;
      return [(66 + dry * 40) * shade, (118 - dry * 10) * shade, (46 + dry * 8) * shade, blade * 0.6 + clump * 0.4];
    },
    1.4,
  );
}

let surfaceCache: { dirt: SurfaceMaps; turf: SurfaceMaps; grass: SurfaceMaps } | null = null;

/**
 * GLB'deki pist ve çim malzemelerine ayrıntılı dokuları uygular (bir kez; önbellekteki mekân her yarışta yeniden kullanılır).
 * size: 1024 (yüksek kalite) veya 512.
 */
export function enhanceVenueSurfaces(materials: Map<string, THREE.MeshStandardMaterial>, size = 1024) {
  if (!surfaceCache) surfaceCache = { dirt: dirtMaps(size), turf: turfMaps(size), grass: turfMaps(size / 2, false) };
  const set = (name: string, m: SurfaceMaps, ns: number, rough: number) => {
    const mat = materials.get(name);
    if (!mat || mat.userData.enhanced) return;
    mat.userData.enhanced = true;
    mat.map = m.map;
    mat.normalMap = m.normal;
    mat.normalScale.set(ns, ns);
    mat.color.set(0xffffff);
    mat.roughness = rough;
    mat.needsUpdate = true;
  };
  set('track_dirt', surfaceCache.dirt, 0.9, 0.96);
  set('track_turf', surfaceCache.turf, 0.6, 0.92);
  set('ground_grass', surfaceCache.grass, 0.5, 0.95);
}

// ---------------------------------------------------------------- Gökyüzü

/** Bulutlu gökyüzü panoraması (eşdikdörtgen). Gece: yıldızlar. */
export function cloudSky(night: boolean, w = 768, h = 384): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  const top = night ? [6, 11, 26] : [76, 136, 205];
  const hor = night ? [38, 54, 88] : [196, 223, 243];
  const r = mulberry32(5);
  const stars = new Set<number>();
  if (night) for (let k = 0; k < 900; k++) stars.add(Math.floor(r() * w) + Math.floor(r() * h * 0.45) * w);
  for (let y = 0; y < h; y++) {
    const el = (0.5 - y / h) * Math.PI; // +π/2 tepe, 0 ufuk
    const t = Math.max(0, Math.min(1, el / (Math.PI / 2)));
    const k = Math.pow(1 - t, 2.2);
    for (let x = 0; x < w; x++) {
      let cr = top[0]! + (hor[0]! - top[0]!) * k, cg = top[1]! + (hor[1]! - top[1]!) * k, cb = top[2]! + (hor[2]! - top[2]!) * k;
      if (el > 0) {
        // bulutlar: ufka doğru basık
        const sx = x / w, sy = el / (Math.PI / 2);
        const n = fbm(sx * 12, sy * 5 + sx * 0.5, 12, 5, 41);
        const cov = night ? 0.62 : 0.5;
        let cl = Math.max(0, (n - cov) / (1 - cov));
        cl = Math.min(1, cl * 2.2) * Math.min(1, sy * 6);
        const lit = night ? [70, 80, 105] : [255, 255, 255];
        const shadow = night ? [40, 46, 64] : [205, 214, 226];
        const sh = fbm(sx * 12 + 0.02, sy * 5 + 0.03, 12, 3, 41) > n ? 0 : 1;
        const cc = sh ? lit : shadow;
        cr += (cc[0]! - cr) * cl * 0.9;
        cg += (cc[1]! - cg) * cl * 0.9;
        cb += (cc[2]! - cb) * cl * 0.9;
      }
      const i = (y * w + x) * 4;
      if (stars.has(y * w + x)) cr = cg = cb = 230;
      img.data[i] = cr;
      img.data[i + 1] = cg;
      img.data[i + 2] = cb;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}
