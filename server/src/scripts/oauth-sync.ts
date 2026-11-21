// Upsert config/oauth-clients.json into the DB. Usage: npm run oauth:sync
import '../env.js';
import { initPrisma, prisma } from '../services/prisma.js';
import { syncOAuthClients } from '../services/oauth/oauth-client-list.js';

await initPrisma();
const r = await syncOAuthClients(prisma);
console.log(`oauth clients synced: ${r.created} created, ${r.updated} updated`);
process.exit(0);
