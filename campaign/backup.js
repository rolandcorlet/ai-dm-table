// The automatic backup copy of the DM's saved games.
//
// The Director's own saves code (director/slots.js) copies every save and the five-minute autosave to a
// Supabase table, using a secret key the DM pastes in. A browser cannot hold that kind of key, so here its
// calls are answered by three database functions that take a backup code instead: a long random code made in
// this browser, which only this DM has. Nobody can read the table directly, and only a hash of the code is
// kept. Paste the code on another computer's Saves tab to reach the same backups there.
import { existsSync, readFileSync, writeFileSync } from './shims/fs.js';

const URL_ = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const FILE = '/global/backup.json';
export const backupAvailable = Boolean(URL_ && KEY);
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(30)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('').replace(/(.{5})(?=.)/g, '$1-');

/** Before the saves are set up: this browser gets its backup code and the backup is switched on. */
export function prepareBackup() {
  if (!backupAvailable) return;
  let cfg = {};
  try { if (existsSync(FILE)) cfg = JSON.parse(readFileSync(FILE, 'utf8')); } catch { cfg = {}; }
  if (!cfg.key || cfg.url !== URL_) writeFileSync(FILE, JSON.stringify({ url: URL_, key: cfg.key && cfg.url === URL_ ? cfg.key : newCode() }));
}
export function backupCode() {
  try { return JSON.parse(readFileSync(FILE, 'utf8')).key || ''; } catch { return ''; }
}
/** A code typed in from another computer: tidied to the way codes are written. */
export const tidyCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{5})(?=.)/g, '$1-');

async function rpc(name, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const text = await r.text();
  return { ok: r.ok, status: r.status, text };
}
const answer = (ok, status, body) => ({ ok, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

/** Stands in for the web requests director/slots.js makes to its saves table. */
export async function backupFetch(url, opts = {}) {
  const code = backupCode();
  const u = new URL(url);
  const q = u.searchParams;
  const method = (opts.method || 'GET').toUpperCase();
  let out;
  if (method === 'POST') out = await rpc('dm_backup_put', { code, rec: JSON.parse(opts.body) });
  else if ((q.get('id') || '').startsWith('eq.')) out = await rpc('dm_backup_get', { code, save_id: q.get('id').slice(3) });
  else out = await rpc('dm_backup_list', { code });
  if (!out.ok) {
    let why = out.text.slice(0, 200);
    try { why = JSON.parse(out.text).message || why; } catch { /* plain text */ }
    return answer(false, out.status === 401 || out.status === 403 ? 400 : out.status, JSON.stringify({ message: why }));
  }
  if (method === 'POST') return answer(true, 200, '');
  let rows = [];
  try { rows = JSON.parse(out.text) || []; } catch { rows = []; }
  const like = (q.get('id') || '').startsWith('like.') ? q.get('id').slice(5).replace(/\*$/, '') : '';
  if (like) rows = rows.filter((x) => String(x.id).startsWith(like));
  return answer(true, 200, rows);
}
