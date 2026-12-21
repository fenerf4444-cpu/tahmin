import {
  AlgorithmSettings,
  AltiliPayoutInfo,
  BreedType,
  DEFAULT_ALGORITHM_SETTINGS,
  FullResponse,
  GallopRecord,
  Hippodrome,
  Horse,
  HorseHistoryData,
  HourlyWeatherMetrics,
  IngestMode,
  OfficialHorseResult,
  PastRace,
  Race,
  StewardsIncident,
  SurfaceStat,
  TjkDiscoveredLink,
  WeatherInfo,
} from '../types';
import {
  parseRaceTimeToSeconds,
  parseTurkishDateTimestamp,
  scoreRaceHorses,
} from './scoringEngine';
import {
  buildHippodromeSurfaceBenchmarks,
  calendarDaysBetween,
  filterPastRacesBeforeRace,
  parseCalendarDateUtcMs,
  parseMarginToSeconds,
  sortPastRacesNewestFirst,
} from './racingMetrics';
import type { IntelligenceContext } from './raceIntelligence';
import { fetchHippodromeHourlyWeather } from './weatherService';
import {
  parseStewardsAndLinksFromHtml,
  parseStewardsFromResultsJson,
} from './stewardsParser';
import {
  getSamePoolAgfDrift,
  getSamePoolLogitDrift,
  loadAllCachedHorseHistories,
  loadCachedHorseHistory,
  recordMarketSnapshot,
  saveCachedHorseHistory,
} from './localDb';
import {
  discoverTjkLinks,
  fnv1aHash,
  politeFetchText,
  recordDataQualityLog,
  updateProviderStatus,
} from './providerContract';

// --- CONFIG (Opaque feed channels; actual upstream URLs stay strictly server-side) ---
export const TJK_BASE = 'feed://program';
export const TJK_HISTORY_HTML = 'feed://history?id=';
export const TJK_GALLOP_HTML = 'feed://gallop?id=';
export const TJK_SONUCLAR_BASE = 'feed://sonuclar';
export const TJK_RESULTS_HTML_BASE = 'feed://results-html';

const horseHistoryCache = new Map<string, HorseHistoryData>();
const historyEnrichedSet = new Set<string>();
const inFlightHistory = new Map<string, Promise<HorseHistoryData>>();
const inFlightRawHistory = new Map<string, Promise<HorseHistoryData>>();
const dayYarislarCache = new Map<string, Promise<any[]>>();
const dayHippoResultsCache = new Map<string, Promise<Map<string, any>>>();

let warmHistoryPromise: Promise<void> | null = null;
export function warmHorseHistoryCacheFromDb(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (warmHistoryPromise) return warmHistoryPromise;
  warmHistoryPromise = loadAllCachedHorseHistories(800)
    .then((entries) => {
      entries.forEach((entry) => {
        if (!entry?.horseId) return;
        const existing = horseHistoryCache.get(entry.horseId);
        if (!existing || (entry.fetchedAt || 0) > (existing.fetchedAt || 0)) {
          horseHistoryCache.set(entry.horseId, entry);
          if (
            entry.pastRaces.some(
              (pr) => pr.margin !== undefined || pr.fieldAvgHp !== undefined || pr.raceSon800 !== undefined
            )
          ) {
            historyEnrichedSet.add(entry.horseId);
          }
        }
      });
    })
    .catch(() => {});
  return warmHistoryPromise;
}

if (typeof window !== 'undefined') {
  void warmHorseHistoryCacheFromDb();
}

export const getDateString = (offset = 0): string => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      const target = new Date(Date.UTC(y, m - 1, d + offset));
      const yy = target.getUTCFullYear();
      const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(target.getUTCDate()).padStart(2, '0');
      return `${yy}${mm}${dd}`;
    }
  } catch {
    // Fallback below if Intl fails
  }
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
};

export function toTitleCase(str: any): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .toLocaleLowerCase('tr-TR')
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase('tr-TR') + word.slice(1))
    .join(' ');
}

function extract(obj: any, keys: string[], defaultVal: any = ''): any {
  if (!obj) return defaultVal;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  }
  return defaultVal;
}

export function parseNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (typeof val === 'string') {
    const dotCount = (val.match(/\./g) || []).length;
    if (dotCount === 1 && !val.includes(',')) {
      const direct = parseFloat(val);
      return isNaN(direct) ? 0 : direct;
    }
    const cleaned = val.replace(/\./g, '').replace(',', '.').trim();
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function parseCoatColor(ageStr: string): Horse['coatColor'] {
  const s = (ageStr || '').toLocaleLowerCase('tr-TR').trim();
  if (!s) return 'doru';
  if (s.includes('yağız doru') || s.includes('yagiz doru') || s.includes('koyu doru') || /\byd\b/.test(s) || /\d+\s*y\s*yd/.test(s)) {
    return 'yağız-doru';
  }
  if (s.includes('yağız') || s.includes('yagiz') || /\by\b/.test(s) || /\d+\s*y\s*y[dea]?$/.test(s) || s.includes(' y ')) {
    return 'yağız';
  }
  if (
    s.includes('kır') ||
    s.includes('kir') ||
    s.includes('boz') ||
    /\bk\b/.test(s) ||
    /\d+\s*y\s*k[dea]?$/.test(s) ||
    s.includes(' k ')
  ) {
    return 'kır';
  }
  if (
    /\bal\b/.test(s) ||
    s.includes('kula') ||
    /\ba\b/.test(s) ||
    /\d+\s*y\s*a[dea]?$/.test(s) ||
    s.includes(' a ')
  ) {
    return 'al';
  }
  return 'doru';
}

function detectSurfaceType(surfaceStr: string): PastRace['surfaceType'] {
  const s = (surfaceStr || '').toUpperCase();
  if (s.includes('ÇİM') || s.includes('CIM') || s.startsWith('Ç:') || s.startsWith('C:')) return 'ÇİM';
  if (s.includes('SENTETİK') || s.includes('SENTETIK') || s.startsWith('S:')) return 'SENTETİK';
  if (s.includes('KUM') || s.startsWith('K:')) return 'KUM';
  return 'DİĞER';
}

/**
 * Explicit canonical Breed classification: NEVER mix Arabian and Thoroughbred priors.
 */
export function inferBreed(raceText: string, ageOrBreedHint?: string): BreedType {
  const combined = `${raceText || ''} ${ageOrBreedHint || ''}`.toLocaleLowerCase('tr-TR');
  if (
    /\b(arap|dhö|dht|dhöw)\b/i.test(combined) ||
    combined.includes('arap') ||
    /\b\d+\s*y\s*(k|d|a|y)\s*a\b/i.test(combined)
  ) {
    return 'Arap';
  }
  if (
    /\b(ing|ingiliz)\b/i.test(combined) ||
    combined.includes('ingiliz') ||
    combined.includes('i̇ngiliz') ||
    /\b\d+\s*y\s*(d|a|y|k)\s*i\b/i.test(combined) ||
    /thoroughbred/i.test(combined)
  ) {
    return 'İngiliz';
  }
  return 'Bilinmiyor';
}

function inferProviderIdForUrl(targetUrl: string): string {
  if (targetUrl.includes('/sonuclar/') || targetUrl.startsWith('feed://sonuclar')) return 'tjk_ebayi_sonuclar';
  if (targetUrl.includes('/program/') || targetUrl.startsWith('feed://program')) return 'tjk_ebayi_program';
  if (targetUrl.includes('AtKosuBilgileri') || targetUrl.startsWith('feed://history')) return 'tjk_at_kosu';
  if (targetUrl.includes('IdmanIstatistikleri') || targetUrl.startsWith('feed://gallop')) return 'tjk_idman';
  if (targetUrl.includes('GunlukYarisSonuclari') || targetUrl.startsWith('feed://results-html')) return 'tjk_sonuc_html';
  return 'tjk_ebayi_program';
}

function buildClientOrTestFeedRequest(targetUrl: string): { url: string; headers?: Record<string, string> } {
  const isBrowser = typeof window !== 'undefined';

  if (targetUrl.startsWith('feed://program/')) {
    const p = targetUrl.slice('feed://program/'.length);
    if (isBrowser) {
      return {
        url: `/api/feed-relay?ch=program&p=${encodeURIComponent(p)}`,
        headers: { 'X-GanyanRadar-Client': '1' },
      };
    }
    return { url: `https://internal-feed.local/program/${p}` };
  }

  if (targetUrl.startsWith('feed://sonuclar/')) {
    const p = targetUrl.slice('feed://sonuclar/'.length);
    if (isBrowser) {
      return {
        url: `/api/feed-relay?ch=sonuclar&p=${encodeURIComponent(p)}`,
        headers: { 'X-GanyanRadar-Client': '1' },
      };
    }
    return { url: `https://internal-feed.local/sonuclar/${p}` };
  }

  if (targetUrl.startsWith('feed://history?id=')) {
    const id = targetUrl.slice('feed://history?id='.length);
    if (isBrowser) {
      return {
        url: `/api/feed-relay?ch=history&id=${encodeURIComponent(id)}`,
        headers: { 'X-GanyanRadar-Client': '1' },
      };
    }
    return { url: `https://internal-feed.local/history?id=${encodeURIComponent(id)}` };
  }

  if (targetUrl.startsWith('feed://gallop?id=')) {
    const id = targetUrl.slice('feed://gallop?id='.length);
    if (isBrowser) {
      return {
        url: `/api/feed-relay?ch=gallop&id=${encodeURIComponent(id)}`,
        headers: { 'X-GanyanRadar-Client': '1' },
      };
    }
    return { url: `https://internal-feed.local/gallop?id=${encodeURIComponent(id)}` };
  }

  if (targetUrl.startsWith('feed://results-html?')) {
    const qs = targetUrl.slice('feed://results-html?'.length);
    if (isBrowser) {
      return {
        url: `/api/feed-relay?ch=results-html&${qs}`,
        headers: { 'X-GanyanRadar-Client': '1' },
      };
    }
    return { url: `https://internal-feed.local/results-html?${qs}` };
  }

  return { url: targetUrl };
}

// --- NETWORK LAYER (RATE-LIMITED + CIRCUIT-BREAKER) ---

export interface TjkFetchOverrides {
  timeoutMs?: number;
  max5xxRetries?: number;
  minIntervalMs?: number;
  maxConcurrency?: number;
}

function inferHostKeyForProvider(providerId: string): string {
  if (providerId === 'tjk_at_kosu' || providerId === 'tjk_idman' || providerId === 'tjk_sonuc_html') {
    return 'tjk_html';
  }
  if (providerId === 'tjk_ebayi_sonuclar') {
    return 'tjk_sonuclar';
  }
  return 'tjk_program';
}

export async function fetchTextFromTJK(
  targetUrl: string,
  overrides?: TjkFetchOverrides
): Promise<string | null> {
  const providerId = inferProviderIdForUrl(targetUrl);
  const reqTarget = buildClientOrTestFeedRequest(targetUrl);
  const isBrowser = typeof window !== 'undefined';
  const outcome = await politeFetchText(reqTarget.url, {
    providerId,
    hostKey: inferHostKeyForProvider(providerId),
    timeoutMs: overrides?.timeoutMs ?? 15000,
    max5xxRetries: overrides?.max5xxRetries ?? 1,
    minIntervalMs: overrides?.minIntervalMs ?? (isBrowser ? 0 : 20),
    maxConcurrency: overrides?.maxConcurrency ?? (isBrowser ? 10 : 8),
    headers: reqTarget.headers,
  });
  return outcome.ok ? outcome.text : null;
}

export async function fetchJsonFromTJK(
  targetUrl: string,
  overrides?: TjkFetchOverrides
): Promise<any> {
  const providerId = inferProviderIdForUrl(targetUrl);
  const text = await fetchTextFromTJK(targetUrl, overrides);
  if (!text) return null;
  try {
    const data = JSON.parse(text);
    if (data && typeof data.contents === 'string') {
      try {
        return JSON.parse(data.contents);
      } catch {
        updateProviderStatus(providerId, 'SCHEMA_CHANGED', 200);
        return null;
      }
    }
    return data;
  } catch {
    updateProviderStatus(providerId, 'SCHEMA_CHANGED', 200);
    recordDataQualityLog({
      providerId,
      quality: 'D',
      message: 'Beklenen JSON yanıtı ayrıştırılamadı (şema değişikliği olabilir).',
      errors: ['JSON parse error'],
    });
    return null;
  }
}

// --- PARSERS ---

function decodeHtmlEntities(str: string): string {
  return (str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities((html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

interface ParsedHtmlTableRow {
  cells: string[];
  cellHtmls: string[];
}

interface ParsedHtmlTable {
  id: string;
  tbodyRows: ParsedHtmlTableRow[];
}

function extractHtmlTablesPure(html: string): ParsedHtmlTable[] {
  const tables: ParsedHtmlTable[] = [];
  const tableRe = /<table\b([^>]*)>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRe.exec(html)) !== null) {
    const attrs = tm[1] || '';
    const inner = tm[2] || '';
    const idMatch = attrs.match(/\bid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const id = (idMatch?.[1] || idMatch?.[2] || idMatch?.[3] || '').trim();

    const tbodyMatch = inner.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i);
    const bodyHtml = tbodyMatch ? tbodyMatch[1] : inner;

    const tbodyRows: ParsedHtmlTableRow[] = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = trRe.exec(bodyHtml)) !== null) {
      const rowHtml = rm[1] || '';
      const cells: string[] = [];
      const cellHtmls: string[] = [];
      const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = tdRe.exec(rowHtml)) !== null) {
        const cHtml = cm[1] || '';
        cellHtmls.push(cHtml);
        cells.push(stripHtmlTags(cHtml));
      }
      if (cells.length > 0) {
        tbodyRows.push({ cells, cellHtmls });
      }
    }
    tables.push({ id, tbodyRows });
  }
  return tables;
}

export function parseAtKosuBilgileriHTML(html: string): {
  pastRaces: PastRace[];
  surfaceStats: SurfaceStat[];
  discoveredLinks: TjkDiscoveredLink[];
} {
  const discoveredLinks = discoverTjkLinks(html, TJK_HISTORY_HTML);
  const surfaceStats: SurfaceStat[] = [];
  const pastRaces: PastRace[] = [];

  let summaryRows: ParsedHtmlTableRow[] = [];
  let queryRows: ParsedHtmlTableRow[] = [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));
    const summaryTable = tables.find((t) => t.id !== 'queryTable');
    if (summaryTable) {
      const sTrs = summaryTable.querySelectorAll('tbody tr');
      const rowsList = sTrs.length > 0 ? Array.from(sTrs) : Array.from(summaryTable.querySelectorAll('tr'));
      summaryRows = rowsList.map((tr) => {
        const tds = Array.from(tr.querySelectorAll('td'));
        return {
          cells: tds.map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim()),
          cellHtmls: tds.map((td) => td.innerHTML || ''),
        };
      });
    }
    const queryTable = doc.getElementById('queryTable') || tables[1];
    if (queryTable) {
      const qTrs = queryTable.querySelectorAll('tbody tr');
      const rowsList = qTrs.length > 0 ? Array.from(qTrs) : Array.from(queryTable.querySelectorAll('tr'));
      queryRows = rowsList.map((tr) => {
        const tds = Array.from(tr.querySelectorAll('td'));
        return {
          cells: tds.map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim()),
          cellHtmls: tds.map((td) => td.innerHTML || tr.innerHTML || ''),
        };
      });
    }
  } else {
    const tables = extractHtmlTablesPure(html);
    const summaryTable = tables.find((t) => t.id !== 'queryTable');
    if (summaryTable) summaryRows = summaryTable.tbodyRows;
    const queryTable = tables.find((t) => t.id === 'queryTable') || tables[1];
    if (queryTable) queryRows = queryTable.tbodyRows;
  }

  summaryRows.forEach(({ cells }) => {
    if (cells.length >= 8) {
      const starts = parseInt(cells[1], 10) || 0;
      const firsts = parseInt(cells[2], 10) || 0;
      const seconds = parseInt(cells[3], 10) || 0;
      const thirds = parseInt(cells[4], 10) || 0;
      const fourths = parseInt(cells[5], 10) || 0;
      const fifths = parseInt(cells[6], 10) || 0;
      const top3 = firsts + seconds + thirds;
      surfaceStats.push({
        category: cells[0],
        starts,
        firsts,
        seconds,
        thirds,
        fourths,
        fifths,
        earnings: cells[7].replace(/t$/i, '₺').trim(),
        winRate: starts > 0 ? (firsts / starts) * 100 : 0,
        placeRate: starts > 0 ? (top3 / starts) * 100 : 0,
      });
    }
  });

  queryRows.forEach(({ cells, cellHtmls }) => {
    if (cells.length < 10) return;

    const date = cells[0] || '';
    if (!date || date.length < 6) return;

    const dateTimestamp = parseCalendarDateUtcMs(date) || parseTurkishDateTimestamp(date);
    const city = toTitleCase(cells[1] || '');
    const distance = parseInt(cells[2] || '0', 10) || 0;
    const surfaceFull = cells[3] || '';
    const surfaceType = detectSurfaceType(surfaceFull);
    const posRaw = parseInt(cells[4] || '0', 10);
    const position = isNaN(posRaw) ? 0 : posRaw;
    const time = cells[5] || '-';
    const timeSeconds = parseRaceTimeToSeconds(time);
    const speedPer100m =
      timeSeconds && distance >= 600 ? Number((timeSeconds / (distance / 100)).toFixed(3)) : null;

    const weight = parseFloat((cells[6] || '0').replace(',', '.')) || 0;
    const equipment = cells[7] || '';
    const jockey = toTitleCase(cells[8] || '');
    const startGate = parseInt(cells[9] || '0', 10) || 0;
    const ganyan = parseFloat((cells[10] || '0').replace(',', '.')) || 0;
    const group = cells[11] || '';
    const raceClass = cells[13] || '';
    const handicap = parseInt(cells[16] || '0', 10) || 0;
    const prize = cells[17] || '';
    const s20 = parseInt(cells[18] || '0', 10) || 0;

    const condSplit = surfaceFull.split(':');
    const trackCondition = condSplit.length > 1 ? condSplit.slice(1).join(':').trim() : surfaceFull;

    let raceCode = '';
    const rowJoinedHtml = cellHtmls.join(' ');
    const linkMatch = rowJoinedHtml.match(
      /href\s*=\s*["']([^"']*(?:GunlukYarisSonuclari|KosuKodu=)[^"']*)["']/i
    );
    const href = linkMatch?.[1] || '';
    const hashMatch = href.match(/#(\d+)/) || href.match(/KosuKodu=(\d+)/);
    if (hashMatch) raceCode = hashMatch[1];

    pastRaces.push({
      date,
      dateTimestamp,
      city,
      distance,
      surface: surfaceFull,
      surfaceType,
      time,
      timeSeconds,
      speedPer100m,
      position,
      jockey,
      weight,
      equipment,
      startGate,
      ganyan,
      group,
      raceClass,
      handicap,
      prize,
      s20,
      trackCondition,
      raceType: raceClass || group,
      raceCode: raceCode || undefined,
    });
  });

  // Keep full recent career up to 80 starts, strictly newest-first by UTC calendar date
  return {
    pastRaces: sortPastRacesNewestFirst(pastRaces).slice(0, 80),
    surfaceStats,
    discoveredLinks,
  };
}

function parseGallopSplitSeconds(splitStr: string): number | null {
  if (!splitStr) return null;
  const clean = splitStr.trim();
  if (!clean) return null;
  const parts = clean.split('.');
  if (parts.length === 3) {
    const mins = parseInt(parts[0], 10) || 0;
    const secs = parseInt(parts[1], 10) || 0;
    const hun = parseInt(parts[2].padEnd(2, '0').slice(0, 2), 10) || 0;
    return mins * 60 + secs + hun / 100;
  }
  return parseRaceTimeToSeconds(clean);
}

export function parseIdmanIstatistikleriHTML(html: string): GallopRecord[] {
  let rows: string[][] = [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const table = doc.getElementById('queryTable');
    if (!table) return [];
    const gTrs = table.querySelectorAll('tbody tr');
    const rowsList = gTrs.length > 0 ? Array.from(gTrs) : Array.from(table.querySelectorAll('tr'));
    rows = rowsList.map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) =>
        (td.textContent || '').replace(/\s+/g, ' ').trim()
      )
    );
  } else {
    const tables = extractHtmlTablesPure(html);
    const table = tables.find((t) => t.id === 'queryTable') || tables[0];
    if (!table) return [];
    rows = table.tbodyRows.map((r) => r.cells);
  }

  const gallops: GallopRecord[] = [];
  rows.forEach((cells) => {
    if (cells.length < 18) return;
    const date = cells[12] || '';
    if (!date) return;

    const splits: Array<{ dist: number; str: string }> = [
      { dist: 1400, str: cells[4] },
      { dist: 1200, str: cells[5] },
      { dist: 1000, str: cells[6] },
      { dist: 800, str: cells[7] },
      { dist: 600, str: cells[8] },
      { dist: 400, str: cells[9] },
      { dist: 200, str: cells[10] },
    ];

    let pacePer200m: number | null = null;
    for (const sp of splits) {
      if (sp.str) {
        const sec = parseGallopSplitSeconds(sp.str);
        if (sec && sec > 8) {
          pacePer200m = Number((sec / (sp.dist / 200)).toFixed(2));
          break;
        }
      }
    }

    gallops.push({
      date,
      dateTimestamp: parseTurkishDateTimestamp(date),
      hippodrome: toTitleCase(cells[13] || ''),
      surface: toTitleCase(cells[15] || ''),
      workType: cells[16] || 'Galop',
      status: cells[11] || '',
      jockey: toTitleCase(cells[17] || ''),
      t1400: cells[4] || undefined,
      t1200: cells[5] || undefined,
      t1000: cells[6] || undefined,
      t800: cells[7] || undefined,
      t600: cells[8] || undefined,
      t400: cells[9] || undefined,
      t200: cells[10] || undefined,
      pacePer200m,
    });
  });

  // Preserve up to 40 works (removing aggressive 12-item truncation)
  return gallops.slice(0, 40);
}

function dateDotToYmd(dateStr: string): string | null {
  const parts = (dateStr || '').trim().split('.');
  if (parts.length !== 3) return null;
  const dd = parts[0].padStart(2, '0');
  const mm = parts[1].padStart(2, '0');
  const yyyy = parts[2];
  if (yyyy.length !== 4) return null;
  return `${yyyy}${mm}${dd}`;
}

function normalizeCityToken(raw: string): string {
  return (raw || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/İ/gi, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '');
}

async function getDayYarislarList(ymd: string): Promise<any[]> {
  if (dayYarislarCache.has(ymd)) {
    return dayYarislarCache.get(ymd)!;
  }
  const p = (async () => {
    try {
      const list = await fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/yarislar.json`, {
        timeoutMs: 5500,
        max5xxRetries: 0,
      });
      const arr = Array.isArray(list) ? list : list?.kosular || [];
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  })();
  dayYarislarCache.set(ymd, p);
  return p;
}

async function getDayHippoRaceMap(ymd: string, key: string): Promise<Map<string, any>> {
  const cacheKey = `${ymd}_${key}`;
  if (dayHippoResultsCache.has(cacheKey)) {
    return dayHippoResultsCache.get(cacheKey)!;
  }
  const p = (async () => {
    const raceByCode = new Map<string, any>();
    try {
      const full = await fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/full/${key}.json`, {
        timeoutMs: 5500,
        max5xxRetries: 0,
      });
      const kosular = full?.kosular || full?.KOSULAR || [];
      if (Array.isArray(kosular)) {
        kosular.forEach((k: any) => {
          if (k?.KOD) raceByCode.set(String(k.KOD), k);
        });
      }
    } catch {
      // Non-fatal
    }
    return raceByCode;
  })();
  dayHippoResultsCache.set(cacheKey, p);
  return p;
}

async function getDayCompletedRacesIndexForCities(
  ymd: string,
  targetCityNorms: Set<string>
): Promise<Map<string, any>> {
  const raceByCode = new Map<string, any>();
  const arr = await getDayYarislarList(ymd);
  if (arr.length === 0) return raceByCode;

  let matched = arr.filter((h: any) => {
    if (targetCityNorms.size === 0) return true;
    const yer = normalizeCityToken(String(h?.YER || ''));
    const ad = normalizeCityToken(String(h?.AD || ''));
    const key = normalizeCityToken(String(h?.KEY || h?.KOD || ''));
    for (const c of targetCityNorms) {
      if (c && (yer.includes(c) || c.includes(yer) || ad.includes(c) || key === c)) return true;
    }
    return false;
  });
  if (matched.length === 0) matched = arr.slice(0, 3);

  const maps = await Promise.all(
    matched.map(async (h: any) => {
      const key = h?.KEY || h?.KOD;
      if (!key) return null;
      return getDayHippoRaceMap(ymd, String(key));
    })
  );
  maps.forEach((m) => {
    if (!m) return;
    m.forEach((v, k) => raceByCode.set(k, v));
  });
  return raceByCode;
}

async function enrichPastRacesWithRaceDetails(
  horseId: string,
  pastRaces: PastRace[]
): Promise<PastRace[]> {
  if (!pastRaces || pastRaces.length === 0) return pastRaces;
  const recentToEnrich = pastRaces.slice(0, 10).filter((r) => r.raceCode && r.date);
  if (recentToEnrich.length === 0) return pastRaces;

  const citiesByYmd = new Map<string, Set<string>>();
  recentToEnrich.forEach((r) => {
    const ymd = dateDotToYmd(r.date);
    if (!ymd) return;
    if (!citiesByYmd.has(ymd)) citiesByYmd.set(ymd, new Set());
    if (r.city) citiesByYmd.get(ymd)!.add(normalizeCityToken(r.city));
  });

  const uniqueYmds = Array.from(citiesByYmd.keys()).slice(0, 6);
  const dayMaps = new Map<string, Map<string, any>>();
  await Promise.all(
    uniqueYmds.map(async (ymd) => {
      dayMaps.set(
        ymd,
        await getDayCompletedRacesIndexForCities(ymd, citiesByYmd.get(ymd) || new Set())
      );
    })
  );

  return pastRaces.map((pr, idx) => {
    if (idx >= 10 || !pr.raceCode) return pr;
    const ymd = dateDotToYmd(pr.date);
    if (!ymd) return pr;
    const raceJson = dayMaps.get(ymd)?.get(String(pr.raceCode));
    if (!raceJson) return pr;

    const rawRunners: any[] = raceJson.atlar || raceJson.ATLAR || [];
    const activeRunners = rawRunners.filter((r) => !r.KOSMAZ);
    const hps = activeRunners
      .map((r) => parseInt(String(r.HANDIKAP || '0'), 10))
      .filter((n) => n > 0);
    const fieldAvgHp = hps.length > 0 ? Math.round(hps.reduce((a, b) => a + b, 0) / hps.length) : undefined;

    const winnerObj =
      activeRunners.find((r) => parseInt(String(r.SONUC || '0'), 10) === 1) || null;
    const winnerTime = winnerObj?.DERECE ? String(winnerObj.DERECE).trim() : undefined;
    const winnerTimeSeconds = winnerTime ? parseRaceTimeToSeconds(winnerTime) : null;

    const selfObj = activeRunners.find((r) => String(r.KOD || '') === horseId) || null;
    const margin = selfObj?.FARK ? String(selfObj.FARK).replace(/\s+/g, ' ').trim() : undefined;
    const lateBreak = selfObj?.GECCIKIS_BOY
      ? String(selfObj.GECCIKIS_BOY).replace(/\s+/g, ' ').trim()
      : undefined;
    const histAgfVal = parseNumber(selfObj?.AGF1 || selfObj?.AGF2);
    const histAgfRankVal = parseInt(String(selfObj?.AGFSIRA1 || selfObj?.AGFSIRA2 || '0'), 10);

    let secondsBehindWinner: number | null = null;
    if (pr.position === 1) {
      secondsBehindWinner = 0;
    } else if (pr.timeSeconds && winnerTimeSeconds && pr.timeSeconds >= winnerTimeSeconds) {
      secondsBehindWinner = Number((pr.timeSeconds - winnerTimeSeconds).toFixed(2));
    } else if (margin) {
      secondsBehindWinner = parseMarginToSeconds(margin, pr.position);
    }

    const son800Val = raceJson.SON800 ? String(raceJson.SON800).trim() : undefined;
    return {
      ...pr,
      margin,
      winnerTime,
      winnerTimeSeconds,
      secondsBehindWinner,
      lateBreak,
      son800: son800Val,
      raceSon800: son800Val,
      fieldAvgHp,
      raceRunnerCount: activeRunners.length || undefined,
      agfPct: histAgfVal > 0 ? Number(histAgfVal.toFixed(1)) : pr.agfPct,
      agfRank: histAgfRankVal > 0 ? histAgfRankVal : pr.agfRank,
    };
  });
}

export interface HorseHistoryHint {
  raceDate?: string;
  daysSinceLastRace?: number;
}

let serverHistoryCooldownUntilMs = 0;
const failedHistoryRetryAfterMs = new Map<string, number>();

function isUsableHorseHtml(html: string | null | undefined): boolean {
  if (!html || html.length < 180) return false;
  return /<table|queryTable|AtKosuBilgileri|İdman|Idman|Kayıt bulunamadı|bulunamamıştır/i.test(html);
}

function normalizeHintDateYmd(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 8) {
    // Support DD.MM.YYYY -> YYYYMMDD
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(raw.trim())) {
      const [d, m, y] = raw.trim().split('.');
      return `${y}${m}${d}`;
    }
    return digits;
  }
  return '';
}

async function fetchDirectTjkHtmlFromBrowser(url: string, timeoutMs = 6000): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      mode: 'cors',
      credentials: 'omit',
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    return isUsableHorseHtml(html) ? html : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchEbayiFallbackHistoryFromServer(
  horseId: string,
  hint?: HorseHistoryHint
): Promise<{ pastRaces: PastRace[]; surfaceStats: SurfaceStat[] } | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  const dateYmd = normalizeHintDateYmd(hint?.raceDate);
  const kgs = Math.round(hint?.daysSinceLastRace || 0);
  if (!dateYmd || kgs <= 0) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const qs = `id=${encodeURIComponent(horseId)}&date=${encodeURIComponent(dateYmd)}&kgs=${encodeURIComponent(String(kgs))}`;
    const resp = await fetch(`/api/horse-history-ebayi?${qs}`, {
      signal: controller.signal,
      headers: { 'X-GanyanRadar-Client': '1' },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      ok?: boolean;
      pastRaces?: PastRace[];
      surfaceStats?: SurfaceStat[];
    };
    if (json?.ok && Array.isArray(json.pastRaces) && json.pastRaces.length > 0) {
      return {
        pastRaces: json.pastRaces,
        surfaceStats: Array.isArray(json.surfaceStats) ? json.surfaceStats : [],
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface RawHorseHistoryPayload {
  histHtml: string | null;
  gallopHtml: string | null;
  fallbackPastRaces?: PastRace[];
  fallbackSurfaceStats?: SurfaceStat[];
}

async function fetchHorseHistoryRawHtml(
  horseId: string,
  hint?: HorseHistoryHint
): Promise<RawHorseHistoryPayload> {
  const isBrowser = typeof window !== 'undefined' && typeof fetch === 'function';
  const directHistUrl = `https://www.tjk.org/TR/YarisSever/Query/ConnectedPage/AtKosuBilgileri?1=1&QueryParameter_AtId=${encodeURIComponent(horseId)}`;
  const directGallopUrl = `https://www.tjk.org/TR/YarisSever/Query/Page/IdmanIstatistikleri?QueryParameter_AtId=${encodeURIComponent(horseId)}`;
  const dateYmd = normalizeHintDateYmd(hint?.raceDate);
  const kgs = Math.round(hint?.daysSinceLastRace || 0);
  const hintQs =
    dateYmd && kgs > 0
      ? `&date=${encodeURIComponent(dateYmd)}&kgs=${encodeURIComponent(String(kgs))}`
      : '';

  if (isBrowser && Date.now() >= serverHistoryCooldownUntilMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11000);
    try {
      const resp = await fetch(`/api/horse-history-bundle?id=${encodeURIComponent(horseId)}${hintQs}`, {
        signal: controller.signal,
        headers: { 'X-GanyanRadar-Client': '1' },
      });
      if (resp.status === 429) {
        serverHistoryCooldownUntilMs = Date.now() + 2 * 60_000;
      } else if (resp.ok) {
        const json = (await resp.json()) as {
          ok?: boolean;
          serverRateLimited?: boolean;
          histHtml?: string | null;
          gallopHtml?: string | null;
          fallbackPastRaces?: PastRace[];
          fallbackSurfaceStats?: SurfaceStat[];
        };
        if (json?.serverRateLimited) {
          serverHistoryCooldownUntilMs = Date.now() + 2 * 60_000;
        }
        const hOk = isUsableHorseHtml(json?.histHtml);
        const gOk = isUsableHorseHtml(json?.gallopHtml);
        if (json?.ok && (hOk || gOk)) {
          return {
            histHtml: hOk ? (json.histHtml as string) : null,
            gallopHtml: gOk ? (json.gallopHtml as string) : null,
          };
        }
        if (json?.ok && Array.isArray(json.fallbackPastRaces) && json.fallbackPastRaces.length > 0) {
          // Server already recovered real past races via ebayi.tjk.org KGS chain!
          // Opportunistically grab gallops (and full card if browser IP isn't blocked) via CORS.
          const [browserHist, browserGallop] = await Promise.all([
            fetchDirectTjkHtmlFromBrowser(directHistUrl, 3500),
            fetchDirectTjkHtmlFromBrowser(directGallopUrl, 3500),
          ]);
          return {
            histHtml: browserHist,
            gallopHtml: browserGallop,
            fallbackPastRaces: json.fallbackPastRaces,
            fallbackSurfaceStats: Array.isArray(json.fallbackSurfaceStats) ? json.fallbackSurfaceStats : [],
          };
        }
      }
    } catch {
      // Fall through to browser direct CORS + ebayi fallback below
    } finally {
      clearTimeout(timer);
    }
  }

  if (isBrowser) {
    // 1) Try user's own browser IP (avoids Render/Cloud Run MerlinCDN 429 bans; www.tjk.org sends ACAO: *)
    const [histHtml, gallopHtml] = await Promise.all([
      fetchDirectTjkHtmlFromBrowser(directHistUrl),
      fetchDirectTjkHtmlFromBrowser(directGallopUrl),
    ]);
    if (histHtml) {
      return { histHtml, gallopHtml };
    }
    // 2) Guaranteed fallback via server's ebayi.tjk.org KGS chain (never blocked by MerlinCDN)
    const ebayiFallback = await fetchEbayiFallbackHistoryFromServer(horseId, hint);
    if (ebayiFallback && ebayiFallback.pastRaces.length > 0) {
      return {
        histHtml: null,
        gallopHtml,
        fallbackPastRaces: ebayiFallback.pastRaces,
        fallbackSurfaceStats: ebayiFallback.surfaceStats,
      };
    }
    return { histHtml: null, gallopHtml };
  }

  const [histHtml, gallopHtml] = await Promise.all([
    fetchTextFromTJK(`${TJK_HISTORY_HTML}${encodeURIComponent(horseId)}`),
    fetchTextFromTJK(`${TJK_GALLOP_HTML}${encodeURIComponent(horseId)}`).catch(() => null),
  ]);
  return {
    histHtml: isUsableHorseHtml(histHtml) ? histHtml : null,
    gallopHtml: isUsableHorseHtml(gallopHtml) ? gallopHtml : null,
  };
}

function isHistoryDataEnriched(detail: HorseHistoryData): boolean {
  if (historyEnrichedSet.has(detail.horseId)) return true;
  if (
    detail.pastRaces.some(
      (pr) => pr.margin !== undefined || pr.fieldAvgHp !== undefined || pr.raceSon800 !== undefined
    )
  ) {
    historyEnrichedSet.add(detail.horseId);
    return true;
  }
  return false;
}

async function fetchRawHorseHistoryParsed(
  horseId: string,
  hint?: HorseHistoryHint
): Promise<HorseHistoryData> {
  if (inFlightRawHistory.has(horseId)) {
    return inFlightRawHistory.get(horseId)!;
  }
  const retryAfter = failedHistoryRetryAfterMs.get(horseId) || 0;
  if (retryAfter > Date.now() && !(hint?.daysSinceLastRace && hint.daysSinceLastRace > 0)) {
    return { horseId, pastRaces: [], surfaceStats: [], gallops: [], fetchedAt: Date.now() };
  }

  const p = (async (): Promise<HorseHistoryData> => {
    try {
      const { histHtml, gallopHtml, fallbackPastRaces, fallbackSurfaceStats } =
        await fetchHorseHistoryRawHtml(horseId, hint);
      const htmlParsed = histHtml
        ? parseAtKosuBilgileriHTML(histHtml)
        : { pastRaces: [], surfaceStats: [] };
      const pastRaces =
        htmlParsed.pastRaces.length > 0
          ? htmlParsed.pastRaces
          : Array.isArray(fallbackPastRaces)
            ? fallbackPastRaces
            : [];
      const surfaceStats =
        htmlParsed.surfaceStats.length > 0
          ? htmlParsed.surfaceStats
          : Array.isArray(fallbackSurfaceStats)
            ? fallbackSurfaceStats
            : [];
      const gallops = gallopHtml ? parseIdmanIstatistikleriHTML(gallopHtml) : [];
      const rawHash = fnv1aHash(
        `${histHtml?.length || 0}_${gallopHtml?.length || 0}_${pastRaces.length}`
      );
      const parsed: HorseHistoryData = {
        horseId,
        pastRaces,
        surfaceStats,
        gallops,
        fetchedAt: Date.now(),
        rawHash,
      };
      // Only cache/persist when real history HTML or parsed data arrived (never poison cache with 429/empty)
      const hasRealNoRecordPage = Boolean(
        histHtml && /Kayıt bulunamadı|bulunamamıştır/i.test(histHtml)
      );
      if (pastRaces.length > 0 || gallops.length > 0 || surfaceStats.length > 0 || hasRealNoRecordPage) {
        failedHistoryRetryAfterMs.delete(horseId);
        horseHistoryCache.set(horseId, parsed);
        void saveCachedHorseHistory(parsed);
      } else {
        // Short 45s retry window on failed fetches so the app recovers promptly
        failedHistoryRetryAfterMs.set(horseId, Date.now() + 45_000);
      }
      return parsed;
    } catch {
      failedHistoryRetryAfterMs.set(horseId, Date.now() + 45_000);
      return { horseId, pastRaces: [], surfaceStats: [], gallops: [], fetchedAt: Date.now() };
    } finally {
      inFlightRawHistory.delete(horseId);
    }
  })();

  inFlightRawHistory.set(horseId, p);
  return p;
}

async function enrichParsedHorseHistory(
  horseId: string,
  base: HorseHistoryData
): Promise<HorseHistoryData> {
  if (base.pastRaces.length === 0) {
    // Only lock empty result as enriched if we actually cached a confirmed response
    if (horseHistoryCache.has(horseId)) {
      historyEnrichedSet.add(horseId);
    }
    return base;
  }
  if (inFlightHistory.has(horseId)) {
    return inFlightHistory.get(horseId)!;
  }
  const p = (async (): Promise<HorseHistoryData> => {
    try {
      const enrichedRaces = await Promise.race<PastRace[]>([
        enrichPastRacesWithRaceDetails(horseId, base.pastRaces).catch(() => base.pastRaces),
        new Promise<PastRace[]>((resolve) => setTimeout(() => resolve(base.pastRaces), 2200)),
      ]);
      const enriched: HorseHistoryData = {
        ...base,
        pastRaces: enrichedRaces,
        fetchedAt: base.fetchedAt || Date.now(),
      };
      horseHistoryCache.set(horseId, enriched);
      historyEnrichedSet.add(horseId);
      void saveCachedHorseHistory(enriched);
      return enriched;
    } finally {
      inFlightHistory.delete(horseId);
    }
  })();
  inFlightHistory.set(horseId, p);
  return p;
}

export const fetchHorseHistoryDetail = async (
  horseId: string,
  opts?: {
    progressive?: boolean;
    onEnriched?: (detail: HorseHistoryData) => void;
    raceDate?: string;
    daysSinceLastRace?: number;
  }
): Promise<HorseHistoryData> => {
  if (!horseId || horseId === '0' || !/^\d+$/.test(horseId)) {
    return { horseId, pastRaces: [], surfaceStats: [], gallops: [], fetchedAt: Date.now() };
  }

  let cached = horseHistoryCache.get(horseId) || null;
  if (!cached && typeof window !== 'undefined') {
    cached = await loadCachedHorseHistory(horseId).catch(() => null);
    if (cached && (cached.pastRaces.length > 0 || cached.gallops.length > 0 || cached.surfaceStats.length > 0)) {
      horseHistoryCache.set(horseId, cached);
    } else {
      cached = null;
    }
  }

  if (cached) {
    const alreadyEnriched = isHistoryDataEnriched(cached);
    if (alreadyEnriched) return cached;
    if (opts?.progressive) {
      if (cached.pastRaces.length > 0 && opts.onEnriched) {
        void enrichParsedHorseHistory(horseId, cached).then((enriched) => {
          opts.onEnriched?.(enriched);
        });
      }
      return cached;
    }
    return enrichParsedHorseHistory(horseId, cached);
  }

  if (!opts?.progressive && inFlightHistory.has(horseId)) {
    return inFlightHistory.get(horseId)!;
  }

  const rawDetail = await fetchRawHorseHistoryParsed(horseId, {
    raceDate: opts?.raceDate,
    daysSinceLastRace: opts?.daysSinceLastRace,
  });
  if (opts?.progressive) {
    if (rawDetail.pastRaces.length > 0) {
      void enrichParsedHorseHistory(horseId, rawDetail).then((enriched) => {
        if (enriched.pastRaces.length > 0) {
          opts.onEnriched?.(enriched);
        }
      });
    }
    return rawDetail;
  }

  return enrichParsedHorseHistory(horseId, rawDetail);
};

export const fetchHorseHistory = async (horseId: string): Promise<PastRace[]> => {
  const detail = await fetchHorseHistoryDetail(horseId);
  return detail.pastRaces;
};

export function raceHasOfficialResults(race: Race): boolean {
  return Boolean(race.hasOfficialResults || race.horses.some((h) => Boolean(h.officialResult)));
}

const yieldToMainThread = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

export async function enrichRaceWithHistories(
  race: Race,
  hippodromeCity: string,
  settings: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS,
  onProgress?: (loaded: number, total: number) => void,
  context?: {
    causalCardRaces?: Race[];
    hourlyWeather?: HourlyWeatherMetrics | null;
    empiricalPriors?: IntelligenceContext['empiricalPriors'];
    segmentTemperatures?: Record<string, number>;
    conditionalLogitWeights?: IntelligenceContext['conditionalLogitWeights'];
    calibrationStatus?: 'calibrated' | 'research_only';
    modelVersion?: string;
    aiLearningMemory?: IntelligenceContext['aiLearningMemory'];
  }
): Promise<Race> {
  const activeWithIds = race.horses.filter(
    (h) => !h.scratched && h.id && h.id !== '0' && /^\d+$/.test(h.id)
  );
  const total = activeWithIds.length;
  if (total === 0) return race;

  let completed = 0;
  const historyMap = new Map<string, HorseHistoryData>();
  const concurrency = 3;
  let cursor = 0;

  async function worker() {
    while (cursor < activeWithIds.length) {
      const idx = cursor++;
      const horse = activeWithIds[idx];
      const detail = await fetchHorseHistoryDetail(horse.id, {
        raceDate: race.raceDate,
        daysSinceLastRace: horse.daysSinceLastRace,
      });
      historyMap.set(horse.id, detail);
      completed++;
      if (onProgress) onProgress(completed, total);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));

  const updatedRace: Race = {
    ...race,
    horses: race.horses.map((h) => {
      const detail = historyMap.get(h.id);
      if (!detail) return h;
      const sortedPast = filterPastRacesBeforeRace(detail.pastRaces, race.raceDate, race.code);
      const exactGap =
        race.raceDate && sortedPast.length > 0
          ? calendarDaysBetween(race.raceDate, sortedPast[0].date || sortedPast[0].dateTimestamp)
          : null;
      const reconciledKgs =
        exactGap !== null && exactGap >= 0 && (!h.daysSinceLastRace || Math.abs(exactGap - h.daysSinceLastRace) >= 1)
          ? exactGap
          : h.daysSinceLastRace;
      return {
        ...h,
        daysSinceLastRace: reconciledKgs,
        pastRaces: sortedPast,
        surfaceStats: detail.surfaceStats,
        gallops: detail.gallops,
      };
    }),
  };

  // Once official results arrive for a race, never recalculate or mutate its predictions
  if (raceHasOfficialResults(updatedRace)) {
    return updatedRace;
  }

  const hippoBenchmarks = buildHippodromeSurfaceBenchmarks([
    ...(context?.causalCardRaces || []),
    updatedRace,
  ]);

  return scoreRaceHorses(updatedRace, hippodromeCity, settings, {
    causalCardRaces: context?.causalCardRaces,
    hourlyWeather: context?.hourlyWeather,
    empiricalPriors: context?.empiricalPriors,
    segmentTemperatures: context?.segmentTemperatures,
    conditionalLogitWeights: context?.conditionalLogitWeights,
    calibrationStatus: context?.calibrationStatus,
    modelVersion: context?.modelVersion,
    aiLearningMemory: context?.aiLearningMemory,
    hippoBenchmarks,
    referenceDateYmd: updatedRace.raceDate,
    monteCarloIterations: 5000,
  });
}

/**
 * Non-blocking background prefetch for adjacent race horse histories so switching
 * races feels instantaneous without stalling the active race view.
 */
const activePrefetchRaceKeys = new Set<string>();
export function prefetchRaceHistories(race: Race | undefined | null): void {
  if (!race || !race.horses?.length) return;
  const raceKey = `${race.raceDate || ''}_${race.code || race.number}`;
  if (activePrefetchRaceKeys.has(raceKey)) return;

  const uncached = race.horses.filter(
    (h) =>
      !h.scratched &&
      h.id &&
      h.id !== '0' &&
      /^\d+$/.test(h.id) &&
      !horseHistoryCache.has(h.id) &&
      !inFlightHistory.has(h.id)
  );
  if (uncached.length === 0) return;

  activePrefetchRaceKeys.add(raceKey);
  let cursor = 0;
  const workerCount = 1;

  const worker = async () => {
    while (cursor < uncached.length) {
      const idx = cursor++;
      const horse = uncached[idx];
      try {
        await fetchHorseHistoryDetail(horse.id, {
          raceDate: race.raceDate,
          daysSinceLastRace: horse.daysSinceLastRace,
        });
      } catch {
        // Silently swallow background prefetch errors
      }
    }
  };

  void Promise.all(Array.from({ length: workerCount }, () => worker())).finally(() => {
    activePrefetchRaceKeys.delete(raceKey);
  });
}

/**
 * Recalculate scores across all loaded hippodromes when the user changes AlgorithmSettings.
 * Races that already have official results remain strictly frozen.
 */
export function recalculateAllPrograms(
  response: FullResponse,
  settings: AlgorithmSettings,
  intelOverrides?: Pick<
    IntelligenceContext,
    | 'empiricalPriors'
    | 'segmentTemperatures'
    | 'conditionalLogitWeights'
    | 'calibrationStatus'
    | 'modelVersion'
    | 'aiLearningMemory'
  >
): FullResponse {
  const hippoBenchmarks = buildHippodromeSurfaceBenchmarks(response.hippodromes);
  return {
    ...response,
    hippodromes: response.hippodromes.map((h) => {
      const hourlyWeather = h.weather?.hourly || null;
      const causalRaces: Race[] = [];
      for (const r of h.races) {
        if (raceHasOfficialResults(r)) {
          causalRaces.push(r);
          continue;
        }
        const scored = scoreRaceHorses(r, h.city, settings, {
          causalCardRaces: causalRaces,
          hourlyWeather,
          empiricalPriors: intelOverrides?.empiricalPriors,
          segmentTemperatures: intelOverrides?.segmentTemperatures,
          conditionalLogitWeights: intelOverrides?.conditionalLogitWeights,
          calibrationStatus: intelOverrides?.calibrationStatus,
          modelVersion: intelOverrides?.modelVersion,
          aiLearningMemory: intelOverrides?.aiLearningMemory,
          hippoBenchmarks,
          referenceDateYmd: r.raceDate || h.date,
          monteCarloIterations: 1200,
        });
        causalRaces.push(scored);
      }
      return {
        ...h,
        races: causalRaces,
      };
    }),
  };
}

// --- MAIN PROGRAM FETCHER (INSTANT-OPEN + BACKGROUND ENRICHMENT) ---

export interface FetchRacingCallbacks {
  onPartialReady?: (partial: FullResponse, loadedCount: number, totalCount: number) => void;
  onBackgroundUpdate?: (
    updatedHippo: Hippodrome,
    completedCount: number,
    totalCount: number
  ) => void;
  onBackgroundComplete?: (full: FullResponse) => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

const DOMESTIC_TRACK_KEYS = [
  'adana',
  'ankara',
  'antalya',
  'bursa',
  'diyarbakir',
  'elazig',
  'istanbul',
  'izmir',
  'kocaeli',
  'sanliurfa',
];

function normalizeTrackHaystack(text: string): string {
  return String(text || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z]/g, '');
}

export function isDomesticHippodromeName(nameOrCity: string): boolean {
  const hay = normalizeTrackHaystack(nameOrCity);
  return DOMESTIC_TRACK_KEYS.some((k) => hay.includes(k));
}

function isDomesticTurkishTrack(rawHippo: any): boolean {
  if (!rawHippo) return false;
  if (rawHippo.YURTDISI === true || rawHippo.YURTDISI === 1) return false;
  return isDomesticHippodromeName(
    `${rawHippo.KEY || ''} ${rawHippo.AD || ''} ${rawHippo.YER || ''} ${rawHippo.SEHIR || ''}`
  );
}

export function getTurkeyMinutesNow(): number {
  const now = new Date();
  const trTime = new Date(now.getTime() + (now.getTimezoneOffset() + 180) * 60_000);
  return trTime.getHours() * 60 + trTime.getMinutes();
}

export function parseRaceClockMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const m = String(timeStr).trim().match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function getEffectiveRaceMinutes(rawMins: number, nowTrMin: number): number {
  // Handle late-night international cards crossing midnight Turkey time (e.g. 22:45 -> 00:15)
  if (nowTrMin >= 18 * 60 && rawMins < 5 * 60) {
    return rawMins + 24 * 60;
  }
  return rawMins;
}

export function pickClosestUpcomingRaceIndex(
  hippo: Hippodrome,
  nowTrMin: number = getTurkeyMinutesNow()
): number {
  if (!hippo?.races || hippo.races.length === 0) return 0;
  let bestIdx = -1;
  let bestDelta = Infinity;
  hippo.races.forEach((r, idx) => {
    if (raceHasOfficialResults(r)) return;
    const rawMins = parseRaceClockMinutes(r.time);
    if (rawMins === null) return;
    const mins = getEffectiveRaceMinutes(rawMins, nowTrMin);
    if (mins >= nowTrMin - 15) {
      const delta = Math.max(0, mins - nowTrMin);
      if (delta < bestDelta) {
        bestDelta = delta;
        bestIdx = idx;
      }
    }
  });
  if (bestIdx >= 0) return bestIdx;
  const firstUnfinished = hippo.races.findIndex((r) => !raceHasOfficialResults(r));
  return firstUnfinished >= 0 ? firstUnfinished : hippo.races.length - 1;
}

export function getHippodromeNextRaceProximity(
  hippo: Hippodrome,
  nowTrMin: number = getTurkeyMinutesNow()
): { tier: number; subTier: number; deltaMin: number } {
  const isDomestic = isDomesticHippodromeName(`${hippo.name} ${hippo.city} ${hippo.key}`);
  const tier = isDomestic ? 0 : 1;
  let nearestUpcoming = Infinity;
  let latestFinished = -1;

  (hippo.races || []).forEach((r) => {
    const rawMins = parseRaceClockMinutes(r.time);
    if (rawMins === null) return;
    const mins = getEffectiveRaceMinutes(rawMins, nowTrMin);
    if (!raceHasOfficialResults(r) && mins >= nowTrMin - 15) {
      nearestUpcoming = Math.min(nearestUpcoming, Math.max(0, mins - nowTrMin));
    } else {
      latestFinished = Math.max(latestFinished, mins);
    }
  });

  if (nearestUpcoming < Infinity) {
    return { tier, subTier: 0, deltaMin: nearestUpcoming };
  }
  return {
    tier,
    subTier: 1,
    deltaMin: latestFinished >= 0 ? 10000 - latestFinished : 20000,
  };
}

export function sortHippodromesByClosestTime(
  hippos: Hippodrome[],
  nowTrMin: number = getTurkeyMinutesNow()
): Hippodrome[] {
  return [...hippos].sort((a, b) => {
    const pa = getHippodromeNextRaceProximity(a, nowTrMin);
    const pb = getHippodromeNextRaceProximity(b, nowTrMin);
    if (pa.subTier !== pb.subTier) return pa.subTier - pb.subTier;
    if (pa.tier !== pb.tier) return pa.tier - pb.tier;
    if (pa.deltaMin !== pb.deltaMin) return pa.deltaMin - pb.deltaMin;
    return Number(Boolean(a.weather?.isNight)) - Number(Boolean(b.weather?.isNight));
  });
}

/**
 * Sort hippodromes primarily by race count descending (most races first),
 * then domestic Turkish tracks before foreign tracks, then closest active race time & daytime first.
 */
export function sortHippodromesByRaceCount(
  hippos: Hippodrome[],
  nowTrMin: number = getTurkeyMinutesNow()
): Hippodrome[] {
  return [...hippos].sort((a, b) => {
    const countDiff = (b.races?.length || 0) - (a.races?.length || 0);
    if (countDiff !== 0) return countDiff;
    const pa = getHippodromeNextRaceProximity(a, nowTrMin);
    const pb = getHippodromeNextRaceProximity(b, nowTrMin);
    if (pa.tier !== pb.tier) return pa.tier - pb.tier;
    if (pa.subTier !== pb.subTier) return pa.subTier - pb.subTier;
    if (pa.deltaMin !== pb.deltaMin) return pa.deltaMin - pb.deltaMin;
    return Number(Boolean(a.weather?.isNight)) - Number(Boolean(b.weather?.isNight));
  });
}

export function fastScoreHippodrome(
  hippo: Hippodrome,
  settings: AlgorithmSettings,
  ingestMode: IngestMode
): Hippodrome {
  const hippoBenchmarks = buildHippodromeSurfaceBenchmarks([hippo]);
  const causalRaces: Race[] = [];
  for (const r of hippo.races) {
    if (raceHasOfficialResults(r) && r.horses.some((h) => h.predictionScore > 0)) {
      causalRaces.push(r);
    } else {
      causalRaces.push(
        scoreRaceHorses(r, hippo.city, settings, {
          causalCardRaces: causalRaces,
          hourlyWeather: hippo.weather?.hourly || null,
          hippoBenchmarks,
          referenceDateYmd: r.raceDate || hippo.date,
          monteCarloIterations: 120,
          ingestMode,
        })
      );
    }
  }
  return {
    ...hippo,
    races: causalRaces,
  };
}

async function enrichSingleHippodromeBackground(
  hippo: Hippodrome,
  dateStr: string,
  settings: AlgorithmSettings,
  ingestMode: IngestMode
): Promise<Hippodrome> {
  const midRaceTime = hippo.races[Math.floor(hippo.races.length / 2)]?.time || '';
  const parsedHour = parseInt(midRaceTime.split(':')[0] || '', 10);
  const targetHour =
    !isNaN(parsedHour) && parsedHour >= 0 && parsedHour <= 23
      ? parsedHour
      : hippo.weather?.isNight
        ? 19
        : 15;

  const hourlyWeather = await withTimeout(
    fetchHippodromeHourlyWeather(hippo.city || hippo.name, dateStr, targetHour).catch(() => null),
    3500,
    null
  );

  // The TJK feed reports SICAKLIK as 0 (or null) when no reading is available, which the UI
  // showed as a literal "0°C". Prefer the measured Open-Meteo temperature in that case.
  const feedTemp = hippo.weather?.temperature;
  const feedTempMissing = feedTemp === null || feedTemp === undefined || feedTemp === 0;
  const measuredTemp =
    typeof hourlyWeather?.tempC === 'number' && Number.isFinite(hourlyWeather.tempC)
      ? Math.round(hourlyWeather.tempC)
      : null;
  const weatherInfo: WeatherInfo | undefined = hippo.weather
    ? {
        ...hippo.weather,
        temperature: feedTempMissing ? measuredTemp : hippo.weather.temperature,
        hourly: hourlyWeather || hippo.weather.hourly || undefined,
      }
    : hourlyWeather
      ? {
          text: hourlyWeather.surfaceModifier,
          temperature: hourlyWeather.tempC,
          humidity: hourlyWeather.humidityPct,
          isNight: targetHour >= 18,
          turfCondition: '',
          dirtCondition: '',
          turfWeight: 0,
          dirtWeight: 0,
          hourly: hourlyWeather,
        }
      : undefined;

  const nowTs = Date.now();
  const racesWithDrift = await Promise.all(
    hippo.races.map(async (race) => {
      const hasAgf1 = race.horses.some((x) => !x.scratched && x.agfPercentage > 0);
      const hasAgf2 = race.horses.some((x) => !x.scratched && x.agf2Percentage > 0);
      const hasGny = race.horses.some((x) => !x.scratched && x.ganyan > 1);
      const snapHorses = race.horses
        .filter((x) => !x.scratched)
        .map((x) => ({
          horseId: x.id,
          startNumber: x.startNumber,
          agf1: x.agfPercentage || 0,
          agf2: x.agf2Percentage || 0,
          ganyan: x.ganyan || 0,
        }));

      // Fire-and-forget market snapshot persistence so IDB writes never block enrichment
      if (hasAgf1) {
        void recordMarketSnapshot({
          snapshotId: `${dateStr}_${hippo.key}_R${race.number}_AGF1_${nowTs}`,
          date: dateStr,
          hippoKey: hippo.key,
          raceNumber: race.number,
          capturedAt: nowTs,
          scheduledRaceTime: race.time,
          poolType: 'AGF1',
          horses: snapHorses,
        }).catch(() => {});
      }
      if (hasAgf2) {
        void recordMarketSnapshot({
          snapshotId: `${dateStr}_${hippo.key}_R${race.number}_AGF2_${nowTs}`,
          date: dateStr,
          hippoKey: hippo.key,
          raceNumber: race.number,
          capturedAt: nowTs,
          scheduledRaceTime: race.time,
          poolType: 'AGF2',
          horses: snapHorses,
        }).catch(() => {});
      }
      if (hasGny) {
        void recordMarketSnapshot({
          snapshotId: `${dateStr}_${hippo.key}_R${race.number}_GANYAN_${nowTs}`,
          date: dateStr,
          hippoKey: hippo.key,
          raceNumber: race.number,
          capturedAt: nowTs,
          scheduledRaceTime: race.time,
          poolType: 'GANYAN',
          horses: snapHorses,
        }).catch(() => {});
      }

      const poolType: 'AGF1' | 'AGF2' | 'GANYAN' =
        hasAgf2 && !hasAgf1 ? 'AGF2' : hasAgf1 ? 'AGF1' : 'GANYAN';
      const [driftPct, logitDrift] = await Promise.all([
        withTimeout(
          getSamePoolAgfDrift(dateStr, hippo.key, race.number, poolType).catch(() => ({})),
          1200,
          {}
        ),
        withTimeout(
          getSamePoolLogitDrift(dateStr, hippo.key, race.number, poolType).catch(() => ({})),
          1200,
          {}
        ),
      ]);

      return {
        ...race,
        samePoolAgfDrift: Object.keys(driftPct).length > 0 ? driftPct : race.samePoolAgfDrift,
        samePoolLogitDrift:
          Object.keys(logitDrift).length > 0 ? logitDrift : race.samePoolLogitDrift,
      };
    })
  );

  const hippoBenchmarks = buildHippodromeSurfaceBenchmarks([{ ...hippo, races: racesWithDrift }]);
  const causalScoredRaces: Race[] = [];
  for (let rIdx = 0; rIdx < racesWithDrift.length; rIdx++) {
    const r = racesWithDrift[rIdx];
    if (raceHasOfficialResults(r) && r.horses.some((h) => h.predictionScore > 0)) {
      causalScoredRaces.push(r);
    } else {
      causalScoredRaces.push(
        scoreRaceHorses(r, hippo.city, settings, {
          causalCardRaces: causalScoredRaces,
          hourlyWeather,
          hippoBenchmarks,
          referenceDateYmd: r.raceDate || hippo.date || dateStr,
          monteCarloIterations: 900,
          ingestMode,
        })
      );
    }
    await yieldToMainThread();
  }

  return {
    ...hippo,
    weather: weatherInfo,
    races: causalScoredRaces,
  };
}

export const fetchRacingData = async (
  onProgress?: (msg: string) => void,
  settings: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS,
  callbacks?: FetchRacingCallbacks
): Promise<FullResponse> => {
  let dateStr = getDateString(0);
  let validHippos: any[] = [];
  const todayStr = getDateString(0);
  const sonuclarKeySet = new Set<string>();

  try {
    if (onProgress) onProgress('TJK canlı bülten listesi alınıyor...');

    // Ensure cached horse histories from IndexedDB are ready in memory before parsing tracks
    await Promise.race([
      warmHorseHistoryCacheFromDb(),
      new Promise<void>((resolve) => setTimeout(resolve, 120)),
    ]);

    // Same-day retention priority: ALWAYS inspect BOTH program/{today} and sonuclar/{today}
    // so finished cards are NEVER dropped before midnight even if TJK empties program/{today} early.
    const [todayProgRaw, todaySonRaw] = await Promise.all([
      fetchJsonFromTJK(`${TJK_BASE}/${todayStr}/yarislar.json`, {
        timeoutMs: 4500,
        max5xxRetries: 1,
      }).catch(() => null),
      fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${todayStr}/yarislar.json`, {
        timeoutMs: 2600,
        max5xxRetries: 0,
      }).catch(() => null),
    ]);
    const todayProgArr = Array.isArray(todayProgRaw) ? todayProgRaw : todayProgRaw?.kosular || [];
    const todaySonArr = Array.isArray(todaySonRaw) ? todaySonRaw : todaySonRaw?.kosular || [];

    if ((Array.isArray(todayProgArr) && todayProgArr.length > 0) || (Array.isArray(todaySonArr) && todaySonArr.length > 0)) {
      dateStr = todayStr;
      validHippos = Array.isArray(todayProgArr) ? [...todayProgArr] : [];
      const existingKeys = new Set(
        validHippos.map((h) => String(h?.KEY || h?.KOD || '').trim()).filter(Boolean)
      );
      if (Array.isArray(todaySonArr)) {
        todaySonArr.forEach((sh: any) => {
          const skey = String(sh?.KEY || sh?.KOD || '').trim();
          if (!skey) return;
          sonuclarKeySet.add(skey);
          if (!existingKeys.has(skey)) {
            existingKeys.add(skey);
            validHippos.push({ ...sh, __fromResultsFallback: true });
          }
        });
      }
    } else {
      for (const offset of [1, -1]) {
        const candidateDate = getDateString(offset);
        const listUrl = `${TJK_BASE}/${candidateDate}/yarislar.json`;
        const hippoList = await fetchJsonFromTJK(listUrl, { timeoutMs: 4500, max5xxRetries: 1 });
        const listArr = Array.isArray(hippoList) ? hippoList : hippoList?.kosular || [];
        if (Array.isArray(listArr) && listArr.length > 0) {
          dateStr = candidateDate;
          validHippos = listArr;
          break;
        }
      }
    }

    if (!validHippos || validHippos.length === 0) {
      return { success: false, error: 'Yarış programı bulunamadı.', hippodromes: [] };
    }

    // Prioritize closest-time domestic tracks FIRST so daytime/active track opens immediately,
    // followed by evening/distant-time tracks and foreign tracks in the background.
    const nowTrMin = getTurkeyMinutesNow();
    const isEveningNow = nowTrMin >= 17 * 60 + 15;
    const rawTimeMinutes = (h: any): number => {
      const parsed = parseRaceClockMinutes(
        h?.SAAT || h?.ILK_KOSU_SAAT || h?.KOSU_SAAT || h?.BASLANGIC_SAAT
      );
      if (parsed !== null) return parsed;
      return h?.GECE ? 19 * 60 : 14 * 60;
    };
    const domesticDay = validHippos
      .filter((h) => h && isDomesticTurkishTrack(h) && !h.GECE)
      .sort((a, b) => rawTimeMinutes(a) - rawTimeMinutes(b));
    const domesticNight = validHippos
      .filter((h) => h && isDomesticTurkishTrack(h) && Boolean(h.GECE))
      .sort((a, b) => rawTimeMinutes(a) - rawTimeMinutes(b));
    const foreignTracks = validHippos.filter((h) => h && !isDomesticTurkishTrack(h));

    const primaryDomestic = isEveningNow
      ? [...domesticNight, ...domesticDay]
      : domesticDay;
    const secondaryTracks = isEveningNow
      ? foreignTracks
      : [...domesticNight, ...foreignTracks];

    const orderedRawHippos = [...primaryDomestic, ...secondaryTracks];
    const totalCount = orderedRawHippos.length;
    const ingestMode: IngestMode = dateStr < todayStr ? 'RECONSTRUCTED' : 'LIVE';

    const orderedSlots: Array<Hippodrome | null> = new Array(totalCount).fill(null);
    let settledCount = 0;
    let lastPartialEmitAt = 0;
    let firstPartialEmitted = false;
    let pendingPartialTimer: ReturnType<typeof setTimeout> | null = null;

    const emitPartialNow = () => {
      if (!callbacks?.onPartialReady) return;
      const readyRaw = orderedSlots.filter(
        (h): h is Hippodrome => h !== null && h.races.length > 0
      );
      if (readyRaw.length === 0) return;
      const readyList = sortHippodromesByClosestTime(readyRaw, nowTrMin);
      firstPartialEmitted = true;
      lastPartialEmitAt = Date.now();
      callbacks.onPartialReady(
        {
          success: true,
          dateStr,
          hippodromes: readyList,
        },
        readyList.length,
        totalCount
      );
    };

    const schedulePartialEmit = () => {
      if (!callbacks?.onPartialReady) return;
      if (!firstPartialEmitted) {
        emitPartialNow();
        return;
      }
      const elapsed = Date.now() - lastPartialEmitAt;
      if (elapsed >= 180) {
        if (pendingPartialTimer) {
          clearTimeout(pendingPartialTimer);
          pendingPartialTimer = null;
        }
        emitPartialNow();
      } else if (!pendingPartialTimer) {
        pendingPartialTimer = setTimeout(() => {
          pendingPartialTimer = null;
          emitPartialNow();
        }, 180 - elapsed);
      }
    };

    const fetchSlot = async (h: any, slotIdx: number) => {
      if (!h) {
        settledCount++;
        return;
      }
      const key = h.KEY || h.KOD;
      const hippoCode = String(h.KOD || '');
      const cityName = toTitleCase(h.AD || h.SEHIR || h.YER);
      const shortCity = toTitleCase(h.YER || h.SEHIR || cityName);

      const fullUrl = `${TJK_BASE}/${dateStr}/full/${key}.json`;
      const agfUrl = `${TJK_BASE}/${dateStr}/agf/${key}.json`;
      const shouldCheckResultsJson =
        dateStr === todayStr && (Boolean(h.__fromResultsFallback) || sonuclarKeySet.has(String(key)));

      try {
        const [fullData, agfData, sonuclarFull] = await withTimeout(
          Promise.all([
            fetchJsonFromTJK(fullUrl, { timeoutMs: 5200, max5xxRetries: 1 }).catch(() => null),
            fetchJsonFromTJK(agfUrl, { timeoutMs: 3400, max5xxRetries: 0 }).catch(() => null),
            shouldCheckResultsJson
              ? fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${dateStr}/full/${key}.json`, {
                  timeoutMs: 3600,
                  max5xxRetries: 0,
                }).catch(() => null)
              : Promise.resolve(null),
          ]),
          6400,
          [null, null, null]
        );

        let mergedFullData = fullData;
        if (!mergedFullData && sonuclarFull) {
          mergedFullData = sonuclarFull;
        } else if (mergedFullData && sonuclarFull) {
          const progRaces: any[] = mergedFullData.KOSULAR || mergedFullData.kosular || [];
          const resRaces: any[] = sonuclarFull.KOSULAR || sonuclarFull.kosular || [];
          if (Array.isArray(progRaces) && Array.isArray(resRaces)) {
            const existingNos = new Set(
              progRaces.map((r: any) => parseInt(String(r?.KOSU_NO || r?.NO || '0'), 10))
            );
            const missingRaces = resRaces.filter((sr: any) => {
              const rNo = parseInt(String(sr?.KOSU_NO || sr?.NO || '0'), 10);
              return rNo > 0 && !existingNos.has(rNo);
            });
            if (missingRaces.length > 0) {
              mergedFullData = {
                ...mergedFullData,
                KOSULAR: [...progRaces, ...missingRaces],
              };
            }
          }
        }

        if (mergedFullData) {
          let parsed = parseHippodromeData(
            cityName,
            shortCity,
            key,
            hippoCode,
            dateStr,
            mergedFullData,
            agfData,
            Boolean(h.GECE),
            settings,
            ingestMode,
            { skipScoring: true }
          );

          // Attach any already-finished same-day official results from sonuclarFull
          if (sonuclarFull && parsed.races.length > 0) {
            const resRaces: any[] = sonuclarFull.KOSULAR || sonuclarFull.kosular || [];
            const resByRaceNo = new Map<number, Map<string, OfficialHorseResult>>();
            resRaces.forEach((kr: any) => {
              const rNo = parseInt(String(kr?.NO || kr?.KOSU_NO || '0'), 10);
              const atlar = kr?.atlar || kr?.ATLAR || [];
              if (!rNo || !Array.isArray(atlar)) return;
              const oMap = new Map<string, OfficialHorseResult>();
              atlar.forEach((a: any) => {
                const rank = parseInt(String(a?.SONUC || '0'), 10);
                if (isNaN(rank) || rank <= 0) return;
                const hid = String(a?.KOD || '').trim();
                const pno = String(parseInt(String(a?.NO || '0'), 10) || '').trim();
                const gny = parseNumber(a?.GANYAN ?? a?.GNY ?? a?.GANYAN_ORANI ?? a?.ORAN);
                const agfPct = parseNumber(a?.AGF1 || a?.AGF2);
                const agfRank = parseInt(String(a?.AGFSIRA1 || a?.AGFSIRA2 || '0'), 10) || 0;
                const resObj: OfficialHorseResult = {
                  rank,
                  time: a?.DERECE ? String(a.DERECE).trim() : '-',
                  margin: a?.FARK ? String(a.FARK).replace(/\s+/g, ' ').trim() : '',
                  ganyan: gny > 0 ? gny : undefined,
                  agfPct: agfPct > 0 ? agfPct : undefined,
                  agfRank: agfRank > 0 ? agfRank : undefined,
                  lateBreak: a?.GECCIKIS_BOY ? String(a.GECCIKIS_BOY).replace(/\s+/g, ' ').trim() : undefined,
                };
                if (hid && hid !== '0') oMap.set(`id:${hid}`, resObj);
                if (pno) oMap.set(`no:${pno}`, resObj);
              });
              if (oMap.size > 0) resByRaceNo.set(rNo, oMap);
            });
            if (resByRaceNo.size > 0) {
              const jsonPayouts = parseAltiliPayoutsFromJson(sonuclarFull, parsed.races.length);
              parsed = {
                ...parsed,
                ...(jsonPayouts ? { altiliPayouts: jsonPayouts } : {}),
                races: parsed.races.map((r) => {
                  const rMap = resByRaceNo.get(r.number);
                  if (!rMap) return r;
                  return {
                    ...r,
                    hasOfficialResults: true,
                    horses: r.horses.map((hr) => {
                      const res =
                        rMap.get(`id:${hr.id}`) ||
                        rMap.get(`no:${parseInt(hr.startNumber, 10)}`);
                      return res ? { ...hr, officialResult: res } : hr;
                    }),
                  };
                }),
              };
            }
          }

          if (parsed.races.length > 0) {
            const bootScored = fastScoreHippodrome(parsed, settings, ingestMode);
            orderedSlots[slotIdx] = bootScored;
            settledCount++;
            if (onProgress) {
              onProgress(`${cityName} açılıyor (${settledCount}/${totalCount})...`);
            }
            schedulePartialEmit();
            return;
          }
        }
      } catch {
        // Skip unavailable hippodrome without blocking others
      }
      settledCount++;
    };

    // Wave 1: Primary closest-time domestic tracks download first without socket contention
    if (primaryDomestic.length > 0) {
      await Promise.all(
        primaryDomestic.map((h, idx) => fetchSlot(h, idx))
      );
      if (pendingPartialTimer) {
        clearTimeout(pendingPartialTimer);
        pendingPartialTimer = null;
      }
      emitPartialNow();
    }

    // Wave 2: Evening / distant-time domestic tracks and foreign tracks
    if (secondaryTracks.length > 0) {
      const offset = primaryDomestic.length;
      await Promise.all(
        secondaryTracks.map((h, idx) => fetchSlot(h, offset + idx))
      );
    }

    if (pendingPartialTimer) {
      clearTimeout(pendingPartialTimer);
      pendingPartialTimer = null;
    }

    const initialHippos = sortHippodromesByClosestTime(
      orderedSlots.filter((h): h is Hippodrome => h !== null && h.races.length > 0),
      nowTrMin
    );

    if (initialHippos.length === 0) {
      return { success: false, error: 'Yarış programı bulunamadı.', hippodromes: [] };
    }

    // Flush final Phase 1 snapshot if needed
    emitPartialNow();

    // Phase 2: Stream weather, IDB market drift, and full 900-iter V4 enrichment in the background
    if (callbacks?.onBackgroundUpdate || callbacks?.onBackgroundComplete) {
      void (async () => {
        const bgResults: Hippodrome[] = new Array(initialHippos.length);
        let bgCompleted = 0;
        let cursor = 0;
        const workerCount = Math.min(3, initialHippos.length);

        const bgWorker = async () => {
          while (cursor < initialHippos.length) {
            const idx = cursor++;
            const rawHippo = initialHippos[idx];
            try {
              const enriched = await enrichSingleHippodromeBackground(
                rawHippo,
                dateStr,
                settings,
                ingestMode
              );
              bgResults[idx] = enriched;
              bgCompleted++;
              callbacks.onBackgroundUpdate?.(enriched, bgCompleted, initialHippos.length);
            } catch {
              bgResults[idx] = rawHippo;
              bgCompleted++;
              callbacks.onBackgroundUpdate?.(rawHippo, bgCompleted, initialHippos.length);
            }
          }
        };

        await Promise.all(Array.from({ length: workerCount }, () => bgWorker()));
        callbacks.onBackgroundComplete?.({
          success: true,
          dateStr,
          hippodromes: bgResults,
        });
      })();
    }

    return {
      success: true,
      dateStr,
      hippodromes: initialHippos,
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Veri alınamadı.', hippodromes: [] };
  }
};

export function parseTurkishTlAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : 0;
  }
  if (typeof raw !== 'string') return 0;
  let cleaned = raw
    .replace(/₺|TL|tl/g, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;
  const dotCount = (cleaned.match(/\./g) || []).length;
  const commaCount = (cleaned.match(/,/g) || []).length;
  if (commaCount > 0 && dotCount > 0) {
    // Turkish format: 14.520,85 -> 14520.85
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (commaCount > 0) {
    cleaned = cleaned.replace(',', '.');
  } else if (dotCount > 1) {
    cleaned = cleaned.replace(/\./g, '');
  } else if (dotCount === 1 && /\.\d{3}$/.test(cleaned)) {
    // 14.520 -> thousands separator in Turkish currency
    cleaned = cleaned.replace('.', '');
  }
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

function classifyAltiliPayoutWindow(
  labelRaw: string,
  raceCount: number
): 'first' | 'second' | null {
  const norm = labelRaw
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/\s+/g, ' ')
    .trim();

  // Reject pool totals / metadata / other bet types (5'li, 4'lu, 3'lu, 7'li, Cifte, Tabela, Ikili, Plase)
  if (
    /(TEVZII|HAVUZ|HASILAT|TOPLAM|DEVIR|DEVREDEN|SATIS|KAZANAN|TALIHLI|ADET|KISI|BIRIM|ORAN|KOMBINASYON)/.test(
      norm
    )
  ) {
    return null;
  }
  if (/(5'LI|5LI|5 LI|BESLI|4'LU|4LU|4 LU|DORTLU|3'LU|3LU|3 LU|UCLU|7'LI|7LI|7 LI|YEDILI|CIFTE|TABELA|IKILI|SIRALI|PLASE)/.test(norm)) {
    return null;
  }

  if (!norm.includes('GANYAN')) return null;
  const isSix =
    norm.includes("6'LI") ||
    norm.includes('6LI') ||
    norm.includes('6 LI') ||
    norm.includes('ALTILI');
  if (!isSix) return null;

  if (/(?:^|\b)(?:2|II)\s*\.?\s*(?:6'LI|6LI|6\s+LI|ALTILI)/.test(norm) || norm.includes('2. ALTILI')) {
    return 'second';
  }
  if (/(?:^|\b)(?:1|I)\s*\.?\s*(?:6'LI|6LI|6\s+LI|ALTILI)/.test(norm) || norm.includes('1. ALTILI')) {
    return 'first';
  }
  return raceCount >= 7 ? 'second' : 'first';
}

function stripHorseCombinationsAndMeta(raw: string): string {
  return String(raw || '')
    // Strip parenthesized horse combinations like (4/1/7/2/9/5) or (1-5-2-9-3-4)
    .replace(/\([^)]*\d[^)]*\)/g, ' ')
    // Strip bare slash/dash combinations like 4/1/7/2/9/5 or 4-1-7-2-9-5
    .replace(/\b\d{1,2}(?:\s*[\/\-]\s*\d{1,2}){2,}\b/g, ' ')
    // Strip "120 Kisi", "45 Talihli", "12 Adet"
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:KİŞİ|KISI|TALİHLİ|TALIHLI|ADET|BİLET|BILET|KUPON)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseAltiliPayoutsFromJson(
  json: any,
  raceCount: number
): Hippodrome['altiliPayouts'] | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const out: NonNullable<Hippodrome['altiliPayouts']> = {};
  const priorityMap = new Map<'first' | 'second', number>();

  const recordCandidate = (
    label: string,
    rawAmount: unknown,
    priority: number,
    winnersLabel?: string
  ) => {
    const win = classifyAltiliPayoutWindow(label, raceCount);
    if (!win) return;
    if (typeof rawAmount === 'string') {
      const upperVal = rawAmount.toLocaleUpperCase('tr-TR');
      if (upperVal.includes('/') || upperVal.includes('TEVZİ') || upperVal.includes('TEVZII')) {
        return;
      }
    }
    const amountTl = parseTurkishTlAmount(rawAmount);
    if (amountTl <= 0) return;
    const prevPriority = priorityMap.get(win) ?? 0;
    if (!out[win] || priority > prevPriority) {
      priorityMap.set(win, priority);
      out[win] = {
        window: win,
        label: win === 'second' ? "2. 6'lı Ganyan" : raceCount >= 7 ? "1. 6'lı Ganyan" : "6'lı Ganyan",
        amountTl,
        ...(winnersLabel ? { winnersLabel } : {}),
      };
    }
  };

  const extractFromFormattedString = (rawText: string, priority: number) => {
    const cleaned = stripHorseCombinationsAndMeta(rawText);
    const matches = cleaned.matchAll(
      /((?:[12]\s*\.?\s*)?(?:6['’]?\s*L[Iİıi]|ALTILI)\s*GANYAN)\s*[:\-|]?\s*((?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?)\s*(?:₺|TL\b|tl\b)/gi
    );
    for (const m of matches) {
      recordCandidate(m[1], m[2], priority);
    }
  };

  const IGNORED_META_KEYS = /(TEVZII|HAVUZ|HASILAT|DEVIR|DEVREDEN|SATIS|KAZANAN|ADET|KISI|TALIHLI|BIRIM|ORAN|SONUC|KOMBINASYON|KOD|NO|ID|TARIH|SAAT)/;

  const scanNode = (node: any, depth = 0) => {
    if (!node || depth > 5) return;
    if (Array.isArray(node)) {
      node.forEach((item) => scanNode(item, depth + 1));
      return;
    }
    if (typeof node === 'string') {
      extractFromFormattedString(node, 1);
      return;
    }
    if (typeof node !== 'object') return;

    const labelField =
      node.BAHIS ??
      node.BAHIS_ADI ??
      node.BAHISTURU ??
      node.TUR ??
      node.OYUN ??
      node.AD ??
      node.LABEL ??
      node.baslik;
    // Never treat TEVZII (total pool turnover) or BIRIM_FIYAT as winning ticket payout (IKRAMIYE)
    const explicitIkramiye =
      node.IKRAMIYE ??
      node.IKRAMIYE_TUTARI ??
      node.BILET_IKRAMIYE ??
      node.IKRAMIYE_BEDELI ??
      node.ikramiye ??
      node.ikramiyeTutari ??
      node.biletIkramiye;
    const genericTutar = node.TUTAR ?? node.MIKTAR ?? node.AMOUNT ?? node.tutar;
    const winnersField = node.KAZANAN_ADET ?? node.TALIHLI ?? node.KAZANAN ?? node.kazanan;

    if (typeof labelField === 'string') {
      if (explicitIkramiye !== undefined && explicitIkramiye !== null) {
        recordCandidate(
          labelField,
          explicitIkramiye,
          3,
          winnersField !== undefined ? String(winnersField) : undefined
        );
      } else if (genericTutar !== undefined && genericTutar !== null) {
        recordCandidate(
          labelField,
          genericTutar,
          2,
          winnersField !== undefined ? String(winnersField) : undefined
        );
      } else {
        extractFromFormattedString(labelField, 1);
      }
    }

    // Explicit direct payout keys only (e.g. ALTILI_1_IKRAMIYE, ALTILI_GANYAN_IKRAMIYE)
    for (const [k, v] of Object.entries(node)) {
      const upperK = k
        .toLocaleUpperCase('tr-TR')
        .replace(/İ/g, 'I')
        .replace(/Ş/g, 'S')
        .replace(/Ğ/g, 'G')
        .replace(/Ü/g, 'U')
        .replace(/Ö/g, 'O')
        .replace(/Ç/g, 'C');
      if (
        (upperK.includes('ALTILI') || upperK.includes('6LI')) &&
        !IGNORED_META_KEYS.test(upperK) &&
        (upperK.includes('IKRAMIYE') || upperK.includes('TUTAR') || upperK.includes('PRIZE')) &&
        (typeof v === 'number' || typeof v === 'string')
      ) {
        recordCandidate(upperK.replace(/_/g, ' ') + ' GANYAN', v, 2);
      }
      if (typeof v === 'object' || typeof v === 'string') {
        scanNode(v, depth + 1);
      }
    }
  };

  scanNode(json);
  return out.first || out.second ? out : undefined;
}

export function parseAltiliPayoutsFromHtml(
  html: string,
  raceCount: number
): Hippodrome['altiliPayouts'] | undefined {
  if (!html || typeof html !== 'string') return undefined;
  const out: NonNullable<Hippodrome['altiliPayouts']> = {};
  const priorityMap = new Map<'first' | 'second', number>();

  const recordCandidate = (label: string, rawAmount: string, priority: number) => {
    const win = classifyAltiliPayoutWindow(label, raceCount);
    if (!win) return;
    const amountTl = parseTurkishTlAmount(rawAmount);
    if (amountTl <= 0) return;
    const prevPriority = priorityMap.get(win) ?? 0;
    if (!out[win] || priority > prevPriority) {
      priorityMap.set(win, priority);
      out[win] = {
        window: win,
        label: win === 'second' ? "2. 6'lı Ganyan" : raceCount >= 7 ? "1. 6'lı Ganyan" : "6'lı Ganyan",
        amountTl,
      };
    }
  };

  // Normalize HTML source newlines first so formatted <tr>...<td>...</td></tr> rows stay together on one line
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/<(tr|li|p|div|br|h[1-6])[^>]*>/gi, '\n')
    .replace(/<(td|th)[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&apos;|&#39;|&rsquo;/gi, "'")
    .replace(/[ \t]+/g, ' ');

  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const labelRe = /((?:[12]\s*\.?\s*)?(?:6['’]?\s*L[Iİıi]|ALTILI)\s*GANYAN)/gi;
  const skipAmountPrefixRe = /(TEVZ[İI]İ|TEVZII|HAVUZ|HASILAT|DEV[İI]R|DAĞITILACAK|DAGITILACAK|TOPLAM|BİRİM|BIRIM)\s*[:\-|]?\s*$/i;
  const ikramiyePrefixRe = /(İKRAMİYE|IKRAMIYE|BİLET|BILET|VERDİ|VERDI)\s*[:\-|]?\s*$/i;
  const nextBetHeadingRe = /(?:[1-7]['’]?\s*L[Iİıi]|ALTILI|BEŞLİ|DÖRTLÜ|ÜÇLÜ|YEDİLİ)\s*GANYAN|ÇİFTE|İKİLİ|SIRALI|TABELA|PLASE/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/(?:6['’]?\s*L[Iİıi]|ALTILI)\s*GANYAN/i.test(line)) continue;

    // Look at the current line; if payout is not on this line (e.g. stacked <div> layout),
    // append up to 4 following lines stopping before another bet type starts.
    const hasMoneyOnLine = /(?:₺|TL\b|tl\b|,\d{2})/.test(stripHorseCombinationsAndMeta(line));
    let windowText = line;
    if (!hasMoneyOnLine) {
      const parts = [line];
      for (let look = 1; look <= 4 && i + look < lines.length; look++) {
        const nextLine = lines[i + look];
        if (nextBetHeadingRe.test(nextLine)) break;
        parts.push(nextLine);
      }
      windowText = parts.join(' | ');
    }

    labelRe.lastIndex = 0;
    const labelMatches: Array<{ label: string; start: number; end: number }> = [];
    let lm: RegExpExecArray | null;
    while ((lm = labelRe.exec(windowText)) !== null) {
      // Ensure this match isn't part of 5'li/7'li/4'lü etc.
      const beforeChar = lm.index > 0 ? windowText[lm.index - 1] : '';
      if (/\d/.test(beforeChar)) continue;
      labelMatches.push({ label: lm[1], start: lm.index, end: lm.index + lm[0].length });
    }

    for (let li = 0; li < labelMatches.length; li++) {
      const cur = labelMatches[li];
      const nextStart = li + 1 < labelMatches.length ? labelMatches[li + 1].start : windowText.length;
      const sliceRaw = windowText.slice(cur.end, nextStart);
      const sliceClean = stripHorseCombinationsAndMeta(sliceRaw);

      // First pass: look for explicit TL / ₺ currency amounts in this segment
      const tlMatches = Array.from(
        sliceClean.matchAll(/((?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?)\s*(?:₺|TL\b|tl\b)/gi)
      );
      let chosenAmount: string | null = null;
      let chosenPriority = 1;

      if (tlMatches.length > 0) {
        const filtered = tlMatches.filter((m) => {
          const before = sliceClean.slice(Math.max(0, (m.index ?? 0) - 32), m.index ?? 0);
          return !skipAmountPrefixRe.test(before);
        });
        const explicitIkr = filtered.find((m) => {
          const before = sliceClean.slice(Math.max(0, (m.index ?? 0) - 32), m.index ?? 0);
          return ikramiyePrefixRe.test(before);
        });
        const picked = explicitIkr || filtered[filtered.length - 1];
        if (picked) {
          chosenAmount = picked[1];
          chosenPriority = explicitIkr ? 3 : 2;
        }
      }

      // Second pass: if no TL/₺ suffix, look for Turkish decimal format (e.g. "18.420,55" or "420,50")
      if (!chosenAmount) {
        const decMatches = Array.from(
          sliceClean.matchAll(/((?:\d{1,3}(?:\.\d{3})*|\d+),\d{2})\b/g)
        );
        const filteredDec = decMatches.filter((m) => {
          const before = sliceClean.slice(Math.max(0, (m.index ?? 0) - 32), m.index ?? 0);
          return !skipAmountPrefixRe.test(before);
        });
        if (filteredDec.length > 0) {
          chosenAmount = filteredDec[filteredDec.length - 1][1];
          chosenPriority = 1;
        }
      }

      if (chosenAmount) {
        recordCandidate(cur.label, chosenAmount, chosenPriority);
      }
    }
  }

  return out.first || out.second ? out : undefined;
}

/**
 * Fetch official TJK results for finished races in a hippodrome and attach them to each Horse.
 */
export async function fetchOfficialResultsForHippodrome(
  hippo: Hippodrome
): Promise<Hippodrome | null> {
  if (!hippo.date || hippo.date.length !== 8) return null;
  const resultsByRaceCode = new Map<string, Map<string, OfficialHorseResult>>();
  const resultsByRaceNo = new Map<number, Map<string, OfficialHorseResult>>();
  const stewardsByRaceCode = new Map<string, StewardsIncident[]>();
  const stewardsByRaceNo = new Map<number, StewardsIncident[]>();
  let chronometricLinks: Array<{ label: string; url: string }> = [];
  let discoveredLinks: TjkDiscoveredLink[] = [];
  let jsonPayouts: Hippodrome['altiliPayouts'] | undefined;
  let htmlPayouts: Hippodrome['altiliPayouts'] | undefined;

  if (hippo.key) {
    try {
      const json = await fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${hippo.date}/full/${hippo.key}.json`);
      jsonPayouts = parseAltiliPayoutsFromJson(json, hippo.races.length);
      const kosular = json?.kosular || json?.KOSULAR || [];
      if (Array.isArray(kosular)) {
        kosular.forEach((k: any) => {
          const raceCode = String(k?.KOD || '').trim();
          const raceNo = parseInt(String(k?.NO || k?.KOSU_NO || '0'), 10) || 0;
          const horseResultMap = new Map<string, OfficialHorseResult>();
          const atlar = k?.atlar || k?.ATLAR || [];
          if (!Array.isArray(atlar)) return;
          atlar.forEach((a: any) => {
            const rank = parseInt(String(a?.SONUC || '0'), 10);
            if (isNaN(rank) || rank <= 0) return;
            const horseId = String(a?.KOD || '').trim();
            const progNo = String(parseInt(String(a?.NO || '0'), 10) || '').trim();
            const gny = parseNumber(a?.GANYAN ?? a?.GNY ?? a?.GANYAN_ORANI ?? a?.ORAN);
            const agfPct = parseNumber(a?.AGF1 || a?.AGF2);
            const agfRank = parseInt(String(a?.AGFSIRA1 || a?.AGFSIRA2 || '0'), 10) || 0;
            const res: OfficialHorseResult = {
              rank,
              time: a?.DERECE ? String(a.DERECE).trim() : '-',
              margin: a?.FARK ? String(a.FARK).replace(/\s+/g, ' ').trim() : '',
              ganyan: gny > 0 ? gny : undefined,
              agfPct: agfPct > 0 ? agfPct : undefined,
              agfRank: agfRank > 0 ? agfRank : undefined,
              lateBreak: a?.GECCIKIS_BOY ? String(a.GECCIKIS_BOY).replace(/\s+/g, ' ').trim() : undefined,
            };
            if (horseId && horseId !== '0') horseResultMap.set(`id:${horseId}`, res);
            if (progNo) horseResultMap.set(`no:${progNo}`, res);
          });

          const jsonIncidents = parseStewardsFromResultsJson(k, hippo.date);
          if (jsonIncidents.length > 0) {
            if (raceCode) stewardsByRaceCode.set(raceCode, jsonIncidents);
            if (raceNo > 0) stewardsByRaceNo.set(raceNo, jsonIncidents);
          }

          if (horseResultMap.size > 0) {
            if (raceCode) resultsByRaceCode.set(raceCode, horseResultMap);
            if (raceNo > 0) resultsByRaceNo.set(raceNo, horseResultMap);
          }
        });
      }
    } catch {
      // Fallback to HTML below
    }
  }

  const finishedCount = Math.max(
    resultsByRaceCode.size,
    resultsByRaceNo.size,
    hippo.races.filter((r) => r.hasOfficialResults || r.horses.some((h) => Boolean(h.officialResult)))
      .length
  );
  const needsHtmlResults = Math.max(resultsByRaceCode.size, resultsByRaceNo.size) === 0;
  const needsHtmlAltiliPayout =
    finishedCount >= 6 &&
    (!jsonPayouts?.first || (hippo.races.length >= 7 && !jsonPayouts?.second));

  if ((needsHtmlResults || needsHtmlAltiliPayout) && hippo.code) {
    const yyyy = hippo.date.slice(0, 4);
    const mm = hippo.date.slice(4, 6);
    const dd = hippo.date.slice(6, 8);
    const todayStr = getDateString(0);
    const yesterdayStr = getDateString(-1);
    const era = hippo.date === todayStr ? 'today' : hippo.date === yesterdayStr ? 'yesterday' : 'past';

    const url = `${TJK_RESULTS_HTML_BASE}?sehirId=${encodeURIComponent(
      hippo.code
    )}&tarih=${encodeURIComponent(`${dd}/${mm}/${yyyy}`)}&sehirAdi=${encodeURIComponent(
      hippo.city
    )}&era=${era}`;

    const html = await fetchTextFromTJK(url);
    if (html) {
      htmlPayouts = parseAltiliPayoutsFromHtml(html, hippo.races.length);
    }

    if (needsHtmlResults && html && html.includes('<table')) {
      discoveredLinks = [];
      const parsedStewards = parseStewardsAndLinksFromHtml(html, hippo.date);
      chronometricLinks = parsedStewards.chronometricLinks;
      parsedStewards.incidentsByRaceCode.forEach((incs, code) => {
        const existing = stewardsByRaceCode.get(code) || [];
        stewardsByRaceCode.set(code, [...existing, ...incs]);
      });

      if (typeof DOMParser !== 'undefined') {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const containers = Array.from(doc.querySelectorAll('div[id^="kosubilgisi-"]'));

        containers.forEach((div) => {
          const raceCode = div.id.replace('kosubilgisi-', '').trim();
          const table = div.querySelector('table');
          if (!table || !raceCode) return;

          const horseResultMap = new Map<string, OfficialHorseResult>();
          const rows = Array.from(table.querySelectorAll('tbody tr'));
          rows.forEach((tr) => {
            const cells = Array.from(tr.querySelectorAll('td'));
            if (cells.length < 11) return;

            const rankText = (cells[1]?.textContent || '').replace(/\s+/g, '').trim();
            const rank = parseInt(rankText, 10);
            if (isNaN(rank) || rank <= 0) return;

            const link = cells[2]?.querySelector('a[href*="QueryParameter_AtId="]');
            const href = link?.getAttribute('href') || '';
            const idMatch = href.match(/QueryParameter_AtId=(\d+)/);
            const horseId = idMatch ? idMatch[1] : '';

            const nameText = (cells[2]?.textContent || '').replace(/\s+/g, ' ').trim();
            const noMatch = nameText.match(/\((\d+)\)/);
            const progNo = noMatch ? noMatch[1] : '';

            const time = (cells[9]?.textContent || '').replace(/\s+/g, '').trim();
            const gny = parseNumber((cells[10]?.textContent || '').replace(/[^\d.,]/g, '').trim());
            const agfRaw = (cells[11]?.textContent || '').replace(/\s+/g, '').trim();
            const agfMatch = agfRaw.match(/%([0-9.,]+)(?:\((\d+)\))?/);
            const agfPct = agfMatch ? parseNumber(agfMatch[1]) : 0;
            const agfRank = agfMatch?.[2] ? parseInt(agfMatch[2], 10) : 0;
            const margin = (cells[13]?.textContent || '').replace(/\s+/g, ' ').trim();
            const lateBreak = (cells[14]?.textContent || '').replace(/\s+/g, ' ').trim();

            const res: OfficialHorseResult = {
              rank,
              time: time || '-',
              margin: margin || '',
              ganyan: gny > 0 ? gny : undefined,
              agfPct: agfPct > 0 ? agfPct : undefined,
              agfRank: agfRank > 0 ? agfRank : undefined,
              lateBreak: lateBreak || undefined,
            };

            if (horseId) horseResultMap.set(`id:${horseId}`, res);
            if (progNo) horseResultMap.set(`no:${progNo}`, res);
          });

          if (horseResultMap.size > 0) {
            resultsByRaceCode.set(raceCode, horseResultMap);
          }
        });
      }
    }
  }

  const altiliPayouts: NonNullable<Hippodrome['altiliPayouts']> = {
    ...(hippo.altiliPayouts || {}),
    ...(htmlPayouts || {}),
    ...(jsonPayouts || {}),
  };
  const hasPayouts = Boolean(altiliPayouts.first || altiliPayouts.second);
  if (resultsByRaceCode.size === 0 && resultsByRaceNo.size === 0 && !hasPayouts) return null;

  let anyUpdated = hasPayouts;
  const updatedRaces = hippo.races.map((r) => {
    const rMap = resultsByRaceCode.get(r.code) || resultsByRaceNo.get(r.number);
    const raceStewards = stewardsByRaceCode.get(r.code) || stewardsByRaceNo.get(r.number) || r.stewardsReports;
    if (!rMap) return r;
    anyUpdated = true;
    return {
      ...r,
      hasOfficialResults: true,
      stewardsReports: raceStewards,
      chronometricLinks: chronometricLinks.length > 0 ? chronometricLinks : r.chronometricLinks,
      discoveredLinks: discoveredLinks.length > 0 ? discoveredLinks : r.discoveredLinks,
      horses: r.horses.map((h) => {
        const res =
          rMap.get(`id:${h.id}`) || rMap.get(`no:${parseInt(h.startNumber, 10)}`) || h.officialResult;
        return res ? { ...h, officialResult: res } : h;
      }),
    };
  });

  if (!anyUpdated) return null;
  return {
    ...hippo,
    ...(hasPayouts ? { altiliPayouts } : {}),
    races: updatedRaces,
  };
}

export function parseHippodromeData(
  name: string,
  city: string,
  key: string,
  code: string,
  date: string,
  fullData: any,
  agfData: any,
  isNightHint: boolean,
  settings: AlgorithmSettings,
  ingestMode: IngestMode = 'LIVE',
  options?: { skipScoring?: boolean; monteCarloIterations?: number }
): Hippodrome {
  const agfMap = new Map<string, { agf1: number; agf2: number; rank: number }>();

  if (agfData) {
    const pools = Array.isArray(agfData) ? agfData : [agfData];
    pools.forEach((pool: any, poolIdx: number) => {
      const raceList = pool?.kosular || pool?.muhtemeller || [];
      if (!Array.isArray(raceList)) return;
      raceList.forEach((k: any) => {
        if (!k) return;
        const raceId = String(parseInt(k.KOSU_NO || k.NO || '0', 10));
        const horses = k.atlar || k.muhtemeller || [];
        if (!Array.isArray(horses)) return;
        horses.forEach((h: any) => {
          if (!h) return;
          const horseNo = String(parseInt(h.NO || h.SIRA || '0', 10));
          const val = parseNumber(h.AGFORAN ?? h.AGF ?? h.ORAN);
          const rank = parseInt(String(h.AGFSIRANO || '0'), 10) || 0;
          const mapKey = `${raceId}_${horseNo}`;
          const existing = agfMap.get(mapKey) || { agf1: 0, agf2: 0, rank: 0 };
          if (poolIdx === 0) {
            existing.agf1 = Math.max(existing.agf1, val);
            if (rank > 0) existing.rank = rank;
          } else {
            existing.agf2 = Math.max(existing.agf2, val);
            if (!existing.rank && rank > 0) existing.rank = rank;
          }
          agfMap.set(mapKey, existing);
        });
      });
    });
  }

  let weather: WeatherInfo | undefined;
  if (fullData.hava) {
    const hv = fullData.hava;
    weather = {
      text: hv.HAVA_TR || 'Açık',
      temperature: typeof hv.SICAKLIK === 'number' ? hv.SICAKLIK : null,
      humidity: typeof hv.NEM === 'number' ? hv.NEM : null,
      isNight: Boolean(hv.GECE ?? isNightHint),
      turfCondition: hv.CIM_TR || '',
      dirtCondition: hv.KUM_TR || '',
      turfWeight: Number(hv.CIMPISTAGIRLIGI) || 0,
      dirtWeight: Number(hv.KUMPISTAGIRLIGI) || 0,
    };
  }

  const rawRaces = fullData.KOSULAR || fullData.kosular || [];

  const races: Race[] = rawRaces
    .map((r: any): Race | null => {
      if (!r) return null;
      const raceNo = parseInt(String(r.KOSU_NO || r.NO || '0'), 10);
      const distMeters = parseInt(String(r.MESAFE || '1400'), 10) || 1400;
      const surfaceRaw = String(r.PIST || 'KUM').toUpperCase();
      const surfaceLabel = String(r.PISTADI_TR || toTitleCase(surfaceRaw));
      const raceTypeText = String(r.CINSDETAY_TR || r.KOSU_ADI || r.TUR || 'Koşu');
      const raceGroupInfo = String(r.GRUP_TR || r.GRUPKISA || '');
      const raceBreed = inferBreed(`${raceTypeText} ${raceGroupInfo}`, String(r.IRK_TR || r.IRK || ''));

      const rawHorses = r.ATLAR || r.atlar || [];
      const seenHorseIds = new Set<string>();
      const horses: Horse[] = rawHorses
        .map((h: any, idx: number): Horse | null => {
          if (!h) return null;
          const startNoRaw = String(extract(h, ['NO', 'AT_NO', 'SIRA'], String(idx + 1)));
          const startNoInt = String(parseInt(startNoRaw, 10) || idx + 1);
          const startGate =
            parseInt(String(extract(h, ['START', 'KULVAR'], startNoInt)), 10) ||
            parseInt(startNoInt, 10);

          const agfFromPool = agfMap.get(`${raceNo}_${startNoInt}`);
          const directAgf1 = parseNumber(extract(h, ['AGF1', 'AGF', 'AGFORAN']));
          const directAgf2 = parseNumber(extract(h, ['AGF2']));
          const finalAgf1 = directAgf1 > 0 ? directAgf1 : agfFromPool?.agf1 || 0;
          const finalAgf2 = directAgf2 > 0 ? directAgf2 : agfFromPool?.agf2 || 0;
          const agfRank =
            parseInt(String(extract(h, ['AGFSIRA1', 'AGFSIRA2'], agfFromPool?.rank || '0')), 10) ||
            0;

          const father = toTitleCase(extract(h, ['BABA', 'BABA_ADI', 'BABA_AD', 'SIRE_NAME']));
          const mother = toTitleCase(extract(h, ['ANNE', 'ANNE_ADI', 'ANNE_AD', 'DAM_NAME']));
          const broodmareSire = toTitleCase(extract(h, ['ANNEBABA']));
          let origin = 'Bilgi Yok';
          if (father && mother) origin = `${father} - ${mother}`;
          else if (father) origin = father;
          else if (mother) origin = mother;

          const jockey = toTitleCase(
            extract(h, ['JOKEYADI', 'JOKEY_ADI_SOYADI', 'JOKEY_ADI', 'JOKEY', 'BINICI'])
          );
          const owner = toTitleCase(
            extract(h, ['SAHIPADI', 'SAHIP_ADI', 'SAHIP_ADI_SOYADI', 'SAHIP', 'OWNER'])
          );
          const trainer = toTitleCase(
            extract(h, ['ANTRENORADI', 'ANTRENOR_ADI', 'ANTRENOR_ADI_SOYADI', 'ANTRENOR'])
          );

          const ganyan = parseNumber(extract(h, ['GANYAN']));
          const ageStr = String(extract(h, ['YAS', 'YASI'], '-'));
          const horseBreed = inferBreed(`${raceTypeText} ${raceGroupInfo} ${h.IRK_TR || ''}`, ageStr);
          const rawSon6 = String(extract(h, ['SON6', 'SON_6', 'S6'], ''));
          const cleanSon6 = rawSon6.replace(/[^0-9]/g, '');

          const rawKod = String(extract(h, ['KOD', 'ID', 'AT_ID'], '')).trim();
          const rawKey = h.KEY ? String(h.KEY).trim() : '';
          let horseId =
            rawKod && rawKod !== '0'
              ? rawKod
              : rawKey && rawKey !== '0'
                ? rawKey
                : `${key}_${raceNo}_${startNoInt}_${idx}`;
          if (seenHorseIds.has(horseId)) {
            horseId = `${horseId}_${startNoInt}_${idx}`;
          }
          seenHorseIds.add(horseId);

          const cached = horseHistoryCache.get(horseId);
          const raceCodeStr = String(r.KOD || '');
          const sortedCachedPast = cached?.pastRaces
            ? filterPastRacesBeforeRace(cached.pastRaces, date, raceCodeStr)
            : [];
          const rawKgs = parseInt(String(extract(h, ['KGS', 'ARA', 'GUN'], '0')), 10) || 0;
          const exactKgs =
            sortedCachedPast.length > 0
              ? calendarDaysBetween(date, sortedCachedPast[0].date || sortedCachedPast[0].dateTimestamp)
              : null;
          const reconciledKgs =
            exactKgs !== null && exactKgs >= 0 && (!rawKgs || Math.abs(exactKgs - rawKgs) >= 1)
              ? exactKgs
              : rawKgs;

          return {
            id: horseId,
            key: h.KEY ? String(h.KEY) : undefined,
            name: toTitleCase(extract(h, ['AD', 'AT_ADI', 'NAME'])) || 'İsimsiz',
            jockey: jockey || 'Belirsiz',
            jockeyCode: h.JOKEYKODU ? String(h.JOKEYKODU) : undefined,
            origin,
            father,
            mother,
            sireCode: h.BABAKODU ? String(h.BABAKODU) : undefined,
            broodmareSire,
            breed: horseBreed !== 'Bilinmiyor' ? horseBreed : raceBreed,
            weight: parseNumber(extract(h, ['KILO', 'KG'])) || 55,
            extraWeight: parseNumber(extract(h, ['FAZLAKILO'])),
            apprenticeAllowance: parseNumber(extract(h, ['APRANTIKILOINDIRIMI'])),
            startNumber: startNoRaw, // Original TJK program number — never modified!
            startGate,
            age: ageStr,
            coatColor: parseCoatColor(ageStr),
            sex: String(extract(h, ['CINSIYET'], '')),
            equipment: String(extract(h, ['TAKI'], '')).trim(),
            lastSix: rawSon6,
            lastSixClean: cleanSon6,
            son20: parseInt(String(extract(h, ['SON20'], '0')), 10) || 0,
            agfPercentage: finalAgf1,
            agf2Percentage: finalAgf2,
            agfRank,
            ganyan,
            handicap: parseInt(String(extract(h, ['HANDIKAP', 'HANDIKAP_PUANI', 'HP'], '0')), 10) || 0,
            daysSinceLastRace: reconciledKgs,
            bestTime: h.ENIYIDERECE ? String(h.ENIYIDERECE) : undefined,
            bestTimeDesc: h.ENIYIDERECEACIKLAMA ? String(h.ENIYIDERECEACIKLAMA) : undefined,
            bestTimeDiffHippodrome: Boolean(h.ENIYIDERECEFARKLIHIPODROM),
            owner,
            trainer,
            trainerCode: h.ANTRENORKODU ? String(h.ANTRENORKODU) : undefined,
            formaUrl: h.FORMA ? String(h.FORMA) : undefined,
            scratched: Boolean(h.KOSMAZ),
            stablemate: h.EKURI ? String(h.EKURI) : false,
            predictionScore: 0,
            pastRaces: sortedCachedPast,
            surfaceStats: cached?.surfaceStats || [],
            gallops: cached?.gallops || [],
          };
        })
        .filter((h: Horse | null): h is Horse => h !== null)
        .sort((a: Horse, b: Horse) => parseInt(a.startNumber, 10) - parseInt(b.startNumber, 10));

      const raceObj: Race = {
        number: raceNo,
        code: String(r.KOD || ''),
        raceDate: date,
        time: r.SAAT || '00:00',
        distance: `${distMeters}m`,
        distanceMeters: distMeters,
        type: raceTypeText,
        groupInfo: raceGroupInfo,
        breed: raceBreed,
        surface: surfaceRaw,
        surfaceLabel,
        bestTime: String(r.ENIYIDERECE || ''),
        bestTimeDesc: String(r.ENIYIDERECEACIKLAMA || ''),
        prizes: Array.isArray(r.ikramiyeler) ? r.ikramiyeler : [],
        horses,
        agfOdds: {},
      };

      if (options?.skipScoring) {
        return raceObj;
      }
      return scoreRaceHorses(raceObj, city, settings, {
        ingestMode,
        referenceDateYmd: date,
        monteCarloIterations: options?.monteCarloIterations ?? 1500,
      });
    })
    .filter((r: Race | null): r is Race => r !== null);

  return {
    name,
    city,
    key,
    code,
    date,
    weather,
    races: races.sort((a, b) => a.number - b.number),
  };
}