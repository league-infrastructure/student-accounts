import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../../../../server/src/services/prisma.js';
import { makeUser, makeApp, makeDeployKey } from '../../helpers/factories.js';

process.env.NODE_ENV = 'test';
import app, { registry } from '../../../../server/src/app.js';

const p = prisma as any;
const tag = `admapps${Date.now().toString(36)}`;
let n = 0;
const userIds: number[] = [];
const emails: string[] = [];

async function login(role: 'admin' | 'student') {
  const email = `${tag}-${n++}@example.com`;
  emails.push(email);
  const agent = request.agent(app);
  await agent.post('/api/auth/test-login').send({ email, displayName: 'Admin Apps', role }).expect(200);
  const user = await p.user.findUnique({ where: { primary_email: email } });
  userIds.push(user.id);
  return { agent, user };
}
async function owner(overrides: Record<string, unknown> = {}) {
  const u = await makeUser({ username: `${tag.slice(-6)}${n++}`.toLowerCase(), role: 'student', allows_apps: true, ...overrides } as any);
  userIds.push(u.id);
  return u;
}
const fp = () => 'SHA256:' + `${Date.now()}${n++}`.padStart(43, 'B').slice(-43);

const TOKEN = 'admin-apps-test-token';
let savedToken: string | undefined;
beforeAll(() => { savedToken = process.env.APPS_SERVER_TOKEN; process.env.APPS_SERVER_TOKEN = TOKEN; });

afterAll(async () => {
  if (savedToken === undefined) delete process.env.APPS_SERVER_TOKEN; else process.env.APPS_SERVER_TOKEN = savedToken;
  await p.auditEvent?.deleteMany?.({ where: { OR: [{ target_user_id: { in: userIds } }, { actor_user_id: { in: userIds } }] } });
  await p.deployKey.deleteMany({ where: { user_id: { in: userIds } } });
  await p.app.deleteMany({ where: { user_id: { in: userIds } } });
  await p.login.deleteMany({ where: { user_id: { in: userIds } } }).catch(() => undefined);
  await p.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
});

describe('admin apps routes', () => {
  it('401 unauthenticated and 403 for non-admin', async () => {
    expect((await request(app).get('/api/admin/apps')).status).toBe(401);
    const { agent } = await login('student');
    expect((await agent.get('/api/admin/apps')).status).toBe(403);
    expect((await agent.get('/api/admin/users/1/apps')).status).toBe(403);
    expect((await agent.patch('/api/admin/apps/1').send({ status: 'disabled' })).status).toBe(403);
    expect((await agent.delete('/api/admin/apps/1')).status).toBe(403);
    expect((await agent.delete('/api/admin/deploy-keys/1')).status).toBe(403);
  });

  it('lists all apps with owner, sorted by name', async () => {
    const { agent } = await login('admin');
    const u = await owner();
    const b = await makeApp(u, { name: `${tag}-b` });
    const a = await makeApp(u, { name: `${tag}-a` });
    const res = await agent.get('/api/admin/apps').expect(200);
    const mine = res.body.apps.filter((x: any) => x.owner.id === u.id);
    expect(mine.map((x: any) => x.name)).toEqual([a.name, b.name]);
    expect(mine[0]).toMatchObject({
      id: a.id,
      status: 'active',
      owner: { id: u.id, username: u.username },
      url: expect.stringContaining(`https://${a.name}.`),
    });
    const names = res.body.apps.map((x: any) => x.name);
    expect(names).toEqual([...names].sort());
  });

  it('per-user view returns access state, apps and keys', async () => {
    const { agent } = await login('admin');
    const u = await owner();
    const a = await makeApp(u, { name: `${tag}-pu` });
    const k = await makeDeployKey(u, { fingerprint: fp() });
    const res = await agent.get(`/api/admin/users/${u.id}/apps`).expect(200);
    expect(res.body).toMatchObject({ allowsApps: true, enabled: true, problem: null });
    expect(res.body.apps.map((x: any) => x.id)).toEqual([a.id]);
    expect(res.body.keys.map((x: any) => x.id)).toEqual([k.id]);

    const off = await owner({ allows_apps: false });
    const r2 = await agent.get(`/api/admin/users/${off.id}/apps`).expect(200);
    expect(r2.body).toMatchObject({ allowsApps: false, enabled: false, problem: 'not_enabled', apps: [], keys: [] });
    await agent.get('/api/admin/users/99999999/apps').expect(404);
  });

  it('disable hides the app from the apps server; enable restores; audit rows written', async () => {
    const { agent, user: admin } = await login('admin');
    const u = await owner();
    const a = await makeApp(u, { name: `${tag}-dis` });
    expect((await registry.apps.listActiveForServer()).map((x: any) => x.name)).toContain(a.name);

    await agent.patch(`/api/admin/apps/${a.id}`).send({ status: 'bogus' }).expect(400);
    const res = await agent.patch(`/api/admin/apps/${a.id}`).send({ status: 'disabled' }).expect(200);
    expect(res.body).toMatchObject({ id: a.id, status: 'disabled' });

    const served = await request(app)
      .get('/api/apps-server/apps')
      .set({ Authorization: `Bearer ${TOKEN}` })
      .expect(200);
    expect(served.body.apps.map((x: any) => x.name)).not.toContain(a.name);
    expect((await registry.apps.listActiveForServer()).map((x: any) => x.name)).not.toContain(a.name);

    const key = await makeDeployKey(u, { fingerprint: fp() });
    const lookup = await registry.deployKeys.lookupForServer(key.fingerprint);
    expect((lookup as any).apps ?? []).not.toContain(a.name);

    await agent.patch(`/api/admin/apps/${a.id}`).send({ status: 'active' }).expect(200);
    expect((await registry.apps.listActiveForServer()).map((x: any) => x.name)).toContain(a.name);

    const audits = await p.auditEvent.findMany({ where: { action: 'app_status_changed', target_entity_id: String(a.id) } });
    expect(audits).toHaveLength(2);
    expect(audits[0].actor_user_id).toBe(admin.id);
    await agent.patch('/api/admin/apps/99999999').send({ status: 'active' }).expect(404);
  });

  it('delete removes the app and audits', async () => {
    const { agent, user: admin } = await login('admin');
    const u = await owner();
    const a = await makeApp(u, { name: `${tag}-del` });
    await agent.delete(`/api/admin/apps/${a.id}`).expect(204);
    expect(await p.app.findUnique({ where: { id: a.id } })).toBeNull();
    const audit = await p.auditEvent.findFirst({ where: { action: 'app_deleted', target_entity_id: String(a.id) } });
    expect(audit.actor_user_id).toBe(admin.id);
    await agent.delete(`/api/admin/apps/${a.id}`).expect(404);
  });

  it('revoke marks the key revoked and audits', async () => {
    const { agent, user: admin } = await login('admin');
    const u = await owner();
    const k = await makeDeployKey(u, { fingerprint: fp() });
    await agent.delete(`/api/admin/deploy-keys/${k.id}`).expect(204);
    expect((await p.deployKey.findUnique({ where: { id: k.id } })).revoked_at).not.toBeNull();
    expect((await registry.deployKeys.lookupForServer(k.fingerprint)) as any).toMatchObject({ allowed: false, reason: 'revoked' });
    const audit = await p.auditEvent.findFirst({ where: { action: 'deploy_key_revoked', target_entity_id: String(k.id) } });
    expect(audit.actor_user_id).toBe(admin.id);
    await agent.delete('/api/admin/deploy-keys/99999999').expect(404);
  });
});
