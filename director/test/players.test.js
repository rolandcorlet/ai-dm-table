import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero } from './helpers.js';

test("the DM can take a player off the table; their character stays, free to take over", () => {
  const T = table();
  T.as('p1', { type: 'join', name: 'Roly' });
  const pc = hero(T, 'p2', 'Bram');
  assert.throws(() => T.as('p2', { type: 'player.remove', pid: 'p1' }), /Only the Dungeon Master/);
  T.host({ type: 'player.remove', pid: 'p1' });
  assert.equal(T.s.players.p1, undefined);
  T.host({ type: 'player.remove', pid: 'p2' });
  assert.equal(T.s.players.p2, undefined);
  assert.equal(T.s.pcs[pc.id].playerId, null);
  assert.ok(T.s.pcs[pc.id].open, 'someone else can take the character over');
  T.as('p3', { type: 'join', name: 'Keith' });
  T.as('p3', { type: 'pc.take', pcId: pc.id });
  assert.equal(T.s.pcs[pc.id].playerId, 'p3');
});
