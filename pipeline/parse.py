"""
Parse step: turn saved FotMob pages and stat files into plain Python dicts.

Nothing here touches the network. Each function reads files saved by fetch.py.
"""
from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

from fetch import (LEAGUES, RAW, fallback_entry, league_obj, next_data, player_path,
                   stats_dir, team_path)

# FotMob position codes -> our Position type.
POSITION_MAP = {
    "GK": "GK",
    "CB": "CB", "LB": "LB", "RB": "RB", "LWB": "LWB", "RWB": "RWB",
    "CDM": "DM", "DM": "DM", "CM": "CM", "CAM": "AM", "AM": "AM", "LM": "LM", "RM": "RM",
    "LW": "LW", "RW": "RW", "ST": "ST", "CF": "ST",
}

# Fallback when a squad member has no position codes: FotMob's squad group title.
GROUP_DEFAULT = {"keepers": "GK", "defenders": "CB", "midfielders": "CM", "attackers": "ST"}

LEAGUE_META = {
    47: {"id": "eng1", "short": "Premier League", "country": "ENG", "tier": 1},
    87: {"id": "esp1", "short": "LaLiga", "country": "ESP", "tier": 1},
    54: {"id": "ger1", "short": "Bundesliga", "country": "GER", "tier": 1},
    55: {"id": "ita1", "short": "Serie A", "country": "ITA", "tier": 1},
    53: {"id": "fra1", "short": "Ligue 1", "country": "FRA", "tier": 1},
    # Second divisions (added for Phase 12)
    48: {"id": "eng2", "short": "Championship", "country": "ENG", "tier": 2},
    140: {"id": "esp2", "short": "LaLiga 2", "country": "ESP", "tier": 2},
    146: {"id": "ger2", "short": "2. Bundesliga", "country": "GER", "tier": 2},
    86: {"id": "ita2", "short": "Serie B", "country": "ITA", "tier": 2},
    110: {"id": "fra2", "short": "Ligue 2", "country": "FRA", "tier": 2},
    # The four other leagues (no second tier in the game: nobody goes up or down)
    57: {"id": "ned1", "short": "Eredivisie", "country": "NED", "tier": 1, "closed": True},
    61: {"id": "por1", "short": "Liga Portugal", "country": "POR", "tier": 1, "closed": True},
    71: {"id": "tur1", "short": "Süper Lig", "country": "TUR", "tier": 1, "closed": True},
    40: {"id": "bel1", "short": "Pro League", "name": "Pro League", "country": "BEL", "tier": 1, "closed": True},
    # Seven more top flights, closed the same way. Names that would clash (Austria's "Bundesliga",
    # Switzerland's and Greece's "Super League") are given in full.
    64: {"id": "sco1", "short": "Premiership", "name": "Scottish Premiership", "country": "SCO", "tier": 1, "closed": True},
    38: {"id": "aut1", "short": "Austrian BL", "name": "Austrian Bundesliga", "country": "AUT", "tier": 1, "closed": True},
    69: {"id": "sui1", "short": "Super League", "name": "Swiss Super League", "country": "SUI", "tier": 1, "closed": True},
    135: {"id": "gre1", "short": "Super League 1", "name": "Greek Super League", "country": "GRE", "tier": 1, "closed": True},
    59: {"id": "nor1", "short": "Eliteserien", "name": "Eliteserien", "country": "NOR", "tier": 1, "closed": True},
    122: {"id": "cze1", "short": "Chance Liga", "name": "Czech First League", "country": "CZE", "tier": 1, "closed": True},
    46: {"id": "den1", "short": "Superliga", "name": "Danish Superliga", "country": "DEN", "tier": 1, "closed": True},
}


def map_positions(desc: str | None, group_title: str) -> list[str]:
    """'CDM,CM' -> ['DM', 'CM'] (order kept, duplicates removed)."""
    out: list[str] = []
    for code in (desc or "").split(","):
        pos = POSITION_MAP.get(code.strip().upper())
        if pos and pos not in out:
            out.append(pos)
    if not out:
        out = [GROUP_DEFAULT.get(group_title, "CM")]
    return out


# ---------------------------------------------------------------- leagues

def parse_league(fotmob_id: int) -> dict:
    """League summary, real table, fixtures and Europe/relegation places."""
    league = league_obj(fotmob_id)
    meta = LEAGUE_META[fotmob_id]
    tdata = league["table"][0]["data"]
    rows = tdata["table"]["all"]

    europe = {"ucl": [], "uel": [], "uecl": []}
    relegation: list[int] = []
    # Second tiers: no European places, and the game keeps them closed at the bottom, so the
    # legend's promotion / relegation colours are ignored (Phase 12 engine code owns promotion).
    legend = (tdata.get("legend") or []) if meta.get("tier", 1) == 1 else []
    for item in legend:
        places = [i + 1 for i in item.get("indices", [])]
        key = item.get("tKey", "")
        if key.startswith("championsleague") or key == "clqual":
            europe["ucl"] += places
        elif key == "europaleague":
            europe["uel"] += places
        elif "conference" in key:
            europe["uecl"] += places
        elif key == "relegation":  # "relegationqual" is a play-off place, not automatic
            relegation += places

    table = []
    for r in rows:
        gf, ga = (int(x) for x in r["scoresStr"].split("-"))
        table.append({
            "fotmobId": int(r["id"]),
            "played": r["played"], "won": r["wins"], "drawn": r["draws"], "lost": r["losses"],
            "goalsFor": gf, "goalsAgainst": ga, "points": r["pts"],
            "deduction": r.get("deduction"),
        })

    fixtures = []
    for m in league["fixtures"]["allMatches"]:
        st = m["status"]
        result = None
        if st.get("finished") and not st.get("cancelled") and st.get("scoreStr"):
            h, a = (int(x) for x in st["scoreStr"].replace(" ", "").split("-"))
            result = {"homeGoals": h, "awayGoals": a}
        fixtures.append({
            "fotmobId": int(m["id"]),
            "round": int(m["round"]) if str(m["round"]).isdigit() else 0,
            "utcTime": st["utcTime"],
            "homeFotmobId": int(m["home"]["id"]),
            "awayFotmobId": int(m["away"]["id"]),
            "result": result,
        })

    return {
        "fotmobId": fotmob_id,
        "id": meta["id"],
        "name": meta.get("name") or league["details"]["name"],
        "shortName": meta["short"],
        "country": meta["country"],
        "tier": meta.get("tier", 1),
        "season": league["details"].get("selectedSeason"),
        "europe": europe,
        "relegation": [] if meta.get("closed") else relegation,
        "table": table,
        "fixtures": fixtures,
    }


# ---------------------------------------------------------------- teams

def parse_team(fotmob_id: int) -> dict:
    team = fallback_entry(next_data(team_path(fotmob_id)), "team-")
    details = team["details"]
    ov = team.get("overview") or {}
    venue = ov.get("venue") or {}
    pairs = dict((p[0], p[1]) for p in (venue.get("statPairs") or []) if len(p) == 2)
    colors = ov.get("teamColors") or details.get("teamColors") or {}
    lineup = ov.get("lastLineupStats") or {}

    coach = coach_id = None
    members = []
    for group in (team.get("squad") or {}).get("squad") or []:  # some pages list nobody (Shakhtar)
        title = group.get("title")
        for m in group["members"]:
            if title == "coach":
                coach = m.get("name")
                coach_id = int(m["id"]) if m.get("id") else None
                continue
            members.append({
                "fotmobId": int(m["id"]),
                "name": m["name"],
                "shirtNumber": m.get("shirtNumber"),
                "ccode": m.get("ccode") or "",
                "cname": m.get("cname") or "",
                "positions": map_positions(m.get("positionIdsDesc"), title),
                "height": m.get("height"),
                "dateOfBirth": m.get("dateOfBirth"),
                "age": m.get("age"),
                "injury": m.get("injury"),
                "rating": m.get("rating"),
                "goals": m.get("goals") or 0,
                "assists": m.get("assists") or 0,
                "value": m.get("transferValue") or 0,
            })

    return {
        "fotmobId": fotmob_id,
        "name": details["name"],
        "shortName": details.get("shortName") or details["name"],
        "country": details.get("country") or "",
        "color": colors.get("lightMode") or colors.get("darkMode") or details.get("teamColor") or "#444444",
        "colorDark": colors.get("darkMode"),
        "fontColor": colors.get("fontLightMode"),
        "stadium": (venue.get("widget") or {}).get("name"),
        "capacity": pairs.get("Capacity"),
        "coach": coach,
        "coachId": coach_id,
        "formation": lineup.get("formation"),
        # FotMob marks the captain only in the last line-up (isCaptain on one starter).
        "captainId": next((int(st["id"]) for st in (lineup.get("starters") or []) if st.get("isCaptain")), None),
        "members": members,
        "loansIn": loans_in(team),
    }


# ---------------------------------------------------------------- players

def local_day(value: str | None) -> str | None:
    """A FotMob transfer date ("2027-06-29T22:00:00Z" is midnight in Europe on 30 June) as a day."""
    if not value:
        return None
    from datetime import datetime, timedelta
    return (datetime.fromisoformat(value.replace("Z", "+00:00")) + timedelta(hours=12)).date().isoformat()


def loans_in(team: dict) -> list[dict]:
    """The loans into a club, from its transfers (FotMob marks each loan): the player, the club
    he is on loan from, and the days the loan runs between."""
    data = (team.get("transfers") or {}).get("data") or {}
    out = []
    for e in data.get("Players in") or []:
        if e.get("onLoan") and e.get("playerId") and e.get("fromClubId"):
            out.append({"playerId": int(e["playerId"]), "fromClubId": int(e["fromClubId"]),
                        "fromDate": local_day(e.get("fromDate")), "toDate": local_day(e.get("toDate"))})
    return out


def iso_day(value) -> str | None:
    """FotMob dates are usually ISO strings, sometimes epoch numbers (seconds or milliseconds)."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        secs = value / 1000 if value > 1e11 else value
        from datetime import datetime, timezone
        return datetime.fromtimestamp(secs, tz=timezone.utc).date().isoformat()
    text = str(value)
    return text[:10] if len(text) >= 10 else None


def member_from_page(fotmob_id: int) -> dict | None:
    """A squad entry (as parse_team gives) from a player's own page, for clubs whose squad page
    lists nobody (Shakhtar, Sabah): their players are found in this season's European stat files."""
    path = player_path(fotmob_id)
    if not path.exists():
        return None
    data = next_data(path)["data"]
    info = {i.get("translationKey"): i for i in data.get("playerInformation") or []}
    num = lambda k: ((info.get(k) or {}).get("value") or {}).get("numberValue")
    born = (data.get("birthDate") or {}).get("utcTime")
    positions = []
    for p in ((data.get("positionDescription") or {}).get("positions") or []):
        pos = POSITION_MAP.get(((p.get("strPosShort") or {}).get("label") or "").upper())
        if pos and pos not in positions:
            positions.insert(0, pos) if p.get("isMainPosition") else positions.append(pos)
    country = info.get("country_sentencecase") or {}
    return {
        "fotmobId": fotmob_id, "name": data["name"], "shirtNumber": num("shirt"),
        "ccode": country.get("countryCode") or "", "cname": (country.get("value") or {}).get("fallback") or "",
        "positions": positions or ["CM"], "height": num("height_sentencecase"),
        "dateOfBirth": born[:10] if born else None, "age": num("age_sentencecase"),
        "injury": data.get("injuryInformation"), "rating": None, "goals": 0, "assists": 0,
        "value": num("transfer_value") or 0,
    }


EUROPEAN_IDS = {42, 73, 10216, 77, 74, 75, 76}  # Champions/Europa/Conference League, World Cup, qualifiers


def parse_player(fotmob_id: int) -> dict | None:
    """Details only the player page has. Returns None if the page was not fetched."""
    path = player_path(fotmob_id)
    if not path.exists():
        return None
    try:
        data = next_data(path)["data"]
    except (ValueError, KeyError, json.JSONDecodeError):
        return None

    contract_end = None
    ce = data.get("contractEnd") or {}
    if ce.get("utcTime"):
        contract_end = iso_day(ce["utcTime"])

    foot = None
    for item in data.get("playerInformation") or []:
        if item.get("translationKey") == "preferred_foot":
            foot = (item.get("value") or {}).get("key")

    team_id = (data.get("primaryTeam") or {}).get("teamId")
    on_loan = bool((data.get("primaryTeam") or {}).get("onLoan"))

    career = (data.get("careerHistory") or {}).get("careerItems") or {}
    senior = (career.get("senior") or {}).get("teamEntries") or []
    youth = (career.get("youth") or {}).get("teamEntries") or []

    joined = None
    for entry in senior:
        if entry.get("teamId") == team_id and entry.get("active", entry.get("endDate") is None):
            joined = iso_day(entry.get("startDate"))
            break
    if joined is None:
        for entry in senior:
            if entry.get("teamId") == team_id:
                joined = iso_day(entry.get("startDate"))
                break

    # Academy product: had a youth spell at this club, or this club is his only/first senior club
    # and he joined it before turning 20.
    # Youth teams have their own ids ("Arsenal U18"), so match them by the senior club's name.
    club_name = next((e.get("team") for e in senior if e.get("teamId") == team_id), None)
    youth_here = bool(club_name) and any((e.get("team") or "").startswith(club_name) for e in youth)
    first_senior = senior[-1]["teamId"] if senior else None  # FotMob lists newest first
    academy = youth_here or (first_senior == team_id and len({e.get("teamId") for e in senior}) == 1)

    # Total senior appearances for the current club (all spells).
    apps_here = 0
    for e in senior:
        if e.get("teamId") == team_id:
            try:
                apps_here += int(e.get("appearances") or 0)
            except ValueError:
                pass

    traits = {}
    for item in (data.get("traits") or {}).get("items") or []:
        traits[item["key"]] = item.get("value")

    injury = data.get("injuryInformation")
    injury_desc = None
    injury_return = None
    if injury:
        injury_desc = injury.get("name") or (injury.get("injuryType") or {}).get("name")
        er = injury.get("expectedReturn")
        if isinstance(er, dict):
            injury_return = er.get("expectedReturnFallback") or er.get("expectedReturnDateParam")
        elif isinstance(er, str):
            injury_return = er

    positions = []
    for p in ((data.get("positionDescription") or {}).get("positions") or []):
        code = ((p.get("strPosShort") or {}).get("label") or "").upper()
        pos = POSITION_MAP.get(code)
        if pos and pos not in positions:
            if p.get("isMainPosition"):
                positions.insert(0, pos)
            else:
                positions.append(pos)

    # Market value over time (dated estimates), so ratings can be rebuilt as of an earlier day.
    value_history = []
    for v in ((data.get("marketValues") or {}).get("values") or []):
        if v.get("date") and v.get("value") is not None:
            value_history.append([v["date"][:10], int(v["value"])])
    value_history.sort()

    # League seasons, for players whose league has no stat files (the guest clubs): per club season,
    # the competition with the most appearances other than the European ones (FotMob's average
    # rating there and its appearances), and this season's main league with its minutes.
    league_seasons = []
    for e in (career.get("senior") or {}).get("seasonEntries") or []:
        best = None
        for t in e.get("tournamentStats") or []:
            if t.get("isFriendly") or t.get("leagueId") in EUROPEAN_IDS:
                continue
            apps = int(t["appearances"]) if str(t.get("appearances") or "").isdigit() else 0
            rating = (t.get("rating") or {}).get("rating")
            try:
                rating = float(rating) if rating else None
            except ValueError:
                rating = None
            if rating and (best is None or apps > best[3]):
                best = [e.get("seasonName"), t.get("leagueId"), rating, apps]
        if best:
            league_seasons.append(best)
    main = data.get("mainLeague") or {}
    main_stats = {st.get("localizedTitleId"): st.get("value") for st in main.get("stats") or []}
    main_league = None
    if main.get("leagueId") and isinstance(main_stats.get("rating"), (int, float)):
        mins = main_stats.get("minutes_played")
        main_league = {"leagueId": main["leagueId"], "season": main.get("season"), "rating": float(main_stats["rating"]),
                       "minutes": int(mins) if isinstance(mins, (int, float)) else 0}

    return {
        "fotmobId": fotmob_id,
        "leagueSeasons": league_seasons,
        "mainLeague": main_league,
        "valueHistory": value_history,
        "contractEnd": contract_end,
        "captain": bool(data.get("isCaptain")),
        "foot": foot,
        "teamId": team_id,
        "onLoan": on_loan,
        "joined": joined,
        "academy": academy,
        # Careers, for crediting each player to the academy that produced him (pipeline/academy.py).
        "youthClubs": [[e.get("team"), iso_day(e.get("startDate"))] for e in youth],
        "seniorClubs": [[e.get("team"), e.get("teamId"), iso_day(e.get("startDate"))] for e in senior],
        "appsForClub": apps_here,
        "traits": traits,
        "injuryDesc": injury_desc,
        "injuryReturn": injury_return,
        "positions": positions,
    }


# ---------------------------------------------------------------- stats

def load_stat_files(league_fotmob_id: int, season: str) -> dict[str, dict[int, dict]]:
    """stat name -> {player id -> {value, sub, minutes, matches}} for one league season."""
    out: dict[str, dict[int, dict]] = {}
    d = stats_dir(league_fotmob_id, season)
    if not d.exists():
        return out
    for f in d.glob("*.json"):
        if f.name == "topstats.json":
            continue
        try:
            doc = json.loads(f.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        rows: dict[int, dict] = {}
        for tl in doc.get("TopLists") or []:
            for r in tl.get("StatList") or []:
                pid = r.get("ParticiantId") or r.get("ParticipantId")
                if f.stem.endswith("_team"):
                    pid = r.get("TeamId")  # club-level files have ParticiantId 0; key them by club
                if pid is None:
                    continue
                rows[int(pid)] = {
                    "value": r.get("StatValue"),
                    "sub": r.get("SubStatValue"),
                    "minutes": r.get("MinutesPlayed") or 0,
                    "matches": r.get("MatchesPlayed") or 0,
                    "teamId": r.get("TeamId"),
                }
        out[f.stem] = rows
    return out


MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august",
     "september", "october", "november", "december"], 1)}


def injury_until(text: str | None, today: date) -> str:
    """'Early January 2027' -> '2027-01-05'. Unknown text -> four weeks from today."""
    if text:
        m = re.search(r"(early|mid|late)?\s*([a-z]+)\s+(\d{4})", text.lower())
        if m and m.group(2) in MONTHS:
            day = {"early": 5, "mid": 15, "late": 25}.get(m.group(1) or "mid", 15)
            return date(int(m.group(3)), MONTHS[m.group(2)], day).isoformat()
    return date.fromordinal(today.toordinal() + 28).isoformat()


def season_team_ids(league_fotmob_id: int, season: str) -> set[int]:
    """Clubs that played in a league in a given season, from its club-level rating file."""
    rows = load_stat_files(league_fotmob_id, season).get("rating_team") or {}
    return {int(t) for t in rows}


def all_team_ids(leagues=LEAGUES) -> dict[int, list[int]]:
    from fetch import league_team_ids
    return {lid: league_team_ids(lid) for lid in leagues}


__all__ = [
    "parse_league", "parse_team", "parse_player", "load_stat_files", "injury_until",
    "all_team_ids", "season_team_ids", "map_positions", "POSITION_MAP", "LEAGUE_META", "RAW", "Path",
]
