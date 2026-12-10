"""
Phase 11: the live real-world feed.

Reads football RSS feeds, spots a small set of real events about clubs in the game,
and publishes them to public/data/events.json, which every save reads.

Event types and how sure we must be before publishing:
  hard (need at least two different outlets within a few days):
    points_deduction   "Everton deducted 10 points"
    transfer_ban       "Chelsea handed a two-window transfer ban"
    fine               "Man City fined £2m"
    takeover           "Takeover of Burnley completed"
    manager_sacked     "Tottenham sack Ange Postecoglou"
    manager_appointed  "Thomas Frank appointed Tottenham head coach"
  soft (one outlet is enough; the outlet's reliability tier travels with it):
    rumour             "Arsenal linked with Viktor Gyökeres"

Only headlines, the short RSS description and links are kept, never full articles.
A candidate seen by just one outlet waits in "pending" for up to PENDING_DAYS days in
case a second outlet reports it on a later run.

    python pipeline/feed.py                 # fetch the feeds and update events.json
    python pipeline/feed.py --from-dir DIR  # read saved .xml files instead (tests)
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORLD = ROOT / "public" / "data" / "world.json"
OUT = ROOT / "public" / "data" / "events.json"

# Outlets and how much we trust them: 1 = established national outlet, 3 = gossip-friendly.
FEEDS = [
    {"name": "BBC Sport", "url": "https://feeds.bbci.co.uk/sport/football/rss.xml", "tier": 1},
    {"name": "Sky Sports", "url": "https://www.skysports.com/rss/12040", "tier": 1},
    {"name": "ESPN", "url": "https://www.espn.com/espn/rss/soccer/news", "tier": 2},
    {"name": "Football Italia", "url": "https://football-italia.net/feed/", "tier": 2},
    {"name": "Get French Football News", "url": "https://www.getfootballnewsfrance.com/feed/", "tier": 2},
    {"name": "Marca", "url": "https://e00-marca.uecdn.es/rss/en/football.xml", "tier": 2},
    {"name": "Football365", "url": "https://www.football365.com/feed", "tier": 3},
]

HARD_TYPES = {"points_deduction", "transfer_ban", "fine", "takeover", "manager_sacked", "manager_appointed"}
MIN_OUTLETS = 2          # hard events need this many different outlets
MATCH_WINDOW_DAYS = 4    # reports this close together count as the same event
PENDING_DAYS = 7         # how long a single-outlet hard candidate waits for a second
KEEP_DAYS = 180          # published events older than this are dropped
FOLLOW_UP_DAYS = 30      # a later report of a published event within this many days adds a source
GBP_TO_EUR = 1.17

# Common names that differ from the club names in world.json, keyed by that name.
CLUB_ALIASES = {
    "Manchester United": ["Man Utd", "Man United"],
    "Manchester City": ["Man City"],
    "Tottenham Hotspur": ["Spurs", "Tottenham"],
    "Brighton & Hove Albion": ["Brighton"],
    "Newcastle United": ["Newcastle"],
    "Nottingham Forest": ["Nottm Forest", "Forest"],
    "Leeds United": ["Leeds"],
    "AFC Bournemouth": ["Bournemouth"],
    "Aston Villa": ["Villa"],
    "Barcelona": ["Barca", "Barça"],
    "Atlético Madrid": ["Atletico Madrid", "Atletico", "Atlético"],
    "Bayern München": ["Bayern Munich", "Bayern"],
    "Borussia Dortmund": ["Dortmund"],
    "Bayer Leverkusen": ["Leverkusen"],
    "RB Leipzig": ["Leipzig"],
    "Eintracht Frankfurt": ["Frankfurt"],
    "Borussia Mönchengladbach": ["Gladbach", "Monchengladbach"],
    "Inter": ["Inter Milan", "Internazionale"],
    "Milan": ["AC Milan"],
    "Juventus": ["Juve"],
    "Paris Saint-Germain": ["PSG", "Paris St-Germain"],
    "Marseille": ["OM"],
    "Lyon": ["Olympique Lyonnais"],
    "Athletic Club": ["Athletic Bilbao"],
}
# Names that are also ordinary words (or part of other clubs' names) only match with capitals.
CASE_SENSITIVE = {"Inter", "Milan", "Forest", "Villa", "OM", "Roma", "Lyon", "Monaco", "Nice", "Brest",
                  "Lens", "Como", "Genoa", "Parma", "Lille", "Angers", "Elche", "Getafe", "Bayern"}

NUMBER_WORDS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20,
}
NUM = r"(\d{1,3}|" + "|".join(NUMBER_WORDS) + r")"

# Words that turn a report into speculation; a hard event must not contain them.
SPECULATIVE = re.compile(
    r"\b(could|may|might|would|facing|faces|face|risk|risks|threat|threatened|potential|possible|"
    r"if found|fear|fears|considering|consider|set to be|likely|under pressure|charged with|charges|"
    r"appeal against|hearing|rumou?rs?|reportedly|linked|odds|favourite|favorite|"
    r"avoid|avoided|escape|survive|survives|insists|claims|lucky|denies|believes|warns|explains|"
    r"the sack|sack race|calls for|wants|should)\b",
    re.I,
)

RULES: dict[str, list[re.Pattern]] = {
    "points_deduction": [
        re.compile(NUM + r"[- ]points? deduct", re.I),
        re.compile(r"(deducted|docked|stripped of)\s+" + NUM + r"\s+points?", re.I),
        re.compile(r"points? deduction of\s+" + NUM, re.I),
        re.compile(r"hit with (an? )?" + NUM + r"[- ]point", re.I),
    ],
    "transfer_ban": [
        re.compile(r"(handed|given|hit with|receive[sd]?|imposed|serve) (a |an )?(\w+[- ])?(window )?(transfer|registration) (ban|embargo)", re.I),
        re.compile(r"banned from (signing|registering) (new )?players", re.I),
    ],
    "fine": [
        re.compile(r"fined\s+(£|€|\$)\s?(\d+(?:\.\d+)?)\s?(m|million|k|bn)?", re.I),
    ],
    "takeover": [
        re.compile(r"(complete[sd]?|completion of|finali[sz]e[sd]?|approve[sd]?|ratified)\s+(the\s+)?(\w+\s+)?takeover", re.I),
        re.compile(r"takeover (of [\w .'-]+ )?(is |has been )?(complete[d]?|approved|finali[sz]ed|ratified)", re.I),
        re.compile(r"complete[sd]? (the )?(purchase|sale|acquisition) of", re.I),
    ],
    "manager_sacked": [
        re.compile(r"\b(sack|sacks|sacked|dismiss|dismisses|dismissed)\b(?! race)", re.I),
        re.compile(r"part(s|ed)? (company|ways) with (manager|head coach|coach|boss)", re.I),
        re.compile(r"(manager|head coach|coach|boss) [\w .'-]+ (leaves|has left|departs)", re.I),
    ],
    "manager_appointed": [
        re.compile(r"(appoint|appoints|appointed|names|named|confirm|confirms|confirmed|unveil|unveils|unveiled)\b[\w .'-]*\b(as )?(new |the )?(manager|head coach|coach|boss)\b", re.I),
    ],
    "rumour": [
        re.compile(r"\b(linked with|eye|eyes|eyeing|monitor|monitoring|interest in|interested in|target|targets|"
                   r"considering a move|in talks|close to signing|set to sign|want|wants|keen on|weigh up|"
                   r"weighing up|chase|chasing|move for|bid for|plot|plotting|scout|scouting)\b", re.I),
    ],
}
# A sacking story needs to be about a manager.
MANAGER_WORDS = re.compile(r"\b(manager|head coach|coach|boss)\b", re.I)


@dataclass
class Item:
    source: str
    tier: int
    title: str
    summary: str
    link: str
    published: str  # ISO date


@dataclass
class Candidate:
    type: str
    clubId: str
    date: str
    sources: list[dict] = field(default_factory=list)
    playerId: str | None = None
    toClubId: str | None = None
    points: int | None = None
    amount: int | None = None
    windows: int | None = None
    headline: str = ""
    summary: str = ""

    def key(self) -> str:
        return "|".join(str(x) for x in (self.type, self.clubId, self.playerId or "", self.toClubId or "",
                                         self.points or "", self.amount or "", self.windows or ""))


# ---------------------------------------------------------------------------
# Reading feeds
# ---------------------------------------------------------------------------

def strip_html(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def parse_rss(xml_text: str | bytes, source: str, tier: int) -> list[Item]:
    items: list[Item] = []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return items
    for node in root.iter("item"):
        title = strip_html(node.findtext("title") or "")
        link = (node.findtext("link") or "").strip()
        summary = strip_html(node.findtext("description") or "")[:300]
        pub = node.findtext("pubDate") or ""
        try:
            date = parsedate_to_datetime(pub).astimezone(timezone.utc).date().isoformat()
        except (TypeError, ValueError):
            date = datetime.now(timezone.utc).date().isoformat()
        if title and link:
            items.append(Item(source, tier, title, summary, link, date))
    return items


def fetch_feeds() -> list[Item]:
    import time

    import requests

    items: list[Item] = []
    headers = {"User-Agent": "Mozilla/5.0 PitchsideGM-feed"}
    for feed in FEEDS:
        try:
            r = requests.get(feed["url"], headers=headers, timeout=20)
            if r.ok:
                items += parse_rss(r.content, feed["name"], feed["tier"])
            else:
                print(f"  {feed['name']}: HTTP {r.status_code}", file=sys.stderr)
        except requests.RequestException as exc:
            print(f"  {feed['name']}: {exc}", file=sys.stderr)
        time.sleep(2)  # be polite
    return items


def read_dir(path: Path) -> list[Item]:
    """Saved feeds for tests: <tier>-<Source name>.xml."""
    items: list[Item] = []
    for f in sorted(path.glob("*.xml")):
        tier_s, _, name = f.stem.partition("-")
        items += parse_rss(f.read_bytes(), name, int(tier_s))
    return items


# ---------------------------------------------------------------------------
# Matching clubs and players
# ---------------------------------------------------------------------------

def plain(s: str) -> str:
    """Without accents, so "Atlético" matches "Atletico". Keeps capitals."""
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def fold(s: str) -> str:
    """Lower case without accents."""
    return plain(s).lower()


class WorldIndex:
    def __init__(self, world: dict):
        self.version: str = world["version"]
        self.clubs = {c["id"]: c for c in world["clubs"]}
        self.players = {p["id"]: p for p in world["players"]}
        # (club id, pattern, case-sensitive?)
        self.club_patterns: list[tuple[str, re.Pattern, bool]] = []
        for c in world["clubs"]:
            names = {c["name"], c["shortName"], *CLUB_ALIASES.get(c["name"], [])}
            for n in names:
                if len(n) < 3 and n != "OM":
                    continue
                exact = n in CASE_SENSITIVE
                body = re.escape(n if exact else fold(n))
                self.club_patterns.append((c["id"], re.compile(r"(?<![\w-])" + body + r"(?![\w-])"), exact))
        # Players: full names only (surnames alone are too ambiguous).
        self.player_patterns = [
            (p["id"], re.compile(r"(?<![\w-])" + re.escape(fold(p["name"])) + r"(?![\w-])"))
            for p in world["players"] if " " in p["name"] and len(p["name"]) >= 8
        ]
        # Headlines often use only a surname ("Arsenal eye Gyökeres"). Allow that for
        # players worth €30M+ whose surname nobody else in the game shares, with a capital.
        surnames: dict[str, list[dict]] = {}
        for p in world["players"]:
            if " " in p["name"]:
                surnames.setdefault(plain(p["name"].split()[-1]), []).append(p)
        self.surname_patterns = [
            (ps[0]["id"], re.compile(r"(?<![\w-])" + re.escape(name) + r"(?![\w-])"))
            for name, ps in surnames.items()
            if len(ps) == 1 and len(name) >= 5 and name[0].isupper() and ps[0].get("value", 0) >= 30_000_000
        ]

    def clubs_in(self, text: str) -> list[str]:
        """Clubs mentioned, in order of first appearance. A name inside a longer club name
        that was also found ("Milan" inside "Inter Milan") does not count."""
        folded = fold(text)
        spans: list[tuple[int, int, str]] = []
        for cid, pat, exact in self.club_patterns:
            for m in pat.finditer(text if exact else folded):
                spans.append((m.start(), m.end(), cid))
        spans.sort(key=lambda s: (s[0], -(s[1] - s[0])))
        found: list[str] = []
        covered_to = -1
        for start, end, cid in spans:
            if start < covered_to:
                continue  # inside a longer match
            covered_to = end
            if cid not in found:
                found.append(cid)
        return found

    def players_in(self, text: str) -> list[str]:
        folded = fold(text)
        full = [pid for pid, pat in self.player_patterns if pat.search(folded)]
        if full:
            return full
        kept = plain(text)
        return [pid for pid, pat in self.surname_patterns if pat.search(kept)]


def to_number(s: str) -> int:
    return int(s) if s.isdigit() else NUMBER_WORDS.get(s.lower(), 0)


# ---------------------------------------------------------------------------
# Detecting events
# ---------------------------------------------------------------------------

def detect(item: Item, index: WorldIndex) -> list[Candidate]:
    """The events one story reports. The headline decides; the summary only adds detail."""
    title = item.title
    text = f"{item.title}. {item.summary}"
    title_clubs = index.clubs_in(title)
    clubs = title_clubs or index.clubs_in(item.summary)
    if not clubs:
        return []
    src = {"name": item.source, "url": item.link, "tier": item.tier, "title": item.title, "date": item.published}
    out: list[Candidate] = []
    speculative = bool(SPECULATIVE.search(title))

    def cand(kind: str, club: str, **extra) -> Candidate:
        return Candidate(type=kind, clubId=club, date=item.published, sources=[src],
                         headline=item.title, summary=item.summary[:240], **extra)

    if not speculative:
        for pat in RULES["points_deduction"]:
            m = pat.search(title)
            if m:
                pts = next((to_number(g) for g in m.groups() if g and to_number(g)), 0)
                if 0 < pts <= 30:
                    out.append(cand("points_deduction", clubs[0], points=pts))
                break
        if any(p.search(title) for p in RULES["transfer_ban"]):
            m = re.search(NUM + r"[- ](transfer )?windows?", text, re.I)
            out.append(cand("transfer_ban", clubs[0], windows=to_number(m.group(1)) if m else 1))
        m = RULES["fine"][0].search(title)
        if m:
            value = float(m.group(2))
            unit = (m.group(3) or "").lower()
            value *= 1_000_000 if unit in ("m", "million") else 1_000 if unit == "k" else 1_000_000_000 if unit == "bn" else 1
            if m.group(1) == "£":
                value *= GBP_TO_EUR
            if value >= 10_000:
                out.append(cand("fine", clubs[0], amount=int(round(value, -3))))
        if any(p.search(title) for p in RULES["takeover"]):
            out.append(cand("takeover", clubs[0]))
        names_sacked = re.search(r"\b(sack|sacks|sacked|dismiss|dismisses|dismissed)\s+(?:manager\s+|head coach\s+|coach\s+|boss\s+)?[A-Z][a-z]", title)
        if (MANAGER_WORDS.search(text) or names_sacked) and any(p.search(title) for p in RULES["manager_sacked"]):
            out.append(cand("manager_sacked", clubs[0]))
        elif any(p.search(title) for p in RULES["manager_appointed"]):
            out.append(cand("manager_appointed", clubs[0]))

    # Rumours: a player in the game, a club that isn't his, and transfer-talk words,
    # all in the headline.
    if not out and any(p.search(title) for p in RULES["rumour"]):
        players = index.players_in(title)
        for pid in players[:1]:
            player = index.players[pid]
            targets = [c for c in title_clubs if c != player.get("clubId")]
            if targets:
                out.append(cand("rumour", player.get("clubId") or targets[0], playerId=pid, toClubId=targets[0]))
    return out


def event_id(c: Candidate) -> str:
    # Same event, same id: type, club, details and the week it was first reported.
    week = datetime.fromisoformat(c.date).isocalendar()
    raw = f"{c.key()}|{week[0]}-{week[1]}"
    return hashlib.sha1(raw.encode()).hexdigest()[:12]


def merge(cands: list[Candidate]) -> list[Candidate]:
    """Reports of the same event a few days apart become one candidate with several sources."""
    merged: list[Candidate] = []
    for c in sorted(cands, key=lambda x: x.date):
        for m in merged:
            if m.key() == c.key() and abs((datetime.fromisoformat(c.date) - datetime.fromisoformat(m.date)).days) <= MATCH_WINDOW_DAYS:
                for s in c.sources:
                    if s["url"] not in {x["url"] for x in m.sources}:
                        m.sources.append(s)
                break
        else:
            merged.append(Candidate(**{**asdict(c), "sources": list(c.sources)}))
    return merged


def outlets(c: Candidate) -> int:
    return len({s["name"] for s in c.sources})


def reliability(c: Candidate) -> int:
    """Best (lowest) tier among the outlets reporting it."""
    return min(s["tier"] for s in c.sources)


def build(items: list[Item], index: WorldIndex, previous: dict | None, today: str) -> dict:
    # Deep copies, so adding sources never changes `previous` (main() compares the two).
    prev_events = {e["id"]: json.loads(json.dumps(e)) for e in (previous or {}).get("events", [])}
    prev_pending = [Candidate(**p) for p in (previous or {}).get("pending", [])]
    found = [c for it in items for c in detect(it, index)]
    merged = merge(prev_pending + found)

    events = dict(prev_events)
    pending: list[Candidate] = []
    cutoff_pending = (datetime.fromisoformat(today) - timedelta(days=PENDING_DAYS)).date().isoformat()
    def published_match(c: Candidate) -> str | None:
        """An already-published event this candidate is a follow-up report of."""
        for e in events.values():
            same = Candidate(**{k: e.get(k) for k in ("type", "clubId", "date")}, playerId=e.get("playerId"),
                             toClubId=e.get("toClubId"), points=e.get("points"), amount=e.get("amount"), windows=e.get("windows"))
            gap = abs((datetime.fromisoformat(c.date) - datetime.fromisoformat(e["date"])).days)
            if same.key() == c.key() and gap <= FOLLOW_UP_DAYS:
                return e["id"]
        return None

    for c in merged:
        eid = published_match(c) or event_id(c)
        ready = c.type not in HARD_TYPES or outlets(c) >= MIN_OUTLETS
        if eid in events:
            # Already published: add any new sources.
            known = {s["url"] for s in events[eid]["sources"]}
            events[eid]["sources"] += [s for s in c.sources if s["url"] not in known]
        elif ready:
            e = {k: v for k, v in asdict(c).items() if v is not None}
            e["id"] = eid
            e["kind"] = "hard" if c.type in HARD_TYPES else "soft"
            e["reliability"] = reliability(c)
            events[eid] = e
        elif c.date >= cutoff_pending:
            pending.append(c)

    keep_from = (datetime.fromisoformat(today) - timedelta(days=KEEP_DAYS)).date().isoformat()
    kept = sorted((e for e in events.values() if e["date"] >= keep_from), key=lambda e: (e["date"], e["id"]))
    return {
        "version": today,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "worldVersion": index.version,
        "rules": {"minOutlets": MIN_OUTLETS, "matchWindowDays": MATCH_WINDOW_DAYS},
        "events": kept,
        "pending": [asdict(p) for p in pending],
    }


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from-dir", type=Path, help="read saved RSS files instead of fetching")
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--world", type=Path, default=WORLD)
    ap.add_argument("--today", help="override today's date (YYYY-MM-DD), for tests")
    args = ap.parse_args(argv)

    index = WorldIndex(json.loads(args.world.read_text(encoding="utf8")))
    items = read_dir(args.from_dir) if args.from_dir else fetch_feeds()
    previous = json.loads(args.out.read_text(encoding="utf8")) if args.out.exists() else None
    today = args.today or datetime.now(timezone.utc).date().isoformat()
    result = build(items, index, previous, today)
    unchanged = previous is not None and all(previous.get(k) == result[k] for k in ("events", "pending", "worldVersion"))
    if unchanged:
        print("No change; events.json left as it is.")
    else:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf8")
    new = len(result["events"]) - len((previous or {}).get("events", []))
    print(f"{len(items)} stories read · {len(result['events'])} events ({new:+d}) · {len(result['pending'])} waiting for a second outlet")
    for e in result["events"][-15:]:
        club = index.clubs.get(e["clubId"], {}).get("shortName", e["clubId"])
        print(f"  {e['date']} {e['type']:<18} {club:<16} outlets={len({s['name'] for s in e['sources']})} :: {e['headline'][:80]}")


if __name__ == "__main__":
    main()
