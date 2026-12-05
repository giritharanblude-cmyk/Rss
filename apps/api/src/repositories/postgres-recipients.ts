import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import {
  TOPIC_CATEGORIES,
  type AlertRuleInput,
  type KeywordCategoryInput,
  type RecipientInput,
  type TopicSetInput,
} from '@healthcare/shared';
import type { Database } from '../db/client';
import {
  alertRuleKeywordCategories,
  alertRuleSources,
  alertRules,
  deliveries,
  keywordCategories,
  newsItems,
  recipients,
  sources,
  topicSetKeywordCategories,
  topicSets,
} from '../db/schema';
import { postgresKeywordPattern, splitKeywordTerms } from '../alerts/category-matcher';
import {
  decryptRecipientContact,
  encryptRecipientContact,
  validateSettingsEncryptionKey,
} from '../settings/secrets';
import type { NewsCategory } from '../rss/categories';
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

type RecipientRow = typeof recipients.$inferSelect;
type AlertRuleRow = typeof alertRules.$inferSelect;
type TopicSetRow = typeof topicSets.$inferSelect;
type KeywordCategoryRow = typeof keywordCategories.$inferSelect;

function normalizeTimestamp(value: unknown, label: string): Date {
  const date =
    value instanceof Date
      ? new Date(value.getTime())
      : typeof value === 'string' || typeof value === 'number'
        ? new Date(value)
        : null;
  if (!date || !Number.isFinite(date.getTime())) {
    throw new TypeError(`${label} must be a valid timestamp.`);
  }
  return date;
}

function toKeywordCategory(row: KeywordCategoryRow): KeywordCategoryRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    name: row.name,
    keywords: [...row.keywords],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toTopicSet(row: TopicSetRow, keywordCategoryIds: string[] = []): TopicSetRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    name: row.name,
    categoryKeys: TOPIC_CATEGORIES.filter((category) => row.categoryKeys.includes(category)),
    keywordCategoryIds,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRecipient(row: RecipientRow, encryptionKey: string): RecipientRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    name: row.name,
    whatsappE164: row.whatsappE164
      ? decryptRecipientContact(row.whatsappE164, encryptionKey)
      : null,
    email: row.email ? decryptRecipientContact(row.email, encryptionKey) : null,
    topics: TOPIC_CATEGORIES.filter((topic) => row.topics.includes(topic)),
    channel: row.channel,
    unsubscribeToken: row.unsubscribeToken,
    consentStatus: row.consentStatus,
    consentAt: row.consentAt,
    consentNote: row.consentNote,
    createdAt: row.createdAt,
  };
}

function toAlertRule(
  row: AlertRuleRow,
  keywordCategoryIds: string[] = [],
  sourceIds: string[] = [],
): AlertRuleRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    kind: row.kind,
    daysOfWeek: row.daysOfWeek,
    timeLocal: row.timeLocal,
    timezone: row.timezone,
    topicSetId: row.topicSetId,
    topics: TOPIC_CATEGORIES.filter((topic) => row.topics.includes(topic)),
    keywordCategoryIds,
    sourceIds,
    channels: row.channels.filter(
      (channel): channel is 'email' | 'whatsapp' => channel === 'email' || channel === 'whatsapp',
    ),
    active: row.active,
    sendNoNews: row.sendNoNews,
    createdAt: normalizeTimestamp(row.createdAt, 'Alert rule createdAt'),
  };
}

function isKeywordCategoryNameConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; constraint?: unknown };
  return (
    candidate.code === '23505' && candidate.constraint === 'keyword_categories_owner_name_unique'
  );
}

function isTopicSetReferenced(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; constraint?: unknown };
  return (
    candidate.code === '23001' &&
    candidate.constraint === 'alert_rules_topic_set_id_topic_sets_id_fk'
  );
}

export class PostgresRecipientRepository
  implements RecipientRepository, AlertRuleRepository, AlertPreviewRepository
{
  constructor(
    private readonly db: Database,
    private readonly encryptionKey: string,
  ) {
    validateSettingsEncryptionKey(encryptionKey);
  }

  async listKeywordCategories(
    ownerUserId: string,
    ids?: string[],
  ): Promise<KeywordCategoryRecord[]> {
    if (ids?.length === 0) return [];
    const rows = await this.db
      .select()
      .from(keywordCategories)
      .where(
        and(
          eq(keywordCategories.ownerUserId, ownerUserId),
          ...(ids ? [inArray(keywordCategories.id, ids)] : []),
        ),
      )
      .orderBy(keywordCategories.name);
    return rows.map(toKeywordCategory);
  }

  async createKeywordCategory(
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord> {
    try {
      const rows = await this.db
        .insert(keywordCategories)
        .values({ ...input, ownerUserId, keywords: [...input.keywords] })
        .returning();
      const row = rows[0];
      if (!row) throw new Error('Keyword category was not created');
      return toKeywordCategory(row);
    } catch (error) {
      if (isKeywordCategoryNameConflict(error)) throw new KeywordCategoryConflictError();
      throw error;
    }
  }

  async updateKeywordCategory(
    id: string,
    input: KeywordCategoryInput,
    ownerUserId: string,
  ): Promise<KeywordCategoryRecord | null> {
    try {
      const rows = await this.db
        .update(keywordCategories)
        .set({ ...input, keywords: [...input.keywords], updatedAt: new Date() })
        .where(and(eq(keywordCategories.id, id), eq(keywordCategories.ownerUserId, ownerUserId)))
        .returning();
      return rows[0] ? toKeywordCategory(rows[0]) : null;
    } catch (error) {
      if (isKeywordCategoryNameConflict(error)) throw new KeywordCategoryConflictError();
      throw error;
    }
  }

  async deleteKeywordCategory(
    id: string,
    ownerUserId: string,
  ): Promise<KeywordCategoryDeleteResult> {
    return this.db.transaction(async (tx) => {
      const category = await tx
        .select({ id: keywordCategories.id })
        .from(keywordCategories)
        .where(and(eq(keywordCategories.id, id), eq(keywordCategories.ownerUserId, ownerUserId)))
        .limit(1)
        .for('update');
      if (!category[0]) return 'not-found';

      const references = await tx
        .select({ alertRuleId: alertRuleKeywordCategories.alertRuleId })
        .from(alertRuleKeywordCategories)
        .where(eq(alertRuleKeywordCategories.keywordCategoryId, id))
        .limit(1);
      if (references[0]) return 'referenced';

      const deleted = await tx
        .delete(keywordCategories)
        .where(and(eq(keywordCategories.id, id), eq(keywordCategories.ownerUserId, ownerUserId)))
        .returning({ id: keywordCategories.id });
      return deleted.length ? 'deleted' : 'not-found';
    });
  }

  async listTopicSets(ownerUserId: string): Promise<TopicSetRecord[]> {
    const rows = await this.db
      .select()
      .from(topicSets)
      .where(eq(topicSets.ownerUserId, ownerUserId))
      .orderBy(topicSets.name);
    if (!rows.length) return [];
    const links = await this.db
      .select({
        topicSetId: topicSetKeywordCategories.topicSetId,
        keywordCategoryId: topicSetKeywordCategories.keywordCategoryId,
      })
      .from(topicSetKeywordCategories)
      .innerJoin(
        keywordCategories,
        eq(topicSetKeywordCategories.keywordCategoryId, keywordCategories.id),
      )
      .where(
        and(
          inArray(
            topicSetKeywordCategories.topicSetId,
            rows.map((row) => row.id),
          ),
          eq(keywordCategories.ownerUserId, ownerUserId),
        ),
      );
    const idsByTopicSet = new Map<string, string[]>();
    for (const link of links) {
      const ids = idsByTopicSet.get(link.topicSetId) ?? [];
      ids.push(link.keywordCategoryId);
      idsByTopicSet.set(link.topicSetId, ids);
    }
    return rows.map((row) => toTopicSet(row, idsByTopicSet.get(row.id) ?? []));
  }

  async createTopicSet(input: TopicSetInput, ownerUserId: string): Promise<TopicSetRecord> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    return this.db.transaction(async (tx) => {
      if (keywordCategoryIds.length) {
        const owned = await tx
          .select({ id: keywordCategories.id })
          .from(keywordCategories)
          .where(
            and(
              eq(keywordCategories.ownerUserId, ownerUserId),
              inArray(keywordCategories.id, keywordCategoryIds),
            ),
          );
        if (owned.length !== new Set(keywordCategoryIds).size) {
          throw new KeywordCategoryOwnerError();
        }
      }
      const rows = await tx
        .insert(topicSets)
        .values({
          name: input.name,
          ownerUserId,
          categoryKeys: [...input.categoryKeys],
        })
        .returning();
      const row = rows[0];
      if (!row) throw new Error('Topic set was not created');
      if (keywordCategoryIds.length) {
        await tx.insert(topicSetKeywordCategories).values(
          keywordCategoryIds.map((keywordCategoryId) => ({
            topicSetId: row.id,
            keywordCategoryId,
          })),
        );
      }
      return toTopicSet(row, [...keywordCategoryIds]);
    });
  }

  async updateTopicSet(
    id: string,
    input: TopicSetInput,
    ownerUserId: string,
  ): Promise<TopicSetRecord | null> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    return this.db.transaction(async (tx) => {
      if (keywordCategoryIds.length) {
        const owned = await tx
          .select({ id: keywordCategories.id })
          .from(keywordCategories)
          .where(
            and(
              eq(keywordCategories.ownerUserId, ownerUserId),
              inArray(keywordCategories.id, keywordCategoryIds),
            ),
          );
        if (owned.length !== new Set(keywordCategoryIds).size) {
          throw new KeywordCategoryOwnerError();
        }
      }
      const rows = await tx
        .update(topicSets)
        .set({
          name: input.name,
          categoryKeys: [...input.categoryKeys],
          updatedAt: new Date(),
        })
        .where(and(eq(topicSets.id, id), eq(topicSets.ownerUserId, ownerUserId)))
        .returning();
      const row = rows[0];
      if (!row) return null;
      await tx
        .delete(topicSetKeywordCategories)
        .where(eq(topicSetKeywordCategories.topicSetId, id));
      if (keywordCategoryIds.length) {
        await tx.insert(topicSetKeywordCategories).values(
          keywordCategoryIds.map((keywordCategoryId) => ({
            topicSetId: id,
            keywordCategoryId,
          })),
        );
      }
      return toTopicSet(row, [...keywordCategoryIds]);
    });
  }

  async deleteTopicSet(id: string, ownerUserId: string): Promise<TopicSetDeleteResult> {
    try {
      return await this.db.transaction(async (tx) => {
        const topicRows = await tx
          .select({ id: topicSets.id })
          .from(topicSets)
          .where(and(eq(topicSets.id, id), eq(topicSets.ownerUserId, ownerUserId)))
          .limit(1)
          .for('update');
        if (!topicRows[0]) return 'not-found';

        const references = await tx
          .select({ id: alertRules.id })
          .from(alertRules)
          .where(and(eq(alertRules.topicSetId, id), eq(alertRules.ownerUserId, ownerUserId)))
          .limit(1);
        if (references[0]) return 'referenced';

        const deleted = await tx
          .delete(topicSets)
          .where(and(eq(topicSets.id, id), eq(topicSets.ownerUserId, ownerUserId)))
          .returning({ id: topicSets.id });
        return deleted.length === 1 ? 'deleted' : 'not-found';
      });
    } catch (error) {
      if (isTopicSetReferenced(error)) return 'referenced';
      throw error;
    }
  }

  async listRecipients(query?: string, ownerUserId?: string): Promise<RecipientRecord[]> {
    const rows = await this.db
      .select()
      .from(recipients)
      .where(ownerUserId ? eq(recipients.ownerUserId, ownerUserId) : undefined)
      .orderBy(recipients.name);
    const records = rows
      .map((row) => toRecipient(row, this.encryptionKey))
      .filter((recipient) => recipient.id !== recipient.ownerUserId);
    const needle = query?.trim().toLocaleLowerCase();
    return needle
      ? records.filter(
          (recipient) =>
            recipient.name.toLocaleLowerCase().includes(needle) ||
            recipient.email?.toLocaleLowerCase().includes(needle) ||
            recipient.whatsappE164?.toLocaleLowerCase().includes(needle),
        )
      : records;
  }

  async findRecipient(id: string, ownerUserId?: string): Promise<RecipientRecord | null> {
    const rows = await this.db
      .select()
      .from(recipients)
      .where(
        and(
          eq(recipients.id, id),
          ...(ownerUserId ? [eq(recipients.ownerUserId, ownerUserId)] : []),
        ),
      )
      .limit(1);
    return rows[0] ? toRecipient(rows[0], this.encryptionKey) : null;
  }

  async findByUnsubscribeToken(token: string): Promise<RecipientRecord | null> {
    const rows = await this.db
      .select()
      .from(recipients)
      .where(eq(recipients.unsubscribeToken, token))
      .limit(1);
    return rows[0] ? toRecipient(rows[0], this.encryptionKey) : null;
  }

  async findByWhatsappE164(phone: string): Promise<RecipientRecord | null> {
    const rows = await this.db.select().from(recipients).where(isNotNull(recipients.whatsappE164));
    const match = rows.find(
      (row) =>
        row.id !== row.ownerUserId &&
        row.whatsappE164 !== null &&
        decryptRecipientContact(row.whatsappE164, this.encryptionKey) === phone,
    );
    return match ? toRecipient(match, this.encryptionKey) : null;
  }

  async createRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId: string,
  ): Promise<RecipientRecord> {
    const rows = await this.db
      .insert(recipients)
      .values({
        ...input,
        ownerUserId,
        whatsappE164: input.whatsappE164
          ? encryptRecipientContact(input.whatsappE164, this.encryptionKey)
          : null,
        email: input.email ? encryptRecipientContact(input.email, this.encryptionKey) : null,
        topics: [...input.topics],
        unsubscribeToken,
        consentStatus: 'pending',
        consentAt: null,
        consentNote: null,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error('Recipient was not created');
    return toRecipient(row, this.encryptionKey);
  }

  async ensureAccountDeliveryRecipient(
    input: RecipientInput,
    unsubscribeToken: string,
    ownerUserId: string,
    at: Date,
  ): Promise<RecipientRecord> {
    return this.db.transaction(async (tx) => {
      const values = {
        id: ownerUserId,
        ownerUserId,
        name: input.name,
        whatsappE164: input.whatsappE164
          ? encryptRecipientContact(input.whatsappE164, this.encryptionKey)
          : null,
        email: input.email ? encryptRecipientContact(input.email, this.encryptionKey) : null,
        topics: [...input.topics],
        channel: input.channel,
        consentStatus: 'granted' as const,
        consentAt: at,
        consentNote: accountDeliveryRecipientNote,
        unsubscribeToken,
      };
      const inserted = await tx
        .insert(recipients)
        .values(values)
        .onConflictDoNothing({ target: recipients.id })
        .returning();
      if (inserted[0]) return toRecipient(inserted[0], this.encryptionKey);

      const existing = await tx
        .select()
        .from(recipients)
        .where(and(eq(recipients.id, ownerUserId), eq(recipients.ownerUserId, ownerUserId)))
        .limit(1);
      if (!existing[0] || existing[0].consentNote !== accountDeliveryRecipientNote) {
        throw new Error('Account delivery destination is unavailable');
      }

      const updated = await tx
        .update(recipients)
        .set({
          name: values.name,
          whatsappE164: values.whatsappE164,
          email: values.email,
          topics: values.topics,
          channel: values.channel,
          consentStatus: values.consentStatus,
          consentAt: values.consentAt,
          consentNote: values.consentNote,
        })
        .where(and(eq(recipients.id, ownerUserId), eq(recipients.ownerUserId, ownerUserId)))
        .returning();
      if (!updated[0]) throw new Error('Account delivery destination was not updated');
      return toRecipient(updated[0], this.encryptionKey);
    });
  }

  async updateRecipient(
    id: string,
    input: RecipientInput,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null> {
    const rows = await this.db
      .update(recipients)
      .set({
        ...input,
        whatsappE164: input.whatsappE164
          ? encryptRecipientContact(input.whatsappE164, this.encryptionKey)
          : null,
        email: input.email ? encryptRecipientContact(input.email, this.encryptionKey) : null,
        topics: [...input.topics],
      })
      .where(
        and(
          eq(recipients.id, id),
          ...(ownerUserId ? [eq(recipients.ownerUserId, ownerUserId)] : []),
        ),
      )
      .returning();
    return rows[0] ? toRecipient(rows[0], this.encryptionKey) : null;
  }

  async setConsent(
    id: string,
    status: RecipientRecord['consentStatus'],
    at: Date,
    note: string | null,
    ownerUserId?: string,
  ): Promise<RecipientRecord | null> {
    const rows = await this.db
      .update(recipients)
      .set({
        consentStatus: status,
        consentAt: status === 'pending' ? null : at,
        consentNote: status === 'pending' ? null : note,
      })
      .where(
        and(
          eq(recipients.id, id),
          ...(ownerUserId ? [eq(recipients.ownerUserId, ownerUserId)] : []),
        ),
      )
      .returning();
    return rows[0] ? toRecipient(rows[0], this.encryptionKey) : null;
  }

  async deleteRecipient(id: string, ownerUserId?: string): Promise<boolean> {
    const rows = await this.db
      .delete(recipients)
      .where(
        and(
          eq(recipients.id, id),
          ...(ownerUserId ? [eq(recipients.ownerUserId, ownerUserId)] : []),
        ),
      )
      .returning({ id: recipients.id });
    return rows.length === 1;
  }

  async updateTopicsByToken(
    token: string,
    topics: RecipientInput['topics'],
  ): Promise<RecipientRecord | null> {
    const rows = await this.db
      .update(recipients)
      .set({ topics })
      .where(eq(recipients.unsubscribeToken, token))
      .returning();
    return rows[0] ? toRecipient(rows[0], this.encryptionKey) : null;
  }

  async listAlertRules(ownerUserId?: string): Promise<AlertRuleRecord[]> {
    const rows = await this.db
      .select()
      .from(alertRules)
      .where(ownerUserId ? eq(alertRules.ownerUserId, ownerUserId) : undefined)
      .orderBy(alertRules.createdAt);
    if (!rows.length) return [];
    const links = await this.db
      .select({
        alertRuleId: alertRuleKeywordCategories.alertRuleId,
        keywordCategoryId: alertRuleKeywordCategories.keywordCategoryId,
      })
      .from(alertRuleKeywordCategories)
      .innerJoin(alertRules, eq(alertRuleKeywordCategories.alertRuleId, alertRules.id))
      .innerJoin(
        keywordCategories,
        eq(alertRuleKeywordCategories.keywordCategoryId, keywordCategories.id),
      )
      .where(
        and(
          inArray(
            alertRuleKeywordCategories.alertRuleId,
            rows.map((row) => row.id),
          ),
          eq(keywordCategories.ownerUserId, alertRules.ownerUserId),
        ),
      );
    const idsByRule = new Map<string, string[]>();
    for (const link of links) {
      const ids = idsByRule.get(link.alertRuleId) ?? [];
      ids.push(link.keywordCategoryId);
      idsByRule.set(link.alertRuleId, ids);
    }
    const sourceLinks = await this.db
      .select({
        alertRuleId: alertRuleSources.alertRuleId,
        sourceId: alertRuleSources.sourceId,
      })
      .from(alertRuleSources)
      .innerJoin(alertRules, eq(alertRuleSources.alertRuleId, alertRules.id))
      .innerJoin(sources, eq(alertRuleSources.sourceId, sources.id))
      .where(
        and(
          inArray(
            alertRuleSources.alertRuleId,
            rows.map((row) => row.id),
          ),
          eq(sources.ownerUserId, alertRules.ownerUserId),
        ),
      );
    const sourceIdsByRule = new Map<string, string[]>();
    for (const link of sourceLinks) {
      const ids = sourceIdsByRule.get(link.alertRuleId) ?? [];
      ids.push(link.sourceId);
      sourceIdsByRule.set(link.alertRuleId, ids);
    }
    return rows.map((row) =>
      toAlertRule(row, idsByRule.get(row.id) ?? [], sourceIdsByRule.get(row.id) ?? []),
    );
  }

  async validateSourceIds(sourceIds: string[], ownerUserId: string): Promise<void> {
    if (!sourceIds.length) return;
    const owned = await this.db
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.ownerUserId, ownerUserId), inArray(sources.id, sourceIds)));
    if (owned.length !== new Set(sourceIds).size) throw new AlertRuleSourceOwnerError();
  }

  async isSourceReferenced(sourceId: string, ownerUserId: string): Promise<boolean> {
    const references = await this.db
      .select({ id: alertRuleSources.alertRuleId })
      .from(alertRuleSources)
      .innerJoin(sources, eq(alertRuleSources.sourceId, sources.id))
      .where(and(eq(alertRuleSources.sourceId, sourceId), eq(sources.ownerUserId, ownerUserId)))
      .limit(1);
    return references.length > 0;
  }

  async createAlertRule(input: AlertRuleInput, ownerUserId: string): Promise<AlertRuleRecord> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    const sourceIds = input.sourceIds ?? [];
    const topicSetId = input.topicSetId ?? null;
    return this.db.transaction(async (tx) => {
      if (keywordCategoryIds.length) {
        const owned = await tx
          .select({ id: keywordCategories.id })
          .from(keywordCategories)
          .where(
            and(
              eq(keywordCategories.ownerUserId, ownerUserId),
              inArray(keywordCategories.id, keywordCategoryIds),
            ),
          );
        if (owned.length !== new Set(keywordCategoryIds).size) {
          throw new KeywordCategoryOwnerError();
        }
      }
      if (sourceIds.length) {
        const owned = await tx
          .select({ id: sources.id })
          .from(sources)
          .where(and(eq(sources.ownerUserId, ownerUserId), inArray(sources.id, sourceIds)));
        if (owned.length !== new Set(sourceIds).size) throw new AlertRuleSourceOwnerError();
      }
      if (topicSetId) {
        const ownedTopicSet = await tx
          .select({ id: topicSets.id })
          .from(topicSets)
          .where(and(eq(topicSets.id, topicSetId), eq(topicSets.ownerUserId, ownerUserId)))
          .limit(1);
        if (!ownedTopicSet[0]) throw new TopicSetOwnerError();
      }
      const rows = await tx
        .insert(alertRules)
        .values({
          kind: input.kind,
          ownerUserId,
          topicSetId,
          daysOfWeek: [...input.daysOfWeek],
          timeLocal: input.timeLocal,
          timezone: input.timezone,
          topics: [...input.topics],
          channels: [...input.channels],
          active: input.active,
          sendNoNews: input.sendNoNews,
        })
        .returning();
      const row = rows[0];
      if (!row) throw new Error('Alert rule was not created');
      if (keywordCategoryIds.length) {
        await tx.insert(alertRuleKeywordCategories).values(
          keywordCategoryIds.map((keywordCategoryId) => ({
            alertRuleId: row.id,
            keywordCategoryId,
          })),
        );
      }
      if (sourceIds.length) {
        await tx
          .insert(alertRuleSources)
          .values(sourceIds.map((sourceId) => ({ alertRuleId: row.id, sourceId })));
      }
      return toAlertRule(row, [...keywordCategoryIds], [...sourceIds]);
    });
  }

  async updateAlertRule(
    id: string,
    input: AlertRuleInput,
    ownerUserId?: string,
  ): Promise<AlertRuleRecord | null> {
    const keywordCategoryIds = input.keywordCategoryIds ?? [];
    return this.db.transaction(async (tx) => {
      const current = await tx
        .select({
          id: alertRules.id,
          ownerUserId: alertRules.ownerUserId,
          topicSetId: alertRules.topicSetId,
        })
        .from(alertRules)
        .where(
          and(
            eq(alertRules.id, id),
            ...(ownerUserId ? [eq(alertRules.ownerUserId, ownerUserId)] : []),
          ),
        )
        .limit(1);
      if (!current[0]) return null;
      const currentSources = await tx
        .select({ sourceId: alertRuleSources.sourceId })
        .from(alertRuleSources)
        .where(eq(alertRuleSources.alertRuleId, id));
      const sourceIds = input.sourceIds ?? currentSources.map((link) => link.sourceId);
      const topicSetId = input.topicSetId === undefined ? current[0].topicSetId : input.topicSetId;
      if (keywordCategoryIds.length) {
        const owned = await tx
          .select({ id: keywordCategories.id })
          .from(keywordCategories)
          .where(
            and(
              eq(keywordCategories.ownerUserId, current[0].ownerUserId),
              inArray(keywordCategories.id, keywordCategoryIds),
            ),
          );
        if (owned.length !== new Set(keywordCategoryIds).size) {
          throw new KeywordCategoryOwnerError();
        }
      }
      if (sourceIds.length) {
        const owned = await tx
          .select({ id: sources.id })
          .from(sources)
          .where(
            and(eq(sources.ownerUserId, current[0].ownerUserId), inArray(sources.id, sourceIds)),
          );
        if (owned.length !== new Set(sourceIds).size) throw new AlertRuleSourceOwnerError();
      }
      if (topicSetId) {
        const ownedTopicSet = await tx
          .select({ id: topicSets.id })
          .from(topicSets)
          .where(
            and(eq(topicSets.id, topicSetId), eq(topicSets.ownerUserId, current[0].ownerUserId)),
          )
          .limit(1);
        if (!ownedTopicSet[0]) throw new TopicSetOwnerError();
      }
      const rows = await tx
        .update(alertRules)
        .set({
          kind: input.kind,
          daysOfWeek: [...input.daysOfWeek],
          timeLocal: input.timeLocal,
          timezone: input.timezone,
          topicSetId,
          topics: [...input.topics],
          channels: [...input.channels],
          active: input.active,
          sendNoNews: input.sendNoNews,
        })
        .where(
          and(
            eq(alertRules.id, id),
            ...(ownerUserId ? [eq(alertRules.ownerUserId, ownerUserId)] : []),
          ),
        )
        .returning();
      const row = rows[0];
      if (!row) return null;
      await tx
        .delete(alertRuleKeywordCategories)
        .where(eq(alertRuleKeywordCategories.alertRuleId, id));
      if (keywordCategoryIds.length) {
        await tx.insert(alertRuleKeywordCategories).values(
          keywordCategoryIds.map((keywordCategoryId) => ({
            alertRuleId: id,
            keywordCategoryId,
          })),
        );
      }
      if (input.sourceIds !== undefined) {
        await tx.delete(alertRuleSources).where(eq(alertRuleSources.alertRuleId, id));
        if (sourceIds.length) {
          await tx
            .insert(alertRuleSources)
            .values(sourceIds.map((sourceId) => ({ alertRuleId: id, sourceId })));
        }
      }
      return toAlertRule(row, [...keywordCategoryIds], sourceIds);
    });
  }

  async deleteAlertRule(id: string, ownerUserId?: string): Promise<boolean> {
    const rows = await this.db
      .delete(alertRules)
      .where(
        and(
          eq(alertRules.id, id),
          ...(ownerUserId ? [eq(alertRules.ownerUserId, ownerUserId)] : []),
        ),
      )
      .returning({ id: alertRules.id });
    return rows.length === 1;
  }

  async lastDigestAt(recipientId: string): Promise<Date | null> {
    const rows = await this.db
      .select({ at: sql<unknown>`max(${deliveries.sentAt})` })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.recipientId, recipientId),
          eq(deliveries.kind, 'digest'),
          eq(deliveries.status, 'delivered'),
        ),
      );
    const value = rows[0]?.at;
    return value == null ? null : normalizeTimestamp(value, 'Last digest timestamp');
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
    const keywordMatches = options.keywordCategories.flatMap((category) =>
      splitKeywordTerms(category.keywords).map((keyword) => {
        const pattern = postgresKeywordPattern(keyword);
        return or(
          sql`${newsItems.headline} ~* ${pattern}`,
          sql`${newsItems.summary} ~* ${pattern}`,
        )!;
      }),
    );
    const matchConditions = [
      ...(options.categories.length ? [inArray(newsItems.category, options.categories)] : []),
      ...(options.keywordCategoryItemCategories.length && keywordMatches.length
        ? [
            and(
              inArray(newsItems.category, options.keywordCategoryItemCategories),
              or(...keywordMatches)!,
            )!,
          ]
        : []),
    ];
    if (!matchConditions.length) return [];
    const conditions = [
      isNull(newsItems.duplicateOf),
      or(...matchConditions)!,
      ...(options.sourceIds.length ? [inArray(newsItems.sourceId, options.sourceIds)] : []),
      ...(options.importantOnly ? [eq(newsItems.important, true)] : []),
      ...(options.since
        ? [
            or(
              gte(newsItems.publishedAt, options.since),
              and(isNull(newsItems.publishedAt), gte(newsItems.fetchedAt, options.since)),
            )!,
          ]
        : []),
    ];
    const rows = await this.db
      .select({ item: newsItems, sourceName: sources.name })
      .from(newsItems)
      .innerJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(
        and(
          ...conditions,
          ...(options.ownerUserId ? [eq(sources.ownerUserId, options.ownerUserId)] : []),
        ),
      )
      .orderBy(
        sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt}) desc`,
        desc(newsItems.id),
      )
      .limit(options.limit);
    return rows.map(({ item, sourceName }) => ({
      id: item.id,
      headline: item.headline,
      summary: item.summary,
      link: item.link,
      category: item.category as NewsCategory,
      sourceName,
      publishedAt: item.publishedAt,
      fetchedAt: item.fetchedAt,
      important: item.important,
    }));
  }
}

export function newRecipientToken(): string {
  return randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
}
