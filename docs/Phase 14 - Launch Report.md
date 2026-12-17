# Phase 14: Launch Report

**Date:** 10 December 2026
**Result:** Ready to launch; the launch itself needs the owner. Every screen now works on a phone: an automated check visits all 19 screens on a 390 × 844 touch screen and finds nothing wider than the screen and no page errors. The site is faster on a slow phone: the club list appears in 2 s instead of 6 s, and "Take charge" opens the dashboard in about 2 s instead of 7 s. Several fixes came out of this phase, the biggest being a crash when changing pages in current Chrome and Edge. The site is set up for Vercel (build command, caching, security headers) and installable on a phone's home screen. A fresh visitor gets a short "Getting started" card. Deploying to Vercel and connecting pitchsidegm.com need the owner's accounts (section 8). All tests pass.

**Changed since:** the site is deployed (pushing to GitHub's main branch deploys it on Vercel). Everything built after launch is in Phases 15 to 21: [Phase 15](Phase%2015%20-%20Ratings%2C%20Youth%2C%20Injuries%20and%20Transfer%20Realism%20Report.md), [Phase 16](Phase%2016%20-%20Managers%2C%20Boards%20and%20the%20Dressing%20Room%20Report.md), [Phase 17](Phase%2017%20-%20Transfers%2C%20Scouting%20and%20Squad%20Rules%20Report.md), [Phase 18](Phase%2018%20-%20A%20Bigger%20World%20Report.md), [Phase 19](Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md), [Phase 20](Phase%2020%20-%20The%203D%20Match%20and%20Learned%20Models%20Report.md) and [Phase 21](Phase%2021%20-%20Spoken%20Commentary%20Report.md).

The overview's Phase 14 asked for: Vercel deployment, pitchsidegm.com, a performance pass, a mobile layout and final polish. **Done when:** the site is live, loads quickly on a phone, and a fresh visitor can start a save without help.

| Part | Status |
|---|---|
| Mobile layout | Done: every screen checked on a phone-sized screen |
| Performance pass | Done: measured on an emulated slow phone, three improvements |
| Polish | Done: error screen, scroll fix, getting-started card, home-screen install, metadata |
| Vercel configuration | Done: `vercel.json`, build step, caching and security headers |
| Deploying and the domain | Owner steps (section 8): needs a Vercel account and the domain purchase |

---

## 1. What was built

| File | What it is |
|---|---|
| `src/styles.css` | `.grid > * { min-width: 0 }`: the one rule that fixed most of the phone layout |
| `src/ui/App.tsx` | Screens load on demand (code splitting), `ScrollToTop`, the error screen around every page |
| `src/ui/components/ErrorBoundary.tsx` | "This screen hit an error" with Reload and Title screen, instead of a blank page |
| `src/engine/world-index.ts`, `scripts/make-world-index.ts` | The small `world-index.json` the new-game page uses (clubs, tables, club strength) |
| `src/ui/screens/NewGame.tsx` | Lists clubs from the index; downloads the full world in the background meanwhile |
| `src/ui/screens/Dashboard.tsx` | "Getting started" card; next-match card that stacks on phones |
| `src/ui/screens/LiveMatch.tsx` | Three-letter club names and smaller scores on phones |
| `src/ui/screens/Finances.tsx`, `Transfers.tsx` | Tables scroll inside their box; filters wrap |
| `index.html`, `public/manifest.webmanifest`, `public/icon-180/192/512.png` | Description, sharing preview, home-screen icons, standalone app mode |
| `scripts/make-icons.ts` | Renders the favicon to the PNG icons |
| `vercel.json` | Build command, SPA fallback, caching, security headers |
| `package.json` | `dev` and `build` generate the world index first |
| `scripts/ui-mobile.ts` | Phone check of every screen, with an automatic "wider than the screen" detector |
| `scripts/perf-mobile.ts` | First-visit timings on an emulated slow phone |
| `scripts/serve-dist.ts` | Serves the build like Vercel (compression, ETags) for honest timings |

---

## 2. The phone check (`scripts/ui-mobile.ts`)

The script plays the game on a **390 × 844 touch screen**, the size of a typical iPhone. It starts an Arsenal save, plays to match day, watches the match live, skips to full time, opens the match report, and visits every other screen: squad, fixtures, table, cups, stats, scout, transfers, finances, news, save, a player and a club. On each screen it takes a screenshot and runs an **overflow detector** in the page. The detector lists every element whose right edge is past the screen's edge, ignoring elements inside a box that is meant to scroll sideways, like a wide table. On a phone, anything it finds means the whole page scrolls sideways.

**First run:** five screens failed, and the Squad page couldn't be used at all.

| Screen | Problem |
|---|---|
| Squad | The page was **870 px wide**. The line-up pitch was drawn at that width and covered the player list, so tapping a player's name hit the pitch instead |
| Live match | 434 px: team names and scores in one row |
| Full time | Same |
| Transfers | 441 px: two filter menus side by side |
| Finances | 454 px: the six-column "money league" table |

### The root cause: grid items don't shrink

The Squad page is a CSS grid: a line-up column and a squad column on wide screens, one column on phones. The squad table has `min-w-[820px]` inside a box with `overflow-x-auto`, so it is *meant* to scroll sideways inside its box. But a grid item's minimum width defaults to its **content's** width (`min-width: auto`). The 820 px table therefore forced its grid item to 820 px, the single column to 870 px, and everything in that column, pitch included, to 870 px.

The fix is one rule in `styles.css`:

```css
.grid > * { min-width: 0; }
```

Grid items may now shrink to their column, and wide content scrolls inside its own box as intended. That one rule fixed Squad, the live match and full time. The other two needed small, local fixes: the Finances tables are wrapped in a sideways-scrolling box, and the Transfers filters wrap onto a second line.

**Final run:** all 19 screens: no overflow, no page errors.

### Layout polish from the screenshots

The detector finds overflow but not ugliness, so every screenshot was looked at:

- **Live match:** "Arsenal" and "Coventry City" were cut to "Ar…" and "Cov…". Phones now show the three-letter code ("ARS 0 1' 0 COV") and slightly smaller score digits.
- **Dashboard:** the next-match card cut off "Coventry City". On phones the badge now sits above the name, and the short name is used.
- **Pages opened half-scrolled.** A single-page app changes pages without a browser reload, so the scroll position stayed where the previous page left it: the dashboard opened scrolled down because the new-game page had been scrolled to its button. `ScrollToTop` now scrolls to the top whenever the address changes.

---

## 3. A crash found on the way: Chromium's new `scrollTo`

The first version of `ScrollToTop` was:

```ts
useEffect(() => window.scrollTo(0, 0), [pathname, search]);
```

It looked fine, type-checked, and broke the game: **opening the new-game page showed a blank screen** with "l is not a function". The cause is two facts together:

1. An arrow function without braces **returns** its expression, and React treats any value an effect returns as its **clean-up function**, called before the effect runs again.
2. Current Chromium has started returning a **Promise** from `window.scrollTo` instead of `undefined` (checked directly: `window.scrollTo(0, 10)` gives `[object Promise]` in Edge 158).

So on the next page change React called the Promise as a function and crashed. The fix is braces, so the effect returns nothing:

```ts
useEffect(() => {
  window.scrollTo(0, 0);
}, [pathname, search]);
```

Two lessons went into the code. Effects never return anything they don't mean as a clean-up. And a blank screen is the worst way to fail, which led to the next fix.

### The error screen (`ErrorBoundary.tsx`)

Before, any error in any screen left the whole page blank. Now every page is wrapped in a React **error boundary**. If a screen throws, the player sees "This screen hit an error", the message, and **Reload** / **Title screen** buttons, and is told the save is safe: the worker stores it after every action, so a screen error never loses progress. The boundary resets when the address changes, so one broken screen doesn't lock the player out of the others.

---

## 4. Performance on a phone

### How it was measured

`scripts/perf-mobile.ts` emulates a **mid-range phone on slow 4G**: the CPU slowed 4×, 1.6 Mbps down, 0.75 Mbps up, 150 ms latency, empty cache. It times what a new player waits for. The build is served by `scripts/serve-dist.ts`, which behaves like Vercel: gzip compression and ETags. `vite preview` doesn't compress, so it makes the world file look nine times bigger to download than it will be.

### Before

| Step | Time |
|---|---|
| 1. Title screen | 2.5 s |
| 2. Club list on the new-game page | **6.0 s** |
| 3. "Take charge" → dashboard | **7.1 s** |
| 4. "Continue" → first match day | 4.1 s |

### The three improvements

**(a) A small index for the new-game page.** To list 198 clubs, the page downloaded and read the whole world: 6.8 MB, 825 KB compressed, including 5,456 players, only to work out each club's strength. Now `scripts/make-world-index.ts` writes `world-index.json` (153 KB; leagues, clubs, the live tables and each club's strength, squad value and size), worked out once at build time by `buildWorldIndex`. The page lists clubs from that. It's generated from `world.json` on every `npm run dev` and `npm run build`, so it can never be out of date, and it isn't committed. If it is missing (someone runs `vite build` directly), the page falls back to the full world.

**(b) Download the world while the player chooses.** The new-game page starts downloading the full world in the background as soon as it opens and reads it through, so it lands in the browser cache. A player spends several seconds choosing a club. When they press "Take charge", the game's background worker asks for the same file, and the server answers "304 Not Modified" (Vercel sends ETags), so nothing is downloaded twice.

**(c) Code splitting.** All 17 screens were in one 549 KB JavaScript file (166 KB compressed), which a phone had to download and run before it could show the title screen. Now each screen is loaded on first visit (`React.lazy` with `Suspense`). The title screen needs 378 KB (120 KB compressed): React, the router and the save database. The game engine comes with the first in-game screen, and the live match view (42 KB) only when you watch a match.

### After

| Step | Before | After (3 runs) |
|---|---|---|
| 1. Title screen (first paint) | 2.5 s | 2.2–3.1 s (2.0–2.8 s) |
| 2. Club list | 6.0 s | **2.0–2.1 s** |
| 3. "Take charge" → dashboard (after 8 s choosing) | 7.1 s | **1.8–2.1 s** |
| 4. "Continue" → first match day | 4.1 s | 4.8–5.5 s |

Step 4 simulates two weeks of ten leagues on a CPU slowed four times, all in the worker, so the screen stays responsive while it runs. It varies from run to run and wasn't changed in this phase. Everything a new player downloads before their first match is about **1.4 MB**.

---

## 5. Polish

- **"Getting started" card** on the dashboard for a new save: five numbered tips (Continue and its ▾ menu; Watch match and Quick sim; Squad; Transfers and Scout, with an example search; News and autosave). It has a Hide link and disappears by itself after three matches or once a season is complete. It answers the "Done when" requirement that a fresh visitor can start without help.
- **Home-screen install.** `manifest.webmanifest` (name, colours, `display: standalone`) and icons rendered from the favicon (180 px for iPhone, 192 and 512 px for Android, one marked "maskable" so Android can crop it to its own shape). Added to a phone's home screen, PitchsideGM opens full-screen like an app.
- **Page metadata.** A real title and description for search engines, and Open Graph tags so a shared link shows a name, description and icon.
- **Title screen text** now mentions the second divisions.

---

## 6. Vercel configuration (`vercel.json`)

```json
"buildCommand": "npm run build",      // world index → type check → vite build
"outputDirectory": "dist",
"rewrites": [{ "source": "/((?!assets/|data/).*)", "destination": "/index.html" }]
```

- **SPA fallback.** Any address that isn't a file (like `/squad` or `/player/p562727` after a refresh) gets `index.html`, and the app's router shows the right screen. `assets/` and `data/` are excluded, so a missing file returns a proper 404 instead of an HTML page pretending to be JavaScript.
- **Caching.** `/assets/*` files have a content hash in their names, so they are cached for a year (`immutable`). `/data/*` (`world.json`, `events.json`) is always revalidated: the weekly refresh and the six-hourly news feed change them without changing their names.
- **Security headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (no one can frame the site).

---

## 7. Verification

- **Phone check** (`scripts/ui-mobile.ts`): 19 screens, no overflow, no page errors.
- **Cloud saves** (`scripts/ui-cloud.ts`, rerun on this build): laptop → phone → laptop, dates match, no page errors.
- **Desktop full season** (`scripts/ui-competitions.ts`, rerun on this build): all five screenshots, no page errors (note below).
- **Performance** (`scripts/perf-mobile.ts`): the table in section 4.
- **Tests:** `npx vitest run` 115 passed; `python -m pytest pipeline/tests` 70 passed; `npx tsc --noEmit` clean; `npm run build` succeeds.

**Desktop note.** The desktop run played a full season (league, domestic cup, Europe and play-offs) and took all five screenshots with no page errors. The news centre screenshot showed one leftover rough edge: injury stories printed the return date as a raw `2027-07-02`. That is now written as "2 July", the way the rest of the news reads.

---

## 8. What the owner needs to do to launch

1. **Push the repository to GitHub** (all phases are committed locally on `main`).
2. **Vercel:** sign in at vercel.com with GitHub (Hobby plan, free), "Add New → Project", import `pitchsidegm`. Vercel reads `vercel.json`, so no settings are needed. Every push to `main` then redeploys, including the weekly world refresh and the news feed commits.
3. **Domain:** buy `pitchsidegm.com` (about $10 a year at any registrar, or through Vercel). In the Vercel project: Settings → Domains → add `pitchsidegm.com` and follow the DNS instructions (an A record, or Vercel's nameservers). HTTPS is automatic.
4. **Cloud saves (optional):** the Phase 13 report's section 9; in Vercel, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under Settings → Environment Variables and redeploy. In Supabase, set the Site URL to `https://pitchsidegm.com`.
5. **Check:** open the site on a phone, start a save, play to the first match.

---

## 9. How to explain this phase in an interview

- "I tested every screen on a phone-sized screen with a script that flags any element past the screen's edge. Most failures had one root cause: grid items default to `min-width: auto`, so one wide table stretched its whole column. One CSS rule fixed it."
- "I measured performance on an emulated slow phone instead of guessing. The new-game page downloaded the entire world, 5,000 players, to list 200 clubs. A build-time index cut that from 6 seconds to 2, and downloading the full world while the player chooses cut 'Take charge' from 7 seconds to 2."
- "A one-character difference crashed the app: an arrow function returning `window.scrollTo`'s new Promise, which React then called as a clean-up function. It's also why the app now has an error boundary instead of a blank screen."
- "Hashed assets are cached for a year; data files always revalidate with ETags, so the weekly refresh reaches players immediately but unchanged files are never downloaded twice."

---

## 10. Limitations

- **Not deployed yet.** The live site and the domain need the owner's Vercel account and the domain purchase (section 8). The "site is live" part of the "Done when" is therefore not met yet.
- **Timings are emulated.** Real phones and networks vary; the emulation is a deliberately slow mid-range case.
- **No offline mode.** There is no service worker, so the site needs a connection to load. Once a save is open, play itself doesn't use the network.
- **Wide tables scroll sideways on phones** (squad, finances, league tables with all columns). That's readable, but a phone-specific compact view would be nicer.
- **Club badges load from FotMob's image servers.** If those are slow or blocked, the monogram fallback shows.
- **The phone audit checks layout, not taste.** Screens were reviewed by eye from screenshots, but only on one phone size (390 px). Very small phones (320 px) weren't checked.
