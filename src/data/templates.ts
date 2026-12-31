import type { ItemCondition, ListingItem, SpecField, TechCategory } from '../types';

export interface CategoryMeta {
  id: TechCategory;
  label: string;
  shortLabel: string;
  emoji: string;
  defaultSpecs: string[];
  commonIncludes: string[];
  placeholderTitle: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'laptop',
    label: 'Laptops & Computers',
    shortLabel: 'Laptop',
    emoji: '💻',
    defaultSpecs: ['CPU / Chip', 'RAM', 'Storage', 'Display', 'Battery Health / Cycles', 'OS / Reset Status'],
    commonIncludes: ['Original Charger', 'USB-C Cable', 'Original Box', 'Sleeve / Case', 'USB-C Hub', 'Receipt'],
    placeholderTitle: 'e.g. MacBook Pro 14" M2 Pro (16GB / 512GB)',
  },
  {
    id: 'console',
    label: 'Game Systems & Consoles',
    shortLabel: 'Game System',
    emoji: '🎮',
    defaultSpecs: ['Model / Revision', 'Storage', 'Controllers Included', 'Firmware / Mod Status', 'Games Included'],
    commonIncludes: ['Original Box', 'Dock / Stand', 'Power Cable', 'HDMI Cable', 'Extra Controller', 'Carrying Case', 'SD Card'],
    placeholderTitle: 'e.g. Nintendo Switch OLED White + Pro Controller',
  },
  {
    id: 'peripheral',
    label: 'Gaming & Tech Peripherals',
    shortLabel: 'Peripheral',
    emoji: '⌨️',
    defaultSpecs: ['Connection', 'Switches / Sensor / Panel', 'Color / Layout', 'Compatibility', 'Age / Usage'],
    commonIncludes: ['Original Box', '2.4GHz Dongle', 'Braided Cable', 'Extra Keycaps / Feet', 'Wrist Rest', 'Carrying Case'],
    placeholderTitle: 'e.g. Keychron Q1 Pro Mechanical Keyboard (Banana Switches)',
  },
  {
    id: 'mobile',
    label: 'Phones, Tablets & Handhelds',
    shortLabel: 'Mobile / Tablet',
    emoji: '📱',
    defaultSpecs: ['Storage', 'Carrier / Unlocked', 'Battery Health', 'Screen Condition', 'Color'],
    commonIncludes: ['Original Box', 'Charging Cable', 'Case', 'Screen Protector Installed', 'Stylus / Pencil'],
    placeholderTitle: 'e.g. iPad Air M2 11" 256GB Wi-Fi + Apple Pencil',
  },
  {
    id: 'audio-video',
    label: 'Audio, Monitors & Cameras',
    shortLabel: 'Audio / Video',
    emoji: '🎧',
    defaultSpecs: ['Resolution / Refresh / Driver', 'Connectivity', 'Inputs / Ports', 'Mount / Stand', 'Hours / Usage'],
    commonIncludes: ['Original Box', 'Power Adapter', 'DisplayPort / HDMI Cable', 'Audio Cable', 'Carrying Case', 'Extra Ear Pads'],
    placeholderTitle: 'e.g. Sony WH-1000XM5 Noise Cancelling Headphones',
  },
  {
    id: 'component',
    label: 'PC Parts & Accessories',
    shortLabel: 'PC Part / Other',
    emoji: '🔧',
    defaultSpecs: ['Model / Interface', 'VRAM / Capacity / Wattage', 'Mining / OC History', 'Warranty Remaining'],
    commonIncludes: ['Original Box', 'Anti-Static Bag', 'Cables / Adapters', 'Mounting Hardware', 'Receipt'],
    placeholderTitle: 'e.g. NVIDIA RTX 4070 Super Founders Edition 12GB',
  },
];

export const CATEGORY_MAP: Record<TechCategory, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<TechCategory, CategoryMeta>;

export const CONDITIONS: Array<{ id: ItemCondition; label: string; short: string; hint: string }> = [
  { id: 'brand-new', label: 'Brand New / Sealed', short: 'BNIB', hint: 'Unopened in original factory packaging' },
  { id: 'mint', label: 'Mint / Like New', short: 'Mint', hint: 'Zero visible wear, barely used' },
  { id: 'excellent', label: 'Excellent', short: 'Excellent', hint: 'Very light signs of use, works 100%' },
  { id: 'good', label: 'Good', short: 'Good', hint: 'Normal minor wear/scuffs, fully functional' },
  { id: 'fair', label: 'Fair', short: 'Fair', hint: 'Noticeable cosmetic wear, works as described' },
  { id: 'parts', label: 'For Parts / As-Is', short: 'For Parts', hint: 'Has defects or needs repair' },
];

export const DEFAULT_PAYMENT_METHODS = ['e-Transfer', 'Venmo', 'Zelle', 'Cash', 'PayPal'];

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createSpecsForCategory(category: TechCategory): SpecField[] {
  const meta = CATEGORY_MAP[category];
  return meta.defaultSpecs.map((label) => ({
    id: createId(),
    label,
    value: '',
  }));
}

export function createBlankListing(category: TechCategory = 'laptop'): ListingItem {
  const now = new Date().toISOString();
  return {
    id: createId(),
    title: '',
    brand: '',
    model: '',
    category,
    status: 'draft',
    condition: 'excellent',
    conditionNotes: '',
    currency: 'CAD',
    askingPrice: null,
    msrpPrice: null,
    obo: true,
    specs: createSpecsForCategory(category),
    includes: [],
    description: '',
    location: 'Local pickup / office handoff',
    pickupOrShip: 'both',
    paymentMethods: ['e-Transfer', 'Venmo', 'Zelle', 'Cash'],
    comps: [],
    images: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createSampleListings(): ListingItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: createId(),
      title: 'MacBook Pro 14" M2 Pro (16GB / 512GB) — Space Gray',
      brand: 'Apple',
      model: 'MacBook Pro 14 M2 Pro',
      category: 'laptop',
      status: 'ready',
      condition: 'excellent',
      conditionNotes: 'Screen is spotless, tiny hairline mark near left USB-C port. Always used in a sleeve.',
      askingPrice: 1050,
      msrpPrice: 1999,
      obo: true,
      specs: [
        { id: createId(), label: 'CPU / Chip', value: 'Apple M2 Pro (10-core CPU / 16-core GPU)' },
        { id: createId(), label: 'RAM', value: '16GB Unified Memory' },
        { id: createId(), label: 'Storage', value: '512GB SSD' },
        { id: createId(), label: 'Display', value: '14.2" Liquid Retina XDR (120Hz)' },
        { id: createId(), label: 'Battery Health / Cycles', value: '93% capacity • 68 cycles' },
        { id: createId(), label: 'OS / Reset Status', value: 'Factory reset, iCloud/Find My removed' },
      ],
      includes: ['Original Charger', 'Original Box', 'Sleeve / Case'],
      description: 'Upgraded to a new machine so letting this one go. Runs silent and fast, great for dev work or video editing. Happy to let you test it out in person.',
      location: 'Office handoff or local pickup',
      pickupOrShip: 'both',
      paymentMethods: ['e-Transfer', 'Venmo', 'Zelle', 'Cash'],
      comps: [
        { id: createId(), source: 'eBay Sold', price: 1180, condition: 'Excellent', note: 'Sold w/ charger', dateAdded: now },
        { id: createId(), source: 'Swappa', price: 1140, condition: 'Good', note: 'No box', dateAdded: now },
        { id: createId(), source: 'r/hardwareswap', price: 1075, condition: 'Excellent', note: 'Shipped price', dateAdded: now },
      ],
      images: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId(),
      title: 'Nintendo Switch OLED (White) + Pro Controller + 256GB SD',
      brand: 'Nintendo',
      model: 'Switch OLED White',
      category: 'console',
      status: 'ready',
      condition: 'mint',
      conditionNotes: 'Tempered glass screen protector applied on day one. Zero Joy-Con drift.',
      askingPrice: 265,
      msrpPrice: 440,
      obo: false,
      specs: [
        { id: createId(), label: 'Model / Revision', value: 'OLED Model (HEG-001) — White' },
        { id: createId(), label: 'Storage', value: '64GB Internal + 256GB Samsung microSD' },
        { id: createId(), label: 'Controllers Included', value: 'White Joy-Cons + Official Switch Pro Controller' },
        { id: createId(), label: 'Firmware / Mod Status', value: 'Stock / Unmodified, factory reset' },
        { id: createId(), label: 'Games Included', value: 'None (digital library wiped)' },
      ],
      includes: ['Original Box', 'Dock / Stand', 'Power Cable', 'HDMI Cable', 'Extra Controller', 'Carrying Case', 'SD Card'],
      description: 'Barely touched over the last year—mostly sat in the dock. Everything works like new and comes with a nice hard-shell travel case.',
      location: 'Office handoff or local pickup',
      pickupOrShip: 'local',
      paymentMethods: ['e-Transfer', 'Venmo', 'Zelle', 'Cash'],
      comps: [
        { id: createId(), source: 'eBay Sold', price: 295, condition: 'Complete w/ Pro Controller', dateAdded: now },
        { id: createId(), source: 'PriceCharting', price: 245, condition: 'Console CIB only', dateAdded: now },
      ],
      images: [],
      createdAt: now,
      updatedAt: now,
    },
  ];
}
