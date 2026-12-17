import React, { useMemo, useState } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import {
  Award,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Lock,
  MapPin,
  Play,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  Trophy,
  Tv,
  AlertTriangle,
  BrainCircuit,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import {
  AlgorithmSettings,
  AlgorithmWeightKey,
  ArchivedRacePrediction,
  CalibrationReport,
  DEFAULT_GANYANBOT_CONFIG,
  GanyanBotAltiliLeg,
  GanyanBotAltiliResult,
  GanyanBotAnalysisConfig,
  GanyanBotCacheEntry,
  GanyanBotLearningLedger,
  GanyanBotSingleRacePick,
  GanyanBotSingleRaceResult,
  Hippodrome,
  Horse,
  Race,
} from '../types';
import {
  BOT_WEIGHT_BOUNDS,
  createBotConfigFromSettings,
  GANYANBOT_PRESETS,
  normalizeBotWeights,
} from '../services/botCalibrationBridge';
import { raceHasOfficialResults } from '../services/tjkService';
import type { ConditionalLogitWeights } from '../services/conditionalLogit';
import type { EmpiricalEntityPriors } from '../types';
import SocialCouponShareModal, {
  formatTlCurrency,
  ShareableCouponData,
} from './SocialCouponShareModal';
import WeatherTrackBadge from './WeatherTrackBadge';

export type {
  GanyanBotAltiliLeg,
  GanyanBotAltiliResult,
  GanyanBotCacheEntry,
  GanyanBotSingleRacePick,
  GanyanBotSingleRaceResult,
};

export interface GanyanBotJobState {
  cacheKey: string;
  busy: boolean;
  statusMsg: string;
  errorMsg: string | null;
  hippoName: string;
  mode: 'altili' | 'race';
  label: string;
  targetHippoIdx: number;
  targetRaceIdx: number;
  altiliWindow?: 'first' | 'second';
}

export interface GanyanBotStartParams {
  cacheKey: string;
  mode: 'altili' | 'race';
  targetHippoIdx: number;
  targetRaceIdx: number;
  altiliWindow: 'first' | 'second';
  windowLabel: string;
  targetIndices: number[];
  forceRefresh?: boolean;
}

interface GanyanBotPanelProps {
  hippodromes: Hippodrome[];
  selectedHippodromeIndex: number;
  selectedRaceIndex: number;
  settings: AlgorithmSettings;
  isCurrentHippoLocked: boolean;
  calibrationReport?: CalibrationReport | null;
  intelOverrides?: {
    empiricalPriors?: EmpiricalEntityPriors;
    segmentTemperatures?: Record<string, number>;
    conditionalLogitWeights?: Partial<ConditionalLogitWeights>;
    calibrationStatus?: 'calibrated' | 'research_only';
    modelVersion?: string;
  };
  botMode?: 'altili' | 'race';
  onChangeBotMode?: (mode: 'altili' | 'race') => void;
  altiliWindow?: 'first' | 'second';
  onChangeAltiliWindow?: (win: 'first' | 'second') => void;
  botConfig?: GanyanBotAnalysisConfig;
  onChangeBotConfig?: (next: GanyanBotAnalysisConfig) => void;
  onSyncBotConfigFromMain?: () => void;
  botLearningLedger?: GanyanBotLearningLedger | null;
  onApplyBotLearningToMain?: () => void;
  botLearningStatusMsg?: string | null;
  botCache: Record<string, GanyanBotCacheEntry>;
  activeJobs?: Record<string, GanyanBotJobState>;
  onStartAnalysis: (params: GanyanBotStartParams) => void;
  onClearJobError?: (cacheKey: string) => void;
  onSelectHippodromeIndex: (idx: number) => void;
  onSelectRaceIndex: (idx: number) => void;
  onInspectHorse: (raceIndex: number, horse: Horse) => void;
  onOpenProgramAtRace: (raceIndex: number) => void;
  onWatchSimulationAtRace: (raceIndex: number) => void;
  onFetchOfficialResults?: (hippo: Hippodrome) => void;
  resultsRefreshing?: boolean;
  altiliUnitPrice?: number;
  userGeminiApiKey?: string;
  onUserGeminiApiKeyChange?: (key: string) => void;
  isAdmin?: boolean;
  raceArchives?: ArchivedRacePrediction[];
  onNavigateTab?: (tab: 'program' | 'dashboard' | 'results') => void;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

function normalizeJockeyToken(name: string): string {
  return String(name || '')
    .toLocaleUpperCase('tr-TR')
    .replace(/[^A-ZÇĞİÖŞÜ]/g, '')
    .slice(-6);
}

export function serializeRaceForBot(race: Race, hippo: Hippodrome) {
  const weatherParts: string[] = [];
  if (hippo.weather?.text) weatherParts.push(hippo.weather.text);
  if (hippo.weather?.temperature !== null && hippo.weather?.temperature !== undefined) {
    weatherParts.push(`${hippo.weather.temperature}°C`);
  }
  if (hippo.weather?.dirtCondition) weatherParts.push(`Kum: ${hippo.weather.dirtCondition}`);
  if (hippo.weather?.turfCondition) weatherParts.push(`Çim: ${hippo.weather.turfCondition}`);
  if (hippo.weather?.hourly?.surfaceModifier) {
    weatherParts.push(hippo.weather.hourly.surfaceModifier);
  }

  return {
    raceNumber: race.number,
    time: race.time,
    distance: race.distance,
    surfaceLabel: race.surfaceLabel,
    raceType: race.type,
    paceScenario: race.paceScenario || 'Dengeli',
    weatherSummary: weatherParts.join(' · '),
    runners: race.horses
      .filter((h) => !h.scratched)
      .map((h) => {
        const recentPast = (h.pastRaces || [])
          .slice(0, 3)
          .map(
            (pr) =>
              `${pr.date} ${pr.distance}m ${pr.surfaceType}:${pr.position}.(${pr.time || '-'})`
          )
          .join(', ');
        const recentGallops = (h.gallops || [])
          .slice(0, 2)
          .map((g) => `${g.date} ${g.workType}(${g.status || '-'}):${g.t600 || g.t800 || g.t1000 || g.t400 || '-'}`)
          .join(', ');
        const surfStat = (h.surfaceStats || [])
          .slice(0, 2)
          .map((s) => `${s.category}:${s.starts}k/${s.firsts}v/${s.seconds}i`)
          .join(', ');

        const effW = Math.max(46, (h.weight || 55) - (h.apprenticeAllowance || 0));
        const hpPerKg = h.handicap > 0 ? Number((h.handicap / effW).toFixed(2)) : 0;
        const raceJockeyTok = normalizeJockeyToken(h.jockey);
        const jockeyInGallops =
          raceJockeyTok.length >= 3 &&
          (h.gallops || []).some((g) => normalizeJockeyToken(g.jockey) === raceJockeyTok);

        return {
          startNumber: h.startNumber,
          name: h.name,
          age: h.age,
          weight: h.weight,
          apprenticeAllowance: h.apprenticeAllowance || 0,
          jockey: h.jockey,
          trainer: h.trainer || '-',
          handicap: h.handicap || 0,
          hpPerKg,
          son20: h.son20 || 0,
          daysSinceLastRace: h.daysSinceLastRace || 0,
          lastSix: h.lastSix || '',
          bestTime: h.bestTime || '',
          equipment: h.equipment || '',
          agfPct: Number((h.agfPercentage || 0).toFixed(1)),
          agf2Pct: Number((h.agf2Percentage || 0).toFixed(1)),
          agfRank: h.agfRank || 0,
          runningStyle: h.scoreBreakdown?.runningStyle || 'UNKNOWN',
          modelScore: Math.round(h.predictionScore || 0),
          safGucScore: Math.round(h.scoreBreakdown?.safGucScore || 0),
          fundamentalRank: h.scoreBreakdown?.fundamentalRank || 0,
          reconciliationTag: h.scoreBreakdown?.reconciliationTag || 'Dengeli Aday',
          winProbPct: Number((h.scoreBreakdown?.winProbPct || 0).toFixed(1)),
          top3ProbPct: Number((h.scoreBreakdown?.top3ProbPct || 0).toFixed(1)),
          surpriseIndex: Math.round(h.scoreBreakdown?.surpriseIndex || 0),
          surpriseSignals: h.scoreBreakdown?.surpriseSignals || [],
          layoffVerdict: h.scoreBreakdown?.expertPerspective?.layoffVerdict || 'Standart Aralık',
          postMonthState: h.scoreBreakdown?.postMonthStateLabel || '',
          calendarTag: h.scoreBreakdown?.calendarProfile?.cadenceTag || '',
          calendarSummary: h.scoreBreakdown?.calendarProfile?.summary || '',
          starts30d: h.scoreBreakdown?.calendarProfile?.startsLast30d || 0,
          starts60d: h.scoreBreakdown?.calendarProfile?.startsLast60d || 0,
          fieldEdgeSummary: h.scoreBreakdown?.fieldEdgeSummary?.summary || '',
          safGucGapVsNext: h.scoreBreakdown?.fieldEdgeSummary?.safGucGapVsNext ?? 0,
          h2hSummary: h.scoreBreakdown?.h2hSummary?.label || '',
          formTrend: h.scoreBreakdown?.formTrajectoryLabel || '',
          hippoBench: h.scoreBreakdown?.hippoBenchmarkNote || '',
          jockeyInGallops,
          sameSurfaceRank: h.scoreBreakdown?.expertPerspective?.sameSurfaceSpeedRank ?? null,
          gallopSummary: recentGallops,
          pastRacesSummary: recentPast,
          surfaceStatSummary: surfStat,
        };
      }),
  };
}

function findHorseByStartNumber(race: Race | undefined, startNumber: string, nameHint?: string): Horse | null {
  if (!race) return null;
  const normalizedNum = String(startNumber || '').replace(/[^\d]/g, '');
  if (normalizedNum) {
    const exact = race.horses.find(
      (h) => !h.scratched && String(h.startNumber).replace(/[^\d]/g, '') === normalizedNum
    );
    if (exact) return exact;
  }
  if (nameHint) {
    const hint = nameHint.toLocaleUpperCase('tr-TR').trim();
    const byName = race.horses.find(
      (h) => !h.scratched && h.name.toLocaleUpperCase('tr-TR').includes(hint)
    );
    if (byName) return byName;
  }
  return null;
}

const BOT_KNOB_SLIDERS: Array<{
  key:
    | 'agfCeilingPct'
    | 'surpriseSensitivity'
    | 'kosuGormeSensitivity'
    | 'gallopSharpnessWeight'
    | 'conditionFitSensitivity'
    | 'chalkPenaltyStrength';
  label: string;
  desc: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}> = [
  {
    key: 'agfCeilingPct',
    label: 'AGF Piyasa Tavanı',
    desc: 'Favori ağırlığını sınırlar; düştükçe sürprizler öne çıkar.',
    min: 5,
    max: 35,
    step: 1,
    unit: '%',
  },
  {
    key: 'surpriseSensitivity',
    label: 'Sürpriz / Düşük AGF Gücü',
    desc: 'Dereceli ve idmanlı düşük AGF atları İlk-1/İlk-2’ye taşır.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
  },
  {
    key: 'kosuGormeSensitivity',
    label: 'Koşu Görmüşlük & 1+ Ay Dönüş',
    desc: 'Ara sonrası ilk 3 koşuda açılan ve yakın bitirenleri öncelikler.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
  },
  {
    key: 'gallopSharpnessWeight',
    label: 'İdman / Galop & İdman Jokeyi',
    desc: 'Parlak galop dereceleri ve yarış jokeyinin sürdüğü idmanları ödüller.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
  },
  {
    key: 'conditionFitSensitivity',
    label: 'Şart, HP/Kilo & Zemin Uyumu',
    desc: 'HP/kilo verimliliği, pist/mesafe ve zemin nemi uyumunu büyütür.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
  },
  {
    key: 'chalkPenaltyStrength',
    label: 'Şişkin Favori Freni',
    desc: 'Zafiyeti olan ağır favorileri kırpıp alternatif senaryo arar.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
  },
];

const GanyanBotPanel: React.FC<GanyanBotPanelProps> = ({
  hippodromes,
  selectedHippodromeIndex,
  selectedRaceIndex,
  settings,
  isCurrentHippoLocked,
  calibrationReport = null,
  botMode: controlledBotMode,
  onChangeBotMode,
  altiliWindow: controlledAltiliWindow,
  onChangeAltiliWindow,
  botConfig: controlledBotConfig,
  onChangeBotConfig,
  onSyncBotConfigFromMain,
  botLearningLedger = null,
  onApplyBotLearningToMain,
  botLearningStatusMsg = null,
  botCache,
  activeJobs = {},
  onStartAnalysis,
  onClearJobError,
  onSelectHippodromeIndex,
  onSelectRaceIndex,
  onInspectHorse,
  onOpenProgramAtRace,
  onWatchSimulationAtRace,
  onFetchOfficialResults,
  resultsRefreshing = false,
  altiliUnitPrice = 1.25,
  userGeminiApiKey = '',
  onUserGeminiApiKeyChange,
  isAdmin = false,
  raceArchives = [],
  onNavigateTab,
}) => {
  const [internalBotMode, setInternalBotMode] = useState<'altili' | 'race'>('altili');
  const [internalAltiliWindow, setInternalAltiliWindow] = useState<'first' | 'second'>('second');
  const [internalBotConfig, setInternalBotConfig] = useState<GanyanBotAnalysisConfig>(() =>
    createBotConfigFromSettings(settings)
  );
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);
  const [isKeyPanelOpen, setIsKeyPanelOpen] = useState<boolean>(false);
  const [isBotSettingsOpen, setIsBotSettingsOpen] = useState<boolean>(false);
  const [isBotWeightsOpen, setIsBotWeightsOpen] = useState<boolean>(false);
  const [isLearningDetailsOpen, setIsLearningDetailsOpen] = useState<boolean>(false);
  const [mobileBotView, setMobileBotView] = useState<'summary' | 'ai-ekonomik' | 'ai-genis'>('ai-ekonomik');
  const [historyQuery, setHistoryQuery] = useState<string>('');
  const [historyModeFilter, setHistoryModeFilter] = useState<'all' | 'altili' | 'race'>('all');
  const [expandedHistoryKey, setExpandedHistoryKey] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState<string>(userGeminiApiKey);
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [apiKeyFeedback, setApiKeyFeedback] = useState<string | null>(null);
  const botMode = controlledBotMode ?? internalBotMode;
  const setBotMode = onChangeBotMode ?? setInternalBotMode;
  const altiliWindow = controlledAltiliWindow ?? internalAltiliWindow;
  const setAltiliWindow = onChangeAltiliWindow ?? setInternalAltiliWindow;
  const activeBotConfig = controlledBotConfig ?? internalBotConfig ?? DEFAULT_GANYANBOT_CONFIG;
  const updateBotConfig = (next: GanyanBotAnalysisConfig) => {
    if (onChangeBotConfig) onChangeBotConfig(next);
    else setInternalBotConfig(next);
  };
  const effectiveUnitPrice = altiliUnitPrice > 0 ? altiliUnitPrice : 1.25;
  const hasPersonalKey = Boolean(userGeminiApiKey && userGeminiApiKey.trim().length >= 16);
  const normalizedPresetId =
    activeBotConfig.presetId === 'sync_main' ? 'sync_main' : 'balanced_expert';
  const activePresetMeta =
    GANYANBOT_PRESETS.find((p) => p.id === normalizedPresetId) || GANYANBOT_PRESETS[0];

  const handleBotWeightChange = (targetKey: AlgorithmWeightKey, rawVal: number) => {
    const normalized = normalizeBotWeights({
      agfWeight: targetKey === 'agfWeight' ? rawVal : activeBotConfig.agfWeight,
      formCloseWeight: targetKey === 'formCloseWeight' ? rawVal : activeBotConfig.formCloseWeight,
      layoffTargetWeight:
        targetKey === 'layoffTargetWeight' ? rawVal : activeBotConfig.layoffTargetWeight,
      speedGalopWeight: targetKey === 'speedGalopWeight' ? rawVal : activeBotConfig.speedGalopWeight,
      handicapCityWeight:
        targetKey === 'handicapCityWeight' ? rawVal : activeBotConfig.handicapCityWeight,
      synergyWeight: targetKey === 'synergyWeight' ? rawVal : activeBotConfig.synergyWeight,
    });
    updateBotConfig({
      ...activeBotConfig,
      ...normalized,
      presetId:
        activeBotConfig.presetId === 'sync_main' ? 'balanced_expert' : activeBotConfig.presetId,
    });
  };

  const handleSavePersonalKey = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = apiKeyDraft.trim();
    if (cleaned.length < 16 || /\s/.test(cleaned)) {
      setApiKeyFeedback('Geçerli bir Gemini API anahtarı girin (boşluksuz, en az 16 karakter).');
      return;
    }
    onUserGeminiApiKeyChange?.(cleaned);
    setApiKeyFeedback('Kişisel Gemini API anahtarınız yalnızca bu oturum belleğine bağlandı.');
    setShowApiKey(false);
  };

  const handleClearPersonalKey = () => {
    setApiKeyDraft('');
    onUserGeminiApiKeyChange?.('');
    setApiKeyFeedback('Kişisel anahtar temizlendi; sunucu varsayılanı kullanılacak.');
  };

  const currentHippo = hippodromes[selectedHippodromeIndex] || hippodromes[0];
  const races = currentHippo?.races || [];
  const safeRaceIdx =
    selectedRaceIndex >= 0 && selectedRaceIndex < races.length ? selectedRaceIndex : 0;
  const activeRace = races[safeRaceIdx];
  const hasDualAltili = races.length >= 7;

  const { altiliStartIdx, altiliEndIdx, altiliWindowLabel } = useMemo(() => {
    if (races.length >= 6) {
      if (hasDualAltili && altiliWindow === 'second') {
        const s = races.length - 6;
        const e = races.length;
        return {
          altiliStartIdx: s,
          altiliEndIdx: e,
          altiliWindowLabel: `2. Altılı Ganyan (${races[s].number}-${races[e - 1].number}. Koşu)`,
        };
      }
      return {
        altiliStartIdx: 0,
        altiliEndIdx: 6,
        altiliWindowLabel: hasDualAltili
          ? `1. Altılı Ganyan (${races[0].number}-${races[5].number}. Koşu)`
          : `Altılı Ganyan (${races[0].number}-${races[5].number}. Koşu)`,
      };
    }
    return {
      altiliStartIdx: 0,
      altiliEndIdx: races.length,
      altiliWindowLabel:
        races.length > 0 ? `Günün Koşuları (1-${races.length}. Koşu)` : 'Program',
    };
  }, [races, hasDualAltili, altiliWindow]);

  const cacheKey = useMemo(() => {
    if (!currentHippo) return '';
    if (botMode === 'altili') {
      return `${currentHippo.date}_${currentHippo.key}_altili_${hasDualAltili ? altiliWindow : 'single'}`;
    }
    return `${currentHippo.date}_${currentHippo.key}_race_${activeRace?.number || 1}`;
  }, [currentHippo, botMode, hasDualAltili, altiliWindow, activeRace?.number]);

  const cachedEntry = cacheKey ? botCache[cacheKey] : undefined;
  const currentJob = cacheKey ? activeJobs[cacheKey] : undefined;
  const busy = Boolean(currentJob?.busy);
  const statusMsg = currentJob?.statusMsg || '';
  const errorMsg = currentJob?.errorMsg || null;
  const otherRunningJobs = useMemo(
    () => Object.values(activeJobs).filter((j) => j.busy && j.cacheKey !== cacheKey),
    [activeJobs, cacheKey]
  );
  const clearErr = () => {
    if (cacheKey && onClearJobError) onClearJobError(cacheKey);
  };

  const savedBotSummaries = useMemo(() => {
    const rows: Array<{
      key: string;
      hippoIdx: number;
      hippoName: string;
      entry: GanyanBotCacheEntry;
      targetRaceIdx: number;
      altiliWinTarget?: 'first' | 'second';
      statusBadge: string;
      isPerfectOrWin: boolean;
      hasResults: boolean;
    }> = [];

    hippodromes.forEach((h, hIdx) => {
      const prefix = `${h.date}_${h.key}_`;
      Object.entries(botCache).forEach(([k, entry]) => {
        if (!k.startsWith(prefix)) return;

        if (entry.mode === 'altili') {
          const checkLegs = (legs: GanyanBotAltiliLeg[]) => {
            let finished = 0;
            let hit = 0;
            legs.forEach((leg) => {
              const rObj = h.races.find((r) => r.number === leg.raceNumber);
              const winner = rObj?.horses.find((x) => x.officialResult?.rank === 1);
              if (rObj?.hasOfficialResults || winner) {
                finished++;
                if (
                  winner &&
                  leg.startNumbers.some(
                    (num) =>
                      String(num).replace(/[^\d]/g, '') ===
                      String(winner.startNumber).replace(/[^\d]/g, '')
                  )
                ) {
                  hit++;
                }
              }
            });
            return { finished, hit, total: legs.length };
          };
          const eko = checkLegs(entry.result.ekonomikLegs);
          const gen = checkLegs(entry.result.genisLegs);
          const hasResults = eko.finished > 0 || gen.finished > 0;
          const statusBadge = hasResults
            ? `Eko ${eko.hit}/${eko.finished} · Geniş ${gen.hit}/${gen.finished}`
            : 'Sonuç Bekleniyor';
          rows.push({
            key: k,
            hippoIdx: hIdx,
            hippoName: h.name,
            entry,
            targetRaceIdx: 0,
            altiliWinTarget: k.endsWith('_first') ? 'first' : 'second',
            statusBadge,
            isPerfectOrWin:
              hasResults && ((gen.finished > 0 && gen.hit === gen.finished) || (eko.finished > 0 && eko.hit === eko.finished)),
            hasResults,
          });
        } else {
          const rIdx = Math.max(
            0,
            h.races.findIndex((r) => r.number === entry.raceNumber)
          );
          const rObj = h.races[rIdx];
          const winner = rObj?.horses.find((x) => x.officialResult?.rank === 1);
          const hasResults = Boolean(rObj?.hasOfficialResults || winner);
          let statusBadge = 'Sonuç Bekleniyor';
          let isWin = false;
          if (winner) {
            const winNo = String(winner.startNumber).replace(/[^\d]/g, '');
            const hitPick = entry.result.rankedPicks.find(
              (p) => String(p.startNumber).replace(/[^\d]/g, '') === winNo
            );
            if (hitPick?.rank === 1) {
              statusBadge = `1. Tahmin Kazandı (#${winNo})`;
              isWin = true;
            } else if (hitPick) {
              statusBadge = `${hitPick.rank}. Sıradan Kazandı (#${winNo})`;
              isWin = hitPick.rank <= 3;
            } else {
              statusBadge = `Kazanan: #${winNo} ${winner.name}`;
            }
          }
          rows.push({
            key: k,
            hippoIdx: hIdx,
            hippoName: h.name,
            entry,
            targetRaceIdx: rIdx,
            statusBadge,
            isPerfectOrWin: isWin,
            hasResults,
          });
        }
      });
    });

    return rows.sort((a, b) => b.entry.generatedAt - a.entry.generatedAt);
  }, [hippodromes, botCache]);

  const historicalBotEntries = useMemo(() => {
    const activeDateHippos = new Set(hippodromes.map((h) => `${h.date}_${h.key}`));
    const archiveByRaceKey = new Map<string, ArchivedRacePrediction>();
    raceArchives.forEach((a) => {
      archiveByRaceKey.set(`${a.raceDate}_${a.hippodromeKey}_${a.raceNumber}`, a);
    });

    const formatDateTr = (raw: string): string => {
      if (!/^\d{8}$/.test(raw)) return raw;
      return `${raw.slice(6, 8)}.${raw.slice(4, 6)}.${raw.slice(0, 4)}`;
    };

    const items: Array<{
      key: string;
      entry: GanyanBotCacheEntry;
      dateFormatted: string;
      statusBadge: string;
      isWin: boolean;
      hasResults: boolean;
      legWinnersByRace: Record<number, { startNumber: string; name: string; ganyan: number }>;
    }> = [];

    Object.entries(botCache).forEach(([k, entry]) => {
      if (!entry || !entry.dateStr || !entry.hippoKey || !entry.result) return;
      if (activeDateHippos.has(`${entry.dateStr}_${entry.hippoKey}`)) return;

      const legWinnersByRace: Record<number, { startNumber: string; name: string; ganyan: number }> = {};

      if (entry.mode === 'altili') {
        const evalLegs = (legs: GanyanBotAltiliLeg[]) => {
          let finished = 0;
          let hit = 0;
          legs.forEach((leg) => {
            const arch = archiveByRaceKey.get(
              `${entry.dateStr}_${entry.hippoKey}_${leg.raceNumber}`
            );
            const winner = arch?.officialTop6?.find((f) => f.rank === 1);
            if (winner) {
              legWinnersByRace[leg.raceNumber] = {
                startNumber: winner.startNumber,
                name: winner.name,
                ganyan: winner.ganyan,
              };
              finished++;
              const winTok = String(winner.startNumber).replace(/[^\d]/g, '');
              if (
                leg.startNumbers.some(
                  (num) => String(num).replace(/[^\d]/g, '') === winTok
                )
              ) {
                hit++;
              }
            }
          });
          return { finished, hit };
        };

        const eko = evalLegs(entry.result.ekonomikLegs || []);
        const gen = evalLegs(entry.result.genisLegs || []);
        const hasResults = eko.finished > 0 || gen.finished > 0;
        const isWin =
          (eko.finished >= 6 && eko.hit === eko.finished) ||
          (gen.finished >= 6 && gen.hit === gen.finished);
        const statusBadge = hasResults
          ? isWin
            ? `6/6 TUTTU · Eko ${eko.hit}/${eko.finished} · Geniş ${gen.hit}/${gen.finished}`
            : `Eko ${eko.hit}/${eko.finished} · Geniş ${gen.hit}/${gen.finished}`
          : 'Arşiv Sonucu Bekleniyor';

        items.push({
          key: k,
          entry,
          dateFormatted: formatDateTr(entry.dateStr),
          statusBadge,
          isWin,
          hasResults,
          legWinnersByRace,
        });
      } else {
        const arch = archiveByRaceKey.get(
          `${entry.dateStr}_${entry.hippoKey}_${entry.raceNumber}`
        );
        const winner = arch?.officialTop6?.find((f) => f.rank === 1);
        const hasResults = Boolean(winner);
        let statusBadge = 'Arşiv Sonucu Bekleniyor';
        let isWin = false;
        if (winner) {
          legWinnersByRace[entry.raceNumber] = {
            startNumber: winner.startNumber,
            name: winner.name,
            ganyan: winner.ganyan,
          };
          const winTok = String(winner.startNumber).replace(/[^\d]/g, '');
          const hitPick = entry.result.rankedPicks.find(
            (p) => String(p.startNumber).replace(/[^\d]/g, '') === winTok
          );
          if (hitPick?.rank === 1) {
            statusBadge = `1. Tahmin Kazandı (#${winTok} ${winner.name})`;
            isWin = true;
          } else if (hitPick && hitPick.rank <= 3) {
            statusBadge = `${hitPick.rank}. Sıradan Bildi (#${winTok})`;
            isWin = true;
          } else {
            statusBadge = `Kazanan: #${winTok} ${winner.name}`;
          }
        }

        items.push({
          key: k,
          entry,
          dateFormatted: formatDateTr(entry.dateStr),
          statusBadge,
          isWin,
          hasResults,
          legWinnersByRace,
        });
      }
    });

    const q = historyQuery.trim().toLocaleLowerCase('tr-TR');
    return items
      .filter((it) => {
        if (historyModeFilter !== 'all' && it.entry.mode !== historyModeFilter) return false;
        if (!q) return true;
        const haystack = [
          it.entry.hippodromeName,
          it.dateFormatted,
          it.entry.dateStr,
          it.entry.mode === 'altili'
            ? `${it.entry.windowLabel} ${it.entry.result.banko?.horseName || ''} ${it.entry.result.surpriseAlert?.horseName || ''} ${it.entry.result.summary || ''}`
            : `${it.entry.raceNumber}. koşu ${it.entry.result.rankedPicks.map((p) => p.horseName).join(' ')}`,
        ]
          .join(' ')
          .toLocaleLowerCase('tr-TR');
        return haystack.includes(q);
      })
      .sort((a, b) => b.entry.generatedAt - a.entry.generatedAt);
  }, [botCache, hippodromes, raceArchives, historyQuery, historyModeFilter]);

  const handleAnalyze = () => {
    if (!currentHippo || races.length === 0 || !cacheKey) return;
    const targetIndices =
      botMode === 'altili'
        ? Array.from({ length: altiliEndIdx - altiliStartIdx }, (_, i) => altiliStartIdx + i)
        : [safeRaceIdx];

    onStartAnalysis({
      cacheKey,
      mode: botMode,
      targetHippoIdx: selectedHippodromeIndex,
      targetRaceIdx: safeRaceIdx,
      altiliWindow,
      windowLabel: altiliWindowLabel,
      targetIndices,
    });
  };

  if (!currentHippo) {
    return null;
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-3 sm:space-y-4">
        {/* Top Control Card */}
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: EASE_OUT }}
          className="neu-card rounded-2xl p-3 sm:p-4 space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Bot className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" strokeWidth={2.2} />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-rose-700">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                  <span>GanyanBot · Yapay Zeka Analisti</span>
                  {(isCurrentHippoLocked || calibrationReport?.aiSync?.status === 'synced') && (
                    <span className="inline-flex items-center gap-1 text-emerald-800 text-[10.5px] font-extrabold">
                      <span aria-hidden="true">·</span>
                      <ShieldCheck className="w-3 h-3 shrink-0" strokeWidth={2.3} />
                      <span>
                        {calibrationReport?.aiSync?.status === 'synced'
                          ? 'AI Kalibre Ayarla Uyumlu'
                          : 'Kilitli Puanlama'}
                      </span>
                    </span>
                  )}
                </div>
                <h1 className="font-display text-base sm:text-xl font-extrabold text-slate-900 tracking-tight truncate">
                  {currentHippo.name} · AI Tahmin Merkezi
                </h1>
                {currentHippo.weather && (
                  <div className="hidden sm:block">
                    <WeatherTrackBadge
                      weather={currentHippo.weather}
                      showTrackConditions={true}
                      showHourlyExtras={true}
                      className="text-[11px]"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onFetchOfficialResults && (
                <button
                  type="button"
                  onClick={() => onFetchOfficialResults(currentHippo)}
                  disabled={resultsRefreshing}
                  className="neu-btn min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" strokeWidth={2.3} />
                  <span>{resultsRefreshing ? 'Alınıyor...' : 'Sonuçları Kontrol Et'}</span>
                </button>
              )}

              {cachedEntry && !busy ? (
                <>
                  <div
                    className="neu-inset-sm min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800"
                    title="Bu tahmin ilk analizde kaydedilip tüm kullanıcılar için sabitlenmiştir."
                  >
                    <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.3} />
                    <span>Tüm Kullanıcılara Sabitli</span>
                    <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                      ·{' '}
                      {new Date(cachedEntry.generatedAt).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (cachedEntry.mode === 'altili') {
                        const firstCouponLegs = cachedEntry.result.ekonomikLegs || [];
                        const combCount = firstCouponLegs.reduce(
                          (acc, l) => acc * Math.max(1, l.startNumbers.length),
                          1
                        );
                        const legHits = firstCouponLegs.map((leg) => {
                          const rObj = races.find((r) => r.number === leg.raceNumber);
                          const winnerHorse =
                            rObj?.horses.find((h) => h.officialResult?.rank === 1) || null;
                          const isFinished = Boolean(rObj?.hasOfficialResults || winnerHorse);
                          const isHit = Boolean(
                            winnerHorse &&
                              leg.startNumbers.some(
                                (num) =>
                                  String(num).replace(/[^\d]/g, '') ===
                                  String(winnerHorse.startNumber).replace(/[^\d]/g, '')
                              )
                          );
                          return { rObj, winnerHorse, isFinished, isHit };
                        });
                        const allHit =
                          legHits.length === 6 && legHits.every((o) => o.isFinished && o.isHit);
                        const winKey = hasDualAltili ? altiliWindow : 'first';
                        const payoutTl = allHit
                          ? currentHippo.altiliPayouts?.[winKey]?.amountTl ?? null
                          : null;
                        setShareCoupon({
                          id: 'ai-ekonomik',
                          templateKind: 'altili',
                          title: 'GanyanBot Ekonomik Altılı Şablonu',
                          subtitle: 'İlk analizle sabitlenmiş paylaşımlı AI Altılı şablonu',
                          styleTag: 'Ekonomik AI',
                          sourceLabel: 'GanyanBot AI',
                          hippodromeName: currentHippo.city || currentHippo.name,
                          dateStr: currentHippo.date,
                          windowLabel: altiliWindowLabel,
                          combinationCount: combCount,
                          unitPrice: effectiveUnitPrice,
                          payoutTl,
                          bankoLabel: cachedEntry.result.banko
                            ? `#${cachedEntry.result.banko.startNumber} ${cachedEntry.result.banko.horseName} (${cachedEntry.result.banko.raceNumber}.K)`
                            : undefined,
                          surpriseLabel: cachedEntry.result.surpriseAlert
                            ? `#${cachedEntry.result.surpriseAlert.startNumber} ${cachedEntry.result.surpriseAlert.horseName} (${cachedEntry.result.surpriseAlert.raceNumber}.K)`
                            : undefined,
                          legs: firstCouponLegs.map((leg, lIdx) => {
                            const out = legHits[lIdx];
                            return {
                              legIndex: lIdx + 1,
                              raceNumber: leg.raceNumber,
                              raceTime: out.rObj?.time,
                              distance: out.rObj?.distance ? `${out.rObj.distance}m` : undefined,
                              surfaceLabel: out.rObj?.surface,
                              isBanko: Boolean(leg.isBanko || leg.startNumbers.length === 1),
                              isHit: out.isHit,
                              isFinished: out.isFinished,
                              horses: leg.startNumbers.map((num) => {
                                const matched = findHorseByStartNumber(out.rObj, num);
                                const isWinner = Boolean(
                                  out.winnerHorse &&
                                    String(num).replace(/[^\d]/g, '') ===
                                      String(out.winnerHorse.startNumber).replace(/[^\d]/g, '')
                                );
                                return {
                                  startNumber: num,
                                  name: matched?.name || `${num} No`,
                                  role:
                                    leg.isBanko || leg.startNumbers.length === 1 ? 'Tek' : undefined,
                                  isWinner,
                                  ganyan:
                                    matched?.officialResult?.ganyan || matched?.ganyan || undefined,
                                };
                              }),
                            };
                          }),
                        });
                      } else if (activeRace) {
                        setShareCoupon({
                          id: `race_${activeRace.number}`,
                          templateKind: 'single_race',
                          title: `${activeRace.number}. Koşu AI Tahmin Şablonu`,
                          styleTag: 'Tek Koşu İlk-5 AI',
                          sourceLabel: 'GanyanBot AI',
                          hippodromeName: currentHippo.city || currentHippo.name,
                          dateStr: currentHippo.date,
                          raceMetaLabel: `${activeRace.number}. Koşu · ${activeRace.time} · ${activeRace.distance} ${activeRace.surfaceLabel}`,
                          summaryNote: cachedEntry.result.bettingPlan,
                          combinationCount: 1,
                          unitPrice: effectiveUnitPrice,
                          legs: [],
                          racePicks: cachedEntry.result.rankedPicks.map((p) => {
                            const matched = findHorseByStartNumber(
                              activeRace,
                              p.startNumber,
                              p.horseName
                            );
                            const offRank = matched?.officialResult?.rank;
                            return {
                              rank: p.rank,
                              startNumber: p.startNumber,
                              name: matched?.name || p.horseName,
                              tag: p.tag,
                              confidencePct: p.confidencePct,
                              reason: p.reason,
                              officialRank: offRank,
                              isWinner: offRank === 1,
                            };
                          }),
                        });
                      }
                    }}
                    className="neu-btn-accent min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Share2 className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                    <span>Tahmin Şablonunu Paylaş</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleAnalyze}
                  disabled={busy || races.length === 0}
                  className="neu-btn-accent min-h-[42px] px-5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-65 whitespace-nowrap"
                >
                  {busy ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Bot className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                  )}
                  <span>
                    {busy
                      ? 'Analiz Ediliyor...'
                      : botMode === 'altili'
                        ? 'GanyanBot Altılı Tahmini Üret'
                        : `${activeRace?.number || 1}. Koşuyu Sırala`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Personal Gemini API Key (BYOK) Bar & Guide */}
          <div className="pt-2.5 border-t border-slate-300/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800">
                  <KeyRound
                    className={`w-3.5 h-3.5 ${hasPersonalKey ? 'text-emerald-700' : 'text-amber-700'}`}
                    strokeWidth={2.2}
                  />
                  <span>
                    {hasPersonalKey
                      ? 'Kişisel Gemini Anahtarı Bağlı (Oturum İçi)'
                      : 'Kendi Gemini API Anahtarını Bağla'}
                  </span>
                </span>
                <span className="text-[11px] font-medium text-slate-600">
                  {hasPersonalKey
                    ? '· Analizler doğrudan kendi AI Studio kotanızdan çalışır.'
                    : '· Ücretsiz kişisel anahtarınızı bağlayarak kendi kotanızla analiz yapabilirsiniz.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsKeyPanelOpen((prev) => !prev)}
                className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-slate-800 inline-flex items-center gap-1.5 shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5 text-rose-700" strokeWidth={2.1} />
                <span>{isKeyPanelOpen ? 'Paneli Kapat' : 'Anahtar Ayarla / Nasıl Alınır?'}</span>
                {isKeyPanelOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {isKeyPanelOpen && (
              <div className="neu-inset rounded-xl p-3 sm:p-4 space-y-3">
                <form onSubmit={handleSavePersonalKey} className="space-y-2">
                  <label
                    htmlFor="ganyanbot-byok-input"
                    className="block text-[11px] font-bold text-slate-800"
                  >
                    Gemini API Anahtarı (AIza...)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        id="ganyanbot-byok-input"
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKeyDraft}
                        onChange={(e) => {
                          setApiKeyDraft(e.target.value);
                          setApiKeyFeedback(null);
                        }}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="AIzaSy... şeklinde başlayan anahtarınızı yapıştırın"
                        className="w-full min-h-[38px] pl-3 pr-10 rounded-xl bg-white/80 border border-slate-300/80 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((prev) => !prev)}
                        aria-label={showApiKey ? 'Anahtarı Gizle' : 'Anahtarı Göster'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                      >
                        {showApiKey ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="submit"
                        className="neu-btn-accent min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={2.3} />
                        <span>Anahtarı Bağla</span>
                      </button>
                      {(hasPersonalKey || apiKeyDraft.trim().length > 0) && (
                        <button
                          type="button"
                          onClick={handleClearPersonalKey}
                          className="neu-btn min-h-[38px] px-3 rounded-xl text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-700" strokeWidth={2.1} />
                          <span>Temizle</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {apiKeyFeedback && (
                    <p className="text-[11px] font-bold text-slate-800">{apiKeyFeedback}</p>
                  )}
                </form>

                <div className="pt-2 border-t border-slate-300/50 space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-900">
                    4 Adımda Kendi Ücretsiz Gemini API Anahtarınız Nasıl Bağlanır?
                  </div>
                  <ol className="space-y-1 text-[11px] text-slate-700 list-decimal list-inside leading-relaxed">
                    <li>
                      Google hesabınızla{' '}
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-rose-700 underline inline-flex items-center gap-0.5"
                      >
                        <span>Google AI Studio API Anahtarları</span>
                        <ExternalLink className="w-3 h-3 inline" />
                      </a>{' '}
                      sayfasını açın.
                    </li>
                    <li>
                      Sağ üstteki <strong>&quot;Create API key&quot;</strong> butonuna tıklayıp yeni veya mevcut bir proje seçin.
                    </li>
                    <li>
                      Oluşturulan <code className="font-mono font-semibold">AIza...</code> ile başlayan anahtarı kopyalayın.
                    </li>
                    <li>
                      Yukarıdaki alana yapıştırıp <strong>&quot;Anahtarı Bağla&quot;</strong> butonuna basın; ardından altılı veya tek koşu analizi başlatabilirsiniz.
                    </li>
                  </ol>
                  <p className="text-[10.5px] font-medium text-slate-600">
                    Gizlilik: API anahtarınız tarayıcı diskine (localStorage) yazılmaz; yalnızca açık sekme belleğinde tutulur ve sekme kapatıldığında otomatik silinir.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* GanyanBot Strong Analysis Settings Bar (Admin-Only) */}
          {isAdmin && (
          <div className="pt-2.5 border-t border-slate-300/60 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-rose-700 shrink-0" strokeWidth={2.2} />
                  <span>Analiz Motoru: {activePresetMeta.name}</span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                  · Tavan %{activeBotConfig.agfCeilingPct} · Sürpriz {activeBotConfig.surpriseSensitivity} · Galop {activeBotConfig.gallopSharpnessWeight} · {activeBotConfig.reasoningDepth === 'deep' ? 'Derin Akıl' : 'Standart'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (onSyncBotConfigFromMain) onSyncBotConfigFromMain();
                    else updateBotConfig(createBotConfigFromSettings(settings, activeBotConfig));
                  }}
                  className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3 h-3" strokeWidth={2.3} />
                  <span>Ana Kalibrasyondan Çek</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsBotSettingsOpen((prev) => !prev)}
                  className={`min-h-[34px] px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    isBotSettingsOpen ? 'neu-btn-active' : 'neu-btn text-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={2.1} />
                  <span>{isBotSettingsOpen ? 'Ayarları Gizle' : 'Analiz Ayarları'}</span>
                  {isBotSettingsOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {isBotSettingsOpen && (
              <div className="neu-inset rounded-xl p-3 sm:p-4 space-y-4">
                {/* Strategy Presets */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900">
                      Strateji Şablonu Seçimi
                    </span>
                    <span className="text-[11px] text-slate-600">
                      Seçilen ayarlar GanyanBot&apos;un yapay zeka muhakemesine doğrudan aktarılır
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {GANYANBOT_PRESETS.map((preset) => {
                      const isSel = normalizedPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateBotConfig(preset.apply(settings, activeBotConfig))
                          }
                          className={`text-left rounded-xl p-2.5 transition-all space-y-1 ${
                            isSel
                              ? 'neu-btn-active'
                              : 'neu-card-sm hover:bg-white/70 text-slate-800'
                          }`}
                        >
                          <div
                            className={`text-[11.5px] font-extrabold leading-tight ${
                              isSel ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            {preset.name}
                          </div>
                          <p
                            className={`text-[10.5px] leading-snug ${
                              isSel ? 'text-slate-200' : 'text-slate-600'
                            }`}
                          >
                            {preset.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 6 Precision Knobs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {BOT_KNOB_SLIDERS.map((knob) => {
                    const val = activeBotConfig[knob.key];
                    return (
                      <div key={knob.key} className="neu-card-sm rounded-xl p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`bot-knob-${knob.key}`}
                            className="text-[11.5px] font-extrabold text-slate-900"
                          >
                            {knob.label}
                          </label>
                          <span className="font-mono text-xs font-extrabold text-rose-700 tabular-nums">
                            {knob.unit === '%' ? `%${val}` : val}
                          </span>
                        </div>
                        <input
                          id={`bot-knob-${knob.key}`}
                          type="range"
                          min={knob.min}
                          max={knob.max}
                          step={knob.step}
                          value={val}
                          onChange={(e) =>
                            updateBotConfig({
                              ...activeBotConfig,
                              presetId:
                                activeBotConfig.presetId === 'sync_main'
                                  ? 'balanced_expert'
                                  : activeBotConfig.presetId,
                              [knob.key]: Number(e.target.value),
                            })
                          }
                          className="w-full accent-rose-600 cursor-pointer"
                        />
                        <p className="text-[10.5px] text-slate-600 leading-snug">{knob.desc}</p>
                      </div>
                    );
                  })}
                </div>

                {/* Tactical Options & Core Weights Toggle */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                  <div className="lg:col-span-7 neu-card-sm rounded-xl p-3 space-y-2.5">
                    <div className="text-[11.5px] font-extrabold text-slate-900">
                      Kupon &amp; Akıl Yürütme Ayarları
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="space-y-1">
                        <span className="block text-[10.5px] font-bold text-slate-600">
                          Muhakeme Derinliği
                        </span>
                        <div className="inline-flex w-full p-0.5 neu-inset-sm rounded-lg">
                          <button
                            type="button"
                            onClick={() =>
                              updateBotConfig({ ...activeBotConfig, reasoningDepth: 'standard' })
                            }
                            className={`flex-1 py-1.5 rounded-md text-[11px] font-bold whitespace-nowrap ${
                              activeBotConfig.reasoningDepth === 'standard'
                                ? 'neu-btn-active'
                                : 'text-slate-700'
                            }`}
                          >
                            Hızlı
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateBotConfig({ ...activeBotConfig, reasoningDepth: 'deep' })
                            }
                            className={`flex-1 py-1.5 rounded-md text-[11px] font-bold whitespace-nowrap ${
                              activeBotConfig.reasoningDepth === 'deep'
                                ? 'neu-btn-active'
                                : 'text-slate-700'
                            }`}
                          >
                            Derin (HIGH)
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10.5px] font-bold text-slate-600">
                          Minimum Tek (Banko)
                        </span>
                        <div className="inline-flex w-full p-0.5 neu-inset-sm rounded-lg">
                          {[1, 2].map((cnt) => (
                            <button
                              key={`banko-cnt-${cnt}`}
                              type="button"
                              onClick={() =>
                                updateBotConfig({
                                  ...activeBotConfig,
                                  minBankoCount: cnt as 1 | 2,
                                })
                              }
                              className={`flex-1 py-1.5 rounded-md text-[11px] font-bold font-mono tabular-nums whitespace-nowrap ${
                                activeBotConfig.minBankoCount === cnt
                                  ? 'neu-btn-active'
                                  : 'text-slate-700'
                              }`}
                            >
                              {cnt} Tek
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10.5px] font-bold text-slate-600">
                          Geniş Altılı Tavanı
                        </span>
                        <div className="inline-flex w-full p-0.5 neu-inset-sm rounded-lg">
                          {[288, 432, 648].map((cap) => (
                            <button
                              key={`genis-cap-${cap}`}
                              type="button"
                              onClick={() =>
                                updateBotConfig({
                                  ...activeBotConfig,
                                  genisMaxCombinations: cap,
                                })
                              }
                              className={`flex-1 py-1.5 rounded-md text-[11px] font-bold font-mono tabular-nums whitespace-nowrap ${
                                activeBotConfig.genisMaxCombinations === cap
                                  ? 'neu-btn-active'
                                  : 'text-slate-700'
                              }`}
                            >
                              {cap}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300/40">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] font-bold text-slate-800">
                        <input
                          type="checkbox"
                          checked={activeBotConfig.autoLearnToMainCalibration}
                          onChange={(e) =>
                            updateBotConfig({
                              ...activeBotConfig,
                              autoLearnToMainCalibration: e.target.checked,
                            })
                          }
                          className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                        />
                        <span>
                          Başarılı GanyanBot tahminleri ana kalibrasyonu otomatik geliştirsin
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsBotWeightsOpen((prev) => !prev)}
                        className="text-[11px] font-bold text-rose-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>
                          {isBotWeightsOpen
                            ? '6 Kriter Ağırlığını Gizle'
                            : '6 Kriter Ağırlığını & Softmax T Ayarla'}
                        </span>
                        {isBotWeightsOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-5 neu-card-sm rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11.5px] font-extrabold text-slate-900">
                      <span>Aktif Kriter Dağılımı (Toplam %100)</span>
                      <span className="font-mono text-emerald-700 tabular-nums">
                        T={activeBotConfig.softmaxTemperature.toFixed(2)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 font-mono text-[10.5px] tabular-nums">
                      {(Object.keys(BOT_WEIGHT_BOUNDS) as AlgorithmWeightKey[]).map((k) => (
                        <div
                          key={`chip-${k}`}
                          className="neu-inset-sm rounded-lg px-2 py-1 flex items-center justify-between gap-1"
                        >
                          <span className="font-sans font-semibold text-slate-700 truncate">
                            {BOT_WEIGHT_BOUNDS[k].label.split(' ')[0]}
                          </span>
                          <span className="font-extrabold text-slate-900">
                            %{activeBotConfig[k]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Collapsible 6 Core Weights + Softmax T */}
                {isBotWeightsOpen && (
                  <div className="neu-card-sm rounded-xl p-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {(Object.keys(BOT_WEIGHT_BOUNDS) as AlgorithmWeightKey[]).map((k) => {
                        const meta = BOT_WEIGHT_BOUNDS[k];
                        return (
                          <div key={`bot-w-${k}`} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                              <span>{meta.label}</span>
                              <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                                %{activeBotConfig[k]}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={meta.min}
                              max={meta.max}
                              step={1}
                              value={activeBotConfig[k]}
                              onChange={(e) => handleBotWeightChange(k, Number(e.target.value))}
                              className="w-full accent-slate-800 cursor-pointer"
                            />
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-2 border-t border-slate-300/40 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex-1 min-w-[200px] space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-800">
                          <span>Softmax Sıcaklık Kalibrasyonu (T)</span>
                          <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                            {activeBotConfig.softmaxTemperature.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.55}
                          max={1.45}
                          step={0.01}
                          value={activeBotConfig.softmaxTemperature}
                          onChange={(e) =>
                            updateBotConfig({
                              ...activeBotConfig,
                              softmaxTemperature: Number(e.target.value),
                            })
                          }
                          className="w-full accent-slate-800 cursor-pointer"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateBotConfig(createBotConfigFromSettings(settings, activeBotConfig))
                        }
                        className="neu-btn min-h-[34px] px-3 rounded-lg text-[11px] font-bold text-slate-800 whitespace-nowrap"
                      >
                        Varsayılana Sıfırla
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          )}

          {/* Hippodrome Selector */}
          <div className="pt-3 border-t border-slate-300/60 space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              <span className="text-xs font-bold text-slate-700 whitespace-nowrap mr-1 shrink-0">
                Hipodrom:
              </span>
              {hippodromes.map((h, idx) => (
                <button
                  key={`bot-hippo-${h.key}-${idx}`}
                  type="button"
                  onClick={() => onSelectHippodromeIndex(idx)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-all ${
                    selectedHippodromeIndex === idx ? 'neu-btn-active' : 'neu-btn text-slate-700'
                  }`}
                >
                  <MapPin className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                  <span>{h.name}</span>
                </button>
              ))}
            </div>

            {/* Mode Switcher + Sub-Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setBotMode('altili');
                    clearErr();
                  }}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    botMode === 'altili' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Ticket className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Altılı Tahmini (6 Ayak)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBotMode('race');
                    clearErr();
                  }}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    botMode === 'race' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Tek Koşu En İyi Sıralama</span>
                </button>
              </div>

              {botMode === 'altili' && hasDualAltili && (
                <div className="inline-flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
                  <button
                    type="button"
                    onClick={() => setAltiliWindow('first')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      altiliWindow === 'first'
                        ? 'neu-btn-active'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    1. Altılı
                  </button>
                  <button
                    type="button"
                    onClick={() => setAltiliWindow('second')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      altiliWindow === 'second'
                        ? 'neu-btn-active'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    2. Altılı
                  </button>
                </div>
              )}
            </div>

            {botMode === 'race' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap py-0.5">
                <span className="text-xs font-bold text-slate-700 whitespace-nowrap mr-1 shrink-0">
                  Koşu Seç:
                </span>
                {races.map((r, rIdx) => (
                  <button
                    key={`bot-race-${r.number}-${rIdx}`}
                    type="button"
                    onClick={() => {
                      onSelectRaceIndex(rIdx);
                      clearErr();
                    }}
                    className={`min-h-[34px] px-2.5 rounded-lg font-mono text-xs font-bold whitespace-nowrap shrink-0 tabular-nums transition-all ${
                      safeRaceIdx === rIdx ? 'neu-btn-active' : 'neu-btn text-slate-700'
                    }`}
                  >
                    {r.number}. Koşu · {r.time}
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.section>

        {/* Active Background GanyanBot Jobs Banner (if running for another view/hippo) */}
        {otherRunningJobs.length > 0 && (
          <section className="neu-card-sm rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <RefreshCw className="w-3.5 h-3.5 text-rose-600 animate-spin shrink-0" />
              <span className="font-semibold text-slate-800 truncate">
                Arka Planda Devam Ediyor: {otherRunningJobs[0].hippoName} · {otherRunningJobs[0].label}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const j = otherRunningJobs[0];
                onSelectHippodromeIndex(j.targetHippoIdx);
                setBotMode(j.mode);
                if (j.mode === 'altili' && j.altiliWindow) setAltiliWindow(j.altiliWindow);
                if (j.mode === 'race') onSelectRaceIndex(j.targetRaceIdx);
              }}
              className="px-2.5 py-1 rounded-lg neu-btn text-[11px] font-bold text-rose-700 shrink-0"
            >
              O Tahmine Geç
            </button>
          </section>
        )}

        {/* Saved GanyanBot Predictions & Live Outcome Tracker */}
        {savedBotSummaries.length > 0 && (
          <section className="neu-card rounded-2xl p-3 sm:p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.2} />
                <span>Kayıtlı Bot Tahminleri &amp; Canlı Sonuç Takibi ({savedBotSummaries.length})</span>
              </div>
              <span className="text-[10.5px] text-slate-500">
                Sekme değiştirseniz de korunur ve arka planda tamamlanır
              </span>
            </div>

            <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {savedBotSummaries.map((item) => {
                const isActive = item.key === cacheKey;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onSelectHippodromeIndex(item.hippoIdx);
                      if (item.entry.mode === 'altili') {
                        setBotMode('altili');
                        if (item.altiliWinTarget) setAltiliWindow(item.altiliWinTarget);
                      } else {
                        setBotMode('race');
                        onSelectRaceIndex(item.targetRaceIdx);
                      }
                      clearErr();
                    }}
                    className={`min-w-[215px] max-w-[260px] text-left rounded-xl p-2.5 shrink-0 transition-all space-y-1 ${
                      isActive ? 'neu-btn-active' : 'neu-inset hover:bg-white/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span
                        className={`font-bold truncate ${
                          isActive ? 'text-amber-300' : 'text-rose-700'
                        }`}
                      >
                        {item.hippoName}
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {new Date(item.entry.generatedAt).toLocaleTimeString('tr-TR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div
                      className={`font-display text-xs font-extrabold truncate ${
                        isActive ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {item.entry.mode === 'altili'
                        ? item.entry.windowLabel
                        : `${item.entry.raceNumber}. Koşu · #${
                            item.entry.result.rankedPicks[0]?.startNumber || '-'
                          } ${item.entry.result.rankedPicks[0]?.horseName || ''}`}
                    </div>
                    <div
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold font-mono tabular-nums ${
                        item.isPerfectOrWin
                          ? 'bg-emerald-600 text-white'
                          : item.hasResults
                            ? 'bg-amber-500/20 text-amber-900'
                            : isActive
                              ? 'bg-white/15 text-slate-100'
                              : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {item.isPerfectOrWin && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      <span>{item.statusBadge}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Shared 365-Day GanyanBot Search History Browser */}
        {Object.keys(botCache).length > savedBotSummaries.length && (
          <section className="neu-card rounded-2xl p-3 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <CalendarDays className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                  <span>Geçmiş GanyanBot Aramaları (Son 365 Gün)</span>
                  <span className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 tabular-nums">
                    {historicalBotEntries.length} Kayıt
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Herkesin yaptırdığı geçmiş GanyanBot taramaları ortak arşivde 1 yıl saklanır; aynı yarışı tekrar taratmadan tahminleri ve resmi sonuçları inceleyebilirsiniz.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Şehir, tarih veya at ara..."
                    className="w-full sm:w-44 pl-8 pr-2.5 py-1.5 rounded-xl bg-white/90 border border-slate-300/80 text-[11.5px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="inline-flex items-center gap-1 p-0.5 neu-inset-sm rounded-xl text-[10.5px] font-bold">
                  {(['all', 'altili', 'race'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setHistoryModeFilter(m)}
                      className={`px-2.5 py-1 rounded-lg transition-colors ${
                        historyModeFilter === m
                          ? 'neu-btn-active'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m === 'all' ? 'Tümü' : m === 'altili' ? 'Altılı' : 'Tek Koşu'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {historicalBotEntries.length === 0 ? (
              <div className="neu-inset-sm rounded-xl px-3 py-2.5 text-xs text-slate-600">
                Filtreye uygun geçmiş GanyanBot araması bulunamadı.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {historicalBotEntries.slice(0, 60).map((item) => {
                  const isOpen = expandedHistoryKey === item.key;
                  const genDate = new Date(item.entry.generatedAt).toLocaleString('tr-TR', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div key={item.key} className="neu-inset rounded-xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryKey((prev) => (prev === item.key ? null : item.key))
                        }
                        className="w-full px-3 py-2.5 text-left flex flex-wrap items-center justify-between gap-2 hover:bg-white/40 transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-mono font-bold text-slate-500 tabular-nums">
                              {item.dateFormatted}
                            </span>
                            <span className="font-extrabold text-rose-700">
                              {item.entry.hippodromeName}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-bold text-slate-800 truncate">
                              {item.entry.mode === 'altili'
                                ? item.entry.windowLabel
                                : `${item.entry.raceNumber}. Koşu · #${
                                    item.entry.result.rankedPicks[0]?.startNumber || '-'
                                  } ${item.entry.result.rankedPicks[0]?.horseName || ''}`}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Lock className="w-2.5 h-2.5 text-slate-400" />
                              <span>Kayıt: {genDate}</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-extrabold font-mono tabular-nums ${
                                item.isWin
                                  ? 'bg-emerald-600 text-white'
                                  : item.hasResults
                                    ? 'bg-amber-500/20 text-amber-900'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {item.isWin && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              <span>{item.statusBadge}</span>
                            </span>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 shrink-0">
                          <span>{isOpen ? 'Kapat' : 'İncele'}</span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-300/60 bg-white/50 space-y-2.5 text-xs">
                          {item.entry.mode === 'altili' ? (
                            <>
                              {item.entry.result.summary && (
                                <p className="text-[11.5px] text-slate-700 leading-relaxed">
                                  {item.entry.result.summary}
                                </p>
                              )}
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                {[
                                  {
                                    title: 'AI Ekonomik Şablon',
                                    legs: item.entry.result.ekonomikLegs || [],
                                  },
                                  {
                                    title: 'AI Geniş / Sürpriz Şablon',
                                    legs: item.entry.result.genisLegs || [],
                                  },
                                ].map((tpl) => {
                                  const combos = tpl.legs.reduce(
                                    (acc, l) => acc * Math.max(1, l.startNumbers.length),
                                    tpl.legs.length > 0 ? 1 : 0
                                  );
                                  const tutar = combos * effectiveUnitPrice;
                                  return (
                                    <div
                                      key={tpl.title}
                                      className="rounded-xl border border-slate-300/70 bg-white/75 p-2.5 space-y-1.5"
                                    >
                                      <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-900">
                                        <span>{tpl.title}</span>
                                        <span className="font-mono text-rose-700 tabular-nums">
                                          {tutar > 0 ? `${tutar.toFixed(2)} TL` : ''}
                                        </span>
                                      </div>
                                      <div className="space-y-1">
                                        {tpl.legs.map((leg) => {
                                          const win = item.legWinnersByRace[leg.raceNumber];
                                          const winTok = win
                                            ? String(win.startNumber).replace(/[^\d]/g, '')
                                            : '';
                                          const legHit =
                                            Boolean(winTok) &&
                                            leg.startNumbers.some(
                                              (n) => String(n).replace(/[^\d]/g, '') === winTok
                                            );
                                          return (
                                            <div
                                              key={`${leg.legIndex}_${leg.raceNumber}`}
                                              className="flex flex-wrap items-center justify-between gap-1 text-[11px] py-0.5 border-b border-slate-200/70 last:border-0"
                                            >
                                              <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="font-mono font-bold text-slate-500">
                                                  {leg.legIndex + 1}.A ({leg.raceNumber}.K)
                                                </span>
                                                <span className="font-mono font-extrabold text-slate-900">
                                                  {leg.startNumbers.join(', ')}
                                                </span>
                                                {leg.isBanko && (
                                                  <span className="px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold">
                                                    TEK
                                                  </span>
                                                )}
                                              </div>
                                              {win && (
                                                <span
                                                  className={`font-mono text-[10px] font-bold ${
                                                    legHit ? 'text-emerald-700' : 'text-rose-700'
                                                  }`}
                                                >
                                                  {legHit ? '✓ ' : '✗ '}#{win.startNumber} {win.name}
                                                </span>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          ) : (
                            (() => {
                              const raceEntry = item.entry;
                              const raceWin = item.legWinnersByRace[raceEntry.raceNumber];
                              return (
                                <div className="space-y-2">
                                  {raceEntry.result.raceHeadline && (
                                    <p className="text-[11.5px] text-slate-700 leading-relaxed">
                                      {raceEntry.result.raceHeadline}
                                    </p>
                                  )}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {raceEntry.result.rankedPicks.map((pick) => {
                                      const isWinnerPick =
                                        raceWin &&
                                        String(pick.startNumber).replace(/[^\d]/g, '') ===
                                          String(raceWin.startNumber).replace(/[^\d]/g, '');
                                      return (
                                        <div
                                          key={pick.startNumber}
                                          className={`rounded-lg px-2.5 py-1.5 border text-[11px] flex items-start justify-between gap-2 ${
                                            isWinnerPick
                                              ? 'bg-emerald-50 border-emerald-300'
                                              : 'bg-white/80 border-slate-200'
                                          }`}
                                        >
                                          <div className="min-w-0">
                                            <div className="font-bold text-slate-900 truncate">
                                              {pick.rank}. #{pick.startNumber} {pick.horseName}
                                            </div>
                                            <div className="text-[10px] text-slate-600 line-clamp-2">
                                              {pick.reason}
                                            </div>
                                          </div>
                                          {isWinnerPick && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-extrabold shrink-0">
                                              1. GELDİ
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })()
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* GanyanBot Verified Win Learning & Main Calibration Feedback Card (Admin-Only) */}
        {isAdmin && (botLearningStatusMsg || (botLearningLedger && botLearningLedger.totalEvaluated > 0)) && (
          <section className="neu-card rounded-2xl p-3 sm:p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                  <BrainCircuit className="w-4 h-4" strokeWidth={2.2} />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-slate-900">
                    <span>GanyanBot Öz-Öğrenme &amp; Ana Kalibrasyon Katkısı</span>
                    <span className="font-mono text-[10.5px] font-bold text-emerald-700 tabular-nums">
                      · {botLearningLedger?.goodCount || 0}/{botLearningLedger?.totalEvaluated || 0} Başarılı Tahmin
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {botLearningStatusMsg ||
                      'Resmi TJK sonuçlarıyla doğrulanan başarılı GanyanBot tahminleri ana kalibrasyon ağırlıklarını ve sürpriz hassasiyetini kademeli olarak eğitir.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {botLearningLedger && botLearningLedger.entries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsLearningDetailsOpen((prev) => !prev)}
                    className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-700" />
                    <span>{isLearningDetailsOpen ? 'Detayı Gizle' : 'Öğrenme Kayıtları'}</span>
                  </button>
                )}
                {onApplyBotLearningToMain && botLearningLedger && botLearningLedger.goodCount > 0 && (
                  <button
                    type="button"
                    onClick={onApplyBotLearningToMain}
                    className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" strokeWidth={2.2} />
                    <span>Ana Kalibrasyona Uygula</span>
                  </button>
                )}
              </div>
            </div>

            {botLearningLedger && botLearningLedger.totalEvaluated > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                <div className="neu-inset-sm rounded-xl px-2.5 py-2">
                  <div className="font-sans text-[10px] font-bold text-slate-500">Ana Modeli Geçme</div>
                  <div className="text-sm font-extrabold text-slate-900">
                    {botLearningLedger.beatMainAlgoCount} kez
                  </div>
                </div>
                <div className="neu-inset-sm rounded-xl px-2.5 py-2">
                  <div className="font-sans text-[10px] font-bold text-slate-500">AI Banko İsabeti</div>
                  <div className="text-sm font-extrabold text-emerald-700">
                    {botLearningLedger.bankoWins}/{botLearningLedger.bankoTotal}
                  </div>
                </div>
                <div className="neu-inset-sm rounded-xl px-2.5 py-2">
                  <div className="font-sans text-[10px] font-bold text-slate-500">Sürpriz İlk-3</div>
                  <div className="text-sm font-extrabold text-amber-700">
                    {botLearningLedger.surpriseHits}/{botLearningLedger.surpriseTotal}
                  </div>
                </div>
                <div className="neu-inset-sm rounded-xl px-2.5 py-2">
                  <div className="font-sans text-[10px] font-bold text-slate-500">Önerilen Tavan / Sürp.</div>
                  <div className="text-sm font-extrabold text-rose-700">
                    %{botLearningLedger.recommendedKnobs.agfCeilingPct} / {botLearningLedger.recommendedKnobs.surpriseSensitivity}
                  </div>
                </div>
              </div>
            )}

            {botLearningLedger && botLearningLedger.lastAppliedDeltaSummary.length > 0 && (
              <div className="text-[11px] font-semibold text-emerald-900 bg-emerald-500/10 border border-emerald-600/20 rounded-xl px-3 py-1.5">
                Son Ana Kalibrasyon Güncellemesi: {botLearningLedger.lastAppliedDeltaSummary.join(' · ')}
              </div>
            )}

            {isLearningDetailsOpen && botLearningLedger && botLearningLedger.entries.length > 0 && (
              <div className="neu-inset rounded-xl p-2.5 space-y-1.5 max-h-56 overflow-y-auto">
                {botLearningLedger.entries.slice(0, 12).map((item) => (
                  <div
                    key={item.evalKey}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 px-2 rounded-lg bg-white/60"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          item.isGoodPrediction ? 'bg-emerald-600' : 'bg-slate-400'
                        }`}
                      />
                      <span className="font-semibold text-slate-800 truncate">{item.summaryNote}</span>
                    </div>
                    <span className="font-mono text-[10px] font-bold text-slate-600 tabular-nums shrink-0">
                      {item.beatMainAlgo ? 'Ana Modeli Geçti · ' : ''}
                      {new Date(item.evaluatedAtMs).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Busy Banner */}
        {busy && (
          <div className="neu-card rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-5 h-5 rounded-full border-2 border-rose-600 border-t-transparent animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-900">
                  {statusMsg || 'GanyanBot derin analiz yürütüyor...'}
                </div>
                <div className="text-[11px] text-slate-600">
                  Analiz arka planda kesintisiz sürer; siz bülten, program veya sonuçlarda gezinmeye devam edebilirsiniz.
                </div>
              </div>
            </div>
            {onNavigateTab && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigateTab('program')}
                  className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-slate-800 whitespace-nowrap"
                >
                  Programı İncele
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('dashboard')}
                  className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-slate-800 whitespace-nowrap"
                >
                  Altılı &amp; Panel
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('results')}
                  className="neu-btn min-h-[34px] px-3 rounded-xl text-[11px] font-bold text-emerald-800 whitespace-nowrap"
                >
                  Sonuçlar
                </button>
              </div>
            )}
          </div>
        )}

        {/* Error Card */}
        {errorMsg && !busy && (
          <div className="neu-card rounded-2xl p-3.5 sm:p-4 border border-rose-300 bg-rose-50/70 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="text-xs sm:text-sm font-extrabold text-rose-900">GanyanBot Yanıt Veremedi</div>
              <p className="text-xs text-rose-800 leading-relaxed">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Compact Empty Callout */}
        {!cachedEntry && !busy && !errorMsg && (
          <div className="neu-card rounded-2xl p-4 sm:p-5 text-center space-y-2.5">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 mx-auto flex items-center justify-center">
              <Bot className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
              {botMode === 'altili'
                ? `${currentHippo.name} · ${altiliWindowLabel} İçin Hazır`
                : `${currentHippo.name} · ${activeRace?.number || 1}. Koşu (${activeRace?.time || ''}) İçin Hazır`}
            </h2>
            <p className="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
              {botMode === 'altili'
                ? 'Butona bastığınızda yapay zeka tüm ayakları inceleyip Ekonomik ve Geniş/Sürpriz iki ayrı Altılı kuponu oluşturur; başka sekmeye geçseniz bile analiz devam eder.'
                : 'Butona bastığınızda yapay zeka seçili koşudaki tüm safkanları inceleyip en iyi ilk 5 sıralamasını oluşturur.'}
            </p>
            <div>
              <button
                type="button"
                onClick={handleAnalyze}
                className="neu-btn-accent min-h-[40px] px-5 rounded-xl text-xs font-bold inline-flex items-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {botMode === 'altili'
                    ? 'Altılı Tahmini Başlat'
                    : `${activeRace?.number || 1}. Koşuyu Analiz Et`}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* ALTILI RESULT VIEW */}
        {cachedEntry?.mode === 'altili' && !busy && (
          <div className="space-y-3 sm:space-y-4">
            {/* Mobile Single-View Switcher (Özet | Ekonomik AI | Geniş AI) */}
            <div className="lg:hidden grid grid-cols-3 gap-1 p-1 neu-inset-sm rounded-xl">
              <button
                type="button"
                onClick={() => setMobileBotView('summary')}
                className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors ${
                  mobileBotView === 'summary' ? 'neu-btn-active' : 'text-slate-700'
                }`}
              >
                AI Özet &amp; Banko
              </button>
              <button
                type="button"
                onClick={() => setMobileBotView('ai-ekonomik')}
                className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors ${
                  mobileBotView === 'ai-ekonomik' ? 'neu-btn-active' : 'text-slate-700'
                }`}
              >
                Ekonomik AI
              </button>
              <button
                type="button"
                onClick={() => setMobileBotView('ai-genis')}
                className={`min-h-[34px] rounded-lg text-[11px] font-bold transition-colors ${
                  mobileBotView === 'ai-genis' ? 'neu-btn-active' : 'text-slate-700'
                }`}
              >
                Geniş AI
              </button>
            </div>

            {/* Summary + Spotlights */}
            <div className={`${mobileBotView === 'summary' ? 'grid' : 'hidden lg:grid'} grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4`}>
              <div className="lg:col-span-6 neu-card rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                    <Bot className="w-4 h-4 text-rose-600" />
                    <span>GanyanBot Strateji Özeti · {cachedEntry.windowLabel}</span>
                  </span>
                  <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                    {cachedEntry.usedModel ? `${cachedEntry.usedModel} · ` : ''}
                    {new Date(cachedEntry.generatedAt).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                  {cachedEntry.result.summary}
                </p>
              </div>

              {/* AI Banko */}
              {(() => {
                const banko = cachedEntry.result.banko;
                const bRaceIdx = races.findIndex((r) => r.number === banko.raceNumber);
                const bRace = bRaceIdx >= 0 ? races[bRaceIdx] : undefined;
                const bHorse = findHorseByStartNumber(bRace, banko.startNumber, banko.horseName);
                const isWinner = bHorse?.officialResult?.rank === 1;
                return (
                  <div className="lg:col-span-3 neu-card rounded-2xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-emerald-800">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                        <span>AI Banko</span>
                      </span>
                      <span className="font-mono text-slate-600">{banko.raceNumber}. Koşu</span>
                    </div>
                    <button
                      type="button"
                      disabled={!bHorse || bRaceIdx < 0}
                      onClick={() => bHorse && bRaceIdx >= 0 && onInspectHorse(bRaceIdx, bHorse)}
                      className="w-full text-left neu-inset rounded-xl p-2.5 flex items-center justify-between gap-2 hover:bg-white/50 transition-colors"
                    >
                      <span className="font-display text-sm font-extrabold text-slate-900 truncate">
                        #{banko.startNumber} {bHorse?.name || banko.horseName}
                      </span>
                      {isWinner && (
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white inline-flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </button>
                    <p className="text-[11.5px] text-slate-700 leading-snug">{banko.reason}</p>
                  </div>
                );
              })()}

              {/* AI Sürpriz Alarmı */}
              {(() => {
                const surp = cachedEntry.result.surpriseAlert;
                const sRaceIdx = races.findIndex((r) => r.number === surp.raceNumber);
                const sRace = sRaceIdx >= 0 ? races[sRaceIdx] : undefined;
                const sHorse = findHorseByStartNumber(sRace, surp.startNumber, surp.horseName);
                const isWinner = sHorse?.officialResult?.rank === 1;
                return (
                  <div className="lg:col-span-3 neu-card rounded-2xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-amber-900">
                      <span className="inline-flex items-center gap-1">
                        <Flame className="w-4 h-4 text-amber-600" />
                        <span>AI Sürpriz Alarmı</span>
                      </span>
                      <span className="font-mono text-slate-600">{surp.raceNumber}. Koşu</span>
                    </div>
                    <button
                      type="button"
                      disabled={!sHorse || sRaceIdx < 0}
                      onClick={() => sHorse && sRaceIdx >= 0 && onInspectHorse(sRaceIdx, sHorse)}
                      className="w-full text-left neu-inset rounded-xl p-2.5 flex items-center justify-between gap-2 hover:bg-white/50 transition-colors"
                    >
                      <span className="font-display text-sm font-extrabold text-slate-900 truncate">
                        #{surp.startNumber} {sHorse?.name || surp.horseName}
                      </span>
                      {isWinner && (
                        <span className="w-5 h-5 rounded-full bg-emerald-600 text-white inline-flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </button>
                    <p className="text-[11.5px] text-slate-700 leading-snug">{surp.reason}</p>
                  </div>
                );
              })()}
            </div>

            {/* Two AI Coupon Templates: Ekonomik & Geniş */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {[
                {
                  id: 'ai-ekonomik',
                  title: 'GanyanBot Ekonomik Altılı',
                  subtitle: 'Dar bütçeli, net tekli yapay zeka kurgusu',
                  tone: 'text-emerald-800',
                  legs: cachedEntry.result.ekonomikLegs,
                },
                {
                  id: 'ai-genis',
                  title: 'GanyanBot Geniş / Sürpriz Altılı',
                  subtitle: 'Sürpriz ve bomba ihtimallerini kapsayan AI kuponu',
                  tone: 'text-blue-800',
                  legs: cachedEntry.result.genisLegs,
                },
              ].map((coupon) => {
                const combCount = coupon.legs.reduce(
                  (acc, l) => acc * Math.max(1, l.startNumbers.length),
                  1
                );
                const totalCost = combCount * effectiveUnitPrice;
                const legOutcomes = coupon.legs.map((leg) => {
                  const rIdx = races.findIndex((r) => r.number === leg.raceNumber);
                  const rObj = rIdx >= 0 ? races[rIdx] : undefined;
                  const winnerHorse = rObj?.horses.find((h) => h.officialResult?.rank === 1) || null;
                  const isFinished = Boolean(rObj?.hasOfficialResults || winnerHorse);
                  const isHit = Boolean(
                    winnerHorse &&
                      leg.startNumbers.some(
                        (num) =>
                          String(num).replace(/[^\d]/g, '') ===
                          String(winnerHorse.startNumber).replace(/[^\d]/g, '')
                      )
                  );
                  return { rIdx, rObj, winnerHorse, isFinished, isHit };
                });
                const finishedLegs = legOutcomes.filter((o) => o.isFinished).length;
                const hitLegs = legOutcomes.filter((o) => o.isHit).length;
                const isAllSixHit =
                  coupon.legs.length === 6 && finishedLegs === 6 && hitLegs === 6;
                const winKey = hasDualAltili ? altiliWindow : 'first';
                const officialSixPayout = isAllSixHit
                  ? currentHippo.altiliPayouts?.[winKey]?.amountTl ?? null
                  : null;

                const openBotShareModal = () => {
                  if (!currentHippo) return;
                  setShareCoupon({
                    id: coupon.id,
                    templateKind: 'altili',
                    title: coupon.title,
                    subtitle: coupon.subtitle,
                    styleTag: coupon.id === 'ai-ekonomik' ? 'Ekonomik AI' : 'Geniş / Sürpriz AI',
                    sourceLabel: 'GanyanBot AI',
                    hippodromeName: currentHippo.city || currentHippo.name,
                    dateStr: currentHippo.date,
                    windowLabel: altiliWindowLabel,
                    combinationCount: combCount,
                    unitPrice: effectiveUnitPrice,
                    payoutTl: officialSixPayout,
                    bankoLabel: cachedEntry.result.banko
                      ? `#${cachedEntry.result.banko.startNumber} ${cachedEntry.result.banko.horseName} (${cachedEntry.result.banko.raceNumber}.K)`
                      : undefined,
                    surpriseLabel: cachedEntry.result.surpriseAlert
                      ? `#${cachedEntry.result.surpriseAlert.startNumber} ${cachedEntry.result.surpriseAlert.horseName} (${cachedEntry.result.surpriseAlert.raceNumber}.K)`
                      : undefined,
                    legs: coupon.legs.map((leg, lIdx) => {
                      const out = legOutcomes[lIdx];
                      return {
                        legIndex: lIdx + 1,
                        raceNumber: leg.raceNumber,
                        raceTime: out.rObj?.time,
                        distance: out.rObj?.distance ? `${out.rObj.distance}m` : undefined,
                        surfaceLabel: out.rObj?.surface,
                        isBanko: Boolean(leg.isBanko || leg.startNumbers.length === 1),
                        isHit: out.isHit,
                        isFinished: out.isFinished,
                        horses: leg.startNumbers.map((num) => {
                          const matched = findHorseByStartNumber(out.rObj, num);
                          const isWinner = Boolean(
                            out.winnerHorse &&
                              String(num).replace(/[^\d]/g, '') ===
                                String(out.winnerHorse.startNumber).replace(/[^\d]/g, '')
                          );
                          const isSecond = !isWinner && matched?.officialResult?.rank === 2;
                          return {
                            startNumber: num,
                            name: matched?.name || `${num} No`,
                            role:
                              leg.isBanko || leg.startNumbers.length === 1
                                ? 'Tek'
                                : undefined,
                            isWinner,
                            isSecond,
                            ganyan:
                              matched?.officialResult?.ganyan || matched?.ganyan || undefined,
                          };
                        }),
                      };
                    }),
                  });
                };

                return (
                  <article
                    key={coupon.id}
                    className={`neu-card rounded-2xl p-3 sm:p-4 space-y-2.5 sm:space-y-3 ${
                      mobileBotView === coupon.id ? 'block' : 'hidden lg:block'
                    }`}
                  >
                    {isAllSixHit && (
                      <div className="rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 text-slate-950 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 font-mono text-xs font-extrabold tabular-nums">
                        <span className="inline-flex items-center gap-1.5 font-sans">
                          <Trophy className="w-4 h-4 shrink-0" />
                          <span>6/6 TUTTU! Tutan Kuponlar &amp; Üst Şeride Eklendi</span>
                        </span>
                        {officialSixPayout && officialSixPayout > 0 && (
                          <span>İkramiye: {formatTlCurrency(officialSixPayout)}</span>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-slate-300/60">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[11px] font-bold ${coupon.tone}`}>
                            Paylaşımlı Yapay Zeka Şablonu
                          </span>
                          {finishedLegs > 0 && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold font-mono tabular-nums ${
                                hitLegs === finishedLegs
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {hitLegs}/{finishedLegs} Tuttu
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-base font-extrabold text-slate-900">
                          {coupon.title}
                        </h3>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right neu-inset-sm px-2.5 py-1.5 rounded-xl font-mono tabular-nums">
                          <div className="text-xs font-extrabold text-emerald-700 leading-tight">
                            {formatTlCurrency(totalCost)}
                          </div>
                          <div className="text-[9.5px] font-bold text-slate-500">
                            {combCount} Kmb
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={openBotShareModal}
                          className="neu-btn px-2.5 py-2 rounded-xl text-[11px] font-bold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Share2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                          <span>Şablonu Paylaş</span>
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-300/50">
                      {coupon.legs.map((leg, lIdx) => {
                        const out = legOutcomes[lIdx];
                        return (
                          <div key={`${coupon.id}-leg-${lIdx}`} className="py-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900">
                                  {lIdx + 1}. Ayak
                                </span>
                                <span className="text-slate-500">({leg.raceNumber}. Koşu)</span>
                                {out.isFinished && out.isHit && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold font-mono tabular-nums">
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    <span>
                                      Tuttu
                                      {(out.winnerHorse?.officialResult?.ganyan ||
                                        out.winnerHorse?.ganyan ||
                                        0) > 0
                                        ? ` · Gny ${(
                                            out.winnerHorse?.officialResult?.ganyan ||
                                            out.winnerHorse?.ganyan ||
                                            0
                                          ).toFixed(2)}`
                                        : ''}
                                    </span>
                                  </span>
                                )}
                              </div>
                              {out.rIdx >= 0 && (
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onWatchSimulationAtRace(out.rIdx)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold"
                                  >
                                    <Play className="w-2.5 h-2.5 fill-current" />
                                    <span>Koştur</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenProgramAtRace(out.rIdx)}
                                    className="text-[10.5px] font-bold text-slate-500 hover:text-rose-700"
                                  >
                                    Bülten
                                  </button>
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {leg.startNumbers.map((num, nIdx) => {
                                const matched = findHorseByStartNumber(out.rObj, num);
                                const isWinner = Boolean(
                                  out.winnerHorse &&
                                    String(num).replace(/[^\d]/g, '') ===
                                      String(out.winnerHorse.startNumber).replace(/[^\d]/g, '')
                                );
                                const isSecond = !isWinner && matched?.officialResult?.rank === 2;
                                return (
                                  <button
                                    key={`${coupon.id}-leg-${lIdx}-n-${nIdx}`}
                                    type="button"
                                    disabled={!matched || out.rIdx < 0}
                                    onClick={() =>
                                      matched && out.rIdx >= 0 && onInspectHorse(out.rIdx, matched)
                                    }
                                    className={`px-2 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all ${
                                      isWinner
                                        ? 'bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-sm'
                                        : isSecond
                                          ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-sm hover:bg-amber-300'
                                          : leg.isBanko || leg.startNumbers.length === 1
                                            ? 'bg-slate-900 text-white'
                                            : 'neu-btn text-slate-900 hover:text-rose-700'
                                    }`}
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
                                    <span className="font-mono">{num}</span>
                                    {matched && (
                                      <span className="truncate max-w-[110px]">{matched.name}</span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* 6-Column Coupon Grid */}
                    <div className="rounded-xl border border-emerald-700/35 bg-white/95 overflow-hidden shadow-sm">
                      <div className="bg-emerald-700 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                        <span className="truncate">{coupon.title}</span>
                        <span className="font-mono text-[10px] text-emerald-100 tabular-nums shrink-0">
                          {combCount} Kmb · {formatTlCurrency(totalCost)}
                        </span>
                      </div>
                      <div className="grid grid-cols-6 divide-x divide-emerald-700/25 border-b border-emerald-700/25 bg-emerald-50/60">
                        {coupon.legs.map((leg, lIdx) => (
                          <div
                            key={`${coupon.id}-gh-${lIdx}`}
                            className="py-1.5 text-center font-display text-xs font-extrabold text-emerald-950"
                          >
                            {lIdx + 1}. Ayak
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-6 divide-x divide-emerald-700/25 min-h-[96px]">
                        {coupon.legs.map((leg, lIdx) => {
                          const out = legOutcomes[lIdx];
                          return (
                            <div
                              key={`${coupon.id}-gc-${lIdx}`}
                              className="py-2 px-1 flex flex-col items-center justify-start gap-1.5"
                            >
                              {leg.startNumbers.map((num, nIdx) => {
                                const matched = findHorseByStartNumber(out.rObj, num);
                                const isWinner = Boolean(
                                  out.winnerHorse &&
                                    String(num).replace(/[^\d]/g, '') ===
                                      String(out.winnerHorse.startNumber).replace(/[^\d]/g, '')
                                );
                                const isSecond = !isWinner && matched?.officialResult?.rank === 2;
                                return (
                                  <button
                                    key={`${coupon.id}-gnum-${lIdx}-${nIdx}`}
                                    type="button"
                                    disabled={!matched || out.rIdx < 0}
                                    onClick={() =>
                                      matched && out.rIdx >= 0 && onInspectHorse(out.rIdx, matched)
                                    }
                                    className={
                                      isWinner
                                        ? 'relative w-7 h-7 rounded-full bg-emerald-600 text-white ring-2 ring-emerald-300 font-mono text-xs font-extrabold flex items-center justify-center'
                                        : isSecond
                                          ? 'relative w-7 h-7 rounded-full bg-amber-400 text-slate-950 ring-2 ring-amber-300 font-mono text-xs font-extrabold flex items-center justify-center'
                                          : `w-7 h-6 rounded-md font-mono text-xs font-extrabold flex items-center justify-center ${
                                              leg.startNumbers.length === 1
                                                ? 'bg-emerald-700 text-white'
                                                : 'text-emerald-900 hover:bg-emerald-50'
                                            }`
                                    }
                                  >
                                    <span>{num}</span>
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
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* SINGLE RACE RANKING RESULT VIEW */}
        {cachedEntry?.mode === 'race' && !busy && activeRace && (
          <div className="space-y-4">
            <div className="neu-card rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-rose-700">
                    {currentHippo.name} · {activeRace.number}. Koşu ({activeRace.time} ·{' '}
                    {activeRace.distance} {activeRace.surfaceLabel})
                  </div>
                  <h2 className="font-display text-lg font-extrabold text-slate-900">
                    {cachedEntry.result.raceHeadline}
                  </h2>
                  {(() => {
                    const top3Official = activeRace.horses
                      .filter((h) => h.officialResult && h.officialResult.rank >= 1 && h.officialResult.rank <= 3)
                      .sort((a, b) => (a.officialResult?.rank || 9) - (b.officialResult?.rank || 9));
                    if (top3Official.length === 0) return null;
                    return (
                      <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-600/12 border border-emerald-600/25 text-[11px] font-mono text-emerald-950">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span className="font-sans font-extrabold text-emerald-900">Resmi Sonuç:</span>
                        {top3Official.map((oh) => {
                          const oGny = oh.officialResult?.ganyan || oh.ganyan || 0;
                          return (
                            <span key={`off-${oh.id}`} className="font-bold">
                              {oh.officialResult?.rank}. #{oh.startNumber} {oh.name}
                              {oGny > 0 && oGny < 900 ? ` (Gny ${oGny.toFixed(2)})` : ''}
                            </span>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setShareCoupon({
                        id: `race_${activeRace.number}`,
                        templateKind: 'single_race',
                        title: `${activeRace.number}. Koşu AI Tahmin Şablonu`,
                        styleTag: 'Tek Koşu İlk-5 AI',
                        sourceLabel: 'GanyanBot AI',
                        hippodromeName: currentHippo.city || currentHippo.name,
                        dateStr: currentHippo.date,
                        raceMetaLabel: `${activeRace.number}. Koşu · ${activeRace.time} · ${activeRace.distance} ${activeRace.surfaceLabel}`,
                        summaryNote: cachedEntry.result.bettingPlan,
                        combinationCount: 1,
                        unitPrice: effectiveUnitPrice,
                        legs: [],
                        racePicks: cachedEntry.result.rankedPicks.map((p) => {
                          const matched = findHorseByStartNumber(
                            activeRace,
                            p.startNumber,
                            p.horseName
                          );
                          const offRank = matched?.officialResult?.rank;
                          return {
                            rank: p.rank,
                            startNumber: p.startNumber,
                            name: matched?.name || p.horseName,
                            tag: p.tag,
                            confidencePct: p.confidencePct,
                            reason: p.reason,
                            officialRank: offRank,
                            isWinner: offRank === 1,
                          };
                        }),
                      })
                    }
                    className="neu-btn min-h-[36px] px-3.5 rounded-xl text-xs font-bold text-emerald-800 inline-flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Şablonu Paylaş</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onWatchSimulationAtRace(safeRaceIdx)}
                    className="neu-btn-accent min-h-[36px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>Simüle Et</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProgramAtRace(safeRaceIdx)}
                    className="neu-btn min-h-[36px] px-3.5 rounded-xl text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    <span>Bülteni Aç</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="neu-inset rounded-xl p-3 space-y-1">
                  <div className="font-extrabold text-slate-900">Tempo &amp; Pist Analizi</div>
                  <p className="text-slate-700 leading-relaxed">{cachedEntry.result.paceVerdict}</p>
                </div>
                <div className="neu-inset rounded-xl p-3 space-y-1">
                  <div className="font-extrabold text-emerald-800">Bahis / Oyun Planı</div>
                  <p className="text-slate-700 leading-relaxed">{cachedEntry.result.bettingPlan}</p>
                </div>
                <div className="neu-inset rounded-xl p-3 space-y-1">
                  <div className="font-extrabold text-amber-800">Sürpriz &amp; Tuzak Uyarısı</div>
                  <p className="text-slate-700 leading-relaxed">
                    {cachedEntry.result.surpriseWarning}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {cachedEntry.result.rankedPicks.map((pick, idx) => {
                const matched = findHorseByStartNumber(
                  activeRace,
                  pick.startNumber,
                  pick.horseName
                );
                const offRank = matched?.officialResult?.rank;
                const isWinner = offRank === 1;

                return (
                  <button
                    key={`bot-pick-${pick.startNumber}-${idx}`}
                    type="button"
                    disabled={!matched}
                    onClick={() => matched && onInspectHorse(safeRaceIdx, matched)}
                    className={`w-full text-left neu-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all hover:translate-y-[-1px] ${
                      isWinner ? 'ring-2 ring-emerald-500' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl font-mono text-sm font-extrabold flex items-center justify-center shrink-0 ${
                          isWinner
                            ? 'rounded-full bg-emerald-600 text-white ring-2 ring-emerald-300'
                            : idx === 0
                              ? 'bg-emerald-700 text-white'
                              : idx === 1
                                ? 'bg-blue-600 text-white'
                                : idx === 2
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {isWinner ? <Check className="w-4 h-4 stroke-[3]" /> : `${pick.rank}.`}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-base font-extrabold text-slate-900">
                            #{pick.startNumber} {matched?.name || pick.horseName}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-900/8 text-[10.5px] font-bold text-slate-800">
                            {pick.tag}
                          </span>
                          {offRank && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-extrabold font-mono tabular-nums ${
                                offRank === 1
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 text-slate-800'
                              }`}
                            >
                              {offRank === 1 && <Check className="w-3 h-3 stroke-[3]" />}
                              Resmi: {offRank}.
                            </span>
                          )}
                        </div>
                        {matched && (
                          <div className="text-[11px] text-slate-500">
                            {matched.jockey} · {matched.weight}kg
                            {matched.agfPercentage > 0
                              ? ` · AGF %${matched.agfPercentage.toFixed(1)}`
                              : ''}
                            {matched.predictionScore > 0
                              ? ` · Model ${Math.round(matched.predictionScore)}p`
                              : ''}
                          </div>
                        )}
                        <p className="text-xs text-slate-700 leading-relaxed">{pick.reason}</p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right neu-inset-sm px-3 py-1.5 rounded-xl font-mono tabular-nums self-start sm:self-center">
                      <div className="text-base font-extrabold text-emerald-700">
                        %{Math.round(pick.confidencePct)}
                      </div>
                      <div className="text-[9.5px] font-bold text-slate-500">AI GÜVEN</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <SocialCouponShareModal coupon={shareCoupon} onClose={() => setShareCoupon(null)} />
      </div>
    </MotionConfig>
  );
};

export default GanyanBotPanel;
