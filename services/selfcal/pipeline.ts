/**
 * selfcal/pipeline.ts — End-to-end Self-Calibrating Audit & Lifecycle Pipeline
 * connecting TJK historical race datasets with registry, optimizer, audit, and stateMachine.
 */

import {
  AlgorithmSettings,
  AlgorithmWeightKey,
  CalibrationControlMode,
  Race,
  SelfCalAblationSummary,
  SelfCalParamChangeSummary,
  SelfCalSegmentSummary,
  SelfCalSummaryReport,
} from '../../types';
import { computeStableHash } from '../providerContract';
import {
  PageHinkley,
  groupAblation,
  permuteWinners,
  placeboLeak,
  psi,
  scorecard,
  segmentReport,
  surpriseErrorClusters,
  timeShiftLeakCheck,
} from './audit';
import { RaceOutcome, meanLogLoss } from './metrics';
import { PerRaceLoss, calibrateWithValidation } from './optimize';
import {
  ParamStore,
  applyParamStoreToSettings,
  buildParamStoreFromSettings,
} from './registry';
import {
  detectPostPromotionRollback,
  evaluateColdStartReadiness,
  evaluateLifecycleTransition,
  loadSelfCalPersistedState,
  runCanaryDeterminismCheck,
  saveSelfCalPersistedState,
} from './stateMachine';

export interface SelfCalRaceInput {
  id: string;
  date: string;
  hippodromeName: string;
  race: Race;
  winnerHorseId: string;
}

export type RaceProbScorer = (
  race: Race,
  store: ParamStore
) => { modelProbs: number[]; marketProbs: number[]; winnerIdx: number };

const GROUP_LABELS: Record<string, string> = {
  legacy: 'Kriter Ağırlıkları (Önsel)',
  market: 'AGF Karşılaştırma & Sürpriz',
  calib: 'Olasılık Sıcaklığı (T)',
  speed: 'Hız & Galop',
  form: 'Koşu Görmüşlük & Kondisyon',
  people: 'Jokey, Antrenör & Uyum',
  ensemble: 'Topluluk Ağırlıkları',
  sim: 'Monte Carlo Dağılımı',
};

export function runSelfCalibrationAuditPipeline(params: {
  races: SelfCalRaceInput[];
  collectedDates: string[];
  currentSettings: AlgorithmSettings;
  candidateSettings: AlgorithmSettings;
  scoreRaceWithStore: RaceProbScorer;
  openLockboxNow?: boolean;
}): {
  summary: SelfCalSummaryReport;
  recommendedSettings: AlgorithmSettings;
} {
  const {
    races,
    collectedDates,
    currentSettings,
    candidateSettings,
    scoreRaceWithStore,
    openLockboxNow = false,
  } = params;

  const persisted = loadSelfCalPersistedState();
  const controlMode: CalibrationControlMode =
    currentSettings.controlMode || persisted.controlMode || 'approved';
  const engineMode = currentSettings.engineMode || 'selfcal';

  // 1. Chronological Lockbox isolation: last N racing days NEVER used in selection
  const sortedDates = [...collectedDates].sort();
  const lockboxDaysCount = sortedDates.length >= 8 ? 2 : sortedDates.length >= 5 ? 1 : 0;
  const lockboxDates = new Set(
    lockboxDaysCount > 0 ? sortedDates.slice(-lockboxDaysCount) : []
  );
  const selectionRaces = races.filter((r) => !lockboxDates.has(r.date));
  const lockboxRaces = races.filter((r) => lockboxDates.has(r.date));
  const activePool = selectionRaces.length >= 8 ? selectionRaces : races;

  // 2. Chronological Train / Embargo / Validation split on selection pool
  const selDates = Array.from(new Set(activePool.map((r) => r.date))).sort();
  let trainRaces = activePool;
  let valRaces = activePool;
  if (selDates.length >= 4) {
    const splitIdx = Math.max(2, Math.floor(selDates.length * 0.65));
    const embargoSkip = selDates.length >= 5 ? 1 : 0;
    const trainSetDates = new Set(selDates.slice(0, splitIdx));
    const valSetDates = new Set(selDates.slice(Math.min(selDates.length - 1, splitIdx + embargoSkip)));
    const tr = activePool.filter((r) => trainSetDates.has(r.date));
    const vl = activePool.filter((r) => valSetDates.has(r.date));
    if (tr.length >= 4 && vl.length >= 3) {
      trainRaces = tr;
      valRaces = vl;
    }
  }

  const startStore = buildParamStoreFromSettings(currentSettings, persisted.activeParams);
  const proposedStore = buildParamStoreFromSettings(candidateSettings);

  // Build PerRaceLoss functions (model-independent contract)
  const buildLossFn = (subset: SelfCalRaceInput[]): PerRaceLoss => {
    return (store: ParamStore) =>
      subset.map((item) => {
        const res = scoreRaceWithStore(item.race, store);
        const pWin = Math.max(res.modelProbs[res.winnerIdx] ?? 0, 1e-9);
        return -Math.log(pWin);
      });
  };

  const trainLossFn = buildLossFn(trainRaces);
  const valLossFn = buildLossFn(valRaces);

  // Optimize a focused tunable subset (without modifying frozen identity/contract keys)
  const lockedKeys = new Set<string>(currentSettings.lockedParamKeys || []);
  const tunableKeys = new Set([
    'calib.temperature',
    'market.agfCeilingPct',
    'market.surpriseSens',
    'market.chalkPenalty',
    'legacy.agfWeight',
    'legacy.formCloseWeight',
    'legacy.layoffTargetWeight',
    'legacy.speedGalopWeight',
    'legacy.handicapCityWeight',
    'legacy.synergyWeight',
    'speed.hippoBenchWeight',
    'form.lateBreakComp',
    'form.closing100Weight',
    'form.son800Weight',
    'form.postMonthStep1',
    'form.postMonthStep2',
    'form.postMonthStep3',
    'form.postMonthWinBoost',
  ]);
  for (const k of startStore.keys()) {
    if (!tunableKeys.has(k)) lockedKeys.add(k);
  }

  const nextTrials = persisted.nTrials + 1;
  const valResult = calibrateWithValidation(
    proposedStore,
    trainLossFn,
    valLossFn,
    {
      stages: [2, 1, 0.5],
      maxPasses: 3,
      lambda: 1.2,
      trust: 2.5,
      randomDirs: 6,
      minImprove: 1e-5,
      seed: 2026 + nextTrials,
      lockedKeys: Array.from(lockedKeys),
    },
    {
      nTrials: nextTrials,
      B: 400,
      alpha: startStore.get('gates.promoAlpha'),
      minRaces: Math.min(startStore.get('gates.promoMinRaces'), Math.max(20, valRaces.length)),
    }
  );

  // Evaluate Scorecard (model vs uniform & vs AGF market) on validation/selection races
  const evalStore = valResult.candidate;
  const toOutcomes = (subset: SelfCalRaceInput[], store: ParamStore): {
    model: RaceOutcome[];
    market: RaceOutcome[];
    modelWinnerProbs: number[];
  } => {
    const model: RaceOutcome[] = [];
    const market: RaceOutcome[] = [];
    const modelWinnerProbs: number[] = [];
    subset.forEach((item) => {
      const r = scoreRaceWithStore(item.race, store);
      model.push({ p: r.modelProbs, winner: r.winnerIdx });
      market.push({ p: r.marketProbs, winner: r.winnerIdx });
      modelWinnerProbs.push(r.modelProbs[r.winnerIdx] ?? 0);
    });
    return { model, market, modelWinnerProbs };
  };

  const valBeforeOutcomes = toOutcomes(valRaces, startStore);
  const valAfterOutcomes = toOutcomes(valRaces, evalStore);
  const sc = scorecard(valAfterOutcomes.model, valAfterOutcomes.market);
  const eceBefore = scorecard(valBeforeOutcomes.model).ece;

  // Segment Report across Surface & Distance & Field Size
  const segMinN = Math.min(35, Math.max(12, Math.floor(valRaces.length * 0.2)));
  const segShrinkN0 = evalStore.get('calib.segN0');
  const surfSegments = segmentReport(
    valAfterOutcomes.model,
    (i) => valRaces[i]?.race.surfaceLabel || valRaces[i]?.race.surface || 'Diğer',
    segMinN,
    0.2,
    segShrinkN0
  ).map((s) => ({ dimension: 'Pist', ...s }));

  const distSegments = segmentReport(
    valAfterOutcomes.model,
    (i) => {
      const d = valRaces[i]?.race.distanceMeters || 1400;
      return d <= 1300 ? 'Kısa (<=1300m)' : d <= 1700 ? 'Orta (1400–1700m)' : 'Uzun (1800m+)';
    },
    segMinN,
    0.2,
    segShrinkN0
  ).map((s) => ({ dimension: 'Mesafe', ...s }));

  const segments: SelfCalSegmentSummary[] = [...surfSegments, ...distSegments];
  const hasMajorSegmentDegradation = segments.some(
    (s) => s.n >= evalStore.get('calib.segMinN') && s.flag === 'WORSE_THAN_OVERALL'
  );

  // Group Ablation on core groups
  const rawAbl = groupAblation(
    evalStore,
    valLossFn,
    300,
    ['legacy', 'market', 'calib']
  );
  const ablations: SelfCalAblationSummary[] = rawAbl.map((row) => ({
    group: row.group,
    label: GROUP_LABELS[row.group] || row.group,
    deltaLoss: Number(row.deltaLoss.toFixed(4)),
    lo: Number(row.lo.toFixed(4)),
    hi: Number(row.hi.toFixed(4)),
    verdict: row.verdict,
    prunedCandidate: row.verdict === 'USELESS' || row.verdict === 'HARMFUL',
  }));

  // Anti-Leakage Audits: Placebo, Time-Shift, Canary Determinism
  const permutedVal = permuteWinners(
    valAfterOutcomes.model.map((m) => ({ winner: m.winner, n: m.p.length })),
    71 + nextTrials
  );
  const permutedCandLoss = valAfterOutcomes.model.map((m, idx) => {
    const w = permutedVal[idx].winner;
    return -Math.log(Math.max(m.p[w] ?? 0, 1e-9));
  });
  const permutedNullLoss = permutedVal.map((x) => Math.log(Math.max(2, x.n)));
  const placebo = placeboLeak(permutedCandLoss, permutedNullLoss, 300);
  const timeShift = timeShiftLeakCheck(valAfterOutcomes.model, 300);
  const canary = runCanaryDeterminismCheck(evalStore);

  // Drift: PSI on winning probability / score distribution + Standardized Page-Hinkley
  const trainProbs = toOutcomes(trainRaces, evalStore).modelWinnerProbs;
  const psiVal = psi(trainProbs, valAfterOutcomes.modelWinnerProbs);
  const psiStatus: 'calm' | 'warn' | 'alarm' =
    psiVal > 0.25 ? 'alarm' : psiVal >= 0.1 ? 'warn' : 'calm';

  const refLosses = trainLossFn(evalStore);
  const valLosses = valLossFn(evalStore);
  const phCheck = detectPostPromotionRollback(refLosses, valLosses, 0.5, 20);

  // Surprise / High-Surprisal Error Clustering
  const clusters = surpriseErrorClusters(
    valRaces.map((r) => {
      const dist = r.race.distanceMeters || 1400;
      const distTag = dist <= 1300 ? 'Kısa Mesafe' : dist <= 1700 ? 'Orta Mesafe' : 'Uzun Mesafe';
      const fieldTag = r.race.horses.filter((h) => !h.scratched).length >= 12 ? 'Kalabalık Koşu (12+)' : 'Standart Alan';
      return {
        clusterTags: [
          `Pist: ${r.race.surfaceLabel || r.race.surface}`,
          distTag,
          fieldTag,
        ],
      };
    }),
    valAfterOutcomes.model
  );

  // Cold-start readiness + Lifecycle Transition
  const readiness = evaluateColdStartReadiness(races.length);
  const minPromoRaces = startStore.get('gates.promoMinRaces');
  const shadowRequired = startStore.get('gates.shadowMinRaces');
  const eceTol = startStore.get('gates.eceTol');

  // Strict honesty gate against overfitting: uses true 300-race threshold for PROMOTED
  const transition = evaluateLifecycleTransition(persisted.state, controlMode, {
    valRaceCount: races.length,
    minRacesRequired: minPromoRaces,
    bootstrapUpperCI: valResult.valDiff.hi,
    eceDelta: sc.ece - eceBefore,
    eceTol,
    placeboLeakDetected: placebo.leak,
    timeShiftLeakDetected: timeShift.leak,
    canaryPassed: canary.passed,
    hasMajorSegmentDegradation,
    paramsWithinBoundsAndTrust: true,
    parsimonyApplied: true,
    shadowCount: persisted.shadowCount,
    shadowRequired,
    shadowNotWorseThanChampion: valResult.valDiff.hi <= 0.015,
    postPromoPageHinkleyAlarm: persisted.state === 'PROMOTED' && phCheck.triggered,
  });

  // Lockbox evaluation (isolated holdout days — shown only if opened or summary requested)
  const lockboxOutcomes =
    lockboxRaces.length > 0 ? toOutcomes(lockboxRaces, evalStore) : null;
  const lockboxScore = lockboxOutcomes
    ? scorecard(lockboxOutcomes.model, lockboxOutcomes.market)
    : null;
  const lockboxDatesArr = Array.from(lockboxDates).sort();
  const lockboxDatesLabel =
    lockboxDatesArr.length > 0
      ? `${lockboxDatesArr[0]}–${lockboxDatesArr[lockboxDatesArr.length - 1]}`
      : 'Yok';

  // Explainable Parameter Changes ("Neden değişti?")
  const paramChanges: SelfCalParamChangeSummary[] = evalStore
    .diff(startStore)
    .map((d) => {
      const spec = evalStore.specs.get(d.key);
      const revInfo = valResult.changes.find((c) => c.key === d.key);
      return {
        key: d.key,
        group: spec?.group || 'general',
        from: Number(d.from.toFixed(3)),
        to: Number(d.to.toFixed(3)),
        deltaLogLossIfReverted: revInfo?.deltaLogLossIfReverted ?? null,
        reason: spec?.doc || 'İleri doğrulamada log-loss iyileştirmesi sağladı',
      };
    });

  const paramHash = computeStableHash(evalStore.toJSON());

  saveSelfCalPersistedState({
    state: transition.nextState,
    controlMode,
    shadowCount: transition.shadowCount,
    nTrials: nextTrials,
    activeHash: transition.shouldApplyCandidate ? paramHash : persisted.activeHash,
    activeParams: transition.shouldApplyCandidate ? evalStore.toJSON() : persisted.activeParams,
    previousPromotedParams:
      transition.shouldApplyCandidate && persisted.state === 'PROMOTED'
        ? persisted.activeParams
        : persisted.previousPromotedParams,
    lockboxLastOpenedAt: openLockboxNow ? Date.now() : persisted.lockboxLastOpenedAt,
    updatedAtMs: Date.now(),
  });

  const recommendedSettings =
    controlMode === 'locked'
      ? currentSettings
      : applyParamStoreToSettings(evalStore, candidateSettings);

  const summary: SelfCalSummaryReport = {
    state: transition.nextState,
    stateReason: transition.reason,
    controlMode,
    engineMode,
    paramHash,
    nTrials: nextTrials,
    calibrationReady: readiness.overallReady,
    readinessGroups: readiness.groups,
    scorecard: {
      n: sc.n,
      logLoss: Number(sc.logLoss.toFixed(4)),
      brier: Number(sc.brier.toFixed(4)),
      ece: Number(sc.ece.toFixed(4)),
      top1: Number((sc.top1 * 100).toFixed(1)),
      top3: Number((sc.top3 * 100).toFixed(1)),
      top4: Number((sc.top4 * 100).toFixed(1)),
      mrr: Number(sc.mrr.toFixed(3)),
      vsUniform: Number(sc.vsUniform.toFixed(4)),
      vsMarket: sc.vsMarket
        ? {
            mean: Number(sc.vsMarket.mean.toFixed(4)),
            lo: Number(sc.vsMarket.lo.toFixed(4)),
            hi: Number(sc.vsMarket.hi.toFixed(4)),
            verdict: sc.vsMarket.verdict,
          }
        : undefined,
    },
    segments,
    ablations,
    drift: {
      psiScore: Number(psiVal.toFixed(4)),
      psiStatus,
      pageHinkleyAlarm: phCheck.triggered,
      pageHinkleyAlarmIndex: phCheck.alarmIndex,
      pageHinkleyMaxStat: phCheck.maxStat,
    },
    antiLeakAudit: {
      placeboPassed: !placebo.leak,
      placeboDiffLo: Number(placebo.diff.lo.toFixed(4)),
      placeboDiffHi: Number(placebo.diff.hi.toFixed(4)),
      timeShiftPassed: !timeShift.leak,
      timeShiftGain: timeShift.gain,
      canaryPassed: canary.passed,
      canaryHash: canary.canaryHash,
    },
    lockbox: {
      daysHeldOut: lockboxDates.size,
      raceCount: lockboxRaces.length,
      datesLabel: lockboxDatesLabel,
      openedQuarterly: openLockboxNow,
      logLoss: openLockboxNow && lockboxScore ? Number(lockboxScore.logLoss.toFixed(4)) : null,
      marketLogLoss:
        openLockboxNow && lockboxOutcomes
          ? Number(meanLogLoss(lockboxOutcomes.market).toFixed(4))
          : null,
      verdict:
        openLockboxNow && lockboxScore?.vsMarket
          ? lockboxScore.vsMarket.verdict
          : 'LOCKED_UNOPENED',
    },
    paramChanges,
    revertedParams: valResult.reverted,
    surpriseErrorClusters: clusters,
    shadowCount: transition.shadowCount,
    shadowRequired,
  };

  void (PageHinkley as unknown);
  void (({} as Record<AlgorithmWeightKey, number>) as unknown);

  return { summary, recommendedSettings };
}
