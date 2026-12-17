import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  DynamicWeatherState,
  GraphicsQuality,
  HippodromeConfig,
  HorseSimState,
  SurfaceType,
  WeatherType,
} from '../types/game';
import { loadDerbiVenueTemplate } from './DerbiAssetLoader';
import {
  cloudSky,
  createCrowd,
  CrowdHandle,
  enhanceVenueSurfaces,
  HoofDust,
} from './DerbiVenueDetail';
import {
  createAdBoardTexture,
  createDistanceMarkerTexture,
  createFieldGroundTexture,
  createFinishBannerTexture,
  createFinishLineMatTexture,
  createSurfaceBumpTexture,
  createSurfaceTexture,
  createToteBoardTexture,
} from './ProceduralTextures';
import { TrackGeometryEngine } from './TrackGeometryEngine';

export interface HippodromeSceneBundle {
  scene: THREE.Scene;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  finishLinePos: THREE.Vector3;
  finishLineHeading: number;
  gateDoors: THREE.Group[];
  emitHoofDust: (
    x: number,
    z: number,
    heading: number,
    v: number,
    surface: string,
    wet: boolean,
    n?: number
  ) => void;
  updateWeatherAndEffects: (
    dt: number,
    horses: HorseSimState[],
    focusPos: THREE.Vector3,
    gateOpened: boolean,
    dynamicWeather?: DynamicWeatherState,
    isReplay?: boolean,
    viewportHeightPx?: number
  ) => void;
  setQuality: (q: GraphicsQuality) => void;
  resetGate: () => void;
  applyWeatherPreset: (weather: WeatherType) => void;
  dispose: () => void;
}

interface WeatherPalette {
  skyColor: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  exposure: number;
  isWet: boolean;
  rainCount: number;
  isNight: boolean;
}

export function getWeatherPalette(weather: WeatherType, hippo: HippodromeConfig): WeatherPalette {
  switch (weather) {
    case 'night':
      return {
        skyColor: '#0b1220',
        fogColor: '#0f192b',
        fogDensity: 0.0022,
        sunColor: '#e0ecff',
        sunIntensity: 1.55,
        sunPos: [40, 85, 65],
        hemiSky: '#3b5b8c',
        hemiGround: '#1a222d',
        hemiIntensity: 0.72,
        exposure: 1.15,
        isWet: false,
        rainCount: 0,
        isNight: true,
      };
    case 'sunset':
      return {
        skyColor: '#e88b5a',
        fogColor: '#d98862',
        fogDensity: 0.0018,
        sunColor: '#ffb36b',
        sunIntensity: 2.35,
        sunPos: [-120, 32, -80],
        hemiSky: '#f5a97f',
        hemiGround: '#3d2c20',
        hemiIntensity: 0.75,
        exposure: 1.12,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
    case 'heavy_rain':
      return {
        skyColor: '#4c5b6b',
        fogColor: '#556575',
        fogDensity: 0.0036,
        sunColor: '#c7d6e6',
        sunIntensity: 1.2,
        sunPos: [40, 90, 40],
        hemiSky: '#7d8fa1',
        hemiGround: '#252d24',
        hemiIntensity: 0.78,
        exposure: 0.98,
        isWet: true,
        rainCount: 1600,
        isNight: false,
      };
    case 'light_rain':
      return {
        skyColor: '#697b8c',
        fogColor: '#728496',
        fogDensity: 0.0024,
        sunColor: '#dde8f2',
        sunIntensity: 1.45,
        sunPos: [50, 95, 50],
        hemiSky: '#98aab8',
        hemiGround: '#2e382b',
        hemiIntensity: 0.78,
        exposure: 1.04,
        isWet: true,
        rainCount: 650,
        isNight: false,
      };
    case 'foggy':
      return {
        skyColor: '#b5c2cc',
        fogColor: '#b9c6cf',
        fogDensity: 0.0052,
        sunColor: '#f3f4f6',
        sunIntensity: 1.35,
        sunPos: [30, 80, 50],
        hemiSky: '#cbd5e1',
        hemiGround: '#3d4537',
        hemiIntensity: 0.85,
        exposure: 1.05,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
    case 'overcast':
      return {
        skyColor: '#8d9dad',
        fogColor: '#96a6b5',
        fogDensity: 0.0019,
        sunColor: '#f1f5f9',
        sunIntensity: 1.65,
        sunPos: [45, 95, 45],
        hemiSky: '#b0becb',
        hemiGround: '#38452e',
        hemiIntensity: 0.82,
        exposure: 1.06,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
    case 'partly_cloudy':
      return {
        skyColor: hippo.horizonColor,
        fogColor: hippo.horizonColor,
        fogDensity: 0.0013,
        sunColor: '#fff5e0',
        sunIntensity: 2.15,
        sunPos: [75, 110, 55],
        hemiSky: '#93c5fd',
        hemiGround: '#3b4f2b',
        hemiIntensity: 0.72,
        exposure: 1.04,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
    case 'windy':
      return {
        skyColor: '#7eb2d6',
        fogColor: '#95bed9',
        fogDensity: 0.0015,
        sunColor: '#fff7e6',
        sunIntensity: 2.25,
        sunPos: [85, 105, 65],
        hemiSky: '#bae6fd',
        hemiGround: '#435230',
        hemiIntensity: 0.72,
        exposure: 1.04,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
    case 'sunny':
    default:
      return {
        skyColor: hippo.horizonColor,
        fogColor: hippo.horizonColor,
        fogDensity: 0.0011,
        sunColor: '#fff4dc',
        sunIntensity: 2.42,
        sunPos: [85, 115, 65],
        hemiSky: '#a8d8ff',
        hemiGround: '#44582f',
        hemiIntensity: 0.70,
        exposure: 1.05,
        isWet: false,
        rainCount: 0,
        isNight: false,
      };
  }
}

export function buildHippodromeScene(params: {
  renderer: THREE.WebGLRenderer;
  track: TrackGeometryEngine;
  surface: SurfaceType;
  weather: WeatherType;
  isSoftwareGl: boolean;
  quality: GraphicsQuality;
}): HippodromeSceneBundle {
  const { renderer, track, surface, weather, isSoftwareGl } = params;
  const hippo = track.config;
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const scene = new THREE.Scene();
  const proceduralStaticGroup = new THREE.Group();
  scene.add(proceduralStaticGroup);
  let disposedScene = false;
  let glbRoot: THREE.Group | null = null;
  const glbFloodLampMats: THREE.MeshStandardMaterial[] = [];

  // Mandatory studio reflection environment via RoomEnvironment
  if (!renderer.getContext().isContextLost()) {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    scene.environment = envTex;
    disposables.push(envTex);
    pmremGenerator.dispose();
  }

  let palette = getWeatherPalette(weather, hippo);
  let activeWeather = weather;
  const skyCache = new Map<string, THREE.CanvasTexture>();
  const useCloudPanorama = (w: WeatherType) =>
    w === 'sunny' || w === 'partly_cloudy' || w === 'windy' || w === 'night';
  const getCloudPanoramaTex = (isNight: boolean): THREE.CanvasTexture => {
    const key = isNight ? 'night' : 'day';
    let t = skyCache.get(key);
    if (!t) {
      t = cloudSky(isNight);
      skyCache.set(key, t);
      disposables.push(t);
    }
    return t;
  };
  scene.background = useCloudPanorama(weather)
    ? getCloudPanoramaTex(palette.isNight)
    : new THREE.Color(palette.skyColor);
  scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);
  renderer.toneMappingExposure = palette.exposure;

  const getSkyZenithHex = (w: WeatherType): string => {
    switch (w) {
      case 'night':
        return '#040812';
      case 'sunset':
        return '#362d59';
      case 'heavy_rain':
        return '#2c3947';
      case 'light_rain':
        return '#415263';
      case 'foggy':
        return '#94a3b8';
      case 'overcast':
        return '#64748b';
      case 'partly_cloudy':
        return '#3b82c4';
      case 'windy':
        return '#2e6da4';
      case 'sunny':
      default:
        return '#2563a8';
    }
  };

  const skyUniforms = {
    uTopColor: { value: new THREE.Color(getSkyZenithHex(weather)) },
    uHorizonColor: { value: new THREE.Color(palette.skyColor) },
    uSunColor: { value: new THREE.Color(palette.sunColor) },
    uSunDir: { value: new THREE.Vector3(...palette.sunPos).normalize() },
    uSunGlow: { value: weather === 'sunset' ? 0.55 : weather === 'sunny' ? 0.25 : 0.06 },
  };
  const skyDomeGeo = trackGeo(new THREE.SphereGeometry(950, 28, 16));
  const skyDomeMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uSunGlow;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          float blend = pow(h, 0.52);
          vec3 sky = mix(uHorizonColor, uTopColor, blend);
          float sunDot = max(0.0, dot(normalize(vWorldDir), normalize(uSunDir)));
          sky += uSunColor * pow(sunDot, 10.0) * uSunGlow;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    })
  );
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyDome.frustumCulled = false;
  skyDome.visible = !useCloudPanorama(weather);
  scene.add(skyDome);

  // Lighting Rig (Key + Hemisphere + subtle Rim)
  const keyLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity);
  keyLight.position.set(...palette.sunPos);
  keyLight.castShadow = !isSoftwareGl && params.quality !== 'low';
  keyLight.shadow.mapSize.width = params.quality === 'ultra' ? 2048 : 1024;
  keyLight.shadow.mapSize.height = params.quality === 'ultra' ? 2048 : 1024;
  const d = 42;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 260;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.025;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const hemiLight = new THREE.HemisphereLight(
    palette.hemiSky,
    palette.hemiGround,
    palette.hemiIntensity
  );
  scene.add(hemiLight);

  const fillLight = new THREE.DirectionalLight(
    palette.isNight ? '#60a5fa' : '#cbdcf7',
    palette.isNight ? 0.42 : 0.54
  );
  fillLight.position.set(-palette.sunPos[0] * 0.85, 48, -palette.sunPos[2] * 0.85);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(palette.isNight ? '#93c5fd' : '#fff4e0', 0.72);
  rimLight.position.set(-70, 55, -80);
  scene.add(rimLight);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Extended Textured Ground Plane (2400m diameter outdoor terrain, never flat blank plane)
  const fieldTex = createFieldGroundTexture(hippo.groundTint, palette.isWet, maxAniso);
  const outerGroundGeo = trackGeo(new THREE.CircleGeometry(1200, 64));
  outerGroundGeo.rotateX(-Math.PI / 2);
  const outerGroundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: fieldTex,
      roughness: palette.isWet ? 0.62 : 0.96,
      metalness: 0.0,
      envMapIntensity: palette.isWet ? 0.75 : 0.16,
    })
  );
  const outerGround = new THREE.Mesh(outerGroundGeo, outerGroundMat);
  outerGround.position.y = -0.06;
  outerGround.receiveShadow = true;
  proceduralStaticGroup.add(outerGround);

  // ---------------- DYNAMIC GROUND WEAR & DEEPENING TRACK SHADER ----------------
  // Wear texture dimensions: W=192 across track width (0=inside rail, 1=outside rail),
  // H=1536 along track lap arc (0..1 wraps cleanly).
  const WEAR_W = 192;
  const WEAR_H = 1536;
  const wearData = new Uint8Array(WEAR_W * WEAR_H * 4);
  const wearTex = new THREE.DataTexture(wearData, WEAR_W, WEAR_H, THREE.RGBAFormat);
  wearTex.wrapS = THREE.ClampToEdgeWrapping;
  wearTex.wrapT = THREE.RepeatWrapping;
  wearTex.minFilter = THREE.LinearFilter;
  wearTex.magFilter = THREE.LinearFilter;
  wearTex.needsUpdate = true;
  disposables.push(wearTex);

  const surfaceIndex = surface === 'turf' ? 0 : surface === 'dirt' ? 1 : 2;
  const trackTex = createSurfaceTexture(surface, palette.isWet, maxAniso);
  const trackBumpTex = createSurfaceBumpTexture(surface, maxAniso);
  const trackMatPbr = trackMat(
    new THREE.MeshStandardMaterial({
      map: trackTex,
      bumpMap: trackBumpTex,
      bumpScale: surface === 'dirt' ? 0.052 : surface === 'turf' ? 0.032 : 0.024,
      roughness: palette.isWet ? (surface === 'synthetic' ? 0.24 : 0.34) : surface === 'dirt' ? 0.88 : 0.82,
      metalness: palette.isWet ? 0.08 : 0.0,
      envMapIntensity: palette.isWet ? 1.15 : 0.24,
    })
  );

  trackMatPbr.customProgramCacheKey = () => 'hippo_track_wear_v1';
  trackMatPbr.onBeforeCompile = (shader) => {
    shader.uniforms.uWearMap = { value: wearTex };
    shader.uniforms.uSurfaceType = { value: surfaceIndex };
    shader.uniforms.uIsWet = { value: palette.isWet ? 1.0 : 0.0 };
    shader.uniforms.uSunGlare = { value: 0.0 };
    shader.uniforms.uMist = { value: 0.0 };
    trackMatPbr.userData.shader = shader;

    shader.vertexShader =
      `
      attribute vec2 aWearUv;
      uniform sampler2D uWearMap;
      uniform int uSurfaceType;
      uniform float uIsWet;
      varying vec2 vWearUv;
      varying float vRutDepth;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vWearUv = aWearUv;
      vec4 wSample = texture2D(uWearMap, aWearUv);
      float wDepth = wSample.r;
      float wChurn = wSample.g;
      // Physical rut deepening: Dirt trenches deepest (-0.102m), wet turf next (-0.072m), synthetic subtle (-0.022m)
      float depthScale = uSurfaceType == 1 ? 0.102 : (uSurfaceType == 0 ? (0.044 + uIsWet * 0.028) : 0.022);
      float displacedBerm = max(0.0, wChurn - wDepth * 0.62) * 0.028;
      float microRidge = sin(aWearUv.x * 220.0) * 0.012 * wChurn;
      transformed.y -= wDepth * depthScale;
      transformed.y += displacedBerm + microRidge * depthScale * 18.0;
      vRutDepth = wDepth;
      `
    );

    shader.fragmentShader =
      `
      uniform sampler2D uWearMap;
      uniform int uSurfaceType;
      uniform float uIsWet;
      uniform float uSunGlare;
      uniform float uMist;
      varying vec2 vWearUv;
      varying float vRutDepth;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Procedural horseshoe-arc tread micro-detail inside worn hoof lanes
      float hoofPrintPattern(vec2 uv) {
        vec2 grid = vec2(uv.x * 84.0, uv.y * 920.0);
        vec2 id = floor(grid);
        vec2 gv = fract(grid) - 0.5;
        float h = hash21(id);
        gv.x += (h - 0.5) * 0.25;
        gv.y += (fract(h * 17.3) - 0.5) * 0.25;
        float d = length(gv);
        float horseshoe = smoothstep(0.36, 0.24, abs(d - 0.24)) * step(-0.18, gv.y);
        return horseshoe * smoothstep(0.25, 0.85, h);
      }
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec4 wearTexVal = texture2D(uWearMap, vWearUv);
      float wear = clamp(wearTexVal.r * 1.15, 0.0, 1.0);
      float churn = clamp(wearTexVal.g, 0.0, 1.0);
      float hoofPrint = hoofPrintPattern(vWearUv);
      float combinedWear = clamp(wear * (0.55 + 0.75 * hoofPrint) + churn * 0.35, 0.0, 1.0);

      // Dynamic dampness darkens track albedo smoothly during light drizzle
      diffuseColor.rgb *= mix(1.0, 0.78, clamp(uIsWet, 0.0, 1.0));

      if (uSurfaceType == 0) {
        // TURF: Wears down from lush green to scuffed turf and ripped dark earth divots
        vec3 tornEarth = mix(vec3(0.21, 0.14, 0.08), vec3(0.11, 0.07, 0.04), clamp(uIsWet, 0.0, 1.0));
        vec3 scuffedTurf = vec3(0.18, 0.25, 0.10);
        float grassRipNoise = hash21(floor(vec2(vWearUv.x * 140.0, vWearUv.y * 1200.0)));
        float rippedDivot = smoothstep(0.28, 0.78, combinedWear * (0.75 + 0.55 * grassRipNoise));
        diffuseColor.rgb = mix(diffuseColor.rgb, scuffedTurf, clamp(wear * 0.78, 0.0, 0.78));
        diffuseColor.rgb = mix(diffuseColor.rgb, tornEarth, rippedDivot * (0.68 + uIsWet * 0.22));
      } else if (uSurfaceType == 1) {
        // DIRT: Smooth raked sand deepens into dark compacted hoof trenches with kicked-up loose sand berms
        vec3 deepTrench = mix(vec3(0.24, 0.15, 0.08), vec3(0.12, 0.08, 0.04), clamp(uIsWet, 0.0, 1.0));
        vec3 looseRim = mix(vec3(0.60, 0.46, 0.30), vec3(0.29, 0.21, 0.13), clamp(uIsWet, 0.0, 1.0));
        float rimMask = clamp(churn - wear * 0.62, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, looseRim, rimMask * 0.66);
        diffuseColor.rgb = mix(diffuseColor.rgb, deepTrench, clamp(combinedWear * 0.88, 0.0, 0.90));
      } else {
        // SYNTHETIC: Darkened compressed wax-fiber ribbons & kicked rubber crumbs
        vec3 compressed = vec3(0.10, 0.12, 0.16);
        diffuseColor.rgb = mix(diffuseColor.rgb, compressed, combinedWear * 0.74);
      }

      // Golden sun glare warm surface bloom across damp/smooth track lanes
      diffuseColor.rgb += vec3(0.14, 0.10, 0.04) * uSunGlare * (0.35 + 0.65 * (1.0 - combinedWear));
      // Subtle misty ground haze wash
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.80, 0.84), uMist * 0.14);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      float wRough = texture2D(uWearMap, vWearUv).r;
      // Continuous dynamic wetness sheen + glossy puddle reflections inside depressed hoof ruts
      float dynamicRough = mix(roughnessFactor, uSurfaceType == 2 ? 0.22 : 0.34, clamp(uIsWet, 0.0, 1.0));
      roughnessFactor = mix(dynamicRough, 0.12, clamp(wRough * uIsWet * 0.92, 0.0, 0.88));
      if (uIsWet < 0.2 && uSurfaceType == 1) {
        roughnessFactor = clamp(roughnessFactor + wRough * 0.12, 0.15, 0.98);
      }
      if (uSunGlare > 0.05) {
        roughnessFactor = clamp(roughnessFactor - uSunGlare * 0.12, 0.10, 0.98);
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `
      #include <normal_fragment_maps>
      float hCenter = texture2D(uWearMap, vWearUv).r + hoofPrintPattern(vWearUv) * 0.35 * texture2D(uWearMap, vWearUv).r;
      vec3 dPosX = dFdx(vViewPosition);
      vec3 dPosY = dFdy(vViewPosition);
      float dhx = dFdx(hCenter);
      float dhy = dFdy(hCenter);
      float bumpStrength = uSurfaceType == 1 ? 0.65 : (uSurfaceType == 0 ? 0.44 : 0.30);
      normal = normalize(normal - (dhx * cross(normal, dPosY) + dhy * cross(dPosX, normal)) * bumpStrength);
      `
    );
  };

  // Higher-tessellation track ribbon (560 rings x 14 lateral segments across lanes) so vertex displacement is crisp
  const segments = 560;
  const acrossSegs = 14;
  const halfW = (track.effectiveTrackWidth ?? hippo.trackWidth) * 0.5;
  const ribbonPositions: number[] = [];
  const ribbonUvs: number[] = [];
  const ribbonWearUvs: number[] = [];
  const ribbonIndices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    const s = frac * track.lapLength;
    const c = track.sampleSurfaceCenterline(s);
    const bankOuter = track.getTurnBankFactor(s) * 0.28;

    for (let j = 0; j <= acrossSegs; j++) {
      const aFrac = j / acrossSegs; // 0 = inside rail, 1 = outside rail
      const latOffset = -halfW + aFrac * (halfW * 2);
      const px = c.x + c.normalX * latOffset;
      const pz = c.z + c.normalZ * latOffset;
      const py = aFrac * bankOuter;

      ribbonPositions.push(px, py, pz);
      ribbonUvs.push(aFrac, frac * 14);
      ribbonWearUvs.push(aFrac, frac);
    }
  }

  const stride = acrossSegs + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < acrossSegs; j++) {
      const a = i * stride + j;
      const b = i * stride + j + 1;
      const c = (i + 1) * stride + j;
      const dIdx = (i + 1) * stride + j + 1;
      ribbonIndices.push(a, c, b);
      ribbonIndices.push(b, c, dIdx);
    }
  }

  const trackRibbonGeo = trackGeo(new THREE.BufferGeometry());
  trackRibbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPositions, 3));
  trackRibbonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ribbonUvs, 2));
  trackRibbonGeo.setAttribute('aWearUv', new THREE.Float32BufferAttribute(ribbonWearUvs, 2));
  trackRibbonGeo.setIndex(ribbonIndices);
  trackRibbonGeo.computeVertexNormals();
  const trackMesh = new THREE.Mesh(trackRibbonGeo, trackMatPbr);
  trackMesh.receiveShadow = true;
  proceduralStaticGroup.add(trackMesh);

  // Groomed Outer & Inner Maintenance Verge Strips so the racing corridor separates sharply
  const buildVergeStrip = (latStart: number, latEnd: number, mat: THREE.Material) => {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const s = (i / segments) * track.lapLength;
      const c = track.sampleSurfaceCenterline(s);
      const bankY = latStart > 0 ? track.getTurnBankFactor(s) * 0.28 : 0;
      pos.push(c.x + c.normalX * latStart, bankY - 0.015, c.z + c.normalZ * latStart);
      pos.push(c.x + c.normalX * latEnd, bankY - 0.015, c.z + c.normalZ * latEnd);
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const dIdx = a + 3;
      idx.push(a, c, b, b, c, dIdx);
    }
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    proceduralStaticGroup.add(m);
  };

  const vergeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: surface === 'dirt' ? '#574a38' : '#1b361f',
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.15,
    })
  );
  buildVergeStrip(-halfW - 2.6, -halfW, vergeMat);
  buildVergeStrip(halfW, halfW + 2.6, vergeMat);

  // Stamp a hoof imprint into the dynamic track wear DataTexture
  const stampHoofWear = (distanceMeters: number, lane: number, isSprinting: boolean, isCorner: boolean) => {
    const arcS = track.raceDistanceToArcS(distanceMeters);
    const lapFrac = ((arcS / track.lapLength) % 1 + 1) % 1;
    const lateral = track.laneToLocalLateralOffset(lane);
    const acrossFrac = Math.max(0.02, Math.min(0.98, (lateral + halfW) / (halfW * 2)));

    const cx = Math.floor(acrossFrac * (WEAR_W - 1));
    const cy = Math.floor(lapFrac * (WEAR_H - 1));
    const intensity = (isSprinting ? 26 : 16) + (isCorner ? 8 : 0);

    for (let dy = -1; dy <= 1; dy++) {
      const py = (cy + dy + WEAR_H) % WEAR_H;
      for (let dx = -1; dx <= 1; dx++) {
        const px = Math.max(0, Math.min(WEAR_W - 1, cx + dx));
        const idx = (py * WEAR_W + px) * 4;
        const falloff = dx === 0 && dy === 0 ? 1.0 : dx === 0 || dy === 0 ? 0.55 : 0.25;
        wearData[idx] = Math.min(255, wearData[idx] + Math.round(intensity * falloff));
        wearData[idx + 1] = Math.min(
          255,
          wearData[idx + 1] + Math.round((isSprinting ? 32 : 18) * falloff)
        );
        wearData[idx + 2] = Math.min(255, wearData[idx + 2] + Math.round(14 * falloff));
        wearData[idx + 3] = 255;
      }
    }
  };

  // Inner & Outer Dual-Rail White Running Rails (Instanced posts + top & lower rails)
  const railPostCount = 160;
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.06, 1.18, 6));
  postGeo.translate(0, 0.59, 0);
  const railBarGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.08, track.lapLength / railPostCount + 0.35));
  const lowerBarGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.05, track.lapLength / railPostCount + 0.35));
  const whiteRailMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.36, metalness: 0.08, envMapIntensity: 0.5 })
  );

  const buildRailRing = (radialOffset: number, yBase = 0) => {
    const posts = new THREE.InstancedMesh(postGeo, whiteRailMat, railPostCount);
    const topBars = new THREE.InstancedMesh(railBarGeo, whiteRailMat, railPostCount);
    const lowBars = new THREE.InstancedMesh(lowerBarGeo, whiteRailMat, railPostCount);
    posts.castShadow = true;
    const dummy = new THREE.Object3D();

    for (let i = 0; i < railPostCount; i++) {
      const s = (i / railPostCount) * track.lapLength;
      const c = track.sampleSurfaceCenterline(s);
      const bankY = yBase > 0 ? track.getTurnBankFactor(s) * yBase : 0;
      const px = c.x + c.normalX * radialOffset;
      const pz = c.z + c.normalZ * radialOffset;

      dummy.position.set(px, bankY, pz);
      dummy.rotation.set(0, -c.headingRad + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, bankY + 1.10, pz);
      dummy.updateMatrix();
      topBars.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, bankY + 0.56, pz);
      dummy.updateMatrix();
      lowBars.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    topBars.instanceMatrix.needsUpdate = true;
    lowBars.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    topBars.computeBoundingSphere();
    lowBars.computeBoundingSphere();
    proceduralStaticGroup.add(posts, topBars, lowBars);
  };

  buildRailRing(-halfW - 0.45, 0);
  buildRailRing(halfW + 0.45, 0.28);

  // Trackside Ad Boards along home straight & turns
  const adLabels = ['HİPODROM LEGENDS', hippo.name.toUpperCase(), 'ŞAMPİYONLUK KUPASI', 'SAFKAN TÜRKİYE'];
  const adBoardGeo = trackGeo(new THREE.BoxGeometry(8.5, 1.25, 0.25));
  for (let i = 0; i < 16; i++) {
    const s = (i / 16) * track.lapLength;
    const c = track.sampleCenterline(s);
    const tex = createAdBoardTexture(
      adLabels[i % adLabels.length],
      hippo.adBoardColors[0],
      hippo.adBoardColors[1]
    );
    const mat = trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
    const board = new THREE.Mesh(adBoardGeo, mat);
    const distOut = hippo.trackWidth * 0.5 + 2.3;
    board.position.set(c.x + c.normalX * distOut, 0.65, c.z + c.normalZ * distOut);
    board.rotation.y = -c.headingRad;
    board.castShadow = true;
    proceduralStaticGroup.add(board);
  }

  // Distance Furlong Markers (800m, 600m, 400m, 300m, 200m, 100m before finish) on BOTH track sides
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.1, 3.0, 8));
  poleGeo.translate(0, 1.5, 0);
  const signGeo = trackGeo(new THREE.BoxGeometry(0.16, 1.5, 1.65));

  for (const distMark of [800, 600, 400, 300, 200, 100]) {
    if (distMark >= track.raceDistance) continue;
    const sMark = track.raceDistanceToArcS(track.raceDistance - distMark);
    const c = track.sampleSurfaceCenterline(sMark);
    const accent =
      distMark === 100
        ? '#ef4444'
        : distMark === 200
          ? '#f97316'
          : distMark <= 400
            ? '#f59e0b'
            : '#38bdf8';
    const signTex = createDistanceMarkerTexture(`${distMark}m`, accent);
    const signMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: '#ffffff',
        emissiveMap: signTex,
        emissiveIntensity: palette.isNight ? 0.48 : 0.16,
        roughness: 0.32,
      })
    );

    const bankY = track.getTurnBankFactor(sMark) * 0.28;
    const placements: { sideSign: number; yBase: number }[] = [
      { sideSign: -1, yBase: 0 },
      { sideSign: 1, yBase: bankY },
    ];
    for (const pl of placements) {
      const radial = pl.sideSign * (halfW + 1.15);
      const pole = new THREE.Mesh(poleGeo, whiteRailMat);
      pole.position.set(c.x + c.normalX * radial, pl.yBase, c.z + c.normalZ * radial);
      proceduralStaticGroup.add(pole);

      const signBoard = new THREE.Mesh(signGeo, signMat);
      signBoard.position.set(pole.position.x, pl.yBase + 2.95, pole.position.z);
      signBoard.rotation.y = -c.headingRad;
      signBoard.castShadow = true;
      proceduralStaticGroup.add(signBoard);
    }
  }

  // Infield Live Tote Telemetry Board facing Home Straight
  const toteSample = track.sampleCenterline(track.straightLength * 0.45);
  const toteGroup = new THREE.Group();
  toteGroup.position.set(
    toteSample.x - toteSample.normalX * (hippo.trackWidth * 0.5 + 14),
    0,
    toteSample.z - toteSample.normalZ * (hippo.trackWidth * 0.5 + 14)
  );
  toteGroup.rotation.y = -toteSample.headingRad;
  const toteLegGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 3.2, 8));
  for (const lx of [-4.2, 4.2]) {
    const leg = new THREE.Mesh(toteLegGeo, whiteRailMat);
    leg.position.set(lx, 1.6, 0);
    toteGroup.add(leg);
  }
  const toteTex = createToteBoardTexture(hippo.name, hippo.adBoardColors[1]);
  const toteScreen = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(11.5, 5.4, 0.45)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: toteTex,
        emissive: '#ffffff',
        emissiveMap: toteTex,
        emissiveIntensity: palette.isNight ? 0.65 : 0.22,
        roughness: 0.3,
      })
    )
  );
  toteScreen.position.set(0, 5.2, 0);
  toteGroup.add(toteScreen);
  proceduralStaticGroup.add(toteGroup);

  // Iconic Finish Post, Overhead Finish Arch Banner & Photo Finish Mirror Tower at finishArcS
  const finishSample = track.sampleSurfaceCenterline(track.finishArcS);
  const finishLinePos = new THREE.Vector3(finishSample.x, 0, finishSample.z);

  const finishTowerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28, metalness: 0.22 })
  );
  const finishCrimsonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#dc2626',
      emissive: '#7f1d1d',
      emissiveIntensity: palette.isNight ? 0.55 : 0.18,
      roughness: 0.3,
    })
  );
  const finishGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.25, metalness: 0.78 })
  );
  const finishArch = new THREE.Group();
  finishArch.position.copy(finishLinePos);
  finishArch.rotation.y = -finishSample.headingRad;

  const innerPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.21, 0.25, 6.6, 12)), finishTowerMat);
  innerPost.position.set(0, 3.3, -halfW - 1.15);
  innerPost.castShadow = true;
  const innerCrimsonCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 1.35, 12)),
    finishCrimsonMat
  );
  innerCrimsonCollar.position.set(0, 2.2, -halfW - 1.15);

  const discGeo = trackGeo(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 20));
  discGeo.rotateZ(Math.PI / 2);
  const innerMirrorDisc = new THREE.Mesh(discGeo, finishCrimsonMat);
  innerMirrorDisc.position.set(0, 4.35, -halfW - 1.15);
  const innerMirrorCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.19, 18)).rotateZ(Math.PI / 2),
    finishTowerMat
  );
  innerMirrorCore.position.copy(innerMirrorDisc.position);

  const finishSphere = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.48, 14, 12)), finishGoldMat);
  finishSphere.position.set(0, 6.75, -halfW - 1.15);

  const outerPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.74, 7.1, 0.74)), finishTowerMat);
  outerPost.position.set(0, 3.55, halfW + 1.45);
  outerPost.castShadow = true;
  const outerCrimsonCollar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.78, 1.5, 0.78)),
    finishCrimsonMat
  );
  outerCrimsonCollar.position.set(0, 2.3, halfW + 1.45);
  const outerMirrorDisc = new THREE.Mesh(discGeo, finishCrimsonMat);
  outerMirrorDisc.position.set(0, 4.35, halfW + 1.45);
  const outerMirrorCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.19, 18)).rotateZ(Math.PI / 2),
    finishTowerMat
  );
  outerMirrorCore.position.copy(outerMirrorDisc.position);

  // Overhead Finish Arch Crossbeam & Banner (above track at y=5.7m)
  const bannerTex = createFinishBannerTexture(hippo.name, hippo.adBoardColors[1]);
  const finishBanner = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.48, 1.65, halfW * 2 + 2.6)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        emissive: '#ffffff',
        emissiveMap: bannerTex,
        emissiveIntensity: palette.isNight ? 0.62 : 0.22,
        roughness: 0.32,
      })
    )
  );
  finishBanner.position.set(0, 5.72, 0.15);
  finishBanner.castShadow = true;

  const finishMatTex = createFinishLineMatTexture(maxAniso);
  const lineStrip = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.45, halfW * 2 + 0.4)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: finishMatTex,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    )
  );
  lineStrip.rotation.x = -Math.PI / 2;
  lineStrip.position.y = 0.055;
  finishArch.add(
    innerPost,
    innerCrimsonCollar,
    innerMirrorDisc,
    innerMirrorCore,
    finishSphere,
    outerPost,
    outerCrimsonCollar,
    outerMirrorDisc,
    outerMirrorCore,
    finishBanner,
    lineStrip
  );
  proceduralStaticGroup.add(finishArch);

  // Starting Gate Stalls at startArcS (raceDistance = 0) centered on active Turf or Dirt track
  const startSample = track.sampleSurfaceCenterline(track.raceDistanceToArcS(0));
  const gateGroup = new THREE.Group();
  gateGroup.position.set(startSample.x, 0, startSample.z);
  gateGroup.rotation.y = -startSample.headingRad;

  const gateMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.35, metalness: 0.72 })
  );
  const gateAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: hippo.adBoardColors[1], roughness: 0.4 })
  );
  const gateRedTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.42, metalness: 0.15 })
  );

  const gateTopBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.46, 0.22, halfW * 2 + 2.4)),
    gateMetalMat
  );
  gateTopBeam.position.set(0, 4.28, 0);
  gateTopBeam.castShadow = true;
  gateGroup.add(gateTopBeam);

  // Overhead Crimson Canopy Fascia & Starter Beacon Stand
  const gateFascia = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.24, halfW * 2 + 2.5)),
    gateRedTrimMat
  );
  gateFascia.position.set(0.28, 4.30, 0);
  gateGroup.add(gateFascia);

  const beaconPole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.10, 4.9, 8)),
    gateMetalMat
  );
  beaconPole.position.set(0.2, 2.45, halfW + 1.65);
  const beaconLamp = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.22, 10, 8)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: palette.isNight ? 2.2 : 0.85,
        roughness: 0.25,
      })
    )
  );
  beaconLamp.position.set(0.2, 5.02, halfW + 1.65);
  gateGroup.add(beaconPole, beaconLamp);

  const gateDoors: THREE.Group[] = [];
  const stallDividerGeo = trackGeo(new THREE.BoxGeometry(3.4, 2.3, 0.08));
  const doorPanelGeo = trackGeo(new THREE.BoxGeometry(0.06, 1.85, track.laneWidth * 0.44));
  const stallNumGeo = trackGeo(new THREE.PlaneGeometry(0.56, 0.46));

  for (let l = 0; l <= hippo.laneCount; l++) {
    const lat = track.laneToLocalLateralOffset(l - 0.5);
    const divider = new THREE.Mesh(stallDividerGeo, gateMetalMat);
    divider.position.set(-0.6, 1.35, lat);
    divider.castShadow = true;
    gateGroup.add(divider);

    if (l < hippo.laneCount) {
      const centerLat = track.laneToLocalLateralOffset(l);

      // Overhead numbered gate plaque facing approaching camera (1..N)
      const numCanvas = document.createElement('canvas');
      numCanvas.width = 64;
      numCanvas.height = 64;
      const nCtx = numCanvas.getContext('2d');
      if (nCtx) {
        nCtx.fillStyle = '#0f172a';
        nCtx.fillRect(0, 0, 64, 64);
        nCtx.strokeStyle = hippo.adBoardColors[1];
        nCtx.lineWidth = 4;
        nCtx.strokeRect(2, 2, 60, 60);
        nCtx.fillStyle = '#f8fafc';
        nCtx.font = 'bold 38px sans-serif';
        nCtx.textAlign = 'center';
        nCtx.textBaseline = 'middle';
        nCtx.fillText(String(l + 1), 32, 34);
      }
      const numTex = new THREE.CanvasTexture(numCanvas);
      numTex.colorSpace = THREE.SRGBColorSpace;
      disposables.push(numTex);
      const numMat = trackMat(new THREE.MeshBasicMaterial({ map: numTex, side: THREE.DoubleSide }));
      const numPlate = new THREE.Mesh(stallNumGeo, numMat);
      numPlate.position.set(0.38, 4.26, centerLat);
      numPlate.rotation.y = Math.PI / 2;
      gateGroup.add(numPlate);

      for (const side of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(1.1, 1.2, centerLat + side * (track.laneWidth * 0.46));
        const panel = new THREE.Mesh(doorPanelGeo, gateAccentMat);
        panel.position.set(0, 0, -side * (track.laneWidth * 0.22));
        hinge.add(panel);
        gateGroup.add(hinge);
        gateDoors.push(hinge);
      }
    }
  }
  scene.add(gateGroup);

  // Ornamental Infield Lake, Stone Curbing & Landscaped Flower Gardens (inside oval center)
  const infieldHalfZ = Math.max(0, track.turnRadius - halfW - 10);
  if (infieldHalfZ >= 14) {
    const pondGroup = new THREE.Group();
    const pondR = Math.min(13.5, infieldHalfZ * 0.56);
    const pondScaleX = 1.95;

    // Mirror-calm ornamental water basin
    const waterGeo = trackGeo(new THREE.CircleGeometry(pondR, 40));
    waterGeo.rotateX(-Math.PI / 2);
    waterGeo.scale(pondScaleX, 1, 1);
    const waterMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: palette.isNight ? '#0a2536' : '#0f5268',
        roughness: 0.11,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        envMapIntensity: palette.isNight ? 0.8 : 1.35,
      })
    );
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = 0.04;
    pondGroup.add(waterMesh);

    // Dressed stone pond rim curbing
    const rimGeo = trackGeo(new THREE.TorusGeometry(pondR + 0.35, 0.42, 8, 44));
    rimGeo.rotateX(Math.PI / 2);
    rimGeo.scale(pondScaleX, 1, 1);
    const rimMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.82, metalness: 0.06 })
    );
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = 0.06;
    rimMesh.receiveShadow = true;
    pondGroup.add(rimMesh);

    // Central limestone fountain plinth + manicured garden hedge clusters flanking the pond
    const plinth = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.1, 1.5, 0.9, 12)),
      rimMat
    );
    plinth.position.y = 0.45;
    pondGroup.add(plinth);

    const hedgeGeo = trackGeo(new THREE.DodecahedronGeometry(1.2, 0));
    const hedgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1f5e2c', roughness: 0.88 })
    );
    const flowerGeo = trackGeo(new THREE.SphereGeometry(0.28, 6, 5));
    const flowerColors = ['#f43f5e', '#f59e0b', '#f8fafc', '#fb7185'];
    for (let f = 0; f < 10; f++) {
      const ang = (f / 10) * Math.PI * 2;
      const fx = Math.cos(ang) * (pondR * pondScaleX + 2.3);
      const fz = Math.sin(ang) * (pondR + 2.1);
      const hedge = new THREE.Mesh(hedgeGeo, hedgeMat);
      hedge.position.set(fx, 0.55, fz);
      hedge.scale.set(1.3, 0.65, 1.1);
      pondGroup.add(hedge);

      const bloomMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: flowerColors[f % flowerColors.length],
          roughness: 0.7,
        })
      );
      const bloom = new THREE.Mesh(flowerGeo, bloomMat);
      bloom.position.set(fx, 1.12, fz);
      pondGroup.add(bloom);
    }

    proceduralStaticGroup.add(pondGroup);
  }

  // Grandstand Architecture (unique per Hippodrome)
  const grandstandGroup = buildGrandstand(hippo, track, trackGeo, trackMat);
  proceduralStaticGroup.add(grandstandGroup);

  // Floodlight Towers
  const floodLampMat = buildFloodlightTowers(
    hippo,
    track,
    palette.isNight,
    proceduralStaticGroup,
    trackGeo,
    trackMat
  );

  // Instanced Crowd Spectators
  buildCrowdInstanced(hippo, track, proceduralStaticGroup, trackGeo, trackMat);

  // Surrounding Environment: Trees & Distant Horizon Hills/City
  buildEnvironmentProps(hippo, track, proceduralStaticGroup, trackGeo, trackMat);

  // Wind-animated Stadium Flags along Home Stretch & Inner Rail
  const flagUniforms = { uTime: { value: 0 }, uWind: { value: weather === 'windy' || weather === 'heavy_rain' ? 1.85 : 1.0 } };
  const flagPoleGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 5.2, 6));
  flagPoleGeo.translate(0, 2.6, 0);
  const flagPoleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.6, roughness: 0.3 }));
  const flagClothGeo = trackGeo(new THREE.PlaneGeometry(1.5, 0.72, 8, 2));
  flagClothGeo.translate(0.75, 4.7, 0);
  const flagClothMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.65,
      side: THREE.DoubleSide,
    })
  );
  flagClothMat.customProgramCacheKey = () => 'hippo_flag_wind_v1';
  flagClothMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = flagUniforms.uTime;
    shader.uniforms.uWind = flagUniforms.uWind;
    shader.vertexShader =
      `
      uniform float uTime;
      uniform float uWind;
      ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float waveMask = clamp(position.x / 1.5, 0.0, 1.0);
      float flutter = sin(position.x * 5.2 - uTime * (6.2 * uWind)) * 0.16 * waveMask * uWind;
      float droop = waveMask * 0.08 * sin(uTime * 2.4);
      transformed.z += flutter;
      transformed.y += droop;
      `
    );
  };

  const flagCount = 14;
  const flagPoles = new THREE.InstancedMesh(flagPoleGeo, flagPoleMat, flagCount);
  const flagCloths = new THREE.InstancedMesh(flagClothGeo, flagClothMat, flagCount);
  const flagDummy = new THREE.Object3D();
  const flagCol = new THREE.Color();
  for (let i = 0; i < flagCount; i++) {
    const s = (i / flagCount) * track.lapLength;
    const c = track.sampleCenterline(s);
    const lat = halfW + 2.8;
    flagDummy.position.set(c.x + c.normalX * lat, 0, c.z + c.normalZ * lat);
    flagDummy.rotation.set(0, -c.headingRad + 0.18, 0);
    flagDummy.scale.setScalar(1);
    flagDummy.updateMatrix();
    flagPoles.setMatrixAt(i, flagDummy.matrix);
    flagCloths.setMatrixAt(i, flagDummy.matrix);
    flagCol.set(i % 2 === 0 ? hippo.adBoardColors[1] : '#f59e0b');
    flagCloths.setColorAt(i, flagCol);
  }
  flagPoles.instanceMatrix.needsUpdate = true;
  flagCloths.instanceMatrix.needsUpdate = true;
  if (flagCloths.instanceColor) flagCloths.instanceColor.needsUpdate = true;
  flagPoles.computeBoundingSphere();
  flagCloths.computeBoundingSphere();
  proceduralStaticGroup.add(flagPoles, flagCloths);

  // Wind-swaying Turf Grass Tufts along infield & outer verge (InstancedMesh + GPU wind shader)
  if (params.quality !== 'low') {
    const bladeCount = isSoftwareGl ? 180 : 420;
    const bladeGeo = trackGeo(new THREE.ConeGeometry(0.11, 0.56, 3));
    bladeGeo.translate(0, 0.28, 0);
    const bladeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.isWet ? '#234a26' : '#326b32',
        roughness: 0.88,
        envMapIntensity: 0.15,
      })
    );
    bladeMat.customProgramCacheKey = () => 'hippo_grass_wind_v1';
    bladeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = flagUniforms.uTime;
      shader.uniforms.uWind = flagUniforms.uWind;
      shader.vertexShader =
        `
        uniform float uTime;
        uniform float uWind;
        ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float hMask = clamp(position.y / 0.56, 0.0, 1.0);
        vec4 instPos = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          instPos = instanceMatrix * instPos;
        #endif
        float gust = sin(uTime * 2.6 + instPos.x * 0.18 + instPos.z * 0.22) * 0.12 * hMask * uWind;
        transformed.x += gust;
        transformed.z += gust * 0.45;
        `
      );
    };
    const grassInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
    const gDummy = new THREE.Object3D();
    const gCol = new THREE.Color();
    for (let i = 0; i < bladeCount; i++) {
      const s = (i / bladeCount) * track.lapLength + (i % 3) * 1.4;
      const c = track.sampleSurfaceCenterline(s);
      const innerSide = i % 2 === 0 ? -1 : 1;
      const lat = innerSide * (halfW + 1.1 + ((i * 7) % 19) * 0.12);
      gDummy.position.set(c.x + c.normalX * lat, -0.02, c.z + c.normalZ * lat);
      gDummy.rotation.set(0, (i * 1.3) % (Math.PI * 2), 0);
      gDummy.scale.set(0.85 + (i % 4) * 0.18, 0.75 + (i % 5) * 0.16, 0.85 + (i % 3) * 0.15);
      gDummy.updateMatrix();
      grassInst.setMatrixAt(i, gDummy.matrix);
      gCol.setHSL(0.30 + (i % 5) * 0.012, 0.48, 0.30 + (i % 4) * 0.04);
      grassInst.setColorAt(i, gCol);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    proceduralStaticGroup.add(grassInst);
  }

  // Animated Grandstand Crowd + Physical Hoof Dust Particles (Derbi Arena v1.3)
  const targetCrowdCount = isSoftwareGl
    ? 360
    : params.quality === 'low'
      ? 600
      : params.quality === 'high'
        ? 1200
        : 1800;
  let crowdHandle: CrowdHandle | null = null;
  const hoofDust = new HoofDust(params.quality === 'low' ? 360 : 700);
  scene.add(hoofDust.points);

  // Load Derbi Arena derbi_hipodrom_mobil.glb stadium asynchronously and enhance surfaces
  if (track.useGlbStadium) {
    loadDerbiVenueTemplate()
      .then((template) => {
        if (disposedScene) return;
        enhanceVenueSurfaces(template.materials, params.quality === 'low' ? 256 : 512);
        const clone = template.scene.clone(true);
        const hideStaticCrowd = targetCrowdCount > 0;
        clone.traverse((obj) => {
          if (obj.name.startsWith('start_gate_')) {
            // Procedural stall gate (gateGroup) handles exact distances & both dirt/turf cleanly
            obj.visible = false;
            return;
          }
          if (hideStaticCrowd && /^crowd_\d+$/i.test(obj.name)) {
            obj.visible = false;
            return;
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const n = mesh.name.toLowerCase();
            if (
              n.includes('track_') ||
              n.includes('ground') ||
              n.includes('infield') ||
              n.includes('verge') ||
              n.includes('finish_line')
            ) {
              mesh.receiveShadow = true;
            } else {
              mesh.receiveShadow = true;
              if (
                n.includes('stand') ||
                n.includes('roof') ||
                n.includes('post') ||
                n.includes('tower') ||
                n.includes('tree') ||
                n.includes('banner')
              ) {
                mesh.castShadow = true;
              }
            }

            const replaceLampMat = (m: THREE.Material): THREE.Material => {
              if (m && m.name === 'floodlight_lamp' && (m as THREE.MeshStandardMaterial).emissive) {
                const clonedMat = m.clone() as THREE.MeshStandardMaterial;
                clonedMat.emissive.set(palette.isNight ? '#fef3c7' : '#334155');
                clonedMat.emissiveIntensity = palette.isNight ? 3.5 : 0.1;
                glbFloodLampMats.push(clonedMat);
                disposables.push(clonedMat);
                return clonedMat;
              }
              return m;
            };
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map(replaceLampMat);
            } else if (mesh.material) {
              mesh.material = replaceLampMat(mesh.material);
            }
          }
        });
        glbRoot = clone;
        proceduralStaticGroup.visible = false;
        scene.add(glbRoot);

        if (targetCrowdCount > 0 && !crowdHandle) {
          crowdHandle = createCrowd(targetCrowdCount, 42);
          scene.add(crowdHandle.mesh);
        }
      })
      .catch(() => {
        // Keep proceduralStaticGroup visible as resilient fallback if GLB fails to load
      });
  }

  // Pooled Surface Particle System (Dirt dust / Turf divots / Mud splashes)
  const particleCount = params.quality === 'low' ? 140 : 320;
  const pColor =
    surface === 'turf'
      ? palette.isWet
        ? '#262418'
        : '#3d3422'
      : surface === 'dirt'
        ? palette.isWet
          ? '#4a331d'
          : '#a88057'
        : '#4b5563';
  const particleGeo = trackGeo(new THREE.DodecahedronGeometry(0.048, 0));
  const particleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: pColor,
      roughness: 0.9,
      transparent: true,
      opacity: 0.85,
    })
  );
  const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
  particleMesh.frustumCulled = false;
  scene.add(particleMesh);

  const pState = Array.from({ length: particleCount }, () => ({
    x: 0,
    y: -50,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.6,
    scale: 1,
  }));
  let pCursor = 0;

  // Dynamic Rain / Drizzle Particle System (active even on dynamic mid-race drizzle)
  const maxRainCount = weather === 'heavy_rain' ? 1600 : params.quality === 'low' ? 450 : 850;
  const rGeo = trackGeo(new THREE.BufferGeometry());
  const rainPositions = new Float32Array(maxRainCount * 3);
  for (let i = 0; i < maxRainCount; i++) {
    rainPositions[i * 3] = (Math.random() - 0.5) * 90;
    rainPositions[i * 3 + 1] = Math.random() * 38;
    rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }
  rGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = trackMat(
    new THREE.PointsMaterial({
      color: '#cbd5e1',
      size: weather === 'heavy_rain' ? 0.24 : 0.16,
      transparent: true,
      opacity: palette.rainCount > 0 ? 0.55 : 0,
      depthWrite: false,
    })
  );
  const rainPoints = new THREE.Points(rGeo, rainMat);
  rainPoints.frustumCulled = false;
  rainPoints.visible = palette.rainCount > 0;
  scene.add(rainPoints);

  // Sun Glare Halo Sprite (Güneş Parlaması)
  const glareCanvas = document.createElement('canvas');
  glareCanvas.width = 256;
  glareCanvas.height = 256;
  const gCtx = glareCanvas.getContext('2d');
  if (gCtx) {
    const grad = gCtx.createRadialGradient(128, 128, 4, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255, 250, 224, 1.0)');
    grad.addColorStop(0.22, 'rgba(255, 220, 145, 0.72)');
    grad.addColorStop(0.55, 'rgba(253, 186, 116, 0.22)');
    grad.addColorStop(1, 'rgba(253, 186, 116, 0.0)');
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, 256, 256);
  }
  const glareTex = new THREE.CanvasTexture(glareCanvas);
  disposables.push(glareTex);
  const glareMat = trackMat(
    new THREE.SpriteMaterial({
      map: glareTex,
      color: palette.sunColor,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const sunGlareSprite = new THREE.Sprite(glareMat);
  sunGlareSprite.scale.set(95, 95, 1);
  scene.add(sunGlareSprite);

  // Drifting Low Mist Planes (Sis Katmanları)
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 256;
  mistCanvas.height = 256;
  const mCtx = mistCanvas.getContext('2d');
  if (mCtx) {
    const grad = mCtx.createRadialGradient(128, 128, 12, 128, 128, 126);
    grad.addColorStop(0, 'rgba(226, 232, 240, 0.42)');
    grad.addColorStop(0.55, 'rgba(203, 213, 225, 0.18)');
    grad.addColorStop(1, 'rgba(203, 213, 225, 0.0)');
    mCtx.fillStyle = grad;
    mCtx.fillRect(0, 0, 256, 256);
  }
  const mistTex = new THREE.CanvasTexture(mistCanvas);
  disposables.push(mistTex);
  const mistMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: mistTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const mistGeo = trackGeo(new THREE.PlaneGeometry(140, 75));
  mistGeo.rotateX(-Math.PI / 2);
  const mistLayers: { mesh: THREE.Mesh; baseX: number; baseZ: number; speed: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(mistGeo, mistMat);
    const angle = (i / 6) * Math.PI * 2;
    const rad = track.turnRadius * 0.85;
    const bx = Math.cos(angle) * rad;
    const bz = Math.sin(angle) * rad * 0.7;
    mesh.position.set(bx, 1.4 + (i % 3) * 1.1, bz);
    scene.add(mesh);
    mistLayers.push({ mesh, baseX: bx, baseZ: bz, speed: 1.5 + (i % 3) * 0.7 });
  }

  let elapsedVisualTime = 0;

  const dummyP = new THREE.Object3D();
  let gateOpenProgress = 0;
  let gateClearProgress = 0;
  const lastWearStride = new Map<string, number>();

  const updateWeatherAndEffects = (
    dt: number,
    horses: HorseSimState[],
    focusPos: THREE.Vector3,
    gateOpened: boolean,
    dynamicWeather?: DynamicWeatherState,
    isReplay = false,
    viewportHeightPx = 720
  ) => {
    elapsedVisualTime += dt;
    flagUniforms.uTime.value = elapsedVisualTime;

    if (crowdHandle) {
      let maxProg = 0;
      for (let i = 0; i < horses.length; i++) {
        const d = horses[i]?.distance ?? 0;
        if (d > maxProg) maxProg = d;
      }
      const frac = Math.min(1, maxProg / Math.max(1, track.raceDistance));
      const excite = !gateOpened ? 0.28 : frac > 0.78 ? 0.65 + (frac - 0.78) * 1.6 : 0.35 + frac * 0.35;
      crowdHandle.update(elapsedVisualTime, Math.min(1, excite));
    }

    hoofDust.update(dt, Math.max(240, viewportHeightPx) * 0.78);

    const drizzle = dynamicWeather?.drizzleIntensity ?? (palette.isWet ? 0.6 : 0);
    const sunGlare = dynamicWeather?.sunGlareIntensity ?? 0;
    const mist = dynamicWeather?.mistDensity ?? 0;
    const wetness = dynamicWeather?.trackWetness ?? (palette.isWet ? 1.0 : 0);
    flagUniforms.uWind.value = (activeWeather === 'windy' || activeWeather === 'heavy_rain' ? 1.85 : 1.0) + drizzle * 0.6;

    // Live track ground shader & particle wetness uniforms
    const trackShader = trackMatPbr.userData.shader;
    if (trackShader) {
      trackShader.uniforms.uIsWet.value = wetness;
      trackShader.uniforms.uSunGlare.value = sunGlare;
      trackShader.uniforms.uMist.value = mist;
    }
    if (surface === 'turf') {
      particleMat.color.set(wetness > 0.35 ? '#201e14' : '#3d3422');
    } else if (surface === 'dirt') {
      particleMat.color.set(wetness > 0.35 ? '#432d18' : '#a88057');
    }

    // Dynamic lighting, exposure & fog density
    keyLight.intensity = palette.sunIntensity * (1 + sunGlare * 0.35 - drizzle * 0.16);
    renderer.toneMappingExposure = palette.exposure * (1 + sunGlare * 0.14);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = palette.fogDensity + mist * 0.0046 + drizzle * 0.0009;
    }

    // Sun Glare Halo positioning
    sunGlareSprite.position.set(
      focusPos.x + palette.sunPos[0] * 2.2,
      palette.sunPos[1] * 1.45,
      focusPos.z + palette.sunPos[2] * 2.2
    );
    glareMat.opacity = Math.min(0.85, sunGlare * 0.82);
    const glareScale = 78 + sunGlare * 65;
    sunGlareSprite.scale.set(glareScale, glareScale, 1);

    // Drifting Mist Layers
    mistMat.opacity = Math.min(0.45, mist * 0.42);
    for (let i = 0; i < mistLayers.length; i++) {
      const m = mistLayers[i];
      m.mesh.visible = mist > 0.04;
      if (m.mesh.visible) {
        m.mesh.position.x = m.baseX + Math.sin(elapsedVisualTime * 0.14 * m.speed + i) * 28;
        m.mesh.position.z = m.baseZ + Math.cos(elapsedVisualTime * 0.11 * m.speed + i) * 18;
      }
    }

    skyDome.position.set(focusPos.x, 0, focusPos.z);

    keyLight.position.set(
      focusPos.x + palette.sunPos[0] * 0.55,
      palette.sunPos[1] * 0.75,
      focusPos.z + palette.sunPos[2] * 0.55
    );
    keyLight.target.position.copy(focusPos);

    if (isReplay) {
      gateClearProgress = 1;
      gateGroup.visible = false;
    } else if (gateOpened) {
      if (gateOpenProgress < 1) {
        gateOpenProgress = Math.min(1, gateOpenProgress + dt * 7.5);
        const angle = gateOpenProgress * (Math.PI * 0.48);
        for (let i = 0; i < gateDoors.length; i++) {
          const dir = i % 2 === 0 ? -1 : 1;
          gateDoors[i].rotation.y = dir * angle;
        }
      }
      const minDist = horses.reduce((minD, h) => Math.min(minD, h.distance), Infinity);
      if (minDist > 7 && gateClearProgress < 1) {
        gateClearProgress = Math.min(1, gateClearProgress + dt * 2.5);
        const slideDist = gateClearProgress * (halfW * 2 + 24);
        const slideDir = track.surface === 'turf' ? -1 : 1;
        gateGroup.position.set(
          startSample.x + startSample.normalX * slideDist * slideDir,
          0,
          startSample.z + startSample.normalZ * slideDist * slideDir
        );
        if (gateClearProgress >= 1) {
          gateGroup.visible = false;
        }
      }
    }

    let wearDirty = false;
    const footPhases = [0.02, 0.16, 0.34, 0.50];
    for (const h of horses) {
      if (h.speedKmh < 12) continue;

      // Stamp physical hoof wear tracks onto the dynamic ground shader DataTexture aligned with 4-beat gallop footfalls
      if (!isReplay && typeof h.distance === 'number' && typeof h.lane === 'number') {
        let beatIdx = 0;
        for (let k = 0; k < footPhases.length; k++) {
          if (h.stridePhase >= footPhases[k]) beatIdx = k;
        }
        const prevBeat = lastWearStride.get(h.id);
        if (prevBeat !== beatIdx) {
          lastWearStride.set(h.id, beatIdx);
          const lateralStance = beatIdx === 0 || beatIdx === 2 ? 0.17 : -0.17;
          const longOffset = beatIdx < 2 ? -0.58 : 0.58;
          stampHoofWear(
            h.distance + longOffset,
            h.lane + lateralStance,
            (h.sprint?.activeBoostRemaining ?? 0) > 0,
            h.curvature > 0
          );
          wearDirty = true;
        }
      }

      const distToFocus = Math.hypot(h.worldX - focusPos.x, h.worldZ - focusPos.z);
      if (distToFocus > 55) continue;

      const isBoosting = (h.sprint?.activeBoostRemaining ?? 0) > 0;
      const spawnChance = isBoosting ? 0.85 : 0.38;
      if (Math.random() < spawnChance) {
        const p = pState[pCursor];
        pCursor = (pCursor + 1) % particleCount;
        const backX = -Math.cos(h.headingRad);
        const backZ = -Math.sin(h.headingRad);
        p.x = h.worldX + backX * 0.9 + (Math.random() - 0.5) * 0.6;
        p.y = h.worldY + 0.08;
        p.z = h.worldZ + backZ * 0.9 + (Math.random() - 0.5) * 0.6;
        p.vx = backX * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.4;
        p.vy = 1.6 + Math.random() * (isBoosting ? 3.0 : 1.7);
        p.vz = backZ * (2.5 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.4;
        p.maxLife = surface === 'dirt' ? 0.65 : 0.42;
        p.life = p.maxLife;
        p.scale = (surface === 'dirt' ? 1.5 : 0.95) * (isBoosting ? 1.4 : 1.0);
      }

      const dustChance = (isBoosting ? 0.38 : 0.16) * (surface === 'dirt' ? 1.2 : 0.75);
      if (Math.random() < dustChance) {
        hoofDust.emit(
          h.worldX,
          h.worldZ,
          h.headingRad,
          h.speedMs,
          surface,
          wetness > 0.35,
          isBoosting ? 2 : 1
        );
      }
    }
    if (wearDirty) {
      wearTex.needsUpdate = true;
    }

    for (let i = 0; i < particleCount; i++) {
      const p = pState[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= 9.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const s = Math.max(0.01, (p.life / p.maxLife) * p.scale);
        dummyP.position.set(p.x, Math.max(0.02, p.y), p.z);
        dummyP.scale.setScalar(s);
      } else {
        dummyP.position.set(0, -100, 0);
        dummyP.scale.setScalar(0.01);
      }
      dummyP.updateMatrix();
      particleMesh.setMatrixAt(i, dummyP.matrix);
    }
    particleMesh.instanceMatrix.needsUpdate = true;

    const activeRain = drizzle > 0.04 || palette.rainCount > 0;
    rainPoints.visible = activeRain;
    if (activeRain) {
      rainMat.opacity = Math.min(0.68, 0.14 + drizzle * 0.52);
      const activeCount = Math.min(
        maxRainCount,
        Math.max(120, Math.floor(maxRainCount * Math.max(0.25, drizzle)))
      );
      rGeo.setDrawRange(0, activeCount);
      const fallSpeed = 20 + drizzle * 18;
      const windX = -2.2 - drizzle * 4.8;
      for (let i = 0; i < activeCount; i++) {
        const idx = i * 3;
        rainPositions[idx] += windX * dt;
        rainPositions[idx + 1] -= fallSpeed * dt;
        if (rainPositions[idx + 1] < 0) {
          rainPositions[idx] = focusPos.x + (Math.random() - 0.5) * 90;
          rainPositions[idx + 1] = 28 + Math.random() * 14;
          rainPositions[idx + 2] = focusPos.z + (Math.random() - 0.5) * 90;
        }
      }
      rainPoints.geometry.attributes.position.needsUpdate = true;
    }
  };

  const setQuality = (q: GraphicsQuality) => {
    if (renderer.getContext().isContextLost()) return;
    const enableShadow = !isSoftwareGl && q !== 'low';
    keyLight.castShadow = enableShadow;
    const targetSize = q === 'ultra' ? 2048 : q === 'high' ? 1024 : 512;
    if (keyLight.shadow.mapSize.width !== targetSize) {
      keyLight.shadow.mapSize.set(targetSize, targetSize);
      if (keyLight.shadow.map) {
        keyLight.shadow.map.dispose();
        keyLight.shadow.map = null;
      }
    }
  };

  const resetGate = () => {
    gateOpenProgress = 0;
    gateClearProgress = 0;
    gateGroup.visible = true;
    gateGroup.position.set(startSample.x, 0, startSample.z);
    gateGroup.rotation.y = -startSample.headingRad;
    for (let i = 0; i < gateDoors.length; i++) {
      gateDoors[i].rotation.y = 0;
    }
    lastWearStride.clear();
    wearData.fill(0);
    wearTex.needsUpdate = true;
  };

  const applyWeatherPreset = (nextWeather: WeatherType) => {
    activeWeather = nextWeather;
    palette = getWeatherPalette(nextWeather, hippo);
    const showClouds = useCloudPanorama(nextWeather);
    scene.background = showClouds
      ? getCloudPanoramaTex(palette.isNight)
      : new THREE.Color(palette.skyColor);
    skyDome.visible = !showClouds;
    scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);
    renderer.toneMappingExposure = palette.exposure;

    skyUniforms.uTopColor.value.set(getSkyZenithHex(nextWeather));
    skyUniforms.uHorizonColor.value.set(palette.skyColor);
    skyUniforms.uSunColor.value.set(palette.sunColor);
    skyUniforms.uSunDir.value.set(...palette.sunPos).normalize();
    skyUniforms.uSunGlow.value =
      nextWeather === 'sunset' ? 0.55 : nextWeather === 'sunny' ? 0.25 : 0.06;

    keyLight.color.set(palette.sunColor);
    keyLight.intensity = palette.sunIntensity;
    hemiLight.color.set(palette.hemiSky);
    hemiLight.groundColor.set(palette.hemiGround);
    hemiLight.intensity = palette.hemiIntensity;
    fillLight.color.set(palette.isNight ? '#60a5fa' : '#cbdcf7');
    fillLight.intensity = palette.isNight ? 0.42 : 0.54;
    rimLight.color.set(palette.isNight ? '#93c5fd' : '#fff4e0');
    glareMat.color.set(palette.sunColor);

    floodLampMat.emissive.set(palette.isNight ? '#fef3c7' : '#334155');
    floodLampMat.emissiveIntensity = palette.isNight ? 3.5 : 0.1;
    for (const lampMat of glbFloodLampMats) {
      lampMat.emissive.set(palette.isNight ? '#fef3c7' : '#334155');
      lampMat.emissiveIntensity = palette.isNight ? 3.5 : 0.1;
    }

    rainPoints.visible = palette.rainCount > 0;
    rainMat.opacity = palette.rainCount > 0 ? 0.55 : 0;
    const trackShader = trackMatPbr.userData.shader;
    if (trackShader) {
      trackShader.uniforms.uIsWet.value = palette.isWet ? 1.0 : 0.0;
    }
  };

  return {
    scene,
    keyLight,
    hemiLight,
    finishLinePos,
    finishLineHeading: finishSample.headingRad,
    gateDoors,
    emitHoofDust: (x, z, heading, v, surf, wet, n = 3) => {
      hoofDust.emit(x, z, heading, v, surf, wet, n);
    },
    updateWeatherAndEffects,
    setQuality,
    resetGate,
    applyWeatherPreset,
    dispose: () => {
      disposedScene = true;
      if (crowdHandle) {
        scene.remove(crowdHandle.mesh);
        crowdHandle.dispose();
        crowdHandle = null;
      }
      scene.remove(hoofDust.points);
      hoofDust.dispose();
      if (glbRoot) {
        scene.remove(glbRoot);
        glbRoot = null;
      }
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildGrandstand(
  hippo: HippodromeConfig,
  track: TrackGeometryEngine,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const group = new THREE.Group();
  const standLen = Math.min(180, track.straightLength * 0.75);
  const standCenterX = track.straightLength * 0.1;
  const standZ = track.turnRadius + hippo.trackWidth * 0.5 + 16;

  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.78, metalness: 0.08 })
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hippo.grandstandStyle === 'modern_cantilever' ? '#1e293b' : '#475569',
      roughness: 0.42,
      metalness: 0.45,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: hippo.adBoardColors[1], roughness: 0.4, metalness: 0.3 })
  );
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#60a5fa',
      roughness: 0.12,
      metalness: 0.2,
      clearcoat: 1.0,
    })
  );

  const baseTier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(standLen, 6, 14)), concreteMat);
  baseTier.position.set(standCenterX, 3, standZ);
  baseTier.castShadow = true;
  baseTier.receiveShadow = true;
  group.add(baseTier);

  const upperTier = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(standLen * 0.92, 6.5, 10)),
    concreteMat
  );
  upperTier.position.set(standCenterX, 9.2, standZ + 4);
  upperTier.castShadow = true;
  group.add(upperTier);

  if (hippo.grandstandStyle === 'imperial_double' || hippo.grandstandStyle === 'classic_column') {
    const vipGlass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 0.85, 3.8, 4)),
      glassMat
    );
    vipGlass.position.set(standCenterX, 14.2, standZ + 5.5);
    group.add(vipGlass);

    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.04, 1.1, 20)),
      roofMat
    );
    roof.position.set(standCenterX, 17.5, standZ + 1.5);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    group.add(roof);

    const colGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.55, 17, 8));
    for (let i = -4; i <= 4; i++) {
      const col = new THREE.Mesh(colGeo, concreteMat);
      col.position.set(standCenterX + (i / 4) * (standLen * 0.45), 8.5, standZ - 6.2);
      group.add(col);
    }
  } else if (hippo.grandstandStyle === 'modern_cantilever' || hippo.grandstandStyle === 'coastal_arch') {
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.06, 0.85, 22)),
      roofMat
    );
    roof.position.set(standCenterX, 16.5, standZ + 0.5);
    roof.rotation.x = 0.14;
    roof.castShadow = true;
    group.add(roof);

    const trim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.06, 0.45, 0.6)),
      accentMat
    );
    trim.position.set(standCenterX, 15.1, standZ - 10.2);
    group.add(trim);
  } else if (hippo.grandstandStyle === 'arena_bowl') {
    const oppBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(standLen * 1.1, 10, 14)), concreteMat);
    oppBase.position.set(0, 5, -standZ);
    group.add(oppBase);
    const oppRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(standLen * 1.12, 1.2, 18)), roofMat);
    oppRoof.position.set(0, 14, -standZ);
    group.add(oppRoof);
  } else {
    const timberMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.72 }));
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(standLen * 0.55, 6, 4)), timberMat);
    roof.scale.set(1.0, 1.0, 0.25);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(standCenterX, 17, standZ + 2);
    group.add(roof);
  }

  return group;
}

function buildFloodlightTowers(
  hippo: HippodromeConfig,
  track: TrackGeometryEngine,
  isNight: boolean,
  targetGroup: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
) {
  const poleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.7, roughness: 0.35 }));
  const lampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: isNight ? '#fef3c7' : '#334155',
      emissiveIntensity: isNight ? 3.5 : 0.1,
    })
  );

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.75, 26, 8));
  const headGeo = trackGeo(new THREE.BoxGeometry(6, 2.2, 0.6));

  for (let i = 0; i < 8; i++) {
    const s = ((i + 0.5) / 8) * track.lapLength;
    const c = track.sampleCenterline(s);
    const dist = hippo.trackWidth * 0.5 + 14;
    const tx = c.x + c.normalX * dist;
    const tz = c.z + c.normalZ * dist;

    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);
    tower.rotation.y = -c.headingRad;

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 13;
    const head = new THREE.Mesh(headGeo, lampMat);
    head.position.set(0, 26, -0.5);
    head.rotation.x = 0.45;
    tower.add(pole, head);
    targetGroup.add(tower);
  }
  return lampMat;
}

function buildCrowdInstanced(
  hippo: HippodromeConfig,
  track: TrackGeometryEngine,
  targetGroup: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
) {
  const count = Math.floor(380 * hippo.crowdBaseDensity);
  const specGeo = trackGeo(new THREE.CapsuleGeometry(0.22, 0.55, 4, 6));
  const specMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 0.8 }));
  const inst = new THREE.InstancedMesh(specGeo, specMat, count);

  const standLen = Math.min(165, track.straightLength * 0.7);
  const standCenterX = track.straightLength * 0.1;
  const standZ = track.turnRadius + hippo.trackWidth * 0.5 + 11.5;

  const dummy = new THREE.Object3D();
  const palette = ['#ef4444', '#f59e0b', '#3b82f6', '#f8fafc', '#10b981', '#e11d48', '#cbd5e1'];
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const row = i % 6;
    const x = standCenterX + (Math.random() - 0.5) * standLen;
    const y = 1.6 + row * 1.45;
    const z = standZ + row * 1.75;
    dummy.position.set(x, y, z);
    dummy.scale.setScalar(0.88 + Math.random() * 0.24);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    c.set(palette[i % palette.length]);
    inst.setColorAt(i, c);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  targetGroup.add(inst);
}

function buildEnvironmentProps(
  hippo: HippodromeConfig,
  track: TrackGeometryEngine,
  targetGroup: THREE.Object3D,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
) {
  const halfW = hippo.trackWidth * 0.5;
  // Elliptical outer boundary well outside the racing oval so NO distant hill or skyline building EVER clips into the track!
  const trackOuterRx = track.straightLength * 0.5 + track.turnRadius + halfW;
  const trackOuterRz = track.turnRadius + halfW;

  const hillMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hippo.environmentTheme === 'metropolis' ? '#475569' : hippo.groundTint,
      roughness: 0.94,
      envMapIntensity: 0.2,
    })
  );
  const hillCount = 28;
  for (let i = 0; i < hillCount; i++) {
    const ang = (i / hillCount) * Math.PI * 2;
    const w = hippo.environmentTheme === 'metropolis' ? 28 + (i % 4) * 12 : 82 + (i % 3) * 28;
    const h = hippo.environmentTheme === 'metropolis' ? 26 + (i % 5) * 18 : 28 + (i % 4) * 18;
    const margin = 175 + (i % 3) * 65 + w * 1.1;
    const rx = trackOuterRx + margin;
    const rz = trackOuterRz + margin;
    const geo =
      hippo.environmentTheme === 'metropolis'
        ? trackGeo(new THREE.BoxGeometry(w, h, w * 0.8))
        : trackGeo(new THREE.ConeGeometry(w, h, 9));
    const mesh = new THREE.Mesh(geo, hillMat);
    mesh.position.set(Math.cos(ang) * rx, h * 0.44, Math.sin(ang) * rz);
    targetGroup.add(mesh);
  }

  const treeCount = 130;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.36, 3.2, 7));
  trunkGeo.translate(0, 1.6, 0);
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#4a3222', roughness: 0.9 }));

  const crownGeo =
    hippo.foliageType === 'cypress'
      ? trackGeo(new THREE.ConeGeometry(1.15, 7.6, 8))
      : hippo.foliageType === 'palm'
        ? trackGeo(new THREE.DodecahedronGeometry(2.1, 1))
        : trackGeo(new THREE.ConeGeometry(2.4, 6.4, 8));
  crownGeo.translate(0, hippo.foliageType === 'palm' ? 6.2 : 5.4, 0);

  const crownMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hippo.foliageType === 'cypress' ? '#1f4a28' : '#2d6334',
      roughness: 0.88,
      envMapIntensity: 0.25,
    })
  );

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunks.castShadow = true;
  crowns.castShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const standLen = Math.min(180, track.straightLength * 0.75);
  const standCenterX = track.straightLength * 0.1;
  const standZ = track.turnRadius + halfW + 16;
  const safeInfieldZ = Math.max(8, track.turnRadius - halfW - 18);

  for (let i = 0; i < treeCount; i++) {
    let x = 0;
    let z = 0;
    if (i < 90) {
      const s = (i / 90) * track.lapLength;
      const c = track.sampleCenterline(s);
      let offset = halfW + 28 + (i % 5) * 14;
      x = c.x + c.normalX * offset;
      z = c.z + c.normalZ * offset;
      // Push trees behind the grandstand rather than spawning inside it
      if (Math.abs(x - standCenterX) < standLen * 0.56 && z > track.turnRadius + halfW) {
        offset = halfW + 46 + (i % 4) * 10;
        x = c.x + c.normalX * offset;
        z = Math.max(z, standZ + 22 + (i % 3) * 8);
      }
    } else {
      x = ((i - 90) / 40 - 0.5) * track.straightLength * 0.78;
      z = (((i % 7) - 3) / 3) * Math.min(46, safeInfieldZ);
      // Keep ornamental infield pond basin & curb clear of tree trunks
      const pondRadiusZ = Math.min(13.5, Math.max(0, track.turnRadius - halfW - 10) * 0.56) + 5.0;
      if (Math.hypot(x / (pondRadiusZ * 1.95), z / pondRadiusZ) < 1.05) {
        const signZ = z >= 0 ? 1 : -1;
        z = signZ * Math.min(safeInfieldZ, pondRadiusZ + 4.5);
      }
    }

    const scale = 0.85 + (i % 7) * 0.05;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);

    tint.setHSL(0.28 + (i % 5) * 0.012, 0.45, 0.35 + (i % 4) * 0.04);
    crowns.setColorAt(i, tint);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  targetGroup.add(trunks, crowns);
}

const hippodromeMenuIconCache = new Map<string, string>();

/**
 * Builds a characteristic miniature 3D diorama of a hippodrome (track proportions, surface,
 * signature grandstand style, environment skyline/mountains/coast, foliage, and finish arch)
 * for menu cards and hippodrome selection previews.
 */
export function buildHippodromeMenuVisualGroup(
  hippo: HippodromeConfig,
  preferredSurface: SurfaceType = 'turf'
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const accentHex = hippo.adBoardColors?.[1] ?? '#f59e0b';
  const primaryHex = hippo.adBoardColors?.[0] ?? '#0f172a';
  const isArena = hippo.environmentTheme === 'arena';

  // Characteristic oval proportions scaled into a compact ~4.2m tabletop miniature
  const straightHalf = THREE.MathUtils.clamp(0.45 + hippo.straightRatio * 1.45, 0.72, 1.38);
  const turnR = THREE.MathUtils.clamp(0.68 + (hippo.turnRadius - 70) * 0.008, 0.74, 1.15);
  const trackW = THREE.MathUtils.clamp(0.24 + (hippo.trackWidth - 18) * 0.012, 0.26, 0.38);

  // Base pedestal plinth
  const baseW = (straightHalf + turnR + trackW) * 2.24;
  const baseD = (turnR + trackW) * 2.38;
  const baseMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(baseW, 0.24, baseD)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: isArena ? '#111827' : '#1e293b',
        roughness: 0.78,
        metalness: 0.14,
      })
    )
  );
  baseMesh.position.y = -0.14;
  group.add(baseMesh);

  // Turf / Ground top deck tinted by hippodrome biome
  const meadowMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(baseW - 0.12, 0.05, baseD - 0.12)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hippo.groundTint,
        roughness: 0.9,
        metalness: 0.02,
      })
    )
  );
  meadowMesh.position.y = -0.01;
  group.add(meadowMesh);

  // Coastal water strip for seaside tracks (Şirinyer, Antalya)
  if (hippo.environmentTheme === 'coastal') {
    const seaStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(baseW - 0.14, 0.032, 0.56)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#0284c7',
          roughness: 0.2,
          metalness: 0.18,
        })
      )
    );
    seaStrip.position.set(0, 0.006, -baseD * 0.42);
    group.add(seaStrip);
  }

  // Oval track ribbon + inner/outer white rails built from sampled centerline
  const samples = 64;
  const sampleOval = (t: number, rOffset: number) => {
    const angle = t * Math.PI * 2;
    const perimStraight = straightHalf * 4;
    const perimArcs = Math.PI * 2 * (turnR + rOffset);
    const total = perimStraight + perimArcs;
    const d = ((t % 1) + 1) % 1 * total;
    const r = turnR + rOffset;
    const arcLen = Math.PI * r;

    if (d < straightHalf * 2) {
      return new THREE.Vector3(-straightHalf + d, 0, r);
    } else if (d < straightHalf * 2 + arcLen) {
      const a = (d - straightHalf * 2) / r;
      return new THREE.Vector3(straightHalf + Math.sin(a) * r, 0, Math.cos(a) * r);
    } else if (d < straightHalf * 4 + arcLen) {
      const sd = d - (straightHalf * 2 + arcLen);
      return new THREE.Vector3(straightHalf - sd, 0, -r);
    } else {
      const a = (d - (straightHalf * 4 + arcLen)) / r;
      return new THREE.Vector3(-straightHalf - Math.sin(a) * r, 0, -Math.cos(a) * r);
    }
    void angle;
  };

  const trackPositions: number[] = [];
  const trackIndices: number[] = [];
  const railOuterPts: THREE.Vector3[] = [];
  const railInnerPts: THREE.Vector3[] = [];

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const pIn = sampleOval(t, -trackW * 0.5);
    const pOut = sampleOval(t, trackW * 0.5);
    trackPositions.push(pIn.x, 0.025, pIn.z, pOut.x, 0.025, pOut.z);
    if (i < samples) {
      const idx = i * 2;
      trackIndices.push(idx, idx + 1, idx + 2, idx + 1, idx + 3, idx + 2);
    }
    if (i < samples) {
      railInnerPts.push(sampleOval(t, -trackW * 0.54).setY(0.06));
      railOuterPts.push(sampleOval(t, trackW * 0.54).setY(0.06));
    }
  }

  const trackGeoBuf = trackGeo(new THREE.BufferGeometry());
  trackGeoBuf.setAttribute('position', new THREE.Float32BufferAttribute(trackPositions, 3));
  trackGeoBuf.setIndex(trackIndices);
  trackGeoBuf.computeVertexNormals();

  const surfaceColor =
    preferredSurface === 'dirt'
      ? '#b87d4b'
      : preferredSurface === 'synthetic'
        ? '#334155'
        : '#2e8b44';
  const trackSurfaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: surfaceColor,
      roughness: preferredSurface === 'synthetic' ? 0.65 : 0.84,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  );
  group.add(new THREE.Mesh(trackGeoBuf, trackSurfaceMat));

  // Inner & outer crisp white rails
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35, metalness: 0.1 })
  );
  for (const pts of [railInnerPts, railOuterPts]) {
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const tube = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(curve, 64, 0.016, 6, true)),
      railMat
    );
    group.add(tube);
  }

  // Finish line gate / gantry on front straight (Z = +turnR)
  const finishX = straightHalf * 0.34;
  const finishZ = turnR;
  const archGroup = new THREE.Group();
  archGroup.position.set(finishX, 0.02, finishZ);
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.024, 0.34, 8));
  const archMat = trackMat(
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.3, metalness: 0.65 })
  );
  for (const zOff of [-trackW * 0.56, trackW * 0.56]) {
    const post = new THREE.Mesh(postGeo, archMat);
    post.position.set(0, 0.17, zOff);
    archGroup.add(post);
  }
  const crossBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.07, trackW * 1.24)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: primaryHex,
        emissive: accentHex,
        emissiveIntensity: 0.22,
        roughness: 0.38,
      })
    )
  );
  crossBar.position.set(0, 0.34, 0);
  archGroup.add(crossBar);
  group.add(archGroup);

  // Characteristic grandstand architecture by hippodrome style
  const standZ = turnR + trackW * 0.96;
  const standGroup = new THREE.Group();
  standGroup.position.set(0, 0.02, standZ);
  const standBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.52, metalness: 0.12 })
  );
  const standRoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color:
        hippo.grandstandStyle === 'mountain_lodge'
          ? '#7c2d12'
          : hippo.grandstandStyle === 'coastal_arch'
            ? '#0369a1'
            : hippo.grandstandStyle === 'arena_bowl'
              ? '#0f172a'
              : primaryHex,
      roughness: 0.42,
      metalness: 0.32,
    })
  );
  const standAccentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.35, metalness: 0.55 })
  );

  const standLen = straightHalf * 1.45;
  const tiers = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(standLen, 0.22, 0.32)),
    standBaseMat
  );
  tiers.position.y = 0.11;
  standGroup.add(tiers);

  if (hippo.grandstandStyle === 'imperial_double') {
    const upperDeck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 0.9, 0.18, 0.24)),
      standBaseMat
    );
    upperDeck.position.set(0, 0.3, 0.05);
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.04, 0.05, 0.42)),
      standRoofMat
    );
    roof.position.set(0, 0.45, -0.02);
    roof.rotation.x = 0.12;
    const crownTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.05, 0.03, 0.05)),
      standAccentMat
    );
    crownTrim.position.set(0, 0.44, -0.22);
    standGroup.add(upperDeck, roof, crownTrim);
  } else if (hippo.grandstandStyle === 'coastal_arch') {
    for (let i = -2; i <= 2; i++) {
      const dome = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.14, 0.15, 0.22, 10, 1, false, 0, Math.PI)),
        standRoofMat
      );
      dome.rotation.z = Math.PI * 0.5;
      dome.rotation.y = Math.PI * 0.5;
      dome.position.set(i * (standLen * 0.2), 0.27, 0);
      standGroup.add(dome);
    }
  } else if (hippo.grandstandStyle === 'mountain_lodge') {
    const gable = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.32, standLen * 1.04, 4)),
      standRoofMat
    );
    gable.rotation.z = Math.PI * 0.5;
    gable.rotation.x = Math.PI * 0.25;
    gable.position.set(0, 0.32, 0);
    standGroup.add(gable);
  } else if (hippo.grandstandStyle === 'modern_cantilever') {
    const glass = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 0.92, 0.16, 0.18)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          roughness: 0.15,
          metalness: 0.5,
        })
      )
    );
    glass.position.set(0, 0.26, 0);
    const wing = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.08, 0.04, 0.46)),
      standAccentMat
    );
    wing.position.set(0, 0.4, -0.06);
    wing.rotation.x = -0.14;
    standGroup.add(glass, wing);
  } else if (hippo.grandstandStyle === 'arena_bowl') {
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.05, 0.06, 0.44)),
      standRoofMat
    );
    roof.position.set(0, 0.38, 0);
    standGroup.add(roof);
    const backStand = tiers.clone();
    backStand.position.set(0, 0.11, -standZ * 2);
    standGroup.add(backStand);
  } else {
    // classic_column
    for (let i = -3; i <= 3; i++) {
      const col = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.022, 0.025, 0.24, 8)),
        standBaseMat
      );
      col.position.set(i * (standLen * 0.14), 0.28, -0.11);
      standGroup.add(col);
    }
    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(standLen * 1.04, 0.05, 0.38)),
      standRoofMat
    );
    roof.position.set(0, 0.4, 0);
    standGroup.add(roof);
  }
  group.add(standGroup);

  // Characteristic surrounding backdrop & trees
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.9 }));
  const leafColor =
    hippo.foliageType === 'cypress'
      ? '#1b4332'
      : hippo.foliageType === 'palm'
        ? '#16a34a'
        : hippo.foliageType === 'pine'
          ? '#14532d'
          : '#3f7d20';
  const leafMat = trackMat(new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.85 }));

  const treeSpots: [number, number][] = [
    [-straightHalf * 0.65, -turnR - trackW * 0.9],
    [-straightHalf * 0.18, -turnR - trackW * 0.95],
    [straightHalf * 0.42, -turnR - trackW * 0.9],
    [-straightHalf * 0.45, 0.12],
    [straightHalf * 0.32, -0.12],
  ];
  for (const [tx, tz] of treeSpots) {
    const trunk = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.015, 0.022, 0.14, 6)),
      trunkMat
    );
    trunk.position.set(tx, 0.07, tz);
    group.add(trunk);

    const crown =
      hippo.foliageType === 'palm'
        ? new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.085, 0)), leafMat)
        : new THREE.Mesh(
            trackGeo(
              new THREE.ConeGeometry(
                hippo.foliageType === 'cypress' ? 0.052 : 0.085,
                hippo.foliageType === 'cypress' ? 0.26 : 0.2,
                7
              )
            ),
            leafMat
          );
    crown.position.set(tx, hippo.foliageType === 'palm' ? 0.16 : 0.19, tz);
    group.add(crown);
  }

  // Regional skyline / highland mountain accents
  if (hippo.environmentTheme === 'metropolis') {
    const cityMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.65, metalness: 0.25 })
    );
    for (let i = 0; i < 5; i++) {
      const h = 0.28 + (i % 3) * 0.16;
      const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, h, 0.16)), cityMat);
      tower.position.set(-1.1 + i * 0.54, h * 0.5, -baseD * 0.42);
      group.add(tower);
    }
  } else if (hippo.environmentTheme === 'highland') {
    const peakMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.88 })
    );
    for (let i = 0; i < 4; i++) {
      const h = 0.34 + (i % 2) * 0.18;
      const peak = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.28, h, 5)), peakMat);
      peak.position.set(-1.0 + i * 0.66, h * 0.5, -baseD * 0.41);
      group.add(peak);
    }
  } else if (isArena) {
    const lightPoleMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#fbbf24',
        emissiveIntensity: 0.9,
      })
    );
    for (const [lx, lz] of [
      [-baseW * 0.42, -baseD * 0.4],
      [baseW * 0.42, -baseD * 0.4],
      [-baseW * 0.42, baseD * 0.4],
      [baseW * 0.42, baseD * 0.4],
    ]) {
      const pole = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.016, 0.02, 0.56, 6)),
        standBaseMat
      );
      pole.position.set(lx, 0.28, lz);
      const head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.04)), lightPoleMat);
      head.position.set(lx, 0.57, lz);
      head.lookAt(0, 0, 0);
      group.add(pole, head);
    }
  }

  return {
    group,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * Generates and caches a crisp isometric 2.5D miniature hippodrome thumbnail/icon (PNG data URL)
 * without allocating extra WebGL contexts or blocking React renders.
 */
export function renderHippodromeMenuIcon(
  hippo: HippodromeConfig,
  options?: { surface?: SurfaceType; width?: number; height?: number }
): string {
  const surface = options?.surface ?? 'turf';
  const width = options?.width ?? 192;
  const height = options?.height ?? 128;
  const cacheKey = `${hippo.id}_${surface}_${width}x${height}`;
  const cached = hippodromeMenuIconCache.get(cacheKey);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const accent = hippo.adBoardColors?.[1] ?? '#f59e0b';
  const primary = hippo.adBoardColors?.[0] ?? '#0f172a';
  const isArena = hippo.environmentTheme === 'arena';

  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  if (isArena) {
    bgGrad.addColorStop(0, '#050914');
    bgGrad.addColorStop(0.55, '#0f172a');
    bgGrad.addColorStop(1, '#090d16');
  } else {
    bgGrad.addColorStop(0, '#0b1628');
    bgGrad.addColorStop(0.45, hippo.horizonColor || '#1e293b');
    bgGrad.addColorStop(1, '#09111d');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Environment backdrop (highland peaks, metropolis skyline, coastal water, or floodlights)
  if (hippo.environmentTheme === 'highland') {
    ctx.fillStyle = '#334155';
    for (let i = 0; i < 4; i++) {
      const px = width * (0.14 + i * 0.24);
      const ph = height * (0.22 + (i % 2) * 0.09);
      ctx.beginPath();
      ctx.moveTo(px - width * 0.14, height * 0.44);
      ctx.lineTo(px, height * 0.44 - ph);
      ctx.lineTo(px + width * 0.14, height * 0.44);
      ctx.closePath();
      ctx.fill();
    }
  } else if (hippo.environmentTheme === 'metropolis') {
    ctx.fillStyle = '#334155';
    for (let i = 0; i < 6; i++) {
      const bx = width * (0.12 + i * 0.14);
      const bh = height * (0.12 + (i % 3) * 0.07);
      ctx.fillRect(bx, height * 0.42 - bh, width * 0.07, bh);
    }
  } else if (hippo.environmentTheme === 'coastal') {
    const seaGrad = ctx.createLinearGradient(0, height * 0.24, 0, height * 0.46);
    seaGrad.addColorStop(0, '#0369a1');
    seaGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, height * 0.26, width, height * 0.18);
  }

  // Isometric plinth & ground deck
  const cx = width * 0.5;
  const cy = height * 0.58;
  const straightHalf = THREE.MathUtils.clamp(0.16 + hippo.straightRatio * 0.14, 0.16, 0.28) * width;
  const rxOuter = straightHalf + width * 0.17;
  const ryOuter = height * 0.24;

  // Plinth base
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.ellipse(cx, cy + height * 0.06, rxOuter * 1.16, ryOuter * 1.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Turf / biome ground deck
  ctx.fillStyle = hippo.groundTint || '#245c34';
  ctx.beginPath();
  ctx.ellipse(cx, cy + height * 0.015, rxOuter * 1.12, ryOuter * 1.12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Track oval surface
  const trackColor =
    surface === 'dirt' ? '#b87d4b' : surface === 'synthetic' ? '#475569' : '#2e8b44';
  const trackHighlight =
    surface === 'dirt' ? '#d49a68' : surface === 'synthetic' ? '#64748b' : '#3ea357';
  const trackW = Math.max(8, width * 0.075);

  ctx.strokeStyle = trackColor;
  ctx.lineWidth = trackW;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxOuter * 0.86, ryOuter * 0.80, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = trackHighlight;
  ctx.lineWidth = trackW * 0.35;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxOuter * 0.86, ryOuter * 0.80, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp inner & outer rails
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxOuter * 0.86 + trackW * 0.52, ryOuter * 0.80 + trackW * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rxOuter * 0.86 - trackW * 0.52, ryOuter * 0.80 - trackW * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Finish gantry on front stretch
  const gx = cx + straightHalf * 0.45;
  const gy = cy + ryOuter * 0.80;
  ctx.fillStyle = accent;
  ctx.fillRect(gx - 2, gy - height * 0.13, 3, height * 0.14);
  ctx.fillStyle = primary;
  ctx.fillRect(gx - 7, gy - height * 0.15, 13, 4);

  // Characteristic grandstand silhouette
  const standW = straightHalf * 1.45;
  const standY = cy + ryOuter * 1.05;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(cx - standW * 0.5, standY - height * 0.09, standW, height * 0.08);
  ctx.fillStyle =
    hippo.grandstandStyle === 'mountain_lodge'
      ? '#7c2d12'
      : hippo.grandstandStyle === 'coastal_arch'
        ? '#0369a1'
        : primary;
  ctx.fillRect(cx - standW * 0.54, standY - height * 0.13, standW * 1.08, height * 0.045);
  ctx.fillStyle = accent;
  ctx.fillRect(cx - standW * 0.54, standY - height * 0.13, standW * 1.08, 2);

  if (isArena) {
    ctx.fillStyle = '#fef08a';
    for (const [lx, ly] of [
      [cx - rxOuter, cy - ryOuter * 0.8],
      [cx + rxOuter, cy - ryOuter * 0.8],
      [cx - rxOuter, cy + ryOuter * 0.8],
      [cx + rxOuter, cy + ryOuter * 0.8],
    ]) {
      ctx.beginPath();
      ctx.arc(lx, ly - 8, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  hippodromeMenuIconCache.set(cacheKey, dataUrl);
  return dataUrl;
}


