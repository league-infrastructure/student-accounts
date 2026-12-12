/**
 * UserDetailPanel — admin detail view for a single user.
 *
 * Layout (top-down):
 *   1. Identity card — display name, role selector, and one line per identity:
 *      Google email(s), GitHub username(s), laptop username, League
 *      student email (with a Create button for students who lack one).
 *   2. Credentials card — username + password on one row.
 *   3. Laptop login, Groups, LLM proxy cards.
 *   4. Pike13 (read-only; only shown if linked).
 *   5. Danger zone (student-only) — full deprovision.
 */

import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { prettifyName } from './utils/prettifyName';
import UserGroupsCard from './UserGroupsCard';
import UserLlmProxyCard from './UserLlmProxyCard';
import UserCredentialsCard from './UserCredentialsCard';
import UserLaptopCard from './UserLaptopCard';
import MergeWithDialog from './MergeWithDialog';
import { useAuth } from '../../context/AuthContext';
import { isStudentLeagueEmail } from '../../lib/email-domain';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Pike13Result =
  | { present: false }
  | { present: true; person: Pike13Person }
  | { present: true; error: string };

interface Pike13Person {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  status?: string;
  custom_fields?: Record<string, unknown>;
}

interface UserDetail {
  id: number;
  email: string;
  displayName: string | null;
  role: string;
  cohort: { id: number; name: string } | null;
  createdAt: string;
  logins: Login[];
  externalAccounts: ExternalAccount[];
  /** Laptop login fields (sprint 002 T006); read by UserLaptopCard. */
  username?: string | null;
  laptop_roster_dirty?: boolean;
  laptop_login_state?: string;
}

interface Login {
  id: number;
  provider: string;
  providerUserId: string;
  providerEmail: string | null;
  providerUsername: string | null;
  createdAt: string;
}

interface ExternalAccount {
  id: number;
  type: string;
  status: string;
  externalId: string | null;
  statusChangedAt: string | null;
  scheduledDeleteAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function fetchUserDetail(id: string): Promise<UserDetail> {
  const res = await fetch(`/api/admin/users/${id}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

type Role = 'student' | 'staff' | 'admin';

async function putRole(userId: number, role: Role): Promise<void> {
  const res = await fetch(`/api/admin/users/${userId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
}

async function apiPost(path: string): Promise<any> {
  const res = await fetch(path, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return body;
}

// ---------------------------------------------------------------------------
// UserDetailPanel component
// ---------------------------------------------------------------------------

export default function UserDetailPanel() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();

  const numericId = id ? parseInt(id, 10) : NaN;
  const userQuery = useQuery<UserDetail>({
    queryKey: ['admin', 'users', numericId, 'detail'],
    queryFn: () => fetchUserDetail(id!),
    enabled: Number.isFinite(numericId),
  });

  const user = userQuery.data ?? null;
  const loading = userQuery.isLoading;
  const pageError = userQuery.error ? (userQuery.error as Error).message : '';

  // Pike13 is an external read-only lookup; not invalidated by admin
  // mutations, so a plain useQuery with a long stale time is fine.
  const pike13Query = useQuery<Pike13Result>({
    queryKey: ['admin', 'users', numericId, 'pike13'],
    queryFn: async () => {
      const r = await fetch(`/api/admin/users/${id}/pike13`);
      if (!r.ok) return { present: true, error: 'Network error fetching Pike13 data' };
      return r.json();
    },
    enabled: Number.isFinite(numericId),
    staleTime: 60_000,
  });
  const pike13Data = pike13Query.data ?? null;

  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ['admin', 'users', numericId, 'detail'],
    });

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  async function run<T>(fn: () => Promise<T>, confirmMsg?: string): Promise<void> {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true); setActionError('');
    try { await fn(); await refresh(); }
    catch (err: any) { setActionError(err.message ?? 'Action failed'); }
    finally { setBusy(false); }
  }

  async function provisionStudent() {
    if (!user) return;
    await run(
      () => apiPost(`/api/admin/users/${user.id}/provision-workspace`),
      `Create a @students.jointheleague.org account for ${prettifyNameFromUser()}?\n\n` +
        `A Google Workspace account will be provisioned in the student's cohort OU.`,
    );
  }

  async function changeRole(next: Role) {
    if (!user) return;
    const name = prettifyNameFromUser();
    const confirmMsg = {
      admin: `Make ${name} an admin?\n\nAdmins can see and change every user and all settings.`,
      staff: `Make ${name} staff?`,
      student: `Change ${name} to a student? They will lose staff and admin access.`,
    }[next];
    await run(() => putRole(user.id, next), confirmMsg);
  }

  async function deprovision() {
    if (!user) return;
    const eligible = user.externalAccounts.filter(
      (a) => (a.type === 'workspace' || a.type === 'claude') &&
             (a.status === 'active' || a.status === 'suspended'),
    );
    const list = eligible.length === 0
      ? '  (no active workspace or claude accounts — no-op)'
      : eligible.map((a) => `  • ${a.type} [${a.status}] (id=${a.id})`).join('\n');
    await run(
      () => apiPost(`/api/admin/users/${user.id}/deprovision`),
      `Deprovision student ${user.email}?\n\nAccounts to be removed:\n${list}\n\nThis cannot be undone.`,
    );
  }

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------

  function prettifyNameFromUser(): string {
    if (!user) return '';
    return prettifyName({ email: user.email, displayName: user.displayName });
  }

  if (loading) return <p style={loadingStyle}>Loading user…</p>;
  if (pageError) return <p style={errorStyle}>{pageError}</p>;
  if (!user) return null;

  const role = (user.role ?? '').toLowerCase();
  const isStudent = role === 'student';
  const isOwnAccount = currentUser?.id === user.id;
  const identities = identityLines(user);
  const hasLeagueAccount = user.externalAccounts.some(
    (a) => a.type === 'workspace' && a.status !== 'removed',
  );
  const canCreateLeague = isStudent && !hasLeagueAccount;

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div style={pageStyle}>
      <button style={backButtonStyle} onClick={() => navigate('/admin/users')}>
        ← Back to Users
      </button>

      {actionError && (
        <div style={actionErrorStyle} role="alert">
          <strong>Error: </strong>
          <span style={{ whiteSpace: 'pre-wrap' }}>{actionError}</span>
          <button
            style={dismissButtonStyle}
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
          >×</button>
        </div>
      )}

      {/* ================================================================== */}
      {/* 1. Identity                                                         */}
      {/* ================================================================== */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>{prettifyNameFromUser()}</h1>
          <select
            aria-label="Role"
            value={role || 'student'}
            disabled={busy || isOwnAccount}
            title={isOwnAccount ? 'You cannot change your own role.' : 'Change role'}
            onChange={(e) => void changeRole(e.target.value as Role)}
            style={{ ...roleBadgeStyle(role), border: '1px solid #cbd5e1', cursor: isOwnAccount ? 'not-allowed' : 'pointer' }}
          >
            <option value="student">Student</option>
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
          </select>
          {user.cohort && (
            <span style={{ color: '#64748b', fontSize: 13 }}>· cohort: {user.cohort.name}</span>
          )}
          <span style={{ marginLeft: 'auto' }}>
            {/* Admin manual merge (sprint 002 "laptop accounts" T008) */}
            <MergeWithDialog
              userId={user.id}
              userName={prettifyNameFromUser()}
              onMerged={(survivorId) => {
                queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
                navigate(`/users/${survivorId}`);
              }}
            />
          </span>
        </div>
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {identities.map((line) => (
            <div key={`${line.kind}:${line.text}`} style={identityLineStyle}>
              <IdentityIcon kind={line.kind} />
              <span style={{ fontFamily: line.kind === 'email' ? undefined : monoFont }}>{line.text}</span>
            </div>
          ))}
          {canCreateLeague && (
            <div style={identityLineStyle}>
              <IdentityIcon kind="league" />
              <span style={{ color: '#64748b', fontStyle: 'italic' }}>No League account</span>
              <button
                type="button"
                style={smallButtonStyle}
                disabled={busy || !user.cohort}
                title={user.cohort ? undefined : 'Assign a cohort before creating a League account.'}
                onClick={provisionStudent}
              >
                Create League account
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ================================================================== */}
      {/* 1a. Credentials (sprint 002 "laptop accounts" T005)                 */}
      {/* ================================================================== */}
      <UserCredentialsCard
        userId={user.id}
        userName={prettifyNameFromUser()}
      />

      {/* ================================================================== */}
      {/* 1a'. Laptop login (sprint 002 "laptop accounts" T006)               */}
      {/* ================================================================== */}
      <UserLaptopCard
        userId={user.id}
        userName={prettifyNameFromUser()}
      />

      {/* ================================================================== */}
      {/* 1b. Groups (Sprint 012 T006)                                         */}
      {/* ================================================================== */}
      <UserGroupsCard
        userId={user.id}
        userName={prettifyNameFromUser()}
      />

      {/* ================================================================== */}
      {/* 1c. LLM Proxy access (Sprint 013 T005)                               */}
      {/* ================================================================== */}
      <UserLlmProxyCard
        userId={user.id}
        userName={prettifyNameFromUser()}
      />

      {/* ================================================================== */}
      {/* 5. Pike13 (read-only; only if linked)                                */}
      {/* ================================================================== */}
      {pike13Data?.present === true && (
        <AccountCard title="Pike13">
          {'error' in pike13Data ? (
            <div style={{ color: '#b45309' }}>Pike13 data unavailable: {pike13Data.error}</div>
          ) : (
            <>
              <Kv k="Name" v={`${pike13Data.person.first_name} ${pike13Data.person.last_name}`} />
              <Kv k="Email" v={pike13Data.person.email} />
              {pike13Data.person.phone && <Kv k="Phone" v={pike13Data.person.phone} />}
              {pike13Data.person.status && <Kv k="Status" v={pike13Data.person.status} />}
              <Kv k="Pike13 ID" v={String(pike13Data.person.id)} />
              <div style={mutedHintStyle}>Managed in Pike13 — no admin action available here.</div>
            </>
          )}
        </AccountCard>
      )}

      {/* ================================================================== */}
      {/* 7. Danger zone                                                       */}
      {/* ================================================================== */}
      {isStudent && (
        <section style={dangerZoneStyle}>
          <h3 style={{ margin: '0 0 6px', color: '#b91c1c', fontSize: 14 }}>Danger Zone</h3>
          <p style={{ margin: '0 0 10px', fontSize: 13, color: '#475569' }}>
            Removes the student's League Workspace account. Pike13 and their own Google/GitHub logins are not touched.
          </p>
          <ActionButton variant="danger" disabled={busy} onClick={deprovision}>
            Deprovision Student
          </ActionButton>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Identity lines
// ---------------------------------------------------------------------------

type IdentityKind = 'google' | 'github' | 'laptop' | 'league' | 'email';

interface IdentityLine {
  kind: IdentityKind;
  text: string;
}

/**
 * One line per way we know this person: Google sign-in email(s), GitHub
 * username(s), laptop login username and @students.jointheleague.org address.
 * The primary email gets its own line only if no other line shows it.
 */
export function identityLines(user: Pick<UserDetail, 'email' | 'username' | 'logins' | 'externalAccounts'>): IdentityLine[] {
  const out: IdentityLine[] = [];
  const seen = new Set<string>();
  const add = (kind: IdentityKind, text?: string | null) => {
    if (!text) return;
    const key = `${kind}:${text.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ kind, text });
  };
  for (const l of user.logins) {
    if (l.provider === 'google') add('google', l.providerEmail);
  }
  for (const l of user.logins) {
    if (l.provider === 'github') add('github', l.providerUsername ?? l.providerEmail);
  }
  add('laptop', user.username);
  for (const a of user.externalAccounts) {
    if (a.type === 'workspace' && a.status !== 'removed' && a.externalId && isStudentLeagueEmail(a.externalId)) {
      add('league', a.externalId);
    }
  }
  const shown = out.some((l) => l.text.toLowerCase() === user.email.toLowerCase());
  if (!shown) add('email', user.email);
  return out;
}

const IDENTITY_ICONS: Record<IdentityKind, { src?: string; label: string }> = {
  google: { src: 'https://www.google.com/favicon.ico', label: 'Google' },
  github: { src: 'https://github.githubassets.com/favicons/favicon.svg', label: 'GitHub' },
  laptop: { label: 'Laptop' },
  league: { src: 'https://images.jointheleague.org/logos/flag.png', label: 'League' },
  email: { label: 'Email' },
};

function IdentityIcon({ kind }: { kind: IdentityKind }) {
  const icon = IDENTITY_ICONS[kind];
  if (kind === 'laptop') {
    return (
      <svg role="img" aria-label="Laptop" width={16} height={16} viewBox="0 0 24 24" fill="none"
        stroke="#475569" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <title>Laptop</title>
        <rect x="4" y="5" width="16" height="11" rx="1.5" />
        <path d="M2 19h20" />
      </svg>
    );
  }
  if (!icon.src) {
    return <span aria-label={icon.label} title={icon.label} style={{ width: 16, textAlign: 'center' }}>✉</span>;
  }
  return <img src={icon.src} alt={icon.label} title={icon.label} style={{ width: 16, height: 16 }} />;
}

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

function AccountCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={cardStyle}>
      <h2 style={cardTitleStyle}>{title}</h2>
      {children}
    </section>
  );
}

function Kv({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 8, fontSize: 13, marginBottom: 2 }}>
      <div style={{ color: '#64748b', minWidth: 100 }}>{k}</div>
      <div style={{ color: '#0f172a' }}>{v}</div>
    </div>
  );
}

type ButtonVariant = 'primary' | 'warning' | 'danger';

function ActionButton({
  variant,
  disabled,
  onClick,
  children,
  title,
}: {
  variant: ButtonVariant;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  const bg = variant === 'primary' ? '#2563eb' : variant === 'warning' ? '#d97706' : '#dc2626';
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{
        padding: '7px 14px',
        background: bg,
        color: '#fff',
        border: 'none',
        borderRadius: 6,
        fontWeight: 600,
        fontSize: 13,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  );
}

function roleBadgeStyle(role: string): React.CSSProperties {
  const palette: Record<string, { bg: string; fg: string }> = {
    admin:   { bg: '#fef3c7', fg: '#92400e' },
    staff:   { bg: '#dbeafe', fg: '#1e40af' },
    student: { bg: '#ecfccb', fg: '#3f6212' },
  };
  const { bg, fg } = palette[role] ?? palette.student;
  return { fontSize: 12, padding: '2px 8px', background: bg, color: fg, borderRadius: 999, fontWeight: 600 };
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const pageStyle: React.CSSProperties = { maxWidth: 780 };
const monoFont = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const identityLineStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 14,
  color: '#0f172a',
};
const smallButtonStyle: React.CSSProperties = {
  padding: '2px 10px',
  fontSize: 12,
  border: '1px solid #2563eb',
  borderRadius: 4,
  background: '#fff',
  color: '#2563eb',
  cursor: 'pointer',
};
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
const dangerZoneStyle: React.CSSProperties = {
  ...cardStyle,
  border: '1px solid #fecaca',
  background: '#fef2f2',
};
const mutedHintStyle: React.CSSProperties = {
  marginTop: 8,
  fontSize: 12,
  color: '#94a3b8',
  fontStyle: 'italic',
};
const backButtonStyle: React.CSSProperties = {
  background: 'none',
  border: '1px solid #e2e8f0',
  borderRadius: 6,
  padding: '4px 10px',
  cursor: 'pointer',
  marginBottom: 14,
  fontSize: 13,
};
const loadingStyle: React.CSSProperties = { color: '#64748b' };
const errorStyle: React.CSSProperties = { color: '#dc2626' };
const actionErrorStyle: React.CSSProperties = {
  position: 'relative',
  background: '#fef2f2',
  border: '1px solid #fecaca',
  color: '#991b1b',
  padding: '10px 36px 10px 12px',
  borderRadius: 6,
  fontSize: 13,
  marginBottom: 14,
};
const dismissButtonStyle: React.CSSProperties = {
  position: 'absolute',
  right: 8,
  top: 8,
  background: 'transparent',
  border: 'none',
  color: '#991b1b',
  fontSize: 18,
  cursor: 'pointer',
  lineHeight: 1,
};
