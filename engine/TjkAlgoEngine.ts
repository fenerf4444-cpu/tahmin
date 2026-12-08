import {
  JockeyLicenseTier,
  TjkComputedRunner,
  TjkHorseEntry,
  TjkRaceEntry,
  TjkRaceRewardSummary,
  TjkRunningStyle,
  TjkSaveState,
} from '../types/tjk';
import { HorseProfile, JockeyProfile, SurfaceType } from '../types/game';
import { JOCKEYS } from '../data/roster';

export const JOCKEY_LICENSES: JockeyLicenseTier[] = [
  {
    level: 1,
    title: 'Çırak',
    minWins: 0,
    minXp: 0,
    minPct: 0,
    maxPct: 45,
    allowedGroupsLabel: 'Maiden · Şartlı · Handikap 13–14',
    tempoToleranceBonus: 0,
    badgeColor: '#94a3b8',
    description: 'Alt yarı güç dilimindeki bineklerle tecrübe kazan ve ilk zaferlerini topla.',
  },
  {
    level: 2,
    title: 'Stajyer',
    minWins: 2,
    minXp: 1200,
    minPct: 0,
    maxPct: 65,
    allowedGroupsLabel: '+ Handikap 15–16 · KV-6',
    tempoToleranceBonus: 0.04,
    badgeColor: '#38bdf8',
    description: 'Orta grup safkanların kapısı açılır; ritim toleransı +%4 artar.',
  },
  {
    level: 3,
    title: 'Jokey',
    minWins: 6,
    minXp: 3500,
    minPct: 10,
    maxPct: 85,
    allowedGroupsLabel: '+ KV-7 / KV-8 · Açık-3',
    tempoToleranceBonus: 0.08,
    badgeColor: '#10b981',
    description: 'Plase ve sürpriz potansiyeli yüksek güçlü bineklerde söz sahibi olursun.',
  },
  {
    level: 4,
    title: 'Usta',
    minWins: 14,
    minXp: 8500,
    minPct: 20,
    maxPct: 96,
    allowedGroupsLabel: '+ Grup 2 · Grup 3 Koşuları',
    tempoToleranceBonus: 0.12,
    badgeColor: '#a855f7',
    description: 'Grup koşularında ana favorilerin hemen yanındaki elit binekler açılır.',
  },
  {
    level: 5,
    title: 'Şampiyon',
    minWins: 25,
    minXp: 16000,
    minPct: 0,
    maxPct: 100,
    allowedGroupsLabel: 'Tüm Gruplar · Grup 1 & Derbiler',
    tempoToleranceBonus: 0.16,
    badgeColor: '#f59e0b',
    description: 'Sınırsız lisans: Gazi, Enternasyonal ve tüm G1 favorileri emrinde.',
  },
];

export const DEFAULT_TJK_SAVE: TjkSaveState = {
  xp: 0,
  pts: 0,
  wins: 0,
  races: 0,
  streak: 0,
  bestStreak: 0,
  surpriseWins: 0,
  lastDate: '',
};

export function getJockeyLicense(state?: Partial<TjkSaveState> | null): JockeyLicenseTier {
  const wins = state?.wins ?? 0;
  const xp = state?.xp ?? 0;
  let current = JOCKEY_LICENSES[0];
  for (const tier of JOCKEY_LICENSES) {
    if (wins >= tier.minWins && xp >= tier.minXp) {
      current = tier;
    }
  }
  return current;
}

export function getNextLicenseProgress(state?: Partial<TjkSaveState> | null): {
  current: JockeyLicenseTier;
  next: JockeyLicenseTier | null;
  winsNeeded: number;
  xpNeeded: number;
  progressPct: number;
} {
  const wins = state?.wins ?? 0;
  const xp = state?.xp ?? 0;
  const current = getJockeyLicense(state);
  const next = JOCKEY_LICENSES.find((t) => t.level === current.level + 1) ?? null;
  if (!next) {
    return { current, next: null, winsNeeded: 0, xpNeeded: 0, progressPct: 100 };
  }
  const winSpan = Math.max(1, next.minWins - current.minWins);
  const xpSpan = Math.max(1, next.minXp - current.minXp);
  const winRatio = Math.min(1, Math.max(0, (wins - current.minWins) / winSpan));
  const xpRatio = Math.min(1, Math.max(0, (xp - current.minXp) / xpSpan));
  const progressPct = Math.round(((winRatio + xpRatio) * 0.5) * 100);
  return {
    current,
    next,
    winsNeeded: Math.max(0, next.minWins - wins),
    xpNeeded: Math.max(0, next.minXp - xp),
    progressPct,
  };
}

// 14-Factor Prior Weights (exact Z-score linear combination prior to Softmax)
const PRIOR_W = {
  hp: 0.30,
  form: 0.45,
  win6: 0.20,
  top3_6: 0.15,
  trend: 0.10,
  kilo: -0.10,
  kgs: -0.15,
  gate: -0.05,
  age: -0.05,
  s20: 0.10,
  surf: 0.10,
  rating: 0.40,
  jock: 0.15,
  trn: 0.10,
} as const;

type FeatureKey = keyof typeof PRIOR_W;

const TOP_JOCKEY_RATING: Record<string, number> = {
  'HALİS KARATAŞ': 98,
  'H.KARATAŞ': 98,
  'AHMET ÇELİK': 96,
  'A.ÇELİK': 96,
  'GÖKHAN KOCAKAYA': 95,
  'G.KOCAKAYA': 95,
  'ÖZCAN YILDIRIM': 93,
  'Ö.YILDIRIM': 93,
  'AYHAN KURŞUN': 92,
  'A.KURŞUN': 92,
  'VEDAT ABİŞ': 93,
  'V.ABİŞ': 93,
  'AKIN SÖZEN': 91,
  'A.SÖZEN': 91,
  'MÜSLÜM ÇELİK': 91,
  'M.ÇELİK': 91,
  'MEHMET KAYA': 90,
  'M.KAYA': 90,
  'NEVZAT AVCİ': 88,
  'N.AVCİ': 88,
  'GÖRKEM ÖZÇELİK': 89,
  'G.ÖZÇELİK': 89,
  'SELİM KAYA': 92,
  'S.KAYA': 92,
  'TOLGA YILDIZ': 87,
  'T.YILDIZ': 87,
  'KADİR TOKAÇOĞLU': 88,
  'K.TOKAÇOĞLU': 88,
  'ALİ KAÇMAZ': 86,
  'MERTCAN ÇELİK': 87,
  'SADETTİN BOYRAZ': 89,
  'S.BOYRAZ': 89,
  'MEHMET AKYAVUZ': 88,
  'M.AKYAVUZ': 88,
  'FERİT YARDIMCI': 88,
  'F.YARDIMCI': 88,
  'HİŞMAN ÇİZİK': 89,
  'H.ÇİZİK': 89,
  'MUSTAFA ÇİÇEK': 87,
  'M.ÇİÇEK': 87,
};

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function parseLast6Metrics(last6: string): {
  form: number;
  win6: number;
  top3_6: number;
  trend: number;
} {
  const cleaned = last6
    .replace(/[^0-9]/g, '')
    .slice(-6)
    .split('')
    .map((ch) => {
      const n = Number(ch);
      return n === 0 ? 10 : n;
    });

  if (cleaned.length === 0) {
    return { form: 0.35, win6: 0.08, top3_6: 0.25, trend: 0 };
  }

  // Last character in TJK SON6 is the MOST RECENT run
  const recentFirst = [...cleaned].reverse();
  const weights = [1.6, 1.35, 1.15, 1.0, 0.85, 0.7];
  const scoreMap = (pos: number): number => {
    if (pos <= 1) return 1.0;
    if (pos === 2) return 0.74;
    if (pos === 3) return 0.54;
    if (pos === 4) return 0.38;
    if (pos === 5) return 0.24;
    if (pos === 6) return 0.14;
    return 0.06;
  };

  let wSum = 0;
  let totalW = 0;
  let wins = 0;
  let top3 = 0;
  for (let i = 0; i < recentFirst.length; i++) {
    const pos = recentFirst[i];
    const w = weights[i] ?? 0.6;
    wSum += scoreMap(pos) * w;
    totalW += w;
    if (pos === 1) wins++;
    if (pos <= 3) top3++;
  }

  const recentAvg =
    recentFirst.slice(0, Math.min(3, recentFirst.length)).reduce((s, p) => s + scoreMap(p), 0) /
    Math.min(3, recentFirst.length);
  const olderSlice = recentFirst.slice(3);
  const olderAvg =
    olderSlice.length > 0
      ? olderSlice.reduce((s, p) => s + scoreMap(p), 0) / olderSlice.length
      : recentAvg;

  return {
    form: wSum / Math.max(0.1, totalW),
    win6: wins / cleaned.length,
    top3_6: top3 / cleaned.length,
    trend: recentAvg - olderAvg,
  };
}

function estimateJockeyRating(jockeyName: string): number {
  const upper = jockeyName.toUpperCase().trim();
  if (TOP_JOCKEY_RATING[upper]) return TOP_JOCKEY_RATING[upper];
  for (const [k, v] of Object.entries(TOP_JOCKEY_RATING)) {
    if (upper.includes(k) || k.includes(upper)) return v;
  }
  const h = stableHash(upper);
  return 74 + (h % 14);
}

function estimateTrainerRating(trainerName: string): number {
  const upper = trainerName.toUpperCase().trim();
  const h = stableHash(upper);
  return 73 + (h % 18);
}

function getPreferredSurfacesForRunner(
  horse: TjkHorseEntry,
  raceSurface: SurfaceType
): SurfaceType[] {
  const h = stableHash(horse.name + horse.pedigree);
  if (h % 3 === 0) return [raceSurface, raceSurface === 'turf' ? 'synthetic' : 'turf'];
  if (h % 3 === 1) return ['dirt', 'synthetic'];
  return ['turf', 'dirt'];
}

function deriveRunningStyle(horse: TjkHorseEntry): TjkRunningStyle {
  const h = stableHash(horse.name);
  if (horse.startBox <= 3 && h % 2 === 0) return 'KACAK';
  if (horse.last6.endsWith('1') || horse.last6.endsWith('2')) {
    return h % 3 === 0 ? 'KACAK' : 'ORTA';
  }
  if (horse.startBox >= 7 || h % 3 === 2) return 'BEKLEME';
  return 'ORTA';
}

function mapTjkStyleToGameStyle(style: TjkRunningStyle): HorseProfile['style'] {
  if (style === 'KACAK') return 'front_runner';
  if (style === 'BEKLEME') return 'closer';
  return 'balanced';
}

function buildGameHorseProfile(
  horse: TjkHorseEntry,
  raceSurface: SurfaceType,
  raceDistance: number,
  power: number,
  style: TjkRunningStyle
): HorseProfile {
  const h = stableHash(horse.name + horse.no);
  const isArabian = horse.breed === 'ARAP';
  const baseStat = Math.max(72, Math.min(98, 72 + (power / 100) * 24));

  const coatMap: Record<
    TjkHorseEntry['coat'],
    {
      coat: HorseProfile['visuals']['coat'];
      coatHex: string;
      secondary: string;
      mane: string;
      muzzle: string;
      dapple: number;
    }
  > = {
    DORU: {
      coat: 'doru',
      coatHex: h % 2 === 0 ? '#6e3419' : '#582814',
      secondary: '#3d190b',
      mane: '#14110f',
      muzzle: '#24120a',
      dapple: 0.14,
    },
    AL: {
      coat: 'al',
      coatHex: h % 2 === 0 ? '#9c431f' : '#b25229',
      secondary: '#6f2b11',
      mane: h % 3 === 0 ? '#c4864b' : '#5e240d',
      muzzle: '#7e361a',
      dapple: 0.12,
    },
    KIR: {
      coat: 'kir',
      coatHex: h % 2 === 0 ? '#d2d7df' : '#bcc3ce',
      secondary: '#8f98a6',
      mane: '#4a5260',
      muzzle: '#5a6270',
      dapple: 0.44,
    },
    YAGIZ: {
      coat: 'yagiz',
      coatHex: '#1b1d22',
      secondary: '#101216',
      mane: '#08090b',
      muzzle: '#14161a',
      dapple: 0.08,
    },
    KULA: {
      coat: 'kula',
      coatHex: '#c28d46',
      secondary: '#8f6126',
      mane: '#15100c',
      muzzle: '#281d14',
      dapple: 0.16,
    },
  };

  const visualCfg = coatMap[horse.coat] ?? coatMap.DORU;
  const preferredSurfaces = getPreferredSurfacesForRunner(horse, raceSurface);

  return {
    id: `tjk_h_${horse.no}_${h % 99999}`,
    name: horse.name,
    title: `${horse.age}y ${horse.coat} ${isArabian ? 'Arap' : 'İngiliz'} · ${horse.pedigree || 'TJK'}`,
    style: mapTjkStyleToGameStyle(style),
    idealRankRange: style === 'KACAK' ? [1, 3] : style === 'BEKLEME' ? [4, 9] : [2, 6],
    preferredDistances: [Math.max(1000, raceDistance - 300), Math.min(2600, raceDistance + 300)],
    preferredSurfaces,
    strengths: [
      `HP: ${horse.handicap || '-'} · KGS: ${horse.kgs || '-'}`,
      `Son 6: ${horse.last6 || '-'} · AGF: %${horse.agf1.toFixed(1)}`,
    ],
    weaknesses: [`Siklet: ${horse.weightKg.toFixed(1)} kg · Start: ${horse.startBox}`],
    bio: `${horse.ownerName || 'Eküri'} ekürisinden, ${horse.trainerName || 'Antrenör'} antrenesindeki ${horse.name}.`,
    careerHighlights: [`Ganyan: ${horse.ganyan.toFixed(2)}`, `Algoritma Gücü: ${Math.round(power)}/100`],
    stats: {
      speed: Math.round((baseStat + (isArabian ? -2 : 2) + (style === 'KACAK' ? 2 : 0)) * 10) / 10,
      stamina: Math.round((baseStat + (isArabian ? 4 : 0) + (style === 'BEKLEME' ? 3 : 0)) * 10) / 10,
      sprint: Math.round((baseStat + (style === 'BEKLEME' ? 4 : 1)) * 10) / 10,
      acceleration: Math.round((baseStat + (style === 'KACAK' ? 4 : 0)) * 10) / 10,
      cornering: Math.round((80 + (h % 14)) * 10) / 10,
      wetTrack: Math.round((78 + ((h >> 3) % 16)) * 10) / 10,
    },
    traits: {
      startReaction: Math.round(78 + ((h % 18))),
      rhythmSkill: Math.round(80 + ((h >> 2) % 16)),
      jockeySync: Math.round(82 + ((h >> 4) % 14)),
      competitiveness: Math.round(82 + (power / 100) * 16),
      crowdComposure: Math.round(80 + ((h >> 5) % 15)),
      finalStretch: Math.round(78 + (power / 100) * 20),
      sprintRecovery: Math.round(80 + ((h >> 6) % 15)),
      speedRetention: Math.round(80 + (power / 100) * 16),
    },
    morphology: {
      breed: isArabian ? 'arap' : 'ingiliz',
      bodyLength: isArabian ? 0.96 : 1.03,
      neckLength: isArabian ? 0.98 : 1.04,
      muscleBulk: isArabian ? 0.96 : 1.01,
      legLength: isArabian ? 0.96 : 1.04,
      strideFrequencyBias: isArabian ? 1.04 : 0.99,
    },
    visuals: {
      coat: visualCfg.coat,
      coatHex: visualCfg.coatHex,
      secondaryCoatHex: visualCfg.secondary,
      maneHex: visualCfg.mane,
      muzzleHex: visualCfg.muzzle,
      hasBlaze: h % 3 !== 0,
      socks: [h % 2 === 0, h % 3 === 0, h % 4 === 0, h % 5 === 0],
      dappleIntensity: visualCfg.dapple,
    },
  };
}

function buildGameJockeyProfile(horse: TjkHorseEntry, jockRating: number): JockeyProfile {
  const baseTemplate = JOCKEYS[stableHash(horse.jockeyName) % JOCKEYS.length];
  const ratingNorm = Math.max(0.88, Math.min(1.16, 0.88 + ((jockRating - 72) / 28) * 0.26));
  const patMap: Record<
    TjkHorseEntry['silk']['pattern'],
    JockeyProfile['silkPattern']
  > = {
    solid: 'sash',
    stripes: 'stripes',
    checks: 'diamond',
    dots: 'stars',
    sash: 'sash',
    halves: 'halves',
    diamond: 'diamond',
    stars: 'stars',
  };

  return {
    id: `tjk_j_${stableHash(horse.jockeyName + horse.silk.rawText + horse.no)}`,
    name: horse.jockeyName,
    nickname: `Forma #${horse.no}`,
    silkPrimary: horse.silk.bodyColor,
    silkSecondary: horse.silk.accentColor,
    silkPattern: patMap[horse.silk.pattern],
    extraSilkPattern: horse.silk.pattern,
    sleeveColor: horse.silk.sleeveColor,
    sleeveSecondary: horse.silk.accentColor,
    helmetColor: horse.silk.capColor,
    specialtyLabel: horse.silk.rawText || 'Resmi Eküri Forması',
    description: `${horse.jockeyName} · ${horse.trainerName} ekürisi resmi yarış forması`,
    experience: Math.round(jockRating),
    specialty: {
      energyManagement: Math.round((2 - ratingNorm) * 100) / 100,
      startTiming: Math.round(ratingNorm * 100) / 100,
      paceControl: Math.round(ratingNorm * 100) / 100,
      finalAttack: Math.round(ratingNorm * 100) / 100,
      railStrategy: baseTemplate.specialty.railStrategy,
      cornerControl: baseTemplate.specialty.cornerControl,
      contactAvoidance: baseTemplate.specialty.contactAvoidance,
      sprintEfficiency: Math.round(ratingNorm * 100) / 100,
      horseHarmony: Math.round(ratingNorm * 100) / 100,
    },
  };
}

export function computeTjkRaceField(
  entries: TjkHorseEntry[],
  raceSurface: SurfaceType,
  raceDistance: number
): TjkComputedRunner[] {
  const active = entries.filter((e) => !e.isScratched);
  if (active.length === 0) return [];

  // 1. Extract 14 raw features per runner
  const rawList = active.map((h) => {
    const l6 = parseLast6Metrics(h.last6);
    const jock = estimateJockeyRating(h.jockeyName);
    const trn = estimateTrainerRating(h.trainerName);
    const kgsVal = h.kgs > 0 ? Math.min(180, h.kgs) : 21;
    const hpVal = h.handicap > 0 ? h.handicap : 45 + l6.form * 25;
    const s20Val = h.last20 > 0 ? h.last20 : 12 + l6.form * 14;
    const surfCompat = getPreferredSurfacesForRunner(h, raceSurface).includes(raceSurface) ? 1 : 0;
    const ratingVal = h.ratingRaw > 0 ? h.ratingRaw : hpVal * 0.65 + l6.form * 40 + jock * 0.35;

    const feats: Record<FeatureKey, number> = {
      hp: hpVal,
      form: l6.form,
      win6: l6.win6,
      top3_6: l6.top3_6,
      trend: l6.trend,
      kilo: h.weightKg || 56,
      kgs: kgsVal,
      gate: h.startBox || h.no,
      age: h.age || 4,
      s20: s20Val,
      surf: surfCompat,
      rating: ratingVal,
      jock,
      trn,
    };
    return { horse: h, feats, jock };
  });

  // 2. Z-score standardization across the race field
  const keys = Object.keys(PRIOR_W) as FeatureKey[];
  const mean: Record<FeatureKey, number> = {} as Record<FeatureKey, number>;
  const std: Record<FeatureKey, number> = {} as Record<FeatureKey, number>;

  for (const k of keys) {
    const vals = rawList.map((r) => r.feats[k]);
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, v) => a + (v - m) * (v - m), 0) / Math.max(1, vals.length);
    mean[k] = m;
    std[k] = Math.max(0.0001, Math.sqrt(variance));
  }

  const rawScores = rawList.map((r) => {
    let score = 0;
    for (const k of keys) {
      const z = (r.feats[k] - mean[k]) / std[k];
      score += z * PRIOR_W[k];
    }
    return score;
  });

  // 3. Softmax pModel
  const maxS = Math.max(...rawScores);
  const expModel = rawScores.map((s) => Math.exp((s - maxS) * 1.12));
  const sumExpModel = expModel.reduce((a, b) => a + b, 0) || 1;
  const pModels = expModel.map((e) => Math.max(0.005, e / sumExpModel));

  // 4. Market probability from AGF1 or 1/Ganyan
  const rawMarket = rawList.map((r) => {
    if (r.horse.agf1 > 0) return r.horse.agf1;
    if (r.horse.ganyan > 1.0) return 100 / r.horse.ganyan;
    return 100 / rawList.length;
  });
  const sumMarket = rawMarket.reduce((a, b) => a + b, 0) || 1;
  const pMarkets = rawMarket.map((m) => Math.max(0.005, m / sumMarket));

  // 5. Log-pool Blend: 0.70 * ln(pModel) + 0.30 * ln(pMarket) -> Softmax
  const logBlended = rawList.map((_, i) => 0.7 * Math.log(pModels[i]) + 0.3 * Math.log(pMarkets[i]));
  const maxL = Math.max(...logBlended);
  const expBlend = logBlended.map((l) => Math.exp(l - maxL));
  const sumBlend = expBlend.reduce((a, b) => a + b, 0) || 1;
  const pFinals = expBlend.map((e) => e / sumBlend);

  // Compute sorted rank percentiles (100 = strongest, 0 = weakest)
  const indexed = pFinals.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const pctByIdx = new Array<number>(rawList.length).fill(50);
  indexed.forEach((item, orderIdx) => {
    pctByIdx[item.i] =
      rawList.length <= 1 ? 50 : Math.round((orderIdx / (rawList.length - 1)) * 100);
  });

  const minP = Math.min(...pFinals);
  const maxP = Math.max(...pFinals);
  const spanP = Math.max(0.001, maxP - minP);

  return rawList.map((r, i) => {
    const pFinal = pFinals[i];
    const rankPct = pctByIdx[i];
    const power = Math.round(28 + ((pFinal - minP) / spanP) * 68);
    const style = deriveRunningStyle(r.horse);
    const staminaMax = Math.round(88 + (r.horse.breed === 'ARAP' ? 8 : 0) + (style === 'BEKLEME' ? 6 : 0));
    const sprintBurst = Math.round(82 + (power / 100) * 16);
    const volatility =
      rankPct >= 75 ? 0.035 : rankPct >= 40 ? 0.055 : 0.08;
    const riskBadge: TjkComputedRunner['riskBadge'] =
      rankPct >= 70 ? 'FAVORİ' : rankPct >= 35 ? 'DENGELİ' : 'SÜRPRİZ';
    const tacticalTip =
      style === 'KACAK'
        ? 'Startla öne fırlayıp iç kulvarda tempoyu dikte et.'
        : style === 'BEKLEME'
          ? 'İlk 600m rüzgâr arkasında bekle, son 350m kamçıları patlat.'
          : 'Orta grupta ritmi %85+ sarı bölgede tut, viraj çıkışında öne süzül.';

    const derivedMissing: string[] = Array.isArray(r.horse.missingFactors)
      ? [...r.horse.missingFactors]
      : [];
    if (!r.horse.missingFactors) {
      if (r.horse.handicap <= 0) derivedMissing.push('HP');
      if (!r.horse.last6.replace(/[^0-9]/g, '')) derivedMissing.push('Son 6');
      if (r.horse.weightKg <= 0) derivedMissing.push('Siklet');
      if (r.horse.kgs <= 0) derivedMissing.push('KGS');
      if (r.horse.startBox <= 0) derivedMissing.push('Start');
      if (r.horse.age <= 0) derivedMissing.push('Yaş');
      if (r.horse.last20 <= 0) derivedMissing.push('Son 20');
      if (r.horse.ratingRaw <= 0) derivedMissing.push('Puan');
    }
    const uniqueMissing = Array.from(new Set(derivedMissing));
    const factorCount = Math.max(0, Math.min(14, 14 - uniqueMissing.length));
    const confidenceLabel: TjkComputedRunner['confidenceLabel'] =
      r.horse.dataProvenance === 'fallback_sim'
        ? 'Orta'
        : factorCount >= 11
          ? 'Yüksek'
          : factorCount >= 7
            ? 'Orta'
            : 'Sınırlı';
    const hasOfficialSilk = Boolean(r.horse.silkText && r.horse.silkText.trim().length > 0);
    const dataProvenanceLabel: TjkComputedRunner['dataProvenanceLabel'] =
      r.horse.dataProvenance === 'fallback_sim' ? 'Model Tahmini' : 'Resmî TJK Bülteni';

    const gameHorse = buildGameHorseProfile(r.horse, raceSurface, raceDistance, power, style);
    const gameJockey = buildGameJockeyProfile(r.horse, r.jock);

    return {
      horse: r.horse,
      power,
      pModel: pModels[i],
      pMarket: pMarkets[i],
      pFinal,
      rankPct,
      style,
      staminaMax,
      sprintBurst,
      volatility,
      riskBadge,
      tacticalTip,
      factorCount,
      missingFactors: uniqueMissing,
      confidenceLabel,
      hasOfficialSilk,
      dataProvenanceLabel,
      gameHorse,
      gameJockey,
    };
  });
}

export function getRequiredLicenseForGroup(groupLabel: string): number {
  const g = groupLabel.toUpperCase();
  if (
    g.includes('G1') ||
    g.includes('GRUP 1') ||
    g.includes('GAZİ') ||
    g.includes('CUMHUR') ||
    g.includes('ENTERNASYONAL') ||
    g.includes('BAŞBAKANLIK')
  ) {
    return 5;
  }
  if (g.includes('G2') || g.includes('G3') || g.includes('GRUP 2') || g.includes('GRUP 3')) {
    return 4;
  }
  if (g.includes('AÇIK') || g.includes('KV-7') || g.includes('KV-8') || g.includes('KV 7') || g.includes('KV 8')) {
    return 3;
  }
  if (g.includes('KV-6') || g.includes('KV 6') || g.includes('HANDİKAP 15') || g.includes('HANDİKAP 16') || g.includes('HANDİKAP 17')) {
    return 2;
  }
  return 1;
}

export function getMountLockStatus(
  runner: TjkComputedRunner,
  race: TjkRaceEntry,
  license: JockeyLicenseTier,
  unlockedFallbackSet?: Set<number>
): { unlocked: boolean; requiredLevel: number; reason: string | null } {
  if (unlockedFallbackSet?.has(runner.horse.no)) {
    return { unlocked: true, requiredLevel: license.level, reason: null };
  }

  // Group restriction check (only locks if runner is above mid-tier and race group exceeds license)
  const groupReq = getRequiredLicenseForGroup(race.groupLabel);
  if (license.level < groupReq && runner.rankPct > license.maxPct) {
    const reqTier = JOCKEY_LICENSES.find((t) => t.level === groupReq) ?? JOCKEY_LICENSES[4];
    return {
      unlocked: false,
      requiredLevel: groupReq,
      reason: `${reqTier.title} (Sv.${groupReq}) gerekli`,
    };
  }

  if (runner.rankPct > license.maxPct) {
    const needed =
      JOCKEY_LICENSES.find((t) => runner.rankPct <= t.maxPct) ?? JOCKEY_LICENSES[4];
    return {
      unlocked: false,
      requiredLevel: needed.level,
      reason: `Favori Kilitli · Sv.${needed.level} ${needed.title}`,
    };
  }

  return { unlocked: true, requiredLevel: license.level, reason: null };
}

export function getUnlockedRunnersForRace(
  race: TjkRaceEntry,
  license: JockeyLicenseTier
): TjkComputedRunner[] {
  const sortedByPower = [...race.runners].sort((a, b) => a.rankPct - b.rankPct);
  const direct = sortedByPower.filter((r) => getMountLockStatus(r, race, license).unlocked);
  if (direct.length >= Math.min(3, sortedByPower.length)) {
    return direct;
  }
  // Always guarantee at least 3 lowest-rated mounts are open so player is never locked out of a race
  return sortedByPower.slice(0, Math.min(3, sortedByPower.length));
}

export function pickThreeCandidates(
  race: TjkRaceEntry,
  license: JockeyLicenseTier,
  attemptSeed: number
): TjkComputedRunner[] {
  const pool = [...getUnlockedRunnersForRace(race, license)].sort(
    (a, b) => b.power - a.power
  );
  if (pool.length <= 3) return pool;

  // Pick 3 distinct tactical slots (strongest unlocked, mid-pack, sleeper) with rotation on refresh
  const chosen: TjkComputedRunner[] = [];
  const usedNos = new Set<number>();

  const pickFromSlice = (slice: TjkComputedRunner[], offset: number) => {
    if (slice.length === 0) return;
    for (let i = 0; i < slice.length; i++) {
      const item = slice[(offset + i) % slice.length];
      if (!usedNos.has(item.horse.no)) {
        usedNos.add(item.horse.no);
        chosen.push(item);
        return;
      }
    }
  };

  const third = Math.max(1, Math.floor(pool.length / 3));
  pickFromSlice(pool.slice(0, third), attemptSeed);
  pickFromSlice(pool.slice(third, Math.min(pool.length, third * 2)), attemptSeed + 1);
  pickFromSlice(pool.slice(Math.min(pool.length - 1, third * 2)), attemptSeed + 2);

  // Fill to 3 if duplicates happened
  for (const r of pool) {
    if (chosen.length >= 3) break;
    if (!usedNos.has(r.horse.no)) {
      usedNos.add(r.horse.no);
      chosen.push(r);
    }
  }
  return chosen;
}

export function resolveAutoAssignMount(
  race: TjkRaceEntry,
  license: JockeyLicenseTier,
  seed: number
): TjkComputedRunner {
  const pool = [...getUnlockedRunnersForRace(race, license)].sort(
    (a, b) => a.power - b.power
  );
  const idx = Math.floor(pool.length * 0.45 + (seed % Math.max(1, Math.ceil(pool.length * 0.3)))) % pool.length;
  return pool[idx] ?? race.runners[0];
}

export function calculateTjkReward(params: {
  rank: number;
  runner: TjkComputedRunner;
  race: TjkRaceEntry;
  avgHarmony: number;
  perfectRhythmRate: number;
  isRandomPick: boolean;
  prevState: TjkSaveState;
}): TjkRaceRewardSummary {
  const { rank, runner, race, avgHarmony, perfectRhythmRate, isRandomPick, prevState } = params;

  const basePlacementXp = [260, 145, 95, 55, 38, 25, 18, 14, 10, 8][rank - 1] ?? 8;
  const basePts = [180, 95, 55, 25, 15, 10, 8, 5, 4, 2][rank - 1] ?? 2;

  const g = race.groupLabel.toUpperCase();
  const groupMult =
    g.includes('G1') || g.includes('GRUP 1')
      ? 1.65
      : g.includes('G2') || g.includes('G3')
        ? 1.4
        : g.includes('KV') || g.includes('AÇIK')
          ? 1.2
          : 1.0;

  const tempoBonus = avgHarmony >= 68 || perfectRhythmRate >= 45 ? 1.15 : 1.0;
  const surpriseBonus = runner.pFinal < 0.08 && rank <= 2;
  const surpriseMult = surpriseBonus ? 1.5 : 1.0;
  const randomBonus = isRandomPick;
  const randomMult = randomBonus ? 1.15 : 1.0;
  const nextStreak = rank === 1 ? prevState.streak + 1 : 0;
  const streakMult = rank === 1 ? Math.min(1.4, 1 + Math.max(0, nextStreak - 1) * 0.1) : 1.0;

  const xpEarned = Math.round(
    basePlacementXp * groupMult * tempoBonus * surpriseMult * randomMult * streakMult
  );
  const ptsEarned = Math.round(basePts * groupMult * (surpriseBonus ? 1.35 : 1.0));

  const licenseBefore = getJockeyLicense(prevState);
  const nextState: TjkSaveState = {
    xp: prevState.xp + xpEarned,
    pts: prevState.pts + ptsEarned,
    wins: prevState.wins + (rank === 1 ? 1 : 0),
    races: prevState.races + 1,
    streak: nextStreak,
    bestStreak: Math.max(prevState.bestStreak, nextStreak),
    surpriseWins: prevState.surpriseWins + (surpriseBonus ? 1 : 0),
    lastDate: prevState.lastDate,
  };
  const licenseAfter = getJockeyLicense(nextState);

  return {
    xpEarned,
    ptsEarned,
    surpriseBonus,
    randomBonus,
    streakCount: nextStreak,
    licenseBefore,
    licenseAfter,
    promoted: licenseAfter.level > licenseBefore.level,
    mountName: runner.horse.name,
    mountNo: runner.horse.no,
    mountWinProbPct: Math.round(runner.pFinal * 1000) / 10,
    officialResults: race.officialResults,
  };
}
