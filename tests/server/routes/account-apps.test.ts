import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { prisma } from '../../../server/src/services/prisma.js';

process.env.NODE_ENV = 'test';
import app from '../../../server/src/app.js';

const p = prisma as any;
const tag = `acctapps${Date.now().toString(36)}`;
let n = 0;
const emails: string[] = [];

/** Sign in as a fresh student; `enabled` grants the apps flag and a username. */
async function student(enabled = true) {
  const email = `${tag}-${n++}@example.com`;
  emails.push(email);
  const agent = request.agent(app);
  await agent.post('/api/auth/test-login').send({ email, displayName: 'Apps Student', role: 'student' }).expect(200);
  const user = await p.user.update({
    where: { primary_email: email },
    data: { username: `${tag.slice(-6)}${n}`.toLowerCase(), allows_apps: enabled },
  });
  return { agent, user };
}

afterAll(async () => {
  const users = await p.user.findMany({ where: { primary_email: { in: emails } }, select: { id: true } });
  const ids = users.map((u: any) => u.id);
  await p.deployKey.deleteMany({ where: { user_id: { in: ids } } });
  await p.app.deleteMany({ where: { user_id: { in: ids } } });
  await p.auditEvent?.deleteMany?.({ where: { target_user_id: { in: ids } } }).catch?.(() => undefined);
  await p.login.deleteMany({ where: { user_id: { in: ids } } }).catch(() => undefined);
  await p.user.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
});

describe('account apps routes', () => {
  it('401 when unauthenticated', async () => {
    expect((await request(app).get('/api/account/apps')).status).toBe(401);
    expect((await request(app).post('/api/account/apps').send({ name: 'x' })).status).toBe(401);
    expect((await request(app).post('/api/account/apps/keys/generate').send({})).status).toBe(401);
  });

  it('GET returns the documented shape', async () => {
    const { agent, user } = await student();
    const created = await agent.post('/api/account/apps').send({ name: `${tag}-shape` }).expect(201);
    const res = await agent.get('/api/account/apps').expect(200);
    expect(res.body).toMatchObject({
      enabled: true,
      problem: null,
      username: user.username,
      limits: { apps: expect.any(Number), keys: expect.any(Number) },
      baseDomain: expect.any(String),
      sshHost: expect.any(String),
      sshUser: expect.any(String),
      keys: [],
    });
    expect(res.body.apps).toHaveLength(1);
    expect(res.body.apps[0]).toMatchObject({
      id: created.body.id,
      name: `${tag}-shape`,
      status: 'active',
      url: `https://${tag}-shape.${res.body.baseDomain}`,
      gitRemote: `${res.body.sshUser}@${res.body.sshHost}:${tag}-shape`,
    });
    const account = await agent.get('/api/account').expect(200);
    expect(account.body.profile).toMatchObject({ allowsApps: true, appsCount: 1 });
  });

  it('GET reports the access problem when not enabled', async () => {
    const { agent } = await student(false);
    const res = await agent.get('/api/account/apps').expect(200);
    expect(res.body).toMatchObject({ enabled: false, problem: 'not_enabled' });
    expect((await agent.get('/api/account').expect(200)).body.profile).toMatchObject({ allowsApps: false, appsCount: 0 });
  });

  it('create then delete an app; bad names are 400, duplicates 409', async () => {
    const { agent } = await student();
    const name = `${tag}-cd`;
    const created = await agent.post('/api/account/apps').send({ name }).expect(201);
    await agent.post('/api/account/apps').send({ name: 'Bad_Name' }).expect(400);
    expect((await agent.post('/api/account/apps').send({ name }).expect(409)).body.error).toBeTruthy();
    await agent.delete(`/api/account/apps/${created.body.id}`).expect(204);
    expect(await p.app.findUnique({ where: { name } })).toBeNull();
  });

  it("another user's app or key is 404", async () => {
    const a = await student();
    const b = await student();
    const created = await a.agent.post('/api/account/apps').send({ name: `${tag}-own` }).expect(201);
    const key = await a.agent.post('/api/account/apps/keys/generate').send({}).expect(201);
    await b.agent.delete(`/api/account/apps/${created.body.id}`).expect(404);
    await b.agent.delete(`/api/account/apps/keys/${key.body.key.id}`).expect(404);
    await b.agent.delete('/api/account/apps/99999999').expect(404);
    expect(await p.app.findUnique({ where: { id: created.body.id } })).not.toBeNull();
  });

  it('flag off: create is 403', async () => {
    const { agent } = await student(false);
    const res = await agent.post('/api/account/apps').send({ name: `${tag}-off` }).expect(403);
    expect(res.body.error).toBeTruthy();
  });

  it('adds a valid public key and rejects an invalid one', async () => {
    const { agent } = await student();
    const gen = await agent.post('/api/account/apps/keys/generate').send({}).expect(201);
    const pub = (await p.deployKey.findUnique({ where: { id: gen.body.key.id } })).public_key as string;
    await p.deployKey.delete({ where: { id: gen.body.key.id } });

    const ok = await agent.post('/api/account/apps/keys').send({ label: 'laptop', publicKey: `${pub} me@laptop` }).expect(201);
    expect(ok.body).toMatchObject({ label: 'laptop', keyType: 'ssh-ed25519', generated: false });
    const bad = await agent.post('/api/account/apps/keys').send({ publicKey: 'not a key' }).expect(400);
    expect(bad.body.error).toBeTruthy();
  });

  it('generate returns the private key once and stores only the public key', async () => {
    const { agent } = await student();
    const res = await agent.post('/api/account/apps/keys/generate').send({ label: 'gen' }).expect(201);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.privateKey.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----')).toBe(true);
    expect(res.body.filename).toBe('league-apps_ed25519');
    expect(res.body.key).toMatchObject({ label: 'gen', generated: true });

    const row = await p.deployKey.findUnique({ where: { id: res.body.key.id } });
    expect(row.public_key.startsWith('ssh-ed25519 ')).toBe(true);
    const dump = JSON.stringify(row);
    expect(dump).not.toContain('PRIVATE KEY');
    const body = res.body.privateKey.split('\n').filter((l: string) => l && !l.startsWith('-----'))[0];
    expect(dump).not.toContain(body);

    const list = await agent.get('/api/account/apps').expect(200);
    expect(JSON.stringify(list.body)).not.toContain('PRIVATE KEY');
  });

  it('revokes a key', async () => {
    const { agent } = await student();
    const gen = await agent.post('/api/account/apps/keys/generate').send({}).expect(201);
    await agent.delete(`/api/account/apps/keys/${gen.body.key.id}`).expect(204);
    const list = await agent.get('/api/account/apps').expect(200);
    expect(list.body.keys[0].revokedAt).toBeTruthy();
  });
});
