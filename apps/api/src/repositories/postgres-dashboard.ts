import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lt,
  max,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DashboardTheme } from '@healthcare/shared';
import type { Database } from '../db/client';
import {
  connectionStatus,
  deliveries,
  favorites,
  newsItems,
  recipients,
  sources,
  users,
} from '../db/schema';
import type {
  DashboardActivityFilters,
  DashboardNewsItem,
  DashboardRepository,
  DashboardSummary,
  NewsFeedFilters,
} from './dashboard';

function toDashboardItem(
  row: typeof newsItems.$inferSelect,
  sourceName: string,
): DashboardNewsItem {
  return {
    id: row.id,
    sourceId: row.sourceId,
    sourceName,
    headline: row.headline,
    summary: row.summary,
    link: row.link,
    category: row.category as DashboardNewsItem['category'],
    publishedAt: row.publishedAt,
    fetchedAt: row.fetchedAt,
    important: row.important,
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function localDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
}

export class PostgresDashboardRepository implements DashboardRepository {
  constructor(private readonly db: Database) {}

  async getSummary(
    todayStart: Date,
    latestLimit: number,
    ownerUserId: string,
  ): Promise<DashboardSummary> {
    const activityStart = new Date(todayStart);
    activityStart.setUTCDate(activityStart.getUTCDate() - 6);
    const dayAfterToday = new Date(todayStart);
    dayAfterToday.setUTCDate(dayAfterToday.getUTCDate() + 1);
    const itemDate = sql<string>`to_char(
      coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt}) AT TIME ZONE 'Asia/Kolkata',
      'YYYY-MM-DD'
    )`;
    const collectedAt = sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt})`;
    const deliveryDate = sql<string>`to_char(
      ${deliveries.queuedAt} AT TIME ZONE 'Asia/Kolkata',
      'YYYY-MM-DD'
    )`;
    const ownerSource = eq(sources.ownerUserId, ownerUserId);
    const ownerRecipient = and(
      sql`${recipients.id} <> ${recipients.ownerUserId}`,
      eq(recipients.ownerUserId, ownerUserId),
    );
    const ownerDelivery = eq(deliveries.ownerUserId, ownerUserId);
    const [
      itemCount,
      favoritesCount,
      sourceCount,
      recipientCount,
      deliveryCount,
      failedCount,
      deliveredCount,
      latestRows,
      latestFetch,
      statuses,
      itemDays,
      deliveryDays,
      topSources,
    ] = await Promise.all([
      this.db
        .select({ value: count() })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(
          and(
            isNull(newsItems.duplicateOf),
            ownerSource,
            gte(collectedAt, todayStart),
            lt(collectedAt, dayAfterToday),
          ),
        ),
      this.db.select({ value: count() }).from(favorites).where(eq(favorites.userId, ownerUserId)),
      this.db
        .select({ value: count() })
        .from(sources)
        .where(and(eq(sources.active, true), ownerSource)),
      this.db.select({ value: count() }).from(recipients).where(ownerRecipient),
      this.db
        .select({ value: count() })
        .from(deliveries)
        .where(and(gte(deliveries.queuedAt, todayStart), ownerDelivery)),
      this.db
        .select({ value: count() })
        .from(deliveries)
        .where(and(eq(deliveries.status, 'failed'), ownerDelivery)),
      this.db
        .select({ value: count() })
        .from(deliveries)
        .where(and(eq(deliveries.status, 'delivered'), ownerDelivery)),
      this.db
        .select({ item: newsItems, sourceName: sources.name })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(and(isNull(newsItems.duplicateOf), ownerSource))
        .orderBy(
          sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt}) desc`,
          desc(newsItems.id),
        )
        .limit(latestLimit),
      this.db
        .select({ value: max(sources.lastFetchedAt) })
        .from(sources)
        .where(ownerSource),
      this.db
        .select({ service: connectionStatus.service, state: connectionStatus.state })
        .from(connectionStatus),
      this.db
        .select({ date: itemDate, value: count() })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(
          and(
            isNull(newsItems.duplicateOf),
            ownerSource,
            or(
              and(
                gte(newsItems.publishedAt, activityStart),
                lt(newsItems.publishedAt, dayAfterToday),
              ),
              and(
                isNull(newsItems.publishedAt),
                gte(newsItems.fetchedAt, activityStart),
                lt(newsItems.fetchedAt, dayAfterToday),
              ),
            ),
          ),
        )
        .groupBy(itemDate),
      this.db
        .select({ date: deliveryDate, value: count() })
        .from(deliveries)
        .where(
          and(
            gte(deliveries.queuedAt, activityStart),
            lt(deliveries.queuedAt, dayAfterToday),
            ownerDelivery,
          ),
        )
        .groupBy(deliveryDate),
      this.db
        .select({ sourceId: sources.id, sourceName: sources.name, items: count(newsItems.id) })
        .from(sources)
        .leftJoin(newsItems, and(eq(newsItems.sourceId, sources.id), isNull(newsItems.duplicateOf)))
        .where(ownerSource)
        .groupBy(sources.id, sources.name)
        .orderBy(desc(count(newsItems.id)), asc(sources.name))
        .limit(5),
    ]);

    const stateByService = new Map(statuses.map((row) => [row.service, row.state.toLowerCase()]));
    const itemsByDate = new Map(itemDays.map((row) => [row.date, Number(row.value)]));
    const deliveriesByDate = new Map(deliveryDays.map((row) => [row.date, Number(row.value)]));
    const dailyActivity = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(activityStart);
      date.setUTCDate(date.getUTCDate() + index);
      const key = localDateKey(date);
      return {
        date: key,
        items: itemsByDate.get(key) ?? 0,
        deliveries: deliveriesByDate.get(key) ?? 0,
      };
    });
    return {
      itemsToday: Number(itemCount[0]?.value ?? 0),
      favoritesCount: Number(favoritesCount[0]?.value ?? 0),
      activeSources: Number(sourceCount[0]?.value ?? 0),
      recipients: Number(recipientCount[0]?.value ?? 0),
      deliveriesToday: Number(deliveryCount[0]?.value ?? 0),
      failedDeliveries: Number(failedCount[0]?.value ?? 0),
      dailyActivity,
      deliveryOutcomes: {
        delivered: Number(deliveredCount[0]?.value ?? 0),
        failed: Number(failedCount[0]?.value ?? 0),
      },
      latestItems: latestRows.map((row) => toDashboardItem(row.item, row.sourceName)),
      topSources: topSources.map((row) => ({
        sourceId: row.sourceId,
        sourceName: row.sourceName,
        items: Number(row.items),
      })),
      lastFetchAt: latestFetch[0]?.value ?? null,
      connections: {
        whatsapp: stateByService.get('whatsapp') === 'connected',
        email: stateByService.get('email') === 'working',
      },
    };
  }

  async listActivityNews(
    filters: DashboardActivityFilters,
  ): Promise<{ items: DashboardNewsItem[]; total: number }> {
    const itemDate = sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt})`;
    const where = and(
      isNull(newsItems.duplicateOf),
      eq(sources.ownerUserId, filters.ownerUserId),
      gte(itemDate, filters.from),
      lt(itemDate, filters.toExclusive),
    );
    const orderBy =
      filters.sort === 'category'
        ? [asc(newsItems.category), desc(itemDate), desc(newsItems.id)]
        : filters.sort === 'source'
          ? [asc(sources.name), desc(itemDate), desc(newsItems.id)]
          : [desc(itemDate), desc(newsItems.id)];
    const [rows, countRows] = await Promise.all([
      this.db
        .select({ item: newsItems, sourceName: sources.name })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(where)
        .orderBy(...orderBy)
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize),
      this.db
        .select({ value: count() })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(where),
    ]);
    return {
      items: rows.map((row) => toDashboardItem(row.item, row.sourceName)),
      total: Number(countRows[0]?.value ?? 0),
    };
  }

  async listFavorites(ownerUserId: string): Promise<DashboardNewsItem[]> {
    const rows = await this.db
      .select({ item: newsItems, sourceName: sources.name })
      .from(favorites)
      .innerJoin(newsItems, eq(favorites.newsItemId, newsItems.id))
      .innerJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(
        and(
          eq(favorites.userId, ownerUserId),
          eq(sources.ownerUserId, ownerUserId),
          isNull(newsItems.duplicateOf),
        ),
      )
      .orderBy(sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt}) desc`);
    return rows.map((row) => toDashboardItem(row.item, row.sourceName));
  }

  async addFavorite(ownerUserId: string, newsItemId: string): Promise<boolean> {
    const ownedItem = await this.db
      .select({ id: newsItems.id })
      .from(newsItems)
      .innerJoin(sources, eq(newsItems.sourceId, sources.id))
      .where(
        and(
          eq(newsItems.id, newsItemId),
          eq(sources.ownerUserId, ownerUserId),
          isNull(newsItems.duplicateOf),
        ),
      )
      .limit(1);
    if (!ownedItem.length) return false;
    await this.db
      .insert(favorites)
      .values({ userId: ownerUserId, newsItemId })
      .onConflictDoNothing();
    return true;
  }

  async removeFavorite(ownerUserId: string, newsItemId: string): Promise<boolean> {
    const rows = await this.db
      .delete(favorites)
      .where(and(eq(favorites.userId, ownerUserId), eq(favorites.newsItemId, newsItemId)))
      .returning({ newsItemId: favorites.newsItemId });
    return rows.length === 1;
  }

  async getDashboardTheme(ownerUserId: string): Promise<DashboardTheme | null> {
    const rows = await this.db
      .select({ theme: users.dashboardTheme })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .limit(1);
    return rows[0]?.theme ?? null;
  }

  async saveDashboardTheme(
    ownerUserId: string,
    theme: DashboardTheme,
  ): Promise<DashboardTheme | null> {
    const rows = await this.db
      .update(users)
      .set({ dashboardTheme: theme })
      .where(eq(users.id, ownerUserId))
      .returning({ theme: users.dashboardTheme });
    return rows[0]?.theme ?? null;
  }

  async getDashboardNotes(ownerUserId: string): Promise<string | null> {
    const rows = await this.db
      .select({ notes: users.dashboardNotes })
      .from(users)
      .where(eq(users.id, ownerUserId))
      .limit(1);
    return rows[0]?.notes ?? null;
  }

  async saveDashboardNotes(ownerUserId: string, notes: string): Promise<string | null> {
    const rows = await this.db
      .update(users)
      .set({ dashboardNotes: notes })
      .where(eq(users.id, ownerUserId))
      .returning({ notes: users.dashboardNotes });
    return rows[0]?.notes ?? null;
  }

  async listNews(filters: NewsFeedFilters): Promise<{ items: DashboardNewsItem[]; total: number }> {
    const conditions: SQL[] = [isNull(newsItems.duplicateOf)];
    if (filters.ownerUserId) conditions.push(eq(sources.ownerUserId, filters.ownerUserId));
    if (filters.category) conditions.push(eq(newsItems.category, filters.category));
    if (filters.sourceId) conditions.push(eq(newsItems.sourceId, filters.sourceId));
    if (filters.from) conditions.push(gte(newsItems.publishedAt, filters.from));
    if (filters.toExclusive) conditions.push(lt(newsItems.publishedAt, filters.toExclusive));
    if (filters.query) {
      const pattern = `%${escapeLike(filters.query)}%`;
      conditions.push(or(ilike(newsItems.headline, pattern), ilike(newsItems.summary, pattern))!);
    }
    const where = and(...conditions);
    const [rows, countRows] = await Promise.all([
      this.db
        .select({ item: newsItems, sourceName: sources.name })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(where)
        .orderBy(
          sql`coalesce(${newsItems.publishedAt}, ${newsItems.fetchedAt}) desc`,
          desc(newsItems.id),
        )
        .limit(filters.pageSize)
        .offset((filters.page - 1) * filters.pageSize),
      this.db
        .select({ value: count() })
        .from(newsItems)
        .innerJoin(sources, eq(newsItems.sourceId, sources.id))
        .where(where),
    ]);
    return {
      items: rows.map((row) => toDashboardItem(row.item, row.sourceName)),
      total: Number(countRows[0]?.value ?? 0),
    };
  }

  async setImportant(id: string, important: boolean): Promise<boolean> {
    const rows = await this.db
      .update(newsItems)
      .set({ important })
      .where(and(eq(newsItems.id, id), isNull(newsItems.duplicateOf)))
      .returning({ id: newsItems.id });
    return rows.length === 1;
  }
}
