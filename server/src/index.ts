import './env.js';
import app from './app.js';
import { initPrisma, prisma } from './services/prisma.js';
import { initConfigCache } from './services/config.js';
import { syncOAuthClients } from './services/oauth/oauth-client-list.js';
import { ServiceRegistry } from './services/service.registry.js';
import {
  createWorkspaceDeleteJobHandler,
  WORKSPACE_DELETE_JOB_NAME,
} from './jobs/workspace-delete.job.js';
import {
  createLaptopRosterPushJobHandler,
  JOB_NAME as LAPTOP_ROSTER_PUSH_JOB_NAME,
} from './jobs/laptop-roster-push.job.js';
import {
  createLlmProxyRequestPruneJobHandler,
  JOB_NAME as LLM_PROXY_REQUEST_PRUNE_JOB_NAME,
} from './jobs/llm-proxy-request-prune.job.js';

const port = parseInt(process.env.PORT || '5201', 10);

const registry = ServiceRegistry.create();

initPrisma().then(() => initConfigCache()).then(async () => {
  // seedDefaults upserts all scheduled job rows (daily-backup, weekly-backup,
  // workspace-delete, laptop-roster-push, llm-proxy-request-prune) so they
  // exist before handlers are registered.
  await registry.scheduler.seedDefaults();

  registry.scheduler.registerHandler('daily-backup', async () => {
    await registry.backups.createBackup();
  });
  registry.scheduler.registerHandler('weekly-backup', async () => {
    await registry.backups.createBackup();
  });

  // WorkspaceDeleteJob — hard-delete Workspace accounts past their scheduled date.
  registry.scheduler.registerHandler(
    WORKSPACE_DELETE_JOB_NAME,
    createWorkspaceDeleteJobHandler(prisma, registry.googleClient),
  );

  // LaptopRosterPushJob — retry laptop roster writes that failed (dirty users).
  registry.scheduler.registerHandler(
    LAPTOP_ROSTER_PUSH_JOB_NAME,
    createLaptopRosterPushJobHandler({ prisma, laptopAccounts: registry.laptopAccounts }),
  );

  // LlmProxyRequestPruneJob — drop LLM proxy request-log rows older than 90 days.
  registry.scheduler.registerHandler(
    LLM_PROXY_REQUEST_PRUNE_JOB_NAME,
    createLlmProxyRequestPruneJobHandler({ prisma }),
  );

  registry.scheduler.startTicking();

  // Self-heal LLM proxy access: converge each user's allows_llm_proxy flag
  // with their actual token state so the admin group view and per-user views
  // can never disagree. Idempotent and non-fatal — a failure here must not
  // stop the server from starting.
  try {
    const summary = await registry.llmProxyTokens.reconcileAccessFlags();
    if (summary.tokensGranted || summary.flagsSet) {
      console.log(
        `LLM proxy reconcile: granted ${summary.tokensGranted} token(s), set ${summary.flagsSet} flag(s)`,
      );
    }
  } catch (err) {
    console.error('LLM proxy reconcile failed (non-fatal):', err);
  }

  // Upsert checked-in OAuth clients (config/oauth-clients.json). Non-fatal.
  try {
    const r = await syncOAuthClients(prisma);
    console.log(`OAuth clients synced: ${r.created} created, ${r.updated} updated`);
  } catch (err) {
    console.error('OAuth client sync failed (non-fatal):', err);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
});

const shutdown = () => {
  registry.scheduler.stopTicking();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
