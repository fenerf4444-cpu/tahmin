import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express, { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Server-only upstream endpoints (never sent to or exposed in client bundle)
const UPSTREAM_PROGRAM_BASE = 'https://ebayi.tjk.org/s/d/program';
const UPSTREAM_RESULTS_BASE = 'https://ebayi.tjk.org/s/d/sonuclar';
const UPSTREAM_HISTORY_BASE =
  'https://www.tjk.org/TR/YarisSever/Query/ConnectedPage/AtKosuBilgileri?1=1&QueryParameter_AtId=';
const UPSTREAM_GALLOP_BASE =
  'https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri?QueryParameter_AtId=';
const UPSTREAM_RESULTS_HTML_BASE =
  'https://www.tjk.org/TR/YarisSever/Info/Sehir/GunlukYarisSonuclari';
// Protected fallback relay encrypted with AES-256-GCM (derived from server admin key)
const PROTECTED_RELAY_CIPHER = {
  salt: 'c4efc3adff38bcd5c88167e6491f3bf6',
  iv: 'a152d1bf892d134856a91d76',
  tag: '945f207eb5d80fefaa1c995c197fe05b',
  data: 'e3a4e95d3b823650abb800d86b510d2ee8dd586df257043c2114564d727f9884eedb7dd129f19b0304e526062a7327f8',
};

let cachedRelayBase: string | null = null;
function resolveProtectedRelayBase(): string {
  if (cachedRelayBase) return cachedRelayBase;
  try {
    const key = crypto.scryptSync('1907', PROTECTED_RELAY_CIPHER.salt, 32);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(PROTECTED_RELAY_CIPHER.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(PROTECTED_RELAY_CIPHER.tag, 'hex'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(PROTECTED_RELAY_CIPHER.data, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    cachedRelayBase = plain.trim();
    return cachedRelayBase;
  } catch {
    return '';
  }
}

const ADMIN_STORE_PATH = path.resolve(__dirname, '.ganyanradar_admin.json');
const PUBLISHED_CALIBRATION_PATH = path.resolve(__dirname, '.ganyanradar_published_calibration.json');
const SHARED_GANYANBOT_PATH = path.resolve(__dirname, '.ganyanradar_shared_ganyanbot.json');
const SHARED_WINNING_COUPONS_PATH = path.resolve(__dirname, '.ganyanradar_winning_coupons.json');
const SHARED_PREDICTION_HISTORY_PATH = path.resolve(__dirname, '.ganyanradar_prediction_history.json');
const SHARED_LOCKED_TEMPLATES_PATH = path.resolve(__dirname, '.ganyanradar_locked_templates.json');
const SHARED_AI_LEARNING_PATH = path.resolve(__dirname, '.ganyanradar_ai_learning.json');
const HISTORY_RETENTION_DAYS = 365;
const MIN_WINNING_COUPON_DATE = '20261204';

function getServerRetentionCutoffYmd(days = HISTORY_RETENTION_DAYS): string {
  const trNow = new Date(Date.now() + 3 * 60 * 60 * 1000 - Math.max(1, days) * 86_400_000);
  return trNow.toISOString().slice(0, 10).replace(/-/g, '');
}
const DEFAULT_ADMIN_RECORD = {
  salt: '9e209cd30b4e61b38c433f497eaee023',
  hash: 'b849448ecb1caf532c7e76bd3da28edce604b9f27701633e77b5fab86edcf999faa7b0db7dd92f2ffe76ab6d2519025993a04ba6a0535b99461612b2318a1a65',
  createdAt: '2026-12-03T00:00:00.000Z',
};
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const adminSessions = new Map<string, number>();

interface RateLimitBucket {
  count: number;
  resetAt: number;
}
const rateLimitBuckets = new Map<string, RateLimitBucket>();

function getClientIpKey(req: Request): string {
  const xff = (req.header('x-forwarded-for') || '').split(',')[0]?.trim();
  return xff || req.socket?.remoteAddress || req.ip || 'local';
}

function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateLimitBuckets.size > 2000) {
    for (const [k, b] of rateLimitBuckets.entries()) {
      if (b.resetAt <= now) rateLimitBuckets.delete(k);
    }
  }
  const existing = rateLimitBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateLimitBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  existing.count += 1;
  return existing.count <= maxRequests;
}

function parseHostnameHost(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).host.toLowerCase();
  } catch {
    return null;
  }
}

function normalizeHostComparison(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^127\.0\.0\.1(?=:|$)/, 'localhost')
    .replace(/:(80|443)$/, '');
}

function getAllowedServerHosts(req: Request): Set<string> {
  const out = new Set<string>();
  const xfh = req.get('x-forwarded-host') || '';
  xfh.split(',').forEach((part) => {
    const norm = normalizeHostComparison(part);
    if (norm) out.add(norm);
  });
  const hostHdr = req.get('host') || '';
  hostHdr.split(',').forEach((part) => {
    const norm = normalizeHostComparison(part);
    if (norm) out.add(norm);
  });
  return out;
}

function apiSecurityMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  if (req.method === 'OPTIONS') {
    res.status(403).json({ error: 'Erişim engellendi.' });
    return;
  }

  const ua = req.header('user-agent') || '';
  if (/(python-requests|scrapy|httpclient|go-http-client|java\/|libwww-perl|wget\/|httrack)/i.test(ua)) {
    res.status(403).json({ error: 'Otomatik veri çekme isteği engellendi.' });
    return;
  }

  const secFetchSite = (req.header('sec-fetch-site') || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    res.status(403).json({ error: 'Harici kaynaklı API erişimi engellendi.' });
    return;
  }

  const allowedHosts = getAllowedServerHosts(req);
  if (allowedHosts.size > 0) {
    const originHost = parseHostnameHost(req.header('origin'));
    if (originHost && !allowedHosts.has(normalizeHostComparison(originHost))) {
      res.status(403).json({ error: 'Yetkisiz kaynak erişimi.' });
      return;
    }
    if (!originHost && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site') {
      const refererHost = parseHostnameHost(req.header('referer'));
      if (refererHost && !allowedHosts.has(normalizeHostComparison(refererHost))) {
        res.status(403).json({ error: 'Yetkisiz yönlendirme kaynağı.' });
        return;
      }
    }
  }

  const ipKey = getClientIpKey(req);
  const pathStr = req.path || '';
  if (pathStr.startsWith('/admin/login')) {
    if (!checkRateLimit(`login:${ipKey}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Çok fazla başarısız giriş denemesi. Lütfen birkaç dakika sonra tekrar deneyin.' });
      return;
    }
  } else if (pathStr.startsWith('/admin/setup')) {
    if (!checkRateLimit(`setup:${ipKey}`, 6, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Kurulum hız limiti aşıldı.' });
      return;
    }
  } else if (pathStr.startsWith('/ganyanbot/')) {
    if (!checkRateLimit(`bot:${ipKey}`, 24, 60 * 1000)) {
      res.status(429).json({ error: 'GanyanBot istek limiti aşıldı. Kısa süre bekleyin.' });
      return;
    }
  } else if (pathStr.startsWith('/feed-relay') || pathStr.startsWith('/horse-history-bundle')) {
    if (!checkRateLimit(`relay:${ipKey}`, 2400, 60 * 1000)) {
      res.status(429).json({ error: 'Veri akışı hız limiti aşıldı.' });
      return;
    }
  } else if (!checkRateLimit(`api:${ipKey}`, 400, 60 * 1000)) {
    res.status(429).json({ error: 'API istek limiti aşıldı.' });
    return;
  }

  next();
}

interface StoredAdminHash {
  salt: string;
  hash: string;
  createdAt: string;
}

async function readStoredAdminHash(): Promise<StoredAdminHash | null> {
  try {
    const raw = await fs.readFile(ADMIN_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminHash>;
    if (
      typeof parsed?.salt === 'string' &&
      typeof parsed?.hash === 'string' &&
      parsed.salt.length >= 16 &&
      parsed.hash.length === 128
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function verifyScryptHash(passcode: string, salt: string, expectedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function issueAdminSessionToken(): { token: string; expiresAt: number } {
  const now = Date.now();
  for (const [k, exp] of adminSessions.entries()) {
    if (exp <= now) adminSessions.delete(k);
  }
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = now + ADMIN_SESSION_TTL_MS;
  adminSessions.set(token, expiresAt);
  return { token, expiresAt };
}

function extractBearerToken(req: Request): string {
  const auth = req.header('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

function isValidAdminSession(req: Request): boolean {
  const token = extractBearerToken(req);
  if (!token) return false;
  const exp = adminSessions.get(token);
  if (!exp) return false;
  if (exp <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function clampServerNumber(val: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function sanitizePublishedCalibrationPayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const rawSettings = body.settings;
  if (!rawSettings || typeof rawSettings !== 'object') return null;
  const s = rawSettings as Record<string, unknown>;

  const rawAgf = Math.round(clampServerNumber(s.agfWeight, 5, 45, 18));
  const rawForm = Math.round(clampServerNumber(s.formCloseWeight, 8, 45, 22));
  const rawLayoff = Math.round(clampServerNumber(s.layoffTargetWeight, 4, 30, 12));
  const rawSpeed = Math.round(clampServerNumber(s.speedGalopWeight, 6, 40, 18));
  const rawHcp = Math.round(clampServerNumber(s.handicapCityWeight, 6, 40, 18));
  const rawSyn = Math.round(clampServerNumber(s.synergyWeight, 4, 30, 12));
  const totalW = Math.max(1, rawAgf + rawForm + rawLayoff + rawSpeed + rawHcp + rawSyn);
  const scale = 100 / totalW;
  const agfWeight = Math.round(rawAgf * scale);
  const formCloseWeight = Math.round(rawForm * scale);
  const layoffTargetWeight = Math.round(rawLayoff * scale);
  const speedGalopWeight = Math.round(rawSpeed * scale);
  const handicapCityWeight = Math.round(rawHcp * scale);
  const synergyWeight =
    100 - (agfWeight + formCloseWeight + layoffTargetWeight + speedGalopWeight + handicapCityWeight);

  const sanitizedOverrides: Record<string, number> = {};
  if (s.paramOverrides && typeof s.paramOverrides === 'object') {
    for (const [k, v] of Object.entries(s.paramOverrides as Record<string, unknown>)) {
      if (/^[a-zA-Z0-9_.]{2,64}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) {
        sanitizedOverrides[k] = Number(clampServerNumber(v, -100, 2000, 0).toFixed(6));
      }
    }
  }

  const lockedParamKeys = Array.isArray(s.lockedParamKeys)
    ? s.lockedParamKeys
        .filter((k): k is string => typeof k === 'string' && /^[a-zA-Z0-9_.]{2,64}$/.test(k))
        .slice(0, 120)
    : [];

  const sanitizedSettings = {
    agfWeight,
    formCloseWeight,
    layoffTargetWeight,
    speedGalopWeight,
    handicapCityWeight,
    synergyWeight,
    simulationLuckPct: Math.round(clampServerNumber(s.simulationLuckPct, 0, 50, 20)),
    softmaxTemperature: Number(clampServerNumber(s.softmaxTemperature, 0.5, 1.8, 0.9).toFixed(2)),
    agfCeilingPct: Math.round(clampServerNumber(s.agfCeilingPct, 5, 35, 16)),
    surpriseSensitivity: Math.round(clampServerNumber(s.surpriseSensitivity, 0, 100, 72)),
    kosuGormeSensitivity: Math.round(clampServerNumber(s.kosuGormeSensitivity, 0, 100, 74)),
    gallopSharpnessWeight: Math.round(clampServerNumber(s.gallopSharpnessWeight, 0, 100, 70)),
    conditionFitSensitivity: Math.round(clampServerNumber(s.conditionFitSensitivity, 0, 100, 74)),
    chalkPenaltyStrength: Math.round(clampServerNumber(s.chalkPenaltyStrength, 0, 100, 62)),
    altiliUnitPrice: Number(clampServerNumber(s.altiliUnitPrice, 0.5, 25, 1.25).toFixed(2)),
    engineMode:
      s.engineMode === 'legacy' || s.engineMode === 'v3' || s.engineMode === 'compare' || s.engineMode === 'selfcal'
        ? s.engineMode
        : 'selfcal',
    controlMode:
      s.controlMode === 'auto' || s.controlMode === 'approved' || s.controlMode === 'suggest_only' || s.controlMode === 'locked'
        ? s.controlMode
        : 'approved',
    paramOverrides: sanitizedOverrides,
    lockedParamKeys,
  };

  let segmentTemperatures: Record<string, number> | undefined;
  if (body.segmentTemperatures && typeof body.segmentTemperatures === 'object') {
    const segOut: Record<string, number> = {};
    for (const [k, v] of Object.entries(body.segmentTemperatures as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && k.length <= 64) {
        segOut[k] = Number(clampServerNumber(v, 0.4, 2.2, 1.0).toFixed(4));
      }
    }
    if (Object.keys(segOut).length > 0) segmentTemperatures = segOut;
  }

  let conditionalLogitWeights: Record<string, number> | undefined;
  if (body.conditionalLogitWeights && typeof body.conditionalLogitWeights === 'object') {
    const cwOut: Record<string, number> = {};
    for (const [k, v] of Object.entries(body.conditionalLogitWeights as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && k.length <= 64) {
        cwOut[k] = Number(clampServerNumber(v, -10, 10, 0).toFixed(5));
      }
    }
    if (Object.keys(cwOut).length > 0) conditionalLogitWeights = cwOut;
  }

  let summaryReport: Record<string, unknown> | null = null;
  if (body.summaryReport && typeof body.summaryReport === 'object') {
    const rep = body.summaryReport as Record<string, unknown>;
    summaryReport = {
      ...rep,
      // Keep published payload fast by capping per-race audit arrays while keeping all scorecard & selfcal diagnostics
      raceAnalyses: Array.isArray(rep.raceAnalyses) ? rep.raceAnalyses.slice(0, 60) : [],
      bulletinMatches: Array.isArray(rep.bulletinMatches) ? rep.bulletinMatches.slice(0, 30) : [],
    };
  }

  const isLocked = body.calibrationLocked === false ? false : true;
  const lockedAtMs = isLocked
    ? (typeof body.lockedAtMs === 'number' && Number.isFinite(body.lockedAtMs) && body.lockedAtMs > 0
        ? body.lockedAtMs
        : Date.now())
    : null;

  return {
    publishedAt: Date.now(),
    calibrationLocked: isLocked,
    lockedAtMs,
    settings: sanitizedSettings,
    modelVersionId:
      typeof body.modelVersionId === 'string' && body.modelVersionId.length <= 64
        ? body.modelVersionId
        : null,
    calibrationStatus: body.calibrationStatus === 'calibrated' ? 'calibrated' : 'research_only',
    segmentTemperatures,
    conditionalLogitWeights,
    empiricalPriors:
      body.empiricalPriors && typeof body.empiricalPriors === 'object'
        ? body.empiricalPriors
        : undefined,
    summaryReport,
  };
}

function sanitizeUserGeminiApiKey(req: Request): string {
  const raw = req.header('x-gemini-api-key');
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!/^[\x21-\x7E]{16,180}$/.test(trimmed)) return '';
  return trimmed;
}

function resolveFeedTargetUrl(query: Record<string, unknown>): { url: string; contentType: string } | null {
  const ch = typeof query.ch === 'string' ? query.ch : '';
  const p = typeof query.p === 'string' ? query.p.trim() : '';

  if (ch === 'program') {
    if (!/^\d{8}\/(yarislar\.json|(full|agf)\/[a-zA-Z0-9_-]{1,64}\.json)$/.test(p)) return null;
    return { url: `${UPSTREAM_PROGRAM_BASE}/${p}`, contentType: 'application/json; charset=utf-8' };
  }
  if (ch === 'sonuclar') {
    if (!/^\d{8}\/(yarislar\.json|full\/[a-zA-Z0-9_-]{1,64}\.json)$/.test(p)) return null;
    return { url: `${UPSTREAM_RESULTS_BASE}/${p}`, contentType: 'application/json; charset=utf-8' };
  }
  if (ch === 'history') {
    const id = typeof query.id === 'string' ? query.id.trim() : '';
    if (!/^\d{1,12}$/.test(id)) return null;
    return { url: `${UPSTREAM_HISTORY_BASE}${encodeURIComponent(id)}`, contentType: 'text/html; charset=utf-8' };
  }
  if (ch === 'gallop') {
    const id = typeof query.id === 'string' ? query.id.trim() : '';
    if (!/^\d{1,12}$/.test(id)) return null;
    return { url: `${UPSTREAM_GALLOP_BASE}${encodeURIComponent(id)}`, contentType: 'text/html; charset=utf-8' };
  }
  if (ch === 'results-html') {
    const sehirId = typeof query.sehirId === 'string' ? query.sehirId.trim() : '';
    const tarih = typeof query.tarih === 'string' ? query.tarih.trim() : '';
    const sehirAdi = typeof query.sehirAdi === 'string' ? query.sehirAdi.trim() : '';
    const era = typeof query.era === 'string' ? query.era.trim() : '';
    if (!/^\d{1,4}$/.test(sehirId)) return null;
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(tarih)) return null;
    if (!/^(today|yesterday|past)$/.test(era)) return null;
    if (!sehirAdi || sehirAdi.length > 48) return null;
    const url = `${UPSTREAM_RESULTS_HTML_BASE}?SehirId=${encodeURIComponent(sehirId)}&QueryParameter_Tarih=${encodeURIComponent(tarih)}&SehirAdi=${encodeURIComponent(sehirAdi)}&Era=${era}`;
    return { url, contentType: 'text/html; charset=utf-8' };
  }
  if (ch === 'weather') {
    const lat = Number(query.lat);
    const lon = Number(query.lon);
    const start = typeof query.start === 'string' ? query.start.trim() : '';
    const end = typeof query.end === 'string' ? query.end.trim() : '';
    const hist = query.hist === '1';
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) return null;
    const hourlyFields =
      'precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,soil_moisture_0_to_7cm,temperature_2m,relative_humidity_2m';
    if (hist) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
      return {
        url: `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&hourly=${hourlyFields}&timezone=UTC`,
        contentType: 'application/json; charset=utf-8',
      };
    }
    return {
      url: `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${hourlyFields}&past_days=3&forecast_days=2&timezone=UTC`,
      contentType: 'application/json; charset=utf-8',
    };
  }
  return null;
}

interface CachedUpstreamPayload {
  body: string;
  contentType: string;
  expiresAt: number;
}
const upstreamFeedCache = new Map<string, CachedUpstreamPayload>();
const inFlightUpstreamRequests = new Map<string, Promise<{ ok: boolean; status: number; body: string }>>();

// A horse's past races only change after it runs again, so successful pages are kept for hours.
const HISTORY_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

// Counts what the TJK hosts really answer (shown by /api/diag/upstream) to make blocks visible.
const upstreamStats = new Map<string, { count: number; lastAt: number }>();
function recordUpstreamStat(url: string, isRelayCall: boolean, status: number | 'ERR'): void {
  let host = 'relay';
  if (!isRelayCall) {
    try {
      host = new URL(url).host;
    } catch {
      host = 'unknown';
    }
  }
  const key = `${isRelayCall ? 'relay' : 'direct'} ${host} -> ${status}`;
  const prev = upstreamStats.get(key);
  upstreamStats.set(key, { count: (prev?.count || 0) + 1, lastAt: Date.now() });
}

function isUpstreamGatewayErrorBody(body: string): boolean {
  if (!body || body.length < 400) {
    return /504 Gateway Time-out|502 Bad Gateway|503 Service|<title>\s*(403|404|502|503|504)\b|Access Denied/i.test(
      body
    );
  }
  return false;
}

const MAX_TJK_HTML_CONCURRENCY = 2;
const TJK_HTML_MIN_GAP_MS = 120;
let activeTjkHtmlRequests = 0;
let lastTjkHtmlStartMs = 0;
let tjkHtmlCooldownUntilMs = 0;
const tjkHtmlWaitQueue: Array<() => void> = [];

function isTjkHtmlHostUrl(u: string): boolean {
  return /:\/\/www\.tjk\.org\//i.test(u);
}

function isValidHorseHtml(body: string): boolean {
  if (!body || body.length < 180) return false;
  return /<table|queryTable|AtKosuBilgileri|İdman|Idman|Kayıt bulunamadı|bulunamamıştır/i.test(body);
}

async function acquireTjkHtmlSlot(): Promise<void> {
  if (activeTjkHtmlRequests >= MAX_TJK_HTML_CONCURRENCY) {
    await new Promise<void>((resolve) => {
      tjkHtmlWaitQueue.push(resolve);
    });
  }
  activeTjkHtmlRequests++;
  const waitMs = Math.max(0, lastTjkHtmlStartMs + TJK_HTML_MIN_GAP_MS - Date.now());
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastTjkHtmlStartMs = Date.now();
}

function releaseTjkHtmlSlot(): void {
  activeTjkHtmlRequests = Math.max(0, activeTjkHtmlRequests - 1);
  const next = tjkHtmlWaitQueue.shift();
  if (next) next();
}

async function fetchUpstreamWithFallback(
  targetUrl: string,
  useRelayFallback: boolean,
  hedgeAfterMs = 950
): Promise<{ ok: boolean; status: number; body: string }> {
  const existing = inFlightUpstreamRequests.get(targetUrl);
  if (existing) return existing;

  const isHtmlHost = isTjkHtmlHostUrl(targetUrl);

  const tryOne = async (
    u: string,
    timeoutMs: number,
    isRelayCall: boolean
  ): Promise<{ ok: boolean; status: number; body: string }> => {
    const throttledDirect = !isRelayCall && isHtmlHost;
    if (throttledDirect) {
      if (Date.now() < tjkHtmlCooldownUntilMs) {
        return { ok: false, status: 429, body: '' };
      }
      await acquireTjkHtmlSlot();
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = isRelayCall
        ? { Accept: 'application/json, text/html, text/plain, */*' }
        : {
            Accept: 'text/html,application/xhtml+xml,application/json,text/plain,*/*',
            'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
            Referer: 'https://www.tjk.org/TR/YarisSever/Info/Page/GunlukYarisProgrami',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          };
      const resp = await fetch(u, { signal: controller.signal, headers });
      recordUpstreamStat(u, isRelayCall, resp.status);
      if (throttledDirect && resp.status === 429) {
        const retryHdr = Number(resp.headers.get('retry-after') || '0');
        // MerlinCDN sends Retry-After: 1800. Probing earlier only extends the block, so follow it.
        const cooldownMs =
          Number.isFinite(retryHdr) && retryHdr > 0
            ? Math.min(60 * 60_000, Math.max(30_000, retryHdr * 1000))
            : 120_000;
        tjkHtmlCooldownUntilMs = Math.max(tjkHtmlCooldownUntilMs, Date.now() + cooldownMs);
        return { ok: false, status: 429, body: '' };
      }
      const body = await resp.text();
      const valid = resp.ok && body.length > 0 && !isUpstreamGatewayErrorBody(body);
      return { ok: valid, status: resp.status, body: valid ? body : '' };
    } catch {
      recordUpstreamStat(u, isRelayCall, 'ERR');
      return { ok: false, status: 502, body: '' };
    } finally {
      clearTimeout(timer);
      if (throttledDirect) {
        releaseTjkHtmlSlot();
      }
    }
  };

  const job = (async () => {
    const protectedRelayBase = useRelayFallback ? resolveProtectedRelayBase() : '';
    const relayUrl =
      useRelayFallback && protectedRelayBase
        ? `${protectedRelayBase}${encodeURIComponent(targetUrl)}`
        : null;

    if (!relayUrl) {
      return tryOne(targetUrl, 5500, false);
    }

    // Hedged race: launch direct first; if direct hasn't succeeded within hedgeAfterMs, start relay in parallel
    return new Promise<{ ok: boolean; status: number; body: string }>((resolve) => {
      let settled = false;
      let directDone = false;
      let relayStarted = false;
      let relayDone = false;
      let lastFailure = { ok: false, status: 502, body: '' };

      const finishIfAllDone = () => {
        if (settled) return;
        if (directDone && (!relayStarted || relayDone)) {
          settled = true;
          resolve(lastFailure);
        }
      };

      const startRelay = () => {
        if (settled || relayStarted) return;
        relayStarted = true;
        tryOne(relayUrl, 11500, true).then((res) => {
          relayDone = true;
          if (!settled && res.ok) {
            settled = true;
            resolve(res);
            return;
          }
          if (!res.ok) lastFailure = res;
          finishIfAllDone();
        });
      };

      const hedgeTimer = setTimeout(() => {
        startRelay();
      }, hedgeAfterMs);

      tryOne(targetUrl, 5500, false).then((res) => {
        directDone = true;
        clearTimeout(hedgeTimer);
        if (!settled && res.ok) {
          settled = true;
          resolve(res);
          return;
        }
        if (!res.ok) lastFailure = res;
        if (!settled && !relayStarted) {
          startRelay();
        } else {
          finishIfAllDone();
        }
      });
    });
  })();

  inFlightUpstreamRequests.set(targetUrl, job);
  try {
    return await job;
  } finally {
    inFlightUpstreamRequests.delete(targetUrl);
  }
}

interface CompactRunnerInput {
  startNumber: string;
  name: string;
  age: string;
  weight: number;
  apprenticeAllowance: number;
  jockey: string;
  trainer: string;
  handicap: number;
  hpPerKg: number;
  son20: number;
  daysSinceLastRace: number;
  lastSix: string;
  bestTime: string;
  equipment: string;
  agfPct: number;
  agf2Pct: number;
  agfRank: number;
  runningStyle: string;
  modelScore: number;
  safGucScore: number;
  fundamentalRank: number;
  reconciliationTag: string;
  winProbPct: number;
  top3ProbPct: number;
  surpriseIndex: number;
  surpriseSignals: string[];
  layoffVerdict: string;
  postMonthState: string;
  calendarTag: string;
  calendarSummary: string;
  starts30d: number;
  starts60d: number;
  fieldEdgeSummary: string;
  safGucGapVsNext: number;
  h2hSummary: string;
  formTrend: string;
  hippoBench: string;
  jockeyInGallops: boolean;
  sameSurfaceRank: number | null;
  gallopSummary: string;
  pastRacesSummary: string;
  surfaceStatSummary: string;
}

interface CompactRaceInput {
  raceNumber: number;
  time: string;
  distance: string;
  surfaceLabel: string;
  raceType: string;
  paceScenario: string;
  weatherSummary: string;
  runners: CompactRunnerInput[];
}

interface BotAnalysisConfigInput {
  presetId: string;
  agfWeight: number;
  formCloseWeight: number;
  layoffTargetWeight: number;
  speedGalopWeight: number;
  handicapCityWeight: number;
  synergyWeight: number;
  softmaxTemperature: number;
  agfCeilingPct: number;
  surpriseSensitivity: number;
  kosuGormeSensitivity: number;
  gallopSharpnessWeight: number;
  conditionFitSensitivity: number;
  chalkPenaltyStrength: number;
  reasoningDepth: 'standard' | 'deep';
  minBankoCount: number;
  genisMaxCombinations: number;
}

interface GanyanBotRequestBody {
  mode: 'altili' | 'race';
  hippodromeName: string;
  dateStr: string;
  windowLabel?: string;
  analysisConfig?: BotAnalysisConfigInput;
  historicalContext?: string[];
  races: CompactRaceInput[];
}

function sanitizeShortText(v: unknown, maxLen = 140): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeBotAnalysisConfig(raw: unknown): BotAnalysisConfigInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const allowedPresets = new Set([
    'sync_main',
    'balanced_expert',
    'surprise_prep',
    'target_gallop',
    'sharp_banko',
  ]);
  const presetId =
    typeof o.presetId === 'string' && allowedPresets.has(o.presetId) ? o.presetId : 'sync_main';
  return {
    presetId,
    agfWeight: Math.round(clampNum(o.agfWeight, 6, 24, 18)),
    formCloseWeight: Math.round(clampNum(o.formCloseWeight, 14, 32, 22)),
    layoffTargetWeight: Math.round(clampNum(o.layoffTargetWeight, 8, 22, 12)),
    speedGalopWeight: Math.round(clampNum(o.speedGalopWeight, 12, 30, 18)),
    handicapCityWeight: Math.round(clampNum(o.handicapCityWeight, 12, 30, 18)),
    synergyWeight: Math.round(clampNum(o.synergyWeight, 8, 22, 12)),
    softmaxTemperature: Number(clampNum(o.softmaxTemperature, 0.55, 1.45, 0.90).toFixed(2)),
    agfCeilingPct: Math.round(clampNum(o.agfCeilingPct, 5, 35, 16)),
    surpriseSensitivity: Math.round(clampNum(o.surpriseSensitivity, 0, 100, 72)),
    kosuGormeSensitivity: Math.round(clampNum(o.kosuGormeSensitivity, 0, 100, 74)),
    gallopSharpnessWeight: Math.round(clampNum(o.gallopSharpnessWeight, 0, 100, 70)),
    conditionFitSensitivity: Math.round(clampNum(o.conditionFitSensitivity, 0, 100, 74)),
    chalkPenaltyStrength: Math.round(clampNum(o.chalkPenaltyStrength, 0, 100, 62)),
    reasoningDepth: o.reasoningDepth === 'standard' ? 'standard' : 'deep',
    minBankoCount: Math.round(clampNum(o.minBankoCount, 1, 2, 1)),
    genisMaxCombinations: Math.round(clampNum(o.genisMaxCombinations, 120, 720, 432)),
  };
}

function formatBotConfigInstructions(cfg?: BotAnalysisConfigInput): string[] {
  if (!cfg) return [];
  const presetNames: Record<string, string> = {
    sync_main: 'Ana Kalibrasyon Senkronu',
    balanced_expert: 'Dengeli Uzman',
    surprise_prep: 'Sürpriz & Koşu Görmüş Avcısı',
    target_gallop: 'Hedef Koşu & Galop Keskinliği',
    sharp_banko: 'Keskin Banko & Güvenli Kurgu',
  };
  return [
    `Aktif GanyanBot Analiz Ayarları (${presetNames[cfg.presetId] || cfg.presetId}):`,
    `- Kriter Ağırlıkları: AGF %${cfg.agfWeight}, Koşu Görmüşlük %${cfg.formCloseWeight}, Ara/Hedef %${cfg.layoffTargetWeight}, Derece/Galop %${cfg.speedGalopWeight}, HP/Kilo/Şehir %${cfg.handicapCityWeight}, Pist/Jokey/Takı %${cfg.synergyWeight}.`,
    `- Piyasa & Sürpriz Dengesi: AGF Tavanı=%${cfg.agfCeilingPct} (bireysel AGF etkisini bu tavanın üzerinde şişirme), Sürpriz Yükseltme=${cfg.surpriseSensitivity}/100, Şişkin Favori Freni=${cfg.chalkPenaltyStrength}/100.`,
    `- Form & İdman Hassasiyeti: Koşu Görmüşlük=${cfg.kosuGormeSensitivity}/100, Galop Keskinliği=${cfg.gallopSharpnessWeight}/100, Şart/Zemin/HP Uyumu=${cfg.conditionFitSensitivity}/100, Softmax T=${cfg.softmaxTemperature}.`,
    cfg.surpriseSensitivity >= 75
      ? `- Sürpriz önceliği YÜKSEK: Ara sonrası koşu görmüş (1.+ ay dönüşü ilk 3 yarışında yükselen), yarış jokeyinin bizzat galoba bindiği veya HP/kilo verimi yüksek düşük AGF'li isimleri cesurca öne çıkar.`
      : `- Güvenli denge: Yüksek tutarlılık gösteren formda favoriler ile yalnızca güçlü kanıtlı sürprizleri harmanla.`,
  ];
}

function validateAndSanitizePayload(body: unknown): GanyanBotRequestBody | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const mode = raw.mode === 'altili' || raw.mode === 'race' ? raw.mode : null;
  if (!mode) return null;

  const hippodromeName = sanitizeShortText(raw.hippodromeName, 80);
  const dateStr = sanitizeShortText(raw.dateStr, 16);
  const windowLabel = sanitizeShortText(raw.windowLabel, 80);
  const analysisConfig = sanitizeBotAnalysisConfig(raw.analysisConfig);
  if (!hippodromeName || !Array.isArray(raw.races) || raw.races.length === 0) return null;

  const maxRaces = mode === 'altili' ? 6 : 1;
  const races: CompactRaceInput[] = raw.races.slice(0, maxRaces).map((r) => {
    const rr = (r || {}) as Record<string, unknown>;
    const rawRunners = Array.isArray(rr.runners) ? rr.runners : [];
    const runners: CompactRunnerInput[] = rawRunners.slice(0, 22).map((h) => {
      const hh = (h || {}) as Record<string, unknown>;
      return {
        startNumber: sanitizeShortText(String(hh.startNumber ?? ''), 6),
        name: sanitizeShortText(hh.name, 48),
        age: sanitizeShortText(hh.age, 20),
        weight: sanitizeNum(hh.weight),
        apprenticeAllowance: sanitizeNum(hh.apprenticeAllowance),
        jockey: sanitizeShortText(hh.jockey, 40),
        trainer: sanitizeShortText(hh.trainer, 40),
        handicap: sanitizeNum(hh.handicap),
        hpPerKg: sanitizeNum(hh.hpPerKg),
        son20: sanitizeNum(hh.son20),
        daysSinceLastRace: sanitizeNum(hh.daysSinceLastRace),
        lastSix: sanitizeShortText(hh.lastSix, 24),
        bestTime: sanitizeShortText(hh.bestTime, 20),
        equipment: sanitizeShortText(hh.equipment, 24),
        agfPct: sanitizeNum(hh.agfPct),
        agf2Pct: sanitizeNum(hh.agf2Pct),
        agfRank: sanitizeNum(hh.agfRank),
        runningStyle: sanitizeShortText(hh.runningStyle, 24),
        modelScore: sanitizeNum(hh.modelScore),
        safGucScore: sanitizeNum(hh.safGucScore),
        fundamentalRank: sanitizeNum(hh.fundamentalRank),
        reconciliationTag: sanitizeShortText(hh.reconciliationTag, 32),
        winProbPct: sanitizeNum(hh.winProbPct),
        top3ProbPct: sanitizeNum(hh.top3ProbPct),
        surpriseIndex: sanitizeNum(hh.surpriseIndex),
        surpriseSignals: Array.isArray(hh.surpriseSignals)
          ? hh.surpriseSignals.slice(0, 4).map((s) => sanitizeShortText(s, 70))
          : [],
        layoffVerdict: sanitizeShortText(hh.layoffVerdict, 40),
        postMonthState: sanitizeShortText(hh.postMonthState, 60),
        calendarTag: sanitizeShortText(hh.calendarTag, 40),
        calendarSummary: sanitizeShortText(hh.calendarSummary, 140),
        starts30d: sanitizeNum(hh.starts30d),
        starts60d: sanitizeNum(hh.starts60d),
        fieldEdgeSummary: sanitizeShortText(hh.fieldEdgeSummary, 140),
        safGucGapVsNext: sanitizeNum(hh.safGucGapVsNext),
        h2hSummary: sanitizeShortText(hh.h2hSummary, 40),
        formTrend: sanitizeShortText(hh.formTrend, 40),
        hippoBench: sanitizeShortText(hh.hippoBench, 100),
        jockeyInGallops: Boolean(hh.jockeyInGallops),
        sameSurfaceRank:
          hh.sameSurfaceRank === null || hh.sameSurfaceRank === undefined
            ? null
            : sanitizeNum(hh.sameSurfaceRank),
        gallopSummary: sanitizeShortText(hh.gallopSummary, 160),
        pastRacesSummary: sanitizeShortText(hh.pastRacesSummary, 280),
        surfaceStatSummary: sanitizeShortText(hh.surfaceStatSummary, 120),
      };
    });

    return {
      raceNumber: sanitizeNum(rr.raceNumber),
      time: sanitizeShortText(rr.time, 12),
      distance: sanitizeShortText(rr.distance, 20),
      surfaceLabel: sanitizeShortText(rr.surfaceLabel, 30),
      raceType: sanitizeShortText(rr.raceType, 60),
      paceScenario: sanitizeShortText(rr.paceScenario, 100),
      weatherSummary: sanitizeShortText(rr.weatherSummary, 100),
      runners,
    };
  });

  const historicalContext = Array.isArray(raw.historicalContext)
    ? raw.historicalContext
        .slice(0, 16)
        .map((line) => sanitizeShortText(line, 220))
        .filter(Boolean)
    : [];

  if (races.some((r) => r.runners.length === 0)) return null;
  return { mode, hippodromeName, dateStr, windowLabel, analysisConfig, historicalContext, races };
}

function buildAltiliPrompt(payload: GanyanBotRequestBody): string {
  const cfg = payload.analysisConfig;
  const minBanko = cfg?.minBankoCount ?? 1;
  const maxGenisCombs = cfg?.genisMaxCombinations ?? 432;
  const raceBlocks = payload.races
    .map((r, idx) => {
      const runnerLines = r.runners
        .map(
          (h) =>
            `  - #${h.startNumber} ${h.name} | Jokey:${h.jockey}${h.jockeyInGallops ? '(İdmanJokey!)' : ''} | Ant:${h.trainer} | Kilo:${h.weight}${h.apprenticeAllowance ? `(-${h.apprenticeAllowance})` : ''} | HP:${h.handicap}${h.hpPerKg > 0 ? `(${h.hpPerKg.toFixed(2)}/kg)` : ''} | SON20:${h.son20} | KGS:${h.daysSinceLastRace}g | Son6:${h.lastSix || '-'} | Stil:${h.runningStyle} | AGF1:%${h.agfPct.toFixed(1)} AGF2:%${h.agf2Pct.toFixed(1)} (Sıra:${h.agfRank || '-'}) | Model:${h.modelScore}p SafGüç:${h.safGucScore || '-'}p(#${h.fundamentalRank || '-'}, ${h.reconciliationTag || 'Dengeli'}) (%${h.winProbPct.toFixed(1)} kaz.) | Takvim:${h.calendarSummary || h.postMonthState || h.layoffVerdict}${h.fieldEdgeSummary ? ` | RakipFarkı:${h.fieldEdgeSummary}` : ''}${h.h2hSummary ? ` | OrtakKoşu:${h.h2hSummary}` : ''}${h.formTrend ? ` | Trend:${h.formTrend}` : ''}${h.hippoBench ? ` | HipOrt:${h.hippoBench}` : ''}${h.gallopSummary ? ` | İdman:${h.gallopSummary}` : ''}${h.pastRacesSummary ? ` | Geçmiş:${h.pastRacesSummary}` : ''}${h.surpriseSignals.length ? ` | SürprizSinyal:[${h.surpriseSignals.join('; ')}]` : ''}`
        )
        .join('\n');
      return `${idx + 1}. Ayak (${r.raceNumber}. Koşu · ${r.time} · ${r.distance} ${r.surfaceLabel} · ${r.raceType})\nTempo: ${r.paceScenario || 'Dengeli'} | Pist/Hava: ${r.weatherSummary || '-'}\n${runnerLines}`;
    })
    .join('\n\n');

  const historyLines =
    payload.historicalContext && payload.historicalContext.length > 0
      ? [
          '',
          'Geçmiş Tahmin & Analiz Hafızası (Son 365 Gün — Veri Olarak Değerlendir):',
          ...payload.historicalContext.map((line) => `- ${line}`),
        ]
      : [];

  return [
    `Hipodrom: ${payload.hippodromeName} | Tarih: ${payload.dateStr} | Kurgu: ${payload.windowLabel || 'Altılı Ganyan'}`,
    ...formatBotConfigInstructions(cfg),
    ...historyLines,
    `Aşağıdaki 6 ayak verisini profesyonel bir hipodrom eksperi, derin yarış sezgisi (his) ve acımasız rakip-farkı kıyaslamasıyla oku:`,
    `- KOŞU TAKVİMİ HAKİMİYETİ: Her atın son 30-60 gündeki koşu sıklığını, kaç günlük aralarla kazanıp hangi KGS ritminde zirve yaptığını, uzun ara sonrası koşu görüp açılma penceresini (2./3. yarış), ya da aşırı sık koşmanın yorgunluğunu dikkate al.`,
    `- RAKİPLERLE ARADAKİ FARK: Saf Güç puanı (#rank ve +p farkı), hız (sn/100m farkı), HP/kg verimliliği ve ortak koşu (H2H) üstünlüklerini okuyarak gerçekten grubun üzerinde olan atı tespit et; kafa kafaya denk ayaklarda tuzağa düşme.`,
    `- PİST & HİS OKUMASI: Yalnız kaçak tempo, ağır siklet altında kırılacak şişkin AGF favorisi ('Şişmiş Favori Riski') ve koşu görmüş/kendi jokeyi idmanlı değerli sürpriz ('Değerli Sürpriz') fırsatlarını yakala. Canlı Ganyan oranı koşular başladıkça değiştiği için yalnızca AGF oranlarını piyasa referansı al.`,
    `- İki ayrı 6'lı kuponu oluştur:`,
    `  1) Ekonomik Altılı (rakibine Saf Güç + Takvim + Tempo olarak net fark atmış ${minBanko} veya 2 gerçek tek ile dar ve vurucu şablon)`,
    `  2) Geniş / Sürpriz Altılı (en az ${minBanko} sağlam tek bırakıp toplam kombinasyonu ${maxGenisCombs} sınırını aşmadan günün bombalarını ve tuzak ayaklarını yakalayan profesyonel şablon)`,
    `- Her ayakta seçtiğin at numaralarını ('startNumbers' olarak tam forma numarası string listesi, örn ["5","1"]) ve her ayağın net taktik yorumunu ver.`,
    ``,
    raceBlocks,
  ].join('\n');
}

function buildSingleRacePrompt(payload: GanyanBotRequestBody): string {
  const cfg = payload.analysisConfig;
  const r = payload.races[0];
  const runnerLines = r.runners
    .map(
      (h) =>
        `- #${h.startNumber} ${h.name} (${h.age}) | Jokey:${h.jockey}${h.jockeyInGallops ? '(İdmanJokey!)' : ''} | Antrenör:${h.trainer} | Kilo:${h.weight}${h.apprenticeAllowance ? `(-${h.apprenticeAllowance})` : ''} | Takı:${h.equipment || '-'} | HP:${h.handicap}${h.hpPerKg > 0 ? `(${h.hpPerKg.toFixed(2)}/kg)` : ''} | SON20:${h.son20} | KGS:${h.daysSinceLastRace}g | Son6:${h.lastSix || '-'} | Enİyi:${h.bestTime || '-'} | Stil:${h.runningStyle} | AGF1:%${h.agfPct.toFixed(1)} AGF2:%${h.agf2Pct.toFixed(1)} (Sıra:${h.agfRank || '-'}) | Model:${h.modelScore}p SafGüç:${h.safGucScore || '-'}p(#${h.fundamentalRank || '-'}, ${h.reconciliationTag || 'Dengeli'}) (%${h.winProbPct.toFixed(1)} kaz, %${h.top3ProbPct.toFixed(1)} ilk3) | PistSıra:${h.sameSurfaceRank ?? '-'} | Takvim:${h.calendarSummary || h.postMonthState || h.layoffVerdict}${h.fieldEdgeSummary ? ` | RakipFarkı:${h.fieldEdgeSummary}` : ''}${h.h2hSummary ? ` | OrtakKoşu:${h.h2hSummary}` : ''}${h.formTrend ? ` | Trend:${h.formTrend}` : ''}${h.hippoBench ? ` | HipOrt:${h.hippoBench}` : ''}${h.surfaceStatSummary ? ` | Pistİst:${h.surfaceStatSummary}` : ''}${h.gallopSummary ? ` | İdman:${h.gallopSummary}` : ''}${h.pastRacesSummary ? ` | Geçmiş:${h.pastRacesSummary}` : ''}${h.surpriseSignals.length ? ` | Sinyaller:[${h.surpriseSignals.join('; ')}]` : ''}`
    )
    .join('\n');

  const historyLines =
    payload.historicalContext && payload.historicalContext.length > 0
      ? [
          '',
          'Geçmiş Tahmin & Analiz Hafızası (Son 365 Gün — Veri Olarak Değerlendir):',
          ...payload.historicalContext.map((line) => `- ${line}`),
        ]
      : [];

  return [
    `Hipodrom: ${payload.hippodromeName} | Tarih: ${payload.dateStr}`,
    `Koşu: ${r.raceNumber}. Koşu · ${r.time} · ${r.distance} ${r.surfaceLabel} · ${r.raceType}`,
    `Tempo Senaryosu: ${r.paceScenario || 'Dengeli'} | Pist/Hava: ${r.weatherSummary || '-'}`,
    ...formatBotConfigInstructions(cfg),
    ...historyLines,
    `Bu koşuyu her safkanın KOŞU TAKVİMİ (son 30-60g yükü, kazandığı dinlenme aralığına uyumu, ara dönüşü hedef yarışı) ve BUGÜNKÜ RAKİPLERLE ARASINDAKİ FARK (Saf Güç farkı, hız farkı, HP/kg avantajı, ortak koşu H2H üstünlüğü) açısından bir baş eksperi sezgisi ve insani hisle analiz et; kazanma ihtimali en yüksek ilk 5 sıralamayı oluştur. Yüksek AGF'li favorinin zafiyeti varsa (ağır kilo, sık koşu yorgunluğu, ters pist, tempo savaşı) netçe işaret et; takvimi hedefe oturan ve rakipleriyle fark yaratan sürprizi öne çıkar.`,
    ``,
    `Safkanlar:`,
    runnerLines,
  ].join('\n');
}

const ALTILI_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: 'Genel bülten değerlendirmesi, pist/tempo özeti ve strateji notu (2-3 cümle).',
    },
    banko: {
      type: Type.OBJECT,
      properties: {
        raceNumber: { type: Type.INTEGER },
        startNumber: { type: Type.STRING },
        horseName: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['raceNumber', 'startNumber', 'horseName', 'reason'],
    },
    surpriseAlert: {
      type: Type.OBJECT,
      properties: {
        raceNumber: { type: Type.INTEGER },
        startNumber: { type: Type.STRING },
        horseName: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['raceNumber', 'startNumber', 'horseName', 'reason'],
    },
    ekonomikLegs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          legIndex: { type: Type.INTEGER },
          raceNumber: { type: Type.INTEGER },
          startNumbers: { type: Type.ARRAY, items: { type: Type.STRING } },
          isBanko: { type: Type.BOOLEAN },
          note: { type: Type.STRING },
        },
        required: ['legIndex', 'raceNumber', 'startNumbers', 'isBanko', 'note'],
      },
    },
    genisLegs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          legIndex: { type: Type.INTEGER },
          raceNumber: { type: Type.INTEGER },
          startNumbers: { type: Type.ARRAY, items: { type: Type.STRING } },
          isBanko: { type: Type.BOOLEAN },
          note: { type: Type.STRING },
        },
        required: ['legIndex', 'raceNumber', 'startNumbers', 'isBanko', 'note'],
      },
    },
  },
  required: ['summary', 'banko', 'surpriseAlert', 'ekonomikLegs', 'genisLegs'],
};

const SINGLE_RACE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    raceHeadline: {
      type: Type.STRING,
      description: 'Koşu için kısa taktik başlık ve senaryo özeti (1-2 cümle).',
    },
    paceVerdict: {
      type: Type.STRING,
      description: 'Ön taraf temposu, kaçak/sprinter dengesi ve pist avantajı analizi.',
    },
    rankedPicks: {
      type: Type.ARRAY,
      description: 'En iyi ilk 5 at sıralaması (1. en güçlü kazanma adayı).',
      items: {
        type: Type.OBJECT,
        properties: {
          rank: { type: Type.INTEGER },
          startNumber: { type: Type.STRING },
          horseName: { type: Type.STRING },
          tag: { type: Type.STRING, description: 'Örn: Banko Adayı, Ana Rakip, Sürpriz, Bomba' },
          confidencePct: { type: Type.NUMBER },
          reason: { type: Type.STRING },
        },
        required: ['rank', 'startNumber', 'horseName', 'tag', 'confidencePct', 'reason'],
      },
    },
    bettingPlan: {
      type: Type.STRING,
      description: 'İkili / Sıralı İkili / Plase / Ganyan oyun önerisi.',
    },
    surpriseWarning: {
      type: Type.STRING,
      description: 'AGF tuzağı veya düşük oranlı gizli tehlike uyarısı.',
    },
  },
  required: ['raceHeadline', 'paceVerdict', 'rankedPicks', 'bettingPlan', 'surpriseWarning'],
};

interface CalibrationSyncSettingsInput {
  agfWeight: number;
  formCloseWeight: number;
  layoffTargetWeight: number;
  speedGalopWeight: number;
  handicapCityWeight: number;
  synergyWeight: number;
  softmaxTemperature: number;
  agfCeilingPct: number;
  surpriseSensitivity: number;
  kosuGormeSensitivity: number;
  gallopSharpnessWeight: number;
  conditionFitSensitivity: number;
  chalkPenaltyStrength: number;
}

interface CalibrationSyncMetricsInput {
  top1WinRatePct: number;
  top1PlaceRatePct: number;
  top3CoveragePct: number;
  meanWinnerRank: number;
  logLoss: number;
  brierScore: number;
  ecePct: number;
}

interface CalibrationSyncRequestBody {
  daysAnalyzed: number;
  totalRacesAnalyzed: number;
  upsetRatePct: number;
  upsetTop4HitRatePct: number;
  psiDriftScore: number;
  currentSettings: CalibrationSyncSettingsInput;
  quantSettings: CalibrationSyncSettingsInput;
  beforeMetrics: CalibrationSyncMetricsInput;
  quantMetrics: CalibrationSyncMetricsInput;
  marketMetrics: CalibrationSyncMetricsInput;
  factorStats: Array<{
    key: string;
    label: string;
    previousWeight: number;
    calibratedWeight: number;
    winnerEdge: number;
    top3HitRatePct: number;
  }>;
  winningTraits: Array<{
    label: string;
    top4RatePct: number;
    restRatePct: number;
    edgePct: number;
  }>;
  failureReasons: Array<{
    title: string;
    count: number;
    sharePct: number;
    explanation: string;
  }>;
  activeBulletinSummary: string;
  deepContextLines?: string[];
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSyncSettings(raw: unknown): CalibrationSyncSettingsInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  return {
    agfWeight: clampNum(o.agfWeight, 4, 40, 18),
    formCloseWeight: clampNum(o.formCloseWeight, 8, 45, 22),
    layoffTargetWeight: clampNum(o.layoffTargetWeight, 4, 35, 12),
    speedGalopWeight: clampNum(o.speedGalopWeight, 8, 45, 18),
    handicapCityWeight: clampNum(o.handicapCityWeight, 8, 45, 18),
    synergyWeight: clampNum(o.synergyWeight, 4, 35, 12),
    softmaxTemperature: Number(clampNum(o.softmaxTemperature, 0.55, 1.45, 0.90).toFixed(2)),
    agfCeilingPct: Math.round(clampNum(o.agfCeilingPct, 5, 35, 16)),
    surpriseSensitivity: Math.round(clampNum(o.surpriseSensitivity, 0, 100, 72)),
    kosuGormeSensitivity: Math.round(clampNum(o.kosuGormeSensitivity, 0, 100, 74)),
    gallopSharpnessWeight: Math.round(clampNum(o.gallopSharpnessWeight, 0, 100, 70)),
    conditionFitSensitivity: Math.round(clampNum(o.conditionFitSensitivity, 0, 100, 74)),
    chalkPenaltyStrength: Math.round(clampNum(o.chalkPenaltyStrength, 0, 100, 62)),
  };
}

function sanitizeSyncMetrics(raw: unknown): CalibrationSyncMetricsInput {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    top1WinRatePct: clampNum(o.top1WinRatePct, 0, 100, 0),
    top1PlaceRatePct: clampNum(o.top1PlaceRatePct, 0, 100, 0),
    top3CoveragePct: clampNum(o.top3CoveragePct, 0, 100, 0),
    meanWinnerRank: clampNum(o.meanWinnerRank, 1, 22, 4),
    logLoss: clampNum(o.logLoss, 0, 10, 2),
    brierScore: clampNum(o.brierScore, 0, 5, 0.8),
    ecePct: clampNum(o.ecePct, 0, 100, 5),
  };
}

function validateAndSanitizeCalibrationSync(body: unknown): CalibrationSyncRequestBody | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const currentSettings = sanitizeSyncSettings(raw.currentSettings);
  const quantSettings = sanitizeSyncSettings(raw.quantSettings);
  if (!currentSettings || !quantSettings) return null;

  const totalRacesAnalyzed = Math.round(clampNum(raw.totalRacesAnalyzed, 1, 5000, 0));
  if (totalRacesAnalyzed <= 0) return null;

  const factorStats = Array.isArray(raw.factorStats)
    ? raw.factorStats.slice(0, 8).map((f) => {
        const ff = (f || {}) as Record<string, unknown>;
        return {
          key: sanitizeShortText(ff.key, 32),
          label: sanitizeShortText(ff.label, 60),
          previousWeight: clampNum(ff.previousWeight, 0, 100, 0),
          calibratedWeight: clampNum(ff.calibratedWeight, 0, 100, 0),
          winnerEdge: clampNum(ff.winnerEdge, -100, 100, 0),
          top3HitRatePct: clampNum(ff.top3HitRatePct, 0, 100, 0),
        };
      })
    : [];

  const winningTraits = Array.isArray(raw.winningTraits)
    ? raw.winningTraits.slice(0, 8).map((t) => {
        const tt = (t || {}) as Record<string, unknown>;
        return {
          label: sanitizeShortText(tt.label, 80),
          top4RatePct: clampNum(tt.top4RatePct, 0, 100, 0),
          restRatePct: clampNum(tt.restRatePct, 0, 100, 0),
          edgePct: clampNum(tt.edgePct, -100, 100, 0),
        };
      })
    : [];

  const failureReasons = Array.isArray(raw.failureReasons)
    ? raw.failureReasons.slice(0, 6).map((r) => {
        const rr = (r || {}) as Record<string, unknown>;
        return {
          title: sanitizeShortText(rr.title, 80),
          count: Math.round(clampNum(rr.count, 0, 5000, 0)),
          sharePct: clampNum(rr.sharePct, 0, 100, 0),
          explanation: sanitizeShortText(rr.explanation, 180),
        };
      })
    : [];

  const deepContextLines = Array.isArray(raw.deepContextLines)
    ? raw.deepContextLines
        .slice(0, 18)
        .map((line) => sanitizeShortText(line, 240))
        .filter(Boolean)
    : [];

  return {
    daysAnalyzed: Math.round(clampNum(raw.daysAnalyzed, 1, 60, 20)),
    totalRacesAnalyzed,
    upsetRatePct: clampNum(raw.upsetRatePct, 0, 100, 0),
    upsetTop4HitRatePct: clampNum(raw.upsetTop4HitRatePct, 0, 100, 0),
    psiDriftScore: clampNum(raw.psiDriftScore, 0, 10, 0),
    currentSettings,
    quantSettings,
    beforeMetrics: sanitizeSyncMetrics(raw.beforeMetrics),
    quantMetrics: sanitizeSyncMetrics(raw.quantMetrics),
    marketMetrics: sanitizeSyncMetrics(raw.marketMetrics),
    factorStats,
    winningTraits,
    failureReasons,
    activeBulletinSummary: Array.isArray(raw.activeBulletinSummary)
      ? raw.activeBulletinSummary.slice(0, 8).map((s) => sanitizeShortText(s, 80)).filter(Boolean).join(' · ')
      : sanitizeShortText(raw.activeBulletinSummary, 400),
    deepContextLines,
  };
}

function normalizeServerCoreWeights(raw: Record<string, number>) {
  const bounds: Array<{ key: keyof CalibrationSyncSettingsInput; min: number; max: number }> = [
    { key: 'agfWeight', min: 6, max: 24 },
    { key: 'formCloseWeight', min: 14, max: 32 },
    { key: 'layoffTargetWeight', min: 8, max: 22 },
    { key: 'speedGalopWeight', min: 12, max: 30 },
    { key: 'handicapCityWeight', min: 12, max: 30 },
    { key: 'synergyWeight', min: 8, max: 22 },
  ];
  const clamped: Record<string, number> = {};
  let sum = 0;
  bounds.forEach(({ key, min, max }) => {
    const val = clampNum(raw[key], min, max, (min + max) / 2);
    clamped[key] = val;
    sum += val;
  });
  const scaled: Record<string, number> = {};
  let running = 0;
  bounds.forEach(({ key }, idx) => {
    if (idx === bounds.length - 1) {
      scaled[key] = Math.max(8, Math.min(22, 100 - running));
    } else {
      const val = Math.round((clamped[key] / Math.max(1, sum)) * 100);
      scaled[key] = val;
      running += val;
    }
  });
  return {
    agfWeight: scaled.agfWeight,
    formCloseWeight: scaled.formCloseWeight,
    layoffTargetWeight: scaled.layoffTargetWeight,
    speedGalopWeight: scaled.speedGalopWeight,
    handicapCityWeight: scaled.handicapCityWeight,
    synergyWeight: scaled.synergyWeight,
  };
}

const CALIBRATION_SYNC_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    coreWeights: {
      type: Type.OBJECT,
      properties: {
        agfWeight: { type: Type.INTEGER },
        formCloseWeight: { type: Type.INTEGER },
        layoffTargetWeight: { type: Type.INTEGER },
        speedGalopWeight: { type: Type.INTEGER },
        handicapCityWeight: { type: Type.INTEGER },
        synergyWeight: { type: Type.INTEGER },
      },
      required: [
        'agfWeight',
        'formCloseWeight',
        'layoffTargetWeight',
        'speedGalopWeight',
        'handicapCityWeight',
        'synergyWeight',
      ],
    },
    advancedKnobs: {
      type: Type.OBJECT,
      properties: {
        agfCeilingPct: { type: Type.INTEGER },
        surpriseSensitivity: { type: Type.INTEGER },
        kosuGormeSensitivity: { type: Type.INTEGER },
        gallopSharpnessWeight: { type: Type.INTEGER },
        conditionFitSensitivity: { type: Type.INTEGER },
        chalkPenaltyStrength: { type: Type.INTEGER },
        softmaxTemperature: { type: Type.NUMBER },
      },
      required: [
        'agfCeilingPct',
        'surpriseSensitivity',
        'kosuGormeSensitivity',
        'gallopSharpnessWeight',
        'conditionFitSensitivity',
        'chalkPenaltyStrength',
        'softmaxTemperature',
      ],
    },
    strategySummary: {
      type: Type.STRING,
      description: 'Kalibrasyonun neden bu ayarları seçtiğini özetleyen 2-3 net Türkçe cümle.',
    },
    emphasisDirections: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Hangi yönlere daha fazla ağırlık verildiğini açıklayan 3-5 somut Türkçe madde.',
    },
    humanIntuitionNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Pist karakteri, hedef yarış zamanlaması, jokey niyeti ve piyasa psikolojisine dayalı 3-4 adet usta yarışçı sezgisi / insani okuma maddesi.',
    },
    knobChangesSummary: {
      type: Type.STRING,
      description: 'AGF tavanı, sürpriz hassasiyeti, koşu görmüşlük, idman/galop ve şişkin favori freni ayarlarının özeti.',
    },
    riskNote: {
      type: Type.STRING,
      description: 'PSI drift, örneklem veya piyasa dengesiyle ilgili kısa dikkat notu.',
    },
    externalInsights: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        'Dış kaynak araştırmasından (pist/hava, yerli veya yabancı hipodrom kulvar-zemin eğilimi, jokey/aygır istatistikleri) doğrulanan 2-4 kısa saha bulgusu.',
    },
  },
  required: [
    'coreWeights',
    'advancedKnobs',
    'strategySummary',
    'emphasisDirections',
    'humanIntuitionNotes',
    'knobChangesSummary',
    'riskNote',
  ],
};

const POST_RACE_AUTOPSY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    surpriseSeverity: {
      type: Type.STRING,
      description: 'Yalnızca LOW, MODERATE veya MAJOR değerlerinden biri.',
    },
    headline: {
      type: Type.STRING,
      description: 'Koşunun sonucunu ve sürprizin ana nedenini özetleyen çarpıcı tek cümle başlık.',
    },
    whyMissed: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Bülten tahmin algoritmasının kazananı neden geride bıraktığını açıklayan 3-5 somut teknik ve yarış içi madde.',
    },
    winnerHiddenSignals: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Koşu öncesi kazanan safkanın taşıdığı gizli sinyaller (kilo, HP telafisi, takı, tempo, yaş gelişimi vb.) — 3-5 madde.',
    },
    narrativeAnalysis: {
      type: Type.STRING,
      description: 'Koşu sonrası baş eksper yorumu: favorilerin neden düştüğü, kazananın yarış içi dinamikle nasıl öne çıktığı (3-4 cümle Türkçe).',
    },
    patternTag: {
      type: Type.STRING,
      description:
        'En baskın öğrenme deseni: LIGHTWEIGHT_HANDICAP, CLASS_DROP_REBOUND, EQUIPMENT_SWITCH, HIDDEN_CLOSE_EFFORT, PACE_COLLAPSE_CLOSER, SPARSE_HISTORY_DEVELOPING veya OTHER.',
    },
    ruleTitle: {
      type: Type.STRING,
      description: 'Gelecek yarışlar için çıkarılan kısa öğrenme kuralı başlığı (örn. Handikap Hafif Siklet Telafisi).',
    },
    missedReasonSummary: {
      type: Type.STRING,
      description: 'Gözden kaçan kök nedenin 1-2 cümlelik net özeti.',
    },
    futureGuidance: {
      type: Type.STRING,
      description:
        'Gelecekteki yarış tahminlerini ve GanyanBot yorumlarını güçlendirecek, KESİNLİKLE AGF/Ganyan oranına dayanmayan somut kural/rehber.',
    },
    adjustments: {
      type: Type.OBJECT,
      properties: {
        lightweightHandicapBoost: {
          type: Type.NUMBER,
          description: 'Handikap koşularda hafif siklet (<=54.5 kg) avantajını güçlendirme katsayısı (0 ile 5 arası).',
        },
        classDropReboundBoost: {
          type: Type.NUMBER,
          description: 'Sert gruptan uygun gruba sınıf düşüşü yapan atları güçlendirme katsayısı (0 ile 5 arası).',
        },
        equipmentChangeBoost: {
          type: Type.NUMBER,
          description: 'Takı değişikliği (KG/SK/DB vb.) yapan safkanlara verilen ağırlık (0 ile 5 arası).',
        },
        hiddenCloseEffortBoost: {
          type: Type.NUMBER,
          description: 'Derece/fark olarak yakın bitirip tabelası zayıf görünen atlara verilen ağırlık (0 ile 5 arası).',
        },
        closerPaceCollapseBoost: {
          type: Type.NUMBER,
          description: 'Sert tempoda arkadan sprint atacak hücumcu/bekleme atlarına verilen ağırlık (0 ile 5 arası).',
        },
        sparseHistoryFloorBoost: {
          type: Type.NUMBER,
          description: 'Az koşulu veya gelişen genç (2-3 yaşlı) safkanların aşırı cezalandırılmasını engelleyen taban desteği (0 ile 5 arası).',
        },
      },
      required: [
        'lightweightHandicapBoost',
        'classDropReboundBoost',
        'equipmentChangeBoost',
        'hiddenCloseEffortBoost',
        'closerPaceCollapseBoost',
        'sparseHistoryFloorBoost',
      ],
    },
    confidence: {
      type: Type.NUMBER,
      description: 'Bu çıkarılan dersin gelecek yarışlara genellenebilirlik güven skoru (0.35 ile 0.98 arası).',
    },
  },
  required: [
    'surpriseSeverity',
    'headline',
    'whyMissed',
    'winnerHiddenSignals',
    'narrativeAnalysis',
    'patternTag',
    'ruleTitle',
    'missedReasonSummary',
    'futureGuidance',
    'adjustments',
    'confidence',
  ],
};

function sanitizeAiLearningAdjustments(raw: unknown) {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const c = (v: unknown) => Number(clampNum(v, 0, 5, 0).toFixed(2));
  return {
    lightweightHandicapBoost: c(obj.lightweightHandicapBoost),
    classDropReboundBoost: c(obj.classDropReboundBoost),
    equipmentChangeBoost: c(obj.equipmentChangeBoost),
    hiddenCloseEffortBoost: c(obj.hiddenCloseEffortBoost),
    closerPaceCollapseBoost: c(obj.closerPaceCollapseBoost),
    sparseHistoryFloorBoost: c(obj.sparseHistoryFloorBoost),
  };
}

function recomputeServerAiAdjustments(rules: Array<Record<string, unknown>>) {
  const keys = [
    'lightweightHandicapBoost',
    'classDropReboundBoost',
    'equipmentChangeBoost',
    'hiddenCloseEffortBoost',
    'closerPaceCollapseBoost',
    'sparseHistoryFloorBoost',
  ] as const;
  const out: Record<string, number> = {
    lightweightHandicapBoost: 0,
    classDropReboundBoost: 0,
    equipmentChangeBoost: 0,
    hiddenCloseEffortBoost: 0,
    closerPaceCollapseBoost: 0,
    sparseHistoryFloorBoost: 0,
  };
  const sorted = [...rules]
    .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0))
    .slice(0, 24);
  for (const key of keys) {
    let wSum = 0;
    let wTot = 0;
    let peak = 0;
    sorted.forEach((rule, idx) => {
      const adj = (rule.adjustments || {}) as Record<string, unknown>;
      const val = clampNum(adj[key], 0, 5, 0);
      if (val <= 0) return;
      const recency = Math.pow(0.88, idx);
      const conf = clampNum(rule.confidence, 0.35, 1, 0.75);
      const predRank = sanitizeNum(rule.predictedRank, 5);
      const sevMult = predRank >= 6 ? 1.25 : predRank >= 4 ? 1.08 : 0.85;
      const w = recency * conf * sevMult;
      wSum += val * w;
      wTot += w;
      if (val > peak) peak = val;
    });
    if (wTot > 0) {
      const supportBoost = Math.min(
        0.65,
        (sorted.filter((r) => clampNum((r.adjustments as Record<string, unknown>)?.[key], 0, 5, 0) >= 1.2).length - 1) * 0.18
      );
      out[key] = Number(clampNum(Math.min(peak, (wSum / wTot) * 0.85 + Math.max(0, supportBoost)), 0, 5, 0).toFixed(2));
    }
  }
  return out;
}

function buildPostRaceAutopsyPrompt(payload: {
  hippodromeName: string;
  city: string;
  raceDate: string;
  raceNumber: number;
  raceTime: string;
  distance: string;
  surfaceLabel: string;
  raceType: string;
  groupInfo: string;
  paceScenario: string;
  fieldAvgWeight: number;
  fieldAvgHp: number;
  winner: Record<string, unknown>;
  deterministicFindings: string[];
  runnersSnapshot: Array<Record<string, unknown>>;
}): string {
  const runnerLines = payload.runnersSnapshot
    .map(
      (r) =>
        `- Resmi:${r.officialRank ? `${r.officialRank}.` : '-'} | #${r.startNumber} ${r.name} (${r.age}) | Kilo:${r.weight}(ef:${r.effectiveWeight}) | HP:${r.handicap} | Takı:${r.equipment || '-'} | Jokey:${r.jockey} | SON20:${r.son20} | KGS:${r.daysSinceLastRace}g | Son6:${r.lastSix || '-'} | Stil:${r.runningStyle} | Tahmin:${r.predictedRank}.(${r.predictedScore}p) | AGF:%${Number(r.agfPct || 0).toFixed(1)}(${r.agfRank || '-'}.) | Gny:${Number(r.ganyan || 0).toFixed(2)}${r.margin ? ` | Fark:${r.margin}` : ''}`
    )
    .join('\n');

  const w = payload.winner;
  return [
    `Hipodrom: ${payload.hippodromeName} (${payload.city}) | Tarih: ${payload.raceDate}`,
    `Koşu: ${payload.raceNumber}. Koşu · ${payload.raceTime} · ${payload.distance} ${payload.surfaceLabel} · ${payload.raceType} ${payload.groupInfo}`,
    `Tempo: ${payload.paceScenario || 'Bilinmiyor'} | Grup Ort. Siklet: ${payload.fieldAvgWeight} kg | Grup Ort. HP: ${payload.fieldAvgHp}`,
    '',
    `KAZANAN SAFKAN: #${w.startNumber} ${w.name} (${w.age})`,
    `- Bülten Tahmin Sırası: ${w.predictedRank}. Tahmin (${w.predictedScore}p) | Saf Güç Sıra: #${w.fundamentalRank || '-'} (${w.safGucScore || '-'}p)`,
    `- Kilo: ${w.weight} kg (efektif ${w.effectiveWeight} kg) | HP: ${w.handicap} | Takı: ${w.equipment || '-'} | Jokey: ${w.jockey} | Antrenör: ${w.trainer || '-'}`,
    `- Resmi Ganyan: ${Number(w.ganyan || 0).toFixed(2)} | AGF: %${Number(w.agfPct || 0).toFixed(1)} (${w.agfRank || '-'}. AGF) | İdman Sayısı: ${w.gallopCount || 0}`,
    w.pastRacesSummary ? `- Geçmiş Koşular: ${w.pastRacesSummary}` : '',
    '',
    'Ön Kantitatif Tespitler:',
    ...payload.deterministicFindings.map((f) => `- ${f}`),
    '',
    'Koşunun Resmi Sonuç & Model Karşılaştırma Tablosu:',
    runnerLines,
    '',
    'GÖREVİN:',
    '1) Kazanan safkanın neden bülten tahmininde alt sıralarda kaldığını (ör. Handikap hafif siklet telafisinin düşük HP puanıyla ezilmesi, takı değişikliği, gelişen genç safkan verisinin dar olması, ağır kilolu favorilerin kırılması, tempo senaryosu vb.) teknik ve saha gerçeğiyle açıkla.',
    '2) Gelecek yarışlarda aynı tip sürprizleri YAKALAYABİLMEK için KESİNLİKLE AGF/Ganyan oranına dayanmayan somut bir öğrenme kuralı ve 0..5 arası ayar katsayıları (adjustments) üret. İlgili olmayan ayarları 0 bırak, gerçek kök nedene odaklanan 1-3 ayarı 1.5..4.5 bandında dengeli belirle.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildCalibrationSyncPrompt(
  payload: CalibrationSyncRequestBody,
  externalResearch?: { summaryText: string; sources: Array<{ title: string; url: string }> }
): string {
  const factorLines = payload.factorStats
    .map(
      (f) =>
        `  - ${f.label} (${f.key}): Önce=%${f.previousWeight} -> Kantitatif=%${f.calibratedWeight} | İlk-3 Ayrışma:+%${f.winnerEdge.toFixed(1)} | Lider İlk-3:%${f.top3HitRatePct.toFixed(1)}`
    )
    .join('\n');
  const traitLines = payload.winningTraits
    .map(
      (t) =>
        `  - ${t.label}: İlk-4 %${t.top4RatePct.toFixed(1)} vs Diğer %${t.restRatePct.toFixed(1)} (Fark +%${t.edgePct.toFixed(1)})`
    )
    .join('\n');
  const failureLines = payload.failureReasons
    .map((r) => `  - ${r.title}: ${r.count} koşu (%${r.sharePct.toFixed(1)}) — ${r.explanation}`)
    .join('\n');
  const deepLines =
    payload.deepContextLines && payload.deepContextLines.length > 0
      ? payload.deepContextLines.map((l) => `  - ${l}`).join('\n')
      : '  (Ek hipodrom/pist/ara sinyali yok)';

  const externalBlock =
    externalResearch && externalResearch.summaryText.trim()
      ? [
          ``,
          `Dış Kaynak İstihbaratı (Canlı Web Araştırması — ${externalResearch.sources.length} doğrulanmış kaynak):`,
          externalResearch.summaryText.trim(),
        ].join('\n')
      : '';

  return [
    `Son ${payload.daysAnalyzed} yarış günü (${payload.totalRacesAnalyzed} tamamlanmış koşu) Walk-Forward kalibrasyon verileri ve derin yarış istihbaratı aşağıdadır:`,
    ``,
    `Mevcut Ayarlar -> Kantitatif Walk-Forward Önerisi:`,
    `- Çekirdek Ağırlıklar (Toplam 100): AGF=${payload.currentSettings.agfWeight}->${payload.quantSettings.agfWeight}, Form/Yakın=${payload.currentSettings.formCloseWeight}->${payload.quantSettings.formCloseWeight}, Ara/Hedef=${payload.currentSettings.layoffTargetWeight}->${payload.quantSettings.layoffTargetWeight}, Derece/Galop=${payload.currentSettings.speedGalopWeight}->${payload.quantSettings.speedGalopWeight}, HP/Kilo/Şehir=${payload.currentSettings.handicapCityWeight}->${payload.quantSettings.handicapCityWeight}, Pist/Jokey=${payload.currentSettings.synergyWeight}->${payload.quantSettings.synergyWeight}`,
    `- Hassas Ayarlar: Softmax T=${payload.currentSettings.softmaxTemperature}->${payload.quantSettings.softmaxTemperature}, AGF Tavan=${payload.currentSettings.agfCeilingPct}%, Sürpriz=${payload.currentSettings.surpriseSensitivity}, Koşu Görme=${payload.currentSettings.kosuGormeSensitivity}, Galop=${payload.currentSettings.gallopSharpnessWeight}, Şart/Zemin=${payload.currentSettings.conditionFitSensitivity}, Şişkin Favori Freni=${payload.currentSettings.chalkPenaltyStrength}`,
    ``,
    `Metrikler (Önce -> Kantitatif vs AGF Piyasa):`,
    `- 1. Aday Kazanma: %${payload.beforeMetrics.top1WinRatePct} -> %${payload.quantMetrics.top1WinRatePct} (AGF: %${payload.marketMetrics.top1WinRatePct})`,
    `- 1. Aday İlk-3: %${payload.beforeMetrics.top1PlaceRatePct} -> %${payload.quantMetrics.top1PlaceRatePct} (AGF: %${payload.marketMetrics.top1PlaceRatePct})`,
    `- İlk-4 İçinde İlk-3 Kapsama: %${payload.beforeMetrics.top3CoveragePct} -> %${payload.quantMetrics.top3CoveragePct} (AGF: %${payload.marketMetrics.top3CoveragePct})`,
    `- Log Loss: ${payload.beforeMetrics.logLoss.toFixed(3)} -> ${payload.quantMetrics.logLoss.toFixed(3)} (AGF: ${payload.marketMetrics.logLoss.toFixed(3)}) | ECE: %${payload.quantMetrics.ecePct.toFixed(2)} | PSI Drift: ${payload.psiDriftScore.toFixed(3)}`,
    `- Sürpriz Kazanan Oranı: %${payload.upsetRatePct.toFixed(1)} | Sürpriz İlk-4 Yakalama: %${payload.upsetTop4HitRatePct.toFixed(1)}`,
    ``,
    `Faktör Ayrışma İstatistikleri:\n${factorLines || '  (Veri yok)'}`,
    ``,
    `İlk-4 Kazanan DNA Özellikleri:\n${traitLines || '  (Veri yok)'}`,
    ``,
    `1. Aday Sapma Kök Nedenleri:\n${failureLines || '  (Sapma kaydı yok)'}`,
    ``,
    `Hipodrom, Pist/Mesafe, Kulvar, Siklet & Bot Öğrenim İstatistikleri:\n${deepLines}`,
    externalBlock,
    ``,
    `Bugünkü Aktif Bülten Özeti: ${payload.activeBulletinSummary || 'Standart program'}`,
    ``,
    `Görev (Yapay Zeka Gücü + Dış Kaynak Doğrulaması + Usta Yarışçı Sezgisi):`,
    `1) Tüm bu geçmiş veri, yerli/yabancı ayrımı, kulvar/kilo/idman istatistikleri, sapma nedenleri ve dış kaynak bulgularını GanyanBot uzmanlığı ile okuyup 6 çekirdek ağırlığı (sınırlar: agf 6-24, formClose 14-32, layoffTarget 8-22, speedGalop 12-30, handicapCity 12-30, synergy 8-22; toplam=100) ve 6 hassas kalibrasyon ayarını (agfCeilingPct 8-26, surpriseSensitivity 40-95, kosuGormeSensitivity 45-95, gallopSharpnessWeight 45-95, conditionFitSensitivity 45-95, chalkPenaltyStrength 35-90, softmaxTemperature 0.70-1.25) ince ayarla.`,
    `2) Yüksek AGF favorilerinin şiştiği, 1+ ay ara sonrası koşu görüp açılan/kendi jokeyinin idman yaptığı/HP-kilo verimi yüksek düşük AGF atların kazandığı sapmalara göre denge kur; ancak LogLoss kalibrasyonunu bozacak uç değerlere kaçma.`,
    `3) 'humanIntuitionNotes' alanına tecrübeli bir handicapper gibi 3-4 net saha sezgi maddesi, 'externalInsights' alanına ise yalnızca dış kaynaklardan doğrulanabilen 2-4 somut pist/hava/hipodrom bulgusu yaz (dış kaynak yoksa boş dizi bırak).`,
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

interface GeminiErrorInfo {
  statusCode: number;
  transient: boolean;
  userMessage: string;
}

function classifyGeminiError(err: unknown): GeminiErrorInfo {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const upper = rawMessage.toUpperCase();
  const explicitStatus = Number((err as { status?: number; code?: number })?.status || (err as { code?: number })?.code || 0);

  if (
    explicitStatus === 401 ||
    explicitStatus === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    (upper.includes('API_KEY') && !upper.includes('503'))
  ) {
    return {
      statusCode: 403,
      transient: false,
      userMessage:
        'Gemini API anahtarı doğrulanamadı. GanyanBot sekmesinden geçerli kişisel anahtarınızı kontrol edin.',
    };
  }

  if (explicitStatus === 400 || upper.includes('INVALID_ARGUMENT')) {
    return {
      statusCode: 400,
      transient: false,
      userMessage: 'GanyanBot analiz isteği geçersiz parametre nedeniyle işlenemedi.',
    };
  }

  if (explicitStatus === 429 || upper.includes('429') || upper.includes('RESOURCE_EXHAUSTED')) {
    return {
      statusCode: 429,
      transient: true,
      userMessage:
        'Gemini kullanım kotası geçici olarak doldu (429). Kısa bir süre bekleyip tekrar deneyin veya kendi ücretsiz API anahtarınızı bağlayın.',
    };
  }

  if (
    explicitStatus === 503 ||
    explicitStatus === 504 ||
    explicitStatus === 500 ||
    upper.includes('503') ||
    upper.includes('504') ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('HIGH DEMAND') ||
    upper.includes('OVERLOADED') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ECONNRESET') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('FETCH FAILED')
  ) {
    return {
      statusCode: 503,
      transient: true,
      userMessage:
        'Gemini yapay zeka sunucularında geçici yoğunluk var (503). Otomatik yeniden deneme ve yedek model denendi; lütfen 15–30 saniye sonra tekrar deneyin.',
    };
  }

  return {
    statusCode: 500,
    transient: false,
    userMessage: 'GanyanBot analiz servisi şu an yanıt üretemedi. Lütfen tekrar deneyin.',
  };
}

function extractJsonText(raw: string): string {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstObj = trimmed.indexOf('{');
  const lastObj = trimmed.lastIndexOf('}');
  if (firstObj >= 0 && lastObj > firstObj) {
    return trimmed.slice(firstObj, lastObj + 1);
  }
  return trimmed;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateGeminiWithResilience(params: {
  apiKey: string;
  prompt: string;
  systemInstruction: string;
  responseSchema: unknown;
  preferredThinkingLevel: ThinkingLevel;
}): Promise<{ text: string; model: string }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const modelPlan: Array<{
    model: string;
    thinkingLevel: ThinkingLevel;
    attempts: number;
  }> = [
    {
      model: 'gemini-4-hydrogen',
      thinkingLevel: params.preferredThinkingLevel,
      attempts: 3,
    },
    {
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      attempts: 2,
    },
  ];

  let lastClassified: GeminiErrorInfo = {
    statusCode: 503,
    transient: true,
    userMessage:
      'Gemini yapay zeka sunucularında geçici yoğunluk var (503). Lütfen kısa süre sonra tekrar deneyin.',
  };

  for (const step of modelPlan) {
    for (let attempt = 1; attempt <= step.attempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: step.model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            thinkingConfig: { thinkingLevel: step.thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
          },
        });
        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          lastClassified = {
            statusCode: 502,
            transient: true,
            userMessage: 'GanyanBot boş yanıt döndürdü; lütfen tekrar deneyin.',
          };
          if (attempt < step.attempts) {
            await sleepMs(600 * attempt);
            continue;
          }
          break;
        }
        return { text: rawText, model: step.model };
      } catch (err: unknown) {
        const classified = classifyGeminiError(err);
        lastClassified = classified;
        if (!classified.transient) {
          const fatalErr = new Error(classified.userMessage) as Error & { statusCode?: number };
          fatalErr.statusCode = classified.statusCode;
          throw fatalErr;
        }
        if (attempt < step.attempts) {
          const jitter = Math.floor(Math.random() * 250);
          await sleepMs(700 * Math.pow(2, attempt - 1) + jitter);
        }
      }
    }
  }

  const exhaustedErr = new Error(lastClassified.userMessage) as Error & { statusCode?: number };
  exhaustedErr.statusCode = lastClassified.statusCode;
  throw exhaustedErr;
}

async function researchExternalRacingInsightsWithSearch(
  apiKey: string,
  payload: CalibrationSyncRequestBody
): Promise<{ summaryText: string; sources: Array<{ title: string; url: string }> }> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const bulletinHint = payload.activeBulletinSummary || 'TJK Türkiye ve yurt dışı at yarışı bülteni';
  const searchPrompt = [
    `Bugünkü bülten hipodromları: ${bulletinHint}.`,
    `Son ${payload.daysAnalyzed} günde öne çıkan kalibrasyon bulguları: ${(payload.deepContextLines || []).slice(0, 5).join(' | ')}`,
    ``,
    `Güncel web kaynaklarını (TJK resmi bülten/pist/hava durumu, Racing Post, Equibase, yerel yarış istatistik analizleri) araştırarak şu başlıklarda doğrulanmış kısa özet çıkar:`,
    `1) Aktif hipodromların pist zemini (kum/sentetik/çim), güncel hava durumu veya pist ağırlaşması / iç-dış kulvar eğilimi,`,
    `2) Yabancı koşular dahil pist-kulvar-sprint istatistikleri veya dikkate değer saha faktörleri.`,
    `Sadece gerçekten doğrulanabilen somut maddeleri 3-4 kısa Türkçe madde halinde özetle. Uydurma veri ekleme.`,
  ].join('\n');

  try {
    const interactionPromise = ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: searchPrompt,
      tools: [{ type: 'google_search' }],
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
    });

    const timeoutPromise = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), 12_000);
    });

    const interaction = await Promise.race([interactionPromise, timeoutPromise]);
    if (!interaction) {
      return { summaryText: '', sources: [] };
    }

    const summaryText = sanitizeShortText(interaction.output_text || '', 1200);
    const seenUrls = new Set<string>();
    const sources: Array<{ title: string; url: string }> = [];

    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && /^https?:\/\//i.test(ann.url)) {
                const cleanUrl = ann.url.trim();
                if (!seenUrls.has(cleanUrl)) {
                  seenUrls.add(cleanUrl);
                  let fallbackTitle = cleanUrl;
                  try {
                    fallbackTitle = new URL(cleanUrl).hostname.replace(/^www\./i, '');
                  } catch {
                    fallbackTitle = cleanUrl.slice(0, 60);
                  }
                  sources.push({
                    title: sanitizeShortText(ann.title || fallbackTitle, 90) || fallbackTitle,
                    url: cleanUrl,
                  });
                  if (sources.length >= 6) break;
                }
              }
            }
          }
          if (sources.length >= 6) break;
        }
      }
      if (sources.length >= 6) break;
    }

    return { summaryText, sources };
  } catch {
    return { summaryText: '', sources: [] };
  }
}

const serverDefaultGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
const serverTtsAi = serverDefaultGeminiKey
  ? new GoogleGenAI({
      apiKey: serverDefaultGeminiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;
const customTtsClients = new Map<string, GoogleGenAI>();

function getTtsAiClient(apiKey: string): GoogleGenAI {
  if (serverTtsAi && apiKey === serverDefaultGeminiKey) {
    return serverTtsAi;
  }
  let cached = customTtsClients.get(apiKey);
  if (!cached) {
    if (customTtsClients.size > 32) {
      customTtsClients.clear();
    }
    cached = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    customTtsClients.set(apiKey, cached);
  }
  return cached;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(compression());
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
  });
  app.use('/api', apiSecurityMiddleware);
  app.use(express.json({ limit: '2mb' }));
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && typeof err === 'object' && ('status' in err || 'type' in err)) {
        const status = Number((err as { status?: number }).status || 400);
        res.status(status >= 400 && status < 600 ? status : 400).json({
          success: false,
          error:
            status === 413
              ? 'Gönderilen yarış verisi boyutu sınırı aşıyor (maksimum 2 MB).'
              : 'Geçersiz JSON istek gövdesi gönderildi.',
        });
        return;
      }
      next(err);
    }
  );

  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send('User-agent: *\nDisallow: /api/\nDisallow: /api\n');
  });

  const sharedBotCache = new Map<string, Record<string, unknown>>();
  try {
    const rawBotStore = await fs.readFile(SHARED_GANYANBOT_PATH, 'utf8');
    const parsedBotStore = JSON.parse(rawBotStore) as Record<string, unknown>;
    if (parsedBotStore && typeof parsedBotStore === 'object') {
      Object.entries(parsedBotStore).forEach(([k, v]) => {
        if (/^[a-zA-Z0-9_-]{4,128}$/.test(k) && v && typeof v === 'object') {
          sharedBotCache.set(k, v as Record<string, unknown>);
        }
      });
    }
  } catch {
    // No shared GanyanBot store yet
  }

  const persistSharedBotCacheToDisk = async () => {
    try {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      const sorted = Array.from(sharedBotCache.entries())
        .filter(([k, v]) => {
          const d = typeof v?.dateStr === 'string' && /^20\d{6}$/.test(v.dateStr)
            ? v.dateStr
            : /^20\d{6}/.test(k)
              ? k.slice(0, 8)
              : '';
          return !d || d >= cutoffYmd;
        })
        .sort((a, b) => Number(b[1]?.generatedAt || 0) - Number(a[1]?.generatedAt || 0))
        .slice(0, 2500);
      sharedBotCache.clear();
      sorted.forEach(([k, v]) => sharedBotCache.set(k, v));
      await fs.writeFile(
        SHARED_GANYANBOT_PATH,
        JSON.stringify(Object.fromEntries(sorted)),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // Non-fatal disk persistence warning
    }
  };

  // --- Shared 365-Day Winning Coupons Store ---
  const sharedWinningCoupons = new Map<string, Record<string, unknown>>();
  try {
    const rawWcStore = await fs.readFile(SHARED_WINNING_COUPONS_PATH, 'utf8');
    const parsedWc = JSON.parse(rawWcStore) as Record<string, unknown>;
    if (parsedWc && typeof parsedWc === 'object') {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      const effectiveMin = cutoffYmd > MIN_WINNING_COUPON_DATE ? cutoffYmd : MIN_WINNING_COUPON_DATE;
      Object.entries(parsedWc).forEach(([k, v]) => {
        if (
          /^[a-zA-Z0-9_-]{4,128}$/.test(k) &&
          v &&
          typeof v === 'object' &&
          typeof (v as Record<string, unknown>).dateStr === 'string' &&
          ((v as Record<string, unknown>).dateStr as string) >= effectiveMin
        ) {
          sharedWinningCoupons.set(k, v as Record<string, unknown>);
        }
      });
    }
  } catch {
    // No shared winning coupons store yet
  }

  const persistWinningCouponsToDisk = async () => {
    try {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      const effectiveMin = cutoffYmd > MIN_WINNING_COUPON_DATE ? cutoffYmd : MIN_WINNING_COUPON_DATE;
      const sorted = Array.from(sharedWinningCoupons.entries())
        .filter(([, v]) => typeof v?.dateStr === 'string' && (v.dateStr as string) >= effectiveMin)
        .sort((a, b) => {
          const da = String(a[1]?.dateStr || '');
          const db = String(b[1]?.dateStr || '');
          if (db !== da) return db.localeCompare(da);
          return Number(b[1]?.createdAtMs || 0) - Number(a[1]?.createdAtMs || 0);
        })
        .slice(0, 2000);
      sharedWinningCoupons.clear();
      sorted.forEach(([k, v]) => sharedWinningCoupons.set(k, v));
      await fs.writeFile(
        SHARED_WINNING_COUPONS_PATH,
        JSON.stringify(Object.fromEntries(sorted)),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // Non-fatal disk persistence warning
    }
  };

  const sanitizeWinningCouponRecord = (raw: unknown): Record<string, unknown> | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const rawId = typeof obj.couponId === 'string' ? obj.couponId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : '';
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(rawId)) return null;
    const dateStr = typeof obj.dateStr === 'string' ? obj.dateStr.trim() : '';
    if (!/^20\d{6}$/.test(dateStr) || dateStr < MIN_WINNING_COUPON_DATE) return null;
    const allowedTpl = new Set(['ekonomik', 'genis', 'riskli', 'bot_ekonomik', 'bot_genis']);
    const templateId = typeof obj.templateId === 'string' && allowedTpl.has(obj.templateId) ? obj.templateId : '';
    if (!templateId) return null;
    const win = obj.window === 'second' ? 'second' : obj.window === 'first' ? 'first' : '';
    if (!win) return null;
    const rawLegs = Array.isArray(obj.legs) ? obj.legs : [];
    if (rawLegs.length !== 6) return null;

    const legs = rawLegs.map((l, idx) => {
      const leg = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
      const rawPicks = Array.isArray(leg.picks) ? leg.picks.slice(0, 14) : [];
      return {
        legIndex: Math.max(1, Math.min(6, Math.round(sanitizeNum(leg.legIndex, idx + 1)))),
        raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(leg.raceNumber, idx + 1)))),
        raceTime: sanitizeShortText(leg.raceTime, 16) || '00:00',
        distance: sanitizeShortText(leg.distance, 24) || '-',
        surfaceLabel: sanitizeShortText(leg.surfaceLabel, 32) || '-',
        isBanko: Boolean(leg.isBanko),
        winnerStartNumber: sanitizeShortText(leg.winnerStartNumber, 8) || '-',
        winnerName: sanitizeShortText(leg.winnerName, 60) || '-',
        winnerGanyan: Number(clampNum(leg.winnerGanyan, 0, 9999, 0).toFixed(2)),
        picks: rawPicks.map((pk) => {
          const p = (pk && typeof pk === 'object' ? pk : {}) as Record<string, unknown>;
          return {
            startNumber: sanitizeShortText(p.startNumber, 8) || '-',
            name: sanitizeShortText(p.name, 60) || '-',
            role: sanitizeShortText(p.role, 24) || 'Aday',
            isWinner: Boolean(p.isWinner),
            ...(p.isSecond ? { isSecond: true } : {}),
          };
        }),
      };
    });

    const payoutTl =
      typeof obj.payoutTl === 'number' && Number.isFinite(obj.payoutTl) && obj.payoutTl > 0
        ? Math.round(obj.payoutTl * 100) / 100
        : null;

    return {
      couponId: rawId,
      ownerId: sanitizeShortText(obj.ownerId, 128) || 'shared',
      dateStr,
      dateFormatted: sanitizeShortText(obj.dateFormatted, 16) || `${dateStr.slice(6, 8)}.${dateStr.slice(4, 6)}.${dateStr.slice(0, 4)}`,
      hippodromeKey: sanitizeShortText(obj.hippodromeKey, 64) || 'hippo',
      hippodromeName: sanitizeShortText(obj.hippodromeName, 100) || 'Hipodrom',
      city: sanitizeShortText(obj.city, 80) || 'Şehir',
      window: win,
      windowLabel: sanitizeShortText(obj.windowLabel, 80) || 'Altılı Ganyan',
      templateId,
      sourceLabel: obj.sourceLabel === 'GanyanBot AI' || templateId.startsWith('bot_') ? 'GanyanBot AI' : 'GanyanRadar',
      templateTitle: sanitizeShortText(obj.templateTitle, 60) || 'Altılı Kupon',
      styleTag: sanitizeShortText(obj.styleTag, 40) || '6/6',
      combinationCount: Math.max(1, Math.min(50000, Math.round(sanitizeNum(obj.combinationCount, 1)))),
      unitPrice: Number(clampNum(obj.unitPrice, 0.1, 1000, 1.25).toFixed(2)),
      totalCostTl: Number(clampNum(obj.totalCostTl, 0, 5000000, 0).toFixed(2)),
      payoutTl,
      payoutLabel: sanitizeShortText(obj.payoutLabel, 80) || 'Resmi İkramiye Bekleniyor',
      legs,
      createdAtMs:
        typeof obj.createdAtMs === 'number' && Number.isFinite(obj.createdAtMs) && obj.createdAtMs > 0
          ? obj.createdAtMs
          : Date.now(),
    };
  };

  // --- Shared 365-Day Prediction & Result History Store ---
  const sharedPredictionHistory = new Map<string, Record<string, unknown>>();
  try {
    const rawHistStore = await fs.readFile(SHARED_PREDICTION_HISTORY_PATH, 'utf8');
    const parsedHist = JSON.parse(rawHistStore) as Record<string, unknown>;
    if (parsedHist && typeof parsedHist === 'object') {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      Object.entries(parsedHist).forEach(([k, v]) => {
        if (
          /^[a-zA-Z0-9_-]{4,128}$/.test(k) &&
          v &&
          typeof v === 'object' &&
          typeof (v as Record<string, unknown>).raceDate === 'string' &&
          ((v as Record<string, unknown>).raceDate as string) >= cutoffYmd
        ) {
          sharedPredictionHistory.set(k, v as Record<string, unknown>);
        }
      });
    }
  } catch {
    // No shared prediction history store yet
  }

  const persistPredictionHistoryToDisk = async () => {
    try {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      const sorted = Array.from(sharedPredictionHistory.entries())
        .filter(([, v]) => typeof v?.raceDate === 'string' && (v.raceDate as string) >= cutoffYmd)
        .sort((a, b) => {
          const da = String(a[1]?.raceDate || '');
          const db = String(b[1]?.raceDate || '');
          if (db !== da) return db.localeCompare(da);
          return Number(a[1]?.raceNumber || 0) - Number(b[1]?.raceNumber || 0);
        })
        .slice(0, 8000);
      sharedPredictionHistory.clear();
      sorted.forEach(([k, v]) => sharedPredictionHistory.set(k, v));
      await fs.writeFile(
        SHARED_PREDICTION_HISTORY_PATH,
        JSON.stringify(Object.fromEntries(sorted)),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // Non-fatal disk persistence warning
    }
  };

  const sanitizeArchivedRaceRecord = (raw: unknown): Record<string, unknown> | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const archiveId = typeof obj.archiveId === 'string' ? obj.archiveId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : '';
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(archiveId)) return null;
    const raceDate = typeof obj.raceDate === 'string' ? obj.raceDate.trim() : '';
    if (!/^20\d{6}$/.test(raceDate)) return null;
    const top4Raw = Array.isArray(obj.top4Predictions) ? obj.top4Predictions.slice(0, 4) : [];
    const offRaw = Array.isArray(obj.officialTop6) ? obj.officialTop6.slice(0, 6) : [];
    const sRaw = (obj.settingsSnapshot && typeof obj.settingsSnapshot === 'object'
      ? obj.settingsSnapshot
      : {}) as Record<string, unknown>;

    return {
      archiveId,
      ownerId: sanitizeShortText(obj.ownerId, 128) || 'shared',
      raceDate,
      raceDateFormatted:
        sanitizeShortText(obj.raceDateFormatted, 16) ||
        `${raceDate.slice(6, 8)}.${raceDate.slice(4, 6)}.${raceDate.slice(0, 4)}`,
      hippodromeKey: sanitizeShortText(obj.hippodromeKey, 64) || 'hippo',
      hippodromeName: sanitizeShortText(obj.hippodromeName, 100) || 'Hipodrom',
      city: sanitizeShortText(obj.city, 80) || 'Şehir',
      raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(obj.raceNumber, 1)))),
      raceTime: sanitizeShortText(obj.raceTime, 16) || '00:00',
      distanceMeters: Math.max(400, Math.min(5000, Math.round(sanitizeNum(obj.distanceMeters, 1400)))),
      surface: sanitizeShortText(obj.surface, 40) || 'Kum',
      isYesterdayOrPast: Boolean(obj.isYesterdayOrPast),
      hasOfficialResults: Boolean(obj.hasOfficialResults),
      top1WinHit: Boolean(obj.top1WinHit),
      top1PlaceHit: Boolean(obj.top1PlaceHit),
      top3InTop4Count: Math.max(0, Math.min(3, Math.round(sanitizeNum(obj.top3InTop4Count, 0)))),
      top4Predictions: top4Raw.map((p, idx) => {
        const pp = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
        return {
          rank: Math.max(1, Math.min(4, Math.round(sanitizeNum(pp.rank, idx + 1)))),
          horseId: sanitizeShortText(pp.horseId, 64) || `h_${idx}`,
          startNumber: sanitizeShortText(pp.startNumber, 8) || String(idx + 1),
          name: sanitizeShortText(pp.name, 60) || 'İsimsiz',
          jockey: sanitizeShortText(pp.jockey, 60) || 'Belirsiz',
          score: Math.round(sanitizeNum(pp.score, 0)),
          agfPct: Number(clampNum(pp.agfPct, 0, 100, 0).toFixed(1)),
          agfRank: Math.round(clampNum(pp.agfRank, 0, 30, 0)),
          runningStyle: sanitizeShortText(pp.runningStyle, 24) || 'Takipçi',
          officialRank: typeof pp.officialRank === 'number' && pp.officialRank > 0 ? pp.officialRank : null,
        };
      }),
      officialTop6: offRaw.map((o, idx) => {
        const oo = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
        return {
          rank: Math.max(1, Math.min(25, Math.round(sanitizeNum(oo.rank, idx + 1)))),
          horseId: sanitizeShortText(oo.horseId, 64) || '0',
          startNumber: sanitizeShortText(oo.startNumber, 8) || '0',
          name: sanitizeShortText(oo.name, 60) || 'İsimsiz',
          jockey: sanitizeShortText(oo.jockey, 60) || 'Belirsiz',
          time: sanitizeShortText(oo.time, 24) || '-',
          margin: sanitizeShortText(oo.margin, 40) || '-',
          ganyan: Number(clampNum(oo.ganyan, 0, 9999, 0).toFixed(2)),
          agfPct: Number(clampNum(oo.agfPct, 0, 100, 0).toFixed(1)),
          agfRank: Math.round(clampNum(oo.agfRank, 0, 30, 0)),
          lateBreak: sanitizeShortText(oo.lateBreak, 32) || '',
          appPredRank: typeof oo.appPredRank === 'number' ? oo.appPredRank : null,
          appScore: typeof oo.appScore === 'number' ? oo.appScore : null,
        };
      }),
      settingsSnapshot: {
        agfWeight: Math.round(clampNum(sRaw.agfWeight, 0, 100, 18)),
        formCloseWeight: Math.round(clampNum(sRaw.formCloseWeight, 0, 100, 22)),
        layoffTargetWeight: Math.round(clampNum(sRaw.layoffTargetWeight, 0, 100, 12)),
        speedGalopWeight: Math.round(clampNum(sRaw.speedGalopWeight, 0, 100, 18)),
        handicapCityWeight: Math.round(clampNum(sRaw.handicapCityWeight, 0, 100, 18)),
        synergyWeight: Math.round(clampNum(sRaw.synergyWeight, 0, 100, 12)),
        simulationLuckPct: Math.round(clampNum(sRaw.simulationLuckPct, 0, 30, 20)),
      },
      createdAtMs: typeof obj.createdAtMs === 'number' && obj.createdAtMs > 0 ? obj.createdAtMs : Date.now(),
      updatedAtMs: typeof obj.updatedAtMs === 'number' && obj.updatedAtMs > 0 ? obj.updatedAtMs : Date.now(),
    };
  };

  const mergeServerArchiveRecords = (
    existing: Record<string, unknown> | undefined,
    incoming: Record<string, unknown>
  ): Record<string, unknown> => {
    if (!existing) return incoming;
    if (existing.hasOfficialResults && !incoming.hasOfficialResults) return existing;
    const existingTop4 = Array.isArray(existing.top4Predictions) ? existing.top4Predictions : [];
    const incomingOff = Array.isArray(incoming.officialTop6) ? incoming.officialTop6 : [];
    if (existingTop4.length > 0 && incoming.hasOfficialResults) {
      const offByHorse = new Map<string, Record<string, unknown>>();
      const offByNo = new Map<string, Record<string, unknown>>();
      incomingOff.forEach((o) => {
        const oo = o as Record<string, unknown>;
        if (typeof oo.horseId === 'string' && oo.horseId) offByHorse.set(oo.horseId, oo);
        if (typeof oo.startNumber === 'string' && oo.startNumber) offByNo.set(oo.startNumber, oo);
      });
      const mergedTop4: Array<Record<string, unknown>> = existingTop4.map((p) => {
        const pp = p as Record<string, unknown>;
        const off = offByHorse.get(String(pp.horseId || '')) || offByNo.get(String(pp.startNumber || ''));
        return {
          ...pp,
          officialRank: off ? Number(off.rank || 0) || null : pp.officialRank ?? null,
        };
      });
      const predByHorse = new Map<string, Record<string, unknown>>();
      const predByNo = new Map<string, Record<string, unknown>>();
      mergedTop4.forEach((p) => {
        predByHorse.set(String(p.horseId || ''), p);
        predByNo.set(String(p.startNumber || ''), p);
      });
      const mergedOff: Array<Record<string, unknown>> = incomingOff.map((o) => {
        const oo = o as Record<string, unknown>;
        const pred = predByHorse.get(String(oo.horseId || '')) || predByNo.get(String(oo.startNumber || ''));
        return {
          ...oo,
          appPredRank: pred ? Number(pred.rank || 0) || null : null,
          appScore: pred ? Number(pred.score || 0) : null,
        };
      });
      const top1Rank = mergedTop4[0]?.officialRank ?? null;
      const top4Ids = new Set(mergedTop4.map((p) => String(p.horseId || '')));
      const top4Nos = new Set(mergedTop4.map((p) => String(p.startNumber || '')));
      const top3InTop4Count = Math.min(
        3,
        mergedOff
          .filter((o) => Number(o.rank || 0) >= 1 && Number(o.rank || 0) <= 3)
          .filter((o) => top4Ids.has(String(o.horseId || '')) || top4Nos.has(String(o.startNumber || ''))).length
      );
      return {
        ...incoming,
        top4Predictions: mergedTop4,
        officialTop6: mergedOff,
        top1WinHit: top1Rank === 1,
        top1PlaceHit: top1Rank !== null && Number(top1Rank) >= 1 && Number(top1Rank) <= 3,
        top3InTop4Count,
        settingsSnapshot: existing.settingsSnapshot || incoming.settingsSnapshot,
        createdAtMs: Number(existing.createdAtMs || incoming.createdAtMs || Date.now()),
        updatedAtMs: Date.now(),
      };
    }
    return {
      ...incoming,
      createdAtMs: Number(existing.createdAtMs || incoming.createdAtMs || Date.now()),
      updatedAtMs: Date.now(),
    };
  };

  app.get('/api/winning-coupons', (_req, res) => {
    const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
    const effectiveMin = cutoffYmd > MIN_WINNING_COUPON_DATE ? cutoffYmd : MIN_WINNING_COUPON_DATE;
    const coupons = Array.from(sharedWinningCoupons.values())
      .filter((c) => typeof c?.dateStr === 'string' && (c.dateStr as string) >= effectiveMin)
      .sort((a, b) => {
        const da = String(a.dateStr || '');
        const db = String(b.dateStr || '');
        if (db !== da) return db.localeCompare(da);
        return Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
      });
    res.json({ coupons, retentionDays: HISTORY_RETENTION_DAYS, minDate: effectiveMin });
  });

  app.post('/api/winning-coupons', async (req, res) => {
    const incomingList: unknown[] = Array.isArray(req.body?.coupons)
      ? req.body.coupons
      : req.body?.coupon
        ? [req.body.coupon]
        : [];
    if (incomingList.length === 0) {
      res.status(400).json({ error: 'Geçerli tutan kupon verisi gönderilmedi.' });
      return;
    }
    let changed = false;
    incomingList.slice(0, 60).forEach((item) => {
      const clean = sanitizeWinningCouponRecord(item);
      if (!clean) return;
      const cid = String(clean.couponId);
      const prev = sharedWinningCoupons.get(cid);
      if (!prev) {
        sharedWinningCoupons.set(cid, clean);
        changed = true;
      } else {
        const merged: Record<string, unknown> = {
          ...prev,
          legs: Array.isArray(clean.legs) && clean.legs.length === 6 ? clean.legs : prev.legs,
          payoutTl: clean.payoutTl ?? prev.payoutTl,
          payoutLabel: clean.payoutTl != null ? clean.payoutLabel : prev.payoutLabel,
        };
        if (
          merged.payoutTl !== prev.payoutTl ||
          merged.payoutLabel !== prev.payoutLabel
        ) {
          sharedWinningCoupons.set(cid, merged);
          changed = true;
        }
      }
    });
    if (changed) {
      await persistWinningCouponsToDisk();
    }
    const coupons = Array.from(sharedWinningCoupons.values()).sort((a, b) => {
      const da = String(a.dateStr || '');
      const db = String(b.dateStr || '');
      if (db !== da) return db.localeCompare(da);
      return Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
    });
    res.json({ success: true, coupons });
  });

  app.get('/api/history/predictions', (req, res) => {
    const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
    const dateFilter = typeof req.query.dateStr === 'string' ? req.query.dateStr.trim() : '';
    const records = Array.from(sharedPredictionHistory.values())
      .filter((r) => {
        const rd = typeof r.raceDate === 'string' ? r.raceDate : '';
        if (!rd || rd < cutoffYmd) return false;
        if (dateFilter && /^20\d{6}$/.test(dateFilter) && rd !== dateFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const da = String(a.raceDate || '');
        const db = String(b.raceDate || '');
        if (db !== da) return db.localeCompare(da);
        return Number(a.raceNumber || 0) - Number(b.raceNumber || 0);
      });
    res.json({ records, totalCount: records.length, retentionDays: HISTORY_RETENTION_DAYS });
  });

  app.post('/api/history/predictions', async (req, res) => {
    const incomingList: unknown[] = Array.isArray(req.body?.records) ? req.body.records : [];
    if (incomingList.length === 0) {
      res.status(400).json({ error: 'Arşiv kaydı bulunamadı.' });
      return;
    }
    const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
    let updatedCount = 0;
    incomingList.slice(0, 200).forEach((item) => {
      const clean = sanitizeArchivedRaceRecord(item);
      if (!clean) return;
      if (String(clean.raceDate) < cutoffYmd) return;
      const aid = String(clean.archiveId);
      const prev = sharedPredictionHistory.get(aid);
      const merged = mergeServerArchiveRecords(prev, clean);
      sharedPredictionHistory.set(aid, merged);
      updatedCount += 1;
    });
    if (updatedCount > 0) {
      await persistPredictionHistoryToDisk();
    }
    res.json({ success: true, updatedCount, totalCount: sharedPredictionHistory.size });
  });

  const sanitizeSharedBotCacheKey = (raw: unknown): string => {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    return /^[a-zA-Z0-9_-]{4,128}$/.test(cleaned) ? cleaned : '';
  };

  const sanitizeSharedBotEntry = (
    raw: unknown,
    cacheKey: string
  ): Record<string, unknown> | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const mode = obj.mode === 'altili' || obj.mode === 'race' ? obj.mode : null;
    if (!mode || !obj.result || typeof obj.result !== 'object') return null;
    const dateStr =
      typeof obj.dateStr === 'string' && /^20\d{6}$/.test(obj.dateStr)
        ? obj.dateStr
        : /^20\d{6}/.test(cacheKey)
          ? cacheKey.slice(0, 8)
          : '';
    const generatedAt =
      typeof obj.generatedAt === 'number' && Number.isFinite(obj.generatedAt) && obj.generatedAt > 0
        ? obj.generatedAt
        : Date.now();
    const out: Record<string, unknown> = {
      mode,
      cacheKey,
      dateStr,
      hippoKey: sanitizeShortText(obj.hippoKey, 64),
      hippodromeName: sanitizeShortText(obj.hippodromeName, 100),
      generatedAt,
      usedModel: typeof obj.usedModel === 'string' ? sanitizeShortText(obj.usedModel, 64) : undefined,
      locked: true,
      sourceScope: 'shared',
      result: obj.result,
    };
    if (mode === 'altili') {
      out.windowLabel = sanitizeShortText(obj.windowLabel, 80) || 'Altılı Ganyan';
    } else {
      out.raceNumber = Math.max(1, Math.min(20, Math.round(sanitizeNum(obj.raceNumber, 1))));
    }
    if (obj.configSnapshot && typeof obj.configSnapshot === 'object') {
      out.configSnapshot = obj.configSnapshot;
    }
    return out;
  };

  app.get('/api/ganyanbot/shared', (req, res) => {
    const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
    const dateFilter = typeof req.query.dateStr === 'string' ? req.query.dateStr.trim() : '';
    const entries: Record<string, Record<string, unknown>> = {};
    sharedBotCache.forEach((val, key) => {
      const entryDate =
        typeof val.dateStr === 'string' && /^20\d{6}$/.test(val.dateStr)
          ? val.dateStr
          : /^20\d{6}/.test(key)
            ? key.slice(0, 8)
            : '';
      if (entryDate && entryDate < cutoffYmd) return;
      if (dateFilter && /^20\d{6}$/.test(dateFilter)) {
        if (entryDate && entryDate !== dateFilter && !key.startsWith(`${dateFilter}_`)) return;
      }
      entries[key] = val;
    });
    res.json({ entries });
  });

  app.post('/api/ganyanbot/shared', async (req, res) => {
    const cacheKey = sanitizeSharedBotCacheKey(req.body?.cacheKey);
    if (!cacheKey) {
      res.status(400).json({ error: 'Geçersiz GanyanBot analiz anahtarı.' });
      return;
    }
    const existing = sharedBotCache.get(cacheKey);
    if (existing) {
      res.json({ success: true, locked: true, alreadyLocked: true, entry: existing });
      return;
    }
    const sanitized = sanitizeSharedBotEntry(req.body?.entry, cacheKey);
    if (!sanitized) {
      res.status(400).json({ error: 'Geçersiz GanyanBot tahmin paketi.' });
      return;
    }
    sharedBotCache.set(cacheKey, sanitized);
    await persistSharedBotCacheToDisk();
    res.json({ success: true, locked: true, alreadyLocked: false, entry: sanitized });
  });

  // --- Shared 365-Day 4-Hour Locked Altılı Templates Store ---
  const sanitizeLockedTemplateRecord = (raw: unknown): Record<string, unknown> | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const lockKey = sanitizeSharedBotCacheKey(obj.lockKey);
    const dateStr = typeof obj.dateStr === 'string' ? obj.dateStr.trim() : '';
    const win = obj.window === 'second' ? 'second' : obj.window === 'first' ? 'first' : null;
    if (!lockKey || !/^20\d{6}$/.test(dateStr) || !win) return null;
    const rawTemplates = Array.isArray(obj.templates) ? obj.templates.slice(0, 4) : [];
    if (rawTemplates.length === 0) return null;

    const sanitizeHorsePick = (rawPk: unknown) => {
      const pk = (rawPk && typeof rawPk === 'object' ? rawPk : {}) as Record<string, unknown>;
      const scoreVal = Math.round(clampNum(pk.predictionScore ?? pk.score, 0, 200, 0));
      const roleRaw = sanitizeShortText(pk.role, 24);
      const role =
        roleRaw === 'Tek' || roleRaw === 'Favori' || roleRaw === 'Rakip' || roleRaw === 'Sürpriz'
          ? roleRaw
          : 'Rakip';
      return {
        horseId: sanitizeShortText(pk.horseId, 64),
        startNumber: sanitizeShortText(String(pk.startNumber ?? ''), 10),
        name: sanitizeShortText(pk.name ?? pk.horseName, 60) || '-',
        role,
        predictionScore: scoreVal,
        winProbPct:
          typeof pk.winProbPct === 'number' && Number.isFinite(pk.winProbPct)
            ? clampNum(pk.winProbPct, 0, 100, 0)
            : undefined,
        agfPct:
          typeof pk.agfPct === 'number' && Number.isFinite(pk.agfPct)
            ? clampNum(pk.agfPct, 0, 100, 0)
            : undefined,
      };
    };

    const sanitizeTemplates = rawTemplates
      .map((tpl) => {
        const t = (tpl && typeof tpl === 'object' ? tpl : {}) as Record<string, unknown>;
        const id = t.id === 'ekonomik' || t.id === 'genis' || t.id === 'riskli' ? t.id : null;
        const legs = Array.isArray(t.legs) ? t.legs.slice(0, 6) : [];
        if (!id || legs.length !== 6) return null;
        const cleanLegs = legs.map((lg, idx) => {
          const l = (lg && typeof lg === 'object' ? lg : {}) as Record<string, unknown>;
          const rawHorses = Array.isArray(l.horses)
            ? l.horses
            : Array.isArray(l.picks)
              ? l.picks
              : [];
          const horses = rawHorses.slice(0, 14).map(sanitizeHorsePick);
          const raceNumber = Math.max(1, Math.min(20, Math.round(sanitizeNum(l.raceNumber, idx + 1))));
          const distStr = sanitizeShortText(
            l.distance ?? (typeof l.distanceMeters === 'number' ? `${l.distanceMeters}m` : ''),
            24
          ) || '-';
          return {
            raceIndex: Math.max(0, Math.min(19, Math.round(sanitizeNum(l.raceIndex, idx)))),
            raceNumber,
            raceTime: sanitizeShortText(l.raceTime, 16) || '00:00',
            distance: distStr,
            surfaceLabel: sanitizeShortText(l.surfaceLabel, 32) || '-',
            isBanko: Boolean(l.isBanko || horses.length === 1),
            legNote: sanitizeShortText(l.legNote, 180),
            guidanceTag: sanitizeShortText(l.guidanceTag, 40) || undefined,
            coveragePct:
              typeof l.coveragePct === 'number' && Number.isFinite(l.coveragePct)
                ? clampNum(l.coveragePct, 0, 100, 0)
                : undefined,
            legDifficulty: sanitizeShortText(l.legDifficulty, 24) || undefined,
            horses,
          };
        });
        return {
          id,
          title: sanitizeShortText(t.title, 60) || id,
          subtitle: sanitizeShortText(t.subtitle ?? t.description, 160),
          styleTag: sanitizeShortText(t.styleTag, 40) || id,
          combinationCount: Math.max(
            1,
            Math.min(50000, Math.round(sanitizeNum(t.combinationCount, 1)))
          ),
          estimatedHitPct:
            typeof t.estimatedHitPct === 'number' && Number.isFinite(t.estimatedHitPct)
              ? clampNum(t.estimatedHitPct, 0, 100, 0)
              : undefined,
          avgCoveragePct:
            typeof t.avgCoveragePct === 'number' && Number.isFinite(t.avgCoveragePct)
              ? clampNum(t.avgCoveragePct, 0, 100, 0)
              : undefined,
          bankoCount:
            typeof t.bankoCount === 'number' && Number.isFinite(t.bankoCount)
              ? Math.max(0, Math.min(6, Math.round(t.bankoCount)))
              : cleanLegs.filter((lg) => lg.isBanko || lg.horses.length === 1).length,
          summaryNote: sanitizeShortText(t.summaryNote ?? t.riskNote, 160),
          legs: cleanLegs,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (sanitizeTemplates.length === 0) return null;

    const scratchSwaps = Array.isArray(obj.scratchSwaps)
      ? obj.scratchSwaps.slice(0, 40).map((sw) => {
          const s = (sw && typeof sw === 'object' ? sw : {}) as Record<string, unknown>;
          return {
            templateId: sanitizeShortText(s.templateId, 20) || 'ekonomik',
            raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(s.raceNumber, 1)))),
            removedHorseId: sanitizeShortText(s.removedHorseId, 64),
            removedStartNumber: sanitizeShortText(String(s.removedStartNumber ?? ''), 10),
            removedHorseName: sanitizeShortText(s.removedHorseName, 60),
            replacementHorseId: sanitizeShortText(s.replacementHorseId ?? s.addedHorseId, 64),
            replacementStartNumber: sanitizeShortText(
              String(s.replacementStartNumber ?? s.addedStartNumber ?? ''),
              10
            ),
            replacementHorseName: sanitizeShortText(s.replacementHorseName ?? s.addedHorseName, 60),
            swappedAtMs:
              typeof s.swappedAtMs === 'number' && Number.isFinite(s.swappedAtMs) && s.swappedAtMs > 0
                ? s.swappedAtMs
                : Date.now(),
          };
        })
      : [];

    const lastScratchUpdatedAtMs =
      typeof obj.lastScratchUpdatedAtMs === 'number' &&
      Number.isFinite(obj.lastScratchUpdatedAtMs) &&
      obj.lastScratchUpdatedAtMs > 0
        ? obj.lastScratchUpdatedAtMs
        : typeof obj.lastScratchUpdateAtMs === 'number' &&
            Number.isFinite(obj.lastScratchUpdateAtMs) &&
            obj.lastScratchUpdateAtMs > 0
          ? obj.lastScratchUpdateAtMs
          : undefined;

    return {
      lockKey,
      dateStr,
      hippoKey: sanitizeShortText(obj.hippoKey, 64),
      hippodromeName: sanitizeShortText(obj.hippodromeName, 100),
      window: win,
      windowLabel: sanitizeShortText(obj.windowLabel, 80) || 'Altılı Ganyan',
      firstRaceNumber: Math.max(
        1,
        Math.min(
          20,
          Math.round(
            sanitizeNum(
              obj.firstRaceNumber,
              (sanitizeTemplates[0]?.legs?.[0]?.raceNumber as number | undefined) ?? 1
            )
          )
        )
      ),
      firstRaceTime: sanitizeShortText(obj.firstRaceTime, 16) || '00:00',
      firstRaceUtcMs: Math.round(sanitizeNum(obj.firstRaceUtcMs, 0)),
      lockTriggerUtcMs: Math.round(sanitizeNum(obj.lockTriggerUtcMs, 0)),
      lockedAtMs:
        typeof obj.lockedAtMs === 'number' && Number.isFinite(obj.lockedAtMs) && obj.lockedAtMs > 0
          ? obj.lockedAtMs
          : Date.now(),
      lastScratchUpdatedAtMs,
      scratchSwaps,
      templates: sanitizeTemplates,
    };
  };

  const sharedLockedTemplates = new Map<string, Record<string, unknown>>();
  try {
    const rawLockTpl = await fs.readFile(SHARED_LOCKED_TEMPLATES_PATH, 'utf8');
    const parsedLockTpl = JSON.parse(rawLockTpl) as Record<string, unknown>;
    if (parsedLockTpl && typeof parsedLockTpl === 'object') {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      Object.entries(parsedLockTpl).forEach(([k, v]) => {
        if (/^[a-zA-Z0-9_-]{4,128}$/.test(k) && v && typeof v === 'object') {
          const norm = sanitizeLockedTemplateRecord(v);
          if (norm && typeof norm.dateStr === 'string' && norm.dateStr >= cutoffYmd) {
            sharedLockedTemplates.set(k, norm);
          }
        }
      });
    }
  } catch {
    // No shared locked templates store yet
  }

  const persistLockedTemplatesToDisk = async () => {
    try {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      const sorted = Array.from(sharedLockedTemplates.entries())
        .filter(([, v]) => typeof v?.dateStr === 'string' && (v.dateStr as string) >= cutoffYmd)
        .sort((a, b) => Number(b[1]?.lockedAtMs || 0) - Number(a[1]?.lockedAtMs || 0))
        .slice(0, 2000);
      sharedLockedTemplates.clear();
      sorted.forEach(([k, v]) => sharedLockedTemplates.set(k, v));
      await fs.writeFile(
        SHARED_LOCKED_TEMPLATES_PATH,
        JSON.stringify(Object.fromEntries(sorted)),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // Non-fatal disk persistence warning
    }
  };

  // --- Shared AI Post-Race Learning Memory Store ---
  const aiLearningMemory: {
    version: number;
    updatedAtMs: number;
    totalRacesAnalyzed: number;
    activeAdjustments: Record<string, number>;
    rules: Array<Record<string, unknown>>;
    autopsies: Record<string, Record<string, unknown>>;
  } = {
    version: 1,
    updatedAtMs: 0,
    totalRacesAnalyzed: 0,
    activeAdjustments: sanitizeAiLearningAdjustments({}),
    rules: [],
    autopsies: {},
  };

  try {
    const rawLearn = await fs.readFile(SHARED_AI_LEARNING_PATH, 'utf8');
    const parsedLearn = JSON.parse(rawLearn) as Record<string, unknown>;
    if (parsedLearn && typeof parsedLearn === 'object') {
      const rawAut =
        parsedLearn.autopsies && typeof parsedLearn.autopsies === 'object'
          ? (parsedLearn.autopsies as Record<string, Record<string, unknown>>)
          : {};
      Object.entries(rawAut).forEach(([k, v]) => {
        if (v && typeof v === 'object' && v.raceKey) {
          aiLearningMemory.autopsies[k] = v;
        }
      });
      const rawRules = Array.isArray(parsedLearn.rules)
        ? (parsedLearn.rules as Array<Record<string, unknown>>)
        : [];
      const rMap = new Map<string, Record<string, unknown>>();
      rawRules.forEach((r) => {
        if (r && typeof r.raceKey === 'string') rMap.set(r.raceKey, r);
      });
      Object.values(aiLearningMemory.autopsies).forEach((au) => {
        const lr = au.learnedRule as Record<string, unknown> | undefined;
        if (lr && typeof lr.raceKey === 'string') rMap.set(lr.raceKey, lr);
      });
      aiLearningMemory.rules = Array.from(rMap.values())
        .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0))
        .slice(0, 60);
      aiLearningMemory.activeAdjustments = recomputeServerAiAdjustments(aiLearningMemory.rules);
      aiLearningMemory.totalRacesAnalyzed = Math.max(
        aiLearningMemory.rules.length,
        Object.keys(aiLearningMemory.autopsies).length
      );
      aiLearningMemory.updatedAtMs = Number(parsedLearn.updatedAtMs || Date.now());
    }
  } catch {
    // No AI learning memory file yet
  }

  const persistAiLearningToDisk = async () => {
    try {
      await fs.writeFile(SHARED_AI_LEARNING_PATH, JSON.stringify(aiLearningMemory), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // Non-fatal disk persistence warning
    }
  };

  app.get('/api/locked-templates', (req, res) => {
    const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
    const dateFilter = typeof req.query.dateStr === 'string' ? req.query.dateStr.trim() : '';
    const records: Record<string, Record<string, unknown>> = {};
    sharedLockedTemplates.forEach((val, key) => {
      const ds = typeof val.dateStr === 'string' ? val.dateStr : '';
      if (ds && ds < cutoffYmd) return;
      if (dateFilter && /^20\d{6}$/.test(dateFilter) && ds !== dateFilter) return;
      records[key] = val;
    });
    res.json({ records, retentionDays: HISTORY_RETENTION_DAYS });
  });

  app.post('/api/locked-templates', async (req, res) => {
    const action = req.body?.action === 'scratch_update' ? 'scratch_update' : 'create';
    const sanitized = sanitizeLockedTemplateRecord(req.body?.record);
    if (!sanitized) {
      res.status(400).json({ error: 'Geçersiz sabit Altılı şablon kaydı.' });
      return;
    }
    const lockKey = String(sanitized.lockKey);
    const existing = sharedLockedTemplates.get(lockKey);

    if (action === 'create') {
      if (existing) {
        res.json({ success: true, alreadyLocked: true, record: existing });
        return;
      }
      sharedLockedTemplates.set(lockKey, sanitized);
      await persistLockedTemplatesToDisk();
      res.json({ success: true, alreadyLocked: false, record: sanitized });
      return;
    }

    // scratch_update: only allowed when existing lock record exists and new scratch swaps occurred
    if (!existing) {
      res.status(404).json({ error: 'Çıkan at güncellemesi için sabitlenmiş şablon bulunamadı.' });
      return;
    }
    const prevSwaps = Array.isArray(existing.scratchSwaps) ? existing.scratchSwaps : [];
    const nextSwaps = Array.isArray(sanitized.scratchSwaps) ? sanitized.scratchSwaps : [];
    if (nextSwaps.length <= prevSwaps.length) {
      res.json({ success: true, unchanged: true, record: existing });
      return;
    }
    const updatedRecord: Record<string, unknown> = {
      ...existing,
      templates: sanitized.templates,
      scratchSwaps: nextSwaps,
      lastScratchUpdateAtMs: sanitized.lastScratchUpdateAtMs || Date.now(),
    };
    sharedLockedTemplates.set(lockKey, updatedRecord);
    await persistLockedTemplatesToDisk();
    res.json({ success: true, unchanged: false, record: updatedRecord });
  });

  app.get('/api/calibration/published', async (_req, res) => {
    try {
      const raw = await fs.readFile(PUBLISHED_CALIBRATION_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      res.json({ published: parsed && typeof parsed === 'object' ? parsed : null });
    } catch {
      res.json({ published: null });
    }
  });

  app.post('/api/calibration/publish', async (req, res) => {
    if (!isValidAdminSession(req)) {
      res.status(401).json({ error: 'Genel kalibrasyon yayını için yönetici oturumu gerekir.' });
      return;
    }
    const sanitized = sanitizePublishedCalibrationPayload(req.body);
    if (!sanitized) {
      res.status(400).json({ error: 'Geçersiz kalibrasyon paketi.' });
      return;
    }
    try {
      await fs.writeFile(PUBLISHED_CALIBRATION_PATH, JSON.stringify(sanitized), {
        encoding: 'utf8',
        mode: 0o600,
      });
      res.json({
        success: true,
        publishedAt: sanitized.publishedAt,
        calibrationLocked: sanitized.calibrationLocked,
        lockedAtMs: sanitized.lockedAtMs,
      });
    } catch {
      res.status(500).json({ error: 'Kalibrasyon paketi sunucuya kaydedilemedi.' });
    }
  });

  app.post('/api/calibration/lock', async (req, res) => {
    if (!isValidAdminSession(req)) {
      res.status(401).json({ error: 'Kalibrasyon kilidini değiştirmek için yönetici oturumu gerekir.' });
      return;
    }
    const locked = Boolean(req.body?.locked);
    try {
      const raw = await fs.readFile(PUBLISHED_CALIBRATION_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        res.status(404).json({ error: 'Kilitlenecek yayınlanmış kalibrasyon bulunamadı.' });
        return;
      }
      const next = {
        ...parsed,
        calibrationLocked: locked,
        lockedAtMs: locked ? Date.now() : null,
      };
      await fs.writeFile(PUBLISHED_CALIBRATION_PATH, JSON.stringify(next), {
        encoding: 'utf8',
        mode: 0o600,
      });
      res.json({
        success: true,
        calibrationLocked: next.calibrationLocked,
        lockedAtMs: next.lockedAtMs,
      });
    } catch {
      res.status(404).json({ error: 'Önce kalibrasyon çalıştırıp yayınlayın.' });
    }
  });

  app.get('/api/admin/status', async (req, res) => {
    const stored = await readStoredAdminHash();
    res.json({
      configured: true,
      mode: stored ? 'claimed' : 'default',
      authenticated: isValidAdminSession(req),
    });
  });

  app.post('/api/admin/setup', async (req, res) => {
    const existing = await readStoredAdminHash();
    if (existing) {
      res.status(409).json({ error: 'Yönetici şifresi zaten oluşturulmuş. Giriş yapın.' });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 128) {
      res.status(400).json({ error: 'Yönetici şifresi en az 4, en fazla 128 karakter olmalıdır.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
    const record: StoredAdminHash = {
      salt,
      hash,
      createdAt: new Date().toISOString(),
    };
    try {
      await fs.writeFile(ADMIN_STORE_PATH, JSON.stringify(record), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    } catch {
      res.status(409).json({ error: 'Yönetici kurulumu zaten tamamlanmış.' });
      return;
    }

    const session = issueAdminSessionToken();
    res.json({
      success: true,
      mode: 'claimed',
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/admin/login', async (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode || passcode.length > 128) {
      res.status(400).json({ error: 'Geçerli bir yönetici şifresi girin.' });
      return;
    }

    const stored = await readStoredAdminHash();
    const record = stored || DEFAULT_ADMIN_RECORD;

    if (!verifyScryptHash(passcode, record.salt, record.hash)) {
      res.status(401).json({ error: 'Yönetici şifresi hatalı.' });
      return;
    }

    const session = issueAdminSessionToken();
    res.json({
      success: true,
      mode: stored ? 'claimed' : 'default',
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) adminSessions.delete(token);
    res.json({ success: true });
  });

  // Read-only diagnostics: what does THIS server get back from TJK (directly and via the relay)?
  let diagCache: { at: number; body: string } | null = null;
  app.get('/api/diag/upstream', async (req, res) => {
    res.type('application/json');
    if (diagCache && Date.now() - diagCache.at < 60_000) {
      res.send(diagCache.body);
      return;
    }
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const horseId = /^\d{1,12}$/.test(rawId) ? rawId : '112903';
    const probe = async (label: string, url: string, viaRelay: boolean, withHeaders = false) => {
      const relayBase = viaRelay ? resolveProtectedRelayBase() : '';
      const finalUrl = viaRelay ? (relayBase ? `${relayBase}${encodeURIComponent(url)}` : '') : url;
      if (!finalUrl) return { label, skipped: 'relay not configured' };
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const resp = await fetch(finalUrl, {
          signal: controller.signal,
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/json,text/plain,*/*',
            'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          },
        });
        const text = await resp.text();
        return {
          label,
          status: resp.status,
          ms: Date.now() - startedAt,
          bytes: text.length,
          looksLikeHistoryPage: /queryTable/i.test(text),
          looksLikeJson: /^\s*[\[{]/.test(text),
          retryAfter: resp.headers.get('retry-after'),
          server: resp.headers.get('server'),
          contentType: resp.headers.get('content-type'),
          ...(withHeaders
            ? {
                headers: Object.fromEntries(
                  Array.from(resp.headers.entries())
                    .filter(([k]) => !/^(set-cookie|cf-ray|report-to|nel)$/i.test(k))
                    .slice(0, 20)
                ),
              }
            : {}),
          preview: text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160),
        };
      } catch (err) {
        return {
          label,
          error: err instanceof Error ? err.name : 'error',
          ms: Date.now() - startedAt,
        };
      } finally {
        clearTimeout(timer);
      }
    };
    const todayYmd = getServerRetentionCutoffYmd(0);
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const chainDate = /^\d{8}$/.test(rawDate) ? rawDate : todayYmd;
    const rawKgs = Number(req.query.kgs || 14);
    const chainKgs = Number.isFinite(rawKgs) && rawKgs > 0 ? Math.round(rawKgs) : 14;
    const probeEbayiChain = async () => {
      const startedAt = Date.now();
      try {
        const data = await fetchEbayiPastRacesForHorse(horseId, chainDate, chainKgs, 4);
        return {
          label: 'ebayi_kgs_chain',
          status: data.pastRaces.length > 0 ? 200 : 404,
          ms: Date.now() - startedAt,
          pastRacesFound: data.pastRaces.length,
          sample: data.pastRaces[0] || null,
        };
      } catch {
        return { label: 'ebayi_kgs_chain', error: 'failed', ms: Date.now() - startedAt };
      }
    };
    const probes = await Promise.all([
      probe('history_direct', `${UPSTREAM_HISTORY_BASE}${horseId}`, false),
      probe('history_via_relay', `${UPSTREAM_HISTORY_BASE}${horseId}`, true, true),
      probe('program_list_direct', `${UPSTREAM_PROGRAM_BASE}/${todayYmd}/yarislar.json`, false),
      // Known-good URL through the relay: tells "relay broken" apart from "relay blocked by TJK".
      probe('program_list_via_relay', `${UPSTREAM_PROGRAM_BASE}/${todayYmd}/yarislar.json`, true, true),
      probeEbayiChain(),
    ]);
    const body = JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        commit: (process.env.RENDER_GIT_COMMIT || 'unknown').slice(0, 7),
        uptimeSeconds: Math.round(process.uptime()),
        horseId,
        directCoolingDown: Date.now() < tjkHtmlCooldownUntilMs,
        directCooldownSecondsLeft: Math.max(0, Math.round((tjkHtmlCooldownUntilMs - Date.now()) / 1000)),
        probes,
        recentRealTraffic: Array.from(upstreamStats.entries())
          .map(([key, v]) => ({ key, count: v.count, lastAt: new Date(v.lastAt).toISOString() }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 20),
      },
      null,
      2
    );
    diagCache = { at: Date.now(), body };
    res.send(body);
  });

  app.get('/api/feed-relay', async (req, res) => {
    if (req.header('x-ganyanradar-client') !== '1') {
      res.status(403).json({ error: 'Doğrudan kaynak erişimi kapalı.' });
      return;
    }
    const target = resolveFeedTargetUrl(req.query as Record<string, unknown>);
    if (!target) {
      res.status(400).json({ error: 'Geçersiz veri kanalı isteği.' });
      return;
    }

    const ch = typeof req.query.ch === 'string' ? req.query.ch : '';
    const cacheKey = `${ch}:${target.url}`;
    const cached = upstreamFeedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Content-Type', cached.contentType);
      res.status(200).send(cached.body);
      return;
    }

    const useRelay = ch !== 'weather';
    const hedgeMs =
      ch === 'history' || ch === 'gallop' || ch === 'results-html'
        ? 1800
        : ch === 'program'
          ? 650
          : 950;
    const upstream = await fetchUpstreamWithFallback(target.url, useRelay, hedgeMs);
    if (!upstream.ok || !upstream.body) {
      // Never forward upstream 401/403 so browser client does not trip session-wide auth/circuit blockers
      const safeStatus = upstream.status === 404 ? 404 : upstream.status === 429 ? 429 : 502;
      res.status(safeStatus).json({
        error:
          safeStatus === 429
            ? 'Veri servisi geçici hız sınırına ulaştı.'
            : 'Veri servisi geçici olarak yanıt veremedi.',
        rateLimited: safeStatus === 429,
      });
      return;
    }

    let ttlMs = 0;
    if (ch === 'history' || ch === 'gallop') ttlMs = HISTORY_CACHE_TTL_MS;
    else if (ch === 'sonuclar') ttlMs = 10 * 60 * 1000;
    else if (ch === 'results-html') ttlMs = 2 * 60 * 1000;
    else if (ch === 'weather') ttlMs = 60 * 1000;
    else if (ch === 'program') {
      const pStr = typeof req.query.p === 'string' ? req.query.p : '';
      if (pStr.endsWith('yarislar.json')) ttlMs = 45 * 1000;
      else if (pStr.includes('/agf/')) ttlMs = 20 * 1000;
      else ttlMs = 30 * 1000;
    }

    if (ttlMs > 0) {
      if (upstreamFeedCache.size > 1200) {
        const firstKey = upstreamFeedCache.keys().next().value;
        if (firstKey) upstreamFeedCache.delete(firstKey);
      }
      upstreamFeedCache.set(cacheKey, {
        body: upstream.body,
        contentType: target.contentType,
        expiresAt: Date.now() + ttlMs,
      });
    }

    res.setHeader('Content-Type', target.contentType);
    res.status(200).send(upstream.body);
  });

  // ==================== EBAYI.TJK.ORG KGS-CHAIN HISTORY FALLBACK ====================
  // www.tjk.org HTML pages are frequently rate-limited (HTTP 429 retry-after: 1800) by MerlinCDN
  // on shared cloud IPs (Render / Cloud Run / Cloudflare Workers), while ebayi.tjk.org JSON feeds
  // respond HTTP 200 in ~150-250ms with complete race results (SONUC, DERECE, FARK, SON800, HP,
  // KGS, JOKEYADI, TAKI). Chaining backward via (raceDate - KGS) reconstructs each horse's exact
  // real race history and caches every loaded day for all subsequent horses.
  interface EbayiPastRaceRecord {
    date: string;
    dateTimestamp: number;
    city: string;
    distance: number;
    surface: string;
    surfaceType: 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER';
    time: string;
    timeSeconds: number | null;
    speedPer100m: number | null;
    position: number;
    jockey: string;
    weight: number;
    equipment: string;
    startGate: number;
    ganyan: number;
    group: string;
    raceClass: string;
    handicap: number;
    prize: string;
    s20: number;
    trackCondition: string;
    raceType: string;
    raceCode?: string;
    margin?: string;
    winnerTime?: string;
    winnerTimeSeconds?: number | null;
    secondsBehindWinner?: number | null;
    lateBreak?: string;
    son800?: string;
    raceSon800?: string;
    fieldAvgHp?: number;
    raceRunnerCount?: number;
    // Internal chain pointer
    _ymd: string;
    _nextKgs: number;
  }

  interface EbayiSurfaceStat {
    category: string;
    starts: number;
    firsts: number;
    seconds: number;
    thirds: number;
    fourths: number;
    fifths: number;
    earnings: string;
    winRate: number;
    placeRate: number;
  }

  const MAX_EBAYI_DAY_CACHE = 160;
  const ebayiDayIndexCache = new Map<
    string,
    { expiresAt: number; byHorseId: Map<string, EbayiPastRaceRecord> }
  >();
  const ebayiInFlightDays = new Map<
    string,
    Promise<Map<string, EbayiPastRaceRecord> | null>
  >();

  const parseEbayiTimeSeconds = (raw: string | undefined | null): number | null => {
    if (!raw) return null;
    const s = String(raw).trim().replace(/,/g, '.');
    if (!s || /derecesiz|d\.?siz|koşmaz|düş|terk/i.test(s)) return null;
    const parts = s.split('.');
    if (parts.length === 3) {
      const min = Number(parts[0]);
      const sec = Number(parts[1]);
      const frac = Number(`0.${parts[2]}`);
      if (Number.isFinite(min) && Number.isFinite(sec) && Number.isFinite(frac)) {
        return Number((min * 60 + sec + frac).toFixed(2));
      }
    } else if (parts.length === 2) {
      const sec = Number(parts[0]);
      const frac = Number(`0.${parts[1]}`);
      if (Number.isFinite(sec) && Number.isFinite(frac)) {
        return Number((sec + frac).toFixed(2));
      }
    }
    const n = Number(s);
    return Number.isFinite(n) && n > 10 && n < 400 ? n : null;
  };

  const parseEbayiTrNum = (raw: unknown): number => {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
    if (typeof raw !== 'string') return 0;
    const cleaned = raw.trim().replace(/\./g, '').replace(',', '.');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  };

  const normalizeEbayiSurfaceType = (raw: string): 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER' => {
    const up = raw.toLocaleUpperCase('tr-TR');
    if (up.includes('SENTET')) return 'SENTETİK';
    if (up.includes('ÇİM') || up.includes('CIM') || up.includes('TURF')) return 'ÇİM';
    if (up.includes('KUM') || up.includes('DIRT')) return 'KUM';
    return 'DİĞER';
  };

  const shiftYmdDays = (ymd: string, deltaDays: number): string => {
    const y = Number(ymd.slice(0, 4));
    const m = Number(ymd.slice(4, 6)) - 1;
    const d = Number(ymd.slice(6, 8));
    const dt = new Date(Date.UTC(y, m, d + deltaDays));
    return (
      String(dt.getUTCFullYear()) +
      String(dt.getUTCMonth() + 1).padStart(2, '0') +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  };

  const formatYmdTr = (ymd: string): string =>
    `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;

  const ymdToUtcMs = (ymd: string): number =>
    Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));

  const fetchEbayiJsonDirect = async (url: string, timeoutMs = 6000): Promise<any | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      });
      if (!r.ok) return null;
      const text = await r.text();
      if (!text || text.length < 2) return null;
      return JSON.parse(text);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const loadEbayiDayIndex = async (
    ymd: string
  ): Promise<Map<string, EbayiPastRaceRecord> | null> => {
    if (!/^\d{8}$/.test(ymd)) return null;
    const cached = ebayiDayIndexCache.get(ymd);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.byHorseId;
    }
    const existing = ebayiInFlightDays.get(ymd);
    if (existing) return existing;

    const task = (async (): Promise<Map<string, EbayiPastRaceRecord> | null> => {
      try {
        const list = await fetchEbayiJsonDirect(
          `${UPSTREAM_RESULTS_BASE}/${ymd}/yarislar.json`,
          5500
        );
        if (!Array.isArray(list) || list.length === 0) return null;

        const keys = list
          .map((h: any) => ({
            key: typeof h?.KEY === 'string' ? h.KEY.trim() : '',
            city: String(h?.YER || h?.AD || '').trim(),
          }))
          .filter((h: { key: string }) => /^[a-zA-Z0-9_-]{1,64}$/.test(h.key));
        if (keys.length === 0) return null;

        const byHorseId = new Map<string, EbayiPastRaceRecord>();
        let loadedAny = false;
        let cursor = 0;
        const worker = async () => {
          while (cursor < keys.length) {
            const item = keys[cursor++];
            const card = await fetchEbayiJsonDirect(
              `${UPSTREAM_RESULTS_BASE}/${ymd}/full/${encodeURIComponent(item.key)}.json`,
              6000
            );
            if (!card || !Array.isArray(card.kosular)) continue;
            loadedAny = true;
            const cityName = item.city || String(card?.hava?.HIPODROMYERI || card?.hava?.HIPODROMADI || '').trim();
            const trackCondDefault = String(
              card?.hava?.PIST_DURUM || card?.hava?.KUM_DURUM || card?.hava?.CIM_DURUM || ''
            ).trim();

            for (const k of card.kosular) {
              const runners = Array.isArray(k?.atlar) ? k.atlar : [];
              const activeRunners = runners.filter((a: any) => !a?.KOSMAZ);
              if (activeRunners.length === 0) continue;

              const distance = Number(k?.MESAFE || 0) || 0;
              const surfaceLabel = String(k?.PISTADI_TR || k?.PIST || '').trim();
              const surfaceType = normalizeEbayiSurfaceType(surfaceLabel);
              const son800Str = typeof k?.SON800 === 'string' ? k.SON800.trim() : '';
              const raceType = String(k?.KISALTMA || k?.GRUP_TR || '').trim();
              const group = String(k?.GRUPKISA || k?.GRUP_TR || '').trim();
              const raceClass = String(k?.CINSDETAY_TR || '').trim();
              const prize = String(k?.ikramiyeler?.[0] || '').trim();
              const raceCode = String(k?.KOD || `${ymd}_${item.key}_${k?.NO || ''}`);

              const hpVals = activeRunners
                .map((a: any) => parseEbayiTrNum(a?.HANDIKAP))
                .filter((v: number) => v > 0);
              const fieldAvgHp =
                hpVals.length > 0
                  ? Number((hpVals.reduce((s: number, v: number) => s + v, 0) / hpVals.length).toFixed(1))
                  : undefined;

              const winner = activeRunners.find((a: any) => Number(a?.SONUC) === 1);
              const winnerTimeStr = winner?.DERECE ? String(winner.DERECE).trim() : '';
              const winnerTimeSec = parseEbayiTimeSeconds(winnerTimeStr);

              for (const a of activeRunners) {
                const hid = String(a?.KOD || '').trim();
                const pos = Number(a?.SONUC || 0);
                if (!/^\d{1,12}$/.test(hid) || !Number.isFinite(pos) || pos <= 0) continue;

                const timeStr = a?.DERECE ? String(a.DERECE).trim() : '';
                const timeSec = parseEbayiTimeSeconds(timeStr);
                const speedPer100m =
                  timeSec && distance > 0
                    ? Number(((timeSec / distance) * 100).toFixed(2))
                    : null;
                const secondsBehindWinner =
                  timeSec !== null && winnerTimeSec !== null
                    ? Number(Math.max(0, timeSec - winnerTimeSec).toFixed(2))
                    : null;

                byHorseId.set(hid, {
                  date: formatYmdTr(ymd),
                  dateTimestamp: ymdToUtcMs(ymd),
                  city: cityName,
                  distance,
                  surface: surfaceLabel,
                  surfaceType,
                  time: timeStr,
                  timeSeconds: timeSec,
                  speedPer100m,
                  position: pos,
                  jockey: String(a?.JOKEYADI || '').trim(),
                  weight: parseEbayiTrNum(a?.KILO) || 0,
                  equipment: String(a?.TAKI || '').trim(),
                  startGate: Number(a?.START || 0) || 0,
                  ganyan: parseEbayiTrNum(a?.GANYAN) || 0,
                  group,
                  raceClass,
                  handicap: parseEbayiTrNum(a?.HANDIKAP) || 0,
                  prize,
                  s20: parseEbayiTrNum(a?.SON20) || 0,
                  trackCondition: trackCondDefault || 'Normal',
                  raceType,
                  raceCode,
                  margin: a?.FARK ? String(a.FARK).trim() : undefined,
                  winnerTime: winnerTimeStr || undefined,
                  winnerTimeSeconds: winnerTimeSec,
                  secondsBehindWinner,
                  lateBreak: a?.GECCIKIS_BOY ? String(a.GECCIKIS_BOY).trim() : undefined,
                  son800: son800Str || undefined,
                  raceSon800: son800Str || undefined,
                  fieldAvgHp,
                  raceRunnerCount: activeRunners.length,
                  _ymd: ymd,
                  _nextKgs: Number(a?.KGS || 0) || 0,
                });
              }
            }
          }
        };

        await Promise.all(Array.from({ length: Math.min(4, keys.length) }, () => worker()));
        if (!loadedAny || byHorseId.size === 0) return null;

        if (ebayiDayIndexCache.size >= MAX_EBAYI_DAY_CACHE) {
          const oldest = ebayiDayIndexCache.keys().next().value;
          if (oldest) ebayiDayIndexCache.delete(oldest);
        }
        const todayYmd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const ttlMs = ymd < todayYmd ? 6 * 60 * 60 * 1000 : 2 * 60 * 1000;
        ebayiDayIndexCache.set(ymd, { expiresAt: Date.now() + ttlMs, byHorseId });
        return byHorseId;
      } catch {
        return null;
      } finally {
        ebayiInFlightDays.delete(ymd);
      }
    })();

    ebayiInFlightDays.set(ymd, task);
    return task;
  };

  const buildEbayiSurfaceStats = (pastRaces: EbayiPastRaceRecord[]): EbayiSurfaceStat[] => {
    const groups = new Map<string, EbayiSurfaceStat>();
    const add = (cat: string, pos: number) => {
      let row = groups.get(cat);
      if (!row) {
        row = {
          category: cat,
          starts: 0,
          firsts: 0,
          seconds: 0,
          thirds: 0,
          fourths: 0,
          fifths: 0,
          earnings: '',
          winRate: 0,
          placeRate: 0,
        };
        groups.set(cat, row);
      }
      row.starts += 1;
      if (pos === 1) row.firsts += 1;
      else if (pos === 2) row.seconds += 1;
      else if (pos === 3) row.thirds += 1;
      else if (pos === 4) row.fourths += 1;
      else if (pos === 5) row.fifths += 1;
    };
    for (const pr of pastRaces) {
      add('Toplam', pr.position);
      if (pr.surfaceType === 'ÇİM') add('Çim', pr.position);
      else if (pr.surfaceType === 'KUM') add('Kum', pr.position);
      else if (pr.surfaceType === 'SENTETİK') add('Sentetik', pr.position);
    }
    const list = Array.from(groups.values());
    for (const s of list) {
      s.winRate = s.starts > 0 ? Math.round((s.firsts / s.starts) * 100) : 0;
      s.placeRate =
        s.starts > 0
          ? Math.round(((s.firsts + s.seconds + s.thirds) / s.starts) * 100)
          : 0;
    }
    return list;
  };

  const fetchEbayiPastRacesForHorse = async (
    horseId: string,
    raceDateYmd: string,
    initialKgs: number,
    maxHops = 6
  ): Promise<{ pastRaces: Array<Omit<EbayiPastRaceRecord, '_ymd' | '_nextKgs'>>; surfaceStats: EbayiSurfaceStat[] }> => {
    if (!/^\d{1,12}$/.test(horseId) || !/^\d{8}$/.test(raceDateYmd) || initialKgs <= 0) {
      return { pastRaces: [], surfaceStats: [] };
    }
    const deadlineMs = Date.now() + 6500;
    const found: EbayiPastRaceRecord[] = [];
    const seenDates = new Set<string>();
    let curYmd = raceDateYmd;
    let curKgs = initialKgs;

    for (let hop = 0; hop < maxHops && curKgs > 0 && curKgs <= 500; hop++) {
      if (Date.now() > deadlineMs) break;
      const targetYmd = shiftYmdDays(curYmd, -curKgs);
      if (seenDates.has(targetYmd)) break;

      let rec: EbayiPastRaceRecord | undefined;
      for (const offset of [0, -1, 1]) {
        if (Date.now() > deadlineMs) break;
        const probeYmd = offset === 0 ? targetYmd : shiftYmdDays(targetYmd, offset);
        if (seenDates.has(probeYmd)) continue;
        const dayIdx = await loadEbayiDayIndex(probeYmd);
        const hit = dayIdx?.get(horseId);
        if (hit) {
          rec = hit;
          seenDates.add(probeYmd);
          break;
        }
        if (offset === 0 && dayIdx) {
          seenDates.add(probeYmd);
        }
      }

      if (!rec) break;
      found.push(rec);
      curYmd = rec._ymd;
      curKgs = rec._nextKgs;
    }

    const surfaceStats = buildEbayiSurfaceStats(found);
    const pastRaces = found.map(({ _ymd, _nextKgs, ...clean }) => clean);
    return { pastRaces, surfaceStats };
  };

  app.get('/api/horse-history-ebayi', async (req, res) => {
    if (req.header('x-ganyanradar-client') !== '1') {
      res.status(403).json({ error: 'Doğrudan kaynak erişimi kapalı.' });
      return;
    }
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const date = typeof req.query.date === 'string' ? req.query.date.trim().replace(/-/g, '') : '';
    const kgs = Number(req.query.kgs || 0);
    if (!/^\d{1,12}$/.test(id) || !/^\d{8}$/.test(date) || !Number.isFinite(kgs) || kgs <= 0) {
      res.status(400).json({ ok: false, error: 'Geçersiz at/tarih/KGS parametresi.' });
      return;
    }
    const data = await fetchEbayiPastRacesForHorse(id, date, Math.round(kgs), 6);
    res.json({
      ok: data.pastRaces.length > 0,
      source: 'ebayi_kgs_chain',
      pastRaces: data.pastRaces,
      surfaceStats: data.surfaceStats,
    });
  });

  app.get('/api/horse-history-bundle', async (req, res) => {
    if (req.header('x-ganyanradar-client') !== '1') {
      res.status(403).json({ error: 'Doğrudan kaynak erişimi kapalı.' });
      return;
    }
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!/^\d{1,12}$/.test(id)) {
      res.status(400).json({ error: 'Geçersiz at kimliği.' });
      return;
    }
    const hintDate = typeof req.query.date === 'string' ? req.query.date.trim().replace(/-/g, '') : '';
    const hintKgs = Number(req.query.kgs || 0);

    const histUrl = `${UPSTREAM_HISTORY_BASE}${encodeURIComponent(id)}`;
    const gallopUrl = `${UPSTREAM_GALLOP_BASE}${encodeURIComponent(id)}`;
    const histCacheKey = `history:${histUrl}`;
    const gallopCacheKey = `gallop:${gallopUrl}`;
    const now = Date.now();

    const cachedHist = upstreamFeedCache.get(histCacheKey);
    const cachedGallop = upstreamFeedCache.get(gallopCacheKey);
    const hasFreshHist = Boolean(cachedHist && cachedHist.expiresAt > now);
    const hasFreshGallop = Boolean(cachedGallop && cachedGallop.expiresAt > now);

    const [histRes, gallopRes] = await Promise.all([
      hasFreshHist
        ? Promise.resolve({ ok: true, status: 200, body: cachedHist!.body })
        : fetchUpstreamWithFallback(histUrl, true, 1800),
      hasFreshGallop
        ? Promise.resolve({ ok: true, status: 200, body: cachedGallop!.body })
        : fetchUpstreamWithFallback(gallopUrl, true, 1800),
    ]);

    const histValid = histRes.ok && isValidHorseHtml(histRes.body);
    const gallopValid = gallopRes.ok && isValidHorseHtml(gallopRes.body);

    const ttlMs = HISTORY_CACHE_TTL_MS;
    const putCache = (key: string, body: string) => {
      if (upstreamFeedCache.size > 1200) {
        const firstKey = upstreamFeedCache.keys().next().value;
        if (firstKey) upstreamFeedCache.delete(firstKey);
      }
      upstreamFeedCache.set(key, {
        body,
        contentType: 'text/html; charset=utf-8',
        expiresAt: Date.now() + ttlMs,
      });
    };

    if (!hasFreshHist && histValid) {
      putCache(histCacheKey, histRes.body);
    }
    if (!hasFreshGallop && gallopValid) {
      putCache(gallopCacheKey, gallopRes.body);
    }

    if (!histValid && !gallopValid) {
      const rateLimited = histRes.status === 429 || gallopRes.status === 429;
      if (/^\d{8}$/.test(hintDate) && Number.isFinite(hintKgs) && hintKgs > 0) {
        const ebayiFallback = await fetchEbayiPastRacesForHorse(
          id,
          hintDate,
          Math.round(hintKgs),
          6
        );
        if (ebayiFallback.pastRaces.length > 0) {
          res.json({
            ok: true,
            source: 'ebayi_kgs_chain',
            serverRateLimited: rateLimited,
            histHtml: null,
            gallopHtml: null,
            fallbackPastRaces: ebayiFallback.pastRaces,
            fallbackSurfaceStats: ebayiFallback.surfaceStats,
          });
          return;
        }
      }
      res.status(rateLimited ? 429 : 502).json({
        ok: false,
        rateLimited,
        error: rateLimited
          ? 'TJK geçmiş koşu servisi geçici hız sınırına ulaştı.'
          : 'At geçmişi verisine ulaşılamadı.',
      });
      return;
    }

    res.json({
      ok: true,
      source: 'tjk_html',
      histHtml: histValid ? histRes.body : null,
      gallopHtml: gallopValid ? gallopRes.body : null,
    });
  });

  // TJK Live Mode JSON proxy endpoints (hips, race, agf, results)
  const handleTjkGameProxy = async (
    req: Request,
    res: Response,
    buildUrl: (ymd: string, safeKey: string) => string,
    ttlMs: number
  ) => {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const ymd = rawDate.replace(/-/g, '');
    if (!/^\d{8}$/.test(ymd)) {
      res.status(400).json({ ok: false, error: 'Geçersiz tarih parametresi.' });
      return;
    }
    const rawKey = typeof req.query.key === 'string' ? req.query.key.trim() : '';
    if (rawKey && !/^[a-zA-Z0-9_-]{1,64}$/.test(rawKey)) {
      res.status(400).json({ ok: false, error: 'Geçersiz hipodrom anahtarı.' });
      return;
    }
    const targetUrl = buildUrl(ymd, rawKey);
    const cacheKey = `tjk:${targetUrl}`;
    const cached = upstreamFeedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      try {
        res.json({ ok: true, data: JSON.parse(cached.body) });
        return;
      } catch {
        upstreamFeedCache.delete(cacheKey);
      }
    }

    const upstream = await fetchUpstreamWithFallback(targetUrl, true, 900);
    if (!upstream.ok || !upstream.body) {
      res.status(upstream.status === 404 ? 404 : 502).json({
        ok: false,
        error: 'TJK canlı veri servisine ulaşılamadı.',
      });
      return;
    }

    try {
      const parsed = JSON.parse(upstream.body);
      if (ttlMs > 0) {
        upstreamFeedCache.set(cacheKey, {
          body: upstream.body,
          contentType: 'application/json; charset=utf-8',
          expiresAt: Date.now() + ttlMs,
        });
      }
      res.json({ ok: true, data: parsed });
    } catch {
      res.status(502).json({ ok: false, error: 'TJK yanıtı çözümlenemedi.' });
    }
  };

  app.get('/api/tjk/hips', (req, res) => {
    void handleTjkGameProxy(
      req,
      res,
      (ymd) => `${UPSTREAM_PROGRAM_BASE}/${ymd}/yarislar.json`,
      3 * 60 * 1000
    );
  });

  app.get('/api/tjk/race', (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';
    if (!key) {
      res.status(400).json({ ok: false, error: 'Hipodrom anahtarı gerekli.' });
      return;
    }
    void handleTjkGameProxy(
      req,
      res,
      (ymd, k) => `${UPSTREAM_PROGRAM_BASE}/${ymd}/full/${encodeURIComponent(k)}.json`,
      60 * 1000
    );
  });

  app.get('/api/tjk/agf', (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';
    if (!key) {
      res.status(400).json({ ok: false, error: 'Hipodrom anahtarı gerekli.' });
      return;
    }
    void handleTjkGameProxy(
      req,
      res,
      (ymd, k) => `${UPSTREAM_PROGRAM_BASE}/${ymd}/agf/${encodeURIComponent(k)}.json`,
      45 * 1000
    );
  });

  app.get('/api/tjk/results', (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';
    if (!key) {
      res.status(400).json({ ok: false, error: 'Hipodrom anahtarı gerekli.' });
      return;
    }
    void handleTjkGameProxy(
      req,
      res,
      (ymd, k) => `${UPSTREAM_RESULTS_BASE}/${ymd}/full/${encodeURIComponent(k)}.json`,
      5 * 60 * 1000
    );
  });

  const formaImageCache = new Map<
    string,
    { buf: Buffer; contentType: string; expiresAt: number }
  >();

  app.get('/api/tjk/forma', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 512) {
      res.status(400).json({ error: 'Geçersiz forma adresi.' });
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Geçersiz forma URL formatı.' });
      return;
    }
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !/^(?:[a-z0-9-]+\.)*tjk\.org$/i.test(parsed.hostname)
    ) {
      res.status(403).json({ error: 'İzin verilmeyen forma kaynağı.' });
      return;
    }

    const safeUrl = parsed.toString();
    const now = Date.now();
    const cached = formaImageCache.get(safeUrl);
    if (cached && cached.expiresAt > now) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(cached.buf);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const upstream = await fetch(safeUrl, {
        signal: controller.signal,
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/gif,*/*;q=0.8',
          Referer: 'https://www.tjk.org/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      });
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!upstream.ok || !ct.startsWith('image/')) {
        res.status(upstream.status === 404 ? 404 : 502).json({ error: 'Forma görseli alınamadı.' });
        return;
      }
      const arr = await upstream.arrayBuffer();
      if (arr.byteLength === 0 || arr.byteLength > 512 * 1024) {
        res.status(502).json({ error: 'Geçersiz forma boyutu.' });
        return;
      }
      const buf = Buffer.from(arr);
      if (formaImageCache.size > 600) {
        const firstKey = formaImageCache.keys().next().value;
        if (firstKey) formaImageCache.delete(firstKey);
      }
      formaImageCache.set(safeUrl, {
        buf,
        contentType: ct.split(';')[0] || 'image/png',
        expiresAt: now + 24 * 60 * 60 * 1000,
      });
      res.setHeader('Content-Type', ct.split(';')[0] || 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(buf);
    } catch {
      res.status(502).json({ error: 'Forma servisine ulaşılamadı.' });
    } finally {
      clearTimeout(timer);
    }
  });

  interface BotAsyncJobRecord {
    id: string;
    cacheKey: string;
    status: 'pending' | 'completed' | 'failed';
    mode: 'altili' | 'race';
    createdAtMs: number;
    updatedAtMs: number;
    cached?: boolean;
    locked?: boolean;
    model?: string;
    generatedAt?: number;
    result?: unknown;
    error?: string;
    statusCode?: number;
  }

  const botJobs = new Map<string, BotAsyncJobRecord>();
  const activeBotJobByCacheKey = new Map<string, string>();
  const pruneExpiredBotJobs = () => {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [id, job] of botJobs.entries()) {
      if (job.updatedAtMs < cutoff && job.status !== 'pending') {
        botJobs.delete(id);
      }
    }
  };

  app.get('/api/ganyanbot/job/:jobId', (req, res) => {
    const jobId = typeof req.params.jobId === 'string' ? req.params.jobId.trim() : '';
    const job = jobId ? botJobs.get(jobId) : undefined;
    if (!job) {
      res.status(404).json({
        success: false,
        status: 'failed',
        error: 'GanyanBot analiz işi bulunamadı veya zaman aşımına uğradı.',
      });
      return;
    }

    if (job.status === 'pending') {
      res.json({
        success: true,
        jobId: job.id,
        cacheKey: job.cacheKey,
        status: 'pending',
        mode: job.mode,
      });
      return;
    }

    if (job.status === 'failed') {
      res.status(job.statusCode && job.statusCode >= 400 ? job.statusCode : 500).json({
        success: false,
        jobId: job.id,
        cacheKey: job.cacheKey,
        status: 'failed',
        error: job.error || 'GanyanBot analizi tamamlanamadı.',
      });
      return;
    }

    res.json({
      success: true,
      jobId: job.id,
      cacheKey: job.cacheKey,
      status: 'completed',
      cached: Boolean(job.cached),
      locked: Boolean(job.locked),
      mode: job.mode,
      model: job.model,
      generatedAt: job.generatedAt,
      result: job.result,
    });
  });

  app.post('/api/ganyanbot/analyze', async (req, res) => {
    pruneExpiredBotJobs();
    const cacheKey = sanitizeSharedBotCacheKey(req.body?.cacheKey);
    const forceRefresh = Boolean(req.body?.forceRefresh) && isValidAdminSession(req);
    if (cacheKey && !forceRefresh) {
      const cached = sharedBotCache.get(cacheKey);
      if (cached && cached.result) {
        res.json({
          success: true,
          status: 'completed',
          cached: true,
          locked: true,
          mode: cached.mode,
          model: typeof cached.usedModel === 'string' ? cached.usedModel : undefined,
          generatedAt: Number(cached.generatedAt || Date.now()),
          result: cached.result,
        });
        return;
      }
      const existingJobId = activeBotJobByCacheKey.get(cacheKey);
      const existingJob = existingJobId ? botJobs.get(existingJobId) : undefined;
      if (existingJob && existingJob.status === 'pending') {
        res.status(202).json({
          success: true,
          status: 'pending',
          jobId: existingJob.id,
          cacheKey,
          mode: existingJob.mode,
        });
        return;
      }
    }

    const userApiKey = sanitizeUserGeminiApiKey(req);
    const apiKey = userApiKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Gemini API anahtarı bulunamadı. GanyanBot sekmesindeki "Kendi Gemini API Anahtarını Bağla" bölümünden ücretsiz anahtarınızı girebilirsiniz.',
      });
      return;
    }

    const payload = validateAndSanitizePayload(req.body);
    if (!payload) {
      res.status(400).json({ error: 'Geçersiz koşu analiz verisi gönderildi.' });
      return;
    }

    // Automatically inject top AI post-race self-learning lessons into GanyanBot context
    if (aiLearningMemory.rules.length > 0) {
      const targetRaceType = payload.races[0]?.raceType || '';
      const isTargetHandicap = /handikap|hnd/i.test(targetRaceType);
      const topLessons = [...aiLearningMemory.rules]
        .sort((a, b) => {
          const aScore =
            (String(a.city || '').toLowerCase() === payload.hippodromeName.toLowerCase() ? 3 : 0) +
            (isTargetHandicap && /handikap|hnd/i.test(String(a.raceType || '')) ? 2 : 0) +
            (Number(a.predictedRank || 0) >= 5 ? 1 : 0);
          const bScore =
            (String(b.city || '').toLowerCase() === payload.hippodromeName.toLowerCase() ? 3 : 0) +
            (isTargetHandicap && /handikap|hnd/i.test(String(b.raceType || '')) ? 2 : 0) +
            (Number(b.predictedRank || 0) >= 5 ? 1 : 0);
          return bScore - aScore || Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
        })
        .slice(0, 4)
        .map((r) =>
          sanitizeShortText(
            `[AI Öz-Öğrenme Dersi · ${r.city} ${r.raceNumber}.K (#${r.winnerStartNumber} ${r.winnerName} ${r.predictedRank}.Tahmin->1.)] ${r.ruleTitle}: ${r.futureGuidance}`,
            220
          )
        )
        .filter(Boolean);

      if (topLessons.length > 0) {
        const mergedHist = [...(payload.historicalContext || [])];
        for (const lesson of topLessons) {
          if (!mergedHist.includes(lesson) && mergedHist.length < 18) {
            mergedHist.push(lesson);
          }
        }
        payload.historicalContext = mergedHist;
      }
    }

    const isAltili = payload.mode === 'altili';
    const hippoKeyClean = sanitizeShortText(req.body?.hippoKey, 64);
    const jobId = `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const nowMs = Date.now();
    const jobRecord: BotAsyncJobRecord = {
      id: jobId,
      cacheKey,
      status: 'pending',
      mode: payload.mode,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    botJobs.set(jobId, jobRecord);
    if (cacheKey && !forceRefresh) {
      activeBotJobByCacheKey.set(cacheKey, jobId);
    }

    const runTask = async () => {
      const systemInstruction =
        'Sen Türkiye Jokey Kulübü (TJK) yarışları konusunda Türkiye çapında otorite sayılan, veriye dayalı nicel analizini tecrübeli bir yarışçının yüksek sezgisi ve insani hissiyle birleştiren profesyonel bir at yarışı baş eksperi (GanyanBot) ve Altılı Ganyan kurgulayıcısısın. ' +
        'Her atı incelerken özellikle KOŞU TAKVİMİNE (son 30-60 günlük yük, kaç günde bir koşup dinlendiği, başarılı olduğu KGS aralığı, 30/45+ gün ara dönüşünde koşu görmüşlük penceresi; ayrıca 60+ gündür koşmayan atlarda geri çekilme/sakatlık/tedavi riski olduğundan geçmişte uzun ara sonrası dinçlik yarışı kazanma kanıtı yoksa geri planda tut) ve BUGÜNKÜ RAKİPLERLE ARASINDAKİ FARKA (Saf Güç puanı ve sırası, sn/100m hız farkı, HP/kilo verimliliği, ortak koşulardaki H2H üstünlükleri) tam hakimiyet göster. ' +
        'Yanıtlarını Türkçe, net, somut yarış gerekçeleriyle ve kesinlikle verilen forma numaralarına sadık kalarak üret. Hiçbir at numarasını veya adını uydurma; yalnızca sana verilen listedeki startNumber ve isimleri kullan.';

      const prompt = isAltili ? buildAltiliPrompt(payload) : buildSingleRacePrompt(payload);
      const schema = isAltili ? ALTILI_RESPONSE_SCHEMA : SINGLE_RACE_RESPONSE_SCHEMA;
      const preferredThinkingLevel =
        payload.analysisConfig?.reasoningDepth === 'standard'
          ? ThinkingLevel.MEDIUM
          : ThinkingLevel.HIGH;

      const generated = await generateGeminiWithResilience({
        apiKey,
        prompt,
        systemInstruction,
        responseSchema: schema,
        preferredThinkingLevel,
      });

      const parsed = JSON.parse(extractJsonText(generated.text));
      const generatedAt = Date.now();

      if (cacheKey) {
        const storedEntry = sanitizeSharedBotEntry(
          {
            mode: payload.mode,
            cacheKey,
            dateStr: payload.dateStr,
            hippoKey: hippoKeyClean,
            hippodromeName: payload.hippodromeName,
            generatedAt,
            usedModel: generated.model,
            windowLabel: isAltili ? payload.windowLabel : undefined,
            raceNumber: !isAltili ? payload.races[0]?.raceNumber : undefined,
            configSnapshot: payload.analysisConfig,
            result: parsed,
          },
          cacheKey
        );
        if (storedEntry) {
          sharedBotCache.set(cacheKey, storedEntry);
          await persistSharedBotCacheToDisk();
        }
      }

      return {
        mode: payload.mode,
        model: generated.model,
        generatedAt,
        result: parsed,
      };
    };

    void (async () => {
      try {
        const done = await runTask();
        jobRecord.status = 'completed';
        jobRecord.cached = false;
        jobRecord.locked = Boolean(cacheKey);
        jobRecord.model = done.model;
        jobRecord.generatedAt = done.generatedAt;
        jobRecord.result = done.result;
        jobRecord.updatedAtMs = Date.now();
      } catch (err: unknown) {
        const statusCode =
          typeof (err as { statusCode?: number })?.statusCode === 'number'
            ? (err as { statusCode: number }).statusCode
            : classifyGeminiError(err).statusCode;
        const message =
          err instanceof Error && err.message && !err.message.trim().startsWith('{')
            ? err.message
            : classifyGeminiError(err).userMessage;

        jobRecord.status = 'failed';
        jobRecord.statusCode = statusCode;
        jobRecord.error = message;
        jobRecord.updatedAtMs = Date.now();
      } finally {
        if (cacheKey && activeBotJobByCacheKey.get(cacheKey) === jobId) {
          activeBotJobByCacheKey.delete(cacheKey);
        }
      }
    })();

    res.status(202).json({
      success: true,
      status: 'pending',
      jobId,
      cacheKey,
      mode: payload.mode,
    });
  });

  app.post('/api/ganyanbot/calibrate-sync', async (req, res) => {
    const userApiKey = sanitizeUserGeminiApiKey(req);
    const apiKey = userApiKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'GanyanBot AI kalibrasyon senkronizasyonu için Gemini API anahtarı gerekli.',
      });
      return;
    }

    const payload = validateAndSanitizeCalibrationSync(req.body);
    if (!payload) {
      res.status(400).json({ error: 'Geçersiz kalibrasyon senkronizasyon verisi gönderildi.' });
      return;
    }

    try {
      const externalResearch = await researchExternalRacingInsightsWithSearch(apiKey, payload);

      const systemInstruction =
        'Sen TJK yarışları için niceliksel kalibrasyon mühendisi, GanyanBot baş analisti ve yılların saha tecrübesine sahip usta bir yarış yorumcususun. ' +
        '20 günlük Walk-Forward istatistiklerini, yerli/yabancı hipodrom ve kulvar/kilo karakterini, ara dönüşü ve jokey idman verilerini, dış kaynak saha bulgularını, kazanan DNA özelliklerini ve sapma kök nedenlerini hem matematiksel titizlik (LogLoss/ECE) hem de insani yarış hissiyle okuyarak ' +
        'koşu görmüş, dereceli, idmanlı ve uygun şartlı sürprizleri yakalayan dengeli parametreler ve net sezgisel notlar üret.';

      const generated = await generateGeminiWithResilience({
        apiKey,
        prompt: buildCalibrationSyncPrompt(payload, externalResearch),
        systemInstruction,
        responseSchema: CALIBRATION_SYNC_SCHEMA,
        preferredThinkingLevel: ThinkingLevel.HIGH,
      });

      const parsed = JSON.parse(extractJsonText(generated.text)) as {
        coreWeights?: Record<string, number>;
        advancedKnobs?: Record<string, number>;
        strategySummary?: string;
        emphasisDirections?: string[];
        humanIntuitionNotes?: string[];
        externalInsights?: string[];
        knobChangesSummary?: string;
        riskNote?: string;
      };

      const coreWeights = normalizeServerCoreWeights(parsed.coreWeights || {});
      const adv = parsed.advancedKnobs || {};
      const advancedKnobs = {
        agfCeilingPct: Math.round(clampNum(adv.agfCeilingPct, 8, 26, payload.quantSettings.agfCeilingPct)),
        surpriseSensitivity: Math.round(
          clampNum(adv.surpriseSensitivity, 40, 95, payload.quantSettings.surpriseSensitivity)
        ),
        kosuGormeSensitivity: Math.round(
          clampNum(adv.kosuGormeSensitivity, 45, 95, payload.quantSettings.kosuGormeSensitivity)
        ),
        gallopSharpnessWeight: Math.round(
          clampNum(adv.gallopSharpnessWeight, 45, 95, payload.quantSettings.gallopSharpnessWeight)
        ),
        conditionFitSensitivity: Math.round(
          clampNum(adv.conditionFitSensitivity, 45, 95, payload.quantSettings.conditionFitSensitivity)
        ),
        chalkPenaltyStrength: Math.round(
          clampNum(adv.chalkPenaltyStrength, 35, 90, payload.quantSettings.chalkPenaltyStrength)
        ),
        softmaxTemperature: Number(
          clampNum(adv.softmaxTemperature, 0.70, 1.25, payload.quantSettings.softmaxTemperature).toFixed(2)
        ),
      };

      res.json({
        success: true,
        model: generated.model,
        generatedAt: Date.now(),
        externalSources: externalResearch.sources,
        result: {
          coreWeights,
          advancedKnobs,
          strategySummary: sanitizeShortText(parsed.strategySummary, 420),
          emphasisDirections: Array.isArray(parsed.emphasisDirections)
            ? parsed.emphasisDirections.slice(0, 6).map((x) => sanitizeShortText(x, 200)).filter(Boolean)
            : [],
          humanIntuitionNotes: Array.isArray(parsed.humanIntuitionNotes)
            ? parsed.humanIntuitionNotes.slice(0, 5).map((x) => sanitizeShortText(x, 220)).filter(Boolean)
            : [],
          externalInsights: Array.isArray(parsed.externalInsights)
            ? parsed.externalInsights.slice(0, 6).map((x) => sanitizeShortText(x, 220)).filter(Boolean)
            : [],
          knobChangesSummary: sanitizeShortText(parsed.knobChangesSummary, 320),
          riskNote: sanitizeShortText(parsed.riskNote, 240),
        },
      });
    } catch (err: unknown) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : classifyGeminiError(err).statusCode;
      const message =
        err instanceof Error && err.message && !err.message.trim().startsWith('{')
          ? err.message
          : classifyGeminiError(err).userMessage;

      res.status(statusCode).json({ error: message });
    }
  });

  app.get('/api/ai-learning/state', (_req, res) => {
    res.json({
      success: true,
      memory: aiLearningMemory,
    });
  });

  app.post('/api/ai-learning/analyze-race', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : null) as Record<
      string,
      unknown
    > | null;
    if (!body || !body.winner || typeof body.winner !== 'object') {
      res.status(400).json({ error: 'Geçersiz koşu analiz verisi gönderildi.' });
      return;
    }

    const raceKey = sanitizeSharedBotCacheKey(body.raceKey);
    if (!raceKey) {
      res.status(400).json({ error: 'Geçerli koşu anahtarı bulunamadı.' });
      return;
    }

    const userApiKey = sanitizeUserGeminiApiKey(req);
    const apiKey = userApiKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          'AI sonuç analizi için Gemini API anahtarı gerekli. GanyanBot bölümünden kendi ücretsiz API anahtarınızı bağlayabilirsiniz.',
      });
      return;
    }

    const winnerRaw = body.winner as Record<string, unknown>;
    const cleanPayload = {
      hippodromeName: sanitizeShortText(body.hippodromeName, 80) || 'Hipodrom',
      city: sanitizeShortText(body.city, 48) || 'Şehir',
      raceDate: sanitizeShortText(body.raceDate, 16) || '',
      raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(body.raceNumber, 1)))),
      raceTime: sanitizeShortText(body.raceTime, 16) || '',
      distance: sanitizeShortText(body.distance, 24) || '',
      distanceMeters: Math.max(800, Math.min(4000, Math.round(sanitizeNum(body.distanceMeters, 1400)))),
      surface: sanitizeShortText(body.surface, 24) || '',
      surfaceLabel: sanitizeShortText(body.surfaceLabel, 32) || '',
      raceType: sanitizeShortText(body.raceType, 60) || '',
      groupInfo: sanitizeShortText(body.groupInfo, 60) || '',
      paceScenario: sanitizeShortText(body.paceScenario, 100) || '',
      fieldAvgWeight: Number(clampNum(body.fieldAvgWeight, 45, 70, 56).toFixed(1)),
      fieldAvgHp: Number(clampNum(body.fieldAvgHp, 0, 150, 0).toFixed(1)),
      winner: {
        startNumber: sanitizeShortText(String(winnerRaw.startNumber ?? ''), 8),
        name: sanitizeShortText(winnerRaw.name, 60),
        age: sanitizeShortText(winnerRaw.age, 24),
        weight: Number(clampNum(winnerRaw.weight, 45, 70, 55).toFixed(1)),
        effectiveWeight: Number(clampNum(winnerRaw.effectiveWeight, 44, 70, 55).toFixed(1)),
        handicap: Math.round(clampNum(winnerRaw.handicap, 0, 150, 0)),
        son20: Math.round(clampNum(winnerRaw.son20, 0, 100, 0)),
        daysSinceLastRace: Math.round(clampNum(winnerRaw.daysSinceLastRace, 0, 999, 0)),
        lastSix: sanitizeShortText(winnerRaw.lastSix, 24),
        equipment: sanitizeShortText(winnerRaw.equipment, 32),
        jockey: sanitizeShortText(winnerRaw.jockey, 48),
        trainer: sanitizeShortText(winnerRaw.trainer, 48),
        ganyan: Number(clampNum(winnerRaw.ganyan, 0, 999, 0).toFixed(2)),
        agfPct: Number(clampNum(winnerRaw.agfPct, 0, 100, 0).toFixed(1)),
        agfRank: Math.round(clampNum(winnerRaw.agfRank, 0, 30, 0)),
        predictedRank: Math.round(clampNum(winnerRaw.predictedRank, 1, 30, 1)),
        predictedScore: Math.round(clampNum(winnerRaw.predictedScore, 0, 100, 50)),
        fundamentalRank: winnerRaw.fundamentalRank ? Math.round(sanitizeNum(winnerRaw.fundamentalRank, 0)) : null,
        safGucScore: winnerRaw.safGucScore ? Math.round(sanitizeNum(winnerRaw.safGucScore, 0)) : null,
        gallopCount: Math.round(clampNum(winnerRaw.gallopCount, 0, 50, 0)),
        pastRacesSummary: sanitizeShortText(winnerRaw.pastRacesSummary, 320),
      },
      deterministicFindings: Array.isArray(body.deterministicFindings)
        ? body.deterministicFindings.slice(0, 8).map((x) => sanitizeShortText(x, 220)).filter(Boolean)
        : [],
      runnersSnapshot: Array.isArray(body.runnersSnapshot)
        ? body.runnersSnapshot.slice(0, 14).map((item) => {
            const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
            return {
              officialRank: r.officialRank ? Math.round(sanitizeNum(r.officialRank, 0)) : null,
              startNumber: sanitizeShortText(String(r.startNumber ?? ''), 8),
              name: sanitizeShortText(r.name, 50),
              age: sanitizeShortText(r.age, 20),
              weight: Number(clampNum(r.weight, 45, 70, 56).toFixed(1)),
              effectiveWeight: Number(clampNum(r.effectiveWeight, 44, 70, 56).toFixed(1)),
              handicap: Math.round(clampNum(r.handicap, 0, 150, 0)),
              son20: Math.round(clampNum(r.son20, 0, 100, 0)),
              daysSinceLastRace: Math.round(clampNum(r.daysSinceLastRace, 0, 999, 0)),
              lastSix: sanitizeShortText(r.lastSix, 20),
              equipment: sanitizeShortText(r.equipment, 24),
              jockey: sanitizeShortText(r.jockey, 40),
              ganyan: Number(clampNum(r.ganyan, 0, 999, 0).toFixed(2)),
              agfPct: Number(clampNum(r.agfPct, 0, 100, 0).toFixed(1)),
              agfRank: Math.round(clampNum(r.agfRank, 0, 30, 0)),
              predictedRank: Math.round(clampNum(r.predictedRank, 0, 30, 0)),
              predictedScore: Math.round(clampNum(r.predictedScore, 0, 100, 0)),
              runningStyle: sanitizeShortText(r.runningStyle, 24) || 'Takipçi',
              margin: sanitizeShortText(r.margin, 32),
            };
          })
        : [],
    };

    try {
      const systemInstruction =
        'Sen TJK yarış sonuçlarını inceleyen dünya standartlarında bir veri bilimcisi ve kıdemli yarış baş eksperisin. ' +
        'Bir koşunun ardından modelin kazananı neden alt sıralarda bıraktığını teknik, fiziksel (kilo-mesafe-HP dengesi, takı, yaş gelişimi, koşu temposu, gizli yakın farklar) ve saha gerçekleriyle teşhis ediyorsun. ' +
        'Ürettiğin gelecek kuralları ve ağırlık önerileri KESİNLİKLE AGF veya Ganyan oranına dayanmamalı; yalnızca atın fiziksel ve koşu içi sinyallerine odaklanmalıdır.';

      const generated = await generateGeminiWithResilience({
        apiKey,
        prompt: buildPostRaceAutopsyPrompt(cleanPayload),
        systemInstruction,
        responseSchema: POST_RACE_AUTOPSY_SCHEMA,
        preferredThinkingLevel: ThinkingLevel.HIGH,
      });

      const parsed = JSON.parse(extractJsonText(generated.text)) as Record<string, unknown>;
      const nowMs = Date.now();
      const allowedPatterns = new Set([
        'LIGHTWEIGHT_HANDICAP',
        'CLASS_DROP_REBOUND',
        'EQUIPMENT_SWITCH',
        'HIDDEN_CLOSE_EFFORT',
        'PACE_COLLAPSE_CLOSER',
        'SPARSE_HISTORY_DEVELOPING',
        'OTHER',
      ]);
      const rawPattern = sanitizeShortText(parsed.patternTag, 40);
      const patternTag = allowedPatterns.has(rawPattern) ? rawPattern : 'OTHER';
      const rawSev = sanitizeShortText(parsed.surpriseSeverity, 16);
      const surpriseSeverity =
        rawSev === 'LOW' || rawSev === 'MODERATE' || rawSev === 'MAJOR'
          ? rawSev
          : cleanPayload.winner.predictedRank >= 6
            ? 'MAJOR'
            : cleanPayload.winner.predictedRank >= 4
              ? 'MODERATE'
              : 'LOW';

      const adjustments = sanitizeAiLearningAdjustments(parsed.adjustments);
      const confidence = Number(clampNum(parsed.confidence, 0.35, 0.98, 0.78).toFixed(2));
      const top1Runner = [...cleanPayload.runnersSnapshot].sort(
        (a, b) => Number(a.predictedRank || 99) - Number(b.predictedRank || 99)
      )[0];

      const learnedRule = {
        ruleId: `rule_${raceKey}`,
        raceKey,
        raceDate: cleanPayload.raceDate,
        city: cleanPayload.city,
        raceNumber: cleanPayload.raceNumber,
        raceType: `${cleanPayload.raceType} ${cleanPayload.groupInfo}`.trim(),
        surface: cleanPayload.surfaceLabel || cleanPayload.surface,
        distanceMeters: cleanPayload.distanceMeters,
        winnerName: cleanPayload.winner.name,
        winnerStartNumber: cleanPayload.winner.startNumber,
        winnerGanyan: cleanPayload.winner.ganyan,
        winnerAgfPct: cleanPayload.winner.agfPct,
        predictedRank: cleanPayload.winner.predictedRank,
        predictedScore: cleanPayload.winner.predictedScore,
        patternTag,
        ruleTitle: sanitizeShortText(parsed.ruleTitle, 90) || 'Yarış İçi Sürpriz Dersi',
        missedReasonSummary: sanitizeShortText(parsed.missedReasonSummary, 240) || '',
        futureGuidance: sanitizeShortText(parsed.futureGuidance, 320) || '',
        adjustments,
        confidence,
        createdAtMs: nowMs,
      };

      const autopsy = {
        raceKey,
        raceDate: cleanPayload.raceDate,
        hippoKey: sanitizeShortText(body.hippoKey, 64) || cleanPayload.city.toLowerCase(),
        city: cleanPayload.city,
        hippodromeName: cleanPayload.hippodromeName,
        raceNumber: cleanPayload.raceNumber,
        raceLabel: `${cleanPayload.raceNumber}. Koşu · ${cleanPayload.raceTime} · ${cleanPayload.distance} ${cleanPayload.surfaceLabel}`,
        winnerStartNumber: cleanPayload.winner.startNumber,
        winnerName: cleanPayload.winner.name,
        winnerWeight: cleanPayload.winner.weight,
        winnerHandicap: cleanPayload.winner.handicap,
        winnerGanyan: cleanPayload.winner.ganyan,
        winnerAgfPct: cleanPayload.winner.agfPct,
        predictedRank: cleanPayload.winner.predictedRank,
        predictedScore: cleanPayload.winner.predictedScore,
        top1PredictedName: top1Runner ? `#${top1Runner.startNumber} ${top1Runner.name}` : '-',
        surpriseSeverity,
        headline:
          sanitizeShortText(parsed.headline, 180) ||
          `#${cleanPayload.winner.startNumber} ${cleanPayload.winner.name} (${cleanPayload.winner.predictedRank}. Tahmin) koşuyu kazandı`,
        whyMissed: Array.isArray(parsed.whyMissed)
          ? parsed.whyMissed.slice(0, 6).map((x) => sanitizeShortText(x, 220)).filter(Boolean)
          : [],
        winnerHiddenSignals: Array.isArray(parsed.winnerHiddenSignals)
          ? parsed.winnerHiddenSignals.slice(0, 6).map((x) => sanitizeShortText(x, 200)).filter(Boolean)
          : [],
        narrativeAnalysis: sanitizeShortText(parsed.narrativeAnalysis, 650) || '',
        learnedRule,
        model: generated.model,
        analyzedAtMs: nowMs,
      };

      aiLearningMemory.autopsies[raceKey] = autopsy;
      const otherRules = aiLearningMemory.rules.filter((r) => r.raceKey !== raceKey);
      aiLearningMemory.rules = [learnedRule, ...otherRules].slice(0, 60);
      aiLearningMemory.activeAdjustments = recomputeServerAiAdjustments(aiLearningMemory.rules);
      aiLearningMemory.totalRacesAnalyzed = Math.max(
        aiLearningMemory.rules.length,
        Object.keys(aiLearningMemory.autopsies).length
      );
      aiLearningMemory.updatedAtMs = nowMs;

      await persistAiLearningToDisk();

      res.json({
        success: true,
        model: generated.model,
        autopsy,
        memory: aiLearningMemory,
      });
    } catch (err: unknown) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : classifyGeminiError(err).statusCode;
      const message =
        err instanceof Error && err.message && !err.message.trim().startsWith('{')
          ? err.message
          : classifyGeminiError(err).userMessage;

      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/race/ai-commentary', async (req, res) => {
    const ipKey = `race_ai_comm_${getClientIpKey(req)}`;
    if (!checkRateLimit(ipKey, 24, 60_000)) {
      res.status(429).json({ error: 'Çok sık yapay zeka spiker isteği gönderildi. Kısa süre bekleyin.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : null) as Record<
      string,
      unknown
    > | null;
    if (!body || !Array.isArray(body.runners) || body.runners.length === 0) {
      res.status(400).json({ error: 'Geçersiz koşu spiker verisi gönderildi.' });
      return;
    }

    const userApiKey = sanitizeUserGeminiApiKey(req);
    const apiKey = userApiKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'Yapay zeka spikeri için Gemini API anahtarı yapılandırılmamış.',
      });
      return;
    }

    const runners = body.runners.slice(0, 16).map((item, idx) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        number: Math.max(1, Math.min(30, Math.round(sanitizeNum(r.number, idx + 1)))),
        name: sanitizeShortText(r.name, 48) || `Safkan ${idx + 1}`,
        jockey: sanitizeShortText(r.jockey, 48) || 'Usta Jokey',
        style: sanitizeShortText(r.style, 24) || 'balanced',
        role: sanitizeShortText(r.role, 24) || 'PLASE',
        isPlayer: Boolean(r.isPlayer),
      };
    });

    const raceName = sanitizeShortText(body.raceName, 80) || 'Günün Koşusu';
    const hippodromeName = sanitizeShortText(body.hippodromeName, 64) || 'Hipodrom';
    const surfaceLabel = sanitizeShortText(body.surfaceLabel, 24) || 'Kum';
    const distanceMeters = Math.max(800, Math.min(3600, Math.round(sanitizeNum(body.distanceMeters, 1400))));
    const weatherLabel = sanitizeShortText(body.weatherLabel, 32) || 'Açık';
    const playerRunner = runners.find((r) => r.isPlayer) ?? runners[0];

    const commentarySchema = {
      type: Type.OBJECT,
      properties: {
        start: { type: Type.STRING },
        backstretch: { type: Type.STRING },
        finalTurn: { type: Type.STRING },
        stretchDuel: { type: Type.STRING },
        final200m: { type: Type.STRING },
        darkHorseCall: { type: Type.STRING },
        victoryCalls: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: [
        'start',
        'backstretch',
        'finalTurn',
        'stretchDuel',
        'final200m',
        'darkHorseCall',
        'victoryCalls',
      ],
    };

    const runnerSummary = runners
      .map(
        (r) =>
          `#${r.number} ${r.name} (Jokey: ${r.jockey}, Stil: ${r.style}, Rol: ${r.role}${r.isPlayer ? ' — OYUNCUNUN ATI' : ''})`
      )
      .join('\n');

    const prompt = [
      `Koşu: ${raceName} | Hipodrom: ${hippodromeName} | Mesafe: ${distanceMeters}m | Pist: ${surfaceLabel} | Hava: ${weatherLabel}`,
      `Oyuncunun Safkanı: #${playerRunner.number} ${playerRunner.name} (Jokey: ${playerRunner.jockey})`,
      `Katılımcılar:\n${runnerSummary}`,
      ``,
      `Görev: Gerçek bir Türk TJK yarış spikeri heyecanı ve akıcılığıyla bu koşuya özel kısa, vurucu ve sesli okunmaya uygun Türkçe spiker cümleleri yaz.`,
      `Önemli kurallar:`,
      `- Her bölüm 1-2 kısa, nefes nefese ve akıcı cümle olsun (en fazla 150 karakter).`,
      `- Atların gerçek isimleriyle birlikte mutlaka jokey isimlerini de söyle (ör: "${playerRunner.name}, jokeyi ${playerRunner.jockey} ile...").`,
      `- start: Kapı açılışı ve ilk liderlik mücadelesi.`,
      `- backstretch: Karşı düzlükte tempo, ön grup ve jokey taktiği.`,
      `- finalTurn: Son viraja girerken viraj dengesi ve dıştan/içten sokulan isimler.`,
      `- stretchDuel: Düzlüğe çıkınca kamçıların konuştuğu omuz omuza düello.`,
      `- final200m: Son 200 metrede fotofiniş öncesi doruk heyecanı.`,
      `- darkHorseCall: Oyuncunun atı (#${playerRunner.number} ${playerRunner.name} / ${playerRunner.jockey}) veya sürpriz safkanın kritik atağı.`,
      `- victoryCalls: 3 adet genel zafer/fotofiniş anonsu şablonu (içinde kazananı temsilen "${playerRunner.name}" ve rakibi ile jokeylerinin adını geçiren heyecanlı seçenekler ve son cümle alternatifleri).`,
    ].join('\n');

    try {
      const generated = await generateGeminiWithResilience({
        apiKey,
        prompt,
        systemInstruction:
          'Sen Türkiye’nin en deneyimli hipodrom canlı yarış spikerisin. Gerçekçi, ritmik, at ve jokey isimlerini net vurgulayan, sesli yayına uygun akıcı Türkçe spiker metinleri üretirsin. Sadece geçerli JSON döndür.',
        responseSchema: commentarySchema,
        preferredThinkingLevel: ThinkingLevel.LOW,
      });

      const parsed = JSON.parse(extractJsonText(generated.text)) as {
        start?: string;
        backstretch?: string;
        finalTurn?: string;
        stretchDuel?: string;
        final200m?: string;
        darkHorseCall?: string;
        victoryCalls?: string[];
      };

      res.json({
        success: true,
        model: generated.model,
        script: {
          start: sanitizeShortText(parsed.start, 220),
          backstretch: sanitizeShortText(parsed.backstretch, 220),
          finalTurn: sanitizeShortText(parsed.finalTurn, 220),
          stretchDuel: sanitizeShortText(parsed.stretchDuel, 220),
          final200m: sanitizeShortText(parsed.final200m, 220),
          darkHorseCall: sanitizeShortText(parsed.darkHorseCall, 220),
          victoryCalls: Array.isArray(parsed.victoryCalls)
            ? parsed.victoryCalls.slice(0, 4).map((x) => sanitizeShortText(x, 220)).filter(Boolean)
            : [],
        },
      });
    } catch (err: unknown) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : classifyGeminiError(err).statusCode;
      const message =
        err instanceof Error && err.message && !err.message.trim().startsWith('{')
          ? err.message
          : classifyGeminiError(err).userMessage;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/race/ai-tts', async (req, res) => {
    const ipKey = `race_ai_tts_${getClientIpKey(req)}`;
    if (!checkRateLimit(ipKey, 36, 60_000)) {
      res.status(429).json({ error: 'Çok sık spiker seslendirme isteği gönderildi.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : null) as Record<
      string,
      unknown
    > | null;
    const rawText = sanitizeShortText(body?.text, 340);
    if (!rawText || rawText.length < 3) {
      res.status(400).json({ error: 'Seslendirilecek spiker metni boş olamaz.' });
      return;
    }

    const userApiKey = sanitizeUserGeminiApiKey(req);
    const apiKey = userApiKey || (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'Spiker seslendirmesi için Gemini API anahtarı yapılandırılmamış.',
      });
      return;
    }

    const emotion = sanitizeShortText(body?.emotion, 32) || 'charged';
    const voiceStyle =
      emotion === 'neck_and_neck_frenzy' || emotion === 'victory_photo'
        ? 'Breathless, thrilled Turkish horse racing TV announcer calling a photo-finish duel with rising pitch and urgency'
        : emotion === 'victory_dominant' || emotion === 'victory_record'
          ? 'Triumphant, passionate Turkish sports announcer celebrating a decisive finish line victory'
          : emotion === 'charged'
            ? 'Excited, urgent Turkish horse racing announcer building momentum down the homestretch'
            : 'Crisp, energetic Turkish live horse racing broadcaster with clear horse and jockey articulation';

    try {
      const ttsClient = getTtsAiClient(apiKey);
      let lastErr: unknown = null;
      let audioData: string | undefined;
      let mimeType = 'audio/wav';

      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response = await ttsClient.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: rawText,
                    speechMetadata: {
                      style: voiceStyle,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Charon' },
                },
              },
            },
          });

          const inlinePart = response.candidates?.[0]?.content?.parts?.find(
            (p) => Boolean(p?.inlineData?.data)
          )?.inlineData;
          if (inlinePart?.data) {
            audioData = inlinePart.data;
            mimeType = inlinePart.mimeType || 'audio/wav';
            break;
          }
          lastErr = new Error('Spiker ses verisi boş döndü.');
        } catch (err) {
          lastErr = err;
          const classified = classifyGeminiError(err);
          if (!classified.transient || attempt >= 2) {
            throw err;
          }
          await sleepMs(450);
        }
      }

      if (!audioData) {
        throw lastErr || new Error('Spiker seslendirmesi üretilemedi.');
      }

      res.json({
        success: true,
        mimeType,
        audioBase64: audioData,
      });
    } catch (err: unknown) {
      const statusCode =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : classifyGeminiError(err).statusCode;
      const message =
        err instanceof Error && err.message && !err.message.trim().startsWith('{')
          ? err.message
          : classifyGeminiError(err).userMessage;
      res.status(statusCode).json({ error: message });
    }
  });


  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            // Vite emits content-hashed files here, so they can be cached forever.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(glb|png|jpe?g|svg|ico)$/i.test(filePath)) {
            // Un-hashed static assets: cache for a day, then revalidate.
            res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.use('/api', (_req, res) => {
      res.status(404).json({ success: false, error: 'Bulunamadı.' });
    });
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
