import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const sourceOne = {
  id: '00000000-0000-4000-8000-000000000010',
  name: 'Owner source',
};
const sourceLaterPage = {
  id: '00000000-0000-4000-8000-000000000011',
  name: 'Later owner source',
};

beforeEach(() => {
  window.history.pushState({}, '', '/alerts');
});

afterEach(() => vi.unstubAllGlobals());

describe('AlertsPage source selection', () => {
  it('loads all owner source pages, submits selections, and labels saved rules', async () => {
    let savedRule: Record<string, unknown> | null = null;
    let submitted: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === '/api/auth/me') {
        return jsonResponse(200, {
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Mina',
            role: 'member',
          },
        });
      }
      if (path === '/api/keyword-categories') return jsonResponse(200, { categories: [] });
      if (path.startsWith('/api/sources')) {
        const secondPage = path.includes('page=2');
        return jsonResponse(200, {
          sources: secondPage ? [sourceLaterPage] : [sourceOne],
          page: secondPage ? 2 : 1,
          pageSize: 25,
          total: 26,
        });
      }
      if (path === '/api/alert-rules' && init?.method === 'POST') {
        submitted = JSON.parse(String(init.body));
        savedRule = {
          ...(submitted ?? {}),
          id: '00000000-0000-4000-8000-000000000020',
          topicSetId: null,
          keywordCategoryIds: [],
          createdAt: '2026-11-04T08:00:00.000Z',
        };
        return jsonResponse(201, { rule: savedRule });
      }
      if (path === '/api/alert-rules') {
        return jsonResponse(200, {
          rules: savedRule ? [savedRule] : [],
          page: 1,
          pageSize: 25,
          total: savedRule ? 1 : 0,
        });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    const laterSource = await screen.findByLabelText('Later owner source');
    fireEvent.click(laterSource);
    expect(await screen.findByLabelText('Owner source')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

    await waitFor(() => expect(submitted).not.toBeNull());
    expect(submitted).toMatchObject({ sourceIds: [sourceLaterPage.id] });
    expect(await screen.findByText('Reads from: Later owner source')).toBeInTheDocument();
  });

  it('shows all owner sources for rules without selected sources', async () => {
    const savedRule = {
      id: '00000000-0000-4000-8000-000000000020',
      kind: 'digest',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      timeLocal: '08:00',
      timezone: 'Asia/Kolkata',
      topicSetId: null,
      topics: [],
      keywordCategoryIds: [],
      sourceIds: [],
      channels: ['email'],
      active: true,
      sendNoNews: true,
      createdAt: '2026-11-04T08:00:00.000Z',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path === '/api/auth/me') {
        return jsonResponse(200, {
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Mina',
            role: 'member',
          },
        });
      }
      if (path === '/api/keyword-categories') return jsonResponse(200, { categories: [] });
      if (path.startsWith('/api/sources')) {
        return jsonResponse(200, { sources: [sourceOne], page: 1, pageSize: 25, total: 1 });
      }
      if (path === '/api/alert-rules') {
        return jsonResponse(200, { rules: [savedRule], page: 1, pageSize: 25, total: 1 });
      }
      return jsonResponse(204, {});
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    expect(await screen.findByText('Reads from: All your sources')).toBeInTheDocument();
  });
});
