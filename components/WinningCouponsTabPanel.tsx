import React, { useMemo, useState } from 'react';
import { Bot, Filter, Sparkles, Trophy } from 'lucide-react';
import { WinningCouponRecord } from '../types';
import SocialCouponShareModal, {
  formatTlCurrency,
  ShareableCouponData,
} from './SocialCouponShareModal';
import WinningCouponTemplateCard from './WinningCouponTemplateCard';

interface WinningCouponsTabPanelProps {
  winningCoupons: WinningCouponRecord[];
  onOpenAltiliTab?: () => void;
  onOpenGanyanBotTab?: () => void;
}

type SourceFilter = 'all' | 'radar' | 'bot';

export const WinningCouponsTabPanel: React.FC<WinningCouponsTabPanelProps> = ({
  winningCoupons,
  onOpenAltiliTab,
  onOpenGanyanBotTab,
}) => {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);

  const filteredCoupons = useMemo(() => {
    return winningCoupons.filter((wc) => {
      const isBot = wc.templateId.startsWith('bot_') || wc.sourceLabel === 'GanyanBot AI';
      if (sourceFilter === 'bot') return isBot;
      if (sourceFilter === 'radar') return !isBot;
      return true;
    });
  }, [winningCoupons, sourceFilter]);

  const stats = useMemo(() => {
    const totalCount = winningCoupons.length;
    const totalPayoutTl = winningCoupons.reduce(
      (sum, wc) => sum + (typeof wc.payoutTl === 'number' && wc.payoutTl > 0 ? wc.payoutTl : 0),
      0
    );
    const maxPayoutTl = winningCoupons.reduce(
      (max, wc) =>
        typeof wc.payoutTl === 'number' && wc.payoutTl > max ? wc.payoutTl : max,
      0
    );
    return { totalCount, totalPayoutTl, maxPayoutTl };
  }, [winningCoupons]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Executive Summary Strip */}
      <section className="neu-card rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.3} />
              <h1 className="font-display text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                Tutan Kuponlar (04.12.2026+)
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[11px] font-extrabold tabular-nums shrink-0">
                {stats.totalCount} Kupon
              </span>
            </div>
            <p className="text-[11.5px] sm:text-xs text-slate-600 mt-0.5 leading-snug">
              6/6 tutturan Altılı ve GanyanBot şablonları resmi 6&apos;lı Ganyan ikramiyesiyle burada kalıcı olarak saklanır.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 neu-inset-sm rounded-xl">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  sourceFilter === 'all' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Filter className="w-3 h-3" strokeWidth={2.2} />
                <span>Tümü ({winningCoupons.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('radar')}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  sourceFilter === 'radar'
                    ? 'neu-btn-active'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3 h-3" strokeWidth={2.2} />
                <span>Şablonlar</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceFilter('bot')}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  sourceFilter === 'bot' ? 'neu-btn-active' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <Bot className="w-3 h-3" strokeWidth={2.2} />
                <span>GanyanBot</span>
              </button>
            </div>
          </div>
        </div>

        {/* 3-Column Metrics Strip */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-300/50 font-mono tabular-nums">
          <div className="neu-inset-sm rounded-xl px-2.5 py-2">
            <div className="text-[10px] font-sans font-semibold text-slate-500">Tutan Kupon</div>
            <div className="text-sm sm:text-base font-extrabold text-emerald-700">
              {stats.totalCount} Adet
            </div>
          </div>
          <div className="neu-inset-sm rounded-xl px-2.5 py-2">
            <div className="text-[10px] font-sans font-semibold text-slate-500">Toplam İkramiye</div>
            <div className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
              {stats.totalPayoutTl > 0 ? formatTlCurrency(stats.totalPayoutTl) : '-'}
            </div>
          </div>
          <div className="neu-inset-sm rounded-xl px-2.5 py-2">
            <div className="text-[10px] font-sans font-semibold text-slate-500">En Yüksek 6&apos;lı</div>
            <div className="text-sm sm:text-base font-extrabold text-amber-800 truncate">
              {stats.maxPayoutTl > 0 ? formatTlCurrency(stats.maxPayoutTl) : '-'}
            </div>
          </div>
        </div>
      </section>

      {/* Winning Coupons Grid */}
      {filteredCoupons.length === 0 ? (
        <section className="neu-card rounded-2xl p-6 sm:p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-700 flex items-center justify-center mx-auto">
            <Trophy className="w-5 h-5" strokeWidth={2.2} />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
              {winningCoupons.length === 0
                ? 'Henüz 6/6 Tutan Kupon Kaydı Yok'
                : 'Bu Filtrede Tutan Kupon Bulunamadı'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {winningCoupons.length === 0
                ? "04.12.2026 tarihinden itibaren Altılı şablonları veya GanyanBot AI kuponlarından 6/6 tutanlar, resmi 6'lı Ganyan ikramiyesiyle birlikte otomatik olarak buraya sabitlenir ve kırmızı şeritten yayınlanır."
                : 'Tüm tutan kuponları görmek için yukarıdan Tümü filtresini seçebilirsiniz.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenAltiliTab && (
              <button
                type="button"
                onClick={onOpenAltiliTab}
                className="neu-btn-active min-h-[38px] px-4 rounded-xl text-xs font-bold"
              >
                Altılı Şablonlarını Aç
              </button>
            )}
            {onOpenGanyanBotTab && (
              <button
                type="button"
                onClick={onOpenGanyanBotTab}
                className="neu-btn min-h-[38px] px-4 rounded-xl text-xs font-bold text-slate-800"
              >
                GanyanBot Analizi Al
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
          {filteredCoupons.map((wc) => (
            <WinningCouponTemplateCard
              key={wc.couponId}
              coupon={wc}
              onShare={(shareData) => setShareCoupon(shareData)}
            />
          ))}
        </div>
      )}

      <SocialCouponShareModal coupon={shareCoupon} onClose={() => setShareCoupon(null)} />
    </div>
  );
};

export default WinningCouponsTabPanel;
