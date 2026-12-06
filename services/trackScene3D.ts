import * as THREE from 'three';
import {
  getFinishZ,
  getTrackFrame,
  TRACK_FINISH_S,
  TRACK_TOTAL_MESH_LEN,
} from './racePhysics';

export type LightingPreset = 'day' | 'sunset' | 'night';

export interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

export interface TrackProgramMeta {
  distanceMeters?: number;
  raceNumber?: number;
  raceTime?: string;
  windKmh?: number;
  surfaceLabel?: string;
}

export interface HippodromeSceneRefs {
  group: THREE.Group;
  gateDoors: THREE.Group[];
  flagCloths: THREE.Mesh[];
  windStrength: number;
  spectatorMesh: THREE.InstancedMesh;
  spectatorBaseMatrices: THREE.Matrix4[];
  spectatorCount: number;
  dustMesh: THREE.InstancedMesh;
  dustPool: DustParticle[];
  floodlightBulbs: THREE.MeshStandardMaterial;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  nightSpots: THREE.PointLight[];
  skyUniforms: {
    uHorizon: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uZenith: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunGlow: { value: number };
  };
  trackUniforms: {
    uTime: { value: number };
    uWetness: { value: number };
    uSurfaceKind: { value: number };
  };
  disposables: Array<{ dispose: () => void }>;
}

function createTrackTextures(
  surface: string,
  anisotropy: number
): { colorMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const sUpper = surface.toUpperCase();
  const isTurf = sUpper.includes('ÇİM') || sUpper.includes('CIM');
  const isSynth = sUpper.includes('SENTETİK') || sUpper.includes('SENTETIK') || sUpper.includes('POLY');

  if (isTurf) {
    for (let y = 0; y < size; y += 128) {
      const even = (y / 128) % 2 === 0;
      ctx.fillStyle = even ? '#2c6d31' : '#357b39';
      ctx.fillRect(0, y, size, 128);
      rCtx.fillStyle = even ? '#c8c8c8' : '#dcdcdc';
      rCtx.fillRect(0, y, size, 128);
    }
    const wear = ctx.createLinearGradient(0, 0, 400, 0);
    wear.addColorStop(0, 'rgba(90, 72, 34, 0.18)');
    wear.addColorStop(1, 'rgba(90, 72, 34, 0)');
    ctx.fillStyle = wear;
    ctx.fillRect(0, 0, 400, size);

    for (let i = 0; i < 22000; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const w = 1 + rand() * 1.4;
      const h = 3 + rand() * 5;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.04)' : 'rgba(8,28,10,0.06)';
      ctx.fillRect(gx, gy, w, h);
      bCtx.fillStyle = bright ? 'rgba(215,215,215,0.16)' : 'rgba(55,55,55,0.16)';
      bCtx.fillRect(gx, gy, w, h);
    }
  } else if (isSynth) {
    ctx.fillStyle = '#47423e';
    ctx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#b8b8b8';
    rCtx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 26) {
      ctx.fillStyle = `rgba(24,20,18,${0.03 + rand() * 0.04})`;
      ctx.fillRect(x, 0, 2, size);
    }
    for (let i = 0; i < 24000; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(gx, gy, 2, 1.5);
      bCtx.fillStyle = bright ? 'rgba(205,205,205,0.18)' : 'rgba(55,55,55,0.18)';
      bCtx.fillRect(gx, gy, 2, 1.5);
    }
  } else {
    // Kum / Fiber Sand track with organic PRNG grains & harrow grooves
    ctx.fillStyle = '#c5a270';
    ctx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#e0e0e0';
    rCtx.fillRect(0, 0, size, size);
    const wear = ctx.createLinearGradient(0, 0, 440, 0);
    wear.addColorStop(0, 'rgba(95, 62, 28, 0.14)');
    wear.addColorStop(1, 'rgba(95, 62, 28, 0)');
    ctx.fillStyle = wear;
    ctx.fillRect(0, 0, 440, size);

    for (let x = 0; x < size; x += 22) {
      const alpha = 0.04 + rand() * 0.04;
      ctx.fillStyle = `rgba(110, 72, 34, ${alpha.toFixed(3)})`;
      ctx.fillRect(x, 0, 2, size);
      bCtx.fillStyle = 'rgba(70, 70, 70, 0.14)';
      bCtx.fillRect(x, 0, 2, size);
      rCtx.fillStyle = 'rgba(245, 245, 245, 0.25)';
      rCtx.fillRect(x, 0, 2, size);
    }
    for (let i = 0; i < 26000; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const w = 1 + rand() * 1.8;
      const h = 1 + rand() * 1.8;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(248, 228, 190, 0.09)' : 'rgba(88, 58, 26, 0.08)';
      ctx.fillRect(gx, gy, w, h);
      bCtx.fillStyle = bright ? 'rgba(215,215,215,0.16)' : 'rgba(55,55,55,0.16)';
      bCtx.fillRect(gx, gy, w, h);
    }
  }

  const colorMap = new THREE.CanvasTexture(canvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(1, 32);
  colorMap.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 32);
  bumpMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1, 32);
  roughnessMap.anisotropy = anisotropy;

  return { colorMap, bumpMap, roughnessMap };
}

function createSignTexture(text: string, bgHex: string, fgHex: string, borderHex?: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);

  if (borderHex) {
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 150);
  }

  let fontSize = 70;
  while (fontSize > 26) {
    ctx.font = `bold ${fontSize}px Outfit, sans-serif`;
    if (ctx.measureText(text).width <= 466) break;
    fontSize -= 4;
  }

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 84, 468);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckeredFinishTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#ffffff' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

/**
 * Build a seamless curved BufferGeometry ribbon along the track centerline.
 */
function buildTrackRibbonGeometry(
  sStart: number,
  sEnd: number,
  latStart: number,
  latEnd: number,
  yHeight: number,
  segments = 180
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const s = sStart + (sEnd - sStart) * t;
    const fInner = getTrackFrame(s, latStart);
    const fOuter = getTrackFrame(s, latEnd);

    positions.push(fInner.x, yHeight, fInner.z);
    positions.push(fOuter.x, yHeight, fOuter.z);

    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, t);
    uvs.push(1, t);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export function buildHippodromeScene(
  scene: THREE.Scene,
  trackWidth: number,
  numHorses: number,
  surface: string,
  anisotropy: number,
  isSoftwareGl: boolean,
  hippodromeName = 'TJK HİPODROM ARENA',
  trackCondition = 'Normal',
  programMeta?: TrackProgramMeta
): HippodromeSceneRefs {
  const disposables: Array<{ dispose: () => void }> = [];
  const group = new THREE.Group();
  scene.add(group);
  const raceDistMeters = Math.max(800, programMeta?.distanceMeters || 1400);
  const raceNum = programMeta?.raceNumber || 1;
  const raceTimeLabel = programMeta?.raceTime || '';
  const surfTitle = (programMeta?.surfaceLabel || surface || 'Kum').toLocaleUpperCase('tr-TR');
  const windStrength = Math.max(0.25, Math.min(2.4, (programMeta?.windKmh ?? 12) / 14));

  // --- 0. PROCEDURAL ATMOSPHERIC GRADIENT SKYDOME ---
  const skyUniforms = {
    uHorizon: { value: new THREE.Color(0xdbeafe) },
    uMid: { value: new THREE.Color(0x60a5fa) },
    uZenith: { value: new THREE.Color(0x1d4ed8) },
    uSunDir: { value: new THREE.Vector3(0.55, 0.55, 0.45).normalize() },
    uSunGlow: { value: 0.45 },
  };
  const skyGeo = new THREE.SphereGeometry(650, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uHorizon;
      uniform vec3 uMid;
      uniform vec3 uZenith;
      uniform vec3 uSunDir;
      uniform float uSunGlow;
      varying vec3 vWorldDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenith, smoothstep(0.20, 0.78, h));
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.85, 0.6) * pow(sunAmt, 14.0) * uSunGlow;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.996, 0.9995, sunAmt) * (uSunGlow * 1.4);
        if (dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.14) * 1.35 + vec2(0.4, -0.2);
          float cl = fbm(cloudUv);
          float cloudMask = smoothstep(0.52, 0.78, cl) * smoothstep(0.03, 0.22, h);
          vec3 cloudCol = mix(uHorizon * 1.08, vec3(1.0, 0.98, 0.94), clamp(uSunGlow * 1.5, 0.18, 0.95));
          col = mix(col, cloudCol, cloudMask * (0.28 + uSunGlow * 0.48));
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.position.set(-40, 0, 40);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  group.add(skyDome);
  disposables.push(skyGeo, skyMat);

  // --- 1. LIGHTING RIG (Warm/Cool 3-Point + Night Floodlight support) ---
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x3b4d2b, 0.75);
  group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
  sunLight.position.set(85, 110, 65);
  if (!isSoftwareGl) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 360;
    const d = 150;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
  }
  group.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.55);
  rimLight.position.set(-90, 45, -70);
  group.add(rimLight);

  // --- 2. SURROUNDING LANDSCAPE, HORIZON HILLS & INFIELD ---
  const lawnGeo = new THREE.PlaneGeometry(1400, 1400);
  const lawnMat = new THREE.MeshStandardMaterial({ color: 0x2d5e2e, roughness: 0.92 });
  const lawn = new THREE.Mesh(lawnGeo, lawnMat);
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.04;
  lawn.receiveShadow = true;
  group.add(lawn);
  disposables.push(lawnGeo, lawnMat);

  // Distant Rolling Horizon Hills Ring (prevents empty flat horizon)
  const hillGeo = new THREE.ConeGeometry(42, 26, 7);
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x274c2c, roughness: 0.96, flatShading: true });
  const hillCount = 38;
  const hillInst = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
  const hillDummy = new THREE.Object3D();
  const hillColor = new THREE.Color();
  for (let i = 0; i < hillCount; i++) {
    const a = (i / hillCount) * Math.PI * 2;
    const r = 365 + (i % 3) * 28;
    const hScale = 0.75 + ((i * 7) % 10) * 0.09;
    hillDummy.position.set(-46 + Math.cos(a) * r, 11 * hScale - 2, 40 + Math.sin(a) * r);
    hillDummy.rotation.set(0, a, 0);
    hillDummy.scale.set(1.8 + (i % 3) * 0.5, hScale, 1.4);
    hillDummy.updateMatrix();
    hillInst.setMatrixAt(i, hillDummy.matrix);
    hillColor.setHSL(0.32 + (i % 4) * 0.015, 0.34, 0.19 + (i % 3) * 0.03);
    hillInst.setColorAt(i, hillColor);
  }
  hillInst.instanceMatrix.needsUpdate = true;
  if (hillInst.instanceColor) hillInst.instanceColor.needsUpdate = true;
  hillInst.computeBoundingSphere();
  group.add(hillInst);
  disposables.push(hillGeo, hillMat);

  // Infield Pond, Floral Hedge Ring & Manicured TJK Infield Centerpiece
  const pondGeo = new THREE.CircleGeometry(23, 36);
  const pondMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e7490,
    roughness: 0.10,
    metalness: 0.12,
    clearcoat: 0.92,
  });
  const pond = new THREE.Mesh(pondGeo, pondMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(-46, 0.01, 45);
  group.add(pond);

  const floralRingGeo = new THREE.RingGeometry(23.4, 26.2, 40);
  const floralRingMat = new THREE.MeshStandardMaterial({ color: 0xbe123c, roughness: 0.85, side: THREE.DoubleSide });
  const floralRing = new THREE.Mesh(floralRingGeo, floralRingMat);
  floralRing.rotation.x = -Math.PI / 2;
  floralRing.position.set(-46, 0.025, 45);
  group.add(floralRing);

  const hedgeRingGeo = new THREE.TorusGeometry(26.6, 0.65, 8, 40);
  const hedgeRingMat = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.9 });
  const hedgeRing = new THREE.Mesh(hedgeRingGeo, hedgeRingMat);
  hedgeRing.rotation.x = Math.PI / 2;
  hedgeRing.position.set(-46, 0.35, 45);
  group.add(hedgeRing);
  disposables.push(pondGeo, pondMat, floralRingGeo, floralRingMat, hedgeRingGeo, hedgeRingMat);

  // Track Surface Ribbon with PBR Color + Bump + Roughness Textures + Dynamic Race-Condition Shader
  const { colorMap: trackColorTex, bumpMap: trackBumpTex, roughnessMap: trackRoughTex } = createTrackTextures(
    surface,
    anisotropy
  );
  const trackGeo = buildTrackRibbonGeometry(-18, TRACK_TOTAL_MESH_LEN, 0, trackWidth, 0.02, 220);
  const surfUpper = surface.toLocaleUpperCase('tr-TR');
  const isTurfTrack = surfUpper.includes('ÇİM') || surfUpper.includes('CIM');
  const isSynthTrack = surfUpper.includes('SENTETİK') || surfUpper.includes('SENTETIK') || surfUpper.includes('POLY');
  const condUpper = (trackCondition || '').toLocaleUpperCase('tr-TR');
  const trackWetness =
    condUpper.includes('AĞIR') || condUpper.includes('AGIR') || condUpper.includes('ISLAK') || condUpper.includes('ÇAMUR') || condUpper.includes('YAĞMUR')
      ? 0.82
      : condUpper.includes('YUMUŞAK') || condUpper.includes('YUMUSAK') || condUpper.includes('NEMLİ') || condUpper.includes('ÇOK')
        ? 0.48
        : 0.08;
  const trackUniforms = {
    uTime: { value: 0 },
    uWetness: { value: trackWetness },
    uSurfaceKind: { value: isTurfTrack ? 1.0 : isSynthTrack ? 2.0 : 0.0 },
  };
  const trackMat = new THREE.MeshPhysicalMaterial({
    map: trackColorTex,
    bumpMap: trackBumpTex,
    roughnessMap: trackRoughTex,
    bumpScale: isTurfTrack ? 0.09 : 0.16,
    roughness: isTurfTrack ? 0.86 : 0.94,
    metalness: 0.0,
    clearcoat: trackWetness > 0.35 ? 0.55 : 0.04,
    clearcoatRoughness: trackWetness > 0.35 ? 0.18 : 0.72,
  });
  trackMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = trackUniforms.uTime;
    shader.uniforms.uWetness = trackUniforms.uWetness;
    shader.uniforms.uSurfaceKind = trackUniforms.uSurfaceKind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vDynTrackUv;'
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvDynTrackUv = uv;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWetness;
        uniform float uSurfaceKind;
        varying vec2 vDynTrackUv;
        float trHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float trNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(trHash(i), trHash(i + vec2(1.0, 0.0)), u.x),
                     mix(trHash(i + vec2(0.0, 1.0)), trHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 trCoord = vec2(vDynTrackUv.x * 7.5, vDynTrackUv.y * 92.0);
        float trPatch = trNoise(trCoord);
        float railWear = smoothstep(0.32, 0.04, vDynTrackUv.x);
        if (uSurfaceKind > 0.5 && uSurfaceKind < 1.5) {
          // Turf grass wind shimmer + rail wear
          float windWave = sin(vDynTrackUv.y * 65.0 - uTime * 1.9 + vDynTrackUv.x * 4.5) * 0.045;
          diffuseColor.rgb *= (1.0 + windWave);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.78, 0.58), railWear * 0.22);
        } else {
          // Dirt / Synthetic inner-lane hoof compaction
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.84, railWear * 0.24);
        }
        // Wet / Heavy track darkening + rain puddle sheen
        float puddleMask = smoothstep(0.68 - uWetness * 0.34, 0.88 - uWetness * 0.24, trPatch) * uWetness;
        diffuseColor.rgb *= mix(1.0, 0.62, uWetness * 0.55 + puddleMask * 0.35);
        if (uWetness > 0.32) {
          float ripple = sin(length(fract(trCoord * 2.2) - 0.5) * 26.0 - uTime * 6.5) * 0.5 + 0.5;
          diffuseColor.rgb += vec3(0.06, 0.09, 0.11) * puddleMask * ripple * 0.6;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec2 rCoord = vec2(vDynTrackUv.x * 7.5, vDynTrackUv.y * 92.0);
        float rPuddle = smoothstep(0.68 - uWetness * 0.34, 0.88 - uWetness * 0.24, trNoise(rCoord)) * uWetness;
        roughnessFactor = mix(roughnessFactor, 0.11, rPuddle);`
      );
  };
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.receiveShadow = true;
  group.add(trackMesh);
  disposables.push(trackColorTex, trackBumpTex, trackRoughTex, trackGeo, trackMat);

  // Subtle manicured inner turf apron & outer track verge curbing
  const innerApronGeo = buildTrackRibbonGeometry(-18, TRACK_TOTAL_MESH_LEN, -2.6, 0, 0.014, 180);
  const outerApronGeo = buildTrackRibbonGeometry(-18, TRACK_TOTAL_MESH_LEN, trackWidth, trackWidth + 2.8, 0.014, 180);
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x245628, roughness: 0.92 });
  const innerApron = new THREE.Mesh(innerApronGeo, apronMat);
  const outerApron = new THREE.Mesh(outerApronGeo, apronMat);
  innerApron.receiveShadow = true;
  outerApron.receiveShadow = true;
  group.add(innerApron, outerApron);
  disposables.push(innerApronGeo, outerApronGeo, apronMat);

  // --- 3. INSTANCED RUNNING RAILS (Inner & Outer White PVC Barriers) ---
  const railSampleCount = 150;
  const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.15, 8);
  const railBarGeo = new THREE.BoxGeometry(0.07, 0.1, 3.6);
  const railMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.05 });
  disposables.push(postGeo, railBarGeo, railMat);

  const postInst = new THREE.InstancedMesh(postGeo, railMat, railSampleCount * 2);
  const barInst = new THREE.InstancedMesh(railBarGeo, railMat, railSampleCount * 2);
  postInst.castShadow = !isSoftwareGl;
  barInst.castShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  let postIdx = 0;
  let barIdx = 0;

  for (let i = 0; i < railSampleCount; i++) {
    const s = -10 + ((TRACK_TOTAL_MESH_LEN + 10) * i) / railSampleCount;
    const sNext = s + 3.4;

    [0, trackWidth].forEach((lat) => {
      const f = getTrackFrame(s, lat);
      const fn = getTrackFrame(sNext, lat);

      dummy.position.set(f.x, 0.58, f.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(postIdx++, dummy.matrix);

      const mx = (f.x + fn.x) * 0.5;
      const mz = (f.z + fn.z) * 0.5;
      const yaw = Math.atan2(fn.x - f.x, fn.z - f.z);
      dummy.position.set(mx, 1.04, mz);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      barInst.setMatrixAt(barIdx++, dummy.matrix);
    });
  }
  postInst.instanceMatrix.needsUpdate = true;
  barInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  barInst.computeBoundingSphere();
  group.add(postInst, barInst);

  // --- 4. STARTING GATE (START MAKİNESİ) CENTERED AT s = 0.55 SO STALLS ENCLOSE HORSES AT s = -0.45 ---
  const gateFrame = getTrackFrame(0.55, trackWidth * 0.5);
  const gateRoot = new THREE.Group();
  gateRoot.position.set(gateFrame.x, 0, gateFrame.z);
  gateRoot.rotation.y = Math.atan2(gateFrame.tx, gateFrame.tz);
  group.add(gateRoot);

  const gateMetalMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.65 });
  const gateWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4, metalness: 0.3 });
  const gateDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });
  disposables.push(gateMetalMat, gateWhiteMat, gateDarkMat);

  const beamGeo = new THREE.BoxGeometry(trackWidth + 1.4, 0.52, 1.5);
  const beam = new THREE.Mesh(beamGeo, gateMetalMat);
  beam.position.set(0, 4.25, 0);
  beam.castShadow = true;
  gateRoot.add(beam);
  const gateSignTex = createSignTexture(
    `${raceNum}. KOŞU · ${raceDistMeters}m ${surfTitle} · ${(trackCondition || 'NORMAL').toLocaleUpperCase('tr-TR')}`,
    '#0f172a',
    '#facc15',
    '#dc2626'
  );
  const gateSignGeo = new THREE.PlaneGeometry(Math.min(trackWidth, 12), 0.72);
  const gateSignMat = new THREE.MeshStandardMaterial({ map: gateSignTex, roughness: 0.35 });
  const gateSignMesh = new THREE.Mesh(gateSignGeo, gateSignMat);
  gateSignMesh.position.set(0, 4.86, 0.76);
  gateRoot.add(gateSignMesh);
  disposables.push(beamGeo, gateSignTex, gateSignGeo, gateSignMat);

  const sideGeo = new THREE.BoxGeometry(0.45, 4.4, 3.0);
  [-trackWidth / 2 - 0.3, trackWidth / 2 + 0.3].forEach((sx) => {
    const post = new THREE.Mesh(sideGeo, gateWhiteMat);
    post.position.set(sx, 2.2, 0);
    post.castShadow = true;
    gateRoot.add(post);
  });
  disposables.push(sideGeo);

  const stallCount = Math.max(1, numHorses);
  const usableW = Math.max(8, trackWidth - 2.4);
  const stallW = usableW / stallCount;
  const divGeo = new THREE.BoxGeometry(0.08, 2.25, 3.1);
  const doorGeo = new THREE.BoxGeometry(stallW * 0.44, 1.85, 0.08);
  disposables.push(divGeo, doorGeo);

  const gateDoors: THREE.Group[] = [];
  for (let i = 0; i <= stallCount; i++) {
    const lat = 1.4 + stallW * i;
    const localX = -(lat - trackWidth * 0.5);
    const divider = new THREE.Mesh(divGeo, gateDarkMat);
    divider.position.set(localX, 1.15, 0);
    gateRoot.add(divider);

    if (i < stallCount) {
      const stallCenterX = localX - stallW * 0.5;
      const leftHinge = new THREE.Group();
      leftHinge.position.set(stallCenterX + stallW * 0.46, 1.1, 1.55);
      const lDoor = new THREE.Mesh(doorGeo, gateWhiteMat);
      lDoor.position.set(-stallW * 0.22, 0, 0);
      leftHinge.add(lDoor);
      gateRoot.add(leftHinge);
      gateDoors.push(leftHinge);

      const rightHinge = new THREE.Group();
      rightHinge.position.set(stallCenterX - stallW * 0.46, 1.1, 1.55);
      const rDoor = new THREE.Mesh(doorGeo, gateWhiteMat);
      rDoor.position.set(stallW * 0.22, 0, 0);
      rightHinge.add(rDoor);
      gateRoot.add(rightHinge);
      gateDoors.push(rightHinge);
    }
  }

  // --- 5. FINISH LINE GANTRY, CHECKERED WIRE, TOTE LED BOARD & DISTANCE POLES ---
  const finishZ = getFinishZ();
  const finishCheckTex = createCheckeredFinishTexture();
  const finishStripGeo = new THREE.PlaneGeometry(trackWidth, 1.1);
  const finishStripMat = new THREE.MeshStandardMaterial({
    map: finishCheckTex,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const finishStrip = new THREE.Mesh(finishStripGeo, finishStripMat);
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.position.set(trackWidth * 0.5, 0.04, finishZ);
  group.add(finishStrip);
  disposables.push(finishCheckTex, finishStripGeo, finishStripMat);

  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.7 });
  const finishTowerGeo = new THREE.CylinderGeometry(0.22, 0.28, 7.5, 12);
  const finishPostL = new THREE.Mesh(finishTowerGeo, gantryMat);
  finishPostL.position.set(-0.6, 3.75, finishZ);
  finishPostL.castShadow = true;
  const finishPostR = new THREE.Mesh(finishTowerGeo, gantryMat);
  finishPostR.position.set(trackWidth + 0.6, 3.75, finishZ);
  finishPostR.castShadow = true;
  group.add(finishPostL, finishPostR);

  const finishTex = createSignTexture(`FİNİŞ · ${raceNum}. KOŞU · ${raceDistMeters}m`, '#dc2626', '#ffffff', '#facc15');
  const finishSignGeo = new THREE.BoxGeometry(trackWidth + 1.8, 1.6, 0.45);
  const finishSignMat = new THREE.MeshStandardMaterial({ map: finishTex, roughness: 0.3 });
  const finishSign = new THREE.Mesh(finishSignGeo, finishSignMat);
  finishSign.position.set(trackWidth * 0.5, 7.0, finishZ);
  finishSign.castShadow = true;
  group.add(finishSign);
  disposables.push(gantryMat, finishTowerGeo, finishTex, finishSignGeo, finishSignMat);

  // Infield LED Tote Scoreboard near Final 150m showing exact program race & condition
  const toteFrameGeo = new THREE.BoxGeometry(16, 6.4, 0.9);
  const totePostGeo = new THREE.CylinderGeometry(0.32, 0.4, 5.2, 8);
  const toteHeadline = `${raceNum}. KOŞU ${raceTimeLabel ? `· ${raceTimeLabel} ` : ''}· PİST: ${(trackCondition || 'Normal').toLocaleUpperCase('tr-TR')}`;
  const toteTex = createSignTexture(toteHeadline, '#020617', '#34d399', '#f59e0b');
  const toteFaceGeo = new THREE.PlaneGeometry(15.2, 5.6);
  const toteFaceMat = new THREE.MeshStandardMaterial({
    map: toteTex,
    emissive: 0x10b981,
    emissiveMap: toteTex,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });
  const toteRoot = new THREE.Group();
  toteRoot.position.set(-16, 0, finishZ - 42);
  toteRoot.rotation.y = Math.PI * 0.36;
  const toteFrame = new THREE.Mesh(toteFrameGeo, gantryMat);
  toteFrame.position.y = 7.4;
  const toteFace = new THREE.Mesh(toteFaceGeo, toteFaceMat);
  toteFace.position.set(0, 7.4, 0.48);
  [-5.5, 5.5].forEach((px) => {
    const tp = new THREE.Mesh(totePostGeo, gantryMat);
    tp.position.set(px, 2.6, 0);
    toteRoot.add(tp);
  });
  toteRoot.add(toteFrame, toteFace);
  group.add(toteRoot);
  disposables.push(toteFrameGeo, totePostGeo, toteTex, toteFaceGeo, toteFaceMat);

  // Authentic TJK Winning Post ("Finiş Aynası / Disk Direği") on inside rail
  const winPostPoleGeo = new THREE.CylinderGeometry(0.11, 0.13, 3.6, 10);
  const winPostRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.3 });
  const winDiscGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.12, 24);
  const winInnerDiscGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.14, 24);
  const winWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 });
  const winPost = new THREE.Mesh(winPostPoleGeo, winWhiteMat);
  winPost.position.set(-0.55, 1.8, finishZ);
  const winDiscOuter = new THREE.Mesh(winDiscGeo, winPostRedMat);
  winDiscOuter.rotation.x = Math.PI / 2;
  winDiscOuter.position.set(-0.55, 3.45, finishZ);
  const winDiscCenter = new THREE.Mesh(winInnerDiscGeo, winWhiteMat);
  winDiscCenter.rotation.x = Math.PI / 2;
  winDiscCenter.position.set(-0.55, 3.45, finishZ);
  group.add(winPost, winDiscOuter, winDiscCenter);
  disposables.push(winPostPoleGeo, winPostRedMat, winDiscGeo, winInnerDiscGeo, winWhiteMat);

  // Program-Proportional Distance Poles along curved track + Chalk Finish Stretch Lines
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.11, 3.2, 8);
  const boardGeo = new THREE.BoxGeometry(2.0, 0.95, 0.14);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
  const chalkLineGeo = new THREE.PlaneGeometry(trackWidth, 0.26);
  const chalkLineMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.9,
    transparent: true,
    opacity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  disposables.push(poleGeo, boardGeo, poleMat, chalkLineGeo, chalkLineMat);

  const candidatePoles = [1600, 1200, 800, 600, 400, 300, 200, 100].filter(
    (m) => m < raceDistMeters - 80
  );
  candidatePoles.forEach((poleMeters) => {
    const sPos = TRACK_FINISH_S * (1 - poleMeters / raceDistMeters);
    if (sPos <= 16 || sPos >= TRACK_FINISH_S - 6) return;
    const fOuter = getTrackFrame(sPos, trackWidth + 0.95);
    const fCenter = getTrackFrame(sPos, trackWidth * 0.5);
    const yaw = Math.atan2(fCenter.tx, fCenter.tz);

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(fOuter.x, 1.6, fOuter.z);
    group.add(pole);

    if (poleMeters <= 400) {
      const chalk = new THREE.Mesh(chalkLineGeo, chalkLineMat);
      chalk.rotation.order = 'YXZ';
      chalk.rotation.y = yaw;
      chalk.rotation.x = -Math.PI / 2;
      chalk.position.set(fCenter.x, 0.032, fCenter.z);
      group.add(chalk);
    }

    const tex = createSignTexture(`${poleMeters}m`, '#ffffff', '#dc2626', '#dc2626');
    const bMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
    const board = new THREE.Mesh(boardGeo, bMat);
    board.position.set(fOuter.x, 3.05, fOuter.z);
    board.rotation.y = yaw - Math.PI / 2;
    group.add(board);
    disposables.push(tex, bMat);
  });

  // --- 6. GRANDSTAND (ANA TRİBÜN) & ANIMATED SPECTATORS ---
  const standX = trackWidth + 13;
  const standZCenter = finishZ - 58;
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.25 });
  const steelColumnMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.75 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.85,
  });
  disposables.push(concreteMat, roofMat, steelColumnMat, glassMat);

  for (let t = 0; t < 5; t++) {
    const tierGeo = new THREE.BoxGeometry(3.2, 1.4, 118);
    const tier = new THREE.Mesh(tierGeo, concreteMat);
    tier.position.set(standX - 5 + t * 2.6, 0.7 + t * 1.35, standZCenter);
    tier.receiveShadow = true;
    tier.castShadow = !isSoftwareGl;
    group.add(tier);
    disposables.push(tierGeo);
  }

  // Structural Steel Support Columns & Roof Trusses
  const colGeo = new THREE.CylinderGeometry(0.28, 0.32, 13.8, 8);
  const trussGeo = new THREE.BoxGeometry(19.5, 0.42, 0.55);
  for (let z = -52; z <= 52; z += 17.3) {
    const col = new THREE.Mesh(colGeo, steelColumnMat);
    col.position.set(standX + 9.2, 6.9, standZCenter + z);
    group.add(col);

    const truss = new THREE.Mesh(trussGeo, steelColumnMat);
    truss.position.set(standX + 1.5, 13.0, standZCenter + z);
    truss.rotation.z = 0.09;
    group.add(truss);
  }
  disposables.push(colGeo, trussGeo);

  const vipGeo = new THREE.BoxGeometry(5.5, 4.2, 114);
  const vip = new THREE.Mesh(vipGeo, glassMat);
  vip.position.set(standX + 7.5, 9.2, standZCenter);
  group.add(vip);

  const roofGeo = new THREE.BoxGeometry(20, 0.65, 124);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(standX + 1.5, 13.4, standZCenter);
  roof.rotation.z = 0.09;
  roof.castShadow = !isSoftwareGl;
  group.add(roof);
  disposables.push(vipGeo, roofGeo);

  const bannerText = `${hippodromeName.toLocaleUpperCase('tr-TR')} · ${raceNum}. KOŞU (${raceDistMeters}m ${surfTitle})`;
  const bannerTex = createSignTexture(bannerText, '#0f172a', '#f8fafc', '#dc2626');
  const bannerGeo = new THREE.PlaneGeometry(54, 3.2);
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.4 });
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  bannerMesh.rotation.y = -Math.PI / 2;
  bannerMesh.position.set(standX - 8.5, 13.3, standZCenter);
  group.add(bannerMesh);
  disposables.push(bannerTex, bannerGeo, bannerMat);

  // Decorative Roof Parapet Flags along Grandstand (animated by program weather wind)
  const flagMastGeo = new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6);
  const flagClothGeo = new THREE.BoxGeometry(0.05, 0.9, 1.6);
  flagClothGeo.translate(0, 0, 0.78);
  const flagPalette = [0xdc2626, 0xf8fafc, 0xf59e0b, 0x2563eb];
  const flagMats = flagPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 }));
  disposables.push(flagMastGeo, flagClothGeo, ...flagMats);
  const flagCloths: THREE.Mesh[] = [];
  for (let f = -4; f <= 4; f++) {
    const fz = standZCenter + f * 13;
    const mast = new THREE.Mesh(flagMastGeo, steelColumnMat);
    mast.position.set(standX - 7.8, 15.6, fz);
    group.add(mast);
    const cloth = new THREE.Mesh(flagClothGeo, flagMats[(f + 4) % flagMats.length]);
    cloth.position.set(standX - 7.8, 16.6, fz);
    group.add(cloth);
    flagCloths.push(cloth);
  }

  // 450 Instanced Spectators on the tiers
  const spectatorCount = 450;
  const specGeo = new THREE.CapsuleGeometry(0.24, 0.55, 4, 6);
  const specMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const spectatorMesh = new THREE.InstancedMesh(specGeo, specMat, spectatorCount);
  const spectatorBaseMatrices: THREE.Matrix4[] = [];
  const specColors = [0xef4444, 0x3b82f6, 0xf59e0b, 0x10b981, 0xf8fafc, 0xec4899, 0x6366f1];
  const colorObj = new THREE.Color();

  for (let i = 0; i < spectatorCount; i++) {
    const tierIdx = i % 5;
    const zOffset = ((i / spectatorCount) - 0.5) * 110 + (Math.random() - 0.5) * 1.4;
    const xPos = standX - 5 + tierIdx * 2.6 + (Math.random() - 0.5) * 0.5;
    const yPos = 1.85 + tierIdx * 1.35;
    dummy.position.set(xPos, yPos, standZCenter + zOffset);
    dummy.rotation.set(0, -Math.PI / 2, 0);
    dummy.scale.setScalar(0.88 + Math.random() * 0.24);
    dummy.updateMatrix();
    const matCopy = dummy.matrix.clone();
    spectatorBaseMatrices.push(matCopy);
    spectatorMesh.setMatrixAt(i, matCopy);
    colorObj.setHex(specColors[i % specColors.length]);
    spectatorMesh.setColorAt(i, colorObj);
  }
  spectatorMesh.instanceMatrix.needsUpdate = true;
  if (spectatorMesh.instanceColor) spectatorMesh.instanceColor.needsUpdate = true;
  spectatorMesh.computeBoundingSphere();
  group.add(spectatorMesh);
  disposables.push(specGeo, specMat);

  // --- 7. FLOODLIGHT TOWERS (STADIUM LIGHTING) ---
  const floodPoleGeo = new THREE.CylinderGeometry(0.35, 0.55, 24, 8);
  const floodHeadGeo = new THREE.BoxGeometry(5.5, 2.6, 0.8);
  const floodTowerMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35 });
  const floodlightBulbs = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff7ed,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  disposables.push(floodPoleGeo, floodHeadGeo, floodTowerMat, floodlightBulbs);

  const nightSpots: THREE.PointLight[] = [];
  const towerPositions: Array<[number, number, number]> = [
    [trackWidth + 32, finishZ - 110, -Math.PI / 2],
    [trackWidth + 32, finishZ - 15, -Math.PI / 2],
    [-136, -20, Math.PI / 2],
    [-46, -144, 0],
  ];
  towerPositions.forEach(([tx, tz, rotY]) => {
    const pole = new THREE.Mesh(floodPoleGeo, floodTowerMat);
    pole.position.set(tx, 12, tz);
    group.add(pole);

    const head = new THREE.Mesh(floodHeadGeo, floodlightBulbs);
    head.position.set(tx, 23.5, tz);
    head.rotation.y = rotY;
    head.rotation.x = 0.35;
    group.add(head);

    const spot = new THREE.PointLight(0xfff4d4, 0, 195, 1.2);
    spot.position.set(tx, 22, tz);
    group.add(spot);
    nightSpots.push(spot);
  });

  // --- 8. INSTANCED MIXED PERIMETER TREES (CYPRESS + BROADLEAF) ---
  const cypressCount = 80;
  const broadleafCount = 70;
  const totalTrees = cypressCount + broadleafCount;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.35, 3.2, 6);
  const cypressGeo = new THREE.ConeGeometry(1.75, 9.5, 7);
  const broadleafGeo = new THREE.DodecahedronGeometry(3.1, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x225430, roughness: 0.85 });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, totalTrees);
  const cypressInst = new THREE.InstancedMesh(cypressGeo, crownMat, cypressCount);
  const broadleafInst = new THREE.InstancedMesh(broadleafGeo, crownMat, broadleafCount);

  let cIdx = 0;
  let bIdx = 0;
  for (let i = 0; i < totalTrees; i++) {
    const angle = (i / totalTrees) * Math.PI * 2;
    const radius = 152 + (i % 6) * 20 + ((i * 13) % 14);
    const tx = -46 + Math.cos(angle) * radius;
    const tz = 40 + Math.sin(angle) * radius * 1.15;
    const scale = 0.88 + ((i * 17) % 10) * 0.06;

    dummy.position.set(tx, 1.6 * scale, tz);
    dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    colorObj.setHSL(0.33 + ((i % 5) - 2) * 0.018, 0.44, 0.18 + (i % 4) * 0.025);
    if (i % 2 === 0 && cIdx < cypressCount) {
      dummy.position.set(tx, 6.5 * scale, tz);
      dummy.updateMatrix();
      cypressInst.setMatrixAt(cIdx, dummy.matrix);
      cypressInst.setColorAt(cIdx, colorObj);
      cIdx++;
    } else if (bIdx < broadleafCount) {
      dummy.position.set(tx, 5.2 * scale, tz);
      dummy.scale.set(scale * 1.15, scale * 0.9, scale * 1.15);
      dummy.updateMatrix();
      broadleafInst.setMatrixAt(bIdx, dummy.matrix);
      broadleafInst.setColorAt(bIdx, colorObj);
      bIdx++;
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  cypressInst.instanceMatrix.needsUpdate = true;
  broadleafInst.instanceMatrix.needsUpdate = true;
  if (cypressInst.instanceColor) cypressInst.instanceColor.needsUpdate = true;
  if (broadleafInst.instanceColor) broadleafInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  cypressInst.computeBoundingSphere();
  broadleafInst.computeBoundingSphere();
  group.add(trunkInst, cypressInst, broadleafInst);
  disposables.push(trunkGeo, cypressGeo, broadleafGeo, trunkMat, crownMat);

  // --- 9. HOOF DUST / TURF / MUD CLOD PARTICLE SYSTEM ---
  const dustCount = 260;
  const isTurf = surface.toUpperCase().includes('ÇİM') || surface.toUpperCase().includes('CIM');
  const dustGeo = new THREE.DodecahedronGeometry(0.15, 0);
  const dustMat = new THREE.MeshStandardMaterial({
    color: isTurf ? (trackWetness > 0.35 ? 0x2f4b10 : 0x3f6212) : trackWetness > 0.35 ? 0x5c3d24 : 0xb89564,
    roughness: trackWetness > 0.35 ? 0.65 : 0.95,
    transparent: true,
    opacity: 0.82,
  });
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  dustMesh.frustumCulled = false;
  const dustPool: DustParticle[] = Array.from({ length: dustCount }, () => ({
    active: false,
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.6,
    scale: 1,
  }));
  group.add(dustMesh);
  disposables.push(dustGeo, dustMat);

  return {
    group,
    gateDoors,
    flagCloths,
    windStrength,
    spectatorMesh,
    spectatorBaseMatrices,
    spectatorCount,
    dustMesh,
    dustPool,
    floodlightBulbs,
    sunLight,
    hemiLight,
    rimLight,
    nightSpots,
    skyUniforms,
    trackUniforms,
    disposables,
  };
}

export function applyLightingPreset(
  scene: THREE.Scene,
  refs: HippodromeSceneRefs,
  preset: LightingPreset
) {
  if (preset === 'day') {
    refs.skyUniforms.uHorizon.value.setHex(0xe0f2fe);
    refs.skyUniforms.uMid.value.setHex(0x60a5fa);
    refs.skyUniforms.uZenith.value.setHex(0x1d4ed8);
    refs.skyUniforms.uSunDir.value.set(0.55, 0.65, 0.45).normalize();
    refs.skyUniforms.uSunGlow.value = 0.42;

    scene.background = new THREE.Color(0xe0f2fe);
    scene.fog = new THREE.FogExp2(0xdbeafe, 0.0017);
    refs.sunLight.color.setHex(0xfff5dc);
    refs.sunLight.intensity = 2.15;
    refs.sunLight.position.set(85, 115, 65);
    refs.hemiLight.color.setHex(0x93c5fd);
    refs.hemiLight.groundColor.setHex(0x3b4d2b);
    refs.hemiLight.intensity = 0.88;
    refs.rimLight.intensity = 0.55;
    refs.floodlightBulbs.emissiveIntensity = 0.2;
    refs.nightSpots.forEach((p) => (p.intensity = 0));
  } else if (preset === 'sunset') {
    refs.skyUniforms.uHorizon.value.setHex(0xfb923c);
    refs.skyUniforms.uMid.value.setHex(0x64748b);
    refs.skyUniforms.uZenith.value.setHex(0x1e293b);
    refs.skyUniforms.uSunDir.value.set(-0.75, 0.20, 0.55).normalize();
    refs.skyUniforms.uSunGlow.value = 0.85;

    scene.background = new THREE.Color(0xfb923c).lerp(new THREE.Color(0x475569), 0.35);
    scene.fog = new THREE.FogExp2(0xd97706, 0.0018);
    refs.sunLight.color.setHex(0xfdba74);
    refs.sunLight.intensity = 2.15;
    refs.sunLight.position.set(-110, 32, 85);
    refs.hemiLight.color.setHex(0xfdba74);
    refs.hemiLight.groundColor.setHex(0x1e293b);
    refs.hemiLight.intensity = 0.72;
    refs.rimLight.intensity = 0.85;
    refs.floodlightBulbs.emissiveIntensity = 1.4;
    refs.nightSpots.forEach((p) => (p.intensity = 2.6));
  } else {
    // Night Floodlit Race (TJK Gece Yarışı)
    refs.skyUniforms.uHorizon.value.setHex(0x273549);
    refs.skyUniforms.uMid.value.setHex(0x111c33);
    refs.skyUniforms.uZenith.value.setHex(0x060c1a);
    refs.skyUniforms.uSunDir.value.set(0.3, 0.7, 0.4).normalize();
    refs.skyUniforms.uSunGlow.value = 0.14;

    const nightSky = new THREE.Color(0x0e172c);
    scene.background = nightSky;
    scene.fog = new THREE.FogExp2(0x0e172c, 0.0017);
    refs.sunLight.color.setHex(0xdbeafe);
    refs.sunLight.intensity = 1.72;
    refs.sunLight.position.set(50, 95, 45);
    refs.hemiLight.color.setHex(0x64748b);
    refs.hemiLight.groundColor.setHex(0x1e293b);
    refs.hemiLight.intensity = 0.88;
    refs.rimLight.intensity = 1.15;
    refs.floodlightBulbs.emissiveIntensity = 4.2;
    refs.nightSpots.forEach((p) => (p.intensity = 22.0));
  }
}

const _dummyDust = new THREE.Object3D();
export function updateParticlesAndCrowd(
  refs: HippodromeSceneRefs,
  dt: number,
  elapsed: number,
  leaderProgress: number,
  activeHorses: Array<{ x: number; z: number; tx: number; tz: number; speed: number }>
) {
  refs.trackUniforms.uTime.value = elapsed;
  // 1. Spawn hoof dust/turf clods behind galloping horses
  for (let i = 0; i < activeHorses.length; i++) {
    const h = activeHorses[i];
    if (h.speed > 4 && Math.random() < 0.52) {
      const slot = refs.dustPool.find((p) => !p.active);
      if (slot) {
        slot.active = true;
        slot.x = h.x - h.tx * 0.95 + (Math.random() - 0.5) * 0.52;
        slot.y = 0.14;
        slot.z = h.z - h.tz * 0.95 + (Math.random() - 0.5) * 0.52;
        slot.vx = -h.tx * 2.4 + (Math.random() - 0.5) * 1.5;
        slot.vy = 1.2 + Math.random() * 1.55;
        slot.vz = -h.tz * 2.4 + (Math.random() - 0.5) * 1.5;
        slot.life = 0;
        slot.maxLife = 0.45 + Math.random() * 0.35;
        slot.scale = 0.65 + Math.random() * 0.95;
      }
    }
  }

  for (let i = 0; i < refs.dustPool.length; i++) {
    const p = refs.dustPool[i];
    if (!p.active) {
      _dummyDust.position.set(0, -20, 0);
      _dummyDust.scale.setScalar(0.001);
      _dummyDust.updateMatrix();
      refs.dustMesh.setMatrixAt(i, _dummyDust.matrix);
      continue;
    }
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      continue;
    }
    p.vy -= 5.2 * dt;
    p.x += p.vx * dt;
    p.y = Math.max(0.04, p.y + p.vy * dt);
    p.z += p.vz * dt;
    const fade = 1 - p.life / p.maxLife;
    _dummyDust.position.set(p.x, p.y, p.z);
    _dummyDust.rotation.set(p.life * 4, p.life * 3, 0);
    _dummyDust.scale.setScalar(p.scale * fade);
    _dummyDust.updateMatrix();
    refs.dustMesh.setMatrixAt(i, _dummyDust.matrix);
  }
  refs.dustMesh.instanceMatrix.needsUpdate = true;

  // 2. Animate Grandstand Spectators cheering & weather-driven parapet flags
  const excitement = leaderProgress > 0.55 ? THREE.MathUtils.smoothstep(leaderProgress, 0.55, 0.85) : 0.12;
  for (let i = 0; i < refs.spectatorCount; i += 2) {
    _dummyDust.matrix.copy(refs.spectatorBaseMatrices[i]);
    _dummyDust.matrix.decompose(_dummyDust.position, _dummyDust.quaternion, _dummyDust.scale);
    _dummyDust.position.y += Math.abs(Math.sin(elapsed * (4 + excitement * 6) + i)) * 0.32 * excitement;
    _dummyDust.updateMatrix();
    refs.spectatorMesh.setMatrixAt(i, _dummyDust.matrix);
  }
  refs.spectatorMesh.instanceMatrix.needsUpdate = true;

  for (let f = 0; f < refs.flagCloths.length; f++) {
    refs.flagCloths[f].rotation.y = Math.sin(elapsed * (2.6 + refs.windStrength * 2.4) + f * 0.8) * 0.28 * refs.windStrength;
  }
}
