/** GET /api/admin/users/:id access fields + PUT cohortId (sprint 004 T003). */
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import app from '../../server/src/app';
import { prisma } from '../../server/src/services/prisma';
import { makeUser, makeCohort } from './helpers/factories';

let agent: ReturnType<typeof request.agent>;
let adminId: number;

beforeAll(async () => {
  agent = request.agent(app);
  await agent
    .post('/api/auth/test-login')
    .send({ email: 'detail-access-admin@example.com', displayName: 'DA Admin', role: 'ADMIN' })
    .expect(200);
  adminId = (await prisma.user.findFirst({ where: { primary_email: 'detail-access-admin@example.com' } }))!.id;
}, 30000);

describe('GET /api/admin/users/:id access fields', () => {
  it('returns flags, approval, active, created_via, notification email', async () => {
    const user = await makeUser({ role: 'student' });
    await (prisma as any).user.update({
      where: { id: user.id },
      data: { allows_llm_proxy: true, allows_apps: true, notification_email: 'n@example.com' },
    });
    const res = await agent.get(`/api/admin/users/${user.id}`).expect(200);
    expect(res.body).toMatchObject({
      allows_oauth_client: false,
      allows_llm_proxy: true,
      allows_apps: true,
      allows_league_account: false,
      approval_status: 'approved',
      is_active: true,
      notification_email: 'n@example.com',
      is_self: false,
      is_last_admin: false,
    });
    expect(typeof res.body.created_via).toBe('string');
  });

  it('flags the requesting admin as is_self', async () => {
    const res = await agent.get(`/api/admin/users/${adminId}`).expect(200);
    expect(res.body.is_self).toBe(true);
  });
});

describe('PUT /api/admin/users/:id cohortId', () => {
  it('assigns a cohort', async () => {
    const user = await makeUser({ role: 'student' });
    const cohort = await makeCohort();
    await agent.put(`/api/admin/users/${user.id}`).send({ cohortId: cohort.id }).expect(200);
    const after = await (prisma as any).user.findUnique({ where: { id: user.id } });
    expect(after.cohort_id).toBe(cohort.id);
  });

  it('rejects a non-integer cohortId', async () => {
    const user = await makeUser({ role: 'student' });
    await agent.put(`/api/admin/users/${user.id}`).send({ cohortId: 'x' }).expect(400);
  });
});
