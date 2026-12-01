import {
  keywordCategoryInputSchema,
  keywordCategoryListResponseSchema,
  keywordCategorySchema,
  type KeywordCategoryInput,
} from '@healthcare/shared';
import { ApiError } from './client';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 204) return undefined as T;

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : 'Something went wrong. Please try again.';
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export async function listKeywordCategories() {
  return keywordCategoryListResponseSchema.parse(await request<unknown>('/api/keyword-categories'))
    .categories;
}

export async function createKeywordCategory(input: KeywordCategoryInput) {
  const data = await request<{ category: unknown }>('/api/keyword-categories', {
    method: 'POST',
    body: JSON.stringify(keywordCategoryInputSchema.parse(input)),
  });
  return keywordCategorySchema.parse(data.category);
}

export async function updateKeywordCategory(id: string, input: KeywordCategoryInput) {
  const data = await request<{ category: unknown }>(
    `/api/keyword-categories/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(keywordCategoryInputSchema.parse(input)),
    },
  );
  return keywordCategorySchema.parse(data.category);
}

export function deleteKeywordCategory(id: string) {
  return request<void>(`/api/keyword-categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
