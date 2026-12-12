"""
The three European competitions as they really stand this season, from the saved FotMob pages
of the Champions League (42), Europa League (73) and Conference League (10216):

- each competition's 36 clubs and its real league-phase draw, with dates and the results so far;
- the clubs from countries outside the game (Celtic, Salzburg, Slavia...): name, FotMob id and
  badge, and their country and strength from ClubElo (today's ratings on the saved clubelo.com
  page, matched by name). The game builds made-up squads for them at that strength.

Nothing is fetched here: fetch.py europe saves the pages, managers.py the ClubElo page.
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime

import fetch
import managers as M

COMPS = {42: "ucl", 73: "uel", 10216: "uecl"}
BADGE = "https://images.fotmob.com/image_resources/logo/teamlogo/{}.png"
# FotMob name -> ClubElo name, where the words don't match.
ELO_ALIASES = {
    "Olympiacos": "Olympiakos", "Salzburg": "rbsalzburg", "CSKA Sofia": "CSKASofia", "AGF": "Aarhus",
    "FC København": "FCKobenhavn", "Mjällby": "Mjaellby", "Heart of Midlothian": "Hearts",
    "Pafos FC": "Paphos", "Riga FC": "FKRiga", "KuPS": "Kuopio", "Inter Club d'Escaldes": "Escaldes",
    "Lincoln Red Imps FC": "Lincoln", "Union St.Gilloise": "St Gillis", "Sparta Prague": "Sparta Praha",
    "Slavia Prague": "Slavia Praha", "Levski Sofia": "Levski", "Hapoel Beer Sheva": "Beer-Sheva",
    "Universitatea Craiova": "Craiova", "Omonia Nicosia": "Omonia", "Sporting CP": "Sporting",
    # The game's own clubs
    "Hamburger SV": "Hamburg", "Borussia Mönchengladbach": "Gladbach", "Paris Saint-Germain": "Paris SG",
    "Deportivo A Coruña": "Depor", "Erzurumspor FK": "Erzurum BB",
}
# UEFA's 2026/27 knockout calendar (the Wednesday of each week; the Europa and Conference League
# play the Thursday) and finals, and the 2026 Super Cup (PSG 2-1 Aston Villa, Salzburg, 12 August).
# Source: uefa.com's 2026/27 match calendars.
CALENDAR = {
    "2026/2027": {
        "playoff": ["2027-02-17", "2027-02-24"], "r16": ["2027-03-10", "2027-03-17"],
        "quarters": ["2027-04-07", "2027-04-14"], "semis": ["2027-04-28", "2027-05-05"],
        "finals": {"ucl": "2027-06-05", "uel": "2027-05-26", "uecl": "2027-06-02"},
    },
}
SUPER_CUP = {
    "2026/2027": {"home": 9847, "away": 10252, "date": "2026-08-12", "result": {"homeGoals": 2, "awayGoals": 1}},
}
DROP = {"fc", "fk", "nk", "sk", "afc", "cf", "sc", "ac", "bk", "if", "club", "kv", "ks", "sv", "the", "cd", "jk"}


def words(name: str) -> list[str]:
    s = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c)).lower()
    s = s.replace("ø", "o").replace("æ", "ae").replace("ł", "l").replace("đ", "d").replace("ı", "i")
    return [w for w in re.sub(r"[^a-z0-9 ]", " ", s).split() if w not in DROP]


def elo_match(name: str, clubs: list[dict]) -> dict | None:
    """The ClubElo club for a FotMob name: an alias, the same words, else the top-flight club
    sharing a word with the highest rating."""
    alias = ELO_ALIASES.get(name)
    if alias:
        for c in clubs:
            if alias in (c["name"], c["shown"]) or words(alias) == words(c["name"]):
                return c
    key = words(name)
    same = [c for c in clubs if words(c["name"]) == key or words(c["shown"]) == key]
    if same:
        return max(same, key=lambda c: c["elo"])
    near = [c for c in clubs if c["level"] == 1 and set(key) & set(words(c["shown"]))]
    return max(near, key=lambda c: c["elo"]) if len(near) == 1 else None


def rows_of(league: dict) -> list[dict]:
    t = league["table"][0]["data"]
    return t.get("table", {}).get("all") or t["tables"][0]["table"]["all"]


def build(game_fotmob_ids: set[int]) -> dict:
    """{"season", "competitions": {ucl|uel|uecl: {clubs, fixtures}}, "others": [...]}. Club ids are
    "c" + FotMob id, as everywhere in the game."""
    elo_clubs, _ = M.clubelo_current()
    comps: dict[str, dict] = {}
    others: dict[int, dict] = {}
    season = None
    for lid, cid in COMPS.items():
        league = fetch.league_obj(lid)
        season = season or league["details"].get("selectedSeason")
        rows = rows_of(league)
        fixtures = []
        for m in league["fixtures"]["allMatches"]:
            st = m["status"]
            if st.get("cancelled"):
                continue
            result = None
            if st.get("finished") and st.get("scoreStr"):
                h, a = (int(x) for x in st["scoreStr"].split(" - "))
                result = {"homeGoals": h, "awayGoals": a}
            fixtures.append({
                "round": int(m["round"]),
                "date": datetime.fromisoformat(st["utcTime"].replace("Z", "+00:00")).date().isoformat(),
                "homeId": f"c{m['home']['id']}", "awayId": f"c{m['away']['id']}", "result": result,
            })
        comps[cid] = {"clubs": [f"c{r['id']}" for r in rows], "fixtures": fixtures}
        for r in rows:
            fid = int(r["id"])
            if fid in game_fotmob_ids or fid in others:
                continue
            elo = elo_match(r["name"], elo_clubs)
            others[fid] = {
                "id": f"c{fid}", "fotmobId": fid, "name": r["name"], "shortName": r.get("shortName") or r["name"],
                "badgeUrl": BADGE.format(fid), "country": elo["country"] if elo else None,
                "elo": elo["elo"] if elo else None, "entered": cid,
            }
    missing = [o["name"] for o in others.values() if o["elo"] is None]
    if missing:
        print(f"  europe: no ClubElo match for {', '.join(missing)}")
    out = {"season": season, "competitions": comps, "others": sorted(others.values(), key=lambda o: -(o["elo"] or 0))}
    if season in CALENDAR:
        out["calendar"] = CALENDAR[season]
    sc = SUPER_CUP.get(season)
    if sc and {sc["home"], sc["away"]} <= game_fotmob_ids | set(others):
        out["superCup"] = {"homeId": f"c{sc['home']}", "awayId": f"c{sc['away']}", "date": sc["date"], "result": sc["result"]}
    return out


def club_elo(name: str, country: str, elo_clubs: list[dict]) -> float | None:
    """ClubElo rating of one of the game's clubs (matched within its country)."""
    pool = [e for e in elo_clubs if e["country"] == country]
    c = elo_match(name, pool)
    if not c:
        # "Newcastle United" is ClubElo's "Newcastle": its words are all in the name, and no other club's are.
        key = set(words(name))
        inside = [e for e in pool if e["level"] <= 2 and set(words(e["shown"])) <= key]
        c = inside[0] if len(inside) == 1 else None
    return c["elo"] if c else None


if __name__ == "__main__":
    import json
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    world = json.loads((M.WORLD).read_text(encoding="utf-8"))
    have = {c["source"]["fotmobId"] for c in world["clubs"] if c.get("source")}
    out = build(have)
    for o in out["others"]:
        print(o["name"], o["country"], o["elo"], o["entered"])
    print(len(out["others"]), {k: (len(v["clubs"]), len(v["fixtures"])) for k, v in out["competitions"].items()})
