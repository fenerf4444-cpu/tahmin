import { RaceResultSummary, VictoryStyle } from '../types/game';
import { formatRaceTime, formatRaceTimeSpoken } from '../utils/timeFormat';

export type PostRaceDominantFactor =
  | 'record_triumph'
  | 'photo_triumph'
  | 'dominant_win'
  | 'late_surge'
  | 'stamina_fade'
  | 'rhythm_mastery'
  | 'traffic_battle'
  | 'steady_effort';

export type PostRaceEmotionTone =
  | 'victory_record'
  | 'victory_photo'
  | 'victory_dominant'
  | 'neck_and_neck_frenzy'
  | 'charged'
  | 'focused';

export interface PostRaceAnalysisReport {
  headline: string;
  spikerDialogue: string;
  playerHighlights: string[];
  tacticalGrade: 'S' | 'A' | 'B' | 'C';
  dominantFactor: PostRaceDominantFactor;
  victoryStyle: VictoryStyle;
  emotion: PostRaceEmotionTone;
  intensity: number;
}

function formatSecMarginTurkish(marginSec: number): string {
  if (marginSec < 0.03) return 'burun farkıyla';
  if (marginSec < 0.065) return 'baş farkıyla';
  if (marginSec < 0.115) return 'boyun farkıyla';
  if (marginSec < 0.21) return 'yarım boy farkla';
  if (marginSec < 0.34) return 'bir boya yakın farkla';
  const lengths = Math.max(1, Math.round((marginSec / 0.25) * 10) / 10);
  return `${Number.isInteger(lengths) ? lengths : lengths.toFixed(1)} boy farkla`;
}

function formatWeatherTurkish(weather: RaceResultSummary['weather']): string {
  if (weather === 'heavy_rain') return 'ağır sağanak altında';
  if (weather === 'light_rain') return 'yağışlı zeminde';
  if (weather === 'foggy') return 'sisli hipodromda';
  if (weather === 'night') return 'gece ışıkları altında';
  return '';
}

function resolveVictoryStyle(summary: RaceResultSummary): VictoryStyle {
  if (summary.victoryStyle) return summary.victoryStyle;
  if (summary.playerRank === 1 && summary.isNewRecord) return 'record_breaker';
  if ((summary.playerRank === 1 || summary.playerRank === 2) && summary.isPhotoFinish) {
    return 'photo_cliffhanger';
  }
  if (summary.playerRank === 1 && summary.photoFinishMarginSec >= 0.42) {
    return 'dominant_runaway';
  }
  if (summary.playerRank <= 3) return 'podium_battle';
  return 'brave_effort';
}

function computeTacticalGrade(summary: RaceResultSummary): 'S' | 'A' | 'B' | 'C' {
  let score = 0;
  if (summary.playerRank === 1) score += 52;
  else if (summary.playerRank === 2) score += 38;
  else if (summary.playerRank === 3) score += 28;
  else if (summary.playerRank <= 5) score += 16;
  else score += 6;

  score += Math.min(20, Math.round(summary.perfectRhythmRate * 0.24));
  score += Math.min(14, Math.round(summary.avgHarmony * 0.15));
  if (summary.remainingStamina >= 10 && summary.remainingStamina <= 34) score += 10;
  else if (summary.remainingStamina > 34) score += 5;
  if ((summary.passedInLast400 ?? 0) >= 2) score += 6;
  if (summary.contactCount <= 1) score += 6;
  else if (summary.contactCount >= 5) score -= 6;
  if (summary.isNewRecord) score += 5;

  if (score >= 86) return 'S';
  if (score >= 70) return 'A';
  if (score >= 52) return 'B';
  return 'C';
}

/**
 * PostRaceAnalysisEngine: Transforms raw telemetry, victory margin, and record data
 * into an emotionally adaptive Turkish spiker broadcast summary.
 */
export class PostRaceAnalysisEngine {
  public static analyze(summary: RaceResultSummary): PostRaceAnalysisReport {
    const winner = summary.standings[0];
    const runnerUp = summary.standings[1];
    const playerEntry = summary.standings.find((s) => s.isPlayer) ?? winner;

    const horseName = playerEntry?.horseName ?? 'Temsilcimiz';
    const jockeyName = playerEntry?.jockeyName ?? 'Jokeyi';
    const winnerName = winner?.horseName ?? horseName;
    const rank = summary.playerRank;
    const maxSpd = summary.maxSpeedKmh.toFixed(1);
    const avgSpd = summary.avgSpeedKmh.toFixed(1);
    const finishClock = formatRaceTime(summary.totalTimeSec, 2);
    const finishSpoken = formatRaceTimeSpoken(summary.totalTimeSec);
    const gapWinnerSec = summary.gapToWinnerSec;
    const winMarginText = formatSecMarginTurkish(summary.photoFinishMarginSec);
    const gapToWinnerText = formatSecMarginTurkish(gapWinnerSec);
    const weatherClause = formatWeatherTurkish(summary.weather);
    const grade = computeTacticalGrade(summary);
    const victoryStyle = resolveVictoryStyle(summary);

    const highlights: string[] = [];
    if (rank === 1 && summary.isNewRecord) {
      highlights.push(
        `REKOR! ${horseName} ${summary.distanceMeters}m pist rekorunu ${finishClock} ile kırdı!`
      );
    } else if (rank === 1) {
      highlights.push(
        summary.isPhotoFinish
          ? `${horseName}, fotofinişte ${winMarginText} birinciliği kaptı.`
          : `${horseName}, ${winMarginText} net üstünlükle potoyu önde geçti.`
      );
    } else if (rank === 2 && summary.isPhotoFinish) {
      highlights.push(
        `${horseName}, kazanan ${winnerName}'in yalnızca ${gapToWinnerText} gerisinde fotofiniş ikincisi oldu.`
      );
    } else {
      highlights.push(
        `${horseName} ${summary.distanceMeters}m koşuyu ${rank}. sırada (+${gapWinnerSec.toFixed(2)}s) tamamladı.`
      );
    }

    const passedLast400 = summary.passedInLast400 ?? 0;
    if (passedLast400 >= 2) {
      highlights.push(`Son 400 metrede ${passedLast400} rakibini geride bıraktı.`);
    }
    if (summary.perfectRhythmRate >= 58) {
      highlights.push(
        `%${summary.perfectRhythmRate} tam ritim isabeti ve %${summary.avgHarmony} at-jokey uyumu yakalandı.`
      );
    } else {
      highlights.push(
        `Azami ${maxSpd} km/sa (ort. ${avgSpd} km/sa) hıza ulaştı; ${summary.sprintsUsed} sprint kullandı.`
      );
    }

    if (summary.remainingStamina <= 8 && rank > 1) {
      highlights.push(`Son metrede stamina %${summary.remainingStamina}'e düştü; sprint zamanlaması kritikti.`);
    } else if (summary.remainingStamina >= 35 && rank > 2) {
      highlights.push(`Poto geçilirken %${summary.remainingStamina} enerji rezervi elde kaldı.`);
    } else if (summary.contactCount >= 4) {
      highlights.push(`Kalabalık trafikte ${summary.contactCount} temas yaşayarak ritim kaybetti.`);
    } else if (weatherClause) {
      highlights.push(`${weatherClause[0].toUpperCase()}${weatherClause.slice(1)} dengesini korudu.`);
    }

    let dominantFactor: PostRaceDominantFactor = 'steady_effort';
    let emotion: PostRaceEmotionTone = 'focused';
    let intensity = 0.76;
    let headline = '';
    let spikerDialogue = '';

    const trophyTag = summary.trophyWon ? ` ${summary.trophyWon} kupası da tarihe kazındı!` : '';

    if (rank === 1 && victoryStyle === 'record_breaker') {
      dominantFactor = 'record_triumph';
      emotion = 'victory_record';
      intensity = 0.96;
      headline = `YENİ PİST REKORU! ${horseName} Tarih Yazdı`;
      spikerDialogue =
        `Pist rekoru kırıldı! ${horseName}, ${summary.hippodromeName} pistinde ${finishSpoken} dereceyle ${winMarginText} birinciliğe uzandı.${trophyTag}`;
    } else if (rank === 1 && (victoryStyle === 'photo_cliffhanger' || summary.isPhotoFinish)) {
      dominantFactor = 'photo_triumph';
      emotion = 'victory_photo';
      intensity = 0.95;
      headline = `${horseName} ile Kıl Payı Fotofiniş Zaferi`;
      const rivalClause = runnerUp ? `${runnerUp.horseName} önünde ` : '';
      spikerDialogue =
        `Fotofiniş zaferi! ${horseName}, ${rivalClause}${winMarginText} ve ${finishSpoken} dereceyle kazandı.${trophyTag}`;
    } else if (rank === 1 && (victoryStyle === 'dominant_runaway' || summary.photoFinishMarginSec >= 0.42)) {
      dominantFactor = 'dominant_win';
      emotion = 'victory_dominant';
      intensity = 0.89;
      headline = `${horseName} Açık Ara Farkla Pistin Hakimi`;
      spikerDialogue =
        `${horseName}, ${jockeyName} idaresinde ${winMarginText} ve ${finishSpoken} dereceyle net kazandı.${trophyTag}`;
    } else if (rank === 1 && passedLast400 >= 2) {
      dominantFactor = 'late_surge';
      emotion = 'victory_dominant';
      intensity = 0.88;
      headline = `${horseName} Son Düzlükte Müthiş Geri Döndü`;
      spikerDialogue =
        `${horseName} son dört yüz metrede ${passedLast400} rakibini geçip ${finishSpoken} dereceyle birinciliği aldı.${trophyTag}`;
    } else if (rank === 1) {
      dominantFactor = 'dominant_win';
      emotion = 'victory_dominant';
      intensity = 0.86;
      headline = `${horseName} Pistin Hakimi Oldu`;
      spikerDialogue =
        `${horseName}, ${summary.distanceMeters} metreyi ${finishSpoken} sürede ${winMarginText} kazandı.${trophyTag}`;
    } else if (rank === 2 && summary.isPhotoFinish) {
      dominantFactor = 'late_surge';
      emotion = 'victory_photo';
      intensity = 0.89;
      headline = `${horseName} Fotoda Kıl Payı İkinci`;
      spikerDialogue =
        `Kıl payı ikinci! ${horseName}, ${winnerName} arkasında ${gapToWinnerText} çizgiyi geçti.`;
    } else if (summary.remainingStamina <= 8) {
      dominantFactor = 'stamina_fade';
      emotion = 'charged';
      intensity = 0.77;
      headline = `${horseName} Yüksek Tempoda Nefessiz Kaldı`;
      spikerDialogue =
        `${winnerName} kazandı; ${horseName} enerjisi tükenince ${rank}. sırada bitirdi.`;
    } else if (summary.contactCount >= 4) {
      dominantFactor = 'traffic_battle';
      emotion = 'focused';
      intensity = 0.75;
      headline = `${horseName} Yoğun Kulvar Trafiğine Takıldı`;
      spikerDialogue =
        `${winnerName} kazandı; kalabalıkta kalan ${horseName} yarışı ${rank}. bitirdi.`;
    } else if (rank <= 3 && passedLast400 >= 2) {
      dominantFactor = 'late_surge';
      emotion = 'charged';
      intensity = 0.82;
      headline = `${horseName} Son Atakla Podyuma Çıktı`;
      spikerDialogue =
        `${horseName} son atakla ${passedLast400} safkanı geçip ${rank}. oldu.`;
    } else if (summary.perfectRhythmRate >= 65) {
      dominantFactor = 'rhythm_mastery';
      emotion = 'focused';
      intensity = 0.76;
      headline = `${horseName} Yüksek Ritim Uyumuyla İstikrarlı Koştu`;
      spikerDialogue =
        `${winnerName} birinciliği alırken ${horseName} ${finishSpoken} dereceyle ${rank}. sırayı aldı.`;
    } else {
      dominantFactor = 'steady_effort';
      emotion = 'focused';
      intensity = 0.74;
      headline = `${horseName} için Koşu Karnesi (${rank}. Sıra)`;
      spikerDialogue =
        `${winnerName} kazandı; ${horseName} ${finishSpoken} dereceyle ${rank}. oldu.`;
    }

    return {
      headline,
      spikerDialogue,
      playerHighlights: highlights.slice(0, 4),
      tacticalGrade: grade,
      dominantFactor,
      victoryStyle,
      emotion,
      intensity,
    };
  }
}

export function analyzeRacePerformance(summary: RaceResultSummary): PostRaceAnalysisReport {
  return PostRaceAnalysisEngine.analyze(summary);
}
