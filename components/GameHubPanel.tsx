import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Camera,
  CloudRain,
  Gauge,
  Home,
  Moon,
  Play,
  RotateCcw,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import GanyanRadarLogo from './GanyanRadarLogo';
import { Hippodrome, Horse, Race } from '../types';
import { HIPPODROMES, JOCKEYS } from '../data/roster';
import { menuMusicEngine, playUiSound } from '../engine/AudioEngine';
import { loadSettings, saveSettings } from '../engine/SaveGameManager';
import { RaceConfig } from '../engine/RaceSimulationEngine';
import {
  CommentaryEvent,
  EquippedHorseGear,
  GameSettings,
  HorseProfile,
  HorseVisuals,
  JockeyProfile,
  PhotoFinishEntry,
  RaceResultSummary,
  RaceScenarioSummary,
  SurfaceType,
  TrackConditionType,
  WeatherType,
} from '../types/game';
import { PostRaceModal } from '../game/PostRaceModal';
import {
  HudSnapshot,
  RaceCanvas3D,
  RaceControllerHandle,
} from '../game/RaceCanvas3D';
import { RaceHudOverlay } from '../game/RaceHudOverlay';
import { Showcase3DCanvas, ShowcaseMotionMode } from '../game/Showcase3DCanvas';
import { getCachedFormaColors, prefetchFormaColors } from '../services/formaColorExtractor';

export interface GameHubPanelProps {
  hippodromes: Hippodrome[];
  selectedHippodromeIndex: number;
  selectedRaceIndex: number;
  initialHorseId?: string | null;
  dateStr?: string;
  onSelectHippodromeIndex?: (idx: number) => void;
  onSelectRaceIndex?: (idx: number) => void;
  onOpenBulletin?: () => void;
  onExitGameMode?: () => void;
}

type BulletinScreenId = 'hub' | 'race';

const STORAGE_HORSE_OVERRIDES_KEY = 'ganyanradar_horse_color_overrides_v1';

interface HorseColorOverride {
  coat?: string;
  silk?: string;
}

const HORSE_COAT_PRESETS: Array<{ label: string; hex: string }> = [
  { label: 'Doru', hex: '#8a4b1f' },
  { label: 'Kula', hex: '#b8864b' },
  { label: 'Yağız', hex: '#1c1a19' },
  { label: 'Al', hex: '#b5532a' },
  { label: 'Boz', hex: '#9a9a9a' },
  { label: 'Kır Beyaz', hex: '#e8e4dc' },
];

const JOCKEY_SILK_PRESETS: Array<{ label: string; hex: string }> = [
  { label: 'Yeşil', hex: '#1f7a5a' },
  { label: 'Kırmızı', hex: '#c8321e' },
  { label: 'Mavi', hex: '#1f4fa0' },
  { label: 'Sarı', hex: '#e0b020' },
  { label: 'Mor', hex: '#6b2fa0' },
  { label: 'Turuncu', hex: '#e8652a' },
];

function isValidHex(hex?: string | null): hex is string {
  return Boolean(hex && /^#[0-9a-fA-F]{6}$/.test(hex.trim()));
}

function readHorseColorOverrides(): Record<string, HorseColorOverride> {
  try {
    const raw = window.localStorage.getItem(STORAGE_HORSE_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, HorseColorOverride>;
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: Record<string, HorseColorOverride> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const entry: HorseColorOverride = {};
      if (isValidHex(v.coat)) entry.coat = v.coat.trim();
      if (isValidHex(v.silk)) entry.silk = v.silk.trim();
      if (entry.coat || entry.silk) cleaned[k] = entry;
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeHorseColorOverrides(map: Record<string, HorseColorOverride>): void {
  try {
    const entries = Object.entries(map).slice(-120);
    if (entries.length === 0) {
      window.localStorage.removeItem(STORAGE_HORSE_OVERRIDES_KEY);
      return;
    }
    const trimmed: Record<string, HorseColorOverride> = {};
    for (const [k, v] of entries) {
      trimmed[k] = v;
    }
    window.localStorage.setItem(STORAGE_HORSE_OVERRIDES_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors in restricted WebView contexts
  }
}

declare global {
  interface Window {
    horse?: {
      setHorseColor: (hex: string | null) => void;
      setSilkColor: (hex: string | null) => void;
    };
  }
}

function stableHashStr(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function normalizeTrText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function parseSaddleNumber(horse: Horse, fallback = 1): number {
  const n = parseInt(String(horse.startNumber).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function findGameHippoForBulletin(hippo: Hippodrome) {
  const hay = normalizeTrText(`${hippo.key} ${hippo.city} ${hippo.name}`);
  const match = HIPPODROMES.find((cfg) => {
    const cityNorm = normalizeTrText(cfg.city);
    const idNorm = normalizeTrText(cfg.id);
    return hay.includes(cityNorm) || hay.includes(idNorm);
  });
  return match ?? HIPPODROMES[0];
}

function mapBulletinSurface(race: Race): SurfaceType {
  const s = `${race.surface || ''} ${race.surfaceLabel || ''}`.toLocaleUpperCase('tr-TR');
  if (s.includes('ÇİM') || s.includes('CIM')) return 'turf';
  if (s.includes('SENTETİK') || s.includes('SENTETIK')) return 'synthetic';
  return 'dirt';
}

function getSurfaceLabel(surface: SurfaceType, rawLabel?: string): string {
  if (rawLabel && rawLabel.trim().length > 0) return rawLabel.trim();
  if (surface === 'turf') return 'Çim';
  if (surface === 'synthetic') return 'Sentetik';
  return 'Kum';
}

function mapBulletinWeather(hippo: Hippodrome): WeatherType {
  const txt = normalizeTrText(
    `${hippo.weather?.text || ''} ${hippo.weather?.hourly?.surfaceModifier || ''}`
  );
  if (txt.includes('saganak') || (txt.includes('yagmur') && txt.includes('agir'))) {
    return 'heavy_rain';
  }
  if (txt.includes('yagmur') || txt.includes('yagis')) return 'light_rain';
  if (txt.includes('sis')) return 'foggy';
  if (txt.includes('ruzgar') || txt.includes('firtina')) return 'windy';
  if (txt.includes('bulut') || txt.includes('kapali')) return 'overcast';
  if (hippo.weather?.isNight) return 'night';
  return 'sunny';
}

function mapBulletinTrackCondition(hippo: Hippodrome, surface: SurfaceType): TrackConditionType {
  const condStr = normalizeTrText(
    `${surface === 'turf' ? hippo.weather?.turfCondition || '' : hippo.weather?.dirtCondition || ''} ${
      hippo.weather?.text || ''
    }`
  );
  if (condStr.includes('agir') || condStr.includes('camur')) return 'agir';
  if (condStr.includes('islak') || condStr.includes('sulu')) return 'islak';
  if (condStr.includes('nemli') || condStr.includes('yumusak')) return 'nemli';
  return 'iyi';
}

function getTrackConditionLabel(cond: TrackConditionType): string {
  if (cond === 'agir') return 'Ağır';
  if (cond === 'islak') return 'Islak';
  if (cond === 'nemli') return 'Nemli';
  return 'Normal';
}

function mapBulletinCoatVisuals(coatColor: Horse['coatColor'], seed: number): HorseVisuals {
  if (coatColor === 'al') {
    return {
      coat: 'al',
      coatHex: '#8d3b1b',
      secondaryCoatHex: '#5c220c',
      maneHex: '#632810',
      muzzleHex: '#4b1c0a',
      hasBlaze: seed % 3 === 0,
      socks: [seed % 2 === 0, seed % 4 === 0, false, seed % 3 === 0],
      dappleIntensity: 0.08,
    };
  }
  if (coatColor === 'kır') {
    return {
      coat: 'kir',
      coatHex: '#cbd5e1',
      secondaryCoatHex: '#94a3b8',
      maneHex: '#e2e8f0',
      muzzleHex: '#64748b',
      hasBlaze: false,
      socks: [false, false, false, false],
      dappleIntensity: 0.35,
    };
  }
  if (coatColor === 'yağız') {
    return {
      coat: 'yagiz',
      coatHex: '#1f1a18',
      secondaryCoatHex: '#0f0d0c',
      maneHex: '#0a0908',
      muzzleHex: '#120f0e',
      hasBlaze: seed % 4 === 0,
      socks: [seed % 3 === 0, false, seed % 5 === 0, false],
      dappleIntensity: 0.04,
    };
  }
  if (coatColor === 'yağız-doru') {
    return {
      coat: 'doru',
      coatHex: '#3f1e12',
      secondaryCoatHex: '#241008',
      maneHex: '#110d0b',
      muzzleHex: '#1a0c07',
      hasBlaze: seed % 3 === 1,
      socks: [false, seed % 2 === 0, false, seed % 3 === 0],
      dappleIntensity: 0.06,
    };
  }
  return {
    coat: 'doru',
    coatHex: '#6a2f16',
    secondaryCoatHex: '#3f1a0a',
    maneHex: '#14100e',
    muzzleHex: '#27120a',
    hasBlaze: seed % 2 === 0,
    socks: [seed % 2 === 0, seed % 3 === 0, false, seed % 4 === 0],
    dappleIntensity: 0.08,
  };
}

function getCoatSwatchStyle(coatColor: Horse['coatColor']): { bg: string; label: string } {
  switch (coatColor) {
    case 'al':
      return { bg: '#9a3d1c', label: 'Al' };
    case 'kır':
      return { bg: '#cbd5e1', label: 'Kır' };
    case 'yağız':
      return { bg: '#1e1b18', label: 'Yağız' };
    case 'yağız-doru':
      return { bg: '#472115', label: 'Yağız Doru' };
    default:
      return { bg: '#6e3219', label: 'Doru' };
  }
}

function mapBulletinEquipmentToGear(equipmentRaw?: string): EquippedHorseGear {
  const tokens = (equipmentRaw || '')
    .toLocaleUpperCase('tr-TR')
    .split(/[^A-ZÇĞİÖŞÜ0-9]+/)
    .filter(Boolean);
  const gear: EquippedHorseGear = {};

  if (tokens.includes('KG') || tokens.includes('ÖG') || tokens.includes('OG')) {
    gear.headgear = 'headgear_crimson_shadow';
  } else if (tokens.includes('K') || tokens.includes('SK') || tokens.includes('SKG')) {
    gear.headgear = 'headgear_emerald_bonnet';
  }

  if (tokens.includes('DB') || tokens.includes('YP') || tokens.includes('BB')) {
    gear.bridle = 'bridle_gold_pro';
  } else if (tokens.length > 0) {
    gear.bridle = 'bridle_cobalt_sport';
  }

  if (tokens.includes('TGK') || tokens.includes('B') || tokens.includes('GKR')) {
    gear.leg_wraps = 'wraps_amber_carbon';
  }

  return gear;
}

const SILK_PALETTE: Array<[string, string, string]> = [
  ['#dc2626', '#fef08a', '#991b1b'],
  ['#0284c7', '#ffffff', '#075985'],
  ['#059669', '#fde047', '#065f46'],
  ['#d97706', '#0f172a', '#92400e'],
  ['#7c3aed', '#fde047', '#4c1d95'],
  ['#db2777', '#ffffff', '#9d174d'],
  ['#0d9488', '#0f172a', '#115e59'],
  ['#ea580c', '#f8fafc', '#9a3412'],
  ['#2563eb', '#fde047', '#1e40af'],
  ['#ca8a04', '#0f172a', '#854d0e'],
  ['#16a34a', '#ffffff', '#14532d'],
  ['#e11d48', '#0f172a', '#881337'],
];

type BulletinHorseRole = 'BANKO' | 'FAVORİ' | 'PLASE' | 'SÜRPRİZ' | 'BOMBA';

function getBulletinHorseRole(horse: Horse, modelRank: number): BulletinHorseRole {
  const sb = horse.scoreBreakdown;
  const winProb = sb?.winProbPct ?? horse.agfPercentage ?? 0;
  const score = horse.predictionScore ?? sb?.safGucScore ?? 50;
  const isStrongBanko =
    modelRank === 0 && (winProb >= 26 || sb?.reconciliationTag === 'Onaylı Favori');
  if (isStrongBanko) return 'BANKO';
  if (modelRank <= 1 || score >= 80) return 'FAVORİ';
  if (modelRank <= 4 || score >= 63) return 'PLASE';
  const isSurpriseSignal =
    sb?.reconciliationTag === 'Değerli Sürpriz' || (sb?.surpriseIndex ?? 0) >= 62;
  if (isSurpriseSignal || ((horse.agfPercentage ?? 0) < 7 && score >= 48)) return 'SÜRPRİZ';
  return 'BOMBA';
}

function getBulletinVolatility(role: BulletinHorseRole): number {
  switch (role) {
    case 'BANKO':
      return 0.065;
    case 'FAVORİ':
      return 0.088;
    case 'PLASE':
      return 0.118;
    case 'SÜRPRİZ':
      return 0.148;
    case 'BOMBA':
    default:
      return 0.168;
  }
}

function mapBulletinHorseToProfile(
  horse: Horse,
  raceSurface: SurfaceType,
  raceDistance: number
): HorseProfile {
  const h = stableHashStr(`${horse.id}_${horse.name}`);
  const sb = horse.scoreBreakdown;
  const dna = sb?.dna;
  const power = Math.max(
    28,
    Math.min(98, Math.round(horse.predictionScore || sb?.safGucScore || 58))
  );
  const safGuc = Math.max(25, Math.min(99, Math.round(sb?.safGucScore ?? power)));
  const baseStat = Math.max(58, Math.min(96, Math.round(57 + (power - 28) * 0.54)));
  const isArabian = horse.breed === 'Arap';
  const rs = sb?.runningStyle;
  const style: HorseProfile['style'] =
    rs === 'Kaçak'
      ? 'front_runner'
      : rs === 'Sprinter'
        ? 'closer'
        : rs === 'Takipçi'
          ? 'stalker'
          : 'balanced';

  const weightDelta = Math.max(-4, Math.min(4, 56.5 - (horse.weight || 56.5)));
  const surfQuery = raceSurface === 'turf' ? 'çim' : raceSurface === 'synthetic' ? 'sentetik' : 'kum';
  const matchedSurfStat = horse.surfaceStats?.find((s) =>
    (s.category || '').toLocaleLowerCase('tr-TR').includes(surfQuery)
  );
  const surfaceMatchBonus = matchedSurfStat
    ? Math.max(-1.5, Math.min(3.0, ((matchedSurfStat.placeRate || 0) - 35) * 0.06))
    : 0.4;

  const dnaSpeed = dna?.maxSpeedIndex ? (dna.maxSpeedIndex - 55) * 0.12 : 0;
  const dnaStamina = dna?.staminaIndex ? (dna.staminaIndex - 55) * 0.12 : 0;
  const dnaLate = dna?.lateAccelerationIndex ? (dna.lateAccelerationIndex - 55) * 0.14 : 0;
  const dnaStart = dna?.startReliabilityIndex ? (dna.startReliabilityIndex - 55) * 0.14 : 0;
  const dnaSurf = dna?.surfaceAdaptationIndex ? (dna.surfaceAdaptationIndex - 55) * 0.14 : surfaceMatchBonus;
  const jockeyBonus = dna?.jockeyResidualPct ? Math.max(-2, Math.min(6, dna.jockeyResidualPct * 0.6)) : 3;

  const speed = Math.max(58, Math.min(98, baseStat + dnaSpeed + (isArabian ? -1.8 : 2.0) + (style === 'front_runner' ? 2.2 : 0) + weightDelta * 0.45));
  const stamina = Math.max(58, Math.min(98, baseStat + dnaStamina + (isArabian ? 3.5 : 0) + (style === 'closer' ? 2.5 : 0) - Math.max(0, -weightDelta) * 0.35));
  const sprint = Math.max(58, Math.min(99, baseStat + dnaLate + (style === 'closer' ? 4.5 : 1.0) + (safGuc - 60) * 0.08));
  const acceleration = Math.max(58, Math.min(98, baseStat + dnaStart + (style === 'front_runner' ? 4.2 : 0.6) + weightDelta * 0.55));
  const cornering = Math.max(70, Math.min(97, 78 + (safGuc - 50) * 0.18 + (h % 8)));
  const wetTrack = Math.max(68, Math.min(98, 76 + dnaSurf + ((h >> 3) % 10)));

  return {
    id: `bul_h_${horse.id}`,
    name: horse.name,
    title: `${horse.breed || 'Safkan'} · #${horse.startNumber} · ${horse.age || ''}`.trim(),
    style,
    idealRankRange: style === 'front_runner' ? [1, 3] : style === 'closer' ? [6, 10] : [3, 6],
    preferredDistances: [Math.max(1000, raceDistance - 300), raceDistance + 300],
    preferredSurfaces: [raceSurface],
    strengths: [`Son 6: ${horse.lastSixClean || '-'} · AGF %${horse.agfPercentage.toFixed(1)}`],
    weaknesses: [`Siklet: ${horse.weight.toFixed(1)} kg · Kulvar ${horse.startGate || horse.startNumber}`],
    bio: `${horse.father || '-'} - ${horse.mother || '-'} orijinli ${horse.name}.`,
    careerHighlights: [`Ganyan: ${horse.ganyan > 0 ? horse.ganyan.toFixed(2) : '-'}`, `Model: ${power}p`],
    stats: {
      speed: Math.round(speed * 10) / 10,
      stamina: Math.round(stamina * 10) / 10,
      sprint: Math.round(sprint * 10) / 10,
      acceleration: Math.round(acceleration * 10) / 10,
      cornering: Math.round(cornering * 10) / 10,
      wetTrack: Math.round(wetTrack * 10) / 10,
    },
    traits: {
      startReaction: Math.round(Math.max(72, Math.min(98, 76 + dnaStart * 1.1 + (style === 'front_runner' ? 6 : 0) + (h % 8)))),
      rhythmSkill: Math.round(Math.max(74, Math.min(98, 77 + (safGuc - 45) * 0.25 + ((h >> 2) % 7)))),
      jockeySync: Math.round(Math.max(75, Math.min(98, 79 + jockeyBonus + ((h >> 4) % 6)))),
      competitiveness: Math.round(Math.max(76, Math.min(99, 78 + (power / 100) * 19))),
      crowdComposure: Math.round(Math.max(74, Math.min(97, 77 + (horse.startGate ? 2 : 0) + ((h >> 5) % 9)))),
      finalStretch: Math.round(Math.max(75, Math.min(99, 75 + (power / 100) * 20 + (style === 'closer' ? 4 : 0)))),
      sprintRecovery: Math.round(Math.max(74, Math.min(97, 78 + (power / 100) * 14 + ((h >> 6) % 5)))),
      speedRetention: Math.round(Math.max(75, Math.min(98, 77 + (safGuc / 100) * 18))),
    },
    morphology: {
      breed: isArabian ? 'arap' : 'ingiliz',
      bodyLength: isArabian ? 0.96 : 1.03,
      neckLength: isArabian ? 0.98 : 1.04,
      muscleBulk: isArabian ? 0.96 : 1.01,
      legLength: isArabian ? 0.96 : 1.04,
      strideFrequencyBias: isArabian ? 1.04 : 0.99,
    },
    visuals: mapBulletinCoatVisuals(horse.coatColor, h),
  };
}

function mapBulletinJockeyToProfile(horse: Horse, index: number): JockeyProfile {
  const silkSeedKey = horse.formaUrl || horse.owner || horse.jockey || horse.id;
  const silkHash = stableHashStr(silkSeedKey);
  const jockeyHash = stableHashStr(`${horse.jockey}_${horse.id}`);
  const template = JOCKEYS[jockeyHash % JOCKEYS.length] ?? JOCKEYS[0];
  const fallbackPalette = SILK_PALETTE[silkHash % SILK_PALETTE.length];
  const extractedForma = getCachedFormaColors(horse.formaUrl);
  const silkPrimary = extractedForma?.primary ?? fallbackPalette[0];
  const silkSecondary = extractedForma?.secondary ?? fallbackPalette[1];
  const helmetColor = extractedForma?.helmet ?? fallbackPalette[2];
  const patterns: JockeyProfile['silkPattern'][] = ['sash', 'stripes', 'diamond', 'stars', 'halves'];
  const resid = horse.scoreBreakdown?.dna?.jockeyResidualPct ?? 0;
  const winFactor = Math.max(0.92, Math.min(1.12, 1.0 + resid * 0.008));

  return {
    ...template,
    id: `bul_j_${horse.id}_${index}`,
    name: horse.jockey || template.name,
    nickname: `Start #${horse.startNumber}`,
    silkPrimary,
    silkSecondary,
    helmetColor,
    sleeveColor: silkPrimary,
    sleeveSecondary: silkSecondary,
    silkPattern: patterns[silkHash % patterns.length],
    specialtyLabel: horse.owner || 'Bülten Resmi Eküri',
    description: `${horse.jockey || 'Jokey'} · ${horse.owner || horse.trainer || 'Eküri'}`,
    specialty: {
      ...template.specialty,
      finalAttack: Number((template.specialty.finalAttack * winFactor).toFixed(2)),
      paceControl: Number((template.specialty.paceControl * winFactor).toFixed(2)),
    },
  };
}

function buildBulletinRaceScenario(
  horses: Horse[],
  chosenHorse: Horse,
  distanceMeters: number
): RaceScenarioSummary {
  const byModel = [...horses].sort((a, b) => (b.predictionScore || 0) - (a.predictionScore || 0));
  const modelRankMap = new Map<string, number>();
  byModel.forEach((h, i) => modelRankMap.set(h.id, i));

  const frontRunnerCount = horses.filter((h) => h.scoreBreakdown?.runningStyle === 'Kaçak').length;
  const closerCount = horses.filter((h) => h.scoreBreakdown?.runningStyle === 'Sprinter').length;
  const expectedTempo: RaceScenarioSummary['expectedTempo'] =
    frontRunnerCount >= 3 || (frontRunnerCount >= 2 && distanceMeters <= 1400)
      ? 'Hızlı'
      : frontRunnerCount === 0 && closerCount >= 3
        ? 'Taktik'
        : 'Dengeli';

  const fav = byModel[0] ?? chosenHorse;
  const rival =
    byModel.find((h) => h.id !== chosenHorse.id) ??
    byModel.find((h) => h.id !== fav.id) ??
    chosenHorse;

  const chosenRank = modelRankMap.get(chosenHorse.id) ?? 0;
  const playerRole = getBulletinHorseRole(chosenHorse, chosenRank);
  const chosenStyle = chosenHorse.scoreBreakdown?.runningStyle;

  let headline = 'Dengeli Koşu · Kritik Viraj Mücadelesi';
  if (expectedTempo === 'Hızlı') {
    headline = `${frontRunnerCount} Kaçaklı Yüksek Tempo · Düzlük Avı`;
  } else if (expectedTempo === 'Taktik') {
    headline = 'Taktik Tempo · Son 400m Sprint Düellosu';
  } else if (playerRole === 'BANKO') {
    headline = 'Favori Hakimiyeti · Rakipler Takipte';
  }

  let playerAdvice = 'İç kulvarı koru, ritmi yakala ve son 350m içinde kamçıyı konuştur.';
  if (chosenStyle === 'Kaçak' && expectedTempo === 'Hızlı') {
    playerAdvice = 'Önde sert kapışma var; iyi çıkıp temponu bul, virajda dizginle enerji sakla.';
  } else if (chosenStyle === 'Kaçak') {
    playerAdvice = 'İyi startla liderliği al, rakipleri kendi tempona çekip düzlükte direncini koru.';
  } else if (chosenStyle === 'Sprinter' && expectedTempo === 'Hızlı') {
    playerAdvice = 'Ön grup tempolu kopacak; ilk 600m hava koridorunda bekle, son 350m dıştan vur.';
  } else if (chosenStyle === 'Sprinter') {
    playerAdvice = 'Orta grupta sabırla bekle; son virajda dış kulvara açılıp sprint şarjlarını birleştir.';
  } else if (playerRole === 'BANKO' || playerRole === 'FAVORİ') {
    playerAdvice = 'Güç avantajın sende; trafikte sıkışmadan virajı dön ve aynaya doğru açıl.';
  } else if (playerRole === 'SÜRPRİZ' || playerRole === 'BOMBA') {
    playerAdvice = 'Favorilerin arkasında hava koridorundan yararlan, son 250m sürpriz atağını yap.';
  }

  return {
    headline,
    expectedTempo,
    frontRunnerCount,
    closerCount,
    playerRole,
    playerAdvice,
    favoriteName: fav.name,
    favoriteNumber: parseSaddleNumber(fav, 1),
    keyRivalName: rival.name,
    keyRivalNumber: parseSaddleNumber(rival, 2),
  };
}

function createEmptyHudSnapshot(raceConfig?: RaceConfig): HudSnapshot {
  return {
    phase: 'countdown',
    countdownSec: 3,
    cooldownRemainingSec: 0,
    raceTimeSec: 0,
    rank: 1,
    totalRunners: raceConfig?.customField?.length ?? (raceConfig ? raceConfig.opponentCount + 1 : 10),
    speedKmh: 0,
    remainingMeters: raceConfig?.distanceMeters ?? 1600,
    distanceMeters: raceConfig?.distanceMeters ?? 1600,
    gapToLeaderSec: 0,
    stamina: 100,
    harmony: 100,
    rhythmProgress: 0,
    rhythmLastQuality: 'none',
    rhythmStreak: 0,
    rhythmAttempts: 0,
    sprintCharges: 3,
    sprintRegenFrac: 0,
    isSprinting: false,
    isPushing: false,
    balanceLevel: 54,
    balanceGreenMin: 42,
    balanceGreenMax: 68,
    inBalanceGreen: true,
    cornerPoise: 0.25,
    postCornerRushReady: false,
    postCornerRushActive: false,
    whipSide: 'right',
    sameSideWhipWarn: false,
    tiredDriftDir: 0,
    specialFinalAvailable: false,
    draftingActive: false,
    blockedAhead: false,
    curvature: 0,
    laneAdvice: null,
    cameraMode: 'follow',
    minimapOutline: [],
    runners: [],
    replayProgressFrac: 0,
    isSlowMoReplay: false,
    replayPaused: false,
    replaySpeed: 0.65,
    replayScope: 'last200m',
    replayFocus: 'player',
    startGate: {
      cursor: 0.5,
      locked: false,
      quality: 'none',
      lockedCursor: 0.5,
      feedbackTimer: 0,
    },
    postFinishReady: false,
    contactSide: null,
    contactFlash: 0,
  };
}

const SilkJerseyBadge: React.FC<{
  horse: Horse;
  jockey: JockeyProfile;
  size?: 'sm' | 'md';
}> = ({ horse, jockey, size = 'sm' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [horse.formaUrl, horse.id]);

  const dimClass = size === 'md' ? 'w-9 h-9' : 'w-7 h-7';

  if (horse.formaUrl && !imgFailed) {
    return (
      <div
        className={`${dimClass} rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0`}
        title={`${horse.jockey} forması`}
      >
        <img
          src={horse.formaUrl}
          alt={`${horse.name} forması`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dimClass} rounded-lg border border-slate-300/80 flex items-center justify-center overflow-hidden shrink-0`}
      style={{
        background: `linear-gradient(135deg, ${jockey.silkPrimary} 55%, ${jockey.silkSecondary} 55%)`,
      }}
      title={`${horse.jockey} eküri renkleri`}
    >
      <span
        className="w-2.5 h-2.5 rounded-full border border-white/80"
        style={{ backgroundColor: jockey.helmetColor ?? jockey.silkPrimary }}
      />
    </div>
  );
};

export const GameHubPanel: React.FC<GameHubPanelProps> = ({
  hippodromes,
  selectedHippodromeIndex,
  selectedRaceIndex,
  initialHorseId,
  onSelectHippodromeIndex,
  onSelectRaceIndex,
  onOpenBulletin,
  onExitGameMode,
}) => {
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [screen, setScreen] = useState<BulletinScreenId>('hub');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [horseColorOverrides, setHorseColorOverrides] = useState<
    Record<string, HorseColorOverride>
  >(() => readHorseColorOverrides());
  const [formaVersion, setFormaVersion] = useState<number>(0);
  const [paddockMotion, setPaddockMotion] = useState<ShowcaseMotionMode>('canter');
  const [whipSeq, setWhipSeq] = useState<number>(0);

  // Active 3D race runtime state
  const [activeRaceConfig, setActiveRaceConfig] = useState<RaceConfig | null>(null);
  const [raceRunKey, setRaceRunKey] = useState<number>(0);
  const [hud, setHud] = useState<HudSnapshot>(() => createEmptyHudSnapshot());
  const [commentary, setCommentary] = useState<CommentaryEvent | null>(null);
  const [paused, setPaused] = useState<boolean>(false);
  const [raceResult, setRaceResult] = useState<{
    summary: RaceResultSummary;
    photoEntry: PhotoFinishEntry;
  } | null>(null);
  const [postModalHidden, setPostModalHidden] = useState<boolean>(false);

  const controllerRef = useRef<RaceControllerHandle | null>(null);

  // Synced bulletin city / race / horse selection
  const [localHippoIdx, setLocalHippoIdx] = useState<number>(selectedHippodromeIndex);
  const [localRaceIdx, setLocalRaceIdx] = useState<number>(selectedRaceIndex);
  const [selectedBulletinHorseId, setSelectedBulletinHorseId] = useState<string | null>(
    initialHorseId ?? null
  );

  useEffect(() => {
    setLocalHippoIdx(selectedHippodromeIndex);
  }, [selectedHippodromeIndex]);

  useEffect(() => {
    setLocalRaceIdx(selectedRaceIndex);
  }, [selectedRaceIndex]);

  const effectiveHippoIdx = onSelectHippodromeIndex ? selectedHippodromeIndex : localHippoIdx;
  const effectiveRaceIdx = onSelectRaceIndex ? selectedRaceIndex : localRaceIdx;

  const handleSelectBulletinHippo = useCallback(
    (idx: number) => {
      playUiSound('nav', settings.masterVolume, false);
      setLocalHippoIdx(idx);
      setLocalRaceIdx(0);
      setSelectedBulletinHorseId(null);
      if (onSelectHippodromeIndex) onSelectHippodromeIndex(idx);
      if (onSelectRaceIndex) onSelectRaceIndex(0);
    },
    [settings.masterVolume, onSelectHippodromeIndex, onSelectRaceIndex]
  );

  const handleSelectBulletinRace = useCallback(
    (idx: number) => {
      playUiSound('nav', settings.masterVolume, false);
      setLocalRaceIdx(idx);
      setSelectedBulletinHorseId(null);
      if (onSelectRaceIndex) onSelectRaceIndex(idx);
    },
    [settings.masterVolume, onSelectRaceIndex]
  );

  const bulletinHippo = hippodromes[effectiveHippoIdx] ?? hippodromes[0] ?? null;
  const bulletinRace =
    bulletinHippo?.races?.[effectiveRaceIdx] ?? bulletinHippo?.races?.[0] ?? null;

  const activeBulletinHorses = useMemo(
    () => (bulletinRace?.horses ?? []).filter((h) => !h.scratched),
    [bulletinRace]
  );

  // Sync initialHorseId from TJK Bulletin modal or program click whenever it changes
  useEffect(() => {
    if (!initialHorseId) return;
    if (activeBulletinHorses.some((h) => h.id === initialHorseId)) {
      setSelectedBulletinHorseId(initialHorseId);
    }
  }, [initialHorseId, activeBulletinHorses]);

  // Extract authentic primary/secondary/helmet colors from TJK formaUrl images
  useEffect(() => {
    if (activeBulletinHorses.length === 0) return;
    let cancelled = false;
    void prefetchFormaColors(
      activeBulletinHorses.map((h) => h.formaUrl),
      () => {
        if (!cancelled) setFormaVersion((v) => v + 1);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [activeBulletinHorses]);

  const selectedBulletinHorse = useMemo(() => {
    if (activeBulletinHorses.length === 0) return null;
    if (selectedBulletinHorseId) {
      const found = activeBulletinHorses.find((h) => h.id === selectedBulletinHorseId);
      if (found) return found;
    }
    return [...activeBulletinHorses].sort(
      (a, b) => (b.predictionScore || 0) - (a.predictionScore || 0)
    )[0];
  }, [activeBulletinHorses, selectedBulletinHorseId]);

  const activeHorseOverride = selectedBulletinHorse
    ? horseColorOverrides[selectedBulletinHorse.id]
    : undefined;
  const customCoatHex = activeHorseOverride?.coat ?? null;
  const customSilkHex = activeHorseOverride?.silk ?? null;

  const handleSetHorseColor = useCallback(
    (hex: string | null) => {
      const targetId = selectedBulletinHorse?.id;
      if (!targetId) return;
      const normalized = isValidHex(hex) ? hex.trim() : undefined;
      setHorseColorOverrides((prev) => {
        const current = prev[targetId] ?? {};
        const nextEntry: HorseColorOverride = { ...current };
        if (normalized) nextEntry.coat = normalized;
        else delete nextEntry.coat;
        const next = { ...prev };
        if (!nextEntry.coat && !nextEntry.silk) delete next[targetId];
        else next[targetId] = nextEntry;
        writeHorseColorOverrides(next);
        return next;
      });
    },
    [selectedBulletinHorse?.id]
  );

  const handleSetSilkColor = useCallback(
    (hex: string | null) => {
      const targetId = selectedBulletinHorse?.id;
      if (!targetId) return;
      const normalized = isValidHex(hex) ? hex.trim() : undefined;
      setHorseColorOverrides((prev) => {
        const current = prev[targetId] ?? {};
        const nextEntry: HorseColorOverride = { ...current };
        if (normalized) nextEntry.silk = normalized;
        else delete nextEntry.silk;
        const next = { ...prev };
        if (!nextEntry.coat && !nextEntry.silk) delete next[targetId];
        else next[targetId] = nextEntry;
        writeHorseColorOverrides(next);
        return next;
      });
    },
    [selectedBulletinHorse?.id]
  );

  useEffect(() => {
    window.horse = {
      setHorseColor: handleSetHorseColor,
      setSilkColor: handleSetSilkColor,
    };
    return () => {
      if (window.horse) {
        delete window.horse;
      }
    };
  }, [handleSetHorseColor, handleSetSilkColor]);

  const bulletinModelMeta = useMemo(() => {
    const sorted = [...activeBulletinHorses].sort(
      (a, b) => (b.predictionScore || 0) - (a.predictionScore || 0)
    );
    const map = new Map<string, { modelRank: number; role: BulletinHorseRole }>();
    sorted.forEach((h, i) => {
      map.set(h.id, { modelRank: i, role: getBulletinHorseRole(h, i) });
    });
    return map;
  }, [activeBulletinHorses]);

  const runnerVisualMap = useMemo(() => {
    const surface: SurfaceType = bulletinRace ? mapBulletinSurface(bulletinRace) : 'dirt';
    const distanceMeters = bulletinRace?.distanceMeters || 1400;
    const map = new Map<
      string,
      {
        horseProfile: HorseProfile;
        jockeyProfile: JockeyProfile;
        gear: EquippedHorseGear;
        saddleNumber: number;
      }
    >();
    activeBulletinHorses.forEach((h, idx) => {
      const ov = horseColorOverrides[h.id];
      const baseHorse = mapBulletinHorseToProfile(h, surface, distanceMeters);
      const baseJockey = mapBulletinJockeyToProfile(h, idx);
      const horseProfile = ov?.coat
        ? {
            ...baseHorse,
            visuals: {
              ...baseHorse.visuals,
              coatHex: ov.coat,
            },
          }
        : baseHorse;
      const jockeyProfile = ov?.silk
        ? {
            ...baseJockey,
            silkPrimary: ov.silk,
            sleeveColor: ov.silk,
          }
        : baseJockey;
      map.set(h.id, {
        horseProfile,
        jockeyProfile,
        gear: mapBulletinEquipmentToGear(h.equipment),
        saddleNumber: parseSaddleNumber(h, idx + 1),
      });
    });
    return map;
  }, [activeBulletinHorses, bulletinRace, formaVersion, horseColorOverrides]);

  const selectedPreview = useMemo(() => {
    if (!selectedBulletinHorse) return null;
    return runnerVisualMap.get(selectedBulletinHorse.id) ?? null;
  }, [selectedBulletinHorse, runnerVisualMap]);

  const bulletinScenarioSummary = useMemo(() => {
    if (!bulletinRace || !selectedBulletinHorse || activeBulletinHorses.length === 0) return null;
    return buildBulletinRaceScenario(
      activeBulletinHorses,
      selectedBulletinHorse,
      bulletinRace.distanceMeters || 1400
    );
  }, [bulletinRace, selectedBulletinHorse, activeBulletinHorses]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 3000);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  const toggleSoundMute = useCallback(() => {
    const nextVol = settings.masterVolume > 0.02 ? 0 : 0.8;
    const next: GameSettings = {
      ...settings,
      masterVolume: nextVol,
      crowdVolume: nextVol > 0 ? 0.7 : 0,
    };
    setSettings(next);
    saveSettings(next);
    if (nextVol > 0) {
      playUiSound('nav', nextVol, false);
    }
  }, [settings]);

  const launchRaceConfig = useCallback(
    (config: RaceConfig) => {
      playUiSound('confirm', settings.masterVolume, false);
      setActiveRaceConfig(config);
      setHud(createEmptyHudSnapshot(config));
      setCommentary(null);
      setPaused(false);
      setRaceResult(null);
      setPostModalHidden(false);
      setRaceRunKey((k) => k + 1);
      setScreen('race');
    },
    [settings.masterVolume]
  );

  const handleRaceFinished = useCallback(
    (summary: RaceResultSummary, photoEntry: PhotoFinishEntry) => {
      setRaceResult({ summary, photoEntry });
      setPostModalHidden(false);
    },
    []
  );

  useEffect(() => {
    const shouldPlayCalm =
      screen === 'race' &&
      Boolean(raceResult) &&
      !postModalHidden &&
      settings.masterVolume > 0.02;
    if (shouldPlayCalm) {
      menuMusicEngine.setState(true, settings.masterVolume, 'calm_postrace');
      menuMusicEngine.unlock();
    } else {
      menuMusicEngine.setState(false, settings.masterVolume, 'calm_postrace');
    }
    return () => {
      menuMusicEngine.setState(false, settings.masterVolume, 'calm_postrace');
    };
  }, [screen, raceResult, postModalHidden, settings.masterVolume]);

  const handleStartBulletinRace = useCallback(() => {
    if (!bulletinHippo || !bulletinRace || activeBulletinHorses.length === 0) {
      setStatusNotice('Bu koşu için aktif safkan bulunamadı.');
      return;
    }
    const chosenHorse = selectedBulletinHorse ?? activeBulletinHorses[0];
    const gameHippo = findGameHippoForBulletin(bulletinHippo);
    const surface = mapBulletinSurface(bulletinRace);
    const weather = mapBulletinWeather(bulletinHippo);
    const trackCondition = mapBulletinTrackCondition(bulletinHippo, surface);
    const distanceMeters = bulletinRace.distanceMeters || 1400;

    const totalProbRaw = activeBulletinHorses.reduce(
      (sum, h) =>
        sum +
        Math.max(
          1,
          h.scoreBreakdown?.winProbPct ?? (h.agfPercentage || 100 / activeBulletinHorses.length)
        ),
      0
    );

    const scenarioSummary = buildBulletinRaceScenario(
      activeBulletinHorses,
      chosenHorse,
      distanceMeters
    );

    const customField = activeBulletinHorses.map((h, idx) => {
      const visual = runnerVisualMap.get(h.id);
      const horseProf = visual?.horseProfile ?? mapBulletinHorseToProfile(h, surface, distanceMeters);
      const jockeyProf = visual?.jockeyProfile ?? mapBulletinJockeyToProfile(h, idx);
      const equippedGear = visual?.gear ?? mapBulletinEquipmentToGear(h.equipment);
      const saddleNumber = visual?.saddleNumber ?? parseSaddleNumber(h, idx + 1);
      const gate = Math.max(0, (h.startGate || saddleNumber) - 1);
      const algoPower = Math.max(
        28,
        Math.min(98, Math.round(h.predictionScore || h.scoreBreakdown?.safGucScore || 56))
      );
      const probRaw = Math.max(
        1,
        h.scoreBreakdown?.winProbPct ?? (h.agfPercentage || 100 / activeBulletinHorses.length)
      );
      const winProb = probRaw / Math.max(1, totalProbRaw);
      const rs = h.scoreBreakdown?.runningStyle;
      const algoStyle: 'KACAK' | 'ORTA' | 'BEKLEME' =
        rs === 'Kaçak' ? 'KACAK' : rs === 'Sprinter' ? 'BEKLEME' : 'ORTA';
      const meta = bulletinModelMeta.get(h.id);
      const algoRole = meta?.role ?? getBulletinHorseRole(h, idx);

      return {
        horse: horseProf,
        jockey: jockeyProf,
        gate,
        saddleNumber,
        algoPower,
        winProb,
        algoStyle,
        algoRole,
        formTrend: h.scoreBreakdown?.formTrendScore ?? 0,
        volatility: getBulletinVolatility(algoRole),
        isPlayer: h.id === chosenHorse.id,
        equippedGear,
      };
    });

    const playerEntry = customField.find((c) => c.isPlayer) ?? customField[0];
    if (!playerEntry) return;

    launchRaceConfig({
      mode: 'free',
      raceName: `${bulletinHippo.city} · ${bulletinRace.number}. Koşu`,
      hippodrome: gameHippo,
      distanceMeters,
      surface,
      weather,
      trackCondition,
      playerHorse: playerEntry.horse,
      playerJockey: playerEntry.jockey,
      playerEquippedGear: playerEntry.equippedGear,
      playerCustomCoatHex: customCoatHex,
      playerCustomSilkHex: customSilkHex,
      opponentCount: Math.max(1, customField.length - 1),
      aiDifficulty: 0.85,
      scenarioSummary,
      customField,
    });
  }, [
    bulletinHippo,
    bulletinRace,
    activeBulletinHorses,
    selectedBulletinHorse,
    bulletinModelMeta,
    runnerVisualMap,
    customCoatHex,
    customSilkHex,
    launchRaceConfig,
  ]);

  const handleReturnToPicker = useCallback(() => {
    controllerRef.current?.silenceCommentaryAndSfx();
    setPaused(false);
    setRaceResult(null);
    setActiveRaceConfig(null);
    setScreen('hub');
  }, []);

  const handleGoToBulletinFromGame = useCallback(() => {
    controllerRef.current?.silenceCommentaryAndSfx();
    playUiSound('back', settings.masterVolume, false);
    setPaused(false);
    setRaceResult(null);
    setActiveRaceConfig(null);
    setScreen('hub');
    if (onOpenBulletin) {
      onOpenBulletin();
    } else {
      onExitGameMode?.();
    }
  }, [settings.masterVolume, onOpenBulletin, onExitGameMode]);

  const handleGoHomeFromGame = useCallback(() => {
    controllerRef.current?.silenceCommentaryAndSfx();
    playUiSound('back', settings.masterVolume, false);
    setPaused(false);
    setRaceResult(null);
    setActiveRaceConfig(null);
    setScreen('hub');
    onExitGameMode?.();
  }, [settings.masterVolume, onExitGameMode]);

  // Active 3D Race Screen
  if (screen === 'race' && activeRaceConfig) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 select-none overflow-hidden">
        <RaceCanvas3D
          key={`race-run-${raceRunKey}`}
          raceConfig={activeRaceConfig}
          settings={settings}
          controllerRef={controllerRef}
          customCoatHex={customCoatHex}
          customSilkHex={customSilkHex}
          onHudUpdate={setHud}
          onCommentary={setCommentary}
          onRaceFinished={handleRaceFinished}
          onPauseToggle={() => {
            setPaused((p) => {
              const next = !p;
              controllerRef.current?.setPaused(next);
              return next;
            });
          }}
        />

        <RaceHudOverlay
          hud={hud}
          commentary={commentary}
          settings={settings}
          controllerRef={controllerRef}
          onPause={() => {
            setPaused(true);
            controllerRef.current?.setPaused(true);
          }}
          onExitReplay={() => {
            controllerRef.current?.stopReplay();
            setPostModalHidden(false);
          }}
          onOpenResults={() => setPostModalHidden(false)}
          onMainMenu={handleReturnToPicker}
          onReturnToBulletin={onOpenBulletin ? handleGoToBulletinFromGame : undefined}
          onGoHome={onExitGameMode ? handleGoHomeFromGame : undefined}
        />

        {/* Pause & Structured Exit Overlay */}
        {paused && (!raceResult || postModalHidden) && (
          <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
            <div className="w-full max-w-sm clay-card p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="text-left min-w-0">
                  <div className="text-[11px] font-extrabold text-amber-600">
                    Yarış Duraklatıldı
                  </div>
                  <h3 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 mt-0.5 truncate">
                    {activeRaceConfig.raceName}
                  </h3>
                </div>
                {onExitGameMode && (
                  <button
                    type="button"
                    onClick={handleGoHomeFromGame}
                    title="Ana Sayfaya Dön"
                    aria-label="Ana Sayfaya Dön"
                    className="min-h-[40px] px-2.5 clay-btn-cream clay-press flex items-center gap-1.5 shrink-0 text-[11px] font-extrabold text-slate-800"
                  >
                    <GanyanRadarLogo size={20} className="w-5 h-5" />
                    <span className="hidden xs:inline sm:inline">Ana Sayfa</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaused(false);
                    controllerRef.current?.setPaused(false);
                  }}
                  className="min-h-[46px] clay-btn-emerald clay-press text-sm font-black flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Yarışa Devam Et</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => launchRaceConfig(activeRaceConfig)}
                    className="min-h-[44px] clay-btn-amber clay-press text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Yeniden Başlat</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => controllerRef.current?.cycleCamera()}
                    className="min-h-[44px] clay-btn-sky clay-press text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>Kamera</span>
                  </button>
                </div>

                <div className="pt-1 border-t border-slate-200/80 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleReturnToPicker}
                    className="min-h-[44px] clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center justify-center gap-2"
                  >
                    <Home className="w-4 h-4 text-sky-600" />
                    <span>Oyun Menüsüne Dön</span>
                  </button>

                  {onOpenBulletin && (
                    <button
                      type="button"
                      onClick={handleGoToBulletinFromGame}
                      className="min-h-[44px] clay-btn-cream clay-press text-xs font-extrabold text-emerald-700 flex items-center justify-center gap-2"
                    >
                      <CalendarDays className="w-4 h-4 text-emerald-600" />
                      <span>Bültene Dön</span>
                    </button>
                  )}

                  {onExitGameMode && (
                    <button
                      type="button"
                      onClick={handleGoHomeFromGame}
                      className="min-h-[44px] clay-btn-cream clay-press text-xs font-extrabold text-rose-700 flex items-center justify-center gap-2"
                    >
                      <GanyanRadarLogo size={18} className="w-[18px] h-[18px]" />
                      <span>Ana Sayfaya Dön</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Post Race Results Modal (Bulletin Mode Only) */}
        {raceResult && !postModalHidden && (
          <PostRaceModal
            summary={raceResult.summary}
            photoEntry={raceResult.photoEntry}
            hasNextStage={false}
            bulletinOnly
            onNextStage={handleReturnToPicker}
            onRetry={() => launchRaceConfig(activeRaceConfig)}
            onWatchReplay={(scope) => {
              setPostModalHidden(true);
              controllerRef.current?.startReplay(scope ?? 'last200m');
            }}
            onUpgradeHorse={handleReturnToPicker}
            onMainMenu={handleReturnToPicker}
            onBackToTjkProgram={onOpenBulletin ? handleGoToBulletinFromGame : undefined}
            onGoHome={onExitGameMode ? handleGoHomeFromGame : undefined}
          />
        )}
      </div>
    );
  }

  const currentSurface = bulletinRace ? mapBulletinSurface(bulletinRace) : 'dirt';
  const currentCond = bulletinHippo ? mapBulletinTrackCondition(bulletinHippo, currentSurface) : 'iyi';
  const currentCoatInfo = selectedBulletinHorse ? getCoatSwatchStyle(selectedBulletinHorse.coatColor) : null;

  return (
    <div className="relative w-full min-h-[100dvh] clay-screen-bg overflow-x-hidden">
      {statusNotice && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 clay-btn-amber text-xs font-extrabold shadow-xl pointer-events-none">
          {statusNotice}
        </div>
      )}

      <div className="anim-screen-enter w-full min-h-[100dvh] flex flex-col px-2.5 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 gap-3 max-w-[1440px] mx-auto">
        {/* Clean Game Mode Top Bar with Bulletin Back + Top-Right Home Logo */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="font-display-turf font-black italic text-lg sm:text-2xl text-white drop-shadow leading-tight truncate">
              Bülten 3D Koşu Sahası
            </h1>
            {bulletinHippo && bulletinRace && (
              <div className="text-[11px] sm:text-xs font-semibold text-sky-100/95 truncate tabular-nums">
                {bulletinHippo.city} · {bulletinRace.number}. Koşu ({bulletinRace.time}) ·{' '}
                {bulletinRace.distanceMeters}m {getSurfaceLabel(currentSurface, bulletinRace.surfaceLabel)} (
                {getTrackConditionLabel(currentCond)})
                {bulletinHippo.weather?.text ? ` · ${bulletinHippo.weather.text}` : ''}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={toggleSoundMute}
              className="min-h-[42px] min-w-[42px] px-3 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center justify-center gap-1.5"
              title={settings.masterVolume > 0.02 ? 'Sesi Kapat' : 'Sesi Aç'}
              aria-label={settings.masterVolume > 0.02 ? 'Sesi Kapat' : 'Sesi Aç'}
            >
              {settings.masterVolume > 0.02 ? (
                <Volume2 className="w-4 h-4 text-emerald-700" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {onOpenBulletin && (
              <button
                type="button"
                onClick={handleGoToBulletinFromGame}
                title="Seçili Koşunun Bültenine Dön"
                className="min-h-[42px] px-3 sm:px-3.5 py-2 clay-btn-sky clay-press text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
              >
                <CalendarDays className="w-4 h-4 shrink-0" />
                <span>Bültene Dön</span>
              </button>
            )}

            {onExitGameMode && (
              <button
                type="button"
                onClick={handleGoHomeFromGame}
                title="Ana Sayfaya Dön"
                aria-label="Ana Sayfaya Dön"
                className="min-h-[42px] px-2.5 sm:px-3.5 py-1.5 clay-btn-cream clay-press text-xs font-extrabold text-slate-900 flex items-center gap-1.5 whitespace-nowrap"
              >
                <GanyanRadarLogo size={22} className="w-[22px] h-[22px]" />
                <span className="hidden sm:inline">Ana Sayfa</span>
              </button>
            )}
          </div>
        </header>

        {/* Focused Two-Column Layout: Left Live 3D Paddock + Right Bulletin City/Race/Horse Selector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-0 items-start">
          {/* Left Column: Selected Bulletin Horse & Jockey Live 3D Preview + Launch */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            {selectedBulletinHorse && selectedPreview ? (
              <div className="clay-card p-3.5 sm:p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SilkJerseyBadge
                      horse={selectedBulletinHorse}
                      jockey={selectedPreview.jockeyProfile}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-display-turf font-black italic text-lg sm:text-xl text-slate-900 truncate">
                        #{selectedBulletinHorse.startNumber} {selectedBulletinHorse.name}
                      </div>
                      <div className="text-xs font-bold text-slate-600 truncate">
                        {selectedBulletinHorse.jockey}
                        {selectedBulletinHorse.owner ? ` · ${selectedBulletinHorse.owner}` : ''}
                      </div>
                    </div>
                  </div>

                  {bulletinScenarioSummary && (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black shrink-0 ${
                        bulletinScenarioSummary.playerRole === 'BANKO'
                          ? 'bg-emerald-600 text-white'
                          : bulletinScenarioSummary.playerRole === 'FAVORİ'
                            ? 'bg-sky-600 text-white'
                            : bulletinScenarioSummary.playerRole === 'PLASE'
                              ? 'bg-indigo-100 text-indigo-800'
                              : bulletinScenarioSummary.playerRole === 'SÜRPRİZ'
                                ? 'bg-amber-300 text-slate-950'
                                : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {bulletinScenarioSummary.playerRole}
                    </span>
                  )}
                </div>

                {/* Live 3D Model synced to Selected Bulletin Horse, Coat, Gear & Jockey Silks */}
                <div className="relative h-[210px] sm:h-[285px] rounded-2xl overflow-hidden border border-sky-200/80 bg-slate-900">
                  <Showcase3DCanvas
                    mode="hub"
                    horse={selectedPreview.horseProfile}
                    jockey={selectedPreview.jockeyProfile}
                    equippedGear={selectedPreview.gear}
                    saddleNumber={selectedPreview.saddleNumber}
                    customCoatHex={customCoatHex}
                    customSilkHex={customSilkHex}
                    previewMotion={paddockMotion}
                    whipTriggerSeq={whipSeq}
                    onHorseTap={() => playUiSound('confirm', settings.masterVolume, false)}
                    autoRotate
                  />
                </div>

                {/* Interactive Derbi Arena Gait & Animation Controls */}
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {(
                    [
                      { id: 'idle', label: 'Dur' },
                      { id: 'walk', label: 'Yürüyüş' },
                      { id: 'trot', label: 'Tırıs' },
                      { id: 'canter', label: 'Kenter' },
                      { id: 'gallop', label: 'Dörtnal' },
                      { id: 'push', label: 'Sür' },
                      { id: 'rein', label: 'Dizgin' },
                    ] as Array<{ id: ShowcaseMotionMode; label: string }>
                  ).map((item) => {
                    const active = paddockMotion === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          playUiSound('nav', settings.masterVolume, false);
                          setPaddockMotion(item.id);
                        }}
                        className={`min-h-[36px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap border transition-colors shrink-0 ${
                          active
                            ? 'bg-sky-700 text-white border-sky-800'
                            : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-sky-50'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      playUiSound('confirm', settings.masterVolume, false);
                      setPaddockMotion('gallop');
                      setWhipSeq((s) => s + 1);
                    }}
                    className="min-h-[36px] px-3 py-1 rounded-xl text-[11px] font-black whitespace-nowrap border bg-amber-400 text-slate-950 border-amber-500 hover:brightness-105 shrink-0 ml-auto"
                    title="Kırbaç Animasyonunu Dene"
                  >
                    Kırbaç
                  </button>
                </div>

                {/* Faithful Bulletin Horse Metadata Line + TJK Pedigree & Stats */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-700 tabular-nums">
                    {currentCoatInfo && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-400/70 inline-block"
                          style={{ backgroundColor: customCoatHex ?? currentCoatInfo.bg }}
                        />
                        <span>{currentCoatInfo.label}</span>
                      </span>
                    )}
                    <span className="text-slate-300">·</span>
                    <span>{selectedBulletinHorse.age || selectedBulletinHorse.breed || 'Safkan'}</span>
                    <span className="text-slate-300">·</span>
                    <span>{selectedBulletinHorse.weight.toFixed(1)} kg</span>
                    <span className="text-slate-300">·</span>
                    <span>Kulvar {selectedBulletinHorse.startGate || selectedBulletinHorse.startNumber}</span>
                    {selectedBulletinHorse.equipment && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="font-bold text-slate-900">{selectedBulletinHorse.equipment}</span>
                      </>
                    )}
                  </div>

                  {/* Full TJK Official Bulletin Card Metadata */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10.5px] font-bold tabular-nums">
                    <div className="rounded-xl bg-slate-100/90 border border-slate-200/80 px-2 py-1 flex flex-col">
                      <span className="text-[9px] font-semibold text-slate-500 uppercase">Ganyan / AGF</span>
                      <span className="text-slate-900 truncate">
                        {selectedBulletinHorse.ganyan > 0 ? `${selectedBulletinHorse.ganyan.toFixed(2)} ₺` : '-'} · %{selectedBulletinHorse.agfPercentage.toFixed(1)}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 border border-slate-200/80 px-2 py-1 flex flex-col">
                      <span className="text-[9px] font-semibold text-slate-500 uppercase">HP / KGS</span>
                      <span className="text-slate-900 truncate">
                        {selectedBulletinHorse.handicap > 0 ? `${selectedBulletinHorse.handicap} HP` : '-'} · {selectedBulletinHorse.daysSinceLastRace > 0 ? `${selectedBulletinHorse.daysSinceLastRace} gün` : '-'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 border border-slate-200/80 px-2 py-1 flex flex-col">
                      <span className="text-[9px] font-semibold text-slate-500 uppercase">Son 6 / Derece</span>
                      <span className="text-slate-900 truncate font-mono">
                        {selectedBulletinHorse.lastSixClean || '-'} · {selectedBulletinHorse.bestTime || '-'}
                      </span>
                    </div>
                    <div className="rounded-xl bg-slate-100/90 border border-slate-200/80 px-2 py-1 flex flex-col">
                      <span className="text-[9px] font-semibold text-slate-500 uppercase">Pist / Antrenör</span>
                      <span className="text-slate-900 truncate">
                        {(() => {
                          const surfQ =
                            currentSurface === 'turf'
                              ? 'çim'
                              : currentSurface === 'synthetic'
                                ? 'sentetik'
                                : 'kum';
                          const matched = selectedBulletinHorse.surfaceStats?.find((s) =>
                            (s.category || '').toLocaleLowerCase('tr-TR').includes(surfQ)
                          );
                          const statTxt = matched ? `%${Math.round(matched.placeRate || 0)}` : '-';
                          return `${statTxt} · ${selectedBulletinHorse.trainer || '-'}`;
                        })()}
                      </span>
                    </div>
                  </div>
                  {(selectedBulletinHorse.father || selectedBulletinHorse.mother) && (
                    <div className="text-[10.5px] font-semibold text-slate-600 truncate">
                      Orijin:{' '}
                      <span className="text-slate-800 font-bold">
                        {selectedBulletinHorse.father || '-'} - {selectedBulletinHorse.mother || '-'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Live Horse Coat & Jockey Silk Color Customizer */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200/90 p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-slate-700">
                      Tüy Rengi
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {HORSE_COAT_PRESETS.map((preset) => {
                        const active = customCoatHex?.toLowerCase() === preset.hex.toLowerCase();
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => handleSetHorseColor(preset.hex)}
                            title={`${preset.label} (${preset.hex})`}
                            aria-label={`Tüy rengi ${preset.label}`}
                            className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-sky-600 ring-offset-1 scale-110 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                          />
                        );
                      })}
                      <input
                        type="color"
                        value={customCoatHex ?? selectedPreview.horseProfile.visuals.coatHex}
                        onChange={(e) => handleSetHorseColor(e.target.value)}
                        title="Özel Tüy Rengi"
                        aria-label="Özel Tüy Rengi"
                        className="w-7 h-7 sm:w-6 sm:h-6 p-0 rounded-full border border-slate-300 cursor-pointer bg-transparent overflow-hidden"
                      />
                      {customCoatHex && (
                        <button
                          type="button"
                          onClick={() => handleSetHorseColor(null)}
                          className="px-2 py-1 rounded text-[10px] font-bold text-slate-600 hover:bg-slate-200"
                          title="Bülten don rengine dön"
                        >
                          Sıfırla
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                    <span className="text-[11px] font-extrabold text-slate-700">
                      Forma Rengi
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {JOCKEY_SILK_PRESETS.map((preset) => {
                        const active = customSilkHex?.toLowerCase() === preset.hex.toLowerCase();
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => handleSetSilkColor(preset.hex)}
                            title={`${preset.label} (${preset.hex})`}
                            aria-label={`Forma rengi ${preset.label}`}
                            className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full border transition-transform ${
                              active
                                ? 'ring-2 ring-sky-600 ring-offset-1 scale-110 border-slate-900'
                                : 'border-slate-300 hover:scale-105'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                          />
                        );
                      })}
                      <input
                        type="color"
                        value={customSilkHex ?? selectedPreview.jockeyProfile.silkPrimary}
                        onChange={(e) => handleSetSilkColor(e.target.value)}
                        title="Özel Forma Rengi"
                        aria-label="Özel Forma Rengi"
                        className="w-7 h-7 sm:w-6 sm:h-6 p-0 rounded-full border border-slate-300 cursor-pointer bg-transparent overflow-hidden"
                      />
                      {customSilkHex && (
                        <button
                          type="button"
                          onClick={() => handleSetSilkColor(null)}
                          className="px-2 py-1 rounded text-[10px] font-bold text-slate-600 hover:bg-slate-200"
                          title="Bülten forma rengine dön"
                        >
                          Sıfırla
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Race Scenario Tactical Briefing */}
                {bulletinScenarioSummary && (
                  <div className="rounded-2xl bg-slate-900 text-white p-3 flex flex-col gap-1.5 border border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1.5 text-amber-300">
                        <Gauge className="w-3.5 h-3.5" />
                        <span>{bulletinScenarioSummary.expectedTempo} Tempo · {bulletinScenarioSummary.headline}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-300">
                        <Swords className="w-3.5 h-3.5 text-rose-400" />
                        <span>
                          Rakip:{' '}
                          <strong className="text-white">
                            #{bulletinScenarioSummary.keyRivalNumber} {bulletinScenarioSummary.keyRivalName}
                          </strong>
                        </span>
                      </span>
                    </div>
                    <div className="text-xs font-medium text-sky-100 leading-snug">
                      {bulletinScenarioSummary.playerAdvice}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleStartBulletinRace}
                  disabled={!bulletinRace || activeBulletinHorses.length === 0}
                  className="min-h-[48px] w-full px-5 py-3 clay-btn-emerald clay-press text-sm sm:text-base font-black flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Play className="w-5 h-5 fill-current" />
                  <span>Bu Atı 3D Koştur</span>
                </button>
              </div>
            ) : (
              <div className="clay-card p-6 text-center text-sm font-bold text-slate-600">
                Bültenden bir koşu ve safkan seçin.
              </div>
            )}
          </div>

          {/* Right Column: Today's Bulletin Cities, Races & Runners */}
          <div className="lg:col-span-7 flex flex-col min-h-0">
            {bulletinHippo ? (
              <div className="clay-card p-3.5 sm:p-4 flex flex-col gap-3">
                {/* City Selector */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {hippodromes.map((h, idx) => {
                    const active = idx === effectiveHippoIdx;
                    const firstTime = h.races?.[0]?.time;
                    const isNight = Boolean(h.weather?.isNight);
                    const isRain = /yağmur|yagmur|sağanak|saganak/i.test(h.weather?.text || '');
                    return (
                      <button
                        key={h.key || h.city}
                        type="button"
                        onClick={() => handleSelectBulletinHippo(idx)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors flex items-center gap-1.5 border ${
                          active
                            ? 'bg-sky-700 text-white border-sky-800'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'
                        }`}
                      >
                        {isNight && (
                          <Moon className={`w-3.5 h-3.5 ${active ? 'text-amber-200' : 'text-indigo-500'}`} />
                        )}
                        {!isNight && isRain && (
                          <CloudRain className={`w-3.5 h-3.5 ${active ? 'text-sky-200' : 'text-sky-600'}`} />
                        )}
                        <span>{h.city}</span>
                        {firstTime && (
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              active ? 'text-amber-200' : 'text-amber-700'
                            }`}
                          >
                            {firstTime}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Race Selector */}
                {bulletinHippo.races.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {bulletinHippo.races.map((r, rIdx) => {
                      const active = rIdx === effectiveRaceIdx;
                      const rSurf = mapBulletinSurface(r);
                      return (
                        <button
                          key={r.code || `${r.number}_${rIdx}`}
                          type="button"
                          onClick={() => handleSelectBulletinRace(rIdx)}
                          className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap border transition-colors flex items-center gap-1.5 tabular-nums ${
                            active
                              ? 'bg-amber-400 text-slate-950 border-amber-500'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                          }`}
                        >
                          <span>{r.number}.K</span>
                          <span className="font-mono opacity-80">{r.time}</span>
                          <span className="font-mono">{r.distanceMeters}m</span>
                          <span className="text-[10.5px] font-black opacity-85">
                            {rSurf === 'turf' ? 'Çim' : rSurf === 'synthetic' ? 'Sen' : 'Kum'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Active Race Track Info Line */}
                {bulletinRace && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600 px-0.5 tabular-nums">
                    <span>
                      {bulletinRace.groupInfo || bulletinRace.type || `${bulletinRace.number}. Koşu`} ·{' '}
                      {activeBulletinHorses.length} Safkan
                    </span>
                    <span>
                      Pist: {getSurfaceLabel(currentSurface, bulletinRace.surfaceLabel)} ({getTrackConditionLabel(currentCond)})
                    </span>
                  </div>
                )}

                {/* Runner Selection Grid */}
                {activeBulletinHorses.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[500px] overflow-y-auto pr-1">
                    {activeBulletinHorses.map((horse, idx) => {
                      const isSelected = selectedBulletinHorse?.id === horse.id;
                      const meta = bulletinModelMeta.get(horse.id);
                      const role = meta?.role ?? getBulletinHorseRole(horse, idx);
                      const score = Math.round(
                        horse.predictionScore || horse.scoreBreakdown?.safGucScore || 50
                      );
                      const ratingPct = Math.max(12, Math.min(100, score));
                      const rs = horse.scoreBreakdown?.runningStyle;
                      const styleTag =
                        rs === 'Kaçak' ? 'Kaçak' : rs === 'Sprinter' ? 'Sprinter' : 'Takipçi';
                      const visual = runnerVisualMap.get(horse.id);
                      const coatInfo = getCoatSwatchStyle(horse.coatColor);

                      return (
                        <button
                          key={horse.id}
                          type="button"
                          onClick={() => {
                            playUiSound('nav', settings.masterVolume, false);
                            setSelectedBulletinHorseId(horse.id);
                          }}
                          className={`min-h-[82px] p-2.5 rounded-2xl border text-left transition-colors flex flex-col justify-between gap-1.5 ${
                            isSelected
                              ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-400/70'
                              : 'bg-white border-slate-200 hover:border-sky-400 hover:bg-sky-50/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 tabular-nums ${
                                  isSelected
                                    ? 'bg-emerald-700 text-white'
                                    : 'bg-slate-900 text-amber-300'
                                }`}
                              >
                                {horse.startNumber}
                              </span>

                              {visual && (
                                <SilkJerseyBadge
                                  horse={horse}
                                  jockey={visual.jockeyProfile}
                                  size="sm"
                                />
                              )}

                              <div className="min-w-0">
                                <div className="text-xs font-black text-slate-900 truncate">
                                  {horse.name}
                                </div>
                                <div className="text-[10.5px] font-semibold text-slate-600 truncate tabular-nums">
                                  {horse.jockey} · {horse.weight.toFixed(1)}kg · K.{horse.startGate || horse.startNumber}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-0.5 shrink-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-black tracking-wide ${
                                  role === 'BANKO'
                                    ? 'bg-emerald-600 text-white'
                                    : role === 'FAVORİ'
                                      ? 'bg-sky-600 text-white'
                                      : role === 'PLASE'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : role === 'SÜRPRİZ'
                                          ? 'bg-amber-200 text-amber-950'
                                          : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {role}
                              </span>
                              <span className="text-[10px] font-bold text-slate-500">
                                {styleTag} · {coatInfo.label}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="flex-1 min-w-0 flex items-center gap-1.5">
                              <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    score >= 82
                                      ? 'bg-emerald-500'
                                      : score >= 65
                                        ? 'bg-sky-500'
                                        : score >= 50
                                          ? 'bg-amber-500'
                                          : 'bg-rose-400'
                                  }`}
                                  style={{ width: `${ratingPct}%` }}
                                />
                              </div>
                              <span className="text-[11px] font-mono font-black text-slate-800 tabular-nums shrink-0">
                                {score}p
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[10.5px] font-mono font-bold text-slate-600 shrink-0 tabular-nums">
                              {horse.ganyan > 0 && (
                                <>
                                  <span className="text-emerald-700 font-black">{horse.ganyan.toFixed(2)}</span>
                                  <span className="text-slate-300">|</span>
                                </>
                              )}
                              {horse.equipment && (
                                <>
                                  <span className="text-slate-800 font-extrabold">{horse.equipment}</span>
                                  <span className="text-slate-300">|</span>
                                </>
                              )}
                              <span>%{horse.agfPercentage.toFixed(1)}</span>
                              <span className="text-slate-300">|</span>
                              <span className="truncate max-w-[54px]">
                                {horse.lastSixClean || '-'}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-slate-500 py-6 text-center">
                    Bu koşuda aktif safkan verisi bulunmuyor.
                  </div>
                )}
              </div>
            ) : (
              <div className="clay-card p-6 text-center text-sm font-bold text-slate-600">
                Bülten verisi yükleniyor...
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default GameHubPanel;
