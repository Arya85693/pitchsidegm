"""Real injury histories: each player's record of injuries, matched to the game's players.

Source: a published table of public injury records (pipeline/data/raw/injuries/zenodo-23208961:
profiles.csv and injuries.csv; one row per absence with its reason, dates, days and games missed).
Players are matched on birth date and name, with the current club to break ties.

From each player's record the game takes:
- **fragility**: how often he gets injured compared with similar players (1 = typical), from
  injuries per season since 2016/17 or his 19th birthday, whichever is later. Records are more
  complete for better-known players, so the rate is compared with players of a similar market
  value, and shrunk towards 1 for short or thin records.
- **recent**: injury days in the last two seasons, faded by half each year: the part of
  proneness that rises with a bad spell and fades once a player stays fit.
- **log**: his last injuries (type, start date, days out), for the re-injury window and the
  player screen.
Illnesses, rest and fitness absences are left out of fragility.

Players missing from that table are looked up in a second table of top-five-league injuries
from 2020/21 to 2024/25 (kaggle-european-2020-2025), then in news coverage of the key players
still missing (data/injuries_news.json: injuries found in news searches, and whether coverage
calls the player injury-prone). Players with no record at all get a typical fragility in the game.
"""
from __future__ import annotations

import csv
import json
import math
import re
import unicodedata
from collections import defaultdict
from datetime import date
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
RAW = DATA / "raw" / "injuries" / "zenodo-23208961"
KAGGLE = DATA / "raw" / "injuries" / "kaggle-european-2020-2025" / "full_dataset_thesis - 1.csv"
NEWS = DATA / "injuries_news.json"
# The rows of the 2020-2025 table for players in the game, for builds without the table (the weekly
# refresh on GitHub can't download it): `python pipeline/injury_history.py pack-kaggle`.
KAGGLE_PACK = DATA / "injuries_kaggle.json"
# The main table's files on Zenodo (open, CC BY 4.0), for builds without them:
# `python pipeline/injury_history.py fetch`.
ZENODO = "https://zenodo.org/api/records/23208961/files/{}/content"

FIRST_SEASON = 2016       # records before 2016/17 are much thinner
SHRINK_SEASONS = 2.0      # a record this many (weighted) seasons long counts half its own rate, half the norm
FRAGILITY_HALF_LIFE = 3.0 # years: a season three years ago counts half as much as this one
FRAGILITY_RANGE = (0.4, 4.0)
RECENT_HALF_LIFE = 1.0    # years
LOG_LENGTH = 8

# Reason text -> injury type the game knows. First match wins; order matters.
TYPES: list[tuple[str, str]] = [
    (r"corona|covid|quarantin|\bill\b|^ill|flu|influenza|cold\b|fever|virus|infection|stomach|"
     r"tonsil|appendic|bronch|pneumon|gastro|malaria|dental|tooth|food poison|sick", "illness"),
    (r"^rest$|fitness|personal|family|suspension|private|lack of|leave|paternity|depress|burn|"
     r"mental|exhaust", "absence"),
    (r"cruciate", "acl"),
    (r"menisc", "meniscus"),
    (r"achilles", "achilles"),
    (r"hamstring|biceps femoris", "hamstring"),
    (r"adductor|groin|pubalg|pubic|inguinal|hernia", "groin"),
    (r"calf|soleus|gastrocnem", "calf"),
    (r"thigh|quadricep|rectus femoris", "thigh"),
    (r"knee|patell|collateral|cartilage", "knee"),
    (r"syndesmo|ankle", "ankle"),
    (r"metatars|broken foot|toe|foot|heel|plantar", "foot"),
    (r"broken|fracture|fissure|crack", "fracture"),
    (r"muscle|muscular|fiber|fibre|strain|tear\b|torn muscle|stiffness|cramp", "muscle"),
    (r"concussion|head|skull|face|eye|cheek|nose|jaw", "head"),
    (r"knock|bruise|contusion|dead leg|blow|bone bruise", "knock"),
    (r"back|lumb|spine|disc|vertebra|neck|hip|pelvi|sacr", "back"),
    (r"shoulder|collarbone|clavicle|elbow|arm|hand|wrist|finger|thumb|rib", "upper"),
]
NOT_INJURY = {"illness", "absence"}


def norm_tokens(name: str) -> set[str]:
    name = re.sub(r"\s*\(\d+\)$", "", name or "")
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    name = re.sub(r"['’`.-]", "", name)
    return {t for t in re.split(r"[^a-z]+", name) if len(t) > 1}


def injury_type(reason: str) -> str:
    r = (reason or "").lower().strip()
    for pattern, kind in TYPES:
        if re.search(pattern, r):
            return kind
    return "other"


def load(raw: Path = RAW) -> tuple[list[dict], dict[str, list[dict]]]:
    with open(raw / "profiles.csv", encoding="utf-8") as f:
        profiles = list(csv.DictReader(f))
    injuries: dict[str, list[dict]] = defaultdict(list)
    with open(raw / "injuries.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                start = date.fromisoformat(row["from_date"])
                days = int(float(row["days_missed"] or 0))
            except ValueError:
                continue
            injuries[row["player_id"]].append({
                "reason": row["injury_reason"], "type": injury_type(row["injury_reason"]),
                "from": start, "days": max(1, days),
            })
    for rows in injuries.values():
        rows.sort(key=lambda r: r["from"])
    return profiles, injuries


def match(players: list[dict], club_names: dict[str, str], profiles: list[dict]) -> dict[str, str]:
    """Game player id -> record id: same birth date and a shared name word; the club breaks ties."""
    by_birth: dict[str, list[dict]] = defaultdict(list)
    for p in profiles:
        by_birth[p["date_of_birth"]].append(p)
    out: dict[str, str] = {}
    for p in players:
        if p.get("generated"):
            continue
        ours = norm_tokens(p["name"])
        club = norm_tokens(club_names.get(p.get("clubId") or "", ""))
        best, best_score, tie = None, 0.0, False
        for q in by_birth.get(p["birthDate"], []):
            theirs = norm_tokens(q["player_name"]) | norm_tokens(q.get("name_in_home_country") or "")
            shared = len(ours & theirs)
            if not shared:
                continue
            score = shared / max(1, len(ours)) + 0.5 * bool(club & norm_tokens(q.get("current_club_name") or ""))
            if score > best_score:
                best, best_score, tie = q, score, False
            elif score == best_score:
                tie = True
        if best and not tie:
            out[p["id"]] = best["player_id"]
    # Birth dates sometimes differ between sources: the full name with a birth year within one,
    # plus the same club or a birth date within six weeks.
    by_name: dict[frozenset, list[dict]] = defaultdict(list)
    for q in profiles:
        by_name[frozenset(norm_tokens(q["player_name"]))].append(q)
    for p in players:
        if p.get("generated") or p["id"] in out:
            continue
        born = date.fromisoformat(p["birthDate"])
        club = norm_tokens(club_names.get(p.get("clubId") or "", ""))
        found = []
        for q in by_name.get(frozenset(norm_tokens(p["name"])), []):
            try:
                theirs = date.fromisoformat(q["date_of_birth"])
            except ValueError:
                continue
            same_club = bool(club & norm_tokens(q.get("current_club_name") or ""))
            if abs(theirs.year - born.year) <= 1 and (same_club or abs((theirs - born).days) <= 42):
                found.append(q)
        if len(found) == 1:
            out[p["id"]] = found[0]["player_id"]
    return out


def weighted(recs: list[dict], start: date, today: date) -> tuple[float, float]:
    """Seasons on record and injuries in them, each weighted by how recent it is."""
    hl = FRAGILITY_HALF_LIFE
    span = max(0.0, (today - start).days / 365.25)
    seasons = hl / math.log(2) * (1 - 0.5 ** (span / hl))
    count = sum(0.5 ** ((today - r["from"]).days / 365.25 / hl) for r in recs
                if r["type"] not in NOT_INJURY and start <= r["from"] <= today)
    return seasons, count


def clamp_fragility(x: float) -> float:
    lo, hi = FRAGILITY_RANGE
    return round(min(hi, max(lo, x)), 3)


def season_start(year: int) -> date:
    return date(year, 7, 1)


def summarise(players: list[dict], matched: dict[str, str], injuries: dict[str, list[dict]],
              today: date, tier_of: dict[str, int] | None = None) -> dict[str, dict]:
    """fragility, recent and log for every matched player."""
    rows = []
    for p in players:
        rid = matched.get(p["id"])
        if rid is None:
            continue
        born = date.fromisoformat(p["birthDate"])
        start = max(season_start(FIRST_SEASON), date(born.year + 19, born.month, min(born.day, 28)))
        recs = injuries.get(rid, [])
        seasons, count = weighted(recs, start, today)
        rows.append((p, rid, seasons, count, recs))

    # Norm by division and market-value band: records are fuller for better-known players.
    norm_of = group_norms([(r[0], r[2], r[3]) for r in rows], tier_of)

    out: dict[str, dict] = {}
    for p, rid, seasons, count, recs in rows:
        norm = norm_of(p)
        fragility = clamp_fragility((count + SHRINK_SEASONS * norm) / ((seasons + SHRINK_SEASONS) * norm))
        recent = 0.0
        for r in recs:
            if r["type"] in NOT_INJURY or r["from"] > today:
                continue
            age = (today - r["from"]).days / 365.25
            if age <= 2.0:
                recent += r["days"] * 0.5 ** (age / RECENT_HALF_LIFE)
        log = [{"type": r["type"], "reason": r["reason"], "from": r["from"].isoformat(), "days": r["days"]}
               for r in recs if r["type"] not in NOT_INJURY and r["from"] <= today][-LOG_LENGTH:]
        out[p["id"]] = {"recordId": rid, "seasons": round(seasons, 2), "weighted": count, "count": round(count, 2),
                        "fragility": fragility, "recent": round(recent, 1), "log": log}
    return out


GAME_TYPES = {"hamstring", "groin", "calf", "thigh", "muscle", "knock", "ankle", "knee", "acl", "meniscus",
              "achilles", "foot", "back", "fracture", "head", "upper"}
PRONE_FLOOR = 1.5   # coverage calls him injury-prone: at least this fragile


def game_type(kind: str) -> str:
    return kind if kind in GAME_TYPES else "other"


def kaggle_rows(path: Path = KAGGLE) -> list[dict]:
    """The 2020-2025 table's injuries: name, reason, start, days out and the player's age."""
    if not path.exists():
        if path == KAGGLE and KAGGLE_PACK.exists():
            return json.loads(KAGGLE_PACK.read_text(encoding="utf-8"))
        return []
    text = path.read_bytes().decode("utf-8", errors="replace")
    rows = []
    for row in csv.DictReader(text.splitlines()):
        try:
            m, d, y = (int(x) for x in row["injury_from_parsed"].split("/"))
            start = date(y, m, d)
            days = int(re.sub(r"\D", "", row["Days"]) or 0)
            age = int(row["player_age"])
        except (ValueError, KeyError):
            continue
        rows.append({"name": row["player_name"], "reason": row["Injury"], "from": start.isoformat(), "days": max(1, days), "age": age})
    return rows


def load_kaggle(path: Path = KAGGLE) -> dict[frozenset, list[dict]]:
    """Name -> injuries (with the player's age at each) from the 2020-2025 table."""
    out: dict[frozenset, list[dict]] = defaultdict(list)
    for r in kaggle_rows(path):
        out[frozenset(norm_tokens(r["name"]))].append({
            "reason": r["reason"], "type": injury_type(r["reason"]), "from": date.fromisoformat(r["from"]),
            "days": r["days"], "age": r["age"]})
    return out


def pack_kaggle(world: dict) -> int:
    """Keep the table's rows for players in the game (same name and birth year as the build matches)."""
    born = defaultdict(set)
    for p in world["players"]:
        if p.get("birthDate"):
            born[frozenset(norm_tokens(p["name"]))].add(int(p["birthDate"][:4]))
    keep = [r for r in kaggle_rows(KAGGLE)
            if any(abs(int(r["from"][:4]) - r["age"] - y) <= 1 for y in born.get(frozenset(norm_tokens(r["name"])), ()))]
    KAGGLE_PACK.write_text(json.dumps(keep, ensure_ascii=False, indent=0), encoding="utf-8")
    return len(keep)


def load_news(path: Path = NEWS) -> dict[tuple, dict]:
    if not path.exists():
        return {}
    out = {}
    for row in json.loads(path.read_text(encoding="utf-8")):
        out[(frozenset(norm_tokens(row["name"])), row["born"])] = row
    return out


def _profile(p: dict, recs: list[dict], seasons: float, count: int, norm: float, today: date,
             season_start: date) -> dict:
    fragility = clamp_fragility((count + SHRINK_SEASONS * norm) / ((seasons + SHRINK_SEASONS) * norm))

    def recent_at(day: date) -> float:
        total = 0.0
        for r in recs:
            if r["type"] in NOT_INJURY or r["from"] > day:
                continue
            age = (day - r["from"]).days / 365.25
            if age <= 2.0:
                total += r["days"] * 0.5 ** (age / RECENT_HALF_LIFE)
        return round(total, 1)

    log = [{"type": game_type(r["type"]), "description": r["reason"], "from": r["from"].isoformat(), "days": r["days"]}
           for r in recs if r["type"] not in NOT_INJURY and r["from"] <= today][-LOG_LENGTH:]
    return {"fragility": fragility, "recent": recent_at(today), "log": log,
            "atSeasonStart": {"recent": recent_at(season_start)}}


def medical_for(players: list[dict], club_names: dict[str, str], today: date, season_start: date,
                tier_of: dict[str, int] | None = None, raw: Path = RAW, kaggle_path: Path = KAGGLE,
                news_path: Path = NEWS) -> dict[str, dict]:
    """Each real player's medical profile for the game, from the best record found."""
    profiles, injuries = load(raw)
    matched = match(players, club_names, profiles)
    summary = summarise(players, matched, injuries, today, tier_of)
    # The norm (injuries a season) of the main table, reused for the other sources.
    by_id = {p["id"]: p for p in players}
    norm_by_band = group_norms([(by_id[k], v["seasons"], v["weighted"]) for k, v in summary.items()], tier_of)
    out: dict[str, dict] = {}
    for p in players:
        s = summary.get(p["id"])
        if s is None:
            continue
        recs = injuries.get(s["recordId"], [])
        out[p["id"]] = _profile(p, recs, s["seasons"], s["weighted"], norm_by_band(p), today, season_start)

    kaggle = load_kaggle(kaggle_path)
    news = load_news(news_path)
    for p in players:
        if p.get("generated") or p["id"] in out:
            continue
        born = date.fromisoformat(p["birthDate"])
        start19 = date(born.year + 19, born.month, min(born.day, 28))
        rows = [r for r in kaggle.get(frozenset(norm_tokens(p["name"])), [])
                if abs((r["from"].year - r["age"]) - born.year) <= 1]
        if rows:
            start = max(date(2020, 7, 1), start19)
            seasons, count = weighted(rows, start, date(2025, 7, 1))
            out[p["id"]] = _profile(p, sorted(rows, key=lambda r: r["from"]), seasons, count, norm_by_band(p),
                                    today, season_start)
            continue
        row = news.get((frozenset(norm_tokens(p["name"])), p["birthDate"]))
        if row:
            recs = []
            if row.get("confidence") == "high":
                for i in row.get("injuries", []):
                    try:
                        y, m = (int(x) for x in (i.get("from") or "")[:7].split("-"))
                    except ValueError:
                        continue
                    kind = (i.get("type") or "other").lower()
                    recs.append({"reason": (i.get("note") or kind)[:60], "type": kind if kind in GAME_TYPES else "other",
                                 "from": date(y, m, 15), "days": int(i.get("days") or 14)})
            recs.sort(key=lambda r: r["from"])
            start = max(date(2021, 7, 1), start19)
            seasons, count = weighted(recs, start, today)
            prof = _profile(p, recs, seasons, count, norm_by_band(p), today, season_start)
            if row.get("prone"):
                prof["fragility"] = max(prof["fragility"], PRONE_FLOOR)
            out[p["id"]] = prof
    return out


def group_norms(rows: list[tuple[dict, float, float]], tier_of: dict[str, int] | None, bands: int = 5):
    """Injuries a (weighted) season, by division and market-value band: (player, seasons, count) rows."""
    tier_of = tier_of or {}
    tier = lambda p: tier_of.get(p.get("clubId") or "", 1)  # noqa: E731
    groups: dict[int, list] = defaultdict(list)
    for row in rows:
        groups[tier(row[0])].append(row)
    table: dict[int, list[tuple[float, float]]] = {}
    for t, part_rows in groups.items():
        ordered = sorted(part_rows, key=lambda r: r[0].get("value") or 0)
        cuts = []
        for b in range(bands):
            part = ordered[b * len(ordered) // bands:(b + 1) * len(ordered) // bands]
            n = sum(r[2] for r in part)
            s = sum(r[1] for r in part)
            cuts.append(((part[-1][0].get("value") or 0) if part else 0, n / s if s and n else 1.0))
        table[t] = cuts

    def norm(p: dict) -> float:
        cuts = table.get(tier(p)) or table.get(1) or [(0, 1.0)]
        v = p.get("value") or 0
        for edge, n in cuts:
            if v <= edge:
                return n
        return cuts[-1][1]
    return norm


def coverage(world: dict, today: date) -> None:
    """Print how much of the game's world the records cover."""
    profiles, injuries = load()
    clubs = world["clubs"] if isinstance(world["clubs"], list) else list(world["clubs"].values())
    club_names = {c["id"]: c["name"] for c in clubs}
    league_of = {c["id"]: c["leagueId"] for c in clubs}
    players = world["players"] if isinstance(world["players"], list) else list(world["players"].values())
    matched = match(players, club_names, profiles)
    real = [p for p in players if not p.get("generated")]
    summary = summarise(real, matched, injuries, today)
    by_league: dict[str, list] = defaultdict(lambda: [0, 0, 0, 0])
    for p in real:
        lg = league_of.get(p.get("clubId") or "", "free")
        row = by_league[lg]
        row[0] += 1
        if p["id"] in matched:
            row[1] += 1
            s = summary[p["id"]]
            row[2] += s["count"] > 0
    print(f"real players {len(real)}  matched {len(matched)} ({len(matched) / len(real):.0%})")
    print("league   players matched  with-injury")
    for lg in sorted(by_league):
        n, m, w, _ = by_league[lg]
        print(f"{lg:7s} {n:7d} {m:5d} {m / n:5.0%} {w / max(1, m):9.0%}")
    # Injuries recorded per matched player-season, by season, for players aged 21-33 then.
    per: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for p in real:
        rid = matched.get(p["id"])
        if not rid:
            continue
        born = date.fromisoformat(p["birthDate"]).year
        for year in range(2012, today.year if today.month >= 7 else today.year - 1):
            if 21 <= year - born <= 33:
                per[year][1] += 1
                per[year][0] += sum(1 for r in injuries.get(rid, []) if r["type"] not in NOT_INJURY
                                    and season_start(year) <= r["from"] < season_start(year + 1))
    print("season  injuries per matched player (aged 21-33 that season)")
    for year in sorted(per):
        n, s = per[year]
        print(f"{year}/{(year + 1) % 100:02d}  {n / max(1, s):.2f}  ({s} players)")


if __name__ == "__main__":
    import sys
    world = json.load(open(Path(__file__).resolve().parent.parent / "public" / "data" / "world.json", encoding="utf-8"))
    if sys.argv[1:2] == ["fetch"]:
        import requests
        RAW.mkdir(parents=True, exist_ok=True)
        for name in ("profiles.csv", "injuries.csv"):
            if not (RAW / name).exists():
                r = requests.get(ZENODO.format(name), timeout=300, headers={"User-Agent": "pitchsidegm-data"})
                r.raise_for_status()
                (RAW / name).write_bytes(r.content)
                print(f"  zenodo {name}: {len(r.content) / 1e6:.1f} MB", flush=True)
        sys.exit(0)
    if sys.argv[1:2] == ["pack-kaggle"]:
        print(f"kept {pack_kaggle(world)} rows in {KAGGLE_PACK}")
        sys.exit(0)
    coverage(world, date.fromisoformat(world["generatedAt"][:10]) if len(sys.argv) < 2 else date.fromisoformat(sys.argv[1]))
