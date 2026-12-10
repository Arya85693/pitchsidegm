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
3. COMBINE. attribute = level + position baseline + spread * (percentile - 0.5),
   then all attributes are shifted together so that the overall rating, computed with
   the same weights the game uses (src/engine/position-weights.json), equals the level.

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
    "ST":  {"crossing": -10, "passing": -4, "aerial": 6, "strength": 6},
}
# How far the stats can move an attribute away from its baseline (in rating points, full range).
SPREAD = 22

# Per-attribute recipe: list of (stat key, weight). Stat keys are computed in `per90_profile`.
RECIPE = {
    "pace":        [("top_speed", 0.45), ("sprints", 0.25), ("dribbles", 0.15), ("youth", 0.15)],
    "finishing":   [("goals_p90", 0.35), ("xg_p90", 0.25), ("finish_over_xg", 0.25), ("xgot_over_xg", 0.15)],
    "longShots":   [("shots_p90", 0.45), ("xgot_over_xg", 0.25), ("goals_p90", 0.30)],
    "passing":     [("passes_p90", 0.40), ("pass_acc", 0.35), ("long_balls", 0.25)],
    "vision":      [("chances_p90", 0.35), ("xa_p90", 0.30), ("big_chances", 0.15), ("line_breaking", 0.20)],
    "crossing":    [("xa_p90", 0.45), ("chances_p90", 0.40), ("long_balls", 0.15)],
    "dribbling":   [("dribbles", 0.75), ("chances_p90", 0.10), ("youth", 0.15)],
    "tackling":    [("tackles", 0.55), ("poss_won_final3", 0.20), ("recoveries", 0.25)],
    "positioning": [("interceptions", 0.35), ("blocks", 0.15), ("clearances", 0.20), ("def_actions", 0.30)],
    "aerial":      [("height", 0.55), ("aerials", 0.30), ("clearances", 0.15)],
    "strength":    [("height", 0.50), ("aerials", 0.20), ("age_prime", 0.30)],
    "stamina":     [("distance", 0.55), ("minutes_share", 0.30), ("youth", 0.15)],
    "goalkeeping": [("save_pct", 0.35), ("goals_prevented", 0.40), ("rating", 0.25)],
}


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
        goals = per90(v("goals"))
        xg = v("expected_goals_per_90")
        if xg is None and v("expected_goals") is not None:
            xg = per90(v("expected_goals"))
        put("goals_p90", goals, w)
        put("xg_p90", xg, w)
        xg_total = v("expected_goals")
        if xg_total is not None and v("goals") is not None and xg_total > 0.5:
            put("finish_over_xg", (v("goals") - xg_total) / max(xg_total, 1.0), w)
        xgot = v("expected_goalsontarget")
        if xgot is not None and xg_total and xg_total > 0.5:
            put("xgot_over_xg", (xgot - xg_total) / max(xg_total, 1.0), w)
        put("shots_p90", v("total_scoring_att"), w)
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
            elif key in ("height", "youth", "age_prime"):
                p = pcts.pct("ALL", key, profile.get(key))
            else:
                p = pcts.pct(group, key, profile.get(key))
            if p is None:
                continue
            num += p * w
            den += w
        raw = num / den if den > 0 else 0.5
        # Body-based recipes (height, age) are trusted regardless of minutes.
        body_only = all(k in ("height", "youth", "age_prime", "aerials") for k, _ in recipe)
        s = 1.0 if body_only else shrink
        out[attr] = 0.5 + (raw - 0.5) * s
    return out


def overall_at(attrs: dict[str, float], position: str) -> float:
    w = WEIGHTS[position]
    return sum(attrs[k] * wt for k, wt in w.items()) / sum(w.values())


def build_attributes(level: float, position: str, percentiles: dict[str, float], key: str) -> dict[str, int]:
    """Level + baseline + shape, then shift so overall(position) == level."""
    group = GROUP[position]
    raw = {}
    for a in ATTRS:
        jitter = stable_noise(key, a, 2.5)  # small per-player variety so ties don't look copied
        raw[a] = level + BASELINE[group][a] + POSITION_BASELINE.get(position, {}).get(a, 0) + SPREAD * (percentiles.get(a, 0.5) - 0.5) * 2 + jitter
    # Shift every attribute (except goalkeeping for outfielders, and outfield skills for keepers)
    # by the same amount so that the overall lands on the level.
    for _ in range(3):
        diff = level - overall_at({a: clamp(raw[a]) for a in ATTRS}, position)
        for a in WEIGHTS[position]:
            raw[a] += diff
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
