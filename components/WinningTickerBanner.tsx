import React, { useEffect, useMemo, useState } from 'react';
import { Award, Check, Share2, Ticket, Trophy, X } from 'lucide-react';
import { WinningCouponRecord } from '../types';
import SocialCouponShareModal, {
  ShareableCouponData,
  formatTlCurrency,
} from './SocialCouponShareModal';
import { buildShareableFromWinningCoupon } from './WinningCouponTemplateCard';

interface WinningTickerBannerProps {
  coupons: WinningCouponRecord[];
  onDismiss: () => void;
}

function buildTickerHeadline(wc: WinningCouponRecord): string {
  const payoutText =
    wc.payoutTl !== null && wc.payoutTl !== undefined && wc.payoutTl > 0
      ? `İkramiye: ${wc.payoutLabel}`
      : wc.payoutLabel;
  return `${wc.dateFormatted} · ${wc.hippodromeName} ${wc.windowLabel} (${wc.templateTitle}) 6/6 TUTTU! ${payoutText} — Oynayan yarışseverlere hayırlı olsun`;
}

export const WinningTickerBanner: React.FC<WinningTickerBannerProps> = ({
  coupons,
  onDismiss,
}) => {
  const [selectedCoupon, setSelectedCoupon] = useState<WinningCouponRecord | null>(null);
  const [shareCoupon, setShareCoupon] = useState<ShareableCouponData | null>(null);

  useEffect(() => {
    if (!selectedCoupon) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCoupon(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCoupon]);

  const tickerItems = useMemo(() => {
    if (!coupons || coupons.length === 0) return [];
    const sorted = [...coupons].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    // Repeat items slightly when only 1-2 coupons exist so the marquee fills wide viewports smoothly
    if (sorted.length === 1) return [sorted[0], sorted[0], sorted[0]];
    if (sorted.length === 2) return [sorted[0], sorted[1], sorted[0], sorted[1]];
    return sorted.slice(0, 8);
  }, [coupons]);

  if (!coupons || coupons.length === 0) return null;

  const renderStripItems = (isDuplicate: boolean) => (
    <div
      className="flex items-center gap-4 sm:gap-6 px-2 sm:px-3 shrink-0"
      aria-hidden={isDuplicate || undefined}
    >
      {tickerItems.map((wc, idx) => (
        <button
          key={`${isDuplicate ? 'dup' : 'main'}-${wc.couponId}-${idx}`}
          type="button"
          tabIndex={isDuplicate ? -1 : 0}
          onClick={() => setSelectedCoupon(wc)}
          className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-[13px] font-bold text-white hover:text-amber-200 transition-colors whitespace-nowrap py-0.5 sm:py-1 focus:outline-none focus-visible:underline"
        >
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-mono text-[9.5px] sm:text-[10px] font-black uppercase tracking-wide shrink-0">
            <Trophy className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
            TUTTU
          </span>
          <span>{buildTickerHeadline(wc)}</span>
          <span className="font-mono text-[10px] sm:text-[11px] bg-white/15 hover:bg-white/25 text-amber-100 px-1.5 py-0.5 rounded">
            Şablonu Gör →
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div
        role="region"
        aria-label="Tutan Altılı Duyuruları"
        className="w-full bg-gradient-to-r from-red-700 via-rose-600 to-red-700 text-white border-b border-rose-900/40 shadow-sm"
      >
        <div className="max-w-7xl mx-auto flex items-center h-7 sm:h-9 px-1.5 sm:px-4 gap-1.5 sm:gap-2">
          <div className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/25 text-[10.5px] font-extrabold tracking-wide uppercase shrink-0">
            <Award className="w-3.5 h-3.5 text-amber-300" />
            <span>6/6 TUTTU</span>
          </div>

          <div className="flex-1 overflow-hidden min-w-0">
            <div className="ganyan-ticker-track">
              {renderStripItems(false)}
              {renderStripItems(true)}
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            title="Animasyonu Kapat"
            aria-label="Tutan kupon duyuru şeridini kapat"
            className="h-6 w-6 sm:w-auto sm:h-7 sm:px-2.5 rounded-md sm:rounded-lg bg-black/25 hover:bg-black/40 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 shrink-0 transition-colors"
          >
            <span className="hidden sm:inline">Kapat</span>
            <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      </div>

      {/* Click-to-Inspect Winning Coupon Template Modal */}
      {selectedCoupon && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="winning-modal-title"
          onClick={() => setSelectedCoupon(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#eef2f8] rounded-2xl shadow-2xl border border-white/80 overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Banner */}
            <div className="bg-gradient-to-r from-red-700 via-rose-600 to-slate-900 text-white px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-rose-100">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black">
                    <Trophy className="w-3 h-3" />
                    6/6 TUTAN ŞABLON
                  </span>
                  <span>{selectedCoupon.dateFormatted}</span>
                  <span>·</span>
                  <span>{selectedCoupon.windowLabel}</span>
                </div>
                <h2
                  id="winning-modal-title"
                  className="font-display text-base sm:text-lg font-extrabold text-white mt-0.5 truncate"
                >
                  {selectedCoupon.hippodromeName} · {selectedCoupon.templateTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCoupon(null)}
                aria-label="Kupon şablonu penceresini kapat"
                className="min-h-[36px] min-w-[36px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Payout & Cost Strip */}
            <div className="bg-slate-900 text-white px-4 sm:px-5 py-2.5 grid grid-cols-3 gap-3 text-left font-mono tabular-nums border-b border-slate-800">
              <div>
                <div className="text-[10px] text-slate-400">6'lı İkramiye</div>
                <div className="text-sm font-extrabold text-amber-300">
                  {selectedCoupon.payoutLabel}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Kombine</div>
                <div className="text-xs sm:text-sm font-extrabold text-white">
                  {selectedCoupon.combinationCount} Kmb
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">Kupon Tutarı</div>
                <div className="text-xs sm:text-sm font-extrabold text-emerald-300">
                  {formatTlCurrency(selectedCoupon.totalCostTl)}
                </div>
              </div>
            </div>

            {/* 6-Leg Breakdown + 6-Column Template Grid */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 mb-1">
                <span className="inline-flex items-center gap-1.5">
                  <Ticket className="w-3.5 h-3.5 text-rose-600" />
                  Kazanan 6 Ayak Şablonu ({selectedCoupon.styleTag})
                </span>
                <span className="text-emerald-700 font-semibold">Oynayan yarışseverlere hayırlı olsun</span>
              </div>

              <div className="divide-y divide-slate-300/60 neu-inset rounded-xl px-3.5 py-2">
                {selectedCoupon.legs.map((leg) => (
                  <div
                    key={`${selectedCoupon.couponId}-modal-leg-${leg.legIndex}`}
                    className="py-2 first:pt-1 last:pb-1 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono">{leg.legIndex}. Ayak</span>
                        <span className="text-slate-500 font-mono font-normal">
                          ({leg.raceNumber}. Koşu · {leg.distance} {leg.surfaceLabel})
                        </span>
                        {leg.isBanko && (
                          <span className="text-[10px] font-mono font-extrabold text-rose-700 uppercase">
                            · TEK
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono font-extrabold text-emerald-700 shrink-0 inline-flex items-center gap-1">
                        <Check className="w-3 h-3 stroke-[3]" />
                        <span>
                          #{leg.winnerStartNumber} {leg.winnerName}
                          {leg.winnerGanyan > 0 ? ` (${leg.winnerGanyan.toFixed(2)})` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {leg.picks.map((pick, pIdx) => (
                        <span
                          key={`${selectedCoupon.couponId}-m-${leg.legIndex}-${pick.startNumber}-${pIdx}`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums ${
                            pick.isWinner
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : pick.isSecond
                                ? 'bg-amber-400 text-slate-950 ring-1 ring-amber-300 shadow-sm'
                                : leg.isBanko
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-white/80 text-slate-800 border border-slate-300/70'
                          }`}
                        >
                          {pick.isWinner && <Check className="w-3 h-3 stroke-[3]" />}
                          {pick.isSecond && (
                            <span className="px-1 rounded bg-slate-950 text-amber-300 text-[9px] font-extrabold">
                              2.
                            </span>
                          )}
                          <span>#{pick.startNumber}</span>
                          <span className="font-sans font-semibold">{pick.name}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* 6-Column Classic Altılı Şablon Grid */}
              <div className="rounded-xl border border-emerald-700/35 bg-white/95 overflow-hidden shadow-sm">
                <div className="bg-emerald-700 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                  <span className="truncate">
                    {selectedCoupon.city || selectedCoupon.hippodromeName} · {selectedCoupon.templateTitle} Şablonu
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white text-emerald-800 font-mono text-[10px] font-black shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                    6/6 TUTTU
                  </span>
                </div>
                <div className="grid grid-cols-6 divide-x divide-emerald-700/25 border-b border-emerald-700/25 bg-emerald-50/60">
                  {selectedCoupon.legs.map((leg) => (
                    <div
                      key={`${selectedCoupon.couponId}-mgh-${leg.legIndex}`}
                      className="py-1.5 text-center font-display text-xs font-extrabold text-emerald-950"
                    >
                      {leg.legIndex}. Ayak
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-6 divide-x divide-emerald-700/25 min-h-[88px]">
                  {selectedCoupon.legs.map((leg) => (
                    <div
                      key={`${selectedCoupon.couponId}-mgc-${leg.legIndex}`}
                      className="py-2 px-1 flex flex-col items-center justify-start gap-1.5"
                    >
                      {leg.picks.map((pick, pIdx) => (
                        <span
                          key={`${selectedCoupon.couponId}-mgnum-${leg.legIndex}-${pick.startNumber}-${pIdx}`}
                          className={
                            pick.isWinner
                              ? 'relative w-7 h-7 rounded-full bg-emerald-600 text-white ring-2 ring-emerald-300 font-mono text-xs font-extrabold flex items-center justify-center'
                              : pick.isSecond
                                ? 'relative w-7 h-7 rounded-full bg-amber-400 text-slate-950 ring-2 ring-amber-300 font-mono text-xs font-extrabold flex items-center justify-center'
                                : `w-7 h-6 rounded-md font-mono text-xs font-extrabold flex items-center justify-center ${
                                    leg.isBanko || pick.role === 'Tek'
                                      ? 'bg-emerald-700 text-white'
                                      : 'text-emerald-900'
                                  }`
                          }
                        >
                          <span>{pick.startNumber}</span>
                          {pick.isWinner && (
                            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-white border border-emerald-600 text-emerald-700 flex items-center justify-center">
                              <Check className="w-2 h-2 stroke-[3.2]" />
                            </span>
                          )}
                          {pick.isSecond && (
                            <span className="absolute -top-1 -right-1 px-1 min-w-[14px] h-3.5 rounded-full bg-slate-900 border border-amber-300 text-amber-300 font-mono text-[8px] font-black leading-none flex items-center justify-center">
                              2
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-5 py-3 bg-[#e4e9f2] border-t border-white/70 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShareCoupon(buildShareableFromWinningCoupon(selectedCoupon))}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Kuponu Paylaş</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedCoupon(null)}
                className="min-h-[38px] px-4 rounded-xl neu-btn text-slate-800 text-xs font-bold"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Re-use existing Social Coupon Share Modal */}
      {shareCoupon && (
        <SocialCouponShareModal coupon={shareCoupon} onClose={() => setShareCoupon(null)} />
      )}
    </>
  );
};
