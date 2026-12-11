// How long the AI Director's replies are (Roly, 29 Nov 2026): the table picks Short, Standard or Long on any
// screen, and it is kept in the game (state.replyLength). The same file in every Director, like voice.js.
//
// Standard leaves the Director's own instructions as they are. Short and Long add a line to its brief each
// turn, and move the point where the Engine calls a reply too long and asks for it again.

export const LENGTHS = ['short', 'standard', 'long'];
export const LENGTH_NAMES = { short: 'Short', standard: 'Standard', long: 'Long' };
export const lengthOf = (s) => (s && LENGTHS.includes(s.replyLength) ? s.replyLength : 'standard');
export const nextLength = (l) => LENGTHS[(LENGTHS.indexOf(l) + 1) % LENGTHS.length];

// The line for the brief: '' for Standard.
export function lengthLine(s) {
  const l = lengthOf(s);
  if (l === 'short') return '# REPLY LENGTH: the table chose Short replies. One to three short sentences, under 50 words, then the one question. Keep only what the players need to act; this overrides the usual length.';
  if (l === 'long') return '# REPLY LENGTH: the table chose Long replies. Four to seven sentences, up to about 200 words: more of the senses, the people and the mood, then the one question. This overrides the usual length; the rules on what you may say stay the same.';
  return '';
}
// The most words a reply may have before it is too long, for the table's choice (base: the Director's own).
export function wordLimit(s, base) {
  const l = lengthOf(s);
  return l === 'short' ? Math.min(base, 80) : l === 'long' ? Math.max(base, 300) : base;
}
// How long a rewrite should be, in words to put in the ask (standard: the Director's own).
export function lengthWords(s, standard) {
  const l = lengthOf(s);
  return l === 'short' ? 'one to three sentences, under 50 words' : l === 'long' ? 'four to seven sentences, under about 220 words' : standard;
}
// What to ask for when a reply came out too long (fallback: the Director's own words for Standard).
export function tooLongAsk(s, fallback) {
  const l = lengthOf(s);
  if (l === 'short') return 'It is too long: the table chose Short replies, so one to three sentences, under 50 words.';
  if (l === 'long') return 'It is too long even for Long replies: keep it under about 220 words.';
  return fallback;
}
