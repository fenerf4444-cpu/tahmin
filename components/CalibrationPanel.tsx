import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Award,
  Check,
  Compass,
  Download,
  Filter,
  History,
  Layers,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  AlgorithmSettings,
  CalibrationControlMode,
  CalibrationEngineId,
  CalibrationReport,
  DEFAULT_ALGORITHM_SETTINGS,
  EngineMode,
  Hippodrome,
  ModelVersionEntry,
  SelfCalLifecycleState,
} from '../types';
import type { CalibrationProgressDetail } from '../services/calibrationService';
import { createDefaultParamStore, DEFAULT_TJK_PARAM_SPECS } from '../services/selfcal/registry';
import CalibrationChangesCard from './CalibrationChangesCard';

interface CalibrationPanelProps {
  currentSettings: AlgorithmSettings;
  report: CalibrationReport | null;
  running: boolean;
  progressMsg: string;
  progressDetail?: CalibrationProgressDetail | null;
  errorMsg: string | null;
  activeBulletin?: Hippodrome[];
  modelVersions?: ModelVersionEntry[];
  activeModelVersionId?: string | null;
  adminAuthenticated?: boolean;
  publishedCalibAt?: number | null;
  publishStatusMsg?: string | null;
  onPublishGlobalCalibration?: (next?: AlgorithmSettings) => Promise<boolean> | void;
  calibrationLocked?: boolean;
  calibrationLockedAt?: number | null;
  onToggleCalibrationLock?: (locked: boolean) => Promise<void> | void;
  onRunCalibration: (daysTarget?: number, opts?: { openLockboxNow?: boolean }) => void;
  onApplyCalibratedSettings: (next: AlgorithmSettings) => void;
  onRollbackVersion?: (versionId: string) => void;
  onNavigateToRace?: (hippodromeIndex: number, raceIndex: number) => void;
  onOpenSettingsTab?: () => void;
  onOpenDashboard?: () => void;
}

type CalibSubTab = 'karne' | 'guvenirlik' | 'ablation' | 'audit' | 'dna';

const PARAM_TURKISH_LABELS: Record<string, string> = {
  'speed.sfK': 'Hız Figürü Havuzlama (k)',
  'speed.minPowRows': 'Asgari Güç Veri Satırı',
  'speed.sdFloor': 'Hız Sapması Alt Sınırı (sn)',
  'speed.variantK': 'Pist Varyantı Küçültme (k)',
  'speed.galopSharpness': 'İdman & Galop Keskinliği',
  'speed.hippoBenchWeight': 'Hipodrom & Pist Hız Standardı Ağırlığı',
  'speed.hippoBenchK': 'Hipodrom Standardı Havuzlama (k)',
  'form.tau1': 'Kondisyon Kazanım Süresi (Gün)',
  'form.tau2': 'Yorgunluk Toparlanma Süresi (Gün)',
  'form.k1': 'Kondisyon Kazanç Çarpanı',
  'form.k2': 'Yorgunluk Yükü Çarpanı',
  'form.workoutK': 'Galop Sayımı Havuzlama (k)',
  'form.kosuGormeSens': 'Koşu Görmüşlük & Dar Fark Hassasiyeti',
  'form.lateBreakComp': 'Geç Çıkış Telafi Oranı',
  'form.closing100Weight': 'Son 100m Kapanış Hızı Ağırlığı',
  'form.son800Weight': 'Son 800m Tempo Ağırlığı',
  'form.postMonthStep1': '1+ Ay Ara Sonrası 2. Koşu Artışı',
  'form.postMonthStep2': '1+ Ay Ara Sonrası 3. Koşu Artışı',
  'form.postMonthStep3': '1+ Ay Ara Sonrası 4.+ Koşu Artışı',
  'form.postMonthWinBoost': 'Ara Dönüşü Kazanan Ek Çarpanı',
  'people.jockeyHalfLife': 'Jokey Formu Yarı Ömrü (Gün)',
  'people.jockeyK': 'Jokey İstatistik Havuzlama (k)',
  'people.trainerK': 'Antrenör İstatistik Havuzlama (k)',
  'people.conditionFitSens': 'Şart, Kilo, Pist & Jokey Uyumu',
  'rating.lr': 'Güç Puanı Öğrenme Hızı',
  'rating.sigma0': 'Başlangıç Belirsizlik Aralığı',
  'rating.sigmaMin': 'Asgari Belirsizlik Sınırı',
  'rating.qPerDay': 'Günlük Belirsizlik Yayılımı',
  'rating.kappa': 'Tabela Sırası Ağırlık Sönümü',
  'rating.topStages': 'Değerlendirilen Sıralama Basamağı',
  'pace.bw': 'Tempo Profili Yumuşatma Genişliği',
  'pace.kUnknown': 'Bilinmeyen Koşu Stili Dengeleme',
  'pace.pMid': 'Orta Tempo Baskı Eşiği',
  'pace.pScale': 'Tempo Baskısı Ölçek Katsayısı',
  'pace.slope': 'Tempo Avantajı Eğimi',
  'clogit.l2': 'Koşullu Logit Düzenlileştirme Cezası',
  'clogit.lr': 'Koşullu Logit Öğrenme Hızı',
  'clogit.epochs': 'Eğitim Turu Sayısı',
  'clogit.sampleTau': 'Geçmiş Veri Zaman Ağırlığı (Gün)',
  'ensemble.fundWeight': 'Saf Güç Temel Model Ağırlığı',
  'ensemble.clogitWeight': 'Koşullu Logit Model Ağırlığı',
  'ensemble.lambda': 'Önsel Değer Çekiş Gücü (λ)',
  'ensemble.qA': 'Veri Kalitesi Düzleştirme Tabanı',
  'ensemble.qB': 'Veri Kalitesi Düzleştirme Eğimi',
  'calib.temperature': 'Olasılık Keskinlik Sıcaklığı (T)',
  'calib.segN0': 'Segment Kısmi Havuzlama Eşiği',
  'calib.segMinN': 'Segment Karnesi Asgari Koşu',
  'sim.nu': 'Simülasyon Dağılım Serbestliği (ν)',
  'sim.sigmaScale': 'Monte Carlo Gürültü Çarpanı',
  'sim.luckPct': 'Yarış Senaryosu Şans Katsayısı (%)',
  'market.agfCeilingPct': 'AGF Azami Etki Tavanı (%)',
  'market.surpriseSens': 'Sürpriz At Yükseltme Gücü',
  'market.chalkPenalty': 'Şişkin AGF Favori Düzeltme Gücü',
  'market.agfShare': 'AGF ve Ganyan Havuz Oranı',
  'market.underdogMaxLift': 'Sürpriz At Azami Yükseliş Sınırı',
  'market.chalkMaxPenalty': 'Riskli Favori Azami Ceza Sınırı',
  'legacy.agfWeight': 'AGF ve Piyasa Temel Ağırlığı',
  'legacy.formCloseWeight': 'Koşu Görmüşlük ve Yakın Form Ağırlığı',
  'legacy.layoffTargetWeight': 'Dinlenme ve Hedef Koşu Ağırlığı',
  'legacy.speedGalopWeight': 'Derece ve İdman Ağırlığı',
  'legacy.handicapCityWeight': 'Handikap, Kilo ve Şehir Ağırlığı',
  'legacy.synergyWeight': 'Pist, Tempo, Jokey ve Takı Uyumu',
  'ui.edgeHighlightPct': 'Sürpriz Değer Fark Eşiği (%)',
  'ui.surpriseIndexCut': 'Sürpriz İşaretleme Alt Sınırı',
};

const PARAM_SPEC_DOC_MAP = new Map(DEFAULT_TJK_PARAM_SPECS.map((s) => [s.key, s.doc || s.key]));

function getParamTurkishTitle(key: string): string {
  return PARAM_TURKISH_LABELS[key] || PARAM_SPEC_DOC_MAP.get(key) || key;
}

function formatParamNumber(val: number): string {
  if (!Number.isFinite(val)) return '-';
  if (Math.abs(val) >= 100 || Number.isInteger(val)) return String(Math.round(val));
  if (Math.abs(val) < 0.05) return val.toFixed(4);
  return val.toFixed(2);
}

const STATE_BADGE_MAP: Record<SelfCalLifecycleState, { label: string; cls: string }> = {
  OBSERVE: { label: 'GÖZLEM (Soğuk Başlangıç)', cls: 'bg-slate-600/15 text-slate-800' },
  CANDIDATE: { label: 'ADAY (Doğrulandı)', cls: 'bg-blue-600/15 text-blue-800' },
  SHADOW: { label: 'GÖLGE İZLEME', cls: 'bg-amber-500/20 text-amber-900' },
  PROMOTED: { label: 'ŞAMPİYON (Yayında)', cls: 'bg-emerald-600/15 text-emerald-800' },
  ROLLED_BACK: { label: 'GERİ ALINDI (Alarm)', cls: 'bg-rose-600/15 text-rose-800' },
  REJECTED: { label: 'REDDEDİLDİ (Korundu)', cls: 'bg-rose-600/15 text-rose-800' },
};

const SEGMENT_FLAG_BADGE: Record<string, { label: string; cls: string }> = {
  OK: { label: 'Dengeli', cls: 'bg-emerald-600/15 text-emerald-800' },
  OVERCONFIDENT: { label: 'Aşırı Güvenli', cls: 'bg-amber-500/20 text-amber-900' },
  UNDERCONFIDENT: { label: 'Çekingen', cls: 'bg-blue-600/15 text-blue-800' },
  WORSE_THAN_OVERALL: { label: 'Genelden Kötü', cls: 'bg-rose-600/15 text-rose-800' },
  TOO_FEW: { label: 'Az Örnek', cls: 'bg-slate-500/15 text-slate-700' },
};

export const CalibrationPanel: React.FC<CalibrationPanelProps> = ({
  currentSettings,
  report,
  running,
  progressMsg,
  progressDetail = null,
  errorMsg,
  activeBulletin = [],
  modelVersions = [],
  activeModelVersionId = null,
  adminAuthenticated = false,
  publishedCalibAt = null,
  publishStatusMsg = null,
  onPublishGlobalCalibration,
  calibrationLocked = false,
  calibrationLockedAt = null,
  onToggleCalibrationLock,
  onRunCalibration,
  onApplyCalibratedSettings,
  onRollbackVersion,
  onNavigateToRace,
  onOpenSettingsTab,
  onOpenDashboard,
}) => {
  const [daysTarget, setDaysTarget] = useState<10 | 20>(20);
  const [activeSubTab, setActiveSubTab] = useState<CalibSubTab>('karne');
  const [filterMode, setFilterMode] = useState<'all' | 'upset' | 'improved'>('all');
  const [matchFilter, setMatchFilter] = useState<'all' | 'surprise'>('all');
  const [appliedBanner, setAppliedBanner] = useState<boolean>(false);
  const [rollbackBanner, setRollbackBanner] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [importText, setImportText] = useState<string>('');
  const [paramActionMsg, setParamActionMsg] = useState<string | null>(null);
  const [publishingNow, setPublishingNow] = useState<boolean>(false);
  const [benchMode, setBenchMode] = useState<'walk_forward' | 'classic'>('walk_forward');

  const summary = report?.selfCalSummary;
  const benchmark = report?.benchmarkBundle;
  const lockedKeys = useMemo(
    () => new Set(currentSettings.lockedParamKeys || []),
    [currentSettings.lockedParamKeys]
  );

  const filteredRaces = useMemo(() => {
    if (!report) return [];
    if (filterMode === 'upset') return report.raceAnalyses.filter((r) => r.winnerWasUpset);
    if (filterMode === 'improved') {
      return report.raceAnalyses.filter(
        (r) =>
          (r.calibratedTop1Hit && !r.prevTop1Hit) ||
          r.calibratedTop3CoverageCount > r.prevTop3CoverageCount
      );
    }
    return report.raceAnalyses;
  }, [report, filterMode]);

  const filteredMatches = useMemo(() => {
    const matches = report?.bulletinMatches || [];
    if (matchFilter === 'surprise') {
      return matches.filter((m) => (m.agfPct > 0 ? m.agfPct < 15 : m.ganyan >= 5.5));
    }
    return matches;
  }, [report, matchFilter]);

  const handleApply = () => {
    if (!report) return;
    onApplyCalibratedSettings({
      ...report.calibratedSettings,
      simulationLuckPct: currentSettings.simulationLuckPct,
      engineMode: currentSettings.engineMode,
      controlMode: currentSettings.controlMode,
      lockedParamKeys: currentSettings.lockedParamKeys,
    });
    setAppliedBanner(true);
    window.setTimeout(() => setAppliedBanner(false), 3500);
  };

  const handleToggleParamLock = (key: string) => {
    const next = new Set(lockedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onApplyCalibratedSettings({
      ...currentSettings,
      lockedParamKeys: Array.from(next),
    });
  };

  const handleControlModeChange = (mode: CalibrationControlMode) => {
    onApplyCalibratedSettings({
      ...currentSettings,
      controlMode: mode,
    });
  };

  const handleEngineModeChange = (mode: EngineMode) => {
    onApplyCalibratedSettings({
      ...currentSettings,
      engineMode: mode,
    });
  };

  const handleResetToPriors = () => {
    const defStore = createDefaultParamStore();
    onApplyCalibratedSettings({
      ...DEFAULT_ALGORITHM_SETTINGS,
      simulationLuckPct: currentSettings.simulationLuckPct,
      engineMode: currentSettings.engineMode || 'selfcal',
      controlMode: currentSettings.controlMode || 'approved',
      paramOverrides: defStore.toJSON(),
      lockedParamKeys: [],
    });
    setParamActionMsg('Tüm serbest parametreler önsel (prior) değerlerine sıfırlandı.');
    window.setTimeout(() => setParamActionMsg(null), 3500);
  };

  const handleExportParams = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      engineMode: currentSettings.engineMode || 'selfcal',
      controlMode: currentSettings.controlMode || 'approved',
      paramOverrides: currentSettings.paramOverrides || createDefaultParamStore().toJSON(),
      lockedParamKeys: currentSettings.lockedParamKeys || [],
    };
    const json = JSON.stringify(payload, null, 2);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(json).catch(() => {});
    }
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tjk-selfcal-params-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Clipboard fallback already executed
    }
    setParamActionMsg('Parametre JSON dışa aktarıldı ve panoya kopyalandı.');
    window.setTimeout(() => setParamActionMsg(null), 3500);
  };

  const handleImportParams = () => {
    try {
      const parsed = JSON.parse(importText) as {
        paramOverrides?: Record<string, number>;
        lockedParamKeys?: string[];
        engineMode?: EngineMode;
        controlMode?: CalibrationControlMode;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.paramOverrides) {
        setParamActionMsg('Geçersiz JSON: "paramOverrides" alanı bulunamadı.');
        return;
      }
      const validated = createDefaultParamStore(parsed.paramOverrides);
      onApplyCalibratedSettings({
        ...currentSettings,
        engineMode: parsed.engineMode || currentSettings.engineMode,
        controlMode: parsed.controlMode || currentSettings.controlMode,
        paramOverrides: validated.toJSON(),
        lockedParamKeys: Array.isArray(parsed.lockedParamKeys)
          ? parsed.lockedParamKeys
          : currentSettings.lockedParamKeys,
      });
      setImportOpen(false);
      setImportText('');
      setParamActionMsg('Parametreler doğrulandı, sınırlandı ve başarıyla yüklendi.');
      window.setTimeout(() => setParamActionMsg(null), 3500);
    } catch {
      setParamActionMsg('JSON ayrıştırılamadı — geçerli bir parametre dosyası yapıştırın.');
    }
  };

  const stateBadge = summary ? STATE_BADGE_MAP[summary.state] : null;
  const vsMarketVerdict = summary?.scorecard.vsMarket?.verdict;

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Calibration Control Header — Clean Stacked Full-Width Layout */}
      <section className="neu-card rounded-2xl p-3 sm:p-6 space-y-3 sm:space-y-4">
        <div className="space-y-1 sm:space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-700">
              <Compass className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>Kalibrasyon Merkezi · Öz-Denetimli Motor</span>
            </span>
            {stateBadge && (
              <span className={`text-[10px] sm:text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg ${stateBadge.cls}`}>
                {stateBadge.label}
              </span>
            )}
            {summary && (
              <span className="font-mono text-[10px] sm:text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-slate-200/70 text-slate-700">
                #{summary.paramHash.slice(0, 8)} · Deneme {summary.nTrials}
              </span>
            )}
            {publishedCalibAt && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-emerald-600/15 text-emerald-800">
                Son Yayın: {new Date(publishedCalibAt).toLocaleString('tr-TR')}
              </span>
            )}
            {calibrationLocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-emerald-700 text-white">
                <Lock className="w-3 h-3" strokeWidth={2.3} />
                <span>
                  Kalibrasyon Kilitli
                  {calibrationLockedAt
                    ? ` · ${new Date(calibrationLockedAt).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </span>
              </span>
            )}
          </div>
          <h2 className="font-display text-base sm:text-xl font-extrabold text-slate-900">
            {daysTarget} Günlük Kalibrasyon &amp; Sürüm Denetimi
          </h2>
          <p className="hidden sm:block text-xs sm:text-sm text-slate-600 leading-relaxed max-w-4xl">
            Son {daysTarget} yarış gününü kronolojik embargo ve kilit kutu ayrımıyla tarar; önsel düzenli optimizasyon, Bonferroni güven aralığı, segment kalibrasyonu ve anti-sızıntı testlerini çalıştırarak tüm kullanıcılar için kalibre edilmiş ayarları hazırlar.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-300/60">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
              <button
                type="button"
                disabled={running}
                onClick={() => setDaysTarget(10)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  daysTarget === 10 ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                10 Gün
              </button>
              <button
                type="button"
                disabled={running}
                onClick={() => setDaysTarget(20)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  daysTarget === 20 ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                20 Gün (Walk-Forward)
              </button>
            </div>

            <button
              onClick={() => onRunCalibration(daysTarget)}
              disabled={running}
              className="neu-btn-accent min-h-[44px] px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-bold disabled:opacity-60 whitespace-nowrap inline-flex items-center justify-center gap-2"
            >
              <Compass className={`w-4 h-4 shrink-0 ${running ? 'animate-spin' : ''}`} strokeWidth={2.2} />
              <span>
                {running
                  ? 'Analiz Ediliyor...'
                  : report
                    ? `Son ${daysTarget} Günü Yeniden Kalibre Et`
                    : `Son ${daysTarget} Günü Kalibre Et`}
              </span>
            </button>

            {report && (
              <button
                onClick={handleApply}
                className="neu-btn-emerald min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition inline-flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                <span>{appliedBanner ? 'Ayarlar Uygulandı' : 'Kalibre Ayarları Uygula'}</span>
              </button>
            )}

            {adminAuthenticated && onPublishGlobalCalibration && (
              <button
                type="button"
                disabled={publishingNow || running}
                onClick={async () => {
                  setPublishingNow(true);
                  try {
                    await onPublishGlobalCalibration(currentSettings);
                  } finally {
                    setPublishingNow(false);
                  }
                }}
                className="neu-btn min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold text-indigo-800 hover:text-indigo-950 whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                <span>{publishingNow ? 'Yayınlanıyor...' : 'Tüm Kullanıcılara Yayınla'}</span>
              </button>
            )}

            {adminAuthenticated && onToggleCalibrationLock && (
              <button
                type="button"
                disabled={running}
                onClick={() => void onToggleCalibrationLock(!calibrationLocked)}
                className="neu-btn min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold text-slate-800 hover:text-rose-700 whitespace-nowrap inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {calibrationLocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5 shrink-0 text-amber-700" strokeWidth={2.2} />
                    <span>Kalibrasyon Kilidini Aç</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 shrink-0 text-emerald-700" strokeWidth={2.2} />
                    <span>Kalibrasyonu Kilitle</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onOpenSettingsTab && (
              <button
                type="button"
                onClick={onOpenSettingsTab}
                className="neu-btn min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-rose-700 whitespace-nowrap"
              >
                Ayarlar →
              </button>
            )}

            {onOpenDashboard && (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="neu-btn min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:text-emerald-700 whitespace-nowrap"
              >
                Panele Dön
              </button>
            )}
          </div>
        </div>

        {publishStatusMsg && (
          <div className="neu-inset-sm rounded-xl px-3 py-2 text-xs font-semibold text-emerald-800">
            {publishStatusMsg}
          </div>
        )}

        {running && (
          <div className="neu-inset rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-4 h-4 border-[2.5px] border-rose-600 border-t-transparent rounded-full animate-spin shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">
                  {progressDetail?.stepLabel || `Son ${daysTarget} Gün Kalibrasyonu`}
                </span>
              </div>
              <span className="font-mono text-xs font-extrabold text-rose-700 tabular-nums">
                %{progressDetail?.progressPct ?? 12}
                {progressDetail
                  ? ` · ${progressDetail.daysScanned}/${progressDetail.daysTarget}g · ${progressDetail.racesCollected} koşu`
                  : ''}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-300/75 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-600 via-amber-500 to-emerald-600 transition-all duration-300"
                style={{ width: `${Math.max(5, progressDetail?.progressPct ?? 12)}%` }}
              />
            </div>
            <div className="text-xs font-medium text-slate-600">
              {progressMsg || `TJK son ${daysTarget} bülten verileri işleniyor...`}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="neu-inset rounded-xl p-3.5 text-xs sm:text-sm font-semibold text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            <span>{errorMsg}</span>
          </div>
        )}

        {!report && !running && !errorMsg && (
          <div className="neu-inset rounded-xl p-5 text-center space-y-2">
            <div className="font-display text-sm font-bold text-slate-800">
              {daysTarget} Günlük Kalibrasyon Raporu Henüz Oluşturulmadı
            </div>
            <p className="text-xs text-slate-600 max-w-lg mx-auto">
              Yukarıdaki &quot;Son {daysTarget} Günü Kalibre Et&quot; butonuna basarak kronolojik Walk-Forward doğrulamasını, Bonferroni %95 güven aralığını, AGF piyasa karşılaştırmasını, PSI/Page-Hinkley kayma kontrolünü ve anti-sızıntı öz-denetimini çalıştırabilirsiniz.
              {activeBulletin.length > 0 && ` (Aktif bülten: ${activeBulletin.length} hipodrom hazır)`}
            </p>
          </div>
        )}
      </section>

      {/* Kalibrasyon Merkezi Sub-Tab Bar (when report exists) */}
      {report && (
        <>
          <nav
            aria-label="Kalibrasyon Merkezi Sekmeleri"
            className="neu-card-sm rounded-2xl p-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'karne', label: 'Karne & Piyasa', icon: TrendingUp },
                { id: 'guvenirlik', label: 'Güvenirlik & Segment', icon: Activity },
                { id: 'ablation', label: 'Ablation & Drift', icon: Layers },
                { id: 'audit', label: 'Öz-Denetim & Sürüm', icon: ShieldCheck },
                { id: 'dna', label: 'DNA & Koşular', icon: Sparkles },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition shrink-0 ${
                    active ? 'neu-btn-active' : 'text-slate-700 hover:bg-white/45'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* SUB-TAB 1: KARNE & PİYASA */}
          {activeSubTab === 'karne' && (
            <div className="space-y-4">
              {/* Honest Market Comparison Verdict Banner */}
              {summary && (
                <section
                  className={`neu-card rounded-2xl p-4 sm:p-5 border ${
                    vsMarketVerdict === 'MODEL_BETTER'
                      ? 'border-emerald-600/35'
                      : vsMarketVerdict === 'MARKET_BETTER'
                        ? 'border-rose-600/35'
                        : 'border-amber-500/35'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                          Piyasa (AGF) Karşılaştırma Hükmü:{' '}
                          {vsMarketVerdict === 'MODEL_BETTER'
                            ? 'Model Piyasadan Anlamlı İyi'
                            : vsMarketVerdict === 'MARKET_BETTER'
                              ? 'Piyasa Şimdilik Daha İyi'
                              : 'İstatistiksel Fark Yok'}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-extrabold px-2 py-0.5 rounded-lg ${
                            vsMarketVerdict === 'MODEL_BETTER'
                              ? 'bg-emerald-600/15 text-emerald-800'
                              : vsMarketVerdict === 'MARKET_BETTER'
                                ? 'bg-rose-600/15 text-rose-800'
                                : 'bg-amber-500/20 text-amber-900'
                          }`}
                        >
                          {vsMarketVerdict || 'NO_DIFFERENCE'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {summary.stateReason}{' '}
                        {vsMarketVerdict !== 'MODEL_BETTER' &&
                          'Model AGF piyasasını istatistiksel olarak geçemediği için bültende pozitif "+Fark / Değer" rozetleri dürüstlük gereği gizlenir.'}
                      </p>
                    </div>

                    {summary.scorecard.vsMarket && (
                      <div className="neu-inset rounded-xl px-3.5 py-2.5 font-mono text-xs tabular-nums shrink-0 space-y-0.5">
                        <div className="text-[10.5px] font-sans font-semibold text-slate-500">
                          ΔLogLoss (Model − AGF, negatif iyi)
                        </div>
                        <div className="font-extrabold text-slate-900">
                          {summary.scorecard.vsMarket.mean >= 0 ? '+' : ''}
                          {summary.scorecard.vsMarket.mean.toFixed(4)}
                        </div>
                        <div className="text-[10.5px] text-slate-600">
                          %95 CI: [{summary.scorecard.vsMarket.lo.toFixed(4)},{' '}
                          {summary.scorecard.vsMarket.hi.toFixed(4)}]
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Summary KPI Strip */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                <div className="neu-card-sm rounded-2xl p-3.5 sm:p-4">
                  <div className="text-[11px] font-semibold text-slate-500">İncelenen Bülten / Koşu</div>
                  <div className="font-mono text-base sm:text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                    {report.daysAnalyzed} Gün · {report.totalRacesAnalyzed} Koşu
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate" title={report.datesAnalyzed.join(', ')}>
                    {report.datesAnalyzed.join(' · ')}
                  </div>
                </div>

                <div className="neu-card-sm rounded-2xl p-3.5 sm:p-4">
                  <div className="text-[11px] font-semibold text-slate-500">1. Adayın İlk 3 İsabeti</div>
                  <div className="font-mono text-base sm:text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                    %{report.beforeMetrics.top1PlaceRatePct} → %{report.afterMetrics.top1PlaceRatePct}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    Kazanan isabet: %{report.beforeMetrics.top1WinRatePct} → %{report.afterMetrics.top1WinRatePct}
                  </div>
                </div>

                <div className="neu-card-sm rounded-2xl p-3.5 sm:p-4">
                  <div className="text-[11px] font-semibold text-slate-500">İlk 4 Tahminde İlk 3 Kapsama</div>
                  <div className="font-mono text-base sm:text-2xl font-extrabold text-blue-700 mt-1 tabular-nums">
                    %{report.beforeMetrics.top3CoveragePct} → %{report.afterMetrics.top3CoveragePct}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    Ort. kazanan sırası: {report.beforeMetrics.meanWinnerRank} → {report.afterMetrics.meanWinnerRank}
                  </div>
                </div>

                <div className="neu-card-sm rounded-2xl p-3.5 sm:p-4">
                  <div className="text-[11px] font-semibold text-slate-500">Sürpriz Kazanan &amp; İlk-4</div>
                  <div className="font-mono text-base sm:text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">
                    %{report.upsetRatePct}
                    {typeof report.upsetTop4HitRatePct === 'number' && (
                      <span className="text-xs sm:text-sm font-bold text-emerald-700 ml-1.5">
                        (%{report.upsetTop4HitRatePct} İlk-4)
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    {summary
                      ? `Eşit olasılığa göre ΔLL: ${summary.scorecard.vsUniform.toFixed(3)}`
                      : 'Sürpriz tabelalarda İlk-4 başarısı'}
                  </div>
                </div>
              </section>

              {/* Multi-Engine Calibration Benchmark Matrix (Klasik vs Walk-Forward, Hipodrom × Motor, Gün × Motor, Öğrenilen Ağırlıklar, Pist Standartları) */}
              {benchmark && (
                <div className="space-y-4">
                  {/* Klasik vs Walk-Forward Mode Selector */}
                  <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3.5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setBenchMode('classic')}
                        className={`text-left rounded-xl p-3.5 border transition ${
                          benchMode === 'classic'
                            ? 'neu-inset border-rose-500/60 ring-1 ring-rose-500/40'
                            : 'neu-card-sm border-slate-300/60 hover:border-rose-400/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-extrabold text-slate-900">
                            Klasik
                          </span>
                          {benchMode === 'classic' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-600 text-white">
                              Aktif Görünüm
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Ağırlıklar tüm {benchmark.daysAnalyzed} günle bir kez eğitilir.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setBenchMode('walk_forward')}
                        className={`text-left rounded-xl p-3.5 border transition ${
                          benchMode === 'walk_forward'
                            ? 'neu-inset border-rose-500/60 ring-1 ring-rose-500/40'
                            : 'neu-card-sm border-slate-300/60 hover:border-rose-400/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-extrabold text-slate-900">
                            Walk-forward
                          </span>
                          {benchMode === 'walk_forward' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-600 text-white">
                              Önerilen · Canlı Aktif
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Her gün yalnızca önceki günlerle eğitilip ertesi gün test edilir; canlıda son 7 günün ağırlıkları kullanılır.
                        </p>
                      </button>
                    </div>

                    {/* 8-Card Engine Comparison Grid */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                      {benchmark.engines.map((eng) => {
                        const isHighlighted =
                          (benchMode === 'classic' && eng.id === 'bilimsel') ||
                          (benchMode === 'walk_forward' && eng.id === 'bilimsel_wf');
                        return (
                          <div
                            key={eng.id}
                            className={`neu-inset rounded-xl p-3 sm:p-3.5 border ${
                              isHighlighted
                                ? 'border-rose-500/55 ring-1 ring-rose-500/30'
                                : 'border-transparent'
                            }`}
                          >
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                              {eng.label}
                            </div>
                            <div className="font-mono text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                              %{eng.top1Pct.toFixed(1)}
                            </div>
                            <div className="font-mono text-[10.5px] text-slate-600 mt-1 tabular-nums">
                              ilk3 %{eng.top3Pct.toFixed(1)} ·{' '}
                              {eng.isWalkForward ? 'örneklem dışı' : `kayıp ${eng.logLoss.toFixed(2)}`}
                            </div>
                          </div>
                        );
                      })}

                      <div className="neu-inset rounded-xl p-3 sm:p-3.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          ÖRNEKLEM
                        </div>
                        <div className="font-mono text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                          {benchmark.totalRaces}
                        </div>
                        <div className="font-mono text-[10.5px] text-slate-600 mt-1 tabular-nums truncate">
                          koşu · {new Date(benchmark.generatedAt).toLocaleString('tr-TR')}
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Hipodrom × Motor (1. İsabet) */}
                  {benchmark.hippoMatrix.length > 0 && (
                    <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                          Hipodrom × motor (1. isabet)
                        </h3>
                        <span className="text-[11px] font-semibold text-slate-500">
                          Satır içi en yüksek oran yeşil vurgulanır
                        </span>
                      </div>
                      <div className="overflow-x-auto neu-inset rounded-xl p-2.5">
                        <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
                          <thead className="text-[11px] text-slate-500 border-b border-slate-300/60 font-sans">
                            <tr>
                              <th className="py-1.5 pr-3 font-semibold">Hipodrom</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Koşu</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Bilimsel</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Usta</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Form</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Hız/Derece</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Piyasa</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Dengeli</th>
                              <th className="py-1.5 pl-2 text-right font-semibold">Bilimsel WF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-300/40">
                            {benchmark.hippoMatrix.map((row) => {
                              const rowMax = Math.max(...Object.values(row.rates));
                              const cols: CalibrationEngineId[] = [
                                'bilimsel',
                                'usta',
                                'form',
                                'hiz_derece',
                                'piyasa',
                                'dengeli',
                                'bilimsel_wf',
                              ];
                              return (
                                <tr key={row.hippodromeName} className="hover:bg-white/25">
                                  <td className="py-1.5 pr-3 font-sans font-bold text-slate-900 whitespace-nowrap">
                                    {row.hippodromeName}
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-700">
                                    {row.raceCount}
                                  </td>
                                  {cols.map((cid) => {
                                    const val = row.rates[cid] ?? 0;
                                    const isBest = val > 0 && Math.abs(val - rowMax) < 0.05;
                                    return (
                                      <td
                                        key={cid}
                                        className={`py-1.5 px-2 text-right ${
                                          isBest
                                            ? 'font-extrabold text-emerald-700'
                                            : 'text-slate-700'
                                        }`}
                                      >
                                        {val.toFixed(1)}%
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Zaman İçinde Başarı (Gün × Motor, 1. İsabet) + Günlük Bar Strip */}
                  {benchmark.dailyMatrix.length > 0 && (
                    <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                          Zaman içinde başarı (gün × motor, 1. isabet)
                        </h3>
                        <span className="text-[11px] font-semibold text-slate-500">
                          Alt grafik:{' '}
                          {benchMode === 'walk_forward' ? 'Bilimsel WF' : 'Bilimsel Klasik'} günlük 1. isabet %
                        </span>
                      </div>
                      <div className="overflow-x-auto neu-inset rounded-xl p-2.5">
                        <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
                          <thead className="text-[11px] text-slate-500 border-b border-slate-300/60 font-sans">
                            <tr>
                              <th className="py-1.5 pr-3 font-semibold">Gün</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Koşu</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Bilimsel</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Usta</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Form</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Hız/Derece</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Piyasa</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Dengeli</th>
                              <th className="py-1.5 pl-2 text-right font-semibold">Bilimsel WF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-300/40">
                            {benchmark.dailyMatrix.map((row) => {
                              const rowMax = Math.max(...Object.values(row.rates));
                              const cols: CalibrationEngineId[] = [
                                'bilimsel',
                                'usta',
                                'form',
                                'hiz_derece',
                                'piyasa',
                                'dengeli',
                                'bilimsel_wf',
                              ];
                              return (
                                <tr key={row.dateStr} className="hover:bg-white/25">
                                  <td className="py-1.5 pr-3 font-bold text-slate-900 whitespace-nowrap">
                                    {row.dateLabel}
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-700">
                                    {row.raceCount}
                                  </td>
                                  {cols.map((cid) => {
                                    const val = row.rates[cid] ?? 0;
                                    const isBest = val > 0 && Math.abs(val - rowMax) < 0.05;
                                    return (
                                      <td
                                        key={cid}
                                        className={`py-1.5 px-2 text-right ${
                                          isBest
                                            ? 'font-extrabold text-emerald-700'
                                            : 'text-slate-700'
                                        }`}
                                      >
                                        {val.toFixed(1)}%
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Daily Accuracy Visual Bar Strip */}
                      <div className="neu-inset rounded-xl px-3 pt-3 pb-2">
                        <div className="h-14 flex items-end gap-1.5">
                          {benchmark.dailyMatrix.map((row) => {
                            const val =
                              benchMode === 'walk_forward'
                                ? row.rates.bilimsel_wf
                                : row.rates.bilimsel;
                            const heightPct = Math.max(8, Math.min(100, (val / 65) * 100));
                            return (
                              <div
                                key={`bar-${row.dateStr}`}
                                title={`${row.dateLabel}: %${val.toFixed(1)} (${row.raceCount} koşu)`}
                                className="flex-1 flex flex-col items-center justify-end h-full group"
                              >
                                <div
                                  className="w-full rounded-t-sm bg-rose-600/80 group-hover:bg-rose-600 transition-all"
                                  style={{ height: `${heightPct}%` }}
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between gap-1 mt-1.5 text-[9.5px] font-mono text-slate-500">
                          <span>{benchmark.dailyMatrix[0]?.dateLabel}</span>
                          <span>
                            Ort: %
                            {(
                              benchmark.dailyMatrix.reduce(
                                (s, r) =>
                                  s +
                                  (benchMode === 'walk_forward'
                                    ? r.rates.bilimsel_wf
                                    : r.rates.bilimsel),
                                0
                              ) / Math.max(1, benchmark.dailyMatrix.length)
                            ).toFixed(1)}
                          </span>
                          <span>
                            {benchmark.dailyMatrix[benchmark.dailyMatrix.length - 1]?.dateLabel}
                          </span>
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Öğrenilen Ağırlıklar (Başlangıca Göre) */}
                  <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                          Öğrenilen ağırlıklar (
                          {benchMode === 'walk_forward'
                            ? 'Walk-Forward Son 7 Gün, başlangıca göre'
                            : 'Klasik, başlangıca göre'}
                          )
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          L2 düzenli koşullu logit güncellemesiyle her bir sinyalin başlangıç önsel ağırlığından gerçek öğrenilen farkı
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const weightsToApply =
                            benchMode === 'walk_forward'
                              ? benchmark.walkForwardLiveFeatureWeights
                              : benchmark.classicLiveFeatureWeights;
                          onApplyCalibratedSettings({
                            ...currentSettings,
                            ...report.calibratedSettings,
                            simulationLuckPct: currentSettings.simulationLuckPct,
                            learnedFeatureWeights: weightsToApply,
                            learnedWeightSource: benchMode,
                          });
                          setAppliedBanner(true);
                          window.setTimeout(() => setAppliedBanner(false), 3500);
                        }}
                        className="neu-btn min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold text-emerald-800 inline-flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {benchMode === 'walk_forward'
                            ? 'Son 7 Gün WF Ağırlıklarını Canlıya Uygula'
                            : 'Klasik Ağırlıkları Canlıya Uygula'}
                        </span>
                      </button>
                    </div>

                    <div className="neu-inset rounded-xl p-3.5 grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-2.5">
                      {(benchMode === 'walk_forward'
                        ? benchmark.learnedWeightsWalkForward
                        : benchmark.learnedWeightsClassic
                      ).map((fw) => {
                        const pct = Math.min(100, Math.max(2, (Math.abs(fw.learnedWeight) / 0.95) * 100));
                        const isNegWeight = fw.learnedWeight < 0;
                        const deltaPositive = fw.delta > 0.001;
                        const deltaNegative = fw.delta < -0.001;
                        return (
                          <div
                            key={fw.key}
                            className="grid grid-cols-[minmax(130px,1.3fr)_1fr_auto] items-center gap-2.5 text-xs"
                          >
                            <span className="text-slate-800 font-medium truncate" title={fw.label}>
                              {fw.label}
                            </span>
                            <div className="relative h-2 rounded-full bg-slate-300/65 overflow-visible">
                              <div
                                className={`h-full rounded-full ${
                                  isNegWeight ? 'bg-amber-600' : 'bg-rose-700'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                              <span
                                className={`absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-white/80 ${
                                  isNegWeight ? 'bg-amber-700' : 'bg-rose-700'
                                }`}
                                style={{ left: `calc(${Math.min(96, pct)}% - 5px)` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] font-bold tabular-nums whitespace-nowrap text-right min-w-[92px]">
                              <span className="text-slate-900">
                                {fw.learnedWeight.toFixed(2)}
                              </span>{' '}
                              <span
                                className={
                                  deltaPositive
                                    ? 'text-emerald-700'
                                    : deltaNegative
                                      ? 'text-rose-700'
                                      : 'text-slate-500'
                                }
                              >
                                ({fw.delta >= 0 ? '+' : ''}
                                {fw.delta.toFixed(2)})
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Pist Standartları (Hipodrom × Pist × Irk × Mesafe) */}
                  {benchmark.trackStandards.length > 0 && (
                    <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-2.5">
                      <div>
                        <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                          Pist standartları (hipodrom × pist × ırk × mesafe)
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          Resmi sonuçlar ve at geçmişlerinden, aynı mesafede en az 3 kayıtla hesaplanır; örneklem arşivle birlikte büyür. Koşu geneli son 800 atlara yazılmaz. Son 600 için doğrulanmış ata özel veri bulunmuyor. Yeşil/kırmızı puan bu ortalamalara göre verilir.
                        </p>
                      </div>
                      <div className="overflow-x-auto max-h-[380px] overflow-y-auto neu-inset rounded-xl p-2.5">
                        <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
                          <thead className="text-[11px] text-slate-500 border-b border-slate-300/60 font-sans sticky top-0 bg-inherit">
                            <tr>
                              <th className="py-1.5 pr-3 font-semibold">Hipodrom</th>
                              <th className="py-1.5 px-2 font-semibold">Pist</th>
                              <th className="py-1.5 px-2 font-semibold">Irk</th>
                              <th className="py-1.5 px-2 font-semibold">Mesafe</th>
                              <th className="py-1.5 px-2 text-right font-semibold">Koşu</th>
                              <th className="py-1.5 px-2 text-right font-semibold">100m ort. sn</th>
                              <th className="py-1.5 pl-2 text-right font-semibold">Son 800 ort.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-300/40">
                            {benchmark.trackStandards.map((row) => (
                              <tr
                                key={`${row.hippodrome}-${row.surface}-${row.breed}-${row.distanceMeters}`}
                                className="hover:bg-white/25"
                              >
                                <td className="py-1.5 pr-3 font-sans font-bold text-slate-900 whitespace-nowrap">
                                  {row.hippodrome}
                                </td>
                                <td className="py-1.5 px-2 font-sans text-slate-700 whitespace-nowrap">
                                  {row.surface}
                                </td>
                                <td className="py-1.5 px-2 font-sans text-slate-700 whitespace-nowrap">
                                  {row.breed}
                                </td>
                                <td className="py-1.5 px-2 text-slate-800">{row.distanceMeters}</td>
                                <td className="py-1.5 px-2 text-right text-slate-700">
                                  {row.raceCount}
                                </td>
                                <td className="py-1.5 px-2 text-right font-bold text-slate-900 whitespace-nowrap">
                                  {row.mean100mSec.toFixed(2)} ±{row.std100mSec.toFixed(2)}
                                </td>
                                <td className="py-1.5 pl-2 text-right text-slate-500">
                                  {row.meanSon800Sec !== null ? row.meanSon800Sec.toFixed(2) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}

              {/* Cold-Start Readiness Matrix */}
              {summary && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                        Soğuk Başlangıç &amp; Katman Hazırlık Durumu
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Yeterli koşu toplanmayan katmanlar otomatik olarak önsel (prior) ile havuzlanır
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                        summary.calibrationReady
                          ? 'bg-emerald-600/15 text-emerald-800'
                          : 'bg-amber-500/20 text-amber-900'
                      }`}
                    >
                      {summary.calibrationReady ? 'Terfi Eşiği Hazır (n≥300)' : 'Soğuk Başlangıç Koruması'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {summary.readinessGroups.map((rg) => {
                      const pct = Math.min(100, Math.round((rg.currentRaces / rg.requiredRaces) * 100));
                      return (
                        <div key={rg.group} className="neu-inset rounded-xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-bold text-slate-900 truncate">{rg.label}</span>
                            <span
                              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                rg.ready ? 'bg-emerald-600/15 text-emerald-800' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {rg.ready ? 'Hazır' : `w=${rg.poolingWeight}`}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-300/70 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${rg.ready ? 'bg-emerald-600' : 'bg-blue-600'}`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-600 tabular-nums">
                            {rg.currentRaces} / {rg.requiredRaces} koşu
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Changes Card */}
              <CalibrationChangesCard
                report={report}
                calibrationLocked={calibrationLocked}
                lockedAtMs={calibrationLockedAt}
              />

              {/* "Neden Değişti?" Parameter Diffs + Lock/Unlock */}
              {summary && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                        <SlidersHorizontal className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                        <span>Neden Değişti? (Parametre Farkları &amp; Kilit Kontrolü)</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Doğrulama log-loss değerini iyileştirmeyen parametreler otomatik olarak geri alınır.
                      </p>
                    </div>
                    {summary.revertedParams.length > 0 && (
                      <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-900">
                        {summary.revertedParams.length} parametre geri alındı
                      </span>
                    )}
                  </div>

                  {/* Serbest vs Kilitli Açıklaması */}
                  <div className="neu-inset rounded-xl p-3 text-xs text-slate-700 leading-relaxed grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex items-start gap-2">
                      <Unlock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" strokeWidth={2.2} />
                      <div>
                        <strong className="text-slate-900">Serbest Ne Demek?</strong>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Sonraki kalibrasyonlarda sistem gerçek yarış sonuçlarından öğrenerek bu ayarı daha iyi değerlere güncelleyebilir.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Lock className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" strokeWidth={2.2} />
                      <div>
                        <strong className="text-slate-900">Kilitli Ne İşe Yarar?</strong>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Bu ayar sabitlenir; otomatik kalibrasyon bu parametreye dokunmaz ve mevcut değeriniz aynen korunur.
                        </p>
                      </div>
                    </div>
                  </div>

                  {summary.paramChanges.length === 0 ? (
                    <div className="neu-inset rounded-xl p-3.5 text-xs text-slate-600">
                      Bu doğrulama penceresinde önsel (prior) parametrelerden sapmayı haklı çıkaran istatistiksel iyileşme görülmedi — mevcut parametreler korundu.
                    </div>
                  ) : (
                    <div className="overflow-x-auto neu-inset rounded-xl p-2.5">
                      <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
                        <thead className="text-[11px] text-slate-500 border-b border-slate-300/60 font-sans">
                          <tr>
                            <th className="py-1.5 pr-3">Parametre</th>
                            <th className="py-1.5 pr-3 text-right">Önce</th>
                            <th className="py-1.5 pr-3 text-right">Sonra</th>
                            <th className="py-1.5 pr-3 text-right">Geri Alınırsa ΔLL</th>
                            <th className="py-1.5 pr-3">Açıklama</th>
                            <th className="py-1.5 text-right">Durum</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300/40">
                          {summary.paramChanges.map((ch) => {
                            const isLocked = lockedKeys.has(ch.key);
                            return (
                              <tr key={ch.key}>
                                <td className="py-2 pr-3 font-sans font-bold text-slate-900" title={ch.key}>
                                  {getParamTurkishTitle(ch.key)}
                                </td>
                                <td className="py-2 pr-3 text-right text-slate-600">
                                  {formatParamNumber(ch.from)}
                                </td>
                                <td className="py-2 pr-3 text-right font-bold text-emerald-700">
                                  {formatParamNumber(ch.to)}
                                </td>
                                <td className="py-2 pr-3 text-right text-slate-700">
                                  {ch.deltaLogLossIfReverted !== null
                                    ? `+${ch.deltaLogLossIfReverted.toFixed(5)}`
                                    : '-'}
                                </td>
                                <td className="py-2 pr-3 font-sans text-[11px] text-slate-600">{ch.reason}</td>
                                <td className="py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleParamLock(ch.key)}
                                    title={
                                      isLocked
                                        ? 'Kilitli: kalibrasyon bu değeri değiştirmez'
                                        : 'Serbest: kalibrasyon veriye göre bu değeri güncelleyebilir'
                                    }
                                    className={`inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg text-[10.5px] font-sans font-bold ${
                                      isLocked ? 'neu-btn-active' : 'neu-btn text-slate-700'
                                    }`}
                                  >
                                    {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                                    <span>{isLocked ? 'Kilitli' : 'Serbest'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* Olasılık Kalibrasyonu & Walk-Forward Doğrulama */}
              <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                      <TrendingUp className="w-4 h-4 text-blue-700 shrink-0" strokeWidth={2.2} />
                      <span>Proper Scoring Rules &amp; Walk-Forward Doğrulama</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Kalibrasyon yalnızca Log Loss ve olasılık doğruluğuna göre yapılır — kupon kârına veya Top-1 oranına göre değil
                    </p>
                  </div>
                  <div className="font-mono text-xs font-bold text-slate-800 tabular-nums">
                    Öğrenilen Sıcaklık T={(report.calibrationTemperature ?? 0.92).toFixed(2)}
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="neu-inset rounded-xl p-3">
                    <div className="text-[10.5px] font-semibold text-slate-500">Log Loss (Düşük İyi)</div>
                    <div className="font-mono text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {report.beforeMetrics.logLoss?.toFixed(3) ?? '-'} →{' '}
                      <span className="text-emerald-700">
                        {report.afterMetrics.logLoss?.toFixed(3) ?? '-'}
                      </span>
                    </div>
                    {typeof report.marketBaselineMetrics?.logLoss === 'number' && (
                      <div className="font-mono text-[10.5px] text-slate-600 mt-0.5 tabular-nums">
                        AGF Piyasa: {report.marketBaselineMetrics.logLoss.toFixed(3)}
                      </div>
                    )}
                  </div>

                  <div className="neu-inset rounded-xl p-3">
                    <div className="text-[10.5px] font-semibold text-slate-500">Brier Score</div>
                    <div className="font-mono text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {report.beforeMetrics.brierScore?.toFixed(3) ?? '-'} →{' '}
                      <span className="text-emerald-700">
                        {report.afterMetrics.brierScore?.toFixed(3) ?? '-'}
                      </span>
                    </div>
                    {typeof report.marketBaselineMetrics?.brierScore === 'number' && (
                      <div className="font-mono text-[10.5px] text-slate-600 mt-0.5 tabular-nums">
                        AGF Piyasa: {report.marketBaselineMetrics.brierScore.toFixed(3)}
                      </div>
                    )}
                  </div>

                  <div className="neu-inset rounded-xl p-3">
                    <div className="text-[10.5px] font-semibold text-slate-500">Kalibrasyon Sapması (ECE)</div>
                    <div className="font-mono text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      %{report.beforeMetrics.ecePct?.toFixed(1) ?? '-'} →{' '}
                      <span className="text-blue-700">
                        %{report.afterMetrics.ecePct?.toFixed(1) ?? '-'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">Tahmin - gerçekleşme farkı</div>
                  </div>

                  <div className="neu-inset rounded-xl p-3">
                    <div className="text-[10.5px] font-semibold text-slate-500">Sıralama Skoru (MRR)</div>
                    <div className="font-mono text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {report.beforeMetrics.mrr?.toFixed(3) ?? '-'} →{' '}
                      <span className="text-emerald-700">
                        {report.afterMetrics.mrr?.toFixed(3) ?? '-'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">1.000 = her koşuda tam isabet</div>
                  </div>
                </div>

                {report.walkForwardFolds && report.walkForwardFolds.length > 0 && (
                  <div className="neu-inset rounded-xl p-3 space-y-2 overflow-x-auto">
                    <div className="text-xs font-bold text-slate-900">
                      Kronolojik Walk-Forward Katmanları (Veri Sızıntısız Test)
                    </div>
                    <table className="w-full text-[11px] text-left border-collapse font-mono tabular-nums">
                      <thead className="text-slate-500 border-b border-slate-300/60">
                        <tr>
                          <th className="py-1.5 pr-2 font-semibold">Kat</th>
                          <th className="py-1.5 pr-2 font-semibold font-sans">Eğitim / Test Aralığı</th>
                          <th className="py-1.5 pr-2 text-right font-semibold">Koşu</th>
                          <th className="py-1.5 pr-2 text-right font-semibold">Test LL / AGF</th>
                          <th className="py-1.5 pr-2 text-right font-semibold">1. %</th>
                          <th className="py-1.5 text-right font-semibold">İlk-3 Kaps.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300/40 text-slate-800">
                        {report.walkForwardFolds.map((fold) => (
                          <tr key={fold.foldIndex}>
                            <td className="py-1.5 pr-2 font-bold">F{fold.foldIndex}</td>
                            <td className="py-1.5 pr-2 font-sans text-slate-700">
                              {fold.trainDatesLabel} → {fold.testDatesLabel}
                            </td>
                            <td className="py-1.5 pr-2 text-right">{fold.testRaceCount}</td>
                            <td className="py-1.5 pr-2 text-right">
                              <span
                                className={
                                  fold.testLogLoss <= fold.marketLogLoss
                                    ? 'font-bold text-emerald-700'
                                    : 'text-slate-800'
                                }
                              >
                                {fold.testLogLoss.toFixed(3)}
                              </span>
                              <span className="text-slate-500"> / {fold.marketLogLoss.toFixed(3)}</span>
                            </td>
                            <td className="py-1.5 pr-2 text-right">%{fold.top1WinRatePct.toFixed(1)}</td>
                            <td className="py-1.5 text-right">%{fold.top3CoveragePct.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {report.engine2Backtest && (
                  <div className="neu-inset rounded-xl p-3.5 space-y-3 border border-indigo-400/35">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-display text-xs sm:text-sm font-extrabold text-slate-900">
                          Engine 2.0 Kronolojik Walk-Forward Performans &amp; Simüle Bahis Metrikleri
                        </h4>
                        <p className="text-[11px] text-slate-600">
                          Sızıntı korumalı kronolojik test ({report.engine2Backtest.totalRaces} koşu ·{' '}
                          {report.engine2Backtest.evaluatedRunners} safkan · Denetlenen geçmiş:{' '}
                          {report.engine2Backtest.leakageCheckedCount} · İhlal: 0)
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[10.5px] font-extrabold px-2.5 py-1 rounded-lg ${
                          report.engine2Backtest.calibrationStatus === 'calibrated'
                            ? 'bg-emerald-600/15 text-emerald-800'
                            : 'bg-amber-500/20 text-amber-900'
                        }`}
                      >
                        {report.engine2Backtest.calibrationStatus === 'calibrated'
                          ? 'Kalibre Hazır'
                          : `research_only (< ${report.engine2Backtest.minSamplesThreshold} koşu)`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
                      <div className="bg-white/70 rounded-lg p-2">
                        <div className="font-sans text-[10px] text-slate-500">Top-1 / İlk 3 %</div>
                        <div className="font-extrabold text-slate-900 mt-0.5">
                          %{report.engine2Backtest.top1RatePct.toFixed(1)} / %{report.engine2Backtest.top3RatePct.toFixed(1)}
                        </div>
                      </div>
                      <div className="bg-white/70 rounded-lg p-2">
                        <div className="font-sans text-[10px] text-slate-500">LogLoss / Brier / ECE</div>
                        <div className="font-extrabold text-slate-900 mt-0.5">
                          {report.engine2Backtest.logLoss.toFixed(3)} · {report.engine2Backtest.brierScore.toFixed(3)} · %{report.engine2Backtest.ecePct.toFixed(1)}
                        </div>
                      </div>
                      <div className="bg-white/70 rounded-lg p-2">
                        <div className="font-sans text-[10px] text-slate-500">Düz / Değer Win ROI</div>
                        <div
                          className={`font-extrabold mt-0.5 ${
                            report.engine2Backtest.valueWinRoiPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {report.engine2Backtest.flatWinRoiPct >= 0 ? '+' : ''}
                          {report.engine2Backtest.flatWinRoiPct.toFixed(1)}% /{' '}
                          {report.engine2Backtest.valueWinRoiPct >= 0 ? '+' : ''}
                          {report.engine2Backtest.valueWinRoiPct.toFixed(1)}%
                        </div>
                      </div>
                      <div className="bg-white/70 rounded-lg p-2">
                        <div className="font-sans text-[10px] text-slate-500">Maks. Düşüş (Drawdown)</div>
                        <div className="font-extrabold text-slate-900 mt-0.5">
                          %{report.engine2Backtest.maxDrawdownPct.toFixed(1)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {(report.promotionGate || report.bootstrapCI) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                    {report.promotionGate && (
                      <div className="neu-inset rounded-xl p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" strokeWidth={2.2} />
                            <span>Champion / Challenger Kapısı</span>
                          </span>
                          <span
                            className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${
                              report.promotionGate.promoted
                                ? 'bg-emerald-600/15 text-emerald-800'
                                : 'bg-amber-600/15 text-amber-900'
                            }`}
                          >
                            {report.promotionGate.promoted ? 'Champion Yayınlandı' : 'research_only'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 leading-relaxed">
                          {report.promotionGate.reason}
                        </p>
                      </div>
                    )}

                    {report.bootstrapCI && (
                      <div className="neu-inset rounded-xl p-3 space-y-1.5 font-mono tabular-nums">
                        <div className="font-sans text-xs font-bold text-slate-900">
                          Blok Bootstrap %95 Güven Aralığı (n={report.bootstrapCI.resamples})
                        </div>
                        <div className="text-[11px] text-slate-700">
                          ΔLL (Önceki − Yeni):{' '}
                          <strong className={report.bootstrapCI.ci95VsPrev[0] > 0 ? 'text-emerald-700' : 'text-slate-900'}>
                            {report.bootstrapCI.meanDeltaLogLossVsPrev >= 0 ? '+' : ''}
                            {report.bootstrapCI.meanDeltaLogLossVsPrev.toFixed(4)}
                          </strong>{' '}
                          <span className="text-slate-500">
                            [{report.bootstrapCI.ci95VsPrev[0].toFixed(4)}, {report.bootstrapCI.ci95VsPrev[1].toFixed(4)}]
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-700">
                          ΔLL (AGF − Yeni):{' '}
                          <strong className={report.bootstrapCI.ci95VsMarket[0] > 0 ? 'text-emerald-700' : 'text-slate-900'}>
                            {report.bootstrapCI.meanDeltaLogLossVsMarket >= 0 ? '+' : ''}
                            {report.bootstrapCI.meanDeltaLogLossVsMarket.toFixed(4)}
                          </strong>{' '}
                          <span className="text-slate-500">
                            [{report.bootstrapCI.ci95VsMarket[0].toFixed(4)}, {report.bootstrapCI.ci95VsMarket[1].toFixed(4)}]
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SUB-TAB 2: GÜVENİRLİK & SEGMENT */}
          {activeSubTab === 'guvenirlik' && (
            <div className="space-y-4">
              {/* 5-Bin Reliability Curve */}
              {report.calibrationCurveBuckets && report.calibrationCurveBuckets.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                      Güvenilirlik Eğrisi (5 Olasılık Dilimi)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tahmin edilen olasılık ile gerçekleşen kazanma oranının uyumu
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 font-mono tabular-nums">
                    {report.calibrationCurveBuckets.map((b) => (
                      <div key={b.rangeLabel} className="neu-inset rounded-xl p-3 space-y-1">
                        <div className="text-xs font-extrabold text-slate-900">{b.rangeLabel}</div>
                        <div className="text-[11px] text-slate-600">
                          Tahmin: <strong>%{b.predictedAvgPct.toFixed(1)}</strong>
                        </div>
                        <div className="text-[11px] text-emerald-700">
                          Gerçek: <strong>%{b.actualWinRatePct.toFixed(1)}</strong>
                        </div>
                        <div className="text-[10px] text-slate-500">n={b.sampleCount}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Segment Calibration Report */}
              {summary && summary.segments.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                      Pist &amp; Mesafe Segment Karnesi (Hiyerarşik Küçültme)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Küçük örneklemli segmentler genel modele doğru küçültülür; aşırı güvenli veya zayıf segmentler işaretlenir
                    </p>
                  </div>

                  <div className="overflow-x-auto neu-inset rounded-xl p-2.5">
                    <table className="w-full text-xs text-left border-collapse font-mono tabular-nums">
                      <thead className="text-[11px] text-slate-500 border-b border-slate-300/60 font-sans">
                        <tr>
                          <th className="py-1.5 pr-3">Boyut</th>
                          <th className="py-1.5 pr-3">Segment</th>
                          <th className="py-1.5 pr-3 text-right">n</th>
                          <th className="py-1.5 pr-3 text-right">Log Loss</th>
                          <th className="py-1.5 pr-3 text-right">Eğim</th>
                          <th className="py-1.5 pr-3 text-right">Küçültülmüş Eğim</th>
                          <th className="py-1.5 text-right">Durum</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-300/40">
                        {summary.segments.map((seg, i) => {
                          const badge = SEGMENT_FLAG_BADGE[seg.flag] || SEGMENT_FLAG_BADGE.OK;
                          return (
                            <tr key={`${seg.dimension}-${seg.segment}-${i}`}>
                              <td className="py-2 pr-3 font-sans text-slate-600">{seg.dimension}</td>
                              <td className="py-2 pr-3 font-sans font-bold text-slate-900">{seg.segment}</td>
                              <td className="py-2 pr-3 text-right">{seg.n}</td>
                              <td className="py-2 pr-3 text-right font-bold text-slate-800">
                                {seg.logLoss.toFixed(3)}
                              </td>
                              <td className="py-2 pr-3 text-right">{seg.slope.toFixed(2)}</td>
                              <td className="py-2 pr-3 text-right font-bold text-blue-800">
                                {seg.shrunkSlope.toFixed(2)}
                              </td>
                              <td className="py-2 text-right font-sans">
                                <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* High-Surprisal Error Clusters */}
              {summary && summary.surpriseErrorClusters.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                      Yüksek Şaşkınlık (Surprisal) Hata Kümeleri
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Modelin düşük olasılık verip kaybettiği koşulların ortak küme analizi
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {summary.surpriseErrorClusters.map((c) => (
                      <div key={c.cluster} className="neu-inset rounded-xl p-3 space-y-1">
                        <div className="font-display text-xs font-extrabold text-slate-900">
                          {c.cluster}
                        </div>
                        <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                          n={c.raceCount} · Ort. Kayıp {c.meanSurprisal.toFixed(3)} · Lift{' '}
                          <strong className={c.lift > 1.15 ? 'text-rose-700' : 'text-slate-800'}>
                            {c.lift.toFixed(2)}x
                          </strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Failure Reasons */}
              {report.failureReasons && report.failureReasons.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3.5">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                      <span>Tahminler Neden Sapıyor? (Kök Neden Tespiti)</span>
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {report.failureReasons.map((reason) => (
                      <div key={reason.id} className="neu-inset rounded-xl p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-display text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                            {reason.title}
                          </span>
                          <span className="font-mono text-[11px] font-extrabold px-2 py-0.5 rounded-lg bg-rose-600/15 text-rose-800 tabular-nums shrink-0">
                            {reason.count} koşu · %{reason.sharePct}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">{reason.explanation}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* SUB-TAB 3: ABLATION & DRIFT */}
          {activeSubTab === 'ablation' && (
            <div className="space-y-4">
              {summary && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                      Parametre Grubu Ablasyonu (Bileşen Katkı Testi)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Her grup nötrleştirildiğinde doğrulama kaybı ne kadar bozuluyor? Faydasız veya zararlı gruplar budanmaya adaydır.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {summary.ablations.map((ab) => {
                      const cls =
                        ab.verdict === 'USEFUL'
                          ? 'bg-emerald-600/15 text-emerald-800'
                          : ab.verdict === 'HARMFUL'
                            ? 'bg-rose-600/15 text-rose-800'
                            : 'bg-amber-500/20 text-amber-900';
                      const label =
                        ab.verdict === 'USEFUL'
                          ? 'Faydalı'
                          : ab.verdict === 'HARMFUL'
                            ? 'Zararlı (Budama Adayı)'
                            : 'Faydasız (Budama Adayı)';
                      return (
                        <div key={ab.group} className="neu-inset rounded-xl p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-display text-xs sm:text-sm font-bold text-slate-900">
                              {ab.label}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${cls}`}>
                              {label}
                            </span>
                          </div>
                          <div className="font-mono text-xs text-slate-700 tabular-nums">
                            ΔLL (Nötr − Aktif):{' '}
                            <strong className={ab.deltaLoss > 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              {ab.deltaLoss >= 0 ? '+' : ''}
                              {ab.deltaLoss.toFixed(4)}
                            </strong>
                          </div>
                          <div className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                            %95 CI: [{ab.lo.toFixed(4)}, {ab.hi.toFixed(4)}]
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Drift Monitoring: PSI + Page-Hinkley */}
              <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                  Dağılım Kayması &amp; Canlı Alarm (PSI + Standartlaştırılmış Page–Hinkley)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="neu-inset rounded-xl p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">PSI Olasılık Dağılım Kayması</span>
                      <span
                        className={`font-mono text-xs font-extrabold px-2 py-0.5 rounded-lg tabular-nums ${
                          (summary?.drift.psiScore ?? report.psiDriftScore ?? 0) > 0.25
                            ? 'bg-rose-600/15 text-rose-800'
                            : (summary?.drift.psiScore ?? report.psiDriftScore ?? 0) >= 0.1
                              ? 'bg-amber-500/20 text-amber-900'
                              : 'bg-emerald-600/15 text-emerald-800'
                        }`}
                      >
                        PSI {(summary?.drift.psiScore ?? report.psiDriftScore ?? 0).toFixed(3)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      &lt; 0.10 sakin · 0.10–0.25 izle · &gt; 0.25 belirgin kayma.
                    </p>
                  </div>

                  {summary && (
                    <div className="neu-inset rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">Page–Hinkley Çevrim-İçi Kayıp Alarmı</span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${
                            summary.drift.pageHinkleyAlarm
                              ? 'bg-rose-600/15 text-rose-800'
                              : 'bg-emerald-600/15 text-emerald-800'
                          }`}
                        >
                          {summary.drift.pageHinkleyAlarm ? 'ALARM TETİKLENDİ' : 'Stabil'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                        Maks Z-istatistiği: {summary.drift.pageHinkleyMaxStat.toFixed(2)} (Eşik h=20)
                        {summary.drift.pageHinkleyAlarmIndex !== null
                          ? ` · Koşu #${summary.drift.pageHinkleyAlarmIndex}`
                          : ''}
                      </p>
                    </div>
                  )}
                </div>

                {report.segmentTemperatures && Object.keys(report.segmentTemperatures).length > 0 && (
                  <div className="neu-inset rounded-xl p-3 space-y-1.5">
                    <div className="text-xs font-bold text-slate-900">Segment Bazlı Sıcaklık (T)</div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-700 tabular-nums">
                      {Object.entries(report.segmentTemperatures).map(([seg, temp]) => (
                        <span key={seg} className="px-2 py-0.5 rounded bg-white/75 border border-slate-300/60">
                          {seg}: T={temp.toFixed(2)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SUB-TAB 4: ÖZ-DENETİM & SÜRÜM */}
          {activeSubTab === 'audit' && (
            <div className="space-y-4">
              {/* Anti-Leakage Audits */}
              {summary && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                      <span>Öz-Denetim (Anti-Sızıntı &amp; Tekrarlanabilirlik Kapıları)</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Placebo veya zaman-kaydırma testi pozitif çıkarsa aday terfisi otomatik olarak bloke edilir
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="neu-inset rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">1. Placebo Sızıntı Testi</span>
                        <span
                          className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${
                            summary.antiLeakAudit.placeboPassed
                              ? 'bg-emerald-600/15 text-emerald-800'
                              : 'bg-rose-600/15 text-rose-800'
                          }`}
                        >
                          {summary.antiLeakAudit.placeboPassed ? 'GEÇTİ' : 'SIZINTI'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                        Karıştırılmış kazanan CI: [{summary.antiLeakAudit.placeboDiffLo.toFixed(4)},{' '}
                        {summary.antiLeakAudit.placeboDiffHi.toFixed(4)}]
                      </p>
                    </div>

                    <div className="neu-inset rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">2. Zaman-Kaydırma Testi</span>
                        <span
                          className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${
                            summary.antiLeakAudit.timeShiftPassed
                              ? 'bg-emerald-600/15 text-emerald-800'
                              : 'bg-rose-600/15 text-rose-800'
                          }`}
                        >
                          {summary.antiLeakAudit.timeShiftPassed ? 'GEÇTİ' : 'SIZINTI'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                        Gelecek sızıntı kazancı: {summary.antiLeakAudit.timeShiftGain.toFixed(4)}
                      </p>
                    </div>

                    <div className="neu-inset rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">3. Kanarya Tekrarlanabilirlik</span>
                        <span
                          className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${
                            summary.antiLeakAudit.canaryPassed
                              ? 'bg-emerald-600/15 text-emerald-800'
                              : 'bg-rose-600/15 text-rose-800'
                          }`}
                        >
                          {summary.antiLeakAudit.canaryPassed ? 'DOĞRULANDI' : 'HATALI'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-mono truncate">
                        Hash: {summary.antiLeakAudit.canaryHash}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* Lockbox & Mode Controls & JSON Export/Import */}
              <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {/* Lockbox */}
                  {summary && (
                    <div className="neu-inset rounded-xl p-3.5 space-y-2 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <Lock className="w-3.5 h-3.5 text-slate-700" strokeWidth={2.2} />
                            <span>Kilit Kutu (Seçimden İzole Holdout)</span>
                          </span>
                          <span className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                            {summary.lockbox.daysHeldOut} Gün · {summary.lockbox.raceCount} Koşu
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Tarih Aralığı: <span className="font-mono">{summary.lockbox.datesLabel}</span>. Bu günler parametre seçiminde hiç kullanılmaz.
                        </p>
                        {summary.lockbox.openedQuarterly && summary.lockbox.logLoss !== null && (
                          <div className="font-mono text-xs font-bold text-slate-900 pt-1 tabular-nums">
                            Kilit Kutu LogLoss: {summary.lockbox.logLoss.toFixed(4)}{' '}
                            {summary.lockbox.marketLogLoss !== null
                              ? `(AGF: ${summary.lockbox.marketLogLoss.toFixed(4)}) · ${summary.lockbox.verdict}`
                              : ''}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={running || summary.lockbox.raceCount === 0}
                        onClick={() => onRunCalibration(daysTarget, { openLockboxNow: true })}
                        className="neu-btn min-h-[38px] px-3 rounded-xl text-xs font-bold text-slate-800 hover:text-rose-700 disabled:opacity-50"
                      >
                        {summary.lockbox.openedQuarterly
                          ? 'Kilit Kutuyu Yeniden Değerlendir'
                          : 'Kilit Kutuyu Aç (Çeyreklik Doğrula)'}
                      </button>
                    </div>
                  )}

                  {/* Engine & Control Mode + JSON Export/Import */}
                  <div className="neu-inset rounded-xl p-3.5 space-y-3">
                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-slate-900">Kontrol Modu</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'auto', label: 'Otomatik' },
                            { id: 'approved', label: 'Onaylı' },
                            { id: 'suggest_only', label: 'Yalnız Öner' },
                            { id: 'locked', label: 'Kilitli' },
                          ] as const
                        ).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleControlModeChange(c.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                              (currentSettings.controlMode || 'approved') === c.id
                                ? 'neu-btn-active'
                                : 'neu-btn text-slate-700'
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-slate-900">Puanlama Motoru Modu</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'selfcal', label: 'SelfCal' },
                            { id: 'v3', label: 'V4 Temel' },
                            { id: 'legacy', label: 'Klasik' },
                            { id: 'compare', label: 'Karşılaştır' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleEngineModeChange(m.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                              (currentSettings.engineMode || 'selfcal') === m.id
                                ? 'neu-btn-active'
                                : 'neu-btn text-slate-700'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-300/60">
                      <button
                        type="button"
                        onClick={handleExportParams}
                        className="neu-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-800 inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Dışa Aktar JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportOpen((prev) => !prev)}
                        className="neu-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-800 inline-flex items-center gap-1"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>İçe Aktar JSON</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetToPriors}
                        className="neu-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-rose-700 inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Önsele Sıfırla</span>
                      </button>
                    </div>

                    {paramActionMsg && (
                      <div className="text-[11px] font-bold text-emerald-700">{paramActionMsg}</div>
                    )}

                    {importOpen && (
                      <div className="space-y-2 pt-1">
                        <textarea
                          rows={4}
                          value={importText}
                          onChange={(e) => setImportText(e.target.value)}
                          placeholder='{"paramOverrides": { ... }}'
                          className="w-full rounded-xl p-2 font-mono text-[11px] bg-white/80 border border-slate-300 text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={handleImportParams}
                          className="neu-btn-emerald px-3 py-1.5 rounded-lg text-xs font-bold"
                        >
                          Doğrula ve Uygula
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* SUB-TAB 5: DNA & KOŞULAR */}
          {activeSubTab === 'dna' && (
            <div className="space-y-4">
              {report.winningTraits && report.winningTraits.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3.5">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                      <Target className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={2.2} />
                      <span>Son {report.daysAnalyzed} Gün İlk-4 Kazanan Özellikleri</span>
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {report.winningTraits.map((trait) => {
                      const positive = trait.edgePct > 0;
                      return (
                        <div key={trait.id} className="neu-inset rounded-xl p-3.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-display text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                              {trait.label}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-extrabold px-2 py-0.5 rounded-lg tabular-nums shrink-0 ${
                                positive
                                  ? 'bg-emerald-600/15 text-emerald-800'
                                  : 'bg-slate-500/15 text-slate-700'
                              }`}
                            >
                              {positive ? `+${trait.edgePct}%` : `${trait.edgePct}%`} Fark
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-700">
                            <span>
                              İlk 4: <strong className="text-emerald-700">%{trait.top4RatePct}</strong>
                            </span>
                            <span>
                              Diğer: <strong>%{trait.restRatePct}</strong>
                            </span>
                            <span className="text-slate-500">{trait.top4Count} at</span>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-relaxed">{trait.description}</p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {report.bulletinMatches && report.bulletinMatches.length > 0 && (
                <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div>
                      <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                        <Sparkles className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                        <span>Bugünkü Bültende DNA Eşleşmeleri</span>
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(
                        [
                          { id: 'all', label: `Tümü (${report.bulletinMatches.length})` },
                          {
                            id: 'surprise',
                            label: `Sürpriz Değer (${
                              report.bulletinMatches.filter((m) =>
                                m.agfPct > 0 ? m.agfPct < 15 : m.ganyan >= 5.5
                              ).length
                            })`,
                          },
                        ] as Array<{ id: 'all' | 'surprise'; label: string }>
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          onClick={() => setMatchFilter(tab.id)}
                          className={`min-h-[38px] sm:min-h-[34px] px-3 rounded-xl text-xs font-semibold transition ${
                            matchFilter === tab.id ? 'neu-btn-active' : 'neu-btn text-slate-700'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredMatches.slice(0, 18).map((match, idx) => (
                      <article
                        key={`${match.hippodromeIndex}-${match.raceIndex}-${match.horseId}-${idx}`}
                        className="neu-inset rounded-xl p-3.5 space-y-2.5 flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-mono font-bold text-slate-500 truncate">
                                {match.hippodromeName} · {match.raceNumber}. Koşu ({match.raceTime})
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                <span className="font-mono text-xs font-extrabold px-1.5 py-0.5 rounded bg-slate-800 text-white shrink-0">
                                  #{match.startNumber}
                                </span>
                                <span className="font-display text-sm font-extrabold text-slate-900 truncate">
                                  {match.horseName}
                                </span>
                              </div>
                            </div>
                            <div className="font-mono text-xs font-extrabold px-2 py-0.5 rounded-lg bg-emerald-600/15 text-emerald-800 tabular-nums shrink-0">
                              %{match.matchStrength} Uyum
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {match.agfPct > 0 && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-600/10 text-blue-800">
                                AGF %{match.agfPct.toFixed(1)}
                              </span>
                            )}
                            {match.ganyan > 0 && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-900">
                                Gny {match.ganyan.toFixed(2)}
                              </span>
                            )}
                          </div>
                        </div>

                        {onNavigateToRace && (
                          <button
                            type="button"
                            onClick={() => onNavigateToRace(match.hippodromeIndex, match.raceIndex)}
                            className="neu-btn w-full min-h-[38px] px-3 rounded-xl text-xs font-bold text-slate-800 inline-flex items-center justify-center gap-1.5"
                          >
                            <span>Koşuya Git</span>
                            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* Factor Sensitivity */}
              <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-4">
                <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                  <TrendingUp className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                  <span>Kriter Hassasiyet Analizi &amp; Kalibre Edilmiş Ağırlıklar</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {report.factorStats.map((fs) => {
                    const deltaSign = fs.delta > 0 ? `+${fs.delta}` : `${fs.delta}`;
                    return (
                      <div key={fs.key} className="neu-inset rounded-xl p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-display text-xs sm:text-sm font-bold text-slate-900">
                            {fs.label}
                          </span>
                          <span
                            className={`font-mono text-xs font-extrabold px-2 py-0.5 rounded-lg tabular-nums shrink-0 ${
                              fs.delta > 0
                                ? 'bg-emerald-600/15 text-emerald-800'
                                : fs.delta < 0
                                  ? 'bg-amber-600/15 text-amber-800'
                                  : 'bg-slate-600/10 text-slate-700'
                            }`}
                          >
                            %{fs.previousWeight} → %{fs.calibratedWeight} ({deltaSign})
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-600">
                          <span>İlk-3 Ayrışma: +{fs.winnerEdge}%</span>
                          <span>Lider İlk-3 İsabet: %{fs.top3HitRatePct}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">{fs.rationale}</p>
                      </div>
                    );
                  })}
                </div>

                {report.insights.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {report.insights.map((ins, i) => (
                      <div
                        key={i}
                        className="neu-card-sm rounded-xl px-3.5 py-2.5 text-xs text-slate-700 flex items-start gap-2"
                      >
                        <Award className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" strokeWidth={2.2} />
                        <span>{ins}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Race-by-Race Audit */}
              <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                      <Sparkles className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.2} />
                      <span>Koşu Bazlı &quot;İlk 4 Neden Girdi?&quot; Raporu</span>
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Filter className="w-3.5 h-3.5 text-slate-500 mr-0.5 hidden sm:inline" strokeWidth={2.1} />
                    {(
                      [
                        { id: 'all', label: `Tümü (${report.raceAnalyses.length})` },
                        {
                          id: 'upset',
                          label: `Sürprizler (${report.raceAnalyses.filter((r) => r.winnerWasUpset).length})`,
                        },
                        { id: 'improved', label: 'İyileşenler' },
                      ] as Array<{ id: 'all' | 'upset' | 'improved'; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        onClick={() => setFilterMode(tab.id)}
                        className={`min-h-[40px] sm:min-h-[36px] px-3 rounded-xl text-xs font-semibold transition ${
                          filterMode === tab.id ? 'neu-btn-active' : 'neu-btn text-slate-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {filteredRaces.slice(0, 40).map((race) => (
                    <article key={race.id} className="neu-inset rounded-xl p-3 sm:p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/60 pb-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[11px] font-bold text-slate-500">
                              {race.dateFormatted}
                            </span>
                            <span className="font-display text-xs sm:text-sm font-extrabold text-slate-900">
                              {race.hippodromeName} {race.raceNumber}. Koşu
                            </span>
                            {race.winnerWasUpset && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-900">
                                Sürpriz
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            {race.distanceMeters}m {race.surface} · {race.raceType} ({race.runnerCount} safkan)
                          </div>
                        </div>

                        <div className="text-right text-[11px] font-mono shrink-0">
                          <div className="text-slate-600">
                            İlk-4 Kapsama:{' '}
                            <strong className="text-emerald-700">
                              {race.prevTop3CoverageCount}/3 → {race.calibratedTop3CoverageCount}/3
                            </strong>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {race.top3Finishers.map((fin, fIdx) => (
                          <div
                            key={`${race.id}-${fin.horseId || fin.startNumber}-${fin.officialRank}-${fIdx}`}
                            className="neu-card-sm rounded-lg p-2.5 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`w-5 h-5 rounded-md font-mono text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                                    fin.officialRank === 1
                                      ? 'bg-emerald-600 text-white'
                                      : fin.officialRank === 2
                                        ? 'bg-blue-600 text-white'
                                        : fin.officialRank === 3
                                          ? 'bg-amber-600 text-white'
                                          : 'bg-slate-600 text-white'
                                  }`}
                                >
                                  {fin.officialRank}.
                                </span>
                                <span className="font-mono text-xs font-bold text-slate-600">
                                  #{fin.startNumber}
                                </span>
                                <span className="font-display text-xs font-bold text-slate-900 truncate">
                                  {fin.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600 shrink-0">
                                {fin.ganyan > 0 && <span>Gny:{fin.ganyan.toFixed(2)}</span>}
                                {fin.agfPct > 0 && <span>AGF:%{fin.agfPct.toFixed(1)}</span>}
                                <span className="font-bold text-slate-800">
                                  Sıra: {fin.prevAlgoRank}.→{fin.calibratedAlgoRank}.
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
                              <span className="font-semibold text-rose-700">
                                Etken: {fin.dominantFactorLabel}
                              </span>
                              <span>·</span>
                              <span>{fin.topReasons.join(' · ')}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* Saved Model Versions & One-Click Rollback (shown on audit tab or before first report) */}
      {modelVersions.length > 0 && (!report || activeSubTab === 'audit') && (
        <section className="neu-card rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-extrabold text-slate-900">
                <History className="w-4 h-4 text-slate-700 shrink-0" strokeWidth={2.2} />
                <span>Kayıtlı Model Sürümleri &amp; Tek Tıkla Geri Alma</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Champion/Challenger geçmişi — aktif modeli önceki doğrulanmış sürüme geri döndürebilirsiniz
              </p>
            </div>
            {rollbackBanner && (
              <span className="text-xs font-bold text-emerald-700">{rollbackBanner}</span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {modelVersions.slice(0, 6).map((mv) => {
              const isActiveChampion =
                mv.status === 'champion' || (activeModelVersionId && mv.versionId === activeModelVersionId);
              const statusLabel =
                mv.status === 'champion'
                  ? 'Champion'
                  : mv.status === 'research_only'
                    ? 'Araştırma (Gated)'
                    : mv.status === 'rolled_back'
                      ? 'Geri Alındı'
                      : 'Challenger';
              return (
                <div key={mv.versionId} className="neu-inset rounded-xl p-3 space-y-2 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-extrabold text-slate-900 truncate">
                        {mv.versionId}
                      </span>
                      <span
                        className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg shrink-0 ${
                          mv.status === 'champion'
                            ? 'bg-emerald-600/15 text-emerald-800'
                            : mv.status === 'research_only'
                              ? 'bg-amber-600/15 text-amber-900'
                              : 'bg-slate-500/15 text-slate-700'
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-700 tabular-nums">
                      <span>n={mv.sampleCount} koşu</span>
                      <span>LL: {mv.afterLogLoss.toFixed(3)}</span>
                      <span>ECE: %{mv.ecePct.toFixed(1)}</span>
                      {typeof mv.psiDriftScore === 'number' && (
                        <span>PSI: {mv.psiDriftScore.toFixed(3)}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug line-clamp-2">
                      {mv.promotionReason}
                    </p>
                  </div>

                  {onRollbackVersion && (
                    <button
                      type="button"
                      disabled={Boolean(isActiveChampion)}
                      onClick={() => {
                        onRollbackVersion(mv.versionId);
                        setRollbackBanner(`${mv.versionId} aktif sürüme geri alındı.`);
                        window.setTimeout(() => setRollbackBanner(null), 3500);
                      }}
                      className={`min-h-[40px] w-full px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                        isActiveChampion
                          ? 'neu-inset-sm text-emerald-800 opacity-80 cursor-default'
                          : 'neu-btn text-slate-800 hover:text-rose-700'
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                      <span>{isActiveChampion ? 'Aktif Champion Sürüm' : 'Bu Sürüme Geri Dön'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Mandatory Honesty Footer */}
      <p className="text-center text-xs font-semibold text-slate-600 pb-2">
        Kalibrasyon, olasılıkların dürüstlüğünü ölçer; kazanma garantisi vermez.
      </p>
    </div>
  );
};

export default CalibrationPanel;
