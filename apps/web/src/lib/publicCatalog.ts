export type MenuCategory = string;

export const DEFAULT_MENU_CATEGORIES: string[] = [
  'Kopi Signature',
  'Non-Kopi',
  'Makanan',
  'Cemilan',
];

export interface PublicMenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  price: number;
  active: boolean;
  rating: string;
  tag?: string;
  notes: string;
  image: string;
  accentColor: string;
  soldToday: number;
}

export interface PublicRatePlanItem {
  id: string;
  name: string;
  tableType: 'regular' | 'vip';
  dayType: 'weekday' | 'weekend' | 'all';
  startTime: string;
  endTime: string;
  pricePerHour: number;
}

export interface PublicTablesSummary {
  totalCount: number;
  regularCount: number;
  vipCount: number;
  vipCodes: string[];
}

export interface PublicOutletInfo {
  outletName: string;
  outletAddress: string;
  outletPhone: string;
  sessionRoundUpMinutes: number;
  sessionMinimumMinutes: number;
  openTime: string;
  closeTime: string;
  serviceBps: number;
  taxBpsFnb: number;
  taxBpsHiburan: number;
}

export const OUTLET_SETTINGS: PublicOutletInfo = {
  outletName: 'Coffee & Cue Makassar',
  outletAddress: 'Jl. Penghibur No. 48, Losari, Kota Makassar',
  outletPhone: '0811-4402-880',
  sessionRoundUpMinutes: 15,
  sessionMinimumMinutes: 60,
  openTime: '10:00',
  closeTime: '02:00',
  serviceBps: 500,
  taxBpsFnb: 1000,
  taxBpsHiburan: 1000,
};

export const DEMO_MENU_ITEMS: PublicMenuItem[] = [
  {
    id: 'menu-1',
    name: 'Velvet Palm Espresso Latte',
    category: 'Kopi Signature',
    price: 28000,
    active: true,
    rating: '4.9',
    tag: 'Signature',
    notes: 'Double ristretto Toraja Sapan, susu segar & gula aren organik',
    image: '/images/v2/hero-iced-palm-latte.webp',
    accentColor: 'bg-[#C68B59] text-[#110B08]',
    soldToday: 42,
  },
  {
    id: 'menu-2',
    name: 'Artisan Caffè Latte',
    category: 'Kopi Signature',
    price: 32000,
    active: true,
    rating: '5.0',
    tag: 'Barista Pick',
    notes: 'Silky microfoam rosetta dengan house blend medium-dark roast',
    image: '/images/v2/hero-hot-rosetta-latte.webp',
    accentColor: 'bg-[#D9A875] text-[#110B08]',
    soldToday: 29,
  },
  {
    id: 'menu-3',
    name: 'Cold Brew Citrus Tonic',
    category: 'Kopi Signature',
    price: 34000,
    active: true,
    rating: '4.8',
    tag: '18-Hour Brew',
    notes: 'Cold brew seduh 18 jam, sparkling tonic & blood orange kering',
    image: '/images/drink-coldbrew-tonic.webp',
    accentColor: 'bg-[#6E4534] text-[#F4EAE0]',
    soldToday: 24,
  },
  {
    id: 'menu-4',
    name: 'Iced Toraja Americano',
    category: 'Kopi Signature',
    price: 24000,
    active: true,
    rating: '4.8',
    notes: 'Single origin Toraja Sapan, catatan dark cocoa & caramel bersih',
    image: '/images/espresso-extraction.webp',
    accentColor: 'bg-[#2C1F17] text-[#F4EAE0]',
    soldToday: 18,
  },
  {
    id: 'menu-5',
    name: 'Ceremonial Matcha Oat',
    category: 'Non-Kopi',
    price: 36000,
    active: true,
    rating: '4.9',
    tag: 'Favorit',
    notes: 'Uji matcha grade seremonial berlapis oat milk barista dingin',
    image: '/images/v2/hero-matcha-cloud.webp',
    accentColor: 'bg-[#1F5137] text-[#F4EAE0]',
    soldToday: 21,
  },
  {
    id: 'menu-6',
    name: 'Spiced Lychee Jasmine',
    category: 'Non-Kopi',
    price: 26000,
    active: true,
    rating: '4.7',
    notes: 'Seduhan dingin teh melati organik, leci utuh & hint jeruk',
    image: '/images/drink-coldbrew-tonic.webp',
    accentColor: 'bg-[#8F5B3C] text-[#F4EAE0]',
    soldToday: 19,
  },
  {
    id: 'menu-7',
    name: 'Belgian Dark Hazelnut',
    category: 'Non-Kopi',
    price: 32000,
    active: true,
    rating: '4.9',
    notes: '70% dark couverture cocoa & hazelnut panggang lembut',
    image: '/images/drink-velvet-latte.webp',
    accentColor: 'bg-[#3D2B20] text-[#F4EAE0]',
    soldToday: 15,
  },
  {
    id: 'menu-8',
    name: 'Nasi Goreng Cue Spesial',
    category: 'Makanan',
    price: 42000,
    active: true,
    rating: '4.9',
    tag: 'Favorit Meja',
    notes: 'Ayam asap rempah, telur mata sapi setengah matang & acar segar',
    image: '/images/food-truffle-platter.webp',
    accentColor: 'bg-[#C68B59] text-[#110B08]',
    soldToday: 27,
  },
  {
    id: 'menu-9',
    name: 'Chicken Katsu Curry Rice',
    category: 'Makanan',
    price: 46000,
    active: true,
    rating: '4.8',
    notes: 'Dada ayam katsu renyah disiram saus kari Jepang hangat',
    image: '/images/food-truffle-platter.webp',
    accentColor: 'bg-[#6E4534] text-[#F4EAE0]',
    soldToday: 16,
  },
  {
    id: 'menu-10',
    name: 'Classic Espresso Tiramisu',
    category: 'Cemilan',
    price: 38000,
    active: true,
    rating: '5.0',
    tag: 'Chef Craft',
    notes: 'Ladyfinger rendam espresso house blend, mascarpone & dark cocoa',
    image: '/images/food-tiramisu.webp',
    accentColor: 'bg-[#3D2B20] text-[#F4EAE0]',
    soldToday: 35,
  },
  {
    id: 'menu-11',
    name: 'Truffle Parmesan Fries',
    category: 'Cemilan',
    price: 28000,
    active: true,
    rating: '4.8',
    tag: 'Sharing',
    notes: 'Kentang shoestring renyah, minyak truffle & taburan parmesan',
    image: '/images/food-truffle-platter.webp',
    accentColor: 'bg-[#D9A875] text-[#110B08]',
    soldToday: 31,
  },
  {
    id: 'menu-12',
    name: 'Lounge Billiard Platter',
    category: 'Cemilan',
    price: 54000,
    active: true,
    rating: '4.9',
    tag: 'Grup',
    notes: 'Chicken bites, truffle fries, sosis panggang & saus aioli spesial',
    image: '/images/food-truffle-platter.webp',
    accentColor: 'bg-[#1F5137] text-[#F4EAE0]',
    soldToday: 22,
  },
];

export const DEFAULT_PUBLIC_RATE_PLANS: PublicRatePlanItem[] = [
  {
    id: 'rate-reg-day',
    name: 'Reguler Siang',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '18:00',
    pricePerHour: 45_000,
  },
  {
    id: 'rate-reg-night',
    name: 'Reguler Malam',
    tableType: 'regular',
    dayType: 'weekday',
    startTime: '18:00',
    endTime: '02:00',
    pricePerHour: 60_000,
  },
  {
    id: 'rate-vip-day',
    name: 'Ruang VIP Privat',
    tableType: 'vip',
    dayType: 'weekday',
    startTime: '10:00',
    endTime: '02:00',
    pricePerHour: 85_000,
  },
];

export const DEFAULT_PUBLIC_TABLES: PublicTablesSummary = {
  totalCount: 8,
  regularCount: 6,
  vipCount: 2,
  vipCodes: ['VIP-1', 'VIP-2'],
};

const KNOWN_MENU_EDITORIAL: Record<
  string,
  { image: string; notes: string; tag?: string }
> = {
  'velvet palm espresso latte': {
    image: '/images/v2/hero-iced-palm-latte.webp',
    notes: 'Double ristretto Toraja Sapan, susu segar & gula aren organik',
    tag: 'Signature',
  },
  'artisan rosetta caffe latte': {
    image: '/images/v2/hero-hot-rosetta-latte.webp',
    notes: 'Silky microfoam rosetta dengan house blend medium-dark roast',
    tag: 'Barista Pick',
  },
  'artisan caffe latte': {
    image: '/images/v2/hero-hot-rosetta-latte.webp',
    notes: 'Silky microfoam rosetta dengan house blend medium-dark roast',
    tag: 'Barista Pick',
  },
  'cold brew citrus tonic': {
    image: '/images/drink-coldbrew-tonic.webp',
    notes: 'Cold brew seduh 18 jam, sparkling tonic & blood orange kering',
    tag: '18-Hour Brew',
  },
  'double espresso toraja': {
    image: '/images/espresso-extraction.webp',
    notes: 'Single origin Toraja Sapan, catatan dark cocoa & caramel bersih',
  },
  'iced toraja americano': {
    image: '/images/espresso-extraction.webp',
    notes: 'Single origin Toraja Sapan, catatan dark cocoa & caramel bersih',
  },
  'ceremonial uji matcha oat': {
    image: '/images/v2/hero-matcha-cloud.webp',
    notes: 'Uji matcha grade seremonial berlapis oat milk barista dingin',
    tag: 'Favorit',
  },
  'ceremonial matcha oat': {
    image: '/images/v2/hero-matcha-cloud.webp',
    notes: 'Uji matcha grade seremonial berlapis oat milk barista dingin',
    tag: 'Favorit',
  },
  'dark signature chocolate': {
    image: '/images/drink-velvet-latte.webp',
    notes: '70% dark couverture cocoa & susu segar panggang lembut',
  },
  'belgian dark hazelnut': {
    image: '/images/drink-velvet-latte.webp',
    notes: '70% dark couverture cocoa & hazelnut panggang lembut',
  },
  'iced earl grey citrus': {
    image: '/images/drink-coldbrew-tonic.webp',
    notes: 'Seduhan dingin teh Earl Grey bergamot & irisan jeruk segar',
  },
  'spiced lychee jasmine': {
    image: '/images/drink-coldbrew-tonic.webp',
    notes: 'Seduhan dingin teh melati organik, leci utuh & hint jeruk',
  },
  'chicken katsu curry rice': {
    image: '/images/food-truffle-platter.webp',
    notes: 'Dada ayam katsu renyah disiram saus kari Jepang hangat',
  },
  'truffle brioche toast': {
    image: '/images/food-truffle-platter.webp',
    notes: 'Roti brioche panggang mentega truffle & keju leleh hangat',
  },
  'nasi goreng cue spesial': {
    image: '/images/food-truffle-platter.webp',
    notes: 'Ayam asap rempah, telur mata sapi setengah matang & acar segar',
  },
  'classic espresso tiramisu': {
    image: '/images/food-tiramisu.webp',
    notes: 'Ladyfinger rendam espresso house blend, mascarpone & dark cocoa',
    tag: 'Chef Craft',
  },
  'truffle parmesan fries': {
    image: '/images/food-truffle-platter.webp',
    notes: 'Kentang shoestring renyah, minyak truffle & taburan parmesan',
  },
  'lounge billiard platter': {
    image: '/images/food-truffle-platter.webp',
    notes: 'Chicken bites, truffle fries, sosis panggang & saus aioli spesial',
  },
};

function normalizeMenuKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function fallbackImageForCategory(category: string): string {
  const lower = category.toLowerCase();
  if (lower.includes('makan') || lower.includes('cemil') || lower.includes('snack') || lower.includes('food')) {
    return '/images/v2/fallback-food.svg';
  }
  return '/images/v2/fallback-drink.svg';
}

function defaultNotesForCategory(category: string): string {
  const lower = category.toLowerCase();
  if (lower.includes('kopi') && !lower.includes('non')) {
    return 'Racikan kopi segar sangrai pilihan barista Coffee & Cue.';
  }
  if (lower.includes('non')) {
    return 'Minuman segar racikan bar Coffee & Cue tanpa espresso.';
  }
  if (lower.includes('makan')) {
    return 'Hidangan hangat dari dapur utama Coffee & Cue Makassar.';
  }
  return 'Sajian pendamping santai di meja kopi & lantai biliar.';
}

export function formatPublicRateSubtitle(
  plan: PublicRatePlanItem,
  vipCodes: string[] = []
): string {
  const dayLabel =
    plan.dayType === 'weekday'
      ? 'Senin - Jumat'
      : plan.dayType === 'weekend'
        ? 'Sabtu - Minggu & Libur'
        : 'Setiap Hari';
  const timeSpan = `${plan.startTime} - ${plan.endTime} WITA`;
  if (plan.tableType === 'vip' && vipCodes.length > 0) {
    return `${dayLabel}, ${timeSpan} (${vipCodes.join(' & ')})`;
  }
  return `${dayLabel}, ${timeSpan}`;
}

export interface LivePublicCatalogPayload {
  outlet: PublicOutletInfo;
  menuItems: PublicMenuItem[];
  ratePlans: PublicRatePlanItem[];
  tables: PublicTablesSummary;
}

export async function fetchPublicCatalog(): Promise<LivePublicCatalogPayload | null> {
  try {
    const res = await fetch('/api/v1/public/catalog', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      outlet?: {
        name?: string;
        address?: string;
        phone?: string | null;
        openTime?: string;
        closeTime?: string;
        sessionMinimumMinutes?: number;
        sessionRoundUpMinutes?: number;
        serviceBps?: number;
        taxBpsFnb?: number;
        taxBpsHiburan?: number;
      };
      menuItems?: Array<{
        id: string;
        category: string;
        name: string;
        price: number;
        imageUrl?: string | null;
      }>;
      ratePlans?: PublicRatePlanItem[];
      tables?: PublicTablesSummary;
    };

    const mappedItems: PublicMenuItem[] = (raw.menuItems ?? []).map((item) => {
      const editorial = KNOWN_MENU_EDITORIAL[normalizeMenuKey(item.name)];
      return {
        id: item.id,
        name: item.name,
        category: item.category,
        price: item.price,
        active: true,
        rating: '4.9',
        ...(editorial?.tag ? { tag: editorial.tag } : {}),
        notes: editorial?.notes ?? defaultNotesForCategory(item.category),
        image: item.imageUrl || editorial?.image || fallbackImageForCategory(item.category),
        accentColor: 'bg-[#C68B59] text-[#110B08]',
        soldToday: 0,
      };
    });

    return {
      outlet: {
        outletName: raw.outlet?.name || OUTLET_SETTINGS.outletName,
        outletAddress: raw.outlet?.address || OUTLET_SETTINGS.outletAddress,
        outletPhone: raw.outlet?.phone?.trim() || OUTLET_SETTINGS.outletPhone,
        openTime: raw.outlet?.openTime || OUTLET_SETTINGS.openTime,
        closeTime: raw.outlet?.closeTime || OUTLET_SETTINGS.closeTime,
        sessionMinimumMinutes:
          raw.outlet?.sessionMinimumMinutes ?? OUTLET_SETTINGS.sessionMinimumMinutes,
        sessionRoundUpMinutes:
          raw.outlet?.sessionRoundUpMinutes ?? OUTLET_SETTINGS.sessionRoundUpMinutes,
        serviceBps:
          typeof raw.outlet?.serviceBps === 'number'
            ? raw.outlet.serviceBps
            : OUTLET_SETTINGS.serviceBps,
        taxBpsFnb:
          typeof raw.outlet?.taxBpsFnb === 'number'
            ? raw.outlet.taxBpsFnb
            : OUTLET_SETTINGS.taxBpsFnb,
        taxBpsHiburan:
          typeof raw.outlet?.taxBpsHiburan === 'number'
            ? raw.outlet.taxBpsHiburan
            : OUTLET_SETTINGS.taxBpsHiburan,
      },
      menuItems: mappedItems,
      ratePlans: raw.ratePlans ?? [],
      tables: raw.tables ?? DEFAULT_PUBLIC_TABLES,
    };
  } catch {
    return null;
  }
}
