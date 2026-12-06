import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  Flag,
  Flame,
  Gamepad2,
  HeartHandshake,
  History,
  Info,
  Lock,
  Palette,
  Play,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Shuffle,
  Sliders,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { BreedType, Hippodrome, Race } from '../types';
import {
  buildGameRaceSnapshot,
  buildSyntheticGameRaceSnapshot,
  createSeededRng,
  parseTjkTextProgram,
} from '../services/gamePowerEngine';
import {
  initializeGameRaceStates,
  stepGamePhysics,
} from '../services/gamePhysics';
import {
  buyHaraHorse,
  breedHaraPair,
  clearGameMediaCache,
  DEFAULT_CAREER_SEASON,
  DEFAULT_CUSTOM_SILK,
  DEFAULT_STARTER_HARA,
  generateHaraMarketHorses,
  getXpRankInfo,
  isHorseUnlockedForLevel,
  loadPhotoFinishFromIdb,
  loadReplayFromIdb,
  loadSaveProfile,
  recordGameRaceOutcome,
  resetAllGameProgress,
  resetCareerSeason,
  restAllHaraHorses,
  retireHaraHorse,
  saveBulletinSnapshotToIdb,
  saveCustomSilkInProfile,
  selectCareerHorse,
  toggleFavoriteGameRace,
  updateGameSettingsInSave,
} from '../services/gameStorage';
import {
  CustomSilkConfig,
  DEFAULT_GAME_POWER_WEIGHTS,
  DEFAULT_GAME_SETTINGS,
  GameBulletinDataSource,
  GamePlayMode,
  GamePowerWeights,
  GameRaceSnapshot,
  GameRaceSummary,
  GameRunnerEntry,
  GameSaveProfile,
  GameSettingsState,
  GameVarianceMode,
  RaceFieldRunnerInput,
} from '../services/gameTypes';
import {
  GameRadarChart,
  HorseComparisonGrid,
  MiniFormSparkline,
} from './GameRadarChart';
import GameRace3D from './GameRace3D';
import RaceRankOverlay3D from './RaceRankOverlay3D';
import WeatherTrackBadge, { resolveWeatherVisual } from './WeatherTrackBadge';

interface GameHubPanelProps {
  hippodromes: Hippodrome[];
  selectedHippodromeIndex: number;
  selectedRaceIndex: number;
  dateStr: string;
  onSelectHippodromeIndex: (idx: number) => void;
  onSelectRaceIndex: (idx: number) => void;
  onExitGameMode?: () => void;
}

type GameSubTab = 'arena' | 'career' | 'free' | 'hara' | 'bulletin' | 'archive' | 'settings';

const DEMO_FALLBACK_HIPPODROME: Hippodrome = {
  name: 'İstanbul Veliefendi (Demo Bülten)',
  city: 'İstanbul',
  key: 'ISTANBUL_DEMO',
  date: '20261129',
  weather: {
    text: 'Parçalı Bulutlu',
    temperature: 17,
    humidity: 58,
    isNight: false,
    turfCondition: 'Normal',
    dirtCondition: 'Normal',
    turfWeight: 3.3,
    dirtWeight: 0,
  },
  races: [
    {
      number: 1,
      code: 'DEMO_1',
      time: '15:30',
      distance: '1600',
      distanceMeters: 1600,
      type: 'Şartlı 4 / İngilizler',
      groupInfo: '3+ Yaşlı İngilizler',
      breed: 'İngiliz',
      surface: 'Çim',
      surfaceLabel: 'Çim',
      bestTime: '1.34.80',
      bestTimeDesc: 'Pist Rekoru',
      prizes: ['360.000 TL', '144.000 TL', '72.000 TL'],
      agfOdds: {},
      horses: [
        {
          id: 'demo-h1',
          name: 'ANADOLU RÜZGARI',
          jockey: 'H. KARATAŞ',
          origin: 'Luxor - Yağmur Kızı',
          father: 'Luxor',
          mother: 'Yağmur Kızı',
          broodmareSire: 'Unaccounted For',
          breed: 'İngiliz',
          weight: 58,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '1',
          startGate: 2,
          age: '4y d a',
          coatColor: 'doru',
          sex: 'Erkek',
          equipment: 'KG DB',
          lastSix: '121321',
          lastSixClean: '121321',
          son20: 78,
          agfPercentage: 28,
          agf2Percentage: 27,
          agfRank: 1,
          ganyan: 2.4,
          handicap: 84,
          daysSinceLastRace: 19,
          scratched: false,
          stablemate: false,
          predictionScore: 76,
        },
        {
          id: 'demo-h2',
          name: 'BOĞAZİÇİ FIRTINASI',
          jockey: 'A. ÇELİK',
          origin: 'Victory Gallop - Yıldız',
          father: 'Victory Gallop',
          mother: 'Yıldız',
          broodmareSire: 'Strike The Gold',
          breed: 'İngiliz',
          weight: 56.5,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '2',
          startGate: 5,
          age: '4y a a',
          coatColor: 'al',
          sex: 'Erkek',
          equipment: 'K',
          lastSix: '312412',
          lastSixClean: '312412',
          son20: 74,
          agfPercentage: 22,
          agf2Percentage: 23,
          agfRank: 2,
          ganyan: 3.1,
          handicap: 80,
          daysSinceLastRace: 24,
          scratched: false,
          stablemate: false,
          predictionScore: 72,
        },
        {
          id: 'demo-h3',
          name: 'GECE YOLCUSU',
          jockey: 'G. KOCAKAYA',
          origin: 'Torok - Ay Işığı',
          father: 'Torok',
          mother: 'Ay Işığı',
          broodmareSire: 'Eagle Eyed',
          breed: 'İngiliz',
          weight: 55,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '3',
          startGate: 1,
          age: '3y y e',
          coatColor: 'yağız',
          sex: 'Erkek',
          equipment: 'DB',
          lastSix: '542131',
          lastSixClean: '542131',
          son20: 69,
          agfPercentage: 16,
          agf2Percentage: 15,
          agfRank: 3,
          ganyan: 4.9,
          handicap: 75,
          daysSinceLastRace: 16,
          scratched: false,
          stablemate: false,
          predictionScore: 68,
        },
        {
          id: 'demo-h4',
          name: 'GÜMÜŞ OK',
          jockey: 'M. KAYA',
          origin: 'Mendip - İnci',
          father: 'Mendip',
          mother: 'İnci',
          broodmareSire: 'Mountain Cat',
          breed: 'İngiliz',
          weight: 54,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '4',
          startGate: 4,
          age: '5y k a',
          coatColor: 'kır',
          sex: 'Erkek',
          equipment: 'KG',
          lastSix: '245234',
          lastSixClean: '245234',
          son20: 64,
          agfPercentage: 14,
          agf2Percentage: 14,
          agfRank: 4,
          ganyan: 6.2,
          handicap: 72,
          daysSinceLastRace: 28,
          scratched: false,
          stablemate: false,
          predictionScore: 63,
        },
        {
          id: 'demo-h5',
          name: 'KARADENİZ ASLANI',
          jockey: 'V. ABİŞ',
          origin: 'Native Khan - Deniz',
          father: 'Native Khan',
          mother: 'Deniz',
          broodmareSire: 'Sri Pekan',
          breed: 'İngiliz',
          weight: 57,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '5',
          startGate: 3,
          age: '4y d a',
          coatColor: 'doru',
          sex: 'Erkek',
          equipment: '',
          lastSix: '463215',
          lastSixClean: '463215',
          son20: 61,
          agfPercentage: 12,
          agf2Percentage: 12,
          agfRank: 5,
          ganyan: 8.5,
          handicap: 71,
          daysSinceLastRace: 31,
          scratched: false,
          stablemate: false,
          predictionScore: 60,
        },
        {
          id: 'demo-h6',
          name: 'YILDIZ SÜVARİSİ',
          jockey: 'Ö. YILDIRIM',
          origin: 'Daredevil - Şafak',
          father: 'Daredevil',
          mother: 'Şafak',
          broodmareSire: 'Kaneko',
          breed: 'İngiliz',
          weight: 53.5,
          extraWeight: 0,
          apprenticeAllowance: 0,
          startNumber: '6',
          startGate: 6,
          age: '3y a e',
          coatColor: 'al',
          sex: 'Erkek',
          equipment: 'SKG',
          lastSix: '654322',
          lastSixClean: '654322',
          son20: 58,
          agfPercentage: 8,
          agf2Percentage: 9,
          agfRank: 6,
          ganyan: 12.4,
          handicap: 68,
          daysSinceLastRace: 14,
          scratched: false,
          stablemate: false,
          predictionScore: 57,
        },
      ],
    },
  ],
};

const SILK_COLOR_SWATCHES = [
  '#dc2626',
  '#2563eb',
  '#16a34a',
  '#f59e0b',
  '#7c3aed',
  '#0f172a',
  '#0891b2',
  '#db2777',
  '#ffffff',
  '#facc15',
];

const SILK_PATTERN_LABELS = [
  'Çapraz Kuşak',
  'Dikey Çizgi',
  'Yatay Kuşak',
  'Yıldız Amblem',
  'Baklava Dilim',
  'Omuz Kolları',
  'Çift Şerit',
  'Damalı Kraliyet',
];

const SilkJerseyPreview: React.FC<{ silk: CustomSilkConfig; size?: number }> = ({ silk, size = 56 }) => {
  const p = silk.pattern % 8;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="shrink-0">
      {/* Helmet */}
      <path d="M22 14 C22 6, 42 6, 42 14 Z" fill={silk.helmetColor} stroke="#e2e8f0" strokeWidth="1.5" />
      <rect x="38" y="13" width="7" height="2.5" rx="1" fill={silk.secondaryColor} />
      {/* Sleeves & Jersey Body */}
      <path
        d="M18 20 L8 28 L14 35 L20 30 L20 56 L44 56 L44 30 L50 35 L56 28 L46 20 Z"
        fill={silk.primaryColor}
        stroke="#cbd5e1"
        strokeWidth="1.4"
      />
      {p === 0 && <polygon points="20,24 44,52 44,56 38,56 20,30" fill={silk.secondaryColor} />}
      {p === 1 && (
        <>
          <rect x="25" y="20" width="5" height="36" fill={silk.secondaryColor} />
          <rect x="35" y="20" width="5" height="36" fill={silk.secondaryColor} />
        </>
      )}
      {p === 2 && <rect x="20" y="33" width="24" height="8" fill={silk.secondaryColor} />}
      {p === 3 && <circle cx="32" cy="36" r="6" fill={silk.secondaryColor} />}
      {p === 4 && <polygon points="32,26 40,37 32,48 24,37" fill={silk.secondaryColor} />}
      {p === 5 && (
        <>
          <polygon points="18,20 8,28 14,35 20,30" fill={silk.secondaryColor} />
          <polygon points="46,20 56,28 50,35 44,30" fill={silk.secondaryColor} />
        </>
      )}
      {p === 6 && (
        <>
          <rect x="20" y="29" width="24" height="4" fill={silk.secondaryColor} />
          <rect x="20" y="40" width="24" height="4" fill={silk.secondaryColor} />
        </>
      )}
      {p === 7 && (
        <>
          <rect x="20" y="20" width="12" height="16" fill={silk.secondaryColor} />
          <rect x="32" y="36" width="12" height="20" fill={silk.secondaryColor} />
        </>
      )}
    </svg>
  );
};

export const GameHubPanel: React.FC<GameHubPanelProps> = ({
  hippodromes,
  selectedHippodromeIndex,
  selectedRaceIndex,
  dateStr,
  onSelectHippodromeIndex,
  onSelectRaceIndex,
  onExitGameMode,
}) => {
  const [subTab, setSubTab] = useState<GameSubTab>('arena');
  const [saveProfile, setSaveProfile] = useState<GameSaveProfile>(() => loadSaveProfile());
  const [importedData, setImportedData] = useState<GameBulletinDataSource | null>(null);
  const [useDemoFallback, setUseDemoFallback] = useState(false);

  const [playMode, setPlayMode] = useState<GamePlayMode>('jockey');
  const [selectedHorseId, setSelectedHorseId] = useState<string | null>(null);
  const [p2HorseId, setP2HorseId] = useState<string | null>(null);
  const [randomMountBonusActive, setRandomMountBonusActive] = useState(false);
  const [detailModalHorseId, setDetailModalHorseId] = useState<string | null>(null);
  const [predictedTop3Ids, setPredictedTop3Ids] = useState<string[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [sortByPower, setSortByPower] = useState<boolean>(true);
  const [seedInput, setSeedInput] = useState<number>(() => Math.floor(Date.now() % 100000));
  const [isRaceOpen, setIsRaceOpen] = useState(false);
  const [activeRaceOverride, setActiveRaceOverride] = useState<{
    snapshot: GameRaceSnapshot;
    mode: GamePlayMode;
    p1Id: string | null;
    p2Id: string | null;
  } | null>(null);

  // Free / VS Custom Race Settings
  const [freeCity, setFreeCity] = useState<'İstanbul' | 'Ankara' | 'İzmir' | 'Genel'>('İstanbul');
  const [freeSurface, setFreeSurface] = useState<'Çim' | 'Kum' | 'Sentetik'>('Çim');
  const [freeDistance, setFreeDistance] = useState<number>(1600);
  const [freeBreed, setFreeBreed] = useState<BreedType>('İngiliz');

  // Hara / Breeding / Silk local states
  const [marePickId, setMarePickId] = useState<string>('');
  const [stallionPickId, setStallionPickId] = useState<string>('');
  const [foalNameInput, setFoalNameInput] = useState<string>('');
  const [haraMsg, setHaraMsg] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Local indices when viewing imported JSON/Text or Demo fallback
  const [localHippoIdx, setLocalHippoIdx] = useState(0);
  const [localRaceIdx, setLocalRaceIdx] = useState(0);

  // Bulletin search/filter & Text/JSON paste parser
  const [searchQuery, setSearchQuery] = useState('');
  const [surfaceFilter, setSurfaceFilter] = useState<'ALL' | 'ÇİM' | 'KUM' | 'SENTETİK'>('ALL');
  const [jsonInputText, setJsonInputText] = useState('');
  const [rawProgramText, setRawProgramText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Archive preview state
  const [previewSummary, setPreviewSummary] = useState<GameRaceSummary | null>(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const [previewReplayLen, setPreviewReplayLen] = useState<number>(0);

  // Live 3D field rank state bridged into GameHubPanel's RaceRankOverlay3D
  const [liveFieldState, setLiveFieldState] = useState<{
    runners: RaceFieldRunnerInput[];
    elapsedSec: number;
    isRunning: boolean;
  } | null>(null);

  // QA Self-Test Runner state
  const [qaOutput, setQaOutput] = useState<Array<{ name: string; pass: boolean; detail: string }>>([]);

  const xpInfo = useMemo(() => getXpRankInfo(saveProfile.xp || 0), [saveProfile.xp]);
  const haraHorses = saveProfile.haraHorses || DEFAULT_STARTER_HARA;
  const career = saveProfile.career || DEFAULT_CAREER_SEASON;
  const customSilk = saveProfile.customSilk || DEFAULT_CUSTOM_SILK;
  const marketHorses = useMemo(() => generateHaraMarketHorses(2026), []);

  // Resolve active data source (1-to-1 Live App Bulletin -> Imported -> Demo Fallback)
  const activeSource: GameBulletinDataSource = useMemo(() => {
    if (importedData && importedData.hippodromes.length > 0) {
      return importedData;
    }
    if (!useDemoFallback && hippodromes.length > 0) {
      return {
        id: 'tjk_app_live',
        label: 'TJK Canlı Bülten',
        fetchedAtIso: new Date().toISOString(),
        hippodromes,
      };
    }
    return {
      id: 'demo_fallback',
      label: 'Çevrimdışı Örnek Bülten',
      fetchedAtIso: new Date().toISOString(),
      hippodromes: [DEMO_FALLBACK_HIPPODROME],
    };
  }, [importedData, useDemoFallback, hippodromes]);

  const activeHippos = activeSource.hippodromes;
  const safeHippoIdx =
    activeSource.id === 'tjk_app_live'
      ? Math.min(selectedHippodromeIndex, Math.max(0, activeHippos.length - 1))
      : Math.min(localHippoIdx, Math.max(0, activeHippos.length - 1));
  const currentHippo = activeHippos[safeHippoIdx] || DEMO_FALLBACK_HIPPODROME;
  const safeRaceIdx =
    activeSource.id === 'tjk_app_live'
      ? Math.min(selectedRaceIndex, Math.max(0, currentHippo.races.length - 1))
      : Math.min(localRaceIdx, Math.max(0, currentHippo.races.length - 1));
  const currentRace: Race = currentHippo.races[safeRaceIdx] || DEMO_FALLBACK_HIPPODROME.races[0];

  const handleSelectHippo = (idx: number) => {
    if (activeSource.id === 'tjk_app_live') {
      onSelectHippodromeIndex(idx);
    } else {
      setLocalHippoIdx(idx);
      setLocalRaceIdx(0);
    }
  };

  const handleSelectRace = (idx: number) => {
    if (activeSource.id === 'tjk_app_live') {
      onSelectRaceIndex(idx);
    } else {
      setLocalRaceIdx(idx);
    }
  };

  // Snapshot for current race using 8-Factor Power Engine
  const raceSnapshot: GameRaceSnapshot = useMemo(() => {
    return buildGameRaceSnapshot(
      currentHippo,
      currentRace,
      saveProfile.settings.weights,
      saveProfile.settings.powerMode,
      activeSource.label
    );
  }, [currentHippo, currentRace, saveProfile.settings.weights, saveProfile.settings.powerMode, activeSource.label]);

  // Save bulletin snapshot quietly in IndexedDB when loaded
  useEffect(() => {
    if (raceSnapshot.runners.length > 0) {
      void saveBulletinSnapshotToIdb(raceSnapshot.raceKey, {
        raceKey: raceSnapshot.raceKey,
        hippodromeName: raceSnapshot.hippodromeName,
        raceNumber: raceSnapshot.raceNumber,
        capturedAt: Date.now(),
        runnerCount: raceSnapshot.runners.length,
      });
    }
  }, [raceSnapshot.raceKey, raceSnapshot.hippodromeName, raceSnapshot.raceNumber, raceSnapshot.runners.length]);

  const powerOrderIds = useMemo(() => {
    return [...raceSnapshot.runners]
      .sort((a, b) => b.power.totalScore - a.power.totalScore)
      .map((r) => r.horse.id);
  }, [raceSnapshot.runners]);

  const powerRankById = useMemo(() => {
    const map = new Map<string, number>();
    powerOrderIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [powerOrderIds]);

  const displayedRunners: GameRunnerEntry[] = useMemo(() => {
    const arr = [...raceSnapshot.runners];
    if (sortByPower) {
      arr.sort((a, b) => b.power.totalScore - a.power.totalScore);
    } else {
      arr.sort((a, b) => (Number(a.horse.startNumber) || 99) - (Number(b.horse.startNumber) || 99));
    }
    return arr;
  }, [raceSnapshot.runners, sortByPower]);

  // Eligible horses for current player XP level + 3 Mount Candidates
  const unlockedRunners = useMemo(() => {
    const n = raceSnapshot.runners.length;
    return displayedRunners.filter((r) => {
      const rank = powerRankById.get(r.horse.id) || n;
      return isHorseUnlockedForLevel(rank, n, xpInfo.level).unlocked;
    });
  }, [displayedRunners, powerRankById, raceSnapshot.runners.length, xpInfo.level]);

  const threeMountCandidates = useMemo(() => {
    if (unlockedRunners.length <= 3) return unlockedRunners;
    const mid = Math.floor(unlockedRunners.length / 2);
    return [unlockedRunners[0], unlockedRunners[mid], unlockedRunners[unlockedRunners.length - 1]];
  }, [unlockedRunners]);

  // Keep selected horse valid & unlocked when race changes
  useEffect(() => {
    const n = raceSnapshot.runners.length;
    const curRank = selectedHorseId ? powerRankById.get(selectedHorseId) || n : 99;
    const isUnlocked =
      selectedHorseId &&
      raceSnapshot.runners.some((r) => r.horse.id === selectedHorseId) &&
      isHorseUnlockedForLevel(curRank, n, xpInfo.level).unlocked;
    if (!isUnlocked && unlockedRunners.length > 0) {
      setSelectedHorseId(unlockedRunners[0].horse.id);
    }
    setRandomMountBonusActive(false);
    setPredictedTop3Ids([]);
    setCompareIds([]);
    setLiveFieldState(null);
  }, [raceSnapshot.raceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedEntry =
    raceSnapshot.runners.find((r) => r.horse.id === selectedHorseId) || unlockedRunners[0] || displayedRunners[0] || null;
  const compareEntries = raceSnapshot.runners.filter((r) => compareIds.includes(r.horse.id));

  // Synthetic preview snapshot for Free Race / VS mode
  const freeSyntheticSnapshot = useMemo(() => {
    return buildSyntheticGameRaceSnapshot({
      hippodromeCity: freeCity,
      surfaceLabel: freeSurface,
      distanceMeters: freeDistance,
      breed: freeBreed,
      runnerCount: 8,
      seed: seedInput,
      titleLabel: `Serbest Koşu · ${freeDistance}m ${freeSurface}`,
      weights: saveProfile.settings.weights,
      powerMode: saveProfile.settings.powerMode,
    });
  }, [freeCity, freeSurface, freeDistance, freeBreed, seedInput, saveProfile.settings.weights, saveProfile.settings.powerMode]);

  useEffect(() => {
    if (!p2HorseId && freeSyntheticSnapshot.runners.length >= 2) {
      setP2HorseId(freeSyntheticSnapshot.runners[1].horse.id);
    }
  }, [freeSyntheticSnapshot, p2HorseId]);

  const handleLiveFieldUpdate = useCallback(
    (runners: RaceFieldRunnerInput[], elapsedSec: number, isRunning: boolean) => {
      setLiveFieldState({ runners, elapsedSec, isRunning });
    },
    []
  );

  const hubFieldRunners: RaceFieldRunnerInput[] = useMemo(() => {
    if (isRaceOpen && liveFieldState && liveFieldState.runners.length > 0) {
      return liveFieldState.runners;
    }
    return raceSnapshot.runners.map((entry) => ({
      id: entry.horse.id,
      startNumber: entry.horse.startNumber,
      name: entry.horse.name,
      silkPrimary: entry.power.silkPrimary,
      silkSecondary: entry.power.silkSecondary,
      s: 0,
      distanceToFinishMeters: raceSnapshot.distanceMeters,
      finishTimeMs: null,
      finished: false,
      isPlayer: playMode === 'jockey' && selectedEntry?.horse.id === entry.horse.id,
      powerScore: entry.power.totalScore,
    }));
  }, [isRaceOpen, liveFieldState, raceSnapshot.runners, raceSnapshot.distanceMeters, playMode, selectedEntry?.horse.id]);

  const updateSettings = (patch: Partial<GameSettingsState>) => {
    const nextSettings: GameSettingsState = {
      ...saveProfile.settings,
      ...patch,
    };
    setSaveProfile(updateGameSettingsInSave(nextSettings));
  };

  const updateWeight = (key: keyof GamePowerWeights, value: number) => {
    const nextWeights = { ...saveProfile.settings.weights, [key]: value };
    updateSettings({ weights: nextWeights });
  };

  const toggleCompare = (horseId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(horseId)) return prev.filter((id) => id !== horseId);
      if (prev.length >= 4) return [...prev.slice(1), horseId];
      return [...prev, horseId];
    });
  };

  const togglePredictPick = (horseId: string) => {
    setPredictedTop3Ids((prev) => {
      if (prev.includes(horseId)) return prev.filter((id) => id !== horseId);
      if (prev.length >= 3) return [...prev.slice(1), horseId];
      return [...prev, horseId];
    });
  };

  const handleAssignRandomMount = () => {
    if (unlockedRunners.length === 0) return;
    const rng = createSeededRng(Date.now() ^ seedInput);
    const pick = unlockedRunners[Math.floor(rng() * unlockedRunners.length)];
    setSelectedHorseId(pick.horse.id);
    setRandomMountBonusActive(true);
    setPlayMode('jockey');
  };

  const handleImportJson = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonInputText);
      const list: Hippodrome[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.hippodromes)
          ? parsed.hippodromes
          : parsed?.races
            ? [parsed as Hippodrome]
            : [];
      if (list.length === 0 || !list[0].races?.length) {
        setJsonError('Geçerli hipodrom ve koşu dizisi bulunamadı.');
        return;
      }
      setImportedData({
        id: 'json_import',
        label: 'JSON İçe Aktarılan Bülten',
        fetchedAtIso: new Date().toISOString(),
        hippodromes: list,
      });
      setSubTab('arena');
    } catch {
      setJsonError('JSON biçimi hatalı. Lütfen geçerli bir bülten JSON verisi yapıştırın.');
    }
  };

  const handleImportTjkText = () => {
    setJsonError(null);
    const parsed = parseTjkTextProgram(rawProgramText);
    if (parsed.length === 0) {
      setJsonError('Metinden koşu ve safkan satırı ayrıştırılamadı. "1(2) AT ADI 4y 58,0 JOKEY..." biçiminde metin yapıştırın.');
      return;
    }
    setImportedData({
      id: 'json_import',
      label: 'TJK Metin / PDF İçe Aktarma',
      fetchedAtIso: new Date().toISOString(),
      hippodromes: parsed,
    });
    setLocalHippoIdx(0);
    setLocalRaceIdx(0);
    setSubTab('arena');
  };

  const handleRunQaTests = () => {
    const results: Array<{ name: string; pass: boolean; detail: string }> = [];

    // 1. Power bounds & NaN check
    const allValid = raceSnapshot.runners.every(
      (r) => Number.isFinite(r.power.totalScore) && r.power.totalScore >= 0 && r.power.totalScore <= 100
    );
    results.push({
      name: '8-Faktörlü Güç Puanı Sınır & NaN Kontrolü',
      pass: allValid && raceSnapshot.runners.length > 0,
      detail: `${raceSnapshot.runners.length} safkan 0–100 aralığında doğrulandı.`,
    });

    // 2. Determinism check (same seed = identical finish)
    const runOnce = (s: number) => {
      const st = initializeGameRaceStates(
        raceSnapshot,
        14,
        s,
        saveProfile.settings.varianceMode,
        'spectator',
        null
      );
      const ms = new Set<string>();
      const r = createSeededRng(s);
      for (let step = 0; step < 5400; step++) {
        const out = stepGamePhysics(st, 1 / 60, (step + 1) / 60, raceSnapshot.distanceMeters, 14, ms, undefined, r);
        if (out.allFinished) break;
      }
      return st.sort((a, b) => a.rank - b.rank).map((x) => x.entry.horse.id);
    };
    const rA = runOnce(424242);
    const rB = runOnce(424242);
    const deterministic = JSON.stringify(rA) === JSON.stringify(rB);
    results.push({
      name: 'Tohumlu Determinizm (Aynı Tohum = Aynı Yarış)',
      pass: deterministic,
      detail: deterministic ? 'İki koşu birebir aynı sıralamayla bitti.' : 'Farklılık oluştu!',
    });

    // 3. Lane bounds, Stamina bounds & Rank Lock rule
    const stBounds = initializeGameRaceStates(raceSnapshot, 14, 777, 'dengeli', 'spectator', null);
    const ms2 = new Set<string>();
    const r2 = createSeededRng(777);
    let outOfBounds = false;
    for (let step = 0; step < 5400; step++) {
      const out = stepGamePhysics(stBounds, 1 / 60, (step + 1) / 60, raceSnapshot.distanceMeters, 14, ms2, undefined, r2);
      if (stBounds.some((h) => h.lateral < 0.8 || h.lateral > 13.4 || Number.isNaN(h.s) || h.stamina < 0 || h.stamina > h.maxStamina)) {
        outOfBounds = true;
        break;
      }
      if (out.allFinished) break;
    }
    const lockOk =
      !isHorseUnlockedForLevel(1, 8, 1).unlocked &&
      isHorseUnlockedForLevel(5, 8, 1).unlocked &&
      !isHorseUnlockedForLevel(1, 14, 3).unlocked &&
      isHorseUnlockedForLevel(1, 14, 5).unlocked;
    results.push({
      name: 'Kulvar, Rezerv Sınırları & Seviye Kilit Kuralı',
      pass: !outOfBounds && stBounds.every((h) => h.finished) && lockOk,
      detail: !outOfBounds && lockOk ? 'Tüm sınırlar ve seviye kilitleri (8/14 at) doğrulandı.' : 'Kural ihlali!',
    });

    setQaOutput(results);
  };

  // Model Accuracy Metric across played game history
  const modelAccuracyStats = useMemo(() => {
    const played = saveProfile.history;
    if (played.length === 0) return { hitRatePct: null as number | null, total: 0 };
    const totalPossible = played.length * 3;
    const totalHits = played.reduce((acc, h) => acc + (h.modelTop3HitCount || 0), 0);
    return {
      hitRatePct: Math.round((totalHits / Math.max(1, totalPossible)) * 100),
      total: played.length,
    };
  }, [saveProfile.history]);

  const isFavoriteRace = saveProfile.favoriteRaceKeys.includes(raceSnapshot.raceKey);

  const openArchivePreview = async (summary: GameRaceSummary) => {
    setPreviewSummary(summary);
    const [photo, replay] = await Promise.all([
      loadPhotoFinishFromIdb(summary.id),
      loadReplayFromIdb(summary.id),
    ]);
    setPreviewPhotoUrl(photo);
    setPreviewReplayLen(replay?.length || 0);
  };

  const detailEntry =
    (detailModalHorseId
      ? raceSnapshot.runners.find((r) => r.horse.id === detailModalHorseId)
      : null) || null;

  const launchBulletinRace = () => {
    setActiveRaceOverride(null);
    setIsRaceOpen(true);
  };

  const launchCareerRace = () => {
    const activeHorse =
      haraHorses.find((h) => h.id === career.selectedHorseId && !h.retired) ||
      haraHorses.find((h) => !h.retired) ||
      haraHorses[0];
    const cities: Array<'İstanbul' | 'Ankara' | 'İzmir'> = ['İstanbul', 'Ankara', 'İzmir'];
    const surfs: Array<'Çim' | 'Kum' | 'Sentetik'> = ['Çim', 'Kum', 'Sentetik'];
    const dists = [1200, 1400, 1600, 1900, 2000];
    const wIdx = Math.max(0, career.week - 1);
    const snap = buildSyntheticGameRaceSnapshot({
      hippodromeCity: cities[wIdx % cities.length],
      surfaceLabel: surfs[wIdx % surfs.length],
      distanceMeters: dists[wIdx % dists.length],
      breed: activeHorse?.breed || 'İngiliz',
      runnerCount: 8,
      seed: seedInput + career.seasonNumber * 100 + career.week * 17,
      titleLabel: `Sezon ${career.seasonNumber} · ${career.week}. Hafta`,
      playerHaraHorse: activeHorse || null,
      customSilk,
      weights: saveProfile.settings.weights,
      powerMode: saveProfile.settings.powerMode,
    });
    setActiveRaceOverride({
      snapshot: snap,
      mode: 'career',
      p1Id: activeHorse?.id || snap.runners[0]?.horse.id || null,
      p2Id: null,
    });
    setIsRaceOpen(true);
  };

  const launchFreeOrVsRace = (vsMode: boolean) => {
    const p1 = selectedEntry && freeSyntheticSnapshot.runners.some((r) => r.horse.id === selectedEntry.horse.id)
      ? selectedEntry.horse.id
      : freeSyntheticSnapshot.runners[0]?.horse.id || null;
    const fallbackP2 =
      freeSyntheticSnapshot.runners.find((r) => r.horse.id !== p1)?.horse.id || null;
    const p2 = p2HorseId && p2HorseId !== p1 ? p2HorseId : fallbackP2;
    setActiveRaceOverride({
      snapshot: freeSyntheticSnapshot,
      mode: vsMode ? 'vs' : 'free',
      p1Id: p1,
      p2Id: vsMode ? p2 : null,
    });
    setIsRaceOpen(true);
  };

  const renderConditionBadge = (status?: GameRunnerEntry['power']['conditionStatus']) => {
    if (status === 'Zirve') {
      return <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-300">▲ Zirve</span>;
    }
    if (status === 'Dinlenmeli') {
      return <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-orange-400">▼ Dinlenmeli</span>;
    }
    if (status === 'Yorgun / Ham') {
      return <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-300">◆ Ham</span>;
    }
    return <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-400">▲ İyi</span>;
  };

  const effectiveRaceSnapshot = activeRaceOverride?.snapshot || raceSnapshot;
  const effectivePlayMode = activeRaceOverride?.mode || playMode;
  const effectiveP1Id =
    activeRaceOverride
      ? activeRaceOverride.p1Id
      : playMode === 'jockey'
        ? selectedEntry?.horse.id || null
        : null;
  const effectiveP2Id = activeRaceOverride?.p2Id || null;

  const isUnderdogMount = useMemo(() => {
    if (!selectedEntry) return false;
    const rank = powerRankById.get(selectedEntry.horse.id) || 1;
    return rank > Math.ceil(raceSnapshot.runners.length * 0.5);
  }, [selectedEntry, powerRankById, raceSnapshot.runners.length]);

  const stageContent = (
    <div className="relative rounded-2xl bg-[#080d14] text-slate-100 border border-slate-800 shadow-2xl overflow-hidden flex flex-col min-h-[580px]">
      {/* TOP PROFILE & XP RANK BAR */}
      <div className="shrink-0 px-3 py-2.5 bg-[#0c131f] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
            <Gamepad2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-extrabold text-white whitespace-nowrap">
                TJK Derbi Arena 3D
              </span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold whitespace-nowrap">
                Sv.{xpInfo.level} · {xpInfo.title}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 font-mono tabular-nums">
              <div className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-amber-400" style={{ width: `${xpInfo.progressPct}%` }} />
              </div>
              <span>{xpInfo.xp}/{xpInfo.nextLevelXp} XP</span>
              <span>·</span>
              <span className="text-amber-400 font-bold">{saveProfile.points} PTS</span>
              <span className="hidden sm:inline">· {saveProfile.wins}/{saveProfile.racesPlayed}G</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {onExitGameMode && (
            <button
              type="button"
              onClick={onExitGameMode}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Bültene Dön</span>
            </button>
          )}
        </div>
      </div>

      {/* SYMMETRIC NAVIGATION TABS (PORTRAIT & LANDSCAPE FRIENDLY) */}
      <div className="shrink-0 px-2.5 py-1.5 bg-[#0a101a] border-b border-white/10 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'arena', label: 'Bülten Koşusu', Icon: Flag },
            { id: 'career', label: `Kariyer (${career.week}/${career.maxWeeks})`, Icon: Trophy },
            { id: 'free', label: 'Serbest & VS', Icon: Swords },
            { id: 'hara', label: `Hara & Forma (${haraHorses.length})`, Icon: Palette },
            { id: 'bulletin', label: 'Program Yükle', Icon: Compass },
            { id: 'archive', label: `Arşiv (${saveProfile.history.length})`, Icon: History },
            { id: 'settings', label: 'Ayarlar', Icon: Settings2 },
          ] as Array<{ id: GameSubTab; label: string; Icon: React.ElementType }>
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition shrink-0 ${
              subTab === id
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* MAIN CONTENT BODY */}
      <div className="flex-1 min-h-0 p-2.5 sm:p-3 overflow-y-auto">
        {/* SUB-TAB 1: BÜLTEN KOŞUSU */}
        {subTab === 'arena' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* LEFT: HIPPODROMES + RACES */}
            <div className="lg:col-span-5 flex flex-col gap-2 bg-[#0d1522] rounded-xl border border-white/10 p-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1.5 border-b border-white/10">
                {activeHippos.map((h, hIdx) => {
                  const active = hIdx === safeHippoIdx;
                  const vis = h.weather ? resolveWeatherVisual(h.weather) : null;
                  const WIcon = vis?.Icon;
                  return (
                    <button
                      key={`${h.key}_${hIdx}`}
                      type="button"
                      onClick={() => handleSelectHippo(hIdx)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                        active ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span>{h.city || h.name}</span>
                      {WIcon && (
                        <WIcon className={`w-3.5 h-3.5 ${active ? 'text-slate-950' : vis?.colorClass || 'text-slate-300'}`} />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-300 px-1">
                <span className="font-bold text-white truncate">{currentHippo.name}</span>
                <span className="font-mono text-amber-300 shrink-0">
                  {raceSnapshot.trackCondition} · {currentHippo.races.length} Koşu
                </span>
              </div>

              <div className="max-h-[260px] lg:max-h-[420px] overflow-y-auto space-y-1 pr-0.5">
                {currentHippo.races.map((r, rIdx) => {
                  const isSelRace = safeRaceIdx === rIdx;
                  const activeCount = r.horses.filter((x) => !x.scratched).length;
                  return (
                    <button
                      key={`game-race-${r.number}-${rIdx}`}
                      type="button"
                      onClick={() => handleSelectRace(rIdx)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition flex items-center justify-between gap-2 border ${
                        isSelRace
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-white/[0.03] border-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`font-mono text-xs font-extrabold px-1.5 py-0.5 rounded ${
                            isSelRace ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-slate-200'
                          }`}
                        >
                          {r.number}.K
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">
                            {r.distanceMeters || 1400}m {r.surfaceLabel || r.surface}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">{r.type}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono text-[11px] shrink-0">
                        <div className="font-bold text-emerald-300">{r.time}</div>
                        <div className="text-[10px] text-slate-400">{activeCount} at</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* RIGHT: MODE + 3 MOUNTS + FIELD TABLE/CARDS */}
            <div className="lg:col-span-7 flex flex-col gap-2.5 bg-[#0d1522] rounded-xl border border-white/10 p-2.5">
              {/* Top Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      { id: 'jockey', label: 'Jokey', Icon: Zap },
                      { id: 'spectator', label: 'İzleyici', Icon: Eye },
                      { id: 'predict', label: 'Tahmin', Icon: Trophy },
                    ] as Array<{ id: GamePlayMode; label: string; Icon: React.ElementType }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPlayMode(id)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition ${
                        playMode === id ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{label}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => setSortByPower((p) => !p)}
                    className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-bold text-slate-300"
                  >
                    {sortByPower ? 'Sıra: Güç' : 'Sıra: No'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSaveProfile(toggleFavoriteGameRace(raceSnapshot.raceKey))}
                    className={`p-1.5 rounded-lg transition ${
                      isFavoriteRace ? 'text-amber-400' : 'text-slate-500 hover:text-amber-300'
                    }`}
                    title="Favori Koşu"
                  >
                    <Star className="w-3.5 h-3.5" fill={isFavoriteRace ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={launchBulletinRace}
                  disabled={playMode === 'predict' && predictedTop3Ids.length < 3}
                  className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg disabled:opacity-45 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {playMode === 'jockey' && selectedEntry
                      ? `#${selectedEntry.horse.startNumber} ile Başla`
                      : playMode === 'predict'
                        ? `Başlat (${predictedTop3Ids.length}/3)`
                        : 'Yarışı Başlat'}
                  </span>
                </button>
              </div>

              {/* 3 Mount Candidates + Random Mount (+15% XP) */}
              {playMode === 'jockey' && threeMountCandidates.length > 0 && (
                <div className="rounded-lg border border-white/10 bg-slate-900/60 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-300">
                      Seviye {xpInfo.level} Binek Adayları (3 Seçenek)
                    </span>
                    <button
                      type="button"
                      onClick={handleAssignRandomMount}
                      className={`px-2 py-1 rounded text-[10px] font-extrabold inline-flex items-center gap-1 transition ${
                        randomMountBonusActive
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-white/10 hover:bg-white/20 text-amber-300'
                      }`}
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Rastgele At Ata (+%15 XP)</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {threeMountCandidates.map((cand) => {
                      const active = selectedEntry?.horse.id === cand.horse.id;
                      return (
                        <button
                          key={`cand-${cand.horse.id}`}
                          type="button"
                          onClick={() => {
                            setSelectedHorseId(cand.horse.id);
                            setRandomMountBonusActive(false);
                          }}
                          className={`rounded-lg px-2 py-1.5 text-left border transition ${
                            active
                              ? 'bg-amber-500/20 border-amber-400 text-white'
                              : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                          }`}
                        >
                          <div className="text-[10.5px] font-bold truncate">
                            #{cand.horse.startNumber} {cand.horse.name}
                          </div>
                          <div className="text-[9.5px] text-slate-400 font-mono tabular-nums flex justify-between">
                            <span>{cand.power.totalScore}p</span>
                            <span>{cand.power.traits.runningStyle}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Distance Overlay */}
              <RaceRankOverlay3D
                variant="hub"
                runners={hubFieldRunners}
                distanceMeters={raceSnapshot.distanceMeters}
                isLiveRace={Boolean(isRaceOpen && liveFieldState?.isRunning)}
                title={`${currentHippo.city || currentHippo.name} ${currentRace.number}.K · ${raceSnapshot.distanceMeters}m`}
              />

              {/* Runner Cards Grid (Shows rank locks, 8-factor count, condition ▲◆▼, and estimated game odds) */}
              <div className="max-h-[340px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-0.5 content-start">
                {displayedRunners.map((entry) => {
                  const pRank = powerRankById.get(entry.horse.id) || 1;
                  const lockInfo = isHorseUnlockedForLevel(pRank, raceSnapshot.runners.length, xpInfo.level);
                  const isHighRankHint = playMode === 'jockey' && !lockInfo.unlocked;
                  const isSel = selectedEntry?.horse.id === entry.horse.id;
                  const predictOrder = predictedTop3Ids.indexOf(entry.horse.id);
                  return (
                    <div
                      key={entry.horse.id}
                      onClick={() => {
                        setSelectedHorseId(entry.horse.id);
                        setRandomMountBonusActive(false);
                      }}
                      className={`rounded-lg px-2.5 py-2 transition border flex items-center justify-between gap-2 cursor-pointer ${
                        isSel
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-white/[0.04] border-white/10 hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-8 rounded-sm shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${entry.power.silkPrimary} 50%, ${entry.power.silkSecondary} 50%)`,
                          }}
                        />
                        <span
                          className={`font-mono text-[11px] font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                            isSel ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-white'
                          }`}
                        >
                          #{entry.horse.startNumber}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-xs truncate flex items-center gap-1">
                            <span>{entry.horse.name}</span>
                            {isHighRankHint && (
                              <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold text-amber-300/90 shrink-0">
                                Sv.{lockInfo.requiredLevel}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {entry.horse.jockey} · {entry.power.effectiveWeightKg ?? entry.horse.weight}kg
                            {entry.horse.equipment ? ` · ${entry.horse.equipment}` : ''}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[9.5px]">
                            {renderConditionBadge(entry.power.conditionStatus)}
                            <span className="text-slate-400">
                              {entry.power.evaluatedFactorsCount ?? 8}/8 faktör
                            </span>
                            {entry.power.estimatedOdds && (
                              <span className="text-emerald-300 font-mono">
                                ~{entry.power.estimatedOdds.toFixed(2)} (Oyun tahmini)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {playMode === 'predict' && (
                          <button
                            type="button"
                            onClick={() => togglePredictPick(entry.horse.id)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              predictOrder >= 0 ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-slate-200'
                            }`}
                          >
                            {predictOrder >= 0 ? `${predictOrder + 1}.` : '+3'}
                          </button>
                        )}
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-xs font-extrabold text-amber-400">{entry.power.totalScore}p</div>
                          {saveProfile.settings.showMarketInfo && entry.horse.agfPercentage > 0 && (
                            <div className="text-[9px] text-emerald-300">%{entry.horse.agfPercentage.toFixed(0)}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailModalHorseId(entry.horse.id)}
                          className="w-7 h-7 rounded bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center"
                          title="At Güç Detayı & Radar"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 2: KARİYER (12 HAFTALIK SEZON) */}
        {subTab === 'career' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-6 bg-[#0d1522] rounded-xl border border-white/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-extrabold text-white">
                    Sezon {career.seasonNumber} · {career.week}/{career.maxWeeks}. Hafta
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Hara atın ve kendi formanla 12 haftalık şampiyonluk mücadelesi (Bültensiz oynanır).
                  </p>
                </div>
                <SilkJerseyPreview silk={customSilk} size={44} />
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-300">Kariyer Safkanın</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {haraHorses
                    .filter((h) => !h.retired)
                    .map((h) => {
                      const active = (career.selectedHorseId || haraHorses[0]?.id) === h.id;
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setSaveProfile(selectCareerHorse(h.id))}
                          className={`p-2.5 rounded-lg border text-left transition ${
                            active
                              ? 'bg-amber-500/20 border-amber-400 text-white'
                              : 'bg-white/[0.04] border-white/10 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span>{h.name}</span>
                            <span className="font-mono text-emerald-300">%{h.conditionPct} Kond.</span>
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {h.breed} · Hız {h.speedStat} · Day. {h.staminaStat} · {h.runningStyle}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {career.completed ? (
                  <button
                    type="button"
                    onClick={() => setSaveProfile(resetCareerSeason())}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Trophy className="w-4 h-4" />
                    <span>Yeni Sezon Başlat</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={launchCareerRace}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{career.week}. Hafta Koşusunu Başlat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSaveProfile(restAllHaraHorses())}
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-bold"
                >
                  Dinlen (+%18 Kondisyon · 1 Hafta)
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#0d1522] rounded-xl border border-white/10 p-3.5 space-y-2.5">
              <h4 className="font-display text-sm font-extrabold text-white">Sezon Puan Durumu</h4>
              <div className="rounded-lg border border-white/10 overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900 text-slate-400 text-[11px]">
                    <tr>
                      <th className="py-2 px-2.5">Sıra</th>
                      <th className="py-2 px-2.5">Safkan</th>
                      <th className="py-2 px-2.5 text-center">Start</th>
                      <th className="py-2 px-2.5 text-center">1.lik</th>
                      <th className="py-2 px-2.5 text-right">Puan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 font-mono tabular-nums">
                    {career.standings.map((row, idx) => (
                      <tr key={row.horseId} className={row.isPlayer ? 'bg-amber-500/15 text-amber-200 font-bold' : ''}>
                        <td className="py-2 px-2.5">{idx + 1}.</td>
                        <td className="py-2 px-2.5 font-sans">{row.name}</td>
                        <td className="py-2 px-2.5 text-center">{row.starts}</td>
                        <td className="py-2 px-2.5 text-center">{row.wins}</td>
                        <td className="py-2 px-2.5 text-right font-extrabold">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 3: SERBEST / HIZLI YARIŞ & VS 2 KİŞİLİK */}
        {subTab === 'free' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-5 bg-[#0d1522] rounded-xl border border-white/10 p-3.5 space-y-3">
              <div>
                <h3 className="font-display text-sm font-extrabold text-white">
                  Serbest / Hızlı Yarış &amp; VS (KURGU)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Hipodrom, pist, mesafe ve ırkı seçerek anında koş. VS modunda aynı cihazda iki oyuncu yarışır!
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-400">Hipodrom Teması</span>
                  <select
                    value={freeCity}
                    onChange={(e) => setFreeCity(e.target.value as typeof freeCity)}
                    className="w-full rounded-lg bg-slate-900 border border-white/15 px-2.5 py-2 text-white font-bold"
                  >
                    <option value="İstanbul">İstanbul Veliefendi (Gece)</option>
                    <option value="Ankara">Ankara 75. Yıl (Gündüz)</option>
                    <option value="İzmir">İzmir Şirinyer (Gece)</option>
                    <option value="Genel">Anadolu Genel Pist</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-400">Pist Türü</span>
                  <select
                    value={freeSurface}
                    onChange={(e) => setFreeSurface(e.target.value as typeof freeSurface)}
                    className="w-full rounded-lg bg-slate-900 border border-white/15 px-2.5 py-2 text-white font-bold"
                  >
                    <option value="Çim">Çim</option>
                    <option value="Kum">Kum</option>
                    <option value="Sentetik">Sentetik</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-400">Mesafe</span>
                  <select
                    value={freeDistance}
                    onChange={(e) => setFreeDistance(Number(e.target.value))}
                    className="w-full rounded-lg bg-slate-900 border border-white/15 px-2.5 py-2 text-white font-bold"
                  >
                    {[1200, 1400, 1600, 1900, 2000, 2400].map((d) => (
                      <option key={d} value={d}>{d} m</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-400">Irk</span>
                  <select
                    value={freeBreed}
                    onChange={(e) => setFreeBreed(e.target.value as BreedType)}
                    className="w-full rounded-lg bg-slate-900 border border-white/15 px-2.5 py-2 text-white font-bold"
                  >
                    <option value="İngiliz">İngiliz</option>
                    <option value="Arap">Arap</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => launchFreeOrVsRace(false)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Tek Kişi Başlat</span>
                </button>
                <button
                  type="button"
                  onClick={() => launchFreeOrVsRace(true)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                >
                  <Swords className="w-4 h-4" />
                  <span>VS (2 Kişi Bölünmüş)</span>
                </button>
              </div>
              <p className="text-[10.5px] text-slate-400">
                VS Modu Klavye: 1. Oyuncu <span className="text-white font-mono">W/S/A/D + Q/E</span> · 2. Oyuncu{' '}
                <span className="text-white font-mono">Oklar + , / .</span> (Mobilde yatay bölünmüş çoklu dokunma).
              </p>
            </div>

            <div className="lg:col-span-7 bg-[#0d1522] rounded-xl border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-white">Kurgu Müsabaka Kadrosu (P1 &amp; P2 Seçimi)</span>
                <span className="text-[10px] font-bold text-amber-300">KURGU · {freeSyntheticSnapshot.runners.length} At</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[300px] overflow-y-auto">
                {freeSyntheticSnapshot.runners.map((r) => {
                  const isP1 = selectedHorseId === r.horse.id || (!freeSyntheticSnapshot.runners.some((x) => x.horse.id === selectedHorseId) && r.horse.startNumber === '1');
                  const isP2 = p2HorseId === r.horse.id;
                  return (
                    <div
                      key={r.horse.id}
                      className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">#{r.horse.startNumber} {r.horse.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.power.traits.runningStyle} · {r.power.totalScore}p
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedHorseId(r.horse.id)}
                          className={`px-2 py-1 rounded text-[10px] font-extrabold ${
                            isP1 ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          1.O
                        </button>
                        <button
                          type="button"
                          onClick={() => setP2HorseId(r.horse.id)}
                          className={`px-2 py-1 rounded text-[10px] font-extrabold ${
                            isP2 ? 'bg-sky-400 text-slate-950' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          2.O
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 4: HARA, ÇİFTLEŞTİRME & FORMA TASARIMCISI */}
        {subTab === 'hara' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Stable & Market */}
            <div className="lg:col-span-7 space-y-3">
              <div className="bg-[#0d1522] rounded-xl border border-white/10 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-extrabold text-white">Kendi Haran (HARA)</h3>
                  <span className="font-mono text-xs font-bold text-amber-400">{saveProfile.points} PTS</span>
                </div>
                {haraMsg && (
                  <div className="rounded-lg bg-amber-500/15 border border-amber-400/40 px-2.5 py-1.5 text-[11px] text-amber-200 font-semibold">
                    {haraMsg}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {haraHorses.map((h) => (
                    <div key={h.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-2.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-white truncate">{h.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-slate-300">
                          {h.breed} · {h.sex}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Hız {h.speedStat} · Day {h.staminaStat} · İvm {h.accelStat} · Viraj {h.cornerStat}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-300">
                        <span>{h.starts} Start / {h.wins} G · Kondisyon %{h.conditionPct}</span>
                        {h.retired ? (
                          <span className="text-emerald-300 font-bold">Emekli (Damızlık)</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const res = retireHaraHorse(h.id);
                              setSaveProfile(res.profile);
                              setHaraMsg(res.ok ? `${h.name} damızlık olarak emekliye ayrıldı.` : res.error || null);
                            }}
                            className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-amber-300 font-bold"
                          >
                            Emekli Et (20K)
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Horse Market */}
              <div className="bg-[#0d1522] rounded-xl border border-white/10 p-3 space-y-2">
                <h4 className="font-display text-xs font-extrabold text-slate-200 uppercase tracking-wide">
                  Oyun Üretimi Safkan Pazarı (PTS)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {marketHorses.map((mh) => (
                    <div key={mh.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{mh.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {mh.breed} {mh.sex} · Hız {mh.speedStat} · Day {mh.staminaStat} {mh.retired ? '· Damızlık' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const res = buyHaraHorse(mh);
                          setSaveProfile(res.profile);
                          setHaraMsg(res.ok ? `${mh.name} harana katıldı!` : res.error || null);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px] shrink-0"
                      >
                        {mh.pricePts} PTS
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Breeding Box */}
              <div className="bg-[#0d1522] rounded-xl border border-white/10 p-3 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-extrabold text-white">
                  <HeartHandshake className="w-4 h-4 text-emerald-400" />
                  <span>Çiftleştirme (Aynı Irk · Emekli Kısrak + Aygır · 140 PTS)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={marePickId}
                    onChange={(e) => setMarePickId(e.target.value)}
                    className="rounded-lg bg-slate-900 border border-white/15 px-2 py-1.5 text-white"
                  >
                    <option value="">Emekli Kısrak Seç</option>
                    {haraHorses.filter((h) => h.retired && h.sex === 'Kısrak').map((h) => (
                      <option key={h.id} value={h.id}>{h.name} ({h.breed})</option>
                    ))}
                  </select>
                  <select
                    value={stallionPickId}
                    onChange={(e) => setStallionPickId(e.target.value)}
                    className="rounded-lg bg-slate-900 border border-white/15 px-2 py-1.5 text-white"
                  >
                    <option value="">Emekli Aygır Seç</option>
                    {haraHorses.filter((h) => h.retired && h.sex === 'Aygır').map((h) => (
                      <option key={h.id} value={h.id}>{h.name} ({h.breed})</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={foalNameInput}
                    onChange={(e) => setFoalNameInput(e.target.value)}
                    placeholder="Tay Adı (Örn: ŞAMPİYON)"
                    className="rounded-lg bg-slate-900 border border-white/15 px-2 py-1.5 text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const res = breedHaraPair(marePickId, stallionPickId, foalNameInput, seedInput);
                    setSaveProfile(res.profile);
                    setHaraMsg(res.ok && res.foal ? `Yeni tay doğdu: ${res.foal.name} (Hız ${res.foal.speedStat})` : res.error || null);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs"
                >
                  Tay Üret (140 PTS)
                </button>
              </div>
            </div>

            {/* Live Jersey Silk Designer */}
            <div className="lg:col-span-5 bg-[#0d1522] rounded-xl border border-white/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-extrabold text-white">Forma Tasarımcısı</h3>
                  <p className="text-[11px] text-slate-400">Kariyer &amp; Hara koşularında formanı giyersin.</p>
                </div>
                <SilkJerseyPreview silk={customSilk} size={64} />
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="font-bold text-slate-300 mb-1">Ana Renk</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SILK_COLOR_SWATCHES.map((c) => (
                      <button
                        key={`p-${c}`}
                        type="button"
                        onClick={() => setSaveProfile(saveCustomSilkInProfile({ ...customSilk, primaryColor: c }))}
                        className={`w-6 h-6 rounded-md border-2 ${customSilk.primaryColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-slate-300 mb-1">İkinci Renk (Desen)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SILK_COLOR_SWATCHES.map((c) => (
                      <button
                        key={`s-${c}`}
                        type="button"
                        onClick={() => setSaveProfile(saveCustomSilkInProfile({ ...customSilk, secondaryColor: c }))}
                        className={`w-6 h-6 rounded-md border-2 ${customSilk.secondaryColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-slate-300 mb-1">Kask Rengi</div>
                  <div className="flex flex-wrap gap-1.5">
                    {SILK_COLOR_SWATCHES.map((c) => (
                      <button
                        key={`h-${c}`}
                        type="button"
                        onClick={() => setSaveProfile(saveCustomSilkInProfile({ ...customSilk, helmetColor: c }))}
                        className={`w-6 h-6 rounded-md border-2 ${customSilk.helmetColor === c ? 'border-white scale-110' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-slate-300 mb-1">Forma Deseni (8 Seçenek)</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SILK_PATTERN_LABELS.map((label, idx) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setSaveProfile(saveCustomSilkInProfile({ ...customSilk, pattern: idx }))}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold text-left ${
                          customSilk.pattern === idx ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {idx + 1}. {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SUB-TAB 5: PROGRAM YÜKLE (METİN/PDF AYRIŞTIRMA + JSON + CANLI) */}
        {subTab === 'bulletin' && (
          <div className="bg-slate-100 text-slate-900 rounded-xl p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                Bülten Merkezi &amp; Program İçe Aktarma
              </h3>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setImportedData(null);
                    setUseDemoFallback(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${
                    activeSource.id === 'tjk_app_live' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
                  }`}
                >
                  Canlı Uygulama Bülteni
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportedData(null);
                    setUseDemoFallback(true);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${
                    activeSource.id === 'demo_fallback' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
                  }`}
                >
                  Demo Bülten (Çevrimdışı)
                </button>
              </div>
            </div>

            {/* Search & Surface Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[200px] bg-white border border-slate-300 rounded-xl px-3 py-1.5 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Hipodrom, koşu türü veya at ara..."
                  className="w-full bg-transparent text-xs font-medium text-slate-900 outline-none"
                />
              </div>
              {(['ALL', 'ÇİM', 'KUM', 'SENTETİK'] as const).map((surf) => (
                <button
                  key={surf}
                  type="button"
                  onClick={() => setSurfaceFilter(surf)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${
                    surfaceFilter === surf ? 'bg-rose-600 text-white' : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  {surf === 'ALL' ? 'Tüm Pistler' : surf}
                </button>
              ))}
            </div>

            {/* Hippodrome Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {activeHippos.map((hippo, hIdx) => {
                const matchingRaces = hippo.races.filter((r) => {
                  const sOk =
                    surfaceFilter === 'ALL' ||
                    (r.surfaceLabel || r.surface || '').toLocaleUpperCase('tr-TR').includes(surfaceFilter);
                  const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
                  const qOk =
                    !q ||
                    hippo.name.toLocaleLowerCase('tr-TR').includes(q) ||
                    (r.type || '').toLocaleLowerCase('tr-TR').includes(q) ||
                    r.horses.some((h) => h.name.toLocaleLowerCase('tr-TR').includes(q));
                  return sOk && qOk;
                });
                if (matchingRaces.length === 0) return null;
                return (
                  <div key={`${hippo.key}_${hIdx}`} className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display text-sm font-extrabold text-slate-900">{hippo.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {matchingRaces.length} Koşu · {hippo.date}
                        </div>
                      </div>
                      {hippo.weather && <WeatherTrackBadge weather={hippo.weather} compact />}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {matchingRaces.map((r) => {
                        const rIdx = hippo.races.findIndex((x) => x.number === r.number);
                        return (
                          <button
                            key={`b-r-${r.number}`}
                            type="button"
                            onClick={() => {
                              if (activeSource.id === 'tjk_app_live') {
                                onSelectHippodromeIndex(hIdx);
                                onSelectRaceIndex(Math.max(0, rIdx));
                              } else {
                                setLocalHippoIdx(hIdx);
                                setLocalRaceIdx(Math.max(0, rIdx));
                              }
                              setSubTab('arena');
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-900 hover:text-white text-[11px] font-bold text-slate-800 transition"
                          >
                            {r.number}.K ({r.distanceMeters || 1400}m)
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* TJK PDF/Program Text Paste Parser */}
            <div className="pt-2 border-t border-slate-300 space-y-2">
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>TJK PDF / Metin Program Yapıştır (Takı, Eküri ve Son 6 Otomatik Ayrıştırır)</span>
              </div>
              <p className="text-[11px] text-slate-600">
                İndirdiğiniz TJK Günlük Yarış Programı PDF metnini doğrudan kopyalayıp yapıştırın (Örn: &quot;1. Koşu 1400m. Çim&quot; ve &quot;1(2) KARTAL KG 4y 58,0 H.KARATAŞ 82 21 12131&quot;).
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={3}
                  value={rawProgramText}
                  onChange={(e) => setRawProgramText(e.target.value)}
                  placeholder="TJK PDF veya web sayfasından kopyaladığınız yarış metnini yapıştırın..."
                  className="flex-1 rounded-xl p-2 font-mono text-[11px] text-slate-800 bg-white border border-slate-300"
                />
                <button
                  type="button"
                  onClick={handleImportTjkText}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs font-bold shrink-0"
                >
                  Metni Ayrıştır
                </button>
              </div>
            </div>

            {/* JSON Import Adapter */}
            <div className="pt-2 border-t border-slate-300 space-y-2">
              <div className="text-xs font-bold text-slate-800">Harici JSON İçe Aktar</div>
              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={2}
                  value={jsonInputText}
                  onChange={(e) => setJsonInputText(e.target.value)}
                  placeholder='{"hippodromes": [...]} yapıştırın...'
                  className="flex-1 rounded-xl p-2 font-mono text-[11px] text-slate-800 bg-white border border-slate-300"
                />
                <button
                  type="button"
                  onClick={handleImportJson}
                  className="bg-slate-900 text-white px-4 py-2 rounded-xl text-xs font-bold shrink-0"
                >
                  JSON Yükle
                </button>
              </div>
              {jsonError && <p className="text-xs text-rose-600 font-semibold">{jsonError}</p>}
            </div>
          </div>
        )}

        {/* SUB-TAB 6: ARŞİV */}
        {subTab === 'archive' && (
          <div className="bg-slate-100 text-slate-900 rounded-xl p-3 sm:p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5">
                <h4 className="font-display text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Güç Modeli İsabeti (Arşiv)</span>
                </h4>
                <p className="text-xs text-slate-600">
                  Oynanan {modelAccuracyStats.total} yarışta Güç Puanı İlk 3 adaylarının simülasyon podyumuna girme oranı:{' '}
                  <span className="font-mono font-extrabold text-slate-900">
                    {modelAccuracyStats.hitRatePct !== null ? `%${modelAccuracyStats.hitRatePct}` : 'Henüz veri yok'}
                  </span>
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <h4 className="font-display text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-amber-600" />
                  <span>Başarımlar ({saveProfile.achievements.length}/5)</span>
                </h4>
                {saveProfile.achievements.length === 0 ? (
                  <p className="text-xs text-slate-500">İlk yarışını tamamlayarak başarım kazan.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {saveProfile.achievements.map((a) => (
                      <span
                        key={a.id}
                        className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-1 rounded-lg"
                        title={a.description}
                      >
                        {a.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
              <h4 className="font-display text-sm font-extrabold text-slate-900">
                Oynanan Koşular &amp; Kayıtlı Tekrarlar
              </h4>
              {saveProfile.history.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">Henüz oyun içi yarış tamamlanmadı.</p>
              ) : (
                <div className="space-y-1.5">
                  {saveProfile.history.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => openArchivePreview(item)}
                      className="rounded-xl p-2.5 bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-100 transition text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {item.hippodromeName} · {item.raceNumber}. Koşu ({item.distanceMeters}m {item.surfaceLabel})
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          1. #{item.results[0]?.startNumber} {item.results[0]?.name} · Mod: {item.playMode}
                          {item.playerHorseName ? ` · Atın: ${item.playerHorseName} (${item.playerFinishRank}.)` : ''}
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="font-extrabold text-amber-700">+{item.pointsEarned} PTS</div>
                        <div className="text-[10px] text-slate-500">+{item.xpEarned || 30} XP</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {previewSummary && (
                <div className="mt-3 p-3 rounded-xl bg-slate-900 text-white space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">
                      Arşiv Özeti · {previewSummary.hippodromeName} {previewSummary.raceNumber}.K
                    </span>
                    <button type="button" onClick={() => setPreviewSummary(null)} className="text-slate-400 hover:text-white">
                      Kapat
                    </button>
                  </div>
                  {previewPhotoUrl && (
                    <img src={previewPhotoUrl} alt="Kayıtlı Foto Finiş" className="w-full max-h-44 object-cover rounded-lg border border-white/15" />
                  )}
                  <div className="text-[11px] text-slate-300">
                    IndexedDB Tekrar Kareleri: {previewReplayLen} kare · Gerçek sonuçla eşleşme:{' '}
                    {previewSummary.realTop3MatchCount !== null ? `${previewSummary.realTop3MatchCount}/3` : 'Bekleniyor'}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUB-TAB 7: AYARLAR & QA */}
        {subTab === 'settings' && (
          <div className="bg-slate-100 text-slate-900 rounded-xl p-3 sm:p-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-3 flex flex-wrap items-center gap-3 text-xs">
                <select
                  aria-label="Varyans Modu"
                  value={saveProfile.settings.varianceMode}
                  onChange={(e) => updateSettings({ varianceMode: e.target.value as GameVarianceMode })}
                  className="rounded-lg px-2.5 py-1.5 font-bold text-slate-800 bg-slate-50 border border-slate-300"
                >
                  <option value="gercekci">Gerçekçi Varyans</option>
                  <option value="dengeli">Dengeli Varyans</option>
                  <option value="surprizli">Sürprizli Varyans</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      powerMode: saveProfile.settings.powerMode === 'puana_gore' ? 'esit_guc' : 'puana_gore',
                    })
                  }
                  className="rounded-lg px-2.5 py-1.5 font-bold text-slate-800 bg-slate-100 border border-slate-300"
                >
                  {saveProfile.settings.powerMode === 'puana_gore' ? 'Puana Göre' : 'Eşit Güç (60)'}
                </button>
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveProfile.settings.showMarketInfo}
                    onChange={(e) => updateSettings({ showMarketInfo: e.target.checked })}
                    className="accent-rose-600"
                  />
                  <span>AGF Göster</span>
                </label>
                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="font-semibold text-slate-600">Tohum:</span>
                  <input
                    type="number"
                    value={seedInput}
                    onChange={(e) => setSeedInput(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 rounded-lg px-2 py-1 font-mono text-slate-800 text-center bg-slate-50 border border-slate-300"
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Sliders className="w-4 h-4 text-rose-600" />
                    <span>Güç Puanı Motoru Ağırlıkları</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => updateSettings({ weights: { ...DEFAULT_GAME_POWER_WEIGHTS } })}
                    className="text-xs font-bold text-rose-600 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Varsayılana Dön</span>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  {(
                    [
                      { key: 'form', label: 'Son 6 Form' },
                      { key: 'classHp', label: 'Sınıf / Handikap' },
                      { key: 'distance', label: 'Mesafe Uygunluğu' },
                      { key: 'surface', label: 'Pist / Zemin Uyumu' },
                      { key: 'weight', label: 'Kilo Etkisi' },
                      { key: 'jockey', label: 'Jokey Etkisi' },
                      { key: 'condition', label: 'Dinlenme / Kondisyon' },
                      { key: 'gate', label: 'Kulvar / Start Pozisyonu' },
                    ] as Array<{ key: keyof GamePowerWeights; label: string }>
                  ).map((item) => (
                    <label key={item.key} className="block">
                      <div className="flex justify-between font-semibold text-slate-700 mb-0.5">
                        <span>{item.label}</span>
                        <span className="font-mono tabular-nums">{saveProfile.settings.weights[item.key]}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        value={saveProfile.settings.weights[item.key]}
                        onChange={(e) => updateWeight(item.key, Number(e.target.value))}
                        className="w-full accent-rose-600"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5 text-xs">
                  <h4 className="font-display text-sm font-extrabold text-slate-900">
                    Grafik, Ses, Titreşim &amp; Kayıt Yönetimi
                  </h4>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700">3D Grafik Kalitesi</span>
                    <select
                      value={saveProfile.settings.graphicsQuality}
                      onChange={(e) =>
                        updateSettings({ graphicsQuality: e.target.value as GameSettingsState['graphicsQuality'] })
                      }
                      className="rounded-lg px-2.5 py-1.5 font-bold text-slate-800 bg-slate-50 border border-slate-300"
                    >
                      <option value="low">Düşük (Pil Tasarrufu)</option>
                      <option value="medium">Orta (60 FPS Dengeli)</option>
                      <option value="high">Yüksek (Gölgeler &amp; 2x DPR)</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between pt-1 cursor-pointer">
                    <span className="font-semibold text-slate-700">Sesli Spiker (tr-TR Web Speech)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(saveProfile.settings.audioMix.ttsEnabled)}
                      onChange={(e) =>
                        updateSettings({
                          audioMix: { ...saveProfile.settings.audioMix, ttsEnabled: e.target.checked },
                        })
                      }
                      className="accent-emerald-600"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="font-semibold text-slate-700">Dokunsal Titreşim (Haptic)</span>
                    <input
                      type="checkbox"
                      checked={saveProfile.settings.vibrationEnabled !== false}
                      onChange={(e) => updateSettings({ vibrationEnabled: e.target.checked })}
                      className="accent-emerald-600"
                    />
                  </label>

                  <label className="block pt-1">
                    <div className="flex justify-between font-semibold text-slate-700 mb-0.5">
                      <span>Kontrol Hassasiyeti</span>
                      <span className="font-mono">{(saveProfile.settings.controlSensitivity ?? 1.0).toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={15}
                      value={Math.round((saveProfile.settings.controlSensitivity ?? 1.0) * 10)}
                      onChange={(e) => updateSettings({ controlSensitivity: Number(e.target.value) / 10 })}
                      className="w-full accent-rose-600"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => void clearGameMediaCache()}
                      className="px-3 py-1.5 rounded-xl font-bold text-slate-700 bg-slate-100 border border-slate-300"
                    >
                      Tekrar Önbelleğini Temizle
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([JSON.stringify(saveProfile, null, 2)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `tjk-oyun-kayit-${dateStr}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="px-3 py-1.5 rounded-xl font-bold text-slate-700 bg-slate-100 border border-slate-300 inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Kaydı Dışa Aktar</span>
                    </button>
                    {!resetConfirmOpen ? (
                      <button
                        type="button"
                        onClick={() => setResetConfirmOpen(true)}
                        className="px-3 py-1.5 rounded-xl font-bold text-rose-700 bg-rose-50 border border-rose-200"
                      >
                        İlerlemeyi Sıfırla
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSaveProfile(resetAllGameProgress());
                            setResetConfirmOpen(false);
                          }}
                          className="px-3 py-1.5 rounded-xl font-bold text-white bg-rose-600"
                        >
                          Onayla: Tümünü Sıfırla
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetConfirmOpen(false)}
                          className="px-2.5 py-1.5 rounded-xl font-bold text-slate-600 bg-slate-200"
                        >
                          İptal
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Automated QA Self-Test Runner */}
                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-extrabold text-slate-900">
                      Otomatik QA Test Paketi
                    </h4>
                    <button
                      type="button"
                      onClick={handleRunQaTests}
                      className="bg-slate-900 text-white px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Testleri Çalıştır</span>
                    </button>
                  </div>
                  {qaOutput.length > 0 && (
                    <div className="space-y-1.5">
                      {qaOutput.map((t, i) => (
                        <div key={i} className="rounded-lg p-2 bg-slate-50 border border-slate-200 flex items-start gap-2">
                          {t.pass ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <div className="font-bold text-slate-900">{t.name}</div>
                            <div className="text-[11px] text-slate-600">{t.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* QUIET SINGLE-LINE DISCLAIMER FOOTER */}
      <div className="shrink-0 px-3 py-1.5 bg-[#0c131f] border-t border-white/10 text-[10px] text-slate-400 flex items-center justify-between gap-2">
        <span className="truncate">
          Gerçek para ve bahis içermez. Yalnız sanal XP ve PTS ile oynanan 3D yarış simülasyonudur.
        </span>
        <span className="font-mono shrink-0 text-slate-500">{dateStr}</span>
      </div>

      {/* ON-DEMAND HORSE DETAIL / RADAR MODAL */}
      {detailEntry && (
        <div
          className="fixed inset-0 z-[9500] bg-slate-950/80 flex items-center justify-center p-3"
          onClick={() => setDetailModalHorseId(null)}
        >
          <div
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-2xl bg-slate-100 text-slate-900 p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">
                  #{detailEntry.horse.startNumber} · {detailEntry.horse.age} · {detailEntry.horse.coatColor} ·{' '}
                  {detailEntry.power.confidenceFactorText || '8/8 faktör'}
                </div>
                <h4 className="font-display text-base font-extrabold text-slate-900">{detailEntry.horse.name}</h4>
                <div className="text-xs text-slate-600">
                  Jokey: <span className="font-semibold text-slate-900">{detailEntry.horse.jockey}</span> · Takı: {detailEntry.horse.equipment || 'Yok'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="text-right">
                  <div className="font-mono text-xl font-extrabold text-amber-700 tabular-nums">
                    {detailEntry.power.totalScore}
                    <span className="text-xs text-slate-500">/100</span>
                  </div>
                  <div className="text-[10px] font-semibold text-slate-600">
                    {detailEntry.power.conditionStatus || 'İyi'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailModalHorseId(null)}
                  className="w-7 h-7 rounded-lg bg-slate-200 hover:bg-slate-300 flex items-center justify-center text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 bg-white rounded-xl p-2 border border-slate-200">
              <MiniFormSparkline positions={detailEntry.power.formPositions} />
              <div className="flex items-center gap-2 text-[11px]">
                <span className="font-bold text-slate-800">{detailEntry.power.traits.runningStyle}</span>
                <span className="font-mono text-emerald-700">Kond. {detailEntry.power.traits.stamina}</span>
                {detailEntry.power.estimatedOdds && (
                  <span className="font-mono text-amber-700">~{detailEntry.power.estimatedOdds.toFixed(2)}g</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => toggleCompare(detailEntry.horse.id)}
                className={`px-2 py-1 rounded text-[10px] font-bold ${
                  compareIds.includes(detailEntry.horse.id) ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {compareIds.includes(detailEntry.horse.id) ? 'Kıyasta' : 'Kıyasla'}
              </button>
            </div>

            <div className="bg-white rounded-xl p-2 border border-slate-200 flex justify-center">
              <GameRadarChart
                components={detailEntry.power.components}
                compareComponents={compareEntries.find((c) => c.horse.id !== detailEntry.horse.id)?.power.components || null}
                primaryLabel={`#${detailEntry.horse.startNumber} ${detailEntry.horse.name}`}
                compareLabel={
                  compareEntries.find((c) => c.horse.id !== detailEntry.horse.id)
                    ? `#${compareEntries.find((c) => c.horse.id !== detailEntry.horse.id)!.horse.startNumber}`
                    : undefined
                }
              />
            </div>

            <div className="bg-white rounded-xl p-2.5 border border-slate-200 space-y-1">
              <div className="text-[11px] font-extrabold text-slate-900">Bu puana neden?</div>
              <p className="text-xs text-slate-700 leading-relaxed">{detailEntry.power.explanation}</p>
            </div>

            {compareEntries.length >= 2 && (
              <div className="bg-white rounded-xl p-2.5 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900">Safkan Karşılaştırma ({compareEntries.length})</span>
                  <button type="button" onClick={() => setCompareIds([])} className="text-[11px] font-bold text-rose-600">
                    Temizle
                  </button>
                </div>
                <HorseComparisonGrid runners={compareEntries} />
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setDetailModalHorseId(null);
                setSelectedHorseId(detailEntry.horse.id);
                launchBulletinRace();
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <Flame className="w-4 h-4" />
              <span>#{detailEntry.horse.startNumber} {detailEntry.horse.name} ile Koş</span>
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Playable 3D Game Modal */}
      {isRaceOpen && (
        <GameRace3D
          snapshot={effectiveRaceSnapshot}
          playMode={effectivePlayMode}
          playerHorseId={effectiveP1Id}
          p2HorseId={effectiveP2Id}
          predictedTop3Ids={predictedTop3Ids}
          varianceMode={saveProfile.settings.varianceMode}
          graphicsQuality={saveProfile.settings.graphicsQuality}
          vibrationEnabled={saveProfile.settings.vibrationEnabled !== false}
          controlSensitivity={saveProfile.settings.controlSensitivity ?? 1.0}
          isFirstRaceTutorial={saveProfile.racesPlayed === 0}
          seed={seedInput}
          initialAudioMix={saveProfile.settings.audioMix}
          onUpdateAudioMix={(mix) => updateSettings({ audioMix: mix })}
          onRaceFinished={(summary) => {
            const res = recordGameRaceOutcome(summary, {
              underdogBonus: isUnderdogMount,
              randomMountBonus: randomMountBonusActive,
            });
            setSaveProfile(res.profile);
          }}
          onLiveFieldUpdate={handleLiveFieldUpdate}
          onClose={() => {
            setIsRaceOpen(false);
            setActiveRaceOverride(null);
            setLiveFieldState(null);
          }}
        />
      )}
    </div>
  );

  return stageContent;
};

export default GameHubPanel;
