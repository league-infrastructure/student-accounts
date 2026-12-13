import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AccountAppsCard from '../../client/src/pages/account/AccountAppsCard';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function status(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    problem: null,
    username: 'jane',
    limits: { apps: 3, keys: 10 },
    baseDomain: 'apps.example.org',
    sshHost: 'apps.example.org',
    sshUser: 'deploy',
    apps: [{ id: 1, name: 'cool-app', status: 'active', url: 'https://cool-app.apps.example.org', gitRemote: 'deploy@apps.example.org:cool-app', createdAt: '2026-01-01T00:00:00Z' }],
    keys: [
      { id: 1, label: 'a', keyType: 'ssh-ed25519', bits: null, fingerprint: 'SHA256:x', generated: false, createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null, revokedAt: null },
      { id: 2, label: 'b', keyType: 'ssh-ed25519', bits: null, fingerprint: 'SHA256:y', generated: false, createdAt: '2026-01-01T00:00:00Z', lastUsedAt: null, revokedAt: '2026-02-01T00:00:00Z' },
    ],
    ...overrides,
  };
}

function renderCard(body: unknown) {
  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => body })) as any;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AccountAppsCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AccountAppsCard', () => {
  it('shows app names, URLs, key count and a Manage apps link to /apps', async () => {
    renderCard(status());
    await screen.findByText('cool-app');
    expect(screen.getByText('cool-app')).toBeInTheDocument();
    expect(screen.getByText('https://cool-app.apps.example.org')).toBeInTheDocument();
    expect(screen.getByTestId('apps-card-keys')).toHaveTextContent('1 deploy key');
    expect(screen.getByRole('link', { name: 'Manage apps' })).toHaveAttribute('href', '/apps');
  });

  it('is hidden when not enabled and there are no apps', async () => {
    const { container } = renderCard(status({ enabled: false, problem: 'not_enabled', apps: [], keys: [] }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    expect(container.textContent).toBe('');
  });
});
