import React from 'react';
import {
  AlertTriangle,
  Bot,
  Compass,
  ExternalLink,
  Globe,
  Lock,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { AlgorithmWeightKey, CalibrationReport } from '../types';

interface CalibrationChangesCardProps {
  report: CalibrationReport;
  isGloballyLocked?: boolean;
  calibrationLocked?: boolean;
  lockedAtMs?: number | null;
  compact?: boolean;
}

const CORE_WEIGHT_LABELS: Array<{ key: AlgorithmWeightKey; label: string }> = [
  { key: 'agfWeight', label: 'AGF & Piyasa Temeli' },
  { key: 'formCloseWeight', label: 'Koşu Görmüşlük & Yakın Form' },
  { key: 'layoffTargetWeight', label: 'Tarih Aralığı & 45g Hedef' },
  { key: 'speedGalopWeight', label: 'Derece & Galop Keskinliği' },
  { key: 'handicapCityWeight', label: 'HP, Kilo & Şehir Avantajı' },
  { key: 'synergyWeight', label: 'Pist, Tempo, Jokey & Takı' },
];

type AdvDiffKey =
  | 'agfCeilingPct'
  | 'surpriseSensitivity'
  | 'kosuGormeSensitivity'
  | 'gallopSharpnessWeight'
  | 'conditionFitSensitivity'
  | 'chalkPenaltyStrength';

const ADV_KNOB_LABELS: Array<{
  key: AdvDiffKey;
  label: string;
  unit: string;
  fallback: number;
}> = [
  { key: 'agfCeilingPct', label: 'AGF Tavan Sınırı', unit: '%', fallback: 16 },
  { key: 'surpriseSensitivity', label: 'Sürpriz / Düşük AGF Yükseltme', unit: '', fallback: 72 },
  { key: 'kosuGormeSensitivity', label: 'Koşu Görmüşlük Hassasiyeti', unit: '', fallback: 74 },
  { key: 'gallopSharpnessWeight', label: 'İdman / Galop Keskinliği', unit: '', fallback: 70 },
  { key: 'conditionFitSensitivity', label: 'Şart, Kilo & Zemin Uyumu', unit: '', fallback: 74 },
  { key: 'chalkPenaltyStrength', label: 'Şişkin Favori Düzeltmesi', unit: '', fallback: 62 },
];

export const CalibrationChangesCard: React.FC<CalibrationChangesCardProps> = ({
  report,
  isGloballyLocked = false,
  calibrationLocked = false,
  lockedAtMs = null,
  compact = false,
}) => {
  const prev = report.previousSettings;
  const next = report.calibratedSettings;
  const ai = report.aiSync;

  const fallbackEmphasis = report.factorStats
    .filter((f) => Math.abs(f.delta) >= 1)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 4)
    .map((f) =>
      f.delta > 0
        ? `${f.label}: +%${f.delta} artırıldı (İlk-3 ayrışma +%${f.winnerEdge})`
        : `${f.label}: ${f.delta}% dengelendi`
    );

  const emphasisList =
    ai?.emphasisDirections && ai.emphasisDirections.length > 0
      ? ai.emphasisDirections
      : fallbackEmphasis;

  const prevTemp = prev.softmaxTemperature ?? 0.90;
  const nextTemp = next.softmaxTemperature ?? report.calibrationTemperature ?? 0.90;
  const tempDelta = Number((nextTemp - prevTemp).toFixed(2));

  return (
    <section className="neu-card rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-300/60 pb-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ai?.status === 'synced' ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600/15 text-emerald-800 text-[10.5px] font-extrabold">
                <Bot className="w-3.5 h-3.5" strokeWidth={2.3} />
                <span>GanyanBot AI + Walk-Forward Senkronize</span>
              </span>
            ) : ai?.status === 'error' ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-900 text-[10.5px] font-extrabold">
                <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2.3} />
                <span>Nicel Optimum (AI Ulaşılamadı)</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-600/15 text-blue-800 text-[10.5px] font-extrabold">
                <Compass className="w-3.5 h-3.5" strokeWidth={2.3} />
                <span>Walk-Forward Kalibrasyon Özeti</span>
              </span>
            )}
            {calibrationLocked && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-700 text-white text-[10.5px] font-bold">
                <Lock className="w-3 h-3" strokeWidth={2.3} />
                <span>
                  Kalibrasyon Kilitli · Yeni Kalibrasyona Kadar Sabit
                  {lockedAtMs
                    ? ` (${new Date(lockedAtMs).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })})`
                    : ''}
                </span>
              </span>
            )}
            {isGloballyLocked && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-[10.5px] font-bold">
                <Lock className="w-3 h-3" strokeWidth={2.3} />
                <span>Tüm Bültenlere Kilitli &amp; Sabit</span>
              </span>
            )}
          </div>
          <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
            Yapılan Kalibrasyon Ayarları &amp; Ağırlık Değişim Raporu
          </h3>
        </div>
        <div className="font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
          {report.daysAnalyzed} Gün · {report.totalRacesAnalyzed} Koşu · T={nextTemp.toFixed(2)}
        </div>
      </div>

      {/* AI Strategy & Emphasis Directions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-6 neu-inset rounded-xl p-3.5 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
            <Sparkles className="w-4 h-4 text-rose-600 shrink-0" strokeWidth={2.2} />
            <span>Kalibrasyon Stratejisi &amp; Odak Özeti</span>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">
            {ai?.strategySummary ||
              'Son yarış günlerindeki kazanan DNA ve sapma analizine göre kriter ağırlıkları güncellendi.'}
          </p>
          {ai?.knobChangesSummary && (
            <p className="text-[11.5px] text-slate-600 leading-snug pt-1 border-t border-slate-300/50">
              <strong className="text-slate-800">Hassas İnce Ayar:</strong> {ai.knobChangesSummary}
            </p>
          )}
          {ai?.errorMsg && (
            <p className="text-[11px] font-semibold text-amber-800">Not: {ai.errorMsg}</p>
          )}
        </div>

        <div className="lg:col-span-6 neu-inset rounded-xl p-3.5 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
            <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={2.2} />
            <span>Hangi Yönlere Daha Fazla Ağırlık Verildi?</span>
          </div>
          {emphasisList.length > 0 ? (
            <ul className="space-y-1.5 text-[11.5px] text-slate-700">
              {emphasisList.map((item, idx) => (
                <li key={`emp-${idx}`} className="flex items-start gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-600">
              Mevcut ağırlık dengesi geçmiş yarışlarla yüksek uyum gösterdiği için küçük ince ayarlar yapıldı.
            </p>
          )}
          {ai?.riskNote && (
            <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-300/50">
              <strong className="text-slate-800">Risk Dengesi:</strong> {ai.riskNote}
            </p>
          )}
        </div>
      </div>

      {ai?.humanIntuitionNotes && ai.humanIntuitionNotes.length > 0 && (
        <div className="neu-inset rounded-xl p-3.5 space-y-2 border border-amber-500/25">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
            <Compass className="w-4 h-4 text-amber-700 shrink-0" strokeWidth={2.2} />
            <span>Usta Yarışçı Sezgisi &amp; İnsani Okuma</span>
          </div>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11.5px] text-slate-700">
            {ai.humanIntuitionNotes.map((note, idx) => (
              <li key={`intuition-${idx}`} className="flex items-start gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600 mt-1.5 shrink-0" />
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {((ai?.externalInsights && ai.externalInsights.length > 0) ||
        (ai?.externalSources && ai.externalSources.length > 0)) && (
        <div className="neu-inset rounded-xl p-3.5 space-y-2 border border-sky-500/25">
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-900">
            <Globe className="w-4 h-4 text-sky-700 shrink-0" strokeWidth={2.2} />
            <span>Canlı Dış Kaynak Araştırması &amp; Pist/Hava Bulguları</span>
          </div>
          {ai?.externalInsights && ai.externalInsights.length > 0 && (
            <ul className="space-y-1.5 text-[11.5px] text-slate-700">
              {ai.externalInsights.map((ins, idx) => (
                <li key={`ext-ins-${idx}`} className="flex items-start gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-600 mt-1.5 shrink-0" />
                  <span>{ins}</span>
                </li>
              ))}
            </ul>
          )}
          {ai?.externalSources && ai.externalSources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-300/50">
              <span className="text-[10.5px] font-bold text-slate-500 mr-1">Kaynaklar:</span>
              {ai.externalSources.map((src, idx) => (
                <a
                  key={`ext-src-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-600/10 hover:bg-sky-600/20 text-sky-800 text-[10.5px] font-semibold transition-colors"
                >
                  <span className="truncate max-w-[180px]">{src.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Before -> After Diff Grids */}
      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'lg:grid-cols-2'} gap-3`}>
        {/* 6 Core Criteria Weights */}
        <div className="neu-inset rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-rose-600" strokeWidth={2.2} />
              <span>Ana Kriter Ağırlıkları (%100)</span>
            </span>
            <span className="font-mono text-[10.5px] text-slate-500">Önce → Sonra</span>
          </div>
          <div className="divide-y divide-slate-300/50 text-xs">
            {CORE_WEIGHT_LABELS.map((item) => {
              const beforeVal = prev[item.key];
              const afterVal = next[item.key];
              const delta = afterVal - beforeVal;
              return (
                <div key={item.key} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="text-slate-700 font-semibold truncate">{item.label}</span>
                  <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                    <span className="text-slate-500">%{beforeVal}</span>
                    <span className="text-slate-400">→</span>
                    <span className="font-extrabold text-slate-900">%{afterVal}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                        delta > 0
                          ? 'bg-emerald-600/15 text-emerald-800'
                          : delta < 0
                            ? 'bg-amber-500/20 text-amber-900'
                            : 'bg-slate-500/10 text-slate-600'
                      }`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 6 Advanced Knobs + Temperature */}
        <div className="neu-inset rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" strokeWidth={2.2} />
              <span>Hassas Değerleme &amp; Sıcaklık Parametreleri</span>
            </span>
            <span className="font-mono text-[10.5px] text-slate-500">Önce → Sonra</span>
          </div>
          <div className="divide-y divide-slate-300/50 text-xs">
            {ADV_KNOB_LABELS.map((knob) => {
              const beforeVal = prev[knob.key] ?? knob.fallback;
              const afterVal = next[knob.key] ?? knob.fallback;
              const delta = afterVal - beforeVal;
              return (
                <div key={knob.key} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="text-slate-700 font-semibold truncate">{knob.label}</span>
                  <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                    <span className="text-slate-500">
                      {knob.unit}
                      {beforeVal}
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="font-extrabold text-slate-900">
                      {knob.unit}
                      {afterVal}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                        delta > 0
                          ? 'bg-emerald-600/15 text-emerald-800'
                          : delta < 0
                            ? 'bg-amber-500/20 text-amber-900'
                            : 'bg-slate-500/10 text-slate-600'
                      }`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  </div>
                </div>
              );
            })}
            <div className="py-1.5 flex items-center justify-between gap-2">
              <span className="text-slate-700 font-semibold truncate">Softmax Sıcaklık (T)</span>
              <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                <span className="text-slate-500">{prevTemp.toFixed(2)}</span>
                <span className="text-slate-400">→</span>
                <span className="font-extrabold text-slate-900">{nextTemp.toFixed(2)}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                    Math.abs(tempDelta) > 0.005
                      ? 'bg-blue-600/15 text-blue-800'
                      : 'bg-slate-500/10 text-slate-600'
                  }`}
                >
                  {tempDelta > 0 ? `+${tempDelta.toFixed(2)}` : tempDelta.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default CalibrationChangesCard;
