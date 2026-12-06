/**
 * selfcal/audit.ts — Self-scoring & integrity auditing:
 * scorecard, segmentReport, groupAblation, PSI drift, standardized Page–Hinkley,
 * placeboLeak, timeShiftLeakCheck, canaryDeterminismCheck, and surpriseErrorClusters.
 */

import { ParamStore } from './registry';
import { PerRaceLoss } from './optimize';
import {
  RaceOutcome,
  bootstrapCI,
  brier,
  ece,
  fitLogitCalibrator,
  meanLogLoss,
  mrr,
  mulberry32,
  pairedDiffCI,
  topKCoverage,
} from './metrics';

export interface Scorecard {
  n: number;
  logLoss: number;
  brier: number;
  ece: number;
  top1: number;
  top3: number;
  top4: number;
  mrr: number;
  vsUniform: number;
  vsMarket?: {
    mean: number;
    lo: number;
    hi: number;
    verdict: 'MODEL_BETTER' | 'MARKET_BETTER' | 'NO_DIFFERENCE';
  };
}

export function scorecard(model: RaceOutcome[], market?: RaceOutcome[]): Scorecard {
  const uni: RaceOutcome[] = model.map((r) => ({
    p: r.p.map(() => 1 / Math.max(1, r.p.length)),
    winner: r.winner,
  }));
  const llModel = meanLogLoss(model);
  const sc: Scorecard = {
    n: model.length,
    logLoss: llModel,
    brier: brier(model),
    ece: ece(model).ece,
    top1: topKCoverage(model, 1),
    top3: topKCoverage(model, 3),
    top4: topKCoverage(model, 4),
    mrr: mrr(model),
    vsUniform: llModel - meanLogLoss(uni),
  };
  if (market && market.length === model.length && model.length > 0) {
    const d = pairedDiffCI(model, market);
    sc.vsMarket = {
      ...d,
      verdict: d.hi < 0 ? 'MODEL_BETTER' : d.lo > 0 ? 'MARKET_BETTER' : 'NO_DIFFERENCE',
    };
  }
  return sc;
}

export interface SegmentRow {
  segment: string;
  n: number;
  logLoss: number;
  slope: number;
  shrunkSlope: number;
  flag: 'OK' | 'OVERCONFIDENT' | 'UNDERCONFIDENT' | 'WORSE_THAN_OVERALL' | 'TOO_FEW';
}

export function segmentReport(
  outcomes: RaceOutcome[],
  seg: (i: number) => string,
  minN = 60,
  slopeTol = 0.2,
  shrinkN0 = 45
): SegmentRow[] {
  const by = new Map<string, number[]>();
  outcomes.forEach((_, i) => {
    const k = seg(i);
    const list = by.get(k) ?? [];
    list.push(i);
    by.set(k, list);
  });

  const overallPs: number[] = [];
  const overallYs: number[] = [];
  outcomes.forEach((r) =>
    r.p.forEach((p, j) => {
      overallPs.push(p);
      overallYs.push(j === r.winner ? 1 : 0);
    })
  );
  const overallSlope = overallPs.length > 0 ? fitLogitCalibrator(overallPs, overallYs, 220, 0.4, 1e-3).b : 1;
  const overall = meanLogLoss(outcomes);

  const rows: SegmentRow[] = [];
  for (const [segment, idx] of by) {
    const rs = idx.map((i) => outcomes[i]);
    if (rs.length < minN) {
      rows.push({
        segment,
        n: rs.length,
        logLoss: NaN,
        slope: NaN,
        shrunkSlope: overallSlope,
        flag: 'TOO_FEW',
      });
      continue;
    }

    const ps: number[] = [];
    const ys: number[] = [];
    rs.forEach((r) =>
      r.p.forEach((p, j) => {
        ps.push(p);
        ys.push(j === r.winner ? 1 : 0);
      })
    );
    const slope = fitLogitCalibrator(ps, ys, 300, 0.5, 0).b;
    const shrunkSlope = (rs.length * slope + shrinkN0 * overallSlope) / (rs.length + shrinkN0);
    const ll = meanLogLoss(rs);
    const ci = bootstrapCI(
      rs.map((r) => -Math.log(Math.max(r.p[r.winner] ?? 0, 1e-9))),
      400,
      5
    );

    const flag: SegmentRow['flag'] =
      slope < 1 - slopeTol
        ? 'OVERCONFIDENT'
        : slope > 1 + slopeTol
          ? 'UNDERCONFIDENT'
          : ci.lo > overall
            ? 'WORSE_THAN_OVERALL'
            : 'OK';

    rows.push({ segment, n: rs.length, logLoss: ll, slope, shrunkSlope, flag });
  }
  return rows.sort((a, b) => b.n - a.n);
}

export interface AblationRow {
  group: string;
  deltaLoss: number;
  lo: number;
  hi: number;
  verdict: 'USEFUL' | 'USELESS' | 'HARMFUL';
}

export function groupAblation(
  store: ParamStore,
  loss: PerRaceLoss,
  B = 600,
  groupsFilter?: string[]
): AblationRow[] {
  const base = loss(store);
  const groups = groupsFilter || store.groups();
  return groups
    .map((g) => {
      const off = loss(store.neutralize(g));
      const d = bootstrapCI(
        off.map((x, i) => x - base[i]),
        B,
        3
      );
      const verdict: AblationRow['verdict'] =
        d.lo > 0 ? 'USEFUL' : d.hi < 0 ? 'HARMFUL' : 'USELESS';
      return { group: g, deltaLoss: d.mean, lo: d.lo, hi: d.hi, verdict };
    })
    .sort((a, b) => b.deltaLoss - a.deltaLoss);
}

/**
 * Population Stability Index (<0.1 calm, 0.1..0.25 warn, >0.25 alarm).
 */
export function psi(expected: number[], actual: number[], bins = 10): number {
  if (expected.length < 4 || actual.length < 4) return 0;
  const s = [...expected].sort((a, b) => a - b);
  const cuts = Array.from(
    { length: bins - 1 },
    (_, i) => s[Math.min(s.length - 1, Math.floor(((i + 1) / bins) * s.length))]
  );
  const hist = (arr: number[]) => {
    const h = new Array<number>(bins).fill(0);
    for (const v of arr) {
      let b = 0;
      while (b < cuts.length && v > cuts[b]) b++;
      h[b]++;
    }
    return h.map((c) => Math.max(c / arr.length, 1e-4));
  };
  const e = hist(expected);
  const a = hist(actual);
  return e.reduce((t, ei, i) => t + (a[i] - ei) * Math.log(a[i] / ei), 0);
}

/**
 * Standardized Page–Hinkley detector relative to reference (validation) loss distribution.
 */
export class PageHinkley {
  private n = 0;
  private m = 0;
  private mMin = 0;
  private maxStat = 0;
  private mu: number;
  private sd: number;

  constructor(ref: number[], private k = 0.5, private h = 20) {
    const arr = ref.length > 0 ? ref : [0];
    this.mu = arr.reduce((a, b) => a + b, 0) / arr.length;
    const variance =
      arr.reduce((a, b) => a + (b - this.mu) ** 2, 0) / Math.max(1, arr.length - 1);
    this.sd = Math.sqrt(variance) || 1;
  }

  add(x: number): boolean {
    this.n++;
    this.m += (x - this.mu) / this.sd - this.k;
    this.mMin = Math.min(this.mMin, this.m);
    const stat = this.m - this.mMin;
    if (stat > this.maxStat) this.maxStat = stat;
    return stat > this.h;
  }

  getMaxStat(): number {
    return Number(this.maxStat.toFixed(3));
  }

  getSampleCount(): number {
    return this.n;
  }
}

export function permuteWinners<T extends { winner: number; n: number }>(
  rs: T[],
  seed = 1
): T[] {
  const r = mulberry32(seed);
  return rs.map((x) => ({ ...x, winner: Math.floor(r() * Math.max(1, x.n)) }));
}

export function placeboLeak(
  candidateLoss: number[],
  nullLoss: number[],
  B = 600
): { leak: boolean; diff: { mean: number; lo: number; hi: number } } {
  if (candidateLoss.length === 0 || candidateLoss.length !== nullLoss.length) {
    return { leak: false, diff: { mean: 0, lo: 0, hi: 0 } };
  }
  const d = bootstrapCI(
    candidateLoss.map((x, i) => x - nullLoss[i]),
    B,
    9
  );
  return { leak: d.hi < 0, diff: d };
}

/**
 * Time-shift leak check: shifting predicted probability distributions by +1 race
 * should yield zero meaningful gain against the uniform null model.
 */
export function timeShiftLeakCheck(
  outcomes: RaceOutcome[],
  B = 400
): { leak: boolean; gain: number; diff: { mean: number; lo: number; hi: number } } {
  if (outcomes.length < 6) {
    return { leak: false, gain: 0, diff: { mean: 0, lo: 0, hi: 0 } };
  }
  const shiftedLoss: number[] = [];
  const nullLoss: number[] = [];
  for (let i = 0; i < outcomes.length; i++) {
    const nextRace = outcomes[(i + 1) % outcomes.length];
    const target = outcomes[i];
    const pShifted =
      target.winner < nextRace.p.length
        ? Math.max(nextRace.p[target.winner] ?? 0, 1e-9)
        : 1 / Math.max(1, target.p.length);
    shiftedLoss.push(-Math.log(pShifted));
    nullLoss.push(Math.log(Math.max(2, target.p.length)));
  }
  const diff = bootstrapCI(
    shiftedLoss.map((x, i) => x - nullLoss[i]),
    B,
    29
  );
  return {
    leak: diff.hi < -0.02,
    gain: Number((-diff.mean).toFixed(4)),
    diff,
  };
}

/**
 * Automated Root-Cause Surprisal Error Clustering (Constitution Section 8).
 * Clusters top-10% highest-surprisal races (`-log p_winner`) by metadata tags and reports lift.
 */
export function surpriseErrorClusters<T extends { clusterTags: string[] }>(
  items: T[],
  outcomes: RaceOutcome[]
): Array<{ cluster: string; raceCount: number; meanSurprisal: number; lift: number }> {
  if (items.length < 10 || items.length !== outcomes.length) return [];
  const surprisals = outcomes.map((o) => -Math.log(Math.max(o.p[o.winner] ?? 0, 1e-9)));
  const sorted = [...surprisals].sort((a, b) => a - b);
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];

  const tailFlags = surprisals.map((s) => s >= p90);
  const baseTailRate = tailFlags.filter(Boolean).length / items.length;
  if (baseTailRate <= 0) return [];

  const stats = new Map<string, { count: number; tailCount: number; sumSurp: number }>();
  items.forEach((item, idx) => {
    const isTail = tailFlags[idx];
    const s = surprisals[idx];
    item.clusterTags.forEach((tag) => {
      const prev = stats.get(tag) || { count: 0, tailCount: 0, sumSurp: 0 };
      prev.count += 1;
      if (isTail) prev.tailCount += 1;
      prev.sumSurp += s;
      stats.set(tag, prev);
    });
  });

  return Array.from(stats.entries())
    .filter(([, v]) => v.count >= 3 && v.tailCount >= 2)
    .map(([cluster, v]) => {
      const tagTailRate = v.tailCount / v.count;
      return {
        cluster,
        raceCount: v.tailCount,
        meanSurprisal: Number((v.sumSurp / v.count).toFixed(2)),
        lift: Number((tagTailRate / baseTailRate).toFixed(2)),
      };
    })
    .filter((x) => x.lift >= 1.15)
    .sort((a, b) => b.lift - a.lift)
    .slice(0, 6);
}
