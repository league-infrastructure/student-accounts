/** Tests for UserAccessPanel (sprint 004 ticket 003). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UserAccessPanel, { type AccessUser } from '../../client/src/pages/admin/UserAccessPanel';

const BASE: AccessUser = {
  id: 7,
  role: 'student',
  displayName: 'Alice',
  cohort: { id: 1, name: 'C1' },
  approval_status: 'approved',
  is_active: true,
  allows_oauth_client: false,
  allows_llm_proxy: false,
  allows_league_account: true,
};

let calls: { url: string; method: string; body: any }[] = [];

function setup(user: Partial<AccessUser> = {}, confirm = true) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: any, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: (init?.method ?? 'GET').toUpperCase(),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return { ok: true, status: 200, json: async () => [] };
    }),
  );
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(confirm);
  const onChanged = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <UserAccessPanel user={{ ...BASE, ...user }} onChanged={onChanged} />
    </QueryClientProvider>,
  );
  return { confirmSpy, onChanged };
}

const writes = () => calls.filter((c) => c.method !== 'GET');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('UserAccessPanel', () => {
  it('confirms then PUTs role admin', async () => {
    const { confirmSpy, onChanged } = setup();
    fireEvent.click(screen.getByTestId('role-admin'));
    expect(confirmSpy).toHaveBeenCalledWith('Give Alice full admin access?');
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(writes()[0]).toMatchObject({ url: '/api/admin/users/7', method: 'PUT', body: { role: 'admin' } });
  });

  it('does not PUT when confirm is declined', () => {
    setup({}, false);
    fireEvent.click(screen.getByTestId('role-admin'));
    expect(writes()).toHaveLength(0);
  });

  it('disables other roles on the admin\'s own row', () => {
    setup({ role: 'admin', is_self: true });
    const staff = screen.getByTestId('role-staff') as HTMLButtonElement;
    expect(staff.disabled).toBe(true);
    expect(staff.title).toBe('Cannot demote your own account');
  });

  it('disables demotion for the last admin', () => {
    setup({ role: 'admin', is_last_admin: true });
    const student = screen.getByTestId('role-student') as HTMLButtonElement;
    expect(student.disabled).toBe(true);
    expect(student.title).toBe('Cannot demote the last admin');
  });

  it('switches send PATCH permissions', async () => {
    setup();
    fireEvent.click(screen.getByTestId('switch-allows_llm_proxy'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      url: '/api/admin/users/7/permissions',
      method: 'PATCH',
      body: { allows_llm_proxy: true },
    });
  });

  it('Apps switch sends PATCH allows_apps', async () => {
    setup({ allows_apps: false });
    const sw = screen.getByTestId('switch-allows_apps') as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      url: '/api/admin/users/7/permissions',
      method: 'PATCH',
      body: { allows_apps: true },
    });
  });

  it('approve posts with the checkbox options; deny posts deny-approval', async () => {
    setup({ approval_status: 'pending' });
    fireEvent.click(screen.getByLabelText(/Grant LLM proxy token/));
    fireEvent.click(screen.getByText('Approve'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      url: '/api/admin/users/7/approve',
      method: 'POST',
      body: { provisionWorkspace: false, grantLlmProxy: true },
    });
    fireEvent.click(screen.getByText('Deny'));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1].url).toBe('/api/admin/users/7/deny-approval');
  });

  it('deactivate confirms then DELETEs', async () => {
    setup();
    fireEvent.click(screen.getByText('Deactivate'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({ url: '/api/admin/users/7', method: 'DELETE' });
  });
});
