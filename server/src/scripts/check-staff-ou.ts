/**
 * check-staff-ou — prove the Google service-account credentials the app will
 * use can do what the sign-in handler needs, and show what sign-in Step 4
 * would decide for each staff account.
 *
 *   npm run check:staff-ou -- --list                       # everyone in GOOGLE_STAFF_OU_PATH
 *   npm run check:staff-ou -- a@jointheleague.org b@...    # per-account lookup
 *   npm run check:staff-ou -- --env ../.deploy/.env.prod --list
 *
 * Read-only. Resolves credentials exactly like the app
 * (resolveWorkspaceCredentialsFromEnv: GOOGLE_CRED_FILE → GOOGLE_SERVICE_ACCOUNT_JSON
 * → GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL + _PRIVATE_KEY), so a green run here
 * means the sign-in path has what it needs. Exit 1 when any listed account is
 * outside the staff OU or cannot be looked up, 2 when credentials are
 * incomplete, 3 when Google rejects the token request.
 */

import '../env.js';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import {
  buildWorkspaceAdminClientFromEnv,
  resolveWorkspaceCredentialsFromEnv,
  StaffOULookupError,
} from '../services/google-workspace/google-workspace-admin.client.js';
import { resolveStaffOuPath } from '../services/auth/sign-in.handler.js';

function parseArgs(argv: string[]): { envFile: string | null; list: boolean; emails: string[] } {
  let envFile: string | null = null;
  let list = false;
  const emails: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--env') {
      envFile = argv[++i] ?? '';
      if (!envFile) {
        console.error('--env requires a file path');
        process.exit(2);
      }
    } else if (arg.startsWith('--env=')) {
      envFile = arg.slice('--env='.length);
    } else if (arg === '--list' || arg === '-l') {
      list = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run check:staff-ou -- [--env <file>] [--list] [email ...]');
      process.exit(0);
    } else if (arg.startsWith('-')) {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    } else {
      emails.push(arg);
    }
  }
  return { envFile, list, emails };
}

async function main(): Promise<number> {
  const { envFile, list, emails } = parseArgs(process.argv.slice(2));
  if (envFile) {
    const resolved = path.resolve(envFile);
    if (!fs.existsSync(resolved)) {
      console.error(`env file not found: ${resolved}`);
      return 2;
    }
    dotenv.config({ path: resolved, override: true, quiet: true } as any);
    console.log('env file        :', resolved);
  }

  const creds = resolveWorkspaceCredentialsFromEnv();
  const staffOu = resolveStaffOuPath();
  const adminEmails = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  console.log('credential src  :', creds.source);
  console.log('delegated user  :', creds.delegatedUser || '(MISSING)');
  console.log('staff OU path   :', staffOu ?? '(unset → OU check skipped by app)');
  console.log('ADMIN_EMAILS    :', adminEmails.join(', ') || '(none)');

  if (creds.source === 'none' || !creds.delegatedUser) {
    console.error('FAIL: credentials incomplete — the app would deny every @jointheleague.org sign-in');
    return 2;
  }

  // Build the JWT the same way the client does, then prove Google accepts it.
  const client = buildWorkspaceAdminClientFromEnv();
  let auth: InstanceType<typeof google.auth.JWT>;
  try {
    auth = (client as any).buildAuthClient('check-staff-ou');
    await auth.authorize();
    console.log('token           : OK (domain-wide delegation accepted for', creds.delegatedUser + ')');
  } catch (e: any) {
    const code = e instanceof StaffOULookupError ? e.code : '';
    console.error('FAIL: token request rejected:', code, e?.message ?? e);
    return 3;
  }
  const admin = google.admin({ version: 'directory_v1', auth });

  if (list && staffOu) {
    console.log(`\n== users in OU ${staffOu} (and children) ==`);
    let pageToken: string | undefined;
    let n = 0;
    do {
      const r = await admin.users.list({
        customer: 'my_customer',
        query: `orgUnitPath='${staffOu}'`,
        maxResults: 200,
        pageToken,
        orderBy: 'email',
      });
      for (const u of r.data.users ?? []) {
        n++;
        console.log(
          `${(u.primaryEmail ?? '').padEnd(45)} ou=${u.orgUnitPath}` +
            `${u.suspended ? '  SUSPENDED' : ''}${u.isAdmin ? '  [workspace admin]' : ''}  ${u.name?.fullName ?? ''}`,
        );
      }
      pageToken = r.data.nextPageToken ?? undefined;
    } while (pageToken);
    console.log(`${n} users`);
  }

  let bad = 0;
  if (emails.length) {
    console.log('\n== per-account check (what sign-in Step 4 would see) ==');
    for (const email of emails) {
      try {
        const ou = await client.getUserOU(email);
        const isStaff = !!staffOu && ou.startsWith(staffOu);
        const role = adminEmails.includes(email.toLowerCase())
          ? 'admin (ADMIN_EMAILS)'
          : isStaff
            ? 'staff (auto-approved)'
            : 'student (pending approval)';
        console.log(`${email.padEnd(45)} ou=${ou.padEnd(24)} → app role: ${role}`);
        if (!isStaff) bad++;
      } catch (e: any) {
        bad++;
        const code = e instanceof StaffOULookupError ? e.code : '';
        console.log(`${email.padEnd(45)} LOOKUP FAILED: ${code} ${e?.message ?? e}`);
      }
    }
  }
  return bad ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(2);
  },
);
