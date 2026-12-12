/**
 * UserCredentialsCard — admin controls for a student's sign-in credentials
 * (sprint 002 "laptop accounts" T005, SUC-003).
 *
 * One row: [username] [password] [Generate] [Save] [Email credentials]
 *
 *   - Save        → PUT /api/admin/users/:id/credentials { username?, password? }
 *                   (only the fields that changed; blank password = keep it)
 *   - Generate    → GET /api/admin/credentials/generate-password; the
 *                   suggestion goes in the password field. Nothing is stored
 *                   until Save.
 *   - Email credentials → POST .../credentials/email to the notification
 *                   (else primary) address, prompting if neither can receive
 *                   mail. Never saves: it is disabled while there are unsaved
 *                   changes. Includes the password when the field holds the
 *                   one just saved.
 *
 * Plaintext invariant: the password exists only in this component's state
 * (the field) and is cleared once emailed or when the card unmounts. It is
 * never written to storage or re-fetched.
 */

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../context/ToastContext';

export interface CredentialsState {
  username: string | null;
  hasPassword: boolean;
  laptopLogin: boolean;
  displayName: string;
  primaryEmail: string;
  notificationEmail: string | null;
}

interface SetResult {
  username: string | null;
  password?: string;
}

type EmailResult = { sent: true } | { sent: false; skipped: true; reason: string };

interface Props {
  userId: number;
  userName?: string;
}

export const MIN_PASSWORD_LENGTH = 4;

/** Addresses under the reserved `.invalid` TLD cannot receive mail. */
export function isUndeliverable(address: string): boolean {
  const at = address.lastIndexOf('@');
  if (at === -1) return false;
  const domain = address.slice(at + 1).toLowerCase().replace(/\.+$/, '');
  return domain === 'invalid' || domain.endsWith('.invalid');
}

/** The address the email dialog starts with: notification, else primary, unless undeliverable. */
export function defaultRecipient(state: Pick<CredentialsState, 'notificationEmail' | 'primaryEmail'> | undefined): string {
  if (!state) return '';
  const candidate = state.notificationEmail ?? state.primaryEmail ?? '';
  return candidate && !isUndeliverable(candidate) ? candidate : '';
}

async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => ({}));
  return (body as { error?: string }).error ?? `HTTP ${res.status}`;
}

async function putCredentials(
  userId: number,
  body: { username?: string; password?: string },
): Promise<SetResult> {
  const res = await fetch(`/api/admin/users/${userId}/credentials`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

/** A suggested password from the server's word list. Not stored. */
async function fetchGeneratedPassword(): Promise<{ password: string }> {
  const res = await fetch('/api/admin/credentials/generate-password');
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function postEmail(
  userId: number,
  body: { to: string; password?: string; note?: string },
): Promise<EmailResult> {
  const res = await fetch(`/api/admin/users/${userId}/credentials/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

export default function UserCredentialsCard({ userId }: Props) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const { data: state, error: queryError } = useQuery<CredentialsState>({
    queryKey: ['admin', 'users', userId, 'credentials'],
    queryFn: async () => {
      const res = await fetch(`/api/admin/users/${userId}/credentials`);
      if (!res.ok) throw new Error(await readError(res));
      return res.json();
    },
    enabled: Number.isFinite(userId),
  });

  const refetch = () =>
    queryClient.invalidateQueries({ queryKey: ['admin', 'users', userId, 'credentials'] });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [usernameInput, setUsernameInput] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  useEffect(() => {
    // Follow the server value until the admin starts typing.
    if (!usernameTouched) setUsernameInput(state?.username ?? '');
  }, [state?.username, usernameTouched]);

  /** Typed or generated password. Blank means "keep the current one". */
  const [passwordInput, setPasswordInput] = useState('');
  /** The plaintext the server already stored (after Save);
   *  kept only in component state so it can go into the email. */
  const [savedPlaintext, setSavedPlaintext] = useState<string | null>(null);

  const usernameChanged = usernameInput.trim() !== '' && usernameInput.trim() !== (state?.username ?? '');
  const passwordChanged = passwordInput !== '' && passwordInput !== savedPlaintext;

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e: any) {
      setError(e?.message ?? 'Request failed');
      showToast(e?.message ?? 'Request failed', 'error');
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  /** Save whatever changed. Returns false if validation or the request failed. */
  async function save(): Promise<boolean> {
    if (!usernameChanged && !passwordChanged) return true;
    if (passwordChanged && passwordInput.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return false;
    }
    const body: { username?: string; password?: string } = {};
    if (usernameChanged) body.username = usernameInput.trim();
    if (passwordChanged) body.password = passwordInput;
    const result = await run(() => putCredentials(userId, body));
    if (!result) return false;
    setUsernameTouched(false);
    if (passwordChanged) setSavedPlaintext(passwordInput);
    await refetch();
    return true;
  }

  async function onSave() {
    if (await save()) showToast('Credentials saved', 'success');
  }

  async function onGenerate() {
    const result = await run(() => fetchGeneratedPassword());
    if (!result?.password) return;
    setPasswordInput(result.password);
  }

  async function onEmail() {
    if (usernameChanged || passwordChanged) return;
    let to = defaultRecipient(state);
    if (!to) {
      to = (window.prompt('Email credentials to which address?') ?? '').trim();
      if (!to) return;
    }
    if (isUndeliverable(to)) {
      setError('That address cannot receive mail (.invalid).');
      return;
    }
    const body: { to: string; password?: string } = { to };
    if (passwordInput && passwordInput === savedPlaintext) body.password = passwordInput;
    const result = await run(() => postEmail(userId, body));
    if (!result) return;
    if (result.sent) {
      showToast(`Credentials emailed to ${to}`, 'success');
      // Delivered; drop the plaintext.
      setPasswordInput('');
      setSavedPlaintext(null);
    } else {
      showToast(`Email not sent: ${result.reason}`, 'info');
    }
  }

  const loading = !state;

  return (
    <section data-testid="credentials-card" style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
        <h2 style={{ ...cardTitleStyle, margin: 0 }}>Credentials</h2>
        <span style={{ fontSize: 12, color: '#64748b' }}>Credentials used for League Ubuntu accounts.</span>
      </div>

      {(error || queryError) && (
        <div role="alert" style={errorStyle}>
          {error ?? (queryError as Error).message}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          id="credentials-username"
          type="text"
          autoComplete="off"
          aria-label="Username"
          value={usernameInput}
          placeholder={loading ? 'Loading…' : 'username'}
          disabled={busy || loading}
          onChange={(e) => {
            setUsernameTouched(true);
            setUsernameInput(e.target.value);
          }}
          style={{ ...inputStyle, fontFamily: monoFont }}
        />
        <input
          type="text"
          autoComplete="off"
          aria-label="Password"
          value={passwordInput}
          placeholder={loading ? '' : state.hasPassword ? 'password (unchanged)' : 'no password'}
          disabled={busy || loading}
          onChange={(e) => setPasswordInput(e.target.value)}
          style={{ ...inputStyle, fontFamily: monoFont }}
        />
        <button
          type="button"
          onClick={onGenerate}
          disabled={busy || loading}
          style={tinyButtonStyle(busy || loading)}
        >
          Generate
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={busy || loading || (!usernameChanged && !passwordChanged)}
          style={buttonStyle('neutral', busy || loading || (!usernameChanged && !passwordChanged))}
        >
          Save
        </button>
        <button
          type="button"
          onClick={onEmail}
          disabled={busy || loading || usernameChanged || passwordChanged}
          title={usernameChanged || passwordChanged ? 'Save your changes first' : undefined}
          style={buttonStyle('neutral', busy || loading || usernameChanged || passwordChanged)}
        >
          Email credentials
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const monoFont = 'ui-monospace, SFMono-Regular, Menlo, monospace';

function buttonStyle(variant: 'primary' | 'neutral', disabled = false): React.CSSProperties {
  const palette =
    variant === 'primary'
      ? { bg: '#2563eb', fg: '#fff', border: '1px solid #2563eb' }
      : { bg: '#f1f5f9', fg: '#0f172a', border: '1px solid #cbd5e1' };
  return {
    padding: '6px 12px',
    background: palette.bg,
    color: palette.fg,
    border: palette.border,
    borderRadius: 6,
    fontWeight: 600,
    fontSize: 13,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  };
}

function tinyButtonStyle(disabled = false): React.CSSProperties {
  return {
    padding: '3px 8px',
    background: '#fff',
    color: '#334155',
    border: '1px solid #cbd5e1',
    borderRadius: 4,
    fontSize: 12,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  };
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #e2e8f0',
  borderRadius: 8,
  padding: '16px 18px',
  marginBottom: 14,
  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
};

const cardTitleStyle: React.CSSProperties = {
  margin: '0 0 10px',
  fontSize: 14,
  fontWeight: 700,
  color: '#0f172a',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

const errorStyle: React.CSSProperties = {
  fontSize: 13,
  color: '#991b1b',
  background: '#fee2e2',
  border: '1px solid #fecaca',
  padding: '8px 10px',
  borderRadius: 6,
  marginBottom: 10,
};

const inputStyle: React.CSSProperties = {
  padding: '6px 10px',
  fontSize: 13,
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  background: '#fff',
  width: 200,
  boxSizing: 'border-box',
};
