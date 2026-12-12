# PitchsideGM

A free soccer management game that runs in your browser. Play as a club's real manager or create your own, and take charge of a real club from Europe's top five leagues, their second divisions, or the Eredivisie, Liga Portugal, Süper Lig and Pro League, play for the Champions League, Europa League, Conference League and Super Cup while your players go off to the Nations League, the Euros, the Copa América, the Africa Cup of Nations and the World Cup, alongside the real managers of every other club, with player ratings calculated from real match statistics and a world that keeps reacting to real football news.

**Start with [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md).** It covers the full design, every phase, and the decisions behind them. Each finished phase has a detailed report in [`docs/`](docs/).

## Run it

```powershell
npm install
npm run dev      # http://localhost:5173
npm test
```

The data pipeline is in [`pipeline/`](pipeline/) (Python 3.13). It builds `public/data/world.json`, the real-world snapshot each new save starts from, and `public/data/managers.json`, the real managers with ratings from their clubs' results (`pipeline/managers.py`, then `pipeline/manager_ratings.py`).

## Cloud saves (optional)

The game works fully without them: saves live in the browser and can be exported to a file. To let players continue a save on another device:

1. Create a free project at [supabase.com](https://supabase.com) and run [`supabase/migrations/20261210_cloud_saves.sql`](supabase/migrations/20261210_cloud_saves.sql) in its SQL Editor.
2. Under Authentication → URL Configuration, add the site's address (and `http://localhost:5173`) as redirect URLs.
3. Copy `.env.example` to `.env.local` (or set the same variables in Vercel) with the project URL and anon key.

## Stack

TypeScript · React · Vite · Tailwind CSS · IndexedDB (Dexie) · Supabase (optional cloud saves) · Vitest · Playwright · Python (requests, pytest) · GitHub Actions
