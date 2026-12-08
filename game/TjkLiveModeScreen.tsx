import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Dice5,
  Flag,
  Home,
  Lock,
  MapPin,
  Moon,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  Zap,
} from 'lucide-react';
import { CareerSaveData } from '../types/game';
import {
  TjkComputedRunner,
  TjkDataSource,
  TjkHippodromeProgram,
  TjkHippodromeSummary,
  TjkRaceEntry,
  TjkSilkSpec,
} from '../types/tjk';
import {
  DEFAULT_TJK_SAVE,
  JOCKEY_LICENSES,
  getMountLockStatus,
  getNextLicenseProgress,
  getUnlockedRunnersForRace,
  pickThreeCandidates,
  resolveAutoAssignMount,
} from '../engine/TjkAlgoEngine';
import { fetchDailyHippodromes, fetchHippodromeProgram } from '../engine/TjkDataService';
import { playUiSound } from '../engine/AudioEngine';
import { Showcase3DCanvas } from './Showcase3DCanvas';

type TjkStepId = 'hippos' | 'races' | 'mount';

export interface TjkLaunchPayload {
  dateStr: string;
  program: TjkHippodromeProgram;
  race: TjkRaceEntry;
  runner: TjkComputedRunner;
  isRandomPick: boolean;
}

interface TjkLiveModeScreenProps {
  save: CareerSaveData;
  initialContext?: { dateStr?: string; hippoKey?: string; raceNo?: number } | null;
  onStartTjkRace: (payload: TjkLaunchPayload) => void;
  onBack: () => void;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return getTodayIsoDate();
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + deltaDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const STYLE_LABELS: Record<TjkComputedRunner['style'], string> = {
  KACAK: 'KAÇAK',
  ORTA: 'ORTA',
  BEKLEME: 'BEKLEME',
};

const SURFACE_LABELS: Record<TjkRaceEntry['surface'], string> = {
  turf: 'Çim',
  dirt: 'Kum',
  synthetic: 'Sentetik',
};

const TjkSilkJerseySvg: React.FC<{ silk: TjkSilkSpec; number: number; size?: 'sm' | 'md' }> = ({
  silk,
  number,
  size = 'md',
}) => {
  const uid = `silk_${number}_${silk.bodyColor.replace('#', '')}_${silk.pattern}`;
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-12 h-12';
  return (
    <div className={`relative shrink-0 ${dim} flex items-center justify-center`}>
      <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow">
        <defs>
          <clipPath id={`${uid}_torso`}>
            <path d="M18 18 L46 18 L48 56 L16 56 Z" />
          </clipPath>
        </defs>
        {/* Helmet / Cap */}
        <path d="M22 14 C22 7, 42 7, 42 14 Z" fill={silk.capColor} stroke="#0f172a" strokeWidth="1.5" />
        <rect x="38" y="12.5" width="8" height="2.4" rx="1" fill={silk.accentColor} />
        {/* Sleeves */}
        <path d="M18 18 L7 31 L13 36 L19 27 Z" fill={silk.sleeveColor} stroke="#0f172a" strokeWidth="1.5" />
        <path d="M46 18 L57 31 L51 36 L45 27 Z" fill={silk.sleeveColor} stroke="#0f172a" strokeWidth="1.5" />
        {/* Torso Base */}
        <path d="M18 18 L46 18 L48 56 L16 56 Z" fill={silk.bodyColor} stroke="#0f172a" strokeWidth="1.6" />
        {/* Pattern Overlay */}
        <g clipPath={`url(#${uid}_torso)`}>
          {silk.pattern === 'stripes' && (
            <>
              <rect x="23" y="16" width="4.5" height="42" fill={silk.accentColor} />
              <rect x="36.5" y="16" width="4.5" height="42" fill={silk.accentColor} />
            </>
          )}
          {silk.pattern === 'sash' && (
            <polygon points="14,18 22,18 50,56 42,56" fill={silk.accentColor} />
          )}
          {silk.pattern === 'halves' && (
            <rect x="32" y="16" width="18" height="42" fill={silk.accentColor} />
          )}
          {silk.pattern === 'checks' && (
            <>
              <rect x="16" y="18" width="16" height="19" fill={silk.accentColor} />
              <rect x="32" y="37" width="16" height="19" fill={silk.accentColor} />
            </>
          )}
          {silk.pattern === 'diamond' && (
            <polygon points="32,23 41,36 32,49 23,36" fill={silk.accentColor} />
          )}
          {silk.pattern === 'dots' && (
            <>
              <circle cx="25" cy="27" r="3" fill={silk.accentColor} />
              <circle cx="39" cy="27" r="3" fill={silk.accentColor} />
              <circle cx="32" cy="37" r="3" fill={silk.accentColor} />
              <circle cx="25" cy="47" r="3" fill={silk.accentColor} />
              <circle cx="39" cy="47" r="3" fill={silk.accentColor} />
            </>
          )}
          {silk.pattern === 'stars' && (
            <>
              <polygon points="32,24 34,30 40,30 35,34 37,40 32,36 27,40 29,34 24,30 30,30" fill={silk.accentColor} />
            </>
          )}
        </g>
        {/* Collar */}
        <path d="M26 18 Q32 23 38 18" fill="none" stroke={silk.accentColor} strokeWidth="2" />
      </svg>
      <span className="absolute -bottom-0.5 -right-0.5 px-1.5 py-0.5 rounded-full bg-[#182544] border-2 border-white shadow font-mono text-[10px] font-black text-white leading-none tabular-nums">
        {number}
      </span>
    </div>
  );
};

export const TjkLiveModeScreen: React.FC<TjkLiveModeScreenProps> = ({
  save,
  initialContext,
  onStartTjkRace,
  onBack,
}) => {
  const tjkSave = save.tjkState ?? DEFAULT_TJK_SAVE;
  const licenseInfo = useMemo(() => getNextLicenseProgress(tjkSave), [tjkSave]);
  const license = licenseInfo.current;

  const [dateStr, setDateStr] = useState<string>(() => initialContext?.dateStr || getTodayIsoDate());
  const [step, setStep] = useState<TjkStepId>('hippos');

  const [dailySource, setDailySource] = useState<TjkDataSource>('tjk_live');
  const [hippodromes, setHippodromes] = useState<TjkHippodromeSummary[]>([]);
  const [loadingHippos, setLoadingHippos] = useState<boolean>(true);

  const [selectedHippoKey, setSelectedHippoKey] = useState<string | null>(
    initialContext?.hippoKey ?? null
  );
  const [program, setProgram] = useState<TjkHippodromeProgram | null>(null);
  const [loadingProgram, setLoadingProgram] = useState<boolean>(false);

  const [selectedRaceNo, setSelectedRaceNo] = useState<number>(initialContext?.raceNo ?? 1);

  // 3-Choice Mount Selection State
  const [refreshesLeft, setRefreshesLeft] = useState<number>(3);
  const [attemptSeed, setAttemptSeed] = useState<number>(0);
  const [selectedCandidateNo, setSelectedCandidateNo] = useState<number | null>(null);
  const [randomMount, setRandomMount] = useState<TjkComputedRunner | null>(null);
  const [autoAssignedRunner, setAutoAssignedRunner] = useState<TjkComputedRunner | null>(null);
  const [focusedFieldNo, setFocusedFieldNo] = useState<number | null>(null);

  const loadHippos = useCallback(
    async (targetDate: string, preferHippoKey?: string | null, preferRaceNo?: number) => {
      setLoadingHippos(true);
      try {
        const res = await fetchDailyHippodromes(targetDate);
        setDailySource(res.source);
        setHippodromes(res.hippodromes);

        const preferred =
          (preferHippoKey && res.hippodromes.find((h) => h.key === preferHippoKey)) ||
          res.hippodromes[0] ||
          null;

        if (preferred) {
          setSelectedHippoKey(preferred.key);
          setLoadingProgram(true);
          const prog = await fetchHippodromeProgram(targetDate, preferred);
          setProgram(prog);
          setLoadingProgram(false);
          const matchingRace =
            (preferRaceNo && prog.races.find((r) => r.no === preferRaceNo)) || prog.races[0];
          if (matchingRace) {
            setSelectedRaceNo(matchingRace.no);
          }
          if (preferHippoKey) {
            setStep(preferRaceNo ? 'mount' : 'races');
          }
        } else {
          setSelectedHippoKey(null);
          setProgram(null);
        }
      } finally {
        setLoadingHippos(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadHippos(dateStr, initialContext?.hippoKey, initialContext?.raceNo);
    // Only run on initial mount / explicit date changes handled by handleDateChange
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDateChange = useCallback(
    (nextDate: string) => {
      playUiSound('nav', 0.4, false);
      setDateStr(nextDate);
      setStep('hippos');
      setSelectedRaceNo(1);
      void loadHippos(nextDate, null, 1);
    },
    [loadHippos]
  );

  const handleSelectHippodrome = useCallback(
    async (hippo: TjkHippodromeSummary) => {
      playUiSound('confirm', 0.45, false);
      setSelectedHippoKey(hippo.key);
      setLoadingProgram(true);
      setStep('races');
      try {
        const prog = await fetchHippodromeProgram(dateStr, hippo);
        setProgram(prog);
        if (prog.races.length > 0) {
          setSelectedRaceNo(prog.races[0].no);
        }
      } finally {
        setLoadingProgram(false);
      }
    },
    [dateStr]
  );

  const activeRace = useMemo<TjkRaceEntry | null>(() => {
    if (!program || program.races.length === 0) return null;
    return program.races.find((r) => r.no === selectedRaceNo) ?? program.races[0];
  }, [program, selectedRaceNo]);

  // Reset 3-choice draft whenever race changes
  useEffect(() => {
    setRefreshesLeft(3);
    setAttemptSeed(0);
    setRandomMount(null);
    setAutoAssignedRunner(null);
    setSelectedCandidateNo(null);
    setFocusedFieldNo(null);
  }, [program?.key, program?.dateStr, activeRace?.no]);

  const unlockedRunners = useMemo(() => {
    if (!activeRace) return [];
    return getUnlockedRunnersForRace(activeRace, license);
  }, [activeRace, license]);

  const unlockedNoSet = useMemo(() => {
    return new Set(unlockedRunners.map((r) => r.horse.no));
  }, [unlockedRunners]);

  const candidates = useMemo(() => {
    if (!activeRace) return [];
    return pickThreeCandidates(activeRace, license, attemptSeed);
  }, [activeRace, license, attemptSeed]);

  // Active chosen mount for racing
  const chosenMount = useMemo<TjkComputedRunner | null>(() => {
    if (!activeRace) return null;
    if (autoAssignedRunner) return autoAssignedRunner;
    if (randomMount) return randomMount;
    if (selectedCandidateNo !== null) {
      const fromCand = candidates.find((c) => c.horse.no === selectedCandidateNo);
      if (fromCand) return fromCand;
      const fromUnlocked = unlockedRunners.find((u) => u.horse.no === selectedCandidateNo);
      if (fromUnlocked) return fromUnlocked;
    }
    return candidates[0] ?? unlockedRunners[0] ?? activeRace.runners[0] ?? null;
  }, [activeRace, autoAssignedRunner, randomMount, selectedCandidateNo, candidates, unlockedRunners]);

  // Preview horse shown in 3D paddock (can preview locked favorites by clicking program table)
  const previewRunner = useMemo<TjkComputedRunner | null>(() => {
    if (!activeRace) return chosenMount;
    if (focusedFieldNo !== null) {
      const found = activeRace.runners.find((r) => r.horse.no === focusedFieldNo);
      if (found) return found;
    }
    return chosenMount;
  }, [activeRace, focusedFieldNo, chosenMount]);

  const handleRefreshCandidates = useCallback(() => {
    if (!activeRace || refreshesLeft <= 0) return;
    playUiSound('tab', 0.45, false);
    const nextLeft = refreshesLeft - 1;
    setRefreshesLeft(nextLeft);
    setRandomMount(null);
    setFocusedFieldNo(null);
    if (nextLeft === 0) {
      const assigned = resolveAutoAssignMount(activeRace, license, attemptSeed + 7);
      setAutoAssignedRunner(assigned);
      setSelectedCandidateNo(assigned.horse.no);
    } else {
      const nextSeed = attemptSeed + 1;
      setAttemptSeed(nextSeed);
      const nextCands = pickThreeCandidates(activeRace, license, nextSeed);
      setSelectedCandidateNo(nextCands[0]?.horse.no ?? null);
    }
  }, [activeRace, refreshesLeft, license, attemptSeed]);

  const handleRandomPick = useCallback(() => {
    if (!activeRace || autoAssignedRunner || unlockedRunners.length === 0) return;
    playUiSound('confirm', 0.45, false);
    const currentNo = randomMount?.horse.no ?? chosenMount?.horse.no;
    const pool = unlockedRunners.filter((r) => r.horse.no !== currentNo);
    const pickPool = pool.length > 0 ? pool : unlockedRunners;
    const picked = pickPool[Math.floor(Math.random() * pickPool.length)];
    if (picked) {
      setRandomMount(picked);
      setSelectedCandidateNo(picked.horse.no);
      setFocusedFieldNo(picked.horse.no);
    }
  }, [activeRace, autoAssignedRunner, unlockedRunners, randomMount, chosenMount]);

  const stepList: { id: TjkStepId; label: string; enabled: boolean }[] = [
    { id: 'hippos', label: '1. HİPODROMLAR', enabled: true },
    { id: 'races', label: '2. KOŞULAR', enabled: Boolean(program) },
    { id: 'mount', label: '3. BİNEK SEÇİMİ', enabled: Boolean(activeRace) },
  ];

  const stepNav = useCallback(
    (dir: -1 | 1) => {
      const enabled = stepList.filter((s) => s.enabled);
      if (enabled.length <= 1) return;
      const curIdx = enabled.findIndex((s) => s.id === step);
      const nextIdx = (curIdx + dir + enabled.length) % enabled.length;
      playUiSound('tab', 0.4, false);
      setStep(enabled[nextIdx].id);
    },
    [step, program, activeRace]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        stepNav(-1);
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        stepNav(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepNav]);

  const handleStart = () => {
    if (!program || !activeRace || !chosenMount) return;
    playUiSound('confirm', 0.55, false);
    onStartTjkRace({
      dateStr,
      program,
      race: activeRace,
      runner: chosenMount,
      isRandomPick: Boolean(randomMount),
    });
  };

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 flex flex-col overflow-x-hidden overflow-y-auto lg:overflow-hidden select-none p-2.5 sm:p-4 gap-2.5">
      {/* Top Clay Console Bar */}
      <header className="shrink-0 clay-card px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            aria-label="Ana Ekran"
            onClick={() => {
              playUiSound('back', 0.4, false);
              onBack();
            }}
            className="clay-btn-cream clay-press min-h-[44px] px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Home className="w-4 h-4 text-amber-600" />
            <span className="hidden sm:inline">Ana Ekran</span>
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display-turf font-black italic text-lg sm:text-2xl tracking-wide text-slate-900 leading-none truncate">
                TJK CANLI YARIŞ MODU
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold border shrink-0 whitespace-nowrap ${
                  dailySource === 'tjk_live' || program?.source === 'tjk_live'
                    ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                    : 'bg-amber-100 border-amber-300 text-amber-800'
                }`}
              >
                {dailySource === 'tjk_live' || program?.source === 'tjk_live'
                  ? '● Canlı TJK Bülteni'
                  : 'Simüle Günlük Bülten'}
              </span>
            </div>
          </div>
        </div>

        {/* Date Picker & Bulletin Reload */}
        <div className="clay-inset flex items-center gap-1 rounded-2xl p-1 shrink-0">
          <button
            type="button"
            onClick={() => handleDateChange(shiftIsoDate(dateStr, -1))}
            title="Önceki Gün"
            className="clay-btn-cream clay-press min-h-[36px] px-2.5 rounded-xl text-slate-700"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-1.5 px-1.5">
            <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0 hidden sm:inline" />
            <input
              type="date"
              value={dateStr}
              onChange={(e) => e.target.value && handleDateChange(e.target.value)}
              className="bg-transparent text-xs font-mono font-extrabold text-slate-900 focus:outline-none cursor-pointer"
              aria-label="TJK Bülten Tarihi"
            />
          </div>
          <button
            type="button"
            onClick={() => handleDateChange(shiftIsoDate(dateStr, 1))}
            title="Sonraki Gün"
            className="clay-btn-cream clay-press min-h-[36px] px-2.5 rounded-xl text-slate-700"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleDateChange(getTodayIsoDate())}
            className="clay-btn-emerald clay-press min-h-[36px] px-2.5 rounded-xl text-[10.5px] font-extrabold whitespace-nowrap"
          >
            BUGÜN
          </button>
          <button
            type="button"
            onClick={() => void loadHippos(dateStr, selectedHippoKey, selectedRaceNo)}
            title="Bülteni Yenile"
            className="clay-btn-cream clay-press min-h-[36px] px-2.5 rounded-xl text-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHippos || loadingProgram ? 'animate-spin text-emerald-600' : ''}`} />
          </button>
        </div>

        {/* Jokey Lisans Rozeti & Reyting */}
        <div className="clay-card-soft flex items-center gap-2.5 px-3 py-1.5 rounded-2xl w-full sm:w-auto shrink-0">
          <div
            className="w-9 h-9 rounded-xl border-2 border-white shadow-sm flex items-center justify-center font-mono font-black text-xs text-slate-950 shrink-0"
            style={{ backgroundColor: license.badgeColor }}
          >
            Sv.{license.level}
          </div>
          <div className="flex-1 min-w-[136px]">
            <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold">
              <span className="text-slate-900">{license.title} Lisans</span>
              <span className="font-mono text-emerald-700 tabular-nums">{tjkSave.pts} PTS</span>
            </div>
            <div className="mt-1 h-2 w-full rounded-full clay-inset overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-400 transition-all"
                style={{ width: `${Math.max(6, licenseInfo.progressPct)}%` }}
              />
            </div>
            <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono text-slate-600 tabular-nums">
              <span>{tjkSave.xp} XP · {tjkSave.wins}G</span>
              <span className="text-amber-700 font-extrabold">Reyting {save.jockeyRating ?? 500}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Clay Step Tabs (L1 / R1) */}
      <nav className="shrink-0 clay-inset px-2 py-1.5 rounded-2xl flex items-center gap-2">
        <button
          type="button"
          onClick={() => stepNav(-1)}
          className="hidden sm:flex clay-btn-cream clay-press min-h-[40px] px-2.5 rounded-xl text-[11px] font-mono font-extrabold text-slate-700 items-center gap-1 shrink-0"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>L1</span>
        </button>

        <div className="flex-1 min-w-0 grid grid-cols-3 gap-1.5">
          {stepList.map((s) => {
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={!s.enabled}
                onClick={() => {
                  if (!s.enabled) return;
                  playUiSound('tab', 0.4, false);
                  setStep(s.id);
                }}
                className={`clay-press min-h-[40px] min-w-0 px-1.5 sm:px-2 py-1.5 rounded-xl text-[10.5px] sm:text-xs font-extrabold whitespace-nowrap truncate ${
                  active
                    ? 'clay-btn-emerald'
                    : s.enabled
                      ? 'clay-btn-cream text-slate-700'
                      : 'bg-slate-200/70 text-slate-400 border border-white/60 rounded-xl cursor-not-allowed'
                }`}
              >
                <span className="sm:hidden">
                  {s.id === 'hippos'
                    ? '1. Hipodrom'
                    : s.id === 'races'
                      ? `2. Koşular`
                      : '3. Binek'}
                </span>
                <span className="hidden sm:inline">
                  {s.label}
                  {s.id === 'races' && program ? ` · ${program.city}` : ''}
                  {s.id === 'mount' && activeRace ? ` · ${activeRace.no}. Koşu` : ''}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => stepNav(1)}
          className="hidden sm:flex clay-btn-cream clay-press min-h-[40px] px-2.5 rounded-xl text-[11px] font-mono font-extrabold text-slate-700 items-center gap-1 shrink-0"
        >
          <span>R1</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </nav>

      {/* Main Content Stage */}
      <main className="flex-1 min-h-0 lg:overflow-hidden">
        {/* STEP 1: HIPPODROMES */}
        {step === 'hippos' && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:overflow-hidden">
            <div className="lg:col-span-8 clay-card p-3 sm:p-4 flex flex-col gap-2.5 min-h-[320px] lg:min-h-0 lg:overflow-hidden">
              <div className="shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-700">
                  <MapPin className="w-4 h-4" />
                  <span>{dateStr} Tarihli Türkiye Hipodrom Programları</span>
                </div>
                <span className="text-[11px] text-slate-600 font-mono font-bold">
                  {hippodromes.length} Hipodrom Aktif
                </span>
              </div>

              {loadingHippos ? (
                <div className="flex-1 clay-inset rounded-2xl flex items-center justify-center text-sm font-bold text-slate-600 py-12">
                  Günlük TJK bülteni yükleniyor...
                </div>
              ) : (
                <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 gap-2.5 lg:overflow-y-auto pr-1">
                  {hippodromes.map((h) => {
                    const isSelected = h.key === selectedHippoKey;
                    return (
                      <button
                        key={h.key}
                        type="button"
                        onClick={() => void handleSelectHippodrome(h)}
                        className={`clay-press p-4 rounded-2xl text-left flex flex-col justify-between gap-3 ${
                          isSelected
                            ? 'clay-btn-emerald'
                            : 'clay-card-soft hover:brightness-[1.02]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className={`text-[11px] font-extrabold tracking-wide flex items-center gap-1.5 ${isSelected ? 'text-emerald-950' : 'text-emerald-700'}`}>
                              {h.isNight ? (
                                <Moon className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <Sun className="w-3.5 h-3.5 text-amber-600" />
                              )}
                              <span>{h.isNight ? 'Gece Yarışı' : 'Gündüz Programı'}</span>
                            </div>
                            <h2 className="font-display-turf font-black italic text-2xl text-slate-900 mt-0.5 leading-none">
                              {h.city}
                            </h2>
                            <div className={`text-xs mt-1 font-medium ${isSelected ? 'text-emerald-950/80' : 'text-slate-600'}`}>{h.name}</div>
                          </div>

                          <div className="clay-card-soft px-2.5 py-1.5 rounded-xl text-right font-mono shrink-0">
                            <div className="text-xs font-extrabold text-slate-900">{h.raceCount} Koşu</div>
                            <div className="text-[10px] font-bold text-amber-700">İlk: {h.firstRaceTime}</div>
                          </div>
                        </div>

                        <div className={`flex items-center justify-between pt-2 border-t text-[11px] ${isSelected ? 'border-emerald-900/15' : 'border-sky-100'}`}>
                          <div className="flex items-center gap-1.5">
                            {h.surfaces.map((s) => (
                              <span
                                key={s}
                                className="px-2 py-0.5 rounded-full bg-white/85 border border-sky-200 text-slate-800 font-bold"
                              >
                                {SURFACE_LABELS[s]}
                              </span>
                            ))}
                          </div>
                          <span className={`font-extrabold flex items-center gap-1 ${isSelected ? 'text-emerald-950' : 'text-emerald-700'}`}>
                            <span>Programı Aç</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel: Jokey Lisansı Tiers & TJK Mode Guide */}
            <aside className="lg:col-span-4 clay-card p-4 flex flex-col justify-between gap-3 lg:overflow-hidden">
              <div>
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-700">
                  <Shield className="w-4 h-4" />
                  <span>Jokey Lisans Sistemi & Kurallar</span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed font-medium">
                  Gerçek günlük koşularda Arap ve İngiliz safkanların gerçek forması, kilosu, handikapı ve AGF verileri simüle edilir. Bineğin gücü lisans seviyene göre açılır.
                </p>
              </div>

              <div className="flex-1 min-h-0 flex flex-col justify-center gap-1.5 lg:overflow-y-auto">
                {JOCKEY_LICENSES.map((tier) => {
                  const active = tier.level === license.level;
                  const unlocked = license.level >= tier.level;
                  return (
                    <div
                      key={tier.level}
                      className={`px-3 py-2 rounded-2xl text-xs flex items-center justify-between gap-2 ${
                        active
                          ? 'clay-btn-emerald'
                          : unlocked
                            ? 'clay-card-soft text-slate-800'
                            : 'clay-inset text-slate-500 opacity-75'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold flex items-center gap-1.5">
                          <span
                            className="w-3 h-3 rounded-full border border-white shrink-0"
                            style={{ backgroundColor: tier.badgeColor }}
                          />
                          <span>Sv.{tier.level} {tier.title}</span>
                          {active && <span className="text-[10px] font-black text-emerald-950">(Aktif)</span>}
                        </div>
                        <div className={`text-[10.5px] truncate mt-0.5 ${active ? 'text-emerald-950/80 font-semibold' : 'text-slate-600'}`}>
                          {tier.allowedGroupsLabel}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] font-extrabold shrink-0">
                        %{tier.maxPct} Güç
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="clay-inset px-3 py-2 rounded-2xl text-[11px] font-semibold text-slate-700 flex items-center justify-between">
                <span>Her koşuda 3 aday binek yenileme hakkı</span>
                <span className="font-mono font-extrabold text-amber-700">Rastgele +%15 XP</span>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 2: RACES IN SELECTED HIPPODROME */}
        {step === 'races' && program && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:overflow-hidden">
            <div className="lg:col-span-8 clay-card p-3 sm:p-4 flex flex-col gap-2.5 min-h-[320px] lg:min-h-0 lg:overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-700 min-w-0">
                  <Flag className="w-4 h-4 shrink-0" />
                  <span className="truncate">{program.city} · {program.name} Koşu Programı</span>
                </div>
                <span className="text-[11px] font-mono font-bold text-slate-600 whitespace-nowrap shrink-0">
                  {program.races.length} Koşu · {program.dateStr}
                </span>
              </div>

              {loadingProgram ? (
                <div className="flex-1 clay-inset rounded-2xl flex items-center justify-center text-sm font-bold text-slate-600 py-12">
                  Koşu detayları ve AGF oranları yükleniyor...
                </div>
              ) : (
                <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 gap-2.5 lg:overflow-y-auto pr-1">
                  {program.races.map((r) => {
                    const isSelected = r.no === activeRace?.no;
                    const openCount = getUnlockedRunnersForRace(r, license).length;
                    return (
                      <button
                        key={r.no}
                        type="button"
                        onClick={() => {
                          playUiSound('confirm', 0.4, false);
                          setSelectedRaceNo(r.no);
                          setStep('mount');
                        }}
                        className={`clay-press p-3 rounded-2xl text-left flex flex-col justify-between gap-2 ${
                          isSelected
                            ? 'clay-btn-emerald'
                            : 'clay-card-soft hover:brightness-[1.02]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-mono">
                              <span className={`px-2 py-0.5 rounded-full font-extrabold ${isSelected ? 'bg-white text-emerald-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                {r.no}. KOŞU
                              </span>
                              <span className={`font-extrabold ${isSelected ? 'text-emerald-950' : 'text-amber-700'}`}>{r.time}</span>
                              <span className={isSelected ? 'text-emerald-950/75' : 'text-slate-600'}>· {r.breed}</span>
                            </div>
                            <h3 className="font-extrabold text-sm text-slate-900 truncate mt-1">{r.name}</h3>
                            <div className={`text-[11px] truncate font-medium ${isSelected ? 'text-emerald-950/80' : 'text-slate-600'}`}>
                              {r.groupLabel} · {r.prizeLabel}
                            </div>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <div className="text-xs font-extrabold text-slate-900">{r.distanceMeters}m</div>
                            <div className={`text-[10.5px] font-bold ${isSelected ? 'text-emerald-950' : 'text-sky-700'}`}>{SURFACE_LABELS[r.surface]}</div>
                          </div>
                        </div>

                        <div className={`flex items-center justify-between pt-1.5 border-t text-[10.5px] ${isSelected ? 'border-emerald-900/15' : 'border-sky-100'}`}>
                          <span className={isSelected ? 'text-emerald-950 font-semibold' : 'text-slate-700'}>
                            {r.runners.length} Safkan · <strong className={isSelected ? 'text-emerald-950' : 'text-emerald-700'}>{openCount} Açık Binek</strong>
                          </span>
                          {r.officialResults && r.officialResults.length > 0 ? (
                            <span className={`font-extrabold flex items-center gap-1 ${isSelected ? 'text-emerald-950' : 'text-amber-700'}`}>
                              <Trophy className="w-3.5 h-3.5" /> Resmi Sonuç
                            </span>
                          ) : (
                            <span className={`font-extrabold ${isSelected ? 'text-emerald-950' : 'text-emerald-700'}`}>Binek Seç →</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Quick Spotlight of Current Race */}
            {activeRace && (
              <aside className="lg:col-span-4 clay-card p-4 flex flex-col justify-between gap-3 lg:overflow-hidden">
                <div>
                  <div className="text-xs font-extrabold text-amber-700">
                    {activeRace.no}. Koşu Analiz Özeti
                  </div>
                  <h2 className="font-display-turf font-black italic text-2xl text-slate-900 mt-1 leading-tight">
                    {activeRace.name}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-slate-600 font-mono font-bold">
                    <span>{activeRace.distanceMeters}m</span>
                    <span>·</span>
                    <span>{SURFACE_LABELS[activeRace.surface]}</span>
                    <span>·</span>
                    <span>{activeRace.breed}</span>
                    <span>·</span>
                    <span>{activeRace.groupLabel}</span>
                  </div>
                </div>

                <div className="flex-1 min-h-0 flex flex-col gap-1.5 lg:overflow-y-auto">
                  <div className="text-[11px] font-extrabold text-slate-600">Öne Çıkan İlk 5 Safkan</div>
                  {activeRace.runners.slice(0, 5).map((r) => (
                    <div
                      key={r.horse.no}
                      className="clay-card-soft px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-6 h-6 rounded-full border-2 border-white shadow-sm font-mono text-[10.5px] font-black text-white flex items-center justify-center shrink-0"
                          style={{ backgroundColor: r.horse.silk.bodyColor }}
                        >
                          {r.horse.no}
                        </span>
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 truncate">{r.horse.name}</div>
                          <div className="text-[10.5px] text-slate-600 truncate">{r.horse.jockeyName}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono text-[10.5px] shrink-0">
                        <div className="text-emerald-700 font-extrabold">Güç {Math.round(r.power)}</div>
                        <div className="text-slate-600 font-semibold">AGF %{r.horse.agf1.toFixed(1)}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playUiSound('confirm', 0.45, false);
                    setStep('mount');
                  }}
                  className="clay-btn-emerald clay-press min-h-[48px] w-full font-display-turf font-black text-lg tracking-wide flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>BİNEK SEÇİMİNE GEÇ</span>
                  <ChevronRight className="w-5 h-5" />
                </button>
              </aside>
            )}
          </div>
        )}

        {/* STEP 3: 3-CHOICE MOUNT SELECTION + LIVE 3D PADDOCK + FULL PROGRAM */}
        {step === 'mount' && program && activeRace && chosenMount && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-3 lg:overflow-hidden">
            {/* LEFT 5 COLS: Live 3D Paddock Showcase + Full Field Table */}
            <div className="lg:col-span-5 flex flex-col gap-2.5 min-h-0 lg:overflow-hidden">
              {/* Single WebGL 3D Horse & Real Forma Preview (ZERO backdrop-filter!) */}
              <div className="relative h-[230px] sm:h-[260px] lg:h-[44%] min-h-[200px] rounded-[28px] border-2 border-white/95 shadow-xl overflow-hidden bg-[#5690dc] shrink-0">
                {previewRunner && (
                  <Showcase3DCanvas
                    mode="horse"
                    horse={previewRunner.gameHorse}
                    jockey={previewRunner.gameJockey}
                    autoRotate
                  />
                )}
                {previewRunner && (
                  <>
                    <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2">
                      <div className="px-3 py-1.5 rounded-2xl bg-[#182544] border-2 border-white/25 shadow-lg">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-mono text-[11px] font-black">
                            NO.{previewRunner.horse.no}
                          </span>
                          <span className="font-display-turf font-black italic text-base text-white leading-none">
                            {previewRunner.horse.name}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-200 mt-1">
                          {previewRunner.horse.age}y {previewRunner.horse.coat} {previewRunner.horse.breed} ·{' '}
                          <strong className="text-sky-300">{previewRunner.horse.jockeyName}</strong>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-[#182544] border-2 border-white/25 shadow-lg font-mono text-[10.5px] font-bold text-amber-300 shrink-0">
                        Start #{previewRunner.horse.startBox}
                      </span>
                    </div>

                    <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="px-2.5 py-1 rounded-full bg-[#182544] border border-white/25 shadow text-slate-100 font-semibold truncate max-w-[64%]">
                        {previewRunner.hasOfficialSilk ? 'Resmî Forma: ' : 'Oyun Forması: '}
                        {previewRunner.horse.silk.rawText || 'Klasik Eküri'}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-[#182544] border border-white/25 shadow font-mono font-bold text-emerald-300 shrink-0">
                        {previewRunner.factorCount}/14 · {previewRunner.dataProvenanceLabel === 'Resmî TJK Bülteni' ? 'Resmî TJK' : 'Model'}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Full Race Program Field List */}
              <div className="flex-1 min-h-[240px] lg:min-h-0 clay-card p-3 flex flex-col gap-2 lg:overflow-hidden">
                <div className="shrink-0 flex items-center justify-between text-[11px] px-1">
                  <span className="font-extrabold text-slate-900">
                    Koşu Listesi ({activeRace.runners.length} Safkan)
                  </span>
                  <span className="font-mono font-bold text-slate-600">
                    {activeRace.distanceMeters}m {SURFACE_LABELS[activeRace.surface]} · {activeRace.breed}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
                  {activeRace.runners.map((r) => {
                    const lock = getMountLockStatus(r, activeRace, license, unlockedNoSet);
                    const isChosen = chosenMount.horse.no === r.horse.no;
                    const isPreview = previewRunner?.horse.no === r.horse.no;
                    return (
                      <button
                        key={r.horse.no}
                        type="button"
                        onClick={() => {
                          playUiSound('nav', 0.35, false);
                          setFocusedFieldNo(r.horse.no);
                          if (
                            lock.unlocked &&
                            !autoAssignedRunner &&
                            candidates.some((c) => c.horse.no === r.horse.no)
                          ) {
                            setRandomMount(null);
                            setSelectedCandidateNo(r.horse.no);
                          }
                        }}
                        className={`clay-press w-full px-3 py-2 rounded-2xl text-left flex items-center justify-between gap-2 text-xs ${
                          isChosen
                            ? 'clay-btn-emerald'
                            : isPreview
                              ? 'clay-btn-amber'
                              : 'clay-card-soft'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-6 h-6 rounded-full font-mono text-[10px] font-black text-white flex items-center justify-center shrink-0 border-2 border-white shadow-sm"
                            style={{ backgroundColor: r.horse.silk.bodyColor }}
                          >
                            {r.horse.no}
                          </span>
                          <div className="min-w-0">
                            <div className="font-extrabold text-slate-900 truncate leading-tight flex items-center gap-1.5">
                              <span className="truncate">{r.horse.name}</span>
                              {isChosen && (
                                <Check className="w-3.5 h-3.5 text-emerald-950 shrink-0" />
                              )}
                            </div>
                            <div className={`text-[10px] truncate ${isChosen || isPreview ? 'text-slate-900/80 font-semibold' : 'text-slate-600'}`}>
                              {r.horse.jockeyName} · St.{r.horse.startBox} · {r.horse.weightKg.toFixed(0)}kg · HP {r.horse.handicap || '-'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 font-mono text-[10.5px]">
                          <span className="font-semibold text-slate-700">%{r.horse.agf1.toFixed(1)}</span>
                          <span className={`font-extrabold w-7 text-right ${isChosen ? 'text-emerald-950' : 'text-emerald-700'}`}>
                            {Math.round(r.power)}
                          </span>
                          {!lock.unlocked ? (
                            <span
                              title={lock.reason ?? 'Kilitli'}
                              className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-[9.5px] font-bold text-rose-800 flex items-center gap-0.5"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              <span>Sv.{lock.requiredLevel}</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-[9.5px] font-bold text-emerald-800">
                              Açık
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RIGHT 7 COLS: 3 Candidate Mount Cards + Refresh / Random / Launch */}
            <div className="lg:col-span-7 flex flex-col gap-2.5 min-h-0 lg:overflow-hidden">
              {/* Top Quick Race Strip + 3 Selection Counter */}
              <div className="shrink-0 clay-card px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  {program.races.map((r) => (
                    <button
                      key={r.no}
                      type="button"
                      onClick={() => {
                        playUiSound('tab', 0.35, false);
                        setSelectedRaceNo(r.no);
                      }}
                      className={`clay-press min-h-[36px] px-2.5 py-1 rounded-xl text-[11px] font-mono font-extrabold shrink-0 ${
                        r.no === activeRace.no
                          ? 'clay-btn-emerald'
                          : 'clay-btn-cream text-slate-700'
                      }`}
                    >
                      {r.no}.K
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 font-extrabold">3 Seçim Hakkı:</span>
                  <div className="flex items-center gap-1">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className={`w-3 h-3 rounded-full border border-white shadow-sm ${
                          i < refreshesLeft
                            ? 'bg-emerald-500'
                            : 'bg-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="font-mono font-extrabold text-amber-700">
                    {refreshesLeft}/3
                  </span>
                </div>
              </div>

              {autoAssignedRunner && (
                <div className="shrink-0 clay-btn-amber px-3.5 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2">
                  <span>
                    Seçim hakların doldu — Komiser kurulu tarafından binek atandı:{' '}
                    <strong>#{autoAssignedRunner.horse.no} {autoAssignedRunner.horse.name}</strong>
                  </span>
                  <Zap className="w-4 h-4 shrink-0" />
                </div>
              )}

              {/* 3 Candidate Cards */}
              <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-3 gap-2.5 lg:overflow-hidden">
                {candidates.map((cand, idx) => {
                  const isSelected = !autoAssignedRunner && !randomMount && chosenMount.horse.no === cand.horse.no;
                  const slotTitle =
                    idx === 0 ? 'Favori Adayı' : idx === 1 ? 'Orta Grup' : 'Sürpriz / Kapanışçı';
                  return (
                    <button
                      key={cand.horse.no}
                      type="button"
                      disabled={Boolean(autoAssignedRunner)}
                      onClick={() => {
                        if (autoAssignedRunner) return;
                        playUiSound('confirm', 0.4, false);
                        setRandomMount(null);
                        setSelectedCandidateNo(cand.horse.no);
                        setFocusedFieldNo(cand.horse.no);
                      }}
                      className={`clay-press p-3.5 text-left flex flex-col justify-between gap-2 min-h-0 ${
                        isSelected
                          ? 'clay-card ring-4 ring-emerald-400 border-emerald-400'
                          : autoAssignedRunner
                            ? 'clay-inset opacity-55 cursor-not-allowed'
                            : 'clay-card hover:brightness-[1.01]'
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10.5px] font-extrabold text-amber-700 tracking-wide">
                            {slotTitle}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border ${
                              cand.riskBadge === 'FAVORİ'
                                ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                : cand.riskBadge === 'DENGELİ'
                                  ? 'bg-sky-100 border-sky-300 text-sky-800'
                                  : 'bg-rose-100 border-rose-300 text-rose-800'
                            }`}
                          >
                            {cand.riskBadge}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <TjkSilkJerseySvg silk={cand.horse.silk} number={cand.horse.no} />
                          <div className="min-w-0">
                            <h3 className="font-display-turf font-black italic text-lg text-slate-900 leading-tight truncate">
                              {cand.horse.name}
                            </h3>
                            <div className="text-[10.5px] font-medium text-slate-600 truncate">
                              {cand.horse.age}y {cand.horse.coat} {cand.horse.breed}
                            </div>
                            <div className="text-[11px] font-extrabold text-sky-700 truncate">
                              {cand.horse.jockeyName}
                            </div>
                          </div>
                        </div>

                        {/* Power Bar */}
                        <div>
                          <div className="flex items-center justify-between text-[10.5px] font-mono mb-1">
                            <span className="font-semibold text-slate-600">Algoritma Gücü</span>
                            <span className="font-extrabold text-emerald-700">
                              {Math.round(cand.power)}/100 · %{(cand.pFinal * 100).toFixed(1)}
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full clay-inset overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500"
                              style={{ width: `${Math.max(8, Math.round(cand.power))}%` }}
                            />
                          </div>
                        </div>

                        {/* Official Form Details Grid */}
                        <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                          <div className="clay-inset p-1.5 rounded-xl">
                            <div className="text-slate-500 font-semibold">HP / Kilo</div>
                            <div className="text-slate-900 font-extrabold">
                              {cand.horse.handicap || '-'} / {cand.horse.weightKg.toFixed(0)}
                            </div>
                          </div>
                          <div className="clay-inset p-1.5 rounded-xl">
                            <div className="text-slate-500 font-semibold">AGF / Gan</div>
                            <div className="text-amber-700 font-extrabold">
                              %{cand.horse.agf1.toFixed(0)} / {cand.horse.ganyan.toFixed(1)}
                            </div>
                          </div>
                          <div className="clay-inset p-1.5 rounded-xl">
                            <div className="text-slate-500 font-semibold">Start / KGS</div>
                            <div className="text-slate-900 font-extrabold">
                              {cand.horse.startBox} / {cand.horse.kgs || '-'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[10px] px-0.5">
                          <span className="text-slate-600 font-semibold">
                            Son6: <strong className="font-mono text-slate-900">{cand.horse.last6 || '-'}</strong>
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              title={
                                cand.missingFactors.length > 0
                                  ? `Eksik alanlar: ${cand.missingFactors.join(', ')}`
                                  : 'Tüm 14 TJK faktörü mevcut'
                              }
                              className={`px-1.5 py-0.5 rounded-full font-mono font-bold ${
                                cand.confidenceLabel === 'Yüksek'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : cand.confidenceLabel === 'Orta'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {cand.factorCount}/14 · {cand.confidenceLabel}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-800 font-mono font-bold">
                              {STYLE_LABELS[cand.style]}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-sky-100 flex items-center justify-between gap-1.5 text-[10.5px]">
                        <span className="text-slate-600 font-medium line-clamp-2 leading-snug">
                          {cand.tacticalTip}
                        </span>
                        {isSelected && (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white font-extrabold shrink-0">
                            Seçili
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Active Mount Summary + Bottom Console Action Bar */}
              <div className="shrink-0 clay-card p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <TjkSilkJerseySvg silk={chosenMount.horse.silk} number={chosenMount.horse.no} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-slate-900 truncate">
                        #{chosenMount.horse.no} {chosenMount.horse.name}
                      </span>
                      {randomMount && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-amber-800 shrink-0">
                          <Sparkles className="w-3 h-3 inline mr-0.5" />
                          Rastgele +%15 XP
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600 truncate">
                      {chosenMount.horse.jockeyName} · {STYLE_LABELS[chosenMount.style]} · Güç {Math.round(chosenMount.power)} · Ritm Tol. +%
                      {Math.round(license.tempoToleranceBonus * 100)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={refreshesLeft <= 0}
                    onClick={handleRefreshCandidates}
                    className={`clay-press min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap ${
                      refreshesLeft > 0
                        ? 'clay-btn-cream'
                        : 'clay-inset text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-sky-600" />
                    <span>YENİLE ({refreshesLeft}/3)</span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(autoAssignedRunner)}
                    onClick={handleRandomPick}
                    className={`clay-press min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap ${
                      randomMount
                        ? 'clay-btn-amber'
                        : autoAssignedRunner
                          ? 'clay-inset text-slate-400 cursor-not-allowed'
                          : 'clay-btn-cream text-amber-800'
                    }`}
                  >
                    <Dice5 className="w-4 h-4" />
                    <span>RASTGELE AT (+%15 XP)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStart}
                    className="clay-cushion-amber min-h-[46px] px-5 py-2 font-display-turf font-black text-lg tracking-wide flex items-center gap-2 whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>BİN VE START AL</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
