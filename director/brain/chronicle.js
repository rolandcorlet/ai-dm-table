// The chronicle: a paragraph for each place the party leaves and each session that ends, written
// from what the table was told, plus the people, places and threads it should remember. One model call,
// outside the Director's turns. Without a model the Engine writes a plain one.

export const CHRONICLE_INSTRUCTIONS = `You keep the chronicle for a Dungeons & Dragons game. You are given what was said and narrated at the table during one stretch of play.

Write two things.

CHAPTER: one paragraph, at most 120 words, past tense, of what happened: who did what, who they met, what was agreed or promised, what was found or taken, and what was left undone. Use the names the table used. Plain words: no dice, no hit points, no rules terms.

One rule for the CHAPTER and the CAST: record only what was stated. If someone was left in danger, they stay in danger; never say anyone died or was saved unless the narration said so.

CAST: a JSON list of at most 8 entries worth remembering later, each with one short fact that names who did it. Only things that were actually said or done at the table. Include: people and factions the party MET or dealt with (and how the party treated them), and threads: anything left unresolved because of what the characters said or did (a promise, a debt, a grudge, a threat, someone spared or wronged, a clue not yet followed). Never include the party's own characters, monsters that were simply fought and killed, or game numbers.
[{"name": "...", "kind": "person|faction|place|thread", "fact": "..."}]
If there is nothing, write [].

Answer in exactly this shape and nothing else:
CHAPTER:
<the paragraph>
CAST:
<the JSON list>`;

const MAX_LINES = 140;

export function chronicleRequest({ siteName, lines, known = [] }) {
  const said = lines.slice(-MAX_LINES).map((l) => `${l.who}: ${l.text}`).join('\n');
  return `Where: ${siteName}\n${known.length ? `Already in the table's memory (reuse these names): ${known.slice(0, 60).join(', ')}\n` : ''}\nWhat was said and done:\n${said}`;
}

export function parseChronicle(text) {
  const t = String(text || '');
  const m = /CHAPTER:\s*([\s\S]*?)(?:\n\s*CAST:|$)/i.exec(t);
  const chapter = (m ? m[1] : t).trim().replace(/\s+/g, ' ').slice(0, 1200);
  let cast = [];
  const c = /CAST:\s*([\s\S]*)$/i.exec(t);
  if (c) {
    const raw = c[1].trim().replace(/^```(?:json)?|```$/g, '').trim();
    try {
      const list = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1));
      if (Array.isArray(list)) cast = list.filter((e) => e && e.name).slice(0, 20).map((e) => ({ name: String(e.name), kind: String(e.kind || 'person'), fact: String(e.fact || '') }));
    } catch (e) { /* a chapter without a cast is still a chapter */ }
  }
  return { chapter, cast };
}

export function plainChapter({ siteName, lines }) {
  const bits = [];
  for (const l of lines) {
    if (l.kind === 'narration') {
      const first = String(l.text).split(/(?<=[.!?])\s/)[0];
      if (first && first.length > 20) bits.push(first);
    } else if (l.kind === 'event' && /joins the party|falls|Quest|receives|finds|arrives|reaches level|dies|is stabilized/i.test(l.text)) bits.push(l.text);
  }
  const text = bits.slice(-10).join(' ');
  return text ? `At ${siteName}: ${text}`.slice(0, 1200) : '';
}
