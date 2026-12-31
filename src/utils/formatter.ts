import { CATEGORY_MAP, CONDITIONS } from '../data/templates';
import type { ExportFormat, ListingItem, SlackStyle } from '../types';
import { formatCurrency } from './pricing';

function getConditionLabel(id: ListingItem['condition']): string {
  return CONDITIONS.find((c) => c.id === id)?.label ?? id;
}

function getDeliveryLine(item: ListingItem): string {
  const mode =
    item.pickupOrShip === 'local'
      ? 'Local pickup'
      : item.pickupOrShip === 'ship'
        ? 'Shipping available'
        : 'Local pickup or shipping';
  if (item.location.trim()) {
    return `${mode} (${item.location.trim()})`;
  }
  return mode;
}

export function formatSingleListing(
  item: ListingItem,
  format: ExportFormat = 'slack',
  slackStyle: SlackStyle = 'detailed'
): string {
  const cat = CATEGORY_MAP[item.category];
  const title = item.title.trim() || `${item.brand} ${item.model}`.trim() || 'Untitled Tech Item';
  const cur = item.currency;
  const priceStr = item.askingPrice != null ? formatCurrency(item.askingPrice, cur, Boolean(cur)) : '$TBD';
  const oboStr = item.obo && item.askingPrice != null ? ' OBO' : '';
  const msrpStr =
    item.msrpPrice && item.askingPrice && item.msrpPrice > item.askingPrice
      ? formatCurrency(item.msrpPrice)
      : null;

  const filledSpecs = item.specs.filter((s) => s.label.trim() && s.value.trim());
  const conditionLabel = getConditionLabel(item.condition);
  const delivery = getDeliveryLine(item);
  const payments = item.paymentMethods.length > 0 ? item.paymentMethods.join(' / ') : '';

  if (format === 'slack') {
    if (slackStyle === 'compact') {
      const lines: string[] = [];
      const pricePart = msrpStr
        ? `*${priceStr}${oboStr}* _(~${msrpStr}~ retail)_`
        : `*${priceStr}${oboStr}*`;
      lines.push(`${cat.emoji} *FS: ${title}* — ${pricePart}`);
      const quickSpecs = filledSpecs
        .slice(0, 4)
        .map((s) => `${s.label}: ${s.value}`)
        .join(' | ');
      if (quickSpecs) lines.push(`• ${quickSpecs}`);
      lines.push(
        `• *Condition:* ${conditionLabel}${item.conditionNotes.trim() ? ` — ${item.conditionNotes.trim()}` : ''}`
      );
      if (item.includes.length > 0) {
        lines.push(`• *Includes:* ${item.includes.join(', ')}`);
      }
      if (item.description.trim()) {
        lines.push(`• ${item.description.trim()}`);
      }
      const footerBits = [delivery, payments ? `Payment: ${payments}` : ''].filter(Boolean);
      lines.push(`_${footerBits.join(' • ')} — DM if interested!_`);
      return lines.join('\n');
    }

    if (slackStyle === 'casual') {
      const lines: string[] = [];
      lines.push(`Hey folks! Selling my *${title}* ${cat.emoji}`);
      lines.push(
        `*Price:* ${priceStr}${oboStr}${msrpStr ? ` (retail ~${msrpStr}~)` : ''}  |  *Condition:* ${conditionLabel}`
      );
      if (item.description.trim()) {
        lines.push('');
        lines.push(item.description.trim());
      }
      if (filledSpecs.length > 0) {
        lines.push('');
        lines.push('*Quick Specs:*');
        for (const spec of filledSpecs) {
          lines.push(`• *${spec.label}:* ${spec.value}`);
        }
      }
      if (item.includes.length > 0) {
        lines.push(`• *Includes:* ${item.includes.join(', ')}`);
      }
      if (item.conditionNotes.trim()) {
        lines.push(`• *Notes:* ${item.conditionNotes.trim()}`);
      }
      lines.push('');
      lines.push(
        `📍 ${delivery}${payments ? `  •  💳 ${payments}` : ''}`
      );
      lines.push('_Shoot me a DM or reply in thread if you want more pics or details!_');
      return lines.join('\n');
    }

    // Default: 'detailed' Slack format
    const lines: string[] = [];
    const headerPrice = msrpStr
      ? `*${priceStr}${oboStr}* _(~${msrpStr}~ MSRP)_`
      : `*${priceStr}${oboStr}*`;
    lines.push(`${cat.emoji} *FOR SALE: ${title}*`);
    lines.push(`💰 *Price:* ${headerPrice}  |  ✨ *Condition:* ${conditionLabel}`);

    if (item.description.trim()) {
      lines.push('');
      lines.push(item.description.trim());
    }

    if (filledSpecs.length > 0) {
      lines.push('');
      lines.push('*Specs:*');
      for (const spec of filledSpecs) {
        lines.push(`• *${spec.label}:* ${spec.value}`);
      }
    }

    if (item.includes.length > 0) {
      lines.push('');
      lines.push(`*Included:* ${item.includes.join(', ')}`);
    }

    if (item.conditionNotes.trim()) {
      lines.push(`*Condition Notes:* ${item.conditionNotes.trim()}`);
    }

    lines.push('');
    lines.push(`📍 ${delivery}${payments ? `  |  💳 ${payments}` : ''}`);
    lines.push('💬 _DM me or reply in thread if interested! Photos attached._');
    return lines.join('\n');
  }

  if (format === 'markdown') {
    const lines: string[] = [];
    lines.push(`## [H] ${title} [W] ${priceStr}${oboStr}`);
    lines.push('');
    lines.push(
      `**Price:** ${priceStr}${oboStr}${msrpStr ? ` (MSRP ~~${msrpStr}~~)` : ''} | **Condition:** ${conditionLabel}`
    );
    if (item.description.trim()) {
      lines.push('');
      lines.push(item.description.trim());
    }
    if (filledSpecs.length > 0) {
      lines.push('');
      lines.push('### Specs');
      for (const spec of filledSpecs) {
        lines.push(`- **${spec.label}:** ${spec.value}`);
      }
    }
    if (item.includes.length > 0) {
      lines.push('');
      lines.push(`**Includes:** ${item.includes.join(', ')}`);
    }
    if (item.conditionNotes.trim()) {
      lines.push(`**Condition Notes:** ${item.conditionNotes.trim()}`);
    }
    lines.push('');
    lines.push(`**Handoff:** ${delivery}${payments ? ` | **Payment:** ${payments}` : ''}`);
    return lines.join('\n');
  }

  // Plain text (Facebook Marketplace / Craigslist / iMessage)
  const lines: string[] = [];
  lines.push(`${title} - ${priceStr}${oboStr}`);
  lines.push(`Condition: ${conditionLabel}`);
  if (item.description.trim()) {
    lines.push('');
    lines.push(item.description.trim());
  }
  if (filledSpecs.length > 0) {
    lines.push('');
    lines.push('Specs:');
    for (const spec of filledSpecs) {
      lines.push(`- ${spec.label}: ${spec.value}`);
    }
  }
  if (item.includes.length > 0) {
    lines.push('');
    lines.push(`Includes: ${item.includes.join(', ')}`);
  }
  if (item.conditionNotes.trim()) {
    lines.push(`Notes: ${item.conditionNotes.trim()}`);
  }
  lines.push('');
  lines.push(`${delivery}${payments ? ` | Payment: ${payments}` : ''}`);
  return lines.join('\n');
}

export function formatBundlePost(
  items: ListingItem[],
  headline: string,
  format: ExportFormat = 'slack'
): string {
  if (items.length === 0) return '';

  const total = items.reduce((sum, i) => sum + (i.askingPrice ?? 0), 0);

  if (format === 'slack') {
    const lines: string[] = [];
    lines.push(`📦 *${headline.trim() || 'Tech Clearout — For Sale'}*`);
    lines.push(`_Clearing out ${items.length} tech items. Happy to discount if you grab multiple!_`);
    lines.push('');

    items.forEach((item, idx) => {
      const cat = CATEGORY_MAP[item.category];
      const title = item.title.trim() || 'Untitled Item';
      const price =
        item.askingPrice != null
          ? formatCurrency(item.askingPrice, item.currency, Boolean(item.currency))
          : '$TBD';
      const obo = item.obo && item.askingPrice != null ? ' OBO' : '';
      const cond = getConditionLabel(item.condition);
      const topSpecs = item.specs
        .filter((s) => s.value.trim())
        .slice(0, 3)
        .map((s) => `${s.label}: ${s.value}`)
        .join(' • ');

      lines.push(`${idx + 1}. ${cat.emoji} *${title}* — *${price}${obo}* _(${cond})_`);
      if (topSpecs) lines.push(`    _${topSpecs}_`);
      if (item.includes.length > 0) {
        lines.push(`    Includes: ${item.includes.join(', ')}`);
      }
      lines.push('');
    });

    if (total > 0) {
      lines.push(`💬 _Reply in thread or DM for pics/details on any item! (Total value: ${formatCurrency(total)})_`);
    } else {
      lines.push('💬 _Reply in thread or DM for pics/details on any item!_');
    }
    return lines.join('\n');
  }

  // Plain / Markdown fallback
  const lines: string[] = [];
  lines.push(headline.trim() || 'Tech Clearout — For Sale');
  lines.push('');
  items.forEach((item, idx) => {
    const title = item.title.trim() || 'Untitled Item';
    const price = item.askingPrice != null ? formatCurrency(item.askingPrice) : '$TBD';
    const obo = item.obo && item.askingPrice != null ? ' OBO' : '';
    const cond = getConditionLabel(item.condition);
    lines.push(`${idx + 1}. ${title} — ${price}${obo} (${cond})`);
  });
  return lines.join('\n');
}
