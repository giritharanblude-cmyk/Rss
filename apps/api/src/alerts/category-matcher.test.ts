import { describe, expect, it } from 'vitest';
import { matchesKeywordCategory, postgresKeywordPattern } from './category-matcher';

describe('keyword category matching', () => {
  it('matches case-insensitive words and phrases in headlines or summaries', () => {
    const category = { keywords: ['Cricket', 'test match'] };

    expect(matchesKeywordCategory(category, 'World CUP: CRICKET returns', '')).toBe(true);
    expect(matchesKeywordCategory(category, 'Local update', 'The Test   Match begins today.')).toBe(
      true,
    );
    expect(matchesKeywordCategory(category, 'Local update', 'A football final is scheduled.')).toBe(
      false,
    );
  });

  it('requires whole-word boundaries instead of matching inside another word', () => {
    const category = { keywords: ['sports'] };

    expect(matchesKeywordCategory(category, 'Sports funding rises', '')).toBe(true);
    expect(matchesKeywordCategory(category, 'Esports funding rises', '')).toBe(false);
    expect(matchesKeywordCategory(category, 'Sportsmanship award announced', '')).toBe(false);
  });

  it('matches separate terms in legacy comma-separated keywords and ignores empty parts', () => {
    const legacyCategory = { keywords: ['Cricket, india, dhoni'] };

    expect(matchesKeywordCategory(legacyCategory, 'Dhoni joins the team', '')).toBe(true);
    expect(matchesKeywordCategory(legacyCategory, 'Dhonic joins the team', '')).toBe(false);
    expect(matchesKeywordCategory({ keywords: [' , , '] }, 'General update', '')).toBe(false);
  });

  it('builds a parameter-ready PostgreSQL word/phrase pattern', () => {
    expect(postgresKeywordPattern('test match')).toBe(
      '(^|[^[:alnum:]])test[[:space:]]+match($|[^[:alnum:]])',
    );
    expect(postgresKeywordPattern('drug safety+')).toContain('safety\\+');
  });
});
