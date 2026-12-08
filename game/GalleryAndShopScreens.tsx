import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Gift,
  Lock,
  Maximize2,
  ShoppingBag,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { playUiSound } from '../engine/AudioEngine';
import {
  COSMETIC_GEAR_CATALOG,
  COSMETIC_SLOT_LABELS,
  getLimitedTimeRemainingLabel,
} from '../data/cosmetics';
import { HORSES, JOCKEYS } from '../data/roster';
import { formatRaceTime } from '../utils/timeFormat';
import {
  canClaimDailyBonus,
  DAILY_BONUS_REWARDS,
  getNextDailyBonusPreview,
} from '../engine/SaveGameManager';
import {
  CareerSaveData,
  CosmeticGearItem,
  CosmeticGearSlot,
  EquippedHorseGear,
  SurfaceType,
  TrophyGalleryEntry,
} from '../types/game';
import { formatTurfMargin } from './PostRaceModal';
import { Showcase3DCanvas } from './Showcase3DCanvas';

interface DailyBonusModalProps {
  save: CareerSaveData;
  onClaim: () => { rewardTokens: number; dayIndex: number; claimed: boolean };
  onOpenShop: () => void;
  onClose: () => void;
}

export const DailyBonusModal: React.FC<DailyBonusModalProps> = ({
  save,
  onClaim,
  onOpenShop,
  onClose,
}) => {
  const claimable = canClaimDailyBonus(save);
  const preview = getNextDailyBonusPreview(save);
  const [justClaimedAmount, setJustClaimedAmount] = useState<number | null>(null);

  const activeDayIndex = claimable
    ? preview.dayIndex
    : ((Math.max(1, save.dailyBonus?.streak ?? 1) - 1) % DAILY_BONUS_REWARDS.length) + 1;

  const handleClaim = () => {
    const res = onClaim();
    if (res.claimed) {
      setJustClaimedAmount(res.rewardTokens);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0d1c38]/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="anim-modal-enter w-full max-w-2xl clay-card p-5 sm:p-6 flex flex-col gap-4 sm:gap-5 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-sky-200/70 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl clay-btn-amber flex items-center justify-center shrink-0">
              <Gift className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold tracking-widest text-amber-600 uppercase">
                Günlük Giriş Ödülü
              </div>
              <h2 className="font-display-turf font-black italic text-2xl sm:text-3xl text-slate-900 leading-none mt-0.5 truncate">
                HİPODROM GÜNLÜK JETON BONUSU
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] clay-btn-cream clay-press rounded-full flex items-center justify-center shrink-0 text-slate-700"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 clay-inset">
          <div className="text-xs text-slate-700 font-medium">
            Her gün giriş yaparak <strong className="text-amber-700">Bahis Jetonu</strong> kazan,
            mağazadan sınırlı süreli safkan teçhizatlarının kilidini aç.
          </div>
          <div className="flex items-center gap-2 px-3.5 py-1.5 clay-card-soft rounded-full shrink-0">
            <Coins className="w-4 h-4 text-amber-500" />
            <span className="font-mono text-sm font-black text-slate-900 tabular-nums">
              {save.tokens ?? 0} Jeton
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
          {DAILY_BONUS_REWARDS.map((amt, idx) => {
            const day = idx + 1;
            const isTodayTarget = day === activeDayIndex;
            const isPastCompleted = claimable ? day < activeDayIndex : day <= activeDayIndex;
            return (
              <div
                key={day}
                className={`p-2.5 rounded-2xl flex flex-col items-center justify-between gap-1 text-center ${
                  isTodayTarget && claimable
                    ? 'clay-btn-amber'
                    : isPastCompleted
                      ? 'clay-btn-emerald'
                      : 'clay-card-soft'
                }`}
              >
                <span className="text-[10px] font-extrabold tracking-wider opacity-75 uppercase">
                  Gün {day}
                </span>
                <Coins
                  className={`w-5 h-5 ${
                    isTodayTarget && claimable
                      ? 'text-amber-900'
                      : isPastCompleted
                        ? 'text-emerald-950'
                        : 'text-slate-400'
                  }`}
                />
                <div className="font-mono text-sm font-black tabular-nums">
                  +{amt}
                </div>
                <span className="text-[10px] font-extrabold uppercase tracking-wide">
                  {isTodayTarget && claimable
                    ? 'Hazır'
                    : isPastCompleted
                      ? 'Alındı'
                      : 'Bekliyor'}
                </span>
              </div>
            );
          })}
        </div>

        {justClaimedAmount !== null && (
          <div className="px-4 py-3 clay-btn-emerald text-xs sm:text-sm font-extrabold flex flex-wrap items-center justify-between gap-3">
            <span>+{justClaimedAmount} Bahis Jetonu bakiyene eklendi!</span>
            <button
              type="button"
              onClick={onOpenShop}
              className="min-h-[38px] px-3.5 py-1.5 clay-btn-amber clay-press text-xs font-black whitespace-nowrap"
            >
              Teçhizat Mağazasına Git
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-sky-200/70">
          <div className="text-xs text-slate-600 font-semibold tabular-nums">
            Aktif Seri: <strong className="text-slate-900">{save.dailyBonus?.streak ?? 0} Gün</strong> ·
            Toplam Alınan: <strong className="text-slate-900">{save.dailyBonus?.totalClaimed ?? 0}</strong>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenShop}
              className="min-h-[44px] px-4 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4 text-amber-500" />
              <span>Mağaza</span>
            </button>

            {claimable ? (
              <button
                type="button"
                onClick={handleClaim}
                className="min-h-[46px] px-5 py-2 clay-cushion-amber font-display-turf font-black text-base tracking-wide flex items-center gap-2 whitespace-nowrap"
              >
                <Gift className="w-4 h-4" />
                <span>ÖDÜLÜ AL (+{preview.rewardTokens} Jeton)</span>
              </button>
            ) : (
              <div className="min-h-[44px] px-4 py-2 clay-btn-emerald text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap">
                <Check className="w-4 h-4" />
                <span>Bugünkü Ödül Alındı · Yarın Tekrar Gel</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface CosmeticShopScreenProps {
  save: CareerSaveData;
  onPurchaseGear: (item: CosmeticGearItem) => void;
  onEquipGear: (slot: CosmeticGearSlot, itemId: string | null) => void;
  onOpenDailyBonus: () => void;
  onBack: () => void;
}

export const CosmeticShopScreen: React.FC<CosmeticShopScreenProps> = ({
  save,
  onPurchaseGear,
  onEquipGear,
  onOpenDailyBonus,
  onBack,
}) => {
  const [slotFilter, setSlotFilter] = useState<'all' | CosmeticGearSlot>('all');
  const [previewItem, setPreviewItem] = useState<CosmeticGearItem | null>(null);
  const [page, setPage] = useState(0);

  const activeHorse = HORSES.find((h) => h.id === save.selectedHorseId) ?? HORSES[2];
  const activeJockey = JOCKEYS.find((j) => j.id === save.selectedJockeyId) ?? JOCKEYS[0];

  const previewGear: EquippedHorseGear = useMemo(() => {
    const base = { ...(save.equippedGear ?? {}) };
    if (previewItem) {
      base[previewItem.slot] = previewItem.id;
    }
    return base;
  }, [save.equippedGear, previewItem]);

  const filteredItems = useMemo(() => {
    const list =
      slotFilter === 'all'
        ? COSMETIC_GEAR_CATALOG
        : COSMETIC_GEAR_CATALOG.filter((i) => i.slot === slotFilter);
    return list;
  }, [slotFilter]);

  const ITEMS_PER_PAGE = 4;
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedItems = filteredItems.slice(
    safePage * ITEMS_PER_PAGE,
    safePage * ITEMS_PER_PAGE + ITEMS_PER_PAGE
  );

  const dailyReady = canClaimDailyBonus(save);

  return (
    <div className="anim-screen-enter relative w-full min-h-[100dvh] lg:h-[100dvh] overflow-x-hidden overflow-y-auto lg:overflow-hidden clay-screen-bg flex flex-col">
      {/* Top Bar */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-3 sm:px-6 py-2.5 sm:py-3 shrink-0">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] flex items-center gap-2 px-3.5 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-amber-500" />
            <span>Ana Menü</span>
          </button>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold tracking-widest text-amber-600 uppercase truncate">
              Sınırlı Süreli Safkan Teçhizatları
            </div>
            <h1 className="font-display-turf font-black italic text-xl sm:text-2xl text-slate-900 leading-none truncate">
              HİPODROM KOZMETİK MAĞAZASI
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenDailyBonus}
            className={`min-h-[44px] px-3.5 py-2 clay-press text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap ${
              dailyReady ? 'clay-btn-amber' : 'clay-btn-cream text-slate-800'
            }`}
          >
            <Gift className="w-4 h-4" />
            <span className="hidden sm:inline">
              {dailyReady ? 'Günlük Bonus Hazır!' : 'Günlük Bonus'}
            </span>
          </button>

          <div className="min-h-[44px] px-3.5 py-2 clay-card-soft rounded-full flex items-center gap-2">
            <Coins className="w-4 h-4 text-amber-500" />
            <span className="font-mono text-sm font-black text-slate-900 tabular-nums">
              {save.tokens ?? 0}
            </span>
            <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">Jeton</span>
          </div>
        </div>
      </header>

      {/* Main Split: Interactive 3D Preview + Catalog */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 px-3 sm:px-5 pb-3 sm:pb-5 min-h-0">
        {/* Live 3D Showcase */}
        <div className="lg:col-span-6 relative min-h-[240px] sm:min-h-[280px] lg:min-h-0 rounded-[28px] overflow-hidden border-2 border-white/90 shadow-xl bg-[#5690dc]">
          <Showcase3DCanvas
            mode="stable"
            horse={activeHorse}
            jockey={activeJockey}
            equippedGear={previewGear}
            autoRotate
          />
          <div className="pointer-events-none absolute top-3 left-3 px-3.5 py-1.5 clay-card-dark rounded-full text-xs">
            <span className="text-sky-200">3D Önizleme: </span>
            <strong className="text-white">{activeHorse.name}</strong>
            {previewItem && (
              <span className="text-amber-300 font-bold"> · {previewItem.name}</span>
            )}
          </div>
          {previewItem && (
            <button
              type="button"
              onClick={() => setPreviewItem(null)}
              className="absolute bottom-3 left-3 min-h-[40px] px-3.5 py-1.5 clay-btn-cream clay-press text-xs font-extrabold text-slate-800"
            >
              Kuşanılan Görünüme Dön
            </button>
          )}
        </div>

        {/* Gear Catalog */}
        <div className="lg:col-span-6 clay-card flex flex-col lg:min-h-0 lg:overflow-hidden p-3 sm:p-4 gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 pb-1">
            <button
              type="button"
              onClick={() => {
                playUiSound('tab', 0.4, false);
                setSlotFilter('all');
                setPage(0);
              }}
              className={`min-h-[40px] px-3.5 py-1.5 clay-press text-xs font-extrabold whitespace-nowrap ${
                slotFilter === 'all' ? 'clay-btn-amber' : 'clay-btn-cream text-slate-700'
              }`}
            >
              Tümü ({COSMETIC_GEAR_CATALOG.length})
            </button>
            {(Object.keys(COSMETIC_SLOT_LABELS) as CosmeticGearSlot[]).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setSlotFilter(slot);
                  setPage(0);
                }}
                className={`min-h-[40px] px-3.5 py-1.5 clay-press text-xs font-extrabold whitespace-nowrap ${
                  slotFilter === slot ? 'clay-btn-amber' : 'clay-btn-cream text-slate-700'
                }`}
              >
                {COSMETIC_SLOT_LABELS[slot]}
              </button>
            ))}
          </div>

          <div
            key={`${slotFilter}-${safePage}`}
            className="anim-tab-panel lg:flex-1 lg:min-h-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-rows-2 gap-3 lg:overflow-hidden p-0.5"
          >
            {pagedItems.map((item) => {
              const isUnlocked = save.unlockedGearIds.includes(item.id);
              const isEquipped = save.equippedGear?.[item.slot] === item.id;
              const isPreviewing = previewItem?.id === item.id;
              const canAfford = (save.tokens ?? 0) >= item.priceTokens;
              const timer = getLimitedTimeRemainingLabel(item);

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    playUiSound('nav', 0.35, false);
                    setPreviewItem(item);
                  }}
                  className={`p-3.5 rounded-3xl flex flex-col justify-between gap-2 cursor-pointer transition-transform min-h-[146px] lg:min-h-0 ${
                    isEquipped
                      ? 'clay-btn-emerald'
                      : isPreviewing
                        ? 'clay-card ring-2 ring-amber-400'
                        : 'clay-card-soft hover:-translate-y-0.5'
                  }`}
                >
                  <div className="flex flex-col gap-1.5 min-h-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-8 h-8 rounded-xl border-2 flex items-center justify-center shrink-0 shadow-sm"
                          style={{
                            backgroundColor: item.primaryColor,
                            borderColor: item.accentColor,
                          }}
                        >
                          <Sparkles className="w-4 h-4 text-white" />
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-[10px] font-extrabold uppercase tracking-wide truncate ${
                              isEquipped ? 'text-emerald-950/75' : 'text-amber-600'
                            }`}
                          >
                            {COSMETIC_SLOT_LABELS[item.slot]}
                          </div>
                          <h3 className="font-extrabold text-sm text-slate-900 truncate">
                            {item.name}
                          </h3>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-extrabold shrink-0 ${
                          timer.isExpiringSoon ? 'text-rose-600' : 'text-amber-700'
                        }`}
                      >
                        {item.badgeLabel}
                      </span>
                    </div>

                    <p
                      className={`text-[11px] leading-snug line-clamp-2 ${
                        isEquipped ? 'text-emerald-950/85' : 'text-slate-600'
                      }`}
                    >
                      {item.description}
                    </p>

                    <div
                      className={`flex items-center gap-1.5 text-[10px] font-mono font-bold ${
                        isEquipped ? 'text-emerald-950/80' : 'text-slate-500'
                      }`}
                    >
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{timer.label}</span>
                    </div>
                  </div>

                  <div
                    className="shrink-0 flex items-center justify-between gap-2 pt-2 border-t border-slate-300/50"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isUnlocked ? (
                      <>
                        <span
                          className={`text-[11px] font-extrabold flex items-center gap-1 ${
                            isEquipped ? 'text-emerald-950' : 'text-emerald-700'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" /> Sahip Olunan
                        </span>
                        {isEquipped ? (
                          <button
                            type="button"
                            onClick={() => {
                              playUiSound('nav', 0.4, false);
                              onEquipGear(item.slot, null);
                            }}
                            className="min-h-[38px] px-3.5 py-1 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 whitespace-nowrap"
                          >
                            Çıkar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              playUiSound('confirm', 0.4, false);
                              setPreviewItem(null);
                              onEquipGear(item.slot, item.id);
                            }}
                            className="min-h-[38px] px-4 py-1 clay-btn-emerald clay-press text-xs font-black whitespace-nowrap"
                          >
                            Kuşan
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-1 font-mono text-xs font-black text-amber-700 tabular-nums">
                          <Coins className="w-3.5 h-3.5 text-amber-500" />
                          <span>{item.priceTokens} Jeton</span>
                        </div>
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => {
                            playUiSound('confirm', 0.4, false);
                            setPreviewItem(null);
                            onPurchaseGear(item);
                          }}
                          className={`min-h-[38px] px-3.5 py-1 text-xs font-black flex items-center gap-1 whitespace-nowrap ${
                            canAfford
                              ? 'clay-btn-amber clay-press'
                              : 'clay-inset text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          {!canAfford && <Lock className="w-3 h-3" />}
                          <span>{canAfford ? 'Kilidi Aç' : 'Yetersiz Jeton'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination Footer */}
          <div className="shrink-0 flex items-center justify-between pt-2 border-t border-sky-200/70">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => {
                playUiSound('tab', 0.4, false);
                setPage((p) => Math.max(0, p - 1));
              }}
              className={`min-h-[42px] px-3.5 py-1.5 text-xs font-extrabold flex items-center gap-1 ${
                safePage === 0
                  ? 'clay-inset text-slate-400 cursor-not-allowed'
                  : 'clay-btn-cream clay-press text-slate-800'
              }`}
            >
              <ChevronLeft className="w-4 h-4 text-amber-500" />
              <span>Önceki</span>
            </button>
            <span className="font-mono text-xs font-extrabold text-slate-700 tabular-nums">
              Sayfa {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => {
                playUiSound('tab', 0.4, false);
                setPage((p) => Math.min(totalPages - 1, p + 1));
              }}
              className={`min-h-[42px] px-3.5 py-1.5 text-xs font-extrabold flex items-center gap-1 ${
                safePage >= totalPages - 1
                  ? 'clay-inset text-slate-400 cursor-not-allowed'
                  : 'clay-btn-cream clay-press text-slate-800'
              }`}
            >
              <span>Sonraki</span>
              <ChevronRight className="w-4 h-4 text-amber-500" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface TrophyGalleryScreenProps {
  save: CareerSaveData;
  onGoToCalendar: () => void;
  onBack: () => void;
}

const SURFACE_LABELS: Record<SurfaceType, string> = {
  turf: 'Çim Pist',
  dirt: 'Kum Pist',
  synthetic: 'Sentetik Pist',
};

export const TrophyGalleryScreen: React.FC<TrophyGalleryScreenProps> = ({
  save,
  onGoToCalendar,
  onBack,
}) => {
  const [selected, setSelected] = useState<TrophyGalleryEntry | null>(null);
  const [page, setPage] = useState(0);
  const items = save.trophyGallery ?? [];
  const PER_PAGE = 3;
  const totalPages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleItems = items.slice(safePage * PER_PAGE, safePage * PER_PAGE + PER_PAGE);

  return (
    <div className="anim-screen-enter w-full h-[100dvh] overflow-x-hidden overflow-y-auto md:overflow-hidden clay-screen-bg flex flex-col">
      <header className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-8 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              playUiSound('back', 0.4, false);
              onBack();
            }}
            className="min-h-[44px] flex items-center gap-2 px-3.5 py-2 clay-btn-cream clay-press text-xs font-extrabold text-slate-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-amber-500" />
            <span>Ana Menü</span>
          </button>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold tracking-widest text-amber-600 uppercase truncate">
              Otomatik Kupa Zafer Kayıtları
            </div>
            <h1 className="font-display-turf font-black italic text-xl sm:text-3xl text-slate-900 leading-none truncate">
              ŞAMPİYONLUK GALERİSİ
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {items.length > PER_PAGE && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.max(0, p - 1));
                }}
                className="min-h-[42px] px-3 clay-btn-cream clay-press text-xs font-bold disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4 text-amber-500" />
              </button>
              <span className="font-mono text-xs font-bold text-slate-700 tabular-nums px-1">
                {safePage + 1}/{totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  playUiSound('tab', 0.4, false);
                  setPage((p) => Math.min(totalPages - 1, p + 1));
                }}
                className="min-h-[42px] px-3 clay-btn-cream clay-press text-xs font-bold disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4 text-amber-500" />
              </button>
            </div>
          )}
          <div className="min-h-[42px] px-3.5 py-2 clay-card-soft rounded-full text-xs font-extrabold text-slate-800 flex items-center gap-2 whitespace-nowrap">
            <Camera className="w-4 h-4 text-amber-500" />
            <span className="tabular-nums">{items.length} Kare</span>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 p-4 sm:p-6 max-w-7xl w-full mx-auto flex flex-col justify-center">
        {items.length === 0 ? (
          <div className="clay-card p-7 sm:p-9 text-center flex flex-col items-center gap-4 max-w-xl mx-auto">
            <div className="w-16 h-16 rounded-3xl clay-btn-amber flex items-center justify-center">
              <Trophy className="w-8 h-8" />
            </div>
            <h2 className="font-display-turf font-black italic text-2xl sm:text-3xl text-slate-900">
              Galeri Henüz Boş
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Kariyer etaplarında birinci gelip kupa kazandığında, zafer anındaki atının ve
              kutlama yapan jokeyinin yüksek çözünürlüklü fotoğrafı otomatik olarak bu galeriye
              kaydedilir.
            </p>
            <button
              type="button"
              onClick={onGoToCalendar}
              className="min-h-[46px] px-6 py-2.5 clay-cushion-amber font-display-turf font-black text-base tracking-wide flex items-center gap-2 whitespace-nowrap"
            >
              <Calendar className="w-4 h-4" />
              <span>Kariyer Takvimine Git</span>
            </button>
          </div>
        ) : (
          <div
            key={safePage}
            className="anim-tab-panel grid grid-cols-1 md:grid-cols-3 gap-4 max-h-full"
          >
            {visibleItems.map((entry) => (
              <article
                key={entry.id}
                onClick={() => setSelected(entry)}
                className="group clay-card overflow-hidden cursor-pointer flex flex-col transition-transform hover:-translate-y-1"
              >
                <div className="relative aspect-video bg-slate-900 overflow-hidden m-2 rounded-2xl">
                  <img
                    src={entry.snapshotDataUrl}
                    alt={`${entry.trophyName} - ${entry.horseName}`}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                  <div className="absolute top-2.5 left-2.5 px-2.5 py-1 clay-btn-amber text-[11px] font-black flex items-center gap-1">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>{entry.trophyName}</span>
                  </div>
                  <div className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full clay-btn-cream flex items-center justify-center text-slate-800">
                    <Maximize2 className="w-4 h-4" />
                  </div>
                </div>

                <div className="px-4 pb-4 pt-1 flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display-turf font-black italic text-xl text-slate-900 truncate">
                      {entry.raceName}
                    </h3>
                    <span className="font-mono text-xs font-extrabold text-amber-600 tabular-nums shrink-0">
                      {formatRaceTime(entry.finishTimeSec, 2)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    <strong className="text-slate-900">{entry.horseName}</strong> · Jokey:{' '}
                    {entry.jockeyName}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1.5 border-t border-sky-200/70">
                    <span className="truncate">
                      {entry.hippodromeName} · {entry.distanceMeters}m
                    </span>
                    <span className="text-emerald-700 font-bold shrink-0">
                      {formatTurfMargin(entry.marginSec)}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {selected && (
        <div
          className="fixed inset-0 z-50 bg-[#0d1c38]/80 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-5xl clay-card overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-sky-200/70">
              <div className="flex items-center gap-2.5 min-w-0">
                <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
                <span className="font-display-turf font-black italic text-xl text-slate-900 truncate">
                  {selected.trophyName} — {selected.horseName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="min-h-[42px] min-w-[42px] clay-btn-cream clay-press rounded-full flex items-center justify-center text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video bg-slate-950">
              <img
                src={selected.snapshotDataUrl}
                alt={selected.trophyName}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="px-4 py-3 bg-sky-50/90 border-t border-sky-200/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 font-semibold">
              <span>
                {selected.raceName} · {selected.hippodromeName} ({selected.distanceMeters}m{' '}
                {SURFACE_LABELS[selected.surface]})
              </span>
              <span className="font-mono text-amber-700 tabular-nums">
                Jokey: {selected.jockeyName} · Süre: {formatRaceTime(selected.finishTimeSec, 3)} ·{' '}
                {new Date(selected.timestamp).toLocaleDateString('tr-TR')}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
