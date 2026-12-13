/**
 * appsServerRouter — machine API for the apps server (sprint 004 T006).
 *
 * Mounted at /api/apps-server, public mount (no session); every route is
 * behind the shared bearer token. Fails closed: any error yields allowed:false.
 */
import { Router } from 'express';
import { appsServerTokenAuth } from '../middleware/appsServerTokenAuth.js';
import { createLogger } from '../services/logger.js';

const logger = createLogger('apps-server');
const FINGERPRINT_PATTERN = /^SHA256:[A-Za-z0-9+/]{43}$/;

export const appsServerRouter = Router();

appsServerRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
appsServerRouter.use(appsServerTokenAuth);

appsServerRouter.get('/health', (_req, res) => {
  res.json({ ok: true });
});

appsServerRouter.get('/keys/lookup', async (req, res) => {
  const fingerprint = req.query.fingerprint;
  if (typeof fingerprint !== 'string' || !FINGERPRINT_PATTERN.test(fingerprint)) {
    res.status(400).json({ allowed: false, reason: 'bad_request' });
    return;
  }
  try {
    const result = await req.services.deployKeys.lookupForServer(fingerprint);
    logger.debug(
      { fingerprint: fingerprint.slice(0, 14), reason: result.allowed ? 'allowed' : result.reason },
      'key lookup',
    );
    res.json(result);
  } catch (err) {
    logger.error({ err }, 'key lookup failed');
    res.status(500).json({ allowed: false, reason: 'error' });
  }
});

appsServerRouter.get('/apps', async (req, res) => {
  try {
    const apps = await req.services.apps.listActiveForServer();
    res.json({ apps, generatedAt: new Date().toISOString() });
  } catch (err) {
    logger.error({ err }, 'active apps listing failed');
    res.status(500).json({ error: 'error' });
  }
});
