import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getConfig } from '../services/config.js';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Bearer-token auth for the apps-server machine API (sprint 004 T006).
 * Reads APPS_SERVER_TOKEN on every request so it can change without restart.
 * The token is never logged.
 */
export function appsServerTokenAuth(req: Request, res: Response, next: NextFunction): void {
  const token = getConfig('APPS_SERVER_TOKEN');
  if (!token) {
    res.status(503).json({ error: 'apps server API not configured' });
    return;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'missing bearer token' });
    return;
  }
  const presented = header.slice(7);
  if (!timingSafeEqual(digest(presented), digest(token))) {
    res.status(401).json({ error: 'invalid token' });
    return;
  }
  next();
}
