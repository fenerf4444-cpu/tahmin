/**
 * selfcal/optimize.ts — Model-independent calibration optimizer.
 * Input: ParamStore -> per-race log-loss vector (lower is better).
 * Includes trust-region bounds, prior regularization (lambda / N_eff),
 * single-parameter parsimony reversion, and Bonferroni-adjusted out-of-sample bootstrap gate.
 */

import { ParamStore } from './registry';
import { bootstrapCI, mulberry32, normalSample } from './metrics';

export type PerRaceLoss = (p: ParamStore) => number[];

const mean = (a: number[]): number => (a.length > 0 ? a.reduce((s, v) => s + v, 0) / a.length : 0);

export interface CalOpts {
  stages: number[];
  maxPasses: number;
  lambda: number;
  trust: number;
  randomDirs: number;
  minImprove: number;
  seed: number;
  lockedKeys?: string[];
}

export const defaultCal: CalOpts = {
  stages: [4, 2, 1, 0.5],
  maxPasses: 6,
  lambda: 1,
  trust: 2.5,
  randomDirs: 12,
  minImprove: 1e-6,
  seed: 11,
};

export interface SearchResult {
  store: ParamStore;
  objBefore: number;
  objAfter: number;
  evals: number;
}

/**
 * Regularized Pattern Search: coordinate steps + conjugate random directions + trust region.
 */
export function patternSearch(
  start: ParamStore,
  trainLoss: PerRaceLoss,
  o: CalOpts = defaultCal
): SearchResult {
  const rng = mulberry32(o.seed);
  let evals = 0;
  const nEff = Math.max(1, trainLoss(start).length);
  const obj = (p: ParamStore) => {
    evals++;
    return mean(trainLoss(p)) + p.penalty(o.lambda, nEff);
  };

  let cur = start.clone();
  let best = obj(cur);
  const objBefore = best;

  const locked = new Set(o.lockedKeys || []);
  const free = start.keys({ free: true }).filter((k) => !locked.has(k));

  const within = (k: string, x: number): boolean => {
    const s = start.specs.get(k)!;
    return Math.abs(x - start.get(k)) <= o.trust * s.priorSd + 1e-12;
  };

  for (const mult of o.stages) {
    for (let pass = 0; pass < o.maxPasses; pass++) {
      let improved = false;
      for (const k of free) {
        const s = start.specs.get(k)!;
        if (s.step <= 0) continue;
        for (const dir of [1, -1]) {
          const x = cur.get(k) + dir * mult * s.step;
          if (!within(k, x)) continue;
          const c = cur.clone();
          c.set(k, x);
          const v = obj(c);
          if (v < best - o.minImprove) {
            best = v;
            cur = c;
            improved = true;
            break;
          }
        }
      }

      for (let d = 0; d < o.randomDirs && free.length > 1; d++) {
        const c = cur.clone();
        let any = false;
        for (const k of free) {
          const s = start.specs.get(k)!;
          if (s.step <= 0) continue;
          const x = cur.get(k) + normalSample(rng) * 0.5 * mult * s.step;
          if (within(k, x)) {
            c.set(k, x);
            any = true;
          }
        }
        if (any) {
          const v = obj(c);
          if (v < best - o.minImprove) {
            best = v;
            cur = c;
            improved = true;
          }
        }
      }

      if (!improved) break;
    }
  }

  cur.version = start.version + 1;
  return { store: cur, objBefore, objAfter: best, evals };
}

export interface ValidationGateOpts {
  nTrials: number;
  B: number;
  alpha: number;
  minRaces: number;
}

export interface ValidatedResult {
  candidate: ParamStore;
  accepted: boolean;
  reason: string;
  trainBefore: number;
  trainAfter: number;
  valBefore: number;
  valAfter: number;
  valDiff: { mean: number; lo: number; hi: number };
  reverted: string[];
  changes: Array<{ key: string; from: number; to: number; deltaLogLossIfReverted?: number }>;
}

/**
 * Calibrate on trainLoss -> validate strictly out-of-sample on valLoss ->
 * revert unnecessary parameters via parsimony -> enforce Bonferroni-adjusted bootstrap CI gate.
 */
export function calibrateWithValidation(
  start: ParamStore,
  trainLoss: PerRaceLoss,
  valLoss: PerRaceLoss,
  o: CalOpts = defaultCal,
  gate: ValidationGateOpts = { nTrials: 1, B: 1000, alpha: 0.05, minRaces: 150 }
): ValidatedResult {
  const sr = patternSearch(start, trainLoss, o);
  let cand = sr.store;
  const vBase = valLoss(start);
  const vCandMeanInit = mean(valLoss(cand));
  void vCandMeanInit;

  // Parsimony: try reverting each changed parameter one by one on validation loss
  const reverted: string[] = [];
  const revertImpact = new Map<string, number>();

  for (const d of cand.diff(start)) {
    const t = cand.clone();
    t.set(d.key, d.from);
    const lossWithCand = mean(valLoss(cand));
    const lossWithRevert = mean(valLoss(t));
    if (lossWithRevert <= lossWithCand + 1e-5) {
      cand = t;
      reverted.push(d.key);
    } else {
      revertImpact.set(d.key, Number((lossWithRevert - lossWithCand).toFixed(5)));
    }
  }

  const vNew = valLoss(cand);
  const diffs = vNew.map((x, i) => x - vBase[i]);
  const adjustedAlpha = gate.alpha / Math.max(1, gate.nTrials);
  const ci = bootstrapCI(diffs, gate.B, o.seed, adjustedAlpha);
  const changes = cand.diff(start).map((c) => ({
    ...c,
    deltaLogLossIfReverted: revertImpact.get(c.key),
  }));

  const ok = vBase.length >= gate.minRaces && changes.length > 0 && ci.hi < 0;
  const reason = ok
    ? 'Doğrulama log-loss iyileşmesi istatistiksel olarak anlamlı (çoklu-deneme düzeltmeli).'
    : vBase.length < gate.minRaces
      ? `Yetersiz doğrulama örneği (${vBase.length}/${gate.minRaces})`
      : changes.length === 0
        ? 'Değişiklik gerekmedi (parsimony)'
        : `Doğrulama iyileşmesi anlamlı değil, CI [${ci.lo.toFixed(4)}, ${ci.hi.toFixed(4)}]`;

  return {
    candidate: cand,
    accepted: ok,
    reason,
    trainBefore: sr.objBefore,
    trainAfter: sr.objAfter,
    valBefore: mean(vBase),
    valAfter: mean(vNew),
    valDiff: ci,
    reverted,
    changes,
  };
}
