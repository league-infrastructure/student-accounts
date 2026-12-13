/**
 * LaptopFileMover + LaptopAccountService.renameRosterId (sprint 004 T004,
 * SUC-012). Fake bucket only; never a real one.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { prisma } from '../../../server/src/services/prisma.js';
import { AuditService } from '../../../server/src/services/audit.service.js';
import { LaptopAccountService, LOCKED_HASH } from '../../../server/src/services/laptop/laptop-account.service.js';
import { moveRosterPrefix } from '../../../server/src/services/laptop/laptop-file-mover.js';
import { UnconfiguredLaptopRosterClient } from '../../../server/src/services/laptop/laptop-roster.client.js';
import { makeCryptHash } from '../../../server/src/utils/password.js';
import { FakeLaptopRosterClient } from '../helpers/fake-laptop-roster.client.js';
import { makeUser } from '../helpers/factories.js';

const HASH = makeCryptHash('purple-cactus-river');

async function clearDb() {
  await (prisma as any).auditEvent.deleteMany();
  await (prisma as any).mergeSuggestion.deleteMany();
  await (prisma as any).userGroup.deleteMany();
  await (prisma as any).externalAccount.deleteMany();
  await (prisma as any).login.deleteMany();
  await (prisma as any).user.deleteMany();
  await (prisma as any).group.deleteMany();
}

const entry = (id: string) => ({
  id,
  display_name: 'Old',
  password_hash: HASH,
  created: '20260825T170542Z',
  created_host: 'laptop',
});

let roster: FakeLaptopRosterClient;
beforeEach(async () => {
  await clearDb();
  roster = new FakeLaptopRosterClient();
});

function seedOld() {
  roster.seed(entry('oldname'));
  roster.putFile('oldname', 'drive/a.txt', 'aa').putFile('oldname', 'journal/j1', 'j').putFile('oldname', 'cold/c.bin', 'ccc');
}

describe('moveRosterPrefix', () => {
  it('moves files, leaves config.json, empties the old prefix', async () => {
    seedOld();
    const r = await moveRosterPrefix(roster, 'oldname', 'newname');
    expect(r).toEqual({ copied: 3, deleted: 3, failed: 0 });
    expect([...roster.files.keys()].sort()).toEqual([
      'students/newname/cold/c.bin',
      'students/newname/drive/a.txt',
      'students/newname/journal/j1',
    ]);
    expect(roster.files.get('students/newname/drive/a.txt')).toBe('aa');
  });

  it('leaves originals when a copy fails, and a re-run completes', async () => {
    seedOld();
    roster.failCopyTo.add('students/newname/journal/j1');
    const r1 = await moveRosterPrefix(roster, 'oldname', 'newname');
    expect(r1.failed).toBe(1);
    expect(r1.deleted).toBe(0);
    expect(roster.files.has('students/oldname/drive/a.txt')).toBe(true);

    roster.failCopyTo.clear();
    const r2 = await moveRosterPrefix(roster, 'oldname', 'newname');
    expect(r2).toEqual({ copied: 1, deleted: 3, failed: 0 });
    expect([...roster.files.keys()].every((k) => k.startsWith('students/newname/'))).toBe(true);
    expect(roster.files.size).toBe(3);
  });
});

describe('LaptopAccountService.renameRosterId', () => {
  it('writes new entry with renamed_from, locks old, moves files, audits', async () => {
    seedOld();
    const user = await makeUser({
      username: 'newname',
      display_name: 'New',
      laptop_password_hash: HASH,
    } as any);
    const svc = new LaptopAccountService(roster, prisma as any, new AuditService());
    const { started, job } = await svc.renameRosterId(user.id, 'oldname', 'newname', null);
    expect(started).toBe(true);
    await job;

    expect((await roster.read('newname'))?.renamed_from).toBe('oldname');
    expect((await roster.read('oldname'))?.password_hash).toBe(LOCKED_HASH);
    expect([...roster.files.keys()].every((k) => k.startsWith('students/newname/'))).toBe(true);
    expect(roster.files.size).toBe(3);

    const actions = (await (prisma as any).auditEvent.findMany({ where: { target_user_id: user.id } })).map(
      (e: any) => e.action,
    );
    expect(actions).toContain('laptop_files_move_started');
    expect(actions).toContain('laptop_files_move_finished');
    const status = await svc.latestMoveStatus(user.id);
    expect(status).toMatchObject({ state: 'done', from: 'oldname', to: 'newname', copied: 3, deleted: 3 });
  });

  it('records failure, keeps old objects, and retry finishes', async () => {
    seedOld();
    const user = await makeUser({ username: 'newname', laptop_password_hash: HASH } as any);
    const svc = new LaptopAccountService(roster, prisma as any, new AuditService());
    roster.failCopyTo.add('students/newname/cold/c.bin');
    const { job } = await svc.renameRosterId(user.id, 'oldname', 'newname', null);
    await job;
    expect(await svc.latestMoveStatus(user.id)).toMatchObject({ state: 'failed' });
    expect(roster.files.has('students/oldname/drive/a.txt')).toBe(true);

    roster.failCopyTo.clear();
    const retry = await svc.retryFileMove(user.id, null);
    await retry.job;
    expect(await svc.latestMoveStatus(user.id)).toMatchObject({ state: 'done' });
    expect(roster.files.size).toBe(3);
  });

  it('is a no-op when the old name has no roster entry', async () => {
    const user = await makeUser({ username: 'newname', laptop_password_hash: HASH } as any);
    const svc = new LaptopAccountService(roster, prisma as any, new AuditService());
    expect(await svc.renameRosterId(user.id, 'oldname', 'newname', null)).toEqual({ started: false });
    expect(await svc.latestMoveStatus(user.id)).toBeNull();
  });

  it('is a no-op when no roster is configured', async () => {
    const user = await makeUser({ username: 'newname', laptop_password_hash: HASH } as any);
    const svc = new LaptopAccountService(new UnconfiguredLaptopRosterClient(), prisma as any, new AuditService());
    expect(await svc.renameRosterId(user.id, 'oldname', 'newname', null)).toEqual({ started: false });
  });
});
