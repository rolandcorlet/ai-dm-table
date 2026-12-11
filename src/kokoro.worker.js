// Runs Kokoro TTS off the main thread so the dice and map stay smooth while voices are generated.
import { KokoroTTS } from 'kokoro-js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let tts, loading;
let queue = Promise.resolve();
const cancelled = new Set();

async function load({ device, dtype }) {
  loading ??= KokoroTTS.from_pretrained(MODEL, {
    device,
    dtype,
    progress_callback: (p) => {
      if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
    },
  });
  tts = await loading;
  postMessage({ type: 'ready', device, dtype });
}

// Split into sentences and generate each one. (kokoro-js's own stream() stalled after the first
// sentence on WebGPU in testing, so we don't use it.) Each sentence is sent as soon as it's ready.
function sentences(text) {
  const parts = text.match(/[^.!?…]+[.!?…]+["'”’)\]]*|[^.!?…]+$/g) || [text];
  const out = [];
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    // merge very short fragments ("Hah!") into the previous sentence for smoother delivery
    if (out.length && p.length < 12) out[out.length - 1] += ' ' + p; else out.push(p);
  }
  return out.length ? out : [text];
}

async function speak({ id, text, voice, speed }) {
  if (!tts) throw new Error('Voice model not loaded');
  for (const part of sentences(text)) {
    if (cancelled.has(id)) break;
    const audio = await tts.generate(part, { voice, speed });
    const samples = new Float32Array(audio.audio); // copy: never hand the model's own buffer away
    postMessage({ type: 'chunk', id, samples, rate: audio.sampling_rate }, [samples.buffer]);
  }
  postMessage({ type: 'done', id });
}

self.onmessage = ({ data: m }) => {
  if (m.type === 'cancel') { m.ids.forEach((id) => cancelled.add(id)); return; }
  // one job at a time: the model can't run two generations at once
  queue = queue.then(async () => {
    try {
      if (m.type === 'load') await load(m);
      else if (m.type === 'speak') { if (!cancelled.has(m.id)) await speak(m); else postMessage({ type: 'done', id: m.id }); }
    } catch (e) {
      if (m.type === 'load') loading = undefined;
      postMessage({ type: 'error', id: m.id, message: String(e?.message || e) });
    }
  });
};
