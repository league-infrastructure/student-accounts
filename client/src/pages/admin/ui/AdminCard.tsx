/**
 * Shared card primitives for the admin user page: AdminCard, CardTitle
 * (chevron collapse), Kv, StatusPill. Look matches the previous per-file
 * cardStyle / cardTitleStyle definitions (palette unchanged).
 */

import type { CSSProperties, ReactNode } from 'react';
import { useSectionState } from './useSectionState';

export const cardStyle: CSSProperties = {
  background: '#fff',
  border: '1px solid #e2e8f0',
  borderRadius: 8,
  padding: '16px 18px',
  marginBottom: 14,
  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
};

const dangerCardStyle: CSSProperties = {
  ...cardStyle,
  border: '1px solid #fecaca',
  background: '#fef2f2',
};

const cardTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 14,
  fontWeight: 700,
  color: '#0f172a',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

export function CardTitle({
  children,
  open,
  onToggle,
  danger,
}: {
  children: ReactNode;
  /** When `onToggle` is given the title renders a chevron button. */
  open?: boolean;
  onToggle?: () => void;
  danger?: boolean;
}) {
  const style: CSSProperties = danger ? { ...cardTitleStyle, color: '#b91c1c' } : cardTitleStyle;
  if (!onToggle) {
    return <h2 style={{ ...style, marginBottom: 10 }}>{children}</h2>;
  }
  return (
    <h2 style={{ ...style, marginBottom: open ? 10 : 0 }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        data-testid="card-title-toggle"
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          width: '100%',
        }}
      >
        <span aria-hidden style={{ display: 'inline-block', width: 12, fontSize: 10 }}>
          {open ? '▾' : '▸'}
        </span>
        <span>{children}</span>
      </button>
    </h2>
  );
}

export function AdminCard({
  title,
  sectionKey,
  defaultOpen = true,
  testId,
  danger,
  style,
  children,
}: {
  title: ReactNode;
  /** Persist open/closed under this key. Omit for a non-collapsible card. */
  sectionKey?: string;
  defaultOpen?: boolean;
  testId?: string;
  danger?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [open, toggle] = useSectionState(sectionKey, defaultOpen);
  const collapsible = !!sectionKey;
  return (
    <section data-testid={testId} style={{ ...(danger ? dangerCardStyle : cardStyle), ...style }}>
      <CardTitle
        open={open}
        onToggle={collapsible ? toggle : undefined}
        danger={danger}
      >
        {title}
      </CardTitle>
      {(!collapsible || open) && children}
    </section>
  );
}

export function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 8, fontSize: 13, marginBottom: 2 }}>
      <div style={{ color: '#64748b', minWidth: 100 }}>{k}</div>
      <div style={{ color: '#0f172a' }}>{v}</div>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const c =
    status === 'active' || status === 'approved' ? { bg: '#d1fae5', fg: '#065f46' }
    : status === 'pending' ? { bg: '#fef3c7', fg: '#92400e' }
    : status === 'suspended' ? { bg: '#fed7aa', fg: '#9a3412' }
    : { bg: '#e2e8f0', fg: '#475569' };
  return (
    <span style={{ fontSize: 11, padding: '2px 8px', background: c.bg, color: c.fg, borderRadius: 999, fontWeight: 600 }}>
      {status}
    </span>
  );
}

/**
 * A card that can also render chrome-less, so two cards can share one
 * AdminCard (e.g. Sign-in & laptop). The test id stays on the inner element.
 */
export function EmbeddableCard({
  embedded,
  testId,
  title,
  sectionKey,
  children,
}: {
  embedded?: boolean;
  testId?: string;
  title: ReactNode;
  sectionKey?: string;
  children: ReactNode;
}) {
  if (embedded) return <div data-testid={testId}>{children}</div>;
  return (
    <AdminCard title={title} sectionKey={sectionKey} testId={testId}>
      {children}
    </AdminCard>
  );
}
