# PitchsideGM

A free soccer management game that runs in your browser. Take charge of a real club from Europe's top five leagues, with player ratings calculated from real match statistics and a world that keeps reacting to real football news.

**Start with [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md).** It covers the full design, every phase, and the decisions behind them. Each finished phase has a detailed report in [`docs/`](docs/).

## Run it

```powershell
npm install
npm run dev      # http://localhost:5173
npm test
```

The data pipeline is in [`pipeline/`](pipeline/) (Python 3.13). It builds `public/data/world.json`, the real-world snapshot each new save starts from.

## Stack

TypeScript · React · Vite · Tailwind CSS · IndexedDB (Dexie) · Vitest · Python (requests, BeautifulSoup, pytest)
