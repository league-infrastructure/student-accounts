import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UserAppsCard, { type AdminUserApps } from '../../client/src/pages/admin/UserAppsCard';

const DATA: AdminUserApps = {
  allowsApps: true,
  enabled: true,
  problem: null,
  apps: [
    { id: 1, name: 'pong', status: 'active', url: 'https://pong.apps.example.org', createdAt: '2026-01-01T00:00:00Z' },
    { id: 2, name: 'snake', status: 'disabled', url: 'https://snake.apps.example.org', createdAt: '2026-01-02T00:00:00Z' },
  ],
  keys: [
    { id: 10, label: 'laptop', keyType: 'ssh-ed25519', fingerprint: 'SHA256:abc', createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null, revokedAt: null },
    { id: 11, label: 'old', keyType: 'ssh-rsa', fingerprint: 'SHA256:def', createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null, revokedAt: '2026-02-01T00:00:00Z' },
  ],
};

let calls: { url: string; method: string; body: any }[] = [];

function setup(data: AdminUserApps = DATA) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: any, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url: String(input), method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'GET') return { ok: true, status: 200, json: async () => data };
      return { ok: true, status: method === 'DELETE' ? 204 : 200, json: async () => ({}) };
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <UserAppsCard userId={7} />
    </QueryClientProvider>,
  );
}
const writes = () => calls.filter((c) => c.method !== 'GET');

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('UserAppsCard', () => {
  it('renders the apps and keys tables', async () => {
    setup();
    await screen.findByTestId('apps-table');
    expect(calls[0].url).toBe('/api/admin/users/7/apps');
    expect(screen.getByText('pong')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'pong.apps.example.org' })).toHaveAttribute('href', 'https://pong.apps.example.org');
    const keys = screen.getByTestId('keys-table');
    expect(within(keys).getByText('SHA256:abc')).toBeInTheDocument();
    // Only the live key can be revoked.
    expect(within(keys).getAllByRole('button', { name: 'Revoke' })).toHaveLength(1);
    expect(screen.queryByTestId('apps-problem')).toBeNull();
  });

  it('Disable PATCHes status disabled; Enable PATCHes active', async () => {
    setup();
    await screen.findByTestId('apps-table');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ url: '/api/admin/apps/1', method: 'PATCH', body: { status: 'disabled' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]).toMatchObject({ url: '/api/admin/apps/2', method: 'PATCH', body: { status: 'active' } });
  });

  it('Delete confirms then DELETEs the app', async () => {
    setup();
    await screen.findByTestId('apps-table');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    expect(writes()).toHaveLength(0);
    const dialog = screen.getByText('Delete pong?').closest('div')!.parentElement!;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ url: '/api/admin/apps/1', method: 'DELETE' });
  });

  it('Revoke confirms then DELETEs the deploy key', async () => {
    setup();
    await screen.findByTestId('keys-table');
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect(writes()).toHaveLength(0);
    const dialog = screen.getByText('Revoke laptop?').closest('div')!.parentElement!;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ url: '/api/admin/deploy-keys/10', method: 'DELETE' });
  });

  it('shows the access problem pointing to the Access panel', async () => {
    setup({ allowsApps: false, enabled: false, problem: 'not_enabled', apps: [], keys: [] });
    const note = await screen.findByTestId('apps-problem');
    expect(note).toHaveTextContent(/Access panel/);
    expect(screen.getByText('No apps.')).toBeInTheDocument();
  });
});
