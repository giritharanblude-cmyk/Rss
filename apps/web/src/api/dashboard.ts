import type { DashboardTheme } from '@healthcare/shared';
import { ApiError, type DashboardNewsItem } from './client';

export type DashboardActivitySort = 'date' | 'category' | 'source';

export type DashboardLive = {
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
  lastFetchAt: string | null;
  connections: { whatsapp: boolean; email: boolean };
  theme: DashboardTheme;
};

export type DashboardActivityPage = {
  items: DashboardNewsItem[];
  date: string;
  sort: DashboardActivitySort;
  page: number;
  pageSize: number;
  total: number;
};

async function jsonRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new ApiError(response.status, data.error ?? 'Something went wrong. Please try again.');
  }
  return data as T;
}

export const dashboardApi = {
  live: () => jsonRequest<DashboardLive>('/api/dashboard/live'),
  favorites: () => jsonRequest<{ items: DashboardNewsItem[] }>('/api/dashboard/favorites'),
  addFavorite: (id: string) =>
    jsonRequest<{ saved: true }>(`/api/dashboard/favorites/${encodeURIComponent(id)}`, {
      method: 'POST',
    }),
  removeFavorite: (id: string) =>
    jsonRequest<void>(`/api/dashboard/favorites/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  saveTheme: (theme: DashboardTheme) =>
    jsonRequest<{ theme: DashboardTheme }>('/api/dashboard/theme', {
      method: 'PATCH',
      body: JSON.stringify(theme),
    }),
  notes: () => jsonRequest<{ notes: string }>('/api/dashboard/notes'),
  saveNotes: (notes: string) =>
    jsonRequest<{ notes: string }>('/api/dashboard/notes', {
      method: 'PUT',
      body: JSON.stringify({ notes }),
    }),
  activity: (date: string, sort: DashboardActivitySort, page = 1) => {
    const params = new URLSearchParams({
      date,
      sort,
      page: String(page),
      pageSize: '25',
    });
    return jsonRequest<DashboardActivityPage>(`/api/dashboard/activity?${params.toString()}`);
  },
  activityExportUrl: (date: string, sort: DashboardActivitySort) => {
    const params = new URLSearchParams({ date, sort });
    return `/api/dashboard/activity.xlsx?${params.toString()}`;
  },
};
