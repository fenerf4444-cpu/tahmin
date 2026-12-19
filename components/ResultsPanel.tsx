import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Award,
  Bot,
  Brain,
  CalendarDays,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Flag,
  History,
  LogIn,
  LogOut,
  MapPin,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Ticket,
  Timer,
  TrendingUp,
  Trophy,
  Tv,
  Zap,
} from 'lucide-react';
import {
  AiLearningMemoryState,
  ArchivedRacePrediction,
  GanyanBotCacheEntry,
  Hippodrome,
  Horse,
  Race,
  SimulatedRaceResult,
  WinningCouponRecord,
} from '../types';
import {
  buildInstantAutopsySummary,
  buildRaceLearningKey,
  computeDeterministicPostRaceDiagnostics,
} from '../services/aiLearningService';
import SocialCouponShareModal, {
  formatTlCurrency,
  ShareableCouponData,
} from './SocialCouponShareModal';
import WinningCouponTemplateCard from './WinningCouponTemplateCard';

interface ResultsPanelProps {
  hippodrome: Hippodrome;
  selectedRace: Race | null;
  simResultsMap: Record<string, SimulatedRaceResult>;
  onFetchOfficialResults: (hippo: Hippodrome) => void;
  resultsRefreshing: boolean;
  lastAutoResultsSyncAt?: number | null;
  onSelectRaceIndex: (idx: number) => void;
  onSyncRaceIndex?: (idx: number) => void;
  onStartSimulation: (raceIdxOverride?: number) => void;
  onInspectHorse?: (raceIndex: number, horse: Horse) => void;
  raceArchives: ArchivedRacePrediction[];
  archiveSyncing: boolean;
  archiveStatusMsg: string;
  archiveLatestDate: string | null;
  onArchiveLatestDay: () => void;
  firebaseUser: User | null;
  authBusy: boolean;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  winningCoupons?: WinningCouponRecord[];
  ganyanBotCache?: Record<string, GanyanBotCacheEntry>;
  requestedSubTab?: ResultsSubTab;
  requestedSubTabNonce?: number;
  aiLearningMemory?: AiLearningMemoryState;
  aiLearningBusyKey?: string | null;
  aiLearningError?: string | null;
  onAnalyzeRaceAutopsy?: (raceIndex: number) => void;
}

type ResultsSubTab = 'bulletin' | 'simulation' | 'winning' | 'archive';
type ArchiveDateFilter = 'all' | 'latest_past' | 'today' | string;
type ArchiveSectionView = 'races' | 'bot';

export const ResultsPanel: React.FC<ResultsPanelProps> = ({
  hippodrome,
  selectedRace,
  simResultsMap,
  onFetchOfficialResults,
  resultsRefreshing,
  lastAutoResultsSyncAt,
  onSelectRaceIndex,
  onSyncRaceIndex,
  onStartSimulation,
  onInspectHorse,
  raceArchives,
  archiveSyncing,
  archiveStatusMsg,
  archiveLatestDate,
  onArchiveLatestDay,
  firebaseUser,
  authBusy,
  onSignInGoogle,
  onSignOutGoogle,
  winningCoupons = [],
  ganyanBotCache = {},
  requestedSubTab,
  requestedSubTabNonce = 0,
  aiLearningMemory,
  aiLearningBusyKey,
  aiLearningError,
  onAnalyzeRaceAutopsy,
}) => {
  const [subTab, setSubTab] = useState<ResultsSubTab>(requestedSubTab || 'bulletin');
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);
  const [bulletinRaceIdx, setBulletinRaceIdx] = useState<number>(() => {
    if (!selectedRace) return 0;
    const idx = hippodrome.races.findIndex((r) => r.number === selectedRace.number);
    return idx >= 0 ? idx : 0;
  });

  useEffect(() => {
    if (requestedSubTab && requestedSubTabNonce > 0) {
      setSubTab(requestedSubTab);
    }
  }, [requestedSubTab, requestedSubTabNonce]);

  useEffect(() => {
    if (!selectedRace) return;
    const idx = hippodrome.races.findIndex((r) => r.number === selectedRace.number);
    if (idx >= 0) setBulletinRaceIdx(idx);
  }, [hippodrome.key, hippodrome.races, selectedRace]);

  const [showAllBulletinRows, setShowAllBulletinRows] = useState<boolean>(false);
  const [dateFilter, setDateFilter] = useState<ArchiveDateFilter>('all');
  const [hippoFilter, setHippoFilter] = useState<string>('ALL');
  const [archiveView, setArchiveView] = useState<ArchiveSectionView>('races');
  const [archiveSearch, setArchiveSearch] = useState<string>('');
  const [visibleArchiveCount, setVisibleArchiveCount] = useState<number>(24);

  const simEntries = useMemo(
    () => Object.values(simResultsMap).sort((a, b) => b.simulatedAt - a.simulatedAt),
    [simResultsMap]
  );

  const activeRaceIdx =
    bulletinRaceIdx >= 0 && bulletinRaceIdx < hippodrome.races.length ? bulletinRaceIdx : 0;
  const activeBulletinRace = hippodrome.races[activeRaceIdx] || selectedRace || hippodrome.races[0];
  const activeRaceKey = activeBulletinRace
    ? `${hippodrome.date}_${hippodrome.key}_${activeBulletinRace.number}`
    : '';
  const activeSim = activeRaceKey ? simResultsMap[activeRaceKey] : undefined;

  const officialFinishedRaces = useMemo(
    () =>
      hippodrome.races.filter(
        (r) =>
          r.hasOfficialResults && r.horses.some((h) => h.officialResult && h.officialResult.rank > 0)
      ),
    [hippodrome.races]
  );

  // Build bulletin-style rows for the currently inspected race (İlk 6 or all)
  const bulletinTableData = useMemo(() => {
    if (!activeBulletinRace) return null;
    const activeHorses = activeBulletinRace.horses.filter((h) => !h.scratched);
    const byPrediction = [...activeHorses].sort((a, b) => b.predictionScore - a.predictionScore);
    const byAgf = [...activeHorses].sort((a, b) => (b.agfPercentage || 0) - (a.agfPercentage || 0));

    const predRankMap = new Map<string, number>();
    byPrediction.forEach((h, i) => predRankMap.set(h.id, i + 1));

    const agfRankMap = new Map<string, number>();
    byAgf.forEach((h, i) =>
      agfRankMap.set(h.id, h.agfRank > 0 ? h.agfRank : (h.agfPercentage || 0) > 0 ? i + 1 : 0)
    );

    const simRankMap = new Map<string, { rank: number; time: string; margin: string }>();
    if (activeSim) {
      activeSim.rows.forEach((sr) =>
        simRankMap.set(sr.id, {
          rank: sr.rank,
          time: sr.officialTimeStr,
          margin: sr.rank === 1 ? 'Kazanan' : sr.marginLabel,
        })
      );
    }

    const hasOfficial = activeHorses.some((h) => h.officialResult && h.officialResult.rank > 0);
    const ordered = [...activeHorses].sort((a, b) => {
      if (hasOfficial) {
        const ra = a.officialResult?.rank || 999;
        const rb = b.officialResult?.rank || 999;
        if (ra !== rb) return ra - rb;
      } else if (activeSim) {
        const sa = simRankMap.get(a.id)?.rank || 999;
        const sb = simRankMap.get(b.id)?.rank || 999;
        if (sa !== sb) return sa - sb;
      }
      return b.predictionScore - a.predictionScore;
    });

    const displayed = showAllBulletinRows ? ordered : ordered.slice(0, 6);
    const top1Pred = byPrediction[0];
    const winnerHorse = hasOfficial ? ordered.find((h) => h.officialResult?.rank === 1) : undefined;

    return {
      hasOfficial,
      totalActive: ordered.length,
      displayed,
      predRankMap,
      agfRankMap,
      simRankMap,
      top4Ids: new Set(byPrediction.slice(0, 4).map((h) => h.id)),
      top1Hit: Boolean(winnerHorse && top1Pred && winnerHorse.id === top1Pred.id),
    };
  }, [activeBulletinRace, activeSim, showAllBulletinRows]);

  const activeLearnKey = activeBulletinRace
    ? buildRaceLearningKey(hippodrome, activeBulletinRace.number)
    : '';
  const deterministicDiag = useMemo(() => {
    if (!activeBulletinRace || !bulletinTableData?.hasOfficial) return null;
    return computeDeterministicPostRaceDiagnostics(activeBulletinRace, hippodrome);
  }, [activeBulletinRace, bulletinTableData?.hasOfficial, hippodrome]);
  const activeAutopsy = activeLearnKey
    ? aiLearningMemory?.autopsies?.[activeLearnKey] || null
    : null;
  const isAutopsyBusy = Boolean(activeLearnKey && aiLearningBusyKey === activeLearnKey);

  // Archive metadata & filters (1-year history: raceArchives + ganyanBotCache)
  const botArchiveEntries = useMemo(() => {
    const entries: Array<
      GanyanBotCacheEntry & {
        resolvedDate: string;
        resolvedDateFormatted: string;
        resolvedHippoKey: string;
        resolvedHippoName: string;
      }
    > = [];
    Object.entries(ganyanBotCache || {}).forEach(([k, entry]) => {
      if (!entry || !entry.result) return;
      const d = entry.dateStr || k.match(/^(20\d{6})_/)?.[1] || '';
      const hKey =
        entry.hippoKey || k.match(/^20\d{6}_([a-zA-Z0-9-]+)_(?:altili|race)_/)?.[1] || '';
      const formatted = /^\d{8}$/.test(d)
        ? `${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)}`
        : '-';
      entries.push({
        ...entry,
        cacheKey: entry.cacheKey || k,
        resolvedDate: d,
        resolvedDateFormatted: formatted,
        resolvedHippoKey: hKey,
        resolvedHippoName: entry.hippodromeName || hKey || 'Hipodrom',
      });
    });
    return entries.sort((a, b) => {
      if (b.resolvedDate !== a.resolvedDate) return b.resolvedDate.localeCompare(a.resolvedDate);
      return (b.generatedAt || 0) - (a.generatedAt || 0);
    });
  }, [ganyanBotCache]);

  const archiveByRaceLookup = useMemo(() => {
    const map = new Map<string, ArchivedRacePrediction>();
    raceArchives.forEach((r) => {
      map.set(`${r.raceDate}_${r.hippodromeKey}_R${r.raceNumber}`, r);
    });
    return map;
  }, [raceArchives]);

  const distinctDates = useMemo(() => {
    const map = new Map<string, string>();
    raceArchives.forEach((r) => {
      if (r.raceDate && !map.has(r.raceDate)) map.set(r.raceDate, r.raceDateFormatted);
    });
    botArchiveEntries.forEach((b) => {
      if (b.resolvedDate && !map.has(b.resolvedDate)) {
        map.set(b.resolvedDate, b.resolvedDateFormatted);
      }
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [raceArchives, botArchiveEntries]);

  const latestPastDateYmd = useMemo(() => {
    if (archiveLatestDate) return archiveLatestDate;
    const past = raceArchives.find((r) => r.isYesterdayOrPast);
    return past ? past.raceDate : null;
  }, [archiveLatestDate, raceArchives]);

  const normalizedQuery = useMemo(
    () => archiveSearch.trim().toLocaleUpperCase('tr-TR'),
    [archiveSearch]
  );

  const filteredArchives = useMemo(() => {
    return raceArchives.filter((r) => {
      if (dateFilter === 'latest_past') {
        if (latestPastDateYmd && r.raceDate !== latestPastDateYmd) return false;
        if (!latestPastDateYmd && !r.isYesterdayOrPast) return false;
      } else if (dateFilter === 'today') {
        if (r.raceDate !== hippodrome.date) return false;
      } else if (dateFilter !== 'all') {
        if (r.raceDate !== dateFilter) return false;
      }
      if (hippoFilter !== 'ALL' && r.hippodromeName !== hippoFilter) return false;
      if (normalizedQuery) {
        const hay = [
          r.hippodromeName,
          r.city,
          r.raceDateFormatted,
          ...r.top4Predictions.flatMap((p) => [p.name, p.jockey]),
          ...r.officialTop6.flatMap((o) => [o.name, o.jockey]),
        ]
          .join(' ')
          .toLocaleUpperCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [raceArchives, dateFilter, latestPastDateYmd, hippodrome.date, hippoFilter, normalizedQuery]);

  const filteredBotArchives = useMemo(() => {
    return botArchiveEntries.filter((b) => {
      if (dateFilter === 'latest_past') {
        if (latestPastDateYmd && b.resolvedDate !== latestPastDateYmd) return false;
        if (!latestPastDateYmd && b.resolvedDate >= hippodrome.date) return false;
      } else if (dateFilter === 'today') {
        if (b.resolvedDate !== hippodrome.date) return false;
      } else if (dateFilter !== 'all') {
        if (b.resolvedDate !== dateFilter) return false;
      }
      if (hippoFilter !== 'ALL' && b.resolvedHippoName !== hippoFilter) return false;
      if (normalizedQuery) {
        const resultText =
          b.mode === 'altili'
            ? [
                b.result.summary,
                b.result.banko?.horseName || '',
                b.result.banko?.reason || '',
                b.result.surpriseAlert?.horseName || '',
                b.result.surpriseAlert?.reason || '',
                ...(b.result.ekonomikLegs || []).map(
                  (leg) => `${leg.note || ''} ${(leg.startNumbers || []).join(' ')}`
                ),
              ].join(' ')
            : [
                b.result.raceHeadline,
                b.result.paceVerdict,
                b.result.bettingPlan,
                b.result.surpriseWarning,
                ...(b.result.rankedPicks || []).map((c) => `${c.horseName} ${c.tag} ${c.reason}`),
              ].join(' ');
        const hay = `${b.resolvedHippoName} ${b.resolvedDateFormatted} ${resultText}`.toLocaleUpperCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [botArchiveEntries, dateFilter, latestPastDateYmd, hippodrome.date, hippoFilter, normalizedQuery]);

  const archiveHippos = useMemo(() => {
    const set = new Set<string>();
    raceArchives.forEach((r) => {
      if (dateFilter === 'latest_past' && latestPastDateYmd && r.raceDate !== latestPastDateYmd) {
        return;
      }
      if (dateFilter === 'today' && r.raceDate !== hippodrome.date) return;
      if (
        dateFilter !== 'all' &&
        dateFilter !== 'latest_past' &&
        dateFilter !== 'today' &&
        r.raceDate !== dateFilter
      ) {
        return;
      }
      set.add(r.hippodromeName);
    });
    botArchiveEntries.forEach((b) => {
      if (b.resolvedHippoName) set.add(b.resolvedHippoName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr-TR'));
  }, [raceArchives, botArchiveEntries, dateFilter, latestPastDateYmd, hippodrome.date]);

  const archiveKpis = useMemo(() => {
    const finished = filteredArchives.filter((r) => r.hasOfficialResults);
    const totalFinished = finished.length;
    if (totalFinished === 0) {
      return {
        totalRecords: filteredArchives.length,
        totalFinished: 0,
        top1WinPct: 0,
        top1PlacePct: 0,
        top3CoveragePct: 0,
      };
    }
    const wins = finished.filter((r) => r.top1WinHit).length;
    const places = finished.filter((r) => r.top1PlaceHit).length;
    const totalTop3Slots = finished.reduce(
      (s, r) => s + Math.min(3, r.officialTop6.filter((o) => o.rank >= 1 && o.rank <= 3).length),
      0
    );
    const coveredSlots = finished.reduce((s, r) => s + (r.top3InTop4Count || 0), 0);
    return {
      totalRecords: filteredArchives.length,
      totalFinished,
      top1WinPct: Math.round((wins / totalFinished) * 100),
      top1PlacePct: Math.round((places / totalFinished) * 100),
      top3CoveragePct:
        totalTop3Slots > 0 ? Math.round((coveredSlots / totalTop3Slots) * 100) : 0,
    };
  }, [filteredArchives]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Top Clean Header + Sub-Tab Switcher */}
      <section className="neu-card rounded-2xl p-3 sm:p-5 space-y-2.5 sm:space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 sm:gap-3">
          <div>
            <h2 className="inline-flex items-center gap-2 font-display text-sm sm:text-lg font-extrabold text-slate-900">
              <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-amber-600 shrink-0" strokeWidth={2.2} />
              <span>Sonuçlar &amp; Karne · {hippodrome.name}</span>
            </h2>
            <p className="hidden sm:block text-xs text-slate-600 mt-0.5">
              Resmi TJK sonuçları, simülasyon dereceleri, bülten tahmin sırası ve AGF oranları tek tabloda
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="neu-inset-sm px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[10.5px] sm:text-[11px] font-mono tabular-nums text-emerald-800 inline-flex items-center gap-1">
              <Timer className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 text-emerald-700" strokeWidth={2.2} />
              <span>
                Oto Aktarım
                {lastAutoResultsSyncAt
                  ? ` · ${new Date(lastAutoResultsSyncAt).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ' (60s)'}
              </span>
            </div>
            <button
              onClick={() => onFetchOfficialResults(hippodrome)}
              disabled={resultsRefreshing}
              className="neu-btn-emerald min-h-[34px] sm:min-h-[40px] px-3 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${resultsRefreshing ? 'animate-spin' : ''}`}
                strokeWidth={2.2}
              />
              <span>{resultsRefreshing ? 'Alınıyor...' : 'Sonuçları Çek'}</span>
            </button>
          </div>
        </div>

        {/* Organized Sub-Tabs + Koşu Simülasyonu Strip */}
        <div className="pt-2 border-t border-slate-300/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              onClick={() => setSubTab('bulletin')}
              className={`min-h-[34px] sm:min-h-[38px] px-2.5 sm:px-3.5 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                subTab === 'bulletin' ? 'neu-btn-active' : 'neu-btn text-slate-700'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              <span>Bülten Sonucu</span>
              {officialFinishedRaces.length > 0 && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  {officialFinishedRaces.length}/{hippodrome.races.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSubTab('simulation')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                subTab === 'simulation' ? 'neu-btn-active' : 'neu-btn text-slate-700'
              }`}
            >
              <Flag className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              <span>Simülasyon Sonuçları</span>
              <span className="font-mono text-[10px] opacity-80">({simEntries.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('winning')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                subTab === 'winning' ? 'neu-btn-active' : 'neu-btn text-slate-700'
              }`}
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              <span>Tutan Kuponlar</span>
              <span className="font-mono text-[10px] opacity-80">({winningCoupons.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('archive')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                subTab === 'archive' ? 'neu-btn-active' : 'neu-btn text-slate-700'
              }`}
            >
              <Archive className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
              <span>Geçmiş &amp; Bulut Arşivi</span>
              <span className="font-mono text-[10px] opacity-80">({raceArchives.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-[11px] font-mono text-slate-600 hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg neu-inset-sm">
              {firebaseUser?.emailVerified ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Bulut Arşivi Eşitli</span>
                </>
              ) : (
                <>
                  <Database className="w-3.5 h-3.5 text-slate-500" />
                  <span>Yerel Arşiv</span>
                </>
              )}
            </div>
            {activeBulletinRace && (
              <button
                type="button"
                onClick={() => onStartSimulation(activeRaceIdx)}
                className="neu-btn-accent min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5"
              >
                <Tv className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                <span>Koşu Simülasyonu ({activeBulletinRace.number}.K)</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* SUB-TAB 1: BÜLTEN STİLİNDE SONUÇLAR */}
      {subTab === 'bulletin' && activeBulletinRace && bulletinTableData && (
        <div className="space-y-4">
          {/* TJK Bulletin Style Race Result Table */}
          <section className="neu-card rounded-2xl overflow-hidden">
            <div className="bg-slate-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm sm:text-base font-extrabold">
                    {activeBulletinRace.number}. Koşu
                  </span>
                  <span className="font-mono text-xs text-amber-300">
                    {activeBulletinRace.time}
                  </span>
                  <span className="text-xs font-semibold text-slate-200">
                    {activeBulletinRace.distance} {activeBulletinRace.surfaceLabel}
                  </span>
                  <span className="text-xs text-slate-400 hidden sm:inline">
                    {activeBulletinRace.type} {activeBulletinRace.groupInfo}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {bulletinTableData.hasOfficial
                    ? 'Resmi TJK Koşu Sonucu · İlk 6 ve Bülten Tahmin Karşılaştırması'
                    : activeSim
                      ? 'Simülasyon Sıralaması · Bülten Tahmini & AGF Karşılaştırması'
                      : 'Koşu henüz sonuçlanmadı — Bülten Tahmin Sıralaması ve AGF önizlemesi'}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {bulletinTableData.top1Hit && (
                  <span className="text-[10.5px] font-mono font-extrabold px-2 py-1 rounded-lg bg-emerald-600 text-white">
                    1. Aday Kazandı!
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onStartSimulation(activeRaceIdx)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Koştur</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectRaceIndex(activeRaceIdx)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-amber-300 text-xs font-bold transition"
                >
                  <span>Program</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#dfe5ee] text-[10.5px] font-bold text-slate-700 border-b border-slate-300/80 uppercase tracking-wider">
                    <th className="py-2 px-2.5 text-center w-12">Sıra</th>
                    <th className="py-2 px-2 text-center w-10">No</th>
                    <th className="py-2 px-2.5">At İsmi / Takı</th>
                    <th className="py-2 px-2 hidden md:table-cell">Yaş</th>
                    <th className="py-2 px-2 text-center hidden sm:table-cell">Kilo</th>
                    <th className="py-2 px-2.5">Jokey</th>
                    <th className="py-2 px-2 text-right">Gny</th>
                    <th className="py-2 px-2.5 text-right">AGF</th>
                    <th className="py-2 px-2.5 text-center">Bülten Tahmini</th>
                    <th className="py-2 px-2 text-center hidden sm:table-cell">Sim</th>
                    <th className="py-2 px-2.5 text-right">Fark / Derece</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300/60">
                  {bulletinTableData.displayed.map((horse, idx) => {
                    const off = horse.officialResult;
                    const simRow = bulletinTableData.simRankMap.get(horse.id);
                    const displayRank = off?.rank || simRow?.rank || idx + 1;
                    const predRank = bulletinTableData.predRankMap.get(horse.id) || idx + 1;
                    const agfRank = bulletinTableData.agfRankMap.get(horse.id) || 0;
                    const gny = off?.ganyan || horse.ganyan || 0;
                    const agfPct = off?.agfPct || horse.agfPercentage || 0;

                    return (
                      <tr
                        key={`blt-res-${activeBulletinRace.number}-${horse.id}-${idx}`}
                        onClick={() => onInspectHorse?.(activeRaceIdx, horse)}
                        className={`transition-colors ${
                          onInspectHorse ? 'cursor-pointer hover:bg-white/60' : 'hover:bg-white/40'
                        } ${displayRank === 1 && (off || simRow) ? 'bg-emerald-500/8' : ''}`}
                      >
                        <td className="py-2 px-2.5 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-md font-mono text-[11px] font-extrabold ${
                              !off && !simRow
                                ? 'bg-slate-200 text-slate-600'
                                : displayRank === 1
                                  ? 'bg-emerald-600 text-white'
                                  : displayRank === 2
                                    ? 'bg-blue-600 text-white'
                                    : displayRank === 3
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            {off || simRow ? `${displayRank}.` : '-'}
                          </span>
                        </td>

                        <td className="py-2 px-2 text-center font-mono font-bold text-slate-700">
                          {horse.startNumber}
                        </td>

                        <td className="py-2 px-2.5 min-w-[140px]">
                          <div className="flex items-center gap-1.5">
                            {horse.formaUrl && (
                              <img
                                src={horse.formaUrl}
                                alt=""
                                className="w-5 h-5 object-contain shrink-0"
                                loading="lazy"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-display font-extrabold text-slate-900 truncate">
                                {horse.name}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {horse.equipment || '-'} · {horse.scoreBreakdown?.runningStyle || 'Takipçi'}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2 px-2 text-[11px] text-slate-600 whitespace-nowrap hidden md:table-cell">
                          {horse.age}
                        </td>

                        <td className="py-2 px-2 text-center font-mono font-semibold text-slate-700 hidden sm:table-cell">
                          {horse.weight}
                        </td>

                        <td className="py-2 px-2.5 text-slate-800 font-medium truncate max-w-[120px]">
                          {horse.jockey}
                        </td>

                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {gny > 0 && gny < 900 ? (
                            <span
                              className={
                                displayRank === 1 && (off || simRow)
                                  ? 'inline-block px-1.5 py-0.5 rounded bg-emerald-600 text-white font-extrabold'
                                  : displayRank <= 3 && (off || simRow)
                                    ? 'font-extrabold text-emerald-800'
                                    : 'font-bold text-slate-900'
                              }
                            >
                              {gny.toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>

                        <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {agfPct > 0 ? `%${agfPct.toFixed(1)}` : '-'}
                          </div>
                          {agfRank > 0 && (
                            <div className="text-[10px] text-slate-500">{agfRank}. AGF</div>
                          )}
                        </td>

                        <td className="py-2 px-2.5 text-center font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-extrabold ${
                              predRank === 1
                                ? 'bg-emerald-600 text-white'
                                : predRank <= 3
                                  ? 'bg-blue-600/15 text-blue-900'
                                  : predRank === 4
                                    ? 'bg-amber-500/20 text-amber-900'
                                    : 'bg-slate-200/80 text-slate-700'
                            }`}
                          >
                            <span>{predRank}. Tahmin</span>
                            <span className="opacity-80">({Math.round(horse.predictionScore)}p)</span>
                          </span>
                        </td>

                        <td className="py-2 px-2 text-center font-mono font-bold text-slate-700 hidden sm:table-cell">
                          {simRow ? `${simRow.rank}.` : '-'}
                        </td>

                        <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {off ? (
                            <div>
                              <div className="font-extrabold text-emerald-800">{off.time || '-'}</div>
                              <div className="text-[10px] text-slate-600">
                                {off.margin || (off.rank === 1 ? 'Kazanan' : '')}
                              </div>
                            </div>
                          ) : simRow ? (
                            <div>
                              <div className="font-bold text-slate-900">{simRow.time}</div>
                              <div className="text-[10px] text-slate-600">{simRow.margin}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">Bekleniyor</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {bulletinTableData.totalActive > 6 && (
              <div className="px-4 py-2.5 bg-[#dfe5ee]/65 border-t border-slate-300/60 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  İlk 6 gösteriliyor (Toplam {bulletinTableData.totalActive} safkan)
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllBulletinRows((prev) => !prev)}
                  className="font-bold text-rose-700 hover:underline"
                >
                  {showAllBulletinRows
                    ? 'Sadece İlk 6’yı Göster'
                    : `Tüm Koşuyu Göster (${bulletinTableData.totalActive})`}
                </button>
              </div>
            )}
          </section>

          {/* AI Post-Race Surprise Autopsy & Continuous Learning Section */}
          {bulletinTableData.hasOfficial && deterministicDiag && (
            <section className="neu-card rounded-2xl overflow-hidden border border-slate-300/70">
              <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                    <Brain className="w-4.5 h-4.5" strokeWidth={2.2} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-extrabold truncate">
                        Yapay Zeka Sonuç Analizi &amp; Öz-Öğrenme
                      </h3>
                      <span
                        className={`text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-md ${
                          deterministicDiag.surpriseSeverity === 'MAJOR'
                            ? 'bg-rose-500 text-white'
                            : deterministicDiag.surpriseSeverity === 'MODERATE'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {deterministicDiag.surpriseSeverity === 'MAJOR'
                          ? `Büyük Sürpriz · ${deterministicDiag.predictedRankOfWinner}. Tahmin (${deterministicDiag.predictedScoreOfWinner}p) → 1.`
                          : deterministicDiag.surpriseSeverity === 'MODERATE'
                            ? `Orta Sürpriz · ${deterministicDiag.predictedRankOfWinner}. Tahmin (${deterministicDiag.predictedScoreOfWinner}p) → 1.`
                            : `Güçlü Tahmin · ${deterministicDiag.predictedRankOfWinner}. Tahmin (${deterministicDiag.predictedScoreOfWinner}p) → 1.`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                      Kazananı neden geride bıraktığımızı teşhis eder ve gelecek tahmin kurallarını AGF&apos;den bağımsız günceller
                    </p>
                  </div>
                </div>

                {onAnalyzeRaceAutopsy && (
                  <button
                    type="button"
                    disabled={isAutopsyBusy}
                    onClick={() => onAnalyzeRaceAutopsy(activeRaceIdx)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition shrink-0"
                  >
                    {isAutopsyBusy ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>AI Analiz Ediyor...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{activeAutopsy ? 'AI Analizini Yenile' : 'AI ile Analiz Et & Öğret'}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="p-4 space-y-3.5 text-xs">
                {aiLearningError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                    <span>{aiLearningError}</span>
                  </div>
                )}

                {/* Instant Quantitative Findings */}
                <div className="neu-inset rounded-xl p-3 space-y-1.5">
                  <div className="text-[11px] font-display font-extrabold text-slate-800 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-rose-600" />
                    <span>Kantitatif Ön Teşhis (Anlık Saha Verisi)</span>
                  </div>
                  <ul className="space-y-1 text-[11.5px] text-slate-700 list-disc pl-4">
                    {deterministicDiag.findings.map((f, fIdx) => (
                      <li key={`diag-f-${fIdx}`}>{f}</li>
                    ))}
                  </ul>
                </div>

                {/* Instant Automated Surprise Autopsy (Zero-Latency) */}
                {!activeAutopsy && activeBulletinRace && (() => {
                  const instantAutopsy = buildInstantAutopsySummary(activeBulletinRace, hippodrome);
                  if (!instantAutopsy) return null;
                  return (
                    <div className="neu-card-sm rounded-xl p-3 space-y-2 border border-indigo-300/60 bg-indigo-50/40">
                      <div className="text-[11px] font-display font-extrabold text-indigo-900 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>{instantAutopsy.headline}</span>
                      </div>
                      <ul className="space-y-1 text-[11.5px] text-slate-700 list-disc pl-4">
                        {instantAutopsy.signals.map((sig, idx) => (
                          <li key={`inst-sig-${idx}`}>{sig}</li>
                        ))}
                      </ul>
                      <div className="text-[10.5px] text-indigo-900/90 bg-white/70 rounded-lg px-2.5 py-1.5 font-medium">
                        <span className="font-bold">Öneri:</span> {instantAutopsy.actionTip}
                      </div>
                    </div>
                  );
                })()}

                {/* Deep AI Post-Race Autopsy Report */}
                {activeAutopsy && (
                  <div className="space-y-3">
                    <div className="neu-card-sm rounded-xl p-3.5 space-y-2 border border-amber-400/40">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-display font-extrabold text-slate-900 text-xs sm:text-sm">
                          {activeAutopsy.headline}
                        </span>
                        {activeAutopsy.model && (
                          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                            {activeAutopsy.model}
                          </span>
                        )}
                      </div>
                      {activeAutopsy.narrativeAnalysis && (
                        <p className="text-[12px] text-slate-700 leading-relaxed">
                          {activeAutopsy.narrativeAnalysis}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {activeAutopsy.whyMissed.length > 0 && (
                        <div className="neu-inset rounded-xl p-3 space-y-1.5">
                          <div className="text-[11px] font-display font-extrabold text-rose-800 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                            <span>Neden Gözden Kaçtı?</span>
                          </div>
                          <ul className="space-y-1 text-[11.5px] text-slate-700 list-disc pl-4">
                            {activeAutopsy.whyMissed.map((item, idx) => (
                              <li key={`miss-${idx}`}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeAutopsy.winnerHiddenSignals.length > 0 && (
                        <div className="neu-inset rounded-xl p-3 space-y-1.5">
                          <div className="text-[11px] font-display font-extrabold text-emerald-800 flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Kazananın Gizli Sinyalleri</span>
                          </div>
                          <ul className="space-y-1 text-[11.5px] text-slate-700 list-disc pl-4">
                            {activeAutopsy.winnerHiddenSignals.map((sig, idx) => (
                              <li key={`sig-${idx}`}>{sig}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {/* Extracted Rule Propagated to Future Predictions */}
                    {activeAutopsy.learnedRule && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-display font-extrabold text-emerald-950 text-xs flex items-center gap-1.5">
                            <TrendingUp className="w-4 h-4 text-emerald-700" />
                            <span>Gelecek Tahminlere Aktarılan Kural: {activeAutopsy.learnedRule.ruleTitle}</span>
                          </div>
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                            Güven %{Math.round((activeAutopsy.learnedRule.confidence || 0.8) * 100)}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-emerald-950/90 leading-relaxed">
                          {activeAutopsy.learnedRule.futureGuidance}
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {activeAutopsy.learnedRule.adjustments.lightweightHandicapBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Hafif Siklet Handikap +{activeAutopsy.learnedRule.adjustments.lightweightHandicapBoost.toFixed(1)}
                            </span>
                          )}
                          {activeAutopsy.learnedRule.adjustments.equipmentChangeBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Takı Değişikliği +{activeAutopsy.learnedRule.adjustments.equipmentChangeBoost.toFixed(1)}
                            </span>
                          )}
                          {activeAutopsy.learnedRule.adjustments.classDropReboundBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Sınıf Düşüşü +{activeAutopsy.learnedRule.adjustments.classDropReboundBoost.toFixed(1)}
                            </span>
                          )}
                          {activeAutopsy.learnedRule.adjustments.hiddenCloseEffortBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Yakın Fark +{activeAutopsy.learnedRule.adjustments.hiddenCloseEffortBoost.toFixed(1)}
                            </span>
                          )}
                          {activeAutopsy.learnedRule.adjustments.closerPaceCollapseBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Sert Tempo Sprinter +{activeAutopsy.learnedRule.adjustments.closerPaceCollapseBoost.toFixed(1)}
                            </span>
                          )}
                          {activeAutopsy.learnedRule.adjustments.sparseHistoryFloorBoost > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/80 font-mono text-[10px] font-bold text-slate-800">
                              Genç/Az Veri Denge +{activeAutopsy.learnedRule.adjustments.sparseHistoryFloorBoost.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Active Global AI Learning Memory Footer */}
                {aiLearningMemory && aiLearningMemory.totalRacesAnalyzed > 0 && (
                  <div className="pt-2 border-t border-slate-300/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="font-semibold text-slate-800">
                      Aktif Öz-Öğrenme Belleği: {aiLearningMemory.totalRacesAnalyzed} koşu dersi sonraki yarışlara &amp; GanyanBot&apos;a aktif aktarılıyor
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                      {aiLearningMemory.activeAdjustments.lightweightHandicapBoost > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                          HafifKilo:{aiLearningMemory.activeAdjustments.lightweightHandicapBoost.toFixed(1)}
                        </span>
                      )}
                      {aiLearningMemory.activeAdjustments.equipmentChangeBoost > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                          Takı:{aiLearningMemory.activeAdjustments.equipmentChangeBoost.toFixed(1)}
                        </span>
                      )}
                      {aiLearningMemory.activeAdjustments.sparseHistoryFloorBoost > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                          GençTaban:{aiLearningMemory.activeAdjustments.sparseHistoryFloorBoost.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Summary Grid of All Officially Finished Races in Hippodrome */}
          {officialFinishedRaces.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h3 className="font-display text-sm font-extrabold text-slate-900">
                  Biten Koşular Özeti ({officialFinishedRaces.length}/{hippodrome.races.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {officialFinishedRaces.map((race) => {
                  const rIdx = hippodrome.races.findIndex((r) => r.number === race.number);
                  const ranked = race.horses
                    .filter((h) => h.officialResult && h.officialResult.rank > 0)
                    .sort((a, b) => (a.officialResult?.rank || 99) - (b.officialResult?.rank || 99))
                    .slice(0, 6);
                  const byPred = [...race.horses]
                    .filter((h) => !h.scratched)
                    .sort((a, b) => b.predictionScore - a.predictionScore);
                  const predMap = new Map(byPred.map((h, i) => [h.id, i + 1]));

                  return (
                    <button
                      key={`sum-off-${race.number}`}
                      type="button"
                      onClick={() => {
                        if (rIdx >= 0) {
                          setBulletinRaceIdx(rIdx);
                          onSyncRaceIndex?.(rIdx);
                        }
                      }}
                      className="neu-card-sm rounded-xl p-3 text-left space-y-2 hover:translate-y-[-1px] transition-all"
                    >
                      <div className="flex items-center justify-between text-xs border-b border-slate-300/60 pb-1.5">
                        <span className="font-display font-extrabold text-slate-900">
                          {race.number}. Koşu · {race.time}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {race.distance} {race.surfaceLabel}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {ranked.map((h) => {
                          const pRank = predMap.get(h.id);
                          const gny = h.officialResult?.ganyan || h.ganyan || 0;
                          return (
                            <div
                              key={`sum-row-${race.number}-${h.id}`}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`font-mono font-extrabold w-4 ${
                                    h.officialResult!.rank === 1
                                      ? 'text-emerald-700'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {h.officialResult!.rank}.
                                </span>
                                <span className="font-mono text-slate-500">#{h.startNumber}</span>
                                <span className="font-bold text-slate-900 truncate">{h.name}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[10px]">
                                {pRank && (
                                  <span className="px-1 rounded bg-rose-600/15 text-rose-800 font-bold">
                                    T{pRank}
                                  </span>
                                )}
                                {gny > 0 && gny < 900 && (
                                  <span
                                    className={`font-bold ${
                                      h.officialResult!.rank === 1
                                        ? 'text-emerald-800'
                                        : 'text-slate-800'
                                    }`}
                                  >
                                    Gny {gny.toFixed(2)}
                                  </span>
                                )}
                                <span className="text-slate-600">
                                  {h.agfPercentage > 0 ? `%${h.agfPercentage.toFixed(1)}` : ''}
                                </span>
                                <span className="font-bold text-emerald-800">
                                  {h.officialResult!.time || '-'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* SUB-TAB 2: SİMÜLASYON SONUÇLARI (BULLETIN STYLE WITH İLK 6, BÜLTEN TAHMİNİ & AGF) */}
      {subTab === 'simulation' && (
        <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
          {simEntries.length === 0 ? (
            <div className="neu-inset rounded-xl p-6 text-center space-y-2">
              <div className="font-display text-sm font-bold text-slate-800">
                Henüz Simülasyon Sonucu Bulunmuyor
              </div>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Dashboard veya Program üzerinden bir koşuyu simüle ettiğinizde İlk 6 sıralama, fotofiniş farkları, bülten tahmini ve AGF karşılaştırması burada kaydedilir.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {simEntries.map((sim) => {
                const byScore = [...sim.rows].sort((a, b) => b.score - a.score);
                const rankByScore = new Map(byScore.map((r, i) => [r.id, i + 1]));
                const simRaceObj = hippodrome.races.find((r) => r.number === sim.raceNumber);

                return (
                  <div key={sim.raceKey} className="neu-inset rounded-xl overflow-hidden">
                    <div className="px-3.5 sm:px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-display font-bold">
                        {sim.hippodromeName} · {sim.raceNumber}. Koşu ({sim.raceTime}) —{' '}
                        {sim.distanceMeters}m {sim.surface}
                      </div>
                      <div className="inline-flex items-center gap-1 font-mono text-amber-300">
                        <Timer className="w-3.5 h-3.5" strokeWidth={2.2} />
                        <span>Şans: ±%{sim.luckPct} · İlk 6</span>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="text-[10.5px] text-slate-600 border-b border-slate-300/70 bg-[#dfe5ee]/75">
                            <th className="py-2 px-2.5 font-bold">Sıra</th>
                            <th className="py-2 px-2.5 font-bold">No / Safkan</th>
                            <th className="py-2 px-2.5 font-bold">Jokey</th>
                            <th className="py-2 px-2.5 font-bold text-center">Bülten Tahmini</th>
                            <th className="py-2 px-2.5 font-bold text-right">Gny</th>
                            <th className="py-2 px-2.5 font-bold text-right">AGF</th>
                            <th className="py-2 px-2.5 font-bold text-right hidden sm:table-cell">Şans</th>
                            <th className="py-2 px-2.5 font-bold text-right">Fark</th>
                            <th className="py-2 px-2.5 font-bold text-right">Derece</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300/50">
                          {sim.rows.slice(0, 6).map((row, rIdx) => {
                            const predRank = row.bulletinRank ?? rankByScore.get(row.id) ?? 0;
                            const matchedHorse = simRaceObj?.horses.find(
                              (h) => h.id === row.id || h.startNumber === row.startNumber
                            );
                            const rowGny =
                              matchedHorse?.officialResult?.ganyan || matchedHorse?.ganyan || 0;
                            return (
                              <tr
                                key={`${sim.raceKey}-${row.id}-${row.startNumber}-${rIdx}`}
                                className="hover:bg-white/40"
                              >
                                <td className="py-2 px-2.5 font-mono font-extrabold">
                                  <span
                                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[11px] ${
                                      row.rank === 1
                                        ? 'bg-emerald-600 text-white'
                                        : row.rank === 2
                                          ? 'bg-blue-600 text-white'
                                          : row.rank === 3
                                            ? 'bg-amber-600 text-white'
                                            : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {row.rank}.
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 font-semibold text-slate-900 whitespace-nowrap">
                                  <span
                                    className="inline-block w-2 h-3 rounded-xs mr-1.5 align-middle"
                                    style={{ backgroundColor: row.color }}
                                  />
                                  <span className="font-mono text-slate-500 mr-1">
                                    #{row.startNumber}
                                  </span>
                                  {row.name}
                                </td>
                                <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                                  {row.jockey}
                                </td>
                                <td className="py-2 px-2.5 text-center font-mono">
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                                      predRank === 1
                                        ? 'bg-emerald-600 text-white'
                                        : predRank <= 3
                                          ? 'bg-blue-600/15 text-blue-900'
                                          : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    T{predRank} · {Math.round(row.score)}p
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                  {rowGny > 0 && rowGny < 900 ? rowGny.toFixed(2) : '-'}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-800">
                                  {row.agfPct && row.agfPct > 0 ? `%${row.agfPct.toFixed(1)}` : '-'}
                                </td>
                                <td
                                  className={`py-2 px-2.5 text-right font-mono font-semibold hidden sm:table-cell ${
                                    row.luckModifierPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {row.luckModifierPct >= 0
                                    ? `+${row.luckModifierPct}%`
                                    : `${row.luckModifierPct}%`}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono text-slate-700">
                                  {row.rank === 1 ? 'Kazanan' : row.marginLabel}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900">
                                  {row.officialTimeStr}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 3: GEÇMİŞ TAHMİN & ANALİZ ARŞİVİ (1 YIL) */}
      {subTab === 'archive' && (
        <div className="space-y-4">
          {/* Cloud Sync Strip */}
          <section className="neu-card rounded-2xl p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  firebaseUser?.emailVerified
                    ? 'bg-emerald-600/15 text-emerald-700'
                    : 'bg-slate-800/10 text-slate-700'
                }`}
              >
                {firebaseUser?.emailVerified ? (
                  <Cloud className="w-5 h-5" strokeWidth={2.2} />
                ) : (
                  <Database className="w-5 h-5" strokeWidth={2.2} />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xs sm:text-sm font-extrabold text-slate-900">
                    {firebaseUser?.emailVerified
                      ? '1 Yıllık Bulut + Yerel Arşiv Aktif'
                      : '1 Yıllık (365 Gün) Tahmin & Analiz Arşivi'}
                  </span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-900/10 text-slate-700">
                    {raceArchives.length} Koşu · {botArchiveEntries.length} AI Analiz
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-600 truncate mt-0.5">
                  {firebaseUser?.emailVerified
                    ? `Eşitlenen Hesap: ${firebaseUser.email || firebaseUser.displayName || 'Doğrulanmış Kullanıcı'}`
                    : 'Geçmiş tahminler ve analizler gelecek koşu puanlaması ile GanyanBot için otomatik veri kaynağı olur.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onArchiveLatestDay}
                disabled={archiveSyncing}
                className="neu-btn min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <History
                  className={`w-3.5 h-3.5 text-rose-600 ${archiveSyncing ? 'animate-spin' : ''}`}
                  strokeWidth={2.2}
                />
                <span>
                  {archiveSyncing ? 'Taranıyor...' : 'Dünü / Geçmişi Tara'}
                </span>
              </button>

              {firebaseUser?.emailVerified ? (
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  disabled={authBusy}
                  className="neu-btn min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Çıkış</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  disabled={authBusy}
                  className="neu-btn-active min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {authBusy ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={2.2} />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" strokeWidth={2.2} />
                  )}
                  <span>Google ile Eşitle</span>
                </button>
              )}
            </div>
          </section>

          {/* Archive View Switcher + Filters + Search */}
          <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-4">
            {archiveStatusMsg && (
              <div className="neu-inset-sm rounded-xl px-3.5 py-2 text-xs text-slate-700 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={2.2} />
                <span>{archiveStatusMsg}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 neu-inset-sm rounded-xl self-start">
                <button
                  type="button"
                  onClick={() => setArchiveView('races')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    archiveView === 'races' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Archive className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Koşu Tahminleri ({filteredArchives.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArchiveView('bot')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    archiveView === 'bot' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>GanyanBot Analizleri ({filteredBotArchives.length})</span>
                </button>
              </div>

              <label className="flex items-center gap-2 neu-inset-sm rounded-xl px-3 py-1.5 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={2.2} />
                <input
                  type="text"
                  value={archiveSearch}
                  onChange={(e) => {
                    setArchiveSearch(e.target.value);
                    setVisibleArchiveCount(24);
                  }}
                  placeholder="At, jokey veya hipodrom ara..."
                  className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('all');
                    setHippoFilter('ALL');
                    setVisibleArchiveCount(24);
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    dateFilter === 'all' ? 'neu-btn-active' : 'neu-btn text-slate-700'
                  }`}
                >
                  Tümü
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('latest_past');
                    setHippoFilter('ALL');
                    setVisibleArchiveCount(24);
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    dateFilter === 'latest_past' ? 'neu-btn-accent' : 'neu-btn text-slate-700'
                  }`}
                >
                  Dün / Son Biten
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('today');
                    setHippoFilter('ALL');
                    setVisibleArchiveCount(24);
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    dateFilter === 'today' ? 'neu-btn-active' : 'neu-btn text-slate-700'
                  }`}
                >
                  Bugün
                </button>
              </div>

              {distinctDates.length > 0 && (
                <label className="flex items-center gap-2 neu-inset-sm rounded-xl px-2.5 py-1.5 text-xs">
                  <CalendarDays className="w-3.5 h-3.5 text-slate-600 shrink-0" strokeWidth={2.1} />
                  <span className="text-[11px] font-semibold text-slate-600 shrink-0">Tarih:</span>
                  <select
                    value={
                      dateFilter !== 'all' && dateFilter !== 'latest_past' && dateFilter !== 'today'
                        ? dateFilter
                        : ''
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      setDateFilter(v || 'all');
                      setHippoFilter('ALL');
                      setVisibleArchiveCount(24);
                    }}
                    className="w-full bg-transparent text-xs font-mono font-bold text-slate-900 focus:outline-none"
                  >
                    <option value="">Tarih Seçin ({distinctDates.length} Gün)</option>
                    {distinctDates.map(([ymd, formatted]) => (
                      <option key={ymd} value={ymd}>
                        {formatted}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {archiveHippos.length > 1 && (
                <label className="flex items-center gap-2 neu-inset-sm rounded-xl px-2.5 py-1.5 text-xs">
                  <MapPin className="w-3.5 h-3.5 text-slate-600 shrink-0" strokeWidth={2.1} />
                  <span className="text-[11px] font-semibold text-slate-600 shrink-0">Hipodrom:</span>
                  <select
                    value={hippoFilter}
                    onChange={(e) => {
                      setHippoFilter(e.target.value);
                      setVisibleArchiveCount(24);
                    }}
                    className="w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                  >
                    <option value="ALL">Tüm Hipodromlar</option>
                    {archiveHippos.map((hName) => (
                      <option key={hName} value={hName}>
                        {hName}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {archiveView === 'races' ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="neu-inset-sm rounded-xl p-3">
                    <div className="text-[11px] font-semibold text-slate-500">Arşivlenen Koşu</div>
                    <div className="font-mono text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {archiveKpis.totalRecords}
                      <span className="text-[11px] font-semibold text-slate-500 ml-1">
                        ({archiveKpis.totalFinished} bitti)
                      </span>
                    </div>
                  </div>
                  <div className="neu-inset-sm rounded-xl p-3">
                    <div className="text-[11px] font-semibold text-slate-500">1. Aday Kazandı</div>
                    <div className="font-mono text-lg sm:text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                      %{archiveKpis.top1WinPct}
                    </div>
                  </div>
                  <div className="neu-inset-sm rounded-xl p-3">
                    <div className="text-[11px] font-semibold text-slate-500">1. Aday İlk 3</div>
                    <div className="font-mono text-lg sm:text-xl font-extrabold text-blue-700 mt-0.5 tabular-nums">
                      %{archiveKpis.top1PlacePct}
                    </div>
                  </div>
                  <div className="neu-inset-sm rounded-xl p-3">
                    <div className="text-[11px] font-semibold text-slate-500">İlk 4’te İlk 3 Kapsama</div>
                    <div className="font-mono text-lg sm:text-xl font-extrabold text-rose-700 mt-0.5 tabular-nums">
                      %{archiveKpis.top3CoveragePct}
                    </div>
                  </div>
                </div>

                {filteredArchives.length === 0 ? (
                  <div className="neu-inset rounded-xl p-6 text-center space-y-2">
                    <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-slate-800/10 text-slate-600">
                      {archiveSyncing ? (
                        <RefreshCw className="w-5 h-5 animate-spin" strokeWidth={2.2} />
                      ) : (
                        <CloudOff className="w-5 h-5" strokeWidth={2.2} />
                      )}
                    </div>
                    <div className="font-display text-sm font-bold text-slate-800">
                      {archiveSyncing
                        ? 'En son biten yarış bülteni ve tahminler kaydediliyor...'
                        : 'Bu filtre için kayıtlı koşu bulunamadı'}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {filteredArchives.slice(0, visibleArchiveCount).map((rec) => {
                        const officialCount = rec.officialTop6.length;
                        return (
                          <div key={rec.archiveId} className="neu-inset rounded-xl overflow-hidden">
                            <div className="px-3.5 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-xs font-display font-bold truncate">
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/15 text-amber-300 shrink-0">
                                    {rec.raceDateFormatted}
                                  </span>
                                  <span className="truncate">
                                    {rec.hippodromeName} · {rec.raceNumber}. Koşu ({rec.raceTime})
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-300 truncate mt-0.5">
                                  {rec.distanceMeters}m {rec.surface}
                                  {rec.isYesterdayOrPast ? ' · Geçmiş Bülten' : ' · Güncel Bülten'}
                                </div>
                              </div>

                              <span
                                className={`text-[10px] font-mono font-extrabold px-2 py-1 rounded-md shrink-0 ${
                                  !rec.hasOfficialResults
                                    ? 'bg-slate-700 text-slate-200'
                                    : rec.top1WinHit
                                      ? 'bg-emerald-500 text-white'
                                      : rec.top3InTop4Count >= 2
                                        ? 'bg-blue-500 text-white'
                                        : 'bg-slate-700 text-amber-200'
                                }`}
                              >
                                {!rec.hasOfficialResults
                                  ? 'Tahmin Kayıtlı'
                                  : rec.top1WinHit
                                    ? '1. Aday Kazandı!'
                                    : `İlk 3’te ${rec.top3InTop4Count}/3`}
                              </span>
                            </div>

                            <div className="px-3 py-2 bg-[#dfe5ee]/85 border-b border-slate-300/70 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                                  <Target className="w-3.5 h-3.5 text-rose-600 shrink-0" strokeWidth={2.2} />
                                  <span>Uygulamanın İlk 4 Tahmini</span>
                                </span>
                                <Award className="w-3.5 h-3.5 text-amber-600" />
                              </div>

                              <div className="grid grid-cols-2 gap-1.5">
                                {rec.top4Predictions.map((pred) => {
                                  const offRank = pred.officialRank;
                                  const isWinner = offRank === 1;
                                  const isTop3 = offRank !== null && offRank >= 1 && offRank <= 3;
                                  return (
                                    <div
                                      key={`${rec.archiveId}-p-${pred.rank}-${pred.startNumber}`}
                                      className={`neu-card-sm rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-1.5 ${
                                        isWinner
                                          ? 'ring-1 ring-emerald-500/70 bg-emerald-500/10'
                                          : isTop3
                                            ? 'ring-1 ring-blue-500/45'
                                            : ''
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[10px] font-semibold text-slate-500 truncate">
                                          {pred.rank}. Tahmin · #{pred.startNumber}
                                        </div>
                                        <div className="font-display text-xs font-bold text-slate-900 truncate">
                                          {pred.name}
                                        </div>
                                      </div>
                                      <div className="text-right shrink-0 font-mono tabular-nums">
                                        <div className="text-[11px] font-extrabold text-slate-800">
                                          {pred.score}p
                                        </div>
                                        {offRank ? (
                                          <div
                                            className={`text-[10px] font-extrabold ${
                                              isWinner
                                                ? 'text-emerald-700'
                                                : isTop3
                                                  ? 'text-blue-700'
                                                  : 'text-slate-500'
                                            }`}
                                          >
                                            Sonuç:{offRank}.
                                          </div>
                                        ) : (
                                          <div className="text-[10px] text-slate-400">
                                            {pred.agfPct > 0 ? `%${pred.agfPct}` : '-'}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {officialCount > 0 ? (
                              <div className="divide-y divide-slate-300/55">
                                {rec.officialTop6.map((fin) => (
                                  <div
                                    key={`${rec.archiveId}-off-${fin.rank}-${fin.startNumber}`}
                                    className="px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-white/35"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className={`inline-flex items-center justify-center w-6 h-6 rounded-md font-mono text-[11px] font-extrabold shrink-0 ${
                                          fin.rank === 1
                                            ? 'bg-emerald-600 text-white'
                                            : fin.rank === 2
                                              ? 'bg-blue-600 text-white'
                                              : fin.rank === 3
                                                ? 'bg-amber-600 text-white'
                                                : 'bg-slate-200 text-slate-700'
                                        }`}
                                      >
                                        {fin.rank}.
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1 font-display text-xs font-bold text-slate-900 truncate">
                                          <span className="font-mono text-slate-500">#{fin.startNumber}</span>
                                          <span className="truncate">{fin.name}</span>
                                          {fin.appPredRank && (
                                            <span className="text-[9px] font-mono font-extrabold px-1.5 rounded bg-rose-600/15 text-rose-800 shrink-0">
                                              T{fin.appPredRank}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[10.5px] text-slate-600 truncate">
                                          {fin.jockey}
                                          {fin.agfPct > 0 ? ` · AGF %${fin.agfPct.toFixed(1)}` : ''}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="text-right shrink-0 font-mono tabular-nums">
                                      <div className="text-xs font-bold text-emerald-800">
                                        {fin.time}
                                        {fin.ganyan > 0 && fin.ganyan < 900 && (
                                          <span className="ml-1.5 text-slate-900 font-extrabold">
                                            · Gny {fin.ganyan.toFixed(2)}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-slate-600">
                                        {fin.margin || (fin.rank === 1 ? 'Kazanan' : '')}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="px-3.5 py-3 text-[11px] text-slate-600">
                                Koşu öncesi tahminler arşivlendi; resmi TJK sonucu açıklandığında otomatik eşleştirilecek.
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {filteredArchives.length > visibleArchiveCount && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setVisibleArchiveCount((prev) => prev + 24)}
                          className="neu-btn min-h-[40px] px-5 rounded-xl text-xs font-bold text-slate-800"
                        >
                          Daha Fazla Koşu Göster ({filteredArchives.length - visibleArchiveCount} kaldı)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            ) : (
              /* Geçmiş GanyanBot AI Analizleri View */
              <div className="space-y-3">
                {filteredBotArchives.length === 0 ? (
                  <div className="neu-inset rounded-xl p-6 text-center text-xs text-slate-600">
                    Seçili filtre için kayıtlı GanyanBot analizi bulunamadı.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {filteredBotArchives.slice(0, visibleArchiveCount).map((bot) => {
                      if (bot.mode === 'altili') {
                        const legs = bot.result.ekonomikLegs || [];
                        const genisLegs = bot.result.genisLegs || [];
                        const normTok = (v: string) => {
                          const d = String(v || '').replace(/[^\d]/g, '');
                          return d ? String(Number(d)) : v;
                        };
                        let finishedLegs = 0;
                        let ekoHits = 0;
                        let genisHits = 0;

                        const legRows = legs.map((leg, lIdx) => {
                          const arc = archiveByRaceLookup.get(
                            `${bot.resolvedDate}_${bot.resolvedHippoKey}_R${leg.raceNumber}`
                          );
                          const winner = arc?.officialTop6?.find((o) => o.rank === 1) || null;
                          const gLeg = genisLegs[lIdx];
                          const winTok = winner ? normTok(winner.startNumber) : '';
                          const ekoHit = Boolean(
                            winTok && (leg.startNumbers || []).some((n) => normTok(n) === winTok)
                          );
                          const genisHit = Boolean(
                            winTok && (gLeg?.startNumbers || []).some((n) => normTok(n) === winTok)
                          );
                          if (winner) {
                            finishedLegs += 1;
                            if (ekoHit) ekoHits += 1;
                            if (genisHit) genisHits += 1;
                          }
                          return { leg, gLeg, winner, ekoHit, genisHit };
                        });

                        return (
                          <div key={bot.cacheKey} className="neu-inset rounded-xl overflow-hidden">
                            <div className="px-3.5 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-xs font-display font-bold truncate">
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/15 text-amber-300 shrink-0">
                                    {bot.resolvedDateFormatted}
                                  </span>
                                  <span className="truncate">
                                    {bot.resolvedHippoName} · {bot.windowLabel || 'Altılı Ganyan'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-300 truncate mt-0.5">
                                  {bot.result.banko?.horseName
                                    ? `Banko: #${bot.result.banko.startNumber} ${bot.result.banko.horseName}`
                                    : 'GanyanBot AI Altılı Kurgusu'}
                                </div>
                              </div>
                              {finishedLegs > 0 && (
                                <span
                                  className={`text-[10px] font-mono font-extrabold px-2 py-1 rounded-md shrink-0 ${
                                    ekoHits === 6 || genisHits === 6
                                      ? 'bg-emerald-500 text-white'
                                      : 'bg-slate-700 text-amber-200'
                                  }`}
                                >
                                  Eko {ekoHits}/{finishedLegs} · Geniş {genisHits}/{finishedLegs}
                                </span>
                              )}
                            </div>

                            <div className="p-3 space-y-2">
                              <p className="text-[11.5px] text-slate-700 leading-relaxed">
                                {bot.result.summary}
                              </p>
                              <div className="divide-y divide-slate-300/55 border-t border-slate-300/60 pt-1.5">
                                {legRows.map(({ leg, gLeg, winner, ekoHit, genisHit }) => (
                                  <div
                                    key={`${bot.cacheKey}-leg-${leg.raceNumber}`}
                                    className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-mono font-bold text-slate-900">
                                        {leg.raceNumber}.K · Eko:{' '}
                                        <span className={ekoHit ? 'text-emerald-700' : 'text-slate-900'}>
                                          {(leg.startNumbers || []).join(',')}
                                        </span>
                                        {gLeg && (
                                          <span className="text-slate-500 font-normal ml-1.5">
                                            (Geniş: {(gLeg.startNumbers || []).join(',')})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="shrink-0 font-mono text-[10.5px]">
                                      {winner ? (
                                        <span
                                          className={`font-extrabold px-1.5 py-0.5 rounded ${
                                            ekoHit || genisHit
                                              ? 'bg-emerald-600/15 text-emerald-800'
                                              : 'bg-slate-200 text-slate-700'
                                          }`}
                                        >
                                          1.: #{winner.startNumber} {winner.name}
                                        </span>
                                      ) : (
                                        <span className="text-slate-500">Sonuç yok</span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      const arc = archiveByRaceLookup.get(
                        `${bot.resolvedDate}_${bot.resolvedHippoKey}_R${bot.raceNumber}`
                      );
                      const winner = arc?.officialTop6?.find((o) => o.rank === 1) || null;
                      const firstContender = bot.result.rankedPicks?.[0];
                      const hitTop1 = Boolean(
                        winner &&
                          firstContender &&
                          String(parseInt(winner.startNumber, 10)) ===
                            String(parseInt(firstContender.startNumber, 10))
                      );

                      return (
                        <div key={bot.cacheKey} className="neu-inset rounded-xl overflow-hidden">
                          <div className="px-3.5 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-display font-bold truncate">
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/15 text-amber-300 shrink-0">
                                  {bot.resolvedDateFormatted}
                                </span>
                                <span className="truncate">
                                  {bot.resolvedHippoName} · {bot.raceNumber}. Koşu (Tek Koşu AI)
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-300 truncate mt-0.5">
                                {bot.result.raceHeadline}
                              </div>
                            </div>
                            {winner && (
                              <span
                                className={`text-[10px] font-mono font-extrabold px-2 py-1 rounded-md shrink-0 ${
                                  hitTop1
                                    ? 'bg-emerald-500 text-white'
                                    : 'bg-slate-700 text-amber-200'
                                }`}
                              >
                                Resmi 1.: #{winner.startNumber} {winner.name}
                              </span>
                            )}
                          </div>
                          <div className="p-3 space-y-1.5 text-xs">
                            <p className="text-[11.5px] text-slate-700">{bot.result.paceVerdict}</p>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {(bot.result.rankedPicks || []).map((c, cIdx) => (
                                <span
                                  key={`${bot.cacheKey}-c-${cIdx}`}
                                  className="px-2 py-0.5 rounded-md neu-card-sm font-mono text-[10.5px] font-bold text-slate-900"
                                >
                                  #{c.startNumber} {c.horseName} ({c.confidencePct}%)
                                </span>
                              ))}
                              {bot.result.surpriseWarning && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-900 font-mono text-[10.5px] font-bold">
                                  Sürpriz Notu: {bot.result.surpriseWarning}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {filteredBotArchives.length > visibleArchiveCount && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={() => setVisibleArchiveCount((prev) => prev + 24)}
                      className="neu-btn min-h-[40px] px-5 rounded-xl text-xs font-bold text-slate-800"
                    >
                      Daha Fazla Analiz Göster ({filteredBotArchives.length - visibleArchiveCount} kaldı)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SUB-TAB 3B: TUTAN KUPONLAR */}
      {subTab === 'winning' && (
        <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-900 inline-flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Tutan Altılı Kuponlar (04.12.2026+)</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Altılı şablonlarından 6/6 kazanan kuponlar ve resmi TJK 6&apos;lı Ganyan ikramiyeleri
              </p>
            </div>
            <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-emerald-600/15 text-emerald-800">
              {winningCoupons.length} Kupon
            </span>
          </div>

          {winningCoupons.length === 0 ? (
            <div className="neu-inset rounded-xl p-6 text-center text-xs text-slate-600">
              04.12.2026 itibarıyla henüz 6/6 tamamlanan tutan kupon kaydı yok. Koşular sonuçlandıkça otomatik kaydedilecektir.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {winningCoupons.map((wc) => (
                <WinningCouponTemplateCard
                  key={`res-wc-${wc.couponId}`}
                  coupon={wc}
                  onShare={(shareData) => setShareCoupon(shareData)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      <SocialCouponShareModal coupon={shareCoupon} onClose={() => setShareCoupon(null)} />
    </div>
  );
};

export default ResultsPanel;
