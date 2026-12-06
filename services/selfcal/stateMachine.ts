/**
 * selfcal/stateMachine.ts — Lifecycle state machine, cold-start readiness gates,
 * version ledger, canary reproducibility verification, and local persistence.
 * States: OBSERVE -> CANDIDATE -> SHADOW -> PROMOTED -> ROLLED_BACK / REJECTED
 */

import {
  CalibrationControlMode,
  SelfCalLifecycleState,
  SelfCalReadinessGroup,
} from '../../types';
import { computeStableHash } from '../providerContract';
import { PageHinkley } from './audit';
import { ParamStore, createDefaultParamStore } from './registry';

export interface ReadinessSpec {
  group: string;
  label: string;
  requiredRaces: number;
  n0: number;
}

export const COLD_START_READINESS_SPECS: ReadinessSpec[] = [
  { group: 'calib', label: 'Olasılık & Sıcaklık (L4)', requiredRaces: 120, n0: 45 },
  { group: 'market', label: 'AGF Karşılaştırma & Sürpriz (L6)', requiredRaces: 200, n0: 60 },
  { group: 'legacy', label: 'Kriter Ağırlıkları (Önsel)', requiredRaces: 300, n0: 80 },
  { group: 'ensemble', label: 'Topluluk & Kalite Havuzlama (L3)', requiredRaces: 600, n0: 120 },
  { group: 'sim', label: 'Monte Carlo Sıra Dağılımı (L5)', requiredRaces: 800, n0: 150 },
  { group: 'clogit', label: 'Koşullu Logit β (L2)', requiredRaces: 1200, n0: 200 },
  { group: 'rating', label: 'Çevrim-içi PL Rating (L2)', requiredRaces: 1500, n0: 250 },
];

export function evaluateColdStartReadiness(effectiveRaceCount: number): {
  overallReady: boolean;
  groups: SelfCalReadinessGroup[];
} {
  const groups: SelfCalReadinessGroup[] = COLD_START_READINESS_SPECS.map((sp) => ({
    group: sp.group,
    label: sp.label,
    requiredRaces: sp.requiredRaces,
    currentRaces: effectiveRaceCount,
    poolingWeight: Number((effectiveRaceCount / (effectiveRaceCount + sp.n0)).toFixed(2)),
    ready: effectiveRaceCount >= sp.requiredRaces,
  }));
  // Core calibration readiness requires at least the L7 promotion gate (300 races) or L4/market gates
  const overallReady = effectiveRaceCount >= 300;
  return { overallReady, groups };
}

export interface SelfCalGateInputs {
  valRaceCount: number;
  minRacesRequired: number;
  bootstrapUpperCI: number; // < 0 means statistically improved
  eceDelta: number; // afterECE - beforeECE
  eceTol: number;
  placeboLeakDetected: boolean;
  timeShiftLeakDetected: boolean;
  canaryPassed: boolean;
  hasMajorSegmentDegradation: boolean;
  paramsWithinBoundsAndTrust: boolean;
  parsimonyApplied: boolean;
  shadowCount: number;
  shadowRequired: number;
  shadowNotWorseThanChampion: boolean;
  postPromoPageHinkleyAlarm: boolean;
}

export interface SelfCalTransitionResult {
  nextState: SelfCalLifecycleState;
  reason: string;
  shadowCount: number;
  shouldApplyCandidate: boolean;
  shouldRollback: boolean;
}

export function evaluateLifecycleTransition(
  currentState: SelfCalLifecycleState,
  controlMode: CalibrationControlMode,
  gates: SelfCalGateInputs
): SelfCalTransitionResult {
  if (controlMode === 'locked') {
    return {
      nextState: currentState,
      reason: 'Kalibrasyon modu "Kilitli" — mevcut parametreler korunuyor.',
      shadowCount: gates.shadowCount,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  // Post-promotion continuous monitoring: Page-Hinkley alarm triggers automatic rollback
  if (currentState === 'PROMOTED' && gates.postPromoPageHinkleyAlarm) {
    return {
      nextState: 'ROLLED_BACK',
      reason: 'Yayım sonrası Page–Hinkley dağılım kayması alarmı: önceki sürüme otomatik geri alındı.',
      shadowCount: 0,
      shouldApplyCandidate: false,
      shouldRollback: true,
    };
  }

  // Anti-leakage / integrity hard blocks (Constitution Rule #7)
  if (gates.placeboLeakDetected || gates.timeShiftLeakDetected || !gates.canaryPassed) {
    return {
      nextState: 'REJECTED',
      reason: gates.placeboLeakDetected
        ? 'Placebo sızıntı testi pozitif — aday reddedildi ve yayım durduruldu.'
        : gates.timeShiftLeakDetected
          ? 'Zaman-kaydırma testi sızıntı gösterdi — aday reddedildi.'
          : 'Kanarya tekrarlanabilirlik testi başarısız — aday reddedildi.',
      shadowCount: 0,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  // Candidate gates (all 7 required)
  const candidatePass =
    gates.valRaceCount >= gates.minRacesRequired &&
    gates.bootstrapUpperCI < 0 &&
    !gates.hasMajorSegmentDegradation &&
    gates.eceDelta <= gates.eceTol &&
    gates.paramsWithinBoundsAndTrust &&
    gates.parsimonyApplied;

  if (!candidatePass) {
    const failedReasons: string[] = [];
    if (gates.valRaceCount < gates.minRacesRequired) {
      failedReasons.push(`örneklem ${gates.valRaceCount}/${gates.minRacesRequired}`);
    }
    if (gates.bootstrapUpperCI >= 0) {
      failedReasons.push('Bonferroni CI 0 üstünde');
    }
    if (gates.hasMajorSegmentDegradation) {
      failedReasons.push('büyük segmentte log-loss kötüleşmesi');
    }
    if (gates.eceDelta > gates.eceTol) {
      failedReasons.push('ECE toleransı aşıldı');
    }
    return {
      nextState: gates.valRaceCount < gates.minRacesRequired ? 'OBSERVE' : 'REJECTED',
      reason:
        gates.valRaceCount < gates.minRacesRequired
          ? `Soğuk başlangıç / izleme modu (${failedReasons.join(', ')}).`
          : `Aday kapıları geçilmedi (${failedReasons.join(', ')}) — önsel/mevcut korundu.`,
      shadowCount: 0,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  // Candidate passed -> enter SHADOW unless shadow window already completed
  if (controlMode === 'suggest_only') {
    return {
      nextState: 'CANDIDATE',
      reason: 'Yalnız öner modu: aday doğrulamayı geçti, uygulama için onay bekliyor.',
      shadowCount: gates.shadowCount,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  const nextShadowCount = gates.shadowCount + gates.valRaceCount;
  const shadowPassed =
    nextShadowCount >= gates.shadowRequired && gates.shadowNotWorseThanChampion;

  if (!shadowPassed) {
    return {
      nextState: 'SHADOW',
      reason: `Aday kapıları geçildi; gölge doğrulama penceresi (${nextShadowCount}/${gates.shadowRequired} koşu).`,
      shadowCount: nextShadowCount,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  if (controlMode === 'approved') {
    return {
      nextState: 'SHADOW',
      reason: 'Onaylı mod: tüm aday ve gölge kapıları geçildi; kullanıcı onayı ile terfiye hazır.',
      shadowCount: nextShadowCount,
      shouldApplyCandidate: false,
      shouldRollback: false,
    };
  }

  return {
    nextState: 'PROMOTED',
    reason: 'Tüm aday, anti-sızıntı ve gölge kapıları geçildi — yeni şampiyon olarak terfi ettirildi.',
    shadowCount: nextShadowCount,
    shouldApplyCandidate: true,
    shouldRollback: false,
  };
}

/**
 * Deterministic canary check: same ParamStore + fixed seed must always yield identical hash.
 */
export function runCanaryDeterminismCheck(store: ParamStore): {
  passed: boolean;
  canaryHash: string;
} {
  const hash1 = computeStableHash({ v: store.toJSON(), seed: 202601 });
  const cloned = store.clone();
  const hash2 = computeStableHash({ v: cloned.toJSON(), seed: 202601 });
  return {
    passed: hash1 === hash2 && hash1.length > 0,
    canaryHash: hash1,
  };
}

/**
 * Monitor a post-promotion stream of per-race losses with standardized Page-Hinkley
 * and return whether automatic rollback should trigger.
 */
export function detectPostPromotionRollback(
  refValidationLosses: number[],
  liveStreamLosses: number[],
  k = 0.5,
  h = 20
): { triggered: boolean; alarmIndex: number | null; maxStat: number } {
  if (refValidationLosses.length < 5 || liveStreamLosses.length === 0) {
    return { triggered: false, alarmIndex: null, maxStat: 0 };
  }
  const ph = new PageHinkley(refValidationLosses, k, h);
  for (let i = 0; i < liveStreamLosses.length; i++) {
    if (ph.add(liveStreamLosses[i])) {
      return { triggered: true, alarmIndex: i, maxStat: ph.getMaxStat() };
    }
  }
  return { triggered: false, alarmIndex: null, maxStat: ph.getMaxStat() };
}

// --- LOCAL VERSION LEDGER & LOCKBOX PERSISTENCE ---

export interface SelfCalPersistedState {
  state: SelfCalLifecycleState;
  controlMode: CalibrationControlMode;
  shadowCount: number;
  nTrials: number;
  activeHash: string;
  activeParams: Record<string, number>;
  previousPromotedParams: Record<string, number> | null;
  lockboxLastOpenedAt: number | null;
  updatedAtMs: number;
}

const SELFCAL_STORAGE_KEY = 'tjk_selfcal_state_v1';

export function loadSelfCalPersistedState(): SelfCalPersistedState {
  const defStore = createDefaultParamStore();
  const fallback: SelfCalPersistedState = {
    state: 'OBSERVE',
    controlMode: 'approved',
    shadowCount: 0,
    nTrials: 0,
    activeHash: computeStableHash(defStore.toJSON()),
    activeParams: defStore.toJSON(),
    previousPromotedParams: null,
    lockboxLastOpenedAt: null,
    updatedAtMs: Date.now(),
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(SELFCAL_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SelfCalPersistedState>;
    return {
      ...fallback,
      ...parsed,
      activeParams: parsed.activeParams || fallback.activeParams,
    };
  } catch {
    return fallback;
  }
}

export function saveSelfCalPersistedState(state: SelfCalPersistedState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SELFCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}
