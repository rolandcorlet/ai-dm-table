// A tiny stand-in for Node's file system, so the Director's own files (saved games, AI settings,
// the game's memory) work unchanged in a browser. Files live in memory and are copied to this
// browser's IndexedDB shortly after each change.
const files = new Map();
const dirty = new Set();
let db = null;
let timer = null;

// AI and voice settings are shared by every table opened in this browser.
const GLOBAL = /\/(director|voice|backup)\.json$/;
const norm = (p) => {
  const s = String(p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
  const m = GLOBAL.exec(s);
  return m ? `/global/${m[1]}.json` : s;
};

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('dm-table-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function vfsInit() {
  try {
    db = await open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('files').objectStore('files').openCursor();
      tx.onsuccess = () => { const c = tx.result; if (c) { files.set(c.key, c.value); c.continue(); } else resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { db = null; console.warn('Saved games cannot be kept in this browser (private mode?).', e); }
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
}

export function flush() {
  clearTimeout(timer); timer = null;
  if (!db || !dirty.size) return;
  const store = db.transaction('files', 'readwrite').objectStore('files');
  for (const p of dirty) { if (files.has(p)) store.put(files.get(p), p); else store.delete(p); }
  dirty.clear();
}
const touch = (p) => { dirty.add(p); if (!timer) timer = setTimeout(flush, 400); };
const text = (d) => (typeof d === 'string' ? d : d && d.buffer ? new TextDecoder().decode(d) : String(d));
const keep = (d) => (typeof d === 'string' ? d : d instanceof Uint8Array ? d : d && d.buffer ? new Uint8Array(d.buffer) : String(d)); // pictures stay as bytes

export function existsSync(p) {
  const k = norm(p);
  if (files.has(k)) return true;
  for (const f of files.keys()) if (f.startsWith(`${k}/`)) return true;
  return false;
}
export function readFileSync(p, enc) {
  const k = norm(p);
  if (!files.has(k)) { const e = new Error(`ENOENT: no such file, open '${k}'`); e.code = 'ENOENT'; throw e; }
  const v = files.get(k);
  return enc && typeof v !== 'string' ? text(v) : v;
}
export function writeFileSync(p, data) { const k = norm(p); files.set(k, keep(data)); touch(k); }
export function appendFileSync(p, data) { const k = norm(p); files.set(k, (files.get(k) || '') + text(data)); touch(k); }
export function mkdirSync() {}
export function renameSync(a, b) { const x = norm(a), y = norm(b); if (!files.has(x)) return; files.set(y, files.get(x)); files.delete(x); touch(x); touch(y); }
export function unlinkSync(p) { const k = norm(p); files.delete(k); touch(k); }
export function readdirSync(dir) {
  const k = `${norm(dir)}/`;
  const out = new Set();
  for (const f of files.keys()) if (f.startsWith(k)) out.add(f.slice(k.length).split('/')[0]);
  return [...out];
}
export function statSync(p) { if (!existsSync(p)) throw new Error('ENOENT'); return { mtimeMs: 0, size: (files.get(norm(p)) || '').length }; }
export default { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, renameSync, unlinkSync, readdirSync, statSync };
