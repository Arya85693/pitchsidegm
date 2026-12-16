"""
Test the decision model on another provider's data: Wyscout's public events for the 2017/18
top-five league seasons, World Cup 2018 and Euro 2016 (different seasons, different event
definitions, nothing the model trained on).

Wyscout's events map to the model's classes as: Simple, High, Head and Launch passes by length
(short under 30 m, long otherwise), Smart pass = through ball, Cross = cross, a ground attacking
duel tagged as a take-on = take-on, a shot not with the head = shot. Set pieces are separate events
in Wyscout and are left out, as in training. Wyscout gives only four roles (keeper, defender,
midfielder, forward), read as GK, CB, CM and ST, and no pressure: every decision is given the
training data's share of pressured decisions.

Run: pipeline/.venv/Scripts/python -I pipeline/decisions/validate_wyscout.py
"""
from __future__ import annotations

import gzip
import io
import json
import math
import zipfile
from pathlib import Path

import sys

import numpy as np
from sklearn.metrics import log_loss, roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parent))  # train.py sits beside this file
import train  # noqa: E402

RAW = Path(__file__).resolve().parents[1] / "data" / "raw" / "wyscout"
MODEL = json.loads(train.OUT.read_text())
ROLE = {"GK": "GK", "DF": "CB", "MD": "CM", "FW": "ST"}
PASS = {"Simple pass", "High pass", "Head pass", "Launch"}


def load() -> list[dict]:
    players = {p["wyId"]: ROLE.get(p["role"]["code2"]) for p in json.loads(gzip.decompress((RAW / "players.json.gz").read_bytes()))}
    z = zipfile.ZipFile(io.BytesIO(gzip.decompress((RAW / "events.zip.gz").read_bytes())))
    rows = []
    for name in z.namelist():
        comp = name.replace("events_", "").replace(".json", "")
        for e in json.loads(z.read(name)):
            role = players.get(e["playerId"])
            if role is None or not e.get("positions"):
                continue
            tags = {t["id"] for t in e.get("tags", [])}
            ev, sub = e["eventName"], e["subEventName"]
            x0, y0 = e["positions"][0]["x"], e["positions"][0]["y"]
            action = None
            if ev == "Pass":
                if sub == "Smart pass":
                    action = "through_ball"
                elif sub == "Cross":
                    action = "cross"
                elif sub in PASS and len(e["positions"]) > 1:
                    x1, y1 = e["positions"][1]["x"], e["positions"][1]["y"]
                    action = "long_pass" if math.hypot((x1 - x0) * 1.05, (y1 - y0) * 0.68) >= 30 else "short_pass"
            elif ev == "Duel" and sub == "Ground attacking duel" and tags & {503, 504}:
                action = "dribble"
            elif ev == "Shot" and 403 not in tags:
                action = "shot"
            if action is None:
                continue
            minute = e["eventSec"] / 60 + (45 if e["matchPeriod"] == "2H" else 0)
            rows.append({"comp": comp, "x": x0, "y": y0, "role": role, "pressured": 0, "score_diff": 0, "minute": minute, "action": action})
    return rows


def predict(rows: list[dict], pressured_share: float) -> np.ndarray:
    W, b = np.array(MODEL["coef"]), np.array(MODEL["intercept"])

    def soft(pr: float) -> np.ndarray:
        X = train.matrix([{**r, "pressured": pr} for r in rows])
        z = X @ W.T + b
        z -= z.max(1, keepdims=True)
        e = np.exp(z)
        return e / e.sum(1, keepdims=True)

    return (1 - pressured_share) * soft(0) + pressured_share * soft(1)


def main() -> None:
    rows = load()
    y = np.array([train.CLASSES.index(r["action"]) for r in rows])
    print(f"{len(rows)} Wyscout decisions ({', '.join(sorted({r['comp'] for r in rows}))})")
    P = predict(rows, 0.2)
    prior = np.bincount(y, minlength=6) / len(y)
    Pe = np.array([train.engine_table(r["x"], r["y"], r["role"]) for r in rows])
    print(f"  {'':34} log-loss  accuracy")
    for name, Q in [("Wyscout's own average mix", np.tile(prior, (len(y), 1))), ("the engine's current table", Pe), ("learned model (StatsBomb)", P)]:
        print(f"  {name:34} {log_loss(y, Q, labels=range(6)):.4f}   {(Q.argmax(1) == y).mean():.1%}")
    x = np.array([r["x"] for r in rows])
    print(f"  shot or not AUC: all {roc_auc_score(y == 5, P[:, 5]):.3f}, final third {roc_auc_score((y == 5)[x >= 66], P[x >= 66, 5]):.3f}")
    box = np.array([train.in_box(r["x"], r["y"]) for r in rows])
    print(f"  shots from outside the box: real {((y == 5) & ~box).sum() / (y == 5).sum():.1%}, model {P[~box, 5].sum() / P[:, 5].sum():.1%}")
    print("  share of decisions, real -> model:")
    for c, name in enumerate(train.CLASSES):
        print(f"    {name:12} {(y == c).mean():.1%} -> {P[:, c].mean():.1%}")


if __name__ == "__main__":
    main()
