import * as THREE from 'three';
import { resolveEquippedGearItems } from '../data/cosmetics';
import { EquippedHorseGear, HorseAnimState, HorseProfile, JockeyProfile } from '../types/game';
import {
  createContactShadowTexture,
  createEquineEyeTexture,
  createEquineHeadTexture,
  createEquineHoofTexture,
  createEquineLegTexture,
  createHorseCoatAOTexture,
  createHorseCoatNormalTexture,
  createHorseCoatRoughnessTexture,
  createHorseCoatTexture,
  createHorseHairAlphaTexture,
  createHorseHairTexture,
  createJockeyBreechesTexture,
  createJockeyFaceTexture,
  createJockeySilkNormalTexture,
  createJockeySilkTexture,
  createJockeySleeveTexture,
  createSaddleClothTexture,
  createUpperLimbCoatTexture,
  releaseTexture,
  retainTexture,
} from './ProceduralTextures';

export interface LegRig {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  hoofMesh: THREE.Mesh;
}

export interface DynamicCoatShaderUniforms {
  uStridePhase: { value: number };
  uEffort: { value: number };
  uSweat: { value: number };
  uWetness: { value: number };
  uTime: { value: number };
  uRimColor: { value: THREE.Color };
  uCoatRecolorOn: { value: number };
  uCoatTargetColor: { value: THREE.Color };
  uCoatBaseColor: { value: THREE.Color };
}

export interface DynamicSilkShaderUniforms {
  uSilkRecolorOn: { value: number };
  uSilkTargetColor: { value: THREE.Color };
  uSilkBaseColor: { value: THREE.Color };
}

export interface HorseRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  chestGroup: THREE.Group;
  neckPivot: THREE.Group;
  headPivot: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  maneSegments: THREE.Mesh[];
  tailSegments: THREE.Group[];
  legs: {
    FL: LegRig;
    FR: LegRig;
    RL: LegRig;
    RR: LegRig;
  };
  jockeyPivot: THREE.Group;
  jockeyTorso: THREE.Group;
  jockeyHead: THREE.Group;
  jockeyArmL: THREE.Group;
  jockeyArmR: THREE.Group;
  whipPivot: THREE.Group;
  whipPivotL?: THREE.Group;
  contactShadow: THREE.Mesh;
  coatMaterials: THREE.MeshPhysicalMaterial[];
  coatShaderUniforms: DynamicCoatShaderUniforms[];
  jockeySilkMaterial: THREE.MeshPhysicalMaterial;
  setHorseColor: (hex: string | null) => void;
  setSilkColor: (hex: string | null) => void;
  lodGroup?: THREE.LOD;
  updateLod?: (camera: THREE.Camera) => void;
  dispose: () => void;
}

interface CachedHorseGeometries {
  refs: number;
  all: THREE.BufferGeometry[];
  bodyNeckGeoLOD0: THREE.BufferGeometry;
  bodyNeckGeoLOD1: THREE.BufferGeometry;
  torsoGeo: THREE.BufferGeometry;
  clothGeo: THREE.BufferGeometry;
  saddleGeo: THREE.BufferGeometry;
  flapGeo: THREE.BufferGeometry;
  girthGeo: THREE.BufferGeometry;
  overgirthGeo: THREE.BufferGeometry;
  breastplateGeo: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  maneCurtainGeo: THREE.BufferGeometry;
  maneRibbonShortGeo: THREE.BufferGeometry;
  maneRibbonMidGeo: THREE.BufferGeometry;
  maneRibbonLongGeo: THREE.BufferGeometry;
  forelockCoreGeo: THREE.BufferGeometry;
  forelockRibbonGeo: THREE.BufferGeometry;
  headGeoLOD0: THREE.BufferGeometry;
  headGeoLOD1: THREE.BufferGeometry;
  muzzleLipLineGeo: THREE.BufferGeometry;
  nostrilHoleGeo: THREE.BufferGeometry;
  eyeSocketGeo: THREE.BufferGeometry;
  eyelidUpperGeo: THREE.BufferGeometry;
  eyelidLowerGeo: THREE.BufferGeometry;
  eyeCorneaGeo: THREE.BufferGeometry;
  eyeIrisGeo: THREE.BufferGeometry;
  browGeo: THREE.BufferGeometry;
  outerEarGeo: THREE.BufferGeometry;
  innerEarGeo: THREE.BufferGeometry;
  nosebandGeo: THREE.BufferGeometry;
  browbandGeo: THREE.BufferGeometry;
  crownpieceGeo: THREE.BufferGeometry;
  cheekStrapGeo: THREE.BufferGeometry;
  throatlatchGeo: THREE.BufferGeometry;
  bitGeo: THREE.BufferGeometry;
  clincherGeo: THREE.BufferGeometry;
  tailDockGeo: THREE.BufferGeometry;
  tailStrandShortGeo: THREE.BufferGeometry;
  tailStrandMidGeo: THREE.BufferGeometry;
  tailStrandLongGeo: THREE.BufferGeometry;
  tailFeatherGeo: THREE.BufferGeometry;
  hindUpperGeoLOD0: THREE.BufferGeometry;
  hindUpperGeoLOD1: THREE.BufferGeometry;
  hockX: number;
  hockY: number;
  foreUpperGeoLOD0: THREE.BufferGeometry;
  foreUpperGeoLOD1: THREE.BufferGeometry;
  kneeX: number;
  kneeY: number;
  cannonGeo: THREE.BufferGeometry;
  hindCannonGeo: THREE.BufferGeometry;
  pasternGeo: THREE.BufferGeometry;
  wrapGeo: THREE.BufferGeometry;
  carpusJointGeo: THREE.BufferGeometry;
  hockJointGeo: THREE.BufferGeometry;
  fetlockGeo: THREE.BufferGeometry;
  ergotGeo: THREE.BufferGeometry;
  coronetGeo: THREE.BufferGeometry;
  hoofGeo: THREE.BufferGeometry;
  hoofSoleGeo: THREE.BufferGeometry;
  shoeGeo: THREE.BufferGeometry;

  // Articulated Real Human Jockey Geometries
  jPelvisGeo: THREE.BufferGeometry;
  jWaistBeltGeo: THREE.BufferGeometry;
  jThighGeo: THREE.BufferGeometry;
  jShinBootGeo: THREE.BufferGeometry;
  jBootCuffGeo: THREE.BufferGeometry;
  jBootFootGeo: THREE.BufferGeometry;
  jStirrupIronGeo: THREE.BufferGeometry;
  jUnitStrapGeo: THREE.BufferGeometry;
  jReinSpanGeo: THREE.BufferGeometry;
  jTorsoGeo: THREE.BufferGeometry;
  jCollarGeo: THREE.BufferGeometry;
  jNeckGeo: THREE.BufferGeometry;
  jHeadGeo: THREE.BufferGeometry;
  jEarGeo: THREE.BufferGeometry;
  jHelmetShellGeo: THREE.BufferGeometry;
  jHelmetRimGeo: THREE.BufferGeometry;
  jHelmetStripeGeo: THREE.BufferGeometry;
  jHelmetVentGeo: THREE.BufferGeometry;
  jVisorGeo: THREE.BufferGeometry;
  jGogglesGeo: THREE.BufferGeometry;
  jGoggleFrameGeo: THREE.BufferGeometry;
  jGoggleBottomFrameGeo: THREE.BufferGeometry;
  jGoggleStrapGeo: THREE.BufferGeometry;
  jChinStrapGeo: THREE.BufferGeometry;
  jBootZipperGeo: THREE.BufferGeometry;
  jShoulderCapGeo: THREE.BufferGeometry;
  jUpperArmGeo: THREE.BufferGeometry;
  jElbowCapGeo: THREE.BufferGeometry;
  jForearmGeo: THREE.BufferGeometry;
  jGloveCuffGeo: THREE.BufferGeometry;
  jGlovePalmGeo: THREE.BufferGeometry;
  jGloveFingersGeo: THREE.BufferGeometry;
  jGloveThumbGeo: THREE.BufferGeometry;
  whipHandleGeo: THREE.BufferGeometry;
  whipShaftGeo: THREE.BufferGeometry;
  whipPopperGeo: THREE.BufferGeometry;

  shadowGeo: THREE.BufferGeometry;
  bonnetCapGeo: THREE.BufferGeometry;
  bonnetEarSleeveGeo: THREE.BufferGeometry;
  shadowRollGeo: THREE.BufferGeometry;
  saddleCrestGeo: THREE.BufferGeometry;
  wrapTrimBandGeo: THREE.BufferGeometry;
}

const geometryCache = new Map<string, CachedHorseGeometries>();

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

function smoothWindow(t: number, start: number, end: number): number {
  if (t <= start || t >= end) return 0;
  const u = (t - start) / (end - start);
  return Math.sin(u * Math.PI);
}

function gaussBump(val: number, center: number, sigma: number): number {
  const d = (val - center) / sigma;
  return Math.exp(-d * d);
}

function weldSeamNormals(
  geo: THREE.BufferGeometry,
  slices: number,
  radSeg: number,
  withTangents = false
) {
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  if (norm) {
    const stride = radSeg + 1;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i <= slices; i++) {
      const idx0 = i * stride;
      const idx1 = i * stride + radSeg;
      a.fromBufferAttribute(norm, idx0);
      b.fromBufferAttribute(norm, idx1);
      a.add(b);
      if (a.lengthSq() > 1e-10) {
        a.normalize();
      } else {
        a.set(0, 1, 0);
      }
      norm.setXYZ(idx0, a.x, a.y, a.z);
      norm.setXYZ(idx1, a.x, a.y, a.z);
    }
    norm.needsUpdate = true;
  }
  if (withTangents && geo.index && geo.attributes.uv) {
    geo.computeTangents();
  }
}

/**
 * Core CatmullRomCurve3 + TubeGeometry anatomical sculpting engine:
 * Instantiates a canonical TubeGeometry topology along a smooth CatmullRomCurve3 spine,
 * then projects every cross-sectional ring onto a twist-free anatomical frame (T, N_dorsal, B_right).
 * Because (T, -N_dorsal, -B_right) preserves TubeGeometry's exact right-handed triangle winding:
 *   v = 0.0 / 1.0 aligns with dorsal spine (+N_dorsal)
 *   v = 0.25      aligns with left flank (-B_right)
 *   v = 0.50      aligns with ventral belly (-N_dorsal)
 *   v = 0.75      aligns with right flank (+B_right)
 *   u = 0.0 -> 1.0 traverses along the spline curve.
 */
function buildSculptedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  sampleOffset: (
    t: number,
    theta: number,
    cosT: number,
    sinT: number
  ) => {
    dorsal: number;
    lateral: number;
    axial?: number;
    uOverride?: number;
  },
  preferredLateralAxis: THREE.Vector3 = new THREE.Vector3(0, 0, 1),
  withTangents = false
): THREE.BufferGeometry {
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1.0, radialSegments, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3();
  const dorsal = new THREE.Vector3();
  const fallbackUp = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tan).normalize();

    if (Math.abs(tan.dot(preferredLateralAxis)) > 0.94) {
      right.copy(fallbackUp).cross(tan).normalize();
    } else {
      right.copy(preferredLateralAxis);
      // Gram-Schmidt orthogonalize lateral axis against tangent for twist-free Bishop frame
      right.addScaledVector(tan, -right.dot(tan));
      if (right.lengthSq() < 1e-8) {
        right.set(0, 0, 1);
      } else {
        right.normalize();
      }
    }
    // Right-handed triad: dorsal = right x tan -> T x dorsal = right
    dorsal.crossVectors(right, tan).normalize();

    for (let r = 0; r <= radialSegments; r++) {
      const v = r / radialSegments;
      const theta = v * Math.PI * 2;
      // TubeGeometry index winding requires vertex = P + cos(theta)*dorsal - sin(theta)*right
      // so v=0/1 is +dorsal, v=0.25 is -right (left), v=0.5 is -dorsal (belly), v=0.75 is +right
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const sampled = sampleOffset(t, theta, cosT, sinT);
      const ax = sampled.axial ?? 0;

      const idx = i * (radialSegments + 1) + r;
      pos.setXYZ(
        idx,
        pt.x + dorsal.x * sampled.dorsal - right.x * sampled.lateral + tan.x * ax,
        pt.y + dorsal.y * sampled.dorsal - right.y * sampled.lateral + tan.y * ax,
        pt.z + dorsal.z * sampled.dorsal - right.z * sampled.lateral + tan.z * ax
      );
      uv.setXY(idx, sampled.uOverride ?? t, v);
    }
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  weldSeamNormals(geo, tubularSegments, radialSegments, withTangents);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function computeDistinctHairHex(coatHex: string, maneHex: string, coat: string): string {
  if (coat === 'kir' || coat === 'boz') {
    return '#3b414b';
  }
  if (coat === 'doru' || coat === 'siyah' || coat === 'yagiz') {
    return '#0d0908';
  }
  if (coat === 'kula') {
    return '#17110d';
  }
  const coatCol = new THREE.Color(coatHex);
  const maneCol = new THREE.Color(maneHex);
  const coatHsl = { h: 0, s: 0, l: 0 };
  const maneHsl = { h: 0, s: 0, l: 0 };
  coatCol.getHSL(coatHsl);
  maneCol.getHSL(maneHsl);

  if (maneHsl.l > coatHsl.l - 0.14) {
    maneCol.setHSL(
      coatHsl.h,
      Math.min(0.65, Math.max(0.25, coatHsl.s * 0.85)),
      Math.max(0.06, coatHsl.l * 0.42)
    );
  } else {
    maneCol.offsetHSL(0, 0, -0.05);
  }
  return `#${maneCol.getHexString()}`;
}

/**
 * Calibrated equine coat shader: adds dynamic gallop muscle flex, rib breathing,
 * exertion sweat/lather, rain dampening via uWetness, and delicate Fresnel satin coat sheen.
 */
function applyDynamicEquineCoatShader(
  mat: THREE.MeshPhysicalMaterial,
  coatHex: string,
  enableMuscleDisplacement: boolean,
  allowCustomRecolor = true
): DynamicCoatShaderUniforms {
  const baseCol = new THREE.Color(coatHex);
  const rimTint = baseCol.clone().lerp(new THREE.Color('#fff5ea'), 0.24);
  const uniforms: DynamicCoatShaderUniforms = {
    uStridePhase: { value: 0 },
    uEffort: { value: 0.2 },
    uSweat: { value: 0 },
    uWetness: { value: 0 },
    uTime: { value: 0 },
    uRimColor: { value: rimTint },
    uCoatRecolorOn: { value: 0 },
    uCoatTargetColor: { value: baseCol.clone() },
    uCoatBaseColor: { value: baseCol.clone() },
  };

  mat.customProgramCacheKey = () =>
    enableMuscleDisplacement
      ? allowCustomRecolor
        ? 'equine_torso_shader_v21'
        : 'equine_torso_shader_nomask_v21'
      : allowCustomRecolor
        ? 'equine_part_shader_v21'
        : 'equine_part_shader_nomask_v21';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uStridePhase = uniforms.uStridePhase;
    shader.uniforms.uEffort = uniforms.uEffort;
    shader.uniforms.uSweat = uniforms.uSweat;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uCoatRecolorOn = uniforms.uCoatRecolorOn;
    shader.uniforms.uCoatTargetColor = uniforms.uCoatTargetColor;
    shader.uniforms.uCoatBaseColor = uniforms.uCoatBaseColor;

    shader.vertexShader =
      `
      uniform float uStridePhase;
      uniform float uEffort;
      uniform float uTime;
      varying vec2 vCoatUv;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vCoatUv = uv;
      ${
        enableMuscleDisplacement
          ? `
      float twoPi = 6.2831853;
      float p = uStridePhase * twoPi;
      float latMask = smoothstep(0.16, 0.76, abs(sin(uv.y * twoPi)));
      float shoulderMask = smoothstep(0.45, 0.56, uv.x) * (1.0 - smoothstep(0.62, 0.70, uv.x));
      float shoulderFlex = cos(p - 2.64) * 0.020 * (0.42 + uEffort * 0.65);
      float shoulderRidge = smoothstep(0.50, 0.58, uv.x) * (1.0 - smoothstep(0.60, 0.68, uv.x)) * 0.0085 * (0.35 + uEffort * 0.85);
      float hipMask = smoothstep(0.03, 0.14, uv.x) * (1.0 - smoothstep(0.20, 0.28, uv.x));
      float hipFlex = cos(p - 0.56) * 0.021 * (0.42 + uEffort * 0.65);
      float thighRidge = smoothstep(0.06, 0.15, uv.x) * (1.0 - smoothstep(0.18, 0.25, uv.x)) * 0.0095 * (0.45 + uEffort * 0.75);
      float breath = sin(uTime * (2.4 + uEffort * 5.2)) * 0.0055 * (0.4 + uEffort * 0.65);
      float ribMask = smoothstep(0.24, 0.36, uv.x) * (1.0 - smoothstep(0.46, 0.56, uv.x));
      float disp = (shoulderMask * latMask * (shoulderFlex + shoulderRidge))
                 + (hipMask * latMask * (hipFlex + thighRidge))
                 + (ribMask * latMask * breath);
      float nLen = length(normal);
      vec3 safeN = nLen > 1e-5 ? normal / nLen : vec3(0.0, 1.0, 0.0);
      transformed += safeN * disp;
      `
          : ''
      }
      `
    );

    shader.fragmentShader =
      `
      uniform float uEffort;
      uniform float uSweat;
      uniform float uWetness;
      uniform vec3 uRimColor;
      uniform float uCoatRecolorOn;
      uniform vec3 uCoatTargetColor;
      uniform vec3 uCoatBaseColor;
      varying vec2 vCoatUv;

      float eqHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float eqNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(eqHash(i), eqHash(i + vec2(1.0, 0.0)), u.x),
          mix(eqHash(i + vec2(0.0, 1.0)), eqHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      vec3 eqRecolorLuminance(vec3 c, vec3 target, vec3 base) {
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float lb = max(dot(base, vec3(0.299, 0.587, 0.114)), 0.035);
        float ratio = clamp(l / lb, 0.0, 2.25);
        float targetL = dot(target, vec3(0.299, 0.587, 0.114));
        float darkProtect = 1.0 - smoothstep(0.015, 0.14, targetL);
        float scaledRatio = mix(ratio, 0.35 + 0.65 * ratio, darkProtect);
        return clamp(target * scaledRatio, 0.0, 1.0);
      }
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      enableMuscleDisplacement
        ? `
      #include <color_fragment>
      ${
        allowCustomRecolor
          ? `
      if (uCoatRecolorOn > 0.5) {
        float cMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float cMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float isWhiteMarking = smoothstep(0.56, 0.74, cMin) * (1.0 - smoothstep(0.05, 0.14, cMax - cMin));
        vec3 recolored = eqRecolorLuminance(diffuseColor.rgb, uCoatTargetColor, uCoatBaseColor);
        diffuseColor.rgb = mix(diffuseColor.rgb, recolored, (1.0 - isWhiteMarking) * uCoatRecolorOn);
      }
      `
          : ''
      }
      float flankWeight = smoothstep(0.18, 0.85, abs(sin(vCoatUv.y * 6.2831853)));
      float sweatZoneGirth = exp(-pow((vCoatUv.x - 0.44) / 0.09, 2.0)) * flankWeight;
      float sweatZoneFlank = exp(-pow((vCoatUv.x - 0.22) / 0.08, 2.0)) * flankWeight;
      float sweatZoneShoulder = exp(-pow((vCoatUv.x - 0.58) / 0.08, 2.0)) + exp(-pow((vCoatUv.x - 0.74) / 0.08, 2.0)) * 0.7;
      float sweatStreakNoise = eqNoise(vec2(vCoatUv.x * 24.0, vCoatUv.y * 38.0));
      float localSweat = clamp((sweatZoneGirth * 0.95 + sweatZoneFlank * 0.85 + sweatZoneShoulder * 0.80) * uSweat * (0.65 + sweatStreakNoise * 0.55), 0.0, 1.0);
      float dampDarken = clamp(max(localSweat * 0.44, uWetness * 0.28), 0.0, 0.48);
      diffuseColor.rgb *= (1.0 - dampDarken);

      float latherMask = smoothstep(0.58, 0.95, uSweat) * (sweatZoneGirth + sweatZoneShoulder * 0.65);
      float foamPattern = smoothstep(0.75, 0.92, eqNoise(vec2(vCoatUv.x * 58.0, vCoatUv.y * 74.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.94, 0.90), clamp(latherMask * foamPattern * 0.42, 0.0, 0.36));

      float bellyAO = smoothstep(0.16, 0.48, abs(vCoatUv.y - 0.5));
      diffuseColor.rgb *= mix(0.88, 1.05, bellyAO);
      `
        : `
      #include <color_fragment>
      ${
        allowCustomRecolor
          ? `
      if (uCoatRecolorOn > 0.5) {
        float cMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float cMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float isWhiteMarking = smoothstep(0.56, 0.74, cMin) * (1.0 - smoothstep(0.05, 0.14, cMax - cMin));
        vec3 recolored = eqRecolorLuminance(diffuseColor.rgb, uCoatTargetColor, uCoatBaseColor);
        diffuseColor.rgb = mix(diffuseColor.rgb, recolored, (1.0 - isWhiteMarking) * uCoatRecolorOn);
      }
      `
          : ''
      }
      float limbSweatNoise = eqNoise(vec2(vCoatUv.x * 18.0, vCoatUv.y * 28.0));
      float partDamp = clamp(max(uSweat * 0.16 * (0.7 + limbSweatNoise * 0.4), uWetness * 0.26), 0.0, 0.34);
      diffuseColor.rgb *= (1.0 - partDamp);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      enableMuscleDisplacement
        ? `
      #include <roughnessmap_fragment>
      float sFlank = smoothstep(0.18, 0.85, abs(sin(vCoatUv.y * 6.2831853)));
      float sZone = clamp(
        (exp(-pow((vCoatUv.x - 0.44) / 0.10, 2.0)) * 0.95 +
         exp(-pow((vCoatUv.x - 0.22) / 0.08, 2.0)) * 0.85 +
         exp(-pow((vCoatUv.x - 0.60) / 0.10, 2.0)) * 0.88) * sFlank * uSweat,
        0.0,
        1.0
      );
      float wetOrSweat = clamp(max(uWetness * 0.85, sZone), 0.0, 1.0);
      roughnessFactor = mix(roughnessFactor, 0.15, wetOrSweat * 0.80);
      `
        : `
      #include <roughnessmap_fragment>
      float wetOrSweat = clamp(max(uWetness * 0.82, uSweat * 0.36), 0.0, 1.0);
      roughnessFactor = mix(roughnessFactor, 0.18, wetOrSweat * 0.72);
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float ndotv = saturate(dot(geometryNormal, geometryViewDir));
      float subsurfaceRim = pow(1.0 - ndotv, 3.2);
      float upwardBias = saturate(geometryNormal.y * 0.72 + 0.28);
      float hairGrain = eqNoise(vec2(vCoatUv.x * 190.0, vCoatUv.y * 380.0));
      float hairStrand = eqNoise(vec2(vCoatUv.x * 420.0, vCoatUv.y * 120.0));
      float anisoBand = pow(saturate(1.0 - abs(geometryNormal.y - 0.40) * 1.35), 2.1);
      float hairSheen = anisoBand * (0.62 + hairGrain * 0.48 + hairStrand * 0.24) * (1.0 - ndotv * 0.35);
      float wetGloss = max(uWetness * 0.82, uSweat * 0.68);
      outgoingLight += uRimColor * (
        subsurfaceRim * upwardBias * (0.036 + uEffort * 0.024 + wetGloss * 0.042)
        + hairSheen * (0.032 + wetGloss * 0.044)
      );
      #include <opaque_fragment>
      `
    );
  };

  return uniforms;
}

function applyDynamicSilkRecolorShader(
  mat: THREE.MeshPhysicalMaterial,
  basePrimaryHex: string,
  baseSecondaryHex?: string
): DynamicSilkShaderUniforms {
  const c1 = new THREE.Color(basePrimaryHex);
  const c2 = new THREE.Color(baseSecondaryHex || basePrimaryHex);
  const avgBase = c1.clone().lerp(c2, 0.35);
  const uniforms: DynamicSilkShaderUniforms = {
    uSilkRecolorOn: { value: 0 },
    uSilkTargetColor: { value: c1.clone() },
    uSilkBaseColor: { value: avgBase },
  };

  mat.customProgramCacheKey = () => 'jockey_silk_recolor_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSilkRecolorOn = uniforms.uSilkRecolorOn;
    shader.uniforms.uSilkTargetColor = uniforms.uSilkTargetColor;
    shader.uniforms.uSilkBaseColor = uniforms.uSilkBaseColor;

    shader.fragmentShader =
      `
      uniform float uSilkRecolorOn;
      uniform vec3 uSilkTargetColor;
      uniform vec3 uSilkBaseColor;
      vec3 jockeySilkRecolor(vec3 c, vec3 target, vec3 base) {
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float lb = max(dot(base, vec3(0.299, 0.587, 0.114)), 0.12);
        float ratio = clamp(l / lb, 0.22, 1.55);
        float targetL = dot(target, vec3(0.299, 0.587, 0.114));
        float darkProtect = 1.0 - smoothstep(0.02, 0.15, targetL);
        float scaledRatio = mix(ratio, 0.32 + 0.68 * ratio, darkProtect);
        return clamp(target * scaledRatio, 0.0, 1.0);
      }
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      if (uSilkRecolorOn > 0.5) {
        diffuseColor.rgb = mix(
          diffuseColor.rgb,
          jockeySilkRecolor(diffuseColor.rgb, uSilkTargetColor, uSilkBaseColor),
          uSilkRecolorOn
        );
      }
      `
    );
  };

  return uniforms;
}

/* ============================================================================
 * PART 1: HIGH-FIDELITY THOROUGHBRED ANATOMY (Unified Skinned Body+Neck + LOD)
 * ============================================================================ */

function createUnifiedBodyNeckCurve(isArabian: boolean): THREE.CatmullRomCurve3 {
  const crestLift = isArabian ? 0.068 : 0.034;
  return new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.92, isArabian ? 0.118 : 0.098, 0),
      new THREE.Vector3(-0.58, isArabian ? 0.062 : 0.048, 0),
      new THREE.Vector3(-0.20, 0.004, 0),
      new THREE.Vector3(0.18, -0.014, 0),
      new THREE.Vector3(0.50, 0.016, 0),
      new THREE.Vector3(0.67, 0.132 + crestLift * 0.25, 0),
      new THREE.Vector3(0.98, 0.382 + crestLift, 0),
      new THREE.Vector3(1.24, 0.572 + crestLift * 0.38, 0),
      new THREE.Vector3(1.37, 0.665, 0),
    ],
    false,
    'centripetal',
    0.5
  );
}

function sampleUnifiedBodyNeckCrossSection(
  t: number,
  cosT: number,
  sinT: number,
  isArabian: boolean
): { dorsal: number; lateral: number; axial: number } {
  // t = 0.00..0.62: tail-head -> croup -> loin -> heart-girth -> shoulder/forechest
  // t = 0.62..1.00: seamless neck base -> arched crest -> delicate throatlatch -> poll
  const trunkEnd = 0.62;
  const uTrunk = Math.min(1, t / trunkEnd);
  const uNeck = Math.max(0, (t - trunkEnd) / (1 - trunkEnd));
  const neckMix = smoothstep01((t - 0.55) / 0.14);

  const rearCap = Math.pow(smoothstep01(t / 0.105), 0.52);
  const pollCap = Math.pow(smoothstep01((1 - t) / 0.025), 0.58);

  const trunkRy =
    (0.020 +
      (0.284 +
        0.066 * smoothstep01((uTrunk - 0.30) / 0.38) -
        0.022 * gaussBump(uTrunk, 0.32, 0.11) -
        0.012) *
        rearCap) *
    (1 - smoothstep01((uTrunk - 0.86) / 0.16) * 0.13);
  const trunkRz =
    0.018 +
    (0.200 +
      0.030 * gaussBump(uTrunk, 0.58, 0.22) -
      0.018 * gaussBump(uTrunk, 0.34, 0.11) -
      0.010) *
      rearCap;

  const neckArch = isArabian ? Math.sin(uNeck * Math.PI) * 0.028 : Math.sin(uNeck * Math.PI) * 0.018;
  const neckFlare = Math.pow(smoothstep01(1 - uNeck / 0.38), 1.28) * 0.046;
  const neckRy = (0.246 + neckFlare - uNeck * 0.150 + neckArch) * (0.18 + 0.82 * pollCap);
  const neckRz = (0.150 + neckFlare * 0.68 - uNeck * 0.086) * (0.20 + 0.80 * pollCap);

  let ry = THREE.MathUtils.lerp(trunkRy, neckRy, neckMix);
  let rz = THREE.MathUtils.lerp(trunkRz, neckRz, neckMix);
  if (isArabian) {
    ry *= 0.96;
    rz *= 0.94;
  }

  // Trunk muscular topography (prominent withers, deep heart-girth, sleek flank tuck, rounded croup, athletic chest)
  const dorsalMask = Math.pow(Math.max(0, cosT), 1.35);
  const ventralMask = Math.pow(Math.max(0, -cosT), 1.25);
  const trunkMask = 1 - smoothstep01((t - 0.58) / 0.10);

  const bellyTuck = ventralMask * 0.094 * gaussBump(uTrunk, 0.34, 0.16) * trunkMask;
  const brisketLift = ventralMask * 0.026 * gaussBump(uTrunk, 0.74, 0.12) * trunkMask;
  const withersPeak = dorsalMask * 0.092 * gaussBump(t, 0.51, 0.078);
  const saddleDip = -dorsalMask * 0.015 * gaussBump(t, 0.37, 0.068);
  const croupCrown = dorsalMask * 0.026 * gaussBump(t, 0.14, 0.110);

  // Athletic Thoroughbred pectoral chest with clean V-cleft (never a round hanging balloon)
  const breastProjection =
    Math.pow(Math.max(0, -cosT + 0.14), 1.22) * 0.068 * gaussBump(t, 0.60, 0.105);
  const pectoralCleft =
    -0.025 *
    gaussBump(t, 0.61, 0.065) *
    Math.max(0, 1 - Math.abs(sinT) / 0.34) *
    Math.max(0, 0.35 - cosT);

  const latFactor = Math.pow(Math.abs(sinT), 1.28);
  const shoulderSling =
    latFactor * 0.076 * gaussBump(t, 0.53, 0.088) * (0.46 + 0.54 * (1 - Math.abs(cosT + 0.05)));
  const hipGlute =
    latFactor * 0.076 * gaussBump(t, 0.12, 0.086) * (0.46 + 0.54 * (1 - Math.abs(cosT - 0.12)));
  const flankHollow = -latFactor * 0.012 * gaussBump(t, 0.24, 0.055);
  const tailCleft =
    -0.018 *
    gaussBump(t, 0.048, 0.042) *
    Math.max(0, 1 - Math.abs(sinT) / 0.36) *
    Math.max(0, 0.6 - Math.abs(cosT - 0.2));

  // Neck sculpting: sleek arched crest, jugular furrow, clean throatlatch
  const crestNarrow =
    neckMix > 0.02 && cosT > 0 ? 1.0 - neckMix * Math.pow(cosT, 1.35) * 0.46 : 1.0;
  const sideTapering =
    (cosT < 0 ? 0.83 - (-cosT) * 0.06 : 0.96 - Math.max(0, cosT - 0.52) * 0.24) *
    (1 - neckMix * 0.04);
  const jugularFurrow =
    -0.015 *
    smoothWindow(t, 0.65, 0.95) *
    gaussBump(cosT, -0.32, 0.24) *
    smoothstep01((Math.abs(sinT) - 0.45) / 0.35);
  const throatHollow =
    -0.022 * smoothWindow(t, 0.87, 0.995) * Math.pow(Math.max(0, -cosT - 0.35) / 0.65, 1.2);
  const windpipeRidge =
    0.009 * smoothWindow(t, 0.67, 0.95) * Math.pow(Math.max(0, -cosT - 0.72) / 0.28, 1.4);

  const dorsal =
    cosT * ry +
    bellyTuck +
    brisketLift +
    withersPeak +
    saddleDip +
    croupCrown -
    breastProjection * 0.48 +
    throatHollow -
    windpipeRidge;
  const lateral =
    sinT *
    (rz * sideTapering * crestNarrow + shoulderSling + hipGlute + flankHollow + jugularFurrow);
  const axial = tailCleft + pectoralCleft + breastProjection * 0.46;

  return { dorsal, lateral, axial };
}

function attachHorseBodySkinWeights(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const skinIndices = new Uint16Array(pos.count * 4);
  const skinWeights = new Float32Array(pos.count * 4);

  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    // Bones: 0=rootBone (croup/pelvis), 1=chestBone (barrel/withers), 2=neckBaseBone, 3=neckPollBone
    let b0 = 0;
    let w0 = 1;
    let b1 = 0;
    let w1 = 0;

    if (u < 0.20) {
      const m = smoothstep01((u - 0.05) / 0.15);
      b0 = 0;
      b1 = 1;
      w0 = 1 - m;
      w1 = m;
    } else if (u < 0.52) {
      b0 = 1;
      b1 = 2;
      w0 = 1;
      w1 = 0;
    } else if (u < 0.66) {
      const m = smoothstep01((u - 0.52) / 0.14);
      b0 = 1;
      b1 = 2;
      w0 = 1 - m;
      w1 = m;
    } else if (u < 0.88) {
      const m = smoothstep01((u - 0.78) / 0.10) * 0.22;
      b0 = 2;
      b1 = 3;
      w0 = 1 - m;
      w1 = m;
    } else {
      const m = 0.22 + smoothstep01((u - 0.88) / 0.12) * 0.78;
      b0 = 2;
      b1 = 3;
      w0 = 1 - m;
      w1 = m;
    }

    const wSum = w0 + w1 || 1;
    const base = i * 4;
    skinIndices[base] = Math.max(0, Math.min(3, b0));
    skinIndices[base + 1] = Math.max(0, Math.min(3, b1));
    skinWeights[base] = w0 / wSum;
    skinWeights[base + 1] = w1 / wSum;
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  return geo;
}

function createUnifiedBodyNeckGeometry(
  isArabian: boolean,
  tubularSeg = 72,
  radialSeg = 42
): THREE.BufferGeometry {
  const spineCurve = createUnifiedBodyNeckCurve(isArabian);
  const geo = buildSculptedTubeGeometry(
    spineCurve,
    tubularSeg,
    radialSeg,
    (t, _theta, cosT, sinT) => {
      const s = sampleUnifiedBodyNeckCrossSection(t, cosT, sinT, isArabian);
      return {
        dorsal: s.dorsal,
        lateral: s.lateral,
        axial: s.axial,
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    true
  );
  return attachHorseBodySkinWeights(geo);
}

function createContouredSaddleClothGeometry(isArabian: boolean): THREE.BufferGeometry {
  const segX = 18;
  const segArc = 22;
  const spineCurve = createUnifiedBodyNeckCurve(isArabian);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const right = new THREE.Vector3(0, 0, 1);
  const dorsal = new THREE.Vector3();

  for (let ix = 0; ix <= segX; ix++) {
    const tx = ix / segX;
    const bodyT = 0.34 + tx * 0.135;
    spineCurve.getPointAt(bodyT, pt);
    spineCurve.getTangentAt(bodyT, tan).normalize();
    dorsal.crossVectors(right, tan).normalize();

    const cornerCurve = Math.sin(tx * Math.PI);
    const arcSpan = Math.PI * (0.52 + cornerCurve * 0.08);

    for (let ia = 0; ia <= segArc; ia++) {
      const ta = ia / segArc;
      const theta = (ta - 0.5) * arcSpan;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const s = sampleUnifiedBodyNeckCrossSection(bodyT, cosT, sinT, isArabian);
      const lift = 0.0125;
      positions.push(
        pt.x + dorsal.x * (s.dorsal + cosT * lift) + tan.x * s.axial,
        pt.y + dorsal.y * (s.dorsal + cosT * lift) + tan.y * s.axial,
        pt.z + s.lateral + sinT * lift
      );
      uvs.push(ta, 1 - tx);
    }
  }

  for (let ix = 0; ix < segX; ix++) {
    for (let ia = 0; ia < segArc; ia++) {
      const a = ix * (segArc + 1) + ia;
      const b = (ix + 1) * (segArc + 1) + ia;
      const c = (ix + 1) * (segArc + 1) + (ia + 1);
      const d = ix * (segArc + 1) + (ia + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedSaddleGeometry(): THREE.BufferGeometry {
  const saddleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.018, 0),
    new THREE.Vector3(-0.07, -0.016, 0),
    new THREE.Vector3(0.06, -0.015, 0),
    new THREE.Vector3(0.18, 0.022, 0),
  ]);
  return buildSculptedTubeGeometry(saddleCurve, 18, 18, (t, _theta, cosT, sinT) => {
    const width = 0.130 + Math.sin(t * Math.PI * 0.84) * 0.022 - smoothstep01((t - 0.72) / 0.28) * 0.048;
    const thick = 0.025 * Math.sin(Math.max(0.08, Math.min(0.92, t)) * Math.PI);
    const archDrop = -Math.pow(Math.abs(sinT), 1.55) * 0.038;
    return {
      dorsal: cosT * thick + archDrop,
      lateral: sinT * width,
      uOverride: t,
    };
  });
}

function createSaddleFlapGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.056, 0.064);
  shape.quadraticCurveTo(0.068, 0.070, 0.096, -0.014);
  shape.quadraticCurveTo(0.088, -0.118, 0.014, -0.130);
  shape.quadraticCurveTo(-0.062, -0.116, -0.056, 0.064);
  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: 0.008,
    curveSegments: 8,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Reference crest curve in neckPivot-local space for mane curtain & flowing strand anchors,
 * aligned 1:1 with the unified SkinnedMesh neck spline (t = 0.68..1.00).
 */
function createNeckCenterCurve(isArabian: boolean): THREE.CatmullRomCurve3 {
  const crestLift = isArabian ? 0.062 : 0.028;
  return new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.14, -0.087, 0),
      new THREE.Vector3(0.02, 0.023 + crestLift * 0.25, 0),
      new THREE.Vector3(0.34, 0.270 + crestLift, 0),
      new THREE.Vector3(0.61, 0.463 + crestLift * 0.40, 0),
      new THREE.Vector3(0.75, 0.560, 0),
    ],
    false,
    'centripetal',
    0.5
  );
}

function sampleNeckCrestPoint(
  t: number,
  neckCurve: THREE.CatmullRomCurve3,
  isArabian: boolean
): { x: number; y: number; ry: number } {
  const pt = neckCurve.getPointAt(t);
  const tan = neckCurve.getTangentAt(t).normalize();
  const upX = -tan.y;
  const upY = tan.x;
  const baseFlare = Math.pow(smoothstep01(1 - t / 0.38), 1.3) * 0.044;
  const crestArch = isArabian ? Math.sin(t * Math.PI) * 0.020 : Math.sin(t * Math.PI) * 0.011;
  const ry = (0.242 + baseFlare - t * 0.148 + crestArch) * (isArabian ? 0.96 : 1.0);
  return {
    x: pt.x + upX * ry,
    y: pt.y + upY * ry,
    ry,
  };
}

/**
 * Natural volumetric hair plume using CatmullRomCurve3 + TubeGeometry so mane & tail
 * drape softly along the neck crest rather than poking out rigidly.
 */
function createCurvedTubeHairLockGeometry(
  length: number,
  baseRadius: number,
  midRadius: number,
  drapeZ: number,
  sweepX: number,
  zSquash = 0.58
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-sweepX * 0.22, -length * 0.32, drapeZ * 0.52),
      new THREE.Vector3(-sweepX * 0.62, -length * 0.68, drapeZ * 0.90),
      new THREE.Vector3(-sweepX, -length, drapeZ),
    ],
    false,
    'centripetal',
    0.5
  );
  return buildSculptedTubeGeometry(curve, 9, 10, (t, theta, cosT, sinT) => {
    const r =
      t < 0.24
        ? THREE.MathUtils.lerp(baseRadius, midRadius, smoothstep01(t / 0.24))
        : midRadius * (1 - Math.pow((t - 0.24) / 0.76, 1.25) * 0.95);
    const flute = 1 + Math.sin(theta * 3 + t * 2.5) * 0.08 * Math.sin(t * Math.PI);
    return {
      dorsal: cosT * r * flute,
      lateral: sinT * r * zSquash * flute,
      uOverride: t,
    };
  });
}

/**
 * Continuous sleek mane drape hugging the right side of the neck crest without jagged spikes.
 */
function createContinuousManeCurtainGeometry(isArabian: boolean): THREE.BufferGeometry {
  const neckCurve = createNeckCenterCurve(isArabian);
  const segLen = 38;
  const segDrop = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segLen; i++) {
    const uLen = i / segLen;
    const t = 0.04 + uLen * 0.90;
    const crest = sampleNeckCrestPoint(t, neckCurve, isArabian);
    const endTaper = Math.sin(Math.pow(uLen, 0.80) * Math.PI);
    const waveMod = 1 + Math.sin(uLen * Math.PI * 6.5) * 0.05;
    const dropLen = (0.075 + endTaper * (isArabian ? 0.145 : 0.125)) * waveMod;
    const drapeZ = 0.022 + endTaper * 0.036;
    const sweepX = 0.016 + endTaper * 0.028;

    for (let j = 0; j <= segDrop; j++) {
      const f = j / segDrop;
      const archZ = Math.sin(f * Math.PI * 0.65) * 0.014 + f * drapeZ;
      const px = crest.x - sweepX * f * f;
      const py = crest.y + (1 - f) * 0.0055 - dropLen * Math.pow(f, 0.92);
      const pz = 0.004 + archZ;
      positions.push(px, py, pz);
      uvs.push(f, uLen * 2.8);
    }
  }

  for (let i = 0; i < segLen; i++) {
    for (let j = 0; j < segDrop; j++) {
      const a = i * (segDrop + 1) + j;
      const b = (i + 1) * (segDrop + 1) + j;
      const c = (i + 1) * (segDrop + 1) + (j + 1);
      const d = i * (segDrop + 1) + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createEquineHeadCurve(isArabian: boolean): THREE.CatmullRomCurve3 {
  const dip = isArabian ? -0.022 : -0.005;
  return new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.025, 0.036, 0),
      new THREE.Vector3(0.078, -0.038, 0),
      new THREE.Vector3(0.215, -0.152 + dip, 0),
      new THREE.Vector3(0.342, -0.258 + dip * 0.4, 0),
      new THREE.Vector3(0.428, -0.332, 0),
    ],
    false,
    'centripetal',
    0.5
  );
}

function sampleEquineHeadCrossSection(
  t: number,
  cosT: number,
  sinT: number
): { dorsal: number; lateral: number } {
  const rearDome = Math.sqrt(Math.max(0.015, 1 - Math.pow(smoothstep01((0.06 - t) / 0.06), 2)));
  const pollCap = smoothstep01(t / 0.14);
  const muzzleCap = Math.sqrt(Math.max(0.025, 1 - Math.pow(smoothstep01((t - 0.935) / 0.065), 2)));

  let ry = (0.072 + (0.152 - 0.072) * pollCap) * rearDome;
  let rz = (0.056 + (0.118 - 0.056) * pollCap) * rearDome;

  // Taper along nasal bridge to a squared, expressive Thoroughbred muzzle (never a pointy cone)
  const bridgeTaper = smoothstep01((t - 0.24) / 0.56);
  ry = ry * (1 - bridgeTaper * 0.49) + gaussBump(t, 0.24, 0.08) * 0.016;
  rz = rz * (1 - bridgeTaper * 0.44) + gaussBump(t, 0.23, 0.08) * 0.012;

  // Squared muzzle fullness before final lip round-off
  const muzzleFlare = gaussBump(t, 0.87, 0.078) * 0.015;
  ry = (ry + muzzleFlare) * muzzleCap;
  rz = (rz + muzzleFlare * 0.88) * muzzleCap;

  const dorsalBlend = smoothstep01((cosT - 0.08) / 0.52);
  const bridgeNarrow = rz * (1 - dorsalBlend * 0.32);

  const browArch = Math.max(0, cosT) * 0.018 * gaussBump(t, 0.26, 0.070);
  const masseterJaw =
    Math.pow(Math.max(0, -cosT - 0.18), 1.08) * 0.056 * gaussBump(t, 0.26, 0.095);
  const intermandibularHollow =
    -0.014 *
    Math.max(0, -cosT - 0.60) *
    gaussBump(t, 0.45, 0.14) *
    Math.max(0, 1 - Math.abs(sinT) / 0.35);
  const chinGroove =
    -Math.max(0, -cosT - 0.42) * 0.016 * gaussBump(t, 0.78, 0.06);
  const zygomaticRidge =
    gaussBump(cosT, 0.04, 0.20) *
    smoothstep01((Math.abs(sinT) - 0.62) / 0.30) *
    0.016 *
    gaussBump(t, 0.38, 0.10);
  const cheekHollow =
    -gaussBump(cosT, 0.0, 0.28) * 0.012 * gaussBump(t, 0.55, 0.10);
  const orbitalIndent =
    -0.024 *
    gaussBump(t, 0.27, 0.055) *
    gaussBump(cosT, 0.24, 0.20) *
    smoothstep01((Math.abs(sinT) - 0.54) / 0.30);
  const nostrilWing =
    0.017 *
    gaussBump(t, 0.845, 0.052) *
    gaussBump(cosT, 0.20, 0.26) *
    smoothstep01((Math.abs(sinT) - 0.46) / 0.35);
  const nostrilCav =
    -0.012 *
    gaussBump(t, 0.86, 0.026) *
    gaussBump(cosT, 0.14, 0.14) *
    smoothstep01((Math.abs(sinT) - 0.64) / 0.22);

  return {
    dorsal: cosT * (ry + browArch) - masseterJaw - chinGroove + intermandibularHollow,
    lateral:
      sinT *
      (bridgeNarrow +
        cheekHollow +
        zygomaticRidge +
        orbitalIndent +
        nostrilWing +
        nostrilCav),
  };
}

/**
 * Chiseled Thoroughbred equine skull sculpted over a CatmullRomCurve3 cranial axis:
 * crisp wedge taper from deep jowl & forehead down to a refined muzzle with recessed lateral eye orbits.
 */
function createEquineHeadGeometry(
  isArabian: boolean,
  tubularSeg = 48,
  radialSeg = 38
): THREE.BufferGeometry {
  const headCurve = createEquineHeadCurve(isArabian);

  return buildSculptedTubeGeometry(
    headCurve,
    tubularSeg,
    radialSeg,
    (t, _theta, cosT, sinT) => {
      const s = sampleEquineHeadCrossSection(t, cosT, sinT);
      return {
        dorsal: s.dorsal,
        lateral: s.lateral,
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    true
  );
}

function createEquineEarGeometry(outer = true): THREE.BufferGeometry {
  const height = outer ? 0.122 : 0.088;
  const earCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.008, height * 0.45, -0.002),
      new THREE.Vector3(0.012, height * 0.82, -0.008),
      new THREE.Vector3(0.007, height, -0.014),
    ],
    false,
    'centripetal',
    0.5
  );

  return buildSculptedTubeGeometry(
    earCurve,
    12,
    outer ? 12 : 8,
    (t, _theta, cosT, sinT) => {
      const w =
        Math.sin(Math.pow(t, 0.52) * Math.PI) * (outer ? 0.027 : 0.016) +
        (1 - t) * 0.010;
      const depth = w * 0.64;
      const pinnaPinch = sinT > 0 ? sinT * depth * 0.24 : sinT * depth;
      return {
        dorsal: cosT * w,
        lateral: pinnaPinch,
        uOverride: t,
      };
    },
    new THREE.Vector3(-1, 0, 0)
  );
}

/**
 * Hindquarter -> Stifle -> Gaskin -> Angular Point of Hock built smoothly
 * with a spherical hip cap centered at (0,0,0) so full gallop flexion stays flush inside the croup.
 */
function createBentHindThighGaskinGeometry(
  tubularSeg = 34,
  radialSeg = 26
): {
  geo: THREE.BufferGeometry;
  hockX: number;
  hockY: number;
} {
  const totalY = 0.640;
  const stifleX = 0.092;
  const hockX = -0.110;

  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.004, 0.042, 0),
      new THREE.Vector3(stifleX * 0.64, -totalY * 0.20, 0),
      new THREE.Vector3(stifleX, -totalY * 0.38, 0),
      new THREE.Vector3(-0.010, -totalY * 0.69, 0),
      new THREE.Vector3(hockX, -totalY, 0),
    ],
    false,
    'centripetal',
    0.5
  );

  const geo = buildSculptedTubeGeometry(
    curve,
    tubularSeg,
    radialSeg,
    (t, _theta, cosT, sinT) => {
      const topDome = 0.50 + 0.50 * Math.sin(smoothstep01(t / 0.22) * Math.PI * 0.5);
      const upperBlend = smoothstep01((t - 0.12) / 0.34);
      const lowerBlend = smoothstep01((t - 0.38) / 0.62);
      const thighBelly = gaussBump(t, 0.25, 0.15) * 0.026;
      const gaskinBulge = Math.sin(lowerBlend * Math.PI) * 0.026;
      const latFactor = Math.pow(Math.abs(sinT), 1.25);

      const femoralGroove =
        -0.006 * smoothWindow(t, 0.20, 0.48) * gaussBump(cosT, -0.08, 0.24) * latFactor;
      const stifleSmooth =
        cosT > 0.35 ? 0.012 * gaussBump(t, 0.36, 0.09) * ((cosT - 0.35) / 0.65) : 0;

      // Muscular upper thigh emerging flush from croup pocket
      const socketLatBlend = 0.76 + 0.24 * smoothstep01((t - 0.04) / 0.28);

      const baseRx =
        THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.172, 0.132, upperBlend),
          0.049,
          lowerBlend
        ) +
        thighBelly * 0.74 +
        gaskinBulge +
        stifleSmooth;
      const baseRz =
        (THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.080, 0.064, upperBlend),
          0.039,
          lowerBlend
        ) +
          thighBelly * 0.24 * latFactor +
          femoralGroove * (1 - lowerBlend * 0.85)) *
        socketLatBlend;

      const rx = baseRx * topDome;
      const rz = baseRz * topDome;

      const achillesPinch =
        cosT < -0.30 ? -0.015 * smoothstep01((t - 0.48) / 0.46) * ((-cosT - 0.30) / 0.70) : 0;

      return {
        dorsal: cosT * rx + achillesPinch,
        lateral: sinT * rz,
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    true
  );

  return { geo, hockX, hockY: -totalY };
}

/**
 * Sloped Thoroughbred Scapula / Triceps ("omuz") -> Olecranon Elbow -> Forearm -> Carpus (total drop 0.613m).
 */
function createSlopedForearmGeometry(
  tubularSeg = 30,
  radialSeg = 24
): {
  geo: THREE.BufferGeometry;
  kneeX: number;
  kneeY: number;
} {
  const totalY = 0.613;
  const elbowX = -0.046;
  const kneeX = 0.010;

  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.006, 0.042, 0),
      new THREE.Vector3(elbowX * 0.72, -totalY * 0.20, 0),
      new THREE.Vector3(elbowX, -totalY * 0.34, 0),
      new THREE.Vector3(-0.016, -totalY * 0.66, 0),
      new THREE.Vector3(kneeX, -totalY, 0),
    ],
    false,
    'centripetal',
    0.5
  );

  const geo = buildSculptedTubeGeometry(
    curve,
    tubularSeg,
    radialSeg,
    (t, _theta, cosT, sinT) => {
      const topDome = 0.52 + 0.48 * Math.sin(smoothstep01(t / 0.22) * Math.PI * 0.5);
      const upperBlend = smoothstep01((t - 0.12) / 0.32);
      const lowerBlend = smoothstep01((t - 0.32) / 0.68);
      const tricepsSwell = gaussBump(t, 0.24, 0.15) * 0.022;
      const forearmMuscle = Math.sin(lowerBlend * Math.PI) * 0.022;
      const latFactor = Math.pow(Math.abs(sinT), 1.25);

      const deltoidGroove =
        -0.005 * smoothWindow(t, 0.18, 0.42) * gaussBump(cosT, 0.12, 0.24) * latFactor;
      const olecranonPoint =
        cosT < -0.52 ? 0.010 * gaussBump(t, 0.34, 0.07) * ((-cosT - 0.52) / 0.48) : 0;
      const socketLatBlend = 0.84 + 0.16 * smoothstep01((t - 0.06) / 0.24);

      const baseRx =
        THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.162, 0.122, upperBlend),
          0.048,
          lowerBlend
        ) +
        tricepsSwell * 0.72 +
        forearmMuscle +
        olecranonPoint;
      const baseRz =
        (THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(0.084, 0.066, upperBlend),
          0.039,
          lowerBlend
        ) +
          tricepsSwell * 0.24 * latFactor +
          deltoidGroove * (1 - lowerBlend * 0.85)) *
        socketLatBlend;

      return {
        dorsal: cosT * baseRx * topDome,
        lateral: sinT * baseRz * topDome,
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    true
  );

  return { geo, kneeX, kneeY: -totalY };
}

function createCarpusJointGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.040, 16, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 1.04;
    const y = pos.getY(i) * 1.16;
    const z = pos.getZ(i) * 0.82;
    if (x > 0.011) x = 0.011 + (x - 0.011) * 0.30;
    if (x < -0.015) x -= 0.007;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createHockJointGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.042, 16, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 1.15;
    let y = pos.getY(i) * 1.24;
    const z = pos.getZ(i) * 0.76;
    if (x < -0.009) {
      x -= 0.020;
      y += 0.012;
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createFetlockJointGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.039, 14, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 1.08;
    const y = pos.getY(i) * 0.96;
    const z = pos.getZ(i) * 0.84;
    if (x < -0.010) x -= 0.010;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createAnatomicalLimbSegment(
  topRx: number,
  topRz: number,
  midRx: number,
  midRz: number,
  botRx: number,
  botRz: number,
  length: number,
  hasTendonGroove = false,
  slices = 12,
  radSeg = 14,
  withTangents = false
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -length * 0.5, 0),
      new THREE.Vector3(0, -length, 0),
    ],
    false,
    'centripetal',
    0.5
  );

  return buildSculptedTubeGeometry(
    curve,
    slices,
    radSeg,
    (t, _theta, cosT, sinT) => {
      const u1 = smoothstep01(t / 0.5);
      const u2 = smoothstep01((t - 0.5) / 0.5);
      const rx =
        t < 0.5
          ? THREE.MathUtils.lerp(topRx, midRx, u1)
          : THREE.MathUtils.lerp(midRx, botRx, u2);
      const rz =
        t < 0.5
          ? THREE.MathUtils.lerp(topRz, midRz, u1)
          : THREE.MathUtils.lerp(midRz, botRz, u2);

      const tendonChord =
        hasTendonGroove && cosT < -0.58 && t > 0.14 && t < 0.88 ? -0.0062 * Math.sin(t * Math.PI) : 0;
      const suspensoryGroove =
        hasTendonGroove && cosT < -0.15 && cosT > -0.58 && Math.abs(sinT) > 0.55 && t > 0.16 && t < 0.85
          ? -0.0040
          : 0;

      return {
        dorsal: cosT * rx + tendonChord,
        lateral: sinT * (rz + suspensoryGroove),
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    withTangents
  );
}

function createHoofGeometry(): THREE.BufferGeometry {
  const totalH = 0.090;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.008, 0, 0),
    new THREE.Vector3(0.024, -totalH * 0.5, 0),
    new THREE.Vector3(0.040, -totalH, 0),
  ]);
  return buildSculptedTubeGeometry(curve, 10, 22, (t, _theta, cosT, sinT) => {
    const rx = THREE.MathUtils.lerp(0.045, 0.074, Math.pow(t, 0.85));
    const rz = THREE.MathUtils.lerp(0.038, 0.058, Math.pow(t, 0.90));
    const toeSlope = cosT > 0.45 ? Math.pow(t, 0.9) * 0.008 * ((cosT - 0.45) / 0.55) : 0;
    const heelCleft = cosT < -0.55 && Math.abs(sinT) < 0.35 ? 0.006 * (1 - Math.abs(sinT) / 0.35) : 0;
    return {
      dorsal: cosT * rx + heelCleft + toeSlope,
      lateral: sinT * rz,
      uOverride: t,
    };
  });
}

function createHoofSoleGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(0.060, 20);
  geo.rotateX(Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * 1.20;
    const z = pos.getZ(i) * 0.94;
    const r = Math.hypot(x, z) / 0.064;
    const frogRidge = x < 0.015 && Math.abs(z) < 0.016 ? -0.004 * (1 - Math.abs(z) / 0.016) : 0;
    const y = Math.max(0, 1 - r * r) * 0.009 + frogRidge;
    pos.setXYZ(i, x + 0.038, y - 0.086, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Volumetric multi-curve tail plume + broad feathered double-sided ribbons
 * so tail arcs and cascades organically with horsehair volume (never a rigid cone stick).
 */
function createTailStrandTubeGeometry(
  len: number,
  baseR: number,
  midR: number,
  archBack: number
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-archBack * 0.55, -len * 0.24, 0.008),
      new THREE.Vector3(-archBack * 0.92, -len * 0.58, -0.006),
      new THREE.Vector3(-archBack * 0.84, -len, 0.003),
    ],
    false,
    'centripetal',
    0.5
  );
  return buildSculptedTubeGeometry(curve, 14, 12, (t, theta, cosT, sinT) => {
    const r =
      t < 0.28
        ? THREE.MathUtils.lerp(baseR, midR, smoothstep01(t / 0.28))
        : midR * (1 - Math.pow((t - 0.28) / 0.72, 1.32) * 0.88);
    const wave = 1 + Math.sin(theta * 4 + t * 2.4) * 0.07 * Math.sin(t * Math.PI);
    return {
      dorsal: cosT * r * wave,
      lateral: sinT * r * 1.28 * wave,
      uOverride: t,
    };
  });
}

function createTailFeatherRibbonGeometry(len: number, width: number, archBack: number): THREE.BufferGeometry {
  const segL = 14;
  const segW = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segL; i++) {
    const u = i / segL;
    const cx = -archBack * Math.sin(u * Math.PI * 0.68);
    const cy = -len * u;
    const wProfile = Math.sin(Math.pow(u, 0.60) * Math.PI) * width + (1 - u) * (width * 0.34);
    for (let j = 0; j <= segW; j++) {
      const v = j / segW;
      const lat = (v - 0.5) * 2 * wProfile;
      const cup = Math.cos((v - 0.5) * Math.PI) * 0.016 * Math.sin(u * Math.PI);
      positions.push(cx - cup, cy, lat);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < segL; i++) {
    for (let j = 0; j < segW; j++) {
      const a = i * (segW + 1) + j;
      const b = (i + 1) * (segW + 1) + j;
      const c = (i + 1) * (segW + 1) + (j + 1);
      const d = i * (segW + 1) + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ============================================================================
 * PART 2: ARTICULATED PRO JOCKEY + DYNAMIC TACK CURVES
 * ============================================================================ */

function createLoftedCurveLimb(
  curve: THREE.CatmullRomCurve3,
  radiusAt: (t: number) => { rx: number; rz: number },
  slices = 14,
  radSeg = 14,
  withTangents = false
): THREE.BufferGeometry {
  return buildSculptedTubeGeometry(
    curve,
    slices,
    radSeg,
    (t, _theta, cosT, sinT) => {
      const { rx, rz } = radiusAt(t);
      return {
        dorsal: cosT * rx,
        lateral: sinT * rz,
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    withTangents
  );
}

function createRealisticJockeyTorsoGeometry(): THREE.BufferGeometry {
  const torsoCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.056, 0),
    new THREE.Vector3(0.008, 0.036, 0),
    new THREE.Vector3(0.022, 0.16, 0),
    new THREE.Vector3(0.030, 0.31, 0),
    new THREE.Vector3(0.024, 0.46, 0),
  ]);
  return buildSculptedTubeGeometry(
    torsoCurve,
    26,
    24,
    (t, _theta, cosT, sinT) => {
      const hemTuck = smoothstep01(t / 0.14);
      const neckTaper = smoothstep01((t - 0.78) / 0.22);
      const chestCurve = gaussBump(t, 0.62, 0.24);

      const rx =
        (0.064 + 0.024 * hemTuck + 0.026 * chestCurve) *
        (1 - neckTaper * 0.46);
      const rz =
        (0.088 + 0.028 * hemTuck + 0.056 * chestCurve) *
        (1 - neckTaper * 0.56);

      const backProtector =
        Math.pow(Math.max(0, -cosT), 1.3) * gaussBump(t, 0.52, 0.22) * 0.010;
      const chestPec =
        Math.pow(Math.max(0, cosT), 1.3) * gaussBump(t, 0.64, 0.18) * 0.012;
      const shoulderSwell =
        Math.pow(Math.abs(sinT), 1.35) * gaussBump(t, 0.72, 0.12) * 0.014;

      return {
        dorsal: cosT * rx + chestPec - backProtector,
        lateral: sinT * (rz + shoulderSwell),
        uOverride: t,
      };
    },
    new THREE.Vector3(0, 0, 1),
    true
  );
}

function createArticulatedHumanLimb(
  topRx: number,
  topRz: number,
  midRx: number,
  midRz: number,
  botRx: number,
  botRz: number,
  length: number,
  slices = 12,
  radSeg = 14,
  withTangents = false
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, -length * 0.5, 0),
    new THREE.Vector3(0, -length, 0),
  ]);
  return createLoftedCurveLimb(
    curve,
    (t) => {
      if (t < 0.48) {
        const u = t / 0.48;
        return {
          rx: THREE.MathUtils.lerp(topRx, midRx, u),
          rz: THREE.MathUtils.lerp(topRz, midRz, u),
        };
      }
      const u = (t - 0.48) / 0.52;
      return {
        rx: THREE.MathUtils.lerp(midRx, botRx, u),
        rz: THREE.MathUtils.lerp(midRz, botRz, u),
      };
    },
    slices,
    radSeg,
    withTangents
  );
}

function createRealisticJockeyHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.086, 26, 22);
  const pos = geo.attributes.position;
  const uvs = geo.attributes.uv;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.x *= 1.06;
    v.y *= 1.15;
    v.z *= 0.87;

    if (v.y < -0.012) {
      const jawFrac = Math.min(1, (-0.012 - v.y) / 0.088);
      v.z *= 1 - jawFrac * 0.28;
      if (v.x > 0) {
        v.x += jawFrac * 0.014;
      } else {
        v.x *= 1 - jawFrac * 0.18;
      }
    }

    if (v.x > 0.042) {
      if (v.y > 0.016 && v.y < 0.036 && Math.abs(v.z) < 0.056) {
        const browW = (1 - Math.abs(v.y - 0.025) / 0.012) * (1 - Math.abs(v.z) / 0.058);
        v.x += Math.max(0, browW) * 0.006;
      }
      if (v.y > -0.004 && v.y < 0.020 && Math.abs(v.z) > 0.015 && Math.abs(v.z) < 0.050) {
        const orbW =
          (1 - Math.abs(v.y - 0.008) / 0.012) * (1 - Math.abs(Math.abs(v.z) - 0.032) / 0.018);
        v.x -= Math.max(0, orbW) * 0.006;
      }
      if (v.y > -0.024 && v.y < 0.002 && Math.abs(v.z) > 0.030 && Math.abs(v.z) < 0.062) {
        const cheekW =
          (1 - Math.abs(v.y + 0.010) / 0.014) * (1 - Math.abs(Math.abs(v.z) - 0.044) / 0.019);
        v.x += Math.max(0, cheekW) * 0.005;
        v.z += Math.sign(v.z) * Math.max(0, cheekW) * 0.0028;
      }
      if (Math.abs(v.z) < 0.018 && v.y > -0.026 && v.y < 0.018) {
        const noseProfile = (1 - Math.abs(v.z) / 0.018) * (1 - Math.abs(v.y + 0.007) / 0.024);
        v.x += Math.max(0, noseProfile) * 0.020;
      }
      if (Math.abs(v.z) < 0.026 && v.y > -0.054 && v.y < -0.028) {
        const lipW = (1 - Math.abs(v.z) / 0.026) * (1 - Math.abs(v.y + 0.041) / 0.014);
        v.x += Math.max(0, lipW) * 0.007;
      }
    }

    pos.setXYZ(i, v.x, v.y, v.z);

    const yaw = Math.atan2(v.z, v.x);
    const u = 0.5 + yaw / (Math.PI * 2);
    const vv = 0.5 + v.y / 0.21;
    uvs.setXY(i, u, Math.max(0.02, Math.min(0.98, vv)));
  }

  geo.computeVertexNormals();
  return geo;
}

function createCurvedVisorGeometry(): THREE.BufferGeometry {
  const segA = 12;
  const segD = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let id = 0; id <= segD; id++) {
    const td = id / segD;
    const rad = 0.095 + td * 0.048;
    const dropY = -Math.pow(td, 1.35) * 0.020;
    for (let ia = 0; ia <= segA; ia++) {
      const ang = (ia / segA - 0.5) * Math.PI * 0.76;
      const px = Math.cos(ang) * rad - 0.054;
      const pz = Math.sin(ang) * rad * 0.92;
      positions.push(px, dropY, pz);
      uvs.push(ia / segA, td);
    }
  }

  for (let id = 0; id < segD; id++) {
    for (let ia = 0; ia < segA; ia++) {
      const a = id * (segA + 1) + ia;
      const b = (id + 1) * (segA + 1) + ia;
      const c = (id + 1) * (segA + 1) + (ia + 1);
      const d = id * (segA + 1) + (ia + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRacingGogglesGeometry(): THREE.BufferGeometry {
  const segA = 18;
  const segV = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const tv = iv / segV - 0.5;
    const baseY = tv * 0.032;
    const bulge = Math.cos(tv * Math.PI) * 0.006;
    for (let ia = 0; ia <= segA; ia++) {
      const u = ia / segA;
      const ang = (u - 0.5) * Math.PI * 0.66;
      const noseArch =
        tv < 0 ? Math.exp(-Math.pow(ang / 0.18, 2)) * (-tv * 0.020) : 0;
      const lensPocket = Math.exp(-Math.pow((Math.abs(ang) - 0.34) / 0.24, 2)) * 0.005;
      const rx = 0.092 + bulge + lensPocket;
      const rz = 0.083 + bulge;
      positions.push(Math.cos(ang) * rx - 0.008, baseY + noseArch, Math.sin(ang) * rz);
      uvs.push(u, iv / segV);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let ia = 0; ia < segA; ia++) {
      const a = iv * (segA + 1) + ia;
      const b = (iv + 1) * (segA + 1) + ia;
      const c = (iv + 1) * (segA + 1) + (ia + 1);
      const d = iv * (segA + 1) + (ia + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createJockeyBootFootGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.042, 0.012, 0),
    new THREE.Vector3(-0.004, 0.003, 0),
    new THREE.Vector3(0.042, -0.003, 0),
    new THREE.Vector3(0.088, -0.006, 0),
  ]);
  return createLoftedCurveLimb(
    curve,
    (t) => {
      const rx = t < 0.28 ? 0.028 : t < 0.72 ? 0.026 : 0.020 * (1 - (t - 0.72) * 1.4);
      const rz = t < 0.25 ? 0.025 : t < 0.75 ? 0.026 : 0.019 * (1 - (t - 0.75) * 1.3);
      return { rx: Math.max(0.011, rx), rz: Math.max(0.011, rz) };
    },
    12,
    12
  );
}

function createUnitSpanGeometry(radius: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(radius, radius, 1, 8, 1);
  geo.translate(0, 0.5, 0);
  return geo;
}

function createCatenaryReinSpanGeometry(radius: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.33, -0.044),
    new THREE.Vector3(0, 0.67, -0.044),
    new THREE.Vector3(0, 1.0, 0),
  ]);
  return new THREE.TubeGeometry(curve, 10, radius, 6, false);
}

function acquireCachedGeometries(isArabian: boolean): {
  key: string;
  bundle: CachedHorseGeometries;
} {
  const key = isArabian ? 'arabian_v23' : 'thoroughbred_v23';
  const existing = geometryCache.get(key);
  if (existing) {
    existing.refs += 1;
    return { key, bundle: existing };
  }

  const all: THREE.BufferGeometry[] = [];
  const reg = <T extends THREE.BufferGeometry>(g: T): T => {
    all.push(g);
    return g;
  };

  const bodyNeckGeoLOD0 = reg(createUnifiedBodyNeckGeometry(isArabian, 72, 44));
  const bodyNeckGeoLOD1 = reg(createUnifiedBodyNeckGeometry(isArabian, 32, 22));
  const torsoGeo = bodyNeckGeoLOD0;
  const neckGeo = bodyNeckGeoLOD0;

  const clothGeo = reg(createContouredSaddleClothGeometry(isArabian));
  const saddleGeo = reg(createSculptedSaddleGeometry());
  const flapGeo = reg(createSaddleFlapGeometry());

  const girthCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.02, 0.28, -0.192),
      new THREE.Vector3(0, 0.02, -0.222),
      new THREE.Vector3(0.01, -0.312, 0),
      new THREE.Vector3(0, 0.02, 0.222),
      new THREE.Vector3(-0.02, 0.28, 0.192),
    ],
    false
  );
  const girthGeo = reg(new THREE.TubeGeometry(girthCurve, 22, 0.010, 8, false));

  const overgirthCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.315, -0.190),
      new THREE.Vector3(0, 0.02, -0.226),
      new THREE.Vector3(0, -0.320, 0),
      new THREE.Vector3(0, 0.02, 0.226),
      new THREE.Vector3(0, 0.315, 0.190),
    ],
    false
  );
  const overgirthGeo = reg(new THREE.TubeGeometry(overgirthCurve, 22, 0.0072, 6, false));

  const breastplateCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.30, 0.20, -0.136),
    new THREE.Vector3(-0.08, -0.02, -0.148),
    new THREE.Vector3(0.08, -0.085, 0),
    new THREE.Vector3(-0.08, -0.02, 0.148),
    new THREE.Vector3(-0.30, 0.20, 0.136),
  ]);
  const breastplateGeo = reg(new THREE.TubeGeometry(breastplateCurve, 20, 0.0065, 8, false));

  const maneCurtainGeo = reg(createContinuousManeCurtainGeometry(isArabian));
  const maneRibbonShortGeo = reg(createCurvedTubeHairLockGeometry(0.086, 0.014, 0.020, 0.024, 0.018, 0.62));
  const maneRibbonMidGeo = reg(createCurvedTubeHairLockGeometry(0.132, 0.015, 0.023, 0.030, 0.028, 0.60));
  const maneRibbonLongGeo = reg(createCurvedTubeHairLockGeometry(0.165, 0.017, 0.025, 0.035, 0.036, 0.58));
  const forelockCoreGeo = reg(createCurvedTubeHairLockGeometry(0.120, 0.014, 0.019, 0.004, -0.024, 0.64));
  const forelockRibbonGeo = reg(createCurvedTubeHairLockGeometry(0.132, 0.012, 0.016, 0.022, -0.028, 0.54));

  const headGeoLOD0 = reg(createEquineHeadGeometry(isArabian, 48, 38));
  const headGeoLOD1 = reg(createEquineHeadGeometry(isArabian, 24, 18));

  const muzzleLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.008, 0.005, -0.017),
    new THREE.Vector3(0.012, -0.008, 0),
    new THREE.Vector3(-0.008, 0.005, 0.017),
  ]);
  const muzzleLipLineGeo = reg(new THREE.TubeGeometry(muzzleLipCurve, 12, 0.0026, 6, false));

  const nostrilHoleGeo = reg(new THREE.SphereGeometry(0.0096, 10, 8));
  nostrilHoleGeo.scale(1.24, 0.74, 0.45);

  const eyeSocketGeo = reg(new THREE.TorusGeometry(0.0155, 0.0026, 8, 16));
  eyeSocketGeo.scale(1.18, 0.82, 0.55);
  const eyelidUpperGeo = reg(
    new THREE.SphereGeometry(0.0152, 14, 10, 0, Math.PI * 2, 0.10, Math.PI * 0.32)
  );
  eyelidUpperGeo.scale(1.12, 0.82, 0.64);
  const eyelidLowerGeo = reg(
    new THREE.SphereGeometry(0.0148, 14, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.28)
  );
  eyelidLowerGeo.scale(1.10, 0.80, 0.62);

  const eyeCorneaGeo = reg(new THREE.SphereGeometry(0.0148, 16, 12));
  eyeCorneaGeo.scale(1.10, 0.88, 0.60);
  const eyeIrisGeo = reg(new THREE.SphereGeometry(0.0144, 14, 12));
  eyeIrisGeo.scale(1.08, 0.86, 0.60);

  const browCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.016, -0.003, 0),
    new THREE.Vector3(0, 0.005, 0),
    new THREE.Vector3(0.016, -0.002, 0),
  ]);
  const browGeo = reg(new THREE.TubeGeometry(browCurve, 8, 0.0056, 8, false));

  const outerEarGeo = reg(createEquineEarGeometry(true));
  const innerEarGeo = reg(createEquineEarGeometry(false));

  // Sample exact cranial spline so every leather bridle strap wraps skin-tight on the head
  const bridleHeadCurve = createEquineHeadCurve(isArabian);
  const bridleRight = new THREE.Vector3(0, 0, 1);
  const sampleBridlePt = (t: number, theta: number, offset = 0.0026): THREE.Vector3 => {
    const pt = bridleHeadCurve.getPointAt(t);
    const tan = bridleHeadCurve.getTangentAt(t).normalize();
    const dorsal = new THREE.Vector3().crossVectors(bridleRight, tan).normalize();
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const s = sampleEquineHeadCrossSection(t, cosT, sinT);
    return new THREE.Vector3(
      pt.x + dorsal.x * (s.dorsal + cosT * offset),
      pt.y + dorsal.y * (s.dorsal + cosT * offset),
      s.lateral + sinT * offset
    );
  };

  const nosebandPts: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    nosebandPts.push(sampleBridlePt(0.72, (i / 12) * Math.PI * 2, 0.0020));
  }
  const nosebandCurve = new THREE.CatmullRomCurve3(nosebandPts, true);
  const nosebandGeo = reg(new THREE.TubeGeometry(nosebandCurve, 22, 0.0030, 6, true));

  const browbandPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const th = (-0.52 + (i / 8) * 1.04) * Math.PI;
    browbandPts.push(sampleBridlePt(0.165, th, 0.0022));
  }
  const browbandCurve = new THREE.CatmullRomCurve3(browbandPts, false);
  const browbandGeo = reg(new THREE.TubeGeometry(browbandCurve, 18, 0.0032, 6, false));

  const crownpiecePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const th = (-0.56 + (i / 8) * 1.12) * Math.PI;
    crownpiecePts.push(sampleBridlePt(0.065, th, 0.0022));
  }
  const crownpieceCurve = new THREE.CatmullRomCurve3(crownpiecePts, false);
  const crownpieceGeo = reg(new THREE.TubeGeometry(crownpieceCurve, 18, 0.0030, 6, false));

  const cheekStrapCurve = new THREE.CatmullRomCurve3([
    sampleBridlePt(0.095, Math.PI * 0.44, 0.0020),
    sampleBridlePt(0.24, Math.PI * 0.50, 0.0020),
    sampleBridlePt(0.52, Math.PI * 0.52, 0.0020),
    sampleBridlePt(0.72, Math.PI * 0.54, 0.0020),
    sampleBridlePt(0.875, Math.PI * 0.58, 0.0020),
  ]);
  const cheekStrapGeo = reg(new THREE.TubeGeometry(cheekStrapCurve, 14, 0.0026, 6, false));

  const throatlatchPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const th = (0.50 + (i / 8) * 1.00) * Math.PI;
    throatlatchPts.push(sampleBridlePt(0.14, th, 0.0026));
  }
  const throatlatchCurve = new THREE.CatmullRomCurve3(throatlatchPts, false);
  const throatlatchGeo = reg(new THREE.TubeGeometry(throatlatchCurve, 16, 0.0025, 6, false));

  const bitGeo = reg(new THREE.TorusGeometry(0.0086, 0.0024, 6, 12));
  const clincherGeo = reg(new THREE.SphereGeometry(0.0028, 6, 6));

  const tailDockGeo = reg(createTailStrandTubeGeometry(0.125, 0.044, 0.036, 0.042));
  const tailStrandShortGeo = reg(createTailStrandTubeGeometry(0.38, 0.034, 0.044, 0.056));
  const tailStrandMidGeo = reg(createTailStrandTubeGeometry(0.54, 0.036, 0.048, 0.072));
  const tailStrandLongGeo = reg(createTailStrandTubeGeometry(0.68, 0.038, 0.052, 0.088));
  const tailFeatherGeo = reg(createTailFeatherRibbonGeometry(0.68, 0.096, 0.086));

  const hindUpperData = createBentHindThighGaskinGeometry(34, 26);
  const hindUpperGeoLOD0 = reg(hindUpperData.geo);
  const hindUpperGeoLOD1 = reg(createBentHindThighGaskinGeometry(16, 12).geo);

  const foreUpperData = createSlopedForearmGeometry(30, 24);
  const foreUpperGeoLOD0 = reg(foreUpperData.geo);
  const foreUpperGeoLOD1 = reg(createSlopedForearmGeometry(14, 12).geo);

  const cannonGeo = reg(
    createAnatomicalLimbSegment(0.045, 0.038, 0.038, 0.032, 0.041, 0.035, 0.45, true, 18, 20, true)
  );
  const hindCannonGeo = reg(
    createAnatomicalLimbSegment(0.047, 0.039, 0.039, 0.033, 0.042, 0.036, 0.46, true, 18, 20, true)
  );
  const pasternGeo = reg(
    createAnatomicalLimbSegment(0.039, 0.034, 0.034, 0.030, 0.044, 0.038, 0.155, false, 12, 18, true)
  );
  const wrapGeo = reg(
    createAnatomicalLimbSegment(0.040, 0.035, 0.039, 0.034, 0.040, 0.035, 0.155, false, 10, 14)
  );

  const carpusJointGeo = reg(createCarpusJointGeometry());
  const hockJointGeo = reg(createHockJointGeometry());
  const fetlockGeo = reg(createFetlockJointGeometry());
  const ergotGeo = reg(new THREE.SphereGeometry(0.012, 8, 6));
  ergotGeo.scale(1.1, 1.35, 0.72);
  const coronetGeo = reg(new THREE.TorusGeometry(0.042, 0.0085, 6, 14));
  coronetGeo.rotateX(Math.PI / 2);
  coronetGeo.scale(1.18, 1.0, 0.96);
  const hoofGeo = reg(createHoofGeometry());
  const hoofSoleGeo = reg(createHoofSoleGeometry());
  const shoeGeo = reg(new THREE.TorusGeometry(0.052, 0.0062, 6, 12, Math.PI * 1.45));
  shoeGeo.rotateX(Math.PI / 2);
  shoeGeo.rotateY(-Math.PI * 0.22);

  // Articulated Human Jockey Geometries (athletic rider proportions & streamlined aero helmet)
  const jPelvisGeo = reg(new THREE.SphereGeometry(0.062, 16, 12));
  jPelvisGeo.scale(0.68, 0.48, 0.88);
  const jWaistBeltGeo = reg(new THREE.CylinderGeometry(0.064, 0.068, 0.016, 16));
  jWaistBeltGeo.scale(0.84, 1.0, 0.96);

  const jThighGeo = reg(createArticulatedHumanLimb(0.072, 0.066, 0.060, 0.055, 0.042, 0.040, 0.34, 12, 14, true));
  const jShinBootGeo = reg(createArticulatedHumanLimb(0.042, 0.040, 0.046, 0.043, 0.028, 0.027, 0.34, 12, 14, false));
  const jBootCuffGeo = reg(new THREE.CylinderGeometry(0.044, 0.043, 0.052, 14));
  const jBootFootGeo = reg(createJockeyBootFootGeometry());
  const jStirrupIronGeo = reg(new THREE.TorusGeometry(0.034, 0.0052, 7, 14, Math.PI * 1.35));
  jStirrupIronGeo.rotateZ(-Math.PI * 0.18);
  const jUnitStrapGeo = reg(createUnitSpanGeometry(0.0046));
  const jReinSpanGeo = reg(createCatenaryReinSpanGeometry(0.0040));

  const jTorsoGeo = reg(createRealisticJockeyTorsoGeometry());
  const jCollarGeo = reg(new THREE.CylinderGeometry(0.048, 0.058, 0.044, 16));
  const jNeckGeo = reg(new THREE.CylinderGeometry(0.040, 0.044, 0.078, 14));
  const jHeadGeo = reg(createRealisticJockeyHeadGeometry());
  const jEarGeo = reg(new THREE.SphereGeometry(0.014, 10, 8));
  jEarGeo.scale(0.74, 1.25, 0.40);
  const jHelmetShellGeo = reg(
    new THREE.SphereGeometry(0.096, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62)
  );
  jHelmetShellGeo.scale(1.08, 0.98, 0.92);
  const jHelmetRimGeo = reg(new THREE.TorusGeometry(0.092, 0.0052, 8, 24));
  jHelmetRimGeo.rotateX(Math.PI / 2);
  jHelmetRimGeo.scale(1.08, 0.92, 0.91);
  const jHelmetStripeGeo = reg(new THREE.TorusGeometry(0.094, 0.0088, 8, 20, Math.PI * 0.84));
  jHelmetStripeGeo.rotateZ(Math.PI * 0.08);
  jHelmetStripeGeo.scale(1.09, 0.98, 0.46);
  const jHelmetVentGeo = reg(new THREE.BoxGeometry(0.046, 0.008, 0.013));
  const jVisorGeo = reg(createCurvedVisorGeometry());
  jVisorGeo.scale(0.98, 0.94, 0.96);
  const jGogglesGeo = reg(createRacingGogglesGeometry());
  jGogglesGeo.scale(0.96, 1.04, 0.96);
  const jGoggleFrameGeo = reg(new THREE.TorusGeometry(0.086, 0.0026, 6, 22, Math.PI * 0.68));
  jGoggleFrameGeo.rotateY(-Math.PI * 0.34);
  jGoggleFrameGeo.rotateX(Math.PI / 2);
  const jGoggleBottomFrameGeo = reg(new THREE.TorusGeometry(0.085, 0.0022, 6, 22, Math.PI * 0.64));
  jGoggleBottomFrameGeo.rotateY(-Math.PI * 0.32);
  jGoggleBottomFrameGeo.rotateX(Math.PI / 2);
  const jGoggleStrapGeo = reg(new THREE.TorusGeometry(0.089, 0.0050, 6, 24));
  jGoggleStrapGeo.rotateX(Math.PI / 2);
  jGoggleStrapGeo.scale(1.03, 1.0, 0.89);
  const jChinStrapGeo = reg(new THREE.TorusGeometry(0.058, 0.0034, 6, 14, Math.PI));
  jChinStrapGeo.rotateY(Math.PI / 2);
  jChinStrapGeo.rotateX(Math.PI * 0.85);
  const jBootZipperGeo = reg(new THREE.CylinderGeometry(0.0034, 0.0034, 0.25, 6));

  const jShoulderCapGeo = reg(new THREE.SphereGeometry(0.043, 12, 10));
  jShoulderCapGeo.scale(0.94, 0.90, 0.88);
  const jUpperArmGeo = reg(createArticulatedHumanLimb(0.045, 0.042, 0.038, 0.036, 0.032, 0.030, 0.25, 12, 14, true));
  const jElbowCapGeo = reg(new THREE.SphereGeometry(0.031, 10, 8));
  const jForearmGeo = reg(createArticulatedHumanLimb(0.032, 0.030, 0.028, 0.027, 0.023, 0.022, 0.23, 12, 14, true));
  const jGloveCuffGeo = reg(new THREE.CylinderGeometry(0.024, 0.022, 0.030, 12));
  const jGlovePalmGeo = reg(new THREE.SphereGeometry(0.023, 12, 10));
  jGlovePalmGeo.scale(1.16, 0.76, 0.94);
  const jGloveFingersGeo = reg(new THREE.CylinderGeometry(0.012, 0.011, 0.038, 10));
  jGloveFingersGeo.rotateX(Math.PI / 2);
  const jGloveThumbGeo = reg(new THREE.CylinderGeometry(0.0076, 0.0088, 0.026, 8));
  jGloveThumbGeo.rotateZ(0.48);

  const whipHandleGeo = reg(new THREE.CylinderGeometry(0.007, 0.009, 0.10, 8));
  whipHandleGeo.rotateZ(Math.PI / 2);
  const whipShaftGeo = reg(new THREE.CylinderGeometry(0.0024, 0.0058, 0.28, 8));
  whipShaftGeo.rotateZ(Math.PI / 2);
  const whipPopperGeo = reg(
    createAnatomicalLimbSegment(0.0048, 0.0048, 0.0062, 0.0034, 0.0032, 0.0018, 0.035, false, 4, 6)
  );
  whipPopperGeo.rotateZ(Math.PI / 2);

  const shadowGeo = reg(new THREE.PlaneGeometry(2.55, 1.24));
  shadowGeo.rotateX(-Math.PI / 2);

  const bonnetCapGeo = reg(new THREE.SphereGeometry(0.088, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56));
  bonnetCapGeo.scale(1.32, 0.54, 0.90);
  const bonnetEarSleeveGeo = reg(createEquineEarGeometry(true));
  bonnetEarSleeveGeo.scale(1.07, 1.04, 1.09);
  const shadowRollGeo = reg(new THREE.CylinderGeometry(0.029, 0.029, 0.118, 14));
  shadowRollGeo.rotateX(Math.PI / 2);
  shadowRollGeo.scale(1.12, 0.92, 1.0);
  const saddleCrestGeo = reg(new THREE.CylinderGeometry(0.030, 0.030, 0.009, 14));
  saddleCrestGeo.rotateX(Math.PI / 2);
  const wrapTrimBandGeo = reg(new THREE.CylinderGeometry(0.0385, 0.0385, 0.032, 12, 1, true));

  const bundle: CachedHorseGeometries = {
    refs: 1,
    all,
    bodyNeckGeoLOD0,
    bodyNeckGeoLOD1,
    torsoGeo,
    clothGeo,
    saddleGeo,
    flapGeo,
    girthGeo,
    overgirthGeo,
    breastplateGeo,
    neckGeo,
    maneCurtainGeo,
    maneRibbonShortGeo,
    maneRibbonMidGeo,
    maneRibbonLongGeo,
    forelockCoreGeo,
    forelockRibbonGeo,
    headGeoLOD0,
    headGeoLOD1,
    muzzleLipLineGeo,
    nostrilHoleGeo,
    eyeSocketGeo,
    eyelidUpperGeo,
    eyelidLowerGeo,
    eyeCorneaGeo,
    eyeIrisGeo,
    browGeo,
    outerEarGeo,
    innerEarGeo,
    nosebandGeo,
    browbandGeo,
    crownpieceGeo,
    cheekStrapGeo,
    throatlatchGeo,
    bitGeo,
    clincherGeo,
    tailDockGeo,
    tailStrandShortGeo,
    tailStrandMidGeo,
    tailStrandLongGeo,
    tailFeatherGeo,
    hindUpperGeoLOD0,
    hindUpperGeoLOD1,
    hockX: hindUpperData.hockX,
    hockY: hindUpperData.hockY,
    foreUpperGeoLOD0,
    foreUpperGeoLOD1,
    kneeX: foreUpperData.kneeX,
    kneeY: foreUpperData.kneeY,
    cannonGeo,
    hindCannonGeo,
    pasternGeo,
    wrapGeo,
    carpusJointGeo,
    hockJointGeo,
    fetlockGeo,
    ergotGeo,
    coronetGeo,
    hoofGeo,
    hoofSoleGeo,
    shoeGeo,
    jPelvisGeo,
    jWaistBeltGeo,
    jThighGeo,
    jShinBootGeo,
    jBootCuffGeo,
    jBootFootGeo,
    jStirrupIronGeo,
    jUnitStrapGeo,
    jReinSpanGeo,
    jTorsoGeo,
    jCollarGeo,
    jNeckGeo,
    jHeadGeo,
    jEarGeo,
    jHelmetShellGeo,
    jHelmetRimGeo,
    jHelmetStripeGeo,
    jHelmetVentGeo,
    jVisorGeo,
    jGogglesGeo,
    jGoggleFrameGeo,
    jGoggleBottomFrameGeo,
    jGoggleStrapGeo,
    jChinStrapGeo,
    jBootZipperGeo,
    jShoulderCapGeo,
    jUpperArmGeo,
    jElbowCapGeo,
    jForearmGeo,
    jGloveCuffGeo,
    jGlovePalmGeo,
    jGloveFingersGeo,
    jGloveThumbGeo,
    whipHandleGeo,
    whipShaftGeo,
    whipPopperGeo,
    shadowGeo,
    bonnetCapGeo,
    bonnetEarSleeveGeo,
    shadowRollGeo,
    saddleCrestGeo,
    wrapTrimBandGeo,
  };

  geometryCache.set(key, bundle);
  return { key, bundle };
}

function releaseCachedGeometries(key: string) {
  const cached = geometryCache.get(key);
  if (!cached) return;
  cached.refs -= 1;
  if (cached.refs <= 0) {
    cached.all.forEach((g) => g.dispose());
    geometryCache.delete(key);
  }
}

interface JockeyLimbRig {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  stirrupIron: THREE.Mesh;
  stirrupLeather: THREE.Mesh;
  stirrupBarPos: THREE.Vector3;
  footRestingOffset: THREE.Vector3;
}

interface RigAnimExtras {
  chestBone: THREE.Bone;
  neckBaseBone: THREE.Bone;
  neckPollBone: THREE.Bone;
  skeleton: THREE.Skeleton;
  lodList: THREE.LOD[];
  eyelidUpperL?: THREE.Mesh;
  eyelidUpperR?: THREE.Mesh;
  eyelidLowerL?: THREE.Mesh;
  eyelidLowerR?: THREE.Mesh;
  eyeIrisL?: THREE.Mesh;
  eyeIrisR?: THREE.Mesh;
  blinkSeed: number;
  bulkScale: number;
  bodyLength: number;
  baseRoughness: number;
  baseClearcoat: number;
  baseSheen: number;

  // Articulated Real Jockey Sub-Rig
  jPelvis: THREE.Group;
  jLegL: JockeyLimbRig;
  jLegR: JockeyLimbRig;
  jElbowL: THREE.Group;
  jElbowR: THREE.Group;
  jHandL: THREE.Group;
  jHandR: THREE.Group;
  whipPivotL?: THREE.Group;
  bitAnchorL: THREE.Object3D;
  bitAnchorR: THREE.Object3D;
  reinL: THREE.Mesh;
  reinR: THREE.Mesh;

  // Second-order damped spring-physics states (Mane, Tail, Jockey Seat)
  prevElapsedSec: number;
  prevSuspension: number;
  maneSpringPos: number;
  maneSpringVel: number;
  tailLiftPos: number;
  tailLiftVel: number;
  tailSwayPos: number;
  tailSwayVel: number;
  jockeyBouncePos: number;
  jockeyBounceVel: number;

  // Frame-rate-independent smoothed gait & state transition parameters
  animInitialized: boolean;
  smoothMovingBlend: number;
  smoothSpeedKmh: number;
  smoothSprintBlend: number;
  smoothCooldownBlend: number;
  smoothFatigueBlend: number;
  smoothReinBlend: number;
  smoothGateBreakBlend: number;
  smoothCelebrateBlend: number;
  smoothLeadBlend: number;
  smoothSpineBendYaw: number;
  smoothSpineFlexZ: number;
  smoothAmpScale: number;
  smoothBodyPitch: number;
  smoothBodyRoll: number;
  smoothNeckPitch: number;
  smoothHeadPitch: number;
  smoothHeadYaw: number;
  smoothEarPin: number;
  smoothBodyY: number;
  smoothJPelvisX: number;
  smoothJPelvisY: number;
  smoothJPelvisTilt: number;
  smoothJTorsoCrouch: number;
  smoothJTorsoYaw: number;
  smoothJHeelDrop: number;
  smoothJArmLX: number;
  smoothJArmLY: number;
  smoothJArmLZ: number;
  smoothJArmRX: number;
  smoothJArmRY: number;
  smoothJArmRZ: number;
  smoothJElbowL: number;
  smoothJElbowR: number;
  smoothJHandL: number;
  smoothJHandR: number;
  smoothJWhipX: number;
  smoothJWhipY: number;
  smoothJWhipZ: number;
  smoothJHeadYaw: number;
  smoothJHeadPitch: number;
  baseEnv: number;
  headSlopeZ: number;
}

const rigAnimExtrasMap = new WeakMap<HorseRig, RigAnimExtras>();

export function buildHorseRig(
  horse: HorseProfile,
  jockey: JockeyProfile,
  raceNumber: number,
  maxAniso = 4,
  equippedGear?: EquippedHorseGear
): HorseRig {
  const { bodyLength, neckLength, muscleBulk, legLength } = horse.morphology;
  const isArabian = horse.morphology.breed === 'arap';
  const bulkScale = 0.94 + muscleBulk * 0.08;
  const gear = resolveEquippedGearItems(equippedGear);

  const { key: cacheKey, bundle: geo } = acquireCachedGeometries(isArabian);

  const disposableMaterials: THREE.Material[] = [];
  const retainedTextures: THREE.Texture[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    retainedTextures.push(retainTexture(t));
    return t;
  };

  const coatType = horse.visuals.coat;
  const coatTex = trackTex(createHorseCoatTexture(horse.visuals, maxAniso));
  const headTex = trackTex(createEquineHeadTexture(horse.visuals, maxAniso));
  const coatNormal = trackTex(createHorseCoatNormalTexture(maxAniso));
  const coatRoughness = trackTex(createHorseCoatRoughnessTexture(maxAniso));
  const coatAO = trackTex(createHorseCoatAOTexture(maxAniso));
  coatAO.channel = 0;

  const legCoatTex = trackTex(createEquineLegTexture(horse.visuals, false, maxAniso));
  const upperLimbTex = trackTex(createUpperLimbCoatTexture(horse.visuals, maxAniso));
  const hasAnySock = horse.visuals.socks.some(Boolean);
  const legSockTex = hasAnySock
    ? trackTex(createEquineLegTexture(horse.visuals, true, maxAniso))
    : null;
  const eyeTex = trackTex(createEquineEyeTexture(coatType, maxAniso));
  const darkHoofTex = trackTex(createEquineHoofTexture(false, maxAniso));
  const paleHoofTex = hasAnySock ? trackTex(createEquineHoofTexture(true, maxAniso)) : null;
  const silkNormal = trackTex(createJockeySilkNormalTexture(maxAniso));

  const distinctHairHex = computeDistinctHairHex(
    horse.visuals.coatHex,
    horse.visuals.maneHex,
    coatType
  );
  const hairTex = trackTex(createHorseHairTexture(distinctHairHex, maxAniso));
  const hairAlphaTex = trackTex(createHorseHairAlphaTexture(maxAniso));

  const coatShaderUniforms: DynamicCoatShaderUniforms[] = [];
  const coatBaseColor = new THREE.Color(horse.visuals.coatHex);
  const coatSheenColor = coatBaseColor.clone().lerp(new THREE.Color('#fff5e6'), 0.22);

  const baseRoughness =
    coatType === 'siyah'
      ? 0.62
      : coatType === 'yagiz'
        ? 0.64
        : coatType === 'kir'
          ? 0.78
          : coatType === 'boz'
            ? 0.74
            : coatType === 'kula'
              ? 0.68
              : coatType === 'al'
                ? 0.66
                : 0.68;
  const baseClearcoat = 0.0;
  const baseSheen =
    coatType === 'al' || coatType === 'kula'
      ? 0.40
      : coatType === 'siyah' || coatType === 'yagiz'
        ? 0.28
        : coatType === 'boz'
          ? 0.30
          : 0.34;
  const baseEnv =
    coatType === 'siyah' || coatType === 'yagiz'
      ? 0.13
      : coatType === 'kir' || coatType === 'boz'
        ? 0.15
        : 0.16;

  const coatMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: coatTex,
      normalMap: coatNormal,
      normalScale: new THREE.Vector2(
        coatType === 'kir' || coatType === 'boz' ? 0.42 : 0.56,
        coatType === 'kir' || coatType === 'boz' ? 0.42 : 0.56
      ),
      roughnessMap: coatRoughness,
      aoMap: coatAO,
      aoMapIntensity: 0.56,
      roughness: baseRoughness,
      metalness: 0.0,
      clearcoat: baseClearcoat,
      clearcoatRoughness: 0.54,
      sheen: baseSheen,
      sheenRoughness: 0.48,
      sheenColor: coatSheenColor,
      envMapIntensity: baseEnv,
      flatShading: false,
    })
  );
  coatShaderUniforms.push(applyDynamicEquineCoatShader(coatMat, horse.visuals.coatHex, true));

  const upperLimbCoatMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: upperLimbTex,
      normalMap: coatNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: baseRoughness,
      metalness: 0.0,
      clearcoat: baseClearcoat,
      clearcoatRoughness: 0.56,
      sheen: baseSheen * 0.92,
      sheenRoughness: 0.50,
      sheenColor: coatSheenColor,
      envMapIntensity: baseEnv,
      flatShading: false,
    })
  );
  coatShaderUniforms.push(applyDynamicEquineCoatShader(upperLimbCoatMat, horse.visuals.coatHex, false));

  const headMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: headTex,
      normalMap: coatNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: Math.max(0.62, baseRoughness - 0.02),
      metalness: 0.0,
      clearcoat: baseClearcoat,
      clearcoatRoughness: 0.54,
      sheen: baseSheen * 0.90,
      sheenRoughness: 0.52,
      sheenColor: coatSheenColor,
      envMapIntensity: baseEnv,
      flatShading: false,
    })
  );
  coatShaderUniforms.push(applyDynamicEquineCoatShader(headMat, horse.visuals.coatHex, false));

  const pointColor =
    coatType === 'doru'
      ? '#1a110d'
      : coatType === 'kula'
        ? '#261d17'
        : coatType === 'kir'
          ? '#7b828d'
          : coatType === 'boz'
            ? '#746c63'
            : horse.visuals.coatHex;
  const pointSheenColor = new THREE.Color(pointColor).lerp(new THREE.Color('#fff7ed'), 0.14);

  const lowerLegMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: legCoatTex,
      normalMap: coatNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: Math.min(0.86, baseRoughness + 0.03),
      metalness: 0.0,
      clearcoat: baseClearcoat * 0.65,
      clearcoatRoughness: 0.66,
      sheen: baseSheen * 0.80,
      sheenRoughness: 0.74,
      sheenColor: pointSheenColor,
      envMapIntensity: baseEnv * 0.92,
      flatShading: false,
    })
  );
  coatShaderUniforms.push(applyDynamicEquineCoatShader(lowerLegMat, horse.visuals.coatHex, false));

  const whiteMarkMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: legSockTex ?? legCoatTex,
      normalMap: coatNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.78,
      metalness: 0.0,
      sheen: 0.26,
      sheenColor: new THREE.Color('#f8fafc'),
      envMapIntensity: 0.16,
    })
  );
  coatShaderUniforms.push(applyDynamicEquineCoatShader(whiteMarkMat, horse.visuals.coatHex, false, false));

  const muzzleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: horse.visuals.muzzleHex,
      roughness: 0.66,
      metalness: 0.0,
      clearcoat: 0.03,
      clearcoatRoughness: 0.62,
      sheen: 0.18,
      sheenColor: new THREE.Color('#c8b4aa'),
      envMapIntensity: 0.13,
    })
  );
  const innerEarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#231310',
      roughness: 0.86,
    })
  );
  const wrapAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.74,
      metalness: 0.02,
    })
  );

  const maneMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: hairTex,
      alphaMap: hairAlphaTex,
      alphaTest: 0.07,
      roughness: 0.68,
      metalness: 0.0,
      sheen: 0.24,
      sheenRoughness: 0.56,
      sheenColor: new THREE.Color(distinctHairHex).lerp(new THREE.Color('#64748b'), 0.18),
      envMapIntensity: 0.14,
      side: THREE.DoubleSide,
    })
  );
  const hoofMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: darkHoofTex,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
    })
  );
  const paleHoofMat = paleHoofTex
    ? trackMat(
        new THREE.MeshPhysicalMaterial({
          map: paleHoofTex,
          roughness: 0.28,
          metalness: 0.04,
          clearcoat: 0.34,
          clearcoatRoughness: 0.34,
        })
      )
    : hoofMat;
  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2b221a',
      roughness: 0.82,
      metalness: 0.0,
    })
  );
  const coronetMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2c221d',
      roughness: 0.60,
    })
  );
  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: eyeTex,
      roughness: 0.18,
      metalness: 0.04,
    })
  );
  const eyeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#060505',
      roughness: 0.01,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      envMapIntensity: 2.2,
    })
  );
  const leatherMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: gear.bridle ? gear.bridle.primaryColor : '#2a150b',
      roughness: gear.bridle?.styleVariant === 'pro_leather' ? 0.28 : 0.34,
      metalness: gear.bridle?.styleVariant === 'pro_leather' ? 0.14 : 0.06,
      clearcoat: 0.26,
      clearcoatRoughness: 0.36,
    })
  );
  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: gear.bridle?.styleVariant === 'pro_leather' ? gear.bridle.accentColor : '#e2e8f0',
      roughness: 0.16,
      metalness: 0.94,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: gear.bridle ? gear.bridle.accentColor : '#fbbf24',
      roughness: 0.20,
      metalness: 0.92,
    })
  );

  const headgearMat = gear.headgear
    ? trackMat(
        new THREE.MeshPhysicalMaterial({
          color: gear.headgear.primaryColor,
          roughness: gear.headgear.styleVariant === 'shadow_roll' ? 0.88 : 0.62,
          metalness: 0.02,
          sheen: 0.72,
          sheenColor: new THREE.Color(gear.headgear.accentColor),
          side: THREE.DoubleSide,
        })
      )
    : null;

  const headgearAccentMat = gear.headgear
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: gear.headgear.accentColor,
          roughness: 0.34,
          metalness: 0.45,
        })
      )
    : null;

  const customWrapMat = gear.leg_wraps
    ? trackMat(
        new THREE.MeshPhysicalMaterial({
          color: gear.leg_wraps.primaryColor,
          roughness: 0.68,
          metalness: 0.02,
          sheen: 0.45,
          sheenColor: new THREE.Color(gear.leg_wraps.accentColor),
        })
      )
    : null;

  const customWrapTrimMat = gear.leg_wraps
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: gear.leg_wraps.accentColor,
          roughness: 0.42,
          metalness: 0.22,
          side: THREE.DoubleSide,
        })
      )
    : null;

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 1.215 * legLength, 0);
  root.add(bodyPivot);

  const lodList: THREE.LOD[] = [];

  // 1. Unified Seamless Skinned Thoroughbred Trunk + Withers + Breast + Neck + LOD
  const rootBone = new THREE.Bone();
  rootBone.position.set(0, 0, 0);
  const chestBone = new THREE.Bone();
  chestBone.position.set(0.24, 0, 0);
  const neckBaseBone = new THREE.Bone();
  neckBaseBone.position.set(0.38, 0.105, 0);
  const neckPollBone = new THREE.Bone();
  neckPollBone.position.set(0.75, 0.56, 0);

  rootBone.add(chestBone);
  chestBone.add(neckBaseBone);
  neckBaseBone.add(neckPollBone);
  bodyPivot.add(rootBone);

  const bodyLod = new THREE.LOD();
  bodyPivot.add(bodyLod);
  lodList.push(bodyLod);

  const bodyNeckMeshLOD0 = new THREE.SkinnedMesh(geo.bodyNeckGeoLOD0, coatMat);
  bodyNeckMeshLOD0.castShadow = true;
  bodyNeckMeshLOD0.receiveShadow = true;
  bodyNeckMeshLOD0.frustumCulled = false;

  const bodyNeckMeshLOD1 = new THREE.SkinnedMesh(geo.bodyNeckGeoLOD1, coatMat);
  bodyNeckMeshLOD1.castShadow = true;
  bodyNeckMeshLOD1.receiveShadow = true;
  bodyNeckMeshLOD1.frustumCulled = false;

  bodyLod.addLevel(bodyNeckMeshLOD0, 0);
  bodyLod.addLevel(bodyNeckMeshLOD1, 32);

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([rootBone, chestBone, neckBaseBone, neckPollBone]);
  bodyNeckMeshLOD0.bind(skeleton);
  bodyNeckMeshLOD1.bind(skeleton);

  rootBone.scale.set(bodyLength, bulkScale, bulkScale);
  neckBaseBone.scale.set(neckLength / bodyLength, neckLength / bulkScale, neckLength);

  const chestGroup = new THREE.Group();
  bodyPivot.add(chestGroup);

  const breastplate = new THREE.Mesh(geo.breastplateGeo, leatherMat);
  breastplate.position.set(0.66 * bodyLength, 0.055 * bulkScale, 0);
  breastplate.scale.setScalar(bulkScale);
  chestGroup.add(breastplate);

  // 2. Contoured Numbered Saddlecloth + Lightweight Racing Saddle + Girth
  const clothAccentHex = gear.saddle_pad ? gear.saddle_pad.primaryColor : jockey.silkPrimary;
  const clothTex = trackTex(createSaddleClothTexture(raceNumber, clothAccentHex));
  const clothMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: clothTex,
      roughness: 0.72,
      metalness: 0.02,
      envMapIntensity: 0.42,
      side: THREE.DoubleSide,
    })
  );
  const clothMesh = new THREE.Mesh(geo.clothGeo, clothMat);
  clothMesh.scale.set(bodyLength, bulkScale, bulkScale);
  clothMesh.castShadow = true;
  bodyPivot.add(clothMesh);

  if (gear.saddle_pad) {
    const padTrimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: gear.saddle_pad.accentColor,
        roughness: 0.28,
        metalness: 0.78,
      })
    );
    for (const side of [-1, 1]) {
      const crest = new THREE.Mesh(geo.saddleCrestGeo, padTrimMat);
      crest.position.set(-0.07 * bodyLength, 0.22 * bulkScale, side * 0.226 * bulkScale);
      crest.rotation.y = side * 0.06;
      bodyPivot.add(crest);
    }
  }

  const saddleMesh = new THREE.Mesh(geo.saddleGeo, leatherMat);
  saddleMesh.position.set(0.11 * bodyLength, 0.376 * bulkScale, 0);
  saddleMesh.scale.set(bodyLength, 1.0, bulkScale);
  saddleMesh.castShadow = true;
  bodyPivot.add(saddleMesh);

  for (const side of [-1, 1]) {
    const flap = new THREE.Mesh(geo.flapGeo, leatherMat);
    flap.position.set(0.12 * bodyLength, 0.242 * bulkScale, side * 0.174 * bulkScale);
    flap.rotation.x = -side * 0.26;
    flap.rotation.z = -0.14;
    bodyPivot.add(flap);
  }

  const girthMesh = new THREE.Mesh(geo.girthGeo, leatherMat);
  girthMesh.position.set(0.16 * bodyLength, 0.016 * bulkScale, 0);
  girthMesh.scale.set(1.0, bulkScale, bulkScale);
  bodyPivot.add(girthMesh);

  for (const side of [-1, 1]) {
    const buckle = new THREE.Mesh(geo.clincherGeo, brassMat);
    buckle.position.set(0.16 * bodyLength, 0.13 * bulkScale, side * 0.208 * bulkScale);
    buckle.scale.set(1.8, 2.4, 1.1);
    bodyPivot.add(buckle);

    const dRing = new THREE.Mesh(geo.clincherGeo, metalMat);
    dRing.position.set(0.24 * bodyLength, 0.325 * bulkScale, side * 0.152 * bulkScale);
    dRing.scale.set(1.4, 1.4, 1.4);
    bodyPivot.add(dRing);
  }

  const overgirthMesh = new THREE.Mesh(
    geo.overgirthGeo,
    gear.saddle_pad
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: gear.saddle_pad.accentColor,
            roughness: 0.38,
            metalness: 0.35,
          })
        )
      : wrapAccentMat
  );
  overgirthMesh.position.set(0.10 * bodyLength, 0.02 * bulkScale, 0);
  overgirthMesh.scale.set(1.0, bulkScale, bulkScale);
  bodyPivot.add(overgirthMesh);

  // 3. Neck Pivot (aligned 1:1 with neckBaseBone) + Volumetric Tube Mane + Chiseled Equine Head (LOD)
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0.62 * bodyLength, 0.105 * bulkScale, 0);
  bodyPivot.add(neckPivot);

  const maneCurtainMesh = new THREE.Mesh(geo.maneCurtainGeo, maneMat);
  maneCurtainMesh.scale.set(neckLength, neckLength, neckLength * bulkScale);
  maneCurtainMesh.castShadow = true;
  neckPivot.add(maneCurtainMesh);

  const maneDetailLod = new THREE.LOD();
  const maneDetailGroup = new THREE.Group();
  const maneEmptyGroup = new THREE.Group();
  maneDetailLod.addLevel(maneDetailGroup, 0);
  maneDetailLod.addLevel(maneEmptyGroup, 32);
  neckPivot.add(maneDetailLod);
  lodList.push(maneDetailLod);

  const maneSegments: THREE.Mesh[] = [];
  const neckCurve = createNeckCenterCurve(isArabian);
  const maneStrandCount = 24;
  for (let i = 0; i < maneStrandCount; i++) {
    const t = 0.05 + (i / (maneStrandCount - 1)) * 0.88;
    const crest = sampleNeckCrestPoint(t, neckCurve, isArabian);
    const ribbonGeo =
      i < 2 || i > maneStrandCount - 3
        ? geo.maneRibbonShortGeo
        : i % 2 === 0
          ? geo.maneRibbonLongGeo
          : geo.maneRibbonMidGeo;

    const strand = new THREE.Mesh(ribbonGeo, maneMat);
    strand.position.set(
      crest.x * neckLength,
      crest.y * neckLength - 0.010,
      i % 2 === 0 ? 0.016 : 0.012
    );
    strand.rotation.set(
      0.40 + (i % 2 === 0 ? 0.05 : -0.02),
      i % 2 === 0 ? 0.04 : -0.03,
      -0.06
    );
    strand.scale.set(neckLength, neckLength * 0.84, neckLength);
    strand.castShadow = true;
    maneDetailGroup.add(strand);
    maneSegments.push(strand);
  }

  const headPivot = new THREE.Group();
  headPivot.position.set(0.75 * neckLength, 0.56 * neckLength, 0);
  neckPivot.add(headPivot);

  const headLod = new THREE.LOD();
  const headLod0Group = new THREE.Group();
  const headLod1Group = new THREE.Group();
  headLod.addLevel(headLod0Group, 0);
  headLod.addLevel(headLod1Group, 32);
  headPivot.add(headLod);
  lodList.push(headLod);

  const headMeshLOD0 = new THREE.Mesh(geo.headGeoLOD0, headMat);
  headMeshLOD0.castShadow = true;
  headMeshLOD0.receiveShadow = true;
  headLod0Group.add(headMeshLOD0);

  const headMeshLOD1 = new THREE.Mesh(geo.headGeoLOD1, headMat);
  headMeshLOD1.castShadow = true;
  headMeshLOD1.receiveShadow = true;
  headLod1Group.add(headMeshLOD1);

  // Sample exact cranial spline so eyes, nostrils, muzzle, ears & tack sit flush on anatomy
  const headCurveRef = createEquineHeadCurve(isArabian);
  const hRight = new THREE.Vector3(0, 0, 1);
  const sampleHeadSurface = (t: number, cosT: number, sinT: number) => {
    const pt = headCurveRef.getPointAt(t);
    const tan = headCurveRef.getTangentAt(t).normalize();
    const dorsal = new THREE.Vector3().crossVectors(hRight, tan).normalize();
    const s = sampleEquineHeadCrossSection(t, cosT, sinT);
    const pos = new THREE.Vector3(
      pt.x + dorsal.x * s.dorsal,
      pt.y + dorsal.y * s.dorsal,
      s.lateral
    );
    return { pos, pt, tan, dorsal, slopeZ: Math.atan2(tan.y, tan.x) };
  };

  const lipRef = sampleHeadSurface(0.955, -0.26, 0);
  const muzzleLip = new THREE.Mesh(geo.muzzleLipLineGeo, muzzleMat);
  muzzleLip.position.set(lipRef.pos.x + 0.002, lipRef.pos.y - 0.002, 0);
  muzzleLip.rotation.z = lipRef.slopeZ + 0.60;
  headLod0Group.add(muzzleLip);

  for (const side of [-1, 1]) {
    const nosRef = sampleHeadSurface(0.855, 0.16, side * 0.96);
    const hole = new THREE.Mesh(geo.nostrilHoleGeo, innerEarMat);
    hole.position.set(nosRef.pos.x, nosRef.pos.y, nosRef.pos.z - side * 0.002);
    hole.rotation.y = side * 0.45;
    hole.rotation.z = nosRef.slopeZ + 0.18;
    headLod0Group.add(hole);
  }

  const eyeParts: {
    eyelidUpperL?: THREE.Mesh;
    eyelidUpperR?: THREE.Mesh;
    eyelidLowerL?: THREE.Mesh;
    eyelidLowerR?: THREE.Mesh;
    eyeIrisL?: THREE.Mesh;
    eyeIrisR?: THREE.Mesh;
  } = {};

  const eyeBaseRef = sampleHeadSurface(0.27, 0.24, 0.97);
  const headEyeSlopeZ = eyeBaseRef.slopeZ * 0.72;

  for (const side of [-1, 1]) {
    const eyeOutwardRotY = -side * (Math.PI * 0.5 - 0.26);
    const eyeSurface = sampleHeadSurface(0.27, 0.24, side * 0.98);

    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(
      eyeSurface.pos.x,
      eyeSurface.pos.y,
      eyeSurface.pos.z - side * 0.001
    );
    eyeGroup.rotation.z = headEyeSlopeZ;
    headLod0Group.add(eyeGroup);

    const eyelidUpper = new THREE.Mesh(geo.eyelidUpperGeo, muzzleMat);
    eyelidUpper.position.set(0, 0.0040, side * 0.001);
    eyelidUpper.rotation.y = eyeOutwardRotY;
    eyelidUpper.scale.set(0.58, 0.68, 0.94);
    eyeGroup.add(eyelidUpper);

    const eyelidLower = new THREE.Mesh(geo.eyelidLowerGeo, muzzleMat);
    eyelidLower.position.set(0, -0.0036, side * 0.001);
    eyelidLower.rotation.y = eyeOutwardRotY;
    eyelidLower.scale.set(0.56, 0.62, 0.92);
    eyeGroup.add(eyelidLower);

    const iris = new THREE.Mesh(geo.eyeIrisGeo, irisMat);
    iris.rotation.y = eyeOutwardRotY;
    iris.scale.set(0.62, 0.94, 0.94);
    eyeGroup.add(iris);

    const cornea = new THREE.Mesh(geo.eyeCorneaGeo, eyeMat);
    cornea.position.set(0, 0, side * 0.001);
    cornea.rotation.y = eyeOutwardRotY;
    cornea.scale.set(0.64, 0.96, 0.95);
    eyeGroup.add(cornea);

    const brow = new THREE.Mesh(geo.browGeo, headMat);
    brow.position.set(0, 0.017, side * 0.002);
    brow.rotation.z = -0.18;
    brow.scale.set(0.92, 0.88, 0.88);
    eyeGroup.add(brow);

    if (side === -1) {
      eyeParts.eyelidUpperL = eyelidUpper;
      eyeParts.eyelidLowerL = eyelidLower;
      eyeParts.eyeIrisL = iris;
    } else {
      eyeParts.eyelidUpperR = eyelidUpper;
      eyeParts.eyelidLowerR = eyelidLower;
      eyeParts.eyeIrisR = iris;
    }
  }

  const forelockRef = sampleHeadSurface(0.08, 0.96, 0);
  const forelock = new THREE.Mesh(geo.forelockCoreGeo, maneMat);
  forelock.position.set(forelockRef.pos.x + 0.008, forelockRef.pos.y + 0.004, 0);
  forelock.rotation.z = 0.72;
  headPivot.add(forelock);

  const forelockRibbon = new THREE.Mesh(geo.forelockRibbonGeo, maneMat);
  forelockRibbon.position.set(forelockRef.pos.x + 0.016, forelockRef.pos.y + 0.005, 0.007);
  forelockRibbon.rotation.z = 0.64;
  headLod0Group.add(forelockRibbon);

  const earBaseRef = sampleHeadSurface(0.055, 0.92, 0.35);
  const buildEar = (sideZ: number) => {
    const earGrp = new THREE.Group();
    earGrp.position.set(earBaseRef.pos.x - 0.006, earBaseRef.pos.y - 0.004, sideZ * 0.046);
    earGrp.rotation.set(sideZ * 0.18, sideZ * 0.12, -0.16);
    const outerEar = new THREE.Mesh(geo.outerEarGeo, coatMat);
    outerEar.castShadow = true;
    const innerEar = new THREE.Mesh(geo.innerEarGeo, innerEarMat);
    innerEar.position.set(0.010, 0.012, 0);
    earGrp.add(outerEar, innerEar);

    if (gear.headgear?.styleVariant === 'ear_bonnet' && headgearMat) {
      const earSleeve = new THREE.Mesh(geo.bonnetEarSleeveGeo, headgearMat);
      earSleeve.castShadow = true;
      earGrp.add(earSleeve);
    }

    headPivot.add(earGrp);
    return earGrp;
  };
  const earL = buildEar(-1);
  const earR = buildEar(1);

  if (gear.headgear?.styleVariant === 'ear_bonnet' && headgearMat && headgearAccentMat) {
    const bonnetCap = new THREE.Mesh(geo.bonnetCapGeo, headgearMat);
    bonnetCap.position.set(0.068, 0.062, 0);
    bonnetCap.rotation.z = -0.48;
    bonnetCap.castShadow = true;
    headPivot.add(bonnetCap);

    const bonnetPiping = new THREE.Mesh(geo.browbandGeo, headgearAccentMat);
    headPivot.add(bonnetPiping);
  } else if (gear.headgear?.styleVariant === 'shadow_roll' && headgearMat && headgearAccentMat) {
    const rollRef = sampleHeadSurface(0.68, 0.85, 0);
    const roll = new THREE.Mesh(geo.shadowRollGeo, headgearMat);
    roll.position.set(rollRef.pos.x - 0.005, rollRef.pos.y - 0.004, 0);
    roll.rotation.z = rollRef.slopeZ;
    roll.castShadow = true;
    headPivot.add(roll);

    const rollStrap = new THREE.Mesh(geo.nosebandGeo, headgearAccentMat);
    headPivot.add(rollStrap);
  }

  // Skin-tight bridle straps sampled directly along the cranial surface (zero floating bars)
  const noseband = new THREE.Mesh(geo.nosebandGeo, leatherMat);
  headPivot.add(noseband);

  const browband = new THREE.Mesh(geo.browbandGeo, leatherMat);
  headPivot.add(browband);

  const throatlatch = new THREE.Mesh(geo.throatlatchGeo, leatherMat);
  headPivot.add(throatlatch);

  for (let b = -2; b <= 2; b++) {
    const th = b * 0.42;
    const studPt = sampleHeadSurface(0.165, Math.cos(th), Math.sin(th));
    const stud = new THREE.Mesh(geo.clincherGeo, brassMat);
    stud.position.set(studPt.pos.x + 0.003, studPt.pos.y + 0.003, studPt.pos.z * 1.04);
    headLod0Group.add(stud);
  }

  const bitRefL = sampleHeadSurface(0.875, -0.28, -0.94);
  const bitRefR = sampleHeadSurface(0.875, -0.28, 0.94);
  const bitAnchorL = new THREE.Object3D();
  bitAnchorL.position.set(bitRefL.pos.x, bitRefL.pos.y, bitRefL.pos.z - 0.003);
  headPivot.add(bitAnchorL);

  const bitAnchorR = new THREE.Object3D();
  bitAnchorR.position.set(bitRefR.pos.x, bitRefR.pos.y, bitRefR.pos.z + 0.003);
  headPivot.add(bitAnchorR);

  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(geo.cheekStrapGeo, leatherMat);
    if (side < 0) strap.scale.z = -1;
    headPivot.add(strap);

    const bitRing = new THREE.Mesh(geo.bitGeo, metalMat);
    bitRing.position.set(
      bitRefR.pos.x,
      bitRefR.pos.y,
      side * (Math.abs(bitRefR.pos.z) + 0.001)
    );
    bitRing.rotation.y = side * 0.25;
    bitRing.rotation.z = -0.68;
    headPivot.add(bitRing);
  }

  const crownpiece = new THREE.Mesh(geo.crownpieceGeo, leatherMat);
  headPivot.add(crownpiece);

  // 4. Articulated Volumetric Multi-Layer Tail (Volumetric Tube Strands + Feathered Ribbons)
  const tailSegments: THREE.Group[] = [];
  const tailRoot = new THREE.Group();
  tailRoot.position.set(-0.848 * bodyLength, (isArabian ? 0.236 : 0.208) * bulkScale, 0);
  tailRoot.rotation.z = -0.18;
  bodyPivot.add(tailRoot);
  tailSegments.push(tailRoot);

  const dockMesh = new THREE.Mesh(geo.tailDockGeo, upperLimbCoatMat);
  dockMesh.castShadow = true;
  tailRoot.add(dockMesh);

  for (const s of [-1.8, -0.9, -0.3, 0.3, 0.9, 1.8]) {
    const strand = new THREE.Mesh(geo.tailStrandShortGeo, maneMat);
    strand.position.set(-0.018, -0.002, s * 0.005);
    strand.rotation.y = s * 0.06;
    strand.castShadow = true;
    tailRoot.add(strand);
  }
  for (const rotY of [-0.24, 0.0, 0.24]) {
    const feather = new THREE.Mesh(geo.tailFeatherGeo, maneMat);
    feather.position.set(-0.020, -0.036, rotY * 0.014);
    feather.rotation.y = rotY;
    feather.scale.set(0.88, 0.72, 0.86);
    feather.castShadow = true;
    tailRoot.add(feather);
  }

  const tailMid = new THREE.Group();
  tailMid.position.set(-0.036, -0.104, 0);
  tailRoot.add(tailMid);
  tailSegments.push(tailMid);

  for (let s = -2; s <= 2; s++) {
    const strand = new THREE.Mesh(
      Math.abs(s) >= 2 ? geo.tailStrandMidGeo : geo.tailStrandLongGeo,
      maneMat
    );
    strand.position.set(-0.008 - Math.abs(s) * 0.002, -0.004, s * 0.0052);
    strand.rotation.y = s * 0.06;
    strand.rotation.x = s * 0.024;
    strand.castShadow = true;
    tailMid.add(strand);
  }
  for (const rotY of [-0.30, 0.0, 0.30]) {
    const feather = new THREE.Mesh(geo.tailFeatherGeo, maneMat);
    feather.position.set(-0.014, -0.014, rotY * 0.016);
    feather.rotation.y = rotY;
    feather.scale.set(1.02, 0.96, 1.0);
    feather.castShadow = true;
    tailMid.add(feather);
  }

  const tailTip = new THREE.Group();
  tailTip.position.set(-0.056, -0.250, 0);
  tailMid.add(tailTip);
  tailSegments.push(tailTip);

  for (const s of [-1.5, -0.7, 0, 0.7, 1.5]) {
    const strand = new THREE.Mesh(geo.tailStrandMidGeo, maneMat);
    strand.position.set(-0.010, 0, s * 0.005);
    strand.rotation.y = s * 0.05;
    strand.castShadow = true;
    tailTip.add(strand);
  }
  for (const rotY of [-0.22, 0.22]) {
    const feather = new THREE.Mesh(geo.tailFeatherGeo, maneMat);
    feather.position.set(-0.010, -0.008, rotY * 0.012);
    feather.rotation.y = rotY;
    feather.scale.set(0.95, 0.76, 0.88);
    feather.castShadow = true;
    tailTip.add(feather);
  }

  // 5. True Thoroughbred Limbs (Scapula/Thigh LOD + Sculpted Joints + Tendon Cannons + Sloped Pastern + Conical Hoof + Sole)
  const hasCustomWraps = Boolean(gear.leg_wraps && customWrapMat);
  const showPoloWraps = hasCustomWraps;

  const buildLeg = (isHind: boolean, sideZ: number, hasSock: boolean): LegRig => {
    const hip = new THREE.Group();
    hip.position.set(
      isHind ? -0.540 * bodyLength : 0.448 * bodyLength,
      (isHind ? 0.165 : 0.115) * legLength,
      sideZ * (isHind ? 0.084 : 0.098) * bulkScale
    );
    bodyPivot.add(hip);

    const upperLod = new THREE.LOD();
    const upperMesh0 = new THREE.Mesh(isHind ? geo.hindUpperGeoLOD0 : geo.foreUpperGeoLOD0, upperLimbCoatMat);
    upperMesh0.scale.set(bulkScale, legLength, bulkScale);
    upperMesh0.castShadow = true;

    const upperMesh1 = new THREE.Mesh(isHind ? geo.hindUpperGeoLOD1 : geo.foreUpperGeoLOD1, upperLimbCoatMat);
    upperMesh1.scale.set(bulkScale, legLength, bulkScale);
    upperMesh1.castShadow = true;

    upperLod.addLevel(upperMesh0, 0);
    upperLod.addLevel(upperMesh1, 32);
    hip.add(upperLod);
    lodList.push(upperLod);

    const knee = new THREE.Group();
    knee.position.set(
      (isHind ? geo.hockX : geo.kneeX) * bulkScale,
      (isHind ? geo.hockY : geo.kneeY) * legLength,
      0
    );
    hip.add(knee);

    const cannonMat = hasSock ? whiteMarkMat : lowerLegMat;
    const jointCap = new THREE.Mesh(
      isHind ? geo.hockJointGeo : geo.carpusJointGeo,
      upperLimbCoatMat
    );
    const jointBulk = 0.96 + (bulkScale - 1) * 0.45;
    jointCap.scale.set(jointBulk, 0.96, jointBulk);
    knee.add(jointCap);

    const cannonLen = isHind ? 0.46 : 0.45;
    const cannonMesh = new THREE.Mesh(isHind ? geo.hindCannonGeo : geo.cannonGeo, cannonMat);
    cannonMesh.scale.set(1, legLength, 1);
    cannonMesh.castShadow = true;
    knee.add(cannonMesh);

    if (showPoloWraps) {
      const wrapMatToUse = customWrapMat ?? wrapAccentMat;
      const wrap = new THREE.Mesh(geo.wrapGeo, wrapMatToUse);
      wrap.position.set(0, -0.19 * legLength, 0);
      wrap.scale.set(1, legLength, 1);
      knee.add(wrap);

      if (customWrapTrimMat) {
        const trim = new THREE.Mesh(geo.wrapTrimBandGeo, customWrapTrimMat);
        trim.position.set(0, -0.20 * legLength, 0);
        trim.scale.set(1, legLength, 1);
        knee.add(trim);
      }
    }

    const ankle = new THREE.Group();
    ankle.position.set(0, -cannonLen * legLength, 0);
    knee.add(ankle);

    const fetlockBulb = new THREE.Mesh(geo.fetlockGeo, cannonMat);
    ankle.add(fetlockBulb);

    const ergot = new THREE.Mesh(geo.ergotGeo, cannonMat);
    ergot.position.set(-0.026, -0.014, 0);
    ankle.add(ergot);

    const pasternAngle = isHind ? 0.38 : 0.40;
    const pasternMesh = new THREE.Mesh(geo.pasternGeo, cannonMat);
    pasternMesh.rotation.z = pasternAngle;
    pasternMesh.scale.set(1, legLength, 1);
    pasternMesh.castShadow = true;
    ankle.add(pasternMesh);

    const hoofOffsetX = (isHind ? 0.057 : 0.060) * legLength;
    const hoofOffsetY = (isHind ? -0.144 : -0.143) * legLength;

    const coronet = new THREE.Mesh(geo.coronetGeo, coronetMat);
    coronet.position.set(hoofOffsetX * 0.94, hoofOffsetY + 0.008 * legLength, 0);
    coronet.rotation.z = pasternAngle * 0.34;
    ankle.add(coronet);

    const legHoofMat = hasSock ? paleHoofMat : hoofMat;
    const hoofMesh = new THREE.Mesh(geo.hoofGeo, legHoofMat);
    hoofMesh.position.set(hoofOffsetX, hoofOffsetY, 0);
    hoofMesh.castShadow = true;
    ankle.add(hoofMesh);

    const hoofSoleLod = new THREE.LOD();
    const soleMesh = new THREE.Mesh(geo.hoofSoleGeo, soleMat);
    const soleEmpty = new THREE.Group();
    hoofSoleLod.addLevel(soleMesh, 0);
    hoofSoleLod.addLevel(soleEmpty, 32);
    hoofMesh.add(hoofSoleLod);
    lodList.push(hoofSoleLod);

    const shoe = new THREE.Mesh(geo.shoeGeo, metalMat);
    shoe.position.set(0.036, -0.086, 0);
    hoofMesh.add(shoe);

    return { hip, knee, ankle, hoofMesh };
  };

  const legs = {
    FL: buildLeg(false, -1, horse.visuals.socks[0]),
    FR: buildLeg(false, 1, horse.visuals.socks[1]),
    RL: buildLeg(true, -1, horse.visuals.socks[2]),
    RR: buildLeg(true, 1, horse.visuals.socks[3]),
  };

  // 6. ARTICULATED REAL HUMAN JOCKEY + LIVE REINS
  const jockeyPivot = new THREE.Group();
  jockeyPivot.position.set(0.12 * bodyLength, 0.415 * bulkScale, 0);
  bodyPivot.add(jockeyPivot);

  const silkTex = trackTex(createJockeySilkTexture(jockey, maxAniso, raceNumber));
  const sleeveTex = trackTex(createJockeySleeveTexture(jockey, maxAniso));
  const breechesTex = trackTex(createJockeyBreechesTexture(maxAniso));
  const faceTex = trackTex(createJockeyFaceTexture(maxAniso));
  const silkMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: silkTex,
      normalMap: silkNormal,
      normalScale: new THREE.Vector2(0.62, 0.62),
      roughness: 0.64,
      metalness: 0.01,
      sheen: 0.42,
      sheenRoughness: 0.50,
      sheenColor: new THREE.Color('#ffffff'),
      envMapIntensity: 0.22,
    })
  );
  const silkShaderUniforms: DynamicSilkShaderUniforms[] = [
    applyDynamicSilkRecolorShader(silkMat, jockey.silkPrimary, jockey.silkSecondary),
  ];
  const sleeveSilkMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: sleeveTex,
      normalMap: silkNormal,
      normalScale: new THREE.Vector2(0.50, 0.50),
      roughness: 0.68,
      metalness: 0.01,
      sheen: 0.38,
      sheenRoughness: 0.54,
      sheenColor: new THREE.Color('#ffffff'),
      envMapIntensity: 0.20,
    })
  );
  silkShaderUniforms.push(
    applyDynamicSilkRecolorShader(
      sleeveSilkMat,
      jockey.sleeveColor || jockey.silkPrimary,
      jockey.sleeveSecondary || jockey.silkSecondary
    )
  );
  const breechesMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: breechesTex,
      normalMap: silkNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.76,
      metalness: 0.01,
      sheen: 0.22,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color('#f8fafc'),
      envMapIntensity: 0.20,
    })
  );
  const helmetMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: jockey.helmetColor,
      roughness: 0.14,
      metalness: 0.14,
      clearcoat: 0.94,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.85,
    })
  );
  const helmetStripeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: jockey.silkSecondary || '#f8fafc',
      roughness: 0.18,
      metalness: 0.10,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.70,
    })
  );
  const skinMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: faceTex,
      roughness: 0.70,
      metalness: 0.0,
      sheen: 0.16,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color('#e8b49c'),
      envMapIntensity: 0.18,
    })
  );
  const goggleMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#1e293b',
      roughness: 0.03,
      metalness: 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      iridescence: 0.78,
      iridescenceIOR: 1.45,
      envMapIntensity: 1.45,
      side: THREE.DoubleSide,
    })
  );
  const strapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#111827',
      roughness: 0.56,
      metalness: 0.06,
    })
  );
  const bootTopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#8c532b',
      roughness: 0.34,
      metalness: 0.05,
    })
  );
  const bootLeatherMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#151518',
      roughness: 0.28,
      metalness: 0.05,
      clearcoat: 0.36,
      clearcoatRoughness: 0.30,
    })
  );

  const jPelvis = new THREE.Group();
  jPelvis.position.set(-0.022, 0.09, 0);
  jockeyPivot.add(jPelvis);

  const pelvisMesh = new THREE.Mesh(geo.jPelvisGeo, breechesMat);
  pelvisMesh.position.set(0.014, -0.020, 0);
  pelvisMesh.castShadow = true;
  jPelvis.add(pelvisMesh);

  const beltMesh = new THREE.Mesh(geo.jWaistBeltGeo, strapMat);
  beltMesh.position.set(0.006, 0.012, 0);
  jPelvis.add(beltMesh);

  const buildJockeyLeg = (side: -1 | 1): JockeyLimbRig => {
    const hip = new THREE.Group();
    hip.position.set(0.015, -0.02, side * 0.088);
    jPelvis.add(hip);

    const thighMesh = new THREE.Mesh(geo.jThighGeo, breechesMat);
    thighMesh.castShadow = true;
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.34, 0);
    hip.add(knee);

    const shinMesh = new THREE.Mesh(geo.jShinBootGeo, bootLeatherMat);
    shinMesh.castShadow = true;
    knee.add(shinMesh);

    const bootZipper = new THREE.Mesh(geo.jBootZipperGeo, metalMat);
    bootZipper.position.set(-0.008, -0.17, side * 0.036);
    knee.add(bootZipper);

    const kneeBreech = new THREE.Mesh(geo.jBootCuffGeo, bootTopMat);
    kneeBreech.position.set(0, -0.032, 0);
    knee.add(kneeBreech);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.34, 0);
    knee.add(ankle);

    const bootFoot = new THREE.Mesh(geo.jBootFootGeo, bootLeatherMat);
    bootFoot.position.set(0.012, -0.012, 0);
    bootFoot.castShadow = true;
    ankle.add(bootFoot);

    const spurRing = new THREE.Mesh(geo.clincherGeo, metalMat);
    spurRing.position.set(-0.034, -0.004, side * 0.022);
    spurRing.scale.set(1.2, 1.2, 0.8);
    ankle.add(spurRing);

    const stirrupIron = new THREE.Mesh(geo.jStirrupIronGeo, metalMat);
    jockeyPivot.add(stirrupIron);

    const stirrupLeather = new THREE.Mesh(geo.jUnitStrapGeo, leatherMat);
    jockeyPivot.add(stirrupLeather);

    return {
      hip,
      knee,
      ankle,
      stirrupIron,
      stirrupLeather,
      stirrupBarPos: new THREE.Vector3(0.06, -0.035, side * 0.152 * bulkScale),
      footRestingOffset: new THREE.Vector3(0.118, -0.335, side * 0.158 * bulkScale),
    };
  };

  const jLegL = buildJockeyLeg(-1);
  const jLegR = buildJockeyLeg(1);

  const jockeyTorso = new THREE.Group();
  jockeyTorso.position.set(0.004, 0.006, 0);
  jPelvis.add(jockeyTorso);

  const torsoRider = new THREE.Mesh(geo.jTorsoGeo, silkMat);
  torsoRider.castShadow = true;
  jockeyTorso.add(torsoRider);

  const collar = new THREE.Mesh(geo.jCollarGeo, silkMat);
  collar.position.set(0.016, 0.445, 0);
  jockeyTorso.add(collar);

  const neckSkin = new THREE.Mesh(geo.jNeckGeo, skinMat);
  neckSkin.position.set(0.022, 0.486, 0);
  neckSkin.rotation.z = -0.10;
  neckSkin.castShadow = true;
  jockeyTorso.add(neckSkin);

  const jockeyHead = new THREE.Group();
  jockeyHead.position.set(0.028, 0.534, 0);
  jockeyTorso.add(jockeyHead);

  const faceMesh = new THREE.Mesh(geo.jHeadGeo, skinMat);
  faceMesh.castShadow = true;
  jockeyHead.add(faceMesh);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(geo.jEarGeo, skinMat);
    ear.position.set(-0.008, -0.006, side * 0.072);
    ear.rotation.y = side * -0.18;
    jockeyHead.add(ear);
  }

  const helmetMesh = new THREE.Mesh(geo.jHelmetShellGeo, helmetMat);
  helmetMesh.position.set(-0.005, 0.019, 0);
  helmetMesh.castShadow = true;
  jockeyHead.add(helmetMesh);

  const helmetStripe = new THREE.Mesh(geo.jHelmetStripeGeo, helmetStripeMat);
  helmetStripe.position.set(-0.005, 0.021, 0);
  helmetStripe.scale.setScalar(0.95);
  jockeyHead.add(helmetStripe);

  for (const side of [-1, 1]) {
    const vent = new THREE.Mesh(geo.jHelmetVentGeo, strapMat);
    vent.position.set(0.006, 0.094, side * 0.032);
    vent.rotation.z = -0.25;
    vent.rotation.y = side * 0.14;
    jockeyHead.add(vent);
  }

  const helmetRim = new THREE.Mesh(geo.jHelmetRimGeo, strapMat);
  helmetRim.position.set(-0.005, 0.009, 0);
  helmetRim.scale.setScalar(0.95);
  jockeyHead.add(helmetRim);

  const visorMesh = new THREE.Mesh(geo.jVisorGeo, helmetMat);
  visorMesh.position.set(0.052, 0.011, 0);
  jockeyHead.add(visorMesh);

  const goggles = new THREE.Mesh(geo.jGogglesGeo, goggleMat);
  goggles.position.set(0.012, 0.011, 0);
  jockeyHead.add(goggles);

  const goggleStrap = new THREE.Mesh(geo.jGoggleStrapGeo, strapMat);
  goggleStrap.position.set(-0.006, 0.015, 0);
  goggleStrap.scale.setScalar(0.98);
  jockeyHead.add(goggleStrap);

  const chinStrap = new THREE.Mesh(geo.jChinStrapGeo, strapMat);
  chinStrap.position.set(0.004, -0.012, 0);
  jockeyHead.add(chinStrap);

  const buildArticulatedArm = (sideZ: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(0.016, 0.376, sideZ * 0.114);
    jockeyTorso.add(armPivot);

    const shoulderCap = new THREE.Mesh(geo.jShoulderCapGeo, sleeveSilkMat);
    shoulderCap.position.set(-0.002, 0.0, -sideZ * 0.006);
    shoulderCap.castShadow = true;
    armPivot.add(shoulderCap);

    const upperArm = new THREE.Mesh(geo.jUpperArmGeo, sleeveSilkMat);
    upperArm.castShadow = true;
    armPivot.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.25, 0);
    armPivot.add(elbow);

    const elbowCap = new THREE.Mesh(geo.jElbowCapGeo, sleeveSilkMat);
    elbow.add(elbowCap);

    const forearm = new THREE.Mesh(geo.jForearmGeo, sleeveSilkMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    const gloveCuff = new THREE.Mesh(geo.jGloveCuffGeo, strapMat);
    gloveCuff.position.set(0, -0.215, 0);
    elbow.add(gloveCuff);

    const hand = new THREE.Group();
    hand.position.set(0, -0.242, 0);
    elbow.add(hand);

    const palm = new THREE.Mesh(geo.jGlovePalmGeo, bootLeatherMat);
    palm.castShadow = true;
    const fingers = new THREE.Mesh(geo.jGloveFingersGeo, bootLeatherMat);
    fingers.position.set(0.016, -0.012, -sideZ * 0.005);
    const thumb = new THREE.Mesh(geo.jGloveThumbGeo, bootLeatherMat);
    thumb.position.set(0.010, 0.008, sideZ * 0.012);
    hand.add(palm, fingers, thumb);

    return { armPivot, elbow, hand };
  };

  const leftArmRig = buildArticulatedArm(-1);
  const rightArmRig = buildArticulatedArm(1);
  const jockeyArmL = leftArmRig.armPivot;
  const jockeyArmR = rightArmRig.armPivot;

  const whipShaftMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.30, metalness: 0.24 })
  );

  const buildWhipAssembly = (sideZ: number) => {
    const wp = new THREE.Group();
    wp.position.set(0.006, -0.008, sideZ * 0.008);
    const handle = new THREE.Mesh(geo.whipHandleGeo, leatherMat);
    handle.position.set(-0.038, 0, 0);
    const shaft = new THREE.Mesh(geo.whipShaftGeo, whipShaftMat);
    shaft.position.set(-0.22, 0, 0);
    const popper = new THREE.Mesh(geo.whipPopperGeo, leatherMat);
    popper.position.set(-0.36, 0, 0);
    wp.add(handle, shaft, popper);
    return wp;
  };

  const whipPivot = buildWhipAssembly(1);
  rightArmRig.hand.add(whipPivot);

  const whipPivotL = buildWhipAssembly(-1);
  whipPivotL.visible = false;
  leftArmRig.hand.add(whipPivotL);

  const reinL = new THREE.Mesh(geo.jReinSpanGeo, leatherMat);
  const reinR = new THREE.Mesh(geo.jReinSpanGeo, leatherMat);
  bodyPivot.add(reinL, reinR);

  const shadowTex = trackTex(createContactShadowTexture());
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    })
  );
  const contactShadow = new THREE.Mesh(geo.shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.025, 0);
  root.add(contactShadow);

  const builtRig: HorseRig = {
    root,
    bodyPivot,
    chestGroup,
    neckPivot,
    headPivot,
    earL,
    earR,
    maneSegments,
    tailSegments,
    legs,
    jockeyPivot,
    jockeyTorso,
    jockeyHead,
    jockeyArmL,
    jockeyArmR,
    whipPivot,
    whipPivotL,
    contactShadow,
    coatMaterials: [coatMat, upperLimbCoatMat, headMat, lowerLegMat, whiteMarkMat],
    coatShaderUniforms,
    jockeySilkMaterial: silkMat,
    setHorseColor: (hex: string | null) => {
      if (!hex) {
        coatShaderUniforms.forEach((u) => {
          u.uCoatRecolorOn.value = 0.0;
          u.uRimColor.value.copy(coatBaseColor).lerp(new THREE.Color('#fff5ea'), 0.24);
        });
        coatMat.sheenColor.copy(coatSheenColor);
        upperLimbCoatMat.sheenColor.copy(coatSheenColor);
        headMat.sheenColor.copy(coatSheenColor);
        return;
      }
      const nextColor = new THREE.Color(hex);
      const nextRim = nextColor.clone().lerp(new THREE.Color('#fff5ea'), 0.24);
      coatShaderUniforms.forEach((u) => {
        u.uCoatTargetColor.value.copy(nextColor);
        u.uCoatRecolorOn.value = 1.0;
        u.uRimColor.value.copy(nextRim);
      });
      coatMat.sheenColor.copy(nextRim);
      upperLimbCoatMat.sheenColor.copy(nextRim);
      headMat.sheenColor.copy(nextRim);
    },
    setSilkColor: (hex: string | null) => {
      if (!hex) {
        silkShaderUniforms.forEach((u) => {
          u.uSilkRecolorOn.value = 0.0;
        });
        return;
      }
      const nextSilk = new THREE.Color(hex);
      silkShaderUniforms.forEach((u) => {
        u.uSilkTargetColor.value.copy(nextSilk);
        u.uSilkRecolorOn.value = 1.0;
      });
    },
    lodGroup: bodyLod,
    updateLod: (camera: THREE.Camera) => {
      for (let i = 0; i < lodList.length; i++) {
        lodList[i].update(camera);
      }
    },
    dispose: () => {
      skeleton.dispose();
      disposableMaterials.forEach((m) => m.dispose());
      retainedTextures.forEach((t) => releaseTexture(t));
      releaseCachedGeometries(cacheKey);
    },
  };

  rigAnimExtrasMap.set(builtRig, {
    chestBone,
    neckBaseBone,
    neckPollBone,
    skeleton,
    lodList,
    ...eyeParts,
    blinkSeed: (raceNumber * 1.37 + horse.id.length * 0.61) % 4.2,
    bulkScale,
    bodyLength,
    baseRoughness,
    baseClearcoat,
    baseSheen,
    baseEnv,
    headSlopeZ: headEyeSlopeZ,
    jPelvis,
    jLegL,
    jLegR,
    jElbowL: leftArmRig.elbow,
    jElbowR: rightArmRig.elbow,
    jHandL: leftArmRig.hand,
    jHandR: rightArmRig.hand,
    whipPivotL,
    bitAnchorL,
    bitAnchorR,
    reinL,
    reinR,
    prevElapsedSec: 0,
    prevSuspension: 0,
    maneSpringPos: 0,
    maneSpringVel: 0,
    tailLiftPos: 0,
    tailLiftVel: 0,
    tailSwayPos: 0,
    tailSwayVel: 0,
    jockeyBouncePos: 0,
    jockeyBounceVel: 0,
    animInitialized: false,
    smoothMovingBlend: 0,
    smoothSpeedKmh: 0,
    smoothSprintBlend: 0,
    smoothCooldownBlend: 0,
    smoothFatigueBlend: 0,
    smoothReinBlend: 0,
    smoothGateBreakBlend: 0,
    smoothCelebrateBlend: 0,
    smoothLeadBlend: 0,
    smoothSpineBendYaw: 0,
    smoothSpineFlexZ: 0,
    smoothAmpScale: 0.5,
    smoothBodyPitch: 0,
    smoothBodyRoll: 0,
    smoothNeckPitch: 0,
    smoothHeadPitch: 0,
    smoothHeadYaw: 0,
    smoothEarPin: -0.14,
    smoothBodyY: 1.2 * legLength,
    smoothJPelvisX: -0.04,
    smoothJPelvisY: 0.07,
    smoothJPelvisTilt: -0.22,
    smoothJTorsoCrouch: -0.58,
    smoothJTorsoYaw: 0,
    smoothJHeelDrop: 0.08,
    smoothJArmLX: -0.10,
    smoothJArmLY: 0,
    smoothJArmLZ: 0.72,
    smoothJArmRX: 0.10,
    smoothJArmRY: 0,
    smoothJArmRZ: 0.72,
    smoothJElbowL: 0.92,
    smoothJElbowR: 0.92,
    smoothJHandL: 0,
    smoothJHandR: 0,
    smoothJWhipX: -0.18,
    smoothJWhipY: -0.22,
    smoothJWhipZ: 0.46,
    smoothJHeadYaw: 0,
    smoothJHeadPitch: 0.46,
  });

  return builtRig;
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const HorseMaterials = {
  updateSweatAndWetness(rig: HorseRig, stamina: number, surfaceWet: number) {
    const extras = rigAnimExtrasMap.get(rig);
    const baseRough = extras?.baseRoughness ?? 0.78;
    const baseClear = extras?.baseClearcoat ?? 0.0;
    const baseSheen = extras?.baseSheen ?? 0.20;
    const baseEnv = extras?.baseEnv ?? 0.14;
    const sweatLevel = Math.max(0, Math.min(1, (62 - stamina) / 52));
    const coatSheenBoost = Math.max(surfaceWet * 0.80, sweatLevel * 0.62);
    for (const m of rig.coatMaterials) {
      m.roughness = Math.max(0.38, baseRough - coatSheenBoost * 0.30);
      m.clearcoat = Math.min(0.24, baseClear + coatSheenBoost * 0.20);
      m.sheen = baseSheen + sweatLevel * 0.12;
      m.envMapIntensity = baseEnv + coatSheenBoost * 0.16;
    }
    return { sweatLevel, coatSheenBoost };
  },
};

function stepDampedSpring(
  pos: number,
  vel: number,
  target: number,
  impulse: number,
  stiffness: number,
  damping: number,
  dt: number
): [number, number] {
  const acc = (target - pos) * stiffness - vel * damping + impulse;
  const nextVel = Math.max(-12, Math.min(12, vel + acc * dt));
  const nextPos = Math.max(-1.4, Math.min(1.4, pos + nextVel * dt));
  return [nextPos, nextVel];
}

export const ManeTailPhysics = {
  update(
    rig: HorseRig,
    elapsedSec: number,
    stridePhase: number,
    speedRatio: number,
    isIdle: boolean,
    neckPitch: number,
    dt = 0.016,
    verticalAccel = 0,
    cornerRoll = 0
  ) {
    const extras = rigAnimExtrasMap.get(rig);
    const twoPi = Math.PI * 2;
    const p = stridePhase * twoPi;

    if (extras && dt > 0) {
      const mTarget = isIdle ? 0 : -speedRatio * 0.10 - neckPitch * 0.12;
      const [mPos, mVel] = stepDampedSpring(
        extras.maneSpringPos,
        extras.maneSpringVel,
        mTarget,
        -verticalAccel * 0.36,
        72,
        10.5,
        dt
      );
      extras.maneSpringPos = mPos;
      extras.maneSpringVel = mVel;

      const tTargetLift = isIdle ? -0.16 : -0.44 - speedRatio * 0.20;
      const [tlPos, tlVel] = stepDampedSpring(
        extras.tailLiftPos,
        extras.tailLiftVel,
        tTargetLift,
        -verticalAccel * 0.42,
        58,
        8.6,
        dt
      );
      extras.tailLiftPos = tlPos;
      extras.tailLiftVel = tlVel;

      const [tsPos, tsVel] = stepDampedSpring(
        extras.tailSwayPos,
        extras.tailSwayVel,
        cornerRoll * 0.85,
        0,
        46,
        7.5,
        dt
      );
      extras.tailSwayPos = tsPos;
      extras.tailSwayVel = tsVel;
    }

    const springMane = extras?.maneSpringPos ?? 0;
    const springTailLift = extras?.tailLiftPos ?? (isIdle ? -0.16 : -0.52);
    const springTailSway = extras?.tailSwayPos ?? 0;

    if (isIdle) {
      rig.maneSegments.forEach((m, i) => {
        m.rotation.x = 0.26 + Math.sin(elapsedSec * 1.8 + i * 0.45) * 0.020;
        m.rotation.z = -0.04 + springMane * 0.15 + Math.sin(elapsedSec * 1.4 + i * 0.3) * 0.012;
      });
      const swishCycle = Math.sin(elapsedSec * 1.15);
      const swishBurst = Math.pow(Math.max(0, swishCycle), 6) * Math.sin(elapsedSec * 6.5);
      if (rig.tailSegments[0]) {
        rig.tailSegments[0].rotation.set(
          swishBurst * 0.22,
          0,
          springTailLift + Math.sin(elapsedSec * 1.8) * 0.03
        );
      }
      if (rig.tailSegments[1]) {
        rig.tailSegments[1].rotation.set(
          swishBurst * 0.32,
          0,
          0.12 + Math.sin(elapsedSec * 2.1 - 0.6) * 0.04
        );
      }
      if (rig.tailSegments[2]) {
        rig.tailSegments[2].rotation.set(
          swishBurst * 0.36,
          0,
          0.10 + Math.sin(elapsedSec * 2.3 - 1.2) * 0.04
        );
      }
      return;
    }

    const windForce = 0.52 + speedRatio * 0.96;
    const flutterFreq = 11.8 + speedRatio * 8.4;
    rig.maneSegments.forEach((m, i) => {
      const phaseLag = i * 0.36;
      const sideFlutter = Math.sin(elapsedSec * flutterFreq + phaseLag) * 0.065 * windForce;
      const strideLift = Math.sin(p - phaseLag * 0.5) * 0.045 * speedRatio + springMane;
      m.rotation.x = 0.24 + sideFlutter + springTailSway * 0.18;
      m.rotation.z = -0.04 - speedRatio * 0.11 + strideLift;
    });

    if (rig.tailSegments[0]) {
      rig.tailSegments[0].rotation.set(
        springTailSway + Math.sin(elapsedSec * 4.8) * 0.03 * windForce,
        0,
        springTailLift + Math.sin(p) * 0.055
      );
    }
    if (rig.tailSegments[1]) {
      rig.tailSegments[1].rotation.set(
        springTailSway * 0.65 + Math.sin(elapsedSec * 7.4 - 0.45) * 0.055 * windForce,
        0,
        0.22 + springMane * 0.14 + Math.sin(elapsedSec * 10.5 - 0.35) * 0.065 * windForce
      );
    }
    if (rig.tailSegments[2]) {
      rig.tailSegments[2].rotation.set(
        springTailSway * 0.45 + Math.cos(elapsedSec * 9.0 - 1.0) * 0.075 * windForce,
        0,
        0.16 + springMane * 0.16 + Math.sin(elapsedSec * 12.2 - 0.95) * 0.08 * windForce
      );
    }
  },
};

// Preallocated module scratch math objects -> ZERO per-frame GC allocations
const _invBodyWorld = new THREE.Matrix4();
const _reinBasis = new THREE.Matrix4();
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vDelta = new THREE.Vector3();
const _vXAxis = new THREE.Vector3();
const _vZAxis = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vLocalHip = new THREE.Vector3();
const _vLocalFoot = new THREE.Vector3();
const _vStirrupOffset = new THREE.Vector3(0.016, -0.015, 0);
const _qChest = new THREE.Quaternion();
const _qNeck = new THREE.Quaternion();
const _eTmp = new THREE.Euler();
const _vNeckOffset = new THREE.Vector3();

function orientReinMesh(
  mesh: THREE.Mesh,
  startWorld: THREE.Vector3,
  endWorld: THREE.Vector3,
  bodyInvMatrix: THREE.Matrix4
) {
  _vStart.copy(startWorld).applyMatrix4(bodyInvMatrix);
  _vEnd.copy(endWorld).applyMatrix4(bodyInvMatrix);
  _vDelta.subVectors(_vEnd, _vStart);
  const len = _vDelta.length();
  if (len < 0.001) return;
  mesh.position.copy(_vStart);
  mesh.scale.set(1, len, 1);
  _vDelta.divideScalar(len); // local +Y along rein
  _vXAxis.crossVectors(_vDelta, _vUp);
  const xLen = _vXAxis.length();
  if (xLen < 1e-4) {
    _vXAxis.set(0, 0, 1);
  } else {
    _vXAxis.divideScalar(xLen);
  }
  _vZAxis.crossVectors(_vXAxis, _vDelta).normalize(); // local +Z upward so local -Z sags with gravity
  _reinBasis.makeBasis(_vXAxis, _vDelta, _vZAxis);
  mesh.quaternion.setFromRotationMatrix(_reinBasis);
}

function solveJockeyLegIK(
  leg: JockeyLimbRig,
  pelvisPos: THREE.Vector3,
  bootHeelDropRad: number,
  targetRollRad: number
) {
  const L1 = 0.34;
  const L2 = 0.34;

  _vLocalFoot.copy(leg.footRestingOffset);
  _vLocalFoot.z += Math.max(-0.03, Math.min(0.03, targetRollRad * 0.12));

  _vLocalHip.set(
    pelvisPos.x + leg.hip.position.x,
    pelvisPos.y + leg.hip.position.y,
    pelvisPos.z + leg.hip.position.z
  );

  const dx = _vLocalFoot.x - _vLocalHip.x;
  const dy = _vLocalFoot.y - _vLocalHip.y;
  const maxReach = L1 + L2 - 0.008;
  const dist = Math.max(0.16, Math.min(maxReach, Math.hypot(dx, dy)));

  const cosKnee = Math.max(-0.98, Math.min(0.98, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2)));
  const kneeInterior = Math.acos(cosKnee);
  const kneeFlex = Math.PI - kneeInterior;

  const baseDirAngle = Math.atan2(dx, -dy);
  const cosAlpha = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
  const alpha = Math.acos(cosAlpha);

  const hipPitchZ = baseDirAngle + alpha;
  const kneePitchZ = -kneeFlex;

  leg.hip.rotation.set(0, 0, hipPitchZ);
  leg.knee.rotation.set(0, 0, kneePitchZ);
  leg.ankle.rotation.set(0, 0, -(hipPitchZ + kneePitchZ) + bootHeelDropRad);

  leg.stirrupIron.position.copy(_vLocalFoot).add(_vStirrupOffset);
  _vDelta.subVectors(leg.stirrupIron.position, leg.stirrupBarPos);
  const strapLen = _vDelta.length();
  if (strapLen > 0.01) {
    leg.stirrupLeather.position.copy(leg.stirrupBarPos);
    leg.stirrupLeather.scale.set(1, strapLen, 1);
    _vDelta.divideScalar(strapLen);
    leg.stirrupLeather.quaternion.setFromUnitVectors(_vUp, _vDelta);
  }
}

function computeLegLowestPointRelBody(
  leg: LegRig,
  bodyPitch: number,
  bodyRoll: number
): number {
  const th1 = leg.hip.rotation.z;
  const c1 = Math.cos(th1);
  const s1 = Math.sin(th1);
  const kx = leg.hip.position.x + leg.knee.position.x * c1 - leg.knee.position.y * s1;
  const ky = leg.hip.position.y + leg.knee.position.x * s1 + leg.knee.position.y * c1;

  const th2 = th1 + leg.knee.rotation.z;
  const c2 = Math.cos(th2);
  const s2 = Math.sin(th2);
  const ax = kx + leg.ankle.position.x * c2 - leg.ankle.position.y * s2;
  const ay = ky + leg.ankle.position.x * s2 + leg.ankle.position.y * c2;

  const th3 = th2 + leg.ankle.rotation.z;
  const c3 = Math.cos(th3);
  const s3 = Math.sin(th3);
  const hx = ax + leg.hoofMesh.position.x * c3 - leg.hoofMesh.position.y * s3;
  const hy = ay + leg.hoofMesh.position.x * s3 + leg.hoofMesh.position.y * c3;

  const th4 = th3 + leg.hoofMesh.rotation.z;
  const c4 = Math.cos(th4);
  const s4 = Math.sin(th4);

  const cb = Math.cos(bodyPitch);
  const sb = Math.sin(bodyPitch);

  const tx = hx + 0.092 * c4 + 0.090 * s4;
  const ty = hy + 0.092 * s4 - 0.090 * c4;
  const toeY = tx * sb + ty * cb;

  const lx = hx - 0.012 * c4 + 0.090 * s4;
  const ly = hy - 0.012 * s4 - 0.090 * c4;
  const heelY = lx * sb + ly * cb;

  const zRollDrop = Math.sin(Math.abs(bodyRoll)) * Math.abs(leg.hip.position.z);
  return Math.min(toeY, heelY) * Math.cos(bodyRoll) - zRollDrop;
}

function computeLowestHoofRelBody(
  rig: HorseRig,
  bodyPitch: number,
  bodyRoll: number
): number {
  const yFL = computeLegLowestPointRelBody(rig.legs.FL, bodyPitch, bodyRoll);
  const yFR = computeLegLowestPointRelBody(rig.legs.FR, bodyPitch, bodyRoll);
  const yRL = computeLegLowestPointRelBody(rig.legs.RL, bodyPitch, bodyRoll);
  const yRR = computeLegLowestPointRelBody(rig.legs.RR, bodyPitch, bodyRoll);
  return Math.min(yFL, yFR, yRL, yRR);
}

export function updateHorseRigAnimation(
  rig: HorseRig,
  params: {
    animState: HorseAnimState;
    stridePhase: number;
    speedKmh: number;
    curvature: number;
    jockeyLean: number;
    jockeyLookYaw: number;
    jockeyCelebrate: number;
    isWet: boolean;
    legLength: number;
    elapsedSec: number;
    stamina?: number;
    isCheckingRein?: boolean;
    accelerationMs2?: number;
    wetnessLevel?: number;
    bodyLength?: number;
    sprintRemaining?: number;
    whipSide?: 'left' | 'right';
  }
) {
  const {
    animState,
    stridePhase,
    speedKmh,
    curvature,
    jockeyLean,
    jockeyLookYaw,
    jockeyCelebrate,
    isWet,
    legLength,
    elapsedSec,
    stamina = 100,
    isCheckingRein = false,
    accelerationMs2 = 0,
    wetnessLevel,
    bodyLength = 1.0,
    sprintRemaining,
    whipSide = 'right',
  } = params;

  const extras = rigAnimExtrasMap.get(rig);
  const effectiveBodyLen = extras?.bodyLength ?? bodyLength;
  const bulkScale = extras?.bulkScale ?? 1.0;

  const surfaceWet = wetnessLevel ?? (isWet ? 1.0 : 0.0);
  const { sweatLevel } = HorseMaterials.updateSweatAndWetness(rig, stamina, surfaceWet);
  const effortLevel = Math.max(
    0.08,
    Math.min(1, speedKmh / 63 + (animState === 'sprint' || animState === 'finish_drive' ? 0.18 : 0))
  );

  for (const u of rig.coatShaderUniforms) {
    u.uStridePhase.value = stridePhase;
    u.uEffort.value = effortLevel;
    u.uSweat.value = sweatLevel;
    u.uWetness.value = surfaceWet;
    u.uTime.value = elapsedSec;
  }

  if (extras) {
    const blinkCycle = (elapsedSec + extras.blinkSeed) % 3.85;
    const blinkClose =
      blinkCycle < 0.15 ? Math.sin((blinkCycle / 0.15) * Math.PI) : 0;
    const gazeYaw =
      animState === 'gate_wait'
        ? Math.sin(elapsedSec * 0.9 + extras.blinkSeed) * 0.08
        : curvature > 0
          ? -Math.min(0.10, curvature * 12)
          : Math.sin(elapsedSec * 1.4 + extras.blinkSeed) * 0.03;

    if (extras.eyelidUpperL) {
      extras.eyelidUpperL.rotation.z = -blinkClose * 0.72;
    }
    if (extras.eyelidUpperR) {
      extras.eyelidUpperR.rotation.z = -blinkClose * 0.72;
    }
    if (extras.eyelidLowerL) {
      extras.eyelidLowerL.rotation.z = blinkClose * 0.22;
    }
    if (extras.eyelidLowerR) {
      extras.eyelidLowerR.rotation.z = blinkClose * 0.22;
    }
    if (extras.eyeIrisL) {
      extras.eyeIrisL.rotation.y = (Math.PI * 0.5 - 0.25) + gazeYaw;
    }
    if (extras.eyeIrisR) {
      extras.eyeIrisR.rotation.y = -(Math.PI * 0.5 - 0.25) + gazeYaw;
    }
  }

  const dt = extras
    ? extras.animInitialized
      ? Math.max(0.001, Math.min(0.05, elapsedSec - extras.prevElapsedSec || 0.016))
      : 0.016
    : 0.016;
  if (extras) {
    extras.prevElapsedSec = elapsedSec;
  }

  const rawIsMoving = animState !== 'gate_wait' && speedKmh >= 1.8;
  const targetMovingBlend = rawIsMoving ? 1 : 0;
  const targetSpeedKmh = rawIsMoving ? speedKmh : 0;
  const targetSprintBlend = rawIsMoving && (animState === 'sprint' || animState === 'finish_drive') ? 1 : 0;
  const targetCooldownBlend = rawIsMoving && animState === 'cooldown' ? 1 : 0;
  const targetFatigueBlend =
    rawIsMoving && targetCooldownBlend < 0.5 && (animState === 'fatigued' || stamina < 24) ? 1 : 0;
  const targetReinBlend = rawIsMoving && isCheckingRein ? 1 : 0;
  const targetGateBreakBlend =
    rawIsMoving && (animState === 'gate_break' || (speedKmh < 38 && accelerationMs2 > 2.2)) ? 1 : 0;
  const targetCelebrateBlend = rawIsMoving ? THREE.MathUtils.clamp(jockeyCelebrate, 0, 1) : 0;

  // Dynamic gallop lead selection: Left lead on left-hand oval turns, flying lead switch on sprints/straightaways
  const turnSign = THREE.MathUtils.clamp(curvature * 24, -1, 1);
  let targetLeadBlend = extras ? (extras.smoothLeadBlend > 0.5 ? 1 : 0) : 0;
  if (!rawIsMoving) {
    targetLeadBlend = 0;
  } else if (turnSign > 0.14) {
    targetLeadBlend = 0; // Inside left lead on left turns
  } else if (turnSign < -0.14) {
    targetLeadBlend = 1; // Inside right lead on right bends
  } else if (targetSprintBlend > 0.5 || animState === 'finish_drive' || stamina < 46) {
    targetLeadBlend = 1; // Fresh right lead change down the homestretch / under fatigue
  } else if (targetGateBreakBlend > 0.5) {
    targetLeadBlend = ((extras?.blinkSeed ?? 0) % 2) > 1 ? 1 : 0;
  } else if (!extras || !extras.animInitialized) {
    targetLeadBlend = ((extras?.blinkSeed ?? 0) > 2.1) ? 1 : 0;
  }

  let movingBlend = targetMovingBlend;
  let effSpeedKmh = targetSpeedKmh;
  let sprintBlend = targetSprintBlend;
  let cooldownBlend = targetCooldownBlend;
  let fatigueBlend = targetFatigueBlend;
  let reinBlend = targetReinBlend;
  let gateBreakBlend = targetGateBreakBlend;
  let celebrateBlend = targetCelebrateBlend;
  let leadBlend = targetLeadBlend;

  if (extras) {
    if (!extras.animInitialized) {
      extras.smoothMovingBlend = targetMovingBlend;
      extras.smoothSpeedKmh = targetSpeedKmh;
      extras.smoothSprintBlend = targetSprintBlend;
      extras.smoothCooldownBlend = targetCooldownBlend;
      extras.smoothFatigueBlend = targetFatigueBlend;
      extras.smoothReinBlend = targetReinBlend;
      extras.smoothGateBreakBlend = targetGateBreakBlend;
      extras.smoothCelebrateBlend = targetCelebrateBlend;
      extras.smoothLeadBlend = targetLeadBlend;
    } else {
      extras.smoothMovingBlend = THREE.MathUtils.damp(extras.smoothMovingBlend, targetMovingBlend, 7.5, dt);
      extras.smoothSpeedKmh = THREE.MathUtils.damp(extras.smoothSpeedKmh, targetSpeedKmh, 8.5, dt);
      extras.smoothSprintBlend = THREE.MathUtils.damp(extras.smoothSprintBlend, targetSprintBlend, 7.2, dt);
      extras.smoothCooldownBlend = THREE.MathUtils.damp(extras.smoothCooldownBlend, targetCooldownBlend, 4.8, dt);
      extras.smoothFatigueBlend = THREE.MathUtils.damp(extras.smoothFatigueBlend, targetFatigueBlend, 4.2, dt);
      extras.smoothReinBlend = THREE.MathUtils.damp(extras.smoothReinBlend, targetReinBlend, 8.5, dt);
      extras.smoothGateBreakBlend = THREE.MathUtils.damp(extras.smoothGateBreakBlend, targetGateBreakBlend, 6.8, dt);
      extras.smoothCelebrateBlend = THREE.MathUtils.damp(extras.smoothCelebrateBlend, targetCelebrateBlend, 5.5, dt);
      // Perform flying lead change cleanly as horse enters suspension phase or smoothly across strides
      const leadDamp = stridePhase > 0.56 || stridePhase < 0.08 ? 4.8 : 2.1;
      extras.smoothLeadBlend = THREE.MathUtils.damp(extras.smoothLeadBlend, targetLeadBlend, leadDamp, dt);
    }
    movingBlend = extras.smoothMovingBlend;
    effSpeedKmh = extras.smoothSpeedKmh;
    sprintBlend = extras.smoothSprintBlend;
    cooldownBlend = extras.smoothCooldownBlend;
    fatigueBlend = extras.smoothFatigueBlend;
    reinBlend = extras.smoothReinBlend;
    gateBreakBlend = extras.smoothGateBreakBlend;
    celebrateBlend = extras.smoothCelebrateBlend;
    leadBlend = extras.smoothLeadBlend;
  }

  // Rich per-horse seeded idle pose baselines (gate wait / paddock life: breathing, weight shifts, ear radar, pawing)
  const seedPhase = extras?.blinkSeed ?? 0;
  const idleT = elapsedSec + seedPhase * 1.4;
  const breathPhase = idleT * 2.25;
  const breath = Math.sin(breathPhase) * 0.010;
  const idleRibExpand = 1 + Math.sin(breathPhase) * 0.018;
  const idleRoll = Math.sin(idleT * 0.72) * 0.016;
  const idlePitch = Math.sin(idleT * 0.95) * 0.012;
  const headNodWave = Math.sin(idleT * 1.55) * 0.056 + Math.pow(Math.max(0, Math.sin(idleT * 0.42)), 8) * 0.095;
  const idleNeckPitch = headNodWave;
  const idleNeckYaw = Math.sin(idleT * 0.62) * 0.055;
  const idleHeadYaw = Math.sin(idleT * 0.96) * 0.145;
  const idleHeadPitch = Math.sin(idleT * 2.05) * 0.048 - Math.pow(Math.max(0, Math.sin(idleT * 0.42)), 8) * 0.07;

  // Periodic natural forefoot impatient pawing during gate_wait / studio idle
  const pawCycle = idleT % 6.4;
  const pawEnvelope = pawCycle < 1.35 ? Math.sin((pawCycle / 1.35) * Math.PI) : 0;
  const pawWave = pawEnvelope * Math.sin(pawCycle * Math.PI * 3.1);
  const pawForeHip = Math.max(0, pawWave) * 0.34;
  const pawForeKnee = -Math.max(0, pawWave) * 0.56;
  const pawForeAnkle = Math.max(0, pawWave) * 0.24;

  // Locomotion targets (continuous 4-gait Walk -> Trot -> Canter -> Gallop blend)
  const twoPi = Math.PI * 2;
  const p = stridePhase * twoPi;
  const speedRatio = Math.max(0.14, Math.min(1.20, effSpeedKmh / 62));

  const walkToTrot = smoothstepRange(9, 18, effSpeedKmh);
  const trotToCanter = smoothstepRange(23, 33, effSpeedKmh);
  const canterToGallop = smoothstepRange(39, 49, effSpeedKmh);

  const walkWeight = 1 - walkToTrot;
  const trotWeight = walkToTrot * (1 - trotToCanter);
  const canterWeight = trotToCanter * (1 - canterToGallop);
  const gallopWeight = canterToGallop;
  const asymmetricWeight = canterWeight + gallopWeight;

  const isAccelerating =
    animState === 'gate_break' || animState === 'accelerate' || accelerationMs2 > 1.25;

  const baseStateAmp =
    1.04 +
    sprintBlend * (1.36 - 1.04) +
    gateBreakBlend * (1.22 - 1.04) +
    cooldownBlend * (0.64 - 1.04) +
    fatigueBlend * (0.76 - 1.04) * (1 - cooldownBlend) * (1 - sprintBlend);
  const targetAmpScale = baseStateAmp * (0.40 + speedRatio * 0.68);
  const ampScale = extras
    ? extras.animInitialized
      ? (extras.smoothAmpScale = THREE.MathUtils.damp(extras.smoothAmpScale, targetAmpScale, 7.0, dt))
      : (extras.smoothAmpScale = targetAmpScale)
    : targetAmpScale;

  // Dual-suspension thoroughbred vertical wave: main airborne flight + subtle gathered-vs-extended rebound
  const gallopAmpCoef =
    0.158 + sprintBlend * (0.186 - 0.158) + gateBreakBlend * (0.125 - 0.158) + cooldownBlend * (0.070 - 0.158);
  const trotBounce = Math.abs(Math.sin(p)) * 0.046 * trotWeight;
  const gatheredPulse = Math.max(0, Math.sin(p - 4.55)) * 0.036 * gallopWeight;
  const gallopLift = Math.max(0, Math.sin(p - 3.05)) * gallopAmpCoef * asymmetricWeight;
  const suspensionLift =
    (gallopLift + gatheredPulse + trotBounce + (0.018 + Math.sin(p * 2 - 0.4) * 0.014) * asymmetricWeight) *
    ampScale *
    movingBlend;

  const verticalVelocity = extras ? (suspensionLift - extras.prevSuspension) / dt : 0;
  if (extras) {
    extras.prevSuspension = suspensionLift;
  }

  // Spine pitch + gate-break deep hind-drive inclination + fatigue subtle wobble
  const pitchAmp = 0.078 + sprintBlend * (0.094 - 0.078) + gateBreakBlend * (0.088 - 0.078) + cooldownBlend * (0.038 - 0.078);
  const gatePitchBias = -0.055 * gateBreakBlend;
  const cooldownPitchBias = 0.024 * cooldownBlend;
  const locoBodyPitch =
    (Math.sin(p - 2.40) * pitchAmp + 0.014 * Math.sin(2 * p - 3.8)) * asymmetricWeight * ampScale +
    Math.sin(p * 2) * 0.016 * trotWeight * ampScale +
    gatePitchBias +
    cooldownPitchBias;

  const leadRollSign = 1 - 2 * leadBlend; // +1 on left lead, -1 on right lead
  const fatiguedWeave = fatigueBlend * Math.sin(p * 0.5) * 0.026 * (1 - cooldownBlend);
  const locoRoll =
    (Math.abs(curvature) > 0.0005 ? -THREE.MathUtils.clamp(curvature * 21.5 * speedRatio, -0.22, 0.22) : 0) +
    Math.sin(p - 1.1) * 0.015 * leadRollSign * asymmetricWeight +
    fatiguedWeave;

  const targetBodyPitch = THREE.MathUtils.lerp(idlePitch, locoBodyPitch, movingBlend);
  const targetBodyRoll = THREE.MathUtils.lerp(idleRoll, locoRoll, movingBlend);
  const bodyPitch = extras
    ? extras.animInitialized
      ? (extras.smoothBodyPitch = THREE.MathUtils.damp(extras.smoothBodyPitch, targetBodyPitch, 14.0, dt))
      : (extras.smoothBodyPitch = targetBodyPitch)
    : targetBodyPitch;
  const bodyRoll = extras
    ? extras.animInitialized
      ? (extras.smoothBodyRoll = THREE.MathUtils.damp(extras.smoothBodyRoll, targetBodyRoll, 9.0, dt))
      : (extras.smoothBodyRoll = targetBodyRoll)
    : targetBodyRoll;

  rig.bodyPivot.rotation.set(bodyRoll, 0, bodyPitch);

  // Articulated spine flexion/extension (gathered arch vs extended reach) & lateral corner bend
  const targetSpineFlexZ =
    movingBlend *
    ((Math.sin(p - 2.15) * (0.044 + sprintBlend * 0.012) - 0.014 * gateBreakBlend + 0.010 * cooldownBlend) *
      asymmetricWeight *
      Math.min(1.15, ampScale));
  const targetSpineBendYaw =
    movingBlend *
    (turnSign * 0.044 * Math.min(1.0, speedRatio) +
      Math.sin(p - 0.8) * 0.015 * leadRollSign * asymmetricWeight);

  const spineFlexZ = extras
    ? extras.animInitialized
      ? (extras.smoothSpineFlexZ = THREE.MathUtils.damp(extras.smoothSpineFlexZ, targetSpineFlexZ, 12.0, dt))
      : (extras.smoothSpineFlexZ = targetSpineFlexZ)
    : targetSpineFlexZ;
  const spineBendYaw = extras
    ? extras.animInitialized
      ? (extras.smoothSpineBendYaw = THREE.MathUtils.damp(extras.smoothSpineBendYaw, targetSpineBendYaw, 8.5, dt))
      : (extras.smoothSpineBendYaw = targetSpineBendYaw)
    : targetSpineBendYaw;

  const locoBreathScale = 1 + Math.sin(p) * 0.028 * effortLevel;
  const finalBreathScale = THREE.MathUtils.lerp(idleRibExpand, locoBreathScale, movingBlend);
  rig.chestGroup.scale.set(1, finalBreathScale, finalBreathScale);
  rig.chestGroup.rotation.z = spineFlexZ * 1.05;

  const shadowScale = 1 - suspensionLift * 1.35;
  rig.contactShadow.scale.set(shadowScale, 1, shadowScale);
  (rig.contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
    0.20,
    0.58 - suspensionLift * 1.35
  );

  // Smooth S-wave neck, head & ears blending across Idle <-> Gate Break <-> Cruise <-> Sprint <-> Cooldown
  const cruiseNeckBase = -0.075 * asymmetricWeight + 0.015 * walkWeight;
  const locoNeckBase =
    cruiseNeckBase +
    sprintBlend * (-0.185 - cruiseNeckBase) +
    gateBreakBlend * (-0.155 - cruiseNeckBase) * (1 - sprintBlend) +
    cooldownBlend * (0.115 - cruiseNeckBase) +
    fatigueBlend * (-0.105 - cruiseNeckBase) * (1 - sprintBlend) * (1 - cooldownBlend) +
    reinBlend * 0.175;
  const neckOscAmp =
    0.076 + sprintBlend * (0.092 - 0.076) + gateBreakBlend * (0.088 - 0.076) + cooldownBlend * (0.048 - 0.076);
  const neckOsc =
    ((Math.sin(p - 1.85) + 0.16 * Math.sin(2 * p - 3.4)) * neckOscAmp * asymmetricWeight +
      Math.sin(p * 2) * 0.042 * walkWeight) *
    ampScale;
  const targetNeckPitch = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(idleNeckPitch, locoNeckBase + neckOsc, movingBlend),
    -0.27,
    0.25
  );
  const neckPitch = extras
    ? extras.animInitialized
      ? (extras.smoothNeckPitch = THREE.MathUtils.damp(extras.smoothNeckPitch, targetNeckPitch, 9.0, dt))
      : (extras.smoothNeckPitch = targetNeckPitch)
    : targetNeckPitch;
  const neckYaw = THREE.MathUtils.lerp(
    idleNeckYaw,
    turnSign * 0.068 * Math.min(1.0, speedRatio) - Math.sin(p - 0.9) * 0.012 * leadRollSign * asymmetricWeight,
    movingBlend
  );

  // Synchronize Skinned chestBone + neckBaseBone and non-skinned neckPivot (mane + headPivot) 1:1
  if (extras) {
    extras.chestBone.rotation.set(bodyRoll * 0.12 * movingBlend, spineBendYaw, spineFlexZ);
    extras.neckBaseBone.rotation.set(0, neckYaw, neckPitch);
    _eTmp.set(bodyRoll * 0.12 * movingBlend, spineBendYaw, spineFlexZ);
    _qChest.setFromEuler(_eTmp);
    _vNeckOffset.set(0.38, 0.105, 0).applyQuaternion(_qChest);
    rig.neckPivot.position.set(
      (0.24 + _vNeckOffset.x) * effectiveBodyLen,
      _vNeckOffset.y * bulkScale,
      _vNeckOffset.z * bulkScale
    );
    _eTmp.set(0, neckYaw, neckPitch);
    _qNeck.setFromEuler(_eTmp);
    _qChest.multiply(_qNeck);
    rig.neckPivot.quaternion.copy(_qChest);
  } else {
    rig.neckPivot.rotation.set(0, neckYaw, neckPitch);
  }

  const locoHeadBase =
    0.11 +
    sprintBlend * (0.24 - 0.11) +
    gateBreakBlend * (0.18 - 0.11) * (1 - sprintBlend) +
    cooldownBlend * (-0.08 - 0.11) -
    reinBlend * 0.16;
  const targetHeadPitch = THREE.MathUtils.lerp(
    idleHeadPitch,
    locoHeadBase - neckOsc * 0.78 + fatigueBlend * Math.sin(p) * 0.08 * (1 - cooldownBlend),
    movingBlend
  );
  const locoHeadYaw =
    turnSign * 0.075 * Math.min(1.0, speedRatio) +
    fatigueBlend * Math.sin(p * 0.5) * 0.085 +
    cooldownBlend * Math.sin(elapsedSec * 1.6 + seedPhase) * 0.095;
  const targetHeadYaw = THREE.MathUtils.lerp(idleHeadYaw, locoHeadYaw, movingBlend);
  const headPitch = extras
    ? extras.animInitialized
      ? (extras.smoothHeadPitch = THREE.MathUtils.damp(extras.smoothHeadPitch, targetHeadPitch, 9.5, dt))
      : (extras.smoothHeadPitch = targetHeadPitch)
    : targetHeadPitch;
  const headYaw = extras
    ? extras.animInitialized
      ? (extras.smoothHeadYaw = THREE.MathUtils.damp(extras.smoothHeadYaw, targetHeadYaw, 7.5, dt))
      : (extras.smoothHeadYaw = targetHeadYaw)
    : targetHeadYaw;
  rig.headPivot.rotation.set(0, headYaw, headPitch);

  if (extras) {
    extras.neckPollBone.rotation.set(
      0,
      turnSign * 0.045 * Math.min(1.0, speedRatio) * movingBlend + headYaw * 0.18,
      headPitch * 0.16
    );
  }

  const targetEarPin =
    -0.14 +
    sprintBlend * (-0.60 - -0.14) +
    gateBreakBlend * (-0.42 - -0.14) * (1 - sprintBlend) +
    cooldownBlend * (0.12 - -0.14);
  const earPin = extras
    ? extras.animInitialized
      ? (extras.smoothEarPin = THREE.MathUtils.damp(extras.smoothEarPin, targetEarPin, 8.0, dt))
      : (extras.smoothEarPin = targetEarPin)
    : targetEarPin;
  const idleEarLRotX = -0.20 + Math.sin(idleT * 3.8) * 0.18;
  const idleEarRRotX = 0.20 + Math.cos(idleT * 3.3) * 0.18;
  const idleEarLRotZ = -0.16 + Math.sin(idleT * 2.5) * 0.09;
  const idleEarRRotZ = -0.16 - Math.cos(idleT * 2.3) * 0.09;
  rig.earL.rotation.set(
    THREE.MathUtils.lerp(idleEarLRotX, 0, movingBlend),
    THREE.MathUtils.lerp(-0.14, 0, movingBlend),
    THREE.MathUtils.lerp(idleEarLRotZ, earPin + Math.sin(elapsedSec * 8) * 0.04, movingBlend)
  );
  rig.earR.rotation.set(
    THREE.MathUtils.lerp(idleEarRRotX, 0, movingBlend),
    THREE.MathUtils.lerp(0.14, 0, movingBlend),
    THREE.MathUtils.lerp(idleEarRRotZ, earPin - Math.sin(elapsedSec * 8) * 0.04, movingBlend)
  );

  ManeTailPhysics.update(
    rig,
    elapsedSec,
    stridePhase,
    speedRatio * movingBlend,
    movingBlend < 0.25,
    neckPitch,
    dt,
    verticalVelocity,
    bodyRoll
  );

  // Circular phase blend across Walk -> Trot -> Canter -> Gallop (smooth flying lead interpolation)
  const blendStrikeRad = (wFrac: number, tFrac: number, cFrac: number, gFrac: number) => {
    const aW = wFrac * twoPi;
    const aT = tFrac * twoPi;
    const aC = cFrac * twoPi;
    const aG = gFrac * twoPi;
    const sx =
      walkWeight * Math.cos(aW) +
      trotWeight * Math.cos(aT) +
      canterWeight * Math.cos(aC) +
      gallopWeight * Math.cos(aG);
    const sy =
      walkWeight * Math.sin(aW) +
      trotWeight * Math.sin(aT) +
      canterWeight * Math.sin(aC) +
      gallopWeight * Math.sin(aG);
    return Math.atan2(sy, sx);
  };

  const applyJointPose = (
    leg: LegRig,
    targetHipZ: number,
    targetKneeZ: number,
    targetAnkleZ: number,
    targetHoofZ: number
  ) => {
    if (!extras || !extras.animInitialized) {
      leg.hip.rotation.z = targetHipZ;
      leg.knee.rotation.z = targetKneeZ;
      leg.ankle.rotation.z = targetAnkleZ;
      leg.hoofMesh.rotation.z = targetHoofZ;
    } else {
      leg.hip.rotation.z = THREE.MathUtils.damp(leg.hip.rotation.z, targetHipZ, 28, dt);
      leg.knee.rotation.z = THREE.MathUtils.damp(leg.knee.rotation.z, targetKneeZ, 28, dt);
      leg.ankle.rotation.z = THREE.MathUtils.damp(leg.ankle.rotation.z, targetAnkleZ, 28, dt);
      leg.hoofMesh.rotation.z = THREE.MathUtils.damp(leg.hoofMesh.rotation.z, targetHoofZ, 28, dt);
    }
  };

  const animateFore = (
    leg: LegRig,
    walkFrac: number,
    trotFrac: number,
    canterFracL: number,
    canterFracR: number,
    gallopFracL: number,
    gallopFracR: number,
    idleHipZ: number,
    idleKneeZ: number,
    idleAnkleZ: number
  ) => {
    const canterFrac = THREE.MathUtils.lerp(canterFracL, canterFracR, leadBlend);
    const gallopFrac = THREE.MathUtils.lerp(gallopFracL, gallopFracR, leadBlend);
    const strikeRad = blendStrikeRad(walkFrac, trotFrac, canterFrac, gallopFrac);
    const rel = p - strikeRad;

    // PFERD-grounded thoroughbred waveform: crisp protraction reach, flat anti-slip stance push, acute carpus tuck
    const sweepRaw =
      Math.cos(rel + 0.44) + 0.21 * Math.cos(2 * rel + 0.68) + 0.06 * Math.cos(3 * rel + 0.85);
    const sweep = THREE.MathUtils.clamp(sweepRaw / 1.15, -1.08, 1.08);
    const reachForward = Math.max(0, sweep);
    const driveBack = Math.max(0, -sweep);
    const fold = Math.max(
      0,
      -Math.sin(rel + 0.20) + 0.26 * Math.sin(2 * rel + 0.15)
    );
    const lateStanceShift = fatigueBlend * 0.08 * (1 - cooldownBlend);
    const loadDiff = Math.atan2(
      Math.sin(rel - (0.38 + lateStanceShift)),
      Math.cos(rel - (0.38 + lateStanceShift))
    );
    const stanceLoad = Math.exp(-loadDiff * loadDiff * 2.8);

    const walkGain = 0.62 * walkWeight + (1 - walkWeight);
    const hipRange = (0.72 + sprintBlend * 0.11 - fatigueBlend * 0.08 * (1 - sprintBlend)) * walkGain;
    const locoHipZ = THREE.MathUtils.clamp(
      sweep * hipRange * ampScale + 0.06 - gateBreakBlend * 0.04,
      -0.76,
      0.86
    );
    const locoKneeZ = THREE.MathUtils.clamp(
      -Math.pow(fold, 1.08) * (1.62 - walkWeight * 0.58) * ampScale -
        0.02 +
        reachForward * (0.07 + sprintBlend * 0.06),
      -1.66,
      0.08
    );
    const locoAnkleZ = THREE.MathUtils.clamp(
      -fold * (0.48 - walkWeight * 0.18) * ampScale +
        stanceLoad * (0.42 + sprintBlend * 0.17) * ampScale +
        reachForward * 0.11 -
        driveBack * 0.08,
      -0.68,
      0.56
    );

    // Exact ground-parallel hoof sole orientation during stance contact + natural toe breakover & swing cup
    const levelHoofZ = -(locoHipZ + locoKneeZ + locoAnkleZ + targetBodyPitch);
    const swingHoofZ = -locoAnkleZ * 0.22 - reachForward * 0.14 + driveBack * 0.18;
    const locoHoofZ = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(swingHoofZ, levelHoofZ, stanceLoad * 0.92),
      -0.68,
      0.42
    );

    applyJointPose(
      leg,
      THREE.MathUtils.lerp(idleHipZ, locoHipZ, movingBlend),
      THREE.MathUtils.lerp(idleKneeZ, locoKneeZ, movingBlend),
      THREE.MathUtils.lerp(idleAnkleZ, locoAnkleZ, movingBlend),
      THREE.MathUtils.lerp(0, locoHoofZ, movingBlend)
    );
  };

  const animateHind = (
    leg: LegRig,
    walkFrac: number,
    trotFrac: number,
    canterFracL: number,
    canterFracR: number,
    gallopFracL: number,
    gallopFracR: number,
    idleHipZ: number,
    idleKneeZ: number,
    idleAnkleZ: number
  ) => {
    const canterFrac = THREE.MathUtils.lerp(canterFracL, canterFracR, leadBlend);
    const gallopFrac = THREE.MathUtils.lerp(gallopFracL, gallopFracR, leadBlend);
    const strikeRad = blendStrikeRad(walkFrac, trotFrac, canterFrac, gallopFrac);
    const rel = p - strikeRad;

    // Hindquarter deep coil under belly + explosive propulsion drive
    const sweepRaw =
      Math.cos(rel + 0.42) + 0.19 * Math.cos(2 * rel + 0.58) + 0.05 * Math.cos(3 * rel + 0.72);
    const sweep = THREE.MathUtils.clamp(sweepRaw / 1.14, -1.08, 1.08);
    const reachForward = Math.max(0, sweep);
    const driveBack = Math.max(0, -sweep);
    const tuckForward = Math.max(0, -Math.sin(rel - 0.16) + 0.24 * Math.sin(2 * rel));
    const loadDiff = Math.atan2(Math.sin(rel - 0.36), Math.cos(rel - 0.36));
    const stanceLoad = Math.exp(-loadDiff * loadDiff * 2.8);

    const walkGain = 0.65 * walkWeight + (1 - walkWeight);
    const hipRange = (0.69 + sprintBlend * 0.11 + gateBreakBlend * 0.06 - fatigueBlend * 0.07 * (1 - sprintBlend)) * walkGain;
    const locoHipZ = THREE.MathUtils.clamp(
      sweep * hipRange * ampScale - 0.05 + gateBreakBlend * 0.10,
      -0.78,
      0.80
    );
    const locoKneeZ = THREE.MathUtils.clamp(
      tuckForward * (1.12 - walkWeight * 0.38) * ampScale -
        driveBack * (0.20 + sprintBlend * 0.09) +
        0.07,
      -0.28,
      1.16
    );
    const locoAnkleZ = THREE.MathUtils.clamp(
      -tuckForward * (0.48 - walkWeight * 0.16) * ampScale +
        stanceLoad * (0.34 + sprintBlend * 0.14) * ampScale +
        reachForward * 0.09 +
        driveBack * 0.11,
      -0.66,
      0.50
    );

    const levelHoofZ = -(locoHipZ + locoKneeZ + locoAnkleZ + targetBodyPitch);
    const swingHoofZ = -locoAnkleZ * 0.20 - reachForward * 0.12 + driveBack * 0.20;
    const locoHoofZ = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(swingHoofZ, levelHoofZ, stanceLoad * 0.90),
      -0.64,
      0.42
    );

    applyJointPose(
      leg,
      THREE.MathUtils.lerp(idleHipZ, locoHipZ, movingBlend),
      THREE.MathUtils.lerp(idleKneeZ, locoKneeZ, movingBlend),
      THREE.MathUtils.lerp(idleAnkleZ, locoAnkleZ, movingBlend),
      THREE.MathUtils.lerp(0, locoHoofZ, movingBlend)
    );
  };

  // Walk (4-beat lateral) / Trot (2-beat diagonal) / Canter (3-beat L/R) / Transverse Gallop (4-beat L/R lead)
  animateHind(rig.legs.RR, 0.00, 0.00, 0.00, 0.24, 0.02, 0.16, 0.02, 0.06, -0.06);
  animateHind(rig.legs.RL, 0.50, 0.50, 0.24, 0.00, 0.16, 0.02, -0.04, 0.10, -0.06);
  animateFore(rig.legs.FR, 0.25, 0.50, 0.24, 0.48, 0.34, 0.50, -0.04 + pawForeHip, -0.04 + pawForeKnee, -0.03 + pawForeAnkle);
  animateFore(rig.legs.FL, 0.75, 0.00, 0.48, 0.24, 0.50, 0.34, 0.03, -0.04, -0.04);

  // Exact FK ground-contact alignment with airborne flight floor support
  const minHoofRel = computeLowestHoofRelBody(rig, bodyPitch, bodyRoll);
  const standingHoofDepth =
    rig.legs.FL.hip.position.y +
    rig.legs.FL.knee.position.y +
    rig.legs.FL.ankle.position.y +
    rig.legs.FL.hoofMesh.position.y -
    0.090;
  const clampedFlightHoofRel = Math.min(minHoofRel, standingHoofDepth * 0.94);
  const effectiveSupportHoofRel = THREE.MathUtils.lerp(minHoofRel, clampedFlightHoofRel, movingBlend);
  const idleClearance = 0.002 + Math.max(0, breath * 0.25);
  const locoClearance = Math.max(0.001, (gallopLift * 0.56 + gatheredPulse * 0.38 + trotBounce) * ampScale * 0.72);
  const targetBodyY = THREE.MathUtils.lerp(idleClearance, locoClearance, movingBlend) - effectiveSupportHoofRel;
  if (extras) {
    if (!extras.animInitialized) {
      extras.smoothBodyY = targetBodyY;
    } else {
      extras.smoothBodyY = THREE.MathUtils.damp(extras.smoothBodyY, targetBodyY, 22.0, dt);
    }
    rig.bodyPivot.position.y = extras.smoothBodyY;
  } else {
    rig.bodyPivot.position.y = targetBodyY;
  }

  rig.jockeyPivot.position.set(0.12 * effectiveBodyLen, 0.415 * bulkScale, 0);

  if (extras) {
    const [jbPos, jbVel] = stepDampedSpring(
      extras.jockeyBouncePos,
      extras.jockeyBounceVel,
      -suspensionLift * 0.66,
      -verticalVelocity * 0.056,
      142,
      14.2,
      dt
    );
    extras.jockeyBouncePos = jbPos;
    extras.jockeyBounceVel = jbVel;

    const shockAbsorbY = jbPos * movingBlend;
    const turnShiftZ = Math.abs(curvature) > 0.0005 ? THREE.MathUtils.clamp(bodyRoll * 0.42, -0.09, 0.09) * movingBlend : 0;
    const turnLookBias = turnSign * 0.14 * Math.min(1.0, speedRatio);

    // Seeded jockey idle posture (athletic forward balance & poised rein grip)
    let jPelvisX = -0.028 + Math.sin(idleT * 0.8) * 0.008;
    let jPelvisY = 0.078 + breath * 0.45;
    let jPelvisTilt = -0.28;
    let jHeelDrop = 0.10;
    let jTorsoCrouch = -0.58 + Math.sin(breathPhase) * 0.018;
    let jTorsoYaw = Math.sin(idleT * 0.52) * 0.03;
    let jHeadYaw = jockeyLookYaw * 0.75 + Math.sin(idleT * 0.72) * 0.08;
    let jHeadPitch = 0.52 + Math.sin(idleT * 1.1) * 0.025;
    let jArmLX = -0.09;
    let jArmLY = 0.02;
    let jArmLZ = 0.82 + Math.sin(idleT * 1.4) * 0.025;
    let jArmRX = 0.09;
    let jArmRY = -0.02;
    let jArmRZ = 0.82 + Math.sin(idleT * 1.4) * 0.025;
    let jElbowL = 0.86;
    let jElbowR = 0.86;
    let jHandL = 0;
    let jHandR = 0;
    let jWhipX = -0.18;
    let jWhipY = -0.22;
    let jWhipZ = 0.46;

    const isLeftWhip = whipSide === 'left';
    if (extras.whipPivotL) {
      extras.whipPivotL.visible = isLeftWhip;
      rig.whipPivot.visible = !isLeftWhip;
    }

    if (movingBlend > 0.001) {
      // Base cruising / gate-break / accelerating rider posture with head-stabilized knee shock absorption
      const cogFwd =
        0.018 + gateBreakBlend * (0.062 - 0.018) + (isAccelerating ? 0.022 * (1 - gateBreakBlend) : 0);
      const pumpAmp =
        0.16 + gateBreakBlend * (0.36 - 0.16) + (animState === 'rhythm' ? 0.13 * (1 - gateBreakBlend) : 0);
      const pump = Math.sin(p + 0.45);
      const spineCounter = -bodyPitch * 0.42;
      const cruiseCrouch =
        -0.68 +
        gateBreakBlend * (-0.88 - -0.68) -
        jockeyLean * 0.34 +
        pump * (0.065 + jockeyLean * 0.052) +
        spineCounter;
      const cruisePelvisTilt = cruiseCrouch * 0.36;

      let locoPelvisX = cogFwd;
      let locoPelvisY = 0.088 + gateBreakBlend * (0.074 - 0.088) + shockAbsorbY + Math.cos(p - 0.2) * 0.014;
      let locoPelvisTilt = cruisePelvisTilt;
      let locoHeelDrop = 0.16 + gateBreakBlend * 0.04;
      let locoTorsoCrouch = cruiseCrouch;
      let locoTorsoYaw = jockeyLookYaw * 0.16 + turnLookBias * 0.25;
      let locoHeadYaw = jockeyLookYaw * 0.85 + turnLookBias;
      let locoHeadPitch = -cruiseCrouch * 0.88 + bodyPitch * 0.25;
      let locoArmLX = -0.08;
      let locoArmLY = 0.04;
      let locoArmLZ = 0.88 + gateBreakBlend * 0.18 + pump * pumpAmp;
      let locoArmRX = 0.08;
      let locoArmRY = 0;
      let locoArmRZ = locoArmLZ;
      let locoElbowL = 0.82 - gateBreakBlend * 0.12 - pump * pumpAmp * 0.72;
      let locoElbowR = locoElbowL;
      let locoHandL = -0.14 + pump * 0.08;
      let locoHandR = -0.14 + pump * 0.08;
      let locoWhipX = -0.20;
      let locoWhipY = -0.24;
      let locoWhipZ = 0.58 + gateBreakBlend * pump * 0.12;

      // Fatigue blend
      if (fatigueBlend > 0.001) {
        const scrubL = Math.sin(p + 0.28);
        const scrubR = Math.sin(p + 1.15);
        const fCrouch = -0.74 - jockeyLean * 0.24 + Math.sin(p + 0.4) * 0.14 + spineCounter * 0.8;
        locoPelvisX = THREE.MathUtils.lerp(locoPelvisX, 0.012, fatigueBlend);
        locoPelvisY = THREE.MathUtils.lerp(locoPelvisY, 0.086 + shockAbsorbY, fatigueBlend);
        locoPelvisTilt = THREE.MathUtils.lerp(locoPelvisTilt, -0.32, fatigueBlend);
        locoHeelDrop = THREE.MathUtils.lerp(locoHeelDrop, 0.13, fatigueBlend);
        locoTorsoCrouch = THREE.MathUtils.lerp(locoTorsoCrouch, fCrouch, fatigueBlend);
        locoTorsoYaw = THREE.MathUtils.lerp(
          locoTorsoYaw,
          (scrubL - scrubR) * 0.075 + jockeyLookYaw * 0.15 + turnLookBias * 0.20,
          fatigueBlend
        );
        locoHeadPitch = THREE.MathUtils.lerp(locoHeadPitch, -fCrouch * 0.86, fatigueBlend);
        locoArmLX = THREE.MathUtils.lerp(locoArmLX, -0.10, fatigueBlend);
        locoArmLZ = THREE.MathUtils.lerp(locoArmLZ, 0.86 + scrubL * 0.34, fatigueBlend);
        locoArmRX = THREE.MathUtils.lerp(locoArmRX, 0.10, fatigueBlend);
        locoArmRZ = THREE.MathUtils.lerp(locoArmRZ, 0.86 + scrubR * 0.34, fatigueBlend);
        locoElbowL = THREE.MathUtils.lerp(locoElbowL, 0.78 - scrubL * 0.30, fatigueBlend);
        locoElbowR = THREE.MathUtils.lerp(locoElbowR, 0.78 - scrubR * 0.30, fatigueBlend);
        locoWhipX = THREE.MathUtils.lerp(locoWhipX, -0.18, fatigueBlend);
        locoWhipY = THREE.MathUtils.lerp(locoWhipY, -0.22, fatigueBlend);
        locoWhipZ = THREE.MathUtils.lerp(locoWhipZ, 0.56 + scrubR * 0.18, fatigueBlend);
      }

      // Sprint / Finish Drive blend (aerodynamic racing tuck + vigorous two-handed crest scrub + dynamic L/R whip drive)
      if (sprintBlend > 0.001) {
        const scrubPulse = Math.sin(p + 0.55);
        const liveWhipArc =
          typeof sprintRemaining === 'number'
            ? sprintRemaining > 0.72
              ? Math.sin(((1.4 - Math.min(1.4, sprintRemaining)) / 0.68) * Math.PI)
              : Math.pow(Math.max(0, Math.sin(elapsedSec * 4.8 + seedPhase)), 5) * 0.55
            : Math.pow(Math.max(0, Math.sin(elapsedSec * 4.6 + seedPhase)), 4);
        const whipFollowThrough =
          typeof sprintRemaining === 'number' && sprintRemaining > 0.72
            ? Math.sin(((1.4 - Math.min(1.4, sprintRemaining)) / 0.68) * Math.PI * 2) * 0.34
            : Math.sin(elapsedSec * 15.0) * liveWhipArc * 0.24;
        const autoGlance =
          animState === 'finish_drive' && Math.abs(jockeyLookYaw) < 0.04
            ? Math.sin(elapsedSec * 2.5 + seedPhase) * 0.16
            : 0;
        const effectiveLookYaw = jockeyLookYaw + autoGlance + turnLookBias * 0.65;
        const sCrouch = -0.98 - jockeyLean * 0.14 + scrubPulse * 0.14 + spineCounter * 0.75;

        locoPelvisX = THREE.MathUtils.lerp(locoPelvisX, 0.056, sprintBlend);
        locoPelvisY = THREE.MathUtils.lerp(locoPelvisY, 0.088 + shockAbsorbY + Math.cos(p - 0.15) * 0.012, sprintBlend);
        locoPelvisTilt = THREE.MathUtils.lerp(locoPelvisTilt, -0.44, sprintBlend);
        locoHeelDrop = THREE.MathUtils.lerp(locoHeelDrop, 0.21, sprintBlend);
        locoTorsoCrouch = THREE.MathUtils.lerp(locoTorsoCrouch, sCrouch, sprintBlend);
        locoTorsoYaw = THREE.MathUtils.lerp(
          locoTorsoYaw,
          effectiveLookYaw * 0.16 + liveWhipArc * (isLeftWhip ? -0.14 : 0.14),
          sprintBlend
        );
        locoHeadYaw = THREE.MathUtils.lerp(locoHeadYaw, effectiveLookYaw * 0.88, sprintBlend);
        locoHeadPitch = THREE.MathUtils.lerp(locoHeadPitch, -sCrouch * 0.90, sprintBlend);

        if (isLeftWhip) {
          locoArmLX = THREE.MathUtils.lerp(locoArmLX, -0.18 - liveWhipArc * 0.30, sprintBlend);
          locoArmLY = THREE.MathUtils.lerp(locoArmLY, 0.12 + liveWhipArc * 0.18, sprintBlend);
          locoArmLZ = THREE.MathUtils.lerp(locoArmLZ, 1.12 + scrubPulse * 0.40 - liveWhipArc * 0.64 + whipFollowThrough, sprintBlend);
          locoArmRX = THREE.MathUtils.lerp(locoArmRX, 0.11, sprintBlend);
          locoArmRY = THREE.MathUtils.lerp(locoArmRY, 0, sprintBlend);
          locoArmRZ = THREE.MathUtils.lerp(locoArmRZ, 1.16 + scrubPulse * 0.46, sprintBlend);
          locoElbowL = THREE.MathUtils.lerp(locoElbowL, 0.58 - scrubPulse * 0.32 + liveWhipArc * 0.54 - whipFollowThrough * 0.82, sprintBlend);
          locoElbowR = THREE.MathUtils.lerp(locoElbowR, 0.56 - scrubPulse * 0.34, sprintBlend);
          locoHandL = THREE.MathUtils.lerp(locoHandL, -0.14 + liveWhipArc * 0.44, sprintBlend);
          locoHandR = THREE.MathUtils.lerp(locoHandR, -0.18 + scrubPulse * 0.14, sprintBlend);
          locoWhipX = THREE.MathUtils.lerp(locoWhipX, 0.16 - liveWhipArc * 0.38, sprintBlend);
          locoWhipY = THREE.MathUtils.lerp(locoWhipY, 0.22, sprintBlend);
          locoWhipZ = THREE.MathUtils.lerp(locoWhipZ, 0.66 - liveWhipArc * 0.52 + whipFollowThrough * 1.25, sprintBlend);
        } else {
          locoArmLX = THREE.MathUtils.lerp(locoArmLX, -0.11, sprintBlend);
          locoArmLY = THREE.MathUtils.lerp(locoArmLY, 0.04, sprintBlend);
          locoArmLZ = THREE.MathUtils.lerp(locoArmLZ, 1.16 + scrubPulse * 0.46, sprintBlend);
          locoArmRX = THREE.MathUtils.lerp(locoArmRX, 0.18 + liveWhipArc * 0.30, sprintBlend);
          locoArmRY = THREE.MathUtils.lerp(locoArmRY, -0.12 - liveWhipArc * 0.18, sprintBlend);
          locoArmRZ = THREE.MathUtils.lerp(locoArmRZ, 1.12 + scrubPulse * 0.40 - liveWhipArc * 0.64 + whipFollowThrough, sprintBlend);
          locoElbowL = THREE.MathUtils.lerp(locoElbowL, 0.56 - scrubPulse * 0.34, sprintBlend);
          locoElbowR = THREE.MathUtils.lerp(locoElbowR, 0.58 - scrubPulse * 0.32 + liveWhipArc * 0.54 - whipFollowThrough * 0.82, sprintBlend);
          locoHandL = THREE.MathUtils.lerp(locoHandL, -0.18 + scrubPulse * 0.14, sprintBlend);
          locoHandR = THREE.MathUtils.lerp(locoHandR, -0.14 + liveWhipArc * 0.44, sprintBlend);
          locoWhipX = THREE.MathUtils.lerp(locoWhipX, -0.16 + liveWhipArc * 0.38, sprintBlend);
          locoWhipY = THREE.MathUtils.lerp(locoWhipY, -0.22, sprintBlend);
          locoWhipZ = THREE.MathUtils.lerp(locoWhipZ, 0.66 - liveWhipArc * 0.52 + whipFollowThrough * 1.25, sprintBlend);
        }
      }

      // Rein Check blend
      if (reinBlend > 0.001) {
        locoPelvisX = THREE.MathUtils.lerp(locoPelvisX, -0.088, reinBlend);
        locoPelvisY = THREE.MathUtils.lerp(locoPelvisY, 0.044 + shockAbsorbY * 0.6, reinBlend);
        locoPelvisTilt = THREE.MathUtils.lerp(locoPelvisTilt, -0.12, reinBlend);
        locoHeelDrop = THREE.MathUtils.lerp(locoHeelDrop, 0.25, reinBlend);
        locoTorsoCrouch = THREE.MathUtils.lerp(locoTorsoCrouch, -0.26 + Math.sin(p) * 0.03, reinBlend);
        locoHeadYaw = THREE.MathUtils.lerp(locoHeadYaw, jockeyLookYaw * 0.85, reinBlend);
        locoHeadPitch = THREE.MathUtils.lerp(locoHeadPitch, 0.22, reinBlend);
        locoArmLX = THREE.MathUtils.lerp(locoArmLX, -0.12, reinBlend);
        locoArmLY = THREE.MathUtils.lerp(locoArmLY, 0, reinBlend);
        locoArmLZ = THREE.MathUtils.lerp(locoArmLZ, -0.20, reinBlend);
        locoArmRX = THREE.MathUtils.lerp(locoArmRX, 0.12, reinBlend);
        locoArmRY = THREE.MathUtils.lerp(locoArmRY, 0, reinBlend);
        locoArmRZ = THREE.MathUtils.lerp(locoArmRZ, -0.20, reinBlend);
        locoElbowL = THREE.MathUtils.lerp(locoElbowL, 1.68, reinBlend);
        locoElbowR = THREE.MathUtils.lerp(locoElbowR, 1.68, reinBlend);
        locoHandL = THREE.MathUtils.lerp(locoHandL, -0.26, reinBlend);
        locoHandR = THREE.MathUtils.lerp(locoHandR, -0.26, reinBlend);
        locoWhipX = THREE.MathUtils.lerp(locoWhipX, -0.18, reinBlend);
        locoWhipY = THREE.MathUtils.lerp(locoWhipY, -0.22, reinBlend);
        locoWhipZ = THREE.MathUtils.lerp(locoWhipZ, 0.52, reinBlend);
      }

      // Post-finish Celebration blend (standing salute + neck pat)
      if (celebrateBlend > 0.001) {
        const wave = Math.sin(elapsedSec * 5.4);
        const pat = Math.max(0, Math.sin(elapsedSec * 6.2)) * 0.26;
        const fullCeleb = smoothstepRange(0.25, 0.85, celebrateBlend);
        locoPelvisX = THREE.MathUtils.lerp(locoPelvisX, -0.02, celebrateBlend);
        locoPelvisY = THREE.MathUtils.lerp(locoPelvisY, THREE.MathUtils.lerp(0.16, 0.22, fullCeleb) + shockAbsorbY * 0.45, celebrateBlend);
        locoPelvisTilt = THREE.MathUtils.lerp(locoPelvisTilt, THREE.MathUtils.lerp(-0.10, -0.06, fullCeleb), celebrateBlend);
        locoHeelDrop = THREE.MathUtils.lerp(locoHeelDrop, THREE.MathUtils.lerp(0.06, 0.04, fullCeleb), celebrateBlend);
        locoTorsoCrouch = THREE.MathUtils.lerp(locoTorsoCrouch, THREE.MathUtils.lerp(-0.24, -0.13 + Math.sin(elapsedSec * 4.4) * 0.045, fullCeleb), celebrateBlend);
        locoTorsoYaw = THREE.MathUtils.lerp(locoTorsoYaw, Math.sin(elapsedSec * 2.4) * 0.10 * fullCeleb, celebrateBlend);
        locoHeadYaw = THREE.MathUtils.lerp(locoHeadYaw, Math.sin(elapsedSec * 1.9) * 0.36 * fullCeleb + jockeyLookYaw * 0.5 * (1 - fullCeleb), celebrateBlend);
        locoHeadPitch = THREE.MathUtils.lerp(locoHeadPitch, THREE.MathUtils.lerp(0.18, 0.10, fullCeleb), celebrateBlend);
        locoArmRX = THREE.MathUtils.lerp(locoArmRX, -0.18 + wave * 0.11, celebrateBlend);
        locoArmRY = THREE.MathUtils.lerp(locoArmRY, 0.08, celebrateBlend);
        locoArmRZ = THREE.MathUtils.lerp(locoArmRZ, THREE.MathUtils.lerp(1.68, 1.92, fullCeleb) + wave * 0.18, celebrateBlend);
        locoElbowR = THREE.MathUtils.lerp(locoElbowR, 0.42 + wave * 0.14, celebrateBlend);
        locoHandR = THREE.MathUtils.lerp(locoHandR, 0.18, celebrateBlend);
        locoWhipX = THREE.MathUtils.lerp(locoWhipX, 0.08, celebrateBlend);
        locoWhipY = THREE.MathUtils.lerp(locoWhipY, 0.06, celebrateBlend);
        locoWhipZ = THREE.MathUtils.lerp(locoWhipZ, -0.36 + Math.cos(elapsedSec * 5.4) * 0.15, celebrateBlend);
        locoArmLX = THREE.MathUtils.lerp(locoArmLX, 0.12, celebrateBlend);
        locoArmLY = THREE.MathUtils.lerp(locoArmLY, 0, celebrateBlend);
        locoArmLZ = THREE.MathUtils.lerp(locoArmLZ, THREE.MathUtils.lerp(0.72, 0.94 - pat, fullCeleb), celebrateBlend);
        locoElbowL = THREE.MathUtils.lerp(locoElbowL, THREE.MathUtils.lerp(0.78, 0.40 + pat * 0.55, fullCeleb), celebrateBlend);
        locoHandL = THREE.MathUtils.lerp(locoHandL, -0.20, celebrateBlend);
      }

      jPelvisX = THREE.MathUtils.lerp(jPelvisX, locoPelvisX, movingBlend);
      jPelvisY = THREE.MathUtils.lerp(jPelvisY, locoPelvisY, movingBlend);
      jPelvisTilt = THREE.MathUtils.lerp(jPelvisTilt, locoPelvisTilt, movingBlend);
      jHeelDrop = THREE.MathUtils.lerp(jHeelDrop, locoHeelDrop, movingBlend);
      jTorsoCrouch = THREE.MathUtils.lerp(jTorsoCrouch, locoTorsoCrouch, movingBlend);
      jTorsoYaw = THREE.MathUtils.lerp(jTorsoYaw, locoTorsoYaw, movingBlend);
      jHeadYaw = THREE.MathUtils.lerp(jHeadYaw, locoHeadYaw, movingBlend);
      jHeadPitch = THREE.MathUtils.lerp(jHeadPitch, locoHeadPitch, movingBlend);
      jArmLX = THREE.MathUtils.lerp(jArmLX, locoArmLX, movingBlend);
      jArmLY = THREE.MathUtils.lerp(jArmLY, locoArmLY, movingBlend);
      jArmLZ = THREE.MathUtils.lerp(jArmLZ, locoArmLZ, movingBlend);
      jArmRX = THREE.MathUtils.lerp(jArmRX, locoArmRX, movingBlend);
      jArmRY = THREE.MathUtils.lerp(jArmRY, locoArmRY, movingBlend);
      jArmRZ = THREE.MathUtils.lerp(jArmRZ, locoArmRZ, movingBlend);
      jElbowL = THREE.MathUtils.lerp(jElbowL, locoElbowL, movingBlend);
      jElbowR = THREE.MathUtils.lerp(jElbowR, locoElbowR, movingBlend);
      jHandL = THREE.MathUtils.lerp(jHandL, locoHandL, movingBlend);
      jHandR = THREE.MathUtils.lerp(jHandR, locoHandR, movingBlend);
      jWhipX = THREE.MathUtils.lerp(jWhipX, locoWhipX, movingBlend);
      jWhipY = THREE.MathUtils.lerp(jWhipY, locoWhipY, movingBlend);
      jWhipZ = THREE.MathUtils.lerp(jWhipZ, locoWhipZ, movingBlend);
    }

    if (!extras.animInitialized) {
      extras.smoothJPelvisX = jPelvisX;
      extras.smoothJPelvisY = jPelvisY;
      extras.smoothJPelvisTilt = jPelvisTilt;
      extras.smoothJHeelDrop = jHeelDrop;
      extras.smoothJTorsoCrouch = jTorsoCrouch;
      extras.smoothJTorsoYaw = jTorsoYaw;
      extras.smoothJHeadYaw = jHeadYaw;
      extras.smoothJHeadPitch = jHeadPitch;
      extras.smoothJArmLX = jArmLX;
      extras.smoothJArmLY = jArmLY;
      extras.smoothJArmLZ = jArmLZ;
      extras.smoothJArmRX = jArmRX;
      extras.smoothJArmRY = jArmRY;
      extras.smoothJArmRZ = jArmRZ;
      extras.smoothJElbowL = jElbowL;
      extras.smoothJElbowR = jElbowR;
      extras.smoothJHandL = jHandL;
      extras.smoothJHandR = jHandR;
      extras.smoothJWhipX = jWhipX;
      extras.smoothJWhipY = jWhipY;
      extras.smoothJWhipZ = jWhipZ;
      extras.animInitialized = true;
    } else {
      const jl = 12.5;
      extras.smoothJPelvisX = THREE.MathUtils.damp(extras.smoothJPelvisX, jPelvisX, jl, dt);
      extras.smoothJPelvisY = THREE.MathUtils.damp(extras.smoothJPelvisY, jPelvisY, jl, dt);
      extras.smoothJPelvisTilt = THREE.MathUtils.damp(extras.smoothJPelvisTilt, jPelvisTilt, jl, dt);
      extras.smoothJHeelDrop = THREE.MathUtils.damp(extras.smoothJHeelDrop, jHeelDrop, jl, dt);
      extras.smoothJTorsoCrouch = THREE.MathUtils.damp(extras.smoothJTorsoCrouch, jTorsoCrouch, jl, dt);
      extras.smoothJTorsoYaw = THREE.MathUtils.damp(extras.smoothJTorsoYaw, jTorsoYaw, jl, dt);
      extras.smoothJHeadYaw = THREE.MathUtils.damp(extras.smoothJHeadYaw, jHeadYaw, jl, dt);
      extras.smoothJHeadPitch = THREE.MathUtils.damp(extras.smoothJHeadPitch, jHeadPitch, jl, dt);
      extras.smoothJArmLX = THREE.MathUtils.damp(extras.smoothJArmLX, jArmLX, 15, dt);
      extras.smoothJArmLY = THREE.MathUtils.damp(extras.smoothJArmLY, jArmLY, 15, dt);
      extras.smoothJArmLZ = THREE.MathUtils.damp(extras.smoothJArmLZ, jArmLZ, 15, dt);
      extras.smoothJArmRX = THREE.MathUtils.damp(extras.smoothJArmRX, jArmRX, 15, dt);
      extras.smoothJArmRY = THREE.MathUtils.damp(extras.smoothJArmRY, jArmRY, 15, dt);
      extras.smoothJArmRZ = THREE.MathUtils.damp(extras.smoothJArmRZ, jArmRZ, 15, dt);
      extras.smoothJElbowL = THREE.MathUtils.damp(extras.smoothJElbowL, jElbowL, 15, dt);
      extras.smoothJElbowR = THREE.MathUtils.damp(extras.smoothJElbowR, jElbowR, 15, dt);
      extras.smoothJHandL = THREE.MathUtils.damp(extras.smoothJHandL, jHandL, 15, dt);
      extras.smoothJHandR = THREE.MathUtils.damp(extras.smoothJHandR, jHandR, 15, dt);
      extras.smoothJWhipX = THREE.MathUtils.damp(extras.smoothJWhipX, jWhipX, 16, dt);
      extras.smoothJWhipY = THREE.MathUtils.damp(extras.smoothJWhipY, jWhipY, 16, dt);
      extras.smoothJWhipZ = THREE.MathUtils.damp(extras.smoothJWhipZ, jWhipZ, 16, dt);
    }

    const pelvisRoll = bodyRoll * (0.72 - celebrateBlend * 0.35) * movingBlend;
    const torsoRoll = bodyRoll * (0.80 - celebrateBlend * 0.40) * movingBlend;
    extras.jPelvis.position.set(extras.smoothJPelvisX, extras.smoothJPelvisY, turnShiftZ);
    extras.jPelvis.rotation.set(pelvisRoll, 0, extras.smoothJPelvisTilt);
    solveJockeyLegIK(extras.jLegL, extras.jPelvis.position, extras.smoothJHeelDrop, bodyRoll * movingBlend);
    solveJockeyLegIK(extras.jLegR, extras.jPelvis.position, extras.smoothJHeelDrop, bodyRoll * movingBlend);

    rig.jockeyTorso.rotation.set(
      torsoRoll,
      extras.smoothJTorsoYaw,
      extras.smoothJTorsoCrouch - extras.smoothJPelvisTilt
    );
    rig.jockeyHead.rotation.set(
      -bodyRoll * 0.22 * movingBlend,
      extras.smoothJHeadYaw,
      extras.smoothJHeadPitch
    );

    rig.jockeyArmL.rotation.set(extras.smoothJArmLX, extras.smoothJArmLY, extras.smoothJArmLZ);
    extras.jElbowL.rotation.set(0, 0, extras.smoothJElbowL);
    extras.jHandL.rotation.set(0, 0, extras.smoothJHandL);

    rig.jockeyArmR.rotation.set(extras.smoothJArmRX, extras.smoothJArmRY, extras.smoothJArmRZ);
    extras.jElbowR.rotation.set(0, 0, extras.smoothJElbowR);
    extras.jHandR.rotation.set(0, 0, extras.smoothJHandR);
    if (isLeftWhip && extras.whipPivotL) {
      extras.whipPivotL.rotation.set(extras.smoothJWhipX, extras.smoothJWhipY, extras.smoothJWhipZ);
    } else {
      rig.whipPivot.rotation.set(extras.smoothJWhipX, extras.smoothJWhipY, extras.smoothJWhipZ);
    }
  }

  if (extras) {
    rig.bodyPivot.updateWorldMatrix(true, true);
    _invBodyWorld.copy(rig.bodyPivot.matrixWorld).invert();

    extras.bitAnchorL.getWorldPosition(_vStart);
    extras.jHandL.getWorldPosition(_vEnd);
    orientReinMesh(extras.reinL, _vStart, _vEnd, _invBodyWorld);

    extras.bitAnchorR.getWorldPosition(_vStart);
    extras.jHandR.getWorldPosition(_vEnd);
    orientReinMesh(extras.reinR, _vStart, _vEnd, _invBodyWorld);
  }
}

export const createHorse = buildHorseRig;
export const legacyHorse = buildHorseRig;
export const HorseAnimator = {
  update: updateHorseRigAnimation,
};
