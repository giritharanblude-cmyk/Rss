import type { FastifyInstance } from 'fastify';
import {
  feedDiscoveryInputSchema,
  feedTestInputSchema,
  listPaginationQuerySchema,
  sourceInputSchema,
  sourceSchema,
  sourceUpdateSchema,
  uuidParamsSchema,
} from '@healthcare/shared';
import type { AuthService } from '../auth/service';
import type { FeedTestQueue } from '../rss/background';
import { FeedDiscoveryError, type FeedService } from '../rss/service';
import { SafeFetchError, validateSafeUrl } from '../rss/safe-fetch';
import {
  SourceReferencedError,
  type SourceRepository,
  type SourceRecord,
} from '../repositories/feeds';
import type { AlertRuleRepository } from '../repositories/recipients';
import { ForbiddenError, HttpError } from '../errors';
import { parseBody, readUser } from './auth';
import { paginate } from './pagination';

const unsafeSourceUrlMessage = 'This feed address is not allowed.';

export type SourceRouteOptions = {
  auth: AuthService;
  jwtSecret: string;
  sources: SourceRepository;
  rules: AlertRuleRepository;
  tests: FeedTestQueue;
  discovery: FeedService;
};

function toSourceResponse(source: SourceRecord) {
  return sourceSchema.parse({
    ...source,
    lastFetchedAt: source.lastFetchedAt?.toISOString() ?? null,
    createdAt: source.createdAt.toISOString(),
  });
}

async function validateSourceUrls(urls: { website?: string; rssUrl?: string }): Promise<void> {
  for (const url of [urls.website, urls.rssUrl]) {
    if (url === undefined) continue;
    try {
      await validateSafeUrl(url);
    } catch (error) {
      if (error instanceof SafeFetchError) {
        throw new HttpError(400, unsafeSourceUrlMessage);
      }
      throw error;
    }
  }
}

async function requireMaster(
  request: Parameters<typeof readUser>[0],
  options: SourceRouteOptions,
): Promise<void> {
  const user = await readUser(request, options.auth, options.jwtSecret);
  if (user.role !== 'master') throw new ForbiddenError();
}

export function registerSourceRoutes(app: FastifyInstance, options: SourceRouteOptions): void {
  app.get('/api/sources', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const query = listPaginationQuerySchema.safeParse(request.query);
    if (!query.success) throw new HttpError(400, 'Check the source page and page size.');
    const sources = await options.sources.listSources(user.id);
    const page = paginate(sources, query.data.page, query.data.pageSize);
    return reply.send({
      sources: page.items.map(toSourceResponse),
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
    });
  });

  app.post('/api/sources', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const body = parseBody(sourceInputSchema, request.body);
    await validateSourceUrls(body);
    const source = await options.sources.createSource(body, user.id);
    return reply.code(201).send({ source: toSourceResponse(source) });
  });

  app.patch('/api/sources/:id', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const params = uuidParamsSchema.safeParse(request.params);
    if (!params.success) throw new HttpError(400, 'Check the source id and try again.');
    const updates = parseBody(sourceUpdateSchema, request.body);
    await validateSourceUrls(updates);
    const source = await options.sources.updateSource(params.data.id, updates, user.id);
    if (!source) throw new HttpError(404, 'That source was not found.');
    return reply.send({ source: toSourceResponse(source) });
  });

  app.delete('/api/sources/:id', async (request, reply) => {
    const user = await readUser(request, options.auth, options.jwtSecret);
    const params = uuidParamsSchema.safeParse(request.params);
    if (!params.success) throw new HttpError(400, 'Check the source id and try again.');
    if (await options.rules.isSourceReferenced(params.data.id, user.id)) {
      throw new HttpError(409, 'Remove this source from all alert rules before deleting it.');
    }
    try {
      if (!(await options.sources.deleteSource(params.data.id, user.id))) {
        throw new HttpError(404, 'That source was not found.');
      }
    } catch (error) {
      if (error instanceof SourceReferencedError) {
        throw new HttpError(409, 'Remove this source from all alert rules before deleting it.');
      }
      throw error;
    }
    return reply.code(204).send();
  });

  app.post('/api/sources/discover', async (request, reply) => {
    await readUser(request, options.auth, options.jwtSecret);
    const body = parseBody(feedDiscoveryInputSchema, request.body);
    try {
      const result = await options.discovery.discoverFeeds(body.siteUrl);
      return reply.send({
        ...result,
        feedUrls: result.feeds.map((feed) => feed.url),
      });
    } catch (error) {
      if (error instanceof SafeFetchError) {
        throw new HttpError(400, 'This website address is not allowed.');
      }
      if (error instanceof FeedDiscoveryError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
  });

  app.post('/api/sources/test', async (request, reply) => {
    await requireMaster(request, options);
    const body = parseBody(feedTestInputSchema, request.body);
    return reply.code(202).send(await options.tests.enqueue(body.rssUrl));
  });

  app.get('/api/sources/test/:id', async (request, reply) => {
    await requireMaster(request, options);
    const params = uuidParamsSchema.safeParse(request.params);
    if (!params.success) throw new HttpError(400, 'Check the feed test id.');
    const { id } = params.data;
    const job = await options.tests.get(id);
    if (!job) throw new HttpError(404, 'That feed test was not found.');
    return reply.send(job);
  });
}
