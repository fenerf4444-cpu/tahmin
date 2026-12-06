/**
 * selfcal/metrics.ts — Proper scoring rules, seeded RNG, calibration fitters, and race-clustered bootstrap CI.
 * Rule: Only proper scoring rules (log-loss, Brier) are used as optimization targets;
 * Top-K coverage and MRR are strictly reporting diagnostics.
 */

export interface RaceOutcome {
  p: number[]; // Normalized win probabilities summing to 1 across runners in the race
  winner: number; // 0-based index of the official winner
}

export interface BootstrapCIResult {
  mean: number;
  lo: number;
  hi: number;
}

export interface EceBucket {
  rangeLabel: string;
  predictedAvg: number;
  actualRate: number;
  count: number;
}

export interface EceResult {
  ece: number;
  buckets: EceBucket[];
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalSample(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

export function gumbelSample(rng: () => number): number {
  const u = Math.min(1 - 1e-12, Math.max(1e-12, rng()));
  return -Math.log(-Math.log(u));
}

export function softmaxProbs(logits: number[], temperature = 1.0): number[] {
  if (logits.length === 0) return [];
  const t = Math.max(0.05, temperature);
  const maxL = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(Math.max(-30, Math.min(30, (l - maxL) / t))));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

export function meanLogLoss(outcomes: RaceOutcome[]): number {
  if (outcomes.length === 0) return 0;
  let total = 0;
  for (const r of outcomes) {
    const pWin = Math.max(r.p[r.winner] ?? 0, 1e-9);
    total += -Math.log(pWin);
  }
  return total / outcomes.length;
}

export function brier(outcomes: RaceOutcome[]): number {
  if (outcomes.length === 0) return 0;
  let total = 0;
  for (const r of outcomes) {
    let raceSq = 0;
    for (let i = 0; i < r.p.length; i++) {
      const y = i === r.winner ? 1 : 0;
      const diff = (r.p[i] ?? 0) - y;
      raceSq += diff * diff;
    }
    total += raceSq;
  }
  return total / outcomes.length;
}

export function ece(outcomes: RaceOutcome[], bins = 10): EceResult {
  const bucketData = Array.from({ length: bins }, (_, idx) => ({
    lo: idx / bins,
    hi: (idx + 1) / bins,
    sumP: 0,
    sumY: 0,
    count: 0,
  }));

  let totalRunners = 0;
  for (const r of outcomes) {
    for (let i = 0; i < r.p.length; i++) {
      const p = Math.min(1, Math.max(0, r.p[i] ?? 0));
      const y = i === r.winner ? 1 : 0;
      const bIdx = Math.min(bins - 1, Math.floor(p * bins));
      bucketData[bIdx].sumP += p;
      bucketData[bIdx].sumY += y;
      bucketData[bIdx].count += 1;
      totalRunners += 1;
    }
  }

  let totalEce = 0;
  const buckets: EceBucket[] = bucketData
    .filter((b) => b.count > 0)
    .map((b) => {
      const predAvg = b.sumP / b.count;
      const actualRate = b.sumY / b.count;
      totalEce += (b.count / Math.max(1, totalRunners)) * Math.abs(predAvg - actualRate);
      return {
        rangeLabel: `%${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)}`,
        predictedAvg: predAvg,
        actualRate,
        count: b.count,
      };
    });

  return { ece: totalEce, buckets };
}

export function topKCoverage(outcomes: RaceOutcome[], k: number): number {
  if (outcomes.length === 0) return 0;
  let hits = 0;
  for (const r of outcomes) {
    const sorted = r.p
      .map((prob, idx) => ({ prob, idx }))
      .sort((a, b) => b.prob - a.prob)
      .slice(0, k);
    if (sorted.some((item) => item.idx === r.winner)) {
      hits += 1;
    }
  }
  return hits / outcomes.length;
}

export function mrr(outcomes: RaceOutcome[]): number {
  if (outcomes.length === 0) return 0;
  let sum = 0;
  for (const r of outcomes) {
    const ranked = r.p
      .map((prob, idx) => ({ prob, idx }))
      .sort((a, b) => b.prob - a.prob);
    const rankPos = ranked.findIndex((item) => item.idx === r.winner);
    sum += rankPos >= 0 ? 1 / (rankPos + 1) : 0;
  }
  return sum / outcomes.length;
}

export function bootstrapCI(
  values: number[],
  B = 600,
  seed = 11,
  alpha = 0.05
): BootstrapCIResult {
  if (values.length === 0) return { mean: 0, lo: 0, hi: 0 };
  const n = values.length;
  const meanVal = values.reduce((a, b) => a + b, 0) / n;
  if (n === 1) return { mean: meanVal, lo: meanVal, hi: meanVal };

  const rng = mulberry32(seed);
  const resamples = Math.max(50, B);
  const means = new Float64Array(resamples);

  for (let b = 0; b < resamples; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      s += values[Math.floor(rng() * n)];
    }
    means[b] = s / n;
  }

  means.sort();
  const safeAlpha = Math.min(0.49, Math.max(1e-5, alpha));
  const loIdx = Math.max(0, Math.min(resamples - 1, Math.floor((safeAlpha / 2) * resamples)));
  const hiIdx = Math.max(0, Math.min(resamples - 1, Math.ceil((1 - safeAlpha / 2) * resamples) - 1));
  return {
    mean: meanVal,
    lo: means[loIdx],
    hi: means[hiIdx],
  };
}

export function pairedDiffCI(
  model: RaceOutcome[],
  baseline: RaceOutcome[],
  B = 600,
  seed = 17,
  alpha = 0.05
): BootstrapCIResult {
  const n = Math.min(model.length, baseline.length);
  if (n === 0) return { mean: 0, lo: 0, hi: 0 };
  const diffs: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const lm = -Math.log(Math.max(model[i].p[model[i].winner] ?? 0, 1e-9));
    const lb = -Math.log(Math.max(baseline[i].p[baseline[i].winner] ?? 0, 1e-9));
    diffs[i] = lm - lb;
  }
  return bootstrapCI(diffs, B, seed, alpha);
}

/**
 * Fits logistic calibration model: logit(y) ~ a + b * logit(p).
 * Returns slope `b` and intercept `a` via damped Newton/gradient steps with gentle L2.
 */
export function fitLogitCalibrator(
  ps: number[],
  ys: number[],
  iters = 250,
  lr = 0.25,
  l2 = 1e-3
): { a: number; b: number } {
  if (ps.length === 0 || ps.length !== ys.length) return { a: 0, b: 1 };
  const xs = ps.map((p) => {
    const clamped = Math.min(1 - 1e-6, Math.max(1e-6, p));
    return Math.log(clamped / (1 - clamped));
  });

  let a = 0;
  let b = 1;
  const n = xs.length;

  for (let iter = 0; iter < iters; iter++) {
    let gradA = 0;
    let gradB = l2 * (b - 1);
    for (let i = 0; i < n; i++) {
      const z = Math.max(-20, Math.min(20, a + b * xs[i]));
      const pred = 1 / (1 + Math.exp(-z));
      const err = pred - ys[i];
      gradA += err;
      gradB += err * xs[i];
    }
    const step = lr / (1 + iter * 0.02);
    a -= (step * gradA) / n;
    b -= (step * gradB) / n;
    b = Math.max(0.05, Math.min(4.0, b));
    a = Math.max(-5.0, Math.min(5.0, a));
  }
  return { a, b };
}

/**
 * Closed-form / 1D golden-section temperature scaling on race logits.
 */
export function fitTemperature(
  raceLogits: number[][],
  winners: number[],
  lo = 0.45,
  hi = 2.5
): { temperature: number; logLoss: number } {
  if (raceLogits.length === 0) return { temperature: 1.0, logLoss: 0 };
  const evalT = (t: number) => {
    let sum = 0;
    for (let i = 0; i < raceLogits.length; i++) {
      const probs = softmaxProbs(raceLogits[i], t);
      sum += -Math.log(Math.max(probs[winners[i]] ?? 0, 1e-9));
    }
    return sum / raceLogits.length;
  };

  let a = lo;
  let b = hi;
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = evalT(c);
  let fd = evalT(d);

  for (let iter = 0; iter < 32; iter++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = evalT(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = evalT(d);
    }
  }
  const bestT = (a + b) / 2;
  return { temperature: Number(bestT.toFixed(4)), logLoss: evalT(bestT) };
}

/**
 * Pool Adjacent Violators (PAV) isotonic calibration mapping predicted probs -> calibrated probs.
 */
export function fitIsotonicPAV(
  ps: number[],
  ys: number[]
): Array<{ xMax: number; value: number }> {
  if (ps.length === 0 || ps.length !== ys.length) return [];
  const sorted = ps
    .map((x, idx) => ({ x, y: ys[idx] }))
    .sort((a, b) => a.x - b.x);

  const blocks: Array<{ xMin: number; xMax: number; sumY: number; count: number }> = [];
  for (const item of sorted) {
    blocks.push({ xMin: item.x, xMax: item.x, sumY: item.y, count: 1 });
    while (blocks.length >= 2) {
      const last = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (prev.sumY / prev.count <= last.sumY / last.count) break;
      prev.xMax = Math.max(prev.xMax, last.xMax);
      prev.sumY += last.sumY;
      prev.count += last.count;
      blocks.pop();
    }
  }

  return blocks.map((b) => ({
    xMax: b.xMax,
    value: b.sumY / b.count,
  }));
}

export function applyIsotonicPAV(
  p: number,
  blocks: Array<{ xMax: number; value: number }>
): number {
  if (blocks.length === 0) return p;
  for (const blk of blocks) {
    if (p <= blk.xMax) return blk.value;
  }
  return blocks[blocks.length - 1].value;
}
