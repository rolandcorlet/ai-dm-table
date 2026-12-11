// Voice engines for the DM's device.
//   kokoro  - free, runs in this browser (default)
//   openai  - premium, streamed from this site's server with the server's OpenAI key
//   custom  - any OpenAI-compatible speech server (e.g. Kokoro-FastAPI on your own computer) with your own key
//   browser - the browser's built-in voices (always available, lowest quality)
import { CAST } from './cast.js';

export const VOICE_ENGINES = {
  kokoro: 'Kokoro: free, runs on this computer',
  openai: "OpenAI: premium, uses this site's server key",
  custom: 'Custom speech server (OpenAI-compatible)',
  browser: "Browser's built-in voices",
};

export function defaultVoice() {
  return { engine: 'kokoro', quality: 'auto', base: 'http://localhost:8880/v1', key: '', model: 'kokoro', voiceSet: 'kokoro' };
}

// ---------- audio output shared by kokoro + custom ----------
export class Speaker {
  constructor() { this.ctx = null; this.sources = new Set(); this.next = 0; }
  ensure() {
    this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  /** queue a buffer right after whatever is already queued; returns its start time */
  queue(buf) {
    const ctx = this.ensure();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + 0.05, this.next);
    src.start(at);
    this.next = at + buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
    return at;
  }
  pcm(samples, rate) {
    const ctx = this.ensure();
    const buf = ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    return this.queue(buf);
  }
  gap(sec) { if (this.ctx) this.next = Math.max(this.next, this.ctx.currentTime) + sec; }
  /** resolves when everything queued so far has played */
  drained() {
    if (!this.ctx) return Promise.resolve();
    const left = this.next - this.ctx.currentTime;
    return new Promise((r) => setTimeout(r, Math.max(0, left * 1000)));
  }
  stop() {
    for (const s of this.sources) { try { s.stop(); } catch {} }
    this.sources.clear();
    this.next = 0;
  }
}

// A request for one line of audio; chunks arrive over time.
class Job {
  constructor() { this.chunks = []; this.done = false; this.error = null; this.waiters = []; }
  push(c) { this.chunks.push(c); this.wake(); }
  finish(err) { this.done = true; this.error = err || null; this.wake(); }
  wake() { this.waiters.splice(0).forEach((w) => w()); }
  async *[Symbol.asyncIterator]() {
    let i = 0;
    for (;;) {
      if (i < this.chunks.length) { yield this.chunks[i++]; continue; }
      if (this.done) { if (this.error) throw this.error; return; }
      // never hang a scene on a stuck voice: give up after 30 s without new audio
      const ok = await Promise.race([new Promise((r) => this.waiters.push(() => r(true))), new Promise((r) => setTimeout(() => r(false), 30000))]);
      if (!ok && i >= this.chunks.length && !this.done) throw new Error('The voice engine stopped responding.');
    }
  }
}

// ---------- Kokoro ----------
export async function hasWebGPU() {
  try { return Boolean(navigator.gpu && (await navigator.gpu.requestAdapter())); } catch { return false; }
}

export class KokoroEngine {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.jobs = new Map();
    this.onProgress = null;
    this.seq = 0;
  }
  /** quality: auto | high | light. Downloads the model the first time, then the browser caches it. */
  load(quality = 'auto') {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const gpu = await hasWebGPU();
      const device = gpu && quality !== 'light' ? 'webgpu' : 'wasm';
      const dtype = device === 'webgpu' ? 'fp32' : 'q8';
      this.worker = new Worker(new URL('./kokoro.worker.js', import.meta.url), { type: 'module' });
      const files = {};
      await new Promise((resolve, reject) => {
        this.worker.onmessage = ({ data: m }) => {
          if (m.type === 'progress') {
            files[m.file] = m;
            const all = Object.values(files);
            const loaded = all.reduce((s, f) => s + f.loaded, 0), total = all.reduce((s, f) => s + f.total, 0);
            this.onProgress?.({ loaded, total });
          } else if (m.type === 'ready') { this.info = { device, dtype }; resolve(); this.worker.onmessage = (e) => this.route(e.data); }
          else if (m.type === 'error') reject(new Error(m.message));
        };
        this.worker.postMessage({ type: 'load', device, dtype });
      });
      return this.info;
    })().catch((e) => { this.ready = null; this.worker?.terminate(); throw e; });
    return this.ready;
  }
  route(m) {
    const job = this.jobs.get(m.id);
    if (!job) return;
    if (m.type === 'chunk') job.push({ samples: m.samples, rate: m.rate });
    else if (m.type === 'done') { job.finish(); this.jobs.delete(m.id); }
    else if (m.type === 'error') { job.finish(new Error(m.message)); this.jobs.delete(m.id); }
  }
  request(line) {
    const cast = CAST[line.voice] || CAST.narrator;
    const id = ++this.seq, job = new Job();
    this.jobs.set(id, job);
    job.id = id;
    this.worker.postMessage({ type: 'speak', id, text: line.text, voice: cast.kokoro, speed: cast.speed });
    return job;
  }
  /** One piece of text in a named Kokoro voice (no cast lookup). */
  requestRaw(text, voice, speed = 1) {
    const id = ++this.seq, job = new Job();
    this.jobs.set(id, job);
    this.worker.postMessage({ type: 'speak', id, text, voice, speed });
    return job;
  }
  cancelAll() {
    if (!this.worker) return;
    this.worker.postMessage({ type: 'cancel', ids: [...this.jobs.keys()] });
    for (const j of this.jobs.values()) j.finish();
    this.jobs.clear();
  }
}

// ---------- custom OpenAI-compatible speech server ----------
const trim = (u) => String(u || '').replace(/\/+$/, '');
export class CustomEngine {
  constructor(cfg, speaker) { this.cfg = cfg; this.speaker = speaker; this.chain = Promise.resolve(); }
  voiceFor(line) { const c = CAST[line.voice] || CAST.narrator; return this.cfg.voiceSet === 'openai' ? c.openai : c.kokoro; }
  async synth(text, voice, speed) {
    const h = { 'content-type': 'application/json' };
    if (this.cfg.key) h.authorization = `Bearer ${this.cfg.key}`;
    let r;
    try {
      r = await fetch(`${trim(this.cfg.base)}/audio/speech`, {
        method: 'POST', headers: h,
        body: JSON.stringify({ model: this.cfg.model || 'tts-1', voice, input: text, speed, response_format: 'mp3' }),
      });
    } catch { throw new Error(`Couldn't reach the speech server at ${this.cfg.base}. Is it running, and does it allow this site (CORS)?`); }
    if (!r.ok) throw new Error(`Speech server answered ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
    return this.speaker.ensure().decodeAudioData(await r.arrayBuffer());
  }
  request(line) {
    const job = new Job();
    const c = CAST[line.voice] || CAST.narrator;
    // one at a time, in order, so lines are ready back to back
    this.chain = this.chain.then(async () => {
      if (job.done) return;
      try { job.push({ buffer: await this.synth(line.text, this.voiceFor(line), c.speed) }); job.finish(); }
      catch (e) { job.finish(e); }
    });
    return job;
  }
  cancelAll() { this.chain = Promise.resolve(); }
  /** Test: list voices if the server supports it, then say a sample. */
  async test() {
    let note = '';
    try {
      const h = this.cfg.key ? { authorization: `Bearer ${this.cfg.key}` } : {};
      const r = await fetch(`${trim(this.cfg.base)}/audio/voices`, { headers: h });
      if (r.ok) { const d = await r.json(); const v = d.voices || d.data || []; if (v.length) note = `${v.length} voices on the server. `; }
    } catch {}
    const t0 = performance.now();
    const buf = await this.synth('The dice are cast. Let the adventure begin.', this.voiceFor({ voice: 'narrator' }), 1);
    this.speaker.queue(buf);
    return `${note}Spoke a sample in ${Math.round(performance.now() - t0)} ms.`;
  }
}
