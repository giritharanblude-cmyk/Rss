import { describe, expect, it } from 'vitest';
import type { Database } from './db/client';
import { PostgresRecipientRepository } from './repositories/postgres-recipients';

const topicSetId = '00000000-0000-4000-8000-000000000001';
const ownerUserId = '00000000-0000-4000-8000-000000000002';

function repositoryWithDeleteError(error: unknown): PostgresRecipientRepository {
  const database = {
    transaction: async () => {
      throw error;
    },
  } as unknown as Database;
  return new PostgresRecipientRepository(database, '9f'.repeat(32));
}

describe('Postgres topic-set deletion', () => {
  it('maps a RESTRICT violation on the rule reference to referenced', async () => {
    const error = Object.assign(new Error('foreign key restriction'), {
      code: '23001',
      constraint: 'alert_rules_topic_set_id_topic_sets_id_fk',
    });

    await expect(
      repositoryWithDeleteError(error).deleteTopicSet(topicSetId, ownerUserId),
    ).resolves.toBe('referenced');
  });

  it('rethrows unrelated integrity errors', async () => {
    const error = Object.assign(new Error('unrelated restriction'), {
      code: '23001',
      constraint: 'other_foreign_key',
    });

    await expect(
      repositoryWithDeleteError(error).deleteTopicSet(topicSetId, ownerUserId),
    ).rejects.toBe(error);
  });
});
