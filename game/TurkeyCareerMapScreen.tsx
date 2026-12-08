import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CloudFog,
  CloudRain,
  Coins,
  Compass,
  Crown,
  Droplets,
  Flag,
  Gauge,
  Lock,
  MapPin,
  Moon,
  Play,
  RefreshCw,
  Shield,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunset,
  Thermometer,
  Trophy,
  User,
  Users,
  Wind,
  Zap,
} from 'lucide-react';
import { playUiSound } from '../engine/AudioEngine';
import { formatRaceTime } from '../utils/timeFormat';
import {
  CAREER_STAGES,
  HIPPODROMES,
  HORSES,
  JOCKEYS,
  SEASON_LABELS,
  TRACK_CONDITION_LABELS,
  getRegionalRaces,
  rollSeasonalWeather,
} from '../data/roster';
import { renderHippodromeMenuIcon } from '../engine/HippodromeSceneBuilder';
import { evaluatePerformanceScore } from '../engine/PerformanceScoring';
import { getHorseUpgrades, getRegionalProgress } from '../engine/SaveGameManager';
import {
  CareerSaveData,
  CareerStage,
  HippodromeConfig,
  MapRacePreferences,
  RegionalRaceDef,
  SeasonType,
  StakesTier,
  SurfaceType,
  TacticalBriefing,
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

type MapFilter = 'all' | 'acik' | 'grup' | 'enternasyonal';
type CityLaunchMode = 'regional' | 'career' | 'city_custom';
type MapRightTab = 'races' | 'prefs' | 'matchup';

export interface CityCustomRaceConfig {
  hippodromeId: string;
  raceName: string;
  surface: SurfaceType;
  distanceMeters: number;
  weather: WeatherType;
  difficulty: number;
  preferences: MapRacePreferences;
}

interface TurkeyCareerMapScreenProps {
  save: CareerSaveData;
  onStartCareerStage: (stage: CareerStage, preferences: MapRacePreferences) => void;
  onStartRegionalRace: (race: RegionalRaceDef, preferences: MapRacePreferences) => void;
  onStartCityRace: (cfg: CityCustomRaceConfig) => void;
  onSelectTeam: (horseId: string, jockeyId: string) => void;
  onBack: () => void;
}

function projectTR(lat: number, lon: number): { x: number; y: number } {
  const x = 40 + ((lon - 25.55) / 19.4) * 840;
  const y = 384 - ((lat - 35.75) / 6.5) * 336;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

function coordsToSvgPoints(coords: [number, number][]): string {
  return coords
    .map(([lat, lon]) => {
      const { x, y } = projectTR(lat, lon);
      return `${x},${y}`;
    })
    .join(' ');
}

const THRACE_COAST: [number, number][] = [
  [41.72, 26.35],
  [41.98, 28.02],
  [41.52, 28.38],
  [41.24, 29.1],
  [41.02, 28.98],
  [40.98, 28.58],
  [41.05, 28.22],
  [40.96, 27.52],
  [40.62, 27.1],
  [40.05, 26.2],
  [40.6, 26.45],
  [40.72, 26.05],
  [41.25, 26.38],
];

const ANATOLIA_COAST: [number, number][] = [
  [40.0, 26.22],
  [40.35, 26.68],
  [40.36, 27.95],
  [40.38, 28.88],
  [40.72, 29.85],
  [40.88, 29.25],
  [41.18, 29.13],
  [41.18, 29.62],
  [41.1, 30.7],
  [41.45, 31.78],
  [41.75, 32.38],
  [41.98, 33.76],
  [42.06, 35.15],
  [41.68, 35.55],
  [41.3, 36.34],
  [41.13, 37.29],
  [40.92, 38.39],
  [41.01, 39.72],
  [41.03, 40.52],
  [41.41, 41.42],
  [41.52, 42.72],
  [40.62, 43.75],
  [39.78, 44.78],
  [39.42, 44.38],
  [38.3, 44.35],
  [37.28, 44.52],
  [37.18, 42.38],
  [37.06, 41.2],
  [36.72, 38.95],
  [36.7, 37.1],
  [36.02, 35.95],
  [35.85, 36.15],
  [36.75, 36.18],
  [36.76, 35.78],
  [36.56, 35.38],
  [36.78, 34.62],
  [36.3, 33.94],
  [36.02, 32.8],
  [36.54, 32.0],
  [36.88, 30.72],
  [36.28, 30.18],
  [36.2, 29.63],
  [36.65, 29.1],
  [36.82, 28.25],
  [36.68, 27.38],
  [37.02, 27.4],
  [37.36, 27.25],
  [37.86, 27.25],
  [38.32, 26.28],
  [38.45, 27.1],
  [39.06, 26.86],
  [39.56, 26.9],
  [39.48, 26.06],
];

const LAKE_VAN: [number, number][] = [
  [38.94, 43.35],
  [38.75, 43.68],
  [38.42, 43.28],
  [38.38, 42.45],
  [38.68, 42.35],
  [38.86, 42.75],
];

const LAKE_TUZ: [number, number][] = [
  [39.02, 33.32],
  [38.82, 33.68],
  [38.48, 33.58],
  [38.58, 33.18],
];

const LAKE_BEYSEHIR: [number, number][] = [
  [37.9, 31.42],
  [37.82, 31.68],
  [37.62, 31.62],
  [37.7, 31.36],
];

const RIVER_KIZILIRMAK: [number, number][] = [
  [39.8, 37.8],
  [39.35, 36.2],
  [38.75, 34.8],
  [39.4, 33.65],
  [40.45, 34.4],
  [41.2, 35.15],
  [41.68, 35.9],
];

const RIVER_SAKARYA: [number, number][] = [
  [39.15, 31.2],
  [39.72, 31.65],
  [40.1, 30.8],
  [40.42, 30.28],
  [41.1, 30.65],
];

const RIVER_FIRAT: [number, number][] = [
  [39.75, 39.8],
  [39.05, 38.7],
  [38.65, 38.9],
  [37.8, 38.4],
  [36.9, 38.0],
];

const RIVER_DICLE: [number, number][] = [
  [38.4, 39.65],
  [37.92, 40.22],
  [37.72, 41.15],
  [37.28, 42.15],
];

const TAURUS_CONTOUR: [number, number][] = [
  [37.2, 29.4],
  [37.1, 31.2],
  [37.2, 33.2],
  [37.4, 35.1],
  [37.8, 36.9],
  [38.1, 38.8],
];

const PONTIC_CONTOUR: [number, number][] = [
  [40.9, 31.4],
  [41.1, 33.8],
  [40.8, 36.4],
  [40.6, 39.2],
  [40.8, 41.4],
];

const REGION_LABELS: { name: string; lat: number; lon: number }[] = [
  { name: 'MARMARA', lat: 40.42, lon: 28.05 },
  { name: 'EGE', lat: 38.35, lon: 28.5 },
  { name: 'AKDENİZ', lat: 37.08, lon: 32.8 },
  { name: 'İÇ ANADOLU', lat: 39.12, lon: 34.4 },
  { name: 'KARADENİZ', lat: 40.92, lon: 36.6 },
  { name: 'DOĞU ANADOLU', lat: 39.38, lon: 41.55 },
  { name: 'GÜNEYDOĞU', lat: 37.42, lon: 39.85 },
];

function getCategoryMeta(stage: CareerStage): {
  label: string;
  code: string;
  pinColor: string;
  textColor: string;
} {
  const cat = stage.raceCategory ?? 'acik';
  const code = stage.categoryCode ?? 'A3';
  if (cat === 'enternasyonal') {
    return { label: 'Enternasyonal', code, pinColor: '#f43f5e', textColor: 'text-rose-700' };
  }
  if (cat === 'grup_1') {
    return { label: 'Grup 1', code, pinColor: '#f59e0b', textColor: 'text-amber-700' };
  }
  if (cat === 'grup_2') {
    return { label: 'Grup 2', code, pinColor: '#fbbf24', textColor: 'text-amber-700' };
  }
  if (cat === 'grup_3') {
    return { label: 'Grup 3', code, pinColor: '#34d399', textColor: 'text-emerald-700' };
  }
  return { label: 'Açık Koşu', code, pinColor: '#38bdf8', textColor: 'text-sky-700' };
}

function getTierVisualStyle(tier: number): {
  dotColor: string;
  text: string;
  barColor: string;
} {
  if (tier <= 3) {
    return {
      dotColor: 'bg-emerald-500',
      text: 'text-emerald-700',
      barColor: '#10b981',
    };
  }
  if (tier <= 6) {
    return {
      dotColor: 'bg-sky-500',
      text: 'text-sky-700',
      barColor: '#0ea5e9',
    };
  }
  if (tier <= 8) {
    return {
      dotColor: 'bg-amber-500',
      text: 'text-amber-700',
      barColor: '#f59e0b',
    };
  }
  return {
    dotColor: 'bg-rose-500',
    text: 'text-rose-700',
    barColor: '#f43f5e',
  };
}

function getPreferredSurfaceForHippodrome(hippo: HippodromeConfig): SurfaceType {
  const firstStage = CAREER_STAGES.find((s) => s.hippodromeId === hippo.id);
  return firstStage?.surface ?? 'turf';
}

const STAKES_OPTIONS: {
  id: StakesTier;
  label: string;
  multLabel: string;
  mult: number;
  desc: string;
}[] = [
  {
    id: 'standard',
    label: 'Resmi Standart',
    multLabel: '1.0×',
    mult: 1.0,
    desc: 'Standart yarış kuralları',
  },
  {
    id: 'elite',
    label: 'Elit Rekabet',
    multLabel: '1.3×',
    mult: 1.3,
    desc: '+%8 güçlü rakipler · +%30 Jeton & XP',
  },
  {
    id: 'legendary',
    label: 'Efsanevi Bahis',
    multLabel: '1.65×',
    mult: 1.65,
    desc: '+%15 zorlu saha · +%65 Jeton & XP',
  },
];

const SEASON_LIST: SeasonType[] = ['ilkbahar', 'yaz', 'sonbahar', 'kis'];

const TACTIC_OPTIONS: { id: TacticalBriefing; label: string; sub: string }[] = [
  { id: 'balanced', label: 'Dengeli', sub: 'Standart çıkış' },
  { id: 'front_push', label: 'Agresif Çıkış', sub: 'Hızlı kapı & ritim' },
  { id: 'draft_stalk', label: 'Rüzgâr Takibi', sub: 'Draft güç artışı' },
  { id: 'late_kick', label: 'Son Düzlük', sub: 'Son 400m sprint+' },
];

export function computePreferenceRewardMultiplier(
  stakesTier: StakesTier,
  weatherOverride: WeatherType | 'official',
  officialWeather?: WeatherType,
  trackCondition?: TrackConditionType
): number {
  const stakesMult = stakesTier === 'legendary' ? 1.65 : stakesTier === 'elite' ? 1.3 : 1.0;
  let weatherBonus = 0;
  if (trackCondition === 'agir' || weatherOverride === 'heavy_rain') {
    weatherBonus = 0.25;
  } else if (
    trackCondition === 'islak' ||
    weatherOverride === 'light_rain' ||
    weatherOverride === 'night' ||
    weatherOverride === 'foggy'
  ) {
    weatherBonus = 0.15;
  } else if (trackCondition === 'nemli') {
    weatherBonus = 0.08;
  } else if (weatherOverride !== 'official' && weatherOverride !== officialWeather) {
    weatherBonus = 0.05;
  }
  return Math.round((stakesMult + weatherBonus) * 100) / 100;
}

export const TurkeyCareerMapScreen: React.FC<TurkeyCareerMapScreenProps> = ({
  save,
  onStartCareerStage,
  onStartRegionalRace,
  onStartCityRace,
  onSelectTeam,
  onBack,
}) => {
  const activeHorse = HORSES.find((h) => h.id === save.selectedHorseId) ?? HORSES[0];
  const activeJockey = JOCKEYS.find((j) => j.id === save.selectedJockeyId) ?? JOCKEYS[0];
  const horseUpgrades = getHorseUpgrades(save, activeHorse.id);

  const [filter, setFilter] = useState<MapFilter>('all');
  const [selectedHippoId, setSelectedHippoId] = useState<string>(() => {
    const curStage =
      CAREER_STAGES.find((s) => s.level === save.highestUnlockedStage) ?? CAREER_STAGES[0];
    return curStage.hippodromeId;
  });
  const [selectedLevel, setSelectedLevel] = useState<number>(() =>
    Math.min(CAREER_STAGES.length, Math.max(1, save.highestUnlockedStage))
  );
  const [selectedRegionalTier, setSelectedRegionalTier] = useState<number>(() => {
    const curStage =
      CAREER_STAGES.find((s) => s.level === save.highestUnlockedStage) ?? CAREER_STAGES[0];
    return getRegionalProgress(save, curStage.hippodromeId).highestUnlockedTier;
  });
  const [launchMode, setLaunchMode] = useState<CityLaunchMode>('regional');
  const [rightTab, setRightTab] = useState<MapRightTab>('races');
  const [careerPage, setCareerPage] = useState(0);

  useEffect(() => {
    const order: MapRightTab[] = ['races', 'prefs', 'matchup'];
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyQ' || e.code === 'ArrowLeft') {
        e.preventDefault();
        setRightTab((prev) => {
          playUiSound('tab', 0.4, false);
          return order[(order.indexOf(prev) - 1 + order.length) % order.length];
        });
      } else if (e.code === 'KeyE' || e.code === 'ArrowRight') {
        e.preventDefault();
        setRightTab((prev) => {
          playUiSound('tab', 0.4, false);
          return order[(order.indexOf(prev) + 1) % order.length];
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Random Kura & Seasonal Regional Climate Preferences
  const [season, setSeason] = useState<SeasonType>('ilkbahar');
  const [kuraSeed, setKuraSeed] = useState<number>(
    () => Math.floor((Date.now() % 89000) + 10000)
  );
  const [stakesTier, setStakesTier] = useState<StakesTier>('standard');
  const [tacticalBriefing, setTacticalBriefing] = useState<TacticalBriefing>('balanced');
  const [opponentCount, setOpponentCount] = useState<number>(9);

  // City Custom Race Overrides
  const [customSurface, setCustomSurface] = useState<SurfaceType>(() =>
    getPreferredSurfaceForHippodrome(
      HIPPODROMES.find((h) => h.id === selectedHippoId) ?? HIPPODROMES[0]
    )
  );
  const [customDistance, setCustomDistance] = useState<number>(1600);
  const [customDifficulty, setCustomDifficulty] = useState<number>(0.8);

  // Build map nodes with Regional Mastery stats + Career stages
  const hippodromeNodes = useMemo(() => {
    return HIPPODROMES.map((hippo) => {
      const stages = CAREER_STAGES.filter((s) => s.hippodromeId === hippo.id);
      const regProg = getRegionalProgress(save, hippo.id);
      const regWins = Object.values(regProg.races).filter((r) => r.wins > 0).length;
      const lat = hippo.coords?.lat ?? 39.9;
      const lon = hippo.coords?.lon ?? 32.8;
      const base = projectTR(lat, lon);
      let dx = 0;
      let dy = 0;
      let labelPos: 'top' | 'bottom' | 'left' | 'right' = 'bottom';

      if (hippo.id === 'veliefendi') {
        dx = -17;
        dy = 9;
        labelPos = 'left';
      } else if (hippo.id === 'final_arena') {
        dx = 17;
        dy = -14;
        labelPos = 'top';
      } else if (hippo.id === 'kartepe') {
        dx = 14;
        dy = 4;
        labelPos = 'right';
      } else if (hippo.id === 'osmangazi') {
        dx = -4;
        dy = 13;
        labelPos = 'bottom';
      } else if (hippo.id === 'elazig') {
        labelPos = 'top';
      } else if (hippo.id === 'diyarbakir') {
        dx = 10;
        dy = 4;
        labelPos = 'right';
      }

      const unlocked = stages.some((s) => s.level <= save.highestUnlockedStage);
      const allTrophiesWon =
        stages.length > 0 && stages.every((s) => Boolean(save.clearedStages[s.level]?.trophyWon));
      const anyCleared = stages.some((s) => Boolean(save.clearedStages[s.level]));
      const primaryStage =
        stages.find((s) => s.level === selectedLevel) ??
        stages.find((s) => s.level <= save.highestUnlockedStage) ??
        stages[0];

      return {
        hippo,
        stages,
        primaryStage,
        regProg,
        regWins,
        x: base.x + dx,
        y: base.y + dy,
        labelPos,
        unlocked,
        allTrophiesWon,
        anyCleared,
      };
    });
  }, [save, selectedLevel]);

  const totalRegionalWins = useMemo(
    () => hippodromeNodes.reduce((sum, n) => sum + n.regWins, 0),
    [hippodromeNodes]
  );

  const tourRoutePoints = useMemo(() => {
    return CAREER_STAGES.map((stage) => {
      const node = hippodromeNodes.find((n) => n.hippo.id === stage.hippodromeId);
      return node ? `${node.x},${node.y}` : '';
    })
      .filter(Boolean)
      .join(' ');
  }, [hippodromeNodes]);

  const selectedNode =
    hippodromeNodes.find((n) => n.hippo.id === selectedHippoId) ?? hippodromeNodes[0];
  const selectedHippo = selectedNode.hippo;
  const cityStages = selectedNode.stages;
  const activeStage =
    cityStages.find((s) => s.level === selectedLevel) ?? cityStages[0] ?? CAREER_STAGES[0];
  const stageUnlocked = activeStage.level <= save.highestUnlockedStage;
  const stageCleared = save.clearedStages[activeStage.level];
  const stageCat = getCategoryMeta(activeStage);

  const regionalRaces = useMemo(
    () => getRegionalRaces(selectedHippo.id),
    [selectedHippo.id]
  );
  const regionalProgress = selectedNode.regProg;
  const activeRegionalRace =
    regionalRaces.find((r) => r.tier === selectedRegionalTier) ?? regionalRaces[0];
  const regionalUnlocked =
    activeRegionalRace.tier <= regionalProgress.highestUnlockedTier;
  const regionalStat = regionalProgress.races[activeRegionalRace.tier];

  const effectiveSurface: SurfaceType =
    launchMode === 'regional'
      ? activeRegionalRace.surface
      : launchMode === 'career'
        ? activeStage.surface
        : customSurface;
  const effectiveDistance: number =
    launchMode === 'regional'
      ? activeRegionalRace.distanceMeters
      : launchMode === 'career'
        ? activeStage.distanceMeters
        : customDistance;
  const seasonalRoll = useMemo(
    () => rollSeasonalWeather(selectedHippo.id, season, kuraSeed),
    [selectedHippo.id, season, kuraSeed]
  );

  const officialWeather: WeatherType =
    launchMode === 'regional'
      ? activeRegionalRace.weather
      : launchMode === 'career'
        ? activeStage.weather
        : 'sunny';
  const effectiveWeather: WeatherType = seasonalRoll.weather;
  const effectiveTrackCondition: TrackConditionType = seasonalRoll.trackCondition;
  const effectiveDifficulty: number =
    launchMode === 'regional'
      ? activeRegionalRace.aiDifficulty
      : launchMode === 'career'
        ? activeStage.aiDifficulty
        : customDifficulty;

  const rewardMult = computePreferenceRewardMultiplier(
    stakesTier,
    effectiveWeather,
    officialWeather,
    effectiveTrackCondition
  );

  const perf = useMemo(
    () =>
      evaluatePerformanceScore({
        horse: activeHorse,
        upgrades: horseUpgrades,
        hippodrome: selectedHippo,
        surface: effectiveSurface,
        distanceMeters: effectiveDistance,
        weather: effectiveWeather,
        trackCondition: effectiveTrackCondition,
        aiDifficulty: effectiveDifficulty,
        stageLevel:
          launchMode === 'career'
            ? activeStage.level
            : launchMode === 'regional'
              ? activeRegionalRace.tier
              : undefined,
        careerTier: save.highestUnlockedStage,
        stakesTier,
        gatePreference: 'auto',
      }),
    [
      activeHorse,
      horseUpgrades,
      selectedHippo,
      effectiveSurface,
      effectiveDistance,
      effectiveWeather,
      effectiveTrackCondition,
      effectiveDifficulty,
      launchMode,
      activeStage.level,
      activeRegionalRace.tier,
      save.highestUnlockedStage,
      stakesTier,
    ]
  );

  const baseFirstTokens =
    launchMode === 'regional'
      ? activeRegionalRace.rewardTokens +
        (activeRegionalRace.tier >= 5 && !(regionalStat && regionalStat.wins > 0) ? 55 : 0)
      : launchMode === 'career'
        ? (activeStage.purseTokens ?? 80) + (stageCleared?.trophyWon ? 0 : 55)
        : 65;
  const previewFirstTokens = Math.round(baseFirstTokens * rewardMult);
  const previewSecondTokens = Math.round(
    (launchMode === 'regional'
      ? Math.round(activeRegionalRace.rewardTokens * 0.62)
      : launchMode === 'career'
        ? Math.round((activeStage.purseTokens ?? 80) * 0.62)
        : 40) * rewardMult
  );
  const previewXpEst = Math.round(
    (launchMode === 'regional'
      ? activeRegionalRace.rewardXp + 85
      : launchMode === 'career'
        ? 115 + activeStage.level * 6
        : 95) * rewardMult
  );

  const handleSelectCityNode = (hippoId: string) => {
    const node = hippodromeNodes.find((n) => n.hippo.id === hippoId);
    if (!node) return;
    setSelectedHippoId(hippoId);
    setSelectedRegionalTier(node.regProg.highestUnlockedTier);

    const matchingStages = node.stages;
    const preferredStage =
      matchingStages.find((s) => s.level === save.highestUnlockedStage) ??
      [...matchingStages].reverse().find((s) => s.level <= save.highestUnlockedStage) ??
      matchingStages[0];
    if (preferredStage) {
      setSelectedLevel(preferredStage.level);
      setCustomSurface(preferredStage.surface);
      setCustomDistance(preferredStage.distanceMeters);
    }
    if (launchMode === 'career' && !preferredStage) {
      setLaunchMode('regional');
    }
  };

  const handleSelectStageCard = (stage: CareerStage) => {
    setSelectedHippoId(stage.hippodromeId);
    setSelectedLevel(stage.level);
    setLaunchMode('career');
    setCustomSurface(stage.surface);
    setCustomDistance(stage.distanceMeters);
  };

  const filteredStages = CAREER_STAGES.filter((s) => {
    if (filter === 'all') return true;
    if (filter === 'grup') {
      return (
        s.raceCategory === 'grup_1' ||
        s.raceCategory === 'grup_2' ||
        s.raceCategory === 'grup_3'
      );
    }
    return s.raceCategory === filter;
  });

  const isFilterDimmed = (stages: CareerStage[]): boolean => {
    if (filter === 'all') return false;
    return !stages.some((s) =>
      filter === 'grup'
        ? s.raceCategory === 'grup_1' ||
          s.raceCategory === 'grup_2' ||
          s.raceCategory === 'grup_3'
        : s.raceCategory === filter
    );
  };

  const buildPreferences = (): MapRacePreferences => ({
    gatePreference: 'auto',
    stakesTier,
    tacticalBriefing,
    opponentCount,
    weatherOverride: effectiveWeather,
    season,
    rolledWeather: effectiveWeather,
    trackCondition: effectiveTrackCondition,
    kuraSeed,
    surfaceOverride: effectiveSurface,
    distanceOverride: effectiveDistance,
  });

  const handleLaunchFromMap = () => {
    const prefs = buildPreferences();
    if (launchMode === 'regional') {
      if (!regionalUnlocked) return;
      onStartRegionalRace(activeRegionalRace, prefs);
    } else if (launchMode === 'career') {
      if (!stageUnlocked) return;
      onStartCareerStage(activeStage, prefs);
    } else {
      onStartCityRace({
        hippodromeId: selectedHippo.id,
        raceName: `${selectedHippo.city} Özel Kupası`,
        surface: effectiveSurface,
        distanceMeters: effectiveDistance,
        weather: effectiveWeather,
        difficulty: effectiveDifficulty,
        preferences: prefs,
      });
    }
  };

  const verdictColor =
    perf.verdict === 'favori'
      ? 'text-emerald-700'
      : perf.verdict === 'rekabetci'
        ? 'text-amber-700'
        : 'text-rose-700';

  const trackPreviewSrc = useMemo(
    () =>
      renderHippodromeMenuIcon(selectedHippo, {
        surface: effectiveSurface,
        width: 240,
        height: 150,
      }),
    [selectedHippo, effectiveSurface]
  );

  const launchBlocked =
    (launchMode === 'regional' && !regionalUnlocked) ||
    (launchMode === 'career' && !stageUnlocked);

  const CAREER_PER_PAGE = 6;
  const totalCareerPages = Math.max(1, Math.ceil(filteredStages.length / CAREER_PER_PAGE));
  const safeCareerPage = Math.min(careerPage, totalCareerPages - 1);
  const pagedCareerStages = filteredStages.slice(
    safeCareerPage * CAREER_PER_PAGE,
    safeCareerPage * CAREER_PER_PAGE + CAREER_PER_PAGE
  );

  return (
    <div className="anim-screen-enter w-full min-h-[100dvh] lg:h-[100dvh] clay-screen-bg text-slate-800 p-2.5 sm:p-4 overflow-x-hidden overflow-y-auto lg:overflow-hidden flex flex-col">
      <div className="max-w-[1440px] w-full flex-1 lg:h-full mx-auto flex flex-col gap-3 min-h-0 lg:overflow-hidden">
        {/* Top Clay Console Header */}
        <header className="shrink-0 clay-card px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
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
              <h1 className="font-display-turf font-black italic text-base sm:text-2xl text-slate-900 leading-tight">
                TÜRKİYE HİPODROM HARİTASI & BÖLGE LİGİ
              </h1>
              <p className="text-[11px] font-semibold text-slate-500 mt-0.5 hidden sm:block">
                Şehir pinine tıkla, kolaydan zorluya 10 bölge yarışını fethet · [Q / E] Konsol Sekmesi
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
            <div className="clay-card-soft px-2.5 py-1.5 rounded-xl font-bold text-slate-700">
              Bölge: <strong className="text-emerald-700">{totalRegionalWins}/110</strong>
            </div>
            <div className="clay-card-soft px-2.5 py-1.5 rounded-xl font-bold text-slate-700">
              Kupa:{' '}
              <strong className="text-sky-700">
                {Object.values(save.clearedStages).filter((c) => c.trophyWon).length}/{CAREER_STAGES.length}
              </strong>
            </div>
            <div className="hidden sm:flex clay-btn-amber px-3 py-1.5 rounded-xl items-center gap-1.5 font-extrabold">
              <Coins className="w-4 h-4" />
              <span>{save.tokens ?? 0}</span>
            </div>
          </div>
        </header>

        {/* Main Split: Cartographic Map (Left) + Clay Console Tabbed Inspector (Right) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:overflow-hidden">
          {/* LEFT: Enhanced Cartographic Turkey Map */}
          <section className="lg:col-span-6 xl:col-span-7 clay-card p-3 sm:p-3.5 flex flex-col gap-2.5 min-h-[380px] lg:min-h-0 lg:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                <span>11 Hipodrom Şehri · Şehir Pinine Dokun</span>
              </div>
              <div className="hidden sm:flex items-center gap-3 text-[11px] font-semibold text-slate-600">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Bölge (X/10)
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Seçili Pist
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Final Arena
                </span>
              </div>
            </div>

            <div className="relative flex-1 min-h-[220px] lg:min-h-0 clay-inset-dark rounded-2xl overflow-hidden flex items-center justify-center p-1">
              <svg viewBox="0 0 920 420" preserveAspectRatio="xMidYMid meet" className="w-full h-full max-h-full block select-none">
                <defs>
                  <linearGradient id="trAnatoliaGrad" x1="0" y1="0" x2="1" y2="0.85">
                    <stop offset="0%" stopColor="#142940" />
                    <stop offset="48%" stopColor="#19334d" />
                    <stop offset="100%" stopColor="#21384f" />
                  </linearGradient>
                  <radialGradient id="trBasinGlow" cx="50%" cy="48%" r="68%">
                    <stop offset="0%" stopColor="#0b1a2d" />
                    <stop offset="100%" stopColor="#04080f" />
                  </radialGradient>
                  <filter id="pinGlow" x="-45%" y="-45%" width="190%" height="190%">
                    <feDropShadow dx="0" dy="0" stdDeviation="3.5" floodColor="#f59e0b" floodOpacity="0.65" />
                  </filter>
                </defs>

                <rect x="0" y="0" width="920" height="420" fill="url(#trBasinGlow)" />

                {[90, 170, 250, 330, 410, 490, 570, 650, 730, 810].map((gx) => (
                  <line key={gx} x1={gx} y1={0} x2={gx} y2={420} stroke="#0f2034" strokeWidth="0.65" />
                ))}
                {[60, 120, 180, 240, 300, 360].map((gy) => (
                  <line key={gy} x1={0} y1={gy} x2={920} y2={gy} stroke="#0f2034" strokeWidth="0.65" />
                ))}

                <g transform="translate(866, 48)" opacity="0.6">
                  <circle cx="0" cy="0" r="18" fill="none" stroke="#35516e" strokeWidth="1" />
                  <line x1="0" y1="-22" x2="0" y2="22" stroke="#476c91" strokeWidth="1" />
                  <line x1="-22" y1="0" x2="22" y2="0" stroke="#476c91" strokeWidth="1" />
                  <polygon points="0,-16 3.5,-3 0,-5 -3.5,-3" fill="#f59e0b" />
                  <text x="0" y="-24" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fbbf24">
                    K
                  </text>
                </g>

                <g transform="translate(64, 392)" opacity="0.72">
                  <line x1="0" y1="0" x2="72" y2="0" stroke="#64748b" strokeWidth="1.5" />
                  <line x1="0" y1="-4" x2="0" y2="3" stroke="#64748b" strokeWidth="1.5" />
                  <line x1="72" y1="-4" x2="72" y2="3" stroke="#64748b" strokeWidth="1.5" />
                  <text x="36" y="-6" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#94a3b8">
                    250 KM
                  </text>
                </g>

                <text x="460" y="32" fill="#3b5875" fontSize="12" fontWeight="800" letterSpacing="8" textAnchor="middle">
                  KARADENİZ
                </text>
                <text x="38" y="270" fill="#3b5875" fontSize="10.5" fontWeight="800" letterSpacing="4" transform="rotate(-85 38 270)">
                  EGE DENİZİ
                </text>
                <text x="325" y="404" fill="#3b5875" fontSize="12" fontWeight="800" letterSpacing="8" textAnchor="middle">
                  AKDENİZ
                </text>

                <polygon
                  points={coordsToSvgPoints(THRACE_COAST)}
                  fill="url(#trAnatoliaGrad)"
                  stroke="#4b7096"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <polygon
                  points={coordsToSvgPoints(ANATOLIA_COAST)}
                  fill="url(#trAnatoliaGrad)"
                  stroke="#4b7096"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />

                <polyline
                  points={coordsToSvgPoints(TAURUS_CONTOUR)}
                  fill="none"
                  stroke="#2a4c6d"
                  strokeWidth="1.35"
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
                <polyline
                  points={coordsToSvgPoints(PONTIC_CONTOUR)}
                  fill="none"
                  stroke="#2a4c6d"
                  strokeWidth="1.35"
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />

                {[RIVER_KIZILIRMAK, RIVER_SAKARYA, RIVER_FIRAT, RIVER_DICLE].map((river, idx) => (
                  <polyline
                    key={idx}
                    points={coordsToSvgPoints(river)}
                    fill="none"
                    stroke="#38bdf8"
                    strokeOpacity="0.22"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}

                <polygon points={coordsToSvgPoints(LAKE_VAN)} fill="#071525" stroke="#3b6388" strokeWidth="1" strokeLinejoin="round" />
                <polygon points={coordsToSvgPoints(LAKE_TUZ)} fill="#071525" stroke="#3b6388" strokeWidth="0.9" strokeLinejoin="round" />
                <polygon points={coordsToSvgPoints(LAKE_BEYSEHIR)} fill="#071525" stroke="#3b6388" strokeWidth="0.8" strokeLinejoin="round" />

                {REGION_LABELS.map((reg) => {
                  const pt = projectTR(reg.lat, reg.lon);
                  return (
                    <text
                      key={reg.name}
                      x={pt.x}
                      y={pt.y}
                      fill="#517191"
                      fillOpacity="0.52"
                      fontSize="8.5"
                      fontWeight="800"
                      letterSpacing="2"
                      textAnchor="middle"
                    >
                      {reg.name}
                    </text>
                  );
                })}

                <polyline
                  points={tourRoutePoints}
                  fill="none"
                  stroke="#f59e0b"
                  strokeOpacity="0.32"
                  strokeWidth="1.7"
                  strokeDasharray="5 4"
                />

                {hippodromeNodes.map((node) => {
                  const isSelected = node.hippo.id === selectedHippoId;
                  const dimmed = isFilterDimmed(node.stages);
                  const catMeta = node.primaryStage
                    ? getCategoryMeta(node.primaryStage)
                    : { pinColor: '#38bdf8' };

                  const ringRadius = isSelected ? 15.5 : 13.5;
                  const circumference = 2 * Math.PI * ringRadius;
                  const winsRatio = Math.min(1, Math.max(0, node.regWins / 10));
                  const dashLen = circumference * winsRatio;

                  const labelX =
                    node.labelPos === 'left'
                      ? node.x - 19
                      : node.labelPos === 'right'
                        ? node.x + 19
                        : node.x;
                  const labelY =
                    node.labelPos === 'top'
                      ? node.y - 19
                      : node.labelPos === 'bottom'
                        ? node.y + 24
                        : node.y + 3.5;
                  const textAnchor =
                    node.labelPos === 'left'
                      ? 'end'
                      : node.labelPos === 'right'
                        ? 'start'
                        : 'middle';

                  return (
                    <g
                      key={node.hippo.id}
                      onClick={() => {
                        playUiSound('nav', 0.4, false);
                        handleSelectCityNode(node.hippo.id);
                      }}
                      className="cursor-pointer"
                      style={{ opacity: dimmed ? 0.28 : 1 }}
                    >
                      <circle cx={node.x} cy={node.y} r="24" fill="transparent" />

                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={ringRadius}
                        fill="none"
                        stroke={isSelected ? '#fbbf24' : '#1e354f'}
                        strokeOpacity={isSelected ? 0.38 : 0.85}
                        strokeWidth={isSelected ? 2.4 : 2}
                      />

                      {node.regWins > 0 && (
                        <circle
                          cx={node.x}
                          cy={node.y}
                          r={ringRadius}
                          fill="none"
                          stroke={node.regWins >= 10 ? '#fbbf24' : '#34d399'}
                          strokeWidth={isSelected ? 2.8 : 2.3}
                          strokeDasharray={`${dashLen.toFixed(1)} ${circumference.toFixed(1)}`}
                          strokeLinecap="round"
                          transform={`rotate(-90 ${node.x} ${node.y})`}
                        />
                      )}

                      <circle
                        cx={node.x}
                        cy={node.y}
                        r={isSelected ? 10.5 : 8.5}
                        fill={
                          isSelected
                            ? '#f59e0b'
                            : node.regWins >= 10
                              ? '#10b981'
                              : catMeta.pinColor
                        }
                        stroke={isSelected ? '#ffffff' : '#08101c'}
                        strokeWidth={isSelected ? 2.2 : 1.5}
                        filter={isSelected ? 'url(#pinGlow)' : undefined}
                      />

                      <text
                        x={node.x}
                        y={node.y + 3.2}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="900"
                        fill="#090d16"
                      >
                        {node.regWins >= 10 ? '★' : node.regWins}
                      </text>

                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor={textAnchor}
                        fontSize="10"
                        fontWeight={isSelected ? '800' : '600'}
                        fill={isSelected ? '#fde68a' : '#dbeafe'}
                      >
                        {node.hippo.city === 'İstanbul Boğazı'
                          ? 'Boğaziçi'
                          : node.hippo.city.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Selected Hippodrome Compact Spotlight + Mode Selector */}
            <div className="shrink-0 clay-card-soft p-2.5 flex items-center gap-3">
              <div className="hidden sm:block w-28 h-16 rounded-2xl overflow-hidden border-2 border-white shadow-sm bg-[#09111d] shrink-0">
                <img
                  src={trackPreviewSrc}
                  alt={`${selectedHippo.name} 3D pist önizleme`}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-extrabold text-amber-700">{selectedHippo.city}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-bold text-slate-900 truncate">{selectedHippo.name}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono text-emerald-700 tabular-nums font-extrabold">
                    {selectedNode.regWins}/10 Zafer
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      playUiSound('tab', 0.4, false);
                      setLaunchMode('regional');
                      setRightTab('races');
                    }}
                    className={`clay-press min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap ${
                      launchMode === 'regional'
                        ? 'clay-btn-amber'
                        : 'clay-btn-cream text-amber-800'
                    }`}
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Bölge Ligi (10)</span>
                  </button>

                  {cityStages.map((st) => {
                    const stUnlocked = st.level <= save.highestUnlockedStage;
                    const stCleared = save.clearedStages[st.level];
                    const active = launchMode === 'career' && activeStage.level === st.level;
                    return (
                      <button
                        key={st.level}
                        type="button"
                        onClick={() => {
                          playUiSound('tab', 0.4, false);
                          setSelectedLevel(st.level);
                          setLaunchMode('career');
                          setRightTab('races');
                        }}
                        className={`clay-press min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap ${
                          active
                            ? 'clay-btn-sky'
                            : stCleared?.trophyWon
                              ? 'bg-emerald-100 border-2 border-emerald-300 text-emerald-800'
                              : stCleared
                                ? 'bg-sky-100 border-2 border-sky-300 text-sky-800'
                                : 'clay-btn-cream text-slate-700'
                        }`}
                      >
                        {stCleared?.trophyWon ? (
                          <Trophy className="w-3.5 h-3.5 text-amber-600" />
                        ) : stCleared ? (
                          <Check className="w-3.5 h-3.5 text-sky-700" />
                        ) : !stUnlocked ? (
                          <Lock className="w-3.5 h-3.5 opacity-70" />
                        ) : null}
                        <span>Etap {st.level}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      playUiSound('tab', 0.4, false);
                      setLaunchMode('city_custom');
                      setRightTab('races');
                    }}
                    className={`clay-press min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap ${
                      launchMode === 'city_custom'
                        ? 'clay-btn-emerald'
                        : 'clay-btn-cream text-emerald-800'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Özel Pist</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* RIGHT: Clay Console 3-Tab Race Inspector & Launch Dock */}
          <aside className="lg:col-span-6 xl:col-span-5 clay-card p-3 sm:p-3.5 flex flex-col gap-2.5 min-h-[480px] lg:min-h-0 lg:overflow-hidden">
            {/* Race Identity Header */}
            <div className="shrink-0 border-b-2 border-sky-100 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <span
                  className={`font-extrabold ${
                    launchMode === 'regional'
                      ? getTierVisualStyle(activeRegionalRace.tier).text
                      : launchMode === 'career'
                        ? stageCat.textColor
                        : 'text-emerald-700'
                  }`}
                >
                  {launchMode === 'regional'
                    ? `${selectedHippo.city.toUpperCase()} · SEVİYE ${activeRegionalRace.tier}/10 (${activeRegionalRace.difficultyLabel})`
                    : launchMode === 'career'
                      ? `ETAP ${activeStage.level} · ${stageCat.code} ${stageCat.label}`
                      : `${selectedHippo.city} · Serbest Şehir Koşusu`}
                </span>
                <span className="font-mono font-bold text-slate-600 tabular-nums shrink-0">
                  {effectiveDistance}m · {SURFACE_TR[effectiveSurface]} · {WEATHER_TR[effectiveWeather]}
                </span>
              </div>
              <h2 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 mt-0.5 leading-tight truncate">
                {launchMode === 'regional'
                  ? activeRegionalRace.raceName
                  : launchMode === 'career'
                    ? activeStage.raceName
                    : `${selectedHippo.city} Özel Kupası`}
              </h2>
            </div>

            {/* L1 / R1 Clay Inspector Tab Strip */}
            <div className="shrink-0 clay-inset p-1 rounded-2xl flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const order: MapRightTab[] = ['races', 'prefs', 'matchup'];
                  playUiSound('tab', 0.4, false);
                  setRightTab((prev) => order[(order.indexOf(prev) + 2) % order.length]);
                }}
                className="hidden sm:flex clay-btn-cream clay-press min-h-[38px] px-2.5 rounded-xl text-[10px] font-mono font-extrabold text-slate-700 items-center gap-0.5 shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>L1</span>
              </button>

              <div className="flex-1 min-w-0 grid grid-cols-3 gap-1">
                {(
                  [
                    {
                      id: 'races',
                      label:
                        launchMode === 'regional'
                          ? 'Bölge 10 Yarış'
                          : launchMode === 'career'
                            ? '12 Etap Turu'
                            : 'Özel Pist Ayarı',
                    },
                    { id: 'prefs', label: 'Pist & İklim' },
                    { id: 'matchup', label: 'Güç & Analiz' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (rightTab !== t.id) {
                        playUiSound('tab', 0.4, false);
                        setRightTab(t.id);
                      }
                    }}
                    className={`clay-press min-h-[38px] min-w-0 px-1.5 sm:px-2 py-1 rounded-xl text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap truncate ${
                      rightTab === t.id
                        ? 'clay-btn-amber'
                        : 'clay-btn-cream text-slate-700'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  const order: MapRightTab[] = ['races', 'prefs', 'matchup'];
                  playUiSound('tab', 0.4, false);
                  setRightTab((prev) => order[(order.indexOf(prev) + 1) % order.length]);
                }}
                className="hidden sm:flex clay-btn-cream clay-press min-h-[38px] px-2.5 rounded-xl text-[10px] font-mono font-extrabold text-slate-700 items-center gap-0.5 shrink-0"
              >
                <span>R1</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* TAB BODY */}
            <div key={`${rightTab}-${launchMode}`} className="anim-tab-panel flex-1 min-h-0 lg:overflow-hidden flex flex-col">
              {rightTab === 'races' && launchMode === 'regional' && (
                <div className="h-full grid grid-cols-1 sm:grid-cols-2 lg:grid-rows-5 gap-2 lg:overflow-hidden">
                  {regionalRaces.map((race) => {
                    const unlocked = race.tier <= regionalProgress.highestUnlockedTier;
                    const stat = regionalProgress.races[race.tier];
                    const won = Boolean(stat && stat.wins > 0);
                    const isSelected = activeRegionalRace.tier === race.tier;
                    const styleMeta = getTierVisualStyle(race.tier);

                    return (
                      <button
                        key={race.id}
                        type="button"
                        onClick={() => {
                          playUiSound('nav', 0.35, false);
                          setSelectedRegionalTier(race.tier);
                        }}
                        className={`clay-press px-3 py-2 rounded-2xl text-left flex flex-col justify-between min-h-[54px] lg:min-h-0 overflow-hidden ${
                          isSelected
                            ? 'clay-btn-amber'
                            : unlocked
                              ? 'clay-card-soft hover:brightness-[1.02]'
                              : 'clay-inset opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-[10px] font-mono font-extrabold flex items-center gap-1.5 truncate ${isSelected ? 'text-amber-950' : styleMeta.text}`}>
                            <span className={`w-2 h-2 rounded-full shrink-0 ${styleMeta.dotColor}`} />
                            <span>S{race.tier} · {race.difficultyLabel}</span>
                          </span>
                          {won ? (
                            <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          ) : stat ? (
                            <Check className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          ) : !unlocked ? (
                            <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          ) : (
                            <span className={`text-[10px] font-mono font-bold ${isSelected ? 'text-amber-950' : 'text-amber-700'}`}>
                              +{race.rewardTokens}
                            </span>
                          )}
                        </div>
                        <div className="font-display-turf font-black italic text-sm text-slate-900 leading-tight truncate">
                          {race.raceName}
                        </div>
                        <div className={`flex items-center justify-between text-[10px] font-mono tabular-nums ${isSelected ? 'text-amber-950/85 font-semibold' : 'text-slate-600'}`}>
                          <span>{race.distanceMeters}m · {SURFACE_TR[race.surface]}</span>
                          <span>%{Math.round(race.aiDifficulty * 100)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {rightTab === 'races' && launchMode === 'career' && (
                <div className="h-full flex flex-col gap-2 lg:overflow-hidden">
                  <div className="shrink-0 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
                      {(
                        [
                          { id: 'all', label: `Tümü (${CAREER_STAGES.length})` },
                          { id: 'acik', label: 'A2–A3' },
                          { id: 'grup', label: 'G1–G3' },
                          { id: 'enternasyonal', label: 'INT' },
                        ] as { id: MapFilter; label: string }[]
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            playUiSound('tab', 0.35, false);
                            setFilter(f.id);
                            setCareerPage(0);
                          }}
                          className={`clay-press min-h-[34px] px-2.5 rounded-xl text-[10.5px] font-extrabold whitespace-nowrap ${
                            filter === f.id
                              ? 'clay-btn-amber'
                              : 'clay-btn-cream text-slate-700'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    {totalCareerPages > 1 && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={safeCareerPage === 0}
                          onClick={() => {
                            playUiSound('tab', 0.35, false);
                            setCareerPage((p) => Math.max(0, p - 1));
                          }}
                          className="clay-btn-cream clay-press min-h-[34px] px-2 rounded-xl disabled:opacity-40"
                        >
                          <ChevronLeft className="w-3.5 h-3.5 text-amber-600" />
                        </button>
                        <span className="font-mono text-[10.5px] font-bold text-slate-700 px-1">
                          {safeCareerPage + 1}/{totalCareerPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeCareerPage >= totalCareerPages - 1}
                          onClick={() => {
                            playUiSound('tab', 0.35, false);
                            setCareerPage((p) => Math.min(totalCareerPages - 1, p + 1));
                          }}
                          className="clay-btn-cream clay-press min-h-[34px] px-2 rounded-xl disabled:opacity-40"
                        >
                          <ChevronRight className="w-3.5 h-3.5 text-amber-600" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-rows-3 gap-2 lg:overflow-hidden">
                    {pagedCareerStages.map((stage) => {
                      const unlocked = stage.level <= save.highestUnlockedStage;
                      const cleared = save.clearedStages[stage.level];
                      const hippo = HIPPODROMES.find((h) => h.id === stage.hippodromeId) ?? HIPPODROMES[0];
                      const cat = getCategoryMeta(stage);
                      const isSelected = selectedLevel === stage.level;

                      return (
                        <button
                          key={stage.level}
                          type="button"
                          onClick={() => {
                            playUiSound('nav', 0.35, false);
                            handleSelectStageCard(stage);
                          }}
                          className={`clay-press p-2.5 rounded-2xl text-left flex flex-col justify-between min-h-[82px] lg:min-h-0 overflow-hidden ${
                            isSelected
                              ? 'clay-btn-amber'
                              : unlocked
                                ? 'clay-card-soft hover:brightness-[1.02]'
                                : 'clay-inset opacity-60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1 text-[10px] font-mono">
                                <span className={`font-extrabold ${isSelected ? 'text-amber-950' : 'text-amber-700'}`}>E{stage.level}</span>
                                <span className={`font-extrabold ${isSelected ? 'text-amber-950' : cat.textColor}`}>{cat.code}</span>
                                <span className={`truncate ${isSelected ? 'text-amber-950/80' : 'text-slate-600'}`}>{hippo.city}</span>
                              </div>
                              <div className="font-display-turf font-black italic text-base text-slate-900 truncate mt-0.5">
                                {stage.raceName}
                              </div>
                            </div>
                            {cleared?.trophyWon ? (
                              <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
                            ) : cleared ? (
                              <Check className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : !unlocked ? (
                              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : null}
                          </div>

                          <div className={`flex items-center justify-between text-[10px] font-mono border-t pt-1 ${isSelected ? 'border-amber-700/20 text-amber-950' : 'border-sky-100 text-slate-600'}`}>
                            <span>{stage.distanceMeters}m · {SURFACE_TR[stage.surface]}</span>
                            <span className={`font-extrabold ${isSelected ? 'text-amber-950' : 'text-amber-700'}`}>+{stage.purseTokens ?? 70}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {rightTab === 'races' && launchMode === 'city_custom' && (
                <div className="h-full clay-card-soft p-3.5 flex flex-col justify-between gap-3 text-xs lg:overflow-hidden">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-emerald-700 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-4 h-4" />
                      {selectedHippo.city} Özel Pist & Mesafe Ayarı
                    </span>
                    <span className="font-mono font-bold text-slate-600 tabular-nums">
                      Zorluk %{Math.round(customDifficulty * 100)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['turf', 'dirt', 'synthetic'] as SurfaceType[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setCustomSurface(s)}
                        className={`clay-press min-h-[44px] rounded-xl font-extrabold ${
                          customSurface === s
                            ? 'clay-btn-emerald'
                            : 'clay-btn-cream text-slate-700'
                        }`}
                      >
                        {SURFACE_TR[s]}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-slate-600">Yarış Mesafesi</span>
                      <select
                        value={customDistance}
                        onChange={(e) => setCustomDistance(Number(e.target.value))}
                        aria-label="Özel yarış mesafesi"
                        className="min-h-[44px] px-3 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-mono font-bold shadow-sm"
                      >
                        {[1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400, 2600].map((d) => (
                          <option key={d} value={d}>
                            {d} Metre
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-slate-600">Rakip Zorluğu</span>
                      <select
                        value={customDifficulty}
                        onChange={(e) => setCustomDifficulty(Number(e.target.value))}
                        aria-label="Özel yarış zorluğu"
                        className="min-h-[44px] px-3 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                      >
                        <option value={0.6}>Orta Tempo (%60)</option>
                        <option value={0.75}>Zorlu (%75)</option>
                        <option value={0.85}>Usta (%85)</option>
                        <option value={0.95}>Şampiyon (%95)</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed font-medium">
                    {selectedHippo.description} · Kulvar Genişliği {selectedHippo.trackWidth}m · Viraj Yarıçapı{' '}
                    {selectedHippo.turnRadius}m
                  </p>
                </div>
              )}

              {rightTab === 'prefs' && (
                <div className="h-full flex flex-col justify-between gap-2.5 lg:overflow-hidden text-xs">
                  {/* Active Team Quick Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                        <span>Safkan</span>
                      </span>
                      <select
                        value={activeHorse.id}
                        onChange={(e) => onSelectTeam(e.target.value, activeJockey.id)}
                        className="min-h-[42px] px-2.5 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                      >
                        {HORSES.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} ({h.stats.speed}H/{h.stats.stamina}D)
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-sky-600" />
                        <span>Jokey</span>
                      </span>
                      <select
                        value={activeJockey.id}
                        onChange={(e) => onSelectTeam(activeHorse.id, e.target.value)}
                        className="min-h-[42px] px-2.5 py-1.5 rounded-xl bg-white border-2 border-sky-200 text-slate-900 font-bold shadow-sm"
                      >
                        {JOCKEYS.map((j) => (
                          <option key={j.id} value={j.id}>
                            {j.name} ({j.specialtyLabel})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Stakes Tier */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold text-slate-800 flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-amber-600" />
                        Yarış İddiası
                      </span>
                      <span className="font-mono text-amber-700 font-extrabold tabular-nums">
                        Çarpan {rewardMult.toFixed(2)}×
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {STAKES_OPTIONS.map((opt) => {
                        const active = stakesTier === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setStakesTier(opt.id)}
                            className={`clay-press min-h-[44px] px-2.5 py-1.5 rounded-xl text-left flex flex-col justify-center ${
                              active
                                ? 'clay-btn-amber'
                                : 'clay-card-soft text-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10.5px] font-extrabold">
                              <span className="truncate">{opt.label.split(' ')[0]}</span>
                              <span className={`font-mono ${active ? 'text-amber-950' : 'text-amber-700'}`}>{opt.multLabel}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Random Gate Kura */}
                  <div className="clay-card-soft p-2.5 rounded-2xl flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold text-slate-900 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        <span>Start Kulvar Kurası (1–{opponentCount + 1})</span>
                      </div>
                      <span className="text-[10.5px] text-slate-600 font-mono tabular-nums">
                        Kura #{kuraSeed}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setKuraSeed((s) => ((s * 1664525 + 1013904223) >>> 0) % 89000 + 10000)
                      }
                      className="clay-btn-sky clay-press min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Kura Yenile</span>
                    </button>
                  </div>

                  {/* Tactical Start & Pace Briefing */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-emerald-600" />
                      Koşu Taktiği
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {TACTIC_OPTIONS.map((t) => {
                        const active = tacticalBriefing === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setTacticalBriefing(t.id)}
                            className={`clay-press min-h-[40px] px-2 py-1 rounded-xl text-center flex flex-col items-center justify-center ${
                              active
                                ? 'clay-btn-emerald'
                                : 'clay-btn-cream text-slate-700'
                            }`}
                          >
                            <span className="text-[10.5px] font-extrabold truncate">{t.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Seasonal Climate & Field Size */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-8 flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-extrabold text-slate-800 flex items-center gap-1">
                          <Thermometer className="w-3.5 h-3.5 text-amber-600" />
                          Mevsim & İklim
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setKuraSeed((s) => ((s * 22695477 + 1) >>> 0) % 89000 + 10000)
                          }
                          className="text-[10.5px] font-extrabold text-amber-700 hover:text-amber-800 flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Hava Çek</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {SEASON_LIST.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSeason(s)}
                            className={`clay-press min-h-[34px] px-1 rounded-xl text-[10px] font-extrabold ${
                              season === s
                                ? 'clay-btn-amber'
                                : 'clay-btn-cream text-slate-700'
                            }`}
                          >
                            {SEASON_LABELS[s]}
                          </button>
                        ))}
                      </div>
                      <div className="clay-inset px-2.5 py-1.5 rounded-xl flex items-center justify-between text-[10.5px] font-semibold">
                        <span className="flex items-center gap-1 text-slate-800 truncate">
                          {effectiveWeather === 'heavy_rain' || effectiveWeather === 'light_rain' ? (
                            <CloudRain className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                          ) : effectiveWeather === 'foggy' || effectiveWeather === 'overcast' ? (
                            <CloudFog className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          ) : effectiveWeather === 'night' ? (
                            <Moon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          ) : effectiveWeather === 'sunset' ? (
                            <Sunset className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                          ) : effectiveWeather === 'windy' ? (
                            <Wind className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          ) : (
                            <Sun className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          )}
                          {WEATHER_TR[effectiveWeather]} · {seasonalRoll.tempC}°C
                        </span>
                        <span className="font-extrabold text-sky-700 flex items-center gap-0.5 shrink-0">
                          <Droplets className="w-3.5 h-3.5" />
                          {TRACK_CONDITION_LABELS[effectiveTrackCondition]}
                        </span>
                      </div>
                    </div>

                    <div className="sm:col-span-4 flex flex-col gap-1">
                      <span className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-slate-600" />
                        Saha
                      </span>
                      <div className="grid grid-cols-3 gap-1 flex-1">
                        {[5, 7, 9].map((opp) => (
                          <button
                            key={opp}
                            type="button"
                            onClick={() => setOpponentCount(opp)}
                            className={`clay-press min-h-[38px] rounded-xl font-mono font-extrabold text-xs tabular-nums ${
                              opponentCount === opp
                                ? 'clay-btn-amber'
                                : 'clay-btn-cream text-slate-700'
                            }`}
                          >
                            {opp + 1}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {rightTab === 'matchup' && (
                <div className="h-full flex flex-col justify-between gap-2.5 lg:overflow-hidden text-xs">
                  <div className="clay-card-soft p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-800 flex items-center gap-1.5">
                        <Gauge className="w-4 h-4 text-amber-600" />
                        Eşleşme Gücü:{' '}
                        <strong className="font-mono text-slate-900 tabular-nums">{perf.overallScore}/100</strong>
                      </span>
                      <span className={`font-extrabold ${verdictColor}`}>{perf.verdictLabel}</span>
                    </div>

                    <div className="relative h-3 rounded-full clay-inset overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          perf.verdict === 'favori'
                            ? 'bg-emerald-500'
                            : perf.verdict === 'rekabetci'
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${perf.overallScore}%` }}
                      />
                      <div
                        className="absolute inset-y-0 w-0.5 bg-slate-900"
                        style={{ left: `${perf.difficultyThreshold}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-slate-600 tabular-nums">
                      <span>Rakip Ort: {perf.rivalAvgScore} · Zirve: {perf.topRivalScore}</span>
                      <span>Pist Eşiği: {perf.difficultyThreshold}</span>
                    </div>
                  </div>

                  {perf.tags.length > 0 && (
                    <div className="clay-card-soft p-3.5 flex flex-col gap-1.5">
                      <div className="text-[11px] font-extrabold text-slate-800">Pist & İklim Uyum Analizi</div>
                      <div className="flex flex-wrap gap-1.5">
                        {perf.tags.map((t, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold border ${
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
                    </div>
                  )}

                  <div className="clay-card-soft p-3.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="font-semibold text-slate-700">1. Ödül Tahmini</span>
                      <strong className="text-amber-700">+{previewFirstTokens} Jeton · ~{previewXpEst} XP</strong>
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-600">2. Sıra Ödülü</span>
                      <span className="font-bold text-slate-800">+{previewSecondTokens} Jeton</span>
                    </div>
                    <p className="text-[11px] font-medium text-slate-600 pt-1.5 border-t border-sky-100">
                      {perf.verdictNote}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Launch Race CTA */}
            <button
              type="button"
              disabled={launchBlocked}
              onClick={() => {
                playUiSound('confirm', 0.45, false);
                handleLaunchFromMap();
              }}
              className={`shrink-0 min-h-[50px] w-full px-5 py-2.5 font-display-turf text-xl sm:text-2xl font-black tracking-wide flex items-center justify-center gap-2 whitespace-nowrap ${
                !launchBlocked
                  ? 'clay-cushion-amber'
                  : 'clay-inset text-slate-500 cursor-not-allowed'
              }`}
            >
              {launchMode === 'regional' && !regionalUnlocked ? (
                <>
                  <Lock className="w-5 h-5" />
                  <span>SEVİYE {activeRegionalRace.tier} KİLİTLİ</span>
                </>
              ) : launchMode === 'career' && !stageUnlocked ? (
                <>
                  <Lock className="w-5 h-5" />
                  <span>ETAP {activeStage.level} KİLİTLİ</span>
                </>
              ) : (
                <>
                  <Play className="w-5 h-5 fill-current" />
                  <span>
                    {launchMode === 'regional'
                      ? `SEVİYE ${activeRegionalRace.tier} KOŞUSUNA ÇIK`
                      : launchMode === 'career'
                        ? `ETAP ${activeStage.level} YARIŞINA GİR`
                        : 'ÖZEL PİST KOŞUSUNA ÇIK'}
                  </span>
                </>
              )}
            </button>
          </aside>
        </div>
      </div>
    </div>
  );
};
