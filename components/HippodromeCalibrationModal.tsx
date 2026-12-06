import React from 'react';
import {
  AlertCircle,
  Check,
  Compass,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { CalibrationReport, Hippodrome } from '../types';
import { CalibrationProgressDetail } from '../services/calibrationService';
import { LockedHippodromeRecord } from '../services/localDb';
import CalibrationChangesCard from './CalibrationChangesCard';

export type CalibrationModalStage = 'prompt' | 'running' | 'completed' | 'error';

interface HippodromeCalibrationModalProps {
  hippodrome: Hippodrome;
  stage: CalibrationModalStage;
  progressDetail: CalibrationProgressDetail | null;
  errorMsg: string | null;
  lockedRecord: LockedHippodromeRecord | null;
  report: CalibrationReport | null;
  onStartCalibrateAndLock: () => void;
  onSkipWithoutLock: () => void;
  onCloseAfterComplete: () => void;
}

const PIPELINE_STEPS: Array<{
  id: CalibrationProgressDetail['phase'];
  label: string;
  desc: string;
}> = [
  {
    id: 'scanning',
    label: '1. Son 20 Gün TJK Arşivi',
    desc: 'Tamamlanmış koşular ve resmi ilk-4 sonuçları toplanır',
  },
  {
    id: 'walk_forward',
    label: '2. Walk-Forward & M3 Logit',
    desc: 'Veri sızıntısız kronolojik katmanlarda model eğitilir',
  },
  {
    id: 'optimizing',
    label: '3. Kriter, Sıcaklık & GanyanBot AI',
    desc: '6 kriter ağırlıkları, hassas parametreler ve GanyanBot AI senkronize edilir',
  },
  {
    id: 'locking',
    label: '4. Geçmiş Zenginleştirme & Kilit',
    desc: 'Koşu geçmişleri yüklenir ve tahminler değiştirilemez şekilde kilitlenir',
  },
];

function getPhaseRank(phase?: CalibrationProgressDetail['phase']): number {
  if (phase === 'scanning') return 0;
  if (phase === 'walk_forward') return 1;
  if (phase === 'optimizing' || phase === 'done') return 2;
  if (phase === 'locking') return 3;
  return 0;
}

export const HippodromeCalibrationModal: React.FC<HippodromeCalibrationModalProps> = ({
  hippodrome,
  stage,
  progressDetail,
  errorMsg,
  lockedRecord,
  report,
  onStartCalibrateAndLock,
  onSkipWithoutLock,
  onCloseAfterComplete,
}) => {
  const activeRank = getPhaseRank(progressDetail?.phase);
  const pct = progressDetail?.progressPct ?? (stage === 'completed' ? 100 : 8);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${hippodrome.name} 20 Günlük Kalibrasyon`}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2.5 sm:p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto neu-card rounded-2xl p-4 sm:p-6 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-300/60 pb-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700">
              {stage === 'completed' ? (
                <Lock className="w-3.5 h-3.5 text-emerald-700" strokeWidth={2.3} />
              ) : (
                <Compass
                  className={`w-3.5 h-3.5 ${stage === 'running' ? 'animate-spin' : ''}`}
                  strokeWidth={2.3}
                />
              )}
              <span>
                {stage === 'completed'
                  ? '20 Günlük Kalibrasyon Tamamlandı & Kilitlendi'
                  : stage === 'running'
                    ? '20 Günlük Canlı Kalibrasyon Çalışıyor'
                    : 'Hipodrom Kalibrasyon Uyarısı'}
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 mt-0.5 truncate">
              {hippodrome.name} · {hippodrome.races.length} Koşu
            </h2>
          </div>

          {stage !== 'running' && (
            <button
              type="button"
              onClick={stage === 'completed' ? onCloseAfterComplete : onSkipWithoutLock}
              aria-label="Kapat"
              className="neu-btn w-10 h-10 rounded-xl flex items-center justify-center text-slate-700 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* STAGE 1: PROMPT */}
        {stage === 'prompt' && (
          <div className="space-y-4">
            <div className="neu-inset rounded-xl p-4 space-y-2.5">
              <div className="font-display text-sm font-extrabold text-slate-900">
                Tahminleri Görüntülemeden Önce 20 Günlük Kalibrasyon Yapılsın mı?
              </div>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                Bu hipodrom için tahminler henüz kalibre edilip kilitlenmedi. Kalibrasyonu başlattığınızda sistem:
              </p>
              <ul className="space-y-2 text-xs text-slate-700">
                <li className="flex items-start gap-2">
                  <Compass className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" strokeWidth={2.2} />
                  <span>
                    <strong>Son 20 yarış gününü</strong> tarayarak 6 puanlama kriterini, 17 özellikli M3 Conditional Logit ağırlıklarını, Jokey/Antrenör/Baba Bayesian form oranlarını ve Softmax sıcaklığını (T) optimize eder.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" strokeWidth={2.2} />
                  <span>
                    Altılı ve koşu tahminlerinde yarış başlayınca düşen canlı ganyan yerine <strong>AGF oranını</strong> esas alır; Open-Meteo zemin nemi (0-7 cm) ve rüzgar hamlesiyle pist fiziğini ayarlar.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" strokeWidth={2.2} />
                  <span>
                    Kalibrasyon tamamlandığında <strong>{hippodrome.name}</strong> tahminlerini <strong>kilitler</strong> ve tekrar kalibrasyon istemez.
                  </span>
                </li>
              </ul>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onSkipWithoutLock}
                className="neu-btn min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 whitespace-nowrap"
              >
                Şimdilik Kalibresiz Aç
              </button>
              <button
                type="button"
                onClick={onStartCalibrateAndLock}
                className="neu-btn-accent min-h-[46px] px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Compass className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                <span>20 Günlük Kalibre Et ve Kilitle</span>
              </button>
            </div>
          </div>
        )}

        {/* STAGE 2: RUNNING VISUAL PROGRESS */}
        {stage === 'running' && (
          <div className="space-y-4">
            {/* Progress Bar Header */}
            <div className="neu-inset rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  {progressDetail?.stepLabel || 'Kalibrasyon Başlatılıyor'}
                </span>
                <span className="font-mono text-sm font-extrabold text-rose-700 tabular-nums">
                  %{pct}
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-slate-300/75 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-600 via-amber-500 to-emerald-600 transition-all duration-300"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
              <p className="text-xs font-medium text-slate-700">
                {progressDetail?.message || 'TJK son 20 yarış günü hazırlanıyor...'}
              </p>
            </div>

            {/* Live Numeric Counters */}
            <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
              <div className="neu-inset-sm rounded-xl p-3 text-center">
                <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                  Taranan Gün
                </div>
                <div className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                  {progressDetail?.daysScanned ?? 0} / {progressDetail?.daysTarget ?? 20}
                </div>
              </div>
              <div className="neu-inset-sm rounded-xl p-3 text-center">
                <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                  İncelenen Koşu
                </div>
                <div className="text-base sm:text-lg font-extrabold text-blue-700 mt-0.5">
                  {progressDetail?.racesCollected ?? 0}
                </div>
              </div>
              <div className="neu-inset-sm rounded-xl p-3 text-center">
                <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                  Hedef Tarih
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-800 mt-1 truncate">
                  {progressDetail?.currentDateLabel || 'Hazırlanıyor'}
                </div>
              </div>
            </div>

            {/* 4-Step Visual Pipeline */}
            <div className="space-y-2">
              {PIPELINE_STEPS.map((step, idx) => {
                const isDone = idx < activeRank;
                const isActive = idx === activeRank;
                return (
                  <div
                    key={step.id}
                    className={`rounded-xl px-3.5 py-2.5 flex items-center gap-3 transition-colors ${
                      isActive
                        ? 'neu-card-sm border border-rose-500/35'
                        : isDone
                          ? 'neu-inset-sm opacity-90'
                          : 'neu-inset-sm opacity-55'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        isDone
                          ? 'bg-emerald-600 text-white'
                          : isActive
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-300 text-slate-600'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                      ) : isActive ? (
                        <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <span className="font-mono text-[10px] font-bold">{idx + 1}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">{step.label}</div>
                      <div className="text-[11px] text-slate-600">{step.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* STAGE 3: ERROR */}
        {stage === 'error' && (
          <div className="space-y-4">
            <div className="neu-inset rounded-xl p-4 text-xs sm:text-sm text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" strokeWidth={2.2} />
              <div className="space-y-1">
                <div className="font-bold">20 Günlük Kalibrasyon Tamamlanamadı</div>
                <p className="text-xs text-rose-700">{errorMsg}</p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={onSkipWithoutLock}
                className="neu-btn min-h-[44px] px-4 rounded-xl text-xs font-bold text-slate-700"
              >
                Kalibresiz Devam Et
              </button>
              <button
                type="button"
                onClick={onStartCalibrateAndLock}
                className="neu-btn-accent min-h-[44px] px-5 rounded-xl text-xs font-bold"
              >
                Tekrar Dene
              </button>
            </div>
          </div>
        )}

        {/* STAGE 4: COMPLETED & LOCKED */}
        {stage === 'completed' && (
          <div className="space-y-4">
            <div className="neu-inset rounded-xl p-4 space-y-2 border border-emerald-600/30">
              <div className="flex items-center gap-2 text-emerald-800 font-display text-sm font-extrabold">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2.3} />
                <span>Tahminler Optimize Edildi ve Kalıcı Olarak Kilitlendi</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                <strong>{hippodrome.name}</strong> için son{' '}
                {lockedRecord?.calibrationSummary.daysAnalyzed ?? report?.daysAnalyzed ?? 20} günün{' '}
                {lockedRecord?.calibrationSummary.totalRacesAnalyzed ?? report?.totalRacesAnalyzed ?? 0}{' '}
                resmi koşusu üzerinden kriterler ayarlandı. Bu hipodromun Altılı ve koşu tahminleri artık değiştirilmeyecektir.
              </p>
            </div>

            {report && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono tabular-nums">
                <div className="neu-inset-sm rounded-xl p-3">
                  <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                    Log Loss İyileşme
                  </div>
                  <div className="text-sm font-extrabold text-emerald-700 mt-0.5">
                    {report.beforeMetrics.logLoss?.toFixed(3) ?? '-'} →{' '}
                    {report.afterMetrics.logLoss?.toFixed(3) ?? '-'}
                  </div>
                </div>
                <div className="neu-inset-sm rounded-xl p-3">
                  <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                    İlk-3 Kapsama
                  </div>
                  <div className="text-sm font-extrabold text-blue-700 mt-0.5">
                    %{report.beforeMetrics.top3CoveragePct} → %{report.afterMetrics.top3CoveragePct}
                  </div>
                </div>
                <div className="neu-inset-sm rounded-xl p-3 col-span-2 sm:col-span-1">
                  <div className="font-sans text-[10.5px] font-semibold text-slate-500">
                    Softmax Sıcaklık
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                    T={(report.calibrationTemperature ?? 0.92).toFixed(2)}
                  </div>
                </div>
              </div>
            )}

            {report ? (
              <CalibrationChangesCard report={report} isGloballyLocked compact />
            ) : lockedRecord ? (
              <div className="neu-inset rounded-xl p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-rose-600" strokeWidth={2.2} />
                  <span>Kilitlenen Kriter Ağırlıkları</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-slate-700">
                  <span>AGF Temeli: %{lockedRecord.calibratedSettings.agfWeight}</span>
                  <span>Yakın Form: %{lockedRecord.calibratedSettings.formCloseWeight}</span>
                  <span>Ara/Hedef: %{lockedRecord.calibratedSettings.layoffTargetWeight}</span>
                  <span>Derece/Galop: %{lockedRecord.calibratedSettings.speedGalopWeight}</span>
                  <span>HP/Kilo/Şehir: %{lockedRecord.calibratedSettings.handicapCityWeight}</span>
                  <span>Pist/Jokey: %{lockedRecord.calibratedSettings.synergyWeight}</span>
                </div>
              </div>
            ) : null}

            <button
              type="button"
              onClick={onCloseAfterComplete}
              className="neu-btn-emerald w-full min-h-[46px] px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4 shrink-0" strokeWidth={2.2} />
              <span>Kilitli Tahminleri &amp; Altılıyı Görüntüle</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default HippodromeCalibrationModal;
