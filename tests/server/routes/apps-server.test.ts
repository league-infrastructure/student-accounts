import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import request from 'supertest';
import { prisma } from '../../../server/src/services/prisma.js';
import { makeUser, makeApp, makeDeployKey } from '../helpers/factories.js';

process.env.NODE_ENV = 'test';
import app, { registry } from '../../../server/src/app.js';

const TOKEN = 'routes-test-token';
const AUTH = { Authorization: `Bearer ${TOKEN}` };
const p = prisma as any;
let n = 0;
const uname = () => `srv${Date.now().toString(36).slice(-5)}${n++}`;
// Valid-format fingerprint: SHA256: + 43 base64 chars.
const fp = () => 'SHA256:' + (`${Date.now()}${n++}`.padStart(43, 'A').slice(-43));

const userIds: number[] = [];
async function mk(overrides: Record<string, unknown> = {}) {
  const u = await makeUser({ username: uname(), role: 'student', allows_apps: true, ...overrides } as any);
  userIds.push(u.id);
  return u;
}
const lookup = (f?: string) =>
  request(app).get('/api/apps-server/keys/lookup').query(f === undefined ? {} : { fingerprint: f }).set(AUTH);

describe('apps-server routes', () => {
  let saved: string | undefined;
  beforeAll(() => { saved = process.env.APPS_SERVER_TOKEN; process.env.APPS_SERVER_TOKEN = TOKEN; });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await p.deployKey.deleteMany({ where: { user_id: { in: userIds } } });
    await p.app.deleteMany({ where: { user_id: { in: userIds } } });
    await p.user.deleteMany({ where: { id: { in: userIds } } });
    if (saved === undefined) delete process.env.APPS_SERVER_TOKEN; else process.env.APPS_SERVER_TOKEN = saved;
  });

  it('requires the token on lookup and apps', async () => {
    expect((await request(app).get('/api/apps-server/keys/lookup')).status).toBe(401);
    expect((await request(app).get('/api/apps-server/apps')).status).toBe(401);
  });

  it('unknown key', async () => {
    const res = await lookup(fp());
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ allowed: false, reason: 'unknown_key' });
  });

  it('revoked key', async () => {
    const u = await mk();
    const k = await makeDeployKey(u, { fingerprint: fp(), revoked_at: new Date() });
    expect((await lookup(k.fingerprint)).body).toEqual({ allowed: false, reason: 'revoked' });
  });

  it('inactive user', async () => {
    const u = await mk({ is_active: false });
    const k = await makeDeployKey(u, { fingerprint: fp() });
    expect((await lookup(k.fingerprint)).body).toEqual({ allowed: false, reason: 'user_inactive' });
  });

  it('user without username', async () => {
    const u = await mk({ username: null });
    const k = await makeDeployKey(u, { fingerprint: fp() });
    expect((await lookup(k.fingerprint)).body).toEqual({ allowed: false, reason: 'no_username' });
  });

  it('non-admin with flag off', async () => {
    const u = await mk({ allows_apps: false });
    const k = await makeDeployKey(u, { fingerprint: fp() });
    expect((await lookup(k.fingerprint)).body).toEqual({ allowed: false, reason: 'not_enabled' });
  });

  it('admin without flag is allowed', async () => {
    const u = await mk({ role: 'admin', allows_apps: false });
    const k = await makeDeployKey(u, { fingerprint: fp() });
    const res = await lookup(k.fingerprint);
    expect(res.body).toEqual({ allowed: true, username: u.username, apps: [] });
  });

  it('allowed user: active apps only; last_used_at set', async () => {
    const u = await mk();
    const k = await makeDeployKey(u, { fingerprint: fp() });
    const a1 = await makeApp(u, { name: `zz-${uname()}` });
    const a2 = await makeApp(u, { name: `aa-${uname()}` });
    await makeApp(u, { name: `off-${uname()}`, status: 'disabled' });
    const res = await lookup(k.fingerprint);
    expect(res.status).toBe(200);
    expect(res.body.allowed).toBe(true);
    expect(res.body.username).toBe(u.username);
    expect([...res.body.apps].sort()).toEqual([a1.name, a2.name].sort());
    await vi.waitFor(async () => {
      expect((await p.deployKey.findUnique({ where: { id: k.id } })).last_used_at).not.toBeNull();
    });
  });

  it('bad fingerprint -> 400', async () => {
    for (const f of [undefined, '', 'SHA256:short', 'MD5:abc', 'SHA256:' + '!'.repeat(43)]) {
      const res = await lookup(f);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ allowed: false, reason: 'bad_request' });
    }
  });

  it('service error -> 500 allowed:false', async () => {
    vi.spyOn(registry.deployKeys, 'lookupForServer').mockRejectedValue(new Error('boom'));
    const res = await lookup(fp());
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ allowed: false, reason: 'error' });
  });

  it('apps list: excludes disabled and owners without access; includes admin-owned', async () => {
    const student = await mk();
    const admin = await mk({ role: 'admin', allows_apps: false });
    const lost = await mk({ allows_apps: false });
    const gone = await mk({ is_active: false });
    const ok = await makeApp(student, { name: `ok-${uname()}` });
    const adm = await makeApp(admin, { name: `adm-${uname()}` });
    const off = await makeApp(student, { name: `off-${uname()}`, status: 'disabled' });
    const l = await makeApp(lost, { name: `lost-${uname()}` });
    const g = await makeApp(gone, { name: `gone-${uname()}` });
    const res = await request(app).get('/api/apps-server/apps').set(AUTH);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(typeof res.body.generatedAt).toBe('string');
    const byName = new Map(res.body.apps.map((a: any) => [a.name, a.owner]));
    expect(byName.get(ok.name)).toBe(student.username);
    expect(byName.get(adm.name)).toBe(admin.username);
    for (const x of [off, l, g]) expect(byName.has(x.name)).toBe(false);
  });
});
