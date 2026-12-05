import { z } from 'zod';
import { NEWS_CATEGORIES } from './sources';

export const TOPIC_CATEGORIES = NEWS_CATEGORIES.filter(
  (category): category is Exclude<(typeof NEWS_CATEGORIES)[number], 'Uncategorized'> =>
    category !== 'Uncategorized',
);
export type TopicCategory = (typeof TOPIC_CATEGORIES)[number];

const keywordSchema = z
  .string()
  .trim()
  .min(3, 'Use a keyword or phrase with at least 3 characters.')
  .max(120)
  .transform((value) => value.replace(/\s+/g, ' '));

const keywordListSchema = z
  .array(z.string())
  .transform((keywords) =>
    keywords.flatMap((keyword) =>
      keyword
        .split(/,|\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  )
  .pipe(z.array(keywordSchema).min(1, 'Add at least one keyword or phrase.').max(50));

export const keywordCategoryInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a category name').max(80),
    keywords: keywordListSchema,
  })
  .refine(
    (value) =>
      new Set(value.keywords.map((keyword) => keyword.toLowerCase())).size ===
      value.keywords.length,
    { message: 'Choose each keyword only once.' },
  );
export type KeywordCategoryInput = z.infer<typeof keywordCategoryInputSchema>;

export const keywordCategorySchema = keywordCategoryInputSchema.safeExtend({
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type KeywordCategory = z.infer<typeof keywordCategorySchema>;

export const keywordCategoryListResponseSchema = z.object({
  categories: z.array(keywordCategorySchema),
});

export const keywordCategoryIdsSchema = z
  .array(z.string().uuid())
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Choose each category only once.',
  });

export const alertRuleSourceIdsSchema = z
  .array(z.string().uuid())
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Choose each source only once.',
  });

export const topicSetInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a topic set name').max(80),
    categoryKeys: z.array(z.enum(TOPIC_CATEGORIES)).max(TOPIC_CATEGORIES.length),
    keywordCategoryIds: keywordCategoryIdsSchema.optional(),
  })
  .refine((value) => new Set(value.categoryKeys).size === value.categoryKeys.length, {
    message: 'Choose each category only once.',
  });
export type TopicSetInput = z.infer<typeof topicSetInputSchema>;

export const topicSetSchema = topicSetInputSchema.safeExtend({
  keywordCategoryIds: keywordCategoryIdsSchema,
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type TopicSet = z.infer<typeof topicSetSchema>;

export const topicSetListResponseSchema = z.object({ topicSets: z.array(topicSetSchema) });

export const recipientChannelSchema = z.enum(['whatsapp', 'email', 'both']);
export const consentStatusSchema = z.enum(['pending', 'granted', 'revoked']);
export const alertKindSchema = z.enum(['digest', 'instant']);
export const alertChannelSchema = z.enum(['whatsapp', 'email']);

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Enter a valid E.164 number, such as +919876543210')
  .nullable();

const emailSchema = z.string().trim().email('Enter a valid email address').nullable();

export const recipientInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter the recipient name').max(120),
    whatsappE164: phoneSchema,
    email: emailSchema,
    topics: z.array(z.enum(TOPIC_CATEGORIES)).max(TOPIC_CATEGORIES.length),
    channel: recipientChannelSchema,
  })
  .refine(
    (value) =>
      (value.channel === 'email' && value.email !== null) ||
      (value.channel === 'whatsapp' && value.whatsappE164 !== null) ||
      (value.channel === 'both' && value.email !== null && value.whatsappE164 !== null),
    { message: 'Provide the contact details required by the selected channel.' },
  );
export type RecipientInput = z.infer<typeof recipientInputSchema>;

export const recipientSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  whatsappE164: z.string().max(16).nullable(),
  hasWhatsapp: z.boolean(),
  email: z.string().max(260).nullable(),
  hasEmail: z.boolean(),
  topics: z.array(z.enum(TOPIC_CATEGORIES)).max(TOPIC_CATEGORIES.length),
  channel: recipientChannelSchema,
  consentStatus: consentStatusSchema,
  consentAt: z.string().datetime().nullable(),
  consentNote: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type Recipient = z.infer<typeof recipientSchema>;

export const consentUpdateSchema = z
  .object({
    status: consentStatusSchema,
    note: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.status !== 'granted' || Boolean(value.note?.trim()), {
    message: 'A note is required to confirm consent.',
  });

export const publicTopicsUpdateSchema = z.object({
  topics: z.array(z.enum(TOPIC_CATEGORIES)).max(TOPIC_CATEGORIES.length),
});

export const alertRuleInputSchema = z
  .object({
    kind: alertKindSchema,
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
    timeLocal: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM time'),
    timezone: z.string().trim().min(1).max(80),
    topicSetId: z.string().uuid().nullable().optional(),
    topics: z.array(z.enum(TOPIC_CATEGORIES)).max(TOPIC_CATEGORIES.length),
    keywordCategoryIds: keywordCategoryIdsSchema.optional(),
    sourceIds: alertRuleSourceIdsSchema.optional(),
    channels: z.array(alertChannelSchema).min(1).max(2),
    active: z.boolean(),
    sendNoNews: z.boolean().default(true),
  })
  .refine((value) => new Set(value.daysOfWeek).size === value.daysOfWeek.length, {
    message: 'Choose each weekday only once.',
  });
export type AlertRuleInput = z.infer<typeof alertRuleInputSchema>;

export const alertRuleSchema = alertRuleInputSchema.safeExtend({
  topicSetId: z.string().uuid().nullable(),
  keywordCategoryIds: keywordCategoryIdsSchema,
  sourceIds: alertRuleSourceIdsSchema,
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
});
export type AlertRule = z.infer<typeof alertRuleSchema>;

export const alertPreviewInputSchema = z.object({
  kind: alertKindSchema,
  ruleId: z.string().uuid().optional(),
  rule: alertRuleInputSchema.optional(),
  limit: z.number().int().min(1).max(50).default(10),
});
export type AlertPreviewInput = z.infer<typeof alertPreviewInputSchema>;

export const recipientListResponseSchema = z.object({ recipients: z.array(recipientSchema) });
export const alertRuleListResponseSchema = z.object({ rules: z.array(alertRuleSchema) });
