/**
 * End-to-end: a client seeded from the checked-in list (no redirect_uris)
 * authorizes via a League-domain redirect and a plain student can log in
 * through it; userinfo returns the new fields.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import app from '../../server/src/app';
import { prisma } from '../../server/src/services/prisma';
import {
  syncOAuthClients,
  loadClientList,
  appendClientEntry,
  generateSecret,
} from '../../server/src/services/oauth/oauth-client-list';

const SECRET = 'oacs_test-secret-for-e2e';
const CLIENT_ID = 'e2e-seeded-client';
const entry = {
  client_id: CLIENT_ID,
  name: 'E2E Seeded',
  allowed_scopes: ['profile'],
  secret_sha256: createHash('sha256').update(SECRET).digest('hex'),
};
const REDIRECT = 'https://mc.jointheleague.org/auth/callback';

beforeAll(async () => {
  await syncOAuthClients(prisma, [entry]);
});
afterAll(async () => {
  await prisma.oAuthClient.deleteMany({ where: { client_id: CLIENT_ID } });
  await prisma.user.deleteMany({ where: { primary_email: 'e2e-oauth-student@example.com' } });
  await prisma.cohort.deleteMany({ where: { name: 'E2E Cohort' } });
  await prisma.group.deleteMany({ where: { name: 'E2E Group' } });
});

describe('client list sync', () => {
  it('upserts idempotently, system-owned, empty redirect_uris, updates hash/name', async () => {
    const r = await syncOAuthClients(prisma, [entry]);
    expect(r).toEqual({ created: 0, updated: 1 });
    const row = await prisma.oAuthClient.findUnique({ where: { client_id: CLIENT_ID } });
    expect(row.created_by).toBeNull();
    expect(row.client_secret_hash).toBe(entry.secret_sha256);
    await syncOAuthClients(prisma, [{ ...entry, name: 'Renamed' }]);
    const row2 = await prisma.oAuthClient.findUnique({ where: { client_id: CLIENT_ID } });
    expect(row2.name).toBe('Renamed');
    await syncOAuthClients(prisma, [entry]);
  });

  it('new-client helper appends entry with matching hash and rejects duplicates', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-')), 'clients.json');
    const { plaintext, sha256 } = generateSecret();
    appendClientEntry(f, { client_id: 'abc-app', name: 'Abc', allowed_scopes: ['profile'], secret_sha256: sha256 });
    expect(createHash('sha256').update(plaintext).digest('hex')).toBe(sha256);
    expect(loadClientList(f)).toHaveLength(1);
    expect(() =>
      appendClientEntry(f, { client_id: 'abc-app', name: 'Abc', allowed_scopes: ['profile'], secret_sha256: sha256 }),
    ).toThrow(/already exists/);
  });

  it('checked-in config/oauth-clients.json is valid', () => {
    const list = loadClientList(path.resolve(__dirname, '../../config/oauth-clients.json'));
    expect(list.find((c) => c.client_id === 'hero-minecraft')).toBeTruthy();
  });
});

describe('authorize -> token -> userinfo via seeded client', () => {
  it('works for an ordinary student without allows_oauth_client', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/test-login')
      .send({ email: 'e2e-oauth-student@example.com', displayName: 'E2E Student', role: 'STUDENT' })
      .expect(200);
    const cohort = await prisma.cohort.create({ data: { name: 'E2E Cohort' } });
    const group = await prisma.group.create({ data: { name: 'E2E Group' } });
    const u = await prisma.user.update({
      where: { primary_email: 'e2e-oauth-student@example.com' },
      data: { username: 'e2e-kid', cohort_id: cohort.id, allows_oauth_client: false },
    });
    await prisma.userGroup.create({ data: { user_id: u.id, group_id: group.id } });

    const verifier = 'v'.repeat(64);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const params = {
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      scope: 'profile',
      state: 'st',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    };

    // Bad redirect is refused without redirecting.
    await agent.get('/oauth/authorize').query({ ...params, redirect_uri: 'https://jointheleague.org.evil.com/cb' }).expect(400);

    const a = await agent.get('/oauth/authorize').query(params).expect(302);
    expect(a.headers.location).toContain('/oauth/consent');

    const c = await agent
      .post('/oauth/authorize/consent')
      .type('form')
      .send({ ...params, scopes: 'profile', decision: 'allow' })
      .expect(302);
    const loc = new URL(c.headers.location);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get('state')).toBe('st');
    const code = loc.searchParams.get('code')!;

    // client_secret_post
    const t = await request(app)
      .post('/oauth/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        client_id: CLIENT_ID,
        client_secret: SECRET,
        code,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      })
      .expect(200);

    const info = await request(app)
      .get('/oauth/userinfo')
      .set('Authorization', `Bearer ${t.body.access_token}`)
      .expect(200);
    expect(info.body).toMatchObject({
      sub: String(u.id),
      name: 'E2E Student',
      role: 'student',
      username: 'e2e-kid',
      preferred_username: 'e2e-kid',
      cohort: 'E2E Cohort',
      groups: ['E2E Group'],
    });
  });
});
