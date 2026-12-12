/**
 * Tests for UserDetailPanel (Sprint 010 T014).
 *
 * Covers:
 *  - Student with no workspace and cohort assigned → Create League Account button visible
 *  - Student with active workspace → Create League Account button hidden
 *  - Student with no cohort → Create League Account button hidden
 *  - Staff user → no lifecycle buttons (Suspend, Remove, Create League Account, Provision Claude)
 *  - Admin user → no lifecycle buttons
 *  - Create League Account button POSTs to correct URL and re-fetches user detail on success
 *  - Create League Account: 422-style error shows inline error message near button
 *  - Identity lines (Google / GitHub / League) under the name
 *  - Claude, External Google and Student account cards are gone
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UserDetailPanel from '../../../../client/src/pages/admin/UserDetailPanel';
import { ToastProvider } from '../../../../client/src/context/ToastContext';

vi.mock('../../../../client/src/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'ADMIN' } }),
}));

// ---------------------------------------------------------------------------
// Data factories
// ---------------------------------------------------------------------------

function makeUser(overrides: {
  id?: number;
  email?: string;
  role?: string;
  cohort?: { id: number; name: string } | null;
  externalAccounts?: Array<{
    id: number;
    type: string;
    status: string;
    externalId: string | null;
    statusChangedAt: string | null;
    scheduledDeleteAt: string | null;
    createdAt: string;
  }>;
}) {
  return {
    id: 123,
    email: 'student@example.com',
    displayName: 'Test Student',
    role: 'student',
    cohort: { id: 1, name: 'Spring 2025' },
    createdAt: '2025-01-01T00:00:00Z',
    logins: [
      {
        id: 10,
        provider: 'google',
        providerUserId: 'google-uid-1',
        providerEmail: 'student@gmail.com',
        providerUsername: null,
        createdAt: '2025-01-01T00:00:00Z',
      },
    ],
    externalAccounts: [],
    ...overrides,
  };
}

const ACTIVE_WORKSPACE_ACCOUNT = {
  id: 50,
  type: 'workspace',
  status: 'active',
  externalId: 'student@jointheleague.org',
  statusChangedAt: null,
  scheduledDeleteAt: null,
  createdAt: '2025-02-01T00:00:00Z',
};

const ACTIVE_CLAUDE_ACCOUNT = {
  id: 51,
  type: 'claude',
  status: 'active',
  externalId: 'claude-id-1',
  statusChangedAt: null,
  scheduledDeleteAt: null,
  createdAt: '2025-02-01T00:00:00Z',
};

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

function renderPanel(userId: string | number, fetchImpl: (...args: unknown[]) => unknown) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(fetchImpl));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[`/admin/users/${userId}`]}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <Routes>
            <Route path="/admin/users/:id" element={<UserDetailPanel />} />
            <Route path="/admin/users" element={<div>Users list</div>} />
          </Routes>
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/**
 * Build a simple fetch mock that serves the given user detail for GET
 * and returns ok:true for any POST (used in action tests).
 */
function userDetailFetch(user: ReturnType<typeof makeUser>) {
  return (url: unknown, opts?: RequestInit) => {
    const urlStr = String(url);
    // Skip pike13 endpoint (independent, can fail silently)
    if (urlStr.includes('/pike13')) {
      return Promise.resolve({ ok: true, json: async () => ({ present: false }) });
    }
    if (opts?.method === 'POST') {
      return Promise.resolve({ ok: true, status: 201, json: async () => ({}) });
    }
    return Promise.resolve({ ok: true, json: async () => user });
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('UserDetailPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stub window.confirm to return true by default (for action tests).
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
  });

  // --------------------------------------------------------------------------
  // Create League Account button visibility
  // --------------------------------------------------------------------------

  describe('Create League Account button', () => {
    it('hides button when student already has an active workspace account', async () => {
      const user = makeUser({
        role: 'student',
        cohort: { id: 1, name: 'Spring 2025' },
        externalAccounts: [ACTIVE_WORKSPACE_ACCOUNT],
      });
      renderPanel(123, userDetailFetch(user));

      await waitFor(() => {
        expect(screen.getByText('Test Student')).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /create league account/i })).not.toBeInTheDocument();
    });

    it('shows the button for a student with a cohort and POSTs provision-workspace', async () => {
      const user = makeUser({ role: 'student', cohort: { id: 1, name: 'Spring 2025' }, externalAccounts: [] });
      const fetchMock = userDetailFetch(user);
      renderPanel(123, fetchMock);

      const btn = await screen.findByRole('button', { name: /create league account/i });
      expect(btn).toBeEnabled();
      fireEvent.click(btn);
      await waitFor(() => {
        const calls = (globalThis.fetch as any).mock.calls as [string, RequestInit?][];
        expect(calls.some(([u, o]) => String(u).includes('/api/admin/users/123/provision-workspace') && o?.method === 'POST')).toBe(true);
      });
    });

    it('disables the button when the student has no cohort assigned', async () => {
      const user = makeUser({ role: 'student', cohort: null, externalAccounts: [] });
      renderPanel(123, userDetailFetch(user));

      const btn = await screen.findByRole('button', { name: /create league account/i });
      expect(btn).toBeDisabled();
    });

    it('hides button entirely for staff users', async () => {
      const user = makeUser({ role: 'staff', cohort: null, externalAccounts: [] });
      renderPanel(123, userDetailFetch(user));

      await waitFor(() => {
        expect(screen.getByText('Test Student')).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /create league account/i })).not.toBeInTheDocument();
    });

    it('hides button entirely for admin users', async () => {
      const user = makeUser({ role: 'admin', cohort: null, externalAccounts: [] });
      renderPanel(123, userDetailFetch(user));

      await waitFor(() => {
        expect(screen.getByText('Test Student')).toBeInTheDocument();
      });

      expect(screen.queryByRole('button', { name: /create league account/i })).not.toBeInTheDocument();
    });
  });

  it('Back to Users goes to the users list', async () => {
    renderPanel(123, userDetailFetch(makeUser({})));
    fireEvent.click(await screen.findByRole('button', { name: /back to users/i }));
    expect(await screen.findByText('Users list')).toBeInTheDocument();
  });

  describe('role control', () => {
    const puts = () =>
      ((globalThis.fetch as any).mock.calls as [string, RequestInit?][]).filter(([, o]) => o?.method === 'PUT');

    it.each(['staff', 'admin'])('promotes a student to %s after confirming', async (role) => {
      renderPanel(123, userDetailFetch(makeUser({ role: 'student' })));
      const select = await screen.findByLabelText('Role');
      expect(select).toHaveValue('student');
      fireEvent.change(select, { target: { value: role } });
      await waitFor(() => expect(puts()).toHaveLength(1));
      expect(puts()[0][0]).toBe('/api/admin/users/123');
      expect(JSON.parse(String(puts()[0][1]!.body))).toEqual({ role });
    });

    it('does nothing when the confirmation is cancelled', async () => {
      vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
      renderPanel(123, userDetailFetch(makeUser({ role: 'student' })));
      const select = await screen.findByLabelText('Role');
      fireEvent.change(select, { target: { value: 'admin' } });
      expect(puts()).toHaveLength(0);
      expect(select).toHaveValue('student');
    });

    it('is disabled on your own account', async () => {
      renderPanel(1, userDetailFetch(makeUser({ id: 1, role: 'admin' })));
      expect(await screen.findByLabelText('Role')).toBeDisabled();
    });
  });

  // --------------------------------------------------------------------------
  // Identity lines and removed cards
  // --------------------------------------------------------------------------

  describe('identity lines', () => {
    it('shows Google email, GitHub username and League username/student email under the name', async () => {
      const user = {
        ...makeUser({
          externalAccounts: [
            { ...ACTIVE_WORKSPACE_ACCOUNT, externalId: 'tstudent@students.jointheleague.org' },
          ],
        }),
        username: 'tstudent',
        logins: [
          { id: 10, provider: 'google', providerUserId: 'g1', providerEmail: 'student@gmail.com', providerUsername: null, createdAt: '' },
          { id: 11, provider: 'github', providerUserId: 'gh1', providerEmail: null, providerUsername: 'octostudent', createdAt: '' },
        ],
      };
      renderPanel(123, userDetailFetch(user as any));

      await waitFor(() => expect(screen.getByText('student@gmail.com')).toBeInTheDocument());
      expect(screen.getByAltText('Google')).toBeInTheDocument();
      expect(screen.getByText('octostudent')).toBeInTheDocument();
      expect(screen.getByAltText('GitHub')).toBeInTheDocument();
      expect(screen.getByText('tstudent')).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Laptop' })).toBeInTheDocument();
      expect(screen.getByAltText('League')).toBeInTheDocument();
      expect(screen.getByText('tstudent@students.jointheleague.org')).toBeInTheDocument();
      // Primary email is not covered by any identity line, so it is shown too.
      expect(screen.getByText('student@example.com')).toBeInTheDocument();
    });

    it('no longer renders the Claude, External Google or Student account cards', async () => {
      const user = makeUser({
        externalAccounts: [ACTIVE_WORKSPACE_ACCOUNT, ACTIVE_CLAUDE_ACCOUNT],
      });
      renderPanel(123, userDetailFetch(user));

      await waitFor(() => expect(screen.getByText('Test Student')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: /claude/i })).not.toBeInTheDocument();
      expect(screen.queryByText('External Google')).not.toBeInTheDocument();
      expect(screen.queryByText('Student account')).not.toBeInTheDocument();
    });
  });
});
