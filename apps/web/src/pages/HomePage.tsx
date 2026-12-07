import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DashboardTheme } from '@healthcare/shared';
import { Navigate } from 'react-router-dom';
import { api } from '../api/client';
import type { DashboardNewsItem } from '../api/client';
import { dashboardApi, type DashboardActivitySort } from '../api/dashboard';
import { AppHeader } from '../components/AppHeader';
import { LoadingState } from '../components/LoadingState';
import { Toast } from '../components/Toast';

const LazyDashboardCharts = lazy(() =>
  import('../components/DashboardCharts').then((module) => ({
    default: module.DashboardCharts,
  })),
);

const quotes = [
  'Small, steady improvements make better care possible.',
  'Good information helps people make better decisions.',
  'Curiosity is a practical tool for better health.',
  'A thoughtful question can open a useful conversation.',
  'Clear evidence is a strong foundation for care.',
  'Progress grows when knowledge is shared.',
];

const themeFields: { key: keyof DashboardTheme; label: string }[] = [
  { key: 'background', label: 'Background' },
  { key: 'surface', label: 'Cards' },
  { key: 'text', label: 'Text' },
  { key: 'primary', label: 'Primary' },
  { key: 'accent', label: 'Accent' },
];

export function HomePage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    retry: false,
  });
  const [online, setOnline] = useState(() => navigator.onLine);
  const [hidden, setHidden] = useState(() => document.visibilityState === 'hidden');
  const [selectedDate, setSelectedDate] = useState<string>();
  const [activitySort, setActivitySort] = useState<DashboardActivitySort>('date');
  const [activityPage, setActivityPage] = useState(1);
  const [notesDraft, setNotesDraft] = useState('');
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const [themeDraft, setThemeDraft] = useState<DashboardTheme>({
    background: '#f7f9fb',
    surface: '#ffffff',
    text: '#1f2933',
    primary: '#2458c6',
    accent: '#2f6fed',
  });
  const themeHydrated = useRef(false);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    const updateVisibility = () => setHidden(document.visibilityState === 'hidden');
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  const live = useQuery({
    queryKey: ['dashboard-live'],
    queryFn: dashboardApi.live,
    enabled: online,
    refetchInterval: hidden ? 10_000 : 5_000,
    refetchIntervalInBackground: true,
    retry: false,
  });
  const connectionStatus = useQuery({
    queryKey: ['connection-settings'],
    queryFn: api.connectionSettings,
    enabled: online,
    retry: false,
  });
  const favorites = useQuery({
    queryKey: ['dashboard-favorites'],
    queryFn: dashboardApi.favorites,
    enabled: online,
    retry: false,
  });
  const notes = useQuery({
    queryKey: ['dashboard-notes'],
    queryFn: dashboardApi.notes,
    enabled: online,
    retry: false,
  });
  const activity = useQuery({
    queryKey: ['dashboard-activity', selectedDate, activitySort, activityPage],
    queryFn: () => dashboardApi.activity(selectedDate ?? '', activitySort, activityPage),
    enabled: online && Boolean(selectedDate),
    retry: false,
  });
  const favoriteMutation = useMutation({
    mutationFn: async ({ id, saved }: { id: string; saved: boolean }) => {
      if (saved) await dashboardApi.removeFavorite(id);
      else await dashboardApi.addFavorite(id);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dashboard-favorites'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-live'] }),
      ]);
    },
  });
  const themeMutation = useMutation({
    mutationFn: (theme: DashboardTheme) => dashboardApi.saveTheme(theme),
    onSuccess: async ({ theme }) => {
      setThemeDraft(theme);
      await queryClient.invalidateQueries({ queryKey: ['dashboard-live'] });
    },
  });
  const notesMutation = useMutation({
    mutationFn: (notes: string) => dashboardApi.saveNotes(notes),
    onSuccess: ({ notes: savedNotes }) => {
      setNotesDraft(savedNotes);
      queryClient.setQueryData(['dashboard-notes'], { notes: savedNotes });
    },
  });
  const sendNow = useMutation({
    mutationFn: ({ id, channel }: { id: string; channel: 'email' | 'whatsapp' }) =>
      api.sendNewsNow(id, channel),
    onSuccess: (result) => {
      setSendNotice(`Queued ${result.queued} ${result.queued === 1 ? 'delivery' : 'deliveries'}.`);
      void queryClient.invalidateQueries({ queryKey: ['delivery-list'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-live'] });
    },
  });

  useEffect(() => {
    if (live.data?.theme && !themeHydrated.current) {
      setThemeDraft(live.data.theme);
      themeHydrated.current = true;
    }
  }, [live.data?.theme]);
  const notesHydrated = useRef(false);
  useEffect(() => {
    if (notes.data && !notesHydrated.current) {
      setNotesDraft(notes.data.notes);
      notesHydrated.current = true;
    }
  }, [notes.data]);

  if (isLoading) {
    return (
      <main className="auth-page">
        <LoadingState label="Loading your account…" />
      </main>
    );
  }

  if (isError || !data) {
    return <Navigate to="/login" replace />;
  }

  const favoriteItems = favorites.data?.items ?? [];
  const favoriteIds = new Set(favoriteItems.map((item) => item.id));
  const connections = new Map(
    (online && connectionStatus.isSuccess && !connectionStatus.isFetching
      ? connectionStatus.data.connections
      : []
    ).map((connection) => [connection.service, connection]),
  );
  const dashboardStyle = {
    '--dashboard-background': themeDraft.background,
    '--dashboard-surface': themeDraft.surface,
    '--dashboard-text': themeDraft.text,
    '--dashboard-primary': themeDraft.primary,
    '--dashboard-accent': themeDraft.accent,
  } as CSSProperties;

  function toggleFavorite(item: DashboardNewsItem) {
    favoriteMutation.mutate({ id: item.id, saved: favoriteIds.has(item.id) });
  }

  function chooseActivityDate(date: string) {
    setSelectedDate(date);
    setActivityPage(1);
  }

  return (
    <div className="app-frame">
      <AppHeader user={data.user} />
      <main
        className="app-main dashboard-main"
        id="main-content"
        tabIndex={-1}
        style={dashboardStyle}
      >
        <div className="section-heading">
          <div>
            <h1>Dashboard</h1>
            <p className="auth-subtitle">A personal view of your healthcare news.</p>
          </div>
          <span className="poll-state" role="status">
            {online
              ? live.isFetching
                ? 'Updating…'
                : 'Live updates on'
              : 'Offline · updates paused'}
          </span>
        </div>
        {live.isError ? (
          <p className="banner banner-error" role="alert">
            Dashboard data could not be refreshed. Retrying on the next poll.
          </p>
        ) : null}
        {connectionStatus.isError ? (
          <p className="banner banner-error" role="alert">
            Connection status could not be refreshed.
          </p>
        ) : null}
        {favoriteMutation.isError || themeMutation.isError ? (
          <p className="banner banner-error" role="alert">
            Your dashboard change could not be saved. Please try again.
          </p>
        ) : null}
        {sendNow.isError ? (
          <p className="banner banner-error" role="alert">
            {sendNow.error.message}
          </p>
        ) : null}
        <Toast message={sendNotice} onDismiss={() => setSendNotice(null)} />
        {live.data ? (
          <>
            <section className="dashboard-summary-grid" aria-label="Your dashboard summary">
              <Metric label="Items today" value={live.data.itemsToday} />
              <Metric label="Favorites" value={live.data.favoritesCount ?? favoriteItems.length} />
              <article className="dashboard-quote-card">
                <h2>Daily quote</h2>
                <p>{dailyQuote()}</p>
              </article>
            </section>

            <section className="connection-grid" aria-label="Service connections">
              <ConnectionLight
                label="OpenWA socket"
                connected={connections.get('whatsapp')?.state === 'connected'}
                connectedText="Connected"
                disconnectedText={connections.has('whatsapp') ? 'Disconnected' : 'Not checked yet'}
              />
              <ConnectionLight
                label="Hostinger email"
                connected={connections.get('email')?.state === 'working'}
                connectedText="Working"
                disconnectedText={connections.has('email') ? 'Not working' : 'Not checked yet'}
              />
            </section>

            <div className="dashboard-content-grid">
              <Suspense
                fallback={
                  <p className="empty-state" aria-busy="true">
                    Loading activity…
                  </p>
                }
              >
                <LazyDashboardCharts
                  data={live.data}
                  selectedDate={selectedDate}
                  onSelectDate={chooseActivityDate}
                  primaryColor={themeDraft.primary}
                />
              </Suspense>
              <div className="dashboard-sidebar">
                <section className="dashboard-panel" aria-labelledby="top-sources-heading">
                  <h2 id="top-sources-heading">Top sources</h2>
                  {live.data.topSources?.length ? (
                    <ol className="dashboard-source-list">
                      {live.data.topSources.map((source) => (
                        <li key={source.sourceId}>
                          <span>{source.sourceName}</span>
                          <strong>{source.items}</strong>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="empty-state">No source items yet.</p>
                  )}
                </section>
                <section className="dashboard-panel" aria-labelledby="dashboard-notes-heading">
                  <h2 id="dashboard-notes-heading">Notes</h2>
                  {notes.isLoading ? <p className="empty-state">Loading notes…</p> : null}
                  {notes.isError ? (
                    <p className="banner banner-error" role="alert">
                      Your notes could not be loaded.
                    </p>
                  ) : null}
                  <form
                    className="dashboard-notes"
                    onSubmit={(event) => {
                      event.preventDefault();
                      notesMutation.mutate(notesDraft);
                    }}
                  >
                    <label htmlFor="dashboard-notes-input">Private notes</label>
                    <textarea
                      id="dashboard-notes-input"
                      maxLength={5000}
                      value={notesDraft}
                      disabled={!notes.isSuccess || !online || notesMutation.isPending}
                      onChange={(event) => {
                        setNotesDraft(event.target.value);
                        notesMutation.reset();
                      }}
                    />
                    <button
                      type="submit"
                      disabled={!notes.isSuccess || !online || notesMutation.isPending}
                    >
                      {notesMutation.isPending ? 'Saving…' : 'Save notes'}
                    </button>
                    {notesMutation.isSuccess ? <span role="status">Notes saved.</span> : null}
                    {notesMutation.isError ? (
                      <p className="banner banner-error" role="alert">
                        {notesMutation.error.message}
                      </p>
                    ) : null}
                  </form>
                </section>
              </div>
            </div>

            {selectedDate ? (
              <section className="dashboard-panel dashboard-activity-table">
                <div className="section-heading">
                  <div>
                    <h2>Items for {formatDate(selectedDate)}</h2>
                    <p className="news-meta">{activity.data?.total ?? 0} items</p>
                  </div>
                  <div className="dashboard-table-controls">
                    <label>
                      Sort by
                      <select
                        aria-label="Sort activity items"
                        value={activitySort}
                        onChange={(event) => {
                          setActivitySort(event.target.value as DashboardActivitySort);
                          setActivityPage(1);
                        }}
                      >
                        <option value="date">Date</option>
                        <option value="category">Category</option>
                        <option value="source">Source</option>
                      </select>
                    </label>
                    <a
                      className="dashboard-export-link"
                      href={dashboardApi.activityExportUrl(selectedDate, activitySort)}
                      download
                    >
                      Export Excel
                    </a>
                  </div>
                </div>
                {activity.isError ? (
                  <p className="banner banner-error" role="alert">
                    Activity items could not be loaded.
                  </p>
                ) : null}
                {activity.data?.items.length ? (
                  <>
                    <div className="dashboard-table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Item</th>
                            <th scope="col">Category</th>
                            <th scope="col">Source</th>
                            <th scope="col">Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activity.data.items.map((item) => (
                            <tr key={item.id}>
                              <td>
                                <a href={item.link} target="_blank" rel="noopener noreferrer">
                                  {item.headline}
                                </a>
                              </td>
                              <td>{item.category}</td>
                              <td>{item.sourceName}</td>
                              <td>{formatDateTime(item.publishedAt ?? item.fetchedAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="pagination">
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={activityPage <= 1}
                        onClick={() => setActivityPage((page) => page - 1)}
                      >
                        Previous
                      </button>
                      <span>
                        Page {activityPage} of {Math.max(1, Math.ceil(activity.data.total / 25))}
                      </span>
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={activityPage * 25 >= activity.data.total}
                        onClick={() => setActivityPage((page) => page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  </>
                ) : activity.isLoading ? (
                  <LoadingState label="Loading activity items…" />
                ) : (
                  <p className="empty-state">No items were collected on this day.</p>
                )}
              </section>
            ) : null}

            <section className="latest-section">
              <div className="section-heading">
                <h2>Latest items</h2>
                <a href="/news">View News Feed</a>
              </div>
              {live.data.latestItems.length ? (
                <div className="news-list">
                  {live.data.latestItems.map((item) => (
                    <LatestItem
                      item={item}
                      favorite={favoriteIds.has(item.id)}
                      disabled={favoriteMutation.isPending}
                      onToggleFavorite={toggleFavorite}
                      sendPending={sendNow.isPending && sendNow.variables?.id === item.id}
                      onSend={(channel) => sendNow.mutate({ id: item.id, channel })}
                      key={item.id}
                    />
                  ))}
                </div>
              ) : (
                <p className="empty-state">No news items have been collected yet.</p>
              )}
            </section>

            <section className="latest-section">
              <div className="section-heading">
                <h2>Favorites</h2>
              </div>
              {favorites.isError ? (
                <p className="banner banner-error" role="alert">
                  Your favorites could not be loaded.
                </p>
              ) : favoriteItems.length ? (
                <div className="news-list">
                  {favoriteItems.map((item) => (
                    <LatestItem
                      item={item}
                      favorite
                      disabled={favoriteMutation.isPending}
                      onToggleFavorite={toggleFavorite}
                      key={item.id}
                    />
                  ))}
                </div>
              ) : (
                <p className="empty-state">Save an item to see it here.</p>
              )}
            </section>

            <details className="dashboard-theme-settings">
              <summary>Dashboard colors</summary>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  themeMutation.mutate(themeDraft);
                }}
              >
                <div className="dashboard-theme-fields">
                  {themeFields.map(({ key, label }) => (
                    <label key={key}>
                      {label}
                      <input
                        type="color"
                        value={themeDraft[key]}
                        onChange={(event) =>
                          setThemeDraft((current) => ({ ...current, [key]: event.target.value }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <button type="submit" disabled={themeMutation.isPending}>
                  {themeMutation.isPending ? 'Saving…' : 'Save colors'}
                </button>
                {themeMutation.isSuccess ? (
                  <span role="status">Dashboard colors saved.</span>
                ) : null}
              </form>
            </details>
          </>
        ) : live.isLoading ? (
          <LoadingState label="Loading dashboard…" />
        ) : null}
      </main>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <article className="metric-card">
      <h2>{label}</h2>
      <p>{value}</p>
    </article>
  );
}

function ConnectionLight({
  label,
  connected,
  connectedText,
  disconnectedText,
}: {
  label: string;
  connected: boolean;
  connectedText: string;
  disconnectedText: string;
}) {
  return (
    <div className="connection-card">
      <span className={`connection-dot ${connected ? 'connection-ok' : 'connection-off'}`} />
      <span>{label}</span>
      <strong>{connected ? connectedText : disconnectedText}</strong>
    </div>
  );
}

function LatestItem({
  item,
  favorite,
  disabled,
  onToggleFavorite,
  sendPending = false,
  onSend,
}: {
  item: DashboardNewsItem;
  favorite: boolean;
  disabled: boolean;
  onToggleFavorite: (item: DashboardNewsItem) => void;
  sendPending?: boolean;
  onSend?: (channel: 'email' | 'whatsapp') => void;
}) {
  return (
    <article className="news-card latest-card">
      <h3>
        <a href={item.link} target="_blank" rel="noopener noreferrer">
          {item.headline}
        </a>
      </h3>
      <p className="news-meta">
        {item.sourceName} · {item.category} · {formatDateTime(item.publishedAt ?? item.fetchedAt)}
      </p>
      {item.summary ? <p className="news-summary">{item.summary}</p> : null}
      <div className="news-actions">
        <button
          type="button"
          className="button-secondary"
          disabled={disabled}
          aria-label={`${favorite ? 'Remove from' : 'Add to'} favorites: ${item.headline}`}
          onClick={() => onToggleFavorite(item)}
        >
          {favorite ? 'Remove favorite' : 'Add to favorites'}
        </button>
        {onSend ? (
          <>
            <button
              type="button"
              className="button-secondary"
              disabled={sendPending}
              onClick={() => onSend('whatsapp')}
            >
              Send now to WhatsApp
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={sendPending}
              onClick={() => onSend('email')}
            >
              Send now by email
            </button>
          </>
        ) : null}
      </div>
    </article>
  );
}

function dailyQuote(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const date = `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
  const index =
    [...date].reduce((sum, character) => sum + character.charCodeAt(0), 0) % quotes.length;
  return quotes[index] ?? quotes[0]!;
}

function formatDate(value: string): string {
  const [year = 0, month = 1, day = 1] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(value));
}
