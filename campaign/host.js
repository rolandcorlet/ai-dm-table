// The Director's table server, running in the DM's browser tab instead of a Node window.
// It is the Osmotic-Expanse D&D Director's server.js with the web server taken out: the same Engine,
// the same AI brain, the same saved games. Other screens reach it through the table's realtime channel.
import { newSession, newGameId, restart, attempt, viewFor, RuleError, openAdventure } from '../director/engine/ledger.js';
import { createMemory } from '../director/brain/memory.js';
import { systemRng } from '../director/engine/dice.js';
import { ADVENTURES, adventureById, adventureList, DEFAULT_ADVENTURE } from '../director/data/adventures/index.js';
import { createDirector } from '../director/brain/manager.js';
import { createVoice } from '../director/brain/voice.js';
import { createSlots } from '../director/slots.js';
import { existsSync, readFileSync, writeFileSync } from './shims/fs.js';
import { createBooks, loadBooksIntoRules } from './books.js';
import { createPictures } from './pictures.js';
import { prepareBackup, backupFetch, backupCode, backupAvailable, tidyCode } from './backup.js';

// Player actions the Director should answer.
const ANSWERED = { say: 'a player spoke', 'roll.make': 'a roll was made', attack: 'a player attacked', 'spell.cast': 'a player cast a spell', 'fight.next': 'a player ended their turn', 'resource.use': 'a player used an ability' };

export function createHost({ room, hostKey, srd, links }) {
  const SAVE_DIR = `/tables/${room}`;
  const SAVE = `${SAVE_DIR}/session.json`;
  const rng = systemRng();
  // Your own books and the books and campaigns converted on the Books tab join the rules first.
  for (const line of loadBooksIntoRules(srd, ADVENTURES)) console.info(line);
  const pictures = createPictures();
  const memory = createMemory({ dir: `${SAVE_DIR}/games` });

  // Kokoro in this browser is the voice a new table starts with ("a speech server" with no address).
  if (!existsSync('/global/voice.json')) writeFileSync('/global/voice.json', JSON.stringify({ out: { engine: 'server', url: '', model: 'kokoro', voice: 'bm_fable', speed: 1 } }));

  let state = null;
  let adventure = adventureById(DEFAULT_ADVENTURE);
  let director = null;
  const history = [];
  const voice = createVoice({ saveDir: SAVE_DIR, getState: () => state });
  prepareBackup(); // this browser's backup code, and the backup switched on, before the saves are set up
  const slots = createSlots({
    dir: SAVE_DIR,
    ...(backupAvailable ? { fetchImpl: backupFetch } : {}),
    getState: () => state,
    chapters: (gameId) => (gameId ? memory.chapters(gameId) : []),
    describe: (s) => {
      const v = adventureById(s.adventure);
      const site = ((v.sites || []).find((x) => x.id === (s.scene || {}).siteId) || {}).name || '';
      return { vector: `D&D: ${v.name}`, site, players: Object.values(s.pcs || {}).map((p) => p.name).join(', ') };
    },
    prefix: 'dnd-',
  });

  const fresh = (adv, old = null, opts = {}) => openAdventure(old ? restart(old, adv, opts) : newSession(adv), adv, { role: 'host', rng, now: Date.now(), adventure: adv, srd });

  function load() {
    if (existsSync(SAVE)) {
      try {
        const saved = JSON.parse(readFileSync(SAVE));
        if (saved.state && saved.state.pcs) { adventure = adventureById(saved.state.adventure); state = saved.state; }
      } catch (e) { console.warn('The saved session could not be read; starting a new one.'); }
    }
    if (!state) state = fresh(adventure);
    if (!state.gameId) state.gameId = newGameId();
    memory.observe(null, state);
    save();
  }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { writeFileSync(SAVE, JSON.stringify({ savedAt: new Date().toISOString(), state })); } catch (e) { console.warn(`Could not save the session: ${e.message}`); } }, 150);
  }

  // ------------------------------------------------------------- live screens
  const screens = new Map(); // id -> { role, pid, push(text), last, seen }
  const onlinePids = () => [...new Set([...screens.values()].filter((sc) => sc.role === 'player' && sc.pid).map((sc) => sc.pid))];
  function payloadFor(role, pid) {
    const view = { ...viewFor(state, role, pid), online: onlinePids() };
    return director ? { ...view, director: director.view(role) } : view;
  }
  function send(sc, force = false) {
    const text = JSON.stringify(payloadFor(sc.role, sc.pid));
    if (!force && text === sc.last) return; // nothing new for this screen
    sc.last = text;
    try { sc.push(text); } catch (e) { /* that screen has gone */ }
  }
  function broadcast() { for (const sc of screens.values()) send(sc); }

  function changed(prev, next, opts = {}) {
    memory.observe(prev, next, opts);
    if (opts.undoneAfter == null && prev && director && prev.gameId === next.gameId && prev.scene.siteId !== next.scene.siteId) director.chapter({ siteId: prev.scene.siteId, why: 'left' });
  }

  function act(role, pid, action) {
    if (action.type === 'undo') {
      if (role !== 'host') throw new RuleError('Only the host can undo.');
      if (!history.length) throw new RuleError('Nothing to undo.');
      const seq = state.seq; const was = state;
      state = history.pop();
      const undoneAfter = state.seq;
      state.seq = seq + 1;
      adventure = adventureById(state.adventure);
      changed(was, state, { undoneAfter });
      return '';
    }
    if (action.type === 'session.new') {
      if (role !== 'host') throw new RuleError('Only the host can start a new game.');
      const next = action.adventureId ? adventureById(action.adventureId) : adventure;
      if (director && director.busy()) throw new RuleError('The Director is in the middle of a turn. Wait for it, or set it to Off, then start the new game.');
      history.push(state);
      const seq = state.seq; const old = state;
      adventure = next;
      state = fresh(next, old, { keepPlayers: action.keepPlayers !== false, keepCharacters: action.keepCharacters !== false });
      state.seq = seq + 1;
      if (director) director.reset();
      changed(old, state);
      return '';
    }
    const r = attempt(state, action, { role, pid, rng, now: Date.now(), adventure, srd, online: onlinePids() });
    if (r.status !== 'done') { const e = new RuleError(r.text); e.kind = r.status === 'nochange' ? 'noop' : 'rule'; throw e; }
    history.push(state);
    if (history.length > 60) history.shift();
    const prev = state;
    state = r.state;
    changed(prev, state);
    return r.text;
  }

  function loadSaved(rec) {
    if (director && director.busy()) throw new RuleError('The Director is in the middle of a turn. Wait for it, or set it to Off, then load the game.');
    if (!rec.state || !rec.state.pcs) throw new RuleError('That saved game is not a D&D game.');
    history.push(state);
    const old = state; const seq = state.seq;
    adventure = adventureById(rec.state.adventure);
    state = rec.state;
    state.seq = seq + 1;
    if (state.gameId && !memory.chapters(state.gameId).length) for (const ch of rec.chapters || []) memory.addChapter(state.gameId, ch);
    if (director) director.reset();
    changed(old, state);
    save(); broadcast();
  }

  function commit(next) {
    history.push(state);
    if (history.length > 60) history.shift();
    const prev = state;
    state = next.seq > state.seq ? next : { ...next, seq: state.seq + 1 };
    changed(prev, state);
    save(); broadcast();
  }

  load();
  director = createDirector({ getState: () => state, commit, act: (a) => { act('host', null, a); save(); broadcast(); }, memory, getAdventure: () => adventure, srd, saveDir: SAVE_DIR, rng, onChange: broadcast });
  director.init();
  const books = createBooks({ srd, ADVENTURES, getState: () => state, getAdventure: () => adventure, director, pictures });

  let autoSeq = -1;
  setTimeout(() => { if (state && state.seq > 2) { autoSeq = state.seq; slots.autosave().catch(() => {}); } }, 45000);
  setInterval(() => {
    if (!state || state.seq === autoSeq) return;
    autoSeq = state.seq;
    slots.autosave().catch((e) => console.warn(`The autosave could not be written: ${e.message}`));
  }, 300000);

  const voiceExtra = () => { const o = voice.hostView().out; return { browserKokoro: o.engine === 'server' && !o.url, kokoroVoice: o.voice, kokoroSpeed: o.speed }; };

  // ------------------------------------------------------------------- requests
  // who: { role, pid } as this host decided it (a far screen is never the host).
  async function handle({ method, path, query = {}, body = {} }, who) {
    const role = who.role;
    const isHost = role === 'host';
    const ok = (x) => ({ status: 200, json: x });
    if (method === 'GET' && path === '/api/info') {
      return ok({ title: adventure.name, port: 0, addresses: [], voice: { ...voice.publicView(), ...voiceExtra() }, online: links.play,
        links: { lan: { play: links.play, table: links.table, ...(isHost ? { host: links.host } : {}) }, online: null, code: room } });
    }
    if (method === 'GET' && path === '/api/scenario') {
      const sites = (adventure.sites || []).map((x) => (isHost ? x : { id: x.id, name: x.name, region: x.region, travelHours: x.travelHours || 0, exits: (x.exits || []).map((e) => ({ to: e.to })), map: x.map || null }));
      return ok(isHost
        ? { ...adventure, sites, adventures: adventureList(), voice: voice.hostView() }
        : { id: adventure.id, name: adventure.name, levels: adventure.levels, blurb: adventure.blurb, sites, pregens: adventure.pregens || null });
    }
    if (method === 'GET' && path === '/api/poll') return ok(payloadFor(role, who.pid || null));
    if (method === 'POST' && path === '/api/action') {
      let note = '';
      try { note = act(role, who.pid || null, body.action || {}) || ''; } catch (e) {
        if (e instanceof RuleError || /dice|die/i.test(e.message)) return ok({ ok: false, error: e.message, nochange: e.kind === 'noop' });
        throw e;
      }
      save(); broadcast();
      const type = (body.action || {}).type;
      if (ANSWERED[type] && (role === 'player' || type === 'say')) director.playerActed(ANSWERED[type]);
      return ok({ ok: true, seq: state.seq, ...(note ? { note } : {}) });
    }
    if (path === '/api/voice/hear') {
      const out = await voice.hear(body.bytes, body.type);
      return ok(out);
    }
    // What the DM's books add to the rules, for a player's or the table's screen (the rules text stays here).
    if (method === 'GET' && path === '/api/srd-extra') return ok(books.extras());
    // Everything below is the DM's alone.
    if (!isHost) return { status: 403, json: { error: 'Only the DM can do that.' } };
    if (method === 'POST' && path === '/api/director') {
      if (body.op === 'voice') { voice.configure(body); broadcast(); return ok({ ok: true }); }
      await director.op(body);
      return ok({ ok: true });
    }
    if (method === 'POST' && path === '/api/saves') {
      const out = { ok: true };
      try {
        switch (body.op) {
          case 'save': out.saved = await slots.save(body.name); break;
          case 'load': loadSaved(slots.read(String(body.id || ''))); break;
          case 'delete': slots.remove(String(body.id || '')); break;
          case 'config':
            // On the web the "key" is a backup code from another computer: this browser then shares that backup.
            if (backupAvailable) { const c = tidyCode(body.secret); if (c) { if (c.replace(/-/g, '').length < 24) throw new Error('A backup code is 30 letters and numbers. Copy it whole from the other computer.'); slots.configure({ key: c }); } }
            else slots.configure({ url: body.url, key: body.secret });
            break;
          case 'test': await slots.test(); break;
          case 'pushAll': out.copied = await slots.pushAll(); break;
          case 'cloudList': out.cloudSlots = await slots.cloudList(); break;
          case 'restore': out.restored = await slots.restore(String(body.id || '')); break;
          default: break;
        }
      } catch (e) { out.ok = false; out.error = e.message; }
      out.slots = slots.list();
      out.cloud = { ...slots.cloudView(), ...(backupAvailable ? { web: true, code: backupCode() } : {}) };
      return ok(out);
    }
    if (path.startsWith('/api/books')) return ok(await books.api(path.slice('/api/books'.length) || '/', method, body));
    if (path === '/api/map/upload') {
      try { return ok({ ok: true, url: await pictures.put(body.bytes || new Uint8Array()) }); } catch (e) { return ok({ ok: false, error: e.message }); }
    }
    if (path === '/api/art-link') return ok(books.artLink(body));
    if (path === '/api/art-suggest') return ok(await books.artSuggest());
    return { status: 404, json: { error: 'Not found.' } };
  }

  return {
    handle,
    payloadFor,
    /** A screen starts listening. Returns a function that stops it. */
    listen(id, role, pid, push) {
      const sc = { role, pid, push, last: null, seen: Date.now() };
      const wasThere = screens.has(id);
      screens.set(id, sc);
      if (role === 'player' && pid && !wasThere) broadcast(); else send(sc, true);
      return () => { if (screens.get(id) === sc) { screens.delete(id); if (role === 'player' && pid) broadcast(); } };
    },
    seen(id) { const sc = screens.get(id); if (sc) sc.seen = Date.now(); return !!sc; },
    drop(id) { const sc = screens.get(id); if (!sc) return; screens.delete(id); if (sc.role === 'player' && sc.pid) broadcast(); },
    screenIds: () => [...screens.keys()],
    stale(ms) { const now = Date.now(); return [...screens].filter(([id, sc]) => id !== 'local' && now - sc.seen > ms).map(([id]) => id); },
    srd,
    bookPicture: (n) => books.pictureData(n),
    voiceOut: () => voice.hostView().out,
    voiceKey: () => { try { return JSON.parse(readFileSync('/global/voice.json')).out.key || ''; } catch { return ''; } },
  };
}
