// Built-in story AI, using the keys stored on the server.
// GET  /api/narrate?info                    -> { ai: bool, model, voice: bool }
// POST /api/narrate { prompt, context?, password? } -> Claude writes the scene
// POST /api/narrate { lines, password? }            -> just sign lines (from any AI) so /api/tts will voice them
// Returns { lines: [{ speaker, voice, style, text, sig }] }
import { sign, passwordOk } from './_sign.js';
import { systemPrompt, userPrompt, parseLines, cleanLine } from '../src/cast.js';

const model = () => process.env.NARRATION_MODEL || 'claude-haiku-5-5';

export function GET() {
  return Response.json({
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    model: process.env.ANTHROPIC_API_KEY ? model() : null,
    voice: Boolean(process.env.OPENAI_API_KEY),
    password: Boolean(process.env.TABLE_PASSWORD),
  });
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Bad JSON' }, { status: 400 }); }
  if (!passwordOk(body.password)) return Response.json({ error: 'Wrong table password' }, { status: 401 });

  let lines;
  if (Array.isArray(body.lines)) {
    lines = body.lines.slice(0, 12);
  } else {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return Response.json({ error: 'The built-in story AI is not set up (ANTHROPIC_API_KEY missing). Pick another AI server in AI settings.' }, { status: 501 });
    const prompt = String(body.prompt || '').slice(0, 1500);
    if (!prompt.trim()) return Response.json({ error: 'Empty prompt' }, { status: 400 });
    if (body.test) {
      const t0 = Date.now();
      const r = await claude(key, 'Reply with exactly the word: ready', 'Are you there?', 20);
      return r.ok ? Response.json({ reply: r.text, ms: Date.now() - t0, model: model() }) : Response.json({ error: r.error }, { status: 502 });
    }
    const r = await claude(key, systemPrompt(), userPrompt(prompt, String(body.context || '').slice(0, 1000)), 900);
    if (!r.ok) return Response.json({ error: r.error }, { status: 502 });
    lines = parseLines(r.text);
  }
  const clean = lines.filter((l) => l && l.text).map(cleanLine).map((l) => ({ ...l, sig: sign(l) }));
  return Response.json({ lines: clean });
}

async function claude(key, system, user, max_tokens) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: model(), max_tokens, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!r.ok) return { ok: false, error: `Claude API error ${r.status}: ${(await r.text()).slice(0, 300)}` };
  const data = await r.json();
  return { ok: true, text: (data.content || []).map((c) => c.text || '').join('') };
}
