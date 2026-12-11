import { createHmac, timingSafeEqual } from 'node:crypto';

// Lines are signed by /api/narrate so /api/tts only ever voices text the DM approved.
// That stops strangers using your TTS key as a free voice service.
const secret = () => `${process.env.TABLE_PASSWORD || ''}|${process.env.OPENAI_API_KEY || ''}|dm-table`;

export function sign({ text, voice, style }) {
  return createHmac('sha256', secret()).update(`${text}\u0000${voice}\u0000${style || ''}`).digest('base64url');
}

export function verify(line, sig) {
  if (!sig) return false;
  const a = Buffer.from(sign(line)), b = Buffer.from(String(sig));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function passwordOk(pw) {
  const want = process.env.TABLE_PASSWORD;
  if (!want) return true;
  const a = Buffer.from(String(pw || '')), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
