/**
 * adminAppsRouter — instructor visibility and control over student apps and
 * deploy keys (sprint 004 T008). Mounted under /admin by routes/admin/index.ts,
 * so requireAuth + requireRole('admin') are inherited.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '../../services/prisma.js';
import { AppError, NotFoundError, ValidationError } from '../../errors.js';
import { adminBus, userBus } from '../../services/change-bus.js';
import { getConfig } from '../../services/config.js';
import { appsAccessProblem, canUseApps } from '../../services/apps/apps-access.js';

export const adminAppsRouter = Router();

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      if (err instanceof ValidationError) return next(new AppError(err.message, 400));
      next(err);
    });
  };

const actor = (req: Request): number => (req.session as any).userId as number;

function parseId(raw: unknown, what: string): number {
  const id = parseInt(String(raw), 10);
  if (!Number.isInteger(id)) throw new NotFoundError(`${what} not found`);
  return id;
}

const baseDomain = (): string => getConfig('APPS_BASE_DOMAIN') || 'apps.jointheleague.org';

function appView(a: any) {
  return {
    id: a.id,
    name: a.name,
    status: a.status,
    url: `https://${a.name}.${baseDomain()}`,
    createdAt: a.created_at,
  };
}

function keyView(k: any) {
  return {
    id: k.id,
    label: k.label,
    keyType: k.key_type,
    bits: k.bits ?? null,
    fingerprint: k.fingerprint,
    generated: k.generated,
    createdAt: k.created_at,
    lastUsedAt: k.last_used_at ?? null,
    revokedAt: k.revoked_at ?? null,
  };
}

adminAppsRouter.get(
  '/apps',
  wrap(async (_req, res) => {
    const rows = await (prisma as any).app.findMany({
      include: { user: { select: { id: true, username: true, display_name: true } } },
      orderBy: { name: 'asc' },
    });
    res.json({
      apps: rows.map((a: any) => ({
        ...appView(a),
        owner: { id: a.user.id, username: a.user.username ?? null, displayName: a.user.display_name ?? null },
      })),
    });
  }),
);

adminAppsRouter.get(
  '/users/:id/apps',
  wrap(async (req, res) => {
    const userId = parseId(req.params.id, 'User');
    const { users, apps, deployKeys } = req.services;
    const user = await users.findById(userId);
    if (!user) throw new NotFoundError('User not found');
    const [appRows, keyRows] = await Promise.all([apps.listForUser(userId), deployKeys.listForUser(userId)]);
    res.set('Cache-Control', 'no-store');
    res.json({
      allowsApps: !!(user as any).allows_apps,
      enabled: canUseApps(user as any),
      problem: appsAccessProblem(user as any),
      apps: appRows.map(appView),
      keys: keyRows.map(keyView),
    });
  }),
);

adminAppsRouter.patch(
  '/apps/:id',
  wrap(async (req, res) => {
    const id = parseId(req.params.id, 'App');
    const status = (req.body ?? {}).status;
    if (status !== 'active' && status !== 'disabled') {
      throw new AppError("status must be 'active' or 'disabled'", 400);
    }
    const updated = await req.services.apps.setStatus(id, status, actor(req));
    adminBus.notify('users');
    userBus.notifyUser(updated.user_id);
    res.json(appView(updated));
  }),
);

adminAppsRouter.delete(
  '/apps/:id',
  wrap(async (req, res) => {
    const id = parseId(req.params.id, 'App');
    const app = await (prisma as any).app.findUnique({ where: { id } });
    if (!app) throw new NotFoundError('App not found');
    await req.services.apps.delete(id, actor(req));
    adminBus.notify('users');
    userBus.notifyUser(app.user_id);
    res.status(204).end();
  }),
);

adminAppsRouter.delete(
  '/deploy-keys/:id',
  wrap(async (req, res) => {
    const id = parseId(req.params.id, 'Key');
    const key = await (prisma as any).deployKey.findUnique({ where: { id } });
    if (!key) throw new NotFoundError('Key not found');
    await req.services.deployKeys.revoke(id, actor(req));
    adminBus.notify('users');
    userBus.notifyUser(key.user_id);
    res.status(204).end();
  }),
);
