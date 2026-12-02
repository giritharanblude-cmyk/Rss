import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, loginAndVerify, seedMember, type TestContext } from './test/helpers';

let context: TestContext;

afterEach(async () => context.app.close());

const topicSetInput = {
  name: 'My oncology reading',
  categoryKeys: ['Drugs and approvals'],
};

async function login(name: string, password: string) {
  return (await loginAndVerify(context.app, context.email, name, password)).cookie;
}

describe('owner-scoped topic presets', () => {
  it('creates, lists, updates, and deletes only the signed-in owner’s presets', async () => {
    context = await createTestContext();
    const masterCookie = await login('Admin', 'master-password-1');
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const memberCookie = await login(member.name, 'member-password-1');

    const masterCreated = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: masterCookie },
      payload: topicSetInput,
    });
    const memberCreated = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
      payload: { name: 'Mina empty topic', categoryKeys: [] },
    });
    expect(masterCreated.statusCode).toBe(201);
    expect(memberCreated.statusCode).toBe(201);

    const masterSet = masterCreated.json().topicSet as { id: string; name: string };
    const memberSet = memberCreated.json().topicSet as { id: string; name: string };
    expect(masterSet.name).toBe(topicSetInput.name);
    expect(memberCreated.json().topicSet).toMatchObject({
      name: 'Mina empty topic',
      categoryKeys: [],
    });

    const masterList = await context.app.inject({
      method: 'GET',
      url: '/api/topic-sets',
      headers: { cookie: masterCookie },
    });
    const memberList = await context.app.inject({
      method: 'GET',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
    });
    expect(masterList.json().topicSets.map((set: { id: string }) => set.id)).toEqual([
      masterSet.id,
    ]);
    expect(memberList.json().topicSets.map((set: { id: string }) => set.id)).toEqual([
      memberSet.id,
    ]);
    expect(masterList.json().topicSets).not.toContainEqual(
      expect.objectContaining({ name: 'Mina empty topic' }),
    );

    const masterCannotUpdateMember = await context.app.inject({
      method: 'PATCH',
      url: `/api/topic-sets/${memberSet.id}`,
      headers: { cookie: masterCookie },
      payload: topicSetInput,
    });
    const masterCannotDeleteMember = await context.app.inject({
      method: 'DELETE',
      url: `/api/topic-sets/${memberSet.id}`,
      headers: { cookie: masterCookie },
    });
    const memberCannotUpdateMaster = await context.app.inject({
      method: 'PATCH',
      url: `/api/topic-sets/${masterSet.id}`,
      headers: { cookie: memberCookie },
      payload: topicSetInput,
    });
    const memberCannotDeleteMaster = await context.app.inject({
      method: 'DELETE',
      url: `/api/topic-sets/${masterSet.id}`,
      headers: { cookie: memberCookie },
    });
    expect(masterCannotUpdateMember.statusCode).toBe(404);
    expect(masterCannotDeleteMember.statusCode).toBe(404);
    expect(memberCannotUpdateMaster.statusCode).toBe(404);
    expect(memberCannotDeleteMaster.statusCode).toBe(404);

    const updated = await context.app.inject({
      method: 'PATCH',
      url: `/api/topic-sets/${memberSet.id}`,
      headers: { cookie: memberCookie },
      payload: { name: 'Renamed', categoryKeys: ['Clinical trials and research'] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().topicSet).toMatchObject({
      id: memberSet.id,
      name: 'Renamed',
      categoryKeys: ['Clinical trials and research'],
    });

    const deleted = await context.app.inject({
      method: 'DELETE',
      url: `/api/topic-sets/${memberSet.id}`,
      headers: { cookie: memberCookie },
    });
    expect(deleted.statusCode).toBe(204);
  });

  it('rejects category values outside the fixed category list', async () => {
    context = await createTestContext();
    const cookie = await login('Admin', 'master-password-1');

    const invalid = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie },
      payload: { name: 'Custom topic', categoryKeys: ['Custom topic'] },
    });
    const duplicate = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie },
      payload: {
        name: 'Repeated category',
        categoryKeys: ['Drugs and approvals', 'Drugs and approvals'],
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(duplicate.statusCode).toBe(400);
  });

  it('refuses deletion when a same-owner rule uses the topic categories', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const memberCookie = await login(member.name, 'member-password-1');
    const category = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: memberCookie },
      payload: { name: 'Oncology updates', keywords: ['oncology'] },
    });
    expect(category.statusCode).toBe(201);
    const keywordCategoryId = category.json().category.id as string;
    const topicSet = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
      payload: {
        name: 'Hospital updates',
        categoryKeys: ['Hospitals and industry'],
        keywordCategoryIds: [keywordCategoryId],
      },
    });
    const topicSetId = (topicSet.json() as { topicSet: { id: string } }).topicSet.id;
    const rule = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie: memberCookie },
      payload: {
        kind: 'digest',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        timeLocal: '09:00',
        timezone: 'Asia/Kolkata',
        topicSetId,
        topics: ['Hospitals and industry'],
        keywordCategoryIds: [keywordCategoryId],
        channels: ['email'],
        active: true,
      },
    });
    expect(topicSet.statusCode).toBe(201);
    expect(rule.statusCode).toBe(201);

    const deletion = await context.app.inject({
      method: 'DELETE',
      url: `/api/topic-sets/${topicSetId}`,
      headers: { cookie: memberCookie },
    });
    const rules = await context.app.inject({
      method: 'GET',
      url: '/api/alert-rules',
      headers: { cookie: memberCookie },
    });

    expect(deletion.statusCode).toBe(409);
    expect(deletion.json().error).toBe('This topic is used by a rule. Change the rule first.');
    expect(
      (
        rules.json() as {
          rules: { topics: string[]; keywordCategoryIds: string[]; topicSetId: string | null }[];
        }
      ).rules[0],
    ).toMatchObject({
      topics: ['Hospitals and industry'],
      keywordCategoryIds: [keywordCategoryId],
      topicSetId,
    });

    const ruleId = (rule.json() as { rule: { id: string } }).rule.id;
    const scheduleUpdate = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${ruleId}`,
      headers: { cookie: memberCookie },
      payload: {
        kind: 'digest',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        timeLocal: '10:00',
        timezone: 'Asia/Kolkata',
        topics: ['Hospitals and industry'],
        keywordCategoryIds: [keywordCategoryId],
        channels: ['email'],
        active: true,
      },
    });
    expect(scheduleUpdate.statusCode).toBe(200);
    expect(scheduleUpdate.json().rule.topicSetId).toBe(topicSetId);

    const clearTopicReference = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${ruleId}`,
      headers: { cookie: memberCookie },
      payload: {
        kind: 'digest',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        timeLocal: '10:00',
        timezone: 'Asia/Kolkata',
        topicSetId: null,
        topics: ['Hospitals and industry'],
        keywordCategoryIds: [keywordCategoryId],
        channels: ['email'],
        active: true,
      },
    });
    expect(clearTopicReference.statusCode).toBe(200);
    expect(clearTopicReference.json().rule.topicSetId).toBeNull();

    const deleted = await context.app.inject({
      method: 'DELETE',
      url: `/api/topic-sets/${topicSetId}`,
      headers: { cookie: memberCookie },
    });
    expect(deleted.statusCode).toBe(204);
  });

  it('rejects applying another owner’s topic to an alert rule', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const memberCookie = await login(member.name, 'member-password-1');
    const memberTopic = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
      payload: { name: 'Mina topic', categoryKeys: ['Hospitals and industry'] },
    });
    const topicSetId = memberTopic.json().topicSet.id as string;
    const masterCookie = await login('Admin', 'master-password-1');

    const rule = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie: masterCookie },
      payload: {
        kind: 'digest',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        timeLocal: '09:00',
        timezone: 'Asia/Kolkata',
        topicSetId,
        topics: ['Hospitals and industry'],
        channels: ['email'],
        active: true,
      },
    });

    expect(rule.statusCode).toBe(400);
    expect(rule.json().error).toBe('Choose a topic that belongs to your account.');
  });
});
