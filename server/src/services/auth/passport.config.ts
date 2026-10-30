/**
 * Passport strategy configuration.
 *
 * Reads OAuth credentials from process.env and returns configured strategy
 * instances. If required env vars for a strategy are absent the strategy is
 * not registered and a warning is logged — the app still starts cleanly.
 *
 * This module does NOT import any Express types so that it can be tested
 * independently of the request/response cycle.
 *
 * Usage (in app.ts or a test helper):
 *
 *   import { configurePassport } from './services/auth/passport.config.js';
 *   configurePassport(passport, userService);
 */

import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy } from 'passport-github2';
import type { UserService } from '../user.service.js';
import type { LoginService } from '../login.service.js';
import { AuditService } from '../audit.service.js';
import { signInHandler } from './sign-in.handler.js';
import { linkHandler } from './link.handler.js';
import type { User } from '../../generated/prisma/client.js';
import {
  buildWorkspaceAdminClientFromEnv,
  resolveWorkspaceCredentialsFromEnv,
  type GoogleWorkspaceAdminClient,
} from '../google-workspace/google-workspace-admin.client.js';
import { createLogger } from '../logger.js';

const logger = createLogger('passport.config');

// ---------------------------------------------------------------------------
// Admin Directory client factory
// ---------------------------------------------------------------------------

/**
 * Build the GoogleWorkspaceAdminClient used for @jointheleague.org OU lookups.
 *
 * Delegates to buildWorkspaceAdminClientFromEnv() so the sign-in path sees
 * exactly the same credential sources as the service registry: GOOGLE_CRED_FILE,
 * GOOGLE_SERVICE_ACCOUNT_JSON, or the discrete GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL
 * + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY pair that production ships. (Before
 * 2026-10-30 this function only read the first two, so every staff Google
 * sign-in in prod failed with MISSING_CREDENTIALS.)
 *
 * Always returns a client: missing credentials are detected on the first real
 * lookup rather than at startup (fail-secure RD-001).
 */
export function buildAdminDirectoryClient(): GoogleWorkspaceAdminClient {
  const creds = resolveWorkspaceCredentialsFromEnv();

  console.log(
    '[passport.config] Google Admin Directory credential resolution:',
    JSON.stringify({
      GOOGLE_CRED_FILE: process.env.GOOGLE_CRED_FILE ?? null,
      GOOGLE_SERVICE_ACCOUNT_JSON_set: !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
      GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL: process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL || null,
      GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY_set: !!process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
      GOOGLE_ADMIN_DELEGATED_USER_EMAIL: creds.delegatedUser || null,
      pathChosen: creds.source,
    }),
  );

  if (creds.source === 'none') {
    console.warn(
      '[passport.config] Google Admin Directory client: ' +
        'none of GOOGLE_CRED_FILE, GOOGLE_SERVICE_ACCOUNT_JSON, or ' +
        'GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL + GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is set. ' +
        '@jointheleague.org sign-ins will be rejected (fail-secure RD-001).',
    );
  }
  if (!creds.delegatedUser) {
    console.warn(
      '[passport.config] Google Admin Directory client: ' +
        'GOOGLE_ADMIN_DELEGATED_USER_EMAIL is missing. ' +
        '@jointheleague.org sign-ins will be rejected (fail-secure RD-001).',
    );
  }

  return buildWorkspaceAdminClientFromEnv();
}

// ---------------------------------------------------------------------------
// OAuth env var reads
// ---------------------------------------------------------------------------

/** Read and return the Google OAuth config, or null if any var is missing. */
function readGoogleConfig(): {
  clientID: string;
  clientSecret: string;
  callbackURL: string;
} | null {
  const clientID = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const callbackURL = process.env.GOOGLE_CALLBACK_URL;

  if (!clientID || !clientSecret || !callbackURL) {
    return null;
  }
  return { clientID, clientSecret, callbackURL };
}

/** Read and return the GitHub OAuth config, or null if any var is missing. */
function readGitHubConfig(): {
  clientID: string;
  clientSecret: string;
  callbackURL: string;
} | null {
  const clientID = process.env.GITHUB_CLIENT_ID;
  const clientSecret = process.env.GITHUB_CLIENT_SECRET;
  const callbackURL = process.env.GITHUB_CALLBACK_URL;

  if (!clientID || !clientSecret || !callbackURL) {
    return null;
  }
  return { clientID, clientSecret, callbackURL };
}

// ---------------------------------------------------------------------------
// Strategy registration
// ---------------------------------------------------------------------------

/**
 * Register Passport serialize/deserialize and OAuth strategies.
 *
 * Strategies are skipped (not registered) if their required env vars are
 * absent. A console.warn is emitted so operators can diagnose missing config
 * without a startup crash.
 *
 * @param passportInstance  - The passport instance to configure.
 * @param userService       - UserService used by deserializeUser and sign-in handler.
 * @param loginService      - LoginService used by sign-in handler.
 * @param prismaClient      - Prisma client passed through to signInHandler for
 *                            auth_denied audit event writes (RD-001).
 * @returns                 - The GoogleWorkspaceAdminClient instance (exposed
 *                            for test overrides).
 */
export function configurePassport(
  passportInstance: typeof passport,
  userService: UserService,
  loginService: LoginService,
  prismaClient?: any,
): GoogleWorkspaceAdminClient {
  // Build the Admin Directory client up front so it is available for injection
  // into the Google strategy verify callback.
  const adminDirClient = buildAdminDirectoryClient();
  const auditService = new AuditService();

  // --- Serialize/Deserialize ---
  // serializeUser stores only the user's numeric id in the session.
  // deserializeUser loads the full User record from the database on each
  // request that has an active session.
  passportInstance.serializeUser((user: Express.User, done) => {
    done(null, (user as User).id);
  });

  passportInstance.deserializeUser(async (id: number, done) => {
    try {
      const user = await userService.findById(id);
      done(null, user);
    } catch (err: any) {
      // NotFoundError → the user was deleted (or soft-deactivated)
      // while their session was still alive. Treat the request as
      // unauthenticated cleanly so the next request hits the login
      // flow instead of crashing with "user not found".
      if (err?.name === 'NotFoundError' || err?.statusCode === 404) {
        return done(null, false);
      }
      done(err, false);
    }
  });

  // --- Google OAuth 2.0 ---
  const googleConfig = readGoogleConfig();
  if (googleConfig) {
    passportInstance.use(
      new GoogleStrategy(
        {
          clientID: googleConfig.clientID,
          clientSecret: googleConfig.clientSecret,
          callbackURL: googleConfig.callbackURL,
          scope: ['profile', 'email'],
          passReqToCallback: true,
        },
        // Verify callback — wired to sign-in handler (normal) or link handler (link mode).
        // req is passed first because passReqToCallback: true.
        (req: any, _accessToken: string, _refreshToken: string, profile: any, done: any) => {
          logger.info({ profileId: profile.id }, '[google-verify] callback fired');
          const emails = profile.emails ?? [];
          const providerEmail = emails.find((e: any) => e.value)?.value ?? null;
          const displayName =
            profile.displayName ||
            profile.name?.givenName ||
            providerEmail ||
            profile.id;

          logger.info(
            { providerEmail, displayName, profileId: profile.id },
            '[google-verify] parsed profile data'
          );

          // Link mode: a signed-in user is adding a new provider identity.
          // session.userId is set from the earlier sign-in; session.link was
          // set by the initiation route when ?link=1 was present.
          const linkUserId: number | undefined = req.session?.userId;
          if (req.session?.link && linkUserId) {
            logger.info(
              { linkUserId, providerEmail },
              '[google-verify] link mode detected, calling linkHandler'
            );
            linkHandler(
              'google',
              {
                providerUserId: profile.id,
                providerEmail,
                displayName,
                providerUsername: null,
              },
              linkUserId,
              loginService,
            )
              .then((result) => {
                logger.info(
                  { linkUserId, result: result.action },
                  '[google-verify] linkHandler succeeded'
                );
                // Encode the link result in a sentinel object so the route
                // callback can detect link mode and redirect appropriately.
                done(null, { _linkResult: result.action });
              })
              .catch((err) => {
                logger.error(
                  { linkUserId, err },
                  '[google-verify] linkHandler failed'
                );
                done(err);
              });
            return;
          }

          // Normal sign-in path.
          logger.info(
            { providerEmail, displayName, profileId: profile.id },
            '[google-verify] calling signInHandler'
          );
          signInHandler(
            'google',
            {
              providerUserId: profile.id,
              providerEmail,
              displayName,
              providerUsername: null,
              rawProfile: profile,
            },
            userService,
            loginService,
            {
              adminDirClient,
              auditService,
              prisma: prismaClient,
              requestContext: {
                ip: req.ip,
                userAgent: req.headers?.['user-agent'],
              },
            },
          )
            .then((user) => {
              logger.info(
                { userId: user.id, email: user.primary_email, role: user.role },
                '[google-verify] signInHandler succeeded, calling done()'
              );
              done(null, user);
            })
            .catch((err) => {
              logger.error(
                { providerEmail, err },
                '[google-verify] signInHandler failed, calling done(err)'
              );
              done(err);
            });
        },
      ),
    );
  } else {
    console.warn(
      '[passport.config] Google OAuth strategy NOT registered — ' +
        'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, or GOOGLE_CALLBACK_URL is missing.',
    );
  }

  // --- GitHub OAuth 2.0 ---
  const githubConfig = readGitHubConfig();
  if (githubConfig) {
    passportInstance.use(
      new GitHubStrategy(
        {
          clientID: githubConfig.clientID,
          clientSecret: githubConfig.clientSecret,
          callbackURL: githubConfig.callbackURL,
          scope: ['read:user', 'user:email'],
          passReqToCallback: true,
        },
        // Verify callback — wired to sign-in handler (normal) or link handler (link mode).
        // req is passed first because passReqToCallback: true.
        (req: any, _accessToken: string, _refreshToken: string, profile: any, done: any) => {
          logger.info({ profileId: profile.id }, '[github-verify] callback fired');
          // GitHub returns emails in profile.emails[] and username in profile.username.
          const emails = profile.emails ?? [];
          const providerEmail = emails.find((e: any) => e.value)?.value ?? null;
          const providerUsername = (profile as any).username ?? null;
          const displayName =
            profile.displayName ||
            providerUsername ||
            providerEmail ||
            profile.id;

          logger.info(
            { providerEmail, providerUsername, displayName, profileId: profile.id },
            '[github-verify] parsed profile data'
          );

          // Link mode: a signed-in user is adding a new provider identity.
          const linkUserId: number | undefined = req.session?.userId;
          if (req.session?.link && linkUserId) {
            logger.info(
              { linkUserId, providerEmail },
              '[github-verify] link mode detected, calling linkHandler'
            );
            linkHandler(
              'github',
              {
                providerUserId: profile.id,
                providerEmail,
                displayName,
                providerUsername,
              },
              linkUserId,
              loginService,
            )
              .then((result) => {
                logger.info(
                  { linkUserId, result: result.action },
                  '[github-verify] linkHandler succeeded'
                );
                done(null, { _linkResult: result.action });
              })
              .catch((err) => {
                logger.error(
                  { linkUserId, err },
                  '[github-verify] linkHandler failed'
                );
                done(err);
              });
            return;
          }

          // Normal sign-in path.
          logger.info(
            { providerEmail, displayName, profileId: profile.id },
            '[github-verify] calling signInHandler'
          );
          signInHandler(
            'github',
            {
              providerUserId: profile.id,
              providerEmail,
              displayName,
              providerUsername,
              rawProfile: profile,
            },
            userService,
            loginService,
            {
              requestContext: {
                ip: req.ip,
                userAgent: req.headers?.['user-agent'],
              },
            },
          )
            .then((user) => {
              logger.info(
                { userId: user.id, email: user.primary_email, role: user.role },
                '[github-verify] signInHandler succeeded, calling done()'
              );
              done(null, user);
            })
            .catch((err) => {
              logger.error(
                { providerEmail, err },
                '[github-verify] signInHandler failed, calling done(err)'
              );
              done(err);
            });
        },
      ),
    );
  } else {
    console.warn(
      '[passport.config] GitHub OAuth strategy NOT registered — ' +
        'GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, or GITHUB_CALLBACK_URL is missing.',
    );
  }

  return adminDirClient;
}
