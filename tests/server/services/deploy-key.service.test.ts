import { describe, it, expect, afterEach, vi } from 'vitest';
import { prisma } from '../../../server/src/services/prisma.js';
import { AppService } from '../../../server/src/services/apps/app.service.js';
import { DeployKeyService } from '../../../server/src/services/apps/deploy-key.service.js';
import { AuditService } from '../../../server/src/services/audit.service.js';
import { generateEd25519KeyPair } from '../../../server/src/services/apps/ssh-public-key.js';
import { ConflictError, ForbiddenError, ValidationError } from '../../../server/src/errors.js';
import { makeUser, makeApp, makeDeployKey } from '../helpers/factories.js';

const audit = new AuditService();
const service = new DeployKeyService(prisma, audit, new AppService(prisma, audit));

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
  const u = await makeUser({ username: `keystu${++n}x`, allows_apps: true, ...o });
  createdIds.push(u.id);
  return u;
};
const freshKey = () => generateEd25519KeyPair('c@test').publicKey;

describe('DeployKeyService add/revoke', () => {
  it('adds a key without the comment, with default label, and audits', async () => {
    const u = await student();
    const key = await service.add(u.id, '', freshKey(), u.id);
    expect(key.label).toBe('key 1');
    expect(key.public_key.split(' ')).toHaveLength(2);
    expect(key.generated).toBe(false);
    const ev = await (prisma as any).auditEvent.findFirst({ where: { action: 'deploy_key_added', target_user_id: u.id } });
    expect(JSON.stringify(ev.details)).toContain(key.fingerprint);
  });

  it('rejects invalid keys, long labels and users without access', async () => {
    const u = await student();
    await expect(service.add(u.id, 'x', 'garbage', u.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(service.add(u.id, 'x'.repeat(61), freshKey(), u.id)).rejects.toBeInstanceOf(ValidationError);
    const off = await student({ allows_apps: false });
    await expect(service.add(off.id, 'x', freshKey(), off.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects duplicates across users, even revoked', async () => {
    const a = await student();
    const b = await student();
    const pub = freshKey();
    const k = await service.add(a.id, 'a', pub, a.id);
    await expect(service.add(b.id, 'b', pub, b.id)).rejects.toBeInstanceOf(ConflictError);
    await service.revoke(k.id, a.id);
    await expect(service.add(a.id, 'again', pub, a.id)).rejects.toBeInstanceOf(ConflictError);
  });

  it('enforces the limit on non-revoked keys', async () => {
    const u = await student();
    for (let i = 0; i < 10; i++) await service.add(u.id, `k${i}`, freshKey(), u.id);
    await expect(service.add(u.id, 'extra', freshKey(), u.id)).rejects.toBeInstanceOf(ValidationError);
    const first = (await service.listForUser(u.id))[0];
    await service.revoke(first.id, u.id);
    await service.add(u.id, 'extra', freshKey(), u.id);
  });

  it('revoke is idempotent and lists revoked keys last', async () => {
    const u = await student();
    const a = await service.add(u.id, 'a', freshKey(), u.id);
    await service.add(u.id, 'b', freshKey(), u.id);
    const r1 = await service.revoke(a.id, u.id);
    const r2 = await service.revoke(a.id, u.id);
    expect(r2.revoked_at).toEqual(r1.revoked_at);
    expect(await (prisma as any).auditEvent.count({ where: { action: 'deploy_key_revoked', target_user_id: u.id } })).toBe(1);
    const list = await service.listForUser(u.id);
    expect(list.map((k: any) => k.label)).toEqual(['b', 'a']);
  });
});

describe('DeployKeyService.generate', () => {
  it('stores only public material and returns the private key once', async () => {
    const u = await student();
    const { key, privateKey } = await service.generate(u.id, 'gen', u.id);
    expect(privateKey).toContain('BEGIN OPENSSH PRIVATE KEY');
    expect(key.generated).toBe(true);
    const row = await (prisma as any).deployKey.findUnique({ where: { id: key.id } });
    expect(JSON.stringify(row)).not.toContain('PRIVATE');
    const events = await (prisma as any).auditEvent.findMany({ where: { target_user_id: u.id } });
    expect(JSON.stringify(events)).not.toContain('PRIVATE');
    expect(events.some((e: any) => e.action === 'deploy_key_generated')).toBe(true);
  });
});

describe('DeployKeyService.lookupForServer', () => {
  it('reports each denial reason', async () => {
    expect(await service.lookupForServer('SHA256:nope')).toEqual({ allowed: false, reason: 'unknown_key' });

    const u = await student();
    const rev = await makeDeployKey(u, { revoked_at: new Date() });
    expect(await service.lookupForServer(rev.fingerprint)).toEqual({ allowed: false, reason: 'revoked' });

    const inactive = await student({ is_active: false });
    const k1 = await makeDeployKey(inactive);
    expect(await service.lookupForServer(k1.fingerprint)).toEqual({ allowed: false, reason: 'user_inactive' });

    const nouser = await makeUser({ allows_apps: true, username: null });
    createdIds.push(nouser.id);
    const k2 = await makeDeployKey(nouser);
    expect(await service.lookupForServer(k2.fingerprint)).toEqual({ allowed: false, reason: 'no_username' });

    const off = await student({ allows_apps: false });
    const k3 = await makeDeployKey(off);
    expect(await service.lookupForServer(k3.fingerprint)).toEqual({ allowed: false, reason: 'not_enabled' });
  });

  it('allows with the active app list and throttles last_used_at', async () => {
    const u = await student();
    await makeApp(u, { name: 'beta' });
    await makeApp(u, { name: 'alpha' });
    await makeApp(u, { name: 'off', status: 'disabled' });
    const k = await makeDeployKey(u);

    const t0 = new Date('2030-01-01T00:00:00Z');
    expect(await service.lookupForServer(k.fingerprint, t0)).toEqual({
      allowed: true,
      username: u.username,
      apps: ['alpha', 'beta'],
    });
    await vi.waitFor(async () => {
      const row = await (prisma as any).deployKey.findUnique({ where: { id: k.id } });
      expect(row.last_used_at).toEqual(t0);
    });

    // Within 60s: not updated.
    await service.lookupForServer(k.fingerprint, new Date(t0.getTime() + 30_000));
    await new Promise((r) => setTimeout(r, 50));
    let row = await (prisma as any).deployKey.findUnique({ where: { id: k.id } });
    expect(row.last_used_at).toEqual(t0);

    // After 60s: updated.
    const t2 = new Date(t0.getTime() + 61_000);
    await service.lookupForServer(k.fingerprint, t2);
    await vi.waitFor(async () => {
      row = await (prisma as any).deployKey.findUnique({ where: { id: k.id } });
      expect(row.last_used_at).toEqual(t2);
    });
  });
});
