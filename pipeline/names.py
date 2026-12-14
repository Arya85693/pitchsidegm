"""Name data for generated players: data/names/<CODE>.json -> public/data/names.json.

Each source file holds a nation's heritage groups with boys' first names and surnames weighted by
how common they are (official birth and surname statistics where they exist; see each file's
sources and notes). This script checks and tidies them for the game: merged duplicates, shares
summing to 1, weights scaled to whole numbers, and how often the long tail of rarer names should
come from the nation's real players (names.ts).
"""
from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "data" / "names"
OUT = ROOT.parent / "public" / "data" / "names.json"

# Nations whose players write Dutch surname prefixes in lower case after a first name ("Daan de Jong").
LOWER_PREFIX = {"NED", "SUR", "CUW", "ARU"}

# Groups whose names belong to the nation's own population; they take part of their names from
# the nation's real players (the rest of a group's names are its own lists).
NATIVE = {"native", "basque", "catalan", "galician", "flemish", "walloon", "walloon_brussels", "francophone", "german_swiss",
          "french_swiss", "italian_swiss", "swiss_german", "swiss_french", "swiss_italian", "welsh", "scottish", "irish", "english"}

# Rough share of people whose surname is in the lists (about the top 150) and of boys whose first
# name is (about the top 100): the rest come from real players' names. Surnames are concentrated
# in Iberia and Wales, spread thin in France and Italy.
COVERAGE = {
    #       first  last
    "ENG": (0.75, 0.30), "WAL": (0.75, 0.60), "SCO": (0.75, 0.35), "IRL": (0.80, 0.40), "NIR": (0.80, 0.30),
    "FRA": (0.65, 0.10), "BEL": (0.65, 0.15), "ESP": (0.85, 0.55), "POR": (0.85, 0.75), "ITA": (0.85, 0.12),
    "GER": (0.75, 0.20), "NED": (0.70, 0.25), "AUT": (0.75, 0.15), "SUI": (0.70, 0.15),
    "DEN": (0.75, 0.50), "NOR": (0.75, 0.35), "CZE": (0.75, 0.20), "GRE": (0.80, 0.10),
}
DEFAULT_COVERAGE = (0.75, 0.25)
# At most this share of names comes from real players: more would make made-up players look like
# relatives of real ones. Nations that write the family name first use their lists alone (their
# real players' names don't split the same way, and their surnames are few and concentrated).
TAIL_CAP = (0.2, 0.5)
SCALE = 100_000  # the heaviest name in a list

# Surnames left out: where a hand-made list leans on heads of state or a famous player, a
# made-up teenager shouldn't carry the name.
EXCLUDE = {
    "CTA": {"Kolingba", "Dologuélé", "Ziguélé", "Touadéra", "Patassé", "Dacko", "Bozizé", "Kondogbia"},
}


def is_native(group_id: str) -> bool:
    return group_id in NATIVE or group_id.startswith("native")


def clean_name(s: str) -> str | None:
    s = unicodedata.normalize("NFC", " ".join(str(s).split()))
    if not s or len(s) > 30 or any(ch.isdigit() for ch in s):
        return None
    if not all(ch.isalpha() or ch in " '’-." for ch in s):
        return None
    return s.replace("’", "'")


def tidy(entries: list) -> list[list]:
    """Merge duplicates, drop bad entries, scale weights to whole numbers, heaviest first."""
    merged: dict[str, float] = {}
    for e in entries:
        if not isinstance(e, (list, tuple)) or len(e) != 2:
            continue
        name, w = clean_name(e[0]), e[1]
        if not name or not isinstance(w, (int, float)) or w <= 0:
            continue
        merged[name] = merged.get(name, 0) + float(w)
    if not merged:
        return []
    top = max(merged.values())
    out = [[n, max(1, round(w / top * SCALE))] for n, w in merged.items()]
    return sorted(out, key=lambda x: (-x[1], x[0]))


def build_nation(raw: dict) -> dict:
    groups = []
    drop = EXCLUDE.get(raw["code"], set())
    for g in raw["groups"]:
        first, last = tidy(g.get("first", [])), [x for x in tidy(g.get("last", [])) if x[0] not in drop]
        if len(first) < 10 or len(last) < 10 or g.get("share", 0) <= 0:
            continue
        groups.append({"id": g["id"], "share": float(g["share"]), "native": is_native(g["id"]), "first": first, "last": last})
    if not groups:
        raise ValueError(f"{raw.get('code')}: no usable groups")
    total = sum(g["share"] for g in groups)
    for g in groups:
        g["share"] = round(g["share"] / total, 4)
    groups.sort(key=lambda g: (not g["native"], -g["share"]))
    if not any(g["native"] for g in groups):
        groups[0]["native"] = True
    first, last = COVERAGE.get(raw["code"], DEFAULT_COVERAGE)
    family_first = raw.get("order") == "family_first"
    tail = {"first": round(min(TAIL_CAP[0], 1 - first), 2), "last": round(min(TAIL_CAP[1], 1 - last), 2)}
    out = {"groups": groups, "tail": {"first": 0, "last": 0} if family_first else tail}
    if family_first:
        out["order"] = "family_first"
    if raw["code"] in LOWER_PREFIX:
        out["lowerPrefix"] = True
    suffix = [[clean_name(w), float(c)] for w, c in raw.get("suffix", []) if clean_name(w) and 0 < float(c) < 0.2]
    if suffix:
        out["suffix"] = suffix
    nick = raw.get("nick")
    if nick and 0 < float(nick.get("share", 0)) < 0.3:
        names = tidy(nick.get("names", []))
        if len(names) >= 20:
            out["nick"] = {"share": float(nick["share"]), "names": names}
    return out


# FotMob's country codes that differ from the name files' (FIFA's): Lebanon is LIB on FotMob.
CODE_ALIASES = {"LIB": "LBN"}


def build(source: Path = SOURCE) -> dict[str, dict]:
    out = {}
    for f in sorted(source.glob("*.json")):
        raw = json.loads(f.read_text(encoding="utf-8"))
        out[raw["code"]] = build_nation(raw)
    for alias, code in CODE_ALIASES.items():
        if code in out:
            out[alias] = out[code]
    return out


def main() -> None:
    data = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for code, n in data.items():
        groups = ", ".join(f"{g['id']} {g['share']:.0%} ({len(g['first'])}/{len(g['last'])})" for g in n["groups"])
        print(f"{code}: {groups}")
    print(f"wrote {OUT.relative_to(ROOT.parent)} ({OUT.stat().st_size / 1024:.0f} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
