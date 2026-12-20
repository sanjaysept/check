// Verifies project-local skills on disk: metadata, licenses, local references,
// provenance hash and git tracking. It cannot prove Claude Code has *loaded* a
// skill; that only shows in a session's skill list.
//   node scripts/verify-skills.mjs [--require-tracked]
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, treeHash } from './skill-tree-hash.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SKILLS = join(ROOT, '.claude/skills');
const requireTracked = process.argv.includes('--require-tracked');
const lock = JSON.parse(readFileSync(join(SKILLS, 'skills-lock.json'), 'utf8')).skills;

let tracked = new Set();
try {
  tracked = new Set(execFileSync('git', ['ls-files', '.claude/skills'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean));
} catch { /* not a git checkout */ }

function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

// Relative paths a SKILL.md points at inside its own folder.
function localRefs(name, text) {
  const refs = new Set();
  const re = /(?:\.claude\/skills\/[a-z0-9-]+\/)?\b((?:references?|scripts|demo|agents)\/[A-Za-z0-9_.\/-]*[A-Za-z0-9_]|demo\.html|PROMPT\.md)\b/g;
  for (const m of text.matchAll(re)) {
    const p = m[1];
    if (p.startsWith('scripts/bin/')) continue; // fetched at runtime
    refs.add(p);
  }
  return [...refs];
}

let failures = 0;
const rows = [];
const dirs = readdirSync(SKILLS).filter((d) => lstatSync(join(SKILLS, d)).isDirectory()).sort();

for (const extra of dirs.filter((d) => !lock[d])) console.log(`WARN  ${extra}: folder not in skills-lock.json`);

for (const [name, info] of Object.entries(lock)) {
  const dir = join(SKILLS, name);
  const problems = [];
  const notes = [];
  if (!existsSync(join(dir, 'SKILL.md'))) {
    problems.push('SKILL.md missing');
  } else {
    const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
    const fm = frontmatter(text);
    if (!fm) problems.push('no YAML frontmatter');
    else {
      if (fm.name !== name) problems.push(`frontmatter name "${fm.name}" != folder`);
      if (!fm.description || fm.description.length < 20) problems.push('description missing/short');
    }
    const missing = localRefs(name, text).filter((r) => !existsSync(join(dir, r)));
    if (missing.length) problems.push(`missing refs: ${missing.join(', ')}`);
    const files = listFiles(dir);
    if (!files.some((f) => /^LICEN[CS]E/i.test(f))) problems.push('no license file');
    for (const f of files) if (lstatSync(join(dir, f)).isSymbolicLink()) problems.push(`symlink: ${f}`);
    if (treeHash(dir) !== info.treeSha256) notes.push('modified since install (local customization?)');
    const untracked = files.filter((f) => !f.startsWith('scripts/bin/') && !tracked.has(`.claude/skills/${name}/${f}`));
    if (untracked.length) {
      const msg = `${untracked.length} file(s) not tracked by git`;
      requireTracked ? problems.push(msg) : notes.push(msg);
    }
    rows.push([name, files.length]);
  }
  if (problems.length) failures++;
  console.log(`${problems.length ? 'FAIL' : 'OK  '}  ${name.padEnd(28)} ${info.repo.replace('https://github.com/', '')}@${info.commit.slice(0, 7)}${[...problems, ...notes].length ? '  - ' + [...problems, ...notes].join('; ') : ''}`);
}
console.log(`\n${Object.keys(lock).length - failures}/${Object.keys(lock).length} skills verified on disk.`);
process.exit(failures ? 1 : 0);
