import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AppLayout from '../../client/src/components/AppLayout';

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

function withQueryClient(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

/* ---- Mock useAuth ---- */

const mockLogout = vi.fn();

const mockUseAuth = vi.fn(() => ({
  user: {
    id: 1,
    email: 'student@example.com',
    displayName: 'Jane Student',
    role: 'USER',
    avatarUrl: null,
    provider: null,
    providerId: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  loading: false,
  logout: mockLogout,
}));

vi.mock('../../client/src/context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

/* ---- User factories ---- */

function makeStudentUser(overrides = {}) {
  return {
    id: 1,
    email: 'student@example.com',
    displayName: 'Jane Student',
    role: 'USER',
    avatarUrl: null,
    provider: null,
    providerId: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeStaffUser(overrides = {}) {
  return {
    id: 2,
    email: 'staff@example.com',
    displayName: 'Staff User',
    role: 'STAFF',
    avatarUrl: null,
    provider: null,
    providerId: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeAdminUser(overrides = {}) {
  return {
    id: 3,
    email: 'admin@example.com',
    displayName: 'Admin User',
    role: 'ADMIN',
    avatarUrl: null,
    provider: null,
    providerId: null,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
  };
}

/* ---- Account data factories ---- */

function makeAccountData(overrides: {
  externalAccounts?: { type: string }[];
  llmProxyEnabled?: boolean;
  approvalStatus?: 'approved' | 'pending';
  allowsOauthClient?: boolean;
  allowsLlmProxy?: boolean;
  allowsLeagueAccount?: boolean;
} = {}) {
  return {
    profile: {
      id: 1,
      email: 'student@example.com',
      displayName: 'Jane Student',
      role: 'USER',
      llmProxyEnabled: overrides.llmProxyEnabled ?? false,
      approvalStatus: overrides.approvalStatus ?? 'approved',
      allowsOauthClient: overrides.allowsOauthClient ?? false,
      allowsLlmProxy: overrides.allowsLlmProxy ?? false,
      allowsLeagueAccount: overrides.allowsLeagueAccount ?? false,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    },
    externalAccounts: overrides.externalAccounts ?? [],
    oauthClients: [],
  };
}

/* ---- Fetch mock helpers ---- */

const originalFetch = globalThis.fetch;

function mockFetchWithAccount(accountData: ReturnType<typeof makeAccountData>) {
  (globalThis as unknown as { fetch: typeof fetch }).fetch = vi.fn().mockImplementation(
    (url: string) => {
      if (url === '/api/account') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(accountData),
        });
      }
      // health endpoint used by AppLayout
      if (url === '/api/health') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ appName: 'Test App' }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    },
  );
}

function resetFetch() {
  globalThis.fetch = originalFetch;
}

/* ---- Render helpers ---- */

function renderLayout(initialPath = '/') {
  return render(
    withQueryClient(
      <MemoryRouter initialEntries={[initialPath]}>
        <AppLayout />
      </MemoryRouter>,
    ),
  );
}

/* ------------------------------------------------------------------ */
/*  Tests                                                               */
/* ------------------------------------------------------------------ */

describe('AppLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset to default student user
    mockUseAuth.mockReturnValue({
      user: makeStudentUser(),
      loading: false,
      logout: mockLogout,
    });
  });

  afterEach(() => {
    resetFetch();
  });

  /* ---------------------------------------------------------------- */
  /*  Student role                                                      */
  /* ---------------------------------------------------------------- */

  describe('student role', () => {
    it('does NOT see OAuth Clients in the sidebar without the allowsOauthClient permission', () => {
      renderLayout();
      expect(screen.queryByText('OAuth Clients')).not.toBeInTheDocument();
    });

    it('sees OAuth Clients in the sidebar when allowsOauthClient is true', async () => {
      mockFetchWithAccount(makeAccountData({ allowsOauthClient: true }));
      renderLayout();
      await waitFor(() => {
        expect(screen.getByText('OAuth Clients')).toBeInTheDocument();
      });
    });

    it('sees About in the bottom nav', () => {
      renderLayout();
      expect(screen.getByText('About')).toBeInTheDocument();
    });

    it('has no Account item in the nav; the user area links to /account', () => {
      renderLayout();
      const nav = document.querySelector('nav')!;
      const navLinks = Array.from(nav.querySelectorAll('a'));
      expect(navLinks.find((a) => a.textContent === 'Account')).toBeUndefined();
      expect(screen.getByText('Jane Student').closest('a')).toHaveAttribute('href', '/account');
    });

    it('does not see Services in the sidebar', () => {
      renderLayout();
      expect(screen.queryByRole('link', { name: /^Services$/i })).not.toBeInTheDocument();
    });

    it('does not see Users or Groups', () => {
      renderLayout();
      expect(screen.queryByText('Users')).not.toBeInTheDocument();
      expect(screen.queryByText('Groups')).not.toBeInTheDocument();
    });

    it('does not see Admin group', () => {
      renderLayout();
      expect(screen.queryByText('Admin')).not.toBeInTheDocument();
    });

    it('does not see Dashboard', () => {
      renderLayout();
      expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    });

    it('does not see Sync', () => {
      renderLayout();
      expect(screen.queryByText('Sync')).not.toBeInTheDocument();
    });

    it('does not see Claude Code when account has no claude ExternalAccount', async () => {
      mockFetchWithAccount(makeAccountData({ externalAccounts: [] }));
      renderLayout();
      await waitFor(() => {
        expect(screen.queryByText('Claude Code')).not.toBeInTheDocument();
      });
    });

    it('sees Claude Code when account data includes a claude ExternalAccount', async () => {
      mockFetchWithAccount(makeAccountData({ externalAccounts: [{ type: 'claude' }] }));
      renderLayout();
      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });
    });

    it('does not see LLM Proxy when llmProxyEnabled is false', async () => {
      mockFetchWithAccount(makeAccountData({ llmProxyEnabled: false }));
      renderLayout();
      await waitFor(() => {
        expect(screen.queryByText('LLM Proxy')).not.toBeInTheDocument();
      });
    });

    it('sees LLM Proxy when llmProxyEnabled is true', async () => {
      mockFetchWithAccount(makeAccountData({ llmProxyEnabled: true }));
      renderLayout();
      await waitFor(() => {
        expect(screen.getByText('LLM Proxy')).toBeInTheDocument();
      });
    });
  });

  /* ---------------------------------------------------------------- */
  /*  Pending approval (student)                                        */
  /* ---------------------------------------------------------------- */

  describe('pending-approval student', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({
        user: makeStudentUser(),
        loading: false,
        logout: mockLogout,
      });
    });

    it('shows no nav items and no About, but keeps the account link and Log out', async () => {
      mockFetchWithAccount(makeAccountData({ approvalStatus: 'pending' }));
      renderLayout();

      await waitFor(() => expect(screen.queryByText('About')).not.toBeInTheDocument());
      const nav = document.querySelector('nav')!;
      const links = Array.from(nav.querySelectorAll('a'));
      // Only the user-area link to /account remains.
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/account']);
      expect(screen.getByText('Log out')).toBeInTheDocument();
    });
  });

  /* ---------------------------------------------------------------- */
  /*  Staff role                                                        */
  /* ---------------------------------------------------------------- */

  describe('staff role', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({
        user: makeStaffUser(),
        loading: false,
        logout: mockLogout,
      });
    });

    it('sees OAuth Clients', () => {
      renderLayout();
      expect(screen.getByText('OAuth Clients')).toBeInTheDocument();
    });

    it('does not see Users or Groups (admin-only)', () => {
      renderLayout();
      expect(screen.queryByText('Users')).not.toBeInTheDocument();
      expect(screen.queryByText('Groups')).not.toBeInTheDocument();
    });

    it('does not see Admin group', () => {
      renderLayout();
      expect(screen.queryByText('Admin')).not.toBeInTheDocument();
    });

    it('does not see Dashboard (admin-only flat item)', () => {
      renderLayout();
      expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    });

    it('does not see Sync (admin-only)', () => {
      renderLayout();
      expect(screen.queryByText('Sync')).not.toBeInTheDocument();
    });
  });

  /* ---------------------------------------------------------------- */
  /*  Admin role                                                        */
  /* ---------------------------------------------------------------- */

  describe('admin role', () => {
    beforeEach(() => {
      mockUseAuth.mockReturnValue({
        user: makeAdminUser(),
        loading: false,
        logout: mockLogout,
      });
    });

    it('sees Dashboard, Users, Groups as the first three nav links', () => {
      renderLayout();
      const nav = document.querySelector('nav')!;
      const labels = Array.from(nav.querySelectorAll('a')).map((a) => a.textContent);
      expect(labels.slice(0, 3)).toEqual(['Dashboard', 'Users', 'Groups']);
      expect(screen.getByText('Users').closest('a')).toHaveAttribute('href', '/admin/users');
      expect(screen.getByText('Groups').closest('a')).toHaveAttribute('href', '/groups');
      expect(screen.queryByText('User Management')).not.toBeInTheDocument();
    });

    it('sees OAuth Clients and Sync only inside the Admin group', async () => {
      renderLayout();
      expect(screen.queryByText('OAuth Clients')).not.toBeInTheDocument();
      expect(screen.queryByText('Sync')).not.toBeInTheDocument();
      fireEvent.click(screen.getByText('Admin'));
      await waitFor(() => {
        expect(screen.getByText('OAuth Clients').closest('a')).toHaveAttribute('href', '/oauth-clients');
        expect(screen.getByText('Sync').closest('a')).toHaveAttribute('href', '/sync');
      });
    });

    it('shows all 10 Admin group children after expanding the group', async () => {
      renderLayout();
      fireEvent.click(screen.getByText('Admin'));
      await waitFor(() => {
        for (const label of [
          'OAuth Clients', 'Sync', 'Audit Log', 'Environment', 'Database',
          'Configuration', 'Logs', 'Sessions', 'Scheduled Jobs', 'Import/Export',
        ]) {
          expect(screen.getByText(label)).toBeInTheDocument();
        }
      });
    });
  });

  /* ---------------------------------------------------------------- */
  /*  No-morph invariant                                                */
  /* ---------------------------------------------------------------- */

  describe('no-morph invariant', () => {
    it('admin sidebar at /admin/env shows same items as at / (no Back to App, no morph)', () => {
      // At /admin/env the Admin group auto-expands (child active).
      mockUseAuth.mockReturnValue({
        user: makeAdminUser(),
        loading: false,
        logout: mockLogout,
      });

      render(
        withQueryClient(
          <MemoryRouter initialEntries={['/admin/env']}>
            <AppLayout />
          </MemoryRouter>,
        ),
      );

      // All normal sidebar items are still present — sidebar did not swap
      expect(screen.getByText('OAuth Clients')).toBeInTheDocument();
      expect(screen.getByText('Users')).toBeInTheDocument();
      expect(screen.getByText('Dashboard')).toBeInTheDocument();
      expect(screen.getByText('Sync')).toBeInTheDocument();
      expect(screen.getByText('Admin')).toBeInTheDocument();
      expect(screen.getByText('About')).toBeInTheDocument();

      // No "Back to App" link
      expect(screen.queryByText(/Back to App/i)).not.toBeInTheDocument();
    });

    it('admin sidebar shows admin-ops children (auto-expanded) at /admin/env without hiding other items', () => {
      mockUseAuth.mockReturnValue({
        user: makeAdminUser(),
        loading: false,
        logout: mockLogout,
      });

      render(
        withQueryClient(
          <MemoryRouter initialEntries={['/admin/env']}>
            <AppLayout />
          </MemoryRouter>,
        ),
      );

      // Admin group children auto-expand because /admin/env is a child route
      expect(screen.getByText('Environment')).toBeInTheDocument();
      expect(screen.getByText('Database')).toBeInTheDocument();
      expect(screen.getByText('Audit Log')).toBeInTheDocument();

      // Normal non-admin items still present (no morph hiding them)
      expect(screen.getByText('OAuth Clients')).toBeInTheDocument();
      expect(screen.getByText('Dashboard')).toBeInTheDocument();
      expect(screen.getByText('Sync')).toBeInTheDocument();
    });
  });

  /* ---------------------------------------------------------------- */
  /*  User area / dropdown                                              */
  /* ---------------------------------------------------------------- */

  describe('user area and bottom nav', () => {
    it('displays the user display name', () => {
      renderLayout();
      expect(screen.getByText('Jane Student')).toBeInTheDocument();
    });

    it('renders the Outlet content area (main element exists)', () => {
      renderLayout();
      expect(document.querySelector('main')).toBeInTheDocument();
    });

    it('does not show impersonation banner when not impersonating', () => {
      renderLayout();
      expect(screen.queryByText(/Viewing as/i)).not.toBeInTheDocument();
    });

    it('shows impersonation banner when user.impersonating is true', () => {
      mockUseAuth.mockReturnValue({
        user: makeAdminUser({
          impersonating: true,
          displayName: 'Target User',
          realAdmin: { id: '1', displayName: 'Real Admin' },
        }),
        loading: false,
        logout: mockLogout,
      });

      renderLayout();
      expect(screen.getByText(/Viewing as Target User/i)).toBeInTheDocument();
      expect(screen.getByText(/real admin: Real Admin/i)).toBeInTheDocument();
    });

    it('does not show impersonation banner when impersonating is false', () => {
      mockUseAuth.mockReturnValue({
        user: makeAdminUser({ impersonating: false }),
        loading: false,
        logout: mockLogout,
      });

      renderLayout();
      expect(screen.queryByText(/Viewing as/i)).not.toBeInTheDocument();
    });

    it('shows "Log out" in the bottom nav, above About, when not impersonating', () => {
      renderLayout();
      const logout = screen.getByText('Log out');
      const about = screen.getByText('About');
      expect(logout.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByText('Stop impersonating')).not.toBeInTheDocument();
    });

    it('calls logout when "Log out" is clicked', async () => {
      renderLayout();
      fireEvent.click(screen.getByText('Log out'));
      await waitFor(() => expect(mockLogout).toHaveBeenCalled());
    });

    it('shows "Stop impersonating" instead of "Log out" when impersonating', () => {
      mockUseAuth.mockReturnValue({
        user: makeAdminUser({
          impersonating: true,
          displayName: 'Target User',
          realAdmin: { id: '1', displayName: 'Real Admin' },
        }),
        loading: false,
        logout: mockLogout,
      });

      renderLayout();
      expect(screen.getByText('Stop impersonating')).toBeInTheDocument();
      expect(screen.queryByText('Log out')).not.toBeInTheDocument();
    });

    it('calls stop-impersonating endpoint and reloads when "Stop impersonating" is clicked', async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: true });
      const mockReload = vi.fn();
      vi.stubGlobal('fetch', mockFetch);
      Object.defineProperty(window, 'location', {
        value: { ...window.location, reload: mockReload },
        writable: true,
      });

      mockUseAuth.mockReturnValue({
        user: makeAdminUser({
          impersonating: true,
          displayName: 'Target User',
          realAdmin: { id: '1', displayName: 'Real Admin' },
        }),
        loading: false,
        logout: mockLogout,
      });

      renderLayout();
      const stopBtn = screen.getByText('Stop impersonating');
      fireEvent.click(stopBtn);

      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith(
          '/api/admin/stop-impersonating',
          { method: 'POST' },
        );
        expect(mockReload).toHaveBeenCalled();
      });

      vi.unstubAllGlobals();
    });
  });
});

/* ------------------------------------------------------------------ */
/*  AppLayout — loading to resolved transition (hook-order regression) */
/* ------------------------------------------------------------------ */

describe('AppLayout — loading to resolved transition', () => {
  afterEach(() => {
    resetFetch();
  });

  it('renders sidebar after auth resolves without hook-order errors', async () => {
    // Return a 403 for /api/account so the query errors silently rather than
    // hanging — we are only testing the nav render, not account data.
    (globalThis as unknown as { fetch: typeof fetch }).fetch = vi.fn().mockImplementation(
      (url: string) => {
        if (url === '/api/account') {
          return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: 'Forbidden' }) });
        }
        if (url === '/api/health') {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ appName: 'Test App' }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      },
    );

    // Phase 1: auth is still loading — useAuth returns loading: true, user: null.
    mockUseAuth.mockReturnValue({ user: null, loading: true, logout: vi.fn() });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    const AppLayoutWrapper = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <AppLayout />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const { rerender } = render(<AppLayoutWrapper />);

    // Loading spinner must be visible and sidebar must not yet be present.
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
    expect(screen.queryByText('Jane Student')).not.toBeInTheDocument();

    // Phase 2: auth resolved — update the mock before rerendering so every
    // call to useAuth() in the next render cycle returns the resolved value.
    mockUseAuth.mockReturnValue({
      user: makeStudentUser(),
      loading: false,
      logout: vi.fn(),
    });

    rerender(<AppLayoutWrapper />);

    // The sidebar user area should now be visible.  If the useQuery
    // was placed AFTER the conditional early return (the regression), React
    // would throw "Rendered more hooks than during the previous render" and
    // this await would never resolve — the test fails loudly.
    await waitFor(() => {
      expect(screen.getByText('Jane Student').closest('a')).toHaveAttribute('href', '/account');
    });
  });
});

/* ------------------------------------------------------------------ */
/*  hasStaffAccess unit tests (retained from previous test file)       */
/* ------------------------------------------------------------------ */

import { hasStaffAccess } from '../../client/src/lib/roles';

describe('hasStaffAccess', () => {
  it("returns true for 'staff'", () => {
    expect(hasStaffAccess('staff')).toBe(true);
  });

  it("returns true for 'admin' (lowercase)", () => {
    expect(hasStaffAccess('admin')).toBe(true);
  });

  it("returns true for 'STAFF' (uppercase, from server serialization)", () => {
    expect(hasStaffAccess('STAFF')).toBe(true);
  });

  it("returns true for 'ADMIN' (uppercase, from server serialization)", () => {
    expect(hasStaffAccess('ADMIN')).toBe(true);
  });

  it("returns false for 'student'", () => {
    expect(hasStaffAccess('student')).toBe(false);
  });

  it('returns false for undefined', () => {
    expect(hasStaffAccess(undefined)).toBe(false);
  });
});
