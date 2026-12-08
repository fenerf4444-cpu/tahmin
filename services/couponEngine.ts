import {
  AltiliLegHorse,
  AltiliLegPick,
  AltiliTemplate,
  DashboardDoublePick,
  DashboardSpotlightPick,
  GanyanTemplatePick,
  Hippodrome,
  HippodromeDashboardSummary,
  Horse,
  Race,
} from '../types';

function getSortedActive(race: Race): Horse[] {
  return [...race.horses]
    .filter((h) => !h.scratched)
    .sort((a, b) => b.predictionScore - a.predictionScore);
}

/**
 * Estimates normalized runner win probability (%) strictly from model predictions & AGF
 * (never branches on live `horse.ganyan` once AGF exists).
 */
function getFieldWinProbMap(sorted: Horse[]): Map<string, number> {
  const map = new Map<string, number>();
  if (sorted.length === 0) return map;

  const rawProbs = sorted.map((h) => {
    const wp = h.scoreBreakdown?.winProbPct;
    return typeof wp === 'number' && Number.isFinite(wp) && wp > 0 ? wp : 0;
  });
  const sumRaw = rawProbs.reduce((acc, v) => acc + v, 0);

  if (sumRaw > 20) {
    sorted.forEach((h, idx) => {
      map.set(h.id, (rawProbs[idx] / sumRaw) * 100);
    });
    return map;
  }

  // Fallback softmax over predictionScore when Monte Carlo probabilities aren't populated
  const maxS = Math.max(...sorted.map((h) => h.predictionScore || 50));
  const exps = sorted.map((h) => Math.exp(((h.predictionScore || 50) - maxS) / 7.5));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  sorted.forEach((h, idx) => {
    map.set(h.id, (exps[idx] / sumExp) * 100);
  });
  return map;
}

function getSurpriseValueScore(h: Horse): number {
  const sIdx = h.scoreBreakdown?.surpriseIndex || 0;
  const edgePct = Math.max(0, h.scoreBreakdown?.modelVsMarketEdgePct || 0);
  const winProb = h.scoreBreakdown?.winProbPct || 0;
  const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
  const agfTrendBonus = h.scoreBreakdown?.agfTrend?.isValueRebound
    ? 14
    : h.scoreBreakdown?.agfTrend?.isConfirmedRise
      ? 6
      : 0;
  // Use AGF strictly (live Ganyan drops once racing starts)
  const underdogBonus =
    agf > 0 && agf < 10
      ? 18
      : agf > 0 && agf < 16
        ? 10
        : h.agfRank >= 4
          ? 12
          : 0;
  const tagBonus =
    h.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz'
      ? 16
      : (h.scoreBreakdown?.fundamentalRank || 99) <= 3
        ? 10
        : 0;
  const cycleTag = h.scoreBreakdown?.postMonthCycleTag;
  const cycleBonus =
    cycleTag === 'POST_45_PEAK_WINNER' || cycleTag === 'DINCLIK_UZMANI'
      ? 16
      : cycleTag === 'POST_45_2ND' || cycleTag === 'POST_45_3RD'
        ? 12
        : cycleTag === 'POST_30_2ND' || cycleTag === 'POST_30_3RD' || cycleTag === 'POST_30_WINNER'
          ? 6
          : 0;
  const stdDelta = h.scoreBreakdown?.standardDeltaPer100m;
  const stdBonus =
    typeof stdDelta === 'number'
      ? stdDelta >= 0.05
        ? 12
        : stdDelta >= 0.02
          ? 6
          : stdDelta <= -0.07
            ? -6
            : 0
      : 0;
  const calReadiness = h.scoreBreakdown?.calendarProfile?.readinessScore ?? 60;
  const calBonus = calReadiness >= 84 ? 8 : calReadiness <= 42 ? -7 : 0;
  const fieldSpeedBonus =
    (h.scoreBreakdown?.fieldEdgeSummary?.speedEdgeSecPer100 ?? 0) >= 0.06 ? 7 : 0;
  return (
    h.predictionScore * 0.52 +
    sIdx * 0.36 +
    edgePct * 1.45 +
    winProb * 0.45 +
    underdogBonus +
    agfTrendBonus +
    tagBonus +
    cycleBonus +
    stdBonus +
    calBonus +
    fieldSpeedBonus
  );
}

export function pickRaceSurpriseHorse(race: Race, excludeIds: Set<string>): Horse | null {
  const active = race.horses.filter((h) => !h.scratched && !excludeIds.has(h.id));
  if (active.length === 0) return null;

  // Prefer horses not dominating AGF #1/#2 that carry genuine surprise/standard/cycle metrics
  const pool = active.filter((h) => {
    const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
    const stdDelta = h.scoreBreakdown?.standardDeltaPer100m ?? 0;
    const cycleTag = h.scoreBreakdown?.postMonthCycleTag;
    const isStrongCycle =
      cycleTag === 'POST_45_PEAK_WINNER' ||
      cycleTag === 'DINCLIK_UZMANI' ||
      cycleTag === 'POST_45_2ND' ||
      cycleTag === 'POST_45_3RD';
    return (
      (h.agfRank >= 3 || agf < 18 || agf === 0) &&
      ((h.scoreBreakdown?.surpriseIndex || 0) >= 30 ||
        Boolean(h.scoreBreakdown?.agfTrend?.isValueRebound) ||
        stdDelta >= 0.04 ||
        isStrongCycle)
    );
  });

  const candidates = pool.length > 0 ? pool : active;
  return [...candidates].sort((a, b) => getSurpriseValueScore(b) - getSurpriseValueScore(a))[0] || null;
}

function buildHumanReason(
  horse: Horse,
  race: Race,
  mode: 'banko' | 'bomba' | 'ganyan',
  probGap?: number
): string {
  const ep = horse.scoreBreakdown?.expertPerspective;
  const agfTrend = horse.scoreBreakdown?.agfTrend;
  const insights = (horse.scoreBreakdown?.insights || []).filter(
    (s) =>
      !s.includes('AGF 1. atı') &&
      !s.includes('AGF 2. atı') &&
      !s.includes('AGF 1. sıradaki') &&
      !s.includes('AGF 2. sıradaki')
  );
  const parts: string[] = [];

  const postMonthTag = horse.scoreBreakdown?.postMonthCycleTag;
  const postMonthLabel = horse.scoreBreakdown?.postMonthStateLabel;
  const isPost45Cycle =
    postMonthTag === 'POST_45_PEAK_WINNER' ||
    postMonthTag === 'POST_45_2ND' ||
    postMonthTag === 'POST_45_3RD' ||
    postMonthTag === 'DINCLIK_UZMANI';

  const stdDelta = horse.scoreBreakdown?.standardDeltaPer100m;
  const hasAboveStandard = typeof stdDelta === 'number' && stdDelta >= 0.04;

  const fieldEdge = horse.scoreBreakdown?.fieldEdgeSummary;
  const calProfile = horse.scoreBreakdown?.calendarProfile;

  if (mode === 'banko') {
    const winP = horse.scoreBreakdown?.winProbPct;
    if (typeof winP === 'number' && typeof probGap === 'number' && probGap >= 5) {
      parts.push(`%${winP.toFixed(1)} kazanma olasılığı ve en yakın rakibine +%${probGap.toFixed(1)} net farkla öne çıkıyor.`);
    } else if (fieldEdge && fieldEdge.safGucGapVsNext >= 4) {
      parts.push(`${fieldEdge.summary} ile rakiplerinin belirgin önünde.`);
    }
    if (calProfile && calProfile.readinessScore >= 82 && parts.length < 2) {
      parts.push(`Koşu takviminde ${calProfile.cadenceTag.toLocaleLowerCase('tr-TR')} (${calProfile.summary}) penceresinde.`);
    } else if (hasAboveStandard && typeof stdDelta === 'number') {
      parts.push(`${race.surfaceLabel} pist/mesafe standardının +${stdDelta.toFixed(2)} sn/100m üzerinde dereceye sahip.`);
    } else if (isPost45Cycle && postMonthLabel) {
      parts.push(`${postMonthLabel} döngüsüyle hedef koşusuna zirvede çıkıyor.`);
    } else if (ep?.layoffVerdict && ep.layoffVerdict !== 'Standart Aralık') {
      parts.push(`${ep.layoffVerdict} durumuyla formunun zirvesinde.`);
    }
    if (ep?.sameSurfaceSpeedRank && ep.sameSurfaceSpeedRank <= 2 && parts.length < 2) {
      parts.push(`${race.surfaceLabel} pistte grubun en iyi derecelerinden birine sahip.`);
    }
    if (agfTrend?.isConfirmedRise && parts.length < 2) {
      parts.push('Önceki koşularına göre form destekli AGF yükselişi teyitli.');
    }
    if (insights[0] && parts.length < 2) {
      parts.push(insights[0].endsWith('.') ? insights[0] : `${insights[0]}.`);
    }
    if (parts.length === 0) {
      parts.push(
        `${horse.jockey} idaresinde grubun genel kalitesinin ve puan dengesinin belirgin şekilde üzerinde.`
      );
    }
    return parts.slice(0, 2).join(' ');
  }

  // Bomba / Değerli Ganyan
  const signals = horse.scoreBreakdown?.surpriseSignals || [];
  if (signals.length > 0) {
    const formattedSignals = signals
      .slice(0, 2)
      .map((s) => s.toLocaleLowerCase('tr-TR').replace(/\bhp\b/g, 'HP'))
      .join(' ve ');
    parts.push(`${formattedSignals.charAt(0).toLocaleUpperCase('tr-TR')}${formattedSignals.slice(1)} avantajıyla öne çıkıyor.`);
  }
  if (hasAboveStandard && typeof stdDelta === 'number' && parts.length < 2) {
    parts.push(`Pist/mesafe standardının +${stdDelta.toFixed(2)} sn/100m üzerinde hızlı bitiriş üretti.`);
  } else if (isPost45Cycle && postMonthLabel && parts.length < 2) {
    parts.push(`${postMonthLabel} eşiğiyle yüksek patlama potansiyeli taşıyor.`);
  } else if (ep?.sameSurfaceSpeedRank && ep.sameSurfaceSpeedRank <= 3) {
    parts.push(`${race.surfaceLabel} pistte hız sıralamasında ilk ${ep.sameSurfaceSpeedRank} içinde.`);
  } else if (insights[0] && !insights[0].startsWith('Günün dikkat çeken sürprizi')) {
    parts.push(insights[0].endsWith('.') ? insights[0] : `${insights[0]}.`);
  }
  if (parts.length === 0) {
    parts.push('Bahiste geri planda kalsa da form ve siklet dengesiyle sürprize açık.');
  }
  return parts.slice(0, 2).join(' ');
}

interface LegAnalysis {
  raceIndex: number;
  race: Race;
  sorted: Horse[];
  winProbMap: Map<string, number>;
  surprise: Horse | null;
  topGap: number;
  winProb1: number;
  winProb2: number;
  probGap: number;
  isSafeBanko: boolean;
  isOverhypedTop: boolean;
  hasChalkWarning: boolean;
  bankoReliabilityScore: number;
  confidenceScore: number;
  legDifficulty: 'Banko' | 'Dengeli' | 'Zorlu';
}

function analyzeLeg(race: Race, raceIndex: number): LegAnalysis {
  const sorted = getSortedActive(race);
  const winProbMap = getFieldWinProbMap(sorted);
  const top1 = sorted[0];
  const top2 = sorted[1];
  const topGap = top1 && top2 ? top1.predictionScore - top2.predictionScore : top1 ? 15 : 0;
  const winProb1 = top1 ? winProbMap.get(top1.id) ?? 0 : 0;
  const winProb2 = top2 ? winProbMap.get(top2.id) ?? 0 : 0;
  const probGap = Math.max(0, winProb1 - winProb2);
  const excludeTop2 = new Set(sorted.slice(0, 2).map((h) => h.id));
  const surprise = pickRaceSurpriseHorse(race, excludeTop2);

  const top3Prob = top1?.scoreBreakdown?.top3ProbPct ?? 62;
  const dqGrade = top1?.scoreBreakdown?.dataQualityGrade ?? 'C';
  const uncertainty = top1?.scoreBreakdown?.uncertaintyLevel ?? 'Orta';
  const disagreement = top1?.scoreBreakdown?.modelDisagreement ?? 30;
  const agfTrend = top1?.scoreBreakdown?.agfTrend;
  const isOverhypedTop = Boolean(agfTrend?.isOverhypedRise);
  const hasChalkWarning = Boolean(
    top1?.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
      top1?.scoreBreakdown?.insights?.some((s) => s.includes('Riskli/şişmiş favori'))
  );
  const isVerifiedFav = top1?.scoreBreakdown?.reconciliationTag === 'Onaylı Favori';

  let bankoScore = top1
    ? winProb1 * 1.18 +
      probGap * 1.95 +
      topGap * 2.45 +
      top1.predictionScore * 0.36 +
      top3Prob * 0.16
    : 0;

  if (isVerifiedFav) bankoScore += 6.0;
  if (dqGrade === 'A') bankoScore += 5.5;
  else if (dqGrade === 'B') bankoScore += 2.5;
  else if (dqGrade === 'D') bankoScore -= 11;
  else if (dqGrade === 'E') bankoScore -= 21;

  if (uncertainty === 'Düşük') bankoScore += 4.5;
  else if (uncertainty === 'Yüksek') bankoScore -= 18;

  if (disagreement >= 52) bankoScore -= (disagreement - 48) * 0.35;
  if (isOverhypedTop) bankoScore -= 17;
  if (hasChalkWarning) bankoScore -= 14;
  if (sorted.length >= 13 && probGap < 8) bankoScore -= 9;
  if (winProb1 < 22 && topGap < 4) bankoScore -= 10;
  if (agfTrend?.isConfirmedRise && uncertainty !== 'Yüksek') bankoScore += 5;
  if (top1 && top1.predictionScore >= 76 && probGap >= 7) bankoScore += 6.5;

  const top1Insights = top1?.scoreBreakdown?.insights || [];
  const top1Surprise = top1?.scoreBreakdown?.surpriseSignals || [];
  const top1GallopVal = top1?.scoreBreakdown?.expertPerspective?.gallopPostLayoffScore;
  const top1CycleTag = top1?.scoreBreakdown?.postMonthCycleTag;
  const top1IsPost45Peak =
    top1CycleTag === 'POST_45_PEAK_WINNER' ||
    top1CycleTag === 'DINCLIK_UZMANI' ||
    top1CycleTag === 'POST_45_2ND' ||
    top1CycleTag === 'POST_45_3RD';
  const top1HasWorkJockey =
    top1Insights.some((s) => s.includes('yarış jokeyi')) ||
    top1Surprise.some((s) => s.includes('İdman jokeyi'));
  const top1HasPostLayoffTop5 =
    top1IsPost45Peak ||
    top1Surprise.some((s) => s.includes('Uzun ara sonrası ilk 3 koşuda') || s.includes('45+ gün')) ||
    top1Insights.some((s) => s.includes('İlk-5 / yakın derece') || s.includes('yarış kazanarak formunu'));
  const top1SharpGallop = top1GallopVal === 'Çok Değerli' || top1GallopVal === 'Değerli';

  if (top1CycleTag === 'POST_45_PEAK_WINNER' || top1CycleTag === 'DINCLIK_UZMANI') {
    bankoScore += 9.5;
  } else if (top1CycleTag === 'POST_45_2ND' || top1CycleTag === 'POST_45_3RD') {
    bankoScore += 7.5;
  } else if (
    top1CycleTag === 'POST_30_2ND' ||
    top1CycleTag === 'POST_30_3RD' ||
    top1CycleTag === 'POST_30_WINNER'
  ) {
    bankoScore += 3.5;
  }

  if (top1HasWorkJockey) bankoScore += 4.5;
  if (top1HasPostLayoffTop5 && top1SharpGallop) bankoScore += 6.5;
  else if (top1SharpGallop && uncertainty !== 'Yüksek') bankoScore += 2.5;

  const top1StdDelta = top1?.scoreBreakdown?.standardDeltaPer100m;
  if (typeof top1StdDelta === 'number') {
    if (top1StdDelta >= 0.05) bankoScore += 4.2;
    else if (top1StdDelta <= -0.06) bankoScore -= 5.0;
  }
  const top1H2H = top1?.scoreBreakdown?.h2hSummary;
  if (top1H2H && top1H2H.wins > top1H2H.losses) {
    bankoScore += Math.min(4.0, (top1H2H.wins - top1H2H.losses) * 2.0);
  }
  const top1FieldEdge = top1?.scoreBreakdown?.fieldEdgeSummary;
  if (top1FieldEdge && top1FieldEdge.safGucGapVsNext >= 4) {
    bankoScore += Math.min(6.5, top1FieldEdge.safGucGapVsNext * 0.9);
  }
  const top1Cal = top1?.scoreBreakdown?.calendarProfile;
  if (top1Cal) {
    if (top1Cal.readinessScore >= 82) bankoScore += 3.5;
    else if (top1Cal.cadenceTag === 'Sık Yarış Riski') bankoScore -= 7.5;
  }

  const isSafeBanko = Boolean(
    top1 &&
      !isOverhypedTop &&
      !hasChalkWarning &&
      top1Cal?.cadenceTag !== 'Sık Yarış Riski' &&
      uncertainty !== 'Yüksek' &&
      dqGrade !== 'E' &&
      (probGap >= 4.0 ||
        topGap >= 3.6 ||
        (top1FieldEdge?.safGucGapVsNext ?? 0) >= 6 ||
        (top1IsPost45Peak && (probGap >= 2.5 || topGap >= 2.5)) ||
        ((top1HasPostLayoffTop5 || top1HasWorkJockey) && top1SharpGallop && (probGap >= 2.8 || topGap >= 2.8))) &&
      (winProb1 >= 20 || top1.predictionScore >= 72 || (top1IsPost45Peak && top1.predictionScore >= 69 && winProb1 >= 18))
  );

  const legDifficulty: 'Banko' | 'Dengeli' | 'Zorlu' =
    isSafeBanko && (probGap >= 6.5 || topGap >= 5.0)
      ? 'Banko'
      : sorted.length >= 11 || probGap < 3.5 || uncertainty === 'Yüksek'
        ? 'Zorlu'
        : 'Dengeli';

  return {
    raceIndex,
    race,
    sorted,
    winProbMap,
    surprise,
    topGap,
    winProb1,
    winProb2,
    probGap,
    isSafeBanko,
    isOverhypedTop,
    hasChalkWarning,
    bankoReliabilityScore: bankoScore,
    confidenceScore: bankoScore,
    legDifficulty,
  };
}

function computeLegCoveragePct(leg: LegAnalysis, selected: AltiliLegHorse[]): number {
  const sum = selected.reduce(
    (acc, item) => acc + (leg.winProbMap.get(item.horse.id) ?? 0),
    0
  );
  return Math.max(1, Math.min(99, Math.round(sum)));
}

function hasQualifiedSurprise(horse: Horse | null): boolean {
  if (!horse) return false;
  const sIdx = horse.scoreBreakdown?.surpriseIndex || 0;
  const stdDelta = horse.scoreBreakdown?.standardDeltaPer100m ?? 0;
  const cycleTag = horse.scoreBreakdown?.postMonthCycleTag;
  const isPost45 =
    cycleTag === 'POST_45_PEAK_WINNER' ||
    cycleTag === 'DINCLIK_UZMANI' ||
    cycleTag === 'POST_45_2ND' ||
    cycleTag === 'POST_45_3RD';
  return (
    sIdx >= 40 ||
    Boolean(horse.scoreBreakdown?.agfTrend?.isValueRebound) ||
    (horse.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 3.5 ||
    horse.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz' ||
    stdDelta >= 0.045 ||
    isPost45
  );
}

function makeLegPick(
  leg: LegAnalysis,
  selected: AltiliLegHorse[],
  legNote: string,
  explicitGuidance?: AltiliLegPick['guidanceTag']
): AltiliLegPick {
  const hasSurprisePick = selected.some((s) => s.role === 'Sürpriz');
  const defaultGuidance: AltiliLegPick['guidanceTag'] =
    selected.length === 1
      ? leg.isSafeBanko || leg.bankoReliabilityScore >= 72
        ? 'Sağlam Banko'
        : 'Sürpriz Odaklı'
      : selected.length <= 3 && hasSurprisePick
        ? 'Az Atla Favori + Sürpriz'
        : hasSurprisePick
          ? 'Sürpriz Odaklı'
          : 'Dengeli Geçiş';

  return {
    raceIndex: leg.raceIndex,
    raceNumber: leg.race.number,
    raceTime: leg.race.time,
    distance: leg.race.distance,
    surfaceLabel: leg.race.surfaceLabel,
    isBanko: selected.length === 1,
    legNote,
    guidanceTag: explicitGuidance ?? defaultGuidance,
    coveragePct: computeLegCoveragePct(leg, selected),
    legDifficulty: selected.length === 1 ? 'Banko' : leg.legDifficulty,
    horses: selected,
  };
}

function buildCoverageBasedPicks(
  leg: LegAnalysis,
  targetCoveragePct: number,
  minCount: number,
  maxCount: number,
  includeSurpriseSlot: boolean
): AltiliLegHorse[] {
  const picks: AltiliLegHorse[] = [];
  const added = new Set<string>();
  const addHorse = (horse: Horse | undefined | null, role: AltiliLegHorse['role']) => {
    if (!horse || added.has(horse.id)) return;
    added.add(horse.id);
    picks.push({ horse, role });
  };

  if (leg.sorted[0]) {
    addHorse(leg.sorted[0], 'Favori');
  }

  const surpriseQualified = hasQualifiedSurprise(leg.surprise);
  // If we have a crisp 2-slot compact leg with a dominant favorite + qualified surprise sleeper,
  // pair Favorite + Value Surprise directly instead of weak second-rate filler
  const preferDirectCompactSurprise =
    includeSurpriseSlot &&
    maxCount === 2 &&
    surpriseQualified &&
    leg.surprise &&
    !added.has(leg.surprise.id) &&
    (leg.probGap >= 3.0 || (leg.surprise.scoreBreakdown?.surpriseIndex || 0) >= 52);

  if (preferDirectCompactSurprise && leg.surprise) {
    addHorse(leg.surprise, 'Sürpriz');
    return picks;
  }

  let idx = 1;
  while (picks.length < maxCount && idx < leg.sorted.length) {
    const cov = computeLegCoveragePct(leg, picks);
    if (picks.length >= minCount && cov >= targetCoveragePct) break;
    const cand = leg.sorted[idx];
    const candAgf = cand ? Math.max(cand.agfPercentage || 0, cand.agf2Percentage || 0) : 0;
    const candIsSleeper =
      cand &&
      hasQualifiedSurprise(cand) &&
      (cand.agfRank >= 3 ||
        (candAgf > 0 && candAgf < 15) ||
        cand.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz');
    addHorse(cand, candIsSleeper ? 'Sürpriz' : 'Rakip');
    idx++;
  }

  // Inject qualified value sleeper / standard-beater / 45+ day cycle runner
  if (includeSurpriseSlot && surpriseQualified && leg.surprise && !added.has(leg.surprise.id)) {
    if (picks.length < maxCount) {
      addHorse(leg.surprise, 'Sürpriz');
    } else if (picks.length >= 2) {
      const covNow = computeLegCoveragePct(leg, picks);
      const lastPick = picks[picks.length - 1];
      const lastProb = lastPick ? (leg.winProbMap.get(lastPick.horse.id) ?? 0) : 0;
      const surpriseProb = leg.winProbMap.get(leg.surprise.id) ?? 0;
      if (
        lastPick &&
        lastPick.role === 'Rakip' &&
        (covNow >= targetCoveragePct || surpriseProb >= lastProb * 0.80)
      ) {
        picks[picks.length - 1] = { horse: leg.surprise, role: 'Sürpriz' };
      }
    }
  }

  return picks;
}

export function buildHippodromeDashboard(
  hippodrome: Hippodrome,
  altiliWindow: 'first' | 'second' = 'second'
): HippodromeDashboardSummary {
  const races = hippodrome.races || [];
  const hasDualAltili = races.length >= 7;

  let startIdx = 0;
  let endIdx = races.length;
  let altiliWindowLabel = 'Altılı Ganyan (1-6. Koşu)';

  if (races.length >= 6) {
    if (hasDualAltili && altiliWindow === 'second') {
      startIdx = races.length - 6;
      endIdx = races.length;
      altiliWindowLabel = `2. Altılı Ganyan (${races[startIdx].number}-${races[endIdx - 1].number}. Koşu)`;
    } else {
      startIdx = 0;
      endIdx = 6;
      altiliWindowLabel = hasDualAltili
        ? `1. Altılı Ganyan (${races[0].number}-${races[5].number}. Koşu)`
        : `Altılı Ganyan (${races[0].number}-${races[5].number}. Koşu)`;
    }
  } else if (races.length > 0) {
    altiliWindowLabel = `Günün Koşuları (1-${races.length}. Koşu)`;
  }

  const legAnalyses: LegAnalysis[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    legAnalyses.push(analyzeLeg(races[i], i));
  }

  // Rank legs strictly by Banko Reliability Score (clean probability + score gap + quality, avoiding fragile chalk traps)
  const legsByReliability = [...legAnalyses].sort(
    (a, b) => b.bankoReliabilityScore - a.bankoReliabilityScore
  );
  const safeBankoLegs = legsByReliability.filter((l) => l.isSafeBanko);
  const primaryBankoLeg = safeBankoLegs[0] ?? null;
  const primaryBankoRaceIdx = primaryBankoLeg?.raceIndex ?? -1;

  // Only allow a 2nd Tek in Ekonomik if it ALSO passes strong reliability checks
  const secondaryBankoLeg = safeBankoLegs[1];
  const secondaryBankoRaceIdx =
    secondaryBankoLeg &&
    secondaryBankoLeg.probGap >= 5.5 &&
    secondaryBankoLeg.topGap >= 4.0 &&
    (secondaryBankoLeg.sorted[0]?.scoreBreakdown?.dataQualityGrade ?? 'C') !== 'D'
      ? secondaryBankoLeg.raceIndex
      : -1;

  // 1. EKONOMİK ALTILI (Compact, disciplined 1-2 Sağlam Banko + Az Atla Favori + Sürpriz legs)
  const ekonomikLegs = legAnalyses.map((leg) => {
    const isTek =
      leg.raceIndex === primaryBankoRaceIdx || leg.raceIndex === secondaryBankoRaceIdx;
    if (isTek && leg.sorted[0]) {
      const cycleTag = leg.sorted[0].scoreBreakdown?.postMonthCycleTag;
      const stdNote =
        (leg.sorted[0].scoreBreakdown?.standardDeltaPer100m ?? 0) >= 0.05
          ? ' · Pist standardı üstü'
          : cycleTag?.startsWith('POST_45') || cycleTag === 'DINCLIK_UZMANI'
            ? ' · Koşu görmüş zirve'
            : '';
      return makeLegPick(
        leg,
        [{ horse: leg.sorted[0], role: 'Tek' }],
        `Sağlam Banko (+%${leg.probGap.toFixed(1)} olasılık farkı${stdNote})`,
        'Sağlam Banko'
      );
    }
    const qualifiedSurp = hasQualifiedSurprise(leg.surprise);
    const maxAllowed = leg.legDifficulty === 'Zorlu' && leg.sorted.length >= 10 ? 3 : 2;
    const picks = buildCoverageBasedPicks(
      leg,
      68,
      2,
      maxAllowed,
      leg.legDifficulty === 'Zorlu' || qualifiedSurp
    );
    const hasSurp = picks.some((p) => p.role === 'Sürpriz');
    return makeLegPick(
      leg,
      picks,
      hasSurp && picks.length <= 3
        ? 'Favori + Sürpriz'
        : picks.length <= 2
          ? 'İki atlı geçiş'
          : 'Geniş geçiş',
      hasSurp && picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Dengeli Geçiş'
    );
  });

  // 2. PAHALI / GENİŞ ALTILI (En az 1 zorunlu Tek + bütçe kontrollü yüksek kapsama)
  const MAX_GENIS_COMBINATIONS = 432;
  const genisPrimaryTekLeg = primaryBankoLeg || legsByReliability[0];
  const genisPrimaryTekIdx = genisPrimaryTekLeg ? genisPrimaryTekLeg.raceIndex : -1;
  const genisSecondTekIdx =
    secondaryBankoRaceIdx >= 0 && secondaryBankoRaceIdx !== genisPrimaryTekIdx
      ? secondaryBankoRaceIdx
      : -1;

  const genisDraftByLeg: AltiliLegHorse[][] = legAnalyses.map((leg) => {
    if (
      (leg.raceIndex === genisPrimaryTekIdx || leg.raceIndex === genisSecondTekIdx) &&
      leg.sorted[0]
    ) {
      return [{ horse: leg.sorted[0], role: 'Tek' }];
    }
    const maxCap =
      leg.sorted.length >= 13
        ? 5
        : leg.sorted.length >= 9
          ? 4
          : leg.sorted.length >= 6
            ? 3
            : Math.min(3, leg.sorted.length);
    const minCap = Math.min(2, Math.max(1, leg.sorted.length));
    const picks = buildCoverageBasedPicks(leg, 78, minCap, maxCap, true);

    // Ensure dominant AGF/probability standout isn't left out when slot available
    const dominantStandout = leg.sorted.find((h) => {
      const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
      const wp = leg.winProbMap.get(h.id) ?? 0;
      return (agf >= 24 || wp >= 19) && !picks.some((p) => p.horse.id === h.id);
    });
    if (dominantStandout && picks.length < maxCap) {
      picks.push({ horse: dominantStandout, role: 'Favori' });
    }
    return picks;
  });

  // Enforce budget ceiling (MAX_GENIS_COMBINATIONS) by iteratively trimming the lowest win-prob outer runner
  // across non-Tek legs without ever dropping a non-Tek leg below 2 horses.
  const calcDraftCombs = (draft: AltiliLegHorse[][]) =>
    draft.reduce((acc, arr) => acc * Math.max(1, arr.length), 1);

  let guardIter = 0;
  while (calcDraftCombs(genisDraftByLeg) > MAX_GENIS_COMBINATIONS && guardIter < 48) {
    guardIter++;
    let bestLegToTrim = -1;
    let bestRemoveIdx = -1;
    let lowestProbLoss = Infinity;

    for (let li = 0; li < genisDraftByLeg.length; li++) {
      const arr = genisDraftByLeg[li];
      const leg = legAnalyses[li];
      if (!leg || arr.length <= 2) continue;

      // Never drop the top-1 horse; evaluate trimming from index >= 1
      for (let hi = arr.length - 1; hi >= 1; hi--) {
        const candidate = arr[hi];
        const wp = leg.winProbMap.get(candidate.horse.id) ?? 0;
        const penalty = wp + (candidate.role === 'Favori' ? 1.5 : 0);
        if (penalty < lowestProbLoss) {
          lowestProbLoss = penalty;
          bestLegToTrim = li;
          bestRemoveIdx = hi;
        }
      }
    }

    if (bestLegToTrim < 0 || bestRemoveIdx < 1) break;
    genisDraftByLeg[bestLegToTrim].splice(bestRemoveIdx, 1);
  }

  const genisLegs = legAnalyses.map((leg, li) => {
    const picks = genisDraftByLeg[li] || [];
    if (picks.length === 1) {
      const isPrimary = leg.raceIndex === genisPrimaryTekIdx;
      return makeLegPick(
        leg,
        picks,
        isPrimary
          ? `Sağlam Ana Banko (%${leg.winProb1.toFixed(0)} kazanma · +${leg.topGap.toFixed(1)}p fark)`
          : `Bütçe dengeleyici 2. sağlam tek (+%${leg.probGap.toFixed(1)} olasılık farkı)`,
        leg.isSafeBanko ? 'Sağlam Banko' : 'Dengeli Geçiş'
      );
    }
    const hasSurp = picks.some((p) => p.role === 'Sürpriz');
    return makeLegPick(
      leg,
      picks,
      hasSurp && picks.length <= 3
        ? 'Favori + Sürpriz'
        : leg.legDifficulty === 'Zorlu'
          ? 'Geniş geçiş'
          : 'Dengeli geçiş',
      hasSurp && picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Dengeli Geçiş'
    );
  });

  // 3. RİSKLİ / SÜRPRİZ ALTILI (Evidence-backed alternative value Tek + high-payout sleeper focus; never blindly excludes healthy favorites)
  const riskliTekCandidate = [...legAnalyses]
    .map((leg) => {
      const valueCandidate =
        leg.sorted.find((h) => {
          const uLevel = h.scoreBreakdown?.uncertaintyLevel;
          const dq = h.scoreBreakdown?.dataQualityGrade;
          const isTrapFav =
            h.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
            Boolean(h.scoreBreakdown?.agfTrend?.isOverhypedRise);
          const stdBoost = (h.scoreBreakdown?.standardDeltaPer100m ?? 0) >= 0.04;
          const cycleBoost =
            h.scoreBreakdown?.postMonthCycleTag?.startsWith('POST_45') ||
            h.scoreBreakdown?.postMonthCycleTag === 'DINCLIK_UZMANI';
          return (
            !isTrapFav &&
            (h.agfRank !== 1 || leg.isSafeBanko) &&
            uLevel !== 'Yüksek' &&
            dq !== 'E' &&
            (h.predictionScore >= 64 ||
              (h.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 3.5 ||
              Boolean(h.scoreBreakdown?.agfTrend?.isValueRebound) ||
              stdBoost ||
              cycleBoost)
          );
        }) || leg.sorted[0];
      const valStd = valueCandidate?.scoreBreakdown?.standardDeltaPer100m ?? 0;
      const valCycle = valueCandidate?.scoreBreakdown?.postMonthCycleTag;
      const rankMetric = valueCandidate
        ? valueCandidate.predictionScore +
          Math.max(0, valueCandidate.scoreBreakdown?.modelVsMarketEdgePct || 0) * 1.45 +
          (valueCandidate.agfRank >= 2 ? 4 : 0) +
          (valueCandidate.scoreBreakdown?.agfTrend?.isValueRebound ? 6 : 0) +
          (valStd >= 0.04 ? 4 : 0) +
          (valCycle?.startsWith('POST_45') || valCycle === 'DINCLIK_UZMANI' ? 5 : 0)
        : 0;
      return { leg, valueCandidate, rankMetric };
    })
    .filter((x) => x.valueCandidate)
    .sort((a, b) => b.rankMetric - a.rankMetric)[0];

  const riskliTekRaceIdx =
    riskliTekCandidate?.leg.raceIndex ??
    (primaryBankoRaceIdx >= 0 ? primaryBankoRaceIdx : legsByReliability[0]?.raceIndex ?? -1);

  const riskliLegs = legAnalyses.map((leg) => {
    if (leg.raceIndex === riskliTekRaceIdx && riskliTekCandidate?.valueCandidate) {
      const tekH = riskliTekCandidate.valueCandidate;
      return makeLegPick(
        leg,
        [{ horse: tekH, role: 'Tek' }],
        tekH.agfRank >= 2
          ? 'Sürpriz Banko / Model değer avantajlı alternatif tek'
          : 'Sağlam Banko & model güvencesiyle tek',
        tekH.agfRank >= 2 ? 'Sürpriz Odaklı' : 'Sağlam Banko'
      );
    }

    const picks: AltiliLegHorse[] = [];
    const nonChalkTop = leg.sorted.filter((h) => {
      const isFlaggedTrap =
        h.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
        Boolean(h.scoreBreakdown?.agfTrend?.isOverhypedRise);
      return !(h.agfRank === 1 && isFlaggedTrap);
    });

    const coreList = nonChalkTop.length >= 2 ? nonChalkTop : leg.sorted;
    if (coreList[0]) {
      picks.push({
        horse: coreList[0],
        role: coreList[0].agfRank >= 3 ? 'Sürpriz' : 'Favori',
      });
    }
    if (leg.surprise && !picks.some((p) => p.horse.id === leg.surprise!.id)) {
      picks.push({ horse: leg.surprise, role: 'Sürpriz' });
    }
    const extraSleepers = [...leg.sorted]
      .filter((h) => !picks.some((p) => p.horse.id === h.id))
      .sort((a, b) => getSurpriseValueScore(b) - getSurpriseValueScore(a));
    if (extraSleepers[0]) {
      picks.push({ horse: extraSleepers[0], role: 'Sürpriz' });
    }
    if (extraSleepers[1] && leg.sorted.length >= 8) {
      picks.push({ horse: extraSleepers[1], role: 'Rakip' });
    }
    return makeLegPick(
      leg,
      picks,
      picks.length <= 3
        ? 'Az atla favori + yüksek bomba sürpriz geçişi'
        : 'Değer & bomba ikramiye odaklı',
      picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Sürpriz Odaklı'
    );
  });

  const calcCombs = (legs: AltiliLegPick[]) =>
    legs.reduce((acc, l) => acc * Math.max(1, l.horses.length), 1);

  const calcHitStats = (legs: AltiliLegPick[]) => {
    if (legs.length === 0) return { avgCoveragePct: 0, estimatedHitPct: 0, bankoCount: 0 };
    const avgCov = Math.round(
      legs.reduce((s, l) => s + (l.coveragePct || 50), 0) / legs.length
    );
    const prod = legs.reduce((acc, l) => acc * Math.max(0.05, (l.coveragePct || 50) / 100), 1);
    const bankoCount = legs.filter((l) => l.isBanko).length;
    return {
      avgCoveragePct: avgCov,
      estimatedHitPct: Math.max(1, Math.min(95, Math.round(prod * 100))),
      bankoCount,
    };
  };

  const ekoStats = calcHitStats(ekonomikLegs);
  const genStats = calcHitStats(genisLegs);
  const riskStats = calcHitStats(riskliLegs);

  const templates: AltiliTemplate[] = [
    {
      id: 'ekonomik',
      title: 'Ekonomik Altılı',
      subtitle: 'Güvenilir bankolu, yüksek verimli kurgu',
      styleTag: 'Düşük Bütçe',
      combinationCount: calcCombs(ekonomikLegs),
      ...ekoStats,
      legs: ekonomikLegs,
      summaryNote:
        'En sağlam olasılık farkına sahip 1-2 teki sabitleyip diğer ayakları çekirdek adaylarla geçer.',
    },
    {
      id: 'genis',
      title: 'Pahalı / Geniş Altılı',
      subtitle: 'En az 1 sağlam tekli, bütçe kontrollü geniş kurgu',
      styleTag: 'Yüksek İsabet',
      combinationCount: calcCombs(genisLegs),
      ...genStats,
      legs: genisLegs,
      summaryNote:
        'En az 1 tek sabitler, bütçe sınırını (maks. 432 kmb) aşmadan favori ve güçlü sürprizleri korur.',
    },
    {
      id: 'riskli',
      title: 'Riskli / Sürpriz Altılı',
      subtitle: 'Değer avantajlı alternatif tek ve bomba odaklı',
      styleTag: 'Yüksek İkramiye',
      combinationCount: calcCombs(riskliLegs),
      ...riskStats,
      legs: riskliLegs,
      summaryNote:
        'Şişmiş favorilerden kaçınıp pozitif model farkı taşıyan alternatif tek ile yüksek ikramiye hedefler.',
    },
  ];

  // ALL-CARD SPOTLIGHTS (across ALL races in the hippodrome)
  const allRaceAnalyses = races.map((r, idx) => analyzeLeg(r, idx));

  // Top Banko across entire card — prioritize genuinely safe Bankos (never fragile overhyped traps!)
  const safeAllCard = [...allRaceAnalyses]
    .filter((a) => a.sorted[0] && a.isSafeBanko)
    .sort((a, b) => b.bankoReliabilityScore - a.bankoReliabilityScore);
  const bestBankoLeg =
    safeAllCard[0] ||
    [...allRaceAnalyses]
      .filter((a) => a.sorted[0])
      .sort((a, b) => b.bankoReliabilityScore - a.bankoReliabilityScore)[0];

  const topBanko: DashboardSpotlightPick | null =
    bestBankoLeg && bestBankoLeg.sorted[0]
      ? {
          type: 'banko',
          raceIndex: bestBankoLeg.raceIndex,
          raceNumber: bestBankoLeg.race.number,
          raceTime: bestBankoLeg.race.time,
          distance: bestBankoLeg.race.distance,
          surfaceLabel: bestBankoLeg.race.surfaceLabel,
          horse: bestBankoLeg.sorted[0],
          headline: `#${bestBankoLeg.sorted[0].startNumber} ${bestBankoLeg.sorted[0].name}`,
          rationale: buildHumanReason(
            bestBankoLeg.sorted[0],
            bestBankoLeg.race,
            'banko',
            bestBankoLeg.probGap
          ),
          confidenceGapPct: Number(bestBankoLeg.probGap.toFixed(1)),
          reliabilityLabel: bestBankoLeg.isSafeBanko
            ? bestBankoLeg.probGap >= 8
              ? 'Yüksek Güvenli Banko'
              : 'Doğrulanmış Banko'
            : 'Günün Öne Çıkan Adayı',
        }
      : null;

  // Top Bombs across entire card (excluding topBanko)
  const bombCandidates: Array<{
    raceIndex: number;
    race: Race;
    horse: Horse;
    bombRankScore: number;
  }> = [];

  allRaceAnalyses.forEach((a) => {
    a.sorted.forEach((h) => {
      if (topBanko && h.id === topBanko.horse.id && a.raceIndex === topBanko.raceIndex) return;
      const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
      const isUnderdog = h.agfRank >= 3 || (agf > 0 && agf < 16) || agf === 0;
      if (!isUnderdog) return;
      const sIdx = h.scoreBreakdown?.surpriseIndex || 0;
      if (sIdx < 32 && h.predictionScore < 62 && !h.scoreBreakdown?.agfTrend?.isValueRebound) return;
      bombCandidates.push({
        raceIndex: a.raceIndex,
        race: a.race,
        horse: h,
        bombRankScore: getSurpriseValueScore(h),
      });
    });
  });

  const bombs: DashboardSpotlightPick[] = bombCandidates
    .sort((a, b) => b.bombRankScore - a.bombRankScore)
    .filter(
      (item, idx, arr) => arr.findIndex((x) => x.raceIndex === item.raceIndex) === idx
    )
    .slice(0, 2)
    .map((b) => ({
      type: 'bomba',
      raceIndex: b.raceIndex,
      raceNumber: b.race.number,
      raceTime: b.race.time,
      distance: b.race.distance,
      surfaceLabel: b.race.surfaceLabel,
      horse: b.horse,
      headline: `#${b.horse.startNumber} ${b.horse.name}`,
      rationale: buildHumanReason(b.horse, b.race, 'bomba'),
    }));

  // Günün Sürpriz İkilisi
  const doubleCandidates = allRaceAnalyses
    .filter((a) => a.sorted.length >= 4)
    .map((a) => {
      const anchor = a.sorted[0];
      const sleeper = pickRaceSurpriseHorse(a.race, new Set([anchor.id]));
      if (!anchor || !sleeper) return null;
      const pairValue = anchor.predictionScore * 0.55 + getSurpriseValueScore(sleeper) * 0.75;
      return {
        raceIndex: a.raceIndex,
        race: a.race,
        horseA: anchor,
        horseB: sleeper,
        pairValue,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.pairValue - a.pairValue);

  const surpriseDoubles: DashboardDoublePick[] = doubleCandidates.slice(0, 2).map((d) => ({
    raceIndex: d.raceIndex,
    raceNumber: d.race.number,
    raceTime: d.race.time,
    distance: d.race.distance,
    surfaceLabel: d.race.surfaceLabel,
    horseA: d.horseA,
    horseB: d.horseB,
    headline: `#${d.horseA.startNumber} ${d.horseA.name} — #${d.horseB.startNumber} ${d.horseB.name}`,
    rationale: `${d.race.number}. koşuda güçlü favori #${d.horseA.startNumber} ${d.horseA.name} ile sürpriz potansiyeli yüksek #${d.horseB.startNumber} ${d.horseB.name} ikilisi cazip ikili ödülü vadediyor.`,
  }));

  // Kaliteli Ganyan Şablonları
  const ganyanTemplates: GanyanTemplatePick[] = [];
  if (topBanko) {
    ganyanTemplates.push({
      raceIndex: topBanko.raceIndex,
      raceNumber: topBanko.raceNumber,
      raceTime: topBanko.raceTime,
      distance: topBanko.distance,
      surfaceLabel: topBanko.surfaceLabel,
      horse: topBanko.horse,
      category: 'Banko Ganyan',
      rationale: topBanko.rationale,
    });
  }

  const valueGanyans = allRaceAnalyses
    .map((a) => {
      const valueHorse = a.sorted.find((h) => {
        const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
        return (
          (!topBanko || h.id !== topBanko.horse.id || a.raceIndex !== topBanko.raceIndex) &&
          (h.predictionScore >= 63 || (h.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 4.0) &&
          (h.agfRank >= 2 || (agf > 0 && agf < 28))
        );
      });
      return valueHorse
        ? {
            raceIndex: a.raceIndex,
            race: a.race,
            horse: valueHorse,
            valRank:
              valueHorse.predictionScore +
              Math.max(0, valueHorse.scoreBreakdown?.modelVsMarketEdgePct || 0) * 1.5,
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.valRank - a.valRank);

  valueGanyans.slice(0, 2).forEach((vg) => {
    ganyanTemplates.push({
      raceIndex: vg.raceIndex,
      raceNumber: vg.race.number,
      raceTime: vg.race.time,
      distance: vg.race.distance,
      surfaceLabel: vg.race.surfaceLabel,
      horse: vg.horse,
      category: 'Değerli Ganyan',
      rationale: buildHumanReason(vg.horse, vg.race, 'ganyan'),
    });
  });

  if (bombs[0] && !ganyanTemplates.some((g) => g.horse.id === bombs[0].horse.id)) {
    ganyanTemplates.push({
      raceIndex: bombs[0].raceIndex,
      raceNumber: bombs[0].raceNumber,
      raceTime: bombs[0].raceTime,
      distance: bombs[0].distance,
      surfaceLabel: bombs[0].surfaceLabel,
      horse: bombs[0].horse,
      category: 'Bomba Ganyan',
      rationale: bombs[0].rationale,
    });
  }

  return {
    altiliWindowLabel,
    hasDualAltili,
    templates,
    topBanko,
    bombs,
    surpriseDoubles,
    ganyanTemplates: ganyanTemplates.slice(0, 4),
  };
}
