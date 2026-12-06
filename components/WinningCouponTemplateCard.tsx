import React from 'react';
import { Check, Share2, Trophy } from 'lucide-react';
import { WinningCouponRecord } from '../types';
import { ShareableCouponData, formatTlCurrency } from './SocialCouponShareModal';

interface WinningCouponTemplateCardProps {
  coupon: WinningCouponRecord;
  onShare: (shareData: ShareableCouponData) => void;
}

export function buildShareableFromWinningCoupon(wc: WinningCouponRecord): ShareableCouponData {
  const sourceLabel =
    wc.sourceLabel || (wc.templateId.startsWith('bot_') ? 'GanyanBot AI' : 'GanyanRadar');
  return {
    id: wc.couponId,
    title: wc.templateTitle,
    styleTag: wc.styleTag,
    sourceLabel,
    hippodromeName: wc.hippodromeName,
    dateStr: wc.dateStr,
    windowLabel: wc.windowLabel,
    combinationCount: wc.combinationCount,
    unitPrice: wc.unitPrice,
    payoutTl: wc.payoutTl,
    legs: wc.legs.map((l, idx) => ({
      legIndex: idx,
      raceNumber: l.raceNumber,
      raceTime: l.raceTime,
      distance: l.distance,
      surfaceLabel: l.surfaceLabel,
      isBanko: l.isBanko,
      isHit: true,
      isFinished: true,
      horses: l.picks.map((p) => ({
        startNumber: p.startNumber,
        name: p.name,
        role: p.role,
        isWinner: p.isWinner,
        isSecond: p.isSecond,
      })),
    })),
  };
}

export const WinningCouponTemplateCard: React.FC<WinningCouponTemplateCardProps> = ({
  coupon: wc,
  onShare,
}) => {
  return (
    <article className="neu-inset rounded-2xl overflow-hidden border-2 border-emerald-500/60 flex flex-col justify-between shadow-sm">
      <div>
        {/* Executive Winning Header */}
        <div className="bg-emerald-900 text-white px-4 py-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-emerald-200">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-black uppercase tracking-wide text-[9.5px]">
                  <Trophy className="w-3 h-3" />
                  6/6 TUTTU
                </span>
                <span>{wc.dateFormatted}</span>
                <span aria-hidden="true">·</span>
                <span>{wc.windowLabel}</span>
                {wc.templateId.startsWith('bot_') && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300 font-bold">GanyanBot AI</span>
                  </>
                )}
              </div>
              <h3 className="font-display text-sm sm:text-base font-extrabold text-white truncate mt-1">
                {wc.hippodromeName} · {wc.templateTitle}
              </h3>
            </div>

            <button
              type="button"
              onClick={() => onShare(buildShareableFromWinningCoupon(wc))}
              className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Paylaş</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15 text-left font-mono tabular-nums">
            <div>
              <div className="text-[9.5px] text-emerald-200/80">Kombine</div>
              <div className="text-xs font-extrabold text-white">{wc.combinationCount} Kmb</div>
            </div>
            <div>
              <div className="text-[9.5px] text-emerald-200/80">Kupon Tutarı</div>
              <div className="text-xs font-extrabold text-emerald-200">
                {formatTlCurrency(wc.totalCostTl)}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] text-emerald-200/80">6&apos;lı İkramiye</div>
              <div className="text-xs font-extrabold text-amber-300 truncate">
                {wc.payoutTl != null && wc.payoutTl > 0
                  ? formatTlCurrency(wc.payoutTl)
                  : 'Bekleniyor'}
              </div>
            </div>
          </div>
        </div>

        {/* Template Picks Per Leg with Winners & 2nd Place Highlighted */}
        <div className="p-3.5 space-y-3">
          <div className="divide-y divide-slate-300/45 text-xs">
            {wc.legs.map((leg) => (
              <div
                key={`wc-leg-${wc.couponId}-${leg.legIndex}`}
                className="py-2 first:pt-0 last:pb-0 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-mono font-extrabold text-slate-900">
                      {leg.legIndex}. Ayak
                    </span>
                    <span className="font-mono text-slate-500">
                      ({leg.raceNumber}.K{leg.distance ? ` · ${leg.distance}` : ''}
                      {leg.surfaceLabel ? ` ${leg.surfaceLabel}` : ''})
                    </span>
                    {leg.isBanko && (
                      <span className="font-mono text-[9.5px] font-extrabold text-emerald-700 uppercase">
                        · TEK
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono font-extrabold text-emerald-700 shrink-0 tabular-nums">
                    <Check className="w-3 h-3 stroke-[3]" />
                    <span>
                      #{leg.winnerStartNumber} {leg.winnerName}
                      {leg.winnerGanyan > 0 ? ` (${leg.winnerGanyan.toFixed(2)})` : ''}
                    </span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {leg.picks.map((pick, pIdx) => (
                    <span
                      key={`wc-pick-${wc.couponId}-${leg.legIndex}-${pick.startNumber}-${pIdx}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold font-mono tabular-nums ${
                        pick.isWinner
                          ? 'bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-sm'
                          : pick.isSecond
                            ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300 shadow-sm'
                            : leg.isBanko || pick.role === 'Tek'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white/85 text-slate-800 border border-slate-300/70'
                      }`}
                    >
                      {pick.isWinner && (
                        <span className="w-3.5 h-3.5 rounded-full bg-white text-emerald-700 inline-flex items-center justify-center shrink-0">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                      {pick.isSecond && (
                        <span className="px-1 rounded bg-slate-950 text-amber-300 text-[9px] font-black leading-tight shrink-0">
                          2.
                        </span>
                      )}
                      <span>{pick.startNumber}</span>
                      <span className="font-sans font-semibold truncate max-w-[100px]">
                        {pick.name}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Exact 6-Column Classic Altılı Template Grid */}
          <div className="rounded-xl border border-emerald-700/35 bg-white/95 overflow-hidden shadow-sm">
            <div className="bg-emerald-700 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-bold">
              <span className="truncate">
                {wc.city || wc.hippodromeName} · {wc.templateTitle} Şablonu
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white text-emerald-800 font-mono text-[9.5px] font-black shrink-0">
                <Check className="w-2.5 h-2.5 stroke-[3]" />
                6/6 TUTTU
              </span>
            </div>

            <div className="grid grid-cols-6 divide-x divide-emerald-700/25 border-b border-emerald-700/25 bg-emerald-50/60">
              {wc.legs.map((leg) => (
                <div
                  key={`wc-gh-${wc.couponId}-${leg.legIndex}`}
                  className="py-1 text-center flex flex-col items-center justify-center gap-0.5"
                >
                  <div className="flex items-center justify-center gap-0.5">
                    <span className="font-display text-[11px] font-extrabold text-emerald-950 leading-none">
                      {leg.legIndex}.
                    </span>
                    <span className="w-3 h-3 rounded-full bg-emerald-600 text-white inline-flex items-center justify-center">
                      <Check className="w-2 h-2 stroke-[3.2]" />
                    </span>
                  </div>
                  <span className="text-[8.5px] font-semibold text-emerald-800 leading-none">
                    Ayak
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-6 divide-x divide-emerald-700/25 min-h-[84px]">
              {wc.legs.map((leg) => (
                <div
                  key={`wc-gc-${wc.couponId}-${leg.legIndex}`}
                  className="py-1.5 px-0.5 flex flex-col items-center justify-start gap-1"
                >
                  {leg.picks.map((pick, pIdx) => (
                    <span
                      key={`wc-gnum-${wc.couponId}-${leg.legIndex}-${pick.startNumber}-${pIdx}`}
                      title={
                        pick.isWinner
                          ? `#${pick.startNumber} ${pick.name} — 1. GELDİ`
                          : pick.isSecond
                            ? `#${pick.startNumber} ${pick.name} — 2. OLDU`
                            : `#${pick.startNumber} ${pick.name}`
                      }
                      className={
                        pick.isWinner
                          ? 'relative w-6 h-6 rounded-full bg-emerald-600 text-white ring-2 ring-emerald-300 font-mono text-[11px] font-extrabold tabular-nums flex items-center justify-center'
                          : pick.isSecond
                            ? 'relative w-6 h-6 rounded-full bg-amber-400 text-slate-950 ring-2 ring-amber-300 font-mono text-[11px] font-extrabold tabular-nums flex items-center justify-center'
                            : `w-6 h-5 rounded font-mono text-[11px] font-extrabold tabular-nums flex items-center justify-center ${
                                leg.isBanko || pick.role === 'Tek'
                                  ? 'bg-emerald-700 text-white'
                                  : 'text-emerald-900'
                              }`
                      }
                    >
                      <span>{pick.startNumber}</span>
                      {pick.isWinner && (
                        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-white border border-emerald-600 text-emerald-700 flex items-center justify-center">
                          <Check className="w-2 h-2 stroke-[3.2]" />
                        </span>
                      )}
                      {pick.isSecond && (
                        <span className="absolute -top-1 -right-1 px-0.5 min-w-[12px] h-3 rounded-full bg-slate-900 border border-amber-300 text-amber-300 font-mono text-[7.5px] font-black leading-none flex items-center justify-center">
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
      </div>

      {/* Bottom Official Payout Bar */}
      <div className="px-4 py-2.5 bg-amber-50/90 border-t border-amber-300/60 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
        <span className="text-slate-700 font-bold">
          {wc.combinationCount} Kmb · {formatTlCurrency(wc.totalCostTl)}
        </span>
        <span className="text-sm font-extrabold text-amber-900">
          {wc.payoutTl != null && wc.payoutTl > 0
            ? `6'lı Ganyan İkramiyesi: ${formatTlCurrency(wc.payoutTl)}`
            : wc.payoutLabel}
        </span>
      </div>
    </article>
  );
};

export default WinningCouponTemplateCard;
