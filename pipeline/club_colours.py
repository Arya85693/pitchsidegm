"""Club colours: each club's second colour, for the game's club theme.

FotMob gives one colour per club, a good shade of its main one (build_world.py). The second comes
from Wikidata's official colours (P6364) on the club's item, found through the Wikipedia article the
manager pipeline matched it to (managers.py, all cached). The first official colour of a different
family from the main one is the second (Barcelona garnet and blue, Galatasaray red and yellow, Inter
navy and black), in a football shade rather than Wikidata's pure one. A club with none there takes
it from its Wikipedia navigation box, whose colours editors set to the club's (Lens red with yellow,
West Ham claret with sky blue), a real colour before white or black. A club with neither falls back
on white or near-black, whichever stands out against the main colour.
The European guest clubs are found by a Wikipedia search: the first hit Wikidata calls a football club.

    python pipeline/club_colours.py fetch   # colour names from Wikidata (cached), writes data/club_colours.json
    python pipeline/club_colours.py patch   # puts them into public/data/world.json without a rebuild
"""
from __future__ import annotations

import colorsys
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "data" / "club_colours.json"
WORLD = ROOT.parent / "public" / "data" / "world.json"

# Football shades for Wikidata's colour names, and the family each belongs to.
SHADES: dict[str, tuple[str, str]] = {
    "white": ("white", "#FFFFFF"), "black": ("black", "#111111"),
    "red": ("red", "#D7141A"), "scarlet": ("red", "#D7141A"), "vermilion": ("red", "#D7141A"),
    "crimson": ("red", "#A6192E"), "dark red": ("red", "#8B1A2B"), "maroon": ("red", "#7A1E3A"),
    "claret": ("red", "#7A263A"), "burgundy": ("red", "#7A1E3A"), "garnet": ("red", "#A50044"),
    "wine": ("red", "#7A1E3A"), "grenadine": ("red", "#A50044"), "bordeaux": ("red", "#7A263A"),
    "blue": ("blue", "#1F4FA3"), "royal blue": ("blue", "#1F4FA3"), "cobalt blue": ("blue", "#1F4FA3"),
    "navy blue": ("blue", "#13294B"), "navy": ("blue", "#13294B"), "dark blue": ("blue", "#13294B"),
    "sky blue": ("blue", "#6CABDD"), "light blue": ("blue", "#6CABDD"), "azure": ("blue", "#2E86DE"),
    "celeste": ("blue", "#6CABDD"), "cyan": ("blue", "#00A3E0"), "turquoise": ("blue", "#00A3AD"),
    "yellow": ("yellow", "#FDD000"), "gold": ("yellow", "#C9A227"), "golden": ("yellow", "#C9A227"),
    "amber": ("yellow", "#F2A900"), "orange": ("orange", "#F47A20"),
    "green": ("green", "#00843D"), "dark green": ("green", "#0B5D3B"), "light green": ("green", "#7BC043"),
    "lime": ("green", "#7BC043"), "emerald": ("green", "#009B4E"),
    "purple": ("purple", "#5B2C83"), "violet": ("purple", "#5B2C83"), "lilac": ("purple", "#9B7BB8"),
    "mauve": ("purple", "#9B7BB8"),
    "pink": ("pink", "#F4A6C6"), "magenta": ("pink", "#D6338A"),
    "grey": ("grey", "#A7A9AC"), "gray": ("grey", "#A7A9AC"), "silver": ("grey", "#A7A9AC"),
    "brown": ("brown", "#6B4226"),
}


def family(hex_color: str) -> str:
    """The colour family of a hex colour: white, black, grey, or a hue."""
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    hue, light, sat = colorsys.rgb_to_hls(r, g, b)
    if light >= 0.9:
        return "white"
    if light <= 0.12:
        return "black"
    if sat < 0.15:
        return "grey"
    deg = hue * 360
    if deg < 15 or deg >= 335:
        return "red"
    if deg < 40:
        return "orange" if light > 0.3 else "brown"
    if deg < 70:
        return "yellow"
    if deg < 170:
        return "green"
    if deg < 260:
        return "blue"
    if deg < 300:
        return "purple"
    return "pink" if light > 0.6 else "red"


def readable_on(hex_color: str) -> str:
    """White or near-black, whichever stands out against the colour (as build_world.py)."""
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return "#111111" if 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 else "#FFFFFF"


def official(entity: dict, labels: dict[str, str], hexes: dict[str, str]) -> list[tuple[str, str, str]]:
    """(name, family, shade) of the club's official colours, in Wikidata's order."""
    out = []
    for claim in (entity.get("claims") or {}).get("P6364", []):
        if claim.get("rank") == "deprecated":
            continue
        qid = ((claim.get("mainsnak") or {}).get("datavalue") or {}).get("value", {}).get("id")
        name = labels.get(qid or "", "").lower()
        if name in SHADES:
            fam, shade = SHADES[name]
        elif qid in hexes:
            shade = "#" + hexes[qid].upper()
            fam = family(shade)
        else:
            continue
        out.append((name, fam, shade))
    return out


def _hue(hex_color: str) -> float:
    h = hex_color.lstrip("#")
    return colorsys.rgb_to_hls(*(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))[0] * 360


def same_colour(a: str, b: str) -> bool:
    """One family, or two hues close enough to read as one (Wolves' gold on their orange-gold)."""
    fa, fb = family(a), family(b)
    if fa == fb:
        return True
    plain = {"white", "black", "grey"}
    if fa in plain or fb in plain:
        return False
    d = abs(_hue(a) - _hue(b)) % 360
    return min(d, 360 - d) < 35


PLAIN = {"white", "black", "grey"}

# Second colours the sources get wrong, set by hand (club colours don't change). By FotMob id.
FIXED: dict[str, tuple[str, str]] = {
    "c9823": ("#FFFFFF", "Bayern München: red and white (the box's blue is the Bavarian flag's)"),
    "c10156": ("#FFFFFF", "Dinamo Zagreb: blue and white"),
    "c7800": ("#111111", "Gençlerbirliği: red and black"),
    "c9851": ("#111111", "Rennes: red and black"),
    "c9747": ("#111111", "Guingamp: red and black"),
}

# Main colours FotMob gets wrong, set by hand the same way. By FotMob id.
FIXED_MAIN: dict[str, tuple[str, str]] = {
    "c9789": ("#FDE100", "Borussia Dortmund: yellow (FotMob has a dark gold)"),
}


def main_colour(cid: str, fotmob: str) -> str:
    """The club's main colour: FotMob's, unless it is fixed by hand."""
    return FIXED_MAIN[cid][0] if cid in FIXED_MAIN else fotmob


def hex_of(value: str) -> str | None:
    """A CSS colour from a style: #hex, or a name the shades know."""
    v = value.strip().lower()
    if re.fullmatch(r"#[0-9a-f]{6}", v):
        return v.upper()
    if re.fullmatch(r"#[0-9a-f]{3}", v):
        return "#" + "".join(c * 2 for c in v[1:]).upper()
    return SHADES[v][1] if v in SHADES else None


def navbox_colours(text: str | None) -> list[str]:
    """Background, border and text colours of a navigation box's title or base style."""
    if not text:
        return []
    for key in ("titlestyle", "basestyle", "abovestyle"):
        m = re.search(rf"\|\s*{key}\s*=\s*([^\n]*)", text)
        if not m or "background" not in m.group(1):
            continue
        style = m.group(1)
        found = [re.search(r"background(?:-color)?\s*:\s*([#\w]+)", style),
                 re.search(r"box-shadow border\s*\|[^|]*\|\s*([#\w]+)", style)
                 or re.search(r"border(?:-color)?\s*:[^;]*?(#[0-9a-fA-F]{3,6})", style),
                 re.search(r"(?<![-\w])color\s*:\s*([#\w]+)", style)]
        return [h for h in (hex_of(f.group(1)) for f in found if f) if h]
    return []


def second_colour(primary: str, colours: list[tuple[str, str, str]], navbox: list[str] = ()) -> tuple[str, str]:
    """The club's second colour, and where it came from: Wikidata's official colours in their order,
    then the navigation box's (a real colour first; of white and black, its text colour before its
    border, grey last), then white or near-black against the main colour."""
    for _, _, shade in colours:
        if not same_colour(primary, shade):
            return shade, "wikidata"
    others = [c for c in navbox if not same_colour(primary, c)]
    real = [c for c in others if family(c) not in PLAIN]
    plain = [c for c in reversed(others) if family(c) in ("white", "black")] + [c for c in others if family(c) == "grey"]
    for c in real + plain:
        return c, "navbox"
    return readable_on(primary), "contrast"


NOT_CLUB_PAGE = re.compile(r"season|^List|women|W\.F\.C|Ladies|reserves|Academy|in European football|"
                           r"Stadion|Stadium|Arena|derby|records|futsal|\bII$|\bB$", re.I)
FOOTBALL_CLUB = {"Q476028", "Q103229495"}  # association football club; the same, as some clubs are typed


def search_titles(M, clubs: list[dict]) -> dict[str, str]:
    """Wikipedia articles for clubs outside the league tables: the first search hit that Wikidata
    calls a football club."""
    hits = {c["id"]: [h for h in M.wp_search(f'{c["name"]} football club', fetch=True) if not NOT_CLUB_PAGE.search(h)]
            for c in clubs}
    M.PROPS.fetch([h for hs in hits.values() for h in hs])
    qids = {h: (M.PROPS.get(h) or {}).get("wikidata") for hs in hits.values() for h in hs}
    M.WIKIDATA.fetch([q for q in qids.values() if q])
    out = {}
    for cid, hs in hits.items():
        for h in hs:
            claims = ((M.WIKIDATA.get(qids[h]) or {}).get("claims") or {}).get("P31", [])
            kinds = {((c.get("mainsnak") or {}).get("datavalue") or {}).get("value", {}).get("id") for c in claims}
            if FOOTBALL_CLUB & kinds:
                out[cid] = M.PROPS.canonical(h) or h
                break
    return out


def fetch() -> None:
    import managers as M
    world = M.read_json(M.WORLD)
    clubs = world["clubs"] + world["europe"]["others"]
    changes, personnel = M.all_season_rows()
    titles = M.match_world_clubs(world["clubs"], changes, personnel)
    titles.update(search_titles(M, [c for c in clubs if c["id"] not in titles]))
    M.PROPS.fetch(titles.values())
    M.PAGES.fetch([f"Template:{t}" for t in titles.values()])
    qid_of = {cid: (M.PROPS.get(t) or {}).get("wikidata") for cid, t in titles.items()}
    M.WIKIDATA.fetch([q for q in qid_of.values() if q])
    colour_ids = set()
    for q in qid_of.values():
        for claim in ((M.WIKIDATA.get(q) or {}).get("claims") or {}).get("P6364", []):
            v = ((claim.get("mainsnak") or {}).get("datavalue") or {}).get("value", {}).get("id")
            if v:
                colour_ids.add(v)
    M.WIKIDATA.fetch(colour_ids, props="labels|claims")
    labels, hexes = {}, {}
    for v in colour_ids:
        e = M.WIKIDATA.get(v) or {}
        labels[v] = ((e.get("labels") or {}).get("en") or {}).get("value", "")
        h = ((e.get("claims") or {}).get("P465") or [{}])[0].get("mainsnak", {}).get("datavalue", {}).get("value")
        if h:
            hexes[v] = h
    out = {}
    for c in clubs:
        if not c.get("colors"):
            continue
        q = qid_of.get(c["id"])
        colours = official(M.WIKIDATA.get(q) or {}, labels, hexes) if q else []
        t = titles.get(c["id"])
        box = navbox_colours((M.PAGES.get(f"Template:{t}") or {}).get("text")) if t else []
        shade, source = second_colour(c["colors"]["primary"], colours, box)
        if c["id"] in FIXED:
            shade, source = FIXED[c["id"]][0], "fixed"
        out[c["id"]] = {"club": c["shortName"], "wikipedia": t, "secondary": shade, "from": source,
                        "official": [n for n, _, _ in colours], "navbox": box}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    by = {s: sum(1 for v in out.values() if v["from"] == s) for s in ("wikidata", "navbox", "contrast", "fixed")}
    print(f"{len(out)} clubs: second colour from Wikidata {by['wikidata']}, navigation box {by['navbox']}, "
          f"white or black {by['contrast']}, fixed by hand {by['fixed']}")


def load() -> dict[str, dict]:
    return json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}


def patch() -> None:
    """Puts the second colours into world.json in place, leaving everything else as it is."""
    text = WORLD.read_text(encoding="utf-8")
    world = json.loads(text)
    got = load()
    changed = 0
    for c in world["clubs"] + [o for o in world["europe"]["others"] if o.get("colors")]:
        g = got.get(c["id"])
        want = g["secondary"] if g else readable_on(c["colors"]["primary"])
        if c["colors"].get("secondary") != want:
            c["colors"]["secondary"] = want
            changed += 1
    WORLD.write_text(json.dumps(world, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"world.json: {changed} clubs' second colour changed")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "fetch"
    {"fetch": fetch, "patch": patch}[cmd]()
