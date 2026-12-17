# Phase 21: Spoken Commentary Report

**Date:** 17 December 2026
**Result:** Built, then taken out of the game for now. Two commentators were recorded ahead of time with a free voice model: George calls the play and every name, and Fable adds a word after the big moments. Every one of the 22,347 player names in the game (academy players included) and 386 clubs has a recording, said the way British TV says it. In-game logic picked the lines and stitched each name into its phrase. It played in 2D and 3D and worked in a real browser match, then the owner chose to keep it outside the game for now. Matches show the written commentary only, the code and tools stay in the repository unused, and the recordings (93 MB) are kept on disk, not on GitHub.

Until this phase the match was silent apart from the whistle and the written feed. The aim was TV-style commentary that knows the moment ("an equaliser!", "a late winner!") and says the right name, for any of the 22,000 players, without a server or a paid voice service.

The key idea: **nothing is spoken live**. Every phrase and every name was recorded once, on a computer, into small files. During a match the game only picks clips and plays them back to back, with the name slotted between the two halves of a phrase. That keeps the game free and fast, and it works offline.

---

## 1. What was built

| File | What it is |
|---|---|
| `pipeline/commentary/phrases.json` | Every line the commentators can say: 64 moments for George (271 lines), 21 for Fable (81 lines). A line can hold one slot: `{name}`, `{club}` or `{n}` |
| `pipeline/commentary/pronunciations.json` | 405 hand-checked pronunciations: official spellings from the Premier League and UEFA guides plus TV versions for stars ("YUR-kuh-resh" for Gyökeres) |
| `scripts/commentary-names.ts` | Lists every name the game can show, with the language it should be read in, into `pipeline/commentary/build/names.json` |
| `pipeline/commentary/generate.py` | Records everything with the voice model: `phrases`, `names --shard i/n`, `pack`, and `say` (shows how one name will be read) |
| `src/ui/commentary/names.ts` | How TV calls a player (surname, "van Dijk", "Lautaro", Korean family names first) and the file each name is stored in |
| `src/ui/commentary/director.ts` | Turns each engine step into lines to say, with priorities. Pure logic, no sound |
| `src/ui/commentary/player.ts` | Loads the clips and plays them: decides whether there is room for a line, stitches names in, drops stale lines |
| `src/ui/commentary/director.test.ts` | Tests for the director, the no-repeat rule and the names |
| `src/ui/lib/sound.ts` | Gained `crowd()` (a murmur under the match) and an exported `audio()` |

What is **not** in the game now: the hooks in the match screen (`LiveMatch.tsx`), the Commentary button, the Save page tile and the crowd. They were removed in commit 1e0d8556 and can be restored from commit 4b3c96e4.

---

## 2. The voices: recorded ahead of time

- **Kokoro 82M** is a small open text-to-speech model (82 million parameters) that runs on an ordinary computer's processor. Two of its British voices were used: `bm_george` (lead) and `bm_fable` (co-commentator).
- It runs in a separate Python 3.10 environment in `voice-tools/` (not in the repository, because the model and its libraries are large). Kokoro needs Python older than 3.13, which is why it isn't the pipeline's 3.13.
- **Text-to-speech** means turning written text into audio. Kokoro first turns the text into **phonemes** (symbols for sounds, written in the IPA, the International Phonetic Alphabet), then turns the phonemes into sound. You can skip the first step and hand it sounds directly: `[Saka](/sˈɑːkʌ/)`.

### Why record ahead instead of speaking live?
- Live speech in the browser would need the model in every player's browser (hundreds of MB) or a paid server.
- Recordings are small: each name is about 4 KB (MP3 at 32 kbps, mono, 24 kHz), all phrases together 2 MB.
- The result is the same every time, so it can be checked.

### Cost in time
- About 0.85 s of processor time per name. 22,733 names took about 4 hours, split into 7 jobs running side by side (`--shard 0/7` to `6/7`; job *i* takes every 7th name). Files already made are skipped, so a run can stop and pick up again.

---

## 3. Saying names the way TV does

The hard part. The owner asked for names said "the way they pronounce them on TV": British commentators anglicise (Ødegaard is "OH-deh-gard", not the Norwegian sound).

### What is said: the called name
`callName()` in `names.ts` picks what a commentator says: the surname ("Saka"), with its particle ("van Dijk", "de Bruyne"), the known-as name for players TV calls by first name ("Lautaro", "Vinícius"), the family name for Korean, Chinese and similar names (it comes first: "Son"), and drops "Júnior". Each called name is stored in a file named by a **hash** (a short code computed from the text: 32-bit FNV-1a, written in base 36), so the game can find "Saka" without a lookup table. The list script checks that no two names share a code.

### How it is read, in order
1. **A hand-checked pronunciation** if there is one (`pronunciations.json`). A respelling like "sob-OSS-lye" is read syllable by syllable as English, with the stress on the capitals.
2. **English names as English**: given to Kokoro as plain text.
3. **Names in English letters from languages the reader can't handle** (Korean, Japanese, Russian, Arabic and others written in Latin letters): read as they look, stressed on the last syllable but one.
4. **Everything else**: espeak-ng (an open speech engine that knows many languages) gives the sounds in the name's own language, then a table turns each foreign sound into the nearest one an English commentator uses (`to_tv`): ø becomes "ur", the rolled r becomes the English r, Spanish θ becomes "s".

### Which language a name is in
A surname can belong to many countries. Each name gets the language most of its bearers speak: every real player with it votes 3 for his nationality's language, every name pool that contains it votes 1. That is why Díaz is Spanish even though the first Díaz found was French.

### Worked example: García
- espeak, Spanish: `ɡaɾθˈia` (gar-THEE-a, as in Spain).
- Spanish TV rules: θ → s, the tapped ɾ → English ɹ.
- Result: `ɡaɹsˈia`, "gar-SEE-a", what you hear on British TV.

---

## 4. Checking the recordings without listening

Nobody listened to 22,733 clips. They were checked by machine:

- **Speech recognition round trip:** every phrase clip was run through Whisper (a speech-to-text model) and what it heard was compared with what the line says. Lines it misheard were re-tested with silence around them; most came through, and the rest were very short pieces like "It's" that any recogniser misses.
- **Stitched lines:** each slotted line was joined with a real name ("Shot from Saka!") exactly as the game does and recognised as a whole. This found the biggest bug (below).
- **Levels:** every clip's loudness, peak and silence at each end were measured. All are within about 1 dB of each other, none clip (distort), and the silence is trimmed evenly.

### Bugs this found and fixed
- **A stray vowel before names.** Sounds were written with the stress mark at the start of the syllable (`ˈsɑːkʌ`). Kokoro learned from text with the mark just before the vowel (`sˈɑːkʌ`), and a mark before a consonant made it say a short vowel first: "Esaka", "a Haaland". 3,600 names were re-recorded.
- **Respelling syllables misread alone:** "iv" read as the Roman numeral, "shpor" spelled out letter by letter, "chez" read the French way (Sánchez came out "San-shay").
- **Spanish said the Spain way:** "fair-NAN-dayth" became "fer-NAN-dez".
- **Wrong languages:** Brown read as German, Joseph as Spanish, until the vote above.
- **"lead"** in "Arsenal lead." could be read like the metal; it is now pinned to "leed".

### Why not trust the recogniser for names?
It is built for common words. A name heard on its own comes back wrong even when it is right ("Saka" alone as "ZOKU", even read as plain English). So names were judged inside lines, and the final word is the owner's ear: sample lines are in `voice-tools/samples-pitchside/commentary-check/`.

---

## 5. Picking what to say: the director

`Director.step(state, result)` is called after every engine step with what happened (the action, such as a pass or a shot, and the events, such as a goal or a card) and returns lines in the order they are said. Each line has:

- **a priority:** 3 goals, red cards, half time, full time; 2 chances, cards, changes; 1 the run of play; 0 filler;
- **a time-to-live:** how many real seconds it may wait before it is stale (2 s for a pass, 25 s for full time);
- **a cut flag** for goals: stop whatever is being said.

### Goals are called for what they mean
The first matching rule wins: a penalty; a late goal (from the 85th minute) that levels or wins; a comeback (they were behind, now one up); an equaliser; the opener; back in front; extending the lead; a consolation (still two behind after 75 minutes); a header; one from distance. Then the scorer ("Gyökeres with the finish!"), a brace or hat-trick, the assist and, from the second goal, the score read out: club, number, club, number ("Arsenal two, Chelsea one").

### The co-commentator
Fable speaks after a chance or card with a 45% chance, after a goal 85%, and every 7 game minutes at most on how the game is going: quiet (9 minutes without a chance), chasing or holding on (late, one side ahead), one side on top (from the engine's momentum), or even.

### Speed rules
At 2× Fable speaks half as often. At 4× and 8× only goals, red cards, penalty misses, half time and full time are called.

### The numbers in one place (`DIRECTOR_TUNING`)
| Setting | Value | Meaning |
|---|---|---|
| `coAfter` | 0.45 | Chance Fable adds a word after a chance or card |
| `coGoal` | 0.85 | ... after a goal |
| `coGap` | 7 | Game minutes between his words on the game |
| `lull` | 9 | Minutes without a chance before he calls it quiet |
| `receive` | 0.35 | Chance a completed pass gets the receiver's name |
| `longRange` | 22 | Pitch units from goal for a long-range shot |
| `bigChance` | 0.3 | xG for "What a save!" or a big miss |
| `late` | 85 | From this minute a goal is late |

---

## 6. Saying it: the player

`Commentary` in `player.ts` plays through the Web Audio API (the browser's built-in sound system, which can schedule clips to the millisecond).

- **Before kick-off** it loads the manifest (which clips exist), the phrase pack and both squads' names: about 45 downloads.
- **Room to talk:** priority 0 is said only into silence (1.2 s after the last line); priority 1 waits in a short queue (three at most); priority 2 and 3 push the waiting run of play aside; a cut line stops everything.
- **Stitching:** a line's parts (first half, name, second half) are scheduled back to back 30 ms apart; 0.25 s between lines, 0.45 s when the other voice comes in.
- **No repeats:** each moment's lines are dealt from a shuffled deck (`Bag`), so the same line never comes twice running.
- **A name with no recording** falls back to a line without a name ("Shot!" instead of "Saka shoots!").

### Why pack the phrases into one file?
Hosting counts requests. 365 separate phrase clips meant about 420 downloads for a player's first match; one 2 MB file (`lines.bin`, every clip end to end, with each clip's position in the manifest) brings it to about 45. Each clip inside is a whole MP3, cut out by its position and decoded on its own.

---

## 7. How it was tested
- **Unit tests** (`director.test.ts`, 8 tests): over whole simulated matches, every line asked for exists in `phrases.json`; every goal is called, cutting in, with the scorer; the match opens with a kick-off line and ends with the right score; 8× keeps to the big moments; Fable speaks now and then but not too much; the deck never repeats; names are called the TV way.
- **A real browser match** (headless Edge): clips played in order with names, turning it off stopped it at once, 8× called only goals and the score, no missing files, no page errors. This found two bugs: the half-time line expiring behind a run of goal lines, and the full-time words cut off when the report opened. Both fixed.
- **The audio checks** in section 4.

---

## 8. Limitations
- **Not in the game now** (the owner's choice). To bring it back: restore `LiveMatch.tsx` and `SaveSettings.tsx` from commit 4b3c96e4, remove `public/audio/commentary/` from `.gitignore` and commit the folder, or host it elsewhere.
- **Names recorded on their own** can sound a little "end of sentence" in the middle of a line. Recording each name inside a short sentence and cutting it out would sound more natural, at the cost of re-recording all of them (about 4 hours).
- **The recogniser can't judge names**, so rare names still need a human ear. A bad one is fixed by adding it to `pronunciations.json` and re-recording that one file.
- **One recording per called name:** two players called "Silva" from different countries sound the same.

---

## 9. How to check this yourself
1. Hear how a name will be read: `voice-tools/.venv/Scripts/python -I -X utf8 pipeline/commentary/generate.py --tools voice-tools say Gyökeres hu` prints what Kokoro is given.
2. Listen to the samples in `voice-tools/samples-pitchside/commentary-check/` (single names and six stitched moments in `lines/`).
3. Run the tests: `npx vitest run src/ui/commentary`.
4. Rebuild the name list: `npx tsx scripts/commentary-names.ts` (prints the count per language).
