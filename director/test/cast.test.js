// The table's memory: people, factions, places and threads, and what the players may see of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero, srd, adventure } from './helpers.js';
import { viewFor } from '../engine/ledger.js';
import { briefing } from '../brain/director.js';
import { toolbox, TOOLS } from '../brain/tools.js';
import { parseChronicle } from '../brain/chronicle.js';
import { makeRng } from '../engine/dice.js';

test('a remembered person keeps their facts on one card, and a thread stays open until it is settled', () => {
  const T = table();
  hero(T, 'p1', 'Bryn');
  T.ai({ type: 'cast.remember', name: 'Marta the innkeeper', kind: 'person', fact: 'Bryn promised to bring her son home.' });
  T.ai({ type: 'cast.remember', name: 'marta the innkeeper', kind: 'person', fact: 'She gave the party a free room.' });
  T.ai({ type: 'cast.remember', name: "Bryn's promise to Marta", kind: 'thread', fact: 'Bring Tam home from the chapel.' });
  const cards = Object.values(T.s.cast);
  assert.equal(cards.length, 2);
  const marta = cards.find((c) => c.kind === 'person');
  assert.equal(marta.facts.length, 2);
  assert.equal(marta.origin, 'improvised');
  const thread = cards.find((c) => c.kind === 'thread');
  assert.equal(thread.open, true);
  T.ai({ type: 'cast.settle', name: "Bryn's promise to Marta", outcome: 'Bryn brought Tam home alive.' });
  const done = Object.values(T.s.cast).find((c) => c.kind === 'thread');
  assert.equal(done.open, false);
  assert.match(done.facts.at(-1).text, /Settled: Bryn brought Tam home/);
  // new trouble on a settled thread opens it again
  T.ai({ type: 'cast.remember', name: "Bryn's promise to Marta", kind: 'thread', fact: 'Tam has run off again.' });
  assert.equal(Object.values(T.s.cast).find((c) => c.kind === 'thread').open, true);
});

test('the party is never put on a card, a player cannot write to the memory, and settling is for threads', () => {
  const T = table();
  hero(T, 'p1', 'Bryn');
  assert.throws(() => T.ai({ type: 'cast.remember', name: 'Bryn', kind: 'person', fact: 'Is brave.' }), /one of the party/);
  assert.throws(() => T.as('p1', { type: 'cast.remember', name: 'Marta', kind: 'person', fact: 'x' }), /Dungeon Master/);
  T.host({ type: 'cast.remember', name: 'Zorbleck', kind: 'person', fact: 'Keeps the ferry.' });
  assert.equal(Object.values(T.s.cast)[0].origin, 'table');
  assert.throws(() => T.host({ type: 'cast.settle', name: 'Zorbleck', outcome: 'x' }), /not a thread/);
});

test('players see only what they have been told; the DM sees it all', () => {
  const T = table();
  hero(T, 'p1', 'Bryn');
  T.ai({ type: 'cast.remember', name: 'Old Hob', kind: 'person', fact: 'Sells lamp oil.' });
  T.ai({ type: 'cast.remember', name: 'Old Hob', kind: 'person', fact: 'Is paid by the goblins.', seen: false });
  T.ai({ type: 'cast.remember', name: 'The Grey Hand', kind: 'faction', fact: 'Watches the ford.', seen: false });
  const pv = viewFor(T.s, 'player', 'p1');
  const hob = Object.values(pv.cast).find((c) => c.name === 'Old Hob');
  assert.deepEqual(hob.facts.map((f) => f.text), ['Sells lamp oil.']);
  assert.equal(Object.values(pv.cast).length, 1, 'a card with nothing told is not shown');
  assert.equal(Object.values(viewFor(T.s, 'host', null).cast).length, 2);
});

test('the briefing puts unfinished business in front of the Director, and settled threads drop out of it', () => {
  const T = table();
  hero(T, 'p1', 'Bryn');
  T.ai({ type: 'cast.remember', name: 'The unpaid bar tab', kind: 'thread', fact: 'Bryn left the inn without paying Marta.' });
  T.ai({ type: 'cast.remember', name: 'Marta', kind: 'person', fact: 'Was cheated by Bryn.' });
  let b = briefing(T.s, adventure, srd, {});
  assert.match(b, /UNFINISHED BUSINESS \(1 open/);
  assert.match(b, /The unpaid bar tab.*HERE.*Bryn left the inn without paying/);
  assert.match(b, /PEOPLE AND PLACES THE TABLE HAS MET/);
  assert.match(b, /Marta \(person.*Was cheated by Bryn/);
  T.ai({ type: 'cast.settle', name: 'unpaid bar tab', outcome: 'Bryn paid double and apologised.' });
  b = briefing(T.s, adventure, srd, {});
  assert.doesNotMatch(b, /UNFINISHED BUSINESS/);
  assert.match(b, /settled: Bryn paid double/);
});

test('the Director\'s remember and settle_thread tools write to the memory and say no in plain words', () => {
  const T0 = table();
  hero(T0, 'p1', 'Bryn');
  const T = toolbox({ state: T0.s, adventure, srd, rng: makeRng(3), now: 5000 });
  const run = (name, args) => TOOLS.find((t) => t.name === name).run(args, T);
  assert.equal(run('remember', { name: 'Grisk', kind: 'person', fact: 'Bryn spared him at the watchtower.' }).remembered, true);
  assert.equal(run('remember', { name: 'Grisk owes Bryn his life', kind: 'thread', fact: 'Grisk swore to repay the mercy.' }).card.open, true);
  assert.ok(run('remember', { name: 'Bryn', kind: 'person', fact: 'x' }).refused);
  assert.equal(run('settle_thread', { name: 'Grisk owes Bryn his life', outcome: 'Grisk warned the party of the ambush.' }).settled, true);
  assert.ok(run('settle_thread', { name: 'no such thread', outcome: 'x' }).refused);
  assert.equal(Object.values(T.state.cast).length, 2);
});

test('the chronicle hands back who and what to remember', () => {
  const r = parseChronicle('CHAPTER:\nThe party crossed the ford.\nCAST:\n```json\n[{"name":"Marta","kind":"person","fact":"Bryn promised to find her son."},{"name":"","fact":"x"}]\n```');
  assert.equal(r.chapter, 'The party crossed the ford.');
  assert.deepEqual(r.cast, [{ name: 'Marta', kind: 'person', fact: 'Bryn promised to find her son.' }]);
  assert.deepEqual(parseChronicle('CHAPTER:\nNothing much.').cast, []);
});
