"""
International football data: every national team's strength, and the real state of the
competitions running when a save starts.

Sources (nothing else is fetched):
- eloratings.net (World Football Elo Ratings): today's rating of every national team (World.tsv),
  the team names (en.teams.tsv) and the members of each confederation (UEFA.tsv, CAF.tsv,
  CONMEBOL.tsv, AFC.tsv, CONCACAF.tsv, OFC.tsv).
- English Wikipedia through the MediaWiki API (page wikitext): the 2026-27 UEFA Nations League A
  to D, UEFA Euro 2028 qualifying and 2027 Africa Cup of Nations qualification, for their groups
  and the results played so far ({{Football box}}: date, the two teams' FIFA codes, the score).
- Wikipedia's "List of FIFA country codes" (saved by managers.py) to turn Elo's team names into
  the FIFA codes the game's players carry.

Rules: at most one request a second, generic User-Agent; every response is saved under
pipeline/data/raw/international/ and not fetched again; the build only reads saved files.

Usage (from the project root):
    python pipeline/international.py fetch
    python pipeline/international.py build    # writes public/data/international.json
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "data" / "raw" / "international"
OUT = ROOT.parent / "public" / "data" / "international.json"
WORLD = ROOT.parent / "public" / "data" / "world.json"
ELO = "https://www.eloratings.net/"
WP_API = "https://en.wikipedia.org/w/api.php"
UA = "PitchsideGM-data/1.0 (free browser game; data pipeline)"
CONFEDERATIONS = ["UEFA", "CAF", "CONMEBOL", "AFC", "CONCACAF", "OFC"]
PAGES = {
    "nlA": "2026–27 UEFA Nations League A",
    "nlB": "2026–27 UEFA Nations League B",
    "nlC": "2026–27 UEFA Nations League C",
    "nlD": "2026–27 UEFA Nations League D",
}
# Competitions whose groups each have their own article: key -> title prefix (" Group A" to " Group L").
GROUP_PAGES = {
    "euroQual": "UEFA Euro 2028 qualifying",
    "afconQual": "2027 Africa Cup of Nations qualification",
}
LETTERS = "ABCDEFGHIJKL"
# Wikipedia's flag codes that differ from the FIFA codes the game uses.
WP_CODES = {"KOS": "KVX", "DRC": "COD"}
# The game's players carry a few FotMob codes that differ from FIFA's.
GAME_CODES = {"ANT": "ATG", "LIB": "LBN", "STL": "LCA"}
# Elo's names that the FIFA list spells differently.
ALIASES = {
    "Ivory Coast": "CIV", "DR Congo": "COD", "Congo": "CGO", "Czechia": "CZE", "Türkiye": "TUR", "Turkey": "TUR",
    "Cape Verde": "CPV", "Kosovo": "KVX", "North Macedonia": "MKD", "Republic of Ireland": "IRL", "Ireland": "IRL",
    "South Korea": "KOR", "North Korea": "PRK", "China": "CHN", "United States": "USA", "Bosnia and Herzegovina": "BIH",
    "Curaçao": "CUW", "São Tomé and Príncipe": "STP", "Eswatini": "SWZ", "Gambia": "GAM", "Iran": "IRN",
    "Saint Kitts and Nevis": "SKN", "Saint Lucia": "LCA", "Saint Vincent and the Grenadines": "VIN",
    "Chinese Taipei": "TPE", "Taiwan": "TPE", "Palestine": "PLE", "Kyrgyzstan": "KGZ", "Brunei": "BRU", "Laos": "LAO",
    "Vietnam": "VIE", "East Timor": "TLS", "Timor-Leste": "TLS", "Macau": "MAC", "Hong Kong": "HKG",
    "Guadeloupe": "GLP", "Martinique": "MTQ", "French Guiana": "GUF", "Sint Maarten": "SMA", "Bonaire": "BOE",
    "Saint Martin": "SMN", "Tahiti": "TAH", "Réunion": "REU", "Mayotte": "MYT", "Zanzibar": "ZAN",
    "Northern Mariana Islands": "NMI", "Greenland": "GRL", "Equatorial Guinea": "EQG", "Guinea-Bissau": "GNB",
    "Central African Republic": "CTA", "South Sudan": "SSD", "Comoros": "COM", "Mauritania": "MTN",
}

_last = [0.0]


def get(url: str, params: dict | None = None) -> requests.Response:
    for attempt in range(5):
        wait = 3 - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        r = requests.get(url, params=params, headers={"User-Agent": UA}, timeout=60)
        _last[0] = time.time()
        if r.status_code != 429:
            break
        time.sleep(int(r.headers.get("Retry-After", "30")) + 10 * attempt)
    r.raise_for_status()
    return r


def fetch() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    for name in ["World.tsv", "en.teams.tsv"] + [f"{c}.tsv" for c in CONFEDERATIONS]:
        p = RAW / name
        if not p.exists():
            p.write_bytes(get(ELO + name).content)
            print("  elo", name, flush=True)
    pages = dict(PAGES)
    for key, title in GROUP_PAGES.items():
        for g in LETTERS:
            pages[f"{key}-{g}"] = f"{title} Group {g}"
    for key, title in pages.items():
        p = RAW / f"{key}.json"
        if not p.exists():
            r = get(WP_API, {"action": "parse", "page": title, "prop": "wikitext", "format": "json", "formatversion": 2})
            p.write_text(r.text, encoding="utf-8")
            print("  wikipedia", title, flush=True)


def read_tsv(name: str) -> list[list[str]]:
    return [line.split("\t") for line in (RAW / name).read_text(encoding="utf-8").splitlines() if line.strip()]


def elo_teams() -> list[dict]:
    """Every rated national team: Elo's two-letter code, name, rating and confederation."""
    names = {row[0]: row[1] for row in read_tsv("en.teams.tsv") if len(row) >= 2}
    conf: dict[str, str] = {}
    for c in CONFEDERATIONS:
        for row in read_tsv(f"{c}.tsv"):
            if len(row) > 3:
                conf.setdefault(row[2], c)
    out = []
    for row in read_tsv("World.tsv"):
        if len(row) > 3 and row[2] in conf:
            out.append({"elo2": row[2], "name": names.get(row[2], row[2]), "elo": int(row[3].replace("−", "-")), "conf": conf[row[2]]})
    return out


def fifa_code(name: str) -> str | None:
    if name in ALIASES:
        return ALIASES[name]
    sys.path.insert(0, str(ROOT))
    import managers as M  # noqa: E402  (the FIFA list it saved)
    return M.country_code(name)


def wikitext(key: str) -> str:
    return json.loads((RAW / f"{key}.json").read_text(encoding="utf-8"))["parse"]["wikitext"]


FB = re.compile(r"\{\{\s*fb(?:-rt)?\s*\|\s*([A-Z]{3})", re.I)


def team_of(text: str) -> str | None:
    """A FIFA code, or a slot filled later: "W-QF1" / "L-QF1" (the winner or loser of a tie)."""
    slot = re.search(r"(Winner|Loser)\s*\{\{abbr\|([A-Z0-9]+)", text)
    if slot:
        return f"{slot.group(1)[0]}-{slot.group(2)}"
    t = FB.search(text)
    return WP_CODES.get(t.group(1).upper(), t.group(1).upper()) if t else None


def football_boxes(text: str, group: str | None = None) -> list[dict]:
    """Each {{Football box}} with its group (`group`, else the last heading above it when that
    heading is a "Group X"): date, the two teams' FIFA codes and the score when played."""
    out = []
    heads = [(m.start(), m.group(1).strip()) for m in re.finditer(r"^={2,4}\s*([^=]+?)\s*={2,4}\s*$", text, flags=re.M)]
    for m in re.finditer(r"\{\{\s*Football box(.*?)\n\}\}", text, flags=re.S):
        body = m.group(1)
        field = lambda k: (re.search(rf"\|\s*{k}\s*=\s*(.*)", body) or [None, ""])[1].strip()
        d = re.search(r"Start date\|(\d{4})\|(\d{1,2})\|(\d{1,2})", field("date"))
        t1, t2 = team_of(field("team1")), team_of(field("team2"))
        if not (d and t1 and t2):
            continue
        sc = re.match(r"\[?[^\]]*?\s*(\d+)\s*[–\-−]\s*(\d+)", re.sub(r"\[\S+\s", "", field("score")))
        head = None
        for pos, name in heads:
            if pos < m.start():
                head = name
        g = group or (head if head and head.startswith("Group ") else None)
        out.append({
            "date": f"{int(d.group(1)):04d}-{int(d.group(2)):02d}-{int(d.group(3)):02d}",
            "home": t1, "away": t2, "group": g, "stage": None if g else head,
            "score": [int(sc.group(1)), int(sc.group(2))] if sc else None,
        })
    return out


def groups_of(matches: list[dict]) -> dict[str, list[str]]:
    groups: dict[str, list[str]] = {}
    for x in matches:
        if not x["group"]:
            continue
        g = groups.setdefault(x["group"].replace("Group ", ""), [])
        for t in (x["home"], x["away"]):
            if t not in g:
                g.append(t)
    return groups


def build() -> None:
    nations, missing = [], []
    for t in elo_teams():
        code = fifa_code(t["name"])
        if not code:
            missing.append(t["name"])
            continue
        nations.append({"code": code, "name": t["name"], "conf": t["conf"], "elo": t["elo"]})
    seen = set()
    nations = [n for n in nations if not (n["code"] in seen or seen.add(n["code"]))]
    comps = {}
    for key in PAGES:
        boxes = football_boxes(wikitext(key))
        comps[key] = {"groups": groups_of(boxes), "matches": boxes}
    for key in GROUP_PAGES:
        texts = [wikitext(f"{key}-{g}") for g in LETTERS if (RAW / f"{key}-{g}.json").exists()]
        boxes = [b for g, t in zip(LETTERS, texts) for b in football_boxes(t, f"Group {g}")]
        comps[key] = {"groups": groups_of(boxes), "matches": boxes}
        # The ties a "Winner QF1" slot comes from: QF1 -> the two teams.
        slots = {}
        for m in re.finditer(r"\{\{abbr\|(QF\d)\|[^}]*\}\}\s*\(\[\[([^|\]]+)[^\]]*\]\]\s*v\s*\[\[([^|\]]+)", "\n".join(texts)):
            teams = [fifa_code(n.replace(" national football team", "")) for n in (m.group(2), m.group(3))]
            slots[m.group(1)] = teams
        if slots:
            comps[key]["slots"] = dict(sorted(slots.items()))
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    have = {p["nationality"] for p in world["players"]} | {p["nationality"] for p in (world.get("europe") or {}).get("players", [])}
    codes = {n["code"] for n in nations}
    out = {"version": world.get("version"), "nations": nations, "aliases": GAME_CODES, "competitions": comps}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"nations: {len(nations)} (no FIFA code for: {missing})")
    print(f"game nationalities without a rating: {sorted(c for c in have - codes if GAME_CODES.get(c) not in codes)}")
    for key, c in comps.items():
        played = sum(1 for x in c["matches"] if x["score"])
        print(f"{key}: {len(c['groups'])} groups, {len(c['matches'])} matches ({played} played): "
              + "; ".join(f"{g} {','.join(ts)}" for g, ts in list(c["groups"].items())[:4]))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch":
        fetch()
    elif cmd == "build":
        build()
    else:
        print(__doc__)
