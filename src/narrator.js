// Plays narration: captions on every screen, voices on screens that have "voice on".
// The DM's device is the main speaker and uses the DM's chosen voice engine (Kokoro by default).
// As it starts each line it tells everyone, so players' captions follow the DM's audio.
// Players who turn voice on hear the OpenAI server voice when the DM uses it, otherwise browser voices.
import { CAST } from './cast.js';
import { Speaker, KokoroEngine, CustomEngine, defaultVoice } from './voice.js';

// tiny silent WAV, played on a tap to unlock audio on phones
const SILENT = (() => {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
  const w = (o, t) => [...t].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
  let s = ''; b.forEach((x) => (s += String.fromCharCode(x)));
  return 'data:audio/wav;base64,' + btoa(s);
})();

let serverVoice;
export async function probeServerVoice() {
  if (serverVoice !== undefined) return serverVoice;
  try { serverVoice = (await fetch('/api/tts?probe=1')).status === 204; } catch { serverVoice = false; }
  return serverVoice;
}

export function parseScript(text) {
  const lines = [];
  for (const raw of text.split(/\n+/)) {
    const t = raw.trim();
    if (!t) continue;
    const m = t.match(/^([A-Z][\w' .-]{0,30}):\s*(.+)$/);
    const speaker = m ? m[1].trim() : 'Narrator';
    const body = m ? m[2] : t;
    const prev = lines[lines.length - 1];
    if (prev && prev.speaker === speaker) prev.text += ' ' + body;
    else lines.push({ speaker, text: body });
  }
  return lines;
}

const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
const CHARACTER_VOICES = Object.keys(CAST).filter((k) => k !== 'narrator' && k !== 'storyteller');
/** Give typed-script characters a cast voice (stable per name). */
export function castLines(lines) {
  return lines.map((l) => ({
    ...l,
    voice: l.voice || (l.speaker === 'Narrator' ? 'narrator' : CHARACTER_VOICES[hash(l.speaker) % CHARACTER_VOICES.length]),
    style: l.style || (l.speaker === 'Narrator' ? 'A warm, dramatic fantasy storyteller.' : `Speak in character as ${l.speaker}.`),
  }));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readTime = (text) => 1200 + text.split(/\s+/).length * 330;

export class Narrator {
  constructor({ captionEl, onLine, onStatus }) {
    this.captionEl = captionEl;
    this.onLine = onLine;        // DM: tell everyone which line is playing
    this.onStatus = onStatus;
    this.speakHere = false;
    this.voice = defaultVoice();
    this.speaker = new Speaker();
    this.audio = new Audio();
    this.kokoro = new KokoroEngine();
    this.token = 0;
    this.current = null;         // players: { id, lines }
  }

  setVoice(cfg) { this.voice = { ...defaultVoice(), ...cfg }; }

  /** call from a tap so phones allow audio */
  unlock() {
    this.audio.src = SILENT;
    this.audio.play().catch(() => {});
    this.speaker.ensure();
    if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
  }

  stop() {
    this.token++;
    this.audio.pause();
    this.speaker.stop();
    this.kokoro.cancelAll();
    this.custom?.cancelAll();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.captionEl.classList.remove('show');
  }

  // ---------- DM device ----------
  /** DM plays a narration it just created. */
  async perform(n) {
    this.stop();
    const my = this.token;
    const engine = this.speakHere ? this.voice.engine : 'silent';
    const show = (i) => { if (my !== this.token) return; this.showCaption(n.lines[i]); this.onLine?.(n.id, i); };
    try {
      if (engine === 'kokoro' || engine === 'custom') await this.performStreamed(n, engine, my, show);
      else {
        for (let i = 0; i < n.lines.length; i++) {
          if (my !== this.token) return;
          show(i);
          await this.speakOne(n.lines[i], engine);
          await wait(250);
        }
      }
    } catch (e) {
      if (my !== this.token) return;
      this.onStatus?.(`${e.message} Using browser voices instead.`);
      for (let i = 0; i < n.lines.length; i++) { if (my !== this.token) return; show(i); await this.speakBrowser(n.lines[i]); }
    }
    this.hideLater(my);
  }

  async performStreamed(n, engine, my, show) {
    let eng;
    if (engine === 'kokoro') {
      if (!this.kokoro.info) this.onStatus?.('Loading the Kokoro voice model…');
      await this.kokoro.load(this.voice.quality);
      eng = this.kokoro;
    } else {
      this.custom = new CustomEngine(this.voice, this.speaker);
      eng = this.custom;
    }
    if (my !== this.token) return;
    this.onStatus?.('');
    const sp = this.speaker;
    sp.ensure();
    sp.next = 0;
    const jobs = n.lines.map((l) => eng.request(l)); // generation runs ahead of playback
    for (let i = 0; i < jobs.length; i++) {
      let first = true;
      for await (const c of jobs[i]) {
        if (my !== this.token) return;
        const at = c.buffer ? sp.queue(c.buffer) : sp.pcm(c.samples, c.rate);
        if (first) { first = false; setTimeout(() => show(i), Math.max(0, (at - sp.ctx.currentTime) * 1000)); }
      }
      if (first) setTimeout(() => show(i), Math.max(0, (sp.next - sp.ctx.currentTime) * 1000)); // empty line
      sp.gap(0.3);
    }
    await sp.drained();
  }

  async speakOne(line, engine) {
    if (engine === 'openai' && line.sig) return this.playServer(line).catch(() => this.speakBrowser(line));
    if (engine === 'browser' || engine === 'openai') return this.speakBrowser(line);
    return wait(readTime(line.text)); // silent: just give people time to read
  }

  // ---------- players ----------
  /** A narration arrived from the DM. */
  async receive(n) {
    this.stop();
    this.current = n;
    if (!this.speakHere) return; // captions follow the DM's 'line' messages
    const my = this.token;
    const engine = n.engine === 'openai' && (await probeServerVoice()) ? 'openai' : 'browser';
    for (const line of n.lines) {
      if (my !== this.token) return;
      this.showCaption(line);
      await this.speakOne(line, engine);
      await wait(250);
    }
    this.hideLater(my);
  }
  /** The DM's device started line i. */
  lineStarted(id, i) {
    if (this.speakHere || !this.current || this.current.id !== id) return;
    const line = this.current.lines[i];
    if (!line) return;
    this.showCaption(line);
    clearTimeout(this.hideTimer);
    const my = this.token;
    if (i === this.current.lines.length - 1) this.hideTimer = setTimeout(() => my === this.token && this.captionEl.classList.remove('show'), readTime(line.text) + 1500);
  }

  // ---------- shared ----------
  hideLater(my) { setTimeout(() => { if (my === this.token) this.captionEl.classList.remove('show'); }, 2500); }

  showCaption(line) {
    const el = this.captionEl;
    el.innerHTML = '';
    const who = document.createElement('div'); who.className = 'who'; who.textContent = line.speaker;
    const what = document.createElement('div'); what.className = 'what'; what.textContent = line.text;
    el.append(who, what);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  playServer(line) {
    const qs = new URLSearchParams({ text: line.text, voice: line.voice, style: line.style || '', sig: line.sig });
    return new Promise((resolve, reject) => {
      const a = this.audio;
      a.onended = () => { a.onended = a.onerror = null; resolve(); };
      a.onerror = () => { a.onended = a.onerror = null; reject(new Error('voice failed')); };
      a.src = `/api/tts?${qs}`;
      a.play().catch(reject);
    });
  }

  speakBrowser(line) {
    if (!('speechSynthesis' in window)) return wait(readTime(line.text));
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(line.text);
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
      const h = hash(line.voice || line.speaker);
      const narr = (line.voice || 'narrator') === 'narrator';
      if (voices.length) u.voice = narr ? voices.find((v) => /daniel|george|male|uk/i.test(v.name)) || voices[0] : voices[h % voices.length];
      const c = CAST[line.voice] || CAST.narrator;
      u.pitch = narr ? 0.85 : 0.7 + (h % 7) / 10;
      u.rate = c.speed * 0.98;
      u.onend = u.onerror = () => resolve();
      setTimeout(resolve, readTime(line.text) * 3); // never hang if the browser drops the event
      speechSynthesis.speak(u);
    });
  }

  /** Settings: play one cast voice so the DM can hear it. sign() gets lines approved for the OpenAI voice. */
  async preview(castId, sign) {
    this.stop();
    const my = this.token;
    let line = cleanPreview(castId);
    const engine = this.voice.engine;
    if (engine === 'kokoro' || engine === 'custom') return this.performStreamed({ lines: [line] }, engine, my, () => {});
    if (engine === 'openai' && sign) line = (await sign([line]))[0];
    return this.speakOne(line, engine);
  }
}

function cleanPreview(castId) {
  const text = castId === 'narrator' || castId === 'storyteller'
    ? 'The torchlight flickers as you step into the crypt. Something stirs in the dark.'
    : 'Well met, travellers. What brings you to these parts?';
  return { speaker: castId, voice: castId, style: CAST[castId]?.desc || '', text };
}
