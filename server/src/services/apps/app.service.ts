/** Student apps: create, delete, enable/disable (sprint 004 T005). */
import { AuditService } from '../audit.service';
import { getConfig } from '../config';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../errors';
import { APP_NAME_PATTERN, appsAccessMessage, appsAccessProblem, canUseApps, reservedAppNames } from './apps-access';

export type AppStatus = 'active' | 'disabled';

export function intConfig(key: string, fallback: number): number {
  const n = parseInt(getConfig(key) ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export class AppService {
  constructor(
    private readonly prisma: any,
    private readonly audit: AuditService,
  ) {}

  listForUser(userId: number) {
    return this.prisma.app.findMany({ where: { user_id: userId }, orderBy: { name: 'asc' } });
  }

  countForUser(userId: number): Promise<number> {
    return this.prisma.app.count({ where: { user_id: userId } });
  }

  get(name: string) {
    return this.prisma.app.findUnique({ where: { name } });
  }

  async create(userId: number, rawName: string, actorId: number | null) {
    const name = String(rawName ?? '').trim().toLowerCase();
    if (!APP_NAME_PATTERN.test(name)) {
      throw new ValidationError(
        'App names use lowercase letters, numbers and hyphens, and cannot start or end with a hyphen.',
      );
    }
    if (reservedAppNames().has(name)) throw new ValidationError('That name is reserved');

    const owner = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!owner) throw new NotFoundError(`User ${userId} not found`);
    const problem = appsAccessProblem(owner);
    if (problem) throw new ForbiddenError(appsAccessMessage(problem));

    const max = intConfig('APPS_MAX_PER_USER', 3);
    const count = await this.prisma.app.count({ where: { user_id: userId } });
    if (count >= max) throw new ValidationError(`You can have at most ${max} apps`);

    if (await this.prisma.app.findUnique({ where: { name } })) throw new ConflictError('That name is taken');

    try {
      return await this.prisma.$transaction(async (tx: any) => {
        const app = await tx.app.create({ data: { user_id: userId, name } });
        await this.audit.record(tx, {
          actor_user_id: actorId,
          action: 'app_created',
          target_user_id: userId,
          target_entity_type: 'App',
          target_entity_id: String(app.id),
          details: { name },
        });
        return app;
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictError('That name is taken');
      throw err;
    }
  }

  async delete(appId: number, actorId: number | null): Promise<void> {
    const app = await this.prisma.app.findUnique({ where: { id: appId } });
    if (!app) throw new NotFoundError('App not found');
    await this.prisma.$transaction(async (tx: any) => {
      await tx.app.delete({ where: { id: appId } });
      await this.audit.record(tx, {
        actor_user_id: actorId,
        action: 'app_deleted',
        target_user_id: app.user_id,
        target_entity_type: 'App',
        target_entity_id: String(appId),
        details: { name: app.name, owner_user_id: app.user_id },
      });
    });
  }

  async setStatus(appId: number, status: AppStatus, actorId: number | null) {
    if (status !== 'active' && status !== 'disabled') throw new ValidationError('Invalid status');
    const app = await this.prisma.app.findUnique({ where: { id: appId } });
    if (!app) throw new NotFoundError('App not found');
    return this.prisma.$transaction(async (tx: any) => {
      const updated = await tx.app.update({
        where: { id: appId },
        data: { status, disabled_at: status === 'disabled' ? new Date() : null },
      });
      await this.audit.record(tx, {
        actor_user_id: actorId,
        action: 'app_status_changed',
        target_user_id: app.user_id,
        target_entity_type: 'App',
        target_entity_id: String(appId),
        details: { name: app.name, from: app.status, to: status },
      });
      return updated;
    });
  }

  async deployableNamesFor(userId: number): Promise<string[]> {
    const owner = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!owner || !canUseApps(owner)) return [];
    const apps = await this.prisma.app.findMany({
      where: { user_id: userId, status: 'active' },
      orderBy: { name: 'asc' },
    });
    return apps.map((a: any) => a.name);
  }

  async listActiveForServer(): Promise<Array<{ name: string; owner: string }>> {
    const apps = await this.prisma.app.findMany({
      where: { status: 'active' },
      include: { user: true },
      orderBy: { name: 'asc' },
    });
    return apps
      .filter((a: any) => canUseApps(a.user))
      .map((a: any) => ({ name: a.name, owner: a.user.username as string }));
  }
}
