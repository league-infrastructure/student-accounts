/** SSH deploy keys for student apps (sprint 004 T005). */
import { AuditService } from '../audit.service';
import { getConfig } from '../config';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../errors';
import { appsAccessMessage, appsAccessProblem } from './apps-access';
import { AppService, intConfig } from './app.service';
import { generateEd25519KeyPair, InvalidPublicKeyError, parsePublicKey } from './ssh-public-key';

export type LookupResult =
  | { allowed: true; username: string; apps: string[] }
  | { allowed: false; reason: 'unknown_key' | 'revoked' | 'user_inactive' | 'no_username' | 'not_enabled' };

const LAST_USED_THROTTLE_MS = 60_000;

export class DeployKeyService {
  constructor(
    private readonly prisma: any,
    private readonly audit: AuditService,
    private readonly apps: AppService,
  ) {}

  async listForUser(userId: number) {
    const keys = await this.prisma.deployKey.findMany({
      where: { user_id: userId },
      orderBy: { created_at: 'desc' },
    });
    return [...keys.filter((k: any) => !k.revoked_at), ...keys.filter((k: any) => k.revoked_at)];
  }

  private async requireAccess(userId: number) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError(`User ${userId} not found`);
    const problem = appsAccessProblem(user);
    if (problem) throw new ForbiddenError(appsAccessMessage(problem));
    return user;
  }

  private async normalizeLabel(userId: number, label: string | undefined | null): Promise<string> {
    const trimmed = (label ?? '').trim();
    if (!trimmed) {
      const n = await this.prisma.deployKey.count({ where: { user_id: userId } });
      return `key ${n + 1}`;
    }
    if (trimmed.length > 60) throw new ValidationError('Key labels can be at most 60 characters');
    return trimmed;
  }

  private async checkLimit(userId: number) {
    const max = intConfig('APPS_MAX_KEYS_PER_USER', 10);
    const n = await this.prisma.deployKey.count({ where: { user_id: userId, revoked_at: null } });
    if (n >= max) throw new ValidationError(`You can have at most ${max} keys. Revoke one first.`);
  }

  private async store(
    userId: number,
    label: string,
    parsed: { keyType: string; base64: string; bits: number | null; fingerprint: string },
    generated: boolean,
    actorId: number | null,
    auditAction: string,
    auditDetails: Record<string, unknown>,
  ) {
    try {
      return await this.prisma.$transaction(async (tx: any) => {
        const key = await tx.deployKey.create({
          data: {
            user_id: userId,
            label,
            key_type: parsed.keyType,
            public_key: `${parsed.keyType} ${parsed.base64}`,
            fingerprint: parsed.fingerprint,
            bits: parsed.bits,
            generated,
          },
        });
        await this.audit.record(tx, {
          actor_user_id: actorId,
          action: auditAction,
          target_user_id: userId,
          target_entity_type: 'DeployKey',
          target_entity_id: String(key.id),
          details: auditDetails,
        });
        return key;
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictError('This key is already registered');
      throw err;
    }
  }

  async add(userId: number, label: string | undefined | null, publicKeyText: string, actorId: number | null) {
    await this.requireAccess(userId);
    const finalLabel = await this.normalizeLabel(userId, label);
    let parsed;
    try {
      parsed = parsePublicKey(publicKeyText);
    } catch (err) {
      if (err instanceof InvalidPublicKeyError) throw new ValidationError(err.message);
      throw err;
    }
    if (await this.prisma.deployKey.findUnique({ where: { fingerprint: parsed.fingerprint } })) {
      throw new ConflictError('This key is already registered');
    }
    await this.checkLimit(userId);
    return this.store(userId, finalLabel, parsed, false, actorId, 'deploy_key_added', {
      fingerprint: parsed.fingerprint,
      key_type: parsed.keyType,
      label: finalLabel,
    });
  }

  /** Generate an ed25519 pair. Only the public half is stored; the private key is returned once. */
  async generate(userId: number, label: string | undefined | null, actorId: number | null) {
    const user = await this.requireAccess(userId);
    const finalLabel = await this.normalizeLabel(userId, label);
    await this.checkLimit(userId);
    const host = getConfig('APPS_SSH_HOST') || 'apps.jointheleague.org';
    const pair = generateEd25519KeyPair(`${user.username}@${host}`);
    const parsed = parsePublicKey(pair.publicKey);
    const key = await this.store(userId, finalLabel, parsed, true, actorId, 'deploy_key_generated', {
      fingerprint: parsed.fingerprint,
    });
    return { key, privateKey: pair.privateKeyOpenSsh };
  }

  async revoke(keyId: number, actorId: number | null) {
    const key = await this.prisma.deployKey.findUnique({ where: { id: keyId } });
    if (!key) throw new NotFoundError('Key not found');
    if (key.revoked_at) return key;
    return this.prisma.$transaction(async (tx: any) => {
      const updated = await tx.deployKey.update({ where: { id: keyId }, data: { revoked_at: new Date() } });
      await this.audit.record(tx, {
        actor_user_id: actorId,
        action: 'deploy_key_revoked',
        target_user_id: key.user_id,
        target_entity_type: 'DeployKey',
        target_entity_id: String(keyId),
        details: { fingerprint: key.fingerprint },
      });
      return updated;
    });
  }

  async lookupForServer(fingerprint: string, now: Date = new Date()): Promise<LookupResult> {
    const key = await this.prisma.deployKey.findUnique({
      where: { fingerprint },
      include: { user: true },
    });
    if (!key) return { allowed: false, reason: 'unknown_key' };
    if (key.revoked_at) return { allowed: false, reason: 'revoked' };
    const problem = appsAccessProblem(key.user);
    if (problem === 'inactive') return { allowed: false, reason: 'user_inactive' };
    if (problem) return { allowed: false, reason: problem };

    if (!key.last_used_at || now.getTime() - key.last_used_at.getTime() > LAST_USED_THROTTLE_MS) {
      // Best effort; a failure here must not block the deploy.
      this.prisma.deployKey
        .update({ where: { id: key.id }, data: { last_used_at: now } })
        .catch(() => undefined);
    }
    const apps = await this.apps.deployableNamesFor(key.user_id);
    return { allowed: true, username: key.user.username as string, apps };
  }
}
