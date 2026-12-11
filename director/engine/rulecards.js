// The rules books as rule cards.
//
// A rules book reads as chapters: "Making an Attack" is 8,000 characters holding attack rolls, cover from
// unseen attackers, opportunity attacks, two-weapon fighting, grappling and shoving. Looking a rule up in
// chapters gave the Director the chapter's opening, or the first place a word happened to appear
// ("falling" answered with the introduction to Traps). So each chapter is cut at its own headings into
// cards: one rule, under its own name, with where it sits in the book. The words are unchanged.
//
//   ruleCards(srd)            every card, from the SRD, your own books and converted books
//   findRules(srd, query, n)  the cards that best answer a few words
//   rulesFor(srd, lines)      the cards for what players just said they are trying ("I grapple him")

const CARDS = new WeakMap(); // srd -> { key, cards }
const MAX_CARD = 2400;

const STOP = new Set('a an and are as at be but by can do does for from has have how i if in into is it its my no not of on or our so that the their them then there they this to was we what when where which who why will with you your rule rules happen happens far much many someone something anyone get gets about'.split(' '));
// One word for the forms a table uses: grappling, grapples, grappled -> grappl.
export function stem(w) {
  let s = String(w).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (s.length > 4) s = s.replace(/(ing|ed|es|s)$/, '');
  if (s.length > 4) s = s.replace(/e$/, '');
  return s;
}
const SAME = { save: 'saving', saves: 'saving', throw: 'throw', aoo: 'opportunity', hp: 'hit', sneak: 'hiding', hide: 'hiding', hidden: 'hiding', stealth: 'hiding', push: 'shoving', shove: 'shoving', trip: 'shoving', grab: 'grappling', wrestle: 'grappling', drown: 'suffocating', breath: 'suffocating', leap: 'jumping', tend: 'stabilizing', stabilise: 'stabilizing', subdue: 'knocking', nonlethal: 'knocking', dual: 'two-weapon', offhand: 'two-weapon' };
export function words(text) {
  return String(text || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w)).map((w) => stem(SAME[w] || w));
}

function cut(section) {
  const text = String(section.text || '');
  const lines = text.split('\n');
  // Every heading (## to ######) and every run-in head ("***Escaping a Grapple.*** ...") starts a piece.
  const heads = [];
  lines.forEach((line, i) => {
    let m = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (m) { heads.push({ i, level: m[1].length, name: m[2].replace(/[*_]/g, '').trim(), runin: false }); return; }
    m = /^\*{2,3}([^*\n]{2,48}?)\.\*{2,3}\s+\S/.exec(line);
    if (m) heads.push({ i, level: 7, name: m[1].trim(), runin: true });
  });
  const base = { book: section.book || '', page: section.page || 0, section: section.name };
  if (!heads.length || heads[0].i > 0) {
    // Words before the first heading (or a section with no headings: a page of your own books): one card.
    const end = heads.length ? heads[0].i : lines.length;
    const body = lines.slice(0, end).join('\n').trim();
    if (body.length > 30 || !heads.length) heads.unshift({ i: 0, level: 1, name: section.name, runin: false, plain: true });
  }
  const out = [];
  heads.forEach((h, k) => {
    // Its own words run to the next heading of any kind; with what sits under it, to the next heading as high.
    let own = lines.length; let all = lines.length;
    for (let j = k + 1; j < heads.length; j++) { if (!heads[j].runin || h.runin) { own = Math.min(own, heads[j].i); } if (heads[j].level <= h.level) { all = heads[j].i; break; } }
    for (let j = k + 1; j < heads.length; j++) { if (heads[j].level <= h.level || !heads[j].runin) { own = Math.min(own, heads[j].i); break; } }
    const from = h.plain ? h.i : h.i + (h.runin ? 0 : 1);
    const whole = lines.slice(from, all).join('\n').trim();
    const mine = lines.slice(from, own).join('\n').trim();
    const under = heads.slice(k + 1).filter((x) => x.i < all && !x.runin).map((x) => x.name);
    // A rule with its parts under it is kept whole when it is short enough to read in one go.
    const body = whole.length <= MAX_CARD ? whole : mine;
    if (body.replace(/[#*\s]/g, '').length < 25 && !under.length) return;
    const path = [];
    let lvl = h.level;
    for (let j = k - 1; j >= 0 && lvl > 1; j--) if (heads[j].level < lvl && !heads[j].plain) { path.unshift(heads[j].name); lvl = heads[j].level; }
    if (!path.includes(section.name) && section.name !== h.name) path.unshift(section.name);
    const clean = body.replace(/^#{1,6}\s+/gm, '').replace(/\*{2,3}/g, '').replace(/\n{3,}/g, '\n\n').trim();
    out.push({ ...base, name: h.name, path: path.join(' › '), text: clean.slice(0, MAX_CARD + 400), more: whole.length > MAX_CARD ? under : [], depth: h.level });
  });
  return out;
}

export function ruleCards(srd) {
  const lists = [srd.rules || [], srd.libRules || []];
  const key = lists.map((l) => l.length).join('/') + ((srd.rules || [])[0] ? (srd.rules[0].id || '') : '');
  const had = CARDS.get(srd);
  if (had && had.key === key) return had.cards;
  const cards = [];
  for (const list of lists) for (const sec of list) for (const c of cut(sec)) {
    c.id = `r${cards.length + 1}`;
    c.nameToks = words(c.name);
    c.toks = words(`${c.name} ${c.text}`);
    cards.push(c);
  }
  // The conditions are rules too, and tables ask about them by name.
  for (const c of srd.conditions || []) cards.push({ id: `c-${c.id}`, name: c.name, path: 'Conditions', section: 'Conditions', book: '', page: 0, text: String(c.desc || ''), more: [], depth: 3, nameToks: words(c.name), toks: words(`${c.name} ${c.desc}`), condition: true });
  const df = new Map();
  for (const c of cards) for (const w of new Set(c.toks)) df.set(w, (df.get(w) || 0) + 1);
  Object.defineProperty(cards, 'df', { value: df, enumerable: false });
  CARDS.set(srd, { key, cards });
  return cards;
}

// The cards that best answer a few words. A card's own name counts most: "grappling" is the card called
// Grappling, not the chapter that mentions grapples most often.
export function findRules(srd, query, n = 4) {
  const cards = ruleCards(srd);
  const q = [...new Set(words(query))];
  if (!q.length) return [];
  const N = cards.length || 1;
  const df = cards.df;
  const idf = (w) => Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5));
  const raw = String(query || '').trim().toLowerCase();
  // A way of asking that names a rule outright ("breaking a door", "knock him out") points at its card.
  const meant = new Set(MOMENTS.filter(([re]) => re.test(raw)).map(([, name]) => name));
  const scored = [];
  for (const c of cards) {
    const inName = q.filter((w) => c.nameToks.includes(w));
    let s = 0;
    if (inName.length === q.length && c.nameToks.length === q.length) s += 120;         // the card is called exactly that
    else if (inName.length === q.length) s += 70 - Math.min(20, (c.nameToks.length - q.length) * 6); // every word is in its name
    s += inName.reduce((a, w) => a + 6 + idf(w) * 4, 0);
    if (c.name.toLowerCase() === raw) s += 30;                                          // word for word
    if (meant.has(c.name)) s += 60;
    const tf = new Map();
    for (const w of c.toks) tf.set(w, (tf.get(w) || 0) + 1);
    let body = 0; let hit = 0;
    for (const w of q) { const f = tf.get(w); if (!f) continue; hit += 1; body += idf(w) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * c.toks.length / 180)); }
    if (!inName.length && hit < q.length && q.length > 1) body *= 0.4; // only some of the words, and none in the name
    s += body;
    if (!s) continue;
    if (c.condition && c.name.toLowerCase() === raw) s += 10;
    // On a tie: the rule itself before a note under it when its name was asked for; else the narrower rule.
    s += inName.length === q.length ? -Math.min(3, (c.depth || 1) * 0.4) : Math.min(3, (c.depth || 1) * 0.4);
    scored.push({ c, s });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, n).map((x) => ({ ...x.c, score: Math.round(x.s * 10) / 10 }));
}

// What players say when they try something the books have a rule for. Each names the card to show.
// Kept to moments where tables most often make a ruling up; the words are matched in what a player just said.
const MOMENTS = [
  [/\b(grappl\w*|grab(s|bing)?\b|wrestl\w*|pin(s|ning)? (him|her|it|them)|hold(s|ing)? (him|her|it|them) (down|still))/i, 'Grappling'],
  [/\b(break(s|ing)? free|escap\w* (the |its |his |her )?(grapple|grip|hold)|wriggl\w* (free|out))/i, 'Grappling'],
  [/\b(shov\w*|push(es|ing)? (him|her|it|them|the \w+) (back|over|off|away|down|into)|knock(s|ing)? (him|her|it|them) (down|prone|over)|trip(s|ping)?\b)/i, 'Shoving a Creature'],
  [/\b(hid(e|es|ing)\b|sneak\w*|stealth\w*|slip(s|ping)? (past|away|into the shadows)|creep\w*)/i, 'Hiding'],
  [/\b(jump\w*|leap\w*|vault\w*)/i, 'Jumping'],
  [/\b(climb\w*|swim\w*|crawl\w*|scal(e|es|ing) the)/i, 'Climbing, Swimming, and Crawling'],
  [/\b(fall(s|ing)?\b|drop(s|ping)? down|jump(s|ing)? (off|down from)|(push|shov|throw|knock)\w* (him|her|it|them) off|off the (ledge|cliff|edge|roof|bridge|wall|tower|balcony))/i, 'Falling'],
  [/\b(hold(s|ing)? (my|his|her|their) breath|drown\w*|suffocat\w*|chok\w*|strangl\w*)/i, 'Suffocating'],
  [/\b(underwater|under the water|beneath the surface)/i, 'Underwater Combat'],
  [/\b(take(s)? cover|behind (the|a|an) \w+|duck(s|ing)? behind|from cover)/i, 'Cover'],
  [/\b(dodg\w*)/i, 'Dodge'],
  [/\b(disengag\w*|back(s|ing)? away|withdraw\w*)/i, 'Disengage'],
  [/\b(dash\w*|sprint\w*|run(s|ning)? (for|to|toward|towards|away))/i, 'Dash'],
  [/\b(help(s|ing)? (him|her|them|\w+ (to|with))|assist\w*|aid(s|ing)?\b|distract\w*)/i, 'Help'],
  [/\b(ready(ing)? (an? |my )?(action|attack|spell|arrow|bow)|wait(s|ing)? (until|for .* to)|as soon as|when (he|she|it|they) (comes|moves|opens|steps))/i, 'Ready'],
  [/\b(two weapons|both (swords|blades|weapons|daggers|axes)|off-?hand|second weapon)/i, 'Two-Weapon Fighting'],
  [/\b(opportunity attack|as (he|she|it|they) (runs|flees|leaves|passes))/i, 'Opportunity Attacks'],
  [/\b(knock(s|ing)? (him|her|it|them) out|non-?lethal|subdu\w*|take(s)? (him|her|it|them) alive|flat of (my|the) blade|pull(s|ing)? (my|the) blow)/i, 'Knocking a Creature Out'],
  [/\b(stabili[sz]\w*|tend(s|ing)? (to )?(his|her|their|the) wounds?|bandag\w*|stop(s|ping)? the bleeding)/i, 'Stabilizing a Creature'],
  [/\b(mount(s|ed|ing)?\b|ride(s)?\b|riding|on horseback|from the saddle)/i, 'Mounted Combat'],
  [/\b(short rest|catch (our|my) breath|rest for an hour|bind (our|my) wounds)/i, 'Short Rest'],
  [/\b(long rest|make camp|set up camp|sleep (for the night|until)|rest (for the|until) (night|morning))/i, 'Long Rest'],
  [/\b(lift(s|ing)?|carr(y|ies|ying)|drag(s|ging)?|haul(s|ing)?) (him|her|it|them|the)\b/i, 'Lifting and Carrying'],
  [/\b(break|smash|forc|bash|kick)\w* .{0,14}(door|lock|chest|gate|window|wall|bars|chain)/i, 'Statistics for Objects'],
  [/\b(smash\w*|break(s|ing)? (down|open|through)|bash\w*|kick(s|ing)? (in|down|open)|hack(s|ing)? (at|through) the)/i, 'Statistics for Objects'],
  [/\b(disarm\w* (the )?trap|check(s|ing)? for traps|look(s|ing)? for traps|trap(s|ped)?\b)/i, 'Detecting and Disabling a Trap'],
  [/\b(squeez\w*)/i, 'Squeezing into a Smaller Space'],
  [/\b(ambush\w*|surpris\w*|catch(es)? (him|her|it|them) (off guard|unawares)|jump(s)? (him|her|it|them)\b)/i, 'Surprise'],
  [/\b(forced march|travel(ling|ing)? (fast|quickly|all night)|march(es|ing)? (through the night|without rest))/i, 'Travel Pace'],
  [/\b(forag\w*|hunt(s|ing)? for food|out of (food|water|rations))/i, 'Food and Water'],
  [/\b(work(s|ing)? together|all of us (try|push|lift|search)|as a group)/i, 'Working Together'],
  [/\b(attun\w*)/i, 'Attunement'],
  [/\b(in the dark|without (a )?light|put(s)? out the (torch|lantern|light)|darkness)/i, 'Vision and Light'],
];

// The cards for what the players just said they try: at most `max`, each once, in the order said.
export function rulesFor(srd, lines, max = 2) {
  const out = [];
  for (const line of lines) {
    const t = String(line || '');
    for (const [re, name] of MOMENTS) {
      if (out.length >= max) return out;
      if (!re.test(t) || out.some((c) => c.name === name)) continue;
      const c = findRules(srd, name, 1)[0];
      if (c && c.nameToks.join(' ') === words(name).join(' ')) out.push(c);
    }
  }
  return out;
}
