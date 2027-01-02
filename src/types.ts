export type TechCategory =
  | 'laptop'
  | 'console'
  | 'peripheral'
  | 'mobile'
  | 'audio-video'
  | 'component';

export type ItemCondition =
  | 'brand-new'
  | 'mint'
  | 'excellent'
  | 'good'
  | 'fair'
  | 'parts';

export type ListingStatus = 'draft' | 'ready' | 'posted' | 'sold';

export type ExportFormat = 'slack' | 'plain' | 'markdown';
export type SlackStyle = 'detailed' | 'compact' | 'casual';

export interface SpecField {
  id: string;
  label: string;
  value: string;
}

export type MarketCondition = 'tight' | 'normal' | 'soft';
export type CompRecency = '7d' | '30d' | '90d' | 'older';

export interface PriceComp {
  id: string;
  source: string;
  price: number;
  condition?: string;
  url?: string;
  note?: string;
  recency?: CompRecency;
  dateAdded: string;
}

export interface ListingImage {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  caption: string;
  exifStripped: boolean;
  driveFileId?: string;
}

export interface SyncConfig {
  clientId: string;
  spreadsheetId: string;
  photosFolderId: string;
  autoSync: boolean;
  lastSyncedAt?: string;
}

export type CurrencyCode = 'CAD' | 'USD';

export interface ListingItem {
  id: string;
  title: string;
  brand: string;
  model: string;
  category: TechCategory;
  status: ListingStatus;
  condition: ItemCondition;
  conditionNotes: string;
  currency?: CurrencyCode;
  marketCondition?: MarketCondition;
  askingPrice: number | null;
  msrpPrice: number | null;
  obo: boolean;
  specs: SpecField[];
  includes: string[];
  description: string;
  location: string;
  pickupOrShip: 'local' | 'ship' | 'both';
  paymentMethods: string[];
  comps: PriceComp[];
  images: ListingImage[];
  createdAt: string;
  updatedAt: string;
}

export interface AIResearchResult {
  suggestedTitle?: string;
  brand?: string;
  model?: string;
  suggestedPrice?: number;
  msrpPrice?: number;
  condition?: ItemCondition;
  conditionNotes?: string;
  specs?: Array<{ label: string; value: string }>;
  includes?: string[];
  description?: string;
  comps?: Array<{
    source: string;
    price: number;
    condition?: string;
    note?: string;
    url?: string;
  }>;
  groundingSources?: Array<{ title: string; uri: string }>;
}
