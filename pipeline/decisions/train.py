"""
Train the decision model: what a player on the ball does (short pass, long pass, through ball,
take-on, cross or shot) from where he is, his position, whether he's under pressure and the score.

A multinomial logistic regression on StatsBomb's open data (build_statsbomb.py), tested on matches
it never saw. Its features are only things the match engine knows, so the engine can work the same
sums (src/engine/match/decisions.ts reads the exported model):

  x bands     where he is along the pitch (9 bands), and in which band across it (4)
  in box, wide, distance and angle to goal
  role        his position (10 groups), and role x x-band, role x in box
  pressured   under pressure (as StatsBomb marks it), and pressured x x-band
  score       goal difference and the minute

Pressure in the engine is a nearest-opponent distance; the 360 frames give, for each distance, the
chance StatsBomb marks a player as pressured, so the engine can mix the two answers.

Run: pipeline/.venv/Scripts/python -I pipeline/decisions/train.py
Writes src/engine/match/decision-model.json and prints the test results.
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from scipy import sparse
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import log_loss, roc_auc_score

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data" / "cache" / "decisions_statsbomb.csv.gz"
OUT = HERE.parents[1] / "src" / "engine" / "match" / "decision-model.json"

CLASSES = ["short_pass", "long_pass", "through_ball", "dribble", "cross", "shot"]
X_BANDS = [15, 30, 45, 55, 66, 75, 84, 92]          # upper edges; the last band runs to 100
Y_BANDS = [10, 20, 30]                               # |y - 50| upper edges; the last runs to 50
GROUP = {"GK": "GK", "CB": "CB", "RB": "FB", "LB": "FB", "RWB": "WB", "LWB": "WB", "DM": "DM", "CM": "CM",
         "AM": "AM", "RM": "WM", "LM": "WM", "RW": "W", "LW": "W", "ST": "ST"}
GROUPS = ["GK", "CB", "FB", "WB", "DM", "CM", "AM", "WM", "W", "ST"]


def band(v: float, edges: list[float]) -> int:
    for i, e in enumerate(edges):
        if v < e:
            return i
    return len(edges)


def in_box(x: float, y: float) -> bool:
    return x >= 84.3 and 20.3 <= y <= 79.7


def goal_geometry(x: float, y: float) -> tuple[float, float]:
    """Metres to the goal centre, and the angle the goal mouth makes (radians)."""
    dx, dy = (100 - x) * 1.05, (y - 50) * 0.68
    d = math.hypot(dx, dy)
    a = abs(math.atan2(3.66 - dy, max(dx, 0.3)) - math.atan2(-3.66 - dy, max(dx, 0.3)))
    return d, a


def feature_names() -> list[str]:
    names = [f"xb{i}" for i in range(len(X_BANDS) + 1)][1:] + [f"yb{i}" for i in range(len(Y_BANDS) + 1)][1:]
    names += ["box", "wide", "dist", "angle"]
    names += [f"r_{g}" for g in GROUPS[1:]]
    names += [f"r_{g}_xb{i}" for g in GROUPS for i in range(len(X_BANDS) + 1)]
    names += [f"r_{g}_box" for g in GROUPS]
    names += ["pr"] + [f"pr_xb{i}" for i in range(len(X_BANDS) + 1)] + ["pr_box"]
    names += ["lead", "trail", "minute", "lead_late", "trail_late"]
    return names


NAMES = feature_names()
INDEX = {n: i for i, n in enumerate(NAMES)}


def features(x: float, y: float, role: str, pressured: float, score: int, minute: float) -> dict[int, float]:
    """The same sums decisions.ts does, so the engine and this file agree. Only the non-zero ones."""
    f: dict[int, float] = {}
    xb, yb = band(x, X_BANDS), band(abs(y - 50), Y_BANDS)
    if xb:
        f[INDEX[f"xb{xb}"]] = 1
    if yb:
        f[INDEX[f"yb{yb}"]] = 1
    box = in_box(x, y)
    f[INDEX["box"]] = box
    f[INDEX["wide"]] = y < 24 or y > 76
    d, a = goal_geometry(x, y)
    f[INDEX["dist"]] = d / 50
    f[INDEX["angle"]] = a
    g = GROUP[role]
    if g != "GK":
        f[INDEX[f"r_{g}"]] = 1
    f[INDEX[f"r_{g}_xb{xb}"]] = 1
    f[INDEX[f"r_{g}_box"]] = box
    f[INDEX["pr"]] = pressured
    f[INDEX[f"pr_xb{xb}"]] = pressured
    f[INDEX["pr_box"]] = pressured * box
    late = min(1.0, max(0.0, (minute - 60) / 30))
    f[INDEX["lead"]] = score > 0
    f[INDEX["trail"]] = score < 0
    f[INDEX["minute"]] = minute / 90
    f[INDEX["lead_late"]] = (score > 0) * late
    f[INDEX["trail_late"]] = (score < 0) * late
    return {i: float(v) for i, v in f.items() if v}


def matrix(rows: list[dict]) -> sparse.csr_matrix:
    data, cols, ptr = [], [], [0]
    for r in rows:
        f = features(float(r["x"]), float(r["y"]), r["role"], float(r["pressured"]), int(r["score_diff"]), float(r["minute"]))
        cols.extend(f.keys())
        data.extend(f.values())
        ptr.append(len(cols))
    return sparse.csr_matrix((np.array(data), np.array(cols), np.array(ptr)), shape=(len(rows), len(NAMES)))


def held_out(match: str) -> bool:
    """One match in five is kept back for testing, the same ones every run."""
    return int(hashlib.md5(match.encode()).hexdigest(), 16) % 5 == 0


def zone(x: float, y: float, role: str) -> int:
    """The current engine's four zones (and keepers), for the comparison."""
    if role == "GK":
        return 0
    return 1 if x < 33 else 2 if x < 66 else 3 if not in_box(x, y) else 4


def engine_table(x: float, y: float, role: str) -> np.ndarray:
    """The hand-made weights the engine uses now (chooseAction, before attributes and tactics), without hold."""
    box, wide = in_box(x, y), y < 24 or y > 76
    if role == "GK":
        w = [60, 40, 0, 0, 0, 0]
    elif x < 33:
        w = [58, 15, 2, 6, 0, 0]
    elif x < 66:
        w = [55, 9, 8, 13, 4 if wide else 0, 0.6 if x > 62 else 0]
    elif not box:
        w = [40, 2, 13, 17, 20 if wide else 3, 6.1 if x > 71 and 25 < y < 75 else 0.5]
    else:
        w = [28, 0, 4, 14, 12 if wide else 0, 19]
    if GROUP[role] in ("CB", "FB", "WB"):
        w[3] *= 0.45
    p = np.array(w, dtype=float) + 1e-4
    return p / p.sum()


def main() -> None:
    rows = list(csv.DictReader(gzip.open(DATA, "rt", encoding="utf-8")))
    print(f"{len(rows)} decisions from {len({r['match'] for r in rows})} matches")
    X = matrix(rows)
    y = np.array([CLASSES.index(r["action"]) for r in rows])
    test = np.array([held_out(r["match"]) for r in rows])
    print(f"train {(~test).sum()}, test {test.sum()} (matches held out)")

    model = LogisticRegression(max_iter=400)
    model.fit(X[~test], y[~test])
    P = model.predict_proba(X[test])
    yt = y[test]

    # Baselines on the same test matches.
    prior = np.bincount(y[~test], minlength=6) / (~test).sum()
    zone_freq = np.ones((5, 6))
    for r, c in zip((rows[i] for i in np.where(~test)[0]), y[~test]):
        zone_freq[zone(float(r["x"]), float(r["y"]), r["role"]), c] += 1
    zone_freq /= zone_freq.sum(1, keepdims=True)
    test_rows = [rows[i] for i in np.where(test)[0]]
    Pz = np.array([zone_freq[zone(float(r["x"]), float(r["y"]), r["role"])] for r in test_rows])
    Pe = np.array([engine_table(float(r["x"]), float(r["y"]), r["role"]) for r in test_rows])
    print("\nTest matches (never seen in training):")
    print(f"  {'':34} log-loss  accuracy")
    for name, Q in [("always the average mix", np.tile(prior, (len(yt), 1))), ("the engine's current table", Pe),
                    ("average mix per engine zone", Pz), ("learned model", P)]:
        print(f"  {name:34} {log_loss(yt, Q, labels=range(6)):.4f}   {(Q.argmax(1) == yt).mean():.1%}")
    print(f"  (always 'short pass' is right {(yt == 0).mean():.1%} of the time)")

    xt = np.array([float(r["x"]) for r in test_rows])
    third = xt >= 66
    print("\nShot or not (ranking, AUC): all decisions {:.3f}, in the final third {:.3f}".format(
        roc_auc_score(yt == 5, P[:, 5]), roc_auc_score((yt == 5)[third], P[third, 5])))

    print("\nCalibration (predicted against what really happened, test matches):")
    for c in [5, 4, 3, 1]:
        edges = np.quantile(P[:, c], [0, .5, .8, .95, .99, 1])
        parts = []
        for lo, hi in zip(edges[:-1], edges[1:]):
            m = (P[:, c] >= lo) & (P[:, c] <= hi)
            parts.append(f"{P[m, c].mean():.1%}->{(yt[m] == c).mean():.1%}")
        print(f"  {CLASSES[c]:12} " + "  ".join(parts))

    # Where shots come from: share of open-play foot shots outside the box, real against the model.
    box = np.array([in_box(float(r["x"]), float(r["y"])) for r in test_rows])
    real_out = ((yt == 5) & ~box).sum() / max(1, (yt == 5).sum())
    pred_out = P[~box, 5].sum() / P[:, 5].sum()
    print(f"\nShots from outside the box: real {real_out:.1%}, model {pred_out:.1%}")

    # Pressure: the chance StatsBomb marks a man as pressured, from the nearest opponent's distance (360 frames).
    # Frames where the nearest visible opponent is 12 m or more away often have the man pressing him
    # out of the camera's view (a third are still marked pressured), so they're left out.
    with_d = [(float(r["opp_d"]), float(r["pressured"])) for r in rows if r["opp_d"] and float(r["opp_d"]) < 12]
    D = np.array([[d, math.log(d + 0.5)] for d, _ in with_d])
    pr = LogisticRegression(max_iter=200).fit(D, [p for _, p in with_d])
    a, (b, c) = float(pr.intercept_[0]), (float(v) for v in pr.coef_[0])
    chance = lambda d: 1 / (1 + math.exp(-(a + b * d + c * math.log(d + 0.5))))
    print(f"\nPressured, from 360 frames ({len(with_d)} decisions): " + ", ".join(f"{d} m {chance(d):.0%}" for d in (0.5, 1.5, 2.5, 3.5, 5, 8)))
    real = {}
    for d, p in with_d:
        k = min(int(d), 6)
        n, s_ = real.get(k, (0, 0))
        real[k] = (n + 1, s_ + p)
    print("  real: " + ", ".join(f"{k}-{k + 1} m {s_ / n:.0%}" for k, (n, s_) in sorted(real.items())))

    # Fit on everything for the engine, and export.
    final = LogisticRegression(max_iter=400).fit(X, y)
    OUT.write_text(json.dumps({
        "about": "Learned decision model (pipeline/decisions/train.py): multinomial logistic regression on StatsBomb open data.",
        "classes": CLASSES, "features": NAMES, "xBands": X_BANDS, "yBands": Y_BANDS, "groups": GROUP,
        "intercept": [round(v, 5) for v in final.intercept_],
        "coef": [[round(v, 5) for v in row] for row in final.coef_],
        "pressure": {"a": round(a, 5), "b": round(b, 5), "c": round(c, 5)},
        "decisions": len(rows),
    }, indent=1))
    print(f"\nwrote {OUT}")


if __name__ == "__main__":
    main()
