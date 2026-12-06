import { BreedType, Hippodrome, Horse, PastRace, Race, WeatherInfo } from '../types';
import {
  CustomSilkConfig,
  DEFAULT_GAME_POWER_WEIGHTS,
  GameConditionStatus,
  GameHorsePhysicsTraits,
  GamePowerComponents,
  GamePowerMode,
  GamePowerProfile,
  GamePowerWeights,
  GameRaceSnapshot,
  GameRunnerEntry,
  GameRunningStyle,
  GameVarianceMode,
  HaraHorse,
} from './gameTypes';

export const GAME_SILK_PALETTE: Array<[string, string]> = [
  ['#dc2626', '#ffffff'],
  ['#2563eb', '#facc15'],
  ['#16a34a', '#ffffff'],
  ['#f59e0b', '#0f172a'],
  ['#7c3aed', '#fde047'],
  ['#0f172a', '#ef4444'],
  ['#0891b2', '#ffffff'],
  ['#db2777', '#fef08a'],
  ['#ea580c', '#0f172a'],
  ['#4f46e5', '#a5f3fc'],
  ['#65a30d', '#14532d'],
  ['#be123c', '#fda4af'],
  ['#0d9488', '#f8fafc'],
  ['#b45309', '#fef3c7'],
  ['#334155', '#38bdf8'],
  ['#991b1b', '#fbbf24'],
];

export function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function resolveCoatHex(coatColor: Horse['coatColor'], seedNum: number): string {
  switch (coatColor) {
    case 'al':
      return seedNum % 2 === 0 ? '#9a4722' : '#853819';
    case 'kır':
      return seedNum % 2 === 0 ? '#cbd5e1' : '#94a3b8';
    case 'yağız':
      return '#1e1b18';
    case 'yağız-doru':
      return '#3b2417';
    case 'doru':
    default:
      return seedNum % 2 === 0 ? '#6b361a' : '#582c15';
  }
}

export function parseLastSixPositions(lastSix: string | undefined): number[] {
  if (!lastSix) return [];
  const cleaned = lastSix.replace(/[^0-9]/g, '');
  if (!cleaned) return [];
  return cleaned
    .slice(-6)
    .split('')
    .map((ch) => {
      const n = parseInt(ch, 10);
      return n === 0 ? 10 : n;
    })
    .filter((n) => Number.isFinite(n) && n >= 1);
}

export function detectSurfaceCategory(surfaceText: string): PastRace['surfaceType'] {
  const u = (surfaceText || '').toLocaleUpperCase('tr-TR');
  if (u.includes('ÇİM') || u.includes('CIM')) return 'ÇİM';
  if (u.includes('SENTETİK') || u.includes('SENTETIK')) return 'SENTETİK';
  if (u.includes('KUM')) return 'KUM';
  return 'DİĞER';
}

function inferTrackConditionLabel(race: Race, weather?: WeatherInfo): string {
  const surf = detectSurfaceCategory(race.surfaceLabel || race.surface);
  const baseCond =
    surf === 'ÇİM'
      ? weather?.turfCondition || ''
      : weather?.dirtCondition || '';
  const mod = weather?.hourly?.surfaceModifier || '';
  if (baseCond && mod) return `${baseCond} (${mod})`;
  return baseCond || mod || 'Normal';
}

function isHeavyTrack(conditionStr: string): boolean {
  const u = conditionStr.toLocaleUpperCase('tr-TR');
  return u.includes('AĞIR') || u.includes('AGIR') || u.includes('YAĞIŞ') || u.includes('ISLAK') || u.includes('YUMUŞAK');
}

function computeFormComponent(horse: Horse): { score: number; evidence: number; positions: number[] } {
  const past = Array.isArray(horse.pastRaces) ? horse.pastRaces : [];
  if (past.length > 0) {
    const recent = past.slice(0, 6);
    let weightedSum = 0;
    let weightTotal = 0;
    recent.forEach((pr, idx) => {
      const recencyW = Math.pow(0.76, idx); // most recent run weighted highest
      const pos = pr.position > 0 ? pr.position : 10;
      const fieldN = Math.max(6, pr.raceRunnerCount || 10);
      const posRatio = clamp(1 - (pos - 1) / Math.max(4, fieldN - 1), 0, 1);
      const closeBonus =
        typeof pr.secondsBehindWinner === 'number' && pr.secondsBehindWinner >= 0
          ? clamp(1 - pr.secondsBehindWinner / 3.2, 0, 1) * 0.22
          : 0;
      weightedSum += clamp(posRatio * 0.85 + closeBonus, 0, 1) * 100 * recencyW;
      weightTotal += recencyW;
    });
    const trendBonus =
      recent.length >= 2 && recent[0].position > 0 && recent[1].position > 0
        ? clamp((recent[1].position - recent[0].position) * 3.5, -10, 12)
        : 0;
    const score = clamp(weightedSum / Math.max(0.01, weightTotal) + trendBonus, 14, 98);
    return {
      score: Math.round(score),
      evidence: clamp(recent.length / 4, 0.35, 1),
      positions: recent.map((p) => (p.position > 0 ? p.position : 10)).reverse(),
    };
  }

  const lastSixPos = parseLastSixPositions(horse.lastSixClean || horse.lastSix);
  if (lastSixPos.length > 0) {
    let weightedSum = 0;
    let weightTotal = 0;
    // lastSix reads oldest->newest on TJK, so end index is most recent
    for (let i = 0; i < lastSixPos.length; i++) {
      const fromLatest = lastSixPos.length - 1 - i;
      const w = Math.pow(0.78, fromLatest);
      const pos = lastSixPos[i];
      const pts = pos === 1 ? 94 : pos === 2 ? 82 : pos === 3 ? 72 : pos === 4 ? 62 : pos === 5 ? 52 : clamp(46 - (pos - 5) * 6, 15, 48);
      weightedSum += pts * w;
      weightTotal += w;
    }
    const son20Boost = horse.son20 > 0 ? clamp((horse.son20 - 45) * 0.25, -8, 10) : 0;
    return {
      score: Math.round(clamp(weightedSum / Math.max(0.01, weightTotal) + son20Boost, 18, 96)),
      evidence: clamp(lastSixPos.length / 5, 0.3, 0.85),
      positions: lastSixPos,
    };
  }

  // First-time starter or empty form -> pulled safely toward neutral 50
  const son20Neutral = horse.son20 > 0 ? clamp(44 + (horse.son20 - 40) * 0.2, 42, 60) : 50;
  return { score: Math.round(son20Neutral), evidence: 0.1, positions: [] };
}

function computeClassComponent(horse: Horse, fieldAvgHp: number, raceType: string): { score: number; evidence: number } {
  const hp = horse.handicap || 0;
  if (hp > 0 && fieldAvgHp > 0) {
    const diff = hp - fieldAvgHp;
    const score = clamp(56 + diff * 1.15, 22, 95);
    return { score: Math.round(score), evidence: 0.9 };
  }
  const typeUpper = (raceType || '').toLocaleUpperCase('tr-TR');
  const isMaiden = typeUpper.includes('MAİDEN') || typeUpper.includes('MAIDEN');
  if (horse.son20 > 0) {
    return {
      score: Math.round(clamp(46 + (horse.son20 - 45) * 0.45 + (isMaiden ? 2 : 0), 30, 82)),
      evidence: 0.45,
    };
  }
  return { score: 50, evidence: 0.15 };
}

function computeDistanceComponent(horse: Horse, distanceMeters: number): { score: number; evidence: number } {
  const past = Array.isArray(horse.pastRaces) ? horse.pastRaces : [];
  const nearRuns = past.filter((p) => p.distance > 0 && Math.abs(p.distance - distanceMeters) <= 250);
  if (nearRuns.length > 0) {
    const avg =
      nearRuns.reduce((acc, pr) => {
        const pos = pr.position > 0 ? pr.position : 10;
        const n = Math.max(6, pr.raceRunnerCount || 10);
        return acc + clamp(1 - (pos - 1) / (n - 1), 0.1, 1) * 100;
      }, 0) / nearRuns.length;
    return { score: Math.round(clamp(avg * 0.9 + 8, 22, 96)), evidence: clamp(nearRuns.length / 3, 0.45, 1) };
  }
  // Subtle pedigree hint if available
  const hasPedigree = Boolean(horse.father || horse.broodmareSire);
  if (hasPedigree && distanceMeters >= 1800) {
    return { score: 53, evidence: 0.25 };
  }
  return { score: 50, evidence: 0.15 };
}

function computeSurfaceComponent(
  horse: Horse,
  targetSurface: PastRace['surfaceType'],
  trackCondition: string
): { score: number; evidence: number } {
  const stats = Array.isArray(horse.surfaceStats) ? horse.surfaceStats : [];
  const matchingStat = stats.find((st) => detectSurfaceCategory(st.category) === targetSurface && st.starts > 0);
  const past = Array.isArray(horse.pastRaces) ? horse.pastRaces : [];
  const matchingPast = past.filter((p) => p.surfaceType === targetSurface);

  const wetBias = isHeavyTrack(trackCondition);
  let wetBonus = 0;
  if (wetBias && matchingPast.length > 0) {
    const wetTop3 = matchingPast.filter((p) => isHeavyTrack(p.trackCondition || '') && p.position > 0 && p.position <= 3).length;
    if (wetTop3 > 0) wetBonus = Math.min(12, wetTop3 * 6);
  }

  if (matchingStat) {
    const winPts = matchingStat.winRate * 0.9;
    const placePts = matchingStat.placeRate * 0.55;
    const sampleShrink = clamp(matchingStat.starts / 6, 0.3, 1);
    const raw = 40 + (winPts + placePts) * 0.65 + wetBonus;
    const shrunk = 50 + (raw - 50) * sampleShrink;
    return { score: Math.round(clamp(shrunk, 24, 96)), evidence: sampleShrink };
  }

  if (matchingPast.length > 0) {
    const avg =
      matchingPast.reduce((acc, pr) => {
        const pos = pr.position > 0 ? pr.position : 10;
        return acc + clamp(1 - (pos - 1) / 9, 0.1, 1) * 92;
      }, 0) / matchingPast.length;
    return { score: Math.round(clamp(avg + wetBonus, 24, 94)), evidence: clamp(matchingPast.length / 3, 0.35, 0.85) };
  }

  return { score: 50, evidence: 0.12 };
}

function computeWeightComponent(horse: Horse, fieldAvgWeight: number): { score: number; evidence: number } {
  const effectiveWeight = Math.max(46, (horse.weight || 56) - (horse.apprenticeAllowance || 0) + (horse.extraWeight || 0));
  if (fieldAvgWeight <= 0) return { score: 50, evidence: 0.2 };
  const diff = fieldAvgWeight - effectiveWeight; // carrying less than average -> advantage
  const score = clamp(54 + diff * 4.2, 22, 92);
  return { score: Math.round(score), evidence: 0.85 };
}

function computeJockeyComponent(horse: Horse, fieldJockeyNames: string[]): { score: number; evidence: number } {
  const name = (horse.jockey || '').trim();
  if (!name) return { score: 50, evidence: 0.1 };
  const past = Array.isArray(horse.pastRaces) ? horse.pastRaces : [];
  const sameJockeyPast = past.filter(
    (p) => p.jockey && p.jockey.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR')
  );
  let synergyBonus = 0;
  if (sameJockeyPast.length > 0) {
    const wins = sameJockeyPast.filter((p) => p.position === 1).length;
    const top3 = sameJockeyPast.filter((p) => p.position > 0 && p.position <= 3).length;
    synergyBonus = wins * 14 + (top3 - wins) * 6;
  }
  const allowancePenalty = horse.apprenticeAllowance > 0 ? -2 : 0;
  // Deterministic mild differentiation when no historical stats exist
  const base = 52 + synergyBonus + allowancePenalty + (fieldJockeyNames.length > 0 ? 0 : 0);
  return {
    score: Math.round(clamp(base, 35, 94)),
    evidence: sameJockeyPast.length > 0 ? clamp(sameJockeyPast.length / 2, 0.45, 0.9) : 0.25,
  };
}

function computeConditionComponent(horse: Horse): { score: number; evidence: number } {
  const kgs = horse.daysSinceLastRace || 0;
  const gallops = Array.isArray(horse.gallops) ? horse.gallops : [];
  let kgsScore = 50;
  let ev = 0.25;
  if (kgs > 0) {
    ev = 0.7;
    if (kgs >= 12 && kgs <= 35) kgsScore = 76;
    else if (kgs >= 7 && kgs < 12) kgsScore = 64;
    else if (kgs > 35 && kgs <= 65) kgsScore = 60;
    else if (kgs < 7) kgsScore = 44; // very quick turnaround fatigue risk
    else if (kgs > 120) kgsScore = 38; // long layoff penalty
    else kgsScore = 48;
  }
  if (gallops.length > 0) {
    ev = Math.min(1, ev + 0.25);
    const latest = gallops[0];
    if (latest?.pacePer200m && latest.pacePer200m > 0) {
      const sharpBonus = clamp((13.4 - latest.pacePer200m) * 14, -6, 16);
      kgsScore += sharpBonus;
    } else {
      kgsScore += 6;
    }
  }
  return { score: Math.round(clamp(kgsScore, 24, 96)), evidence: ev };
}

function computeGateComponent(horse: Horse, distanceMeters: number, runnerCount: number): { score: number; evidence: number } {
  const gate = horse.startGate || Number(horse.startNumber) || 1;
  const normGate = clamp((gate - 1) / Math.max(1, runnerCount - 1), 0, 1);
  // Short sprints penalize wide outside stalls slightly more than long distance runs
  const sprintFactor = distanceMeters <= 1300 ? 1.0 : distanceMeters <= 1600 ? 0.65 : 0.35;
  const score = clamp(64 - normGate * 22 * sprintFactor, 36, 78);
  return { score: Math.round(score), evidence: 0.75 };
}

function inferRunningStyle(horse: Horse, formPositions: number[]): GameRunningStyle {
  const styleFromEngine = horse.scoreBreakdown?.runningStyle;
  if (styleFromEngine === 'Kaçak') return 'Önde';
  if (styleFromEngine === 'Takipçi') return 'Takipçi';
  if (styleFromEngine === 'Sprinter') return 'Sondan';

  const past = Array.isArray(horse.pastRaces) ? horse.pastRaces : [];
  const lateBreaks = past.filter((p) => (p.lateBreak || '').trim().length > 0).length;
  if (lateBreaks >= 2) return 'Sondan';

  if (formPositions.length > 0) {
    const avg = formPositions.reduce((a, b) => a + b, 0) / formPositions.length;
    if (avg <= 2.4) return 'Önde';
    if (avg <= 5.2) return 'Takipçi';
    return 'Sondan';
  }

  // Deterministic safe inference from gate/age when no history
  const gate = horse.startGate || 1;
  return gate <= 3 ? 'Önde' : gate <= 7 ? 'Takipçi' : 'Sondan';
}

function inferConditionStatus(horse: Horse, condScore: number, formScore: number): GameConditionStatus {
  const kgs = horse.daysSinceLastRace || 0;
  if ((kgs >= 14 && kgs <= 28 && formScore >= 64) || condScore >= 76) return 'Zirve';
  if (condScore >= 58 && kgs < 65) return 'İyi';
  if ((kgs > 0 && kgs < 7) || kgs > 90 || condScore < 44) return 'Dinlenmeli';
  return 'Yorgun / Ham';
}

function getConditionStaminaMultiplier(status: GameConditionStatus): number {
  switch (status) {
    case 'Zirve':
      return 1.1;
    case 'İyi':
      return 1.04;
    case 'Dinlenmeli':
      return 0.9;
    case 'Yorgun / Ham':
    default:
      return 0.95;
  }
}

function buildTraitsFromPower(
  powerScore: number,
  components: GamePowerComponents,
  style: GameRunningStyle,
  powerMode: GamePowerMode,
  weightDeltaKg = 0,
  isHeavy = false,
  conditionStatus: GameConditionStatus = 'İyi'
): GameHorsePhysicsTraits {
  const effective = powerMode === 'esit_guc' ? 60 : powerScore;
  const norm = clamp((effective - 50) / 50, -0.8, 0.95);
  const condNorm = (powerMode === 'esit_guc' ? 60 : components.condition) / 100;
  const weightNorm = (powerMode === 'esit_guc' ? 60 : components.weight) / 100;
  const gateNorm = (powerMode === 'esit_guc' ? 60 : components.gate) / 100;
  const heavyPenalty = powerMode === 'esit_guc' ? 0 : (isHeavy ? Math.max(0, weightDeltaKg) * 0.008 : 0);
  const condMult = powerMode === 'esit_guc' ? 1.0 : getConditionStaminaMultiplier(conditionStatus);

  return {
    // Realistic class/form spread so stronger horses maintain an authentic racing edge
    maxSpeed: Number((19.55 + norm * 1.18).toFixed(3)),
    acceleration: Number(clamp(0.91 + weightNorm * 0.16 + gateNorm * 0.08 - heavyPenalty, 0.82, 1.18).toFixed(3)),
    stamina: Math.round(clamp((60 + condNorm * 28 + norm * 10 - (isHeavy ? Math.max(0, weightDeltaKg) * 0.7 : 0)) * condMult, 48, 99)),
    sprintBoost: Number((1.048 + (components.form / 100) * 0.044).toFixed(3)),
    cornering: Number((0.91 + (components.surface / 100) * 0.09).toFixed(3)),
    gateReflex: Number(clamp(0.25 - gateNorm * 0.17, 0.04, 0.30).toFixed(3)),
    runningStyle: style,
  };
}

export function computeGameHorsePower(
  horse: Horse,
  race: Race,
  fieldAvgHp: number,
  fieldAvgWeight: number,
  fieldJockeys: string[],
  trackCondition: string,
  weights: GamePowerWeights = DEFAULT_GAME_POWER_WEIGHTS,
  powerMode: GamePowerMode = 'puana_gore',
  runnerIndex = 0
): GamePowerProfile {
  const activeCount = Math.max(2, race.horses.filter((h) => !h.scratched).length);
  const targetSurface = detectSurfaceCategory(race.surfaceLabel || race.surface);
  const distanceMeters = race.distanceMeters || 1400;

  const formRes = computeFormComponent(horse);
  const classRes = computeClassComponent(horse, fieldAvgHp, race.type || '');
  const distRes = computeDistanceComponent(horse, distanceMeters);
  const surfRes = computeSurfaceComponent(horse, targetSurface, trackCondition);
  const weightRes = computeWeightComponent(horse, fieldAvgWeight);
  const jockeyRes = computeJockeyComponent(horse, fieldJockeys);
  const condRes = computeConditionComponent(horse);
  const gateRes = computeGateComponent(horse, distanceMeters, activeCount);

  const components: GamePowerComponents = {
    form: formRes.score,
    classHp: classRes.score,
    distance: distRes.score,
    surface: surfRes.score,
    weight: weightRes.score,
    jockey: jockeyRes.score,
    condition: condRes.score,
    gate: gateRes.score,
  };

  const evidenceFlags: Array<{ key: keyof GamePowerWeights; score: number; ev: number }> = [
    { key: 'form', score: components.form, ev: formRes.evidence },
    { key: 'classHp', score: components.classHp, ev: classRes.evidence },
    { key: 'distance', score: components.distance, ev: distRes.evidence },
    { key: 'surface', score: components.surface, ev: surfRes.evidence },
    { key: 'weight', score: components.weight, ev: weightRes.evidence },
    { key: 'jockey', score: components.jockey, ev: jockeyRes.evidence },
    { key: 'condition', score: components.condition, ev: condRes.evidence },
    { key: 'gate', score: components.gate, ev: gateRes.evidence },
  ];

  // Missing factor handling: exclude factors with evidence < 0.22 and rescale remaining active weights proportionally to 100
  const activeFactors = evidenceFlags.filter((f) => f.ev >= 0.22 && weights[f.key] > 0);
  const evaluatedFactorsCount = activeFactors.length;
  const confidenceFactorText = `${evaluatedFactorsCount}/8 faktörle hesaplandı`;

  let weightedRaw = 50;
  if (activeFactors.length > 0) {
    const activeWeightSum = activeFactors.reduce((acc, f) => acc + weights[f.key], 0);
    if (activeWeightSum > 0) {
      weightedRaw = activeFactors.reduce(
        (acc, f) => acc + f.score * ((weights[f.key] / activeWeightSum) * 100),
        0
      ) / 100;
    }
  } else {
    const wSum = Math.max(
      1,
      weights.form +
        weights.classHp +
        weights.distance +
        weights.surface +
        weights.weight +
        weights.jockey +
        weights.condition +
        weights.gate
    );
    weightedRaw =
      (components.form * weights.form +
        components.classHp * weights.classHp +
        components.distance * weights.distance +
        components.surface * weights.surface +
        components.weight * weights.weight +
        components.jockey * weights.jockey +
        components.condition * weights.condition +
        components.gate * weights.gate) /
      wSum;
  }

  const avgEvidence =
    (formRes.evidence * 2.2 +
      classRes.evidence * 1.3 +
      distRes.evidence * 1.1 +
      surfRes.evidence * 1.1 +
      weightRes.evidence * 0.9 +
      jockeyRes.evidence * 0.8 +
      condRes.evidence * 1.0 +
      gateRes.evidence * 0.6) /
    9.0;

  // Data confidence pulls uncertain runners gently toward neutral 50
  const shrinkage = clamp(0.45 + avgEvidence * 0.55, 0.45, 1.0);
  const shrunkRaw = 50 + (weightedRaw - 50) * shrinkage;
  const clampedScore = Math.round(clamp(shrunkRaw, 18, 95));

  const confidenceDots = clamp(Math.round(avgEvidence * 5), 1, 5);
  const confidenceLabel = confidenceDots >= 4 ? 'Yüksek' : confidenceDots >= 3 ? 'Orta' : 'Düşük';
  const missingDataBadge = evaluatedFactorsCount <= 4 || confidenceDots <= 2;

  const effectiveWeightKg = Number(
    Math.max(46, (horse.weight || 56) - (horse.apprenticeAllowance || 0) + (horse.extraWeight || 0)).toFixed(1)
  );
  const weightDeltaKg = Number((effectiveWeightKg - (fieldAvgWeight || 56)).toFixed(1));
  const heavyFlag = isHeavyTrack(trackCondition);

  const totalScore = powerMode === 'esit_guc' ? 60 : clampedScore;
  const style = inferRunningStyle(horse, formRes.positions);
  const conditionStatus = inferConditionStatus(horse, components.condition, components.form);
  const traits = buildTraitsFromPower(totalScore, components, style, powerMode, weightDeltaKg, heavyFlag, conditionStatus);

  // Build concise Turkish explanation ("Bu puana neden?")
  const pairs: Array<{ label: string; val: number }> = [
    { label: 'Form', val: components.form },
    { label: 'Sınıf/HP', val: components.classHp },
    { label: 'Mesafe', val: components.distance },
    { label: 'Pist', val: components.surface },
    { label: 'Kilo', val: components.weight },
    { label: 'Jokey', val: components.jockey },
    { label: 'Kondisyon', val: components.condition },
  ];
  const sortedTop = [...pairs].sort((a, b) => b.val - a.val);
  const strongest = sortedTop.slice(0, 2);
  const weakest = sortedTop[sortedTop.length - 1];

  const highlights: string[] = [];
  if (components.form >= 68) highlights.push(`Son yarış formu güçlü (${components.form})`);
  if (components.surface >= 68) highlights.push(`${targetSurface} pist uyumu yüksek`);
  if (components.weight >= 65) highlights.push(`Kilo avantajı (+${Math.max(0, Math.round(fieldAvgWeight - effectiveWeightKg))}kg)`);
  if (components.condition >= 70) highlights.push('Dinlenme / idman kondisyonu ideal');
  if (missingDataBadge) highlights.push(`${confidenceFactorText} (oyun tahmini)`);
  if (highlights.length === 0) highlights.push(`Dengeli ${style.toLowerCase()} koşu profili`);

  const explanation =
    powerMode === 'esit_guc'
      ? `Eşit Güç Modu aktif: tüm safkanlar 60 puan ile eşit başlar (${style} stil).`
      : `En güçlü yönleri ${strongest[0].label} (${strongest[0].val}) ve ${strongest[1].label} (${strongest[1].val}); zayıf kalan alan ${weakest.label} (${weakest.val}). ${confidenceFactorText} · Durum: ${conditionStatus}.`;

  // Owner/Stablemate consistent jockey silks in 3D when unique owner is listed in TJK program
  const ownerNorm = (horse.owner || '').trim().toLocaleUpperCase('tr-TR');
  const useOwnerHash = ownerNorm.length >= 3 && ownerNorm !== 'E. EKÜRİ';
  const ownerHash = useOwnerHash
    ? ownerNorm.split('').reduce((acc, ch, i) => (acc * 31 + ch.charCodeAt(0) * (i + 1)) >>> 0, 7)
    : runnerIndex;
  const silkIdx = (useOwnerHash ? ownerHash : runnerIndex) % GAME_SILK_PALETTE.length;
  const [silkPrimary, silkSecondary] = GAME_SILK_PALETTE[silkIdx];
  const hash = (horse.id || horse.startNumber || String(runnerIndex))
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  return {
    horseId: horse.id,
    startNumber: horse.startNumber,
    totalScore,
    rawScore: clampedScore,
    confidenceDots,
    confidenceLabel,
    missingDataBadge,
    evaluatedFactorsCount,
    confidenceFactorText,
    conditionStatus,
    estimatedLabel: missingDataBadge ? 'Oyun tahmini' : undefined,
    components,
    explanation,
    highlights,
    traits,
    formPositions: formRes.positions,
    coatHex: resolveCoatHex(horse.coatColor, hash),
    silkPrimary,
    silkSecondary,
    silkPattern: (useOwnerHash ? ownerHash : runnerIndex) % 8,
    effectiveWeightKg,
    weightDeltaKg,
    breedType: horse.breed || race.breed,
  };
}

export function buildGameRaceSnapshot(
  hippodrome: Hippodrome,
  race: Race,
  weights: GamePowerWeights = DEFAULT_GAME_POWER_WEIGHTS,
  powerMode: GamePowerMode = 'puana_gore',
  sourceLabel = 'TJK Canlı Bülten'
): GameRaceSnapshot {
  const activeRunners = race.horses.filter((h) => !h.scratched);
  const runnersList = activeRunners.length > 0 ? activeRunners : race.horses;

  const hpVals = runnersList.map((h) => h.handicap).filter((v) => v > 0);
  const fieldAvgHp = hpVals.length > 0 ? hpVals.reduce((a, b) => a + b, 0) / hpVals.length : 0;

  const wtVals = runnersList.map((h) => Math.max(46, (h.weight || 56) - (h.apprenticeAllowance || 0)));
  const fieldAvgWeight = wtVals.length > 0 ? wtVals.reduce((a, b) => a + b, 0) / wtVals.length : 56;
  const fieldJockeys = runnersList.map((h) => h.jockey).filter(Boolean);

  const trackCondition = inferTrackConditionLabel(race, hippodrome.weather);
  const surfaceType = detectSurfaceCategory(race.surfaceLabel || race.surface);

  // Preserve original gate/program sequence and build profiles
  const entries: GameRunnerEntry[] = runnersList
    .slice()
    .sort((a, b) => (a.startGate || Number(a.startNumber) || 99) - (b.startGate || Number(b.startNumber) || 99))
    .map((horse, idx) => ({
      horse,
      power: computeGameHorsePower(
        horse,
        race,
        fieldAvgHp,
        fieldAvgWeight,
        fieldJockeys,
        trackCondition,
        weights,
        powerMode,
        idx
      ),
      sourceRace: race,
    }));

  const isHeavy = isHeavyTrack(trackCondition);
  // Softly normalize spread so extreme gaps are capped (everyone has a realistic race)
  if (powerMode !== 'esit_guc' && entries.length > 1) {
    const scores = entries.map((e) => e.power.totalScore);
    const minS = Math.min(...scores);
    const maxS = Math.max(...scores);
    if (maxS - minS > 48) {
      const meanS = scores.reduce((a, b) => a + b, 0) / scores.length;
      const scale = 44 / (maxS - minS);
      entries.forEach((e) => {
        const capped = Math.round(clamp(meanS + (e.power.totalScore - meanS) * scale, 22, 92));
        e.power.totalScore = capped;
          e.power.traits = buildTraitsFromPower(
          capped,
          e.power.components,
          e.power.traits.runningStyle,
          powerMode,
          e.power.weightDeltaKg || 0,
          isHeavy,
          e.power.conditionStatus || 'İyi'
        );
      });
    }
  }

  // Softmax "Oyun tahmini" odds (p = softmax(power / 11), ganyan = max(1.10, 0.82 / p))
  if (entries.length > 0) {
    const temp = 11;
    const maxScore = Math.max(...entries.map((e) => e.power.totalScore));
    const exps = entries.map((e) => Math.exp((e.power.totalScore - maxScore) / temp));
    const expSum = Math.max(0.0001, exps.reduce((a, b) => a + b, 0));
    entries.forEach((e, idx) => {
      const p = exps[idx] / expSum;
      e.power.estimatedOdds = Number(Math.max(1.1, 0.82 / Math.max(0.015, p)).toFixed(2));
    });
  }

  return {
    raceKey: `${hippodrome.date}_${hippodrome.key}_${race.number}`,
    dateStr: hippodrome.date,
    hippodromeName: hippodrome.name,
    city: hippodrome.city || hippodrome.name,
    raceNumber: race.number,
    raceTime: race.time,
    distanceMeters: race.distanceMeters || 1400,
    surfaceLabel: race.surfaceLabel || race.surface || 'Kum',
    surfaceType,
    trackCondition,
    raceType: race.type || 'Koşu',
    breed: race.breed,
    weather: hippodrome.weather,
    prizes: race.prizes || [],
    runners: entries,
    sourceLabel,
    fetchedAtIso: new Date().toISOString(),
  };
}

export function getVarianceMultiplier(mode: GameVarianceMode): number {
  switch (mode) {
    case 'gercekci':
      return 0.55;
    case 'surprizli':
      return 1.45;
    case 'dengeli':
    default:
      return 1.0;
  }
}

const TAKI_SET = new Set(['KG', 'DB', 'SK', 'SKG', 'K', 'GKR', '(K)']);

/**
 * EK C: Parses pasted TJK PDF/text program into structured Hippodrome[] array.
 */
export function parseTjkTextProgram(rawText: string, hippodromeNameInput = 'TJK Bülten'): Hippodrome[] {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const ROW = /^(\d{1,2})\((\d{1,2})\)\s+(.+?)\s+(\d)y\s+(\d{2}(?:[.,]\d)?)\s+(.+)$/;
  const KOSU = /^(\d+)\.\s*Koşu/i;
  const COND = /(\d{3,4})m\.?\s*(Çim|Kum|Sentetik)/i;
  const EKURI = /\[(.+?)\],?\s*ekuridir/i;
  const EID = /E\.İ\.D:\s*(\d\.\d{2}\.\d{2})/i;

  const races: Race[] = [];
  let curRace: Race | null = null;
  let detectedHippo = hippodromeNameInput;

  const hippoMatch = lines.slice(0, 6).join(' ').match(/(İstanbul|Ankara|İzmir|Adana|Bursa|Kocaeli|Diyarbakır|Elazığ|Şanlıurfa|Antalya)/i);
  if (hippoMatch) {
    detectedHippo = `${hippoMatch[1]} Hipodromu`;
  }

  for (const line of lines) {
    const kMatch = line.match(KOSU);
    if (kMatch) {
      if (curRace && curRace.horses.length > 0) races.push(curRace);
      const rNum = Number(kMatch[1]);
      const condM = line.match(COND);
      const timeM = line.match(/\b(\d{2}:\d{2})\b/);
      const isArab = /arap/i.test(line);
      const eidOnHeader = line.match(EID);
      curRace = {
        number: rNum,
        code: `TXT_${rNum}`,
        time: timeM ? timeM[1] : `${13 + Math.min(8, rNum)}:30`,
        distance: condM ? condM[1] : '1400',
        distanceMeters: condM ? Number(condM[1]) : 1400,
        type: line.slice(0, 48),
        groupInfo: isArab ? 'Arap' : 'İngiliz',
        breed: isArab ? 'Arap' : 'İngiliz',
        surface: condM ? condM[2] : 'Kum',
        surfaceLabel: condM ? condM[2] : 'Kum',
        bestTime: eidOnHeader ? eidOnHeader[1] : '',
        bestTimeDesc: eidOnHeader ? 'E.İ.D' : '',
        prizes: [],
        agfOdds: {},
        horses: [],
      };
      continue;
    }

    if (!curRace) {
      curRace = {
        number: 1,
        code: 'TXT_1',
        time: '15:00',
        distance: '1400',
        distanceMeters: 1400,
        type: 'Metin Bülten Koşusu',
        groupInfo: 'İngiliz',
        breed: 'İngiliz',
        surface: 'Kum',
        surfaceLabel: 'Kum',
        bestTime: '',
        bestTimeDesc: '',
        prizes: [],
        agfOdds: {},
        horses: [],
      };
    }

    const cMatch = line.match(COND);
    if (cMatch && !line.match(ROW)) {
      curRace.distance = cMatch[1];
      curRace.distanceMeters = Number(cMatch[1]);
      curRace.surface = cMatch[2];
      curRace.surfaceLabel = cMatch[2];
      if (/arap/i.test(line)) curRace.breed = 'Arap';
    }
    const eidM = line.match(EID);
    if (eidM) {
      curRace.bestTime = eidM[1];
      curRace.bestTimeDesc = 'E.İ.D';
    }

    const ekuriM = line.match(EKURI);
    if (ekuriM && curRace.horses.length > 0) {
      const ekNumbers: string[] = ekuriM[1].match(/\d+/g) ?? [];
      const ekGroupLabel = `Eküri ${ekNumbers.join('-')}`;
      curRace.horses.forEach((h) => {
        if (ekNumbers.includes(h.startNumber)) {
          h.stablemate = ekGroupLabel;
          h.owner = ekGroupLabel;
        }
      });
    }

    const rMatch = line.match(ROW);
    if (rMatch) {
      const no = rMatch[1];
      const gate = Number(rMatch[2]) || Number(no) || 1;
      const nameParts = rMatch[3].trim().split(/\s+/);
      const takis: string[] = [];
      while (nameParts.length > 1 && TAKI_SET.has(nameParts[nameParts.length - 1].toUpperCase())) {
        takis.unshift(nameParts.pop()!.toUpperCase());
      }
      const horseName = nameParts.join(' ');
      const age = `${rMatch[4]}y`;
      const weight = parseFloat(rMatch[5].replace(',', '.')) || 56;
      const tailTokens = rMatch[6].trim().split(/\s+/);
      const lastToken = tailTokens[tailTokens.length - 1] || '';
      const lastSix = /^[0-9-]{2,8}$/.test(lastToken) ? lastToken : '';
      const numTail: number[] = [];
      for (let i = tailTokens.length - (lastSix ? 2 : 1); i >= 0 && numTail.length < 3; i--) {
        if (/^\d{1,3}$/.test(tailTokens[i])) numTail.unshift(Number(tailTokens[i]));
        else break;
      }
      const handicap = numTail[0] || 0;
      const kgs = numTail[1] || 21;
      const jockeyTokens = tailTokens.slice(0, Math.max(1, tailTokens.length - (lastSix ? 1 : 0) - numTail.length));
      const jockey = jockeyTokens.slice(0, 2).join(' ') || 'Jokey';
      const coatList: Horse['coatColor'][] = ['doru', 'al', 'kır', 'yağız', 'yağız-doru'];
      const nameHash = horseName.split('').reduce((a, c) => a + c.charCodeAt(0), 0);

      curRace.horses.push({
        id: `txt_${curRace.number}_${no}_${nameHash}`,
        name: horseName,
        jockey,
        origin: 'Metin Programı',
        father: '',
        mother: '',
        broodmareSire: '',
        breed: curRace.breed || 'İngiliz',
        weight,
        extraWeight: 0,
        apprenticeAllowance: 0,
        startNumber: no,
        startGate: gate,
        age,
        coatColor: coatList[nameHash % coatList.length],
        sex: 'Erkek',
        equipment: takis.join(' '),
        lastSix,
        lastSixClean: lastSix.replace(/[^0-9]/g, ''),
        son20: 0,
        agfPercentage: 0,
        agf2Percentage: 0,
        agfRank: 0,
        ganyan: 0,
        handicap,
        daysSinceLastRace: kgs,
        scratched: false,
        stablemate: false,
        predictionScore: 55,
      });
    }
  }

  if (curRace && curRace.horses.length > 0) races.push(curRace);
  if (races.length === 0) return [];

  return [
    {
      name: `${detectedHippo} (Metin İçe Aktarma)`,
      city: detectedHippo.replace(' Hipodromu', ''),
      key: `TEXT_${Date.now()}`,
      date: new Date().toISOString().slice(0, 10).replace(/-/g, ''),
      races,
    },
  ];
}

const SYNTHETIC_HORSE_NAMES = [
  'KARTAL KANADI', 'BOZKIR FIRTINASI', 'ALTIN NAL', 'GECE ŞİMŞEĞİ', 'KIZIL ŞAFAK',
  'MARMARA PRENSİ', 'GÜMÜŞ OK', 'YILDIZ RÜZGARI', 'DEMİR YÜREK', 'TURGUT REİS',
  'SAHİL DALGASI', 'ASLAN PENÇESİ', 'KARA TAY', 'UFUK ÇİZGİSİ',
];
const SYNTHETIC_JOCKEYS = ['H. KARATAŞ', 'A. ÇELİK', 'G. KOCAKAYA', 'M. KAYA', 'V. ABİŞ', 'Ö. YILDIRIM', 'S. KAYA', 'K. TOKAÇOĞLU', 'A. SÖZEN', 'M. AKYAVUZ'];

/**
 * Generates an instant play field for Career (12-week) and Free/Quick Race & VS modes
 * cleanly labeled as KURGU / HARA so no live TJK bulletin is required.
 */
export function buildSyntheticGameRaceSnapshot(opts: {
  hippodromeCity: 'İstanbul' | 'Ankara' | 'İzmir' | 'Genel';
  surfaceLabel: 'Çim' | 'Kum' | 'Sentetik';
  distanceMeters: number;
  breed: BreedType;
  runnerCount?: number;
  seed?: number;
  titleLabel?: string;
  playerHaraHorse?: HaraHorse | null;
  customSilk?: CustomSilkConfig;
  weights?: GamePowerWeights;
  powerMode?: GamePowerMode;
}): GameRaceSnapshot {
  const seed = opts.seed ?? 202612;
  const rng = createSeededRng(seed);
  const count = clamp(opts.runnerCount ?? 8, 6, 12);
  const isNight = opts.hippodromeCity === 'İstanbul' || opts.hippodromeCity === 'İzmir';
  const hippoNameMap: Record<string, string> = {
    İstanbul: 'İstanbul Veliefendi',
    Ankara: 'Ankara 75. Yıl',
    İzmir: 'İzmir Şirinyer',
    Genel: 'Anadolu Arena Hipodromu',
  };

  const coats: Horse['coatColor'][] = ['doru', 'al', 'kır', 'yağız', 'yağız-doru'];
  const horses: Horse[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < count; i++) {
    const isPlayerHara = i === 0 && opts.playerHaraHorse;
    let name = isPlayerHara ? opts.playerHaraHorse!.name : SYNTHETIC_HORSE_NAMES[(i * 3 + Math.floor(rng() * 5)) % SYNTHETIC_HORSE_NAMES.length];
    if (!isPlayerHara && usedNames.has(name)) name = `${name} II`;
    usedNames.add(name);

    const baseStat = isPlayerHara
      ? Math.round((opts.playerHaraHorse!.speedStat + opts.playerHaraHorse!.staminaStat + opts.playerHaraHorse!.accelStat) / 3)
      : Math.round(55 + rng() * 32);

    const formDigits = Array.from({ length: 6 }, () => {
      const r = Math.max(1, Math.min(8, Math.round(5 - (baseStat - 60) / 14 + (rng() - 0.5) * 4)));
      return String(r);
    }).join('');

    horses.push({
      id: isPlayerHara ? opts.playerHaraHorse!.id : `kurgu_${seed}_${i + 1}`,
      name,
      jockey: isPlayerHara ? 'SEN (JOKEY)' : SYNTHETIC_JOCKEYS[(i + Math.floor(rng() * 4)) % SYNTHETIC_JOCKEYS.length],
      origin: isPlayerHara ? 'Kendi Haran (HARA)' : 'Kurgu Müsabaka (KURGU)',
      father: 'Kurgu Aygır',
      mother: 'Kurgu Kısrak',
      broodmareSire: '',
      breed: opts.breed,
      weight: Number((54 + Math.round(rng() * 6)).toFixed(1)),
      extraWeight: 0,
      apprenticeAllowance: 0,
      startNumber: String(i + 1),
      startGate: i + 1,
      age: `${3 + (i % 3)}y`,
      coatColor: isPlayerHara ? opts.playerHaraHorse!.coatColor : coats[(i + Math.floor(rng() * 3)) % coats.length],
      sex: 'Erkek',
      equipment: i % 3 === 0 ? 'KG DB' : i % 3 === 1 ? 'SKG' : '',
      lastSix: formDigits,
      lastSixClean: formDigits,
      son20: baseStat,
      agfPercentage: 0,
      agf2Percentage: 0,
      agfRank: 0,
      ganyan: 0,
      handicap: baseStat,
      daysSinceLastRace: isPlayerHara ? (opts.playerHaraHorse!.conditionPct >= 80 ? 21 : 8) : 14 + Math.floor(rng() * 22),
      scratched: false,
      stablemate: false,
      predictionScore: baseStat,
    });
  }

  const race: Race = {
    number: 1,
    code: `SYN_${seed}`,
    time: isNight ? '20:30' : '15:30',
    distance: String(opts.distanceMeters),
    distanceMeters: opts.distanceMeters,
    type: opts.titleLabel || `Serbest Yarış · ${opts.breed}`,
    groupInfo: opts.breed,
    breed: opts.breed,
    surface: opts.surfaceLabel,
    surfaceLabel: opts.surfaceLabel,
    bestTime: '',
    bestTimeDesc: '',
    prizes: ['250.000 PTS', '100.000 PTS', '50.000 PTS'],
    agfOdds: {},
    horses,
  };

  const hippo: Hippodrome = {
    name: hippoNameMap[opts.hippodromeCity] || hippoNameMap.Genel,
    city: opts.hippodromeCity,
    key: `SYN_${opts.hippodromeCity}`,
    date: new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    weather: {
      text: isNight ? 'Açık Gece' : 'Parçalı Bulutlu',
      temperature: isNight ? 16 : 21,
      humidity: 55,
      isNight,
      turfCondition: 'Normal',
      dirtCondition: 'Normal',
      turfWeight: 3.3,
      dirtWeight: 0,
    },
    races: [race],
  };

  const snap = buildGameRaceSnapshot(
    hippo,
    race,
    opts.weights ?? DEFAULT_GAME_POWER_WEIGHTS,
    opts.powerMode ?? 'puana_gore',
    opts.playerHaraHorse ? 'HARA / KARİYER' : 'KURGU YARIŞ'
  );

  // Apply player's custom silk to their Hara horse!
  if (opts.playerHaraHorse && opts.customSilk) {
    const pRunner = snap.runners.find((r) => r.horse.id === opts.playerHaraHorse!.id);
    if (pRunner) {
      pRunner.power.silkPrimary = opts.customSilk.primaryColor;
      pRunner.power.silkSecondary = opts.customSilk.secondaryColor;
      pRunner.power.silkPattern = opts.customSilk.pattern % 8;
    }
  }
  return snap;
}
