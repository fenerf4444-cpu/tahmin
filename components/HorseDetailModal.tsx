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
  analyzeHorsePastRaces,
  ClueTone,
} from '../services/pastRaceAnalysis';
import {
  diffEquipment,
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
  onPlayInGame?: () => void;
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
  } else if (
    resolvedTodayGap !== null &&
    resolvedTodayGap >= 60 &&
    cycleTag !== 'DINCLIK_UZMANI'
  ) {
    sentences.push(
      `${resolvedTodayGap} gündür koşmamış olması (geri çekilme/tedavi/dinlenme riski) ve geçmişinde uzun aradan sonra dinçlik galibiyeti bulunmaması nedeniyle yüksek değerlerine rağmen temkinli yaklaşılmalı.`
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
  onPlayInGame,
  onClose,
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [mobileTab, setMobileTab] = useState<'history' | 'summary' | 'gallops' | 'dna'>('history');

  useEffect(() => {
    setShowDetails(false);
    setShowAllHistory(false);
    setMobileTab('history');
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

  const deepAnalysis = useMemo(() => {
    if (!horse) return null;
    return analyzeHorsePastRaces({
      horse,
      race,
      rawHistory: history,
    });
  }, [horse, race, history]);

  if (!horse || !deepAnalysis) return null;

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
  const sortedHistory = deepAnalysis.sortedHistory;
  const raceGaps = deepAnalysis.raceGaps;
  const latestRaceTs = sortedHistory[0]
    ? parseCalendarDateUtcMs(sortedHistory[0].date) || sortedHistory[0].dateTimestamp || 0
    : 0;

  const resolvedTodayGap = deepAnalysis.daysToToday;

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

  const showFullHistory = showAllHistory || showDetails || mobileTab === 'history';
  const showFullGallops = showDetails || mobileTab === 'gallops';
  const visibleHistory = showFullHistory ? sortedHistory : sortedHistory.slice(0, 8);
  const hiddenHistoryCount = Math.max(0, sortedHistory.length - visibleHistory.length);
  const visibleGallops = showFullGallops ? effectiveGallops : effectiveGallops.slice(0, 4);
  const hiddenGallopsCount = Math.max(0, effectiveGallops.length - visibleGallops.length);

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
        className="bg-[#e7ecf3] rounded-t-2xl sm:rounded-2xl shadow-2xl border-0 sm:border sm:border-white/70 w-full max-w-5xl h-[96dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="sm:hidden bg-slate-900 pt-1.5 pb-0.5 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-600" aria-hidden="true" />
        </div>

        {/* Compact Header */}
        <div className="bg-slate-900 text-white px-3.5 sm:px-5 pt-1 pb-2.5 sm:py-3 border-b border-slate-800 shrink-0 space-y-1">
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
        <div className="px-3 py-2.5 sm:p-4 overflow-y-auto flex-1 space-y-2.5 sm:space-y-3 bg-[#e7ecf3]">
          {/* 1. TOP RANKINGS: SAF GÜÇ | AGF | OLASILIK */}
          <section className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <div className="neu-card-sm rounded-xl p-2.5 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-indigo-900 truncate">
                  Saf Güç
                </span>
                {breakdown?.fundamentalRank ? (
                  <span className="font-mono text-[11px] sm:text-xs font-extrabold text-indigo-800 bg-indigo-500/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{breakdown.fundamentalRank}
                  </span>
                ) : null}
              </div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                %{safGucPct.toFixed(1)}
              </div>
              <div className="h-1 w-full bg-slate-300/60 rounded-full overflow-hidden my-1">
                <div
                  className="h-full bg-indigo-600 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(8, safGucPct * 2.2))}%` }}
                />
              </div>
              <div className="text-[10px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate">
                {typeof breakdown?.safGucScore === 'number'
                  ? `${Math.round(breakdown.safGucScore)}p · AGF'siz`
                  : "AGF'siz güç"}
              </div>
            </div>

            <div className="neu-card-sm rounded-xl p-2.5 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-slate-700 truncate">
                  AGF
                </span>
                {horse.agfRank > 0 && (
                  <span className="font-mono text-[11px] sm:text-xs font-extrabold text-slate-800 bg-slate-500/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{horse.agfRank}
                  </span>
                )}
              </div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
                {agfPct > 0 ? `%${agfPct.toFixed(1)}` : '-'}
              </div>
              <div className="h-1 w-full bg-slate-300/60 rounded-full overflow-hidden my-1">
                <div
                  className="h-full bg-slate-700 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(6, agfPct * 2.2))}%` }}
                />
              </div>
              <div className="text-[10px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate">
                {horse.ganyan > 0 ? `Gny ${horse.ganyan.toFixed(2)}` : 'Piyasa oran'}
              </div>
            </div>

            <div className="neu-card-sm rounded-xl p-2.5 sm:p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-emerald-900 truncate">
                  Olasılık
                </span>
                {probRank && (
                  <span className="font-mono text-[11px] sm:text-xs font-extrabold text-emerald-800 bg-emerald-600/15 px-1.5 py-0.5 rounded tabular-nums">
                    #{probRank}
                  </span>
                )}
              </div>
              <div className="font-mono text-lg sm:text-xl font-extrabold text-emerald-700 tabular-nums leading-tight mt-0.5">
                %{winProbPct.toFixed(1)}
              </div>
              <div className="h-1 w-full bg-slate-300/60 rounded-full overflow-hidden my-1">
                <div
                  className="h-full bg-emerald-600 rounded-full"
                  style={{ width: `${Math.min(100, Math.max(8, winProbPct * 2.2))}%` }}
                />
              </div>
              <div className="text-[10px] sm:text-[10.5px] font-mono text-slate-600 tabular-nums truncate">
                {typeof breakdown?.top2ProbPct === 'number'
                  ? `İ2:%${Math.round(breakdown.top2ProbPct)}`
                  : `${Math.round(horse.predictionScore)}p`}
                {typeof breakdown?.top3ProbPct === 'number'
                  ? ` · İ3:%${Math.round(breakdown.top3ProbPct)}`
                  : ''}
              </div>
            </div>
          </section>

          {breakdown?.engine2Confidence && (
            <section className="neu-inset rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span className="font-bold text-slate-800">
                  Güven: %{breakdown.engine2Confidence.confidenceScore}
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

          {/* MOBILE STICKY SEGMENTED TAB BAR (< sm) — Past Races FIRST */}
          <div
            role="tablist"
            aria-label="At Detay Sekmeleri"
            className="sm:hidden sticky -top-2.5 z-10 -mx-3 px-3 py-1.5 bg-[#e7ecf3]/95 backdrop-blur-md border-b border-slate-300/60"
          >
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#dfe5ee]">
              {(
                [
                  { id: 'history', label: `Geçmiş (${sortedHistory.length})` },
                  { id: 'summary', label: 'Özet' },
                  { id: 'gallops', label: `İdman (${effectiveGallops.length})` },
                  { id: 'dna', label: 'DNA & Rakip' },
                ] as Array<{ id: 'history' | 'summary' | 'gallops' | 'dna'; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === t.id}
                  onClick={() => setMobileTab(t.id)}
                  className={`min-h-[44px] px-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition-all ${
                    mobileTab === t.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* 1. GEÇMİŞ KOŞULAR & DERİN SIR ANALİZİ (İLK SIRADA) */}
          <section
            className={`${
              mobileTab === 'history' ? 'block' : 'hidden sm:block'
            } neu-card rounded-xl sm:rounded-2xl overflow-hidden`}
          >
            <div className="px-3.5 py-2.5 border-b border-slate-300/60 flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-[13.5px] sm:text-sm font-extrabold text-slate-900">
                <Calendar className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>Geçmiş Koşular &amp; Sır Analizi</span>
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

            {!loading && resolvedTodayGap !== null && resolvedTodayGap >= 60 && !deepAnalysis.dinclikProven && (
              <div className="mx-3 sm:mx-3.5 mt-2.5 rounded-lg border border-rose-300 bg-rose-50/90 px-3 py-2 text-rose-950 space-y-0.5">
                <div className="text-[11.5px] font-extrabold text-rose-900">
                  {resolvedTodayGap} Gün Uzun Ara Riski · Geçmişte Dinçlik Galibiyeti Yok
                </div>
                <p className="text-[11px] leading-snug text-rose-900/90">
                  Safkan {resolvedTodayGap} gündür yarış koşmuyor (geri çekilme, tedavi veya dinlenme süreci olasılığı).
                  Geçmiş yarışlarında 60+ gün aradan dönüp kazandığı bir dinçlik yarışı tespit edilmediğinden
                  {deepAnalysis.failed60PlusReturns > 0
                    ? ` (önceki ${deepAnalysis.failed60PlusReturns} uzun ara dönüşünde ilk 3 dışında kaldı)`
                    : ''}
                  {' '}puan/kalite verileri yüksek görünse bile ön planda risk uyarısı taşır.
                </p>
              </div>
            )}

            {!loading && sortedHistory.length > 0 && (
              <div className="px-3 sm:px-3.5 py-2.5 bg-slate-900/[0.035] border-b border-slate-300/60 space-y-2">
                {/* 4-column high-signal past race summary strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                  <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-slate-300/50">
                    <div className="text-[10px] font-semibold text-slate-500">Bugünkü Pist ({targetSurfNorm})</div>
                    <div className="font-mono font-extrabold text-slate-900 tabular-nums mt-0.5 text-[10.5px]">
                      {deepAnalysis.sameSurfaceStats.starts} Koşu · {deepAnalysis.sameSurfaceStats.wins} Birincilik · {deepAnalysis.sameSurfaceStats.top3} İlk-3
                      {deepAnalysis.sameSurfaceStats.bestTime ? (
                        <span className="text-[10px] font-semibold text-emerald-700 ml-1">
                          ({deepAnalysis.sameSurfaceStats.bestTime})
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-slate-300/50">
                    <div className="text-[10px] font-semibold text-slate-500">Mesafe Bandı (±220m)</div>
                    <div className="font-mono font-extrabold text-slate-900 tabular-nums mt-0.5 text-[10.5px]">
                      {deepAnalysis.sameSurfaceDistStats.starts} Koşu · {deepAnalysis.sameSurfaceDistStats.wins} Birincilik · {deepAnalysis.sameSurfaceDistStats.top3} İlk-3
                    </div>
                  </div>
                  <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-slate-300/50">
                    <div className="text-[10px] font-semibold text-slate-500">Siklet &amp; Sınıf</div>
                    <div className="font-bold text-slate-900 truncate mt-0.5">
                      {deepAnalysis.classAnalysis.trendLabel !== 'Belirsiz'
                        ? deepAnalysis.classAnalysis.trendLabel
                        : deepAnalysis.weightAnalysis.label}
                    </div>
                  </div>
                  <div className="bg-white/75 rounded-lg px-2.5 py-1.5 border border-slate-300/50">
                    <div className="text-[10px] font-semibold text-slate-500 truncate">
                      Jokeyi ({horse.jockey || '-'})
                    </div>
                    <div className="font-mono font-extrabold text-slate-900 tabular-nums mt-0.5 text-[10.5px]">
                      {deepAnalysis.sameJockeyStats.starts} Koşu · {deepAnalysis.sameJockeyStats.wins} Birincilik · {deepAnalysis.sameJockeyStats.top3} İlk-3
                    </div>
                  </div>
                </div>

                {/* Sharp secret bullets uncovered from past races */}
                {deepAnalysis.secretBullets.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {deepAnalysis.secretBullets.map((sb, sbIdx) => {
                      const toneBar: Record<ClueTone, string> = {
                        emerald: 'border-emerald-300/80 bg-emerald-50/75 text-emerald-950',
                        indigo: 'border-indigo-300/80 bg-indigo-50/75 text-indigo-950',
                        amber: 'border-amber-300/80 bg-amber-50/75 text-amber-950',
                        rose: 'border-rose-300/80 bg-rose-50/85 text-rose-950',
                        slate: 'border-slate-300/70 bg-white/75 text-slate-900',
                      };
                      return (
                        <div
                          key={`secret-${sbIdx}`}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] leading-snug ${toneBar[sb.tone]}`}
                        >
                          <div className="font-extrabold text-[11px]">{sb.title}</div>
                          <div className="text-slate-700 text-[11px] mt-0.5">{sb.detail}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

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
                  const diag = deepAnalysis.rowDiagnostics[i];
                  const sameSurface = diag ? diag.isSameSurface : h.surfaceType === targetSurfNorm;
                  const sameDist = diag ? diag.isSimilarDistance : Math.abs(h.distance - race.distanceMeters) <= 200;
                  const gapBefore = diag ? diag.gapBeforeDays : raceGaps[i];
                  const cameOffMonthBreak = gapBefore !== null && gapBefore >= 30;
                  const stepAfterBreak = diag?.stepAfterMonthBreak || 0;
                  const eqDiff = diag?.equipDiff ?? null;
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
                            : diag?.isHiddenStrongRun
                              ? 'bg-indigo-600/85 text-white'
                              : 'bg-slate-300/80 text-slate-800';

                  const clueStyle: Record<ClueTone, string> = {
                    emerald: 'bg-emerald-600/12 text-emerald-900',
                    indigo: 'bg-indigo-600/12 text-indigo-900',
                    amber: 'bg-amber-500/18 text-amber-900',
                    rose: 'bg-rose-600/12 text-rose-900',
                    slate: 'bg-slate-200/80 text-slate-800',
                  };

                  return (
                    <div
                      key={`strip-hist-${h.date}-${h.distance}-${i}`}
                      className={`px-3 sm:px-3.5 py-2.5 space-y-1 ${
                        sameSurface ? 'bg-emerald-500/[0.08]' : ''
                      } ${diag?.isHiddenStrongRun ? 'bg-indigo-50/50' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 mt-0.5 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums ${posClass}`}
                          >
                            {h.position > 0 ? `${h.position}.` : '-'}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-900 flex-wrap leading-tight">
                              <span className="font-mono tabular-nums">{h.date}</span>
                              <span className="text-slate-400">·</span>
                              <span>{h.city}</span>
                              <span className={`font-mono tabular-nums ${sameDist ? 'text-rose-700' : 'text-slate-700'}`}>
                                {h.distance}m
                              </span>
                              <span className="font-semibold text-slate-700">{h.surface}</span>
                              {h.raceClass ? (
                                <span className="text-[11px] font-semibold text-slate-600">
                                  · {h.raceClass}
                                </span>
                              ) : null}
                              {cameOffMonthBreak && (
                                <span className="text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-900">
                                  {gapBefore}g Ara
                                </span>
                              )}
                              {stepAfterBreak > 0 && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-600/15 text-blue-900">
                                  Ara+{stepAfterBreak + 1}.K
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate mt-0.5">
                              {h.jockey} · {h.weight || '-'}kg
                              {h.trackCondition ? ` · ${h.trackCondition}` : ''}
                              {eqLabel && eqLabel !== '-' ? ` · ${eqLabel}` : ''}
                              {eqDiff?.changed ? ' (Takı Değ.)' : ''}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 font-mono tabular-nums leading-tight">
                          <div className="text-[12px] font-extrabold text-slate-900">
                            {h.time || '-'}
                          </div>
                          <div className="text-[10.5px] text-slate-600">
                            {h.margin
                              ? `Fark: ${h.margin}`
                              : h.position === 1
                                ? 'Kazanan'
                                : diag?.marginSec !== null && diag?.marginSec !== undefined
                                  ? `${diag.marginSec.toFixed(2)}sn`
                                  : '-'}
                            {h.ganyan > 0 ? ` · G:${h.ganyan.toFixed(1)}` : ''}
                          </div>
                        </div>
                      </div>

                      {/* Deep Analytical Clues & Verdict per Past Race */}
                      {diag && (diag.clues.length > 0 || diag.verdictLine) && (
                        <div className="pl-8 space-y-1">
                          {diag.clues.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              {diag.clues.map((c, cIdx) => (
                                <span
                                  key={`clue-${i}-${cIdx}`}
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded tabular-nums ${clueStyle[c.tone]}`}
                                >
                                  {c.text}
                                </span>
                              ))}
                            </div>
                          )}
                          {diag.verdictLine && (
                            <p className="text-[11px] font-medium text-slate-700 leading-snug">
                              {diag.verdictLine}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {hiddenHistoryCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllHistory(true)}
                    className="w-full min-h-[40px] px-3 py-2 text-center text-xs font-bold text-rose-700 hover:bg-white/40 transition"
                  >
                    Tüm Geçmiş Koşuları Göster (+{hiddenHistoryCount} yarış daha)
                  </button>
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
            <section
              className={`${
                mobileTab === 'history' ? 'block' : 'hidden sm:block'
              } neu-card rounded-xl sm:rounded-2xl overflow-hidden`}
            >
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

          {/* 3. SON İDMANLAR */}
          <section
            className={`${
              mobileTab === 'gallops' ? 'block' : 'hidden sm:block'
            } neu-card rounded-xl sm:rounded-2xl overflow-hidden`}
          >
            <div className="px-3.5 py-2.5 border-b border-slate-300/60 flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-[13px] sm:text-sm font-bold text-slate-900">
                <Flame className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.2} />
                <span>İdman Kayıtları</span>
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
          <section
            className={`${
              mobileTab === 'summary' ? 'block' : 'hidden sm:block'
            } neu-card rounded-xl sm:rounded-2xl p-3.5 space-y-2 bg-gradient-to-br from-white/60 to-emerald-50/35`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-1.5 font-display text-[13.5px] sm:text-sm font-extrabold text-slate-900">
                <Sparkles className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>Öne Çıkan Analiz Özeti</span>
              </h4>
              {breakdown?.postMonthStateLabel && (
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-emerald-600/15 text-emerald-800 shrink-0">
                  {breakdown.postMonthStateLabel}
                </span>
              )}
            </div>
            <p className="text-[13px] sm:text-[13.5px] font-medium text-slate-800 leading-relaxed">
              {punchySummary.join(' ')}
            </p>
          </section>

          {/* 5. HAZIRLIK · BUGÜNKÜ RAKİPLERİ · UZMAN NOTLARI */}
          <section
            className={`${
              mobileTab === 'summary' || mobileTab === 'dna' ? 'block' : 'hidden sm:block'
            } neu-card rounded-xl sm:rounded-2xl p-3 sm:p-3.5 space-y-2.5`}
          >
            {/* Hazırlık */}
            <div
              className={`${
                mobileTab === 'summary' ? 'block' : 'hidden sm:block'
              } neu-inset rounded-xl p-3 space-y-1`}
            >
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
            <div
              className={`${
                mobileTab === 'dna' ? 'block' : 'hidden sm:block'
              } neu-inset rounded-xl p-3 space-y-1.5`}
            >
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
            <div
              className={`${
                mobileTab === 'summary' ? 'block' : 'hidden sm:block'
              } neu-inset rounded-xl p-3 space-y-1.5`}
            >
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

          {/* 6. BOTTOM COLLAPSED "AYRINTILAR" TOGGLE (On mobile DNA tab, auto-visible without extra tap; on desktop collapsible) */}
          <div className={`${mobileTab === 'dna' ? 'block' : 'hidden sm:block'} space-y-2.5`}>
            <button
              type="button"
              onClick={() => setShowDetails((prev) => !prev)}
              aria-expanded={showDetails}
              className="hidden sm:flex neu-btn w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-slate-800 items-center justify-between gap-2"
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

            {(showDetails || mobileTab === 'dna') && (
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

                {/* Per-Horse Factor Breakdown & Risk Flags */}
                {breakdown && (breakdown.factors?.length > 0 || breakdown.longLayoffWarning || breakdown.reconciliationTag || breakdown.workoutReadiness || breakdown.dataQualityGrade) && (
                  <section className="neu-card rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="inline-flex items-center gap-1.5 font-display text-xs sm:text-sm font-bold text-slate-900">
                        <Gauge className="w-3.5 h-3.5 text-indigo-600 shrink-0" strokeWidth={2.2} />
                        <span>Skor Kırılımı &amp; Risk Kontrolü</span>
                      </h4>
                      {breakdown.dataQualityGrade && (
                        <span
                          className={`font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-md ${
                            breakdown.dataQualityGrade === 'A'
                              ? 'bg-emerald-500/15 text-emerald-800'
                              : breakdown.dataQualityGrade === 'B'
                                ? 'bg-blue-500/15 text-blue-800'
                                : 'bg-amber-500/20 text-amber-900'
                          }`}
                        >
                          Veri Kalitesi: {breakdown.dataQualityGrade}
                          {typeof breakdown.dataQualityScore === 'number' ? ` (${breakdown.dataQualityScore}p)` : ''}
                        </span>
                      )}
                    </div>

                    {breakdown.factors && breakdown.factors.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {breakdown.factors.map((f, fIdx) => {
                          const safeMax = Math.max(1, f.max || 1);
                          const pct = Math.max(0, Math.min(100, Math.round((f.score / safeMax) * 100)));
                          const barColor =
                            pct >= 72
                              ? 'bg-emerald-600'
                              : pct >= 48
                                ? 'bg-blue-600'
                                : pct >= 28
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500';
                          return (
                            <div key={`fac-${f.key || f.label}-${fIdx}`} className="neu-inset-sm rounded-xl p-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-display font-bold text-slate-800 truncate">{f.label}</span>
                                <span className="font-mono font-extrabold text-slate-900 tabular-nums shrink-0">
                                  {f.score.toFixed(1)}/{safeMax.toFixed(0)}
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-300/70 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${barColor}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              {f.note && (
                                <p className="text-[10.5px] text-slate-600 leading-snug">{f.note}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Risk & Opportunity Flags */}
                    {(breakdown.longLayoffWarning ||
                      breakdown.reconciliationTag ||
                      breakdown.workoutReadiness?.label ||
                      (breakdown.surpriseSignals && breakdown.surpriseSignals.length > 0)) && (
                      <div className="pt-2 border-t border-slate-300/60 space-y-1.5 text-[11px]">
                        <div className="flex flex-wrap gap-1.5">
                          {breakdown.reconciliationTag && (
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold ${
                                breakdown.reconciliationTag === 'Şişmiş Favori Riski'
                                  ? 'bg-rose-500/15 text-rose-800'
                                  : breakdown.reconciliationTag === 'Değerli Sürpriz'
                                    ? 'bg-amber-500/20 text-amber-900'
                                    : 'bg-emerald-500/15 text-emerald-800'
                              }`}
                            >
                              {breakdown.reconciliationTag}
                            </span>
                          )}
                          {breakdown.workoutReadiness?.label && (
                            <span
                              className={`px-2 py-0.5 rounded-md font-bold ${
                                breakdown.workoutReadiness.raceJockeyWorked
                                  ? 'bg-emerald-500/15 text-emerald-800'
                                  : breakdown.workoutReadiness.preRaceWorked
                                    ? 'bg-blue-500/15 text-blue-800'
                                    : 'bg-slate-300/50 text-slate-700'
                              }`}
                            >
                              İdman: {breakdown.workoutReadiness.label}
                            </span>
                          )}
                          {breakdown.postMonthStateLabel && (
                            <span className="px-2 py-0.5 rounded-md font-bold bg-indigo-500/15 text-indigo-800">
                              {breakdown.postMonthStateLabel}
                            </span>
                          )}
                        </div>
                        {breakdown.longLayoffWarning && (
                          <div
                            className={`rounded-lg px-2.5 py-1.5 font-medium ${
                              breakdown.longLayoffSeverity === 'risk'
                                ? 'bg-rose-500/10 text-rose-900'
                                : 'bg-emerald-500/10 text-emerald-900'
                            }`}
                          >
                            {breakdown.longLayoffWarning}
                          </div>
                        )}
                        {breakdown.surpriseSignals && breakdown.surpriseSignals.length > 0 && (
                          <div className="text-[10.5px] text-amber-900 bg-amber-500/10 rounded-lg px-2.5 py-1.5">
                            <span className="font-bold">Sürpriz Sinyalleri:</span>{' '}
                            {breakdown.surpriseSignals.slice(0, 3).join(' · ')}
                          </div>
                        )}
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
          <div className="grid grid-cols-2 sm:flex items-center gap-1.5 sm:gap-2">
            {onOpenRaceProgram && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRaceProgram();
                }}
                className="neu-btn min-h-[44px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold text-slate-800 inline-flex items-center justify-center gap-1 whitespace-nowrap"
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
                className="neu-btn-accent min-h-[44px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current shrink-0" strokeWidth={2.2} />
                <span>Simüle Et</span>
              </button>
            )}
            {onPlayInGame && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPlayInGame();
                }}
                className="neu-btn min-h-[44px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current shrink-0" strokeWidth={2.2} />
                <span>3D Oyun</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="neu-btn-active min-h-[44px] px-3 sm:px-4 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold transition whitespace-nowrap"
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
