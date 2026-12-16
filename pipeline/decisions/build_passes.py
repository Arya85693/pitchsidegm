"""
Training examples for the pass-target model: when a player passed in open play, which team-mate he
picked out of those he could see. From StatsBomb's 360 frames, which show every visible player at
the moment of the pass.

Each pass gives one row per visible team-mate (the candidates), marked chosen or not. The chosen one
is the team-mate nearest the pass's end point (within 6 m; passes with nobody that close are left
out, as the target can't be told). Features are only things the match engine also knows, in its
frame (x and y 0 to 100, heading for x = 100; metres as the engine counts them):

  dist, forward, lateral    how far, how far forward and how far across the pass would go
  rx band, r_box, r_wide    where the team-mate is
  free                      metres from the team-mate to the nearest opponent
  kind                      short pass, long pass, through ball or cross (as build_statsbomb.py)

Run: pipeline/.venv/Scripts/python -I pipeline/decisions/build_passes.py
Writes pipeline/data/cache/pass_targets.csv.gz
"""
from __future__ import annotations

import csv
import gzip
import json
import math
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # build_statsbomb.py sits beside this file
from build_statsbomb import RAW, action_of, metres, to_engine  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "data" / "cache" / "pass_targets.csv.gz"
FIELDS = ["match", "pass", "kind", "x", "y", "rx", "ry", "dist", "forward", "lateral", "free", "chosen"]
PASS_KINDS = {"short_pass", "long_pass", "through_ball", "cross"}


def one_match(mid: int) -> list[list]:
    f360 = RAW / "three-sixty" / f"{mid}.json.gz"
    ev_path = RAW / "events" / f"{mid}.json.gz"
    if not f360.exists() or not ev_path.exists():
        return []
    frames = {f["event_uuid"]: f for f in json.loads(gzip.decompress(f360.read_bytes()))}
    rows: list[list] = []
    for e in json.loads(gzip.decompress(ev_path.read_bytes())):
        if e["type"]["name"] != "Pass" or "location" not in e:
            continue
        kind = action_of(e)
        if kind not in PASS_KINDS or "end_location" not in e["pass"]:
            continue
        fr = frames.get(e["id"])
        if not fr:
            continue
        mates = [to_engine(p["location"]) for p in fr["freeze_frame"] if p.get("teammate") and not p.get("actor") and not p.get("keeper")]
        opps = [to_engine(p["location"]) for p in fr["freeze_frame"] if not p.get("teammate")]
        if len(mates) < 4 or not opps:
            continue
        ax, ay = to_engine(e["location"])
        ex, ey = to_engine(e["pass"]["end_location"])
        near = min(range(len(mates)), key=lambda i: metres(*mates[i], ex, ey))
        if metres(*mates[near], ex, ey) > 6:
            continue
        for i, (rx, ry) in enumerate(mates):
            free = min(metres(rx, ry, ox, oy) for ox, oy in opps)
            rows.append([mid, e["id"], kind, round(ax, 2), round(ay, 2), round(rx, 2), round(ry, 2),
                         round(metres(ax, ay, rx, ry), 2), round((rx - ax) * 1.05, 2), round(abs(ry - ay) * 0.68, 2),
                         round(free, 2), int(i == near)])
    return rows


def main() -> None:
    mids = sorted(int(p.name.split(".")[0]) for p in (RAW / "three-sixty").glob("*.json.gz"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    n = passes = 0
    with gzip.open(OUT, "wt", newline="", encoding="utf-8") as fh, ProcessPoolExecutor(4) as pool:
        w = csv.writer(fh)
        w.writerow(FIELDS)
        for rows in pool.map(one_match, mids, chunksize=4):
            w.writerows(rows)
            n += len(rows)
            passes += sum(r[-1] for r in rows)
    print(f"done: {len(mids)} matches, {passes} passes, {n} candidate rows -> {OUT}")


if __name__ == "__main__":
    main()
