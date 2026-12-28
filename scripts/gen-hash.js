// Generate a bcrypt hash without hardcoding any password in the repository.
// Usage: node scripts/gen-hash.js "<password>"
import bcrypt from 'bcryptjs';

const password = process.argv[2] || process.env.HASH_PASSWORD;
if (!password) {
  console.error('Usage: node scripts/gen-hash.js "<password>" (or set HASH_PASSWORD)');
  process.exit(1);
}

const salt = bcrypt.genSaltSync(10);
const hash = bcrypt.hashSync(password, salt);
console.log(hash);
