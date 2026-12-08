import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Info,
  Plus,
  Shield,
  Trophy,
} from 'lucide-react';
import { HORSES, JOCKEYS } from '../data/roster';
import { playUiSound } from '../engine/AudioEngine';
import { applyUpgradesToStats } from '../engine/RaceSimulationEngine';
import { getHorseUpgrades, getUpgradeCost } from '../engine/SaveGameManager';
import { CareerSaveData, HorseUpgradeState } from '../types/game';
import { Showcase3DCanvas } from './Showcase3DCanvas';

interface SelectionStudioScreenProps {
  mode: 'horse' | 'jockey' | 'stable';
  save: CareerSaveData;
  onSelectHorse: (horseId: string) => void;
  onSelectJockey: (jockeyId: string) => void;
  onUpgradeStat: (horseId: string, stat: keyof HorseUpgradeState) => void;
  onBack: () => void;
}

const STAT_META: { key: keyof HorseUpgradeState; label: string }[] = [
  { key: 'speed', label: 'Hız' },
  { key: 'stamina', label: 'Dayanım' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'acceleration', label: 'İvme' },
  { key: 'cornering', label: 'Viraj' },
  { key: 'wetTrack', label: 'Islak' },
];

const STYLE_LABELS = {
  front_runner: 'Önde Kaçan',
  stalker: 'Takipçi',
  balanced: 'Dengeli',
  closer: 'Son Düzlükçü',
};

export const SelectionStudioScreen: React.FC<SelectionStudioScreenProps> = ({
  mode,
  save,
  onSelectHorse,
  onSelectJockey,
  onUpgradeStat,
  onBack,
}) => {
  const [horseIdx, setHorseIdx] = useState(() =>
    Math.max(0, HORSES.findIndex((h) => h.id === save.selectedHorseId))
  );
  const [jockeyIdx, setJockeyIdx] = useState(() =>
    Math.max(0, JOCKEYS.findIndex((j) => j.id === save.selectedJockeyId))
  );
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Horizontal swipe gesture tracking (stage quick-flick + bottom bar swipe)
  const stageSwipeStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const dockSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const activeHorse =
    mode === 'stable'
      ? HORSES.find((h) => h.id === save.selectedHorseId) ?? HORSES[0]
      : HORSES[horseIdx];
  const activeJockey =
    mode === 'jockey'
      ? JOCKEYS[jockeyIdx]
      : JOCKEYS.find((j) => j.id === save.selectedJockeyId) ?? JOCKEYS[0];

  const upgrades = getHorseUpgrades(save, activeHorse.id);
  const effectiveStats = applyUpgradesToStats(
    activeHorse.stats,
    upgrades,
    save.highestUnlockedStage
  );
  const careerBonus = Math.round(Math.max(0, Math.min(9, save.highestUnlockedStage - 1)) * 0.85 * 10) / 10;

  const record = save.horseRecords[activeHorse.id] ?? {
    races: 0,
    wins: 0,
    podiums: 0,
    topSpeedKmh: 0,
    lastRank: null,
    trainingCount: 0,
  };

  const stepItem = useCallback(
    (dir: -1 | 1) => {
      if (mode === 'horse') {
        playUiSound('tab', 0.4, false);
        setHorseIdx((i) => (i + dir + HORSES.length) % HORSES.length);
      } else if (mode === 'jockey') {
        playUiSound('tab', 0.4, false);
        setJockeyIdx((i) => (i + dir + JOCKEYS.length) % JOCKEYS.length);
      }
    },
    [mode]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft') stepItem(-1);
      if (e.code === 'ArrowRight') stepItem(1);
      if (e.code === 'Escape') {
        playUiSound('back', 0.4, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepItem, onBack]);

  const isSelected =
    mode === 'horse'
      ? activeHorse.id === save.selectedHorseId
      : activeJockey.id === save.selectedJockeyId;

  const totalItems = mode === 'jockey' ? JOCKEYS.length : HORSES.length;
  const activeIdx = mode === 'jockey' ? jockeyIdx : horseIdx;

  return (
    <div
      className="anim-screen-enter relative w-full h-[100dvh] overflow-hidden bg-[#5690dc] select-none"
      onPointerDown={(e) => {
        if (mode === 'stable') return;
        stageSwipeStartRef.current = { x: e.clientX, y: e.clientY, t: performance.now() };
      }}
      onPointerUp={(e) => {
        if (mode === 'stable' || !stageSwipeStartRef.current) return;
        const dx = e.clientX - stageSwipeStartRef.current.x;
        const dy = e.clientY - stageSwipeStartRef.current.y;
        const dt = performance.now() - stageSwipeStartRef.current.t;
        stageSwipeStartRef.current = null;
        if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 360) {
          stepItem(dx < 0 ? 1 : -1);
        }
      }}
    >
      <div className="absolute inset-0">
        <Showcase3DCanvas
          mode={mode}
          horse={activeHorse}
          jockey={activeJockey}
          equippedGear={save.equippedGear}
          autoRotate
        />
      </div>

      {/* Slim Floating Top Clay Header */}
      <header className="relative z-10 flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 pointer-events-none">
        <button
          onClick={() => {
            playUiSound('back', 0.4, false);
            onBack();
          }}
          className="pointer-events-auto min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 text-amber-500" />
          <span>Ana Menü</span>
        </button>

        <div className="px-4 py-1.5 clay-card rounded-full text-center min-w-0">
          <div className="text-[10px] font-extrabold tracking-wider text-amber-600 uppercase leading-none">
            {mode === 'horse'
              ? `Safkan (${horseIdx + 1}/${HORSES.length})`
              : mode === 'jockey'
                ? `Jokey (${jockeyIdx + 1}/${JOCKEYS.length})`
                : 'Ahırım'}
          </div>
          <div className="font-display-turf font-black italic text-lg sm:text-xl text-slate-900 leading-tight truncate">
            {mode === 'jockey' ? activeJockey.name : activeHorse.name}
          </div>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
          {mode !== 'stable' && (
            <button
              type="button"
              onClick={() => {
                playUiSound('nav', 0.35, false);
                setDetailsOpen((v) => !v);
              }}
              className={`min-h-[44px] px-3 py-2 clay-press text-xs font-extrabold flex items-center gap-1 whitespace-nowrap ${
                detailsOpen ? 'clay-btn-amber' : 'clay-btn-cream text-slate-800'
              }`}
              title="Detay Bilgileri Göster/Gizle"
            >
              <Info className="w-4 h-4" />
              <span className="hidden sm:inline">Bilgi</span>
              {detailsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            </button>
          )}
          <div className="min-h-[44px] px-3.5 py-2 clay-card-soft rounded-full text-xs font-mono font-black text-amber-700 tabular-nums whitespace-nowrap flex items-center">
            GP: {save.skillPoints}
          </div>
        </div>
      </header>

      {/* Soft Clay Side Chevrons */}
      {mode !== 'stable' && (
        <div className="absolute inset-x-2.5 sm:inset-x-4 top-[42%] -translate-y-1/2 flex justify-between pointer-events-none z-10">
          <button
            onClick={() => stepItem(-1)}
            className="pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 clay-btn-cream clay-press rounded-full flex items-center justify-center text-slate-800"
            aria-label="Önceki"
          >
            <ChevronLeft className="w-6 h-6 text-amber-500" />
          </button>
          <button
            onClick={() => stepItem(1)}
            className="pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 clay-btn-cream clay-press rounded-full flex items-center justify-center text-slate-800"
            aria-label="Sonraki"
          >
            <ChevronRight className="w-6 h-6 text-amber-500" />
          </button>
        </div>
      )}

      {/* Optional Compact Details Popover */}
      {detailsOpen && mode !== 'stable' && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-16 right-3 sm:right-5 z-20 w-[min(325px,90vw)] clay-card p-4 text-xs"
        >
          {mode === 'jockey' ? (
            <div className="flex flex-col gap-1.5">
              <div className="font-extrabold text-amber-600">
                {activeJockey.nickname} · {activeJockey.specialtyLabel}
              </div>
              <p className="text-slate-700 leading-snug">{activeJockey.description}</p>
              <div className="text-[11px] text-slate-500">
                Deneyim: <strong className="text-slate-900">{activeJockey.experience}</strong>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <p className="text-slate-700 leading-snug">{activeHorse.bio}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                <span>
                  Mesafe:{' '}
                  <strong className="text-slate-900 font-mono">
                    {activeHorse.preferredDistances[0]}–{activeHorse.preferredDistances[1]}m
                  </strong>
                </span>
                <span>
                  Pist:{' '}
                  <strong className="text-slate-900">
                    {activeHorse.preferredSurfaces
                      .map((s) => (s === 'turf' ? 'Çim' : s === 'dirt' ? 'Kum' : 'Sentetik'))
                      .join(', ')}
                  </strong>
                </span>
              </div>
              <div className="text-[11px] font-bold text-emerald-700">
                + {activeHorse.strengths.slice(0, 2).join(' · ')}
              </div>
              <div className="text-[11px] font-bold text-rose-600">− {activeHorse.weaknesses[0]}</div>
              <div className="flex items-center justify-between pt-1.5 border-t border-sky-200/70 text-[11px] text-slate-600 font-mono tabular-nums">
                <span>Yarış: {record.races}</span>
                <span>Galibiyet: {record.wins}</span>
                <span>Maks: {record.topSpeedKmh > 0 ? `${record.topSpeedKmh}` : '—'}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Swipeable Bottom Clay Selection Dock */}
      <div
        onPointerDown={(e) => {
          e.stopPropagation();
          dockSwipeStartRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          if (mode === 'stable' || !dockSwipeStartRef.current) return;
          const dx = e.clientX - dockSwipeStartRef.current.x;
          const dy = e.clientY - dockSwipeStartRef.current.y;
          dockSwipeStartRef.current = null;
          if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.15) {
            stepItem(dx < 0 ? 1 : -1);
          }
        }}
        className="absolute bottom-2.5 sm:bottom-4 left-1/2 -translate-x-1/2 w-[min(860px,95vw)] z-10 clay-card px-4 py-3 touch-pan-y"
      >
        {mode !== 'stable' && (
          <div className="flex items-center justify-between gap-2 pb-1.5 mb-2 border-b border-sky-200/70">
            <span className="text-[10px] text-slate-500 font-extrabold">
              ◄ Sürükleyerek değiştir ►
            </span>
            <div className="flex items-center gap-1.5">
              {Array.from({ length: totalItems }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    playUiSound('tab', 0.4, false);
                    if (mode === 'jockey') setJockeyIdx(idx);
                    else setHorseIdx(idx);
                  }}
                  className={`h-2 rounded-full transition-all ${
                    idx === activeIdx ? 'w-6 bg-amber-500' : 'w-2 bg-slate-300 hover:bg-slate-400'
                  }`}
                  aria-label={`Öğe ${idx + 1}`}
                />
              ))}
            </div>
          </div>
        )}

        {mode === 'jockey' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm shrink-0"
                  style={{ backgroundColor: activeJockey.silkPrimary }}
                />
                <h3 className="font-display-turf font-black italic text-xl text-slate-900 leading-none">
                  {activeJockey.name}
                </h3>
                <span className="text-[11px] font-extrabold text-amber-600">
                  {activeJockey.specialtyLabel}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5 text-[10px]">
                <div className="px-2 py-1.5 clay-inset rounded-xl">
                  <span className="text-slate-500 font-semibold">Enerji</span>{' '}
                  <strong className="font-mono text-emerald-700">
                    +{Math.round((1 - activeJockey.specialty.energyManagement) * 100)}%
                  </strong>
                </div>
                <div className="px-2 py-1.5 clay-inset rounded-xl">
                  <span className="text-slate-500 font-semibold">Atak</span>{' '}
                  <strong className="font-mono text-amber-700">
                    {Math.round(activeJockey.specialty.finalAttack * 100)}
                  </strong>
                </div>
                <div className="px-2 py-1.5 clay-inset rounded-xl">
                  <span className="text-slate-500 font-semibold">Start</span>{' '}
                  <strong className="font-mono text-sky-700">
                    {Math.round(activeJockey.specialty.startTiming * 100)}
                  </strong>
                </div>
                <div className="px-2 py-1.5 clay-inset rounded-xl">
                  <span className="text-slate-500 font-semibold">Uyum</span>{' '}
                  <strong className="font-mono text-emerald-700">
                    {Math.round(activeJockey.specialty.horseHarmony * 100)}
                  </strong>
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                playUiSound('confirm', 0.45, false);
                onSelectJockey(activeJockey.id);
              }}
              className={`min-h-[46px] px-5 py-2 font-display-turf font-black text-base tracking-wide flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 clay-press ${
                isSelected ? 'clay-btn-emerald' : 'clay-cushion-amber'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>{isSelected ? 'AKTİF JOKEY' : 'SEÇ'}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2 flex-wrap">
                <h3 className="font-display-turf font-black italic text-xl text-slate-900 leading-none">
                  {activeHorse.name}
                </h3>
                <span className="text-[11px] font-extrabold text-amber-600">
                  {activeHorse.morphology.breed === 'arap' ? 'Arap' : 'İngiliz'} ·{' '}
                  {STYLE_LABELS[activeHorse.style]}
                </span>
                {careerBonus > 0 && (
                  <span className="text-[10px] font-mono font-extrabold text-emerald-700">
                    +{careerBonus} Kariyer Formu
                  </span>
                )}
              </div>

              {mode === 'horse' ? (
                <button
                  onClick={() => {
                    playUiSound('confirm', 0.45, false);
                    onSelectHorse(activeHorse.id);
                  }}
                  className={`min-h-[42px] px-4 py-1.5 font-display-turf font-black text-base tracking-wide flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 clay-press ${
                    isSelected ? 'clay-btn-emerald' : 'clay-cushion-amber'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{isSelected ? 'SEÇİLİ' : 'BU SAFKANI SEÇ'}</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-extrabold">
                  <Trophy className="w-3.5 h-3.5 text-amber-500" />
                  <Shield className="w-3.5 h-3.5" />
                  <span>Ahır Geliştirme</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-x-2.5 gap-y-2">
              {STAT_META.map(({ key, label }) => {
                const val = effectiveStats[key];
                const lvl = upgrades[key];
                const cost = getUpgradeCost(lvl);
                const canBuy = mode === 'stable' && save.skillPoints >= cost && lvl < 10;
                return (
                  <div key={key} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-700 font-bold truncate">{label}</span>
                      <div className="flex items-center gap-1">
                        <span className="font-mono font-black tabular-nums text-amber-700">
                          {val}
                        </span>
                        {mode === 'stable' && (
                          <button
                            onClick={() => {
                              playUiSound('confirm', 0.45, false);
                              onUpgradeStat(activeHorse.id, key);
                            }}
                            disabled={!canBuy}
                            className={`px-1.5 py-0.5 rounded-lg text-[9px] font-black flex items-center whitespace-nowrap ${
                              canBuy
                                ? 'clay-btn-amber clay-press'
                                : 'clay-inset text-slate-400 cursor-not-allowed'
                            }`}
                            title={`Geliştir (${cost} GP)`}
                          >
                            <Plus className="w-2.5 h-2.5" />
                            {cost}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="h-2 rounded-full clay-inset overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500"
                        style={{ width: `${Math.min(100, val)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
