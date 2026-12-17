import * as THREE from 'three';

export interface GlbRecolorController {
  setHorseColor: (hex: string | null) => void;
  setSilkColor: (hex: string | null) => void;
  setEnabled: (on: boolean) => void;
  dispose: () => void;
}

const DEFAULT_HORSE_BASE_HEX = '#a15125';
const DEFAULT_SILK_BASE_HEX = '#c17259';
const DEFAULT_MASK_URL = '/models/color_mask.png';

const sharedMaskCache = new Map<string, THREE.Texture>();

function getSharedMaskTexture(
  maskUrl: string,
  onReady: () => void,
  onError: () => void
): THREE.Texture {
  const existing = sharedMaskCache.get(maskUrl);
  if (existing) {
    if (existing.image) {
      onReady();
    }
    return existing;
  }

  const mask = new THREE.TextureLoader().load(
    maskUrl,
    (loaded) => {
      loaded.flipY = false;
      loaded.colorSpace = THREE.NoColorSpace;
      loaded.minFilter = THREE.LinearMipmapLinearFilter;
      loaded.magFilter = THREE.LinearFilter;
      loaded.generateMipmaps = true;
      loaded.needsUpdate = true;
      onReady();
    },
    undefined,
    () => {
      console.warn('color_mask.png yüklenemedi, renk değiştirme kapalı');
      onError();
    }
  );
  mask.flipY = false;
  mask.colorSpace = THREE.NoColorSpace;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.magFilter = THREE.LinearFilter;
  mask.generateMipmaps = true;
  sharedMaskCache.set(maskUrl, mask);
  return mask;
}

/**
 * GLTF single-mesh + RGB color_mask.png shader recoloring helper.
 * Preserves baked shading, fur waves, wrinkles, and fabric seams while
 * independently tinting R-channel (horse coat) and G-channel (jockey jersey + sleeves).
 */
export function setupRecolor(
  model: THREE.Object3D,
  maskUrl: string = DEFAULT_MASK_URL,
  initialHorseHex: string | null = '#8a4b1f',
  initialSilkHex: string | null = '#1f7a5a'
): GlbRecolorController {
  const targetMeshes: THREE.Mesh[] = [];
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mat = m.material as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.map) {
        targetMeshes.push(m);
      }
    }
  });

  const u = {
    maskMap: { value: null as THREE.Texture | null },
    horseColor: { value: new THREE.Color(initialHorseHex ?? DEFAULT_HORSE_BASE_HEX) },
    horseBase: { value: new THREE.Color(DEFAULT_HORSE_BASE_HEX) },
    silkColor: { value: new THREE.Color(initialSilkHex ?? DEFAULT_SILK_BASE_HEX) },
    silkBase: { value: new THREE.Color(DEFAULT_SILK_BASE_HEX) },
    horseEnabled: { value: initialHorseHex ? 1.0 : 0.0 },
    silkEnabled: { value: initialSilkHex ? 1.0 : 0.0 },
    recolorOn: { value: 0.0 },
  };

  if (targetMeshes.length === 0) {
    console.warn('setupRecolor: textured mesh not found on model.');
    return {
      setHorseColor: (hex) => {
        if (hex) {
          u.horseColor.value.set(hex);
          u.horseEnabled.value = 1.0;
        } else {
          u.horseEnabled.value = 0.0;
        }
      },
      setSilkColor: (hex) => {
        if (hex) {
          u.silkColor.value.set(hex);
          u.silkEnabled.value = 1.0;
        } else {
          u.silkEnabled.value = 0.0;
        }
      },
      setEnabled: (on) => {
        u.recolorOn.value = on ? 1.0 : 0.0;
      },
      dispose: () => {},
    };
  }

  const mask = getSharedMaskTexture(
    maskUrl,
    () => {
      u.recolorOn.value = 1.0;
    },
    () => {
      u.recolorOn.value = 0.0;
    }
  );
  u.maskMap.value = mask;

  // Clone material once per runner so every horse in a field keeps independent uniform values
  const clonedMaterials = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  for (const mesh of targetMeshes) {
    const srcMat = mesh.material as THREE.MeshStandardMaterial;
    let mat = clonedMaterials.get(srcMat);
    if (!mat) {
      mat = srcMat.clone();
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform sampler2D maskMap;
            uniform vec3 horseColor, horseBase, silkColor, silkBase;
            uniform float horseEnabled, silkEnabled, recolorOn;
            vec3 derbiRecolor(vec3 c, vec3 target, vec3 base) {
              float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
              float lb = max(dot(base, vec3(0.2126, 0.7152, 0.0722)), 0.03);
              float ratio = clamp(l / lb, 0.18, 1.85);
              float targetL = dot(target, vec3(0.2126, 0.7152, 0.0722));
              float darkProtect = 1.0 - smoothstep(0.015, 0.14, targetL);
              float lightProtect = smoothstep(0.40, 0.85, targetL);
              float scaledRatio = mix(ratio, 0.42 + 0.58 * ratio, darkProtect);
              scaledRatio = mix(scaledRatio, 0.62 + 0.38 * clamp(ratio, 0.35, 1.24), lightProtect);
              return clamp(target * scaledRatio, 0.0, 1.0);
            }`
          )
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            #ifdef USE_MAP
            vec3 m = texture2D(maskMap, vMapUv).rgb;
            vec3 c0 = diffuseColor.rgb;
            c0 = mix(c0, derbiRecolor(diffuseColor.rgb, horseColor, horseBase), m.r * horseEnabled * recolorOn);
            c0 = mix(c0, derbiRecolor(diffuseColor.rgb, silkColor, silkBase), m.g * silkEnabled * recolorOn);
            diffuseColor.rgb = c0;
            #endif`
          );
      };
      mat.customProgramCacheKey = () => 'derbi-horse-recolor-v3';
      mat.needsUpdate = true;
      clonedMaterials.set(srcMat, mat);
    }
    mesh.material = mat;
  }

  return {
    setHorseColor: (hex) => {
      if (hex) {
        u.horseColor.value.set(hex);
        u.horseEnabled.value = 1.0;
      } else {
        u.horseEnabled.value = 0.0;
      }
    },
    setSilkColor: (hex) => {
      if (hex) {
        u.silkColor.value.set(hex);
        u.silkEnabled.value = 1.0;
      } else {
        u.silkEnabled.value = 0.0;
      }
    },
    setEnabled: (on) => {
      u.recolorOn.value = on ? 1.0 : 0.0;
    },
    dispose: () => {
      clonedMaterials.forEach((m) => m.dispose());
      clonedMaterials.clear();
    },
  };
}
