import React, { useMemo, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Flame,
  Lock,
  MapPin,
  Moon,
  Play,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sun,
  Swords,
  Ticket,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { buildHippodromeDashboard } from '../services/couponEngine';
import { LockedHippodromeRecord } from '../services/localDb';
import {
  applyScratchOnlyReplacements,
  buildAltiliTemplateLockKey,
  computeAltiliWindowTiming,
  hydrateLockedTemplatesForHippodrome,
} from '../services/templateLockService';
import {
  AltiliTemplate,
  Hippodrome,
  Horse,
  LockedAltiliTemplateRecord,
  WinningCouponRecord,
} from '../types';
import SocialCouponShareModal, {
  formatTlCurrency,
  ShareableCouponData,
} from './SocialCouponShareModal';
import WeatherTrackBadge from './WeatherTrackBadge';

interface DashboardPanelProps {
  hippodromes: Hippodrome[];
  selectedHippodromeIndex: number;
  selectedRaceIndex: number;
  hasChosenHippodrome: boolean;
  isRefreshingAndCalibrating: boolean;
  calibrationStatusMsg: string;
  lastCalibratedAt: number | null;
  isGlobalCalibrated?: boolean;
  lockedRecord?: LockedHippodromeRecord | null;
  lockedAltiliTemplatesMap?: Record<string, LockedAltiliTemplateRecord>;
  onRequestCalibrateAndLock?: () => void;
  onSelectHippodromeEntry: (hippoIdx: number) => void;
  onOpenHippodromePicker: () => void;
  onRefreshAndCalibrate: () => void;
  onInspectHorse: (raceIndex: number, horse: Horse) => void;
  onOpenProgramAtRace: (raceIndex: number) => void;
  onWatchSimulationAtRace: (raceIndex: number) => void;
  onSelectRaceIndex?: (raceIndex: number) => void;
  onOpenResultsAtRace?: (raceIndex: number) => void;
  onOpenCalibration?: () => void;
  onFetchOfficialResults?: (hippo: Hippodrome) => void;
  resultsRefreshing?: boolean;
  altiliOnlyMode?: boolean;
  allowEdgeBadges?: boolean;
  altiliUnitPrice?: number;
  winningCoupons?: WinningCouponRecord[];
  onOpenWinningTab?: () => void;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const cardVariants = {
  hidden: { opacity: 0, y: 10, scale: 0.992 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.24,
      delay: Math.min(index * 0.045, 0.22),
      ease: EASE_OUT,
    },
  }),
};

const DashboardPanel: React.FC<DashboardPanelProps> = ({
  hippodromes,
  selectedHippodromeIndex,
  selectedRaceIndex,
  hasChosenHippodrome,
  isRefreshingAndCalibrating,
  calibrationStatusMsg,
  lastCalibratedAt,
  isGlobalCalibrated = false,
  lockedRecord = null,
  lockedAltiliTemplatesMap = {},
  onRequestCalibrateAndLock,
  onSelectHippodromeEntry,
  onOpenHippodromePicker,
  onRefreshAndCalibrate,
  onInspectHorse,
  onOpenProgramAtRace,
  onWatchSimulationAtRace,
  onOpenResultsAtRace,
  onOpenCalibration,
  onFetchOfficialResults,
  resultsRefreshing = false,
  altiliOnlyMode = false,
  allowEdgeBadges = false,
  altiliUnitPrice = 1.25,
  winningCoupons = [],
  onOpenWinningTab,
}) => {
  const [altiliWindow, setAltiliWindow] = useState<'first' | 'second'>('second');
  const [copiedTplId, setCopiedTplId] = useState<string | null>(null);
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);
  const [mobileSection, setMobileSection] = useState<'overview' | 'altili' | 'ganyan'>('overview');
  const [mobileTemplateId, setMobileTemplateId] = useState<string>('ekonomik');

  const effectiveUnitPrice = altiliUnitPrice > 0 ? altiliUnitPrice : 1.25;

  const handleCopyTemplate = (tpl: AltiliTemplate, hippoName: string) => {
    const totalCost = tpl.combinationCount * effectiveUnitPrice;
    const lines = tpl.legs.map(
      (leg, idx) =>
        `${idx + 1}. Ayak (${leg.raceNumber}.K): ${leg.horses
          .map((h) => `#${h.horse.startNumber} ${h.horse.name}${h.role === 'Tek' ? ' (TEK)' : ''}`)
          .join(' · ')}`
    );
    const text = `GanyanRadar · ${hippoName} · ${tpl.title}\n${lines.join('\n')}\nToplam: ${tpl.combinationCount} Kmb · ${formatTlCurrency(totalCost)}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedTplId(tpl.id);
        window.setTimeout(() => setCopiedTplId((prev) => (prev === tpl.id ? null : prev)), 2000);
      });
    }
  };

  const currentHippodrome = hippodromes[selectedHippodromeIndex] || hippodromes[0];

  const dashboard = useMemo(
    () => (currentHippodrome ? buildHippodromeDashboard(currentHippodrome, altiliWindow) : null),
    [currentHippodrome, altiliWindow]
  );

  const {
    effectiveTemplates,
    activeTemplateLock,
    windowTiming,
  } = useMemo(() => {
    if (!currentHippodrome || !dashboard) {
      return {
        effectiveTemplates: [] as AltiliTemplate[],
        activeTemplateLock: null as LockedAltiliTemplateRecord | null,
        windowTiming: null,
      };
    }
    const effectiveWin: 'first' | 'second' = dashboard.hasDualAltili ? altiliWindow : 'first';
    const timing = computeAltiliWindowTiming(currentHippodrome, effectiveWin);
    const lockKey = buildAltiliTemplateLockKey(
      currentHippodrome.date,
      currentHippodrome.key,
      effectiveWin
    );
    const rawLock = lockedAltiliTemplatesMap[lockKey] || null;
    if (!rawLock) {
      return {
        effectiveTemplates: dashboard.templates,
        activeTemplateLock: null,
        windowTiming: timing,
      };
    }
    const resolved = applyScratchOnlyReplacements(rawLock, currentHippodrome).record;
    return {
      effectiveTemplates: hydrateLockedTemplatesForHippodrome(currentHippodrome, resolved),
      activeTemplateLock: resolved,
      windowTiming: timing,
    };
  }, [currentHippodrome, dashboard, altiliWindow, lockedAltiliTemplatesMap]);

  const finishedRacesCount = useMemo(
    () =>
      currentHippodrome
        ? currentHippodrome.races.filter(
            (r) => r.hasOfficialResults || r.horses.some((h) => Boolean(h.officialResult))
          ).length
        : 0,
    [currentHippodrome]
  );

  // STEP 1: Initial Practical Hippodrome Entry Picker (skipped in dedicated Altılı Tahmin tab)
  if ((!hasChosenHippodrome && !altiliOnlyMode) || !currentHippodrome) {
    return (
      <MotionConfig reducedMotion="user">
        <section className="space-y-5 py-2">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="neu-card rounded-2xl p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 max-w-2xl">
              <div className="text-xs font-bold text-rose-700 tracking-wide">
                Günün Yarış Programı Hazır
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Önce Oynayacağınız Hipodromu Seçin
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Seçtiğiniz hipodrom için güncel AGF oranları ve çıkan atlar üzerinden 3 farklı Altılı
                şablonu, günün bankosu, bombaları, sürpriz ikilisi ve ganyan önerileri hazırlanır.
              </p>
            </div>
            <div className="text-xs font-mono text-slate-600 neu-inset-sm px-4 py-2.5 rounded-xl shrink-0 tabular-nums">
              {new Date().toLocaleDateString('tr-TR', {
                day: 'numeric',
                month: 'long',
                weekday: 'long',
              })}{' '}
              · {hippodromes.length} Hipodrom
            </div>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[...hippodromes]
              .map((h, originalIdx) => ({
                h,
                originalIdx,
                isDomestic:
                  /adana|ankara|antalya|bursa|diyarbakır|diyarbakir|elazığ|elazig|istanbul|izmir|kocaeli|şanlıurfa|sanliurfa/i.test(
                    `${h.name} ${h.city}`.toLocaleLowerCase('tr-TR')
                  ),
              }))
              .sort((a, b) => Number(b.isDomestic) - Number(a.isDomestic))
              .map(({ h, originalIdx, isDomestic }, listIdx) => {
                const firstRace = h.races[0];
                const lastRace = h.races[h.races.length - 1];
                const hasDual = h.races.length >= 7;

                return (
                  <motion.button
                    key={`${h.key}-${originalIdx}`}
                    type="button"
                    custom={listIdx}
                    variants={cardVariants}
                    initial="hidden"
                    animate="visible"
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() => onSelectHippodromeEntry(originalIdx)}
                    className="neu-card rounded-2xl p-3.5 sm:p-4 text-left transition-colors flex flex-col justify-between gap-2.5 group"
                  >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4 text-rose-400" strokeWidth={2.2} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-display text-base sm:text-lg font-extrabold text-slate-900 group-hover:text-rose-700 transition-colors truncate">
                          {h.name}
                        </div>
                        <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                          <span>{isDomestic ? 'Türkiye Yarışı' : 'Yabancı Yarış'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            {h.weather?.isNight ? (
                              <>
                                <Moon className="w-3 h-3 text-indigo-600" strokeWidth={2.2} />
                                <span>Gece</span>
                              </>
                            ) : (
                              <>
                                <Sun className="w-3 h-3 text-amber-600" strokeWidth={2.2} />
                                <span>Gündüz</span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                    <ChevronRight
                      className="w-4 h-4 text-slate-400 group-hover:text-rose-600 transition-colors shrink-0 mt-1"
                      strokeWidth={2.2}
                    />
                  </div>

                  <div className="neu-inset-sm rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 font-mono tabular-nums">
                    <span>
                      <strong>{h.races.length} Koşu</strong>
                      {hasDual ? ' · 1. ve 2. Altılı' : h.races.length >= 6 ? ' · Altılı Ganyan' : ''}
                    </span>
                    {firstRace && lastRace && (
                      <span className="text-slate-600">
                        {firstRace.time} – {lastRace.time}
                      </span>
                    )}
                  </div>

                  {h.weather && (
                    <WeatherTrackBadge
                      weather={h.weather}
                      showTrackConditions={true}
                      showHourlyExtras={true}
                      className="text-[11px]"
                    />
                  )}
                </div>

                <div className="pt-2 border-t border-slate-300/60 flex items-center justify-between text-xs font-bold text-slate-900 group-hover:text-rose-700">
                  <span>Dashboard &amp; Şablonları Aç</span>
                  <span>→</span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </section>
      </MotionConfig>
    );
  }

  if (!dashboard) return null;

  const activeSimRaceIdx =
    selectedRaceIndex >= 0 && selectedRaceIndex < currentHippodrome.races.length
      ? selectedRaceIndex
      : 0;
  const upcomingRace = currentHippodrome.races[activeSimRaceIdx] || currentHippodrome.races[0] || null;
  const upcomingTop2 = useMemo(() => {
    if (!upcomingRace) return [];
    return [...upcomingRace.horses]
      .filter((h) => !h.scratched)
      .sort((a, b) => {
        const pb = b.scoreBreakdown?.winProbPct ?? b.scoreBreakdown?.impliedWinProbPct ?? 0;
        const pa = a.scoreBreakdown?.winProbPct ?? a.scoreBreakdown?.impliedWinProbPct ?? 0;
        if (Math.abs(pb - pa) >= 0.1) return pb - pa;
        return b.predictionScore - a.predictionScore;
      })
      .slice(0, 2);
  }, [upcomingRace]);
  const transitionKey = `${currentHippodrome.date}-${currentHippodrome.key}-${altiliOnlyMode ? 'altili' : 'dash'}-${lastCalibratedAt ?? 0}`;

  return (
    <MotionConfig reducedMotion="user">
    <div className="space-y-3 sm:space-y-5">
      {/* TOP BAR: Active Hippodrome, Refresh & Calibrate, Open Program */}
      <motion.section
        key={`top-${currentHippodrome.date}-${currentHippodrome.key}-${lastCalibratedAt ?? 0}`}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: EASE_OUT }}
        className="neu-card rounded-2xl p-2.5 sm:p-4 space-y-2 sm:space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3">
          <div className="space-y-1 sm:space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-600">
              <button
                type="button"
                onClick={onOpenHippodromePicker}
                className="font-bold text-rose-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" strokeWidth={2.2} />
                <span>Hipodrom</span>
              </button>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                {currentHippodrome.races.length} Koşu
              </span>
              {finishedRacesCount > 0 && onOpenResultsAtRace && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenResultsAtRace(activeSimRaceIdx)}
                    className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline whitespace-nowrap"
                  >
                    <Trophy className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                    <span>{finishedRacesCount} Sonuç</span>
                  </button>
                </>
              )}
              {currentHippodrome.weather && (
                <span className="hidden sm:inline-flex items-center gap-2">
                  <span aria-hidden="true">·</span>
                  <WeatherTrackBadge
                    weather={currentHippodrome.weather}
                    compact={false}
                    showTrackConditions={true}
                    showHourlyExtras={false}
                    className="text-[11px] sm:text-xs"
                  />
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-base sm:text-xl font-extrabold text-slate-900 tracking-tight truncate">
                {currentHippodrome.name}
                <span className="text-slate-500 font-bold">
                  {' '}· {altiliOnlyMode ? 'Altılı Şablonlar' : upcomingRace ? `${upcomingRace.number}.K (${upcomingRace.time})` : 'Yarış Özeti'}
                </span>
              </h1>
              {onOpenWinningTab && winningCoupons.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenWinningTab}
                  className="md:hidden px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[10px] font-extrabold shrink-0 whitespace-nowrap"
                >
                  {winningCoupons.length} Tutan →
                </button>
              )}
            </div>

            {lockedRecord ? (
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-900 bg-emerald-600/12 px-2.5 py-1 rounded-xl">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Lock className="w-3 h-3 shrink-0 text-emerald-700" strokeWidth={2.3} />
                  <span className="truncate font-mono tabular-nums">
                    Sabitlenmiş Tahmin ·{' '}
                    {new Date(lockedRecord.lockedAtMs).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            ) : calibrationStatusMsg ? (
              <p className="text-[11px] font-semibold text-blue-800 truncate">{calibrationStatusMsg}</p>
            ) : isGlobalCalibrated ? (
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-900 bg-emerald-600/12 px-2.5 py-1 rounded-xl">
                <div className="flex items-center gap-1.5 min-w-0">
                  <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-700" strokeWidth={2.3} />
                  <span className="truncate">
                    Güncel Tahmin Modeli Aktif
                  </span>
                </div>
              </div>
            ) : (
              <p className="hidden sm:block text-[11px] text-slate-600 truncate">
                At detayları, koşu yorumları ve Altılı şablonları güncel bültenden hazırlanır
                {lastCalibratedAt
                  ? ` · ${new Date(lastCalibratedAt).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ''}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefreshAndCalibrate}
              disabled={isRefreshingAndCalibrating}
              className="neu-btn-emerald min-h-[36px] sm:min-h-[44px] px-2.5 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-65 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${isRefreshingAndCalibrating ? 'animate-spin' : ''}`}
                strokeWidth={2.2}
              />
              <span>
                {isRefreshingAndCalibrating
                  ? 'Yenileniyor...'
                  : lockedRecord
                    ? 'Sonuç Güncelle'
                    : 'Bülteni Yenile'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenProgramAtRace(activeSimRaceIdx)}
              className="neu-btn-active min-h-[36px] sm:min-h-[44px] px-2.5 sm:px-4 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <CalendarDays className="w-3.5 h-3.5 shrink-0 text-amber-300" strokeWidth={2.2} />
              <span>Program ({upcomingRace ? `${upcomingRace.number}.K` : 'Aç'})</span>
            </button>
          </div>
        </div>

        {/* Mobile Full-Page Cockpit Section Switcher (eliminates multi-screen vertical scrolling) */}
        {!altiliOnlyMode && (
          <div className="md:hidden grid grid-cols-3 gap-1 p-1 neu-inset-sm rounded-xl">
            <button
              type="button"
              onClick={() => setMobileSection('overview')}
              className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                mobileSection === 'overview' ? 'neu-btn-active' : 'text-slate-700'
              }`}
            >
              Özet &amp; Yaklaşan
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('altili')}
              className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                mobileSection === 'altili' ? 'neu-btn-active' : 'text-slate-700'
              }`}
            >
              Altılı Şablon
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('ganyan')}
              className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                mobileSection === 'ganyan' ? 'neu-btn-active' : 'text-slate-700'
              }`}
            >
              Bomba &amp; Ganyan
            </button>
          </div>
        )}
      </motion.section>

      <motion.div
        key={`overview-${transitionKey}-${altiliWindow}`}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: EASE_OUT }}
        className="space-y-3 sm:space-y-5"
      >
      {/* APPROACHING RACE LIVE SPOTLIGHT (Always puts nearest-time upcoming race front and center) */}
      {!altiliOnlyMode && upcomingRace && (
        <section
          className={`${
            mobileSection === 'overview' ? 'block' : 'hidden md:block'
          } neu-card rounded-2xl overflow-hidden`}
        >
          <div className="bg-slate-900 text-white px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-mono text-[10px] font-extrabold uppercase shrink-0">
                Yaklaşan
              </span>
              <span className="font-display text-xs sm:text-sm font-extrabold shrink-0 whitespace-nowrap">
                {upcomingRace.number}. Koşu · {upcomingRace.time}
              </span>
              <span className="font-mono text-[11px] text-slate-300 truncate">
                {upcomingRace.distance} {upcomingRace.surfaceLabel}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onWatchSimulationAtRace(activeSimRaceIdx)}
                className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-bold inline-flex items-center gap-1"
              >
                <Play className="w-2.5 h-2.5 fill-current" />
                <span>Koştur</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenProgramAtRace(activeSimRaceIdx)}
                className="hidden sm:inline-block px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10.5px] font-bold"
              >
                Programa Git →
              </button>
            </div>
          </div>

          {upcomingTop2.length > 0 && (
            <div className="p-2.5 sm:p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {upcomingTop2.map((horse, hIdx) => {
                const winPct = horse.scoreBreakdown?.winProbPct ?? horse.scoreBreakdown?.impliedWinProbPct ?? 0;
                const gny = horse.officialResult?.ganyan || horse.ganyan || 0;
                return (
                  <button
                    key={`up-${horse.id}-${hIdx}`}
                    type="button"
                    onClick={() => onInspectHorse(activeSimRaceIdx, horse)}
                    className="neu-inset rounded-xl px-3 py-2 text-left hover:bg-white/45 transition-colors flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-slate-500">
                        {hIdx === 0 ? '1. Favori Aday' : '2. Yakın Rakip'}
                      </div>
                      <div className="font-display text-sm font-extrabold text-slate-900 truncate">
                        #{horse.startNumber} {horse.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-600 truncate tabular-nums">
                        {horse.jockey}
                        {horse.agfPercentage > 0 ? ` · AGF %${horse.agfPercentage.toFixed(1)}` : ''}
                        {gny > 0 && gny < 900 ? ` · Gny ${gny.toFixed(2)}` : ''}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm sm:text-base font-extrabold text-emerald-700 leading-none">
                        %{winPct.toFixed(1)}
                      </div>
                      <div className="text-[10px] font-bold text-slate-600 mt-0.5">
                        {Math.round(horse.predictionScore)}p
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 1: GÜNÜN BANKOSU + GÜNÜN BOMBALARI + SÜRPRİZ İKİLİSİ */}
      {!altiliOnlyMode && (
      <section className={`${mobileSection === 'overview' || mobileSection === 'ganyan' ? 'grid' : 'hidden md:grid'} grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4`}>
        {/* Günün En Güvenilen Banko Adayı */}
        {dashboard.topBanko && (() => {
          const bankoGny =
            dashboard.topBanko.horse.officialResult?.ganyan || dashboard.topBanko.horse.ganyan || 0;
          const bankoWon = dashboard.topBanko.horse.officialResult?.rank === 1;
          return (
          <motion.div
            custom={0}
            variants={cardVariants}
            initial="hidden"
            animate="visible"
            className={`lg:col-span-4 neu-card rounded-2xl overflow-hidden flex-col justify-between ${
              mobileSection === 'overview' ? 'flex' : 'hidden md:flex'
            }`}
          >
            <div>
              <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={2.3} />
                  <span className="text-xs font-extrabold tracking-tight truncate">
                    {dashboard.topBanko.reliabilityLabel || 'Günün Güvenilir Bankosu'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] font-bold text-slate-300 tabular-nums">
                    {dashboard.topBanko.raceNumber}. Koşu · {dashboard.topBanko.raceTime}
                  </span>
                  <button
                    type="button"
                    onClick={() => onWatchSimulationAtRace(dashboard.topBanko!.raceIndex)}
                    title={`${dashboard.topBanko.raceNumber}. Koşuyu Koştur`}
                    aria-label={`${dashboard.topBanko.raceNumber}. Koşuyu Koştur`}
                    className="w-6 h-6 rounded-md bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors shrink-0"
                  >
                    <Play className="w-3 h-3 fill-current ml-0.5" strokeWidth={2.2} />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-2.5">
                <button
                  type="button"
                  onClick={() =>
                    onInspectHorse(dashboard.topBanko!.raceIndex, dashboard.topBanko!.horse)
                  }
                  className="w-full text-left neu-inset rounded-xl p-3 hover:bg-white/45 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-display text-base sm:text-lg font-extrabold text-slate-900 truncate flex items-center gap-1.5">
                      <span className="truncate">{dashboard.topBanko.headline}</span>
                      {bankoWon && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">
                          <CheckCircle2 className="w-3 h-3" strokeWidth={2.5} />
                          <span>1.</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] text-slate-600 truncate mt-0.5 font-mono tabular-nums">
                      {dashboard.topBanko.horse.jockey} · {dashboard.topBanko.distance}{' '}
                      {dashboard.topBanko.surfaceLabel}
                      {dashboard.topBanko.horse.agfPercentage > 0
                        ? ` · AGF %${dashboard.topBanko.horse.agfPercentage.toFixed(1)}`
                        : ''}
                      {bankoGny > 0 && bankoGny < 900 ? ` · Gny ${bankoGny.toFixed(2)}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div className="text-xl font-extrabold text-emerald-700 leading-none">
                      {Math.round(dashboard.topBanko.horse.predictionScore)}p
                    </div>
                    <div className="text-[10.5px] font-bold text-slate-700 mt-1">
                      %{dashboard.topBanko.horse.scoreBreakdown?.winProbPct?.toFixed(1) ?? '-'} Kazanma
                    </div>
                    {allowEdgeBadges &&
                      typeof dashboard.topBanko.confidenceGapPct === 'number' &&
                      dashboard.topBanko.confidenceGapPct > 0 && (
                        <div className="text-[10px] font-semibold text-emerald-700">
                          +{dashboard.topBanko.confidenceGapPct.toFixed(1)}% Fark
                        </div>
                      )}
                  </div>
                </button>

                <p className="text-xs text-slate-700 leading-relaxed">
                  {dashboard.topBanko.rationale}
                </p>
              </div>
            </div>

            <div className="px-4 py-2.5 border-t border-slate-300/60 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() =>
                  onInspectHorse(dashboard.topBanko!.raceIndex, dashboard.topBanko!.horse)
                }
                className="font-bold text-emerald-800 hover:underline"
              >
                Safkan Analizini Aç →
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onWatchSimulationAtRace(dashboard.topBanko!.raceIndex)}
                  className="inline-flex items-center gap-1 font-bold text-rose-700 hover:underline"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Koştur</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProgramAtRace(dashboard.topBanko!.raceIndex)}
                  className="text-slate-600 hover:text-slate-900 font-semibold"
                >
                  Bülten
                </button>
              </div>
            </div>
          </motion.div>
          );
        })()}

        {/* Günün Bombaları */}
        <motion.div
          custom={1}
          variants={cardVariants}
          initial="hidden"
          animate="visible"
          className={`lg:col-span-4 neu-card rounded-2xl p-3 sm:p-4 flex-col justify-between gap-2.5 sm:gap-3 ${
            mobileSection === 'ganyan' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                <Flame className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.3} />
                <span>Günün Bombaları &amp; Sürprizleri</span>
              </span>
              <span className="text-[11px] font-semibold text-slate-500">Yüksek Oran</span>
            </div>

            {dashboard.bombs.length > 0 ? (
              <div className="space-y-2">
                {dashboard.bombs.map((bomb, bIdx) => {
                  const bombGny = bomb.horse.officialResult?.ganyan || bomb.horse.ganyan || 0;
                  return (
                  <div
                    key={`bomb-${bomb.raceIndex}-${bomb.horse.id}-${bIdx}`}
                    className="neu-inset rounded-xl p-2.5 space-y-1 hover:bg-white/45 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectHorse(bomb.raceIndex, bomb.horse)}
                        className="font-display text-sm font-extrabold text-slate-900 hover:text-rose-700 truncate text-left min-w-0 flex-1 inline-flex items-center gap-1.5"
                      >
                        <span className="truncate">{bomb.headline}</span>
                        {bomb.horse.officialResult?.rank === 1 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-extrabold shrink-0">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                            <span>1.{bombGny > 0 ? ` · ${bombGny.toFixed(2)}` : ''}</span>
                          </span>
                        )}
                        {bomb.horse.officialResult?.rank === 2 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[9.5px] font-extrabold shrink-0">
                            <span>2.</span>
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-xs font-bold text-amber-800 tabular-nums">
                          {bomb.raceNumber}.K ·{' '}
                          {typeof bomb.horse.scoreBreakdown?.winProbPct === 'number'
                            ? `%${bomb.horse.scoreBreakdown.winProbPct.toFixed(1)} · `
                            : ''}
                          {bomb.horse.agfPercentage > 0
                            ? `AGF %${bomb.horse.agfPercentage.toFixed(1)}`
                            : bombGny > 0
                              ? `Gny ${bombGny.toFixed(2)}`
                              : `${Math.round(bomb.horse.predictionScore)}p`}
                        </span>
                        <button
                          type="button"
                          onClick={() => onWatchSimulationAtRace(bomb.raceIndex)}
                          title={`${bomb.raceNumber}. Koşuyu Koştur`}
                          aria-label={`${bomb.raceNumber}. Koşuyu Koştur`}
                          className="w-6 h-6 rounded-md bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center transition-colors"
                        >
                          <Play className="w-2.5 h-2.5 fill-current ml-0.5" strokeWidth={2.2} />
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectHorse(bomb.raceIndex, bomb.horse)}
                      className="text-left w-full block"
                    >
                      <p className="text-[11.5px] text-slate-700 leading-snug">{bomb.rationale}</p>
                    </button>
                  </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                Bu programda belirgin düşük oranlı sürpriz sinyali henüz öne çıkmadı.
              </p>
            )}
          </div>

          {dashboard.bombs[0] && (
            <div className="pt-2 border-t border-slate-300/60 flex items-center justify-between text-xs">
              <span className="text-slate-600">Tıklayarak detaylı analizini inceleyin</span>
              <button
                type="button"
                onClick={() => onOpenProgramAtRace(dashboard.bombs[0].raceIndex)}
                className="font-bold text-amber-900 hover:underline"
              >
                Koşuya Git →
              </button>
            </div>
          )}
        </motion.div>

        {/* Günün Sürpriz İkilisi */}
        <motion.div
          custom={2}
          variants={cardVariants}
          initial="hidden"
          animate="visible"
          className={`lg:col-span-4 neu-card rounded-2xl p-3 sm:p-4 flex-col justify-between gap-2.5 sm:gap-3 ${
            mobileSection === 'ganyan' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-rose-800">
                <Swords className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.3} />
                <span>Günün Sürpriz İkilisi</span>
              </span>
              <span className="text-[11px] font-semibold text-slate-500">İkili Fırsatı</span>
            </div>

            {dashboard.surpriseDoubles.length > 0 ? (
              <div className="space-y-2">
                {dashboard.surpriseDoubles.map((dbl, dIdx) => (
                  <div
                    key={`dbl-${dbl.raceIndex}-${dIdx}`}
                    className="neu-inset rounded-xl p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 tabular-nums">
                      <span>
                        {dbl.raceNumber}. Koşu · {dbl.raceTime} · {dbl.distance} {dbl.surfaceLabel}
                      </span>
                      <div className="flex items-center gap-2 font-sans">
                        <button
                          type="button"
                          onClick={() => onWatchSimulationAtRace(dbl.raceIndex)}
                          title={`${dbl.raceNumber}. Koşuyu Koştur`}
                          aria-label={`${dbl.raceNumber}. Koşuyu Koştur`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold transition-colors"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>Koştur</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenProgramAtRace(dbl.raceIndex)}
                          className="font-bold text-rose-700 hover:underline"
                        >
                          Bülten
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectHorse(dbl.raceIndex, dbl.horseA)}
                        className="neu-btn px-2.5 py-1 rounded-lg text-xs font-bold text-slate-900 hover:text-rose-700"
                      >
                        #{dbl.horseA.startNumber} {dbl.horseA.name}
                      </button>
                      <span className="font-mono text-xs font-bold text-slate-500">/</span>
                      <button
                        type="button"
                        onClick={() => onInspectHorse(dbl.raceIndex, dbl.horseB)}
                        className="neu-btn px-2.5 py-1 rounded-lg text-xs font-bold text-amber-900 hover:text-rose-700"
                      >
                        #{dbl.horseB.startNumber} {dbl.horseB.name}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-700 leading-snug">{dbl.rationale}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-600">İkili eşleşmeleri hesaplanıyor.</p>
            )}
          </div>
        </motion.div>
      </section>
      )}

      {/* SECTION 2: 3 FARKLI TARZDA ALTILI GANYAN ŞABLONU */}
      <section
        className={`${
          altiliOnlyMode || mobileSection === 'altili' ? 'block' : 'hidden md:block'
        } space-y-2.5 sm:space-y-3`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 sm:px-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Ticket className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
            <h2 className="font-display text-sm sm:text-lg font-extrabold text-slate-900">
              {dashboard.altiliWindowLabel} · 3 Farklı Şablon
            </h2>
            {activeTemplateLock ? (
              <span
                title="Altılı başlamadan 4 saat önce mevcut verilerle sabitlendi. Yalnızca şablondaki at koşudan çıkarsa tek yedek at ile güncellenir."
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600/15 text-emerald-900 border border-emerald-600/30 text-[10.5px] font-extrabold"
              >
                <Lock className="w-3 h-3 text-emerald-700 shrink-0" />
                <span>
                  4s Sabitlendi
                  {(activeTemplateLock.scratchSwaps?.length || 0) > 0
                    ? ` · ${activeTemplateLock.scratchSwaps!.length} Çıkan Yedeği`
                    : ''}
                </span>
              </span>
            ) : windowTiming && !windowTiming.isWithinFourHours && windowTiming.minutesUntilLock !== null && windowTiming.minutesUntilLock > 0 ? (
              <span
                title="Altılı başlangıcına 4 saat kalana kadar canlı verilerle güncellenir, 4 saat kala otomatik sabitlenir."
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-200/80 text-slate-700 text-[10.5px] font-bold"
              >
                <span>
                  Canlı Güncel ·{' '}
                  {windowTiming.minutesUntilLock >= 60
                    ? `${Math.floor(windowTiming.minutesUntilLock / 60)}s ${windowTiming.minutesUntilLock % 60}dk`
                    : `${windowTiming.minutesUntilLock}dk`}{' '}
                  sonra sabitlenir
                </span>
              </span>
            ) : null}
            {currentHippodrome?.altiliPayouts?.[altiliWindow] && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-900 border border-amber-500/40 font-mono text-[11px] font-extrabold tabular-nums">
                <Trophy className="w-3 h-3 text-amber-700 shrink-0" />
                <span>
                  6&apos;lı:{' '}
                  {formatTlCurrency(currentHippodrome.altiliPayouts[altiliWindow]!.amountTl)}
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {onOpenWinningTab && (
              <button
                type="button"
                onClick={onOpenWinningTab}
                className="neu-btn min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold text-amber-900 inline-flex items-center gap-1"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" strokeWidth={2.3} />
                <span>Tutanlar ({winningCoupons.length})</span>
              </button>
            )}
            {onFetchOfficialResults && (
              <button
                type="button"
                onClick={() => onFetchOfficialResults(currentHippodrome)}
                disabled={resultsRefreshing}
                className="neu-btn min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1 disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.3} />
                <span>{resultsRefreshing ? 'Alınıyor...' : 'Sonuç Kontrol'}</span>
              </button>
            )}

            {dashboard.hasDualAltili && (
              <div className="flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
                <button
                  type="button"
                  onClick={() => setAltiliWindow('first')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    altiliWindow === 'first' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  1. Altılı
                </button>
                <button
                  type="button"
                  onClick={() => setAltiliWindow('second')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    altiliWindow === 'second' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  2. Altılı
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Single-Template Switcher (Ekonomik | Geniş | Sürpriz) so 1 full coupon fits on screen */}
        <div className="grid grid-cols-3 gap-1 p-1 neu-inset-sm rounded-xl lg:hidden">
          {effectiveTemplates.map((tpl) => {
            const isSel = mobileTemplateId === tpl.id;
            const shortLabel =
              tpl.id === 'ekonomik' ? 'Ekonomik' : tpl.id === 'genis' ? 'Geniş' : 'Sürpriz';
            return (
              <button
                key={`mob-tpl-sel-${tpl.id}`}
                type="button"
                onClick={() => setMobileTemplateId(tpl.id)}
                className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap ${
                  isSel ? 'neu-btn-active' : 'text-slate-700'
                }`}
              >
                {shortLabel} ({tpl.combinationCount})
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
          {effectiveTemplates.map((tpl, tplIdx) => {
            const accentBar =
              tpl.id === 'ekonomik'
                ? 'bg-emerald-950 text-white'
                : tpl.id === 'genis'
                  ? 'bg-slate-900 text-white'
                  : 'bg-rose-950 text-white';

            const legOutcomes = tpl.legs.map((leg) => {
              const raceObj = currentHippodrome.races[leg.raceIndex];
              const winnerHorse = raceObj?.horses.find((h) => h.officialResult?.rank === 1) || null;
              const isFinished = Boolean(raceObj?.hasOfficialResults || winnerHorse);
              const isHit = Boolean(
                winnerHorse &&
                  leg.horses.some(
                    (lh) =>
                      lh.horse.id === winnerHorse.id ||
                      lh.horse.startNumber === winnerHorse.startNumber
                  )
              );
              const winnerGny = winnerHorse?.officialResult?.ganyan || winnerHorse?.ganyan || 0;
              return { winnerHorse, winnerGny, isFinished, isHit };
            });

            const finishedLegsCount = legOutcomes.filter((o) => o.isFinished).length;
            const hitLegsCount = legOutcomes.filter((o) => o.isHit).length;
            const isCopied = copiedTplId === tpl.id;
            const totalCost = tpl.combinationCount * effectiveUnitPrice;

            const openShareModal = () => {
              setShareCoupon({
                id: tpl.id,
                title: tpl.title,
                subtitle: tpl.subtitle,
                styleTag: tpl.styleTag,
                sourceLabel: 'GanyanRadar',
                hippodromeName: currentHippodrome.name,
                dateStr: currentHippodrome.date,
                windowLabel: dashboard.altiliWindowLabel,
                combinationCount: tpl.combinationCount,
                unitPrice: effectiveUnitPrice,
                estimatedHitPct: tpl.estimatedHitPct,
                avgCoveragePct: tpl.avgCoveragePct,
                payoutTl:
                  hitLegsCount === 6
                    ? currentHippodrome.altiliPayouts?.[altiliWindow]?.amountTl ?? null
                    : null,
                legs: tpl.legs.map((leg, lIdx) => {
                  const outcome = legOutcomes[lIdx];
                  return {
                    legIndex: lIdx,
                    raceNumber: leg.raceNumber,
                    raceTime: currentHippodrome.races[leg.raceIndex]?.time,
                    distance: leg.distance,
                    surfaceLabel: leg.surfaceLabel,
                    isBanko: leg.isBanko,
                    isHit: outcome?.isHit,
                    isFinished: outcome?.isFinished,
                    horses: leg.horses.map((item) => {
                      const isWinner = Boolean(
                        item.horse.officialResult?.rank === 1 ||
                          (outcome?.winnerHorse &&
                            (outcome.winnerHorse.id === item.horse.id ||
                              outcome.winnerHorse.startNumber === item.horse.startNumber))
                      );
                      const isSecond = Boolean(!isWinner && item.horse.officialResult?.rank === 2);
                      return {
                        startNumber: item.horse.startNumber,
                        name: item.horse.name,
                        role: item.role,
                        isWinner,
                        isSecond,
                        ganyan: item.horse.officialResult?.ganyan || item.horse.ganyan || 0,
                      };
                    }),
                  };
                }),
              });
            };

            const isFullSixHit = hitLegsCount === 6 && finishedLegsCount === 6;

            return (
              <motion.article
                key={tpl.id}
                custom={tplIdx + 1}
                variants={cardVariants}
                initial="hidden"
                animate="visible"
                className={`neu-card rounded-2xl overflow-hidden flex-col justify-between ${
                  mobileTemplateId === tpl.id ? 'flex' : 'hidden lg:flex'
                } ${
                  isFullSixHit ? 'ring-2 ring-emerald-500 shadow-lg' : ''
                }`}
              >
                <div className="flex flex-col flex-1">
                  {isFullSixHit && (
                    <div className="bg-emerald-600 text-white px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] font-extrabold font-mono">
                      <span className="inline-flex items-center gap-1.5">
                        <Trophy className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>6/6 TUTTU · TUTAN KUPONLAR &amp; AKAN ŞERİTTE</span>
                      </span>
                      {currentHippodrome.altiliPayouts?.[altiliWindow]?.amountTl ? (
                        <span className="text-amber-200 tabular-nums shrink-0">
                          {formatTlCurrency(currentHippodrome.altiliPayouts[altiliWindow]!.amountTl)}
                        </span>
                      ) : null}
                    </div>
                  )}
                  {/* Executive Dark Header */}
                  <div className={`${accentBar} px-4 py-3 space-y-2`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-slate-300 font-semibold">
                          <span>{tpl.styleTag}</span>
                          {typeof tpl.bankoCount === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{tpl.bankoCount} Banko</span>
                            </>
                          )}
                          {finishedLegsCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-mono font-extrabold tabular-nums ${
                                  hitLegsCount === finishedLegsCount ? 'text-emerald-300' : 'text-amber-300'
                                }`}
                              >
                                {hitLegsCount}/{finishedLegsCount} Tuttu
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="font-display text-base font-extrabold text-white truncate mt-0.5">
                          {tpl.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={openShareModal}
                          title="Kuponu Sosyal Medyada Paylaş"
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                          <span>Paylaş</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyTemplate(tpl, currentHippodrome.name)}
                          className="px-2 py-1.5 rounded-lg bg-white/12 hover:bg-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-300" strokeWidth={2.5} />
                              <span className="text-emerald-200">Kopyalandı</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" strokeWidth={2.2} />
                              <span>Kopyala</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Clear Quantitative Strip (No verbose multipliers or jargon) */}
                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/12 text-left font-mono tabular-nums">
                      <div>
                        <div className="text-[10px] text-slate-400">Kombine</div>
                        <div className="text-xs font-extrabold text-white">
                          {tpl.combinationCount} Kmb
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Kupon Tutarı</div>
                        <div className="text-xs font-extrabold text-emerald-300">
                          {formatTlCurrency(totalCost)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Tek</div>
                        <div className="text-xs font-extrabold text-slate-100">
                          {tpl.bankoCount ?? 0} Banko
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Durum</div>
                        <div
                          className={`text-xs font-extrabold ${
                            finishedLegsCount > 0 && hitLegsCount === finishedLegsCount
                              ? 'text-emerald-300'
                              : finishedLegsCount > 0
                                ? 'text-amber-300'
                                : 'text-slate-200'
                          }`}
                        >
                          {finishedLegsCount > 0
                            ? `${hitLegsCount}/${finishedLegsCount} Tuttu`
                            : '6 Ayak'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Per-Leg Clean Breakdown */}
                  <div className="p-4 flex flex-col flex-1 gap-3">
                  <div className="divide-y divide-slate-300/50">
                    {tpl.legs.map((leg, lIdx) => {
                      const outcome = legOutcomes[lIdx];

                      return (
                        <div
                          key={`${tpl.id}-leg-${leg.raceNumber}-${lIdx}`}
                          className="py-2 first:pt-0 last:pb-0 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="font-semibold text-slate-800 flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="font-mono font-bold text-slate-900">
                                {lIdx + 1}. Ayak
                              </span>
                              <span className="text-slate-500 font-mono tabular-nums">
                                ({leg.raceNumber}.K · {leg.distance} {leg.surfaceLabel})
                              </span>
                              {leg.powerBalanceLabel && (
                                <span
                                  title={
                                    typeof leg.effectiveFieldSize === 'number'
                                      ? `Etkin rakip sayısı (Shannon entropi): ${leg.effectiveFieldSize.toFixed(1)}`
                                      : 'Koşu güç dengesi'
                                  }
                                  className={`text-[10px] font-semibold ${
                                    leg.powerBalanceLabel === 'Net Favorili'
                                      ? 'text-emerald-700'
                                      : leg.powerBalanceLabel === 'Kaotik'
                                        ? 'text-rose-700'
                                        : leg.powerBalanceLabel === 'Çok Dengeli'
                                          ? 'text-amber-700'
                                          : 'text-slate-600'
                                  }`}
                                >
                                  · {leg.powerBalanceLabel}
                                  {typeof leg.effectiveFieldSize === 'number'
                                    ? ` (Nₑ ${leg.effectiveFieldSize.toFixed(1)})`
                                    : ''}
                                </span>
                              )}
                              {leg.isBanko && (
                                <span className="font-mono text-[10px] font-extrabold text-emerald-700 uppercase">
                                  · TEK
                                </span>
                              )}
                              {outcome.isFinished && outcome.isHit && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700 font-mono font-extrabold">
                                  <Check className="w-3 h-3 stroke-[3]" />
                                  <span>
                                    Tuttu
                                    {outcome.winnerGny > 0 ? ` · Gny ${outcome.winnerGny.toFixed(2)}` : ''}
                                  </span>
                                </span>
                              )}
                              {outcome.isFinished && !outcome.isHit && outcome.winnerHorse && (
                                <span className="text-rose-700 font-bold font-mono tabular-nums">
                                  · 1. #{outcome.winnerHorse.startNumber}
                                  {outcome.winnerGny > 0 ? ` (Gny ${outcome.winnerGny.toFixed(2)})` : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => onWatchSimulationAtRace(leg.raceIndex)}
                                title={`${leg.raceNumber}. Koşuyu Koştur`}
                                aria-label={`${leg.raceNumber}. Koşuyu Koştur`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-700 text-white text-[10px] font-bold transition-colors"
                              >
                                <Play className="w-2.5 h-2.5 fill-current" />
                                <span>Koştur</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenProgramAtRace(leg.raceIndex)}
                                className="text-[10.5px] font-bold text-slate-500 hover:text-rose-700"
                              >
                                Bülten
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {leg.horses.map((item) => {
                              const isWinner = Boolean(
                                item.horse.officialResult?.rank === 1 ||
                                  (outcome.winnerHorse &&
                                    (outcome.winnerHorse.id === item.horse.id ||
                                      outcome.winnerHorse.startNumber === item.horse.startNumber))
                              );
                              const officialRank = isWinner ? 1 : item.horse.officialResult?.rank;
                              const isSecond = !isWinner && officialRank === 2;
                              const horseGny =
                                item.horse.officialResult?.ganyan || item.horse.ganyan || 0;

                              const roleStyle = isWinner
                                ? 'bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-sm hover:bg-emerald-700'
                                : isSecond
                                  ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-sm hover:bg-amber-300'
                                  : item.role === 'Tek'
                                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                                    : 'neu-btn text-slate-900 hover:text-rose-700';

                              return (
                                <button
                                  key={`${tpl.id}-${leg.raceNumber}-${item.horse.id}`}
                                  type="button"
                                  onClick={() => onInspectHorse(leg.raceIndex, item.horse)}
                                  title={
                                    isWinner
                                      ? `#${item.horse.startNumber} ${item.horse.name} — 1. GELDİ${horseGny > 0 ? ` (Gny ${horseGny.toFixed(2)})` : ''}`
                                      : isSecond
                                        ? `#${item.horse.startNumber} ${item.horse.name} — 2. OLDU`
                                        : `#${item.horse.startNumber} ${item.horse.name} · Kazanma %${item.horse.scoreBreakdown?.winProbPct?.toFixed(1) ?? '-'}`
                                  }
                                  className={`px-2 py-1 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1 ${roleStyle}`}
                                >
                                  {isWinner && (
                                    <span className="w-4 h-4 rounded-full bg-white text-emerald-700 inline-flex items-center justify-center shrink-0">
                                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    </span>
                                  )}
                                  {isSecond && (
                                    <span className="px-1 py-0.2 rounded bg-slate-950 text-amber-300 font-mono text-[9.5px] font-extrabold leading-tight shrink-0">
                                      2.
                                    </span>
                                  )}
                                  <span className="font-mono tabular-nums">
                                    {item.horse.startNumber}
                                  </span>
                                  <span className="truncate max-w-[105px]">{item.horse.name}</span>
                                  {item.role === 'Tek' && !isWinner && !isSecond && (
                                    <span className="text-[9.5px] font-mono text-emerald-300 ml-0.5">
                                      TEK
                                    </span>
                                  )}
                                  {item.role === 'Sürpriz' && !isWinner && !isSecond && (
                                    <span className="text-[9.5px] font-semibold text-rose-700 ml-0.5">
                                      Sürpriz
                                    </span>
                                  )}
                                  {isWinner && horseGny > 0 && (
                                    <span className="text-[9.5px] font-mono text-emerald-100 ml-0.5 tabular-nums">
                                      {horseGny.toFixed(2)}
                                    </span>
                                  )}
                                  {!isWinner && !isSecond && officialRank && officialRank === 3 && (
                                    <span className="text-[9.5px] font-mono font-bold text-slate-500 ml-0.5">
                                      (3.)
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Classic 6-Column Altılı Kupon Şablon Tablosu */}
                  <div className="mt-auto rounded-xl border border-emerald-700/35 bg-white/95 overflow-hidden shadow-sm">
                    <div className="bg-emerald-700 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="truncate">
                        {currentHippodrome.city || currentHippodrome.name} · {tpl.title} Şablonu
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {finishedLegsCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white text-emerald-800 font-mono text-[10px] font-extrabold tabular-nums">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                            {isFullSixHit ? '6/6 TUTTU' : `${hitLegsCount}/${finishedLegsCount}`}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-emerald-100 tabular-nums">
                          {tpl.combinationCount} Kmb · {formatTlCurrency(totalCost)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-6 divide-x divide-emerald-700/25 border-b border-emerald-700/25 bg-emerald-50/60">
                      {tpl.legs.map((leg, lIdx) => {
                        const outcome = legOutcomes[lIdx];
                        return (
                          <div
                            key={`${tpl.id}-grid-head-${leg.raceNumber}-${lIdx}`}
                            className="py-1.5 px-0.5 text-center flex flex-col items-center justify-between gap-0.5"
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span className="font-display text-xs font-extrabold text-emerald-950 leading-none">
                                {lIdx + 1}.
                              </span>
                              {outcome.isFinished && outcome.isHit && (
                                <span
                                  title="Bu ayak tuttu"
                                  className="w-3.5 h-3.5 rounded-full bg-emerald-600 text-white inline-flex items-center justify-center"
                                >
                                  <Check className="w-2 h-2 stroke-[3]" />
                                </span>
                              )}
                            </div>
                            <div className="text-[9.5px] font-semibold text-emerald-800 leading-none">
                              Ayak
                            </div>
                            <button
                              type="button"
                              onClick={() => onWatchSimulationAtRace(leg.raceIndex)}
                              title={`${leg.raceNumber}. Koşu Simülasyonunu Başlat`}
                              aria-label={`${leg.raceNumber}. Koşu Simülasyonunu Başlat`}
                              className="mt-0.5 w-5 h-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center transition-colors"
                            >
                              <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-6 divide-x divide-emerald-700/25 min-h-[112px]">
                      {tpl.legs.map((leg, lIdx) => {
                        const outcome = legOutcomes[lIdx];
                        return (
                          <div
                            key={`${tpl.id}-grid-col-${leg.raceNumber}-${lIdx}`}
                            className="py-2 px-1 flex flex-col items-center justify-start gap-1.5"
                          >
                            {leg.horses.map((item) => {
                              const isWinner = Boolean(
                                item.horse.officialResult?.rank === 1 ||
                                  (outcome.winnerHorse &&
                                    (outcome.winnerHorse.id === item.horse.id ||
                                      outcome.winnerHorse.startNumber === item.horse.startNumber))
                              );
                              const isSecond = !isWinner && item.horse.officialResult?.rank === 2;

                              return (
                                <button
                                  key={`${tpl.id}-grid-num-${leg.raceNumber}-${item.horse.id}`}
                                  type="button"
                                  onClick={() => onInspectHorse(leg.raceIndex, item.horse)}
                                  title={
                                    isWinner
                                      ? `#${item.horse.startNumber} ${item.horse.name} — 1. GELDİ`
                                      : isSecond
                                        ? `#${item.horse.startNumber} ${item.horse.name} — 2. OLDU`
                                        : `#${item.horse.startNumber} ${item.horse.name} detayını aç`
                                  }
                                  className={
                                    isWinner
                                      ? 'relative w-7 h-7 rounded-full bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-sm font-mono text-xs font-extrabold tabular-nums flex items-center justify-center hover:bg-emerald-700 transition-colors'
                                      : isSecond
                                        ? 'relative w-7 h-7 rounded-full bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-sm font-mono text-xs font-extrabold tabular-nums flex items-center justify-center hover:bg-amber-300 transition-colors'
                                        : `w-7 h-6 rounded-md font-mono text-xs font-extrabold tabular-nums transition-colors flex items-center justify-center ${
                                            item.role === 'Tek'
                                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                              : item.role === 'Sürpriz'
                                                ? 'border border-rose-500/45 text-rose-800 hover:bg-rose-50'
                                                : 'text-emerald-900 hover:bg-emerald-50'
                                          }`
                                  }
                                >
                                  <span>{item.horse.startNumber}</span>
                                  {isWinner && (
                                    <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-white border border-emerald-600 text-emerald-700 flex items-center justify-center">
                                      <Check className="w-2 h-2 stroke-[3.2]" />
                                    </span>
                                  )}
                                  {isSecond && (
                                    <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 rounded-full bg-slate-900 border border-amber-300 text-amber-300 font-mono text-[8px] font-black leading-none flex items-center justify-center">
                                      2
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  </div>
                </div>

                {hitLegsCount === 6 && finishedLegsCount === 6 && (
                  <div className="px-4 py-2.5 border-t border-emerald-500/35 bg-emerald-500/10 flex items-center justify-between gap-2 font-mono text-xs font-extrabold text-emerald-800">
                    <span className="inline-flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      6&apos;lı Ganyan Tuttu!
                    </span>
                    <span className="text-amber-800 tabular-nums">
                      {currentHippodrome.altiliPayouts?.[altiliWindow]
                        ? `İkramiye: ${formatTlCurrency(currentHippodrome.altiliPayouts[altiliWindow]!.amountTl)}`
                        : 'Resmi İkramiye Bekleniyor'}
                    </span>
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
      </section>

      {/* Compact Mobile Quick Summary Bar for Bomba/İkili/Altılı/Tutanlar in Overview Mode */}
      {!altiliOnlyMode && mobileSection === 'overview' && (
        <div className="md:hidden grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMobileSection('ganyan')}
            className="neu-card-sm rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-bold text-amber-800">Bomba &amp; İkili</div>
              <div className="text-xs font-extrabold text-slate-900 truncate">
                {dashboard.bombs[0]
                  ? `#${dashboard.bombs[0].horse.startNumber} ${dashboard.bombs[0].horse.name}`
                  : 'Sürpriz Adayları'}
              </div>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (winningCoupons.length > 0 && onOpenWinningTab) {
                onOpenWinningTab();
              } else {
                setMobileSection('altili');
              }
            }}
            className="neu-card-sm rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-bold text-emerald-700">
                {winningCoupons.length > 0 ? 'Tutan Kuponlar' : 'Altılı Şablonlar'}
              </div>
              <div className="text-xs font-extrabold text-slate-900 truncate">
                {winningCoupons.length > 0
                  ? `${winningCoupons.length} Kupon (6/6)`
                  : `${dashboard.altiliWindowLabel}`}
              </div>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>
        </div>
      )}

      {/* SECTION 3: KALİTELİ GANYAN ŞABLONLARI */}
      {dashboard.ganyanTemplates.length > 0 && (
        <motion.section
          custom={4}
          variants={cardVariants}
          initial="hidden"
          animate="visible"
          className={`${
            !altiliOnlyMode && mobileSection === 'ganyan' ? 'block' : 'hidden md:block'
          } neu-card rounded-2xl p-3 sm:p-4 space-y-2.5 sm:space-y-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.3} />
              <h2 className="font-display text-base font-extrabold text-slate-900">
                Kaliteli Ganyan Şablonları
              </h2>
            </div>
            <span className="text-xs text-slate-600">
              Tekli bahis için fiyat/performans oranı en güçlü safkanlar
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {dashboard.ganyanTemplates.map((gItem, gIdx) => {
              const catColor =
                gItem.category === 'Banko Ganyan'
                  ? 'text-emerald-800'
                  : gItem.category === 'Bomba Ganyan'
                    ? 'text-amber-800'
                    : 'text-blue-800';
              const gnyVal = gItem.horse.officialResult?.ganyan || gItem.horse.ganyan || 0;
              const isOffWin = gItem.horse.officialResult?.rank === 1;

              return (
                <div
                  key={`ganyan-${gItem.raceIndex}-${gItem.horse.id}-${gIdx}`}
                  className="neu-inset rounded-xl p-3 hover:bg-white/45 transition-colors flex items-start justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onInspectHorse(gItem.raceIndex, gItem.horse)}
                    className="space-y-1 min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className={`font-extrabold ${catColor}`}>{gItem.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {gItem.raceNumber}. Koşu ({gItem.raceTime}) · {gItem.distance}{' '}
                        {gItem.surfaceLabel}
                      </span>
                      {isOffWin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-extrabold text-emerald-700">
                            1. Geldi
                          </span>
                        </>
                      )}
                    </div>
                    <div className="font-display text-sm font-extrabold text-slate-900 truncate">
                      #{gItem.horse.startNumber} {gItem.horse.name}
                      <span className="font-sans font-normal text-xs text-slate-600 ml-2">
                        {gItem.horse.jockey}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-slate-700 leading-snug">{gItem.rationale}</p>
                  </button>

                  <div className="flex flex-col items-end gap-1.5 shrink-0 font-mono tabular-nums">
                    <div className="text-right">
                      <div className="text-base font-extrabold text-slate-900 leading-none">
                        {Math.round(gItem.horse.predictionScore)}p
                        {typeof gItem.horse.scoreBreakdown?.winProbPct === 'number' && (
                          <span className="text-xs font-bold text-emerald-700 ml-1">
                            %{gItem.horse.scoreBreakdown.winProbPct.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                        {gnyVal > 0 && gnyVal < 900
                          ? `Gny ${gnyVal.toFixed(2)}`
                          : gItem.horse.agfPercentage > 0
                            ? `AGF %${gItem.horse.agfPercentage.toFixed(1)}`
                            : '-'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onWatchSimulationAtRace(gItem.raceIndex)}
                      title={`${gItem.raceNumber}. Koşuyu Koştur`}
                      aria-label={`${gItem.raceNumber}. Koşuyu Koştur`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-sans text-[10px] font-bold transition-colors"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      <span>Koştur</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>
      )}
      </motion.div>

      <p className="text-center text-[11px] text-slate-500 pt-1">
        Yarış sonucu kesin değildir. Bu analiz geçmiş verilere dayalı istatistiksel olasılık sunar; bütçe disiplini ile değerlendirilmelidir.
      </p>

      <SocialCouponShareModal coupon={shareCoupon} onClose={() => setShareCoupon(null)} />
    </div>
    </MotionConfig>
  );
};

export default DashboardPanel;
