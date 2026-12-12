/**
 * Role assignment: PUT /api/admin/users/:id { role }, staff OU check on
 * approval, and manual staff surviving sign-in and the staff sync.
 */
import request from 'supertest';
import { prisma } from '../../../../server/src/services/prisma.js';
import { makeUser, makeLogin } from '../../helpers/factories.js';
import { FakeGoogleWorkspaceAdminClient } from '../../helpers/fake-google-workspace-admin.client.js';
import { signInHandler } from '../../../../server/src/services/auth/sign-in.handler.js';
import { WorkspaceSyncService } from '../../../../server/src/services/workspace-sync.service.js';

process.env.NODE_ENV = 'test';

import app, { registry } from '../../../../server/src/app.js';

const db = prisma as any;
const originalClient = (registry as any).googleClient;
const originalOu = process.env.GOOGLE_STAFF_OU_PATH;
let google: FakeGoogleWorkspaceAdminClient;

async function cleanDb() {
  await db.auditEvent.deleteMany();
  await db.externalAccount.deleteMany();
  await db.login.deleteMany();
  await db.user.deleteMany();
}

async function loginAs(email: string, role: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/test-login').send({ email, role });
  return agent;
}

async function leagueUser(email: string, overrides: Record<string, unknown> = {}) {
  const user = await makeUser({ primary_email: email, role: 'student', ...overrides } as any);
  await makeLogin(user, { provider: 'google', provider_user_id: `g-${email}`, provider_email: email });
  return user;
}

const roleOf = async (id: number) => (await db.user.findUnique({ where: { id } })).role;

beforeEach(async () => {
  await cleanDb();
  process.env.GOOGLE_STAFF_OU_PATH = '/Staff';
  google = new FakeGoogleWorkspaceAdminClient();
  (registry as any).googleClient = google;
});

afterAll(async () => {
  (registry as any).googleClient = originalClient;
  if (originalOu === undefined) delete process.env.GOOGLE_STAFF_OU_PATH;
  else process.env.GOOGLE_STAFF_OU_PATH = originalOu;
  await cleanDb();
});

describe('PUT /api/admin/users/:id { role }', () => {
  it('promotes a student to staff and to admin, with audit events', async () => {
    const user = await makeUser({ role: 'student' } as any);
    const agent = await loginAs('admin@example.com', 'ADMIN');
    for (const role of ['staff', 'admin']) {
      expect((await agent.put(`/api/admin/users/${user.id}`).send({ role })).status).toBe(200);
      expect(await roleOf(user.id)).toBe(role);
    }
    const events = await db.auditEvent.findMany({ where: { action: 'role_changed' }, orderBy: { id: 'asc' } });
    expect(events.map((e: any) => e.details.new_role)).toEqual(['staff', 'admin']);
    expect(events[0].actor_user_id).not.toBeNull();
  });

  it('rejects an unknown role instead of making the user a student', async () => {
    const user = await makeUser({ role: 'staff' } as any);
    const agent = await loginAs('admin@example.com', 'ADMIN');
    expect((await agent.put(`/api/admin/users/${user.id}`).send({ role: 'boss' })).status).toBe(400);
    expect(await roleOf(user.id)).toBe('staff');
  });

  it('refuses a non-admin', async () => {
    const user = await makeUser({ role: 'student' } as any);
    const agent = await loginAs('staff@example.com', 'student');
    expect((await agent.put(`/api/admin/users/${user.id}`).send({ role: 'admin' })).status).toBe(403);
  });

  it('takes effect on sessions that are already open', async () => {
    const admin = await loginAs('admin@example.com', 'ADMIN');
    const other = await loginAs('other@example.com', 'USER');
    const { id } = await db.user.findUnique({ where: { primary_email: 'other@example.com' } });
    expect((await other.get('/api/admin/users')).status).toBe(403);
    await admin.put(`/api/admin/users/${id}`).send({ role: 'admin' });
    expect((await other.get('/api/admin/users')).status).toBe(200);
    await admin.put(`/api/admin/users/${id}`).send({ role: 'student' });
    expect((await other.get('/api/admin/users')).status).toBe(403);
  });
});

describe('POST /api/admin/users/:id/approve — staff OU', () => {
  it.each([
    ['/Staff', 'staff'],
    ['/Service Account', 'student'],
    ['/Staffing', 'student'],
  ])('OU %s → %s', async (ou, expected) => {
    google.configure('getUserOU', ou);
    const user = await leagueUser('colin@jointheleague.org', { approval_status: 'pending' });
    const agent = await loginAs('admin@example.com', 'ADMIN');
    expect((await agent.post(`/api/admin/users/${user.id}/approve`).send({})).status).toBe(200);
    expect(await roleOf(user.id)).toBe(expected);
  });

  it('still approves when Google cannot be reached', async () => {
    google.configureError('getUserOU', new Error('down'));
    const user = await leagueUser('colin@jointheleague.org', { approval_status: 'pending' });
    const agent = await loginAs('admin@example.com', 'ADMIN');
    expect((await agent.post(`/api/admin/users/${user.id}/approve`).send({})).status).toBe(200);
    const after = await db.user.findUnique({ where: { id: user.id } });
    expect([after.role, after.approval_status]).toEqual(['student', 'approved']);
  });
});

describe('manually granted staff', () => {
  const signIn = (email: string) =>
    signInHandler(
      'google',
      { providerUserId: `g-${email}`, providerEmail: email, displayName: 'Some One' },
      registry.users,
      registry.logins,
      { adminDirClient: google },
    );

  it('outside the OU, survives sign-in and the staff sync', async () => {
    google.configure('getUserOU', '/Service Account');
    const user = await leagueUser('it@jointheleague.org');
    const agent = await loginAs('admin@example.com', 'ADMIN');
    await agent.put(`/api/admin/users/${user.id}`).send({ role: 'staff' });

    expect((await signIn('it@jointheleague.org')).role).toBe('staff');
    google.configure('listUsersInOU', []);
    const sync: WorkspaceSyncService = Object.assign(Object.create(Object.getPrototypeOf(registry.workspaceSync)), registry.workspaceSync, { googleClient: google });
    await sync.syncStaff();
    expect((await db.user.findUnique({ where: { id: user.id } })).is_active).toBe(true);
  });

  it('inside the OU, is still lost when the person leaves the OU', async () => {
    google.configure('getUserOU', '/Staff');
    const user = await leagueUser('colin@jointheleague.org');
    const agent = await loginAs('admin@example.com', 'ADMIN');
    await agent.put(`/api/admin/users/${user.id}`).send({ role: 'staff' });

    google.configure('getUserOU', '/graveyard');
    expect((await signIn('colin@jointheleague.org')).role).toBe('student');
  });
});
