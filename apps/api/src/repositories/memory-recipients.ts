import { randomUUID } from 'node:crypto';
import type {
  AlertRuleInput,
  KeywordCategoryInput,
  RecipientInput,
  TopicSetInput,
} from '@healthcare/shared';
import { matchesKeywordCategory } from '../alerts/category-matcher';
import type { NewsCategory } from '../rss/categories';
import type { DashboardRepository } from './dashboard';
import type { SourceRepository } from './feeds';
import {
  AlertRuleSourceOwnerError,
  KeywordCategoryConflictError,
  KeywordCategoryOwnerError,
  TopicSetOwnerError,
} from './recipients';
import type {
  AlertPreviewRepository,
  AlertRuleRecord,
  AlertRuleRepository,
  KeywordCategoryDeleteResult,
  KeywordCategoryRecord,
  PreviewNewsRecord,
  RecipientRecord,
  RecipientRepository,
  TopicSetRecord,
  TopicSetDeleteResult,
} from './recipients';
import { accountDeliveryRecipientNote } from './recipients';

export class MemoryRecipientRepository
  implements RecipientRepository, AlertRuleRepository, AlertPreviewRepository
{
  private readonly recipients = new Map<string, RecipientRecord>();
  private readonly rules = new Map<string, AlertRuleRecord>();
  private readonly topicSets = new Map<string, TopicSetRecord>();
  private readonly keywordCategories = new Map<string, KeywordCategoryRecord>();
  private readonly digestDates = new Map<string, Date>();

  constructor(
    private readonly dashboard: DashboardRepository,
    private readonly defaultOwnerUserId = 'test-owner',
    private readonly sources: SourceRepository,
  ) {}

  async listKeywordCategories(
    ownerUserId: string,
    ids?: string[],
  ): Promise<KeywordCategoryRecord[]> {
    const selectedIds = ids ? new Set(ids) : null;
    return [...this.keywordCategories.values()]
      .filter(
        (category) =>
          category.ownerUserId === ownerUserId && (!selectedIds || selectedIds.has(category.id)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(cloneKeywordCategory);
  }

  async createKeywordCategory(
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord> {
    this.assertUniqueCategoryName(ownerUserId, input.name);
    const now = new Date();
    const category: KeywordCategoryRecord = {
      ...input,
      keywords: [...input.keywords],
      id: randomUUID(),
      ownerUserId,
      createdAt: now,
      updatedAt: now,
    };
    this.keywordCategories.set(category.id, category);
    return cloneKeywordCategory(category);
  }

  async updateKeywordCategory(
    id: string,
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord | null> {
    const current = this.keywordCategories.get(id);
    if (!current || current.ownerUserId !== ownerUserId) return null;
    this.assertUniqueCategoryName(ownerUserId, input.name, id);
    const updated: KeywordCategoryRecord = {
      ...input,
      keywords: [...input.keywords],
      id,
      ownerUserId,
      createdAt: current.createdAt,
      updatedAt: new Date(),
    };
    this.keywordCategories.set(id, updated);
    return cloneKeywordCategory(updated);
  }

  async deleteKeywordCategory(
    id: string,
    ownerUserId: string,
  ): Promise<KeywordCategoryDeleteResult> {
    const current = this.keywordCategories.get(id);
    if (!current || current.ownerUserId !== ownerUserId) return 'not-found';
    if ([...this.rules.values()].some((rule) => rule.keywordCategoryIds.includes(id))) {
      return 'referenced';
    }
    this.keywordCategories.delete(id);
    for (const [topicSetId, topicSet] of this.topicSets) {
      if (topicSet.keywordCategoryIds.includes(id)) {
        this.topicSets.set(topicSetId, {
          ...topicSet,
          keywordCategoryIds: topicSet.keywordCategoryIds.filter((categoryId) => categoryId !== id),
        });
      }
    }
    return 'deleted';
  }

  async listTopicSets(ownerUserId: string): Promise<TopicSetRecord[]> {
    return [...this.topicSets.values()]
      .filter((topicSet) => topicSet.ownerUserId === ownerUserId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(cloneTopicSet);
  }

  async createTopicSet(input: TopicSetInput, ownerUserId: string): Promise<TopicSetRecord> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    this.assertOwnedKeywordCategoryIds(keywordCategoryIds, ownerUserId);
    const now = new Date();
    const record: TopicSetRecord = {
      ...input,
      categoryKeys: [...input.categoryKeys],
      keywordCategoryIds: [...keywordCategoryIds],
      id: randomUUID(),
      ownerUserId,
      createdAt: now,
      updatedAt: now,
    };
    this.topicSets.set(record.id, record);
    return cloneTopicSet(record);
  }

  async updateTopicSet(
    id: string,
    input: TopicSetInput,
    ownerUserId: string,
  ): Promise<TopicSetRecord | null> {
    const current = this.topicSets.get(id);
    if (!current || current.ownerUserId !== ownerUserId) return null;
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    this.assertOwnedKeywordCategoryIds(keywordCategoryIds, ownerUserId);
    const updated: TopicSetRecord = {
      ...input,
      categoryKeys: [...input.categoryKeys],
      keywordCategoryIds: [...keywordCategoryIds],
      id,
      ownerUserId,
      createdAt: current.createdAt,
      updatedAt: new Date(),
    };
    this.topicSets.set(id, updated);
    return cloneTopicSet(updated);
  }

  async deleteTopicSet(id: string, ownerUserId: string): Promise<TopicSetDeleteResult> {
    const current = this.topicSets.get(id);
    if (!current || current.ownerUserId !== ownerUserId) return 'not-found';
    if (
      [...this.rules.values()].some(
        (rule) => rule.ownerUserId === ownerUserId && rule.topicSetId === id,
      )
    ) {
      return 'referenced';
    }
    this.topicSets.delete(id);
    return 'deleted';
  }

  async listRecipients(query?: string, ownerUserId?: string): Promise<RecipientRecord[]> {
    const key = query?.trim().toLocaleLowerCase();
    return [...this.recipients.values()]
      .filter(
        (recipient) =>
          recipient.id !== recipient.ownerUserId &&
          (!ownerUserId || recipient.ownerUserId === ownerUserId) &&
          (!key ||
            recipient.name.toLocaleLowerCase().includes(key) ||
            recipient.email?.toLocaleLowerCase().includes(key)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(cloneRecipient);
  }

  async findRecipient(id: string, ownerUserId?: string): Promise<RecipientRecord | null> {
    const value = this.recipients.get(id);
    return value && (!ownerUserId || value.ownerUserId === ownerUserId)
      ? cloneRecipient(value)
      : null;
  }

  async findByUnsubscribeToken(token: string): Promise<RecipientRecord | null> {
    const recipient = [...this.recipients.values()].find(
      (value) => value.unsubscribeToken === token,
    );
    return recipient ? cloneRecipient(recipient) : null;
  }

  async findByWhatsappE164(phone: string): Promise<RecipientRecord | null> {
    const recipient = [...this.recipients.values()].find(
      (value) => value.id !== value.ownerUserId && value.whatsappE164 === phone,
    );
    return recipient && recipient.id !== recipient.ownerUserId ? cloneRecipient(recipient) : null;
  }

  async createRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId = this.defaultOwnerUserId,
  ): Promise<RecipientRecord> {
    const record: RecipientRecord = {
      ...input,
      topics: [...input.topics],
      id: randomUUID(),
      ownerUserId,
      unsubscribeToken,
      consentStatus: 'pending',
      consentAt: null,
      consentNote: null,
      createdAt: new Date(),
    };
    this.recipients.set(record.id, record);
    return cloneRecipient(record);
  }

  async ensureAccountDeliveryRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId: string,
    at: Date,
  ): Promise<RecipientRecord> {
    const existing = this.recipients.get(ownerUserId);
    if (
      existing &&
      (existing.ownerUserId !== ownerUserId ||
        existing.consentNote !== accountDeliveryRecipientNote)
    ) {
      throw new Error('Account delivery destination is unavailable');
    }
    const record: RecipientRecord = {
      ...(existing ?? {}),
      ...input,
      topics: [...input.topics],
      id: ownerUserId,
      ownerUserId,
      unsubscribeToken: existing?.unsubscribeToken ?? unsubscribeToken,
      consentStatus: 'granted',
      consentAt: new Date(at),
      consentNote: accountDeliveryRecipientNote,
      createdAt: existing?.createdAt ?? new Date(at),
    };
    this.recipients.set(record.id, record);
    return cloneRecipient(record);
  }

  async updateRecipient(
    id: string,
    input: RecipientInput,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null> {
    const current = this.recipients.get(id);
    if (!current || (ownerUserId && current.ownerUserId !== ownerUserId)) return null;
    const updated = { ...current, ...input, topics: [...input.topics] };
    this.recipients.set(id, updated);
    return cloneRecipient(updated);
  }

  async setConsent(
    id: string,
    status: RecipientRecord['consentStatus'],
    at: Date,
    note: string | null,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null> {
    const current = this.recipients.get(id);
    if (!current || (ownerUserId && current.ownerUserId !== ownerUserId)) return null;
    const updated = {
      ...current,
      consentStatus: status,
      consentAt: status === 'pending' ? null : new Date(at),
      consentNote: status === 'pending' ? null : note,
    };
    this.recipients.set(id, updated);
    return cloneRecipient(updated);
  }

  async deleteRecipient(id: string, ownerUserId?: string): Promise<boolean> {
    const recipient = this.recipients.get(id);
    if (!recipient || (ownerUserId && recipient.ownerUserId !== ownerUserId)) return false;
    return this.recipients.delete(id);
  }

  async updateTopicsByToken(
    token: string,
    topics: RecipientInput['topics'],
  ): Promise<RecipientRecord | null> {
    const recipient = [...this.recipients.values()].find(
      (value) => value.unsubscribeToken === token,
    );
    if (!recipient) return null;
    recipient.topics = [...topics];
    return cloneRecipient(recipient);
  }

  async listAlertRules(ownerUserId?: string): Promise<AlertRuleRecord[]> {
    return [...this.rules.values()]
      .filter((rule) => !ownerUserId || rule.ownerUserId === ownerUserId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async validateSourceIds(sourceIds: string[], ownerUserId: string): Promise<void> {
    if (!sourceIds.length) return;
    const ownedIds = new Set(
      (await this.sources.listSources(ownerUserId)).map((source) => source.id),
    );
    if (sourceIds.some((sourceId) => !ownedIds.has(sourceId))) {
      throw new AlertRuleSourceOwnerError();
    }
  }

  async isSourceReferenced(sourceId: string, ownerUserId: string): Promise<boolean> {
    return [...this.rules.values()].some(
      (rule) => rule.ownerUserId === ownerUserId && rule.sourceIds.includes(sourceId),
    );
  }

  async createAlertRule(
    input: AlertRuleInput,
    ownerUserId = this.defaultOwnerUserId,
  ): Promise<AlertRuleRecord> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    const sourceIds = input.sourceIds ?? [];
    this.assertOwnedKeywordCategoryIds(keywordCategoryIds, ownerUserId);
    await this.validateSourceIds(sourceIds, ownerUserId);
    const topicSetId = input.topicSetId ?? null;
    this.assertOwnedTopicSetId(topicSetId, ownerUserId);
    const record: AlertRuleRecord = {
      ...input,
      sendNoNews: input.sendNoNews ?? true,
      keywordCategoryIds: [...keywordCategoryIds],
      sourceIds: [...sourceIds],
      topicSetId,
      id: randomUUID(),
      ownerUserId,
      createdAt: new Date(),
    };
    this.rules.set(record.id, record);
    return record;
  }

  async updateAlertRule(
    id: string,
    input: AlertRuleInput,
    ownerUserId?: string,
  ): Promise<AlertRuleRecord | null> {
    const current = this.rules.get(id);
    if (!current || (ownerUserId && current.ownerUserId !== ownerUserId)) return null;
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    const sourceIds = input.sourceIds ?? current.sourceIds;
    this.assertOwnedKeywordCategoryIds(keywordCategoryIds, current.ownerUserId);
    await this.validateSourceIds(sourceIds, current.ownerUserId);
    const topicSetId = input.topicSetId === undefined ? current.topicSetId : input.topicSetId;
    this.assertOwnedTopicSetId(topicSetId, current.ownerUserId);
    const updated = {
      ...input,
      sendNoNews: input.sendNoNews ?? true,
      keywordCategoryIds: [...keywordCategoryIds],
      sourceIds: [...sourceIds],
      topicSetId,
      id,
      ownerUserId: current.ownerUserId,
      createdAt: current.createdAt,
    };
    this.rules.set(id, updated);
    return updated;
  }

  async deleteAlertRule(id: string, ownerUserId?: string): Promise<boolean> {
    const rule = this.rules.get(id);
    if (!rule || (ownerUserId && rule.ownerUserId !== ownerUserId)) return false;
    return this.rules.delete(id);
  }

  async lastDigestAt(recipientId: string): Promise<Date | null> {
    const date = this.digestDates.get(recipientId);
    return date ? new Date(date) : null;
  }

  async listPreviewNews(options: {
    ownerUserId?: string;
    since: Date | null;
    importantOnly: boolean;
    categories: NewsCategory[];
    keywordCategories: KeywordCategoryRecord[];
    keywordCategoryItemCategories: NewsCategory[];
    sourceIds: string[];
    limit: number;
  }): Promise<PreviewNewsRecord[]> {
    const candidateCategories = [
      ...new Set([...options.categories, ...options.keywordCategoryItemCategories]),
    ];
    if (!candidateCategories.length) return [];
    const selectedSourceIds = options.sourceIds.length ? options.sourceIds : [undefined];
    const pages = await Promise.all(
      candidateCategories.flatMap((category) =>
        selectedSourceIds.map((sourceId) =>
          this.dashboard.listNews({
            category,
            ownerUserId: options.ownerUserId,
            sourceId,
            page: 1,
            pageSize: Math.min(Math.max(options.limit, 20), 50),
          }),
        ),
      ),
    );
    return pages
      .flatMap((page) => page.items)
      .filter((item) => !options.sourceIds.length || options.sourceIds.includes(item.sourceId))
      .filter((item) => !options.importantOnly || item.important)
      .filter(
        (item) =>
          options.categories.includes(item.category) ||
          (options.keywordCategoryItemCategories.includes(item.category) &&
            options.keywordCategories.some((category) =>
              matchesKeywordCategory(category, item.headline, item.summary),
            )),
      )
      .filter(
        (item) =>
          !options.since ||
          new Date(item.publishedAt ?? item.fetchedAt).getTime() >= options.since.getTime(),
      )
      .sort(
        (a, b) =>
          new Date(b.publishedAt ?? b.fetchedAt).getTime() -
          new Date(a.publishedAt ?? a.fetchedAt).getTime(),
      )
      .slice(0, options.limit)
      .map((item) => ({
        id: item.id,
        headline: item.headline,
        summary: item.summary,
        link: item.link,
        category: item.category,
        sourceName: item.sourceName,
        publishedAt: item.publishedAt ? new Date(item.publishedAt) : null,
        fetchedAt: new Date(item.fetchedAt),
        important: item.important,
      }));
  }

  setLastDigestForTest(recipientId: string, at: Date): void {
    this.digestDates.set(recipientId, new Date(at));
  }

  private assertOwnedKeywordCategoryIds(ids: string[], ownerUserId: string): void {
    const categories = this.keywordCategories;
    if (
      ids.some((id) => {
        const category = categories.get(id);
        return !category || category.ownerUserId !== ownerUserId;
      })
    ) {
      throw new KeywordCategoryOwnerError();
    }
  }

  private assertOwnedTopicSetId(id: string | null, ownerUserId: string): void {
    if (id && this.topicSets.get(id)?.ownerUserId !== ownerUserId) {
      throw new TopicSetOwnerError();
    }
  }

  private assertUniqueCategoryName(ownerUserId: string, name: string, exceptId?: string): void {
    const normalized = name.toLocaleLowerCase();
    if (
      [...this.keywordCategories.values()].some(
        (category) =>
          category.id !== exceptId &&
          category.ownerUserId === ownerUserId &&
          category.name.toLocaleLowerCase() === normalized,
      )
    ) {
      throw new KeywordCategoryConflictError();
    }
  }
}

function cloneRecipient(recipient: RecipientRecord): RecipientRecord {
  return {
    ...recipient,
    topics: [...recipient.topics],
    consentAt: recipient.consentAt ? new Date(recipient.consentAt) : null,
    createdAt: new Date(recipient.createdAt),
  };
}

function cloneTopicSet(topicSet: TopicSetRecord): TopicSetRecord {
  return {
    ...topicSet,
    categoryKeys: [...topicSet.categoryKeys],
    keywordCategoryIds: [...topicSet.keywordCategoryIds],
    createdAt: new Date(topicSet.createdAt),
    updatedAt: new Date(topicSet.updatedAt),
  };
}

function cloneKeywordCategory(category: KeywordCategoryRecord): KeywordCategoryRecord {
  return {
    ...category,
    keywords: [...category.keywords],
    createdAt: new Date(category.createdAt),
    updatedAt: new Date(category.updatedAt),
  };
}
