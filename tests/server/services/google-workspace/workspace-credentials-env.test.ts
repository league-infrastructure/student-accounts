/**
 * resolveWorkspaceCredentialsFromEnv / buildWorkspaceAdminClientFromEnv /
 * passport.config buildAdminDirectoryClient.
 *
 * Regression for the 2026-10-30 outage: prod ships the service account as
 * GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY, but
 * the sign-in path built its own client that only read GOOGLE_CRED_FILE /
 * GOOGLE_SERVICE_ACCOUNT_JSON, so every @jointheleague.org Google sign-in
 * failed with StaffOULookupError(MISSING_CREDENTIALS).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  resolveWorkspaceCredentialsFromEnv,
  buildWorkspaceAdminClientFromEnv,
  StaffOULookupError,
} from '../../../../server/src/services/google-workspace/google-workspace-admin.client.js';
import { buildAdminDirectoryClient } from '../../../../server/src/services/auth/passport.config.js';

const KEYS = [
  'GOOGLE_CRED_FILE',
  'GOOGLE_SERVICE_ACCOUNT_JSON',
  'GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL',
  'GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY',
  'GOOGLE_ADMIN_DELEGATED_USER_EMAIL',
] as const;

const PEM_ONE_LINE =
  '-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\\n-----END PRIVATE KEY-----\\n';

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** The lookup code the client throws before any network call. */
async function lookupCode(client: { getUserOU(email: string): Promise<string> }): Promise<string> {
  try {
    await client.getUserOU('someone@jointheleague.org');
    return 'OK';
  } catch (err) {
    if (err instanceof StaffOULookupError) return err.code;
    throw err;
  }
}

describe('resolveWorkspaceCredentialsFromEnv', () => {
  it('reports none when nothing is set', () => {
    const c = resolveWorkspaceCredentialsFromEnv();
    expect(c.source).toBe('none');
    expect(c.inlineJson).toBe('');
    expect(c.credFile).toBe('');
  });

  it('assembles the discrete CLIENT_EMAIL + PRIVATE_KEY pair into JSON with real newlines', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL = 'bot@proj.iam.gserviceaccount.com';
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = PEM_ONE_LINE;
    process.env.GOOGLE_ADMIN_DELEGATED_USER_EMAIL = 'provisionbot@jointheleague.org';
    const c = resolveWorkspaceCredentialsFromEnv();
    expect(c.source).toBe('fields');
    expect(c.delegatedUser).toBe('provisionbot@jointheleague.org');
    const parsed = JSON.parse(c.inlineJson);
    expect(parsed.client_email).toBe('bot@proj.iam.gserviceaccount.com');
    expect(parsed.private_key).toContain('-----BEGIN PRIVATE KEY-----\n');
    expect(parsed.private_key).not.toContain('\\n');
  });

  it('treats a lone CLIENT_EMAIL (no key) as none', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL = 'bot@proj.iam.gserviceaccount.com';
    expect(resolveWorkspaceCredentialsFromEnv().source).toBe('none');
  });

  it('prefers GOOGLE_CRED_FILE, then GOOGLE_SERVICE_ACCOUNT_JSON, over the discrete pair', () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL = 'bot@proj.iam.gserviceaccount.com';
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = PEM_ONE_LINE;
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{"client_email":"inline@x","private_key":"k"}';
    expect(resolveWorkspaceCredentialsFromEnv().source).toBe('inline');
    expect(JSON.parse(resolveWorkspaceCredentialsFromEnv().inlineJson).client_email).toBe('inline@x');
    process.env.GOOGLE_CRED_FILE = 'sa.json';
    expect(resolveWorkspaceCredentialsFromEnv().source).toBe('file');
  });
});

describe('buildWorkspaceAdminClientFromEnv — discrete pair reaches getUserOU', () => {
  it('throws MISSING_CREDENTIALS when nothing is set', async () => {
    expect(await lookupCode(buildWorkspaceAdminClientFromEnv())).toBe('MISSING_CREDENTIALS');
  });

  it('gets past credential loading with only the discrete pair (fails later, at the API)', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL = 'bot@proj.iam.gserviceaccount.com';
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = PEM_ONE_LINE;
    process.env.GOOGLE_ADMIN_DELEGATED_USER_EMAIL = 'provisionbot@jointheleague.org';
    const code = await lookupCode(buildWorkspaceAdminClientFromEnv());
    expect(code).not.toBe('MISSING_CREDENTIALS');
    expect(code).not.toBe('MALFORMED_CREDENTIALS');
  });
});

describe('passport.config buildAdminDirectoryClient — same resolution as the registry', () => {
  it('denies with MISSING_CREDENTIALS when nothing is set', async () => {
    expect(await lookupCode(buildAdminDirectoryClient())).toBe('MISSING_CREDENTIALS');
  });

  it('accepts the discrete pair production ships (the 2026-10-30 outage)', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL = 'bot@proj.iam.gserviceaccount.com';
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = PEM_ONE_LINE;
    process.env.GOOGLE_ADMIN_DELEGATED_USER_EMAIL = 'provisionbot@jointheleague.org';
    const code = await lookupCode(buildAdminDirectoryClient());
    expect(code).not.toBe('MISSING_CREDENTIALS');
    expect(code).not.toBe('MALFORMED_CREDENTIALS');
  });
});
