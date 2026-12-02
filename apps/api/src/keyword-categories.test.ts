import { afterEach, describe, expect, it } from 'vitest';
import { createTestContext, loginAndVerify, seedMember, type TestContext } from './test/helpers';

let context: TestContext;

afterEach(async () => context.app.close());

const ruleInput = {
  kind: 'digest',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  timeLocal: '09:00',
  timezone: 'Asia/Kolkata',
  topics: [],
  channels: ['email'],
  active: true,
};

async function login(name: string, password: string) {
  return (await loginAndVerify(context.app, context.email, name, password)).cookie;
}

describe('owner-scoped keyword categories', () => {
  it('splits comma-separated keywords and ignores empty parts on create and update', async () => {
    context = await createTestContext();
    const masterCookie = await login('Admin', 'master-password-1');

    const created = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: masterCookie },
      payload: { name: 'Sports', keywords: ['Cricket, india,, dhoni,'] },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      category: { name: 'Sports', keywords: ['Cricket', 'india', 'dhoni'] },
    });

    const categoryId = (created.json() as { category: { id: string } }).category.id;
    const updated = await context.app.inject({
      method: 'PATCH',
      url: `/api/keyword-categories/${categoryId}`,
      headers: { cookie: masterCookie },
      payload: { name: 'Sports', keywords: ['soccer, , tennis'] },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      category: { name: 'Sports', keywords: ['soccer', 'tennis'] },
    });
  });

  it('keeps category CRUD and topic/rule references within the signed-in owner', async () => {
    context = await createTestContext();
    const masterCookie = await login('Admin', 'master-password-1');
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const memberCookie = await login(member.name, 'member-password-1');

    const masterCategory = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: masterCookie },
      payload: { name: 'Sports', keywords: ['football'] },
    });
    const memberCategory = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: memberCookie },
      payload: { name: 'Sports', keywords: ['Cricket', 'test match'] },
    });
    expect(masterCategory.statusCode).toBe(201);
    expect(memberCategory.statusCode).toBe(201);
    const masterId = (masterCategory.json() as { category: { id: string } }).category.id;
    const memberId = (memberCategory.json() as { category: { id: string } }).category.id;
    expect(memberCategory.json()).toMatchObject({
      category: { name: 'Sports', keywords: ['Cricket', 'test match'] },
    });

    const memberList = await context.app.inject({
      method: 'GET',
      url: '/api/keyword-categories',
      headers: { cookie: memberCookie },
    });
    const masterList = await context.app.inject({
      method: 'GET',
      url: '/api/keyword-categories',
      headers: { cookie: masterCookie },
    });
    expect(memberList.json().categories.map((category: { id: string }) => category.id)).toEqual([
      memberId,
    ]);
    expect(masterList.json().categories.map((category: { id: string }) => category.id)).toEqual([
      masterId,
    ]);

    const duplicateName = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: memberCookie },
      payload: { name: 'sports', keywords: ['basketball'] },
    });
    const shortKeyword = await context.app.inject({
      method: 'POST',
      url: '/api/keyword-categories',
      headers: { cookie: memberCookie },
      payload: { name: 'Short', keywords: ['AI'] },
    });
    expect(duplicateName.statusCode).toBe(409);
    expect(shortKeyword.statusCode).toBe(400);

    const otherOwnerUpdate = await context.app.inject({
      method: 'PATCH',
      url: `/api/keyword-categories/${memberId}`,
      headers: { cookie: masterCookie },
      payload: { name: 'Changed', keywords: ['basketball'] },
    });
    const otherOwnerDelete = await context.app.inject({
      method: 'DELETE',
      url: `/api/keyword-categories/${memberId}`,
      headers: { cookie: masterCookie },
    });
    expect(otherOwnerUpdate.statusCode).toBe(404);
    expect(otherOwnerDelete.statusCode).toBe(404);

    const topicSet = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
      payload: { name: 'Cricket', categoryKeys: [], keywordCategoryIds: [memberId] },
    });
    const rule = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie: memberCookie },
      payload: { ...ruleInput, keywordCategoryIds: [memberId] },
    });
    expect(topicSet.statusCode).toBe(201);
    expect(topicSet.json()).toMatchObject({
      topicSet: { keywordCategoryIds: [memberId] },
    });
    expect(rule.statusCode).toBe(201);
    expect(rule.json()).toMatchObject({ rule: { keywordCategoryIds: [memberId] } });

    const foreignReference = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie: memberCookie },
      payload: { ...ruleInput, keywordCategoryIds: [masterId] },
    });
    expect(foreignReference.statusCode).toBe(400);

    const inUseDelete = await context.app.inject({
      method: 'DELETE',
      url: `/api/keyword-categories/${memberId}`,
      headers: { cookie: memberCookie },
    });
    expect(inUseDelete.statusCode).toBe(409);
    expect(inUseDelete.json()).toMatchObject({
      error: 'Remove this category from all alert rules before deleting it.',
    });

    const ruleId = (rule.json() as { rule: { id: string } }).rule.id;
    const updatedRule = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${ruleId}`,
      headers: { cookie: memberCookie },
      payload: { ...ruleInput, keywordCategoryIds: [] },
    });
    expect(updatedRule.statusCode).toBe(200);
    const deleted = await context.app.inject({
      method: 'DELETE',
      url: `/api/keyword-categories/${memberId}`,
      headers: { cookie: memberCookie },
    });
    expect(deleted.statusCode).toBe(204);
    const topicSets = await context.app.inject({
      method: 'GET',
      url: '/api/topic-sets',
      headers: { cookie: memberCookie },
    });
    expect(topicSets.json().topicSets).toMatchObject([{ keywordCategoryIds: [] }]);
  });
});
