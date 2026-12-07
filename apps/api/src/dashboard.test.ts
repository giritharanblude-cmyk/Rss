import { afterEach, describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { createTestContext, loginAndVerify, seedMember, type TestContext } from './test/helpers';

let context: TestContext;

afterEach(async () => context.app.close());

const sourceInput = {
  name: 'Health News',
  website: 'https://news.example.test',
  rssUrl: 'https://news.example.test/feed.xml',
  mode: 'all' as const,
  topics: [],
  region: null,
  intervalMinutes: 60 as const,
  active: true,
};

function workbookWorksheet(payload: Buffer): string {
  const fileName = Buffer.from('xl/worksheets/sheet1.xml');
  const nameOffset = payload.indexOf(fileName);
  if (nameOffset < 30) throw new Error('Workbook worksheet was not found.');
  const localHeader = nameOffset - 30;
  const compressedSize = payload.readUInt32LE(localHeader + 18);
  const extraLength = payload.readUInt16LE(localHeader + 28);
  const dataStart = nameOffset + fileName.length + extraLength;
  return inflateRawSync(payload.subarray(dataStart, dataStart + compressedSize)).toString('utf8');
}

describe('dashboard and news routes', () => {
  it('returns live metrics and serves an unchanged snapshot with 304', async () => {
    context = await createTestContext();
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      'Admin',
      'master-password-1',
    );
    const source = await context.feeds.createSource(sourceInput);
    await context.feeds.updateFetchState(source.id, {
      fetchedAt: context.clock.now(),
      status: 'ok',
    });
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'New vaccine advisory',
        summary: 'A new public health advisory.',
        category: 'Outbreaks and public health',
        publishedAt: context.clock.now(),
      },
      context.clock.now(),
    );
    await context.feeds.addNewsForTest(
      { sourceId: source.id, headline: 'Fetched today', publishedAt: null },
      context.clock.now(),
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Published tomorrow',
        publishedAt: new Date(context.clock.now().getTime() + 24 * 60 * 60_000),
      },
      context.clock.now(),
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Duplicate item',
        publishedAt: context.clock.now(),
        duplicateOf: '00000000-0000-4000-8000-000000000001',
      },
      context.clock.now(),
    );
    context.feeds.setRecipientsCountForTest(3);
    context.feeds.setConnectionStatusForTest('whatsapp', true);
    context.feeds.setConnectionStatusForTest('email', true);
    await context.feeds.addDeliveryStatusForTest(context.clock.now(), 'pending');
    await context.feeds.addDeliveryStatusForTest(
      new Date(context.clock.now().getTime() - 24 * 60 * 60_000),
      'failed',
    );
    await context.feeds.addDeliveryStatusForTest(
      new Date(context.clock.now().getTime() - 2 * 24 * 60 * 60_000),
      'delivered',
    );

    const response = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      itemsToday: 2,
      activeSources: 1,
      recipients: 3,
      deliveriesToday: 1,
      failedDeliveries: 1,
      deliveryOutcomes: { delivered: 1, failed: 1 },
      connections: { whatsapp: true, email: true },
    });
    expect(response.json().latestItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ headline: 'New vaccine advisory', sourceName: 'Health News' }),
      ]),
    );
    const dailyActivity = response.json().dailyActivity;
    expect(dailyActivity).toHaveLength(7);
    expect(dailyActivity.at(-1)).toMatchObject({ items: 2, deliveries: 1 });
    expect(dailyActivity.at(-2)).toMatchObject({ items: 0, deliveries: 1 });
    expect(dailyActivity.at(-3)).toMatchObject({ items: 0, deliveries: 1 });
    const etag = response.headers.etag;
    expect(etag).toBeTruthy();

    const unchanged = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie, 'if-none-match': etag },
    });
    expect(unchanged.statusCode).toBe(304);
  });

  it('scopes dashboard metrics to every signed-in owner while the news route stays unchanged', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const masterSource = await context.feeds.createSource(
      { ...sourceInput, name: 'Master News' },
      context.master.id,
    );
    await context.feeds.createSource(
      { ...sourceInput, name: 'Empty Master Source' },
      context.master.id,
    );
    const memberSource = await context.feeds.createSource(
      { ...sourceInput, name: 'Member News' },
      member.id,
    );
    const now = context.clock.now();
    await context.feeds.addNewsForTest(
      { sourceId: masterSource.id, headline: 'Master item', publishedAt: now },
      now,
    );
    await context.feeds.addNewsForTest(
      { sourceId: memberSource.id, headline: 'Member item', publishedAt: now },
      now,
    );
    context.feeds.setRecipientsCountForTest(2, context.master.id);
    context.feeds.setRecipientsCountForTest(1, member.id);
    await context.feeds.addDeliveryStatusForTest(now, 'failed', context.master.id);
    await context.feeds.addDeliveryStatusForTest(now, 'pending', member.id);
    const masterCookie = (
      await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')
    ).cookie;
    const memberCookie = (
      await loginAndVerify(context.app, context.email, member.name, 'member-password-1')
    ).cookie;

    const memberDashboard = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie: memberCookie },
    });
    const masterDashboard = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie: masterCookie },
    });
    const memberNews = await context.app.inject({
      method: 'GET',
      url: '/api/news',
      headers: { cookie: memberCookie },
    });
    const masterNews = await context.app.inject({
      method: 'GET',
      url: '/api/news',
      headers: { cookie: masterCookie },
    });

    expect(memberDashboard.json()).toMatchObject({
      itemsToday: 1,
      activeSources: 1,
      recipients: 1,
      deliveriesToday: 1,
      failedDeliveries: 0,
      latestItems: [{ headline: 'Member item' }],
    });
    expect(masterDashboard.json()).toMatchObject({
      itemsToday: 1,
      activeSources: 2,
      recipients: 2,
      deliveriesToday: 1,
      failedDeliveries: 1,
      topSources: [
        { sourceName: 'Master News', items: 1 },
        { sourceName: 'Empty Master Source', items: 0 },
      ],
    });
    expect(masterDashboard.json().latestItems).toMatchObject([{ headline: 'Master item' }]);
    expect(memberNews.json()).toMatchObject({
      total: 1,
      items: [{ headline: 'Member item' }],
    });
    expect(masterNews.json()).toMatchObject({ total: 2 });
  });

  it('keeps favorites private and only allows favoriting the signed-in owner’s news', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const masterSource = await context.feeds.createSource(sourceInput, context.master.id);
    const memberSource = await context.feeds.createSource(sourceInput, member.id);
    const masterItemId = '10000000-0000-4000-8000-000000000001';
    const memberItemId = '10000000-0000-4000-8000-000000000002';
    await context.feeds.addNewsForTest(
      { id: masterItemId, sourceId: masterSource.id, headline: 'Master private item' },
      context.clock.now(),
    );
    await context.feeds.addNewsForTest(
      { id: memberItemId, sourceId: memberSource.id, headline: 'Member private item' },
      context.clock.now(),
    );
    const masterCookie = (
      await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')
    ).cookie;
    const memberCookie = (
      await loginAndVerify(context.app, context.email, member.name, 'member-password-1')
    ).cookie;

    const masterSave = await context.app.inject({
      method: 'POST',
      url: `/api/dashboard/favorites/${masterItemId}`,
      headers: { cookie: masterCookie },
    });
    const crossOwnerSave = await context.app.inject({
      method: 'POST',
      url: `/api/dashboard/favorites/${memberItemId}`,
      headers: { cookie: masterCookie },
    });
    const memberSave = await context.app.inject({
      method: 'POST',
      url: `/api/dashboard/favorites/${memberItemId}`,
      headers: { cookie: memberCookie },
    });
    const masterList = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/favorites',
      headers: { cookie: masterCookie },
    });
    const memberList = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/favorites',
      headers: { cookie: memberCookie },
    });

    expect(masterSave.statusCode).toBe(201);
    expect(crossOwnerSave.statusCode).toBe(404);
    expect(memberSave.statusCode).toBe(201);
    expect(masterList.json().items.map((item: { id: string }) => item.id)).toEqual([masterItemId]);
    expect(memberList.json().items.map((item: { id: string }) => item.id)).toEqual([memberItemId]);
    expect(
      (
        await context.app.inject({
          method: 'DELETE',
          url: `/api/dashboard/favorites/${masterItemId}`,
          headers: { cookie: memberCookie },
        })
      ).statusCode,
    ).toBe(404);
    const masterRemove = await context.app.inject({
      method: 'DELETE',
      url: `/api/dashboard/favorites/${masterItemId}`,
      headers: { cookie: masterCookie },
    });
    const masterListAfterRemove = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/favorites',
      headers: { cookie: masterCookie },
    });
    expect(masterRemove.statusCode).toBe(204);
    expect(masterListAfterRemove.json().items).toEqual([]);
  });

  it('validates dashboard colors and persists them only for the signed-in user', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const masterCookie = (
      await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')
    ).cookie;
    const memberCookie = (
      await loginAndVerify(context.app, context.email, member.name, 'member-password-1')
    ).cookie;
    const theme = {
      background: '#112233',
      surface: '#223344',
      text: '#334455',
      primary: '#445566',
      accent: '#556677',
    };

    const saved = await context.app.inject({
      method: 'PATCH',
      url: '/api/dashboard/theme',
      headers: { cookie: masterCookie },
      payload: theme,
    });
    const invalid = await context.app.inject({
      method: 'PATCH',
      url: '/api/dashboard/theme',
      headers: { cookie: masterCookie },
      payload: { ...theme, primary: 'not-a-color' },
    });
    const masterLive = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie: masterCookie },
    });
    const memberLive = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/live',
      headers: { cookie: memberCookie },
    });

    expect(saved.json()).toEqual({ theme });
    expect(invalid.statusCode).toBe(400);
    expect(masterLive.json().theme).toEqual(theme);
    expect(memberLive.json().theme).toEqual({
      background: '#f7f9fb',
      surface: '#ffffff',
      text: '#1f2933',
      primary: '#2458c6',
      accent: '#2f6fed',
    });
  });

  it('saves and loads dashboard notes only for the signed-in user', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const masterCookie = (
      await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1')
    ).cookie;
    const memberCookie = (
      await loginAndVerify(context.app, context.email, member.name, 'member-password-1')
    ).cookie;

    const masterInitial = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/notes',
      headers: { cookie: masterCookie },
    });
    const masterSave = await context.app.inject({
      method: 'PUT',
      url: '/api/dashboard/notes',
      headers: { cookie: masterCookie },
      payload: { notes: 'Master-only reminder' },
    });
    const memberInitial = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/notes',
      headers: { cookie: memberCookie },
    });
    const memberSave = await context.app.inject({
      method: 'PUT',
      url: '/api/dashboard/notes',
      headers: { cookie: memberCookie },
      payload: { notes: 'Member-only reminder' },
    });
    const masterAfterMemberSave = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/notes',
      headers: { cookie: masterCookie },
    });
    const memberAfterSave = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/notes',
      headers: { cookie: memberCookie },
    });

    expect(masterInitial.json()).toEqual({ notes: '' });
    expect(masterSave.json()).toEqual({ notes: 'Master-only reminder' });
    expect(memberInitial.json()).toEqual({ notes: '' });
    expect(memberSave.json()).toEqual({ notes: 'Member-only reminder' });
    expect(masterAfterMemberSave.json()).toEqual({ notes: 'Master-only reminder' });
    expect(memberAfterSave.json()).toEqual({ notes: 'Member-only reminder' });
  });

  it('filters activity by Asia/Kolkata day boundaries and sorts by category or source', async () => {
    context = await createTestContext();
    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const zeta = await context.feeds.createSource({ ...sourceInput, name: 'Zeta' });
    const alpha = await context.feeds.createSource({ ...sourceInput, name: 'Alpha' });
    const otherOwner = await context.feeds.createSource(sourceInput, member.id);
    const items = [
      {
        id: '20000000-0000-4000-8000-000000000001',
        sourceId: zeta.id,
        headline: 'Later category Z',
        category: 'Hospitals and industry' as const,
        publishedAt: new Date('2026-11-03T10:00:00.000Z'),
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        sourceId: alpha.id,
        headline: 'Earlier category A',
        category: 'Clinical trials and research' as const,
        publishedAt: new Date('2026-11-03T08:00:00.000Z'),
      },
      {
        id: '20000000-0000-4000-8000-000000000003',
        sourceId: zeta.id,
        headline: 'Start boundary',
        category: 'Clinical trials and research' as const,
        publishedAt: new Date('2026-11-02T18:30:00.000Z'),
      },
      {
        id: '20000000-0000-4000-8000-000000000004',
        sourceId: zeta.id,
        headline: 'Before boundary',
        category: 'Uncategorized' as const,
        publishedAt: new Date('2026-11-02T18:29:59.999Z'),
      },
      {
        id: '20000000-0000-4000-8000-000000000005',
        sourceId: zeta.id,
        headline: 'End boundary',
        category: 'Uncategorized' as const,
        publishedAt: new Date('2026-11-03T18:30:00.000Z'),
      },
      {
        id: '20000000-0000-4000-8000-000000000006',
        sourceId: otherOwner.id,
        headline: 'Other owner item',
        category: 'Uncategorized' as const,
        publishedAt: new Date('2026-11-03T09:00:00.000Z'),
      },
    ];
    for (const item of items) {
      await context.feeds.addNewsForTest(item, item.publishedAt);
    }
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      'Admin',
      'master-password-1',
    );
    const categorySorted = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/activity?date=2026-11-03&sort=category',
      headers: { cookie },
    });
    const sourceSorted = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/activity?date=2026-11-03&sort=source',
      headers: { cookie },
    });
    const dateSorted = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/activity?date=2026-11-03&sort=date',
      headers: { cookie },
    });

    expect(categorySorted.json().items.map((item: { headline: string }) => item.headline)).toEqual([
      'Earlier category A',
      'Start boundary',
      'Later category Z',
    ]);
    expect(
      sourceSorted.json().items.map((item: { sourceName: string }) => item.sourceName),
    ).toEqual(['Alpha', 'Zeta', 'Zeta']);
    expect(dateSorted.json().items.map((item: { headline: string }) => item.headline)).toEqual([
      'Later category Z',
      'Earlier category A',
      'Start boundary',
    ]);
    expect(categorySorted.json().total).toBe(3);
  });

  it('exports the selected sorted activity and caps workbooks at 5,000 news rows', async () => {
    context = await createTestContext();
    const source = await context.feeds.createSource(sourceInput);
    await context.feeds.addNewsForTest(
      {
        id: '30000000-0000-4000-8000-000000000001',
        sourceId: source.id,
        headline: 'Category B item',
        category: 'Hospitals and industry',
        publishedAt: context.clock.now(),
      },
      context.clock.now(),
    );
    await context.feeds.addNewsForTest(
      {
        id: '30000000-0000-4000-8000-000000000002',
        sourceId: source.id,
        headline: 'Category A item',
        category: 'Clinical trials and research',
        publishedAt: context.clock.now(),
      },
      context.clock.now(),
    );
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      'Admin',
      'master-password-1',
    );
    const sortedExport = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/activity.xlsx?date=2026-11-03&sort=category',
      headers: { cookie },
    });
    const sortedXml = workbookWorksheet(Buffer.from(sortedExport.rawPayload));
    expect(sortedExport.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(sortedXml).toContain('Category A item');
    expect(sortedXml).toContain('Category B item');
    expect(sortedXml.indexOf('Category A item')).toBeLessThan(sortedXml.indexOf('Category B item'));

    for (let index = 0; index < 5001; index += 1) {
      await context.feeds.addNewsForTest(
        {
          sourceId: source.id,
          headline: `Capped item ${index}`,
          publishedAt: context.clock.now(),
        },
        context.clock.now(),
      );
    }
    const cappedExport = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard/activity.xlsx?date=2026-11-03&sort=date',
      headers: { cookie },
    });
    const cappedXml = workbookWorksheet(Buffer.from(cappedExport.rawPayload));
    expect(cappedXml.match(/<row r=/g)).toHaveLength(5001);
  });

  it('allows masters to mark items important while members can only read news', async () => {
    context = await createTestContext();
    const { cookie } = await loginAndVerify(
      context.app,
      context.email,
      'Admin',
      'master-password-1',
    );
    const source = await context.feeds.createSource(sourceInput);
    const publishedAt = context.clock.now();
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Vaccine advisory for hospitals',
        summary: 'New vaccine information for clinicians.',
        category: 'Outbreaks and public health',
        publishedAt,
      },
      publishedAt,
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Funding announcement',
        summary: 'Hospital funding news.',
        category: 'Hospitals and industry',
        publishedAt,
        duplicateOf: '00000000-0000-4000-8000-000000000001',
      },
      publishedAt,
    );
    await context.feeds.addNewsForTest(
      {
        sourceId: source.id,
        headline: 'Funding announcement',
        summary: 'Hospital funding news.',
        category: 'Hospitals and industry',
        publishedAt: new Date(publishedAt.getTime() - 60 * 60_000),
      },
      new Date(publishedAt.getTime() - 60 * 60_000),
    );
    await context.feeds.addNewsForTest(
      {
        id: '00000000-0000-4000-8000-000000000004',
        sourceId: source.id,
        headline: 'Earlier health research update',
        summary: 'A prior-day update.',
        category: 'Clinical trials and research',
        publishedAt: new Date('2026-11-02T18:00:00.000Z'),
      },
      new Date('2026-11-02T18:00:00.000Z'),
    );

    const result = await context.app.inject({
      method: 'GET',
      url: `/api/news?category=${encodeURIComponent('Outbreaks and public health')}&sourceId=${source.id}&q=vaccine&from=2026-11-03&to=2026-11-03&page=1&pageSize=1`,
      headers: { cookie },
    });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({
      total: 1,
      items: [{ headline: 'Vaccine advisory for hospitals', important: false }],
    });
    const item = (result.json() as { items: { id: string }[] }).items[0];
    if (!item) throw new Error('Expected a filtered news item.');

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/news/${item.id}/important`,
      headers: { cookie },
      payload: { important: true },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ id: item.id, important: true });

    const member = await seedMember(context.users, {
      name: 'Mina',
      email: 'mina@example.test',
      password: 'member-password-1',
    });
    const { cookie: memberCookie } = await loginAndVerify(
      context.app,
      context.email,
      member.name,
      'member-password-1',
    );
    const memberRead = await context.app.inject({
      method: 'GET',
      url: `/api/news?sourceId=${source.id}`,
      headers: { cookie: memberCookie },
    });
    const memberUpdate = await context.app.inject({
      method: 'PATCH',
      url: `/api/news/${item.id}/important`,
      headers: { cookie: memberCookie },
      payload: { important: false },
    });
    expect(memberRead.statusCode).toBe(200);
    expect(memberUpdate.statusCode).toBe(403);

    const filteredAgain = await context.app.inject({
      method: 'GET',
      url: `/api/news?sourceId=${source.id}`,
      headers: { cookie },
    });
    const allNews = filteredAgain.json() as {
      items: { id: string; important: boolean }[];
      total: number;
    };
    expect(allNews.total).toBe(3);
    expect(allNews.items[0]).toMatchObject({ id: item.id, important: true });
    const secondPage = await context.app.inject({
      method: 'GET',
      url: `/api/news?sourceId=${source.id}&page=2&pageSize=1`,
      headers: { cookie },
    });
    expect(secondPage.json()).toMatchObject({
      page: 2,
      total: 3,
      items: [{ headline: 'Funding announcement' }],
    });
  });

  it('rejects invalid date ranges and unauthenticated access', async () => {
    context = await createTestContext();
    const anonymous = await context.app.inject({ method: 'GET', url: '/api/news' });
    const invalid = await context.app.inject({
      method: 'GET',
      url: '/api/news?from=2026-11-05&to=2026-11-04',
      headers: {
        cookie: (await loginAndVerify(context.app, context.email, 'Admin', 'master-password-1'))
          .cookie,
      },
    });
    expect(anonymous.statusCode).toBe(401);
    expect(invalid.statusCode).toBe(400);
  });
});
