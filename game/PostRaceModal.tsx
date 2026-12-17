import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  BookmarkPlus,
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Home,
  ListOrdered,
  Maximize2,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import GanyanRadarLogo from '../components/GanyanRadarLogo';
import { PhotoFinishEntry, RaceResultSummary } from '../types/game';
import { analyzeRacePerformance } from '../engine/AnalysisEngine';
import { JOCKEY_LICENSES } from '../engine/TjkAlgoEngine';
import { playUiSound } from '../engine/AudioEngine';
import { formatRaceTime } from '../utils/timeFormat';

interface PostRaceModalProps {
  summary: RaceResultSummary;
  photoEntry: PhotoFinishEntry;
  hasNextStage: boolean;
  replaySaved?: boolean;
  onSaveReplay10s?: () => Promise<boolean> | boolean;
  onNextStage?: () => void;
  onRetry: () => void;
  onWatchReplay: (scope?: 'last200m' | 'full') => void;
  onUpgradeHorse?: () => void;
  onMainMenu: () => void;
  onBackToTjkProgram?: () => void;
  onGoHome?: () => void;
  bulletinOnly?: boolean;
}

type ResultTabId = 'stats' | 'photo' | 'standings' | 'analysis';

const RESULT_TABS: { id: ResultTabId; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  {
    id: 'stats',
    label: '1. ÖZET & İSTATİSTİK',
    shortLabel: 'Özet',
    icon: <BarChart3 className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'photo',
    label: '2. FOTOFİNİŞ AYNASI',
    shortLabel: 'Foto',
    icon: <Camera className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'standings',
    label: '3. RESMİ SIRALAMA',
    shortLabel: 'Sıra',
    icon: <ListOrdered className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: 'analysis',
    label: '4. ANALİZ & GELİŞİM',
    shortLabel: 'Analiz',
    icon: <Activity className="w-3.5 h-3.5 shrink-0" />,
  },
];

export function formatTurfMargin(gapSec: number): string {
  if (gapSec <= 0.001) return 'Birinci';
  if (gapSec < 0.025) return 'Burun Farkı';
  if (gapSec < 0.055) return 'Baş Farkı';
  if (gapSec < 0.095) return 'Boyun Farkı';
  if (gapSec < 0.165) return 'Yarım Boy';
  if (gapSec < 0.245) return '3/4 Boy';
  if (gapSec < 0.34) return '1 Boy';
  return `${(gapSec / 0.27).toFixed(1)} Boy`;
}

export const PostRaceModal: React.FC<PostRaceModalProps> = ({
  summary,
  photoEntry,
  hasNextStage,
  replaySaved = false,
  onSaveReplay10s,
  onNextStage,
  onRetry,
  onWatchReplay,
  onUpgradeHorse,
  onMainMenu,
  onBackToTjkProgram,
  onGoHome,
  bulletinOnly = false,
}) => {
  const [activeTab, setActiveTab] = useState<ResultTabId>('stats');
  const [standingsView, setStandingsView] = useState<'sim' | 'official'>('sim');
  const [zoomPhotoOpen, setZoomPhotoOpen] = useState(false);
  const [wireZoomed, setWireZoomed] = useState(false);
  const [savingReplay, setSavingReplay] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const selectTab = useCallback((tab: ResultTabId) => {
    setActiveTab((prev) => {
      if (prev !== tab) playUiSound('tab', 0.4, false);
      return tab;
    });
  }, []);

  const stepTab = useCallback((dir: -1 | 1) => {
    setActiveTab((prev) => {
      const idx = RESULT_TABS.findIndex((t) => t.id === prev);
      const nextIdx = (idx + dir + RESULT_TABS.length) % RESULT_TABS.length;
      playUiSound('tab', 0.4, false);
      return RESULT_TABS[nextIdx].id;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (zoomPhotoOpen) {
        if (e.code === 'Escape') {
          setZoomPhotoOpen(false);
        }
        return;
      }
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        stepTab(-1);
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        stepTab(1);
      } else if (e.code === 'Digit1') {
        selectTab('stats');
      } else if (e.code === 'Digit2') {
        selectTab('photo');
      } else if (e.code === 'Digit3') {
        selectTab('standings');
      } else if (e.code === 'Digit4') {
        selectTab('analysis');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomPhotoOpen, stepTab, selectTab]);

  const leader = summary.standings[0];
  const runnerUp = summary.standings[1];
  const thirdPlace = summary.standings[2];
  const winnerNumber = photoEntry.winnerNumber ?? leader?.gateNumber ?? 1;
  const runnerUpNumber = photoEntry.runnerUpNumber ?? runnerUp?.gateNumber ?? 2;
  const winnerSilk = photoEntry.winnerSilkColor ?? leader?.silkColor ?? '#f59e0b';
  const runnerUpSilk = photoEntry.runnerUpSilkColor ?? runnerUp?.silkColor ?? '#94a3b8';
  const officialMarginText = formatTurfMargin(summary.photoFinishMarginSec);
  const raceAnalysis = analyzeRacePerformance(summary);

  const handleDownloadOrSharePhoto = async () => {
    const dataUrl = photoEntry.snapshotDataUrl;
    if (!dataUrl) return;
    const safeSlug =
      summary.raceName
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '') || 'yaris';
    const fileName = `fotofinis-${safeSlug}-${summary.distanceMeters}m.jpg`;

    const triggerDownload = () => {
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setShareFeedback('İndirildi ✓');
      window.setTimeout(() => setShareFeedback(null), 2200);
    };

    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
      const nav = navigator as Navigator & {
        canShare?: (data: { files?: File[] }) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        await nav.share({
          files: [file],
          title: `${summary.raceName} — Resmi Fotofiniş`,
          text: `${leader?.horseName ?? photoEntry.winnerName} · ${officialMarginText}`,
        });
        setShareFeedback('Paylaşıldı ✓');
        window.setTimeout(() => setShareFeedback(null), 2200);
        return;
      }
    } catch {
      // Fallback to direct download
    }

    triggerDownload();
  };

  const pts = summary.telemetry;
  const maxT = Math.max(1, pts[pts.length - 1]?.timeSec ?? 1);
  const svgW = 460;
  const svgH = 92;

  const speedLine = pts
    .map((p) => {
      const x = (p.timeSec / maxT) * svgW;
      const y = svgH - ((Math.max(30, Math.min(68, p.speedKmh)) - 30) / 38) * (svgH - 14) - 7;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const staminaLine = pts
    .map((p) => {
      const x = (p.timeSec / maxT) * svgW;
      const y = svgH - (p.stamina / 100) * (svgH - 14) - 7;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const rankLine = pts
    .map((p) => {
      const x = (p.timeSec / maxT) * svgW;
      const y = ((p.rank - 1) / 9) * (svgH - 18) + 9;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const rankBadgeColor =
    summary.playerRank === 1
      ? 'clay-btn-amber'
      : summary.playerRank === 2
        ? 'clay-btn-sky'
        : summary.playerRank === 3
          ? 'clay-btn-coral'
          : 'clay-inset text-slate-800';

  const surfaceLabel =
    summary.surface === 'turf' ? 'Çim Pist' : summary.surface === 'dirt' ? 'Kum Pist' : 'Sentetik Pist';

  const tjkMeta = summary.tjkMeta;
  const tjkLicenseObj = tjkMeta
    ? JOCKEY_LICENSES.find((l) => l.title === tjkMeta.licenseAfterTitle) ?? JOCKEY_LICENSES[0]
    : null;
  const officialTjkResults = tjkMeta?.officialResults ?? [];
  const halfStandings = Math.ceil(summary.standings.length / 2);
  const leftHalfStandings = summary.standings.slice(0, halfStandings);
  const rightHalfStandings = summary.standings.slice(halfStandings);
  const halfOfficial = Math.ceil(officialTjkResults.length / 2);
  const leftHalfOfficial = officialTjkResults.slice(0, halfOfficial);
  const rightHalfOfficial = officialTjkResults.slice(halfOfficial);

  return (
    <div className="fixed inset-0 z-30 bg-[#0d1c38]/78 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <div className="anim-modal-enter w-full max-w-7xl h-[94dvh] sm:h-[96dvh] max-h-[96dvh] clay-card p-2.5 sm:p-4 flex flex-col gap-2 sm:gap-2.5 overflow-hidden">
        {/* Top Broadcast Header — single balanced row on mobile & desktop */}
        <header className="shrink-0 flex items-start sm:items-center justify-between gap-2 sm:gap-4 border-b border-sky-200/70 pb-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div
              className={`w-11 h-11 sm:w-14 sm:h-14 rounded-2xl flex flex-col items-center justify-center shrink-0 ${rankBadgeColor}`}
            >
              <span className="font-display-turf text-xl sm:text-3xl font-black italic tabular-nums leading-none">
                {summary.playerRank}.
              </span>
              <span className="text-[8px] sm:text-[9px] font-extrabold tracking-wider">SIRA</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-display-turf font-black italic text-base sm:text-2xl tracking-wide text-slate-900 leading-tight line-clamp-1 sm:truncate">
                  {summary.raceName}
                </h2>
                {summary.isNewRecord && (
                  <span className="text-[10px] sm:text-[11px] font-extrabold text-amber-600 tracking-wide whitespace-nowrap">
                    ★ YENİ REKOR
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] sm:text-xs text-slate-600 font-semibold mt-0.5">
                <span className="truncate max-w-[115px] sm:max-w-none">{summary.hippodromeName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{summary.distanceMeters}m</span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">{surfaceLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-extrabold text-rose-600 whitespace-nowrap">
                  {officialMarginText}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {summary.trophyWon && (
              <div className="hidden md:flex items-center gap-2 px-3.5 py-1.5 clay-btn-amber">
                <Trophy className="w-4 h-4 shrink-0" />
                <div className="text-[11px] leading-tight">
                  <div className="font-bold opacity-75">Kazanılan Kupa</div>
                  <div className="font-black">{summary.trophyWon}</div>
                </div>
              </div>
            )}
            <div className="px-2.5 sm:px-3.5 py-1 sm:py-1.5 clay-card-soft rounded-xl sm:rounded-2xl text-right">
              <div className="flex items-center justify-end gap-1.5">
                {tjkMeta && tjkLicenseObj && (
                  <span
                    className="hidden sm:inline px-2 py-0.5 rounded-full text-[10px] font-mono font-black text-slate-950"
                    style={{ backgroundColor: tjkLicenseObj.badgeColor }}
                  >
                    Sv.{tjkLicenseObj.level} {tjkLicenseObj.title}
                  </span>
                )}
                <span className="font-mono text-xs sm:text-base font-black text-emerald-700 tabular-nums leading-tight whitespace-nowrap">
                  +{summary.totalXp} XP
                </span>
              </div>
              <div className="flex items-center justify-end gap-1.5 text-[10px] sm:text-[10.5px] font-mono font-bold tabular-nums whitespace-nowrap">
                {tjkMeta ? (
                  <>
                    <span className="text-sky-700">+{tjkMeta.ptsEarned ?? 0} PTS</span>
                    {tjkMeta.promoted && (
                      <span className="text-amber-600">★ TERFİ!</span>
                    )}
                    {tjkMeta.surpriseBonus && (
                      <span className="hidden sm:inline text-rose-600">Sürpriz +%50</span>
                    )}
                    {tjkMeta.randomBonus && (
                      <span className="hidden sm:inline text-emerald-700">Rastgele +%15</span>
                    )}
                  </>
                ) : (
                  <>
                    {summary.skillPointsEarned > 0 && (
                      <span className="text-amber-700">+{summary.skillPointsEarned} GP</span>
                    )}
                    {typeof summary.tokensEarned === 'number' && summary.tokensEarned > 0 && (
                      <span className="text-sky-700">+{summary.tokensEarned} Jeton</span>
                    )}
                  </>
                )}
              </div>
            </div>
            {onGoHome && (
              <button
                type="button"
                onClick={onGoHome}
                title="Ana Sayfaya Dön"
                aria-label="Ana Sayfaya Dön"
                className="min-h-[42px] px-2.5 sm:px-3 clay-btn-cream clay-press flex items-center gap-1.5 shrink-0 text-[11px] font-extrabold text-slate-800"
              >
                <GanyanRadarLogo size={22} className="w-[22px] h-[22px]" />
                <span className="hidden md:inline">Ana Sayfa</span>
              </button>
            )}
          </div>
        </header>

        {/* Clay Console Tab Strip — Full-Width Clean Grid on Mobile, L1/R1 Steppers on sm+ */}
        <nav
          aria-label="Sonuç sekmeleri"
          className="shrink-0 flex items-center gap-1.5 sm:gap-2 clay-inset p-1 sm:p-1.5"
        >
          <button
            type="button"
            onClick={() => stepTab(-1)}
            title="Önceki Sekme (Q / Sol Ok)"
            className="hidden sm:flex min-h-[40px] px-3 clay-btn-cream clay-press text-slate-700 items-center gap-1 text-[11px] font-mono font-extrabold shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>L1</span>
          </button>

          <div className="flex-1 grid grid-cols-4 gap-1 sm:gap-1.5">
            {RESULT_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`min-h-[40px] px-1 sm:px-2 py-1 sm:py-1.5 font-extrabold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-w-0 clay-press ${
                    active ? 'clay-btn-amber' : 'clay-btn-cream text-slate-700'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden md:inline text-xs whitespace-nowrap">{tab.label}</span>
                  <span className="md:hidden text-[10.5px] sm:text-xs leading-none whitespace-nowrap">
                    {tab.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => stepTab(1)}
            title="Sonraki Sekme (E / Sağ Ok)"
            className="hidden sm:flex min-h-[40px] px-3 clay-btn-cream clay-press text-slate-700 items-center gap-1 text-[11px] font-mono font-extrabold shrink-0"
          >
            <span>R1</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </nav>

        {/* TAB CONTENT STAGE */}
        <div key={activeTab} className="anim-tab-panel flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          {activeTab === 'stats' && (
            <div className="lg:h-full grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              {/* Left 7 Cols: KPI Telemetry + Dual Charts + Broadcast Grade */}
              <div className="lg:col-span-7 flex flex-col gap-2 min-h-0">
                <div className="shrink-0 grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Yarış Süresi</div>
                    <div className="font-mono text-sm sm:text-base font-black tabular-nums text-slate-900 mt-0.5">
                      {formatRaceTime(summary.totalTimeSec, 2)}
                    </div>
                  </div>
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Liderle Fark</div>
                    <div className="font-mono text-sm sm:text-base font-black tabular-nums text-amber-700 mt-0.5">
                      {summary.playerRank === 1 ? 'Lider' : `+${summary.gapToWinnerSec.toFixed(2)}s`}
                    </div>
                  </div>
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Maks / Ort</div>
                    <div className="font-mono text-xs sm:text-sm font-black tabular-nums text-slate-900 mt-1">
                      {summary.maxSpeedKmh}/{summary.avgSpeedKmh}
                    </div>
                  </div>
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Stamina</div>
                    <div className="font-mono text-sm sm:text-base font-black tabular-nums text-emerald-700 mt-0.5">
                      %{summary.remainingStamina}
                    </div>
                  </div>
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Mük. Ritim</div>
                    <div className="font-mono text-sm sm:text-base font-black tabular-nums text-sky-700 mt-0.5">
                      %{summary.perfectRhythmRate}
                    </div>
                  </div>
                  <div className="p-2 sm:p-2.5 clay-card-soft rounded-2xl">
                    <div className="text-[10px] text-slate-500 font-bold truncate">Uyum / Kamçı</div>
                    <div className="font-mono text-xs sm:text-sm font-black tabular-nums text-amber-700 mt-1">
                      %{summary.avgHarmony} · {summary.sprintsUsed}x
                    </div>
                  </div>
                </div>

                {/* Telemetry Charts Panel (dark clay inset for crisp telemetry contrast) */}
                <div className="flex-1 min-h-[150px] p-2.5 sm:p-3 clay-card-dark flex flex-col justify-between gap-1.5 overflow-hidden">
                  <div className="shrink-0 flex items-center justify-between text-[10.5px] sm:text-[11px] font-bold text-white gap-2">
                    <span className="flex items-center gap-1.5 truncate">
                      <BarChart3 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      Hız &amp; Stamina Telemetrisi
                    </span>
                    <span className="text-[9.5px] sm:text-[10px] font-medium text-sky-200 shrink-0">
                      Amber: Hız · Yeşil: Stamina
                    </span>
                  </div>
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="none"
                    className="w-full flex-1 min-h-[54px] clay-inset-dark"
                  >
                    <line x1="0" y1={svgH * 0.25} x2={svgW} y2={svgH * 0.25} stroke="#2a3b64" strokeDasharray="3 3" />
                    <line x1="0" y1={svgH * 0.5} x2={svgW} y2={svgH * 0.5} stroke="#2a3b64" strokeDasharray="3 3" />
                    <line x1="0" y1={svgH * 0.75} x2={svgW} y2={svgH * 0.75} stroke="#2a3b64" strokeDasharray="3 3" />
                    <polyline fill="none" stroke="#34d399" strokeWidth="2.5" points={staminaLine} />
                    <polyline fill="none" stroke="#fbbf24" strokeWidth="2.5" points={speedLine} />
                  </svg>

                  <div className="shrink-0 flex items-center justify-between text-[11px] font-bold text-white">
                    <span>Yarış İçi Sıralama (1–10)</span>
                    <span className="text-[10px] font-medium text-sky-300">Yukarı = 1. Sıra · Temas: {summary.contactCount}</span>
                  </div>
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="none"
                    className="w-full flex-1 min-h-[48px] clay-inset-dark"
                  >
                    <line x1="0" y1={svgH * 0.5} x2={svgW} y2={svgH * 0.5} stroke="#2a3b64" strokeDasharray="3 3" />
                    <polyline fill="none" stroke="#38bdf8" strokeWidth="2.6" points={rankLine} />
                  </svg>
                </div>

                {/* Broadcast Grade & Tactical Verdict */}
                <div className="shrink-0 p-3 clay-card-soft rounded-2xl text-xs text-slate-700">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-extrabold text-amber-700 truncate">{raceAnalysis.headline}</span>
                    <span className="px-2.5 py-0.5 rounded-full clay-btn-amber font-mono text-[11px] font-black shrink-0">
                      Not: {raceAnalysis.tacticalGrade}
                    </span>
                  </div>
                  <p className="text-slate-700 line-clamp-2 leading-snug">{raceAnalysis.spikerDialogue}</p>
                </div>
              </div>

              {/* Right 5 Cols: Top 3 Podium + Photo Shortcut + XP Rewards */}
              <div className="lg:col-span-5 flex flex-col gap-2 min-h-0">
                <div className="shrink-0 p-3 clay-card-soft rounded-2xl flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Flag className="w-3.5 h-3.5 text-amber-500" />
                      İlk 3 Podyum & Fotofiniş Özeti
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTab('photo')}
                      className="text-[11px] font-extrabold text-rose-600 hover:text-rose-500 flex items-center gap-1"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Aynayı Aç →</span>
                    </button>
                  </div>

                  <div className="flex flex-col divide-y divide-sky-200/70 text-xs">
                    {[leader, runnerUp, thirdPlace].filter(Boolean).map((st, idx) => (
                      <div
                        key={st.id}
                        className={`py-1.5 flex items-center justify-between gap-2 ${
                          st.isPlayer ? 'text-amber-700 font-extrabold' : 'text-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-black w-4 text-amber-600 shrink-0">
                            {idx + 1}.
                          </span>
                          <span
                            className="w-5 h-5 rounded-lg flex items-center justify-center font-mono text-[10px] font-bold text-white shrink-0 shadow-xs"
                            style={{ backgroundColor: st.silkColor }}
                          >
                            {st.gateNumber ?? idx + 1}
                          </span>
                          <span className="truncate font-semibold">{st.horseName}</span>
                          <span className="text-[10px] text-slate-500 truncate hidden sm:inline">
                            ({st.jockeyName})
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
                          {idx === 0
                            ? formatRaceTime(st.finishTimeSec, 3)
                            : `+${st.gapSec.toFixed(2)}s · ${formatTurfMargin(st.gapSec)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* XP Breakdown & Rewards */}
                <div className="flex-1 min-h-0 p-3 clay-card-soft rounded-2xl flex flex-col justify-between">
                  <div className="flex items-center justify-between text-xs font-extrabold text-slate-900 mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-emerald-600" />
                      {tjkMeta ? 'TJK Lisans & Puan Kazancı' : 'XP & Kariyer Kazancı'}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTab('standings')}
                      className="text-[11px] font-extrabold text-sky-700 hover:text-sky-600"
                    >
                      {summary.standings.length} Atı Gör →
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 flex flex-col justify-center divide-y divide-sky-200/70 text-xs">
                    {summary.xpBreakdown.slice(0, 5).map((item, idx) => (
                      <div key={idx} className="flex justify-between py-1 text-slate-700">
                        <span className="truncate font-medium">{item.label}</span>
                        <span className="font-mono font-extrabold text-emerald-700 tabular-nums shrink-0 ml-2">
                          +{item.amount} XP
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="shrink-0 mt-2 pt-2 border-t border-sky-200/70 flex items-center justify-between text-[11px] text-slate-600 font-semibold">
                    <span className="truncate">{summary.coachFeedback}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'photo' && (
            <div className="h-full flex flex-col gap-2 min-h-[360px]">
              <div className="shrink-0 clay-card-soft rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl border-2 border-white shadow-sm flex flex-col items-center justify-center shrink-0"
                    style={{ backgroundColor: winnerSilk }}
                  >
                    <span className="text-[7px] font-extrabold text-white/90 leading-none">NO</span>
                    <span className="font-display-turf text-xl font-black leading-none text-white">
                      {winnerNumber}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 truncate">
                      1. {leader?.horseName ?? photoEntry.winnerName} ·{' '}
                      <span className="font-mono text-amber-700">
                        {formatRaceTime(leader?.finishTimeSec ?? 0, 3)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      Fark: <strong className="text-rose-600">{officialMarginText}</strong> (±
                      {summary.photoFinishMarginSec.toFixed(3)}s)
                      {runnerUp && (
                        <>
                          {' '}
                          · 2. {runnerUp.horseName} (#{runnerUpNumber})
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {photoEntry.snapshotDataUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => setWireZoomed((z) => !z)}
                        className="min-h-[38px] flex items-center gap-1.5 px-3 py-1 clay-btn-cream clay-press text-[11px] font-extrabold text-slate-800 whitespace-nowrap"
                      >
                        {wireZoomed ? (
                          <ZoomOut className="w-3.5 h-3.5 text-amber-500" />
                        ) : (
                          <ZoomIn className="w-3.5 h-3.5 text-amber-500" />
                        )}
                        <span>{wireZoomed ? 'Normal Açı' : '1.75x Yakınlaştır'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomPhotoOpen(true)}
                        className="min-h-[38px] flex items-center gap-1.5 px-3 py-1 clay-btn-cream clay-press text-[11px] font-extrabold text-slate-800 whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-amber-500" />
                        <span>Tam Ekran</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadOrSharePhoto}
                        className="min-h-[38px] flex items-center gap-1.5 px-3 py-1 clay-btn-cream clay-press text-[11px] font-extrabold text-slate-800 whitespace-nowrap"
                      >
                        <Share2 className="w-3.5 h-3.5 text-amber-500" />
                        <span>{shareFeedback ?? 'İndir / Paylaş'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onWatchReplay('last200m')}
                    className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1 clay-btn-coral clay-press text-[11px] font-black whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Son 200m (360° İzle)</span>
                  </button>
                  {onSaveReplay10s && (
                    <button
                      type="button"
                      disabled={replaySaved || savingReplay}
                      onClick={async () => {
                        if (replaySaved || savingReplay) return;
                        setSavingReplay(true);
                        try {
                          await onSaveReplay10s();
                        } finally {
                          setSavingReplay(false);
                        }
                      }}
                      className={`min-h-[38px] flex items-center gap-1.5 px-3.5 py-1 text-[11px] font-black whitespace-nowrap clay-press ${
                        replaySaved ? 'clay-btn-emerald cursor-default' : 'clay-btn-sky'
                      }`}
                    >
                      {replaySaved ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {replaySaved
                          ? 'Kaydedildi ✓'
                          : savingReplay
                            ? 'Kaydediliyor...'
                            : '10sn Tekrar Kaydet'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex-1 min-h-[220px] rounded-3xl bg-slate-950 border-2 border-white/90 shadow-lg overflow-hidden">
                {photoEntry.snapshotDataUrl ? (
                  <img
                    src={photoEntry.snapshotDataUrl}
                    alt={`${summary.raceName} yüksek çözünürlüklü resmi fotofiniş karesi`}
                    className={`w-full h-full object-cover object-center transition-transform duration-300 ${
                      wireZoomed ? 'scale-[1.75]' : 'scale-100'
                    }`}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-slate-300">
                    <Camera className="w-9 h-9 text-slate-400" />
                    <span className="text-xs font-medium">Fotofiniş Ayna Kaydı Oluşturuldu</span>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-rose-500 shadow-[0_0_14px_rgba(244,63,94,0.95)]" />
                <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 clay-btn-coral font-mono text-[11px] font-black tracking-wider">
                  FİNİŞ AYNASI · 0.000s
                </div>

                {runnerUp && (
                  <div className="pointer-events-none absolute top-3 right-3 px-3 py-1 clay-card-dark rounded-full text-[11px] flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: runnerUpSilk }}
                    />
                    <span className="text-white font-semibold">
                      2. {runnerUp.horseName} (+{runnerUp.gapSec.toFixed(3)}s)
                    </span>
                  </div>
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/90 via-black/45 to-transparent flex flex-col justify-end px-4 pb-2">
                  <div className="w-full flex items-end justify-between border-t border-white/25 pt-1 text-[10px] font-mono tabular-nums text-slate-200">
                    <span>-0.250s</span>
                    <span>-0.125s</span>
                    <span className="text-rose-400 font-bold">0.000s (AYNA)</span>
                    <span>+0.125s</span>
                    <span>+0.250s</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'standings' && (
            <div className="h-full flex flex-col gap-2 overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 clay-card-soft rounded-2xl text-xs">
                <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <ListOrdered className="w-4 h-4 text-amber-500" />
                  {standingsView === 'official' && officialTjkResults.length > 0
                    ? `Gerçek TJK Resmi Koşu Sonucu (${officialTjkResults.length} Safkan)`
                    : `Resmi ${summary.standings.length} Safkan Yarış Sıralaması`}
                </span>
                <div className="flex items-center gap-2">
                  {officialTjkResults.length > 0 && (
                    <div className="flex items-center gap-1 clay-inset p-1">
                      <button
                        type="button"
                        onClick={() => setStandingsView('sim')}
                        className={`px-2.5 py-1 rounded-xl text-[10.5px] font-extrabold ${
                          standingsView === 'sim' ? 'clay-btn-amber' : 'text-slate-600'
                        }`}
                      >
                        Oyun Sonucu
                      </button>
                      <button
                        type="button"
                        onClick={() => setStandingsView('official')}
                        className={`px-2.5 py-1 rounded-xl text-[10.5px] font-extrabold ${
                          standingsView === 'official' ? 'clay-btn-emerald' : 'text-slate-600'
                        }`}
                      >
                        Gerçek TJK Sonucu
                      </button>
                    </div>
                  )}
                  <span className="text-slate-500 font-mono text-[11px] hidden sm:inline">
                    {standingsView === 'official' && officialTjkResults.length > 0
                      ? 'Sıra No · Derece · Ganyan'
                      : `${tjkMeta ? 'Forma No' : 'Kulvar No'} · Derece · Resmi Boy Farkı`}
                  </span>
                </div>
              </div>

              {standingsView === 'official' && officialTjkResults.length > 0 ? (
                <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-2.5 overflow-y-auto md:overflow-hidden">
                  {[leftHalfOfficial, rightHalfOfficial].map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="clay-inset p-2 flex flex-col gap-1.5 min-h-0 overflow-y-auto"
                    >
                      {group.map((row) => {
                        const isPlayerMount = tjkMeta?.mountNo === row.horseNo;
                        return (
                          <div
                            key={`${row.rank}_${row.horseNo}`}
                            className={`flex-1 flex items-center justify-between px-3 py-1.5 rounded-2xl text-xs min-h-[38px] ${
                              isPlayerMount
                                ? 'clay-btn-emerald font-extrabold'
                                : 'clay-card-soft text-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-5 font-mono tabular-nums font-black shrink-0 ${
                                  row.rank === 1
                                    ? 'text-amber-600'
                                    : row.rank <= 3
                                      ? 'text-sky-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {row.rank}.
                              </span>
                              <span className="w-6 h-6 rounded-lg bg-slate-800 flex items-center justify-center font-mono text-[11px] font-bold text-white tabular-nums shrink-0">
                                {row.horseNo}
                              </span>
                              <div className="min-w-0 truncate">
                                <div className="truncate leading-tight font-bold">{row.horseName}</div>
                                <div className="text-[10px] opacity-75 font-medium truncate">
                                  {row.jockeyName}
                                </div>
                              </div>
                            </div>

                            <div className="text-right font-mono tabular-nums shrink-0 ml-2 leading-tight">
                              <div className="font-extrabold text-amber-700">{row.timeStr || '-'}</div>
                              <div className="font-sans text-[10px] opacity-75">
                                {row.marginStr} {row.ganyan > 0 ? `· ${row.ganyan.toFixed(2)}` : ''}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-2.5 overflow-y-auto md:overflow-hidden">
                  {[leftHalfStandings, rightHalfStandings].map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="clay-inset p-2 flex flex-col gap-1.5 min-h-0 overflow-y-auto"
                    >
                      {group.map((st, idx) => (
                        <div
                          key={st.id}
                          className={`flex-1 flex items-center justify-between px-3 py-1.5 rounded-2xl text-xs min-h-[38px] ${
                            st.isPlayer ? 'clay-btn-amber font-extrabold' : 'clay-card-soft text-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-5 font-mono tabular-nums font-black shrink-0 ${
                                st.rank === 1
                                  ? 'text-amber-600'
                                  : st.rank <= 3
                                    ? 'text-sky-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {st.rank}.
                            </span>
                            <span
                              className="w-6 h-6 rounded-lg flex items-center justify-center font-mono text-[11px] font-bold text-white tabular-nums shrink-0 shadow-xs"
                              style={{ backgroundColor: st.silkColor }}
                            >
                              {st.saddleNumber ?? st.gateNumber ?? gIdx * halfStandings + idx + 1}
                            </span>
                            <div className="min-w-0 truncate">
                              <div className="truncate leading-tight font-bold">{st.horseName}</div>
                              <div className="text-[10px] opacity-75 font-medium truncate">
                                {st.jockeyName}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums shrink-0 ml-2 leading-tight">
                            {st.rank === 1 ? (
                              <span className="font-black text-amber-700">
                                {formatRaceTime(st.finishTimeSec, 3)}
                              </span>
                            ) : (
                              <>
                                <div className="font-extrabold text-slate-900">
                                  +{st.gapSec.toFixed(3)}s
                                </div>
                                <div className="font-sans text-[10px] opacity-75">
                                  {formatTurfMargin(st.gapSec)}
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'analysis' && (
            <div className="lg:h-full grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-7 flex flex-col gap-2.5 min-h-0">
                <div className="p-3.5 clay-card-soft rounded-2xl flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-amber-700 text-sm">
                      {raceAnalysis.headline}
                    </span>
                    <span className="px-2.5 py-0.5 clay-btn-amber font-mono text-xs font-black shrink-0">
                      Taktik Notu: {raceAnalysis.tacticalGrade}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {raceAnalysis.spikerDialogue}
                  </p>
                  <div className="pt-2 border-t border-sky-200/70 text-xs text-slate-600">
                    Antrenör Değerlendirmesi: <strong className="text-slate-900">{summary.coachFeedback}</strong>
                  </div>
                </div>

                <div className="p-3 clay-card-soft rounded-2xl grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 clay-inset rounded-xl">
                    <div className="text-[10px] text-slate-500 font-bold">Jokey Uyumu</div>
                    <div className="font-mono text-lg font-black text-emerald-700 tabular-nums mt-0.5">
                      %{summary.avgHarmony}
                    </div>
                  </div>
                  <div className="p-2.5 clay-inset rounded-xl">
                    <div className="text-[10px] text-slate-500 font-bold">Kamçı Hamlesi</div>
                    <div className="font-mono text-lg font-black text-amber-700 tabular-nums mt-0.5">
                      {summary.sprintsUsed}x
                    </div>
                  </div>
                  <div className="p-2.5 clay-inset rounded-xl">
                    <div className="text-[10px] text-slate-500 font-bold">Omuz Teması</div>
                    <div className="font-mono text-lg font-black text-sky-700 tabular-nums mt-0.5">
                      {summary.contactCount}
                    </div>
                  </div>
                  <div className="p-2.5 clay-inset rounded-xl">
                    <div className="text-[10px] text-slate-500 font-bold">Mükemmel Ritim</div>
                    <div className="font-mono text-lg font-black text-slate-900 tabular-nums mt-0.5">
                      %{summary.perfectRhythmRate}
                    </div>
                  </div>
                </div>

                {summary.drivingReport && (
                  <div className="flex-1 min-h-0 p-3 clay-card-soft rounded-2xl flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                        <span>Sürüş Raporu & Jokey Reytingi</span>
                      </span>
                      <div className="flex items-center gap-1.5 font-mono text-xs">
                        <span className="px-2.5 py-0.5 clay-btn-amber font-black">
                          {summary.drivingReport.leagueTitle}
                        </span>
                        <span className="font-black text-slate-900 tabular-nums">
                          {summary.drivingReport.ratingAfter}/1000
                        </span>
                        <span
                          className={`font-black tabular-nums ${
                            summary.drivingReport.ratingDelta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          ({summary.drivingReport.ratingDelta >= 0 ? '+' : ''}
                          {summary.drivingReport.ratingDelta})
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[10.5px]">
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">İdeal Tempo</div>
                        <div className="font-mono font-black text-emerald-700 mt-0.5">
                          %{summary.drivingReport.idealTempoRate}
                        </div>
                      </div>
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">Kamçı Verimi</div>
                        <div className="font-mono font-black text-amber-700 mt-0.5">
                          %{summary.drivingReport.whipEfficiency}
                        </div>
                      </div>
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">Sol / Sağ</div>
                        <div className="font-mono font-black text-slate-800 mt-0.5">
                          {summary.drivingReport.whipLeftCount} / {summary.drivingReport.whipRightCount}
                        </div>
                      </div>
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">Aynı Taraf</div>
                        <div
                          className={`font-mono font-black mt-0.5 ${
                            summary.drivingReport.sameSidePenaltyCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {summary.drivingReport.sameSidePenaltyCount}x
                        </div>
                      </div>
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">Kulvar Geçişi</div>
                        <div className="font-mono font-black text-sky-700 mt-0.5">
                          {summary.drivingReport.laneChanges}
                        </div>
                      </div>
                      <div className="p-2 clay-inset rounded-xl">
                        <div className="text-slate-500 font-semibold truncate">Sıkışma</div>
                        <div className="font-mono font-black text-slate-800 mt-0.5">
                          {summary.drivingReport.boxedSec.toFixed(1)}s
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 flex flex-col gap-2.5 min-h-0">
                <div className="flex-1 min-h-0 p-3.5 clay-card-soft rounded-2xl flex flex-col justify-between">
                  <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-emerald-600" />
                    <span>XP & Ödül Dağılımı</span>
                  </div>
                  <div className="flex flex-col divide-y divide-sky-200/70 text-xs my-auto">
                    {summary.xpBreakdown.map((item, idx) => (
                      <div key={idx} className="flex justify-between py-1.5 text-slate-700 font-medium">
                        <span>{item.label}</span>
                        <span className="font-mono font-extrabold text-emerald-700 tabular-nums">
                          +{item.amount} XP
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-sky-200/70 flex items-center justify-between text-xs font-mono font-black">
                    <span className="text-slate-500">TOPLAM KAZANÇ</span>
                    <span className="text-emerald-700">
                      +{summary.totalXp} XP
                      {summary.skillPointsEarned > 0 ? ` · +${summary.skillPointsEarned} GP` : ''}
                      {typeof summary.tokensEarned === 'number' && summary.tokensEarned > 0
                        ? ` · +${summary.tokensEarned} Jeton`
                        : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Pinned Clay Action Footer — symmetric grid on mobile, inline row on desktop */}
        <footer className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-sky-200/70">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 sm:gap-2 w-full sm:w-auto">
            {(tjkMeta || bulletinOnly) && onBackToTjkProgram ? (
              <button
                onClick={onBackToTjkProgram}
                className="col-span-2 sm:col-span-1 min-h-[44px] flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 clay-btn-emerald clay-press text-xs font-black whitespace-nowrap"
              >
                <CalendarDays className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>Bültene Dön</span>
              </button>
            ) : !bulletinOnly ? (
              <button
                onClick={onUpgradeHorse}
                className="min-h-[44px] flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2 clay-btn-sky clay-press text-[11px] sm:text-xs font-extrabold whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>Atı Geliştir</span>
              </button>
            ) : null}
            <button
              onClick={onRetry}
              className="min-h-[44px] flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2 clay-btn-cream clay-press text-[11px] sm:text-xs font-extrabold text-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="sm:hidden">Tekrar</span>
              <span className="hidden sm:inline">Tekrar Yarış</span>
            </button>
            <button
              onClick={onMainMenu}
              className="min-h-[44px] flex items-center justify-center gap-1.5 px-2 sm:px-4 py-2 clay-btn-cream clay-press text-[11px] sm:text-xs font-extrabold text-slate-800 whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{bulletinOnly ? 'Oyun Menüsü' : 'Ana Menü'}</span>
            </button>
          </div>

          <span className="hidden xl:inline text-[11px] font-mono text-slate-500">
            [Q / E] veya [◀ / ▶] ile sekmeler arası geç
          </span>

          {hasNextStage && !bulletinOnly && (
            <button
              onClick={onNextStage}
              className="w-full sm:w-auto min-h-[46px] flex items-center justify-center gap-2 px-6 py-2 clay-cushion-amber font-display-turf font-black text-base sm:text-lg tracking-wide whitespace-nowrap"
            >
              <span>SONRAKİ YARIŞ</span>
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </footer>
      </div>

      {zoomPhotoOpen && photoEntry.snapshotDataUrl && (
        <div
          className="fixed inset-0 z-50 bg-[#0d1c38]/85 flex flex-col items-center justify-center p-3 sm:p-4"
          onClick={() => setZoomPhotoOpen(false)}
        >
          <div
            className="w-full max-w-6xl clay-card overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-sky-200/70">
              <div className="flex items-center gap-3 text-sm font-extrabold text-slate-900 min-w-0">
                <span
                  className="px-2.5 py-0.5 rounded-full font-mono text-xs font-bold text-white shrink-0"
                  style={{ backgroundColor: winnerSilk }}
                >
                  NO.{winnerNumber}
                </span>
                <span className="truncate">
                  {summary.raceName} · {leader?.horseName} ({officialMarginText} / ±
                  {summary.photoFinishMarginSec.toFixed(3)}s)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setZoomPhotoOpen(false)}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center clay-btn-cream clay-press rounded-full text-slate-800 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative w-full aspect-video bg-slate-950">
              <img
                src={photoEntry.snapshotDataUrl}
                alt="Tam boyut fotofiniş karesi"
                className="w-full h-full object-contain"
              />
              <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-rose-500" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
