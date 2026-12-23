import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Database,
  Dice5,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  Unlock,
} from 'lucide-react';
import {
  AlgorithmSettings,
  AlgorithmWeightKey,
  CalibrationReport,
  DEFAULT_ALGORITHM_SETTINGS,
  Hippodrome,
  ModelVersionEntry,
  ProviderMetaEntry,
  UiThemeMode,
} from '../types';
import type { CalibrationProgressDetail } from '../services/calibrationService';
import { getProviderRegistry } from '../services/providerContract';
import CalibrationChangesCard from './CalibrationChangesCard';
import CalibrationPanel from './CalibrationPanel';

interface AlgorithmSettingsPanelProps {
  settings: AlgorithmSettings;
  onChange: (next: AlgorithmSettings) => void;
  onReset: () => void;
  calibrationReport?: CalibrationReport | null;
  calibrationRunning?: boolean;
  calibProgressDetail?: CalibrationProgressDetail | null;
  calibrationProgress?: string;
  calibrationError?: string | null;
  activeBulletin?: Hippodrome[];
  modelVersions?: ModelVersionEntry[];
  activeModelVersionId?: string | null;
  lockedCount?: number;
  totalHippodromes?: number;
  onRunGlobalCalibration?: (days: number, opts?: { openLockboxNow?: boolean }) => void;
  onApplyCalibratedSettings?: (next: AlgorithmSettings) => void;
  onRollbackVersion?: (versionId: string) => void;
  onNavigateToRace?: (hippodromeIndex: number, raceIndex: number) => void;
  onUnlockAllBulletins?: () => void;
  onOpenCalibrationTab?: () => void;
  onOpenDashboard?: () => void;
  uiTheme?: UiThemeMode;
  onUiThemeChange?: (theme: UiThemeMode) => void;
  adminToken?: string | null;
  onAdminTokenChange?: (token: string | null) => void;
  publishedCalibAt?: number | null;
  publishStatusMsg?: string | null;
  onPublishGlobalCalibration?: (next?: AlgorithmSettings) => Promise<boolean> | void;
  calibrationLocked?: boolean;
  calibrationLockedAt?: number | null;
  onToggleCalibrationLock?: (locked: boolean) => Promise<void> | void;
}

interface PresetOption {
  id: string;
  name: string;
  desc: string;
  values: AlgorithmSettings;
}

const PRESETS: PresetOption[] = [
  {
    id: 'walk-forward',
    name: 'Walk-Forward (Bilimsel Model)',
    desc: '20 günlük Walk-Forward kalibrasyon, M3 Koşullu Logit ve Monte Carlo olasılık dengesini kullanır.',
    values: {
      ...DEFAULT_ALGORITHM_SETTINGS,
      engineMode: 'selfcal',
    },
  },
  {
    id: 'klasik',
    name: 'Klasik (Koşu Görme & Pist Standardı)',
    desc: '45+ gün ara sonrası 2./3. koşu, dinçlik, jokeyli idman ve şehir/pist/ırk/mesafe hız standardını öne alır.',
    values: {
      agfWeight: 14,
      formCloseWeight: 23,
      layoffTargetWeight: 16,
      speedGalopWeight: 21,
      handicapCityWeight: 16,
      synergyWeight: 10,
      simulationLuckPct: 20,
      softmaxTemperature: 0.88,
      agfCeilingPct: 14,
      surpriseSensitivity: 80,
      kosuGormeSensitivity: 86,
      gallopSharpnessWeight: 82,
      conditionFitSensitivity: 80,
      chalkPenaltyStrength: 72,
      engineMode: 'legacy',
    },
  },
];

interface WeightSliderConfig {
  key: AlgorithmWeightKey;
  title: string;
  detail: string;
  accent: string;
}

const WEIGHT_SLIDERS: WeightSliderConfig[] = [
  {
    key: 'agfWeight',
    title: 'AGF & Piyasa Temeli',
    detail: 'AGF1/AGF2 oranı ve AGF sırası (ganyan düşüşünden etkilenmez; tavan ayarı ile sınırlanır).',
    accent: 'accent-rose-600',
  },
  {
    key: 'formCloseWeight',
    title: 'Koşu Görmüşlük & Yakın Form',
    detail: 'Son 6 koşu ağırlığı, koşu görerek açılan safkanlar ve 1. ata yakın bitiriş tespiti.',
    accent: 'accent-emerald-600',
  },
  {
    key: 'layoffTargetWeight',
    title: 'Tarih Aralığı & 45+ Gün Hedef Döngüsü',
    detail: 'Koşu tarihleri arasındaki gün farkı (KGS), ara sonrası koşu görmüş hedef at analizi.',
    accent: 'accent-blue-600',
  },
  {
    key: 'speedGalopWeight',
    title: 'Geçmiş Derece (sn/100m) & TJK Galoplar',
    detail: 'Pist/mesafe düzeltmeli koşu dereceleri ve IdmanIstatistikleri gerçek galop süreleri.',
    accent: 'accent-amber-600',
  },
  {
    key: 'handicapCityWeight',
    title: 'Handikap (HP), Kilo Düşüşü & Şehir Değişimi',
    detail: 'Grup HP/kilo verimi, siklet avantajı ve farklı bir şehirden gelen safkan tespiti.',
    accent: 'accent-indigo-600',
  },
  {
    key: 'synergyWeight',
    title: 'Pist, Mesafe, Jokey & Takı Uyumu',
    detail: 'Bugünkü çim/kum/sentetik & zemin nemi uyumu, mesafe, jokey 20g formu ve takı uyumu.',
    accent: 'accent-slate-700',
  },
];

type AdvancedKnobKey =
  | 'agfCeilingPct'
  | 'surpriseSensitivity'
  | 'kosuGormeSensitivity'
  | 'gallopSharpnessWeight'
  | 'conditionFitSensitivity'
  | 'chalkPenaltyStrength';

interface AdvancedSliderConfig {
  key: AdvancedKnobKey;
  title: string;
  detail: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultValue: number;
  accent: string;
}

const ADVANCED_KNOB_SLIDERS: AdvancedSliderConfig[] = [
  {
    key: 'agfCeilingPct',
    title: 'AGF Piyasa Tavan Etkisi',
    detail: 'Yüksek AGF favorilerininModel B olasılığındaki maksimum ağırlık sınırı (düşürülünce sürprizler yükselir).',
    min: 5,
    max: 35,
    step: 1,
    unit: '%',
    defaultValue: 16,
    accent: 'accent-rose-600',
  },
  {
    key: 'surpriseSensitivity',
    title: 'Sürpriz / Düşük AGF Yükseltme',
    detail: 'Koşu görmüş, dereceli ve idmanlı düşük AGF atları İlk-1 / İlk-2 aday sırasına taşıma gücü.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
    defaultValue: 72,
    accent: 'accent-amber-600',
  },
  {
    key: 'kosuGormeSensitivity',
    title: 'Koşu Görmüşlük & Yakın Derece Hassasiyeti',
    detail: 'Ara dönüşü koşu görmüş, yakın farklarla veya iyi zamanla bitirmiş safkanların öncelik katsayısı.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
    defaultValue: 74,
    accent: 'accent-emerald-600',
  },
  {
    key: 'gallopSharpnessWeight',
    title: 'İdman / Galop Keskinliği',
    detail: 'Son galoplarda keskin 200m temposu (≤12.2 sn) ve çalışkan (Ç) işaretli idman etkisi.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
    defaultValue: 70,
    accent: 'accent-blue-600',
  },
  {
    key: 'conditionFitSensitivity',
    title: 'Şart, Kilo/HP & Zemin Nemi Uyumu',
    detail: 'Kilo avantajı, HP verimi, pist/mesafe ve zemin nemi uyumuna verilen ince ayar hassasiyeti.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
    defaultValue: 74,
    accent: 'accent-indigo-600',
  },
  {
    key: 'chalkPenaltyStrength',
    title: 'Şişkin Favori Düzeltme Gücü',
    detail: 'Temel performans kapılarını geçemeyen yüksek AGF favorilerine uygulanacak dengeleyici kırpma.',
    min: 0,
    max: 100,
    step: 2,
    unit: '',
    defaultValue: 62,
    accent: 'accent-slate-700',
  },
];

export const AlgorithmSettingsPanel: React.FC<AlgorithmSettingsPanelProps> = ({
  settings,
  onChange,
  onReset,
  calibrationReport = null,
  calibrationRunning = false,
  calibProgressDetail = null,
  calibrationProgress = '',
  calibrationError = null,
  activeBulletin = [],
  modelVersions = [],
  activeModelVersionId = null,
  lockedCount = 0,
  totalHippodromes = 0,
  onRunGlobalCalibration,
  onApplyCalibratedSettings,
  onRollbackVersion,
  onNavigateToRace,
  onUnlockAllBulletins,
  onOpenDashboard,
  uiTheme = 'neumorphic',
  onUiThemeChange,
  adminToken = null,
  onAdminTokenChange,
  publishedCalibAt = null,
  publishStatusMsg = null,
  onPublishGlobalCalibration,
  calibrationLocked = false,
  calibrationLockedAt = null,
  onToggleCalibrationLock,
}) => {
  const [settingsSubTab, setSettingsSubTab] = useState<'general' | 'admin'>('general');
  const [adminSubTab, setAdminSubTab] = useState<'scoring' | 'calibration'>('scoring');
  const [calibDays, setCalibDays] = useState<10 | 20>(20);

  // Admin authentication state (token kept strictly in React memory via parent)
  const [adminStatusLoading, setAdminStatusLoading] = useState<boolean>(false);
  const [adminConfigured, setAdminConfigured] = useState<boolean | null>(null);
  const [adminMode, setAdminMode] = useState<'default' | 'env' | 'claimed' | 'unconfigured'>('default');
  const [adminAuthenticated, setAdminAuthenticated] = useState<boolean>(false);
  const [passcodeInput, setPasscodeInput] = useState<string>('');
  const [passcodeConfirm, setPasscodeConfirm] = useState<string>('');
  const [showPasscode, setShowPasscode] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [providerList, setProviderList] = useState<ProviderMetaEntry[]>([]);

  const fetchAdminStatus = useCallback(async (tokenOverride?: string | null) => {
    setAdminStatusLoading(true);
    try {
      const tok = tokenOverride !== undefined ? tokenOverride : adminToken;
      const headers: Record<string, string> = {};
      if (tok) headers.Authorization = `Bearer ${tok}`;
      const resp = await fetch('/api/admin/status', { headers });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data) {
        setAdminConfigured(Boolean(data.configured));
        setAdminMode(
          data.mode === 'env' || data.mode === 'claimed' || data.mode === 'default'
            ? data.mode
            : 'unconfigured'
        );
        const authed = Boolean(data.authenticated);
        setAdminAuthenticated(authed);
        if (!authed && tok && onAdminTokenChange) {
          onAdminTokenChange(null);
        }
        if (authed) {
          setProviderList(getProviderRegistry());
        }
      }
    } catch {
      setAuthError('Yönetici oturum durumu şu an kontrol edilemedi.');
    } finally {
      setAdminStatusLoading(false);
    }
  }, [adminToken, onAdminTokenChange]);

  useEffect(() => {
    if (settingsSubTab === 'admin') {
      fetchAdminStatus();
    }
  }, [settingsSubTab, fetchAdminStatus]);

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passcodeInput.trim();
    if (trimmed.length < 4) {
      setAuthError('Şifre en az 4 karakter olmalıdır.');
      return;
    }
    if (trimmed !== passcodeConfirm.trim()) {
      setAuthError('Girilen şifreler birbiriyle eşleşmiyor.');
      return;
    }
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.token) {
        setAuthError(json?.error || 'Kurulum tamamlanamadı.');
        return;
      }
      setPasscodeInput('');
      setPasscodeConfirm('');
      onAdminTokenChange?.(json.token);
      setAdminConfigured(true);
      setAdminMode('claimed');
      setAdminAuthenticated(true);
      setProviderList(getProviderRegistry());
    } catch {
      setAuthError('Sunucuya ulaşılamadı.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setAuthError('Lütfen yönetici şifrenizi girin.');
      return;
    }
    setAuthBusy(true);
    try {
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.token) {
        setAuthError(json?.error || 'Şifre doğrulanamadı.');
        return;
      }
      setPasscodeInput('');
      onAdminTokenChange?.(json.token);
      setAdminAuthenticated(true);
      setProviderList(getProviderRegistry());
    } catch {
      setAuthError('Sunucuya bağlanılamadı.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogout = async () => {
    const tok = adminToken;
    onAdminTokenChange?.(null);
    setAdminAuthenticated(false);
    setPasscodeInput('');
    if (tok) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
      }).catch(() => {});
    }
  };

  const totalWeight = Math.max(
    1,
    settings.agfWeight +
      settings.formCloseWeight +
      settings.layoffTargetWeight +
      settings.speedGalopWeight +
      settings.handicapCityWeight +
      settings.synergyWeight
  );

  const handleWeightChange = (key: AlgorithmWeightKey, val: number) => {
    onChange({
      ...settings,
      [key]: val,
    });
  };

  const handleAdvChange = (key: AdvancedKnobKey | 'softmaxTemperature', val: number) => {
    onChange({
      ...settings,
      [key]: val,
    });
  };

  const isAllLocked = totalHippodromes > 0 && lockedCount >= totalHippodromes;
  const hasAnyLocked = lockedCount > 0;

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Sub-Tab Selector: Public Genel Ayarlar vs Protected Yönetici Paneli */}
      <section className="neu-card rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 font-display text-sm sm:text-lg font-extrabold text-slate-900">
            <SlidersHorizontal className="w-4 h-4 sm:w-5 sm:h-5 text-rose-600 shrink-0" strokeWidth={2.2} />
            <span>Görünüm &amp; Yönetici Ayarları</span>
          </h2>
          <p className="hidden sm:block text-xs text-slate-600 mt-0.5">
            Arayüz temasını seçebilirsiniz; puanlama ağırlıkları, koşu görme katsayıları ve kalibrasyon araçları şifreli Yönetici Paneli&apos;nde korunur.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 p-1 neu-inset-sm rounded-xl shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSettingsSubTab('general')}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              settingsSubTab === 'general' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={2.2} />
            <span>Genel Ayarlar</span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsSubTab('admin')}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              settingsSubTab === 'admin' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            {adminAuthenticated ? (
              <Unlock className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2.2} />
            ) : (
              <Lock className="w-3.5 h-3.5" strokeWidth={2.2} />
            )}
            <span>Yönetici Paneli</span>
          </button>
        </div>
      </section>

      {settingsSubTab === 'general' ? (
        <div className="space-y-4 sm:space-y-5">
          {/* Arayüz Teması & Tasarım Stili Seçici */}
          {onUiThemeChange && (
            <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-300/60 pb-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    <Layers className="w-3.5 h-3.5" strokeWidth={2.2} />
                    <span>Arayüz Tasarım Stili</span>
                  </div>
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 mt-0.5">
                    Görünüm Modunu Seçin
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Varsayılan ana arayüzü koruyabilir ya da yüksek kontrastlı Dieter Rams donanım paneli / güneş ışığına uygun E-Ink gazete bülteni moduna geçebilirsiniz.
                  </p>
                </div>
                <span className="neu-inset-sm px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold text-slate-700 self-start sm:self-auto shrink-0">
                  Aktif:{' '}
                  {uiTheme === 'rams'
                    ? 'Gece Stüdyo'
                    : uiTheme === 'eink'
                      ? 'Gazete Bülteni'
                      : 'Gündüz Paddock'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(
                  [
                    {
                      id: 'neumorphic' as UiThemeMode,
                      badge: 'Varsayılan · Açık & Sade',
                      title: 'Gündüz Paddock',
                      fontLabel: 'Plus Jakarta Sans + Inter',
                      fontClass: 'font-display',
                      bodyClass: 'font-sans',
                      desc: 'Göz yormayan yumuşak açık zemin, net kart sınırları ve dengeli bordo yarış vurguları.',
                      previewBg: '#edf0f5',
                      previewCard: '#f7f9fc',
                      previewText: '#172033',
                      previewAccent: '#b4234a',
                    },
                    {
                      id: 'rams' as UiThemeMode,
                      badge: 'Koyu Grafit · Gece Modu',
                      title: 'Gece Stüdyo',
                      fontLabel: 'DM Sans + Inter',
                      fontClass: 'font-grotesk',
                      bodyClass: 'font-sans',
                      desc: 'Sert siyah yerine yumuşak kömür grisi yüzeyler, düşük parlama ve sıcak bakır vurgularla rahat gece okuması.',
                      previewBg: '#14171c',
                      previewCard: '#1c2129',
                      previewText: '#e8edf4',
                      previewAccent: '#c86429',
                    },
                    {
                      id: 'eink' as UiThemeMode,
                      badge: 'Kağıt Dokusu · Editoryal',
                      title: 'Gazete Bülteni',
                      fontLabel: 'Newsreader + Inter',
                      fontClass: 'font-editorial',
                      bodyClass: 'font-serif',
                      desc: 'Sıcak fildişi kağıt zemini, zarif gazete başlıkları, İngiliz yarış yeşili ve yüksek okunabilirlik.',
                      previewBg: '#f6f1e7',
                      previewCard: '#fcfaf5',
                      previewText: '#22201d',
                      previewAccent: '#1e5638',
                    },
                  ]
                ).map((item) => {
                  const isSelected = uiTheme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUiThemeChange(item.id)}
                      className={`text-left rounded-2xl p-3.5 sm:p-4 transition-all flex flex-col justify-between gap-3 ${
                        isSelected
                          ? 'neu-btn-active ring-2 ring-amber-400/50'
                          : 'neu-card-sm hover:translate-y-[-1px]'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                              isSelected ? 'text-amber-300' : 'text-slate-500'
                            }`}
                          >
                            {item.badge}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 p-1 rounded-md border border-slate-400/35 shrink-0"
                            style={{ backgroundColor: item.previewBg }}
                            aria-hidden="true"
                          >
                            <span
                              className="w-3 h-3 rounded-sm"
                              style={{ backgroundColor: item.previewCard }}
                            />
                            <span
                              className="w-3 h-3 rounded-sm"
                              style={{ backgroundColor: item.previewText }}
                            />
                            <span
                              className="w-3 h-3 rounded-sm"
                              style={{ backgroundColor: item.previewAccent }}
                            />
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div
                            className={`${item.fontClass} text-base font-extrabold leading-snug ${
                              isSelected ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div
                            className={`font-mono text-[10px] font-semibold ${
                              isSelected ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {item.fontLabel}
                          </div>
                        </div>
                        <p
                          className={`${item.bodyClass} text-[12px] leading-relaxed ${
                            isSelected ? 'text-slate-200' : 'text-slate-600'
                          }`}
                        >
                          {item.desc}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-400/25 text-[11px] font-bold">
                        <span>{isSelected ? 'Seçili Tema' : 'Bu Temaya Geç'}</span>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Read-only System Status & User Guide (No editable algorithm settings for visitors) */}
          <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 sm:p-5 space-y-3 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 font-display text-sm font-bold text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={2.2} />
                <span>Korumalı Tahmin &amp; Bülten Sistemi</span>
              </h4>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono text-[10.5px] font-bold">
                <Lock className="w-3 h-3" strokeWidth={2.2} />
                <span>Ayarlar Korumalı</span>
              </span>
            </div>
            <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <li className="flex items-start gap-2">
                <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={2.2} />
                <span>
                  <strong className="text-white">At Detayı &amp; Koşu Yorumu:</strong> Program ve Dashboard üzerinde herhangi bir safkana tıklayarak son koşularını, idmanlarını ve detaylı yarış yorumunu inceleyebilirsiniz.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" strokeWidth={2.2} />
                <span>
                  <strong className="text-white">Altılı Şablonları &amp; GanyanBot:</strong> Ekonomik, Geniş ve Sürpriz Altılı kuponları ile GanyanBot yapay zeka analizleri tüm kullanıcılar için tutarlı biçimde sunulur.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Lock className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" strokeWidth={2.2} />
                <span>
                  <strong className="text-white">Dış Müdahaleye Kapalı Model:</strong> Puanlama ağırlıkları, koşu görme katsayıları ve kalibrasyon yalnızca yetkili Yönetici Paneli üzerinden değiştirilebilir.
                </span>
              </li>
            </ul>
          </div>
        </div>
      ) : !adminAuthenticated ? (
        /* PASSWORD-PROTECTED ADMIN GATE */
        <section className="neu-card rounded-2xl p-5 sm:p-7 max-w-xl mx-auto space-y-4">
          <div className="flex items-start gap-3 border-b border-slate-300/60 pb-3.5">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-amber-400" strokeWidth={2.2} />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                Korumalı Erişim
              </div>
              <h3 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
                {adminConfigured === false
                  ? 'Yönetici Paneli İlk Kurulum'
                  : 'Yönetici Paneli Girişi'}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                {adminConfigured === false
                  ? 'Henüz bir yönetici şifresi tanımlanmamış. Yayına vermeden önce bu alanı kilitlemek için en az 4 karakterli şifrenizi oluşturun.'
                  : 'Algoritma ağırlıkları, sürpriz katsayıları, global kalibrasyon kilidi ve sistem ayarlarına erişmek için yönetici şifrenizi girin.'}
              </p>
            </div>
          </div>

          {adminStatusLoading ? (
            <div className="neu-inset rounded-xl p-4 text-xs font-semibold text-slate-600">
              Yönetici güvenlik durumu kontrol ediliyor...
            </div>
          ) : adminConfigured === false ? (
            <form onSubmit={handleAdminSetupSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Yeni Yönetici Şifresi (En az 4 karakter)
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Örn: güçlü yönetici şifreniz"
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-white/95 border border-slate-300 text-sm font-semibold text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label="Şifreyi Göster veya Gizle"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Şifreyi Onayla
                </label>
                <input
                  type={showPasscode ? 'text' : 'password'}
                  value={passcodeConfirm}
                  onChange={(e) => setPasscodeConfirm(e.target.value)}
                  placeholder="Şifreyi tekrar girin"
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/95 border border-slate-300 text-sm font-semibold text-slate-900"
                />
              </div>

              {authError && (
                <div className="neu-inset-sm rounded-xl px-3 py-2 text-xs font-bold text-rose-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full neu-btn-accent min-h-[44px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4" strokeWidth={2.2} />
                <span>{authBusy ? 'Şifre Oluşturuluyor...' : 'Şifreyi Kaydet ve Yönetici Panelini Aç'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminLoginSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Yönetici Şifresi
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Yönetici şifrenizi girin"
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-white/95 border border-slate-300 text-sm font-semibold text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label="Şifreyi Göster veya Gizle"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authError && (
                <div className="neu-inset-sm rounded-xl px-3 py-2 text-xs font-bold text-rose-700">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full neu-btn-accent min-h-[44px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Unlock className="w-4 h-4" strokeWidth={2.2} />
                <span>{authBusy ? 'Doğrulanıyor...' : 'Yönetici Paneline Giriş Yap'}</span>
              </button>
            </form>
          )}
        </section>
      ) : (
        /* AUTHENTICATED ADMIN CONTROLS */
        <div className="space-y-4 sm:space-y-6">
          {/* Active Admin Session Strip + Admin Workspace Switcher */}
          <section className="neu-card-sm rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.3} />
              <span className="font-extrabold text-slate-900">Yönetici Oturumu Açık</span>
              <span className="text-slate-500">
                ({adminMode === 'env' ? 'Ortam Şifresi' : 'Sunucu Hash Korumalı'})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
                <button
                  type="button"
                  onClick={() => setAdminSubTab('scoring')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    adminSubTab === 'scoring' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Puanlama &amp; Koşu Görme</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdminSubTab('calibration')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    adminSubTab === 'calibration' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Kalibrasyon &amp; Bülten Kilidi</span>
                </button>
              </div>

              {onPublishGlobalCalibration && (
                <button
                  type="button"
                  disabled={calibrationRunning}
                  onClick={() => void onPublishGlobalCalibration(settings)}
                  className="neu-btn-emerald min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                  <span>Tüm Kullanıcılara Yayınla</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleAdminLogout}
                className="neu-btn min-h-[36px] px-3 rounded-xl text-xs font-bold text-rose-700 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>Yönetici Çıkışı</span>
              </button>
            </div>
          </section>

          {adminSubTab === 'calibration' ? (
            <div className="space-y-4 sm:space-y-6">
              {/* Gelişmiş Global Kalibrasyon & Tüm Bültenler Sabitleme Paneli */}
              {onRunGlobalCalibration && (
                <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-300/60 pb-4">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
                        <Compass className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                        <span>Gelişmiş Global Kalibrasyon &amp; Tüm Bülten Kilidi</span>
                      </div>
                      <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900">
                        Tek Kalibrasyonla Tüm Hipodrom Bültenlerini Sabitle
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                        Kalibrasyon bugünkü tüm bültenlere ortak uygulanır. Kalibre edildikten sonra Altılı şablonları ve yarış puanları sabitlenir.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
                        <button
                          type="button"
                          disabled={calibrationRunning}
                          onClick={() => setCalibDays(10)}
                          className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                            calibDays === 10 ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          10 Gün
                        </button>
                        <button
                          type="button"
                          disabled={calibrationRunning}
                          onClick={() => setCalibDays(20)}
                          className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold transition-colors ${
                            calibDays === 20 ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                          }`}
                        >
                          20 Gün
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={calibrationRunning}
                        onClick={() => onRunGlobalCalibration(calibDays)}
                        className="neu-btn-accent min-h-[44px] px-4 sm:px-5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-65 whitespace-nowrap"
                      >
                        <Compass className={`w-4 h-4 shrink-0 ${calibrationRunning ? 'animate-spin' : ''}`} strokeWidth={2.2} />
                        <span>
                          {calibrationRunning
                            ? 'Tüm Bültenler Kalibre Ediliyor...'
                            : hasAnyLocked
                              ? `${calibDays} Gün Yeniden Kalibre Et & Sabitle`
                              : `${calibDays} Gün Kalibre Et & Tümünü Sabitle`}
                        </span>
                      </button>

                      {hasAnyLocked && onUnlockAllBulletins && (
                        <button
                          type="button"
                          disabled={calibrationRunning}
                          onClick={onUnlockAllBulletins}
                          className="neu-btn min-h-[44px] px-3.5 rounded-xl text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                        >
                          <Unlock className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                          <span>Kilidi Aç</span>
                        </button>
                      )}
                      {onOpenDashboard && (
                        <button
                          type="button"
                          onClick={onOpenDashboard}
                          className="neu-btn min-h-[44px] px-3.5 rounded-xl text-xs font-bold text-slate-700 hover:text-emerald-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <span>Panele Dön</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(publishStatusMsg || publishedCalibAt) && (
                    <div className="neu-inset-sm rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-emerald-800">
                        {publishStatusMsg ||
                          'Aktif kalibrasyon tüm kullanıcılar için sunucuda yayında.'}
                      </span>
                      {publishedCalibAt && (
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                          Son Yayın:{' '}
                          {new Date(publishedCalibAt).toLocaleString('tr-TR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                  )}

                  {calibrationRunning && (
                    <div className="neu-inset rounded-xl p-3.5 sm:p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900">
                          {calibProgressDetail?.stepLabel || 'Kalibrasyon Çalışıyor'}
                          {calibProgressDetail?.currentDateLabel ? ` · ${calibProgressDetail.currentDateLabel}` : ''}
                        </span>
                        <span className="font-mono font-extrabold text-rose-700 tabular-nums">
                          %{calibProgressDetail?.progressPct ?? 12}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-lg bg-slate-300/70 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-rose-600 via-amber-500 to-emerald-600 transition-all duration-300"
                          style={{ width: `${Math.max(6, calibProgressDetail?.progressPct ?? 12)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
                        <span className="font-sans">{calibProgressDetail?.message || calibrationProgress}</span>
                        {calibProgressDetail && (
                          <span>
                            {calibProgressDetail.daysScanned}/{calibProgressDetail.daysTarget} Gün ·{' '}
                            {calibProgressDetail.racesCollected} Koşu
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="neu-inset-sm rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {hasAnyLocked || calibrationLocked ? (
                          <Lock className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.3} />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" strokeWidth={2.2} />
                        )}
                        <div className="min-w-0">
                          <div className="text-[10.5px] font-semibold text-slate-500">
                            Kalibrasyon &amp; Bülten Kilidi
                          </div>
                          <div className="text-xs font-extrabold text-slate-900 truncate">
                            {calibrationLocked
                              ? `Kalibrasyon Kilitli · Sabit (${lockedCount}/${totalHippodromes})`
                              : isAllLocked
                                ? `Tüm Bültenler Sabit (${lockedCount}/${totalHippodromes})`
                                : hasAnyLocked
                                  ? `Kısmi Kilit (${lockedCount}/${totalHippodromes})`
                                  : 'Serbest (Anlık Güncellenir)'}
                          </div>
                        </div>
                      </div>
                      {onToggleCalibrationLock && (
                        <button
                          type="button"
                          disabled={calibrationRunning}
                          onClick={() => void onToggleCalibrationLock(!calibrationLocked)}
                          className="neu-btn px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold text-slate-700 hover:text-rose-700 shrink-0"
                        >
                          {calibrationLocked ? 'Kilidi Aç' : 'Kilitle'}
                        </button>
                      )}
                    </div>

                    <div className="neu-inset-sm rounded-xl px-3.5 py-2.5">
                      <div className="text-[10.5px] font-semibold text-slate-500">Analiz Edilen Örneklem</div>
                      <div className="font-mono text-xs font-extrabold text-slate-900 tabular-nums mt-0.5">
                        {calibrationReport
                          ? `${calibrationReport.daysAnalyzed} Gün · ${calibrationReport.totalRacesAnalyzed} Koşu`
                          : `${calibDays} Günlük Hedef`}
                      </div>
                    </div>

                    <div className="neu-inset-sm rounded-xl px-3.5 py-2.5">
                      <div className="text-[10.5px] font-semibold text-slate-500">LogLoss &amp; İlk-3 Kapsama</div>
                      <div className="font-mono text-xs font-extrabold text-emerald-800 tabular-nums mt-0.5">
                        {calibrationReport
                          ? `LL ${calibrationReport.afterMetrics.logLoss ?? '-'} · Top3 %${calibrationReport.afterMetrics.top3CoveragePct}`
                          : `Sıcaklık T=${(settings.softmaxTemperature ?? 0.90).toFixed(2)}`}
                      </div>
                    </div>

                    <div className="neu-inset-sm rounded-xl px-3.5 py-2.5">
                      <div className="text-[10.5px] font-semibold text-slate-500">Sürpriz Tabela Yakalama</div>
                      <div className="font-mono text-xs font-extrabold text-amber-800 tabular-nums mt-0.5">
                        {calibrationReport?.upsetTop4HitRatePct !== undefined
                          ? `%${calibrationReport.upsetTop4HitRatePct} (AGF Tavan %${settings.agfCeilingPct ?? 16})`
                          : `AGF Tavan %${settings.agfCeilingPct ?? 16} · Sürpriz ${settings.surpriseSensitivity ?? 72}`}
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {calibrationReport && (
                <CalibrationChangesCard
                  report={calibrationReport}
                  isGloballyLocked={hasAnyLocked}
                  calibrationLocked={calibrationLocked}
                  lockedAtMs={calibrationLockedAt}
                  compact
                />
              )}

              {onRunGlobalCalibration && onApplyCalibratedSettings && (
                <CalibrationPanel
                  currentSettings={settings}
                  report={calibrationReport}
                  running={calibrationRunning}
                  progressMsg={calibrationProgress}
                  progressDetail={calibProgressDetail}
                  errorMsg={calibrationError}
                  activeBulletin={activeBulletin}
                  modelVersions={modelVersions}
                  activeModelVersionId={activeModelVersionId}
                  onRunCalibration={onRunGlobalCalibration}
                  onApplyCalibratedSettings={onApplyCalibratedSettings}
                  onRollbackVersion={onRollbackVersion}
                  onNavigateToRace={onNavigateToRace}
                  onOpenDashboard={onOpenDashboard}
                  adminAuthenticated={true}
                  publishedCalibAt={publishedCalibAt}
                  publishStatusMsg={publishStatusMsg}
                  onPublishGlobalCalibration={onPublishGlobalCalibration}
                  calibrationLocked={calibrationLocked}
                  calibrationLockedAt={calibrationLockedAt}
                  onToggleCalibrationLock={onToggleCalibrationLock}
                />
              )}
            </div>
          ) : (
            <div className="space-y-4 sm:space-y-6">
              {calibrationLocked && (
                <div className="neu-inset rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs border border-emerald-600/30">
                  <div className="flex items-center gap-2 text-emerald-900 font-bold">
                    <Lock className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.3} />
                    <span>
                      Kalibrasyon kilitli — yeni bir kalibrasyon yapılana kadar bu ağırlık ve koşu görme değerleri sabit korunur.
                    </span>
                  </div>
                  {onToggleCalibrationLock && (
                    <button
                      type="button"
                      onClick={() => void onToggleCalibrationLock(false)}
                      className="neu-btn px-3 py-1.5 rounded-lg text-[11px] font-extrabold text-amber-800 hover:text-rose-700 inline-flex items-center gap-1 shrink-0"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Düzenlemek İçin Kilidi Aç</span>
                    </button>
                  )}
                </div>
              )}
              {(publishStatusMsg || publishedCalibAt) && (
                <div className="neu-inset-sm rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-800">
                    {publishStatusMsg ||
                      'Yaptığınız puanlama ve koşu görme değişikliklerini sağ üstteki "Tüm Kullanıcılara Yayınla" ile tüm ziyaretçilere dağıtabilirsiniz.'}
                  </span>
                  {publishedCalibAt && (
                    <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                      Son Yayın:{' '}
                      {new Date(publishedCalibAt).toLocaleString('tr-TR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
              )}

              {/* Admin-Only Coupon Unit Price & Simulation Luck */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="neu-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        <Target className="w-3.5 h-3.5" strokeWidth={2.2} />
                        <span>Kupon Maliyet Hesabı</span>
                      </div>
                      <h3 className="font-display text-sm font-bold text-slate-900 mt-0.5">
                        Altılı Birim Fiyatı (₺)
                      </h3>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Tüm Altılı şablonlarının kombinasyon sayısı bu birim fiyatla çarpılarak TL tutarı gösterilir.
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-emerald-700 neu-inset-sm px-2.5 py-1 rounded-lg tabular-nums shrink-0">
                      {(settings.altiliUnitPrice ?? 1.25).toFixed(2)} ₺
                    </span>
                  </div>

                  <div className="neu-inset rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0.1}
                        max={100}
                        step={0.05}
                        value={settings.altiliUnitPrice ?? 1.25}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          if (!Number.isFinite(parsed)) return;
                          const clamped = Math.min(100, Math.max(0.1, Number(parsed.toFixed(2))));
                          onChange({ ...settings, altiliUnitPrice: clamped });
                        }}
                        aria-label="Altılı Birim Fiyatı TL"
                        className="w-28 px-3 py-1.5 rounded-lg bg-white/90 border border-slate-300 font-mono text-sm font-extrabold text-slate-900 tabular-nums"
                      />
                      <span className="text-xs font-semibold text-slate-600 font-mono tabular-nums">
                        100 Kmb = {((settings.altiliUnitPrice ?? 1.25) * 100).toLocaleString('tr-TR', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        ₺
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[0.5, 1.25, 2.0, 5.0].map((preset) => {
                        const active = Math.abs((settings.altiliUnitPrice ?? 1.25) - preset) < 0.01;
                        return (
                          <button
                            key={`unit-${preset}`}
                            type="button"
                            onClick={() => onChange({ ...settings, altiliUnitPrice: preset })}
                            className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold tabular-nums ${
                              active ? 'neu-btn-active' : 'neu-btn text-slate-700'
                            }`}
                          >
                            {preset.toFixed(2)} ₺
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                      <Dice5 className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>3D Yarış Gerçekçiliği</span>
                    </div>
                    <h3 className="font-display text-sm font-bold text-slate-900 mt-0.5">
                      Simülasyon Şans Faktörü (±%)
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Her koşu başlangıcında safkanın algoritma puanının üzerine seçilen oranda rastgele günlük form/şans dalgalanması eklenir.
                    </p>
                  </div>

                  <div className="neu-inset rounded-xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-slate-700">Aktif Şans Aralığı</span>
                      <span className="font-mono text-lg font-extrabold text-amber-700 tabular-nums">
                        ±%{settings.simulationLuckPct}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      step={1}
                      value={settings.simulationLuckPct}
                      onChange={(e) =>
                        onChange({ ...settings, simulationLuckPct: Number(e.target.value) })
                      }
                      className="w-full h-3 sm:h-2 bg-amber-300/70 rounded-lg cursor-pointer accent-amber-600"
                    />
                    <div className="flex justify-between text-[10px] font-mono text-slate-600 mt-1.5">
                      <span>%0 (Saf Puan)</span>
                      <span>%20 (Gerçekçi)</span>
                      <span>%30 (Sürprizli)</span>
                    </div>
                  </div>
                </div>
              </div>

          {/* Header & Presets */}
          <section className="neu-card rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-300/60 pb-4">
              <div>
                <h2 className="inline-flex items-center gap-2 font-display text-base sm:text-lg font-extrabold text-slate-900">
                  <SlidersHorizontal className="w-5 h-5 text-rose-600 shrink-0" strokeWidth={2.2} />
                  <span>Çekirdek Puanlama Algoritması &amp; Motor Kontrolleri</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Bu ayarlar yalnızca yönetici oturumundan değiştirilebilir; serbest modda değişiklikler anında tüm koşulara uygulanır.
                </p>
              </div>
              <button
                onClick={onReset}
                className="neu-btn min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl text-slate-700 text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5 self-start"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
                <span>Varsayılana Sıfırla</span>
              </button>
            </div>

            <div className="mt-4">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                <Layers className="w-3.5 h-3.5 text-slate-500" strokeWidth={2.2} />
                <span>Hazır Strateji Şablonları</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                {PRESETS.map((preset) => {
                  const isActive =
                    settings.agfWeight === preset.values.agfWeight &&
                    settings.formCloseWeight === preset.values.formCloseWeight &&
                    settings.layoffTargetWeight === preset.values.layoffTargetWeight &&
                    settings.speedGalopWeight === preset.values.speedGalopWeight &&
                    settings.handicapCityWeight === preset.values.handicapCityWeight &&
                    settings.synergyWeight === preset.values.synergyWeight &&
                    (settings.agfCeilingPct ?? 16) === (preset.values.agfCeilingPct ?? 16);

                  return (
                    <button
                      key={preset.id}
                      onClick={() =>
                        onChange({
                          ...preset.values,
                          altiliUnitPrice: settings.altiliUnitPrice,
                          engineMode: preset.values.engineMode || settings.engineMode || 'selfcal',
                          controlMode: settings.controlMode,
                          paramOverrides: settings.paramOverrides,
                          lockedParamKeys: settings.lockedParamKeys,
                        })
                      }
                      className={`p-3.5 rounded-xl text-left transition min-h-[76px] ${
                        isActive ? 'neu-btn-active' : 'neu-btn text-slate-900'
                      }`}
                    >
                      <div className={`font-display text-xs sm:text-sm font-bold ${isActive ? 'text-white' : 'text-slate-900'}`}>
                        {preset.name}
                      </div>
                      <p className={`text-[11px] mt-1 leading-relaxed ${isActive ? 'text-slate-300' : 'text-slate-600'}`}>
                        {preset.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-300/60 grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="neu-inset rounded-xl p-3 space-y-2">
                <div className="text-xs font-bold text-slate-900">Puanlama Motoru Modu</div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'selfcal', label: 'SelfCal (Önerilen)' },
                      { id: 'v3', label: 'V4 Temel' },
                      { id: 'legacy', label: 'Klasik Ağırlık' },
                      { id: 'compare', label: 'Karşılaştır' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChange({ ...settings, engineMode: m.id })}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                        (settings.engineMode || 'selfcal') === m.id
                          ? 'neu-btn-active'
                          : 'neu-btn text-slate-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="neu-inset rounded-xl p-3 space-y-2">
                <div className="text-xs font-bold text-slate-900">Kalibrasyon Kontrol Modu</div>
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
                      onClick={() => onChange({ ...settings, controlMode: c.id })}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                        (settings.controlMode || 'approved') === c.id
                          ? 'neu-btn-active'
                          : 'neu-btn text-slate-700'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Hassas Değerleme & Sürpriz Yakalama Kriterleri */}
          <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-300/60 pb-3">
              <div>
                <h3 className="inline-flex items-center gap-1.5 font-display text-sm sm:text-base font-bold text-slate-900">
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.2} />
                  <span>Hassas Değerleme &amp; Sürpriz Yakalama Kriterleri</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Düşük AGF’li ancak koşu görmüş, dereceli, idmanlı ve şartı uyan atların İlk-1 / İlk-2 sırasına tırmanma hassasiyetini yönetir.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-slate-700 neu-inset-sm px-3 py-1 rounded-lg tabular-nums shrink-0 self-start sm:self-auto">
                T={(settings.softmaxTemperature ?? 0.90).toFixed(2)} · AGF Tavan %{settings.agfCeilingPct ?? 16}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {ADVANCED_KNOB_SLIDERS.map((knob) => {
                const val = settings[knob.key] ?? knob.defaultValue;
                return (
                  <div key={knob.key} className="neu-inset rounded-xl p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        {knob.title}
                      </span>
                      <span className="font-mono text-xs font-extrabold text-slate-900 neu-card-sm px-2.5 py-0.5 rounded-lg tabular-nums shrink-0">
                        {knob.unit}
                        {val}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 mb-2.5">{knob.detail}</p>
                    <input
                      type="range"
                      min={knob.min}
                      max={knob.max}
                      step={knob.step}
                      value={val}
                      onChange={(e) => handleAdvChange(knob.key, Number(e.target.value))}
                      className={`w-full h-3 sm:h-2 bg-slate-300/70 rounded-lg cursor-pointer ${knob.accent}`}
                    />
                  </div>
                );
              })}

              <div className="neu-inset rounded-xl p-3.5 md:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xs sm:text-sm font-bold text-slate-900">
                    Olasılık Keskinliği (Softmax Sıcaklık T)
                  </span>
                  <span className="font-mono text-xs font-extrabold text-slate-900 neu-card-sm px-2.5 py-0.5 rounded-lg tabular-nums shrink-0">
                    T={(settings.softmaxTemperature ?? 0.90).toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-1 mb-2.5">
                  Düşük T (0.65–0.85) güçlü sinyallerde favori ayrımını keskinleştirir; yüksek T (1.05–1.35) sürpriz adaylara daha dengeli olasılık payı bırakır.
                </p>
                <input
                  type="range"
                  min={0.55}
                  max={1.45}
                  step={0.05}
                  value={settings.softmaxTemperature ?? 0.90}
                  onChange={(e) => handleAdvChange('softmaxTemperature', Number(e.target.value))}
                  className="w-full h-3 sm:h-2 bg-slate-300/70 rounded-lg cursor-pointer accent-rose-600"
                />
              </div>
            </div>
          </section>

          {/* 6 Weight Sliders */}
          <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4 sm:space-y-5">
            <div className="flex items-center justify-between border-b border-slate-300/60 pb-3">
              <h3 className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0" strokeWidth={2.2} />
                <span>Kriter Ağırlıkları (Otomatik %100 Normalize Edilir)</span>
              </h3>
              <span className="font-mono text-xs text-slate-600 tabular-nums shrink-0 ml-2">
                Toplam: {totalWeight}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
              {WEIGHT_SLIDERS.map((item) => {
                const rawVal = settings[item.key];
                const normalizedPct = Math.round((rawVal / totalWeight) * 100);
                return (
                  <div key={item.key} className="neu-inset rounded-xl p-3 sm:p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        {item.title}
                      </span>
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <span className="font-mono text-[11px] sm:text-xs text-slate-600 tabular-nums">
                          {rawVal}
                        </span>
                        <span className="font-mono text-xs font-extrabold text-slate-900 neu-card-sm px-2 py-0.5 rounded-lg tabular-nums">
                          %{normalizedPct}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 mb-2.5">{item.detail}</p>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      step={1}
                      value={rawVal}
                      onChange={(e) => handleWeightChange(item.key, Number(e.target.value))}
                      className={`w-full h-3 sm:h-2 bg-slate-300/70 rounded-lg cursor-pointer ${item.accent}`}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Sanitized Data Service Health (Admin-Only, No Upstream URLs Exposed) */}
          <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-300/60 pb-2.5">
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-900">
                <Database className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
                <span>Sunucu Korumalı Veri Kanalları Özeti</span>
              </div>
              <button
                type="button"
                onClick={() => setProviderList(getProviderRegistry())}
                className="neu-btn px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-700"
              >
                Yenile
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {providerList.map((prov) => (
                <div key={prov.id} className="neu-inset rounded-xl p-3 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-display text-xs font-extrabold text-slate-900">
                      {prov.name}
                    </span>
                    <span className="font-mono text-[10px] font-bold text-emerald-700 shrink-0">
                      {prov.status}
                    </span>
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {prov.endpointPattern}
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">{prov.note}</p>
                </div>
              ))}
            </div>
          </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AlgorithmSettingsPanel;
