// Dependency audit: find bare imports in src/ not covered by package.json deps
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, extname } from 'path';
import { createRequire } from 'module';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const deps = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})]);

const builtinPrefixes = new Set(['node:', 'fs', 'path', 'crypto', 'http', 'https', 'zlib', 'stream', 'events', 'util', 'url', 'os', 'buffer', 'querystring', 'net', 'tls', 'dns', 'child_process', 'worker_threads', 'assert', 'tty']);
const scopelessBuiltin = new Set(['crypto', 'fs', 'path', 'http', 'https', 'zlib', 'stream', 'events', 'util', 'url', 'os', 'buffer', 'querystring', 'net', 'tls', 'dns', 'child_process', 'worker_threads', 'assert', 'tty', 'constants', 'module', 'process']);

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (['.ts', '.tsx'].includes(extname(p))) yield p;
  }
}

const importRe = /(?:import\s+(?:[\w*{}\s,]+\s+from\s+)?|import\s*\(\s*|export\s+(?:[\w*{}\s,]+\s+)?from\s+|require\s*\(\s*)['"]([^'"]+)['"]/g;
const missing = new Map(); // pkg -> Set of files
const internal = new Set();

for (const file of walk('src')) {
  const src = readFileSync(file, 'utf8');
  let m;
  importRe.lastIndex = 0;
  while ((m = importRe.exec(src)) !== null) {
    let spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/') || spec.startsWith('~')) continue;
    // resolve package name (handle scoped)
    let name = spec;
    if (spec.startsWith('@')) {
      const parts = spec.split('/');
      name = parts.slice(0, 2).join('/');
    } else {
      name = spec.split('/')[0];
    }
    if (builtinPrefixes.has(name) || scopelessBuiltin.has(name)) continue;
    if (deps.has(name)) continue;
    if (!missing.has(name)) missing.set(name, new Set());
    missing.get(name).add(file);
  }
}

if (missing.size === 0) {
  console.log('✅ All bare imports are covered by package.json dependencies');
} else {
  console.log('❌ MISSING DEPENDENCIES:');
  for (const [name, files] of [...missing.entries()].sort()) {
    console.log(`  ${name} <- ${[...files].slice(0, 4).join(', ')}${files.size > 4 ? ` (+${files.size - 4} more)` : ''}`);
  }
}

// Also check: deps declared but potentially unused (info only)
console.log('\n--- Checking key runtime deps resolve in node_modules ---');
const critical = ['@prisma/client', 'express', 'react', 'axios', 'antd', '@ant-design/icons', 'libphonenumber-js', 'google-auth-library', 'bullmq', 'ioredis', 'qrcode.react', 'recharts', 'zustand', 'lucide-react', 'date-fns', 'jsonwebtoken', 'speakeasy', 'qrcode', 'socket.io', 'multer', 'nodemailer', 'razorpay', 'stripe', 'openai', '@anthropic-ai/sdk', 'firebase-admin', 'web-push', 'sharp', 'exceljs', 'pdfkit', 'handlebars', 'axios-retry', 'express-rate-limit', 'helmet', 'cors', 'compression', 'cookie-parser', 'dotenv', 'uuid', 'nanoid', 'bcryptjs', 'otpauth', 'twilio', '@google-cloud/storage', 'cloudinary', '@aws-sdk/client-s3', 'node-cron', 'pino', 'winston'];
for (const c of critical) {
  try {
    const require2 = createRequire(join(process.cwd(), 'noop.js'));
    require2.resolve(`${c}/package.json`);
    const inDeps = deps.has(c);
    console.log(`  ${c}: installed=${true} inPackageJson=${inDeps}`);
  } catch {
    const inDeps = deps.has(c);
    if (inDeps) console.log(`  ${c}: NOT INSTALLED but declared in package.json ❌`);
  }
}
