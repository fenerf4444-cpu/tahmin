import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  FlaskConical,
  Flag,
  Gauge,
  Keyboard,
  Lock,
  MapPin,
  Maximize2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Trash2,
  Trophy,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { playUiSound } from '../engine/AudioEngine';
import { formatTurfMargin } from './PostRaceModal';
import { formatRaceTime } from '../utils/timeFormat';
import {
  ACHIEVEMENTS,
  CAREER_STAGES,
  HIPPODROMES,
  HORSES,
  JOCKEYS,
  SCENARIOS,
  SEASON_LABELS,
  TRACK_CONDITION_LABELS,
  rollSeasonalWeather,
} from '../data/roster';
import {
  FullTestSuiteReport,
  runAutomatedTestSuite,
} from '../engine/AutomatedTestSystem';
import { renderHippodromeMenuIcon } from '../engine/HippodromeSceneBuilder';
import { evaluatePerformanceScore } from '../engine/PerformanceScoring';
import { DEFAULT_KEY_BINDINGS, getHorseUpgrades } from '../engine/SaveGameManager';
import {
  CareerSaveData,
  CareerStage,
  ColorBlindPalette,
  GameSettings,
  GraphicsQuality,
  KeyBindingConfig,
  ScenarioDef,
  SeasonType,
  SurfaceType,
  TrackConditionType,
  WeatherType,
} from '../types/game';

const SURFACE_TR: Record<SurfaceType, string> = {
  turf: 'Çim',
  dirt: 'Kum',
  synthetic: 'Sentetik',
};

const WEATHER_TR: Record<WeatherType, string> = {
  sunny: 'Güneşli',
  partly_cloudy: 'Parçalı Bulutlu',
  overcast: 'Kapalı',
  light_rain: 'Hafif Yağmur',
  heavy_rain: 'Şiddetli Yağmur',
  foggy: 'Sisli',
  windy: 'Rüzgârlı',
  sunset: 'Gün Batımı',
  night: 'Gece',
};

type CalendarFilter = 'all' | 'grup' | 'acik' | 'enternasyonal';

function getCategoryMeta(stage: CareerStage): {
  label: string;
  code: string;
  badgeCls: string;
  pinColor: string;
} {
  const cat = stage.raceCategory ?? 'acik';
  const code = stage.categoryCode ?? 'A3';
  if (cat === 'enternasyonal') {
    return {
      label: 'Enternasyonal',
      code,
      badgeCls: 'bg-rose-100 border-rose-300 text-rose-800',
      pinColor: '#f43f5e',
    };
  }
  if (cat === 'grup_1') {
    return {
      label: 'Grup 1',
      code,
      badgeCls: 'bg-amber-100 border-amber-300 text-amber-800',
      pinColor: '#f59e0b',
    };
  }
  if (cat === 'grup_2') {
    return {
      label: 'Grup 2',
      code,
      badgeCls: 'bg-amber-100 border-amber-300 text-amber-800',
      pinColor: '#fbbf24',
    };
  }
  if (cat === 'grup_3') {
    return {
      label: 'Grup 3',
      code,
      badgeCls: 'bg-emerald-100 border-emerald-300 text-emerald-800',
      pinColor: '#34d399',
    };
  }
  return {
    label: 'Açık Koşu',
    code,
    badgeCls: 'bg-sky-100 border-sky-300 text-sky-800',
    pinColor: '#38bdf8',
  };
}

function projectTurkeyCoords(lat: number, lon: number): { x: number; y: number } {
  const x = 32 + ((lon - 25.6) / (44.9 - 25.6)) * 736;
  const y = 328 - ((lat - 35.8) / (42.3 - 35.8)) * 288;
  return { x, y };
}

function isEditableTarget(target: EventTarget | null): boolean {
  const tag = (target as HTMLElement | null)?.tagName;
  return tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA';
}

// 1. 12-Stage Turkey Championship Map & Calendar (Zero-Scroll Console View)
export const CalendarScreen: React.FC<{
  save: CareerSaveData;
  onStartStage: (stage: CareerStage) => void;
  onBack: () => void;
}> = ({ save, onStartStage, onBack }) => {
  const activeHorse = HORSES.find((h) => h.id === save.selectedHorseId) ?? HORSES[0];
  const horseUpgrades = getHorseUpgrades(save, activeHorse.id);
  const [filter, setFilter] = useState<CalendarFilter>('all');
  const [page, setPage] = useState(0);
  const [selectedLevel, setSelectedLevel] = useState<number>(() =>
    Math.min(CAREER_STAGES.length, Math.max(1, save.highestUnlockedStage))
  );

  const stagePinPositions = CAREER_STAGES.map((stage) => {
    const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
    const lat = hippo.coords?.lat ?? 39.9;
    const lon = hippo.coords?.lon ?? 32.8;
    const base = projectTurkeyCoords(lat, lon);
    let dx = 0;
    let dy = 0;
    if (stage.level === 1) {
      dx = -11;
      dy = 4;
    } else if (stage.level === 11) {
      dx = 7;
      dy = 12;
    } else if (stage.level === 12) {
      dx = 15;
      dy = -8;
    }
    return {
      stage,
      hippo,
      x: base.x + dx,
      y: base.y + dy,
    };
  });

  const filteredStages = CAREER_STAGES.filter((s) => {
    if (filter === 'all') return true;
    if (filter === 'grup') {
      return s.raceCategory === 'grup_1' || s.raceCategory === 'grup_2' || s.raceCategory === 'grup_3';
    }
    return s.raceCategory === filter;
  });

  const STAGES_PER_PAGE = 6;
  const totalPages = Math.max(1, Math.ceil(filteredStages.length / STAGES_PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedStages = filteredStages.slice(
    safePage * STAGES_PER_PAGE,
    safePage * STAGES_PER_PAGE + STAGES_PER_PAGE
  );

  const selectedEntry =
    stagePinPositions.find((p) => p.stage.level === selectedLevel) ?? stagePinPositions[0];
  const selectedStage = selectedEntry.stage;
  const selectedHippo = selectedEntry.hippo;
  const selectedUnlocked = selectedStage.level <= save.highestUnlockedStage;
  const selectedCleared = save.clearedStages[selectedStage.level];
  const selectedCat = getCategoryMeta(selectedStage);

  const routePoints = stagePinPositions.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-4 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-7xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
                {CAREER_STAGES.length} ETAP TÜRKİYE ŞAMPİYONLUK HARİTASI
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">
                Açık, Grup ve Enternasyonal Koşular · İlk 2 sıra sonraki etabı açar · Safkan:{' '}
                <strong className="text-amber-700">{activeHorse.name}</strong>
              </p>
            </div>
          </div>
          <div className="clay-btn-amber px-3 py-1.5 rounded-xl font-mono text-xs font-extrabold tabular-nums">
            Açık Etap: {save.highestUnlockedStage}/{CAREER_STAGES.length}
          </div>
        </header>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:overflow-hidden">
          {/* Left: Interactive Turkey Map & Quick Launch */}
          <section className="lg:col-span-6 clay-card p-3 sm:p-3.5 flex flex-col gap-2.5 min-h-[360px] lg:min-h-0 lg:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Türkiye Hipodrom Turu</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] font-bold text-slate-600">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" /> Açık
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> G3
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> G1-2
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> INT
                </span>
              </div>
            </div>

            <div className="relative flex-1 min-h-[210px] lg:min-h-0 clay-inset-dark rounded-2xl overflow-hidden flex items-center justify-center">
              <svg viewBox="0 0 800 345" className="w-full h-full max-h-full block select-none">
                <defs>
                  <linearGradient id="trLandGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#122132" />
                    <stop offset="60%" stopColor="#17283b" />
                    <stop offset="100%" stopColor="#1c2738" />
                  </linearGradient>
                  <radialGradient id="trSeaGlow" cx="50%" cy="50%" r="70%">
                    <stop offset="0%" stopColor="#091524" />
                    <stop offset="100%" stopColor="#04080f" />
                  </radialGradient>
                </defs>

                <rect x="0" y="0" width="800" height="345" fill="url(#trSeaGlow)" />
                {[120, 240, 360, 480, 600, 720].map((gx) => (
                  <line key={gx} x1={gx} y1={0} x2={gx} y2={345} stroke="#162233" strokeWidth="0.7" />
                ))}
                {[70, 140, 210, 280].map((gy) => (
                  <line key={gy} x1={0} y1={gy} x2={800} y2={gy} stroke="#162233" strokeWidth="0.7" />
                ))}

                <text x="360" y="28" fill="#334155" fontSize="11" fontWeight="700" letterSpacing="6" textAnchor="middle">
                  KARADENİZ
                </text>
                <text x="34" y="248" fill="#334155" fontSize="10" fontWeight="700" letterSpacing="3" transform="rotate(-82 34 248)">
                  EGE
                </text>
                <text x="240" y="330" fill="#334155" fontSize="11" fontWeight="700" letterSpacing="6" textAnchor="middle">
                  AKDENİZ
                </text>

                <polygon
                  points="46,120 68,60 124,47 166,81 162,92 128,108 88,116 55,130"
                  fill="url(#trLandGrad)"
                  stroke="#3b5370"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <polygon
                  points="170,94 220,90 278,86 335,66 396,45 441,78 495,86 555,78 636,72 688,68 725,92 747,158 738,208 755,258 708,274 665,267 605,274 543,287 471,288 446,304 434,323 416,308 398,292 355,296 308,318 268,296 227,279 185,298 134,302 101,287 72,272 74,234 59,214 68,184 50,161 68,136 105,124 148,118 175,104"
                  fill="url(#trLandGrad)"
                  stroke="#3b5370"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
                <polygon points="104,112 136,102 162,94 176,104 152,118 118,120" fill="#071220" stroke="#2c4159" strokeWidth="1" />
                <ellipse cx="329" cy="192" rx="14" ry="11" fill="#081626" stroke="#2c4159" strokeWidth="0.9" />
                <ellipse cx="692" cy="199" rx="22" ry="12" fill="#081626" stroke="#2c4159" strokeWidth="0.9" />

                <polyline
                  points={routePoints}
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity="0.45"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                />

                {stagePinPositions.map(({ stage, hippo, x, y }) => {
                  const unlocked = stage.level <= save.highestUnlockedStage;
                  const cleared = save.clearedStages[stage.level];
                  const isSelected = stage.level === selectedLevel;
                  const cat = getCategoryMeta(stage);
                  const dimmedByFilter =
                    filter !== 'all' &&
                    !(filter === 'grup'
                      ? stage.raceCategory === 'grup_1' || stage.raceCategory === 'grup_2' || stage.raceCategory === 'grup_3'
                      : stage.raceCategory === filter);

                  return (
                    <g
                      key={stage.level}
                      onClick={() => {
                        playUiSound('nav', 0.35, false);
                        setSelectedLevel(stage.level);
                      }}
                      className="cursor-pointer"
                      style={{ opacity: dimmedByFilter ? 0.3 : 1 }}
                    >
                      {isSelected && (
                        <circle
                          cx={x}
                          cy={y}
                          r="16"
                          fill="none"
                          stroke="#fbbf24"
                          strokeWidth="2"
                          strokeDasharray="3 2"
                        />
                      )}
                      <circle
                        cx={x}
                        cy={y}
                        r={isSelected ? 10.5 : 8.5}
                        fill={unlocked ? cat.pinColor : '#334155'}
                        stroke={isSelected ? '#ffffff' : cleared?.trophyWon ? '#fef08a' : '#0f172a'}
                        strokeWidth={isSelected ? 2.4 : 1.5}
                      />
                      <text
                        x={x}
                        y={y + 3.5}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="900"
                        fill={unlocked ? '#090d16' : '#94a3b8'}
                      >
                        {stage.level}
                      </text>
                      <text
                        x={x}
                        y={stage.level === 12 ? y - 14 : y + 19}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight={isSelected ? '800' : '600'}
                        fill={isSelected ? '#fde68a' : '#cbd5e1'}
                      >
                        {hippo.city.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="shrink-0 clay-card-soft p-2.5 flex items-center justify-between gap-2.5">
              <div className="w-24 h-16 rounded-2xl overflow-hidden border-2 border-white shadow-sm bg-[#09111d] shrink-0">
                <img
                  src={renderHippodromeMenuIcon(selectedHippo, {
                    surface: selectedStage.surface,
                    width: 192,
                    height: 128,
                  })}
                  alt={`${selectedHippo.name} 3D pist önizleme`}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-mono font-extrabold text-amber-700">
                    ETAP {selectedStage.level}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${selectedCat.badgeCls}`}>
                    {selectedCat.code}
                  </span>
                  <span className="text-slate-700 font-bold truncate">
                    {selectedHippo.name} · {selectedStage.distanceMeters}m · {SURFACE_TR[selectedStage.surface]}
                  </span>
                </div>
                <div className="font-display-turf font-black italic text-lg text-slate-900 mt-0.5 leading-tight truncate">
                  {selectedStage.raceName}
                </div>
                <p className="text-[11px] font-medium text-slate-600 truncate">{selectedStage.description}</p>
              </div>
              <button
                disabled={!selectedUnlocked}
                onClick={() => {
                  playUiSound('confirm', 0.45, false);
                  onStartStage(selectedStage);
                }}
                className={`min-h-[44px] px-4 py-2 text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  selectedUnlocked
                    ? 'clay-btn-amber clay-press'
                    : 'clay-inset text-slate-400 cursor-not-allowed'
                }`}
              >
                {selectedUnlocked ? (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Etaba Gir</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Kilitli</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Right: Paged Stage Selector */}
          <section className="lg:col-span-6 clay-card p-3 sm:p-3.5 flex flex-col gap-2.5 min-h-[420px] lg:min-h-0 lg:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b-2 border-sky-100 pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Tümü (${CAREER_STAGES.length})` },
                    { id: 'acik', label: 'Açık (A2-A3)' },
                    { id: 'grup', label: 'Grup (G1-G3)' },
                    { id: 'enternasyonal', label: 'INT' },
                  ] as { id: CalendarFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      playUiSound('tab', 0.4, false);
                      setFilter(f.id);
                      setPage(0);
                    }}
                    className={`clay-press min-h-[36px] px-3 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap ${
                      filter === f.id
                        ? 'clay-btn-amber'
                        : 'clay-btn-cream text-slate-700'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono">
                  <button
                    type="button"
                    disabled={safePage === 0}
                    onClick={() => {
                      playUiSound('tab', 0.4, false);
                      setPage((p) => Math.max(0, p - 1));
                    }}
                    className="clay-btn-cream clay-press w-9 h-9 rounded-xl disabled:opacity-40 flex items-center justify-center text-slate-700"
                    aria-label="Önceki sayfa"
                  >
                    <ChevronLeft className="w-4 h-4 text-amber-600" />
                  </button>
                  <span className="px-1.5 font-bold text-slate-700 tabular-nums">
                    {safePage + 1}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages - 1}
                    onClick={() => {
                      playUiSound('tab', 0.4, false);
                      setPage((p) => Math.min(totalPages - 1, p + 1));
                    }}
                    className="clay-btn-cream clay-press w-9 h-9 rounded-xl disabled:opacity-40 flex items-center justify-center text-slate-700"
                    aria-label="Sonraki sayfa"
                  >
                    <ChevronRight className="w-4 h-4 text-amber-600" />
                  </button>
                </div>
              )}
            </div>

            <div
              key={`${filter}-${safePage}`}
              className="anim-tab-panel flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-rows-3 gap-2.5 lg:overflow-hidden"
            >
              {pagedStages.map((stage) => {
                const unlocked = stage.level <= save.highestUnlockedStage;
                const cleared = save.clearedStages[stage.level];
                const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
                const cat = getCategoryMeta(stage);
                const perf = evaluatePerformanceScore({
                  horse: activeHorse,
                  upgrades: horseUpgrades,
                  hippodrome: hippo,
                  surface: stage.surface,
                  distanceMeters: stage.distanceMeters,
                  weather: stage.weather,
                  aiDifficulty: stage.aiDifficulty,
                  stageLevel: stage.level,
                  careerTier: save.highestUnlockedStage,
                });

                const verdictCls =
                  perf.verdict === 'favori'
                    ? 'text-emerald-700'
                    : perf.verdict === 'rekabetci'
                      ? 'text-amber-700'
                      : 'text-rose-700';

                return (
                  <div
                    key={stage.level}
                    onClick={() => {
                      playUiSound('nav', 0.35, false);
                      setSelectedLevel(stage.level);
                    }}
                    className={`p-3 rounded-2xl flex flex-col justify-between gap-1.5 cursor-pointer transition-all min-h-0 ${
                      selectedLevel === stage.level
                        ? 'clay-card-soft ring-3 ring-amber-400'
                        : unlocked
                          ? 'clay-card-soft hover:brightness-[1.02]'
                          : 'clay-inset opacity-65'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <span className="font-mono font-extrabold text-amber-700">
                            E{stage.level}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded-full border text-[9px] font-extrabold ${cat.badgeCls}`}>
                            {cat.code}
                          </span>
                          <span className="text-slate-600 font-semibold truncate">
                            {hippo.city} · {stage.distanceMeters}m
                          </span>
                        </div>
                        <h3 className="font-display-turf font-black italic text-base text-slate-900 mt-0.5 leading-tight truncate">
                          {stage.raceName}
                        </h3>
                      </div>

                      {cleared?.trophyWon ? (
                        <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : !unlocked ? (
                        <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between text-[10px] gap-2">
                      <span className="text-slate-700 font-semibold flex items-center gap-1">
                        <Gauge className="w-3 h-3 text-amber-600" />
                        Güç <strong className="font-mono text-slate-900">{perf.overallScore}</strong>
                      </span>
                      <span className={`font-extrabold ${verdictCls}`}>{perf.verdictLabel}</span>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-sky-100 gap-2">
                      <span className="text-[10px] font-medium text-slate-600 truncate">
                        {SURFACE_TR[stage.surface]} · {WEATHER_TR[stage.weather]}
                      </span>
                      <button
                        disabled={!unlocked}
                        onClick={(e) => {
                          e.stopPropagation();
                          playUiSound('confirm', 0.45, false);
                          onStartStage(stage);
                        }}
                        className={`min-h-[34px] px-3 py-1 rounded-xl text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          unlocked
                            ? 'clay-btn-amber clay-press'
                            : 'clay-inset text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Gir</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

// 2. Trophies, Achievements & Scenarios (Zero-Scroll PlayStation Tabs + Paging)
export const TrophiesAndScenariosScreen: React.FC<{
  save: CareerSaveData;
  initialTab: 'trophies' | 'scenarios';
  onStartScenario: (sc: ScenarioDef) => void;
  onBack: () => void;
}> = ({ save, initialTab, onStartScenario, onBack }) => {
  const [tab, setTab] = useState<'trophies' | 'achievements' | 'scenarios'>(initialTab);
  const [page, setPage] = useState(0);
  const wonStages = CAREER_STAGES.filter((s) => save.clearedStages[s.level]?.trophyWon);

  const switchTab = (next: 'trophies' | 'achievements' | 'scenarios') => {
    setTab(next);
    setPage(0);
    playUiSound('tab', 0.4, false);
  };

  useEffect(() => {
    const order: ('trophies' | 'achievements' | 'scenarios')[] = [
      'trophies',
      'achievements',
      'scenarios',
    ];
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + order.length - 1) % order.length];
          if (next !== cur) playUiSound('tab', 0.4, false);
          return next;
        });
        setPage(0);
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + 1) % order.length];
          if (next !== cur) playUiSound('tab', 0.4, false);
          return next;
        });
        setPage(0);
      } else if (e.code === 'Escape') {
        playUiSound('back', 0.4, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const perPage = tab === 'trophies' ? 8 : tab === 'achievements' ? 6 : 4;
  const totalItems =
    tab === 'trophies'
      ? wonStages.length
      : tab === 'achievements'
        ? ACHIEVEMENTS.length
        : SCENARIOS.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  const safePage = Math.min(page, totalPages - 1);

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
                KUPALAR, BAŞARIMLAR & SENARYOLAR
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">
                L1 / R1 veya Q / E ile sekmeler arasında gez
              </p>
            </div>
          </div>

          <div className="clay-inset p-1 rounded-2xl flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() =>
                switchTab(
                  tab === 'trophies'
                    ? 'scenarios'
                    : tab === 'achievements'
                      ? 'trophies'
                      : 'achievements'
                )
              }
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              L1 · Q
            </button>
            {(
              [
                { id: 'trophies', label: `Kupalar (${wonStages.length}/${CAREER_STAGES.length})` },
                { id: 'achievements', label: `Başarımlar (${save.unlockedAchievements.length}/${ACHIEVEMENTS.length})` },
                { id: 'scenarios', label: `Senaryolar (${SCENARIOS.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`clay-press min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'clay-btn-amber'
                    : 'clay-btn-cream text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                switchTab(
                  tab === 'trophies'
                    ? 'achievements'
                    : tab === 'achievements'
                      ? 'scenarios'
                      : 'trophies'
                )
              }
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              E · R1
            </button>
          </div>
        </header>

        <div
          key={`${tab}-${safePage}`}
          className="anim-tab-panel flex-1 min-h-0 flex flex-col lg:overflow-hidden"
        >
          {tab === 'trophies' && (
            wonStages.length === 0 ? (
              <div className="flex-1 min-h-[260px] clay-card flex flex-col items-center justify-center gap-2.5 text-center p-6">
                <div className="w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center shadow-inner">
                  <Trophy className="w-8 h-8 text-amber-600" />
                </div>
                <div className="text-base font-extrabold text-slate-900">Henüz Kupa Kazanılmadı</div>
                <p className="text-xs font-medium text-slate-600 max-w-md">
                  Kariyer yarışlarında 1. sırayı alarak şampiyonluk kupalarını müzene ekle!
                </p>
              </div>
            ) : (
              <div className="flex-1 min-h-0 grid grid-cols-2 sm:grid-cols-4 lg:grid-rows-2 gap-3 lg:overflow-hidden">
                {wonStages
                  .slice(safePage * perPage, safePage * perPage + perPage)
                  .map((s) => (
                    <div
                      key={s.level}
                      className="clay-card p-4 flex flex-col items-center justify-center text-center gap-2 border-amber-300"
                    >
                      <div className="w-12 h-12 rounded-2xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center">
                        <Trophy className="w-7 h-7 text-amber-600" />
                      </div>
                      <div className="text-xs font-extrabold text-slate-900 leading-snug">{s.trophyName}</div>
                      <div className="text-[11px] font-semibold text-amber-700 truncate max-w-full">{s.raceName}</div>
                    </div>
                  ))}
              </div>
            )
          )}

          {tab === 'achievements' && (
            <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-rows-3 gap-3 lg:overflow-hidden">
              {ACHIEVEMENTS.slice(safePage * perPage, safePage * perPage + perPage).map((a) => {
                const unlocked = save.unlockedAchievements.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className={`p-4 flex items-center gap-3 ${
                      unlocked
                        ? 'clay-card ring-2 ring-emerald-300'
                        : 'clay-card-soft opacity-65'
                    }`}
                  >
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${unlocked ? 'bg-emerald-100 border border-emerald-300' : 'bg-slate-200'}`}>
                      <Award
                        className={`w-6 h-6 ${
                          unlocked ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900 truncate">{a.title}</div>
                      <div className="text-xs font-medium text-slate-600 line-clamp-2">{a.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'scenarios' && (
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 lg:grid-rows-2 gap-3.5 lg:overflow-hidden">
              {SCENARIOS.slice(safePage * perPage, safePage * perPage + perPage).map((sc) => {
                const done = save.completedScenarios.includes(sc.id);
                const hippo = HIPPODROMES.find((h) => h.id === sc.hippodromeId);
                return (
                  <div
                    key={sc.id}
                    className="clay-card p-4 flex flex-col justify-between gap-2 min-h-0"
                  >
                    <div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-extrabold text-amber-700">
                          {hippo?.name} · {sc.distanceMeters}m · {SURFACE_TR[sc.surface]}
                        </span>
                        {done && (
                          <span className="font-extrabold text-emerald-700 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Tamamlandı
                          </span>
                        )}
                      </div>
                      <h3 className="font-display-turf font-black italic text-xl text-slate-900 mt-1 leading-tight">
                        {sc.title}
                      </h3>
                      <p className="text-xs font-medium text-slate-600 mt-1 line-clamp-2">{sc.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2.5 border-t border-sky-100 gap-2">
                      <span className="text-xs font-extrabold text-sky-700 truncate">
                        Hedef: {sc.goalSummary} (+{sc.rewardXp} XP)
                      </span>
                      <button
                        onClick={() => {
                          playUiSound('confirm', 0.45, false);
                          onStartScenario(sc);
                        }}
                        className="clay-btn-amber clay-press min-h-[42px] px-4 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0"
                      >
                        Senaryoyu Oyna
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="shrink-0 clay-card px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="text-[11px] font-bold text-slate-600">
            {tab === 'trophies'
              ? `${wonStages.length} kupa müzede sergileniyor`
              : tab === 'achievements'
                ? `${save.unlockedAchievements.length}/${ACHIEVEMENTS.length} başarım açıldı`
                : `${save.completedScenarios.length}/${SCENARIOS.length} senaryo tamamlandı`}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2 font-mono">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.max(0, p - 1));
                }}
                className="clay-btn-cream clay-press min-h-[38px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <ChevronLeft className="w-4 h-4 text-amber-600" />
                <span>Önceki</span>
              </button>
              <span className="text-slate-700 font-bold tabular-nums">
                Sayfa {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.min(totalPages - 1, p + 1));
                }}
                className="clay-btn-cream clay-press min-h-[38px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <span>Sonraki</span>
                <ChevronRight className="w-4 h-4 text-amber-600" />
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};

// 3. History, Track Records & Statistics (Claymorphism 3-Tab View)
export const HistoryAndRecordsScreen: React.FC<{
  save: CareerSaveData;
  initialTab: 'history' | 'records' | 'stats';
  onPlaySavedReplay?: (replayId: string) => void;
  onToggleFavoriteHistory?: (id: string) => void;
  onDeleteHistory?: (id: string) => void;
  onBack: () => void;
}> = ({ save, initialTab, onPlaySavedReplay, onToggleFavoriteHistory, onDeleteHistory, onBack }) => {
  const [tab, setTab] = useState(initialTab);
  const [page, setPage] = useState(0);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const totalRaces = save.raceHistory.length;
  const totalWins = save.raceHistory.filter((r) => r.rank === 1).length;
  const podiums = save.raceHistory.filter((r) => r.rank <= 3).length;
  const avgRhythm =
    totalRaces > 0
      ? Math.round(save.raceHistory.reduce((s, r) => s + r.perfectRhythmRate, 0) / totalRaces)
      : 0;
  const topSpeed = save.raceHistory.reduce((m, r) => Math.max(m, r.maxSpeedKmh), 0);
  const favoriteCount = save.raceHistory.filter((r) => r.isFavorite).length;
  const visibleHistory = onlyFavorites
    ? save.raceHistory.filter((r) => r.isFavorite)
    : save.raceHistory;
  const recordEntries = Object.values(save.trackRecords);

  const switchTab = (next: 'history' | 'records' | 'stats') => {
    setTab(next);
    setPage(0);
    playUiSound('tab', 0.4, false);
  };

  useEffect(() => {
    const order: ('history' | 'records' | 'stats')[] = ['history', 'records', 'stats'];
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + order.length - 1) % order.length];
          if (next !== cur) playUiSound('tab', 0.4, false);
          return next;
        });
        setPage(0);
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + 1) % order.length];
          if (next !== cur) playUiSound('tab', 0.4, false);
          return next;
        });
        setPage(0);
      } else if (e.code === 'Escape') {
        playUiSound('back', 0.4, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const ITEMS_PER_PAGE = 6;
  const totalPages =
    tab === 'history'
      ? Math.max(1, Math.ceil(visibleHistory.length / ITEMS_PER_PAGE))
      : tab === 'records'
        ? Math.max(1, Math.ceil(recordEntries.length / ITEMS_PER_PAGE))
        : 1;
  const safePage = Math.min(page, totalPages - 1);
  const pagedHistory = visibleHistory.slice(
    safePage * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE + ITEMS_PER_PAGE
  );
  const pagedRecords = recordEntries.slice(
    safePage * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE + ITEMS_PER_PAGE
  );

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
                KARİYER VERİLERİ & REKORLAR
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">
                L1 / R1 veya Q / E ile sekme değiştir
              </p>
            </div>
          </div>

          <div className="clay-inset p-1 rounded-2xl flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() =>
                switchTab(
                  tab === 'history' ? 'stats' : tab === 'records' ? 'history' : 'records'
                )
              }
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              L1 · Q
            </button>
            {(['history', 'records', 'stats'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => switchTab(t)}
                className={`clay-press min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 ${
                  tab === t
                    ? 'clay-btn-amber'
                    : 'clay-btn-cream text-slate-700'
                }`}
              >
                {t === 'history'
                  ? 'Yarış Geçmişi'
                  : t === 'records'
                    ? 'Pist Rekorları'
                    : 'İstatistikler'}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                switchTab(
                  tab === 'history' ? 'records' : tab === 'records' ? 'stats' : 'history'
                )
              }
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              E · R1
            </button>
          </div>
        </header>

        <div
          key={`${tab}-${safePage}`}
          className="anim-tab-panel flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden"
        >
          {tab === 'stats' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="clay-card p-4">
                  <div className="text-xs font-bold text-slate-500">Toplam Yarış</div>
                  <div className="font-mono text-2xl font-black tabular-nums text-slate-900 mt-1">
                    {totalRaces}
                  </div>
                </div>
                <div className="clay-card p-4">
                  <div className="text-xs font-bold text-slate-500">Galibiyet Oranı</div>
                  <div className="font-mono text-2xl font-black tabular-nums text-amber-600 mt-1">
                    {totalRaces > 0 ? Math.round((totalWins / totalRaces) * 100) : 0}%
                  </div>
                </div>
                <div className="clay-card p-4">
                  <div className="text-xs font-bold text-slate-500">Ort. Mükemmel Ritim</div>
                  <div className="font-mono text-2xl font-black tabular-nums text-emerald-600 mt-1">
                    %{avgRhythm}
                  </div>
                </div>
                <div className="clay-card p-4">
                  <div className="text-xs font-bold text-slate-500">Kariyer Maks Hız</div>
                  <div className="font-mono text-2xl font-black tabular-nums text-sky-600 mt-1">
                    {topSpeed > 0 ? `${topSpeed} km/sa` : '—'}
                  </div>
                </div>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="clay-card p-4 flex flex-col justify-between gap-2">
                  <div className="text-xs font-extrabold text-amber-700 uppercase tracking-wider">Podyum Başarısı</div>
                  <div className="font-mono text-3xl font-black text-slate-900 tabular-nums">
                    {podiums} <span className="text-sm font-semibold text-slate-500">/ {totalRaces} Koşu</span>
                  </div>
                  <div className="text-xs font-medium text-slate-600">
                    İlk 3 derece oranı: %{totalRaces > 0 ? Math.round((podiums / totalRaces) * 100) : 0}
                  </div>
                </div>
                <div className="clay-card p-4 flex flex-col justify-between gap-2">
                  <div className="text-xs font-extrabold text-emerald-700 uppercase tracking-wider">Kariyer Seviyesi</div>
                  <div className="font-mono text-3xl font-black text-slate-900 tabular-nums">
                    {save.highestUnlockedStage} <span className="text-sm font-semibold text-slate-500">/ {CAREER_STAGES.length} Etap</span>
                  </div>
                  <div className="text-xs font-medium text-slate-600">
                    Toplam GP: {save.skillPoints} · Jeton: {save.tokens}
                  </div>
                </div>
                <div className="clay-card p-4 flex flex-col justify-between gap-2">
                  <div className="text-xs font-extrabold text-sky-700 uppercase tracking-wider">Arşiv & Rekor</div>
                  <div className="font-mono text-3xl font-black text-slate-900 tabular-nums">
                    {recordEntries.length} <span className="text-sm font-semibold text-slate-500">Pist Rekoru</span>
                  </div>
                  <div className="text-xs font-medium text-slate-600">
                    {save.photoFinishArchive.length} Fotofiniş karesi · {favoriteCount} Favori yarış
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'records' && (
            recordEntries.length === 0 ? (
              <div className="flex-1 min-h-[240px] clay-card flex items-center justify-center p-6 text-sm font-bold text-slate-600 text-center">
                Henüz pist rekoru kırılmadı. Yarış kazanarak resmi pist rekorlarını kaydet!
              </div>
            ) : (
              <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 lg:grid-rows-3 gap-3 lg:overflow-hidden">
                {pagedRecords.map((rec) => (
                  <div
                    key={rec.key}
                    className="clay-card p-4 flex justify-between items-center gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-display-turf font-black italic text-lg text-slate-900 truncate">
                        {rec.raceName}
                      </div>
                      <div className="text-xs font-medium text-slate-600 truncate">
                        {rec.distanceMeters}m · {SURFACE_TR[rec.surface]} · {rec.horseName} /{' '}
                        {rec.jockeyName}
                      </div>
                    </div>
                    <div className="clay-btn-amber px-3 py-1.5 rounded-xl font-mono text-base font-black tabular-nums shrink-0">
                      {formatRaceTime(rec.bestTimeSec, 3)}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'history' && (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 lg:overflow-hidden">
              {save.raceHistory.length > 0 && (
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playUiSound('tab', 0.4, false);
                        setOnlyFavorites(false);
                        setPage(0);
                      }}
                      className={`clay-press min-h-[38px] px-3.5 py-1 rounded-xl text-xs font-extrabold ${
                        !onlyFavorites
                          ? 'clay-btn-amber'
                          : 'clay-btn-cream text-slate-700'
                      }`}
                    >
                      Tümü ({save.raceHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playUiSound('tab', 0.4, false);
                        setOnlyFavorites(true);
                        setPage(0);
                      }}
                      className={`clay-press min-h-[38px] px-3.5 py-1 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
                        onlyFavorites
                          ? 'clay-btn-amber'
                          : 'clay-btn-cream text-slate-700'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-950' : 'text-amber-600'}`} />
                      <span>Favoriler ({favoriteCount})</span>
                    </button>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">
                    Kaydedilen 10sn tekrarlar çevrimdışı IndexedDB belleğinde saklanır.
                  </span>
                </div>
              )}

              {visibleHistory.length === 0 ? (
                <div className="flex-1 min-h-[240px] clay-card flex items-center justify-center p-6 text-sm font-bold text-slate-600 text-center">
                  {onlyFavorites
                    ? 'Henüz favori olarak işaretlenmiş yarış yok.'
                    : 'Henüz tamamlanan yarış bulunmuyor.'}
                </div>
              ) : (
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-3 gap-2.5 lg:overflow-hidden">
                  {pagedHistory.map((h) => (
                    <div
                      key={h.id}
                      className="clay-card p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl font-mono font-black flex items-center justify-center shrink-0 ${
                            h.rank === 1
                              ? 'clay-btn-amber'
                              : 'clay-inset text-slate-800'
                          }`}
                        >
                          {h.rank}.
                        </span>
                        <div className="min-w-0">
                          <div className="font-extrabold text-slate-900 flex items-center gap-1.5 truncate">
                            <span className="truncate">{h.raceName}</span>
                            {h.mode === 'tjk_live' && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 font-mono text-[9.5px] font-extrabold text-emerald-800 shrink-0">
                                TJK
                              </span>
                            )}
                            {h.isFavorite && (
                              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] font-medium text-slate-600 truncate">
                            {h.hippodromeName} · {h.distanceMeters}m · {SURFACE_TR[h.surface]}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                        {h.savedReplayId && onPlaySavedReplay && (
                          <button
                            type="button"
                            onClick={() => {
                              playUiSound('confirm', 0.4, false);
                              onPlaySavedReplay(h.savedReplayId!);
                            }}
                            className="clay-btn-sky clay-press min-h-[36px] px-2.5 py-1 rounded-xl font-sans text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Tekrar</span>
                          </button>
                        )}
                        <span className="text-slate-700 font-bold text-[11px]">{formatRaceTime(h.finishTimeSec, 2)}</span>
                        <span className="text-emerald-700 font-extrabold text-[11px]">+{h.xpEarned}</span>
                        {onToggleFavoriteHistory && (
                          <button
                            type="button"
                            onClick={() => {
                              playUiSound('nav', 0.35, false);
                              onToggleFavoriteHistory(h.id);
                            }}
                            title={h.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                            className={`clay-press min-h-[36px] min-w-[36px] px-2 rounded-xl flex items-center justify-center ${
                              h.isFavorite
                                ? 'clay-btn-amber'
                                : 'clay-btn-cream text-slate-600'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${h.isFavorite ? 'fill-amber-950' : ''}`} />
                          </button>
                        )}
                        {onDeleteHistory && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirmDeleteId === h.id) {
                                setConfirmDeleteId(null);
                                playUiSound('back', 0.4, false);
                                onDeleteHistory(h.id);
                              } else {
                                playUiSound('nav', 0.35, false);
                                setConfirmDeleteId(h.id);
                                window.setTimeout(() => {
                                  setConfirmDeleteId((cur) => (cur === h.id ? null : cur));
                                }, 2600);
                              }
                            }}
                            title="Geçmiş kaydını sil"
                            className={`clay-press min-h-[36px] px-2 rounded-xl font-sans text-[10px] font-extrabold flex items-center gap-1 ${
                              confirmDeleteId === h.id
                                ? 'clay-btn-coral'
                                : 'clay-btn-cream text-slate-600 hover:text-rose-700'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {confirmDeleteId === h.id && <span>Sil?</span>}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="shrink-0 clay-card px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="text-[11px] font-bold text-slate-600">
            {tab === 'history'
              ? `${visibleHistory.length} koşu kaydı`
              : tab === 'records'
                ? `${recordEntries.length} resmi pist rekoru`
                : 'Kariyer istatistik özeti'}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2 font-mono">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.max(0, p - 1));
                }}
                className="clay-btn-cream clay-press min-h-[38px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <ChevronLeft className="w-4 h-4 text-amber-600" />
                <span>Önceki</span>
              </button>
              <span className="text-slate-700 font-bold tabular-nums">
                Sayfa {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.min(totalPages - 1, p + 1));
                }}
                className="clay-btn-cream clay-press min-h-[38px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <span>Sonraki</span>
                <ChevronRight className="w-4 h-4 text-amber-600" />
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};

// 4. Photo-Finish Archive (Claymorphism Paged Gallery)
export const PhotoFinishArchiveScreen: React.FC<{
  save: CareerSaveData;
  onBack: () => void;
}> = ({ save, onBack }) => {
  const [page, setPage] = useState(0);
  const [selectedUrl, setSelectedUrl] = useState<{
    title: string;
    url: string;
    margin: string;
  } | null>(null);

  const PER_PAGE = 2;
  const totalPages = Math.max(1, Math.ceil(save.photoFinishArchive.length / PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const visiblePhotos = save.photoFinishArchive.slice(
    safePage * PER_PAGE,
    safePage * PER_PAGE + PER_PAGE
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (selectedUrl) {
        if (e.code === 'Escape') setSelectedUrl(null);
        return;
      }
      if (e.code === 'ArrowLeft' || e.code === 'KeyQ') {
        setPage((p) => {
          const next = Math.max(0, p - 1);
          if (next !== p) playUiSound('tab', 0.4, false);
          return next;
        });
      } else if (e.code === 'ArrowRight' || e.code === 'KeyE') {
        setPage((p) => {
          const next = Math.min(totalPages - 1, p + 1);
          if (next !== p) playUiSound('tab', 0.4, false);
          return next;
        });
      } else if (e.code === 'Escape') {
        playUiSound('back', 0.4, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedUrl, totalPages, onBack]);

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
                FOTOFİNİŞ ARŞİVİ
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">
                {save.photoFinishArchive.length} kayıtlı finiş karesi · Tek ekranda büyüt ve incele
              </p>
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-2 text-xs font-mono">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.max(0, p - 1));
                }}
                className="clay-btn-cream clay-press min-h-[40px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <ChevronLeft className="w-4 h-4 text-amber-600" />
                <span>Önceki</span>
              </button>
              <span className="text-slate-700 font-bold tabular-nums">
                {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.min(totalPages - 1, p + 1));
                }}
                className="clay-btn-cream clay-press min-h-[40px] px-3 rounded-xl disabled:opacity-40 flex items-center gap-1 font-extrabold text-slate-700"
              >
                <span>Sonraki</span>
                <ChevronRight className="w-4 h-4 text-amber-600" />
              </button>
            </div>
          )}
        </header>

        {save.photoFinishArchive.length === 0 ? (
          <div className="flex-1 min-h-[260px] clay-card flex flex-col items-center justify-center gap-2.5 p-6 text-center">
            <div className="w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center">
              <Camera className="w-8 h-8 text-amber-600" />
            </div>
            <div className="text-base font-extrabold text-slate-900">Fotofiniş Arşivi Boş</div>
            <p className="text-xs font-medium text-slate-600 max-w-md">
              Tamamladığın yarışların finiş çizgisi fotoğrafları burada arşivlenir.
            </p>
          </div>
        ) : (
          <div
            key={safePage}
            className="anim-tab-panel flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4 lg:overflow-hidden"
          >
            {visiblePhotos.map((pf) => {
              const marginLabel = formatTurfMargin(pf.marginSec);
              return (
                <div
                  key={pf.id}
                  className="clay-card overflow-hidden flex flex-col min-h-[240px] lg:min-h-0"
                >
                  {pf.snapshotDataUrl ? (
                    <div
                      className="relative flex-1 min-h-[180px] bg-black cursor-pointer group overflow-hidden"
                      onClick={() => {
                        playUiSound('confirm', 0.35, false);
                        setSelectedUrl({
                          title: `${pf.raceName} (${pf.distanceMeters}m)`,
                          url: pf.snapshotDataUrl!,
                          margin: `${marginLabel} · ${pf.marginSec.toFixed(3)}s`,
                        });
                      }}
                    >
                      <img
                        src={pf.snapshotDataUrl}
                        alt={pf.raceName}
                        className="w-full h-full object-cover group-hover:scale-[1.01] transition-transform"
                      />
                      <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)]" />
                      <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-rose-600 border border-white/40 font-mono text-[10px] font-extrabold text-white shadow">
                        FİNİŞ AYNASI
                      </div>
                      <div className="pointer-events-none absolute bottom-2.5 right-2.5 clay-btn-cream px-3 py-1 rounded-full text-[11px] font-extrabold flex items-center gap-1">
                        <Maximize2 className="w-3 h-3 text-amber-600" /> Büyüt
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 min-h-[180px] clay-inset flex items-center justify-center text-slate-400">
                      <Camera className="w-8 h-8" />
                    </div>
                  )}
                  <div className="shrink-0 p-3.5 flex justify-between items-center text-xs border-t-2 border-sky-100">
                    <div className="min-w-0">
                      <div className="font-display-turf font-black italic text-lg text-slate-900 leading-tight truncate">
                        {pf.raceName} · {pf.distanceMeters}m
                      </div>
                      <div className="text-slate-600 font-medium mt-0.5 tabular-nums truncate">
                        1. {pf.winnerName} · 2. {pf.runnerUpName} · {marginLabel} (
                        {pf.marginSec.toFixed(3)}s)
                      </div>
                    </div>
                    <span className="clay-btn-amber px-2.5 py-1 rounded-xl font-mono font-extrabold tabular-nums shrink-0 ml-2">
                      Sen: {pf.playerRank}.
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selectedUrl && (
        <div
          className="fixed inset-0 z-50 bg-[#0d1c38]/85 flex items-center justify-center p-4"
          onClick={() => setSelectedUrl(null)}
        >
          <div
            className="w-full max-w-5xl clay-card overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b-2 border-sky-100">
              <div className="text-sm font-extrabold text-slate-900">
                {selectedUrl.title} · {selectedUrl.margin}
              </div>
              <button
                type="button"
                onClick={() => setSelectedUrl(null)}
                className="clay-btn-cream clay-press min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative w-full aspect-video bg-black">
              <img
                src={selectedUrl.url}
                alt={selectedUrl.title}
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

// 5. Free Race Configurator (Zero-Scroll 2-Tab Console View)
export const FreeRaceScreen: React.FC<{
  save?: CareerSaveData;
  defaultHorseId: string;
  defaultJockeyId: string;
  onStartFreeRace: (cfg: {
    hippodromeId: string;
    surface: SurfaceType;
    distanceMeters: number;
    weather: WeatherType;
    trackCondition?: TrackConditionType;
    season?: SeasonType;
    opponentCount: number;
    difficulty: number;
    horseId: string;
    jockeyId: string;
  }) => void;
  onBack: () => void;
}> = ({ save, defaultHorseId, defaultJockeyId, onStartFreeRace, onBack }) => {
  const [freeTab, setFreeTab] = useState<'setup' | 'analysis'>('setup');
  const [hippodromeId, setHippodromeId] = useState(HIPPODROMES[0].id);
  const [surface, setSurface] = useState<SurfaceType>('turf');
  const [distanceMeters, setDistanceMeters] = useState(1600);
  const [season, setSeason] = useState<SeasonType>('ilkbahar');
  const [weather, setWeather] = useState<WeatherType>('sunny');
  const [trackCondition, setTrackCondition] = useState<TrackConditionType>('iyi');
  const [opponentCount, setOpponentCount] = useState(9);
  const [difficulty, setDifficulty] = useState(0.75);
  const [horseId, setHorseId] = useState(defaultHorseId);
  const [jockeyId, setJockeyId] = useState(defaultJockeyId);

  const selectedHorse = HORSES.find((h) => h.id === horseId) ?? HORSES[0];
  const selectedHippo = HIPPODROMES.find((h) => h.id === hippodromeId) ?? HIPPODROMES[0];
  const upgrades = save ? getHorseUpgrades(save, selectedHorse.id) : undefined;

  const applySeasonClimate = (targetSeason: SeasonType, targetHippo = hippodromeId) => {
    setSeason(targetSeason);
    const rolled = rollSeasonalWeather(targetHippo, targetSeason, Math.floor(Math.random() * 90000) + 10000);
    setWeather(rolled.weather);
    setTrackCondition(rolled.trackCondition);
    playUiSound('nav', 0.35, false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        setFreeTab((cur) => {
          const next = cur === 'setup' ? 'analysis' : 'setup';
          playUiSound('tab', 0.4, false);
          return next;
        });
      } else if (e.code === 'Escape') {
        playUiSound('back', 0.4, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const perf = evaluatePerformanceScore({
    horse: selectedHorse,
    upgrades,
    hippodrome: selectedHippo,
    surface,
    distanceMeters,
    weather,
    trackCondition,
    aiDifficulty: difficulty,
  });

  const verdictColor =
    perf.verdict === 'favori'
      ? 'text-emerald-800 bg-emerald-100 border-emerald-300'
      : perf.verdict === 'rekabetci'
        ? 'text-amber-800 bg-amber-100 border-amber-300'
        : 'text-rose-800 bg-rose-100 border-rose-300';

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', 0.4, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="font-display-turf font-black italic text-lg sm:text-2xl text-slate-900 leading-tight">
                SERBEST YARIŞ KURULUMU
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 hidden sm:block">
                L1 / R1 veya Q / E ile Kurulum ve Performans Analizi arasında geç
              </p>
            </div>
          </div>

          <div className="clay-inset p-1 rounded-2xl grid grid-cols-2 sm:flex items-center gap-1 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setFreeTab((t) => (t === 'setup' ? 'analysis' : 'setup'));
                playUiSound('tab', 0.4, false);
              }}
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              L1 · Q
            </button>
            <button
              type="button"
              onClick={() => {
                setFreeTab('setup');
                playUiSound('tab', 0.4, false);
              }}
              className={`clay-press min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold whitespace-nowrap ${
                freeTab === 'setup'
                  ? 'clay-btn-amber'
                  : 'clay-btn-cream text-slate-700'
              }`}
            >
              <span>1. Pist & Hava</span>
              <span className="hidden sm:inline"> Ayarları</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFreeTab('analysis');
                playUiSound('tab', 0.4, false);
              }}
              className={`clay-press min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold whitespace-nowrap ${
                freeTab === 'analysis'
                  ? 'clay-btn-amber'
                  : 'clay-btn-cream text-slate-700'
              }`}
            >
              <span>2. Ekip & Analiz</span>
              <span className="hidden sm:inline"> · Performans</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFreeTab((t) => (t === 'setup' ? 'analysis' : 'setup'));
                playUiSound('tab', 0.4, false);
              }}
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              E · R1
            </button>
          </div>
        </header>

        {/* Compact Hippodrome & Live Verdict Banner */}
        <div className="shrink-0 clay-card p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-24 h-16 rounded-2xl overflow-hidden border-2 border-white shadow-sm bg-[#09111d] shrink-0">
              <img
                src={renderHippodromeMenuIcon(selectedHippo, { surface, width: 216, height: 144 })}
                alt={`${selectedHippo.name} 3D pist ikonu`}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 text-xs">
              <div className="font-display-turf font-black italic text-lg text-slate-900 leading-tight truncate">
                {selectedHippo.name} — {selectedHippo.city}
              </div>
              <p className="text-slate-600 font-medium mt-0.5 truncate">
                <strong className="text-amber-700">{SURFACE_TR[surface]}</strong> · {distanceMeters}m ·{' '}
                {WEATHER_TR[weather]} · Viraj {selectedHippo.turnRadius}m
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="clay-card-soft px-3 py-1.5 rounded-xl text-xs font-mono font-extrabold text-slate-800">
              SKOR <strong className="text-amber-700 text-sm">{perf.overallScore}</strong>/100
            </div>
            <div className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold ${verdictColor}`}>
              {perf.verdictLabel}
            </div>
          </div>
        </div>

        <div
          key={freeTab}
          className="anim-tab-panel flex-1 min-h-0 flex flex-col lg:overflow-hidden"
        >
          {freeTab === 'setup' ? (
            <div className="flex-1 min-h-0 clay-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs content-start lg:overflow-y-auto">
              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Hipodrom</span>
                <select
                  value={hippodromeId}
                  onChange={(e) => setHippodromeId(e.target.value)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  {HIPPODROMES.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.city})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Pist Türü</span>
                <select
                  value={surface}
                  onChange={(e) => setSurface(e.target.value as SurfaceType)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  <option value="turf">Çim Pist</option>
                  <option value="dirt">Kum Pist</option>
                  <option value="synthetic">Sentetik Pist</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Yarış Mesafesi</span>
                <select
                  value={distanceMeters}
                  onChange={(e) => setDistanceMeters(Number(e.target.value))}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-mono font-bold shadow-sm"
                >
                  {[1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600].map((d) => (
                    <option key={d} value={d}>
                      {d} Metre
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Mevsim & İklim Kurası</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['ilkbahar', 'yaz', 'sonbahar', 'kis'] as SeasonType[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => applySeasonClimate(s)}
                      className={`clay-press min-h-[42px] px-1.5 rounded-xl font-extrabold text-[10.5px] ${
                        season === s
                          ? 'clay-btn-amber'
                          : 'clay-btn-cream text-slate-700'
                      }`}
                    >
                      {SEASON_LABELS[s]}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Hava Koşulu</span>
                <select
                  value={weather}
                  onChange={(e) => setWeather(e.target.value as WeatherType)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  {(Object.keys(WEATHER_TR) as WeatherType[]).map((w) => (
                    <option key={w} value={w}>
                      {WEATHER_TR[w]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Pist Durumu</span>
                <select
                  value={trackCondition}
                  onChange={(e) => setTrackCondition(e.target.value as TrackConditionType)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  {(['iyi', 'nemli', 'islak', 'agir'] as TrackConditionType[]).map((tc) => (
                    <option key={tc} value={tc}>
                      {TRACK_CONDITION_LABELS[tc]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Safkan Seçimi</span>
                <select
                  value={horseId}
                  onChange={(e) => setHorseId(e.target.value)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  {HORSES.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.title})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-extrabold text-slate-700">Jokey Seçimi</span>
                <select
                  value={jockeyId}
                  onChange={(e) => setJockeyId(e.target.value)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  {JOCKEYS.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.name} ({j.specialtyLabel})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="clay-card-soft flex flex-col gap-1 justify-center p-2.5 rounded-2xl">
                  <span className="font-extrabold text-slate-800 text-[11px]">
                    Rakip: {opponentCount} At
                  </span>
                  <input
                    type="range"
                    min={3}
                    max={9}
                    value={opponentCount}
                    onChange={(e) => setOpponentCount(Number(e.target.value))}
                    className="accent-amber-500"
                  />
                </label>

                <label className="clay-card-soft flex flex-col gap-1 justify-center p-2.5 rounded-2xl">
                  <span className="font-extrabold text-slate-800 text-[11px]">
                    Zekâ: %{Math.round(difficulty * 100)}
                  </span>
                  <input
                    type="range"
                    min={0.45}
                    max={1.0}
                    step={0.05}
                    value={difficulty}
                    onChange={(e) => setDifficulty(Number(e.target.value))}
                    className="accent-amber-500"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 clay-card p-4 flex flex-col justify-between gap-3 lg:overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b-2 border-sky-100 pb-2.5">
                <div className="text-xs text-slate-700 font-semibold flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-amber-600" />
                  <span>
                    <strong className="text-slate-900">{selectedHorse.name}</strong> · Rakip Ort:{' '}
                    <strong className="font-mono text-slate-900">{perf.rivalAvgScore}</strong> · Zirve Rakip:{' '}
                    <strong className="font-mono text-slate-900">{perf.topRivalScore}</strong> · Pist Eşiği:{' '}
                    <strong className="font-mono text-amber-700">{perf.difficultyThreshold}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[10.5px] font-bold text-slate-600">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-sky-500 rounded-full" /> Rakip Ort.
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-slate-900 rounded-full" /> Pist Eşiği
                  </span>
                </div>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs content-start lg:overflow-y-auto">
                {perf.metrics.map((m) => {
                  const delta = m.playerValue - m.rivalAvgValue;
                  return (
                    <div
                      key={m.key}
                      className="clay-card-soft p-3.5 rounded-2xl flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">{m.label}</span>
                        <div className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="font-extrabold text-amber-700">{m.playerValue}</span>
                          <span
                            className={`text-[10.5px] font-extrabold ${
                              delta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            ({delta >= 0 ? `+${delta}` : delta})
                          </span>
                        </div>
                      </div>

                      <div className="relative h-2.5 rounded-full clay-inset overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            m.playerValue >= m.thresholdValue
                              ? 'bg-emerald-500'
                              : m.playerValue >= m.rivalAvgValue - 2
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                          style={{ width: `${Math.min(100, m.playerValue)}%` }}
                        />
                        <div
                          className="absolute inset-y-0 w-0.5 bg-sky-600"
                          style={{ left: `${Math.min(99, m.rivalAvgValue)}%` }}
                        />
                        <div
                          className="absolute inset-y-0 w-0.5 bg-slate-900"
                          style={{ left: `${Math.min(99, m.thresholdValue)}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[10.5px] font-mono font-semibold text-slate-600 tabular-nums">
                        <span>Ort: {m.rivalAvgValue} · Zirve: {m.topRivalValue}</span>
                        <span>Eşik: {m.thresholdValue}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="shrink-0 pt-2.5 border-t-2 border-sky-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {perf.tags.map((t, i) => (
                    <span
                      key={i}
                      className={`px-2 py-0.5 rounded-full font-bold border ${
                        t.positive
                          ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                          : 'bg-rose-100 border-rose-300 text-rose-800'
                      }`}
                    >
                      {t.positive ? '+ ' : '− '}
                      {t.label}
                    </span>
                  ))}
                </div>
                <span className="text-slate-700 font-semibold">{perf.verdictNote}</span>
              </div>
            </div>
          )}
        </div>

        <footer className="shrink-0 clay-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-bold text-slate-600">
            Start kulvarı her serbest koşuda şans kurası ile belirlenir.
          </span>
          <button
            onClick={() => {
              playUiSound('confirm', 0.45, false);
              onStartFreeRace({
                hippodromeId,
                surface,
                distanceMeters,
                weather,
                trackCondition,
                season,
                opponentCount,
                difficulty,
                horseId,
                jockeyId,
              });
            }}
            className="clay-cushion-amber min-h-[48px] px-7 py-2.5 font-display-turf font-black text-lg tracking-wide flex items-center gap-2 whitespace-nowrap ml-auto"
          >
            <Flag className="w-4 h-4" />
            <span>SERBEST YARIŞI BAŞLAT</span>
          </button>
        </footer>
      </div>
    </div>
  );
};

const KEY_ACTION_LABELS: { key: keyof KeyBindingConfig; label: string }[] = [
  { key: 'steerLeft', label: 'Kulvar Sola' },
  { key: 'steerRight', label: 'Kulvar Sağa' },
  { key: 'rhythm', label: 'Ritim Vuruşu' },
  { key: 'rein', label: 'Dizgin Çekme' },
  { key: 'sprint', label: 'Sprint / Kamçı' },
  { key: 'ease', label: 'Tempo Tut' },
  { key: 'camera', label: 'Kamera Modu' },
];

function formatKeyCode(code: string): string {
  if (code === 'Space') return 'BOŞLUK';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

// 6. Settings & Automated Simulation Test Bench (Zero-Scroll 3-Tab Console View)
export const SettingsAndQAScreen: React.FC<{
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onBack: () => void;
}> = ({ settings, onUpdateSettings, onBack }) => {
  const [tab, setTab] = useState<'av' | 'controls' | 'qa'>('av');
  const [qaSubView, setQaSubView] = useState<'checks' | 'strategies'>('checks');
  const [qaReport, setQaReport] = useState<FullTestSuiteReport | null>(null);
  const [rebindingKey, setRebindingKey] = useState<keyof KeyBindingConfig | null>(null);

  const toggle = (key: keyof GameSettings) => {
    playUiSound('nav', settings.masterVolume, false);
    onUpdateSettings({ ...settings, [key]: !settings[key] });
  };

  const currentBindings: KeyBindingConfig = {
    ...DEFAULT_KEY_BINDINGS,
    ...(settings.keyBindings ?? {}),
  };

  useEffect(() => {
    if (!rebindingKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingKey(null);
        return;
      }
      onUpdateSettings({
        ...settings,
        keyBindings: {
          ...currentBindings,
          [rebindingKey]: e.code,
        },
      });
      playUiSound('confirm', settings.masterVolume, false);
      setRebindingKey(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [rebindingKey, settings, onUpdateSettings]);

  useEffect(() => {
    if (rebindingKey) return;
    const order: ('av' | 'controls' | 'qa')[] = ['av', 'controls', 'qa'];
    const onNavKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + order.length - 1) % order.length];
          if (next !== cur) playUiSound('tab', settings.masterVolume, false);
          return next;
        });
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        setTab((cur) => {
          const next = order[(order.indexOf(cur) + 1) % order.length];
          if (next !== cur) playUiSound('tab', settings.masterVolume, false);
          return next;
        });
      } else if (e.code === 'Escape') {
        playUiSound('back', settings.masterVolume, false);
        onBack();
      }
    };
    window.addEventListener('keydown', onNavKey);
    return () => window.removeEventListener('keydown', onNavKey);
  }, [rebindingKey, settings.masterVolume, onBack]);

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-5 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
        <header className="shrink-0 clay-card px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => {
                playUiSound('back', settings.masterVolume, false);
                onBack();
              }}
              className="clay-btn-cream clay-press min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Ana Menü</span>
            </button>
            <div className="min-w-0">
              <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
                AYARLAR & SİMÜLASYON DOĞRULAMA
              </h1>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5 truncate">
                L1 / R1 veya Q / E ile kategoriler arası geçiş yap
              </p>
            </div>
          </div>

          <div className="clay-inset p-1 rounded-2xl flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => {
                setTab((cur) => (cur === 'av' ? 'qa' : cur === 'controls' ? 'av' : 'controls'));
                playUiSound('tab', settings.masterVolume, false);
              }}
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              L1 · Q
            </button>
            {(
              [
                { id: 'av', label: '1. Grafik & Ses', icon: Volume2 },
                { id: 'controls', label: '2. Oynanış & Tuşlar', icon: Keyboard },
                { id: 'qa', label: '3. Simülasyon QA', icon: FlaskConical },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    playUiSound('tab', settings.masterVolume, false);
                  }}
                  className={`clay-press min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    tab === item.id
                      ? 'clay-btn-amber'
                      : 'clay-btn-cream text-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setTab((cur) => (cur === 'av' ? 'controls' : cur === 'controls' ? 'qa' : 'av'));
                playUiSound('tab', settings.masterVolume, false);
              }}
              className="hidden sm:flex clay-btn-cream clay-press items-center px-2.5 py-2 rounded-xl text-[10px] font-mono font-extrabold text-amber-700 shrink-0"
            >
              E · R1
            </button>
          </div>
        </header>

        <div
          key={tab}
          className="anim-tab-panel flex-1 min-h-0 flex flex-col lg:overflow-hidden"
        >
          {tab === 'av' && (
            <div className="flex-1 min-h-0 clay-card p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs content-start lg:overflow-y-auto">
              <label className="flex flex-col gap-1.5">
                <span className="font-extrabold text-slate-700">Grafik Kalite Profili</span>
                <select
                  value={settings.graphicsQuality}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, graphicsQuality: e.target.value as GraphicsQuality })
                  }
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  <option value="low">Düşük (Maksimum Mobil Akıcılık)</option>
                  <option value="medium">Orta</option>
                  <option value="high">Yüksek (Önerilen)</option>
                  <option value="ultra">Ultra (2048px Gölge)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-extrabold text-slate-700">Renk Körlüğü Erişilebilirlik Paleti</span>
                <select
                  value={settings.colorBlindPalette ?? 'none'}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      colorBlindPalette: e.target.value as ColorBlindPalette,
                    })
                  }
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  <option value="none">Varsayılan (Standart Pist Renkleri)</option>
                  <option value="deuteranopia">Deuteranopia (Kırmızı-Yeşil Dostu)</option>
                  <option value="tritanopia">Tritanopia (Mavi-Sarı Dostu)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-extrabold text-slate-700">HUD Yazı Ölçeği</span>
                <select
                  value={settings.hudTextScale ?? 'normal'}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      hudTextScale: e.target.value as 'normal' | 'large',
                    })
                  }
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                >
                  <option value="normal">Normal (Standart)</option>
                  <option value="large">Büyük (Yüksek Okunabilirlik)</option>
                </select>
              </label>

              <label className="clay-card-soft flex flex-col gap-1.5 justify-center p-3 rounded-2xl">
                <span className="font-extrabold text-slate-800">
                  Joystick Hassasiyeti ({settings.joystickSensitivity.toFixed(1)}x)
                </span>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.1}
                  value={settings.joystickSensitivity}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, joystickSensitivity: Number(e.target.value) })
                  }
                  className="accent-amber-500"
                />
              </label>

              <label className="clay-card-soft flex flex-col gap-1.5 justify-center p-3 rounded-2xl">
                <span className="font-extrabold text-slate-800">
                  Ana Ses & Menü Müziği ({Math.round(settings.masterVolume * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.masterVolume}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, masterVolume: Number(e.target.value) })
                  }
                  className="accent-amber-500"
                />
              </label>

              <label className="clay-card-soft flex flex-col gap-1.5 justify-center p-3 rounded-2xl">
                <span className="font-extrabold text-slate-800">
                  Tribün Atmosferi ({Math.round(settings.crowdVolume * 100)}%)
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.crowdVolume}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, crowdVolume: Number(e.target.value) })
                  }
                  className="accent-amber-500"
                />
              </label>

              {[
                ['adaptiveResolution', 'Otomatik Çözünürlük Optimizasyonu'],
                ['reducedCameraMotion', 'Jokey Kamerası Sallantı Azaltma'],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className="clay-card-soft min-h-[46px] flex items-center justify-between p-3 rounded-2xl cursor-pointer"
                >
                  <span className="font-extrabold text-slate-800">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key as keyof GameSettings])}
                    onChange={() => toggle(key as keyof GameSettings)}
                    className="w-5 h-5 accent-amber-500"
                  />
                </label>
              ))}
            </div>
          )}

          {tab === 'controls' && (
            <div className="flex-1 min-h-0 flex flex-col gap-3 lg:overflow-hidden">
              <div className="shrink-0 clay-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2 text-xs font-extrabold text-amber-700 uppercase tracking-wider">
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Oynanış & Yayın Seçenekleri</span>
                </div>
                {[
                  ['commentaryEnabled', 'Canlı Yarış Anlatım Altyazısı'],
                  ['leftHandedMobile', 'Mobil Solak Kontrol Düzeni'],
                  ['vibrationEnabled', 'Mobil Dokunsal Titreşim'],
                  ['autoAdvanceCareer', 'Kariyer Sonraki Yarış Hızlı Geçişi'],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    className="clay-card-soft min-h-[44px] flex items-center justify-between p-3 rounded-2xl cursor-pointer"
                  >
                    <span className="font-bold text-slate-800 truncate pr-2">{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[key as keyof GameSettings])}
                      onChange={() => toggle(key as keyof GameSettings)}
                      className="w-5 h-5 accent-amber-500 shrink-0"
                    />
                  </label>
                ))}
              </div>

              <div className="flex-1 min-h-0 clay-card p-4 flex flex-col justify-between gap-2.5 text-xs lg:overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Keyboard className="w-4 h-4 text-amber-600" />
                      Klavye Tuş Atamaları
                    </h2>
                    <p className="text-[11px] font-medium text-slate-600">
                      Değiştirmek istediğin aksiyona tıkla ve yeni tuşa bas (ESC ile iptal).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRebindingKey(null);
                      onUpdateSettings({
                        ...settings,
                        keyBindings: { ...DEFAULT_KEY_BINDINGS },
                      });
                      playUiSound('nav', settings.masterVolume, false);
                    }}
                    className="clay-btn-cream clay-press min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-extrabold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                    <span>Tuşları Sıfırla</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {KEY_ACTION_LABELS.map(({ key, label }) => {
                    const active = rebindingKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setRebindingKey(active ? null : key)}
                        className={`clay-press min-h-[46px] px-3 py-2 rounded-2xl flex items-center justify-between gap-2 text-left ${
                          active
                            ? 'clay-btn-amber'
                            : 'clay-card-soft text-slate-800'
                        }`}
                      >
                        <span className="font-bold truncate">{label}</span>
                        <span className="px-2 py-0.5 rounded-lg bg-white border border-sky-200 font-mono text-[11px] font-extrabold text-amber-700 shrink-0 shadow-xs">
                          {active ? 'Tuşa bas...' : formatKeyCode(currentBindings[key])}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'qa' && (
            <div className="flex-1 min-h-0 clay-card p-4 flex flex-col gap-3 lg:overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b-2 border-sky-100 pb-3">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <FlaskConical className="w-4 h-4 text-amber-600" />
                    11 Fizik, Determinizm, Kayıt & 12-Etap QA Test Sistemi
                  </h2>
                  <p className="text-[11px] font-medium text-slate-600">
                    Katı çarpışma, kulvar sınırları, sıfır NaN, 5-hak sprint, rüzgâr kesme, tohum determinizmi ve 12 etabı doğrular.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {qaReport && (
                    <div className="clay-inset flex rounded-xl p-1 text-[11px] font-extrabold">
                      <button
                        type="button"
                        onClick={() => setQaSubView('checks')}
                        className={`min-h-[34px] px-3 py-1 rounded-lg ${
                          qaSubView === 'checks' ? 'clay-btn-amber' : 'text-slate-700'
                        }`}
                      >
                        11 Doğrulama
                      </button>
                      <button
                        type="button"
                        onClick={() => setQaSubView('strategies')}
                        className={`min-h-[34px] px-3 py-1 rounded-lg ${
                          qaSubView === 'strategies' ? 'clay-btn-amber' : 'text-slate-700'
                        }`}
                      >
                        Strateji Kıyas
                      </button>
                    </div>
                  )}
                  <button
                    onClick={() => {
                      playUiSound('confirm', settings.masterVolume, false);
                      setQaReport(runAutomatedTestSuite());
                    }}
                    className="clay-btn-amber clay-press min-h-[44px] px-4 py-2 font-extrabold text-xs whitespace-nowrap"
                  >
                    Simülasyon Testlerini Çalıştır
                  </button>
                </div>
              </div>

              {!qaReport ? (
                <div className="flex-1 min-h-[220px] flex flex-col items-center justify-center gap-2.5 text-center">
                  <div className="w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center">
                    <FlaskConical className="w-8 h-8 text-amber-600" />
                  </div>
                  <div className="text-base font-extrabold text-slate-900">Otomatik Simülasyon Doğrulama Hazır</div>
                  <p className="text-xs font-medium text-slate-600 max-w-md">
                    Fizik motorunu, determinizm kontrolünü ve 12-etap kariyer verisini tek tıkla doğrulamak için yukarıdaki butona bas.
                  </p>
                </div>
              ) : qaSubView === 'checks' ? (
                <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs content-start lg:overflow-y-auto">
                  {qaReport.physicsChecks.map((c, idx) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-2xl border-2 flex flex-col justify-between gap-1 ${
                        c.passed
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : 'bg-rose-50 border-rose-300 text-rose-900'
                      }`}
                    >
                      <div className="font-extrabold text-[11px] truncate">
                        {c.passed ? 'PASS' : 'FAIL'} · {c.name}
                      </div>
                      <div className="text-[10.5px] font-medium opacity-90 line-clamp-2">{c.detail}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col justify-center overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-2 border-sky-200 text-slate-600 font-extrabold">
                        <th className="py-2">Strateji</th>
                        <th className="py-2">Ort. Sıra</th>
                        <th className="py-2">Kazanma %</th>
                        <th className="py-2">Podyum %</th>
                        <th className="py-2">Ort. Süre</th>
                        <th className="py-2">Kalan Stamina</th>
                      </tr>
                    </thead>
                    <tbody>
                      {qaReport.strategyComparison.map((s) => (
                        <tr key={s.strategy} className="border-b border-sky-100 font-mono tabular-nums text-slate-800">
                          <td className="py-2.5 font-sans font-extrabold text-slate-900">{s.strategy}</td>
                          <td className="py-2.5">{s.avgRank}</td>
                          <td className="py-2.5 font-bold text-amber-700">{s.winRatePct}%</td>
                          <td className="py-2.5 font-bold text-emerald-700">{s.podiumRatePct}%</td>
                          <td className="py-2.5">{s.avgFinishTimeSec}s</td>
                          <td className="py-2.5">%{s.avgRemainingStamina}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
