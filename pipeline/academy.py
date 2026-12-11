"""Academy strength from real records: which clubs produced the players in the game's leagues.

Each top-flight player with a FotMob page is credited to the club whose academy he came from:
- the last youth club he joined by the age of 18 (a youth spell that started at 19 or later, such
  as an older signing turning out for an under-23 side, does not count), or
- if FotMob lists no youth spell, his first senior club when he joined it by the age of 19
  (often a B or II side: "Paris Saint Germain B" counts for Paris Saint-Germain).

FotMob names youth sides after the senior club ("Arsenal U18", "Paris Saint Germain U19"), so the
names are matched to the game's clubs through the names FotMob itself uses for their senior sides.

A club's academy score is the sum, over its graduates now playing in the top flights, of how far
each one's level is above 65. Its rating (about 35 to 85) grows with the log of the score, so the
first good graduates count most. Reserve sides in the game (Real Sociedad B) share the parent
club's academy.
"""
from __future__ import annotations

import math
import re
import unicodedata

# Words dropped before matching names: age groups, "reserves", and legal forms that one source
# writes and another leaves out ("SSC Napoli" / "Napoli").
_STRIP = re.compile(
    r"\b(u\d\d|under \d\d|academy|youth|juvenil a|juvenil|primavera|reserves?|ii|iii|b|c|fc|cf|ac|as|"
    r"ssc|sc|afc|calcio|sv|vfb|vfl|tsg|bsc|club|cd|ud|sd|rc|rcd|ca|ogc|osc|aj|ss|us)\b"
)
RESERVE_SUFFIX = re.compile(r"\s+(B|II|U23|U21)$")

SCORE_FLOOR = 65.0      # level a graduate must pass to add to the score
RATING_BASE = 25.0
RATING_SLOPE = 15.0
RATING_SCALE = 8.0      # score points per step of the log
RATING_PRIOR = 10.0     # score every club starts with (FotMob pages cover top-flight players only)
NOTABLE = 5             # graduates listed on the club page


def norm(name: str | None) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[-.&'()]", " ", s)
    s = re.sub(r"\b\d\b", " ", s)
    return " ".join(_STRIP.sub(" ", s).split())


def reserve_parents(clubs: list[dict]) -> dict[str, str]:
    """Reserve side id -> parent club id, for clubs like "Real Sociedad B"."""
    by_name = {c["name"]: c["id"] for c in clubs}
    out = {}
    for c in clubs:
        m = RESERVE_SUFFIX.search(c["name"])
        if m and c["name"][: m.start()] in by_name:
            out[c["id"]] = by_name[c["name"][: m.start()]]
    return out


def build_aliases(clubs: list[dict], fotmob_to_club: dict[int, str], careers: list[list]) -> dict[str, str]:
    """Normalised club name -> club id: the game's names, then every name FotMob uses for the same
    senior side in players' careers. Reserve sides map to their parent."""
    parents = reserve_parents(clubs)
    alias: dict[str, str] = {}
    for c in clubs:
        if c["id"] not in parents and norm(c["name"]):
            alias[norm(c["name"])] = c["id"]
    for entries in careers:
        for team, team_id, *_ in entries:
            club = fotmob_to_club.get(team_id)
            if club and norm(team):
                alias.setdefault(norm(team), parents.get(club, club))
    return alias


def match_club(team: str | None, alias: dict[str, str]) -> str | None:
    """Club id for a youth or senior side's name, or None if it is not one of the game's clubs."""
    for name in [team or ""] + re.findall(r"\(([^)]*)\)", team or ""):
        n = norm(name)
        if not n:
            continue
        if n in alias:
            return alias[n]
        prefixes = [k for k in alias if len(k) >= 4 and n.startswith(k + " ")]
        if prefixes:
            return alias[max(prefixes, key=len)]
    return None


def _age_at(birth: str | None, day: str | None) -> int | None:
    if not birth or not day:
        return None
    return int(day[:4]) - int(birth[:4]) - (day[5:10] < birth[5:10])


def academy_of(detail: dict, birth: str | None, alias: dict[str, str],
               fotmob_to_club: dict[int, str] | None = None) -> str | None:
    """The club whose academy produced this player, if it is one of the game's clubs."""
    youth = [(team, start) for team, start in detail.get("youthClubs") or []
             if (a := _age_at(birth, start)) is not None and a <= 18]
    if youth:
        team, _ = max(youth, key=lambda e: e[1])
        return match_club(team, alias)
    senior = [e for e in detail.get("seniorClubs") or [] if e[2]]
    if senior:
        team, team_id, start = min(senior, key=lambda e: e[2])
        a = _age_at(birth, start)
        if a is not None and a <= 19:
            return (fotmob_to_club or {}).get(team_id) or match_club(team, alias)
    return None


def academy_rating(score: float) -> int:
    return round(RATING_BASE + RATING_SLOPE * math.log(1 + (score + RATING_PRIOR) / RATING_SCALE))


def academies(clubs: list[dict], credits: dict[str, list[tuple[str, float]]]) -> dict[str, dict]:
    """Club id -> {"rating", "graduates"} from credited (player id, level) pairs."""
    parents = reserve_parents(clubs)
    out = {}
    for c in clubs:
        own = parents.get(c["id"], c["id"])
        grads = sorted(credits.get(own, []), key=lambda g: -g[1])
        score = sum(max(0.0, level - SCORE_FLOOR) for _, level in grads)
        out[c["id"]] = {"rating": academy_rating(score), "graduates": [pid for pid, _ in grads[:NOTABLE]]}
    return out
