import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Award,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  Sparkles,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import { Horse, Race } from '../types';
import { parseSon6Entries } from '../services/scoringEngine';

interface RaceTableProps {
  race: Race;
  onHorseClick: (horse: Horse) => void;
  starredHorseIds: Set<string>;
  onToggleStarHorse: (horseId: string) => void;
  showOfficialResults: boolean;
  enrichingCount: number;
  enrichedTotal: number;
  isEnriching: boolean;
  allowEdgeBadges?: boolean;
}

type SortKey = 'number' | 'score' | 'fund' | 'agf';
type SortDir = 'asc' | 'desc';

function getWinProb(horse: Horse): number {
  const sb = horse.scoreBreakdown;
  if (!sb) return 0;
  return sb.winProbPct ?? sb.impliedWinProbPct ?? 0;
}

function getReconciliationBadge(tag?: string): { text: string; cls: string } | null {
  if (!tag || tag === 'Dengeli Aday') return null;
  if (tag === 'Onaylı Favori') {
    return { text: 'Onaylı Fav', cls: 'bg-emerald-600/15 text-emerald-800' };
  }
  if (tag === 'Değerli Sürpriz') {
    return { text: 'Değerli Sürpriz', cls: 'bg-amber-500/20 text-amber-900' };
  }
  if (tag === 'Şişmiş Favori Riski') {
    return { text: 'Şişmiş Fav Riski', cls: 'bg-rose-600/15 text-rose-800' };
  }
  return null;
}

const RaceTable: React.FC<RaceTableProps> = ({
  race,
  onHorseClick,
  starredHorseIds,
  onToggleStarHorse,
  showOfficialResults,
  enrichingCount,
  enrichedTotal,
  isEnriching,
  allowEdgeBadges = false,
}) => {
  const [sortBy, setSortBy] = useState<SortKey>('number');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [failedSilks, setFailedSilks] = useState<Record<string, boolean>>({});
  const [showFormulaGuide, setShowFormulaGuide] = useState<boolean>(false);
  const [showMobileSpotlight, setShowMobileSpotlight] = useState<boolean>(false);

  const computedAgfRankMap = useMemo(() => {
    const map = new Map<string, number>();
    const activeWithAgf = race.horses
      .filter((h) => !h.scratched && Math.max(h.agfPercentage || 0, h.agf2Percentage || 0) > 0)
      .sort(
        (a, b) =>
          Math.max(b.agfPercentage || 0, b.agf2Percentage || 0) -
          Math.max(a.agfPercentage || 0, a.agf2Percentage || 0)
      );
    activeWithAgf.forEach((h, idx) => {
      map.set(h.id, h.agfRank > 0 ? h.agfRank : idx + 1);
    });
    return map;
  }, [race.horses]);

  const handleSortClick = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'number' ? 'asc' : 'desc');
    }
  };

  const sortedHorses = useMemo(() => {
    const list = [...race.horses];
    const dirMult = sortDir === 'asc' ? 1 : -1;
    if (sortBy === 'score') {
      return list.sort((a, b) => {
        if (a.scratched !== b.scratched) return a.scratched ? 1 : -1;
        const pDiff = getWinProb(a) - getWinProb(b);
        if (Math.abs(pDiff) >= 0.05) return pDiff * dirMult;
        return (a.predictionScore - b.predictionScore) * dirMult;
      });
    }
    if (sortBy === 'fund') {
      return list.sort((a, b) => {
        if (a.scratched !== b.scratched) return a.scratched ? 1 : -1;
        const aVal =
          a.scoreBreakdown?.fundamentalWinProbPct ?? -(a.scoreBreakdown?.fundamentalRank ?? 99);
        const bVal =
          b.scoreBreakdown?.fundamentalWinProbPct ?? -(b.scoreBreakdown?.fundamentalRank ?? 99);
        if (Math.abs(aVal - bVal) >= 0.05) return (aVal - bVal) * dirMult;
        const aScore = a.scoreBreakdown?.safGucScore ?? 0;
        const bScore = b.scoreBreakdown?.safGucScore ?? 0;
        return (aScore - bScore) * dirMult;
      });
    }
    if (sortBy === 'agf') {
      return list.sort((a, b) => {
        if (a.scratched !== b.scratched) return a.scratched ? 1 : -1;
        const aVal = Math.max(a.agfPercentage, a.agf2Percentage);
        const bVal = Math.max(b.agfPercentage, b.agf2Percentage);
        return (aVal - bVal) * dirMult;
      });
    }
    return list.sort(
      (a, b) => (parseInt(a.startNumber, 10) - parseInt(b.startNumber, 10)) * dirMult
    );
  }, [race.horses, sortBy, sortDir]);

  const topPickId = useMemo(() => {
    const active = race.horses.filter((h) => !h.scratched);
    if (active.length === 0) return null;
    return active.reduce(
      (best, cur) => (cur.predictionScore > best.predictionScore ? cur : best),
      active[0]
    ).id;
  }, [race.horses]);

  const starredInRace = useMemo(
    () => race.horses.filter((h) => starredHorseIds.has(h.id)),
    [race.horses, starredHorseIds]
  );

  const officialRankedHorses = useMemo(() => {
    if (!race.hasOfficialResults) return [];
    return race.horses
      .filter((h) => h.officialResult && h.officialResult.rank > 0)
      .sort((a, b) => (a.officialResult?.rank || 99) - (b.officialResult?.rank || 99));
  }, [race.hasOfficialResults, race.horses]);

  const raceSpotlight = useMemo(() => {
    const active = race.horses.filter((h) => !h.scratched);
    if (active.length === 0) return null;
    const byModel = [...active].sort((a, b) => {
      const pDiff = getWinProb(b) - getWinProb(a);
      return Math.abs(pDiff) >= 0.05 ? pDiff : b.predictionScore - a.predictionScore;
    });
    const bestCandidate = byModel[0];
    const officialWinner =
      race.hasOfficialResults
        ? active.find((h) => h.officialResult?.rank === 1) || null
        : null;

    // Best user-beneficial difference: Saf Güç / Model beat AGF significantly or Değerli Sürpriz or Own-Jockey Workout edge
    const valueCandidate = [...active]
      .filter((h) => h.id !== bestCandidate.id || (h.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 3)
      .sort((a, b) => {
        const scoreA =
          (a.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz' ? 12 : 0) +
          (a.scoreBreakdown?.modelVsMarketEdgePct || 0) +
          (a.scoreBreakdown?.workoutReadiness?.raceJockeyWorked ? 3.5 : 0);
        const scoreB =
          (b.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz' ? 12 : 0) +
          (b.scoreBreakdown?.modelVsMarketEdgePct || 0) +
          (b.scoreBreakdown?.workoutReadiness?.raceJockeyWorked ? 3.5 : 0);
        return scoreB - scoreA;
      })[0];

    const trapCandidate = active.find(
      (h) =>
        h.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
        ((h.agfRank === 1 || h.agfPercentage >= 22) &&
          (h.scoreBreakdown?.modelVsMarketEdgePct || 0) <= -5.0)
    );

    const ownJockeyWorkCandidate = active.find(
      (h) => h.scoreBreakdown?.workoutReadiness?.raceJockeyWorked
    );

    return {
      bestCandidate,
      officialWinner,
      valueCandidate:
        valueCandidate &&
        ((valueCandidate.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 2.0 ||
          valueCandidate.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz' ||
          valueCandidate.scoreBreakdown?.workoutReadiness?.raceJockeyWorked)
          ? valueCandidate
          : null,
      trapCandidate: trapCandidate || null,
      ownJockeyWorkCandidate: ownJockeyWorkCandidate || null,
    };
  }, [race.hasOfficialResults, race.horses]);

  const maxFieldWinProb = useMemo(() => {
    let m = 10;
    for (const h of race.horses) {
      if (!h.scratched) {
        const p = getWinProb(h);
        if (p > m) m = p;
      }
    }
    return m;
  }, [race.horses]);

  return (
    <div className="space-y-3 md:space-y-4">
      <div className="w-full neu-card rounded-none md:rounded-2xl border-x-0 md:border-x overflow-hidden">
        {/* Race Info Strip — single crisp line on mobile, full details on desktop */}
        <div className="bg-slate-900 text-white px-2.5 sm:px-4 py-1.5 sm:py-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex items-center gap-x-1.5 sm:gap-x-2.5 min-w-0">
            <span className="font-display font-extrabold text-[13px] sm:text-base text-white whitespace-nowrap shrink-0">
              {race.number}. Koşu
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11.5px] sm:text-sm font-bold text-amber-400 tabular-nums whitespace-nowrap shrink-0">
              <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5" strokeWidth={2.2} />
              {race.time}
            </span>
            <span className="text-slate-500 shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="text-[11.5px] sm:text-sm font-semibold text-slate-100 truncate">
              {race.distance} {race.surfaceLabel}
            </span>
            <span className="text-slate-500 hidden sm:inline shrink-0" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-slate-300 hidden sm:inline truncate">
              {race.type} {race.groupInfo ? `(${race.groupInfo})` : ''}
            </span>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs">
            {race.paceScenario && (
              <div className="text-amber-300 font-medium hidden md:block">
                Tempo: <span className="font-semibold text-white">{race.paceScenario}</span>
              </div>
            )}
            {typeof race.trackVariantSec === 'number' && Math.abs(race.trackVariantSec) >= 0.15 && (
              <div
                className="text-slate-300 font-mono tabular-nums"
                title="Aynı gün önceki koşulardan hesaplanan nedensel pist sapması"
              >
                Pist Sapması:{' '}
                <span className={`font-bold ${race.trackVariantSec > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                  {race.trackVariantSec > 0 ? '+' : ''}
                  {race.trackVariantSec.toFixed(2)}s
                </span>
              </div>
            )}
            {race.bestTime && (
              <div className="text-slate-300" title={race.bestTimeDesc}>
                Rekor: <span className="font-mono font-bold text-white">{race.bestTime}</span>
              </div>
            )}
            {race.prizes && race.prizes[0] && (
              <div className="inline-flex items-center gap-1 text-slate-300">
                <Trophy className="w-3 h-3 text-emerald-400" strokeWidth={2.2} />
                <span className="font-mono font-bold text-emerald-400">{race.prizes[0]} ₺</span>
              </div>
            )}
          </div>

          {race.prizes && race.prizes[0] && (
            <span className="sm:hidden font-mono text-[10.5px] font-bold text-emerald-400 tabular-nums shrink-0 whitespace-nowrap">
              {race.prizes[0]} ₺
            </span>
          )}
        </div>

        {/* Mobile Compact Toggle for Spotlight + Record + Track Standard (keeps 4-5 horse rows visible on 1 screen) */}
        <div className="md:hidden px-2.5 py-1 bg-[#e6ebf3] border-b border-slate-300/60 flex items-center justify-between gap-2 text-[10.5px]">
          <button
            type="button"
            onClick={() => setShowMobileSpotlight((prev) => !prev)}
            className="flex items-center gap-1 font-bold text-slate-800 min-w-0 text-left"
            aria-expanded={showMobileSpotlight}
          >
            <Sparkles className="w-3 h-3 text-emerald-700 shrink-0" strokeWidth={2.2} />
            <span className="truncate">
              {raceSpotlight
                ? `#${(raceSpotlight.officialWinner || raceSpotlight.bestCandidate).startNumber} ${(raceSpotlight.officialWinner || raceSpotlight.bestCandidate).name}`
                : 'Koşu Özeti'}
              {race.benchmarkSummary
                ? ` · Std ${race.benchmarkSummary.avgSpeedPer100m.toFixed(2)}s`
                : ''}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-600 shrink-0 transition-transform ${
                showMobileSpotlight ? 'rotate-180' : ''
              }`}
              strokeWidth={2.2}
            />
          </button>
          <div className="flex items-center gap-2 shrink-0">
            {isEnriching ? (
              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>
                  {enrichingCount}/{enrichedTotal}
                </span>
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-slate-500">
                Detay için ata dokun
              </span>
            )}
          </div>
        </div>

        {/* Mobile expandable race metadata (Rekor / Grup / Pist Sapması / Eksik Veri) */}
        {showMobileSpotlight && (
          <div className="md:hidden px-2.5 py-1.5 bg-[#e8edf5] border-b border-slate-300/60 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-700">
            {race.type && (
              <span className="font-semibold text-slate-800">
                {race.type} {race.groupInfo ? `(${race.groupInfo})` : ''}
              </span>
            )}
            {race.bestTime && (
              <span className="font-mono tabular-nums">
                Rekor: <strong className="text-slate-900">{race.bestTime}</strong>
              </span>
            )}
            {typeof race.trackVariantSec === 'number' && Math.abs(race.trackVariantSec) >= 0.15 && (
              <span className="font-mono tabular-nums">
                Sapma:{' '}
                <strong className={race.trackVariantSec > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                  {race.trackVariantSec > 0 ? '+' : ''}
                  {race.trackVariantSec.toFixed(2)}s
                </strong>
              </span>
            )}
            {race.dataQualitySummary?.missingSummary?.length ? (
              <span className="text-amber-800 font-medium">
                {race.dataQualitySummary.missingSummary.slice(0, 2).join(' · ')}
              </span>
            ) : null}
          </div>
        )}

        {/* Symmetric Race Decision Spotlight: Always visible on desktop, expandable on mobile */}
        {raceSpotlight && (
          <div
            className={`${
              showMobileSpotlight ? 'grid' : 'hidden md:grid'
            } px-2.5 sm:px-4 py-2 sm:py-2.5 bg-[#e6ebf3] border-b border-slate-300/60 grid-cols-1 md:grid-cols-3 gap-1.5 sm:gap-2 text-xs`}
          >
            {/* Slot 1: Official Result OR Top Candidate */}
            <button
              type="button"
              onClick={() => onHorseClick(raceSpotlight.officialWinner || raceSpotlight.bestCandidate)}
              className="neu-inset-sm rounded-xl px-3 py-2 text-left hover:bg-white/50 transition-colors flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold text-slate-500">
                  {raceSpotlight.officialWinner ? 'Resmi Kazanan' : 'En Güçlü Aday'}
                </div>
                <div className="font-display font-extrabold text-slate-900 truncate">
                  #{(raceSpotlight.officialWinner || raceSpotlight.bestCandidate).startNumber}{' '}
                  {(raceSpotlight.officialWinner || raceSpotlight.bestCandidate).name}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums shrink-0">
                {raceSpotlight.officialWinner ? (
                  <span className="text-xs font-extrabold text-emerald-700">
                    1. · Gny{' '}
                    {(
                      raceSpotlight.officialWinner.officialResult?.ganyan ||
                      raceSpotlight.officialWinner.ganyan ||
                      0
                    ).toFixed(2)}
                  </span>
                ) : (
                  <span className="text-xs font-extrabold text-emerald-700">
                    %{getWinProb(raceSpotlight.bestCandidate).toFixed(1)} ·{' '}
                    {Math.round(raceSpotlight.bestCandidate.predictionScore)}p
                  </span>
                )}
              </div>
            </button>

            {/* Slot 2: Net Difference (Saf Güç vs Market Edge or Workout+Jockey) */}
            {raceSpotlight.valueCandidate ? (
              <button
                type="button"
                onClick={() => onHorseClick(raceSpotlight.valueCandidate!)}
                className="neu-inset-sm rounded-xl px-3 py-2 text-left hover:bg-white/50 transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-emerald-800">
                    {raceSpotlight.valueCandidate.scoreBreakdown?.reconciliationTag === 'Değerli Sürpriz'
                      ? 'Değerli Fark (Sürpriz)'
                      : 'Saf Güç Farkı Önde'}
                  </div>
                  <div className="font-display font-extrabold text-slate-900 truncate">
                    #{raceSpotlight.valueCandidate.startNumber} {raceSpotlight.valueCandidate.name}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 text-xs font-extrabold text-emerald-700">
                  {(raceSpotlight.valueCandidate.scoreBreakdown?.modelVsMarketEdgePct || 0) >= 1.5
                    ? `+${raceSpotlight.valueCandidate.scoreBreakdown!.modelVsMarketEdgePct!.toFixed(1)}% Fark`
                    : raceSpotlight.valueCandidate.scoreBreakdown?.workoutReadiness?.raceJockeyWorked
                      ? 'Kendi Jokeyi İdmanda'
                      : `Saf #${raceSpotlight.valueCandidate.scoreBreakdown?.fundamentalRank ?? '-'}`}
                </div>
              </button>
            ) : (
              <div className="neu-inset-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-slate-600">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-slate-500">Piyasa &amp; Saf Güç</div>
                  <div className="text-[11.5px] font-semibold text-slate-700 truncate">
                    Piyasa ile saf güç dengeli dağılımda
                  </div>
                </div>
              </div>
            )}

            {/* Slot 3: Risk Warning OR Jockey Workout Edge */}
            {raceSpotlight.trapCandidate ? (
              <button
                type="button"
                onClick={() => onHorseClick(raceSpotlight.trapCandidate!)}
                className="neu-inset-sm rounded-xl px-3 py-2 text-left hover:bg-white/50 transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-rose-700">Dikkat · Riskli Favori</div>
                  <div className="font-display font-extrabold text-slate-900 truncate">
                    #{raceSpotlight.trapCandidate.startNumber} {raceSpotlight.trapCandidate.name}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 text-xs font-bold text-rose-700">
                  AGF %{raceSpotlight.trapCandidate.agfPercentage.toFixed(0)} · Saf #
                  {raceSpotlight.trapCandidate.scoreBreakdown?.fundamentalRank ?? '-'}
                </div>
              </button>
            ) : raceSpotlight.ownJockeyWorkCandidate ? (
              <button
                type="button"
                onClick={() => onHorseClick(raceSpotlight.ownJockeyWorkCandidate!)}
                className="neu-inset-sm rounded-xl px-3 py-2 text-left hover:bg-white/50 transition-colors flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-indigo-800">Yarış Jokeyi İdmanda</div>
                  <div className="font-display font-extrabold text-slate-900 truncate">
                    #{raceSpotlight.ownJockeyWorkCandidate.startNumber}{' '}
                    {raceSpotlight.ownJockeyWorkCandidate.name}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 text-xs font-bold text-indigo-800">
                  {raceSpotlight.ownJockeyWorkCandidate.jockey}
                </div>
              </button>
            ) : (
              <div className="neu-inset-sm rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-slate-600">
                <div className="min-w-0">
                  <div className="text-[10.5px] font-bold text-slate-500">Koşu Temposu</div>
                  <div className="text-[11.5px] font-semibold text-slate-700 truncate">
                    {race.paceScenario || 'Dengeli dağılım'}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Active City × Surface × Breed × Distance Standard Bar + Formula Guide Toggle */}
        <div
          className={`${
            showMobileSpotlight ? 'flex' : 'hidden md:flex'
          } px-3 sm:px-4 py-2 bg-[#e8edf5] border-b border-slate-300/60 flex-wrap items-center justify-between gap-2 text-[11px]`}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-700 min-w-0">
            {race.benchmarkSummary ? (
              <>
                <span className="font-bold text-indigo-900 truncate">
                  Pist Standardı ({race.benchmarkSummary.scopeLabel}):
                </span>
                <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                  {race.benchmarkSummary.avgSpeedPer100m.toFixed(2)} sn/100m
                </span>
                {race.benchmarkSummary.avgSon800Sec !== null && (
                  <span className="font-mono text-slate-700 tabular-nums">
                    · S800: <strong className="text-slate-900">{race.benchmarkSummary.avgSon800Sec.toFixed(2)}s</strong>
                  </span>
                )}
                {race.benchmarkSummary.avgSon600Sec !== null && (
                  <span className="font-mono text-slate-700 tabular-nums">
                    · S600: <strong className="text-slate-900">{race.benchmarkSummary.avgSon600Sec.toFixed(2)}s</strong>
                  </span>
                )}
              </>
            ) : (
              <span className="font-semibold text-slate-600">
                Şehir × Pist × Irk × Mesafe hız standardı analiz ediliyor
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFormulaGuide((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 hover:text-rose-700 transition-colors shrink-0"
          >
            <Info className="w-3.5 h-3.5" strokeWidth={2.2} />
            <span>Saf Güç · AGF · Olasılık Formülü</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showFormulaGuide ? 'rotate-180' : ''}`}
              strokeWidth={2.2}
            />
          </button>
        </div>

        {showFormulaGuide && (
          <div className="px-3 sm:px-4 py-3 bg-[#eef2f8] border-b border-slate-300/60 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px] text-slate-700">
            <div className="neu-inset-sm rounded-xl p-2.5 space-y-1">
              <div className="font-display text-xs font-extrabold text-indigo-900">
                1. Saf Güç (AGF&apos;siz · Model A)
              </div>
              <p className="leading-relaxed">
                AGF ve ganyandan %0 etkilenir. Şehir × Pist × Irk (İngiliz/Arap) × Mesafe (≤1150 / 1200–1600 / 1700m+) hız &amp; Son 800/600 standardına göre (üstü +puan, altı −puan), rakiplerle ortak koşu (H2H), 45+ gün ara sonrası 2.–3. koşu ve kendi jokeyli idman verisiyle hesaplanır.
              </p>
            </div>
            <div className="neu-inset-sm rounded-xl p-2.5 space-y-1">
              <div className="font-display text-xs font-extrabold text-slate-900">
                2. AGF (% · Sıra)
              </div>
              <p className="leading-relaxed">
                Resmi TJK AGF1/AGF2 yüzdesini ve koşu içi AGF sıralamasını (<span className="font-mono font-bold">1. AGF, 2. AGF...</span>) gösterir. Saf Güç ile arasındaki fark değer fırsatını (<span className="text-emerald-700 font-bold">+Fark</span>) veya şişmiş favoriyi (<span className="text-rose-700 font-bold">Risk</span>) ayırır.
              </p>
            </div>
            <div className="neu-inset-sm rounded-xl p-2.5 space-y-1">
              <div className="font-display text-xs font-extrabold text-emerald-800">
                3. Olasılık (Kalibre · Model B)
              </div>
              <p className="leading-relaxed">
                Saf Güç (Model A) + AGF (% · Sıra) + 5.000 senaryolu Plackett–Luce tempo simülasyonu + 20 günlük Walk-Forward sıcaklık (T) kalibrasyonundan çıkan kazanma ihtimali (%) ve kalibre güç puanıdır (p).
              </p>
            </div>
          </div>
        )}

        {/* Sub-toolbar: Son 6 Legend & Enrichment Status (Desktop only — mobile puts hint in toggle row) */}
        <div className="hidden md:flex px-4 py-1.5 bg-[#e2e7f0] border-b border-slate-300/60 flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex items-center gap-1.5 text-slate-600">
            <span className="font-semibold text-slate-700">Son 6:</span>
            <span className="font-bold text-emerald-700">Çim</span>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-amber-900">Kum</span>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-slate-800">İlk 4 Büyük</span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {isEnriching && (
              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Analiz ({enrichingCount}/{enrichedTotal})
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Race-Level Low Confidence Data Quality Banner — single crisp line on mobile */}
        {race.dataQualitySummary?.lowConfidence && (
          <div className="px-2.5 sm:px-4 py-1 sm:py-2 bg-amber-500/12 border-b border-amber-400/35 flex items-center justify-between gap-2 text-[10.5px] sm:text-xs text-amber-950">
            <div className="inline-flex items-center gap-1.5 sm:gap-2 font-semibold min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700 shrink-0" strokeWidth={2.2} />
              <span className="truncate">
                Düşük Güven · Kalite {race.dataQualitySummary.grade} ({race.dataQualitySummary.avgScore}/100)
              </span>
            </div>
            {race.dataQualitySummary.missingSummary.length > 0 && (
              <span className="hidden sm:inline text-[11px] text-amber-900 shrink-0">
                {race.dataQualitySummary.missingSummary.slice(0, 2).join(' · ')}
              </span>
            )}
          </div>
        )}

        {/* Starred Picks Bar for Current Race */}
        {starredInRace.length > 0 && (
          <div className="px-3 sm:px-4 py-2 bg-amber-500/10 border-b border-amber-400/30 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 whitespace-nowrap">
              <Star className="w-3.5 h-3.5 text-amber-600" fill="currentColor" strokeWidth={2} />
              <span>Tuttuğum ({starredInRace.length}):</span>
            </span>
            {starredInRace.map((h, sIdx) => (
              <div
                key={`star-strip-${h.id}-${h.startNumber}-${sIdx}`}
                className="inline-flex items-center neu-card-sm rounded-lg text-xs overflow-hidden"
              >
                <button
                  onClick={() => onHorseClick(h)}
                  className="min-h-[34px] sm:min-h-[28px] px-2.5 py-1 font-semibold text-slate-800 hover:text-rose-600 transition-colors"
                  title="Atın geçmiş analizini aç"
                >
                  <span className="font-mono font-bold text-amber-700 mr-1">#{h.startNumber}</span>
                  {h.name}
                  {h.predictionScore > 0 && (
                    <span className="ml-1 font-mono text-[11px] text-emerald-700 font-bold">
                      ({Math.round(h.predictionScore)})
                    </span>
                  )}
                </button>
                <button
                  onClick={() => onToggleStarHorse(h.id)}
                  className="min-h-[34px] sm:min-h-[28px] px-2 py-1 text-slate-500 hover:text-rose-600 border-l border-slate-300/60 flex items-center justify-center"
                  title="İşareti kaldır"
                  aria-label={`${h.name} işaretini kaldır`}
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.2} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* MOBILE FULL-WIDTH SINGLE-SCREEN ROW LIST (< md) */}
        <div className="md:hidden">
          <div className="px-2 py-1 bg-[#dfe5ee] border-b border-slate-300/70 flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-tight text-slate-700">
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleSortClick('number')}
                className={`min-h-[26px] px-1 rounded-md inline-flex items-center gap-0.5 transition-colors shrink-0 ${
                  sortBy === 'number'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-300/60'
                }`}
              >
                <span>No</span>
                <ArrowUpDown className="w-2.5 h-2.5" strokeWidth={2.3} />
              </button>
              <span className="text-slate-600 truncate">Safkan · Jokey</span>
            </div>
            <button
              type="button"
              onClick={() => handleSortClick('fund')}
              className={`w-[38px] min-h-[26px] px-0.5 rounded-md shrink-0 inline-flex items-center justify-end gap-0.5 transition-colors whitespace-nowrap ${
                sortBy === 'fund'
                  ? 'bg-indigo-800 text-white'
                  : 'text-indigo-900 hover:bg-slate-300/60'
              }`}
            >
              <span>Saf</span>
              <ArrowUpDown className="w-2 h-2 shrink-0" strokeWidth={2.3} />
            </button>
            <button
              type="button"
              onClick={() => handleSortClick('agf')}
              className={`w-[42px] min-h-[26px] px-0.5 rounded-md shrink-0 inline-flex items-center justify-end gap-0.5 transition-colors whitespace-nowrap ${
                sortBy === 'agf'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-300/60'
              }`}
            >
              <span>AGF</span>
              <ArrowUpDown className="w-2 h-2 shrink-0" strokeWidth={2.3} />
            </button>
            <button
              type="button"
              onClick={() => handleSortClick('score')}
              className={`w-[54px] min-h-[26px] px-1 rounded-md shrink-0 inline-flex items-center justify-end gap-0.5 transition-colors whitespace-nowrap ${
                sortBy === 'score'
                  ? 'bg-rose-700 text-white'
                  : 'text-slate-900 hover:bg-slate-300/60'
              }`}
            >
              <span>Olasılık</span>
              <ArrowUpDown className="w-2 h-2 shrink-0" strokeWidth={2.3} />
            </button>
          </div>

          <div className="divide-y divide-slate-300/65">
            {sortedHorses.map((horse, index) => {
              const isTopPick = horse.id === topPickId && !horse.scratched;
              const isStarred = starredHorseIds.has(horse.id);
              const recBadge = getReconciliationBadge(horse.scoreBreakdown?.reconciliationTag);
              const isSurprise =
                !recBadge && (horse.scoreBreakdown?.surpriseIndex || 0) >= 58 && !horse.scratched;
              const scoreVal = Math.round(horse.predictionScore);
              const official = showOfficialResults ? horse.officialResult : undefined;
              const fundRank = horse.scoreBreakdown?.fundamentalRank;
              const fundPct = horse.scoreBreakdown?.fundamentalWinProbPct;
              const edgePct = horse.scoreBreakdown?.modelVsMarketEdgePct ?? 0;
              const displayAgf = Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
              const resolvedAgfRank = computedAgfRankMap.get(horse.id) ?? horse.agfRank;
              const showPositiveEdge =
                !horse.scratched && displayAgf > 0 && (edgePct >= 2.5 || (allowEdgeBadges && edgePct >= 2.0));
              const showRiskWarning =
                !horse.scratched &&
                (horse.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
                  ((resolvedAgfRank === 1 || displayAgf >= 22) && edgePct <= -5.0));

              const winProb = getWinProb(horse);
              const probRatio = Math.max(4, Math.min(100, Math.round((winProb / maxFieldWinProb) * 100)));
              const son6Entries = parseSon6Entries(horse.lastSix || '');

              let scoreTextClass = 'text-slate-800';
              let probBarClass = 'bg-slate-500';
              if (scoreVal >= 65) {
                scoreTextClass = 'text-emerald-700';
                probBarClass = 'bg-emerald-600';
              } else if (scoreVal >= 48) {
                scoreTextClass = 'text-blue-700';
                probBarClass = 'bg-blue-600';
              }

              return (
                <div
                  key={`mobile-strip-${horse.id}-${horse.startNumber}-${index}`}
                  onClick={() => onHorseClick(horse)}
                  className={`min-h-[54px] px-2 py-1.5 flex items-center gap-1 transition-colors cursor-pointer active:bg-white/60 ${
                    horse.scratched
                      ? 'opacity-50 bg-slate-200/50'
                      : isStarred
                        ? 'bg-amber-400/12'
                        : isTopPick
                          ? 'bg-emerald-500/[0.09]'
                          : 'hover:bg-white/35'
                  }`}
                >
                  {/* Star + Start Number + Horse Name + Jockey & Compact Son 6 */}
                  <div className="flex items-center gap-1 flex-1 min-w-0">
                    <button
                      type="button"
                      aria-label={isStarred ? 'Tuttuğum attan çıkar' : 'Tuttuğum at olarak işaretle'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStarHorse(horse.id);
                      }}
                      className={`w-5 h-10 -ml-0.5 rounded-md inline-flex items-center justify-center shrink-0 transition-transform active:scale-90 ${
                        isStarred ? 'text-amber-600' : 'text-slate-400'
                      }`}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={isStarred ? 'currentColor' : 'none'}
                        strokeWidth={2.2}
                      />
                    </button>

                    <span
                      className={`w-[22px] h-[22px] rounded-md font-mono text-[10.5px] font-extrabold flex items-center justify-center shrink-0 tabular-nums ${
                        isStarred
                          ? 'bg-amber-400/35 text-amber-950'
                          : isTopPick
                            ? 'bg-emerald-600 text-white'
                            : 'neu-inset-sm text-slate-800'
                      }`}
                    >
                      {horse.startNumber}
                    </span>

                    <div className="min-w-0 flex-1 pl-0.5">
                      <div className="flex items-center justify-between gap-1 min-w-0">
                        <span className="font-display font-extrabold text-[13px] text-slate-900 truncate leading-tight">
                          {horse.name}
                        </span>
                        {official && (
                          <span className="shrink-0">
                            {renderOfficialRank(horse, official)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-600 leading-tight mt-0.5 min-w-0">
                        {horse.scratched ? (
                          <span className="font-bold text-rose-600">KOŞMAZ</span>
                        ) : (
                          <>
                            <span className="truncate font-semibold text-slate-700 min-w-0 flex-1">
                              {horse.jockey}
                            </span>
                            {son6Entries.length > 0 ? (
                              <span className="inline-flex items-baseline gap-[1px] font-mono tabular-nums shrink-0">
                                {son6Entries.map((entry, sIdx) => {
                                  const isTop4 = entry.pos >= 1 && entry.pos <= 4;
                                  const sColor =
                                    entry.surfaceCode === 'C'
                                      ? 'text-emerald-700'
                                      : entry.surfaceCode === 'S'
                                        ? 'text-slate-700'
                                        : 'text-amber-900';
                                  return (
                                    <span
                                      key={sIdx}
                                      className={`${sColor} ${
                                        isTop4
                                          ? 'text-[10.5px] font-black'
                                          : 'text-[9px] font-medium opacity-70'
                                      }`}
                                    >
                                      {entry.pos}
                                    </span>
                                  );
                                })}
                              </span>
                            ) : horse.lastSixClean ? (
                              <span className="font-mono text-[9.5px] font-bold text-slate-700 shrink-0">
                                {horse.lastSixClean}
                              </span>
                            ) : null}
                          </>
                        )}
                      </div>

                      {!horse.scratched &&
                        ((isTopPick && !official) ||
                          (!isTopPick && recBadge) ||
                          (!isTopPick && isSurprise) ||
                          horse.scoreBreakdown?.longLayoffSeverity === 'risk' ||
                          horse.scoreBreakdown?.longLayoffSeverity === 'dinclik') && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[9.5px] font-extrabold leading-tight">
                            {isTopPick && !official && (
                              <span className="text-emerald-700">1. Aday</span>
                            )}
                            {!isTopPick && recBadge && (
                              <span
                                className={
                                  recBadge.text === 'Değerli Sürpriz'
                                    ? 'text-amber-700'
                                    : recBadge.text === 'Şişmiş Fav Riski'
                                      ? 'text-rose-700'
                                      : 'text-emerald-700'
                                }
                              >
                                {recBadge.text === 'Değerli Sürpriz'
                                  ? 'Değer'
                                  : recBadge.text === 'Şişmiş Fav Riski'
                                    ? 'Risk'
                                    : 'Onay'}
                              </span>
                            )}
                            {!isTopPick && isSurprise && (
                              <span className="text-amber-700">Sürpriz</span>
                            )}
                            {horse.scoreBreakdown?.longLayoffSeverity === 'risk' && (
                              <span
                                className="text-rose-700"
                                title={horse.scoreBreakdown.longLayoffWarning}
                              >
                                {horse.daysSinceLastRace}g Ara Riski
                              </span>
                            )}
                            {horse.scoreBreakdown?.longLayoffSeverity === 'dinclik' && (
                              <span
                                className="text-emerald-700"
                                title={horse.scoreBreakdown.longLayoffWarning}
                              >
                                Dinçlik
                              </span>
                            )}
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Col 2: Saf Güç */}
                  <div className="w-[38px] shrink-0 text-right font-mono tabular-nums leading-tight">
                    {horse.scratched || typeof fundPct !== 'number' ? (
                      <span className="text-[11px] text-slate-400">-</span>
                    ) : (
                      <>
                        <div
                          className={`text-[11px] font-extrabold ${
                            fundRank && fundRank <= 2 ? 'text-indigo-800' : 'text-slate-800'
                          }`}
                        >
                          %{fundPct.toFixed(0)}
                        </div>
                        <div className="text-[9px] font-semibold text-slate-500">
                          {fundRank ? `#${fundRank}` : '-'}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Col 3: AGF (% + Sıra) */}
                  <div className="w-[42px] shrink-0 text-right font-mono tabular-nums leading-tight">
                    {horse.scratched || displayAgf <= 0 ? (
                      <span className="text-[11px] text-slate-400">
                        {horse.ganyan > 0 && !horse.scratched ? `${horse.ganyan.toFixed(1)}g` : '-'}
                      </span>
                    ) : (
                      <>
                        <div
                          className={`text-[11px] font-bold ${
                            showRiskWarning
                              ? 'text-rose-700'
                              : displayAgf >= 20
                                ? 'text-emerald-700'
                                : 'text-slate-800'
                          }`}
                        >
                          %{displayAgf.toFixed(1)}
                        </div>
                        <div className="text-[9px] font-semibold">
                          <span className="text-slate-600">
                            {resolvedAgfRank > 0 ? `${resolvedAgfRank}.` : '-'}
                          </span>
                          {showPositiveEdge && (
                            <span className="text-emerald-700 font-bold ml-0.5">+</span>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Col 4: Olasılık (Kalibre) + Proportional Probability Fill */}
                  <div className="w-[54px] shrink-0 text-right font-mono tabular-nums leading-tight bg-[#dfe5ee]/90 rounded-lg px-1.5 py-1">
                    {horse.scratched ? (
                      <span className="text-[11px] text-slate-400">-</span>
                    ) : (
                      <>
                        <div className="flex items-center justify-end gap-0.5">
                          {horse.scoreBreakdown?.engine2Confidence?.hasHighDivergenceWarning && (
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                          )}
                          <span className={`text-[11.5px] font-black ${scoreTextClass}`}>
                            %{winProb.toFixed(1)}
                          </span>
                        </div>
                        <div className="text-[9px] font-bold text-slate-600 whitespace-nowrap">
                          {typeof horse.scoreBreakdown?.top2ProbPct === 'number'
                            ? `İ2 %${Math.round(horse.scoreBreakdown.top2ProbPct)}`
                            : `${scoreVal}p`}
                        </div>
                        <div className="h-[2.5px] w-full bg-slate-300/70 rounded-full overflow-hidden mt-0.5">
                          <div
                            className={`h-full rounded-full ${probBarClass}`}
                            style={{ width: `${probRatio}%` }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* DESKTOP / TABLET RESPONSIVE TABLE (>= md) — Clean Saf Güç + AGF (% · Sıra) + Olasılık */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse table-auto">
            <thead>
              <tr className="text-[11px] text-slate-600 bg-[#dfe5ee] border-b border-slate-300/70 font-semibold uppercase tracking-wide">
                <th className="py-2.5 px-1.5 text-center w-8" title="Tuttuğum atı işaretle">
                  <Star className="w-3.5 h-3.5 mx-auto text-amber-600" strokeWidth={2.2} />
                </th>
                <th className="py-2.5 px-1.5 text-center w-12">
                  <button
                    type="button"
                    onClick={() => handleSortClick('number')}
                    className={`inline-flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-md transition-colors ${
                      sortBy === 'number'
                        ? 'bg-slate-900 text-white font-bold'
                        : 'hover:bg-slate-300/60 text-slate-700'
                    }`}
                    title="Program numarasına göre sırala"
                  >
                    <span>No</span>
                    <ArrowUpDown className="w-2.5 h-2.5" strokeWidth={2.3} />
                  </button>
                </th>
                <th className="py-2.5 px-1.5 text-center w-10">Forma</th>
                <th className="py-2.5 px-2 min-w-[180px]">Safkan &amp; Jokey</th>
                <th className="py-2.5 px-2 text-center">Son 6</th>
                <th className="py-2.5 px-2 text-center">
                  <button
                    type="button"
                    onClick={() => handleSortClick('fund')}
                    className={`inline-flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-md transition-colors whitespace-nowrap ${
                      sortBy === 'fund'
                        ? 'bg-indigo-700 text-white font-bold'
                        : 'hover:bg-slate-300/60 text-indigo-900'
                    }`}
                    title="AGF ve Ganyan kullanmadan Saf Atletik Güç (Şehir/Pist/Irk/Mesafe hız standardı, S800/S600, Bradley-Terry H2H, İdman, Koşu Döngüsü)"
                  >
                    <span>Saf Güç (AGF&apos;siz)</span>
                    <ArrowUpDown className="w-2.5 h-2.5" strokeWidth={2.3} />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleSortClick('agf')}
                    className={`inline-flex items-center justify-end gap-0.5 px-1.5 py-1 rounded-md transition-colors ml-auto whitespace-nowrap ${
                      sortBy === 'agf'
                        ? 'bg-slate-900 text-white font-bold'
                        : 'hover:bg-slate-300/60 text-slate-700'
                    }`}
                    title="Resmi AGF yüzdesi, AGF sırası ve Ganyan oranı"
                  >
                    <span>AGF (% · Sıra)</span>
                    <ArrowUpDown className="w-2.5 h-2.5" strokeWidth={2.3} />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-center w-36 bg-slate-900 text-white">
                  <button
                    type="button"
                    onClick={() => handleSortClick('score')}
                    className={`inline-flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-md transition-colors w-full whitespace-nowrap ${
                      sortBy === 'score'
                        ? 'bg-rose-600 text-white font-extrabold'
                        : 'hover:bg-slate-800 text-white'
                    }`}
                    title="Saf Güç + AGF + 5.000 senaryolu Plackett-Luce + Walk-Forward kalibrasyonu ile hesaplanan olasılık"
                  >
                    <span>Olasılık (Kalibre)</span>
                    <ArrowUpDown className="w-2.5 h-2.5" strokeWidth={2.3} />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-center w-14 bg-slate-800 text-amber-300 border-l border-slate-700">
                  Sonuç
                </th>
              </tr>
            </thead>
            <tbody className="text-sm divide-y divide-slate-300/55">
              {sortedHorses.map((horse, index) => {
                const isTopPick = horse.id === topPickId && !horse.scratched;
                const isStarred = starredHorseIds.has(horse.id);
                const recBadge = getReconciliationBadge(horse.scoreBreakdown?.reconciliationTag);
                const isSurprise =
                  !recBadge && (horse.scoreBreakdown?.surpriseIndex || 0) >= 58 && !horse.scratched;
                const scoreVal = Math.round(horse.predictionScore);
                const fundRank = horse.scoreBreakdown?.fundamentalRank;
                const fundPct = horse.scoreBreakdown?.fundamentalWinProbPct;
                const displayAgf = Math.max(horse.agfPercentage || 0, horse.agf2Percentage || 0);
                const resolvedAgfRank = computedAgfRankMap.get(horse.id) ?? horse.agfRank;
                const stdDelta = horse.scoreBreakdown?.standardDeltaPer100m;
                const h2h = horse.scoreBreakdown?.h2hSummary;

                let scoreTextClass = 'text-slate-700';
                if (scoreVal >= 65) scoreTextClass = 'text-emerald-700 font-extrabold';
                else if (scoreVal >= 48) scoreTextClass = 'text-blue-700 font-bold';

                const silkKey = `${horse.id}-${horse.startNumber}`;
                const showImg = horse.formaUrl && !failedSilks[silkKey];
                const official = showOfficialResults ? horse.officialResult : undefined;
                const edgePct = horse.scoreBreakdown?.modelVsMarketEdgePct ?? 0;
                const showPositiveEdge =
                  !horse.scratched && displayAgf > 0 && (edgePct >= 2.5 || (allowEdgeBadges && edgePct >= 2.0));
                const showRiskWarning =
                  !horse.scratched &&
                  (horse.scoreBreakdown?.reconciliationTag === 'Şişmiş Favori Riski' ||
                    ((resolvedAgfRank === 1 || displayAgf >= 22) && edgePct <= -5.0));
                const workout = horse.scoreBreakdown?.workoutReadiness;

                return (
                  <tr
                    key={`${horse.id}-${horse.startNumber}-${index}`}
                    onClick={() => onHorseClick(horse)}
                    className={`cursor-pointer transition-colors group ${
                      horse.scratched
                        ? 'bg-slate-200/50 opacity-55'
                        : isStarred
                          ? 'bg-amber-400/10 hover:bg-amber-400/15'
                          : isTopPick
                            ? 'bg-emerald-500/10 hover:bg-emerald-500/15'
                            : 'hover:bg-white/45'
                    }`}
                  >
                    <td
                      className="py-2.5 px-1.5 text-center"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStarHorse(horse.id);
                      }}
                    >
                      <button
                        type="button"
                        aria-label={isStarred ? 'Tuttuğum attan çıkar' : 'Tuttuğum at olarak işaretle'}
                        title={isStarred ? 'İşareti kaldır' : 'Tuttuğum at olarak işaretle'}
                        className={`w-7 h-7 rounded-lg inline-flex items-center justify-center transition-transform active:scale-90 ${
                          isStarred
                            ? 'text-amber-600 neu-inset-sm'
                            : 'text-slate-400 hover:text-amber-600'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isStarred ? 'currentColor' : 'none'}
                          strokeWidth={2.2}
                        />
                      </button>
                    </td>

                    <td className="py-2.5 px-1.5 text-center">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-md font-mono text-xs font-bold tabular-nums ${
                          isStarred
                            ? 'bg-amber-400/30 text-amber-950'
                            : 'neu-inset-sm text-slate-800'
                        }`}
                      >
                        {horse.startNumber}
                      </span>
                    </td>

                    <td className="py-2.5 px-1.5 text-center">
                      {showImg ? (
                        <img
                          src={horse.formaUrl}
                          alt={`${horse.name} forması`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedSilks((prev) => ({ ...prev, [silkKey]: true }))
                          }
                          className="w-7 h-7 mx-auto object-contain rounded"
                        />
                      ) : (
                        <div
                          className={`w-7 h-7 rounded-md mx-auto flex items-center justify-center text-[10px] font-mono text-white font-bold ${
                            index % 3 === 0
                              ? 'bg-rose-600'
                              : index % 3 === 1
                                ? 'bg-blue-600'
                                : 'bg-emerald-600'
                          }`}
                        >
                          {horse.startNumber}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2 max-w-[270px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-display font-bold text-[13.5px] text-slate-900 group-hover:text-rose-600 transition-colors truncate">
                          {horse.name}
                        </span>
                        {isTopPick && (
                          <span className="text-[10px] font-bold uppercase text-emerald-700 shrink-0">
                            · 1. Aday
                          </span>
                        )}
                        {recBadge && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${recBadge.cls}`}>
                            {recBadge.text}
                          </span>
                        )}
                        {isSurprise && (
                          <span className="text-[10px] font-bold uppercase text-amber-700 shrink-0">
                            · Sürpriz
                          </span>
                        )}
                        {!horse.scratched && horse.scoreBreakdown?.longLayoffSeverity === 'risk' && (
                          <span
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 shrink-0"
                            title={horse.scoreBreakdown.longLayoffWarning}
                          >
                            {horse.daysSinceLastRace}g Ara Riski
                          </span>
                        )}
                        {!horse.scratched && horse.scoreBreakdown?.longLayoffSeverity === 'dinclik' && (
                          <span
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0"
                            title={horse.scoreBreakdown.longLayoffWarning}
                          >
                            Dinçlik ({horse.daysSinceLastRace}g)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-x-1.5 text-slate-600 truncate">
                        {horse.scratched ? (
                          <span className="font-bold text-rose-600">KOŞMAZ</span>
                        ) : (
                          <>
                            <span className="font-semibold text-slate-700">{horse.jockey}</span>
                            {workout?.preRaceWorked && (
                              <span
                                className={`font-semibold ${
                                  workout.raceJockeyWorked ? 'text-indigo-800' : 'text-slate-600'
                                }`}
                                title={workout.latestWorkDate ? `Yarış öncesi idman: ${workout.latestWorkDate}` : 'Yarış öncesi güncel idman'}
                              >
                                · {workout.label}
                              </span>
                            )}
                            {horse.scoreBreakdown?.restCycleLabel &&
                              horse.scoreBreakdown.restCycleLabel !== 'Standart Aralık' && (
                                <span
                                  className={`font-semibold ${
                                    horse.scoreBreakdown.restCycleLabel.includes('Risk')
                                      ? 'text-rose-700'
                                      : horse.scoreBreakdown.restCycleLabel.includes('Dinlen') ||
                                          horse.scoreBreakdown.restCycleLabel.includes('Açıldı') ||
                                          horse.scoreBreakdown.restCycleLabel.includes('Hedef') ||
                                          horse.scoreBreakdown.restCycleLabel.includes('Dinçlik')
                                        ? 'text-emerald-700'
                                        : 'text-amber-700'
                                  }`}
                                >
                                  · {horse.scoreBreakdown.restCycleLabel}
                                </span>
                              )}
                            {typeof stdDelta === 'number' && Math.abs(stdDelta) >= 0.04 && (
                              <span
                                className={`font-mono font-bold ${
                                  stdDelta > 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                                title={horse.scoreBreakdown?.hippoBenchmarkNote || 'Pist hız standardı farkı'}
                              >
                                · {stdDelta > 0 ? '+' : ''}
                                {stdDelta.toFixed(2)}s Std
                              </span>
                            )}
                            {h2h && (
                              <span
                                className="font-mono font-bold text-indigo-800"
                                title="Bugünkü rakiplerle ortak koşular"
                              >
                                · H2H {h2h.label}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      {renderLastSix(horse.lastSix)}
                    </td>

                    <td className="py-2.5 px-2 text-center font-mono tabular-nums whitespace-nowrap">
                      {horse.scratched || typeof fundPct !== 'number' ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-col items-center leading-tight">
                          <span
                            className={`text-xs font-extrabold ${
                              fundRank && fundRank <= 2 ? 'text-indigo-800' : 'text-slate-700'
                            }`}
                          >
                            {fundRank ? `#${fundRank} ` : ''}%{fundPct.toFixed(1)}
                          </span>
                          <span className="text-[9.5px] font-mono text-slate-500">
                            {typeof horse.scoreBreakdown?.safGucScore === 'number'
                              ? `Saf ${horse.scoreBreakdown.safGucScore}p`
                              : "AGF'siz Sıra"}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {horse.scratched ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-col items-end leading-tight">
                          <div className="text-xs inline-flex items-center gap-1">
                            <span
                              className={
                                displayAgf >= 20
                                  ? 'text-emerald-700 font-bold'
                                  : 'text-slate-800 font-semibold'
                              }
                            >
                              {displayAgf > 0 ? `%${displayAgf.toFixed(1)}` : '-'}
                            </span>
                            {resolvedAgfRank > 0 && (
                              <span className="text-[10px] font-bold px-1 py-0.2 rounded bg-slate-200/80 text-slate-800">
                                {resolvedAgfRank}. AGF
                              </span>
                            )}
                            {horse.ganyan > 0 && (
                              <span className="text-slate-500 font-bold">
                                ({horse.ganyan.toFixed(2)})
                              </span>
                            )}
                          </div>
                          {showPositiveEdge ? (
                            <span
                              className="text-[10px] font-bold text-emerald-700"
                              title="Saf Güç ve Kalibrasyon, AGF oranından daha yüksek şans veriyor"
                            >
                              +{edgePct.toFixed(1)}% Değer Farkı
                            </span>
                          ) : showRiskWarning ? (
                            <span
                              className="text-[10px] font-bold text-rose-700"
                              title="Saf Güç bu favoriyi AGF piyasasından daha riskli görüyor"
                            >
                              {edgePct.toFixed(1)}% Risk Farkı
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-2 text-center bg-[#dfe5ee]/70 border-l border-slate-300/60">
                      {horse.scratched ? (
                        <span className="text-xs text-slate-400">-</span>
                      ) : (
                        <div
                          className="flex flex-col items-center leading-tight"
                          title={
                            horse.scoreBreakdown?.engine2Confidence
                              ? `Güven %${horse.scoreBreakdown.engine2Confidence.confidenceScore} · Veri Kapsamı %${horse.scoreBreakdown.engine2Confidence.dataCoveragePct}`
                              : horse.scoreBreakdown?.calibratedDetail?.reconciliationSummary || ''
                          }
                        >
                          <div className="inline-flex items-center gap-1">
                            <span className={`font-mono text-sm font-extrabold tabular-nums ${scoreTextClass}`}>
                              %{getWinProb(horse).toFixed(1)}
                            </span>
                            {horse.scoreBreakdown?.engine2Confidence?.hasHighDivergenceWarning && (
                              <span
                                className="inline-flex items-center shrink-0"
                                title="Model A ile AGF arasında yüksek ayrışma"
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] font-bold text-slate-600 tabular-nums whitespace-nowrap">
                            {typeof horse.scoreBreakdown?.top2ProbPct === 'number' &&
                            typeof horse.scoreBreakdown?.top3ProbPct === 'number'
                              ? `İ2:%${Math.round(horse.scoreBreakdown.top2ProbPct)} · İ3:%${Math.round(horse.scoreBreakdown.top3ProbPct)}`
                              : `Kalibre ${scoreVal}p`}
                          </span>
                          {horse.scoreBreakdown?.engine2Confidence && (
                            <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">
                              Güven %{horse.scoreBreakdown.engine2Confidence.confidenceScore}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* SONUÇ */}
                    <td className="py-2.5 px-2 text-center bg-[#dfe5ee]/40 border-l border-slate-300/60">
                      {renderOfficialRank(horse, official)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Honest Statistical Disclaimer Footer */}
        <div className="px-3.5 sm:px-4 py-2 bg-[#dfe5ee]/60 border-t border-slate-300/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>Yarış sonucu kesin değildir. Bu analiz geçmiş verilere dayalı istatistiksel olasılık sunar.</span>
          {race.snapshotMeta && (
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {race.snapshotMeta.modelVersion} · {race.snapshotMeta.ingestMode}
            </span>
          )}
        </div>
      </div>

      {/* INLINE OFFICIAL RACE RESULT BELOW THE RACE TABLE (Shown when race is officially finished & results requested) */}
      {officialRankedHorses.length > 0 && (
        <section className="neu-card rounded-none md:rounded-2xl border-x-0 md:border-x overflow-hidden">
          <div className="bg-slate-900 text-white px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-display text-xs sm:text-sm font-bold">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={2.2} />
              <span>
                Resmi TJK Koşu Sonucu · {race.number}. Koşu ({race.distance} {race.surfaceLabel})
              </span>
            </div>
            <span className="text-[11px] font-mono text-emerald-400">
              Ganyan · Fark / Mesafe · Bitiriş Derecesi
            </span>
          </div>

          {/* Mobile Card List (< sm) */}
          <div className="sm:hidden divide-y divide-slate-300/55">
            {officialRankedHorses.map((h, oIdx) => {
              const off = h.officialResult!;
              const gny = off.ganyan || h.ganyan || 0;
              return (
                <button
                  key={`mobile-inline-official-${race.number}-${h.id}-${h.startNumber}-${oIdx}`}
                  type="button"
                  onClick={() => onHorseClick(h)}
                  className="w-full text-left p-3 hover:bg-white/45 transition-colors flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {renderOfficialRank(h, off)}
                    <div className="min-w-0">
                      <div className="font-display text-xs font-bold text-slate-900 truncate">
                        <span className="font-mono text-slate-500 mr-1">#{h.startNumber}</span>
                        {h.name}
                      </div>
                      <div className="text-[11px] text-slate-600 truncate">
                        {h.jockey}
                        {off.lateBreak ? (
                          <span className="text-rose-700 font-semibold ml-1.5">
                            · G.Çıkış: {off.lateBreak}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className="text-xs font-bold text-emerald-800">{off.time || '-'}</div>
                    <div className="text-[11px] text-slate-600">
                      {off.margin || (off.rank === 1 ? 'Kazanan' : '-')}
                      {gny > 0 ? ` · Gny:${gny.toFixed(2)}` : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop / Tablet Table (>= sm) */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#dfe5ee] text-slate-700 border-b border-slate-300/70">
                <tr>
                  <th className="py-2 px-3 font-semibold">Sıra</th>
                  <th className="py-2 px-3 font-semibold">No / Safkan</th>
                  <th className="py-2 px-3 font-semibold">Jokey</th>
                  <th className="py-2 px-3 font-semibold text-right">Ganyan</th>
                  <th className="py-2 px-3 font-semibold text-right">Fark / Mesafe</th>
                  <th className="py-2 px-3 font-semibold text-right">Bitiriş Derecesi</th>
                  <th className="py-2 px-3 font-semibold text-right hidden md:table-cell">Geç Çıkış</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/50">
                {officialRankedHorses.map((h, oIdx) => {
                  const off = h.officialResult!;
                  const gny = off.ganyan || h.ganyan || 0;
                  return (
                    <tr
                      key={`inline-official-${race.number}-${h.id}-${h.startNumber}-${oIdx}`}
                      onClick={() => onHorseClick(h)}
                      className="hover:bg-white/45 cursor-pointer transition-colors"
                    >
                      <td className="py-2 px-3">{renderOfficialRank(h, off)}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        <span className="font-mono text-slate-500 mr-1.5">#{h.startNumber}</span>
                        {h.name}
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{h.jockey}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {gny > 0 ? gny.toFixed(2) : '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700 whitespace-nowrap">
                        {off.margin || (off.rank === 1 ? 'Kazanan' : '-')}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-emerald-800 whitespace-nowrap tabular-nums">
                        {off.time || '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-rose-700 hidden md:table-cell whitespace-nowrap">
                        {off.lateBreak || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

function renderOfficialRank(horse: Horse, official?: Horse['officialResult']) {
  if (horse.scratched) {
    return (
      <span className="text-[11px] font-semibold text-rose-500" title="Koşmaz">
        -
      </span>
    );
  }
  if (!official || official.rank <= 0) {
    return <span className="text-xs text-slate-300 font-medium">-</span>;
  }

  const tooltip = [
    `${official.rank}. sırada bitirdi`,
    official.time && official.time !== '-' ? `Derece: ${official.time}` : '',
    official.margin ? `Fark: ${official.margin}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded font-mono text-xs tabular-nums ${
        official.rank === 1
          ? 'bg-emerald-600 text-white font-black'
          : official.rank === 2
            ? 'bg-blue-600 text-white font-bold'
            : official.rank === 3
              ? 'bg-amber-600 text-white font-bold'
              : official.rank === 4
                ? 'bg-slate-700 text-white font-bold'
                : 'bg-slate-200 text-slate-700 font-semibold'
      }`}
    >
      {official.rank}.
    </span>
  );
}

function renderLastSix(rawLastSix: string) {
  const entries = parseSon6Entries(rawLastSix);
  if (entries.length === 0) return <span className="text-slate-300">-</span>;

  return (
    <div className="flex justify-center items-baseline gap-0.5 font-mono tabular-nums">
      {entries.map((entry, i) => {
        const isTop4 = entry.pos >= 1 && entry.pos <= 4;

        let surfaceClass = 'text-amber-900 border-amber-800/35';
        let surfTitle = 'Kum';
        if (entry.surfaceCode === 'C') {
          surfaceClass = 'text-emerald-700 border-emerald-600/40';
          surfTitle = 'Çim';
        } else if (entry.surfaceCode === 'S') {
          surfaceClass = 'text-slate-700 border-slate-400/45';
          surfTitle = 'Sentetik';
        } else if (entry.surfaceCode === 'K') {
          surfaceClass = 'text-amber-900 border-amber-800/40';
          surfTitle = 'Kum';
        }

        const sizeClass = isTop4
          ? 'text-[16px] font-black leading-none border-b-2 pb-0.5'
          : 'text-[11px] font-medium leading-none opacity-80';

        return (
          <span
            key={i}
            className={`${surfaceClass} ${sizeClass} px-0.5`}
            title={`${surfTitle} pist: ${entry.pos === 0 ? '10+' : `${entry.pos}.`}`}
          >
            {entry.pos}
          </span>
        );
      })}
    </div>
  );
}

export default RaceTable;