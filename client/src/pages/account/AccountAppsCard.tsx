/**
 * AccountAppsCard — compact "Apps" card on the Account page (sprint 004 T007).
 * Shows app names with URLs, the key count, and one button to /apps.
 * Rendered only when the profile allows apps or the student already has some.
 */

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

export interface AppsApp {
  id: number;
  name: string;
  status: string;
  url: string;
  gitRemote: string;
  createdAt: string;
}

export interface AppsKey {
  id: number;
  label: string;
  keyType: string;
  bits: number | null;
  fingerprint: string;
  generated: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AppsStatus {
  enabled: boolean;
  problem: 'inactive' | 'no_username' | 'not_enabled' | null;
  username: string | null;
  limits: { apps: number; keys: number };
  baseDomain: string;
  sshHost: string;
  sshUser: string;
  apps: AppsApp[];
  keys: AppsKey[];
}

export const APPS_QUERY_KEY = ['account', 'apps'] as const;

export async function fetchAppsStatus(): Promise<AppsStatus> {
  const res = await fetch('/api/account/apps');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<AppsStatus>;
}

export default function AccountAppsCard() {
  const { data, error } = useQuery<AppsStatus>({ queryKey: APPS_QUERY_KEY, queryFn: fetchAppsStatus });

  // Additive feature: never break /account on a fetch error.
  if (error) return null;

  // Nothing to show: not enabled and no apps.
  if (data && !data.enabled && data.apps.length === 0) return null;

  const activeKeys = data?.keys.filter((k) => !k.revokedAt).length ?? 0;

  return (
    <section data-testid="account-apps-card" style={styles.card}>
      <h2 style={styles.sectionTitle}>Apps</h2>
      {!data ? (
        <p style={styles.muted}>Loading…</p>
      ) : (
        <>
          {data.apps.length === 0 ? (
            <p style={styles.muted}>No apps yet.</p>
          ) : (
            <ul style={styles.list}>
              {data.apps.map((a) => (
                <li key={a.id}>
                  <strong>{a.name}</strong>{' '}
                  <a href={a.url} target="_blank" rel="noreferrer" style={styles.link}>
                    {a.url}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p style={styles.muted} data-testid="apps-card-keys">
            {activeKeys} deploy {activeKeys === 1 ? 'key' : 'keys'}
          </p>
        </>
      )}
      <div style={styles.actions}>
        <Link to="/apps" style={styles.primaryBtn} data-testid="apps-manage-link">
          Manage apps
        </Link>
      </div>
    </section>
  );
}

const styles: Record<string, React.CSSProperties> = {
  card: { border: '1px solid #e2e8f0', borderRadius: 12, padding: '1.5rem', background: '#fff' },
  sectionTitle: { fontSize: '1.1rem', fontWeight: 600, margin: '0 0 0.75rem 0', color: '#1e293b' },
  muted: { color: '#64748b', margin: '0.25rem 0', fontSize: '0.85rem' },
  list: { margin: '0.25rem 0', paddingLeft: '1.1rem', fontSize: '0.9rem', color: '#1e293b' },
  link: { color: '#2563eb', fontSize: '0.85rem' },
  actions: { marginTop: '0.9rem' },
  primaryBtn: {
    display: 'inline-block',
    fontSize: '0.85rem',
    fontWeight: 600,
    padding: '0.4rem 0.9rem',
    borderRadius: 6,
    background: '#2563eb',
    color: '#fff',
    textDecoration: 'none',
  },
};
