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
  RacePowerBalanceLabel,
} from '../types';

function getSortedActive(race: Race): Horse[] {
  const active = [...race.horses].filter((h) => !h.scratched);
  const probCount = active.filter(
    (h) => typeof h.scoreBreakdown?.winProbPct === 'number' && h.scoreBreakdown.winProbPct > 0
  ).length;
  const hasCalibratedProbs = probCount >= Math.max(2, Math.floor(active.length * 0.6));

  return active.sort((a, b) => {
    if (hasCalibratedProbs) {
      const pDiff = (b.scoreBreakdown?.winProbPct ?? 0) - (a.scoreBreakdown?.winProbPct ?? 0);
      if (Math.abs(pDiff) >= 0.05) return pDiff;
    }
    return b.predictionScore - a.predictionScore;
  });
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
  top2MassPct: number;
  top3MassPct: number;
  probGap: number;
  effectiveFieldSize: number; // exp(Shannon entropy H) — true number of competitive runners
  hhiConcentration: number; // sum(p_i^2) in 0..1
  marketConsensus: boolean; // true when calibrated #1 == AGF #1
  powerBalanceLabel: RacePowerBalanceLabel;
  isSafeBanko: boolean;
  isOverhypedTop: boolean;
  hasChalkWarning: boolean;
  bankoReliabilityScore: number;
  confidenceScore: number;
  legDifficulty: 'Banko' | 'Dengeli' | 'Zorlu';
}

function computePowerBalanceMetrics(
  sorted: Horse[],
  winProbMap: Map<string, number>
): {
  effectiveFieldSize: number;
  hhiConcentration: number;
  top2MassPct: number;
  top3MassPct: number;
  powerBalanceLabel: RacePowerBalanceLabel;
} {
  if (sorted.length === 0) {
    return {
      effectiveFieldSize: 1,
      hhiConcentration: 1,
      top2MassPct: 0,
      top3MassPct: 0,
      powerBalanceLabel: 'Net Favorili',
    };
  }
  let entropy = 0;
  let hhi = 0;
  const probs = sorted.map((h) => Math.max(0, (winProbMap.get(h.id) ?? 0) / 100));
  const sumP = probs.reduce((a, b) => a + b, 0) || 1;
  for (const raw of probs) {
    const p = raw / sumP;
    if (p > 1e-6) {
      entropy -= p * Math.log(p);
      hhi += p * p;
    }
  }
  const nEff = Math.max(1, Math.min(sorted.length, Math.exp(entropy)));
  const p1 = (probs[0] / sumP) * 100;
  const p2 = ((probs[1] ?? 0) / sumP) * 100;
  const p3 = ((probs[2] ?? 0) / sumP) * 100;
  const top2MassPct = Math.min(100, p1 + p2);
  const top3MassPct = Math.min(100, p1 + p2 + p3);
  const gap12 = p1 - p2;

  let powerBalanceLabel: RacePowerBalanceLabel;
  if (p1 >= 36 || (gap12 >= 11 && nEff <= 4.6) || nEff <= 2.9) {
    powerBalanceLabel = 'Net Favorili';
  } else if (top2MassPct >= 56 && p2 >= 17 && nEff <= 5.2) {
    powerBalanceLabel = 'İki Atlı';
  } else if (nEff >= 7.0 || p1 < 18) {
    powerBalanceLabel = 'Kaotik';
  } else if (nEff >= 6.2 || top3MassPct < 54) {
    powerBalanceLabel = 'Çok Dengeli';
  } else {
    powerBalanceLabel = 'Dengeli';
  }

  return {
    effectiveFieldSize: Number(nEff.toFixed(1)),
    hhiConcentration: Number(hhi.toFixed(3)),
    top2MassPct: Number(top2MassPct.toFixed(1)),
    top3MassPct: Number(top3MassPct.toFixed(1)),
    powerBalanceLabel,
  };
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

  const power = computePowerBalanceMetrics(sorted, winProbMap);
  const agfRanked = [...sorted]
    .filter((h) => Math.max(h.agfPercentage || 0, h.agf2Percentage || 0) > 0)
    .sort(
      (a, b) =>
        Math.max(b.agfPercentage || 0, b.agf2Percentage || 0) -
        Math.max(a.agfPercentage || 0, a.agf2Percentage || 0)
    );
  const hasAgfPool = agfRanked.length >= 2;
  const agfLeaderId = agfRanked[0]?.id;
  // Retrospective audit (n=260): Model#1 == AGF#1 won 29.2% (place 68.1%) vs 12.6% on disagreement
  const marketConsensus = !hasAgfPool || (Boolean(top1) && top1.id === agfLeaderId);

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
    ? winProb1 * 1.45 +
      probGap * 2.15 +
      topGap * 1.35 +
      top1.predictionScore * 0.24 +
      top3Prob * 0.14 -
      Math.max(0, power.effectiveFieldSize - 3.0) * 3.8
    : 0;

  if (hasAgfPool) {
    bankoScore += marketConsensus ? 16.0 : -18.0;
  }
  if (winProb1 >= 40) bankoScore += 12.0;
  else if (winProb1 >= 32) bankoScore += 6.0;
  else if (winProb1 < 22) bankoScore -= 12.0;

  if (isVerifiedFav) bankoScore += 5.0;
  if (dqGrade === 'A') bankoScore += 4.5;
  else if (dqGrade === 'B') bankoScore += 2.0;
  else if (dqGrade === 'D') bankoScore -= 8.0;
  else if (dqGrade === 'E') bankoScore -= 14.0;

  if (uncertainty === 'Düşük') bankoScore += 4.0;
  else if (uncertainty === 'Yüksek') bankoScore -= 11.0;

  if (disagreement >= 52) bankoScore -= (disagreement - 48) * 0.30;
  if (isOverhypedTop) bankoScore -= 16;
  if (hasChalkWarning) bankoScore -= 14;
  if (power.effectiveFieldSize >= 6.8 && probGap < 8) bankoScore -= 9;
  if (agfTrend?.isConfirmedRise && uncertainty !== 'Yüksek') bankoScore += 4;
  if (top1 && top1.predictionScore >= 86 && marketConsensus) bankoScore += 8.0;

  const top1CycleTag = top1?.scoreBreakdown?.postMonthCycleTag;
  const top1IsPost45Peak =
    top1CycleTag === 'POST_45_PEAK_WINNER' ||
    top1CycleTag === 'DINCLIK_UZMANI' ||
    top1CycleTag === 'POST_45_2ND' ||
    top1CycleTag === 'POST_45_3RD';
  if (top1CycleTag === 'POST_45_PEAK_WINNER' || top1CycleTag === 'DINCLIK_UZMANI') {
    bankoScore += 6.5;
  } else if (top1CycleTag === 'POST_45_2ND' || top1CycleTag === 'POST_45_3RD') {
    bankoScore += 4.5;
  }

  const top1StdDelta = top1?.scoreBreakdown?.standardDeltaPer100m;
  if (typeof top1StdDelta === 'number') {
    if (top1StdDelta >= 0.05) bankoScore += 3.5;
    else if (top1StdDelta <= -0.06) bankoScore -= 4.5;
  }
  const top1H2H = top1?.scoreBreakdown?.h2hSummary;
  if (top1H2H && top1H2H.wins > top1H2H.losses) {
    bankoScore += Math.min(3.5, (top1H2H.wins - top1H2H.losses) * 1.75);
  }
  const top1FieldEdge = top1?.scoreBreakdown?.fieldEdgeSummary;
  if (top1FieldEdge && top1FieldEdge.safGucGapVsNext >= 4) {
    bankoScore += Math.min(5.0, top1FieldEdge.safGucGapVsNext * 0.75);
  }
  const top1Cal = top1?.scoreBreakdown?.calendarProfile;
  if (top1Cal) {
    if (top1Cal.readinessScore >= 82) bankoScore += 2.5;
    else if (top1Cal.cadenceTag === 'Sık Yarış Riski') bankoScore -= 6.5;
  }

  const isSafeBanko = Boolean(
    top1 &&
      !isOverhypedTop &&
      !hasChalkWarning &&
      top1Cal?.cadenceTag !== 'Sık Yarış Riski' &&
      uncertainty !== 'Yüksek' &&
      dqGrade !== 'E' &&
      (marketConsensus || winProb1 >= 38) &&
      (winProb1 >= 30 ||
        (winProb1 >= 25 && probGap >= 7.0) ||
        (top1.predictionScore >= 84 && probGap >= 6.0) ||
        (top1IsPost45Peak && winProb1 >= 24 && probGap >= 4.5))
  );

  const legDifficulty: 'Banko' | 'Dengeli' | 'Zorlu' =
    power.powerBalanceLabel === 'Net Favorili' || (isSafeBanko && probGap >= 7.5)
      ? 'Banko'
      : power.powerBalanceLabel === 'Kaotik' || power.powerBalanceLabel === 'Çok Dengeli'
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
    top2MassPct: power.top2MassPct,
    top3MassPct: power.top3MassPct,
    probGap,
    effectiveFieldSize: power.effectiveFieldSize,
    hhiConcentration: power.hhiConcentration,
    marketConsensus,
    powerBalanceLabel: power.powerBalanceLabel,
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
    effectiveFieldSize: leg.effectiveFieldSize,
    powerBalanceLabel: leg.powerBalanceLabel,
    marketConsensus: leg.marketConsensus,
    horses: selected,
  };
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

  // Rank legs strictly by Power-Balance Banko Reliability Score
  const legsByReliability = [...legAnalyses].sort(
    (a, b) => b.bankoReliabilityScore - a.bankoReliabilityScore
  );
  const safeBankoLegs = legsByReliability.filter((l) => l.isSafeBanko);

  /**
   * Mathematically optimal greedy marginal log-probability gain allocator:
   * Maximizes prod(C_i) subject to prod(k_i) <= maxCombinations by adding the single
   * next runner across ALL unlocked legs with highest delta(ln C_i) / delta(ln k_i).
   *
   * Automatically gives 1 horse to dominant legs, 2 to two-horse duels, and 4-5 to chaotic legs!
   */
  const optimizeLegsForBudget = (
    maxCombinations: number,
    pinnedBankoIndices: Set<number>,
    perLegMinCap: (leg: LegAnalysis, isPinned: boolean) => number,
    perLegMaxCap: (leg: LegAnalysis, isPinned: boolean) => number,
    allowSurpriseInjection: boolean,
    preferValueOrder = false
  ): AltiliLegHorse[][] => {
    const draft: AltiliLegHorse[][] = legAnalyses.map((leg) => {
      const top = leg.sorted[0];
      if (!top) return [];
      const isPinned = pinnedBankoIndices.has(leg.raceIndex);
      if (isPinned) return [{ horse: top, role: 'Tek' }];
      return [{ horse: top, role: 'Favori' }];
    });

    const getProduct = () => draft.reduce((acc, arr) => acc * Math.max(1, arr.length), 1);

    // Pre-build ordered candidate queues per leg
    const candidateQueues: Horse[][] = legAnalyses.map((leg) => {
      const topId = leg.sorted[0]?.id;
      const rest = leg.sorted.slice(1).filter((h) => h.id !== topId);
      if (!preferValueOrder) return rest;
      // For Riskli template: blend true winProb with surprise EV so we never pack zero-shot longshots
      return [...rest].sort((a, b) => {
        const pa = leg.winProbMap.get(a.id) ?? 0;
        const pb = leg.winProbMap.get(b.id) ?? 0;
        const ea = pa * 1.65 + getSurpriseValueScore(a) * 0.25;
        const eb = pb * 1.65 + getSurpriseValueScore(b) * 0.25;
        return eb - ea;
      });
    });

    const roleForAddition = (leg: LegAnalysis, h: Horse): AltiliLegHorse['role'] => {
      const agf = Math.max(h.agfPercentage || 0, h.agf2Percentage || 0);
      if (
        hasQualifiedSurprise(h) &&
        (h.agfRank >= 3 ||
          (agf > 0 && agf < 15) ||
          h.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz')
      ) {
        return 'Sürpriz';
      }
      return h.id === leg.sorted[0]?.id ? 'Favori' : 'Rakip';
    };

    // Phase 1: Satisfy soft minimum counts on unlocked legs while staying within budget
    for (let li = 0; li < legAnalyses.length; li++) {
      const leg = legAnalyses[li];
      const isPinned = pinnedBankoIndices.has(leg.raceIndex);
      if (isPinned) continue;
      const minK = Math.min(perLegMinCap(leg, false), leg.sorted.length);
      while (draft[li].length < minK && candidateQueues[li].length > 0) {
        const curK = draft[li].length;
        const nextProd = (getProduct() / Math.max(1, curK)) * (curK + 1);
        if (nextProd > maxCombinations) break;
        const nextH = candidateQueues[li].shift()!;
        draft[li].push({ horse: nextH, role: roleForAddition(leg, nextH) });
      }
    }

    // Phase 2: Greedy Marginal Log-Probability Gain per Combination Multiplier
    let guard = 0;
    while (guard < 60) {
      guard++;
      const currentProd = getProduct();
      let bestLegIdx = -1;
      let bestScore = -1;

      for (let li = 0; li < legAnalyses.length; li++) {
        const leg = legAnalyses[li];
        const isPinned = pinnedBankoIndices.has(leg.raceIndex);
        if (isPinned) continue;
        const maxK = Math.min(perLegMaxCap(leg, false), leg.sorted.length);
        const curK = draft[li].length;
        if (curK >= maxK || candidateQueues[li].length === 0) continue;

        const nextProd = (currentProd / Math.max(1, curK)) * (curK + 1);
        if (nextProd > maxCombinations) continue;

        const curCov = Math.max(
          1,
          draft[li].reduce((acc, item) => acc + (leg.winProbMap.get(item.horse.id) ?? 0), 0)
        );
        const cand = candidateQueues[li][0];
        const candProb = Math.max(0.5, leg.winProbMap.get(cand.id) ?? 0);

        const gainLogProb = Math.log(1 + candProb / curCov);
        const costLogBudget = Math.log((curK + 1) / curK);
        // Tiny tie-break toward chaotic high-entropy legs when ROI is close
        const entropyTie = 1 + Math.max(0, leg.effectiveFieldSize - 4.0) * 0.025;
        const roi = (gainLogProb / Math.max(1e-4, costLogBudget)) * entropyTie;

        if (roi > bestScore) {
          bestScore = roi;
          bestLegIdx = li;
        }
      }

      if (bestLegIdx < 0) break;
      const chosenLeg = legAnalyses[bestLegIdx];
      const chosenHorse = candidateQueues[bestLegIdx].shift()!;
      draft[bestLegIdx].push({
        horse: chosenHorse,
        role: roleForAddition(chosenLeg, chosenHorse),
      });
    }

    // Phase 3: Optional smart surprise swap ONLY if the sleeper keeps >= 80% of the replaced horse's probability
    if (allowSurpriseInjection) {
      for (let li = 0; li < legAnalyses.length; li++) {
        const leg = legAnalyses[li];
        const arr = draft[li];
        if (arr.length < 2 || !leg.surprise || !hasQualifiedSurprise(leg.surprise)) continue;
        if (arr.some((p) => p.horse.id === leg.surprise!.id)) continue;
        const last = arr[arr.length - 1];
        if (!last || last.role === 'Tek' || last.role === 'Favori' || last.role === 'Sürpriz') continue;
        const lastProb = leg.winProbMap.get(last.horse.id) ?? 0;
        const surpProb = leg.winProbMap.get(leg.surprise.id) ?? 0;
        if (surpProb >= lastProb * (preferValueOrder ? 0.65 : 0.80)) {
          arr[arr.length - 1] = { horse: leg.surprise, role: 'Sürpriz' };
        }
      }
    }

    return draft;
  };

  // 1. EKONOMİK ALTILI (MAX 144 kmb, 1-2 strongest Banko legs — ALWAYS compact & cheaper than Geniş!)
  const MAX_EKONOMIK_COMBINATIONS = 144;
  const ekoPrimaryLeg = safeBankoLegs[0] || legsByReliability[0];
  const ekoPinned = new Set<number>();
  if (ekoPrimaryLeg) ekoPinned.add(ekoPrimaryLeg.raceIndex);
  const ekoSecondCandidate =
    safeBankoLegs[1] ||
    legsByReliability.find(
      (l) =>
        l.raceIndex !== ekoPrimaryLeg?.raceIndex &&
        !l.isOverhypedTop &&
        !l.hasChalkWarning &&
        l.marketConsensus &&
        l.winProb1 >= 24
    );
  if (ekoSecondCandidate) {
    ekoPinned.add(ekoSecondCandidate.raceIndex);
  }

  const ekoDraft = optimizeLegsForBudget(
    MAX_EKONOMIK_COMBINATIONS,
    ekoPinned,
    (leg) => (leg.effectiveFieldSize >= 5.2 ? 2 : 1),
    (leg) => (leg.effectiveFieldSize >= 6.5 ? 4 : 3),
    true,
    false
  );

  const ekonomikLegs = legAnalyses.map((leg, li) => {
    const picks = ekoDraft[li] || [];
    if (picks.length === 1) {
      const consensusTxt = leg.marketConsensus ? ' · Piyasa onaylı' : '';
      return makeLegPick(
        leg,
        picks,
        `Sağlam Banko (%${leg.winProb1.toFixed(0)} olasılık · Nₑ ${leg.effectiveFieldSize}${consensusTxt})`,
        leg.isSafeBanko || leg.marketConsensus ? 'Sağlam Banko' : 'Dengeli Geçiş'
      );
    }
    const hasSurp = picks.some((p) => p.role === 'Sürpriz');
    return makeLegPick(
      leg,
      picks,
      `${leg.powerBalanceLabel} (Nₑ ${leg.effectiveFieldSize}) · ${picks.length} at`,
      hasSurp && picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Dengeli Geçiş'
    );
  });

  // 2. PAHALI / GENİŞ ALTILI (MAX 432 kmb, 1 strongest Banko — mathematically maximizes 6/6 hit probability!)
  const MAX_GENIS_COMBINATIONS = 432;
  const genisPinned = new Set<number>();
  const genisPrimaryLeg = safeBankoLegs[0] || legsByReliability[0];
  if (genisPrimaryLeg) genisPinned.add(genisPrimaryLeg.raceIndex);
  // Add a 2nd Tek ONLY if the card is extremely chaotic AND the 2nd leg is truly dominant
  const totalEntropyAvg =
    legAnalyses.reduce((s, l) => s + l.effectiveFieldSize, 0) / Math.max(1, legAnalyses.length);
  const genisSecondLeg = safeBankoLegs.find(
    (l) =>
      l.raceIndex !== genisPrimaryLeg?.raceIndex &&
      l.marketConsensus &&
      (l.winProb1 >= 38 || (l.probGap >= 11 && totalEntropyAvg >= 5.8))
  );
  if (genisSecondLeg) genisPinned.add(genisSecondLeg.raceIndex);

  const genisDraft = optimizeLegsForBudget(
    MAX_GENIS_COMBINATIONS,
    genisPinned,
    (leg) => (leg.sorted.length >= 4 ? 2 : 1),
    (leg) =>
      leg.effectiveFieldSize >= 7.0
        ? 5
        : leg.effectiveFieldSize >= 4.8
          ? 4
          : 3,
    true,
    false
  );

  const genisLegs = legAnalyses.map((leg, li) => {
    const picks = genisDraft[li] || [];
    if (picks.length === 1) {
      const isPrimary = leg.raceIndex === genisPrimaryLeg?.raceIndex;
      const consensusTxt = leg.marketConsensus ? ' · Piyasa onaylı' : '';
      return makeLegPick(
        leg,
        picks,
        isPrimary
          ? `Ana Banko (%${leg.winProb1.toFixed(0)} olasılık · Nₑ ${leg.effectiveFieldSize}${consensusTxt})`
          : `Güçlü 2. Tek (%${leg.winProb1.toFixed(0)} olasılık · +${leg.probGap.toFixed(1)}% fark)`,
        leg.isSafeBanko || leg.marketConsensus ? 'Sağlam Banko' : 'Dengeli Geçiş'
      );
    }
    const hasSurp = picks.some((p) => p.role === 'Sürpriz');
    return makeLegPick(
      leg,
      picks,
      `${leg.powerBalanceLabel} (Nₑ ${leg.effectiveFieldSize}) · ${picks.length} at`,
      hasSurp && picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Dengeli Geçiş'
    );
  });

  // 3. RİSKLİ / SÜRPRİZ ALTILI (MAX 288 kmb, 1 evidence-backed value/alternative Tek — balanced payout hunter!)
  const MAX_RISKLI_COMBINATIONS = 288;
  const riskliTekCandidate = [...legAnalyses]
    .map((leg) => {
      // Pick the strongest non-chalk or high-edge runner with real win probability (never a dead longshot!)
      const valueCandidate =
        leg.sorted.find((h) => {
          const wp = leg.winProbMap.get(h.id) ?? 0;
          const uLevel = h.scoreBreakdown?.uncertaintyLevel;
          const dq = h.scoreBreakdown?.dataQualityGrade;
          const isTrapFav =
            h.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
            Boolean(h.scoreBreakdown?.agfTrend?.isOverhypedRise);
          return (
            !isTrapFav &&
            uLevel !== 'Yüksek' &&
            dq !== 'E' &&
            wp >= 18 &&
            (h.agfRank >= 2 || leg.isSafeBanko)
          );
        }) || leg.sorted[0];
      const wp = valueCandidate ? leg.winProbMap.get(valueCandidate.id) ?? 0 : 0;
      const edge = Math.max(0, valueCandidate?.scoreBreakdown?.modelVsMarketEdgePct || 0);
      const rankMetric = wp * 2.0 + edge * 1.4 + (valueCandidate && valueCandidate.agfRank >= 2 ? 4 : 0);
      return { leg, valueCandidate, rankMetric };
    })
    .filter((x) => x.valueCandidate)
    .sort((a, b) => b.rankMetric - a.rankMetric)[0];

  const riskliPinned = new Set<number>();
  const riskliTekRaceIdx =
    riskliTekCandidate?.leg.raceIndex ?? genisPrimaryLeg?.raceIndex ?? -1;
  if (riskliTekRaceIdx >= 0) riskliPinned.add(riskliTekRaceIdx);

  const riskliDraft = optimizeLegsForBudget(
    MAX_RISKLI_COMBINATIONS,
    riskliPinned,
    (leg) => (leg.sorted.length >= 4 ? 2 : 1),
    (leg) => (leg.effectiveFieldSize >= 6.5 ? 4 : 3),
    true,
    true
  );

  // Swap the pinned leg's single Tek to the selected valueCandidate if it's strong enough
  if (riskliTekCandidate?.valueCandidate) {
    const targetLi = legAnalyses.findIndex((l) => l.raceIndex === riskliTekRaceIdx);
    if (targetLi >= 0) {
      riskliDraft[targetLi] = [{ horse: riskliTekCandidate.valueCandidate, role: 'Tek' }];
    }
  }

  const riskliLegs = legAnalyses.map((leg, li) => {
    const picks = riskliDraft[li] || [];
    if (picks.length === 1) {
      const tekH = picks[0].horse;
      return makeLegPick(
        leg,
        picks,
        tekH.agfRank >= 2
          ? `Değerli Alternatif Tek (%${(leg.winProbMap.get(tekH.id) ?? 0).toFixed(0)} olasılık)`
          : `Sağlam Ana Tek (%${(leg.winProbMap.get(tekH.id) ?? 0).toFixed(0)} olasılık · Nₑ ${leg.effectiveFieldSize})`,
        tekH.agfRank >= 2 ? 'Sürpriz Odaklı' : 'Sağlam Banko'
      );
    }
    const hasSurp = picks.some((p) => p.role === 'Sürpriz');
    return makeLegPick(
      leg,
      picks,
      `${leg.powerBalanceLabel} · ${hasSurp ? 'Favori + Değerli Sürpriz' : 'Dengeli Değer'}`,
      hasSurp && picks.length <= 3 ? 'Az Atla Favori + Sürpriz' : 'Sürpriz Odaklı'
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
      subtitle: 'Güç dengesi optimize, maks. 144 kmb kurgu',
      styleTag: 'Düşük Bütçe',
      combinationCount: calcCombs(ekonomikLegs),
      ...ekoStats,
      legs: ekonomikLegs,
      summaryNote:
        'En dengesiz (net favorili) 1-2 ayağı tek sabitleyip bütçeyi marjinal isabet katkısı en yüksek kaotik ayaklara dağıtır.',
    },
    {
      id: 'genis',
      title: 'Pahalı / Geniş Altılı',
      subtitle: 'Entropi bazlı optimal bütçe dağılımı (maks. 432 kmb)',
      styleTag: 'Yüksek İsabet',
      combinationCount: calcCombs(genisLegs),
      ...genStats,
      legs: genisLegs,
      summaryNote:
        'Her kombinasyon artışını 6/6 tutma olasılığını en çok yükselten ayağa yatırır; tek ayaklarda piyasa–model uzlaşısı arar.',
    },
    {
      id: 'riskli',
      title: 'Riskli / Sürpriz Altılı',
      subtitle: 'Değer avantajlı tek & dengeli ikramiye avcısı (maks. 288 kmb)',
      styleTag: 'Yüksek İkramiye',
      combinationCount: calcCombs(riskliLegs),
      ...riskStats,
      legs: riskliLegs,
      summaryNote:
        'Sağlıklı favorileri körü körüne silmeden, pozitif değer farkı olan alternatif tek ve yüksek verimli sürprizleri birleştirir.',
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
