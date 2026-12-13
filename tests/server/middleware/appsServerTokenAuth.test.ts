import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

process.env.NODE_ENV = 'test';
import app from '../../../server/src/app.js';

const TOKEN = 'test-apps-server-token';
const URL = '/api/apps-server/health';

describe('appsServerTokenAuth', () => {
  let saved: string | undefined;
  beforeEach(() => { saved = process.env.APPS_SERVER_TOKEN; process.env.APPS_SERVER_TOKEN = TOKEN; });
  afterEach(() => {
    if (saved === undefined) delete process.env.APPS_SERVER_TOKEN; else process.env.APPS_SERVER_TOKEN = saved;
  });

  it('503 when token unset', async () => {
    delete process.env.APPS_SERVER_TOKEN;
    const res = await request(app).get(URL).set('Authorization', `Bearer ${TOKEN}`);
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'apps server API not configured' });
  });

  it('401 without header', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
  });

  it('401 with Basic', async () => {
    expect((await request(app).get(URL).set('Authorization', `Basic ${TOKEN}`)).status).toBe(401);
  });

  it('401 with wrong token', async () => {
    const res = await request(app).get(URL).set('Authorization', 'Bearer nope');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'invalid token' });
  });

  it('200 with right token and no-store', async () => {
    const res = await request(app).get(URL).set('Authorization', `Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
