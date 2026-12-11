"""How much each club rotates its team, from three seasons of real league minutes.

For each club and season (2024/25, 2025/26 and the current one, from the saved minutes lists):
the eleven players with the most league minutes, and for each the share of the games he was
fit for that he played (injuries from his record, injury_history.py, are taken out, so a club
hit by injuries doesn't look like a rotating one). The club's figure is the average over its
eleven, weighted towards recent seasons (managers change).

A club with a thin squad plays its eleven out of necessity, not by choice. So the figure is
compared with what the squad's depth predicts (how far the market value of the next seven
players falls below the first eleven's), and only what is left over counts as the club's habit:
the game's team selection already deals with depth itself.

The habit becomes `club.rotation`: how much less a player counts when the manager picks his team
if he played three days ago or carries a heavy workload (0.01 for the clubs that rotate least,
0.08 for those that rotate most).
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

STATS = Path(__file__).resolve().parent / "data" / "raw" / "stats"
SEASON_WEIGHTS = {"2024-2025": 0.25, "2025-2026": 0.4, "current": 0.35}
LEAST, MOST = 0.01, 0.08
MIN_FIT_GAMES = 5


def _season_dates(name: str, today: date) -> tuple[date, date]:
    y = int(name[:4])
    end = date(y + 1, 5, 25)
    return date(y, 8, 10), min(end, today)


def _injured_days(medical: dict | None, a: date, b: date) -> int:
    total = 0
    for r in (medical or {}).get("log", []):
        s = date.fromisoformat(r["from"])
        lo, hi = max(s, a), min(s + timedelta(days=r["days"]), b)
        if hi > lo:
            total += (hi - lo).days
    return total


def habits(clubs: list[dict], players: list[dict], league_ids: dict[str, int], current: str, today: date,
           stats: Path = STATS) -> dict[str, dict]:
    """club id -> {"index": share of fit games his eleven played, "depth": value gap, "rotation": habit}."""
    by_id = {p["id"]: p for p in players}
    seasons = ["2024-2025", "2025-2026", current.replace("/", "-")]
    raw: dict[str, dict[str, float]] = defaultdict(dict)
    for lid in sorted(set(league_ids.values())):
        for season in seasons:
            path = stats / str(lid) / season / "mins_played.json"
            if not path.exists():
                continue
            rows = json.loads(path.read_text(encoding="utf-8"))["TopLists"][0]["StatList"]
            a, b = _season_dates(season, today)
            days = max(1, (b - a).days)
            by_team: dict[str, list[dict]] = defaultdict(list)
            for r in rows:
                by_team[f"c{r['TeamId']}"].append(r)
            for cid, team in by_team.items():
                games = max(r.get("MatchesPlayed") or 0 for r in team)
                if games < 8:
                    continue
                shares = []
                for r in sorted(team, key=lambda r: -(r.get("MinutesPlayed") or 0))[:14]:
                    p = by_id.get(f"p{r['ParticiantId']}")
                    fit = games * (1 - _injured_days(p.get("medical") if p else None, a, b) / days)
                    if fit >= MIN_FIT_GAMES:
                        shares.append(min(1.0, (r.get("MinutesPlayed") or 0) / (fit * 90)))
                shares = sorted(shares, reverse=True)[:11]
                if len(shares) >= 9:
                    key = "current" if season == seasons[-1] else season
                    raw[cid][key] = sum(shares) / len(shares)

    # Depth: mean log value of the best eleven minus the next seven, today's squads.
    squads: dict[str, list[float]] = defaultdict(list)
    for p in players:
        if p.get("clubId"):
            squads[p["clubId"]].append(math.log(max(1e5, p.get("value") or 1e5)))
    depth = {}
    for cid, vals in squads.items():
        vals.sort(reverse=True)
        if len(vals) >= 18:
            depth[cid] = sum(vals[:11]) / 11 - sum(vals[11:18]) / 7

    index = {}
    for cid, per in raw.items():
        w = sum(SEASON_WEIGHTS[k] for k in per)
        index[cid] = sum(v * SEASON_WEIGHTS[k] for k, v in per.items()) / w
    # What depth predicts (least squares), and the habit left over.
    both = [c for c in index if c in depth]
    n = len(both)
    out: dict[str, dict] = {}
    if n < 10:
        return out
    mx = sum(depth[c] for c in both) / n
    my = sum(index[c] for c in both) / n
    sxx = sum((depth[c] - mx) ** 2 for c in both) or 1.0
    slope = sum((depth[c] - mx) * (index[c] - my) for c in both) / sxx
    resid = {c: index[c] - (my + slope * (depth[c] - mx)) for c in both}
    ranked = sorted(both, key=lambda c: -resid[c])          # plays his eleven most first
    for i, c in enumerate(ranked):
        rotation = LEAST + (MOST - LEAST) * i / max(1, n - 1)
        out[c] = {"index": round(index[c], 3), "depth": round(depth[c], 3), "rotation": round(rotation, 3)}
    out["_slope"] = {"index": round(slope, 3), "depth": 0, "rotation": 0}
    return out
