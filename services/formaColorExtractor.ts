export interface ExtractedFormaColors {
  primary: string;
  secondary: string;
  helmet: string;
}

const STORAGE_KEY = 'ganyanradar_forma_colors_v1';
const memoryCache = new Map<string, ExtractedFormaColors>();
const inFlightCache = new Map<string, Promise<ExtractedFormaColors | null>>();
let storageHydrated = false;

function hydrateStorageCache(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, ExtractedFormaColors>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (
        v &&
        typeof v.primary === 'string' &&
        typeof v.secondary === 'string' &&
        typeof v.helmet === 'string'
      ) {
        memoryCache.set(k, v);
      }
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistStorageCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryCache.entries()).slice(-300);
    const obj: Record<string, ExtractedFormaColors> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage quota errors
  }
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function colorDist(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number }
): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function isNearEdge(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  tol = 28
): boolean {
  return Math.abs(r1 - r2) <= tol && Math.abs(g1 - g2) <= tol && Math.abs(b1 - b2) <= tol;
}

/**
 * Extracts authentic primary/secondary/helmet colors from a TJK silk image (`formaUrl`)
 * via same-origin cached proxy `/api/tjk/forma`, stripping only exterior background pixels
 * via flood-fill so genuine white/black jerseys stay intact.
 */
function analyzeImagePixels(img: HTMLImageElement): ExtractedFormaColors | null {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;

  // Mask exterior background pixels connected to image border
  const totalPx = size * size;
  const isBg = new Uint8Array(totalPx);
  const visited = new Uint8Array(totalPx);
  const queue = new Int32Array(totalPx);
  let head = 0;
  let tail = 0;

  const trySeed = (idx: number) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    const o = idx * 4;
    const a = data[o + 3] ?? 0;
    const r = data[o] ?? 255;
    const g = data[o + 1] ?? 255;
    const b = data[o + 2] ?? 255;
    // Border is background if transparent OR light neutral backdrop
    const isLightNeutral = r > 228 && g > 228 && b > 228;
    if (a < 130 || isLightNeutral) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < size; x++) {
    trySeed(x);
    trySeed((size - 1) * size + x);
  }
  for (let y = 1; y < size - 1; y++) {
    trySeed(y * size);
    trySeed(y * size + (size - 1));
  }

  while (head < tail) {
    const idx = queue[head++]!;
    const cx = idx % size;
    const cy = Math.floor(idx / size);
    const o = idx * 4;
    const sr = data[o] ?? 255;
    const sg = data[o + 1] ?? 255;
    const sb = data[o + 2] ?? 255;
    const sa = data[o + 3] ?? 0;

    const neighbors = [
      cx > 0 ? idx - 1 : -1,
      cx < size - 1 ? idx + 1 : -1,
      cy > 0 ? idx - size : -1,
      cy < size - 1 ? idx + size : -1,
    ];
    for (let n = 0; n < 4; n++) {
      const ni = neighbors[n]!;
      if (ni < 0 || visited[ni]) continue;
      const no = ni * 4;
      const na = data[no + 3] ?? 0;
      const nr = data[no] ?? 0;
      const ng = data[no + 1] ?? 0;
      const nb = data[no + 2] ?? 0;
      if (
        na < 130 ||
        (sa >= 130 && isNearEdge(sr, sg, sb, nr, ng, nb, 32) && nr > 210 && ng > 210 && nb > 210)
      ) {
        visited[ni] = 1;
        isBg[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  // Bucket interior jersey pixels into 24-step quantized RGB bins
  interface ColorBin {
    count: number;
    sumR: number;
    sumG: number;
    sumB: number;
    satSum: number;
    topWeight: number;
  }
  const bins = new Map<string, ColorBin>();

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) continue;
      const o = idx * 4;
      const a = data[o + 3] ?? 0;
      if (a < 150) continue;
      const r = data[o] ?? 0;
      const g = data[o + 1] ?? 0;
      const b = data[o + 2] ?? 0;

      const qR = Math.floor(r / 24);
      const qG = Math.floor(g / 24);
      const qB = Math.floor(b / 24);
      const key = `${qR}_${qG}_${qB}`;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

      let bin = bins.get(key);
      if (!bin) {
        bin = { count: 0, sumR: 0, sumG: 0, sumB: 0, satSum: 0, topWeight: 0 };
        bins.set(key, bin);
      }
      bin.count += 1;
      bin.sumR += r;
      bin.sumG += g;
      bin.sumB += b;
      bin.satSum += sat;
      if (y < size * 0.28) {
        bin.topWeight += 1;
      }
    }
  }

  if (bins.size === 0) return null;

  const clusters = Array.from(bins.values())
    .map((b) => {
      const r = b.sumR / b.count;
      const g = b.sumG / b.count;
      const bVal = b.sumB / b.count;
      const avgSat = b.satSum / b.count;
      // Slightly prefer genuine shirt body colors over thin 1px outline strokes
      const bodyScore = b.count * (0.85 + avgSat * 0.45);
      return {
        r,
        g,
        b: bVal,
        count: b.count,
        avgSat,
        topWeight: b.topWeight,
        bodyScore,
        hex: rgbToHex(r, g, bVal),
      };
    })
    .sort((a, b) => b.bodyScore - a.bodyScore);

  const primaryCluster = clusters[0]!;
  // Find distinct secondary accent color (sash, sleeves, collar, stars)
  const secondaryCluster =
    clusters.find((c) => colorDist(c, primaryCluster) >= 54 && c.count >= 4) ??
    clusters.find((c) => colorDist(c, primaryCluster) >= 34) ??
    primaryCluster;

  // Helmet / cap color is dominant cluster in top portion of the sprite
  const helmetCluster =
    [...clusters].sort((a, b) => b.topWeight - a.topWeight)[0] ?? secondaryCluster;

  // Slightly normalize ultra-bright white & pure black so 3D shader preserves folds & seams cleanly
  const normalizeFor3D = (c: { r: number; g: number; b: number }) => {
    const lum = (c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722) / 255;
    if (lum > 0.94 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 18) {
      return '#f1f5f9';
    }
    if (lum < 0.06 && Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 18) {
      return '#1e293b';
    }
    return rgbToHex(c.r, c.g, c.b);
  };

  return {
    primary: normalizeFor3D(primaryCluster),
    secondary: normalizeFor3D(secondaryCluster),
    helmet: normalizeFor3D(helmetCluster),
  };
}

export function getCachedFormaColors(formaUrl?: string): ExtractedFormaColors | null {
  if (!formaUrl) return null;
  hydrateStorageCache();
  return memoryCache.get(formaUrl) ?? null;
}

export function extractFormaColors(formaUrl?: string): Promise<ExtractedFormaColors | null> {
  if (!formaUrl || typeof window === 'undefined') return Promise.resolve(null);
  hydrateStorageCache();
  const hit = memoryCache.get(formaUrl);
  if (hit) return Promise.resolve(hit);

  const existingFlight = inFlightCache.get(formaUrl);
  if (existingFlight) return existingFlight;

  const job = new Promise<ExtractedFormaColors | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const res = analyzeImagePixels(img);
        if (res) {
          memoryCache.set(formaUrl, res);
          persistStorageCache();
        }
        resolve(res);
      } catch {
        resolve(null);
      } finally {
        inFlightCache.delete(formaUrl);
      }
    };
    img.onerror = () => {
      inFlightCache.delete(formaUrl);
      resolve(null);
    };
    img.src = `/api/tjk/forma?url=${encodeURIComponent(formaUrl)}`;
  });

  inFlightCache.set(formaUrl, job);
  return job;
}

export async function prefetchFormaColors(
  urls: Array<string | undefined>,
  onBatchResolved?: () => void
): Promise<void> {
  const unique = Array.from(new Set(urls.filter((u): u is string => Boolean(u && u.trim()))));
  const pending = unique.filter((u) => !getCachedFormaColors(u));
  if (pending.length === 0) return;

  await Promise.all(pending.map((u) => extractFormaColors(u)));
  onBatchResolved?.();
}
