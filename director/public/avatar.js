// The AI Director's face (Roly's avatar kit, 29 Nov 2026; the 3D head of 30 Nov in face3d.js, these pictures
// where it cannot run): the same file in the D&D Director, the Skeleton (and
// the template and every system made from it) and the Osmotic Expanse v3 Director, like flair.js.
//
// One face per screen, made once and moved into the screen's slot after each render (the pictures stay
// loaded). Each screen drives its own face from what it already has: its own voice (the browser's, word by word,
// or the speech server's audio), the Director thinking, and the story's new lines for a mood. Nothing extra goes
// over the network. Pictures: /avatar/full (440px, the table) and /avatar/mobile (220px, phones and the host).
//
//   const face = createFace({ tier: 'mobile' })   el: the face; place(slot) moves it in
//   face.think(on)                                the Director is working on its turn (a pulsing ring)
//   face.speak(text, { audio })                   talking: the mouth follows the words; audio: the speech
//                                                 server's clip playing (timed from its own clock), else an
//                                                 estimate; face.word() for each word the browser voice reports
//   face.quiet()                                  the voice stopped: listening, then idle
//   face.mime(text)                               no voice on this screen: the mouth moves for the narration
//   face.react(texts)                             new lines of the story: a mood for a moment (a fight, a
//                                                 natural 20, a fumble, a death, a quest done)
// Colours are the screen's own (--warn-c thinking, --accent talking), so the Colours tab changes them; with the
// Effects setting Off (.fx-off on the body) or reduced motion the ring stays still and there is no blinking,
// glancing or whistling.

import { createFace3D, webglOk, AVATARS, AVATAR_IDS } from './face3d.js';

const POSES = ['idle', 'listening', 'eyesClosed', 'angry', 'surprised', 'happy', 'alarmed', 'lookLeft', 'lookRight', 'prayToGod', 'facepalm', 'grimacing', 'eyebrowRaised', 'whistling'];
// The six mouths, by how open they are: shut, lip on teeth, teeth together, open, wide, widest.
const TALK = [['talk_0', 0], ['talk_1', 0.15], ['talk_narrow', 0.27], ['talk_2', 0.4], ['talk_3', 0.7], ['talk_4', 1]];
const SHAPE = { closed: 0, slight: 0.15, narrow: 0.27, mid: 0.4, wide: 0.7, max: 1 };
// The story's moments that show on the face (the words of the three Directors' Engines).
const MOODS = [
  ['prayToGod', /\b(dies|is dead|has died|is slain|dissolves for good|lost for good|killed)\b/i],
  ['alarmed', /\b(roll initiative|a fight!|initiative order|combat begins|the fight (?:starts|begins)|pulse war (?:begins|starts)|ambush|is down\b|falls unconscious)/i],
  ['surprised', /\b(natural 20|critical hit|a critical|gleam|flawless|surge)\b/i],
  ['facepalm', /\b(natural 1\b|fumble|botch|snag)\b/i],
  ['happy', /\b(quest complete|the fight is over|victory|reaches level|levels? up|is ready to grow|ready to level)\b/i],
  ['angry', /\b(roars|snarls|is enraged|furious|rages)\b/i],
  ['grimacing', /\b(takes \d+\b[^.]{0,20}damage|loses \d+ (?:segments|health|hp)|is wounded|is poisoned)/i],
  ['eyebrowRaised', /\b(insight|deception|suspicious|a lie\b|lying|sleight of hand|investigation)\b/i],
  ['whistling', /\b(short rest|long rest|rests? for|hours? pass|time passes|the day ends|ends? the day|reconstitution)\b/i],
];
const MOOD_MS = 2800;
const fxOn = () => !document.body.classList.contains('fx-off') && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

export function moodOf(text) {
  for (const [mood, re] of MOODS) if (re.test(String(text || ''))) return mood;
  return '';
}
// The words of a line and when each starts and ends (seconds), spread over a length of time by their size.
export function wordTimes(text, seconds) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const weight = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 1 + (/[.!?;:,]$/.test(w) ? 3 : 0));
  const total = weight.reduce((a, b) => a + b, 0);
  let t = 0;
  return words.map((w, i) => { const len = (weight[i] / total) * seconds; const seg = { word: w, start: t, end: t + len * 0.78 }; t += len; return seg; });
}
// The mouth for each sound of a word, read from its spelling (the voices give words, not sounds): shut for
// m, b and p, lip on teeth for f and v, teeth together for most consonants and the round vowels (o, u, oo, ow),
// open for e and i, wide for a; the widest on a shouted word. Repeats run together.
const PAIRS = { th: 'narrow', sh: 'narrow', ch: 'narrow', ng: 'narrow', ck: 'narrow', gh: 'narrow', wh: 'narrow', ph: 'slight',
  oo: 'narrow', ou: 'narrow', ow: 'narrow', oa: 'narrow', oi: 'narrow', oy: 'narrow', ue: 'narrow', ui: 'narrow',
  ee: 'mid', ea: 'mid', ie: 'mid', ei: 'mid', ey: 'mid', ay: 'wide', ai: 'wide', aw: 'wide', au: 'wide' };
const letterShape = (c) => ('mbp'.includes(c) ? 'closed' : 'fv'.includes(c) ? 'slight' : 'ou'.includes(c) ? 'narrow' : c === 'a' ? 'wide' : 'eiy'.includes(c) ? 'mid' : 'narrow');
export function mouthShapes(word) {
  const raw = String(word || '');
  let w = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length > 3 && w.endsWith('e') && !/[aeiouy]e$/.test(w)) w = w.slice(0, -1); // a silent e
  const out = [];
  for (let i = 0; i < w.length;) {
    let s = PAIRS[w.slice(i, i + 2)]; let n = 2;
    if (!s) { s = letterShape(w[i]); n = 1; }
    if (s === 'wide' && raw.includes('!')) s = 'max';
    if (out[out.length - 1] !== SHAPE[s]) out.push(SHAPE[s]);
    i += n;
  }
  return out.length ? out : [SHAPE.mid];
}

// About how long a voice takes to say a line (2.6 words a second, a pause at each full stop).
export const sayTime = (text) => { const w = String(text || '').split(/\s+/).filter(Boolean).length; return Math.max(0.8, w / 2.6 + (String(text).match(/[.!?]/g) || []).length * 0.25); };

// The Director's face (30 Nov 2026): the 3D head (face3d.js) where the browser can draw it, else the pictures.
// One object for the screen either way; if the head fails to load, the pictures take its place in the slot.
// use(id) changes the face for the whole game (the host picks it, state.face): one of the heads, or 'pictures'.
export const FACES = [...AVATAR_IDS.map((id) => [id, AVATARS[id].name]), ['pictures', 'Gorilla (pictures)']];
export const faceOf = (s) => (s && FACES.some(([id]) => id === s.face) ? s.face : 'man');
export function createFace(opts = {}) {
  const can3d = typeof document !== 'undefined' && webglOk();
  let who = opts.style === 'pictures' ? 'pictures' : AVATARS[opts.avatar] ? opts.avatar : 'man';
  let failed = !can3d;
  let thinking = false;
  let impl = null;
  const api = {
    el: null,
    place(slot) { impl.place(slot); api.el = impl.el; },
    think(on) { thinking = !!on; impl.think(on); },
    speak(text, o) { impl.speak(text, o); },
    word(len, from) { impl.word(len, from); },
    quiet() { impl.quiet(); },
    mime(text) { impl.mime(text); },
    react(texts) { return impl.three3d ? impl.react(texts, moodOf) : impl.react(texts); },
    set(s) { impl.set(s); },
    use(id) {
      if (!id || id === who || !FACES.some(([f]) => f === id)) return;
      who = id;
      if (id === 'pictures') { if (impl.three3d) swap(createSpriteFace(opts)); return; }
      if (failed) return;
      if (impl.three3d) impl.use(id); else swap(make3d());
    },
    get avatar() { return who; },
    get state() { return impl.state; },
    destroy() { impl.destroy(); },
  };
  // The new face takes the old one's place in its slot, thinking if the Director still is.
  function swap(next) {
    const old = impl;
    impl = next;
    const slot = old.el.parentNode;
    if (slot) old.el.replaceWith(impl.el);
    api.el = impl.el;
    impl.think(thinking);
    if (slot) impl.place(slot);
    old.destroy();
  }
  function make3d() { return createFace3D({ ...opts, avatar: who, onFail: () => { failed = true; swap(createSpriteFace(opts)); } }); }
  impl = !failed && who !== 'pictures' ? make3d() : createSpriteFace(opts);
  api.el = impl.el;
  return api;
}

// The browser tab's icon: one letter for the screen (D Director, T Table, P Player), drawn in the theme's colours.
const TAB_LETTER = { host: 'D', table: 'T', player: 'P' };
export function setTabIcon(role) {
  const letter = TAB_LETTER[role];
  if (!letter || typeof document === 'undefined') return;
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => (css.getPropertyValue(name).trim() || fallback);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="1.5" y="1.5" width="29" height="29" rx="7" fill="${v('--panel', '#1a1d24')}" stroke="${v('--accent', '#7aa2f7')}" stroke-width="3"/><text x="16" y="23" font-size="20" font-weight="700" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" fill="${v('--accent', '#7aa2f7')}">${letter}</text></svg>`;
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/svg+xml';
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// The pictures' face (Roly's gorilla): used where the 3D head cannot run (no WebGL) or would not load.
function createSpriteFace({ tier = 'mobile', base = '/avatar' } = {}) {
  const el = document.createElement('div');
  el.className = 'dface idle';
  el.setAttribute('aria-hidden', 'true');
  const img = (name) => `<img data-p="${name}" src="${base}/${tier}/${name}.webp" alt="" draggable="false" decoding="async">`;
  el.innerHTML = `<div class="dface-ring"></div>${POSES.map(img).join('')}${TALK.map(([n]) => img(n)).join('')}`;
  const pic = (name) => el.querySelector(`img[data-p="${name}"]`);
  const all = [...el.querySelectorAll('img')];

  let state = 'idle';          // idle | thinking | talking | listening
  let mood = '';               // a moment's mood over the state
  let moodTimer = null; let listenTimer = null; let blinkTimer = null; let glanceTimer = null;
  let raf = 0; let speech = null; // the talking: { times, start, audio, boundary }
  let thinking = false;

  // A new face goes on top of the old one and fades in; the old one stays whole underneath until it is
  // covered (avatar.css), so a change of face never shows the panel through it.
  let z = 10;
  function show(name) {
    for (const i of all) {
      if (i.dataset.p !== name) { i.classList.remove('on'); continue; }
      if (!i.classList.contains('on')) { i.style.zIndex = String(++z); i.classList.add('on'); }
    }
  }
  // The jaw, 0 (shut) to 1 (wide): the nearer-shut of the two nearest mouths, whole, with the more open one on
  // top of it as much as the jaw is between them.
  let jawBase = 0;
  function jaw(v) {
    v = Math.max(0, Math.min(1, v));
    let lo = TALK[0]; let hi = TALK[TALK.length - 1];
    for (let i = 0; i < TALK.length - 1; i++) if (v >= TALK[i][1] && v <= TALK[i + 1][1]) { lo = TALK[i]; hi = TALK[i + 1]; break; }
    const t = (v - lo[1]) / ((hi[1] - lo[1]) || 1);
    if (!jawBase) jawBase = (z += 10);
    const a = pic(lo[0]); const b = pic(hi[0]);
    for (const i of all) if (i !== a && i !== b) { i.classList.remove('on'); i.style.opacity = ''; }
    a.classList.add('on'); a.style.opacity = '1'; a.style.zIndex = String(jawBase);
    if (b !== a) { b.classList.add('on'); b.style.opacity = String(t); b.style.zIndex = String(jawBase + 1); }
  }
  function clearJaw() { for (const [n] of TALK) pic(n).style.opacity = ''; }
  function draw() {
    el.className = `dface ${state}${mood && state !== 'talking' ? ` mood m-${mood}` : ''}`;
    if (state === 'talking') return; // the mouth draws itself
    jawBase = 0;
    clearJaw();
    show(mood || (state === 'listening' ? 'listening' : 'idle'));
  }
  function set(s) { state = s; draw(); }

  // ---- talking -----------------------------------------------------------------------------------------
  function tick() {
    raf = 0;
    if (!speech) return;
    const now = speech.audio && !speech.audio.paused && Number.isFinite(speech.audio.currentTime) ? speech.audio.currentTime : (performance.now() - speech.start) / 1000;
    if (speech.audio && Number.isFinite(speech.audio.duration) && speech.audio.duration > 0 && !speech.timed) { speech.times = wordTimes(speech.text, speech.audio.duration); speech.timed = true; }
    if (speech.boundary) {
      const t = performance.now(); const w = speech.said;
      jaw(w && t < w.till ? at(w.shapes, (t - w.from) / (w.till - w.from)) : 0.05);
    } else {
      const seg = speech.times.find((s) => now >= s.start && now < s.end);
      if (seg) { seg.shapes = seg.shapes || mouthShapes(seg.word); jaw(at(seg.shapes, (now - seg.start) / (seg.end - seg.start))); } else jaw(0.05);
      if (!speech.audio && now > (speech.times.length ? speech.times[speech.times.length - 1].end + 0.3 : 0)) { speech = null; afterSpeech(); return; }
    }
    raf = requestAnimationFrame(tick);
  }
  const at = (shapes, f) => shapes[Math.min(shapes.length - 1, Math.max(0, Math.floor(f * shapes.length)))];
  function stopTalk() { if (raf) cancelAnimationFrame(raf); raf = 0; speech = null; }
  function afterSpeech() {
    clearTimeout(listenTimer);
    set(thinking ? 'thinking' : 'listening');
    if (!thinking) listenTimer = setTimeout(() => { if (state === 'listening') set('idle'); }, 9000);
  }
  function speak(text, { audio = null } = {}) {
    clearTimeout(listenTimer);
    stopTalk();
    mood = ''; clearTimeout(moodTimer);
    speech = { text, audio, start: performance.now(), times: wordTimes(text, sayTime(text)), boundary: false, said: null };
    set('talking');
    raf = requestAnimationFrame(tick);
  }
  // A word the browser's voice has reached (its length, and where it starts in the line): from then on its
  // words move the mouth, not the estimate.
  function word(len = 4, from = -1) {
    if (!speech) speak('');
    speech.boundary = true;
    const text = from >= 0 ? (speech.text.slice(from).match(/^\S+/) || [''])[0] : '';
    const t = performance.now();
    speech.said = { from: t, till: t + Math.min(520, 90 + (text.length || len) * 55), shapes: text ? mouthShapes(text) : [SHAPE.mid, SHAPE.wide, SHAPE.narrow].slice(0, Math.max(1, Math.min(3, Math.round(len / 2)))) };
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function quiet() { stopTalk(); afterSpeech(); }
  // No voice on this screen: the mouth still moves for the narration, at a voice's pace.
  function mime(text) { speak(text); }

  // ---- thinking, moods ---------------------------------------------------------------------------------
  function think(on) {
    thinking = !!on;
    if (state === 'talking') return;
    if (thinking) { clearTimeout(listenTimer); set('thinking'); } else if (state === 'thinking') set('listening');
    if (!thinking && state === 'listening') { clearTimeout(listenTimer); listenTimer = setTimeout(() => { if (state === 'listening') set('idle'); }, 9000); }
  }
  function react(texts) {
    let m = '';
    for (const t of [].concat(texts || [])) { const x = moodOf(t); if (x) { m = x; break; } }
    if (!m || state === 'talking') return '';
    mood = m; draw();
    clearTimeout(moodTimer);
    moodTimer = setTimeout(() => { mood = ''; draw(); }, MOOD_MS);
    return m;
  }

  // ---- life: a blink now and then, a glance or a whistle when idle -----------------------------------------------
  function blink() {
    clearTimeout(blinkTimer);
    blinkTimer = setTimeout(() => {
      if (fxOn() && !mood && (state === 'idle' || state === 'listening' || state === 'thinking')) {
        // Shut eyes laid over the face for a moment; the face underneath stays as it is.
        const e = pic('eyesClosed'); e.style.zIndex = String(++z); e.classList.add('on');
        setTimeout(() => e.classList.remove('on'), 150);
      }
      blink();
    }, 2600 + Math.random() * 3800);
  }
  function glance() {
    clearTimeout(glanceTimer);
    glanceTimer = setTimeout(() => {
      if (fxOn() && state === 'idle' && !mood) {
        const r = Math.random(); const g = r < 0.2 ? 'whistling' : r < 0.6 ? 'lookLeft' : 'lookRight';
        show(g); setTimeout(() => { if (state === 'idle' && !mood) draw(); }, g === 'whistling' ? 2400 : 1200);
      }
      glance();
    }, 14000 + Math.random() * 16000);
  }
  draw(); blink(); glance();

  return {
    el,
    place(slot) { if (slot && el.parentNode !== slot) slot.appendChild(el); },
    think, speak, word, quiet, mime, react, set,
    get state() { return mood || state; },
    destroy() { stopTalk(); for (const t of [moodTimer, listenTimer, blinkTimer, glanceTimer]) clearTimeout(t); el.remove(); },
  };
}
