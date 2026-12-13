/**
 * UserAppsCard — admin view of one user's apps and deploy keys
 * (sprint 004 ticket 008, SUC-008). Left column of the user page, between
 * Accounts and LLM proxy. Fetches its own data from
 * GET /api/admin/users/:id/apps.
 *
 * Whether Apps is on is controlled by the "Apps" switch in the Access panel;
 * there is no toggle here. Disable/Enable and Delete act on an app, Revoke on
 * a key (PATCH/DELETE /api/admin/apps/:id, DELETE /api/admin/deploy-keys/:id).
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '../../components/ConfirmDialog';
import { AdminCard, StatusPill } from './ui';

export interface AdminUserApp {
  id: number;
  name: string;
  status: 'active' | 'disabled';
  url: string;
  createdAt: string;
}

export interface AdminUserKey {
  id: number;
  label: string;
  keyType: string;
  fingerprint: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AdminUserApps {
  allowsApps: boolean;
  enabled: boolean;
  problem: 'inactive' | 'no_username' | 'not_enabled' | null;
  apps: AdminUserApp[];
  keys: AdminUserKey[];
}

export const adminUserAppsKey = (userId: number) => ['admin', 'users', userId, 'apps'] as const;

const PROBLEM_TEXT: Record<string, string> = {
  not_enabled: 'Apps is off for this user. Turn on the Apps switch in the Access panel.',
  no_username: 'This user has no username yet, so Apps cannot be used.',
  inactive: 'This account is deactivated, so Apps cannot be used.',
};

async function send(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString() : 'never');

export default function UserAppsCard({ userId }: { userId: number }) {
  const qc = useQueryClient();
  const key = adminUserAppsKey(userId);
  const [deleteApp, setDeleteApp] = useState<AdminUserApp | null>(null);
  const [revokeKey, setRevokeKey] = useState<AdminUserKey | null>(null);
  const [error, setError] = useState('');

  const { data, error: loadError } = useQuery<AdminUserApps>({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch(`/api/admin/users/${userId}/apps`);
      if (!res.ok) throw new Error(`Failed to load apps (${res.status})`);
      return res.json();
    },
  });

  const done = () => {
    setError('');
    setDeleteApp(null);
    setRevokeKey(null);
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['admin', 'users', 'apps'] });
  };
  const fail = (e: unknown) => {
    setDeleteApp(null);
    setRevokeKey(null);
    setError(e instanceof Error ? e.message : 'Action failed');
  };

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'active' | 'disabled' }) =>
      send('PATCH', `/api/admin/apps/${id}`, { status }),
    onSuccess: done,
    onError: fail,
  });
  const removeApp = useMutation({
    mutationFn: (id: number) => send('DELETE', `/api/admin/apps/${id}`),
    onSuccess: done,
    onError: fail,
  });
  const revoke = useMutation({
    mutationFn: (id: number) => send('DELETE', `/api/admin/deploy-keys/${id}`),
    onSuccess: done,
    onError: fail,
  });

  const busy = setStatus.isPending || removeApp.isPending || revoke.isPending;

  return (
    <AdminCard title="Apps" sectionKey="apps" testId="user-apps-card">
      {loadError && <div role="alert" style={errStyle}>{(loadError as Error).message}</div>}
      {error && <div role="alert" style={errStyle}>{error}</div>}
      {data && (
        <>
          {!data.enabled && data.problem && (
            <div data-testid="apps-problem" style={noteStyle}>{PROBLEM_TEXT[data.problem]}</div>
          )}

          <h3 style={subStyle}>Apps</h3>
          {data.apps.length === 0 ? (
            <div style={emptyStyle}>No apps.</div>
          ) : (
            <table style={tableStyle} data-testid="apps-table">
              <thead>
                <tr><th style={th}>Name</th><th style={th}>URL</th><th style={th}>Status</th><th style={th}>Created</th><th style={th} /></tr>
              </thead>
              <tbody>
                {data.apps.map((a) => (
                  <tr key={a.id}>
                    <td style={td}>{a.name}</td>
                    <td style={td}><a href={a.url} target="_blank" rel="noreferrer">{a.url.replace(/^https:\/\//, '')}</a></td>
                    <td style={td}><StatusPill status={a.status} /></td>
                    <td style={td}>{fmt(a.createdAt)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        style={btn}
                        disabled={busy}
                        onClick={() => setStatus.mutate({ id: a.id, status: a.status === 'active' ? 'disabled' : 'active' })}
                      >
                        {a.status === 'active' ? 'Disable' : 'Enable'}
                      </button>{' '}
                      <button type="button" style={dangerBtn} disabled={busy} onClick={() => setDeleteApp(a)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3 style={subStyle}>Deploy keys</h3>
          {data.keys.length === 0 ? (
            <div style={emptyStyle}>No deploy keys.</div>
          ) : (
            <table style={tableStyle} data-testid="keys-table">
              <thead>
                <tr>
                  <th style={th}>Label</th><th style={th}>Type</th><th style={th}>Fingerprint</th>
                  <th style={th}>Created</th><th style={th}>Last used</th><th style={th}>Revoked</th><th style={th} />
                </tr>
              </thead>
              <tbody>
                {data.keys.map((k) => (
                  <tr key={k.id}>
                    <td style={td}>{k.label}</td>
                    <td style={td}>{k.keyType}</td>
                    <td style={{ ...td, fontFamily: 'monospace', fontSize: 11, wordBreak: 'break-all' }}>{k.fingerprint}</td>
                    <td style={td}>{fmt(k.createdAt)}</td>
                    <td style={td}>{fmt(k.lastUsedAt)}</td>
                    <td style={td}>{k.revokedAt ? fmt(k.revokedAt) : '—'}</td>
                    <td style={td}>
                      {!k.revokedAt && (
                        <button type="button" style={dangerBtn} disabled={busy} onClick={() => setRevokeKey(k)}>
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <ConfirmDialog
        open={deleteApp !== null}
        title={`Delete ${deleteApp?.name ?? 'app'}?`}
        message="The site goes offline within 5 minutes."
        confirmLabel="Delete"
        danger
        onConfirm={() => deleteApp && removeApp.mutate(deleteApp.id)}
        onCancel={() => setDeleteApp(null)}
      />
      <ConfirmDialog
        open={revokeKey !== null}
        title={`Revoke ${revokeKey?.label ?? 'key'}?`}
        message="This key will no longer be able to deploy."
        confirmLabel="Revoke"
        danger
        onConfirm={() => revokeKey && revoke.mutate(revokeKey.id)}
        onCancel={() => setRevokeKey(null)}
      />
    </AdminCard>
  );
}

const errStyle = { fontSize: 13, color: '#991b1b', background: '#fee2e2', border: '1px solid #fecaca', padding: '8px 10px', borderRadius: 6, marginBottom: 10 } as const;
const noteStyle = { fontSize: 13, color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', padding: '8px 10px', borderRadius: 6, marginBottom: 10 } as const;
const subStyle = { fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', margin: '10px 0 6px' } as const;
const emptyStyle = { fontSize: 13, color: '#64748b', fontStyle: 'italic' } as const;
const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: 13 } as const;
const th = { textAlign: 'left', fontSize: 11, color: '#64748b', padding: '4px 6px', borderBottom: '1px solid #e2e8f0' } as const;
const td = { padding: '5px 6px', borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' } as const;
const btn = { background: '#f1f5f9', color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: 6, padding: '3px 9px', fontSize: 12, cursor: 'pointer' } as const;
const dangerBtn = { background: '#fff', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: 6, padding: '3px 9px', fontSize: 12, cursor: 'pointer' } as const;
