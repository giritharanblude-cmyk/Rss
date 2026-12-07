import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  dashboardActivityQuerySchema,
  dashboardNotesBodySchema,
  dashboardThemeSchema,
  newsListQuerySchema,
  updateNewsImportantBodySchema,
  uuidParamsSchema,
} from '@healthcare/shared';
import type { AuthService } from '../auth/service';
import type { DashboardNewsItem, DashboardRepository } from '../repositories/dashboard';
import type { DeliveryService } from '../delivery/service';
import { ForbiddenError, HttpError } from '../errors';
import { buildNewsWorkbook } from '../delivery/xlsx';
import { readUser } from './auth';

export type DashboardRouteOptions = {
  auth: AuthService;
  jwtSecret: string;
  dashboard: DashboardRepository;
  deliveryService: DeliveryService;
  now: () => Date;
};

function localDateStart(value: string): Date {
  return new Date(`${value}T00:00:00+05:30`);
}

function localDateAfter(value: string): Date {
  const date = localDateStart(value);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function todayStart(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const localDate = `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
  return localDateStart(localDate);
}

function toResponseItem(item: DashboardNewsItem) {
  return {
    ...item,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    fetchedAt: item.fetchedAt.toISOString(),
  };
}

export function registerDashboardRoutes(
  app: FastifyInstance,
  options: DashboardRouteOptions,
): void {
  app.get('/api/dashboard/live', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const [summary, theme] = await Promise.all([
      options.dashboard.getSummary(todayStart(options.now()), 5, user.id),
      options.dashboard.getDashboardTheme(user.id),
    ]);
    if (!theme) throw new HttpError(404, 'Your dashboard settings were not found.');
    const payload = {
      ...summary,
      latestItems: summary.latestItems.map(toResponseItem),
      lastFetchAt: summary.lastFetchAt?.toISOString() ?? null,
      theme,
    };
    const etag = `"${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}"`;
    reply.header('ETag', etag).header('Cache-Control', 'private, no-cache');
    const requestEtag = request.headers['if-none-match'];
    if (
      typeof requestEtag === 'string' &&
      requestEtag
        .split(',')
        .map((value) => value.trim())
        .includes(etag)
    ) {
      return reply.code(304).send();
    }
    return reply.send(payload);
  });

  app.get('/api/dashboard/favorites', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const items = await options.dashboard.listFavorites(user.id);
    return reply.send({ items: items.map(toResponseItem) });
  });

  app.post('/api/dashboard/favorites/:id', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const params = uuidParamsSchema.safeParse(request.params);
    if (!params.success) throw new HttpError(400, 'Check the news item and try again.');
    if (!(await options.dashboard.addFavorite(user.id, params.data.id))) {
      throw new HttpError(404, 'That news item is not available in your dashboard.');
    }
    return reply.code(201).send({ saved: true });
  });

  app.delete('/api/dashboard/favorites/:id', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const params = uuidParamsSchema.safeParse(request.params);
    if (!params.success) throw new HttpError(400, 'Check the news item and try again.');
    if (!(await options.dashboard.removeFavorite(user.id, params.data.id))) {
      throw new HttpError(404, 'That favorite was not found.');
    }
    return reply.code(204).send();
  });

  app.patch('/api/dashboard/theme', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const body = dashboardThemeSchema.safeParse(request.body);
    if (!body.success) throw new HttpError(400, 'Check the dashboard theme colors.');
    const theme = await options.dashboard.saveDashboardTheme(user.id, body.data);
    if (!theme) throw new HttpError(404, 'Your dashboard settings were not found.');
    return reply.send({ theme });
  });

  app.get('/api/dashboard/notes', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const notes = await options.dashboard.getDashboardNotes(user.id);
    if (notes === null) throw new HttpError(404, 'Your dashboard settings were not found.');
    return reply.send({ notes });
  });

  app.put('/api/dashboard/notes', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const body = dashboardNotesBodySchema.safeParse(request.body);
    if (!body.success) throw new HttpError(400, 'Check your dashboard notes and try again.');
    const notes = await options.dashboard.saveDashboardNotes(user.id, body.data.notes);
    if (notes === null) throw new HttpError(404, 'Your dashboard settings were not found.');
    return reply.send({ notes });
  });

  app.get('/api/dashboard/activity', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const query = dashboardActivityQuerySchema.safeParse(request.query);
    if (!query.success) throw new HttpError(400, 'Check the activity date and sort order.');
    const result = await options.dashboard.listActivityNews({
      ownerUserId: user.id,
      from: localDateStart(query.data.date),
      toExclusive: localDateAfter(query.data.date),
      sort: query.data.sort,
      page: query.data.page,
      pageSize: query.data.pageSize,
    });
    return reply.send({
      items: result.items.map(toResponseItem),
      date: query.data.date,
      sort: query.data.sort,
      page: query.data.page,
      pageSize: query.data.pageSize,
      total: result.total,
    });
  });

  app.get('/api/dashboard/activity.xlsx', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const query = dashboardActivityQuerySchema.safeParse(request.query);
    if (!query.success) throw new HttpError(400, 'Check the activity date and sort order.');
    const result = await options.dashboard.listActivityNews({
      ownerUserId: user.id,
      from: localDateStart(query.data.date),
      toExclusive: localDateAfter(query.data.date),
      sort: query.data.sort,
      page: 1,
      pageSize: 5000,
    });
    const rows = [
      ['Date', 'Headline', 'Category', 'Source', 'Link', 'Summary'],
      ...result.items.map((item) => [
        (item.publishedAt ?? item.fetchedAt).toISOString(),
        item.headline,
        item.category,
        item.sourceName,
        item.link,
        item.summary,
      ]),
    ];
    const workbook = buildNewsWorkbook(rows);
    return reply
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header(
        'Content-Disposition',
        `attachment; filename="news-${query.data.date}-${query.data.sort}.xlsx"`,
      )
      .send(workbook);
  });

  app.get('/api/news', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const query = newsListQuerySchema.safeParse(request.query);
    if (!query.success) throw new HttpError(400, 'Check the news filters and try again.');
    const filters = query.data;
    const result = await options.dashboard.listNews({
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.sourceId ? { sourceId: filters.sourceId } : {}),
      ...(filters.from ? { from: localDateStart(filters.from) } : {}),
      ...(filters.to ? { toExclusive: localDateAfter(filters.to) } : {}),
      ...(filters.q ? { query: filters.q } : {}),
      ownerUserId: user.role === 'master' ? undefined : user.id,
      page: filters.page,
      pageSize: filters.pageSize,
    });
    return reply.send({
      items: result.items.map(toResponseItem),
      page: filters.page,
      pageSize: filters.pageSize,
      total: result.total,
    });
  });

  app.patch('/api/news/:id/important', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    if (user.role !== 'master') throw new ForbiddenError();
    const params = uuidParamsSchema.safeParse(request.params);
    const body = updateNewsImportantBodySchema.safeParse(request.body);
    if (!params.success || !body.success) {
      throw new HttpError(400, 'Check the news item and importance value.');
    }
    if (!(await options.dashboard.setImportant(params.data.id, body.data.important))) {
      throw new HttpError(404, 'That news item was not found.');
    }
    const queued = body.data.important
      ? await options.deliveryService.sendInstantForItem(params.data.id)
      : 0;
    return reply.send({ id: params.data.id, important: body.data.important, queued });
  });
}
