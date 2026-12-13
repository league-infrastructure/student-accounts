/**
 * Apps page — mounted at /apps under AppLayout (sprint 004 T007).
 *
 * Students reserve and delete apps, manage deploy keys (paste a public key or
 * have one generated), and copy setup instructions. Data comes from
 * GET /api/account/apps. The generated private key is held in component state
 * only for the one-time modal; it is never written to storage or the query cache.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '../components/ConfirmDialog';
import { SecretShownOnceModal } from '../components/SecretShownOnceModal';
import AppsSetupInstructions from '../components/apps/AppsSetupInstructions';
import { DEFAULT_KEY_FILENAME } from '../components/apps/apps-templates';
import {
  APPS_QUERY_KEY,
  fetchAppsStatus,
  type AppsApp,
  type AppsKey,
  type AppsStatus,
} from './account/AccountAppsCard';

const APP_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Returns an error message for an invalid app name, or null when valid/empty. */
export function appNameProblem(name: string): string | null {
  if (!name) return null;
  if (!APP_NAME_RE.test(name)) {
    return 'Use lowercase letters, numbers and hyphens; no hyphen at the start or end (max 63 characters).';
  }
  return null;
}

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
  return res.status === 204 ? null : res.json();
}

function fmt(d: string | null): string {
  return d ? new Date(d).toLocaleDateString() : 'never';
}

const PROBLEM_TEXT: Record<string, string> = {
  not_enabled: 'Ask an instructor to enable Apps for you.',
  no_username: 'Ask an instructor to set your username.',
  inactive: 'Your account is not active. Ask an instructor.',
};

export default function Apps() {
  const qc = useQueryClient();
  const { data, error } = useQuery<AppsStatus>({ queryKey: APPS_QUERY_KEY, queryFn: fetchAppsStatus });

  const [name, setName] = useState('');
  const [deleteApp, setDeleteApp] = useState<AppsApp | null>(null);
  const [revokeKey, setRevokeKey] = useState<AppsKey | null>(null);
  const [keyLabel, setKeyLabel] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [copiedRemote, setCopiedRemote] = useState<number | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [privateKey, setPrivateKey] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: APPS_QUERY_KEY });
  const fail = (e: unknown) => setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Failed' });

  const createApp = useMutation({
    mutationFn: (n: string) => send('POST', '/api/account/apps', { name: n }),
    onSuccess: () => {
      setName('');
      setMessage(null);
      refresh();
    },
    onError: fail,
  });
  const removeApp = useMutation({
    mutationFn: (id: number) => send('DELETE', `/api/account/apps/${id}`),
    onSuccess: () => {
      setDeleteApp(null);
      refresh();
    },
    onError: (e) => {
      setDeleteApp(null);
      fail(e);
    },
  });
  const addKey = useMutation({
    mutationFn: () => send('POST', '/api/account/apps/keys', { label: keyLabel || undefined, publicKey }),
    onSuccess: () => {
      setPublicKey('');
      setKeyLabel('');
      setMessage({ kind: 'ok', text: 'Key added.' });
      refresh();
    },
    onError: fail,
  });
  const generateKey = useMutation({
    mutationFn: () =>
      send('POST', '/api/account/apps/keys/generate', { label: keyLabel || undefined }) as Promise<{
        privateKey: string;
      }>,
    onSuccess: (res) => {
      setPrivateKey(res.privateKey);
      setKeyLabel('');
      setMessage(null);
      refresh();
    },
    onError: fail,
  });
  const revoke = useMutation({
    mutationFn: (id: number) => send('DELETE', `/api/account/apps/keys/${id}`),
    onSuccess: () => {
      setRevokeKey(null);
      refresh();
    },
    onError: (e) => {
      setRevokeKey(null);
      fail(e);
    },
  });

  if (error) return <div style={styles.container}><p style={styles.err}>Could not load your apps.</p></div>;
  if (!data) return <div style={styles.container}><p style={styles.muted}>Loading…</p></div>;

  if (!data.enabled) {
    return (
      <div style={styles.container}>
        <h1 style={styles.pageTitle}>Apps</h1>
        <p data-testid="apps-disabled" style={styles.muted}>
          {PROBLEM_TEXT[data.problem ?? 'not_enabled'] ?? PROBLEM_TEXT.not_enabled}
        </p>
      </div>
    );
  }

  const nameError = appNameProblem(name);
  const atLimit = data.apps.length >= data.limits.apps;
  const selectedApp = data.apps.find((a) => a.name === selected) ?? data.apps[0];
  const activeKeys = data.keys.filter((k) => !k.revokedAt);

  async function copyRemote(a: AppsApp) {
    try {
      await navigator.clipboard.writeText(a.gitRemote);
      setCopiedRemote(a.id);
      setTimeout(() => setCopiedRemote(null), 1500);
    } catch {
      /* ignore */
    }
  }

  function download() {
    if (!privateKey) return;
    const blob = new Blob([privateKey.endsWith('\n') ? privateKey : privateKey + '\n'], {
      type: 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = DEFAULT_KEY_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={styles.container}>
      <h1 style={styles.pageTitle}>Apps</h1>
      {message && (
        <p data-testid="apps-message" style={message.kind === 'error' ? styles.err : styles.ok}>
          {message.text}
        </p>
      )}

      <section style={styles.card} data-testid="apps-section">
        <h2 style={styles.h2}>Your apps</h2>
        <p style={styles.muted} data-testid="apps-count">
          {data.apps.length} of {data.limits.apps} apps
        </p>
        {data.apps.length === 0 ? (
          <p style={styles.muted}>You have no apps yet.</p>
        ) : (
          <ul style={styles.plainList}>
            {data.apps.map((a) => (
              <li key={a.id} style={styles.row} data-testid={`app-row-${a.name}`}>
                <strong>{a.name}</strong>
                <span style={{ ...styles.pill, ...(a.status === 'active' ? styles.pillOn : styles.pillOff) }}>
                  {a.status}
                </span>
                <a href={a.url} target="_blank" rel="noreferrer" style={styles.link}>
                  {a.url}
                </a>
                <code style={styles.code}>{a.gitRemote}</code>
                <button type="button" style={styles.smallBtn} onClick={() => copyRemote(a)}>
                  {copiedRemote === a.id ? 'Copied!' : 'Copy'}
                </button>
                <button type="button" style={styles.dangerBtn} onClick={() => setDeleteApp(a)}>
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          style={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (name && !nameError && !atLimit) createApp.mutate(name);
          }}
        >
          <label style={styles.label} htmlFor="app-name">New app name</label>
          <input
            id="app-name"
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            disabled={atLimit}
            style={styles.input}
            placeholder="my-app"
          />
          {nameError && <span style={styles.err} data-testid="app-name-error">{nameError}</span>}
          {name && !nameError && (
            <span style={styles.muted} data-testid="app-name-preview">
              https://{name}.{data.baseDomain}
            </span>
          )}
          <button type="submit" style={styles.primaryBtn} disabled={!name || !!nameError || atLimit || createApp.isPending}>
            Create app
          </button>
          {atLimit && (
            <span style={styles.muted}>
              {data.apps.length} of {data.limits.apps} apps — delete one to create another.
            </span>
          )}
        </form>
      </section>

      <section style={styles.card} data-testid="keys-section">
        <h2 style={styles.h2}>Deploy keys</h2>
        {data.keys.length === 0 ? (
          <p style={styles.muted}>No keys yet.</p>
        ) : (
          <ul style={styles.plainList}>
            {data.keys.map((k) => (
              <li key={k.id} style={{ ...styles.row, opacity: k.revokedAt ? 0.55 : 1 }}>
                <strong>{k.label}</strong>
                <span style={styles.muted}>
                  {k.keyType}
                  {k.bits ? ` ${k.bits}` : ''}
                </span>
                <code style={styles.code}>{k.fingerprint}</code>
                <span style={styles.muted}>added {fmt(k.createdAt)}</span>
                <span style={styles.muted}>last used {fmt(k.lastUsedAt)}</span>
                {k.revokedAt ? (
                  <span style={styles.muted}>revoked {fmt(k.revokedAt)}</span>
                ) : (
                  <button type="button" style={styles.dangerBtn} onClick={() => setRevokeKey(k)}>
                    Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        <div style={styles.form}>
          <label style={styles.label} htmlFor="key-label">Label (optional)</label>
          <input id="key-label" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} style={styles.input} />
          <label style={styles.label} htmlFor="public-key">Add a public key</label>
          <textarea
            id="public-key"
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value)}
            rows={3}
            style={{ ...styles.input, fontFamily: 'monospace', width: '100%' }}
            placeholder="ssh-ed25519 AAAA…"
          />
          <span style={styles.muted}>
            Show your key with <code>cat ~/.ssh/id_ed25519.pub</code>, or create one with{' '}
            <code>ssh-keygen -t ed25519 -f ~/.ssh/league-apps</code>.
          </span>
          <div style={styles.row}>
            <button
              type="button"
              style={styles.primaryBtn}
              disabled={!publicKey.trim() || addKey.isPending}
              onClick={() => addKey.mutate()}
            >
              Add key
            </button>
            <button
              type="button"
              style={styles.secondaryBtn}
              disabled={generateKey.isPending || activeKeys.length >= data.limits.keys}
              onClick={() => generateKey.mutate()}
            >
              Generate a key for me
            </button>
          </div>
        </div>
      </section>

      <section style={styles.card} data-testid="setup-section">
        <h2 style={styles.h2}>Set up your computer</h2>
        {data.apps.length > 1 && (
          <div style={styles.row}>
            <label style={styles.label} htmlFor="app-select">App</label>
            <select
              id="app-select"
              value={selectedApp?.name ?? ''}
              onChange={(e) => setSelected(e.target.value)}
              style={styles.input}
            >
              {data.apps.map((a) => (
                <option key={a.id} value={a.name}>{a.name}</option>
              ))}
            </select>
          </div>
        )}
        <AppsSetupInstructions
          sshHost={data.sshHost}
          sshUser={data.sshUser}
          baseDomain={data.baseDomain}
          appName={selectedApp?.name}
        />
      </section>

      <p style={styles.muted} data-testid="apps-guide-footer">
        New to Apps? Read the{' '}
        <a
          href="https://github.com/league-infrastructure/student-accounts/blob/master/docs/apps-student-guide.md"
          target="_blank"
          rel="noreferrer"
          style={styles.link}
        >
          student guide
        </a>
        .
      </p>

      <ConfirmDialog
        open={deleteApp !== null}
        title={`Delete ${deleteApp?.name ?? 'app'}?`}
        message="The site goes offline within 5 minutes. You can reserve the name again later."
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
      {privateKey !== null && (
        <SecretShownOnceModal
          title="Your private deploy key"
          label="Private key"
          secret={privateKey}
          onClose={() => setPrivateKey(null)}
          extraActions={
            <button type="button" onClick={download} style={styles.secondaryBtn} data-testid="download-private-key">
              Download
            </button>
          }
        />
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: { maxWidth: 900, margin: '0 auto', padding: '1.5rem' },
  pageTitle: { fontSize: '1.5rem', fontWeight: 700, color: '#0f172a', margin: '0 0 1rem' },
  h2: { fontSize: '1.1rem', fontWeight: 600, color: '#1e293b', margin: '0 0 0.5rem' },
  card: { border: '1px solid #e2e8f0', borderRadius: 12, padding: '1.25rem', background: '#fff', marginBottom: '1rem' },
  muted: { color: '#64748b', fontSize: '0.85rem', margin: '0.25rem 0' },
  err: { color: '#b91c1c', fontSize: '0.85rem' },
  ok: { color: '#047857', fontSize: '0.85rem' },
  plainList: { listStyle: 'none', padding: 0, margin: '0.5rem 0' },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', margin: '0.4rem 0' },
  form: { display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '1rem', alignItems: 'flex-start' },
  label: { fontWeight: 600, color: '#475569', fontSize: '0.85rem' },
  input: { padding: '0.4rem 0.6rem', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.9rem' },
  link: { color: '#2563eb', fontSize: '0.85rem' },
  code: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: '0.8rem',
    background: '#f1f5f9',
    padding: '2px 6px',
    borderRadius: 4,
  },
  pill: { fontSize: '0.72rem', fontWeight: 600, padding: '2px 8px', borderRadius: 999, textTransform: 'uppercase' },
  pillOn: { background: '#d1fae5', color: '#065f46' },
  pillOff: { background: '#e2e8f0', color: '#475569' },
  smallBtn: { fontSize: '0.8rem', padding: '0.1rem 0.5rem', border: '1px solid #cbd5e1', borderRadius: 4, background: '#f8fafc', cursor: 'pointer' },
  dangerBtn: { fontSize: '0.8rem', padding: '0.15rem 0.6rem', border: '1px solid #fecaca', borderRadius: 4, background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' },
  primaryBtn: { fontSize: '0.85rem', fontWeight: 600, padding: '0.4rem 0.9rem', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', cursor: 'pointer' },
  secondaryBtn: { fontSize: '0.85rem', fontWeight: 600, padding: '0.4rem 0.9rem', borderRadius: 6, border: '1px solid #6366f1', background: '#eef2ff', color: '#3730a3', cursor: 'pointer' },
};
