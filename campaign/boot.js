// Starts one of the Director's three screens (DM, player, table) inside the web app.
// The Director's own screen code (director/public/app.js) is unchanged: it still "calls its server".
// Here those calls are answered by the game running in the DM's browser tab: directly on the DM's
// screen, and over the table's realtime channel on everyone else's.
import '../director/public/app.css';
import '../director/public/scene.css';
import '../director/public/flair.css';
import '../director/public/avatar.css';
import './campaign.css';
import { openLink } from './link.js';
import { usingSupabase } from '../src/net.js';

const role = window.DND_ROLE; // 'host' | 'player' | 'table'
window.DND_WEB = true; // the Director's screens show their web-only parts
const params = new URLSearchParams(location.search);
const room = (params.get('t') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const rnd = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const origin = location.origin;
const links = { play: `${origin}/player.html?t=${room}`, table: `${origin}/table.html?t=${room}`, host: `${origin}/director.html?t=${room}&key=${encodeURIComponent(params.get('key') || '')}` };

const banner = (html) => {
  let el = document.getElementById('wait');
  if (!html) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'wait'; el.className = 'cwait'; document.body.append(el); }
  el.innerHTML = html;
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

if (!room) location.replace('/');
else start().catch((e) => { console.error(e); banner(`<h2>Something went wrong starting the table</h2><p>${String(e.message || e)}</p><p><a href="/">Back to the start</a></p>`); });

async function start() {
  // The player id the Director's screens use, fixed before they load.
  let pid = params.get('pid');
  try { pid = pid || localStorage.getItem('dnd.pid'); if (!pid) { pid = `p${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem('dnd.pid', pid); } } catch { pid = pid || `p${rnd(8)}`; }
  const me = { id: `${role}-${rnd(8)}`, name: role === 'host' ? 'Dungeon Master' : role, role: role === 'host' ? 'dm' : role, color: '#d4a84a' };

  const realFetch = window.fetch.bind(window);
  let host = null; // the game itself, on the DM's screen
  let link = null;
  let voiceInfo = null; // what this screen knows about the Director's voice
  const streams = new Set(); // this page's live streams (the Director's screens open one)
  const emit = (text) => { onStateText(text); for (const es of streams) es._emit(text); };

  // ---------------------------------------------------------------- the DM's screen
  if (role === 'host') {
    banner('<h2>Opening the table…</h2>');
    const { vfsInit } = await import('./shims/fs.js');
    await vfsInit();
    const srd = await (await realFetch('/srd.json')).json();
    const { createHost } = await import('./host.js');
    let deposed = false;
    const far = new Map(); // peer id -> stop listening
    link = openLink(room, me, {
      onPeers(peers) {
        const here = new Set(peers.map((p) => p.id));
        for (const id of [...far.keys()]) if (!here.has(id) && host) { /* presence can lag: the stale sweep below removes them */ }
      },
      onMessage(t, d, from) {
        if (t === 'who-hosts') { if (!deposed && host) link.send(from, 'host-here', {}); return; }
        if (t === 'host-here') { if (!host || Date.now() - bornAt < 4000) { deposed = true; banner('<h2>This table is already open</h2><p>The Director for this table is running in another tab or on another computer. Close that one first, then reload this page.</p>'); } return; }
        if (deposed || !host) return;
        if (t === 'sub') {
          const r = d.role === 'player' && d.pid ? 'player' : 'table';
          if (host.seen(from) && !d.fresh) return;
          far.get(from)?.();
          far.set(from, host.listen(from, r, r === 'player' ? String(d.pid) : null, (text) => link.send(from, 'ev', text)));
        } else if (t === 'bye') { far.get(from)?.(); far.delete(from); }
        else if (t === 'rpc') {
          const who = { role: d.role === 'player' && d.pid ? 'player' : 'table', pid: d.pid ? String(d.pid) : null };
          host.handle(d, who).then((r) => link.send(from, 'rpcr', { id: d.id, status: r.status, json: r.json }), (e) => { console.error(e); link.send(from, 'rpcr', { id: d.id, status: 500, json: { error: 'The Director host hit a problem.' } }); });
        }
      },
    });
    const bornAt = Date.now();
    link.send(null, 'who-hosts', {});
    await new Promise((r) => setTimeout(r, usingSupabase ? 1800 : 500));
    if (deposed) return;
    host = createHost({ room, hostKey: params.get('key') || '', srd, links });
    link.send(null, 'up', {});
    setInterval(() => { for (const id of host.stale(50000)) { far.get(id)?.(); far.delete(id); host.drop(id); } }, 15000);
    host.listen('local', 'host', null, (text) => setTimeout(() => emit(text), 0));
    window.DND_BOOK_PICTURE = (n) => host.bookPicture(n);
    voiceInfo = () => { const o = host.voiceOut(); return { out: o.engine, url: o.url, key: host.voiceKey(), model: o.model, kokoroVoice: o.voice, kokoroSpeed: o.speed, browserKokoro: o.engine === 'server' && !o.url }; };
  }

  // ---------------------------------------------------------------- everyone else
  const waiting = new Map(); // rpc id -> { resolve, timer }
  let hostSeen = 0;
  let rpcSeq = 0;
  function rpc(req, ms = 20000) {
    return new Promise((resolve) => {
      const id = `${me.id}:${++rpcSeq}`;
      const timer = setTimeout(() => { waiting.delete(id); resolve({ status: 503, json: { error: 'The Dungeon Master\'s screen is not answering.' } }); }, ms);
      waiting.set(id, { resolve, timer });
      link.send(null, 'rpc', { id, role, pid: role === 'player' ? pid : null, ...req });
    });
  }
  const subscribe = (fresh) => link.send(null, 'sub', { role, pid: role === 'player' ? pid : null, fresh });
  if (role !== 'host') {
    banner(`<h2>Table ${room}</h2><p>Waiting for the Dungeon Master to open the table…</p>`);
    link = openLink(room, me, {
      onPeers() {},
      onMessage(t, d) {
        if (t === 'ev') { hostSeen = Date.now(); emit(d); }
        else if (t === 'rpcr') { hostSeen = Date.now(); const w = waiting.get(d.id); if (w) { clearTimeout(w.timer); waiting.delete(d.id); w.resolve(d); } }
        else if (t === 'up') { hostSeen = Date.now(); if (streams.size) subscribe(true); }
      },
    });
    addEventListener('pagehide', () => link.send(null, 'bye', {}));
    // Wait until the DM's screen answers before the Director's screen starts.
    for (;;) {
      const r = await rpc({ method: 'GET', path: '/api/info', query: {} }, 4000);
      if (r.status === 200) { voiceInfo = () => r.json.voice || {}; break; }
    }
    setInterval(() => { if (streams.size) subscribe(false); }, 15000);
    setInterval(() => { if (streams.size && Date.now() - hostSeen > 50000) for (const es of streams) es.onerror?.(new Event('error')); }, 10000);
  }

  // ---------------------------------------------------------------- the stand-in "server"
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.split('?')[0] === '/srd.json') {
      // The rules data: the DM's screen has its own books already in; other screens add what the DM's books bring.
      if (role === 'host') return json(host.srd);
      const srd = await (await realFetch('/srd.json')).json();
      try {
        const x = await rpc({ method: 'GET', path: '/api/srd-extra', query: {} }, 90000);
        const e = x.status === 200 ? x.json : null;
        if (e && (e.library || (e.books || []).length || (e.adventures || []).length)) (await import('./books.js')).mergeExtras(srd, e);
      } catch (err) { console.warn('The DM\'s own books could not be added on this screen:', err); }
      return json(srd);
    }
    if (!url.startsWith('/api/')) {
      // Claude's API only answers a browser that says it knows it is one.
      if (/^https:\/\/api\.anthropic\.com\//.test(url)) init = { ...init, headers: { ...(init.headers || {}), 'anthropic-dangerous-direct-browser-access': 'true' } };
      return realFetch(input, init);
    }
    const u = new URL(url, origin);
    const path = u.pathname;
    const query = Object.fromEntries(u.searchParams);
    const method = (init.method || 'GET').toUpperCase();
    if (path === '/api/voice/say') return sayClip(JSON.parse(init.body || '{}').text);
    let body = {};
    if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = {}; } }
    else if (init.body instanceof Blob) {
      if (role !== 'host') return json({ ok: false, error: 'On this screen the talk button uses the phone\'s own speech recognition.' });
      body = { bytes: new Uint8Array(await init.body.arrayBuffer()), type: init.body.type };
    }
    const r = role === 'host' ? await host.handle({ method, path, query, body }, { role: 'host', pid: null }) : await rpc({ method, path, query, body });
    if (path === '/api/info' && r.status === 200 && role !== 'host') { const v = r.json.voice || {}; voiceInfo = () => v; }
    // Your own books change the rules data itself: the page starts again with them in.
    if (path === '/api/books/library' && r.json && r.json.reload) setTimeout(() => location.reload(), 2500);
    return json(r.json, r.status);
  };

  window.EventSource = class {
    constructor() {
      this._on = {}; this.onerror = null; this.readyState = 1;
      streams.add(this);
      if (role === 'host') setTimeout(() => this._emit(JSON.stringify(host.payloadFor('host', null))), 0);
      else subscribe(true);
    }
    addEventListener(name, fn) { (this._on[name] ||= []).push(fn); }
    _emit(text) { for (const fn of this._on.state || []) fn({ data: text }); }
    close() { streams.delete(this); this.readyState = 2; }
  };

  // ---------------------------------------------------------------- the Director's voice (Kokoro, in this browser)
  let kokoro = null;
  const clips = new Map();
  async function sayClip(text) {
    const v = voiceInfo ? voiceInfo() : {};
    if (v.out !== 'server') return json({ ok: false, error: 'The Director speaks with each screen\'s own voice.' });
    const t = String(text || '').trim().slice(0, 1200);
    if (!t) return json({ ok: false, error: 'Nothing to say.' });
    try {
      if (!v.browserKokoro) {
        // A speech server the DM set up (their own Kokoro or another): only the DM's screen can reach it.
        if (role !== 'host') return json({ ok: false, error: 'The speech server is on the DM\'s computer.' });
        const r = await realFetch(`${String(v.url).replace(/\/+$/, '')}/audio/speech`, { method: 'POST', headers: { 'content-type': 'application/json', ...(v.key ? { authorization: `Bearer ${v.key}` } : {}) }, body: JSON.stringify({ model: v.model, voice: v.kokoroVoice, input: t, response_format: 'mp3', speed: v.kokoroSpeed }) });
        if (!r.ok) return json({ ok: false, error: `The speech server said ${r.status}.` });
        return new Response(await r.blob(), { headers: { 'content-type': r.headers.get('content-type') || 'audio/mpeg' } });
      }
      const { KokoroEngine, hasWebGPU } = await import('../src/voice.js');
      // Kokoro needs a real graphics chip to keep up; a phone without one uses its own voice instead.
      if (role !== 'host' && !(await hasWebGPU())) return json({ ok: false, error: 'This device uses its own voice.' });
      const id = `${v.kokoroVoice}|${v.kokoroSpeed}|${t}`;
      if (!clips.has(id)) {
        clips.set(id, (async () => {
          kokoro ||= new KokoroEngine();
          await kokoro.load('auto');
          const parts = []; let rate = 24000;
          for await (const c of kokoro.requestRaw(t, v.kokoroVoice || 'bm_fable', Number(v.kokoroSpeed) || 1)) { parts.push(c.samples); rate = c.rate; }
          return wav(parts, rate);
        })());
        if (clips.size > 60) clips.delete(clips.keys().next().value);
      }
      const blob = await clips.get(id).catch((e) => { clips.delete(id); throw e; });
      return new Response(blob, { headers: { 'content-type': 'audio/wav' } });
    } catch (e) {
      console.warn('Kokoro could not speak:', e);
      return json({ ok: false, error: `The voice could not be made: ${e.message}` });
    }
  }
  function wav(parts, rate) {
    const n = parts.reduce((s, p) => s + p.length, 0);
    const buf = new ArrayBuffer(44 + n * 2); const dv = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 2, true);
    let o = 44;
    for (const p of parts) for (let i = 0; i < p.length; i++, o += 2) dv.setInt16(o, Math.max(-1, Math.min(1, p[i])) * 32767, true);
    return new Blob([buf], { type: 'audio/wav' });
  }

  // ---------------------------------------------------------------- 3D physics dice for every d20 the Engine rolls
  let lastRoll = null; let stage = null; let stageLoading = null;
  const D20_KINDS = new Set(['check', 'save', 'attack', 'initiative', 'death']);
  function onStateText(text) {
    let s; try { s = JSON.parse(text); } catch { return; }
    const rolls = s.rolls || [];
    const last = rolls.length ? rolls[rolls.length - 1].id : '';
    if (lastRoll === null) { lastRoll = last; return; } // what was rolled before this screen opened is not replayed
    if (last === lastRoll) return;
    const at = rolls.findIndex((r) => r.id === lastRoll);
    lastRoll = last;
    const fresh = (at >= 0 ? rolls.slice(at + 1) : rolls.slice(-1)).filter((r) => D20_KINDS.has(r.kind) && (r.dice || []).length && (r.dice || []).length <= 2 && !(r.secret && role !== 'host')).slice(-3);
    if (!fresh.length || localStorage.getItem('dnd.dice3d') === 'off') return;
    throwDice(fresh);
  }
  async function throwDice(rolls) {
    try {
      if (!stage) {
        stageLoading ||= import('../src/dice.js').then(async (m) => {
          await m.initPhysics();
          const el = document.createElement('div'); el.className = 'cdice'; document.body.append(el);
          stage = new m.DiceStage(el);
        });
        await stageLoading;
      }
      for (const r of rolls) {
        const seed = [...String(r.id)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 1; // the same tumble on every screen
        stage.roll({ dice: r.dice.map((v) => ({ type: 'd20', value: Math.max(1, Math.min(20, v)) })), seed, color: r.foeId ? '#b3261e' : '#e0a526' });
      }
    } catch (e) { console.warn('The 3D dice could not be shown:', e); }
  }

  // ---------------------------------------------------------------- an Invite button with a QR code
  if (role !== 'player') {
    const btn = document.createElement('button'); btn.className = 'cinvite'; btn.textContent = 'Invite · QR'; btn.title = 'Show a QR code players can scan to join';
    document.body.append(btn);
    btn.onclick = async () => {
      const QR = (await import('qrcode')).default;
      const dlg = document.createElement('dialog'); dlg.className = 'cqr';
      dlg.innerHTML = `<h2>Join table <b>${room}</b></h2><canvas></canvas><p class="u">${links.play}</p><p>Players scan this with their phone camera. For a shared screen or TV, open:<br><span class="u">${links.table}</span></p><button>Done</button>`;
      document.body.append(dlg);
      await QR.toCanvas(dlg.querySelector('canvas'), links.play, { width: 280, margin: 1, color: { dark: '#1a1410', light: '#f3e7c9' } });
      dlg.querySelector('button').onclick = () => { dlg.close(); dlg.remove(); };
      dlg.showModal();
    };
  }

  banner(null);
  await import('../director/public/app.js');
}
