// The turns of a fight follow the party at the table (Roly, 29 Nov: a character whose player had left
// kept getting turns, the fight stalled on them, and a turn went back to the wrong person).
import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero, srd, adventure } from './helpers.js';
import { apply } from '../engine/ledger.js';
import { makeRng } from '../engine/dice.js';
const ctxFor = (pid) => ({ role: 'player', pid, rng: makeRng(2), now: 1, srd, adventure, auto: { rules: true, scale: 'off' } });
const currentKey = (s) => (s.fight && s.fight.order.length ? s.fight.order[s.fight.turn].key : null);

const order = (T) => T.s.fight.order.map((o) => o.key);
const upName = (T) => { const [k, id] = currentKey(T.s).split(':'); return k === 'pc' ? T.s.pcs[id].name : T.s.foes[id].name; };

function fight(T, n = 1) {
  T.host({ type: 'foe.add', monster: 'goblin', n });
  T.host({ type: 'fight.start', autoRoll: true });
}

test("a character whose player has left is not in the fight; the DM's own companion is", () => {
  const T = table();
  const kal = hero(T, 'p1', 'Kallista', 'bard');
  const lyra = hero(T, 'p2', 'Lyra', 'wizard');
  T.host({ type: 'player.remove', pid: 'p2' });
  const c = srd.classes.find((x) => x.id === 'cleric');
  T.host({ type: 'pc.create', input: { name: 'Brother Ash', race: 'human', class: 'cleric', method: 'standard', base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, skills: c.skillFrom.slice(0, c.skillChoose), background: 'acolyte' } });
  const comp = Object.values(T.s.pcs).find((p) => p.id !== kal.id && p.id !== lyra.id);
  fight(T);
  assert.ok(order(T).includes(`pc:${kal.id}`));
  assert.ok(!order(T).includes(`pc:${lyra.id}`), 'Lyra has nobody to play her');
  assert.ok(order(T).includes(`pc:${comp.id}`), 'the DM\'s companion fights');
});

test('a player who leaves on their own turn passes it on, and the round count stays true', () => {
  const T = table(3);
  const a = hero(T, 'p1', 'Kallista', 'fighter');
  const b = hero(T, 'p2', 'Lyra', 'fighter');
  fight(T);
  // Walk the turns until Lyra is up.
  for (let i = 0; i < 4 && currentKey(T.s) !== `pc:${b.id}`; i++) T.host({ type: 'fight.next' });
  assert.equal(currentKey(T.s), `pc:${b.id}`);
  const round = T.s.fight.round;
  const lastInRound = T.s.fight.turn === T.s.fight.order.length - 1;
  T.host({ type: 'player.remove', pid: 'p2' });
  assert.ok(!order(T).includes(`pc:${b.id}`));
  assert.notEqual(currentKey(T.s), `pc:${b.id}`);
  assert.equal(T.s.fight.round, lastInRound ? round + 1 : round, 'a new round only when the order wraps');
  assert.equal(T.s.fight.used.action, false, 'the next one starts a fresh turn');
  // Everyone still gets one turn a round from here.
  const seen = [];
  const r0 = T.s.fight.round;
  for (let i = 0; i < 6; i++) { if (T.s.fight.round === r0 + 1) seen.push(currentKey(T.s)); T.host({ type: 'fight.next' }); }
  assert.deepEqual([...new Set(seen)].sort(), [...order(T)].sort());
  assert.ok(upName(T));
  void a;
});

test('one taken out before the turn keeps the turn on the same person', () => {
  const T = table(5);
  hero(T, 'p1', 'Kallista', 'fighter');
  hero(T, 'p2', 'Lyra', 'fighter');
  fight(T, 2);
  T.host({ type: 'fight.next' }); T.host({ type: 'fight.next' });
  const now = currentKey(T.s);
  const before = T.s.fight.order[T.s.fight.turn - 1];
  if (before.key.startsWith('foe:')) T.host({ type: 'foe.remove', foeId: before.key.slice(4) });
  else T.host({ type: 'pc.retire', pcId: before.key.slice(3) });
  assert.equal(currentKey(T.s), now);
});

test('a player who sits down and takes over a character in the middle of a fight joins it', () => {
  const T = table(9);
  hero(T, 'p1', 'Kallista', 'fighter');
  const lyra = hero(T, 'p2', 'Lyra', 'wizard');
  T.host({ type: 'player.remove', pid: 'p2' });
  fight(T);
  assert.ok(!order(T).includes(`pc:${lyra.id}`));
  T.as('p3', { type: 'join', name: 'Keith' });
  T.as('p3', { type: 'pc.take', pcId: lyra.id });
  assert.ok(order(T).includes(`pc:${lyra.id}`), 'Lyra joins the fight');
  assert.match(T.s.story.map((e) => e.text).join(' '), /Lyra joins the fight \(initiative/);
});

test('the DM may still add a character nobody plays to the fight, and they stay', () => {
  const T = table(11);
  hero(T, 'p1', 'Kallista', 'fighter');
  const lyra = hero(T, 'p2', 'Lyra', 'wizard');
  T.host({ type: 'player.remove', pid: 'p2' });
  fight(T);
  T.host({ type: 'fight.add', target: 'Lyra' });
  T.host({ type: 'fight.next' });
  assert.ok(order(T).includes(`pc:${lyra.id}`));
});

test('someone who logs on can take over the character of a player who is not connected', () => {
  const T = table(13);
  const kal = hero(T, 'p1', 'Kallista', 'bard');
  T.as('p2', { type: 'join', name: 'Keith' });
  // Trent (p1) is connected: Kallista is his.
  const asOnline = (pid, action, online) => { T.s = apply(T.s, action, { ...ctxFor(pid), online }); };
  assert.throws(() => asOnline('p2', { type: 'pc.take', pcId: kal.id }, ['p1', 'p2']), /has not offered/);
  asOnline('p2', { type: 'pc.take', pcId: kal.id }, ['p2']);
  assert.equal(T.s.pcs[kal.id].playerId, 'p2');
  assert.match(T.s.story.at(-1).text, /takes over Kallista from .*, who is not connected/);
});
