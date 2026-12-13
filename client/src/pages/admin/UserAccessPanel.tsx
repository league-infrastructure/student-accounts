/**
 * UserAccessPanel — right-column Access panel on the admin user page
 * (sprint 004 ticket 003, SUC-010/011).
 *
 * Role (PUT /api/admin/users/:id), Approval (POST approve / deny-approval),
 * Access switches (PATCH /api/admin/users/:id/permissions) and Account
 * state (DELETE /api/admin/users/:id, cohort via PUT { cohortId }).
 * The switch list is data-driven: add an entry to ACCESS_SWITCHES.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminCard, StatusPill } from './ui';
import { adminLlmProxyQueryKey } from './AdminLlmProxyFigures';

export interface AccessUser {
  id: number;
  role: string;
  displayName: string;
  cohort: { id: number; name: string } | null;
  approval_status?: string;
  is_active?: boolean;
  allows_oauth_client?: boolean;
  allows_llm_proxy?: boolean;
  allows_apps?: boolean;
  allows_league_account?: boolean;
  [flag: string]: unknown;
  /** Server-computed guards for the role control. */
  is_self?: boolean;
  is_last_admin?: boolean;
}

export const ACCESS_SWITCHES: { field: string; label: string; hint: string }[] = [
  { field: 'allows_league_account', label: 'League account', hint: 'Provisions a Workspace account' },
  { field: 'allows_llm_proxy', label: 'LLM proxy', hint: 'Grants an API key' },
  { field: 'allows_apps', label: 'Apps', hint: 'May host apps and deploy keys' },
  { field: 'allows_oauth_client', label: 'OAuth client', hint: 'May register OAuth clients' },
];

const ROLES = ['student', 'staff', 'admin'] as const;
const ROLE_LABEL: Record<string, string> = { student: 'Student', staff: 'Staff', admin: 'Admin' };

async function send(url: string, method: string, body?: unknown): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error((b as { error?: string }).error ?? `HTTP ${res.status}`);
  }
}

interface Props {
  user: AccessUser;
  /** Re-fetch the user detail after a change. */
  onChanged: () => void | Promise<unknown>;
}

export default function UserAccessPanel({ user, onChanged }: Props) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [provisionWorkspace, setProvisionWorkspace] = useState(false);
  const [grantLlmProxy, setGrantLlmProxy] = useState(false);

  const role = (user.role ?? '').toLowerCase();
  const name = user.displayName;
  const base = `/api/admin/users/${user.id}`;

  const cohortsQuery = useQuery<{ id: number; name: string }[]>({
    queryKey: ['admin', 'cohorts'],
    queryFn: async () => {
      const r = await fetch('/api/admin/cohorts');
      if (!r.ok) return [];
      return r.json();
    },
    enabled: !user.cohort,
  });

  async function run(fn: () => Promise<void>, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    setError('');
    try {
      await fn();
      await onChanged();
    } catch (e: any) {
      setError(e.message ?? 'Action failed');
    } finally {
      setBusy(false);
    }
  }

  function roleDisabledTitle(target: string): string | undefined {
    if (user.is_self) return 'Cannot demote your own account';
    if (user.is_last_admin && target !== 'admin') return 'Cannot demote the last admin';
    return undefined;
  }

  function changeRole(target: string) {
    if (target === role) return;
    void run(
      () => send(base, 'PUT', { role: target }),
      target === 'admin' ? `Give ${name} full admin access?` : undefined,
    );
  }

  function toggle(field: string, next: boolean) {
    void run(async () => {
      await send(`${base}/permissions`, 'PATCH', { [field]: next });
      if (field === 'allows_llm_proxy') {
        // The server grants/revokes the key asynchronously; refresh the card.
        await queryClient.invalidateQueries({ queryKey: adminLlmProxyQueryKey(user.id) });
        setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: adminLlmProxyQueryKey(user.id) });
        }, 800);
      }
    });
  }

  const approval = user.approval_status;
  const active = user.is_active !== false;

  return (
    <AdminCard title="Access" testId="access-panel">
      {error && (
        <div role="alert" data-testid="access-error" style={{ color: '#b91c1c', fontSize: 13, marginBottom: 8 }}>
          {error}
        </div>
      )}

      <div style={sectionStyle}>
        <div style={labelStyle}>Role</div>
        <div role="group" aria-label="Role" style={{ display: 'flex' }} data-testid="role-control">
          {ROLES.map((r, i) => {
            const selected = r === role;
            const title = selected ? undefined : roleDisabledTitle(r);
            const disabled = busy || (!selected && !!title) || (selected && false);
            return (
              <button
                key={r}
                type="button"
                data-testid={`role-${r}`}
                aria-pressed={selected}
                disabled={disabled}
                title={title}
                onClick={() => changeRole(r)}
                style={{
                  ...segStyle,
                  borderRadius: i === 0 ? '6px 0 0 6px' : i === ROLES.length - 1 ? '0 6px 6px 0' : 0,
                  marginLeft: i === 0 ? 0 : -1,
                  background: selected ? '#1d4ed8' : '#fff',
                  color: selected ? '#fff' : '#0f172a',
                  opacity: disabled && !selected ? 0.5 : 1,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              >
                {ROLE_LABEL[r]}
              </button>
            );
          })}
        </div>
        <div style={hintStyle}>
          A @jointheleague.org Google sign-in may set staff/approved automatically, and
          ADMIN_EMAILS always wins.
        </div>
      </div>

      <div style={sectionStyle}>
        <div style={labelStyle}>Approval</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span data-testid="access-approval-pill">
            <StatusPill status={approval ?? 'unknown'} />
          </span>
          {approval !== 'approved' && (
            <button
              type="button"
              style={primaryBtn}
              disabled={busy}
              onClick={() =>
                void run(() => send(`${base}/approve`, 'POST', { provisionWorkspace, grantLlmProxy }))
              }
            >
              Approve
            </button>
          )}
          {approval === 'pending' && (
            <button
              type="button"
              style={dangerBtn}
              disabled={busy}
              onClick={() =>
                void run(
                  () => send(`${base}/deny-approval`, 'POST', { permanent: false }),
                  `Deny ${name}? They can re-apply by signing in again.`,
                )
              }
            >
              Deny
            </button>
          )}
        </div>
        {approval !== 'approved' && (
          <div style={{ marginTop: 6, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <label>
              <input
                type="checkbox"
                checked={provisionWorkspace}
                onChange={(e) => setProvisionWorkspace(e.target.checked)}
              />{' '}
              Create League workspace account on approve
            </label>
            <label>
              <input
                type="checkbox"
                checked={grantLlmProxy}
                onChange={(e) => setGrantLlmProxy(e.target.checked)}
              />{' '}
              Grant LLM proxy token on approve
            </label>
          </div>
        )}
      </div>

      <div style={sectionStyle}>
        <div style={labelStyle}>Access</div>
        {ACCESS_SWITCHES.map((sw) => {
          const on = user[sw.field] === true;
          return (
            <label key={sw.field} style={switchRowStyle} title={sw.hint}>
              <input
                type="checkbox"
                role="switch"
                data-testid={`switch-${sw.field}`}
                checked={on}
                disabled={busy}
                onChange={(e) => toggle(sw.field, e.target.checked)}
              />
              <span>{sw.label}</span>
            </label>
          );
        })}
      </div>

      <div style={{ ...sectionStyle, marginBottom: 0 }}>
        <div style={labelStyle}>Account</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span data-testid="account-state">
            <StatusPill status={active ? 'active' : 'deactivated'} />
          </span>
          {active && !user.is_self && (
            <button
              type="button"
              style={dangerBtn}
              disabled={busy}
              onClick={() =>
                void run(
                  () => send(base, 'DELETE'),
                  `Deactivate ${name}? They will be removed from all groups and lose access.`,
                )
              }
            >
              Deactivate
            </button>
          )}
        </div>
        {!user.cohort && (
          <div style={{ marginTop: 8 }}>
            <label style={{ fontSize: 12, color: '#64748b' }}>
              Cohort{' '}
              <select
                data-testid="cohort-select"
                value=""
                disabled={busy}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) void run(() => send(base, 'PUT', { cohortId: v }));
                }}
              >
                <option value="">None — choose…</option>
                {(cohortsQuery.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>
    </AdminCard>
  );
}

const sectionStyle = { marginBottom: 16 } as const;
const labelStyle = {
  fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em',
  color: '#64748b', marginBottom: 6,
} as const;
const hintStyle = { fontSize: 11, color: '#64748b', marginTop: 6 } as const;
const segStyle = {
  border: '1px solid #cbd5e1', padding: '5px 12px', fontSize: 13, fontWeight: 600,
} as const;
const switchRowStyle = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '3px 0' } as const;
const primaryBtn = {
  background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6,
  padding: '5px 12px', fontSize: 13, cursor: 'pointer',
} as const;
const dangerBtn = {
  background: '#fff', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: 6,
  padding: '5px 12px', fontSize: 13, cursor: 'pointer',
} as const;
