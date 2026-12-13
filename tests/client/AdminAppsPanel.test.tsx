import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdminAppsPanel from '../../client/src/pages/admin/AdminAppsPanel';

const APPS = [
  { id: 1, name: 'pong', status: 'active', url: 'https://pong.apps.example.org', createdAt: '2026-01-01T00:00:00Z', owner: { id: 5, username: 'alice1', displayName: 'Alice Smith' } },
  { id: 2, name: 'snake', status: 'disabled', url: 'https://snake.apps.example.org', createdAt: '2026-01-02T00:00:00Z', owner: { id: 6, username: 'bob22', displayName: 'Bob Jones' } },
];

afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ apps: APPS }) })));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <AdminAppsPanel />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('AdminAppsPanel', () => {
  it('lists apps with owner links', async () => {
    setup();
    await screen.findByText('pong');
    expect(screen.getByText('snake')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alice Smith' })).toHaveAttribute('href', '/users/5');
    expect(fetch).toHaveBeenCalledWith('/api/admin/apps');
  });

  it('filters by app name and by owner name', async () => {
    setup();
    await screen.findByText('pong');
    const box = screen.getByLabelText('Filter apps');
    fireEvent.change(box, { target: { value: 'sna' } });
    expect(screen.queryByText('pong')).toBeNull();
    expect(screen.getByText('snake')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'alice' } });
    expect(screen.getByText('pong')).toBeInTheDocument();
    expect(screen.queryByText('snake')).toBeNull();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('No apps.')).toBeInTheDocument();
  });
});
