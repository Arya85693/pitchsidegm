"""Real academy players, and where every player was trained.

Academies start the game with real youth players:
- the open injury-research profiles list players at clubs' youth and reserve sides (U17 to U23,
  Primavera, Juvenil, B and II teams) with birth date, position, height and nationality;
- news searches (pipeline/data/youth_news.json) add the prospects the press writes about, with a
  level: "wonderkid", "highly_rated" or "prospect". A player found in both keeps the news level.

Only players aged 15 to 19 on 1 July of the season's first year are taken (20 at LaLiga clubs,
whose B teams keep players a year longer), and none who is already in the game.

Training (for the homegrown rules): a player is trained at a club when he spent three seasons
there between 15 and 21, and trained in a country when he spent three seasons at its clubs.
FotMob careers give this for top-flight players; for the rest, a player of the league's own
nationality counts as trained in its country.

Athletic Club fields only players born or trained in the Basque Country (Biscay, Gipuzkoa, Álava,
Navarre and the French Basque Country). Birthplaces come from the profiles.
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import academy as A
import injury_history as IH

RAW = IH.RAW
NEWS = Path(__file__).resolve().parent / "data" / "youth_news.json"

LEVELS = {"wonderkid": 3, "highly_rated": 2, "prospect": 1}
MIN_AGE, MAX_AGE = 15, 19
LATE_LEAGUES = {"esp1"}      # B teams: a year longer in the academy
ASSOCIATION = {"ENG": "ENG", "WAL": "ENG", "ESP": "ESP", "GER": "GER", "ITA": "ITA", "FRA": "FRA",
               "SCO": "SCO", "AUT": "AUT", "SUI": "SUI", "GRE": "GRE", "NOR": "NOR", "CZE": "CZE", "DEN": "DEN"}

# Youth and reserve sides, by the end of the name.
YOUTH_SIDE = re.compile(
    r"\s+(u\s?1[5-9]|u\s?2[0-3]|under\s?1[5-9]|under\s?2[0-3]|sub-?1[5-9]|sub-?2[0-3]|primavera|juvenil\s?[ab]?|"
    r"youth|academy|ii|b|c|next gen|futuro|atl[eè]tic|castilla|promesas|mestalla|fabril)$", re.I)

POSITIONS = {
    "Goalkeeper": "GK", "Defender - Centre-Back": "CB", "Defender - Right-Back": "RB", "Defender - Left-Back": "LB",
    "Defender - Sweeper": "CB", "Defender": "CB", "Midfield - Defensive Midfield": "DM", "Midfield - Central Midfield": "CM",
    "Midfield - Attacking Midfield": "AM", "Midfield - Right Midfield": "RM", "Midfield - Left Midfield": "LM", "Midfield": "CM",
    "Attack - Right Winger": "RW", "Attack - Left Winger": "LW", "Attack - Centre-Forward": "ST", "Attack - Second Striker": "ST",
    "Attack": "ST",
}
GAME_POSITIONS = {"GK", "CB", "RB", "LB", "DM", "CM", "AM", "RW", "LW", "ST", "RM", "LM", "RWB", "LWB"}

# Reserve sides whose names don't end in an age group or "B" (profiles' spelling -> game club name).
RESERVE_NAMES = {
    "bilbao athletic": "Athletic Club", "athletic bilbao u19": "Athletic Club", "real madrid c": "Real Madrid",
    "sevilla atletico": "Sevilla", "atletico madrileno": "Atlético Madrid", "atletico de madrid b": "Atlético Madrid",
    "betis deportivo": "Real Betis", "real betis deportivo": "Real Betis", "valencia mestalla": "Valencia",
    "deportivo fabril": "Deportivo A Coruña", "rc deportivo fabril": "Deportivo A Coruña", "sanse": "Real Sociedad",
    "real sociedad c": "Real Sociedad", "ca osasuna promesas": "Osasuna", "osasuna promesas": "Osasuna",
    "rayo vallecano b": "Rayo Vallecano", "las palmas atletico": "Las Palmas", "ud las palmas atletico": "Las Palmas",
    "jong psv": None, "juventus next gen": "Juventus", "ac milan futuro": "Milan", "milan futuro": "Milan",
    "inter u23": "Inter", "atalanta u23": "Atalanta",
}

# Towns of the Basque Country and Navarre (Spain) and the French Basque Country: the larger ones,
# where nearly every footballer born in the region comes from.
BASQUE_TOWNS = {
    # Biscay
    "bilbao", "bilbo", "barakaldo", "baracaldo", "getxo", "portugalete", "santurtzi", "santurce", "basauri", "leioa",
    "galdakao", "durango", "sestao", "erandio", "bermeo", "amorebieta", "amorebieta-etxano", "gernika", "guernica",
    "gernika-lumo", "mungia", "ermua", "balmaseda", "sopelana", "sopela", "etxebarri", "arrigorriaga", "zalla",
    "gueñes", "ondarroa", "lekeitio", "markina", "elorrio", "berriz", "igorre", "trapagaran", "valle de trápaga",
    "muskiz", "abanto", "gorliz", "plentzia", "derio", "zamudio", "lemoa", "urduliz", "berango", "ugao", "orozko",
    "zierbena", "karrantza", "gordexola", "otxandio", "abadiño", "iurreta", "zornotza",
    # Gipuzkoa
    "san sebastián", "san sebastian", "donostia", "donostia-san sebastián", "irun", "irún", "errenteria", "rentería",
    "hernani", "lasarte", "lasarte-oria", "pasaia", "pasajes", "hondarribia", "fuenterrabía", "zarautz", "zumaia",
    "azpeitia", "azkoitia", "tolosa", "beasain", "ordizia", "andoain", "oñati", "oñate", "zumarraga", "legazpi",
    "legazpia", "urretxu", "lezo", "oiartzun", "usurbil", "getaria", "deba", "mutriku", "eibar", "elgoibar",
    "arrasate", "mondragón", "mondragon", "arrasate-mondragón", "bergara", "vergara", "eskoriatza", "aretxabaleta",
    "orio", "aia", "zestoa", "lazkao", "idiazabal", "segura", "villabona", "astigarraga", "urnieta", "soraluze",
    # Álava
    "vitoria", "vitoria-gasteiz", "gasteiz", "llodio", "laudio", "amurrio", "salvatierra", "agurain", "alegría-dulantzi",
    "oyón", "labastida", "laguardia", "iruña de oca",
    # Navarre
    "pamplona", "iruña", "iruñea", "tudela", "barañáin", "barañain", "burlada", "estella", "lizarra", "tafalla",
    "villava", "atarrabia", "ansoáin", "ansoain", "zizur mayor", "zizur", "berriozar", "egüés", "huarte", "alsasua",
    "altsasu", "baztan", "elizondo", "sangüesa", "peralta", "san adrián", "corella", "cintruénigo", "noáin", "olite",
    "lodosa", "mendavia", "viana", "castejón", "bera", "lesaka", "leitza", "etxarri-aranatz", "lekunberri", "aoiz",
    "mutilva", "sarriguren", "cizur", "orkoien", "artica",
    # French Basque Country
    "bayonne", "biarritz", "anglet", "hendaye", "saint-jean-de-luz", "ciboure", "saint-jean-pied-de-port",
    "mauléon-licharre", "mauléon", "hasparren", "ustaritz", "cambo-les-bains", "bidart", "urrugne", "boucau",
    "saint-pée-sur-nivelle", "espelette", "itxassou", "guéthary", "mouguerre", "saint-palais",
}
BASQUE_CLUBS = {"Athletic Club", "Real Sociedad", "Real Sociedad B", "Deportivo Alavés", "Eibar", "Osasuna"}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", s).split())


def tokens(name: str) -> set[str]:
    return {t for t in norm(name).split() if len(t) > 1}


def age_on(birth: str, day: date) -> int:
    b = date.fromisoformat(birth)
    return day.year - b.year - ((day.month, day.day) < (b.month, b.day))


def basque_place(place: str | None) -> bool:
    if not place:
        return False
    p = place.lower()
    # "Bilbao Spain", "Getxo, Vizcaya": the town is the first word or words.
    for town in BASQUE_TOWNS:
        if p == town or p.startswith(town + " ") or p.startswith(town + ","):
            return True
    return False


def load_profiles(raw: Path = RAW) -> list[dict]:
    with open(raw / "profiles.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def senior_side_map(players: list[dict], matched: dict[str, str], by_record: dict[str, dict]) -> dict[str, str]:
    """The profiles' name of each game club's senior side (as its players are listed) -> club id."""
    votes: dict[str, Counter] = defaultdict(Counter)
    for p in players:
        rec = by_record.get(matched.get(p["id"], ""))
        if rec and p.get("clubId") and rec["current_club_name"]:
            votes[norm(rec["current_club_name"])][p["clubId"]] += 1
    return {name: c.most_common(1)[0][0] for name, c in votes.items() if c.most_common(1)[0][1] >= 3}


def side_owner(side: str, senior: dict[str, str], parents: dict[str, str], by_name: dict[str, str]) -> str | None:
    """The game club whose academy a youth or reserve side belongs to (reserves count for the parent)."""
    special = norm(side)
    if special in RESERVE_NAMES:
        club = by_name.get(RESERVE_NAMES[special] or "")
        return parents.get(club, club) if club else None
    m = YOUTH_SIDE.search(side.strip())
    if not m:
        return None
    base = norm(side[: m.start()])
    club = senior.get(base)
    if club is None:
        # "FC Bayern Munich U19" vs "Bayern Munich": try without the legal-form words.
        stripped = norm(A._STRIP.sub(" ", base))
        club = next((cid for name, cid in senior.items() if norm(A._STRIP.sub(" ", name)) == stripped and stripped), None)
    return parents.get(club, club) if club else None


def nation_codes(players: list[dict]) -> dict[str, str]:
    out: dict[str, str] = {}
    for p in players:
        if p.get("nationalityName"):
            out.setdefault(p["nationalityName"].lower(), p["nationality"])
    out.update({"england": "ENG", "wales": "WAL", "scotland": "SCO", "northern ireland": "NIR", "ireland": "IRL",
                "korea, south": "KOR", "cote d'ivoire": "CIV", "côte d'ivoire": "CIV", "dr congo": "COD",
                "united states": "USA", "türkiye": "TUR", "turkey": "TUR", "czech republic": "CZE"})
    return out


def load_news(path: Path = NEWS) -> list[dict]:
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))


def stable_date(name: str, year: int) -> str:
    """A birth date for a player the news gives only a year for: fixed by his name, early-year births
    more likely (as in real academies)."""
    h = int(hashlib.sha1(name.encode()).hexdigest(), 16)
    month = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12][h % 18]
    return f"{year}-{month:02d}-{1 + (h >> 8) % 28:02d}"


def real_youth(players: list[dict], clubs: list[dict], leagues: list[dict], profiles: list[dict],
               matched: dict[str, str], news: list[dict], summer: date) -> list[dict]:
    """The real players each academy starts with."""
    by_record = {r["player_id"]: r for r in profiles}
    parents = A.reserve_parents(clubs)
    senior = senior_side_map(players, matched, by_record)
    league_of = {c["id"]: c["leagueId"] for c in clubs}
    country = {c["id"]: c["country"] for c in clubs}
    club_by_name = {c["name"]: c["id"] for c in clubs}
    codes = nation_codes(players)
    in_game = set(matched.values())
    # Players already in the game, by name words and birth year (for the news, which has no ids).
    known = defaultdict(list)
    for p in players:
        known[int(p["birthDate"][:4])].append(tokens(p["name"]))

    def eligible(birth: str, club: str) -> bool:
        a = age_on(birth, summer)
        return MIN_AGE <= a <= MAX_AGE + (1 if league_of.get(club) in LATE_LEAGUES else 0)

    def code_of(name: str | None, club: str) -> str:
        first = (name or "").split("  ")[0].strip().lower()
        return codes.get(first, country[club])

    out: dict[str, dict] = {}
    for r in profiles:
        side = r["current_club_name"]
        if not side or r["player_id"] in in_game:
            continue
        club = side_owner(side, senior, parents, club_by_name)
        if not club or not r["date_of_birth"]:
            continue
        try:
            if not eligible(r["date_of_birth"], club):
                continue
        except ValueError:
            continue
        name = re.sub(r"\s*\(\d+\)$", "", r["player_name"] or "").strip()
        if not name:  # a few records carry no name
            continue
        nat = code_of(r["citizenship"], club)
        height = float(r["height"] or 0) or None
        out[f"r{r['player_id']}"] = {
            "id": f"yr{r['player_id']}", "name": name,
            "birthDate": r["date_of_birth"], "nationality": nat, "position": POSITIONS.get(r["position"]),
            "height": round(height) if height and height > 140 else None, "clubId": club, "level": 0,
            "basque": basque_place(r["place_of_birth"]) or club == club_by_name.get("Athletic Club"),
            "from": "records",
        }

    # News: lift the level of players already found, add the rest.
    by_club = defaultdict(list)
    for y in out.values():
        by_club[y["clubId"]].append(y)
    # Young players in the profiles by name words, for news players given without a birth date.
    young_by_token: dict[str, list[dict]] = defaultdict(list)
    for r in profiles:
        if r["date_of_birth"][:4] >= "2005":
            for t in tokens(r["player_name"]):
                young_by_token[t].append(r)
    all_known = [tokens(p["name"]) for p in players]

    def lookup_birth(name: str) -> str | None:
        tk = tokens(name)
        if len(tk) < 2:
            return None
        hits = {r["player_id"]: r for t in tk for r in young_by_token.get(t, []) if tk <= tokens(r["player_name"])}
        dates = {r["date_of_birth"] for r in hits.values()}
        return dates.pop() if len(dates) == 1 else None

    added = lifted = guessed = 0
    for n in news:
        cid = club_by_name.get(n.get("club", ""))
        if not cid or not n.get("name"):
            continue
        cid = parents.get(cid, cid)
        level = LEVELS.get(n.get("level") or "", 1)
        birth_found = n.get("birthDate") or (None if n.get("birthYear") else lookup_birth(n["name"]))
        year = int(birth_found[:4]) if birth_found else n.get("birthYear")
        tk = tokens(n["name"])
        if not tk:
            continue
        hit = next((y for y in by_club[cid] if len(tk & tokens(y["name"])) >= min(2, len(tk))
                    and (year is None or abs(int(y["birthDate"][:4]) - year) <= 1)), None)
        if hit:
            hit["level"] = max(hit["level"], level)
            hit["debuted"] = hit.get("debuted") or bool(n.get("debuted"))
            lifted += 1
            continue
        estimated = False
        if not year:
            # No age anywhere: a first-team player by that name is already in the game, or the
            # news describes an academy player, whose age is estimated (17 or 18, younger for
            # the most talked-about).
            if len(tk) >= 2 and any(tk <= t for t in all_known):
                continue
            h = int(hashlib.sha1(n["name"].encode()).hexdigest(), 16)
            year = summer.year - (17 if level >= 2 else 18) - (h % 2)
            estimated = True
            guessed += 1
        birth = birth_found or stable_date(n["name"], int(year))
        if not eligible(birth, cid):
            continue
        if any(len(tk & t) >= min(2, len(tk)) for y in (year - 1, year, year + 1) for t in known.get(y, [])):
            continue  # already a first-team player in the game
        pos = n.get("position") if n.get("position") in GAME_POSITIONS else None
        y = {
            "id": "yn" + hashlib.sha1(f"{cid}|{n['name']}".encode()).hexdigest()[:10], "name": n["name"].strip(),
            "birthDate": birth, "nationality": code_of(n.get("nationality"), cid), "position": pos, "height": None,
            "clubId": cid, "level": level, "debuted": bool(n.get("debuted")),
            "basque": cid == club_by_name.get("Athletic Club"), "from": "news",
            **({"ageEstimated": True} if estimated else {}),
        }
        out[y["id"]] = y
        by_club[cid].append(y)
        added += 1
    print(f"real youth: {len(out)} players ({added} from the news alone, {lifted} found in both, "
          f"{guessed} with an estimated age)")
    return list(out.values())


def _spells(detail: dict) -> list[tuple[str, int | None, str]]:
    """Youth and senior spells, (team, team id or None, start date), in order."""
    s = [(t, None, start) for t, start in detail.get("youthClubs") or [] if start]
    s += [(t, tid, start) for t, tid, start in detail.get("seniorClubs") or [] if start]
    return sorted(s, key=lambda e: e[2])


def training(players: list[dict], details: dict[int, dict | None], alias: dict[str, str],
             fotmob_to_club: dict[int, str], clubs: list[dict]) -> dict[str, dict]:
    """Where each player was trained: the club and the country where he spent three seasons
    between 15 and 21. Player id -> {"trainedAt": club id or None, "trainedIn": country or None}."""
    country = {c["id"]: c["country"] for c in clubs}
    league_country = {c["id"]: c["country"] for c in clubs}
    out = {}
    for p in players:
        d = details.get(int(p["id"][1:])) if p["id"][1:].isdigit() else None
        at = into = None
        if d:
            spells = _spells(d)
            by_club, by_country = Counter(), Counter()
            born = date.fromisoformat(p["birthDate"])
            for age in range(15, 21):
                day = date(born.year + age, 9, 1) if born.month < 9 else date(born.year + age + 1, 3, 1)
                cur = [e for e in spells if e[2] <= day.isoformat()]
                if not cur:
                    continue
                team, tid, _ = cur[-1]
                club = (fotmob_to_club.get(tid) if tid else None) or A.match_club(team, alias)
                if club:
                    by_club[club] += 1
                    by_country[country[club]] += 1
            if by_club and by_club.most_common(1)[0][1] >= 3:
                at = by_club.most_common(1)[0][0]
            if by_country and by_country.most_common(1)[0][1] >= 3:
                into = by_country.most_common(1)[0][0]
        if into is None and p.get("clubId"):
            # No career record: a player of the league's own nationality was trained there.
            if ASSOCIATION.get(p["nationality"]) == league_country.get(p["clubId"]):
                into = league_country[p["clubId"]]
        out[p["id"]] = {"trainedAt": at, "trainedIn": into}
    return out


def basque_players(players: list[dict], matched: dict[str, str], by_record: dict[str, dict],
                   trained: dict[str, dict], clubs: list[dict]) -> set[str]:
    """Players Athletic Club may field: born in the Basque Country, trained at a Basque club, or
    already at Athletic."""
    basque_ids = {c["id"] for c in clubs if c["name"] in BASQUE_CLUBS}
    athletic = next((c["id"] for c in clubs if c["name"] == "Athletic Club"), None)
    out = set()
    for p in players:
        rec = by_record.get(matched.get(p["id"], ""))
        if (rec and basque_place(rec["place_of_birth"])) or trained.get(p["id"], {}).get("trainedAt") in basque_ids \
                or p.get("clubId") == athletic:
            out.add(p["id"])
    return out


def academy_nations(youth: list[dict], players: list[dict], trained: dict[str, dict]) -> dict[str, dict[str, float]]:
    """Each academy's nationality mix: its real youth players and the graduates it produced."""
    mix: dict[str, Counter] = defaultdict(Counter)
    for y in youth:
        mix[y["clubId"]][y["nationality"]] += 1
    for p in players:
        at = trained.get(p["id"], {}).get("trainedAt")
        if at:
            mix[at][p["nationality"]] += 1
    out = {}
    for club, c in mix.items():
        n = sum(c.values())
        if n >= 5:
            out[club] = {k: round(v / n, 3) for k, v in c.most_common(12) if v / n >= 0.02}
    return out
