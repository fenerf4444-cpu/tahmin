import * as THREE from 'three';
import { Horse } from '../types';
import {
  getHorseSpriteAtlas,
  LoadedHorseAtlas,
  preloadAllHorseSpriteAtlases,
  resolveAtlasKeyForCoat,
} from './horseSpriteAtlas';

export interface HorseRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  spriteMesh: THREE.Mesh;
  spriteGeo: THREE.PlaneGeometry;
  spriteMat: THREE.MeshBasicMaterial;
  atlas: LoadedHorseAtlas | null;
  lastFrameKey: string;
  silkRingMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  focusRing: THREE.Mesh;
  disposables: Array<{ dispose: () => void }>;
}

let sharedShadowTexture: THREE.CanvasTexture | null = null;

function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTexture) return sharedShadowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 14, 22, 0.58)');
  grad.addColorStop(0.55, 'rgba(10, 14, 22, 0.22)');
  grad.addColorStop(1, 'rgba(10, 14, 22, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedShadowTexture = new THREE.CanvasTexture(canvas);
  return sharedShadowTexture;
}

export function createSaddleClothTexture(
  numberText: string,
  accentHex: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 234, 234);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 142px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberText, 128, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createJockeySilkTexture(
  pattern: number,
  primary: string,
  secondary: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = secondary;
  if (pattern === 0) {
    ctx.beginPath();
    ctx.moveTo(-40, 220);
    ctx.lineTo(220, -40);
    ctx.lineTo(296, 36);
    ctx.lineTo(36, 296);
    ctx.closePath();
    ctx.fill();
  } else if (pattern === 1) {
    for (let y = 32; y < 256; y += 64) {
      ctx.fillRect(0, y, 256, 28);
    }
  } else if (pattern === 2) {
    ctx.fillRect(128, 0, 128, 256);
  } else {
    ctx.beginPath();
    ctx.moveTo(128, 24);
    ctx.lineTo(224, 128);
    ctx.lineTo(128, 232);
    ctx.lineTo(32, 128);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function setSpriteFrameUV(
  geo: THREE.PlaneGeometry,
  col: number,
  row: number,
  totalCols: number,
  totalRows: number,
  mirrorX: boolean
) {
  const padU = 0.004;
  const padV = 0.004;
  const cellU = 1 / totalCols;
  const cellV = 1 / totalRows;

  const uLeft = col * cellU + padU;
  const uRight = (col + 1) * cellU - padU;
  // Canvas Y=0 is top, Three.js UV V=1 is top
  const vTop = 1 - row * cellV - padV;
  const vBottom = 1 - (row + 1) * cellV + padV;

  const u0 = mirrorX ? uRight : uLeft;
  const u1 = mirrorX ? uLeft : uRight;

  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // PlaneGeometry default vertex order: top-left, top-right, bottom-left, bottom-right
  uv.setXY(0, u0, vTop);
  uv.setXY(1, u1, vTop);
  uv.setXY(2, u0, vBottom);
  uv.setXY(3, u1, vBottom);
  uv.needsUpdate = true;
}

const SUBTLE_COAT_TINTS = ['#ffffff', '#fdf8f3', '#f5f2ef', '#fcf5ec', '#f3f5f8'];

export function createHorseRig(
  horse: Horse,
  primaryColor: string,
  secondaryColor: string,
  silkPattern: number,
  anisotropy = 4
): HorseRig {
  void secondaryColor;
  void silkPattern;
  preloadAllHorseSpriteAtlases(anisotropy);

  const disposables: Array<{ dispose: () => void }> = [];
  const hash = (horse.id || horse.startNumber || '1')
    .split('')
    .reduce((a, c) => a + c.charCodeAt(0), 0);

  const atlasKey = resolveAtlasKeyForCoat(horse.coatColor, hash);
  const atlas = getHorseSpriteAtlas(atlasKey, anisotropy);

  const root = new THREE.Group();
  root.userData.horseId = horse.id;

  const shadowGeo = new THREE.PlaneGeometry(2.05, 0.88);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.8,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.024;
  root.add(shadowMesh);

  // Subtle silk-color identifier ring tight around hoof contact point
  const silkRingGeo = new THREE.RingGeometry(0.42, 0.50, 28);
  const silkRingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(primaryColor),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const silkRingMesh = new THREE.Mesh(silkRingGeo, silkRingMat);
  silkRingMesh.rotation.x = -Math.PI / 2;
  silkRingMesh.position.y = 0.026;
  silkRingMesh.scale.set(0.76, 1.24, 1);
  root.add(silkRingMesh);

  const focusGeo = new THREE.RingGeometry(0.56, 0.66, 32);
  const focusMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const focusRing = new THREE.Mesh(focusGeo, focusMat);
  focusRing.rotation.x = -Math.PI / 2;
  focusRing.position.y = 0.03;
  focusRing.scale.set(0.84, 1.32, 1);
  focusRing.visible = false;
  root.add(focusRing);

  const bodyPivot = new THREE.Group();
  // Anchor pivot directly on the track surface (y = 0.02) so pitch tilt keeps hooves planted
  bodyPivot.position.set(0, 0.02, 0);
  bodyPivot.rotation.order = 'YXZ';
  root.add(bodyPivot);

  const spriteGeo = new THREE.PlaneGeometry(2.84, 2.38);
  if (atlas) {
    setSpriteFrameUV(spriteGeo, 0, atlas.isMultiAngle ? 1 : 0, atlas.cols, atlas.rows, false);
  }

  const tintHex = SUBTLE_COAT_TINTS[hash % SUBTLE_COAT_TINTS.length];
  const spriteMat = new THREE.MeshBasicMaterial({
    map: atlas?.texture || null,
    color: new THREE.Color(tintHex),
    transparent: true,
    alphaTest: 0.16,
    side: THREE.DoubleSide,
    depthWrite: true,
  });

  const spriteMesh = new THREE.Mesh(spriteGeo, spriteMat);
  // Half-height is 1.19 -> center at 1.18 seats bottom hooves slightly into track surface (0.01)
  spriteMesh.position.set(0, 1.18, 0);
  spriteMesh.userData.horseId = horse.id;
  bodyPivot.add(spriteMesh);

  disposables.push(
    shadowGeo,
    shadowMat,
    silkRingGeo,
    silkRingMat,
    focusGeo,
    focusMat,
    spriteGeo,
    spriteMat
  );

  return {
    root,
    bodyPivot,
    spriteMesh,
    spriteGeo,
    spriteMat,
    atlas,
    lastFrameKey: '',
    silkRingMesh,
    shadowMesh,
    focusRing,
    disposables,
  };
}

/**
 * Updates realistic animated sprite frame, camera-facing billboard yaw + elevation tilt,
 * travel-direction horizontal mirroring, and multi-angle front/side/rear perspective.
 */
export function updateHorseGallop(
  rig: HorseRig,
  phase: number,
  speedNorm: number,
  leanAngle: number,
  isInStretchAttack: boolean,
  cameraWorldPos?: THREE.Vector3
) {
  const amp = THREE.MathUtils.clamp(speedNorm, 0, 1.32);

  // Billboard bodyPivot toward camera while keeping hooves planted on the track at y = 0.02
  let dotForward = 0;
  let screenHorizMove = 1;

  if (cameraWorldPos) {
    const dx = cameraWorldPos.x - rig.root.position.x;
    const dz = cameraWorldPos.z - rig.root.position.z;
    const len = Math.max(1.2, Math.hypot(dx, dz));
    const toCamX = dx / len;
    const toCamZ = dz / len;

    const yaw = rig.root.rotation.y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);

    dotForward = fwdX * toCamX + fwdZ * toCamZ;
    // Project horse forward velocity onto camera screen right axis (toCamZ, -toCamX)
    screenHorizMove = fwdX * toCamZ - fwdZ * toCamX;

    // World yaw pointing sprite plane normal (+Z) directly toward camera
    const camYaw = Math.atan2(toCamX, toCamZ);
    rig.bodyPivot.rotation.y = camYaw - yaw;

    // Tilt plane slightly upward toward elevated cameras around hoof pivot so sprites never squash/float
    const camElev = Math.max(0, cameraWorldPos.y - 0.02);
    const elevAngle = Math.atan2(camElev, len);
    rig.bodyPivot.rotation.x = -THREE.MathUtils.clamp(elevAngle * 0.44, 0, 0.36);
  }

  const mirrorX = screenHorizMove < -0.02;

  if (rig.atlas) {
    const totalCols = rig.atlas.cols;
    const totalRows = rig.atlas.rows;
    const normPhase = ((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

    let row = 0;
    let col = 0;

    if (rig.atlas.isMultiAngle && totalRows === 4) {
      // 4x4 Multi-angle sheet: Row 0 Front, Row 1 Front-3/4, Row 2 Rear-3/4, Row 3 Rear
      if (dotForward > 0.72) {
        row = 0;
      } else if (dotForward >= 0.05) {
        row = 1;
      } else if (dotForward >= -0.72) {
        row = 2;
      } else {
        row = 3;
      }
      col = amp < 0.05 ? 0 : Math.floor((normPhase / (Math.PI * 2)) * totalCols) % totalCols;
    } else {
      // 4x2 Side-profile sheet (8 sequential gallop frames)
      const totalFrames = totalCols * totalRows;
      const frameIdx =
        amp < 0.05 ? 1 : Math.floor((normPhase / (Math.PI * 2)) * totalFrames) % totalFrames;
      row = Math.floor(frameIdx / totalCols);
      col = frameIdx % totalCols;
    }

    const frameKey = `${row}_${col}_${mirrorX ? 1 : 0}`;
    if (frameKey !== rig.lastFrameKey) {
      rig.lastFrameKey = frameKey;
      setSpriteFrameUV(rig.spriteGeo, col, row, totalCols, totalRows, mirrorX);
    }
  }

  if (amp < 0.05) {
    rig.spriteMesh.position.y = 1.18;
    rig.spriteMesh.rotation.z = 0;
    rig.spriteMesh.scale.set(1, 1, 1);
    rig.shadowMesh.scale.set(1, 1, 1);
    return;
  }

  // Subtle physical stride contact bounce without detaching hooves from track surface
  const suspension = Math.abs(Math.sin(phase)) * 0.028 * amp;
  rig.spriteMesh.position.y = 1.18 + suspension;

  // Lean naturally into turns & lower slightly during stretch attack
  const stretchScaleX = isInStretchAttack ? 1.03 : 1.0;
  // Slightly foreshorten 4x2 side sprites when camera views steep head-on/tail-on
  const angleCompress =
    rig.atlas && !rig.atlas.isMultiAngle
      ? THREE.MathUtils.lerp(1.0, 0.74, Math.pow(Math.abs(dotForward), 2.2))
      : 1.0;
  rig.spriteMesh.scale.set(stretchScaleX * angleCompress, isInStretchAttack ? 0.985 : 1.0, 1);
  rig.spriteMesh.rotation.z = THREE.MathUtils.clamp(leanAngle * 0.35, -0.14, 0.14);

  const shadowScale = 1 - suspension * 0.9;
  rig.shadowMesh.scale.set(shadowScale, shadowScale, 1);
}
