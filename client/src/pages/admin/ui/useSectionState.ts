/**
 * useSectionState — persisted open/closed state for a collapsible card.
 *
 * All sections share one localStorage entry (`admin.userPage.sections`),
 * a JSON object of `{ [key]: boolean }`. Storage failures (private mode,
 * quota, corrupt JSON) degrade to in-memory state.
 */

import { useCallback, useState } from 'react';

export const SECTION_STORAGE_KEY = 'admin.userPage.sections';

function readAll(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(SECTION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeKey(key: string, open: boolean): void {
  try {
    const all = readAll();
    all[key] = open;
    window.localStorage.setItem(SECTION_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignore: state still works in memory */
  }
}

export function useSectionState(
  key: string | undefined,
  defaultOpen = true,
): [boolean, () => void] {
  const [open, setOpen] = useState<boolean>(() => {
    if (!key) return defaultOpen;
    const stored = readAll()[key];
    return typeof stored === 'boolean' ? stored : defaultOpen;
  });

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (key) writeKey(key, next);
      return next;
    });
  }, [key]);

  return [open, toggle];
}
