"""
Turn StatsBomb's open event data into training examples for the decision model: every time a
player on the ball in open play made a decision (a pass, a cross, a through ball, a take-on or a
shot), where he was, his position, whether he was under pressure and, where StatsBomb's 360
frames show it, how far the nearest opponent was.

The examples use only what the match engine also knows, in its own frame: x and y from 0 to 100
with the attacking side heading for x = 100 (StatsBomb's 120 x 80 pitch scaled), metres as the
engine counts them (x 1.05 m and y 0.68 m per unit).

What counts, and how it maps to the engine's choices (engine.ts chooseAction):
  short_pass    an open-play pass under 30 m that isn't a cross or a through ball
  long_pass     an open-play pass of 30 m or more
  through_ball  a pass StatsBomb marks as a through ball
  cross         a pass StatsBomb marks as a cross
  dribble       a take-on (StatsBomb "Dribble")
  shot          an open-play shot with the foot (headers come from crosses in the engine)
Set pieces (corners, free kicks, throw-ins, goal kicks, kick-offs) are left out: the engine plays
them apart. Carrying the ball is part of a decision, not one of its own (the engine's "hold").

Run: pipeline/.venv/Scripts/python -I pipeline/decisions/build_statsbomb.py
Writes pipeline/data/cache/decisions_statsbomb.csv.gz
"""
from __future__ import annotations

import csv
import gzip
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "data" / "raw" / "statsbomb"
OUT = HERE.parent / "data" / "cache" / "decisions_statsbomb.csv.gz"

# StatsBomb's position names, as the engine's roles.
ROLE = {
    "Goalkeeper": "GK",
    "Right Back": "RB", "Left Back": "LB", "Right Wing Back": "RWB", "Left Wing Back": "LWB",
    "Right Center Back": "CB", "Left Center Back": "CB", "Center Back": "CB",
    "Right Defensive Midfield": "DM", "Left Defensive Midfield": "DM", "Center Defensive Midfield": "DM",
    "Right Center Midfield": "CM", "Left Center Midfield": "CM", "Center Midfield": "CM",
    "Right Midfield": "RM", "Left Midfield": "LM",
    "Right Attacking Midfield": "AM", "Left Attacking Midfield": "AM", "Center Attacking Midfield": "AM",
    "Right Wing": "RW", "Left Wing": "LW",
    "Right Center Forward": "ST", "Left Center Forward": "ST", "Center Forward": "ST", "Secondary Striker": "ST",
}
SET_PIECE_PASS = {"Corner", "Free Kick", "Throw-in", "Goal Kick", "Kick Off"}
LONG_M = 30.0
FIELDS = ["comp", "match", "x", "y", "role", "pressured", "opp_d", "score_diff", "minute", "action"]


def to_engine(loc: list[float]) -> tuple[float, float]:
    return loc[0] / 1.2, loc[1] / 0.8


def metres(ax: float, ay: float, bx: float, by: float) -> float:
    return math.hypot((ax - bx) * 1.05, (ay - by) * 0.68)


def action_of(e: dict) -> str | None:
    t = e["type"]["name"]
    if t == "Pass":
        p = e["pass"]
        if p.get("type", {}).get("name") in SET_PIECE_PASS:
            return None
        if p.get("cross"):
            return "cross"
        if p.get("through_ball") or p.get("technique", {}).get("name") == "Through Ball":
            return "through_ball"
        if "end_location" not in p:
            return None
        ax, ay = to_engine(e["location"])
        bx, by = to_engine(p["end_location"])
        return "long_pass" if metres(ax, ay, bx, by) >= LONG_M else "short_pass"
    if t == "Dribble":
        return "dribble"
    if t == "Shot":
        s = e["shot"]
        if s.get("type", {}).get("name") != "Open Play" or s.get("body_part", {}).get("name") == "Head":
            return None
        return "shot"
    return None


def nearest_opponent(frame: dict | None, ax: float, ay: float) -> float | None:
    """Metres from the man on the ball to the nearest visible opponent in the 360 frame."""
    if not frame:
        return None
    best = None
    for p in frame.get("freeze_frame", []):
        if p.get("teammate") or p.get("actor"):
            continue
        px, py = to_engine(p["location"])
        d = metres(px, py, ax, ay)
        best = d if best is None or d < best else best
    return best


def one_match(args: tuple[str, int]) -> list[list]:
    comp, mid = args
    ev_path = RAW / "events" / f"{mid}.json.gz"
    if not ev_path.exists():
        return []
    events = json.loads(gzip.decompress(ev_path.read_bytes()))
    frames: dict[str, dict] = {}
    f360 = RAW / "three-sixty" / f"{mid}.json.gz"
    if f360.exists():
        for f in json.loads(gzip.decompress(f360.read_bytes())):
            frames[f["event_uuid"]] = f
    rows = []
    goals: dict[int, int] = {}
    for e in events:
        team = e.get("team", {}).get("id")
        if e["type"]["name"] == "Shot" and e.get("shot", {}).get("outcome", {}).get("name") == "Goal":
            goals[team] = goals.get(team, 0) + 1
        if e["type"]["name"] == "Own Goal For":
            goals[team] = goals.get(team, 0) + 1
        if e.get("period", 1) > 4 or "location" not in e:
            continue
        a = action_of(e)
        if a is None:
            continue
        role = ROLE.get(e.get("position", {}).get("name", ""))
        if role is None:
            continue
        ax, ay = to_engine(e["location"])
        mine = goals.get(team, 0)
        theirs = sum(v for k, v in goals.items() if k != team)
        # A shot that scored is counted after the row, so the score is as it stood when he chose.
        if a == "shot" and e.get("shot", {}).get("outcome", {}).get("name") == "Goal":
            mine -= 1
        d = nearest_opponent(frames.get(e["id"]), ax, ay)
        rows.append([comp, mid, round(ax, 2), round(ay, 2), role, int(bool(e.get("under_pressure"))),
                     "" if d is None else round(d, 2), max(-3, min(3, mine - theirs)), e.get("minute", 0), a])
    return rows


def main() -> None:
    jobs: list[tuple[str, int]] = []
    for mf in sorted((RAW / "matches").glob("*.json.gz")):
        comp = mf.name.replace(".json.gz", "")
        for m in json.loads(gzip.decompress(mf.read_bytes())):
            jobs.append((comp, m["match_id"]))
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 4
    OUT.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with gzip.open(OUT, "wt", newline="", encoding="utf-8") as fh, ProcessPoolExecutor(workers) as pool:
        w = csv.writer(fh)
        w.writerow(FIELDS)
        for i, rows in enumerate(pool.map(one_match, jobs, chunksize=8)):
            w.writerows(rows)
            n += len(rows)
            if (i + 1) % 250 == 0:
                print(f"{i + 1}/{len(jobs)} matches, {n} decisions", flush=True)
    print(f"done: {len(jobs)} matches, {n} decisions -> {OUT}")


if __name__ == "__main__":
    main()
