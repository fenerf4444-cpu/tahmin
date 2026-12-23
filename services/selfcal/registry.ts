/**
 * selfcal/registry.ts — Central Parameter Registry (Constitution Rule #1 & #14).
 * Every scoring weight, threshold, temperature, multiplier, readiness gate, and market parameter
 * lives here as a ParamSpec (prior, priorSd, lo, hi, step, group, neutral, frozen).
 */

import { AlgorithmSettings, DEFAULT_ALGORITHM_SETTINGS } from '../../types';

export interface ParamSpec {
  key: string;
  group: string;
  prior: number;
  priorSd: number;
  lo: number;
  hi: number;
  step: number;
  neutral?: number;
  frozen?: boolean;
  structural?: boolean;
  doc?: string;
}

export interface ParamDiffEntry {
  key: string;
  from: number;
  to: number;
}

export class ParamStore {
  readonly specs: Map<string, ParamSpec>;
  private v: Map<string, number>;
  version = 0;

  constructor(specs: ParamSpec[], values?: Record<string, number>) {
    this.specs = new Map(specs.map((s) => [s.key, s]));
    this.v = new Map(
      specs.map((s) => {
        const raw = values?.[s.key];
        const initVal = typeof raw === 'number' && Number.isFinite(raw) ? raw : s.prior;
        return [s.key, Math.min(s.hi, Math.max(s.lo, initVal))];
      })
    );
  }

  get(k: string): number {
    const x = this.v.get(k);
    if (x === undefined) throw new Error(`param yok: ${k}`);
    return x;
  }

  has(k: string): boolean {
    return this.v.has(k);
  }

  set(k: string, x: number): void {
    const s = this.specs.get(k);
    if (!s) throw new Error(`param yok: ${k}`);
    if (s.frozen) return;
    const clamped = Math.min(s.hi, Math.max(s.lo, x));
    this.v.set(k, Number.isFinite(clamped) ? clamped : s.prior);
  }

  keys(opts: { free?: boolean; group?: string } = {}): string[] {
    return [...this.specs.keys()].filter((k) => {
      const s = this.specs.get(k)!;
      if (opts.free && s.frozen) return false;
      if (opts.group && s.group !== opts.group) return false;
      return true;
    });
  }

  groups(): string[] {
    return [...new Set([...this.specs.values()].map((s) => s.group))];
  }

  clone(): ParamStore {
    const c = new ParamStore([...this.specs.values()], Object.fromEntries(this.v));
    c.version = this.version;
    return c;
  }

  /**
   * Prior regularization penalty: 0.5 * sum(((theta - prior) / sd)^2) * lambda / N_eff.
   */
  penalty(lambda: number, nEff: number): number {
    let s = 0;
    for (const [k, spec] of this.specs) {
      if (spec.frozen) continue;
      const sd = Math.max(1e-6, spec.priorSd);
      s += ((this.get(k) - spec.prior) / sd) ** 2;
    }
    return (lambda * 0.5 * s) / Math.max(nEff, 1);
  }

  /**
   * Set all non-frozen parameters of a group to their `neutral` value (or `prior` if omitted).
   */
  neutralize(group: string): ParamStore {
    const c = this.clone();
    for (const s of this.specs.values()) {
      if (s.group === group && !s.frozen) {
        c.set(s.key, s.neutral ?? s.prior);
      }
    }
    return c;
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries(this.v);
  }

  diff(other: ParamStore): ParamDiffEntry[] {
    return this.keys()
      .map((k) => ({ key: k, from: other.get(k), to: this.get(k) }))
      .filter((d) => Math.abs(d.from - d.to) > 1e-12);
  }
}

/**
 * Full TJK Self-Calibrating Registry covering L0..L8 layers & all legacy priors.
 */
export const DEFAULT_TJK_PARAM_SPECS: ParamSpec[] = [
  // L1 Speed & Track Variant
  { key: 'speed.sfK', group: 'speed', prior: 8, priorSd: 3.0, lo: 2, hi: 24, step: 1, neutral: 8, doc: 'Hız figürü hücre havuzlama k' },
  { key: 'speed.minPowRows', group: 'speed', prior: 30, priorSd: 10, lo: 12, hi: 80, step: 5, neutral: 30, doc: 'Asgari güç satırı' },
  { key: 'speed.sdFloor', group: 'speed', prior: 0.2, priorSd: 0.08, lo: 0.08, hi: 0.6, step: 0.05, neutral: 0.2, doc: 'Hız sapması alt tabanı (sn)' },
  { key: 'speed.variantK', group: 'speed', prior: 2, priorSd: 1.0, lo: 0.5, hi: 10, step: 0.5, neutral: 2, doc: 'Pist varyantı küçültme k' },
  { key: 'speed.galopSharpness', group: 'speed', prior: 70, priorSd: 14, lo: 0, hi: 100, step: 4, neutral: 35, doc: 'TJK idman/galop keskinliği' },
  { key: 'speed.hippoBenchWeight', group: 'speed', prior: 0.28, priorSd: 0.12, lo: 0.0, hi: 0.75, step: 0.04, neutral: 0.0, doc: 'Hipodrom+pist ortalama hız/fark/S800/Son100 katsayısı' },
  { key: 'speed.hippoBenchK', group: 'speed', prior: 6, priorSd: 2.5, lo: 2, hi: 20, step: 1, structural: true, neutral: 6, doc: 'Hipodrom+pist ortalaması küçültme k' },

  // L1/L2 Form & Conditioning
  { key: 'form.tau1', group: 'form', prior: 28, priorSd: 8, lo: 10, hi: 60, step: 2, neutral: 28, doc: 'Fitness yarı ömrü (gün)' },
  { key: 'form.tau2', group: 'form', prior: 7, priorSd: 3, lo: 2, hi: 21, step: 1, neutral: 7, doc: 'Yorgunluk yarı ömrü (gün)' },
  { key: 'form.k1', group: 'form', prior: 1.0, priorSd: 0.35, lo: 0.2, hi: 2.5, step: 0.1, neutral: 0.5, doc: 'Fitness kazanç çarpanı' },
  { key: 'form.k2', group: 'form', prior: 1.8, priorSd: 0.45, lo: 0.5, hi: 3.5, step: 0.2, neutral: 1.0, doc: 'Yorgunluk yükü çarpanı' },
  { key: 'form.workoutK', group: 'form', prior: 3, priorSd: 1.5, lo: 0.5, hi: 10, step: 0.5, neutral: 3, doc: 'Galop sayımı küçültme k' },
  { key: 'form.kosuGormeSens', group: 'form', prior: 74, priorSd: 14, lo: 0, hi: 100, step: 4, neutral: 35, doc: 'Koşu görmüşlük & dar fark hassasiyeti' },
  { key: 'form.lateBreakComp', group: 'form', prior: 0.55, priorSd: 0.18, lo: 0.0, hi: 1.0, step: 0.05, neutral: 0.0, doc: 'Geç çıkış (G.Çıkış) kayıp telafi oranı' },
  { key: 'form.closing100Weight', group: 'form', prior: 0.26, priorSd: 0.12, lo: 0.0, hi: 0.75, step: 0.04, neutral: 0.0, doc: 'Son 100 kapanış hızı ağırlığı' },
  { key: 'form.son800Weight', group: 'form', prior: 0.20, priorSd: 0.10, lo: 0.0, hi: 0.65, step: 0.04, neutral: 0.0, doc: 'Yarış geneli Son 800 tempo ağırlığı' },
  { key: 'form.postMonthStep1', group: 'form', prior: 0.18, priorSd: 0.08, lo: 0.0, hi: 0.55, step: 0.03, neutral: 0.0, doc: '1+ ay ara sonrası 2. koşu kademeli artış' },
  { key: 'form.postMonthStep2', group: 'form', prior: 0.30, priorSd: 0.12, lo: 0.0, hi: 0.75, step: 0.04, neutral: 0.0, doc: '1+ ay ara sonrası 3. koşu kademeli artış' },
  { key: 'form.postMonthStep3', group: 'form', prior: 0.40, priorSd: 0.14, lo: 0.0, hi: 0.90, step: 0.04, neutral: 0.0, doc: '1+ ay ara sonrası 4.+ koşu kademeli artış' },
  { key: 'form.postMonthWinBoost', group: 'form', prior: 0.28, priorSd: 0.12, lo: 0.0, hi: 0.85, step: 0.04, neutral: 0.0, doc: '1+ ay ara sonrası yarış kazandı ek eğitim katsayısı' },

  // L1 People (Jockey / Trainer / Pedigree)
  { key: 'people.jockeyHalfLife', group: 'people', prior: 180, priorSd: 60, lo: 45, hi: 365, step: 15, neutral: 180, doc: 'Jokey formu yarı ömrü (gün)' },
  { key: 'people.jockeyK', group: 'people', prior: 25, priorSd: 8, lo: 5, hi: 60, step: 5, neutral: 25, doc: 'Jokey Bayesian havuzlama k' },
  { key: 'people.trainerK', group: 'people', prior: 25, priorSd: 8, lo: 5, hi: 60, step: 5, neutral: 25, doc: 'Antrenör Bayesian havuzlama k' },
  { key: 'people.conditionFitSens', group: 'people', prior: 74, priorSd: 14, lo: 0, hi: 100, step: 4, neutral: 35, doc: 'Şart, kilo, pist ve jokey uyumu' },

  // L2 Online Plackett-Luce Rating
  { key: 'rating.lr', group: 'rating', prior: 0.5, priorSd: 0.18, lo: 0.1, hi: 1.2, step: 0.05, neutral: 0.3, doc: 'PL çevrim-içi öğrenme hızı' },
  { key: 'rating.sigma0', group: 'rating', prior: 1.0, priorSd: 0.25, lo: 0.4, hi: 2.0, step: 0.1, neutral: 1.0, doc: 'Başlangıç belirsizlik σ0' },
  { key: 'rating.sigmaMin', group: 'rating', prior: 0.25, priorSd: 0.1, lo: 0.1, hi: 0.8, step: 0.05, neutral: 0.35, doc: 'Asgari belirsizlik σmin' },
  { key: 'rating.qPerDay', group: 'rating', prior: 0.0008, priorSd: 0.0004, lo: 0.0001, hi: 0.005, step: 0.0002, neutral: 0.0008, doc: 'Günlük belirsizlik yayılımı q' },
  { key: 'rating.kappa', group: 'rating', prior: 0.6, priorSd: 0.2, lo: 0.1, hi: 1.5, step: 0.1, neutral: 0.5, doc: 'Çoklu-finish ağırlık sönümü κ' },
  { key: 'rating.topStages', group: 'rating', prior: 4, priorSd: 1, lo: 1, hi: 6, step: 1, structural: true, neutral: 3, doc: 'PL sıralama basamağı sayısı' },

  // L1/L2 Pace
  { key: 'pace.bw', group: 'pace', prior: 0.12, priorSd: 0.04, lo: 0.04, hi: 0.3, step: 0.02, neutral: 0.12, doc: 'Tempo çekirdek bant genişliği' },
  { key: 'pace.kUnknown', group: 'pace', prior: 2, priorSd: 1.0, lo: 0.5, hi: 6, step: 0.5, neutral: 2, doc: 'Bilinmeyen koşu stili küçültmesi' },
  { key: 'pace.pMid', group: 'pace', prior: 0.22, priorSd: 0.06, lo: 0.1, hi: 0.4, step: 0.02, neutral: 0.22, doc: 'Orta tempo eşiği' },
  { key: 'pace.pScale', group: 'pace', prior: 0.08, priorSd: 0.03, lo: 0.03, hi: 0.2, step: 0.01, neutral: 0.08, doc: 'Tempo baskısı ölçeği' },
  { key: 'pace.slope', group: 'pace', prior: 1.6, priorSd: 0.4, lo: 0.5, hi: 3.0, step: 0.1, neutral: 1.0, doc: 'Tempo avantaj eğimi' },

  // L2 Conditional Logit
  { key: 'clogit.l2', group: 'clogit', prior: 0.01, priorSd: 0.01, lo: 0.001, hi: 0.25, step: 0.005, neutral: 0.05, doc: 'Koşullu Logit L2 cezası' },
  { key: 'clogit.lr', group: 'clogit', prior: 0.05, priorSd: 0.02, lo: 0.005, hi: 0.2, step: 0.01, neutral: 0.05, doc: 'Koşullu Logit Adam lr' },
  { key: 'clogit.epochs', group: 'clogit', prior: 200, priorSd: 60, lo: 50, hi: 500, step: 25, structural: true, neutral: 150, doc: 'Eğitim epoch bütçesi' },
  { key: 'clogit.sampleTau', group: 'clogit', prior: 540, priorSd: 180, lo: 120, hi: 1095, step: 30, neutral: 540, doc: 'Zaman ağırlık yarı ömrü (gün)' },

  // L3 Ensemble & Quality Smoothing
  { key: 'ensemble.fundWeight', group: 'ensemble', prior: 0.55, priorSd: 0.15, lo: 0.2, hi: 1.2, step: 0.05, neutral: 0.5, doc: 'Model A (el-yapımı) logit ağırlığı' },
  { key: 'ensemble.clogitWeight', group: 'ensemble', prior: 0.55, priorSd: 0.15, lo: 0.1, hi: 1.2, step: 0.05, neutral: 0.0, doc: 'Model A koşullu logit ağırlığı' },
  { key: 'ensemble.lambda', group: 'ensemble', prior: 0.5, priorSd: 0.2, lo: 0.05, hi: 3.0, step: 0.1, neutral: 0.5, doc: 'Havuzlama prior çekişi λ' },
  { key: 'ensemble.qA', group: 'ensemble', prior: 0.5, priorSd: 0.2, lo: 0.1, hi: 1.2, step: 0.05, neutral: 0.5, doc: 'Veri kalitesi düzleştirme tabanı' },
  { key: 'ensemble.qB', group: 'ensemble', prior: 0.5, priorSd: 0.2, lo: 0.0, hi: 1.2, step: 0.05, neutral: 0.0, doc: 'Veri kalitesi düzleştirme eğimi' },

  // L4 Probability Calibration
  { key: 'calib.temperature', group: 'calib', prior: 0.9, priorSd: 0.22, lo: 0.55, hi: 1.65, step: 0.05, neutral: 1.0, doc: 'Softmax olasılık sıcaklığı T' },
  { key: 'calib.segN0', group: 'calib', prior: 45, priorSd: 20, lo: 15, hi: 150, step: 5, neutral: 60, doc: 'Segment kısmi havuzlama n0' },
  { key: 'calib.segMinN', group: 'calib', prior: 60, priorSd: 20, lo: 25, hi: 150, step: 5, neutral: 60, doc: 'Segment karnesi alt eşik n' },

  // L5 Simulation
  { key: 'sim.nu', group: 'sim', prior: 6, priorSd: 2.0, lo: 3, hi: 20, step: 1, neutral: 6, doc: 'Student-t serbestlik derecesi ν' },
  { key: 'sim.sigmaScale', group: 'sim', prior: 1.0, priorSd: 0.25, lo: 0.5, hi: 1.8, step: 0.05, neutral: 1.0, doc: 'Monte Carlo gürültü çarpanı' },
  { key: 'sim.luckPct', group: 'sim', prior: 20, priorSd: 8, lo: 0, hi: 45, step: 2, neutral: 20, doc: '3D simülasyon senaryo şans katsayısı %' },

  // Market & Anti-Chalk Reconciliation (Model A vs AGF)
  { key: 'market.agfCeilingPct', group: 'market', prior: 28, priorSd: 6.5, lo: 10, hi: 45, step: 1, neutral: 28, doc: 'AGF maksimum karışım tavanı (%)' },
  { key: 'market.surpriseSens', group: 'market', prior: 42, priorSd: 14, lo: 0, hi: 100, step: 4, neutral: 0, doc: 'Kanıta dayalı sürpriz at yükseltme gücü' },
  { key: 'market.chalkPenalty', group: 'market', prior: 38, priorSd: 14, lo: 0, hi: 100, step: 4, neutral: 0, doc: 'Şişkin AGF favori törpüleme gücü' },
  { key: 'market.agfShare', group: 'market', prior: 0.72, priorSd: 0.12, lo: 0.25, hi: 0.95, step: 0.05, neutral: 0.72, doc: 'AGF vs Ganyan havuz ağırlığı' },
  { key: 'market.underdogMaxLift', group: 'market', prior: 0.46, priorSd: 0.18, lo: 0.0, hi: 1.2, step: 0.04, neutral: 0.0, doc: 'Sürpriz at azami logit sıçraması' },
  { key: 'market.chalkMaxPenalty', group: 'market', prior: 0.42, priorSd: 0.16, lo: 0.0, hi: 0.95, step: 0.04, neutral: 0.0, doc: 'Kırılgan favori azami logit cezası' },

  // Legacy Scoring Weights (normalized to 100 in scorer, stored here as priors!)
  { key: 'legacy.agfWeight', group: 'legacy', prior: 26, priorSd: 7, lo: 8, hi: 48, step: 1, neutral: 26, doc: 'AGF & piyasa temel ağırlığı' },
  { key: 'legacy.formCloseWeight', group: 'legacy', prior: 20, priorSd: 6, lo: 8, hi: 45, step: 1, neutral: 20, doc: 'Koşu görmüşlük & yakın form ağırlığı' },
  { key: 'legacy.layoffTargetWeight', group: 'legacy', prior: 11, priorSd: 4, lo: 4, hi: 30, step: 1, neutral: 11, doc: 'Dinlenme & hedef koşu ağırlığı' },
  { key: 'legacy.speedGalopWeight', group: 'legacy', prior: 16, priorSd: 5, lo: 6, hi: 40, step: 1, neutral: 16, doc: 'Derece & galop ağırlığı' },
  { key: 'legacy.handicapCityWeight', group: 'legacy', prior: 16, priorSd: 5, lo: 6, hi: 40, step: 1, neutral: 16, doc: 'HP, kilo & şehir ağırlığı' },
  { key: 'legacy.synergyWeight', group: 'legacy', prior: 11, priorSd: 4, lo: 4, hi: 30, step: 1, neutral: 11, doc: 'Pist, tempo, jokey & takı uyumu' },

  // L7 Meta-Calibration Gates
  { key: 'gates.promoMinRaces', group: 'gates', prior: 300, priorSd: 60, lo: 100, hi: 1000, step: 50, frozen: true, doc: 'Terfi için asgari doğrulama koşusu' },
  { key: 'gates.promoAlpha', group: 'gates', prior: 0.05, priorSd: 0.02, lo: 0.01, hi: 0.1, step: 0.01, frozen: true, doc: 'Bonferroni anlamlılık seviyesi α' },
  { key: 'gates.eceTol', group: 'gates', prior: 0.02, priorSd: 0.008, lo: 0.005, hi: 0.05, step: 0.005, frozen: true, doc: 'ECE kötüleşme toleransı' },
  { key: 'gates.embargoDays', group: 'gates', prior: 1, priorSd: 0.5, lo: 1, hi: 7, step: 1, frozen: true, doc: 'Eğitim–doğrulama embargo gün sayısı' },
  { key: 'gates.lockboxDays', group: 'gates', prior: 2, priorSd: 1, lo: 1, hi: 10, step: 1, frozen: true, doc: 'Seçimden gizlenen kilit kutu gün sayısı' },
  { key: 'gates.shadowMinRaces', group: 'gates', prior: 40, priorSd: 15, lo: 20, hi: 200, step: 10, frozen: true, doc: 'Gölge izleme asgari koşu sayısı' },

  // L6 UI Thresholds (Edge / Surprise)
  { key: 'ui.edgeHighlightPct', group: 'ui', prior: 3.5, priorSd: 1.5, lo: 1.5, hi: 12.0, step: 0.5, neutral: 3.5, doc: 'Değerli Sürpriz fark eşiği (%)' },
  { key: 'ui.surpriseIndexCut', group: 'ui', prior: 58, priorSd: 10, lo: 40, hi: 85, step: 2, neutral: 58, doc: 'Sürpriz rozet alt sınırı' },

  // Identity / Contract Constants (FROZEN — Constitution Rule #14)
  { key: 'contract.freezeCompletedRace', group: 'contract', prior: 1, priorSd: 1, lo: 1, hi: 1, step: 0, frozen: true, doc: 'Resmi sonucu gelen koşular dondurulur' },
  { key: 'contract.modelAAgfIsolation', group: 'contract', prior: 1, priorSd: 1, lo: 1, hi: 1, step: 0, frozen: true, doc: 'Model A AGF/Ganyan görmez' },
];

export function createDefaultParamStore(overrides?: Record<string, number>): ParamStore {
  return new ParamStore(DEFAULT_TJK_PARAM_SPECS, overrides);
}

/**
 * Hydrates a ParamStore from AlgorithmSettings + optional paramOverrides.
 */
export function buildParamStoreFromSettings(
  settings: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS,
  overrides?: Record<string, number>
): ParamStore {
  const merged: Record<string, number> = {
    ...(settings.paramOverrides || {}),
    ...(overrides || {}),
    'legacy.agfWeight': settings.agfWeight,
    'legacy.formCloseWeight': settings.formCloseWeight,
    'legacy.layoffTargetWeight': settings.layoffTargetWeight,
    'legacy.speedGalopWeight': settings.speedGalopWeight,
    'legacy.handicapCityWeight': settings.handicapCityWeight,
    'legacy.synergyWeight': settings.synergyWeight,
    'sim.luckPct': settings.simulationLuckPct,
    'calib.temperature': settings.softmaxTemperature ?? 0.9,
    'market.agfCeilingPct': settings.agfCeilingPct ?? 28,
    'market.surpriseSens': settings.surpriseSensitivity ?? 42,
    'form.kosuGormeSens': settings.kosuGormeSensitivity ?? 74,
    'speed.galopSharpness': settings.gallopSharpnessWeight ?? 70,
    'people.conditionFitSens': settings.conditionFitSensitivity ?? 74,
    'market.chalkPenalty': settings.chalkPenaltyStrength ?? 38,
  };
  return new ParamStore(DEFAULT_TJK_PARAM_SPECS, merged);
}

/**
 * Projects a ParamStore back into AlgorithmSettings cleanly (keeping total weights = 100).
 */
export function applyParamStoreToSettings(
  store: ParamStore,
  base: AlgorithmSettings = DEFAULT_ALGORITHM_SETTINGS
): AlgorithmSettings {
  const rawW = {
    agfWeight: Math.round(store.get('legacy.agfWeight')),
    formCloseWeight: Math.round(store.get('legacy.formCloseWeight')),
    layoffTargetWeight: Math.round(store.get('legacy.layoffTargetWeight')),
    speedGalopWeight: Math.round(store.get('legacy.speedGalopWeight')),
    handicapCityWeight: Math.round(store.get('legacy.handicapCityWeight')),
    synergyWeight: Math.round(store.get('legacy.synergyWeight')),
  };
  const sumW =
    rawW.agfWeight +
    rawW.formCloseWeight +
    rawW.layoffTargetWeight +
    rawW.speedGalopWeight +
    rawW.handicapCityWeight +
    rawW.synergyWeight;
  if (sumW !== 100 && sumW > 0) {
    const scale = 100 / sumW;
    rawW.agfWeight = Math.round(rawW.agfWeight * scale);
    rawW.formCloseWeight = Math.round(rawW.formCloseWeight * scale);
    rawW.layoffTargetWeight = Math.round(rawW.layoffTargetWeight * scale);
    rawW.speedGalopWeight = Math.round(rawW.speedGalopWeight * scale);
    rawW.handicapCityWeight = Math.round(rawW.handicapCityWeight * scale);
    rawW.synergyWeight =
      100 -
      (rawW.agfWeight +
        rawW.formCloseWeight +
        rawW.layoffTargetWeight +
        rawW.speedGalopWeight +
        rawW.handicapCityWeight);
  }

  return {
    ...base,
    ...rawW,
    simulationLuckPct: Math.round(store.get('sim.luckPct')),
    softmaxTemperature: Number(store.get('calib.temperature').toFixed(2)),
    agfCeilingPct: Math.round(store.get('market.agfCeilingPct')),
    surpriseSensitivity: Math.round(store.get('market.surpriseSens')),
    kosuGormeSensitivity: Math.round(store.get('form.kosuGormeSens')),
    gallopSharpnessWeight: Math.round(store.get('speed.galopSharpness')),
    conditionFitSensitivity: Math.round(store.get('people.conditionFitSens')),
    chalkPenaltyStrength: Math.round(store.get('market.chalkPenalty')),
    paramOverrides: store.toJSON(),
  };
}
