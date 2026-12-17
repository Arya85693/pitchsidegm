# PitchsideGM

A free soccer management game that runs in your browser. Play as a club's real manager or create your own, and take charge of a real club from Europe's top five leagues, their second divisions, or the top flights of the Netherlands, Portugal, Turkey, Belgium, Scotland, Austria, Switzerland, Greece, Norway, Czechia and Denmark, play for the Champions League, Europa League, Conference League and Super Cup while your players go off to the Nations League, the Euros, the Copa América, the Africa Cup of Nations and the World Cup, alongside the real managers of every other club, with player ratings calculated from real match statistics and a world that keeps reacting to real football news.

**Start with [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md).** It covers the full design, every phase, and the decisions behind them. Every phase, from the first design (Phase 0) to spoken commentary (Phase 21), has a detailed report in [`docs/`](docs/) that explains what was built, how it works and how it was checked, so the project can be learned phase by phase, and [How the World Works](docs/How%20the%20World%20Works.md) explains every rule in the game.

## What's built

- **A real world:** 21 leagues, 364 clubs and about 10,300 real players with their contracts, values, injuries and this season's fixtures, built from public match data (`pipeline/`).
- **Ratings from real statistics:** 13 attributes per player from per-90 numbers, adjusted for possession and position, then fitted to how good each player really is. Aerial ability follows the headers a player really wins.
- **A match engine:** a seeded simulation of every match with substitutions, tactics, cards, injuries and added time, tuned against real league averages, with team shape checked against real tracking data. Computer managers set up for each opponent and change it with the score, as far as their pragmatism goes.
- **Decisions learned from real matches:** what a player on the ball does, and who he passes to, come from models trained on 1.9 million real decisions and 164,000 passes from free event and tracking data (scikit-learn), tested on matches they never saw and on a second data set.
- **Watch in 2D or 3D:** your matches play on a live 2D board or in 3D (players, stadium and four cameras drawn in code, with the ball kept at the carrier's feet and defenders closing him down), switched at any time and full screen in either; live stats, commentary and line-ups beside the pitch; each device remembers its choice.
- **Spoken commentary (built, not in the game yet):** two commentators (Kokoro voices recorded ahead of time) for the matches you watch, with every player's name said the way British TV says it, academy players included. The code and tools are in the repository; the recordings are kept on disk and the game doesn't play them yet.
- **A full career:** seasons with promotion and relegation, domestic cups, the Champions League, Europa League, Conference League and Super Cup, and international tournaments.
- **Real managers and styles:** every club plays the way its real manager's sides do, measured from real games: possession sides keep the ball, direct ones go long, pressing ones hunt it high. Shots are shared out by position as in real matches and a side's main scorer gets marked closer, so goals spread round the team; the better side wins more often, as in real leagues.
- **The squad side:**
  - transfers, loans and contract renewals with negotiation, each on a screen laid out like a chat with the numbers on top; AI clubs, real loans, and January recalls (January deals for your club cost more, but are possible); selling through the same talks as buying, with rival bids now and then;
  - a player search that puts fit for your tactics first, picks a position in two steps (group, then exact spot) and finds players who also play it;
  - youth academies rated from real records;
  - player development and aging;
  - morale, and injuries from each player's real medical record.
- **The club side:**
  - finances and budgets, with financial rules;
  - club prestige and the pull it gives in transfers;
  - a board with expectations;
  - press conferences.
- **Presentation:** a news centre, a game world that reacts to real football news, scouting with a plain-English search, your club's colours across the game, trophy celebrations, and contract signings.
- **Learning the game:** a guided tour on a new save that opens every page in turn and explains it, a How to play page, and a short tip on each screen the first time it is opened.
- **Saves:** saves stay in the browser, can be exported and imported, and can sync to the cloud (optional).
- **3D match demos** (`demo/`): Manchester United v Manchester City and Real Madrid v Barcelona in 3D, with figures, kits, lighting and goal replays all drawn in code.
  - Every player is calibrated to his real passing, shooting, take-ons and tackling.
  - Each side is fitted to its real possession, chances, fouls and cards.
  - A full match day runs on the website engine's own numbers: home advantage, form, tiredness, substitutions, injuries and saves.

## Next

A final pre-launch pass (a full season played through in the browser, phone speed, saves), then going live. The 3D demos still run their own fitted model; moving them onto the website's learned model is for later. After launch: Brazil, MLS and the Saudi league, and the spoken commentary (built and recorded, Phase 21) can be switched back on.

## Run it

```powershell
npm install
npm run dev      # http://localhost:5173
npm test
```

The commentary is recorded by [`pipeline/commentary/generate.py`](pipeline/commentary/generate.py) (Python 3.10 with Kokoro 82M): `npx tsx scripts/commentary-names.ts` lists every name, then `generate.py phrases` and `generate.py names` write the clips to `public/audio/commentary/` (kept out of the repository; without them matches are simply silent).

The data pipeline is in [`pipeline/`](pipeline/) (Python 3.13). It builds `public/data/world.json`, the real-world snapshot each new save starts from, and `public/data/managers.json`, the real managers with ratings from their clubs' results (`pipeline/managers.py`, then `pipeline/manager_ratings.py`).

## Cloud saves (optional)

The game works fully without them: saves live in the browser and can be exported to a file. To let players continue a save on another device:

1. Create a free project at [supabase.com](https://supabase.com) and run [`supabase/migrations/20261210_cloud_saves.sql`](supabase/migrations/20261210_cloud_saves.sql) in its SQL Editor.
2. Under Authentication → URL Configuration, add the site's address (and `http://localhost:5173`) as redirect URLs.
3. Copy `.env.example` to `.env.local` (or set the same variables in Vercel) with the project URL and anon key.

## Stack

TypeScript · React · Vite · Tailwind CSS · three.js · IndexedDB (Dexie) · Supabase (optional cloud saves) · Vitest · Playwright · Python (requests, pytest, scikit-learn) · GitHub Actions
