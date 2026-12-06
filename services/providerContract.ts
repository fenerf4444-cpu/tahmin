import {
  DataQualityGrade,
  DataQualityLogEntry,
  IngestMode,
  LinkKind,
  ProviderMetaEntry,
  ProviderResult,
  ProviderStatus,
  TjkDiscoveredLink,
} from '../types';

// --- HASHING & DETERMINISTIC SEED UTILITIES ---

export function fnv1aUint32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function fnv1aHash(input: string): string {
  const h1 = fnv1aUint32(input);
  const h2 = fnv1aUint32(`${input}::v4`);
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function computeStableHash(value: unknown): string {
  try {
    return fnv1aHash(JSON.stringify(value) ?? '');
  } catch {
    return fnv1aHash(String(value));
  }
}

export function buildDeterministicSeed(raceId: string, modelVersion: string): number {
  const raw = fnv1aUint32(`${raceId}::${modelVersion}`);
  return raw === 0 ? 1337 : raw;
}

// --- ALLOWED TJK URL & SSRF PROTECTION ---

export function isAllowedTjkUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'tjk.org' || host.endsWith('.tjk.org');
  } catch {
    return false;
  }
}

function classifyDiscoveredLink(url: string, label: string): LinkKind | null {
  const hay = `${url} ${label}`.toLocaleLowerCase('tr-TR');
  if (hay.includes('.csv') || hay.includes('csv')) return 'CSV';
  if (hay.includes('kronometrik') || hay.includes('derece') || hay.includes('son800') || hay.includes('sectional')) {
    return 'SECTIONAL';
  }
  if (hay.includes('komiser') || hay.includes('ceza') || hay.includes('protesto')) return 'STEWARDS';
  if (hay.includes('pist') || hay.includes('rapor') || hay.includes('hava')) return 'TRACK_REPORT';
  if (hay.includes('idman') || hay.includes('galop')) return 'WORKOUT';
  if (hay.includes('pedigri') || hay.includes('soy') || hay.includes('aygir') || hay.includes('atdetay')) {
    return 'PEDIGREE';
  }
  if (hay.includes('deklare') || hay.includes('kosu')) return 'DECLARATIONS';
  if (hay.includes('kayit')) return 'ENTRIES';
  if (hay.includes('handikap')) return 'HANDICAP';
  if (hay.includes('jokey')) return 'JOCKEY_STATS';
  if (hay.includes('antrenor')) return 'TRAINER_STATS';
  if (hay.includes('video') || hay.includes('tekrar') || hay.includes('izle')) return 'REPLAY';
  return null;
}

/**
 * Discover authentic TJK secondary links (`tjk.org` / `*.tjk.org` HTTPS only)
 * from parsed HTML without inventing URLs. Works in both Browser (DOMParser) and Node (regex fallback).
 */
export function discoverTjkLinks(html: string, parentUrl: string): TjkDiscoveredLink[] {
  if (!html || typeof html !== 'string') return [];
  const results: TjkDiscoveredLink[] = [];
  const seen = new Set<string>();

  const resolveAndPush = (hrefRaw: string, labelRaw: string) => {
    const href = hrefRaw.trim();
    if (!href || href.startsWith('#') || /^(javascript|mailto|tel):/i.test(href)) return;
    let abs = '';
    try {
      const base = isAllowedTjkUrl(parentUrl) ? parentUrl : 'https://www.tjk.org/';
      abs = new URL(href, base).toString();
    } catch {
      return;
    }
    if (!isAllowedTjkUrl(abs) || seen.has(abs)) return;
    const label = labelRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const kind = classifyDiscoveredLink(abs, label);
    if (!kind) return;
    seen.add(abs);
    results.push({
      kind,
      url: abs,
      label: label || kind,
      parentUrl,
    });
  };

  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      doc.querySelectorAll('a[href]').forEach((a) => {
        resolveAndPush(a.getAttribute('href') || '', a.textContent || '');
      });
      return results.slice(0, 32);
    } catch {
      // Fall through to regex parser
    }
  }

  const anchorRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null) {
    resolveAndPush(m[1], m[2]);
  }
  return results.slice(0, 32);
}

// --- TURKISH ENCODING & SAFE CSV PARSING ---

export function decodeResponseBytes(bytes: Uint8Array, contentType?: string | null): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('windows-1254') || ct.includes('iso-8859-9') || ct.includes('cp1254')) {
    try {
      return new TextDecoder('windows-1254').decode(bytes);
    } catch {
      // Fallback
    }
  }

  // Strip UTF-8 BOM if present
  let slice = bytes;
  const hasUtf8Bom =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (hasUtf8Bom) {
    slice = bytes.subarray(3);
    return new TextDecoder('utf-8', { fatal: false }).decode(slice);
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice);
  } catch {
    try {
      return new TextDecoder('windows-1254').decode(slice);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(slice);
    }
  }
}

export function neutralizeCsvFormula(cell: string): string {
  const s = String(cell ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function escapeCsvCell(value: unknown): string {
  const raw = neutralizeCsvFormula(String(value ?? ''));
  if (/[;"'\n\r,]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function parseTurkishDecimal(raw: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.replace(/\s+/g, '').replace(/%/g, '').trim();
  if (!clean || clean === '-' || clean === '--') return null;
  // Standard Turkish format: "1.234,56" or "12,34"
  if (clean.includes(',')) {
    const normalized = clean.replace(/\./g, '').replace(',', '.');
    const n = Number(normalized);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(neutralizeCsvFormula(cur.trim()));
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(neutralizeCsvFormula(cur.trim()));
  return out;
}

export interface ParsedTjkCsv {
  delimiter: ';' | ',' | '\t';
  headers: string[];
  rows: Array<Record<string, string>>;
  errors: string[];
}

export function parseTjkCsv(rawText: string): ParsedTjkCsv {
  const errors: string[] = [];
  if (!rawText || typeof rawText !== 'string') {
    return { delimiter: ';', headers: [], rows: [], errors: ['Boş CSV içeriği'] };
  }
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { delimiter: ';', headers: [], rows: [], errors: ['CSV satırı bulunamadı'] };
  }

  const head = lines[0];
  const semiCount = (head.match(/;/g) || []).length;
  const commaCount = (head.match(/,/g) || []).length;
  const tabCount = (head.match(/\t/g) || []).length;
  const delimiter: ';' | ',' | '\t' =
    tabCount >= semiCount && tabCount > commaCount
      ? '\t'
      : semiCount >= commaCount
        ? ';'
        : ',';

  const headers = splitCsvLine(head, delimiter).map((h) => h.replace(/^'+/, '').trim());
  const rows: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length !== headers.length) {
      errors.push(`Satır ${i + 1}: beklenen ${headers.length} sütun, gelen ${cols.length}`);
    }
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    rows.push(row);
  }

  return { delimiter, headers, rows, errors };
}

// --- PROVIDER REGISTRY & QUALITY LOGS ---

const INITIAL_PROVIDERS: ProviderMetaEntry[] = [
  {
    id: 'tjk_ebayi_program',
    name: 'Resmi Yarış Programı & AGF Servisi',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · program',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Günlük yarış programı, AGF1/AGF2, Ganyan, KGS, HP ve at kimlikleri.',
  },
  {
    id: 'tjk_ebayi_sonuclar',
    name: 'Resmi Koşu Sonuçları Servisi',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · sonuclar',
    lastCheckedAt: null,
    lastHttpStatus: null,
    son800Scope: 'RACE_LEVEL_UNVERIFIED',
    note: 'Resmi sıralama, fark, derece, geç çıkış. SON800 yarış geneli düzeyindedir.',
  },
  {
    id: 'tjk_at_kosu',
    name: 'Safkan Koşu Geçmişi Servisi',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · gecmis',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Safkan geçmiş koşular ve pist özetleri (otomatik hız sınırı korumalı).',
  },
  {
    id: 'tjk_idman',
    name: 'İdman & Galop Dereceleri Servisi',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · idman',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Resmi galop/sprint dereceleri (200m–1400m), idman jokeyi ve çalışma durumu.',
  },
  {
    id: 'tjk_sonuc_html',
    name: 'Günlük Sonuç & Komiser Raporu Servisi',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · rapor',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Resmi sonuç yedeği ve komiser raporları.',
  },
  {
    id: 'open_meteo_forecast',
    name: 'Canlı Saatlik Hava & Zemin Servisi (UTC)',
    category: 'WEATHER',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · hava-canli',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Saatlik yağış (3s/6s/24s/72s), toprak/pist nemi (0-7cm), rüzgar & hamle, hava basıncı ve sıcaklık.',
  },
  {
    id: 'open_meteo_hist_forecast',
    name: 'Tarihsel Hava & Zemin Arşivi (UTC)',
    category: 'WEATHER',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Sunucu Korumalı Akış · hava-arsiv',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Geçmiş gün backtestlerinde look-ahead sızıntısını önlemek için saatlik tahmin & zemin nemi arşivi.',
  },
  {
    id: 'tjk_pedigri',
    name: 'Soy Kütüğü & 20g Aygır İstatistiği',
    category: 'TJK_FREE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'Dahili Program & 20g Soy İstatistik Motoru',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Resmi soy kütüğü ve son 20 günlük deneysel aygır tabela istatistikleri.',
  },
  {
    id: 'local_archive',
    name: 'Yerel IndexedDB v3 & Bulut Arşivi',
    category: 'LOCAL_ARCHIVE',
    status: 'AVAILABLE',
    verificationState: 'tested',
    endpointPattern: 'IndexedDB TjkArchiveDB (v3) + Bulut Senkronizasyonu',
    lastCheckedAt: null,
    lastHttpStatus: null,
    note: 'Değişmez PredictionSnapshot, piyasa snapshot ve model versiyon geçmişi.',
  },
];

const providerState = new Map<string, ProviderMetaEntry>(
  INITIAL_PROVIDERS.map((p) => [p.id, { ...p }])
);
const qualityLogs: DataQualityLogEntry[] = [];
const MAX_QUALITY_LOGS = 200;

export function getProviderRegistry(): ProviderMetaEntry[] {
  return Array.from(providerState.values()).map((p) => ({ ...p }));
}

export function getProviderStatus(providerId: string): ProviderMetaEntry | undefined {
  const entry = providerState.get(providerId);
  return entry ? { ...entry } : undefined;
}

export function getDataQualityLogs(limit = 50): DataQualityLogEntry[] {
  return qualityLogs.slice(-limit).reverse();
}

export function recordDataQualityLog(entry: Omit<DataQualityLogEntry, 'id' | 'timestampUtc'>): void {
  const full: DataQualityLogEntry = {
    id: `${entry.providerId}_${Date.now()}_${qualityLogs.length}`,
    timestampUtc: new Date().toISOString(),
    ...entry,
  };
  qualityLogs.push(full);
  if (qualityLogs.length > MAX_QUALITY_LOGS) {
    qualityLogs.splice(0, qualityLogs.length - MAX_QUALITY_LOGS);
  }
}

export function updateProviderStatus(
  providerId: string,
  status: ProviderStatus,
  httpStatus: number | null,
  noteOverride?: string
): void {
  const cur = providerState.get(providerId);
  if (!cur) return;
  cur.status = status;
  cur.lastCheckedAt = new Date().toISOString();
  cur.lastHttpStatus = httpStatus;
  if (status === 'AVAILABLE') cur.verificationState = 'tested';
  else if (status === 'BLOCKED') cur.verificationState = 'blocked';
  if (noteOverride) cur.note = noteOverride;
}

export function resetProviderCircuitBreaker(providerId?: string): void {
  if (providerId) {
    hostCircuitBlocked.clear();
    hostCooldownUntil.clear();
    const cur = providerState.get(providerId);
    if (cur && cur.category !== 'LICENSED_PAID') {
      cur.status = 'AVAILABLE';
      cur.lastHttpStatus = null;
    }
    return;
  }
  hostCircuitBlocked.clear();
  hostCooldownUntil.clear();
  providerState.forEach((p) => {
    if (p.category !== 'LICENSED_PAID' && p.status === 'BLOCKED') {
      p.status = 'AVAILABLE';
    }
  });
}

// --- RATE-LIMIT QUEUE & CIRCUIT-BREAKER TRANSPORT ---

interface HostQueueState {
  lastStartedAt: number;
  activeCount: number;
  waiters: Array<() => void>;
}

const hostQueues = new Map<string, HostQueueState>();
const hostCircuitBlocked = new Map<string, { status: number; blockedAt: number }>();
const hostCooldownUntil = new Map<string, number>();

const MIN_INTERVAL_MS = 250;
const MAX_CONCURRENCY_PER_HOST = 4;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireHostSlot(
  host: string,
  minIntervalMs = MIN_INTERVAL_MS,
  maxConcurrency = MAX_CONCURRENCY_PER_HOST
): Promise<() => void> {
  let q = hostQueues.get(host);
  if (!q) {
    q = { lastStartedAt: 0, activeCount: 0, waiters: [] };
    hostQueues.set(host, q);
  }

  while (q.activeCount >= maxConcurrency) {
    await new Promise<void>((resolve) => q!.waiters.push(resolve));
  }

  q.activeCount++;
  const elapsed = Date.now() - q.lastStartedAt;
  if (elapsed < minIntervalMs) {
    await sleep(minIntervalMs - elapsed);
  }
  q.lastStartedAt = Date.now();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    q!.activeCount = Math.max(0, q!.activeCount - 1);
    const next = q!.waiters.shift();
    if (next) next();
  };
}

export interface PoliteFetchOptions {
  providerId: string;
  hostKey?: string;
  timeoutMs?: number;
  max5xxRetries?: number;
  minIntervalMs?: number;
  maxConcurrency?: number;
  headers?: Record<string, string>;
  fetcher?: typeof fetch;
}

export interface PoliteFetchOutcome {
  ok: boolean;
  status: number;
  text: string | null;
  rawHash: string;
  errors: string[];
  circuitBlocked: boolean;
}

export async function politeFetchText(
  url: string,
  options: PoliteFetchOptions
): Promise<PoliteFetchOutcome> {
  const {
    providerId,
    hostKey = (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return 'tjk';
      }
    })(),
    timeoutMs = 8000,
    max5xxRetries = 2,
    minIntervalMs = MIN_INTERVAL_MS,
    maxConcurrency = MAX_CONCURRENCY_PER_HOST,
    headers,
    fetcher = typeof fetch !== 'undefined' ? fetch : undefined,
  } = options;

  if (!fetcher) {
    return {
      ok: false,
      status: 0,
      text: null,
      rawHash: fnv1aHash('no-fetch'),
      errors: ['Fetch API bu ortamda kullanılamıyor'],
      circuitBlocked: false,
    };
  }

  const blocked = hostCircuitBlocked.get(hostKey);
  if (blocked) {
    updateProviderStatus(providerId, 'BLOCKED', blocked.status);
    return {
      ok: false,
      status: blocked.status,
      text: null,
      rawHash: fnv1aHash(`blocked:${blocked.status}`),
      errors: [`Circuit-breaker aktif (${blocked.status})`],
      circuitBlocked: true,
    };
  }

  const cooldownUntil = hostCooldownUntil.get(hostKey) || 0;
  if (Date.now() < cooldownUntil) {
    updateProviderStatus(providerId, 'QUOTA_EXHAUSTED', 429);
    return {
      ok: false,
      status: 429,
      text: null,
      rawHash: fnv1aHash('cooldown:429'),
      errors: ['Hız sınırı soğuma süresi (429 cooldown) devam ediyor'],
      circuitBlocked: false,
    };
  }

  const errors: string[] = [];
  for (let attempt = 0; attempt <= max5xxRetries; attempt++) {
    const release = await acquireHostSlot(hostKey, minIntervalMs, maxConcurrency);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetcher(url, {
        signal: controller.signal,
        ...(headers ? { headers } : {}),
      });
      const status = response.status;

      if (status === 401 || status === 403) {
        hostCircuitBlocked.set(hostKey, { status, blockedAt: Date.now() });
        updateProviderStatus(
          providerId,
          'BLOCKED',
          status,
          `HTTP ${status} yanıtı nedeniyle otomatik erişim durduruldu (circuit-breaker).`
        );
        recordDataQualityLog({
          providerId,
          quality: 'E',
          message: `Erişim engellendi (${status}) — sahte veri üretilmedi.`,
          errors: [`HTTP ${status}`],
        });
        return {
          ok: false,
          status,
          text: null,
          rawHash: fnv1aHash(`http:${status}`),
          errors: [`HTTP ${status} erişim engeli`],
          circuitBlocked: true,
        };
      }

      if (status === 429) {
        const retryAfterRaw = response.headers?.get?.('Retry-After');
        const retryAfterSec = retryAfterRaw ? parseInt(retryAfterRaw, 10) : NaN;
        const cooldownMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(300_000, retryAfterSec * 1000)
            : 60_000;
        hostCooldownUntil.set(hostKey, Date.now() + cooldownMs);
        updateProviderStatus(providerId, 'QUOTA_EXHAUSTED', 429);
        recordDataQualityLog({
          providerId,
          quality: 'E',
          message: `HTTP 429 oran sınırı — ${Math.round(cooldownMs / 1000)}s soğuma başlatıldı.`,
          errors: ['HTTP 429'],
        });
        return {
          ok: false,
          status: 429,
          text: null,
          rawHash: fnv1aHash('http:429'),
          errors: ['HTTP 429 oran sınırı'],
          circuitBlocked: false,
        };
      }

      if (status >= 500 && attempt < max5xxRetries) {
        errors.push(`HTTP ${status} (deneme ${attempt + 1})`);
        await sleep(300 * (attempt + 1));
        continue;
      }

      if (!response.ok) {
        errors.push(`HTTP ${status}`);
        return {
          ok: false,
          status,
          text: null,
          rawHash: fnv1aHash(`http:${status}`),
          errors,
          circuitBlocked: false,
        };
      }

      let decodedText = '';
      if (typeof response.arrayBuffer === 'function') {
        const buf = await response.arrayBuffer();
        const ct = response.headers?.get?.('content-type');
        decodedText = decodeResponseBytes(new Uint8Array(buf), ct);
      } else {
        decodedText = await response.text();
      }

      if (!decodedText || decodedText.trim() === '404' || decodedText.includes('error code: 502')) {
        return {
          ok: false,
          status: 502,
          text: null,
          rawHash: fnv1aHash('empty-or-502'),
          errors: ['Boş veya 502 geçit hatası'],
          circuitBlocked: false,
        };
      }

      updateProviderStatus(providerId, 'AVAILABLE', status);
      return {
        ok: true,
        status,
        text: decodedText,
        rawHash: fnv1aHash(decodedText),
        errors: [],
        circuitBlocked: false,
      };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'Zaman aşımı' : String(err?.message || 'Ağ hatası');
      errors.push(msg);
      if (attempt < max5xxRetries) {
        await sleep(250 * (attempt + 1));
        continue;
      }
      return {
        ok: false,
        status: 0,
        text: null,
        rawHash: fnv1aHash(msg),
        errors,
        circuitBlocked: false,
      };
    } finally {
      clearTimeout(timer);
      release();
    }
  }

  return {
    ok: false,
    status: 0,
    text: null,
    rawHash: fnv1aHash('exhausted'),
    errors,
    circuitBlocked: false,
  };
}

// --- PROVIDER RESULT WRAPPER ---

export function wrapProviderResult<T>(params: {
  data: T | null;
  sourceType: string;
  ingestMode: IngestMode;
  quality?: DataQualityGrade;
  eventAt?: string | null;
  publishedAt?: string | null;
  availableAt?: string | null;
  availabilityEvidence?: string;
  rawHash?: string;
  httpStatus?: number;
  errors?: string[];
}): ProviderResult<T> {
  const nowIso = new Date().toISOString();
  const hasData = params.data !== null && params.data !== undefined;
  return {
    data: params.data,
    fetchedAt: nowIso,
    eventAt: params.eventAt ?? null,
    publishedAt: params.publishedAt ?? (hasData ? nowIso : null),
    availableAt: params.availableAt ?? (hasData ? nowIso : null),
    availabilityEvidence:
      params.availabilityEvidence ||
      (params.ingestMode === 'LIVE' ? 'live_fetch_timestamp' : 'reconstructed_archive'),
    sourceType: params.sourceType,
    ingestMode: params.ingestMode,
    quality: params.quality ?? (hasData ? 'A' : 'E'),
    rawHash: params.rawHash || (hasData ? computeStableHash(params.data) : fnv1aHash('null')),
    httpStatus: params.httpStatus,
    errors: params.errors || [],
  };
}
