import { HORSES } from '../data/roster';
import {
  GateDrawPreference,
  HippodromeConfig,
  HorseBaseStats,
  HorseProfile,
  HorseUpgradeState,
  StakesTier,
  SurfaceType,
  TrackConditionType,
  WeatherType,
} from '../types/game';
import { applyUpgradesToStats } from './RaceSimulationEngine';

export interface PerformanceComparisonMetric {
  key: 'speed' | 'stamina' | 'acceleration' | 'affinity';
  label: string;
  playerValue: number;
  rivalAvgValue: number;
  topRivalValue: number;
  thresholdValue: number;
}

export interface PerformanceScoreReport {
  overallScore: number; // 0 - 100
  rivalAvgScore: number;
  topRivalScore: number;
  difficultyThreshold: number; // target score needed to comfortably contend at chosen AI difficulty
  deltaToThreshold: number;
  verdict: 'favori' | 'rekabetci' | 'zorlu';
  verdictLabel: string;
  verdictNote: string;
  effectiveStats: HorseBaseStats;
  metrics: PerformanceComparisonMetric[];
  tags: { label: string; positive: boolean }[];
}

function resolveConditionSeverity(
  weather: WeatherType,
  trackCondition?: TrackConditionType
): number {
  if (trackCondition === 'agir') return 1.0;
  if (trackCondition === 'islak') return 0.72;
  if (trackCondition === 'nemli') return 0.36;
  if (weather === 'heavy_rain') return 0.85;
  if (weather === 'light_rain') return 0.58;
  return 0;
}

function computeHorseContextScore(params: {
  horse: HorseProfile;
  stats: HorseBaseStats;
  hippodrome: HippodromeConfig;
  surface: SurfaceType;
  distanceMeters: number;
  weather: WeatherType;
  trackCondition?: TrackConditionType;
}): {
  overall: number;
  speedScore: number;
  staminaScore: number;
  accelScore: number;
  affinityScore: number;
  tags: { label: string; positive: boolean }[];
} {
  const { horse, stats, hippodrome, surface, distanceMeters, weather, trackCondition } = params;
  const tags: { label: string; positive: boolean }[] = [];

  const condSeverity = resolveConditionSeverity(weather, trackCondition);
  const isWet = condSeverity >= 0.35;
  const isShort = distanceMeters <= 1400;
  const isLong = distanceMeters >= 2000;
  const surfaceMatch = horse.preferredSurfaces.includes(surface);

  // 1. Speed component (surface fit slightly shifts top cruising speed)
  const surfaceSpeedAdj = surfaceMatch ? 2.0 : -2.0;
  const speedScore = Math.max(
    40,
    Math.min(100, Math.round(stats.speed * 0.90 + stats.sprint * 0.10 + surfaceSpeedAdj))
  );

  // 2. Stamina component (penalizes low stamina on 2000m+, deep dirt, and wet/heavy tracks)
  const distanceDemand = (distanceMeters - 1000) / 1600; // 0..1
  const wetDrainAdj = condSeverity > 0.1 ? (100 - stats.wetTrack) * condSeverity * 0.24 : 0;
  const dirtAdj = surface === 'dirt' ? 3.0 : 0;
  const staminaRaw =
    stats.stamina -
    distanceDemand * Math.max(0, 93 - stats.stamina) * 0.60 -
    wetDrainAdj -
    dirtAdj +
    (surfaceMatch ? 1.5 : -2.0);
  const staminaScore = Math.max(35, Math.min(100, Math.round(staminaRaw)));

  // 3. Acceleration & Explosive Response component
  const accelRaw = stats.acceleration * 0.72 + stats.sprint * 0.28;
  const accelScore = Math.min(100, Math.round(accelRaw));

  // 4. Track, Surface, Distance, Tight Turns & Track-Condition Affinity Score
  let affinity = 76;
  if (surfaceMatch) {
    affinity += 12;
    tags.push({
      label:
        surface === 'turf'
          ? 'Çim Pist Uzmanı'
          : surface === 'dirt'
            ? 'Kum Pist Uzmanı'
            : 'Sentetik Pist Uyumu',
      positive: true,
    });
  } else {
    affinity -= 10;
    tags.push({ label: 'Tercih Dışı Zemin', positive: false });
  }

  const [minD, maxD] = horse.preferredDistances;
  if (distanceMeters >= minD && distanceMeters <= maxD) {
    affinity += 8;
    tags.push({ label: `${distanceMeters}m İdeal Mesafe`, positive: true });
  } else {
    const gapD = distanceMeters < minD ? minD - distanceMeters : distanceMeters - maxD;
    const pen = Math.min(15, Math.round(gapD / 65));
    affinity -= pen;
    tags.push({
      label: distanceMeters < minD ? 'Mesafe Kısa Kalabilir' : 'Uzun Mesafe Dayanıklılık Testi',
      positive: false,
    });
  }

  if (isWet) {
    const wetDelta = (stats.wetTrack - 84) * (0.45 + condSeverity * 0.45);
    affinity += wetDelta;
    tags.push({
      label:
        stats.wetTrack >= 88
          ? condSeverity >= 0.72
            ? 'Ağır/Islak Pist Uzmanı'
            : 'Nemli Pist Avantajı'
          : condSeverity >= 0.72
            ? 'Ağır Zeminde Güç Kaybı'
            : 'Islak Zeminde Zorlanabilir',
      positive: stats.wetTrack >= 88,
    });
  }

  // Tight turn hippodrome cornering factor (Adana 118, Kartepe 120, İzmir/Urfa 122, Elazığ 124, Diyarbakır 128)
  const tightTurns = hippodrome.turnRadius <= 128;
  if (tightTurns) {
    affinity += (stats.cornering - 85) * 0.55;
    if (stats.cornering >= 89) {
      tags.push({ label: 'Dar Viraj Hakimiyeti', positive: true });
    } else if (stats.cornering <= 83) {
      tags.push({ label: 'Dar Virajlarda Dikkat', positive: false });
    }
  }

  const affinityScore = Math.max(40, Math.min(100, Math.round(affinity)));

  // Context-weighted overall Performance Score
  const wSpeed = isShort ? 0.35 : isLong ? 0.27 : 0.31;
  const wStamina = isLong ? 0.35 : isShort ? 0.18 : 0.27;
  const wAccel = isShort ? 0.27 : isLong ? 0.16 : 0.20;
  const wAffinity = 0.22;

  const overall = Math.max(
    40,
    Math.min(
      100,
      Math.round(
        speedScore * wSpeed +
          staminaScore * wStamina +
          accelScore * wAccel +
          affinityScore * wAffinity
      )
    )
  );

  return {
    overall,
    speedScore,
    staminaScore,
    accelScore,
    affinityScore,
    tags,
  };
}

export function evaluatePerformanceScore(params: {
  horse: HorseProfile;
  upgrades?: HorseUpgradeState;
  hippodrome: HippodromeConfig;
  surface: SurfaceType;
  distanceMeters: number;
  weather: WeatherType;
  trackCondition?: TrackConditionType;
  aiDifficulty: number;
  stageLevel?: number;
  careerTier?: number;
  stakesTier?: StakesTier;
  gatePreference?: GateDrawPreference;
}): PerformanceScoreReport {
  const {
    horse,
    upgrades,
    hippodrome,
    surface,
    distanceMeters,
    weather,
    trackCondition,
    aiDifficulty,
    stageLevel,
    careerTier = 1,
    stakesTier = 'standard',
  } = params;
  const effectiveStats = applyUpgradesToStats(horse.stats, upgrades, careerTier);

  const playerRes = computeHorseContextScore({
    horse,
    stats: effectiveStats,
    hippodrome,
    surface,
    distanceMeters,
    weather,
    trackCondition,
  });

  // Evaluate rival field scaled monotonically by career stage or aiDifficulty (matches RaceSimulationEngine.scaleAiStats)
  const stakesFactor =
    stakesTier === 'legendary' ? 1.05 : stakesTier === 'elite' ? 1.025 : 1.0;
  const baseFactor =
    stageLevel != null
      ? 0.935 + (Math.max(0, Math.min(9, stageLevel - 1)) / 9) * 0.165
      : 0.945 + aiDifficulty * 0.135;
  const factor = baseFactor * stakesFactor;
  const rivals = HORSES.filter((h) => h.id !== horse.id).map((r) => {
    const scaled: HorseBaseStats = {
      speed: r.stats.speed * factor,
      stamina: r.stats.stamina * factor,
      sprint: r.stats.sprint * factor,
      acceleration: r.stats.acceleration * factor,
      cornering: r.stats.cornering * factor,
      wetTrack: r.stats.wetTrack * factor,
    };
    return computeHorseContextScore({
      horse: r,
      stats: scaled,
      hippodrome,
      surface,
      distanceMeters,
      weather,
      trackCondition,
    });
  });

  const avg = (arr: number[]) =>
    Math.round(arr.reduce((sum, v) => sum + v, 0) / Math.max(1, arr.length));
  const top = (arr: number[]) => Math.max(...arr);

  const rivalAvgScore = avg(rivals.map((r) => r.overall));
  const topRivalScore = top(rivals.map((r) => r.overall));

  // Track & difficulty threshold (combines AI difficulty with environmental demand)
  const condSeverity = resolveConditionSeverity(weather, trackCondition);
  const weatherDifficultyBump =
    condSeverity >= 0.9
      ? 5
      : condSeverity >= 0.65
        ? 3
        : condSeverity >= 0.3 || weather === 'foggy'
          ? 2
          : 0;
  const stakesThresholdBump =
    stakesTier === 'legendary' ? 5 : stakesTier === 'elite' ? 2 : 0;
  const difficultyThreshold = Math.min(
    98,
    Math.round(70 + aiDifficulty * 20 + weatherDifficultyBump + stakesThresholdBump)
  );

  const deltaToThreshold = playerRes.overall - difficultyThreshold;

  let verdict: PerformanceScoreReport['verdict'] = 'rekabetci';
  let verdictLabel = 'Rekabetçi Uyum';
  let verdictNote =
    'Pist ve rakiplerle dengeli eşleşme. Doğru kulvar ve ritim zamanlamasıyla podyum şansı yüksek.';

  if (deltaToThreshold >= 4 && playerRes.overall >= rivalAvgScore + 1) {
    verdict = 'favori';
    verdictLabel = 'Pist Favorisi';
    verdictNote =
      'Safkanın hız, dayanıklılık ve zemin uyumu pistin üzerinde. Ancak son düzlüğe güçlü sprinterler gelecek; ritmi ve sprint haklarını akıllıca sakla.';
  } else if (deltaToThreshold <= -4) {
    verdict = 'zorlu';
    verdictLabel = 'Zorlu Sınav';
    verdictNote =
      'Pist koşulları veya rakip seviyesi zorlayıcı. İç kulvar avantajı, drafting ve mükemmel ritim serisi kritik olacak.';
  }

  return {
    overallScore: playerRes.overall,
    rivalAvgScore,
    topRivalScore,
    difficultyThreshold,
    deltaToThreshold,
    verdict,
    verdictLabel,
    verdictNote,
    effectiveStats,
    metrics: [
      {
        key: 'speed',
        label: 'Hız',
        playerValue: playerRes.speedScore,
        rivalAvgValue: avg(rivals.map((r) => r.speedScore)),
        topRivalValue: top(rivals.map((r) => r.speedScore)),
        thresholdValue: Math.round(70 + aiDifficulty * 20),
      },
      {
        key: 'stamina',
        label: 'Dayanıklılık',
        playerValue: playerRes.staminaScore,
        rivalAvgValue: avg(rivals.map((r) => r.staminaScore)),
        topRivalValue: top(rivals.map((r) => r.staminaScore)),
        thresholdValue: Math.round(68 + aiDifficulty * 19 + (distanceMeters >= 2000 ? 4 : 0)),
      },
      {
        key: 'acceleration',
        label: 'Hızlanma',
        playerValue: playerRes.accelScore,
        rivalAvgValue: avg(rivals.map((r) => r.accelScore)),
        topRivalValue: top(rivals.map((r) => r.accelScore)),
        thresholdValue: Math.round(68 + aiDifficulty * 20),
      },
      {
        key: 'affinity',
        label: 'Pist Uyumu',
        playerValue: playerRes.affinityScore,
        rivalAvgValue: avg(rivals.map((r) => r.affinityScore)),
        topRivalValue: top(rivals.map((r) => r.affinityScore)),
        thresholdValue: Math.round(72 + aiDifficulty * 14),
      },
    ],
    tags: playerRes.tags,
  };
}
