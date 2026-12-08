import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  } else if (pathStr.startsWith('/feed-relay')) {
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

function isUpstreamGatewayErrorBody(body: string): boolean {
  if (!body || body.length < 400) {
    return /504 Gateway Time-out|502 Bad Gateway|503 Service|<title>\s*(403|404|502|503|504)\b|Access Denied/i.test(
      body
    );
  }
  return false;
}

async function fetchUpstreamWithFallback(
  targetUrl: string,
  useRelayFallback: boolean,
  hedgeAfterMs = 950
): Promise<{ ok: boolean; status: number; body: string }> {
  const existing = inFlightUpstreamRequests.get(targetUrl);
  if (existing) return existing;

  const tryOne = async (
    u: string,
    timeoutMs: number,
    isRelayCall: boolean
  ): Promise<{ ok: boolean; status: number; body: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = isRelayCall
        ? { Accept: 'application/json, text/html, text/plain, */*' }
        : {
            Accept: 'text/html,application/xhtml+xml,application/json,text/plain,*/*',
            'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          };
      const resp = await fetch(u, { signal: controller.signal, headers });
      const body = await resp.text();
      const valid = resp.ok && body.length > 0 && !isUpstreamGatewayErrorBody(body);
      return { ok: valid, status: resp.status, body: valid ? body : '' };
    } catch {
      return { ok: false, status: 502, body: '' };
    } finally {
      clearTimeout(timer);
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

function buildCalibrationSyncPrompt(payload: CalibrationSyncRequestBody): string {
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
    `Hipodrom, Pist/Mesafe Karakteri, Ara Dönüşü & Bot Öğrenim Özeti:\n${deepLines}`,
    ``,
    `Bugünkü Aktif Bülten Özeti: ${payload.activeBulletinSummary || 'Standart program'}`,
    ``,
    `Görev (Yapay Zeka Gücü + Usta Yarışçı / İnsani His Birleşimi):`,
    `1) Tüm bu geçmiş veri, hipodrom/pist karakteri ve sapma nedenlerini GanyanBot uzmanlığı ve usta bir yarışçının sezgisiyle okuyup 6 çekirdek ağırlığı (sınırlar: agf 6-24, formClose 14-32, layoffTarget 8-22, speedGalop 12-30, handicapCity 12-30, synergy 8-22; toplam=100) ve 6 hassas kalibrasyon ayarını (agfCeilingPct 8-26, surpriseSensitivity 40-95, kosuGormeSensitivity 45-95, gallopSharpnessWeight 45-95, conditionFitSensitivity 45-95, chalkPenaltyStrength 35-90, softmaxTemperature 0.70-1.25) ince ayarla.`,
    `2) Yüksek AGF favorilerinin şiştiği, 1+ ay ara sonrası koşu görüp açılan/kendi jokeyinin idman yaptığı/HP-kilo verimi yüksek düşük AGF atların kazandığı sapmalara göre denge kur; ancak LogLoss kalibrasyonunu bozacak uç değerlere kaçma.`,
    `3) 'humanIntuitionNotes' alanına sanki hipodrom tribününden bülteni okuyan tecrübeli bir handicapper gibi 3-4 net insani sezgi/taktik okuma yaz ve 'emphasisDirections' içinde yapılan ağırlık tercihlerini şeffafça açıkla.`,
  ].join('\n');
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
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.LOW,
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', apiSecurityMiddleware);
  app.use(express.json({ limit: '2mb' }));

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
  const sharedLockedTemplates = new Map<string, Record<string, unknown>>();
  try {
    const rawLockTpl = await fs.readFile(SHARED_LOCKED_TEMPLATES_PATH, 'utf8');
    const parsedLockTpl = JSON.parse(rawLockTpl) as Record<string, unknown>;
    if (parsedLockTpl && typeof parsedLockTpl === 'object') {
      const cutoffYmd = getServerRetentionCutoffYmd(HISTORY_RETENTION_DAYS);
      Object.entries(parsedLockTpl).forEach(([k, v]) => {
        if (
          /^[a-zA-Z0-9_-]{4,128}$/.test(k) &&
          v &&
          typeof v === 'object' &&
          typeof (v as Record<string, unknown>).dateStr === 'string' &&
          ((v as Record<string, unknown>).dateStr as string) >= cutoffYmd
        ) {
          sharedLockedTemplates.set(k, v as Record<string, unknown>);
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
      return {
        horseId: sanitizeShortText(pk.horseId, 64),
        startNumber: sanitizeShortText(String(pk.startNumber ?? ''), 10),
        horseName: sanitizeShortText(pk.horseName, 60),
        score: Math.round(clampNum(pk.score, 0, 200, 0)),
        role: sanitizeShortText(pk.role, 24) || 'Aday',
      };
    };

    const sanitizeTemplates = rawTemplates
      .map((tpl) => {
        const t = (tpl && typeof tpl === 'object' ? tpl : {}) as Record<string, unknown>;
        const id = t.id === 'ekonomik' || t.id === 'genis' || t.id === 'riskli' ? t.id : null;
        const legs = Array.isArray(t.legs) ? t.legs.slice(0, 6) : [];
        if (!id || legs.length !== 6) return null;
        return {
          id,
          title: sanitizeShortText(t.title, 60) || id,
          styleTag: sanitizeShortText(t.styleTag, 40) || id,
          description: sanitizeShortText(t.description, 160),
          riskNote: sanitizeShortText(t.riskNote, 120),
          combinationCount: Math.max(1, Math.min(50000, Math.round(sanitizeNum(t.combinationCount, 1)))),
          legs: legs.map((lg, idx) => {
            const l = (lg && typeof lg === 'object' ? lg : {}) as Record<string, unknown>;
            const picks = Array.isArray(l.picks) ? l.picks.slice(0, 14).map(sanitizeHorsePick) : [];
            return {
              raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(l.raceNumber, idx + 1)))),
              raceTime: sanitizeShortText(l.raceTime, 16) || '00:00',
              distanceMeters: Math.max(400, Math.min(5000, Math.round(sanitizeNum(l.distanceMeters, 1400)))),
              surfaceLabel: sanitizeShortText(l.surfaceLabel, 32) || '-',
              isBanko: Boolean(l.isBanko),
              picks,
            };
          }),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (sanitizeTemplates.length === 0) return null;

    const scratchSwaps = Array.isArray(obj.scratchSwaps)
      ? obj.scratchSwaps.slice(0, 40).map((sw) => {
          const s = (sw && typeof sw === 'object' ? sw : {}) as Record<string, unknown>;
          return {
            templateId: sanitizeShortText(s.templateId, 20),
            raceNumber: Math.max(1, Math.min(20, Math.round(sanitizeNum(s.raceNumber, 1)))),
            removedHorseId: sanitizeShortText(s.removedHorseId, 64),
            removedStartNumber: sanitizeShortText(String(s.removedStartNumber ?? ''), 10),
            removedHorseName: sanitizeShortText(s.removedHorseName, 60),
            addedHorseId: sanitizeShortText(s.addedHorseId, 64),
            addedStartNumber: sanitizeShortText(String(s.addedStartNumber ?? ''), 10),
            addedHorseName: sanitizeShortText(s.addedHorseName, 60),
            swappedAtMs:
              typeof s.swappedAtMs === 'number' && Number.isFinite(s.swappedAtMs) && s.swappedAtMs > 0
                ? s.swappedAtMs
                : Date.now(),
          };
        })
      : [];

    return {
      lockKey,
      dateStr,
      hippoKey: sanitizeShortText(obj.hippoKey, 64),
      hippodromeName: sanitizeShortText(obj.hippodromeName, 100),
      window: win,
      windowLabel: sanitizeShortText(obj.windowLabel, 80) || 'Altılı Ganyan',
      firstRaceTime: sanitizeShortText(obj.firstRaceTime, 16),
      firstRaceUtcMs: Math.round(sanitizeNum(obj.firstRaceUtcMs, 0)),
      lockTriggerUtcMs: Math.round(sanitizeNum(obj.lockTriggerUtcMs, 0)),
      lockedAtMs:
        typeof obj.lockedAtMs === 'number' && Number.isFinite(obj.lockedAtMs) && obj.lockedAtMs > 0
          ? obj.lockedAtMs
          : Date.now(),
      lockedAtLabel: sanitizeShortText(obj.lockedAtLabel, 32),
      lastScratchUpdateAtMs:
        typeof obj.lastScratchUpdateAtMs === 'number' &&
        Number.isFinite(obj.lastScratchUpdateAtMs) &&
        obj.lastScratchUpdateAtMs > 0
          ? obj.lastScratchUpdateAtMs
          : undefined,
      scratchSwaps,
      templates: sanitizeTemplates,
    };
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
    const hedgeMs = ch === 'history' || ch === 'gallop' || ch === 'results-html' ? 750 : 1400;
    const upstream = await fetchUpstreamWithFallback(target.url, useRelay, hedgeMs);
    if (!upstream.ok || !upstream.body) {
      // Never forward upstream 401/403 so browser client does not trip session-wide auth/circuit blockers
      const safeStatus = upstream.status === 404 ? 404 : 502;
      res.status(safeStatus).json({
        error: 'Veri servisi geçici olarak yanıt veremedi.',
      });
      return;
    }

    let ttlMs = 0;
    if (ch === 'history' || ch === 'gallop') ttlMs = 15 * 60 * 1000;
    else if (ch === 'sonuclar') ttlMs = 10 * 60 * 1000;
    else if (ch === 'results-html') ttlMs = 2 * 60 * 1000;
    else if (ch === 'weather') ttlMs = 60 * 1000;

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

  const inFlightBotAnalyses = new Map<
    string,
    Promise<{ mode: 'altili' | 'race'; model: string; generatedAt: number; result: unknown }>
  >();

  app.post('/api/ganyanbot/analyze', async (req, res) => {
    const cacheKey = sanitizeSharedBotCacheKey(req.body?.cacheKey);
    const forceRefresh = Boolean(req.body?.forceRefresh) && isValidAdminSession(req);
    if (cacheKey && !forceRefresh) {
      const cached = sharedBotCache.get(cacheKey);
      if (cached && cached.result) {
        res.json({
          success: true,
          cached: true,
          locked: true,
          mode: cached.mode,
          model: typeof cached.usedModel === 'string' ? cached.usedModel : undefined,
          generatedAt: Number(cached.generatedAt || Date.now()),
          result: cached.result,
        });
        return;
      }
      const pending = inFlightBotAnalyses.get(cacheKey);
      if (pending) {
        try {
          const done = await pending;
          res.json({
            success: true,
            cached: true,
            locked: true,
            mode: done.mode,
            model: done.model,
            generatedAt: done.generatedAt,
            result: done.result,
          });
          return;
        } catch {
          // Fall through if the first request failed
        }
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

    const isAltili = payload.mode === 'altili';
    const runTask = async () => {
      const systemInstruction =
        'Sen Türkiye Jokey Kulübü (TJK) yarışları konusunda Türkiye çapında otorite sayılan, veriye dayalı nicel analizini tecrübeli bir yarışçının yüksek sezgisi ve insani hissiyle birleştiren profesyonel bir at yarışı baş eksperi (GanyanBot) ve Altılı Ganyan kurgulayıcısısın. ' +
        'Her atı incelerken özellikle KOŞU TAKVİMİNE (son 30-60 günlük yük, kaç günde bir koşup dinlendiği, başarılı olduğu KGS aralığı, 30/45+ gün ara dönüşünde koşu görmüşlük penceresi) ve BUGÜNKÜ RAKİPLERLE ARASINDAKİ FARKA (Saf Güç puanı ve sırası, sn/100m hız farkı, HP/kilo verimliliği, ortak koşulardaki H2H üstünlükleri) tam hakimiyet göster. ' +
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

      const parsed = JSON.parse(generated.text);
      const generatedAt = Date.now();

      if (cacheKey) {
        const storedEntry = sanitizeSharedBotEntry(
          {
            mode: payload.mode,
            cacheKey,
            dateStr: payload.dateStr,
            hippoKey: sanitizeShortText(req.body?.hippoKey, 64),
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

    const activePromise = runTask();
    if (cacheKey && !forceRefresh) {
      inFlightBotAnalyses.set(cacheKey, activePromise);
    }

    try {
      const done = await activePromise;
      res.json({
        success: true,
        cached: false,
        locked: Boolean(cacheKey),
        mode: done.mode,
        model: done.model,
        generatedAt: done.generatedAt,
        result: done.result,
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
    } finally {
      if (cacheKey && inFlightBotAnalyses.get(cacheKey) === activePromise) {
        inFlightBotAnalyses.delete(cacheKey);
      }
    }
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
      const systemInstruction =
        'Sen TJK yarışları için niceliksel kalibrasyon mühendisi, GanyanBot baş analisti ve yılların saha tecrübesine sahip usta bir yarış yorumcususun. ' +
        '20 günlük Walk-Forward istatistiklerini, hipodrom/pist karakterini, ara dönüşü ve jokey idman verilerini, kazanan DNA özelliklerini ve sapma kök nedenlerini hem matematiksel titizlik (LogLoss/ECE) hem de insani yarış hissiyle okuyarak ' +
        'koşu görmüş, dereceli, idmanlı ve uygun şartlı sürprizleri yakalayan dengeli parametreler ve net sezgisel notlar üret.';

      const generated = await generateGeminiWithResilience({
        apiKey,
        prompt: buildCalibrationSyncPrompt(payload),
        systemInstruction,
        responseSchema: CALIBRATION_SYNC_SCHEMA,
        preferredThinkingLevel: ThinkingLevel.HIGH,
      });

      const parsed = JSON.parse(generated.text) as {
        coreWeights?: Record<string, number>;
        advancedKnobs?: Record<string, number>;
        strategySummary?: string;
        emphasisDirections?: string[];
        humanIntuitionNotes?: string[];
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

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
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
