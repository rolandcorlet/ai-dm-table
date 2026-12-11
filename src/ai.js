// Story AI: which server writes the narration. Settings live in the DM's browser only.
// "server" uses this site's /api/narrate (keys kept on Vercel). Everything else is called straight from the
// DM's browser with the DM's own key, so it also works with servers on the DM's own computer (Ollama, LM Studio).
import { systemPrompt, userPrompt, parseLines, cleanLine } from './cast.js';

export const AI_PRESETS = {
  server:     { label: "This site's server (built-in)", kind: 'server' },
  anthropic:  { label: 'Anthropic (Claude)', kind: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-haiku-5-5', key: true },
  openai:     { label: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', model: '', key: true },
  openrouter: { label: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', model: '', key: true },
  groq:       { label: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', model: '', key: true },
  ollama:     { label: 'Ollama (on this computer)', kind: 'openai', base: 'http://localhost:11434/v1', model: '', key: false,
    help: 'Allow this site to reach Ollama: set OLLAMA_ORIGINS to this site\'s address (or *) and restart Ollama. Your browser may ask to allow access to your local network.' },
  lmstudio:   { label: 'LM Studio (on this computer)', kind: 'openai', base: 'http://localhost:1234/v1', model: '', key: false,
    help: 'In LM Studio, start the local server and turn on "Enable CORS". Your browser may ask to allow access to your local network.' },
  custom:     { label: 'Custom server…', kind: 'openai', base: '', model: '', key: true,
    help: 'Any server with an OpenAI-compatible or Anthropic-style API. It must allow requests from this site (CORS).' },
};

export function defaultAI() {
  return { preset: 'server', kind: 'server', base: '', key: '', model: '' };
}

const NO_FUNCTIONS = "This site's server functions aren't running here. Locally, use `npx vercel dev`, or pick another AI server.";
const trim = (u) => String(u || '').replace(/\/+$/, '');

function headers(cfg) {
  if (cfg.kind === 'anthropic') {
    return { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' };
  }
  const h = { 'content-type': 'application/json' };
  if (cfg.key) h.authorization = `Bearer ${cfg.key}`;
  return h;
}

async function call(url, init) {
  let r;
  try { r = await fetch(url, init); }
  catch { throw new Error(`Couldn't reach ${new URL(url).host}. The server may be off, the address may be wrong, or it may be blocking this site (CORS).`); }
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    const hint = r.status === 401 || r.status === 403 ? ' Check the API key.' : r.status === 404 ? ' Check the server address and model.' : '';
    throw new Error(`Server answered ${r.status}.${hint} ${t.slice(0, 200)}`);
  }
  return r;
}

/** Test the connection and list models. Returns { models: string[], note } */
export async function listModels(cfg) {
  if (cfg.kind === 'server') {
    const r = await call('/api/narrate?info', {});
    const info = await r.json().catch(() => { throw new Error(NO_FUNCTIONS); });
    if (!info.ai) throw new Error("This site's server has no story AI key set (ANTHROPIC_API_KEY).");
    return { models: [info.model], note: `Server is set up with ${info.model}.` };
  }
  const base = trim(cfg.base);
  if (!base) throw new Error('Enter the server address first.');
  const url = cfg.kind === 'anthropic' ? `${base}/v1/models?limit=100` : `${base}/models`;
  const r = await call(url, { headers: headers(cfg) });
  const data = await r.json();
  const models = (data.data || data.models || []).map((m) => m.id || m.name).filter(Boolean).sort();
  return { models, note: models.length ? `Connected. ${models.length} model${models.length > 1 ? 's' : ''} available.` : 'Connected, but the server listed no models. Type a model name.' };
}

async function complete(cfg, system, user, maxTokens) {
  if (cfg.kind === 'anthropic') {
    const r = await call(`${trim(cfg.base)}/v1/messages`, {
      method: 'POST', headers: headers(cfg),
      body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    });
    const d = await r.json();
    return (d.content || []).map((c) => c.text || '').join('');
  }
  const r = await call(`${trim(cfg.base)}/chat/completions`, {
    method: 'POST', headers: headers(cfg),
    body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  const d = await r.json();
  return d.choices?.[0]?.message?.content || '';
}

/** Send a tiny prompt to the chosen model. Returns { reply, ms } */
export async function testModel(cfg, password) {
  const t0 = performance.now();
  if (cfg.kind === 'server') {
    const r = await fetch('/api/narrate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'ping', test: true, password }) });
    const d = await r.json().catch(() => { throw new Error(NO_FUNCTIONS); });
    if (!r.ok) throw new Error(d.error || `Server answered ${r.status}`);
    return { reply: d.reply, ms: Math.round(performance.now() - t0) };
  }
  if (!cfg.model) throw new Error('Pick or type a model first.');
  const reply = await complete(cfg, 'Reply with exactly the word: ready', 'Are you there?', 20);
  return { reply: reply.trim().slice(0, 80), ms: Math.round(performance.now() - t0) };
}

/** Write a scene from the DM's note. Returns cleaned lines (unsigned when not using the site's server). */
export async function writeScene(cfg, note, context, password) {
  if (cfg.kind === 'server') {
    const r = await fetch('/api/narrate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: note, context, password }) });
    const d = await r.json().catch(() => { throw new Error(NO_FUNCTIONS); });
    if (!r.ok) throw new Error(d.error || `Story server answered ${r.status}`);
    return d.lines;
  }
  if (!cfg.model) throw new Error('No model chosen. Open AI settings and pick one.');
  const text = await complete(cfg, systemPrompt(), userPrompt(note.slice(0, 1500), context.slice(0, 1000)), 900);
  return parseLines(text).filter((l) => l && l.text).map(cleanLine);
}
