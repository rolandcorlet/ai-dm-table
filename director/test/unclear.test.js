// When a player's words leave out what decides the outcome, the Director is told to ask, not guess.
import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero, srd, adventure } from './helpers.js';
import { notClear, yesOrNo } from '../engine/unclear.js';
import { briefing } from '../brain/director.js';
import { adventureById } from '../data/adventures/index.js';

const said = (text, who = 'Bryn') => [{ kind: 'say', who, text, by: 'p1' }];
const site = (adv, id) => adv.sites.find((x) => x.id === id);

test('"I attack" with several enemies and none named is asked about; a named or obvious target is not', () => {
  const adv = adventureById('ashen-crown');
  const T = table(7, { adv });
  hero(T, 'p1', 'Bryn');
  T.host({ type: 'foe.add', monster: 'goblin', count: 3, name: 'Iron Brand goblin' });
  T.host({ type: 'foe.add', monster: 'bandit-captain', count: 1, name: 'Iron Brand captain' });
  const here = site(adv, T.s.scene.siteId);
  const q = notClear(T.s, here, adv, srd, said('I attack!'));
  assert.equal(q.length, 1);
  assert.match(q[0].why, /which enemy/);
  assert.ok(q[0].choices.some((c) => /captain/i.test(c)) && q[0].choices.some((c) => /goblin/i.test(c)));
  assert.deepEqual(notClear(T.s, here, adv, srd, said('I attack the captain!')), []);
  assert.deepEqual(notClear(T.s, here, adv, srd, said('I shoot the nearest one')), []);
  assert.deepEqual(notClear(T.s, here, adv, srd, said('I ask Halia what is in the strongbox')), []);
});

test('a spell with no name, a way with no direction and words too thin to act on are asked about', () => {
  const adv = adventureById('ashen-crown');
  const T = table(7, { adv });
  hero(T, 'p1', 'Bryn');
  const oak = site(adv, 'oakhurst');
  const S = { ...T.s, foes: {}, fight: null };
  assert.match(notClear(S, oak, adv, srd, said('I cast a spell'))[0].why, /which spell/);
  assert.deepEqual(notClear(S, oak, adv, srd, said('I cast magic missile at it')), []);
  const way = notClear(S, oak, adv, srd, said("Let's go."));
  assert.match(way[0].why, /which way/);
  assert.ok(way[0].choices.length >= 2);
  assert.deepEqual(notClear(S, oak, adv, srd, said("Let's go to the mill.")), []);
  assert.deepEqual(notClear(S, oak, adv, srd, said('We head out north into the crags.')), []);
  assert.match(notClear(S, oak, adv, srd, said('I do it'))[0].why, /what they do/);
  assert.deepEqual(notClear(S, oak, adv, srd, [{ kind: 'say', who: 'DM', text: 'I attack', by: 'host' }]), [], 'the DM\'s own lines are never questioned');
});

test('the briefing tells the Director to ask, and stops telling it once the Director has spoken', () => {
  const adv = adventureById('ashen-crown');
  const T = table(7, { adv });
  const bryn = hero(T, 'p1', 'Bryn');
  T.host({ type: 'foe.add', monster: 'goblin', count: 3, name: 'Iron Brand goblin' });
  T.host({ type: 'foe.add', monster: 'bandit-captain', count: 1, name: 'Iron Brand captain' });
  T.host({ type: 'narrate', text: 'Raiders swarm the bridge.' });
  T.as('p1', { type: 'say', pcId: bryn.id, text: 'I attack!' });
  const b = briefing(T.s, adv, srd, {});
  assert.match(b, /NOT CLEAR YET \(ask before anything else/);
  assert.match(b, /- Bryn said "I attack!" but did not say which enemy \(4 stand here\)\. The choices here: /);
  T.host({ type: 'narrate', text: 'Which of them, Bryn: the captain at the strongbox, or the goblins on the span?' });
  T.as('p1', { type: 'say', pcId: bryn.id, text: 'The captain.' });
  assert.doesNotMatch(briefing(T.s, adv, srd, {}), /NOT CLEAR YET/);
  void adventure;
});

test('"yes" to a yes-or-no question is an answer; "same" needs someone to be the same as', () => {
  const adv = adventureById('ashen-crown');
  const T = table(7, { adv });
  hero(T, 'p1', 'Bryn');
  const here = site(adv, T.s.scene.siteId);
  assert.equal(notClear(T.s, here, adv, srd, said('ok'), 'The road forks. What do you do?').length, 1);
  assert.deepEqual(notClear(T.s, here, adv, srd, said('yes'), 'The door is ajar. Do you open it, Bryn?'), []);
  assert.equal(yesOrNo('It waits. Will you swear it, Bryn?'), true);
  assert.equal(yesOrNo('Bryn, what do you do?'), false);
  assert.match(notClear(T.s, here, adv, srd, said('same'), 'What do you do?')[0].why, /did not say what they do/);
  assert.deepEqual(notClear(T.s, here, adv, srd, [...said('I search the cart', 'Odo'), ...said('same')], 'What do you do?'), []);
});
