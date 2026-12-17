import type { BaseUnit, OutletSettings, RatePlan, TableType, TaxCategory } from '../lib/engine';

export const OUTLET_SETTINGS: OutletSettings = {
  outletName: 'Coffee & Cue Makassar',
  outletAddress: 'Jl. Penghibur No. 48, Losari, Kota Makassar',
  outletPhone: '0411-892-4410',
  serviceBps: 500,
  taxBps: {
    fnb: 1000,
    hiburan: 1000,
    hiburan_khusus: 4000,
  },
  sessionRoundUpMinutes: 15,
  sessionMinimumMinutes: 60,
  cashierMaxDiscountBps: 1000,
  openTime: '10:00',
  closeTime: '02:00',
  dayStartHour: 6,
};

export interface DemoUser {
  id: string;
  name: string;
  role: 'owner' | 'manager' | 'cashier' | 'kitchen';
  roleLabel: string;
  pin: string;
  avatarInitials: string;
  summary: string;
}

export const DEMO_USERS: DemoUser[] = [
  {
    id: 'usr-andi',
    name: 'Andi Pratama',
    role: 'owner',
    roleLabel: 'Pemilik Usaha',
    pin: '1122',
    avatarInitials: 'AP',
    summary: 'Pantau omzet harian, margin HPP terendah, okupansi meja biliar & jejak audit permanen.',
  },
  {
    id: 'usr-rina',
    name: 'Rina Kusuma',
    role: 'manager',
    roleLabel: 'Manajer Outlet',
    pin: '2233',
    avatarInitials: 'RK',
    summary: 'Atur resep & HPP otomatis per gram/ml, stok opname, paket tarif & persetujuan diskon >10%.',
  },
  {
    id: 'usr-sari',
    name: 'Sari Dewi',
    role: 'cashier',
    roleLabel: 'Kasir Shift Sore',
    pin: '3344',
    avatarInitials: 'SD',
    summary: 'Kasir PWA offline-first super cepat, kontrol 8 meja biliar, bayar campuran & cetak struk QR.',
  },
  {
    id: 'usr-budi',
    name: 'Budi Santoso',
    role: 'cashier',
    roleLabel: 'Kasir Shift Malam',
    pin: '4455',
    avatarInitials: 'BS',
    summary: 'Mode Smoked Glass malam hari & serah terima meja lintas pergantian shift tanpa henti.',
  },
];

export type MenuCategory = 'Kopi Signature' | 'Non-Kopi' | 'Makanan' | 'Cemilan';

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  price: number;
  taxCategory: TaxCategory;
  active: boolean;
  rating: string;
  tag?: string;
  notes: string;
  image: string;
  accentColor: string;
  soldToday: number;
}

// 12 Curated Demo Menu Items with realistic dark-roast studio photography
export const DEMO_MENU_ITEMS: MenuItem[] = [
  {
    id: 'menu-1',
    name: 'Velvet Palm Espresso Latte',
    category: 'Kopi Signature',
    price: 28000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.9',
    tag: 'Signature',
    notes: 'Double ristretto Toraja Sapan, susu segar & gula aren organik',
    image: '/images/v2/hero-iced-palm-latte.jpg',
    accentColor: 'bg-[#C68B59] text-[#110B08]',
    soldToday: 42,
  },
  {
    id: 'menu-2',
    name: 'Artisan Caffè Latte',
    category: 'Kopi Signature',
    price: 32000,
    taxCategory: 'fnb',
    active: true,
    rating: '5.0',
    tag: 'Barista Pick',
    notes: 'Silky microfoam rosetta dengan house blend medium-dark roast',
    image: '/images/v2/hero-hot-rosetta-latte.jpg',
    accentColor: 'bg-[#D9A875] text-[#110B08]',
    soldToday: 29,
  },
  {
    id: 'menu-3',
    name: 'Cold Brew Citrus Tonic',
    category: 'Kopi Signature',
    price: 34000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.8',
    tag: '18-Hour Brew',
    notes: 'Cold brew seduh 18 jam, sparkling tonic & blood orange kering',
    image: '/images/drink-coldbrew-tonic.jpg',
    accentColor: 'bg-[#6E4534] text-[#F4EAE0]',
    soldToday: 24,
  },
  {
    id: 'menu-4',
    name: 'Iced Toraja Americano',
    category: 'Kopi Signature',
    price: 24000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.8',
    notes: 'Single origin Toraja Sapan, catatan dark cocoa & caramel bersih',
    image: '/images/espresso-extraction.jpg',
    accentColor: 'bg-[#2C1F17] text-[#F4EAE0]',
    soldToday: 18,
  },
  {
    id: 'menu-5',
    name: 'Ceremonial Matcha Oat',
    category: 'Non-Kopi',
    price: 36000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.9',
    tag: 'Margin Cek',
    notes: 'Uji matcha grade seremonial berlapis oat milk barista dingin',
    image: '/images/v2/hero-matcha-cloud.jpg',
    accentColor: 'bg-[#1F5137] text-[#F4EAE0]',
    soldToday: 21,
  },
  {
    id: 'menu-6',
    name: 'Spiced Lychee Jasmine',
    category: 'Non-Kopi',
    price: 26000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.7',
    notes: 'Seduhan dingin teh melati organik, leci utuh & hint jeruk',
    image: '/images/drink-coldbrew-tonic.jpg',
    accentColor: 'bg-[#8F5B3C] text-[#F4EAE0]',
    soldToday: 19,
  },
  {
    id: 'menu-7',
    name: 'Belgian Dark Hazelnut',
    category: 'Non-Kopi',
    price: 32000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.9',
    notes: '70% dark couverture cocoa & hazelnut panggang lembut',
    image: '/images/drink-velvet-latte.jpg',
    accentColor: 'bg-[#3D2B20] text-[#F4EAE0]',
    soldToday: 15,
  },
  {
    id: 'menu-8',
    name: 'Nasi Goreng Cue Spesial',
    category: 'Makanan',
    price: 42000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.9',
    tag: 'Favorit Meja',
    notes: 'Ayam asap rempah, telur mata sapi setengah matang & acar segar',
    image: '/images/food-truffle-platter.jpg',
    accentColor: 'bg-[#C68B59] text-[#110B08]',
    soldToday: 27,
  },
  {
    id: 'menu-9',
    name: 'Chicken Katsu Curry Rice',
    category: 'Makanan',
    price: 46000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.8',
    notes: 'Dada ayam katsu renyah disiram saus kari Jepang hangat',
    image: '/images/food-truffle-platter.jpg',
    accentColor: 'bg-[#6E4534] text-[#F4EAE0]',
    soldToday: 16,
  },
  {
    id: 'menu-10',
    name: 'Classic Espresso Tiramisu',
    category: 'Cemilan',
    price: 38000,
    taxCategory: 'fnb',
    active: true,
    rating: '5.0',
    tag: 'Chef Craft',
    notes: 'Ladyfinger rendam espresso house blend, mascarpone & dark cocoa',
    image: '/images/food-tiramisu.jpg',
    accentColor: 'bg-[#3D2B20] text-[#F4EAE0]',
    soldToday: 35,
  },
  {
    id: 'menu-11',
    name: 'Truffle Parmesan Fries',
    category: 'Cemilan',
    price: 28000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.8',
    tag: 'Sharing',
    notes: 'Kentang shoestring renyah, minyak truffle & taburan parmesan',
    image: '/images/food-truffle-platter.jpg',
    accentColor: 'bg-[#D9A875] text-[#110B08]',
    soldToday: 31,
  },
  {
    id: 'menu-12',
    name: 'Lounge Billiard Platter',
    category: 'Cemilan',
    price: 54000,
    taxCategory: 'fnb',
    active: true,
    rating: '4.9',
    tag: 'Grup',
    notes: 'Chicken bites, truffle fries, sosis panggang & saus aioli spesial',
    image: '/images/food-truffle-platter.jpg',
    accentColor: 'bg-[#1F5137] text-[#F4EAE0]',
    soldToday: 22,
  },
];

// Curated Hero Showcase Drinks (seamless studio-isolated on #0E0A08 + wired to real recipes)
export const HERO_SHOWCASE_DRINKS = [
  {
    id: 'hero-1',
    menuId: 'menu-1',
    shortName: 'Palm Latte',
    title: 'Velvet Palm',
    subtitle: '& Double Espresso',
    watermark: 'Velvet Latte',
    tagline: 'Slow Brewed, Served Cold',
    description:
      'Dua shot house-roast Toraja Sapan dituang di atas susu segar dingin dan gula aren organik. Setiap porsi otomatis memotong stok biji kopi, susu, dan sirup secara presisi.',
    price: 28000,
    rating: '4.9',
    image: '/images/seamless-palm-latte.jpg',
  },
  {
    id: 'hero-2',
    menuId: 'menu-2',
    shortName: 'Artisan Latte',
    title: 'Crafted Hot',
    subtitle: 'Rosetta Caffè Latte',
    watermark: 'Artisan Brew',
    tagline: 'Roasted Fresh Weekly',
    description:
      'Mikrobusa sutra dituang tangan di atas espresso crema pekat. Resep tercatat dalam satuan gram & mililiter sehingga HPP dan margin per cangkir langsung terpantau.',
    price: 32000,
    rating: '5.0',
    image: '/images/seamless-hot-latte.jpg',
  },
  {
    id: 'hero-3',
    menuId: 'menu-5',
    shortName: 'Matcha Oat',
    title: 'Ceremonial Uji',
    subtitle: 'Matcha Oat Cloud',
    watermark: 'Uji Matcha',
    tagline: 'Whisked to Order',
    description:
      'Bubuk matcha grade seremonial bersama oat milk barista dingin. Sempurna untuk menguji sensitivitas margin saat takaran bahan diubah di Editor Resep A4.',
    price: 36000,
    rating: '4.9',
    image: '/images/seamless-matcha-cloud.jpg',
  },
  {
    id: 'hero-4',
    menuId: 'menu-3',
    shortName: 'Cold Brew',
    title: '18-Hour Amber',
    subtitle: 'Cold Brew Tonic',
    watermark: 'Cold Brew',
    tagline: 'Crisp & Sparkling',
    description:
      'Ekstraksi dingin 18 jam dengan sparkling tonic dan irisan blood orange kering. Favorit tamu meja biliar malam yang dipesan langsung ke tagihan sesi aktif.',
    price: 34000,
    rating: '4.8',
    image: '/images/seamless-cold-brew.jpg',
  },
];

// 3-Minute Guided Demo Walkthrough (replaces fabricated testimonials per PRODUCT.md)
export const DEMO_WALKTHROUGH_STEPS = [
  {
    id: 'step-offline',
    stepLabel: 'Langkah 1',
    title: 'Uji Kasir Saat WiFi Mati',
    summary:
      'Aktifkan mode offline di bilah atas kasir, tambah pesanan makanan atau minuman, lalu proses pembayaran. Saat koneksi kembali, antrean tersinkron otomatis tanpa data ganda.',
    ctaLabel: 'Buka Simulasi Kasir Offline',
    targetScreen: 'K3' as const,
    triggerOffline: true,
  },
  {
    id: 'step-billiard',
    stepLabel: 'Langkah 2',
    title: 'Lihat Pecah Tarif Meja Biliar',
    summary:
      'Buka denah 8 meja biliar untuk melihat sesi aktif yang melewati batas tarif siang ke malam (17.00 WITA), lalu lanjutkan ke pembayaran untuk melihat rincian otomatis di struk.',
    ctaLabel: 'Buka Denah Meja Biliar',
    targetScreen: 'K4' as const,
    triggerOffline: false,
  },
  {
    id: 'step-hpp',
    stepLabel: 'Langkah 3',
    title: 'Ubah Takaran Resep & Margin',
    summary:
      'Geser takaran susu atau bubuk matcha di Editor Resep untuk melihat HPP per porsi dan persentase margin berubah seketika, lengkap dengan peringatan bahan menipis.',
    ctaLabel: 'Buka Editor Resep & HPP',
    targetScreen: 'A4' as const,
    triggerOffline: false,
  },
];

// Legacy export retained for compatibility (unused on P1)
export const COMMUNITY_REVIEWS = [
  {
    id: 'rev-1',
    name: 'Dimas Ardiansyah',
    role: 'Ketua Komunitas Makassar Cue',
    quote:
      'Tempat biliar paling berkelas di Losari. Kopinya serius enak, dan paling tenang karena tagihan meja dipecah otomatis per menit—nggak pernah ada salah hitung.',
    rating: 5,
  },
  {
    id: 'rev-2',
    name: 'Nadia Putri',
    role: 'Arsitek & Pelanggan Tetap',
    quote:
      'Sore buat kerja ditemani Velvet Palm Latte & Tiramisu, malam lanjut main bareng tim. Suasana gelap hangatnya bikin betah berjam-jam.',
    rating: 5,
  },
  {
    id: 'rev-3',
    name: 'Hendra Wijaya',
    role: 'Pemilik Roastery Mitra',
    quote:
      'Dari sisi operasional, sistem kasir offline & HPP resep Coffee & Cue ini bikin iri—setiap gram biji kopi terlacak dan margin menu kelihatan detik itu juga.',
    rating: 5,
  },
];

export interface Ingredient {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  avgCostPer1000: number;
  stockBalance: number;
  minStock: number;
  category: 'Kopi & Susu' | 'Sirup & Bubuk' | 'Dapur' | 'Kemasan';
}

export const DEMO_INGREDIENTS: Ingredient[] = [
  { id: 'ing-1', name: 'Biji Kopi House Blend Toraja', baseUnit: 'g', avgCostPer1000: 260000, stockBalance: 1450, minStock: 2000, category: 'Kopi & Susu' },
  { id: 'ing-2', name: 'Susu Fresh Milk UHT', baseUnit: 'ml', avgCostPer1000: 19500, stockBalance: 14200, minStock: 10000, category: 'Kopi & Susu' },
  { id: 'ing-3', name: 'Oat Milk Barista Edition', baseUnit: 'ml', avgCostPer1000: 44000, stockBalance: 2400, minStock: 4000, category: 'Kopi & Susu' },
  { id: 'ing-4', name: 'Gula Aren Cair Organik', baseUnit: 'ml', avgCostPer1000: 48000, stockBalance: 4800, minStock: 2000, category: 'Sirup & Bubuk' },
  { id: 'ing-5', name: 'Bubuk Matcha Ceremonial', baseUnit: 'g', avgCostPer1000: 1250000, stockBalance: 320, minStock: 500, category: 'Sirup & Bubuk' },
  { id: 'ing-6', name: 'Bubuk Dark Cocoa 70%', baseUnit: 'g', avgCostPer1000: 240000, stockBalance: 1850, minStock: 1000, category: 'Sirup & Bubuk' },
  { id: 'ing-7', name: 'Sirup Hazelnut', baseUnit: 'ml', avgCostPer1000: 135000, stockBalance: 1650, minStock: 750, category: 'Sirup & Bubuk' },
  { id: 'ing-8', name: 'Daun Teh Melati Premium', baseUnit: 'g', avgCostPer1000: 180000, stockBalance: 900, minStock: 400, category: 'Sirup & Bubuk' },
  { id: 'ing-9', name: 'Buah Leci Kaleng + Sirup', baseUnit: 'g', avgCostPer1000: 52000, stockBalance: 2600, minStock: 1000, category: 'Sirup & Bubuk' },
  { id: 'ing-10', name: 'Es Batu Kristal', baseUnit: 'g', avgCostPer1000: 2000, stockBalance: 32000, minStock: 15000, category: 'Kopi & Susu' },
  { id: 'ing-11', name: 'Beras Pulen Premium', baseUnit: 'g', avgCostPer1000: 16500, stockBalance: 18500, minStock: 10000, category: 'Dapur' },
  { id: 'ing-12', name: 'Fillet Dada Ayam', baseUnit: 'g', avgCostPer1000: 62000, stockBalance: 4100, minStock: 5000, category: 'Dapur' },
  { id: 'ing-13', name: 'Telur Ayam Negeri', baseUnit: 'pcs', avgCostPer1000: 2300000, stockBalance: 84, minStock: 40, category: 'Dapur' },
  { id: 'ing-14', name: 'Kentang Shoestring Beku', baseUnit: 'g', avgCostPer1000: 42000, stockBalance: 7600, minStock: 4000, category: 'Dapur' },
  { id: 'ing-15', name: 'Minyak Truffle & Parmesan', baseUnit: 'ml', avgCostPer1000: 420000, stockBalance: 380, minStock: 250, category: 'Dapur' },
  { id: 'ing-16', name: 'Sosis & Chicken Platter Mix', baseUnit: 'g', avgCostPer1000: 78000, stockBalance: 5200, minStock: 3000, category: 'Dapur' },
  { id: 'ing-17', name: 'Keju Mascarpone & Ladyfinger', baseUnit: 'g', avgCostPer1000: 215000, stockBalance: 1800, minStock: 1200, category: 'Dapur' },
  { id: 'ing-18', name: 'Blok Kari Jepang', baseUnit: 'g', avgCostPer1000: 185000, stockBalance: 1100, minStock: 600, category: 'Dapur' },
  { id: 'ing-19', name: 'Cup 14oz + Tutup + Sedotan', baseUnit: 'pcs', avgCostPer1000: 1400000, stockBalance: 210, minStock: 300, category: 'Kemasan' },
];

export interface RecipeLine {
  ingredientId: string;
  qty: number;
}

export const INITIAL_RECIPES: Record<string, RecipeLine[]> = {
  'menu-1': [
    { ingredientId: 'ing-1', qty: 18 },
    { ingredientId: 'ing-2', qty: 140 },
    { ingredientId: 'ing-4', qty: 30 },
    { ingredientId: 'ing-10', qty: 120 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-2': [
    { ingredientId: 'ing-1', qty: 18 },
    { ingredientId: 'ing-2', qty: 180 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-3': [
    { ingredientId: 'ing-1', qty: 28 },
    { ingredientId: 'ing-10', qty: 110 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-4': [
    { ingredientId: 'ing-1', qty: 18 },
    { ingredientId: 'ing-10', qty: 130 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-5': [
    { ingredientId: 'ing-5', qty: 6 },
    { ingredientId: 'ing-3', qty: 180 },
    { ingredientId: 'ing-4', qty: 15 },
    { ingredientId: 'ing-10', qty: 100 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-6': [
    { ingredientId: 'ing-8', qty: 6 },
    { ingredientId: 'ing-9', qty: 45 },
    { ingredientId: 'ing-10', qty: 120 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-7': [
    { ingredientId: 'ing-6', qty: 22 },
    { ingredientId: 'ing-2', qty: 160 },
    { ingredientId: 'ing-7', qty: 20 },
    { ingredientId: 'ing-10', qty: 100 },
    { ingredientId: 'ing-19', qty: 1 },
  ],
  'menu-8': [
    { ingredientId: 'ing-11', qty: 180 },
    { ingredientId: 'ing-12', qty: 85 },
    { ingredientId: 'ing-13', qty: 1 },
  ],
  'menu-9': [
    { ingredientId: 'ing-11', qty: 180 },
    { ingredientId: 'ing-12', qty: 130 },
    { ingredientId: 'ing-18', qty: 35 },
  ],
  'menu-10': [
    { ingredientId: 'ing-17', qty: 65 },
    { ingredientId: 'ing-1', qty: 12 },
    { ingredientId: 'ing-6', qty: 8 },
  ],
  'menu-11': [
    { ingredientId: 'ing-14', qty: 180 },
    { ingredientId: 'ing-15', qty: 10 },
  ],
  'menu-12': [
    { ingredientId: 'ing-16', qty: 220 },
    { ingredientId: 'ing-14', qty: 140 },
  ],
};

export const DEMO_RATE_PLANS: RatePlan[] = [
  { id: 'rp-1', name: 'Reguler Siang (Hari Kerja)', tableType: 'regular', dayType: 'weekday', startHour: 10, endHour: 17, pricePerHour: 35000 },
  { id: 'rp-2', name: 'Reguler Malam (Hari Kerja)', tableType: 'regular', dayType: 'weekday', startHour: 17, endHour: 2, pricePerHour: 45000 },
  { id: 'rp-3', name: 'Reguler Akhir Pekan', tableType: 'regular', dayType: 'weekend', startHour: 10, endHour: 2, pricePerHour: 50000 },
  { id: 'rp-4', name: 'VIP Siang (Hari Kerja)', tableType: 'vip', dayType: 'weekday', startHour: 10, endHour: 17, pricePerHour: 65000 },
  { id: 'rp-5', name: 'VIP Malam (Hari Kerja)', tableType: 'vip', dayType: 'weekday', startHour: 17, endHour: 2, pricePerHour: 85000 },
  { id: 'rp-6', name: 'VIP Akhir Pekan', tableType: 'vip', dayType: 'weekend', startHour: 10, endHour: 2, pricePerHour: 95000 },
];

export type TableStatus = 'available' | 'running' | 'warning';

export interface PlayTable {
  id: string;
  code: string;
  name: string;
  type: TableType;
  taxCategory: TaxCategory;
  status: TableStatus;
  relayStatus: 'on' | 'off';
  session?: {
    sessionId: string;
    orderId: string;
    guestLabel: string;
    startHour: number;
    startMinute: number;
    elapsedMinutes: number;
    packageMinutes?: number;
    fnbItems: { menuItemId: string; name: string; qty: number; unitPrice: number }[];
  };
}

export const INITIAL_TABLES: PlayTable[] = [
  {
    id: 'tbl-b1',
    code: 'B1',
    name: 'Meja Biliar 1',
    type: 'regular',
    taxCategory: 'hiburan',
    status: 'running',
    relayStatus: 'on',
    session: {
      sessionId: 'ses-101',
      orderId: 'ord-7f3a91c2',
      guestLabel: 'Rombongan Kak Hendra',
      startHour: 16,
      startMinute: 10,
      elapsedMinutes: 135,
      fnbItems: [
        { menuItemId: 'menu-1', name: 'Velvet Palm Espresso Latte', qty: 2, unitPrice: 28000 },
        { menuItemId: 'menu-12', name: 'Lounge Billiard Platter', qty: 1, unitPrice: 54000 },
      ],
    },
  },
  {
    id: 'tbl-b2',
    code: 'B2',
    name: 'Meja Biliar 2',
    type: 'regular',
    taxCategory: 'hiburan',
    status: 'available',
    relayStatus: 'off',
  },
  {
    id: 'tbl-b3',
    code: 'B3',
    name: 'Meja Biliar 3',
    type: 'regular',
    taxCategory: 'hiburan',
    status: 'warning',
    relayStatus: 'on',
    session: {
      sessionId: 'ses-102',
      orderId: 'ord-4b19e08d',
      guestLabel: 'Paket 2 Jam — Rafi',
      startHour: 16,
      startMinute: 35,
      elapsedMinutes: 112,
      packageMinutes: 120,
      fnbItems: [
        { menuItemId: 'menu-4', name: 'Iced Toraja Americano', qty: 2, unitPrice: 24000 },
        { menuItemId: 'menu-11', name: 'Truffle Parmesan Fries', qty: 1, unitPrice: 28000 },
      ],
    },
  },
  {
    id: 'tbl-b4',
    code: 'B4',
    name: 'Meja Biliar 4',
    type: 'regular',
    taxCategory: 'hiburan',
    status: 'running',
    relayStatus: 'on',
    session: {
      sessionId: 'ses-103',
      orderId: 'ord-92c0f44a',
      guestLabel: 'Meja B4 — Walk-in',
      startHour: 17,
      startMinute: 45,
      elapsedMinutes: 42,
      fnbItems: [
        { menuItemId: 'menu-10', name: 'Classic Espresso Tiramisu', qty: 2, unitPrice: 38000 },
      ],
    },
  },
  { id: 'tbl-b5', code: 'B5', name: 'Meja Biliar 5', type: 'regular', taxCategory: 'hiburan', status: 'available', relayStatus: 'off' },
  { id: 'tbl-b6', code: 'B6', name: 'Meja Biliar 6', type: 'regular', taxCategory: 'hiburan', status: 'available', relayStatus: 'off' },
  {
    id: 'tbl-vip1',
    code: 'VIP1',
    name: 'VIP Lounge 1',
    type: 'vip',
    taxCategory: 'hiburan',
    status: 'running',
    relayStatus: 'on',
    session: {
      sessionId: 'ses-104',
      orderId: 'ord-e88a12b5',
      guestLabel: 'VIP — Komunitas Makassar Cue',
      startHour: 15,
      startMinute: 30,
      elapsedMinutes: 175,
      fnbItems: [
        { menuItemId: 'menu-2', name: 'Artisan Caffè Latte', qty: 3, unitPrice: 32000 },
        { menuItemId: 'menu-8', name: 'Nasi Goreng Cue Spesial', qty: 2, unitPrice: 42000 },
        { menuItemId: 'menu-12', name: 'Lounge Billiard Platter', qty: 2, unitPrice: 54000 },
      ],
    },
  },
  { id: 'tbl-vip2', code: 'VIP2', name: 'VIP Lounge 2', type: 'vip', taxCategory: 'hiburan', status: 'available', relayStatus: 'off' },
];

export interface DailyRevenuePoint {
  dateLabel: string;
  dayName: string;
  isWeekend: boolean;
  fnbRevenue: number;
  tableRevenue: number;
  ordersCount: number;
}

export const REVENUE_TREND_14D: DailyRevenuePoint[] = [
  { dateLabel: '16 Nov', dayName: 'Sen', isWeekend: false, fnbRevenue: 3120000, tableRevenue: 2180000, ordersCount: 54 },
  { dateLabel: '17 Nov', dayName: 'Sel', isWeekend: false, fnbRevenue: 2980000, tableRevenue: 2040000, ordersCount: 51 },
  { dateLabel: '18 Nov', dayName: 'Rab', isWeekend: false, fnbRevenue: 3450000, tableRevenue: 2390000, ordersCount: 59 },
  { dateLabel: '19 Nov', dayName: 'Kam', isWeekend: false, fnbRevenue: 3680000, tableRevenue: 2620000, ordersCount: 63 },
  { dateLabel: '20 Nov', dayName: 'Jum', isWeekend: false, fnbRevenue: 4620000, tableRevenue: 3580000, ordersCount: 78 },
  { dateLabel: '21 Nov', dayName: 'Sab', isWeekend: true, fnbRevenue: 6240000, tableRevenue: 4860000, ordersCount: 106 },
  { dateLabel: '22 Nov', dayName: 'Min', isWeekend: true, fnbRevenue: 5710000, tableRevenue: 4320000, ordersCount: 95 },
  { dateLabel: '23 Nov', dayName: 'Sen', isWeekend: false, fnbRevenue: 3340000, tableRevenue: 2310000, ordersCount: 58 },
  { dateLabel: '24 Nov', dayName: 'Sel', isWeekend: false, fnbRevenue: 3490000, tableRevenue: 2450000, ordersCount: 60 },
  { dateLabel: '25 Nov', dayName: 'Rab', isWeekend: false, fnbRevenue: 3820000, tableRevenue: 2740000, ordersCount: 66 },
  { dateLabel: '26 Nov', dayName: 'Kam', isWeekend: false, fnbRevenue: 4120000, tableRevenue: 2960000, ordersCount: 71 },
  { dateLabel: '27 Nov', dayName: 'Jum', isWeekend: false, fnbRevenue: 5180000, tableRevenue: 4020000, ordersCount: 86 },
  { dateLabel: '28 Nov', dayName: 'Sab', isWeekend: true, fnbRevenue: 6890000, tableRevenue: 5340000, ordersCount: 114 },
  { dateLabel: '29 Nov', dayName: 'Min', isWeekend: true, fnbRevenue: 5940000, tableRevenue: 4610000, ordersCount: 99 },
];

export interface ActivityLogEntry {
  id: string;
  time: string;
  actor: string;
  approver?: string;
  action: 'void_item' | 'discount' | 'stock_opname' | 'cash_variance' | 'table_move' | 'reprint';
  actionLabel: string;
  severity: 'warning' | 'danger' | 'info';
  detail: string;
  reason: string;
}

export const DEMO_ACTIVITY_LOGS: ActivityLogEntry[] = [
  {
    id: 'log-1',
    time: '21.14 WITA',
    actor: 'Sari Dewi (Kasir)',
    approver: 'Rina Kusuma (Manajer)',
    action: 'discount',
    actionLabel: 'Diskon 15% (> batas kasir)',
    severity: 'warning',
    detail: 'Pesanan #7F3A91C2 — Rp32.500 (VIP1)',
    reason: 'Member komunitas biliar Makassar Cue',
  },
  {
    id: 'log-2',
    time: '20.42 WITA',
    actor: 'Sari Dewi (Kasir)',
    action: 'void_item',
    actionLabel: 'Batal Item Pesanan',
    severity: 'danger',
    detail: '1× Chicken Katsu Curry Rice (#4B19E08D)',
    reason: 'Pelanggan ganti menu ke Nasi Goreng sebelum dimasak',
  },
  {
    id: 'log-3',
    time: '19.05 WITA',
    actor: 'Rina Kusuma (Manajer)',
    action: 'stock_opname',
    actionLabel: 'Koreksi Stok Opname',
    severity: 'warning',
    detail: 'Biji Kopi House Blend Toraja (−150 g)',
    reason: 'Kalibrasi dial-in espresso pagi & tumpahan hopper',
  },
  {
    id: 'log-4',
    time: '18.02 WITA',
    actor: 'Budi Santoso (Kasir)',
    action: 'cash_variance',
    actionLabel: 'Selisih Kas Tutup Shift',
    severity: 'danger',
    detail: 'Shift Pagi #SH-089 — Selisih −Rp15.000',
    reason: 'Uang kembalian receh kurang Rp15.000, sudah dicatat kasir',
  },
  {
    id: 'log-5',
    time: '17.28 WITA',
    actor: 'Sari Dewi (Kasir)',
    action: 'table_move',
    actionLabel: 'Pindah Meja Biliar',
    severity: 'info',
    detail: 'Meja B2 → B1 (Pesanan #7F3A91C2)',
    reason: 'Lampu meja B2 sedikit redup, tamu minta pindah ke B1',
  },
];

export const HEATMAP_SLOTS = ['10–12', '12–14', '14–16', '16–18', '18–20', '20–22', '22–00', '00–02'];
export const HEATMAP_DAYS = [
  { day: 'Sen', values: [18, 32, 42, 58, 72, 81, 64, 28] },
  { day: 'Sel', values: [15, 29, 38, 54, 68, 78, 58, 22] },
  { day: 'Rab', values: [22, 36, 46, 62, 76, 85, 68, 30] },
  { day: 'Kam', values: [24, 38, 50, 66, 80, 88, 72, 35] },
  { day: 'Jum', values: [28, 46, 60, 78, 92, 96, 88, 56] },
  { day: 'Sab', values: [40, 62, 76, 88, 98, 100, 94, 72] },
  { day: 'Min', values: [38, 58, 72, 84, 90, 86, 68, 34] },
];
