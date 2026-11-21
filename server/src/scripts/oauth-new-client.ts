// Generate a client secret and append the entry to config/oauth-clients.json.
// Usage: npm run oauth:new-client -- <client_id> "<name>" [scopes, default "profile"]
import {
  appendClientEntry,
  generateSecret,
  resolveClientListPath,
} from '../services/oauth/oauth-client-list.js';

const [clientId, name, scopes] = process.argv.slice(2);
if (!clientId || !name) {
  console.error('Usage: npm run oauth:new-client -- <client_id> "<name>" ["profile users:read"]');
  process.exit(1);
}
const file = resolveClientListPath();
const { plaintext, sha256 } = generateSecret();
appendClientEntry(file, {
  client_id: clientId,
  name,
  allowed_scopes: (scopes ?? 'profile').split(/[\s,]+/).filter(Boolean),
  secret_sha256: sha256,
});
console.log(`Added ${clientId} to ${file}`);
console.log('');
console.log(`client_id:     ${clientId}`);
console.log(`client_secret: ${plaintext}`);
console.log('');
console.log('Shown ONCE - give it to the app owner now; only the hash is stored in git.');
console.log('Commit the list file, then deploy (clients are upserted on startup).');
