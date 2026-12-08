import { CosmeticGearItem, CosmeticGearSlot, EquippedHorseGear } from '../types/game';

export const COSMETIC_SLOT_LABELS: Record<CosmeticGearSlot, string> = {
  bridle: 'Başlık & Dizgin',
  headgear: 'Kulaklık & Gölgelik',
  leg_wraps: 'Bandaj & Getr',
  saddle_pad: 'Eyer Örtüsü',
};

const NOW_BASE = Date.now();
const DAY_MS = 86_400_000;

export const COSMETIC_GEAR_CATALOG: CosmeticGearItem[] = [
  {
    id: 'bridle_gold_pro',
    slot: 'bridle',
    name: 'Altın Tokalı Pro Deri Başlık',
    description: 'El işçiliği koyu kestane deri üzerine 24 ayar altın pirinç halkalı yarış başlığı.',
    badgeLabel: 'Lüks Seri',
    priceTokens: 140,
    primaryColor: '#5b2b15',
    accentColor: '#f59e0b',
    styleVariant: 'pro_leather',
    expiresAtMs: NOW_BASE + 14 * DAY_MS,
  },
  {
    id: 'bridle_cobalt_sport',
    slot: 'bridle',
    name: 'Kobalt Mavi Sprint Başlığı',
    description: 'Yüksek hızlarda aerodinamik oturan hafif sentetik yarış başlığı.',
    badgeLabel: 'Yeni Sezon',
    priceTokens: 110,
    primaryColor: '#1d4ed8',
    accentColor: '#f8fafc',
    styleVariant: 'classic',
    expiresAtMs: NOW_BASE + 9 * DAY_MS,
  },
  {
    id: 'headgear_emerald_bonnet',
    slot: 'headgear',
    name: 'Zümrüt Ses Yalıtımlı Kulaklık',
    description: 'Tribün gürültüsünü süzerek safkanın odaklanmasını simgeleyen profesyonel kulaklık.',
    badgeLabel: 'Sınırlı',
    priceTokens: 165,
    primaryColor: '#059669',
    accentColor: '#fde047',
    styleVariant: 'ear_bonnet',
    expiresAtMs: NOW_BASE + 5 * DAY_MS,
  },
  {
    id: 'headgear_crimson_shadow',
    slot: 'headgear',
    name: 'Kızıl Burun Gölgeliği (Shadow Roll)',
    description: 'Aşağı bakış odaklanmasını artıran peluş burun bandı.',
    badgeLabel: 'Kupa Serisi',
    priceTokens: 150,
    primaryColor: '#dc2626',
    accentColor: '#f8fafc',
    styleVariant: 'shadow_roll',
    expiresAtMs: NOW_BASE + 7 * DAY_MS,
  },
  {
    id: 'wraps_amber_carbon',
    slot: 'leg_wraps',
    name: 'Kehribar Koruma Bandajı',
    description: 'Çim ve kum sıçramalarına karşı dört bacak profesyonel tendon sargısı.',
    badgeLabel: 'Popüler',
    priceTokens: 95,
    primaryColor: '#d97706',
    accentColor: '#1e293b',
    styleVariant: 'classic',
    expiresAtMs: NOW_BASE + 18 * DAY_MS,
  },
  {
    id: 'wraps_ivory_classic',
    slot: 'leg_wraps',
    name: 'Fildişi Gazi Bandaj Seti',
    description: 'Gazi Günü geleneğine özel saf beyaz & lacivert şeritli bandaj takımı.',
    badgeLabel: 'Derbi',
    priceTokens: 130,
    primaryColor: '#f8fafc',
    accentColor: '#1e3a8a',
    styleVariant: 'classic',
    expiresAtMs: NOW_BASE + 6 * DAY_MS,
  },
  {
    id: 'pad_royal_velvet',
    slot: 'saddle_pad',
    name: 'Kraliyet Kadife Eyer Örtüsü',
    description: 'Altın sırma işlemeli, numara penceresi kontrastlı şampiyona eyer örtüsü.',
    badgeLabel: 'Efsane',
    priceTokens: 190,
    primaryColor: '#1e293b',
    accentColor: '#f59e0b',
    styleVariant: 'pro_leather',
    expiresAtMs: NOW_BASE + 4 * DAY_MS,
  },
  {
    id: 'pad_turquoise_breeze',
    slot: 'saddle_pad',
    name: 'Turkuaz Nefes Alır Örtü',
    description: 'Sıcak yaz koşuları için hafif dokulu modern yarış eyer örtüsü.',
    badgeLabel: 'Yaz',
    priceTokens: 120,
    primaryColor: '#0284c7',
    accentColor: '#fef08a',
    styleVariant: 'classic',
    expiresAtMs: NOW_BASE + 12 * DAY_MS,
  },
];

export function getLimitedTimeRemainingLabel(
  item: CosmeticGearItem,
  now = Date.now()
): { label: string; isExpiringSoon: boolean } {
  if (!item.expiresAtMs) {
    return { label: 'Sezon Koleksiyonu', isExpiringSoon: false };
  }
  const remMs = Math.max(0, item.expiresAtMs - now);
  const days = Math.floor(remMs / DAY_MS);
  const hours = Math.floor((remMs % DAY_MS) / 3_600_000);
  if (days >= 1) {
    return {
      label: `Kalan: ${days} gün ${hours} sa`,
      isExpiringSoon: days <= 5,
    };
  }
  return {
    label: `Son ${Math.max(1, hours)} saat`,
    isExpiringSoon: true,
  };
}

export function resolveEquippedGearItems(
  equipped?: EquippedHorseGear
): Partial<Record<CosmeticGearSlot, CosmeticGearItem>> {
  if (!equipped) return {};
  const result: Partial<Record<CosmeticGearSlot, CosmeticGearItem>> = {};
  (Object.keys(equipped) as CosmeticGearSlot[]).forEach((slot) => {
    const id = equipped[slot];
    if (!id) return;
    const found = COSMETIC_GEAR_CATALOG.find((item) => item.id === id);
    if (found) result[slot] = found;
  });
  return result;
}
