import type {
  AlertRuleInput,
  KeywordCategoryInput,
  RecipientInput,
  TopicSetInput,
} from '@healthcare/shared';
import type { NewsCategory } from '../rss/categories';

export type KeywordCategoryRecord = KeywordCategoryInput & {
  id: string;
  ownerUserId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type KeywordCategoryDeleteResult = 'deleted' | 'not-found' | 'referenced';
export type TopicSetDeleteResult = 'deleted' | 'not-found' | 'referenced';

export class KeywordCategoryOwnerError extends Error {
  constructor() {
    super('Choose categories that belong to your account.');
    this.name = 'KeywordCategoryOwnerError';
  }
}

export class KeywordCategoryConflictError extends Error {
  constructor() {
    super('A category with this name already exists.');
    this.name = 'KeywordCategoryConflictError';
  }
}

export type TopicSetRecord = Omit<TopicSetInput, 'keywordCategoryIds'> & {
  keywordCategoryIds: string[];
  id: string;
  ownerUserId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type RecipientRecord = RecipientInput & {
  id: string;
  ownerUserId: string;
  unsubscribeToken: string;
  consentStatus: 'pending' | 'granted' | 'revoked';
  consentAt: Date | null;
  consentNote: string | null;
  createdAt: Date;
};

export const accountDeliveryRecipientNote = 'Manual delivery to account owner';

export type AlertRuleRecord = Omit<AlertRuleInput, 'keywordCategoryIds'> & {
  keywordCategoryIds: string[];
  id: string;
  ownerUserId: string;
  createdAt: Date;
};

export function topicSetMatchesRule(topicSet: TopicSetRecord, rule: AlertRuleRecord): boolean {
  const sameSelection = (left: string[], right: string[]) =>
    left.length === right.length && left.every((value) => right.includes(value));
  return (
    (topicSet.categoryKeys.length > 0 || topicSet.keywordCategoryIds.length > 0) &&
    sameSelection(topicSet.categoryKeys, rule.topics) &&
    sameSelection(topicSet.keywordCategoryIds, rule.keywordCategoryIds)
  );
}

export type PreviewNewsRecord = {
  id: string;
  headline: string;
  summary: string;
  link: string;
  category: NewsCategory;
  sourceName: string;
  publishedAt: Date | null;
  fetchedAt: Date;
  important: boolean;
};

export type RecipientRepository = {
  listKeywordCategories(ownerUserId: string, ids?: string[]): Promise<KeywordCategoryRecord[]>;
  createKeywordCategory(
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord>;
  updateKeywordCategory(
    id: string,
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord | null>;
  deleteKeywordCategory(id: string, ownerUserId: string): Promise<KeywordCategoryDeleteResult>;
  listTopicSets(ownerUserId: string): Promise<TopicSetRecord[]>;
  createTopicSet(input: TopicSetInput, ownerUserId: string): Promise<TopicSetRecord>;
  updateTopicSet(
    id: string,
    input: TopicSetInput,
    ownerUserId: string,
  ): Promise<TopicSetRecord | null>;
  deleteTopicSet(id: string, ownerUserId: string): Promise<TopicSetDeleteResult>;
  listRecipients(query?: string, ownerUserId?: string): Promise<RecipientRecord[]>;
  findRecipient(id: string, ownerUserId?: string): Promise<RecipientRecord | null>;
  findByUnsubscribeToken(token: string): Promise<RecipientRecord | null>;
  findByWhatsappE164(phone: string): Promise<RecipientRecord | null>;
  createRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId: string,
  ): Promise<RecipientRecord>;
  ensureAccountDeliveryRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId: string,
    at: Date,
  ): Promise<RecipientRecord>;
  updateRecipient(
    id: string,
    input: RecipientInput,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null>;
  setConsent(
    id: string,
    status: RecipientRecord['consentStatus'],
    at: Date,
    note: string | null,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null>;
  deleteRecipient(id: string, ownerUserId?: string): Promise<boolean>;
  updateTopicsByToken(
    token: string,
    topics: RecipientInput['topics'],
  ): Promise<RecipientRecord | null>;
};

export type AlertRuleRepository = {
  listAlertRules(ownerUserId?: string): Promise<AlertRuleRecord[]>;
  createAlertRule(input: AlertRuleInput, ownerUserId: string): Promise<AlertRuleRecord>;
  updateAlertRule(
    id: string,
    input: AlertRuleInput,
    ownerUserId?: string,
  ): Promise<AlertRuleRecord | null>;
  deleteAlertRule(id: string, ownerUserId?: string): Promise<boolean>;
};

export type AlertPreviewRepository = {
  lastDigestAt(recipientId: string): Promise<Date | null>;
  listPreviewNews(options: {
    ownerUserId?: string;
    since: Date | null;
    importantOnly: boolean;
    categories: NewsCategory[];
    keywordCategories: KeywordCategoryRecord[];
    keywordCategoryItemCategories: NewsCategory[];
    limit: number;
  }): Promise<PreviewNewsRecord[]>;
};
