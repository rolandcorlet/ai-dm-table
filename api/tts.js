// Optional premium voice: OpenAI, using the key stored on the server. Only voices lines /api/narrate signed.
// GET /api/tts?text=&voice=<cast id>&style=&sig=   -> streams MP3 as it's generated
// GET /api/tts?probe=1                            -> 204 if OPENAI_API_KEY is set, else 501
import { verify } from './_sign.js';
import { CAST } from '../src/cast.js';

export async function GET(request) {
  const url = new URL(request.url);
  const key = process.env.OPENAI_API_KEY;
  if (url.searchParams.has('probe')) return new Response(null, { status: key ? 204 : 501 });
  if (!key) return new Response('OpenAI voice is not set up (OPENAI_API_KEY missing)', { status: 501 });

  const line = {
    text: url.searchParams.get('text') || '',
    voice: url.searchParams.get('voice') || 'narrator',
    style: url.searchParams.get('style') || '',
  };
  if (!verify(line, url.searchParams.get('sig'))) return new Response('Unsigned line', { status: 403 });
  const cast = CAST[line.voice] || CAST.narrator;

  const upstream = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: process.env.TTS_MODEL || 'gpt-4o-mini-tts',
      voice: cast.openai,
      input: line.text,
      instructions: line.style || undefined,
      response_format: 'mp3',
    }),
  });
  if (!upstream.ok) return new Response(`Voice provider error ${upstream.status}`, { status: 502 });
  return new Response(upstream.body, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=3600' } });
}
