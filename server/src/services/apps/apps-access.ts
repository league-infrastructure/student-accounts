/** Who may use student apps (sprint 004 T005). */
import { getConfig } from '../config';
import { isValidRosterId } from '../laptop/roster-ids';

export const APP_NAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export interface AppsUser {
  is_active: boolean;
  username: string | null;
  allows_apps: boolean;
  role: string;
}

export type AppsAccessProblem = 'inactive' | 'no_username' | 'not_enabled';

export function reservedAppNames(): Set<string> {
  return new Set(
    (getConfig('APPS_RESERVED_NAMES') ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function appsAccessProblem(user: AppsUser): AppsAccessProblem | null {
  if (!user.is_active) return 'inactive';
  if (!isValidRosterId(user.username)) return 'no_username';
  if (!user.allows_apps && user.role !== 'admin') return 'not_enabled';
  return null;
}

export function canUseApps(user: AppsUser): boolean {
  return appsAccessProblem(user) === null;
}

/** Student-readable text for an access problem. */
export function appsAccessMessage(problem: AppsAccessProblem): string {
  switch (problem) {
    case 'inactive':
      return 'Your account is not active.';
    case 'no_username':
      return 'You need a laptop username before you can use apps.';
    case 'not_enabled':
      return 'Apps are not enabled for your account.';
  }
}
