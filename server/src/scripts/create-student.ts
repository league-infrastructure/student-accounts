// Create (or reset) a local test student with username + password.
// Usage: npm run dev:create-student -- <username> <password> ["Display Name"]
// In Docker: docker compose -f docker-compose.yaml -f docker-compose.dev.yaml exec web \
//              node dist/scripts/create-student.js <username> <password>
import '../env.js';
import { initPrisma, prisma } from '../services/prisma.js';
import { hashPassword } from '../utils/password.js';

const [rawUser, password, displayName] = process.argv.slice(2);
if (!rawUser || !password) {
  console.error('Usage: create-student <username> <password> ["Display Name"]');
  process.exit(1);
}
const username = rawUser.trim().toLowerCase();

await initPrisma();
const password_hash = await hashPassword(password);
const user = await prisma.user.upsert({
  where: { username },
  update: { password_hash, is_active: true },
  create: {
    username,
    password_hash,
    display_name: displayName ?? username,
    primary_email: `${username}@example.com`,
    role: 'student',
    created_via: 'admin_created',
  },
});
console.log(`student ready: id=${user.id} username=${username}`);
process.exit(0);
