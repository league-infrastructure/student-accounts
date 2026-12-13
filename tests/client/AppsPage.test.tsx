import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Apps from '../../client/src/pages/Apps';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true });
});

const app = (id: number, name: string) => ({
  id,
  name,
  status: 'active',
  url: `https://${name}.apps.example.org`,
  gitRemote: `deploy@apps.example.org:${name}`,
  createdAt: '2026-01-01T00:00:00Z',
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
    apps: [app(1, 'cool-app'), app(2, 'other-app')],
    keys: [],
    ...overrides,
  };
}

/** Routes fetch by method+url; returns the recorded calls. */
function mockFetch(initial: unknown, extra: Record<string, unknown> = {}) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    if (key in extra) return { ok: true, status: 201, json: async () => extra[key] };
    return { ok: true, status: 200, json: async () => initial };
  });
  globalThis.fetch = fn as any;
  return fn;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Apps />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Apps page', () => {
  it('explains why Apps is unavailable', async () => {
    mockFetch(status({ enabled: false, problem: 'not_enabled' }));
    const first = renderPage();
    await waitFor(() => expect(screen.getByTestId('apps-disabled')).toHaveTextContent('Ask an instructor to enable Apps for you'));
    first.unmount();

    mockFetch(status({ enabled: false, problem: 'no_username' }));
    renderPage();
    await waitFor(() => expect(screen.getByTestId('apps-disabled')).toHaveTextContent('Ask an instructor to set your username'));
  });

  it('lists apps with URL and git remote', async () => {
    mockFetch(status());
    renderPage();
    await waitFor(() => expect(screen.getByTestId('app-row-cool-app')).toBeInTheDocument());
    const row = screen.getByTestId('app-row-cool-app');
    expect(row).toHaveTextContent('https://cool-app.apps.example.org');
    expect(row).toHaveTextContent('deploy@apps.example.org:cool-app');
    expect(screen.getByTestId('apps-count')).toHaveTextContent('2 of 3 apps');
  });

  it('validates the app name live and previews the URL', async () => {
    mockFetch(status());
    renderPage();
    const input = await screen.findByLabelText('New app name');
    fireEvent.change(input, { target: { value: '-bad' } });
    expect(screen.getByTestId('app-name-error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create app' })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'good-name' } });
    expect(screen.queryByTestId('app-name-error')).toBeNull();
    expect(screen.getByTestId('app-name-preview')).toHaveTextContent('https://good-name.apps.example.org');
    expect(screen.getByRole('button', { name: 'Create app' })).toBeEnabled();
  });

  it('disables creating at the limit', async () => {
    mockFetch(status({ apps: [app(1, 'a1'), app(2, 'a2'), app(3, 'a3')] }));
    renderPage();
    await waitFor(() => expect(screen.getByTestId('apps-count')).toHaveTextContent('3 of 3 apps'));
    expect(screen.getByLabelText('New app name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create app' })).toBeDisabled();
  });

  it('confirms before deleting an app', async () => {
    const fn = mockFetch(status());
    renderPage();
    const row = await screen.findByTestId('app-row-cool-app');
    fireEvent.click(row.querySelector('button:last-of-type') as HTMLElement);
    expect(screen.getByText(/goes offline within 5 minutes/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).pop() as HTMLElement);
    await waitFor(() =>
      expect(fn).toHaveBeenCalledWith('/api/account/apps/1', expect.objectContaining({ method: 'DELETE' })),
    );
  });

  it('generate shows the private key modal once and closes it', async () => {
    const fn = mockFetch(status(), {
      'POST /api/account/apps/keys/generate': {
        key: { id: 9 },
        privateKey: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
        filename: 'league-apps_ed25519',
      },
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Generate a key for me' }));
    await waitFor(() => expect(screen.getByText('Your private deploy key')).toBeInTheDocument());
    expect((document.getElementById('secret-value') as HTMLTextAreaElement).value).toContain('BEGIN OPENSSH PRIVATE KEY');
    expect(screen.getByTestId('download-private-key')).toBeInTheDocument();
    expect(screen.getByText(/once only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Your private deploy key')).toBeNull();
    expect(fn).toHaveBeenCalledWith('/api/account/apps/keys/generate', expect.objectContaining({ method: 'POST' }));
    expect(document.body.textContent).not.toContain('BEGIN OPENSSH PRIVATE KEY');
  });

  it('setup blocks use the selected app, ssh host and IdentitiesOnly', async () => {
    mockFetch(status());
    renderPage();
    await screen.findByTestId('apps-setup');
    expect(screen.getByTestId('apps-setup-git')).toHaveTextContent('git remote add apps deploy@apps.example.org:cool-app');
    expect(screen.getByTestId('apps-setup-ssh-config')).toHaveTextContent('Host apps.example.org');
    expect(screen.getByTestId('apps-setup-ssh-config')).toHaveTextContent('IdentitiesOnly yes');
    expect(screen.getByTestId('apps-setup-compose')).toHaveTextContent('cool-app.apps.example.org');

    fireEvent.change(screen.getByLabelText('App'), { target: { value: 'other-app' } });
    expect(screen.getByTestId('apps-setup-git')).toHaveTextContent('deploy@apps.example.org:other-app');
    expect(screen.getByTestId('apps-setup-compose')).toHaveTextContent('other-app.apps.example.org');
  });

  it('uses a placeholder app name when there are no apps', async () => {
    mockFetch(status({ apps: [] }));
    renderPage();
    await screen.findByTestId('apps-setup');
    expect(screen.getByTestId('apps-setup-git')).toHaveTextContent('apps.example.org:my-app');
  });
});
