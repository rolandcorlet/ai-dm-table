// Before each build: the rules data with every adventure's own monsters added, as one file all screens load.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { mergeAdventureMonsters } from '../director/engine/merge.js';
import { ADVENTURES } from '../director/data/adventures/index.js';
const srd = JSON.parse(readFileSync(new URL('../director/data/srd.engine.json', import.meta.url), 'utf8'));
const n = mergeAdventureMonsters(srd, ADVENTURES);
mkdirSync(new URL('../public/', import.meta.url), { recursive: true });
writeFileSync(new URL('../public/srd.json', import.meta.url), JSON.stringify(srd));
console.log(`srd.json: ${srd.monsters.length} monsters (${n} from the adventures), ${srd.spells.length} spells`);
