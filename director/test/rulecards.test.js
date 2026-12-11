// The rules books as rule cards: one rule under its own name, found by what a table would call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero, srd, adventure } from './helpers.js';
import { ruleCards, findRules, rulesFor } from '../engine/rulecards.js';
import { TOOLS } from '../brain/tools.js';
import { briefing } from '../brain/director.js';

const top = (q) => findRules(srd, q, 1)[0];

test('each chapter is cut at its own headings, and no words are lost or changed', () => {
  const cards = ruleCards(srd);
  assert.ok(cards.length > 250, `only ${cards.length} cards`);
  const g = cards.find((c) => c.name === 'Grappling');
  assert.match(g.path, /Making an Attack/);
  assert.match(g.text, /^When you want to grab a creature or wrestle with it/);
  assert.match(g.text, /Escaping a Grapple\./, 'a short rule keeps its parts');
  assert.ok(cards.every((c) => c.text.length <= 2800));
  const src = srd.rules.find((r) => r.id === 'the-environment').text;
  const fall = cards.find((c) => c.name === 'Falling').text;
  assert.ok(src.replace(/\s+/g, ' ').includes(fall.replace(/\s+/g, ' ')), 'the card is the book\'s own words');
});

test('a rule is found by the name a table uses for it', () => {
  const want = {
    grappling: 'Grappling', falling: 'Falling', 'opportunity attack': 'Opportunity Attacks', hiding: 'Hiding', 'two-weapon fighting': 'Two-Weapon Fighting',
    jumping: 'Jumping', suffocating: 'Suffocating', 'help action': 'Help', shove: 'Shoving a Creature', cover: 'Cover', surprise: 'Surprise',
    'death saving throws': 'Death Saving Throws', 'death saves': 'Death Saving Throws', concentration: 'Concentration', 'long rest': 'Long Rest',
    'unseen attackers': 'Unseen Attackers and Targets', 'ready action': 'Ready', 'escaping a grapple': 'Escaping a Grapple', 'passive perception': 'Passive Perception',
    'carrying capacity': 'Carrying Capacity', 'how far can I jump': 'Jumping', 'what happens at 0 hit points': 'Dropping to 0 Hit Points', 'knock someone out': 'Knocking a Creature Out',
    'critical hit': 'Critical Hits', 'breaking a door': 'Statistics for Objects', 'travel pace': 'Travel Pace', poisoned: 'Poisoned', prone: 'Prone',
  };
  for (const [q, name] of Object.entries(want)) assert.equal(top(q).name, name, `"${q}"`);
  assert.deepEqual(findRules(srd, 'zzzz qqqq'), []);
});

test('look_up_rules answers with the one rule, whole, and where it sits', () => {
  const look = TOOLS.find((t) => t.name === 'look_up_rules');
  const r = look.run({ query: 'falling' }, { srd });
  assert.equal(r.rules, 'Falling');
  assert.match(r.text, /1d6 bludgeoning damage for every 10 feet/);
  assert.equal(r.source, 'SRD');
  const g = look.run({ query: 'grappling' }, { srd });
  assert.match(g.text, /Strength \(Athletics\) check contested by/);
  assert.equal(look.run({ query: 'fireball' }, { srd }).spell, 'Fireball', 'a spell is still a spell');
});

test('what a player says they try brings the book\'s rule into the briefing, once, and only then', () => {
  assert.deepEqual(rulesFor(srd, ['I grab the goblin and hold him down', 'then I jump the gap']).map((c) => c.name), ['Grappling', 'Jumping']);
  assert.deepEqual(rulesFor(srd, ['I ask the innkeeper about the lantern']), []);
  const T = table();
  const bryn = hero(T, 'p1', 'Bryn');
  T.host({ type: 'narrate', text: 'The goblin sneers at you from the ledge.' });
  assert.doesNotMatch(briefing(T.s, adventure, srd, {}), /THE RULE BOOK ON WHAT WAS JUST TRIED/);
  T.as('p1', { type: 'say', pcId: bryn.id, text: 'I shove him off the ledge!' });
  const b = briefing(T.s, adventure, srd, {});
  assert.match(b, /THE RULE BOOK ON WHAT WAS JUST TRIED/);
  assert.match(b, /Shoving a Creature \(Making an Attack › Melee Attacks\): Using the Attack action, you can make a special melee attack to shove a creature/);
  assert.match(b, /- Falling \(The Environment\)/);
  T.host({ type: 'narrate', text: 'He teeters.' });
  assert.doesNotMatch(briefing(T.s, adventure, srd, {}), /THE RULE BOOK ON WHAT WAS JUST TRIED/, 'not repeated once answered');
});

test('your own books\' pages are cards too, and say which book and page', () => {
  const mine = { rules: srd.rules.slice(0, 2), conditions: [], spells: [], monsters: [], magicItems: [], skills: srd.skills, abilities: srd.abilities };
  Object.defineProperty(mine, 'libRules', { value: [{ id: 'dmg-1', name: 'Chases', book: 'DMG', page: 252, text: 'A chase begins when a quarry flees. Each participant can Dash a number of times equal to 3 + its Constitution modifier.' }] });
  const c = findRules(mine, 'chases', 1)[0];
  assert.equal(c.name, 'Chases');
  assert.equal(TOOLS.find((t) => t.name === 'look_up_rules').run({ query: 'chase' }, { srd: mine }).source, 'DMG p.252');
});
