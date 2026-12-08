import * as THREE from 'three';
import { HorseVisuals, JockeyProfile, SurfaceType } from '../types/game';

const textureCache = new Map<string, THREE.Texture>();
const textureKeyLookup = new WeakMap<THREE.Texture, string>();
const textureRefCounts = new WeakMap<THREE.Texture, number>();

function registerCachedTexture<T extends THREE.Texture>(key: string, tex: T): T {
  textureCache.set(key, tex);
  textureKeyLookup.set(tex, key);
  return tex;
}

export function retainTexture<T extends THREE.Texture>(tex: T): T {
  const count = textureRefCounts.get(tex) ?? 0;
  textureRefCounts.set(tex, count + 1);
  return tex;
}

export function releaseTexture(tex: THREE.Texture | null | undefined): void {
  if (!tex) return;
  const count = textureRefCounts.get(tex);
  if (count === undefined) {
    // Unretained standalone texture
    tex.dispose();
    return;
  }
  const next = count - 1;
  if (next <= 0) {
    textureRefCounts.delete(tex);
    const key = textureKeyLookup.get(tex);
    if (key) {
      textureCache.delete(key);
      textureKeyLookup.delete(tex);
    }
    tex.dispose();
  } else {
    textureRefCounts.set(tex, next);
  }
}

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  maxAniso = 4
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createFieldGroundTexture(tintHex: string, isWet: boolean, maxAniso = 4): THREE.CanvasTexture {
  const key = `field_v3_${tintHex}_${isWet ? 'wet' : 'dry'}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = tintHex;
  ctx.fillRect(0, 0, size, size);

  // Darken outfield meadow slightly so groomed racing track separates sharply
  ctx.fillStyle = isWet ? 'rgba(6, 16, 10, 0.34)' : 'rgba(10, 22, 12, 0.22)';
  ctx.fillRect(0, 0, size, size);

  // Subtle mowed infield lawn stripe pattern
  for (let x = 0; x < size; x += 64) {
    ctx.fillStyle = (x / 64) % 2 === 0 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(6, 18, 8, 0.07)';
    ctx.fillRect(x, 0, 64, size);
  }

  // Natural pastoral clover & sunlit meadow patches
  for (let i = 0; i < 160; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const r = 12 + Math.random() * 28;
    const g = ctx.createRadialGradient(px, py, 1, px, py, r);
    const sunlit = Math.random() > 0.5;
    g.addColorStop(
      0,
      sunlit
        ? isWet
          ? 'rgba(42, 74, 34, 0.14)'
          : 'rgba(106, 152, 62, 0.13)'
        : 'rgba(8, 22, 10, 0.16)'
    );
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fast deterministic pixel meadow grass blade micro-texture (zero 24k fillRect stalls)
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  let seed = 1973;
  for (let p = 0; p < data.length; p += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const r = (seed >>> 24) & 255;
    if (r > 192) {
      const lift = (r - 192) * 0.28;
      data[p] = Math.min(255, data[p] + lift * 0.8);
      data[p + 1] = Math.min(255, data[p + 1] + lift);
      data[p + 2] = Math.min(255, data[p + 2] + lift * 0.45);
    } else if (r < 54) {
      const dark = (54 - r) * 0.32;
      data[p] = Math.max(0, data[p] - dark);
      data[p + 1] = Math.max(0, data[p + 1] - dark);
      data[p + 2] = Math.max(0, data[p + 2] - dark);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = finalizeColorTexture(canvas, 56, 56, maxAniso);
  textureCache.set(key, tex);
  return tex;
}

export function createSurfaceTexture(
  surface: SurfaceType,
  isWet: boolean,
  maxAniso = 4
): THREE.CanvasTexture {
  const key = `surface_v5_${surface}_${isWet ? 'wet' : 'dry'}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  if (surface === 'turf') {
    // Realistic racecourse turf: crisp alternating mowed directional stripes + organic turf density
    const bands = 10;
    const bandW = size / bands;
    for (let b = 0; b < bands; b++) {
      ctx.fillStyle =
        b % 2 === 0
          ? isWet
            ? '#143819'
            : '#1d5624'
          : isWet
            ? '#1f5226'
            : '#307735';
      ctx.fillRect(b * bandW, 0, bandW + 1, size);

      // Crisp mower roller edge highlight & shadow seam
      ctx.fillStyle = b % 2 === 0 ? 'rgba(255, 255, 255, 0.045)' : 'rgba(6, 20, 8, 0.10)';
      ctx.fillRect(b * bandW, 0, 3.5, size);
    }

    // Organic soil/turf density patches so the ground never looks flat or plastic
    for (let i = 0; i < 480; i++) {
      const px = Math.random() * size;
      const py = Math.random() * size;
      const r = 10 + Math.random() * 28;
      const g = ctx.createRadialGradient(px, py, 1, px, py, r);
      const warm = Math.random() > 0.52;
      g.addColorStop(
        0,
        warm
          ? isWet
            ? 'rgba(42, 76, 30, 0.15)'
            : 'rgba(92, 146, 52, 0.16)'
          : isWet
            ? 'rgba(8, 24, 10, 0.20)'
            : 'rgba(14, 42, 16, 0.16)'
      );
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fast ImageData directional grass blade grain (replaces 72k slow fillRect calls)
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let seed = 4109;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const r = (seed >>> 24) & 255;
        if (r > 202 || r < 52) {
          const d = r > 202 ? (r - 202) * 0.55 : -(52 - r) * 0.52;
          const baseIdx = (y * size + x) * 4;
          for (let dy = 0; dy < 3 && y + dy < size; dy++) {
            const idx = baseIdx + dy * size * 4;
            data[idx] = Math.max(0, Math.min(255, data[idx] + d * 0.72));
            data[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] + d));
            data[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] + d * 0.42));
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Crisp inner/outer white rail chalk curbing
    ctx.fillStyle = 'rgba(241, 245, 249, 0.42)';
    ctx.fillRect(3, 0, 7, size);
    ctx.fillRect(size - 10, 0, 7, size);

    if (isWet) {
      ctx.fillStyle = 'rgba(8, 20, 12, 0.22)';
      ctx.fillRect(0, 0, size, size);
    }
  } else if (surface === 'dirt') {
    ctx.fillStyle = isWet ? '#4a321e' : '#a07346';
    ctx.fillRect(0, 0, size, size);

    // Subtle multi-tonal loam/sand moisture bands
    for (let i = 0; i < 240; i++) {
      const px = Math.random() * size;
      const py = Math.random() * size;
      const r = 14 + Math.random() * 34;
      const g = ctx.createRadialGradient(px, py, 2, px, py, r);
      const dark = Math.random() > 0.48;
      g.addColorStop(
        0,
        dark
          ? isWet
            ? 'rgba(28, 17, 9, 0.24)'
            : 'rgba(88, 56, 28, 0.18)'
          : isWet
            ? 'rgba(102, 74, 46, 0.16)'
            : 'rgba(222, 178, 126, 0.20)'
      );
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Longitudinal track harrow rake furrows
    for (let x = 0; x < size; x += 8) {
      ctx.fillStyle = isWet ? 'rgba(24, 14, 7, 0.28)' : 'rgba(98, 62, 30, 0.25)';
      ctx.fillRect(x, 0, 3.5, size);
      ctx.fillStyle = isWet ? 'rgba(118, 86, 56, 0.14)' : 'rgba(238, 198, 150, 0.20)';
      ctx.fillRect(x + 3.5, 0, 2, size);
    }

    // Fast ImageData quartz sand grains & small pebbles
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let seed = 7331;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const r = (seed >>> 24) & 255;
      if (r > 196) {
        const lift = (r - 196) * 0.65;
        data[i] = Math.min(255, data[i] + lift);
        data[i + 1] = Math.min(255, data[i + 1] + lift * 0.85);
        data[i + 2] = Math.min(255, data[i + 2] + lift * 0.62);
      } else if (r < 48) {
        const drop = (48 - r) * 0.65;
        data[i] = Math.max(0, data[i] - drop);
        data[i + 1] = Math.max(0, data[i + 1] - drop * 0.85);
        data[i + 2] = Math.max(0, data[i + 2] - drop * 0.7);
      }
    }
    ctx.putImageData(img, 0, 0);

    // Cushion border edges
    ctx.fillStyle = 'rgba(245, 224, 194, 0.22)';
    ctx.fillRect(0, 0, 10, size);
    ctx.fillRect(size - 10, 0, 10, size);
  } else {
    // Synthetic polytrack (Tapeta / Polytrack waxed silica & fibers)
    ctx.fillStyle = isWet ? '#1b212a' : '#2e3642';
    ctx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 12) {
      ctx.fillStyle = 'rgba(12, 17, 26, 0.24)';
      ctx.fillRect(x, 0, 3.5, size);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.fillRect(x + 4, 0, 2, size);
    }
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let seed = 9001;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const r = (seed >>> 24) & 255;
      if (r > 205) {
        const v = (r - 205) * 0.6;
        data[i] = Math.min(255, data[i] + v * 0.7);
        data[i + 1] = Math.min(255, data[i + 1] + v * 0.85);
        data[i + 2] = Math.min(255, data[i + 2] + v * 1.15);
      } else if (r < 42) {
        const v = (42 - r) * 0.55;
        data[i] = Math.max(0, data[i] - v);
        data[i + 1] = Math.max(0, data[i + 1] - v);
        data[i + 2] = Math.max(0, data[i + 2] - v);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = finalizeColorTexture(canvas, 1, 24, maxAniso);
  textureCache.set(key, tex);
  return tex;
}

export function createSurfaceBumpTexture(
  surface: SurfaceType,
  maxAniso = 4
): THREE.CanvasTexture {
  const key = `surface_bump_v1_${surface}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  if (surface === 'dirt') {
    for (let x = 0; x < size; x += 6) {
      ctx.fillStyle = 'rgba(38,38,38,0.42)';
      ctx.fillRect(x, 0, 2.5, size);
      ctx.fillStyle = 'rgba(218,218,218,0.30)';
      ctx.fillRect(x + 2.5, 0, 2, size);
    }
  } else if (surface === 'synthetic') {
    for (let x = 0; x < size; x += 8) {
      ctx.fillStyle = 'rgba(55,55,55,0.30)';
      ctx.fillRect(x, 0, 2, size);
    }
  }
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  let seed = surface === 'turf' ? 2213 : surface === 'dirt' ? 4421 : 6637;
  const amp = surface === 'turf' ? 42 : surface === 'dirt' ? 38 : 30;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const r = ((seed >>> 24) & 255) / 255 - 0.5;
    const v = Math.max(0, Math.min(255, Math.round(data[i] + r * amp * 2)));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);

  // Data texture: keep default NoColorSpace (do NOT set sRGB)
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function createFinishLineMatTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'finish_mat_v2';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  // PlaneGeometry(1.45, trackWidth) rotated -PI/2 -> U along run direction (1.45m), V across trackWidth
  const w = 128;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Vivid racing red outer borders so finish strip pops against green turf and warm dirt alike
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, w, h);

  // Crisp white edge pinstripes
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 0, 6, h);
  ctx.fillRect(w - 20, 0, 6, h);

  // High-contrast 4-column checkerboard center
  const cols = 4;
  const startX = 24;
  const innerW = w - 48;
  const cellW = innerW / cols;
  const cellH = 32;
  for (let y = 0; y < h; y += cellH) {
    const rowIdx = Math.floor(y / cellH);
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (rowIdx + c) % 2 === 0 ? '#ffffff' : '#090d16';
      ctx.fillRect(startX + c * cellW, y, cellW + 0.5, cellH + 0.5);
    }
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Computes anatomical equine hair-flow direction vector (dx, dy) in canvas space (0..1, 0..1)
 * matching HorseMeshBuilder unified body+neck UVs:
 *   x = 0.00 croup -> 0.62 withers/shoulder -> 0.72 chest/neck base -> 1.00 poll
 *   y = 0/1 dorsal spine/crest -> 0.25 left flank -> 0.50 belly/throat -> 0.75 right flank
 */
function sampleEquineHairFlow(nx: number, ny: number): { dx: number; dy: number } {
  const flankSign = ny < 0.5 ? 1 : -1;
  let dx = -0.94;
  let dy = flankSign * Math.sin(ny * Math.PI * 2) * 0.28;

  // Neck hair sweep (nx > 0.68): runs down-and-back from poll/crest toward shoulder
  if (nx > 0.68) {
    const neckBlend = Math.min(1, (nx - 0.68) / 0.14);
    dx = THREE.MathUtils.lerp(dx, -0.82, neckBlend);
    dy = THREE.MathUtils.lerp(dy, flankSign * (0.34 + 0.14 * Math.sin(ny * Math.PI * 2)), neckBlend);
  }

  // Shoulder & pectoral swirl near chest (nx ~ 0.66..0.78)
  const chestDist = Math.hypot(nx - 0.72, ny - 0.5);
  if (chestDist < 0.15) {
    const w = 1 - chestDist / 0.15;
    dx += w * 0.34;
    dy += flankSign * w * 0.42;
  }

  // Authentic flank / stifle hair whorl (covlick) near nx ~ 0.28, ny ~ 0.33 / 0.67
  const whorlY = ny < 0.5 ? 0.33 : 0.67;
  const wdx = nx - 0.28;
  const wdy = ny - whorlY;
  const wDist = Math.hypot(wdx, wdy);
  if (wDist < 0.09 && wDist > 0.002) {
    const w = (1 - wDist / 0.09) * 0.54;
    dx += (-wdy / wDist) * w;
    dy += (wdx / wDist) * w;
  }

  const len = Math.hypot(dx, dy) || 1;
  return { dx: dx / len, dy: dy / len };
}

let cachedHairGrainTile: HTMLCanvasElement | null = null;
function getCachedHairGrainTile(): HTMLCanvasElement {
  if (cachedHairGrainTile) return cachedHairGrainTile;
  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d')!;
  const img = tctx.createImageData(size, size);
  const data = img.data;

  // Seeded directional horizontal horsehair micro-grain that wraps seamlessly
  let seed = 88421;
  const rowBias = new Int8Array(size);
  for (let y = 0; y < size; y++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    rowBias[y] = (((seed >>> 24) & 31) - 16) >> 1;
  }

  for (let s = 0; s < 1600; s++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const x0 = (seed >>> 16) & 255;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const y0 = (seed >>> 16) & 255;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const len = 5 + ((seed >>> 20) & 7);
    const bright = ((seed >>> 28) & 1) === 1;
    const alpha = 18 + ((seed >>> 12) & 23);

    for (let k = 0; k < len; k++) {
      const px = (x0 + k) & 255;
      const py = (y0 + (((k * rowBias[y0 & 255]) >> 4) & 1)) & 255;
      const idx = (py * size + px) * 4;
      const shade = bright ? 250 : 12;
      data[idx] = shade;
      data[idx + 1] = bright ? 242 : 8;
      data[idx + 2] = bright ? 228 : 5;
      data[idx + 3] = Math.min(255, data[idx + 3] + alpha);
    }
  }
  tctx.putImageData(img, 0, 0);
  cachedHairGrainTile = tile;
  return tile;
}

export function createHorseCoatTexture(visuals: HorseVisuals, maxAniso = 4): THREE.CanvasTexture {
  const key = `coat_v13_${visuals.coat}_${visuals.coatHex}_${visuals.secondaryCoatHex}_${visuals.dappleIntensity}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const coat = visuals.coat;
  const isGrey = coat === 'kir';
  const isBoz = coat === 'boz';
  const isKula = coat === 'kula';
  const isBlack = coat === 'siyah' || coat === 'yagiz';
  const isChestnut = coat === 'al';

  // Rich vertical anatomical coat gradient (v=0 dorsal spine -> v=0.25 left flank -> v=0.5 belly -> v=0.75 right flank -> v=1 spine)
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  const dorsalBase = isGrey ? visuals.coatHex : visuals.secondaryCoatHex;
  const bellyTone = isGrey
    ? '#cdd4de'
    : isKula
      ? '#d2a25e'
      : isBoz
        ? '#58606d'
        : visuals.secondaryCoatHex;
  grad.addColorStop(0.0, dorsalBase);
  grad.addColorStop(0.08, visuals.coatHex);
  grad.addColorStop(0.32, visuals.coatHex);
  grad.addColorStop(0.50, bellyTone);
  grad.addColorStop(0.68, visuals.coatHex);
  grad.addColorStop(0.92, visuals.coatHex);
  grad.addColorStop(1.0, dorsalBase);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const paintRadial = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    innerColor: string,
    outerColor = 'rgba(0,0,0,0)'
  ) => {
    const r = Math.max(rx, ry);
    const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    g.addColorStop(0, innerColor);
    g.addColorStop(0.58, innerColor.replace(/[\d.]+\)$/, (m) => `${(parseFloat(m) * 0.38).toFixed(3)})`));
    g.addColorStop(1, outerColor);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / r, ry / r);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const hiAlpha = isGrey ? '0.18' : isBlack ? '0.18' : '0.24';
  const shAlpha = isGrey ? '0.18' : isBlack ? '0.28' : '0.38';

  // Sculpted anatomical light/shadow muscle modeling on both symmetrical flanks
  for (const vy of [0.24, 0.76]) {
    const sign = vy < 0.5 ? 1 : -1;
    // Hindquarter / gluteal muscle shelf highlight & deep biceps femoris cleft
    paintRadial(size * 0.14, size * vy, 138, 92, `rgba(255, 246, 228, ${hiAlpha})`);
    paintRadial(size * 0.21, size * (vy + sign * 0.045), 56, 102, `rgba(0, 0, 0, ${shAlpha})`);
    // Shoulder / triceps muscle belly highlight & deep girth crease
    paintRadial(size * 0.57, size * vy, 126, 84, `rgba(255, 246, 228, ${hiAlpha})`);
    paintRadial(size * 0.50, size * (vy + sign * 0.06), 46, 94, `rgba(0, 0, 0, ${isGrey ? '0.14' : '0.28'})`);
    // Neck splenius highlight & jugular furrow
    paintRadial(size * 0.80, size * (vy - sign * 0.05), 116, 48, `rgba(255, 244, 224, ${isBlack ? '0.15' : '0.19'})`);
    paintRadial(size * 0.82, size * (vy + sign * 0.10), 126, 30, `rgba(0, 0, 0, ${isGrey ? '0.15' : '0.30'})`);
    // Pectoral chest shadow & girth pocket
    paintRadial(size * 0.69, size * 0.50, 98, 128, `rgba(0, 0, 0, ${isGrey ? '0.15' : '0.32'})`);
    // Rib barrel & athletic flank tuck
    paintRadial(size * 0.42, size * vy, 160, 70, 'rgba(255, 242, 220, 0.12)');
    paintRadial(size * 0.30, size * (vy + sign * 0.095), 86, 58, `rgba(0, 0, 0, ${isGrey ? '0.14' : '0.28'})`);
  }

  // Warm mahogany undertones for Yagiz/Siyah, deep copper-bay depth for Al/Doru
  if (isBlack) {
    for (const vy of [0.24, 0.76]) {
      paintRadial(size * 0.31, size * (vy + (vy < 0.5 ? 0.10 : -0.10)), 95, 58, 'rgba(68, 36, 22, 0.18)');
      paintRadial(size * 0.58, size * vy, 92, 54, 'rgba(56, 38, 28, 0.14)');
    }
  } else if (isChestnut) {
    for (const vy of [0.24, 0.76]) {
      paintRadial(size * 0.45, size * vy, 180, 95, 'rgba(148, 56, 16, 0.24)');
      paintRadial(size * 0.12, size * vy, 120, 88, 'rgba(72, 22, 8, 0.20)');
      paintRadial(size * 0.84, size * vy, 118, 72, 'rgba(84, 28, 10, 0.16)');
    }
  } else if (coat === 'doru') {
    for (const vy of [0.24, 0.76]) {
      paintRadial(size * 0.10, size * vy, 132, 98, 'rgba(20, 8, 4, 0.24)');
      paintRadial(size * 0.84, size * vy, 126, 76, 'rgba(18, 8, 4, 0.22)');
    }
  } else if (isBoz) {
    // Iron-grey / steel-roan dark shading on shoulder, neck & hindquarters
    for (const vy of [0.24, 0.76]) {
      paintRadial(size * 0.12, size * vy, 140, 110, 'rgba(28, 34, 44, 0.24)');
      paintRadial(size * 0.62, size * vy, 125, 96, 'rgba(28, 34, 44, 0.22)');
      paintRadial(size * 0.84, size * vy, 130, 82, 'rgba(22, 28, 38, 0.30)');
    }
  }

  // Dorsal croup, withers & neck-crest highlight
  paintRadial(size * 0.55, 10, 145, 42, 'rgba(255, 248, 236, 0.11)');
  paintRadial(size * 0.55, size - 10, 145, 42, 'rgba(255, 248, 236, 0.11)');
  paintRadial(size * 0.14, 10, 135, 40, 'rgba(255, 248, 236, 0.09)');
  paintRadial(size * 0.14, size - 10, 135, 40, 'rgba(255, 248, 236, 0.09)');

  // Authentic dorsal eel stripe (especially crisp on Kula buckskin/dun and subtle on Doru)
  const dorsalAlpha = isKula ? 0.74 : isGrey ? 0.06 : isBoz ? 0.34 : 0.28;
  const dorsalBand = isKula ? 18 : 13;
  ctx.fillStyle = `rgba(12, 8, 5, ${dorsalAlpha})`;
  ctx.fillRect(0, 0, size, dorsalBand);
  ctx.fillRect(0, size - dorsalBand, size, dorsalBand);

  // Subtle primitive shoulder bar on Kula coats
  if (isKula) {
    for (const vy of [0.16, 0.84]) {
      paintRadial(size * 0.56, size * vy, 24, 110, 'rgba(24, 16, 10, 0.16)');
    }
  }

  // Ventral belly soft darker under-tone for crisp athletic underline
  paintRadial(size * 0.46, size * 0.50, 270, 96, `rgba(14, 8, 5, ${isGrey ? '0.12' : '0.32'})`);

  // Shoulder blade demarcation, ribcage cadence & superficial vein tone
  for (const vy of [0.27, 0.73]) {
    const dir = vy < 0.5 ? 1 : -1;
    ctx.strokeStyle = `rgba(0, 0, 0, ${isGrey ? '0.07' : '0.13'})`;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(size * 0.56, size * (vy - 0.13));
    ctx.quadraticCurveTo(size * 0.51, size * vy, size * 0.57, size * (vy + 0.15));
    ctx.stroke();

    ctx.strokeStyle = `rgba(0, 0, 0, ${isGrey ? '0.036' : '0.062'})`;
    ctx.lineWidth = 6.2;
    for (let r = 0; r < 6; r++) {
      const rx = size * (0.31 + r * 0.036);
      ctx.beginPath();
      ctx.moveTo(rx, size * (vy - 0.11));
      ctx.quadraticCurveTo(rx - 12, size * vy, rx + 8, size * (vy + 0.11));
      ctx.stroke();
    }

    ctx.strokeStyle = `rgba(255, 232, 210, ${isGrey ? '0.045' : '0.062'})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(size * 0.60, size * (vy - dir * 0.04));
    ctx.bezierCurveTo(
      size * 0.48,
      size * (vy + dir * 0.02),
      size * 0.39,
      size * (vy + dir * 0.06),
      size * 0.28,
      size * (vy + dir * 0.03)
    );
    ctx.stroke();
  }

  // Fast cached directional horsehair grain tile + crisp anatomical guard-hair pass (100x faster, sharper grain)
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const coatTile = getCachedHairGrainTile();
  const pat = ctx.createPattern(coatTile, 'repeat');
  if (pat) {
    ctx.save();
    ctx.globalAlpha = isBlack ? 0.52 : isGrey ? 0.44 : 0.62;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const flow = sampleEquineHairFlow(x / size, y / size);
    const len = 7.5 + rand() * 10.5;
    const jitter = (rand() - 0.5) * 0.18;
    const dx = flow.dx * len - flow.dy * len * jitter;
    const dy = flow.dy * len + flow.dx * len * jitter;
    const mx = x + dx * 0.52 + (rand() - 0.5) * 1.1;
    const my = y + dy * 0.52 + (rand() - 0.5) * 1.1;

    const rType = rand();
    if (rType > 0.52) {
      ctx.strokeStyle = isGrey
        ? `rgba(255, 255, 255, ${(0.11 + rand() * 0.10).toFixed(3)})`
        : isBoz
          ? `rgba(225, 232, 242, ${(0.095 + rand() * 0.085).toFixed(3)})`
          : isBlack
            ? `rgba(186, 200, 228, ${(0.055 + rand() * 0.055).toFixed(3)})`
            : `rgba(255, 242, 222, ${(0.08 + rand() * 0.08).toFixed(3)})`;
      ctx.lineWidth = 0.72 + rand() * 0.5;
    } else {
      ctx.strokeStyle = isGrey
        ? `rgba(88, 98, 114, ${(0.065 + rand() * 0.055).toFixed(3)})`
        : isBoz
          ? `rgba(34, 40, 50, ${(0.085 + rand() * 0.06).toFixed(3)})`
          : `rgba(12, 6, 4, ${(0.075 + rand() * 0.065).toFixed(3)})`;
      ctx.lineWidth = 0.8 + rand() * 0.55;
    }

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx, my, x + dx, y + dy);
    ctx.stroke();
  }

  // Natural organic dappling rosettes (Kir pearly dapples, Boz iron-grey dapples, warm Doru/Al/Kula dapples)
  const effectiveDapple = isBoz ? Math.max(0.36, visuals.dappleIntensity) : visuals.dappleIntensity;
  if (effectiveDapple > 0.05) {
    const count = Math.floor(effectiveDapple * (isGrey || isBoz ? 280 : 340));
    for (let i = 0; i < count; i++) {
      const x = rand() * size;
      const y = size * 0.07 + rand() * size * 0.86;
      const r = 7 + rand() * 16;
      if (isGrey) {
        ctx.strokeStyle = `rgba(120, 132, 148, ${0.07 + effectiveDapple * 0.09})`;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(252, 253, 255, ${0.15 + effectiveDapple * 0.15})`;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
        ctx.fill();
      } else if (isBoz) {
        ctx.strokeStyle = `rgba(38, 46, 58, ${0.10 + effectiveDapple * 0.12})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(218, 226, 236, ${0.14 + effectiveDapple * 0.16})`;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.56, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255, 226, 188, ${effectiveDapple * 0.095})`;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  return registerCachedTexture(key, tex);
}

export function createEquineHeadTexture(visuals: HorseVisuals, maxAniso = 4): THREE.CanvasTexture {
  const key = `head_v12_${visuals.coat}_${visuals.coatHex}_${visuals.muzzleHex}_${visuals.hasBlaze}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const isGrey = visuals.coat === 'kir';
  const isBoz = visuals.coat === 'boz';
  const isKula = visuals.coat === 'kula';
  const muzzleTarget = isKula ? '#1a110b' : isBoz ? '#232832' : visuals.muzzleHex;

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, visuals.coatHex);
  grad.addColorStop(0.73, visuals.coatHex);
  grad.addColorStop(0.87, muzzleTarget);
  grad.addColorStop(1, muzzleTarget);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const paintSoftGradient = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    centerColor: string,
    midColor: string
  ) => {
    const r = Math.max(rx, ry);
    const g = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0, centerColor);
    g.addColorStop(0.55, midColor);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / r, ry / r);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (const cy of [size * 0.24, size * 0.76]) {
    const sign = cy < size * 0.5 ? -1 : 1;
    // Orbital / cheek hollow
    paintSoftGradient(
      size * 0.34,
      cy,
      82,
      48,
      `rgba(0, 0, 0, ${isGrey ? '0.09' : '0.16'})`,
      `rgba(0, 0, 0, ${isGrey ? '0.035' : '0.065'})`
    );

    // Subtle dark periocular ring around eye socket (aligned to cosT ~ 0.24)
    paintSoftGradient(
      size * 0.27,
      cy - sign * 18,
      24,
      16,
      'rgba(10, 6, 4, 0.42)',
      'rgba(10, 6, 4, 0.14)'
    );

    // Masseter jowl & zygomatic cheek ridge modeling
    paintSoftGradient(
      size * 0.28,
      cy + sign * 58,
      64,
      42,
      'rgba(0, 0, 0, 0.18)',
      'rgba(0, 0, 0, 0.05)'
    );
    paintSoftGradient(
      size * 0.44,
      cy + sign * 8,
      78,
      20,
      'rgba(255, 244, 228, 0.11)',
      'rgba(255, 244, 228, 0.025)'
    );

    // Delicate facial veins along cheek & nasal side
    ctx.strokeStyle = 'rgba(255,244,234,0.065)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(size * 0.33, cy);
    ctx.quadraticCurveTo(size * 0.52, cy - sign * 8, size * 0.72, cy - sign * 2);
    ctx.stroke();

    // Soft dark nostril cavity rim shading
    paintSoftGradient(
      size * 0.85,
      cy - sign * 28,
      22,
      14,
      'rgba(8, 4, 4, 0.44)',
      'rgba(8, 4, 4, 0.14)'
    );
  }

  // Darkened ear-tip rim shading along poll u=0..0.10
  paintSoftGradient(size * 0.05, size * 0.12, 34, 46, 'rgba(12, 8, 6, 0.20)', 'rgba(12, 8, 6, 0.06)');
  paintSoftGradient(size * 0.05, size * 0.88, 34, 46, 'rgba(12, 8, 6, 0.20)', 'rgba(12, 8, 6, 0.06)');

  // Grey horse pinkish-slate muzzle mottling
  if (isGrey) {
    paintSoftGradient(size * 0.93, size * 0.5, 42, 92, 'rgba(138, 98, 96, 0.22)', 'rgba(138, 98, 96, 0.06)');
  }

  const hairPat = ctx.createPattern(getCachedHairGrainTile(), 'repeat');
  if (hairPat) {
    ctx.save();
    ctx.globalAlpha = 0.44;
    ctx.fillStyle = hairPat;
    ctx.fillRect(0, 0, size * 0.86, size);
    ctx.restore();
  }

  let seed = 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.lineCap = 'round';
  for (let i = 0; i < 950; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const nx = x / size;
    const ny = y / size;
    const isMuzzle = nx > 0.82;
    const len = isMuzzle ? 2.4 + rand() * 2.0 : 5.5 + rand() * 5.0;
    const dyDir = (ny < 0.5 ? 1 : -1) * Math.sin(ny * Math.PI * 2) * 0.22;
    ctx.strokeStyle =
      rand() > 0.46
        ? `rgba(255, 248, 240, ${isMuzzle ? '0.04' : '0.075'})`
        : `rgba(0, 0, 0, ${isMuzzle ? '0.055' : '0.085'})`;
    ctx.lineWidth = isMuzzle ? 0.55 : 0.80;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + dyDir * len + (rand() - 0.5) * 1.4);
    ctx.stroke();
  }

  // Velvety dark muzzle skin pores + whisker dimples
  for (let i = 0; i < 320; i++) {
    const mx = size * (0.86 + rand() * 0.14);
    const my = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,240,232,0.05)';
    ctx.fillRect(mx, my, 1.4, 1.4);
  }

  // Delicate, anatomical thoroughbred star + fine tapered nasal stripe (never washes out the head)
  if (visuals.hasBlaze) {
    const paintBlazeStrip = (centerY: number) => {
      const g = ctx.createLinearGradient(size * 0.16, centerY, size * 0.72, centerY);
      g.addColorStop(0, 'rgba(244, 240, 232, 0.08)');
      g.addColorStop(0.18, 'rgba(248, 244, 238, 0.88)');
      g.addColorStop(0.76, 'rgba(240, 234, 224, 0.76)');
      g.addColorStop(1, 'rgba(240, 234, 224, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(size * 0.16, centerY);
      ctx.quadraticCurveTo(size * 0.24, centerY - 12, size * 0.34, centerY - 6.5);
      ctx.lineTo(size * 0.56, centerY - 4.0);
      ctx.lineTo(size * 0.72, centerY - 2.2);
      ctx.lineTo(size * 0.72, centerY + 2.2);
      ctx.lineTo(size * 0.56, centerY + 4.0);
      ctx.lineTo(size * 0.34, centerY + 6.5);
      ctx.quadraticCurveTo(size * 0.24, centerY + 12, size * 0.16, centerY);
      ctx.closePath();
      ctx.fill();
    };
    paintBlazeStrip(0);
    paintBlazeStrip(size);
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return registerCachedTexture(key, tex);
}

/**
 * Generates shared 512x512 anatomical equine heightfield for tangent-space NormalMap + RoughnessMap
 * matching unified Body+Neck UVs (0..0.68 trunk, 0.68..1.0 neck).
 */
function buildEquineHeightField(size = 512): Float32Array {
  const height = new Float32Array(size * size);
  height.fill(0.5);

  const addEllipticalMuscle = (
    uCenter: number,
    vCenter: number,
    ru: number,
    rv: number,
    amp: number
  ) => {
    const u0 = Math.max(0, Math.floor((uCenter - ru) * size));
    const u1 = Math.min(size - 1, Math.ceil((uCenter + ru) * size));
    const vMin = Math.floor((vCenter - rv) * size);
    const vMax = Math.ceil((vCenter + rv) * size);

    for (let y = vMin; y <= vMax; y++) {
      const wy = ((y % size) + size) % size;
      const dv = (y / size - vCenter) / rv;
      for (let x = u0; x <= u1; x++) {
        const du = (x / size - uCenter) / ru;
        const d2 = du * du + dv * dv;
        if (d2 < 1.0) {
          const inv = 1.0 - d2;
          height[wy * size + x] += amp * inv * inv;
        }
      }
    }
  };

  // Symmetrical muscular contours on both flanks (v ~ 0.24 & v ~ 0.76)
  for (const vy of [0.24, 0.76]) {
    const sign = vy < 0.5 ? 1 : -1;
    // Gluteus & thigh
    addEllipticalMuscle(0.14, vy, 0.11, 0.16, 0.36);
    addEllipticalMuscle(0.20, vy + sign * 0.04, 0.055, 0.14, -0.22);
    addEllipticalMuscle(0.25, vy + sign * 0.03, 0.075, 0.13, 0.25);
    // Shoulder / triceps & deltoid
    addEllipticalMuscle(0.58, vy - sign * 0.02, 0.095, 0.14, 0.36);
    addEllipticalMuscle(0.65, vy + sign * 0.05, 0.072, 0.12, 0.28);
    addEllipticalMuscle(0.51, vy, 0.042, 0.15, -0.21);
    // Neck splenius & jugular furrow
    addEllipticalMuscle(0.81, vy - sign * 0.06, 0.11, 0.09, 0.24);
    addEllipticalMuscle(0.82, vy + sign * 0.09, 0.12, 0.05, -0.22);
    // Ribcage cadence
    for (let r = 0; r < 6; r++) {
      addEllipticalMuscle(0.32 + r * 0.034, vy + sign * 0.02, 0.015, 0.12, 0.11);
    }
  }

  // Subcutaneous vascular branches (veins across shoulder, ribcage & thigh)
  const paintVein = (pts: [number, number][], strength: number, radiusPx: number) => {
    const steps = 85;
    for (let s = 0; s < steps; s++) {
      const t = s / (steps - 1);
      const segF = t * (pts.length - 1);
      const i0 = Math.min(pts.length - 2, Math.floor(segF));
      const f = segF - i0;
      const cx = THREE.MathUtils.lerp(pts[i0][0], pts[i0 + 1][0], f) * size;
      const cy = THREE.MathUtils.lerp(pts[i0][1], pts[i0 + 1][1], f) * size;
      const rInt = Math.ceil(radiusPx);
      for (let dy = -rInt; dy <= rInt; dy++) {
        const py = (((Math.round(cy) + dy) % size) + size) % size;
        for (let dx = -rInt; dx <= rInt; dx++) {
          const px = Math.max(0, Math.min(size - 1, Math.round(cx) + dx));
          const d = Math.hypot(dx, dy) / radiusPx;
          if (d < 1) {
            height[py * size + px] += strength * (1 - d * d);
          }
        }
      }
    }
  };

  for (const vy of [0.27, 0.73]) {
    const dir = vy < 0.5 ? 1 : -1;
    paintVein(
      [
        [0.59, vy - dir * 0.05],
        [0.49, vy + dir * 0.02],
        [0.39, vy + dir * 0.06],
        [0.27, vy + dir * 0.04],
      ],
      0.088,
      2.3
    );
    paintVein(
      [
        [0.47, vy + dir * 0.03],
        [0.40, vy - dir * 0.02],
        [0.33, vy - dir * 0.05],
      ],
      0.064,
      1.9
    );
    paintVein(
      [
        [0.21, vy - dir * 0.03],
        [0.16, vy + dir * 0.04],
        [0.10, vy + dir * 0.07],
      ],
      0.074,
      2.0
    );
    // Jugular vein along lower neck
    paintVein(
      [
        [0.92, vy + dir * 0.08],
        [0.82, vy + dir * 0.09],
        [0.71, vy + dir * 0.07],
      ],
      0.068,
      1.8
    );
  }

  // Fast seeded directional hair-strand micro-relief across heightfield
  let seed = 13379;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const n = ((seed >>> 24) & 255) / 255 - 0.5;
      const streak = Math.sin(y * 0.85 + Math.cos(x * 0.14) * 1.4) * 0.011;
      height[y * size + x] += n * 0.022 + streak;
    }
  }

  return height;
}

let cachedHeightField: Float32Array | null = null;
const EQUINE_HEIGHT_SIZE = 512;
function getEquineHeightField(size = EQUINE_HEIGHT_SIZE): Float32Array {
  if (!cachedHeightField || cachedHeightField.length !== size * size) {
    cachedHeightField = buildEquineHeightField(size);
  }
  return cachedHeightField;
}

export function createHorseCoatNormalTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'coat_normal_v5';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = EQUINE_HEIGHT_SIZE;
  const h = getEquineHeightField(size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const strength = 2.45;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(size - 1, x + 1);
      const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

export function createHorseCoatRoughnessTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'coat_roughness_v4';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = EQUINE_HEIGHT_SIZE;
  const h = getEquineHeightField(size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let i = 0; i < size * size; i++) {
    const relief = Math.max(-0.28, Math.min(0.38, h[i] - 0.5));
    const rVal = Math.max(142, Math.min(234, Math.round(192 - relief * 90)));
    const idx = i * 4;
    data[idx] = rVal;
    data[idx + 1] = rVal;
    data[idx + 2] = rVal;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

/**
 * Dedicated anatomical Ambient Occlusion map (channel = 0 -> binds to primary UV)
 * darkening ventral belly, sternum cleft, elbow/flank hollows, and inter-rib muscle creases.
 */
export function createHorseCoatAOTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'coat_ao_v2';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = EQUINE_HEIGHT_SIZE;
  const h = getEquineHeightField(size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // Subtle natural ventral shading (clean chest without muddy dark bottom)
  const bellyGrad = ctx.createLinearGradient(0, 0, 0, size);
  bellyGrad.addColorStop(0.0, '#fcfcfc');
  bellyGrad.addColorStop(0.28, '#ffffff');
  bellyGrad.addColorStop(0.50, '#d0d0d0');
  bellyGrad.addColorStop(0.72, '#ffffff');
  bellyGrad.addColorStop(1.0, '#fcfcfc');
  ctx.fillStyle = bellyGrad;
  ctx.fillRect(0, 0, size, size);

  // Flank pocket, elbow crease & pectoral cleft AO
  const paintAO = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    const r = Math.max(rx, ry);
    const g = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0, `rgba(0,0,0,${alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / r, ry / r);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (const vy of [0.28, 0.72]) {
    const sign = vy < 0.5 ? 1 : -1;
    paintAO(size * 0.24, size * (vy + sign * 0.06), 44, 58, 0.18);
    paintAO(size * 0.52, size * (vy + sign * 0.09), 42, 54, 0.16);
    paintAO(size * 0.82, size * (vy + sign * 0.11), 76, 26, 0.14);
  }
  paintAO(size * 0.69, size * 0.50, 64, 78, 0.15);

  // Subtle muscle-crease cavity darkening from heightfield troughs
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const trough = Math.max(0, 0.5 - h[i]);
    const mul = Math.max(0.84, 1.0 - trough * 0.36);
    const idx = i * 4;
    const v = Math.round(data[idx] * mul);
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

/**
 * Clean upper-limb (thigh / gaskin / shoulder / forearm) coat texture matching the trunk flank
 * without torso belly AO bands or ribcage stripes, fading seamlessly to lower-leg points at the hock/knee.
 */
export function createUpperLimbCoatTexture(
  visuals: HorseVisuals,
  maxAniso = 4
): THREE.CanvasTexture {
  const key = `upper_limb_v2_${visuals.coat}_${visuals.coatHex}_${visuals.secondaryCoatHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const coat = visuals.coat;
  const isGrey = coat === 'kir';
  const isBlack = coat === 'siyah' || coat === 'yagiz';

  // u goes from x=0 (hip/shoulder socket inside trunk) to x=w (hock/knee joint)
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, visuals.coatHex);
  g.addColorStop(0.86, visuals.coatHex);
  g.addColorStop(1.0, visuals.coatHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Gentle longitudinal muscular highlight matching trunk coat luminance seamlessly
  const muscleShade = ctx.createLinearGradient(0, 0, 0, h);
  muscleShade.addColorStop(0.0, isGrey ? 'rgba(255,255,255,0.06)' : 'rgba(255,246,228,0.08)');
  muscleShade.addColorStop(0.24, isGrey ? 'rgba(255,255,255,0.05)' : 'rgba(255,244,224,0.07)');
  muscleShade.addColorStop(0.50, `rgba(0,0,0,${isGrey ? '0.04' : isBlack ? '0.07' : '0.08'})`);
  muscleShade.addColorStop(0.76, isGrey ? 'rgba(255,255,255,0.05)' : 'rgba(255,244,224,0.07)');
  muscleShade.addColorStop(1.0, isGrey ? 'rgba(255,255,255,0.06)' : 'rgba(255,246,228,0.08)');
  ctx.fillStyle = muscleShade;
  ctx.fillRect(0, 0, w, h);

  // Very subtle feathering near lower joint so upper leg blends naturally into cannon
  const jointShade = ctx.createLinearGradient(w * 0.78, 0, w, 0);
  jointShade.addColorStop(0.0, 'rgba(0,0,0,0)');
  jointShade.addColorStop(1.0, coat === 'doru' || coat === 'kula' ? 'rgba(18,10,6,0.07)' : 'rgba(0,0,0,0.04)');
  ctx.fillStyle = jointShade;
  ctx.fillRect(w * 0.78, 0, w * 0.22, h);

  const hairPat = ctx.createPattern(getCachedHairGrainTile(), 'repeat');
  if (hairPat) {
    ctx.save();
    ctx.globalAlpha = isBlack ? 0.36 : isGrey ? 0.30 : 0.42;
    ctx.fillStyle = hairPat;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return registerCachedTexture(key, tex);
}

/**
 * Seamless lower-limb texture (u = 0 top knee/hock -> u = 1 coronet) featuring natural coat-to-points
 * feathering, vertical tendon groove shading, and optional feathered white stocking/sock markings.
 */
export function createEquineLegTexture(
  visuals: HorseVisuals,
  hasSock: boolean,
  maxAniso = 4
): THREE.CanvasTexture {
  const key = `leg_v3_${visuals.coat}_${visuals.coatHex}_${hasSock ? 'sock' : 'plain'}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const coat = visuals.coat;
  const pointHex =
    coat === 'doru' || coat === 'kula'
      ? '#1a110d'
      : coat === 'boz'
        ? '#313741'
        : coat === 'kir'
          ? '#8e96a3'
          : coat === 'siyah' || coat === 'yagiz'
            ? '#131418'
            : visuals.secondaryCoatHex;

  // u goes left-to-right (x=0 top joint -> x=w bottom coronet)
  // Keep top joint region in warm coatHex and feather gradually down upper cannon so zero dark band forms
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, visuals.coatHex);
  g.addColorStop(0.14, visuals.coatHex);
  g.addColorStop(0.46, pointHex);
  g.addColorStop(1.0, pointHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle palmar/plantar tendon groove shading (v ~ 0.5)
  const tend = ctx.createLinearGradient(0, 0, 0, h);
  tend.addColorStop(0.0, 'rgba(255,244,230,0.08)');
  tend.addColorStop(0.25, 'rgba(0,0,0,0)');
  tend.addColorStop(0.45, 'rgba(0,0,0,0.22)');
  tend.addColorStop(0.50, 'rgba(255,240,220,0.06)');
  tend.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  tend.addColorStop(0.75, 'rgba(0,0,0,0)');
  tend.addColorStop(1.0, 'rgba(255,244,230,0.08)');
  ctx.fillStyle = tend;
  ctx.fillRect(0, 0, w, h);

  // Feathered white racing sock / stocking up mid-cannon
  if (hasSock) {
    const sockGrad = ctx.createLinearGradient(w * 0.44, 0, w * 0.62, 0);
    sockGrad.addColorStop(0.0, 'rgba(244, 240, 232, 0)');
    sockGrad.addColorStop(0.5, 'rgba(244, 240, 232, 0.92)');
    sockGrad.addColorStop(1.0, 'rgba(245, 242, 235, 0.98)');
    ctx.fillStyle = sockGrad;
    ctx.fillRect(w * 0.44, 0, w * 0.56, h);

    // Subtle ermine speckles along white sock border
    let seed = 3191;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 160; i++) {
      const x = w * (0.46 + rand() * 0.14);
      const y = rand() * h;
      ctx.fillStyle = rand() > 0.4 ? 'rgba(248,244,238,0.85)' : 'rgba(30,22,18,0.35)';
      ctx.fillRect(x, y, 2 + rand() * 5, 1.5);
    }
  }

  // Fast vertical equine leg hair grain via ImageData
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  let s2 = 6011;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x += 2) {
      s2 = (s2 * 1664525 + 1013904223) >>> 0;
      const r = (s2 >>> 24) & 255;
      if (r > 188 || r < 68) {
        const delta = r > 188 ? 8 : -9;
        const idx = (y * w + x) * 4;
        data[idx] = Math.max(0, Math.min(255, data[idx] + delta));
        data[idx + 1] = Math.max(0, Math.min(255, data[idx + 1] + delta));
        data[idx + 2] = Math.max(0, Math.min(255, data[idx + 2] + delta));
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return registerCachedTexture(key, tex);
}

/**
 * Realistic equine iris texture with warm amber/chestnut radial fibers and true horizontal pupil.
 */
export function createEquineEyeTexture(
  coat: HorseVisuals['coat'],
  maxAniso = 4
): THREE.CanvasTexture {
  const key = `equine_eye_v2_${coat}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Dark pigmented equine sclera & limbus (no staring white rim!)
  ctx.fillStyle = '#0d0907';
  ctx.fillRect(0, 0, size, size);

  const irisColor = coat === 'kir' || coat === 'kula' ? '#4a2912' : '#2e1608';
  const irisGrad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.38);
  irisGrad.addColorStop(0.0, '#593216');
  irisGrad.addColorStop(0.55, irisColor);
  irisGrad.addColorStop(0.88, '#140904');
  irisGrad.addColorStop(1.0, '#0a0604');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.39, 0, Math.PI * 2);
  ctx.fill();

  // Subtle dark amber iris stroma striations
  for (let a = 0; a < 96; a++) {
    const ang = (a / 96) * Math.PI * 2;
    ctx.strokeStyle = a % 2 === 0 ? 'rgba(130, 82, 36, 0.16)' : 'rgba(10, 5, 2, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * size * 0.14, cy + Math.sin(ang) * size * 0.14);
    ctx.lineTo(cx + Math.cos(ang) * size * 0.36, cy + Math.sin(ang) * size * 0.36);
    ctx.stroke();
  }

  // Deep oblong horizontal equine pupil
  ctx.fillStyle = '#020203';
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.21, size * 0.115, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle realistic corneal highlight glint
  ctx.fillStyle = 'rgba(255, 250, 240, 0.58)';
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.075, cy - size * 0.065, size * 0.026, size * 0.018, -0.3, 0, Math.PI * 2);
  ctx.fill();

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return registerCachedTexture(key, tex);
}

/**
 * Striated keratin equine hoof horn texture (pale horn on white-sock legs, dark slate otherwise).
 */
export function createEquineHoofTexture(hasSock: boolean, maxAniso = 4): THREE.CanvasTexture {
  const key = `equine_hoof_v1_${hasSock ? 'pale' : 'dark'}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  if (hasSock) {
    grad.addColorStop(0.0, '#c8b89c');
    grad.addColorStop(0.55, '#b09d7e');
    grad.addColorStop(1.0, '#786852');
  } else {
    grad.addColorStop(0.0, '#2a2729');
    grad.addColorStop(0.55, '#19181b');
    grad.addColorStop(1.0, '#121114');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Vertical horn tubules
  let seed = 4409;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i++) {
    const y = rand() * size;
    ctx.strokeStyle =
      rand() > 0.5
        ? hasSock
          ? 'rgba(245, 232, 206, 0.16)'
          : 'rgba(130, 125, 134, 0.14)'
        : 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 0.8 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (rand() - 0.5) * 4);
    ctx.stroke();
  }

  // Horizontal growth rings
  for (let x = 32; x < size - 20; x += 48) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(x, 0, 5, size);
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return registerCachedTexture(key, tex);
}

export function createHorseHairTexture(baseHex: string, maxAniso = 4): THREE.CanvasTexture {
  const key = `hair_v8_${baseHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const shade = ctx.createLinearGradient(0, 0, size, 0);
  shade.addColorStop(0.0, 'rgba(0, 0, 0, 0.36)');
  shade.addColorStop(0.32, 'rgba(0, 0, 0, 0.08)');
  shade.addColorStop(0.68, 'rgba(0, 0, 0, 0.14)');
  shade.addColorStop(1.0, 'rgba(0, 0, 0, 0.42)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 2800; i++) {
    const y = rand() * size;
    const isLight = rand() > 0.58;
    ctx.strokeStyle = isLight ? 'rgba(255, 242, 224, 0.15)' : 'rgba(0, 0, 0, 0.30)';
    ctx.lineWidth = 0.65 + rand() * 1.25;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      size * 0.33,
      y + (rand() - 0.5) * 9,
      size * 0.66,
      y + (rand() - 0.5) * 9,
      size,
      y + (rand() - 0.5) * 6
    );
    ctx.stroke();
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  return registerCachedTexture(key, tex);
}

/**
 * Generates feathered wispy strand alpha map for mane/tail ribbons (u=0 root -> u=1 tapered wispy tips).
 */
export function createHorseHairAlphaTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'hair_alpha_v3';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const baseGrad = ctx.createLinearGradient(0, 0, size, 0);
  baseGrad.addColorStop(0.0, '#ffffff');
  baseGrad.addColorStop(0.56, '#efefef');
  baseGrad.addColorStop(0.84, '#777777');
  baseGrad.addColorStop(1.0, '#000000');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  let seed = 5119;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 360; i++) {
    const y = rand() * size;
    const lenFrac = 0.70 + rand() * 0.29;
    const g = ctx.createLinearGradient(0, y, size * lenFrac, y);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.76, 'rgba(245,245,245,0.88)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6 + rand() * 2.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(size * 0.45, y + (rand() - 0.5) * 10, size * lenFrac, y + (rand() - 0.5) * 8);
    ctx.stroke();
  }

  const edgeMask = ctx.createLinearGradient(0, 0, 0, size);
  edgeMask.addColorStop(0.0, 'rgba(0,0,0,0.82)');
  edgeMask.addColorStop(0.11, 'rgba(0,0,0,0)');
  edgeMask.addColorStop(0.89, 'rgba(0,0,0,0)');
  edgeMask.addColorStop(1.0, 'rgba(0,0,0,0.82)');
  ctx.fillStyle = edgeMask;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

export function createJockeySilkNormalTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'silk_normal_v2';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      // Ripstop satin weave + diagonal crouched jersey compression folds + safety-vest panel contour
      const weave = Math.sin(x * 1.15) * Math.sin(y * 1.15) * 0.035;
      const crease =
        Math.sin(ny * Math.PI * 14 + Math.sin(nx * Math.PI * 4) * 1.8) * 0.11 +
        Math.sin((ny * 10 + nx * 3) * Math.PI) * 0.045;
      const sideSeam =
        Math.exp(-Math.pow((nx - 0.23) / 0.012, 2)) * 0.14 +
        Math.exp(-Math.pow((nx - 0.77) / 0.012, 2)) * 0.14;
      const vestEdge =
        ny > 0.24 && ny < 0.76
          ? Math.exp(-Math.pow((nx - 0.5) / 0.16, 4)) * 0.06
          : 0;
      h[y * size + x] = 0.5 + weave + crease + sideSeam + vestEdge;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const strength = 2.8;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

export function createHorseCoatBumpTexture(maxAniso = 4): THREE.CanvasTexture {
  return createHorseCoatNormalTexture(maxAniso);
}

export function createJockeySilkTexture(
  jockey: JockeyProfile,
  maxAniso = 4,
  raceNumber?: number
): THREE.CanvasTexture {
  const effectivePattern = jockey.extraSilkPattern ?? jockey.silkPattern;
  const key = `silk_v7_${jockey.id}_${raceNumber ?? 'none'}_${jockey.silkPrimary}_${jockey.silkSecondary}_${effectivePattern}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = jockey.silkPrimary;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = jockey.silkSecondary;
  if (effectivePattern === 'solid') {
    // Solid silk with subtle tailored chest band highlight
    ctx.fillRect(0, size * 0.44, size, 12);
  } else if (effectivePattern === 'stripes') {
    for (let x = 0; x < size; x += 64) {
      ctx.fillRect(x, 0, 26, size);
    }
  } else if (effectivePattern === 'checks') {
    const cell = 64;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        if (((x / cell) + (y / cell)) % 2 === 0) {
          ctx.fillRect(x, y, cell, cell);
        }
      }
    }
  } else if (effectivePattern === 'dots') {
    for (let y = 42; y < size; y += 84) {
      const offset = ((y - 42) / 84) % 2 === 0 ? 0 : 42;
      for (let x = 32 + offset; x < size; x += 84) {
        ctx.beginPath();
        ctx.arc(x, y, 20, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (effectivePattern === 'sash') {
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-Math.PI / 4);
    ctx.fillRect(-size, -54, size * 2, 108);
    ctx.restore();
  } else if (effectivePattern === 'diamond') {
    for (let y = 64; y < size; y += 128) {
      for (let x = 64; x < size; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, y - 38);
        ctx.lineTo(x + 38, y);
        ctx.lineTo(x, y + 38);
        ctx.lineTo(x - 38, y);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (effectivePattern === 'halves') {
    ctx.fillRect(size / 2, 0, size / 2, size);
  } else {
    // stars
    for (let y = 64; y < size; y += 128) {
      for (let x = 64; x < size; x += 128) {
        ctx.beginPath();
        for (let p = 0; p < 10; p++) {
          const r = p % 2 === 0 ? 28 : 12;
          const a = (p * Math.PI) / 5 - Math.PI / 2;
          const sx = x + Math.cos(a) * r;
          const sy = y + Math.sin(a) * r;
          if (p === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Body-protector safety vest subtle shading & waist compression folds
  const waistAO = ctx.createLinearGradient(0, size * 0.70, 0, size);
  waistAO.addColorStop(0, 'rgba(0,0,0,0)');
  waistAO.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = waistAO;
  ctx.fillRect(0, size * 0.70, size, size * 0.30);

  // Subtle under-jersey body-protector shoulder/rib seam shadow
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 5;
  ctx.strokeRect(size * 0.25, size * 0.18, size * 0.50, size * 0.58);

  // Fine ripstop athletic satin weave
  ctx.strokeStyle = 'rgba(255,255,255,0.032)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Front zipper placket + metallic zipper teeth (u = 0 / u = 1 edge) & tailored side panel piping
  ctx.fillStyle = 'rgba(15, 23, 42, 0.44)';
  ctx.fillRect(0, 0, 6, size);
  ctx.fillRect(size - 6, 0, 6, size);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  for (let z = 12; z < size * 0.65; z += 7) {
    ctx.fillRect(1, z, 3, 3);
    ctx.fillRect(size - 4, z, 3, 3);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.24)';
  ctx.lineWidth = 2;
  for (const seamX of [size * 0.23, size * 0.77]) {
    ctx.beginPath();
    ctx.moveTo(seamX, 0);
    ctx.lineTo(seamX, size);
    ctx.stroke();
  }

  // Collar piping near top neck opening (u -> 1 in torso UV, y -> 0)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
  ctx.fillRect(0, 0, size, 16);
  ctx.fillStyle = jockey.silkSecondary || '#f8fafc';
  ctx.fillRect(0, 14, size, 4);

  // Dynamic crouching torso fabric tension folds across ribs & back
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 3.2;
  for (let y = 52; y < size * 0.85; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(size * 0.5, y + 12, size, y);
    ctx.stroke();
  }

  // Back race number bib panel centered on theta = PI (u = 0.50, rear spine facing chase cam)
  if (raceNumber !== undefined) {
    ctx.save();
    ctx.translate(size * 0.5, size * 0.42);
    ctx.scale(-1, 1);

    const panelW = 104;
    const panelH = 112;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.roundRect(-panelW / 2 + 3, -panelH / 2 + 4, panelW, panelH, 10);
    ctx.fill();

    ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(-panelW / 2, -panelH / 2, panelW, panelH, 10);
    ctx.fill();
    ctx.stroke();

    // Corner safety-pin grommets
    ctx.fillStyle = '#64748b';
    for (const [px, py] of [
      [-panelW / 2 + 10, -panelH / 2 + 10],
      [panelW / 2 - 10, -panelH / 2 + 10],
      [-panelW / 2 + 10, panelH / 2 - 10],
      [panelW / 2 - 10, panelH / 2 - 10],
    ]) {
      ctx.beginPath();
      ctx.arc(px, py, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 72px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(raceNumber), 0, 4);
    ctx.restore();
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  return registerCachedTexture(key, tex);
}

export function createJockeySleeveTexture(
  jockey: JockeyProfile,
  maxAniso = 4
): THREE.CanvasTexture {
  const baseColor = jockey.sleeveColor || jockey.silkPrimary;
  const accentColor = jockey.sleeveSecondary || jockey.silkSecondary || '#f8fafc';
  const effectivePattern = jockey.extraSilkPattern ?? jockey.silkPattern;
  const key = `sleeve_v5_${jockey.id}_${baseColor}_${accentColor}_${effectivePattern}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  const shoulderBlend = ctx.createLinearGradient(0, 0, size * 0.16, 0);
  shoulderBlend.addColorStop(0, 'rgba(0, 0, 0, 0.04)');
  shoulderBlend.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shoulderBlend;
  ctx.fillRect(0, 0, size * 0.16, size);

  if (effectivePattern === 'stripes' || effectivePattern === 'checks') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(size * 0.34, 0, size * 0.12, size);
    ctx.fillRect(size * 0.62, 0, size * 0.10, size);
  } else if (effectivePattern === 'diamond' || effectivePattern === 'stars' || effectivePattern === 'dots') {
    ctx.fillStyle = accentColor;
    ctx.fillRect(size * 0.48, 0, size * 0.14, size);
    for (let y = 32; y < size; y += 64) {
      ctx.beginPath();
      ctx.moveTo(size * 0.26, y - 12);
      ctx.lineTo(size * 0.33, y);
      ctx.lineTo(size * 0.26, y + 12);
      ctx.lineTo(size * 0.19, y);
      ctx.closePath();
      ctx.fill();
    }
  } else if (baseColor === jockey.silkPrimary) {
    ctx.fillStyle = accentColor;
    ctx.fillRect(size * 0.68, 0, size * 0.14, size);
  } else {
    // Contrasting sleeve from TJK FORMA (e.g. "mavi kollu"): subtle cuff stripe only
    ctx.fillStyle = accentColor;
    ctx.fillRect(size * 0.78, 0, size * 0.06, size);
  }

  // Ribbed elastic sleeve cuff & piping near wrist
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.fillRect(size * 0.90, 0, size * 0.10, size);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.fillRect(size * 0.89, 0, 2.5, size);

  // Subtle fabric drape shading without dark ring seams
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.04)';
  ctx.lineWidth = 1.6;
  for (let x = 28; x < size - 24; x += 34) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + 8, size * 0.5, x, size);
    ctx.stroke();
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  return registerCachedTexture(key, tex);
}

export function createJockeyBreechesTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'breeches_v1';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Athletic cream/off-white stretch twill breeches
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(0, 0, size, size);

  // Subtle diagonal twill fabric weave
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.lineWidth = 1.2;
  for (let i = -size; i < size * 2; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size * 0.35, size);
    ctx.stroke();
  }

  // Reinforced charcoal-suede inner knee/seat grip patch (on inner leg seam)
  const patchGrad = ctx.createLinearGradient(size * 0.34, size * 0.45, size * 0.66, size * 0.96);
  patchGrad.addColorStop(0, 'rgba(51, 65, 85, 0.08)');
  patchGrad.addColorStop(0.5, 'rgba(51, 65, 85, 0.26)');
  patchGrad.addColorStop(1, 'rgba(30, 41, 59, 0.34)');
  ctx.fillStyle = patchGrad;
  ctx.beginPath();
  ctx.roundRect(size * 0.32, size * 0.44, size * 0.36, size * 0.52, 22);
  ctx.fill();

  // Tailored outer trouser seam & double-stitch detail
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.28)';
  ctx.lineWidth = 2.5;
  for (const sx of [size * 0.06, size * 0.94]) {
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, size);
    ctx.stroke();
  }

  // Subtle fabric crease shading across upper thigh
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.12)';
  ctx.lineWidth = 3;
  for (let y = 70; y < size * 0.85; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(size * 0.5, y + 16, size, y);
    ctx.stroke();
  }

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  return registerCachedTexture(key, tex);
}

export function createJockeyFaceTexture(maxAniso = 4): THREE.CanvasTexture {
  const key = 'jockey_face_v4';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm natural human skin complexion gradient (u = 0.5 faces forward along +X)
  ctx.fillStyle = '#c58a6c';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.48, 22, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0, '#e2b598');
  grad.addColorStop(0.55, '#c78c6d');
  grad.addColorStop(1, '#8c5a41');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Natural skin pore warmth & subtle flushed athlete cheekbones
  for (const dir of [-1, 1]) {
    const cheek = ctx.createRadialGradient(
      size * (0.5 + dir * 0.095),
      size * 0.55,
      4,
      size * (0.5 + dir * 0.095),
      size * 0.55,
      size * 0.095
    );
    cheek.addColorStop(0, 'rgba(216, 108, 90, 0.25)');
    cheek.addColorStop(1, 'rgba(216, 108, 90, 0)');
    ctx.fillStyle = cheek;
    ctx.fillRect(0, 0, size, size);
  }

  // Nose bridge highlight & underside nostril shadow + philtrum
  const noseGlow = ctx.createLinearGradient(size * 0.48, size * 0.42, size * 0.52, size * 0.61);
  noseGlow.addColorStop(0, 'rgba(255, 236, 222, 0.34)');
  noseGlow.addColorStop(1, 'rgba(255, 236, 222, 0.08)');
  ctx.fillStyle = noseGlow;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.52, 9, 31, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(85, 48, 34, 0.38)';
  ctx.beginPath();
  ctx.ellipse(size * 0.485, size * 0.595, 5, 3.2, 0.2, 0, Math.PI * 2);
  ctx.ellipse(size * 0.515, size * 0.595, 5, 3.2, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Philtrum shadow under nose
  ctx.fillStyle = 'rgba(120, 72, 54, 0.20)';
  ctx.fillRect(size * 0.494, size * 0.618, size * 0.012, size * 0.045);

  // Subtle realistic stubble / jawline contouring
  const jawGrad = ctx.createLinearGradient(0, size * 0.58, 0, size * 0.94);
  jawGrad.addColorStop(0, 'rgba(60, 38, 28, 0)');
  jawGrad.addColorStop(1, 'rgba(52, 32, 24, 0.28)');
  ctx.fillStyle = jawGrad;
  ctx.fillRect(0, size * 0.58, size, size * 0.36);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i++) {
    const sx = size * (0.34 + rand() * 0.32);
    const sy = size * (0.64 + rand() * 0.24);
    ctx.fillStyle = 'rgba(42, 26, 20, 0.16)';
    ctx.fillRect(sx, sy, 1.2, 1.4);
  }

  // Sideburn / nape hair trim under helmet edges
  ctx.fillStyle = '#261812';
  ctx.fillRect(0, 0, size * 0.22, size * 0.56);
  ctx.fillRect(size * 0.78, 0, size * 0.22, size * 0.56);

  // Realistic human eyes (sclera + iris + pupil + catchlight + upper eyelid + sculpted eyebrows)
  for (const dir of [-1, 1]) {
    const ex = size * (0.5 + dir * 0.078);
    const ey = size * 0.445;

    const orb = ctx.createRadialGradient(ex, ey, 3, ex, ey, 25);
    orb.addColorStop(0, 'rgba(72, 42, 30, 0.36)');
    orb.addColorStop(1, 'rgba(72, 42, 30, 0)');
    ctx.fillStyle = orb;
    ctx.beginPath();
    ctx.arc(ex, ey, 25, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5efe9';
    ctx.beginPath();
    ctx.ellipse(ex, ey, 14.5, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#4a2c18';
    ctx.beginPath();
    ctx.arc(ex, ey, 6.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0d0907';
    ctx.beginPath();
    ctx.arc(ex, ey, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
    ctx.beginPath();
    ctx.arc(ex - 2.0, ey - 2.0, 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#24140d';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.ellipse(ex, ey - 1, 15.2, 8.6, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    ctx.strokeStyle = '#2b1810';
    ctx.lineWidth = 5.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(size * (0.5 + dir * 0.036), size * 0.398);
    ctx.quadraticCurveTo(
      size * (0.5 + dir * 0.082),
      size * 0.382,
      size * (0.5 + dir * 0.125),
      size * 0.402
    );
    ctx.stroke();
  }

  // Two-tone natural closed lips + mouth parting shadow
  ctx.fillStyle = 'rgba(155, 84, 72, 0.75)';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.695, 21, 5.8, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = 'rgba(130, 66, 56, 0.72)';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.688, 20, 4.2, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 34, 28, 0.88)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(size * 0.456, size * 0.690);
  ctx.quadraticCurveTo(size * 0.5, size * 0.696, size * 0.544, size * 0.690);
  ctx.stroke();

  const tex = finalizeColorTexture(canvas, 1, 1, maxAniso);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return registerCachedTexture(key, tex);
}

export function createSaddleClothTexture(number: number, colorHex: string): THREE.CanvasTexture {
  const key = `cloth_v3_${number}_${colorHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 512, 256);

  // Crisp silk-matched racing trim bands + border
  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, 512, 20);
  ctx.fillRect(0, 236, 512, 20);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 246);

  // Subtle quilted stitching pattern
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
  ctx.lineWidth = 2;
  for (let i = -256; i < 512; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
  }

  // Render number cleanly on BOTH flanks
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 116px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 128, 134);
  ctx.fillText(String(number), 384, 134);

  const tex = finalizeColorTexture(canvas, 1, 1, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return registerCachedTexture(key, tex);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const key = 'contact_shadow';
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return registerCachedTexture(key, tex);
}

export function createAdBoardTexture(text: string, bg: string, accent: string): THREE.CanvasTexture {
  const key = `ad_${text}_${bg}_${accent}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 18, 128);
  ctx.fillRect(494, 0, 18, 128);
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 120, 512, 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);

  const tex = finalizeColorTexture(canvas, 1, 1, 4);
  textureCache.set(key, tex);
  return tex;
}

export function createDistanceMarkerTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const key = `furlong_v2_${label}_${accentHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 240);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 12;
  ctx.strokeRect(18, 18, 220, 220);

  ctx.fillStyle = accentHex;
  ctx.fillRect(24, 24, 208, 48);

  ctx.fillStyle = '#090d16';
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FİNİŞE KALAN', 128, 49);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 78px system-ui, sans-serif';
  ctx.fillText(label, 128, 158);

  const tex = finalizeColorTexture(canvas, 1, 1, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  textureCache.set(key, tex);
  return tex;
}

export function createFinishBannerTexture(hippoName: string, accentHex: string): THREE.CanvasTexture {
  const key = `finish_banner_${hippoName}_${accentHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0b1322';
  ctx.fillRect(0, 0, 1024, 256);

  // Checkered racing edges
  const sq = 32;
  for (let x = 0; x < 128; x += sq) {
    for (let y = 0; y < 256; y += sq) {
      const white = ((x + y) / sq) % 2 === 0;
      ctx.fillStyle = white ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, y, sq, sq);
      ctx.fillRect(1024 - 128 + x, y, sq, sq);
    }
  }

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.strokeRect(136, 12, 752, 232);

  ctx.fillStyle = accentHex;
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(hippoName.toUpperCase(), 512, 72);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText('FİNİŞ · VARİŞ', 512, 162);

  const tex = finalizeColorTexture(canvas, 1, 1, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  textureCache.set(key, tex);
  return tex;
}

export function createToteBoardTexture(hippoName: string, accentHex: string): THREE.CanvasTexture {
  const key = `tote_${hippoName}_${accentHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090e17';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 240);

  ctx.fillStyle = accentHex;
  ctx.fillRect(16, 16, 480, 46);
  ctx.fillStyle = '#090e17';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`HİPODROM LEGENDS · ${hippoName.toUpperCase()}`, 256, 39);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('CANLI KOŞU TELEMETRİ', 34, 96);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('1.  FAVORİ   59.4 km/sa', 34, 146);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('2.  TAKİP    +0.12 sn', 34, 186);
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('3.  SPRİNT   +0.28 sn', 34, 224);

  const tex = finalizeColorTexture(canvas, 1, 1, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  textureCache.set(key, tex);
  return tex;
}
