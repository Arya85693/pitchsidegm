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
                     "eng2": -6.5, "esp2": -9.5, "ger2": -9.5, "ita2": -9.5, "fra2": -9.5,
                     # The four other leagues: fitted so each league's clubs sit on the line from ClubElo
                     # to squad level that the ten leagues follow, and their best players' spread
                     # (1st, 5th... 200th best) is FIFA 23's against Ligue 1's.
                     "ned1": -2.0, "por1": -4.0, "tur1": -2.0, "bel1": 0.0}
# Match ratings in the Eredivisie say less about quality (its dominant clubs' players rate high in
# lopsided games): they count this share of their usual weight (same fit).
# The guest clubs (rest of Europe) the same: their leagues' dominant clubs win most games easily.
LEAGUE_PERF_TRUST = {"ned1": 0.45, "eur": 0.45,
                     # The seven leagues that were guests until added: same weight as the guests had.
                     "sco1": 0.45, "aut1": 0.45, "sui1": 0.45, "gre1": 0.45, "nor1": 0.45, "cze1": 0.45, "den1": 0.45}
PERF_AMPLITUDE = 15.0
# Share of the team's rating lift taken out of each player's FotMob rating (see build_world).
TEAM_RATING_SHARE = 0.30     # half of the 0.06-per-0.1 effect measured on outfield players
TEAM_RATING_SHARE_GK = 0.20  # half of the 0.04-per-0.1 effect measured on keepers
# Not taken out for defenders: behind a dominant side they face fewer duels, so FotMob already
# scores them lower, and taking the team out again counted it twice. Against the EA FC 27 ratings,
# elite centre-backs (EA 85+) ran 1.3 points below elite forwards; with the spread below, half of
# that gap is gone at no cost to the overall fit.
TEAM_RATING_SHARE_DEFENDER = 0.0
# FotMob spreads ratings more for forwards than for defenders: among top-flight regulars the
# standard deviation is 0.32 for strikers, 0.27 for wingers, 0.25 for midfielders, 0.22 for
# full-backs and 0.20 for centre-backs, so the top tenth of centre-backs sit only 0.27 above a
# typical one (strikers 0.38). Each position's ratings are moved half way to the common spread
# (power 0.5, fitted against the EA FC 27 ratings and the 2026 Ballon d'Or); all the way also
# shrank strikers' real gaps.
RATING_SPREAD_POWER = 0.5


def team_rating_share(position: str) -> float:
    if position == "GK":
        return TEAM_RATING_SHARE_GK
    if PERF_TRUST_GROUP.get(position) in ("CB", "FB"):
        return TEAM_RATING_SHARE_DEFENDER
    return TEAM_RATING_SHARE


def rating_spreads(by_position: dict[str, list[float]]) -> dict[str, float]:
    """Stretch for each position's ratings around its own average, from top-flight regulars'
    ratings by position. Keepers keep their own scale."""
    groups: dict[str, list[float]] = {}
    for pos, v in by_position.items():
        if len(v) < 15:
            continue
        mean = sum(v) / len(v)
        groups.setdefault(PERF_TRUST_GROUP.get(pos, "MID"), []).extend(r - mean for r in v)
    groups.pop("GK", None)
    allv = [d for v in groups.values() for d in v]
    if not allv:
        return {}
    sd = lambda v: (sum(d * d for d in v) / len(v)) ** 0.5
    sd_all = sd(allv)
    return {g: (sd_all / sd(v)) ** RATING_SPREAD_POWER for g, v in groups.items()}
# Market-value inflation by league, divided out first, so a rating means the same in every
# league. Measured first on 1,005 top-flight outfield players (at the same FotMob rating, age and
# position, values run x2.97 in the Premier League against LaLiga), then fitted together with
# the age and keeper terms against the EA FC 27 launch ratings across all ten leagues. Only
# league-wide settings are fitted; no player is copied. The price gap stays in the game's market
# values (src/engine/value.ts leaguePrice), just not in the ratings.
LEAGUE_VALUE_DEFLATOR = {"eng1": 2.03, "esp1": 0.95, "ger1": 1.22, "ita1": 1.25, "fra1": 1.19,
                         "eng2": 1.25, "esp2": 1.0, "ger2": 1.0, "ita2": 1.0, "fra2": 1.0,
                         "tur1": 1.3}  # Süper Lig values run high for the quality (same fit as the bonus)
# Market value -> level, by age: young players' values include future growth (marked down),
# older players' values are depressed by resale and contract length (marked up). Fitted with the
# league and keeper terms against the EA FC 27 launch ratings (season-start set, 2,737 players).
AGE_VALUE_ADJ = {a: float({16: -10.2, 17: -9.2, 18: -8.2, 19: -6.7, 20: -5.2, 21: -4.2, 22: -3.75,
                           23: -2.75, 24: -1.75, 25: -0.65, 26: 1.0, 27: 1.0, 28: 1.0, 29: 3.35,
                           30: 5.35, 31: 6.6, 32: 8.6}.get(a, 9.05)) for a in range(16, 39)}
# Keepers' market values run low for their quality.
GK_VALUE_BONUS = 1.2
# Keepers peak and decline about three years after outfield players (aging research).
GK_AGE_OFFSET = 3
# A starting keeper's price is not a bet on growth the way a young outfield player's is: his youth
# markdown is at most this (Joan García at 25 lost 3.75 points, read as a 22-year-old). Only for a
# regular: about a season and a half of minutes (European ones count double). For young backups the
# markdown stays; lifting them too put them above where EA FC 27 has them.
GK_MIN_AGE_ADJ = -1.0
GK_REGULAR_MINUTES = 4000
# Second-tier market values are depressed relative to ability (less visibility, fewer buyers),
# so second-tier players get points added to their value level. Top tiers: 0.
LEAGUE_VALUE_BONUS = {"eng2": 2.1, "esp2": 4.9, "ger2": 4.5, "ita2": 4.0, "fra2": 3.0}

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
SPEED_LEAGUE = {"Bundesliga": "ger1", "LaLiga": "esp1", "Ligue 1": "fra1", "Serie A": "ita1",
                "Premier League": "eng1", "Championship": "eng2", "LaLiga 2": "esp2",
                "2. Bundesliga": "ger2", "Serie B": "ita2", "Ligue 2": "fra2"}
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


# Cup and international figures come from a handful of games, so they sit below a full league
# season's maximum: across the players measured both ways, UEFA and World Cup maxima averaged about
# 0.8 km/h lower. Very short spells are left out.
INTERNATIONAL_GAP = 0.8
INTERNATIONAL_MIN_MINUTES = 180
INTERNATIONAL_MIN_KM = 15.0


def speed_tier(period: str) -> tuple[int, float] | None:
    """(tier, km/h to add) for a list's period label, or None to skip the row."""
    import re
    if "full season" in period or period == "2025/26" or (period.startswith("2025/26")
                                                          and "bundesliga.com" in period):
        return 0, 0.0
    if "MD13" in period or "ligue1.com" in period or "season to date" in period:
        return 1, PART_SEASON_GAP
    if any(k in period for k in ("UCL", "UEFA", "EURO", "FIFA World Cup")):
        mins = re.search(r"apps/(\d+) min", period)
        km = re.search(r"([\d.]+) km total", period)
        if (mins and int(mins.group(1)) < INTERNATIONAL_MIN_MINUTES) or (
                km and float(km.group(1)) < INTERNATIONAL_MIN_KM):
            return None
        return 2, INTERNATIONAL_GAP
    return 2, 0.0


def load_top_speeds(path: Path = SPEED_FILE) -> dict[tuple[str, str], tuple[float, float]]:
    """(name key, league id) -> (km/h, trust). League tracking for a full season is trusted most;
    a part season next; press lists, cup and international figures least."""
    import csv
    if not path.exists():
        return {}
    found: dict[tuple[str, str], dict[int, list[float]]] = {}
    for r in csv.DictReader(path.open(encoding="utf-8")):
        if r["league"] not in SPEED_LEAGUE:
            continue  # outside the game's ten leagues
        tier = speed_tier(r["period"])
        if tier is None:
            continue
        key = (speed_name(r["name"]), SPEED_LEAGUE[r["league"]])
        found.setdefault(key, {}).setdefault(tier[0], []).append(float(r["kmh"]) + tier[1])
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
    # Aerial: real headers won count for more than height, so players who win more than their
    # size suggests (Neves) rise; height leads only for players without duel data.
    "aerial":      [("height", 0.35), ("aerials", 0.50), ("clearances", 0.15)],
    "strength":    [("height", 0.50), ("aerials", 0.20), ("age_prime", 0.30)],
    # Stamina: distance covered (Premier League only), how much he plays, how much ground he
    # covers to win the ball back, and age (peaks around 25, falls after 30).
    "stamina":     [("distance", 0.45), ("minutes_share", 0.30), ("recoveries", 0.10), ("age_stamina", 0.15)],
    "goalkeeping": [("save_pct", 0.35), ("goals_prevented", 0.40), ("rating", 0.25)],
}


# Profile keys about the body (compared across every position, trusted whatever the minutes).
BODY_KEYS = ("height", "youth", "age_prime", "age_stamina", "quick_age")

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

# The market's mark-up on young players is a bet on growth, and nobody grows past the top of the
# scale: a teenager already performing near it has little room left, so less of his value can be
# growth premium. The youth discount is scaled by min(1, room / typical growth at that age), where
# room is YOUTH_CEILING minus his performance level.
YOUTH_CEILING = 90.0  # the level that stretches to the top of the scale (about 93-94)


def youth_discount_share(age: int, p_level: float | None) -> float:
    if p_level is None or age > 25:
        return 1.0
    growth = GROWTH_BY_AGE.get(age, 16 if age < 16 else 0)
    if growth <= 0:
        return 1.0
    return max(0.0, min(1.0, (YOUTH_CEILING - p_level) / growth))


def value_level(value_eur: float, age: int, league_id: str, position: str = "",
                p_level: float | None = None, minutes: float = 0) -> float:
    """Market value -> overall level.

    log-linear: every doubling of value adds about 3.3 points.
    EUR 1m -> 63, 10m -> 74, 50m -> 81.5, 100m -> 85, 200m -> 88.
    Young players' values include future growth, so they are marked down;
    older players' values are depressed by resale, so they are marked up.
    """
    v = max(value_eur, 100_000) / LEAGUE_VALUE_DEFLATOR.get(league_id, 1.0)
    level = 63 + 11 * math.log10(v / 1_000_000)
    # Keepers age about three years later, so the market's discount for an old keeper is
    # smaller: read the table three years younger (Oblak at 33 is priced like a 30-year-old).
    if position == "GK":
        age -= GK_AGE_OFFSET
    age_adj = AGE_VALUE_ADJ[min(max(age, 16), 38)]
    if age_adj < 0:
        age_adj *= youth_discount_share(age, p_level)
    if position == "GK" and minutes >= GK_REGULAR_MINUTES:
        age_adj = max(age_adj, GK_MIN_AGE_ADJ)
    gk = GK_VALUE_BONUS if position == "GK" else 0.0
    return level + age_adj + gk + LEAGUE_VALUE_BONUS.get(league_id, 0.0)


def perf_level(rating: float | None, minutes: float, league_id: str) -> float | None:
    """FotMob average rating -> overall level, before the league bonus.

    S-shaped so that very high ratings (often small samples or set-piece takers) cannot run away:
    72 + 15 * tanh(rating - 6.75):  6.0 -> 62.5, 6.3 -> 65.7, 6.75 -> 72, 7.3 -> 79.5, 7.8 -> 83.6,
    8.3 -> 85.7. The slope was fitted against the EA FC 27 launch ratings: a steeper curve (22) let
    a run of high FotMob scores lift players above where every other signal put them.
    """
    if rating is None or minutes <= 0:
        return None
    return 72 + PERF_AMPLITUDE * math.tanh(rating - 6.75) + LEAGUE_PERF_BONUS.get(league_id, 0)


# How much FotMob's rating says about a player's quality, by position: its correlation with
# market value among 1,406 top-flight players with 900+ minutes was ST 0.55, W 0.51, AM 0.50,
# DM/CM 0.50, CB 0.40, FB 0.40, GK 0.15. The rating's weight is scaled by (corr / 0.55)^2, so a
# high-rated wing-back or centre-back moves less than a high-rated striker. Keepers count fully:
# the low correlation says their market values are a poor guide, not their ratings, and at 0.3 the
# price carried 85% of a keeper's level (Raya and Joan García, the two best performers, sat 7th
# and 13th behind keepers lifted by the old-age markup).
PERF_TRUST = {"ST": 1.0, "W": 0.86, "AM": 0.83, "MID": 0.83, "FB": 0.53, "CB": 0.53, "GK": 1.0}
PERF_TRUST_GROUP = {"GK": "GK", "CB": "CB", "RB": "FB", "LB": "FB", "RWB": "FB", "LWB": "FB",
                    "DM": "MID", "CM": "MID", "AM": "AM", "RM": "W", "LM": "W", "RW": "W", "LW": "W",
                    "ST": "ST"}


# European and World Cup match ratings, in level points against an average top-flight rating
# (fitted against the EA FC 27 ratings and checked against the 2026 Ballon d'Or), and how much a
# minute there counts against a league minute. FotMob ids: 42 Champions League, 73 Europa League,
# 10216 Conference League, 77 World Cup.
EUROPE_PERF_BONUS = {42: 5.0, 73: 1.0, 10216: -2.0, 77: 3.0}
EUROPE_MINUTE_WEIGHT = 2.0


def with_europe(p_level: float | None, minutes: float, europe: list[tuple[int, float, float]],
                bonus: dict[int, float] | None = None, weight: float | None = None
                ) -> tuple[float | None, float]:
    """League performance level combined with European and World Cup ratings.

    `europe` is (competition id, position-adjusted rating, season-weighted minutes). Each
    competition's rating becomes a level on the league scale plus its strength bonus; the levels
    are averaged by minutes, a European minute counting `weight` league minutes (big games against
    strong sides say more about a player than a routine league game). Returns (level, minutes).
    """
    bonus = EUROPE_PERF_BONUS if bonus is None else bonus
    weight = EUROPE_MINUTE_WEIGHT if weight is None else weight
    parts = [] if p_level is None else [(p_level, minutes)]
    for comp, rating, mins in europe:
        if mins > 0 and comp in bonus:
            parts.append((72 + PERF_AMPLITUDE * math.tanh(rating - 6.75) + bonus[comp], mins * weight))
    total = sum(m for _, m in parts)
    if not parts or total <= 0:
        return p_level, minutes
    return sum(lv * m for lv, m in parts) / total, total


def blend_level(v_level: float, p_level: float | None, minutes: float, position: str = "ST",
                age: int = 27, perf_league: str = "") -> float:
    """Trust performance more with more minutes (up to ~0.45 of the level over a full season for a
    striker) and less at positions where the rating says less about quality (PERF_TRUST).

    A young player's market value is mostly a bet on his future, so it says less about how good
    he is now: up to YOUNG_AGE, performance counts YOUNG_PERF_TRUST times as much (at most fully).
    """
    if p_level is None:
        return v_level
    trust = PERF_TRUST[PERF_TRUST_GROUP.get(position, "MID")]
    if age <= YOUNG_AGE:
        trust = min(1.0, trust * YOUNG_PERF_TRUST)
    trust *= LEAGUE_PERF_TRUST.get(perf_league, 1.0)
    w = 0.6 * minutes / (minutes + 900) * trust
    return (1 - w) * v_level + w * p_level


YOUNG_AGE = 23
YOUNG_PERF_TRUST = 2.0

STRETCH_FROM = 70.0
STRETCH = 0.43


def stretch_level(level: float) -> float:
    """Spread the top of the scale so elite players and elite teams stand out.

    Below 70 nothing changes. Above it, every point counts 1.43 points, so 75 -> 77.2,
    80 -> 84.3. Above 88 the stretch is halved again so the very best land around 90-94
    instead of running past 95. The slope was set so the number of players at each level
    matches the EA FC 27 launch ratings (91 at 85+, 413 at 80+, 800 at 77+ across the ten
    leagues); the order of players does not depend on it.
    """
    if level <= STRETCH_FROM:
        return level
    s = level + STRETCH * (level - STRETCH_FROM)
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


FULL_SEASON_MINUTES = 3000.0  # default when the league's length is not known


def per90_profile(stats_by_season: list[tuple[dict, float]], height: float | None, age: int,
                  traits: dict) -> tuple[dict[str, float | None], float, float | None]:
    """Combine one or two seasons of stat rows into one profile of raw per-90 values.

    stats_by_season: list of (stat_rows, season_weight) or (stat_rows, season_weight,
    european_minutes, league_season_minutes); stat_rows maps stat name -> row dict
    (value, sub, minutes, matches). Returns (profile, total minutes, weighted FotMob rating).

    The minutes share (a stamina input) counts European minutes too and is measured against the
    league's own season (34 or 38 rounds, 46 in the Championship): a club that rotates in the
    league to save players for the Champions League (PSG's regulars averaged 1,900 league
    minutes in 2025/26, Arsenal's 2,600) should not make them look unfit.
    """
    acc: dict[str, list[tuple[float, float]]] = {}
    total_minutes = 0.0
    rating_acc: list[tuple[float, float]] = []

    def put(key: str, val: float | None, weight: float) -> None:
        if val is not None and weight > 0:
            acc.setdefault(key, []).append((val, weight))

    for rows, season_w, *workload in stats_by_season:
        european, full_season = workload if workload else (0.0, FULL_SEASON_MINUTES)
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
        put("minutes_share", min(1.0, (mins + european) / full_season), season_w)

    profile: dict[str, float | None] = {}
    for key, items in acc.items():
        tw = sum(w for _, w in items)
        profile[key] = sum(val * w for val, w in items) / tw if tw > 0 else None
    profile["height"] = float(height) if height else None
    profile["youth"] = float(-abs(age - 21))  # peaks around 21: used for pace/dribbling/stamina hints
    profile["age_prime"] = float(-abs(age - 28))
    profile["age_stamina"] = float(-abs(age - 25) - max(0, age - 30))
    profile["quick_age"] = float(-max(0, age - 23))  # quickness fades from the mid-20s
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


# Pace is half top speed and half quickness (how sharp he is over the first yards and past a
# man), as football games split it into sprint speed and acceleration. There is no acceleration
# data, so quickness comes from take-ons won, sprints per 90 (Premier League only) and age.
# Take-ons and sprints are ranked against players of the same position (centre-backs rarely take
# anyone on, so ranking them against wingers would call every centre-back slow), and the result
# sits around that position's real average top speed (Premier League tracking).
QUICK_RECIPE = [("dribbles", 0.50), ("sprints", 0.25), ("quick_age", 0.25)]
POS_SPEED = {"CB": 33.12, "FB": 33.67, "CM": 32.49, "AM": 33.23, "W": 34.14, "ST": 33.77}  # km/h
QUICK_SD = 9.5    # one standard deviation of top-speed pace within a position (1.2 km/h)
PACE_BLEND_STRETCH = 1.1  # the halves agree only partly (r 0.43), so averaging narrows the spread


def quick_pool(position: str) -> str:
    return "OUT:" + SPEED_GROUP.get(position, "CM")


def quickness_raw(profile: dict, pcts: "Percentiles", minutes: float, position: str) -> float:
    """Weighted percentiles of the quickness stats; stats shrunk towards 0.5 for low minutes."""
    shrink = minutes / (minutes + 900.0)
    num = den = 0.0
    for key, w in QUICK_RECIPE:
        if key == "quick_age":
            p = pcts.pct("ALL", key, profile.get(key))
        else:
            p = pcts.pct(quick_pool(position), key, profile.get(key))
            if p is not None:
                p = 0.5 + (p - 0.5) * shrink
        if p is None:
            continue
        num += p * w
        den += w
    return num / den if den else 0.5


def quickness(profile: dict, pcts: "Percentiles", minutes: float, position: str) -> float:
    """0..1: where his quickness score ranks among top-flight players of his position (key
    "quick", filled by the build), so it spreads as evenly as a single stat."""
    raw = quickness_raw(profile, pcts, minutes, position)
    ranked = pcts.pct(quick_pool(position), "quick", raw)
    return raw if ranked is None else ranked


def blended_pace(position: str, speed_pace: float, quick: float) -> float:
    """Half top speed, half quickness; keepers keep top speed alone (it hardly matters)."""
    if position == "GK":
        return speed_pace
    from statistics import NormalDist
    mid = PACE_BASE + (POS_SPEED[SPEED_GROUP.get(position, "CM")] - PACE_AT_KMH) * PACE_PER_KMH
    quick_pace = mid + QUICK_SD * NormalDist().inv_cdf(min(0.98, max(0.02, quick)))
    blend = 0.5 * speed_pace + 0.5 * quick_pace
    return mid + PACE_BLEND_STRETCH * (blend - mid)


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
    # Skills start at the 99 ceiling at most: a shift down from above it changed nothing, so a keeper
    # whose stats put goalkeeping at 108 kept 99 and ended 5 points over his level (Joan García 91
    # on a level of 86).
    for a in skills:
        raw[a] = min(raw[a], 99.0)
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
    # Never below the overall the game shows: it rounds halves up (66.5 -> 67), Python to even.
    return int(clamp(max(round(pot), math.ceil(overall - 1e-9)), 1, 96))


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


# ------------------------------------------------------------------ longevity

# How many years later (+) or earlier (-) than usual a player's decline sets in. Published work
# puts the spread of individual peak ages at an SD of 3-4 years; part of that is measurement
# noise, so the trait's spread is 2 years.
LONGEVITY_SD = 2.0
# Share of big-5 regulars at 29 (1,500+ minutes) still regulars (900+ minutes) at each age,
# 2012/13-2025/26 (aging research, docs/Player Ratings Report.md). Beyond 37 it is extended
# at the same rate.
REGULAR_SURVIVAL = {29: 1.0, 31: 0.58, 33: 0.32, 35: 0.14, 37: 0.05, 39: 0.015, 41: 0.004, 43: 0.001}
# Positions age at different speeds: keepers last longest, then centre-backs; wingers and
# attacking midfielders fade first, full-backs next. Must match POSITION_AGE_OFFSET in
# src/engine/development.ts.
POSITION_AGE_OFFSET = {"GK": 3, "CB": 1, "LW": -1, "RW": -1, "LM": -1, "RM": -1, "AM": -1,
                       "LB": -0.5, "RB": -0.5, "LWB": -0.5, "RWB": -0.5}


def survival_share(age: float) -> float:
    ages = sorted(REGULAR_SURVIVAL)
    if age <= ages[0]:
        return 1.0
    for a, b in zip(ages, ages[1:]):
        if age <= b:
            sa, sb = math.log(REGULAR_SURVIVAL[a]), math.log(REGULAR_SURVIVAL[b])
            return math.exp(sa + (sb - sa) * (age - a) / (b - a))
    return REGULAR_SURVIVAL[ages[-1]]


def longevity(age: int, position: str, minutes: float, key: str) -> float:
    """The player's longevity trait in years, from the evidence there is.

    Nobody is set by hand. Still being a regular late in a career is the evidence: if only 14% of
    regulars at 29 are still regulars at 35, a 35-year-old regular is from the slow-ageing end of
    the spread. Treating survival as "longevity above a threshold", the expected trait of a
    survivor is SD * pdf(z) / share, where share = P(longevity > threshold). Everyone else (the
    young, and older players who no longer play much) draws from the usual spread. A small
    deterministic draw around the estimate keeps two veterans of the same age from being equal.
    """
    from statistics import NormalDist
    nd = NormalDist()
    draw = nd.inv_cdf(min(0.999, max(0.001, 0.5 + stable_noise(key, "longevity", 0.5))))
    body_age = age - POSITION_AGE_OFFSET.get(position, 0)
    if body_age > 30 and minutes >= 900:
        share = survival_share(body_age)
        z = nd.inv_cdf(1 - share)
        mean = LONGEVITY_SD * math.exp(-z * z / 2) / math.sqrt(2 * math.pi) / share
        return round(clamp(mean + draw * 0.8, -4, 8), 1)
    return round(clamp(draw * LONGEVITY_SD, -4, 6), 1)


# ------------------------------------------------------------------ money

# Weekly wage of a 72-rated regular at a reputation-60 club, per league (euros).
# Fitted (grid search, log error) against 19 reported club wage bills, 9 reported star wages and
# the per-league targets for a 72-rated regular; see the Phase 1 report.
WAGE_AT_72 = {"eng1": 36_000, "esp1": 25_000, "ger1": 25_000, "ita1": 21_000, "fra1": 16_000,
              "eng2": 18_000, "esp2": 7_000, "ger2": 9_000, "ita2": 7_000, "fra2": 6_000,
              # Eredivisie average salary about EUR 280k a year; Turkish wages are about 88% of revenue.
              "ned1": 9_000, "por1": 8_000, "tur1": 14_000, "bel1": 7_000,
              # The seven added last: small-club wage bills of EUR 3-7m a year (WSG Tirol 4.2m, Viborg
              # 7.2m), Celtic's GBP 75m and Sparta's EUR 22m at the top (the elite scale does the rest).
              "sco1": 7_000, "aut1": 6_000, "sui1": 7_500, "gre1": 6_000, "nor1": 5_000, "cze1": 3_500, "den1": 6_000,
              "eur": 6_000}  # the guest clubs from the rest of Europe (Celtic to Lincoln Red Imps)
ELITE_WAGE_AT_72 = 80_000          # what the very richest clubs pay a 72, whatever the league
ELITE_FROM, ELITE_FULL = 70, 88    # reputation where the elite pay scale starts / fully applies
WAGE_FLOOR = {"eng1": 15_000, "esp1": 8_000, "ger1": 9_000, "ita1": 7_000, "fra1": 7_000,
              "eng2": 3_000, "esp2": 1_500, "ger2": 2_000, "ita2": 1_500, "fra2": 1_500,
              "ned1": 2_500, "por1": 1_500, "tur1": 3_000, "bel1": 2_000, "eur": 800,
              "sco1": 1_000, "aut1": 1_500, "sui1": 2_000, "gre1": 800, "nor1": 1_500, "cze1": 700, "den1": 1_500}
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
