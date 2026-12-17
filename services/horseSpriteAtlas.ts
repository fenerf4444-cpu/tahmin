import * as THREE from 'three';

export type AtlasSheetKey = 'kir' | 'doru' | 'yagiz' | 'al_side' | 'al_multi';

export interface LoadedHorseAtlas {
  key: AtlasSheetKey;
  cols: number;
  rows: number;
  isMultiAngle: boolean;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  ready: boolean;
}

export function resolveAtlasKeyForCoat(
  coatColor: string,
  horseIndexSeed: number
): AtlasSheetKey {
  const norm = (coatColor || '').toLocaleLowerCase('tr-TR');
  if (norm.includes('kır') || norm.includes('kir')) return 'kir';
  if (norm.includes('yağız') || norm.includes('yagiz')) return 'yagiz';
  if (norm === 'al' || norm.includes('al ')) {
    return horseIndexSeed % 2 === 0 ? 'al_multi' : 'al_side';
  }
  return 'doru';
}

export function getHorseSpriteAtlas(): LoadedHorseAtlas | null {
  return null;
}

export function preloadAllHorseSpriteAtlases(): void {
  // 2D sprite sheets removed — simulation uses pure anatomical 3D horse meshes only.
}
