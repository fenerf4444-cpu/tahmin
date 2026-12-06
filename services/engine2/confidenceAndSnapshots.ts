import {
  DataQualityGrade,
  Engine2ConfidenceSummary,
  Engine2FactorEvaluation,
  Engine2ValidationSummary,
  Horse,
  IngestMode,
  PredictionSnapshot,
  PredictionSnapshotRunner,
  Race,
} from '../../types';
import { buildDeterministicSeed } from '../providerContract';
import { computeDeterministicHash } from './validation';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/**
 * Computes an independent 0..100 Confidence Score separate from win probability:
 * - Data coverage across the 16 Engine 2.0 factors
 * - Past-race + pre-race workout depth
 * - Cross-factor agreement (std across non-null factor scores)
 * - Model A vs AGF divergence warning
 */
export function computeEngine2Confidence(params: {
  factors: Engine2FactorEvaluation[];
  validation: Engine2ValidationSummary;
  fundamentalWinProbPct: number;
  impliedWinProbPct: number;
  hasMarketPool: boolean;
}): Engine2ConfidenceSummary {
  const {
    factors,
    validation,
    fundamentalWinProbPct,
    impliedWinProbPct,
    hasMarketPool,
  } = params;

  const totalFactorCount = factors.length || 16;
  const nonMissing = factors.filter((f) => !f.isMissing && f.normalizedScore !== null);
  const sufficient = factors.filter((f) => f.dataSufficient && f.normalizedScore !== null);

  const dataCoveragePct = Math.round((nonMissing.length / totalFactorCount) * 100);
  const sufficientPct = (sufficient.length / totalFactorCount) * 100;

  let agreementScore = 40;
  if (nonMissing.length >= 3) {
    const vals = nonMissing.map((f) => f.normalizedScore as number);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const std = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
    agreementScore = clamp(92 - std * 1.4, 28, 95);
  }

  const recencyBonus =
    validation.pastRacesUsed >= 4
      ? 14
      : validation.pastRacesUsed >= 2
        ? 9
        : validation.pastRacesUsed === 1
          ? 4
          : 0;
  const workBonus = validation.preRaceGallopsCount > 0 ? 8 : 0;

  const agfDivergencePct =
    hasMarketPool && impliedWinProbPct > 0
      ? Number((fundamentalWinProbPct - impliedWinProbPct).toFixed(1))
      : null;

  const hasHighDivergenceWarning =
    agfDivergencePct !== null && Math.abs(agfDivergencePct) >= 12.0;

  const divergencePenalty = hasHighDivergenceWarning ? 6 : 0;

  const rawConfidence =
    dataCoveragePct * 0.44 +
    sufficientPct * 0.24 +
    agreementScore * 0.22 +
    recencyBonus +
    workBonus -
    divergencePenalty;

  const confidenceScore = Math.round(clamp(rawConfidence, 8, 98));

  const warningNotes: string[] = [];
  if (dataCoveragePct < 45) {
    warningNotes.push(`Düşük veri kapsamı (%${dataCoveragePct}): Eksik faktörler null tutuldu.`);
  }
  if (validation.preRaceGallopsCount === 0) {
    warningNotes.push('Yarış öncesi güncel idman/galop verisi bulunmuyor.');
  }
  if (hasHighDivergenceWarning && agfDivergencePct !== null) {
    warningNotes.push(
      agfDivergencePct > 0
        ? `Saf Güç (Model A) AGF'den +${agfDivergencePct.toFixed(1)}% daha yukarıda (ayrışma uyarısı).`
        : `AGF piyasa oranı Saf Güçten ${Math.abs(agfDivergencePct).toFixed(1)}% daha yukarıda (şişkin favori riski).`
    );
  }

  return {
    confidenceScore,
    dataCoveragePct,
    sufficientFactorCount: sufficient.length,
    totalFactorCount,
    agfDivergencePct,
    hasHighDivergenceWarning,
    warningNotes,
  };
}

/**
 * Builds an immutable PredictionSnapshot for persistence before/during a race.
 * Once official results exist, `saveImmutablePredictionSnapshot` prevents changing `frozenRunners`.
 */
export function buildEngine2PredictionSnapshot(params: {
  race: Race;
  hippoKey: string;
  raceDate: string;
  modelVersion: string;
  ingestMode?: IngestMode;
}): PredictionSnapshot {
  const { race, hippoKey, raceDate, modelVersion, ingestMode = 'LIVE' } = params;
  const raceId = `${raceDate}_${hippoKey}_R${race.number}`;
  const seed = race.snapshotMeta?.seed ?? buildDeterministicSeed(raceId, modelVersion);
  const snapshotId = `${raceDate}_${hippoKey}_R${race.number}`;

  const activeRunners = race.horses.filter((h) => !h.scratched);
  const frozenRunners: PredictionSnapshotRunner[] = activeRunners.map((h) => {
    const sb = h.scoreBreakdown;
    return {
      horseId: h.id,
      startNumber: h.startNumber,
      name: h.name,
      breed: h.breed || race.breed || 'İngiliz',
      pWin: sb?.winProbPct ?? 0,
      pTop2: sb?.top2ProbPct ?? sb?.monteCarlo?.top2ProbPct ?? 0,
      pTop3: sb?.top3ProbPct ?? 0,
      pTop4: sb?.top4ProbPct ?? 0,
      pFundamental: sb?.fundamentalWinProbPct ?? 0,
      pMarket: sb?.impliedWinProbPct ?? 0,
      expectedRank: sb?.expectedRank ?? 99,
      rankCI: sb?.rankCI ?? [1, Math.max(1, activeRunners.length)],
      dataQuality: (sb?.dataQualityGrade || 'C') as DataQualityGrade,
      v1LegacyScore: sb?.v1LegacyScore ?? h.predictionScore ?? 0,
    };
  });

  const rosterHash = computeDeterministicHash(
    activeRunners.map((h) => `${h.id}:${h.startNumber}:${h.jockey}:${h.weight}`)
  );
  const featureHash = computeDeterministicHash(
    activeRunners.map((h) => h.scoreBreakdown?.engine2Validation?.snapshotHash || h.id)
  );
  const modelHash = computeDeterministicHash({ modelVersion, seed });
  const sourceHashes = activeRunners
    .map((h) => h.scoreBreakdown?.engine2Validation?.snapshotHash)
    .filter((v): v is string => Boolean(v));

  const officialWinners = activeRunners.filter((h) => h.officialResult && h.officialResult.rank > 0);
  const officialRanksByHorseId: Record<string, number> = {};
  let winnerHorseId: string | null = null;
  officialWinners.forEach((h) => {
    const r = h.officialResult!.rank;
    officialRanksByHorseId[h.id] = r;
    if (r === 1) winnerHorseId = h.id;
  });

  return {
    snapshotId,
    raceId,
    raceDate,
    hippoKey,
    raceNumber: race.number,
    cutoffUtc: race.snapshotMeta?.predictionTimeIso || new Date().toISOString(),
    createdAtUtc: new Date().toISOString(),
    ingestMode,
    modelVersion,
    modelHash,
    rosterHash,
    featureHash,
    sourceHashes,
    seed,
    frozenRunners,
    outcomeResolution:
      race.hasOfficialResults && officialWinners.length > 0
        ? {
            resolvedAtUtc: new Date().toISOString(),
            officialRanksByHorseId,
            winnerHorseId,
          }
        : undefined,
  };
}
