import {
  AiLearningMemoryState,
  AiPostRaceAdjustments,
  AiPostRaceLessonRule,
  Hippodrome,
  Horse,
  Race,
  RacePostRaceAutopsy,
} from '../types';
import { diffEquipment, filterPastRacesBeforeRace } from './racingMetrics';

const AI_LEARNING_STORAGE_KEY = 'ganyanradar_ai_learning_memory_v1';

export const ZERO_AI_ADJUSTMENTS: AiPostRaceAdjustments = {
  lightweightHandicapBoost: 0,
  classDropReboundBoost: 0,
  equipmentChangeBoost: 0,
  hiddenCloseEffortBoost: 0,
  closerPaceCollapseBoost: 0,
  sparseHistoryFloorBoost: 0,
};

export const EMPTY_AI_LEARNING_MEMORY: AiLearningMemoryState = {
  version: 1,
  updatedAtMs: 0,
  totalRacesAnalyzed: 0,
  activeAdjustments: { ...ZERO_AI_ADJUSTMENTS },
  rules: [],
  autopsies: {},
};

export function clampAdjustmentVal(val: unknown, max = 5): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Number(Math.max(0, Math.min(max, n)).toFixed(2));
}

export function sanitizeAdjustments(raw: unknown): AiPostRaceAdjustments {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    lightweightHandicapBoost: clampAdjustmentVal(obj.lightweightHandicapBoost),
    classDropReboundBoost: clampAdjustmentVal(obj.classDropReboundBoost),
    equipmentChangeBoost: clampAdjustmentVal(obj.equipmentChangeBoost),
    hiddenCloseEffortBoost: clampAdjustmentVal(obj.hiddenCloseEffortBoost),
    closerPaceCollapseBoost: clampAdjustmentVal(obj.closerPaceCollapseBoost),
    sparseHistoryFloorBoost: clampAdjustmentVal(obj.sparseHistoryFloorBoost),
  };
}

export function recomputeActiveAdjustmentsFromRules(
  rules: AiPostRaceLessonRule[]
): AiPostRaceAdjustments {
  if (!Array.isArray(rules) || rules.length === 0) {
    return { ...ZERO_AI_ADJUSTMENTS };
  }
  const sorted = [...rules]
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 24);

  const keys: Array<keyof AiPostRaceAdjustments> = [
    'lightweightHandicapBoost',
    'classDropReboundBoost',
    'equipmentChangeBoost',
    'hiddenCloseEffortBoost',
    'closerPaceCollapseBoost',
    'sparseHistoryFloorBoost',
  ];

  const out: AiPostRaceAdjustments = { ...ZERO_AI_ADJUSTMENTS };
  for (const key of keys) {
    let weightedSum = 0;
    let totalW = 0;
    let peak = 0;
    sorted.forEach((rule, idx) => {
      const val = clampAdjustmentVal(rule.adjustments?.[key]);
      if (val <= 0) return;
      const recency = Math.pow(0.88, idx);
      const conf = Math.max(0.35, Math.min(1, Number(rule.confidence || 0.75)));
      const sevMult = rule.predictedRank >= 6 ? 1.25 : rule.predictedRank >= 4 ? 1.08 : 0.85;
      const w = recency * conf * sevMult;
      weightedSum += val * w;
      totalW += w;
      if (val > peak) peak = val;
    });
    if (totalW > 0) {
      const avg = weightedSum / totalW;
      // Gentle blend of recency-weighted mean & supporting evidence count (never exceeds 5.0)
      const supportBoost = Math.min(0.65, (sorted.filter((r) => (r.adjustments?.[key] || 0) >= 1.2).length - 1) * 0.18);
      out[key] = clampAdjustmentVal(Math.min(peak, avg * 0.85 + Math.max(0, supportBoost)));
    }
  }
  return out;
}

export function normalizeAiLearningMemory(raw: unknown): AiLearningMemoryState {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_AI_LEARNING_MEMORY, activeAdjustments: { ...ZERO_AI_ADJUSTMENTS }, rules: [], autopsies: {} };
  }
  const obj = raw as Record<string, unknown>;
  const rawAutopsies = (obj.autopsies && typeof obj.autopsies === 'object' ? obj.autopsies : {}) as Record<
    string,
    RacePostRaceAutopsy
  >;
  const autopsies: Record<string, RacePostRaceAutopsy> = {};
  Object.entries(rawAutopsies).forEach(([k, v]) => {
    if (v && typeof v === 'object' && v.raceKey) {
      autopsies[k] = {
        ...v,
        learnedRule: {
          ...v.learnedRule,
          adjustments: sanitizeAdjustments(v.learnedRule?.adjustments),
        },
      };
    }
  });

  const ruleMap = new Map<string, AiPostRaceLessonRule>();
  const rawRules = Array.isArray(obj.rules) ? (obj.rules as AiPostRaceLessonRule[]) : [];
  rawRules.forEach((r) => {
    if (r && r.raceKey) {
      ruleMap.set(r.raceKey, {
        ...r,
        adjustments: sanitizeAdjustments(r.adjustments),
      });
    }
  });
  Object.values(autopsies).forEach((a) => {
    if (a.learnedRule && a.raceKey) {
      ruleMap.set(a.raceKey, {
        ...a.learnedRule,
        adjustments: sanitizeAdjustments(a.learnedRule.adjustments),
      });
    }
  });

  const rules = Array.from(ruleMap.values())
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 60);

  const activeAdjustments =
    rules.length > 0
      ? recomputeActiveAdjustmentsFromRules(rules)
      : sanitizeAdjustments(obj.activeAdjustments);

  return {
    version: 1,
    updatedAtMs: typeof obj.updatedAtMs === 'number' ? obj.updatedAtMs : Date.now(),
    totalRacesAnalyzed: Math.max(rules.length, Object.keys(autopsies).length),
    activeAdjustments,
    rules,
    autopsies,
  };
}

export function loadLocalAiLearningMemory(): AiLearningMemoryState {
  if (typeof window === 'undefined') return EMPTY_AI_LEARNING_MEMORY;
  try {
    const raw = window.localStorage.getItem(AI_LEARNING_STORAGE_KEY);
    if (!raw) return EMPTY_AI_LEARNING_MEMORY;
    return normalizeAiLearningMemory(JSON.parse(raw));
  } catch {
    return EMPTY_AI_LEARNING_MEMORY;
  }
}

export function saveLocalAiLearningMemory(memory: AiLearningMemoryState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_LEARNING_STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeAiLearningMemory(
  primary: AiLearningMemoryState | null | undefined,
  secondary: AiLearningMemoryState | null | undefined
): AiLearningMemoryState {
  const a = normalizeAiLearningMemory(primary);
  const b = normalizeAiLearningMemory(secondary);
  const autopsies: Record<string, RacePostRaceAutopsy> = { ...b.autopsies };
  Object.entries(a.autopsies).forEach(([k, val]) => {
    const existing = autopsies[k];
    if (!existing || (val.analyzedAtMs || 0) >= (existing.analyzedAtMs || 0)) {
      autopsies[k] = val;
    }
  });

  const ruleMap = new Map<string, AiPostRaceLessonRule>();
  [...b.rules, ...a.rules].forEach((r) => {
    if (!r?.raceKey) return;
    const prev = ruleMap.get(r.raceKey);
    if (!prev || (r.createdAtMs || 0) >= (prev.createdAtMs || 0)) {
      ruleMap.set(r.raceKey, r);
    }
  });
  Object.values(autopsies).forEach((au) => {
    if (au.learnedRule && au.raceKey) {
      const prev = ruleMap.get(au.raceKey);
      if (!prev || (au.learnedRule.createdAtMs || 0) >= (prev.createdAtMs || 0)) {
        ruleMap.set(au.raceKey, au.learnedRule);
      }
    }
  });

  const rules = Array.from(ruleMap.values())
    .sort((x, y) => (y.createdAtMs || 0) - (x.createdAtMs || 0))
    .slice(0, 60);

  return {
    version: 1,
    updatedAtMs: Math.max(a.updatedAtMs || 0, b.updatedAtMs || 0, Date.now()),
    totalRacesAnalyzed: Math.max(rules.length, Object.keys(autopsies).length),
    activeAdjustments: recomputeActiveAdjustmentsFromRules(rules),
    rules,
    autopsies,
  };
}

export async function fetchServerAiLearningState(): Promise<AiLearningMemoryState | null> {
  try {
    const res = await fetch('/api/ai-learning/state');
    if (!res.ok) return null;
    const data = (await res.json()) as { memory?: unknown };
    if (!data?.memory) return null;
    return normalizeAiLearningMemory(data.memory);
  } catch {
    return null;
  }
}

export function buildRaceLearningKey(hippodrome: Pick<Hippodrome, 'date' | 'key'>, raceNumber: number): string {
  return `${hippodrome.date}_${hippodrome.key}_R${raceNumber}`;
}

export interface DeterministicPostRaceDiagnosis {
  raceKey: string;
  hasOfficial: boolean;
  winner: Horse | null;
  predictedRankOfWinner: number;
  predictedScoreOfWinner: number;
  top1Predicted: Horse | null;
  top1FinishRank: number | null;
  winnerGanyan: number;
  winnerAgfPct: number;
  winnerAgfRank: number;
  surpriseSeverity: 'LOW' | 'MODERATE' | 'MAJOR';
  isHandicapRace: boolean;
  fieldAvgWeight: number;
  fieldAvgHp: number;
  winnerEffectiveWeight: number;
  winnerWeightDeltaVsField: number;
  lightweightTop5Count: number;
  findings: string[];
  recommendedPatternHint: string;
}

export function computeDeterministicPostRaceDiagnostics(
  race: Race,
  hippodrome: Pick<Hippodrome, 'date' | 'key' | 'city' | 'name'>
): DeterministicPostRaceDiagnosis | null {
  const active = (race.horses || []).filter((h) => !h.scratched);
  if (active.length === 0) return null;

  const officialOrdered = [...active]
    .filter((h) => h.officialResult && h.officialResult.rank > 0)
    .sort((a, b) => (a.officialResult?.rank || 99) - (b.officialResult?.rank || 99));

  const winner = officialOrdered.find((h) => h.officialResult?.rank === 1) || null;
  if (!winner) return null;

  const byPred = [...active].sort((a, b) => b.predictionScore - a.predictionScore);
  const predRankIdx = byPred.findIndex((h) => h.id === winner.id);
  const predictedRankOfWinner = predRankIdx >= 0 ? predRankIdx + 1 : active.length;
  const predictedScoreOfWinner = Math.round(winner.predictionScore || 0);
  const top1Predicted = byPred[0] || null;
  const top1FinishRank = top1Predicted?.officialResult?.rank ?? null;

  const byAgf = [...active].sort((a, b) => (b.agfPercentage || 0) - (a.agfPercentage || 0));
  const agfRankIdx = byAgf.findIndex((h) => h.id === winner.id);
  const winnerAgfRank = winner.agfRank || (agfRankIdx >= 0 ? agfRankIdx + 1 : active.length);
  const winnerGanyan = winner.officialResult?.ganyan || winner.ganyan || 0;
  const winnerAgfPct = winner.officialResult?.agfPct || winner.agfPercentage || 0;

  const isHandicapRace = /handikap|hnd|h-1|h1/i.test(`${race.type || ''} ${race.groupInfo || ''}`);
  const effWeights = active.map((h) => Math.max(45, (h.weight || 56) - (h.apprenticeAllowance || 0)));
  const fieldAvgWeight = Number(
    (effWeights.reduce((s, w) => s + w, 0) / Math.max(1, effWeights.length)).toFixed(1)
  );
  const validHps = active.map((h) => h.handicap).filter((v) => v > 0);
  const fieldAvgHp =
    validHps.length > 0
      ? Number((validHps.reduce((s, v) => s + v, 0) / validHps.length).toFixed(1))
      : 0;

  const winnerEffectiveWeight = Number(
    Math.max(45, (winner.weight || 56) - (winner.apprenticeAllowance || 0)).toFixed(1)
  );
  const winnerWeightDeltaVsField = Number((fieldAvgWeight - winnerEffectiveWeight).toFixed(1));

  const top5Official = officialOrdered.slice(0, 5);
  const lightweightTop5Count = top5Official.filter((h) => {
    const ew = (h.weight || 56) - (h.apprenticeAllowance || 0);
    return ew <= 54.5 || fieldAvgWeight - ew >= 1.5;
  }).length;

  const surpriseSeverity: 'LOW' | 'MODERATE' | 'MAJOR' =
    predictedRankOfWinner >= 6 || (winnerGanyan >= 15 && predictedRankOfWinner >= 4)
      ? 'MAJOR'
      : predictedRankOfWinner >= 4 || winnerGanyan >= 8.0
        ? 'MODERATE'
        : 'LOW';

  const findings: string[] = [];

  if (predictedRankOfWinner >= 4) {
    findings.push(
      `Kazanan #${winner.startNumber} ${winner.name}, bülten tahmininde ${predictedRankOfWinner}. sırada (${predictedScoreOfWinner}p) kalıp ${winnerGanyan > 0 ? `${winnerGanyan.toFixed(2)} ganyanla` : ''} sürpriz yaptı.`
    );
  } else {
    findings.push(
      `Kazanan #${winner.startNumber} ${winner.name}, bülten tahmininde ${predictedRankOfWinner}. sırada (${predictedScoreOfWinner}p) öngörüldü.`
    );
  }

  if (isHandicapRace && winnerWeightDeltaVsField >= 1.5) {
    findings.push(
      `Handikap koşuda kazanan ${winnerEffectiveWeight} kg ile grup ortalamasından (${fieldAvgWeight} kg) ${winnerWeightDeltaVsField.toFixed(1)} kg daha hafif koştu.`
    );
  }

  if (lightweightTop5Count >= 3) {
    findings.push(
      `İlk 5 sıranın ${lightweightTop5Count}'ini hafif siklet safkanlar (<=54.5 kg / ort. altı) oluşturdu; kilo avantajı yarışı belirledi.`
    );
  }

  if (winner.handicap > 0 && fieldAvgHp > 0 && winner.handicap <= fieldAvgHp - 4 && winnerEffectiveWeight <= 54.5) {
    findings.push(
      `HP puanı grup ortalamasının altında (${winner.handicap} vs ${fieldAvgHp}) kaldığı için handikap puanlama katmanı düşük ağırlık telafisini yeterince ödüllendirmedi.`
    );
  }

  if (/kg|sk|db|k|t|yp/i.test(winner.equipment || '')) {
    const pastCount = winner.pastRaces?.length || 0;
    const eqChanged =
      pastCount > 0 &&
      diffEquipment(winner.equipment, winner.pastRaces?.[0]?.equipment).changed;
    if (eqChanged) {
      findings.push(
        `Kazanan bu koşuda takı değişikliği (${winner.equipment}) ile piste çıkarak performans sıçraması yaptı.`
      );
    } else if (/kg/i.test(winner.equipment || '') && /sk/i.test(winner.equipment || '')) {
      findings.push(`Takı kombinasyonu (${winner.equipment}) ile odak artışı sinyali mevcuttu.`);
    }
  }

  if ((winner.pastRaces?.length || 0) <= 3 || /3y/i.test(winner.age || '')) {
    findings.push(
      `${winner.age || 'Genç'} yaş ve sınırlı geçmiş veri (${winner.pastRaces?.length || 0} koşu) nedeniyle temel güç çarpanı muhafazakâr kaldı.`
    );
  }

  if (top1Predicted && top1Predicted.id !== winner.id) {
    const top1Weight = (top1Predicted.weight || 56) - (top1Predicted.apprenticeAllowance || 0);
    findings.push(
      `Modelin 1. adayı #${top1Predicted.startNumber} ${top1Predicted.name} (${top1Weight.toFixed(1)} kg), yarışı ${
        top1FinishRank ? `${top1FinishRank}.` : 'tabela dışı'
      } sırada tamamladı.`
    );
  }

  const recommendedPatternHint =
    isHandicapRace && winnerWeightDeltaVsField >= 1.5
      ? 'LIGHTWEIGHT_HANDICAP'
      : lightweightTop5Count >= 3
        ? 'LIGHTWEIGHT_HANDICAP'
        : (winner.pastRaces?.length || 0) <= 3
          ? 'SPARSE_HISTORY_DEVELOPING'
          : 'HIDDEN_CLOSE_EFFORT';

  return {
    raceKey: buildRaceLearningKey(hippodrome, race.number),
    hasOfficial: true,
    winner,
    predictedRankOfWinner,
    predictedScoreOfWinner,
    top1Predicted,
    top1FinishRank,
    winnerGanyan,
    winnerAgfPct,
    winnerAgfRank,
    surpriseSeverity,
    isHandicapRace,
    fieldAvgWeight,
    fieldAvgHp,
    winnerEffectiveWeight,
    winnerWeightDeltaVsField,
    lightweightTop5Count,
    findings,
    recommendedPatternHint,
  };
}

export function buildPostRaceAutopsyPayload(race: Race, hippodrome: Hippodrome) {
  const diag = computeDeterministicPostRaceDiagnostics(race, hippodrome);
  if (!diag || !diag.winner) return null;

  const active = (race.horses || []).filter((h) => !h.scratched);
  const byPred = [...active].sort((a, b) => b.predictionScore - a.predictionScore);
  const predRankMap = new Map(byPred.map((h, i) => [h.id, i + 1]));
  const byAgf = [...active].sort((a, b) => (b.agfPercentage || 0) - (a.agfPercentage || 0));
  const agfRankMap = new Map(byAgf.map((h, i) => [h.id, i + 1]));

  const officialTop6 = [...active]
    .filter((h) => h.officialResult && h.officialResult.rank > 0)
    .sort((a, b) => (a.officialResult?.rank || 99) - (b.officialResult?.rank || 99))
    .slice(0, 6);

  const topPicks = byPred.slice(0, 5);
  const includedIds = new Set<string>();
  const spotlightRunners = [...officialTop6, ...topPicks].filter((h) => {
    if (includedIds.has(h.id)) return false;
    includedIds.add(h.id);
    return true;
  });

  const targetDateYmd = race.raceDate || hippodrome.date;

  return {
    raceKey: diag.raceKey,
    raceDate: hippodrome.date,
    hippoKey: hippodrome.key,
    city: hippodrome.city,
    hippodromeName: hippodrome.name,
    raceNumber: race.number,
    raceTime: race.time,
    distance: race.distance,
    distanceMeters: race.distanceMeters || 1400,
    surface: race.surface,
    surfaceLabel: race.surfaceLabel,
    raceType: race.type,
    groupInfo: race.groupInfo,
    paceScenario: race.paceScenario || '',
    fieldAvgWeight: diag.fieldAvgWeight,
    fieldAvgHp: diag.fieldAvgHp,
    winner: {
      startNumber: diag.winner.startNumber,
      name: diag.winner.name,
      age: diag.winner.age,
      weight: diag.winner.weight,
      effectiveWeight: diag.winnerEffectiveWeight,
      handicap: diag.winner.handicap,
      son20: diag.winner.son20,
      daysSinceLastRace: diag.winner.daysSinceLastRace,
      lastSix: diag.winner.lastSixClean || diag.winner.lastSix,
      equipment: diag.winner.equipment,
      jockey: diag.winner.jockey,
      trainer: diag.winner.trainer,
      ganyan: diag.winnerGanyan,
      agfPct: diag.winnerAgfPct,
      agfRank: diag.winnerAgfRank,
      predictedRank: diag.predictedRankOfWinner,
      predictedScore: diag.predictedScoreOfWinner,
      fundamentalRank: diag.winner.scoreBreakdown?.fundamentalRank || null,
      safGucScore: diag.winner.scoreBreakdown?.safGucScore || null,
      runningStyle: diag.winner.scoreBreakdown?.runningStyle || null,
      surpriseSignals: diag.winner.scoreBreakdown?.surpriseSignals || [],
      pastRacesSummary: filterPastRacesBeforeRace(diag.winner.pastRaces || [], targetDateYmd, race.code)
        .slice(0, 4)
        .map(
          (pr) =>
            `${pr.date} ${pr.city} ${pr.distance}m ${pr.surfaceType} ${pr.position}. (${pr.weight}kg${
              pr.secondsBehindWinner != null ? ` fark:${pr.secondsBehindWinner.toFixed(2)}sn` : ''
            })`
        )
        .join(' | '),
      gallopCount: diag.winner.gallops?.length || 0,
    },
    deterministicFindings: diag.findings,
    runnersSnapshot: spotlightRunners.map((h) => ({
      officialRank: h.officialResult?.rank ?? null,
      startNumber: h.startNumber,
      name: h.name,
      age: h.age,
      weight: h.weight,
      effectiveWeight: Number(Math.max(45, (h.weight || 56) - (h.apprenticeAllowance || 0)).toFixed(1)),
      handicap: h.handicap,
      son20: h.son20,
      daysSinceLastRace: h.daysSinceLastRace,
      lastSix: h.lastSixClean || h.lastSix,
      equipment: h.equipment,
      jockey: h.jockey,
      ganyan: h.officialResult?.ganyan || h.ganyan || 0,
      agfPct: h.officialResult?.agfPct || h.agfPercentage || 0,
      agfRank: h.agfRank || agfRankMap.get(h.id) || 0,
      predictedRank: predRankMap.get(h.id) || 0,
      predictedScore: Math.round(h.predictionScore || 0),
      runningStyle: h.scoreBreakdown?.runningStyle || 'Takipçi',
      margin: h.officialResult?.margin || '',
    })),
  };
}

export async function requestAiPostRaceAutopsy(
  race: Race,
  hippodrome: Hippodrome,
  userGeminiApiKey?: string
): Promise<{ autopsy: RacePostRaceAutopsy; memory: AiLearningMemoryState; model?: string }> {
  const payload = buildPostRaceAutopsyPayload(race, hippodrome);
  if (!payload) {
    throw new Error('Bu koşu için henüz resmi sonuç bulunamadı.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (userGeminiApiKey && userGeminiApiKey.trim()) {
    headers['X-Gemini-Api-Key'] = userGeminiApiKey.trim();
  }

  const res = await fetch('/api/ai-learning/analyze-race', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    autopsy?: RacePostRaceAutopsy;
    memory?: AiLearningMemoryState;
    model?: string;
  };
  if (!res.ok || !data?.autopsy || !data?.memory) {
    throw new Error(data?.error || 'AI sonuç analizi tamamlanamadı.');
  }
  return {
    autopsy: data.autopsy,
    memory: normalizeAiLearningMemory(data.memory),
    model: data.model,
  };
}

export interface InstantAutopsySummary {
  headline: string;
  signals: string[];
  actionTip: string;
}

/**
 * Zero-latency deterministic surprise autopsy summarizing hidden pre-race clues
 * (tight prior finish margins, own-jockey gallop, layoff/dinçlik peak, gate draw bias,
 * and weight/HP relief) when official results arrive before a full AI autopsy is requested.
 */
export function buildInstantAutopsySummary(
  race: Race,
  hippodrome: Pick<Hippodrome, 'date' | 'key' | 'city' | 'name'>
): InstantAutopsySummary | null {
  const diag = computeDeterministicPostRaceDiagnostics(race, hippodrome);
  if (!diag || !diag.winner) return null;

  const w = diag.winner;
  const signals: string[] = [];

  // 1) Tight hidden finish margin in recent 3 starts despite unplaced finish
  const tightClose = (w.pastRaces || [])
    .slice(0, 3)
    .find(
      (pr) =>
        pr.position >= 4 &&
        ((typeof pr.secondsBehindWinner === 'number' && pr.secondsBehindWinner > 0 && pr.secondsBehindWinner <= 1.2) ||
          (typeof pr.margin === 'string' && /^(?:[0-2]\s*(?:boy|by)|[1-2](?:\.|,)\d|baş|burun|yarım)/i.test(pr.margin.trim())))
    );
  if (tightClose) {
    const gapTxt =
      typeof tightClose.secondsBehindWinner === 'number'
        ? `${tightClose.secondsBehindWinner.toFixed(2)} sn`
        : tightClose.margin || 'yakın fark';
    signals.push(
      `Gizli Yakın Koşu: Son yarışlarından birinde ${tightClose.position}. olsa da liderin yalnızca ${gapTxt} gerisinde bitirmişti.`
    );
  }

  // 2) Own-jockey gallop readiness
  if (w.scoreBreakdown?.workoutReadiness?.raceJockeyWorked) {
    signals.push(`Jokeyli İdman: Yarıştaki jokeyi bizzat galobuna bindi (${w.scoreBreakdown.workoutReadiness.label}).`);
  } else if (w.scoreBreakdown?.workoutReadiness?.preRaceWorked) {
    signals.push(`Taze İdman: Koşu öncesi hazırlık çalışması kayıtlıydı (${w.scoreBreakdown.workoutReadiness.label}).`);
  }

  // 3) Layoff / Dinçlik peak signal
  if (w.scoreBreakdown?.longLayoffSeverity === 'dinclik') {
    signals.push(`Dinçlik Etkisi: ${w.daysSinceLastRace} günlük araya rağmen dinçlik koşularında etkili profil sergiliyordu.`);
  } else if (w.daysSinceLastRace >= 12 && w.daysSinceLastRace <= 28) {
    signals.push(`İdeal Ara: ${w.daysSinceLastRace} gün ile formunu koruyan ideal dinlenme aralığındaydı.`);
  }

  // 4) Sprint gate / kulvar bias on short trips
  const gateNum = w.startGate || parseInt(String(w.startNumber || ''), 10);
  if (race.distanceMeters > 0 && race.distanceMeters <= 1400 && gateNum >= 1 && gateNum <= 3) {
    signals.push(`İç Kulvar Avantajı: ${race.distanceMeters}m sürat/orta mesafede ${gateNum}. kulvardan ekonomik koşma fırsatı buldu.`);
  } else if (race.distanceMeters >= 1900 && gateNum >= 8) {
    signals.push(`Uzun Mesafe Sabır: ${race.distanceMeters}m uzun koşuda dış kulvardan baskısız viraja girme avantajı yakaladı.`);
  }

  // 5) Fundamental vs Market gap signal
  const edge = w.scoreBreakdown?.modelVsMarketEdgePct ?? 0;
  if (edge >= 2.0) {
    signals.push(`Değer Sinyali: Saf güç modeli kazanana AGF'nin +${edge.toFixed(1)} puan üzerinde olasılık veriyordu.`);
  } else if (diag.top1Predicted && diag.top1Predicted.id !== w.id && (diag.top1FinishRank || 99) >= 4) {
    const favLayoff = diag.top1Predicted.scoreBreakdown?.longLayoffSeverity === 'risk';
    signals.push(
      favLayoff
        ? `Favori Zayıflığı: 1. aday ${diag.top1Predicted.name} uzun ara riskiyle yarışa çıkmıştı.`
        : `Favori Sapması: 1. aday ${diag.top1Predicted.name} ${diag.top1FinishRank || '-'}. sırada kalarak koşunun sürprize açılmasına yol açtı.`
    );
  }

  if (signals.length === 0) {
    signals.push(
      `Grup Dengesi: #${w.startNumber} ${w.name}, yarış içi tempo ve son düzlük etkinliğiyle tahmin sırasını aşarak ${diag.winnerGanyan > 0 ? `${diag.winnerGanyan.toFixed(2)} ganyanla` : ''} kazandı.`
    );
  }

  const headline =
    diag.surpriseSeverity === 'MAJOR'
      ? `Otomatik Sürpriz Otopsisi: #${w.startNumber} ${w.name} (${diag.predictedRankOfWinner}. tahminden 1.'liğe)`
      : diag.surpriseSeverity === 'MODERATE'
        ? `Otomatik Koşu Özeti: #${w.startNumber} ${w.name} öne çıkan sinyallerle kazandı`
        : `Otomatik Doğrulama: #${w.startNumber} ${w.name} beklenen sinyalleri teyit etti`;

  const actionTip =
    diag.recommendedPatternHint === 'LIGHTWEIGHT_HANDICAP'
      ? 'Sonraki handikap koşularda grup ortalamasının 2+ kg altındaki yakın bitiren safkanları kontrol edin.'
      : diag.recommendedPatternHint === 'SPARSE_HISTORY_DEVELOPING'
        ? 'Az koşulu genç safkanlarda idman/galop verisi ve yakın bitiriş farklarına ek dikkat verin.'
        : 'Son 3 koşusunda 5.-8. olsa da lidere 1.2 sn altında kalan safkanları sürpriz aday havuzuna ekleyin.';

  return { headline, signals, actionTip };
}

export interface HorseLearningEvaluationContext {
  avgWeight: number;
  avgHp: number;
  avgSon20: number;
  isHandicapRace: boolean;
  isHotPace: boolean;
  runningStyle?: string;
  hasClassDrop?: boolean;
  hasEquipmentSwitch?: boolean;
  postMonthStepBoost?: number;
}

export interface HorseAiLearningBoostResult {
  scoreDelta: number;
  logitBoost: number;
  sparseHistoryScaleBonus: number;
  matchedRuleTags: string[];
  insights: string[];
}

/**
 * Purely AGF/Ganyan-free evaluation of AI-learned racing patterns.
 * Preserves 100% Model A & Engine 2.0 market invariance.
 */
export function evaluateAiLearningBoostForHorse(
  horse: Horse,
  race: Race,
  memory: AiLearningMemoryState | null | undefined,
  ctx: HorseLearningEvaluationContext
): HorseAiLearningBoostResult {
  if (!memory || !memory.activeAdjustments) {
    return {
      scoreDelta: 0,
      logitBoost: 0,
      sparseHistoryScaleBonus: 0,
      matchedRuleTags: [],
      insights: [],
    };
  }

  const adj = memory.activeAdjustments;
  const effectiveWeight = Math.max(45, (horse.weight || 56) - (horse.apprenticeAllowance || 0));
  const weightDelta = ctx.avgWeight - effectiveWeight;
  const pastRaces = filterPastRacesBeforeRace(horse.pastRaces || [], race.raceDate, race.code);

  const matchedRuleTags: string[] = [];
  const insights: string[] = [];
  let rawScoreDelta = 0;
  let rawLogitBoost = 0;
  let sparseHistoryScaleBonus = 0;

  // 1) Lightweight Handicap pattern (e.g. 52-54.5 kg compensated handicap runners)
  if (
    adj.lightweightHandicapBoost > 0.25 &&
    ctx.isHandicapRace &&
    (effectiveWeight <= 54.5 || weightDelta >= 1.8)
  ) {
    const strength = Math.min(1.25, Math.max(0.55, weightDelta / 3.2 + (effectiveWeight <= 53.5 ? 0.28 : 0)));
    const boostAmt = (adj.lightweightHandicapBoost / 5) * 2.8 * strength;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.lightweightHandicapBoost / 5) * 0.22 * strength;
    matchedRuleTags.push('LIGHTWEIGHT_HANDICAP');
    insights.push(
      `AI Öğrenme · Handikap hafif siklet avantajı (${effectiveWeight.toFixed(1)} kg, +${boostAmt.toFixed(1)}p)`
    );
  }

  // 2) Class drop rebound
  if (adj.classDropReboundBoost > 0.25 && ctx.hasClassDrop) {
    const boostAmt = (adj.classDropReboundBoost / 5) * 2.1;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.classDropReboundBoost / 5) * 0.16;
    matchedRuleTags.push('CLASS_DROP_REBOUND');
    insights.push(`AI Öğrenme · Sınıf düşüşü sıçrama sinyali (+${boostAmt.toFixed(1)}p)`);
  }

  // 3) Equipment switch signal
  const hasEqSwitch =
    ctx.hasEquipmentSwitch ??
    (pastRaces.length > 0 && diffEquipment(horse.equipment, pastRaces[0]?.equipment).changed);
  if (adj.equipmentChangeBoost > 0.25 && hasEqSwitch) {
    const boostAmt = (adj.equipmentChangeBoost / 5) * 1.8;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.equipmentChangeBoost / 5) * 0.14;
    matchedRuleTags.push('EQUIPMENT_SWITCH');
    insights.push(`AI Öğrenme · Takı değişikliği tepkisi (+${boostAmt.toFixed(1)}p)`);
  }

  // 4) Hidden close effort (finished 4th-7th with tight margin or post-layoff prep step)
  const hasHiddenClose =
    pastRaces.some(
      (pr) =>
        pr.position >= 3 &&
        pr.position <= 7 &&
        ((pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined && pr.secondsBehindWinner <= 2.1) ||
          Boolean(pr.lateBreak))
    ) || (ctx.postMonthStepBoost || 0) > 0.1;
  if (adj.hiddenCloseEffortBoost > 0.25 && hasHiddenClose) {
    const boostAmt = (adj.hiddenCloseEffortBoost / 5) * 2.0;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.hiddenCloseEffortBoost / 5) * 0.16;
    matchedRuleTags.push('HIDDEN_CLOSE_EFFORT');
    insights.push(`AI Öğrenme · Gizli yakın fark / koşu görmüşlük (+${boostAmt.toFixed(1)}p)`);
  }

  // 5) Pace collapse closer
  const isCloserStyle =
    ctx.runningStyle === 'Hücumcu' || ctx.runningStyle === 'Bekleme';
  if (adj.closerPaceCollapseBoost > 0.25 && ctx.isHotPace && isCloserStyle) {
    const boostAmt = (adj.closerPaceCollapseBoost / 5) * 1.9;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.closerPaceCollapseBoost / 5) * 0.15;
    matchedRuleTags.push('PACE_COLLAPSE_CLOSER');
    insights.push(`AI Öğrenme · Sert tempoda sprint avantajı (+${boostAmt.toFixed(1)}p)`);
  }

  // 6) Developing / sparse history floor boost (3yo / lightly-raced with readiness signs)
  const isDevelopingSparse =
    pastRaces.length <= 3 &&
    (/2y|3y/i.test(horse.age || '') ||
      (horse.gallops?.length || 0) > 0 ||
      effectiveWeight <= 54.5 ||
      horse.son20 >= ctx.avgSon20 * 0.8);
  if (adj.sparseHistoryFloorBoost > 0.25 && isDevelopingSparse) {
    const boostAmt = (adj.sparseHistoryFloorBoost / 5) * 1.8;
    rawScoreDelta += boostAmt;
    rawLogitBoost += (adj.sparseHistoryFloorBoost / 5) * 0.14;
    sparseHistoryScaleBonus = Math.min(0.16, (adj.sparseHistoryFloorBoost / 5) * 0.16);
    matchedRuleTags.push('SPARSE_HISTORY_DEVELOPING');
  }

  return {
    scoreDelta: Number(Math.min(6.2, rawScoreDelta).toFixed(2)),
    logitBoost: Number(Math.min(0.42, rawLogitBoost).toFixed(4)),
    sparseHistoryScaleBonus: Number(sparseHistoryScaleBonus.toFixed(3)),
    matchedRuleTags,
    insights: insights.slice(0, 2),
  };
}

export function buildAiLearningPromptLines(
  memory: AiLearningMemoryState | null | undefined,
  city?: string,
  raceType?: string
): string[] {
  if (!memory || !Array.isArray(memory.rules) || memory.rules.length === 0) return [];
  const normCity = (city || '').toLowerCase();
  const isHandicap = /handikap|hnd/i.test(raceType || '');
  const prioritized = [...memory.rules]
    .sort((a, b) => {
      const aScore =
        (a.city.toLowerCase() === normCity ? 3 : 0) +
        (isHandicap && /handikap|hnd/i.test(a.raceType) ? 2 : 0) +
        (a.predictedRank >= 5 ? 1 : 0);
      const bScore =
        (b.city.toLowerCase() === normCity ? 3 : 0) +
        (isHandicap && /handikap|hnd/i.test(b.raceType) ? 2 : 0) +
        (b.predictedRank >= 5 ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    })
    .slice(0, 6);

  return prioritized.map(
    (r) =>
      `[AI Öz-Öğrenme Dersi · ${r.city} ${r.raceNumber}.K (#${r.winnerStartNumber} ${r.winnerName} ${r.predictedRank}.Tahmin->1.)] ${r.ruleTitle}: ${r.futureGuidance}`
  );
}
