import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from './HomePage';

const mocks = vi.hoisted(() => ({
  api: { me: vi.fn(), sendNewsNow: vi.fn(), connectionSettings: vi.fn() },
  dashboardApi: {
    live: vi.fn(),
    favorites: vi.fn(),
    addFavorite: vi.fn(),
    removeFavorite: vi.fn(),
    saveTheme: vi.fn(),
    notes: vi.fn(),
    saveNotes: vi.fn(),
    activity: vi.fn(),
    activityExportUrl: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({ api: mocks.api }));
vi.mock('../api/dashboard', () => ({ dashboardApi: mocks.dashboardApi }));
vi.mock('../components/AppHeader', () => ({ AppHeader: () => <header>App header</header> }));
vi.mock('../components/DashboardCharts', () => ({
  DashboardCharts: ({ onSelectDate }: { onSelectDate?: (date: string) => void }) => (
    <button type="button" onClick={() => onSelectDate?.('2026-11-03')}>
      Select activity day
    </button>
  ),
}));

const item = {
  id: '40000000-0000-4000-8000-000000000001',
  sourceId: '50000000-0000-4000-8000-000000000001',
  sourceName: 'Health News',
  headline: 'A new health advisory',
  summary: 'A summary.',
  link: 'https://news.example.test/item',
  category: 'Hospitals and industry' as const,
  publishedAt: '2026-11-03T08:00:00.000Z',
  fetchedAt: '2026-11-03T08:00:00.000Z',
  important: false,
};

const theme = {
  background: '#f7f9fb',
  surface: '#ffffff',
  text: '#1f2933',
  primary: '#2458c6',
  accent: '#2f6fed',
};

const live = {
  itemsToday: 4,
  favoritesCount: 0,
  activeSources: 2,
  recipients: 1,
  deliveriesToday: 3,
  failedDeliveries: 0,
  dailyActivity: [{ date: '2026-11-03', items: 4, deliveries: 3 }],
  deliveryOutcomes: { delivered: 3, failed: 0 },
  latestItems: [item],
  topSources: [{ sourceId: item.sourceId, sourceName: 'Health News', items: 4 }],
  lastFetchAt: null,
  connections: { whatsapp: false, email: false },
  theme,
};

function renderHomePage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HomePage />
    </QueryClientProvider>,
  );
}

describe('HomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.api.me.mockResolvedValue({
      user: { id: '60000000-0000-4000-8000-000000000001', name: 'Mina', role: 'member' },
    });
    mocks.dashboardApi.live.mockResolvedValue(live);
    mocks.dashboardApi.favorites.mockResolvedValue({ items: [] });
    mocks.dashboardApi.addFavorite.mockResolvedValue({ saved: true });
    mocks.dashboardApi.removeFavorite.mockResolvedValue(undefined);
    mocks.api.sendNewsNow.mockResolvedValue({ queued: 1 });
    mocks.api.connectionSettings.mockResolvedValue({ connections: [] });
    mocks.dashboardApi.notes.mockResolvedValue({ notes: 'Private starting note' });
    mocks.dashboardApi.saveNotes.mockImplementation(async (notes) => ({ notes }));
    mocks.dashboardApi.activity.mockResolvedValue({
      items: [item],
      date: '2026-11-03',
      sort: 'date',
      page: 1,
      pageSize: 25,
      total: 1,
    });
    mocks.dashboardApi.activityExportUrl.mockReturnValue(
      '/api/dashboard/activity.xlsx?date=2026-11-03&sort=date',
    );
    mocks.dashboardApi.saveTheme.mockImplementation(async (value) => ({ theme: value }));
  });

  it('renders personal summary, quote, top sources, and lets the user save an item', async () => {
    renderHomePage();

    expect(await screen.findByText('Items today')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Your dashboard summary' })).getByText('4'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Daily quote' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Top sources' })).toBeInTheDocument();
    expect(screen.getByText('Health News')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Add to favorites/ }));
    await waitFor(() => expect(mocks.dashboardApi.addFavorite).toHaveBeenCalledWith(item.id));
    fireEvent.click(screen.getByRole('button', { name: 'Select activity day' }));
    expect(await screen.findByRole('heading', { name: /Items for/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Export Excel' })).toHaveAttribute(
      'href',
      '/api/dashboard/activity.xlsx?date=2026-11-03&sort=date',
    );
    expect(mocks.dashboardApi.activity).toHaveBeenCalledWith('2026-11-03', 'date', 1);
  });

  it('saves dashboard color selections through the dashboard theme endpoint', async () => {
    renderHomePage();

    fireEvent.click(await screen.findByText('Dashboard colors'));
    fireEvent.change(await screen.findByLabelText('Primary'), {
      target: { value: '#123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save colors' }));

    await waitFor(() =>
      expect(mocks.dashboardApi.saveTheme).toHaveBeenCalledWith({
        ...theme,
        primary: '#123456',
      }),
    );
    expect(await screen.findByText('Dashboard colors saved.')).toBeInTheDocument();
  });

  it('sends latest items to the selected channel and shows the News Feed result text', async () => {
    renderHomePage();

    fireEvent.click(await screen.findByRole('button', { name: 'Send now to WhatsApp' }));
    await waitFor(() => expect(mocks.api.sendNewsNow).toHaveBeenCalledWith(item.id, 'whatsapp'));
    expect(await screen.findByText('Queued 1 delivery.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send now by email' }));
    await waitFor(() => expect(mocks.api.sendNewsNow).toHaveBeenCalledWith(item.id, 'email'));
  });

  it('loads and saves the signed-in user’s private notes', async () => {
    renderHomePage();

    const textarea = await screen.findByRole('textbox', { name: 'Private notes' });
    expect(textarea).toHaveValue('Private starting note');
    fireEvent.change(textarea, { target: { value: 'Follow up with the clinic.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save notes' }));

    await waitFor(() =>
      expect(mocks.dashboardApi.saveNotes).toHaveBeenCalledWith('Follow up with the clinic.'),
    );
    expect(await screen.findByText('Notes saved.')).toBeInTheDocument();
  });
});
