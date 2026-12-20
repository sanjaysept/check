// Shared helper: deterministic sha256 of a skill directory (paths + file contents).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p, base) : [relative(base, p).split(sep).join('/')];
  }).sort();
}

export function treeHash(dir) {
  const h = createHash('sha256');
  for (const f of listFiles(dir)) {
    if (f.startsWith('scripts/bin/')) continue; // runtime-fetched impeccable engine, untracked
    h.update(f + '\0' + createHash('sha256').update(readFileSync(join(dir, f))).digest('hex') + '\n');
  }
  return h.digest('hex');
}
