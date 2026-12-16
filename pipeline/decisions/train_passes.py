"""
Train the pass-target model: which team-mate a passer picks, from StatsBomb's 360 frames
(build_passes.py). A logistic regression scores each candidate; the engine turns the scores of all
its candidates into odds (a softmax), so only the differences between team-mates matter.

Features, each for the kind of pass (short, long, through ball):
  dist, dist², forward, backward, lateral   the pass the team-mate would need (metres / 30)
  free                                      metres from him to the nearest opponent (capped at 10)
  r_box, r_wide, rx bands                   where he is
  box_from_third                            he's in the box and the passer is in the final third

Tested on matches it never saw: how often its favourite is the team-mate really picked, against
the nearest team-mate and the engine's current rule (chooseReceiver).

Run: pipeline/.venv/Scripts/python -I pipeline/decisions/train_passes.py
Writes src/engine/match/pass-model.json
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
from scipy import sparse
from sklearn.linear_model import LogisticRegression

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data" / "cache" / "pass_targets.csv.gz"
OUT = HERE.parents[1] / "src" / "engine" / "match" / "pass-model.json"
KINDS = ["short_pass", "long_pass", "through_ball"]
RX_BANDS = [30, 45, 55, 66, 75, 84, 92]
BASE = ["dist", "dist2", "forward", "backward", "lateral", "free", "r_box", "r_wide", "box_from_third"] + [f"rx{i}" for i in range(1, len(RX_BANDS) + 1)]
NAMES = [f"{k}:{b}" for k in KINDS for b in BASE]
INDEX = {n: i for i, n in enumerate(NAMES)}


def band(v: float, edges: list[float]) -> int:
    for i, e in enumerate(edges):
        if v < e:
            return i
    return len(edges)


def features(kind: str, x: float, rx: float, ry: float, dist: float, forward: float, lateral: float, free: float) -> dict[int, float]:
    """The same sums passes.ts does."""
    k = kind + ":"
    f = {
        INDEX[k + "dist"]: dist / 30, INDEX[k + "dist2"]: (dist / 30) ** 2,
        INDEX[k + "forward"]: max(0.0, forward) / 30, INDEX[k + "backward"]: max(0.0, -forward) / 30,
        INDEX[k + "lateral"]: lateral / 30, INDEX[k + "free"]: min(free, 10) / 10,
    }
    box = rx >= 84.3 and 20.3 <= ry <= 79.7
    if box:
        f[INDEX[k + "r_box"]] = 1
        if x >= 66:
            f[INDEX[k + "box_from_third"]] = 1
    if ry < 24 or ry > 76:
        f[INDEX[k + "r_wide"]] = 1
    b = band(rx, RX_BANDS)
    if b:
        f[INDEX[f"{k}rx{b}"]] = 1
    return f


def held_out(match: str) -> bool:
    return int(hashlib.md5(match.encode()).hexdigest(), 16) % 5 == 0


def engine_rule(kind: str, x: float, rx: float, dist: float, forward_m: float) -> float:
    """chooseReceiver's weight now (attributes and roles left out), for the comparison."""
    dx = forward_m / 1.05
    if kind == "short_pass":
        return math.exp(-((dist - 14) ** 2) / 150) * (1 + max(-15, min(25, dx)) * 0.03) if 4 <= dist <= 32 else 0.0
    if kind == "long_pass":
        return math.exp(-((dist - 38) ** 2) / 400) * 1.7 if dx > 12 and dist > 22 else 0.0
    return 8 + 0.5 * dx if dx > 3 and rx > 55 else 0.0


def main() -> None:
    rows = [r for r in csv.DictReader(gzip.open(DATA, "rt", encoding="utf-8")) if r["kind"] in KINDS]
    data, cols, ptr = [], [], [0]
    for r in rows:
        f = features(r["kind"], float(r["x"]), float(r["rx"]), float(r["ry"]), float(r["dist"]), float(r["forward"]), float(r["lateral"]), float(r["free"]))
        cols.extend(f.keys())
        data.extend(f.values())
        ptr.append(len(cols))
    X = sparse.csr_matrix((np.array(data), np.array(cols), np.array(ptr)), shape=(len(rows), len(NAMES)))
    y = np.array([int(r["chosen"]) for r in rows])
    test = np.array([held_out(r["match"]) for r in rows])
    model = LogisticRegression(max_iter=500).fit(X[~test], y[~test])
    score = X @ model.coef_[0]

    # Per pass on the test matches: is the favourite the real target?
    groups: dict[str, list[int]] = defaultdict(list)
    for i in np.where(test)[0]:
        groups[rows[i]["pass"]].append(i)
    hit = {"learned model": 0, "nearest team-mate": 0, "engine's current rule": 0}
    ll, n, by_kind = 0.0, 0, defaultdict(lambda: [0, 0])
    for idx in groups.values():
        if sum(y[i] for i in idx) != 1:
            continue
        n += 1
        true = next(i for i in idx if y[i])
        s = np.array([score[i] for i in idx])
        p = np.exp(s - s.max())
        p /= p.sum()
        ll -= math.log(max(p[idx.index(true)], 1e-9))
        best = idx[int(np.argmax(s))]
        hit["learned model"] += best == true
        by_kind[rows[true]["kind"]][0] += 1
        by_kind[rows[true]["kind"]][1] += best == true
        hit["nearest team-mate"] += min(idx, key=lambda i: float(rows[i]["dist"])) == true
        ew = [engine_rule(rows[i]["kind"], float(rows[i]["x"]), float(rows[i]["rx"]), float(rows[i]["dist"]), float(rows[i]["forward"])) for i in idx]
        hit["engine's current rule"] += idx[int(np.argmax(ew))] == true
    cands = np.mean([len(v) for v in groups.values()])
    print(f"{len(groups)} test passes, {cands:.1f} visible team-mates each (picking at random: {1 / cands:.0%})")
    for k, v in hit.items():
        print(f"  {k:24} picks the real target {v / n:.1%}")
    print(f"  learned model log-loss {ll / n:.3f} (random {math.log(cands):.3f})")
    for k, (t, h) in by_kind.items():
        print(f"    {k:12} {h / t:.1%} of {t}")

    final = LogisticRegression(max_iter=500).fit(X, y)
    OUT.write_text(json.dumps({
        "about": "Learned pass-target model (pipeline/decisions/train_passes.py): logistic regression on StatsBomb 360 frames; the engine takes a softmax over team-mates.",
        "kinds": KINDS, "rxBands": RX_BANDS, "features": NAMES,
        "coef": [round(v, 5) for v in final.coef_[0]], "passes": int(y.sum()),
    }, indent=1))
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
