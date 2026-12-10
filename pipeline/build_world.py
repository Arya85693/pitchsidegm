"""
Build step: parse every saved file, run the rating model, and write public/data/world.json.

Usage (from the project root, after fetch.py):
    python pipeline/build_world.py            # writes public/data/world.json and prints checks
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import ratings as R  # noqa: E402
from fetch import LEAGUES, SECOND_TIER, SEASONS, team_path  # noqa: E402
from parse import (LEAGUE_META, all_team_ids, injury_until, load_stat_files, parse_league,  # noqa: E402
                   season_team_ids,
                   parse_player, parse_team)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "data" / "world.json"

# Command-line options:
#   --with-second-tier   also build the five second divisions (tier 2)
#   --out PATH           write somewhere else, e.g. public/data/world-next.json
WITH_SECOND_TIER = "--with-second-tier" in sys.argv
if "--out" in sys.argv:
    OUT = Path(sys.argv[sys.argv.index("--out") + 1]).resolve()

SNAPSHOT_DAY = date.today()
CURRENT, PREVIOUS = SEASONS  # "2026/2027", "2025/2026"
SEASON_WEIGHT = {CURRENT: 1.0, PREVIOUS: 0.7}  # last season counts a bit less than this one

FORMATIONS = {"4-3-3", "4-2-3-1", "4-4-2", "3-5-2", "3-4-3", "5-3-2", "4-1-4-1"}
FORMATION_ALIASES = {"4-4-1-1": "4-4-2", "4-1-2-1-2": "4-4-2", "3-4-2-1": "3-4-3", "3-4-1-2": "3-5-2",
                     "5-4-1": "5-3-2", "4-3-1-2": "4-4-2", "4-5-1": "4-1-4-1", "4-2-2-2": "4-4-2",
                     "3-1-4-2": "3-5-2", "4-3-2-1": "4-3-3", "5-2-3": "3-4-3"}



def hex_or(color: str | None, default: str) -> str:
    if color and color.startswith("#") and len(color) in (4, 7):
        return color.upper()
    return default


def readable_on(hex_color: str) -> str:
    """White or near-black text, whichever reads better on the club colour."""
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return "#111111" if lum > 0.6 else "#FFFFFF"


def make_abbrev(short_name: str, taken: set[str]) -> str:
    words = [w for w in short_name.replace("-", " ").replace(".", " ").split() if w]
    letters = "".join(ch for ch in short_name.upper() if ch.isalpha())
    candidates = []
    if len(words) >= 2:
        candidates.append((words[0][0] + words[1][:2]).upper())
        candidates.append((words[0][:2] + words[1][0]).upper())
    candidates.append(letters[:3])
    candidates += [letters[0] + letters[i] + letters[j] for i in range(1, len(letters))
                   for j in range(i + 1, len(letters))]
    for c in candidates:
        c = "".join(ch for ch in c if ch.isalpha())
        if len(c) == 3 and c not in taken:
            taken.add(c)
            return c
    return letters[:3]


def contract_expiry(contract_end: str | None, key: str, age: int) -> int:
    """Year the contract ends (30 June). Missing dates get a plausible deterministic guess."""
    if contract_end:
        y, m = int(contract_end[:4]), int(contract_end[5:7])
        return y if m <= 8 else y + 1
    years = 1 + int(abs(R.stable_noise(key, "contract", 1.0)) * 4)  # 1..4 years
    if age >= 32:
        years = 1
    return SNAPSHOT_DAY.year + (1 if SNAPSHOT_DAY.month >= 7 else 0) + years - 1


# Fitted (grid search) to 14 reported club revenues plus a ~58% median wage-to-revenue ratio.
LEAGUE_TV = {"eng1": 80e6, "esp1": 35e6, "ger1": 30e6, "ita1": 27.5e6, "fra1": 17.5e6,
             # Second tiers (Phase 12): central TV and solidarity money is a fraction of the top flight's.
             "eng2": 25e6, "esp2": 18e6, "ger2": 14e6, "ita2": 16e6, "fra2": 16e6}
# Second-tier sponsorship deals are smaller than the top-flight formula would give.
COMMERCIAL_FACTOR = {"eng2": 0.5, "esp2": 0.5, "ger2": 0.5, "ita2": 0.5, "fra2": 0.5}
TICKET = {"eng1": 60, "esp1": 40, "ger1": 40, "ita1": 40, "fra1": 40,
          "eng2": 30, "esp2": 15, "ger2": 20, "ita2": 15, "fra2": 12}
PARACHUTE = 45e6  # yearly Premier League parachute payment to a recently relegated Championship club


def club_revenue(league_id: str, reputation: int, capacity: int | None, parachute: bool = False) -> float:
    """Yearly revenue estimate (euros) = TV + commercial + matchday.

    TV:         league pot x (reputation / 75)^2: big clubs earn far more (merit, coverage, Europe)
    commercial: EUR 6m x e^((reputation - 60)/6.5): sponsorship grows exponentially with fame
                (reputation 60 -> 6m, 75 -> 60m, 90 -> 600m)
    matchday:   capacity x average ticket x 25 home matches, where the average ticket is
                EUR 60 in England and 40 elsewhere, scaled by reputation / 80 (small clubs charge less)
    second tiers: their own (smaller) TV pots and ticket prices, and commercial income x 0.5
    parachute:  + EUR 45m for Championship clubs relegated from the Premier League last season
    Phase 8 replaces this with published club revenues where they exist.
    """
    tv = LEAGUE_TV[league_id] * (reputation / 75) ** 2
    commercial = 6e6 * math.exp((reputation - 60) / 6.5) * COMMERCIAL_FACTOR.get(league_id, 1.0)
    matchday = (capacity or 30_000) * TICKET[league_id] * (reputation / 80) * 25
    return tv + commercial + matchday + (PARACHUTE if parachute else 0.0)


def default_tactics(formation: str | None, reputation: int) -> dict:
    # The game resets mentality and pressing from each club's rank inside its own league
    # (setLeagueTactics in src/engine/season.ts); these are only the snapshot's defaults.
    f = formation if formation in FORMATIONS else FORMATION_ALIASES.get(formation or "", "4-3-3")
    return {
        "formation": f,
        "mentality": "attacking" if reputation >= 80 else ("defensive" if reputation < 52 else "balanced"),
        "pressing": "high" if reputation >= 78 else "medium",
        "tempo": "normal",
        "width": "normal",
    }


def season_stats_entry(rows: dict, season: str, club_id: str, competition_id: str) -> dict | None:
    """Real league totals for one season, in the game's SeasonStats shape."""
    mins_row = rows.get("mins_played")
    if not mins_row:
        return None
    minutes = int(mins_row.get("value") or mins_row.get("minutes") or 0)
    apps = int(mins_row.get("matches") or 0)
    if apps == 0:
        return None

    def total(name: str) -> float:
        r = rows.get(name)
        return float(r["value"]) if r and r.get("value") is not None else 0.0

    def p90_total(name: str) -> float:
        r = rows.get(name)
        if not r or r.get("value") is None:
            return 0.0
        return float(r["value"]) * minutes / 90.0

    rating = rows.get("rating")
    avg = float(rating["value"]) if rating and rating.get("value") is not None else 6.6
    shots = p90_total("total_scoring_att")
    return {
        "season": season, "clubId": club_id, "competitionId": competition_id,
        "apps": apps, "starts": min(apps, int(round(minutes / 85))), "minutes": minutes,
        "goals": int(total("goals")), "assists": int(total("goal_assist")),
        "shots": int(round(shots)), "shotsOnTarget": int(round(p90_total("ontarget_scoring_att"))),
        "xg": round(total("expected_goals"), 2), "keyPasses": int(total("total_att_assist")),
        "tackles": int(round(p90_total("total_tackle"))), "interceptions": int(round(p90_total("interception"))),
        "saves": int(round(p90_total("saves"))), "cleanSheets": int(total("clean_sheet")),
        "yellow": int(total("yellow_card")), "red": int(total("red_card")),
        "ratingSum": round(avg * apps, 2),
    }


CACHE = Path(__file__).resolve().parent / "data" / "cache" / "player_details.json"


def parse_players_cached(pids: list[int]) -> dict[int, dict | None]:
    """Parsing ~2,500 one-megabyte pages takes minutes, so keep parsed results keyed by file size+mtime."""
    from fetch import player_path
    cache = {}
    if CACHE.exists():
        try:
            cache = json.loads(CACHE.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            cache = {}
    out: dict[int, dict | None] = {}
    for pid in pids:
        path = player_path(pid)
        if not path.exists():
            out[pid] = None
            continue
        st = path.stat()
        stamp = f"{st.st_size}:{int(st.st_mtime)}"
        hit = cache.get(str(pid))
        if hit and hit.get("stamp") == stamp:
            out[pid] = hit["data"]
        else:
            out[pid] = parse_player(pid)
            cache[str(pid)] = {"stamp": stamp, "data": out[pid]}
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache), encoding="utf-8")
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # player names have accents; Windows consoles default to cp1252
    today = SNAPSHOT_DAY
    print(f"snapshot day {today}")

    # ---------------- leagues, clubs, squads
    league_set = list(LEAGUES) + (list(SECOND_TIER) if WITH_SECOND_TIER else [])
    team_ids = all_team_ids(league_set)
    leagues_raw = {lid: parse_league(lid) for lid in league_set}
    teams_raw: dict[int, dict] = {}
    team_league: dict[int, int] = {}
    for lid, tids in team_ids.items():
        for tid in tids:
            if team_path(tid).exists():
                if tid in teams_raw:  # a club can't be in two leagues; keep the first (top tier)
                    continue
                teams_raw[tid] = parse_team(tid)
                team_league[tid] = lid
    print(f"leagues {len(leagues_raw)}, clubs {len(teams_raw)}")

    # ---------------- stats: (league, season) -> stat -> pid -> row ; then pid -> season -> rows
    stat_rows: dict[int, dict[str, dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))
    stat_league: dict[int, dict[str, int]] = defaultdict(dict)
    team_squad_value: dict[int, float] = {}
    for lid in LEAGUES:
        for season in SEASONS:
            files = load_stat_files(lid, season)
            for stat, rows in files.items():
                if stat.endswith("_team"):
                    if stat == "squad_value_team" and season == CURRENT:
                        for tid, row in rows.items():
                            team_squad_value[tid] = float(row["value"] or 0)
                    continue
                for pid, row in rows.items():
                    stat_rows[pid][season][stat] = row
                    stat_league[pid][season] = lid

    # Second-tier stat files are kept apart so top-tier players are rated exactly as before.
    # Second-tier players use whichever league (top or second tier) gave them more minutes per season.
    t2_rows: dict[int, dict[str, dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))
    t2_league: dict[int, dict[str, int]] = defaultdict(dict)
    if WITH_SECOND_TIER:
        for lid in SECOND_TIER:
            for season in SEASONS:
                for stat, rows in load_stat_files(lid, season).items():
                    if stat.endswith("_team"):
                        continue
                    for pid, row in rows.items():
                        t2_rows[pid][season][stat] = row
                        t2_league[pid][season] = lid

    def season_minutes(rows: dict | None) -> float:
        return max((float(r.get("minutes") or 0) for r in (rows or {}).values()), default=0.0)

    def player_stats(pid: int, tid: int) -> tuple[dict[str, dict], dict[str, int]]:
        """season -> stat rows, season -> FotMob league id, for one player."""
        rows = dict(stat_rows.get(pid, {}))
        lgs = dict(stat_league.get(pid, {}))
        if LEAGUE_META[team_league[tid]]["tier"] == 1:
            return rows, lgs
        for season in SEASONS:
            r2 = t2_rows.get(pid, {}).get(season)
            if r2 and season_minutes(r2) > season_minutes(rows.get(season)):
                rows[season] = r2
                lgs[season] = t2_league[pid][season]
        return rows, lgs

    # ---------------- players: collect squad members (dedupe; a player may appear twice on loan)
    members: dict[int, tuple[dict, int]] = {}
    for tid, team in teams_raw.items():
        for m in team["members"]:
            members.setdefault(m["fotmobId"], (m, tid))
    is_top = {pid: LEAGUE_META[team_league[tid]]["tier"] == 1 for pid, (m, tid) in members.items()}
    # Player pages exist only for top-tier squads; second-tier players use squad-page data only.
    details = parse_players_cached([pid for pid in members if is_top[pid]])
    missing_details = [pid for pid, d in details.items() if d is None]
    print(f"players {len(members)} ({sum(is_top.values())} top tier), "
          f"top-tier players without player page {len(missing_details)}")

    # ---------------- club squad values and reputations
    squad_value: dict[int, float] = defaultdict(float)
    for pid, (m, tid) in members.items():
        squad_value[tid] += m["value"] or 0
    club_rep: dict[int, int] = {}
    for tid in teams_raw:
        league_id = LEAGUE_META[team_league[tid]]["id"]
        club_rep[tid] = R.club_reputation(squad_value[tid], league_id)

    # ---------------- percentile pools
    pcts = R.Percentiles()
    profiles: dict[int, tuple[dict, float, float | None]] = {}
    for pid, (m, tid) in members.items():
        d = details.get(pid) or {}
        age = m.get("age") or 25
        seasons = []
        rows_by_season, _ = player_stats(pid, tid)
        for season in SEASONS:
            rows = rows_by_season.get(season)
            if rows:
                seasons.append((rows, SEASON_WEIGHT[season]))
        prof, minutes, rating = R.per90_profile(seasons, m.get("height"), age, d.get("traits") or {})
        profiles[pid] = (prof, minutes, rating)

    # Possession: a team's share of the ball, estimated from its players' pass volume against its
    # league's average. Per-90 counts are then adjusted: defenders at dominant teams get few
    # chances to tackle, and passers at possession teams pile up passes (see ratings.possession_adjust).
    team_passes: dict[int, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for pid, (m, tid) in members.items():
        prof, minutes, _ = profiles[pid]
        if prof.get("passes_p90") is not None and minutes > 0:
            team_passes[tid][0] += prof["passes_p90"] * minutes
            team_passes[tid][1] += minutes
    per_team = {tid: 11 * a / b for tid, (a, b) in team_passes.items() if b > 0}
    league_mean: dict[int, float] = {}
    for lid in set(team_league.values()):
        vals = [v for tid, v in per_team.items() if team_league[tid] == lid]
        if vals:
            league_mean[lid] = sum(vals) / len(vals)
    possession = {tid: R.possession_share(per_team[tid], league_mean[team_league[tid]]) for tid in per_team}
    for pid, (m, tid) in members.items():
        R.possession_adjust(profiles[pid][0], possession.get(tid, 0.5))

    for pid, (m, tid) in members.items():
        d = details.get(pid) or {}
        prof, minutes, rating = profiles[pid]
        if not is_top[pid]:
            continue  # comparison pools are built from top-tier players only, so tier 1 is unchanged
        positions = (d.get("positions") or m["positions"]) if d else m["positions"]
        group = R.GROUP[positions[0]]
        if minutes >= 450:
            for key, val in prof.items():
                if key in R.BODY_KEYS:
                    continue
                pcts.add(group, key, val)
        for key in R.BODY_KEYS:
            pcts.add("ALL", key, prof.get(key))
    pcts.freeze()

    # ---------------- published top speeds (outside England): matched by name and league, or by
    # name alone when one player in the world has it and one list has him (moved since).
    listed = R.load_top_speeds()
    name_count = Counter(R.speed_name(m["name"]) for m, _ in members.values())
    by_name: dict[str, list] = defaultdict(list)
    for (nk, _lg), val in listed.items():
        by_name[nk].append(val)
    matched_speed = 0
    for pid, (m, tid) in members.items():
        prof = profiles[pid][0]
        if prof.get("top_speed"):
            continue  # Premier League tracking already there
        nk = R.speed_name(m["name"])
        hit = listed.get((nk, LEAGUE_META[team_league[tid]]["id"]))
        if hit is None and name_count[nk] == 1 and len(by_name.get(nk, [])) == 1:
            hit = by_name[nk][0]
        if hit:
            prof["listed_speed"], prof["listed_speed_trust"] = hit
            matched_speed += 1
    print(f"published top speeds matched: {matched_speed} of {len(by_name)} listed players")

    # ---------------- players
    players = []
    for pid, (m, tid) in members.items():
        d = details.get(pid) or {}
        key = f"p{pid}"
        league_id = LEAGUE_META[team_league[tid]]["id"]
        age = m.get("age") or 25
        positions = [p for p in (d.get("positions") or [])] or m["positions"]
        # Keep squad-page positions that the player page did not list (secondary roles).
        for p in m["positions"]:
            if p not in positions:
                positions.append(p)
        positions = positions[:3]
        prof, minutes, rating = profiles[pid]

        # League of the performance signal: weight by where the minutes were played.
        perf_leagues = player_stats(pid, tid)[1]
        perf_league_id = LEAGUE_META[perf_leagues.get(CURRENT, perf_leagues.get(PREVIOUS, team_league[tid]))]["id"]
        v_level = R.value_level(m["value"] or 0, age, league_id)
        p_level = R.perf_level(rating, minutes, perf_league_id)
        level = R.blend_level(v_level, p_level, minutes)
        level = R.stretch_level(R.clamp(level, 40, 93))

        group = R.GROUP[positions[0]]
        pct = R.attribute_percentiles(group, prof, pcts, minutes)
        if EXPLAIN and EXPLAIN.lower() in m["name"].lower():
            explain_player(m, age, league_id, perf_league_id, prof, minutes, rating, v_level, p_level, level,
                           positions, pct, key)
        if DUMP is not None:
            DUMP.append({"name": m["name"], "key": key, "pos": positions[0], "age": age, "league": league_id,
                         "level": level, "minutes": minutes, "prof": prof, "pct": pct})
        pace = R.pace_rating(positions[0], age, prof, minutes)
        attrs = R.build_attributes(level, positions[0], pct, key, pace)
        ovr = R.overall_at(attrs, positions[0])

        years_at_club = 0.0
        joined = d.get("joined")
        if joined:
            try:
                years_at_club = (today - date.fromisoformat(joined)).days / 365.25
            except ValueError:
                joined = None
        if not joined and not is_top[pid]:
            # Second tier (no player page): deterministic estimate of 0-4 years at the club.
            years_back = int(abs(R.stable_noise(key, "joined", 1.0)) * 5)
            joined = f"{today.year - years_back - (0 if today.month >= 7 else 1)}-07-01"
            years_at_club = (today - date.fromisoformat(joined)).days / 365.25
        if not joined:
            joined = f"{today.year - 1}-07-01"
            years_at_club = 1.5

        is_captain = bool(d.get("captain")) or teams_raw[tid].get("captainId") == pid
        pers = R.personality(key, years_at_club, bool(d.get("academy")), is_captain,
                             int(d.get("appsForClub") or 0), age, ovr, club_rep[tid] * 0.42 + 42)
        wage = R.weekly_wage(m["value"] or 0, age, league_id, club_rep[tid], ovr,
                              is_gk=positions[0] == "GK", key=key)

        injury = None
        if m.get("injury"):
            desc = d.get("injuryDesc") or "Injury"
            ret = d.get("injuryReturn") or (m["injury"] or {}).get("expectedReturn")
            injury = {"description": desc, "until": injury_until(ret, today)}

        stats = []
        rows_by_season, lg_by_season = player_stats(pid, tid)
        for season in SEASONS:
            rows = rows_by_season.get(season)
            lg = lg_by_season.get(season)
            if rows and lg:
                # FotMob stat rows carry the team the minutes were played for.
                row_team = next((r.get("teamId") for r in rows.values() if r.get("teamId")), tid)
                entry = season_stats_entry(rows, season, f"c{row_team}", LEAGUE_META[lg]["id"])
                if entry:
                    stats.append(entry)

        players.append({
            "id": key,
            "name": m["name"],
            "birthDate": m.get("dateOfBirth") or f"{today.year - age}-01-01",
            "nationality": m.get("ccode") or "",
            "nationalityName": m.get("cname") or "",
            "height": m.get("height"),
            "positions": positions,
            "clubId": f"c{tid}",
            "shirtNumber": m.get("shirtNumber"),
            "attrs": attrs,
            "potential": R.potential(ovr, age, v_level, key),
            "personality": pers,
            "contract": {"wage": wage, "expires": contract_expiry(d.get("contractEnd"), key, age)},
            "value": int(m["value"] or 0),
            "injury": injury,
            "morale": 65,
            "condition": 95,
            "joined": joined,
            "academy": bool(d.get("academy")),
            "captain": is_captain,
            "generated": False,
            "loanFrom": None,
            "transferStatus": "none",
            "stats": stats,
            "source": {"fotmobId": pid, "realRating": round(rating, 2) if rating else None,
                       "realMinutes": int(minutes) if minutes else None},
            "_overall": round(ovr, 1),  # debug only, removed before writing
            "_level": {"value": round(v_level, 1), "perf": None if p_level is None else round(p_level, 1)},
        })

    # ---------------- clubs and leagues
    # Championship clubs that were in the Premier League last season receive parachute payments.
    parachute_clubs = {tid for tid in season_team_ids(47, PREVIOUS)
                       if tid in team_league and LEAGUE_META[team_league[tid]]["id"] == "eng2"}
    clubs = []
    leagues = []
    adjustments: dict[str, int] = {}
    tables: dict[str, list] = {}
    fixtures = []
    for lid, L in leagues_raw.items():
        meta = LEAGUE_META[lid]
        taken: set[str] = set()
        club_ids = []
        for row in L["table"]:
            tid = row["fotmobId"]
            t = teams_raw.get(tid)
            if t is None:
                continue
            cid = f"c{tid}"
            club_ids.append(cid)
            primary = hex_or(t["color"], "#444444")
            rep = club_rep[tid]
            wage_bill = sum(p["contract"]["wage"] for p in players if p["clubId"] == cid)
            sv = squad_value[tid]
            # No club starts the save spending more than 85% of its income on wages.
            revenue = max(club_revenue(meta["id"], rep, t["capacity"], parachute=tid in parachute_clubs),
                          wage_bill * 52 / 0.85)
            clubs.append({
                "id": cid,
                "name": t["name"],
                "shortName": t["shortName"],
                "abbrev": make_abbrev(t["shortName"], taken),
                "leagueId": meta["id"],
                "country": meta["country"],
                "colors": {"primary": primary, "secondary": readable_on(primary)},
                "badgeUrl": f"https://images.fotmob.com/image_resources/logo/teamlogo/{tid}.png",
                "stadium": t["stadium"],
                "capacity": t["capacity"],
                "reputation": rep,
                "finances": {
                    "balance": int(round(revenue * 0.15, -5)),
                    "transferBudget": int(round(max(2e6, sv * 0.10), -5)),
                    "wageBudget": int(round(wage_bill * 1.05, -3)),
                    "revenueBase": int(round(revenue, -5)),
                },
                "tactics": default_tactics(t["formation"], rep),
                "managerName": t["coach"],
                "pointsAdjustment": 0,
                "transferBanUntil": None,
                "source": {"fotmobId": tid},
            })
            ded = row.get("deduction")
            if ded:
                try:
                    pts = -abs(int(ded if not isinstance(ded, dict) else ded.get("points", 0)))
                except (TypeError, ValueError):
                    pts = 0
                if pts:
                    adjustments[cid] = pts
        leagues.append({
            "id": meta["id"], "name": L["name"], "shortName": meta["short"], "country": meta["country"],
            "tier": meta["tier"], "clubIds": club_ids, "europe": L["europe"], "relegation": L["relegation"],
            "source": {"fotmobId": lid},
        })
        tables[meta["id"]] = [{
            "clubId": f"c{r['fotmobId']}", "played": r["played"], "won": r["won"], "drawn": r["drawn"],
            "lost": r["lost"], "goalsFor": r["goalsFor"], "goalsAgainst": r["goalsAgainst"], "points": r["points"],
        } for r in L["table"]]
        for f in L["fixtures"]:
            fixtures.append({
                "id": f"f{f['fotmobId']}", "competitionId": meta["id"], "season": CURRENT,
                "round": f["round"], "date": f["utcTime"][:10],
                "homeId": f"c{f['homeFotmobId']}", "awayId": f"c{f['awayFotmobId']}",
                "result": f["result"], "real": f["result"] is not None,
            })
    fixtures.sort(key=lambda f: (f["date"], f["competitionId"], f["id"]))

    # ---------------- checks
    print_checks(players, clubs)

    for p in players:
        p.pop("_overall", None)
        p.pop("_level", None)
        # Size: `source` is optional and fully duplicated (fotmobId is in the id, rating and minutes
        # are in `stats`), so second-tier players leave it out. Top-tier players keep it unchanged.
        if not is_top[int(p["id"][1:])]:
            p.pop("source", None)

    world = {
        "version": today.isoformat(),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "season": CURRENT,
        "seasonStart": fixtures[0]["date"],
        "seasonEnd": fixtures[-1]["date"],
        "leagues": leagues,
        "clubs": clubs,
        "players": players,
        "fixtures": fixtures,
        "tables": tables,
        "adjustments": adjustments,
    }
    if DUMP is not None:
        Path(sys.argv[sys.argv.index("--dump") + 1]).write_text(json.dumps(DUMP), encoding="utf-8")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(world, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    size = OUT.stat().st_size / 1e6
    print(f"\nwrote {OUT} ({size:.2f} MB): {len(leagues)} leagues, {len(clubs)} clubs, "
          f"{len(players)} players, {len(fixtures)} fixtures")


EXPLAIN = sys.argv[sys.argv.index("--explain") + 1] if "--explain" in sys.argv else None
# --dump PATH: write every player's level, raw profile and percentiles (for fitting the rating model).
DUMP: list | None = [] if "--dump" in sys.argv else None


def explain_player(m, age, league_id, perf_league_id, prof, minutes, rating, v_level, p_level, level,
                   positions, pct, key) -> None:
    """Print every intermediate number for one player (used for the worked example in the report)."""
    print(f"\n---- explain {m['name']} ({positions[0]}, age {age}, {league_id})")
    print(f"market value EUR {m['value']:,}; value level = {v_level:.2f}")
    print(f"minutes (season-weighted) = {minutes:.0f}; FotMob rating = {rating}; perf level = {p_level}")
    w = 0.6 * minutes / (minutes + 900) if p_level is not None else 0
    print(f"performance weight = {w:.3f}; blended level = {level:.2f}")
    print("raw per-90 profile:", {k: (round(v, 3) if isinstance(v, float) else v) for k, v in prof.items()})
    print("attribute percentiles (after shrinkage):", {k: round(v, 3) for k, v in pct.items()})
    pace = R.pace_rating(positions[0], age, prof, minutes)
    print(f"top speed measured {prof.get('top_speed')}, listed {prof.get('listed_speed')}, estimated "
          f"{R.estimated_speed(positions[0], age, prof.get('height'), prof.get('dribbles')):.1f} km/h; pace {pace:.1f}")
    before = {a: round(v, 1) for a, v in R.raw_attributes(level, positions[0], pct, key, pace).items()}
    print("before shift (anchor + baselines + shape):", before)
    final = R.build_attributes(level, positions[0], pct, key, pace)
    print("final attributes:", final, "overall", round(R.overall_at(final, positions[0]), 2))


def print_checks(players: list[dict], clubs: list[dict]) -> None:
    club_name = {c["id"]: c["shortName"] for c in clubs}
    club_league = {c["id"]: c["leagueId"] for c in clubs}
    by_league: dict[str, list[dict]] = defaultdict(list)
    for p in players:
        by_league[club_league.get(p["clubId"], "?")].append(p)
    for lg, ps in by_league.items():
        ps.sort(key=lambda p: -p["_overall"])
        print(f"\n== {lg}: top 10")
        for p in ps[:10]:
            print(f"  {p['_overall']:5.1f} pot {p['potential']:2d}  {p['positions'][0]:3s} "
                  f"{p['name'][:26]:26s} {club_name.get(p['clubId'], ''):16s} "
                  f"value {p['value'] / 1e6:6.1f}m  lv {p['_level']}")
    ovr = sorted(p["_overall"] for p in players)
    n = len(ovr)
    print(f"\noverall distribution: min {ovr[0]:.0f}, p10 {ovr[n // 10]:.0f}, median {ovr[n // 2]:.0f}, "
          f"p90 {ovr[9 * n // 10]:.0f}, max {ovr[-1]:.0f}")
    # Typical starters: each club's best 11 by overall.
    for lg in sorted(by_league):
        clubs_in = [c for c in clubs if c["leagueId"] == lg]
        xi = []
        for c in clubs_in:
            squad = sorted((p["_overall"] for p in players if p["clubId"] == c["id"]), reverse=True)[:11]
            if squad:
                xi.append((sum(squad) / len(squad), c["shortName"]))
        xi.sort(reverse=True)
        if xi:
            print(f"{lg}: best-XI average top {xi[0][0]:.1f} ({xi[0][1]}), "
                  f"median {xi[len(xi) // 2][0]:.1f}, bottom {xi[-1][0]:.1f} ({xi[-1][1]})")
    # Wages: median weekly wage per overall band, and club wage bills vs revenue.
    print("\nmedian weekly wage by overall band (EUR k):")
    for lg in sorted(by_league):
        row = []
        for lo in (60, 65, 70, 75, 80, 85):
            ws = sorted(p["contract"]["wage"] for p in by_league[lg] if lo <= p["_overall"] < lo + 5)
            row.append(f"{lo}-{lo + 5}: {ws[len(ws) // 2] / 1000:.0f}" if ws else f"{lo}-{lo + 5}: -")
        print(f"  {lg}: " + ", ".join(row))
    ratios = []
    for c in clubs:
        bill = sum(p["contract"]["wage"] for p in players if p["clubId"] == c["id"]) * 52
        ratios.append(bill / c["finances"]["revenueBase"])
        if c["shortName"] in ("Real Madrid", "Arsenal", "Le Havre", "Man City", "Bayern München", "Inter", "PSG",
                              "Coventry", "Lecce"):
            print(f"  {c['shortName']:16s} wage bill EUR {bill / 1e6:5.0f}M/yr, revenue {c['finances']['revenueBase'] / 1e6:5.0f}M,"
                  f" ratio {bill / c['finances']['revenueBase']:.0%}")
    ratios.sort()
    print(f"  wage/revenue ratio: median {ratios[len(ratios) // 2]:.0%}, min {ratios[0]:.0%}, max {ratios[-1]:.0%}")
    print("revenue by league (EUR M/yr): min / median / max")
    for lg in sorted({c["leagueId"] for c in clubs}):
        revs = sorted(c["finances"]["revenueBase"] / 1e6 for c in clubs if c["leagueId"] == lg)
        print(f"  {lg}: {revs[0]:.0f} / {revs[len(revs) // 2]:.0f} / {revs[-1]:.0f}")
    gk = [p for p in players if p["positions"][0] == "GK"]
    print(f"goalkeepers {len(gk)}; positions {Counter(p['positions'][0] for p in players).most_common()}")


if __name__ == "__main__":
    main()
