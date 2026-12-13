/**
 * Tests for the shared admin card primitives (sprint 004 T002).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  AdminCard,
  Kv,
  StatusPill,
  SECTION_STORAGE_KEY,
} from '../../client/src/pages/admin/ui';

describe('AdminCard', () => {
  beforeEach(() => window.localStorage.clear());

  it('renders title and children', () => {
    render(<AdminCard title="Things" sectionKey="things"><p>body</p></AdminCard>);
    expect(screen.getByText('Things')).toBeInTheDocument();
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('collapses on click and persists the state', () => {
    const { unmount } = render(
      <AdminCard title="Things" sectionKey="things"><p>body</p></AdminCard>,
    );
    fireEvent.click(screen.getByTestId('card-title-toggle'));
    expect(screen.queryByText('body')).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(SECTION_STORAGE_KEY)!)).toEqual({ things: false });

    unmount();
    render(<AdminCard title="Things" sectionKey="things"><p>body</p></AdminCard>);
    expect(screen.queryByText('body')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('card-title-toggle'));
    expect(screen.getByText('body')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(SECTION_STORAGE_KEY)!)).toEqual({ things: true });
  });

  it('keeps separate keys independent', () => {
    window.localStorage.setItem(SECTION_STORAGE_KEY, JSON.stringify({ a: false }));
    render(
      <>
        <AdminCard title="A" sectionKey="a"><p>a-body</p></AdminCard>
        <AdminCard title="B" sectionKey="b"><p>b-body</p></AdminCard>
      </>,
    );
    expect(screen.queryByText('a-body')).not.toBeInTheDocument();
    expect(screen.getByText('b-body')).toBeInTheDocument();
  });

  it('survives corrupt storage', () => {
    window.localStorage.setItem(SECTION_STORAGE_KEY, '{not json');
    render(<AdminCard title="A" sectionKey="a"><p>a-body</p></AdminCard>);
    expect(screen.getByText('a-body')).toBeInTheDocument();
  });

  it('is not collapsible without a sectionKey', () => {
    render(<AdminCard title="Fixed"><p>body</p></AdminCard>);
    expect(screen.queryByTestId('card-title-toggle')).not.toBeInTheDocument();
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('Kv and StatusPill render their content', () => {
    render(<><Kv k="Key" v="Value" /><StatusPill status="active" /></>);
    expect(screen.getByText('Key')).toBeInTheDocument();
    expect(screen.getByText('Value')).toBeInTheDocument();
    expect(screen.getByText('active')).toBeInTheDocument();
  });
});
