"""
Build step: parse every saved file, run the rating model, and write public/data/world.json.

Usage (from the project root, after fetch.py):
    python pipeline/build_world.py            # writes public/data/world.json and prints checks
"""
from __future__ import annotations

import json
import math
import re
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import academy as A  # noqa: E402
import youth as Y  # noqa: E402
import injury_history as IH  # noqa: E402
import legacy as LG  # noqa: E402
import rotation as RT  # noqa: E402
import ratings as R  # noqa: E402
from fetch import (EUROPE, HISTORY_SEASON, LEAGUES, MORE_TOP, OTHER_TOP, SECOND_TIER, SEASONS, europe_seasons,  # noqa: E402
                   europe_squad, guest_team_ids, team_path)
import club_colours as CC  # noqa: E402
import europe as EU  # noqa: E402
import managers as MG  # noqa: E402
from parse import (LEAGUE_META, all_team_ids, injury_until, load_stat_files, parse_league,  # noqa: E402
                   season_team_ids,
                   member_from_page, parse_player, parse_team)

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
# The guest clubs' place in team_league: no FotMob league, the game's "eur" league.
GUEST = 0
LEAGUE_META[GUEST] = {"id": "eur", "name": "Rest of Europe", "short": "Europe", "country": "EUR", "tier": 1}
GUEST_MINUTES_PER_APP = 70.0  # a guest's league minutes when his page gives only appearances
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


SECOND_COLOURS = CC.load()


def second_colour(cid: str, primary: str) -> str:
    """The club's real second colour (club_colours.py), or white/near-black against the main one."""
    got = SECOND_COLOURS.get(cid)
    return got["secondary"] if got else readable_on(primary)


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
             "eng2": 25e6, "esp2": 18e6, "ger2": 14e6, "ita2": 16e6, "fra2": 16e6,
             # The four other leagues: TV deals of about EUR 90-180m a season (see the engine's LEAGUE_ECONOMY).
             "ned1": 10e6, "por1": 12e6, "tur1": 10e6, "bel1": 6e6,
             # The seven added last, from their TV deals (UEFA's February 2026 club finance report and
             # the deals' press figures): Scotland ~EUR 42m, Austria 34m, Switzerland ~34m, Greece 33m
             # (sold club by club), Norway ~41m, Czechia 17m plus a 10m title sponsor, Denmark ~60m.
             "sco1": 3.0e6, "aut1": 2.4e6, "sui1": 2.4e6, "gre1": 2.4e6, "nor1": 2.5e6, "cze1": 1.6e6, "den1": 3.6e6}
# Second-tier sponsorship deals are smaller than the top-flight formula would give.
COMMERCIAL_FACTOR = {"eng2": 0.5, "esp2": 0.5, "ger2": 0.5, "ita2": 0.5, "fra2": 0.5}
TICKET = {"eng1": 60, "esp1": 40, "ger1": 40, "ita1": 40, "fra1": 40,
          "eng2": 30, "esp2": 15, "ger2": 20, "ita2": 15, "fra2": 12,
          "ned1": 30, "por1": 20, "tur1": 20, "bel1": 25,
          "sco1": 30, "aut1": 20, "sui1": 30, "gre1": 18, "nor1": 25, "cze1": 10, "den1": 22}
# Real club accounts (revenue without player sales, its split, staff costs), euros a year: see
# club_finances.json's own notes for sources. The engine fits each club's income to them when a
# save starts (finance.ts calibrateToReal); here they set the players' wages.
FINANCES_FILE = Path(__file__).resolve().parent / "data" / "club_finances.json"
# First-team players' share of a club's staff costs (the rest: coaches, staff, academy, reserves).
PLAYER_SHARE_OF_STAFF = 0.78


# Each club's owners (club_finances.py balance; the file also keeps the published cash and debt).
BALANCE_FILE = Path(__file__).resolve().parent / "data" / "club_balance.json"


def load_balances() -> dict[str, dict]:
    if not BALANCE_FILE.exists():
        return {}
    return {c["id"]: c for c in json.loads(BALANCE_FILE.read_text(encoding="utf-8"))["clubs"]}


# Each league's total club revenue and staff costs (Deloitte, UEFA, the leagues' reports).
LEAGUE_FINANCES_FILE = Path(__file__).resolve().parent / "data" / "league_finances.json"


def load_real_finances() -> dict[str, dict]:
    """Club accounts by club id. Accounts from a season the club spent in another division are
    left out: they describe a different club's income."""
    if not FINANCES_FILE.exists():
        return {}
    data = json.loads(FINANCES_FILE.read_text(encoding="utf-8"))
    return {c["id"]: c for c in data["clubs"]
            if not c.get("setAside") and (c.get("revenue") or c.get("wages") or c.get("playerWages"))}


def load_league_finances() -> dict[str, dict]:
    if not LEAGUE_FINANCES_FILE.exists():
        return {}
    return {l["league"]: l for l in json.loads(LEAGUE_FINANCES_FILE.read_text(encoding="utf-8"))["leagues"]}


def first_team_bill(acc: dict | None) -> float | None:
    """A club's first-team wage bill from its accounts: the published players' wages where
    there are some, otherwise its staff costs times PLAYER_SHARE_OF_STAFF."""
    if not acc:
        return None
    if acc.get("playerWages"):
        return acc["playerWages"]
    return acc["wages"] * PLAYER_SHARE_OF_STAFF if acc.get("wages") else None


# Share of a loanee's wage the borrowing club pays (real loan terms aren't published), as the game
# asks (src/engine/transfers/loans.ts): half from a bigger club, which wants him playing elsewhere
# and pays the rest (minShareListed), three quarters otherwise (minShareOther).
LOAN_WAGE_SHARE = {"bigger": 0.5, "other": 0.75}


def wage_paid(p: dict, cid: str) -> float:
    """What a club pays of a player's weekly wage: all of it, or its share while he is on loan."""
    w = p["contract"]["wage"]
    if p.get("loanFrom"):
        share = p["loan"]["wageShare"]
        return w * share if p["clubId"] == cid else w * (1 - share) if p["loanFrom"] == cid else 0.0
    return w if p["clubId"] == cid else 0.0


def team_loan(team: dict, pid: int, tid: int, today: date, game_teams: set[int]) -> tuple[int, str | None, str | None] | None:
    """A player on loan at club `tid` from a club in the game's leagues, from the club's transfers
    (every club's page has them, second divisions included): the parent club, the loan's last day
    and its first. A loan to or from a club outside the game's leagues stays out."""
    if tid not in game_teams:
        return None
    day = today.isoformat()
    now = [e for e in team.get("loansIn") or [] if e["playerId"] == pid and (e["fromDate"] or "") <= day
           and (e["toDate"] is None or e["toDate"] >= day)]
    if not now:
        return None
    e = max(now, key=lambda x: x["fromDate"] or "")
    if e["fromClubId"] == tid or e["fromClubId"] not in game_teams:
        return None
    return e["fromClubId"], e["toDate"], e["fromDate"]


def real_loan(d: dict, tid: int, today: date, game_teams: set[int]) -> tuple[int, str | None] | None:
    """A player on loan at club `tid` (his FotMob page says so) from a club in the game's leagues:
    the parent club, and the day before he goes back when his career lists the return (FotMob shows
    it as a spell at the parent starting after the loan). Otherwise the parent is the club he was
    at before. A loan to or from a club outside the game's leagues stays out: he is just that
    club's player, as before."""
    if not d or not d.get("onLoan") or d.get("teamId") != tid or tid not in game_teams:
        return None
    clubs = d.get("seniorClubs") or []
    parent, until = None, None
    for _, team, start in clubs:
        if team != tid and start and start > today.isoformat():
            parent, until = team, (date.fromisoformat(start) - timedelta(days=1)).isoformat()
            break
    if parent is None:
        seen = False
        for _, team, _start in clubs:
            if team == tid and not seen:
                seen = True
            elif seen and team != tid:
                parent = team
                break
    if parent is None or parent == tid or parent not in game_teams:
        return None
    return parent, until


def fit_wages_to_accounts(players: list[dict], club_league: dict[str, str], real: dict[str, dict],
                          league_totals: dict[str, dict] | None = None) -> dict[str, float]:
    """Scale each club's modelled wages so its first-team bill matches its accounts. Where more
    than a third of a league's clubs publish nothing, they share what is left of the league's
    published staff costs, in proportion to their modelled bills: in Turkey or Greece the giants
    publish and the small clubs pay far less. Otherwise (or where nothing is left: the league's
    total is from an older season than the clubs' accounts) they take the published clubs' median
    factor, or none where fewer than three clubs publish. Returns the factor per club."""
    bills: dict[str, float] = defaultdict(float)
    for p in players:
        bills[p["clubId"]] += wage_paid(p, p["clubId"]) * 52
        if p.get("loanFrom"):
            bills[p["loanFrom"]] += wage_paid(p, p["loanFrom"]) * 52
    factor: dict[str, float] = {}
    by_league: dict[str, list[float]] = defaultdict(list)
    for cid, bill in bills.items():
        target = first_team_bill(real.get(cid))
        if target and bill > 0:
            factor[cid] = min(5.0, max(0.25, target / bill))
            by_league[club_league.get(cid, "")].append(factor[cid])
    unknown: dict[str, list[str]] = defaultdict(list)
    for cid in bills:
        if cid not in factor:
            unknown[club_league.get(cid, "")].append(cid)
    for lg, cids in unknown.items():
        fs = sorted(by_league.get(lg, []))
        median = fs[len(fs) // 2] if len(fs) >= 3 else None
        f = median if median is not None else 1.0
        total = (league_totals or {}).get(lg, {}).get("wages")
        in_league = [c for c in bills if club_league.get(c) == lg]
        if total and len(cids) > len(in_league) / 3:
            known = sum(bills[c] * factor[c] for c in in_league if c in factor)
            rest = sum(bills[c] for c in cids)
            g = (total * PLAYER_SHARE_OF_STAFF - known) / rest if rest > 0 else 0
            if g > 0:
                f = min(5.0, max(0.25, g))
        for cid in cids:
            factor[cid] = f
    for p in players:
        # A loanee's contract is with his parent club, so its accounts set his wage.
        f = factor.get(p.get("loanFrom") or p["clubId"], 1.0)
        if f != 1.0:
            p["contract"]["wage"] = int(round(min(R.WAGE_CAP, max(500, p["contract"]["wage"] * f)) / 500) * 500)
    return factor


STATS_DIR = Path(__file__).resolve().parent / "data" / "raw" / "stats"


def real_attendances(min_games: int = 5) -> dict[int, int]:
    """Each club's average home league crowd (FotMob), from the latest season with at least
    `min_games` home games, in whichever of our leagues it played."""
    best: dict[int, tuple[str, int]] = {}
    for f in STATS_DIR.glob("*/*/home_attendance_team.json"):
        season = f.parent.name
        try:
            doc = json.loads(f.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        for tl in doc.get("TopLists") or []:
            for r in tl.get("StatList") or []:
                tid, avg, n = r.get("TeamId"), r.get("StatValue"), r.get("StatValueCount") or 0
                if tid and avg and n >= min_games and (tid not in best or season > best[tid][0]):
                    best[int(tid)] = (season, int(round(avg)))
    return {t: a for t, (_, a) in best.items()}


# Leagues whose season is the calendar year (the engine's formats.ts).
CALENDAR_YEAR = {"nor1"}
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
PARSE_VERSION = 4  # bump when parse_player gains fields, so cached results are re-parsed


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
        stamp = f"{st.st_size}:{int(st.st_mtime)}:{PARSE_VERSION}"
        hit = cache.get(str(pid))
        if hit and hit.get("stamp") == stamp:
            out[pid] = hit["data"]
        else:
            out[pid] = parse_player(pid)
            cache[str(pid)] = {"stamp": stamp, "data": out[pid]}
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache), encoding="utf-8")
    return out


def guest_performance(d: dict, season_weight: dict[str, float]) -> tuple[float | None, float]:
    """A guest player's league rating and (season-weighted) minutes from his own page: FotMob's
    average rating in his league each season, over his minutes there (this season's from the
    page's main league, earlier ones from appearances)."""
    def club_season(name: str | None) -> str | None:
        # Calendar-year leagues (Norway, Sweden...) name a season "2026": it counts as 2026/2027.
        return f"{name}/{int(name) + 1}" if name and name.isdigit() else name

    by_season: dict[str, tuple] = {}
    for season, lg, rating, apps in d.get("leagueSeasons") or []:
        season = club_season(season)
        if season not in by_season or apps > by_season[season][2]:
            by_season[season] = (lg, rating, apps)
    main = d.get("mainLeague") or {}
    num = den = 0.0
    for season, w in season_weight.items():
        if season not in by_season:
            continue
        lg, rating, apps = by_season[season]
        mins = (main["minutes"] if club_season(main.get("season")) == season and main.get("leagueId") == lg and main.get("minutes")
                else apps * GUEST_MINUTES_PER_APP)
        num += rating * mins * w
        den += mins * w
    return (num / den, den) if den > 0 else (None, 0.0)


def place_guests(teams_raw: dict[int, dict], team_league: dict[int, int], squads: dict[int, list[int]],
                 live: dict[int, dict], at_start: dict[int, dict]) -> None:
    """Put each country's guest clubs on the line from ClubElo strength to squad level that the
    game's top flights follow: their players' ratings say who is better than whom inside a club,
    the line says how good the club is. One shift per country (its clubs keep their differences),
    the same for both rating sets. The seven leagues added last (MORE_TOP: Scotland to Denmark)
    are placed the same way, one shift per league: they were guests until they were added, and
    their performance ratings, like the guests', come from leagues the fit never saw."""
    elo_clubs, _ = MG.clubelo_current()
    elo: dict[int, float] = {}
    for tid, t in teams_raw.items():
        if team_league[tid] == GUEST:
            hit = EU.elo_match(t["name"], elo_clubs)
            if hit:
                elo[tid] = hit["elo"]
                t["eloCountry"] = hit["country"]
        elif LEAGUE_META[team_league[tid]]["tier"] == 1:
            e = EU.club_elo(t["name"], t["country"], elo_clubs)
            if team_league[tid] in MORE_TOP:
                t["eloCountry"] = "league " + LEAGUE_META[team_league[tid]]["id"]
            if e is not None:
                elo[tid] = e

    def level(tid: int) -> float:
        o = sorted((live[pid]["ovr"] for pid in squads[tid]), reverse=True)[:14]
        return sum(o) / max(1, len(o))

    placed = lambda t: team_league[t] == GUEST or team_league[t] in MORE_TOP
    base = [(elo[t], level(t)) for t in elo if not placed(t)]
    n = len(base)
    mx, my = sum(x for x, _ in base) / n, sum(y for _, y in base) / n
    b = sum((x - mx) * (y - my) for x, y in base) / sum((x - mx) ** 2 for x, _ in base)
    a = my - b * mx
    guests = [t for t in teams_raw if placed(t) and squads[t]]
    country = {t: teams_raw[t].get("eloCountry") or teams_raw[t].get("country") or "?" for t in guests}
    shift: dict[str, float] = defaultdict(float)

    def relevel(r: dict, s: float) -> None:
        raw, pos, pct, key, pace, age = r["redo"]
        lv = R.stretch_level(R.clamp(raw + s, 40, 93))
        attrs = R.build_attributes(lv, pos, pct, key, pace)
        ovr = R.overall_at(attrs, pos)
        r.update(attrs=attrs, ovr=ovr, level=lv, potential=R.potential(ovr, age, r["v_level"] + s, key))

    for _ in range(4):
        resid: dict[str, list[float]] = defaultdict(list)
        for t in guests:
            if t in elo:
                resid[country[t]].append(level(t) - (a + b * elo[t]))
        for c, rs in resid.items():
            shift[c] -= sum(rs) / len(rs) / 1.2  # a level point is about 1.2 overall points up there
        for t in guests:
            for pid in squads[t]:
                for rated in (live, at_start):
                    relevel(rated[pid], shift[country[t]])
    off = [level(t) - (a + b * elo[t]) for t in guests if t in elo]
    print(f"guest clubs on the ClubElo line: {len(off)} rated, mean off the line {sum(off) / max(1, len(off)):.2f}; "
          "shifts " + ", ".join(f"{c} {v:+.1f}" for c, v in sorted(shift.items(), key=lambda kv: kv[1])))


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # player names have accents; Windows consoles default to cp1252
    today = SNAPSHOT_DAY
    print(f"snapshot day {today}")

    # ---------------- leagues, clubs, squads
    league_set = list(LEAGUES) + (list(SECOND_TIER) if WITH_SECOND_TIER else []) + list(OTHER_TOP) + list(MORE_TOP)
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
    # Clubs from the rest of Europe in this season's European competitions (Celtic, Slavia...):
    # real squads, rated on the same scale, playing only European football (the game's "eur"
    # league). A squad page that lists nobody is made from the club's players in the European stats.
    for tid in guest_team_ids():
        if tid in teams_raw or not team_path(tid).exists():
            continue
        team = parse_team(tid)
        if not team["members"]:
            team["members"] = [m for m in (member_from_page(pid) for pid in europe_squad(tid)) if m]
        teams_raw[tid] = team
        team_league[tid] = GUEST
    print(f"leagues {len(leagues_raw)}, clubs {len(teams_raw)} "
          f"({sum(1 for v in team_league.values() if v == GUEST)} from the rest of Europe)")

    # ---------------- stats: (league, season) -> stat -> pid -> row ; then pid -> season -> rows
    stat_rows: dict[int, dict[str, dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))
    stat_league: dict[int, dict[str, int]] = defaultdict(dict)
    team_squad_value: dict[int, float] = {}
    for lid in LEAGUES:
        for season in SEASONS + [HISTORY_SEASON]:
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
    # The four other leagues' stats: a player keeps the league where he played more that season
    # (a big-five league if he played as much there).
    other_rows: dict[int, dict[str, dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))
    other_league: dict[tuple[int, str], int] = {}
    for lid in [*OTHER_TOP, *MORE_TOP]:
        for season in SEASONS + [HISTORY_SEASON]:
            for stat, rows in load_stat_files(lid, season).items():
                if stat.endswith("_team"):
                    if stat == "squad_value_team" and season == CURRENT:
                        for tid, row in rows.items():
                            team_squad_value[tid] = float(row["value"] or 0)
                    continue
                for pid, row in rows.items():
                    other_rows[pid][season][stat] = row
                    other_league[(pid, season)] = lid
    for pid, seasons in other_rows.items():
        for season, rows in seasons.items():
            mine = max((float(r.get("minutes") or 0) for r in rows.values()), default=0.0)
            have = max((float(r.get("minutes") or 0) for r in stat_rows.get(pid, {}).get(season, {}).values()), default=0.0)
            if mine > have:
                stat_rows[pid][season] = rows
                stat_league[pid][season] = other_league[(pid, season)]

    # Second-tier stat files are kept apart so top-tier players are rated exactly as before.
    # Second-tier players use whichever league (top or second tier) gave them more minutes per season.
    t2_rows: dict[int, dict[str, dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))
    t2_league: dict[int, dict[str, int]] = defaultdict(dict)
    if WITH_SECOND_TIER:
        for lid in SECOND_TIER:
            for season in SEASONS + [HISTORY_SEASON]:
                for stat, rows in load_stat_files(lid, season).items():
                    if stat.endswith("_team"):
                        continue
                    for pid, row in rows.items():
                        t2_rows[pid][season][stat] = row
                        t2_league[pid][season] = lid

    # European and World Cup ratings: pid -> club season -> [(competition, rating, minutes)].
    # The World Cup (named by year) counts with the club season it closes.
    euro_rows: dict[int, dict[str, list[tuple[int, float, float]]]] = defaultdict(lambda: defaultdict(list))
    for lid in EUROPE:
        for season in europe_seasons():
            bucket = season if "/" in season else f"{int(season) - 1}/{season}"
            for pid, row in load_stat_files(lid, season).get("rating", {}).items():
                if row.get("value") is not None and row.get("minutes"):
                    euro_rows[pid][bucket].append((lid, float(row["value"]), float(row["minutes"])))

    def season_minutes(rows: dict | None) -> float:
        return max((float(r.get("minutes") or 0) for r in (rows or {}).values()), default=0.0)

    def player_stats(pid: int, tid: int) -> tuple[dict[str, dict], dict[str, int]]:
        """season -> stat rows, season -> FotMob league id, for one player."""
        rows = dict(stat_rows.get(pid, {}))
        lgs = dict(stat_league.get(pid, {}))
        if LEAGUE_META[team_league[tid]]["tier"] == 1:
            return rows, lgs
        for season in SEASONS + [HISTORY_SEASON]:
            r2 = t2_rows.get(pid, {}).get(season)
            if r2 and season_minutes(r2) > season_minutes(rows.get(season)):
                rows[season] = r2
                lgs[season] = t2_league[pid][season]
        return rows, lgs

    def season_ratings(pid: int) -> list[tuple[str, str, float, float]]:
        """(season, league id, FotMob rating, minutes) for every league season on file."""
        out = []
        for src, lsrc in ((stat_rows, stat_league), (t2_rows, t2_league)):
            for season, rows in (src.get(pid) or {}).items():
                r = rows.get("rating")
                if r and r.get("value") is not None:
                    out.append((season, LEAGUE_META[lsrc[pid][season]]["id"], float(r["value"]),
                                season_minutes(rows)))
        return out

    # ---------------- players: collect squad members (dedupe; a player may appear twice on loan)
    members: dict[int, tuple[dict, int]] = {}
    for tid, team in teams_raw.items():
        for m in team["members"]:
            members.setdefault(m["fotmobId"], (m, tid))
    league_size = Counter(team_league.values())  # clubs per league: a season is 2 x (clubs - 1) rounds
    CLUB_EUROPE = {42, 73, 10216}  # Champions League, Europa League, Conference League (not the World Cup)
    is_top = {pid: LEAGUE_META[team_league[tid]]["tier"] == 1 for pid, (m, tid) in members.items()}
    # The rating model's comparison pools (stat percentiles, position averages) are the big five's
    # players only, so adding leagues leaves their ratings where they were.
    in_pool = {pid: team_league[tid] in LEAGUES for pid, (m, tid) in members.items()}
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

    def rate(label: str, season_weight: dict[str, float], value_of, age_of) -> dict[int, dict]:
        """Levels and attributes for every player from the given seasons, values and ages."""
        pcts = R.Percentiles()
        profiles: dict[int, tuple[dict, float, float | None]] = {}
        for pid, (m, tid) in members.items():
            d = details.get(pid) or {}
            age = age_of(pid)
            seasons = []
            rows_by_season, league_by_season = player_stats(pid, tid)
            for season, weight in season_weight.items():
                rows = rows_by_season.get(season)
                if rows:
                    european = sum(mins for comp, _, mins in euro_rows.get(pid, {}).get(season, [])
                                   if comp in CLUB_EUROPE)
                    teams = league_size.get(league_by_season.get(season, team_league[tid]), 18)
                    seasons.append((rows, weight, european, 2 * (teams - 1) * 90.0))
            prof, minutes, rating = R.per90_profile(seasons, m.get("height"), age, d.get("traits") or {})
            if team_league[tid] == GUEST and rating is None:
                rating, minutes = guest_performance(d, season_weight)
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

        # FotMob ratings carry the team. Holding a player's market value fixed, every 0.1 his
        # teammates average above their league adds about 0.06 to his own rating (0.04 for keepers):
        # regression on 1,297 top-flight outfield players and 109 keepers with 900+ minutes. Half of
        # that is taken out (some of it is real quality the market misses), not for defenders. Positions
        # are also put on one average and one spread: strikers rate about 0.1 below attacking and
        # defensive midfielders, and centre-backs' ratings bunch tighter than forwards'.
        def primary(pid: int) -> str:
            m = members[pid][0]
            d = details.get(pid) or {}
            return ((d.get("positions") or m["positions"]) if d else m["positions"])[0]

        team_r: dict[int, list[tuple[int, float]]] = defaultdict(list)
        league_r: dict[int, list[float]] = defaultdict(list)
        pos_r: dict[str, list[float]] = defaultdict(list)
        for pid, (m, tid) in members.items():
            _, minutes, rating = profiles[pid]
            if rating is None or minutes < 450:
                continue
            if primary(pid) != "GK":
                team_r[tid].append((pid, rating))
            league_r[team_league[tid]].append(rating)
            if in_pool[pid] and minutes >= 900:
                pos_r[primary(pid)].append(rating)
        league_mean_r = {lid: sum(v) / len(v) for lid, v in league_r.items()}
        all_r = [r for v in pos_r.values() for r in v]
        mean_r = sum(all_r) / len(all_r)
        pos_dev = {pos: sum(v) / len(v) - mean_r for pos, v in pos_r.items() if len(v) >= 15}
        spreads = R.rating_spreads(pos_r)

        def on_common_scale(rating: float, pos: str) -> float:
            """Position average and spread taken out (see R.rating_spreads)."""
            k = spreads.get(R.PERF_TRUST_GROUP.get(pos, "MID"), 1.0)
            return mean_r + k * (rating - pos_dev.get(pos, 0.0) - mean_r)
        perf_rating: dict[int, float] = {}
        for pid, (m, tid) in members.items():
            rating = profiles[pid][2]
            if rating is None:
                continue
            pos = primary(pid)
            mates = [r for q, r in team_r[tid] if q != pid]
            team = sum(mates) / len(mates) - league_mean_r[team_league[tid]] if len(mates) >= 5 else 0.0
            perf_rating[pid] = on_common_scale(rating - R.team_rating_share(pos) * team, pos)

        for pid, (m, tid) in members.items():
            d = details.get(pid) or {}
            prof, minutes, rating = profiles[pid]
            if not in_pool[pid]:
                continue  # comparison pools are built from the big five's players only, so they are unchanged
            positions = (d.get("positions") or m["positions"]) if d else m["positions"]
            group = R.GROUP[positions[0]]
            if minutes >= 450:
                for key, val in prof.items():
                    if key in R.BODY_KEYS:
                        continue
                    pcts.add(group, key, val)
                if group != "GK":
                    for key in ("dribbles", "sprints"):  # quickness pools, one per position type
                        pcts.add(R.quick_pool(positions[0]), key, prof.get(key))
            for key in R.BODY_KEYS:
                pcts.add("ALL", key, prof.get(key))
        pcts.freeze()
        # Quickness is ranked as a whole (the build mixes three stats, which bunches the raw score).
        for pid, (m, tid) in members.items():
            d = details.get(pid) or {}
            prof, minutes, _ = profiles[pid]
            positions = (d.get("positions") or m["positions"]) if d else m["positions"]
            if in_pool[pid] and minutes >= 450 and R.GROUP[positions[0]] != "GK":
                pcts.add(R.quick_pool(positions[0]), "quick", R.quickness_raw(prof, pcts, minutes, positions[0]))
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
        print(f"[{label}] published top speeds matched: {matched_speed} of {len(by_name)} listed players")

        # ---------------- levels and attributes
        rated: dict[int, dict] = {}
        for pid, (m, tid) in members.items():
            d = details.get(pid) or {}
            key = f"p{pid}"
            league_id = LEAGUE_META[team_league[tid]]["id"]
            age = age_of(pid)
            positions = [p for p in (d.get("positions") or [])] or m["positions"]
            # Keep squad-page positions that the player page did not list (secondary roles).
            for p in m["positions"]:
                if p not in positions:
                    positions.append(p)
            positions = positions[:3]
            prof, minutes, rating = profiles[pid]

            # League of the performance signal: the newest season of the period that has minutes.
            perf_leagues = player_stats(pid, tid)[1]
            newest = next((perf_leagues[s] for s in season_weight if s in perf_leagues), team_league[tid])
            perf_league_id = LEAGUE_META[newest]["id"]
            p_level = R.perf_level(perf_rating.get(pid), minutes, perf_league_id)
            # Big games: European and World Cup ratings, position-adjusted like league ratings.
            europe = [(comp, on_common_scale(r, primary(pid)), mins * w)
                      for season, w in season_weight.items()
                      for comp, r, mins in euro_rows.get(pid, {}).get(season, [])]
            p_level, perf_minutes = R.with_europe(p_level, minutes, europe)
            v_level = R.value_level(value_of(pid), age, league_id, positions[0],
                                    p_level if perf_minutes >= 900 else None, perf_minutes)
            level = R.blend_level(v_level, p_level, perf_minutes, positions[0], age, perf_league_id)
            raw_level = level
            level = R.stretch_level(R.clamp(level, 40, 93))

            group = R.GROUP[positions[0]]
            pct = R.attribute_percentiles(group, prof, pcts, minutes)
            quick = R.quickness(prof, pcts, minutes, positions[0])
            if label == "live" and EXPLAIN and EXPLAIN.lower() in m["name"].lower():
                explain_player(m, age, league_id, perf_league_id, prof, minutes, rating, v_level, p_level, level,
                               positions, pct, key, quick)
            dump = DUMP if label == "live" else DUMP_START
            if dump is not None:
                dump.append({"name": m["name"], "key": key, "pos": positions[0], "age": age, "league": league_id,
                             "level": level, "minutes": minutes, "prof": prof, "pct": pct, "quick": quick,
                             "value": value_of(pid), "club": tid, "club_league": league_id,
                             "perf_rating": perf_rating.get(pid), "perf_league": perf_league_id,
                             "seasons": season_ratings(pid), "europe": europe})
            pace = R.blended_pace(positions[0], R.pace_rating(positions[0], age, prof, minutes), quick)
            attrs = R.build_attributes(level, positions[0], pct, key, pace)
            ovr = R.overall_at(attrs, positions[0])
            rated[pid] = {"attrs": attrs, "ovr": ovr, "level": level, "v_level": v_level, "p_level": p_level,
                          "potential": R.potential(ovr, age, v_level, key), "positions": positions,
                          "minutes": minutes, "rating": rating,
                          "redo": (raw_level, positions[0], pct, key, pace, age)}
        return rated

    # Live: what is known today (this season so far counts fully, last season 0.7).
    # Season start: only what was known when the season began (last season fully, the one before
    # 0.7), market value on the season's first day and age on that day, so a Start of Season save
    # does not know this season's form in advance.
    season_start_day = date(int(CURRENT[:4]), 8, 1)

    def value_at_start(pid: int) -> float:
        hist = (details.get(pid) or {}).get("valueHistory") or []
        before = [v for day, v in hist if day <= season_start_day.isoformat()]
        return float(before[-1]) if before else float(members[pid][0]["value"] or 0)

    def age_at_start(pid: int) -> int:
        m = members[pid][0]
        born = m.get("dateOfBirth")
        if not born:
            return m.get("age") or 25
        b = date.fromisoformat(born[:10])
        return season_start_day.year - b.year - ((season_start_day.month, season_start_day.day) < (b.month, b.day))

    live = rate("live", SEASON_WEIGHT, lambda pid: float(members[pid][0]["value"] or 0),
                lambda pid: members[pid][0].get("age") or 25)
    at_start = rate("season start", {PREVIOUS: 1.0, HISTORY_SEASON: 0.7}, value_at_start, age_at_start)
    squads_by_club: dict[int, list[int]] = defaultdict(list)
    for pid, (m, tid) in members.items():
        squads_by_club[tid].append(pid)
    place_guests(teams_raw, team_league, squads_by_club, live, at_start)

    # ---------------- players
    players = []
    game_teams = {t for t, lid in team_league.items() if lid != GUEST}
    for pid, (m, tid) in members.items():
        d = details.get(pid) or {}
        key = f"p{pid}"
        league_id = LEAGUE_META[team_league[tid]]["id"]
        age = m.get("age") or 25
        r = live[pid]
        attrs, ovr, positions = r["attrs"], r["ovr"], r["positions"]
        v_level, p_level, minutes, rating = r["v_level"], r["p_level"], r["minutes"], r["rating"]
        s0 = at_start[pid]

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
        # On loan from a club in the game: his contract, and so his wage, is the parent club's.
        # The club's transfers first (every club has them); else his own page says he's on loan.
        from_team = team_loan(teams_raw[tid], pid, tid, today, game_teams)
        loan = from_team[:2] if from_team else real_loan(d, tid, today, game_teams)
        if from_team and from_team[2]:
            joined = from_team[2]  # with his loan club since the loan began
        wage_tid = loan[0] if loan else tid
        wage = R.weekly_wage(m["value"] or 0, age, LEAGUE_META[team_league[wage_tid]]["id"], club_rep[wage_tid], ovr,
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
            "potential": r["potential"],
            # Ratings as they stood when the season began, for Start of Season saves.
            "seasonStart": {"attrs": s0["attrs"], "potential": s0["potential"],
                            "value": int(value_at_start(pid))},
            "personality": pers,
            "longevity": R.longevity(age, positions[0], minutes, key),
            "contract": {"wage": wage, "expires": contract_expiry(d.get("contractEnd"), key, age)},
            "value": int(m["value"] or 0),
            "injury": injury,
            "morale": 65,
            "condition": 95,
            "joined": joined,
            "academy": bool(d.get("academy")),
            "captain": is_captain,
            "generated": False,
            "loanFrom": f"c{loan[0]}" if loan else None,
            **({"loan": {"until": loan[1] or f"{CURRENT[-4:]}-06-30",
                         "wageShare": LOAN_WAGE_SHARE["bigger" if club_rep[loan[0]] > club_rep[tid] else "other"]}}
               if loan else {}),
            "transferStatus": "none",
            "stats": stats,
            "source": {"fotmobId": pid, "realRating": round(rating, 2) if rating else None,
                       "realMinutes": int(minutes) if minutes else None},
            "_overall": round(ovr, 1),  # debug only, removed before writing
            "_level": {"value": round(v_level, 1), "perf": None if p_level is None else round(p_level, 1)},
        })

    # The guest clubs' players go with the European competitions, not into the game's leagues.
    guest_players = [p for p in players if team_league[int(p["clubId"][1:])] == GUEST]
    players = [p for p in players if team_league[int(p["clubId"][1:])] != GUEST]

    # ---------------- wages from the clubs' published accounts
    real_fin = load_real_finances()
    club_league = {f"c{tid}": LEAGUE_META[team_league[tid]]["id"] for tid in team_league if team_league[tid] != GUEST}
    wage_factor = fit_wages_to_accounts(players, club_league, real_fin, load_league_finances())
    if real_fin:
        lf: dict[str, list[float]] = defaultdict(list)
        for cid, fac in wage_factor.items():
            lf[club_league.get(cid, "?")].append(fac)
        print("wage factors from accounts (median by league): " + ", ".join(
            f"{lg} {sorted(v)[len(v) // 2]:.2f}" for lg, v in sorted(lf.items())))

    # ---------------- clubs and leagues
    # Championship clubs that were in the Premier League last season receive parachute payments.
    parachute_clubs = {tid for tid in season_team_ids(47, PREVIOUS)
                       if tid in team_league and LEAGUE_META[team_league[tid]]["id"] == "eng2"}
    # Second-division clubs that were in their country's top flight one or two seasons ago: the
    # game starts their parachute payments at the right step (finance.ts initFinances).
    relegated_ago: dict[int, int] = {}
    for tid, lid in team_league.items():
        meta = LEAGUE_META[lid]
        if meta["tier"] != 2:
            continue
        top = next((k for k, m in LEAGUE_META.items() if m["country"] == meta["country"] and m["tier"] == 1), None)
        if top is None:
            continue
        for ago, season in ((1, PREVIOUS), (2, HISTORY_SEASON)):
            if tid in season_team_ids(top, season):
                relegated_ago[tid] = ago
                break
    print("relegated in the last two seasons: " + ", ".join(
        f"{teams_raw[t]['shortName']} ({a})" for t, a in sorted(relegated_ago.items(), key=lambda x: x[1]) if t in teams_raw))
    crowds = real_attendances()
    balances = load_balances()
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
            primary = CC.main_colour(cid, hex_or(t["color"], "#444444"))
            rep = club_rep[tid]
            wage_bill = sum(wage_paid(p, cid) for p in players if p["clubId"] == cid or p.get("loanFrom") == cid)
            sv = squad_value[tid]
            # No club starts the save spending more than 85% of its income on wages.
            revenue = max(club_revenue(meta["id"], rep, t["capacity"], parachute=tid in parachute_clubs),
                          wage_bill * 52 / 0.85)
            acc = real_fin.get(cid)
            if acc and acc.get("revenue"):
                revenue = acc["revenue"]
            bal = balances.get(cid, {})
            clubs.append({
                "id": cid,
                "name": t["name"],
                "shortName": t["shortName"],
                "abbrev": make_abbrev(t["shortName"], taken),
                "leagueId": meta["id"],
                "country": meta["country"],
                "colors": {"primary": primary, "secondary": second_colour(cid, primary)},
                "badgeUrl": f"https://images.fotmob.com/image_resources/logo/teamlogo/{tid}.png",
                "stadium": t["stadium"],
                "capacity": t["capacity"],
                **({"attendance": {"average": crowds[tid], "reputation": rep}} if tid in crowds else {}),
                "reputation": rep,
                "finances": {
                    # The same rule for every club: published cash and debt cover only some clubs
                    # (club_balance.json keeps them), so every club starts on 15% of revenue, debt-free.
                    "balance": int(round(revenue * 0.15, -5)),
                    **({"ownerWealth": bal["wealth"]} if bal.get("ownerType") or bal.get("troubled") else {}),
                    **({"owner": bal["owner"]} if bal.get("owner") else {}),
                    "transferBudget": int(round(max(2e6, sv * 0.10), -5)),
                    "wageBudget": int(round(wage_bill * 1.05, -3)),
                    "revenueBase": int(round(revenue, -5)),
                    **({"relegatedSeasonsAgo": relegated_ago[tid]} if tid in relegated_ago else {}),
                    **({"real": {k: acc.get(k) for k in ("season", "revenue", "matchday", "broadcast", "commercial",
                                                         "uefa", "parachute", "europe", "wages") if acc.get(k) is not None}}
                       if acc and acc.get("revenue") else {}),
                },
                "tactics": default_tactics(t["formation"], rep),
                "managerName": t["coach"],
                "pointsAdjustment": 0,
                "transferBanUntil": None,
                "source": {"fotmobId": tid, "managerFotmobId": t.get("coachId")},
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
    # The game's season: Norway's runs on the calendar year (March to December) and doesn't count.
    seasonal = [f for f in fixtures if f["competitionId"] not in CALENDAR_YEAR]
    season_start, season_end = seasonal[0]["date"], seasonal[-1]["date"]

    # ---------------- academies: which clubs produced today's top-flight players (pipeline/academy.py)
    fotmob_to_club = {int(c["id"][1:]): c["id"] for c in clubs}
    parents = A.reserve_parents(clubs)
    fotmob_to_club = {k: parents.get(v, v) for k, v in fotmob_to_club.items()}
    alias = A.build_aliases(clubs, fotmob_to_club, [d.get("seniorClubs") or [] for d in details.values() if d])
    credits: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for p in players:
        d = details.get(int(p["id"][1:]))
        club = A.academy_of(d, p["birthDate"], alias, fotmob_to_club) if d else None
        if club:
            credits[club].append((p["id"], p["_overall"]))
    for c, acad in A.academies(clubs, credits).items():
        next(x for x in clubs if x["id"] == c)["academy"] = acad

    # ---------------- training and real academy players (youth.py)
    trained = Y.training(players, details, alias, fotmob_to_club, clubs)
    # A player credited to an academy above counts as trained there even without three full seasons
    # in his record (youth spells are often missing from it).
    for club, grads in credits.items():
        for pid, _ in grads:
            t = trained[pid]
            t["trainedAt"] = t["trainedAt"] or club
            t["trainedIn"] = t["trainedIn"] or next(c["country"] for c in clubs if c["id"] == club)
    for p in players:
        t = trained[p["id"]]
        if t["trainedAt"]:
            p["trainedAt"] = t["trainedAt"]
        if t["trainedIn"]:
            p["trainedIn"] = t["trainedIn"]
    profiles = Y.load_profiles()
    matched = IH.match(players, {c["id"]: c["name"] for c in clubs}, profiles)
    by_record = {r["player_id"]: r for r in profiles}
    for pid in Y.basque_players(players, matched, by_record, trained, clubs):
        next(p for p in players if p["id"] == pid)["basque"] = True
    # Second passports from the real records (an EU passport decides non-EU status in Spain and France).
    codes = Y.nation_codes(players)
    for p in players:
        r = by_record.get(matched.get(p["id"]))
        if not r:
            continue
        extra = {codes.get(n.strip().lower()) for n in re.split(r"\s{2,}", r.get("citizenship") or "")}
        extra = sorted(c for c in extra if c and c != p["nationality"])
        if extra:
            p["passports"] = extra
    summer = date(int(CURRENT[:4]), 7, 1)
    youth = Y.real_youth(players, clubs, leagues, profiles, matched, Y.load_news(), summer)
    for cid, mix in Y.academy_nations(youth, players, trained).items():
        next(x for x in clubs if x["id"] == cid)["academy"]["nations"] = mix
    print(f"training: {sum(1 for p in players if p.get('trainedAt'))} club-trained, "
          f"{sum(1 for p in players if p.get('trainedIn'))} trained in a game country; "
          f"{sum(1 for p in players if p.get('basque'))} Basque-eligible")
    best = sorted(clubs, key=lambda c: -c["academy"]["rating"])[:8]
    print(f"academies: {sum(len(v) for v in credits.values())} graduates credited; best "
          + ", ".join(f"{c['shortName']} {c['academy']['rating']}" for c in best))

    # ---------------- legacy: honours and standing from the real record (legacy.py)
    for c, rec in LG.prestige(clubs).items():
        club = next(x for x in clubs if x["id"] == c)
        club["legacy"] = {"honours": rec["honours"], "standing": rec["standing"]}
        club["prestige"] = rec["prestige"]
    top = sorted(clubs, key=lambda c: -c["prestige"])[:8]
    print("prestige: " + ", ".join(f"{c['shortName']} {c['prestige']}" for c in top))

    # ---------------- injury records: fragility, recent injuries and the record (injury_history.py)
    club_names = {c["id"]: c["name"] for c in clubs}
    tier_of = {c["id"]: next(lg["tier"] for lg in leagues if lg["id"] == c["leagueId"]) for c in clubs}
    medical = IH.medical_for(players, club_names, today, date.fromisoformat(season_start), tier_of)
    for p in players:
        if p["id"] in medical:
            p["medical"] = medical[p["id"]]
    print(f"injury records: {len(medical)} of {len(players)} players")

    # ---------------- rotation: how much each club rotates, from three seasons of real minutes (rotation.py)
    league_ids = {meta["id"]: fid for fid, meta in LEAGUE_META.items()}
    rot = RT.habits(clubs, players, league_ids, CURRENT, today)
    for c in clubs:
        if c["id"] in rot:
            c["rotation"] = rot[c["id"]]["rotation"]
    by_rot = sorted((c for c in clubs if "rotation" in c), key=lambda c: c["rotation"])
    print("rotate least: " + ", ".join(c["shortName"] for c in by_rot[:6]) + "; most: "
          + ", ".join(c["shortName"] for c in by_rot[-6:]))

    # ---------------- strength on ClubElo's scale, and this season's European competitions (europe.py)
    elo_clubs, _ = MG.clubelo_current()
    for c in clubs:
        elo = EU.club_elo(c["name"], c["country"], elo_clubs)
        if elo is not None:
            c["elo"] = elo
    europe = EU.build({int(c["id"][1:]) for c in clubs})
    for o in europe["others"]:
        t = teams_raw.get(o["fotmobId"])
        if t:
            primary = CC.main_colour(o["id"], hex_or(t["color"], "#444444"))
            o.update(colors={"primary": primary, "secondary": second_colour(o["id"], primary)},
                     stadium=t["stadium"], capacity=t["capacity"])
    for p in guest_players:
        p.pop("_overall", None)
        p.pop("_level", None)
    europe["players"] = guest_players
    print(f"guest players: {len(guest_players)} at {len({p['clubId'] for p in guest_players})} clubs")
    unrated = [c["shortName"] for c in clubs if "elo" not in c and LEAGUE_META[next(k for k, v in LEAGUE_META.items() if v["id"] == c["leagueId"])]["tier"] == 1]
    print(f"europe {europe['season']}: " + ", ".join(f"{k} {len(v['clubs'])}" for k, v in europe["competitions"].items())
          + f"; {len(europe['others'])} clubs from outside the game; top-flight clubs without ClubElo: {unrated}")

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
        "seasonStart": season_start,
        "seasonEnd": season_end,
        "leagues": leagues,
        "clubs": clubs,
        "players": players,
        "fixtures": fixtures,
        "tables": tables,
        "adjustments": adjustments,
        "youth": youth,
        "europe": europe,
    }
    if DUMP is not None:
        Path(sys.argv[sys.argv.index("--dump") + 1]).write_text(json.dumps(DUMP), encoding="utf-8")
    if DUMP_START is not None:
        Path(sys.argv[sys.argv.index("--dump-start") + 1]).write_text(json.dumps(DUMP_START), encoding="utf-8")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(world, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    size = OUT.stat().st_size / 1e6
    print(f"\nwrote {OUT} ({size:.2f} MB): {len(leagues)} leagues, {len(clubs)} clubs, "
          f"{len(players)} players, {len(fixtures)} fixtures")


EXPLAIN = sys.argv[sys.argv.index("--explain") + 1] if "--explain" in sys.argv else None
# --dump PATH: write every player's level, raw profile and percentiles (for fitting the rating model).
DUMP: list | None = [] if "--dump" in sys.argv else None
DUMP_START: list | None = [] if "--dump-start" in sys.argv else None  # same, for season-start ratings


def explain_player(m, age, league_id, perf_league_id, prof, minutes, rating, v_level, p_level, level,
                   positions, pct, key, quick) -> None:
    """Print every intermediate number for one player (used for the worked example in the report)."""
    print(f"\n---- explain {m['name']} ({positions[0]}, age {age}, {league_id})")
    print(f"market value EUR {m['value']:,}; value level = {v_level:.2f}")
    print(f"minutes (season-weighted) = {minutes:.0f}; FotMob rating = {rating}; perf level = {p_level}")
    trust = R.PERF_TRUST[R.PERF_TRUST_GROUP.get(positions[0], "MID")]
    w = 0.6 * minutes / (minutes + 900) * trust if p_level is not None else 0
    print(f"performance weight = {w:.3f} (position trust {trust}); level after stretch = {level:.2f}")
    print("raw per-90 profile:", {k: (round(v, 3) if isinstance(v, float) else v) for k, v in prof.items()})
    print("attribute percentiles (after shrinkage):", {k: round(v, 3) for k, v in pct.items()})
    speed_pace = R.pace_rating(positions[0], age, prof, minutes)
    pace = R.blended_pace(positions[0], speed_pace, quick)
    print(f"top-speed pace {speed_pace:.1f}, quickness percentile {quick:.2f}")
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
        bill = sum(wage_paid(p, c["id"]) for p in players if p["clubId"] == c["id"] or p.get("loanFrom") == c["id"]) * 52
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
