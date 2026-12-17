import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { DerbiMeta } from './DerbiHorseController';

export interface LoadedDerbiHorseTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  meta: DerbiMeta;
}

export interface LoadedDerbiVenueTemplate {
  scene: THREE.Group;
  materials: Map<string, THREE.MeshStandardMaterial>;
}

const HORSE_GLB_URL = '/models/derbi_at_jokey_mobil.glb';
const HORSE_META_URL = '/models/derbi_at_jokey.meta.json';
const VENUE_GLB_URL = '/models/derbi_hipodrom_mobil.glb';

let horseTemplatePromise: Promise<LoadedDerbiHorseTemplate> | null = null;
let venueTemplatePromise: Promise<LoadedDerbiVenueTemplate> | null = null;

async function createConfiguredLoader(): Promise<GLTFLoader> {
  if (MeshoptDecoder.ready) {
    await MeshoptDecoder.ready;
  }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

const FALLBACK_META: DerbiMeta = {
  version: '1.3',
  fps: 30,
  clips: [
    { name: 'idle', loop: true, durationSec: 1, strideHz: 0, strides: 1, speedMps: 0 },
    { name: 'walk', loop: true, durationSec: 1.046, strideHz: 0.956, strides: 1, speedMps: 1.6 },
    { name: 'trot', loop: true, durationSec: 0.6993, strideHz: 1.43, strides: 1, speedMps: 3.8 },
    { name: 'canter', loop: true, durationSec: 0.5797, strideHz: 1.725, strides: 1, speedMps: 7.5 },
    { name: 'gallop', loop: true, durationSec: 0.4439, strideHz: 2.253, strides: 1, speedMps: 15 },
    { name: 'gallop_sprint', loop: true, durationSec: 0.4265, strideHz: 2.345, strides: 1, speedMps: 17.5 },
    { name: 'gallop_rein', loop: true, durationSec: 0.4551, strideHz: 2.197, strides: 1, speedMps: 13.5 },
    { name: 'gallop_push', loop: true, durationSec: 0.8736, strideHz: 2.289, strides: 2, speedMps: 16 },
    { name: 'gallop_whip', loop: false, durationSec: 0.8666, strideHz: 2.308, strides: 2, speedMps: 16.5 },
    { name: 'cooldown_trot_tired', loop: true, durationSec: 1.4184, strideHz: 1.41, strides: 2, speedMps: 3.6 },
    { name: 'walk_tired', loop: true, durationSec: 1.0638, strideHz: 0.94, strides: 1, speedMps: 1.5 },
  ],
  footfallPhases: {
    walk: [0.25, 0.75, 0, 0.5],
    trot: [0, 0.5, 0.5, 0],
    canter: [0.3, 0.56, 0, 0.3],
    gallop: [0.3, 0.42, 0, 0.12],
  },
  legOrder: ['fl', 'fr', 'rl', 'rr'],
};

async function extractHorseMeta(gltf: GLTF): Promise<DerbiMeta> {
  const embedded =
    (gltf.scene.userData?.derbiArena as DerbiMeta | undefined) ??
    (gltf.scene.children[0]?.userData?.derbiArena as DerbiMeta | undefined);
  if (embedded?.clips?.length) {
    return embedded;
  }
  try {
    const res = await fetch(HORSE_META_URL);
    if (res.ok) {
      return (await res.json()) as DerbiMeta;
    }
  } catch {
    // Fallback to bundled meta
  }
  return FALLBACK_META;
}

export function loadDerbiHorseTemplate(): Promise<LoadedDerbiHorseTemplate> {
  if (horseTemplatePromise) return horseTemplatePromise;
  horseTemplatePromise = (async () => {
    const loader = await createConfiguredLoader();
    const gltf = await loader.loadAsync(HORSE_GLB_URL);
    const meta = await extractHorseMeta(gltf);
    return {
      scene: gltf.scene,
      animations: gltf.animations ?? [],
      meta,
    };
  })().catch((err) => {
    horseTemplatePromise = null;
    throw err;
  });
  return horseTemplatePromise;
}

export function cloneDerbiHorseModel(template: LoadedDerbiHorseTemplate): THREE.Group {
  const clone = SkeletonUtils.clone(template.scene) as THREE.Group;
  clone.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = false;
      m.frustumCulled = false;
    }
  });
  return clone;
}

export function loadDerbiVenueTemplate(): Promise<LoadedDerbiVenueTemplate> {
  if (venueTemplatePromise) return venueTemplatePromise;
  venueTemplatePromise = (async () => {
    const loader = await createConfiguredLoader();
    const gltf = await loader.loadAsync(VENUE_GLB_URL);
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && m.name) {
            materials.set(m.name, m as THREE.MeshStandardMaterial);
          }
        }
      }
    });
    return {
      scene: gltf.scene,
      materials,
    };
  })().catch((err) => {
    venueTemplatePromise = null;
    throw err;
  });
  return venueTemplatePromise;
}

export function preloadDerbiAssets(): void {
  void loadDerbiHorseTemplate().catch(() => undefined);
  void loadDerbiVenueTemplate().catch(() => undefined);
}
