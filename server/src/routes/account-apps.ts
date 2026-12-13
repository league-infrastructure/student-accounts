/**
 * accountAppsRouter — student self-service for apps and deploy keys
 * (sprint 004 T007). Mounted under /api; every route is behind requireAuth and
 * acts on the signed-in user (session.userId, same as routes/account.ts).
 *
 * The generate-key route returns a private key exactly once. It is never
 * stored or logged: pino-http logs only request/response metadata (no
 * bodies), nothing here logs the payload, and the response is no-store.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { AppError, NotFoundError, ValidationError } from '../errors.js';
import { userBus } from '../services/change-bus.js';
import { getConfig } from '../services/config.js';
import { appsAccessProblem, canUseApps } from '../services/apps/apps-access.js';
import { intConfig } from '../services/apps/app.service.js';

export const accountAppsRouter = Router();

export const PRIVATE_KEY_FILENAME = 'league-apps_ed25519';

type Handler = (req: Request, res: Response) => Promise<void>;
const wrap =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      // The ticket's contract is 400 for invalid input (ValidationError is 422 elsewhere).
      if (err instanceof ValidationError) return next(new AppError(err.message, 400));
      next(err);
    });
  };

const uid = (req: Request): number => (req.session as any).userId as number;

function parseId(raw: unknown, what: string): number {
  const id = parseInt(String(raw), 10);
  if (!Number.isInteger(id)) throw new NotFoundError(`${what} not found`);
  return id;
}

function baseDomain(): string {
  return getConfig('APPS_BASE_DOMAIN') || 'apps.jointheleague.org';
}
function sshHost(): string {
  return getConfig('APPS_SSH_HOST') || 'apps.jointheleague.org';
}
function sshUser(): string {
  return getConfig('APPS_SSH_USER') || 'deploy';
}

function appView(a: any) {
  return {
    id: a.id,
    name: a.name,
    status: a.status,
    url: `https://${a.name}.${baseDomain()}`,
    gitRemote: `${sshUser()}@${sshHost()}:${a.name}`,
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

accountAppsRouter.get(
  '/account/apps',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const { users, apps, deployKeys } = req.services;
    const user = await users.findById(userId);
    const [appRows, keyRows] = await Promise.all([apps.listForUser(userId), deployKeys.listForUser(userId)]);
    res.set('Cache-Control', 'no-store');
    res.json({
      enabled: canUseApps(user as any),
      problem: appsAccessProblem(user as any),
      username: (user as any).username ?? null,
      limits: {
        apps: intConfig('APPS_MAX_PER_USER', 3),
        keys: intConfig('APPS_MAX_KEYS_PER_USER', 10),
      },
      baseDomain: baseDomain(),
      sshHost: sshHost(),
      sshUser: sshUser(),
      apps: appRows.map(appView),
      keys: keyRows.map(keyView),
    });
  }),
);

accountAppsRouter.post(
  '/account/apps',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const app = await req.services.apps.create(userId, (req.body ?? {}).name, userId);
    userBus.notifyUser(userId);
    res.status(201).json(appView(app));
  }),
);

// Keys routes are declared before /account/apps/:id so "keys" is never an id.
accountAppsRouter.post(
  '/account/apps/keys',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const body = (req.body ?? {}) as { label?: unknown; publicKey?: unknown };
    const key = await req.services.deployKeys.add(
      userId,
      typeof body.label === 'string' ? body.label : undefined,
      typeof body.publicKey === 'string' ? body.publicKey : '',
      userId,
    );
    userBus.notifyUser(userId);
    res.status(201).json(keyView(key));
  }),
);

accountAppsRouter.post(
  '/account/apps/keys/generate',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const body = (req.body ?? {}) as { label?: unknown };
    const { key, privateKey } = await req.services.deployKeys.generate(
      userId,
      typeof body.label === 'string' ? body.label : undefined,
      userId,
    );
    userBus.notifyUser(userId);
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ key: keyView(key), privateKey, filename: PRIVATE_KEY_FILENAME });
  }),
);

accountAppsRouter.delete(
  '/account/apps/keys/:id',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const id = parseId(req.params.id, 'Key');
    const mine = (await req.services.deployKeys.listForUser(userId)).find((k: any) => k.id === id);
    if (!mine) throw new NotFoundError('Key not found');
    await req.services.deployKeys.revoke(id, userId);
    userBus.notifyUser(userId);
    res.status(204).end();
  }),
);

accountAppsRouter.delete(
  '/account/apps/:id',
  requireAuth,
  wrap(async (req, res) => {
    const userId = uid(req);
    const id = parseId(req.params.id, 'App');
    const mine = (await req.services.apps.listForUser(userId)).find((a: any) => a.id === id);
    if (!mine) throw new NotFoundError('App not found');
    await req.services.apps.delete(id, userId);
    userBus.notifyUser(userId);
    res.status(204).end();
  }),
);
