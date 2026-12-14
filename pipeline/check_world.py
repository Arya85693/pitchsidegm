"""
Gate for the weekly refresh: check a freshly built world file before it replaces the
published one. A scrape that half-failed (a blocked request, a changed page layout)
must never reach players, so every check here is a hard failure.

Usage (from the project root):
    python pipeline/check_world.py public/data/world-next.json
Exit code 0 = the file is fine; 1 = it isn't (the problems are printed).
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

# What a good world of 21 leagues looks like. The ranges are wide enough for normal weekly
# change (transfers, youth call-ups) and narrow enough to catch a broken scrape.
EXPECTED_LEAGUES = {"eng1": 20, "esp1": 20, "ger1": 18, "ita1": 20, "fra1": 18,
                    "eng2": 24, "esp2": 22, "ger2": 18, "ita2": 20, "fra2": 18,
                    "ned1": 18, "por1": 18, "tur1": 18, "bel1": 18,
                    "sco1": 12, "aut1": 12, "sui1": 12, "gre1": 14, "nor1": 16, "cze1": 16, "den1": 12}
# Leagues that split (the engine's formats.ts): rounds before the split, and each group's size and
# legs. Their fixture lists run from the double round robin (the third round and the groups are
# drawn later) to the whole season.
SPLITS = {"sco1": (33, [(6, 1), (6, 1)]), "sui1": (33, [(6, 1), (6, 1)]), "aut1": (22, [(6, 2), (6, 2)]),
          "den1": (22, [(6, 2), (6, 2)]), "gre1": (26, [(4, 2), (4, 2), (6, 2)]), "cze1": (30, [(6, 1), (4, 0), (6, 1)])}
MIN_PLAYERS = 4_500
MIN_SQUAD = 16
MAX_SQUAD = 60
ATTRIBUTES = {"pace", "finishing", "longShots", "passing", "vision", "crossing", "dribbling",
              "tackling", "positioning", "aerial", "strength", "stamina", "goalkeeping"}


def problems(world: dict) -> list[str]:
    out: list[str] = []
    leagues = {l["id"]: l for l in world.get("leagues", [])}
    clubs = {c["id"]: c for c in world.get("clubs", [])}
    players = world.get("players", [])

    for lid, size in EXPECTED_LEAGUES.items():
        league = leagues.get(lid)
        if not league:
            out.append(f"league {lid} is missing")
            continue
        if len(league["clubIds"]) != size:
            out.append(f"{lid} has {len(league['clubIds'])} clubs, expected {size}")
        for cid in league["clubIds"]:
            if cid not in clubs:
                out.append(f"{lid} lists unknown club {cid}")

    if len(players) < MIN_PLAYERS:
        out.append(f"only {len(players)} players (expected at least {MIN_PLAYERS})")
    squad = Counter(p.get("clubId") for p in players)
    for cid, club in clubs.items():
        n = squad.get(cid, 0)
        if not MIN_SQUAD <= n <= MAX_SQUAD:
            out.append(f"{club.get('name', cid)} has {n} players")
        if not any(p.get("clubId") == cid and "GK" in p.get("positions", [])[:1] for p in players):
            out.append(f"{club.get('name', cid)} has no goalkeeper")

    bad_attrs = 0
    for p in players:
        attrs = p.get("attrs") or {}
        if set(attrs) != ATTRIBUTES or not all(isinstance(v, (int, float)) and 1 <= v <= 99 for v in attrs.values()):
            bad_attrs += 1
    if bad_attrs:
        out.append(f"{bad_attrs} players have missing or out-of-range attributes")

    # Every league needs its full double round robin, each fixture between two of its clubs (a
    # split league up to its whole season; Norway's is the calendar year, the same 30 rounds).
    per_league = Counter(f["competitionId"] for f in world.get("fixtures", []))
    for lid, league in leagues.items():
        n = len(league["clubIds"])
        have = per_league.get(lid, 0)
        if lid in SPLITS:
            regular, groups = SPLITS[lid]
            most = regular * n // 2 + sum(size * (size - 1) // 2 * legs for size, legs in groups)
            least = min(n * (n - 1), regular * n // 2)
            if not least <= have <= most:
                out.append(f"{lid} has {have} fixtures, expected {least} to {most}")
        elif have != n * (n - 1):
            out.append(f"{lid} has {have} fixtures, expected {n * (n - 1)}")
    members = {lid: set(l["clubIds"]) for lid, l in leagues.items()}
    stray = [f["id"] for f in world.get("fixtures", [])
             if f["homeId"] not in members.get(f["competitionId"], set())
             or f["awayId"] not in members.get(f["competitionId"], set())]
    if stray:
        out.append(f"{len(stray)} fixtures involve clubs outside their league (e.g. {stray[0]})")

    for key in ("version", "season", "seasonStart", "seasonEnd"):
        if not world.get(key):
            out.append(f"'{key}' is missing")
    return out


def main(path: str) -> int:
    world = json.loads(Path(path).read_text(encoding="utf-8"))
    found = problems(world)
    if found:
        print(f"{path}: {len(found)} problem(s)")
        for p in found[:50]:
            print("  -", p)
        return 1
    print(f"{path}: OK ({len(world['clubs'])} clubs, {len(world['players'])} players, {len(world['fixtures'])} fixtures)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "public/data/world.json"))
