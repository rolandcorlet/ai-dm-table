// The voice cast. The story AI picks a cast id for each character; each voice engine maps it to a real voice.
// Shared by the browser and the /api functions.
export const CAST = {
  narrator:     { desc: 'Narrator: warm, dramatic British storyteller', kokoro: 'bm_fable', speed: 0.95, openai: 'fable' },
  storyteller:  { desc: 'Alternative narrator: rich, gentle female storyteller', kokoro: 'af_heart', speed: 0.95, openai: 'coral' },
  old_man:      { desc: 'Elderly man: wizard, hermit, innkeeper', kokoro: 'bm_george', speed: 0.85, openai: 'ash' },
  gruff_man:    { desc: 'Gruff, tough man: dwarf, guard, mercenary', kokoro: 'am_fenrir', speed: 0.9, openai: 'onyx' },
  young_man:    { desc: 'Young, eager man: squire, rogue, bard', kokoro: 'am_puck', speed: 1.05, openai: 'echo' },
  noble_man:    { desc: 'Refined, haughty man: lord, priest, elf', kokoro: 'bm_daniel', speed: 0.95, openai: 'ballad' },
  merchant:     { desc: 'Chatty everyday man: merchant, farmer, sailor', kokoro: 'am_michael', speed: 1.0, openai: 'verse' },
  villain:      { desc: 'Menacing villain, low and slow', kokoro: 'bm_lewis', speed: 0.82, openai: 'onyx' },
  young_woman:  { desc: 'Young, bright woman: adventurer, barmaid, princess', kokoro: 'af_bella', speed: 1.0, openai: 'nova' },
  wise_woman:   { desc: 'Calm, wise woman: queen, priestess, elder', kokoro: 'bf_emma', speed: 0.9, openai: 'sage' },
  sly_woman:    { desc: 'Sly, whispery woman: spy, witch, fey', kokoro: 'af_nicole', speed: 0.95, openai: 'shimmer' },
  fierce_woman: { desc: 'Fierce, commanding woman: captain, warrior', kokoro: 'af_kore', speed: 1.0, openai: 'coral' },
  sprite:       { desc: 'Tiny or childlike voice: pixie, child, familiar', kokoro: 'af_sky', speed: 1.12, openai: 'shimmer' },
  creature:     { desc: 'Monster or beast that speaks: troll, dragon, undead', kokoro: 'am_fenrir', speed: 0.72, openai: 'onyx' },
};
export const CAST_IDS = Object.keys(CAST);

export function systemPrompt() {
  return `You are the narrator and voice cast for a live tabletop fantasy role-playing session.
The Dungeon Master gives you a short note about what happens next. Turn it into a short performed scene.
Reply with JSON only, no prose around it and no code fences, in exactly this shape:
{"lines":[{"speaker":"Narrator","voice":"narrator","style":"...","text":"..."}]}
Rules:
- 2 to 6 lines. Each line at most 55 words. Total under 220 words.
- "speaker" is "Narrator" or a character's name. Only give characters lines if the note implies they speak.
- "voice" must be one of these cast ids (pick the best fit, keep each character on one voice, use "narrator" for the Narrator):
${CAST_IDS.map((id) => `  ${id}: ${CAST[id].desc}`).join('\n')}
- "style" is a one-sentence acting direction: accent, age, emotion, pace (e.g. "Gravelly old dwarf, suspicious, slow and low").
- The words themselves must carry the character too, because some voice engines ignore "style".
- Second person ("you") for the party. Vivid, sensory, PG-13. Never decide what the players do or how they feel; end on a hook.`;
}

export function userPrompt(note, context) {
  return (context ? `Campaign context: ${context}\n\n` : '') + `DM note: ${note}`;
}

/** Pull the lines out of whatever the model replied with. */
export function parseLines(text) {
  try {
    const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    if (Array.isArray(json.lines) && json.lines.length) return json.lines;
  } catch {}
  return [{ speaker: 'Narrator', voice: 'narrator', style: '', text: text.replace(/```[a-z]*|```/g, '').trim().slice(0, 600) }];
}

export function cleanLine(l) {
  return {
    speaker: String(l.speaker || 'Narrator').slice(0, 40),
    voice: CAST[l.voice] ? l.voice : 'narrator',
    style: String(l.style || '').slice(0, 300),
    text: String(l.text || '').slice(0, 600),
  };
}
