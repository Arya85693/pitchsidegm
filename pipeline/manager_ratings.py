"""Managers for the game: ability, standing and style, from real records.

Reads pipeline/data/managers.json (managers.py: careers from Wikipedia, club strength from
ClubElo, managerial changes since 2010) and the saved FotMob stat files, and writes
public/data/managers.json for the game (src/engine/managers.ts).

Ability: how much a manager's clubs gained in ClubElo while he was in charge, beyond what
strength alone predicts (strong clubs drift back towards their league, weak ones up). A rise in a
second division counts half, no spell counts beyond the 90th percentile of gains per year, and
spells that were someone else's job (an assistant's, the youth team: mark_not_in_charge) don't
count. The gain per year is shrunk towards the average by how long he has coached, then put on a
1-100 scale (mean 65, spread 8). The level of the jobs he has held counts too: big clubs hire on
evidence.

Style, from every club season in the game's leagues since 2024/25 (this one included, so far)
that he was in charge for, weighted by the games he had: possession, winning the ball in the
final third, and the share of long passes, each measured against what the squad's quality
predicts and turned into a 0-1 percentile among all club seasons; the minutes given to players
aged 21 or under; the club's real rotation habit and its formation when he is still in charge.
A manager in charge who has no such games yet (appointed lately, or from outside these leagues)
plays his club's way: its own recent seasons, marked basis "club", until he has his own.

Boards: in-season sackings per club per season in each league, and each club's own record
against its league's (shrunk towards 1), from the managerial changes since 2010.
"""
from __future__ import annotations

import json
import math
import re
import statistics
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
STATS = ROOT / "data" / "raw" / "stats"
SOURCE = ROOT / "data" / "managers.json"
WORLD = ROOT.parent / "public" / "data" / "world.json"
OUT = ROOT.parent / "public" / "data" / "managers.json"

LEAGUE_IDS = {"eng1": 47, "esp1": 87, "ger1": 54, "ita1": 55, "fra1": 53,
              "eng2": 48, "esp2": 140, "ger2": 146, "ita2": 86, "fra2": 110,
              "ned1": 57, "por1": 61, "tur1": 71, "bel1": 40,
              "sco1": 64, "aut1": 38, "sui1": 69, "gre1": 135, "nor1": 59, "cze1": 122, "den1": 46}
# Months between seasons: June and July, but December to February in Norway (a calendar-year season).
OFF_SEASON = {"nor1": (12, 1, 2)}
STYLE_SEASONS = ["2024-2025", "2025-2026", "2026-2027"]
# The day the stat files run to: the current season counts up to here.
AS_OF = date(2026, 12, 14)
# A season counts for a manager when he had at least this share of its games (so far), and this many.
STYLE_MIN_SHARE, STYLE_MIN_GAMES = 0.35, 6
# Older seasons count for less in a club's own style.
CLUB_RECENCY = {"2026-2027": 1.0, "2025-2026": 0.7, "2024-2025": 0.5}


def season_window(league: str, season: str) -> tuple[date, date]:
    """First and last day of a league season (Norway's runs March to November, filed under its year)."""
    y = int(season[:4])
    a, b = (date(y, 3, 1), date(y, 12, 1)) if league == "nor1" else (date(y, 8, 1), date(y + 1, 6, 1))
    return a, min(b, AS_OF)
FORMATIONS = {"4-3-3", "4-2-3-1", "4-4-2", "3-5-2", "3-4-3", "5-3-2", "4-1-4-1"}
FORMATION_ALIASES = {"3-4-2-1": "3-4-3", "3-4-1-2": "3-5-2", "4-4-1-1": "4-4-2", "4-1-2-1-2": "4-4-2",
                     "5-4-1": "5-3-2", "4-2-2-2": "4-4-2", "3-1-4-2": "3-5-2", "4-3-1-2": "4-4-2",
                     "4-5-1": "4-1-4-1", "3-5-1-1": "3-5-2", "4-2-4": "4-4-2", "5-2-3": "3-4-3"}

ABILITY_MEAN, ABILITY_SD = 65, 8
# Years of coaching that count as much as the prior (shrinkage of the Elo gain per year).
PRIOR_YEARS = 5.0
# A rise in a second division counts this much: beating weak sides and a promotion budget, less
# of it the coach. And no spell's gain per year counts for more than this share of spells reach
# (one big-money project, like Como's, shouldn't set a whole career).
SECOND_TIER_WEIGHT = 0.5
RATE_CAP_QUANTILE = 0.9
# Weight of the level of the jobs held, against the measured gain (both as z-scores).
LEVEL_WEIGHT = 0.45
# Clubs' patience: sackings counted as much as this many club seasons of the league's rate.
PATIENCE_PRIOR = 6.0


def _stat(league: int, season: str, name: str) -> list[dict]:
    p = STATS / str(league) / season / f"{name}.json"
    if not p.exists():
        return []
    d = json.loads(p.read_text(encoding="utf-8"))
    return (d.get("TopLists") or [{}])[0].get("StatList") or []


def _parse(d: str | None) -> date | None:
    if not d:
        return None
    m = re.match(r"(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?", d)
    if not m:
        return None
    return date(int(m.group(1)), int(m.group(2) or 7), int(m.group(3) or 1))


def _residual_pct(rows: list[dict], key: str) -> None:
    """Percentile of key after removing what squad strength predicts (least squares on log value)."""
    pts = [(r["strength"], r[key]) for r in rows if r.get(key) is not None and r.get("strength") is not None]
    if len(pts) < 10:
        return
    mx = statistics.fmean(x for x, _ in pts)
    my = statistics.fmean(y for _, y in pts)
    sxx = sum((x - mx) ** 2 for x, _ in pts) or 1
    slope = sum((x - mx) * (y - my) for x, y in pts) / sxx
    res = []
    for r in rows:
        if r.get(key) is None or r.get("strength") is None:
            continue
        r[key + "_res"] = r[key] - (my + slope * (r["strength"] - mx))
        res.append(r[key + "_res"])
    res.sort()
    for r in rows:
        if key + "_res" in r:
            below = sum(1 for v in res if v < r[key + "_res"])
            r[key + "_pct"] = round((below + 0.5) / len(res), 3)


def club_seasons(birth: dict[str, str]) -> list[dict]:
    """One row per club and season: possession, high regains, long-pass share, youth minutes."""
    rows = []
    for lid, fm in LEAGUE_IDS.items():
        for season in STYLE_SEASONS:
            start, _end = season_window(lid, season)
            poss_rows = _stat(fm, season, "possession_percentage_team")
            poss = {r["TeamId"]: r["StatValue"] for r in poss_rows}
            games = {r["TeamId"]: r.get("MatchesPlayed") or 0 for r in poss_rows}
            value = {r["TeamId"]: r["StatValue"] for r in _stat(fm, season, "squad_value_team")}
            rating = {r["TeamId"]: r["StatValue"] for r in _stat(fm, season, "rating_team")}
            agg: dict[int, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            for name, field in (("poss_won_att_3rd", "high"), ("accurate_long_balls", "long"), ("accurate_pass", "pass")):
                for r in _stat(fm, season, name):
                    mins = r.get("MinutesPlayed") or 0
                    agg[r["TeamId"]][field] += (r.get("StatValue") or 0) * mins / 90
                    agg[r["TeamId"]][field + "_min"] += mins
            for r in _stat(fm, season, "mins_played"):
                mins = r.get("MinutesPlayed") or 0
                t = agg[r["TeamId"]]
                t["mins"] += mins
                b = birth.get(r["ParticipantName"])
                if b:
                    t["known"] += mins
                    bd = _parse(b)
                    if bd and (start - bd).days / 365.25 < 22:
                        t["young"] += mins
            for team, t in agg.items():
                if team not in poss:
                    continue
                v = value.get(team)
                rows.append({
                    "club": f"c{team}", "league": lid, "season": season, "games": games.get(team, 0),
                    "possession": poss[team],
                    "high": t["high"] / t["high_min"] * 90 * 11 if t["high_min"] > 0 else None,
                    "long": t["long"] / t["pass"] if t["pass"] > 0 else None,
                    "youth": t["young"] / t["known"] if t["known"] > 0 else None,
                    # Squad strength: log squad value within the league, or the team rating.
                    "strength": math.log(v) if v else (rating.get(team) or None),
                })
    # Strength is compared within each league (a Championship side is not a weak PL one).
    by_league: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_league[r["league"]].append(r)
    for lst in by_league.values():
        vals = [r["strength"] for r in lst if r["strength"] is not None]
        if not vals:
            continue
        mu, sd = statistics.fmean(vals), statistics.pstdev(vals) or 1
        for r in lst:
            if r["strength"] is not None:
                r["strength"] = (r["strength"] - mu) / sd
    for key in ("possession", "high", "long"):
        _residual_pct(rows, key)
    ys = sorted(r["youth"] for r in rows if r["youth"] is not None)
    for r in rows:
        if r["youth"] is not None:
            r["youth_pct"] = round((sum(1 for v in ys if v < r["youth"]) + 0.5) / len(ys), 3)
    return rows


SACKED = re.compile(r"sack|dismiss|mutual|resign|fired|terminat|relieved", re.I)
NOT_SACKED = re.compile(r"signed|end of (caretaker|interim)|end of contract|retire|health|appointed by|hired by|poach", re.I)


def boards(changes: list[dict], clubs_per_league: dict[str, int]) -> tuple[dict, dict, dict]:
    """League rates of in-season and summer sackings, and each club's patience (1 = its league's usual)."""
    seasons: dict[str, set[str]] = defaultdict(set)
    in_season: dict[str, int] = defaultdict(int)
    summer: dict[str, int] = defaultdict(int)
    by_club: dict[str, int] = defaultdict(int)
    club_seasons: dict[str, int] = defaultdict(int)
    club_league: dict[str, str] = {}
    seen_club_season: set[tuple[str, str]] = set()
    for c in changes:
        lg, season = c.get("league"), c.get("season")
        if not lg or not season:
            continue
        seasons[lg].add(season)
        cid = c.get("clubId")
        if cid and (cid, season) not in seen_club_season:
            seen_club_season.add((cid, season))
        if c.get("caretaker") or not c.get("outgoing"):
            continue
        manner = c.get("manner") or ""
        if not SACKED.search(manner) or NOT_SACKED.search(manner):
            continue
        d = _parse(c.get("vacated"))
        pre = (c.get("position") or "").lower().startswith("pre")
        if pre or (d and d.month in OFF_SEASON.get(lg, (6, 7))):
            summer[lg] += 1
            continue
        in_season[lg] += 1
        if cid:
            by_club[cid] += 1
            club_league[cid] = lg
    rate = {lg: round(in_season[lg] / (clubs_per_league.get(lg, 20) * max(1, len(seasons[lg]))), 3) for lg in seasons}
    summer_rate = {lg: round(summer[lg] / (clubs_per_league.get(lg, 20) * max(1, len(seasons[lg]))), 3) for lg in seasons}
    # A club's seasons in the data: the seasons of its league it appears in (any change row) or,
    # lacking rows, all of them (it was there and kept its manager).
    patience = {}
    for cid, lg in club_league.items():
        n = len(seasons[lg])
        r = rate.get(lg) or 0.3
        patience[cid] = round(min(2.5, max(0.4, (by_club[cid] + PATIENCE_PRIOR * r) / ((n + PATIENCE_PRIOR) * r))), 2)
    return rate, summer_rate, patience


def elo_to_reputation(world: dict, managers: list[dict]) -> tuple[float, float]:
    """Linear map from ClubElo to the game's club reputation, fitted on the clubs managed now."""
    rep = {c["id"]: c["reputation"] for c in world["clubs"]}
    pts = []
    for m in managers:
        for s in m.get("spells") or []:
            if s.get("clubId") in rep and not s.get("to") and s.get("eloEnd"):
                pts.append((s["eloEnd"], rep[s["clubId"]]))
    if len(pts) < 20:
        return 0.06, -40.0
    mx = statistics.fmean(x for x, _ in pts)
    my = statistics.fmean(y for _, y in pts)
    slope = sum((x - mx) * (y - my) for x, y in pts) / (sum((x - mx) ** 2 for x, _ in pts) or 1)
    return slope, my - slope * mx


def mark_not_in_charge(managers: list[dict], changes: list[dict]) -> int:
    """Marks spells that were someone else's job: an assistant's, youth or B-team years that Wikipedia
    lists like a head coach's. A spell overlapping, for more than half its length, another manager's
    at the same club is his only if the managerial-changes tables (from 2010/11) name him there
    during it and name the other man during his. Returns how many were marked."""
    named: dict[tuple, list[date]] = defaultdict(list)
    for c in changes:
        for k, when in (("incomingId", "appointed"), ("outgoingId", "vacated")):
            d = _parse(c.get(when))
            if c.get(k) and c.get("clubId") and d:
                named[(c[k], c["clubId"])].append(d)

    def confirmed(mid: str, cid: str, a: date, b: date) -> bool:
        return any(a - timedelta(days=90) <= d <= b + timedelta(days=90) for d in named.get((mid, cid), ()))

    by_club: dict[str, list[tuple[dict, dict, date, date]]] = defaultdict(list)
    today = date(2026, 12, 11)
    for m in managers:
        for s in m.get("spells") or []:
            a = _parse(s.get("from"))
            if s.get("nationalTeam") or not s.get("clubId") or not a:
                continue
            b = _parse(s.get("to")) or today
            if b > a:
                by_club[s["clubId"]].append((m, s, a, b))
    marked = 0
    tables_from = date(2010, 6, 1)
    for cid, spells in by_club.items():
        for m, s, a, b in spells:
            if confirmed(m["id"], cid, a, b):
                continue
            for m2, _, a2, b2 in spells:
                if m2 is not m and max(a, a2) >= tables_from and (min(b, b2) - max(a, a2)).days > 0.5 * (b - a).days \
                        and confirmed(m2["id"], cid, a2, b2):
                    s["notInCharge"] = True
                    marked += 1
                    break
    return marked


def ability_and_standing(managers: list[dict], world: dict) -> None:
    """Fills m["ability"] and m["reputation"] in place."""
    spells = []
    for m in managers:
        for s in m.get("spells") or []:
            if s.get("nationalTeam") or s.get("caretaker") or s.get("notInCharge") or s.get("eloStart") is None or s.get("eloEnd") is None:
                continue
            months = s.get("months") or 0
            if months < 4:
                continue
            years = months / 12
            base = s.get("leagueElo") or s["eloStart"]
            spells.append((m, years, s["eloStart"] - base, (s["eloEnd"] - s["eloStart"]) / years, s))
    if not spells:
        standing_only(managers, world)
        return
    # Expected change per year from where the club started against its league (mean reversion).
    w = sum(y for _, y, _, _, _ in spells) or 1
    mx = sum(y * x for _, y, x, _, _ in spells) / w
    my = sum(y * g for _, y, _, g, _ in spells) / w
    beta = sum(y * (x - mx) * (g - my) for _, y, x, g, _ in spells) / (sum(y * (x - mx) ** 2 for _, y, x, _, _ in spells) or 1)
    gain: dict[str, float] = defaultdict(float)
    years: dict[str, float] = defaultdict(float)
    level: dict[str, list[tuple[float, float]]] = defaultdict(list)
    resids = sorted(g - (my + beta * (x - mx)) for _, _, x, g, _ in spells)
    cap = resids[min(len(resids) - 1, int(RATE_CAP_QUANTILE * len(resids)))]
    for m, y, x, g, s in spells:
        resid = min(cap, g - (my + beta * (x - mx)))
        if s.get("level") == 2 and resid > 0:
            resid *= SECOND_TIER_WEIGHT
        gain[m["id"]] += resid * y
        years[m["id"]] += y
        level[m["id"]].append((y, max(s["eloStart"], s.get("eloMax") or s["eloStart"])))
    skill = {mid: gain[mid] / (years[mid] + PRIOR_YEARS) for mid in gain}
    lvl = {mid: sum(y * e for y, e in v) / sum(y for y, _ in v) for mid, v in level.items()}
    sk_mu, sk_sd = statistics.fmean(skill.values()), statistics.pstdev(skill.values()) or 1
    lv_mu, lv_sd = statistics.fmean(lvl.values()), statistics.pstdev(lvl.values()) or 1
    raw = {}
    for mid in skill:
        raw[mid] = (1 - LEVEL_WEIGHT) * (skill[mid] - sk_mu) / sk_sd + LEVEL_WEIGHT * (lvl[mid] - lv_mu) / lv_sd
    r_mu, r_sd = statistics.fmean(raw.values()), statistics.pstdev(raw.values()) or 1
    slope, icept = elo_to_reputation(world, managers)
    today = date(2026, 12, 11)
    for m in managers:
        mid = m["id"]
        if mid in raw:
            m["ability"] = round(min(95, max(35, ABILITY_MEAN + ABILITY_SD * (raw[mid] - r_mu) / r_sd)), 1)
        else:
            m["ability"] = ABILITY_MEAN - 4
        # Standing: the strongest club he has led in the last six years, on the club reputation
        # scale, plus a little for what he did there.
        recent = [max(s.get("eloStart") or 0, s.get("eloMax") or 0) for s in (m.get("spells") or [])
                  if not s.get("nationalTeam") and not s.get("notInCharge") and (not s.get("to") or (_parse(s["to"]) or today) >= date(today.year - 6, 1, 1))]
        peak = max(recent) if recent and max(recent) > 0 else None
        base = slope * peak + icept if peak else 45
        nt = any(s.get("nationalTeam") and not s.get("caretaker") for s in m.get("spells") or [])
        m["reputation"] = round(min(97, max(20, base + (m["ability"] - ABILITY_MEAN) * 0.35 + (3 if nt else 0))))


def standing_only(managers: list[dict], world: dict) -> None:
    """No Elo on disk: ability and standing from the level of club a manager has been trusted with,
    the strongest of the game's clubs he managed in the last six years (club reputation), plus a
    little for long spells there. A stopgap until Elo is available; the spread is kept narrower."""
    rep = {c["id"]: c["reputation"] for c in world["clubs"]}
    today = date(2026, 12, 11)
    peak: dict[str, float] = {}
    for m in managers:
        best = None
        for s in m.get("spells") or []:
            if s.get("nationalTeam") or s.get("caretaker") or s.get("clubId") not in rep:
                continue
            if s.get("to") and (_parse(s["to"]) or today) < date(today.year - 6, 1, 1):
                continue
            r = rep[s["clubId"]] + min(3.0, (s.get("months") or 0) / 24)
            best = r if best is None else max(best, r)
        if best is not None:
            peak[m["id"]] = best
    mu = statistics.fmean(peak.values()) if peak else 60
    sd = (statistics.pstdev(peak.values()) if len(peak) > 1 else 10) or 10
    for m in managers:
        nt = any(s.get("nationalTeam") and not s.get("caretaker") for s in m.get("spells") or [])
        if m["id"] in peak:
            z = (peak[m["id"]] - mu) / sd
            m["ability"] = round(min(90, max(40, ABILITY_MEAN + ABILITY_SD * 0.6 * z)), 1)
            m["reputation"] = round(min(97, max(20, peak[m["id"]] + (3 if nt else 0))))
        else:
            m["ability"] = ABILITY_MEAN - 4
            m["reputation"] = 45 + (3 if nt else 0)


def default_formation(style: dict) -> str:
    if style["pressing"] >= 0.65 and style["possession"] >= 0.55:
        return "4-3-3"
    if style["directness"] >= 0.65:
        return "4-4-2"
    return "4-2-3-1"


def _weighted(got: list[tuple[dict, float]], key: str) -> float | None:
    pts = [(r[key], w) for r, w in got if r.get(key) is not None and w > 0]
    tot = sum(w for _, w in pts)
    return round(sum(v * w for v, w in pts) / tot, 3) if tot else None


def manager_seasons(m: dict, by_club: dict[str, list[dict]]) -> list[tuple[dict, float]]:
    """The club seasons he was in charge for, each weighted by the games he had."""
    got = []
    for s in m.get("spells") or []:
        if s.get("nationalTeam") or s.get("caretaker") or not s.get("clubId"):
            continue
        f, t = _parse(s.get("from")), _parse(s.get("to")) or AS_OF
        if not f:
            continue
        for r in by_club.get(s["clubId"], []):
            a, b = season_window(r["league"], r["season"])
            span = (b - a).days
            share = max(0, (min(t, b) - max(f, a)).days) / span if span > 0 else 0
            if share >= STYLE_MIN_SHARE and share * r["games"] >= STYLE_MIN_GAMES:
                got.append((r, share * r["games"]))
    return got


def club_rows(rows: list[dict], club: str) -> list[tuple[dict, float]]:
    """A club's own seasons, weighted by games and recency: how the club plays, whoever is in charge."""
    return [(r, r["games"] * CLUB_RECENCY.get(r["season"], 0.4)) for r in rows if r["club"] == club]


def style_from(got: list[tuple[dict, float]]) -> dict:
    style = {"pressing": _weighted(got, "high_pct"), "possession": _weighted(got, "possession_pct"),
             "directness": _weighted(got, "long_pct"), "youth": _weighted(got, "youth_pct"), "rotation": None, "known": bool(got)}
    for k in ("pressing", "possession", "directness", "youth"):
        if style[k] is None:
            style[k] = 0.5
    return style


def club_styles(rows: list[dict], world: dict) -> dict[str, dict]:
    """Every club's own style (basis "club"), for a manager the records don't have."""
    out = {}
    for c in world["clubs"]:
        got = club_rows(rows, c["id"])
        if not got:
            continue
        style = style_from(got)
        formation = (c.get("tactics") or {}).get("formation")
        style.update(basis="club", rotation=c.get("rotation"),
                     formation=formation if formation in FORMATIONS else FORMATION_ALIASES.get(formation or "", None) or default_formation(style))
        out[c["id"]] = style
    return out


def styles(managers: list[dict], rows: list[dict], world: dict, job_of: dict[str, str] | None = None) -> None:
    """Fills m["style"] from the club seasons he was in charge for, or his club's own when he has none.
    job_of: manager id -> the club he runs now (from the clubs' records), for careers with gaps."""
    clubs = {c["id"]: c for c in world["clubs"]}
    by_club: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_club[r["club"]].append(r)
    for m in managers:
        got = manager_seasons(m, by_club)
        basis = "manager" if got else None
        current = next((s for s in m.get("spells") or [] if not s.get("to") and s.get("clubId") in clubs
                        and not s.get("nationalTeam")), None)
        now = current["clubId"] if current else (job_of or {}).get(m["id"])
        if not got and now and by_club.get(now):
            # Too new (or from outside these leagues) to have games of his own: the club's way.
            got = club_rows(rows, now)
            basis = "club"
        style = style_from(got)
        if basis:
            style["basis"] = basis
        # At the club he is measured at (or plays the way of): its formation and rotation habit.
        formation = None
        if now in clubs and got and any(r["club"] == now for r, _ in got):
            c = clubs[now]
            formation = (c.get("tactics") or {}).get("formation")
            style["rotation"] = c.get("rotation")
        if formation not in FORMATIONS:
            formation = FORMATION_ALIASES.get(formation or "", None) or default_formation(style)
        style["formation"] = formation
        m["style"] = style


def main() -> None:
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    src = json.loads(SOURCE.read_text(encoding="utf-8"))
    birth = {p["name"]: p["birthDate"] for p in world["players"] if p.get("birthDate")}
    rows = club_seasons(birth)
    managers = [m for m in src["managers"] if m.get("name")]
    print("spells that were someone else's job (assistant, youth, B team):", mark_not_in_charge(managers, src.get("changes") or []))
    ability_and_standing(managers, world)
    job_of = {j["managerDec2026"]: cid for cid, j in (src.get("clubs") or {}).items() if j.get("managerDec2026")}
    styles(managers, rows, world, job_of)
    clubs_per_league = defaultdict(int)
    for c in world["clubs"]:
        clubs_per_league[c["leagueId"]] += 1
    rate, summer_rate, patience = boards(src.get("changes") or [], clubs_per_league)

    out_managers = []
    for m in managers:
        career = []
        for s in m.get("spells") or []:
            if not s.get("from"):
                continue
            career.append({k: v for k, v in {
                "clubId": s.get("clubId"), "club": s.get("club") or "", "from": s["from"], "to": s.get("to"),
                "caretaker": s.get("caretaker") or None, "nationalTeam": s.get("nationalTeam") or None,
            }.items() if v is not None or k in ("clubId", "to")})
        career.sort(key=lambda s: s["from"])
        out_managers.append({
            "id": m["id"], "name": m["name"], "birthDate": m.get("birthDate"), "nationality": m.get("nationality") or "",
            "real": True, "ability": m["ability"], "reputation": m["reputation"], "style": m["style"], "career": career,
        })
    jobs = {"aug": {}, "dec": {}}
    for cid, j in (src.get("clubs") or {}).items():
        if j.get("managerAug2026"):
            jobs["aug"][cid] = j["managerAug2026"]
        if j.get("managerDec2026"):
            jobs["dec"][cid] = j["managerDec2026"]
    # FotMob's manager of each club behind its current job, so a Live save can tell when the weekly
    # world names someone else (a change since this file was built), and each current manager's
    # FotMob id, to find him if he moves.
    fotmob = {}
    by_mid = {m["id"]: m for m in out_managers}
    for c in world["clubs"]:
        fid = (c.get("source") or {}).get("managerFotmobId")
        mid = jobs["dec"].get(c["id"])
        if fid and mid:
            fotmob[c["id"]] = fid
            by_mid[mid]["fotmobId"] = fid
    OUT.write_text(json.dumps({
        "version": str(date.today()), "managers": out_managers, "jobs": jobs, "fotmob": fotmob,
        "patience": patience, "leagueRate": rate, "summerRate": summer_rate,
        "clubStyles": club_styles(rows, world),
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out_managers)} managers, jobs aug {len(jobs['aug'])} dec {len(jobs['dec'])}")
    print("in-season sackings per club per season:", rate)
    print("summer:", summer_rate)
    best = sorted(out_managers, key=lambda m: -m["ability"])[:15]
    print("best:", ", ".join(f"{m['name']} {m['ability']}/{m['reputation']}" for m in best))


if __name__ == "__main__":
    main()
