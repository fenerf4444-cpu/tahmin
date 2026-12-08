import { HIPPODROMES } from '../data/roster';
import { SurfaceType, TrackConditionType, WeatherType } from '../types/game';
import {
  TjkBreed,
  TjkCoatType,
  TjkDataSource,
  TjkHippodromeProgram,
  TjkHippodromeSummary,
  TjkHorseEntry,
  TjkOfficialResultRow,
  TjkRaceEntry,
  TjkSilkSpec,
} from '../types/tjk';
import { computeTjkRaceField } from './TjkAlgoEngine';

const SILK_COLOR_DICT: { tokens: string[]; hex: string }[] = [
  { tokens: ['koyu yeşil', 'orman yeşil'], hex: '#14532d' },
  { tokens: ['açık mavi', 'gök mavi', 'turkuaz'], hex: '#0ea5e9' },
  { tokens: ['koyu mavi', 'lacivert'], hex: '#1e3a8a' },
  { tokens: ['bayrak kırmızı', 'kırmızı', 'al'], hex: '#dc2626' },
  { tokens: ['mavi', 'saks'], hex: '#2563eb' },
  { tokens: ['yeşil'], hex: '#16a34a' },
  { tokens: ['sarı', 'limon'], hex: '#eab308' },
  { tokens: ['altın', 'gold', 'yaldız'], hex: '#f59e0b' },
  { tokens: ['turuncu', 'kavuniçi', 'portakal'], hex: '#ea580c' },
  { tokens: ['beyaz', 'ekru'], hex: '#f8fafc' },
  { tokens: ['siyah'], hex: '#18181b' },
  { tokens: ['mor', 'eflatun', 'lila'], hex: '#7c3aed' },
  { tokens: ['pembe', 'fuşya'], hex: '#ec4899' },
  { tokens: ['bordo', 'vişne'], hex: '#881337' },
  { tokens: ['kahve', 'kahverengi', 'taba'], hex: '#78350f' },
  { tokens: ['gri', 'füme', 'gümüş'], hex: '#64748b' },
  { tokens: ['krem', 'bej'], hex: '#fde68a' },
];

const FALLBACK_PALETTE = [
  ['#dc2626', '#f8fafc'],
  ['#2563eb', '#fde047'],
  ['#16a34a', '#f8fafc'],
  ['#d97706', '#111827'],
  ['#7c3aed', '#f8fafc'],
  ['#0ea5e9', '#0f172a'],
  ['#be123c', '#fde047'],
  ['#0f766e', '#f8fafc'],
  ['#ea580c', '#1e293b'],
  ['#4f46e5', '#f8fafc'],
];

function extractColorFromClause(clause: string): string | null {
  const low = clause.toLocaleLowerCase('tr-TR');
  for (const entry of SILK_COLOR_DICT) {
    if (entry.tokens.some((tok) => low.includes(tok))) {
      return entry.hex;
    }
  }
  return null;
}

export function parseSilk(formaStr: string, horseNo: number): TjkSilkSpec {
  const raw = (formaStr || '').trim();
  const [fbPrimary, fbSecondary] = FALLBACK_PALETTE[(Math.max(1, horseNo) - 1) % FALLBACK_PALETTE.length];
  if (!raw) {
    return {
      bodyColor: fbPrimary,
      sleeveColor: fbPrimary,
      capColor: fbSecondary,
      accentColor: fbSecondary,
      pattern: horseNo % 2 === 0 ? 'stripes' : 'sash',
      rawText: 'Klasik Eküri Forması',
    };
  }

  const low = raw.toLocaleLowerCase('tr-TR');
  const clauses = low
    .split(/[,;/]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  let bodyColor = extractColorFromClause(clauses[0] ?? low) ?? fbPrimary;
  let accentColor = fbSecondary;
  let sleeveColor = bodyColor;
  let capColor = bodyColor;

  let pattern: TjkSilkSpec['pattern'] = 'solid';
  if (/(kareli|damalı|ekose)/.test(low)) pattern = 'checks';
  else if (/(benek|puantiye|nokta)/.test(low)) pattern = 'dots';
  else if (/(çizgili|şeritli|bantlı|çubuklu)/.test(low)) pattern = 'stripes';
  else if (/(çapraz|kuşaklı|eşarp)/.test(low)) pattern = 'sash';
  else if (/(yıldız)/.test(low)) pattern = 'stars';
  else if (/(baklava|elmas|karo)/.test(low)) pattern = 'diamond';
  else if (/(parçalı|iki renk|yarı)/.test(low)) pattern = 'halves';

  for (const c of clauses) {
    const col = extractColorFromClause(c);
    if (!col) continue;
    if (/kasket|şapka|kep/.test(c)) {
      capColor = col;
    } else if (/kol/.test(c)) {
      sleeveColor = col;
    } else if (c === clauses[0]) {
      bodyColor = col;
    } else {
      accentColor = col;
    }
  }

  // If primary and accent ended up identical, guarantee crisp contrast
  if (accentColor === bodyColor) {
    accentColor = bodyColor === '#f8fafc' ? '#1e293b' : '#f8fafc';
  }
  if (!clauses.some((c) => /kasket|şapka|kep/.test(c))) {
    capColor = accentColor;
  }

  return {
    bodyColor,
    sleeveColor,
    capColor,
    accentColor,
    pattern,
    rawText: raw,
  };
}

export function parseHorseAgeAndCoat(yasStr: string): { age: number; coat: TjkCoatType } {
  const s = (yasStr || '').toLocaleLowerCase('tr-TR').trim();
  const ageMatch = s.match(/(\d+)/);
  const age = ageMatch ? Math.max(2, Math.min(12, Number(ageMatch[1]))) : 4;

  let coat: TjkCoatType = 'DORU';
  if (/\b(yağız|yagiz|yg|siyah)\b/.test(s) || s.endsWith('y')) coat = 'YAGIZ';
  else if (/\b(kula|ku)\b/.test(s)) coat = 'KULA';
  else if (/\b(kır|kir|kr|k)\b/.test(s)) coat = 'KIR';
  else if (/\b(al|a)\b/.test(s)) coat = 'AL';
  else if (/\b(doru|dr|d)\b/.test(s)) coat = 'DORU';
  else if (s.includes('kır') || s.includes('kir')) coat = 'KIR';
  else if (s.includes('yağız') || s.includes('yagiz')) coat = 'YAGIZ';
  else if (s.includes('kula')) coat = 'KULA';
  else if (s.includes('al')) coat = 'AL';

  return { age, coat };
}

function mapTjkHippodromeToGameId(nameOrKey: string): string {
  const low = nameOrKey.toLocaleLowerCase('tr-TR');
  if (low.includes('istanbul') || low.includes('veliefendi')) return 'veliefendi';
  if (low.includes('izmir') || low.includes('şirinyer') || low.includes('sirinyer')) return 'sirinyer';
  if (low.includes('adana') || low.includes('yeşiloba') || low.includes('yesiloba')) return 'yesiloba';
  if (low.includes('bursa') || low.includes('osmangazi')) return 'osmangazi';
  if (low.includes('antalya')) return 'antalya';
  if (low.includes('ankara')) return 'ankara';
  if (low.includes('elazığ') || low.includes('elazig')) return 'elazig';
  if (low.includes('kocaeli') || low.includes('kartepe')) return 'kartepe';
  if (low.includes('şanlıurfa') || low.includes('sanliurfa') || low.includes('urfa')) return 'sanliurfa';
  if (low.includes('diyarbakır') || low.includes('diyarbakir')) return 'diyarbakir';
  return HIPPODROMES[0].id;
}

function mapTjkSurface(pistStr: string): SurfaceType {
  const low = (pistStr || '').toLocaleLowerCase('tr-TR');
  if (low.includes('sentetik') || low.includes('poly')) return 'synthetic';
  if (low.includes('kum')) return 'dirt';
  return 'turf';
}

function mapTjkWeather(havaStr: string, isNight: boolean): { weather: WeatherType; condition: TrackConditionType } {
  const low = (havaStr || '').toLocaleLowerCase('tr-TR');
  if (low.includes('sağanak') || low.includes('şiddetli yağmur')) {
    return { weather: 'heavy_rain', condition: 'agir' };
  }
  if (low.includes('yağmur') || low.includes('yağış')) {
    return { weather: 'light_rain', condition: 'islak' };
  }
  if (low.includes('sis')) {
    return { weather: 'foggy', condition: 'nemli' };
  }
  if (low.includes('kapalı')) {
    return { weather: isNight ? 'night' : 'overcast', condition: 'nemli' };
  }
  if (low.includes('bulut')) {
    return { weather: isNight ? 'night' : 'partly_cloudy', condition: 'iyi' };
  }
  return { weather: isNight ? 'night' : 'sunny', condition: 'iyi' };
}

function numVal(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(',', '.').replace(/[^0-9.-]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function strVal(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return '';
}

function getArr(obj: Record<string, unknown>, ...keys: string[]): Record<string, unknown>[] {
  for (const k of keys) {
    const v = obj[k];
    if (Array.isArray(v)) return v as Record<string, unknown>[];
  }
  return [];
}

async function fetchJsonWithProxyFallback(
  proxyUrl: string,
  directTjkUrl: string
): Promise<{ source: TjkDataSource; data: unknown } | null> {
  // Tier 1: Same-origin Express proxy (avoids browser CORS issues)
  try {
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), 5500);
    const res = await fetch(proxyUrl, { signal: ctrl.signal });
    window.clearTimeout(tid);
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean; data?: unknown };
      if (json && json.ok && json.data) {
        return { source: 'tjk_live', data: json.data };
      }
    }
  } catch {
    // Try direct TJK as Tier 2
  }

  // Tier 2: Direct TJK endpoint (in case CORS allows it in user's browser)
  try {
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(directTjkUrl, { signal: ctrl.signal });
    window.clearTimeout(tid);
    if (res.ok) {
      const data = await res.json();
      if (data) return { source: 'tjk_live', data };
    }
  } catch {
    // Fall through to deterministic fallback generator
  }

  return null;
}

function parseHipsPayload(raw: unknown): TjkHippodromeSummary[] {
  const list = Array.isArray(raw)
    ? (raw as Record<string, unknown>[])
    : raw && typeof raw === 'object'
      ? getArr(raw as Record<string, unknown>, 'hipodromlar', 'HIPODROMLAR', 'yarislar', 'YARISLAR', 'data', 'items')
      : [];

  const result: TjkHippodromeSummary[] = [];
  for (const item of list) {
    const key = strVal(item, 'KEY', 'key', 'KOD', 'kod', 'HIPODROMKODU', 'id');
    const name = strVal(item, 'AD', 'ad', 'HIPODROM', 'hipodrom', 'YER', 'yer', 'name');
    if (!key && !name) continue;
    const isNight =
      Boolean(item.GECE) ||
      Boolean(item.gece) ||
      strVal(item, 'GECEGUNDUZ', 'GUNDUZGECE').toLowerCase().includes('gece') ||
      strVal(item, 'SAAT', 'ILKSAAT', 'saat').startsWith('18') ||
      strVal(item, 'SAAT', 'ILKSAAT', 'saat').startsWith('19') ||
      strVal(item, 'SAAT', 'ILKSAAT', 'saat').startsWith('20');
    const firstRaceTime = strVal(item, 'SAAT', 'ILKSAAT', 'saat', 'firstRaceTime') || (isNight ? '18:30' : '14:00');
    const raceCount = Math.max(6, Math.min(12, Math.round(numVal(item.KOSUSAYISI ?? item.kosuSayisi ?? item.KOSULAR, 7))));
    const safeKey = key || name.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const gameHippoId = mapTjkHippodromeToGameId(name || safeKey);
    const gameHippo = HIPPODROMES.find((h) => h.id === gameHippoId) ?? HIPPODROMES[0];

    result.push({
      key: safeKey,
      name: name || gameHippo.name,
      city: gameHippo.city,
      gameHippoId,
      isNight,
      firstRaceTime,
      raceCount,
      surfaces: gameHippoId === 'antalya' ? ['synthetic', 'dirt'] : ['turf', 'dirt'],
    });
  }
  return result;
}

function parseProgramPayload(
  dateStr: string,
  summary: TjkHippodromeSummary,
  rawRaceData: unknown,
  rawAgfData: unknown,
  rawResultsData: unknown
): TjkHippodromeProgram | null {
  if (!rawRaceData || typeof rawRaceData !== 'object') return null;
  const root = rawRaceData as Record<string, unknown>;
  const kosular = getArr(root, 'kosular', 'KOSULAR', 'races', 'RACES');
  if (kosular.length === 0) return null;

  // Optional AGF lookup map: raceNo -> horseNo -> agf1
  const agfMap = new Map<number, Map<number, number>>();
  if (rawAgfData && typeof rawAgfData === 'object') {
    const agfKosular = getArr(rawAgfData as Record<string, unknown>, 'kosular', 'KOSULAR', 'agf', 'AGF');
    for (const ak of agfKosular) {
      const rNo = Math.round(numVal(ak.NO ?? ak.no ?? ak.KOSU, 0));
      const m = new Map<number, number>();
      for (const ah of getArr(ak, 'atlar', 'ATLAR', 'sonuclar', 'SONUCLAR')) {
        const hNo = Math.round(numVal(ah.NO ?? ah.no ?? ah.ATNO, 0));
        const agf = numVal(ah.AGF1 ?? ah.agf1 ?? ah.ORAN ?? ah.oran, 0);
        if (hNo > 0 && agf > 0) m.set(hNo, agf);
      }
      if (rNo > 0) agfMap.set(rNo, m);
    }
  }

  // Optional Official TJK Results map: raceNo -> rows[]
  const resultsMap = new Map<number, TjkOfficialResultRow[]>();
  if (rawResultsData && typeof rawResultsData === 'object') {
    const resKosular = getArr(rawResultsData as Record<string, unknown>, 'kosular', 'KOSULAR', 'sonuclar', 'SONUCLAR');
    for (const rk of resKosular) {
      const rNo = Math.round(numVal(rk.NO ?? rk.no ?? rk.KOSU, 0));
      const rows: TjkOfficialResultRow[] = [];
      const atlar = getArr(rk, 'atlar', 'ATLAR', 'sonuclar', 'SONUCLAR');
      for (const ra of atlar) {
        const rank = Math.round(numVal(ra.SIRA ?? ra.sira ?? ra.SONUC ?? ra.DERECESIRA, 0));
        if (rank <= 0) continue;
        rows.push({
          rank,
          horseNo: Math.round(numVal(ra.NO ?? ra.no ?? ra.ATNO, rank)),
          horseName: strVal(ra, 'AD', 'ad', 'ATADI', 'name'),
          jockeyName: strVal(ra, 'JOKEYADI', 'jokeyAdi', 'JOKEY', 'jokey'),
          timeStr: strVal(ra, 'DERECE', 'derece', 'SURE') || '-',
          marginStr: strVal(ra, 'FARK', 'fark') || '-',
          ganyan: numVal(ra.GANYAN ?? ra.ganyan, 0),
        });
      }
      rows.sort((a, b) => a.rank - b.rank);
      if (rNo > 0 && rows.length > 0) resultsMap.set(rNo, rows);
    }
  }

  const havaStr = strVal(root, 'HAVA', 'hava', 'HAVA_TR', 'weather');
  const { weather, condition } = mapTjkWeather(havaStr, summary.isNight);

  const races: TjkRaceEntry[] = kosular.map((k, idx) => {
    const no = Math.round(numVal(k.NO ?? k.no ?? k.KOSUNO, idx + 1));
    const time = strVal(k, 'SAAT', 'saat', 'time') || `${14 + idx}:00`;
    const distanceMeters = Math.max(800, Math.min(3200, Math.round(numVal(k.MESAFE ?? k.mesafe ?? k.distance, 1400))));
    const surfaceRaw = strVal(k, 'PIST', 'pist', 'PISTADI', 'surface') || 'Çim';
    const surface = mapTjkSurface(surfaceRaw);
    const cinsStr = strVal(k, 'CINS', 'cins', 'IRK', 'irk', 'GROUPACIKLAMA', 'GRUP') || '';
    const breed: TjkBreed = cinsStr.toLocaleLowerCase('tr-TR').includes('arap') ? 'ARAP' : 'INGILIZ';
    const groupLabel = strVal(k, 'GRUP', 'grup', 'KATEGORI', 'ONEMLI', 'BASLIK') || 'Şartlı 4';
    const name = strVal(k, 'ADI', 'adi', 'KOSUADI', 'BASLIK') || `${no}. Koşu (${groupLabel})`;
    const prizeLabel = strVal(k, 'IKRAMIYE', 'ikramiye', 'ODUL') || '';

    const raceAgf = agfMap.get(no);
    const rawHorses = getArr(k, 'atlar', 'ATLAR', 'horses', 'HORSES');

    const entries: TjkHorseEntry[] = rawHorses.map((ha, hIdx) => {
      const hNo = Math.round(numVal(ha.NO ?? ha.no ?? ha.ATNO, hIdx + 1));
      const hName = strVal(ha, 'AD', 'ad', 'ATADI', 'name') || `Safkan #${hNo}`;
      const ageRaw = strVal(ha, 'YAS', 'yas', 'YASIRK');
      const { age, coat } = parseHorseAgeAndCoat(ageRaw);
      const silkText = strVal(ha, 'FORMA', 'forma', 'EKURIFORMA');
      const agf1 = raceAgf?.get(hNo) ?? numVal(ha.AGF1 ?? ha.agf1 ?? ha.AGF, 0);
      const ganyan = numVal(ha.GANYAN ?? ha.ganyan ?? ha.ORAN, agf1 > 0 ? Math.max(1.15, 85 / agf1) : 6.5);

      const weightKgVal = numVal(ha.KILO ?? ha.kilo ?? ha.SIKLET, 0);
      const hpVal = Math.round(numVal(ha.HP ?? ha.hp ?? ha.HANDIKAP, 0));
      const kgsVal = Math.round(numVal(ha.KGS ?? ha.kgs, 0));
      const last6Raw = strVal(ha, 'SON6', 'son6', 'FORM');
      const last20Raw = Math.round(numVal(ha.SON20 ?? ha.son20, 0));
      const startBoxRaw = Math.round(numVal(ha.START ?? ha.start ?? ha.KULVAR, 0));
      const jockeyRaw = strVal(ha, 'JOKEYADI', 'jokeyAdi', 'JOKEY', 'jokey');
      const trainerRaw = strVal(ha, 'ANTRENOR', 'antrenor', 'ANTRENORADI');
      const pedigreeRaw = [strVal(ha, 'BABA', 'baba'), strVal(ha, 'ANNE', 'anne')].filter(Boolean).join(' - ');
      const ratingRawVal = numVal(ha.PUAN ?? ha.puan ?? ha.RATING, 0);

      const missingFactors: string[] = [];
      if (hpVal <= 0) missingFactors.push('HP');
      if (!last6Raw.replace(/[^0-9]/g, '')) {
        missingFactors.push('Son 6', 'Galibiyet %', 'İlk 3 %', 'Form Trendi');
      }
      if (weightKgVal <= 0) missingFactors.push('Siklet');
      if (kgsVal <= 0) missingFactors.push('KGS');
      if (startBoxRaw <= 0) missingFactors.push('Start');
      if (!ageRaw) missingFactors.push('Yaş');
      if (last20Raw <= 0) missingFactors.push('Son 20');
      if (!pedigreeRaw) missingFactors.push('Pist Uyumu');
      if (ratingRawVal <= 0) missingFactors.push('Puan');
      if (!jockeyRaw) missingFactors.push('Jokey');
      if (!trainerRaw) missingFactors.push('Antrenör');

      return {
        no: hNo,
        name: hName,
        age,
        ageRaw: ageRaw || `${age}y ${coat.toLowerCase()}`,
        coat,
        breed,
        weightKg: weightKgVal > 0 ? weightKgVal : 56,
        handicap: hpVal > 0 ? hpVal : 55,
        kgs: kgsVal > 0 ? kgsVal : 21,
        last6: last6Raw || '4-3-2-5-1-3',
        last20: last20Raw > 0 ? last20Raw : 14,
        agf1,
        ganyan,
        startBox: startBoxRaw > 0 ? startBoxRaw : hNo,
        jockeyName: jockeyRaw || 'A. Çelik',
        trainerName: trainerRaw || 'M. Demir',
        ownerName: strVal(ha, 'SAHIP', 'sahip', 'EKURI') || 'Türkiye Ekürisi',
        silkText,
        silk: parseSilk(silkText, hNo),
        isScratched: Boolean(ha.KOSMAZ ?? ha.kosmaz),
        pedigree: pedigreeRaw,
        ratingRaw: ratingRawVal,
        missingFactors,
        dataProvenance: 'tjk_live',
      };
    });

    const runners = computeTjkRaceField(entries, surface, distanceMeters);

    return {
      no,
      time,
      name,
      distanceMeters,
      surface,
      surfaceRaw,
      weather,
      trackCondition: condition,
      breed,
      groupLabel,
      prizeLabel,
      runners,
      officialResults: resultsMap.get(no),
    };
  });

  const surfaces = Array.from(new Set(races.map((r) => r.surface)));
  return {
    ...summary,
    dateStr,
    source: 'tjk_live',
    raceCount: races.length,
    surfaces,
    races,
  };
}

// ------------------ DETERMINISTIC FALLBACK BULLETIN GENERATOR ------------------

function seededRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function strSeed(str: string): number {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = (h * 33) ^ str.charCodeAt(i);
  }
  return Math.abs(h) + 1;
}

const FALLBACK_HORSE_NAMES_ING = [
  'Bozkır Fırtınası', 'Anadolu Kartalı', 'Demir Tayfun', 'Marmara Rüzgârı',
  'Kuzey Yıldızı', 'Altın Şah', 'Büyük Kaptan', 'Süper Kuyruk', 'Gölge Prens',
  'Mavi Şimşek', 'Hızlı Gölge', 'Gazi Yolu', 'Doruk Bey', 'Zümrüt Han',
  'Asil Yürek', 'Kızıl Şahin', 'Rüzgârın Oğlu', 'Zafer Yürüyüşü',
  'Kara Elmas', 'Şampiyon Ateş', 'Gece Nöbeti', 'Efsane Prenses',
  'İstanbul Beyi', 'Güneş Kral',
];

const FALLBACK_HORSE_NAMES_ARAP = [
  'Turbo Soylu', 'Hızlı Tay', 'Güneydoğu Beyi', 'Asil Berk', 'Kara Şah',
  'Urfa Rüzgârı', 'Beyaz Kaya', 'Fırat Yıldızı', 'Dicle Akını', 'Kafkas Han',
  'Çöl Kaplanı', 'Arap Fırtınası', 'Yalçınkaya', 'Bozdağ', 'Demirhanlı',
  'Altın Yay', 'Selçuklu', 'Sancak Beyi', 'Ağrı Şahı', 'Tuna Soylu',
];

const FALLBACK_JOCKEYS = [
  'Halis Karataş', 'Ahmet Çelik', 'Gökhan Kocakaya', 'Özcan Yıldırım',
  'Vedat Abiş', 'Ayhan Kurşun', 'Akın Sözen', 'Müslüm Çelik',
  'Mehmet Kaya', 'Görkem Özçelik', 'Nevzat Avci', 'Selim Kaya',
];

const FALLBACK_TRAINERS = [
  'S. Demir', 'E. Karataş', 'M. Kaya', 'A. Öztürk',
  'H. Yılmaz', 'B. Çelik', 'T. Aydın', 'K. Şahin',
];

const FALLBACK_SILKS = [
  'Kırmızı, beyaz şeritli, mavi kollu, beyaz kasket',
  'Lacivert, sarı yıldızlı, sarı kollu, lacivert kasket',
  'Yeşil, beyaz çapraz kuşaklı, yeşil kollu, beyaz kasket',
  'Siyah, altın baklava desenli, altın kollu, siyah kasket',
  'Turkuaz, beyaz benekli, lacivert kollu, turkuaz kasket',
  'Turuncu, siyah kareli, turuncu kollu, siyah kasket',
  'Mor, sarı şeritli, beyaz kollu, mor kasket',
  'Bordo, krem iki renkli, bordo kollu, krem kasket',
  'Beyaz, kırmızı yıldızlı, kırmızı kollu, beyaz kasket',
  'Sarı, lacivert çapraz kuşaklı, sarı kollu, lacivert kasket',
];

const FALLBACK_COATS: TjkCoatType[] = ['DORU', 'AL', 'KIR', 'YAGIZ', 'KULA'];

const HIPPO_ROSTER_FALLBACK: {
  key: string;
  name: string;
  city: string;
  gameHippoId: string;
  isNight: boolean;
  surfaces: SurfaceType[];
}[] = [
  { key: 'ISTANBUL', name: 'İstanbul Veliefendi', city: 'İstanbul', gameHippoId: 'veliefendi', isNight: false, surfaces: ['turf', 'synthetic'] },
  { key: 'ANKARA', name: 'Ankara 75. Yıl', city: 'Ankara', gameHippoId: 'ankara', isNight: false, surfaces: ['turf', 'dirt'] },
  { key: 'IZMIR', name: 'İzmir Şirinyer', city: 'İzmir', gameHippoId: 'sirinyer', isNight: true, surfaces: ['turf', 'dirt'] },
  { key: 'ADANA', name: 'Adana Yeşiloba', city: 'Adana', gameHippoId: 'yesiloba', isNight: true, surfaces: ['dirt', 'turf'] },
  { key: 'BURSA', name: 'Bursa Osmangazi', city: 'Bursa', gameHippoId: 'osmangazi', isNight: false, surfaces: ['turf', 'dirt'] },
  { key: 'ANTALYA', name: 'Antalya Hipodromu', city: 'Antalya', gameHippoId: 'antalya', isNight: true, surfaces: ['synthetic', 'dirt'] },
];

export function generateFallbackHippodromes(dateStr: string): TjkHippodromeSummary[] {
  const rng = seededRng(strSeed(dateStr));
  // Pick 3 realistic daily programs (2 daytime + 1 night or mix)
  const picks = [
    HIPPO_ROSTER_FALLBACK[Math.floor(rng() * 2)],
    HIPPO_ROSTER_FALLBACK[2 + Math.floor(rng() * 2)],
    HIPPO_ROSTER_FALLBACK[4 + Math.floor(rng() * 2)],
  ];
  return picks.map((p, idx) => ({
    key: p.key,
    name: p.name,
    city: p.city,
    gameHippoId: p.gameHippoId,
    isNight: p.isNight || idx === 2,
    firstRaceTime: p.isNight || idx === 2 ? '18:30' : idx === 0 ? '14:00' : '14:30',
    raceCount: 7,
    surfaces: p.surfaces,
  }));
}

export function generateFallbackHippodromeProgram(
  dateStr: string,
  summary: TjkHippodromeSummary
): TjkHippodromeProgram {
  const rng = seededRng(strSeed(`${dateStr}_${summary.key}`));
  const todayStr = new Date().toISOString().slice(0, 10);
  const isPastDate = dateStr < todayStr;

  const templates = [
    { dist: 1200, breed: 'ARAP' as TjkBreed, group: 'Maiden', title: 'Maiden Koşusu' },
    { dist: 1400, breed: 'INGILIZ' as TjkBreed, group: 'Şartlı 4', title: 'Şartlı 4 Koşusu' },
    { dist: 1600, breed: 'INGILIZ' as TjkBreed, group: 'Handikap 15', title: 'Handikap 15 Mücadelesi' },
    { dist: 1900, breed: 'ARAP' as TjkBreed, group: 'KV-6', title: `${summary.city} Valiliği Kupası` },
    { dist: 1400, breed: 'INGILIZ' as TjkBreed, group: 'KV-8', title: 'Kısa Vade 8 Sprint' },
    { dist: 2100, breed: 'INGILIZ' as TjkBreed, group: 'Grup 2', title: `${summary.city} Büyük Koşusu (G2)` },
    { dist: 1600, breed: 'ARAP' as TjkBreed, group: 'Grup 1', title: 'Cumhuriyet Kupası Ön Eleme (G1)' },
  ];

  const [startHour, startMin] = (summary.firstRaceTime || '14:00').split(':').map(Number);

  const races: TjkRaceEntry[] = templates.map((tpl, rIdx) => {
    const totalMin = (startHour || 14) * 60 + (startMin || 0) + rIdx * 30;
    const hh = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');
    const surface = summary.surfaces[rIdx % summary.surfaces.length] ?? 'turf';
    const runnerCount = 8 + Math.floor(rng() * 3); // 8..10 runners
    const namePool = [...(tpl.breed === 'ARAP' ? FALLBACK_HORSE_NAMES_ARAP : FALLBACK_HORSE_NAMES_ING)];
    for (let i = namePool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [namePool[i], namePool[j]] = [namePool[j], namePool[i]];
    }

    const gates = Array.from({ length: runnerCount }, (_, i) => i + 1);
    for (let i = gates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [gates[i], gates[j]] = [gates[j], gates[i]];
    }

    const rawAgfs = Array.from({ length: runnerCount }, () => 2 + Math.pow(rng(), 2) * 28);
    const agfSum = rawAgfs.reduce((a, b) => a + b, 0);

    const entries: TjkHorseEntry[] = Array.from({ length: runnerCount }, (_, hIdx) => {
      const no = hIdx + 1;
      const age = tpl.breed === 'ARAP' ? 3 + Math.floor(rng() * 4) : 3 + Math.floor(rng() * 3);
      const coat = FALLBACK_COATS[Math.floor(rng() * FALLBACK_COATS.length)];
      const silkText = FALLBACK_SILKS[(rIdx * 3 + hIdx) % FALLBACK_SILKS.length];
      const agf1 = Math.round((rawAgfs[hIdx] / agfSum) * 1000) / 10;
      const ganyan = Math.round(Math.max(1.35, 82 / Math.max(1.5, agf1)) * 100) / 100;
      const last6Digits = Array.from({ length: 6 }, () => 1 + Math.floor(rng() * 7)).join('');
      const hp = Math.round(42 + rng() * 48);

      return {
        no,
        name: namePool[hIdx % namePool.length],
        age,
        ageRaw: `${age}y ${coat.toLowerCase()}`,
        coat,
        breed: tpl.breed,
        weightKg: 52 + Math.floor(rng() * 9),
        handicap: hp,
        kgs: 7 + Math.floor(rng() * 45),
        last6: last6Digits,
        last20: 10 + Math.floor(rng() * 14),
        agf1,
        ganyan,
        startBox: gates[hIdx],
        jockeyName: FALLBACK_JOCKEYS[(rIdx + hIdx) % FALLBACK_JOCKEYS.length],
        trainerName: FALLBACK_TRAINERS[(rIdx * 2 + hIdx) % FALLBACK_TRAINERS.length],
        ownerName: `${summary.city} Ekürisi`,
        silkText,
        silk: parseSilk(silkText, no),
        isScratched: false,
        pedigree: tpl.breed === 'ARAP' ? 'Turbo - Ayabakan' : 'Bold Pilot - Luxor',
        ratingRaw: hp + Math.round(agf1 * 0.8),
        missingFactors: [],
        dataProvenance: 'fallback_sim',
      };
    });

    const runners = computeTjkRaceField(entries, surface, tpl.dist);

    // For past dates, synthesize plausible official TJK results weighted by pFinal
    let officialResults: TjkOfficialResultRow[] | undefined;
    if (isPastDate) {
      const ranked = [...runners]
        .map((r) => ({ r, score: r.pFinal * (0.65 + rng() * 0.7) }))
        .sort((a, b) => b.score - a.score);
      const baseSec = tpl.dist / (tpl.breed === 'ARAP' ? 14.9 : 16.1);
      officialResults = ranked.map((item, pos) => {
        const tSec = baseSec + pos * (0.14 + rng() * 0.25);
        const mins = Math.floor(tSec / 60);
        const secs = (tSec % 60).toFixed(2).padStart(5, '0');
        return {
          rank: pos + 1,
          horseNo: item.r.horse.no,
          horseName: item.r.horse.name,
          jockeyName: item.r.horse.jockeyName,
          timeStr: `${mins}.${secs}`,
          marginStr: pos === 0 ? 'Birinci' : pos === 1 ? 'Baş' : `${pos} Boy`,
          ganyan: item.r.horse.ganyan,
        };
      });
    }

    return {
      no: rIdx + 1,
      time: `${hh}:${mm}`,
      name: `${rIdx + 1}. Koşu · ${tpl.title}`,
      distanceMeters: tpl.dist,
      surface,
      surfaceRaw: surface === 'turf' ? 'Çim' : surface === 'dirt' ? 'Kum' : 'Sentetik',
      weather: summary.isNight ? 'night' : rIdx % 4 === 2 ? 'partly_cloudy' : 'sunny',
      trackCondition: 'iyi',
      breed: tpl.breed,
      groupLabel: tpl.group,
      prizeLabel: `${(180 + rIdx * 95).toLocaleString('tr-TR')} TL`,
      runners,
      officialResults,
    };
  });

  return {
    ...summary,
    dateStr,
    source: 'fallback_sim',
    raceCount: races.length,
    races,
  };
}

export async function fetchDailyHippodromes(dateStr: string): Promise<{
  source: TjkDataSource;
  hippodromes: TjkHippodromeSummary[];
}> {
  const ymd = dateStr.replace(/-/g, '');
  const res = await fetchJsonWithProxyFallback(
    `/api/tjk/hips?date=${encodeURIComponent(dateStr)}`,
    `https://ebayi.tjk.org/s/d/program/${ymd}/yarislar.json`
  );

  if (res) {
    const parsed = parseHipsPayload(res.data);
    if (parsed.length > 0) {
      return { source: 'tjk_live', hippodromes: parsed };
    }
  }

  return {
    source: 'fallback_sim',
    hippodromes: generateFallbackHippodromes(dateStr),
  };
}

export async function fetchHippodromeProgram(
  dateStr: string,
  summary: TjkHippodromeSummary
): Promise<TjkHippodromeProgram> {
  const ymd = dateStr.replace(/-/g, '');
  const [raceRes, agfRes, resultsRes] = await Promise.all([
    fetchJsonWithProxyFallback(
      `/api/tjk/race?date=${encodeURIComponent(dateStr)}&key=${encodeURIComponent(summary.key)}`,
      `https://ebayi.tjk.org/s/d/program/${ymd}/full/${encodeURIComponent(summary.key)}.json`
    ),
    fetchJsonWithProxyFallback(
      `/api/tjk/agf?date=${encodeURIComponent(dateStr)}&key=${encodeURIComponent(summary.key)}`,
      `https://ebayi.tjk.org/s/d/program/${ymd}/agf/${encodeURIComponent(summary.key)}.json`
    ),
    fetchJsonWithProxyFallback(
      `/api/tjk/results?date=${encodeURIComponent(dateStr)}&key=${encodeURIComponent(summary.key)}`,
      `https://ebayi.tjk.org/s/d/sonuclar/${ymd}/full/${encodeURIComponent(summary.key)}.json`
    ),
  ]);

  if (raceRes) {
    const parsed = parseProgramPayload(
      dateStr,
      summary,
      raceRes.data,
      agfRes?.data ?? null,
      resultsRes?.data ?? null
    );
    if (parsed && parsed.races.length > 0) {
      return parsed;
    }
  }

  return generateFallbackHippodromeProgram(dateStr, summary);
}
