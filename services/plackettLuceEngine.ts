import { MonteCarloScenarioSummary } from '../types';
import { buildDeterministicSeed } from './providerContract';

export interface PlackettLuceRunnerInput {
  horseId: string;
  startNumber: string;
  mu: number; // Combined log-worth / utility
  sigma: number; // Runner uncertainty sigma (>0 adds Gumbel/Gaussian spread)
  paceBeta: number; // Pace sensitivity: negative = likes slow pace, positive = likes hot pace
  expectedSec: number; // Expected finish time in seconds
}

export interface PlackettLuceOutput {
  seed: number;
  iterations: number;
  paceRegimeWeights: { slow: number; normal: number; hot: number };
  byHorseId: Map<string, MonteCarloScenarioSummary>;
  sampledOrders: {
    mostLikely: string[]; // horseIds ordered by win/expected rank
    singleDraw: string[]; // horseIds from a representative median draw
    randomDraw: string[]; // horseIds from an upset/alternative scenario draw
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleGumbel(rng: () => number): number {
  const u = clamp(rng(), 1e-7, 1 - 1e-7);
  return -Math.log(-Math.log(u));
}

function sampleStandardNormal(rng: () => number): number {
  const u1 = clamp(rng(), 1e-7, 1 - 1e-7);
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Exact largest-remainder normalization so rounded percentages preserve their exact mathematical target sum
 * (e.g. sum(winProbPct) = 100.0, sum(top3ProbPct) = min(3, N)*100.0, sum(top4ProbPct) = min(4, N)*100.0).
 */
export function normalizeToTargetTenths(rawPercentages: number[], targetSumPct: number): number[] {
  const n = rawPercentages.length;
  if (n === 0) return [];
  const rawSum = rawPercentages.reduce((a, b) => a + Math.max(0, b), 0);
  const targetTenths = Math.round(targetSumPct * 10);

  if (rawSum <= 0) {
    const base = Math.floor(targetTenths / n);
    const rem = targetTenths - base * n;
    return rawPercentages.map((_, i) => Number(((base + (i < rem ? 1 : 0)) / 10).toFixed(1)));
  }

  const scaledExact = rawPercentages.map((v) => (Math.max(0, v) / rawSum) * targetTenths);
  const floors = scaledExact.map((v) => Math.floor(v));
  let diff = targetTenths - floors.reduce((a, b) => a + b, 0);

  const remainders = scaledExact
    .map((v, idx) => ({ idx, rem: v - floors[idx] }))
    .sort((a, b) => b.rem - a.rem);

  for (let i = 0; i < remainders.length && diff > 0; i++) {
    floors[remainders[i].idx] += 1;
    diff--;
  }

  return floors.map((t) => Number((t / 10).toFixed(1)));
}

/**
 * Joint Calibrated Plackett–Luce + Pace-Scenario Mixture Monte Carlo Engine.
 * Produces Win%, Top-3%, Top-4%, E[Rank], Rank CI, Win CI, Scenario Sensitivity,
 * and 3D Bridge sampled finishing orders strictly from ONE joint distribution.
 */
export function runJointPlackettLuceMonteCarlo(
  runners: PlackettLuceRunnerInput[],
  options: {
    raceId: string;
    modelVersion?: string;
    iterations?: number;
    paceRegimeWeights?: { slow: number; normal: number; hot: number };
    seedOverride?: number;
  }
): PlackettLuceOutput {
  const n = runners.length;
  const modelVersion = options.modelVersion || 'v4.0';
  const seed = options.seedOverride ?? buildDeterministicSeed(options.raceId, modelVersion);
  const iterations = Math.max(100, options.iterations ?? 5000);
  const rawWeights = options.paceRegimeWeights || { slow: 0.25, normal: 0.5, hot: 0.25 };
  const wSum = Math.max(0.001, rawWeights.slow + rawWeights.normal + rawWeights.hot);
  const wSlow = rawWeights.slow / wSum;
  const wNormal = rawWeights.normal / wSum;
  const wHot = rawWeights.hot / wSum;

  const byHorseId = new Map<string, MonteCarloScenarioSummary>();
  if (n === 0) {
    return {
      seed,
      iterations,
      paceRegimeWeights: { slow: wSlow, normal: wNormal, hot: wHot },
      byHorseId,
      sampledOrders: { mostLikely: [], singleDraw: [], randomDraw: [] },
    };
  }

  const rng = mulberry32(seed);
  const wins = new Int32Array(n);
  const top2 = new Int32Array(n);
  const top3 = new Int32Array(n);
  const top4 = new Int32Array(n);
  const slowWins = new Int32Array(n);
  const normWins = new Int32Array(n);
  const hotWins = new Int32Array(n);
  let slowCount = 0;
  let normCount = 0;
  let hotCount = 0;

  const rankSum = new Float64Array(n);
  // Histogram of finishing rank per runner [horseIdx * n + rankZeroBased]
  const rankHist = new Int32Array(n * n);
  const timeSums = new Float64Array(n);
  const timeSqSums = new Float64Array(n);
  const util = new Float64Array(n);
  const indices = new Int32Array(n);

  let singleDrawOrder: string[] = [];
  let randomDrawOrder: string[] = [];
  const singleDrawIter = Math.min(iterations - 1, Math.floor(iterations * 0.37));
  const randomDrawIter = Math.min(iterations - 1, Math.floor(iterations * 0.79));

  for (let iter = 0; iter < iterations; iter++) {
    const uReg = rng();
    let regime: 'slow' | 'normal' | 'hot';
    let zPace: number;
    if (uReg < wSlow) {
      regime = 'slow';
      slowCount++;
      zPace = -0.95 + sampleStandardNormal(rng) * 0.25;
    } else if (uReg < wSlow + wNormal) {
      regime = 'normal';
      normCount++;
      zPace = sampleStandardNormal(rng) * 0.3;
    } else {
      regime = 'hot';
      hotCount++;
      zPace = 0.95 + sampleStandardNormal(rng) * 0.25;
    }

    for (let i = 0; i < n; i++) {
      const r = runners[i];
      // Uncertainty scales idiosyncratic Gaussian noise around latent mu;
      // Gumbel(0, 1) yields exact Plackett-Luce ordering probabilities!
      const extraNoise = Math.max(0, r.sigma - 0.45) * 0.45 * sampleStandardNormal(rng);
      const u = r.mu + r.paceBeta * zPace + extraNoise + sampleGumbel(rng);
      util[i] = u;
      indices[i] = i;

      const finishTime = clamp(r.expectedSec - (u - r.mu) * 0.38, 40, 265);
      timeSums[i] += finishTime;
      timeSqSums[i] += finishTime * finishTime;
    }

    // Sort all N runners descending by utility U_i (Gumbel-max full Plackett-Luce permutation)
    indices.sort((a, b) => util[b] - util[a]);

    for (let pos = 0; pos < n; pos++) {
      const hIdx = indices[pos];
      rankSum[hIdx] += pos + 1;
      rankHist[hIdx * n + pos] += 1;
      if (pos === 0) {
        wins[hIdx]++;
        if (regime === 'slow') slowWins[hIdx]++;
        else if (regime === 'hot') hotWins[hIdx]++;
        else normWins[hIdx]++;
      }
      if (pos < 2) top2[hIdx]++;
      if (pos < 3) top3[hIdx]++;
      if (pos < 4) top4[hIdx]++;
    }

    if (iter === singleDrawIter) {
      singleDrawOrder = Array.from(indices).map((idx) => runners[idx].horseId);
    }
    if (iter === randomDrawIter) {
      randomDrawOrder = Array.from(indices).map((idx) => runners[idx].horseId);
    }
  }

  // Raw percentages directly from the SAME joint permutation matrix
  const rawWinPcts = runners.map((_, i) => (wins[i] / iterations) * 100);
  const rawTop2Pcts = runners.map((_, i) => (top2[i] / iterations) * 100);
  const rawTop3Pcts = runners.map((_, i) => (top3[i] / iterations) * 100);
  const rawTop4Pcts = runners.map((_, i) => (top4[i] / iterations) * 100);

  // Conservation targets: sum(Win)=100, sum(Top2)=min(2,N)*100, sum(Top3)=min(3,N)*100, sum(Top4)=min(4,N)*100
  const normWinsPct = normalizeToTargetTenths(rawWinPcts, 100);
  const normTop2Pct = normalizeToTargetTenths(rawTop2Pcts, Math.min(2, n) * 100);
  const normTop3Pct = normalizeToTargetTenths(rawTop3Pcts, Math.min(3, n) * 100);
  const normTop4Pct = normalizeToTargetTenths(rawTop4Pcts, Math.min(4, n) * 100);

  const percentileRank = (hIdx: number, q: number): number => {
    const target = q * iterations;
    let cum = 0;
    for (let r = 0; r < n; r++) {
      cum += rankHist[hIdx * n + r];
      if (cum >= target) return r + 1;
    }
    return n;
  };

  runners.forEach((r, i) => {
    const pWin = normWinsPct[i];
    // Guarantee strict monotonicity P_win <= P_top2 <= P_top3 <= P_top4 without breaking conservation bounds
    const pTop2 = Math.max(pWin, Math.min(100, normTop2Pct[i]));
    const pTop3 = Math.max(pTop2, Math.min(100, normTop3Pct[i]));
    const pTop4 = Math.max(pTop3, Math.min(100, normTop4Pct[i]));

    const pHat = pWin / 100;
    // 95% Wilson-like Monte Carlo standard error CI in percentage points
    const mcSe = 1.96 * Math.sqrt((pHat * (1 - pHat)) / iterations) * 100;
    const pWinLow = Number(clamp(pWin - mcSe, 0, 100).toFixed(1));
    const pWinHigh = Number(clamp(pWin + mcSe, 0, 100).toFixed(1));

    const expectedRank = Number((rankSum[i] / iterations).toFixed(2));
    const rankP10 = percentileRank(i, 0.1);
    const rankP90 = percentileRank(i, 0.9);

    const meanT = timeSums[i] / iterations;
    const variance = Math.max(0.04, timeSqSums[i] / iterations - meanT * meanT);

    byHorseId.set(r.horseId, {
      iterations,
      seed,
      winProbPct: pWin,
      top2ProbPct: Number(pTop2.toFixed(1)),
      top3ProbPct: Number(pTop3.toFixed(1)),
      top4ProbPct: Number(pTop4.toFixed(1)),
      pWinCI: [pWinLow, pWinHigh],
      expectedRank,
      rankCI: [rankP10, rankP90],
      slowPaceWinPct:
        slowCount > 0 ? Number(((slowWins[i] / slowCount) * 100).toFixed(1)) : pWin,
      normalPaceWinPct:
        normCount > 0 ? Number(((normWins[i] / normCount) * 100).toFixed(1)) : pWin,
      fastPaceWinPct:
        hotCount > 0 ? Number(((hotWins[i] / hotCount) * 100).toFixed(1)) : pWin,
      expectedFinishTimeSec: Number(meanT.toFixed(2)),
      finishTimeStdSec: Number(Math.sqrt(variance).toFixed(2)),
    });
  });

  const mostLikely = [...runners]
    .sort((a, b) => {
      const sa = byHorseId.get(a.horseId)!;
      const sb = byHorseId.get(b.horseId)!;
      if (sb.winProbPct !== sa.winProbPct) return sb.winProbPct - sa.winProbPct;
      return (sa.expectedRank ?? 99) - (sb.expectedRank ?? 99);
    })
    .map((r) => r.horseId);

  return {
    seed,
    iterations,
    paceRegimeWeights: { slow: wSlow, normal: wNormal, hot: wHot },
    byHorseId,
    sampledOrders: {
      mostLikely,
      singleDraw: singleDrawOrder.length === n ? singleDrawOrder : mostLikely,
      randomDraw: randomDrawOrder.length === n ? randomDrawOrder : mostLikely,
    },
  };
}
