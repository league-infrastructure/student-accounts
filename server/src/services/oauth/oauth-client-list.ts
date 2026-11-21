/**
 * oauth-client-list — checked-in client registry (config/oauth-clients.json).
 *
 * The file is a JSON array of:
 *   { client_id, name, allowed_scopes: string[], secret_sha256, description? }
 * where secret_sha256 is the hex SHA-256 of the plaintext secret — exactly the
 * hash OAuthClientService stores in client_secret_hash. Plaintext secrets are
 * never committed.
 *
 * syncOAuthClients() upserts each entry (matched on client_id) into the DB at
 * server startup. Seeded clients have created_by = NULL (system-owned; the
 * column is nullable), and redirect_uris = [] because the global League-domain
 * and loopback redirect rules apply to every client. Users need no flag to log
 * in *through* a client; `allows_oauth_client` only gates *registering* one.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

export type OAuthClientListEntry = {
  client_id: string;
  name: string;
  allowed_scopes: string[];
  secret_sha256: string;
  description?: string;
};

const CLIENT_ID_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

/** Resolve the list file: OAUTH_CLIENTS_FILE, else first existing candidate. */
export function resolveClientListPath(): string {
  if (process.env.OAUTH_CLIENTS_FILE) return path.resolve(process.env.OAUTH_CLIENTS_FILE);
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, 'config/oauth-clients.json'),
    path.join(cwd, '../config/oauth-clients.json'),
    '/app/config/oauth-clients.json',
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? candidates[0];
}

export function validateEntry(e: any, idx = 0): OAuthClientListEntry {
  const where = `oauth-clients entry #${idx}`;
  if (!e || typeof e !== 'object') throw new Error(`${where}: not an object`);
  if (typeof e.client_id !== 'string' || !CLIENT_ID_RE.test(e.client_id)) {
    throw new Error(`${where}: invalid client_id`);
  }
  if (typeof e.name !== 'string' || !e.name) throw new Error(`${where}: name required`);
  if (!Array.isArray(e.allowed_scopes) || e.allowed_scopes.some((s: unknown) => typeof s !== 'string')) {
    throw new Error(`${where}: allowed_scopes must be string[]`);
  }
  if (typeof e.secret_sha256 !== 'string' || !SHA256_RE.test(e.secret_sha256)) {
    throw new Error(`${where}: secret_sha256 must be 64 lowercase hex chars`);
  }
  return e as OAuthClientListEntry;
}

export function loadClientList(file = resolveClientListPath()): OAuthClientListEntry[] {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  if (!Array.isArray(parsed)) throw new Error('oauth-clients file must be a JSON array');
  const entries = parsed.map(validateEntry);
  const ids = new Set<string>();
  for (const e of entries) {
    if (ids.has(e.client_id)) throw new Error(`duplicate client_id ${e.client_id}`);
    ids.add(e.client_id);
  }
  return entries;
}

/** Upsert list entries into the DB. Returns counts. Never touches redirect_uris/created_by of existing rows beyond defaults. */
export async function syncOAuthClients(
  prisma: any,
  entries: OAuthClientListEntry[] = loadClientList(),
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  for (const e of entries) {
    const existing = await prisma.oAuthClient.findUnique({ where: { client_id: e.client_id } });
    const data = {
      client_secret_hash: e.secret_sha256,
      name: e.name,
      description: e.description ?? null,
      allowed_scopes: e.allowed_scopes,
      disabled_at: null,
    };
    if (existing) {
      await prisma.oAuthClient.update({ where: { client_id: e.client_id }, data });
      updated++;
    } else {
      await prisma.oAuthClient.create({
        data: { client_id: e.client_id, redirect_uris: [], created_by: null, ...data },
      });
      created++;
    }
  }
  return { created, updated };
}

/** Generate a secret (same format as OAuthClientService) and its hash. */
export function generateSecret(): { plaintext: string; sha256: string } {
  const plaintext = 'oacs_' + randomBytes(32).toString('base64url');
  return { plaintext, sha256: createHash('sha256').update(plaintext).digest('hex') };
}

/** Append a new entry to the list file; throws if client_id exists. */
export function appendClientEntry(file: string, entry: OAuthClientListEntry): void {
  const entries = fs.existsSync(file) ? loadClientList(file) : [];
  if (entries.some((e) => e.client_id === entry.client_id)) {
    throw new Error(`client_id ${entry.client_id} already exists in ${file}`);
  }
  entries.push(validateEntry(entry, entries.length));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(entries, null, 2) + '\n');
}
