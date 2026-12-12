/**
 * Tests for UserCredentialsCard (sprint 002 "laptop accounts" T005).
 *
 * One-row card: [username] [password] [Generate] [Save] [Save and email credentials]
 *
 * Covers:
 *  - Renders the username from the GET; password placeholder reflects hasPassword
 *  - Save PUTs only the changed fields; a 400 shows the server's message
 *  - A short password is refused client-side
 *  - Generate GETs a suggestion and fills the password field; nothing is saved until Save
 *  - Save and email: saves, then POSTs { to, password } to the default
 *    recipient; prompts when that address is .invalid; clears the field
 *  - defaultRecipient / isUndeliverable helpers
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UserCredentialsCard, {
  defaultRecipient,
  isUndeliverable,
  type CredentialsState,
} from '../../client/src/pages/admin/UserCredentialsCard';
import { ToastProvider } from '../../client/src/context/ToastContext';

const BASE: CredentialsState = {
  username: 'alice',
  hasPassword: false,
  laptopLogin: false,
  displayName: 'Alice Liddell',
  primaryEmail: 'alice@example.com',
  notificationEmail: null,
};

type FetchCall = { url: string; method: string; body: any };
let calls: FetchCall[] = [];

function jsonResponse(status: number, body: any) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * Fetch mock: GET serves `state` (mutable so a test can change what the
 * refetch returns); PUT/POST are answered by `onWrite`.
 */
function setFetch(state: { current: CredentialsState }, onWrite: (call: FetchCall) => any) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: any, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const call = { url, method, body };
      calls.push(call);
      if (method === 'GET' && url.endsWith('/generate-password')) {
        return jsonResponse(200, { password: 'tulip-river-stone' });
      }
      if (method === 'GET') return jsonResponse(200, state.current);
      return onWrite(call);
    }),
  );
}

function renderCard(userId = 7) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <UserCredentialsCard userId={userId} userName="Alice" />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const writes = () => calls.filter((c) => c.method !== 'GET');

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async () => {}) },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

describe('defaultRecipient / isUndeliverable', () => {
  it('prefers notificationEmail, falls back to primaryEmail, blanks .invalid', () => {
    expect(defaultRecipient({ notificationEmail: 'parent@example.com', primaryEmail: 'a@b.com' })).toBe(
      'parent@example.com',
    );
    expect(defaultRecipient({ notificationEmail: null, primaryEmail: 'a@b.com' })).toBe('a@b.com');
    expect(defaultRecipient({ notificationEmail: null, primaryEmail: 'alice@laptop.invalid' })).toBe('');
    expect(defaultRecipient({ notificationEmail: 'x@y.invalid', primaryEmail: 'a@b.com' })).toBe('');
    expect(defaultRecipient(undefined)).toBe('');
    expect(isUndeliverable('alice@laptop.invalid')).toBe(true);
    expect(isUndeliverable('alice@INVALID')).toBe(true);
    expect(isUndeliverable('alice@example.com')).toBe(false);
    expect(isUndeliverable('nope')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Render + Save
// ---------------------------------------------------------------------------

async function ready() {
  const username = (await screen.findByLabelText('Username')) as HTMLInputElement;
  await waitFor(() => expect(username.value).toBe('alice'));
  const password = screen.getByLabelText('Password') as HTMLInputElement;
  return { username, password };
}

describe('UserCredentialsCard — render and save', () => {
  it('shows the username; password placeholder reflects whether one is set', async () => {
    setFetch({ current: BASE }, () => jsonResponse(200, {}));
    renderCard();
    const { password } = await ready();
    expect(password.placeholder).toBe('no password');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('PUTs only the username when only it changed', async () => {
    const state = { current: BASE };
    setFetch(state, (call) => {
      state.current = { ...BASE, username: call.body.username };
      return jsonResponse(200, { username: call.body.username });
    });
    renderCard();
    const { username } = await ready();

    fireEvent.change(username, { target: { value: 'alice-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      url: '/api/admin/users/7/credentials',
      method: 'PUT',
      body: { username: 'alice-2' },
    });
    expect(writes()[0].body.password).toBeUndefined();
  });

  it('PUTs username and password together', async () => {
    setFetch({ current: BASE }, (call) => jsonResponse(200, { username: call.body.username }));
    renderCard();
    const { username, password } = await ready();

    fireEvent.change(username, { target: { value: 'alice-2' } });
    fireEvent.change(password, { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toEqual({ username: 'alice-2', password: 'secret123' });
  });

  it('refuses a short password without calling the server', async () => {
    setFetch({ current: BASE }, () => jsonResponse(200, {}));
    renderCard();
    const { password } = await ready();

    fireEvent.change(password, { target: { value: 'ab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 4/);
    expect(writes()).toHaveLength(0);
  });

  it('shows the server validation message on a 400', async () => {
    const RULE = 'Usernames for laptop login are 3-32 characters.';
    setFetch({ current: BASE }, () => jsonResponse(400, { error: RULE }));
    renderCard();
    const { username } = await ready();

    fireEvent.change(username, { target: { value: 'Student' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(RULE);
  });
});

// ---------------------------------------------------------------------------
// Generate
// ---------------------------------------------------------------------------

describe('UserCredentialsCard — generate', () => {
  it('fills the password field without saving; Save then PUTs it', async () => {
    setFetch({ current: BASE }, () => jsonResponse(200, { username: 'alice' }));
    renderCard();
    const { password } = await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));

    await waitFor(() => expect(password.value).toBe('tulip-river-stone'));
    expect(writes()).toHaveLength(0);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();

    fireEvent.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      url: '/api/admin/users/7/credentials',
      method: 'PUT',
      body: { password: 'tulip-river-stone' },
    });
  });
});

// ---------------------------------------------------------------------------
// Save and email
// ---------------------------------------------------------------------------

describe('UserCredentialsCard — save and email', () => {
  it('after Generate, saves then emails { to, password } to the notification address and clears the field', async () => {
    const state = { current: { ...BASE, notificationEmail: 'parent@example.com' } };
    setFetch(state, (call) =>
      call.url.endsWith('/email')
        ? jsonResponse(200, { sent: true })
        : jsonResponse(200, { username: 'alice', password: 'tulip-river-stone' }),
    );
    renderCard();
    const { password } = await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(password.value).toBe('tulip-river-stone'));

    fireEvent.click(screen.getByRole('button', { name: 'Save and email credentials' }));

    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[0]).toMatchObject({ method: 'PUT', body: { password: 'tulip-river-stone' } });
    expect(writes()[1]).toMatchObject({
      url: '/api/admin/users/7/credentials/email',
      method: 'POST',
      body: { to: 'parent@example.com', password: 'tulip-river-stone' },
    });
    await waitFor(() => expect(password.value).toBe(''));
  });

  it('saves a typed password first, then emails without prompting', async () => {
    setFetch({ current: BASE }, (call) =>
      call.url.endsWith('/email') ? jsonResponse(200, { sent: true }) : jsonResponse(200, { username: 'alice' }),
    );
    renderCard();
    const { password } = await ready();

    fireEvent.change(password, { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and email credentials' }));

    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[0]).toMatchObject({ method: 'PUT', body: { password: 'secret123' } });
    expect(writes()[1]).toMatchObject({ body: { to: 'alice@example.com', password: 'secret123' } });
  });

  it('prompts for an address when the default is .invalid, and omits the password when none is in the field', async () => {
    const prompt = vi.fn(() => 'parent@example.com');
    vi.stubGlobal('prompt', prompt);
    setFetch({ current: { ...BASE, primaryEmail: 'alice@laptop.invalid' } }, () =>
      jsonResponse(200, { sent: true }),
    );
    renderCard();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Save and email credentials' }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(prompt).toHaveBeenCalled();
    expect(writes()[0].body).toEqual({ to: 'parent@example.com' });
  });
});
