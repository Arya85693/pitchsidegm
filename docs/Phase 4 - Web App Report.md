# Phase 4: Web App Report

**Date:** 10 December 2026
**Result:** Done. PitchsideGM is playable in the browser. You can start a save in either start mode, pick a line-up and tactics, play through a season, close the browser, come back and carry on. Saves live in the browser's own database, are written automatically after every action, and can be exported to a file and imported again. The simulation runs on a background thread, so the page never freezes.

**Changed since:** every screen was redesigned, the navigation grouped into sections, picking a club became a club select screen, and a guided tour and How to play page were added ([Phase 19](Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md)).

Phase 3 made a season loop that runs from the command line. This phase puts it in front of a player. It adds three layers:
- the **storage layer** (`src/db`), which keeps saves in IndexedDB;
- the **game layer** (`src/game`), which runs the engine in a Web Worker and passes messages to and from React;
- the **interface** (`src/ui`): the routes, the screens and the Floodlit theme.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/db/db.ts` | The Dexie database: two tables, `saveIndex` and `worlds` |
| `src/db/saves.ts` | List, load, write and delete saves; export and import `.pitchside` files; ask for persistent storage |
| `src/game/protocol.ts` | The message types between the page and the worker: `Command`, `Reply`, `Envelope`, `PlayMode` |
| `src/game/worker.ts` | The simulation worker: owns the live `GameWorld`, runs each command, autosaves, replies |
| `src/game/GameContext.tsx` | React side: starts the worker, sends commands, holds the latest world, exposes `useGame()` and `useWorld()` |
| `src/ui/App.tsx` | Routes, and the `RequireSave` guard that reopens your last save after a refresh |
| `src/ui/screens/Home.tsx` | Title screen: new game, continue, import |
| `src/ui/screens/NewGame.tsx` | Start mode, league, club |
| `src/ui/screens/GameShell.tsx` | The in-game frame: top bar, Continue controls, navigation, ticker, busy bar |
| `src/ui/screens/Dashboard.tsx` | Next match, form, squad status, news, table snippet, top performers |
| `src/ui/screens/Squad.tsx` | Formation, tactics, the XI on a pitch, the squad list |
| `src/ui/screens/Table.tsx`, `Fixtures.tsx`, `Match.tsx`, `Leaders.tsx` | League tables, fixtures and results, match reports, league leaders |
| `src/ui/screens/Club.tsx`, `Player.tsx` | Club and player profiles |
| `src/ui/screens/SaveSettings.tsx` | Rename, export, storage status |
| `src/ui/components/bits.tsx` | Shared building blocks: badges, ratings, form dots, bars, panels |
| `src/ui/components/Ticker.tsx` | The broadcast-style results strip under the navigation |
| `src/ui/lib/select.ts`, `lineup.ts`, `format.ts` | Read-only helpers, the auto line-up, number and money formatting |
| `src/styles.css` | The Floodlit theme as Tailwind 4 tokens and a few component classes |
| `scripts/ui-smoke.ts` | Plays the app in headless Microsoft Edge and screenshots each screen |
| `scripts/make-test-save.ts` | Builds a `.pitchside` save that is already N seasons in |
| `scripts/ui-career.ts` | Imports that save into the app and screenshots the career screens |

Screens that belong to later phases plug into the same frame and are covered in their own reports: **Live match** (Phase 5), **Scout** (Phase 6), **Finances** (Phase 8), **Transfers** (Phase 9) and **News** (Phase 10).

---

## 2. The architecture in one picture

```
 ┌─────────────────────── Main thread (the page) ───────────────────────┐
 │  React screens ── useGame().run(command) ──┐                          │
 │        ▲                                   │ postMessage(Envelope)    │
 │        │ setWorld(world)                   ▼                          │
 │  GameProvider  ◄────────── Reply ──── ─────┼──────────────────────────┤
 └────────────────────────────────────────────┼──────────────────────────┘
                                              │
 ┌──────────────────── Web Worker (background thread) ──────────────────┐
 │  worker.ts: holds the one live GameWorld                              │
 │    switch (command.type) → newGame / playDay / playUntil / setLineup… │
 │    then writeWorld(world)  ─────────────► IndexedDB (Dexie)           │
 │    then post({ type: "world", requestId, world })                     │
 └───────────────────────────────────────────────────────────────────────┘
```

The rules are:
- **The worker owns the world.** Only the worker changes it.
- **The page only displays and asks.** Every screen reads the latest copy of the world and sends commands. No screen ever changes the world directly.
- **Every command ends with a save.** After any command, the worker writes the world to IndexedDB, then sends it back.

This is the separation Phase 0 planned for: the engine is pure TypeScript with no browser code, so it can be moved to a worker without any changes.

---

## 3. Why the engine runs in a Web Worker

JavaScript in a web page runs on one thread, the **main thread**, which also handles clicks, scrolling and drawing. If that thread is busy for two seconds, the page freezes for two seconds: buttons don't respond and animations stop.

Simulating football is heavy work. One match with the real engine takes about 9 ms. A season of all five leagues is about 1,750 matches, plus the daily finance, transfer market and news work. "Simulate to end of season" takes many seconds of solid computing. On the main thread, the page would lock up for that whole time.

A **Web Worker** is a second JavaScript thread that the browser runs in the background. It has no access to the page itself (no `document`, no React), but it can run any pure code, use IndexedDB and `fetch`, and talk to the page by passing messages. That makes it a good fit for `src/engine`, which was written from day one with no browser code in it.

The worker is created by Vite's standard pattern:

```ts
new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
```

Vite sees this line at build time and bundles `worker.ts` (with the engine and Dexie) as a separate file.

**The visible result.** While the worker simulates, the page keeps working. You can browse the table or a player page while a season is being played, and the busy bar at the bottom shows the game date the worker has reached.

---

## 4. How commands and replies flow

### The messages (`protocol.ts`)
Every message from the page is an `Envelope`: a `requestId` plus a `Command`.

| Command | What the worker does |
|---|---|
| `new` | Fetches `world.json`, calls `newGame()` with the chosen club, start mode and seed |
| `load` | Reads a save from IndexedDB |
| `loadWorld` | Uses a world object passed in directly |
| `play` with a `PlayMode` | Plays days: `day`, `week`, `toMatchday` or `toSeasonEnd` (table below) |
| `playUserMatch` | Plays today, using the match you just watched for your fixture if there is one (Phase 5) |
| `setLineup` | Stores your line-up, or `null` to let the assistant pick each match |
| `setTactics` | Changes your club's tactics |
| `rename` | Renames the save |
| `toggleShortlist` | Adds or removes a player from the scouting shortlist (Phase 6) |
| `bid`, `respondOffer`, `renew`, `release`, `setListed` | Transfer market actions (Phase 9) |
| `save` | Does nothing, so the automatic save after it is the whole point |
| `close` | Forgets the open world |

Every reply carries the same `requestId` back, so the page knows which request it answers:

| Reply | Meaning |
|---|---|
| `{ type: "world", requestId, world }` | Done; here is the updated world |
| `{ type: "progress", requestId, date }` | Still working; the simulation has reached this date |
| `{ type: "error", requestId, message }` | The command failed; here is a message to show |

### The play modes

| Mode | Stops when |
|---|---|
| `day` | After one day |
| `week` | 7 days have passed, or it is your match day, or the season is complete |
| `toMatchday` | It is your match day (before kick-off), or the season is complete |
| `toSeasonEnd` | Every fixture has been played (up to 420 days) |

`toMatchday` stops **before** kick-off on purpose. That gives you a chance to pick the team and choose between "Quick sim" and "Watch match". The multi-day modes also stop early when a club bids for one of your players (`offersToUser > 0`, added in Phase 9), so you never miss a bid.

### The page side (`GameContext.tsx`)
`GameProvider` keeps:
- `pending`: a map from `requestId` to the `resolve`/`reject` functions of a Promise;
- `world`, `busy`, `progressDate` and `error` as React state.

`run(command)` gives each request a new id, marks the app busy, stores the Promise's callbacks under that id and posts the envelope. When a reply arrives:
- `progress` updates the date shown in the busy bar;
- `world` stores the new world (React re-renders every screen), remembers the save id in `localStorage` under `pitchsidegm:lastSave`, and resolves the Promise;
- `error` shows the message in a red banner and rejects the Promise.

Because `run` returns a Promise, a screen can wait for a command to finish:

```ts
const start = async () => {
  await run({ type: "new", snapshotUrl: SNAPSHOT_URL, options: { userClubId: clubId, startMode: mode, seed } });
  navigate("/dashboard");
};
```

### A worked example: pressing "Continue"
1. `GameShell` calls `run({ type: "play", mode: "toMatchday" })`. The busy bar appears.
2. The worker calls `playUntil(world, simulate, stop, 400, inbox)`. Each day it checks the stop condition.
3. The stop condition is `userMatchToday(x) || seasonComplete(x) || (x.meta.date.endsWith("1") && progress(x))`. `progress` posts the date and returns `false`, so it reports progress without stopping. Because of `endsWith("1")`, that happens on the 1st, 11th, 21st and 31st of each month, about three updates a month. That is enough for the bar to move without flooding the page with messages.
4. When your match day arrives, the loop stops. The worker writes the world to IndexedDB and posts it back.
5. React shows the dashboard with "Match day", and the top bar now offers "Team", "Quick sim" and "Watch match".

**Why piggyback progress on the stop condition?** `playUntil` already checks a condition before every day. Reusing that hook meant the engine's season loop needed no changes and no knowledge of workers or messages.

### What it costs
Each reply sends the whole world back. The browser copies it (a "structured clone"), since threads don't share memory. A new save's world is about **2.9 MB as JSON**, and copying it in Node takes about **75 ms**. This happens once per command, not once per day, so it isn't noticeable. It does grow with the save, since history, news and retired players accumulate (see Limitations).

---

## 5. Saves in IndexedDB

### Why IndexedDB
IndexedDB is a database built into every browser. It stores structured objects (not just strings, unlike `localStorage`), handles hundreds of megabytes, and works inside a Web Worker. It is free, needs no account and no server, and the player's data stays on their own device. **Dexie** is a thin library that gives IndexedDB a clean, promise-based API.

### The tables (`db.ts`)

```ts
this.version(1).stores({
  saveIndex: "id, updatedAt",
  worlds: "id",
});
```

| Table | Rows | Used for |
|---|---|---|
| `saveIndex` | One small row per save: name, club, season, date, start mode, `updatedAt` | The title screen's save list |
| `worlds` | One row per save: the whole `GameWorld` | Loading and saving the game |

**Why two tables?** The title screen only needs names and dates. Reading the full worlds just to list them would mean loading several megabytes per save. The index table keeps the list instant however many saves there are or however large they grow. `listSaves()` sorts by `updatedAt`, newest first.

`writeWorld()` writes both rows in **one transaction**, so the list and the world can never disagree: either both are written or neither is.

### Why one object per save
Phase 3 made `GameWorld` a single object. Saving is one `put`, exporting is one `JSON.stringify`, and a future cloud save (Phase 13) is one upload. The cost is that every save rewrites the whole object, which is fine at today's sizes.

### Autosave after every command
At the end of the worker's message handler:

```ts
if (world) await writeWorld(world);
post({ type: "world", requestId, world });
```

Every command, whether a whole season or a line-up change, is saved before the page hears it finished. There is no "Save" button to forget and no unsaved progress to lose if the tab closes. The Save screen says so: "saved automatically after every action".

### Reopening after a refresh (`RequireSave`)
A refresh starts a new worker with no world in it. The routes inside a save are wrapped in `RequireSave`:

1. If a world is open, show the screen.
2. Otherwise read `pitchsidegm:lastSave` from `localStorage` and send `load`.
3. While loading, show "Opening your save…".
4. If there is no last save, or loading fails, clear the key and go to the title screen.

So you can refresh `/table` or bookmark `/player/p618878` and land back on the same page.

### Persistent storage
Browsers may delete a site's data when the device runs short of space. `requestPersistentStorage()` calls `navigator.storage.persist()`, which asks the browser to keep it. The title screen asks on load, and the Save screen shows the answer: "Granted: the browser won't clear this save to free space" or "Not granted: export backups now and then". Browsers decide by themselves (Chrome and Edge often grant it to sites you use a lot), so the game can only ask.

---

## 6. Export and import (`.pitchside` files)

A save can be exported to a file, to back it up or move it to another browser or device.

**Export (`exportSave`):**
```ts
const json = JSON.stringify({ format: FILE_MAGIC, version: 1, world });
const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
return new Response(stream).blob();
```
The Save screen turns the blob into a download named after the save, with anything that isn't a letter, digit, `_` or `-` replaced by `_`. For example "Arsenal · 2026/2027" becomes `Arsenal_2026_2027.pitchside`.

**Import (`importSave`):** the reverse, through `DecompressionStream("gzip")`. It checks that `format` is `"pitchsidegm-save"` and that a `world.meta` exists, and otherwise refuses with "This file is not a PitchsideGM save." Then it writes the world to IndexedDB and the save appears in the list.

**Why gzip?** Game data is very repetitive: the same keys (`"finishing"`, `"clubId"`…) thousands of times. A new save is **2.88 MB of JSON and 374 KB gzipped**, about 7.7 times smaller. `CompressionStream` is built into modern browsers, so no library is needed. Node's `zlib.gzipSync` writes the same format, which is how `scripts/make-test-save.ts` builds test saves from the command line.

**Why a format tag and a version?** `format` stops someone importing a random gzip file. `version: 1` lets a future release recognise old files and upgrade them.

---

## 7. The screens

### Routes (`App.tsx`)

| Path | Screen | Notes |
|---|---|---|
| `/` | Home | Title, save list, import |
| `/new` | New game | Start mode → league → club |
| `/dashboard` | Dashboard | "Home" in the navigation |
| `/squad` | Squad and line-up | |
| `/table`, `/table/:leagueId` | League table | Your league by default |
| `/fixtures` | Fixtures and results | |
| `/match/:fixtureId` | Match report | |
| `/live/:fixtureId` | Live match | Phase 5 |
| `/club/:clubId`, `/player/:playerId` | Profiles | |
| `/leaders` | League leaders | "Stats" in the navigation |
| `/scout`, `/finances`, `/transfers`, `/news` | | Phases 6, 8, 9, 10 |
| `/save` | Save settings | |
| anything else | | Redirects to `/` |

Everything from `/dashboard` down sits inside `RequireSave` and `GameShell`, so these screens can call `useWorld()` and rely on a world being open.

### The game frame (`GameShell.tsx`)
A sticky top bar shows your badge, club, season and date, and your next opponent. The main button changes with the situation:

| Situation | Controls |
|---|---|
| Normal day | **Continue** (to the next match day) with a ▾ menu: Next day, Next week, To next match day, Simulate to end of season |
| Your match is today | Team, **Quick sim**, **Watch match** |
| Season complete | **Start next season** |
| Watching a live match | A pulsing "Live match" marker, no controls |

While the worker is busy, every control is disabled and a bar at the bottom says "Simulating" with the date reached. Errors appear in a red banner with a Dismiss button. The navigation shows a badge on Transfers when bids are waiting for you.

### New game
1. **Start mode.** "Start of season" (with the first matchday's date) or "Live: today's table" (with the snapshot date, and a pulsing marker).
2. **League.** One button per league.
3. **Club.** Cards sorted by strength, showing the strength (average overall of the best 11), squad value and, in Live mode, the current real league position.

"Take charge" sends `new` with a random seed (`Math.random() * 2³¹`) and opens the dashboard.

### Dashboard
Next match (both clubs' strength and form), the last five results with a link to the last match report, squad status (injured with return date, suspended, and up to four players below 75% condition), the latest five news items, a seven-row slice of the table centred on your club, top performers and a small club panel (strength, squad size, formation, any points adjustment).

### Squad
- The formation's 11 slots drawn on a vertical pitch.
- Each circle shows the player's **rating in that position** (`ratingInPosition`), so a centre-back pushed to full-back shows his reduced number.
- Tap a slot, then a player in the list, to put him there. If he was already in another slot, the two swap; otherwise the displaced player goes to the bench.
- Formation, mentality, pressing, tempo and width are drop-downs. Changing formation re-picks the XI for the new shape.
- "Auto pick" fills the team; "Let the assistant pick each match" clears your line-up (`setLineup null`), so the engine picks the best XI every match.
- Problems are listed in red ("Saka is injured.", "Slot 4 is empty.").

The **auto line-up** (`src/ui/lib/lineup.ts`) works like this:
- The goalkeeper slot is filled first.
- The other slots follow, the one with the strongest available candidate first.
- Each slot takes the remaining available player with the best score:
  `ratingInPosition × (0.85 + 0.15 × condition / 100)`
- The bench gets the best spare goalkeeper, then the best remaining players, up to 9.

*Worked example:* an 80-rated winger at 60% condition scores 80 × 0.94 = 75.2; a 77-rated winger at full fitness scores 77 × 1.00 = 77. The fresh player starts. Condition matters, but only at the margin.

If a saved line-up goes stale (someone is injured, suspended or sold), the match doesn't break. Phase 3's `sheetFromUserLineup` fills any empty slot with the best available player.

### The other screens

| Screen | What it shows |
|---|---|
| Table | All five leagues; coloured bars for Champions League, Europa League, Conference League and relegation places; form; an asterisk on points that include an adjustment. Built by Phase 3's `leagueTable()`, so La Liga and Serie A use head-to-head |
| Fixtures | Your season as one list, or any league round by round; real-life results in a Live save carry a "real" tag |
| Match report | Score and scorers, a stats comparison with bars, a timeline of key events (`45+2'`), match ratings for both XIs |
| Leaders | Top 10 for goals, assists, average rating (only players with at least half the appearances of the league's busiest player, so one 9.0 cameo can't top it) and clean sheets |
| Club | Stadium, manager ("You" for your club), position, strength, squad value, weekly wages, squad, results, tactics |
| Player | Overall, potential, attributes as bars, contract, season stats; later the career chart (Phase 7) and transfer panel (Phase 9) |
| Save | Rename, export, start mode, snapshot date, seasons completed, storage status |

### Shared pieces
- **`bits.tsx`:**
  - `ClubBadge` shows the real crest, or a monogram in club colours if the hosted image fails to load, so a missing badge never breaks a screen.
  - `Rating`, `MatchRating`, `FormDots`, `PosTag`, `Bar`, `Panel`, `PageTitle` and `Empty` keep the screens consistent.
- **`Ticker.tsx`:** the last 10 results in your league, in an orange-labelled strip under the navigation, like a TV results bar.
- **`format.ts`:**
  - `money()` gives €85.5M, €950K or €1.25B; `wage()` gives "€200K/wk"; `shortName()` gives "B. Saka".
  - `ratingTone()` colours a rating orange from 85, mint from 78, white from 70, muted from 62 and dim below.
- **`select.ts`:** read-only helpers so screens don't repeat logic, such as `squad()` (sorted by position group, then overall), `seasonTotals()` and `teamStrength()` (average overall of the best 11).

---

## 8. The Floodlit theme (`src/styles.css`)

Phase 0 chose the look: a night match under the lights. Tailwind 4 lets the colours be declared once as theme tokens:

```css
@theme {
  --color-bg: #0e1a14;
  --color-card: #16261d;
  --color-accent: #ff6b2c;
  --color-pos: #4cc38a;
  --color-neg: #f0605d;
  ...
}
```

Each token automatically becomes utility classes: `--color-card` gives `bg-card`, `border-card` and `text-card`. Screens write `bg-card text-muted` instead of hex codes, and changing a colour means changing one line.

| Token | Hex | Use |
|---|---|---|
| `bg` | `#0e1a14` | Page background |
| `card` / `card-hover` / `raised` | `#16261d` / `#1c3025` / `#213829` | Panels, hovered rows, inputs and secondary buttons |
| `line` / `line-strong` | `#27402f` / `#36573f` | Borders and dividers |
| `text` / `muted` / `dim` | `#eef3ec` / `#a9bbad` / `#7f9585` | Text from strongest to weakest |
| `accent` | `#ff6b2c` | Primary buttons, selection, focus ring, live marker |
| `pos` / `neg` / `warn` | `#4cc38a` / `#f0605d` / `#f2b84b` | Wins and good numbers, losses and problems, warnings and keepers |
| `pitch` / `pitch-line` | `#1f6b3f` / chalk at 55% | The squad screen's pitch |

A few hand-written component classes cover what repeats everywhere:

| Class | What it does |
|---|---|
| `.card` | Card background, a 1 px border, 10 px rounded corners |
| `.num` | Barlow Condensed with **tabular numbers**, so digits line up in columns like a scoreboard |
| `.label` | Small uppercase spaced caption in the muted colour |
| `.btn`, `.btn-primary` | Condensed uppercase buttons; the primary one is kit orange with dark text |
| `.table-broadcast` | Uppercase headers, thin row lines, hover highlight |

Also: an orange `:focus-visible` outline for keyboard users, orange text selection, `color-scheme: dark` so form controls and scrollbars match, and the news marquee animation (Phase 10), which stops when the system asks for reduced motion.

---

## 9. How the UI was tested: driving a real browser

Unit tests cover the engine, but they can't show that a button works or a screen renders. For that, the project uses scripts that **drive the real app in a real browser** and take screenshots.

### Tools
- **playwright-core.** The Playwright library without its bundled browsers. Instead of downloading Chromium, it launches the **Microsoft Edge already installed on Windows**:
  ```ts
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  ```
  "Headless" means Edge runs without a window. Nothing appears on screen, but pages render exactly as normal.
- Every script listens for `pageerror` (uncaught exceptions) and console errors, and prints them at the end, or "no page errors".

### `scripts/ui-smoke.ts`: a new save, start to finish
With the dev server running, it:
1. Opens the title screen.
2. Clicks "New game", picks a club (`CLUB`, default Arsenal) and a start mode (`MODE=live` for Live), clicks "Take charge" and waits up to 60 s for the dashboard.
3. Opens the squad screen.
4. Clicks Continue and waits up to 120 s for "Watch match".
5. Watches the match at 8× for 6 seconds, opens the Subs panel, skips to the end and opens the match report (Phase 5).
6. Visits the table, the leaders and a player page.
7. Runs two scouting searches (Phase 6).
8. With `FULL_SEASON` set, clicks "Simulate to end of season" and prints how many seconds the browser took.
9. Saves a screenshot at each step to `test-results/ui/`.

### `scripts/make-test-save.ts` and `scripts/ui-career.ts`: a save seasons in
Some screens only matter late in a career: player progression, history, retirements. Playing two seasons by hand to check them is slow, so:
- `make-test-save.ts <out.pitchside> [seasons] [engine|fake]` builds a world in Node, plays N seasons (real engine or the fast fake simulator), and writes it gzipped in the same `.pitchside` format the app exports.
- `ui-career.ts <file> [baseUrl] …` opens the production build (`npm run build` then `npm run preview`, port 4173), uploads the file through the hidden file input, clicks Play on the imported save, and screenshots the dashboard, news, squad, a player, finances and any player pages named on the command line, **loaded by URL**.

That last step, opening pages directly by URL, is what found the bug in the next section.

### What these tests are and aren't
They are **smoke tests**. They fail if something throws, an expected button never appears, or a page errors. They don't check numbers on the screen; a person looks at the screenshots. That is the right level for a fast-changing interface, and the engine's numbers are checked by unit tests instead.

---

## 10. A bug worth telling: refresh, then straight to the title screen

**Symptom.** In the career test, opening `/player/p209405` directly sent the browser back to the title screen, even though the save existed.

**Background: React runs child effects before parent effects.** A React "effect" (`useEffect`) is code that runs after a component appears. When a parent and child appear together, React runs the **child's** effect first, then the parent's. That is how React works, not a bug.

**Cause.** At the time, `GameProvider` (the parent of every screen) created the worker inside a `useEffect`. On a fresh page load:
1. React renders `GameProvider` → `RequireSave` → the player screen.
2. React runs effects, child first: `RequireSave` sees no world and calls `run({ type: "load", … })`.
3. The worker doesn't exist yet, because the parent's effect hasn't run. The request fails with "The game engine is still starting".
4. `RequireSave` treats any failure as "no save": it deletes the last-save key and redirects to `/`.
5. Only now does `GameProvider`'s effect create the worker, too late.

Clicking through from the title screen had always worked, because by then the provider's effect had long since run. Only a direct load or a refresh hit the bad order, which is exactly what the import-then-open-by-URL test did.

**Fix.** Create the worker **on first use**:

```ts
const getWorker = useCallback(() => {
  if (workerRef.current) return workerRef.current;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  workerRef.current = worker;
  worker.onmessage = ...;
  return worker;
}, []);

const run = useCallback((command: Command) => {
  const worker = getWorker();
  ...
}, [getWorker]);
```

Whichever component calls `run` first starts the worker, so the order of effects no longer matters.

**A second benefit.** The app runs in React's `StrictMode` (`src/main.tsx`), which in development mounts every component, unmounts it and mounts it again, to flush out effects that don't clean up properly. With the old effect, the cleanup terminated the worker, possibly in the middle of a request. The worker is now never terminated by hand. `GameProvider` lives as long as the page, and the browser stops the worker when the page closes.

**The lesson for an interview.** "Effects run bottom-up, so a parent can't assume its effect has run before a child needs something from it. Lazy initialisation removes the ordering problem completely, and an end-to-end test that loads a deep link was what caught it."

---

## 11. Hosting: static files, no server

`npm run build` runs the type checker and then Vite, which writes `dist/`:
- `index.html`;
- `assets/`: the JavaScript bundles (the page and the worker), the CSS and the self-hosted Barlow fonts;
- `data/world.json`: the 3.3 MB real-world snapshot, copied from `public/`;
- `favicon.svg`.

That is the whole game. **There is no server code**:
- the simulation runs in the browser's worker;
- saves live in the browser's IndexedDB;
- the only file fetched after the page loads is `world.json`, when you start a new game;
- club badges are image links to their public source.

So any static file host can serve PitchsideGM, and the plan (Phase 14) is **Vercel's free Hobby tier** on pitchsidegm.com. Static hosting is free, fast (files come from a CDN near the player), and has nothing to break or pay for as players increase, because each player's computer does its own simulating. The project overview explains the same choice from the data side: a server database would fill up quickly with thousands of rows per simulated week.

Accounts and cloud saves (Phase 13) will add Supabase, but only to store compressed `.pitchside` blobs. The game itself stays client-side.

---

## 12. Limitations

- **The whole world is copied and written on every command.** About 2.9 MB at the start, growing every season as history, news, transfers and retired players accumulate. It is fine now; for long careers the worker could send only what changed, and older seasons' detail could be trimmed or stored in separate tables.
- **Two tabs can overwrite each other.** Each tab has its own worker. If the same save is open in two tabs, whichever writes last wins. There is no lock.
- **No way to cancel a long simulation.** "Simulate to end of season" runs to the end (or until a bid arrives).
- **Progress is only reported in `toMatchday` and `toSeasonEnd`.** "Next week" shows the busy bar without a date.
- **`world.json` is downloaded twice for a new game.** The New Game screen fetches it to list clubs, and the worker fetches it again to build the world. The browser cache usually serves the second request.
- **No save migrations yet.** The Dexie schema is version 1 and the file format version 1. Newer fields are optional in `GameWorld` (`shortlist?`, `offers?`, `transfers?`) so older saves still load, but there is no step that upgrades an old save explicitly.
- **Importing a save with the same id overwrites it** without asking.
- **Deep links on Vercel (rule now added).** `vite preview` and the dev server send `index.html` for any path, so `/player/p123` works locally. A static host must be told to do the same. `vercel.json` now rewrites any path that isn't a real file to `/index.html`, and tells browsers to recheck `/data/events.json` every time (Phase 11).
- **Not yet laid out for phones.** Most screens work on a narrow screen, but wide tables scroll sideways. The mobile layout is Phase 14 work.
- **The UI tests are screenshots, not assertions.** They catch crashes and missing buttons, not wrong numbers on screen.
- **A small comment mismatch.** `autoLineup`'s comment says seven bench players; the code fills nine, which matches the engine's bench size.

---

## 13. How to check this phase yourself

```powershell
npm run dev                                   # play at http://localhost:5173
npm run build; npm run preview                # production build at http://localhost:4173
npx tsx scripts/ui-smoke.ts                   # with the dev server running; screenshots in test-results/ui
npx tsx scripts/make-test-save.ts out.pitchside 2 fake    # a save two seasons in (fast simulator)
npx tsx scripts/ui-career.ts out.pitchside    # with the preview server running
```

To check the Done-when line by hand: start a save, press Continue a few times, close the browser, open it again, click Play on the title screen and carry on.

---

## 14. How to explain this phase in an interview

- "The simulation runs in a **Web Worker** so the page never freezes. The worker owns the game state; React sends typed commands and gets back the updated world, matched up by a request id and wrapped in a Promise."
- "Saves live in **IndexedDB through Dexie**, written automatically after every command in one transaction, with a small index table so the save list stays fast."
- "Exports are **gzipped JSON** using the browser's built-in `CompressionStream`, about 7–8 times smaller than raw JSON, with a format tag checked on import."
- "I test the UI by **driving headless Edge with playwright-core** and taking screenshots. A test that opened a deep link after importing a save found an effect-ordering bug: React runs child effects first, so the worker wasn't created yet. I fixed it by creating the worker lazily on first use."
- "There's **no server**. The build is static files, so it can be hosted free on a CDN, and every player's own browser does the simulating."
