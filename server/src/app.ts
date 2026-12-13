import path from 'path';
import express from 'express';
import session from 'express-session';
import { PrismaSessionStore } from './services/prisma-session-store';
import passport from 'passport';
import pinoHttp from 'pino-http';
import { createLogger } from './services/logger';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { passphraseSignupRouter } from './routes/auth/passphrase-signup';
import { loginRouter } from './routes/auth/login';
import { fleetRouter } from './routes/fleet';
import { appsServerRouter } from './routes/apps-server';
import { adminRouter } from './routes/admin';
import { accountRouter } from './routes/account';
import { accountAppsRouter } from './routes/account-apps';
import { staffDirectoryRouter } from './routes/staff/directory';
import { llmProxyRouter, anthropicProxyEnabled } from './routes/llm-proxy';
import { oauthRouter } from './routes/oauth';
import { v1DirectoryRouter } from './routes/v1-directory';
import { oauthClientsRouter } from './routes/oauth-clients';
import { impersonateMiddleware } from './middleware/impersonate';
import { mcpTokenAuth } from './middleware/mcpAuth';
import { createMcpHandler } from './mcp/handler';
import { errorHandler } from './middleware/errorHandler';
import { attachServices } from './middleware/services';
import { ServiceRegistry } from './services/service.registry';
import { configurePassport } from './services/auth/passport.config';
import { prisma } from './services/prisma';

const app = express();

// Trust first proxy (Caddy in production, Vite in dev)
app.set('trust proxy', 1);

// Global JSON parser for /api routes. Skip /proxy entirely — the LLM
// proxy router installs its own parser with a generous limit so
// large conversation payloads from Claude Code don't hit the 100KB
// default ceiling.
app.use((req, res, next) => {
  if (req.path.startsWith('/proxy/')) return next();
  return express.json()(req, res, next);
});

// Pino logger: shared multistream (stdout + in-memory ring buffer for
// the admin Logs panel). See services/logger.ts for the factory.
app.use(pinoHttp({ logger: createLogger('http') }));

// Session middleware — Prisma-based store works on both SQLite and Postgres.
// Falls back to MemoryStore in test environment.
const sessionConfig: session.SessionOptions = {
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.SESSION_COOKIE_SECURE
      ? process.env.SESSION_COOKIE_SECURE === '1' || process.env.SESSION_COOKIE_SECURE === 'true'
      : process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    httpOnly: true,
  },
};

if (process.env.NODE_ENV !== 'test') {
  sessionConfig.store = new PrismaSessionStore(prisma);
}

app.use(session(sessionConfig));

// Service registry — provides req.services to all route handlers
const registry = ServiceRegistry.create('API');
app.use(attachServices(registry));

// Passport authentication — serialize/deserialize and strategy registration.
// configurePassport is called after the registry so UserService and LoginService are available.
configurePassport(passport, registry.users, registry.logins, prisma);
app.use(passport.initialize());
app.use(passport.session());
app.use(impersonateMiddleware);

// Routes
app.use('/api', healthRouter);
// Public auth routes — mounted before requireAuth middleware
app.use('/api/auth', passphraseSignupRouter);
app.use('/api/auth', loginRouter);
// Fleet (laptop) machine endpoints — public, credential-in-body, no cookie.
app.use('/api/fleet', fleetRouter);
// Apps server machine API — public mount, shared bearer token.
app.use('/api/apps-server', appsServerRouter);
app.use('/api', authRouter);
app.use('/api', adminRouter);
app.use('/api', oauthClientsRouter);
app.use('/api', accountRouter);
app.use('/api', accountAppsRouter);
app.use('/api', staffDirectoryRouter);

// LLM proxy — mounted OUTSIDE /api so OpenAI-compatible clients
// can set OPENAI_BASE_URL to <origin>/proxy/v1 and hit /chat/completions.
// See Sprint 001.
app.use('/proxy/v1', llmProxyRouter);

// GET /proxy — self-documenting info for the advertised base URL. Without
// this, a bare GET to the base (the value of OPENAI_BASE_URL / ANTHROPIC_BASE_URL)
// falls through to the SPA catch-all and returns index.html, which looks broken
// when someone probes the endpoint. The APIs live at /proxy/v1/chat/completions
// (the OpenAI SDK appends /chat/completions to OPENAI_BASE_URL) and
// /proxy/v1/messages (the Anthropic SDK appends /v1/messages to
// ANTHROPIC_BASE_URL; sprint 003, behind LLM_PROXY_ANTHROPIC_ENABLED).
app.get('/proxy', (req: express.Request, res: express.Response) => {
  res.header('Access-Control-Allow-Origin', '*');
  const forwardedProto = req.header('x-forwarded-proto');
  const scheme = forwardedProto
    ? forwardedProto.split(',')[0].trim()
    : req.secure
      ? 'https'
      : 'http';
  const host = req.header('x-forwarded-host') ?? req.get('host') ?? 'localhost';
  const base = `${scheme}://${host}/proxy`;
  const anthropicEnabled = anthropicProxyEnabled();
  res.json({
    ok: true,
    service: 'llm-proxy',
    base,
    protocols: anthropicEnabled ? ['openai', 'anthropic'] : ['openai'],
    openaiBaseUrl: `${base}/v1`,
    chatCompletions: `${base}/v1/chat/completions`,
    anthropicEnabled,
    ...(anthropicEnabled
      ? { anthropicBaseUrl: base, messages: `${base}/v1/messages` }
      : {}),
    models: `${base}/v1/models`,
    health: `${base}/v1/health`,
    env: {
      openai: {
        OPENAI_BASE_URL: `${base}/v1`,
        OPENAI_API_KEY: '<your llmp_ token>',
      },
      ...(anthropicEnabled
        ? {
            anthropic: {
              ANTHROPIC_BASE_URL: base,
              ANTHROPIC_AUTH_TOKEN: '<your llmp_ token>',
              ANTHROPIC_API_KEY: '',
            },
          }
        : {}),
    },
    note:
      'OpenAI clients: set OPENAI_BASE_URL to openaiBaseUrl; the SDK appends /chat/completions. ' +
      (anthropicEnabled
        ? 'Claude Code / Anthropic clients: set ANTHROPIC_BASE_URL to anthropicBaseUrl and ANTHROPIC_AUTH_TOKEN to your token (leave ANTHROPIC_API_KEY empty); the SDK appends /v1/messages. '
        : '') +
      'Every request needs your llmp_ token as Authorization: Bearer or x-api-key. ' +
      'Model names league-large / league-medium / league-small (and any name containing opus / sonnet / haiku) map to the League tiers.',
  });
});

// OAuth provider — mounted at /oauth (NOT /api/oauth) per architecture-update.md.
// External clients use standard OAuth endpoints without the /api prefix.
app.use('/oauth', oauthRouter);

// v1 directory API — mounted at /v1 (NOT /api/v1) per architecture-update.md.
// Protected by oauthBearer middleware (requires users:read scope).
app.use('/v1', v1DirectoryRouter);

// MCP endpoint — token-based auth, separate from session auth
app.post('/api/mcp', mcpTokenAuth, createMcpHandler());

app.use(errorHandler);

// In production, serve the built React app from /app/public.
// All non-API routes fall through to index.html for SPA routing.
if (process.env.NODE_ENV === 'production') {
  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));
  app.get('*', (_req: express.Request, res: express.Response) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

export { registry };
export default app;
