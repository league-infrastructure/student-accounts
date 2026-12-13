import { describe, it, expect, afterEach } from 'vitest';
import { prisma } from '../../../server/src/services/prisma.js';
import { AppService } from '../../../server/src/services/apps/app.service.js';
import { AuditService } from '../../../server/src/services/audit.service.js';
import { ConflictError, ForbiddenError, ValidationError } from '../../../server/src/errors.js';
import { makeUser, makeApp } from '../helpers/factories.js';

const service = new AppService(prisma, new AuditService());

// Test files share one SQLite DB and run in parallel: clean up only our own users.
const createdIds: number[] = [];
async function cleanup() {
  const ids = createdIds.splice(0);
  if (!ids.length) return;
  await (prisma as any).auditEvent.deleteMany({ where: { OR: [{ target_user_id: { in: ids } }, { actor_user_id: { in: ids } }] } });
  await (prisma as any).app.deleteMany({ where: { user_id: { in: ids } } });
  await (prisma as any).deployKey.deleteMany({ where: { user_id: { in: ids } } });
  await (prisma as any).user.deleteMany({ where: { id: { in: ids } } });
}
afterEach(cleanup);


let n = 0;
const student = async (o: any = {}) => {
  const u = await makeUser({ username: `appstu${++n}x`, allows_apps: true, ...o });
  createdIds.push(u.id);
  return u;
};

describe('AppService.create', () => {
  it('creates an app (lower-cased, trimmed) and audits it', async () => {
    const u = await student();
    const app = await service.create(u.id, '  My-App ', u.id);
    expect(app.name).toBe('my-app');
    expect(app.status).toBe('active');
    const ev = await (prisma as any).auditEvent.findFirst({ where: { action: 'app_created', target_user_id: u.id } });
    expect(ev).toBeTruthy();
    expect(JSON.stringify(ev.details)).toContain('my-app');
  });

  it('rejects invalid names', async () => {
    const u = await student();
    for (const bad of ['', '-bad', 'bad-', 'has space', 'under_score', 'a'.repeat(64)]) {
      await expect(service.create(u.id, bad, u.id)).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it('rejects reserved names', async () => {
    const u = await student();
    await expect(service.create(u.id, 'www', u.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a taken name', async () => {
    const a = await student();
    const b = await student();
    await service.create(a.id, 'taken', a.id);
    await expect(service.create(b.id, 'taken', b.id)).rejects.toBeInstanceOf(ConflictError);
  });

  it('enforces the per-user limit', async () => {
    const u = await student();
    await service.create(u.id, 'one', u.id);
    await service.create(u.id, 'two', u.id);
    await service.create(u.id, 'three', u.id);
    await expect(service.create(u.id, 'four', u.id)).rejects.toThrow(/at most 3 apps/);
  });

  it('rejects when the flag is off, no username, or inactive', async () => {
    const off = await student({ allows_apps: false });
    const nouser = await makeUser({ allows_apps: true, username: null });
    createdIds.push(nouser.id);
    const inactive = await student({ is_active: false });
    for (const u of [off, nouser, inactive]) {
      await expect(service.create(u.id, 'nope', u.id)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('allows an admin without the flag', async () => {
    const admin = await student({ allows_apps: false, role: 'admin' });
    const app = await service.create(admin.id, 'adminapp', admin.id);
    expect(app.name).toBe('adminapp');
  });
});

describe('AppService delete / setStatus', () => {
  it('deletes and audits', async () => {
    const u = await student();
    const app = await makeApp(u);
    await service.delete(app.id, u.id);
    expect(await (prisma as any).app.findUnique({ where: { id: app.id } })).toBeNull();
    const ev = await (prisma as any).auditEvent.findFirst({ where: { action: 'app_deleted', target_user_id: u.id } });
    expect(JSON.stringify(ev.details)).toContain(app.name);
  });

  it('sets status, disabled_at and audits from/to', async () => {
    const u = await student();
    const app = await makeApp(u);
    const d = await service.setStatus(app.id, 'disabled', u.id);
    expect(d.status).toBe('disabled');
    expect(d.disabled_at).toBeInstanceOf(Date);
    const e = await service.setStatus(app.id, 'active', u.id);
    expect(e.disabled_at).toBeNull();
    const evs = await (prisma as any).auditEvent.findMany({ where: { action: 'app_status_changed', target_user_id: u.id } });
    expect(evs).toHaveLength(2);
    expect(JSON.stringify(evs[0].details)).toContain('disabled');
  });
});

describe('deployableNamesFor / listActiveForServer', () => {
  it('excludes disabled apps and owners without access', async () => {
    const ok = await student();
    const off = await student({ allows_apps: false });
    await makeApp(ok, { name: 'zeta' });
    await makeApp(ok, { name: 'alpha' });
    await makeApp(ok, { name: 'disabled-one', status: 'disabled' });
    await makeApp(off, { name: 'blocked' });

    expect(await service.deployableNamesFor(ok.id)).toEqual(['alpha', 'zeta']);
    expect(await service.deployableNamesFor(off.id)).toEqual([]);
    const mine = (await service.listActiveForServer()).filter((a) => a.owner === ok.username || a.owner === off.username);
    expect(mine).toEqual([
      { name: 'alpha', owner: ok.username },
      { name: 'zeta', owner: ok.username },
    ]);
  });
});
