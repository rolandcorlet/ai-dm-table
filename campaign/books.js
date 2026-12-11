// The Books tab, for the DM's browser tab: the Director's own converter (brain/convert.js) and its own
// book importer (tools/books.js), with the browser's storage in place of the library folder.
// Nothing here is uploaded: books, campaigns and your own rule books stay in this browser.
import * as CV from '../director/brain/convert.js';
import { mergeLibrary, mergeAdventureMonsters } from '../director/engine/merge.js';
import { compileBook, ENGINE_VERSION } from '../director/engine/book.js';
import { linkArt } from '../director/engine/pictures.js';
import { suggestArt } from '../director/brain/art.js';
import { sniff, parseSpellList, parseCharGen, parseMonsters, parseRulesBook } from '../director/tools/books.js';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from './shims/fs.js';

const LIB_DIR = '/library';
const CONVERTED_DIR = `${LIB_DIR}/converted`;
const ADVENTURES_DIR = `${LIB_DIR}/adventures`;
const LIB_FILE = `${LIB_DIR}/library.engine.json`;
const MAX_STAGED = 200;
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Everything saved in this browser joins the rules before the game starts. Returns lines for the console. */
export function loadBooksIntoRules(srd, ADVENTURES) {
  const said = [];
  if (existsSync(LIB_FILE)) {
    try { const a = mergeLibrary(srd, JSON.parse(readFileSync(LIB_FILE, 'utf8'))); if (a) said.push(`Your books: ${a.spells} spells, ${a.monsters} monsters, ${a.subraces} subraces, ${a.subclasses} subclasses, ${a.backgrounds} backgrounds, ${a.rules} rules sections.`); } catch (e) { said.push(`Your books could not be read: ${e.message}`); }
  } else mergeLibrary(srd, null);
  for (const b of CV.loadBooks(CONVERTED_DIR)) { CV.mergeBook(srd, b); said.push(`Converted book "${b.name}".`); }
  for (const a of CV.loadAdventures(ADVENTURES_DIR)) {
    if (ADVENTURES.some((x) => x.id === a.id)) continue;
    ADVENTURES.push(a);
    mergeAdventureMonsters(srd, [a]);
    said.push(`Converted adventure "${a.name}".`);
  }
  return said;
}

export function createBooks({ srd, ADVENTURES, getState, getAdventure, director, pictures }) {
  let convertJob = null;
  let stagedPictures = [];

  function inPlay(fromBook) {
    const state = getState();
    if (!state) return '';
    const ix = new Map(srd.monsters.map((m) => [m.id, m]));
    const names = [...new Set(Object.values(state.foes || {}).filter((f) => !f.dead && ix.get(f.mid) && fromBook(ix.get(f.mid))).map((f) => f.name))];
    return names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ' and more' : '') : '';
  }
  function jobView(full = false) {
    if (!convertJob) return null;
    const { busy, step, at, of, error, result, startedAt } = convertJob;
    return { busy, step, at, of, error, startedAt, result: result && (full ? result : { kind: result.kind, name: result.name }) };
  }

  // Your own rule books, from their text files: the same reading the desktop "Import my books" does.
  function importLibrary(files) {
    const lib = { source: 'Built from your own copies of the 5e books. Private: kept in this browser only.', builtAt: new Date().toISOString(), books: [], spells: [], monsters: [], races: [], classes: [], backgrounds: [], rules: [] };
    const done = new Set(); const skipped = [];
    for (const f of files) {
      const text = String(f.text || '');
      const kind = sniff(text);
      if (!kind) { skipped.push(`${f.name} (not a book the importer knows)`); continue; }
      if (done.has(kind)) { skipped.push(`${f.name} (a second copy of the ${kind} book)`); continue; }
      done.add(kind);
      if (kind === 'spells') lib.spells = parseSpellList(text);
      if (kind === 'chargen') Object.assign(lib, parseCharGen(text));
      if (kind === 'monsters') lib.monsters = parseMonsters(text);
      if (kind === 'phb') lib.rules.push(...parseRulesBook(text, 'PHB'));
      if (kind === 'dmg') lib.rules.push(...parseRulesBook(text, 'DMG'));
      lib.books.push({ file: f.name, kind });
    }
    if (!lib.books.length) return { ok: false, error: `None of those is a book the importer knows${skipped.length ? `: ${skipped.join('; ')}` : ''}. It reads the plain-text Player's Handbook, Monster Manual, Dungeon Master's Guide, spell list and character options. For anything else, use Convert above.` };
    const gaps = compileBook(lib, null);
    lib.engine = { version: ENGINE_VERSION, from: 'library.json', fixes: '', gaps: gaps.length };
    writeFileSync(LIB_FILE, JSON.stringify(lib));
    const subs = (k) => lib[k].reduce((n, x) => n + (x.subraces || x.subclasses || []).length, 0);
    return { ok: true, reload: true, saved: `Read ${lib.books.map((b) => `${b.file} as ${b.kind}`).join(', ')}: ${lib.spells.length} spells, ${lib.monsters.length} monsters, ${subs('races')} subraces, ${subs('classes')} subclasses, ${lib.backgrounds.length} backgrounds, ${lib.rules.length} rules sections.${skipped.length ? ` Skipped: ${skipped.join('; ')}.` : ''} Reloading to bring them into the rules…` };
  }

  async function api(path, method, body) {
    const state = getState();
    if (path === '/' && method === 'GET') {
      const lib = srd.library || null;
      return {
        ai: director.aiName ? director.aiName() : '',
        kinds: CV.KINDS,
        books: [
          { id: 'srd', name: 'System Reference Document 5.1', kind: 'built in', counts: { monsters: srd.monsters.filter((m) => !m.lib && !m.adventure).length, spells: srd.spells.filter((x) => !x.lib).length, rules: (srd.rules || []).length }, gaps: (srd.engine || {}).gaps || 0, fixed: true },
          ...(lib ? [{ id: 'library', name: 'Your imported books', kind: (lib.books || []).map((b) => b.kind).join(', '), counts: { monsters: lib.added.monsters, spells: lib.added.spells, rules: lib.added.rules }, gaps: null, fixed: true }] : []),
          ...CV.listBooks(CONVERTED_DIR),
        ],
        adventures: ADVENTURES.map((a) => ({ id: a.id, name: a.name, levels: a.levels, converted: !!a.converted, places: (a.sites || []).length, monsters: (a.monsters || []).length, playing: !!(state && state.adventure === a.id) })),
        job: jobView(),
      };
    }
    if (path === '/job') return { job: jobView(true) };
    if (path === '/library' && method === 'POST') {
      if (body.drop) {
        if (existsSync(LIB_FILE)) unlinkSync(LIB_FILE);
        return { ok: true, reload: true, saved: 'Your books are removed from this browser. Reloading…' };
      }
      return importLibrary(Array.isArray(body.files) ? body.files : []);
    }
    if (path === '/pictures' && method === 'POST') {
      if (convertJob && convertJob.busy) return { ok: false, error: 'A conversion is already running.' };
      if (body.reset) stagedPictures = [];
      for (const p of Array.isArray(body.pictures) ? body.pictures.slice(0, 12) : []) {
        const m = DATA_URL.exec(String((p && p.data) || ''));
        if (!m) continue;
        if (stagedPictures.length >= MAX_STAGED) return { ok: false, error: `That is more than ${MAX_STAGED} pictures: split the PDF into parts.` };
        const w = Math.trunc(Number(p.w)); const h = Math.trunc(Number(p.h));
        if (!(w > 0 && h > 0 && w <= 10000 && h <= 10000)) continue;
        stagedPictures.push({ n: stagedPictures.length + 1, page: Math.max(1, Math.trunc(Number(p.page) || 1)), w, h, mime: m[1], data: m[2], scanned: !!p.scanned, words: String(p.words || '').slice(0, 20000) });
      }
      return { ok: true, count: stagedPictures.length };
    }
    if (path === '/use' && method === 'POST') {
      const r = convertJob && convertJob.result;
      const pic = r && (r.pictures || []).find((p) => p.n === Number(body.n));
      if (!pic) return { ok: false, error: 'There is no such picture.' };
      const use = String(body.use || '');
      if (!CV.pictureUses(r).some(([u]) => u === use)) return { ok: false, error: 'That is not something a picture can be used for here.' };
      if (use === 'travel' || use.startsWith('site:')) for (const p of r.pictures) if (p !== pic && p.use === use) p.use = 'keep';
      pic.use = use;
      if (typeof body.kind === 'string' && (body.kind === '' || CV.PICTURE_KINDS.some(([k]) => k === body.kind))) pic.kind = body.kind;
      return { ok: true };
    }
    if (path === '/convert' && method === 'POST') {
      if (convertJob && convertJob.busy) return { ok: false, error: 'A conversion is already running.' };
      const text = String(body.text || '');
      if (!text.trim() && !(body.pictures && stagedPictures.length)) return { ok: false, error: 'Paste some text first.' };
      if (text.length > CV.MAX_PASTE) return { ok: false, error: 'That is more than one go can take: split it into parts.' };
      const ai = director.aiReady && director.aiReady() ? (system, user, images) => director.ask(system, user, images) : null;
      const staged = body.pictures ? stagedPictures : [];
      stagedPictures = [];
      convertJob = { busy: true, step: 'Reading', at: 0, of: 0, error: '', result: null, original: text, startedAt: Date.now(), staged };
      const canSee = staged.length && ai && director.canSee ? await director.canSee() : null;
      CV.convertText({ text, kind: body.kind, name: String(body.name || '').slice(0, 80), how: body.how || 'both', ask: ai, srd, pictures: staged, canSee, onProgress: (p) => { Object.assign(convertJob, p); } })
        .then((r) => { if (r.words) { convertJob.original = r.words; delete r.words; } r.uses = CV.pictureUses(r); r.job = String(convertJob.startedAt); convertJob.result = r; })
        .catch((e) => { console.error(e); convertJob.error = e.message || String(e); })
        .finally(() => { convertJob.busy = false; convertJob.step = ''; });
      return { ok: true };
    }
    if (path === '/save' && method === 'POST') {
      const r = convertJob && convertJob.result;
      if (!r) return { ok: false, error: 'There is nothing converted to save.' };
      const name = String(body.name || r.name || 'Converted').slice(0, 80);
      // The pictures go to the table's picture store (served at /maps/...), when this site has one.
      const kept = [];
      let lost = 0;
      const adventure = r.adventure ? { ...r.adventure, sites: (r.adventure.sites || []).map((s) => ({ ...s })) } : null;
      for (const p of r.pictures || []) {
        if (p.use === 'skip') continue;
        const src = (convertJob.staged || []).find((x) => x.n === p.n);
        if (!src) continue;
        let url;
        try { url = await pictures.put(fromBase64(src.data)); } catch { lost += 1; continue; }
        const pic = { url, w: src.w, h: src.h };
        const site = adventure && p.use.startsWith('site:') ? adventure.sites.find((s) => `site:${s.id}` === p.use) : null;
        if (adventure && p.use === 'travel') adventure.travelPicture = pic;
        else if (site) site.picture = { ...pic, about: p.about || '' };
        else kept.push({ ...pic, kind: p.kind || '', about: p.about || '', page: p.page });
      }
      const lostNote = lost ? ` ${lost} picture${lost > 1 ? 's were' : ' was'} left out: ${pictures.why()}` : '';
      if (adventure) {
        const same = ADVENTURES.find((x) => x.converted && x.name.toLowerCase() === name.toLowerCase());
        const id = same ? same.id : CV.slug(name);
        if (ADVENTURES.some((x) => x.id === id && !x.converted)) return { ok: false, error: `An adventure called "${id}" is built in: give this one another name.` };
        if (state && state.adventure === id) return { ok: false, error: `"${name}" is the adventure being played: start a new game of another one first, or save this under another name.` };
        const old = ADVENTURES.find((x) => x.id === id);
        if (old) { CV.removeAdventure(ADVENTURES_DIR, id); CV.unmergeAdventure(srd, id); }
        if (kept.length) adventure.pictures = kept;
        const adv = linkArt(CV.saveAdventure(ADVENTURES_DIR, { ...adventure, id, name }, convertJob.original, []));
        const at = ADVENTURES.findIndex((x) => x.id === adv.id);
        if (at >= 0) ADVENTURES[at] = adv; else ADVENTURES.push(adv);
        mergeAdventureMonsters(srd, [adv]);
        convertJob = null; stagedPictures = [];
        const maps = (adv.travelPicture ? 1 : 0) + adv.sites.filter((s) => s.picture).length;
        return { ok: true, saved: `"${adv.name}" is in the adventure list${old ? ' (it replaces the one saved before, which is set aside)' : ''}${maps ? `, with ${maps} map${maps > 1 ? 's' : ''} that a new game opens with` : ''}.${lostNote} Start it from Saves, New game.` };
      }
      const prev = CV.listBooks(CONVERTED_DIR).find((b) => b.name.toLowerCase() === name.toLowerCase() || b.id === CV.slug(name));
      if (prev) {
        const busy = inPlay((m) => m.conv === prev.id);
        if (busy) return { ok: false, error: `"${prev.name}" has ${busy} in the game being played: save this under another name, or replace it after the game.` };
        CV.removeBook(CONVERTED_DIR, prev.id);
        CV.unmergeBook(srd, prev.id);
      }
      const meta = CV.saveBook(CONVERTED_DIR, { name, kind: r.kind, original: convertJob.original, book: r.book, pictures: kept, files: [] });
      const eng = CV.loadBooks(CONVERTED_DIR).find((b) => b.id === meta.id);
      const added = eng ? CV.mergeBook(srd, eng) : { monsters: 0, spells: 0, rules: 0 };
      convertJob = null; stagedPictures = [];
      return { ok: true, saved: `"${meta.name}" is in your books${prev ? ' (it replaces the one saved before, which is set aside)' : ''}: ${added.monsters} monsters, ${added.spells} spells${added.options ? `, ${added.options} character options` : ''} and ${added.rules} rules sections the Engine can use now.${lostNote} Players see new character options after they reload their page.` };
    }
    if (path === '/discard' && method === 'POST') { if (!(convertJob && convertJob.busy)) convertJob = null; stagedPictures = []; return { ok: true }; }
    if (path === '/remove' && method === 'POST') {
      const id = String(body.id || '');
      if (body.what === 'adventure') {
        const a = ADVENTURES.find((x) => x.id === id && x.converted);
        if (!a) return { ok: false, error: 'There is no converted adventure by that name.' };
        if (state && state.adventure === id) return { ok: false, error: `"${a.name}" is the adventure being played: start a new game of another one first.` };
        CV.removeAdventure(ADVENTURES_DIR, id);
        CV.unmergeAdventure(srd, id);
        ADVENTURES.splice(ADVENTURES.indexOf(a), 1);
        return { ok: true, saved: `"${a.name}" is removed (set aside, not deleted).` };
      }
      const b = CV.listBooks(CONVERTED_DIR).find((x) => x.id === id);
      if (!b) return { ok: false, error: 'There is no converted book by that name.' };
      const busy = inPlay((m) => m.conv === id);
      if (busy) return { ok: false, error: `"${b.name}" has ${busy} in the game being played: remove it after the game.` };
      CV.removeBook(CONVERTED_DIR, id);
      CV.unmergeBook(srd, id);
      return { ok: true, saved: `"${b.name}" is removed from the rules (set aside, not deleted).` };
    }
    if (path === '/open' && method === 'POST') {
      const what = body.what === 'adventure' ? 'adventure' : 'book';
      const id = String(body.id || '');
      const item = what === 'adventure' ? ADVENTURES.find((x) => x.id === id && x.converted) : CV.listBooks(CONVERTED_DIR).find((x) => x.id === id);
      if (!item) return { ok: false, error: 'There is nothing saved by that name.' };
      const text = CV.originalOf(what === 'adventure' ? ADVENTURES_DIR : CONVERTED_DIR, what, id);
      if (text == null) return { ok: false, error: 'Its words were not kept, so it cannot be converted again: add the file again.' };
      return { ok: true, name: item.name, kind: what === 'adventure' ? 'campaign' : (CV.KINDS.some(([k]) => k === item.kind) ? item.kind : 'auto'), text };
    }
    return { ok: false, error: 'Not found.' };
  }

  return {
    api,
    /** A staged picture as a data address, for the Books tab's preview on the DM's screen. */
    pictureData(n) { const p = ((convertJob && convertJob.staged) || []).find((x) => x.n === Number(n)); return p ? `data:${p.mime};base64,${p.data}` : ''; },
    /** What the players' screens need added to the rules: everything but the rules text, which stays with the DM. */
    extras() {
      const lib = existsSync(LIB_FILE) ? (() => { try { const l = JSON.parse(readFileSync(LIB_FILE, 'utf8')); return { ...l, rules: [] }; } catch { return null; } })() : null;
      return {
        library: lib,
        books: CV.loadBooks(CONVERTED_DIR).map((b) => ({ ...b, rules: [] })),
        adventures: ADVENTURES.filter((a) => a.converted).map((a) => ({ id: a.id, monsters: a.monsters || [] })),
      };
    },
    artLink(body) {
      const adventure = getAdventure();
      const pic = (adventure.pictures || []).find((p) => p.url === body.url);
      const show = String(body.show || '');
      const [kind, id] = show.split(/:(.+)/);
      const known = kind === 'site' ? (adventure.sites || []).some((x) => x.id === id) : kind === 'monster' ? srd.monsters.some((m) => m.id === id) : show === '' || show === 'never';
      if (!pic || !adventure.converted || !known) return { ok: false, error: 'That picture or choice is not one of this adventure\'s.' };
      if (show) pic.show = show; else delete pic.show;
      linkArt(adventure);
      const f = `${ADVENTURES_DIR}/${adventure.id}.json`;
      try {
        const raw = JSON.parse(readFileSync(f, 'utf8'));
        const p = (raw.pictures || []).find((x) => x.url === pic.url);
        if (p) { if (show) p.show = show; else delete p.show; writeFileSync(f, JSON.stringify(raw, null, 1)); }
      } catch (e) { return { ok: false, error: `It is set for now, but could not be saved: ${e.message}` }; }
      return { ok: true };
    },
    async artSuggest() {
      if (!(director.aiReady && director.aiReady())) return { ok: false, error: 'Set up an AI on the Director tab first.' };
      try { return { ok: true, suggestions: await suggestArt({ ask: (system, user) => director.ask(system, user), adv: getAdventure(), srd }) }; } catch (e) { return { ok: false, error: `The AI could not match them: ${e.message}` }; }
    },
  };
}

/** On a player's or the table's screen: add what the DM's books bring to the rules data just loaded. */
export function mergeExtras(srd, extras) {
  if (!extras) return;
  if (extras.library) mergeLibrary(srd, extras.library);
  for (const b of extras.books || []) CV.mergeBook(srd, b);
  mergeAdventureMonsters(srd, extras.adventures || []);
}
