import type { ListingItem, PriceComp } from '../types';

export type CompLinkGroup = 'sold' | 'p2p' | 'canada' | 'retail';

export interface CompSearchLink {
  id: string;
  name: string;
  badge: string;
  group: CompLinkGroup;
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
      badge: 'Sold • CA',
      group: 'canada',
      url: `https://www.ebay.ca/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&_sop=13`,
      description: 'Completed & sold Canadian listings (actual CAD market value)',
    },
    {
      id: 'ebay-sold-us',
      name: 'eBay.com Sold',
      badge: 'Sold • US',
      group: 'sold',
      url: `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&_sop=13`,
      description: 'High-volume US completed & sold listings',
    },
    {
      id: 'canadian-hardwareswap',
      name: 'r/CanadianHardwareSwap',
      badge: 'P2P • CA',
      group: 'canada',
      url: `https://www.reddit.com/r/CanadianHardwareSwap/search/?q=${q}&restrict_sr=1&sort=new`,
      description: 'Canadian peer-to-peer tech prices (closest to local/Slack)',
    },
    {
      id: 'hardwareswap',
      name: 'r/hardwareswap',
      badge: 'P2P • US',
      group: 'p2p',
      url: `https://www.reddit.com/r/hardwareswap/search/?q=${q}&restrict_sr=1&sort=new`,
      description: 'Large enthusiast peer-to-peer tech marketplace',
    },
    {
      id: 'fb-marketplace',
      name: 'FB Marketplace',
      badge: 'Local',
      group: 'p2p',
      url: `https://www.facebook.com/marketplace/search/?query=${q}`,
      description: 'Local pickup asking prices in your area',
    },
    {
      id: 'kijiji-ca',
      name: 'Kijiji Canada',
      badge: 'Local • CA',
      group: 'canada',
      url: `https://www.kijiji.ca/b-buy-sell/canada/${kijijiSlug}/k0c10l0`,
      description: 'Canadian local classifieds asking prices',
    },
    {
      id: 'swappa',
      name: 'Swappa',
      badge: 'Verified Tech',
      group: 'sold',
      url: `https://swappa.com/search?q=${q}`,
      description: 'Verified used laptops, phones, tablets & consoles',
    },
    {
      id: 'pricecharting',
      name: 'PriceCharting',
      badge: 'Gaming',
      group: 'sold',
      url: `https://www.pricecharting.com/search-products?q=${q}&type=prices`,
      description: 'Historical Loose / CIB / New prices for consoles & games',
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
      description: 'Warranty-backed refurbished retail ceiling reference',
    },
    {
      id: 'bestbuy-ca',
      name: 'Best Buy CA',
      badge: 'Retail • CA',
      group: 'canada',
      url: `https://www.bestbuy.ca/en-ca/search?search=${q}`,
      description: 'Current Canadian retail & Geek Squad open-box ceiling',
    },
    {
      id: 'amazon-used',
      name: 'Amazon Used',
      badge: 'Retail Ref',
      group: 'retail',
      url: `https://www.amazon.com/s?k=${q}&rh=p_n_condition-type%3A2224373011`,
      description: 'Amazon Renewed & used retail price ceiling',
    },
  ];

  // Category-specific specialist sources
  if (item.category === 'component' || item.category === 'laptop') {
    links.splice(4, 0, {
      id: 'jawa',
      name: 'Jawa.gg',
      badge: 'PC Gaming',
      group: 'p2p',
      url: `https://www.jawa.gg/shop/search?q=${q}`,
      description: 'Dedicated PC gaming hardware, GPUs & gaming laptops',
    });
  } else if (item.category === 'peripheral') {
    links.splice(4, 0, {
      id: 'mechmarket',
      name: 'r/mechmarket',
      badge: 'Keyboards',
      group: 'p2p',
      url: `https://www.reddit.com/r/mechmarket/search/?q=${q}&restrict_sr=1&sort=new`,
      description: 'Mechanical keyboards, switches & enthusiast desk gear',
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
