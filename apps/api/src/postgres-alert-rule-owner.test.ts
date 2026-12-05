import { type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { AlertRuleInput } from '@healthcare/shared';
import type { Database } from './db/client';
import { alertRuleSources } from './db/schema';
import { PostgresRecipientRepository } from './repositories/postgres-recipients';

const ownerUserId = '00000000-0000-4000-8000-000000000001';
const ruleId = '00000000-0000-4000-8000-000000000002';
const newOwnerUserId = '00000000-0000-4000-8000-000000000003';

describe('Postgres alert-rule ownership', () => {
  it('does not update a rule if its owner changes after the ownership check', async () => {
    let updatePredicate: SQL | undefined;
    const currentRule = {
      id: ruleId,
      ownerUserId,
      kind: 'digest',
      daysOfWeek: [1],
      timeLocal: '08:00',
      timezone: 'UTC',
      topics: [],
      channels: ['email'],
      active: true,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const transaction = {
      select: () => ({
        from: (table: unknown) => ({
          where: () =>
            table === alertRuleSources
              ? Promise.resolve([])
              : {
                  limit: async () => [currentRule],
                },
        }),
      }),
      update: () => ({
        set: () => ({
          where: (predicate: SQL) => {
            updatePredicate = predicate;
            const query = new PgDialect().sqlToQuery(predicate);
            const isOwnerScoped =
              query.sql.includes('"alert_rules"."owner_user_id"') &&
              query.params.includes(ownerUserId);
            return {
              returning: async () =>
                isOwnerScoped ? [] : [{ ...currentRule, ownerUserId: newOwnerUserId }],
            };
          },
        }),
      }),
      delete: () => ({
        where: async () => [],
      }),
    };
    const database = {
      transaction: async (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    } as unknown as Database;
    const repository = new PostgresRecipientRepository(database, '9f'.repeat(32));
    const input: AlertRuleInput = {
      kind: 'digest',
      daysOfWeek: [1],
      timeLocal: '09:00',
      timezone: 'UTC',
      topics: [],
      channels: ['email'],
      active: true,
      sendNoNews: true,
    };

    const updated = await repository.updateAlertRule(ruleId, input, ownerUserId);

    expect(updated).toBeNull();
    expect(updatePredicate).toBeDefined();
    expect(new PgDialect().sqlToQuery(updatePredicate!).params).toContain(ownerUserId);
  });
});
