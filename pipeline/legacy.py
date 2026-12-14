"""Club legacy ("prestige"): the historical pull a club keeps even in a bad season.

Real moves of first-team players between top-five-league clubs (summers 2013-2025, Transfermarkt)
follow a club's stature, not just last season's table: last season's finish alone points the
right way for 79% of star sales; adding the club's honours raises that to 86-87%
(docs/Transfer Pull Report.md). Two parts, fitted on those moves:

- **Honours**: league titles (1), European Cups (3), UEFA Cups and Europa Leagues (1),
  Fairs Cups (0.7), Cup Winners' Cups (0.8), Conference Leagues (0.3), each halved every 60
  years since it was won: trophies keep a club's pull for decades. Source: Wikipedia's lists of champions and European finals
  (data/honours.json).
- **Standing**: where the club finished in the top flight each season since 2002/03 (share of
  the table below it, +0.5 for the top four, +0.5 for the title), plus 1 for a Champions League
  and a third for a Europa League win, halved every 3 years: recent results count fast.
  Source: football-data.co.uk final tables (data/finishes.json).

legacy = ln(1 + honours) + 0.2 x standing. The half-lives and weight are the best fit on those
moves, with each club's legacy as it stood that summer: honours half-lives of 40 to 100+ years
and standing half-lives of 2 to 5 years fit about equally well; shorter honours or longer
standing half-lives fit clearly worse. Prestige puts that on the reputation scale: the
club with the n-th highest legacy gets the n-th highest reputation in the game.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
NOW = 2026
HONOUR_WEIGHT = {"league": 1.0, "european_cup": 3.0, "uefa_cup": 1.0, "fairs_cup": 0.7, "cup_winners_cup": 0.8,
                 "conference_league": 0.3}
HONOUR_HALF_LIFE = 60.0
STANDING_HALF_LIFE = 3.0
STANDING_WEIGHT = 0.2
# Standing points for a European win (Champions League 1, UEFA Cup / Europa League a third):
# neutral in the fit up to 1, and it lets a recent winner's pull rise at once.
RECENT_EUROPE = {"european_cup": 1.0, "uefa_cup": 0.33}

# Words that don't identify a club ("FC", "Calcio"...), and names that differ between sources.
STOP = {"fc", "afc", "cf", "ac", "as", "ssc", "sc", "sv", "vfb", "vfl", "tsg", "rcd", "ud", "cd", "sd", "rc", "ca",
        "ogc", "losc", "sco", "aj", "ss", "us", "acf", "bc", "fsv", "club", "de", "calcio", "football", "futbol",
        "foot", "balompie", "sad", "1", "the", "and", "hotspur", "albion", "wanderers", "olympique", "stade",
        "sporting", "fussball", "e", "v", "ev", "1899", "1846", "1909", "04", "05", "1860", "1907", "1910", "1913",
        "1919", "1920", "1896", "1848", "1893", "1900", "07", "1903", "29"}
ALIAS = {
    "man united": "manchester united", "man utd": "manchester united", "man city": "manchester city",
    "nott'm forest": "nottingham forest", "nottm forest": "nottingham forest", "wolves": "wolverhampton",
    "spurs": "tottenham", "newcastle": "newcastle united", "west ham": "west ham united",
    "sheffield weds": "sheffield wednesday", "sheffield united": "sheffield united", "sheffield utd": "sheffield united",
    "inter": "internazionale", "inter milan": "internazionale", "milan": "ac milan", "bayern munich": "bayern munchen",
    "fc bayern munchen": "bayern munchen", "m'gladbach": "monchengladbach", "borussia monchengladbach": "monchengladbach",
    "ein frankfurt": "eintracht frankfurt", "leverkusen": "bayer leverkusen", "bayer 04 leverkusen": "bayer leverkusen",
    "dortmund": "borussia dortmund", "paris sg": "paris saint-germain", "paris saint germain": "paris saint-germain",
    "psg": "paris saint-germain", "ath madrid": "atletico madrid", "atletico de madrid": "atletico madrid",
    "ath bilbao": "athletic bilbao", "athletic club": "athletic bilbao", "sociedad": "real sociedad",
    "betis": "real betis", "espanol": "espanyol", "espanyol barcelona": "espanyol", "celta": "celta vigo",
    "la coruna": "deportivo la coruna", "deportivo": "deportivo la coruna", "vallecano": "rayo vallecano",
    "sp gijon": "sporting gijon", "gijon": "sporting gijon", "hamburg": "hamburger", "hamburger sv": "hamburger",
    "hertha": "hertha berlin", "hertha bsc": "hertha berlin", "fc koln": "koln", "cologne": "koln",
    "1 fc koln": "koln", "1 fc nurnberg": "nurnberg", "nuremberg": "nurnberg", "schalke 04": "schalke",
    "bremen": "werder bremen", "rb leipzig": "leipzig", "rasenballsport leipzig": "leipzig",
    "st etienne": "saint-etienne", "as saint-etienne": "saint-etienne", "olympique lyonnais": "lyon",
    "olympique de marseille": "marseille", "as monaco": "monaco", "girondins de bordeaux": "bordeaux",
    "losc lille": "lille", "stade rennais": "rennes", "rennais": "rennes", "rc lens": "lens", "stade de reims": "reims",
    "brestois": "brest", "verona": "hellas verona", "paris fc": "paris fc",
    "deportivo a coruna": "deportivo la coruna", "deportivo coruna": "deportivo la coruna",
    # The Netherlands, Portugal, Turkey and Belgium (football-data's and FotMob's spellings).
    "psv eindhoven": "psv", "sp lisbon": "cp", "sporting lisbon": "cp", "sp braga": "braga", "sporting braga": "braga",
    "fc porto": "porto", "vitoria guimaraes": "guimaraes", "guimaraes": "guimaraes", "fenerbahce": "fenerbahce",
    "besiktas jk": "besiktas", "club brugge kv": "club brugge", "brugge": "club brugge", "rsc anderlecht": "anderlecht",
    "st gilloise": "union saint-gilloise", "union st gilloise": "union saint-gilloise", "union sg": "union saint-gilloise",
    "royale union saint-gilloise": "union saint-gilloise", "r union saint-gilloise": "union saint-gilloise",
    "standard liege": "standard", "standard de liege": "standard", "krc genk": "genk", "kaa gent": "gent",
    "royal antwerp": "antwerp", "r antwerp": "antwerp", "az alkmaar": "az", "fc twente": "twente",
    "fc utrecht": "utrecht", "sparta rotterdam": "sparta rotterdam", "feyenoord rotterdam": "feyenoord",
}


def norm(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower().replace(".", "").strip()
    if s in ALIAS:
        return ALIAS[s]
    s2 = " ".join(t for t in re.split(r"[\s\-]+", s) if t and t not in STOP)
    return ALIAS.get(s2, s2)


def _year(season: str) -> int:
    """The calendar year a season ended in ("2024-25" -> 2025, "1929" -> 1929)."""
    y = int(re.match(r"(\d{4})", season).group(1))
    return y + 1 if "-" in season else y


# Country names in the record, and the game's country codes.
COUNTRY = {"england": "ENG", "spain": "ESP", "italy": "ITA", "germany": "GER", "west germany": "GER", "france": "FRA",
           "netherlands": "NED", "portugal": "POR", "turkey": "TUR", "belgium": "BEL",
           "scotland": "SCO", "austria": "AUT", "switzerland": "SUI", "greece": "GRE", "norway": "NOR",
           "czech": "CZE", "czech republic": "CZE", "denmark": "DEN"}
# A league title and a top-flight finish in these leagues count for less than in the big five
# (about their clubs' ClubElo level against the big five's); European trophies count in full.
LEAGUE_WEIGHT = {"NED": 0.4, "POR": 0.4, "TUR": 0.35, "BEL": 0.3,
                 # The seven added last, on the curve the four above follow: 10^((x - big five's x) / 343),
                 # x the mean of ClubElo's league average and its top four's average (December 2026).
                 "SCO": 0.12, "AUT": 0.18, "SUI": 0.18, "GRE": 0.2, "NOR": 0.2, "CZE": 0.2, "DEN": 0.22}


def _country(name: str) -> str | None:
    return COUNTRY.get(name.lower())


def load(now: int = NOW, honour_half_life: float = HONOUR_HALF_LIFE, standing_half_life: float = STANDING_HALF_LIFE,
         ) -> tuple[dict[tuple[str, str], float], dict[tuple[str, str], float]]:
    """Honours and standing per (country, normalised club name), counting seasons that ended
    by `now`, each faded by its age."""
    honours: dict[tuple[str, str], float] = {}
    for key, lst in json.loads((DATA / "honours.json").read_text(encoding="utf-8")).items():
        kind = "league" if key.endswith("_league") else key
        for e in lst:
            country = _country(key.split("_")[0]) if kind == "league" else _country(e.get("country", ""))
            if not e.get("winner") or not country or _year(e["season"]) > now:
                continue
            k = (country, norm(e["winner"]))
            weight = HONOUR_WEIGHT[kind] * (LEAGUE_WEIGHT.get(country, 1.0) if kind == "league" else 1.0)
            honours[k] = honours.get(k, 0.0) + weight * 0.5 ** ((now - _year(e["season"])) / honour_half_life)
    standing: dict[tuple[str, str], float] = {}
    for country_name, seasons in json.loads((DATA / "finishes.json").read_text(encoding="utf-8")).items():
        country = _country(country_name)
        for season, table in seasons.items():
            if _year(season) > now:
                continue
            n, w = len(table), 0.5 ** ((now - _year(season)) / standing_half_life) * LEAGUE_WEIGHT.get(country, 1.0)
            for club, pos in table.items():
                k = (country, norm(club))
                standing[k] = standing.get(k, 0.0) + w * finish_score(pos, n)
    # A recent European win also counts in standing (fast-fading): the clubs winning now pull most.
    for kind, points in RECENT_EUROPE.items():
        for e in json.loads((DATA / "honours.json").read_text(encoding="utf-8")).get(kind, []):
            country, y = _country(e.get("country", "")), _year(e["season"])
            if e.get("winner") and country and 2002 < y <= now:
                k = (country, norm(e["winner"]))
                standing[k] = standing.get(k, 0.0) + points * 0.5 ** ((now - y) / standing_half_life)
    return honours, standing


def finish_score(pos: int, n: int) -> float:
    """One top-flight season's addition to standing: the share of the table below the club,
    +0.5 for the top four and +0.5 more for the title."""
    return (n - pos) / (n - 1) + (0.5 if pos <= 4 else 0) + (0.5 if pos == 1 else 0)


# ---------------------------------------------------------------- the four other leagues
# League champions from Wikipedia's lists, and final tables since 2002-03 from football-data.co.uk
# (the same sources as the big five's): `python legacy.py --extend` adds them to the record.
LISTS = DATA / "raw" / "wikipedia" / "lists"
CHAMPION_LISTS = {"netherlands": "List_of_Dutch_football_champions", "portugal": "List_of_Portuguese_football_champions",
                  "turkey": "List_of_Turkish_football_champions", "belgium": "List_of_Belgian_football_champions",
                  "scotland": "List_of_Scottish_football_champions", "austria": "List_of_Austrian_football_champions",
                  "switzerland": "List_of_Swiss_football_champions", "greece": "List_of_Greek_football_champions",
                  "norway": "List_of_Norwegian_football_champions", "czech": "List_of_Czech_football_champions",
                  "denmark": "List_of_Danish_football_champions"}
# Titles that count: the national championship (Portugal's league from 1934-35, Turkey's from 1959).
FIRST_TITLE = {"netherlands": 1888, "portugal": 1934, "turkey": 1959, "belgium": 1895,
               # Norway's from the league (1937-38; the cup decided it before); the Czech list from the
               # Czechoslovak league's start (1925-26), whose Czech clubs' titles count.
               "scotland": 1890, "austria": 1911, "switzerland": 1897, "greece": 1927, "norway": 1937,
               "czech": 1925, "denmark": 1912}
FD_DIVS = {"N1": "Netherlands", "P1": "Portugal", "T1": "Turkey", "B1": "Belgium", "SC0": "Scotland", "G1": "Greece"}
# football-data.co.uk's other leagues (one file per country, seasons as a column, from 2012).
# Their split rounds are in the files too: a season's table is ranked on all its points.
FD_NEW = {"AUT": "Austria", "SWZ": "Switzerland", "NOR": "Norway", "DNK": "Denmark"}
FD = DATA / "raw" / "footballdata"
SEASON = re.compile(r"^(\d{4})(?:[–-](\d{2,4}))?$")


def champions(html: str, first: int) -> list[dict]:
    """[{"season": "2024-25", "winner": ...}] from a champions list page (the first winner per season)."""
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "html.parser")
    out: dict[str, str] = {}
    for tbl in soup.select("table.wikitable"):
        # The header can sit in the second row (under a row of tabs).
        head = " ".join(c.get_text(" ", strip=True).lower() for tr in tbl.find_all("tr")[:2] for c in tr.find_all(["th", "td"]))
        # Not lists of doubles and trebles, nor Portugal's knockout Campeonato de Portugal (played at one venue).
        # "Season" or "Year"; the winner as "Winner", "Champions" or (Norway) "Gold".
        if not ("season" in head or "year" in head) or not ("winner" in head or "champion" in head or "gold" in head) \
                or "trophies" in head or "venue" in head:
            continue
        # A league-name column between the season and the winner (Norway's) is skipped.
        first_row = [c.get_text(" ", strip=True).lower() for c in tbl.find_all("tr")[0].find_all(["th", "td"])]
        skip = 1 if len(first_row) > 1 and first_row[1] == "league" else 0
        for row in tbl.find_all("tr")[1:]:
            cells = [c.get_text(" ", strip=True) for c in row.find_all(["th", "td"])]
            for i, c in enumerate(cells):
                m = SEASON.match(c.replace("\u2013", "-"))
                if not m:
                    continue
                y = int(m.group(1))
                season = f"{y}-{str(y + 1)[2:]}" if m.group(2) else str(y)
                winner = next((x for x in cells[i + 1 + skip:] if x), "")
                winner = re.sub(r"\s*\[[^\]]*\]", "", winner)
                winner = re.sub(r"\s*†", "", winner)
                winner = re.sub(r"\s*(\(\d+\)|\d+ \(unofficial\))\s*$", "", winner).strip()
                if y >= first and winner and not winner.lower().startswith(("not ", "no ", "none", "part of", "abandon", "cancel", "—", "-")):
                    out.setdefault(season, winner)
                break
    return [{"season": k, "winner": v} for k, v in sorted(out.items())]


def final_table(path: Path) -> dict[str, int]:
    """Club -> final position, from one season's results (3 points a win; goal difference, goals)."""
    import csv
    import io
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    pts: dict[str, list[int]] = {}
    for r in csv.DictReader(io.StringIO(text)):
        h, a = (r.get("HomeTeam") or "").strip(), (r.get("AwayTeam") or "").strip()
        try:
            hg, ag = int(r["FTHG"]), int(r["FTAG"])
        except (KeyError, ValueError, TypeError):
            continue
        if not h or not a:
            continue
        for club, f, ag_ in ((h, hg, ag), (a, ag, hg)):
            row = pts.setdefault(club, [0, 0, 0])
            row[0] += 3 if f > ag_ else 1 if f == ag_ else 0
            row[1] += f - ag_
            row[2] += f
    order = sorted(pts, key=lambda c: (-pts[c][0], -pts[c][1], -pts[c][2]))
    return {c: i + 1 for i, c in enumerate(order)}


def new_tables(path: Path) -> dict[str, dict[str, int]]:
    """Season -> club -> final position from one of football-data's per-country files
    ("2012/2013" seasons become "2012-13"; a calendar-year season keeps its year)."""
    import csv
    import io
    text = path.read_bytes().decode("utf-8-sig", errors="replace")
    rows: dict[str, list[dict]] = {}
    for r in csv.DictReader(io.StringIO(text)):
        s = (r.get("Season") or "").strip()
        if s:
            rows.setdefault(s, []).append({"HomeTeam": r.get("Home"), "AwayTeam": r.get("Away"), "FTHG": r.get("HG"), "FTAG": r.get("AG")})
    out = {}
    for s, games in rows.items():
        m = re.match(r"^(\d{4})(?:/(\d{4}))?$", s)
        if not m:
            continue
        key = f"{m.group(1)}-{m.group(2)[2:]}" if m.group(2) else m.group(1)
        pts: dict[str, list[int]] = {}
        for g in games:
            try:
                hg, ag = int(g["FTHG"]), int(g["FTAG"])
            except (TypeError, ValueError):
                continue
            for club, f, a in ((g["HomeTeam"].strip(), hg, ag), (g["AwayTeam"].strip(), ag, hg)):
                row = pts.setdefault(club, [0, 0, 0])
                row[0] += 3 if f > a else 1 if f == a else 0
                row[1] += f - a
                row[2] += f
        order = sorted(pts, key=lambda c: (-pts[c][0], -pts[c][1], -pts[c][2]))
        out[key] = {c: i + 1 for i, c in enumerate(order)}
    return out


def fetch_lists() -> None:
    """The champions lists not yet saved (Wikipedia's parsed page HTML)."""
    import requests
    import time
    LISTS.mkdir(parents=True, exist_ok=True)
    for page in CHAMPION_LISTS.values():
        p = LISTS / f"{page}.html"
        if p.exists():
            continue
        r = requests.get("https://en.wikipedia.org/w/api.php", timeout=60,
                         params={"action": "parse", "page": page, "prop": "text", "format": "json", "formatversion": 2, "redirects": 1},
                         headers={"User-Agent": "PitchsideGM-data/1.0 (research script)"})
        r.raise_for_status()
        p.write_text(r.json()["parse"]["text"], encoding="utf-8")
        print(f"saved {page}")
        time.sleep(1)


def extend(last: int = NOW) -> None:
    """Add the four other leagues' champions and final tables (and the latest European winners) to the record."""
    import requests
    honours = json.loads((DATA / "honours.json").read_text(encoding="utf-8"))
    finishes = json.loads((DATA / "finishes.json").read_text(encoding="utf-8"))
    for country, page in CHAMPION_LISTS.items():
        html = (LISTS / f"{page}.html").read_text(encoding="utf-8")
        honours[f"{country}_league"] = [e for e in champions(html, FIRST_TITLE[country]) if _year(e["season"]) <= last]
    for div, country in FD_DIVS.items():
        seasons = {}
        for y in range(2002, last):
            code = f"{y % 100:02d}{(y + 1) % 100:02d}"
            p = FD / code / f"{div}.csv"
            if not p.exists():
                r = requests.get(f"https://www.football-data.co.uk/mmz4281/{code}/{div}.csv", timeout=60,
                                 headers={"User-Agent": "PitchsideGM-data/1.0 (research script)"})
                if r.status_code != 200 or b"FTHG" not in r.content[:600]:
                    continue
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(r.content)
            table = final_table(p)
            if table:
                seasons[f"{y}-{str(y + 1)[2:]}"] = table
        finishes[country] = seasons
    for code, country in FD_NEW.items():
        p = FD / "new" / f"{code}.csv"
        if p.exists():
            finishes[country] = {k: v for k, v in new_tables(p).items() if _year(k) <= last and len(v) >= 8}
    # The 2025-26 European finals.
    latest = {"european_cup": ("Paris Saint-Germain", "France"), "uefa_cup": ("Aston Villa", "England"),
              "conference_league": ("Crystal Palace", "England")}
    for kind, (winner, country) in latest.items():
        if not any(e["season"] == "2025-26" for e in honours[kind]):
            honours[kind].append({"season": "2025-26", "winner": winner, "country": country})
    (DATA / "honours.json").write_text(json.dumps(honours, ensure_ascii=False, indent=1), encoding="utf-8")
    (DATA / "finishes.json").write_text(json.dumps(finishes, ensure_ascii=False, indent=0), encoding="utf-8")
    for country in CHAMPION_LISTS:
        lst = honours[f"{country}_league"]
        print(f"{country}: {len(lst)} titles ({lst[0]['season']} .. {lst[-1]['season']}), "
              f"{len(finishes.get(country.capitalize(), {}))} final tables")


RESERVE = re.compile(r"\s(b|ii|2|u23|u21|reserves)$", re.I)
# Long-gone champions whose names sit inside a modern club's (Paris FC is not the "Paris" of the
# 1890s; Union Berlin is not Union 92 Berlin): they match only by their exact name.
DEFUNCT = {("FRA", "paris"), ("GER", "union 92 berlin")}


def match(name: str, country: str, known: set[tuple[str, str]]) -> tuple[str, str] | None:
    """The record's key for a club, or None (a reserve side, or a club with no titles and no
    top-flight season since 2002)."""
    if RESERVE.search(name.strip()):
        return None
    k = (country, norm(name))
    if k in known:
        return k
    toks = set(k[1].split())
    cands = [n for n in known if n[0] == country and n not in DEFUNCT and toks and (toks <= set(n[1].split()) or set(n[1].split()) <= toks)]
    return cands[0] if len(cands) == 1 else None


def parts(name: str, country: str, honours: dict, standing: dict) -> tuple[float, float]:
    """(honours, standing) points for a club. The two records spell some clubs differently
    ("Leeds" and "Leeds United"), so each is matched on its own."""
    kh, ks = match(name, country, set(honours)), match(name, country, set(standing))
    return (honours.get(kh, 0.0) if kh else 0.0, standing.get(ks, 0.0) if ks else 0.0)


def legacy_of(h: float, s: float) -> float:
    return math.log1p(h) + STANDING_WEIGHT * s


def prestige(clubs: list[dict]) -> dict[str, dict]:
    """Club id -> {"honours", "standing", "prestige"}: the record's points, and prestige on the
    reputation scale (the n-th highest legacy gets the n-th highest reputation; ties, such as
    clubs with no record, are ordered by reputation)."""
    honours, standing = load()
    pts = {c["id"]: parts(c["name"], c["country"], honours, standing) for c in clubs}
    reps = sorted((c["reputation"] for c in clubs), reverse=True)
    order = sorted(clubs, key=lambda c: (-legacy_of(*pts[c["id"]]), -c["reputation"]))
    return {c["id"]: {"honours": round(pts[c["id"]][0], 3), "standing": round(pts[c["id"]][1], 3), "prestige": reps[i]}
            for i, c in enumerate(order)}


if __name__ == "__main__":
    import sys
    if "--extend" in sys.argv:
        fetch_lists()
        extend()
