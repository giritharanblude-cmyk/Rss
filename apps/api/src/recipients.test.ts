import { afterEach, describe, expect, it } from 'vitest';
import type { AlertRuleInput, RecipientInput } from '@healthcare/shared';
import { createTestContext, loginAndVerify, seedMember, type TestContext } from './test/helpers';

let context: TestContext;

afterEach(async () => context.app.close());

const recipientInput: RecipientInput = {
  name: 'Asha',
  whatsappE164: '+919876543210',
  email: 'asha@example.test',
  topics: ['Outbreaks and public health'],
  channel: 'both',
};

const digestRule: AlertRuleInput = {
  kind: 'digest',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  timeLocal: '08:00',
  timezone: 'Asia/Kolkata',
  topics: ['Outbreaks and public health'],
  channels: ['email'],
  active: true,
  sendNoNews: true,
};

async function masterCookie() {
  return (await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')).cookie;
}

describe('recipient management and public preferences', () => {
  it('validates contact details, keeps new recipients pending, and requires a consent note', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const invalid = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: {
        ...recipientInput,
        whatsappE164: '9876',
        email: 'not-an-email',
      },
    });
    expect(invalid.statusCode).toBe(400);

    const created = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: recipientInput,
    });
    expect(created.statusCode).toBe(201);
    const createdRecipient = (created.json() as { recipient: { id: string } }).recipient;
    const unsubscribeToken = (await context.recipients.findRecipient(createdRecipient.id))
      ?.unsubscribeToken;
    if (!unsubscribeToken) throw new Error('Expected generated recipient token.');
    expect(created.body).not.toContain(unsubscribeToken);
    expect(created.json()).toMatchObject({
      recipient: {
        name: 'Asha',
        consentStatus: 'pending',
        whatsappE164: '+91********10',
        email: 'as***@example.test',
        hasWhatsapp: true,
        hasEmail: true,
      },
    });
    expect(created.body).not.toContain('unsubscribeToken');
    const id = (created.json() as { recipient: { id: string } }).recipient.id;

    const missingNote = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${id}/consent`,
      headers: { cookie },
      payload: { status: 'granted' },
    });
    expect(missingNote.statusCode).toBe(400);

    const confirmed = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${id}/consent`,
      headers: { cookie },
      payload: { status: 'granted', note: 'Agreed on call, 4 Nov' },
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json()).toMatchObject({
      recipient: {
        consentStatus: 'granted',
        consentNote: 'Agreed on call, 4 Nov',
        consentAt: context.clock.now().toISOString(),
      },
    });
    expect(confirmed.body).not.toContain(unsubscribeToken);

    const list = await context.app.inject({
      method: 'GET',
      url: '/api/recipients',
      headers: { cookie },
    });
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(unsubscribeToken);
    expect(list.json()).toMatchObject({
      recipients: [{ email: 'as***@example.test', whatsappE164: '+91********10' }],
    });
  });

  it('never returns recipient contacts or unsubscribe tokens from recipient routes', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: recipientInput,
    });
    expect(create.statusCode).toBe(201);
    const created = (create.json() as { recipient: { id: string } }).recipient;
    const stored = await context.recipients.findRecipient(created.id);
    if (!stored) throw new Error('Expected the recipient to be stored.');

    await context.recipients.setConsent(
      created.id,
      'granted',
      context.clock.now(),
      'Consent noted',
    );
    const responses = [
      create,
      await context.app.inject({
        method: 'GET',
        url: '/api/recipients',
        headers: { cookie },
      }),
      await context.app.inject({
        method: 'PATCH',
        url: `/api/recipients/${created.id}`,
        headers: { cookie },
        payload: recipientInput,
      }),
      await context.app.inject({
        method: 'PATCH',
        url: `/api/recipients/${created.id}/consent`,
        headers: { cookie },
        payload: { status: 'granted', note: 'Consent confirmed' },
      }),
      await context.app.inject({
        method: 'GET',
        url: `/api/public/preferences/${stored.unsubscribeToken}`,
      }),
      await context.app.inject({
        method: 'PATCH',
        url: `/api/public/preferences/${stored.unsubscribeToken}`,
        payload: { topics: ['Drugs and approvals'] },
      }),
      await context.app.inject({
        method: 'POST',
        url: `/api/public/unsubscribe/${stored.unsubscribeToken}`,
      }),
    ];

    for (const response of responses) {
      expect(response.statusCode).toBeLessThan(400);
      expect(response.body).not.toContain(stored.email!);
      expect(response.body).not.toContain(stored.whatsappE164!);
      expect(response.body).not.toContain(stored.unsubscribeToken);
    }

    expect(create.json()).toMatchObject({
      recipient: {
        email: 'as***@example.test',
        whatsappE164: '+91********10',
        hasEmail: true,
        hasWhatsapp: true,
      },
    });
  });

  it('supports public topic management and immediately revokes on unsubscribe', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const created = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: recipientInput,
    });
    const recipient = (created.json() as { recipient: { id: string } }).recipient;
    await context.recipients.setConsent(
      recipient.id,
      'granted',
      context.clock.now(),
      'Consent noted',
    );
    const token = (await context.recipients.findRecipient(recipient.id))?.unsubscribeToken;
    if (!token) throw new Error('Expected generated recipient token.');

    const preferences = await context.app.inject({
      method: 'GET',
      url: `/api/public/preferences/${token}`,
    });
    expect(preferences.statusCode).toBe(200);
    expect(preferences.body).not.toContain(token);
    expect(preferences.json()).not.toHaveProperty('email');
    expect(preferences.json()).not.toHaveProperty('whatsappE164');
    const updatedTopics = await context.app.inject({
      method: 'PATCH',
      url: `/api/public/preferences/${token}`,
      payload: { topics: ['Drugs and approvals'] },
    });
    expect(updatedTopics.body).not.toContain(token);
    expect(updatedTopics.json()).toMatchObject({ topics: ['Drugs and approvals'] });

    const unsubscribed = await context.app.inject({
      method: 'POST',
      url: `/api/public/unsubscribe/${token}`,
    });
    expect(unsubscribed.statusCode).toBe(200);
    expect(unsubscribed.body).not.toContain(token);
    expect((await context.recipients.findRecipient(recipient.id))?.consentStatus).toBe('revoked');
    expect(
      (
        await context.app.inject({
          method: 'POST',
          url: `/api/public/unsubscribe/${'0'.repeat(64)}`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('allows both members and the master to save topic sets with no categories', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const masterSession = await masterCookie();
    const memberSession = (
      await loginAndVerify(context.app, context.email, member.name, 'member-password-1')
    ).cookie;

    const masterCreated = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: masterSession },
      payload: { name: 'Master empty set', categoryKeys: [] },
    });
    const memberCreated = await context.app.inject({
      method: 'POST',
      url: '/api/topic-sets',
      headers: { cookie: memberSession },
      payload: { name: 'Member empty set', categoryKeys: [] },
    });

    expect(masterCreated.statusCode).toBe(201);
    expect(masterCreated.json()).toMatchObject({
      topicSet: { name: 'Master empty set', categoryKeys: [] },
    });
    expect(memberCreated.statusCode).toBe(201);
    expect(memberCreated.json()).toMatchObject({
      topicSet: { name: 'Member empty set', categoryKeys: [] },
    });
  });

  it('lets members manage only their own recipients and alert rules', async () => {
    context = await createTestContext();
    const masterRecipient = await context.recipients.createRecipient(
      recipientInput,
      'b'.repeat(64),
      context.master.id,
    );
    const masterRule = await context.recipients.createAlertRule(digestRule, context.master.id);
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      member.name,
      'member-password-1',
    );
    const empty = await context.app.inject({
      method: 'GET',
      url: '/api/recipients',
      headers: { cookie },
    });
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: recipientInput,
    });
    const memberRecipient = (create.json() as { recipient: { id: string } }).recipient;
    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${memberRecipient.id}`,
      headers: { cookie },
      payload: recipientInput,
    });
    const updateOtherOwner = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${masterRecipient.id}`,
      headers: { cookie },
      payload: recipientInput,
    });
    const memberList = await context.app.inject({
      method: 'GET',
      url: '/api/recipients',
      headers: { cookie },
    });
    const consentOtherOwner = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${masterRecipient.id}/consent`,
      headers: { cookie },
      payload: { status: 'granted', note: 'Should not be allowed' },
    });
    const deleteOtherOwner = await context.app.inject({
      method: 'DELETE',
      url: `/api/recipients/${masterRecipient.id}`,
      headers: { cookie },
    });
    const consent = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${memberRecipient.id}/consent`,
      headers: { cookie },
      payload: { status: 'granted', note: 'Member consent' },
    });
    const createRule = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: digestRule,
    });
    const rules = await context.app.inject({
      method: 'GET',
      url: '/api/alert-rules',
      headers: { cookie },
    });
    const memberRule = (createRule.json() as { rule: { id: string } }).rule;
    const updateOtherRule = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${masterRule.id}`,
      headers: { cookie },
      payload: digestRule,
    });
    const deleteOtherRule = await context.app.inject({
      method: 'DELETE',
      url: `/api/alert-rules/${masterRule.id}`,
      headers: { cookie },
    });
    const memberDelivery = await context.deliveries.enqueue(
      {
        ownerUserId: member.id,
        recipientId: memberRecipient.id,
        channel: 'email',
        kind: 'manual',
        subjectOrRef: 'member-owner',
        newsItemIds: [],
      },
      context.clock.now(),
    );
    const masterDelivery = await context.deliveries.enqueue(
      {
        ownerUserId: masterRecipient.ownerUserId,
        recipientId: masterRecipient.id,
        channel: 'email',
        kind: 'manual',
        subjectOrRef: 'master-owner',
        newsItemIds: [],
      },
      context.clock.now(),
    );
    const memberDeliveries = await context.app.inject({
      method: 'GET',
      url: '/api/deliveries',
      headers: { cookie },
    });
    const masterCookie = (
      await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')
    ).cookie;
    const masterList = await context.app.inject({
      method: 'GET',
      url: '/api/recipients',
      headers: { cookie: masterCookie },
    });
    const masterRules = await context.app.inject({
      method: 'GET',
      url: '/api/alert-rules',
      headers: { cookie: masterCookie },
    });
    const masterDeliveries = await context.app.inject({
      method: 'GET',
      url: '/api/deliveries',
      headers: { cookie: masterCookie },
    });
    const masterConsent = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${memberRecipient.id}/consent`,
      headers: { cookie: masterCookie },
      payload: { status: 'granted', note: 'Master confirmed' },
    });
    const masterRecipientUpdate = await context.app.inject({
      method: 'PATCH',
      url: `/api/recipients/${memberRecipient.id}`,
      headers: { cookie: masterCookie },
      payload: recipientInput,
    });
    const masterRecipientDelete = await context.app.inject({
      method: 'DELETE',
      url: `/api/recipients/${memberRecipient.id}`,
      headers: { cookie: masterCookie },
    });
    const masterRuleUpdate = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${memberRule.id}`,
      headers: { cookie: masterCookie },
      payload: digestRule,
    });
    const masterRuleDelete = await context.app.inject({
      method: 'DELETE',
      url: `/api/alert-rules/${memberRule.id}`,
      headers: { cookie: masterCookie },
    });
    expect(empty.json()).toMatchObject({ recipients: [], total: 0 });
    expect(create.statusCode).toBe(201);
    expect(await context.recipients.findRecipient(memberRecipient.id)).toMatchObject({
      ownerUserId: member.id,
    });
    expect(memberDelivery.ownerUserId).toBe(member.id);
    expect(memberDeliveries.json()).toMatchObject({
      total: 1,
      items: [{ id: memberDelivery.id }],
    });
    expect(masterDelivery.ownerUserId).toBe(context.master.id);
    expect(await context.recipients.listAlertRules(member.id)).toMatchObject([
      { id: memberRule.id, ownerUserId: member.id },
    ]);
    expect(update.statusCode).toBe(200);
    expect(updateOtherOwner.statusCode).toBe(404);
    expect(memberList.json()).toMatchObject({
      recipients: [{ id: memberRecipient.id }],
      total: 1,
    });
    expect(consentOtherOwner.statusCode).toBe(404);
    expect(deleteOtherOwner.statusCode).toBe(404);
    expect(consent.statusCode).toBe(200);
    expect(createRule.statusCode).toBe(201);
    expect(rules.json()).toMatchObject({ rules: [{ id: memberRule.id }], total: 1 });
    expect(masterList.json()).toMatchObject({
      recipients: [{ id: masterRecipient.id }],
      total: 1,
    });
    expect(updateOtherRule.statusCode).toBe(404);
    expect(deleteOtherRule.statusCode).toBe(404);
    expect(masterRules.json()).toMatchObject({
      rules: [{ id: masterRule.id }],
      total: 1,
    });
    expect(masterDeliveries.json().total).toBe(1);
    expect(masterDeliveries.json().items.map((delivery: { id: string }) => delivery.id)).toEqual([
      masterDelivery.id,
    ]);
    expect(masterConsent.statusCode).toBe(404);
    expect(masterRecipientUpdate.statusCode).toBe(404);
    expect(masterRecipientDelete.statusCode).toBe(404);
    expect(masterRuleUpdate.statusCode).toBe(404);
    expect(masterRuleDelete.statusCode).toBe(404);
    expect(await context.recipients.listAlertRules(context.master.id)).toMatchObject([
      { id: masterRule.id },
    ]);
  });
});

describe('alerts and schedule', () => {
  it('previews rule-matched content for consented recipients and keeps instant topics filtering', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const recipientIds: string[] = [];
    for (const [name, status, topics] of [
      ['Asha', 'granted', ['Outbreaks and public health']],
      ['Pending', 'pending', ['Outbreaks and public health']],
      ['Revoked', 'revoked', ['Outbreaks and public health']],
      ['Other topic', 'granted', ['Hospitals and industry']],
    ] as const) {
      const input = {
        ...recipientInput,
        name,
        topics: [...topics],
        channel: 'email' as const,
        whatsappE164: null,
      };
      const created = await context.recipients.createRecipient(
        input,
        `${name.toLowerCase()}-token`,
      );
      recipientIds.push(created.id);
      await context.recipients.setConsent(
        created.id,
        status,
        context.clock.now(),
        status === 'granted' ? 'Consent recorded' : null,
      );
    }

    const source = await context.feeds.createSource({
      name: 'Health News',
      website: 'https://news.example.test',
      rssUrl: 'https://news.example.test/feed.xml',
      mode: 'all',
      topics: [],
      region: null,
      intervalMinutes: 60,
      active: true,
    });
    const now = context.clock.now();
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Vaccine advisory',
        summary: 'Latest public health update',
        category: 'Outbreaks and public health',
        publishedAt: now,
        important: true,
      },
      now,
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Hospital funding update',
        summary: 'A new hospital investment',
        category: 'Hospitals and industry',
        publishedAt: now,
      },
      now,
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Older vaccine advisory',
        summary: 'Already delivered',
        category: 'Outbreaks and public health',
        publishedAt: new Date(now.getTime() - 60 * 60_000),
      },
      new Date(now.getTime() - 60 * 60_000),
    );
    context.recipients.setLastDigestForTest(
      recipientIds[0]!,
      new Date(now.getTime() - 30 * 60_000),
    );
    const rule = await context.recipients.createAlertRule(digestRule);

    const preview = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: { kind: 'digest', ruleId: rule.id, limit: 1 },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({
      recipientCount: 2,
      itemCount: 2,
      groups: [
        {
          recipientName: 'Asha',
          channels: ['email'],
          itemsByCategory: [
            {
              category: 'Outbreaks and public health',
              items: [{ headline: 'Vaccine advisory' }],
            },
          ],
        },
        {
          recipientName: 'Other topic',
          channels: ['email'],
          itemsByCategory: [
            {
              category: 'Outbreaks and public health',
              items: [{ headline: 'Vaccine advisory' }],
            },
          ],
        },
      ],
    });

    const allCategoriesRule = await context.recipients.createAlertRule({
      ...digestRule,
      topics: [],
    });
    const allCategoriesPreview = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: { kind: 'digest', ruleId: allCategoriesRule.id, limit: 10 },
    });
    expect(allCategoriesPreview.statusCode).toBe(200);
    const allCategoriesResult = allCategoriesPreview.json() as {
      recipientCount: number;
      itemCount: number;
      groups: {
        recipientName: string;
        itemsByCategory: { category: string; items: { headline: string }[] }[];
      }[];
    };
    expect(allCategoriesResult.recipientCount).toBe(2);
    expect(allCategoriesResult.itemCount).toBe(5);
    expect(
      allCategoriesResult.groups.map((group) => ({
        recipientName: group.recipientName,
        categories: group.itemsByCategory.map((category) => ({
          category: category.category,
          headlines: category.items.map((item) => item.headline),
        })),
      })),
    ).toEqual([
      {
        recipientName: 'Asha',
        categories: [
          {
            category: 'Outbreaks and public health',
            headlines: ['Vaccine advisory'],
          },
          {
            category: 'Hospitals and industry',
            headlines: ['Hospital funding update'],
          },
        ],
      },
      {
        recipientName: 'Other topic',
        categories: [
          {
            category: 'Outbreaks and public health',
            headlines: ['Vaccine advisory', 'Older vaccine advisory'],
          },
          {
            category: 'Hospitals and industry',
            headlines: ['Hospital funding update'],
          },
        ],
      },
    ]);

    const instantRule = {
      ...digestRule,
      kind: 'instant' as const,
      topics: [],
    };
    const instant = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: { kind: 'instant', rule: instantRule, limit: 10 },
    });
    expect(instant.json()).toMatchObject({
      recipientCount: 1,
      itemCount: 1,
      groups: [
        { recipientName: 'Asha', itemsByCategory: [{ items: [{ headline: 'Vaccine advisory' }] }] },
      ],
    });
    const disabled = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: { kind: 'instant', rule: { ...instantRule, active: false }, limit: 10 },
    });
    expect(disabled.json()).toMatchObject({ recipientCount: 0, itemCount: 0, groups: [] });
  });

  it('uses all owner sources by default and only selected sources when configured', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const recipient = await context.recipients.createRecipient(
      { ...recipientInput, channel: 'email', whatsappE164: null },
      'source-selection-recipient',
      context.master.id,
    );
    await context.recipients.setConsent(
      recipient.id,
      'granted',
      context.clock.now(),
      'Consent recorded',
      context.master.id,
    );
    const sourceInput = {
      website: 'https://news.example.test',
      mode: 'all' as const,
      topics: [],
      region: null,
      intervalMinutes: 60 as const,
      active: true,
    };
    const firstSource = await context.feeds.createSource(
      { ...sourceInput, name: 'First source', rssUrl: 'https://news.example.test/first.xml' },
      context.master.id,
    );
    const secondSource = await context.feeds.createSource(
      { ...sourceInput, name: 'Second source', rssUrl: 'https://news.example.test/second.xml' },
      context.master.id,
    );
    const memberSource = await context.feeds.createSource(
      { ...sourceInput, name: 'Member source', rssUrl: 'https://news.example.test/member.xml' },
      member.id,
    );
    for (const [sourceId, headline] of [
      [firstSource.id, 'First owner item'],
      [secondSource.id, 'Second owner item'],
      [memberSource.id, 'Member-only item'],
    ] as const) {
      await context.feeds.addNewsForTest(
        {
          sourceId,
          headline,
          summary: 'Public health news',
          category: 'Outbreaks and public health',
          publishedAt: context.clock.now(),
        },
        context.clock.now(),
      );
    }

    const allSourcesRule = await context.recipients.createAlertRule(digestRule, context.master.id);
    const selectedSourceRule = await context.recipients.createAlertRule(
      { ...digestRule, sourceIds: [secondSource.id] },
      context.master.id,
    );
    async function previewRule(ruleId: string) {
      return context.app.inject({
        method: 'POST',
        url: '/api/alert-rules/preview',
        headers: { cookie },
        payload: { kind: 'digest', ruleId, limit: 10 },
      });
    }
    function headlines(response: { json(): unknown }): string[] {
      const body = response.json() as {
        groups: { itemsByCategory: { items: { headline: string }[] }[] }[];
      };
      return body.groups.flatMap((group) =>
        group.itemsByCategory.flatMap((category) => category.items.map((item) => item.headline)),
      );
    }

    const allSourcesPreview = await previewRule(allSourcesRule.id);
    const selectedSourcePreview = await previewRule(selectedSourceRule.id);
    expect(allSourcesPreview.statusCode).toBe(200);
    expect(headlines(allSourcesPreview)).toEqual(['First owner item', 'Second owner item']);
    expect(selectedSourcePreview.statusCode).toBe(200);
    expect(headlines(selectedSourcePreview)).toEqual(['Second owner item']);
  });

  it('rejects foreign source IDs on rule creation and inline preview', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const foreignSource = await context.feeds.createSource(
      {
        name: 'Member source',
        website: 'https://member.example.test',
        rssUrl: 'https://member.example.test/feed.xml',
        mode: 'all',
        topics: [],
        region: null,
        intervalMinutes: 60,
        active: true,
      },
      member.id,
    );
    const created = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: { ...digestRule, sourceIds: [foreignSource.id] },
    });
    const ownRule = await context.recipients.createAlertRule(digestRule, context.master.id);
    const updated = await context.app.inject({
      method: 'PATCH',
      url: `/api/alert-rules/${ownRule.id}`,
      headers: { cookie },
      payload: { ...digestRule, sourceIds: [foreignSource.id] },
    });
    const preview = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: {
        kind: 'digest',
        rule: { ...digestRule, sourceIds: [foreignSource.id] },
        limit: 10,
      },
    });
    expect(created.statusCode).toBe(400);
    expect(created.json()).toEqual({ error: 'Choose sources that belong to your account.' });
    expect(updated.statusCode).toBe(400);
    expect(updated.json()).toEqual({ error: 'Choose sources that belong to your account.' });
    expect(preview.statusCode).toBe(400);
    expect(preview.json()).toEqual({ error: 'Choose sources that belong to your account.' });
  });

  it('defaults no-news notices on and supports saving an active instant alert', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const { sendNoNews: _sendNoNews, ...legacyRuleInput } = digestRule;
    const invalid = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: { ...digestRule, timezone: 'Mars/Olympus' },
    });
    const created = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: { ...legacyRuleInput, kind: 'instant', timeLocal: '00:00' },
    });
    const defaultedDigest = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: legacyRuleInput,
    });
    expect(invalid.statusCode).toBe(400);
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      rule: { kind: 'instant', timeLocal: '00:00', active: true, sendNoNews: true },
    });
    expect(defaultedDigest.json()).toMatchObject({
      rule: { kind: 'digest', sendNoNews: true },
    });
  });

  it('previews recipients using only the signed-in owner’s alert rules', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      member.name,
      'member-password-1',
    );

    await context.recipients.createAlertRule(
      { ...digestRule, topics: ['Outbreaks and public health'] },
      context.master.id,
    );
    await context.recipients.createAlertRule(
      { ...digestRule, topics: ['Hospitals and industry'] },
      member.id,
    );
    const memberRecipient = await context.recipients.createRecipient(
      { ...recipientInput, topics: ['Hospitals and industry'] },
      'f'.repeat(64),
      member.id,
    );
    await context.recipients.setConsent(
      memberRecipient.id,
      'granted',
      context.clock.now(),
      'Consent recorded',
    );
    const source = await context.feeds.createSource(
      {
        name: 'Member News',
        website: 'https://member.example.test',
        rssUrl: 'https://member.example.test/feed.xml',
        mode: 'all',
        topics: [],
        region: null,
        intervalMinutes: 60,
        active: true,
      },
      member.id,
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Member hospital update',
        summary: 'A member-owned news item',
        category: 'Hospitals and industry',
        publishedAt: context.clock.now(),
      },
      context.clock.now(),
    );

    const preview = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules/preview',
      headers: { cookie },
      payload: { kind: 'digest', limit: 10 },
    });

    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({
      recipientCount: 1,
      groups: [{ recipientName: 'Asha' }],
    });
  });

  it('rejects topics outside the fixed category list', async () => {
    context = await createTestContext();
    const cookie = await masterCookie();
    const recipient = await context.recipients.createRecipient(
      recipientInput,
      'e'.repeat(64),
      context.master.id,
    );

    const createRecipient = await context.app.inject({
      method: 'POST',
      url: '/api/recipients',
      headers: { cookie },
      payload: { ...recipientInput, topics: ['not a supported category'] },
    });
    const createRule = await context.app.inject({
      method: 'POST',
      url: '/api/alert-rules',
      headers: { cookie },
      payload: { ...digestRule, topics: ['not a supported category'] },
    });
    const updatePreferences = await context.app.inject({
      method: 'PATCH',
      url: `/api/public/preferences/${recipient.unsubscribeToken}`,
      payload: { topics: ['not a supported category'] },
    });

    expect(createRecipient.statusCode).toBe(400);
    expect(createRule.statusCode).toBe(400);
    expect(updatePreferences.statusCode).toBe(400);
  });
});
