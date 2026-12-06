import { GameHorsePhysicsState } from './gamePhysics';
import { GameRaceSnapshot } from './gameTypes';
import { TRACK_FINISH_S } from './racePhysics';

export type CommentaryUrgency = 'normal' | 'high' | 'climax';

export interface CommentaryCall {
  text: string;
  urgency: CommentaryUrgency;
}

function formatRunnerCall(h: GameHorsePhysicsState): string {
  return `${h.entry.horse.startNumber} numaralı ${h.entry.horse.name}`;
}

function describeConditionAdjective(trackCondition: string): string {
  const u = (trackCondition || '').toLocaleUpperCase('tr-TR');
  if (u.includes('AĞIR') || u.includes('AGIR')) return 'ağır';
  if (u.includes('ISLAK') || u.includes('YAĞMUR')) return 'ıslak';
  if (u.includes('YUMUŞAK') || u.includes('NEMLİ')) return 'yumuşak';
  return 'normal';
}

function describeStyleHint(h: GameHorsePhysicsState): string {
  if (h.runningStyle === 'Önde') return 'ön grupta tempo kuruyor';
  if (h.runningStyle === 'Takipçi') return 'ön grubun hemen ensesinde yer tutuyor';
  return 'gerilerden sabırla sprint anını kolluyor';
}

/**
 * Pure deterministic, zero-AI broadcast Turkish horse-racing caller.
 * Generates vivid TJK-style live track calls synced to exact distance poles,
 * track conditions, jockey tactics, overtakes, pace duels, and photo finishes.
 */
export function generateGameCommentaryEvent(params: {
  snapshot: GameRaceSnapshot;
  ranked: GameHorsePhysicsState[];
  leaderProgress: number;
  elapsedRaceSec: number;
  frontPaceDuel: boolean;
  milestones: Set<string>;
  playerTempoTriggered: '' | 'MÜKEMMEL' | 'İYİ' | 'ERKEN';
  playerSprintTriggered: boolean;
  playerReleaseSprintTriggered: boolean;
}): CommentaryCall | null {
  const {
    snapshot,
    ranked,
    leaderProgress,
    elapsedRaceSec,
    frontPaceDuel,
    milestones,
    playerTempoTriggered,
    playerSprintTriggered,
    playerReleaseSprintTriggered,
  } = params;

  const leader = ranked[0];
  if (!leader) return null;
  const second = ranked[1];
  const third = ranked[2];
  const player = ranked.find((r) => r.isPlayer);
  const dist = snapshot.distanceMeters || 1400;
  const condAdj = describeConditionAdjective(snapshot.trackCondition);
  const surf = (snapshot.surfaceLabel || snapshot.surfaceType || 'Kum').toLocaleLowerCase('tr-TR');

  // 1. Start Gate Break
  if (!milestones.has('start') && leaderProgress > 0.015) {
    milestones.add('start');
    if (player && player.rank <= 2) {
      return {
        urgency: 'high',
        text: `${snapshot.hippodromeName} ${snapshot.raceNumber}. Koşu'da start verildi! ${formatRunnerCall(player)} (${player.entry.horse.jockey}) harika bir çıkışla öne fırladı!`,
      };
    }
    return {
      urgency: 'high',
      text: `${snapshot.hippodromeName} ${snapshot.raceNumber}. Koşu ${dist} metre ${condAdj} ${surf} pistte başladı! Çıkışla liderliği ${formatRunnerCall(leader)} (${leader.entry.horse.jockey}) aldı.`,
    };
  }

  // 2. Finish Line / Photo Finish Call
  if (!milestones.has('finish') && leader.finished) {
    milestones.add('finish');
    const isPhoto =
      second &&
      second.finished &&
      Math.abs((second.finishTimeMs || 0) - (leader.finishTimeMs || 0)) < 110;
    if (isPhoto && second) {
      return {
        urgency: 'climax',
        text: `Foto finiş! ${formatRunnerCall(leader)} (${leader.entry.horse.jockey}) dışındaki ${second.entry.horse.startNumber} numaralı ${second.entry.horse.name} önünde burun/baş farkıyla aynayı önde geçiyor!`,
      };
    }
    const marginText = second ? `${second.marginLabel} farkla` : 'rahat bir şekilde';
    return {
      urgency: 'climax',
      text: `${snapshot.hippodromeName} ${snapshot.raceNumber}. Koşu sona erdi! ${formatRunnerCall(leader)}, jokeyi ${leader.entry.horse.jockey} ile ${marginText} potoyu önde geçiyor!`,
    };
  }

  // 3. Final 100m Climax Duel
  if (!milestones.has('final100') && leaderProgress > 0.925 && second) {
    milestones.add('final100');
    const gap = leader.s - second.s;
    if (gap < 2.8) {
      return {
        urgency: 'climax',
        text: `Son 100 metrede nefesler tutuldu! ${formatRunnerCall(leader)} ile ${formatRunnerCall(second)} omuz omuza aynaya uzanıyor!`,
      };
    }
  }

  // 4. Final 200m Pole
  if (!milestones.has('final200') && leaderProgress > 0.845) {
    milestones.add('final200');
    const closeFight = second && leader.s - second.s < 4.8;
    if (closeFight && second) {
      return {
        urgency: 'climax',
        text: `Son 200 metre direği geçildi! İçeride ${formatRunnerCall(leader)}, dışarıdan ${formatRunnerCall(second)} (${second.entry.horse.jockey}) başa baş birincilik mücadelesi veriyor!`,
      };
    }
    const thirdHint = third ? `, üçüncülükte ${third.entry.horse.startNumber} numaralı ${third.entry.horse.name}` : '';
    return {
      urgency: 'high',
      text: `Son 200 geçilirken ${formatRunnerCall(leader)} farkı açmaya çalışıyor; takipte ${second ? formatRunnerCall(second) : 'rakipleri'}${thirdHint}!`,
    };
  }

  // 5. Final 400m Home Straight Pole
  if (!milestones.has('straight400') && leaderProgress > 0.665) {
    milestones.add('straight400');
    const poleLabel = dist >= 1000 ? 'Son 400 metre' : 'Son düzlük';
    const closer =
      ranked.find((r) => r.rank >= 2 && r.rank <= 6 && r.runningStyle === 'Sondan') ||
      (player && player.rank >= 2 && player.rank <= 5 ? player : null) ||
      second;
    if (closer && closer.entry.horse.id !== leader.entry.horse.id) {
      return {
        urgency: 'high',
        text: `${poleLabel} tabelası geçildi! ${formatRunnerCall(leader)} önde, dış kulvardan ${formatRunnerCall(closer)} (${closer.entry.horse.jockey}) kuvvetli sprintiyle geliyor!`,
      };
    }
    return {
      urgency: 'high',
      text: `${poleLabel}! ${formatRunnerCall(leader)} ${condAdj} ${surf} pistte liderliğini koruyarak son düzlüğe çıktı!`,
    };
  }

  // 6. Final Turn (Viraj)
  if (!milestones.has('turn') && leaderProgress > 0.48) {
    milestones.add('turn');
    const challenger = ranked.find((r) => r.rank >= 2 && r.rank <= 4);
    if (challenger) {
      const railInfo = challenger.lateral < leader.lateral ? 'iç kulvardan' : 'dış kulvardan';
      return {
        urgency: 'normal',
        text: `Son viraj ${condAdj} zeminde dönülüyor! ${formatRunnerCall(leader)} lider, ${railInfo} ${formatRunnerCall(challenger)} (${challenger.entry.horse.jockey}) sıkıştırıyor.`,
      };
    }
    return {
      urgency: 'normal',
      text: `Son viraj dönülürken ${formatRunnerCall(leader)} temposunu bozmadan önde kalmayı başarıyor.`,
    };
  }

  // 7. Pace Duel in Backstretch
  if (!milestones.has('pace_duel') && frontPaceDuel && leaderProgress > 0.28 && leaderProgress < 0.52 && second) {
    milestones.add('pace_duel');
    const closer = ranked.find((r) => r.runningStyle === 'Sondan' && r.rank >= 3);
    return {
      urgency: 'high',
      text: `Ön grupta ${leader.entry.horse.name} ve ${second.entry.horse.name} arasında sert tempo düellosu! ${
        closer
          ? `${closer.entry.horse.startNumber} numaralı ${closer.entry.horse.name} geride güç biriktiriyor.`
          : 'Arkadan gelen sprinter safkanlar için fırsat doğabilir!'
      }`,
    };
  }

  // 8. Backstretch / Real Distance Milestone
  if (!milestones.has('backstretch') && leaderProgress > 0.23) {
    milestones.add('backstretch');
    const remM = Math.max(400, Math.round((dist * (1 - leaderProgress)) / 100) * 100);
    const wt = Math.round(leader.entry.horse.weight || 56);
    return {
      urgency: 'normal',
      text: `Son ${remM} metreye doğru karşı düzlük geçiliyor. ${wt} kilo ile koşan ${formatRunnerCall(leader)} önde; ${
        second ? `${formatRunnerCall(second)} ${describeStyleHint(second)}.` : 'tempo oldukça düzenli.'
      }`,
    };
  }

  // 9. Player Tactical Surge Callout (spaced out to avoid clutter)
  if (
    player &&
    !player.finished &&
    leaderProgress > 0.16 &&
    leaderProgress < 0.9 &&
    (playerTempoTriggered === 'MÜKEMMEL' || playerSprintTriggered || playerReleaseSprintTriggered)
  ) {
    const tacBucket = `player_tac:${Math.floor(elapsedRaceSec / 6.5)}`;
    if (!milestones.has(tacBucket)) {
      milestones.add(tacBucket);
      if (player.rank <= 3) {
        return {
          urgency: 'high',
          text: `${formatRunnerCall(player)} (${player.entry.horse.jockey}) ritmi yakaladı, ${
            player.lateral < 3.6 ? 'iç kulvardan' : 'açıktan'
          } öne doğru müthiş ivmeleniyor!`,
        };
      }
      if (playerSprintTriggered) {
        return {
          urgency: 'normal',
          text: `${player.entry.horse.jockey}, ${formatRunnerCall(player)} ile sprint emrini verdi; aradaki farkı eritmeye çalışıyor!`,
        };
      }
    }
  }

  // 10. Lead Change Callout
  if (leaderProgress > 0.08 && leaderProgress < 0.94 && !leader.finished) {
    const leadKey = `lead_id:${leader.entry.horse.id}`;
    let prevLeadKey: string | null = null;
    milestones.forEach((m) => {
      if (m.startsWith('lead_id:')) prevLeadKey = m;
    });
    if (!prevLeadKey) {
      milestones.add(leadKey);
    } else if (prevLeadKey !== leadKey) {
      const bucket = `lead_cd:${Math.floor(elapsedRaceSec / 4)}`;
      if (!milestones.has(bucket)) {
        milestones.delete(prevLeadKey);
        milestones.add(leadKey);
        milestones.add(bucket);
        const remMeters = Math.max(50, Math.round(dist * (1 - leader.s / TRACK_FINISH_S)));
        return {
          urgency: 'high',
          text: `Liderlik el değiştirdi! Son ${remMeters} metrede ${formatRunnerCall(leader)} (${leader.entry.horse.jockey}) ön sırayı devralıyor!`,
        };
      }
    }
  }

  return null;
}
