import { Request, Response, NextFunction, RequestHandler } from 'express';

type UserRole = 'student' | 'staff' | 'admin';

/** The signed-in user's role right now (the real admin's while impersonating). */
export function currentRole(req: Request): UserRole | undefined {
  const liveUser = (req as any).realAdmin ?? (req as any).user;
  return liveUser?.role ?? (req.session as any).role;
}

/**
 * requireRole — role guard.
 *
 * Returns a middleware that checks the signed-in user's role against the
 * allowed roles. The role comes from the user row Passport loads on every
 * request, so a promotion or demotion applies at once; the copy taken at
 * sign-in (req.session.role) is only a fallback. While an admin is
 * impersonating, the real admin's role counts.
 * If the role is not in the allowed list, responds with 403.
 *
 * Must be used after requireAuth (which ensures req.session.userId is set).
 *
 * Usage:
 *   router.get('/staff/directory', requireAuth, requireRole('staff', 'admin'), handler);
 */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = currentRole(req);
    if (!role || !roles.includes(role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}
