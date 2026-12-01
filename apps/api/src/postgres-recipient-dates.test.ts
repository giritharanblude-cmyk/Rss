import { describe, expect, it } from 'vitest';
import type { Database } from './db/client';
import { PostgresRecipientRepository } from './repositories/postgres-recipients';

const encryptionKey = '9f'.repeat(32);

function repositoryWithDigestTimestamp(value: unknown): PostgresRecipientRepository {
  const database = {
    select: () => ({
      from: () => ({
        where: async () => [{ at: value }],
      }),
    }),
  } as unknown as Database;
  return new PostgresRecipientRepository(database, encryptionKey);
}

function repositoryWithAlertRuleCreatedAt(createdAt: unknown): PostgresRecipientRepository {
  const database = {
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: async () => [
            {
              id: 'rule-1',
              ownerUserId: 'owner-1',
              kind: 'digest',
              daysOfWeek: [1],
              timeLocal: '08:00',
              timezone: 'UTC',
              topics: [],
              channels: ['email'],
              active: true,
              createdAt,
            },
          ],
        }),
        innerJoin: () => ({
          innerJoin: () => ({
            where: async () => [],
          }),
        }),
      }),
    }),
  } as unknown as Database;
  return new PostgresRecipientRepository(database, encryptionKey);
}

describe('Postgres recipient timestamps', () => {
  it('converts a string digest timestamp to a Date', async () => {
    const repository = repositoryWithDigestTimestamp('2026-12-01T08:00:00.000Z');

    const timestamp = await repository.lastDigestAt('recipient-1');

    expect(timestamp).toEqual(new Date('2026-12-01T08:00:00.000Z'));
    expect(timestamp).toBeInstanceOf(Date);
  });

  it('preserves a null digest cutoff', async () => {
    const repository = repositoryWithDigestTimestamp(null);

    await expect(repository.lastDigestAt('recipient-1')).resolves.toBeNull();
  });

  it('rejects an invalid digest timestamp', async () => {
    const repository = repositoryWithDigestTimestamp('not-a-timestamp');

    await expect(repository.lastDigestAt('recipient-1')).rejects.toThrow(
      'Last digest timestamp must be a valid timestamp.',
    );
  });

  it('normalizes an alert rule createdAt string', async () => {
    const repository = repositoryWithAlertRuleCreatedAt('2026-12-01T08:00:00.000Z');

    const [rule] = await repository.listAlertRules();

    expect(rule?.createdAt).toEqual(new Date('2026-12-01T08:00:00.000Z'));
    expect(rule?.createdAt).toBeInstanceOf(Date);
  });

  it('rejects a missing alert rule createdAt', async () => {
    const repository = repositoryWithAlertRuleCreatedAt(undefined);

    await expect(repository.listAlertRules()).rejects.toThrow(
      'Alert rule createdAt must be a valid timestamp.',
    );
  });
});
