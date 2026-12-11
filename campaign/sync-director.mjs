#!/usr/bin/env node
// Keeps this app's copy of the D&D Director (director/) the same as the one in Osmotic-Expanse (dnd/director).
//   node campaign/sync-director.mjs <path to Osmotic-Expanse>            lists the files that differ; changes nothing
//   node campaign/sync-director.mjs <path to Osmotic-Expanse> --write    copies them across
// Line endings are ignored. Saved games, your own books and the two large folders the web app does not use
// (the 3D avatar and the picture-reading library) are left out; files only this app has are never removed.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..', 'director');
const from = process.argv[2] && !process.argv[2].startsWith('--') ? join(process.argv[2], 'dnd', 'director') : null;
const write = process.argv.includes('--write');
if (!from || !existsSync(from)) { console.error('Give the folder Osmotic-Expanse is in, for example: node campaign/sync-director.mjs ../Osmotic-Expanse'); process.exit(2); }

const SKIP = /^(saves|library|node_modules|public\/avatar|public\/vendor\/tesseract)(\/|$)|\.(log|exit\.txt|status\.json|calls\.jsonl)$|^\.env/;
const TEXT = /\.(js|mjs|json|md|html|css|txt|bat|svg)$/i;
function walk(dir, base = dir, out = []) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    const rel = p.slice(base.length + 1).replace(/\\/g, '/');
    if (SKIP.test(rel)) continue;
    if (d.isDirectory()) walk(p, base, out); else out.push(rel);
  }
  return out;
}
const same = (a, b, rel) => (TEXT.test(rel) ? a.toString('utf8').replace(/\r/g, '') === b.toString('utf8').replace(/\r/g, '') : a.equals(b));
const changed = [];
for (const rel of walk(from)) {
  const src = readFileSync(join(from, rel));
  const to = join(HERE, rel);
  if (existsSync(to) && same(src, readFileSync(to), rel)) continue;
  changed.push(`${existsSync(to) ? 'changed' : 'new    '}  ${rel}`);
  if (write) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, TEXT.test(rel) ? src.toString('utf8').replace(/\r/g, '') : src); }
}
console.log(changed.length ? changed.join('\n') : 'The app\'s Director is the same as dnd/director.');
if (changed.length) console.log(write ? `\nCopied ${changed.length} file(s). Now run: cd director && node --test, then npm run build.` : `\n${changed.length} file(s) differ. Add --write to copy them across.`);
process.exit(changed.length && !write ? 1 : 0);
