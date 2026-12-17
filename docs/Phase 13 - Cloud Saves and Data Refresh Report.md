# Phase 13: Cloud Saves and Data Refresh Report

**Date:** 10 December 2026
**Result:** Built and tested, with one step left for the owner. Players can sign in with an emailed link, upload a save, and continue it on another device. A save can also keep its cloud copy up to date automatically. The "Done when" check passes in a real browser: a save started on a "laptop" was continued on a "phone" (a separate browser profile with its own storage and a phone-sized screen), played on, and picked up again on the laptop at the right date. That test used a stand-in cloud. The real cloud is Supabase, and it needs a free Supabase project, which only the owner can create (section 9). A weekly GitHub Actions job now rebuilds `world.json` so new saves start from current squads; two automatic gates stop a broken rebuild from being published. All tests pass (115 TypeScript, 70 Python).

**Changed since:** the weekly refresh rebuilds the Today data every Monday in jobs that each finish inside GitHub's time limit ([Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md)). It is six jobs run one after another (tests, top, other-top, more-top, europe, build), about 11,000 requests and 6 hours in all, and the data gate expects 21 leagues.

Until now a save lived only in the browser that made it. Clearing site data or switching computers meant exporting and importing a file by hand. Phase 13 adds two things:

- **Cloud saves**: optional, free, and the game works exactly as before without them.
- **A weekly data refresh**: new saves start from this week's real squads, not the squads on the day the data was first built.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/db/encoding.ts` | The save file format (gzip-compressed JSON with a format marker), shared by file export and cloud saves. Kept apart from IndexedDB so it also runs in Node |
| `src/db/saves.ts` | `exportSave` / `importSave` now use `encodeSave` / `decodeSave` |
| `src/cloud/backend.ts` | The `CloudBackend` interface, `CloudSaveRow`, an in-memory backend (tests) and a small REST backend (the browser test) |
| `src/cloud/supabase.ts` | The real backend: Supabase sign-in, the `cloud_saves` table, the private `saves` storage bucket |
| `src/cloud/sync.ts` | `getCloud` (which cloud, if any), `cloudRow`, `uploadWorld`, `downloadWorld`, `compareCopies` |
| `src/cloud/useCloud.ts` | React hook: the cloud and the signed-in user |
| `src/cloud/useAutoSync.ts` | "Keep the cloud copy up to date": uploads at most every 2 minutes, and when the tab is hidden |
| `src/cloud/sync.test.ts` | 3 tests, including the two-device story end to end |
| `src/ui/components/CloudPanel.tsx` | Title screen: sign in, list cloud saves, download, delete |
| `src/ui/screens/SaveSettings.tsx` | Save page: "Upload to cloud", the automatic switch, and how the cloud copy compares |
| `src/ui/screens/Home.tsx`, `GameShell.tsx` | Show the cloud panel; run automatic sync during play |
| `supabase/migrations/20261210_cloud_saves.sql` | The table, the storage bucket and the row-level security policies, run once |
| `.env.example` | The two settings the site needs: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| `scripts/ui-cloud.ts` | The browser check: laptop and phone sharing a stand-in cloud |
| `.github/workflows/world-refresh.yml` | Weekly: download, build, check, publish `world.json` |
| `pipeline/fetch.py` | `seasons_for(today)`: the current and previous season come from the date, not a hard-coded "2026/2027" |
| `pipeline/check_world.py` | Data gate for a new world file |
| `scripts/smoke-world.ts` | Game gate for a new world file |
| `pipeline/tests/test_refresh.py` | 5 tests for the season rule and the data gate |
| `README.md` | Three-step setup for cloud saves; the stack line (Supabase, Playwright, GitHub Actions; BeautifulSoup, which the pipeline never used, removed) |

---

## 2. Why this design

The overview's decision was **"the browser holds the simulation and Supabase comes later"**, with Supabase for optional sign-in and sync. This phase keeps that split:

- **The game never needs a server.** Everything still runs in the browser. Cloud saves are an add-on that is switched off unless the site has Supabase settings.
- **The cloud stores files, not game data.** A save is uploaded as the same compressed file the "Export save file" button makes. There are no tables of players or fixtures. Postgres keeps one small row per save (club, season, in-game date, size), so the list loads instantly without downloading anything.
- **No merging.** A save is one story. If the laptop and the phone both played on from the same point, the two copies can't be combined, so the game shows which copy is further along and the player chooses.

---

## 3. The cloud interface (`backend.ts`)

```ts
interface CloudBackend {
  currentUser(); signIn(email); signOut(); onChange(listener);
  list(); upload(row, file); download(saveId); remove(saveId);
}
```

The rest of the game only uses this interface. There are three implementations:

| Backend | Used by | How it signs in | Where saves go |
|---|---|---|---|
| `supabaseBackend` | the real site | emailed one-click link | `cloud_saves` table + `saves` bucket |
| `memoryBackend` | unit tests | instant | a `Map` (pass one `Map` to two backends to get two devices on one cloud) |
| `httpBackend` | `scripts/ui-cloud.ts` | remembers the email in `localStorage` | a REST server the test script answers itself |

This is the **adapter pattern**: the sync logic, the screens and the tests don't change whichever cloud is plugged in.

`getCloud()` picks the backend once per page load:

1. If `localStorage["pitchsidegm:testCloud"]` holds a URL, use `httpBackend` (only the browser test sets this).
2. Otherwise, if the site was built with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, load Supabase.
3. Otherwise there is no cloud: the cloud panel is hidden and the Save page says cloud saves aren't switched on.

**Bundle size:** with no keys set, Vite replaces the settings with `undefined` at build time and drops the Supabase code completely. The game's bundle grows by only 8 KB. With keys set, the Supabase library (219 KB) becomes a separate file, loaded only when the game first touches the cloud.

---

## 4. Supabase (`supabase.ts` and the SQL)

### Sign-in

`signInWithOtp({ email, options: { emailRedirectTo: <this site>/ } })` makes Supabase email a one-click link. There are no passwords to store, forget or leak. The link brings the player back to the title screen. `detectSessionInUrl` with the **PKCE flow** swaps the one-time code in the link for a session, and Supabase keeps the session in the browser. `onAuthStateChange` tells the screens when that happens.

### Storage

| What | Where | Why |
|---|---|---|
| The list | table `public.cloud_saves`: `user_id`, `save_id`, name, club, season, `game_date`, mode, `size_bytes`, `updated_at`; key (`user_id`, `save_id`) | Fast to list; small |
| The save file | private bucket `saves`, path `<user id>/<save id>.pitchside` | Files of a few MB belong in object storage, not table cells. The free plan's 50 MB file limit is far above a save's size |

`upload` writes the file first (`upsert: true` replaces an older copy), then upserts the row, so the list never points at a file that isn't there yet. `remove` deletes both.

### Security: row-level security

The site's "anon" key is public: it ships inside the JavaScript. What keeps one player's saves away from another is **row-level security (RLS)**, set up by the SQL file:

- On `cloud_saves`, select, insert, update and delete are allowed only where `auth.uid() = user_id`.
- On `storage.objects` in the `saves` bucket, the same four actions are allowed only where the first folder of the path is the player's own user id: `(storage.foldername(name))[1] = auth.uid()::text`.

A signed-in player asking for someone else's save gets nothing back, and a signed-out visitor can't read anything. `user_id` defaults to `auth.uid()` and is deleted with the account (`on delete cascade`).

---

## 5. Sync logic (`sync.ts`)

- **`uploadWorld`** encodes the save (`encodeSave`), builds a `CloudSaveRow` from `world.meta` (the in-game date, club and season) and the file size, and uploads both.
- **`downloadWorld`** downloads and decodes it. `decodeSave` checks the format marker, so a file that isn't a PitchsideGM save is refused rather than loaded.
- **`compareCopies(here, cloud)`** compares the **in-game date**, the date a player thinks in ("I've played up to March on my laptop"). Within a save it only moves forward. The five answers are "Not on this device", "Not in the cloud", "Up to date on this device", "Cloud copy is further ahead" and "This device is further ahead".

**Downloading over a copy that is further ahead asks first** ("This device's copy is further ahead (12 Mar). Replace it with the cloud copy (1 Feb)?"), so nobody loses months of play by mistake.

### Automatic sync (`useAutoSync`)

The Save page has a per-save switch, "Keep the cloud copy up to date automatically", remembered in this browser. When it is on and the player is signed in:

- after play moves the save to a new date, it uploads, **at most every 2 minutes** (`AUTO_SYNC_INTERVAL_MS`), so a long "simulate to end of season" doesn't upload dozens of times;
- when the tab is hidden (closing the laptop lid, switching apps on a phone), it uploads straight away, so the latest state is in the cloud before the player picks up the other device;
- it never uploads the same in-game date twice, and a failed upload is simply retried next time.

---

## 6. The screens

**Title screen, "Cloud saves"** (hidden when the site has no cloud):

- Signed out: an email box and "Email me a sign-in link".
- Signed in: "Signed in as …" with "Sign out", and every cloud save as a card showing the club, season, in-game date and how it compares with this device (in orange when the cloud has something this device doesn't). "Download" appears only when the copies differ. "Delete" removes the cloud copy (copies on devices are kept).

**Save page, "Cloud":** whether the cloud copy is up to date, its date and size, "Upload to cloud", and the automatic switch. Signed-out players are told to sign in on the title screen.

---

## 7. The weekly data refresh

`public/data/world.json` is the snapshot every new save starts from. It was built once, on 10 December. `.github/workflows/world-refresh.yml` rebuilds it **every Monday at 04:23 UTC**, after the weekend's matches, and can also be started by hand:

```
pytest → fetch (top flights) → fetch (second tiers) → build world-next.json
       → check_world.py (data gate) → smoke-world.ts (game gate) → publish if changed
```

- **A fresh download every week.** `fetch.py` skips files it already has. GitHub runners start empty, so every run downloads everything, one request about every 2 seconds, roughly two hours in total. The job is allowed 5.5 hours of its 6.
- **The season moves on by itself.** `SEASONS` used to be the fixed list `["2026/2027", "2025/2026"]`, so next summer the job would have kept rebuilding an old season. `seasons_for(today)` counts a new season from 1 July: on 10 December 2026 it gives 2026/27 and 2025/26, and on 1 July 2027 it gives 2027/28 and 2026/27.
- **Data gate** (`check_world.py`): all ten leagues are present with their expected sizes (20, 20, 18, 20, 18, 24, 22, 18, 20, 18). Every league's clubs exist. At least 4,500 players. Every squad has 16–60 players and a goalkeeper. Every player has all 13 attributes between 1 and 99. Every league has its full double round robin (n × (n − 1) fixtures) with no club playing outside its league. The snapshot dates are present. Any failure stops the job, so a half-failed scrape (a blocked request, a changed page layout) can never reach players.
- **Game gate** (`smoke-world.ts`): the game starts a save in both modes from the new file and plays five weeks with the real match engine. It checks that matches were played, the five cups and the Champions League were created, and every club has a budget plan.
- **Publishing:** the file is committed as "pitchsidegm-data" only if it changed. `git pull --rebase` first, in case the six-hourly news feed job committed in the meantime.

**Existing saves are never touched.** Each save copied the snapshot it started from (Phase 3), so a new `world.json` only affects new saves. The real-world news feed (Phase 11) already records which world version its events were matched against.

---

## 8. Verification

**Unit tests** (`src/cloud/sync.test.ts`):

- *A save started on one device continues on another.* Two memory backends share one cloud. The "laptop" starts a save, plays a month and tries to upload while signed out (refused), then signs in and uploads. The "phone" signs in, sees the save as "Not on this device", and downloads a world identical to the laptop's. It plays two more weeks and uploads. The laptop now sees "Cloud copy is further ahead", downloads, and gets the phone's date and results. Deleting from one device empties the list on the other.
- *A file that isn't a save is refused* on download.
- *Comparing copies* by in-game date.

**Pipeline tests** (`pipeline/tests/test_refresh.py`): the season rule on three dates (including the 30 June / 1 July boundary). The published world passes the gate. A missing league, a squad without a goalkeeper, an attribute of 140 and missing fixtures are each caught.

**The gates on the current world:** `check_world.py` → OK (198 clubs, 5,456 players, 3,758 fixtures). `smoke-world.ts` → Start of Season: 4 Aug → 8 Sep, 361 matches, 6 competitions. Live: 10 Dec → 14 Jan, 383 matches. OK.

**In the browser** (`scripts/ui-cloud.ts`, production build, Edge):

| Step | Device | Result |
|---|---|---|
| Sign in, new Arsenal save, play four match days, "Upload to cloud" | laptop (1440 × 1000) | Uploaded at Tue, 1 Sept 2026 |
| Sign in, the save shows "Not on this device", Download, Play | phone (390 × 844, touch) | Opens at **Tue, 1 Sept 2026** |
| Switch on automatic sync, play three more match days, hide the tab | phone | Played to Sat, 12 Sept 2026; uploaded on hide |
| Title screen shows "Cloud copy is further ahead", Download, Play | laptop | Opens at **Sat, 12 Sept 2026** |

No page errors on either device. The two devices are separate browser profiles, each with its own IndexedDB, exactly like two real machines.

**Totals:** `npx vitest run` 115 passed; `python -m pytest pipeline/tests` 70 passed; `npx tsc --noEmit` clean.

---

## 9. What the owner needs to do (about 10 minutes, free)

Cloud saves stay switched off until these steps are done. Everything else in the game works without them.

1. Create a free project at supabase.com.
2. SQL Editor → paste `supabase/migrations/20261210_cloud_saves.sql` → Run.
3. Authentication → URL Configuration: set the Site URL to the live site (pitchsidegm.com once Phase 14 is done) and add `http://localhost:5173` as a redirect URL for local testing.
4. Project Settings → API: copy the project URL and the anon key into `.env.local` (copy `.env.example`), and into Vercel's environment variables when deploying.
5. Run `npm run dev`. "Cloud saves" appears on the title screen.

The weekly refresh needs nothing: it starts once the repository is pushed to GitHub.

---

## 10. How to explain this phase in an interview

- "The game is serverless, and cloud saves are an optional adapter. The sync code talks to a four-method interface, so the real Supabase backend, an in-memory test backend and a REST stand-in for browser tests are interchangeable."
- "Saves go up as the same compressed file as an export, into object storage. Postgres holds one row per save for a fast list. Row-level security limits every row and file to its owner, which is what makes a public anon key safe."
- "There's no merging, because a save is one story. I compare copies by in-game date and ask before a download would overwrite a copy that's further ahead."
- "The weekly refresh has two gates, a data check and a game smoke test, because publishing a half-scraped world would break every new save."
- "Without keys, the Supabase code is removed at build time. With keys, it's a lazily loaded chunk, so players who never sign in never download it."

---

## 11. What's next

Phase 14 is the launch: deployment to Vercel, the pitchsidegm.com domain, a mobile layout, and a performance pass. The phone screenshots from this phase's test show the work needed: the dashboard's next-match card is too wide for a phone screen.

---

## 12. Limitations

- **Not tested against a real Supabase project.** The Supabase backend type-checks against the official library and follows its documented API, but the end-to-end check used the stand-in cloud. The first real sign-in after the setup in section 9 is the remaining check.
- **Email sign-in only.** No Google or Apple sign-in (both are free in Supabase, but each needs its own developer account setup).
- **Supabase's built-in email is rate-limited** on the free plan (a few sign-in emails an hour across the project). That's fine for a student project; a bigger launch would add a free email provider in Supabase's settings.
- **Last upload wins.** Two devices playing the same save at the same time overwrite each other's cloud copy. The comparison and the confirmation catch most mistakes, but there is no locking.
- **Whole-file uploads.** Each upload sends the full compressed save (a few MB). Fine at a two-minute pace, but not incremental.
- **Free-plan pauses.** Supabase pauses free projects after about a week with no activity. A paused project is restored with one click in the Supabase dashboard, and cloud saves are unavailable until then (local play is unaffected).
- **The refresh depends on FotMob's public pages** staying in the same shape, and on GitHub's runners not being blocked. The gates make a failure safe (nothing is published) but not automatic to fix. GitHub also pauses scheduled workflows on public repositories after 60 days without activity. If that happens, re-enable the workflow in the repository's Actions tab.
- **The refresh hasn't run yet**, because nothing has been pushed.
