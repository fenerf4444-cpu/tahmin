import {
  BreedType,
  EmpiricalEntityPriors,
  Engine2FactorEvaluation,
  EntityEmpiricalStat,
  GallopRecord,
  Horse,
  HourlyWeatherMetrics,
  PastRace,
  Race,
  StewardsIncident,
} from '../../types';
import {
  buildHippodromeSurfaceBenchmarks,
  computeHorseHippodromeBenchmarkSummary,
  doesJockeyNameMatch,
  evaluatePostMonthLayoffState,
  evaluateWorkJockeyGallopSignal,
  normalizeHippodromeCityKey,
  parseCalendarDateUtcMs,
} from '../racingMetrics';
import { stripMarketDataForModelA, validateRunnerInputsForEngine2 } from './validation';

function parseSon6Entries(raw?: string): number[] {
  if (!raw) return [];
  return String(raw)
    .replace(/[^0-9]/g, '')
    .split('')
    .map((ch) => parseInt(ch, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

function computeVerifiedHeadToHead(
  horse: Horse,
  mySafePast: PastRace[],
  rivals: Horse[]
): Array<{ rivalId: string; horseWonDuel: boolean }> {
  const byCode = new Map<string, PastRace>();
  mySafePast.forEach((p) => {
    const code = String(p.raceCode || '').trim();
    if (code && p.position > 0) byCode.set(code, p);
  });
  if (byCode.size === 0) return [];
  const duels: Array<{ rivalId: string; horseWonDuel: boolean }> = [];
  for (const rival of rivals) {
    if (rival.id === horse.id || rival.scratched) continue;
    const rivalPast = rival.pastRaces || [];
    for (const rp of rivalPast) {
      const code = String(rp.raceCode || '').trim();
      if (!code || rp.position <= 0) continue;
      const mine = byCode.get(code);
      if (mine && mine.position !== rp.position) {
        duels.push({ rivalId: rival.id, horseWonDuel: mine.position < rp.position });
      }
    }
  }
  return duels;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function normName(v?: string | null): string {
  return String(v || '')
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]/g, '');
}

function normalizeEmpiricalKey(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .toLocaleLowerCase('tr-TR')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lookupPriorEntityStat(
  map: Record<string, EntityEmpiricalStat> | undefined,
  code?: string,
  name?: string
): EntityEmpiricalStat | null {
  if (!map) return null;
  const cleanCode = String(code || '').trim();
  if (cleanCode && cleanCode !== '0') {
    const byId = map[`id:${cleanCode}`];
    if (byId) return byId;
  }
  const norm = normalizeEmpiricalKey(name);
  if (norm && norm !== 'belirsiz' && norm !== 'bilgi yok') {
    const byName = map[`name:${norm}`];
    if (byName) return byName;
    const lastToken = norm.split(' ').pop() || '';
    if (lastToken.length >= 4 && map[`name:${lastToken}`]) {
      return map[`name:${lastToken}`];
    }
  }
  const flat = normName(name);
  if (flat && map[flat]) return map[flat];
  return null;
}

function normalizeSurfaceTag(raw?: string): 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER' {
  const s = String(raw || '').toLocaleUpperCase('tr-TR');
  if (s.includes('SENTET')) return 'SENTETİK';
  if (s.includes('ÇİM') || s.includes('CIM') || s.includes('TURF')) return 'ÇİM';
  if (s.includes('KUM') || s.includes('DIRT')) return 'KUM';
  return 'DİĞER';
}

export interface Engine2FactorBundle {
  factors: Engine2FactorEvaluation[];
  validation: ReturnType<typeof validateRunnerInputsForEngine2>['validation'];
}

/**
 * Evaluates all 16 independent Engine 2.0 factors for a single runner.
 * STRICT RULE (§1 & §3):
 *  - Zero AGF, AGF2, AGF Rank, Ganyan, or market pool fields may ever enter here.
 *  - Missing/insufficient data MUST yield `normalizedScore: null` and `isMissing: true`.
 *  - `raceSon800` is NEVER treated as an individual runner sectional time.
 */
export function evaluateEngine2Factors(params: {
  horse: Horse;
  race: Race;
  hippodromeCity: string;
  raceBreed: BreedType;
  hourlyWeather?: HourlyWeatherMetrics | null;
  empiricalPriors?: EmpiricalEntityPriors | null;
  stewardsReports?: StewardsIncident[];
}): Engine2FactorBundle {
  // Enforce strict market isolation before reading any runner/race property
  const stripped = stripMarketDataForModelA(params.horse, params.race);
  const horse = stripped.horse;
  const race = stripped.race;
  const { hippodromeCity, hourlyWeather, empiricalPriors, stewardsReports } = params;

  const { validation, safePastRaces, preRaceGallops } = validateRunnerInputsForEngine2({
    horse,
    race,
    hourlyWeather,
  });

  const targetSurf = normalizeSurfaceTag(race.surface);
  const targetDist = race.distanceMeters || 1400;
  const targetCityKey = normalizeHippodromeCityKey(hippodromeCity);
  const targetRaceDate =
    race.raceDate ||
    (race.snapshotMeta?.predictionTimeIso ? race.snapshotMeta.predictionTimeIso.slice(0, 10) : undefined);

  const activeField = race.horses.filter((h) => !h.scratched);
  const hps = activeField.map((h) => h.handicap).filter((v) => v > 0);
  const avgFieldHp = hps.length > 0 ? hps.reduce((a, b) => a + b, 0) / hps.length : 0;
  const weights = activeField.map((h) => h.weight - (h.apprenticeAllowance || 0)).filter((v) => v > 30);
  const avgFieldWeight = weights.length > 0 ? weights.reduce((a, b) => a + b, 0) / weights.length : 0;

  // 1. Recent Form + Post-45 Layoff Cycle
  const son6 = parseSon6Entries(horse.lastSixClean || horse.lastSix);
  const postMonth = evaluatePostMonthLayoffState(horse, targetRaceDate, race.code);
  let recentFormFactor: Engine2FactorEvaluation;
  if (safePastRaces.length === 0 && son6.length === 0) {
    recentFormFactor = {
      key: 'recentForm',
      label: 'Son Form & Koşu Döngüsü',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Geçmiş koşu veya son 6 bilgisi yok (null)',
    };
  } else {
    const recWeights = [1.5, 1.2, 0.95, 0.75, 0.55];
    let formScoreAcc = 0;
    let formWeightAcc = 0;
    const recentSlice = safePastRaces.slice(0, 5);
    recentSlice.forEach((pr, idx) => {
      const w = recWeights[idx] ?? 0.5;
      let pts = 35;
      if (pr.position === 1) pts = 95;
      else if (pr.position === 2) pts = 80;
      else if (pr.position === 3) pts = 68;
      else if (pr.position === 4) pts = 56;
      else if (pr.position <= 6) pts = 42;
      else pts = 24;
      if (pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined) {
        if (pr.secondsBehindWinner <= 0.35) pts = Math.max(pts, 78);
        else if (pr.secondsBehindWinner <= 0.9) pts = Math.max(pts, 64);
      }
      formScoreAcc += pts * w;
      formWeightAcc += w;
    });
    if (recentSlice.length === 0 && son6.length > 0) {
      // TJK SON6 is oldest->newest; reverse the newest 5 starts so index 0 carries peak recency weight
      [...son6]
        .slice(-5)
        .reverse()
        .forEach((pos, idx) => {
          const w = recWeights[idx] ?? 0.5;
          const pts = pos === 1 ? 90 : pos === 2 ? 75 : pos === 3 ? 63 : pos === 4 ? 52 : 30;
          formScoreAcc += pts * w;
          formWeightAcc += w;
        });
    }
    let rawForm = formWeightAcc > 0 ? formScoreAcc / formWeightAcc : 50;
    if (postMonth.isDinclikSpecialist || postMonth.cyclePatternTag === 'POST_45_PEAK_WINNER') {
      rawForm += 11;
    } else if (postMonth.cyclePatternTag === 'POST_45_2ND' || postMonth.cyclePatternTag === 'POST_45_3RD') {
      rawForm += 10;
    } else if (
      postMonth.cyclePatternTag === 'POST_30_2ND' ||
      postMonth.cyclePatternTag === 'POST_30_3RD' ||
      postMonth.cyclePatternTag === 'POST_30_WINNER'
    ) {
      rawForm += 6;
    } else if (postMonth.stepIndexAfterMonthBreak >= 1) {
      rawForm += 5;
    }
    const sampleSize = Math.max(safePastRaces.length, son6.length);
    recentFormFactor = {
      key: 'recentForm',
      label: 'Son Form & Koşu Döngüsü',
      sourceOk: true,
      dataSufficient: sampleSize >= 2,
      rawValue: postMonth.label || horse.lastSix || `${safePastRaces.length} koşu`,
      normalizedScore: Math.round(clamp(rawForm, 5, 99)),
      sampleSize,
      isMissing: false,
      explanation: `${sampleSize} koşu özeti · ${postMonth.label}`,
    };
  }

  // 2. Speed Rating (strictly excludes raceSon800 as individual split!)
  const timedRuns = safePastRaces.filter(
    (p) => p.speedPer100m !== null && Number.isFinite(p.speedPer100m) && p.speedPer100m > 4.5 && p.speedPer100m < 10.5
  );
  let speedRatingFactor: Engine2FactorEvaluation;
  if (timedRuns.length === 0) {
    speedRatingFactor = {
      key: 'speedRating',
      label: 'Hız & Derece Endeksi',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Bireysel bitiriş hızı verisi yok (raceSon800 bireysel kabul edilmedi)',
    };
  } else {
    const fieldTimedRuns = activeField
      .flatMap((h) => (h.pastRaces || []).filter((p) => p.speedPer100m && p.surfaceType === targetSurf))
      .map((p) => p.speedPer100m as number);
    const sameSurfTimed = timedRuns.filter((p) => p.surfaceType === targetSurf);
    const usedRuns = sameSurfTimed.length > 0 ? sameSurfTimed : timedRuns;
    const bestPace = Math.min(...usedRuns.map((p) => p.speedPer100m as number));
    const avgPace = usedRuns.reduce((s, p) => s + (p.speedPer100m as number), 0) / usedRuns.length;
    const fieldMedian =
      fieldTimedRuns.length >= 3
        ? [...fieldTimedRuns].sort((a, b) => a - b)[Math.floor(fieldTimedRuns.length / 2)]
        : avgPace;
    const edgePer100m = fieldMedian - (avgPace * 0.65 + bestPace * 0.35);
    const hippoBenchIndex = buildHippodromeSurfaceBenchmarks([race]);
    const hippoBench = computeHorseHippodromeBenchmarkSummary(horse, race, hippoBenchIndex, {
      hippoCity: hippodromeCity,
    });
    const benchDelta = hippoBench.avgSpeedDeltaPer100 ?? 0;
    const combinedEdge =
      hippoBench.sampleCount > 0
        ? benchDelta * 0.60 + edgePer100m * 0.40 + clamp(hippoBench.combinedSignal, -0.6, 0.6) * 0.08
        : edgePer100m;
    const normSpeed = clamp(55 + combinedEdge * 88, 8, 99);
    const stdSummary =
      hippoBench.sampleCount > 0 && hippoBench.avgSpeedDeltaPer100 !== null
        ? `${hippoBench.todayStandard.scopeLabel} standardına göre ${benchDelta >= 0 ? '+' : ''}${benchDelta.toFixed(2)}s/100m · `
        : '';
    speedRatingFactor = {
      key: 'speedRating',
      label: 'Hız & Derece Endeksi',
      sourceOk: true,
      dataSufficient: usedRuns.length >= 2,
      rawValue: `${avgPace.toFixed(2)}s/100m (${usedRuns.length} koşu)`,
      normalizedScore: Math.round(normSpeed),
      sampleSize: usedRuns.length,
      isMissing: false,
      explanation: `${stdSummary}Grup medyanına göre ${edgePer100m >= 0 ? '+' : ''}${edgePer100m.toFixed(2)}s/100m fark (SON800 hariç)`,
    };
  }

  // 3. Distance Suitability
  const distRuns = safePastRaces.filter((p) => Math.abs(p.distance - targetDist) <= 250);
  let distanceFactor: Engine2FactorEvaluation;
  if (distRuns.length === 0) {
    distanceFactor = {
      key: 'distanceSuitability',
      label: 'Mesafe Uyumu',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: `${targetDist}m (±250m) mesafede geçmiş koşu yok`,
    };
  } else {
    const top3Count = distRuns.filter((p) => p.position >= 1 && p.position <= 3).length;
    const winCount = distRuns.filter((p) => p.position === 1).length;
    const distRate = (winCount * 1.0 + (top3Count - winCount) * 0.55) / distRuns.length;
    const normDist = clamp(32 + distRate * 65, 10, 98);
    distanceFactor = {
      key: 'distanceSuitability',
      label: 'Mesafe Uyumu',
      sourceOk: true,
      dataSufficient: distRuns.length >= 2,
      rawValue: `${winCount}G / ${top3Count}T (${distRuns.length} koşu)`,
      normalizedScore: Math.round(normDist),
      sampleSize: distRuns.length,
      isMissing: false,
      explanation: `${targetDist}m bandında %${Math.round((top3Count / distRuns.length) * 100)} ilk 3 başarısı`,
    };
  }

  // 4. Class & Opposition
  let classFactor: Engine2FactorEvaluation;
  if ((horse.handicap <= 0 || avgFieldHp <= 0) && safePastRaces.length === 0) {
    classFactor = {
      key: 'classOpposition',
      label: 'Grup & Sınıf Dengesi',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'HP veya geçmiş sınıf verisi eksik',
    };
  } else {
    const hpDiff = horse.handicap > 0 && avgFieldHp > 0 ? horse.handicap - avgFieldHp : 0;
    const fieldAvgPrevHp = safePastRaces
      .map((p) => p.fieldAvgHp || 0)
      .filter((v) => v > 0);
    const pastClassAvg =
      fieldAvgPrevHp.length > 0
        ? fieldAvgPrevHp.reduce((a, b) => a + b, 0) / fieldAvgPrevHp.length
        : 0;
    const classDropEdge =
      pastClassAvg > 0 && avgFieldHp > 0 ? clamp((pastClassAvg - avgFieldHp) * 1.1, -12, 14) : 0;
    const score = clamp(54 + hpDiff * 1.85 + classDropEdge, 10, 98);
    classFactor = {
      key: 'classOpposition',
      label: 'Grup & Sınıf Dengesi',
      sourceOk: true,
      dataSufficient: horse.handicap > 0 || fieldAvgPrevHp.length > 0,
      rawValue: horse.handicap > 0 ? `HP ${horse.handicap} (Grup ${avgFieldHp.toFixed(0)})` : `${race.type}`,
      normalizedScore: Math.round(score),
      sampleSize: Math.max(1, fieldAvgPrevHp.length),
      isMissing: false,
      explanation:
        classDropEdge > 2
          ? `Daha sert gruplardan (${pastClassAvg.toFixed(0)} HP) bu gruba iniş avantajı`
          : `HP farkı: ${hpDiff >= 0 ? '+' : ''}${hpDiff.toFixed(1)}`,
    };
  }

  // 5. Trackwork (pre-race workout quality & race jockey alignment — NO volume stacking!)
  let trackworkFactor: Engine2FactorEvaluation;
  if (preRaceGallops.length === 0) {
    trackworkFactor = {
      key: 'trackwork',
      label: 'Yarış Öncesi İdman & Jokey',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Yarış öncesi güncel idman/galop kaydı bulunamadı',
    };
  } else {
    const latestGal = preRaceGallops[0];
    const workJockey = evaluateWorkJockeyGallopSignal(horse, targetRaceDate);
    const paceVal = latestGal.pacePer200m;
    const qualityScore = paceVal !== null && paceVal > 10 && paceVal < 16 ? clamp(68 + (13.2 - paceVal) * 16, 40, 90) : 60;
    const statusBonus = /HÇ|Ç/i.test(latestGal.status || '') ? 6 : 3;
    const jockeyBonus = workJockey.matched ? 16 : 0;
    // Strictly avoid summing multiple gallops — score depends ONLY on readiness + latest sharpness + race jockey!
    const normTrackwork = clamp(qualityScore + statusBonus + jockeyBonus, 25, 99);
    trackworkFactor = {
      key: 'trackwork',
      label: 'Yarış Öncesi İdman & Jokey',
      sourceOk: true,
      dataSufficient: true,
      rawValue: `${latestGal.date} · ${latestGal.jockey || '-'}`,
      normalizedScore: Math.round(normTrackwork),
      sampleSize: preRaceGallops.length,
      isMissing: false,
      explanation: workJockey.matched
        ? `Yarış jokeyi ${horse.jockey} bizzat idmana çıktı (sayı yığması yok)`
        : `Son idman hazır (${latestGal.status || 'R'})`,
    };
  }

  // 6. Course Suitability (same city + surface)
  const citySurfRuns = safePastRaces.filter(
    (p) => normalizeHippodromeCityKey(p.city) === targetCityKey && p.surfaceType === targetSurf
  );
  let courseFactor: Engine2FactorEvaluation;
  if (citySurfRuns.length === 0) {
    courseFactor = {
      key: 'courseSuitability',
      label: 'Hipodrom & Pist Uyumu',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: `${hippodromeCity} ${targetSurf} pistte geçmiş start yok`,
    };
  } else {
    const wins = citySurfRuns.filter((p) => p.position === 1).length;
    const top3 = citySurfRuns.filter((p) => p.position <= 3).length;
    const score = clamp(34 + ((wins * 1.1 + (top3 - wins) * 0.55) / citySurfRuns.length) * 64, 12, 98);
    courseFactor = {
      key: 'courseSuitability',
      label: 'Hipodrom & Pist Uyumu',
      sourceOk: true,
      dataSufficient: citySurfRuns.length >= 2,
      rawValue: `${wins} Galibiyet / ${top3} İlk-3 (${citySurfRuns.length} koşu)`,
      normalizedScore: Math.round(score),
      sampleSize: citySurfRuns.length,
      isMissing: false,
      explanation: `${hippodromeCity} ${targetSurf} pistinde %${Math.round((top3 / citySurfRuns.length) * 100)} tabela`,
    };
  }

  // 7. Going Suitability (surface stats + Open-Meteo rain/soil moisture)
  const matchingSurfStat = (horse.surfaceStats || []).find((s) =>
    s.category.toLocaleUpperCase('tr-TR').includes(targetSurf === 'SENTETİK' ? 'SENT' : targetSurf)
  );
  const rainPenaltyOrBoost =
    hourlyWeather && hourlyWeather.rain24hMm >= 5
      ? targetSurf === 'ÇİM'
        ? 'Ağır/Nemli Çim'
        : 'Islak/Sulu Pist'
      : hourlyWeather?.surfaceModifier || 'Normal Pist';
  const sameSurfRuns = safePastRaces.filter((p) => p.surfaceType === targetSurf);
  let goingFactor: Engine2FactorEvaluation;
  if (!matchingSurfStat && sameSurfRuns.length === 0) {
    goingFactor = {
      key: 'goingSuitability',
      label: 'Pist Durumu & Hava Uyumu',
      sourceOk: Boolean(hourlyWeather) || true,
      dataSufficient: false,
      rawValue: hourlyWeather ? rainPenaltyOrBoost : null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: `${targetSurf} pist istatistiği bulunamadı`,
    };
  } else {
    const baseRate = matchingSurfStat
      ? matchingSurfStat.placeRate * 0.65 + matchingSurfStat.winRate * 0.35
      : (sameSurfRuns.filter((p) => p.position <= 3).length / Math.max(1, sameSurfRuns.length)) * 100;
    const heavyRuns = safePastRaces.filter((p) => /AĞIR|SULU|NEMLİ|ISLAK/i.test(p.trackCondition || ''));
    const heavyBonus =
      hourlyWeather && hourlyWeather.rain24hMm >= 5 && heavyRuns.some((p) => p.position <= 3)
        ? 9
        : 0;
    goingFactor = {
      key: 'goingSuitability',
      label: 'Pist Durumu & Hava Uyumu',
      sourceOk: true,
      dataSufficient: (matchingSurfStat?.starts || sameSurfRuns.length) >= 2,
      rawValue: `${rainPenaltyOrBoost} (${matchingSurfStat?.starts || sameSurfRuns.length} start)`,
      normalizedScore: Math.round(clamp(28 + baseRate * 0.72 + heavyBonus, 12, 98)),
      sampleSize: matchingSurfStat?.starts || sameSurfRuns.length,
      isMissing: false,
      explanation: `${rainPenaltyOrBoost} koşulunda %${Math.round(baseRate)} pist uyumu`,
    };
  }

  // 8. Jockey Performance
  const jPrior = lookupPriorEntityStat(empiricalPriors?.jockeys, horse.jockeyCode, horse.jockey);
  const sameJockeyPast = safePastRaces.filter((p) => doesJockeyNameMatch(horse.jockey, p.jockey));
  let jockeyFactor: Engine2FactorEvaluation;
  if (!horse.jockey || (!jPrior && sameJockeyPast.length === 0)) {
    jockeyFactor = {
      key: 'jockeyPerformance',
      label: 'Jokey Performansı',
      sourceOk: true,
      dataSufficient: false,
      rawValue: horse.jockey || null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Jokey ampirik veya geçmiş binme verisi yetersiz',
    };
  } else {
    const starts = (jPrior?.starts || 0) + sameJockeyPast.length;
    const rate = jPrior
      ? jPrior.winRatePct * 0.5 + jPrior.top3RatePct * 0.5
      : (sameJockeyPast.filter((p) => p.position <= 3).length / Math.max(1, sameJockeyPast.length)) * 85;
    const normJ = clamp(32 + rate * 0.85, 18, 98);
    jockeyFactor = {
      key: 'jockeyPerformance',
      label: 'Jokey Performansı',
      sourceOk: true,
      dataSufficient: starts >= 3,
      rawValue: `${horse.jockey} (${starts} kayıt)`,
      normalizedScore: Math.round(normJ),
      sampleSize: starts,
      isMissing: false,
      explanation: jPrior
        ? `Kazanma %${jPrior.winRatePct.toFixed(0)} · İlk 3 %${jPrior.top3RatePct.toFixed(0)}`
        : `Bu atta ${sameJockeyPast.length} biniş`,
    };
  }

  // 9. Trainer Performance
  const tPrior = lookupPriorEntityStat(empiricalPriors?.trainers, horse.trainerCode, horse.trainer);
  let trainerFactor: Engine2FactorEvaluation;
  if (!horse.trainer || !tPrior || tPrior.starts === 0) {
    trainerFactor = {
      key: 'trainerPerformance',
      label: 'Antrenör Performansı',
      sourceOk: true,
      dataSufficient: false,
      rawValue: horse.trainer || null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Antrenör ampirik örneklem verisi eksik (null)',
    };
  } else {
    const rate = tPrior.winRatePct * 0.5 + tPrior.top3RatePct * 0.5;
    trainerFactor = {
      key: 'trainerPerformance',
      label: 'Antrenör Performansı',
      sourceOk: true,
      dataSufficient: tPrior.starts >= 5,
      rawValue: `${horse.trainer} (${tPrior.starts} start)`,
      normalizedScore: Math.round(clamp(32 + rate * 0.82, 18, 97)),
      sampleSize: tPrior.starts,
      isMissing: false,
      explanation: `Antrenör ilk 3 oranı %${tPrior.top3RatePct.toFixed(0)}`,
    };
  }

  // 10. Jockey-Trainer Combo
  let comboFactor: Engine2FactorEvaluation;
  if (!horse.trainer || !horse.jockey || sameJockeyPast.length === 0) {
    comboFactor = {
      key: 'jockeyTrainerCombo',
      label: 'Jokey + Antrenör Uyumu',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Bu jokey-antrenör ikilisiyle doğrulanmış geçmiş koşu yok',
    };
  } else {
    const comboWins = sameJockeyPast.filter((p) => p.position === 1).length;
    const comboTop3 = sameJockeyPast.filter((p) => p.position <= 3).length;
    const comboScore = clamp(36 + ((comboWins * 1.2 + (comboTop3 - comboWins) * 0.6) / sameJockeyPast.length) * 60, 15, 98);
    comboFactor = {
      key: 'jockeyTrainerCombo',
      label: 'Jokey + Antrenör Uyumu',
      sourceOk: true,
      dataSufficient: sameJockeyPast.length >= 2,
      rawValue: `${comboWins} Galibiyet / ${comboTop3} İlk-3 (${sameJockeyPast.length} biniş)`,
      normalizedScore: Math.round(comboScore),
      sampleSize: sameJockeyPast.length,
      isMissing: false,
      explanation: `${horse.jockey} & ${horse.trainer} ortaklığı`,
    };
  }

  // 11. Race Incidents (Stewards + Late Break)
  const horseIncidents = (stewardsReports || race.stewardsReports || []).filter(
    (inc) => inc.horseId === horse.id || inc.startNumber === horse.startNumber
  );
  const lateBreaks = safePastRaces.filter((p) => Boolean(p.lateBreak && p.lateBreak.trim().length > 0));
  let incidentFactor: Engine2FactorEvaluation;
  if (horseIncidents.length === 0 && lateBreaks.length === 0) {
    incidentFactor = {
      key: 'raceIncidents',
      label: 'Komiser & Geç Çıkış Raporu',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Olumsuz veya mağduriyet içeren komiser/geç çıkış kaydı yok',
    };
  } else {
    let score = 56;
    horseIncidents.forEach((inc) => {
      if (inc.incidentType === 'HEALTH_EVENT' || inc.incidentType === 'DNF' || inc.incidentType === 'DISQUALIFIED') {
        score -= 18;
      } else if (inc.incidentType === 'INTERFERENCE' || inc.incidentType === 'LATE_BREAK') {
        score += 5; // Traffic/late break excuse
      }
    });
    if (lateBreaks.length >= 2) score -= 12;
    else if (lateBreaks.length === 1) score -= 4;
    incidentFactor = {
      key: 'raceIncidents',
      label: 'Komiser & Geç Çıkış Raporu',
      sourceOk: true,
      dataSufficient: true,
      rawValue: `${horseIncidents.length} komiser / ${lateBreaks.length} geç çıkış`,
      normalizedScore: Math.round(clamp(score, 10, 90)),
      sampleSize: horseIncidents.length + lateBreaks.length,
      isMissing: false,
      explanation:
        lateBreaks.length >= 2
          ? 'Tekrarlayan start geç çıkış riski'
          : 'Komiser / start durumu hesaba katıldı',
    };
  }

  // 12. Rating Movement (HP + Weight Efficiency)
  const pastHps = safePastRaces.map((p) => p.handicap).filter((h) => h > 0);
  const effWeight = horse.weight - (horse.apprenticeAllowance || 0);
  let ratingFactor: Engine2FactorEvaluation;
  if (horse.handicap <= 0 && pastHps.length === 0 && effWeight <= 30) {
    ratingFactor = {
      key: 'ratingMovement',
      label: 'HP Trendi & Siklet Verimi',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'HP ve kilo kıyas verisi eksik',
    };
  } else {
    const hpTrend = pastHps.length > 0 && horse.handicap > 0 ? horse.handicap - pastHps[pastHps.length - 1] : 0;
    const weightDelta = avgFieldWeight > 0 && effWeight > 30 ? avgFieldWeight - effWeight : 0;
    const score = clamp(52 + hpTrend * 0.9 + weightDelta * 3.2, 12, 98);
    ratingFactor = {
      key: 'ratingMovement',
      label: 'HP Trendi & Siklet Verimi',
      sourceOk: true,
      dataSufficient: true,
      rawValue: `HP ${horse.handicap || '-'} · ${effWeight.toFixed(1)}kg`,
      normalizedScore: Math.round(score),
      sampleSize: Math.max(1, pastHps.length),
      isMissing: false,
      explanation: `Kilo avantajı: ${weightDelta >= 0 ? '+' : ''}${weightDelta.toFixed(1)}kg · HP değişim: ${hpTrend >= 0 ? '+' : ''}${hpTrend}`,
    };
  }

  // 13. Head-to-Head (Verified same raceCode against today's rivals)
  const h2h = computeVerifiedHeadToHead(horse, safePastRaces, race.horses);
  let h2hFactor: Engine2FactorEvaluation;
  if (h2h.length === 0) {
    h2hFactor = {
      key: 'headToHead',
      label: 'Ortak Koşu (H2H) Üstünlüğü',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Bugünkü rakiplerle doğrulanmış aynı yarış kodu (raceCode) bulunamadı',
    };
  } else {
    const wins = h2h.filter((d) => d.horseWonDuel).length;
    const losses = h2h.length - wins;
    const score = clamp(50 + (wins - losses) * 14, 15, 96);
    h2hFactor = {
      key: 'headToHead',
      label: 'Ortak Koşu (H2H) Üstünlüğü',
      sourceOk: true,
      dataSufficient: true,
      rawValue: `${wins} Galibiyet - ${losses} Mağlubiyet (${h2h.length} eşleşme)`,
      normalizedScore: Math.round(score),
      sampleSize: h2h.length,
      isMissing: false,
      explanation: `Rakiplere karşı ortak koşularda ${wins} üstünlük`,
    };
  }

  // 14. Pace & Running Style Fit
  const s20Scores = activeField.map((h) => h.son20).filter((v) => v > 0);
  let paceFactor: Engine2FactorEvaluation;
  if (safePastRaces.length === 0 && horse.son20 <= 0 && s20Scores.length === 0) {
    paceFactor = {
      key: 'paceRunningStyle',
      label: 'Koşu Stili & Tempo Uyumu',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Koşu stili ve tempo profili belirlenemedi',
    };
  } else {
    const frontCount = activeField.filter((h) => {
      const top2s = (h.pastRaces || []).slice(0, 3).filter((p) => p.position <= 2).length;
      return top2s >= 2;
    }).length;
    const myFront = safePastRaces.slice(0, 3).filter((p) => p.position <= 2).length >= 2;
    const styleLabel = myFront ? 'Kaçak / Ön Grup' : safePastRaces.some((p) => p.s20 >= 16) ? 'Takipçi' : 'Sprinter';
    let paceScore = 54;
    if (myFront && frontCount <= 2) paceScore += 18; // Lone speed edge
    else if (myFront && frontCount >= 4) paceScore -= 11; // Speed duel risk
    else if (!myFront && frontCount >= 4) paceScore += 14; // Closers benefit from hot pace
    paceFactor = {
      key: 'paceRunningStyle',
      label: 'Koşu Stili & Tempo Uyumu',
      sourceOk: true,
      dataSufficient: safePastRaces.length >= 2,
      rawValue: `${styleLabel} (${frontCount} ön at)`,
      normalizedScore: Math.round(clamp(paceScore, 15, 95)),
      sampleSize: Math.max(1, safePastRaces.length),
      isMissing: false,
      explanation: `Stil: ${styleLabel} · Ön grup baskısı: ${frontCount} at`,
    };
  }

  // 15. Draw Assessment
  let drawFactor: Engine2FactorEvaluation;
  if (!horse.startGate || horse.startGate <= 0 || activeField.length <= 1) {
    drawFactor = {
      key: 'drawAssessment',
      label: 'Kulvar (Start Box) Avantajı',
      sourceOk: true,
      dataSufficient: false,
      rawValue: null,
      normalizedScore: null,
      sampleSize: 0,
      isMissing: true,
      explanation: 'Start kulvarı bilgisi bulunamadı',
    };
  } else {
    const ratio = horse.startGate / Math.max(2, activeField.length);
    const shortSprint = targetDist <= 1300;
    const gateScore = shortSprint
      ? clamp(74 - ratio * 28, 28, 86)
      : clamp(64 - Math.abs(ratio - 0.38) * 32, 34, 82);
    drawFactor = {
      key: 'drawAssessment',
      label: 'Kulvar (Start Box) Avantajı',
      sourceOk: true,
      dataSufficient: true,
      rawValue: `${horse.startGate}. Kulvar / ${activeField.length} at`,
      normalizedScore: Math.round(gateScore),
      sampleSize: 1,
      isMissing: false,
      explanation: shortSprint
        ? `${targetDist}m kısa mesafede iç kulvar avantajı değerlendirmesi`
        : `${targetDist}m mesafede dengeli kulvar dağılımı`,
    };
  }

  // 16. Pedigree (strictly null when evidence absent — NEVER fake 50!)
  const sirePrior = lookupPriorEntityStat(empiricalPriors?.sires, horse.sireCode, horse.father);
  let pedigreeFactor: Engine2FactorEvaluation;
  if (!horse.father || !sirePrior || sirePrior.starts < 2) {
    pedigreeFactor = {
      key: 'pedigree',
      label: 'Orijin & Kan Hattı (Pedigri)',
      sourceOk: true,
      dataSufficient: false,
      rawValue: horse.father ? `${horse.father} (yetersiz veri)` : null,
      normalizedScore: null,
      sampleSize: sirePrior?.starts || 0,
      isMissing: true,
      explanation: 'Doğrulanmış aygır/pedigri istatistiği yok (null)',
    };
  } else {
    const rate = sirePrior.winRatePct * 0.45 + sirePrior.top3RatePct * 0.55;
    pedigreeFactor = {
      key: 'pedigree',
      label: 'Orijin & Kan Hattı (Pedigri)',
      sourceOk: true,
      dataSufficient: sirePrior.starts >= 5,
      rawValue: `${horse.father} (${sirePrior.starts} yavru startı)`,
      normalizedScore: Math.round(clamp(30 + rate * 0.8, 15, 96)),
      sampleSize: sirePrior.starts,
      isMissing: false,
      explanation: `Aygır yavruları ilk 3 oranı %${sirePrior.top3RatePct.toFixed(0)}`,
    };
  }

  // Keep reference to parseCalendarDateUtcMs unused lint clear if needed
  void parseCalendarDateUtcMs;

  return {
    factors: [
      recentFormFactor,
      speedRatingFactor,
      distanceFactor,
      classFactor,
      trackworkFactor,
      courseFactor,
      goingFactor,
      jockeyFactor,
      trainerFactor,
      jockeyTrainerComboFactorOrAlias(comboFactor),
      incidentFactor,
      ratingFactor,
      h2hFactor,
      paceFactor,
      drawFactor,
      pedigreeFactor,
    ],
    validation,
  };
}

function jockeyTrainerComboFactorOrAlias(f: Engine2FactorEvaluation): Engine2FactorEvaluation {
  return f;
}
