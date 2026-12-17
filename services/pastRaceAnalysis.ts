import { Horse, PastRace, Race } from '../types';
import {
  buildHippodromeSurfaceBenchmarks,
  calendarDaysBetween,
  canonicalBenchmarkBreed,
  canonicalSurfaceType,
  computePastRaceGaps,
  diffEquipment,
  doesJockeyNameMatch,
  EquipmentDiffSummary,
  evaluatePostMonthLayoffState,
  evaluatePastRaceAgainstHippodrome,
  filterPastRacesBeforeRace,
  HippodromeBenchmarkIndex,
  parseMarginToSeconds,
} from './racingMetrics';

export type ClueTone = 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate';

export interface PastRaceClue {
  text: string;
  tone: ClueTone;
}

export interface PastRaceRowDiagnostic {
  index: number;
  gapBeforeDays: number | null;
  stepAfterMonthBreak: number; // 0 = normal, 1 = 2nd start back, 2 = 3rd start back, 3 = 4th+
  isSameSurface: boolean;
  isSimilarDistance: boolean;
  isSameJockey: boolean;
  isHiddenStrongRun: boolean;
  marginSec: number | null;
  weightDeltaVsTodayKg: number | null; // past.weight - todayEffectiveWeight (>0 => horse carries LESS today)
  pastClassTier: number;
  classDiffLabel: 'Üst Grup' | 'Benzer Grup' | 'Alt Grup' | null;
  speedVsStandardDelta: number | null; // positive = faster than hippodrome×surface×breed×dist standard
  equipDiff: EquipmentDiffSummary | null;
  clues: PastRaceClue[];
  verdictLine: string | null;
}

export interface PastRaceBucketStat {
  starts: number;
  wins: number;
  top3: number;
  avgMarginSec: number | null;
  bestTime: string | null;
}

export interface HorsePastRacesDeepAnalysis {
  totalAnalyzed: number;
  sortedHistory: PastRace[];
  daysToToday: number | null;
  raceGaps: Array<number | null>;
  sameSurfaceStats: PastRaceBucketStat;
  sameSurfaceDistStats: PastRaceBucketStat;
  sameJockeyStats: PastRaceBucketStat & { jockeyName: string };
  wetTrackStats: PastRaceBucketStat;
  weightAnalysis: {
    todayEffectiveKg: number;
    lastRaceKg: number | null;
    deltaFromLastKg: number | null;
    bestWinOrPlaceKg: number | null;
    deltaFromBestKg: number | null;
    label: string;
  };
  classAnalysis: {
    todayTier: number;
    recentAvgTier: number | null;
    todayFieldAvgHp: number | null;
    recentFieldAvgHp: number | null;
    trendLabel: 'Sınıf Düşüyor' | 'Benzer Sınıf' | 'Sert Gruba Çıkıyor' | 'Belirsiz';
    detail: string;
  };
  hiddenFormCount: number;
  aboveStandardCount: number;
  lateBreakRecoveryCount: number;
  dinclikProven: boolean;
  failed60PlusReturns: number;
  secretHeadline: string;
  secretBullets: Array<{ title: string; detail: string; tone: ClueTone }>;
  rowDiagnostics: PastRaceRowDiagnostic[];
}

export function inferTurkishRaceClassTier(text?: string): number {
  const s = String(text || '').toLocaleUpperCase('tr-TR');
  if (!s) return 3.5;
  if (s.includes('G1') || s.includes('G 1') || s.includes('GRUP 1') || s.includes('GR-1')) return 10;
  if (s.includes('G2') || s.includes('G 2') || s.includes('GRUP 2') || s.includes('GR-2')) return 9;
  if (s.includes('G3') || s.includes('G 3') || s.includes('GRUP 3') || s.includes('GR-3')) return 8;
  if (
    s.includes('A2') ||
    s.includes('A3') ||
    s.includes('A 2') ||
    s.includes('A 3') ||
    s.includes('KV-9') ||
    s.includes('KV-8') ||
    s.includes('KV 9') ||
    s.includes('KV 8')
  ) {
    return 7;
  }
  if (s.includes('KV-7') || s.includes('KV-6') || s.includes('KV 7') || s.includes('KV 6') || s.includes('KV')) {
    return 6;
  }
  if (
    s.includes('ŞARTLI 5') ||
    s.includes('SARTLI 5') ||
    s.includes('ŞARTLI-5') ||
    s.includes('H22') ||
    s.includes('H20') ||
    s.includes('H 20') ||
    s.includes('HANDİKAP 2')
  ) {
    return 5.5;
  }
  if (
    s.includes('ŞARTLI 4') ||
    s.includes('SARTLI 4') ||
    s.includes('ŞARTLI 3') ||
    s.includes('SARTLI 3') ||
    s.includes('H16') ||
    s.includes('H17') ||
    s.includes('H 16') ||
    s.includes('HANDİKAP 16') ||
    s.includes('HANDİKAP 17')
  ) {
    return 4.5;
  }
  if (
    s.includes('HANDİKAP 15') ||
    s.includes('HANDIKAP 15') ||
    s.includes('H15') ||
    s.includes('H 15') ||
    s.includes('ŞARTLI 2') ||
    s.includes('SARTLI 2')
  ) {
    return 3.8;
  }
  if (
    s.includes('HANDİKAP 14') ||
    s.includes('HANDIKAP 14') ||
    s.includes('H14') ||
    s.includes('H 14') ||
    s.includes('H13')
  ) {
    return 3.2;
  }
  if (s.includes('SATIŞ') || s.includes('SATIS')) return 2.5;
  if (s.includes('MAİDEN') || s.includes('MAIDEN')) return 2.0;
  return 3.5;
}

function summarizeBucket(races: PastRace[]): PastRaceBucketStat {
  if (races.length === 0) {
    return { starts: 0, wins: 0, top3: 0, avgMarginSec: null, bestTime: null };
  }
  const wins = races.filter((r) => r.position === 1).length;
  const top3 = races.filter((r) => r.position >= 1 && r.position <= 3).length;
  const margins = races
    .map((r) =>
      r.secondsBehindWinner !== null && r.secondsBehindWinner !== undefined
        ? r.secondsBehindWinner
        : r.position > 0
          ? parseMarginToSeconds(r.margin, r.position)
          : null
    )
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const avgMarginSec =
    margins.length > 0
      ? Number((margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(2))
      : null;

  const withBestPace = races
    .filter((r) => r.time && r.speedPer100m && r.speedPer100m > 4.5 && r.speedPer100m < 10.5)
    .sort((a, b) => (a.speedPer100m || 99) - (b.speedPer100m || 99))[0];

  return {
    starts: races.length,
    wins,
    top3,
    avgMarginSec,
    bestTime: withBestPace?.time || null,
  };
}

/**
 * Purely athletic / form-based deep analyzer for a horse's `pastRaces` against today's race conditions.
 * Zero AGF, AGF2, AGF Rank, or Ganyan leakage.
 */
export function analyzeHorsePastRaces(params: {
  horse: Horse;
  race: Race;
  rawHistory?: PastRace[];
  hippodromeCity?: string;
  raceBenchmarks?: HippodromeBenchmarkIndex;
}): HorsePastRacesDeepAnalysis {
  const { horse, race, rawHistory, hippodromeCity, raceBenchmarks } = params;
  const sourceHistory = rawHistory && rawHistory.length > 0 ? rawHistory : horse.pastRaces || [];
  const targetRaceDateStr =
    race.raceDate ||
    (race.snapshotMeta?.predictionTimeIso ? race.snapshotMeta.predictionTimeIso.slice(0, 10) : undefined);

  const sortedHistory = filterPastRacesBeforeRace(sourceHistory, targetRaceDateStr, race.code);
  const { daysToTargetRace, gapsBeforeEachStart } = computePastRaceGaps(
    sortedHistory,
    targetRaceDateStr
  );
  const daysToToday =
    daysToTargetRace !== null && daysToTargetRace >= 0
      ? daysToTargetRace
      : horse.daysSinceLastRace > 0
        ? horse.daysSinceLastRace
        : null;

  // Compute post-30d break start step for every historical row (oldest -> newest)
  const stepAfterBreakByRow = new Array<number>(sortedHistory.length).fill(0);
  {
    let activeStep = 0;
    for (let idx = sortedHistory.length - 1; idx >= 0; idx--) {
      const g = gapsBeforeEachStart[idx];
      if (g !== null && g >= 30) {
        activeStep = 0;
      } else if (g !== null && g < 30) {
        const prevIdx = idx + 1;
        const prevGap = prevIdx < gapsBeforeEachStart.length ? gapsBeforeEachStart[prevIdx] : null;
        if (prevGap !== null && prevGap >= 30) {
          activeStep = 1;
        } else if (activeStep > 0 && activeStep < 3) {
          activeStep += 1;
        } else {
          activeStep = 0;
        }
        stepAfterBreakByRow[idx] = activeStep;
      } else {
        activeStep = 0;
      }
    }
  }

  const targetSurf = canonicalSurfaceType(race.surface);
  const targetDist = race.distanceMeters || 1400;
  const todayEffectiveKg = Number(
    Math.max(40, (horse.weight || 56) + (horse.extraWeight || 0) - (horse.apprenticeAllowance || 0)).toFixed(1)
  );
  const todayTier = inferTurkishRaceClassTier(`${race.type || ''} ${race.groupInfo || ''}`);
  const activeFieldHps = (race.horses || [])
    .filter((h) => !h.scratched && h.handicap > 0)
    .map((h) => h.handicap);
  const todayFieldAvgHp =
    activeFieldHps.length > 0
      ? Math.round(activeFieldHps.reduce((a, b) => a + b, 0) / activeFieldHps.length)
      : null;

  const horseBreed = canonicalBenchmarkBreed(
    `${horse.breed || ''} ${race.breed || ''} ${race.type || ''} ${race.groupInfo || ''}`,
    horse.age || ''
  );
  const benchmarks = raceBenchmarks || buildHippodromeSurfaceBenchmarks([race]);

  const rowDiagnostics: PastRaceRowDiagnostic[] = sortedHistory.map((pr, idx) => {
    const gapBeforeDays = gapsBeforeEachStart[idx] ?? null;
    const stepAfterMonthBreak = stepAfterBreakByRow[idx] || 0;
    const isSameSurface = pr.surfaceType === targetSurf;
    const isSimilarDistance = Math.abs((pr.distance || targetDist) - targetDist) <= 220;
    const isSameJockey = Boolean(horse.jockey && pr.jockey && doesJockeyNameMatch(horse.jockey, pr.jockey));

    const marginSecRaw =
      pr.secondsBehindWinner !== null && pr.secondsBehindWinner !== undefined
        ? pr.secondsBehindWinner
        : pr.position === 1
          ? 0
          : pr.position > 1
            ? parseMarginToSeconds(pr.margin, pr.position)
            : null;
    const marginSec =
      marginSecRaw !== null && Number.isFinite(marginSecRaw)
        ? Number(marginSecRaw.toFixed(2))
        : null;

    const weightDeltaVsTodayKg =
      pr.weight > 0 ? Number((pr.weight - todayEffectiveKg).toFixed(1)) : null;

    const pastClassTier = inferTurkishRaceClassTier(`${pr.raceClass || ''} ${pr.group || ''} ${pr.raceType || ''}`);
    const tierDiff = pastClassTier - todayTier;
    const hpDiff =
      todayFieldAvgHp !== null && pr.fieldAvgHp && pr.fieldAvgHp > 0
        ? pr.fieldAvgHp - todayFieldAvgHp
        : 0;
    const classDiffLabel: PastRaceRowDiagnostic['classDiffLabel'] =
      tierDiff >= 0.9 || hpDiff >= 6
        ? 'Üst Grup'
        : tierDiff <= -0.9 || hpDiff <= -6
          ? 'Alt Grup'
          : pr.raceClass || pr.group
            ? 'Benzer Grup'
            : null;

    const hippoEval = evaluatePastRaceAgainstHippodrome(pr, benchmarks, 0.55, horseBreed);
    const speedVsStandardDelta =
      hippoEval.effectivePacePer100m !== null
        ? Number(hippoEval.speedVsHippoAvgSecPer100.toFixed(3))
        : null;

    const equipDiff =
      idx < sortedHistory.length - 1 ? diffEquipment(pr.equipment, sortedHistory[idx + 1]?.equipment) : null;

    const hasLateBreak = Boolean(pr.lateBreak && pr.lateBreak.trim().length > 0);
    const daysSinceLatestStart = horse.daysSinceLastRace > 0 ? horse.daysSinceLastRace : 0;
    const ageFromLatest = sortedHistory[0]
      ? calendarDaysBetween(sortedHistory[0].date || sortedHistory[0].dateTimestamp, pr.date || pr.dateTimestamp)
      : null;
    const ageDaysFromTarget = targetRaceDateStr
      ? calendarDaysBetween(targetRaceDateStr, pr.date || pr.dateTimestamp)
      : ageFromLatest !== null
        ? ageFromLatest + daysSinceLatestStart
        : null;
    const isRecentForHiddenForm = (ageDaysFromTarget === null || ageDaysFromTarget <= 120) && idx < 6;
    const isHiddenStrongRun =
      isRecentForHiddenForm &&
      ((pr.position >= 4 && marginSec !== null && marginSec <= 1.15) ||
        (pr.position >= 4 && hasLateBreak && (pr.position <= 6 || (marginSec !== null && marginSec <= 1.45))) ||
        (pr.position >= 4 && classDiffLabel === 'Üst Grup' && marginSec !== null && marginSec <= 1.5));

    const clues: PastRaceClue[] = [];
    if (isSameSurface && isSimilarDistance) {
      clues.push({ text: 'Aynı Pist+Mesafe', tone: 'emerald' });
    } else if (isSameSurface) {
      clues.push({ text: `Aynı Pist (${pr.distance}m)`, tone: 'emerald' });
    }
    if (isHiddenStrongRun) {
      clues.push({
        text:
          marginSec !== null
            ? `Gizli Yakın (${marginSec.toFixed(2)}sn)`
            : 'Gizli Yakın Koşu',
        tone: 'indigo',
      });
    }
    if (classDiffLabel === 'Üst Grup') {
      clues.push({
        text: pr.fieldAvgHp ? `Üst Grup (${Math.round(pr.fieldAvgHp)} HP)` : 'Üst Grup',
        tone: 'amber',
      });
    }
    if (weightDeltaVsTodayKg !== null && weightDeltaVsTodayKg >= 2.0) {
      clues.push({ text: `Bugün -${weightDeltaVsTodayKg.toFixed(1)}kg`, tone: 'emerald' });
    } else if (weightDeltaVsTodayKg !== null && weightDeltaVsTodayKg <= -2.5) {
      clues.push({ text: `Bugün +${Math.abs(weightDeltaVsTodayKg).toFixed(1)}kg`, tone: 'rose' });
    }
    if (speedVsStandardDelta !== null && speedVsStandardDelta >= 0.06) {
      clues.push({ text: 'Pist Std. Üstü', tone: 'emerald' });
    }
    if (isSameJockey) {
      clues.push({ text: 'Bugünkü Jokeyi', tone: 'indigo' });
    }
    if (hasLateBreak) {
      clues.push({ text: `G.Ç: ${pr.lateBreak}`, tone: 'amber' });
    }
    if (equipDiff?.changed && equipDiff.added.length > 0) {
      clues.push({ text: `+${equipDiff.added.join(',')}`, tone: 'slate' });
    }

    let verdictLine: string | null = null;
    if (pr.position === 1 && speedVsStandardDelta !== null && speedVsStandardDelta >= 0.06) {
      verdictLine = 'Pist ortalamasının üzerinde güçlü dereceyle kazandı.';
    } else if (isHiddenStrongRun && hasLateBreak) {
      verdictLine = `Startta gecikmesine (${pr.lateBreak}) rağmen farkı kapatıp diri bitirdi.`;
    } else if (isHiddenStrongRun && classDiffLabel === 'Üst Grup') {
      verdictLine = 'Kendinden sert grupta tabelaya yakın kalarak gizli form verdi.';
    } else if (isHiddenStrongRun && marginSec !== null) {
      verdictLine = `Sıralama dışı görünse de kazananla sadece ${marginSec.toFixed(2)} sn farkla bitirdi.`;
    } else if (pr.position <= 3 && weightDeltaVsTodayKg !== null && weightDeltaVsTodayKg >= 2.0) {
      verdictLine = `Bu başarılı koşusundan ${weightDeltaVsTodayKg.toFixed(1)} kg daha hafif sıkletle çıkıyor.`;
    } else if (pr.position <= 2 && isSameJockey) {
      verdictLine = `Bugünkü jokeyi ${horse.jockey} ile uyum içinde ${pr.position}. oldu.`;
    }

    return {
      index: idx,
      gapBeforeDays,
      stepAfterMonthBreak,
      isSameSurface,
      isSimilarDistance,
      isSameJockey,
      isHiddenStrongRun,
      marginSec,
      weightDeltaVsTodayKg,
      pastClassTier,
      classDiffLabel,
      speedVsStandardDelta,
      equipDiff,
      clues: clues.slice(0, 5),
      verdictLine,
    };
  });

  const sameSurfRaces = sortedHistory.filter((r) => r.surfaceType === targetSurf);
  const sameSurfDistRaces = sameSurfRaces.filter((r) => Math.abs((r.distance || targetDist) - targetDist) <= 220);
  const sameJockeyRaces = sortedHistory.filter(
    (r) => horse.jockey && r.jockey && doesJockeyNameMatch(horse.jockey, r.jockey)
  );
  const wetRaces = sortedHistory.filter((r) =>
    /nemli|ağır|yumuşak|ıslak|sulu/i.test(`${r.trackCondition || ''} ${r.surface || ''}`)
  );

  const sameSurfaceStats = summarizeBucket(sameSurfRaces);
  const sameSurfaceDistStats = summarizeBucket(sameSurfDistRaces);
  const sameJockeyStats = {
    ...summarizeBucket(sameJockeyRaces),
    jockeyName: horse.jockey || '-',
  };
  const wetTrackStats = summarizeBucket(wetRaces);

  const lastRaceKg = sortedHistory[0]?.weight > 0 ? sortedHistory[0].weight : null;
  const deltaFromLastKg = lastRaceKg !== null ? Number((lastRaceKg - todayEffectiveKg).toFixed(1)) : null;

  const winningOrPlacedSameSurf = (sameSurfRaces.length > 0 ? sameSurfRaces : sortedHistory).filter(
    (r) => r.position >= 1 && r.position <= 3 && r.weight > 0
  );
  const bestWinOrPlaceKg =
    winningOrPlacedSameSurf.length > 0
      ? Number(
          (
            winningOrPlacedSameSurf
              .slice()
              .sort((a, b) => a.position - b.position || b.weight - a.weight)[0].weight
          ).toFixed(1)
        )
      : null;
  const deltaFromBestKg =
    bestWinOrPlaceKg !== null ? Number((bestWinOrPlaceKg - todayEffectiveKg).toFixed(1)) : null;

  let weightLabel = `${todayEffectiveKg.toFixed(1)} kg`;
  if (deltaFromLastKg !== null && deltaFromLastKg >= 2.0) {
    weightLabel = `Son koşudan -${deltaFromLastKg.toFixed(1)} kg hafif`;
  } else if (deltaFromLastKg !== null && deltaFromLastKg <= -2.5) {
    weightLabel = `Son koşudan +${Math.abs(deltaFromLastKg).toFixed(1)} kg ağır`;
  } else if (deltaFromBestKg !== null && deltaFromBestKg >= 1.5) {
    weightLabel = `Tabelaya göre -${deltaFromBestKg.toFixed(1)} kg hafif`;
  }

  const recentSlice = sortedHistory.slice(0, 3);
  const recentTiers = recentSlice
    .map((r) => inferTurkishRaceClassTier(`${r.raceClass || ''} ${r.group || ''} ${r.raceType || ''}`))
    .filter((v) => v > 0);
  const recentAvgTier =
    recentTiers.length > 0
      ? Number((recentTiers.reduce((a, b) => a + b, 0) / recentTiers.length).toFixed(1))
      : null;
  const recentFieldHps = recentSlice
    .map((r) => r.fieldAvgHp)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const recentFieldAvgHp =
    recentFieldHps.length > 0
      ? Math.round(recentFieldHps.reduce((a, b) => a + b, 0) / recentFieldHps.length)
      : null;

  let trendLabel: HorsePastRacesDeepAnalysis['classAnalysis']['trendLabel'] = 'Belirsiz';
  let classDetail = 'Grup seviyesi geçmiş startlarıyla dengeli.';
  if (recentAvgTier !== null) {
    const tDiff = recentAvgTier - todayTier;
    const hpDrop = recentFieldAvgHp !== null && todayFieldAvgHp !== null ? recentFieldAvgHp - todayFieldAvgHp : 0;
    if (tDiff >= 0.8 || hpDrop >= 6) {
      trendLabel = 'Sınıf Düşüyor';
      classDetail =
        hpDrop >= 6
          ? `Önceki rakipler ort. ${recentFieldAvgHp} HP iken bugün ${todayFieldAvgHp} HP gruba iniyor.`
          : 'Son yarışlarındaki daha üst seviye rakiplerden bugün daha uygun bir gruba düşüyor.';
    } else if (tDiff <= -0.9 || hpDrop <= -7) {
      trendLabel = 'Sert Gruba Çıkıyor';
      classDetail =
        hpDrop <= -7
          ? `Son koşulara göre (${recentFieldAvgHp} HP → ${todayFieldAvgHp} HP) daha sert rakiplerle buluşuyor.`
          : 'Alt gruptaki koşuların ardından bugün daha zorlu bir sınıfta kendini sınayacak.';
    } else {
      trendLabel = 'Benzer Sınıf';
      classDetail = 'Son startlarıyla aynı siklet/kalite düzeyindeki rakiplerle karşılaşıyor.';
    }
  }

  const hiddenFormCount = rowDiagnostics.filter((d) => d.isHiddenStrongRun).length;
  const aboveStandardCount = rowDiagnostics.filter(
    (d) => d.speedVsStandardDelta !== null && d.speedVsStandardDelta >= 0.06
  ).length;
  const lateBreakRecoveryCount = sortedHistory.filter(
    (r, i) =>
      Boolean(r.lateBreak && r.lateBreak.trim().length > 0) &&
      (r.position <= 5 || (rowDiagnostics[i]?.marginSec !== null && (rowDiagnostics[i]?.marginSec as number) <= 1.45))
  ).length;

  const postMonth = evaluatePostMonthLayoffState(horse, targetRaceDateStr, race.code);
  const dinclikProven = Boolean(postMonth.isDinclikSpecialist);
  const failed60PlusReturns = postMonth.failed60PlusReturns ?? 0;

  const secretBullets: HorsePastRacesDeepAnalysis['secretBullets'] = [];

  if (daysToToday !== null && daysToToday >= 60) {
    if (dinclikProven) {
      secretBullets.push({
        title: `${daysToToday} Gün Ara · Dinçlik Kazananı`,
        detail: `Uzun aradan sonra çıkmaya alışkın; geçmişte ${daysToToday >= 60 ? '60+ gün' : '45+ gün'} ara dönüşünde dinçlik yarışı kazanmış kanıtlı profil.`,
        tone: 'emerald',
      });
    } else {
      secretBullets.push({
        title: `${daysToToday} Gün Uzun Ara Riski · Dinçlik Yok`,
        detail: `${daysToToday} gündür start almıyor (geri çekilme, tedavi veya dinlenme riski). Geçmiş yarışlarında uzun aradan dönüp kazandığı bir dinçlik yarışı bulunmadığından diğer dereceleri yüksek olsa da risk taşır${
          failed60PlusReturns > 0 ? ` (${failed60PlusReturns} kez 60+g ara dönüşünde ilk 3 dışı kaldı)` : ''
        }.`,
        tone: 'rose',
      });
    }
  }

  if (hiddenFormCount > 0) {
    const firstHiddenIdx = rowDiagnostics.findIndex((d) => d.isHiddenStrongRun);
    const hiddenRace = sortedHistory[firstHiddenIdx];
    const hiddenDiag = rowDiagnostics[firstHiddenIdx];
    secretBullets.push({
      title: `Gizli Form (${hiddenFormCount} Koşu)`,
      detail: `${hiddenRace.date} (${hiddenRace.distance}m ${hiddenRace.surface}) yarışında ${hiddenRace.position}. görünse de${
        hiddenDiag.marginSec !== null ? ` kazananın sadece ${hiddenDiag.marginSec.toFixed(2)} sn gerisindeydi` : ' çok yakın bitirdi'
      }${hiddenRace.lateBreak ? ` (startta ${hiddenRace.lateBreak})` : ''}.`,
      tone: 'indigo',
    });
  }

  if (trendLabel === 'Sınıf Düşüyor') {
    secretBullets.push({
      title: 'Sınıf Düşüşü Avantajı',
      detail: classDetail,
      tone: 'amber',
    });
  }

  if ((deltaFromLastKg !== null && deltaFromLastKg >= 2.0) || (deltaFromBestKg !== null && deltaFromBestKg >= 2.0)) {
    secretBullets.push({
      title: 'Sıklet / Kilo Avantajı',
      detail:
        deltaFromLastKg !== null && deltaFromLastKg >= 2.0
          ? `Son yarışında ${lastRaceKg} kg taşırken bugün ${todayEffectiveKg.toFixed(1)} kg ile -${deltaFromLastKg.toFixed(1)} kg daha hafif koşuyor.`
          : `Daha önce tabela yaptığı sıklete (${bestWinOrPlaceKg} kg) göre bugün -${deltaFromBestKg?.toFixed(1)} kg daha rahat.`,
      tone: 'emerald',
    });
  }

  if (sameSurfaceDistStats.starts > 0) {
    secretBullets.push({
      title: `${targetSurf} · ${targetDist}m Bandı Uyumu`,
      detail: `Bu pist ve benzer mesafede ${sameSurfaceDistStats.starts} startta ${sameSurfaceDistStats.wins} birincilik, ${sameSurfaceDistStats.top3} ilk-3 elde etti${
        sameSurfaceDistStats.bestTime ? ` (en iyi ${sameSurfaceDistStats.bestTime})` : ''
      }.`,
      tone: sameSurfaceDistStats.top3 > 0 ? 'emerald' : 'slate',
    });
  } else if (sameSurfaceStats.starts > 0) {
    secretBullets.push({
      title: `${targetSurf} Pist Geçmişi`,
      detail: `${sameSurfaceStats.starts} startta ${sameSurfaceStats.wins} birincilik, ${sameSurfaceStats.top3} ilk-3${
        sameSurfaceStats.avgMarginSec !== null ? ` (ort. fark ${sameSurfaceStats.avgMarginSec.toFixed(2)} sn)` : ''
      }.`,
      tone: sameSurfaceStats.top3 > 0 ? 'emerald' : 'slate',
    });
  }

  if (aboveStandardCount > 0) {
    secretBullets.push({
      title: `Pist Standardı Üstü (${aboveStandardCount} Derece)`,
      detail: `Geçmiş koşularının ${aboveStandardCount} tanesinde o hipodrom ve pist ortalamasının belirgin şekilde üzerinde derece üretti.`,
      tone: 'emerald',
    });
  }

  if (sameJockeyStats.starts > 0 && (sameJockeyStats.wins > 0 || sameJockeyStats.top3 > 0)) {
    secretBullets.push({
      title: `Jokeyi ${horse.jockey} ile Geçmiş`,
      detail: `Birlikte çıktıkları ${sameJockeyStats.starts} yarışta ${sameJockeyStats.wins} birincilik, ${sameJockeyStats.top3} kez ilk-3 başarısı yakaladılar.`,
      tone: 'indigo',
    });
  }

  if (
    !(daysToToday !== null && daysToToday >= 60) &&
    (postMonth.isDinclikSpecialist || (postMonth.stepIndexAfterMonthBreak >= 1 && postMonth.layoffDays >= 30))
  ) {
    secretBullets.push({
      title: 'Ara & Koşu Döngüsü Sırrı',
      detail: postMonth.isDinclikSpecialist
        ? `${daysToToday || postMonth.layoffDays}g aradan dönüşte geçmişte dinçlik yarışı kazanmış/plase yapmış profil.`
        : `${postMonth.layoffDays}g ara sonrası ${postMonth.runsAfterMonthBreak}. koşusunu tamamladı; bugün açılma/zirve penceresinde.`,
      tone: 'amber',
    });
  }

  const secretHeadline =
    sortedHistory.length === 0
      ? 'Bu safkanın kayıtlı geçmiş koşu verisi bulunmuyor.'
      : secretBullets.length > 0
        ? secretBullets[0].detail
        : `${sortedHistory.length} geçmiş start incelendi; ${
            hippodromeCity ? `${hippodromeCity} ` : ''
          }${targetDist}m ${targetSurf.toLowerCase()} koşullarına uyumu izleniyor.`;

  return {
    totalAnalyzed: sortedHistory.length,
    sortedHistory,
    daysToToday,
    raceGaps: gapsBeforeEachStart,
    sameSurfaceStats,
    sameSurfaceDistStats,
    sameJockeyStats,
    wetTrackStats,
    weightAnalysis: {
      todayEffectiveKg,
      lastRaceKg,
      deltaFromLastKg,
      bestWinOrPlaceKg,
      deltaFromBestKg,
      label: weightLabel,
    },
    classAnalysis: {
      todayTier,
      recentAvgTier,
      todayFieldAvgHp,
      recentFieldAvgHp,
      trendLabel,
      detail: classDetail,
    },
    hiddenFormCount,
    aboveStandardCount,
    lateBreakRecoveryCount,
    dinclikProven,
    failed60PlusReturns,
    secretHeadline,
    secretBullets: secretBullets.slice(0, 4),
    rowDiagnostics,
  };
}
