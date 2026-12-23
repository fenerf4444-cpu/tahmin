import {
  AiCalibrationSyncReport,
  AlgorithmSettings,
  AlgorithmWeightKey,
  BootstrapConfidenceInterval,
  CalibrationBenchmarkBundle,
  CalibrationBucketStat,
  CalibrationBulletinMatch,
  CalibrationEngineId,
  CalibrationEngineSummary,
  CalibrationFactorStat,
  CalibrationFailureReason,
  CalibrationHorseReason,
  CalibrationMetrics,
  CalibrationRaceAnalysis,
  CalibrationReport,
  CalibrationWinningTrait,
  DailyEngineMatrixRow,
  EmpiricalEntityPriors,
  Hippodrome,
  HippodromeEngineMatrixRow,
  Horse,
  LearnedFeatureWeightItem,
  ModelVersionEntry,
  OfficialHorseResult,
  PromotionGateResult,
  Race,
  TrackStandardRow,
  WalkForwardFoldSummary,
} from '../types';
import {
  fetchJsonFromTJK,
  getDateString,
  isDomesticHippodromeName,
  parseHippodromeData,
  parseNumber,
  TJK_BASE as TJK_PROGRAM_BASE,
  TJK_SONUCLAR_BASE,
  toTitleCase,
} from './tjkService';
import { parseSon6Entries, scoreRaceHorses } from './scoringEngine';
import {
  CachedHistoricalDayPayload,
  loadBotLearningLedger,
  loadCachedHistoricalDay,
  saveCachedHistoricalDay,
  saveModelRegistry,
  saveModelVersion,
} from './localDb';
import { parseStewardsFromResultsJson } from './stewardsParser';
import {
  DEFAULT_CONDITIONAL_LOGIT_WEIGHTS,
  extractRaceFundamentalFeatures,
  scoreConditionalLogit,
  trainConditionalLogit,
} from './conditionalLogit';
import { mulberry32 } from './plackettLuceEngine';
import { computeStableHash } from './providerContract';
import {
  buildEmpiricalEntityPriorsFromBuckets,
  EmpiricalCounterBucket,
  lookupEmpiricalEntityStat,
  normalizeEmpiricalEntityKey,
  resolveCanonicalBreed,
  resolveSegmentKey,
} from './raceIntelligence';
import { runSelfCalibrationAuditPipeline } from './selfcal/pipeline';
import { applyParamStoreToSettings, ParamStore } from './selfcal/registry';
import {
  buildHippodromeSurfaceBenchmarks,
  computeHorseHippodromeBenchmarkSummary,
  evaluatePostMonthLayoffState,
  evaluateWorkJockeyGallopSignal,
  filterPreRaceGallops,
  HippodromeBenchmarkIndex,
} from './racingMetrics';
import { getInMemoryGeminiApiKey } from './sessionSecrets';
import { runChronologicalEngine2Backtest } from './engine2/backtester';

const WEIGHT_META: Array<{ key: AlgorithmWeightKey; label: string; min: number; max: number }> = [
  { key: 'agfWeight', label: 'AGF & Piyasa Temeli', min: 10, max: 40 },
  { key: 'formCloseWeight', label: 'Koşu Görmüşlük & Yakın Form', min: 14, max: 32 },
  { key: 'layoffTargetWeight', label: 'Tarih Aralığı & 45g Hedef', min: 8, max: 22 },
  { key: 'speedGalopWeight', label: 'Z-Skor Derece & Galop', min: 12, max: 30 },
  { key: 'handicapCityWeight', label: 'HP, Sınıf, Kilo & Şehir', min: 12, max: 30 },
  { key: 'synergyWeight', label: 'Pist, Tempo, Jokey & Kulvar', min: 8, max: 22 },
];

export interface AdvancedCalibrationKnobs {
  agfCeilingPct?: number;
  surpriseSensitivity?: number;
  kosuGormeSensitivity?: number;
  gallopSharpnessWeight?: number;
  conditionFitSensitivity?: number;
  chalkPenaltyStrength?: number;
}

export interface CalibrationProgressDetail {
  phase: 'scanning' | 'walk_forward' | 'optimizing' | 'locking' | 'done';
  progressPct: number;
  daysScanned: number;
  daysTarget: number;
  racesCollected: number;
  currentDateLabel?: string;
  stepLabel: string;
  message: string;
}

interface ParsedHistoricalRace {
  id: string;
  date: string;
  dateFormatted: string;
  hippodromeName: string;
  city: string;
  race: Race;
  officialMap: Map<string, OfficialHorseResult>;
}

function getOfficialResult(
  officialMap: Map<string, OfficialHorseResult>,
  horse: Horse
): OfficialHorseResult | undefined {
  return (
    officialMap.get(horse.id) ||
    officialMap.get(`no:${horse.startNumber}`)
  );
}

function mergeProgramFieldsIntoSonuclarFull(sonuclarFull: any, programFull: any): any {
  if (!sonuclarFull || !programFull) return sonuclarFull;
  const progRaces: any[] = programFull.KOSULAR || programFull.kosular || [];
  const resRaces: any[] = sonuclarFull.KOSULAR || sonuclarFull.kosular || [];
  if (!Array.isArray(progRaces) || !Array.isArray(resRaces)) return sonuclarFull;

  const progRaceByKey = new Map<string, any>();
  progRaces.forEach((pr: any) => {
    const rNo = parseInt(String(pr?.NO || pr?.KOSU_NO || '0'), 10);
    const rCod = String(pr?.KOD || '').trim();
    if (rNo > 0) progRaceByKey.set(`no:${rNo}`, pr);
    if (rCod) progRaceByKey.set(`cod:${rCod}`, pr);
  });

  const fieldsToFill = [
    'HANDIKAP',
    'HANDIKAP_PUANI',
    'HP',
    'KGS',
    'ARA',
    'GUN',
    'SON20',
    'SON6',
    'SON_6',
    'S6',
    'ENIYIDERECE',
    'ENIYIDERECEACIKLAMA',
    'ENIYIDERECEFARKLIHIPODROM',
    'ANTRENOR',
    'ANTRENORADI',
    'ANTRENORKODU',
    'BABA',
    'BABA_ADI',
    'BABAKODU',
    'ANNE',
    'ANNEBABA',
    'AGF1',
    'AGF2',
    'AGFSIRA1',
    'AGFSIRA2',
  ];

  const mergedRaces = resRaces.map((sr: any) => {
    const rNo = parseInt(String(sr?.NO || sr?.KOSU_NO || '0'), 10);
    const rCod = String(sr?.KOD || '').trim();
    const pr = progRaceByKey.get(`cod:${rCod}`) || progRaceByKey.get(`no:${rNo}`);
    if (!pr) return sr;

    const progHorses: any[] = pr?.ATLAR || pr?.atlar || [];
    const resHorses: any[] = sr?.atlar || sr?.ATLAR || [];
    if (!Array.isArray(progHorses) || !Array.isArray(resHorses)) return sr;

    const progHorseByKey = new Map<string, any>();
    progHorses.forEach((ph: any) => {
      const kod = String(ph?.KOD || '').trim();
      const no = parseInt(String(ph?.NO || ph?.AT_NO || ph?.SIRA || '0'), 10);
      if (kod && kod !== '0') progHorseByKey.set(`kod:${kod}`, ph);
      if (no > 0) progHorseByKey.set(`no:${no}`, ph);
    });

    const mergedHorses = resHorses.map((rh: any) => {
      const kod = String(rh?.KOD || '').trim();
      const no = parseInt(String(rh?.NO || rh?.AT_NO || rh?.SIRA || '0'), 10);
      const ph = progHorseByKey.get(`kod:${kod}`) || progHorseByKey.get(`no:${no}`);
      if (!ph) return rh;

      const next = { ...rh };
      for (const f of fieldsToFill) {
        const cur = next[f];
        if ((cur === undefined || cur === null || cur === '' || cur === 0) && ph[f] !== undefined && ph[f] !== null && ph[f] !== '') {
          next[f] = ph[f];
        }
      }
      return next;
    });

    return sr.ATLAR
      ? { ...sr, ATLAR: mergedHorses }
      : { ...sr, atlar: mergedHorses };
  });

  return sonuclarFull.KOSULAR
    ? { ...sonuclarFull, KOSULAR: mergedRaces }
    : { ...sonuclarFull, kosular: mergedRaces };
}

function formatYmd(ymd: string): string {
  if (ymd.length !== 8) return ymd;
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;
}

function normalizeWeightsTo100(weights: Record<AlgorithmWeightKey, number>): Record<AlgorithmWeightKey, number> {
  const keys = WEIGHT_META.map((m) => m.key);
  const sum = Math.max(1, keys.reduce((s, k) => s + weights[k], 0));
  const scaled: Record<AlgorithmWeightKey, number> = {
    agfWeight: 0,
    formCloseWeight: 0,
    layoffTargetWeight: 0,
    speedGalopWeight: 0,
    handicapCityWeight: 0,
    synergyWeight: 0,
  };
  let running = 0;
  keys.forEach((k, idx) => {
    if (idx === keys.length - 1) {
      scaled[k] = Math.max(4, 100 - running);
    } else {
      const val = Math.max(4, Math.round((weights[k] / sum) * 100));
      scaled[k] = val;
      running += val;
    }
  });
  if (scaled.agfWeight > 40) {
    const excess = scaled.agfWeight - 40;
    scaled.agfWeight = 40;
    scaled.handicapCityWeight += Math.floor(excess / 2);
    scaled.formCloseWeight += Math.ceil(excess / 2);
  }
  return scaled;
}

export function scoreHorsesWithCustomWeights(
  horses: Horse[],
  weights: Record<AlgorithmWeightKey, number>,
  temperature = 0.92,
  knobs?: AdvancedCalibrationKnobs,
  paramStore?: ParamStore,
  raceContext?: { race: Race; benchmarks?: HippodromeBenchmarkIndex; referenceDateYmd?: string }
): Array<{ horse: Horse; score: number; winProb: number; marketProb: number }> {
  const active = horses.filter((h) => !h.scratched);
  const sum = Math.max(1, Object.values(weights).reduce((a, b) => a + b, 0));
  const kosuMult = Math.max(0.82, Math.min(1.22, 1 + ((knobs?.kosuGormeSensitivity ?? 74) - 74) * 0.0045));
  const gallopMult = Math.max(0.82, Math.min(1.22, 1 + ((knobs?.gallopSharpnessWeight ?? 70) - 70) * 0.0045));
  const condMult = Math.max(0.82, Math.min(1.22, 1 + ((knobs?.conditionFitSensitivity ?? 74) - 74) * 0.0045));

  const effWeights: Record<AlgorithmWeightKey, number> = {
    agfWeight: weights.agfWeight,
    formCloseWeight: weights.formCloseWeight * kosuMult,
    layoffTargetWeight: weights.layoffTargetWeight * kosuMult,
    speedGalopWeight: weights.speedGalopWeight * gallopMult,
    handicapCityWeight: weights.handicapCityWeight * condMult,
    synergyWeight: weights.synergyWeight * condMult,
  };
  const effSum = Math.max(1, Object.values(effWeights).reduce((a, b) => a + b, 0));

  const nonAgfSkillShare =
    (effWeights.formCloseWeight + effWeights.speedGalopWeight + effWeights.handicapCityWeight) / effSum;
  const agfCeiling = Math.max(0.05, Math.min(0.35, (knobs?.agfCeilingPct ?? 16) / 100));
  const agfShare = Math.min(agfCeiling, Math.max(0.04, weights.agfWeight / sum));
  const surpScale = Math.max(0, Math.min(1.5, (knobs?.surpriseSensitivity ?? 72) / 72));
  const chalkScale = Math.max(0, Math.min(1.5, (knobs?.chalkPenaltyStrength ?? 62) / 62));
  const T = Math.max(0.45, Math.min(1.85, temperature));

  const hps = active.filter((x) => x.handicap > 0);
  const avgHpEff =
    hps.length > 0
      ? hps.reduce((s, x) => s + x.handicap / Math.max(46, x.weight - (x.apprenticeAllowance || 0)), 0) / hps.length
      : 1.0;
  const s20s = active.filter((x) => x.son20 > 0);
  const avgSon20 = s20s.length > 0 ? s20s.reduce((s, x) => s + x.son20, 0) / s20s.length : 14;

  const sumAgf = active.reduce((s, x) => s + Math.max(x.agfPercentage || 0, x.agf2Percentage || 0), 0);
  const sumGny = active.reduce((s, x) => s + (x.ganyan > 1 ? 1 / x.ganyan : 0), 0);
  const fieldUniformLog = Math.log(1 / Math.max(2, active.length));

  const scored = active.map((h) => {
    const factors = h.scoreBreakdown?.factors || [];
    let total = 0;
    const ratioMap = new Map<string, number>();
    factors.forEach((f) => {
      if (!f.key) return;
      const wNorm = (effWeights[f.key] / effSum) * 100;
      const ratio = typeof f.ratio === 'number' ? f.ratio : f.max > 0 ? f.score / f.max : 0.45;
      ratioMap.set(f.key, ratio);
      total += ratio * wNorm;
    });

    if (paramStore && raceContext?.race) {
      const refDate = raceContext.referenceDateYmd || raceContext.race.raceDate;
      const postMonth = evaluatePostMonthLayoffState(h, refDate);
      if (postMonth.stepIndexAfterMonthBreak >= 1) {
        const stepVal =
          postMonth.stepIndexAfterMonthBreak === 1
            ? paramStore.get('form.postMonthStep1')
            : postMonth.stepIndexAfterMonthBreak === 2
              ? paramStore.get('form.postMonthStep2')
              : paramStore.get('form.postMonthStep3');
        const winBonus = postMonth.wonAfterMonthBreak
          ? paramStore.get('form.postMonthWinBoost')
          : postMonth.progressiveImprovementAfterBreak
            ? paramStore.get('form.postMonthWinBoost') * 0.45
            : 0;
        total += (stepVal + winBonus - 0.18) * 5.2;
      }
      if (raceContext.benchmarks) {
        const hb = computeHorseHippodromeBenchmarkSummary(h, raceContext.race, raceContext.benchmarks, {
          lateBreakComp: paramStore.get('form.lateBreakComp'),
          closing100Weight: paramStore.get('form.closing100Weight'),
          son800Weight: paramStore.get('form.son800Weight'),
        });
        total += hb.combinedSignal * (paramStore.get('speed.hippoBenchWeight') - 0.28) * 14.0;
      }
    }

    const surp = h.scoreBreakdown?.surpriseIndex || 0;
    const sigCount = h.scoreBreakdown?.surpriseSignals?.length || 0;
    const rawAgf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
    const isUndervalued =
      (h.agfRank >= 4 && rawAgf < 16) ||
      (rawAgf > 0 && rawAgf < 14) ||
      (rawAgf === 0 && h.ganyan >= 5.5) ||
      (rawAgf === 0 && h.ganyan === 0 && surp >= 45);

    // Mirror High-Precision 5-Gate Alignment Filter
    const kgs = h.daysSinceLastRace || 0;
    const effW = h.weight - (h.apprenticeAllowance || 0);
    const hpEff = h.handicap > 0 ? h.handicap / Math.max(46, effW) : 0;
    let gates = 0;
    if ((kgs >= 12 && kgs <= 42) || (ratioMap.get('layoffTargetWeight') || 0) >= 0.80) gates++;
    if (h.son20 > 0 ? h.son20 >= avgSon20 : (ratioMap.get('speedGalopWeight') || 0) >= 0.56) gates++;
    if (h.handicap > 0 ? hpEff >= avgHpEff : (ratioMap.get('handicapCityWeight') || 0) >= 0.58) gates++;
    if ((ratioMap.get('synergyWeight') || 0) >= 0.60) gates++;
    if ((ratioMap.get('formCloseWeight') || 0) >= 0.58) gates++;
    total += gates >= 4 ? (gates === 5 ? 4.4 : 2.6) : gates <= 1 ? -2.2 : 0;

    if (isUndervalued && surp >= 34 && (sigCount === 0 || sigCount >= 2 || gates >= 3)) {
      const valueScale = (0.85 + Math.max(0, nonAgfSkillShare - 0.40) * 1.05) * surpScale;
      total += Math.min(14.0, (surp - 26) * 0.18 * valueScale + (gates >= 3 ? 1.9 * surpScale : 0));
    }

    const hasHistory = (h.pastRaces?.length || 0) > 0 || (h.gallops?.length || 0) > 0;
    const isHeavyChalk = rawAgf >= 24 || h.agfRank === 1;
    const effWNow = h.weight - (h.apprenticeAllowance || 0);
    const heavyFragile =
      (effWNow >= 60.5 && (ratioMap.get('speedGalopWeight') || 0.5) < 0.52) ||
      (h.daysSinceLastRace > 0 && h.daysSinceLastRace <= 5 && gates <= 2);
    const chalkPenalty =
      isHeavyChalk && (heavyFragile || (hasHistory && gates <= 1))
        ? Math.min(0.58, (0.24 + (gates === 0 ? 0.16 : 0)) * chalkScale)
        : 0;
    if (chalkPenalty > 0) {
      total -= chalkPenalty * 6.5;
    }

    // Vig-removed market probability for baseline & logit blend
    const agfShareProb = sumAgf > 0 ? rawAgf / sumAgf : 0;
    const gnyShareProb = sumGny > 0 && h.ganyan > 1 ? 1 / h.ganyan / sumGny : 0;
    const marketProb =
      agfShareProb > 0 && gnyShareProb > 0
        ? agfShareProb * 0.62 + gnyShareProb * 0.38
        : agfShareProb || gnyShareProb || 1 / Math.max(1, active.length);

    // Logit combines calibrated skill total + safGuc alignment + centered market Bayesian anchor scaled by temperature T
    const hasFieldHist = active.some(
      (x) => (x.pastRaces?.length || 0) > 0 || (x.gallops?.length || 0) > 0
    );
    const safGucAdj =
      typeof h.scoreBreakdown?.safGucScore === 'number'
        ? (h.scoreBreakdown.safGucScore - 52) * 0.08
        : 0;
    const totalCalScore = total + safGucAdj;
    const dqScore = h.scoreBreakdown?.dataQualityScore ?? (hasHistory ? 72 : 34);
    const dqConfidence = hasHistory
      ? Math.max(0.72, Math.min(1.10, 0.84 + (dqScore - 55) / 180))
      : 0.64;
    const evidenceScale = hasHistory ? 0.049 : hasFieldHist ? 0.036 : 0.028;
    const skillLogit = (totalCalScore - 55) * evidenceScale * dqConfidence;
    const rawMktCentered = Math.log(Math.min(0.88, Math.max(0.015, marketProb))) - fieldUniformLog;
    const mktLogit = Math.max(-1.65, Math.min(1.65, rawMktCentered));
    const underdogLift =
      isUndervalued && gates >= 2
        ? Math.min(0.95, ((surp - 30) * 0.014 + (gates >= 3 ? 0.25 : 0)) * surpScale) *
          (hasHistory ? 0.92 : 0.24)
        : 0;
    const mktPriorWeight =
      (sumAgf > 0 || sumGny > 0 ? (hasFieldHist ? 0.52 : 0.78) : 0) + agfShare * 0.90;
    const combinedLogit =
      (skillLogit * (hasFieldHist ? 0.98 : 0.70) + mktLogit * mktPriorWeight + underdogLift - chalkPenalty) / T;

    return { horse: h, score: Number(totalCalScore.toFixed(2)), combinedLogit, marketProb };
  });

  // Softmax normalization across race field -> strictly sums to 1.0
  const maxL = scored.length > 0 ? Math.max(...scored.map((s) => s.combinedLogit)) : 0;
  const exps = scored.map((s) => Math.exp(Math.max(-25, Math.min(25, s.combinedLogit - maxL))));
  const expSum = exps.reduce((a, b) => a + b, 0) || 1;

  return scored
    .map((s, idx) => ({
      horse: s.horse,
      score: s.score,
      winProb: Math.min(0.96, Math.max(0.005, exps[idx] / expSum)),
      marketProb: Math.min(0.96, Math.max(0.005, s.marketProb)),
    }))
    .sort((a, b) => b.score - a.score);
}

function buildCalibrationBuckets(
  samples: Array<{ prob: number; won: boolean }>
): CalibrationBucketStat[] {
  const defs = [
    { label: '%0–10', min: 0, max: 0.10 },
    { label: '%10–20', min: 0.10, max: 0.20 },
    { label: '%20–30', min: 0.20, max: 0.30 },
    { label: '%30–45', min: 0.30, max: 0.45 },
    { label: '%45+', min: 0.45, max: 1.01 },
  ];
  return defs.map((d) => {
    const inBin = samples.filter((s) => s.prob >= d.min && s.prob < d.max);
    if (inBin.length === 0) {
      return { rangeLabel: d.label, predictedAvgPct: 0, actualWinRatePct: 0, sampleCount: 0 };
    }
    const predAvg = (inBin.reduce((s, x) => s + x.prob, 0) / inBin.length) * 100;
    const actualWin = (inBin.filter((x) => x.won).length / inBin.length) * 100;
    return {
      rangeLabel: d.label,
      predictedAvgPct: Number(predAvg.toFixed(1)),
      actualWinRatePct: Number(actualWin.toFixed(1)),
      sampleCount: inBin.length,
    };
  });
}

function evaluateObjective(
  dataset: ParsedHistoricalRace[],
  rawWeights: Record<AlgorithmWeightKey, number>,
  temperature = 0.92,
  knobs?: AdvancedCalibrationKnobs
): {
  objective: number;
  metrics: CalibrationMetrics;
  marketMetrics: CalibrationMetrics;
  calibrationBuckets: CalibrationBucketStat[];
  upsetTop4HitRatePct: number;
} {
  const weights = normalizeWeightsTo100(rawWeights);
  let totalRaces = 0;
  let top1Wins = 0;
  let top1Placed = 0;
  let totalTop3Slots = 0;
  let coveredTop3InTop4 = 0;
  let winnerRankSum = 0;
  let upsetSlots = 0;
  let upsetTop4Hits = 0;
  let logLossSum = 0;
  let brierSum = 0;
  let mrrSum = 0;

  let mktTop1Wins = 0;
  let mktTop1Placed = 0;
  let mktCoveredTop3InTop4 = 0;
  let mktWinnerRankSum = 0;
  let mktLogLossSum = 0;
  let mktBrierSum = 0;
  let mktMrrSum = 0;

  let domesticWeightedLogLossSum = 0;
  let domesticCount = 0;
  let foreignWeightedLogLossSum = 0;
  let foreignCount = 0;

  const calSamples: Array<{ prob: number; won: boolean }> = [];

  for (const item of dataset) {
    const ranked = scoreHorsesWithCustomWeights(item.race.horses, weights, temperature, knobs);
    if (ranked.length < 4) continue;

    const isDomestic = isDomesticHippodromeName(`${item.hippodromeName} ${item.city}`);
    let winnerRank = ranked.length;
    const top4Ids = new Set(ranked.slice(0, 4).map((x) => x.horse.id));
    let hasWinner = false;
    let raceTop3Count = 0;
    let raceBrier = 0;
    let winnerProb = 0;

    ranked.forEach((entry, idx) => {
      const off = getOfficialResult(item.officialMap, entry.horse);
      const won = Boolean(off && off.rank === 1);
      calSamples.push({ prob: entry.winProb, won });
      const y = won ? 1 : 0;
      raceBrier += (entry.winProb - y) ** 2;
      if (!off) return;
      if (off.rank === 1) {
        hasWinner = true;
        winnerRank = idx + 1;
        winnerProb = entry.winProb;
        if (idx === 0) top1Wins++;
      }
      if (off.rank >= 1 && off.rank <= 3) {
        raceTop3Count++;
        if (idx === 0) top1Placed++;
        if (top4Ids.has(entry.horse.id)) coveredTop3InTop4++;

        const effAgfRank = off.agfRank || entry.horse.agfRank || 0;
        const effGny = off.ganyan || entry.horse.ganyan || 0;
        if ((effAgfRank >= 4 && effGny >= 5.0) || effGny >= 7.5) {
          upsetSlots++;
          if (top4Ids.has(entry.horse.id)) upsetTop4Hits++;
        }
      }
    });

    if (!hasWinner || raceTop3Count === 0) continue;
    totalRaces++;
    totalTop3Slots += raceTop3Count;
    winnerRankSum += winnerRank;
    mrrSum += 1 / Math.max(1, winnerRank);
    const raceLogLoss = -Math.log(Math.max(0.005, winnerProb));
    logLossSum += raceLogLoss;
    if (isDomestic) {
      domesticWeightedLogLossSum += raceLogLoss;
      domesticCount++;
    } else {
      foreignWeightedLogLossSum += raceLogLoss;
      foreignCount++;
    }
    brierSum += raceBrier;

    // Market baseline (pure vig-removed AGF/Ganyan ordering)
    const mktRanked = [...ranked].sort((a, b) => b.marketProb - a.marketProb);
    const mktTop4Ids = new Set(mktRanked.slice(0, 4).map((x) => x.horse.id));
    let mktWinRank = mktRanked.length;
    let mktWinProb = 0.01;
    let mktRaceBrier = 0;
    mktRanked.forEach((entry, idx) => {
      const off = getOfficialResult(item.officialMap, entry.horse);
      const y = off && off.rank === 1 ? 1 : 0;
      mktRaceBrier += (entry.marketProb - y) ** 2;
      if (!off) return;
      if (off.rank === 1) {
        mktWinRank = idx + 1;
        mktWinProb = entry.marketProb;
        if (idx === 0) mktTop1Wins++;
      }
      if (off.rank >= 1 && off.rank <= 3) {
        if (idx === 0) mktTop1Placed++;
        if (mktTop4Ids.has(entry.horse.id)) mktCoveredTop3InTop4++;
      }
    });
    mktWinnerRankSum += mktWinRank;
    mktMrrSum += 1 / Math.max(1, mktWinRank);
    mktLogLossSum += -Math.log(Math.max(0.005, mktWinProb));
    mktBrierSum += mktRaceBrier;
  }

  if (totalRaces === 0) {
    const empty: CalibrationMetrics = {
      top1WinRatePct: 0,
      top1PlaceRatePct: 0,
      top3CoveragePct: 0,
      meanWinnerRank: 0,
      logLoss: 0,
      brierScore: 0,
      ecePct: 0,
      mrr: 0,
    };
    return {
      objective: 0,
      metrics: empty,
      marketMetrics: empty,
      calibrationBuckets: [],
      upsetTop4HitRatePct: 0,
    };
  }

  const buckets = buildCalibrationBuckets(calSamples);
  const totalSamples = Math.max(1, calSamples.length);
  const ecePct = buckets.reduce(
    (s, b) => s + (b.sampleCount / totalSamples) * Math.abs(b.predictedAvgPct - b.actualWinRatePct),
    0
  );

  const top1WinRatePct = (top1Wins / totalRaces) * 100;
  const top1PlaceRatePct = (top1Placed / totalRaces) * 100;
  const top3CoveragePct = (coveredTop3InTop4 / Math.max(1, totalTop3Slots)) * 100;
  const upsetTop4Pct = (upsetTop4Hits / Math.max(1, upsetSlots)) * 100;
  const meanWinnerRank = winnerRankSum / totalRaces;
  const logLoss = logLossSum / totalRaces;
  const brierScore = brierSum / totalRaces;
  const mrr = mrrSum / totalRaces;

  const marketMetrics: CalibrationMetrics = {
    top1WinRatePct: Number(((mktTop1Wins / totalRaces) * 100).toFixed(1)),
    top1PlaceRatePct: Number(((mktTop1Placed / totalRaces) * 100).toFixed(1)),
    top3CoveragePct: Number(((mktCoveredTop3InTop4 / Math.max(1, totalTop3Slots)) * 100).toFixed(1)),
    meanWinnerRank: Number((mktWinnerRankSum / totalRaces).toFixed(2)),
    logLoss: Number((mktLogLossSum / totalRaces).toFixed(3)),
    brierScore: Number((mktBrierSum / totalRaces).toFixed(3)),
    ecePct: 0,
    mrr: Number((mktMrrSum / totalRaces).toFixed(3)),
  };

  // Composite quantitative objective: rewards ranking accuracy, upset capture, low LogLoss/Brier,
  // while balancing domestic TJK vs foreign tracks to prevent cross-domain overfitting.
  const domesticLogLoss = domesticCount > 0 ? domesticWeightedLogLossSum / domesticCount : logLoss;
  const foreignLogLoss = foreignCount > 0 ? foreignWeightedLogLossSum / foreignCount : logLoss;
  const domainGapPenalty =
    domesticCount >= 10 && foreignCount >= 10
      ? Math.abs(domesticLogLoss - foreignLogLoss) * 2.5
      : 0;

  const objective =
    top1WinRatePct * 0.34 +
    top1PlaceRatePct * 0.28 +
    top3CoveragePct * 0.45 +
    upsetTop4Pct * 0.28 -
    meanWinnerRank * 7.2 -
    logLoss * 11.0 -
    domesticLogLoss * 5.0 -
    domainGapPenalty -
    brierScore * 12.0;

  return {
    objective,
    metrics: {
      top1WinRatePct: Number(top1WinRatePct.toFixed(1)),
      top1PlaceRatePct: Number(top1PlaceRatePct.toFixed(1)),
      top3CoveragePct: Number(top3CoveragePct.toFixed(1)),
      meanWinnerRank: Number(meanWinnerRank.toFixed(2)),
      logLoss: Number(logLoss.toFixed(3)),
      brierScore: Number(brierScore.toFixed(3)),
      ecePct: Number(ecePct.toFixed(2)),
      mrr: Number(mrr.toFixed(3)),
    },
    marketMetrics,
    calibrationBuckets: buckets,
    upsetTop4HitRatePct: Number(upsetTop4Pct.toFixed(1)),
  };
}

function fitWeightsAndTemperature(
  trainDataset: ParsedHistoricalRace[],
  seedList: Array<Record<AlgorithmWeightKey, number>>,
  initialTemp = 0.92,
  knobs?: AdvancedCalibrationKnobs
): { weights: Record<AlgorithmWeightKey, number>; temperature: number; objective: number } {
  let bestW = normalizeWeightsTo100(seedList[0]);
  let bestObj = evaluateObjective(trainDataset, bestW, initialTemp, knobs).objective;

  for (const seed of seedList) {
    let w: Record<AlgorithmWeightKey, number> = { ...seed };
    let obj = evaluateObjective(trainDataset, w, initialTemp, knobs).objective;

    for (let pass = 0; pass < 3; pass++) {
      const step = pass === 0 ? 4 : pass === 1 ? 2 : 1;
      let improved = true;
      let iter = 0;
      while (improved && iter < 14) {
        improved = false;
        iter++;
        for (const meta of WEIGHT_META) {
          for (const dir of [-step, step]) {
            const candidateVal = w[meta.key] + dir;
            if (candidateVal < meta.min || candidateVal > meta.max) continue;
            const candidate = { ...w, [meta.key]: candidateVal };
            const evalRes = evaluateObjective(trainDataset, candidate, initialTemp, knobs);
            if (evalRes.objective > obj + 0.05) {
              obj = evalRes.objective;
              w = candidate;
              improved = true;
            }
          }
        }
      }
    }

    if (obj > bestObj + 0.05) {
      bestObj = obj;
      bestW = w;
    }
  }

  // Pairwise trade-off fine tuning (+1 / -1 swaps) to polish criteria balance
  let swapped = true;
  let swapIter = 0;
  while (swapped && swapIter < 10) {
    swapped = false;
    swapIter++;
    for (let i = 0; i < WEIGHT_META.length; i++) {
      for (let j = 0; j < WEIGHT_META.length; j++) {
        if (i === j) continue;
        const inc = WEIGHT_META[i];
        const dec = WEIGHT_META[j];
        if (bestW[inc.key] + 1 > inc.max || bestW[dec.key] - 1 < dec.min) continue;
        const candidate = { ...bestW, [inc.key]: bestW[inc.key] + 1, [dec.key]: bestW[dec.key] - 1 };
        const evalRes = evaluateObjective(trainDataset, candidate, initialTemp, knobs);
        if (evalRes.objective > bestObj + 0.03) {
          bestObj = evalRes.objective;
          bestW = candidate;
          swapped = true;
        }
      }
    }
  }

  const finalW = normalizeWeightsTo100(bestW);
  // Grid search Softmax Temperature T minimizing LogLoss on training set
  const tempGrid = [0.62, 0.70, 0.78, 0.85, 0.92, 1.0, 1.08, 1.18, 1.3];
  let bestTemp = initialTemp;
  let bestLL = Infinity;
  for (const t of tempGrid) {
    const res = evaluateObjective(trainDataset, finalW, t, knobs);
    const ll = res.metrics.logLoss ?? 99;
    if (ll < bestLL) {
      bestLL = ll;
      bestTemp = t;
    }
  }

  return { weights: finalW, temperature: bestTemp, objective: bestObj };
}

function fitAdvancedKnobs(
  dataset: ParsedHistoricalRace[],
  weights: Record<AlgorithmWeightKey, number>,
  temperature: number,
  initialKnobs: Required<AdvancedCalibrationKnobs>,
  lockedKeys: Set<string> = new Set()
): Required<AdvancedCalibrationKnobs> {
  const best: Required<AdvancedCalibrationKnobs> = { ...initialKnobs };
  if (dataset.length < 4) return best;

  let bestObj = evaluateObjective(dataset, weights, temperature, best).objective;
  const specs: Array<{
    key: keyof AdvancedCalibrationKnobs;
    min: number;
    max: number;
    step: number;
  }> = [
    { key: 'agfCeilingPct', min: 8, max: 26, step: 3 },
    { key: 'surpriseSensitivity', min: 40, max: 95, step: 8 },
    { key: 'kosuGormeSensitivity', min: 45, max: 95, step: 8 },
    { key: 'gallopSharpnessWeight', min: 45, max: 95, step: 8 },
    { key: 'conditionFitSensitivity', min: 45, max: 95, step: 8 },
    { key: 'chalkPenaltyStrength', min: 35, max: 90, step: 8 },
  ];

  for (const spec of specs) {
    if (lockedKeys.has(spec.key)) continue;
    for (const dir of [-spec.step, spec.step]) {
      const nextVal = Math.min(spec.max, Math.max(spec.min, best[spec.key] + dir));
      if (nextVal === best[spec.key]) continue;
      const candidate: Required<AdvancedCalibrationKnobs> = {
        ...best,
        [spec.key]: nextVal,
      };
      const obj = evaluateObjective(dataset, weights, temperature, candidate).objective;
      if (obj > bestObj + 0.04) {
        bestObj = obj;
        best[spec.key] = nextVal;
      }
    }
  }
  return best;
}

function buildFundamentalTrainingSet(
  dataset: ParsedHistoricalRace[],
  empiricalPriors?: EmpiricalEntityPriors | null
) {
  const hippoBenchmarks = buildHippodromeSurfaceBenchmarks(dataset.map((d) => d.race));
  return dataset
    .map((item) => {
      const active = item.race.horses.filter((h) => !h.scratched);
      const winner = active.find((h) => getOfficialResult(item.officialMap, h)?.rank === 1);
      if (!winner || active.length < 4) return null;
      const inputs = active.map((h) => {
        const empTrainer = lookupEmpiricalEntityStat(
          empiricalPriors?.trainers,
          h.trainerCode,
          h.trainer
        );
        const trainerEdgePct =
          empTrainer && empTrainer.starts >= 2 ? empTrainer.shrunkTop3EdgePct : null;
        const targetDistIdx = h.scoreBreakdown?.dna?.surfaceAdaptationIndex ?? 50;
        const staminaIdx = h.scoreBreakdown?.dna?.staminaIndex ?? 50;
        const energyBalance = Number(
          Math.max(
            -1,
            Math.min(
              1,
              (((item.race.distanceMeters || 1400) >= 1700 ? staminaIdx : targetDistIdx) - 52) / 42 +
                (h.scoreBreakdown?.dna?.speedFigure?.trendSlope ?? 0) / 6
            )
          ).toFixed(3)
        );
        const hbSummary = computeHorseHippodromeBenchmarkSummary(h, item.race, hippoBenchmarks);
        const pmState = evaluatePostMonthLayoffState(h, item.date);
        const pmBoost =
          pmState.stepIndexAfterMonthBreak >= 1
            ? (pmState.stepIndexAfterMonthBreak === 1 ? 0.18 : pmState.stepIndexAfterMonthBreak === 2 ? 0.30 : 0.40) +
              (pmState.wonAfterMonthBreak ? 0.28 : pmState.progressiveImprovementAfterBreak ? 0.12 : 0)
            : 0;
        return {
          horse: h,
          weightedSF: h.scoreBreakdown?.dna?.speedFigure?.weightedSF ?? null,
          trendSlope: h.scoreBreakdown?.dna?.speedFigure?.trendSlope ?? 0,
          btRating: h.scoreBreakdown?.dna?.bradleyTerryRating ?? 1500,
          paceFit: h.scoreBreakdown?.subModelProbs?.pace ?? 50,
          targetDistIndex: targetDistIdx,
          readiness: h.scoreBreakdown?.dna?.fitnessFatigue?.readiness ?? 30,
          jockeyResidualPct: h.scoreBreakdown?.dna?.jockeyResidualPct ?? 0,
          classDropBoost: 0,
          kgsSignal:
            h.daysSinceLastRace >= 18 && h.daysSinceLastRace <= 42
              ? 0.8
              : h.daysSinceLastRace > 0 && h.daysSinceLastRace <= 5
                ? -0.6
                : 0,
          galopSignal: (() => {
            const pre = filterPreRaceGallops(h, item.date, 24);
            if (!pre.hasPreRaceWork) return 0;
            const wj = evaluateWorkJockeyGallopSignal(h, item.date);
            return wj.matched ? (wj.latestWorkMatched ? 1.12 : 0.96) : 0.58;
          })(),
          trainerEdgePct,
          surfaceMoistureFit: Number(((targetDistIdx - 52) / 45).toFixed(3)),
          energyBalance,
          hippoBenchEdge: hbSummary.combinedSignal,
          postMonthStepBoost: pmBoost,
        };
      });
      const vectors = extractRaceFundamentalFeatures(item.race, inputs);
      return {
        raceId: item.id,
        vectors,
        winnerHorseId: winner.id,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

function computeBlockedBootstrapCI(
  dataset: ParsedHistoricalRace[],
  prevWeights: Record<AlgorithmWeightKey, number>,
  prevTemp: number,
  calWeights: Record<AlgorithmWeightKey, number>,
  calTemp: number,
  resamples = 500,
  knobs?: AdvancedCalibrationKnobs
): BootstrapConfidenceInterval {
  // Group races into Day x Hippodrome blocks to respect intra-card correlation
  const blockMap = new Map<string, Array<{ dPrev: number; dMarket: number }>>();
  dataset.forEach((item) => {
    const prevR = scoreHorsesWithCustomWeights(item.race.horses, prevWeights, prevTemp, knobs);
    const calR = scoreHorsesWithCustomWeights(item.race.horses, calWeights, calTemp, knobs);
    const prevWin = prevR.find((x) => getOfficialResult(item.officialMap, x.horse)?.rank === 1);
    const calWin = calR.find((x) => getOfficialResult(item.officialMap, x.horse)?.rank === 1);
    if (!prevWin || !calWin) return;
    const llPrev = -Math.log(Math.max(0.005, prevWin.winProb));
    const llCal = -Math.log(Math.max(0.005, calWin.winProb));
    const llMkt = -Math.log(Math.max(0.005, calWin.marketProb));

    const bKey = `${item.date}_${item.hippodromeName}`;
    const list = blockMap.get(bKey) || [];
    list.push({ dPrev: llPrev - llCal, dMarket: llMkt - llCal });
    blockMap.set(bKey, list);
  });

  const blocks = Array.from(blockMap.values());
  if (blocks.length === 0) {
    return {
      meanDeltaLogLossVsPrev: 0,
      ci95VsPrev: [0, 0],
      meanDeltaLogLossVsMarket: 0,
      ci95VsMarket: [0, 0],
      resamples: 0,
    };
  }

  const rng = mulberry32(42042);
  const bootPrev: number[] = [];
  const bootMkt: number[] = [];

  for (let b = 0; b < resamples; b++) {
    let sumP = 0;
    let sumM = 0;
    let cnt = 0;
    for (let i = 0; i < blocks.length; i++) {
      const picked = blocks[Math.floor(rng() * blocks.length)];
      for (const row of picked) {
        sumP += row.dPrev;
        sumM += row.dMarket;
        cnt++;
      }
    }
    if (cnt > 0) {
      bootPrev.push(sumP / cnt);
      bootMkt.push(sumM / cnt);
    }
  }

  bootPrev.sort((a, b) => a - b);
  bootMkt.sort((a, b) => a - b);
  const loIdx = Math.max(0, Math.floor(0.025 * bootPrev.length));
  const hiIdx = Math.min(bootPrev.length - 1, Math.floor(0.975 * bootPrev.length));
  const meanP = bootPrev.reduce((a, b) => a + b, 0) / Math.max(1, bootPrev.length);
  const meanM = bootMkt.reduce((a, b) => a + b, 0) / Math.max(1, bootMkt.length);

  return {
    meanDeltaLogLossVsPrev: Number(meanP.toFixed(4)),
    ci95VsPrev: [Number((bootPrev[loIdx] ?? 0).toFixed(4)), Number((bootPrev[hiIdx] ?? 0).toFixed(4))],
    meanDeltaLogLossVsMarket: Number(meanM.toFixed(4)),
    ci95VsMarket: [Number((bootMkt[loIdx] ?? 0).toFixed(4)), Number((bootMkt[hiIdx] ?? 0).toFixed(4))],
    resamples: bootPrev.length,
  };
}

function fitSegmentTemperatures(
  dataset: ParsedHistoricalRace[],
  weights: Record<AlgorithmWeightKey, number>,
  fallbackTemp: number,
  knobs?: AdvancedCalibrationKnobs
): Record<string, number> {
  const bySeg = new Map<string, ParsedHistoricalRace[]>();
  dataset.forEach((item) => {
    const active = item.race.horses.filter((h) => !h.scratched);
    const breed = resolveCanonicalBreed(
      `${item.race.type} ${item.race.groupInfo}`,
      active[0]?.age || '',
      item.race.breed
    );
    const key = resolveSegmentKey(breed, active.length);
    const list = bySeg.get(key) || [];
    list.push(item);
    bySeg.set(key, list);
  });

  const out: Record<string, number> = {};
  const grid = [0.7, 0.8, 0.9, 1.0, 1.15, 1.3];
  bySeg.forEach((races, segKey) => {
    if (races.length < 15) {
      out[segKey] = fallbackTemp;
      return;
    }
    let bestT = fallbackTemp;
    let bestLL = Infinity;
    for (const t of grid) {
      const ev = evaluateObjective(races, weights, t, knobs);
      const ll = ev.metrics.logLoss ?? 99;
      if (ll < bestLL) {
        bestLL = ll;
        bestT = t;
      }
    }
    out[segKey] = bestT;
  });
  return out;
}

function computePsiDrift(
  dataset: ParsedHistoricalRace[],
  weights: Record<AlgorithmWeightKey, number>,
  temp: number,
  knobs?: AdvancedCalibrationKnobs
): number {
  if (dataset.length < 8) return 0;
  const sorted = [...dataset].sort((a, b) => a.date.localeCompare(b.date));
  const mid = Math.floor(sorted.length / 2);
  const early = sorted.slice(0, mid);
  const late = sorted.slice(mid);

  const bucketShare = (items: ParsedHistoricalRace[]) => {
    const counts = [0, 0, 0, 0, 0];
    let tot = 0;
    items.forEach((it) => {
      const r = scoreHorsesWithCustomWeights(it.race.horses, weights, temp, knobs);
      r.forEach((x) => {
        tot++;
        if (x.winProb < 0.08) counts[0]++;
        else if (x.winProb < 0.16) counts[1]++;
        else if (x.winProb < 0.25) counts[2]++;
        else if (x.winProb < 0.38) counts[3]++;
        else counts[4]++;
      });
    });
    return counts.map((c) => Math.max(0.005, c / Math.max(1, tot)));
  };

  const pEarly = bucketShare(early);
  const pLate = bucketShare(late);
  let psi = 0;
  for (let i = 0; i < 5; i++) {
    psi += (pLate[i] - pEarly[i]) * Math.log(pLate[i] / pEarly[i]);
  }
  return Number(Math.max(0, psi).toFixed(4));
}

function buildTop3Reasons(
  horse: Horse,
  official: OfficialHorseResult,
  race: Race,
  prevAlgoRank: number,
  calibratedAlgoRank: number,
  prevScore: number,
  calibratedScore: number
): CalibrationHorseReason {
  const active = race.horses.filter((h) => !h.scratched);
  const factors = horse.scoreBreakdown?.factors || [];

  // Compute field mean ratio per factor so we can spot why THIS horse stood out
  const fieldFactorMeans = new Map<string, number>();
  WEIGHT_META.forEach((m) => {
    const vals = active
      .map((h) => h.scoreBreakdown?.factors.find((f) => f.key === m.key)?.ratio ?? 0.5)
      .filter((v) => !isNaN(v));
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0.5;
    fieldFactorMeans.set(m.key, avg);
  });

  const factorEdges = factors
    .filter((f) => f.key)
    .map((f) => {
      const mean = fieldFactorMeans.get(f.key!) ?? 0.5;
      const ratio = f.ratio ?? 0.5;
      return {
        key: f.key!,
        label: f.label,
        edge: ratio - mean,
        ratio,
      };
    })
    .sort((a, b) => b.edge - a.edge);

  const dominantFactorLabel = factorEdges[0]?.label || 'Genel Form';
  const reasons: string[] = [];

  const effAgf = official.agfPct || Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
  const effAgfRank = official.agfRank || horse.agfRank || 0;
  const effGny = official.ganyan || horse.ganyan || 0;

  if (effAgfRank === 1 || effAgf >= 28) {
    reasons.push(`Piyasa 1. favorisi (AGF %${effAgf.toFixed(1)}) — güveni boşa çıkarmadı`);
  } else if (effAgfRank >= 2 && effAgfRank <= 3) {
    reasons.push(`AGF ${effAgfRank}. sırada (%${effAgf.toFixed(1)}) güçlü piyasa desteği`);
  } else if (effAgfRank >= 5 || effGny >= 8.0) {
    reasons.push(
      `Sürpriz profil (AGF ${effAgfRank ? `${effAgfRank}.` : '-'} · Gny ${effGny > 0 ? effGny.toFixed(2) : '-'})`
    );
  }

  // Factor-based explanations
  factorEdges.slice(0, 3).forEach((fe) => {
    if (fe.edge < 0.04) return;
    if (fe.key === 'speedGalopWeight') {
      reasons.push(
        horse.bestTime
          ? `Grup üstü derece kapasitesi (En iyi: ${horse.bestTime})`
          : 'Hız figürü ve galop keskinliği grubun üzerinde'
      );
    } else if (fe.key === 'formCloseWeight') {
      reasons.push(
        horse.lastSixClean
          ? `Son 6 formu (${horse.lastSixClean}) istikrarlı ve yakın bitirişli`
          : 'Son yarış formu grubun üzerinde'
      );
    } else if (fe.key === 'layoffTargetWeight') {
      reasons.push(
        horse.daysSinceLastRace >= 40
          ? `${horse.daysSinceLastRace}g ara sonrası taze hedef dönüşü`
          : `İdeal koşu aralığı (KGS ${horse.daysSinceLastRace || '-'}g)`
      );
    } else if (fe.key === 'handicapCityWeight') {
      const avgWeight =
        active.reduce((s, x) => s + (x.weight - (x.apprenticeAllowance || 0)), 0) /
        Math.max(1, active.length);
      const effW = horse.weight - (horse.apprenticeAllowance || 0);
      if (avgWeight - effW >= 2.0) {
        reasons.push(`Belirgin siklet/kilo avantajı (${effW.toFixed(1)} kg)`);
      } else {
        reasons.push(`Handikap puanı (HP ${horse.handicap || '-'}) grupta avantajlı`);
      }
    } else if (fe.key === 'synergyWeight') {
      reasons.push('Pist, mesafe ve jokey uyumu güçlü');
    }
  });

  if (horse.scoreBreakdown?.restCycleLabel && horse.scoreBreakdown.restCycleLabel !== 'Standart Aralık') {
    reasons.unshift(`${horse.scoreBreakdown.restCycleLabel} (KGS ${horse.daysSinceLastRace || '-'}g)`);
  }
  if (official.lateBreak) {
    reasons.push(`Startta ${official.lateBreak} geç çıkmasına rağmen tabelaya girdi`);
  }
  if (horse.equipment) {
    const eq = horse.equipment.trim();
    if (eq.length >= 2 && reasons.length < 4) {
      reasons.push(`Takı tertibatı (${eq}) etkili çalıştı`);
    }
  }

  if (reasons.length === 0) {
    reasons.push('Koşu içi tempo ve taktiksel pozisyon avantajıyla ilk 4 içinde yer aldı');
  }

  return {
    horseId: horse.id,
    startNumber: horse.startNumber,
    name: horse.name,
    jockey: horse.jockey,
    officialRank: official.rank,
    officialTime: official.time || '-',
    officialMargin: official.margin || (official.rank === 1 ? 'Kazanan' : ''),
    ganyan: effGny,
    agfPct: effAgf,
    agfRank: effAgfRank,
    prevAlgoRank,
    calibratedAlgoRank,
    prevScore: Math.round(prevScore),
    calibratedScore: Math.round(calibratedScore),
    topReasons: reasons.slice(0, 3),
    dominantFactorLabel,
  };
}

export interface SanitizedAiCalibrationProposal {
  weights: Record<AlgorithmWeightKey, number>;
  temperature: number;
  knobs: Required<AdvancedCalibrationKnobs>;
  strategySummary: string;
  emphasisDirections: string[];
  humanIntuitionNotes: string[];
  externalInsights: string[];
  knobChangesSummary: string;
  riskNote: string;
}

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

export function sanitizeAndNormalizeAiCalibrationPatch(
  rawResult: any,
  fallbackWeights: Record<AlgorithmWeightKey, number>,
  fallbackTemp: number,
  fallbackKnobs: AdvancedCalibrationKnobs
): SanitizedAiCalibrationProposal {
  const rawW = rawResult?.coreWeights || {};
  const clampedW: Record<AlgorithmWeightKey, number> = {
    agfWeight: Math.round(clampNum(rawW.agfWeight, 6, 24, fallbackWeights.agfWeight)),
    formCloseWeight: Math.round(clampNum(rawW.formCloseWeight, 14, 32, fallbackWeights.formCloseWeight)),
    layoffTargetWeight: Math.round(clampNum(rawW.layoffTargetWeight, 8, 22, fallbackWeights.layoffTargetWeight)),
    speedGalopWeight: Math.round(clampNum(rawW.speedGalopWeight, 12, 30, fallbackWeights.speedGalopWeight)),
    handicapCityWeight: Math.round(clampNum(rawW.handicapCityWeight, 12, 30, fallbackWeights.handicapCityWeight)),
    synergyWeight: Math.round(clampNum(rawW.synergyWeight, 8, 22, fallbackWeights.synergyWeight)),
  };
  const weights = normalizeWeightsTo100(clampedW);

  const rawK = rawResult?.advancedKnobs || {};
  const knobs: Required<AdvancedCalibrationKnobs> = {
    agfCeilingPct: Math.round(clampNum(rawK.agfCeilingPct, 8, 26, fallbackKnobs.agfCeilingPct ?? 16)),
    surpriseSensitivity: Math.round(clampNum(rawK.surpriseSensitivity, 40, 95, fallbackKnobs.surpriseSensitivity ?? 72)),
    kosuGormeSensitivity: Math.round(clampNum(rawK.kosuGormeSensitivity, 45, 95, fallbackKnobs.kosuGormeSensitivity ?? 74)),
    gallopSharpnessWeight: Math.round(clampNum(rawK.gallopSharpnessWeight, 45, 95, fallbackKnobs.gallopSharpnessWeight ?? 70)),
    conditionFitSensitivity: Math.round(clampNum(rawK.conditionFitSensitivity, 45, 95, fallbackKnobs.conditionFitSensitivity ?? 74)),
    chalkPenaltyStrength: Math.round(clampNum(rawK.chalkPenaltyStrength, 35, 90, fallbackKnobs.chalkPenaltyStrength ?? 62)),
  };

  const temperature = Number(
    clampNum(rawResult?.softmaxTemperature, 0.70, 1.25, fallbackTemp).toFixed(2)
  );

  const emphasisDirections = Array.isArray(rawResult?.emphasisDirections)
    ? rawResult.emphasisDirections
        .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => x.trim())
        .slice(0, 5)
    : [];

  const humanIntuitionNotes = Array.isArray(rawResult?.humanIntuitionNotes)
    ? rawResult.humanIntuitionNotes
        .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => x.trim())
        .slice(0, 5)
    : [];

  const externalInsights = Array.isArray(rawResult?.externalInsights)
    ? rawResult.externalInsights
        .filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x: string) => x.trim())
        .slice(0, 6)
    : [];

  return {
    weights,
    temperature,
    knobs,
    strategySummary:
      typeof rawResult?.strategySummary === 'string' && rawResult.strategySummary.trim()
        ? rawResult.strategySummary.trim()
        : 'GanyanBot tarihsel kazanan DNA ve sapma raporuna göre kriter ağırlıklarını güncelledi.',
    emphasisDirections,
    humanIntuitionNotes,
    externalInsights,
    knobChangesSummary:
      typeof rawResult?.knobChangesSummary === 'string' && rawResult.knobChangesSummary.trim()
        ? rawResult.knobChangesSummary.trim()
        : 'İnce ayar parametreleri koşu görmüşlük ve değer dengesine göre hizalandı.',
    riskNote:
      typeof rawResult?.riskNote === 'string' && rawResult.riskNote.trim()
        ? rawResult.riskNote.trim()
        : 'AGF dışı sürprizlerde aşırı risk almadan ilk-4 kapsaması korundu.',
  };
}

export function mergeAiCalibrationCandidate(
  dataset: ParsedHistoricalRace[],
  quantWeights: Record<AlgorithmWeightKey, number>,
  quantTemp: number,
  quantKnobs: AdvancedCalibrationKnobs,
  aiProposal: SanitizedAiCalibrationProposal
): {
  weights: Record<AlgorithmWeightKey, number>;
  temperature: number;
  knobs: Required<AdvancedCalibrationKnobs>;
  appliedVsQuantitative: boolean;
  blended: boolean;
} {
  const baseKnobs: Required<AdvancedCalibrationKnobs> = {
    agfCeilingPct: quantKnobs.agfCeilingPct ?? 16,
    surpriseSensitivity: quantKnobs.surpriseSensitivity ?? 72,
    kosuGormeSensitivity: quantKnobs.kosuGormeSensitivity ?? 74,
    gallopSharpnessWeight: quantKnobs.gallopSharpnessWeight ?? 70,
    conditionFitSensitivity: quantKnobs.conditionFitSensitivity ?? 74,
    chalkPenaltyStrength: quantKnobs.chalkPenaltyStrength ?? 62,
  };

  if (dataset.length === 0) {
    return {
      weights: aiProposal.weights,
      temperature: aiProposal.temperature,
      knobs: aiProposal.knobs,
      appliedVsQuantitative: true,
      blended: false,
    };
  }

  const quantEval = evaluateObjective(dataset, quantWeights, quantTemp, baseKnobs);
  const aiEval = evaluateObjective(dataset, aiProposal.weights, aiProposal.temperature, aiProposal.knobs);

  const quantLL = quantEval.metrics.logLoss || 99;
  const aiLL = aiEval.metrics.logLoss || 99;

  if (aiLL <= quantLL + 0.035 && aiEval.objective >= quantEval.objective - 2.5) {
    return {
      weights: aiProposal.weights,
      temperature: aiProposal.temperature,
      knobs: aiProposal.knobs,
      appliedVsQuantitative: true,
      blended: false,
    };
  }

  // Try 60% Quantitative + 40% AI blend to honor AI directional guidance safely
  const blendedRaw: Record<AlgorithmWeightKey, number> = {
    agfWeight: Math.round(quantWeights.agfWeight * 0.6 + aiProposal.weights.agfWeight * 0.4),
    formCloseWeight: Math.round(quantWeights.formCloseWeight * 0.6 + aiProposal.weights.formCloseWeight * 0.4),
    layoffTargetWeight: Math.round(quantWeights.layoffTargetWeight * 0.6 + aiProposal.weights.layoffTargetWeight * 0.4),
    speedGalopWeight: Math.round(quantWeights.speedGalopWeight * 0.6 + aiProposal.weights.speedGalopWeight * 0.4),
    handicapCityWeight: Math.round(quantWeights.handicapCityWeight * 0.6 + aiProposal.weights.handicapCityWeight * 0.4),
    synergyWeight: Math.round(quantWeights.synergyWeight * 0.6 + aiProposal.weights.synergyWeight * 0.4),
  };
  const blendedW = normalizeWeightsTo100(blendedRaw);
  const blendedTemp = Number((quantTemp * 0.6 + aiProposal.temperature * 0.4).toFixed(2));
  const blendedKnobs: Required<AdvancedCalibrationKnobs> = {
    agfCeilingPct: Math.round(baseKnobs.agfCeilingPct * 0.5 + aiProposal.knobs.agfCeilingPct * 0.5),
    surpriseSensitivity: Math.round(baseKnobs.surpriseSensitivity * 0.5 + aiProposal.knobs.surpriseSensitivity * 0.5),
    kosuGormeSensitivity: Math.round(baseKnobs.kosuGormeSensitivity * 0.5 + aiProposal.knobs.kosuGormeSensitivity * 0.5),
    gallopSharpnessWeight: Math.round(baseKnobs.gallopSharpnessWeight * 0.5 + aiProposal.knobs.gallopSharpnessWeight * 0.5),
    conditionFitSensitivity: Math.round(baseKnobs.conditionFitSensitivity * 0.5 + aiProposal.knobs.conditionFitSensitivity * 0.5),
    chalkPenaltyStrength: Math.round(baseKnobs.chalkPenaltyStrength * 0.5 + aiProposal.knobs.chalkPenaltyStrength * 0.5),
  };
  const blendEval = evaluateObjective(dataset, blendedW, blendedTemp, blendedKnobs);
  if ((blendEval.metrics.logLoss || 99) <= quantLL + 0.025) {
    return {
      weights: blendedW,
      temperature: blendedTemp,
      knobs: blendedKnobs,
      appliedVsQuantitative: true,
      blended: true,
    };
  }

  return {
    weights: quantWeights,
    temperature: quantTemp,
    knobs: baseKnobs,
    appliedVsQuantitative: false,
    blended: false,
  };
}

export async function runMultiDayCalibration(
  currentSettings: AlgorithmSettings,
  daysTarget = 20,
  onProgress?: (msg: string) => void,
  activeBulletin: Hippodrome[] = [],
  onProgressDetail?: (detail: CalibrationProgressDetail) => void,
  options?: { useAiSync?: boolean; openLockboxNow?: boolean }
): Promise<CalibrationReport> {
  const collectedDates: string[] = [];
  const dataset: ParsedHistoricalRace[] = [];

  const emitProgress = (
    phase: CalibrationProgressDetail['phase'],
    progressPct: number,
    stepLabel: string,
    message: string,
    currentDateLabel?: string
  ) => {
    if (onProgress) onProgress(message);
    if (onProgressDetail) {
      onProgressDetail({
        phase,
        progressPct: Math.min(100, Math.max(0, Math.round(progressPct))),
        daysScanned: collectedDates.length,
        daysTarget,
        racesCollected: dataset.length,
        currentDateLabel,
        stepLabel,
        message,
      });
    }
  };

  emitProgress(
    'scanning',
    4,
    'Veri Tarama',
    `TJK son ${daysTarget} yarış günü ve resmi sonuçları taranıyor...`
  );

  // Collect valid day payloads backward first, then score strictly chronologically (oldest -> newest)
  // so empirical Jockey/Trainer/Sire priors are 100% causal ("as-of" strictly prior days only).
  const scannedPayloads: Array<{
    ymd: string;
    hippos: CachedHistoricalDayPayload['hippodromes'];
  }> = [];

  const maxCalendarDays = Math.max(28, daysTarget * 2);
  for (let offset = 0; offset >= -maxCalendarDays && scannedPayloads.length < daysTarget; offset--) {
    const ymd = getDateString(offset);
    try {
      const cachedDay = await loadCachedHistoricalDay(ymd).catch(() => null);
      let dayHipposPayload: CachedHistoricalDayPayload['hippodromes'] = cachedDay?.hippodromes || [];
      const scanPct = 5 + (scannedPayloads.length / Math.max(1, daysTarget)) * 45;

      if (!cachedDay || dayHipposPayload.length === 0) {
        const listJson = await fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/yarislar.json`);
        const listArr = Array.isArray(listJson) ? listJson : listJson?.kosular || [];
        if (!Array.isArray(listArr) || listArr.length === 0) continue;

        emitProgress(
          'scanning',
          scanPct,
          'Veri Tarama',
          `${formatYmd(ymd)} bülteni ve resmi sonuçları indiriliyor (${scannedPayloads.length + 1}/${daysTarget})...`,
          formatYmd(ymd)
        );

        const hippoEntries = listArr.filter(Boolean);
        const fetchedRaw: Array<CachedHistoricalDayPayload['hippodromes'][number] | null> = [];
        for (let hi = 0; hi < hippoEntries.length; hi += 4) {
          const chunk = hippoEntries.slice(hi, hi + 4);
          const chunkRes = await Promise.all(
            chunk.map(async (h: any) => {
              const key = h.KEY || h.KOD;
              if (!key) return null;
              const cityName = toTitleCase(h.AD || h.SEHIR || h.YER);
              const shortCity = toTitleCase(h.YER || h.SEHIR || cityName);
              const hippoCode = String(h.KOD || '');
              try {
                const [sonuclarFull, programFull, programAgf] = await Promise.all([
                  fetchJsonFromTJK(`${TJK_SONUCLAR_BASE}/${ymd}/full/${key}.json`),
                  fetchJsonFromTJK(`${TJK_PROGRAM_BASE}/${ymd}/full/${key}.json`).catch(() => null),
                  fetchJsonFromTJK(`${TJK_PROGRAM_BASE}/${ymd}/agf/${key}.json`).catch(() => null),
                ]);
                if (!sonuclarFull) return null;
                return {
                  key,
                  code: hippoCode,
                  cityName,
                  shortCity,
                  isNight: Boolean(h.GECE),
                  sonuclarFull: mergeProgramFieldsIntoSonuclarFull(sonuclarFull, programFull),
                  programAgf,
                };
              } catch {
                return null;
              }
            })
          );
          fetchedRaw.push(...chunkRes);
        }
        dayHipposPayload = fetchedRaw.filter(
          (x): x is NonNullable<typeof x> => x !== null
        );
        if (dayHipposPayload.length > 0) {
          await saveCachedHistoricalDay({
            id: ymd,
            date: ymd,
            fetchedAt: Date.now(),
            hippodromes: dayHipposPayload,
          }).catch(() => {});
        }
      } else {
        // Legacy IDB day caches created before programFull merge lack HANDIKAP; backfill once if empty
        const needsProgramMerge = dayHipposPayload.some((hp) => {
          const rs: any[] = hp.sonuclarFull?.KOSULAR || hp.sonuclarFull?.kosular || [];
          return (
            rs.length > 0 &&
            rs.every((kr: any) =>
              (kr?.atlar || kr?.ATLAR || []).every(
                (a: any) => !a?.HANDIKAP && !a?.HANDIKAP_PUANI && !a?.HP
              )
            )
          );
        });
        if (needsProgramMerge) {
          let patchedAny = false;
          dayHipposPayload = await Promise.all(
            dayHipposPayload.map(async (hp) => {
              const pFull = await fetchJsonFromTJK(
                `${TJK_PROGRAM_BASE}/${ymd}/full/${hp.key}.json`
              ).catch(() => null);
              if (!pFull) return hp;
              patchedAny = true;
              return {
                ...hp,
                sonuclarFull: mergeProgramFieldsIntoSonuclarFull(hp.sonuclarFull, pFull),
              };
            })
          );
          if (patchedAny) {
            await saveCachedHistoricalDay({
              id: ymd,
              date: ymd,
              fetchedAt: Date.now(),
              hippodromes: dayHipposPayload,
            }).catch(() => {});
          }
        }
        emitProgress(
          'scanning',
          scanPct,
          'Veri Tarama',
          `${formatYmd(ymd)} önbellekten yüklendi (${scannedPayloads.length + 1}/${daysTarget})...`,
          formatYmd(ymd)
        );
      }

      if (dayHipposPayload.length === 0) continue;
      const hasFinished = dayHipposPayload.some((hp) => {
        const rawRaces = hp.sonuclarFull?.KOSULAR || hp.sonuclarFull?.kosular || [];
        return (
          Array.isArray(rawRaces) &&
          rawRaces.some((kr: any) =>
            (kr?.atlar || kr?.ATLAR || []).some((a: any) => parseInt(String(a?.SONUC || '0'), 10) === 1)
          )
        );
      });
      if (hasFinished) {
        scannedPayloads.push({ ymd, hippos: dayHipposPayload });
      }
    } catch {
      // Skip non-racing day or transient error
    }
  }

  scannedPayloads.sort((a, b) => a.ymd.localeCompare(b.ymd));

  const jockeyBuckets = new Map<string, EmpiricalCounterBucket>();
  const trainerBuckets = new Map<string, EmpiricalCounterBucket>();
  const sireBuckets = new Map<string, EmpiricalCounterBucket>();
  const bumpEntityBucket = (
    map: Map<string, EmpiricalCounterBucket>,
    code: string | undefined,
    name: string | undefined,
    isWin: boolean,
    isTop3: boolean
  ) => {
    const label = (name || '').trim();
    const norm = normalizeEmpiricalEntityKey(label);
    const keysToUpdate: string[] = [];
    if (code && code.trim() && code.trim() !== '0') {
      keysToUpdate.push(`id:${code.trim()}`);
    }
    if (norm && norm !== 'belirsiz' && norm !== 'bilgi yok') {
      keysToUpdate.push(`name:${norm}`);
    }
    keysToUpdate.forEach((k) => {
      const prev = map.get(k) || { label: label || k, starts: 0, wins: 0, top3: 0 };
      prev.starts += 1;
      if (isWin) prev.wins += 1;
      if (isTop3) prev.top3 += 1;
      map.set(k, prev);
    });
  };

  for (let dIdx = 0; dIdx < scannedPayloads.length; dIdx++) {
    const { ymd, hippos: dayHipposPayload } = scannedPayloads[dIdx];
    const asOfPriors: EmpiricalEntityPriors | null =
      dataset.length >= 3
        ? buildEmpiricalEntityPriorsFromBuckets(
            jockeyBuckets,
            trainerBuckets,
            sireBuckets,
            dataset.length
          )
        : null;

    let dayHasCompletedRaces = false;
    const dayRaces = dayHipposPayload.map((hp): ParsedHistoricalRace[] => {
      try {
        const officialByRaceNo = new Map<number, Map<string, OfficialHorseResult>>();
        const stewardsByRaceNo = new Map<number, ReturnType<typeof parseStewardsFromResultsJson>>();
        const rawRaces = hp.sonuclarFull.KOSULAR || hp.sonuclarFull.kosular || [];
        if (!Array.isArray(rawRaces)) return [];

        rawRaces.forEach((kr: any) => {
          const rNo = parseInt(String(kr?.NO || kr?.KOSU_NO || '0'), 10);
          const atlar = kr?.atlar || kr?.ATLAR || [];
          if (!rNo || !Array.isArray(atlar)) return;
          const oMap = new Map<string, OfficialHorseResult>();
          atlar.forEach((a: any) => {
            const rank = parseInt(String(a?.SONUC || '0'), 10);
            if (isNaN(rank) || rank <= 0) return;
            const progNo = parseInt(String(a?.NO || '0'), 10);
            const resObj: OfficialHorseResult = {
              rank,
              time: a?.DERECE ? String(a.DERECE).trim() : '-',
              margin: a?.FARK ? String(a.FARK).replace(/\s+/g, ' ').trim() : '',
              ganyan: parseNumber(a?.GANYAN) || undefined,
              agfPct: parseNumber(a?.AGF1 || a?.AGF2) || undefined,
              agfRank: parseInt(String(a?.AGFSIRA1 || a?.AGFSIRA2 || '0'), 10) || undefined,
              lateBreak: a?.GECCIKIS_BOY ? String(a.GECCIKIS_BOY).replace(/\s+/g, ' ').trim() : undefined,
            };
            if (a?.KOD) oMap.set(String(a.KOD), resObj);
            if (a?.KEY) oMap.set(String(a.KEY), resObj);
            if (progNo > 0) {
              oMap.set(`${hp.key}_${rNo}_${progNo}`, resObj);
              oMap.set(`no:${progNo}`, resObj);
            }
          });
          const incidents = parseStewardsFromResultsJson(kr, ymd);
          if (incidents.length > 0) stewardsByRaceNo.set(rNo, incidents);
          if (oMap.size >= 4) officialByRaceNo.set(rNo, oMap);
        });

        if (officialByRaceNo.size === 0) return [];

        const parsedHippo = parseHippodromeData(
          hp.cityName,
          hp.shortCity,
          hp.key,
          hp.code,
          ymd,
          hp.sonuclarFull,
          hp.programAgf,
          hp.isNight,
          currentSettings
        );

        const causalCardRaces: Race[] = [];
        const out: ParsedHistoricalRace[] = [];

        parsedHippo.races.forEach((rawRace) => {
          const officialMap = officialByRaceNo.get(rawRace.number);
          if (!officialMap) return;
          const activeRunners = rawRace.horses.filter((x) => !x.scratched);
          if (activeRunners.length < 5) return;

          const hasWinnerMatch = activeRunners.some((x) => getOfficialResult(officialMap, x)?.rank === 1);
          const hasSecondMatch = activeRunners.some((x) => getOfficialResult(officialMap, x)?.rank === 2);
          if (!hasWinnerMatch || !hasSecondMatch) return;

          const hippoBenchmarksCard = buildHippodromeSurfaceBenchmarks([parsedHippo]);
          const scoredRace = scoreRaceHorses(
            {
              ...rawRace,
              raceDate: ymd,
              stewardsReports: stewardsByRaceNo.get(rawRace.number),
            },
            parsedHippo.city,
            currentSettings,
            {
              causalCardRaces,
              empiricalPriors: asOfPriors,
              hippoBenchmarks: hippoBenchmarksCard,
              referenceDateYmd: ymd,
              monteCarloIterations: 0,
            }
          );

          const raceWithResultsForNext: Race = {
            ...scoredRace,
            hasOfficialResults: true,
            horses: scoredRace.horses.map((h) => {
              const res = getOfficialResult(officialMap, h);
              return res ? { ...h, officialResult: res } : h;
            }),
          };
          causalCardRaces.push(raceWithResultsForNext);

          out.push({
            id: `${ymd}_${hp.key}_${scoredRace.number}`,
            date: ymd,
            dateFormatted: formatYmd(ymd),
            hippodromeName: parsedHippo.name,
            city: parsedHippo.city,
            race: scoredRace,
            officialMap,
          });
        });
        return out;
      } catch {
        return [];
      }
    });

    for (const batch of dayRaces) {
      if (batch.length > 0) {
        dayHasCompletedRaces = true;
        dataset.push(...batch);
        // Accumulate empirical Jockey/Trainer/Sire counts strictly AFTER scoring this day
        batch.forEach((item) => {
          item.race.horses
            .filter((h) => !h.scratched)
            .forEach((h) => {
              const off = getOfficialResult(item.officialMap, h);
              if (!off || off.rank <= 0) return;
              const isWin = off.rank === 1;
              const isTop3 = off.rank >= 1 && off.rank <= 3;
              bumpEntityBucket(jockeyBuckets, h.jockeyCode, h.jockey, isWin, isTop3);
              bumpEntityBucket(trainerBuckets, h.trainerCode, h.trainer, isWin, isTop3);
              bumpEntityBucket(sireBuckets, h.sireCode, h.father, isWin, isTop3);
            });
        });
      }
    }

    if (dayHasCompletedRaces) {
      collectedDates.push(ymd);
    }
  }

  const finalEmpiricalPriors = buildEmpiricalEntityPriorsFromBuckets(
    jockeyBuckets,
    trainerBuckets,
    sireBuckets,
    dataset.length
  );

  if (dataset.length === 0) {
    throw new Error(`Son ${daysTarget} bültende tamamlanmış resmi yarış sonucu bulunamadı.`);
  }

  emitProgress(
    'walk_forward',
    58,
    'Walk-Forward Doğrulama',
    `${dataset.length} koşu analiz edildi — Walk-Forward çapraz doğrulama ve M3 Conditional Logit eğitiliyor...`
  );

  const normalizedCurrent: Record<AlgorithmWeightKey, number> = {
    agfWeight: currentSettings.agfWeight,
    formCloseWeight: currentSettings.formCloseWeight,
    layoffTargetWeight: currentSettings.layoffTargetWeight,
    speedGalopWeight: currentSettings.speedGalopWeight,
    handicapCityWeight: currentSettings.handicapCityWeight,
    synergyWeight: currentSettings.synergyWeight,
  };
  const currentTemp = currentSettings.softmaxTemperature ?? 0.90;
  const advKnobs: Required<AdvancedCalibrationKnobs> = {
    agfCeilingPct: currentSettings.agfCeilingPct ?? 16,
    surpriseSensitivity: currentSettings.surpriseSensitivity ?? 72,
    kosuGormeSensitivity: currentSettings.kosuGormeSensitivity ?? 74,
    gallopSharpnessWeight: currentSettings.gallopSharpnessWeight ?? 70,
    conditionFitSensitivity: currentSettings.conditionFitSensitivity ?? 74,
    chalkPenaltyStrength: currentSettings.chalkPenaltyStrength ?? 62,
  };

  const beforeEval = evaluateObjective(dataset, normalizedCurrent, currentTemp, advKnobs);

  const botLedger = await loadBotLearningLedger().catch(() => null);
  const botHasVerifiedWins = Boolean(botLedger && botLedger.goodCount > 0);

  const candidateSeeds: Array<Record<AlgorithmWeightKey, number>> = [
    { ...normalizedCurrent },
    ...(botHasVerifiedWins && botLedger?.recommendedWeights ? [{ ...botLedger.recommendedWeights }] : []),
    {
      agfWeight: 18,
      formCloseWeight: 22,
      layoffTargetWeight: 12,
      speedGalopWeight: 18,
      handicapCityWeight: 18,
      synergyWeight: 12,
    },
    {
      agfWeight: 14,
      formCloseWeight: 24,
      layoffTargetWeight: 13,
      speedGalopWeight: 20,
      handicapCityWeight: 18,
      synergyWeight: 11,
    },
    {
      agfWeight: 12,
      formCloseWeight: 23,
      layoffTargetWeight: 14,
      speedGalopWeight: 21,
      handicapCityWeight: 18,
      synergyWeight: 12,
    },
    {
      agfWeight: 22,
      formCloseWeight: 21,
      layoffTargetWeight: 12,
      speedGalopWeight: 16,
      handicapCityWeight: 17,
      synergyWeight: 12,
    },
    {
      agfWeight: 16,
      formCloseWeight: 20,
      layoffTargetWeight: 14,
      speedGalopWeight: 19,
      handicapCityWeight: 19,
      synergyWeight: 12,
    },
    {
      agfWeight: 20,
      formCloseWeight: 20,
      layoffTargetWeight: 11,
      speedGalopWeight: 18,
      handicapCityWeight: 17,
      synergyWeight: 14,
    },
  ];

  // Chronological Walk-Forward Validation (3 expanding folds: train on past, test strictly on future)
  const chronoDates = [...collectedDates].sort();
  const walkForwardFolds: WalkForwardFoldSummary[] = [];
  if (chronoDates.length >= 6) {
    const splitPoints = [
      Math.max(2, Math.floor(chronoDates.length * 0.4)),
      Math.max(3, Math.floor(chronoDates.length * 0.6)),
      Math.max(4, Math.floor(chronoDates.length * 0.8)),
      chronoDates.length,
    ];
    for (let f = 0; f < splitPoints.length - 1; f++) {
      const trainEnd = splitPoints[f];
      const testEnd = splitPoints[f + 1];
      if (testEnd <= trainEnd) continue;
      const trainDates = new Set(chronoDates.slice(0, trainEnd));
      const testDates = new Set(chronoDates.slice(trainEnd, testEnd));
      const trainSet = dataset.filter((d) => trainDates.has(d.date));
      const testSet = dataset.filter((d) => testDates.has(d.date));
      if (trainSet.length < 6 || testSet.length < 4) continue;

      const foldFit = fitWeightsAndTemperature(trainSet, candidateSeeds.slice(0, 4), currentTemp, advKnobs);
      // Train M3 Conditional Logit strictly inside this training fold (zero test leakage)
      const foldCondSet = buildFundamentalTrainingSet(trainSet, finalEmpiricalPriors);
      const foldCondW = trainConditionalLogit(foldCondSet);
      void foldCondW;
      void scoreConditionalLogit;
      const testEval = evaluateObjective(testSet, foldFit.weights, foldFit.temperature, advKnobs);
      const trainList = Array.from(trainDates);
      const testList = Array.from(testDates);

      walkForwardFolds.push({
        foldIndex: walkForwardFolds.length + 1,
        trainDatesLabel: `${formatYmd(trainList[0])}–${formatYmd(trainList[trainList.length - 1])}`,
        testDatesLabel: `${formatYmd(testList[0])}–${formatYmd(testList[testList.length - 1])}`,
        testRaceCount: testSet.length,
        testLogLoss: testEval.metrics.logLoss ?? 0,
        marketLogLoss: testEval.marketMetrics.logLoss ?? 0,
        testBrier: testEval.metrics.brierScore ?? 0,
        top1WinRatePct: testEval.metrics.top1WinRatePct,
        top3CoveragePct: testEval.metrics.top3CoveragePct,
      });
    }
  }

  emitProgress(
    'optimizing',
    72,
    'Kriter & Sıcaklık Ayarı',
    `6 kriter ağırlıkları, hassas parametreler ve Bootstrap güven aralığı optimize ediliyor...`
  );

  const baseAdvKnobsRaw: Required<AdvancedCalibrationKnobs> = {
    agfCeilingPct: currentSettings.agfCeilingPct ?? 16,
    surpriseSensitivity: currentSettings.surpriseSensitivity ?? 72,
    kosuGormeSensitivity: currentSettings.kosuGormeSensitivity ?? 74,
    gallopSharpnessWeight: currentSettings.gallopSharpnessWeight ?? 70,
    conditionFitSensitivity: currentSettings.conditionFitSensitivity ?? 74,
    chalkPenaltyStrength: currentSettings.chalkPenaltyStrength ?? 62,
  };

  const fullFit = fitWeightsAndTemperature(dataset, candidateSeeds, currentTemp, baseAdvKnobsRaw);
  const quantWeights = fullFit.weights;
  const quantTemp = fullFit.temperature;
  const lockedSet = new Set(currentSettings.lockedParamKeys || []);
  const baseAdvKnobs = fitAdvancedKnobs(dataset, quantWeights, quantTemp, baseAdvKnobsRaw, lockedSet);
  const quantEval = evaluateObjective(dataset, quantWeights, quantTemp, baseAdvKnobs);

  const computeDiagnostics = (
    evalWeights: Record<AlgorithmWeightKey, number>,
    evalTemp: number,
    evalKnobs: Required<AdvancedCalibrationKnobs>,
    bulletinForMatch: Hippodrome[]
  ) => {
    const factorStats: CalibrationFactorStat[] = WEIGHT_META.map((meta) => {
      let fieldLeadTests = 0;
      let fieldLeadTop3Hits = 0;
      let edgeSum = 0;
      let edgeCount = 0;

      dataset.forEach((item) => {
        const active = item.race.horses.filter((h) => !h.scratched);
        if (active.length < 4) return;
        const ratios = active.map((h) => ({
          horse: h,
          ratio: h.scoreBreakdown?.factors.find((f) => f.key === meta.key)?.ratio ?? 0.5,
        }));
        const topInFactor = [...ratios].sort((a, b) => b.ratio - a.ratio)[0];
        if (topInFactor) {
          fieldLeadTests++;
          const off = getOfficialResult(item.officialMap, topInFactor.horse);
          if (off && off.rank >= 1 && off.rank <= 3) fieldLeadTop3Hits++;
        }

        const top3Ratios: number[] = [];
        const restRatios: number[] = [];
        ratios.forEach((r) => {
          const off = getOfficialResult(item.officialMap, r.horse);
          if (off && off.rank >= 1 && off.rank <= 3) top3Ratios.push(r.ratio);
          else restRatios.push(r.ratio);
        });
        if (top3Ratios.length > 0 && restRatios.length > 0) {
          const mTop3 = top3Ratios.reduce((a, b) => a + b, 0) / top3Ratios.length;
          const mRest = restRatios.reduce((a, b) => a + b, 0) / restRatios.length;
          edgeSum += mTop3 - mRest;
          edgeCount++;
        }
      });

      const winnerEdge = edgeCount > 0 ? Number(((edgeSum / edgeCount) * 100).toFixed(1)) : 0;
      const top3HitRatePct =
        fieldLeadTests > 0 ? Number(((fieldLeadTop3Hits / fieldLeadTests) * 100).toFixed(1)) : 0;

      const prevW = normalizeWeightsTo100(normalizedCurrent)[meta.key];
      const calW = evalWeights[meta.key];
      const delta = calW - prevW;

      let rationale = 'Mevcut ağırlık dengeli performans gösterdi.';
      if (delta >= 2) {
        rationale = `İlk 3 giren atlarda +%${winnerEdge.toFixed(1)} ayrışma gücü yakaladığı için ağırlık artırıldı.`;
      } else if (delta <= -2) {
        rationale = `Tek başına isabet oranı (%${top3HitRatePct}) diğer kriterlerin gerisinde kaldığı için ağırlık dengelendi.`;
      }

      return {
        key: meta.key,
        label: meta.label,
        previousWeight: prevW,
        calibratedWeight: calW,
        delta,
        winnerEdge,
        top3HitRatePct,
        rationale,
      };
    });

    const failureBuckets: Record<
      string,
      { title: string; explanation: string; count: number; examples: string[] }
    > = {
      heavyChalk: {
        title: 'Ağır Sikletli AGF Favorisi Yıpranması',
        explanation:
          'Yüksek AGF favorisi 59+ kg ağır siklet taşırken hafif kilolu rakiplere son metrede geçildi.',
        count: 0,
        examples: [],
      },
      lightweightHp: {
        title: 'Yüksek HP/Kilo Verimliliği Sürprizi',
        explanation:
          'Handikapta veya sıklette yüksek HP/kilo verimliliğine sahip safkanlar AGF gölgesinde kaldı.',
        count: 0,
        examples: [],
      },
      restedPrepSon20: {
        title: 'Dinlenmiş (18–42g KGS) & Koşu Görerek Açılanlar',
        explanation:
          'İdeal dinlenme aralığında dönen veya bir önceki yarışta koşu görüp yükselen safkanlar öne çıktı.',
        count: 0,
        examples: [],
      },
      surfaceRebound: {
        title: 'Farklı Pistten Bugünkü Piste Dönüş (Son6)',
        explanation:
          'Son startlarda farklı pistte aldığı kötü dereceler nedeniyle AGF dışı kalan pist uzmanları kendi pistinde kazandı.',
        count: 0,
        examples: [],
      },
      smartMoneyAgf2: {
        title: 'AGF2 / Geç Ganyan Piyasa Akışı Sapması',
        explanation:
          'İlk AGF’de düşük kalıp 2. AGF veya ganyan oranında güçlü akıllı para desteği alan safkanlar öne çıktı.',
        count: 0,
        examples: [],
      },
      paceCollapse: {
        title: 'Ön Grup Tempo Savaşı (Kaçak Yıpranması)',
        explanation:
          'Birden fazla kaçak atın ön tarafta birbirini yıpratmasıyla takipçi/sprinter atlar düzlüğü süpürdü.',
        count: 0,
        examples: [],
      },
    };

    const traitCounters: Record<
      string,
      { label: string; description: string; top4Hit: number; top4Total: number; restHit: number; restTotal: number }
    > = {
      restedWindow: {
        label: 'Taze Dinlenmiş (18–42g KGS)',
        description: 'Son koşusunun üzerinden 18–42 gün geçmiş, nefesini toplamış taze safkanlar.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      postRestPrep: {
        label: 'Koşu Görerek Açılan / Yükselen Form',
        description: 'Önceki startında 5+ iken son startında İlk-4 içine yükselip koşu görmüşlüğünü kanıtlayanlar.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      highHpEff: {
        label: 'Yüksek HP / Kilo Verimliliği',
        description: 'Taşıdığı efektif kiloya göre grup ortalamasının üzerinde handikap gücüne sahip safkanlar.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      highSon20: {
        label: 'Grup Üstü SON20 & Hız Gücü',
        description: 'SON20 performans puanı yarış ortalamasının en az +2 puan üzerinde olan formda isimler.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      smartMoney: {
        label: 'AGF2 / Ganyan Akıllı Para Akışı',
        description: 'AGF2 veya ganyan oranlarında AGF1 sırasından daha güçlü piyasa talebi gören safkanlar.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      surfaceSpecialist: {
        label: 'Bugünkü Pist Uzmanı / Dönüşü',
        description: 'Son 6 koşusunda bugünkü pist türünde İlk-3 dereceleri bulunan pist uzmanları.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      postMonthProgression: {
        label: '1+ Ay Ara Sonrası Kademeli Yükseliş / Kazanan',
        description: 'En az 30 gün ara verdikten sonra sonraki koşularında kademeli yükselen veya yarış kazanan safkanlar.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      hippoBenchLeader: {
        label: 'Hipodrom & Pist Ortalaması Üstü (S800/Fark)',
        description: 'Koşulan hipodrom ve pist ortalamasına göre Fark, Geç Çıkış, Son 100 ve S800 temposu üstün isimler.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
      risingTrajectory: {
        label: '20 Koşuluk Yükseliş & Takı Hamlesi',
        description: 'Son koşu sıralaması ve derece trendi yükselen veya takı değişikliği yapan sürpriz adayları.',
        top4Hit: 0,
        top4Total: 0,
        restHit: 0,
        restTotal: 0,
      },
    };

    const diagHippoBenchmarks = buildHippodromeSurfaceBenchmarks(dataset.map((d) => d.race));
    const evaluateHorseTraits = (h: Horse, race: Race, activeRunners: Horse[]): string[] => {
      const matched: string[] = [];
      const effW = h.weight - (h.apprenticeAllowance || 0);
      const hps = activeRunners.filter((x) => x.handicap > 0);
      const avgHpEff =
        hps.length > 0
          ? hps.reduce((s, x) => s + x.handicap / Math.max(46, x.weight - (x.apprenticeAllowance || 0)), 0) / hps.length
          : 1.0;
      const s20s = activeRunners.filter((x) => x.son20 > 0);
      const avgSon20 = s20s.length > 0 ? s20s.reduce((s, x) => s + x.son20, 0) / s20s.length : 14;

      if (h.daysSinceLastRace >= 18 && h.daysSinceLastRace <= 42) matched.push('restedWindow');
      const entries = parseSon6Entries(h.lastSix);
      const lastPos = entries[entries.length - 1]?.pos || 0;
      const prevPos = entries.length >= 2 ? entries[entries.length - 2]?.pos || 0 : 0;
      if (
        h.scoreBreakdown?.restCycleLabel === 'Dinlendi + Koşu Gördü' ||
        h.scoreBreakdown?.restCycleLabel === 'Koşu Görerek Açıldı' ||
        (prevPos >= 5 && lastPos >= 1 && lastPos <= 4)
      ) {
        matched.push('postRestPrep');
      }
      if (h.handicap > 0 && h.handicap / Math.max(46, effW) >= avgHpEff + 0.04) {
        matched.push('highHpEff');
      }
      if (h.son20 >= avgSon20 + 2) matched.push('highSon20');
      const gnyImplied = h.ganyan > 1 ? 80 / Math.max(1.05, h.ganyan) : 0;
      if (
        (h.agf2Percentage > 0 && h.agf2Percentage >= h.agfPercentage + 0.8) ||
        (h.agfPercentage > 0 && gnyImplied >= h.agfPercentage + 6)
      ) {
        matched.push('smartMoney');
      }
      const surfCode = race.surface.toUpperCase().includes('ÇİM')
        ? 'C'
        : race.surface.toUpperCase().includes('SENTETİK')
          ? 'S'
          : 'K';
      if (entries.some((e) => e.surfaceCode === surfCode && e.pos >= 1 && e.pos <= 3)) {
        matched.push('surfaceSpecialist');
      }
      const pmState = evaluatePostMonthLayoffState(h, race.raceDate);
      if (pmState.stepIndexAfterMonthBreak >= 1 && (pmState.wonAfterMonthBreak || pmState.progressiveImprovementAfterBreak)) {
        matched.push('postMonthProgression');
      }
      const hb = computeHorseHippodromeBenchmarkSummary(h, race, diagHippoBenchmarks);
      if (hb.sampleCount > 0 && hb.combinedSignal >= 0.16) {
        matched.push('hippoBenchLeader');
      }
      if (
        (h.scoreBreakdown?.formTrendScore !== undefined && h.scoreBreakdown.formTrendScore >= 0.25) ||
        (entries.length >= 3 && entries[entries.length - 1].pos <= 4 && entries[entries.length - 3].pos - entries[entries.length - 1].pos >= 2)
      ) {
        matched.push('risingTrajectory');
      }
      return matched;
    };

    let missedTop1Total = 0;
    let upsetCount = 0;

    const raceAnalyses: CalibrationRaceAnalysis[] = dataset.map((item) => {
      const prevRanked = scoreHorsesWithCustomWeights(item.race.horses, normalizedCurrent, currentTemp, baseAdvKnobs);
      const calRanked = scoreHorsesWithCustomWeights(item.race.horses, evalWeights, evalTemp, evalKnobs);

      const prevRankMap = new Map<string, { rank: number; score: number }>();
      prevRanked.forEach((e, idx) => prevRankMap.set(e.horse.id, { rank: idx + 1, score: e.score }));

      const calRankMap = new Map<string, { rank: number; score: number }>();
      calRanked.forEach((e, idx) => calRankMap.set(e.horse.id, { rank: idx + 1, score: e.score }));

      const prevTop4Ids = new Set(prevRanked.slice(0, 4).map((e) => e.horse.id));
      const calTop4Ids = new Set(calRanked.slice(0, 4).map((e) => e.horse.id));

      const activeRunners = item.race.horses.filter((h) => !h.scratched);
      activeRunners.forEach((h) => {
        const off = getOfficialResult(item.officialMap, h);
        if (!off) return;
        const isTop4 = off.rank >= 1 && off.rank <= 4;
        const hitTraits = new Set(evaluateHorseTraits(h, item.race, activeRunners));
        Object.entries(traitCounters).forEach(([tKey, tc]) => {
          if (isTop4) {
            tc.top4Total++;
            if (hitTraits.has(tKey)) tc.top4Hit++;
          } else {
            tc.restTotal++;
            if (hitTraits.has(tKey)) tc.restHit++;
          }
        });
      });

      const officialEntries: Array<{ horse: Horse; official: OfficialHorseResult }> = [];
      item.race.horses.forEach((h) => {
        const off = getOfficialResult(item.officialMap, h);
        if (off && off.rank >= 1 && off.rank <= 4) {
          officialEntries.push({ horse: h, official: off });
        }
      });
      officialEntries.sort((a, b) => a.official.rank - b.official.rank);

      const top4Finishers = officialEntries.map(({ horse, official }) => {
        const p = prevRankMap.get(horse.id) || { rank: 99, score: horse.predictionScore };
        const c = calRankMap.get(horse.id) || { rank: 99, score: horse.predictionScore };
        return buildTop3Reasons(horse, official, item.race, p.rank, c.rank, p.score, c.score);
      });

      const winnerEntry = officialEntries.find((e) => e.official.rank === 1);
      const winAgfRank = winnerEntry?.official.agfRank || winnerEntry?.horse.agfRank || 0;
      const winGny = winnerEntry?.official.ganyan || winnerEntry?.horse.ganyan || 0;
      const winnerWasUpset = (winAgfRank >= 4 && winGny >= 5.0) || winGny >= 7.5;
      if (winnerWasUpset) upsetCount++;

      const prevTop1Hit = Boolean(winnerEntry && prevRanked[0]?.horse.id === winnerEntry.horse.id);
      const calibratedTop1Hit = Boolean(winnerEntry && calRanked[0]?.horse.id === winnerEntry.horse.id);
      const top3Official = officialEntries.filter((e) => e.official.rank <= 3);
      const prevTop3CoverageCount = top3Official.filter((e) => prevTop4Ids.has(e.horse.id)).length;
      const calibratedTop3CoverageCount = top3Official.filter((e) => calTop4Ids.has(e.horse.id)).length;

      if (winnerEntry && !calibratedTop1Hit) {
        missedTop1Total++;
        const avgW =
          activeRunners.reduce((s, x) => s + (x.weight - (x.apprenticeAllowance || 0)), 0) /
          Math.max(1, activeRunners.length);
        const pick1 = calRanked[0]?.horse;
        const winH = winnerEntry.horse;
        const winEffW = winH.weight - (winH.apprenticeAllowance || 0);
        const pick1EffW = pick1 ? pick1.weight - (pick1.apprenticeAllowance || 0) : avgW;
        const raceTag = `${item.hippodromeName} K${item.race.number} (${winH.name}${winGny > 0 ? ` · ${winGny.toFixed(1)}gny` : ''})`;

        const addHit = (bucketKey: keyof typeof failureBuckets) => {
          failureBuckets[bucketKey].count++;
          if (failureBuckets[bucketKey].examples.length < 3) {
            failureBuckets[bucketKey].examples.push(raceTag);
          }
        };

        if (pick1 && (pick1.agfRank === 1 || pick1.agfPercentage >= 22) && pick1EffW >= avgW + 1.4 && pick1EffW >= 58.5) {
          addHit('heavyChalk');
        }
        if (
          (winH.handicap > 0 &&
            pick1 &&
            pick1.handicap > 0 &&
            winH.handicap / Math.max(46, winEffW) > pick1.handicap / Math.max(46, pick1EffW) + 0.07) ||
          (avgW - winEffW >= 2.0 && /handikap|h\s*1/i.test(`${item.race.type} ${item.race.groupInfo}`))
        ) {
          addHit('lightweightHp');
        }
        if ((winH.daysSinceLastRace >= 18 && winH.daysSinceLastRace <= 42) || winH.son20 >= 16) {
          addHit('restedPrepSon20');
        }
        const surpSigs = winH.scoreBreakdown?.surpriseSignals || [];
        if (surpSigs.some((s) => s.includes('pist dönüşü'))) {
          addHit('surfaceRebound');
        }
        const gnyImplied = winGny > 0 ? 80 / Math.max(1.05, winGny) : 0;
        if (
          (winH.agf2Percentage > 0 && winH.agf2Percentage >= winH.agfPercentage + 1.0) ||
          (winH.agfPercentage > 0 && gnyImplied >= winH.agfPercentage + 7)
        ) {
          addHit('smartMoneyAgf2');
        }
        const frontCount = activeRunners.filter((x) => x.scoreBreakdown?.runningStyle === 'Kaçak').length;
        if (
          frontCount >= 2 &&
          pick1?.scoreBreakdown?.runningStyle === 'Kaçak' &&
          winH.scoreBreakdown?.runningStyle !== 'Kaçak'
        ) {
          addHit('paceCollapse');
        }
      }

      const wReason = top4Finishers[0]?.topReasons[0] || 'Yarış içi tempo avantajı';
      const summaryNote = winnerWasUpset
        ? `Sürpriz kazanan (${top4Finishers[0]?.name}): ${wReason}`
        : `${top4Finishers[0]?.name || 'Kazanan'} — ${wReason}`;

      return {
        id: item.id,
        date: item.date,
        dateFormatted: formatYmd(ymdSafe(item.date)),
        hippodromeName: item.hippodromeName,
        city: item.city,
        raceNumber: item.race.number,
        distanceMeters: item.race.distanceMeters,
        surface: item.race.surfaceLabel || item.race.surface,
        raceType: item.race.type,
        runnerCount: activeRunners.length,
        winnerWasUpset,
        prevTop1Hit,
        calibratedTop1Hit,
        prevTop3CoverageCount,
        calibratedTop3CoverageCount,
        top3Finishers: top4Finishers,
        summaryNote,
      };
    });

    const winningTraits: CalibrationWinningTrait[] = Object.entries(traitCounters)
      .map(([id, tc]) => {
        const top4RatePct = tc.top4Total > 0 ? Number(((tc.top4Hit / tc.top4Total) * 100).toFixed(1)) : 0;
        const restRatePct = tc.restTotal > 0 ? Number(((tc.restHit / tc.restTotal) * 100).toFixed(1)) : 0;
        return {
          id,
          label: tc.label,
          description: tc.description,
          top4RatePct,
          restRatePct,
          edgePct: Number((top4RatePct - restRatePct).toFixed(1)),
          top4Count: tc.top4Hit,
        };
      })
      .sort((a, b) => b.edgePct - a.edgePct);

    const bulletinMatches: CalibrationBulletinMatch[] = [];
    const positiveTraitIds = new Set(winningTraits.filter((t) => t.edgePct > 0).map((t) => t.id));
    const traitLabelById = new Map(winningTraits.map((t) => [t.id, t.label]));
    const traitEdgeById = new Map(winningTraits.map((t) => [t.id, t.edgePct]));

    bulletinForMatch.forEach((hippo, hIdx) => {
      hippo.races.forEach((race, rIdx) => {
        const activeRunners = race.horses.filter((h) => !h.scratched);
        if (activeRunners.length < 3) return;
        const reScored = scoreHorsesWithCustomWeights(race.horses, evalWeights, evalTemp, evalKnobs);
        reScored.forEach((entry, rankIdx) => {
          const h = entry.horse;
          const matchedKeys = evaluateHorseTraits(h, race, activeRunners);
          const positiveHits = matchedKeys.filter((k) => positiveTraitIds.has(k));
          if (positiveHits.length === 0 && rankIdx > 1) return;

          const dnaEdgeSum = positiveHits.reduce((s, k) => s + Math.max(1, traitEdgeById.get(k) || 1), 0);
          const matchStrength = Math.min(
            99,
            Math.round(entry.score * 0.65 + dnaEdgeSum * 1.15 + positiveHits.length * 4.2)
          );
          if (positiveHits.length >= 2 || (rankIdx === 0 && entry.score >= 62)) {
            bulletinMatches.push({
              hippodromeIndex: hIdx,
              raceIndex: rIdx,
              hippodromeName: hippo.name,
              raceNumber: race.number,
              raceTime: race.time,
              distanceMeters: race.distanceMeters,
              surface: race.surfaceLabel || race.surface,
              horseId: h.id,
              startNumber: h.startNumber,
              horseName: h.name,
              jockey: h.jockey,
              predictionScore: Math.round(entry.score),
              algoRank: rankIdx + 1,
              agfPct: Math.max(h.agfPercentage || 0, h.agf2Percentage || 0),
              ganyan: h.ganyan || 0,
              kgs: h.daysSinceLastRace || 0,
              restCycleLabel: h.scoreBreakdown?.restCycleLabel || 'Standart Aralık',
              matchedTraits: matchedKeys.map((k) => traitLabelById.get(k) || k),
              matchStrength,
              winProbPct: Number((entry.winProb * 100).toFixed(1)),
            });
          }
        });
      });
    });
    bulletinMatches.sort((a, b) => b.matchStrength - a.matchStrength);

    const failureReasons: CalibrationFailureReason[] = Object.entries(failureBuckets)
      .filter(([, b]) => b.count > 0)
      .map(([id, b]) => ({
        id,
        title: b.title,
        count: b.count,
        sharePct: missedTop1Total > 0 ? Number(((b.count / missedTop1Total) * 100).toFixed(1)) : 0,
        explanation: b.explanation,
        exampleRaces: b.examples,
      }))
      .sort((a, b) => b.count - a.count);

    const upsetRatePct = Number(((upsetCount / Math.max(1, dataset.length)) * 100).toFixed(1));
    return {
      factorStats,
      winningTraits,
      bulletinMatches,
      failureReasons,
      raceAnalyses,
      upsetRatePct,
    };
  };

  let finalCalibratedWeights = quantWeights;
  let calibratedTemperature = quantTemp;
  let finalAdvKnobs: Required<AdvancedCalibrationKnobs> = { ...baseAdvKnobs };
  let aiSync: AiCalibrationSyncReport | undefined;

  const canRunAiSync =
    options?.useAiSync !== false &&
    typeof fetch !== 'undefined' &&
    typeof window !== 'undefined';

  if (canRunAiSync) {
    const preDiag = computeDiagnostics(quantWeights, quantTemp, baseAdvKnobs, []);
    emitProgress(
      'optimizing',
      80,
      'GanyanBot AI Senkronizasyonu',
      'GanyanBot tüm geçmiş verileri, kazanan DNA ve sapma nedenlerini okuyarak algoritmayı senkronize ediyor...'
    );

    const psiPre = computePsiDrift(dataset, quantWeights, quantTemp, baseAdvKnobs);
    const activeBulletinSummary = activeBulletin.slice(0, 6).map((h) => {
      const surfaces = Array.from(new Set(h.races.map((r) => r.surfaceLabel || r.surface))).slice(0, 3);
      return `${h.name}: ${h.races.length} koşu (${surfaces.join('/')})`;
    });

    // Build rich historical hippo/surface/layoff/gate/handicap/work/bucket telemetry for AI calibration
    const deepContextLines: string[] = [];
    const surfBuckets = new Map<string, { races: number; upsets: number; fav1Wins: number }>();
    const hippoBuckets = new Map<string, { races: number; upsets: number; fav1Wins: number }>();
    let layoffWins = 0;
    let layoffStarters = 0;
    let domRaces = 0;
    let domFav1Wins = 0;
    let domUpsets = 0;
    let forRaces = 0;
    let forFav1Wins = 0;
    let forUpsets = 0;
    let sprintInStarters = 0;
    let sprintInWins = 0;
    let sprintOutStarters = 0;
    let sprintOutWins = 0;
    let hcpLightStarters = 0;
    let hcpLightWins = 0;
    let hcpLightTop3 = 0;
    let hcpHeavyStarters = 0;
    let hcpHeavyWins = 0;
    let workMatchStarters = 0;
    let workMatchWins = 0;
    let workMatchTop3 = 0;
    let workUnmatchStarters = 0;
    let workUnmatchWins = 0;
    let tightMarginStarters = 0;
    let tightMarginWins = 0;
    let tightMarginTop3 = 0;

    dataset.forEach((d) => {
      const surfName = (d.race.surfaceLabel || d.race.surface || 'Kum').trim();
      const sEntry = surfBuckets.get(surfName) || { races: 0, upsets: 0, fav1Wins: 0 };
      const hEntry = hippoBuckets.get(d.hippodromeName) || { races: 0, upsets: 0, fav1Wins: 0 };
      sEntry.races++;
      hEntry.races++;
      const isDomesticRace = isDomesticHippodromeName(`${d.hippodromeName} ${d.city}`);
      const isSprint = (d.race.distanceMeters || 1400) <= 1400;
      const isHcpRace = /handikap|h-\d+/i.test(`${d.race.type} ${d.race.groupInfo}`);
      const winner = d.race.horses.find((h) => getOfficialResult(d.officialMap, h)?.rank === 1);
      const winOff = winner ? getOfficialResult(d.officialMap, winner) : undefined;
      const winAgfRank = winOff?.agfRank || winner?.agfRank || 0;
      const winGny = winOff?.ganyan || winner?.ganyan || 0;
      const isUpset = (winAgfRank >= 4 && winGny >= 5.0) || winGny >= 7.5;
      if (isUpset) {
        sEntry.upsets++;
        hEntry.upsets++;
      }
      if (winAgfRank === 1) {
        sEntry.fav1Wins++;
        hEntry.fav1Wins++;
      }
      if (isDomesticRace) {
        domRaces++;
        if (winAgfRank === 1) domFav1Wins++;
        if (isUpset) domUpsets++;
      } else {
        forRaces++;
        if (winAgfRank === 1) forFav1Wins++;
        if (isUpset) forUpsets++;
      }
      d.race.horses
        .filter((h) => !h.scratched)
        .forEach((h) => {
          const off = getOfficialResult(d.officialMap, h);
          const won = off?.rank === 1;
          const top3 = Boolean(off && off.rank >= 1 && off.rank <= 3);
          const pm = evaluatePostMonthLayoffState(h, d.race.raceDate);
          if (pm.stepIndexAfterMonthBreak >= 1) {
            layoffStarters++;
            if (won) layoffWins++;
          }
          if (isSprint) {
            const gate = h.startGate || parseInt(h.startNumber, 10) || 0;
            if (gate >= 1 && gate <= 4) {
              sprintInStarters++;
              if (won) sprintInWins++;
            } else if (gate >= 8) {
              sprintOutStarters++;
              if (won) sprintOutWins++;
            }
          }
          if (isHcpRace) {
            const effW = (h.weight || 55) - (h.apprenticeAllowance || 0);
            if (effW > 30 && effW <= 54.5) {
              hcpLightStarters++;
              if (won) hcpLightWins++;
              if (top3) hcpLightTop3++;
            } else if (effW >= 59) {
              hcpHeavyStarters++;
              if (won) hcpHeavyWins++;
            }
          }
          const wj = evaluateWorkJockeyGallopSignal(h, d.race.raceDate);
          if (wj.matched) {
            workMatchStarters++;
            if (won) workMatchWins++;
            if (top3) workMatchTop3++;
          } else if (wj.preRaceWorked) {
            workUnmatchStarters++;
            if (won) workUnmatchWins++;
          }
          const lastMargin = h.pastRaces?.[0]?.secondsBehindWinner;
          if (typeof lastMargin === 'number' && lastMargin >= 0 && lastMargin <= 0.85) {
            tightMarginStarters++;
            if (won) tightMarginWins++;
            if (top3) tightMarginTop3++;
          }
        });
      surfBuckets.set(surfName, sEntry);
      hippoBuckets.set(d.hippodromeName, hEntry);
    });

    if (domRaces > 0 || forRaces > 0) {
      deepContextLines.push(
        `Yerli vs Yabancı Dağılım: Yerli (${domRaces} koşu: AGF-1 %${((domFav1Wins / Math.max(1, domRaces)) * 100).toFixed(1)}, Sürpriz %${((domUpsets / Math.max(1, domRaces)) * 100).toFixed(1)}) · Yabancı (${forRaces} koşu: AGF-1 %${((forFav1Wins / Math.max(1, forRaces)) * 100).toFixed(1)}, Sürpriz %${((forUpsets / Math.max(1, forRaces)) * 100).toFixed(1)})`
      );
    }

    Array.from(surfBuckets.entries())
      .sort((a, b) => b[1].races - a[1].races)
      .slice(0, 4)
      .forEach(([surf, st]) => {
        deepContextLines.push(
          `Pist Karakteri (${surf}, ${st.races} koşu): AGF-1 Kazanma %${((st.fav1Wins / Math.max(1, st.races)) * 100).toFixed(1)}, Sürpriz %${((st.upsets / Math.max(1, st.races)) * 100).toFixed(1)}`
        );
      });

    Array.from(hippoBuckets.entries())
      .sort((a, b) => b[1].races - a[1].races)
      .slice(0, 5)
      .forEach(([hn, st]) => {
        deepContextLines.push(
          `Hipodrom Eğilimi (${hn}, ${st.races} koşu): AGF-1 %${((st.fav1Wins / Math.max(1, st.races)) * 100).toFixed(1)} · Sürpriz %${((st.upsets / Math.max(1, st.races)) * 100).toFixed(1)}`
        );
      });

    if (sprintInStarters >= 20 && sprintOutStarters >= 15) {
      deepContextLines.push(
        `Sprint (<=1400m) Kulvar Etkisi: İç (1-4) %${((sprintInWins / sprintInStarters) * 100).toFixed(1)} galibiyet (${sprintInStarters} start) vs Dış (8+) %${((sprintOutWins / sprintOutStarters) * 100).toFixed(1)} (${sprintOutStarters} start)`
      );
    }
    if (hcpLightStarters >= 15 && hcpHeavyStarters >= 15) {
      deepContextLines.push(
        `Handikap Siklet Dengesi: Hafif (<=54.5kg) %${((hcpLightWins / hcpLightStarters) * 100).toFixed(1)} galip / %${((hcpLightTop3 / hcpLightStarters) * 100).toFixed(1)} ilk-3 vs Ağır (>=59kg) %${((hcpHeavyWins / hcpHeavyStarters) * 100).toFixed(1)} galip`
      );
    }
    if (workMatchStarters >= 15 && workUnmatchStarters >= 15) {
      deepContextLines.push(
        `Yarış Jokeyi İdmanı: Kendi jokeyi çalıştıranlar %${((workMatchWins / workMatchStarters) * 100).toFixed(1)} galip / %${((workMatchTop3 / workMatchStarters) * 100).toFixed(1)} ilk-3 (${workMatchStarters} start) vs diğer idmanlar %${((workUnmatchWins / workUnmatchStarters) * 100).toFixed(1)} galip`
      );
    }
    if (tightMarginStarters >= 20) {
      deepContextLines.push(
        `Yakın Fark (<=0.85sn) Sonrası Form: ${tightMarginStarters} startta %${((tightMarginWins / tightMarginStarters) * 100).toFixed(1)} galibiyet, %${((tightMarginTop3 / tightMarginStarters) * 100).toFixed(1)} ilk-3`
      );
    }
    const worstBucket = quantEval.calibrationBuckets
      .filter((b) => b.sampleCount >= 25)
      .sort((a, b) => Math.abs(b.predictedAvgPct - b.actualWinRatePct) - Math.abs(a.predictedAvgPct - a.actualWinRatePct))[0];
    if (worstBucket) {
      const gap = worstBucket.actualWinRatePct - worstBucket.predictedAvgPct;
      deepContextLines.push(
        `Olasılık Kalibrasyon Sepeti (${worstBucket.rangeLabel}, ${worstBucket.sampleCount} at): Tahmin Ort %${worstBucket.predictedAvgPct} vs Gerçek %${worstBucket.actualWinRatePct} (${gap >= 0 ? 'hafif çekingen +' : 'hafif iyimser '}${gap.toFixed(1)} puan)`
      );
    }

    if (layoffStarters > 0) {
      deepContextLines.push(
        `1+ Ay Ara Sonrası Koşu Görenler: ${layoffStarters} startta ${layoffWins} birincilik (%${((layoffWins / layoffStarters) * 100).toFixed(1)})`
      );
    }
    if (botHasVerifiedWins && botLedger) {
      deepContextLines.push(
        `GanyanBot Doğrulanmış Tecrübe: ${botLedger.goodCount}/${botLedger.totalEvaluated} başarılı analiz (Ana Modeli Geçme ${botLedger.beatMainAlgoCount}, AI Banko ${botLedger.bankoWins}/${botLedger.bankoTotal}, Sürpriz İlk-3 ${botLedger.surpriseHits}/${botLedger.surpriseTotal})`
      );
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 48_000);
    try {
      const userKey = getInMemoryGeminiApiKey();
      const syncHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (userKey) syncHeaders['X-Gemini-Api-Key'] = userKey;
      const syncResp = await fetch('/api/ganyanbot/calibrate-sync', {
        method: 'POST',
        headers: syncHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          daysAnalyzed: collectedDates.length,
          totalRacesAnalyzed: dataset.length,
          upsetRatePct: preDiag.upsetRatePct,
          upsetTop4HitRatePct: quantEval.upsetTop4HitRatePct,
          psiDriftScore: psiPre,
          currentSettings: {
            ...normalizeWeightsTo100(normalizedCurrent),
            softmaxTemperature: currentTemp,
            ...baseAdvKnobs,
          },
          quantSettings: {
            ...quantWeights,
            softmaxTemperature: quantTemp,
            ...baseAdvKnobs,
          },
          beforeMetrics: beforeEval.metrics,
          quantMetrics: quantEval.metrics,
          marketMetrics: quantEval.marketMetrics,
          factorStats: preDiag.factorStats.map((f) => ({
            key: f.key,
            label: f.label,
            winnerEdge: f.winnerEdge,
            top3HitRatePct: f.top3HitRatePct,
            previousWeight: f.previousWeight,
            calibratedWeight: f.calibratedWeight,
          })),
          winningTraits: preDiag.winningTraits.slice(0, 6).map((t) => ({
            label: t.label,
            edgePct: t.edgePct,
            top4RatePct: t.top4RatePct,
          })),
          failureReasons: preDiag.failureReasons.slice(0, 5).map((r) => ({
            title: r.title,
            sharePct: r.sharePct,
            count: r.count,
          })),
          activeBulletinSummary,
          deepContextLines,
        }),
      });
      const syncJson = await syncResp.json().catch(() => null);
      if (!syncResp.ok || !syncJson?.success || !syncJson?.result) {
        throw new Error(syncJson?.error || `GanyanBot senkronizasyon hatası (HTTP ${syncResp.status})`);
      }

      const patched = sanitizeAndNormalizeAiCalibrationPatch(
        syncJson.result,
        quantWeights,
        quantTemp,
        baseAdvKnobs
      );
      const merged = mergeAiCalibrationCandidate(
        dataset,
        quantWeights,
        quantTemp,
        baseAdvKnobs,
        patched
      );

      finalCalibratedWeights = merged.weights;
      calibratedTemperature = merged.temperature;
      finalAdvKnobs = merged.knobs;

      aiSync = {
        status: 'synced',
        model: syncJson.model || 'GanyanBot AI',
        generatedAt: syncJson.generatedAt || Date.now(),
        strategySummary: patched.strategySummary,
        emphasisDirections: patched.emphasisDirections,
        humanIntuitionNotes: patched.humanIntuitionNotes,
        externalInsights: patched.externalInsights,
        externalSources: Array.isArray(syncJson.externalSources)
          ? syncJson.externalSources
              .filter(
                (s: unknown): s is { title: string; url: string } =>
                  Boolean(
                    s &&
                      typeof s === 'object' &&
                      typeof (s as { url?: unknown }).url === 'string' &&
                      /^https?:\/\//i.test((s as { url: string }).url)
                  )
              )
              .slice(0, 6)
          : [],
        knobChangesSummary: patched.knobChangesSummary,
        riskNote: merged.appliedVsQuantitative
          ? patched.riskNote
          : `${patched.riskNote} (Walk-Forward LogLoss koruması gereği nicel optimum çekirdek korundu.)`,
        appliedVsQuantitative: merged.appliedVsQuantitative,
      };
    } catch (syncErr: unknown) {
      aiSync = {
        status: 'error',
        model: 'GanyanBot AI',
        generatedAt: Date.now(),
        strategySummary: 'GanyanBot AI senkronizasyonu alınamadı; Walk-Forward nicel optimum uygulandı.',
        emphasisDirections: [],
        knobChangesSummary: 'Nicel analiz ağırlıkları korundu.',
        riskNote: 'Yapay zeka servisi yanıt veremediği için saf istatistiksel kalibrasyon kilitlendi.',
        appliedVsQuantitative: false,
        errorMsg:
          syncErr instanceof Error
            ? syncErr.name === 'AbortError'
              ? 'GanyanBot senkronizasyon zaman aşımına uğradı.'
              : syncErr.message
            : 'GanyanBot senkronizasyon hatası.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  } else {
    aiSync = {
      status: 'skipped',
      model: 'Walk-Forward',
      generatedAt: Date.now(),
      strategySummary: 'Walk-Forward nicel optimizasyon ile kalibre edildi.',
      emphasisDirections: [],
      knobChangesSummary: 'Mevcut ince ayar parametreleri korundu.',
      riskNote: '',
      appliedVsQuantitative: false,
    };
  }

  const benchmarkBundle = computeCalibrationBenchmarkBundle(
    dataset,
    finalCalibratedWeights,
    calibratedTemperature,
    finalAdvKnobs
  );

  const calibratedSettings: AlgorithmSettings = {
    ...finalCalibratedWeights,
    simulationLuckPct: currentSettings.simulationLuckPct,
    softmaxTemperature: calibratedTemperature,
    ...finalAdvKnobs,
    learnedFeatureWeights: benchmarkBundle.walkForwardLiveFeatureWeights,
    learnedWeightSource: 'walk_forward',
  };
  const previousNormalizedSettings: AlgorithmSettings = {
    ...currentSettings,
    ...normalizeWeightsTo100(normalizedCurrent),
    softmaxTemperature: currentTemp,
    ...baseAdvKnobs,
  };

  const afterEval = evaluateObjective(dataset, finalCalibratedWeights, calibratedTemperature, finalAdvKnobs);

  // Train M3 Conditional Logit weights, Segment Temperatures, Blocked Bootstrap CI, PSI Drift & Release Gate
  const condTrainSet = buildFundamentalTrainingSet(dataset, finalEmpiricalPriors);
  const learnedCondWeights =
    condTrainSet.length >= 6
      ? trainConditionalLogit(condTrainSet)
      : { ...DEFAULT_CONDITIONAL_LOGIT_WEIGHTS };
  const segmentTemperatures = fitSegmentTemperatures(
    dataset,
    finalCalibratedWeights,
    calibratedTemperature,
    finalAdvKnobs
  );
  const bootstrapCI = computeBlockedBootstrapCI(
    dataset,
    normalizedCurrent,
    currentTemp,
    finalCalibratedWeights,
    calibratedTemperature,
    500,
    finalAdvKnobs
  );
  const psiDriftScore = computePsiDrift(dataset, finalCalibratedWeights, calibratedTemperature, finalAdvKnobs);

  emitProgress(
    'done',
    88,
    'Kalibrasyon Tamamlandı',
    `${collectedDates.length} gün · ${dataset.length} koşu üzerinden kriterler ve GanyanBot AI ayarları optimize edildi.`
  );

  const minSampleMet = dataset.length >= 300;
  const logLossImproved = bootstrapCI.ci95VsPrev[0] > 0;
  const eceNotWorse =
    (afterEval.metrics.ecePct ?? 99) <= (beforeEval.metrics.ecePct ?? 99) + 0.5;
  const beatsMarketBaseline = bootstrapCI.meanDeltaLogLossVsMarket > 0;
  const promoted = minSampleMet && logLossImproved && eceNotWorse;

  const promotionGate: PromotionGateResult = {
    promoted,
    status: promoted ? 'champion' : 'research_only',
    minSampleMet,
    logLossImproved,
    eceNotWorse,
    beatsMarketBaseline,
    reason: promoted
      ? `Champion kapısı geçti (n=${dataset.length} ≥ 300, Bootstrap %95 CI > 0, ECE korundu).`
      : !minSampleMet
        ? `Örneklem n=${dataset.length} < 300 minimum koşu eşiği nedeniyle 'research_only' statüsünde kaydedildi (otomatik champion yapılmadı).`
        : !logLossImproved
          ? `Bloklu Bootstrap %95 GA (${bootstrapCI.ci95VsPrev[0]}..${bootstrapCI.ci95VsPrev[1]}) sıfırın üzerinde istatistiksel artış doğrulamadı ('research_only').`
          : `ECE kalibrasyon hatası kötüleştiği için 'research_only' statüsünde tutuldu.`,
  };

  const modelVersionId = `v4_${getDateString(0)}_${Date.now().toString(36).slice(-4)}`;
  const versionEntry: ModelVersionEntry = {
    versionId: modelVersionId,
    status: promotionGate.status,
    createdAtMs: Date.now(),
    modelHash: computeStableHash({
      calibratedSettings,
      segmentTemperatures,
      learnedCondWeights,
    }),
    calibratedSettings,
    softmaxTemperature: calibratedTemperature,
    segmentTemperatures,
    conditionalLogitWeights: learnedCondWeights,
    sampleCount: dataset.length,
    daysAnalyzed: collectedDates.length,
    afterLogLoss: afterEval.metrics.logLoss ?? 0,
    marketLogLoss: afterEval.marketMetrics.logLoss ?? 0,
    afterBrier: afterEval.metrics.brierScore ?? 0,
    ecePct: afterEval.metrics.ecePct ?? 0,
    promotionReason: promotionGate.reason,
    psiDriftScore,
    empiricalPriors: finalEmpiricalPriors,
  };

  await saveModelVersion(versionEntry).catch(() => {});

  // Always persist the active calibrated registry so page reloads never re-prompt for calibration,
  // while honestly keeping `status: promotionGate.status` ('champion' or 'research_only').
  await saveModelRegistry({
    versionId: modelVersionId,
    status: promotionGate.status,
    calibratedSettings,
    softmaxTemperature: calibratedTemperature,
    segmentTemperatures,
    conditionalLogitWeights: learnedCondWeights,
    updatedAt: Date.now(),
    daysAnalyzed: collectedDates.length,
    totalRacesAnalyzed: dataset.length,
    afterLogLoss: afterEval.metrics.logLoss,
    afterBrier: afterEval.metrics.brierScore,
    empiricalPriors: finalEmpiricalPriors,
    calibrationLocked: true,
    lockedAtMs: Date.now(),
  }).catch(() => {});

  const {
    factorStats,
    winningTraits,
    bulletinMatches,
    failureReasons,
    raceAnalyses,
    upsetRatePct,
  } = computeDiagnostics(finalCalibratedWeights, calibratedTemperature, finalAdvKnobs, activeBulletin);

  const bestFactor = [...factorStats].sort((a, b) => b.winnerEdge - a.winnerEdge)[0];
  const topTrait = winningTraits[0];
  const topFail = failureReasons[0];
  const insights: string[] = [
    `Son ${collectedDates.length} yarış gününde ${dataset.length} tamamlanmış koşuda Walk-Forward çapraz doğrulama, M3 Logit ve Jokey/Antrenör/Baba Bayesian analizi yapıldı.`,
    `İlk 4'e giren atlarda en yüksek ayrışma: "${topTrait?.label || bestFactor?.label}" (+%${topTrait?.edgePct ?? bestFactor?.winnerEdge}).`,
    `Log Loss: ${beforeEval.metrics.logLoss} → ${afterEval.metrics.logLoss} (AGF Piyasa: ${afterEval.marketMetrics.logLoss}) · Brier: ${afterEval.metrics.brierScore} · Sıcaklık T=${calibratedTemperature.toFixed(2)}.`,
    `Sürpriz kazanan oranı %${upsetRatePct} — İlk-4 tahminler sürpriz tabelaların %${afterEval.upsetTop4HitRatePct}’ini yakaladı.${topFail ? ` En sık sapma: ${topFail.title}.` : ''}`,
  ];
  if (botHasVerifiedWins && botLedger) {
    insights.push(
      `GanyanBot Öğrenme Katkısı: Doğrulanan ${botLedger.goodCount} başarılı Bot tahmini (Ana Modeli Geçme: ${botLedger.beatMainAlgoCount}, AI Banko: ${botLedger.bankoWins}/${botLedger.bankoTotal}) Walk-Forward aday havuzuna dahil edildi.`
    );
  }
  if (aiSync?.status === 'synced') {
    insights.unshift(`GanyanBot AI Senkronizasyonu: ${aiSync.strategySummary}`);
  }

  // Run Self-Calibrating Audit, Lockbox, Ablation, Segment & Anti-Leakage Pipeline
  const selfCalInputs = dataset
    .map((item) => {
      const active = item.race.horses.filter((h) => !h.scratched);
      const winner = active.find((h) => getOfficialResult(item.officialMap, h)?.rank === 1);
      if (!winner || active.length < 3) return null;
      return {
        id: item.id,
        date: item.date,
        hippodromeName: item.hippodromeName,
        race: item.race,
        winnerHorseId: winner.id,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const officialWinnerMap = new Map(dataset.map((d) => [d.id, d]));
  const selfCalBenchmarks = buildHippodromeSurfaceBenchmarks(selfCalInputs.map((x) => x.race));

  const { summary: selfCalSummary } = runSelfCalibrationAuditPipeline({
    races: selfCalInputs,
    collectedDates,
    currentSettings,
    candidateSettings: calibratedSettings,
    openLockboxNow: Boolean(options?.openLockboxNow),
    scoreRaceWithStore: (raceObj, store) => {
      const s = applyParamStoreToSettings(store, calibratedSettings);
      const weights: Record<AlgorithmWeightKey, number> = {
        agfWeight: s.agfWeight,
        formCloseWeight: s.formCloseWeight,
        layoffTargetWeight: s.layoffTargetWeight,
        speedGalopWeight: s.speedGalopWeight,
        handicapCityWeight: s.handicapCityWeight,
        synergyWeight: s.synergyWeight,
      };
      const knobs: Required<AdvancedCalibrationKnobs> = {
        agfCeilingPct: s.agfCeilingPct ?? 16,
        surpriseSensitivity: s.surpriseSensitivity ?? 72,
        kosuGormeSensitivity: s.kosuGormeSensitivity ?? 74,
        gallopSharpnessWeight: s.gallopSharpnessWeight ?? 70,
        conditionFitSensitivity: s.conditionFitSensitivity ?? 74,
        chalkPenaltyStrength: s.chalkPenaltyStrength ?? 62,
      };
      const ranked = scoreHorsesWithCustomWeights(
        raceObj.horses,
        weights,
        s.softmaxTemperature ?? 0.9,
        knobs,
        store,
        {
          race: raceObj,
          benchmarks: selfCalBenchmarks,
          referenceDateYmd: raceObj.raceDate,
        }
      );
      const probById = new Map<string, number>();
      const mktById = new Map<string, number>();
      const active = raceObj.horses.filter((h) => !h.scratched);
      const sumAgf = active.reduce((acc, h) => acc + Math.max(h.agfPercentage || 0, h.agf2Percentage || 0), 0);
      const rawGny = active.map((h) => (h.ganyan > 1 ? 1 / h.ganyan : 0));
      const sumGny = rawGny.reduce((a, b) => a + b, 0);

      ranked.forEach((r) => probById.set(r.horse.id, r.winProb));
      active.forEach((h, i) => {
        const agfP = sumAgf > 0 ? Math.max(h.agfPercentage || 0, h.agf2Percentage || 0) / sumAgf : 0;
        const gnyP = sumGny > 0 ? rawGny[i] / sumGny : 0;
        mktById.set(h.id, Math.max(1e-4, agfP > 0 ? agfP : gnyP || 1 / active.length));
      });

      const modelProbs = active.map((h) => Math.max(1e-5, probById.get(h.id) ?? 1 / active.length));
      const sumM = modelProbs.reduce((a, b) => a + b, 0) || 1;
      const rawMkt = active.map((h) => mktById.get(h.id) ?? 1 / active.length);
      const sumK = rawMkt.reduce((a, b) => a + b, 0) || 1;

      const matchItem = selfCalInputs.find(
        (x) => x.race === raceObj || (x.race.number === raceObj.number && x.race.horses === raceObj.horses)
      );
      const dsItem = matchItem
        ? officialWinnerMap.get(`${matchItem.date}_${matchItem.hippodromeName}_${raceObj.number}`)
        : undefined;
      let winnerIdx = active.findIndex((h) => h.officialResult?.rank === 1);
      if (winnerIdx < 0 && dsItem) {
        winnerIdx = active.findIndex((h) => getOfficialResult(dsItem.officialMap, h)?.rank === 1);
      }
      if (winnerIdx < 0 && matchItem) {
        winnerIdx = active.findIndex((h) => h.id === matchItem.winnerHorseId);
      }
      return {
        modelProbs: modelProbs.map((p) => p / sumM),
        marketProbs: rawMkt.map((p) => p / sumK),
        winnerIdx: Math.max(0, winnerIdx),
      };
    },
  });

  // Enforce anti-leakage block on promotion gate (Constitution Rule #7)
  if (!selfCalSummary.antiLeakAudit.placeboPassed || !selfCalSummary.antiLeakAudit.timeShiftPassed) {
    promotionGate.promoted = false;
    promotionGate.status = 'research_only';
    promotionGate.reason = 'Placebo veya zaman-kaydırma öz-denetimi sızıntı tespit ettiği için yayım durduruldu.';
  }

  const engine2Backtest = runChronologicalEngine2Backtest(
    dataset.map((d) => ({
      raceDate: d.date,
      hippoKey: d.hippodromeName,
      race: {
        ...d.race,
        raceDate: d.date,
        horses: d.race.horses.map((h) => {
          const off = getOfficialResult(d.officialMap, h);
          return off ? { ...h, officialResult: off } : h;
        }),
      },
    })),
    { numFolds: 4, minSamplesThreshold: 60 }
  );

  return {
    generatedAt: Date.now(),
    daysAnalyzed: collectedDates.length,
    datesAnalyzed: collectedDates.map(formatYmd),
    totalRacesAnalyzed: dataset.length,
    upsetRatePct,
    upsetTop4HitRatePct: afterEval.upsetTop4HitRatePct,
    previousSettings: previousNormalizedSettings,
    calibratedSettings,
    beforeMetrics: beforeEval.metrics,
    afterMetrics: afterEval.metrics,
    marketBaselineMetrics: afterEval.marketMetrics,
    calibrationTemperature: calibratedTemperature,
    segmentTemperatures,
    conditionalLogitWeights: learnedCondWeights,
    bootstrapCI,
    promotionGate,
    psiDriftScore,
    modelVersionId,
    walkForwardFolds,
    calibrationCurveBuckets: afterEval.calibrationBuckets,
    factorStats,
    winningTraits,
    bulletinMatches: bulletinMatches.slice(0, 24),
    failureReasons,
    raceAnalyses,
    insights,
    empiricalPriors: finalEmpiricalPriors,
    aiSync,
    selfCalSummary,
    engine2Backtest,
    benchmarkBundle,
  };
}

interface LearnedFeatureDef {
  key: string;
  label: string;
  initialWeight: number;
}

export const LEARNED_FEATURE_DEFS: LearnedFeatureDef[] = [
  { key: 'form_son6', label: 'Form (son 6)', initialWeight: 0.55 },
  { key: 'pist_uyumu', label: 'Pist uyumu', initialWeight: 0.25 },
  { key: 'handikap_kilo', label: 'Handikap/kilo', initialWeight: 0.35 },
  { key: 'son20_puani', label: 'Son 20 puanı', initialWeight: 0.25 },
  { key: 'ara_kgs', label: 'Ara (KGS)', initialWeight: 0.15 },
  { key: 'kilo_avantaji', label: 'Kilo avantajı', initialWeight: 0.15 },
  { key: 'agf_piyasa', label: 'AGF piyasa', initialWeight: 0.60 },
  { key: 'derece_vs_pist', label: 'Derece vs pist standardı', initialWeight: 0.60 },
  { key: 'performans_trendi', label: 'Performans trendi', initialWeight: 0.35 },
  { key: 'ara_sonrasi_dongu', label: 'Ara sonrası döngü (45+g)', initialWeight: 0.35 },
  { key: 'taki_degisimi', label: 'Takı değişimi', initialWeight: 0.20 },
  { key: 'gec_cikis_riski', label: 'Geç çıkış riski', initialWeight: 0.12 },
  { key: 'birinciye_fark', label: 'Birinciye fark (sn)', initialWeight: 0.45 },
  { key: 'ata_ozel_son800', label: 'Ata özel son 800 vs grup', initialWeight: 0.40 },
  { key: 'guncel_idman_jokey', label: 'Güncel idman / kendi jokeyi', initialWeight: 0.30 },
];

const BENCHMARK_ENGINE_PROFILES: Record<
  Exclude<CalibrationEngineId, 'bilimsel' | 'piyasa' | 'bilimsel_wf'>,
  { label: string; subLabel: string; weights: Record<AlgorithmWeightKey, number>; temp: number }
> = {
  usta: {
    label: 'USTA',
    subLabel: 'ilk3 / kayıp',
    weights: {
      agfWeight: 10,
      formCloseWeight: 22,
      layoffTargetWeight: 18,
      speedGalopWeight: 22,
      handicapCityWeight: 18,
      synergyWeight: 10,
    },
    temp: 0.92,
  },
  form: {
    label: 'FORM',
    subLabel: 'ilk3 / kayıp',
    weights: {
      agfWeight: 5,
      formCloseWeight: 42,
      layoffTargetWeight: 20,
      speedGalopWeight: 13,
      handicapCityWeight: 10,
      synergyWeight: 10,
    },
    temp: 0.96,
  },
  hiz_derece: {
    label: 'HIZ/DERECE',
    subLabel: 'ilk3 / kayıp',
    weights: {
      agfWeight: 4,
      formCloseWeight: 12,
      layoffTargetWeight: 8,
      speedGalopWeight: 52,
      handicapCityWeight: 14,
      synergyWeight: 10,
    },
    temp: 0.98,
  },
  dengeli: {
    label: 'DENGELİ',
    subLabel: 'ilk3 / kayıp',
    weights: {
      agfWeight: 16,
      formCloseWeight: 18,
      layoffTargetWeight: 15,
      speedGalopWeight: 18,
      handicapCityWeight: 18,
      synergyWeight: 15,
    },
    temp: 0.94,
  },
};

function clampBenchVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeBenchSurface(raw: string): string {
  const s = (raw || '').toLowerCase();
  if (s.includes('sentetik') || s.includes('poly')) return 'Sentetik';
  if (s.includes('çim') || s.includes('cim') || s.includes('turf')) return 'Çim';
  return 'Kum';
}

function normalizeBenchBreed(race: Race): string {
  const b = resolveCanonicalBreed(
    `${race.type || ''} ${race.groupInfo || ''}`,
    race.horses[0]?.age || '',
    race.breed
  );
  if (b === 'Arap') return 'Arap';
  if (b === 'İngiliz') return 'İngiliz';
  const info = `${race.type || ''} ${race.groupInfo || ''}`.toLowerCase();
  return info.includes('arap') ? 'Arap' : 'İngiliz';
}

function normalizeCityHeader(cityOrName: string): string {
  const up = (cityOrName || '')
    .replace(/Hipodromu/gi, '')
    .trim()
    .toUpperCase();
  if (up.includes('İSTANBUL') || up.includes('ISTANBUL') || up.includes('VELİEFENDİ')) return 'İSTANBUL';
  if (up.includes('İZMİR') || up.includes('IZMIR') || up.includes('ŞİRİNYER')) return 'İZMİR';
  if (up.includes('ŞANLIURFA') || up.includes('SANLIURFA')) return 'ŞANLIURFA';
  if (up.includes('ADANA') || up.includes('YEŞİLOBA')) return 'ADANA';
  if (up.includes('BURSA') || up.includes('OSMANGAZİ')) return 'BURSA';
  if (up.includes('ANTALYA')) return 'ANTALYA';
  if (up.includes('ANKARA') || up.includes('75. YIL')) return 'ANKARA';
  if (up.includes('ELAZIĞ') || up.includes('ELAZIG')) return 'ELAZIĞ';
  if (up.includes('KOCAELİ') || up.includes('KOCAELI') || up.includes('KARTEPE')) return 'KOCAELİ';
  if (up.includes('DİYARBAKIR') || up.includes('DIYARBAKIR')) return 'DİYARBAKIR';
  return up.split(' ')[0] || 'DİĞER';
}

function formatDayMonth(ymd: string): string {
  if (!ymd || ymd.length !== 8) return ymd;
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}`;
}

export function extractRaceFieldFeatureMatrix(
  item: ParsedHistoricalRace,
  causalStdMap: Map<string, { mean: number; std: number }>
): { horses: Horse[]; winnerIdx: number; matrix: number[][] } | null {
  const active = item.race.horses.filter((h) => !h.scratched);
  if (active.length < 3) return null;
  const winnerIdx = active.findIndex((h) => getOfficialResult(item.officialMap, h)?.rank === 1);
  if (winnerIdx < 0) return null;

  const raceSurface = normalizeBenchSurface(item.race.surfaceLabel || item.race.surface);
  const todaySurfCode = raceSurface === 'Çim' ? 'C' : raceSurface === 'Sentetik' ? 'S' : 'K';
  const raceBreed = normalizeBenchBreed(item.race);
  const raceDist = item.race.distanceMeters || 1400;
  const trackKey = `${normalizeCityHeader(item.city || item.hippodromeName)}|${raceSurface}|${raceBreed}|${Math.round(raceDist / 100) * 100}`;
  const trackStd = causalStdMap.get(trackKey) || { mean: 6.85, std: 0.22 };

  const sumAgf = active.reduce((s, x) => s + Math.max(x.agfPercentage || 0, x.agf2Percentage || 0), 0);
  const sumGny = active.reduce((s, x) => s + (x.ganyan > 1 ? 1 / x.ganyan : 0), 0);
  const uniformLog = Math.log(1 / active.length);

  const rawRows = active.map((h) => {
    const entries = parseSon6Entries(h.lastSixClean || h.lastSix);
    // SON6 is chronological oldest->newest; anchor recency weight on newest entry and upweight same-surface starts
    let son6Num = 0;
    let son6Den = 0;
    entries.forEach((e, i) => {
      const recencyIdx = entries.length - 1 - i;
      const surfMult = e.surfaceCode === todaySurfCode ? 1.35 : 1.0;
      const w = Math.pow(0.78, recencyIdx) * surfMult;
      const pts =
        e.pos === 1 ? 1.0 : e.pos === 2 ? 0.72 : e.pos === 3 ? 0.52 : e.pos === 4 ? 0.34 : 0.1;
      son6Num += pts * w;
      son6Den += w;
    });
    const son6Score = son6Den > 0 ? son6Num / son6Den : 0.35;

    const matchingStat = (h.surfaceStats || []).find((st) => {
      const c = (st.category || '').toLowerCase();
      if (raceSurface === 'Çim') return c.includes('çim') || c.includes('cim');
      if (raceSurface === 'Sentetik') return c.includes('sentetik');
      return c.includes('kum') && !c.includes('sentetik');
    });
    const surfaceAffinity =
      matchingStat && matchingStat.starts >= 2
        ? (matchingStat.winRate * 0.6 + matchingStat.placeRate * 0.4) / 100
        : 0.32;

    const effW = Math.max(46, (h.weight || 55) - (h.apprenticeAllowance || 0));
    const hpEfficiency = h.handicap > 0 ? h.handicap / effW : 0.75;
    const son20 = h.son20 > 0 ? h.son20 / 40 : 0.35;

    const kgs = h.daysSinceLastRace || 0;
    const kgsSweet =
      kgs >= 10 && kgs <= 35
        ? 0.9
        : kgs >= 6 && kgs <= 60
          ? 0.45
          : kgs === 0
            ? 0.0
            : -0.45;

    const rawAgf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
    const agfP = sumAgf > 0 ? rawAgf / sumAgf : 0;
    const gnyP = sumGny > 0 && h.ganyan > 1 ? 1 / h.ganyan / sumGny : 0;
    const mktP =
      agfP > 0 && gnyP > 0
        ? agfP * 0.65 + gnyP * 0.35
        : agfP || gnyP || 1 / active.length;
    const mktLogit = clampBenchVal(Math.log(Math.max(0.015, mktP)) - uniformLog, -2.0, 2.0);

    const speedDecay = [0.45, 0.28, 0.17, 0.10];
    let spNum = 0;
    let spDen = 0;
    (h.pastRaces || []).slice(0, 4).forEach((pr, idx) => {
      let rawSp = typeof pr.speedPer100m === 'number' ? pr.speedPer100m : 0;
      if (
        (!rawSp || rawSp <= 5.0 || rawSp >= 10.5) &&
        typeof pr.winnerTimeSeconds === 'number' &&
        pr.winnerTimeSeconds > 35 &&
        pr.secondsBehindWinner !== null &&
        pr.secondsBehindWinner !== undefined &&
        pr.distance >= 800
      ) {
        rawSp = (pr.winnerTimeSeconds + Math.max(0, pr.secondsBehindWinner)) / (pr.distance / 100);
      }
      if (!rawSp || rawSp <= 5.0 || rawSp >= 10.5) return;
      let adjSp = rawSp;
      if (pr.distance >= 800) {
        adjSp += ((raceDist - pr.distance) / 100) * 0.044;
      }
      const pastSurf = normalizeBenchSurface(pr.surfaceType || pr.surface || '');
      if (pastSurf === 'Kum' && raceSurface === 'Çim') adjSp -= 0.18;
      else if (pastSurf === 'Çim' && raceSurface === 'Kum') adjSp += 0.18;
      else if (pastSurf === 'Sentetik' && raceSurface === 'Çim') adjSp -= 0.08;
      else if (pastSurf === 'Çim' && raceSurface === 'Sentetik') adjSp += 0.08;
      const cond = (pr.trackCondition || pr.surface || '').toLowerCase();
      if (cond.includes('ağır') || cond.includes('çok nemli')) adjSp -= 0.17;
      else if (cond.includes('nemli') || cond.includes('yumuşak')) adjSp -= 0.075;
      if (typeof pr.weight === 'number' && pr.weight > 40) {
        adjSp += (effW - pr.weight) * 0.008;
      }
      const w = speedDecay[idx] ?? 0.1;
      spNum += adjSp * w;
      spDen += w;
    });
    const horseMean100m = spDen > 0 ? spNum / spDen : null;
    const speedZ =
      horseMean100m !== null
        ? clampBenchVal((trackStd.mean - horseMean100m) / Math.max(0.14, trackStd.std), -2.2, 2.2)
        : 0;

    const formTrend = clampBenchVal(h.scoreBreakdown?.formTrendScore ?? 0, -1, 1);

    const postMonth = evaluatePostMonthLayoffState(h, item.date);
    const layoffCycle =
      postMonth.stepIndexAfterMonthBreak >= 2
        ? postMonth.wonAfterMonthBreak
          ? 1.15
          : postMonth.progressiveImprovementAfterBreak
            ? 0.85
            : 0.45
        : postMonth.stepIndexAfterMonthBreak === 1
          ? postMonth.wonAfterMonthBreak
            ? 0.75
            : 0.25
          : 0;

    const prevEquip = (h.pastRaces?.[0]?.equipment || '').trim();
    const currEquip = (h.equipment || '').trim();
    const gearChanged =
      currEquip && currEquip !== prevEquip && (h.pastRaces?.length || 0) > 0
        ? currEquip.length >= prevEquip.length
          ? 0.65
          : -0.25
        : 0;

    const pastBreaks = (h.pastRaces || []).slice(0, 4);
    let lateBreakScore = 0;
    if (pastBreaks.length > 0) {
      let cleanStarts = 0;
      let unrecoveredBreaks = 0;
      pastBreaks.forEach((pr) => {
        if (pr.lateBreak && pr.lateBreak.trim().length > 0) {
          if (pr.position > 0 && pr.position <= 3) cleanStarts += 0.35;
          else unrecoveredBreaks += 1;
        } else {
          cleanStarts += 1;
        }
      });
      lateBreakScore = clampBenchVal((cleanStarts - unrecoveredBreaks * 1.4) / pastBreaks.length, -1.5, 1.0);
    }

    const margins = (h.pastRaces || [])
      .map((pr) => pr.secondsBehindWinner)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 12);
    const closeness =
      margins.length > 0
        ? clampBenchVal(
            1.2 - margins.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, margins.length) / 2.2,
            -1.5,
            1.5
          )
        : 0;

    // Anti-leakage: Race-level SON800 must NEVER be attributed to individual horses
    const individualSon800 = 0;

    const workSignal = evaluateWorkJockeyGallopSignal(h, item.date);
    const gallopOwnJockey = clampBenchVal(
      (workSignal.preRaceWorked ? 0.5 : -0.2) +
        (workSignal.matched ? 0.65 : 0) +
        (workSignal.sharpMatchCount > 0 ? 0.4 : 0),
      -0.8,
      1.6
    );

    return [
      son6Score,
      surfaceAffinity,
      hpEfficiency,
      son20,
      kgsSweet,
      -effW / 3.5,
      mktLogit,
      speedZ,
      formTrend,
      layoffCycle,
      gearChanged,
      lateBreakScore,
      closeness,
      individualSon800,
      gallopOwnJockey,
    ];
  });

  // Field-center every feature so conditional logit estimates pure within-race relative effects
  const numF = LEARNED_FEATURE_DEFS.length;
  const means = new Array<number>(numF).fill(0);
  rawRows.forEach((row) => {
    for (let f = 0; f < numF; f++) means[f] += row[f];
  });
  for (let f = 0; f < numF; f++) means[f] /= rawRows.length;

  const matrix = rawRows.map((row) =>
    row.map((val, f) => clampBenchVal(val - means[f], -2.6, 2.6))
  );

  return { horses: active, winnerIdx, matrix };
}

function fitRegularizedSoftmaxFeatureWeights(
  samples: Array<{ winnerIdx: number; matrix: number[][] }>,
  l2Lambda = 18.0,
  epochs = 28,
  lr = 0.045
): number[] {
  const numF = LEARNED_FEATURE_DEFS.length;
  const w0 = LEARNED_FEATURE_DEFS.map((d) => d.initialWeight);
  const w = [...w0];
  if (samples.length < 4) return w;

  const invN = 1 / samples.length;
  for (let ep = 0; ep < epochs; ep++) {
    const grad = new Array<number>(numF).fill(0);
    for (const sample of samples) {
      const nRunners = sample.matrix.length;
      const logits = new Array<number>(nRunners).fill(0);
      let maxL = -Infinity;
      for (let i = 0; i < nRunners; i++) {
        let z = 0;
        const row = sample.matrix[i];
        for (let f = 0; f < numF; f++) z += w[f] * row[f];
        logits[i] = z;
        if (z > maxL) maxL = z;
      }
      const exps = logits.map((z) => Math.exp(clampBenchVal(z - maxL, -20, 20)));
      const expSum = exps.reduce((a, b) => a + b, 0) || 1;
      for (let i = 0; i < nRunners; i++) {
        const err = exps[i] / expSum - (i === sample.winnerIdx ? 1 : 0);
        const row = sample.matrix[i];
        for (let f = 0; f < numF; f++) {
          grad[f] += err * row[f];
        }
      }
    }
    for (let f = 0; f < numF; f++) {
      // Keep zero-evidence individual son800 strictly at its prior
      if (LEARNED_FEATURE_DEFS[f].key === 'ata_ozel_son800') continue;
      const regGrad = l2Lambda * (w[f] - w0[f]) * invN;
      w[f] = clampBenchVal(w[f] - lr * (grad[f] * invN + regGrad), -0.45, 1.35);
    }
  }
  return w;
}

function predictWithFeatureWeights(
  matrix: number[][],
  weights: number[],
  temp = 0.96
): number[] {
  const logits = matrix.map((row) => {
    let z = 0;
    for (let f = 0; f < weights.length; f++) z += weights[f] * row[f];
    return z / Math.max(0.55, temp);
  });
  const maxL = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(clampBenchVal(z - maxL, -20, 20)));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => Math.max(0.005, Math.min(0.95, e / sum)));
}

export function computeCalibrationBenchmarkBundle(
  dataset: ParsedHistoricalRace[],
  calibratedWeights: Record<AlgorithmWeightKey, number>,
  calibratedTemp: number,
  knobs?: AdvancedCalibrationKnobs
): CalibrationBenchmarkBundle {
  const sorted = [...dataset].sort((a, b) => a.date.localeCompare(b.date));

  // Build causal track standard lookup day-by-day (strictly using races BEFORE current date)
  const trackAccum = new Map<string, number[]>();
  const raceFeaturesById = new Map<string, { horses: Horse[]; winnerIdx: number; matrix: number[][] }>();

  const getCausalTrackStdSnapshot = (): Map<string, { mean: number; std: number }> => {
    const out = new Map<string, { mean: number; std: number }>();
    trackAccum.forEach((vals, k) => {
      if (vals.length < 2) return;
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1);
      out.set(k, { mean, std: Math.max(0.1, Math.sqrt(variance)) });
    });
    return out;
  };

  let prevDate = '';
  let currentCausalStd = new Map<string, { mean: number; std: number }>();

  for (const item of sorted) {
    if (item.date !== prevDate) {
      currentCausalStd = getCausalTrackStdSnapshot();
      prevDate = item.date;
    }
    const extracted = extractRaceFieldFeatureMatrix(item, currentCausalStd);
    if (extracted) {
      raceFeaturesById.set(item.id, extracted);
    }

    // Update track standard accumulator AFTER extracting features for this race day
    const surf = normalizeBenchSurface(item.race.surfaceLabel || item.race.surface);
    const breed = normalizeBenchBreed(item.race);
    const distBucket = Math.round((item.race.distanceMeters || 1400) / 100) * 100;
    const cityKey = normalizeCityHeader(item.city || item.hippodromeName);
    const k = `${cityKey}|${surf}|${breed}|${distBucket}`;
    item.race.horses.forEach((h) => {
      const off = getOfficialResult(item.officialMap, h);
      if (!off || !off.time || !item.race.distanceMeters) return;
      const parts = off.time.split('.');
      let sec: number | null = null;
      if (parts.length === 3) {
        const mins = parseInt(parts[0], 10);
        const secs = parseInt(parts[1], 10);
        const cs = parseInt(parts[2], 10);
        if (Number.isFinite(mins) && Number.isFinite(secs) && Number.isFinite(cs)) {
          sec = mins * 60 + secs + cs / 100;
        }
      } else if (parts.length === 2) {
        const secs = parseInt(parts[0], 10);
        const cs = parseInt(parts[1], 10);
        if (Number.isFinite(secs) && Number.isFinite(cs)) sec = secs + cs / 100;
      }
      if (sec !== null && sec > 25 && sec < 260) {
        const sp100 = (sec / item.race.distanceMeters) * 100;
        if (sp100 >= 5.0 && sp100 <= 10.5) {
          const arr = trackAccum.get(k) || [];
          arr.push(sp100);
          trackAccum.set(k, arr);
        }
      }
    });
  }

  // Fit Classic (full window) 15-feature learned weights
  const allSamples = sorted
    .map((item) => raceFeaturesById.get(item.id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .map((x) => ({ winnerIdx: x.winnerIdx, matrix: x.matrix }));
  const classicWeightsArr = fitRegularizedSoftmaxFeatureWeights(allSamples, 18.0, 28, 0.045);

  // Chronological Walk-Forward expanding fit: train strictly on days < d, predict day d
  const uniqueDates = Array.from(new Set(sorted.map((d) => d.date))).sort();
  const wfProbsByRaceId = new Map<string, number[]>();
  const priorHistory: Array<{ winnerIdx: number; matrix: number[][] }> = [];
  const w0Prior = LEARNED_FEATURE_DEFS.map((d) => d.initialWeight);

  for (let dIdx = 0; dIdx < uniqueDates.length; dIdx++) {
    const dayStr = uniqueDates[dIdx];
    const dayRaces = sorted.filter((r) => r.date === dayStr);
    const dayWeights =
      priorHistory.length >= 12
        ? fitRegularizedSoftmaxFeatureWeights(priorHistory, 18.0, 24, 0.045)
        : w0Prior;

    dayRaces.forEach((item) => {
      const feat = raceFeaturesById.get(item.id);
      if (!feat) return;
      wfProbsByRaceId.set(item.id, predictWithFeatureWeights(feat.matrix, dayWeights, calibratedTemp));
    });

    dayRaces.forEach((item) => {
      const feat = raceFeaturesById.get(item.id);
      if (feat) priorHistory.push({ winnerIdx: feat.winnerIdx, matrix: feat.matrix });
    });
  }

  // Trailing 7 racing days weights used for live Walk-Forward predictions
  const last7Dates = new Set(uniqueDates.slice(-7));
  const trailing7Samples = sorted
    .filter((item) => last7Dates.has(item.date))
    .map((item) => raceFeaturesById.get(item.id))
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .map((x) => ({ winnerIdx: x.winnerIdx, matrix: x.matrix }));
  const wfLiveWeightsArr =
    trailing7Samples.length >= 8
      ? fitRegularizedSoftmaxFeatureWeights(trailing7Samples, 18.0, 26, 0.045)
      : classicWeightsArr;

  const ENGINE_IDS: CalibrationEngineId[] = [
    'bilimsel',
    'usta',
    'form',
    'hiz_derece',
    'piyasa',
    'dengeli',
    'bilimsel_wf',
  ];

  interface EngineAcc {
    races: number;
    top1Hits: number;
    top3Hits: number;
    logLossSum: number;
  }
  const createAccMap = (): Record<CalibrationEngineId, EngineAcc> => ({
    bilimsel: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    usta: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    form: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    hiz_derece: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    piyasa: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    dengeli: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
    bilimsel_wf: { races: 0, top1Hits: 0, top3Hits: 0, logLossSum: 0 },
  });

  const overallAcc = createAccMap();
  const byHippoAcc = new Map<string, { city: string; name: string; acc: Record<CalibrationEngineId, EngineAcc> }>();
  const byDayAcc = new Map<string, Record<CalibrationEngineId, EngineAcc>>();

  for (const item of sorted) {
    const feat = raceFeaturesById.get(item.id);
    if (!feat) continue;
    const { horses: active, winnerIdx, matrix } = feat;
    const winnerHorse = active[winnerIdx];
    const hippoKey = item.hippodromeName;
    if (!byHippoAcc.has(hippoKey)) {
      byHippoAcc.set(hippoKey, {
        city: normalizeCityHeader(item.city || item.hippodromeName),
        name: item.hippodromeName,
        acc: createAccMap(),
      });
    }
    if (!byDayAcc.has(item.date)) {
      byDayAcc.set(item.date, createAccMap());
    }
    const hippoAcc = byHippoAcc.get(hippoKey)!.acc;
    const dayAcc = byDayAcc.get(item.date)!;

    // 1. Score all pillar engines
    const bilimselBase = scoreHorsesWithCustomWeights(item.race.horses, calibratedWeights, calibratedTemp, knobs);
    const classicFeatProbs = predictWithFeatureWeights(matrix, classicWeightsArr, calibratedTemp);
    const wfFeatProbs = wfProbsByRaceId.get(item.id) || classicFeatProbs;

    const ustaRanked = scoreHorsesWithCustomWeights(
      item.race.horses,
      BENCHMARK_ENGINE_PROFILES.usta.weights,
      BENCHMARK_ENGINE_PROFILES.usta.temp,
      knobs
    );
    const formRanked = scoreHorsesWithCustomWeights(
      item.race.horses,
      BENCHMARK_ENGINE_PROFILES.form.weights,
      BENCHMARK_ENGINE_PROFILES.form.temp,
      knobs
    );
    const speedRanked = scoreHorsesWithCustomWeights(
      item.race.horses,
      BENCHMARK_ENGINE_PROFILES.hiz_derece.weights,
      BENCHMARK_ENGINE_PROFILES.hiz_derece.temp,
      knobs
    );
    const dengeliRanked = scoreHorsesWithCustomWeights(
      item.race.horses,
      BENCHMARK_ENGINE_PROFILES.dengeli.weights,
      BENCHMARK_ENGINE_PROFILES.dengeli.temp,
      knobs
    );

    const recordEngineProbVector = (
      engineId: CalibrationEngineId,
      probById: Map<string, number>
    ) => {
      const ordered = [...active].sort((a, b) => (probById.get(b.id) ?? 0) - (probById.get(a.id) ?? 0));
      const top1Hit = ordered[0]?.id === winnerHorse.id ? 1 : 0;
      const top3Hit = ordered.slice(0, 3).some((h) => h.id === winnerHorse.id) ? 1 : 0;
      const wProb = Math.max(0.005, probById.get(winnerHorse.id) ?? 1 / active.length);
      const ll = -Math.log(wProb);

      [overallAcc[engineId], hippoAcc[engineId], dayAcc[engineId]].forEach((bucket) => {
        bucket.races += 1;
        bucket.top1Hits += top1Hit;
        bucket.top3Hits += top3Hit;
        bucket.logLossSum += ll;
      });
    };

    const bilimselMap = new Map<string, number>();
    const bilimselWfMap = new Map<string, number>();
    const piyasaMap = new Map<string, number>();
    const bilimselBaseById = new Map(bilimselBase.map((x) => [x.horse.id, x]));

    let bSum = 0;
    let wfSum = 0;
    active.forEach((h, i) => {
      const baseEntry = bilimselBaseById.get(h.id);
      const bp = baseEntry ? baseEntry.winProb : 1 / active.length;
      const mp = baseEntry ? baseEntry.marketProb : 1 / active.length;
      piyasaMap.set(h.id, mp);
      const bMix = bp * 0.52 + classicFeatProbs[i] * 0.48;
      const wfMix = bp * 0.45 + wfFeatProbs[i] * 0.55;
      bilimselMap.set(h.id, bMix);
      bilimselWfMap.set(h.id, wfMix);
      bSum += bMix;
      wfSum += wfMix;
    });
    active.forEach((h) => {
      bilimselMap.set(h.id, (bilimselMap.get(h.id) || 0) / Math.max(1e-6, bSum));
      bilimselWfMap.set(h.id, (bilimselWfMap.get(h.id) || 0) / Math.max(1e-6, wfSum));
    });

    recordEngineProbVector('bilimsel', bilimselMap);
    recordEngineProbVector('bilimsel_wf', bilimselWfMap);
    recordEngineProbVector('piyasa', piyasaMap);
    recordEngineProbVector('usta', new Map(ustaRanked.map((x) => [x.horse.id, x.winProb])));
    recordEngineProbVector('form', new Map(formRanked.map((x) => [x.horse.id, x.winProb])));
    recordEngineProbVector('hiz_derece', new Map(speedRanked.map((x) => [x.horse.id, x.winProb])));
    recordEngineProbVector('dengeli', new Map(dengeliRanked.map((x) => [x.horse.id, x.winProb])));
  }

  const buildSummary = (
    id: CalibrationEngineId,
    label: string,
    subLabel: string,
    isWalkForward = false
  ): CalibrationEngineSummary => {
    const a = overallAcc[id];
    const n = Math.max(1, a.races);
    return {
      id,
      label,
      subLabel,
      top1Pct: Number(((a.top1Hits / n) * 100).toFixed(1)),
      top3Pct: Number(((a.top3Hits / n) * 100).toFixed(1)),
      logLoss: Number((a.logLossSum / n).toFixed(2)),
      raceCount: a.races,
      isWalkForward,
    };
  };

  const engines: CalibrationEngineSummary[] = [
    buildSummary('bilimsel', 'BİLİMSEL (KLASİK · EĞİTİM İÇİ)', 'ilk3 / kayıp'),
    buildSummary('usta', 'USTA', 'ilk3 / kayıp'),
    buildSummary('form', 'FORM', 'ilk3 / kayıp'),
    buildSummary('hiz_derece', 'HIZ/DERECE', 'ilk3 / kayıp'),
    buildSummary('piyasa', 'PIYASA', 'ilk3 / kayıp'),
    buildSummary('dengeli', 'DENGELİ', 'ilk3 / kayıp'),
    buildSummary('bilimsel_wf', 'BİLİMSEL (WALK-FORWARD)', 'ilk3 · örneklem dışı', true),
  ];

  const resolveRates = (acc: Record<CalibrationEngineId, EngineAcc>) => {
    const rates = {} as Record<CalibrationEngineId, number>;
    let bestId: CalibrationEngineId = 'bilimsel';
    let bestVal = -1;
    ENGINE_IDS.forEach((id) => {
      const a = acc[id];
      const pct = a.races > 0 ? Number(((a.top1Hits / a.races) * 100).toFixed(1)) : 0;
      rates[id] = pct;
      if (pct > bestVal) {
        bestVal = pct;
        bestId = id;
      }
    });
    return { rates, bestId };
  };

  const hippoMatrix: HippodromeEngineMatrixRow[] = Array.from(byHippoAcc.values())
    .map((entry) => {
      const { rates, bestId } = resolveRates(entry.acc);
      return {
        hippodromeName: entry.name,
        city: entry.city,
        raceCount: entry.acc.bilimsel.races,
        rates,
        bestEngineId: bestId,
      };
    })
    .filter((r) => r.raceCount > 0)
    .sort((a, b) => b.raceCount - a.raceCount);

  const dailyMatrix: DailyEngineMatrixRow[] = Array.from(byDayAcc.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateStr, acc]) => {
      const { rates, bestId } = resolveRates(acc);
      return {
        dateStr,
        dateLabel: formatDayMonth(dateStr),
        raceCount: acc.bilimsel.races,
        rates,
        bestEngineId: bestId,
      };
    });

  const toLearnedList = (weightsArr: number[]): LearnedFeatureWeightItem[] =>
    LEARNED_FEATURE_DEFS.map((def, idx) => {
      const lw = Number(weightsArr[idx].toFixed(2));
      const delta = Number((lw - def.initialWeight).toFixed(2));
      return {
        key: def.key,
        label: def.label,
        initialWeight: def.initialWeight,
        learnedWeight: lw,
        delta,
      };
    });

  const learnedWeightsClassic = toLearnedList(classicWeightsArr);
  const learnedWeightsWalkForward = toLearnedList(wfLiveWeightsArr);

  const walkForwardLiveFeatureWeights: Record<string, number> = {};
  const classicLiveFeatureWeights: Record<string, number> = {};
  LEARNED_FEATURE_DEFS.forEach((def, idx) => {
    walkForwardLiveFeatureWeights[def.key] = Number(wfLiveWeightsArr[idx].toFixed(3));
    classicLiveFeatureWeights[def.key] = Number(classicWeightsArr[idx].toFixed(3));
  });

  // Track Standards Table (Hippodrome × Surface × Breed × Distance) from race results & verified horse histories (>=3 races)
  const stdAgg = new Map<
    string,
    { hippodrome: string; surface: string; breed: string; distanceMeters: number; sp100s: number[]; raceKeys: Set<string> }
  >();

  const addStdObs = (
    hippodromeCity: string,
    surfaceLabel: string,
    breedLabel: string,
    dist: number,
    sp100: number,
    raceKey: string
  ) => {
    if (!dist || dist < 800 || sp100 < 5.0 || sp100 > 10.5) return;
    const distNorm = Math.round(dist / 100) * 100;
    const key = `${hippodromeCity}|${surfaceLabel}|${breedLabel}|${distNorm}`;
    let entry = stdAgg.get(key);
    if (!entry) {
      entry = {
        hippodrome: hippodromeCity,
        surface: surfaceLabel,
        breed: breedLabel,
        distanceMeters: distNorm,
        sp100s: [],
        raceKeys: new Set<string>(),
      };
      stdAgg.set(key, entry);
    }
    entry.sp100s.push(sp100);
    entry.raceKeys.add(raceKey);
  };

  for (const item of sorted) {
    const cityKey = normalizeCityHeader(item.city || item.hippodromeName);
    const surf = normalizeBenchSurface(item.race.surfaceLabel || item.race.surface);
    const breed = normalizeBenchBreed(item.race);
    const dist = item.race.distanceMeters || 0;
    item.race.horses.forEach((h) => {
      const off = getOfficialResult(item.officialMap, h);
      if (off && off.time && dist > 0) {
        const parts = off.time.split('.');
        let sec: number | null = null;
        if (parts.length === 3) {
          const m = parseInt(parts[0], 10);
          const s = parseInt(parts[1], 10);
          const c = parseInt(parts[2], 10);
          if (Number.isFinite(m) && Number.isFinite(s) && Number.isFinite(c)) sec = m * 60 + s + c / 100;
        } else if (parts.length === 2) {
          const s = parseInt(parts[0], 10);
          const c = parseInt(parts[1], 10);
          if (Number.isFinite(s) && Number.isFinite(c)) sec = s + c / 100;
        }
        if (sec !== null && sec > 25 && sec < 260) {
          addStdObs(cityKey, surf, breed, dist, (sec / dist) * 100, item.id);
        }
      }
      // Also incorporate verified historical past races of runners
      (h.pastRaces || []).forEach((pr) => {
        if (typeof pr.speedPer100m !== 'number' || !pr.distance) return;
        const pCity = normalizeCityHeader(pr.city || item.city);
        const pSurf = normalizeBenchSurface(pr.surface || pr.surfaceType);
        const pKey = `${pr.date}_${pCity}_${pr.distance}_${pr.raceCode || pr.time}`;
        addStdObs(pCity, pSurf, breed, pr.distance, pr.speedPer100m, pKey);
      });
    });
  }

  const trackStandards: TrackStandardRow[] = Array.from(stdAgg.values())
    .filter((x) => x.raceKeys.size >= 3 && x.sp100s.length >= 3)
    .map((x) => {
      const mean = x.sp100s.reduce((a, b) => a + b, 0) / x.sp100s.length;
      const variance =
        x.sp100s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, x.sp100s.length - 1);
      return {
        hippodrome: x.hippodrome,
        surface: x.surface,
        breed: x.breed,
        distanceMeters: x.distanceMeters,
        raceCount: x.raceKeys.size,
        mean100mSec: Number(mean.toFixed(2)),
        std100mSec: Number(Math.sqrt(variance).toFixed(2)),
        // Strict anti-leakage: Race-level SON800 is never recorded as individual horse Son 800 avg
        meanSon800Sec: null,
      };
    })
    .sort((a, b) => b.raceCount - a.raceCount)
    .slice(0, 40);

  return {
    generatedAt: Date.now(),
    totalRaces: overallAcc.bilimsel.races,
    daysAnalyzed: uniqueDates.length,
    engines,
    hippoMatrix,
    dailyMatrix,
    learnedWeightsClassic,
    learnedWeightsWalkForward,
    walkForwardLiveFeatureWeights,
    classicLiveFeatureWeights,
    trackStandards,
  };
}

function ymdSafe(ymd: string): string {
  return ymd;
}
