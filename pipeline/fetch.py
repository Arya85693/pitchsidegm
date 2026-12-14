"""
Fetch step: download public FotMob pages and stat files into pipeline/data/raw/.

Every response is saved to disk exactly as received. Parsing (parse.py) only ever
reads these saved files, so fixing a parser never means downloading again.

Rules
- One request about every 2 seconds.
- A file that already exists is skipped, so an interrupted run resumes where it stopped.
- Only public pages are used: the HTML pages (whose data sits in a __NEXT_DATA__
  JSON block) and the data.fotmob.com stat files. No authenticated API endpoints.

Usage (from the project root):
    python pipeline/fetch.py leagues      # 5 league pages
    python pipeline/fetch.py teams        # ~96 squad pages (needs leagues)
    python pipeline/fetch.py stats        # season stat files, current + previous season
    python pipeline/fetch.py players      # ~2,800 player pages (slow, ~1.5-2 hours)
    python pipeline/fetch.py all
    python pipeline/fetch.py all --second-tier   # the five second divisions (no player pages)
    python pipeline/fetch.py all --other-top     # the Netherlands, Portugal, Turkey and Belgium (with player pages)
    python pipeline/fetch.py all --more-top      # Scotland, Austria, Switzerland, Greece, Norway, Czech Republic, Denmark
    python pipeline/fetch.py guests              # the other clubs in this season's European competitions:
                                                 # squads and player pages (needs `europe` and every league)
"""
from __future__ import annotations

import json
import sys
import time
from datetime import date
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "data" / "raw"

LEAGUES = {47: "premier-league", 87: "laliga", 54: "bundesliga", 55: "serie", 53: "ligue-1"}
# Competitions outside the leagues whose match ratings feed player ratings: big games show what
# rotation-heavy league seasons hide. FotMob ids. World Cup seasons are named by year ("2026").
EUROPE = {42: "champions-league", 73: "europa-league", 10216: "conference-league", 77: "world-cup"}
# Only these stat files are needed from them.
EUROPE_STATS = {"rating", "mins_played", "goals", "goal_assist"}
# Second divisions (added for Phase 12). Player pages are not fetched for these; see build_world.py.
SECOND_TIER = {48: "championship", 140: "laliga2", 146: "2-bundesliga", 86: "serie-b", 110: "ligue-2"}
# The next four top flights by UEFA ranking (added for the three European competitions), with player pages.
OTHER_TOP = {57: "eredivisie", 61: "liga-portugal", 71: "super-lig", 40: "first-division-a"}
# Seven more top flights (Scotland, Austria, Switzerland, Greece, Norway, the Czech Republic, Denmark), with player pages.
MORE_TOP = {64: "premiership", 38: "bundesliga", 69: "super-league", 135: "super-league-1", 59: "eliteserien", 122: "1-liga", 46: "superligaen"}

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
DELAY_SECONDS = 2.0

_session = requests.Session()
_session.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"})
_last_request = 0.0


def fetch(url: str, dest: Path, retries: int = 3) -> bool:
    """Download url to dest unless dest already exists. Returns True if the file is present afterwards."""
    global _last_request
    if dest.exists() and dest.stat().st_size > 0:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, retries + 1):
        wait = DELAY_SECONDS - (time.time() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.time()
        try:
            resp = _session.get(url, timeout=30)
        except requests.RequestException as exc:
            print(f"  error {exc!r} on {url} (attempt {attempt})", flush=True)
            time.sleep(5 * attempt)
            continue
        if resp.status_code == 200 and resp.content:
            dest.write_bytes(resp.content)
            return True
        print(f"  HTTP {resp.status_code} on {url} (attempt {attempt})", flush=True)
        if resp.status_code in (404, 410):
            return False
        time.sleep(10 * attempt)
    return False


def next_data(path: Path) -> dict:
    """Return pageProps from a saved FotMob HTML page."""
    import re

    html = path.read_text(encoding="utf-8")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        raise ValueError(f"no __NEXT_DATA__ in {path}")
    return json.loads(m.group(1))["props"]["pageProps"]


def fallback_entry(page_props: dict, prefix: str) -> dict:
    """FotMob pages keep the main object under pageProps.fallback['<prefix>-<id>']."""
    fb = page_props.get("fallback", {})
    for key, value in fb.items():
        if key.startswith(prefix):
            return value
    raise KeyError(f"no fallback entry starting with {prefix!r}")


def league_path(league_id: int) -> Path:
    return RAW / "leagues" / f"{league_id}.html"


def team_path(team_id: int) -> Path:
    return RAW / "teams" / f"{team_id}.html"


def player_path(player_id: int) -> Path:
    return RAW / "players" / f"{player_id}.html"


def fetch_leagues(leagues: dict[int, str] = LEAGUES) -> None:
    for lid, slug in leagues.items():
        ok = fetch(f"https://www.fotmob.com/leagues/{lid}/overview/{slug}", league_path(lid))
        print(f"league {lid}: {'ok' if ok else 'FAILED'}", flush=True)


def league_obj(league_id: int) -> dict:
    """League pages keep their data directly in pageProps (no fallback wrapper)."""
    props = next_data(league_path(league_id))
    if "table" in props:
        return props
    return fallback_entry(props, "league-")


def league_team_ids(league_id: int) -> list[int]:
    league = league_obj(league_id)
    table = league["table"][0]["data"]
    rows = table.get("table", {}).get("all") or []
    if not rows and "tables" in table:
        rows = table["tables"][0]["table"]["all"]
    return [int(r["id"]) for r in rows]


def fetch_teams(leagues: dict[int, str] = LEAGUES) -> None:
    for lid in leagues:
        for tid in league_team_ids(lid):
            ok = fetch(f"https://www.fotmob.com/teams/{tid}/squad/x", team_path(tid))
            print(f"team {tid}: {'ok' if ok else 'FAILED'}", flush=True)


def squad_player_ids(leagues: dict[int, str] = LEAGUES) -> list[int]:
    ids: list[int] = []
    for lid in leagues:
        for tid in league_team_ids(lid):
            p = team_path(tid)
            if not p.exists():
                continue
            team = fallback_entry(next_data(p), "team-")
            for group in team["squad"]["squad"]:
                if group.get("title") == "coach":
                    continue
                for m in group["members"]:
                    ids.append(int(m["id"]))
    return ids


def fetch_players(leagues: dict[int, str] = LEAGUES) -> None:
    ids = squad_player_ids(leagues)
    todo = [i for i in ids if not player_path(i).exists()]
    print(f"players: {len(ids)} in squads, {len(todo)} still to fetch", flush=True)
    failed = []
    for n, pid in enumerate(todo, 1):
        if not fetch(f"https://www.fotmob.com/players/{pid}/x", player_path(pid)):
            failed.append(pid)
        if n % 50 == 0:
            print(f"  {n}/{len(todo)} fetched, {len(failed)} failed", flush=True)
    name = "players_failed.json" if leagues is LEAGUES else "players_failed_more.json" if leagues is MORE_TOP else "players_failed_other.json"
    (RAW / name).write_text(json.dumps(failed))
    print(f"players done, {len(failed)} failed", flush=True)


def stat_links(league_id: int) -> dict[str, list[str]]:
    """Season name -> list of stat file relative paths for that league."""
    league = league_obj(league_id)
    links = league["stats"]["seasonStatLinks"]
    out: dict[str, list[str]] = {}
    for link in links:
        out.setdefault(link["Name"], []).append(link["RelativePath"])
    return out


def seasons_for(today: date) -> list[str]:
    """[current season, previous season] on `today`. A new season counts from 1 July, so the
    weekly refresh moves on by itself each summer (in 2026/27: ["2026/2027", "2025/2026"])."""
    y = today.year if today.month >= 7 else today.year - 1
    return [f"{y}/{y + 1}", f"{y - 1}/{y}"]


SEASONS = seasons_for(date.today())
# One more season back, for ratings as they stood at the start of the current season (a Start of
# Season save may only use what was known then: the last two completed seasons).
_y = int(SEASONS[1][:4]) - 1
HISTORY_SEASON = f"{_y}/{_y + 1}"


# Player-level stat files used by the rating model, plus three club-level files.
WANTED_STATS = {
    "goals", "goal_assist", "rating", "mins_played",
    "phys_ts", "phys_sprints_per_90", "phys_tdc_per_90",
    "expected_goals", "expected_goals_per_90", "expected_goalsontarget",
    "ontarget_scoring_att", "total_scoring_att",
    "accurate_pass", "big_chance_created", "total_att_assist", "accurate_long_balls", "lbp_total",
    "expected_assists_per_90", "won_contest",
    "defensive_contributions", "total_tackle", "interception", "effective_clearance",
    "outfielder_block", "ball_recovery", "poss_won_att_3rd",
    "clean_sheet", "_save_percentage", "saves", "_goals_prevented", "goals_conceded",
    "fouls", "yellow_card", "red_card",
    "squad_value_team", "rating_team", "home_attendance_team", "possession_percentage_team",
}


def stats_dir(league_id: int, season: str) -> Path:
    return RAW / "stats" / str(league_id) / season.replace("/", "-")


def fetch_stats(leagues: dict[int, str] = LEAGUES) -> None:
    for lid in leagues:
        links = stat_links(lid)
        for season in SEASONS + [HISTORY_SEASON]:
            # A calendar-year league (Norway) names its seasons by year: 2026 is filed as 2026/2027,
            # the game season it starts in.
            for rel in links.get(season) or links.get(season[:4], []):
                season_dir = stats_dir(lid, season)
                top = season_dir / "topstats.json"
                if not fetch(f"https://data.fotmob.com/{rel}", top):
                    print(f"  no topstats for {lid} {season}", flush=True)
                    continue
                data = json.loads(top.read_text(encoding="utf-8"))
                for cat in (data.get("TopLists") or []) + (data.get("ExtraTopLists") or []):
                    name, url = cat.get("StatName"), cat.get("StatLocation")
                    if name in WANTED_STATS and url:
                        fetch(url, season_dir / f"{name}.json")
                print(f"stats {lid} {season}: {len(list(season_dir.glob('*.json')))} files", flush=True)


def europe_seasons() -> list[str]:
    """Club seasons used for ratings, plus the World Cup played between the last two."""
    return SEASONS + [HISTORY_SEASON] + [SEASONS[1][-4:]]


def fetch_europe() -> None:
    """Match ratings and minutes from the Champions League, Europa League, Conference League and
    World Cup, same public pages and files as the league stats."""
    fetch_leagues(EUROPE)
    for lid in EUROPE:
        links = stat_links(lid)
        for season in europe_seasons():
            for rel in links.get(season, []):
                season_dir = stats_dir(lid, season)
                top = season_dir / "topstats.json"
                if not fetch(f"https://data.fotmob.com/{rel}", top):
                    continue
                data = json.loads(top.read_text(encoding="utf-8"))
                for cat in (data.get("TopLists") or []) + (data.get("ExtraTopLists") or []):
                    name, url = cat.get("StatName"), cat.get("StatLocation")
                    if name in EUROPE_STATS and url:
                        fetch(url, season_dir / f"{name}.json")
                print(f"europe {lid} {season}: {len(list(season_dir.glob('*.json')))} files", flush=True)


def guest_team_ids() -> list[int]:
    """Clubs in this season's Champions League, Europa League and Conference League that play in
    none of the game's leagues (Celtic, Olympiacos, Slavia...)."""
    home = {tid for lid in {**LEAGUES, **SECOND_TIER, **OTHER_TOP, **MORE_TOP} for tid in league_team_ids(lid)}
    out: list[int] = []
    for lid in (42, 73, 10216):
        league = league_obj(lid)
        for t in league["table"]:
            data = t["data"]
            groups = [data] if "table" in data else []
            groups += [g for g in data.get("tables") or []]
            for g in groups:
                for r in (g.get("table") or {}).get("all") or []:
                    tid = int(r["id"])
                    if tid not in home and tid not in out:
                        out.append(tid)
    return out


def europe_squad(team_id: int) -> list[int]:
    """Players of a club whose squad page lists nobody: those with minutes for it in this
    season's European competitions."""
    ids: list[int] = []
    for lid in (42, 73, 10216):
        path = stats_dir(lid, SEASONS[0]) / "mins_played.json"
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        for block in data.get("TopLists") or []:
            for row in block.get("StatList") or []:
                if row.get("TeamId") == team_id and int(row["ParticiantId"]) not in ids:
                    ids.append(int(row["ParticiantId"]))
    return ids


def fetch_guests() -> None:
    """Squad pages and player pages of the guest clubs."""
    tids = guest_team_ids()
    print(f"guest clubs: {len(tids)}", flush=True)
    for tid in tids:
        ok = fetch(f"https://www.fotmob.com/teams/{tid}/squad/x", team_path(tid))
        if not ok:
            print(f"team {tid}: FAILED", flush=True)
    ids: list[int] = []
    for tid in tids:
        if team_path(tid).exists():
            team = fallback_entry(next_data(team_path(tid)), "team-")
            groups = (team.get("squad") or {}).get("squad") or []
            if not groups:
                found = europe_squad(tid)
                print(f"team {tid}: no squad listed, {len(found)} players from the European stats", flush=True)
                ids += found
            for group in groups:
                if group.get("title") != "coach":
                    ids += [int(m["id"]) for m in group["members"]]
    todo = [i for i in ids if not player_path(i).exists()]
    print(f"guest players: {len(ids)} in squads, {len(todo)} still to fetch", flush=True)
    failed = []
    for n, pid in enumerate(todo, 1):
        if not fetch(f"https://www.fotmob.com/players/{pid}/x", player_path(pid)):
            failed.append(pid)
        if n % 50 == 0:
            print(f"  {n}/{len(todo)} fetched, {len(failed)} failed", flush=True)
    (RAW / "players_failed_guests.json").write_text(json.dumps(failed))
    print(f"guests done, {len(failed)} failed", flush=True)


if __name__ == "__main__":
    # python pipeline/fetch.py <leagues|teams|stats|players|all> [--second-tier]
    # --second-tier fetches the five second divisions instead (no player pages for them).
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    what = args[0] if args else "all"
    if what == "europe":
        fetch_europe()
        sys.exit(0)
    if what == "guests":
        fetch_guests()
        sys.exit(0)
    chosen = (SECOND_TIER if "--second-tier" in sys.argv else OTHER_TOP if "--other-top" in sys.argv
              else MORE_TOP if "--more-top" in sys.argv else LEAGUES)
    if what in ("leagues", "all"):
        fetch_leagues(chosen)
    if what in ("teams", "all"):
        fetch_teams(chosen)
    if what in ("stats", "all"):
        fetch_stats(chosen)
    if what in ("players", "all") and chosen is not SECOND_TIER:
        fetch_players(chosen)
