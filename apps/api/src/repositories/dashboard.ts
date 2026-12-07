import type { NewsCategory } from '../rss/categories';
import type { DashboardTheme } from '@healthcare/shared';
import type { NewsRecord } from './feeds';

export type DashboardActivitySort = 'date' | 'category' | 'source';

export type DashboardNewsItem = Pick<
  NewsRecord,
  'id' | 'sourceId' | 'headline' | 'summary' | 'link' | 'category' | 'publishedAt' | 'fetchedAt'
> & {
  sourceName: string;
  important: boolean;
};

export type NewsFeedFilters = {
  ownerUserId?: string;
  category?: NewsCategory;
  sourceId?: string;
  from?: Date;
  toExclusive?: Date;
  query?: string;
  page: number;
  pageSize: number;
};

export type DashboardSummary = {
  itemsToday: number;
  favoritesCount: number;
  activeSources: number;
  recipients: number;
  deliveriesToday: number;
  failedDeliveries: number;
  dailyActivity: { date: string; items: number; deliveries: number }[];
  deliveryOutcomes: { delivered: number; failed: number };
  latestItems: DashboardNewsItem[];
  topSources: { sourceId: string; sourceName: string; items: number }[];
  lastFetchAt: Date | null;
  connections: { whatsapp: boolean; email: boolean };
};

export type DashboardActivityFilters = {
  ownerUserId: string;
  from: Date;
  toExclusive: Date;
  sort: DashboardActivitySort;
  page: number;
  pageSize: number;
};

export type DashboardRepository = {
  getSummary(todayStart: Date, latestLimit: number, ownerUserId: string): Promise<DashboardSummary>;
  listNews(filters: NewsFeedFilters): Promise<{ items: DashboardNewsItem[]; total: number }>;
  listActivityNews(
    filters: DashboardActivityFilters,
  ): Promise<{ items: DashboardNewsItem[]; total: number }>;
  listFavorites(ownerUserId: string): Promise<DashboardNewsItem[]>;
  addFavorite(ownerUserId: string, newsItemId: string): Promise<boolean>;
  removeFavorite(ownerUserId: string, newsItemId: string): Promise<boolean>;
  getDashboardTheme(ownerUserId: string): Promise<DashboardTheme | null>;
  saveDashboardTheme(ownerUserId: string, theme: DashboardTheme): Promise<DashboardTheme | null>;
  getDashboardNotes(ownerUserId: string): Promise<string | null>;
  saveDashboardNotes(ownerUserId: string, notes: string): Promise<string | null>;
  setImportant(id: string, important: boolean): Promise<boolean>;
};
