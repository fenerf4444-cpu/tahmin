import React, { useCallback, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Share2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
  X,
} from 'lucide-react';

export interface ShareableCouponHorse {
  startNumber: string;
  name: string;
  role?: string;
  isWinner?: boolean;
  isSecond?: boolean;
  ganyan?: number;
}

export interface ShareableCouponLeg {
  legIndex: number;
  raceNumber: number;
  raceTime?: string;
  distance?: string;
  surfaceLabel?: string;
  isBanko: boolean;
  isHit?: boolean;
  isFinished?: boolean;
  horses: ShareableCouponHorse[];
}

export interface ShareableSingleRacePick {
  rank: number;
  startNumber: string;
  name: string;
  tag: string;
  confidencePct: number;
  reason?: string;
  isWinner?: boolean;
  officialRank?: number;
}

export interface ShareableCouponData {
  id: string;
  templateKind?: 'altili' | 'single_race';
  title: string;
  subtitle?: string;
  styleTag: string;
  sourceLabel: 'GanyanRadar' | 'GanyanBot AI';
  hippodromeName: string;
  dateStr: string; // YYYYMMDD
  windowLabel?: string;
  combinationCount: number;
  unitPrice: number;
  estimatedHitPct?: number;
  avgCoveragePct?: number;
  payoutTl?: number | null;
  summaryNote?: string;
  bankoLabel?: string;
  surpriseLabel?: string;
  legs: ShareableCouponLeg[];
  raceMetaLabel?: string;
  racePicks?: ShareableSingleRacePick[];
}

interface SocialCouponShareModalProps {
  coupon: ShareableCouponData | null;
  onClose: () => void;
}

export function formatTlCurrency(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return '0,00 ₺';
  return `${amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ₺`;
}

function formatDateDisplay(ymd: string): string {
  if (!ymd || ymd.length !== 8) return ymd || '';
  return `${ymd.slice(6, 8)}.${ymd.slice(4, 6)}.${ymd.slice(0, 4)}`;
}

function buildShareText(coupon: ShareableCouponData): string {
  const dateLabel = formatDateDisplay(coupon.dateStr);
  const header = `${coupon.sourceLabel} · ${coupon.hippodromeName}${dateLabel ? ` (${dateLabel})` : ''}`;

  if (coupon.templateKind === 'single_race' && coupon.racePicks && coupon.racePicks.length > 0) {
    const sub = `${coupon.title}${coupon.raceMetaLabel ? ` · ${coupon.raceMetaLabel}` : ''}`;
    const pickLines = coupon.racePicks.map(
      (p) =>
        `${p.rank}. #${p.startNumber} ${p.name} [${p.tag} · %${Math.round(p.confidencePct)}]${
          p.isWinner ? ' ✓ KAZANDI' : p.officialRank ? ` (Resmi ${p.officialRank}.)` : ''
        }`
    );
    const noteLine = coupon.summaryNote ? `\nNot: ${coupon.summaryNote}` : '';
    return `${header}\n${sub}\n\n${pickLines.join('\n')}${noteLine}`;
  }

  const totalCost = coupon.combinationCount * coupon.unitPrice;
  const sub = `${coupon.title}${coupon.windowLabel ? ` · ${coupon.windowLabel}` : ''}`;

  const legLines = coupon.legs.map((leg, idx) => {
    const horsesStr = leg.horses
      .map((h) => {
        const tekTag = leg.isBanko || h.role === 'Tek' ? ' (TEK)' : '';
        const winTag = h.isWinner ? ' ✓' : h.isSecond ? ' (2.)' : '';
        return `#${h.startNumber} ${h.name}${tekTag}${winTag}`;
      })
      .join(' · ');
    const meta = leg.distance
      ? ` [${leg.raceNumber}.K · ${leg.distance}${leg.surfaceLabel ? ` ${leg.surfaceLabel}` : ''}]`
      : ` [${leg.raceNumber}.K]`;
    return `${idx + 1}. Ayak${meta}: ${horsesStr}`;
  });

  const highlights: string[] = [];
  if (coupon.bankoLabel) highlights.push(`Banko: ${coupon.bankoLabel}`);
  if (coupon.surpriseLabel) highlights.push(`Sürpriz: ${coupon.surpriseLabel}`);
  const highlightLine = highlights.length > 0 ? `\n${highlights.join(' | ')}` : '';

  const footer = `Kombine: ${coupon.combinationCount} Kmb · Kupon Tutarı: ${formatTlCurrency(totalCost)}`;
  const payoutLine =
    typeof coupon.payoutTl === 'number' && coupon.payoutTl > 0
      ? `\n6'lı Ganyan İkramiyesi: ${formatTlCurrency(coupon.payoutTl)}`
      : '';

  return `${header}\n${sub}\n\n${legLines.join('\n')}${highlightLine}\n\n${footer}${payoutLine}`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function renderSingleRaceCanvas(coupon: ShareableCouponData): Promise<HTMLCanvasElement> {
  const width = 1080;
  const padding = 48;
  const cardX = 36;
  const cardW = width - cardX * 2;
  const innerW = cardW - padding * 2;
  const picks = coupon.racePicks || [];

  const scratchCanvas = document.createElement('canvas');
  const mCtx = scratchCanvas.getContext('2d')!;
  mCtx.font = '500 18px Inter, system-ui, -apple-system, sans-serif';

  const pickLayouts = picks.map((p) => {
    const reasonLines = p.reason ? wrapCanvasText(mCtx, p.reason, innerW - 220).slice(0, 2) : [];
    const rowH = Math.max(82, 54 + reasonLines.length * 24);
    return { pick: p, reasonLines, rowH };
  });

  const headerH = 190;
  const footerH = 112;
  const bodyGap = 14;
  const totalPicksH = pickLayouts.reduce((s, l) => s + l.rowH + bodyGap, 0);
  const totalH = cardX * 2 + headerH + 36 + totalPicksH + footerH;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const bgGrad = ctx.createLinearGradient(0, 0, width, totalH);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, totalH);

  drawRoundedRect(ctx, cardX, cardX, cardW, totalH - cardX * 2, 28);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();

  drawRoundedRect(ctx, cardX, cardX, cardW, headerH, 28);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.fillRect(cardX, cardX + headerH - 28, cardW, 28);

  // Emblem
  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#e11d48';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 14, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.fillStyle = '#fda4af';
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${coupon.sourceLabel.toUpperCase()}  •  ${coupon.styleTag.toUpperCase()}`,
    cardX + padding + 64,
    cardX + 46
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 32px Inter, system-ui, sans-serif';
  ctx.fillText(coupon.title, cardX + padding + 64, cardX + 82);

  const dateLabel = formatDateDisplay(coupon.dateStr);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 20px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${coupon.hippodromeName}${dateLabel ? `  •  ${dateLabel}` : ''}${
      coupon.raceMetaLabel ? `  •  ${coupon.raceMetaLabel}` : ''
    }`,
    cardX + padding,
    cardX + 146
  );

  let curY = cardX + headerH + 26;
  pickLayouts.forEach(({ pick, reasonLines, rowH }) => {
    drawRoundedRect(ctx, cardX + padding, curY, innerW, rowH, 16);
    ctx.fillStyle = pick.isWinner ? '#ecfdf5' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = pick.isWinner ? '#059669' : '#cbd5e1';
    ctx.lineWidth = pick.isWinner ? 2.2 : 1.5;
    ctx.stroke();

    // Rank pill
    drawRoundedRect(ctx, cardX + padding + 18, curY + 18, 48, 48, 12);
    ctx.fillStyle = pick.isWinner ? '#059669' : pick.rank === 1 ? '#0f172a' : '#e2e8f0';
    ctx.fill();
    ctx.fillStyle = pick.isWinner || pick.rank === 1 ? '#ffffff' : '#0f172a';
    ctx.font = '800 22px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${pick.rank}.`, cardX + padding + 42, curY + 50);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#0f172a';
    ctx.font = '800 23px Inter, system-ui, sans-serif';
    ctx.fillText(
      `#${pick.startNumber} ${pick.name}  ·  ${pick.tag}${pick.isWinner ? ' ✓' : ''}`,
      cardX + padding + 84,
      curY + 38
    );

    if (reasonLines.length > 0) {
      ctx.fillStyle = '#475569';
      ctx.font = '500 17px Inter, system-ui, sans-serif';
      reasonLines.forEach((line, lIdx) => {
        ctx.fillText(line, cardX + padding + 84, curY + 66 + lIdx * 23);
      });
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#059669';
    ctx.font = '800 24px ui-monospace, monospace';
    ctx.fillText(`%${Math.round(pick.confidencePct)}`, cardX + cardW - padding - 20, curY + 42);
    ctx.fillStyle = '#64748b';
    ctx.font = '700 13px Inter, system-ui, sans-serif';
    ctx.fillText('AI GÜVEN', cardX + cardW - padding - 20, curY + 62);
    ctx.textAlign = 'left';

    curY += rowH + bodyGap;
  });

  const footY = totalH - cardX - footerH;
  drawRoundedRect(ctx, cardX + padding, footY + 8, innerW, footerH - 24, 18);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  ctx.fillText(
    coupon.summaryNote ? coupon.summaryNote.slice(0, 74) : 'GanyanBot Sabitlenmiş Paylaşımlı Koşu Şablonu',
    cardX + padding + 24,
    footY + 56
  );

  return canvas;
}

async function renderCouponTicketCanvas(coupon: ShareableCouponData): Promise<HTMLCanvasElement> {
  if (coupon.templateKind === 'single_race' && coupon.racePicks && coupon.racePicks.length > 0) {
    return renderSingleRaceCanvas(coupon);
  }

  const width = 1080;
  const padding = 48;
  const cardX = 36;
  const cardW = width - cardX * 2;
  const innerW = cardW - padding * 2;

  const scratchCanvas = document.createElement('canvas');
  const mCtx = scratchCanvas.getContext('2d')!;
  mCtx.font = '700 22px Inter, system-ui, -apple-system, sans-serif';

  const legLayouts = coupon.legs.map((leg) => {
    const horseText = leg.horses
      .map(
        (h) =>
          `#${h.startNumber} ${h.name}${leg.isBanko || h.role === 'Tek' ? ' (TEK)' : ''}${
            h.isWinner ? ' ✓' : h.isSecond ? ' (2.)' : ''
          }`
      )
      .join('   •   ');
    const wrapped = wrapCanvasText(mCtx, horseText, innerW - 220);
    const rowH = Math.max(78, 36 + wrapped.length * 30);
    return { leg, wrapped, rowH };
  });

  const hasHighlights = Boolean(coupon.bankoLabel || coupon.surpriseLabel);
  const headerH = 190;
  const highlightH = hasHighlights ? 62 : 0;
  const footerH = 136;
  const bodyGap = 14;
  const totalLegsH = legLayouts.reduce((s, l) => s + l.rowH + bodyGap, 0);
  const totalH = cardX * 2 + headerH + highlightH + 36 + totalLegsH + footerH;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  const bgGrad = ctx.createLinearGradient(0, 0, width, totalH);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(1, '#1e293b');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, totalH);

  drawRoundedRect(ctx, cardX, cardX, cardW, totalH - cardX * 2, 28);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();

  drawRoundedRect(ctx, cardX, cardX, cardW, headerH, 28);
  ctx.fillStyle = coupon.sourceLabel === 'GanyanBot AI' ? '#0f172a' : '#064e3b';
  ctx.fill();
  ctx.fillRect(cardX, cardX + headerH - 28, cardW, 28);

  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#e11d48';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 14, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cardX + padding + 26, cardX + 54, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.fillStyle = coupon.sourceLabel === 'GanyanBot AI' ? '#fda4af' : '#a7f3d0';
  ctx.font = '700 18px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${coupon.sourceLabel.toUpperCase()}  •  ${coupon.styleTag.toUpperCase()}`,
    cardX + padding + 64,
    cardX + 46
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 34px Inter, system-ui, sans-serif';
  ctx.fillText(coupon.title, cardX + padding + 64, cardX + 82);

  const dateLabel = formatDateDisplay(coupon.dateStr);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  ctx.fillText(
    `${coupon.hippodromeName}${dateLabel ? `  •  ${dateLabel}` : ''}${
      coupon.windowLabel ? `  •  ${coupon.windowLabel}` : ''
    }`,
    cardX + padding,
    cardX + 146
  );

  const totalCost = coupon.combinationCount * coupon.unitPrice;
  const costText = formatTlCurrency(totalCost);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#6ee7b7';
  ctx.font = '800 30px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(costText, cardX + cardW - padding, cardX + 68);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`${coupon.combinationCount} KOMBİNE`, cardX + cardW - padding, cardX + 98);
  ctx.textAlign = 'left';

  let curY = cardX + headerH + 22;

  if (hasHighlights) {
    drawRoundedRect(ctx, cardX + padding, curY, innerW, 48, 12);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 17px Inter, system-ui, sans-serif';
    const parts: string[] = [];
    if (coupon.bankoLabel) parts.push(`BANKO: ${coupon.bankoLabel}`);
    if (coupon.surpriseLabel) parts.push(`SÜRPRİZ: ${coupon.surpriseLabel}`);
    ctx.fillText(parts.join('   |   '), cardX + padding + 18, curY + 30);
    curY += highlightH;
  }

  legLayouts.forEach(({ leg, wrapped, rowH }, idx) => {
    drawRoundedRect(ctx, cardX + padding, curY, innerW, rowH, 16);
    ctx.fillStyle = leg.isHit && leg.isFinished ? '#ecfdf5' : leg.isBanko ? '#f0fdf4' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = leg.isHit && leg.isFinished ? '#059669' : leg.isBanko ? '#10b981' : '#cbd5e1';
    ctx.lineWidth = leg.isBanko || (leg.isHit && leg.isFinished) ? 2 : 1.5;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillText(`${idx + 1}. AYAK`, cardX + padding + 20, curY + 34);

    ctx.fillStyle = '#475569';
    ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    const legMeta = `${leg.raceNumber}. Koşu${leg.distance ? ` · ${leg.distance}` : ''}`;
    ctx.fillText(legMeta, cardX + padding + 20, curY + 58);

    if (leg.isHit && leg.isFinished) {
      drawRoundedRect(ctx, cardX + padding + 124, curY + 14, 78, 26, 8);
      ctx.fillStyle = '#059669';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TUTTU ✓', cardX + padding + 163, curY + 32);
      ctx.textAlign = 'left';
    } else if (leg.isBanko) {
      drawRoundedRect(ctx, cardX + padding + 142, curY + 14, 56, 26, 8);
      ctx.fillStyle = '#065f46';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 14px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TEK', cardX + padding + 170, curY + 32);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = leg.isHit && leg.isFinished ? '#065f46' : '#0f172a';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    wrapped.forEach((line, lIdx) => {
      ctx.fillText(line, cardX + padding + 216, curY + 36 + lIdx * 30);
    });

    curY += rowH + bodyGap;
  });

  const footY = totalH - cardX - footerH;
  drawRoundedRect(ctx, cardX + padding, footY + 10, innerW, footerH - 28, 18);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 17px Inter, system-ui, sans-serif';
  ctx.fillText('TOPLAM KOMBİNASYON', cardX + padding + 24, footY + 46);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`${coupon.combinationCount} Kmb · ${costText}`, cardX + padding + 24, footY + 84);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 17px Inter, system-ui, sans-serif';
  if (typeof coupon.payoutTl === 'number' && coupon.payoutTl > 0) {
    ctx.fillStyle = '#fde68a';
    ctx.fillText("6'LI GANYAN İKRAMİYESİ", cardX + cardW - padding - 24, footY + 46);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 34px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(formatTlCurrency(coupon.payoutTl), cardX + cardW - padding - 24, footY + 86);
  } else {
    ctx.fillText('TOPLAM KUPON TUTARI', cardX + cardW - padding - 24, footY + 46);
    ctx.fillStyle = '#34d399';
    ctx.font = '800 34px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(costText, cardX + cardW - padding - 24, footY + 86);
  }
  ctx.textAlign = 'left';

  return canvas;
}

const SocialCouponShareModal: React.FC<SocialCouponShareModalProps> = ({ coupon, onClose }) => {
  const [copiedText, setCopiedText] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const shareText = useMemo(() => (coupon ? buildShareText(coupon) : ''), [coupon]);

  const totalCost = useMemo(
    () => (coupon ? coupon.combinationCount * coupon.unitPrice : 0),
    [coupon]
  );

  const handleCopyText = useCallback(() => {
    if (!shareText || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(shareText).then(() => {
      setCopiedText(true);
      setStatusNote('Tahmin şablonu metni panoya kopyalandı.');
      window.setTimeout(() => {
        setCopiedText(false);
        setStatusNote(null);
      }, 2400);
    });
  }, [shareText]);

  const handleDownloadPng = useCallback(async () => {
    if (!coupon) return;
    setBusyAction('download');
    try {
      const canvas = await renderCouponTicketCanvas(coupon);
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      const safeHippo = coupon.hippodromeName.replace(/[^a-zA-Z0-9ığüşöçİĞÜŞÖÇ]+/g, '_');
      a.href = dataUrl;
      a.download = `GanyanRadar_${safeHippo}_${coupon.id}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusNote('Tahmin şablonu PNG olarak indirildi.');
      window.setTimeout(() => setStatusNote(null), 2600);
    } catch {
      setStatusNote('Görsel oluşturulurken geçici bir hata oluştu.');
    } finally {
      setBusyAction(null);
    }
  }, [coupon]);

  const handleNativeShare = useCallback(async () => {
    if (!coupon) return;
    setBusyAction('share');
    try {
      const canvas = await renderCouponTicketCanvas(coupon);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const file = new File([blob], `GanyanRadar_${coupon.id}.png`, { type: 'image/png' });
        const canShareFiles =
          typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
        if (canShareFiles) {
          await navigator.share({
            title: `${coupon.sourceLabel} · ${coupon.hippodromeName} ${coupon.title}`,
            text: shareText,
            files: [file],
          });
          setStatusNote('Şablon başarıyla paylaşıldı.');
          window.setTimeout(() => setStatusNote(null), 2400);
          return;
        }
        await navigator.share({
          title: `${coupon.sourceLabel} · ${coupon.hippodromeName} ${coupon.title}`,
          text: shareText,
        });
        setStatusNote('Şablon metni paylaşıldı.');
        window.setTimeout(() => setStatusNote(null), 2400);
        return;
      }
      await handleDownloadPng();
      handleCopyText();
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        handleCopyText();
      }
    } finally {
      setBusyAction(null);
    }
  }, [coupon, shareText, handleDownloadPng, handleCopyText]);

  if (!coupon) return null;

  const dateDisplay = formatDateDisplay(coupon.dateStr);
  const encodedText = encodeURIComponent(shareText);
  const whatsappUrl = `https://wa.me/?text=${encodedText}`;
  const twitterUrl = `https://twitter.com/intent/tweet?text=${encodedText}`;
  const isSingleRace =
    coupon.templateKind === 'single_race' && coupon.racePicks && coupon.racePicks.length > 0;
  const hasPayout = typeof coupon.payoutTl === 'number' && coupon.payoutTl > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tahmin Şablonu Paylaşım Kartı"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto neu-card rounded-2xl p-4 sm:p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-300/60">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
              <Share2 className="w-3.5 h-3.5" />
              <span>
                {isSingleRace
                  ? 'Tek Koşu Tahmin Şablonu Paylaşım Kartı'
                  : 'Altılı Tahmin Şablonu Paylaşım Kartı'}
              </span>
            </div>
            <h2 className="font-display text-lg font-extrabold text-slate-900 truncate">
              {coupon.hippodromeName} · {coupon.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="neu-btn w-9 h-9 rounded-xl flex items-center justify-center text-slate-700 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Designed Shareable Template Card */}
        <div className="rounded-2xl overflow-hidden border border-slate-300/80 bg-white shadow-md">
          {/* Branded Top Header */}
          <div
            className={`${
              coupon.sourceLabel === 'GanyanBot AI'
                ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-rose-950'
                : 'bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-900'
            } text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-3`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <svg viewBox="0 0 36 36" className="w-9 h-9 shrink-0" aria-hidden="true">
                <circle cx="18" cy="18" r="17" fill="#e11d48" />
                <circle cx="18" cy="18" r="11" fill="none" stroke="#ffffff" strokeWidth="2" />
                <circle cx="18" cy="18" r="4" fill="#ffffff" />
              </svg>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold text-emerald-200 tracking-wide uppercase">
                  <span>{coupon.sourceLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{coupon.styleTag}</span>
                  {(coupon.windowLabel || coupon.raceMetaLabel) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{coupon.windowLabel || coupon.raceMetaLabel}</span>
                    </>
                  )}
                </div>
                <div className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                  {coupon.hippodromeName}
                  {dateDisplay ? ` · ${dateDisplay}` : ''}
                </div>
              </div>
            </div>

            {!isSingleRace && (
              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-xl font-extrabold text-emerald-300 leading-none">
                  {formatTlCurrency(totalCost)}
                </div>
                <div className="text-[11px] font-bold text-slate-300 mt-1">
                  {coupon.combinationCount} Kmb
                </div>
              </div>
            )}
          </div>

          {hasPayout && (
            <div className="bg-amber-500 text-slate-950 px-4 py-2 flex items-center justify-between gap-2 font-mono text-xs font-extrabold tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 shrink-0" />
                <span>6/6 TUTAN KUPON İKRAMİYESİ</span>
              </span>
              <span className="text-sm">{formatTlCurrency(coupon.payoutTl!)}</span>
            </div>
          )}

          {(coupon.bankoLabel || coupon.surpriseLabel) && !isSingleRace && (
            <div className="bg-slate-100 border-b border-slate-200 px-4 py-2 flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-800">
              {coupon.bankoLabel && (
                <span>
                  <span className="text-emerald-700 uppercase font-mono mr-1">Banko:</span>
                  {coupon.bankoLabel}
                </span>
              )}
              {coupon.surpriseLabel && (
                <span>
                  <span className="text-amber-700 uppercase font-mono mr-1">Sürpriz:</span>
                  {coupon.surpriseLabel}
                </span>
              )}
            </div>
          )}

          {isSingleRace ? (
            <div className="p-3.5 sm:p-4 space-y-2 bg-slate-50/70">
              {coupon.racePicks!.map((p) => (
                <div
                  key={`share-pick-${p.rank}-${p.startNumber}`}
                  className={`rounded-xl px-3 py-2.5 border flex items-center justify-between gap-3 ${
                    p.isWinner ? 'bg-emerald-50 border-emerald-500/50' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${
                        p.isWinner
                          ? 'bg-emerald-600 text-white'
                          : p.rank === 1
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      {p.rank}.
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold text-slate-900 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono">#{p.startNumber}</span>
                        <span>{p.name}</span>
                        <span className="text-[10.5px] font-bold text-slate-600">· {p.tag}</span>
                        {p.isWinner && <Check className="w-3.5 h-3.5 text-emerald-700 stroke-[3]" />}
                      </div>
                      {p.reason && (
                        <p className="text-[11px] text-slate-600 leading-snug mt-0.5 line-clamp-2">
                          {p.reason}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-extrabold text-emerald-700">
                      %{Math.round(p.confidencePct)}
                    </div>
                    <div className="text-[9.5px] font-bold text-slate-500">GÜVEN</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3.5 sm:p-4 space-y-2 bg-slate-50/70">
              {coupon.legs.map((leg, idx) => (
                <div
                  key={`share-leg-${leg.raceNumber}-${idx}`}
                  className={`rounded-xl px-3 py-2.5 border flex flex-col sm:flex-row sm:items-center gap-2 ${
                    leg.isHit && leg.isFinished
                      ? 'bg-emerald-50/90 border-emerald-500/50'
                      : leg.isBanko
                        ? 'bg-emerald-50/60 border-emerald-500/40'
                        : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="sm:w-36 shrink-0 flex sm:flex-col items-center sm:items-start justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-xs font-extrabold text-slate-900">
                        {idx + 1}. Ayak
                      </span>
                      {leg.isBanko && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-mono text-[9.5px] font-extrabold">
                          TEK
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                      {leg.raceNumber}.K{leg.distance ? ` · ${leg.distance}` : ''}
                      {leg.surfaceLabel ? ` ${leg.surfaceLabel}` : ''}
                    </div>
                  </div>

                  <div className="flex-1 flex flex-wrap items-center gap-1.5">
                    {leg.horses.map((h, hIdx) => (
                      <span
                        key={`share-h-${idx}-${h.startNumber}-${hIdx}`}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold ${
                          h.isWinner
                            ? 'bg-emerald-600 text-white'
                            : h.isSecond
                              ? 'bg-amber-400 text-slate-950 ring-1 ring-amber-300'
                              : leg.isBanko || h.role === 'Tek'
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-100 text-slate-900 border border-slate-200'
                        }`}
                      >
                        <span className="font-mono tabular-nums">#{h.startNumber}</span>
                        <span>{h.name}</span>
                        {h.isWinner && <Check className="w-3 h-3 stroke-[3] text-white" />}
                        {h.isSecond && (
                          <span className="px-1 rounded bg-slate-950 text-amber-300 font-mono text-[9.5px] font-extrabold">
                            2.
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Ticket Footer Strip */}
          <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <div className="flex items-center gap-2 text-slate-300 min-w-0">
              <Ticket className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{coupon.title}</span>
            </div>
            {!isSingleRace ? (
              <div className="font-extrabold text-emerald-300">
                {coupon.combinationCount} Kmb · {formatTlCurrency(totalCost)}
              </div>
            ) : (
              <div className="font-bold text-rose-300">{coupon.sourceLabel} · Paylaşımlı Şablon</div>
            )}
          </div>
        </div>

        {/* Ready-to-Share Text Preview */}
        <details className="neu-inset rounded-xl p-3 text-xs">
          <summary className="cursor-pointer font-bold text-slate-800 select-none">
            Paylaşım Metnini İncele (WhatsApp / X Şablonu)
          </summary>
          <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-slate-700 leading-relaxed">
            {shareText}
          </pre>
        </details>

        {statusNote && (
          <div className="rounded-xl bg-emerald-600/12 border border-emerald-600/25 px-3 py-2 text-xs font-bold text-emerald-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{statusNote}</span>
          </div>
        )}

        {/* Export & Social Share Actions */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleDownloadPng}
            className="neu-btn-active min-h-[42px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Görsel İndir</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleNativeShare}
            className="neu-btn-accent min-h-[42px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Paylaş</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="neu-btn min-h-[42px] px-3 rounded-xl text-xs font-bold text-slate-900 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {copiedText ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" strokeWidth={2.6} />
                <span className="text-emerald-800">Kopyalandı</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Metni Kopyala</span>
              </>
            )}
          </button>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="neu-btn min-h-[42px] px-3 rounded-xl text-xs font-bold text-emerald-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-emerald-50"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </a>

          <a
            href={twitterUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 sm:col-span-1 neu-btn min-h-[42px] px-3 rounded-xl text-xs font-bold text-slate-900 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-slate-100"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>X Paylaş</span>
          </a>
        </div>
      </div>
    </div>
  );
};

export default SocialCouponShareModal;
