// A converted campaign's layout for the Director: each place written from the part of the book that is
// about it, people with what they know and hide, clues with where they lead, exits with where they go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { table, hero, srd } from './helpers.js';
import { partsFor, aiCampaign, chunks } from '../brain/convert.js';
import { briefing } from '../brain/director.js';
import { checkAdventure } from '../engine/check.js';

const filler = (word, n) => Array.from({ length: n }, (_, i) => `Paragraph ${i} of the introduction talks about every hall and tower in the valley, its history and its weather, and the ${word} of the realm.`).join('\n\n');

test('a place is written from the parts of the book that are about it, not the first parts that share a word', () => {
  const parts = [
    filler('great halls and old towers', 40),                                   // 0: the introduction, full of "hall" and "tower"
    'Chapter 1. The village of Wend. ' + filler('market', 30),                    // 1
    'Chapter 2. The Great Hall. The Great Hall stands on the hill. In the Great Hall the baron keeps his court. ' + filler('court', 30), // 2
    'Chapter 3. The Bell Tower. The Bell Tower leans over the square. ' + filler('bell', 30), // 3
  ];
  assert.deepEqual(partsFor({ id: 'great-hall', name: 'The Great Hall' }, parts, [], 1), [2]);
  assert.deepEqual(partsFor({ id: 'bell-tower', name: 'The Bell Tower' }, parts, [], 1), [3]);
  // where the reading listed the place counts most, even when the name is spelt another way there
  assert.deepEqual(partsFor({ id: 'wend', name: 'Wend Village' }, parts, [{ name: 'Wend Village', parts: [1] }], 1), [1]);
  assert.deepEqual(partsFor({ id: 'nowhere', name: 'Zzyzx' }, parts, [], 1), [0], 'nothing found: the start of the book');
  assert.deepEqual(partsFor({ id: 'great-hall', name: 'The Great Hall' }, parts.slice(0, 2), []), [0, 1], 'a short source is given whole');
});

test('converting a campaign sends each place the right part of the source and keeps what people know', async () => {
  const text = [filler('great halls and old towers', 150), `THE GREAT HALL\n\nThe Great Hall stands on the hill. Steward Orlin knows the baron left by the north gate at midnight.\n\n${filler('court', 150)}`, `THE BELL TOWER\n\nThe Bell Tower leans over the square.\n\n${filler('bell', 150)}`].join('\n\n');
  const parts = chunks(text, 16000);
  assert.ok(parts.length >= 3);
  const asked = [];
  const ask = async (system, user) => {
    asked.push(user);
    if (/^Part \d+ of/.test(user)) {
      const places = [];
      if (/THE GREAT HALL/.test(user)) places.push({ name: 'The Great Hall', summary: 'the baron\'s court' });
      if (/THE BELL TOWER/.test(user)) places.push({ name: 'The Bell Tower', summary: 'a leaning tower' });
      return JSON.stringify({ places, people: [], monsters: [], quests: [] });
    }
    if (/Write the adventure's frame/.test(user)) return JSON.stringify({ id: 'wend', name: 'Wend', levels: '1 to 2', party: { size: [4, 5], level: 1 }, blurb: 'b', intro: 'i', director: 'd', quests: ['Find the baron.'], questDone: [], sites: [{ id: 'great-hall', name: 'The Great Hall', region: 'Wend', level: 1, travelHours: 0, exits: [{ to: 'bell-tower', label: 'down to the square' }] }, { id: 'bell-tower', name: 'The Bell Tower', region: 'Wend', level: 1, travelHours: 1, exits: [{ to: 'great-hall', label: 'up the hill' }] }], ending: 'e' });
    if (/Write the whole site "great-hall"/.test(user)) return JSON.stringify({ id: 'great-hall', name: 'The Great Hall', read: 'A cold hall.', notes: 'The baron is gone.', npcs: [{ name: 'Steward Orlin', who: 'the steward', voice: 'clipped', wants: 'no scandal', knows: ['The baron left by the north gate at midnight.'], secret: 'He was paid to leave the gate unbarred; a warm word and a drink bring it out.' }], clues: [{ text: 'Mud from the bell tower on the baron\'s boots.', leads: 'bell-tower' }], exits: [{ to: 'bell-tower', label: 'down to the square' }] });
    return JSON.stringify({ id: 'bell-tower', name: 'The Bell Tower', read: 'It leans.', notes: 'Empty.', exits: [{ to: 'great-hall', label: 'up the hill' }] });
  };
  const { adventure: adv } = await aiCampaign({ ask, text, name: 'Wend', srd });
  const hallAsk = asked.find((u) => /Write the whole site "great-hall"/.test(u));
  const src = hallAsk.slice(hallAsk.indexOf('The source, where it describes this place:'));
  assert.match(src, /Steward Orlin knows the baron left/, 'the hall is written from the hall\'s own chapter');
  const towerAsk = asked.find((u) => /Write the whole site "bell-tower"/.test(u));
  assert.match(towerAsk.slice(towerAsk.indexOf('The source, where')), /The Bell Tower leans over the square/);
  assert.match(hallAsk, /"knows":\[/, 'the place request asks what each person knows');
  const hall = adv.sites.find((s) => s.id === 'great-hall');
  assert.deepEqual(hall.npcs[0].knows, ['The baron left by the north gate at midnight.']);
  assert.equal(hall.clues[0].leads, 'bell-tower');
  assert.equal(checkAdventure(adv, srd).errors.length, 0, 'the new fields are fine by the checker');

  // and the Director is shown them as lists
  const T = table(7, { adv });
  hero(T, 'p1', 'Bryn');
  const b = briefing(T.s, adv, srd, {});
  assert.match(b, /- Steward Orlin: the steward\. Voice: clipped\. Wants: no scandal\.\n  Knows: The baron left by the north gate at midnight\.\n  Hides: He was paid/);
  assert.match(b, /CLUES HERE AND WHERE THEY LEAD[^\n]*\n- Mud from the bell tower on the baron's boots\. -> The Bell Tower/);
  assert.match(b, /EXITS: bell-tower = The Bell Tower \(down to the square; about 1 hour\)/);
});

test('a person with nothing written for a field is shown without "undefined"', () => {
  const adv = { id: 'x', name: 'X', intro: '', quests: [], sites: [{ id: 'a', name: 'A', read: 'r', notes: 'n', npcs: [{ name: 'Nell' }], exits: [] }] };
  const T = table(7, { adv });
  const b = briefing(T.s, adv, srd, {});
  assert.match(b, /- Nell\.\n/);
  assert.doesNotMatch(b, /undefined/);
});
