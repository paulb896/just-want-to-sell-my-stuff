import type { CompRecency, ListingItem, MarketCondition, PriceComp } from '../types';

export type CompLinkGroup = 'sold' | 'p2p' | 'canada' | 'retail';

export interface CompSearchLink {
  id: string;
  name: string;
  badge: string;
  group: CompLinkGroup;
  url: string;
  description: string;
}

export interface MarketSignal {
  id: string;
  label: string;
  detail: string;
  suggestedCondition: MarketCondition;
}

export interface PriceStats {
  count: number;
  min: number;
  max: number;
  avg: number;
  median: number;
  weightedMarket: number;
  recentCount: number;
  trendPct: number | null;
  suggestedFirmPrice: number;
  suggestedSlackPrice: number;
  suggestedQuickSale: number;
}

export const RECENCY_OPTIONS: Array<{ id: CompRecency; label: string; short: string; weight: number }> = [
  { id: '7d', label: 'Last 7 days', short: '7d', weight: 1.45 },
  { id: '30d', label: 'Last 30 days', short: '30d', weight: 1.15 },
  { id: '90d', label: '1–3 months ago', short: '90d', weight: 0.8 },
  { id: 'older', label: 'Older (3m+)', short: '3m+', weight: 0.5 },
];

export const MARKET_CONDITIONS: Array<{
  id: MarketCondition;
  label: string;
  short: string;
  hint: string;
  slackMultiplier: number;
  firmMultiplier: number;
  quickMultiplier: number;
}> = [
  {
    id: 'tight',
    label: 'Tight Supply / Rising',
    short: 'Tight Supply',
    hint: 'Memory, SSD, GPU, or high-RAM shortage — prices trending up, hold closer to recent sold comps',
    firmMultiplier: 1.03,
    slackMultiplier: 0.96,
    quickMultiplier: 0.89,
  },
  {
    id: 'normal',
    label: 'Normal Market',
    short: 'Normal',
    hint: 'Balanced used supply — standard ~9% coworker Slack discount vs eBay sold',
    firmMultiplier: 0.97,
    slackMultiplier: 0.91,
    quickMultiplier: 0.83,
  },
  {
    id: 'soft',
    label: 'High Supply / Soft',
    short: 'Soft',
    hint: 'Abundant listings or newer gen out — sharper discount to move quickly',
    firmMultiplier: 0.92,
    slackMultiplier: 0.85,
    quickMultiplier: 0.76,
  },
];

export function buildSearchQuery(item: ListingItem): string {
  const parts: string[] = [];
  if (item.brand.trim()) parts.push(item.brand.trim());
  if (item.model.trim()) parts.push(item.model.trim());
  if (parts.length === 0 && item.title.trim()) {
    return item.title.trim();
  }
  return parts.join(' ').trim();
}

export function getCompSearchLinks(item: ListingItem): CompSearchLink[] {
  const rawQuery = buildSearchQuery(item) || 'used tech';
  const q = encodeURIComponent(rawQuery);
  const kijijiSlug = encodeURIComponent(
    rawQuery
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tech'
  );

  const links: CompSearchLink[] = [
    {
      id: 'ebay-sold-ca',
      name: 'eBay.ca Sold',
      badge: 'Recent • CA',
      group: 'canada',
      url: `https://www.ebay.ca/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&_sop=13`,
      description: 'Most recently ended Canadian sold listings first',
    },
    {
      id: 'ebay-sold-us',
      name: 'eBay.com Sold',
      badge: 'Recent • US',
      group: 'sold',
      url: `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&_sop=13`,
      description: 'Most recently ended US sold listings first',
    },
    {
      id: 'canadian-hardwareswap',
      name: 'r/CanadianHardwareSwap',
      badge: 'Past Month • CA',
      group: 'canada',
      url: `https://www.reddit.com/r/CanadianHardwareSwap/search/?q=${q}&restrict_sr=1&sort=new&t=month`,
      description: 'Recent Canadian peer-to-peer tech prices (past 30 days)',
    },
    {
      id: 'hardwareswap',
      name: 'r/hardwareswap',
      badge: 'Past Month • US',
      group: 'p2p',
      url: `https://www.reddit.com/r/hardwareswap/search/?q=${q}&restrict_sr=1&sort=new&t=month`,
      description: 'Recent enthusiast peer-to-peer tech prices (past 30 days)',
    },
    {
      id: 'fb-marketplace',
      name: 'FB Marketplace',
      badge: 'Local',
      group: 'p2p',
      url: `https://www.facebook.com/marketplace/search/?query=${q}`,
      description: 'Current local pickup asking prices in your area',
    },
    {
      id: 'kijiji-ca',
      name: 'Kijiji Canada',
      badge: 'Local • CA',
      group: 'canada',
      url: `https://www.kijiji.ca/b-buy-sell/canada/${kijijiSlug}/k0c10l0`,
      description: 'Current Canadian local classifieds asking prices',
    },
    {
      id: 'swappa',
      name: 'Swappa',
      badge: 'Verified Tech',
      group: 'sold',
      url: `https://swappa.com/search?q=${q}`,
      description: 'Current verified used laptops, phones, tablets & consoles',
    },
    {
      id: 'pricecharting',
      name: 'PriceCharting',
      badge: 'Gaming',
      group: 'sold',
      url: `https://www.pricecharting.com/search-products?q=${q}&type=prices`,
      description: 'Recent Loose / CIB / New trend charts for consoles & games',
    },
    {
      id: 'mercari-sold',
      name: 'Mercari Sold',
      badge: 'Sold',
      group: 'sold',
      url: `https://www.mercari.com/search/?keyword=${q}&itemStatuses=2`,
      description: 'Completed peer-to-peer electronics & gaming sales',
    },
    {
      id: 'backmarket',
      name: 'Back Market',
      badge: 'Refurb',
      group: 'retail',
      url: `https://www.backmarket.com/en-us/search?q=${q}`,
      description: 'Warranty-backed refurbished retail benchmark',
    },
    {
      id: 'camelcamelcamel-ca',
      name: 'CamelCamelCamel CA',
      badge: 'Price History',
      group: 'canada',
      url: `https://ca.camelcamelcamel.com/search?sq=${q}`,
      description: 'Amazon.ca price history chart — spot recent price hikes',
    },
    {
      id: 'bestbuy-ca',
      name: 'Best Buy CA',
      badge: 'Retail • CA',
      group: 'canada',
      url: `https://www.bestbuy.ca/en-ca/search?search=${q}`,
      description: 'Current Canadian retail & open-box replacement cost',
    },
    {
      id: 'amazon-ca',
      name: 'Amazon.ca',
      badge: 'Retail • CA',
      group: 'canada',
      url: `https://www.amazon.ca/s?k=${q}`,
      description: 'Current Canadian retail replacement price',
    },
    {
      id: 'memory-express',
      name: 'Memory Express',
      badge: 'Parts • CA',
      group: 'canada',
      url: `https://www.memoryexpress.com/Search/Products?Search=${q}`,
      description: 'Canadian PC parts, RAM, SSD & storage retail benchmark',
    },
    {
      id: 'amazon-used',
      name: 'Amazon.com Used',
      badge: 'Retail • US',
      group: 'retail',
      url: `https://www.amazon.com/s?k=${q}&rh=p_n_condition-type%3A2224373011`,
      description: 'Current US Amazon Renewed & used retail benchmark',
    },
  ];

  // Category-specific specialist sources
  if (item.category === 'component' || item.category === 'laptop') {
    links.splice(4, 0, {
      id: 'jawa',
      name: 'Jawa.gg',
      badge: 'PC Hardware',
      group: 'p2p',
      url: `https://www.jawa.gg/shop/search?q=${q}`,
      description: 'Dedicated PC hardware, GPUs, RAM & gaming laptops',
    });
  } else if (item.category === 'peripheral') {
    links.splice(4, 0, {
      id: 'mechmarket',
      name: 'r/mechmarket',
      badge: 'Past Month',
      group: 'p2p',
      url: `https://www.reddit.com/r/mechmarket/search/?q=${q}&restrict_sr=1&sort=new&t=month`,
      description: 'Recent mechanical keyboards & desk gear sales (past 30 days)',
    });
  } else if (item.category === 'audio-video') {
    links.splice(4, 0, {
      id: 'reverb',
      name: 'Reverb',
      badge: 'Audio',
      group: 'sold',
      url: `https://reverb.com/marketplace?query=${q}`,
      description: 'Used pro audio, headphones, mics & studio gear',
    });
  }

  // Prioritize PriceCharting near the top for game consoles
  if (item.category === 'console') {
    const pcIdx = links.findIndex((l) => l.id === 'pricecharting');
    if (pcIdx > 2) {
      const [pc] = links.splice(pcIdx, 1);
      links.splice(2, 0, pc);
    }
  }

  // Boost CamelCamelCamel price history & Memory Express when item involves storage/memory/chips
  const lowerAll = `${item.title} ${item.brand} ${item.model} ${item.specs.map((s) => `${s.label} ${s.value}`).join(' ')}`.toLowerCase();
  if (/\b(expansion card|ssd|nvme|storage|ddr[45]|ram|memory|microsd|cfexpress|rtx|radeon)\b/.test(lowerAll)) {
    const cccIdx = links.findIndex((l) => l.id === 'camelcamelcamel-ca');
    if (cccIdx > 3) {
      const [ccc] = links.splice(cccIdx, 1);
      links.splice(3, 0, ccc);
    }
  }

  return links;
}

/**
 * Inspects item title, specs, and category for supply-constrained hardware
 * (DRAM/DDR5/high RAM, proprietary console storage & SSDs/NAND, discrete high-VRAM GPUs)
 * where replacement costs have risen and recent comps matter more than historical depreciation.
 */
export function detectMarketSignals(item: ListingItem): MarketSignal[] {
  const haystack = [
    item.title,
    item.brand,
    item.model,
    item.description,
    ...item.specs.map((s) => `${s.label} ${s.value}`),
  ]
    .join(' ')
    .toLowerCase();

  const signals: MarketSignal[] = [];

  if (
    /\b(storage expansion card|expansion card|wd_?black\s*c50|cfexpress|microsd\s*express)\b/.test(haystack) ||
    (/\b(seagate|wd|western digital|sandisk|lexar)\b/.test(haystack) &&
      /\b(xbox|series\s*x|series\s*s|ps5|switch|expansion|storage card)\b/.test(haystack))
  ) {
    signals.push({
      id: 'proprietary-storage-tight',
      label: 'Proprietary / Console Storage — Rising Retail',
      detail:
        'Proprietary storage cards (like Xbox Series X|S Expansion Cards and CFexpress/microSD Express) have limited substitutes and have increased in price with NAND supply tightening. Check current retail & CamelCamelCamel price history before discounting.',
      suggestedCondition: 'tight',
    });
  } else if (
    /\b(nvme|m\.2|pcie\s*gen\s*[345]|ssd|solid state|external ssd)\b/.test(haystack) ||
    (/\b(seagate|samsung|crucial|wd|western digital|sabrent|sk hynix|kingston|corsair)\b/.test(haystack) &&
      /\b(512\s*gb|1\s*tb|2\s*tb|4\s*tb|8\s*tb)\b/.test(haystack))
  ) {
    signals.push({
      id: 'nand-ssd-tight',
      label: 'SSD / NAND Flash Supply Pressure',
      detail:
        'SSD and NAND flash prices have climbed with memory/chip supply constraints. Anchor your ask to current replacement retail and last-30-day sold listings rather than older sale prices.',
      suggestedCondition: 'tight',
    });
  }

  if (
    /\b(ddr5|ddr4|so-?dimm|dimm|ecc ram|ram kit|memory kit)\b/.test(haystack) ||
    /\b(32\s*gb|36\s*gb|48\s*gb|64\s*gb|96\s*gb|128\s*gb)\b.*(ram|memory|unified|ddr)/.test(haystack) ||
    /(ram|memory|unified).*\b(32\s*gb|36\s*gb|48\s*gb|64\s*gb|96\s*gb|128\s*gb)\b/.test(haystack)
  ) {
    signals.push({
      id: 'memory-tight',
      label: 'Memory / High-RAM Premium',
      detail:
        'DRAM and high-memory configs have seen upward price pressure from chip/memory shortages. Prioritize last-30-day sold comps over older depreciation estimates.',
      suggestedCondition: 'tight',
    });
  }

  if (
    /\b(rtx\s*(3090|4070|4080|4090|5070|5080|5090)|rx\s*(7900|9070)|radeon\s*pro|quadro|m[2-5]\s*(max|ultra))\b/.test(
      haystack
    ) ||
    /\b(12\s*gb|16\s*gb|20\s*gb|24\s*gb|32\s*gb)\s*vram\b/.test(haystack)
  ) {
    signals.push({
      id: 'gpu-silicon-tight',
      label: 'High-VRAM GPU / Silicon Demand',
      detail:
        'High-VRAM GPUs and workstation chips hold elevated resale value during supply constraints — check recent sold listings before discounting.',
      suggestedCondition: 'tight',
    });
  }

  if (item.category === 'console' && /\b(oled|pro|limited|edition|unpatched|mod|cfw)\b/.test(haystack)) {
    signals.push({
      id: 'console-variant',
      label: 'Specialty Console Variant',
      detail:
        'Higher-demand console editions hold stronger floor prices — verify recent 30-day sold trends on PriceCharting and eBay Sold.',
      suggestedCondition: 'normal',
    });
  }

  return signals;
}

function getSourceWeight(source: string): number {
  const s = source.toLowerCase();
  if (s.includes('sold') || s.includes('pricecharting') || s.includes('swappa')) return 1.25;
  if (s.includes('hardwareswap') || s.includes('mechmarket') || s.includes('jawa') || s.includes('reverb')) {
    return 1.15;
  }
  if (s.includes('facebook') || s.includes('kijiji')) return 0.9;
  if (s.includes('amazon') || s.includes('best buy') || s.includes('back market')) return 0.78;
  return 1.0;
}

function getRecencyWeight(comp: PriceComp): number {
  if (comp.recency) {
    const found = RECENCY_OPTIONS.find((r) => r.id === comp.recency);
    if (found) return found.weight;
  }
  // Infer recency from dateAdded when comp.recency isn't explicitly set
  const ageDays = Math.max(0, (Date.now() - new Date(comp.dateAdded).getTime()) / (1000 * 60 * 60 * 24));
  if (ageDays <= 14) return 1.3;
  if (ageDays <= 45) return 1.1;
  if (ageDays <= 90) return 0.85;
  return 0.6;
}

function isRecentComp(comp: PriceComp): boolean {
  if (comp.recency === '7d' || comp.recency === '30d') return true;
  if (comp.recency === '90d' || comp.recency === 'older') return false;
  const ageDays = (Date.now() - new Date(comp.dateAdded).getTime()) / (1000 * 60 * 60 * 24);
  return ageDays <= 35;
}

export function computePriceStats(
  comps: PriceComp[],
  marketCondition: MarketCondition = 'normal'
): PriceStats | null {
  const validComps = comps.filter((c) => Number.isFinite(c.price) && c.price > 0);
  if (validComps.length === 0) return null;

  const prices = validComps.map((c) => c.price).sort((a, b) => a - b);
  const min = prices[0];
  const max = prices[prices.length - 1];
  const avg = Math.round(prices.reduce((acc, v) => acc + v, 0) / prices.length);

  const mid = Math.floor(prices.length / 2);
  const median =
    prices.length % 2 === 0
      ? Math.round((prices[mid - 1] + prices[mid]) / 2)
      : Math.round(prices[mid]);

  // Recency + source reliability weighted market value
  let weightedSum = 0;
  let totalWeight = 0;
  for (const comp of validComps) {
    const w = getRecencyWeight(comp) * getSourceWeight(comp.source);
    weightedSum += comp.price * w;
    totalWeight += w;
  }
  const weightedMarket = Math.round(weightedSum / (totalWeight || 1));

  // Compare recent (7d/30d) comps against older (90d/older) comps to detect price direction
  const recentComps = validComps.filter(isRecentComp);
  const olderComps = validComps.filter((c) => !isRecentComp(c));
  let trendPct: number | null = null;
  if (recentComps.length > 0 && olderComps.length > 0) {
    const recentAvg = recentComps.reduce((s, c) => s + c.price, 0) / recentComps.length;
    const olderAvg = olderComps.reduce((s, c) => s + c.price, 0) / olderComps.length;
    if (olderAvg > 0) {
      trendPct = Math.round(((recentAvg - olderAvg) / olderAvg) * 100);
    }
  }

  // Apply market condition multipliers anchored to the recency-weighted market figure
  const conditionMeta =
    MARKET_CONDITIONS.find((m) => m.id === marketCondition) ?? MARKET_CONDITIONS[1];

  // If recent comps themselves show a strong upward trend (>5%), give a gentle additional lift
  const trendBoost = trendPct != null && trendPct >= 5 ? 1 + Math.min(trendPct, 15) * 0.0025 : 1;

  const roundTo5 = (n: number) => (n >= 50 ? Math.round(n / 5) * 5 : Math.round(n));
  const suggestedFirmPrice = roundTo5(weightedMarket * conditionMeta.firmMultiplier * trendBoost);
  const suggestedSlackPrice = roundTo5(weightedMarket * conditionMeta.slackMultiplier * trendBoost);
  const suggestedQuickSale = roundTo5(weightedMarket * conditionMeta.quickMultiplier * trendBoost);

  return {
    count: validComps.length,
    min,
    max,
    avg,
    median,
    weightedMarket,
    recentCount: recentComps.length,
    trendPct,
    suggestedFirmPrice,
    suggestedSlackPrice,
    suggestedQuickSale,
  };
}

/**
 * Shows what eBay listing price would be required to net the same amount
 * after ~13.25% final value fee + ~$15 average tech shipping.
 */
export function ebayEquivalentForNet(slackPrice: number): number {
  if (!Number.isFinite(slackPrice) || slackPrice <= 0) return 0;
  const shippingEstimate = slackPrice >= 300 ? 20 : 12;
  return Math.round((slackPrice + shippingEstimate) / (1 - 0.1325));
}

export function formatCurrency(
  amount: number | null | undefined,
  currency?: 'CAD' | 'USD',
  showCode = false
): string {
  if (amount == null || !Number.isFinite(amount)) return 'TBD';
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
  return showCode && currency ? `${formatted} ${currency}` : formatted;
}
