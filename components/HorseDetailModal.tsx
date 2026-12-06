import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Gauge,
  Play,
  Sparkles,
  Star,
  Swords,
  UserCheck,
  X,
} from 'lucide-react';
import { GallopRecord, Horse, PastRace, Race, SurfaceStat } from '../types';
import type { HorseArchiveAppearance } from '../services/archiveLearningService';
import {
  computePastRaceGaps,
  diffEquipment,
  filterPastRacesBeforeRace,
  formatEquipmentDisplay,
  parseCalendarDateUtcMs,
} from '../services/racingMetrics';

interface HorseDetailModalProps {
  horse: Horse | null;
  race: Race;
  history: PastRace[];
  surfaceStats: SurfaceStat[];
  gallops: GallopRecord[];
  archiveAppearances?: HorseArchiveAppearance[];
  loading: boolean;
  isStarred?: boolean;
  onToggleStar?: () => void;
  onOpenRaceProgram?: () => void;
  onSimulateRace?: () => void;
  onClose: () => void;
}

function normalizeTrName(name?: string | null): string {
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

function isSameJockeyName(galJockey?: string | null, raceJockey?: string | null): boolean {
  const g = normalizeTrName(galJockey);
  const r = normalizeTrName(raceJockey);
  if (!g || !r || g.length < 3 || r.length < 3) return false;
  if (g === r || g.includes(r) || r.includes(g)) return true;
  // Compare last token / surname + initial if formatted like "A.CELIK" vs "AHMETCELIK"
  const gTokens = String(galJockey || '')
    .trim()
    .toLocaleUpperCase('tr-TR')
    .split(/[\s.]+/)
    .filter(Boolean);
  const rTokens = String(raceJockey || '')
    .trim()
    .toLocaleUpperCase('tr-TR')
    .split(/[\s.]+/)
    .filter(Boolean);
  if (gTokens.length >= 2 && rTokens.length >= 2) {
    const gLast = normalizeTrName(gTokens[gTokens.length - 1]);
    const rLast = normalizeTrName(rTokens[rTokens.length - 1]);
    const gFirst = normalizeTrName(gTokens[0]);
    const rFirst = normalizeTrName(rTokens[0]);
    if (gLast.length >= 3 && gLast === rLast && gFirst[0] && gFirst[0] === rFirst[0]) {
      return true;
    }
  }
  return false;
}

function stripRawPaceMetrics(text: string): string {
  return text
    .replace(/[+-]?\d+(?:[.,]\d+)?\s*(?:sn\/100m|s\/100m|sn\/100|s\/100)/gi, '')
    .replace(/Y\.?\s*S800\s*:?\s*[0-9.:]+/gi, '')
    .replace(/Pist\s*ort\.?\s*fark\s*:?[^·|]*/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildPunchyHorseSummary(params: {
  horse: Horse;
  targetSurfNorm: string;
  resolvedTodayGap: number | null;
  gallops: GallopRecord[];
  addedEquip: string[];
  removedEquip: string[];
}): string[] {
  const { horse, targetSurfNorm, resolvedTodayGap, gallops, addedEquip, removedEquip } = params;
  const b = horse.scoreBreakdown;
  const exp = b?.expertPerspective;
  const sentences: string[] = [];

  // 1. Speed & Layoff/Form cycle sentence
  const cycleTag = b?.postMonthCycleTag || '';
  const speedRank = exp?.sameSurfaceSpeedRank;
  const speedTotal = exp?.sameSurfaceSpeedTotal;
  if (cycleTag === 'POST_45_2ND' || cycleTag === 'POST_45_3RD' || cycleTag === 'POST_45_PEAK_WINNER') {
    sentences.push(
      `Uzun aradan sonra yarış görerek nefesini açan safkan, en verimli form penceresine girdiği bu koşuda${
        speedRank && speedRank <= 3 ? ` ${targetSurfNorm.toLowerCase()} pistteki ilk ${speedRank} hızıyla` : ''
      } doğrudan ön plana çıkıyor.`
    );
  } else if (cycleTag === 'DINCLIK_UZMANI' || (resolvedTodayGap !== null && resolvedTodayGap >= 45)) {
    sentences.push(
      `Dinlenik çıktığı yarışlarda yüksek performans üretebilen safkan${
        speedRank && speedRank <= 3 ? `, ${targetSurfNorm.toLowerCase()} pist hız sıralamasında üst basamaklarda yer alarak` : ''
      } taze kondisyonuyla sonuca gidebilir.`
    );
  } else if (speedRank === 1) {
    sentences.push(
      `${targetSurfNorm} pist ve mesafe standardında ${
        speedTotal ? `${speedTotal} rakip içinde ` : ''
      }grubun en iyi hız verisine sahip safkanı konumunda.`
    );
  } else if (b?.standardDeltaPer100m != null && b.standardDeltaPer100m > 0.04) {
    sentences.push(
      `Koştuğu hipodrom ve pist ortalamasının belirgin şekilde üzerinde derece üreten safkan, form eğrisini yukarı taşıyor.`
    );
  } else if (b?.formTrajectoryLabel === 'Güçlü Yükseliş' || b?.formTrajectoryLabel === 'Yükselen Form') {
    sentences.push(
      `Son yarışlarında istikrarlı bir çıkış grafiği yakalayan safkan, bugünkü mesafe ve pist dengesine tam hazır görünüyor.`
    );
  } else {
    sentences.push(
      `Pist ve mesafe verileri grup ortalamasına yakın seyreden safkan, yarış içi tempo ve konum avantajı arayacak.`
    );
  }

  // 2. Own-jockey workout + H2H + equipment sentence
  const ownJockeyWork =
    Boolean(b?.workoutReadiness?.raceJockeyWorked) ||
    gallops.slice(0, 4).some((g) => isSameJockeyName(g.jockey, horse.jockey));
  const h2h = b?.h2hSummary;
  const equipNotes: string[] = [];
  if (addedEquip.length > 0) equipNotes.push(`+${addedEquip.join(', +')}`);
  if (removedEquip.length > 0) equipNotes.push(`-${removedEquip.join(', -')}`);

  if (ownJockeyWork && h2h && h2h.wins > h2h.losses) {
    sentences.push(
      `Bugünkü jokeyi ${horse.jockey} ile bizzat galop yapıp hazırlanması ve ortak koşularda rakiplerine ${h2h.wins}-${h2h.losses} üstünlük kurması güven veriyor.`
    );
  } else if (ownJockeyWork) {
    sentences.push(
      `Yarış jokeyi ${horse.jockey} eşliğinde gerçekleştirdiği son idmanıyla yarışa ciddi biçimde odaklandığını gösteriyor${
        equipNotes.length > 0 ? ` (${equipNotes.join(' / ')} takı hamlesiyle)` : ''
      }.`
    );
  } else if (h2h && h2h.wins > h2h.losses) {
    sentences.push(
      `Bugünkü rakipleriyle karşılaştığı ortak koşularda ${h2h.wins} kez önde bitirerek doğrudan güç üstünlüğü kanıtlamış durumda.`
    );
  } else if (equipNotes.length > 0) {
    sentences.push(
      `Bugünkü koşuda yapılan ${equipNotes.join(' / ')} takı değişikliğiyle daha akıcı bir yarış karakteri hedefleniyor.`
    );
  }

  // 3. Value / Saf Güç vs AGF sentence
  const fundRank = b?.fundamentalRank;
  const agfRank = horse.agfRank;
  const tag = b?.reconciliationTag;
  if (tag === 'Değerli Sürpriz') {
    sentences.push(
      `Saf Güç sıralamasında ${fundRank ? `${fundRank}.` : 'üst'} sırada çıkmasına karşın AGF desteği geri kaldığı için yüksek kazanç değeri sunuyor.`
    );
  } else if (tag === 'Şişmiş Favori Riski') {
    sentences.push(
      `Yüksek AGF oranına (${agfRank ? `${agfRank}. AGF` : 'favori'}) rağmen Saf Güç verileri rakiplerin çok geride olmadığını gösterdiğinden tek bırakırken temkinli olunmalı.`
    );
  } else if (tag === 'Onaylı Favori' || (fundRank === 1 && agfRank > 0 && agfRank <= 2)) {
    sentences.push(
      `Hem AGF'siz Saf Güç hem de piyasa güveni aynı noktada birleştiği için koşunun en sağlam banko adaylarından biri.`
    );
  } else if (typeof b?.winProbPct === 'number') {
    sentences.push(
      `Kalibre olasılık dağılımında %${b.winProbPct.toFixed(1)} kazanma şansı ve ${
        fundRank ? `${fundRank}. Saf Güç` : 'dengeli güç'
      } derecesiyle kuponlarda ciddi yer hak ediyor.`
    );
  }

  return sentences.slice(0, 3);
}

export const HorseDetailModal: React.FC<HorseDetailModalProps> = ({
  horse,
  race,
  history,
  surfaceStats,
  gallops,
  archiveAppearances = [],
  loading,
  isStarred = false,
  onToggleStar,
  onOpenRaceProgram,
  onSimulateRace,
  onClose,
}) => {
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    setShowDetails(false);
  }, [horse?.id]);

  const probRank = useMemo(() => {
    if (!horse || !race?.horses?.length) return null;
    const active = race.horses
      .filter((h) => !h.scratched)
      .slice()
      .sort((a, b) => {
        const pa = a.scoreBreakdown?.winProbPct ?? a.predictionScore ?? 0;
        const pb = b.scoreBreakdown?.winProbPct ?? b.predictionScore ?? 0;
        return pb - pa;
      });
    const idx = active.findIndex((h) => h.id === horse.id);
    return idx >= 0 ? idx + 1 : null;
  }, [horse, race?.horses]);

  if (!horse) return null;

  const targetSurface = race.surface.toUpperCase();
  const targetSurfNorm =
    targetSurface.includes('ÇİM') || targetSurface.includes('CIM')
      ? 'ÇİM'
      : targetSurface.includes('SENTETİK') || targetSurface.includes('SENTETIK')
        ? 'SENTETİK'
        : 'KUM';

  const breakdown = horse.scoreBreakdown;
  const expert = breakdown?.expertPerspective;
  const effectiveGallops = gallops.length > 0 ? gallops : horse.gallops || [];
  const targetRaceDateStr =
    race.raceDate ||
    (race.snapshotMeta?.predictionTimeIso ? race.snapshotMeta.predictionTimeIso.slice(0, 10) : undefined);
  const sortedHistory = filterPastRacesBeforeRace(history, targetRaceDateStr, race.code);
  const latestRaceTs = sortedHistory[0]
    ? parseCalendarDateUtcMs(sortedHistory[0].date) || sortedHistory[0].dateTimestamp || 0
    : 0;

  // Exact UTC calendar-day gaps between today's race and consecutive past starts
  const { daysToTargetRace: todayGapDays, gapsBeforeEachStart: raceGaps } = computePastRaceGaps(
    sortedHistory,
    targetRaceDateStr
  );
  const resolvedTodayGap =
    todayGapDays !== null ? todayGapDays : horse.daysSinceLastRace > 0 ? horse.daysSinceLastRace : null;

  // Compute chronological 1+ month (>= 30g) post-break start index for each past race (oldest -> newest)
  const postMonthStepByRow: Array<number> = new Array(sortedHistory.length).fill(0);
  {
    let activeStep = 0;
    for (let idx = sortedHistory.length - 1; idx >= 0; idx--) {
      const g = raceGaps[idx];
      if (g !== null && g >= 30) {
        activeStep = 0;
      } else if (g !== null && g < 30) {
        const prevIdx = idx + 1;
        const prevGap = prevIdx < raceGaps.length ? raceGaps[prevIdx] : null;
        if (prevGap !== null && prevGap >= 30) {
          activeStep = 1;
        } else if (activeStep > 0 && activeStep < 3) {
          activeStep += 1;
        } else {
          activeStep = 0;
        }
        postMonthStepByRow[idx] = activeStep;
      } else {
        activeStep = 0;
      }
    }
  }

  // Equipment diff between today's race and the most recent past race
  const todayEquipDiff = diffEquipment(horse.equipment, sortedHistory[0]?.equipment);
  const todayAddedSet = new Set(todayEquipDiff.added);
  const todayUnchangedTokens = todayEquipDiff.tokens.filter((t) => !todayAddedSet.has(t));

  const agfPct = Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
  const safGucPct = breakdown?.fundamentalWinProbPct ?? 0;
  const winProbPct = breakdown?.winProbPct ?? breakdown?.impliedWinProbPct ?? 0;

  const punchySummary = buildPunchyHorseSummary({
    horse,
    targetSurfNorm,
    resolvedTodayGap,
    gallops: effectiveGallops,
    addedEquip: todayEquipDiff.added,
    removedEquip: todayEquipDiff.removed,
  });

  const visibleHistory = showDetails ? sortedHistory : sortedHistory.slice(0, 6);
  const hiddenHistoryCount = Math.max(0, sortedHistory.length - 6);
  const visibleGallops = showDetails ? effectiveGallops : effectiveGallops.slice(0, 4);
  const hiddenGallopsCount = Math.max(0, effectiveGallops.length - 4);

  const cleanInsights = (breakdown?.insights || [])
    .map((ins) => stripRawPaceMetrics(ins))
    .filter(Boolean)
    .slice(0, 4);

  const gallopBadgeClass =
    expert?.gallopPostLayoffScore === 'Çok Değerli'
      ? 'bg-emerald-600/15 text-emerald-800 border border-emerald-500/30'
      : expert?.gallopPostLayoffScore === 'Değerli'
        ? 'bg-blue-600/15 text-blue-800 border border-blue-500/30'
        : expert?.gallopPostLayoffScore === 'Eksik'
          ? 'bg-amber-500/15 text-amber-900 border border-amber-500/30'
          : 'bg-slate-500/15 text-slate-700';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${horse.name} detay analizi`}
        className="bg-[#e7ecf3] rounded-t-2xl sm:rounded-2xl shadow-2xl border border-white/70 w-full max-w-5xl max-h-[94dvh] sm:max-h-[92vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="sm:hidden bg-slate-900 pt-1.5 pb-0.5 flex justify-center shrink-0">
          <span className="w-9 h-1 rounded-full bg-slate-600" aria-hidden="true" />
        </div>

        {/* Compact Header */}
        <div className="bg-slate-900 text-white px-3 sm:px-5 pt-1 pb-2.5 sm:py-3 border-b border-slate-800 shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <span className="font-mono text-[11px] sm:text-xs font-extrabold bg-rose-600 text-white px-1.5 py-0.5 rounded-md shrink-0 tabular-nums">
                #{horse.startNumber}
              </span>
              <h3 className="font-display text-base sm:text-xl font-extrabold tracking-tight truncate">
                {horse.name}
              </h3>
              {horse.equipment && (
                <span className="inline-flex items-center gap-1 shrink-0 flex-wrap">
                  {todayEquipDiff.added.map((t) => (
                    <span
                      key={`hdr-eq-add-${t}`}
                      title="Son yarışa göre takı EKLENDİ"
                      className="text-[10.5px] font-mono font-extrabold px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 border border-emerald-400/50"
                    >
                      +{t}
                    </span>
                  ))}
                  {todayUnchangedTokens.map((t) => (
                    <span
                      key={`hdr-eq-same-${t}`}
                      className="text-[10.5px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-amber-300"
                    >
                      {t}
                    </span>
                  ))}
                  {todayEquipDiff.removed.map((t) => (
                    <span
                      key={`hdr-eq-rem-${t}`}
                      title="Son yarışa göre takı ÇIKARILDI"
                      className="text-[10.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 line-through border border-rose-400/40"
                    >
                      -{t}
                    </span>
                  ))}
                </span>
              )}
              {horse.scratched && (
                <span className="text-[10px] font-bold text-rose-400 uppercase shrink-0">
                  KOŞMAZ
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {onToggleStar && (
                <button
                  type="button"
                  onClick={onToggleStar}
                  aria-label={isStarred ? 'Favoriden çıkar' : 'Favoriye ekle'}
                  title={isStarred ? 'Favoriden çıkar' : 'Favoriye ekle'}
                  className={`w-9 h-9 rounded-lg flex items-center justify-center transition ${
                    isStarred
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-300'
                  }`}
                >
                  <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} strokeWidth={2.2} />
                </button>
              )}
              <button
                onClick={onClose}
                className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition"
                aria-label="Kapat"
              >
                <X className="w-4 h-4" strokeWidth={2.2} />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-300 leading-tight">
            <span>{horse.age}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="truncate max-w-[210px] sm:max-w-none">
              {horse.origin}
              {horse.broodmareSire ? ` / ${horse.broodmareSire}` : ''}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">
              J: <strong className="text-slate-100">{horse.jockey}</strong>
            </span>
            {horse.trainer && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-400">
                  Ant: <strong className="text-slate-200">{horse.trainer}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        {/* Clean Streamlined Body */}
        <div className="p-2.5 sm:p-4 overflow-y-auto flex-1 space-y-2.5 sm:space-y-3 bg-[#e7ecf3]">
          {/* 1. TOP RANKINGS: SAF GÜÇ | AGF | OLASILIK */}
          <section className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
            <div className="neu-card-sm rounded-xl p-2 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-indigo-900 truncate">
                  Saf Güç
                </span>
                {breakdown?.fundamentalRank ? (
                  <span className="font-mono text-[10.5px] sm:text-xs font-extrabold text-indigo-800 bg-indigo-500/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{breakdown.fundamentalRank}
                  </span>
                ) : null}
              </div>
              <div className="font-mono text-base sm:text-xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                %{safGucPct.toFixed(1)}
              </div>
              <div className="text-[9.5px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate mt-0.5">
                {typeof breakdown?.safGucScore === 'number'
                  ? `${Math.round(breakdown.safGucScore)}p · AGF&apos;siz`
                  : "AGF&apos;siz güç"}
              </div>
            </div>

            <div className="neu-card-sm rounded-xl p-2 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-700 truncate">
                  AGF
                </span>
                {horse.agfRank > 0 && (
                  <span className="font-mono text-[10.5px] sm:text-xs font-extrabold text-slate-800 bg-slate-500/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{horse.agfRank}
                  </span>
                )}
              </div>
              <div className="font-mono text-base sm:text-xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                {agfPct > 0 ? `%${agfPct.toFixed(1)}` : '-'}
              </div>
              <div className="text-[9.5px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate mt-0.5">
                {horse.ganyan > 0 ? `Gny ${horse.ganyan.toFixed(2)}` : 'Piyasa oran'}
              </div>
            </div>

            <div className="neu-card-sm rounded-xl p-2 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] sm:text-[11px] font-bold text-emerald-900 truncate">
                  Olasılık
                </span>
                {probRank && (
                  <span className="font-mono text-[10.5px] sm:text-xs font-extrabold text-emerald-800 bg-emerald-600/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{probRank}
                  </span>
                )}
              </div>
              <div className="font-mono text-base sm:text-xl font-extrabold text-emerald-700 tabular-nums leading-tight mt-0.5">
                %{winProbPct.toFixed(1)}
              </div>
              <div className="text-[9.5px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate mt-0.5">
                {typeof breakdown?.top2ProbPct === 'number'
                  ? `İ2:%${Math.round(breakdown.top2ProbPct)}`
                  : `${Math.round(horse.predictionScore)}p`}
                {typeof breakdown?.top3ProbPct === 'number'
                  ? ` · İ3:%${Math.round(breakdown.top3ProbPct)}`
                  : ''}
                {breakdown?.engine2Confidence
                  ? ` · G:%${breakdown.engine2Confidence.confidenceScore}`
                  : ''}
              </div>
            </div>
          </section>

          {breakdown?.engine2Confidence && (
            <section className="neu-inset rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span className="font-bold text-slate-800">
                  Engine 2.0 Güven: %{breakdown.engine2Confidence.confidenceScore}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-700">
                  Veri Kapsamı: %{breakdown.engine2Confidence.dataCoveragePct} ({breakdown.engine2Confidence.sufficientFactorCount}/{breakdown.engine2Confidence.totalFactorCount})
                </span>
              </div>
              {breakdown.engine2Confidence.hasHighDivergenceWarning && (
                <span className="text-[10.5px] font-bold text-amber-900 bg-amber-500/20 px-2 py-0.5 rounded">
                  Yüksek AGF Ayrışması ({breakdown.engine2Confidence.agfDivergencePct?.toFixed(1)}%)
                </span>
              )}
            </section>
          )}

          {/* 2. ŞERİT HALİNDE GEÇMİŞ KOŞULAR (NO Y.S800 / sn/100m DISPLAY) */}
          <section className="neu-card rounded-xl sm:rounded-2xl overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-300/60 flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                <Calendar className="w-3.5 h-3.5 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>Geçmiş Koşular</span>
              </h4>
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums">
                {resolvedTodayGap !== null && (
                  <span
                    className={`font-bold px-2 py-0.5 rounded ${
                      resolvedTodayGap >= 30
                        ? 'bg-amber-500/20 text-amber-900'
                        : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    Bugün: {resolvedTodayGap}g ara
                  </span>
                )}
                <span className="text-slate-600 hidden sm:inline">
                  {race.distance} {race.surfaceLabel}
                </span>
              </div>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center py-8 gap-2.5">
                <div className="w-7 h-7 border-[3px] border-rose-600 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-slate-600 font-medium">
                  Geçmiş koşular yükleniyor...
                </p>
              </div>
            ) : visibleHistory.length > 0 ? (
              <div className="divide-y divide-slate-300/55">
                {visibleHistory.map((h, i) => {
                  const sameSurface = h.surfaceType === targetSurfNorm;
                  const sameDist = Math.abs(h.distance - race.distanceMeters) <= 200;
                  const gapBefore = raceGaps[i];
                  const cameOffMonthBreak = gapBefore !== null && gapBefore >= 30;
                  const stepAfterBreak = postMonthStepByRow[i] || 0;
                  const hasPrevEquipRef = i < sortedHistory.length - 1;
                  const eqDiff = hasPrevEquipRef
                    ? diffEquipment(h.equipment, sortedHistory[i + 1]?.equipment)
                    : null;
                  const eqLabel = formatEquipmentDisplay(h.equipment);
                  const posClass =
                    h.position === 1
                      ? 'bg-emerald-600 text-white'
                      : h.position === 2
                        ? 'bg-blue-600 text-white'
                        : h.position === 3
                          ? 'bg-amber-500 text-white'
                          : h.position === 4
                            ? 'bg-slate-700 text-white'
                            : 'bg-slate-300/80 text-slate-800';

                  return (
                    <div
                      key={`strip-hist-${h.date}-${h.distance}-${i}`}
                      className={`px-2.5 sm:px-3.5 py-2 flex items-center justify-between gap-2 ${
                        sameSurface ? 'bg-emerald-500/10' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums ${posClass}`}
                        >
                          {h.position > 0 ? `${h.position}.` : '-'}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-slate-900 flex-wrap leading-tight">
                            <span className="font-mono tabular-nums">{h.date}</span>
                            <span className="text-slate-400">·</span>
                            <span>{h.city}</span>
                            <span className={`font-mono tabular-nums ${sameDist ? 'text-rose-700' : 'text-slate-700'}`}>
                              {h.distance}m
                            </span>
                            <span className="font-medium text-slate-600">{h.surface}</span>
                            {cameOffMonthBreak && (
                              <span className="text-[9.5px] font-mono font-extrabold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-900">
                                {gapBefore}g Ara
                              </span>
                            )}
                            {stepAfterBreak > 0 && (
                              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-blue-600/15 text-blue-900">
                                Ara+{stepAfterBreak + 1}.K
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-slate-600 truncate mt-0.5">
                            {h.jockey} · {h.weight || '-'}kg
                            {h.raceClass ? ` · ${h.raceClass}` : ''}
                            {eqLabel ? ` · ${eqLabel}` : ''}
                            {eqDiff?.changed ? ' (Takı)' : ''}
                            {h.lateBreak ? ` · G.Ç:${h.lateBreak}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums leading-tight">
                        <div className="text-[11.5px] font-bold text-slate-900">
                          {h.time || '-'}
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {h.margin ? `Fark: ${h.margin}` : h.position === 1 ? 'Kazanan' : '-'}
                          {h.ganyan > 0 ? ` · G:${h.ganyan.toFixed(1)}` : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {!showDetails && hiddenHistoryCount > 0 && (
                  <div className="px-3 py-1.5 text-center text-[10.5px] font-medium text-slate-500">
                    +{hiddenHistoryCount} önceki koşu alttaki &quot;Ayrıntılar&quot; bölümünde
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center text-slate-600 py-6 text-xs">
                Bu at için geçmiş koşu kaydı bulunamadı.
              </div>
            )}
          </section>

          {/* 2B. GEÇMİŞ BÜLTEN & TAHMİN HAFIZASI (1 YIL) */}
          {archiveAppearances.length > 0 && (
            <section className="neu-card rounded-xl sm:rounded-2xl overflow-hidden">
              <div className="px-3 py-2 border-b border-slate-300/60 flex items-center justify-between gap-2">
                <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={2.2} />
                  <span>Geçmiş Bülten &amp; Tahmin Hafızası</span>
                </h4>
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200/80 text-slate-700">
                  {archiveAppearances.length} Kayıt
                </span>
              </div>
              <div className="divide-y divide-slate-300/55">
                {archiveAppearances.slice(0, 6).map((app, aIdx) => (
                  <div
                    key={`arch-app-${app.archiveId}-${aIdx}`}
                    className="px-2.5 sm:px-3.5 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap font-bold text-slate-900">
                        <span className="font-mono text-slate-700">{app.raceDateFormatted}</span>
                        <span className="text-slate-400">·</span>
                        <span>{app.hippodromeName}</span>
                        <span className="font-mono text-slate-600">{app.raceNumber}.K</span>
                        <span className="text-slate-600 font-medium">
                          {app.distanceMeters}m {app.surface}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        {app.predictedRank ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-600/15 text-rose-800 font-mono text-[10px] font-bold">
                            Model #{app.predictedRank}
                            {app.predictedScore ? ` (${app.predictedScore}p)` : ''}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-mono text-[10px] font-semibold">
                            İlk 4 Dışı
                          </span>
                        )}
                        {app.botTag && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-600/15 text-indigo-900 font-mono text-[10px] font-bold">
                            {app.botTag}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      {app.officialRank ? (
                        <div
                          className={`text-xs font-extrabold ${
                            app.officialRank === 1
                              ? 'text-emerald-700'
                              : app.officialRank <= 3
                                ? 'text-blue-700'
                                : 'text-slate-700'
                          }`}
                        >
                          Resmi {app.officialRank}.
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-500">Bekliyor</div>
                      )}
                      {app.ganyan && app.ganyan > 0 ? (
                        <div className="text-[10px] font-semibold text-slate-600">
                          Gny {app.ganyan.toFixed(2)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. SON 4 İDMAN */}
          <section className="neu-card rounded-xl sm:rounded-2xl overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-300/60 flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                <Flame className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={2.2} />
                <span>Son 4 İdmanı</span>
              </h4>
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-600 shrink-0">
                R: Rahat · Ç: Çalışarak
              </span>
            </div>

            {visibleGallops.length > 0 ? (
              <div className="divide-y divide-slate-300/55">
                {visibleGallops.map((g, idx) => {
                  const gTs = parseCalendarDateUtcMs(g.date) || g.dateTimestamp || 0;
                  const isSinceLastRace = latestRaceTs > 0 && gTs > latestRaceTs;
                  const isRaceJockey = isSameJockeyName(g.jockey, horse.jockey);
                  const splits = [
                    g.t1000 && g.t1000 !== '-' ? `1000:${g.t1000}` : null,
                    g.t800 && g.t800 !== '-' ? `800:${g.t800}` : null,
                    g.t600 && g.t600 !== '-' ? `600:${g.t600}` : null,
                    g.t400 && g.t400 !== '-' ? `400:${g.t400}` : null,
                    g.t200 && g.t200 !== '-' ? `200:${g.t200}` : null,
                  ].filter(Boolean) as string[];

                  return (
                    <div
                      key={`gal-strip-${g.date}-${idx}`}
                      className={`px-2.5 sm:px-3.5 py-2 space-y-1 ${
                        isRaceJockey ? 'bg-indigo-500/8' : isSinceLastRace ? 'bg-emerald-500/8' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0 text-[11.5px]">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">{g.date}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-700 truncate">{g.hippodrome || '-'}</span>
                          <span className="text-slate-600">
                            {g.surface || '-'} · {g.workType}
                          </span>
                          {isSinceLastRace && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-600/15 text-emerald-800">
                              Son Koşu Sonrası
                            </span>
                          )}
                          {isRaceJockey && (
                            <span className="text-[9.5px] font-extrabold px-1.5 py-0.2 rounded bg-indigo-600/15 text-indigo-900">
                              Yarış Jokeyi
                            </span>
                          )}
                        </div>
                        <span className="px-1.5 py-0.5 rounded neu-inset-sm font-mono text-[10.5px] font-extrabold text-slate-900 shrink-0">
                          {g.status || '-'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                        <div className="font-mono font-semibold text-slate-800 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                          {splits.length > 0 ? (
                            splits.map((s) => <span key={s}>{s}</span>)
                          ) : (
                            <span className="font-sans text-slate-500">Derece kaydı yok</span>
                          )}
                        </div>
                        <span className={`font-medium truncate ${isRaceJockey ? 'text-indigo-900 font-bold' : 'text-slate-600'}`}>
                          İ. Jokeyi: {g.jockey || '-'}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {!showDetails && hiddenGallopsCount > 0 && (
                  <div className="px-3 py-1.5 text-center text-[10.5px] font-medium text-slate-500">
                    +{hiddenGallopsCount} önceki idman alttaki &quot;Ayrıntılar&quot; bölümünde
                  </div>
                )}
              </div>
            ) : (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                Bu safkan için kayıtlı güncel idman verisi görünmüyor.
              </div>
            )}
          </section>

          {/* 4. ÇARPICI 2–3 CÜMLE ÖZET */}
          <section className="neu-card rounded-xl sm:rounded-2xl p-3 sm:p-3.5 space-y-1.5 bg-gradient-to-br from-white/55 to-emerald-50/30">
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-extrabold text-slate-900">
                <Sparkles className="w-3.5 h-3.5 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>Öne Çıkan Analiz Özeti</span>
              </h4>
              {breakdown?.postMonthStateLabel && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-800 shrink-0">
                  {breakdown.postMonthStateLabel}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-relaxed">
              {punchySummary.join(' ')}
            </p>
          </section>

          {/* 5. HAZIRLIK · BUGÜNKÜ RAKİPLERİ · UZMAN NOTLARI */}
          <section className="neu-card rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 space-y-2.5">
            {/* Hazırlık */}
            <div className="neu-inset rounded-xl p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.2} />
                  <span>Hazırlık &amp; Form Durumu</span>
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                    breakdown?.workoutReadiness?.raceJockeyWorked
                      ? 'bg-indigo-700/15 text-indigo-900'
                      : gallopBadgeClass
                  }`}
                >
                  {breakdown?.workoutReadiness?.label ||
                    (expert ? `İdman: ${expert.gallopPostLayoffScore}` : 'Program verisi')}
                </span>
              </div>
              {expert ? (
                <>
                  <div className="text-xs font-extrabold text-emerald-800">{expert.layoffVerdict}</div>
                  <p className="text-[11.5px] text-slate-700 leading-snug">{expert.layoffDetail}</p>
                </>
              ) : (
                <p className="text-[11.5px] text-slate-600">
                  {resolvedTodayGap !== null
                    ? `Son yarışının ardından ${resolvedTodayGap} günlük arayla start alıyor.`
                    : 'Güncel program hazırlık verisi.'}
                </p>
              )}
            </div>

            {/* Bugünkü Rakipleri (H2H) */}
            <div className="neu-inset rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Swords className="w-3.5 h-3.5 text-rose-700 shrink-0" strokeWidth={2.2} />
                  <span>Bugünkü Rakipleri (Ortak Koşular)</span>
                </span>
                {expert && expert.headToHead.length > 0 && (
                  <span className="text-[10.5px] font-bold text-slate-700 tabular-nums">
                    {expert.headToHead.filter((m) => m.horseWonDuel).length} üstün ·{' '}
                    {expert.headToHead.filter((m) => !m.horseWonDuel).length} geride
                  </span>
                )}
              </div>

              {expert && expert.headToHead.length > 0 ? (
                <div className="space-y-1">
                  {expert.headToHead.slice(0, showDetails ? 12 : 4).map((m, idx) => {
                    const timeGapAbs = m.deltaSec !== null ? Math.abs(m.deltaSec).toFixed(2) : null;
                    return (
                      <div
                        key={`${m.rivalStartNumber}-${m.meetingDate}-${idx}`}
                        className="text-[11px] bg-white/75 rounded-lg px-2 py-1.5 border border-slate-200/70 flex flex-wrap items-center justify-between gap-1"
                      >
                        <div className="text-slate-900">
                          {m.horseWonDuel ? (
                            <>
                              <strong className="text-emerald-800">Bu at ({m.horsePos}.)</strong>,{' '}
                              <span className="font-semibold">
                                #{m.rivalStartNumber} {m.rivalName} ({m.rivalPos}.)
                              </span>
                              &apos;i{timeGapAbs && Number(timeGapAbs) > 0 ? ` ${timeGapAbs}s` : ''} geçti
                            </>
                          ) : (
                            <>
                              <strong className="text-rose-800">
                                #{m.rivalStartNumber} {m.rivalName} ({m.rivalPos}.)
                              </strong>
                              , bu atı ({m.horsePos}.)
                              {timeGapAbs && Number(timeGapAbs) > 0 ? ` ${timeGapAbs}s` : ''} geride bıraktı
                            </>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">
                          {m.meetingDate} · {m.distance}m {m.surface}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-600">
                  Bugünkü rakipleriyle yakın geçmişte aynı koşuda doğrudan karşılaşması görünmüyor.
                </p>
              )}
            </div>

            {/* Uzman Notları */}
            <div className="neu-inset rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <UserCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" strokeWidth={2.2} />
                  <span>Uzman Notları</span>
                </span>
                {expert?.sameSurfaceSpeedRank && (
                  <span className="font-mono text-[10.5px] font-bold text-blue-900 tabular-nums">
                    {targetSurfNorm} hızda {expert.sameSurfaceSpeedRank}. / {expert.sameSurfaceSpeedTotal}
                  </span>
                )}
              </div>

              {expert && (
                <div className="text-[11.5px] text-slate-800 space-y-0.5 leading-snug">
                  <p className="font-semibold">{stripRawPaceMetrics(expert.sameSurfaceVerdict)}</p>
                  <p className="text-slate-700">{expert.jockeySurfaceVerdict}</p>
                </div>
              )}

              {cleanInsights.length > 0 && (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
                  {cleanInsights.map((ins, idx) => (
                    <li
                      key={idx}
                      className="text-[11px] text-slate-800 bg-white/65 rounded-lg px-2 py-1 flex items-start gap-1.5"
                    >
                      <Award className="w-3 h-3 text-emerald-700 shrink-0 mt-0.5" strokeWidth={2.2} />
                      <span>{ins}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 6. BOTTOM COLLAPSED "AYRINTILAR" TOGGLE */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              aria-expanded={showDetails}
              className="neu-btn w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-800 flex items-center justify-between gap-2"
            >
              <span className="inline-flex items-center gap-2">
                <Gauge className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>
                  {showDetails
                    ? 'Ayrıntıları Gizle'
                    : 'Ayrıntılar (DNA, Etkenler, Mesafe Eğrisi & Kariyer İstatistikleri)'}
                </span>
              </span>
              {showDetails ? (
                <ChevronUp className="w-4 h-4 text-slate-600 shrink-0" strokeWidth={2.2} />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" strokeWidth={2.2} />
              )}
            </button>

            {showDetails && (
              <div className="space-y-2.5 sm:space-y-3">
                {/* Technical DNA, Pace Scenario & Drivers */}
                {breakdown && (
                  <section className="neu-card rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                        <Activity className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.2} />
                        <span>Safkan DNA &amp; Ortak Plackett–Luce (5.000 Senaryo)</span>
                      </h4>
                      {breakdown.dna && (
                        <div className="text-[10.5px] font-mono text-slate-600 tabular-nums">
                          Kalite: <strong className="text-slate-900">{breakdown.dna.dataQualityGrade}</strong>({breakdown.dna.dataQualityScore})
                          {' · '}±{breakdown.dna.uncertaintySigma.toFixed(1)}
                          {typeof breakdown.modelDisagreement === 'number' && ` · Ayrışma ${breakdown.modelDisagreement}`}
                        </div>
                      )}
                    </div>

                    {(breakdown.monteCarlo || breakdown.scenarioSensitivity) && (
                      <div className="neu-inset rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="font-mono text-slate-800 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-sans font-bold text-slate-900">Tempo:</span>
                          <span>Yavaş %{(breakdown.scenarioSensitivity?.slow ?? breakdown.monteCarlo?.slowPaceWinPct ?? 0).toFixed(1)}</span>
                          <span className="text-slate-400">·</span>
                          <span>Normal %{(breakdown.scenarioSensitivity?.normal ?? breakdown.monteCarlo?.normalPaceWinPct ?? 0).toFixed(1)}</span>
                          <span className="text-slate-400">·</span>
                          <span>Sert %{(breakdown.scenarioSensitivity?.hot ?? breakdown.monteCarlo?.fastPaceWinPct ?? 0).toFixed(1)}</span>
                        </div>
                        {breakdown.monteCarlo && (
                          <div className="font-mono text-[10.5px] font-bold text-emerald-800 tabular-nums">
                            Beklenen Süre: {breakdown.monteCarlo.expectedFinishTimeSec.toFixed(2)}s ±{' '}
                            {breakdown.monteCarlo.finishTimeStdSec.toFixed(2)}s
                          </div>
                        )}
                      </div>
                    )}

                    {breakdown.drivers &&
                      (breakdown.drivers.up.length > 0 || breakdown.drivers.down.length > 0) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="neu-inset rounded-lg p-2 space-y-1">
                            <div className="text-[11px] font-bold text-emerald-800">
                              Destekleyen Sürücüler (+)
                            </div>
                            {breakdown.drivers.up.length > 0 ? (
                              <ul className="space-y-1 text-[11px] text-slate-700">
                                {breakdown.drivers.up.map((d, idx) => (
                                  <li key={`up-${idx}`} className="flex items-center justify-between gap-2">
                                    <span className="truncate">{d.label}</span>
                                    <span className="font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                                      +{d.contribution.toFixed(2)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="text-[11px] text-slate-500">Belirgin pozitif ayrışma yok.</div>
                            )}
                          </div>

                          <div className="neu-inset rounded-lg p-2 space-y-1">
                            <div className="text-[11px] font-bold text-rose-800">
                              Risk / Baskılayan Sürücüler (−)
                            </div>
                            {breakdown.drivers.down.length > 0 ? (
                              <ul className="space-y-1 text-[11px] text-slate-700">
                                {breakdown.drivers.down.map((d, idx) => (
                                  <li key={`down-${idx}`} className="flex items-center justify-between gap-2">
                                    <span className="truncate">{d.label}</span>
                                    <span className="font-mono font-bold text-rose-700 tabular-nums shrink-0">
                                      {d.contribution.toFixed(2)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="text-[11px] text-slate-500">Belirgin negatif risk sinyali yok.</div>
                            )}
                          </div>
                        </div>
                      )}

                    {breakdown.dna && (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
                        <div className="lg:col-span-5 neu-inset rounded-lg p-2.5 space-y-1 text-[11.5px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Hız Figürü (SF):</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {breakdown.dna.speedFigure.weightedSF ?? '-'} / En İyi{' '}
                              {breakdown.dna.speedFigure.bestSF ?? '-'} · {breakdown.dna.speedFigure.trendLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Bradley–Terry Güç:</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {Math.round(breakdown.dna.bradleyTerryRating)} Elo
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Banister Kondisyon:</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              Fit {breakdown.dna.fitnessFatigue.fitness} / Yorgunluk{' '}
                              {breakdown.dna.fitnessFatigue.fatigue}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600">Soy / Pedigri Önceli:</span>
                            <span className="font-mono font-bold text-slate-900 tabular-nums">
                              {breakdown.dna.pedigreePriorScore !== null
                                ? `${Math.round(breakdown.dna.pedigreePriorScore)}/100`
                                : 'Veri Yok'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-300/50">
                            {breakdown.dna.fitnessFatigue.note}
                          </div>
                        </div>

                        {breakdown.engine2Factors && breakdown.engine2Factors.length > 0 && (
                          <div className="lg:col-span-12 neu-inset rounded-xl p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-slate-900">
                                Engine 2.0 · 16 Bağımsız Etken (Model A — AGF/Ganyan Hariç)
                              </span>
                              {breakdown.engine2Validation && (
                                <span className="font-mono text-[10px] text-slate-600">
                                  {breakdown.engine2Validation.source} · {breakdown.engine2Validation.son800Scope} · {breakdown.engine2Validation.snapshotHash}
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {breakdown.engine2Factors.map((ef) => (
                                <div
                                  key={ef.key}
                                  className="bg-white/70 rounded-lg px-2.5 py-1.5 border border-slate-200/70 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate">{ef.label}</div>
                                    <div className="text-[10px] text-slate-600 truncate">
                                      {ef.isMissing ? 'Veri Yok (null)' : `${ef.rawValue ?? '-'} · ${ef.explanation}`}
                                    </div>
                                  </div>
                                  <span
                                    className={`font-mono text-xs font-extrabold tabular-nums shrink-0 px-1.5 py-0.5 rounded ${
                                      ef.normalizedScore === null
                                        ? 'bg-slate-200 text-slate-500'
                                        : ef.normalizedScore >= 68
                                          ? 'bg-emerald-600/15 text-emerald-800'
                                          : ef.normalizedScore >= 48
                                            ? 'bg-blue-600/15 text-blue-800'
                                            : 'bg-rose-600/15 text-rose-800'
                                    }`}
                                  >
                                    {ef.normalizedScore === null ? 'null' : `${ef.normalizedScore}p`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="lg:col-span-3 neu-inset rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900">Tempo Profili</span>
                            <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                              {breakdown.dna.paceDistribution.known
                                ? breakdown.dna.paceDistribution.dominantLabel
                                : 'Belirsiz'}
                            </span>
                          </div>
                          {breakdown.dna.paceDistribution.known ? (
                            <div className="space-y-1 text-[11px] font-mono tabular-nums text-slate-700">
                              <div className="flex justify-between">
                                <span>Kaçak</span>
                                <span>%{Math.round(breakdown.dna.paceDistribution.frontRunner)}</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Ön Pres / Takipçi</span>
                                <span>
                                  %{Math.round(breakdown.dna.paceDistribution.earlyPresser)} / %
                                  {Math.round(breakdown.dna.paceDistribution.stalker)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span>Orta / Sprinter</span>
                                <span>
                                  %{Math.round(breakdown.dna.paceDistribution.midfield)} / %
                                  {Math.round(breakdown.dna.paceDistribution.deepCloser)}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-600 leading-snug">
                              Tempo profili için yeterli geçmiş kaydı yok.
                            </p>
                          )}
                        </div>

                        <div className="lg:col-span-4 neu-inset rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900">Mesafe Uyumu (1000–2400m)</span>
                            <span className="text-[10.5px] text-slate-500">Koyu = Gözlenen</span>
                          </div>
                          <div className="grid grid-cols-7 gap-1 items-end h-16 pt-1">
                            {breakdown.dna.distanceCurve.map((pt) => {
                              const isTargetDist =
                                Math.abs(pt.distance - (race.distanceMeters || 1400)) <= 125;
                              const barHeightPct = Math.max(18, Math.min(100, pt.index));
                              return (
                                <div
                                  key={pt.distance}
                                  className="flex flex-col items-center justify-end h-full gap-0.5"
                                  title={`${pt.distance}m: ${pt.index}/100`}
                                >
                                  <span className="font-mono text-[9px] text-slate-600 tabular-nums leading-none">
                                    {Math.round(pt.index)}
                                  </span>
                                  <div
                                    className={`w-full rounded-t ${
                                      isTargetDist
                                        ? 'bg-rose-600'
                                        : pt.observed
                                          ? 'bg-emerald-700'
                                          : 'bg-slate-400/70'
                                    }`}
                                    style={{ height: `${Math.round(barHeightPct * 0.42)}px` }}
                                  />
                                  <span
                                    className={`font-mono text-[9px] tabular-nums leading-none ${
                                      isTargetDist ? 'font-bold text-rose-700' : 'text-slate-500'
                                    }`}
                                  >
                                    {pt.distance / 100}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {breakdown.dna &&
                      (breakdown.dna.missingDataNotes.length > 0 ||
                        breakdown.dna.stewardsIncidents.length > 0) && (
                        <div className="pt-2 border-t border-slate-300/60 space-y-1 text-[11px] text-slate-600">
                          {breakdown.dna.stewardsIncidents.map((inc, sIdx) => (
                            <div key={`stew-${sIdx}`} className="text-rose-800 font-medium">
                              Komiserler Raporu ({inc.raceDate || 'Kayıt'}): {inc.description}
                            </div>
                          ))}
                          {breakdown.dna.missingDataNotes.map((note, mIdx) => (
                            <div key={`miss-${mIdx}`}>Veri Notu: {note}</div>
                          ))}
                        </div>
                      )}
                  </section>
                )}

                {/* Career & Surface Summary */}
                {surfaceStats.length > 0 && (
                  <section className="neu-card rounded-xl sm:rounded-2xl overflow-hidden">
                    <div className="px-3 sm:px-4 py-2 border-b border-slate-300/60 flex items-center justify-between gap-2">
                      <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                        <Activity className="w-3.5 h-3.5 text-blue-600 shrink-0" strokeWidth={2.2} />
                        <span>Kariyer &amp; Pist İstatistikleri</span>
                      </h4>
                      <span className="text-[10.5px] sm:text-xs text-slate-600 shrink-0">
                        Bugün: {race.surfaceLabel}
                      </span>
                    </div>

                    <div className="md:hidden divide-y divide-slate-300/55">
                      {surfaceStats.map((st, idx) => {
                        const matchesToday =
                          (targetSurfNorm === 'ÇİM' && st.category.toUpperCase().includes('ÇİM')) ||
                          (targetSurfNorm === 'KUM' && st.category.toUpperCase().includes('KUM')) ||
                          (targetSurfNorm === 'SENTETİK' &&
                            st.category.toUpperCase().includes('SENTETİK'));
                        return (
                          <div
                            key={`m-stat-${st.category}-${idx}`}
                            className={`px-2.5 py-2 space-y-1 ${matchesToday ? 'bg-emerald-500/10' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-display text-xs font-bold text-slate-900">
                                {st.category}
                                {matchesToday && (
                                  <span className="ml-1.5 text-[10px] font-bold text-emerald-700">
                                    (Bugünkü Pist)
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                                {st.earnings}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-700">
                              <span>
                                Koşu:{st.starts} ({st.firsts}-{st.seconds}-{st.thirds}-{st.fourths}-
                                {st.fifths})
                              </span>
                              <span className="font-bold text-emerald-800">
                                1.%:{st.winRate.toFixed(0)} · Tab:%{st.placeRate.toFixed(0)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-200/60 text-slate-700 border-b border-slate-300/70">
                          <tr>
                            <th className="py-2 px-3 font-semibold">Kategori</th>
                            <th className="py-2 px-3 font-semibold text-right">Koşu</th>
                            <th className="py-2 px-3 font-semibold text-right">1.</th>
                            <th className="py-2 px-3 font-semibold text-right">2.</th>
                            <th className="py-2 px-3 font-semibold text-right">3.</th>
                            <th className="py-2 px-3 font-semibold text-right">4.</th>
                            <th className="py-2 px-3 font-semibold text-right">5.</th>
                            <th className="py-2 px-3 font-semibold text-right">Birincilik %</th>
                            <th className="py-2 px-3 font-semibold text-right">Tabela %</th>
                            <th className="py-2 px-3 font-semibold text-right">Kazanç</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300/50 tabular-nums font-mono">
                          {surfaceStats.map((st, idx) => {
                            const matchesToday =
                              (targetSurfNorm === 'ÇİM' && st.category.toUpperCase().includes('ÇİM')) ||
                              (targetSurfNorm === 'KUM' && st.category.toUpperCase().includes('KUM')) ||
                              (targetSurfNorm === 'SENTETİK' &&
                                st.category.toUpperCase().includes('SENTETİK'));
                            return (
                              <tr
                                key={`${st.category}-${idx}`}
                                className={
                                  matchesToday ? 'bg-emerald-500/10 font-semibold' : 'hover:bg-white/40'
                                }
                              >
                                <td className="py-2 px-3 font-sans font-semibold text-slate-800">
                                  {st.category}
                                  {matchesToday && (
                                    <span className="ml-2 text-[10px] font-bold text-emerald-700">
                                      (Bugünkü Pist)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-700">{st.starts}</td>
                                <td className="py-2 px-3 text-right font-bold text-emerald-700">
                                  {st.firsts}
                                </td>
                                <td className="py-2 px-3 text-right text-blue-700">{st.seconds}</td>
                                <td className="py-2 px-3 text-right text-amber-700">{st.thirds}</td>
                                <td className="py-2 px-3 text-right text-slate-600">{st.fourths}</td>
                                <td className="py-2 px-3 text-right text-slate-500">{st.fifths}</td>
                                <td className="py-2 px-3 text-right text-slate-800">
                                  %{st.winRate.toFixed(0)}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-800">
                                  %{st.placeRate.toFixed(0)}
                                </td>
                                <td className="py-2 px-3 text-right text-slate-700">{st.earnings}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Compact Single-Row Footer */}
        <div className="bg-[#e1e6ef] px-2.5 sm:px-5 py-2 pb-safe border-t border-white/60 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center justify-between sm:justify-start gap-2 text-[10.5px] text-slate-600">
            <span className="inline-flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={2} />
              <span>#{horse.id}</span>
            </span>
            <span className="text-[10px] text-slate-500 truncate">
              İstatistiksel olasılık sunar
            </span>
          </div>
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
            {onOpenRaceProgram && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRaceProgram();
                }}
                className="neu-btn min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold text-slate-800 inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <CalendarDays className="w-3.5 h-3.5 text-slate-700 shrink-0" strokeWidth={2.2} />
                <span className="truncate">{race.number}. Bülten</span>
              </button>
            )}
            {onSimulateRace && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSimulateRace();
                }}
                className="neu-btn-accent min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current shrink-0" strokeWidth={2.2} />
                <span>Simüle Et</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="neu-btn-active min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold transition whitespace-nowrap"
            >
              Kapat
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HorseDetailModal;
