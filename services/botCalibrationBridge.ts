import {
  AlgorithmSettings,
  AlgorithmWeightKey,
  DEFAULT_ALGORITHM_SETTINGS,
  DEFAULT_GANYANBOT_CONFIG,
  GanyanBotAnalysisConfig,
  GanyanBotCacheEntry,
  GanyanBotLearningLedger,
  GanyanBotLearningOutcomeEntry,
  GanyanBotPresetId,
  Hippodrome,
  Horse,
  Race,
} from '../types';

export const BOT_WEIGHT_BOUNDS: Record<AlgorithmWeightKey, { min: number; max: number; label: string }> = {
  agfWeight: { min: 6, max: 24, label: 'AGF Piyasa' },
  formCloseWeight: { min: 14, max: 32, label: 'Koşu Görmüşlük' },
  layoffTargetWeight: { min: 8, max: 22, label: 'Ara & Hedef' },
  speedGalopWeight: { min: 12, max: 30, label: 'Derece & Galop' },
  handicapCityWeight: { min: 12, max: 30, label: 'HP / Kilo / Şehir' },
  synergyWeight: { min: 8, max: 22, label: 'Pist / Jokey / Takı' },
};

const WEIGHT_KEYS: AlgorithmWeightKey[] = [
  'agfWeight',
  'formCloseWeight',
  'layoffTargetWeight',
  'speedGalopWeight',
  'handicapCityWeight',
  'synergyWeight',
];

export interface GanyanBotPresetSpec {
  id: GanyanBotPresetId;
  name: string;
  desc: string;
  apply: (mainSettings: AlgorithmSettings, prev?: Partial<GanyanBotAnalysisConfig>) => GanyanBotAnalysisConfig;
}

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function normalizeBotWeights(
  raw: Record<AlgorithmWeightKey, number>
): Record<AlgorithmWeightKey, number> {
  const clamped: Record<AlgorithmWeightKey, number> = {
    agfWeight: clampNum(raw.agfWeight, BOT_WEIGHT_BOUNDS.agfWeight.min, BOT_WEIGHT_BOUNDS.agfWeight.max),
    formCloseWeight: clampNum(
      raw.formCloseWeight,
      BOT_WEIGHT_BOUNDS.formCloseWeight.min,
      BOT_WEIGHT_BOUNDS.formCloseWeight.max
    ),
    layoffTargetWeight: clampNum(
      raw.layoffTargetWeight,
      BOT_WEIGHT_BOUNDS.layoffTargetWeight.min,
      BOT_WEIGHT_BOUNDS.layoffTargetWeight.max
    ),
    speedGalopWeight: clampNum(
      raw.speedGalopWeight,
      BOT_WEIGHT_BOUNDS.speedGalopWeight.min,
      BOT_WEIGHT_BOUNDS.speedGalopWeight.max
    ),
    handicapCityWeight: clampNum(
      raw.handicapCityWeight,
      BOT_WEIGHT_BOUNDS.handicapCityWeight.min,
      BOT_WEIGHT_BOUNDS.handicapCityWeight.max
    ),
    synergyWeight: clampNum(
      raw.synergyWeight,
      BOT_WEIGHT_BOUNDS.synergyWeight.min,
      BOT_WEIGHT_BOUNDS.synergyWeight.max
    ),
  };

  const sum = WEIGHT_KEYS.reduce((s, k) => s + clamped[k], 0) || 100;
  const result = {} as Record<AlgorithmWeightKey, number>;
  let running = 0;

  WEIGHT_KEYS.forEach((k, idx) => {
    if (idx === WEIGHT_KEYS.length - 1) {
      result[k] = 100 - running;
    } else {
      const scaled = Math.round((clamped[k] / sum) * 100);
      const bounded = clampNum(scaled, BOT_WEIGHT_BOUNDS[k].min, BOT_WEIGHT_BOUNDS[k].max);
      result[k] = bounded;
      running += bounded;
    }
  });

  // Ensure exact 100 while keeping bounds valid
  let diff = 100 - WEIGHT_KEYS.reduce((s, k) => s + result[k], 0);
  let guard = 0;
  while (diff !== 0 && guard < 40) {
    for (const k of WEIGHT_KEYS) {
      if (diff === 0) break;
      const b = BOT_WEIGHT_BOUNDS[k];
      if (diff > 0 && result[k] < b.max) {
        result[k] += 1;
        diff -= 1;
      } else if (diff < 0 && result[k] > b.min) {
        result[k] -= 1;
        diff += 1;
      }
    }
    guard++;
  }
  return result;
}

export function createBotConfigFromSettings(
  mainSettings: AlgorithmSettings,
  prev?: Partial<GanyanBotAnalysisConfig>,
  presetId: GanyanBotPresetId = 'sync_main'
): GanyanBotAnalysisConfig {
  const weights = normalizeBotWeights({
    agfWeight: mainSettings.agfWeight,
    formCloseWeight: mainSettings.formCloseWeight,
    layoffTargetWeight: mainSettings.layoffTargetWeight,
    speedGalopWeight: mainSettings.speedGalopWeight,
    handicapCityWeight: mainSettings.handicapCityWeight,
    synergyWeight: mainSettings.synergyWeight,
  });

  return {
    presetId,
    ...weights,
    softmaxTemperature: Number(
      clampNum(mainSettings.softmaxTemperature ?? 0.90, 0.55, 1.45).toFixed(2)
    ),
    agfCeilingPct: Math.round(clampNum(mainSettings.agfCeilingPct ?? 16, 5, 35)),
    surpriseSensitivity: Math.round(clampNum(mainSettings.surpriseSensitivity ?? 72, 0, 100)),
    kosuGormeSensitivity: Math.round(clampNum(mainSettings.kosuGormeSensitivity ?? 74, 0, 100)),
    gallopSharpnessWeight: Math.round(clampNum(mainSettings.gallopSharpnessWeight ?? 70, 0, 100)),
    conditionFitSensitivity: Math.round(
      clampNum(mainSettings.conditionFitSensitivity ?? 74, 0, 100)
    ),
    chalkPenaltyStrength: Math.round(clampNum(mainSettings.chalkPenaltyStrength ?? 62, 0, 100)),
    reasoningDepth: prev?.reasoningDepth ?? DEFAULT_GANYANBOT_CONFIG.reasoningDepth,
    minBankoCount: prev?.minBankoCount ?? DEFAULT_GANYANBOT_CONFIG.minBankoCount,
    genisMaxCombinations: prev?.genisMaxCombinations ?? DEFAULT_GANYANBOT_CONFIG.genisMaxCombinations,
    autoLearnToMainCalibration:
      prev?.autoLearnToMainCalibration ?? DEFAULT_GANYANBOT_CONFIG.autoLearnToMainCalibration,
  };
}

export const GANYANBOT_PRESETS: GanyanBotPresetSpec[] = [
  {
    id: 'sync_main',
    name: 'Walk-Forward (Bilimsel Model)',
    desc: '20 günlük Walk-Forward kalibrasyon, M3 Koşullu Logit ve Monte Carlo olasılık modelini birebir kullanır.',
    apply: (mainSettings, prev) => createBotConfigFromSettings(mainSettings, prev, 'sync_main'),
  },
  {
    id: 'balanced_expert',
    name: 'Klasik (Koşu Görme & Pist Standardı)',
    desc: '45+ gün ara sonrası 2./3. koşu, dinçlik, jokeyli idman ve şehir/pist/ırk/mesafe hız standardını öne çıkarır.',
    apply: (_mainSettings, prev) => ({
      presetId: 'balanced_expert',
      agfWeight: 14,
      formCloseWeight: 23,
      layoffTargetWeight: 16,
      speedGalopWeight: 21,
      handicapCityWeight: 16,
      synergyWeight: 10,
      softmaxTemperature: 0.88,
      agfCeilingPct: 14,
      surpriseSensitivity: 80,
      kosuGormeSensitivity: 86,
      gallopSharpnessWeight: 82,
      conditionFitSensitivity: 80,
      chalkPenaltyStrength: 72,
      reasoningDepth: prev?.reasoningDepth ?? 'deep',
      minBankoCount: prev?.minBankoCount ?? 1,
      genisMaxCombinations: prev?.genisMaxCombinations ?? 432,
      autoLearnToMainCalibration: prev?.autoLearnToMainCalibration ?? true,
    }),
  },
];

export const EMPTY_BOT_LEARNING_LEDGER: GanyanBotLearningLedger = {
  version: 1,
  totalEvaluated: 0,
  goodCount: 0,
  beatMainAlgoCount: 0,
  bankoWins: 0,
  bankoTotal: 0,
  surpriseHits: 0,
  surpriseTotal: 0,
  altiliCardsHit: 0,
  altiliCardsTotal: 0,
  recommendedWeights: {
    agfWeight: DEFAULT_ALGORITHM_SETTINGS.agfWeight,
    formCloseWeight: DEFAULT_ALGORITHM_SETTINGS.formCloseWeight,
    layoffTargetWeight: DEFAULT_ALGORITHM_SETTINGS.layoffTargetWeight,
    speedGalopWeight: DEFAULT_ALGORITHM_SETTINGS.speedGalopWeight,
    handicapCityWeight: DEFAULT_ALGORITHM_SETTINGS.handicapCityWeight,
    synergyWeight: DEFAULT_ALGORITHM_SETTINGS.synergyWeight,
  },
  recommendedKnobs: {
    agfCeilingPct: DEFAULT_ALGORITHM_SETTINGS.agfCeilingPct ?? 16,
    surpriseSensitivity: DEFAULT_ALGORITHM_SETTINGS.surpriseSensitivity ?? 72,
    kosuGormeSensitivity: DEFAULT_ALGORITHM_SETTINGS.kosuGormeSensitivity ?? 74,
    gallopSharpnessWeight: DEFAULT_ALGORITHM_SETTINGS.gallopSharpnessWeight ?? 70,
    conditionFitSensitivity: DEFAULT_ALGORITHM_SETTINGS.conditionFitSensitivity ?? 74,
    chalkPenaltyStrength: DEFAULT_ALGORITHM_SETTINGS.chalkPenaltyStrength ?? 62,
    softmaxTemperature: DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature ?? 0.90,
  },
  lastAppliedGoodCount: 0,
  lastAppliedAtMs: null,
  lastAppliedDeltaSummary: [],
  entries: [],
};

function normNo(s: unknown): string {
  return String(s ?? '').replace(/[^\d]/g, '');
}

function findWinnerHorse(race: Race | undefined): Horse | undefined {
  if (!race) return undefined;
  return race.horses.find((h) => h.officialResult?.rank === 1);
}

function findHorseInRace(race: Race | undefined, startNumber: string, nameHint?: string): Horse | undefined {
  if (!race) return undefined;
  const targetNo = normNo(startNumber);
  if (targetNo) {
    const byNo = race.horses.find((h) => normNo(h.startNumber) === targetNo);
    if (byNo) return byNo;
  }
  if (nameHint) {
    const hint = nameHint.toLocaleUpperCase('tr-TR').trim();
    return race.horses.find((h) => h.name.toLocaleUpperCase('tr-TR').includes(hint));
  }
  return undefined;
}

function computeWinnerFactorEdges(
  winner: Horse,
  race: Race
): Partial<Record<AlgorithmWeightKey, number>> {
  const edges: Partial<Record<AlgorithmWeightKey, number>> = {};
  const active = race.horses.filter((h) => !h.scratched);
  if (active.length < 3 || !winner.scoreBreakdown?.factors?.length) return edges;

  WEIGHT_KEYS.forEach((key) => {
    const winRatio = winner.scoreBreakdown?.factors.find((f) => f.key === key)?.ratio;
    if (typeof winRatio !== 'number') return;
    const ratios = active
      .map((h) => h.scoreBreakdown?.factors.find((f) => f.key === key)?.ratio)
      .filter((r): r is number => typeof r === 'number');
    if (ratios.length < 2) return;
    const meanRatio = ratios.reduce((s, x) => s + x, 0) / ratios.length;
    edges[key] = Number((winRatio - meanRatio).toFixed(4));
  });

  return edges;
}

function mergeEdgesList(
  edgesList: Array<Partial<Record<AlgorithmWeightKey, number>>>
): Partial<Record<AlgorithmWeightKey, number>> {
  const out: Partial<Record<AlgorithmWeightKey, number>> = {};
  if (edgesList.length === 0) return out;
  WEIGHT_KEYS.forEach((key) => {
    const vals = edgesList
      .map((e) => e[key])
      .filter((v): v is number => typeof v === 'number');
    if (vals.length > 0) {
      out[key] = Number((vals.reduce((s, x) => s + x, 0) / vals.length).toFixed(4));
    }
  });
  return out;
}

function recomputeRecommendedSettings(
  entries: GanyanBotLearningOutcomeEntry[],
  fallbackLedger: GanyanBotLearningLedger
): {
  recommendedWeights: Record<AlgorithmWeightKey, number>;
  recommendedKnobs: GanyanBotLearningLedger['recommendedKnobs'];
} {
  const goodEntries = entries.filter((e) => e.isGoodPrediction && e.qualityScore > 0);
  if (goodEntries.length === 0) {
    return {
      recommendedWeights: { ...fallbackLedger.recommendedWeights },
      recommendedKnobs: { ...fallbackLedger.recommendedKnobs },
    };
  }

  // Bayesian baseline prior weight equivalent to 2.5 neutral races so a single hit guides gently
  const priorWeight = 2.5;
  const weightAccum: Record<AlgorithmWeightKey, number> = {
    agfWeight: DEFAULT_ALGORITHM_SETTINGS.agfWeight * priorWeight,
    formCloseWeight: DEFAULT_ALGORITHM_SETTINGS.formCloseWeight * priorWeight,
    layoffTargetWeight: DEFAULT_ALGORITHM_SETTINGS.layoffTargetWeight * priorWeight,
    speedGalopWeight: DEFAULT_ALGORITHM_SETTINGS.speedGalopWeight * priorWeight,
    handicapCityWeight: DEFAULT_ALGORITHM_SETTINGS.handicapCityWeight * priorWeight,
    synergyWeight: DEFAULT_ALGORITHM_SETTINGS.synergyWeight * priorWeight,
  };
  let totalWMass = priorWeight;

  const knobAccum = {
    agfCeilingPct: (DEFAULT_ALGORITHM_SETTINGS.agfCeilingPct ?? 16) * priorWeight,
    surpriseSensitivity: (DEFAULT_ALGORITHM_SETTINGS.surpriseSensitivity ?? 72) * priorWeight,
    kosuGormeSensitivity: (DEFAULT_ALGORITHM_SETTINGS.kosuGormeSensitivity ?? 74) * priorWeight,
    gallopSharpnessWeight: (DEFAULT_ALGORITHM_SETTINGS.gallopSharpnessWeight ?? 70) * priorWeight,
    conditionFitSensitivity: (DEFAULT_ALGORITHM_SETTINGS.conditionFitSensitivity ?? 74) * priorWeight,
    chalkPenaltyStrength: (DEFAULT_ALGORITHM_SETTINGS.chalkPenaltyStrength ?? 62) * priorWeight,
    softmaxTemperature: (DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature ?? 0.90) * priorWeight,
  };
  let totalKMass = priorWeight;

  goodEntries.forEach((entry) => {
    const sampleMass = Math.max(0.4, entry.qualityScore * (entry.beatMainAlgo ? 1.25 : 1.0));
    totalWMass += sampleMass;
    totalKMass += sampleMass;

    const snap = entry.configSnapshot;
    const isSurpriseHit =
      entry.winnerAgfRank >= 4 ||
      entry.winnerGanyan >= 5.0 ||
      entry.outcomeType === 'race_surprise_win' ||
      entry.outcomeType === 'altili_surprise_win' ||
      entry.outcomeType === 'altili_surprise_place';

    WEIGHT_KEYS.forEach((key) => {
      const baseSnapVal =
        typeof snap?.[key] === 'number'
          ? (snap[key] as number)
          : DEFAULT_ALGORITHM_SETTINGS[key];
      const factorEdge = entry.factorEdges?.[key] ?? 0;
      // Reward criteria where verified Bot-picked winners significantly beat the field
      const edgeShift = key === 'agfWeight' && isSurpriseHit ? -2.2 : factorEdge * 12;
      weightAccum[key] += (baseSnapVal + edgeShift) * sampleMass;
    });

    const baseAgfCap =
      typeof snap?.agfCeilingPct === 'number'
        ? snap.agfCeilingPct
        : DEFAULT_ALGORITHM_SETTINGS.agfCeilingPct ?? 16;
    const baseSurprise =
      typeof snap?.surpriseSensitivity === 'number'
        ? snap.surpriseSensitivity
        : DEFAULT_ALGORITHM_SETTINGS.surpriseSensitivity ?? 72;
    const baseKosuGorme =
      typeof snap?.kosuGormeSensitivity === 'number'
        ? snap.kosuGormeSensitivity
        : DEFAULT_ALGORITHM_SETTINGS.kosuGormeSensitivity ?? 74;
    const baseGallop =
      typeof snap?.gallopSharpnessWeight === 'number'
        ? snap.gallopSharpnessWeight
        : DEFAULT_ALGORITHM_SETTINGS.gallopSharpnessWeight ?? 70;
    const baseCond =
      typeof snap?.conditionFitSensitivity === 'number'
        ? snap.conditionFitSensitivity
        : DEFAULT_ALGORITHM_SETTINGS.conditionFitSensitivity ?? 74;
    const baseChalk =
      typeof snap?.chalkPenaltyStrength === 'number'
        ? snap.chalkPenaltyStrength
        : DEFAULT_ALGORITHM_SETTINGS.chalkPenaltyStrength ?? 62;
    const baseTemp =
      typeof snap?.softmaxTemperature === 'number'
        ? snap.softmaxTemperature
        : DEFAULT_ALGORITHM_SETTINGS.softmaxTemperature ?? 0.90;

    const formEdge = entry.factorEdges?.formCloseWeight ?? 0;
    const gallopEdge = entry.factorEdges?.speedGalopWeight ?? 0;
    const condEdge = Math.max(
      entry.factorEdges?.handicapCityWeight ?? 0,
      entry.factorEdges?.synergyWeight ?? 0
    );

    knobAccum.agfCeilingPct +=
      (isSurpriseHit ? Math.min(baseAgfCap, 13) : baseAgfCap) * sampleMass;
    knobAccum.surpriseSensitivity +=
      (isSurpriseHit ? Math.max(baseSurprise, 82) : baseSurprise) * sampleMass;
    knobAccum.kosuGormeSensitivity +=
      clampNum(baseKosuGorme + formEdge * 18, 45, 95) * sampleMass;
    knobAccum.gallopSharpnessWeight +=
      clampNum(baseGallop + gallopEdge * 18, 45, 95) * sampleMass;
    knobAccum.conditionFitSensitivity +=
      clampNum(baseCond + condEdge * 18, 45, 95) * sampleMass;
    knobAccum.chalkPenaltyStrength +=
      (isSurpriseHit ? Math.max(baseChalk, 76) : baseChalk) * sampleMass;
    knobAccum.softmaxTemperature += clampNum(baseTemp, 0.72, 1.20) * sampleMass;
  });

  const recommendedWeights = normalizeBotWeights({
    agfWeight: weightAccum.agfWeight / totalWMass,
    formCloseWeight: weightAccum.formCloseWeight / totalWMass,
    layoffTargetWeight: weightAccum.layoffTargetWeight / totalWMass,
    speedGalopWeight: weightAccum.speedGalopWeight / totalWMass,
    handicapCityWeight: weightAccum.handicapCityWeight / totalWMass,
    synergyWeight: weightAccum.synergyWeight / totalWMass,
  });

  const recommendedKnobs = {
    agfCeilingPct: Math.round(clampNum(knobAccum.agfCeilingPct / totalKMass, 8, 28)),
    surpriseSensitivity: Math.round(clampNum(knobAccum.surpriseSensitivity / totalKMass, 40, 95)),
    kosuGormeSensitivity: Math.round(clampNum(knobAccum.kosuGormeSensitivity / totalKMass, 45, 95)),
    gallopSharpnessWeight: Math.round(clampNum(knobAccum.gallopSharpnessWeight / totalKMass, 45, 95)),
    conditionFitSensitivity: Math.round(
      clampNum(knobAccum.conditionFitSensitivity / totalKMass, 45, 95)
    ),
    chalkPenaltyStrength: Math.round(clampNum(knobAccum.chalkPenaltyStrength / totalKMass, 35, 90)),
    softmaxTemperature: Number(clampNum(knobAccum.softmaxTemperature / totalKMass, 0.70, 1.25).toFixed(2)),
  };

  return { recommendedWeights, recommendedKnobs };
}

export function evaluateBotPredictionsAgainstBulletin(
  botCache: Record<string, GanyanBotCacheEntry>,
  hippodromes: Hippodrome[],
  currentLedger: GanyanBotLearningLedger = EMPTY_BOT_LEARNING_LEDGER
): {
  ledger: GanyanBotLearningLedger;
  newEntries: GanyanBotLearningOutcomeEntry[];
  newlyGoodCount: number;
} {
  const existingKeys = new Set(currentLedger.entries.map((e) => e.evalKey));
  const newEntries: GanyanBotLearningOutcomeEntry[] = [];
  const now = Date.now();

  hippodromes.forEach((hippo) => {
    const prefix = `${hippo.date}_${hippo.key}_`;

    Object.entries(botCache).forEach(([cacheKey, entry]) => {
      if (!cacheKey.startsWith(prefix)) return;

      if (entry.mode === 'race') {
        const race = hippo.races.find((r) => r.number === entry.raceNumber);
        const winner = findWinnerHorse(race);
        if (!race || !winner) return;

        const evalKey = `${cacheKey}::R${race.number}`;
        if (existingKeys.has(evalKey)) return;
        existingKeys.add(evalKey);

        const winNo = normNo(winner.startNumber);
        const botHit = entry.result.rankedPicks.find((p) => normNo(p.startNumber) === winNo);
        const botWinRank = botHit ? botHit.rank : null;

        const mainSorted = [...race.horses]
          .filter((h) => !h.scratched)
          .sort((a, b) => b.predictionScore - a.predictionScore);
        const mainWinIdx = mainSorted.findIndex((h) => normNo(h.startNumber) === winNo);
        const mainWinRank = mainWinIdx >= 0 ? mainWinIdx + 1 : 99;

        const winAgfRank = winner.officialResult?.agfRank || winner.agfRank || 0;
        const winGny = winner.officialResult?.ganyan || winner.ganyan || 0;
        const isSurpriseWinner = (winAgfRank >= 4 && winGny >= 5.0) || winGny >= 7.5;
        const beatMainAlgo = botWinRank !== null && botWinRank < mainWinRank;

        let isGoodPrediction = false;
        let qualityScore = 0;
        let outcomeType: GanyanBotLearningOutcomeEntry['outcomeType'] = 'race_miss';
        let summaryNote = `${hippo.name} ${race.number}. Koşu (#${winner.startNumber} ${winner.name}) — Bot sıralaması ilk 3 dışında kaldı.`;

        if (botWinRank === 1) {
          isGoodPrediction = true;
          qualityScore = isSurpriseWinner ? 1.0 : 0.92;
          outcomeType = 'race_top1_win';
          summaryNote = `${hippo.name} ${race.number}. Koşu: Bot 1. aday #${winner.startNumber} ${winner.name} kazandı${isSurpriseWinner ? ' (Sürpriz!)' : ''}.`;
        } else if (botWinRank === 2 && mainWinRank > 1) {
          isGoodPrediction = true;
          qualityScore = 0.85;
          outcomeType = 'race_top2_beat_main';
          summaryNote = `${hippo.name} ${race.number}. Koşu: Bot 2. aday #${winner.startNumber} ${winner.name} kazandı (Ana Model: ${mainWinRank}.).`;
        } else if (botWinRank !== null && botWinRank <= 3 && isSurpriseWinner) {
          isGoodPrediction = true;
          qualityScore = 0.80;
          outcomeType = 'race_surprise_win';
          summaryNote = `${hippo.name} ${race.number}. Koşu: Bot ${botWinRank}. sıradan sürpriz #${winner.startNumber} ${winner.name} yakaladı.`;
        } else if (botWinRank !== null && botWinRank <= 3 && mainWinRank > 3) {
          isGoodPrediction = true;
          qualityScore = 0.72;
          outcomeType = 'race_top3_beat_main';
          summaryNote = `${hippo.name} ${race.number}. Koşu: Bot ilk-3 içinde #${winner.startNumber} ${winner.name} yakaladı (Ana Model İlk-3 dışı).`;
        }

        newEntries.push({
          evalKey,
          cacheKey,
          dateStr: hippo.date,
          hippoKey: hippo.key,
          hippodromeName: hippo.name,
          raceNumber: race.number,
          mode: 'race',
          outcomeType,
          isGoodPrediction,
          beatMainAlgo,
          qualityScore,
          winnerHorseName: winner.name,
          winnerStartNumber: winner.startNumber,
          winnerAgfRank: winAgfRank,
          winnerGanyan: winGny,
          factorEdges: isGoodPrediction ? computeWinnerFactorEdges(winner, race) : undefined,
          configSnapshot: entry.configSnapshot,
          summaryNote,
          evaluatedAtMs: now,
        });
        return;
      }

      // mode === 'altili'
      // 1) AI Banko
      const banko = entry.result.banko;
      const bankoRace = hippo.races.find((r) => r.number === banko.raceNumber);
      const bankoWinner = findWinnerHorse(bankoRace);
      if (bankoRace && bankoWinner) {
        const evalKey = `${cacheKey}::BANKO_R${bankoRace.number}`;
        if (!existingKeys.has(evalKey)) {
          existingKeys.add(evalKey);
          const isHit = normNo(bankoWinner.startNumber) === normNo(banko.startNumber);
          const mainTop1 = [...bankoRace.horses]
            .filter((h) => !h.scratched)
            .sort((a, b) => b.predictionScore - a.predictionScore)[0];
          const beatMainAlgo = Boolean(isHit && mainTop1 && normNo(mainTop1.startNumber) !== normNo(bankoWinner.startNumber));
          const winAgfRank = bankoWinner.officialResult?.agfRank || bankoWinner.agfRank || 0;
          const winGny = bankoWinner.officialResult?.ganyan || bankoWinner.ganyan || 0;

          newEntries.push({
            evalKey,
            cacheKey,
            dateStr: hippo.date,
            hippoKey: hippo.key,
            hippodromeName: hippo.name,
            raceNumber: bankoRace.number,
            mode: 'altili',
            outcomeType: isHit ? 'altili_banko_win' : 'altili_banko_miss',
            isGoodPrediction: isHit,
            beatMainAlgo,
            qualityScore: isHit ? 1.0 : 0,
            winnerHorseName: bankoWinner.name,
            winnerStartNumber: bankoWinner.startNumber,
            winnerAgfRank: winAgfRank,
            winnerGanyan: winGny,
            factorEdges: isHit ? computeWinnerFactorEdges(bankoWinner, bankoRace) : undefined,
            configSnapshot: entry.configSnapshot,
            summaryNote: isHit
              ? `${hippo.name} ${bankoRace.number}. Koşu: AI Banko #${banko.startNumber} ${bankoWinner.name} kazandı!`
              : `${hippo.name} ${bankoRace.number}. Koşu: AI Banko #${banko.startNumber} kazanamadı (Kazanan: #${bankoWinner.startNumber}).`,
            evaluatedAtMs: now,
          });
        }
      }

      // 2) AI Sürpriz Alarmı
      const surp = entry.result.surpriseAlert;
      const surpRace = hippo.races.find((r) => r.number === surp.raceNumber);
      const surpWinner = findWinnerHorse(surpRace);
      if (surpRace && surpWinner) {
        const evalKey = `${cacheKey}::SURP_R${surpRace.number}`;
        if (!existingKeys.has(evalKey)) {
          existingKeys.add(evalKey);
          const surpHorse = findHorseInRace(surpRace, surp.startNumber, surp.horseName);
          const offRank = surpHorse?.officialResult?.rank ?? 99;
          const agfRank = surpHorse?.officialResult?.agfRank || surpHorse?.agfRank || 0;
          const gny = surpHorse?.officialResult?.ganyan || surpHorse?.ganyan || 0;
          const mainTop3 = [...surpRace.horses]
            .filter((h) => !h.scratched)
            .sort((a, b) => b.predictionScore - a.predictionScore)
            .slice(0, 3);
          const inMainTop3 = Boolean(surpHorse && mainTop3.some((m) => m.id === surpHorse.id));

          let outcomeType: GanyanBotLearningOutcomeEntry['outcomeType'] = 'altili_surprise_miss';
          let isGood = false;
          let quality = 0;
          let note = `${hippo.name} ${surpRace.number}. Koşu: AI Sürpriz Alarmı #${surp.startNumber} ilk 3 dışında (${offRank}.).`;

          if (offRank === 1) {
            outcomeType = 'altili_surprise_win';
            isGood = true;
            quality = 0.96;
            note = `${hippo.name} ${surpRace.number}. Koşu: AI Sürpriz Alarmı #${surp.startNumber} ${surpHorse?.name || surp.horseName} KAZANDI!`;
          } else if (offRank === 2 || offRank === 3) {
            outcomeType = 'altili_surprise_place';
            isGood = true;
            quality = 0.72;
            note = `${hippo.name} ${surpRace.number}. Koşu: AI Sürpriz Alarmı #${surp.startNumber} ${surpHorse?.name || surp.horseName} ${offRank}. oldu (Plase/Sürpriz).`;
          }

          newEntries.push({
            evalKey,
            cacheKey,
            dateStr: hippo.date,
            hippoKey: hippo.key,
            hippodromeName: hippo.name,
            raceNumber: surpRace.number,
            mode: 'altili',
            outcomeType,
            isGoodPrediction: isGood,
            beatMainAlgo: isGood && !inMainTop3,
            qualityScore: quality,
            winnerHorseName: surpHorse?.name || surp.horseName,
            winnerStartNumber: surp.startNumber,
            winnerAgfRank: agfRank,
            winnerGanyan: gny,
            factorEdges: isGood && surpHorse ? computeWinnerFactorEdges(surpHorse, surpRace) : undefined,
            configSnapshot: entry.configSnapshot,
            summaryNote: note,
            evaluatedAtMs: now,
          });
        }
      }

      // 3) Full Altılı Card evaluation once all legs finish
      const ekoLegs = entry.result.ekonomikLegs || [];
      const genLegs = entry.result.genisLegs || [];
      if (ekoLegs.length >= 5) {
        const evalKey = `${cacheKey}::ALTILI_CARD`;
        if (!existingKeys.has(evalKey)) {
          const legStatus = ekoLegs.map((eLeg, idx) => {
            const gLeg = genLegs[idx] || eLeg;
            const rObj = hippo.races.find((r) => r.number === eLeg.raceNumber);
            const win = findWinnerHorse(rObj);
            if (!rObj || !win) return null;
            const winNo = normNo(win.startNumber);
            const ekoHit = eLeg.startNumbers.some((n) => normNo(n) === winNo);
            const genHit = gLeg.startNumbers.some((n) => normNo(n) === winNo);
            const mainTopK = [...rObj.horses]
              .filter((h) => !h.scratched)
              .sort((a, b) => b.predictionScore - a.predictionScore)
              .slice(0, Math.max(1, eLeg.startNumbers.length));
            const mainEquivHit = mainTopK.some((h) => normNo(h.startNumber) === winNo);
            return {
              rObj,
              win,
              ekoHit,
              genHit,
              mainEquivHit,
            };
          });

          if (legStatus.every((s) => s !== null)) {
            existingKeys.add(evalKey);
            const resolved = legStatus as Array<{
              rObj: Race;
              win: Horse;
              ekoHit: boolean;
              genHit: boolean;
              mainEquivHit: boolean;
            }>;
            const ekoHits = resolved.filter((x) => x.ekoHit).length;
            const genHits = resolved.filter((x) => x.genHit).length;
            const mainHits = resolved.filter((x) => x.mainEquivHit).length;
            const totalLegs = resolved.length;

            const isGood =
              ekoHits === totalLegs ||
              genHits === totalLegs ||
              (ekoHits >= Math.max(4, totalLegs - 1) && ekoHits >= mainHits);
            const quality =
              ekoHits === totalLegs
                ? 1.0
                : genHits === totalLegs
                  ? 0.90
                  : isGood
                    ? 0.76
                    : 0;
            const beatMainAlgo = ekoHits > mainHits || (genHits === totalLegs && mainHits < totalLegs);

            const hitEdges = mergeEdgesList(
              resolved
                .filter((x) => x.genHit)
                .map((x) => computeWinnerFactorEdges(x.win, x.rObj))
            );
            const lastLeg = resolved[resolved.length - 1];

            newEntries.push({
              evalKey,
              cacheKey,
              dateStr: hippo.date,
              hippoKey: hippo.key,
              hippodromeName: hippo.name,
              raceNumber: lastLeg.rObj.number,
              mode: 'altili',
              outcomeType: isGood ? 'altili_card_hit' : 'altili_card_miss',
              isGoodPrediction: isGood,
              beatMainAlgo,
              qualityScore: quality,
              winnerHorseName: `${ekoHits}/${totalLegs} Eko · ${genHits}/${totalLegs} Geniş`,
              winnerStartNumber: `${ekoHits}/${totalLegs}`,
              winnerAgfRank: 0,
              winnerGanyan: 0,
              factorEdges: isGood ? hitEdges : undefined,
              configSnapshot: entry.configSnapshot,
              summaryNote: isGood
                ? `${hippo.name} ${entry.windowLabel}: Bot Altılı başarılı (Eko ${ekoHits}/${totalLegs}, Geniş ${genHits}/${totalLegs} · Ana Model ${mainHits}/${totalLegs}).`
                : `${hippo.name} ${entry.windowLabel}: Bot Altılı tamamlandı (Eko ${ekoHits}/${totalLegs}, Geniş ${genHits}/${totalLegs}).`,
              evaluatedAtMs: now,
            });
          }
        }
      }
    });
  });

  if (newEntries.length === 0) {
    return { ledger: currentLedger, newEntries: [], newlyGoodCount: 0 };
  }

  const combinedEntries = [...newEntries, ...currentLedger.entries]
    .sort((a, b) => b.evaluatedAtMs - a.evaluatedAtMs)
    .slice(0, 80);

  const newlyGoodCount = newEntries.filter((e) => e.isGoodPrediction).length;
  const { recommendedWeights, recommendedKnobs } = recomputeRecommendedSettings(
    combinedEntries,
    currentLedger
  );

  let totalEvaluated = 0;
  let goodCount = 0;
  let beatMainAlgoCount = 0;
  let bankoWins = 0;
  let bankoTotal = 0;
  let surpriseHits = 0;
  let surpriseTotal = 0;
  let altiliCardsHit = 0;
  let altiliCardsTotal = 0;

  combinedEntries.forEach((e) => {
    totalEvaluated += 1;
    if (e.isGoodPrediction) goodCount += 1;
    if (e.beatMainAlgo) beatMainAlgoCount += 1;
    if (e.outcomeType === 'altili_banko_win' || e.outcomeType === 'altili_banko_miss') {
      bankoTotal += 1;
      if (e.outcomeType === 'altili_banko_win') bankoWins += 1;
    } else if (
      e.outcomeType === 'altili_surprise_win' ||
      e.outcomeType === 'altili_surprise_place' ||
      e.outcomeType === 'altili_surprise_miss'
    ) {
      surpriseTotal += 1;
      if (e.isGoodPrediction) surpriseHits += 1;
    } else if (e.outcomeType === 'altili_card_hit' || e.outcomeType === 'altili_card_miss') {
      altiliCardsTotal += 1;
      if (e.outcomeType === 'altili_card_hit') altiliCardsHit += 1;
    }
  });

  const updatedLedger: GanyanBotLearningLedger = {
    ...currentLedger,
    version: 1,
    totalEvaluated,
    goodCount,
    beatMainAlgoCount,
    bankoWins,
    bankoTotal,
    surpriseHits,
    surpriseTotal,
    altiliCardsHit,
    altiliCardsTotal,
    recommendedWeights,
    recommendedKnobs,
    entries: combinedEntries,
  };

  return { ledger: updatedLedger, newEntries, newlyGoodCount };
}

export function deriveMainCalibrationImprovement(
  currentSettings: AlgorithmSettings,
  ledger: GanyanBotLearningLedger
): {
  updatedSettings: AlgorithmSettings;
  changed: boolean;
  deltaSummary: string[];
} {
  if (ledger.goodCount <= 0) {
    return { updatedSettings: currentSettings, changed: false, deltaSummary: [] };
  }

  const lockedKeys = new Set(currentSettings.lockedParamKeys || []);
  const stepAlpha = Math.min(0.45, 0.2 + ledger.goodCount * 0.04);

  const nextWeightsRaw: Record<AlgorithmWeightKey, number> = {
    agfWeight: currentSettings.agfWeight,
    formCloseWeight: currentSettings.formCloseWeight,
    layoffTargetWeight: currentSettings.layoffTargetWeight,
    speedGalopWeight: currentSettings.speedGalopWeight,
    handicapCityWeight: currentSettings.handicapCityWeight,
    synergyWeight: currentSettings.synergyWeight,
  };

  WEIGHT_KEYS.forEach((k) => {
    if (lockedKeys.has(k)) return;
    const rawTarget = ledger.recommendedWeights[k];
    const delta = (rawTarget - currentSettings[k]) * stepAlpha;
    const boundedDelta = clampNum(Math.round(delta), -2, 2);
    const bounds = BOT_WEIGHT_BOUNDS[k];
    nextWeightsRaw[k] = clampNum(currentSettings[k] + boundedDelta, bounds.min, bounds.max);
  });

  const normalizedWeights = normalizeBotWeights(nextWeightsRaw);

  const nudgeIntKnob = (
    key: keyof GanyanBotLearningLedger['recommendedKnobs'],
    currentVal: number,
    min: number,
    max: number
  ): number => {
    if (lockedKeys.has(key)) return currentVal;
    const targetVal = ledger.recommendedKnobs[key];
    const delta = clampNum(Math.round((targetVal - currentVal) * stepAlpha), -4, 4);
    return Math.round(clampNum(currentVal + delta, min, max));
  };

  const nextAgfCap = nudgeIntKnob('agfCeilingPct', currentSettings.agfCeilingPct ?? 16, 5, 35);
  const nextSurprise = nudgeIntKnob(
    'surpriseSensitivity',
    currentSettings.surpriseSensitivity ?? 72,
    0,
    100
  );
  const nextKosuGorme = nudgeIntKnob(
    'kosuGormeSensitivity',
    currentSettings.kosuGormeSensitivity ?? 74,
    0,
    100
  );
  const nextGallop = nudgeIntKnob(
    'gallopSharpnessWeight',
    currentSettings.gallopSharpnessWeight ?? 70,
    0,
    100
  );
  const nextCondFit = nudgeIntKnob(
    'conditionFitSensitivity',
    currentSettings.conditionFitSensitivity ?? 74,
    0,
    100
  );
  const nextChalk = nudgeIntKnob(
    'chalkPenaltyStrength',
    currentSettings.chalkPenaltyStrength ?? 62,
    0,
    100
  );

  const curTemp = currentSettings.softmaxTemperature ?? 0.90;
  const nextTemp = lockedKeys.has('softmaxTemperature')
    ? curTemp
    : Number(
        clampNum(
          curTemp + clampNum((ledger.recommendedKnobs.softmaxTemperature - curTemp) * stepAlpha, -0.03, 0.03),
          0.60,
          1.35
        ).toFixed(2)
      );

  const updatedSettings: AlgorithmSettings = {
    ...currentSettings,
    ...normalizedWeights,
    agfCeilingPct: nextAgfCap,
    surpriseSensitivity: nextSurprise,
    kosuGormeSensitivity: nextKosuGorme,
    gallopSharpnessWeight: nextGallop,
    conditionFitSensitivity: nextCondFit,
    chalkPenaltyStrength: nextChalk,
    softmaxTemperature: nextTemp,
  };

  const deltaSummary: string[] = [];
  WEIGHT_KEYS.forEach((k) => {
    const diff = updatedSettings[k] - currentSettings[k];
    if (diff !== 0) {
      deltaSummary.push(`${BOT_WEIGHT_BOUNDS[k].label} ${diff > 0 ? `+${diff}` : diff}%`);
    }
  });
  const knobChecks: Array<{ label: string; before: number; after: number; suffix?: string }> = [
    {
      label: 'AGF Tavan',
      before: currentSettings.agfCeilingPct ?? 16,
      after: nextAgfCap,
      suffix: '%',
    },
    {
      label: 'Sürpriz',
      before: currentSettings.surpriseSensitivity ?? 72,
      after: nextSurprise,
    },
    {
      label: 'Koşu Görme',
      before: currentSettings.kosuGormeSensitivity ?? 74,
      after: nextKosuGorme,
    },
    {
      label: 'Galop',
      before: currentSettings.gallopSharpnessWeight ?? 70,
      after: nextGallop,
    },
    {
      label: 'Şart/Zemin',
      before: currentSettings.conditionFitSensitivity ?? 74,
      after: nextCondFit,
    },
    {
      label: 'Favori Freni',
      before: currentSettings.chalkPenaltyStrength ?? 62,
      after: nextChalk,
    },
  ];
  knobChecks.forEach((kc) => {
    if (kc.after !== kc.before) {
      deltaSummary.push(`${kc.label} ${kc.before}${kc.suffix || ''}→${kc.after}${kc.suffix || ''}`);
    }
  });
  if (Math.abs(nextTemp - curTemp) >= 0.01) {
    deltaSummary.push(`Softmax T ${curTemp.toFixed(2)}→${nextTemp.toFixed(2)}`);
  }

  return {
    updatedSettings,
    changed: deltaSummary.length > 0,
    deltaSummary,
  };
}
