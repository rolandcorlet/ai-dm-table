import './style.css';
import QRCode from 'qrcode';
import { connect, usingSupabase } from './net.js';
import { DiceStage, DIE_TYPES, makeRoll, describePool, initPhysics } from './dice.js';
import { MapView } from './map.js';
import { Narrator, parseScript, castLines, probeServerVoice } from './narrator.js';
import { AI_PRESETS, defaultAI, listModels, testModel, writeScene } from './ai.js';
import { VOICE_ENGINES, defaultVoice, hasWebGPU } from './voice.js';
import { CAST, cleanLine } from './cast.js';

const $ = (sel, root = document) => root.querySelector(sel);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const COLORS = ['#b3261e', '#1f5fbf', '#2e7d32', '#6a1b9a', '#e0a526', '#00838f', '#d84315', '#eeeae0', '#212121'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const rid = (n, chars = 'abcdefghijkmnpqrstuvwxyz23456789') => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => chars[b % chars.length]).join('');

const params = new URLSearchParams(location.search);
const room = (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
const dmKey = params.get('dm');

initPhysics(); // start loading the physics engine early

if (!room) landing();
else if (dmKey || store.get('profile')?.name) startTable();
else askName(startTable);

// ---------------- landing ----------------
function landing() {
  const el = h(`
    <div class="landing">
      <div class="hero">
        <div class="sigil">🎲</div>
        <h1>AI Dungeon Master Table</h1>
        <p>A shared tabletop: real-physics dice, a fog-of-war map you reveal live, and a narrator who does the voices. Players join from their phones.</p>
      </div>
      <div class="cards">
        <div class="card feature">
          <h2>Run a campaign</h2>
          <p>The full game: an AI Dungeon Master (or you) runs a D&amp;D 5e campaign. Players build characters on their phones, and the rules engine handles rolls, fights, spells and levelling up.</p>
          <button class="btn primary big" id="campaign">Start a campaign table</button>
        </div>
        <div class="card">
          <h2>Join a game</h2>
          <p>Got a table code? Or just scan the DM's QR code.</p>
          <form id="join" class="row">
            <input id="code" maxlength="5" placeholder="CODE" autocomplete="off" autocapitalize="characters" />
            <button class="btn big">Join</button>
          </form>
        </div>
        <div class="card">
          <h2>Quick table</h2>
          <p>Just dice, a fog-of-war map and a narrator, with no rules or characters.</p>
          <button class="btn big" id="create">Start a quick table</button>
        </div>
      </div>
      <p class="fine">${usingSupabase ? 'Online multiplayer is on.' : 'Local mode: Supabase is not set up, so only tabs on this computer can see each other.'}<br>Rules content from the System Reference Document 5.1 by Wizards of the Coast LLC, CC-BY-4.0.</p>
    </div>`);
  document.getElementById('app').replaceChildren(el);
  $('#create', el).onclick = () => {
    const code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    location.search = `?room=${code}&dm=${rid(10)}`;
  };
  const letters = (n) => Array.from({ length: n }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  // Campaign tables have five-letter codes and quick tables four, so a typed code finds the right kind.
  $('#campaign', el).onclick = () => { location.href = `/director.html?t=${letters(5)}&key=${rid(6).toUpperCase()}`; };
  $('#join', el).onsubmit = (e) => {
    e.preventDefault();
    const code = $('#code', el).value.toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length === 5) location.href = `/player.html?t=${code}`;
    else if (code.length === 4) location.search = `?room=${code}`;
  };
}

function askName(then) {
  const prof = store.get('profile', {});
  let color = prof.color || COLORS[Math.floor(Math.random() * 7)];
  const el = h(`
    <div class="landing">
      <div class="card narrow">
        <h2>Joining table <span class="code">${esc(room)}</span></h2>
        <label>Your name<input id="name" maxlength="20" placeholder="e.g. Mira the Bold" value="${esc(prof.name || '')}" /></label>
        <label>Dice colour</label>
        <div class="swatches">${COLORS.map((c) => `<button type="button" class="sw" data-c="${c}" style="background:${c}"></button>`).join('')}</div>
        <button class="btn primary big" id="go">Take a seat</button>
      </div>
    </div>`);
  document.getElementById('app').replaceChildren(el);
  const mark = () => el.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.c === color));
  el.querySelectorAll('.sw').forEach((b) => (b.onclick = () => { color = b.dataset.c; mark(); }));
  mark();
  const go = () => {
    const name = $('#name', el).value.trim() || 'Adventurer';
    store.set('profile', { ...prof, name, color, id: prof.id || rid(12) });
    then();
  };
  $('#go', el).onclick = go;
  $('#name', el).onkeydown = (e) => e.key === 'Enter' && go();
  $('#name', el).focus();
}

// ---------------- table ----------------
function startTable() {
  const isDM = Boolean(dmKey);
  const prof = store.get('profile', {});
  if (!prof.id) { prof.id = rid(12); store.set('profile', prof); }
  const me = isDM
    ? { id: `dm-${prof.id}`, name: 'Dungeon Master', role: 'dm', color: store.get('dmColor', '#e0a526') }
    : { id: prof.id, name: prof.name || 'Adventurer', role: 'player', color: prof.color || '#b3261e' };
  const joinUrl = `${location.origin}${location.pathname}?room=${room}`;

  const el = h(`
    <div class="table ${isDM ? 'is-dm' : 'is-player'}">
      <header class="bar">
        <div class="brand"><span class="sigil">🎲</span><span class="label">Table</span> <b class="code">${room}</b></div>
        <div class="peers" id="peers"></div>
        <div class="actions">
          <button class="btn ghost" id="speak" title="Play narration out loud on this device">🔈 Voice off</button>
          <button class="btn ghost" id="invite">${isDM ? 'Invite players' : 'QR'}</button>
        </div>
      </header>
      <main class="stage" id="stage">
        ${isDM ? '' : '<div class="waiting" id="waiting">Waiting for the Dungeon Master…</div>'}
        <div class="caption" id="caption"></div>
        <div class="toasts" id="toasts"></div>
      </main>
      <aside class="panel">
        <section class="dice">
          <h3>Dice</h3>
          <div class="die-buttons">${DIE_TYPES.map((t) => `<button class="die" data-t="${t}"><span>${t}</span><i></i></button>`).join('')}</div>
          <div class="pool-row">
            <div class="pool" id="pool">Tap dice to add them</div>
            <div class="mod"><button class="btn ghost sm" data-m="-1">−</button><span id="mod">+0</span><button class="btn ghost sm" data-m="1">+</button></div>
          </div>
          <div class="row">
            <button class="btn primary grow" id="roll" disabled>Roll</button>
            <button class="btn ghost" id="quick20" title="Roll a d20">d20</button>
            <button class="btn ghost" id="clearpool">Clear</button>
          </div>
        </section>
        ${isDM ? `
        <section class="dm">
          <h3>Fog of war</h3>
          <div class="seg" id="tool">
            <button data-tool="reveal" class="on">Reveal</button><button data-tool="hide">Hide</button><button data-tool="none">Pointer</button>
          </div>
          <label class="inline">Brush <input type="range" id="brush" min="0.8" max="6" step="0.2" value="2.2" /></label>
          <div class="row wrap">
            <button class="btn ghost sm" id="revealAll">Reveal all</button>
            <button class="btn ghost sm" id="coverAll">Cover all</button>
            <button class="btn ghost sm" id="newMap">New dungeon</button>
          </div>
          <form class="row" id="mapUrlForm"><input id="mapUrl" placeholder="…or paste a map image URL" /><button class="btn ghost sm">Load</button></form>
        </section>
        <section class="dm">
          <h3>Narrator</h3>
          <textarea id="narr" rows="4" placeholder="What happens next? e.g. The party opens the crypt door; an old dwarf ghost warns them off.&#10;&#10;Or write it yourself:&#10;Narrator: The door groans open.&#10;Ghost: Turn back, little ones."></textarea>
          <div class="row">
            <button class="btn primary grow" id="narrAI">✨ Narrate with AI</button>
            <button class="btn ghost" id="narrSelf" title="Perform the text exactly as written">Perform as written</button>
          </div>
          <div class="row"><button class="btn ghost sm" id="narrStop">■ Stop</button><span class="hint" id="narrStatus"></span></div>
          <div class="row"><button class="btn ghost sm" id="aiOpen">⚙ AI &amp; voice settings</button><span class="hint" id="aiSummary"></span></div>
          <details><summary>Campaign context &amp; dice colour</summary>
            <label>Campaign context for the AI<textarea id="ctx" rows="2" placeholder="Setting, tone, party members…"></textarea></label>
            <label>Your dice colour</label>
            <div class="swatches small">${COLORS.map((c) => `<button type="button" class="sw" data-c="${c}" style="background:${c}"></button>`).join('')}</div>
          </details>
        </section>` : ''}
        <section class="log"><h3>Rolls</h3><ol id="log"></ol></section>
      </aside>
      <dialog id="qr">
        <h2>Join table <span class="code">${room}</span></h2>
        <canvas id="qrc"></canvas>
        <p class="url">${esc(joinUrl)}</p>
        <div class="row"><button class="btn ghost" id="copy">Copy link</button><button class="btn primary" id="closeqr">Done</button></div>
      </dialog>
      ${isDM ? settingsDialogHTML() : ''}
    </div>`);
  document.getElementById('app').replaceChildren(el);

  const stage = $('#stage', el);
  const map = new MapView(stage, {
    isDM,
    onFogEdit: (delta) => { net.send('fog', delta); saveDM(); },
  });
  const dice = new DiceStage(stage);
  const narrator = new Narrator({
    captionEl: $('#caption', el),
    onLine: (id, i) => net.send('line', { id, i }),
    onStatus: (msg) => { const s = $('#narrStatus', el); if (s) s.textContent = msg; },
  });

  // ----- state (DM is the source of truth) -----
  let saved = isDM ? store.get(`table:${room}`, null) : null;
  let log = saved?.log || [];
  let saveTimer;
  function saveDM() {
    if (!isDM) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.set(`table:${room}`, { map: map.spec, fog: map.getFogB64(), log: log.slice(0, 30) }), 400);
  }
  if (isDM) {
    map.setMap(saved?.map || { kind: 'dungeon', seed: Math.floor(Math.random() * 1e9) });
    if (saved?.fog) map.setFogB64(saved.fog, true);
    renderLog();
    saveDM();
  }

  // ----- network -----
  const net = connect(room, me, {
    onStatus: (s) => { if (s !== 'SUBSCRIBED') toast(`Connection: ${s.toLowerCase()}`, 'muted'); },
    onPeers: renderPeers,
    onMessage(t, d) {
      if (t === 'hello' && isDM) {
        net.send('state', { map: map.spec, fog: map.getFogB64(), log: log.slice(0, 20) });
      } else if (t === 'state' && !isDM) {
        const first = !map.spec;
        $('#waiting', el)?.remove();
        if (JSON.stringify(d.map) !== JSON.stringify(map.spec)) map.setMap(d.map);
        map.setFogB64(d.fog, first);
        log = d.log || []; renderLog();
      } else if (t === 'fog') map.applyFogDelta(d);
      else if (t === 'fogall') map.setAll(d.v);
      else if (t === 'map') { map.setMap(d); }
      else if (t === 'roll') playRoll(d);
      else if (t === 'narrate') narrator.receive(d);
      else if (t === 'line') narrator.lineStarted(d.id, d.i);
      else if (t === 'stop') narrator.stop();
    },
  });

  function renderPeers(peers) {
    const box = $('#peers', el);
    const sorted = [...peers].sort((a, b) => (a.role === 'dm' ? -1 : b.role === 'dm' ? 1 : a.name.localeCompare(b.name)));
    box.innerHTML = sorted.map((p) => `<span class="peer ${p.role}" title="${esc(p.name)}"><i style="background:${esc(p.color)}"></i>${p.role === 'dm' ? '👑 ' : ''}${esc(p.name)}</span>`).join('');
  }

  // ----- dice -----
  const pool = {};
  let mod = 0;
  const renderPool = () => {
    el.querySelectorAll('.die').forEach((b) => { const n = pool[b.dataset.t] || 0; b.querySelector('i').textContent = n ? `×${n}` : ''; b.classList.toggle('on', n > 0); });
    const any = Object.values(pool).some((n) => n > 0);
    $('#pool', el).textContent = any ? describePool(pool, mod) : 'Tap dice to add them';
    $('#mod', el).textContent = (mod >= 0 ? '+' : '−') + Math.abs(mod);
    $('#roll', el).disabled = !any;
  };
  el.querySelectorAll('.die').forEach((b) => {
    b.onclick = () => { const t = b.dataset.t; pool[t] = Math.min((pool[t] || 0) + 1, t === 'd100' ? 2 : 10); renderPool(); };
    b.oncontextmenu = (e) => { e.preventDefault(); const t = b.dataset.t; pool[t] = Math.max((pool[t] || 0) - 1, 0); renderPool(); };
  });
  el.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { mod = Math.max(-20, Math.min(20, mod + Number(b.dataset.m))); renderPool(); }));
  $('#clearpool', el).onclick = () => { for (const k in pool) delete pool[k]; mod = 0; renderPool(); };
  const doRoll = (p, m) => {
    const r = makeRoll(p, m);
    const msg = { id: rid(8), by: me.name, color: me.color, label: describePool(p, m), ...r };
    net.send('roll', msg);
    playRoll(msg);
  };
  $('#roll', el).onclick = () => { doRoll({ ...pool }, mod); for (const k in pool) delete pool[k]; mod = 0; renderPool(); };
  $('#quick20', el).onclick = () => doRoll({ d20: 1 }, 0);

  async function playRoll(r) {
    await dice.roll(r);
    const single20 = r.dice.length === 1 && r.dice[0].type === 'd20';
    const flavor = single20 && r.dice[0].value === 20 ? 'crit' : single20 && r.dice[0].value === 1 ? 'fumble' : '';
    toast(`<b>${esc(r.by)}</b> · ${esc(r.label)}<strong>${r.total}</strong>${flavor === 'crit' ? '<em>Natural 20!</em>' : flavor === 'fumble' ? '<em>Natural 1…</em>' : ''}`, flavor, r.color);
    log.unshift({ by: r.by, color: r.color, label: r.label, parts: r.parts, total: r.total, at: Date.now() });
    log = log.slice(0, 30);
    renderLog();
    saveDM();
  }
  function renderLog() {
    $('#log', el).innerHTML = log.map((e) => `<li><i style="background:${esc(e.color)}"></i><span class="who">${esc(e.by)}</span><span class="what">${esc(e.label)}${e.parts?.length > 1 ? ` <small>(${e.parts.join(', ')})</small>` : ''}</span><b>${e.total}</b></li>`).join('') || '<li class="empty">No rolls yet</li>';
  }
  function toast(html, kind = '', color) {
    const t = h(`<div class="toast ${kind}">${html}</div>`);
    if (color) t.style.setProperty('--c', color);
    $('#toasts', el).prepend(t);
    setTimeout(() => t.classList.add('out'), 4200);
    setTimeout(() => t.remove(), 4800);
  }
  renderPool();

  // ----- voice toggle -----
  const speakBtn = $('#speak', el);
  const setSpeak = (on) => {
    narrator.speakHere = on;
    speakBtn.textContent = on ? '🔊 Voice on' : '🔈 Voice off';
    speakBtn.classList.toggle('on', on);
  };
  speakBtn.onclick = () => { if (!narrator.speakHere) narrator.unlock(); setSpeak(!narrator.speakHere); };
  setSpeak(false);

  // ----- invite / QR -----
  const dlg = $('#qr', el);
  $('#invite', el).onclick = async () => {
    await QRCode.toCanvas($('#qrc', el), joinUrl, { width: 280, margin: 1, color: { dark: '#1a1410', light: '#f3e7c9' } });
    dlg.showModal();
  };
  $('#closeqr', el).onclick = () => dlg.close();
  $('#copy', el).onclick = async () => { await navigator.clipboard?.writeText(joinUrl); $('#copy', el).textContent = 'Copied!'; };

  if (!isDM) return;

  // ----- DM tools -----
  el.querySelectorAll('#tool button').forEach((b) => (b.onclick = () => {
    map.tool = b.dataset.tool;
    el.querySelectorAll('#tool button').forEach((x) => x.classList.toggle('on', x === b));
    stage.classList.toggle('painting', map.tool !== 'none');
  }));
  stage.classList.add('painting');
  $('#brush', el).oninput = (e) => (map.brush = Number(e.target.value));
  $('#revealAll', el).onclick = () => { map.setAll(1); net.send('fogall', { v: 1 }); saveDM(); };
  $('#coverAll', el).onclick = () => { map.setAll(0); net.send('fogall', { v: 0 }); saveDM(); };
  $('#newMap', el).onclick = () => {
    if (!confirm('Generate a new dungeon and cover it in fog?')) return;
    const spec = { kind: 'dungeon', seed: Math.floor(Math.random() * 1e9) };
    map.setMap(spec); map.setAll(0);
    net.send('map', spec); net.send('fogall', { v: 0 }); saveDM();
  };
  $('#mapUrlForm', el).onsubmit = (e) => {
    e.preventDefault();
    const url = $('#mapUrl', el).value.trim();
    if (!/^https?:\/\//.test(url)) return;
    const spec = { kind: 'url', url };
    map.setMap(spec); map.setAll(0);
    net.send('map', spec); net.send('fogall', { v: 0 }); saveDM();
  };

  // DM's own dice colour
  const markSw = () => el.querySelectorAll('.dm .sw').forEach((b) => b.classList.toggle('on', b.dataset.c === me.color));
  el.querySelectorAll('.dm .sw').forEach((b) => (b.onclick = () => { me.color = b.dataset.c; store.set('dmColor', me.color); net.updateMe({ color: me.color }); markSw(); }));
  markSw();

  // ----- narration -----
  const ctx = $('#ctx', el), status = $('#narrStatus', el);
  ctx.value = store.get(`ctx:${room}`, '');
  ctx.onchange = () => store.set(`ctx:${room}`, ctx.value);
  const settings = setupSettings(el, narrator);

  async function signLines(lines) {
    const r = await fetch('/api/narrate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines, password: settings.password() }) });
    if (!r.ok) throw new Error('Could not get the lines approved for the OpenAI voice');
    return (await r.json()).lines;
  }

  const perform = async (useAI) => {
    const text = $('#narr', el).value.trim();
    if (!text) return;
    if (!narrator.speakHere) { narrator.unlock(); setSpeak(true); }
    const ai = settings.ai(), voice = settings.voice();
    status.textContent = useAI ? `Writing the scene (${AI_PRESETS[ai.preset]?.label || 'AI'})…` : '';
    try {
      let lines = useAI ? await writeScene(ai, text, ctx.value, settings.password()) : castLines(parseScript(text)).map(cleanLine);
      if (voice.engine === 'openai' && lines.some((l) => !l.sig)) lines = await signLines(lines).catch((e) => { status.textContent = e.message; return lines; });
      if (!lines.length) throw new Error('The AI returned nothing to perform.');
      status.textContent = '';
      const n = { id: rid(6), lines, engine: voice.engine };
      net.send('narrate', n);
      narrator.perform(n);
    } catch (e) {
      status.textContent = e.message;
    }
  };
  $('#narrAI', el).onclick = () => perform(true);
  $('#narrSelf', el).onclick = () => perform(false);
  $('#narrStop', el).onclick = () => { narrator.stop(); net.send('stop', {}); status.textContent = ''; };
}

// ---------------- AI & voice settings (DM only, saved in this browser) ----------------
function settingsDialogHTML() {
  const opts = (o) => Object.entries(o).map(([k, v]) => `<option value="${k}">${esc(typeof v === 'string' ? v : v.label)}</option>`).join('');
  return `
  <dialog id="aiDlg" class="settings">
    <h2>AI &amp; voice settings</h2>
    <p class="hint">Saved only in this browser. API keys never go to the players.</p>
    <section>
      <h3>Story AI: who writes the narration</h3>
      <label>AI server<select id="aiPreset">${opts(AI_PRESETS)}</select></label>
      <div id="aiFields">
        <label>Server address<input id="aiBase" placeholder="https://… or http://localhost:…" spellcheck="false" /></label>
        <label id="aiKindWrap">API style<select id="aiKind"><option value="openai">OpenAI-compatible (/chat/completions)</option><option value="anthropic">Anthropic (/v1/messages)</option></select></label>
        <label id="aiKeyWrap">API key<input id="aiKey" type="password" autocomplete="off" placeholder="Paste your key" /></label>
        <label>Model<input id="aiModel" list="aiModels" placeholder="Test the connection to list models" spellcheck="false" /><datalist id="aiModels"></datalist></label>
      </div>
      <p class="hint" id="aiHelp"></p>
      <label id="pwWrap">Table password (if this site's server has one)<input id="pw" type="password" autocomplete="off" /></label>
      <div class="row wrap">
        <button class="btn ghost sm" id="aiList">Test connection &amp; list models</button>
        <button class="btn ghost sm" id="aiTest">Test model</button>
      </div>
      <p class="result" id="aiResult"></p>
    </section>
    <section>
      <h3>Voice: how this device speaks</h3>
      <label>Voice engine<select id="vEngine">${opts(VOICE_ENGINES)}</select></label>
      <div data-engine="kokoro">
        <label>Quality<select id="vQuality">
          <option value="auto">Best this computer can do</option>
          <option value="light">Light: smaller download, slower to speak</option>
        </select></label>
        <div class="row"><button class="btn ghost sm" id="vLoad">Download &amp; load voices</button><span class="hint" id="vGpu"></span></div>
        <div class="progress"><i id="vProg"></i></div>
      </div>
      <div data-engine="custom">
        <label>Speech server address<input id="vBase" placeholder="http://localhost:8880/v1" spellcheck="false" /></label>
        <label>API key (if needed)<input id="vKey" type="password" autocomplete="off" /></label>
        <label>Model<input id="vModel" placeholder="kokoro, tts-1, …" spellcheck="false" /></label>
        <label>Voice names the server uses<select id="vSet"><option value="kokoro">Kokoro names (af_bella, bm_george…)</option><option value="openai">OpenAI names (alloy, onyx…)</option></select></label>
        <div class="row"><button class="btn ghost sm" id="vTest">Test speech server</button></div>
      </div>
      <div data-engine="openai"><p class="hint">Uses OPENAI_API_KEY stored on this site's server. Players who turn their voice on hear it too. Each line costs a little.</p>
        <div class="row"><button class="btn ghost sm" id="vProbe">Check server</button></div></div>
      <div data-engine="browser"><p class="hint">Free and instant, but robotic. Always used as the backup.</p></div>
      <div class="row wrap"><label class="inline grow">Hear a voice<select id="vCast">${Object.entries(CAST).map(([k, v]) => `<option value="${k}">${esc(v.desc)}</option>`).join('')}</select></label>
        <button class="btn ghost sm" id="vPreview">▶ Play</button></div>
      <p class="result" id="vResult"></p>
    </section>
    <div class="row end"><button class="btn primary" id="aiClose">Done</button></div>
  </dialog>`;
}

function setupSettings(el, narrator) {
  const dlg = $('#aiDlg', el);
  let ai = { ...defaultAI(), ...store.get('aiCfg', {}) };
  let voice = { ...defaultVoice(), ...store.get('voiceCfg', {}) };
  let pw = store.get('tablePw', '');
  narrator.setVoice(voice);
  const f = (id) => $('#' + id, dlg);
  const result = (id, msg, ok) => { const r = f(id); r.textContent = msg; r.className = 'result ' + (ok === true ? 'ok' : ok === false ? 'bad' : ''); };

  const summary = () => {
    const a = AI_PRESETS[ai.preset]?.label || 'AI';
    $('#aiSummary', el).textContent = `${a.replace(/ \(.*\)/, '')}${ai.model && ai.kind !== 'server' ? ` · ${ai.model}` : ''} · ${voice.engine === 'kokoro' ? 'Kokoro voices' : voice.engine === 'openai' ? 'OpenAI voices' : voice.engine === 'custom' ? 'Custom voices' : 'Browser voices'}`;
  };
  const saveAI = () => { store.set('aiCfg', ai); summary(); };
  const saveVoice = () => { store.set('voiceCfg', voice); narrator.setVoice(voice); summary(); };

  function showAI() {
    const p = AI_PRESETS[ai.preset] || AI_PRESETS.server;
    f('aiPreset').value = ai.preset;
    f('aiFields').hidden = p.kind === 'server';
    f('pwWrap').hidden = p.kind !== 'server' && voice.engine !== 'openai';
    f('aiKindWrap').hidden = ai.preset !== 'custom';
    f('aiKeyWrap').hidden = p.key === false;
    f('aiBase').value = ai.base; f('aiKind').value = ai.kind; f('aiKey').value = ai.key; f('aiModel').value = ai.model;
    f('aiHelp').textContent = p.help || (p.kind === 'server' ? 'Uses the API key stored on this site (ANTHROPIC_API_KEY). Players never see it.' : 'Called straight from this browser with your key.');
  }
  f('aiPreset').onchange = (e) => {
    const p = AI_PRESETS[e.target.value];
    const keepKey = ai.preset === e.target.value ? ai.key : '';
    ai = { preset: e.target.value, kind: p.kind, base: p.base || '', key: keepKey, model: p.model || '' };
    f('aiModels').innerHTML = '';
    result('aiResult', '');
    showAI(); saveAI();
  };
  for (const [id, k] of [['aiBase', 'base'], ['aiKind', 'kind'], ['aiKey', 'key'], ['aiModel', 'model']]) f(id).onchange = (e) => { ai[k] = e.target.value.trim(); saveAI(); };
  f('pw').value = pw;
  f('pw').onchange = (e) => { pw = e.target.value; store.set('tablePw', pw); };

  f('aiList').onclick = async () => {
    result('aiResult', 'Connecting…');
    try {
      const { models, note } = await listModels(ai);
      f('aiModels').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
      if (!ai.model && models.length && ai.kind !== 'server') { ai.model = models[0]; f('aiModel').value = ai.model; saveAI(); }
      result('aiResult', note + (models.length > 1 && ai.kind !== 'server' ? ' Click the Model box to pick one.' : ''), true);
    } catch (e) { result('aiResult', e.message, false); }
  };
  f('aiTest').onclick = async () => {
    result('aiResult', 'Asking the model…');
    try { const { reply, ms } = await testModel(ai, pw); result('aiResult', `Model answered "${reply}" in ${(ms / 1000).toFixed(1)} s.`, true); }
    catch (e) { result('aiResult', e.message, false); }
  };

  function showVoice() {
    f('vEngine').value = voice.engine;
    dlg.querySelectorAll('[data-engine]').forEach((d) => (d.hidden = d.dataset.engine !== voice.engine));
    f('vQuality').value = voice.quality;
    f('vBase').value = voice.base; f('vKey').value = voice.key; f('vModel').value = voice.model; f('vSet').value = voice.voiceSet;
    f('pwWrap').hidden = ai.kind !== 'server' && voice.engine !== 'openai';
  }
  f('vEngine').onchange = (e) => { voice.engine = e.target.value; result('vResult', ''); showVoice(); saveVoice(); };
  for (const [id, k] of [['vQuality', 'quality'], ['vBase', 'base'], ['vKey', 'key'], ['vModel', 'model'], ['vSet', 'voiceSet']]) f(id).onchange = (e) => { voice[k] = e.target.value.trim(); saveVoice(); };
  hasWebGPU().then((g) => (f('vGpu').textContent = g ? 'This computer supports WebGPU: fast voices.' : 'No WebGPU here: voices will be slower.'));

  narrator.kokoro.onProgress = ({ loaded, total }) => {
    f('vProg').style.width = `${Math.round((loaded / total) * 100)}%`;
    result('vResult', `Downloading voice model… ${(loaded / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`);
  };
  f('vLoad').onclick = async () => {
    result('vResult', 'Starting…');
    try {
      const info = await narrator.kokoro.load(voice.quality);
      f('vProg').style.width = '100%';
      result('vResult', `Kokoro is ready (${info.device === 'webgpu' ? 'WebGPU, high quality' : 'CPU, light model'}). It's cached for next time.`, true);
    } catch (e) { result('vResult', `Couldn't load Kokoro: ${e.message}`, false); }
  };
  f('vTest').onclick = async () => {
    result('vResult', 'Testing…');
    narrator.unlock();
    try {
      const { CustomEngine } = await import('./voice.js');
      result('vResult', await new CustomEngine(voice, narrator.speaker).test(), true);
    } catch (e) { result('vResult', e.message, false); }
  };
  f('vProbe').onclick = async () => {
    const ok = await probeServerVoice();
    result('vResult', ok ? 'The server has an OpenAI key. Voices are ready.' : "This site's server has no OPENAI_API_KEY, so browser voices will be used.", ok);
  };
  f('vPreview').onclick = async () => {
    narrator.unlock();
    result('vResult', voice.engine === 'kokoro' && !narrator.kokoro.info ? 'Loading Kokoro first (one-time download)…' : 'Playing…');
    try {
      let sign;
      if (voice.engine === 'openai') sign = async (lines) => {
        const r = await fetch('/api/narrate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines, password: pw }) });
        return r.ok ? (await r.json()).lines : lines;
      };
      await narrator.preview(f('vCast').value, sign);
      result('vResult', '');
    } catch (e) { result('vResult', e.message, false); }
  };

  $('#aiOpen', el).onclick = () => { showAI(); showVoice(); dlg.showModal(); };
  f('aiClose').onclick = () => dlg.close();
  showAI(); showVoice(); summary();
  return { ai: () => ai, voice: () => voice, password: () => pw };
}
