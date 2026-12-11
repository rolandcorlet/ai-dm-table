# AI Dungeon Master Table

Two ways to play, from the front page:

## Campaign table (the full game)

The **D&D 5e AI Director** from the Osmotic-Expanse repo (`dnd/director`), running on the web. Nothing to install.

- **An AI Dungeon Master.** On the Director tab choose an AI (Gemini, Claude, OpenAI, OpenRouter, Groq, Ollama, LM Studio and more), paste a key, press Test, then pick Co-pilot (you approve each turn) or Auto.
- **Campaigns.** The Ashen Crown of Sundermark (levels 1 to 10), The Lantern of Thornwick Ford (1 to 3), or a blank campaign with your own story seeds.
- **Characters.** Players join on their phones (QR code), pick a ready-made hero or build one in six steps, and level up as they go.
- **A rules Engine** that owns every number: checks, saves, initiative, attacks, spells and slots, conditions, death saves, rests, XP.
- **3D physics dice** tumble across every screen for each d20 the Engine rolls.
- **Kokoro voice** reads the narration, running in the browser. On the Voice tab, "A speech server" with a blank address means Kokoro in this browser; type an address to use your own speech server.
- **Three screens:** the DM's console (`/director.html`), players (`/player.html`) and a shared table or TV screen (`/table.html`).

How it runs: the game lives in the **DM's browser tab**. That tab is the "server": it holds the Engine, the saved game and the AI key, and talks to the AI. Other screens reach it through Supabase Realtime. So the DM's tab has to stay open while you play, and the game is saved in that browser (use the Saves tab to keep copies, or its Supabase backup).

### Saved games and the automatic backup

The game lives in the DM's browser. Every save, and the autosave every five minutes (the first one 45 seconds after play starts), is also copied to the Supabase table `dm_backups` by itself.

- Each browser makes its own **backup code**, shown on the Saves tab. Only that code opens that browser's copies: the table cannot be read directly, and only a hash of the code is stored.
- On a new computer or browser, paste the old code on the Saves tab, press "Use this code", then "Show the backups" and bring a game back.
- Your books and your AI keys are never copied.
- The code is in `campaign/backup.js`. It answers the requests `director/slots.js` already makes, so the Director's own saves code is unchanged.

### Books, campaigns and your own rule books

- **Built in:** the System Reference Document 5.1 (12 classes, 9 races, 319 spells, 334 monsters, 239 magic items, the rules), The Ashen Crown of Sundermark and The Lantern of Thornwick Ford.
- **Books tab:** paste text or add a PDF, text or JSON file. Stat blocks and spells in the usual 5e layout are read at once; anything else, and whole campaigns, are read by the AI chosen on the Director tab. A converted campaign joins the adventure list (Saves, New game).
- **Your own core rule books:** on the Books tab, "Add my book text files" reads your plain-text Player's Handbook, Monster Manual and Dungeon Master's Guide, the same files the desktop Director's "Import my books" reads.
- Everything you add stays in the DM's browser (IndexedDB). Nothing is uploaded to the website or committed to this repo. Players' screens get the spells, monsters and character options from the DM's tab while they sit at the table; the rules text stays with the DM.
- **Pictures** (map uploads, a converted campaign's maps and art) go to the Supabase storage bucket `maps`, and the site passes `/maps/<name>` through to it (`vercel.json`). The bucket takes images only, 15 MB at most, named by their contents. See `campaign/pictures.js`.

### How the books and campaigns are laid out for the AI

The AI can only run what it is shown, so the layout matters as much as the words.

- **Rules are rule cards** (`director/engine/rulecards.js`). The rules used to be kept as 33 chapters; looking up "falling" answered with the introduction to Traps, and "grappling" with the paragraph before the grapple rule. Each chapter is now cut at its own headings into 336 cards, one rule each, under the name a table uses, with where it sits in the book. The words are unchanged. Your own books' pages and converted books are cards too, with book and page.
- **`look_up_rules`** answers with the one card asked for, whole, and names the cards next to it.
- **The rule comes to the AI by itself.** When a player says they try something the books have a rule for (grapple, shove, hide, jump, fall, cover, knock out, ready an action, break a door and about thirty more), the next briefing carries that rule word for word under THE RULE BOOK ON WHAT WAS JUST TRIED, so it is run as written instead of made up.
- **Converted campaigns: each place from its own chapter.** The converter used to write a place from the first two parts of the book that shared any word of its name, which for "The Great Hall" was often the introduction. It now remembers which parts listed each place and ranks the parts by the place's name, so each place is written from the text that describes it.
- **People say what they know.** A person can carry `knows` (one fact per entry) and `secret`; a place can carry `clues`, each with where it leads. The converter is asked for them, the briefing shows them as lists, and the place card on the DM's Run tab shows them. An answer a player asks for is no longer buried in a paragraph of notes.
- **Exits say where they go**: the place's name, the travel time, and whether the party has been there.
- **Pasted rules text** is cut between paragraphs, never mid-sentence.

- **The AI asks when a player's words are not clear** (`director/engine/unclear.js`, and "When it is not clear what a player means" in the instructions). "I attack" with several enemies and none named, a spell with no name, "let's go" with several ways on, "I open it" with several things to open, or words too thin to act on: the briefing lists it under NOT CLEAR YET with the choices the scene has, and the AI is told to ask one short question and stop, with no roll and no outcome on a guess. It is told not to ask when the meaning is plain, and to ask only once.

Both built-in campaigns are in this layout too: The Lantern of Thornwick Ford (8 facts people know, 2 secrets, 14 clues) and The Ashen Crown of Sundermark (22 facts, 4 secrets, 25 clues). Every entry was taken from the campaign's own notes, people and checks; no story was added and the notes were left as they were. The versions before this are in the commit before "Both campaigns in the new layout".

### What the table remembers

The D&D Director now has the "cast" memory the Osmotic Expanse Director and the Skeleton already had, with one addition:

- **Cards** for people, factions and places, each with short facts. The AI writes them with its `remember` tool (and the chronicle adds more when the party leaves a place); the DM can add and clear them on the Chronicle tab.
- **Threads** are unfinished business: a promise, a debt, a grudge, a threat, someone spared or wronged. A thread stays open, and is put in front of the AI every turn under UNFINISHED BUSINESS, until `settle_thread` closes it with how it ended. New trouble on a settled thread opens it again.
- The AI's instructions have a new section, "The world remembers": consequences come back through the people and places in the story, and never as an invented penalty, number or rule.
- Players see what they have been told under "What the party knows" on their Story tab. Facts marked as not told stay with the DM.

### Changes to carry back to Osmotic-Expanse

`director/` started as a straight copy of `Osmotic-Expanse/dnd/director` (with `data/` from `dnd/data`). These files were then changed here, and the same changes belong in the original:

| File | Change |
|---|---|
| `engine/ledger.js` | `cast.remember`, `cast.settle`, `cast.forget`; players' view of the cast |
| `engine/rulecards.js` | new: the rules as rule cards, `findRules`, `rulesFor` |
| `engine/unclear.js` | new: what a player said that cannot be acted on yet |
| `data/adventures/lantern.js`, `ashen-crown.js` | `knows`, `secret` and `clues` added |
| `brain/convert.js` | `partsFor` (each place from its own part of the source); `knows`, `secret`, `clues` asked for; rules text cut between paragraphs |
| `docs/CONVERTER-PROMPT.md`, `docs/AUTHORING.md` | `knows`, `secret`, `clues` |
| `brain/tools.js` | `remember` and `settle_thread` tools; `look_up_rules` answers from the rule cards |
| `brain/director.js` | UNFINISHED BUSINESS and PEOPLE AND PLACES in the briefing; THE RULE BOOK ON WHAT WAS JUST TRIED; NOT CLEAR YET; people's Knows and Hides; CLUES; exits with names |
| `brain/instructions.md` | the sections "The world remembers" and "When it is not clear what a player means" |
| `brain/chronicle.js`, `brain/manager.js` | the chronicle returns a CAST list, which joins the memory; `recall` searches the cards |
| `public/app.js` | Chronicle tab cards, "What the party knows", the Books tab's own-books card and two web hooks (`window.DND_WEB`, `window.DND_BOOK_PICTURE`) |
| `test/cast.test.js`, `test/rulecards.test.js`, `test/layout.test.js`, `test/unclear.test.js` | new tests |

`cd director && node --test` runs the Director's tests (264 pass). The changes to what the AI is told have **not** been run through the bench with a real model here: run `tools/bench.mjs` on your computer before trusting them in a long game.

What makes the Director run in a browser is in `campaign/`:

- `campaign/host.js`: the Director's `server.js` without the web server, for the DM's tab
- `campaign/books.js`: the Books tab's server side and the own-books importer
- `campaign/pictures.js`: the picture store
- `campaign/boot.js`: starts each screen, answers the screens' server calls, adds the 3D dice, Kokoro and the QR button
- `campaign/link.js`: messages between screens (large ones are sent in pieces)
- `campaign/shims/`: stand-ins for Node's file system (kept in the browser's IndexedDB), path and crypto
- `vite.config.js`: the small plugin that wires those in

Rules content comes from the System Reference Document 5.1 by Wizards of the Coast LLC, licensed CC-BY-4.0.

## Quick table (dice, fog and narrator only)

A lighter shared tabletop with no rules or characters:

- **3D physics dice.** d4, d6, d8, d10, d12, d20 and d100, simulated with Rapier (compiled to WASM) and drawn with Three.js. They tumble across the map on every screen.
- **Fog of war.** The DM paints the fog away or back with a brush, and players watch it lift in real time.
- **AI narration.** The DM writes a one-line note. An AI turns it into a short scene with character lines, and each character speaks in its own voice. Captions on every screen follow the DM's audio.
  - **Story AI** (⚙ AI & voice settings): this site's server (Claude, key kept on Vercel), Anthropic, OpenAI, OpenRouter, Groq, Ollama or LM Studio on your own computer, or any custom server with an OpenAI-compatible or Anthropic-style API. It has buttons to test the connection, list the models and test a model.
  - **Voice:** Kokoro by default. It's free, needs no key, and runs in the DM's browser with WebGPU, or more slowly on the CPU. The model downloads once and the browser caches it. The OpenAI voice is an option, using the server's key; it follows acting directions such as "gruff, whispering" and players can hear it on their phones. There's also a custom speech server option (any OpenAI-compatible `/audio/speech` server, such as Kokoro-FastAPI on your own computer), with browser voices as the backup.
- **Phone join.** Players scan a QR code, type a name, pick a dice colour and play. No accounts.

## How the dice stay fair and in sync

The player who rolls picks the results with `crypto.getRandomValues` and broadcasts them with a physics seed. Every screen simulates the throw from that seed, checks which face lands up, and relabels that die so the face shows the agreed number. The tumble is a real physical simulation everywhere, and every screen always shows the same result, even when devices' floating point differs.

## Run locally

```bash
npm install
npm run dev
```

With no Supabase set up, the app runs in **local mode**: tabs on the same computer sync through `BroadcastChannel`. Open one tab as DM and another at `?room=CODE` to try it.

To test the AI functions locally too, use `npx vercel dev` in place of `npm run dev`.

## Environment variables

| Variable | Where | What for |
|---|---|---|
| `VITE_SUPABASE_URL` | build | Supabase project URL. Turns on online multiplayer. |
| `VITE_SUPABASE_ANON_KEY` | build | Supabase anon (publishable) key. |
| `ANTHROPIC_API_KEY` | server | Optional. The built-in story AI. Without it, choose another AI server in settings. |
| `NARRATION_MODEL` | server | Optional. Default `claude-haiku-5-5`. |
| `OPENAI_API_KEY` | server | Optional. The premium voice engine (`gpt-4o-mini-tts`). Kokoro needs no key. |
| `TTS_MODEL` | server | Optional. Default `gpt-4o-mini-tts`. |
| `TABLE_PASSWORD` | server | Recommended. Only someone who knows it can trigger narration, so strangers can't spend your API credit. Enter it in the DM's Narrator → Settings. |

With no server keys at all, everything still works: Kokoro does the voices, and you can point the story AI at your own key or a local Ollama. "Perform as written" voices your own typed script (`Name: line`).

Keys typed into AI settings are saved only in the DM's browser, and requests go straight from that browser to the AI server.

Supabase needs no tables. It uses Realtime broadcast and presence channels only.

## Deploy (Vercel)

1. Push this folder to a GitHub repo.
2. Import it in Vercel. It's detected as a Vite project, and `api/*.js` become serverless functions.
3. Add the environment variables above, then redeploy.

## Files

- `src/main.js`: screens, UI and message handling
- `src/net.js`: Supabase Realtime, or BroadcastChannel as a fallback
- `src/dice.js`: dice geometry, Rapier simulation, playback
- `src/map.js`: procedural dungeon, image maps, fog of war
- `src/cast.js`: the voice cast (character types mapped to Kokoro and OpenAI voices) and the story prompt
- `src/ai.js`: story AI servers, connection and model tests
- `src/voice.js`, `src/kokoro.worker.js`: Kokoro in a background worker, the custom speech server, audio playback
- `src/narrator.js`: captions synced to the DM's audio, and the voice engines
- `api/narrate.js`: Claude scene writing, and signing of lines
- `api/tts.js`: streams voice audio, but only for lines `narrate` signed

## Ideas for next steps

Player tokens that can be dragged on the map, pinch-zoom on phones, uploading map images to Supabase Storage, and a d20 advantage/disadvantage button.
