import type { KeywordCategoryRecord } from '../repositories/recipients';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizedKeyword(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function matchesKeywordCategory(
  category: Pick<KeywordCategoryRecord, 'keywords'>,
  headline: string,
  summary: string,
): boolean {
  const text = `${headline} ${summary}`;
  return category.keywords.some((keyword) => {
    const phrase = normalizedKeyword(keyword).split(' ').map(escapeRegExp).join('\\s+');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${phrase}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
  });
}

export function postgresKeywordPattern(keyword: string): string {
  const phrase = normalizedKeyword(keyword)
    .split(' ')
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[[:space:]]+');
  return `(^|[^[:alnum:]])${phrase}($|[^[:alnum:]])`;
}
