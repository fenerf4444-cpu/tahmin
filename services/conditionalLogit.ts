import {
  FeatureDriverItem,
  Horse,
  HorseDrivers,
  Race,
} from '../types';

/**
 * STRICT FUNDAMENTAL FEATURE ALLOWLIST FOR MODEL A.
 * Zero market/pool/AGF/Ganyan/Legacy variables may ever enter this list!
 */
export const FUNDAMENTAL_FEATURE_KEYS = [
  'speedFigureZ',
  'speedTrendSlope',
  'bradleyTerryZ',
  'paceFitZ',
  'distIndexZ',
  'fitnessReadinessZ',
  'jockeyResidualZ',
  'hpEffZ',
  'weightEdgeZ',
  'classDropSignal',
  'kgsCycleSignal',
  'galopSharpenSignal',
  'son20Z',
  'gateEdgeSignal',
  'trainerFormSignal',
  'surfaceMoistureFitSignal',
  'energyBalanceSignal',
  'hippoBenchSignal',
  'postMonthStepSignal',
  'workJockeyGallopSignal',
] as const;

export type FundamentalFeatureKey = (typeof FUNDAMENTAL_FEATURE_KEYS)[number];

const ALLOWLIST_SET = new Set<string>(FUNDAMENTAL_FEATURE_KEYS);

const FORBIDDEN_MARKET_PATTERNS = [
  /agf/i,
  /ganyan/i,
  /market/i,
  /odds/i,
  /pool/i,
  /legacy/i,
  /implied/i,
  /drift/i,
];

/**
 * Runtime contract guard: throws immediately if any market-derived or legacy feature
 * attempts to enter Model A (Fundamental model).
 */
export function assertFundamentalOnly(keys: string[]): void {
  for (const key of keys) {
    if (
      !ALLOWLIST_SET.has(key) ||
      FORBIDDEN_MARKET_PATTERNS.some((re) => re.test(key))
    ) {
      throw new Error(
        `FUNDAMENTAL_ISOLATION_VIOLATION: Forbidden feature '${key}' passed to Model A!`
      );
    }
  }
}

export const FEATURE_LABELS_TR: Record<FundamentalFeatureKey, string> = {
  speedFigureZ: 'Hız Figürü (SF)',
  speedTrendSlope: 'Form İvmesi',
  bradleyTerryZ: 'Rakip Gücü (BT)',
  paceFitZ: 'Tempo Senaryo Uyumu',
  distIndexZ: 'Mesafe Eğrisi Uyumu',
  fitnessReadinessZ: 'Kondisyon & Tazelik',
  jockeyResidualZ: 'Jokey Artı Performansı',
  hpEffZ: 'HP / Kilo Verimliliği',
  weightEdgeZ: 'Siklet Avantajı',
  classDropSignal: 'Sınıf Düşüşü / Grup',
  kgsCycleSignal: 'KGS Koşu Döngüsü',
  galopSharpenSignal: 'İdman / Galop Keskinliği',
  son20Z: 'SON20 Hazırlık Gücü',
  gateEdgeSignal: 'Kulvar & Start Avantajı',
  trainerFormSignal: 'Antrenör 20g Formu',
  surfaceMoistureFitSignal: 'Pist Nemi & Zemin Uyumu',
  energyBalanceSignal: 'Enerji Dağılımı & Son Düzlük',
  hippoBenchSignal: 'Hipodrom Pist Ort. (Fark/G.Ç./S100/S800)',
  postMonthStepSignal: '45+ Gün Ara Sonrası 2./3. Koşu & Dinçlik',
  workJockeyGallopSignal: 'İdman Jokeyi = Yarış Jokeyi',
};

export type ConditionalLogitWeights = Record<FundamentalFeatureKey, number>;

export const DEFAULT_CONDITIONAL_LOGIT_WEIGHTS: ConditionalLogitWeights = {
  speedFigureZ: 0.28,
  speedTrendSlope: 0.09,
  bradleyTerryZ: 0.22,
  paceFitZ: 0.14,
  distIndexZ: 0.16,
  fitnessReadinessZ: 0.14,
  jockeyResidualZ: 0.11,
  hpEffZ: 0.18,
  weightEdgeZ: 0.11,
  classDropSignal: 0.14,
  kgsCycleSignal: 0.12,
  galopSharpenSignal: 0.11,
  son20Z: 0.14,
  gateEdgeSignal: 0.05,
  trainerFormSignal: 0.10,
  surfaceMoistureFitSignal: 0.10,
  energyBalanceSignal: 0.11,
  hippoBenchSignal: 0.15,
  postMonthStepSignal: 0.28,
  workJockeyGallopSignal: 0.12,
};

export interface FundamentalFeatureVector {
  horseId: string;
  asOfUtc: string;
  values: Record<FundamentalFeatureKey, number>;
  missingMask: Record<FundamentalFeatureKey, boolean>;
}

export interface FundamentalRaceInputs {
  horse: Horse;
  weightedSF: number | null;
  trendSlope: number;
  btRating: number;
  paceFit: number; // 0..100
  targetDistIndex: number; // 0..100
  readiness: number; // -50..100
  jockeyResidualPct: number;
  classDropBoost: number; // 0..1
  kgsSignal: number; // -1..1
  galopSignal: number; // -1..1
  trainerEdgePct?: number | null;
  surfaceMoistureFit?: number | null; // -1..1
  energyBalance?: number | null; // -1..1
  hippoBenchEdge?: number | null; // -1.2..1.5
  postMonthStepBoost?: number | null; // 0..1.5
  workJockeySignal?: number | null; // 0..1.25
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function zScoreArray(vals: Array<number | null>): { mean: number; std: number } {
  const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return { mean: 0, std: 1 };
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length;
  return { mean, std: Math.max(1e-4, Math.sqrt(variance)) };
}

/**
 * Extract race-relative standardized Fundamental feature vectors (ZERO AGF / Ganyan / Legacy).
 */
export function extractRaceFundamentalFeatures(
  race: Race,
  items: FundamentalRaceInputs[],
  asOfUtc = new Date().toISOString()
): FundamentalFeatureVector[] {
  if (items.length === 0) return [];

  const sfStats = zScoreArray(items.map((x) => x.weightedSF));
  const btStats = zScoreArray(items.map((x) => x.btRating));
  const paceStats = zScoreArray(items.map((x) => x.paceFit));
  const distStats = zScoreArray(items.map((x) => x.targetDistIndex));
  const readyStats = zScoreArray(items.map((x) => x.readiness));
  const jockeyStats = zScoreArray(items.map((x) => x.jockeyResidualPct));
  const son20Stats = zScoreArray(items.map((x) => (x.horse.son20 > 0 ? x.horse.son20 : null)));

  const effWeights = items.map(
    (x) => (x.horse.weight || 55) - (x.horse.apprenticeAllowance || 0)
  );
  const wStats = zScoreArray(effWeights);
  const hpEffs = items.map((x, idx) =>
    x.horse.handicap > 0 ? x.horse.handicap / Math.max(46, effWeights[idx]) : null
  );
  const hpEffStats = zScoreArray(hpEffs);
  const trainerStats = zScoreArray(items.map((x) => x.trainerEdgePct ?? null));
  const moistureStats = zScoreArray(items.map((x) => x.surfaceMoistureFit ?? null));
  const energyStats = zScoreArray(items.map((x) => x.energyBalance ?? null));
  const hippoBenchStats = zScoreArray(items.map((x) => x.hippoBenchEdge ?? null));

  const dist = race.distanceMeters || 1400;
  const raceTypeUpper = `${race.type || ''} ${race.groupInfo || ''}`.toLocaleUpperCase('tr-TR');
  const isHandicapField = /HANDİKAP|HANDIKAP|\bH\s*\d+/i.test(raceTypeUpper);
  const weightContextScale = (isHandicapField ? 1.15 : 0.72) * clamp(dist / 1400, 0.82, 1.28);

  return items.map((item, idx) => {
    const h = item.horse;
    const effW = effWeights[idx];
    const hpEff = hpEffs[idx];
    const trainerVal = item.trainerEdgePct ?? null;
    const moistureVal = item.surfaceMoistureFit ?? null;
    const energyVal = item.energyBalance ?? null;
    const hippoBenchVal = item.hippoBenchEdge ?? null;
    const postMonthVal = item.postMonthStepBoost ?? null;
    const prevStartW = h.pastRaces && h.pastRaces[0]?.weight > 0 ? h.pastRaces[0].weight : 0;
    const weightDropBonus =
      prevStartW > 0 ? clamp((prevStartW - effW) * 0.14, -0.35, 0.65) : 0;

    const values: Record<FundamentalFeatureKey, number> = {
      speedFigureZ:
        item.weightedSF !== null
          ? clamp((item.weightedSF - sfStats.mean) / sfStats.std, -2.5, 2.5)
          : 0,
      speedTrendSlope: clamp(item.trendSlope / 2.5, -1.5, 1.5),
      bradleyTerryZ: clamp((item.btRating - btStats.mean) / btStats.std, -2.5, 2.5),
      paceFitZ: clamp((item.paceFit - paceStats.mean) / paceStats.std, -2.5, 2.5),
      distIndexZ: clamp((item.targetDistIndex - distStats.mean) / distStats.std, -2.5, 2.5),
      fitnessReadinessZ: clamp((item.readiness - readyStats.mean) / readyStats.std, -2.5, 2.5),
      jockeyResidualZ: clamp(
        (item.jockeyResidualPct - jockeyStats.mean) / jockeyStats.std,
        -2.5,
        2.5
      ),
      hpEffZ:
        hpEff !== null ? clamp((hpEff - hpEffStats.mean) / hpEffStats.std, -2.5, 2.5) : 0,
      weightEdgeZ: clamp(
        ((wStats.mean - effW) / wStats.std) * weightContextScale + weightDropBonus,
        -2.5,
        2.5
      ),
      classDropSignal: clamp(item.classDropBoost, -1, 1.5),
      kgsCycleSignal: clamp(item.kgsSignal, -1.5, 1.5),
      galopSharpenSignal: clamp(item.galopSignal, -1, 1.5),
      son20Z:
        h.son20 > 0 ? clamp((h.son20 - son20Stats.mean) / son20Stats.std, -2.5, 2.5) : 0,
      gateEdgeSignal:
        dist <= 1500
          ? h.startGate >= 1 && h.startGate <= 4
            ? 0.55
            : h.startGate >= 11
              ? -0.45
              : 0
          : 0,
      trainerFormSignal:
        trainerVal !== null
          ? clamp((trainerVal - trainerStats.mean) / trainerStats.std, -2.0, 2.0)
          : 0,
      surfaceMoistureFitSignal:
        moistureVal !== null
          ? clamp((moistureVal - moistureStats.mean) / moistureStats.std, -2.0, 2.0)
          : 0,
      energyBalanceSignal:
        energyVal !== null
          ? clamp((energyVal - energyStats.mean) / energyStats.std, -2.0, 2.0)
          : 0,
      hippoBenchSignal:
        hippoBenchVal !== null
          ? clamp((hippoBenchVal - hippoBenchStats.mean) / hippoBenchStats.std, -2.0, 2.0)
          : 0,
      postMonthStepSignal:
        postMonthVal !== null ? clamp(postMonthVal, 0, 2.2) : 0,
      workJockeyGallopSignal:
        item.workJockeySignal !== null && item.workJockeySignal !== undefined
          ? clamp(item.workJockeySignal, 0, 1.25)
          : 0,
    };

    const missingMask: Record<FundamentalFeatureKey, boolean> = {
      speedFigureZ: item.weightedSF === null,
      speedTrendSlope: (h.pastRaces || []).length < 2,
      bradleyTerryZ: false,
      paceFitZ: (h.pastRaces || []).length === 0 && !h.lastSix,
      distIndexZ: (h.pastRaces || []).length === 0,
      fitnessReadinessZ: (h.pastRaces || []).length === 0 && (h.gallops || []).length === 0,
      jockeyResidualZ: (h.pastRaces || []).length === 0,
      hpEffZ: !(h.handicap > 0),
      weightEdgeZ: !(h.weight > 0),
      classDropSignal: (h.pastRaces || []).length === 0,
      kgsCycleSignal: !(h.daysSinceLastRace > 0),
      galopSharpenSignal: (h.gallops || []).length === 0,
      son20Z: !(h.son20 > 0),
      gateEdgeSignal: !(h.startGate > 0),
      trainerFormSignal: trainerVal === null,
      surfaceMoistureFitSignal: moistureVal === null,
      energyBalanceSignal: energyVal === null,
      hippoBenchSignal: hippoBenchVal === null,
      postMonthStepSignal: postMonthVal === null || postMonthVal <= 0,
      workJockeyGallopSignal:
        item.workJockeySignal === null ||
        item.workJockeySignal === undefined ||
        item.workJockeySignal <= 0,
    };

    assertFundamentalOnly(Object.keys(values));

    return {
      horseId: h.id,
      asOfUtc,
      values,
      missingMask,
    };
  });
}

/**
 * Score a single runner with Conditional Logit weights (M3).
 */
export function scoreConditionalLogit(
  vector: FundamentalFeatureVector,
  weights: Partial<ConditionalLogitWeights> = DEFAULT_CONDITIONAL_LOGIT_WEIGHTS
): number {
  const keys = Object.keys(vector.values) as FundamentalFeatureKey[];
  assertFundamentalOnly(keys);

  let z = 0;
  for (const k of keys) {
    const w = weights[k] ?? DEFAULT_CONDITIONAL_LOGIT_WEIGHTS[k];
    z += w * (vector.values[k] ?? 0);
  }
  return Number(clamp(z, -6, 6).toFixed(4));
}

/**
 * Compute linear "+" and "-" feature contributions (`WhyPanel`) sorted by impact magnitude.
 */
export function computeFeatureDrivers(
  vector: FundamentalFeatureVector,
  weights: Partial<ConditionalLogitWeights> = DEFAULT_CONDITIONAL_LOGIT_WEIGHTS
): HorseDrivers {
  const keys = Object.keys(vector.values) as FundamentalFeatureKey[];
  assertFundamentalOnly(keys);

  const contributions: FeatureDriverItem[] = [];
  for (const k of keys) {
    if (vector.missingMask[k]) continue;
    const w = weights[k] ?? DEFAULT_CONDITIONAL_LOGIT_WEIGHTS[k];
    const contrib = w * (vector.values[k] ?? 0);
    if (Math.abs(contrib) < 0.04) continue;
    contributions.push({
      feature: k,
      label: FEATURE_LABELS_TR[k],
      contribution: Number(contrib.toFixed(3)),
      direction: contrib >= 0 ? 'up' : 'down',
    });
  }

  const up = contributions
    .filter((c) => c.direction === 'up')
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 5);
  const down = contributions
    .filter((c) => c.direction === 'down')
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 5);

  return { up, down };
}

/**
 * Browser-native L2-regularized SGD Conditional Logit (M3) trainer.
 * Trains strictly on past races inside walk-forward training folds (never touches test fold!).
 */
export function trainConditionalLogit(
  races: Array<{
    vectors: FundamentalFeatureVector[];
    winnerHorseId: string;
  }>,
  options: {
    epochs?: number;
    learningRate?: number;
    l2Reg?: number;
    initialWeights?: Partial<ConditionalLogitWeights>;
  } = {}
): ConditionalLogitWeights {
  const epochs = options.epochs ?? 16;
  const lr = options.learningRate ?? 0.045;
  const l2 = options.l2Reg ?? 0.08;

  const w: ConditionalLogitWeights = {
    ...DEFAULT_CONDITIONAL_LOGIT_WEIGHTS,
    ...options.initialWeights,
  };

  if (races.length < 4) return w;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr / (1 + epoch * 0.15);
    for (const race of races) {
      if (race.vectors.length < 3) continue;
      const winIdx = race.vectors.findIndex((v) => v.horseId === race.winnerHorseId);
      if (winIdx < 0) continue;

      const logits = race.vectors.map((v) => scoreConditionalLogit(v, w));
      const maxL = Math.max(...logits);
      const exps = logits.map((z) => Math.exp(clamp(z - maxL, -20, 20)));
      const expSum = exps.reduce((a, b) => a + b, 0) || 1;
      const probs = exps.map((e) => e / expSum);

      for (const k of FUNDAMENTAL_FEATURE_KEYS) {
        let grad = 0;
        for (let i = 0; i < race.vectors.length; i++) {
          const y = i === winIdx ? 1 : 0;
          grad += (y - probs[i]) * (race.vectors[i].values[k] ?? 0);
        }
        // Regularize gently toward prior DEFAULT_CONDITIONAL_LOGIT_WEIGHTS to prevent small-sample blowup
        const prior = DEFAULT_CONDITIONAL_LOGIT_WEIGHTS[k];
        const nextW = w[k] + stepLr * (grad - l2 * (w[k] - prior));
        w[k] = Number(clamp(nextW, -0.35, 1.35).toFixed(4));
      }
    }
  }

  return w;
}
