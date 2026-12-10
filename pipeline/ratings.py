"""
Rating model: turn real statistics, market value and age into the 13 game attributes.

The idea in three steps
1. LEVEL. How good is the player overall? A blend of two independent signals:
   - market value (what the transfer market thinks), adjusted for age and league, and
   - performance (FotMob average match rating over this season and last, adjusted for league),
   with the performance signal trusted more the more minutes the player has.
2. SHAPE. What is the player good at, relative to others in the same position group?
   Each attribute gets a percentile (0..1) from the per-90 stats that describe it,
   shrunk towards 0.5 when the player has few minutes.
3. COMBINE. Skills: attribute = level + position baseline + spread * (percentile - 0.5).
   Physical attributes are not tied to how good the player is: pace comes from measured
   top speed (or an estimate of it), and strength, stamina and heading lean on body and
   running data with only a weak link to the level. Then the skills (not the physical
   attributes) are shifted together so that the overall rating, computed with the same
   weights the game uses (src/engine/position-weights.json), equals the level.

All constants are at the top of this file so they can be tuned in one place.
"""
from __future__ import annotations

import hashlib
import json
import math
from bisect import bisect_left
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEIGHTS = {k: v for k, v in json.loads(
    (ROOT.parent / "src" / "engine" / "position-weights.json").read_text(encoding="utf-8")).items()
    if not k.startswith("_")}

ATTRS = ["pace", "finishing", "longShots", "passing", "vision", "crossing", "dribbling",
         "tackling", "positioning", "aerial", "strength", "stamina", "goalkeeping"]

GROUP = {"GK": "GK", "RB": "DEF", "CB": "DEF", "LB": "DEF", "RWB": "DEF", "LWB": "DEF",
         "DM": "MID", "CM": "MID", "AM": "MID", "RM": "MID", "LM": "MID",
         "RW": "ATT", "LW": "ATT", "ST": "ATT"}

# League strength, in rating points added to the performance signal.
LEAGUE_PERF_BONUS = {"eng1": 2.5, "esp1": 1.5, "ger1": 0.5, "ita1": 0.5, "fra1": -1.0,
                     # Second tiers (Phase 12): a 7.0 there is worth much less than a 7.0 in the top flight.
                     "eng2": -6.5, "esp2": -9.5, "ger2": -9.5, "ita2": -9.5, "fra2": -9.5}
# Premier League market values run high for the same ability; divide them down first.
LEAGUE_VALUE_DEFLATOR = {"eng1": 1.25, "esp1": 1.0, "ger1": 1.0, "ita1": 1.0, "fra1": 1.0,
                         "eng2": 1.25, "esp2": 1.0, "ger2": 1.0, "ita2": 1.0, "fra2": 1.0}
# Second-tier market values are depressed relative to ability (less visibility, fewer buyers),
# so second-tier players get points added to their value level. Calibrated so best-11 averages
# land at: Championship ~67-77 (its best overlapping the weakest Premier League sides),
# other second tiers ~63-71. Top tiers: 0.
LEAGUE_VALUE_BONUS = {"eng2": 2.7, "esp2": 2.5, "ger2": 1.5, "ita2": 2.5, "fra2": 3.3}

# Position baselines: how far above (+) or below (-) the player's level an attribute
# sits for an average player of that position group, before the stats shape it.
BASELINE = {
    "GK":  {"pace": -30, "finishing": -55, "longShots": -50, "passing": -15, "vision": -35,
            "crossing": -50, "dribbling": -40, "tackling": -50, "positioning": -10, "aerial": -10,
            "strength": -8, "stamina": -25, "goalkeeping": 0},
    "DEF": {"pace": -4, "finishing": -30, "longShots": -22, "passing": -4, "vision": -14,
            "crossing": -10, "dribbling": -12, "tackling": 2, "positioning": 2, "aerial": 0,
            "strength": -2, "stamina": -2, "goalkeeping": -65},
    "MID": {"pace": -5, "finishing": -14, "longShots": -6, "passing": 2, "vision": 0,
            "crossing": -6, "dribbling": -3, "tackling": -8, "positioning": -8, "aerial": -16,
            "strength": -10, "stamina": 0, "goalkeeping": -65},
    "ATT": {"pace": 2, "finishing": 0, "longShots": -6, "passing": -8, "vision": -6,
            "crossing": -8, "dribbling": 0, "tackling": -30, "positioning": -28, "aerial": -14,
            "strength": -10, "stamina": -6, "goalkeeping": -68},
}
# Finer adjustments for single positions inside a group (added to the group baseline).
POSITION_BASELINE = {
    "CB":  {"crossing": -14, "dribbling": -4, "pace": -2, "vision": -4},
    "RB":  {"crossing": 4, "aerial": -8, "strength": -6}, "LB": {"crossing": 4, "aerial": -8, "strength": -6},
    "RWB": {"crossing": 6, "aerial": -10, "strength": -8, "tackling": -4},
    "LWB": {"crossing": 6, "aerial": -10, "strength": -8, "tackling": -4},
    "DM":  {"tackling": 8, "positioning": 8, "vision": -4, "finishing": -6},
    "AM":  {"vision": 4, "tackling": -12, "positioning": -10, "finishing": 4},
    "RM":  {"crossing": 4}, "LM": {"crossing": 4},
    "RW":  {"crossing": 4}, "LW": {"crossing": 4},
    # Strikers: their level is mostly finishing; elite ones dribble well below it (FC26: Kane 83
    # at 89, Haaland 80 at 91, Lautaro 85 at 88), so dribbling starts lower than for wingers.
    "ST":  {"crossing": -10, "passing": -4, "aerial": 6, "strength": 6, "dribbling": -6},
}
# How far the stats can move an attribute away from its baseline (in rating points, full range).
SPREAD = 26

# Physical attributes: how much of the anchor is the player's level (the rest is a typical
# top-flight player, REF_LEVEL). Data: top speed barely rises with level (+0.015 km/h per
# point across 408 Premier League players), so pace has no link at all.
PHYSICAL_ANCHOR = {"strength": 0.3, "stamina": 0.4, "aerial": 0.5}
REF_LEVEL = 73.0
# Most the skills are moved up (they hit the 99 ceiling) or down to bring the overall onto the level.
MAX_SHIFT = 6.0
MAX_SHIFT_DOWN = 14.0

# Pace from top speed (km/h), one scale for every position: 33.0 km/h (a typical outfield
# player) -> 70, each km/h is 8 points. Haaland 35.9 -> 93, Van Dijk 34.1 -> 79, Rodri 32.2 -> 64.
PACE_AT_KMH = 33.0
PACE_BASE = 70.0
PACE_PER_KMH = 8.0
# Measured top speed is trusted more with more minutes (it's a season's maximum, so short
# spells under-read): weight minutes / (minutes + SPEED_TRUST).
SPEED_TRUST = 600.0
# Estimated top speed when it isn't measured (outside the Premier League): ridge regression on
# 398 Premier League outfield players with 900+ minutes, 2025/26-2026/27. Cross-validated R2 0.22:
# position, age and dribbling explain a fifth of the spread, so estimates stay near the middle.
SPEED_MODEL = {"const": 33.31, "age": -0.108, "age2": -0.021, "over30": 0.236, "height": 0.009,
               "dribbles": 0.26,
               "pos": {"CB": -0.115, "FB": 0.372, "CM": -0.815, "AM": -0.305, "W": 0.512, "ST": 0.351}}
SPEED_GROUP = {"CB": "CB", "RB": "FB", "LB": "FB", "RWB": "FB", "LWB": "FB", "DM": "CM", "CM": "CM",
               "AM": "AM", "RM": "W", "LM": "W", "RW": "W", "LW": "W", "ST": "ST"}
GK_SPEED = 27.3  # average Premier League keeper
SPEED_POS_MEAN = {"CB": 33.31, "FB": 33.83, "CM": 32.66, "AM": 33.26, "W": 34.21, "ST": 33.9}  # height+dribbling part
ESTIMATE_STRETCH = 2.0

PEN_XG = 0.76          # FotMob's xG for a penalty
PEN_CONVERSION = 0.78  # share of penalties scored in the top five leagues

# Published top speeds outside England (pipeline/data/top_speeds.csv): the whole Bundesliga from
# the league's own tracking (sportschau.de), and top-speed lists for LaLiga, Ligue 1 and Champions
# League players. A full Bundesliga season sits on the Premier League scale (median 33.4 both); a
# part season reads 0.7 km/h lower for the same player (fewer sprints to beat), so it is raised.
SPEED_FILE = Path(__file__).resolve().parent / "data" / "top_speeds.csv"
PART_SEASON_GAP = 0.7
SPEED_LEAGUE = {"Bundesliga": "ger1", "LaLiga": "esp1", "Ligue 1": "fra1", "Serie A": "ita1"}
# The speed lists' spelling -> FotMob's, where the two differ by more than accents or word order.
SPEED_ALIASES = {"albert lokonga": "Albert Sambi Lokonga", "alex grimaldo": "Alejandro Grimaldo",
                 "joe scally": "Joseph Scally", "luca waldschmidt": "Gian-Luca Waldschmidt",
                 "marnon busch": "Marnon-Thomas Busch", "soufiane el faouzi": "Soufian El-Faouzi",
                 "vinicius souza": "Vini Souza", "eric dina ebimbe": "Junior Dina Ebimbe",
                 "junior adamu": "Chukwubuike Adamu"}


def speed_name(name: str) -> str:
    """Name key for matching speed lists: lower case, no accents, hyphens or dots, words sorted
    (so "Kim Min-jae" matches "Min-jae Kim")."""
    import unicodedata
    s = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c))
    plain = " ".join(s.lower().replace("-", " ").replace(".", " ").split())
    if plain in SPEED_ALIASES:
        return speed_name(SPEED_ALIASES[plain])
    return " ".join(sorted(plain.split()))


def load_top_speeds(path: Path = SPEED_FILE) -> dict[tuple[str, str], tuple[float, float]]:
    """(name key, league id) -> (km/h, trust). League tracking for a full season is trusted most;
    a part season next; press lists and Champions League figures least."""
    import csv
    if not path.exists():
        return {}
    found: dict[tuple[str, str], dict[int, list[float]]] = {}
    for r in csv.DictReader(path.open(encoding="utf-8")):
        kmh, period = float(r["kmh"]), r["period"]
        if period.startswith("2025/26") and ("full season" in period or period == "2025/26"
                                             or "bundesliga.com" in period):
            tier = 0
        elif "MD13" in period or "ligue1.com" in period:
            tier, kmh = 1, kmh + PART_SEASON_GAP
        else:
            tier = 2
        key = (speed_name(r["name"]), SPEED_LEAGUE[r["league"]])
        found.setdefault(key, {}).setdefault(tier, []).append(kmh)
    trust = {0: 0.9, 1: 0.8, 2: 0.7}
    out = {}
    for key, tiers in found.items():
        best = min(tiers)
        # Each figure is the fastest sprint over some run of games, so the highest is the best
        # read of a player's top speed when several lists have him.
        out[key] = (max(tiers[best]), trust[best])
    return out

# Per-attribute recipe: list of (stat key, weight). Stat keys are computed in `per90_profile`.
RECIPE = {
    "pace":        [("top_speed", 0.45), ("sprints", 0.25), ("dribbles", 0.15), ("youth", 0.15)],
    "finishing":   [("goals_p90", 0.35), ("xg_p90", 0.25), ("finish_over_xg", 0.25), ("xgot_over_xg", 0.15)],
    # Long shots: shots from poor positions (low xG per shot) and how well they're struck;
    # plain shot volume made box strikers (Haaland, Kane) the best long-range shooters.
    "longShots":   [("long_shots", 0.55), ("xgot_over_xg", 0.30), ("shots_p90", 0.15)],
    "passing":     [("passes_p90", 0.40), ("pass_acc", 0.35), ("long_balls", 0.25)],
    "vision":      [("chances_p90", 0.35), ("xa_p90", 0.30), ("big_chances", 0.15), ("line_breaking", 0.20)],
    "crossing":    [("xa_p90", 0.45), ("chances_p90", 0.40), ("long_balls", 0.15)],
    "dribbling":   [("dribbles", 0.85), ("chances_p90", 0.15)],
    "tackling":    [("tackles", 0.55), ("poss_won_final3", 0.20), ("recoveries", 0.25)],
    "positioning": [("interceptions", 0.35), ("blocks", 0.15), ("clearances", 0.20), ("def_actions", 0.30)],
    "aerial":      [("height", 0.55), ("aerials", 0.30), ("clearances", 0.15)],
    "strength":    [("height", 0.50), ("aerials", 0.20), ("age_prime", 0.30)],
    # Stamina: distance covered (Premier League only), how much he plays, how much ground he
    # covers to win the ball back, and age (peaks around 25, falls after 30).
    "stamina":     [("distance", 0.45), ("minutes_share", 0.30), ("recoveries", 0.10), ("age_stamina", 0.15)],
    "goalkeeping": [("save_pct", 0.35), ("goals_prevented", 0.40), ("rating", 0.25)],
}


# Profile keys about the body (compared across every position, trusted whatever the minutes).
BODY_KEYS = ("height", "youth", "age_prime", "age_stamina")

# Possession adjustment. Defensive counts are scaled to a 50% opponent share of the ball,
# passing volume to a 50% own share; creation counts only half way (good teams also create
# more because their players are better). Shares are estimated from team pass volume.
DEFENSIVE_KEYS = ("tackles", "interceptions", "clearances", "blocks", "recoveries", "def_actions", "poss_won_final3")
PASSING_KEYS = ("passes_p90", "long_balls")
CREATION_KEYS = ("chances_p90", "xa_p90", "big_chances", "line_breaking")
POSSESSION_RANGE = (0.36, 0.66)


def possession_share(team_passes: float, league_mean: float) -> float:
    """A team's share of the ball from its pass volume per 90 and its league's average team."""
    share = team_passes / (team_passes + league_mean) if team_passes > 0 else 0.5
    return min(POSSESSION_RANGE[1], max(POSSESSION_RANGE[0], share))


def possession_adjust(profile: dict, share: float) -> None:
    """Scale a profile's counts in place to what they'd be with an even share of the ball."""
    for k in DEFENSIVE_KEYS:
        if profile.get(k) is not None:
            profile[k] = profile[k] * 0.5 / (1 - share)
    for k in PASSING_KEYS:
        if profile.get(k) is not None:
            profile[k] = profile[k] * 0.5 / share
    for k in CREATION_KEYS:
        if profile.get(k) is not None:
            profile[k] = profile[k] * math.sqrt(0.5 / share)


def stable_noise(key: str, salt: str, span: float) -> float:
    """Deterministic pseudo-random number in [-span, span] from a string (same input, same output)."""
    h = hashlib.sha256(f"{salt}:{key}".encode()).digest()
    return (int.from_bytes(h[:4], "big") / 0xFFFFFFFF * 2 - 1) * span


def clamp(x: float, lo: float = 1, hi: float = 99) -> float:
    return max(lo, min(hi, x))


# ------------------------------------------------------------------ level

def value_level(value_eur: float, age: int, league_id: str) -> float:
    """Market value -> overall level.

    log-linear: every doubling of value adds about 3.3 points.
    EUR 1m -> 63, 10m -> 74, 50m -> 81.5, 100m -> 85, 200m -> 88.
    Young players' values include future growth, so they are marked down;
    older players' values are depressed by resale, so they are marked up.
    """
    v = max(value_eur, 100_000) / LEAGUE_VALUE_DEFLATOR.get(league_id, 1.0)
    level = 63 + 11 * math.log10(v / 1_000_000)
    age_adj = {16: -9, 17: -8, 18: -7, 19: -5.5, 20: -4, 21: -3, 22: -2, 23: -1}.get(age, 0)
    if age >= 29:
        age_adj = min(2 * (age - 28), 9)
    return level + age_adj + LEAGUE_VALUE_BONUS.get(league_id, 0.0)


def perf_level(rating: float | None, minutes: float, league_id: str) -> float | None:
    """FotMob average rating -> overall level, before the league bonus.

    S-shaped so that very high ratings (often small samples or set-piece takers) cannot run away:
    72 + 22 * tanh(rating - 6.75):  6.0 -> 58, 6.3 -> 63, 6.75 -> 72, 7.3 -> 83, 7.8 -> 89, 8.3 -> 92.
    """
    if rating is None or minutes <= 0:
        return None
    return 72 + 22 * math.tanh(rating - 6.75) + LEAGUE_PERF_BONUS.get(league_id, 0)


def blend_level(v_level: float, p_level: float | None, minutes: float) -> float:
    """Trust performance more with more minutes: 0 at 0 min, ~0.45 at 2,700 min (a full season)."""
    if p_level is None:
        return v_level
    w = 0.6 * minutes / (minutes + 900)
    return (1 - w) * v_level + w * p_level


def stretch_level(level: float) -> float:
    """Spread the top of the scale so elite players and elite teams stand out.

    Below 73 (the median player) nothing changes. Above it, every point counts 1.36 points,
    so 78 -> 79.8, 84 -> 88.0. Above 88 the stretch is halved again so the very best land
    around 90-94 instead of running past 95. This widens the gap between title contenders
    and mid-table sides without moving the middle of the league.
    """
    if level <= 73:
        return level
    s = level + 0.36 * (level - 73)
    if s > 88:
        s = 88 + (s - 88) * 0.5
    return min(s, 94.0)


# ------------------------------------------------------------------ shape

class Percentiles:
    """Percentile lookup per (position group, stat key) over every player in the five leagues."""

    def __init__(self) -> None:
        self._values: dict[tuple[str, str], list[float]] = {}

    def add(self, group: str, key: str, value: float | None) -> None:
        if value is None or (isinstance(value, float) and math.isnan(value)):
            return
        self._values.setdefault((group, key), []).append(value)

    def freeze(self) -> None:
        for k in self._values:
            self._values[k].sort()

    def pct(self, group: str, key: str, value: float | None) -> float | None:
        vals = self._values.get((group, key))
        if value is None or not vals or len(vals) < 15:
            return None
        lo = bisect_left(vals, value)
        hi = bisect_left(vals, value + 1e-12)
        return ((lo + hi) / 2) / len(vals)


def per90_profile(stats_by_season: list[tuple[dict, float]], height: float | None, age: int,
                  traits: dict) -> tuple[dict[str, float | None], float, float | None]:
    """Combine one or two seasons of stat rows into one profile of raw per-90 values.

    stats_by_season: list of (stat_rows, season_weight); stat_rows maps stat name -> row dict
    (value, sub, minutes, matches). Returns (profile, total minutes, weighted FotMob rating).
    """
    acc: dict[str, list[tuple[float, float]]] = {}
    total_minutes = 0.0
    rating_acc: list[tuple[float, float]] = []

    def put(key: str, val: float | None, weight: float) -> None:
        if val is not None and weight > 0:
            acc.setdefault(key, []).append((val, weight))

    for rows, season_w in stats_by_season:
        mins = 0.0
        for row in rows.values():
            mins = max(mins, float(row.get("minutes") or 0))
        if mins <= 0:
            continue
        total_minutes += mins * season_w
        w = mins * season_w

        def v(name: str) -> float | None:
            r = rows.get(name)
            return None if r is None or r.get("value") is None else float(r["value"])

        def s(name: str) -> float | None:
            r = rows.get(name)
            return None if r is None or r.get("sub") is None else float(r["sub"])

        per90 = lambda total: None if total is None else total * 90.0 / mins
        # Penalties taken out of every shooting number: a penalty is 0.76 xG from 11 metres, so a
        # penalty taker would otherwise look like a close-range-only shooter and a better finisher
        # for the volume alone. FotMob gives penalty goals (the goals file's sub value); about 78%
        # of penalties are scored, so penalties taken ~ penalty goals / 0.78.
        pen_goals = s("goals") or 0.0
        pens = pen_goals / PEN_CONVERSION
        np_goals = None if v("goals") is None else max(0.0, v("goals") - pen_goals)
        xg_total = v("expected_goals")
        if xg_total is None and v("expected_goals_per_90") is not None:
            xg_total = v("expected_goals_per_90") * mins / 90.0
        np_xg = None if xg_total is None else max(0.0, xg_total - PEN_XG * pens)
        put("goals_p90", per90(np_goals), w)
        put("xg_p90", per90(np_xg), w)
        if np_xg is not None and np_goals is not None and np_xg > 0.5:
            put("finish_over_xg", (np_goals - np_xg) / max(np_xg, 1.0), w)
        xgot = v("expected_goalsontarget")
        if xgot is not None and xg_total and xg_total > 0.5:
            put("xgot_over_xg", (xgot - xg_total) / max(xg_total, 1.0), w)
        shots90 = v("total_scoring_att")
        put("shots_p90", None if shots90 is None else max(0.0, shots90 - pens * 90.0 / mins), w)
        put("passes_p90", v("accurate_pass"), w)
        put("pass_acc", s("accurate_pass"), w)
        put("long_balls", v("accurate_long_balls"), w)
        put("line_breaking", v("lbp_total"), w)
        put("chances_p90", per90(v("total_att_assist")), w)
        put("big_chances", per90(v("big_chance_created")), w)
        put("xa_p90", v("expected_assists_per_90"), w)
        put("dribbles", v("won_contest"), w)
        put("tackles", v("total_tackle"), w)
        put("interceptions", v("interception"), w)
        put("clearances", v("effective_clearance"), w)
        put("blocks", v("outfielder_block"), w)
        put("recoveries", v("ball_recovery"), w)
        put("poss_won_final3", v("poss_won_att_3rd"), w)
        put("def_actions", v("defensive_contributions"), w)
        put("top_speed", v("phys_ts"), w)
        put("sprints", v("phys_sprints_per_90"), w)
        put("distance", v("phys_tdc_per_90"), w)
        put("save_pct", v("_save_percentage"), w)
        gp = v("_goals_prevented")
        put("goals_prevented", None if gp is None else gp * 90.0 / mins, w)
        if v("rating") is not None:
            rating_acc.append((v("rating"), w))
        put("minutes_share", min(1.0, mins / 3000.0), season_w)

    profile: dict[str, float | None] = {}
    for key, items in acc.items():
        tw = sum(w for _, w in items)
        profile[key] = sum(val * w for val, w in items) / tw if tw > 0 else None
    profile["height"] = float(height) if height else None
    profile["youth"] = float(-abs(age - 21))  # peaks around 21: used for pace/dribbling/stamina hints
    profile["age_prime"] = float(-abs(age - 28))
    profile["age_stamina"] = float(-abs(age - 25) - max(0, age - 30))
    # Shots from poor positions: volume of shots weighted by how far below 0.12 xG per shot they are.
    shots, xg90 = profile.get("shots_p90"), profile.get("xg_p90")
    if shots and xg90 is not None and shots > 0:
        profile["long_shots"] = shots * max(0.0, 1 - (xg90 / shots) / 0.12)
    profile["aerials"] = traits.get("aerials_won") if traits else None
    rating = None
    if rating_acc:
        tw = sum(w for _, w in rating_acc)
        rating = sum(r * w for r, w in rating_acc) / tw
    profile["rating"] = rating
    return profile, total_minutes, rating


TRAIT_PERCENTILE_KEYS = {"aerials"}  # already 0..1 percentiles from FotMob


def attribute_percentiles(group: str, profile: dict, pcts: Percentiles, minutes: float) -> dict[str, float]:
    """Percentile 0..1 for each attribute, shrunk towards 0.5 for low minutes."""
    shrink = minutes / (minutes + 900.0)
    out: dict[str, float] = {}
    for attr, recipe in RECIPE.items():
        num = 0.0
        den = 0.0
        for key, w in recipe:
            if key in TRAIT_PERCENTILE_KEYS:
                p = profile.get(key)
            elif key in BODY_KEYS:
                p = pcts.pct("ALL", key, profile.get(key))
            else:
                p = pcts.pct(group, key, profile.get(key))
            if p is None:
                continue
            num += p * w
            den += w
        raw = num / den if den > 0 else 0.5
        # Body-based recipes (height, age) are trusted regardless of minutes.
        body_only = all(k in BODY_KEYS or k == "aerials" for k, _ in recipe)
        s = 1.0 if body_only else shrink
        out[attr] = 0.5 + (raw - 0.5) * s
    return out


def estimated_speed(position: str, age: int, height: float | None, dribbles: float | None) -> float:
    """Top speed (km/h) a player of this position, age, height and dribbling usually reaches."""
    if position == "GK":
        return GK_SPEED
    m = SPEED_MODEL
    a = age - 27
    group = SPEED_GROUP.get(position, "CM")
    age_part = m["age"] * a + m["age2"] * a * a + m["over30"] * max(0, age - 30)
    rest = (m["const"] + m["height"] * ((height or 182) - 182) + m["dribbles"] * (dribbles or 0)
            + m["pos"].get(group, 0))
    # A regression estimate bunches everyone near his position's average (within a position it
    # varies 0.3 km/h, real players 1.2). The height and dribbling part is widened 2x around the
    # position's average, which keeps the order for under 2% more error; the age part is kept
    # as fitted (widening it sent a 41-year-old to 27 km/h).
    return age_part + SPEED_POS_MEAN[group] + ESTIMATE_STRETCH * (rest - SPEED_POS_MEAN[group])


def pace_rating(position: str, age: int, profile: dict, minutes: float) -> float:
    """Pace on one scale for every position: measured top speed where there is one, blended with
    the estimate by minutes; the estimate alone elsewhere."""
    guess = estimated_speed(position, age, profile.get("height"), profile.get("dribbles"))
    measured = profile.get("top_speed")
    if measured and (position == "GK" or measured >= 28):
        w = minutes / (minutes + SPEED_TRUST)
        guess = w * measured + (1 - w) * guess
    elif profile.get("listed_speed"):
        w = profile["listed_speed_trust"]
        guess = w * profile["listed_speed"] + (1 - w) * guess
    return PACE_BASE + (guess - PACE_AT_KMH) * PACE_PER_KMH


def overall_at(attrs: dict[str, float], position: str) -> float:
    w = WEIGHTS[position]
    return sum(attrs[k] * wt for k, wt in w.items()) / sum(w.values())


def raw_attributes(level: float, position: str, percentiles: dict[str, float], key: str,
                   pace: float | None = None) -> dict[str, float]:
    """Before the shift: skills sit around the level, physical attributes around a weak anchor."""
    group = GROUP[position]
    raw = {}
    for a in ATTRS:
        jitter = stable_noise(key, a, 2.5)  # small per-player variety so ties don't look copied
        anchor = level
        if a in PHYSICAL_ANCHOR:
            k = PHYSICAL_ANCHOR[a]
            anchor = k * level + (1 - k) * REF_LEVEL
        raw[a] = anchor + BASELINE[group][a] + POSITION_BASELINE.get(position, {}).get(a, 0) + SPREAD * (percentiles.get(a, 0.5) - 0.5) * 2 + jitter
    if pace is not None:
        raw["pace"] = pace + stable_noise(key, "pace", 1.0)
    return raw


def build_attributes(level: float, position: str, percentiles: dict[str, float], key: str,
                     pace: float | None = None) -> dict[str, int]:
    """Skills around the level, physical attributes on their own scale; then shift the skills so
    overall(position) == level."""
    group = GROUP[position]
    raw = raw_attributes(level, position, percentiles, key, pace)
    # Shift the skills the position uses (not the physical attributes, which are measured or
    # estimated on their own scale) by the same amount so the overall lands on the level.
    # The shift is capped (MAX_SHIFT): a slow elite striker ends a point or so below his level
    # rather than having every skill pushed to 99.
    skills = [a for a in WEIGHTS[position] if a not in PHYSICAL_ANCHOR and a != "pace"]
    moved = 0.0
    for _ in range(4):
        diff = level - overall_at({a: clamp(raw[a]) for a in ATTRS}, position)
        share = sum(WEIGHTS[position][a] for a in skills if raw[a] < 99) or 1
        step = max(-MAX_SHIFT_DOWN - moved, min(MAX_SHIFT - moved, diff / share))
        moved += step
        for a in skills:
            raw[a] += step
    out = {a: int(round(clamp(raw[a]))) for a in ATTRS}
    if group != "GK":
        out["goalkeeping"] = int(clamp(round(8 + stable_noise(key, "gk", 4)), 1, 20))
    return out


# ------------------------------------------------------------------ potential & personality

GROWTH_BY_AGE = {16: 16, 17: 15, 18: 13, 19: 11, 20: 9, 21: 7, 22: 5, 23: 3.5, 24: 2.5, 25: 1.5, 26: 0.5}


def potential(overall: float, age: int, v_level: float, key: str) -> int:
    """Ceiling: current overall + typical growth left at this age + the market's view of upside."""
    growth = GROWTH_BY_AGE.get(age, 0 if age > 26 else 16)
    market_upside = max(0.0, v_level - overall) * (0.6 if age <= 23 else 0.2)
    pot = overall + growth + market_upside + stable_noise(key, "pot", 2.0 if age <= 23 else 0.5)
    return int(round(clamp(max(pot, overall), 1, 96)))


def personality(key: str, years_at_club: float, academy: bool, captain: bool, apps_for_club: int,
                age: int, overall: float, club_level: float) -> dict[str, int]:
    loyalty = 7 + min(years_at_club, 8) * 0.9 + (5 if academy else 0) + (3 if captain else 0)
    loyalty += 2 if apps_for_club >= 200 else 0
    loyalty += stable_noise(key, "loy", 2.5)
    ambition = 10 + (overall - club_level) / 2.5 + (2 if age <= 25 else 0) - (3 if age >= 32 else 0)
    ambition += stable_noise(key, "amb", 3)
    # Players who reached a high level tend to have good habits; everyone else is spread widely.
    professionalism = 10 + stable_noise(key, "pro", 6) + (1.5 if age >= 30 else 0) + max(0.0, overall - 70) / 5
    return {
        "loyalty": int(round(clamp(loyalty, 1, 20))),
        "ambition": int(round(clamp(ambition, 1, 20))),
        "professionalism": int(round(clamp(professionalism, 1, 20))),
    }


# ------------------------------------------------------------------ money

# Weekly wage of a 72-rated regular at a reputation-60 club, per league (euros).
# Fitted (grid search, log error) against 19 reported club wage bills, 9 reported star wages and
# the per-league targets for a 72-rated regular; see the Phase 1 report.
WAGE_AT_72 = {"eng1": 36_000, "esp1": 25_000, "ger1": 25_000, "ita1": 21_000, "fra1": 16_000,
              "eng2": 18_000, "esp2": 7_000, "ger2": 9_000, "ita2": 7_000, "fra2": 6_000}
ELITE_WAGE_AT_72 = 80_000          # what the very richest clubs pay a 72, whatever the league
ELITE_FROM, ELITE_FULL = 70, 88    # reputation where the elite pay scale starts / fully applies
WAGE_FLOOR = {"eng1": 15_000, "esp1": 8_000, "ger1": 9_000, "ita1": 7_000, "fra1": 7_000,
              "eng2": 3_000, "esp2": 1_500, "ger2": 2_000, "ita2": 1_500, "fra2": 1_500}
WAGE_CAP = 650_000


def level_value(overall: float) -> float:
    """Inverse of value_level (ignoring age and league): the value a player of this overall 'should' have."""
    return 1_000_000 * 10 ** ((overall - 63) / 11)


def weekly_wage(value: float, age: int, league_id: str, club_reputation: float, overall: float,
                is_gk: bool = False, key: str = "") -> int:
    """Estimated weekly wage in euros. Real wages are not public, so this is a model.

    base   = league wage of a 72, blended towards the elite wage as reputation goes from 70 to 88
             (geometric blend: rich clubs pay similar money whichever league they're in; PSG and
             Real Madrid pay like the Premier League's big clubs, Le Havre pays like Ligue 1)
    wage   = base
           x overall curve  (e^(0.05 x points below 72) or e^(0.07 x points above): -5%/+7.3% per point)
           x club factor    (1 + 2% per reputation point above 60, -0.4% per point below)
           x age factor     (x0.55 at 20 or younger, x0.8 at 21-22, +5% per year over 29)
           x 0.55 for goalkeepers
           x a deterministic +-10% personal factor
    then a league minimum and a EUR 650k cap, rounded to EUR 500.
    `value` is kept in the signature for later refinement; the curve uses overall instead because
    market value collapses for older stars while their wages don't.
    """
    e = min(1.0, max(0.0, (club_reputation - ELITE_FROM) / (ELITE_FULL - ELITE_FROM)))
    base = math.exp((1 - e) * math.log(WAGE_AT_72.get(league_id, 20_000)) + e * math.log(ELITE_WAGE_AT_72))
    d = overall - 72
    curve = math.exp(0.05 * d) if d < 0 else math.exp(0.07 * d)
    club = 1 + max(0.0, club_reputation - 60) * 0.02 - max(0.0, 60 - club_reputation) * 0.004
    age_f = 0.55 if age <= 20 else (0.8 if age <= 22 else 1.0)
    age_f *= 1 + 0.05 * max(0, age - 29)
    w = base * curve * club * age_f * (0.55 if is_gk else 1.0)
    w *= math.exp(stable_noise(key, "wage", 0.1)) if key else 1.0
    w = max(w, WAGE_FLOOR.get(league_id, 7_000))
    w = min(w, WAGE_CAP)
    return int(round(w / 500) * 500)


def club_reputation(squad_value: float, league_id: str) -> int:
    """Squad value -> reputation 1..100. EUR 100m -> 60, 300m -> ~73, 1.2bn -> ~90.

    Premier League squad values are deflated first (same 1.25 as player values), otherwise
    mid-table English clubs would look as big as Bayern.
    """
    v = max(squad_value, 5e6) / LEAGUE_VALUE_DEFLATOR.get(league_id, 1.0)
    rep = 60 + 28 * math.log10(v / 1e8)
    return int(round(clamp(rep, 20, 99)))
