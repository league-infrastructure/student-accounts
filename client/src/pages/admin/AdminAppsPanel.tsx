/**
 * AdminAppsPanel — every student app, at /admin/apps (sprint 004 ticket 008).
 * GET /api/admin/apps; filter by app or owner name; owner links to the user page.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { StatusPill } from './ui';

export interface AdminAppRow {
  id: number;
  name: string;
  status: string;
  url: string;
  createdAt: string;
  owner: { id: number; username: string | null; displayName: string | null };
}

export function matchesFilter(a: AdminAppRow, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [a.name, a.owner.username, a.owner.displayName].some((s) => (s ?? '').toLowerCase().includes(needle));
}

export default function AdminAppsPanel() {
  const [filter, setFilter] = useState('');
  const { data, error, isLoading } = useQuery<{ apps: AdminAppRow[] }>({
    queryKey: ['admin', 'users', 'apps'],
    queryFn: async () => {
      const res = await fetch('/api/admin/apps');
      if (!res.ok) throw new Error(`Failed to load apps (${res.status})`);
      return res.json();
    },
  });

  const rows = (data?.apps ?? []).filter((a) => matchesFilter(a, filter));

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>Apps</h1>
      <input
        type="search"
        aria-label="Filter apps"
        placeholder="Filter by app or owner"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ padding: '6px 10px', border: '1px solid #cbd5e1', borderRadius: 6, marginBottom: 12, minWidth: 260 }}
      />
      {error && <div role="alert" style={{ color: '#991b1b' }}>{(error as Error).message}</div>}
      {isLoading && <div>Loading…</div>}
      {data && rows.length === 0 && <div style={{ color: '#64748b' }}>No apps.</div>}
      {rows.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }} data-testid="all-apps-table">
          <thead>
            <tr>
              {['App', 'Owner', 'Status', 'URL', 'Created'].map((h) => (
                <th key={h} style={{ textAlign: 'left', fontSize: 12, color: '#64748b', padding: '6px 8px', borderBottom: '1px solid #e2e8f0' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td style={cell}>{a.name}</td>
                <td style={cell}>
                  <Link to={`/users/${a.owner.id}`}>{a.owner.displayName ?? a.owner.username ?? `User ${a.owner.id}`}</Link>
                  {a.owner.username && <span style={{ color: '#64748b' }}> ({a.owner.username})</span>}
                </td>
                <td style={cell}><StatusPill status={a.status} /></td>
                <td style={cell}><a href={a.url} target="_blank" rel="noreferrer">{a.url.replace(/^https:\/\//, '')}</a></td>
                <td style={cell}>{new Date(a.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const cell = { padding: '6px 8px', borderBottom: '1px solid #f1f5f9' } as const;
