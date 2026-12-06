import {
  ArchivedRacePrediction,
  EmpiricalEntityPriors,
  EntityEmpiricalStat,
  GanyanBotCacheEntry,
  Hippodrome,
  Horse,
  Race,
} from '../types';
import {
  buildEmpiricalEntityPriorsFromBuckets,
  EmpiricalCounterBucket,
  normalizeEmpiricalEntityKey,
} from './raceIntelligence';

export interface HorseArchiveAppearance {
  archiveId: string;
  raceDate: string;
  raceDateFormatted: string;
  hippodromeKey: string;
  hippodromeName: string;
  raceNumber: number;
  distanceMeters: number;
  surface: string;
  predictedRank: number | null;
  predictedScore: number | null;
  officialRank: number | null;
  ganyan: number | null;
  botTag?: string | null;
}

export interface TrackSurfaceHistoryStat {
  key: string;
  label: string;
  racesAnalyzed: number;
  top1Wins: number;
  top1Places: number;
  top1WinRatePct: number;
  top1PlaceRatePct: number;
  top3CoveragePct: number;
  upsetCount: number;
  upsetRatePct: number;
  avgWinnerGanyan: number;
}

export interface HistoricalArchiveKnowledge {
  totalRacesAnalyzed: number;
  totalFinishedDays: number;
  empiricalPriors: EmpiricalEntityPriors;
  overall: TrackSurfaceHistoryStat;
  byHippoSurface: Record<string, TrackSurfaceHistoryStat>;
  byHorseName: Record<string, HorseArchiveAppearance[]>;
  byHorseId: Record<string, HorseArchiveAppearance[]>;
}

function normHorseToken(name: string | undefined | null): string {
  return String(name || '')
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]/g, '');
}

function normSurfaceToken(surface: string): string {
  const s = String(surface || '').toLocaleUpperCase('tr-TR');
  if (s.includes('ÇİM') || s.includes('CIM')) return 'ÇİM';
  if (s.includes('SENTETİK') || s.includes('SENTETIK')) return 'SENTETİK';
  return 'KUM';
}

function formatYmdShort(ymd: string): string {
  if (!/^\d{8}$/.test(ymd)) return ymd;
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;
}

/**
 * Derive empirical jockey priors strictly from historical archived races before `beforeDateYmd`.
 * Uses officialTop6 + predicted non-placed starters per race (deduplicated) with zero future leakage.
 */
export function deriveArchiveEmpiricalPriors(
  archives: ArchivedRacePrediction[],
  beforeDateYmd?: string
): EmpiricalEntityPriors {
  const jockeyCounts = new Map<string, EmpiricalCounterBucket>();
  const trainerCounts = new Map<string, EmpiricalCounterBucket>();
  const sireCounts = new Map<string, EmpiricalCounterBucket>();

  let sampleRaces = 0;

  for (const arc of archives) {
    if (!arc || !arc.hasOfficialResults || !arc.raceDate) continue;
    if (beforeDateYmd && arc.raceDate >= beforeDateYmd) continue;
    sampleRaces += 1;

    const seenRunners = new Set<string>();

    const recordJockeyStart = (
      rawJockey: string,
      officialRank: number | null | undefined,
      runnerKey: string
    ) => {
      const cleanKey = normalizeEmpiricalEntityKey(rawJockey);
      if (!cleanKey || cleanKey === 'belirsiz' || cleanKey === 'bilgi yok') return;
      if (seenRunners.has(runnerKey)) return;
      seenRunners.add(runnerKey);

      const mapKey = `name:${cleanKey}`;
      const existing = jockeyCounts.get(mapKey) || {
        label: rawJockey,
        starts: 0,
        wins: 0,
        top3: 0,
      };
      existing.starts += 1;
      if (officialRank === 1) existing.wins += 1;
      if (officialRank && officialRank >= 1 && officialRank <= 3) existing.top3 += 1;
      jockeyCounts.set(mapKey, existing);
    };

    (arc.officialTop6 || []).forEach((off) => {
      const runnerKey = off.horseId || `no_${off.startNumber}`;
      recordJockeyStart(off.jockey, off.rank, runnerKey);
    });

    (arc.top4Predictions || []).forEach((pred) => {
      const runnerKey = pred.horseId || `no_${pred.startNumber}`;
      recordJockeyStart(pred.jockey, pred.officialRank, runnerKey);
    });
  }

  return buildEmpiricalEntityPriorsFromBuckets(
    jockeyCounts,
    trainerCounts,
    sireCounts,
    sampleRaces
  );
}

function mergeEntityMap(
  primary: Record<string, EntityEmpiricalStat> | undefined,
  secondary: Record<string, EntityEmpiricalStat> | undefined,
  baselineTop3: number,
  priorStrength: number
): Record<string, EntityEmpiricalStat> {
  const out: Record<string, EntityEmpiricalStat> = { ...(primary || {}) };
  if (!secondary) return out;

  Object.entries(secondary).forEach(([k, sec]) => {
    const pri = out[k];
    if (!pri) {
      out[k] = sec;
      return;
    }
    // Combine primary (recent walk-forward window) and archive history softly when archive adds coverage
    const totalStarts = Math.max(pri.starts, sec.starts);
    const blendedWins = pri.starts >= sec.starts ? pri.wins : Math.round((pri.wins + sec.wins) / 2);
    const blendedTop3 = pri.starts >= sec.starts ? pri.top3 : Math.round((pri.top3 + sec.top3) / 2);
    const shrunkTop3 = (blendedTop3 + priorStrength * baselineTop3) / (totalStarts + priorStrength);
    out[k] = {
      key: k,
      label: pri.label || sec.label,
      starts: totalStarts,
      wins: blendedWins,
      top3: blendedTop3,
      winRatePct: Number(((blendedWins / Math.max(1, totalStarts)) * 100).toFixed(1)),
      top3RatePct: Number(((blendedTop3 / Math.max(1, totalStarts)) * 100).toFixed(1)),
      shrunkTop3EdgePct: Number(((shrunkTop3 - baselineTop3) * 100).toFixed(1)),
    };
  });

  return out;
}

export function mergeEmpiricalEntityPriors(
  primary?: EmpiricalEntityPriors | null,
  supplement?: EmpiricalEntityPriors | null
): EmpiricalEntityPriors | undefined {
  if (!primary && !supplement) return undefined;
  if (!primary) return supplement || undefined;
  if (!supplement) return primary;

  return {
    jockeys: mergeEntityMap(primary.jockeys, supplement.jockeys, 0.27, 8),
    trainers: mergeEntityMap(primary.trainers, supplement.trainers, 0.27, 9),
    sires: mergeEntityMap(primary.sires, supplement.sires, 0.26, 10),
    computedAtMs: Math.max(primary.computedAtMs || 0, supplement.computedAtMs || 0),
    sampleRaces: Math.max(primary.sampleRaces || 0, supplement.sampleRaces || 0),
  };
}

function buildBotPickLookup(
  botCache: Record<string, GanyanBotCacheEntry> | undefined,
  beforeDateYmd?: string
): Map<string, string> {
  const map = new Map<string, string>();
  if (!botCache) return map;

  const normalizeNo = (raw: string) => {
    const d = String(raw || '').replace(/[^\d]/g, '');
    return d ? String(Number(d)) : '';
  };

  Object.entries(botCache).forEach(([cacheKey, entry]) => {
    if (!entry || !entry.result) return;
    const dateStr = entry.dateStr || cacheKey.match(/^(20\d{6})_/)?.[1] || '';
    const hippoKey = entry.hippoKey || cacheKey.match(/^20\d{6}_([a-zA-Z0-9-]+)_/)?.[1] || '';
    if (!dateStr || !hippoKey) return;
    if (beforeDateYmd && dateStr >= beforeDateYmd) return;

    if (entry.mode === 'altili') {
      const banko = entry.result.banko;
      if (banko?.raceNumber && banko?.startNumber) {
        const bNo = normalizeNo(banko.startNumber);
        if (bNo) map.set(`${dateStr}_${hippoKey}_R${banko.raceNumber}_${bNo}`, 'AI Banko');
      }
      const surprise = entry.result.surpriseAlert;
      if (surprise?.raceNumber && surprise?.startNumber) {
        const sNo = normalizeNo(surprise.startNumber);
        const sKey = `${dateStr}_${hippoKey}_R${surprise.raceNumber}_${sNo}`;
        if (sNo && !map.has(sKey)) {
          map.set(sKey, 'AI Sürpriz');
        }
      }
      (entry.result.ekonomikLegs || []).forEach((leg) => {
        const prefix = `${dateStr}_${hippoKey}_R${leg.raceNumber}_`;
        (leg.startNumbers || []).forEach((rawNo, idx) => {
          const no = normalizeNo(rawNo);
          if (no && !map.has(`${prefix}${no}`)) {
            map.set(`${prefix}${no}`, idx === 0 ? 'AI Ekonomik #1' : 'AI Şablon');
          }
        });
      });
    } else if (entry.mode === 'race') {
      const prefix = `${dateStr}_${hippoKey}_R${entry.raceNumber}_`;
      (entry.result.rankedPicks || []).forEach((p, idx) => {
        const no = normalizeNo(p.startNumber);
        if (no) {
          map.set(`${prefix}${no}`, p.tag ? `AI ${p.tag}` : idx === 0 ? 'AI #1' : `AI #${idx + 1}`);
        }
      });
    }
  });

  return map;
}

export function buildHistoricalArchiveKnowledge(
  archives: ArchivedRacePrediction[],
  botCache?: Record<string, GanyanBotCacheEntry>,
  beforeDateYmd?: string
): HistoricalArchiveKnowledge {
  const finishedDays = new Set<string>();
  const botPickLookup = buildBotPickLookup(botCache, beforeDateYmd);

  const byHippoAccumulator = new Map<
    string,
    {
      label: string;
      races: number;
      top1Wins: number;
      top1Places: number;
      top3CoveredSum: number;
      upsets: number;
      winnerGanyanSum: number;
      winnerGanyanCount: number;
    }
  >();

  let totalRaces = 0;
  let totalWins = 0;
  let totalPlaces = 0;
  let totalTop3Sum = 0;
  let totalUpsets = 0;
  let totalGanyanSum = 0;
  let totalGanyanCount = 0;

  const byHorseName: Record<string, HorseArchiveAppearance[]> = {};
  const byHorseId: Record<string, HorseArchiveAppearance[]> = {};

  const sorted = [...archives]
    .filter((a) => {
      if (!a || !a.raceDate) return false;
      if (beforeDateYmd && a.raceDate >= beforeDateYmd) return false;
      return true;
    })
    .sort((a, b) => b.raceDate.localeCompare(a.raceDate));

  for (const arc of sorted) {
    if (arc.hasOfficialResults) {
      finishedDays.add(arc.raceDate);
      totalRaces += 1;
      if (arc.top1WinHit) totalWins += 1;
      if (arc.top1PlaceHit) totalPlaces += 1;
      totalTop3Sum += Number(arc.top3InTop4Count || 0);

      const winner = (arc.officialTop6 || []).find((o) => o.rank === 1);
      const isUpset = Boolean(winner && ((winner.agfRank && winner.agfRank >= 4) || winner.ganyan >= 7));
      if (isUpset) totalUpsets += 1;
      if (winner && winner.ganyan > 0) {
        totalGanyanSum += winner.ganyan;
        totalGanyanCount += 1;
      }

      const surfTok = normSurfaceToken(arc.surface);
      const bucketKey = `${arc.hippodromeKey}__${surfTok}`;
      const existing = byHippoAccumulator.get(bucketKey) || {
        label: `${arc.hippodromeName} · ${surfTok}`,
        races: 0,
        top1Wins: 0,
        top1Places: 0,
        top3CoveredSum: 0,
        upsets: 0,
        winnerGanyanSum: 0,
        winnerGanyanCount: 0,
      };
      existing.races += 1;
      if (arc.top1WinHit) existing.top1Wins += 1;
      if (arc.top1PlaceHit) existing.top1Places += 1;
      existing.top3CoveredSum += Number(arc.top3InTop4Count || 0);
      if (isUpset) existing.upsets += 1;
      if (winner && winner.ganyan > 0) {
        existing.winnerGanyanSum += winner.ganyan;
        existing.winnerGanyanCount += 1;
      }
      byHippoAccumulator.set(bucketKey, existing);
    }

    // Index individual horse appearances (both top4 predictions and official top6 finishes)
    const perRaceSeen = new Set<string>();
    const officialByKey = new Map<string, { rank: number; ganyan: number }>();
    (arc.officialTop6 || []).forEach((off) => {
      const k = off.horseId || normHorseToken(off.name);
      officialByKey.set(k, { rank: off.rank, ganyan: off.ganyan });
      if (off.startNumber) officialByKey.set(`no_${off.startNumber}`, { rank: off.rank, ganyan: off.ganyan });
    });

    const addAppearance = (
      horseId: string,
      name: string,
      startNumber: string,
      predictedRank: number | null,
      predictedScore: number | null,
      officialRank: number | null,
      ganyan: number | null
    ) => {
      const nameTok = normHorseToken(name);
      if (!nameTok) return;
      const dedupeKey = `${arc.archiveId}_${nameTok}`;
      if (perRaceSeen.has(dedupeKey)) return;
      perRaceSeen.add(dedupeKey);

      const noClean = String(parseInt(startNumber, 10) || '').trim();
      const botTag = noClean
        ? botPickLookup.get(`${arc.raceDate}_${arc.hippodromeKey}_R${arc.raceNumber}_${noClean}`) || null
        : null;

      const row: HorseArchiveAppearance = {
        archiveId: arc.archiveId,
        raceDate: arc.raceDate,
        raceDateFormatted: arc.raceDateFormatted || formatYmdShort(arc.raceDate),
        hippodromeKey: arc.hippodromeKey,
        hippodromeName: arc.hippodromeName,
        raceNumber: arc.raceNumber,
        distanceMeters: arc.distanceMeters,
        surface: arc.surface,
        predictedRank,
        predictedScore,
        officialRank,
        ganyan,
        botTag,
      };

      if (!byHorseName[nameTok]) byHorseName[nameTok] = [];
      byHorseName[nameTok].push(row);

      if (horseId && horseId !== '0' && !horseId.includes('_R')) {
        if (!byHorseId[horseId]) byHorseId[horseId] = [];
        byHorseId[horseId].push(row);
      }
    };

    (arc.top4Predictions || []).forEach((p) => {
      const off =
        officialByKey.get(p.horseId) ||
        officialByKey.get(`no_${p.startNumber}`) ||
        null;
      addAppearance(
        p.horseId,
        p.name,
        p.startNumber,
        p.rank,
        p.score,
        p.officialRank ?? off?.rank ?? null,
        off?.ganyan ?? null
      );
    });

    (arc.officialTop6 || []).forEach((o) => {
      addAppearance(
        o.horseId,
        o.name,
        o.startNumber,
        o.appPredRank ?? null,
        o.appScore ?? null,
        o.rank,
        o.ganyan > 0 ? o.ganyan : null
      );
    });
  }

  const byHippoSurface: Record<string, TrackSurfaceHistoryStat> = {};
  byHippoAccumulator.forEach((b, k) => {
    const denom = Math.max(1, b.races);
    byHippoSurface[k] = {
      key: k,
      label: b.label,
      racesAnalyzed: b.races,
      top1Wins: b.top1Wins,
      top1Places: b.top1Places,
      top1WinRatePct: Number(((b.top1Wins / denom) * 100).toFixed(1)),
      top1PlaceRatePct: Number(((b.top1Places / denom) * 100).toFixed(1)),
      top3CoveragePct: Number(((b.top3CoveredSum / (denom * 3)) * 100).toFixed(1)),
      upsetCount: b.upsets,
      upsetRatePct: Number(((b.upsets / denom) * 100).toFixed(1)),
      avgWinnerGanyan: b.winnerGanyanCount > 0 ? Number((b.winnerGanyanSum / b.winnerGanyanCount).toFixed(2)) : 0,
    };
  });

  const overallDenom = Math.max(1, totalRaces);
  const overall: TrackSurfaceHistoryStat = {
    key: 'ALL',
    label: 'Tüm Arşiv (365 Gün)',
    racesAnalyzed: totalRaces,
    top1Wins: totalWins,
    top1Places: totalPlaces,
    top1WinRatePct: Number(((totalWins / overallDenom) * 100).toFixed(1)),
    top1PlaceRatePct: Number(((totalPlaces / overallDenom) * 100).toFixed(1)),
    top3CoveragePct: Number(((totalTop3Sum / (overallDenom * 3)) * 100).toFixed(1)),
    upsetCount: totalUpsets,
    upsetRatePct: Number(((totalUpsets / overallDenom) * 100).toFixed(1)),
    avgWinnerGanyan: totalGanyanCount > 0 ? Number((totalGanyanSum / totalGanyanCount).toFixed(2)) : 0,
  };

  return {
    totalRacesAnalyzed: totalRaces,
    totalFinishedDays: finishedDays.size,
    empiricalPriors: deriveArchiveEmpiricalPriors(archives, beforeDateYmd),
    overall,
    byHippoSurface,
    byHorseName,
    byHorseId,
  };
}

export function getHorseArchiveAppearances(
  horse: Pick<Horse, 'id' | 'name'>,
  knowledge: HistoricalArchiveKnowledge | null | undefined,
  beforeDateYmd?: string
): HorseArchiveAppearance[] {
  if (!knowledge || !horse) return [];
  const byId = horse.id ? knowledge.byHorseId[horse.id] || [] : [];
  const byName = knowledge.byHorseName[normHorseToken(horse.name)] || [];
  const combinedMap = new Map<string, HorseArchiveAppearance>();
  [...byId, ...byName].forEach((row) => {
    if (beforeDateYmd && row.raceDate >= beforeDateYmd) return;
    combinedMap.set(`${row.archiveId}_${row.raceNumber}`, row);
  });
  return Array.from(combinedMap.values()).sort((a, b) => b.raceDate.localeCompare(a.raceDate));
}

/**
 * Builds concise, strictly causal (past dates < hippo.date only) Turkish historical context lines
 * to inject into GanyanBot AI prompts so past predictions & outcomes actively guide future AI picks.
 */
export function buildBotHistoricalContextLines(
  hippo: Hippodrome,
  targetRaces: Race[],
  archives: ArchivedRacePrediction[],
  botCache?: Record<string, GanyanBotCacheEntry>
): string[] {
  if (!hippo || !targetRaces.length || !archives.length) return [];
  const knowledge = buildHistoricalArchiveKnowledge(archives, botCache, hippo.date);
  if (knowledge.totalRacesAnalyzed === 0) return [];

  const lines: string[] = [];
  const ov = knowledge.overall;
  lines.push(
    `1 Yıllık Arşiv Özeti (${knowledge.totalFinishedDays} gün, ${ov.racesAnalyzed} koşu): Top-1 kazanma %${ov.top1WinRatePct}, ilk-3 tabela %${ov.top1PlaceRatePct}, sürpriz oranı %${ov.upsetRatePct}, ort. ganyan ${ov.avgWinnerGanyan.toFixed(2)}.`
  );

  // Track+surface specific history if available
  const seenSurfaces = new Set<string>();
  for (const r of targetRaces) {
    const surf = normSurfaceToken(r.surfaceLabel || r.surface);
    if (seenSurfaces.has(surf)) continue;
    seenSurfaces.add(surf);
    const stat = knowledge.byHippoSurface[`${hippo.key}__${surf}`];
    if (stat && stat.racesAnalyzed >= 3) {
      lines.push(
        `${stat.label} (${stat.racesAnalyzed} koşu geçmişi): Top-1 isabet %${stat.top1WinRatePct}, sürpriz oranı %${stat.upsetRatePct}, ort. kazanan ganyan ${stat.avgWinnerGanyan.toFixed(2)}.`
      );
    }
  }

  // Highlight any runners in target races that appeared in past archived bulletins/bot analyses
  for (const r of targetRaces) {
    if (lines.length >= 13) break;
    for (const h of r.horses) {
      if (h.scratched || lines.length >= 13) continue;
      const apps = getHorseArchiveAppearances(h, knowledge, hippo.date);
      if (apps.length === 0) continue;
      const latest = apps[0];
      const predTxt = latest.predictedRank ? `Model #${latest.predictedRank}` : 'Model dışı';
      const offTxt = latest.officialRank ? `Resmi ${latest.officialRank}.` : 'Sonuçsuz';
      const gnyTxt = latest.ganyan ? ` (${latest.ganyan.toFixed(2)} gny)` : '';
      const botTxt = latest.botTag ? ` [${latest.botTag}]` : '';
      lines.push(
        `${r.number}.K #${h.startNumber} ${h.name}: ${latest.raceDateFormatted} ${latest.hippodromeName} -> ${predTxt} / ${offTxt}${gnyTxt}${botTxt}`
      );
    }
  }

  // Top empirical jockeys present in this card
  const jockeyBest = new Map<string, EntityEmpiricalStat>();
  for (const r of targetRaces) {
    for (const h of r.horses) {
      if (h.scratched) continue;
      const jk = `name:${normalizeEmpiricalEntityKey(h.jockey)}`;
      const stat = knowledge.empiricalPriors.jockeys[jk];
      if (stat && stat.starts >= 5 && stat.shrunkTop3EdgePct >= 6) {
        jockeyBest.set(stat.label, stat);
      }
    }
  }
  const topJockeys = Array.from(jockeyBest.values())
    .sort((a, b) => b.shrunkTop3EdgePct - a.shrunkTop3EdgePct)
    .slice(0, 4);
  if (topJockeys.length > 0 && lines.length < 15) {
    lines.push(
      `Arşiv Jokey Formu: ${topJockeys
        .map((j) => `${j.label} (%${j.winRatePct} win, %${j.top3RatePct} ilk-3 / ${j.starts} koşu)`)
        .join(' · ')}`
    );
  }

  return lines.slice(0, 15);
}
