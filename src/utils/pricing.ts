import type { ListingItem, PriceComp } from '../types';

export interface CompSearchLink {
  id: string;
  name: string;
  badge: string;
  url: string;
  description: string;
}

export interface PriceStats {
  count: number;
  min: number;
  max: number;
  avg: number;
  median: number;
  suggestedSlackPrice: number;
  suggestedQuickSale: number;
}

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

  const links: CompSearchLink[] = [
    {
      id: 'ebay-sold',
      name: 'eBay Sold',
      badge: 'Best Comp',
      url: `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&_sop=13`,
      description: 'Recently completed & sold listings (actual market value)',
    },
    {
      id: 'swappa',
      name: 'Swappa',
      badge: 'Tech',
      url: `https://swappa.com/search?q=${q}`,
      description: 'Verified used laptops, phones, tablets & consoles',
    },
    {
      id: 'hardwareswap',
      name: 'r/hardwareswap',
      badge: 'Reddit',
      url: `https://www.reddit.com/r/hardwareswap/search/?q=${q}&restrict_sr=1&sort=new`,
      description: 'Enthusiast peer-to-peer tech prices (closest to Slack)',
    },
    {
      id: 'pricecharting',
      name: 'PriceCharting',
      badge: 'Gaming',
      url: `https://www.pricecharting.com/search-products?q=${q}&type=prices`,
      description: 'Loose / CIB / New historical prices for game systems',
    },
    {
      id: 'amazon-used',
      name: 'Amazon Used',
      badge: 'Retail Ref',
      url: `https://www.amazon.com/s?k=${q}&rh=p_n_condition-type%3A2224373011`,
      description: 'Renewed / used retail ceiling reference',
    },
  ];

  // Prioritize PriceCharting higher for game consoles
  if (item.category === 'console') {
    const pcIdx = links.findIndex((l) => l.id === 'pricecharting');
    if (pcIdx > 1) {
      const [pc] = links.splice(pcIdx, 1);
      links.splice(1, 0, pc);
    }
  }

  return links;
}

export function computePriceStats(comps: PriceComp[]): PriceStats | null {
  const valid = comps
    .map((c) => c.price)
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) return null;

  const min = valid[0];
  const max = valid[valid.length - 1];
  const sum = valid.reduce((acc, v) => acc + v, 0);
  const avg = Math.round(sum / valid.length);

  const mid = Math.floor(valid.length / 2);
  const median =
    valid.length % 2 === 0
      ? Math.round((valid[mid - 1] + valid[mid]) / 2)
      : Math.round(valid[mid]);

  // Slack / coworker price: ~10% under market median (you save ~13.25% eBay fee + shipping hassle)
  const roundTo5 = (n: number) => (n >= 50 ? Math.round(n / 5) * 5 : Math.round(n));
  const suggestedSlackPrice = roundTo5(median * 0.9);
  const suggestedQuickSale = roundTo5(median * 0.82);

  return {
    count: valid.length,
    min,
    max,
    avg,
    median,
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

export function formatCurrency(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return 'TBD';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}
