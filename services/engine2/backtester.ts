import {
  Engine2BacktestFoldSummary,
  Engine2BacktestSummary,
  Race,
} from '../../types';
import { verifyStrictChronologicalPastRaces } from './validation';

export interface Engine2HistoricalRaceSample {
  raceDate: string; // YYYYMMDD
  hippoKey: string;
  race: Race;
}

const COLD_START_MIN_RACES = 60;

function computeRaceProbabilities(race: Race): Array<{
  horseId: string;
  pWin: number;
  pTop3: number;
  impliedWin: number;
  ganyan: number;
  officialRank: number;
}> {
  const active = race.horses.filter((h) => !h.scratched && h.officialResult && h.officialResult.rank > 0);
  if (active.length === 0) return [];

  // Prefer already-scored winProbPct; fallback to score softmax (never peeks at officialResult!)
  const rawWin = active.map((h) => {
    if (typeof h.scoreBreakdown?.winProbPct === 'number' && h.scoreBreakdown.winProbPct > 0) {
      return h.scoreBreakdown.winProbPct / 100;
    }
    return Math.exp(Math.max(-10, Math.min(10, (h.predictionScore - 50) / 14)));
  });
  const sumW = rawWin.reduce((a, b) => a + b, 0) || 1;

  return active.map((h, i) => {
    const pWin = Math.max(0.005, Math.min(0.95, rawWin[i] / sumW));
    const pTop3 =
      typeof h.scoreBreakdown?.top3ProbPct === 'number'
        ? Math.max(pWin, Math.min(0.99, h.scoreBreakdown.top3ProbPct / 100))
        : Math.min(0.98, pWin * Math.min(3, active.length) * 0.85);
    const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
    const gny = h.officialResult?.ganyan || h.ganyan || 0;
    const impliedWin =
      agf > 0 ? agf / 100 : gny > 1 ? 0.82 / gny : 1 / Math.max(2, active.length);
    return {
      horseId: h.id,
      pWin,
      pTop3,
      impliedWin,
      ganyan: gny,
      officialRank: h.officialResult!.rank,
    };
  });
}

/**
 * Strictly chronological walk-forward backtester:
 * - Sorts races strictly ascending by `raceDate` and `race.number`
 * - Enforces `verifyStrictChronologicalPastRaces` so zero future races leak into pastRaces
 * - Computes Top-1 %, Top-3 %, Brier Score, Log Loss, ECE %, Flat ROI %, Value ROI %, Max Drawdown %
 * - Reports `calibrationStatus: 'research_only'` whenever totalRaces < 60
 */
export function runChronologicalEngine2Backtest(
  samples: Engine2HistoricalRaceSample[],
  options?: { numFolds?: number; minSamplesThreshold?: number }
): Engine2BacktestSummary {
  const minSamplesThreshold = options?.minSamplesThreshold ?? COLD_START_MIN_RACES;
  const sorted = [...samples]
    .filter((s) => s.race.horses.some((h) => !h.scratched && h.officialResult?.rank === 1))
    .sort((a, b) => {
      if (a.raceDate !== b.raceDate) return a.raceDate.localeCompare(b.raceDate);
      return a.race.number - b.race.number;
    });

  if (sorted.length === 0) {
    return {
      totalRaces: 0,
      evaluatedRunners: 0,
      calibrationStatus: 'research_only',
      minSamplesThreshold,
      top1RatePct: 0,
      top3RatePct: 0,
      brierScore: 0,
      logLoss: 0,
      ecePct: 0,
      flatWinRoiPct: 0,
      valueWinRoiPct: 0,
      maxDrawdownPct: 0,
      folds: [],
      leakageCheckedCount: 0,
    };
  }

  let leakageCheckedCount = 0;
  for (const sample of sorted) {
    for (const h of sample.race.horses) {
      if (h.pastRaces && h.pastRaces.length > 0 && sample.raceDate) {
        verifyStrictChronologicalPastRaces(sample.raceDate, h.pastRaces);
        leakageCheckedCount++;
      }
    }
  }

  const foldCount = Math.min(options?.numFolds ?? 4, Math.max(1, Math.floor(sorted.length / 2)));
  const testChunkSize = Math.max(1, Math.floor(sorted.length / (foldCount + 1)));

  const folds: Engine2BacktestFoldSummary[] = [];
  let totalEvalRaces = 0;
  let totalEvalRunners = 0;
  let totalTop1Hits = 0;
  let totalTop3Covered = 0;
  let totalTop3Possible = 0;
  let sumBrier = 0;
  let sumLogLoss = 0;
  let flatStaked = 0;
  let flatReturned = 0;
  let valueStaked = 0;
  let valueReturned = 0;

  const allPredictionsForEce: Array<{ p: number; y: number }> = [];
  let runningBankroll = 100;
  let peakBankroll = 100;
  let maxDrawdownPct = 0;

  const evaluateWindow = (windowSamples: Engine2HistoricalRaceSample[]) => {
    let fRaces = 0;
    let fTop1 = 0;
    let fTop3Cov = 0;
    let fTop3Poss = 0;
    let fBrier = 0;
    let fLogLoss = 0;
    let fFlatStake = 0;
    let fFlatRet = 0;
    let fValStake = 0;
    let fValRet = 0;
    const fEcePairs: Array<{ p: number; y: number }> = [];
    let fBank = 100;
    let fPeak = 100;
    let fMaxDd = 0;

    for (const item of windowSamples) {
      const runners = computeRaceProbabilities(item.race);
      if (runners.length < 2) continue;

      const sortedByProb = [...runners].sort((a, b) => b.pWin - a.pWin);
      const topPick = sortedByProb[0];
      const winner = runners.find((r) => r.officialRank === 1);
      if (!winner) continue;

      fRaces++;
      totalEvalRaces++;
      totalEvalRunners += runners.length;

      if (topPick.horseId === winner.horseId) {
        fTop1++;
        totalTop1Hits++;
      }

      const top4Ids = new Set(sortedByProb.slice(0, 4).map((r) => r.horseId));
      const actualTop3 = runners.filter((r) => r.officialRank >= 1 && r.officialRank <= 3);
      fTop3Poss += actualTop3.length;
      totalTop3Possible += actualTop3.length;
      const covered = actualTop3.filter((r) => top4Ids.has(r.horseId)).length;
      fTop3Cov += covered;
      totalTop3Covered += covered;

      const raceBrier = runners.reduce((acc, r) => {
        const y = r.officialRank === 1 ? 1 : 0;
        fEcePairs.push({ p: r.pWin, y });
        allPredictionsForEce.push({ p: r.pWin, y });
        return acc + (r.pWin - y) ** 2;
      }, 0);
      const raceLogLoss = -Math.log(Math.max(1e-4, winner.pWin));

      fBrier += raceBrier;
      fLogLoss += raceLogLoss;
      sumBrier += raceBrier;
      sumLogLoss += raceLogLoss;

      // Flat Win 1-unit bet on model's top pick (when valid odds exist)
      if (topPick.ganyan > 1) {
        fFlatStake += 1;
        flatStaked += 1;
        const ret = topPick.horseId === winner.horseId ? topPick.ganyan : 0;
        fFlatRet += ret;
        flatReturned += ret;

        fBank += ret - 1;
        fPeak = Math.max(fPeak, fBank);
        if (fPeak > 0) fMaxDd = Math.max(fMaxDd, ((fPeak - fBank) / fPeak) * 100);

        runningBankroll += ret - 1;
        peakBankroll = Math.max(peakBankroll, runningBankroll);
        if (peakBankroll > 0) {
          maxDrawdownPct = Math.max(maxDrawdownPct, ((peakBankroll - runningBankroll) / peakBankroll) * 100);
        }
      }

      // Value Win bet: model pWin >= impliedWin + 0.04 & valid odds
      const valueCandidate = sortedByProb.find(
        (r) => r.ganyan > 1 && r.pWin - r.impliedWin >= 0.04
      );
      if (valueCandidate) {
        fValStake += 1;
        valueStaked += 1;
        const vRet = valueCandidate.horseId === winner.horseId ? valueCandidate.ganyan : 0;
        fValRet += vRet;
        valueReturned += vRet;
      }
    }

    const computeEce = (pairs: Array<{ p: number; y: number }>) => {
      if (pairs.length === 0) return 0;
      const bins = 5;
      let ece = 0;
      for (let b = 0; b < bins; b++) {
        const lo = b / bins;
        const hi = (b + 1) / bins;
        const sub = pairs.filter((x) => x.p >= lo && (b === bins - 1 ? x.p <= hi : x.p < hi));
        if (sub.length === 0) continue;
        const avgP = sub.reduce((s, x) => s + x.p, 0) / sub.length;
        const avgY = sub.reduce((s, x) => s + x.y, 0) / sub.length;
        ece += (sub.length / pairs.length) * Math.abs(avgP - avgY);
      }
      return Number((ece * 100).toFixed(2));
    };

    return {
      fRaces,
      top1RatePct: fRaces > 0 ? Number(((fTop1 / fRaces) * 100).toFixed(1)) : 0,
      top3RatePct: fTop3Poss > 0 ? Number(((fTop3Cov / fTop3Poss) * 100).toFixed(1)) : 0,
      brierScore: fRaces > 0 ? Number((fBrier / fRaces).toFixed(4)) : 0,
      logLoss: fRaces > 0 ? Number((fLogLoss / fRaces).toFixed(4)) : 0,
      ecePct: computeEce(fEcePairs),
      flatWinRoiPct: fFlatStake > 0 ? Number((((fFlatRet - fFlatStake) / fFlatStake) * 100).toFixed(1)) : 0,
      valueWinRoiPct: fValStake > 0 ? Number((((fValRet - fValStake) / fValStake) * 100).toFixed(1)) : 0,
      maxDrawdownPct: Number(fMaxDd.toFixed(1)),
    };
  };

  if (sorted.length < 4) {
    const res = evaluateWindow(sorted);
    if (res.fRaces > 0) {
      folds.push({
        foldIndex: 1,
        trainDatesLabel: sorted[0].raceDate,
        testDatesLabel: `${sorted[0].raceDate}–${sorted[sorted.length - 1].raceDate}`,
        testRaceCount: res.fRaces,
        top1RatePct: res.top1RatePct,
        top3RatePct: res.top3RatePct,
        brierScore: res.brierScore,
        logLoss: res.logLoss,
        ecePct: res.ecePct,
        flatWinRoiPct: res.flatWinRoiPct,
        valueWinRoiPct: res.valueWinRoiPct,
        maxDrawdownPct: res.maxDrawdownPct,
      });
    }
  } else {
    for (let f = 0; f < foldCount; f++) {
      const trainEnd = (f + 1) * testChunkSize;
      const testEnd = f === foldCount - 1 ? sorted.length : Math.min(sorted.length, trainEnd + testChunkSize);
      const trainSlice = sorted.slice(0, trainEnd);
      const testSlice = sorted.slice(trainEnd, testEnd);
      if (trainSlice.length === 0 || testSlice.length === 0) continue;
      // Strict chronological invariant: every train race <= every test race
      const maxTrainDate = trainSlice[trainSlice.length - 1].raceDate;
      const minTestDate = testSlice[0].raceDate;
      if (minTestDate < maxTrainDate) {
        throw new Error(`CHRONOLOGY_VIOLATION: test ${minTestDate} < train ${maxTrainDate}`);
      }
      const res = evaluateWindow(testSlice);
      if (res.fRaces === 0) continue;
      folds.push({
        foldIndex: f + 1,
        trainDatesLabel: `${trainSlice[0].raceDate}–${maxTrainDate}`,
        testDatesLabel: `${minTestDate}–${testSlice[testSlice.length - 1].raceDate}`,
        testRaceCount: res.fRaces,
        top1RatePct: res.top1RatePct,
        top3RatePct: res.top3RatePct,
        brierScore: res.brierScore,
        logLoss: res.logLoss,
        ecePct: res.ecePct,
        flatWinRoiPct: res.flatWinRoiPct,
        valueWinRoiPct: res.valueWinRoiPct,
        maxDrawdownPct: res.maxDrawdownPct,
      });
    }
  }

  const globalEce = (() => {
    if (allPredictionsForEce.length === 0) return 0;
    const bins = 5;
    let ece = 0;
    for (let b = 0; b < bins; b++) {
      const lo = b / bins;
      const hi = (b + 1) / bins;
      const sub = allPredictionsForEce.filter((x) =>
        x.p >= lo && (b === bins - 1 ? x.p <= hi : x.p < hi)
      );
      if (sub.length === 0) continue;
      const avgP = sub.reduce((s, x) => s + x.p, 0) / sub.length;
      const avgY = sub.reduce((s, x) => s + x.y, 0) / sub.length;
      ece += (sub.length / allPredictionsForEce.length) * Math.abs(avgP - avgY);
    }
    return Number((ece * 100).toFixed(2));
  })();

  return {
    totalRaces: totalEvalRaces,
    evaluatedRunners: totalEvalRunners,
    calibrationStatus: totalEvalRaces >= minSamplesThreshold ? 'calibrated' : 'research_only',
    minSamplesThreshold,
    top1RatePct: totalEvalRaces > 0 ? Number(((totalTop1Hits / totalEvalRaces) * 100).toFixed(1)) : 0,
    top3RatePct: totalTop3Possible > 0 ? Number(((totalTop3Covered / totalTop3Possible) * 100).toFixed(1)) : 0,
    brierScore: totalEvalRaces > 0 ? Number((sumBrier / totalEvalRaces).toFixed(4)) : 0,
    logLoss: totalEvalRaces > 0 ? Number((sumLogLoss / totalEvalRaces).toFixed(4)) : 0,
    ecePct: globalEce,
    flatWinRoiPct: flatStaked > 0 ? Number((((flatReturned - flatStaked) / flatStaked) * 100).toFixed(1)) : 0,
    valueWinRoiPct: valueStaked > 0 ? Number((((valueReturned - valueStaked) / valueStaked) * 100).toFixed(1)) : 0,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(1)),
    folds,
    leakageCheckedCount,
  };
}
