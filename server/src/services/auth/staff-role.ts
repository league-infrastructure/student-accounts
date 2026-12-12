/**
 * Staff role helpers shared by sign-in, approval, the admin role control and
 * the Workspace staff sync.
 *
 * Membership of GOOGLE_STAFF_OU_PATH normally decides who is staff. An admin
 * may also make someone staff whose account is outside that OU; that choice is
 * recorded on the role_changed audit event (outside_staff_ou: true) so the
 * automatic paths do not undo it. People who are in the OU get no such mark:
 * they still lose staff when they leave it.
 */

import type { GoogleWorkspaceAdminClient } from '../google-workspace/google-workspace-admin.client.js';
import { createLogger } from '../logger.js';
import { resolveStaffOuPath } from './sign-in.handler.js';

const logger = createLogger('staff-role');

const STAFF_DOMAIN = '@jointheleague.org';

/** The user's @jointheleague.org address, proven by a Google login; else null. */
export function leagueGoogleEmail(
  logins: Array<{ provider: string; provider_email: string | null }>,
): string | null {
  const login = logins.find(
    (l) => l.provider === 'google' && l.provider_email?.toLowerCase().endsWith(STAFF_DOMAIN),
  );
  return login?.provider_email ?? null;
}

/** True/false from Google; null when it cannot be determined. Never throws. */
export async function isInStaffOu(
  client: Pick<GoogleWorkspaceAdminClient, 'getUserOU'>,
  email: string,
): Promise<boolean | null> {
  const staffOu = resolveStaffOuPath();
  if (staffOu === null) return null;
  try {
    const ou = await client.getUserOU(email);
    return ou === staffOu || ou.startsWith(`${staffOu}/`);
  } catch (err) {
    logger.warn({ err }, '[staff-role] staff OU lookup failed');
    return null;
  }
}

/** Did an admin deliberately make this user staff despite the OU? */
export async function hasManualStaffRole(db: any, userId: number): Promise<boolean> {
  const last = await db.auditEvent.findFirst({
    where: { action: 'role_changed', target_user_id: userId },
    orderBy: { id: 'desc' },
    select: { details: true },
  });
  const details = last?.details as { new_role?: string; outside_staff_ou?: boolean } | null | undefined;
  return details?.new_role === 'staff' && details?.outside_staff_ou === true;
}
