import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOPIC_CATEGORIES } from '@healthcare/shared';
import { App } from '../App';

const user = {
  id: '00000000-0000-4000-8000-000000000000',
  name: 'Admin',
  role: 'master',
};
const recipient = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Asha',
  whatsappE164: '+91********10',
  hasWhatsapp: true,
  email: 'as***@example.test',
  hasEmail: true,
  topics: ['Outbreaks and public health'],
  channel: 'both',
  consentStatus: 'pending',
  consentAt: null,
  consentNote: null,
  createdAt: '2026-11-04T08:00:00.000Z',
};

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: new Headers(),
  } as Response;
}

beforeEach(() => {
  window.history.pushState({}, '', '/recipients');
});

afterEach(() => vi.unstubAllGlobals());
afterEach(() => vi.restoreAllMocks());

describe('Phase 4 pages', () => {
  it.each([
    { name: 'Admin', role: 'master' },
    { name: 'Mina', role: 'member' },
  ])(
    'shows read-only defaults and saved topics without an add form for $role',
    async ({ name, role }) => {
      const account = { ...user, name, role };
      const savedTopic = {
        id: '00000000-0000-4000-8000-000000000020',
        name: 'Saved topic',
        categoryKeys: ['Hospitals and industry'],
        keywordCategoryIds: [],
        createdAt: '2026-11-04T08:00:00.000Z',
        updatedAt: '2026-11-04T08:00:00.000Z',
      };
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user: account });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [savedTopic] });
        if (path === '/api/keyword-categories') return jsonResponse(200, { categories: [] });
        if (path.startsWith('/api/alert-rules')) return jsonResponse(200, { rules: [], total: 0 });
        if (path.startsWith('/api/recipients')) {
          return jsonResponse(200, { recipients: [], page: 1, pageSize: 25, total: 0 });
        }
        return jsonResponse(204, {});
      });
      vi.stubGlobal('fetch', fetchMock);
      window.history.pushState({}, '', '/alerts');

      render(<App />);

      expect(await screen.findByRole('heading', { name: 'Topics' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add custom topic' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'New custom topic' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save custom topic' })).not.toBeInTheDocument();

      const defaults = screen.getByRole('region', { name: 'Default topics' });
      for (const category of TOPIC_CATEGORIES) {
        expect(within(defaults).getByText(category)).toBeInTheDocument();
      }
      expect(within(defaults).queryByRole('button')).not.toBeInTheDocument();

      const savedTopicHeading = await screen.findByRole('heading', { name: 'Saved topic' });
      const savedTopicCard = savedTopicHeading.closest('article');
      if (!savedTopicCard) throw new Error('Saved custom topic card was not rendered.');
      expect(
        within(savedTopicCard).getByRole('button', { name: 'Apply to current rule' }),
      ).toBeEnabled();
      expect(fetchMock).not.toHaveBeenCalledWith(
        '/api/topic-sets',
        expect.objectContaining({ method: 'POST' }),
      );
    },
  );

  it('allows an empty rule to mean all categories using a saved empty topic', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const emptyTopic = {
      id: '00000000-0000-4000-8000-000000000033',
      name: 'Empty custom topic',
      categoryKeys: [],
      keywordCategoryIds: [],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    let savedRule: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') return jsonResponse(200, { user: member });
      if (path === '/api/topic-sets') {
        return jsonResponse(200, { topicSets: [emptyTopic] });
      }
      if (path.startsWith('/api/alert-rules') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        savedRule = {
          ...body,
          id: '00000000-0000-4000-8000-000000000034',
          createdAt: '2026-11-04T08:00:00.000Z',
        };
        return jsonResponse(201, { rule: savedRule });
      }
      if (path === '/api/keyword-categories') return jsonResponse(200, { categories: [] });
      if (path.startsWith('/api/alert-rules')) {
        return jsonResponse(200, {
          rules: savedRule ? [savedRule] : [],
          page: 1,
          pageSize: 25,
          total: savedRule ? 1 : 0,
        });
      }
      if (path.startsWith('/api/recipients')) {
        return jsonResponse(200, { recipients: [], page: 1, pageSize: 25, total: 0 });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.pushState({}, '', '/alerts');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Topics' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add custom topic' })).not.toBeInTheDocument();
    const emptyTopicCard = screen
      .getByRole('heading', { name: 'Empty custom topic' })
      .closest('article');
    if (!emptyTopicCard) throw new Error('Empty custom topic card was not rendered.');
    const ruleForm = screen.getByRole('heading', { name: 'New alert rule' }).closest('form');
    if (!ruleForm) throw new Error('Alert rule form was not rendered.');
    const hospitalCategory = within(ruleForm).getByLabelText('Hospitals and industry');
    fireEvent.click(hospitalCategory);
    expect(hospitalCategory).toBeChecked();
    fireEvent.click(within(ruleForm).getByRole('button', { name: 'Clear rule categories' }));
    expect(hospitalCategory).not.toBeChecked();
    fireEvent.click(within(emptyTopicCard).getByRole('button', { name: 'Apply to current rule' }));
    expect(hospitalCategory).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/alert-rules',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            kind: 'digest',
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            timeLocal: '08:00',
            timezone: 'Asia/Kolkata',
            topics: [],
            channels: ['email'],
            active: true,
            topicSetId: emptyTopic.id,
            keywordCategoryIds: [],
          }),
        }),
      );
    });
    expect(await screen.findByText('Topics: All categories · Channels: email')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/topic-sets',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shows only custom topics returned for the signed-in member', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const memberSet = {
      id: '00000000-0000-4000-8000-000000000021',
      name: 'Mina topics',
      categoryKeys: ['Hospitals and industry'],
      keywordCategoryIds: [],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user: member });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [memberSet] });
        if (path.startsWith('/api/alert-rules')) return jsonResponse(200, { rules: [], total: 0 });
        if (path.startsWith('/api/recipients')) {
          return jsonResponse(200, { recipients: [], page: 1, pageSize: 25, total: 0 });
        }
        return jsonResponse(204, {});
      }),
    );
    window.history.pushState({}, '', '/alerts');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Mina topics' })).toBeInTheDocument();
    expect(screen.queryByText('Admin topics')).not.toBeInTheDocument();
  });

  it('does not show a member custom topic to the master', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [] });
        if (path.startsWith('/api/alert-rules')) return jsonResponse(200, { rules: [], total: 0 });
        return jsonResponse(204, {});
      }),
    );
    window.history.pushState({}, '', '/alerts');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Topics' })).toBeInTheDocument();
    expect(screen.queryByText('Mina topics')).not.toBeInTheDocument();
    expect(screen.getByText('No custom topics saved yet.')).toBeInTheDocument();
  });

  it("applies a topic set to a recipient's topics", async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const memberSet = {
      id: '00000000-0000-4000-8000-000000000022',
      name: 'Hospital updates',
      categoryKeys: ['Hospitals and industry', 'Drugs and approvals'],
      keywordCategoryIds: [],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    let createdRecipient: Record<string, unknown> | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user: member });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [memberSet] });
        if (path.startsWith('/api/recipients') && init?.method === 'POST') {
          createdRecipient = JSON.parse(String(init.body)) as Record<string, unknown>;
          return jsonResponse(201, { recipient });
        }
        if (path.startsWith('/api/recipients')) {
          return jsonResponse(200, { recipients: [], page: 1, pageSize: 25, total: 0 });
        }
        return jsonResponse(204, {});
      }),
    );

    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add recipient' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mina contact' } });
    fireEvent.change(screen.getByLabelText('Email id'), {
      target: { value: 'contact@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Use a topic set'), {
      target: { value: memberSet.id },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this set' }));

    expect(screen.getByLabelText('Hospitals and industry')).toBeChecked();
    expect(screen.getByLabelText('Drugs and approvals')).toBeChecked();
    expect(screen.getByLabelText('Outbreaks and public health')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save recipient' }));

    await waitFor(() =>
      expect(createdRecipient).toMatchObject({
        name: 'Mina contact',
        topics: ['Hospitals and industry', 'Drugs and approvals'],
      }),
    );
  });

  it('rejects custom topics with invalid category keys in the UI', async () => {
    const invalidSet = {
      id: '00000000-0000-4000-8000-000000000023',
      name: 'Invalid set',
      categoryKeys: ['Custom category'],
      keywordCategoryIds: [],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [invalidSet] });
        if (path.startsWith('/api/alert-rules')) return jsonResponse(200, { rules: [], total: 0 });
        return jsonResponse(204, {});
      }),
    );
    window.history.pushState({}, '', '/alerts');

    render(<App />);

    expect(await screen.findByText('Custom topics could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Invalid set')).not.toBeInTheDocument();
  });

  it('lets members add and manage their recipients', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    let createdRecipient: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') return jsonResponse(200, { user: member });
      if (path.startsWith('/api/recipients')) {
        if (init?.method === 'POST') {
          createdRecipient = JSON.parse(String(init.body));
          return jsonResponse(201, { recipient });
        }
        return jsonResponse(200, { recipients: [recipient] });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByText('Asha')).toBeInTheDocument();
    expect(
      screen.getByText('WhatsApp: +91********10 · Email: as***@example.test'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add recipient' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm consent' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add recipient' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mina recipient' } });
    fireEvent.change(screen.getByLabelText('WhatsApp number (E.164)'), {
      target: { value: '+919876543210' },
    });
    fireEvent.change(screen.getByLabelText('Email id'), {
      target: { value: 'mina@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Send through'), { target: { value: 'both' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save recipient' }));

    expect(await screen.findByText('Recipient added.')).toBeInTheDocument();
    expect(createdRecipient).toMatchObject({
      name: 'Mina recipient',
      whatsappE164: '+919876543210',
      email: 'mina@example.test',
      channel: 'both',
    });
  });

  it('records consent only with a note and updates the recipient state', async () => {
    let consentStatus = 'pending';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') return jsonResponse(200, { user });
      if (path.startsWith('/api/recipients/') && path.endsWith('/consent')) {
        const body = JSON.parse(String(init?.body)) as { status: string; note: string };
        consentStatus = body.status;
        return jsonResponse(200, {
          recipient: { ...recipient, consentStatus, consentNote: body.note },
        });
      }
      if (path.startsWith('/api/recipients')) {
        return jsonResponse(200, {
          recipients: [{ ...recipient, consentStatus }],
        });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    expect(await screen.findByRole('button', { name: 'Add recipient' })).toBeInTheDocument();
    expect(await screen.findByText('Consent: pending')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm consent' }));
    fireEvent.change(screen.getByLabelText('Consent note (required)'), {
      target: { value: 'Agreed on call, 4 Nov' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save consent' }));
    expect(await screen.findByText('Consent: granted')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([, init]) => String(init?.body).includes('Agreed on call, 4 Nov')),
    ).toBe(true);
    expect(document.querySelectorAll('.module-nav .module-link')).toHaveLength(7);
  });

  it('shows a consent-safe grouped preview on the Alerts page', async () => {
    window.history.pushState({}, '', '/alerts');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const path = String(input);
        if (path === '/api/auth/me') return jsonResponse(200, { user });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [] });
        if (path === '/api/alert-rules') return jsonResponse(200, { rules: [] });
        if (path === '/api/alert-rules/preview') {
          return jsonResponse(200, {
            kind: 'digest',
            rule: {
              kind: 'digest',
              daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
              timeLocal: '08:00',
              timezone: 'Asia/Kolkata',
              topics: [],
              channels: ['email'],
              active: true,
            },
            generatedAt: '2026-11-04T08:00:00.000Z',
            groups: [
              {
                recipientId: recipient.id,
                recipientName: 'Asha',
                channels: ['email'],
                since: null,
                itemCount: 1,
                itemsByCategory: [
                  {
                    category: 'Outbreaks and public health',
                    items: [
                      {
                        id: 'item-1',
                        headline: 'Vaccine advisory',
                        summary: 'Guidance',
                        link: 'https://example.test',
                        sourceName: 'Health News',
                        category: 'Outbreaks and public health',
                        publishedAt: null,
                        fetchedAt: '2026-11-04T08:00:00.000Z',
                      },
                    ],
                  },
                ],
              },
            ],
            recipientCount: 1,
            itemCount: 1,
          });
        }
        return jsonResponse(204, {});
      }),
    );

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview what would be sent now' }));
    expect(await screen.findByText('Asha · email')).toBeInTheDocument();
    expect(screen.getByText('Vaccine advisory — Health News')).toBeInTheDocument();
    expect(screen.getByText(/No messages sent/)).toBeInTheDocument();
  });

  it.each([
    { name: 'Mina', role: 'member' },
    { name: 'Admin', role: 'master' },
  ])('lets a $role create, edit, and delete keyword categories', async ({ name, role }) => {
    const account = { ...user, name, role };
    const categoryId = '00000000-0000-4000-8000-000000000040';
    let categories: {
      id: string;
      name: string;
      keywords: string[];
      createdAt: string;
      updatedAt: string;
    }[] = [];
    const calls: [RequestInfo | URL, RequestInit | undefined][] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      calls.push([input, init]);
      if (path === '/api/auth/me') return jsonResponse(200, { user: account });
      if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [] });
      if (path === '/api/keyword-categories' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { name: string; keywords: string[] };
        categories = [
          {
            id: categoryId,
            ...body,
            createdAt: '2026-11-04T08:00:00.000Z',
            updatedAt: '2026-11-04T08:00:00.000Z',
          },
        ];
        return jsonResponse(201, { category: categories[0] });
      }
      if (path === `/api/keyword-categories/${categoryId}` && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { name: string; keywords: string[] };
        categories = categories.map((category) => ({ ...category, ...body }));
        return jsonResponse(200, { category: categories[0] });
      }
      if (path === `/api/keyword-categories/${categoryId}` && init?.method === 'DELETE') {
        categories = [];
        return jsonResponse(204, {});
      }
      if (path === '/api/keyword-categories') return jsonResponse(200, { categories });
      if (path.startsWith('/api/alert-rules')) {
        return jsonResponse(200, { rules: [], page: 1, pageSize: 25, total: 0 });
      }
      return jsonResponse(204, {});
    });
    window.history.pushState({}, '', '/alerts');
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add keyword category' }));
    fireEvent.change(screen.getByLabelText('Category name'), { target: { value: 'Sports' } });
    fireEvent.change(screen.getByLabelText('Keywords or phrases (one per line)'), {
      target: { value: 'cricket\nbasketball' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save keyword category' }));

    const sportsHeading = await screen.findByRole('heading', { name: 'Sports' });
    const sportsCard = sportsHeading.closest('article');
    if (!sportsCard) throw new Error('Created keyword category card was not rendered.');
    expect(sportsCard).toHaveTextContent('Keywords: cricket, basketball');
    expect(calls).toContainEqual([
      '/api/keyword-categories',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'Sports', keywords: ['cricket', 'basketball'] }),
      }),
    ]);

    fireEvent.click(within(sportsCard).getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Category name'), {
      target: { value: 'Community sports' },
    });
    fireEvent.change(screen.getByLabelText('Keywords or phrases (one per line)'), {
      target: { value: 'tennis\nsoccer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save keyword category' }));

    const updatedHeading = await screen.findByRole('heading', { name: 'Community sports' });
    const updatedCard = updatedHeading.closest('article');
    if (!updatedCard) throw new Error('Updated keyword category card was not rendered.');
    expect(updatedCard).toHaveTextContent('Keywords: tennis, soccer');
    expect(calls).toContainEqual([
      `/api/keyword-categories/${categoryId}`,
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Community sports', keywords: ['tennis', 'soccer'] }),
      }),
    ]);

    fireEvent.click(within(updatedCard).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Keyword category deleted.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Community sports' })).not.toBeInTheDocument();

    expect(calls).toContainEqual([
      `/api/keyword-categories/${categoryId}`,
      expect.objectContaining({ method: 'DELETE' }),
    ]);
  });

  it('lets a member open Alerts & Schedule and see their saved rule', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const memberRule = {
      id: '00000000-0000-4000-8000-000000000010',
      kind: 'digest',
      daysOfWeek: [1, 3, 5],
      timeLocal: '09:30',
      timezone: 'Asia/Kolkata',
      topics: ['Hospitals and industry'],
      channels: ['email'],
      active: true,
      createdAt: '2026-11-04T08:00:00.000Z',
    };
    const calls: string[] = [];
    window.history.pushState({}, '', '/alerts');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const path = String(input);
        calls.push(path);
        if (path === '/api/auth/me') return jsonResponse(200, { user: member });
        if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [] });
        if (path.startsWith('/api/alert-rules')) {
          return jsonResponse(200, { rules: [memberRule], page: 1, pageSize: 25, total: 1 });
        }
        return jsonResponse(204, {});
      }),
    );

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Alerts & Schedule' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alerts & Schedule' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Digest · 09:30 Asia/Kolkata' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Topics: Hospitals and industry · Channels: email'),
    ).toBeInTheDocument();
    expect(calls).toContain('/api/alert-rules');
  });

  it('lets a member apply a custom topic to their rule as a category snapshot', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const keywordCategoryId = '00000000-0000-4000-8000-000000000040';
    const memberSet = {
      id: '00000000-0000-4000-8000-000000000030',
      name: 'Mina topics',
      categoryKeys: ['Hospitals and industry'],
      keywordCategoryIds: [keywordCategoryId],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    const emptySet = {
      id: '00000000-0000-4000-8000-000000000031',
      name: 'Empty custom topic',
      categoryKeys: [],
      keywordCategoryIds: [],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    let savedRule: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') return jsonResponse(200, { user: member });
      if (path === '/api/topic-sets') {
        return jsonResponse(200, { topicSets: [memberSet, emptySet] });
      }
      if (path === '/api/keyword-categories') {
        return jsonResponse(200, {
          categories: [
            {
              id: keywordCategoryId,
              name: 'Oncology updates',
              keywords: ['oncology'],
              createdAt: '2026-11-04T08:00:00.000Z',
              updatedAt: '2026-11-04T08:00:00.000Z',
            },
          ],
        });
      }
      if (path.startsWith('/api/alert-rules') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        savedRule = {
          ...body,
          id: '00000000-0000-4000-8000-000000000032',
          createdAt: '2026-11-04T08:00:00.000Z',
        };
        return jsonResponse(201, { rule: savedRule });
      }
      if (path.startsWith('/api/alert-rules')) {
        return jsonResponse(200, {
          rules: savedRule ? [savedRule] : [],
          page: 1,
          pageSize: 25,
          total: savedRule ? 1 : 0,
        });
      }
      return jsonResponse(204, {});
    });
    window.history.pushState({}, '', '/alerts');
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Alerts & Schedule' })).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Mina topics' });
    const emptyTopic = screen
      .getByRole('heading', { name: 'Empty custom topic' })
      .closest('article');
    if (!emptyTopic) throw new Error('Empty custom topic card was not rendered.');
    expect(within(emptyTopic).getByRole('button', { name: 'Apply to current rule' })).toBeEnabled();
    expect(screen.queryByText(/cannot be applied to a rule/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/rules keep a snapshot of the categories you apply/i),
    ).toBeInTheDocument();

    const memberTopic = screen.getByRole('heading', { name: 'Mina topics' }).closest('article');
    if (!memberTopic) throw new Error('Member custom topic card was not rendered.');
    fireEvent.click(within(memberTopic).getByRole('button', { name: 'Apply to current rule' }));
    fireEvent.change(screen.getByLabelText('Local time'), { target: { value: '09:45' } });
    fireEvent.change(screen.getByLabelText('Timezone'), {
      target: { value: 'America/New_York' },
    });
    fireEvent.click(screen.getByLabelText('Sunday'));
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/alert-rules',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            kind: 'digest',
            daysOfWeek: [1, 2, 3, 4, 5, 6],
            timeLocal: '09:45',
            timezone: 'America/New_York',
            topics: ['Hospitals and industry'],
            channels: ['email'],
            active: true,
            keywordCategoryIds: [keywordCategoryId],
            topicSetId: memberSet.id,
          }),
        }),
      );
    });
    expect(
      await screen.findByRole('heading', { name: 'Digest · 09:45 America/New_York' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Topics: Hospitals and industry · Channels: email'),
    ).toBeInTheDocument();
  });

  it('clears the topic reference when rule categories are edited directly', async () => {
    const member = { ...user, name: 'Mina', role: 'member' };
    const keywordCategoryId = '00000000-0000-4000-8000-000000000041';
    const memberSet = {
      id: '00000000-0000-4000-8000-000000000042',
      name: 'Mina topics',
      categoryKeys: ['Hospitals and industry'],
      keywordCategoryIds: [keywordCategoryId],
      createdAt: '2026-11-04T08:00:00.000Z',
      updatedAt: '2026-11-04T08:00:00.000Z',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') return jsonResponse(200, { user: member });
      if (path === '/api/topic-sets') return jsonResponse(200, { topicSets: [memberSet] });
      if (path === '/api/keyword-categories') {
        return jsonResponse(200, {
          categories: [
            {
              id: keywordCategoryId,
              name: 'Oncology updates',
              keywords: ['oncology'],
              createdAt: '2026-11-04T08:00:00.000Z',
              updatedAt: '2026-11-04T08:00:00.000Z',
            },
          ],
        });
      }
      if (path === '/api/alert-rules' && init?.method === 'POST') {
        return jsonResponse(201, {
          rule: {
            ...JSON.parse(String(init.body)),
            id: '00000000-0000-4000-8000-000000000043',
            createdAt: '2026-11-04T08:00:00.000Z',
          },
        });
      }
      if (path.startsWith('/api/alert-rules')) {
        return jsonResponse(200, { rules: [], page: 1, pageSize: 25, total: 0 });
      }
      return jsonResponse(204, {});
    });
    window.history.pushState({}, '', '/alerts');
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const topic = await screen.findByRole('heading', { name: 'Mina topics' });
    const topicCard = topic.closest('article');
    if (!topicCard) throw new Error('Custom topic card was not rendered.');
    fireEvent.click(within(topicCard).getByRole('button', { name: 'Apply to current rule' }));
    fireEvent.click(screen.getByLabelText('Drugs and approvals'));
    fireEvent.click(screen.getByLabelText('Oncology updates'));
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/alert-rules',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            kind: 'digest',
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            timeLocal: '08:00',
            timezone: 'Asia/Kolkata',
            topics: ['Hospitals and industry', 'Drugs and approvals'],
            channels: ['email'],
            active: true,
            keywordCategoryIds: [],
            topicSetId: null,
          }),
        }),
      );
    });
  });

  it('lets a recipient unsubscribe from the public token page', async () => {
    const token = 'a'.repeat(64);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input) === `/api/public/unsubscribe/${token}`) {
        return jsonResponse(200, { status: 'unsubscribed', name: 'Asha' });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.pushState({}, '', `/unsubscribe/${token}`);
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Unsubscribe' }));
    expect(
      await screen.findByRole('heading', { name: 'You are unsubscribed' }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/public/unsubscribe/${token}`,
      expect.objectContaining({ method: 'POST' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('You will no longer receive'),
    );
  });

  it('lets a recipient update topic preferences through the public link', async () => {
    const token = 'b'.repeat(64);
    let topics = ['Outbreaks and public health'];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) === `/api/public/preferences/${token}`) {
        if (init?.method === 'PATCH') {
          topics = (JSON.parse(String(init.body)) as { topics: string[] }).topics;
        }
        return jsonResponse(200, { name: 'Asha', topics });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    window.history.pushState({}, '', `/preferences/${token}`);
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Manage topics' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Uncategorized')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Drugs and approvals'));
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your topic preferences have been saved.',
    );
    expect(topics).toEqual(['Outbreaks and public health', 'Drugs and approvals']);
  });
});
