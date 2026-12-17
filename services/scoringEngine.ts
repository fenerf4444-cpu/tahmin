import {
  AlgorithmSettings,
  DEFAULT_ALGORITHM_SETTINGS,
  ExpertPerspective,
  GallopRecord,
  Horse,
  PastRace,
  Race,
  RivalComparisonNote,
  RunningStyleType,
  ScoreBreakdown,
  ScoreFactor,
  SurfaceStat,
} from '../types';
import {
  computeHistoricalAgfTrend,
  evaluateRaceIntelligence4,
  IntelligenceContext,
  lookupEmpiricalEntityStat,
} from './raceIntelligence';
import { evaluateAiLearningBoostForHorse } from './aiLearningService';
import { buildParamStoreFromSettings } from './selfcal/registry';
import {
  buildHippodromeSurfaceBenchmarks,
  calendarDaysBetween,
  canonicalBenchmarkBreed,
  computeFormTrajectoryProfile,
  computeHorseHippodromeBenchmarkSummary,
  doesJockeyNameMatch,
  evaluatePostMonthLayoffState,
  evaluateRaceCalendarProfile,
  evaluateWorkJockeyGallopSignal,
  filterPastRacesBeforeRace,
  filterPreRaceGallops,
  lookupHippodromeBenchmark,
  parseCalendarDateUtcMs,
  parseRaceSon800RangeSec,
  sortPastRacesNewestFirst,
} from './racingMetrics';

/**
 * Parse TJK race time string like "2.14.20", "1.12.05", "58.42" into total seconds.
 */
export function parseRaceTimeToSeconds(timeStr: string): number | null {
  if (!timeStr) return null;
  const clean = timeStr.trim();
  if (!/^[0-9.:,]+$/.test(clean)) return null;

  const parts = clean.replace(/,/g, '.').split('.');
  if (parts.length === 3) {
    const mins = parseInt(parts[0], 10);
    const secs = parseInt(parts[1], 10);
    const hundredths = parseInt(parts[2].padEnd(2, '0').slice(0, 2), 10);
    if (isNaN(mins) || isNaN(secs) || isNaN(hundredths)) return null;
    return mins * 60 + secs + hundredths / 100;
  }
  if (parts.length === 2) {
    const secs = parseInt(parts[0], 10);
    const hundredths = parseInt(parts[1].padEnd(2, '0').slice(0, 2), 10);
    if (isNaN(secs) || isNaN(hundredths)) return null;
    return secs + hundredths / 100;
  }
  return null;
}

/**
 * Format seconds (e.g. 132.45) to TJK race time format ("2.12.45" or "58.42").
 */
export function formatSecondsToTjkTime(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const mins = Math.floor(clamped / 60);
  const remSec = clamped - mins * 60;
  const wholeSec = Math.floor(remSec);
  const hundredths = Math.min(99, Math.round((remSec - wholeSec) * 100));
  const ss = String(wholeSec).padStart(mins > 0 ? 2 : 1, '0');
  const hh = String(hundredths).padStart(2, '0');
  return mins > 0 ? `${mins}.${ss}.${hh}` : `${ss}.${hh}`;
}

/**
 * Estimate realistic winning TJK race finish duration (in seconds) for a given race
 * using pist rekoru (`bestTime`) or distance/surface benchmarks.
 */
export function estimateRaceTargetDurationSec(race: Race): number {
  const dist = race.distanceMeters || 1400;
  const recordSec = parseRaceTimeToSeconds(race.bestTime);
  if (recordSec && recordSec > 40 && recordSec < 240) {
    return recordSec * 1.022;
  }

  const sUpper = (race.surface || '').toUpperCase();
  const isTurf = sUpper.includes('ÇİM') || sUpper.includes('CIM');
  const isSynth = sUpper.includes('SENTETİK') || sUpper.includes('SENTETIK');
  const basePer100 = isTurf ? 6.08 : isSynth ? 6.18 : 6.32;
  const distanceDrag = ((dist - 1200) / 100) * 0.045;
  return (dist / 100) * (basePer100 + Math.max(-0.1, distanceDrag));
}

export function parseTurkishDateTimestamp(dateStr: string): number {
  return parseCalendarDateUtcMs(dateStr);
}

export interface Son6Entry {
  surfaceCode: 'C' | 'K' | 'S' | null;
  pos: number;
}

export function parseSon6Entries(rawSon6: string): Son6Entry[] {
  if (!rawSon6) return [];
  const entries: Son6Entry[] = [];
  const str = rawSon6.toLocaleUpperCase('tr-TR').trim();
  const regex = /([CKSÇ])?([0-9])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(str)) !== null) {
    let sc: Son6Entry['surfaceCode'] = null;
    if (match[1] === 'C' || match[1] === 'Ç') sc = 'C';
    else if (match[1] === 'K') sc = 'K';
    else if (match[1] === 'S') sc = 'S';
    entries.push({
      surfaceCode: sc,
      pos: parseInt(match[2], 10),
    });
  }
  return entries.slice(-6);
}

function getTodaySurfaceCode(surface: string): 'C' | 'K' | 'S' {
  const s = surface.toUpperCase();
  if (s.includes('ÇİM') || s.includes('CIM')) return 'C';
  if (s.includes('SENTETİK') || s.includes('SENTETIK') || s.includes('POLY')) return 'S';
  return 'K';
}

function getSurfaceTypeNormalized(surface: string): 'KUM' | 'ÇİM' | 'SENTETİK' | 'DİĞER' {
  const s = surface.toUpperCase();
  if (s.includes('ÇİM') || s.includes('CIM') || s.startsWith('Ç:') || s.startsWith('C:')) return 'ÇİM';
  if (s.includes('SENTETİK') || s.includes('SENTETIK') || s.startsWith('S:')) return 'SENTETİK';
  if (s.includes('KUM') || s.startsWith('K:')) return 'KUM';
  return 'DİĞER';
}

/**
 * Normalize a past race time to speed-per-100m adjusted for distance, surface parity & track variant (going).
 */
function getNormalizedPacePer100m(past: PastRace, targetDistance: number, targetSurface: string): number | null {
  if (past.position <= 0 || past.position > 12) return null;
  let pace = past.speedPer100m || 0;
  if (
    (!pace || pace < 5.0 || pace > 9.0) &&
    typeof past.winnerTimeSeconds === 'number' &&
    past.winnerTimeSeconds > 35 &&
    past.secondsBehindWinner !== null &&
    past.secondsBehindWinner !== undefined &&
    past.distance >= 800
  ) {
    pace = (past.winnerTimeSeconds + Math.max(0, past.secondsBehindWinner)) / (past.distance / 100);
  }
  if (!pace || pace < 5.0 || pace > 9.0) return null;

  const distDiff100 = (targetDistance - past.distance) / 100;
  pace += distDiff100 * 0.044;

  const pastSurf = past.surfaceType;
  const targetSurf = getSurfaceTypeNormalized(targetSurface);
  if (pastSurf === 'KUM' && targetSurf === 'ÇİM') pace -= 0.18;
  else if (pastSurf === 'ÇİM' && targetSurf === 'KUM') pace += 0.18;
  else if (pastSurf === 'SENTETİK' && targetSurf === 'ÇİM') pace -= 0.08;
  else if (pastSurf === 'ÇİM' && targetSurf === 'SENTETİK') pace += 0.08;

  // Track variant (heavy/wet tracks slow horses down -> credit them with faster adjusted speed)
  const cond = (past.trackCondition || past.surface || '').toLowerCase();
  if (cond.includes('ağır') || cond.includes('çok nemli')) pace -= 0.17;
  else if (cond.includes('nemli') || cond.includes('yumuşak')) pace -= 0.075;

  // Position penalty only when finish margin is unknown or clearly beaten (> 1.2s), halved on late breaks
  const farMargin =
    past.secondsBehindWinner === null ||
    past.secondsBehindWinner === undefined ||
    past.secondsBehindWinner > 1.2;
  if (past.position > 5 && farMargin) {
    const rawPenalty = (past.position - 5) * 0.015;
    pace += past.lateBreak ? rawPenalty * 0.5 : rawPenalty;
  }

  return pace;
}

function inferFallbackRunningStyle(horse: Horse): RunningStyleType {
  const entries = parseSon6Entries(horse.lastSix);
  const past = horse.pastRaces || [];
  if (entries.length === 0 && past.length === 0) {
    return 'UNKNOWN';
  }
  const recentWinOrFront = entries.slice(-3).filter((e) => e.pos >= 1 && e.pos <= 2).length;
  const gate = horse.startGate || parseInt(horse.startNumber, 10) || 1;
  if (gate <= 3 && recentWinOrFront >= 2) return 'Kaçak';
  if (past.some((p) => p.lateBreak)) return 'Sprinter';
  return 'Takipçi';
}

function normalizeCityName(city: string): string {
  return (city || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/hipodromu/g, '')
    .replace(/[^a-zçğıöşü]/g, '')
    .trim();
}

const MAJOR_HIPPODROMES = ['istanbul', 'ankara', 'izmir', 'bursa', 'adana', 'kocaeli', 'antalya'];

/**
 * Assign an approximate numerical class tier (1..10) to compare Class Rise vs Class Drop.
 */
function inferRaceClassTier(text: string): number {
  const s = (text || '').toUpperCase();
  if (!s) return 3.5;
  if (s.includes('G1') || s.includes('G 1') || s.includes('GRUP 1')) return 10;
  if (s.includes('G2') || s.includes('G 2') || s.includes('GRUP 2')) return 9;
  if (s.includes('G3') || s.includes('G 3') || s.includes('GRUP 3')) return 8;
  if (s.includes('A2') || s.includes('A3') || s.includes('KV-9') || s.includes('KV-8') || s.includes('KV 8')) return 7;
  if (s.includes('KV-7') || s.includes('KV-6') || s.includes('KV 7') || s.includes('KV 6') || s.includes('KV')) return 6;
  if (s.includes('ŞARTLI 5') || s.includes('SARTLI 5') || s.includes('ŞARTLI-5') || s.includes('H22') || s.includes('H20') || s.includes('H 20')) return 5.5;
  if (s.includes('ŞARTLI 4') || s.includes('ŞARTLI 3') || s.includes('H16') || s.includes('H17') || s.includes('H 16')) return 4.5;
  if (s.includes('HANDİKAP 15') || s.includes('H15') || s.includes('H 15') || s.includes('ŞARTLI 2')) return 3.8;
  if (s.includes('HANDİKAP 14') || s.includes('H14') || s.includes('H 14') || s.includes('H13')) return 3.2;
  if (s.includes('SATIŞ') || s.includes('SATIS')) return 2.5;
  if (s.includes('MAİDEN') || s.includes('MAIDEN')) return 2.0;
  return 3.5;
}

function evaluateGallops(
  horse: Horse,
  hippodromeCity: string,
  targetDateYmd?: string
): {
  ratio: number; // 0..1
  preRaceWorked: boolean;
  jockeyWorked: boolean;
  note: string;
  insight: string | null;
} {
  const { preRaceGallops, hasPreRaceWork } = filterPreRaceGallops(horse, targetDateYmd, 24);
  if (!hasPreRaceWork) {
    return {
      ratio: 0.42,
      preRaceWorked: false,
      jockeyWorked: false,
      note: 'Yarış öncesi güncel idman yok',
      insight: null,
    };
  }

  const latest = preRaceGallops[0];
  // Binary pre-race readiness: 1 valid pre-race workout receives full base readiness (no volume stacking!)
  let score = 0.72;

  const raceJockey = horse.jockey;
  const jockeyWorked = Boolean(
    raceJockey && preRaceGallops.some((g) => doesJockeyNameMatch(raceJockey, g.jockey))
  );
  const latestJockeyWorked = Boolean(
    raceJockey && doesJockeyNameMatch(raceJockey, latest.jockey)
  );
  if (jockeyWorked) score += 0.20;
  if (latestJockeyWorked) score += 0.05;

  const sameCity =
    hippodromeCity &&
    normalizeCityName(latest.hippodrome).includes(normalizeCityName(hippodromeCity).slice(0, 4));
  if (sameCity) score += 0.02;

  // Minor tie-breaker for status/pace (never dominates over presence & jockey match)
  if ((latest.status || '').toUpperCase().startsWith('R') || (latest.pacePer200m && latest.pacePer200m <= 12.1)) {
    score += 0.02;
  }

  score = Math.min(1, Math.max(0.2, score));
  const note = jockeyWorked
    ? `${latest.date} · İdmanlı (Yarış Jokeyi ${raceJockey} çalıştırdı)`
    : `${latest.date} · Yarış öncesi idmanlı (${latest.workType}${latest.status ? ` ${latest.status}` : ''})`;
  const insight = jockeyWorked
    ? `Yarış öncesi idmanlı + yarış jokeyi (${raceJockey}) bizzat idmana çıktı`
    : 'Yarış öncesi güncel idman hazırlığı mevcut';

  void (latest as GallopRecord);
  return { ratio: score, preRaceWorked: true, jockeyWorked, note, insight };
}

function isSon6SurfaceSwitchRebound(entries: Son6Entry[], targetSurfaceCode: 'C' | 'K' | 'S'): boolean {
  if (entries.length < 2) return false;
  const latest = entries[entries.length - 1];
  const sameSurfGood = entries.filter(
    (e) => e.surfaceCode === targetSurfaceCode && e.pos >= 1 && e.pos <= 3
  ).length;
  const offSurfLatestMiss =
    Boolean(latest.surfaceCode) && latest.surfaceCode !== targetSurfaceCode && latest.pos >= 5;
  return (sameSurfGood >= 1 && offSurfLatestMiss) || sameSurfGood >= 2;
}

/**
 * Scientific multi-factor scoring engine incorporating:
 * - Vig-removed Implied Probability (AGF1/AGF2 + Ganyan Market Consensus + Late Pool Steam)
 * - Vulnerable / Top-Weight Chalk Favorite Dampener
 * - Surface-Masked Son6 Form + Exponentially Decayed Z-Score Speed Figures + JSON Speed Proxy
 * - Pace-Shape Duel / Lone-Speed Scenario Interaction
 * - 45+ Day Layoff -> Prep -> Target Cycle & 5-10d Quick Turnaround Intent
 * - Class Delta, Distance-Scaled Weight Physics, Lightweight Advantage & City Shipping
 * - Multi-Signal Surprise Sleeper Boost (catches AGF-overlooked winners)
 */
export function scoreRaceHorses(
  race: Race,
  hippodromeCity: string,
  settings: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS,
  options: IntelligenceContext = {}
): Race {
  const activeHorses = race.horses.filter((h) => !h.scratched);
  if (activeHorses.length === 0) return race;

  const paramStore = options.paramStore || buildParamStoreFromSettings(settings);
  const targetDateYmd = options.referenceDateYmd || race.raceDate;
  const hippoBenchmarks =
    options.hippoBenchmarks ||
    buildHippodromeSurfaceBenchmarks(
      [...(options.causalCardRaces || []), race],
      paramStore.get('speed.hippoBenchK')
    );
  const lateBreakComp = paramStore.get('form.lateBreakComp');
  const closing100Weight = paramStore.get('form.closing100Weight');
  const son800Weight = paramStore.get('form.son800Weight');
  const hippoBenchWeight = paramStore.get('speed.hippoBenchWeight');
  const postMonthStep1 = paramStore.get('form.postMonthStep1');
  const postMonthStep2 = paramStore.get('form.postMonthStep2');
  const postMonthStep3 = paramStore.get('form.postMonthStep3');
  const postMonthWinBoost = paramStore.get('form.postMonthWinBoost');

  const mcIterations = options.monteCarloIterations ?? 5000;
  const intel = evaluateRaceIntelligence4(race, hippodromeCity, settings, {
    ...options,
    paramStore,
    hippoBenchmarks,
    referenceDateYmd: targetDateYmd,
    monteCarloIterations: mcIterations,
  });
  const maxWinProbPct = Math.max(
    1,
    ...Array.from(intel.byHorseId.values()).map((x) => x.winProbPct || 0)
  );

  const weightSum = Math.max(
    1,
    settings.agfWeight +
      settings.formCloseWeight +
      settings.layoffTargetWeight +
      settings.speedGalopWeight +
      settings.handicapCityWeight +
      settings.synergyWeight
  );

  const wAgf = (settings.agfWeight / weightSum) * 100;
  const wForm = (settings.formCloseWeight / weightSum) * 100;
  const wLayoff = (settings.layoffTargetWeight / weightSum) * 100;
  const wSpeed = (settings.speedGalopWeight / weightSum) * 100;
  const wHpCity = (settings.handicapCityWeight / weightSum) * 100;
  const wSynergy = (settings.synergyWeight / weightSum) * 100;

  const targetSurfaceCode = getTodaySurfaceCode(race.surface);
  const targetSurfaceNorm = getSurfaceTypeNormalized(race.surface);
  const todayCityNorm = normalizeCityName(hippodromeCity);
  const todayDist = race.distanceMeters || 1400;
  const raceMetaStr = `${race.type} ${race.groupInfo}`;
  const todayClassTier = inferRaceClassTier(raceMetaStr);
  const isHandicapRace = /handikap|handıc|h\s*1[3-9]|h\s*2[0-9]/i.test(raceMetaStr);
  const isMaidenRace = /maiden|maİden/i.test(raceMetaStr);
  const isConditionOrStakes = /şartlı|sartli|kv|grup|g1|g2|g3|a2|a3|açık|acik/i.test(raceMetaStr);

  // 1. Scientific Vig-Removed Implied Probability from Ganyan & AGF1/AGF2
  const rawGanyanImplied = activeHorses.map((h) => (h.ganyan > 1 ? 1 / h.ganyan : 0));
  const sumGanyanImplied = rawGanyanImplied.reduce((a, b) => a + b, 0);
  const sumAgf = activeHorses.reduce(
    (a, h) => a + Math.max(h.agfPercentage || 0, h.agf2Percentage || 0),
    0
  );

  // 2. Zero-Hash Pace Shape / Race Script Evaluation
  const styleMap = new Map<string, RunningStyleType>();
  let frontRunnerCount = 0;
  activeHorses.forEach((h) => {
    const hIntel = intel.byHorseId.get(h.id);
    const st = hIntel?.runningStyle || inferFallbackRunningStyle(h);
    styleMap.set(h.id, st);
    if (st === 'Kaçak') frontRunnerCount++;
  });

  const paceScenario = intel.paceScenario;

  // 3. Field Baselines (HP, Weight, HP-per-kg Efficiency, SON20, Z-Score Speed Figures)
  const hps = activeHorses.map((h) => h.handicap).filter((hp) => hp > 0);
  const avgHp = hps.length > 0 ? hps.reduce((a, b) => a + b, 0) / hps.length : 0;
  const hpStd =
    hps.length > 1
      ? Math.max(5, Math.sqrt(hps.reduce((acc, v) => acc + (v - avgHp) ** 2, 0) / hps.length))
      : 10;

  const weights = activeHorses.map((h) => h.weight - (h.apprenticeAllowance || 0)).filter((w) => w > 30);
  const avgWeight = weights.length > 0 ? weights.reduce((a, b) => a + b, 0) / weights.length : 56;

  const hpEffs = activeHorses
    .filter((h) => h.handicap > 0)
    .map((h) => h.handicap / Math.max(46, h.weight - (h.apprenticeAllowance || 0)));
  const avgHpEff = hpEffs.length > 0 ? hpEffs.reduce((a, b) => a + b, 0) / hpEffs.length : 1.0;
  const hpEffStd =
    hpEffs.length > 1
      ? Math.max(0.08, Math.sqrt(hpEffs.reduce((acc, v) => acc + (v - avgHpEff) ** 2, 0) / hpEffs.length))
      : 0.16;

  const son20Vals = activeHorses.map((h) => h.son20 || 0).filter((v) => v > 0);
  const avgSon20 = son20Vals.length > 0 ? son20Vals.reduce((a, b) => a + b, 0) / son20Vals.length : 14;
  const stdSon20 =
    son20Vals.length > 1
      ? Math.max(2.5, Math.sqrt(son20Vals.reduce((acc, v) => acc + (v - avgSon20) ** 2, 0) / son20Vals.length))
      : 4.0;

  // Exponentially decayed speed figure per horse (plus horse's ENIYIDERECE when available)
  const horsePaces = new Map<string, number>();
  activeHorses.forEach((h) => {
    const weightedPaces: Array<{ pace: number; w: number }> = [];
    const hPast = filterPastRacesBeforeRace(h.pastRaces || [], targetDateYmd, race.code);

    if (hPast.length > 0) {
      const decayWeights = [0.42, 0.28, 0.16, 0.08, 0.04, 0.02];
      hPast.slice(0, 6).forEach((pr, idx) => {
        const normPace = getNormalizedPacePer100m(pr, todayDist, race.surface);
        if (normPace !== null) {
          weightedPaces.push({ pace: normPace, w: decayWeights[idx] || 0.02 });
        }
      });
    }

    if (h.bestTime) {
      const btSec = parseRaceTimeToSeconds(h.bestTime);
      if (btSec && todayDist >= 800) {
        const descClean = (h.bestTimeDesc || '').replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, ' ');
        const descDistMatch = descClean.match(
          /\b(800|900|1000|1100|1200|1300|1400|1500|1600|1700|1800|1900|2000|2100|2200|2400|2600|2800|3000|3200)\s*(?:m\b|metre\b)?/i
        );
        const parsedDescDist = descDistMatch ? parseInt(descDistMatch[1], 10) : null;
        const impliedPer100Today = btSec / (todayDist / 100);
        const useDescDist =
          parsedDescDist !== null &&
          Math.abs(parsedDescDist - todayDist) > 50 &&
          (impliedPer100Today < 5.2 || impliedPer100Today > 8.5 || Boolean(descDistMatch));
        const refDist = useDescDist && parsedDescDist ? parsedDescDist : todayDist;
        let btPer100 = btSec / (refDist / 100);
        if (btPer100 >= 5.0 && btPer100 <= 8.8) {
          if (refDist !== todayDist) {
            btPer100 += ((todayDist - refDist) / 100) * 0.044;
          }
          const descSurf = getSurfaceTypeNormalized(descClean);
          const todaySurf = getSurfaceTypeNormalized(race.surface);
          if (descSurf !== 'DİĞER' && todaySurf !== 'DİĞER' && descSurf !== todaySurf) {
            if (descSurf === 'KUM' && todaySurf === 'ÇİM') btPer100 -= 0.18;
            else if (descSurf === 'ÇİM' && todaySurf === 'KUM') btPer100 += 0.18;
            else if (descSurf === 'SENTETİK' && todaySurf === 'ÇİM') btPer100 -= 0.08;
            else if (descSurf === 'ÇİM' && todaySurf === 'SENTETİK') btPer100 += 0.08;
          }
          if (btPer100 >= 5.2 && btPer100 <= 8.5) {
            weightedPaces.push({
              pace: h.bestTimeDiffHippodrome ? btPer100 + 0.04 : btPer100,
              w: weightedPaces.length > 0 ? 0.18 : 0.65,
            });
          }
        }
      }
    }

    if (weightedPaces.length > 0) {
      const wSum = weightedPaces.reduce((a, b) => a + b.w, 0);
      const meanPace = weightedPaces.reduce((a, b) => a + b.pace * b.w, 0) / wSum;
      horsePaces.set(h.id, meanPace);
    }
  });

  const allPaces = Array.from(horsePaces.values());
  const fieldMeanPace = allPaces.length > 0 ? allPaces.reduce((a, b) => a + b, 0) / allPaces.length : 6.4;
  const fieldStdPace =
    allPaces.length > 1
      ? Math.max(0.08, Math.sqrt(allPaces.reduce((acc, v) => acc + (v - fieldMeanPace) ** 2, 0) / allPaces.length))
      : 0.18;

  const isBalancedGroupField =
    activeHorses.length >= 5 &&
    ((hps.length >= 4 && hpStd <= 8.5) || fieldStdPace <= 0.22 || isHandicapRace);
  const groupBalanceScale = isBalancedGroupField ? 1.18 : 0.88;

  // Same-Surface Speed Ranking across today's runners ("aynı pistte koşan rakibi varsa derece olarak iyi mi yakın mı")
  const sameSurfacePaces = new Map<string, number>();
  activeHorses.forEach((h) => {
    const sameSurfPast = filterPastRacesBeforeRace(h.pastRaces || [], targetDateYmd, race.code).filter(
      (pr) => pr.surfaceType === targetSurfaceNorm && pr.speedPer100m && pr.position > 0 && pr.position <= 12
    );
    if (sameSurfPast.length > 0) {
      const weightsSame = [0.46, 0.28, 0.16, 0.10];
      const weighted: Array<{ p: number; w: number }> = [];
      sameSurfPast.slice(0, 4).forEach((pr, idx) => {
        const adj = getNormalizedPacePer100m(pr, todayDist, race.surface);
        if (adj !== null) weighted.push({ p: adj, w: weightsSame[idx] || 0.08 });
      });
      if (weighted.length > 0) {
        const wTot = weighted.reduce((a, b) => a + b.w, 0);
        sameSurfacePaces.set(h.id, weighted.reduce((a, b) => a + b.p * b.w, 0) / wTot);
      }
    }
  });
  const sortedSameSurf = Array.from(sameSurfacePaces.entries()).sort((a, b) => a[1] - b[1]);
  const sameSurfRankMap = new Map<string, number>();
  sortedSameSurf.forEach(([id], idx) => sameSurfRankMap.set(id, idx + 1));
  const fieldBestSameSurfPace = sortedSameSurf.length > 0 ? sortedSameSurf[0][1] : null;
  const fieldBestSameSurfHorse =
    sortedSameSurf.length > 0 ? activeHorses.find((x) => x.id === sortedSameSurf[0][0]) : undefined;
  const fieldBestHorseLabel = fieldBestSameSurfHorse
    ? `#${fieldBestSameSurfHorse.startNumber} ${fieldBestSameSurfHorse.name}`
    : undefined;
  const sameSurfaceTotal = sortedSameSurf.length;

  // Head-to-Head (Ortak Koşu) Matrix between today's runners
  const headToHeadMap = new Map<string, RivalComparisonNote[]>();
  activeHorses.forEach((h) => headToHeadMap.set(h.id, []));
  for (let i = 0; i < activeHorses.length; i++) {
    const hA = activeHorses[i];
    const pastA = filterPastRacesBeforeRace(hA.pastRaces || [], targetDateYmd, race.code);
    if (pastA.length === 0) continue;
    const effWA = hA.weight - (hA.apprenticeAllowance || 0);

    for (let j = i + 1; j < activeHorses.length; j++) {
      const hB = activeHorses[j];
      const pastB = filterPastRacesBeforeRace(hB.pastRaces || [], targetDateYmd, race.code);
      if (pastB.length === 0) continue;
      const effWB = hB.weight - (hB.apprenticeAllowance || 0);

      for (const prA of pastA.slice(0, 12)) {
        // Strict V4 rule: Head-to-Head requires verified common TJK `raceCode`!
        if (!prA.raceCode || !prA.date || prA.position <= 0) continue;
        const matchB = pastB.find(
          (prB) => prB.raceCode && prB.raceCode === prA.raceCode && prB.position > 0
        );
        if (!matchB) continue;

        let deltaAB: number | null = null;
        if (prA.timeSeconds && matchB.timeSeconds) {
          deltaAB = Number((prA.timeSeconds - matchB.timeSeconds).toFixed(2));
        } else if (
          prA.secondsBehindWinner !== null &&
          prA.secondsBehindWinner !== undefined &&
          matchB.secondsBehindWinner !== null &&
          matchB.secondsBehindWinner !== undefined
        ) {
          deltaAB = Number((prA.secondsBehindWinner - matchB.secondsBehindWinner).toFixed(2));
        }

        const pastDiffA = (prA.weight || effWA) - (matchB.weight || effWB);
        const todayDiffA = effWA - effWB;
        const swingForA = Number((pastDiffA - todayDiffA).toFixed(1));

        headToHeadMap.get(hA.id)!.push({
          rivalStartNumber: hB.startNumber,
          rivalName: hB.name,
          meetingDate: prA.date,
          city: prA.city,
          distance: prA.distance,
          surface: prA.surface,
          horsePos: prA.position,
          rivalPos: matchB.position,
          horseTime: prA.time || undefined,
          rivalTime: matchB.time || undefined,
          horseWeight: Number(effWA.toFixed(1)),
          rivalWeight: Number(effWB.toFixed(1)),
          horseWonDuel: prA.position < matchB.position,
          deltaSec: deltaAB,
          weightSwingKg: swingForA,
          raceCode: prA.raceCode,
        });

        headToHeadMap.get(hB.id)!.push({
          rivalStartNumber: hA.startNumber,
          rivalName: hA.name,
          meetingDate: prA.date,
          city: prA.city,
          distance: prA.distance,
          surface: prA.surface,
          horsePos: matchB.position,
          rivalPos: prA.position,
          horseTime: matchB.time || undefined,
          rivalTime: prA.time || undefined,
          horseWeight: Number(effWB.toFixed(1)),
          rivalWeight: Number(effWA.toFixed(1)),
          horseWonDuel: matchB.position < prA.position,
          deltaSec: deltaAB !== null ? Number((-deltaAB).toFixed(2)) : null,
          weightSwingKg: Number((-swingForA).toFixed(1)),
          raceCode: prA.raceCode,
        });
        break; // Keep most recent verified meeting per rival pair
      }
    }
  }

  const scoredHorses = race.horses.map((horse, hIdx): Horse => {
    const runningStyle = styleMap.get(horse.id) || inferFallbackRunningStyle(horse);
    const horseIntel = intel.byHorseId.get(horse.id);

    if (horse.scratched) {
      return {
        ...horse,
        predictionScore: 0,
        scoreBreakdown: {
          total: 0,
          isHistoryEnriched: false,
          confidence: 'Ön Analiz',
          runningStyle,
          estimatedPacePer100m: null,
          impliedWinProbPct: 0,
          winProbPct: 0,
          fundamentalWinProbPct: 0,
          top3ProbPct: 0,
          modelVsMarketEdgePct: 0,
          dataQualityScore: 0,
          dataQualityGrade: 'E',
          insights: ['Bu safkan koşudan çıkarılmıştır (KOŞMAZ).'],
          factors: [{ label: 'Durum', score: 0, max: 100, note: 'KOŞMAZ' }],
        },
      };
    }

    const insights: string[] = [];
    const pastRaces = filterPastRacesBeforeRace(horse.pastRaces || [], targetDateYmd, race.code);
    const hasHistory = pastRaces.length > 0;
    const postMonthState = evaluatePostMonthLayoffState(horse, targetDateYmd, race.code);
    const raceCalendar = evaluateRaceCalendarProfile(horse, targetDateYmd, race.code);
    const preRaceGallopFilter = filterPreRaceGallops(horse, targetDateYmd, 24);
    const hasGallops = preRaceGallopFilter.hasPreRaceWork;
    const son6Entries = parseSon6Entries(horse.lastSix);
    const hasRacedBefore = hasHistory || son6Entries.length > 0;
    const effectiveWeight = horse.weight - (horse.apprenticeAllowance || 0);
    const exactTodayGap =
      targetDateYmd && hasHistory
        ? calendarDaysBetween(targetDateYmd, pastRaces[0].date || pastRaces[0].dateTimestamp)
        : null;
    const kgs =
      exactTodayGap !== null && exactTodayGap >= 0 ? exactTodayGap : horse.daysSinceLastRace || 0;
    const galopEval = evaluateGallops(horse, hippodromeCity, targetDateYmd);
    const workJockeyEval = evaluateWorkJockeyGallopSignal(horse, targetDateYmd);

    // ------------------------------------------------------------------
    // 1. VIG-REMOVED IMPLIED PROBABILITY, AGF1/AGF2 STEAM & CHALK RISK
    // ------------------------------------------------------------------
    const rawAgf = Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
    const normAgfProb = sumAgf > 0 ? (rawAgf / sumAgf) * 100 : 0;
    const rawGnyP = horse.ganyan > 1 ? 1 / horse.ganyan : 0;
    const vigRemovedGnyProb = sumGanyanImplied > 0 ? (rawGnyP / sumGanyanImplied) * 100 : 0;

    const hasAgf2Steam =
      horse.agfPercentage > 0 &&
      horse.agf2Percentage > horse.agfPercentage * 1.10 &&
      horse.agf2Percentage - horse.agfPercentage >= 0.7;

    const hasSmartMoneyEdge =
      hasAgf2Steam ||
      (sumAgf === 0 && normAgfProb > 0 && vigRemovedGnyProb > normAgfProb * 1.15);

    // Live Ganyan drops rapidly once racing starts — anchor strictly on AGF whenever AGF exists
    const impliedProbPct =
      sumAgf > 0
        ? normAgfProb
        : vigRemovedGnyProb || 100 / activeHorses.length;

    const winsInSon6 = son6Entries.filter((e) => e.pos === 1).length;
    const top2InSon6 = son6Entries.filter((e) => e.pos >= 1 && e.pos <= 2).length;
    const sameSurfTop3Count = son6Entries.filter(
      (e) => e.surfaceCode === targetSurfaceCode && e.pos >= 1 && e.pos <= 3
    ).length;

    const trajectory = computeFormTrajectoryProfile(horse, targetDateYmd);

    // Detect "Şişmiş Favori" (Vulnerable Heavy Chalk Favorite)
    let chalkRiskFlags = 0;
    if (horse.agfRank === 1 || rawAgf >= 24) {
      if (effectiveWeight >= 59.5 && effectiveWeight >= avgWeight + 2.5 && (isHandicapRace || todayDist >= 1500)) {
        chalkRiskFlags++;
      }
      if (son6Entries.length >= 5 && winsInSon6 === 0) {
        chalkRiskFlags++;
      }
      if (frontRunnerCount >= 3 && runningStyle === 'Kaçak') {
        chalkRiskFlags++;
      }
      if (kgs >= 50 && (!hasGallops || galopEval.ratio < 0.70)) {
        chalkRiskFlags++;
      }
      if (trajectory.score <= -0.35) {
        chalkRiskFlags++;
      }
      const lastEntry = son6Entries[son6Entries.length - 1];
      if (
        lastEntry &&
        lastEntry.surfaceCode &&
        lastEntry.surfaceCode !== targetSurfaceCode &&
        sameSurfTop3Count === 0
      ) {
        chalkRiskFlags++;
      }
    }

    const agfTrend = horseIntel?.agfTrend ?? computeHistoricalAgfTrend(horse, race, sumAgf > 0);

    let agfRatio = 0.24;
    if (rawAgf > 0 || (sumAgf === 0 && vigRemovedGnyProb > 0)) {
      // Softened concave power curve (0.62) so chalk doesn't mathematically suffocate %6-%15 value runners
      agfRatio = Math.min(1, Math.pow(impliedProbPct / 54, 0.62));
      if (horse.agfRank === 1 && chalkRiskFlags === 0) agfRatio = Math.min(1, agfRatio + 0.03);
      else if ((horse.agfRank === 2 || horse.agfRank === 3) && chalkRiskFlags === 0) {
        agfRatio = Math.min(1, agfRatio + 0.02);
      }
      if (chalkRiskFlags >= 2) {
        const damp = Math.min(0.14, chalkRiskFlags * 0.055);
        agfRatio = Math.max(0.18, agfRatio - damp);
        insights.push(
          `Riskli/şişmiş favori sinyali (${chalkRiskFlags} kırılganlık: ağır siklet, tempo baskısı veya form açığı)`
        );
      }
      if (hasSmartMoneyEdge) {
        agfRatio = Math.min(1, agfRatio + 0.09);
        insights.push(
          `2. AGF havuzunda yükselen destek (%${horse.agfPercentage.toFixed(1)} → %${horse.agf2Percentage.toFixed(1)})`
        );
      }
      if (agfTrend.scoreContribution !== 0) {
        agfRatio = Math.max(
          0.1,
          Math.min(1, agfRatio + agfTrend.scoreContribution * 0.036)
        );
      }
    }
    if (agfTrend.isValueRebound || agfTrend.isConfirmedRise || agfTrend.isOverhypedRise) {
      insights.push(agfTrend.rationale);
    }
    const agfScore = Number((agfRatio * wAgf).toFixed(1));
    if (horse.agfRank > 0 && horse.agfRank <= 2) {
      insights.push(`AGF ${horse.agfRank}. sıradaki güçlü piyasa adayı (%${rawAgf.toFixed(1)})`);
    }

    // ------------------------------------------------------------------
    // 2. SURFACE-AWARE KOŞU GÖRMÜŞLÜK, SON 6 KAPASİTE & YAKIN BİTİRİŞ
    // ------------------------------------------------------------------
    const recencyWeights = [0.64, 0.80, 0.98, 1.20, 1.44, 1.68];
    let formRaw = 0;
    let formWeightSum = 0;
    const offset = Math.max(0, 6 - son6Entries.length);

    son6Entries.forEach((entry, i) => {
      const baseW = recencyWeights[offset + i] || 1;
      const isSameSurface = Boolean(entry.surfaceCode && entry.surfaceCode === targetSurfaceCode);
      const isOffSurfaceMiss = Boolean(
        entry.surfaceCode && entry.surfaceCode !== targetSurfaceCode && entry.pos >= 6
      );
      const isPostLayoffComebackRust =
        postMonthState.stepIndexAfterMonthBreak >= 1 &&
        i === son6Entries.length - 1 - postMonthState.runsAfterMonthBreak + 1 &&
        entry.pos >= 6;
      // Weight same-surface races 1.48x, discount off-surface bad runs AND rusty post-break 1st race back
      const effectiveW = isPostLayoffComebackRust
        ? baseW * 0.28
        : isSameSurface
          ? baseW * 1.48
          : isOffSurfaceMiss
            ? baseW * 0.42
            : baseW;

      let posVal = 0;
      if (entry.pos === 1) posVal = 10;
      else if (entry.pos === 2) posVal = 8.2;
      else if (entry.pos === 3) posVal = 6.4;
      else if (entry.pos === 4) posVal = 4.6;
      else if (entry.pos === 5) posVal = 2.6;
      else if (entry.pos === 6) posVal = 1.4;
      else if (entry.pos >= 7 && entry.pos <= 9) posVal = 0.5;
      formRaw += posVal * effectiveW;
      formWeightSum += 10 * effectiveW;
    });

    let formRatio = formWeightSum > 0 ? Math.min(1, formRaw / formWeightSum) * 0.62 : 0.28;
    formRatio += (horse.son20 > 0 ? Math.min(1, horse.son20 / 21) : 0.25) * 0.16;
    if ((postMonthState.layoffCycleStrength || 0) >= 0.72) {
      formRatio = Math.min(1, formRatio + Math.min(0.18, (postMonthState.layoffCycleStrength || 0) * 0.10));
    }

    const last3Son6 = son6Entries.slice(-3);
    const winsInLast3 = last3Son6.filter((e) => e.pos === 1).length;
    const top2InLast3 = last3Son6.filter((e) => e.pos >= 1 && e.pos <= 2).length;
    const top2RateInSon6 = son6Entries.length > 0 ? top2InSon6 / son6Entries.length : 0;
    const hasRecentPeakBurst = winsInSon6 >= 2 || winsInLast3 >= 1 || top2RateInSon6 >= 0.45;
    const isSurfaceRebound = isSon6SurfaceSwitchRebound(son6Entries, targetSurfaceCode);

    if (winsInSon6 >= 2) {
      formRatio = Math.min(1, formRatio + 0.14);
      insights.push(`Son 6 koşusunda ${winsInSon6} birincilikle kanıtlı kazanma karakteri`);
    } else if (winsInLast3 >= 1 || top2RateInSon6 >= 0.5) {
      formRatio = Math.min(1, formRatio + 0.10);
    } else if (winsInSon6 === 1) {
      formRatio = Math.min(1, formRatio + 0.06);
    }

    if (isSurfaceRebound) {
      formRatio = Math.min(1, formRatio + 0.08);
      insights.push(`Bugünkü ${targetSurfaceNorm} pistte başarılı dereceli — pist dönüşü sürpriz potansiyeli`);
    }

    // Form trend slope across last 3 starts
    if (son6Entries.length >= 3) {
      const pOld = son6Entries[son6Entries.length - 3].pos || 8;
      const pNew = son6Entries[son6Entries.length - 1].pos || 8;
      if (pNew > 0 && pOld > pNew + 1) {
        formRatio = Math.min(1, formRatio + 0.06);
      }
    }

    const last3 = pastRaces.slice(0, 3);
    const closePlacements = last3.filter((r) => r.position >= 2 && r.position <= 4).length;
    const closeMarginStarts = last3.filter(
      (r) =>
        r.position >= 2 &&
        r.position <= 5 &&
        ((r.secondsBehindWinner !== null && r.secondsBehindWinner !== undefined && r.secondsBehindWinner <= 0.65) ||
          Boolean(r.margin && /burun|baş|boyun|1\/2|0,5|1 boy|1,5/i.test(r.margin)))
    );
    const lateBreakRecoveries = last3.filter(
      (r) =>
        Boolean(r.lateBreak && r.lateBreak.trim().length > 0) &&
        (r.position <= 5 || (r.secondsBehindWinner !== null && r.secondsBehindWinner !== undefined && r.secondsBehindWinner <= 1.25))
    );
    const lateBreakFailures = last3.filter(
      (r) =>
        Boolean(r.lateBreak && r.lateBreak.trim().length > 0) &&
        r.position > 5 &&
        (r.secondsBehindWinner === null || r.secondsBehindWinner === undefined || r.secondsBehindWinner > 1.25)
    ).length;
    const recentSecond = last3[0]?.position === 2 || son6Entries[son6Entries.length - 1]?.pos === 2;
    const horsePace = horsePaces.get(horse.id) ?? null;

    if (hasRacedBefore && closePlacements >= 2) {
      formRatio = Math.min(1, formRatio + 0.14);
      insights.push('Koşu görmüş ve son yarışlarında ilk 4 içinde yakın bitiriş — kazanma şansı yüksek');
    } else if (recentSecond || (horsePace !== null && horsePace <= fieldMeanPace && last3[0]?.position <= 4)) {
      formRatio = Math.min(1, formRatio + 0.10);
      insights.push('Son koşusunda yakın farkla tabelada — kazanmaya çok yakın');
    } else if (!hasRacedBefore) {
      if (horse.son20 >= 16 || hasAgf2Steam) {
        formRatio = Math.max(formRatio, 0.48);
        insights.push(`İlk kez start alacak ancak SON20=${horse.son20} hazırlık puanı yüksek`);
      } else if (!isMaidenRace) {
        formRatio = Math.max(0.18, formRatio - 0.08);
      }
    }

    const hiddenCloseEfforts = last3.filter((r) => {
      if (r.position < 5) return false;
      const sbw = r.secondsBehindWinner;
      if (sbw === null || sbw === undefined || !Number.isFinite(sbw)) return false;
      const pastTier = inferRaceClassTier(`${r.raceClass} ${r.group}`);
      const tougherClass = pastTier >= todayClassTier + 1.0 || (avgHp > 0 && (r.fieldAvgHp || 0) >= avgHp + 6);
      return sbw <= 1.15 || (tougherClass && sbw <= 1.40);
    });

    if (closeMarginStarts.length > 0) {
      const bestMarginRace = closeMarginStarts[0];
      const bonus = bestMarginRace.position >= 4 ? 0.13 : 0.08;
      formRatio = Math.min(1, formRatio + bonus);
      if (
        bestMarginRace.secondsBehindWinner !== null &&
        bestMarginRace.secondsBehindWinner !== undefined &&
        bestMarginRace.secondsBehindWinner > 0.02
      ) {
        insights.push(
          `Son startlarında kazananın sadece ${bestMarginRace.secondsBehindWinner.toFixed(2)} sn gerisinde bitirdi (${bestMarginRace.margin || `${bestMarginRace.position}.`})`
        );
      } else if (bestMarginRace.margin) {
        insights.push(
          `Son startlarında kazananla çok yakın farkla (${bestMarginRace.margin}) ${bestMarginRace.position}. bitirdi`
        );
      }
    } else if (hiddenCloseEfforts.length > 0) {
      const hidden = hiddenCloseEfforts[0];
      formRatio = Math.min(1, formRatio + 0.09);
      insights.push(
        `Kâğıtta ${hidden.position}. görünse de kazananın sadece ${hidden.secondsBehindWinner?.toFixed(2)} sn gerisinde gizli form sergiledi`
      );
    }

    if (lateBreakRecoveries.length > 0) {
      const lbRace = lateBreakRecoveries[0];
      formRatio = Math.min(1, formRatio + 0.10);
      insights.push(
        `Startta ${lbRace.lateBreak} geç çıkış yapmasına rağmen yakın bitirdi (şanssız koşu telafisi)`
      );
    } else if (lateBreakFailures >= 2) {
      formRatio = Math.max(0.12, formRatio - 0.06);
      insights.push('Son startlarda tekrarlayan geç çıkış riski dikkat çekiyor');
    }

    // Apply H2H (Ortak Koşu / Aralarındaki Koşular) rival comparison signal
    const h2hNotes = (headToHeadMap.get(horse.id) || []).slice(0, 6);
    let h2hWins = 0;
    let h2hLosses = 0;
    let h2hTies = 0;
    if (h2hNotes.length > 0) {
      let h2hNet = 0;
      h2hNotes.forEach((m) => {
        if (m.horsePos < m.rivalPos) {
          h2hWins++;
          h2hNet += m.deltaSec !== null && m.deltaSec <= -0.35 ? 0.044 : 0.028;
        } else if (m.horsePos > m.rivalPos) {
          h2hLosses++;
          h2hNet -= 0.022;
        } else {
          h2hTies++;
        }
        if (m.weightSwingKg >= 2.0) h2hNet += 0.016;
      });
      formRatio = Math.max(0.12, Math.min(1, formRatio + Math.max(-0.08, Math.min(0.11, h2hNet))));
      if (h2hWins >= 2 && h2hWins > h2hLosses) {
        insights.push(
          `Ortak koşularda bugünkü rakiplerine ${h2hWins}-${h2hLosses} üstünlük kurdu`
        );
      }
    }
    const h2hSummary =
      h2hNotes.length > 0
        ? {
            wins: h2hWins,
            losses: h2hLosses,
            ties: h2hTies,
            label: `${h2hWins}G · ${h2hLosses}M${h2hTies > 0 ? ` · ${h2hTies}B` : ''}`,
          }
        : undefined;

    // 20-race multi-start trajectory adjustment (reward rising form, penalize sustained fading)
    if (trajectory.score >= 0.2) {
      formRatio = Math.min(1, formRatio + trajectory.score * 0.11);
      if (trajectory.label === 'Güçlü Yükseliş' && trajectory.analyzedCount >= 3) {
        insights.push(
          `Son ${trajectory.analyzedCount} koşu trendi: Güçlü yükseliş ivmesi${
            trajectory.recentAvgPos && trajectory.baselineAvgPos
              ? ` (Ort. ${trajectory.baselineAvgPos}. → ${trajectory.recentAvgPos}.)`
              : ''
          }`
        );
      }
    } else if (trajectory.score <= -0.22) {
      formRatio = Math.max(0.1, formRatio + trajectory.score * 0.09);
      if (trajectory.label === 'Belirgin Gerileme') {
        insights.push(
          `Son ${trajectory.analyzedCount} koşuda belirgin form gerilemesi dikkat çekiyor`
        );
      }
    }

    const formScore = Number((Math.min(1, formRatio) * wForm).toFixed(1));

    // ------------------------------------------------------------------
    // 3. AT DİNLENMİŞ Mİ, 45+ GÜN ARA SONRASI 2./3. KOŞU, DİNÇLİK & İDMAN
    // ------------------------------------------------------------------
    let layoffRatio = 0.50;
    let layoffNote = `KGS: ${kgs || '-'} gün`;
    let restCycleLabel = 'Standart Aralık';
    let isLayoffTarget = false;
    let isRestedPrepPeak = false;
    const isFreshRestWindow = kgs >= 18 && kgs <= 42;
    const isQuickBackup = kgs >= 5 && kgs <= 11;
    const lastSon6Pos = son6Entries[son6Entries.length - 1]?.pos || 0;
    const prevSon6Pos = son6Entries.length >= 2 ? son6Entries[son6Entries.length - 2]?.pos || 0 : 0;
    const isStepForwardFromLast = prevSon6Pos >= 5 && lastSon6Pos >= 1 && lastSon6Pos <= 4;

    const gallopsSinceLastRace = preRaceGallopFilter.preRaceGallops;
    const hasPostBreakSharpGallop =
      gallopsSinceLastRace.length >= 1 && (galopEval.ratio >= 0.70 || workJockeyEval.matched);

    // Scan entire chronological history for 30+ / 45+ / 60+ day breaks & progressive starts back
    let pastBreakCount = 0;
    let pastBreakImprovedCount = 0;
    let recentLongBreakDays = 0;
    let racesSinceLongBreak = 0;

    if (pastRaces.length >= 2) {
      const gap1 = calendarDaysBetween(
        pastRaces[0].date || pastRaces[0].dateTimestamp,
        pastRaces[1].date || pastRaces[1].dateTimestamp
      ) ?? 0;
      const gap2 =
        pastRaces.length >= 3
          ? calendarDaysBetween(
              pastRaces[1].date || pastRaces[1].dateTimestamp,
              pastRaces[2].date || pastRaces[2].dateTimestamp
            ) ?? 0
          : 0;

      for (let gi = 0; gi < pastRaces.length - 1; gi++) {
        const gDays =
          calendarDaysBetween(
            pastRaces[gi].date || pastRaces[gi].dateTimestamp,
            pastRaces[gi + 1].date || pastRaces[gi + 1].dateTimestamp
          ) ?? 0;
        if (gDays >= 30) {
          if (recentLongBreakDays === 0) {
            recentLongBreakDays = gDays;
            racesSinceLongBreak = gi + 1;
          }
          if (gi >= 1) {
            pastBreakCount++;
            if (
              pastRaces[gi - 1].position > 0 &&
              pastRaces[gi].position > 0 &&
              pastRaces[gi - 1].position < pastRaces[gi].position
            ) {
              pastBreakImprovedCount++;
            }
          }
        }
      }

      const prepImproved =
        pastRaces[0].position <= 5 ||
        pastRaces[0].position < pastRaces[1].position ||
        (pastRaces[0].secondsBehindWinner !== null &&
          pastRaces[0].secondsBehindWinner !== undefined &&
          pastRaces[0].secondsBehindWinner <= 1.85);

      if (postMonthState.isDinclikSpecialist) {
        layoffRatio = hasPostBreakSharpGallop ? 0.99 : 0.94;
        isLayoffTarget = true;
        isRestedPrepPeak = true;
        restCycleLabel = postMonthState.label;
        layoffNote = `${kgs}g ara dönüşü · kariyerde ${
          (postMonthState.historicalDinclikWins45 || 0) >= 1
            ? `${postMonthState.historicalDinclikWins45} dinçlik galibiyeti`
            : `${postMonthState.historicalDinclikTop2_45 || 1} dinçlik tabelası`
        }`;
        insights.push(
          `${kgs} günlük aradan dönüşte geçmiş kariyerinde dinçlik yarışı kazanma/plase başarısı kanıtlı`
        );
      } else if (postMonthState.stepIndexAfterMonthBreak >= 1 && kgs >= 5 && kgs <= 38) {
        // 45+ / 30+ day post-layoff progressive peak across 2nd / 3rd start back (or peak winner 4th)
        const stepBoost =
          postMonthState.stepIndexAfterMonthBreak === 1
            ? postMonthStep1 * 0.22
            : postMonthState.stepIndexAfterMonthBreak === 2
              ? postMonthStep2 * 0.30
              : postMonthStep3 * 0.28;
        const winBonus = postMonthState.wonAfterMonthBreak
          ? postMonthWinBoost * 0.35
          : postMonthState.hadTop5OrCloseAfterBreak
            ? postMonthWinBoost * 0.14
            : postMonthState.progressiveImprovementAfterBreak
              ? postMonthWinBoost * 0.08
              : 0;
        const cycleStrengthBonus = (postMonthState.layoffCycleStrength || 0) * 0.035;
        const basePostBreak =
          postMonthState.is45PlusLayoff || recentLongBreakDays >= 45
            ? hasPostBreakSharpGallop || prepImproved
              ? 0.80
              : 0.76
            : prepImproved || hasPostBreakSharpGallop
              ? 0.78
              : 0.73;
        layoffRatio = Math.min(1, basePostBreak + stepBoost + winBonus + cycleStrengthBonus);
        isLayoffTarget = true;
        isRestedPrepPeak = true;
        restCycleLabel = postMonthState.label;
        layoffNote = `${postMonthState.layoffDays}g ara sonrası ${postMonthState.runsAfterMonthBreak + 1}. koşu${
          postMonthState.wonAfterMonthBreak
            ? ' (kazandı)'
            : postMonthState.hadTop5OrCloseAfterBreak
              ? ' (İlk-4/5 · yakın bitiriş)'
              : ' (koşu gördü)'
        }`;
        insights.push(
          postMonthState.wonAfterMonthBreak
            ? `${postMonthState.layoffDays}g ara sonrası yarış kazanarak form zirvesini kanıtladı — kademeli yükseliş sürüyor`
            : postMonthState.is45PlusLayoff &&
                (postMonthState.stepIndexAfterMonthBreak === 1 || postMonthState.stepIndexAfterMonthBreak === 2)
              ? `${postMonthState.layoffDays}g ara sonrası koşu gördü; şimdi en tehlikeli ${postMonthState.runsAfterMonthBreak + 1}. yarış penceresinde`
              : postMonthState.inFirstThreePostBreak && postMonthState.hadTop5OrCloseAfterBreak
                ? `${postMonthState.layoffDays}g uzun ara sonrası ilk ${postMonthState.runsAfterMonthBreak + 1} koşu penceresinde İlk-5 / yakın derece ile geldi`
                : `${postMonthState.layoffDays}g (1+ ay) ara sonrası ${postMonthState.runsAfterMonthBreak}. koşusunu tamamladı — nefesini açıp ritim kazanıyor`
        );
      } else if (kgs >= 60 && !postMonthState.isDinclikSpecialist) {
        const hasFailed60 = (postMonthState.failed60PlusReturns ?? 0) > 0;
        layoffRatio = hasFailed60
          ? 0.20
          : hasPostBreakSharpGallop
            ? 0.38
            : hasGallops
              ? 0.28
              : 0.20;
        restCycleLabel = hasFailed60 ? '60+g Riskli Ara (Başarısız)' : '60+g Ara (Dinçlik Yok)';
        layoffNote = hasFailed60
          ? `${kgs}g uzun aradan dönüyor; önceki 60+g ara dönüşünde başarılı olamadı`
          : `${kgs}g aradan dönüyor; geçmişte uzun ara (dinçlik) galibiyeti bulunmuyor`;
      } else if (kgs >= 30) {
        if (hasPostBreakSharpGallop) {
          layoffRatio = 0.86;
          isLayoffTarget = true;
          restCycleLabel = '1+ Ay Ara + İdmanlı';
          layoffNote = `${kgs} günlük ara sonrası güncel idmanla diri dönüyor`;
          insights.push(
            `${kgs} günlük (~${Math.max(1, Math.floor(kgs / 30))} ay) ara döneminde yarış öncesi idmanla diri hazırlandı`
          );
        } else if (hasGallops || hasSmartMoneyEdge) {
          layoffRatio = 0.72;
          restCycleLabel = '1+ Ay Ara Dönüşü';
          layoffNote = `${kgs} günlük aradan dönüyor`;
        } else {
          layoffRatio = 0.46;
          restCycleLabel = '1+ Ay Ara Dönüşü';
          layoffNote = `${kgs} gündür start almadı`;
        }
      } else if (isFreshRestWindow) {
        layoffRatio = hasGallops && galopEval.ratio >= 0.70 ? 0.93 : 0.88;
        restCycleLabel = 'Taze Dinlenmiş';
        layoffNote = `Taze ve dinlenmiş durumda (${kgs}g)`;
        if (isStepForwardFromLast || prepImproved) {
          layoffRatio = Math.min(0.96, layoffRatio + 0.04);
          restCycleLabel = 'Dinlenmiş & Açılmış';
        }
      } else if (isQuickBackup) {
        const strongQuickSignal =
          (lastSon6Pos > 0 && lastSon6Pos <= 4) ||
          closeMarginStarts.length > 0 ||
          horse.son20 >= avgSon20 + 1.5;
        layoffRatio = strongQuickSignal ? 0.81 : 0.50;
        restCycleLabel = strongQuickSignal ? 'Formda Hızlı Dönüş' : 'Sık Koşmuş';
        layoffNote = strongQuickSignal
          ? `Kısa arada (${kgs}g) formunu koruyarak hızlı dönüyor`
          : `Kısa sürede (${kgs}g) yeniden start alıyor`;
        if (strongQuickSignal) {
          insights.push(`${kgs} günlük kısa arada formunu kaybetmeden iddialı dönüyor`);
        }
      } else if (kgs >= 12 && kgs <= 17) {
        layoffRatio = isStepForwardFromLast ? 0.86 : 0.77;
        restCycleLabel = isStepForwardFromLast ? 'Koşu Görerek Açıldı' : 'İdeal Aralık';
        layoffNote = `İdeal koşu aralığı (${kgs}g · önceki ara ${gap1 || '-'}g)`;
      } else if (kgs > 0 && kgs < 5) {
        layoffRatio = 0.42;
        restCycleLabel = 'Çok Sık Koşmuş';
        layoffNote = `Çok sık koşu (${kgs} gün ara)`;
      }
      void gap2;
    } else {
      if (kgs >= 12 && kgs <= 29 && isStepForwardFromLast) {
        layoffRatio = 0.92;
        isRestedPrepPeak = true;
        restCycleLabel = 'Koşu Görerek Açıldı';
        layoffNote = `Son yarışında ${prevSon6Pos}. sıradan ${lastSon6Pos}. sıraya yükselerek formunu açıkça yukarı taşıdı`;
        insights.push(`Son yarışında derecesini geliştirip (${prevSon6Pos}. → ${lastSon6Pos}.) dinç geliyor`);
      } else if (isFreshRestWindow && kgs < 30) {
        layoffRatio = 0.88;
        restCycleLabel = 'Taze Dinlenmiş';
        layoffNote = `Son startının ardından taze ve dinlenmiş durumda (${kgs}g)`;
      } else if (kgs >= 12 && kgs <= 17) {
        layoffRatio = 0.78;
        restCycleLabel = 'İdeal Aralık';
        layoffNote = `Formunu koruduğu dengeli bir koşu aralığıyla geliyor (${kgs}g)`;
      } else if (isQuickBackup) {
        const strongQuick = (lastSon6Pos >= 1 && lastSon6Pos <= 3) || horse.son20 >= avgSon20 + 2;
        layoffRatio = strongQuick ? 0.80 : 0.50;
        restCycleLabel = strongQuick ? 'Formda Hızlı Dönüş' : 'Sık Koşmuş';
        layoffNote = strongQuick ? `Kısa arada (${kgs}g) formunu koruyarak hızlı dönüyor` : `Kısa arayla (${kgs}g) yeniden start alıyor`;
      } else if (kgs >= 60 && postMonthState.isDinclikSpecialist) {
        layoffRatio = hasPostBreakSharpGallop ? 0.96 : 0.90;
        isLayoffTarget = true;
        isRestedPrepPeak = true;
        restCycleLabel = postMonthState.label;
        layoffNote = `${kgs}g ara dönüşü · kariyerde dinçlik galibiyeti kanıtlı`;
      } else if (kgs >= 60) {
        const hasFailed60 = (postMonthState.failed60PlusReturns ?? 0) > 0;
        layoffRatio = hasFailed60 ? 0.20 : hasPostBreakSharpGallop ? 0.38 : hasGallops ? 0.28 : 0.20;
        restCycleLabel = hasFailed60 ? '60+g Riskli Ara (Başarısız)' : '60+g Ara (Dinçlik Yok)';
        layoffNote = `${kgs}g aradan dönüyor; dinçlik yarışı galibiyeti verisi yok`;
      } else if (kgs >= 30) {
        if (hasPostBreakSharpGallop) {
          layoffRatio = 0.85;
          isLayoffTarget = true;
          restCycleLabel = '1+ Ay Ara + İdmanlı';
          layoffNote = `${kgs}g dinlenme arasından keskin idmanlarla diri dönüyor`;
        } else {
          layoffRatio = hasSmartMoneyEdge ? 0.60 : 0.48;
          restCycleLabel = '1+ Ay Ara Dönüşü';
          layoffNote = `${kgs} günlük dinlenme arasından dönüyor`;
        }
      } else if (kgs > 0 && kgs < 5) {
        layoffRatio = 0.44;
        restCycleLabel = 'Çok Sık Koşmuş';
      }
    }

    const gallopPostLayoffScore: ExpertPerspective['gallopPostLayoffScore'] =
      (kgs >= 30 || recentLongBreakDays >= 30) && hasPostBreakSharpGallop
        ? 'Çok Değerli'
        : hasGallops && galopEval.ratio >= 0.70
          ? 'Değerli'
          : hasGallops
            ? 'Standart'
            : 'Eksik';

    if (raceCalendar.consistencyMatchesOptimalGap && !raceCalendar.overworkedRisk) {
      layoffRatio = Math.min(1, layoffRatio + 0.05);
      insights.push(`Koşu takvimi uyumu: ${raceCalendar.summary}`);
    } else if (raceCalendar.overworkedRisk) {
      layoffRatio = Math.max(0.28, layoffRatio - 0.07);
      insights.push(`Sık koşu takvimi (${raceCalendar.startsLast30d} start / 30g) yorgunluk riski taşıyor`);
    }

    const layoffScore = Number((layoffRatio * wLayoff).toFixed(1));

    // ------------------------------------------------------------------
    // 4. BİLİMSEL Z-SCORE HIZ FİGÜRÜ + AYNI PİST HIZ KIYASI + GALOP DEĞERİ
    // ------------------------------------------------------------------
    let pacePart = 0.50;
    let speedZScore = 0;
    let speedNote = horse.bestTime ? `En iyi: ${horse.bestTime}` : 'JSON hız/sınıf tahmini';

    if (horsePace !== null && allPaces.length > 0) {
      speedZScore = (fieldMeanPace - horsePace) / fieldStdPace;
      pacePart = Math.max(0.12, Math.min(1, 0.52 + speedZScore * 0.25));
      speedNote = `${horsePace.toFixed(2)} sn/100m (Grup: ${fieldMeanPace.toFixed(2)})`;
    } else {
      const zSon20 = horse.son20 > 0 ? (horse.son20 - avgSon20) / stdSon20 : -0.25;
      const zHpProxy = horse.handicap > 0 && avgHp > 0 ? (horse.handicap - avgHp) / hpStd : 0;
      const proxyZ = zSon20 * 0.58 + zHpProxy * 0.42;
      speedZScore = Number((proxyZ * 0.65).toFixed(2));
      pacePart = Math.max(0.18, Math.min(0.92, 0.48 + proxyZ * 0.16));
      if (horse.son20 > 0) {
        speedNote = `SON20: ${horse.son20} (Grup: ${Math.round(avgSon20)})`;
      }
    }

    const sameSurfPace = sameSurfacePaces.get(horse.id) ?? null;
    const sameSurfRank = sameSurfRankMap.get(horse.id) ?? null;
    if (sameSurfPace !== null && fieldBestSameSurfPace !== null) {
      const gapVsBest = sameSurfPace - fieldBestSameSurfPace;
      if (gapVsBest <= 0.05) pacePart = Math.min(1, pacePart + 0.05);
      else if (gapVsBest > 0.28) pacePart = Math.max(0.10, pacePart - 0.04);
    }

    const hippoBench = computeHorseHippodromeBenchmarkSummary(horse, race, hippoBenchmarks, {
      lateBreakComp,
      closing100Weight,
      son800Weight,
      hippoCity: hippodromeCity,
    });
    if (hippoBench.sampleCount > 0 && Math.abs(hippoBench.combinedSignal) >= 0.03) {
      const belowStdDeduction =
        hippoBench.avgSpeedDeltaPer100 !== null &&
        hippoBench.avgSpeedDeltaPer100 <= -0.05 &&
        hippoBench.sampleCount >= 2
          ? -0.04
          : 0;
      pacePart = Math.max(
        0.06,
        Math.min(1, pacePart + hippoBench.combinedSignal * hippoBenchWeight * 0.64 + belowStdDeduction)
      );
      if (hippoBench.avgSpeedDeltaPer100 !== null && hippoBench.avgSpeedDeltaPer100 >= 0.045) {
        insights.push(
          `${hippoBench.todayStandard.scopeLabel} standardının +${hippoBench.avgSpeedDeltaPer100.toFixed(2)} sn/100m üzerinde seri derece`
        );
      } else if (
        hippoBench.avgSpeedDeltaPer100 !== null &&
        hippoBench.avgSpeedDeltaPer100 <= -0.05 &&
        hippoBench.sampleCount >= 2
      ) {
        insights.push(
          `${hippoBench.todayStandard.scopeLabel} standardının ${hippoBench.avgSpeedDeltaPer100.toFixed(2)} sn/100m gerisinde kaldı`
        );
      }
    }

    let son800Bonus = 0;
    const recentSon800Parsed = last3
      .map((r) => {
        const s8 = r.raceSon800 || r.son800;
        return s8 ? parseRaceSon800RangeSec(s8) : null;
      })
      .find((p): p is NonNullable<typeof p> => Boolean(p && p.fastSec !== null));
    if (
      recentSon800Parsed &&
      ((hippoBench.avgSon800Delta !== null && hippoBench.avgSon800Delta >= 0.06) ||
        (recentSon800Parsed.fastSec !== null && recentSon800Parsed.fastSec <= 48.8))
    ) {
      son800Bonus = Math.min(0.11, 0.05 + Math.max(0, hippoBench.avgSon800Delta || 0) * 0.25);
      insights.push(
        `Son koşuda S800 temposu (${recentSon800Parsed.fastSec?.toFixed(2)} sn) pist ortalamasının üzerinde`
      );
    } else if (hippoBench.avgSon600Delta !== null && hippoBench.avgSon600Delta >= 0.06) {
      son800Bonus = Math.min(0.09, 0.03 + hippoBench.avgSon600Delta * 0.22);
      insights.push(
        `Son 600m kapanış temposu pist standardının +${hippoBench.avgSon600Delta.toFixed(2)} sn/100m üzerinde`
      );
    } else if (hippoBench.avgSon600Delta !== null && hippoBench.avgSon600Delta <= -0.08 && hippoBench.sampleCount >= 2) {
      son800Bonus = -0.04;
    }
    if (lateBreakRecoveries.length > 0) {
      pacePart = Math.min(1, pacePart + 0.06);
    }

    if (galopEval.insight) insights.push(galopEval.insight);

    // Amplify gallop weight when coming off / recovering from a 30+ day layoff
    const gallopWeightInSpeed = gallopPostLayoffScore === 'Çok Değerli' ? 0.42 : 0.32;
    const speedGalopRatio = hasGallops
      ? Math.max(0.08, Math.min(1, pacePart * (1 - gallopWeightInSpeed) + galopEval.ratio * gallopWeightInSpeed + son800Bonus))
      : Math.max(0.08, Math.min(1, pacePart * 0.92 + 0.04 + son800Bonus));
    const speedScore = Number((Math.min(1, speedGalopRatio) * wSpeed).toFixed(1));
    const hippoBenchmarkNote =
      hippoBench.sampleCount > 0 && hippoBench.avgSpeedDeltaPer100 !== null
        ? `${hippoBench.todayStandard.scopeLabel} · Fark: ${hippoBench.avgSpeedDeltaPer100 >= 0 ? '+' : ''}${hippoBench.avgSpeedDeltaPer100.toFixed(2)} sn/100m${
            hippoBench.avgSon800Delta !== null
              ? ` · S800: ${hippoBench.avgSon800Delta >= 0 ? '+' : ''}${hippoBench.avgSon800Delta.toFixed(2)}`
              : ''
          }${
            hippoBench.avgSon600Delta !== null
              ? ` · S600: ${hippoBench.avgSon600Delta >= 0 ? '+' : ''}${hippoBench.avgSon600Delta.toFixed(2)}`
              : ''
          }`
        : undefined;
    const speedCombinedNote = hasGallops ? `${speedNote} · ${galopEval.note}` : speedNote;

    // ------------------------------------------------------------------
    // 5. HANDİKAP (HP + HP/KG VERİMLİLİĞİ), SINIF DÜŞÜŞÜ, KİLO & ŞEHİR
    // ------------------------------------------------------------------
    const horseHpEff = horse.handicap > 0 ? horse.handicap / Math.max(46, effectiveWeight) : 0;
    let hpPart = 0.50;
    let hasStrongHpEdge = false;

    if (horse.handicap > 0 && avgHp > 0) {
      const rawZHp = (horse.handicap - avgHp) / hpStd;
      // In Handicap races, lower HP is compensated by lighter weight; do not double-penalize <= 54.5kg runners
      const zHp =
        isHandicapRace && effectiveWeight <= 54.5 && rawZHp < 0 ? rawZHp * 0.32 : rawZHp;
      const zEff = (horseHpEff - avgHpEff) / hpEffStd;
      const combinedHpZ = isHandicapRace
        ? zHp * 0.35 + zEff * 0.65
        : isConditionOrStakes
          ? zHp * 0.45 + zEff * 0.55
          : zHp * 0.60 + zEff * 0.40;
      hpPart = Math.max(0.10, Math.min(1, 0.50 + combinedHpZ * 0.30));
      if (combinedHpZ >= 0.68) {
        hasStrongHpEdge = true;
        insights.push(
          `Üstün HP/Kilo verimliliği (HP ${horse.handicap} · ${effectiveWeight.toFixed(1)} kg sikletle gruptan ayrışıyor)`
        );
      }
    }

    // Class Drop vs Class Rise check (Race Tier + Field Avg HP comparison)
    let classDeltaBonus = 0;
    let isClassDrop = false;
    if (pastRaces.length > 0) {
      const recentTier =
        pastRaces
          .slice(0, 2)
          .reduce((acc, r) => acc + inferRaceClassTier(`${r.raceClass} ${r.group}`), 0) /
        Math.min(2, pastRaces.length);
      const classDrop = recentTier - todayClassTier;

      const pastHpFields = pastRaces
        .slice(0, 3)
        .map((r) => r.fieldAvgHp)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const pastFieldAvgHp =
        pastHpFields.length > 0
          ? pastHpFields.reduce((a, b) => a + b, 0) / pastHpFields.length
          : 0;
      const hpDropDelta = avgHp > 0 && pastFieldAvgHp > 0 ? pastFieldAvgHp - avgHp : 0;

      if (classDrop >= 1.2 || hpDropDelta >= 6) {
        isClassDrop = true;
        classDeltaBonus = classDrop >= 2.0 || hpDropDelta >= 12 ? 0.22 : 0.15;
        insights.push(
          hpDropDelta >= 6
            ? `Sert gruptan sınıf düşüşü (önceki grup ort. ${Math.round(pastFieldAvgHp)} HP → bugün ${Math.round(avgHp)} HP)`
            : 'Grup/sınıf düşüşü yapıyor (önceki koşularına göre daha uygun rakipler)'
        );
      }
    }

    // Distance-scaled weight physics (heavier weight penalizes far more in Handicaps & >=1500m)
    const distWeightMult = (todayDist / 1350) * (isHandicapRace ? 0.125 : 0.055);
    const weightDelta = avgWeight - effectiveWeight;
    let weightPart = Math.max(0.08, Math.min(1, 0.50 + weightDelta * distWeightMult));
    if (horse.apprenticeAllowance >= 2 && (isHandicapRace || horse.handicap >= avgHp - 3)) {
      weightPart = Math.min(1, weightPart + 0.07);
    }
    const hasBasicReadinessForLight =
      horse.handicap === 0 ||
      horse.handicap >= avgHp - 18 ||
      hasHistory ||
      hasGallops ||
      horse.son20 >= avgSon20 * 0.85 ||
      /kg|sk|db|k|t/i.test(horse.equipment || '');
    const isLightweightEdge =
      (isHandicapRace &&
        (weightDelta >= 1.8 || (effectiveWeight <= 54.5 && avgWeight >= 55.2)) &&
        hasBasicReadinessForLight) ||
      (!isHandicapRace &&
        weightDelta >= 2.2 &&
        (horse.handicap >= avgHp || winsInSon6 >= 1 || horse.son20 >= avgSon20 + 1.5));
    if (isLightweightEdge) {
      weightPart = Math.min(1, weightPart + (isHandicapRace && effectiveWeight <= 54.0 ? 0.12 : 0.09));
      insights.push(
        `Nitelikli hafif siklet avantajı (${effectiveWeight.toFixed(1)} kg · grup ort. ${avgWeight.toFixed(1)} kg)`
      );
    }
    let hasWeightDrop = false;
    if (pastRaces.length > 0 && pastRaces[0].weight > 0) {
      const weightDrop = pastRaces[0].weight - effectiveWeight;
      if (weightDrop >= 2.5) {
        hasWeightDrop = true;
        weightPart = Math.min(1, weightPart + 0.22);
        insights.push(`Son koşusuna göre ${weightDrop.toFixed(1)} kg siklet avantajı`);
      }
    }
    if (!hasWeightDrop && pastRaces.length > 0) {
      const placedSameSurf = pastRaces.filter(
        (r) => r.surfaceType === targetSurfaceNorm && r.position >= 1 && r.position <= 3 && r.weight > 0
      );
      if (placedSameSurf.length > 0) {
        const bestProvenKg = Math.max(...placedSameSurf.map((r) => r.weight));
        const provenWeightDrop = bestProvenKg - effectiveWeight;
        if (provenWeightDrop >= 2.0) {
          hasWeightDrop = true;
          weightPart = Math.min(1, weightPart + 0.14);
          insights.push(
            `Bu pistte tabela yaptığı siklete (${bestProvenKg} kg) göre ${provenWeightDrop.toFixed(1)} kg daha hafif`
          );
        }
      }
    }

    // City Shipping ("Farklı şehirden gelen at")
    let cityBonus = 0;
    let cityNote = '';
    if (pastRaces.length > 0 && todayCityNorm) {
      const lastCityRaw = pastRaces[0].city;
      const lastCityNorm = normalizeCityName(lastCityRaw);
      if (lastCityNorm && !lastCityNorm.includes(todayCityNorm.slice(0, 4)) && !todayCityNorm.includes(lastCityNorm.slice(0, 4))) {
        const cameFromMajor = MAJOR_HIPPODROMES.some((m) => lastCityNorm.includes(m));
        cityBonus = cameFromMajor ? 0.22 : 0.14;
        cityNote = `${lastCityRaw}'dan geliyor`;
        insights.push(`${lastCityRaw} hipodromundan farklı şehirden geliyor`);
      }
    }

    const hpCityRatio = Math.min(1, hpPart * 0.52 + weightPart * 0.48 + classDeltaBonus + cityBonus);
    const hpCityScore = Number((hpCityRatio * wHpCity).toFixed(1));
    const hpCityNote = [
      horse.handicap > 0 ? `HP ${horse.handicap}` : 'HP -',
      `${effectiveWeight.toFixed(1)}kg`,
      cityNote,
    ]
      .filter(Boolean)
      .join(' · ');

    // ------------------------------------------------------------------
    // 6. PİST, MESAFE, JOKEY, KULVAR & PACE-SENARYO UYUMU
    // ------------------------------------------------------------------
    let synRatio = 0.46;
    let synNote = 'Program verisi uyumu';
    let hasEquipmentSwitch = false;
    let hasPaceAdvantage = false;

    if (hasHistory) {
      let sAcc = 0.20;
      const matchingSurface = pastRaces.filter((r) => r.surfaceType === targetSurfaceNorm);
      const matchingDist = pastRaces.filter((r) => Math.abs(r.distance - todayDist) <= 250);
      const surfStat: SurfaceStat | undefined = horse.surfaceStats?.find((st) => {
        const c = st.category.toUpperCase();
        if (targetSurfaceNorm === 'ÇİM') return c.includes('ÇİM') || c.includes('CIM');
        if (targetSurfaceNorm === 'SENTETİK') return c.includes('SENTETİK');
        return c.includes('KUM');
      });

      if (surfStat && surfStat.starts > 0) {
        sAcc += Math.min(0.38, surfStat.winRate * 0.01 + surfStat.placeRate * 0.004);
      } else if (matchingSurface.length > 0) {
        const surfTop3 = matchingSurface.filter((r) => r.position >= 1 && r.position <= 3).length / matchingSurface.length;
        sAcc += surfTop3 * 0.32;
      }

      if (matchingDist.length > 0) {
        const distTop3 = matchingDist.filter((r) => r.position >= 1 && r.position <= 3).length / matchingDist.length;
        sAcc += distTop3 * 0.22;
      }

      const sameJockeyPast = pastRaces.filter((r) => doesJockeyNameMatch(horse.jockey, r.jockey));
      const jockeyWins = sameJockeyPast.filter((r) => r.position === 1).length;
      const jockeyTop2 = sameJockeyPast.filter((r) => r.position >= 1 && r.position <= 2).length;
      const jockeyTop3 = sameJockeyPast.filter((r) => r.position >= 1 && r.position <= 3).length;
      sAcc += Math.min(0.14, jockeyTop2 * 0.07);
      if (jockeyWins >= 1 || jockeyTop3 >= 2) {
        insights.push(
          `Bugünkü jokeyi ${horse.jockey} ile geçmişte ${jockeyWins} birincilik, ${jockeyTop3} ilk-3 uyumu`
        );
      }

      if (frontRunnerCount === 1 && runningStyle === 'Kaçak') {
        sAcc += 0.11;
        hasPaceAdvantage = true;
        insights.push('Koşudaki tek kaçak safkan — ön tarafta rahatsız edilmeden tempo kurabilir');
      } else if (frontRunnerCount >= 3 && runningStyle === 'Sprinter') {
        sAcc += 0.11;
        hasPaceAdvantage = true;
        insights.push('Önde sert tempo mücadelesi bekleniyor — son düzlükte sprinter stiliyle avantajlı');
      } else if (frontRunnerCount >= 3 && runningStyle === 'Kaçak') {
        sAcc = Math.max(0.1, sAcc - 0.06);
      }

      if (horse.startGate >= 1 && horse.startGate <= 4 && todayDist <= 1500) {
        sAcc += 0.04;
      } else if (horse.startGate >= 12) {
        sAcc = Math.max(0.1, sAcc - 0.04);
      }

      const prevEquip = (pastRaces[0]?.equipment || '').replace(/\s+/g, '');
      const currEquip = (horse.equipment || '').replace(/\s+/g, '');
      if (currEquip && prevEquip && currEquip !== prevEquip) {
        sAcc += 0.06;
        hasEquipmentSwitch = true;
        insights.push(`Takı değişikliği (${prevEquip} → ${currEquip})`);
      }

      synRatio = Math.min(1, sAcc);
      const parts: string[] = [];
      if (surfStat && surfStat.starts > 0) parts.push(`${targetSurfaceNorm} %${Math.round(surfStat.placeRate)} tabela`);
      if (matchingDist.length > 0) parts.push('Mesafe uyumu');
      if (jockeyWins > 0) parts.push(`Jokey uyumu (${jockeyWins}x)`);
      synNote = parts.length > 0 ? parts.join(' · ') : `${pastRaces.length} koşu analiz edildi`;
    } else {
      const sameSurfEntries = son6Entries.filter((e) => e.surfaceCode === targetSurfaceCode);
      const surfMatches = sameSurfEntries.filter((e) => e.pos <= 4).length;
      const surfTop3Pct =
        sameSurfEntries.length > 0
          ? sameSurfEntries.filter((e) => e.pos <= 3).length / sameSurfEntries.length
          : 0.25;

      synRatio = Math.min(0.88, 0.36 + surfTop3Pct * 0.28 + Math.min(3, surfMatches) * 0.07);
      if (isQuickBackup) synRatio = Math.min(1, synRatio + 0.06);
      if (horse.startGate >= 1 && horse.startGate <= 4 && todayDist <= 1500) {
        synRatio = Math.min(1, synRatio + 0.05);
      } else if (horse.startGate >= 12 && todayDist <= 1400) {
        synRatio = Math.max(0.15, synRatio - 0.04);
      }
      if (frontRunnerCount === 1 && runningStyle === 'Kaçak') {
        synRatio = Math.min(1, synRatio + 0.11);
        hasPaceAdvantage = true;
      } else if (frontRunnerCount >= 3 && runningStyle === 'Sprinter') {
        synRatio = Math.min(1, synRatio + 0.11);
        hasPaceAdvantage = true;
      } else if (frontRunnerCount >= 3 && runningStyle === 'Kaçak') {
        synRatio = Math.max(0.15, synRatio - 0.05);
      }
      synNote =
        surfMatches > 0
          ? `Son 6'da ${targetSurfaceNorm} pistte ${surfMatches} ilk-4`
          : isQuickBackup
            ? `Hızlı dönüş (${kgs}g)`
            : 'Ön pist uyumu';
    }
    // Empirical 20-day Trainer / Sire & Open-Meteo Soil Moisture valuation
    const empTrainer = lookupEmpiricalEntityStat(
      options.empiricalPriors?.trainers,
      horse.trainerCode,
      horse.trainer
    );
    const empSire = lookupEmpiricalEntityStat(
      options.empiricalPriors?.sires,
      horse.sireCode,
      horse.father
    );
    if (empTrainer && empTrainer.starts >= 3) {
      if (empTrainer.shrunkTop3EdgePct >= 6) {
        synRatio = Math.min(1, synRatio + 0.06);
        insights.push(
          `Antrenör (${horse.trainer}) son 20 günde %${empTrainer.top3RatePct.toFixed(0)} tabela başarısıyla formda`
        );
      } else if (empTrainer.shrunkTop3EdgePct <= -6) {
        synRatio = Math.max(0.12, synRatio - 0.04);
      }
    }
    if (empSire && empSire.starts >= 4 && empSire.shrunkTop3EdgePct >= 6) {
      synRatio = Math.min(1, synRatio + 0.04);
    }
    if (
      options.hourlyWeather &&
      typeof options.hourlyWeather.soilMoisture0to7cm === 'number' &&
      options.hourlyWeather.soilMoisture0to7cm >= 0.30 &&
      targetSurfaceNorm !== 'SENTETİK'
    ) {
      const soilPct = Math.round(options.hourlyWeather.soilMoisture0to7cm * 100);
      const wetSuccess = pastRaces.some(
        (r) =>
          r.position <= 3 &&
          /nemli|ağır|yumuşak|ıslak|sulu/i.test(`${r.trackCondition || ''} ${r.surface || ''}`)
      );
      if (wetSuccess) {
        synRatio = Math.min(1, synRatio + 0.05);
        insights.push(`Yüksek zemin neminde (%${soilPct}) ağır/nemli pist başarısı kanıtlı`);
      }
    }

    const synergyScore = Number((synRatio * wSynergy).toFixed(1));

    // ------------------------------------------------------------------
    // 7. GELİŞMİŞ SÜRPRİZ AT TESPİT SİSTEMİ (JSON + HTML Hidden Value)
    // ------------------------------------------------------------------
    const isMarketUndervalued =
      (horse.agfRank >= 4 && rawAgf < 16) ||
      (rawAgf > 0 && rawAgf < 14) ||
      (rawAgf === 0 && horse.ganyan >= 5.5) ||
      (rawAgf === 0 && horse.ganyan === 0 && (horse.son20 >= 15 || isLightweightEdge || isSurfaceRebound));

    const surpriseSignals: string[] = [];
    let surprisePts = 0;

    if (isClassDrop) {
      surprisePts += 22;
      surpriseSignals.push('Üst gruptan sınıf düşüşü');
    }
    if (hasStrongHpEdge) {
      surprisePts += 21;
      surpriseSignals.push('Grupta belirgin HP/kilo üstünlüğü');
    }
    if (isLightweightEdge) {
      surprisePts += 20;
      surpriseSignals.push(`Hafif siklet avantajı (${effectiveWeight.toFixed(1)} kg)`);
    }
    if (isSurfaceRebound) {
      surprisePts += 20;
      surpriseSignals.push(`${targetSurfaceNorm} pist dönüşü / uzmanlığı`);
    }
    if (postMonthState.isDinclikSpecialist) {
      surprisePts += 24;
      surpriseSignals.push('Dinçlik yarışı uzmanı');
    }
    if (
      postMonthState.is45PlusLayoff &&
      (postMonthState.cyclePatternTag === 'POST_45_2ND' ||
        postMonthState.cyclePatternTag === 'POST_45_3RD' ||
        postMonthState.cyclePatternTag === 'POST_45_PEAK_WINNER')
    ) {
      surprisePts += 24;
      surpriseSignals.push(
        postMonthState.wonAfterMonthBreak
          ? '45+g ara sonrası kazandı'
          : '45+g ara sonrası 2./3. koşu zirvesi'
      );
    }
    if (workJockeyEval.matched) {
      surprisePts += workJockeyEval.latestWorkMatched ? 20 : 14;
      surpriseSignals.push('İdman jokeyi yarışa da biniyor');
    } else if (hasGallops) {
      surprisePts += 12;
      surpriseSignals.push('Yarış öncesi idmanlı');
    }
    if (isLayoffTarget || isRestedPrepPeak) {
      surprisePts += isRestedPrepPeak ? 22 : 18;
      surpriseSignals.push(isRestedPrepPeak ? 'Dinlendi + koşu gördü' : 'Ara sonrası hedef hazırlık');
    }
    if (isFreshRestWindow && !isRestedPrepPeak && (horse.son20 >= avgSon20 || winsInSon6 >= 1)) {
      surprisePts += 14;
      surpriseSignals.push(`Taze dinlenmiş (${kgs}g)`);
    }
    if (isQuickBackup && ((lastSon6Pos >= 1 && lastSon6Pos <= 4) || horse.son20 >= avgSon20 + 1.5)) {
      surprisePts += 15;
      surpriseSignals.push(`${kgs}g ara ile formda hızlı dönüş`);
    }
    if (hasGallops && workJockeyEval.matched) {
      surprisePts += 18;
    }
    if (postMonthState.inFirstThreePostBreak && postMonthState.hadTop5OrCloseAfterBreak) {
      surprisePts += hasGallops && galopEval.ratio >= 0.66 ? 20 : 14;
      surpriseSignals.push('Uzun ara sonrası ilk 3 koşuda İlk-5 / yakın derece');
    }
    if (closeMarginStarts.length > 0) {
      surprisePts += 18;
      surpriseSignals.push('Son koşuda kazananla çok yakın fark');
    }
    if (hasRecentPeakBurst) {
      surprisePts += 18;
      surpriseSignals.push('Son startlarda 1./2. zirve form');
    }
    if (hasSmartMoneyEdge) {
      surprisePts += 18;
      surpriseSignals.push(hasAgf2Steam ? '2. AGF havuzunda gizli artış' : 'Ganyan piyasası AGF’den güçlü');
    }
    if (agfTrend.isValueRebound) {
      surprisePts += 19;
      surpriseSignals.unshift('Eski yüksek AGF → bugün değer fırsatı');
    } else if (agfTrend.isConfirmedRise && isMarketUndervalued) {
      surprisePts += 14;
      surpriseSignals.push('Önceki koşulara göre yükselen AGF yönü');
    }
    if (horse.son20 >= 16 && rawAgf < 13) {
      surprisePts += 15;
      surpriseSignals.push(`Düşük AGF’de yüksek SON20 (${horse.son20})`);
    }
    if (lateBreakRecoveries.length > 0) {
      surprisePts += 15;
      surpriseSignals.push('Geç çıkışa rağmen etkili bitiriş');
    }
    if (hasWeightDrop) {
      surprisePts += 15;
      surpriseSignals.push('Belirgin kilo düşüşü');
    }
    if (cityBonus >= 0.14) {
      surprisePts += 14;
      surpriseSignals.push('Güçlü şehirden misafir geliyor');
    }
    if (speedZScore >= 0.45) {
      surprisePts += 16;
      surpriseSignals.push('Grup ortalamasının üzerinde derece');
    }
    if (hasEquipmentSwitch) {
      surprisePts += 10;
      surpriseSignals.push('Takı değişikliği hamlesi');
    }
    if (hasPaceAdvantage) {
      surprisePts += 12;
      surpriseSignals.push('Yarış temposu lehine');
    }
    if (trajectory.score >= 0.34) {
      surprisePts += 16;
      surpriseSignals.push(`Son ${trajectory.analyzedCount} koşuda yükselen form`);
    }

    const surpriseIndex = isMarketUndervalued
      ? Math.min(100, surprisePts)
      : Math.min(54, Math.round(surprisePts * 0.56));

    const surpSensMult = Math.max(0.4, Math.min(1.5, paramStore.get('market.surpriseSens') / 68));
    const surpriseBoost =
      isMarketUndervalued && surpriseSignals.length >= 2 && surpriseIndex >= 34
        ? Math.min(18.0, (surpriseIndex - 26) * 0.23 * surpSensMult)
        : !isMarketUndervalued && hasStrongHpEdge && speedZScore >= 0.35
          ? 2.4
          : 0;

    // High-Precision 5-Gate Quality Alignment Filter
    let precisionGates = 0;
    if (isFreshRestWindow || isRestedPrepPeak || (kgs >= 12 && kgs <= 38)) precisionGates++;
    if (horse.son20 > 0 ? horse.son20 >= avgSon20 : speedZScore >= 0.1) precisionGates++;
    if (horse.handicap > 0 ? horseHpEff >= avgHpEff : hasRecentPeakBurst) precisionGates++;
    if (sameSurfTop3Count >= 1 || synRatio >= 0.62) precisionGates++;
    if (formRatio >= 0.60 || hasSmartMoneyEdge) precisionGates++;

    const precisionDelta =
      precisionGates >= 4 ? (precisionGates === 5 ? 3.8 : 2.1) : precisionGates <= 1 ? -1.8 : 0;

    if (horseIntel?.fieldEdgeSummary && horseIntel.fundamentalRank === 1 && horseIntel.fieldEdgeSummary.safGucGapVsNext >= 4) {
      insights.unshift(
        `Rakiplerine fark: ${horseIntel.fieldEdgeSummary.summary}`
      );
    }

    if (isMarketUndervalued && surpriseIndex >= 50) {
      insights.unshift(
        `Günün dikkat çeken sürprizi: ${surpriseSignals.slice(0, 3).join(', ').toLocaleLowerCase('tr-TR')} avantajlarıyla bahis oranlarının çok üzerinde şans taşıyor`
      );
    }

    // Structural 35-40% impact bonus for verified 45+ day post-layoff 2nd/3rd start, post-break winner, or Dinçlik specialist
    const postLayoffCycleAlgoBoost = Number(
      Math.min(18.5, (postMonthState.layoffCycleStrength || 0) * 9.8 * groupBalanceScale).toFixed(2)
    );

    // Walk-Forward / Classic calibrated feature-weight adjustment (athletic signals only, preserves Model A AGF invariance)
    let learnedWeightSignalBoost = 0;
    const lw = settings.learnedFeatureWeights;
    if (lw && typeof lw === 'object') {
      const signalMap: Array<[string, number, number]> = [
        ['form_son6', 0.55, (formRatio - 0.5) * 1.4],
        ['pist_uyumu', 0.25, sameSurfTop3Count >= 1 ? 0.55 : -0.15],
        ['handikap_kilo', 0.35, horse.handicap > 0 && avgHpEff > 0 ? Math.max(-1, Math.min(1, (horseHpEff - avgHpEff) * 3.0)) : 0],
        ['son20_puani', 0.25, horse.son20 > 0 ? Math.max(-1, Math.min(1, (horse.son20 - avgSon20) / Math.max(4, stdSon20))) : 0],
        ['derece_vs_pist', 0.60, Math.max(-1.2, Math.min(1.2, speedZScore * 0.65))],
        ['performans_trendi', 0.35, Math.max(-1, Math.min(1, trajectory.score))],
        ['ara_sonrasi_dongu', 0.35, Math.max(0, Math.min(1.2, postMonthState.layoffCycleStrength || 0))],
        ['taki_degisimi', 0.20, hasEquipmentSwitch ? 0.65 : 0],
        ['gec_cikis_riski', 0.12, lateBreakFailures >= 2 ? -0.85 : lateBreakRecoveries.length > 0 ? 0.45 : 0.15],
        ['birinciye_fark', 0.45, closeMarginStarts.length > 0 ? 0.75 : 0],
        ['guncel_idman_jokey', 0.30, workJockeyEval.matched ? 0.85 : hasGallops ? 0.35 : -0.25],
      ];
      let rawLearnedDelta = 0;
      for (const [k, priorW, fVal] of signalMap) {
        const curW = lw[k];
        if (typeof curW === 'number' && Number.isFinite(curW)) {
          rawLearnedDelta += (curW - priorW) * fVal * 4.2;
        }
      }
      learnedWeightSignalBoost = Number(Math.max(-3.6, Math.min(3.6, rawLearnedDelta)).toFixed(2));
    }

    const aiLearningEval = evaluateAiLearningBoostForHorse(horse, race, options.aiLearningMemory, {
      avgWeight,
      avgHp,
      avgSon20,
      isHandicapRace,
      isHotPace: frontRunnerCount >= 3 || intel.paceRegime === 'Sert',
      runningStyle,
      hasClassDrop: isClassDrop,
      hasEquipmentSwitch,
      postMonthStepBoost: postMonthState.layoffCycleStrength,
    });
    if (aiLearningEval.insights.length > 0) {
      insights.push(...aiLearningEval.insights);
    }

    const effectiveTodayGap = Math.max(kgs, postMonthState.daysBeforeToday || 0);
    const isUnprovenLongLayoff = effectiveTodayGap >= 60 && !postMonthState.isDinclikSpecialist;
    const hasFailedLongLayoff = (postMonthState.failed60PlusReturns ?? 0) > 0;
    const longLayoffPenaltyPts = isUnprovenLongLayoff
      ? hasFailedLongLayoff
        ? 9.5
        : hasPostBreakSharpGallop
          ? 6.5
          : 8.2
      : 0;
    const longLayoffWarning =
      effectiveTodayGap >= 60
        ? postMonthState.isDinclikSpecialist
          ? `Dinçlik Uzmanı (${effectiveTodayGap}g Ara): Geçmişte uzun ara sonrası kazanma kanıtı mevcut.`
          : hasFailedLongLayoff
            ? `Uzun Ara Riski (${effectiveTodayGap}g): 60+ gündür koşmuyor; geçmişte dinçlik galibiyeti yok ve önceki uzun ara dönüşünde başarısız olmuş (geri çekilme/tedavi/form eksiği riski).`
            : `Uzun Ara Riski (${effectiveTodayGap}g): 60+ gündür koşmuyor; geçmişte uzun aradan sonra dinçlik galibiyeti yok (geri çekilme/tedavi/form eksiği riski).`
        : undefined;
    const longLayoffSeverity: ScoreBreakdown['longLayoffSeverity'] =
      effectiveTodayGap >= 60
        ? postMonthState.isDinclikSpecialist
          ? 'dinclik'
          : 'risk'
        : undefined;

    if (longLayoffWarning && longLayoffSeverity === 'risk') {
      insights.unshift(longLayoffWarning);
    }

    const rawTotalLegacy =
      agfScore +
      formScore +
      layoffScore +
      speedScore +
      hpCityScore +
      synergyScore +
      surpriseBoost +
      precisionDelta +
      postLayoffCycleAlgoBoost +
      learnedWeightSignalBoost +
      aiLearningEval.scoreDelta -
      longLayoffPenaltyPts +
      agfTrend.scoreContribution * 0.85;
    const v1LegacyScore = Math.max(5, Math.min(99, Math.round(rawTotalLegacy)));

    // Relative display score anchored strictly on P_win / max(P_win) (Constitution Section 3 note)
    const relativeScore = horseIntel
      ? Math.max(5, Math.min(99, Math.round((100 * horseIntel.winProbPct) / maxWinProbPct)))
      : v1LegacyScore;

    // 1) Kalibre Edilmiş Olasılık Puanı (Saf Güç + Piyasa AGF + Hassas Kalibrasyon Değerlemesi)
    const selfcalScore = horseIntel
      ? Math.max(
          8,
          Math.min(
            99,
            Math.round(
              28 +
                Math.pow(Math.max(0.2, horseIntel.winProbPct) / 44, 0.52) * 44 +
                (horseIntel.top3ProbPct / 100) * 11 +
                (horseIntel.top4ProbPct / 100) * 6 +
                (horseIntel.safGucScore - 50) * 0.14 +
                (v1LegacyScore - 50) * 0.14 +
                horseIntel.calibratedDetail.calibrationDeltaPts * 0.12 +
                postLayoffCycleAlgoBoost * 0.24 +
                learnedWeightSignalBoost * 0.55 +
                aiLearningEval.scoreDelta * 0.65 -
                longLayoffPenaltyPts * 0.72 +
                (horseIntel.reconciliationTag === 'Değerli Sürpriz'
                  ? 2.2
                  : horseIntel.reconciliationTag === 'Onaylı Favori'
                    ? 1.4
                    : horseIntel.reconciliationTag === 'Şişmiş Favori Riski'
                      ? -2.4
                      : 0)
            )
          )
        )
      : v1LegacyScore;

    // 2) V4 Temel ('v3') Score: Pure Saf Güç (AGF'siz Model A + 20-race trajectory + post-month step)
    const v3FundamentalScore = horseIntel
      ? Math.max(
          8,
          Math.min(
            99,
            Math.round(
              horseIntel.safGucScore * 0.58 +
                (26 +
                  Math.pow(Math.max(0.2, horseIntel.fundamentalWinProbPct) / 42, 0.54) * 44 +
                  (horseIntel.top4ProbPct / 100) * 10) *
                  0.42 +
                trajectory.score * 4.2 +
                postLayoffCycleAlgoBoost * 0.22 +
                aiLearningEval.scoreDelta * 0.68 -
                longLayoffPenaltyPts * 0.75 +
                (horseIntel.reconciliationTag === 'Değerli Sürpriz' ? 3.0 : 0) -
                (horseIntel.reconciliationTag === 'Şişmiş Favori Riski' ? 2.5 : 0)
            )
          )
        )
      : v1LegacyScore;

    // 3) Cross-Engine Compare ('compare') Score & Divergence Analysis
    const engineScores = {
      selfcal: selfcalScore,
      v3: v3FundamentalScore,
      legacy: v1LegacyScore,
    };
    const compareBlendedScore = Math.max(
      8,
      Math.min(
        99,
        Math.round(selfcalScore * 0.55 + v3FundamentalScore * 0.30 + v1LegacyScore * 0.15)
      )
    );
    const maxEng = Math.max(selfcalScore, v3FundamentalScore, v1LegacyScore);
    const minEng = Math.min(selfcalScore, v3FundamentalScore, v1LegacyScore);
    const engSpread = maxEng - minEng;
    const engineCompareNote =
      engSpread >= 9
        ? v3FundamentalScore >= selfcalScore && v3FundamentalScore >= v1LegacyScore
          ? `Motor Ayrışması (${engSpread}p): Temel AGF'siz motor öne çıkarıyor`
          : v1LegacyScore >= selfcalScore && v1LegacyScore >= v3FundamentalScore
            ? `Motor Ayrışması (${engSpread}p): Klasik kriter skoru daha yüksek`
            : `Motor Ayrışması (${engSpread}p): SelfCal olasılık modeli önde`
        : `Motorlar Uzlaşıyor (SelfCal ${selfcalScore} · Temel ${v3FundamentalScore} · Klasik ${v1LegacyScore})`;

    if (settings.engineMode === 'compare' && engSpread >= 9) {
      insights.push(engineCompareNote);
    }

    const total =
      settings.engineMode === 'legacy'
        ? v1LegacyScore
        : settings.engineMode === 'v3'
          ? v3FundamentalScore
          : settings.engineMode === 'compare'
            ? compareBlendedScore
            : selfcalScore;

    const shiftNote =
      rawAgf > 0 && Math.abs(agfTrend.agfShiftPct) >= 2.5
        ? ` (${agfTrend.agfShiftPct > 0 ? '↑+' : '↓'}${agfTrend.agfShiftPct.toFixed(1)})`
        : rawAgf > 0 && Math.abs(agfTrend.samePoolDeltaPct) >= 1.0
          ? ` (${agfTrend.samePoolDeltaPct > 0 ? '2.AGF +' : '2.AGF '}${agfTrend.samePoolDeltaPct.toFixed(1)})`
          : '';

    const factors: ScoreFactor[] = [
      {
        key: 'agfWeight',
        label: 'AGF & Piyasa Temeli',
        score: agfScore,
        max: Number(wAgf.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, agfRatio)).toFixed(4)),
        note: rawAgf > 0 ? `AGF %${rawAgf.toFixed(1)}${shiftNote}` : `Gny ${horse.ganyan || '-'}`,
      },
      {
        key: 'formCloseWeight',
        label: 'Koşu Görmüşlük & Yakın Form',
        score: formScore,
        max: Number(wForm.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, formRatio)).toFixed(4)),
        note: horse.lastSixClean || (hasRacedBefore ? 'Form verisi' : 'İlk Start'),
      },
      {
        key: 'layoffTargetWeight',
        label: 'Dinlenme & Koşu Döngüsü',
        score: layoffScore,
        max: Number(wLayoff.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, layoffRatio)).toFixed(4)),
        note: layoffNote,
      },
      {
        key: 'speedGalopWeight',
        label: 'Derece & İdman',
        score: speedScore,
        max: Number(wSpeed.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, speedGalopRatio)).toFixed(4)),
        note: speedCombinedNote,
      },
      {
        key: 'handicapCityWeight',
        label: 'HP, Kilo & Şehir',
        score: hpCityScore,
        max: Number(wHpCity.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, hpCityRatio)).toFixed(4)),
        note: hpCityNote,
      },
      {
        key: 'synergyWeight',
        label: 'Pist, Tempo & Jokey',
        score: synergyScore,
        max: Number(wSynergy.toFixed(1)),
        ratio: Number(Math.max(0, Math.min(1, synRatio)).toFixed(4)),
        note: synNote,
      },
    ];

    // Assemble crisp, punchy human-readable ExpertPerspective (no internal algorithm jargon)
    let sameSurfaceVerdict = `Bu pistte kayıtlı geçmiş derecesi henüz bulunmuyor; diğer pistlerdeki formuna ve idmanına bakılıyor.`;
    if (sameSurfPace !== null && fieldBestSameSurfPace !== null && sameSurfRank !== null) {
      const deltaVsBest = Number((sameSurfPace - fieldBestSameSurfPace).toFixed(2));
      const leaderText = fieldBestHorseLabel ? ` (${fieldBestHorseLabel})` : '';
      if (deltaVsBest <= 0.02) {
        sameSurfaceVerdict = `${targetSurfaceNorm} pistteki ortalama derecesiyle bugünkü rakiplerinin tamamından daha hızlı — bu pistin açık ara lideri.`;
      } else if (deltaVsBest <= 0.12) {
        sameSurfaceVerdict = `${targetSurfaceNorm} pistte en hızlı rakibe${leaderText} adeta yapışık; neredeyse kafa kafaya denk derecelere sahip.`;
      } else if (deltaVsBest <= 0.28) {
        sameSurfaceVerdict = `${targetSurfaceNorm} pistteki hızı rekabetçi düzeyde; en iyi dereceye sahip rakibin${leaderText} çok uzağında değil.`;
      } else {
        sameSurfaceVerdict = `${targetSurfaceNorm} pistteki önceki dereceleri grubun en hızlısı${leaderText} kadar parlak değil; tempo ya da kilo avantajına ihtiyaç duyabilir.`;
      }
    }

    const jockeySameSurfRuns = pastRaces.filter(
      (r) => doesJockeyNameMatch(horse.jockey, r.jockey) && r.surfaceType === targetSurfaceNorm
    );
    const jockeySameSurfTop3 = jockeySameSurfRuns.filter((r) => r.position >= 1 && r.position <= 3).length;
    const jockeyAllWins = pastRaces.filter(
      (r) => doesJockeyNameMatch(horse.jockey, r.jockey) && r.position === 1
    ).length;
    const trainerNote =
      empTrainer && empTrainer.starts >= 3
        ? ` Antrenör ${horse.trainer} son 20g %${empTrainer.top3RatePct.toFixed(0)} tabela (${empTrainer.starts} koşu).`
        : '';
    const workJockeyNote = workJockeyEval.matched
      ? ` Yarış jokeyi ${horse.jockey} son idmanında da bizzat çalıştı.`
      : '';
    const jockeySurfaceVerdict =
      (jockeySameSurfRuns.length > 0
        ? `${horse.jockey} bu atla ${targetSurfaceNorm} pistte ${jockeySameSurfRuns.length} kez piste çıkıp ${jockeySameSurfTop3} tabela${jockeyAllWins > 0 ? ` ve ${jockeyAllWins} birincilik` : ''} çıkardı.`
        : hasHistory
          ? `${horse.jockey} ile bu pistte yeni bir buluşma; safkanın ${targetSurfaceNorm} uyumu ${sameSurfTop3Count > 0 ? 'daha önceki koşularından olumlu.' : 'henüz sınırlı.'}`
          : `${horse.jockey} idaresinde piste çıkıyor; son yarışlarında ${targetSurfaceNorm} pistte ${sameSurfTop3Count} kez ilk üçe girdi.`) +
      workJockeyNote +
      trainerNote;

    const hpComparisonPhrase =
      horse.handicap > 0 && avgHp > 0
        ? horse.handicap >= avgHp + 4
          ? `${horse.handicap} handikap puanıyla grubun kalite olarak üstünde`
          : horse.handicap <= avgHp - 4
            ? `${horse.handicap} handikapla hafif siklet avantaji arıyor`
            : `${horse.handicap} handikap puanıyla gruba denk`
        : `${effectiveWeight.toFixed(1)} kg sıkletle koşuyor`;

    const marketPhrase =
      rawAgf > 0
        ? horse.agfRank === 1
          ? `%${rawAgf.toFixed(1)} AGF ile yarışın favorisi konumunda.`
          : isMarketUndervalued
            ? `%${rawAgf.toFixed(1)} AGF ile bahiste geri planda kalmış — gizli sürpriz potansiyeli taşıyor.`
            : `%${rawAgf.toFixed(1)} AGF ile ciddi rakipler arasında yer alıyor.`
        : horse.ganyan > 0
          ? `${horse.ganyan.toFixed(2)} ganyan oranıyla şans arıyor.`
          : 'Erken programda bahis oranları henüz oturuyor.';

    const handicapAgfVerdict = `${hpComparisonPhrase} (${effectiveWeight.toFixed(1)} kg). ${marketPhrase}${
      hasSmartMoneyEdge ? ' Son saatlerde bahis havuzunda belirgin bir destek dikkat çekiyor.' : ''
    }`;

    const layoffDetailParts: string[] = [];
    if (postMonthState.isDinclikSpecialist) {
      layoffDetailParts.push(
        `${kgs} günlük aradan sonra piste çıkıyor; kariyerinde ${
          (postMonthState.historicalDinclikWins45 || 0) >= 1
            ? `${postMonthState.historicalDinclikWins45} kez dinçlik yarışı kazanmış`
            : `${postMonthState.historicalDinclikTop2_45 || 1} kez dinçlikte ilk 2 yapmış`
        } bir dinçlik uzmanı.`
      );
    } else if (postMonthState.stepIndexAfterMonthBreak >= 1 && postMonthState.layoffDays >= 30) {
      layoffDetailParts.push(
        `${postMonthState.layoffDays} günlük aranın ardından koşu görerek açıldı (${postMonthState.runsAfterMonthBreak + 1}. yarış penceresi)${
          postMonthState.wonAfterMonthBreak
            ? '; ara sonrası yarış kazanarak formunun zirvesine çıktığını gösterdi.'
            : isBalancedGroupField
              ? '; dengeli grupta kazanma şansı belirgin şekilde yükseliyor.'
              : '.'
        }`
      );
    } else if (recentLongBreakDays >= 30 && racesSinceLongBreak <= 3) {
      layoffDetailParts.push(
        `${recentLongBreakDays} günlük (~${Math.max(1, Math.floor(recentLongBreakDays / 30))} ay) ara sonrası ${racesSinceLongBreak}. koşusunda yarış görerek açıldı; kademeli formuyla piste çıkıyor.`
      );
    } else if (kgs >= 60) {
      layoffDetailParts.push(
        `${kgs} gündür yarış koşmadı (geri çekilme, tedavi veya dinlenme süreci olabilir); geçmiş kariyerinde uzun ara sonrası dinçlik galibiyeti bulunmuyor${
          hasPostBreakSharpGallop
            ? ', güncel idmanı olsa da yarış nefesi riski ön planda tutulmalı.'
            : ' ve yarış nefesi eksik görünüyor.'
        }`
      );
    } else if (kgs >= 30) {
      layoffDetailParts.push(
        `${kgs} günlük dinlenme ve bakım sürecinin ardından dönüyor${
          hasPostBreakSharpGallop
            ? `; yarış öncesi güncel idmanlarını tamamlayıp diri göründü.`
            : '; ilk nefeste idman temposunun yarışa yansıması belirleyici olacak.'
        }`
      );
    } else if (isFreshRestWindow) {
      layoffDetailParts.push('Son koşusunun ardından taze ve diri şekilde, formunu yıpratmadan piste çıkıyor.');
    } else {
      layoffDetailParts.push(`${layoffNote}.`);
    }

    if ((postMonthState.historicalPost45Break2nd3rdWins || 0) > 0 || (pastBreakCount > 0 && pastBreakImprovedCount > 0)) {
      layoffDetailParts.push(
        `Kariyerinde de dinlenme sonrası 2./3. koşularında derecesini ileri taşımayı başardı.`
      );
    }
    if (gallopsSinceLastRace.length > 0) {
      layoffDetailParts.push(`Yarış öncesi güncel idmanı hazır (${galopEval.note}).`);
    }

    const expertPerspective: ExpertPerspective = {
      layoffVerdict: restCycleLabel,
      layoffDetail: layoffDetailParts.join(' '),
      gallopPostLayoffScore,
      sameSurfaceSpeedRank: sameSurfRank,
      sameSurfaceSpeedTotal: sameSurfaceTotal,
      sameSurfaceAvgPace: sameSurfPace ? Number(sameSurfPace.toFixed(2)) : null,
      fieldBestPace: fieldBestSameSurfPace ? Number(fieldBestSameSurfPace.toFixed(2)) : null,
      fieldBestHorseLabel,
      sameSurfaceVerdict,
      jockeySurfaceVerdict,
      handicapAgfVerdict,
      headToHead: h2hNotes,
    };

    void hIdx;
    const breakdown: ScoreBreakdown = {
      total,
      v1LegacyScore,
      isHistoryEnriched: hasHistory,
      confidence: hasHistory ? 'Yüksek' : rawAgf > 0 ? 'Orta' : 'Ön Analiz',
      factors,
      insights,
      runningStyle,
      estimatedPacePer100m:
        horseIntel?.estimatedPacePer100m ?? (horsePace ? Number(horsePace.toFixed(2)) : null),
      impliedWinProbPct:
        horseIntel?.impliedWinProbPct ?? Number(impliedProbPct.toFixed(1)),
      winProbPct: horseIntel?.winProbPct,
      fundamentalWinProbPct: horseIntel?.fundamentalWinProbPct,
      top2ProbPct: horseIntel?.top2ProbPct,
      top3ProbPct: horseIntel?.top3ProbPct,
      top4ProbPct: horseIntel?.top4ProbPct,
      pWinCI: horseIntel?.pWinCI,
      expectedRank: horseIntel?.expectedRank,
      rankCI: horseIntel?.rankCI,
      modelVsMarketEdgePct: horseIntel?.modelVsMarketEdgePct,
      dataQualityScore: horseIntel?.dna.dataQualityScore,
      dataQualityGrade: horseIntel?.dna.dataQualityGrade,
      uncertaintyLevel: horseIntel?.uncertaintyLevel,
      modelDisagreement: horseIntel?.modelDisagreement,
      scenarioSensitivity: horseIntel?.scenarioSensitivity,
      drivers: horseIntel?.drivers,
      breed: horseIntel?.breed,
      calibrationStatus: options.calibrationStatus || 'research_only',
      dna: horseIntel?.dna,
      monteCarlo: horseIntel?.monteCarlo,
      subModelProbs: horseIntel?.subModelProbs,
      calibrationTemperature: intel.calibrationTemperature,
      fundamentalRank: horseIntel?.fundamentalRank,
      safGucScore: horseIntel?.safGucScore,
      calibratedDetail: horseIntel?.calibratedDetail,
      reconciliationTag: horseIntel?.reconciliationTag,
      relativeScore,
      surpriseIndex,
      surpriseSignals: surpriseSignals.slice(0, 5),
      restCycleLabel,
      workoutReadiness: horseIntel?.workoutReadiness ?? {
        preRaceWorked: hasGallops,
        raceJockeyWorked: workJockeyEval.matched,
        latestWorkDate: preRaceGallopFilter.latestPreRaceDate,
        label: hasGallops
          ? workJockeyEval.matched
            ? 'İdmanlı · Kendi Jokeyi'
            : 'İdmanlı'
          : 'Güncel İdman Yok',
      },
      postMonthStateLabel: postMonthState.label,
      postMonthCycleTag: postMonthState.cyclePatternTag,
      longLayoffWarning,
      longLayoffSeverity,
      hippoBenchmarkNote,
      standardDeltaPer100m: hippoBench.avgSpeedDeltaPer100,
      son800DeltaPer100m: hippoBench.avgSon800Delta,
      son600DeltaPer100m: hippoBench.avgSon600Delta,
      h2hSummary,
      formTrendScore: trajectory.score,
      formTrajectoryLabel: trajectory.label,
      engineCompareNote,
      engineScores,
      agfTrend,
      expertPerspective,
      calendarProfile: horseIntel?.calendarProfile ?? {
        daysSinceLast: raceCalendar.daysSinceLast,
        recentGaps: raceCalendar.recentGaps,
        startsLast30d: raceCalendar.startsLast30d,
        startsLast60d: raceCalendar.startsLast60d,
        cadenceTag: raceCalendar.cadenceTag,
        readinessScore: raceCalendar.readinessScore,
        summary: raceCalendar.summary,
      },
      fieldEdgeSummary: horseIntel?.fieldEdgeSummary,
      engine2Factors: horseIntel?.engine2Factors,
      engine2Confidence: horseIntel?.engine2Confidence,
      engine2Validation: horseIntel?.engine2Validation,
    };

    return {
      ...horse,
      breed: horseIntel?.breed || horse.breed || intel.raceBreed,
      predictionScore: total,
      scoreBreakdown: breakdown,
    };
  });

  const raceBench = lookupHippodromeBenchmark(
    hippoBenchmarks,
    hippodromeCity,
    race.surface,
    todayDist,
    canonicalBenchmarkBreed(intel.raceBreed, activeHorses[0]?.age || '')
  );
  const benchmarkSummary: Race['benchmarkSummary'] = {
    scopeLabel: raceBench.scopeLabel,
    cityLabel: raceBench.cityLabel,
    surface: raceBench.surface,
    breed: intel.raceBreed,
    distBandLabel: raceBench.distBandLabel,
    avgSpeedPer100m: raceBench.avgSpeedPer100m,
    avgSon800Sec:
      raceBench.avgSon800Per100m !== null
        ? Number((raceBench.avgSon800Per100m * 8).toFixed(2))
        : null,
    avgSon600Sec:
      raceBench.avgSon600Per100m !== null
        ? Number((raceBench.avgSon600Per100m * 6).toFixed(2))
        : null,
    sampleCount: raceBench.sampleCount,
  };

  const modelVersion = options.modelVersion || 'v4.0';
  return {
    ...race,
    breed: race.breed || intel.raceBreed,
    paceScenario,
    paceScenarioProbs: intel.paceScenarioProbs,
    trackVariantSec: intel.trackVariantSec,
    benchmarkSummary,
    dataQualitySummary: intel.dataQualitySummary,
    snapshotMeta: {
      snapshotId: `${race.code || race.number}_${intel.seed}`,
      modelVersion,
      seed: intel.seed,
      ingestMode: options.ingestMode || 'LIVE',
      predictionTimeIso: new Date().toISOString(),
    },
    monteCarloMeta:
      mcIterations > 0
        ? {
            iterations: intel.monteCarloIterations,
            seed: intel.seed,
            paceRegime: intel.paceRegime,
            simulatedAt: Date.now(),
            sampledOrders: intel.sampledOrders,
          }
        : race.monteCarloMeta,
    horses: scoredHorses,
  };
}
