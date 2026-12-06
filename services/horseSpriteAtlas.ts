import * as THREE from 'three';

export type AtlasSheetKey = 'kir' | 'doru' | 'yagiz' | 'al_side' | 'al_multi';

interface SheetMeta {
  key: AtlasSheetKey;
  url: string;
  cols: number;
  rows: number;
  isMultiAngle: boolean;
  fallbackCoatHex: string;
}

const SHEET_DEFS: Record<AtlasSheetKey, SheetMeta> = {
  kir: {
    key: 'kir',
    url: '/assets/aistudio/file_00000000ff508210b42a31d0661cf4e1_908bb228.png',
    cols: 4,
    rows: 2,
    isMultiAngle: false,
    fallbackCoatHex: '#b8c0c8',
  },
  doru: {
    key: 'doru',
    url: '/assets/aistudio/file_000000002cd88210ac17f93370d6bfbe_f76787c8.png',
    cols: 4,
    rows: 2,
    isMultiAngle: false,
    fallbackCoatHex: '#6c321b',
  },
  yagiz: {
    key: 'yagiz',
    url: '/assets/aistudio/file_00000000cc608210a5bc9413c1e06a66_b469da3c.png',
    cols: 4,
    rows: 2,
    isMultiAngle: false,
    fallbackCoatHex: '#252122',
  },
  al_multi: {
    key: 'al_multi',
    url: '/assets/aistudio/file_0000000045b08210b7a818c1d992b5e8_42baf222.png',
    cols: 4,
    rows: 4,
    isMultiAngle: true,
    fallbackCoatHex: '#9d431e',
  },
  al_side: {
    key: 'al_side',
    url: '/assets/aistudio/file_00000000553c820a80d52e33b91278c0_dc1d127d.png',
    cols: 4,
    rows: 2,
    isMultiAngle: false,
    fallbackCoatHex: '#a54a22',
  },
};

const TILE_SIZE = 256;

export interface LoadedHorseAtlas {
  key: AtlasSheetKey;
  cols: number;
  rows: number;
  isMultiAngle: boolean;
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  ready: boolean;
}

const atlasCache = new Map<AtlasSheetKey, LoadedHorseAtlas>();

/**
 * Flood-fill outer white studio background & baked exterior ground shadows from cell borders.
 * Because jockey white breeches & white leg markings are enclosed inside darker horse/boot pixels,
 * border-initiated flood fill leaves interior whites 100% crisp and intact.
 */
function stripExteriorBackgroundAndShadow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const isBackgroundCandidate = (idx: number, y: number): boolean => {
    const p = idx * 4;
    const a = data[p + 3];
    if (a < 20) return true;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC - minC;
    const lum = (r + g + b) / 3;

    // Pure white / near-white studio backdrop
    if (lum >= 224 && sat <= 28) return true;
    // Soft grey studio ground shadow near bottom / exterior
    if (y >= h * 0.56 && lum >= 152 && sat <= 20) return true;
    // Soft outer anti-aliased fringe
    if (lum >= 200 && sat <= 18) return true;
    return false;
  };

  const enqueueIfCandidate = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (visited[idx]) return;
    if (isBackgroundCandidate(idx, y)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  // Seed flood-fill from all 4 outer edges of the cell
  for (let x = 0; x < w; x++) {
    enqueueIfCandidate(x, 0);
    enqueueIfCandidate(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueueIfCandidate(0, y);
    enqueueIfCandidate(w - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    enqueueIfCandidate(cx + 1, cy);
    enqueueIfCandidate(cx - 1, cy);
    enqueueIfCandidate(cx, cy + 1);
    enqueueIfCandidate(cx, cy - 1);
  }

  // Clear background pixels and softly feather 1px edge halo
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      data[i * 4 + 3] = 0;
    }
  }

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  const solidPixelsPerRow = new Uint16Array(h);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (isBg[idx]) continue;
      const p = idx * 4;

      // Soften bright boundary pixels touching cleared background
      const touchesBg =
        isBg[idx - 1] || isBg[idx + 1] || isBg[idx - w] || isBg[idx + w];
      if (touchesBg) {
        const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
        const sat =
          Math.max(data[p], data[p + 1], data[p + 2]) -
          Math.min(data[p], data[p + 1], data[p + 2]);
        if (lum >= 186 && sat < 26) {
          data[p + 3] = Math.round(data[p + 3] * 0.3);
        } else {
          data[p + 3] = Math.round(data[p + 3] * 0.84);
        }
      }

      if (data[p + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (data[p + 3] > 95) {
          solidPixelsPerRow[y] += 1;
        }
      }
    }
  }

  // Find true solid hoof bottom row (ignores tiny 1-2px detached kicked dirt specks below hooves)
  let solidBottomY = maxY;
  for (let y = maxY; y >= minY; y--) {
    if (solidPixelsPerRow[y] >= 3) {
      solidBottomY = y;
      break;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  if (maxX <= minX || solidBottomY <= minY) {
    return { minX: 0, minY: 0, maxX: w - 1, maxY: h - 1 };
  }
  return { minX, minY, maxX, maxY: solidBottomY };
}

function drawFallbackAtlas(canvas: HTMLCanvasElement, meta: SheetMeta) {
  canvas.width = meta.cols * TILE_SIZE;
  canvas.height = meta.rows * TILE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < meta.rows; r++) {
    for (let c = 0; c < meta.cols; c++) {
      const ox = c * TILE_SIZE;
      const oy = r * TILE_SIZE;
      const phase = ((r * meta.cols + c) / (meta.cols * meta.rows)) * Math.PI * 2;
      ctx.save();
      ctx.translate(ox + TILE_SIZE * 0.5, oy + TILE_SIZE * 0.68);
      ctx.fillStyle = meta.fallbackCoatHex;
      // Sleek fallback silhouette while PNG finishes loading
      ctx.beginPath();
      ctx.ellipse(0, 0, 56, 22, -0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(32, -8);
      ctx.lineTo(74, -44);
      ctx.lineTo(94, -30);
      ctx.lineTo(54, 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = meta.fallbackCoatHex;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      const fLeg = Math.sin(phase) * 34;
      const hLeg = Math.cos(phase) * 34;
      ctx.beginPath();
      ctx.moveTo(34, 12);
      ctx.lineTo(34 + fLeg, 74);
      ctx.moveTo(-36, 12);
      ctx.lineTo(-36 - hLeg, 74);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function processLoadedSpriteImage(
  img: HTMLImageElement,
  meta: SheetMeta,
  targetCanvas: HTMLCanvasElement
) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return;

  const cellW = Math.floor(srcW / meta.cols);
  const cellH = Math.floor(srcH / meta.rows);
  if (cellW < 16 || cellH < 16) return;

  const workCanvas = document.createElement('canvas');
  workCanvas.width = cellW;
  workCanvas.height = cellH;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) return;

  interface ProcessedCell {
    row: number;
    col: number;
    canvas: HTMLCanvasElement;
    bbox: { minX: number; minY: number; maxX: number; maxY: number };
  }

  const cells: ProcessedCell[] = [];
  const rowMaxY = new Array<number>(meta.rows).fill(0);
  const rowMinY = new Array<number>(meta.rows).fill(cellH);
  const rowMaxSpanW = new Array<number>(meta.rows).fill(1);
  const rowMaxSpanH = new Array<number>(meta.rows).fill(1);

  for (let r = 0; r < meta.rows; r++) {
    for (let c = 0; c < meta.cols; c++) {
      workCtx.clearRect(0, 0, cellW, cellH);
      workCtx.drawImage(
        img,
        c * cellW,
        r * cellH,
        cellW,
        cellH,
        0,
        0,
        cellW,
        cellH
      );
      const bbox = stripExteriorBackgroundAndShadow(workCtx, cellW, cellH);

      const cellCopy = document.createElement('canvas');
      cellCopy.width = cellW;
      cellCopy.height = cellH;
      const copyCtx = cellCopy.getContext('2d');
      if (copyCtx) copyCtx.drawImage(workCanvas, 0, 0);

      cells.push({ row: r, col: c, canvas: cellCopy, bbox });

      if (bbox.maxY > rowMaxY[r]) rowMaxY[r] = bbox.maxY;
      if (bbox.minY < rowMinY[r]) rowMinY[r] = bbox.minY;
      const bw = bbox.maxX - bbox.minX + 1;
      const bh = bbox.maxY - bbox.minY + 1;
      if (bw > rowMaxSpanW[r]) rowMaxSpanW[r] = bw;
      if (bh > rowMaxSpanH[r]) rowMaxSpanH[r] = bh;
    }
  }

  targetCanvas.width = meta.cols * TILE_SIZE;
  targetCanvas.height = meta.rows * TILE_SIZE;
  const outCtx = targetCanvas.getContext('2d');
  if (!outCtx) return;
  outCtx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

  const usableW = TILE_SIZE - 14;
  const usableH = TILE_SIZE - 10;
  const bottomBaselinePad = 2;

  cells.forEach((cell) => {
    const r = cell.row;
    const spanW = Math.max(1, rowMaxSpanW[r]);
    const spanH = Math.max(1, rowMaxY[r] - rowMinY[r] + 1);
    const scale = Math.min(usableW / spanW, usableH / spanH);

    const bw = cell.bbox.maxX - cell.bbox.minX + 1;
    const bh = cell.bbox.maxY - cell.bbox.minY + 1;
    const drawW = bw * scale;
    const drawH = bh * scale;

    const tileX = cell.col * TILE_SIZE;
    const tileY = cell.row * TILE_SIZE;

    // Anchor lowest hoof firmly near bottom tile edge so runners never appear floating above turf
    const subtleLiftPx = Math.min(9, Math.max(0, rowMaxY[r] - cell.bbox.maxY) * scale * 0.22);
    const destX = tileX + (TILE_SIZE - drawW) * 0.5;
    const destY = tileY + TILE_SIZE - bottomBaselinePad - subtleLiftPx - drawH;

    outCtx.drawImage(
      cell.canvas,
      cell.bbox.minX,
      cell.bbox.minY,
      bw,
      bh,
      destX,
      destY,
      drawW,
      drawH
    );
  });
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

export function getHorseSpriteAtlas(
  key: AtlasSheetKey,
  anisotropy = 4
): LoadedHorseAtlas | null {
  if (typeof document === 'undefined') return null;

  const cached = atlasCache.get(key);
  if (cached) return cached;

  const meta = SHEET_DEFS[key];
  const canvas = document.createElement('canvas');
  drawFallbackAtlas(canvas, meta);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, anisotropy);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  const entry: LoadedHorseAtlas = {
    key,
    cols: meta.cols,
    rows: meta.rows,
    isMultiAngle: meta.isMultiAngle,
    canvas,
    texture,
    ready: false,
  };
  atlasCache.set(key, entry);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      processLoadedSpriteImage(img, meta, canvas);
      entry.ready = true;
      texture.needsUpdate = true;
    } catch {
      // Retain procedural fallback silently if canvas taint or decode error occurs
    }
  };
  img.src = meta.url;

  return entry;
}

export function preloadAllHorseSpriteAtlases(anisotropy = 4): void {
  if (typeof document === 'undefined') return;
  (['kir', 'doru', 'yagiz', 'al_multi', 'al_side'] as AtlasSheetKey[]).forEach((k) => {
    getHorseSpriteAtlas(k, anisotropy);
  });
}
