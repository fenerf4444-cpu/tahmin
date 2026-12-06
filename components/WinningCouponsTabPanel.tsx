import React, { useMemo, useState } from 'react';
import { Bot, CalendarDays, Filter, MapPin, RefreshCw, Sparkles, Trophy } from 'lucide-react';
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
  onScanHistoryForWinners?: () => void;
  scanningHistory?: boolean;
  historyStatusMsg?: string;
}

type SourceFilter = 'all' | 'radar' | 'bot';

export const WinningCouponsTabPanel: React.FC<WinningCouponsTabPanelProps> = ({
  winningCoupons,
  onOpenAltiliTab,
  onOpenGanyanBotTab,
  onScanHistoryForWinners,
  scanningHistory = false,
  historyStatusMsg,
}) => {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [hippoFilter, setHippoFilter] = useState<string>('ALL');
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);

  const distinctDates = useMemo(() => {
    const map = new Map<string, string>();
    winningCoupons.forEach((wc) => {
      if (wc.dateStr && !map.has(wc.dateStr)) {
        map.set(wc.dateStr, wc.dateFormatted);
      }
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [winningCoupons]);

  const distinctHippos = useMemo(() => {
    const set = new Set<string>();
    winningCoupons.forEach((wc) => {
      if (dateFilter !== 'ALL' && wc.dateStr !== dateFilter) return;
      if (wc.hippodromeName) set.add(wc.hippodromeName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr-TR'));
  }, [winningCoupons, dateFilter]);

  const filteredCoupons = useMemo(() => {
    return winningCoupons.filter((wc) => {
      const isBot = wc.templateId.startsWith('bot_') || wc.sourceLabel === 'GanyanBot AI';
      if (sourceFilter === 'bot' && !isBot) return false;
      if (sourceFilter === 'radar' && isBot) return false;
      if (dateFilter !== 'ALL' && wc.dateStr !== dateFilter) return false;
      if (hippoFilter !== 'ALL' && wc.hippodromeName !== hippoFilter) return false;
      return true;
    });
  }, [winningCoupons, sourceFilter, dateFilter, hippoFilter]);

  const stats = useMemo(() => {
    const targetList = filteredCoupons;
    const totalCount = targetList.length;
    const totalPayoutTl = targetList.reduce(
      (sum, wc) => sum + (typeof wc.payoutTl === 'number' && wc.payoutTl > 0 ? wc.payoutTl : 0),
      0
    );
    const maxPayoutTl = targetList.reduce(
      (max, wc) =>
        typeof wc.payoutTl === 'number' && wc.payoutTl > max ? wc.payoutTl : max,
      0
    );
    return { totalCount, totalPayoutTl, maxPayoutTl };
  }, [filteredCoupons]);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Executive Summary Strip */}
      <section className="neu-card rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={2.3} />
              <h1 className="font-display text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                Tutan Kuponlar
              </h1>
              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[11px] font-extrabold tabular-nums shrink-0">
                {winningCoupons.length} Kupon
              </span>
              <span className="px-2 py-0.5 rounded-md neu-inset-sm font-mono text-[10px] font-bold text-slate-700 shrink-0">
                1 Yıl · 365 Gün
              </span>
            </div>
            <p className="text-[11.5px] sm:text-xs text-slate-600 mt-0.5 leading-snug">
              Tüm bültenlerde 6/6 tutturan Altılı şablonları ve GanyanBot kuponları resmi TJK ikramiyesiyle 1 yıl boyunca saklanır.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {onScanHistoryForWinners && (
              <button
                type="button"
                onClick={onScanHistoryForWinners}
                disabled={scanningHistory}
                className="neu-btn min-h-[38px] px-3 rounded-xl text-[11px] font-bold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-rose-600 ${scanningHistory ? 'animate-spin' : ''}`}
                  strokeWidth={2.2}
                />
                <span>{scanningHistory ? 'Taranıyor...' : 'Dünü / Geçmişi Tara'}</span>
              </button>
            )}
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

        {(distinctDates.length > 0 || distinctHippos.length > 1) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {distinctDates.length > 0 && (
              <label className="flex items-center gap-2 neu-inset-sm rounded-xl px-2.5 py-1.5 text-xs">
                <CalendarDays className="w-3.5 h-3.5 text-slate-600 shrink-0" strokeWidth={2.1} />
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Tarih:</span>
                <select
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setHippoFilter('ALL');
                  }}
                  className="w-full bg-transparent text-xs font-mono font-bold text-slate-900 focus:outline-none"
                >
                  <option value="ALL">Tüm Günler ({winningCoupons.length})</option>
                  {distinctDates.map(([ymd, formatted]) => (
                    <option key={ymd} value={ymd}>
                      {formatted}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {distinctHippos.length > 1 && (
              <label className="flex items-center gap-2 neu-inset-sm rounded-xl px-2.5 py-1.5 text-xs">
                <MapPin className="w-3.5 h-3.5 text-slate-600 shrink-0" strokeWidth={2.1} />
                <span className="text-[11px] font-semibold text-slate-600 shrink-0">Hipodrom:</span>
                <select
                  value={hippoFilter}
                  onChange={(e) => setHippoFilter(e.target.value)}
                  className="w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                >
                  <option value="ALL">Tüm Hipodromlar</option>
                  {distinctHippos.map((hName) => (
                    <option key={hName} value={hName}>
                      {hName}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {historyStatusMsg && scanningHistory && (
          <div className="neu-inset-sm rounded-xl px-3 py-2 text-[11.5px] text-slate-700 font-medium">
            {historyStatusMsg}
          </div>
        )}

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
                ? "04.12.2026 tarihinden itibaren tüm bülten şablonları ve GanyanBot AI kuponlarından 6/6 tutanlar otomatik taranarak 1 yıl boyunca burada saklanır."
                : 'Tüm tutan kuponları görmek için filtreleri sıfırlayabilir veya geçmiş taraması başlatabilirsiniz.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onScanHistoryForWinners && (
              <button
                type="button"
                onClick={onScanHistoryForWinners}
                disabled={scanningHistory}
                className="neu-btn-emerald min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanningHistory ? 'animate-spin' : ''}`} />
                <span>{scanningHistory ? 'Geçmiş Taranıyor...' : 'Dünü & Geçmişi Tara'}</span>
              </button>
            )}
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
