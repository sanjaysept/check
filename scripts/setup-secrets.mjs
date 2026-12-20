// Generate RELAY secrets locally. Prints them once; --dev also writes .dev.vars.
//   node scripts/setup-secrets.mjs [--dev]
import { writeFileSync, existsSync } from 'node:fs';
import { generateAll } from '../public/setup/gen.js';

const s = await generateAll();
if (process.argv.includes('--dev')) {
  if (existsSync('.dev.vars') && !process.argv.includes('--force')) {
    console.error('.dev.vars already exists; pass --force to overwrite.');
    process.exit(1);
  }
  const lines = Object.entries(s).filter(([k]) => k !== 'passphrase').map(([k, v]) => `${k}=${v}`);
  writeFileSync('.dev.vars', lines.join('\n') + '\nALLOW_LOCAL_FEEDS=true\n', { mode: 0o600 });
  writeFileSync('.wrangler-dev-passphrase', s.passphrase + '\n', { mode: 0o600 });
  console.log('Wrote .dev.vars and .wrangler-dev-passphrase (both git-ignored).');
} else {
  for (const [k, v] of Object.entries(s)) console.log(`${k}=${v}`);
}
