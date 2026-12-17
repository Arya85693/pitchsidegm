# Phase 5: Live Match View Report

**Date:** 10 December 2026
**Result:** Done. You can watch your own match on an animated 2D pitch, pause it, change speed (1×, 2×, 4×, 8×), skip to the end, make substitutions and change tactics while paused. The finished match is handed to the season loop exactly as if it had been simulated. Two things are still open: no automated test proves that a sub changes the result, and a match you leave half-way is not saved (see section 10).

**Changed since:** the two-column substitutions panel became a team screen on a pitch (tap to swap places or bring a sub on, ratings in each spot, best positions, the assistant's note on each player), suggestions pop up without stopping the match, players out of position play below themselves, the 3-stoppage rule applies to you, and the bench follows each competition's rules. Later the match screen was redesigned and gained the 3D view ([Phase 19](Phase%2019%20-%20The%20Live%20Match%20and%20the%20Interface%20Report.md), [Phase 20](Phase%2020%20-%20The%203D%20Match%20and%20Learned%20Models%20Report.md)); spoken commentary was built but is kept out of the game for now ([Phase 21](Phase%2021%20-%20Spoken%20Commentary%20Report.md)). See [How the World Works](How%20the%20World%20Works.md). The pace was slowed: `BASE_RATE` is now 18 and matches start at 1×, about 5 minutes a match; the dots show shirt numbers, the player on the ball is named, and hovering or tapping shows his card.

Phases 2 to 4 gave the game a match engine, a season loop and a web app. On match day there were two buttons, "Quick sim" and "Watch match", and only the first did anything interesting. This phase builds the second: a broadcast-style screen where 22 dots and a ball move across a pitch, a clock ticks, commentary scrolls, and you can step in.

The key idea is simple. **The live view does not replay a recording. It runs the real match engine itself, one step at a time, and draws each step.** That is why a substitution works: you are changing the same match state the engine is about to read.

---

## 1. What was built

| File | What it is |
|---|---|
| `src/ui/screens/LiveMatch.tsx` | The whole live view: builds the match, runs the animation loop, draws the canvas, the scoreboard, momentum bar, live stats, commentary, and the subs and tactics panels |
| `src/ui/App.tsx` | The route `/live/:fixtureId`, inside the game shell |
| `src/ui/screens/GameShell.tsx` | "Watch match" button on match day; shows a pulsing "Live match" marker instead of the Continue controls while you watch |
| `src/game/protocol.ts` | The `playUserMatch` command gained an optional `watched: SimulatedMatch` |
| `src/game/worker.ts` | Keeps watched results in a `watched` map and uses them instead of simulating that fixture again |
| `src/engine/sim-adapter.ts` | `matchInput(ctx)`, shared by the background simulator and the live view so both build exactly the same match |
| `src/engine/season.ts` | `matchContext()` is exported so the viewer can ask for the same squads and seed the simulator would use |
| `scripts/ui-smoke.ts` | Drives the live view in headless Edge: sets 8×, kicks off, opens Subs, skips to the end, opens the match report |

The engine functions this screen uses all come from `src/engine/match/index.ts` and were built in Phase 2: `createMatch`, `step`, `simulateToEnd`, `finalize`, `finalConditions`, `makeSubstitution`, `setTactics` and `matchMinute`.

---

## 2. How it connects to the match engine

The Phase 2 report describes the engine as a **state machine**. All of a match lives in one plain object, `MatchState` (`src/engine/match/types.ts`), and `step(state)` plays one action: a pass, a dribble, a shot, a restart. A full match is about 1,100 steps. Each call returns a `StepResult`:

```ts
interface StepResult {
  events: MatchEvent[];        // goals, saves, cards, subs, injuries, half time...
  action: ActionInfo | null;   // what just happened, for a viewer
}

interface ActionInfo {
  type: ActionType;            // "short_pass", "shot", "cross", "corner", ...
  side: Side;
  playerId: string;
  targetId: string | null;
  from: { x: number; y: number };   // where the ball started
  to:   { x: number; y: number };   // where it ended up
  success: boolean;
  seconds: number;             // game seconds the action took
  text: string;                // "Saka beats his man"
}
```

After every step the state also holds:
- `s.ball.x`, `s.ball.y`: where the ball is now.
- `p.x`, `p.y` for every player in `s.home.pitch` and `s.away.pitch`: where each player stands.
- `s.momentum`, the score, shots, xG, corners, fouls and the clock.

All coordinates are on the engine's 0–100 grid in the **absolute frame**: home attacks towards x = 100, one unit of x is 1.05 m and one unit of y is 0.68 m (a 105 × 68 m pitch). Phase 2 designed it this way so a viewer could draw the positions directly, without converting anything.

So the live view has two jobs:
1. Call `step()` at a pace a human can watch.
2. Draw what the state looks like, and smooth the motion between steps.

### Why run the engine in the page, not replay a finished match?
A recording can only be watched. You can't make a substitution in a recording, because the rest of the match has already happened. Running the engine live means that when you bring on a striker in the 60th minute, every later `step()` reads the new player's attributes. This phase's "Done when" line in `PROJECT_OVERVIEW.md` asks for exactly that: *a sub made mid-match changes the simulation from that point on.*

It is also cheap. A whole match takes about 9 ms of computing, so one step is a few microseconds. Running it on the page's main thread doesn't cost any smoothness. The heavy work (the other matches of the day, the finances, the transfer market) still happens in the Web Worker after full time.

### Why the event coordinates aren't used
`MatchEvent` has optional `x` and `y` fields (Phase 0 added them for this phase), and the engine fills them in for shots, saves, blocks and goals. The live view doesn't read them: it has something better, the live state, which has every position on every step. The event coordinates are still useful for drawing shot maps from a stored match later, because `world.results` keeps the key events but not the positions.

---

## 3. Building the match: the same match the simulator would play

The first thing `LiveMatchScreen` does is build the `MatchState`, once, when the component first renders:

```ts
if (!stateRef.current && fixture && !fixture.result) {
  const ctx = matchContext(world, fixture);
  const input = matchInput(ctx);
  if (userSide) input.autoSubs = { home: userSide !== "home", away: userSide !== "away" };
  stateRef.current = createMatch(input);
  lineupsRef.current = { home: input.home.starters.map((p) => p.id), away: input.away.starters.map((p) => p.id) };
}
```

Three design choices are in those few lines.

**1. The same context and the same seed.** `matchContext()` in `season.ts` is the function the season loop uses for every fixture. It gives the available squads (no injured or suspended players), the user's chosen line-up, and the seed `hashSeed(world.meta.seed, fixture.id)`. `matchInput()` in `sim-adapter.ts` turns that into two team sheets, exactly as the background simulator does. So the live match starts from precisely the same position as a quick-simmed one would.

**2. Auto-subs off for your side only.** Normally the engine's assistant makes substitutions for both teams (at 58', 68', 76' and 84', see the Phase 2 report). In the live view your side is set to `autoSubs: false`, so the engine never changes your team behind your back. The opponent keeps its automatic subs.

**3. Held in a ref, not in React state.** `stateRef` is a `useRef`, so the engine state is a normal mutable object that `step()` changes in place. Putting it in React state would mean copying a large object 30–200 times a second. The screen re-renders the scoreboard by bumping a small counter (`setFrame`) instead.

**A consequence to know about.** Because your side has no automatic subs, a match you watch without touching anything is **not** guaranteed to match the quick-sim result. Up to about the 58th minute the two are identical step for step (same seed, same squads). After that, the quick sim would have made substitutions for you and the watched match won't, so the random numbers start being used differently.

---

## 4. The animation loop

The engine moves in jumps. One step might move the ball 30 metres in 4.6 game seconds. Drawing only the step results would make everything teleport. The screen fixes that by **gliding** every dot and the ball from where they were to where they are now, over the time the action took.

### The constants

| Constant | Value | Where | Meaning |
|---|---|---|---|
| `BASE_RATE` | 30 | `LiveMatch.tsx` | Game seconds per real second at 1× |
| `SPEEDS` | `[1, 2, 4, 8]` | `LiveMatch.tsx` | Speed buttons. The default is 2× |
| Step length clamp | 1.5 to 8 s | `advance()` | How long one step is animated for, in game seconds |
| Default step length | 3 s | `advance()` | Used when a step has no action (the second-half kick-off) |
| Frame time cap | 0.1 s | animation loop | The longest real time one frame can account for |
| Steps per frame cap | 20 | animation loop | At most 20 engine steps in a single frame |
| Feed length | 60 | `pushFeed` | Commentary lines kept |
| Canvas | 1050 × 680 px | JSX | 10 px per metre, with a 25 px margin |

### How it works
The loop runs on `requestAnimationFrame`, so it draws once per screen refresh (usually 60 times a second). On each frame:

1. Work out `dt`, the real time since the last frame, capped at 0.1 s. (If the tab was in the background for a minute, the match doesn't jump forward a minute when you come back.)
2. Move the current step's progress on:
   `tickProgress += dt × BASE_RATE × speed / tickLength`
3. While progress has passed 1, call `advance()`, which plays the next engine step, and carry the leftover progress into the new step.
4. Draw the frame, with every dot placed part of the way between its old and new position.

`advance()` does the bookkeeping for one step:
- Saves every dot's current position as its "previous" position (`px`, `py`).
- Calls `step(s)`.
- Copies the new positions from the engine (`syncDots`).
- Sets the ball's start point to `res.action.from` and its end point to the new `s.ball`, so a pass visibly travels from the passer to wherever it ended up.
- Sets `tickLength` to the action's `seconds`, clamped to 1.5–8.
- Turns the step's events into commentary lines (section 6).
- Pauses automatically at half time and full time.

### Worked example: how long a pass takes on screen
A short pass takes 3.1 game seconds (Phase 2's clock table). At the default 2×:

```
real time = tickLength / (BASE_RATE × speed) = 3.1 / (30 × 2) ≈ 0.05 s
```

That is three frames at 60 fps, so a passing move flows quickly. At 1× the same pass takes about 0.1 s and a long pass (4.6 s) about 0.15 s.

### Why clamp the step length to 1.5–8 seconds?
Some engine steps are long. A goal takes 50 game seconds (celebration and kick-off), and a foul 22. Without a clamp the dots would crawl for over a second after every goal while nothing happens. Clamping at 8 seconds keeps dead time short. The lower limit of 1.5 stops very quick actions from being invisible.

This clamp means the watching time is **shorter** than `BASE_RATE` alone suggests. The code comment says 90 minutes is "about 3 minutes" at 1×, which is the figure before the clamp. In practice a match at 1× is a little quicker, since dead-ball time is cut, and at 8× it lasts a few tens of seconds.

### Why the frame and step caps?
If the page stutters (garbage collection, a slow laptop), one frame might cover a long time. At 8× without a cap, one frame could try to play dozens of steps and jump the picture. Capping `dt` at 0.1 s and the loop at 20 steps keeps the motion believable even when the device is struggling.

### Easing
The glide uses an ease-in-out curve:

```ts
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
```

Dots start slowly, speed up, and slow down again as they arrive, which looks more like running than a straight line at constant speed.

---

## 5. Drawing the pitch (`draw()`)

Everything is drawn on one HTML canvas, 1050 × 680 pixels. That is 10 px per metre of a 105 × 68 m pitch. The playing area is inset by 25 px, and two one-line functions convert engine coordinates to pixels:

```ts
const px = (x: number) => 25 + (x / 100) * (W - 50);
const py = (y: number) => 25 + (y / 100) * (H - 50);
```

The CSS then scales the canvas to the width of the page, so it stays sharp on most screens and fits on small ones.

**Why a canvas instead of 23 HTML elements?** Moving 22 dots and a ball 60 times a second through React would re-render components on every frame. A canvas is one element that the code repaints directly, which is the normal way to draw a game.

### Layers, in drawing order

| Layer | Detail |
|---|---|
| Grass | `#1d6a3d`, with 6 lighter mowing stripes (every other twelfth of the pitch) |
| Markings | Chalk lines at 60% opacity: touchlines, halfway line, centre circle (9.15 m radius), both penalty areas (16.5 m deep), both six-yard boxes, and the goals |
| Players | A circle of radius 11 px per player in the team's kit colour. The player on the ball (`s.carrierId`) gets a 3 px orange (`#FF6B2C`) ring; everyone else a thin dark outline |
| Ball shadow | A dark ellipse on the ground under the ball |
| Ball | A white circle of radius 6 px, lifted above its shadow during long passes (below) |
| Caption | The last action's text (`s.lastAction.text`) in a dark box at the bottom, in Barlow Condensed, cut to 70 characters |

The markings use the same real dimensions as the engine. The penalty area runs to x = 15.7 (16.5 m ÷ 1.05) and between y = 20.3 and 79.7. The goal mouth runs from y = 44.6 to 55.4, which is 7.32 m.

### The ball's arc
A pass along the ground and a long diagonal both move the ball from A to B in the engine. To suggest height, the ball is drawn lifted above its shadow by:

```ts
const lift = Math.sin(Math.PI * t) * Math.min(14, Math.hypot(ball.x - ball.px, ball.y - ball.py) * 0.5);
```

The lift is zero at the start and end of the glide and greatest half-way. A longer ball rises higher, up to 14 px. The shadow stays on the ground. A 10-unit pass rises 5 px; a 40-unit switch of play reaches the 14 px cap. This is just for show: the engine doesn't model the ball's height.

### Kit colours (`kitColours`)
The home side wears its primary colour. The away side wears its primary unless it is too close to the home colour; then its secondary; and if that also clashes, near-white `#f2f2f2`. "Too close" means a distance under 120 in RGB space:

```
distance = √((r₁ − r₂)² + (g₁ − g₂)² + (b₁ − b₂)²)
```

Example, with the colours in `world.json`: Arsenal at home wear `#BD0510`. Liverpool's primary `#911712` is a distance of about 48 from it, so Liverpool switch to their secondary, white `#FFFFFF`. Chelsea's blue `#051495` is about 228 away from Arsenal's red, so both teams keep their primaries. The same colours are used for the scoreboard stripes, the momentum bar and the dots beside commentary lines.

---

## 6. Scoreboard, momentum, stats and commentary

### Scoreboard
Badges, short names and the score come straight from `s.home.goals` and `s.away.goals`. The clock uses the engine's `matchMinute(s)`:

| Engine state | Clock shows |
|---|---|
| Playing, 23 minutes in | `23'` |
| First-half added time, 2 minutes in | `45+2'` |
| Half time | `HT` |
| Full time | `FT` (on a grey background instead of orange) |

`matchMinute` works out added time from the half's clock. `Math.floor(clock / 60) + 1` gives the minute, and anything past 45 in a half becomes "45+n" or "90+n". Every `MatchEvent` stores the same `minute` and `addedTime` fields, which the commentary uses.

### Momentum bar
`s.momentum` runs from −100 (away on top) to +100 (home on top). The bar is drawn from the centre, in the colour of the side on top, with a width of `|momentum| / 2` percent of the bar. So +60 is a home-coloured bar covering 30% of the width, to the right of centre.

The engine updates momentum after every step: it keeps 95% of the old value and adds a push for where the ball is and whether there was a shot. At the time of writing, the push is +2.5 in the final third, +0.5 in the middle third and −0.5 in the team's own third, plus 6 for a shot or header. Those numbers are in `step()` in `src/engine/match/engine.ts` and belong to the match engine's calibration (Phase 2). The view only draws the result. The xG of each side is shown above the bar.

### Live stats
Shots, shots on target, corners and fouls for each side, read straight from the team states.

### Commentary
`describe()` turns each `MatchEvent` from a step into a line:

| Event type | Line | Style |
|---|---|---|
| `goal` | "GOAL! Saka, assisted by Ødegaard" | Orange, bold |
| `penalty_goal` | "GOAL! Palmer scores the penalty" | Orange, bold |
| `own_goal` | "Own goal by …" | Orange, bold |
| `penalty_miss` | "Penalty missed by …!" | |
| `woodwork` | "… hits the woodwork!" | |
| `shot_saved` | "Saved! … is denied" | |
| `yellow` | "Yellow card: …" | |
| `red` | "RED CARD: … is sent off" | Red |
| `sub` | "Substitution: X replaces Y" | |
| `injury` | "… is injured" | |
| `half_time`, `full_time` | "Half time", "Full time" | Small capitals |

Other event types (kick-offs, blocked and missed shots) produce no line of their own. To keep the feed lively between events, a step that produced no line but was a **shot, header, through ball or cross** adds the engine's own action text, such as "Saka beats his man". Passes and dribbles in midfield don't, otherwise the feed would scroll too fast to read.

Each line shows the minute (with added time, for example `90+3'`) and a dot in the team's colour. The newest line is at the top, and the feed keeps the last 60.

---

## 7. The controls

| Control | What it does |
|---|---|
| Kick off / Play / 2nd half / Pause | One button. It reads "Kick off" before the first step (`s.tick === 0`), "2nd half" at half time, "Play" when paused mid-match and "Pause" while playing |
| 1× 2× 4× 8× | Sets the speed. Takes effect on the next frame |
| Skip to end | Plays the rest of the match instantly |
| Subs (n/5) | Pauses and opens the substitutions panel. Shows subs used out of `s.maxSubs` |
| Tactics | Pauses and opens the tactics panel |
| Match report | Appears at full time. Saves the result and opens the match report |

Subs and Tactics appear only when one of the two clubs is yours (`userSide` is not null). The match **pauses automatically** at half time and full time, so you get a natural moment to make changes.

### Skip to end
```ts
const skip = () => {
  simulateToEnd(s);
  syncDots(s, dots.current);
  pushFeed(s.events.slice(-12).map(...));
  setPaused(true);
  setFinished(true);
};
```
`simulateToEnd` keeps calling `step()` on the same state until full time, so skipping is the same as watching at infinite speed. The changes you made before skipping stay in effect, and the last 12 events are added to the commentary so you can see how it ended.

### Substitutions
The panel has two columns:
1. **Player to take off**: everyone on the pitch, with their slot (`ST`, `CB`…), current condition as a percentage, and a yellow-card or injury marker.
2. **Player to bring on**: bench players who haven't played yet (`!p.onPitch && p.enteredAt === -1`), with their overall rating.

Pick one from each column and `makeSubstitution(s, userSide, outId, inId)` runs inside the engine. The engine checks the rules and either makes the change or returns a reason, which the screen shows:

| Check (in `makeSubstitution`) | Message |
|---|---|
| The match is over | "The match is over" |
| All substitutions used (5 by default) | "All 5 substitutions used" |
| The outgoing player isn't on the pitch | "That player is not on the pitch" |
| The incoming player has played, is on, or was sent off | "That player is not available on the bench" |

A valid sub puts the new player in the same formation slot and spot on the pitch, adds a `sub` event, adds 30 seconds of stoppage time (`stoppageCredit += 0.5`), and recalculates everyone's attribute multipliers. From the next `step()` onwards, the engine is choosing actions with the new player's attributes.

**Worked example.** Your striker is on 58% condition in the 65th minute. In the engine, condition scales every attribute by `0.8 + 0.2 × condition/100`, so at 58% he plays at about 92% of his ability. A fresh substitute plays at close to 100%. The sub makes your next chances slightly more likely to be taken, and the random numbers drawn from then on differ, so the rest of the match takes a different path.

### Tactics
The tactics panel has four choices with three options each:

| Setting | Options | What the engine changes (Phase 2) |
|---|---|---|
| Mentality | defensive / balanced / attacking | How far forward the team stands, and how often players shoot or pass forward |
| Pressing | low / medium / high | How close defenders press and how fast players tire (high press × 1.2 fatigue) |
| Tempo | slow / normal / fast | Speed of play and fatigue (fast × 1.15) |
| Width | narrow / normal / wide | How spread out the team stands |

Each click calls `setTactics(s, userSide, next)` in the engine. The positions update on the next step. The engine can also change **formation** mid-match (it re-seats the players), but this panel doesn't offer it yet. You set your formation before kick-off on the Squad screen.

---

## 8. Full time: handing the match back

At full time the "Match report" button runs:

```ts
const watched: SimulatedMatch = {
  result: finalize(s),
  lineups: lineupsRef.current!,
  conditions: finalConditions(s),
};
await run({ type: "playUserMatch", fixtureId: fixture.id, watched });
navigate(`/match/${fixture.id}`);
```

`SimulatedMatch` is the same object type every `MatchSimulator` returns (Phase 3). So the watched match goes into the season loop exactly like a simulated one. The worker does this:

```ts
const watched = new Map<string, SimulatedMatch>();
const simulate: MatchSimulator = (ctx) => watched.get(ctx.fixture.id) ?? engineSimulator(ctx);
...
case "playUserMatch":
  if (command.watched) watched.set(command.fixtureId, command.watched);
  playDay(w, simulate);
  watched.clear();
```

The simulator passed to `playDay` is a small wrapper. For your fixture it returns the match you watched; for every other fixture that day it runs the engine as usual. Then `playDay` does everything it always does: stats, condition, morale, cards and bans, injuries, news, finances, the transfer market and overnight recovery. Finally the save is written to IndexedDB, and the match report opens.

**Why this design?** The season loop already has one entry point for matches, the `MatchSimulator` function. Plugging the watched result in as "a simulator that already knows the answer" meant `playDay` needed no changes at all. Whether you quick-sim or watch, the same code applies the result, so the two can't drift apart.

---

## 9. How it was tested

- **Engine tests** (`src/engine/match/engine.test.ts`, from Phase 2) cover what the view relies on:
  - Every player and the ball stay inside 0–100 on every one of 200 steps.
  - A manual substitution is accepted, and repeating it is refused.
  - A formation change re-seats the team.
  - A side with auto-subs off never substitutes on its own.
  - The same seed gives exactly the same match.
- **Type checking.** `npm run build` runs `tsc --noEmit`, so the view can't call the engine with the wrong shapes.
- **In the browser.** `scripts/ui-smoke.ts` drives the real app in headless Microsoft Edge (see the Phase 4 report):
  - Continue to match day, click "Watch match".
  - Set 8×, click "Kick off", wait 6 seconds and screenshot the live pitch.
  - Open the Subs panel and screenshot it.
  - Skip to the end, click "Match report" and wait for the report page.
  - Fail on any page or console error.

---

## 10. Limitations

- **No test proves the "Done when" line automatically.** The smoke test opens the Subs panel but doesn't make a sub, and no unit test compares a match with and without a substitution. The mechanism is sound (the sub changes the state the next step reads, and later random draws differ), but a test should play the same seed twice, sub in one copy at minute 60, and check that the event streams diverge from then on.
- **Leaving mid-match throws the match away.** The match state lives only in the page. If you navigate away or refresh, nothing is saved, and the fixture is still unplayed. Coming back starts it again from kick-off with the same seed. That also means you could replay the first half until you like it, which a stricter game would prevent by saving the state or the seed position.
- **Watching and quick-simming can give different results** even if you don't touch anything, because your side has no automatic subs in the live view (section 3).
- **No formation change mid-match** in the UI, although the engine supports it.
- ~~**The substitution window rule isn't applied to you.**~~ Fixed later: your changes are limited to 3 stoppages too, with half-time free.
- **Skip loses added-time labels in the feed.** The lines added on skip show `90'` rather than `90+3'`, because that path formats the minute without `addedTime`.
- **Dots have no names or numbers.** You can't tell which dot is which player except the one on the ball (via the caption). A hover label or shirt numbers would help.
- **The ball's height is made up.** The arc is drawn from the distance travelled. The engine doesn't distinguish a lofted pass from a ground pass for drawing.
- **One canvas size.** The canvas is scaled by CSS, which works, but on a phone the pitch becomes small and the controls wrap. A mobile layout is planned for Phase 14.
- **The engine runs on the page thread while watching.** That is fine because a step costs microseconds, but if the engine ever became much heavier, the live view would need to move into the worker too.

---

## 11. How to check this phase yourself

```powershell
npm run dev                         # then open http://localhost:5173
# New game → pick a club → Continue → Watch match → Kick off
npx vitest run src/engine/match     # engine tests, including subs and tactics
npx tsx scripts/ui-smoke.ts         # with the dev server running: drives the live view in Edge
```

---

## 12. How to explain this phase in an interview

- "The live view **doesn't replay a recording, it runs the engine**. The engine is a state machine with a `step()` function, so the page calls it at a watchable pace and draws the state after each step. That's what makes substitutions possible: you're editing the state the next step reads."
- "Steps are jumps of a few seconds, so I **interpolate** every dot and the ball between the old and new positions with an ease-in-out curve. Step lengths are clamped to 1.5–8 seconds so a 50-second goal celebration doesn't freeze the screen."
- "I draw on a **canvas** rather than with React elements, because moving 23 objects 60 times a second through React would mean constant re-rendering."
- "The watched match goes back into the season loop through the **same `MatchSimulator` interface** as a simulated one. The worker wraps the simulator so it returns the watched result for that fixture, so there's one code path for applying results."
- "The live match uses the **same `matchContext` and seed** as a quick sim, so it's the same match until you intervene, or until the point where the assistant would have made subs for you."
