"""
Real managers dataset: who coached where, when, and how strong those clubs were.

Sources (nothing else is fetched):
- English Wikipedia through the MediaWiki API: the season articles of the fourteen leagues in the game
  (2010-11 to 2026-27) for their "Managerial changes" and "Personnel and kits" tables, the
  biographies of the managers (infobox managerial and playing career), the club articles (only
  their Wikidata ids) and "List of FIFA country codes".
- Wikidata API: birth and death dates, sporting nationality, club names in several languages and
  club countries.
- ClubElo API (api.clubelo.com): one snapshot of every club's Elo on the 1st of each month,
  2005-01 to 2026-12. When the API does not answer, `elo` rebuilds those snapshots instead from:
  - football-data.co.uk: results of the fourteen divisions in the game (E0, E1, SP1, SP2, D1, D2,
    I1, I2, F1, F2, N1, P1, T1, B1), seasons 1999-00 to 2026-27;
  - the clubelo.com home page: today's rating of every club and ClubElo's league averages, used
    only to put the rebuilt ratings on ClubElo's scale.
  Method: Elo per country, one pool for both tiers, k = 20, home advantage 65, goal-difference
  multiplier (1 goal x1, 2 goals x1.5, n >= 3 goals x(11+n)/8); a club new to the data starts at
  the average of the clubs that left its division the season before (else the division average);
  promoted and relegated clubs keep their rating. Then one constant shift per country and tier so
  the latest ratings match ClubElo's current ones for the matched clubs.

Rules
- At most one request a second, generic User-Agent.
- Every raw response is saved under pipeline/data/raw/wikipedia/ or pipeline/data/raw/clubelo/;
  a request whose file already exists is not sent again, so reruns are free and resumable.
- Spell dates: the infobox years, made exact from the changes tables (same person and club), else
  from Wikidata head-coach statements; a year alone counts as 1 July (start) or 30 June (end).
- For our 270 clubs, FotMob's manager (10 Dec 2026) and the 2026-27 tables outrank infoboxes.
- The build step only reads saved files. Nothing about a manager is typed by hand: what the
  sources do not have stays null and is counted in the report.

Usage (from the project root):
    python pipeline/managers.py fetch     # downloads (resumable; run again after an interruption)
    python pipeline/managers.py elo       # only if the ClubElo API is down: rebuild its snapshots
    python pipeline/managers.py build     # writes pipeline/data/managers.json and prints a report
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import mwparserfromhell as mwp
import requests

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
RAW_WP = DATA / "raw" / "wikipedia"
RAW_ELO = DATA / "raw" / "clubelo"
WORLD = ROOT.parent / "public" / "data" / "world.json"
OUT = DATA / "managers.json"

UA = "PitchsideGM-data/1.0 (research script)"
WP_API = "https://en.wikipedia.org/w/api.php"
WD_API = "https://www.wikidata.org/w/api.php"
ELO_API = "http://api.clubelo.com/"

TODAY = "2026-12-11"
AUG = "2026-08-07"
POOL_FROM = 2018  # people in the changes tables from 2018-19 on make the manager pool
FIRST_SEASON, LAST_SEASON = 2010, 2026
ELO_FIRST, ELO_LAST = (2005, 1), (2026, 12)

# Season article titles; the first that exists wins ({s} = "2019–20").
LEAGUE_TITLES = {
    "eng1": ["{s} Premier League"],
    "eng2": ["{s} EFL Championship", "{s} Football League Championship"],
    "esp1": ["{s} La Liga"],
    "esp2": ["{s} Segunda División"],
    "ger1": ["{s} Bundesliga"],
    "ger2": ["{s} 2. Bundesliga"],
    "ita1": ["{s} Serie A"],
    "ita2": ["{s} Serie B"],
    "fra1": ["{s} Ligue 1"],
    "fra2": ["{s} Ligue 2"],
    "ned1": ["{s} Eredivisie"],
    "por1": ["{s} Primeira Liga"],
    "tur1": ["{s} Süper Lig"],
    "bel1": ["{s} Belgian Pro League", "{s} Belgian First Division A"],
    "sco1": ["{s} Scottish Premiership"],
    "aut1": ["{s} Austrian Football Bundesliga"],
    "sui1": ["{s} Swiss Super League"],
    "gre1": ["{s} Super League Greece"],
    # Norway's seasons are calendar years ({y} = 2019 for the game's 2019-20).
    "nor1": ["{y} Eliteserien"],
    "cze1": ["{s} Czech First League"],
    "den1": ["{s} Danish Superliga"],
}
LEAGUE_COUNTRY = {"eng": "ENG", "esp": "ESP", "ger": "GER", "ita": "ITA", "fra": "FRA",
                  "ned": "NED", "por": "POR", "tur": "TUR", "bel": "BEL", "sco": "SCO", "aut": "AUT",
                  "sui": "SUI", "gre": "GRE", "nor": "NOR", "cze": "CZE", "den": "DEN"}
TOP5 = {"ENG", "ESP", "GER", "ITA", "FRA"}


def season_label(y: int) -> str:
    return f"{y}–{str(y + 1)[2:]}"


def season_key(y: int) -> str:
    return f"{y}-{str(y + 1)[2:]}"


# ---------------------------------------------------------------- HTTP and the raw store

_session = requests.Session()
_session.headers["User-Agent"] = UA
_last = [0.0]
_gap = [1.05]  # seconds between requests; grows when a server asks us to slow down


def http_get(url: str, params: dict | None = None, timeout: int = 60) -> requests.Response:
    for attempt in range(12):
        wait = _gap[0] - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        try:
            r = _session.get(url, params=params, timeout=timeout)
        finally:
            _last[0] = time.time()
        if r.status_code in (429, 503):
            retry = r.headers.get("retry-after", "")
            pause = int(retry) if retry.isdigit() else 10
            _gap[0] = min(_gap[0] * 1.5, 8.0)
            print(f"  slowed down by the server: waiting {pause + 1}s, then one request every {_gap[0]:.1f}s", flush=True)
            time.sleep(pause + 1)
            continue
        r.raise_for_status()
        return r
    r.raise_for_status()
    return r


def read_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def write_json(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    tmp.replace(p)


def digest(items) -> str:
    return hashlib.sha1("\n".join(sorted(items)).encode("utf-8")).hexdigest()[:16]


def norm_title(t: str) -> str:
    t = t.replace("_", " ").strip()
    t = re.sub(r"\s+", " ", t)
    return t[:1].upper() + t[1:] if t else t


class PageStore:
    """Wikipedia pages fetched in batches. Each saved file is one batch: the titles asked for and
    the API responses as received (several when the API asked to continue)."""

    def __init__(self, kind: str, content: bool):
        self.dir = RAW_WP / kind
        self.content = content
        self._loaded = False

    def load(self):
        self.pages: dict[str, dict] = {}   # canonical title -> {"title", "text", "wikidata", "missing"}
        self.resolve: dict[str, str | None] = {}  # asked title -> canonical title (None if missing)
        if self.dir.exists():
            for f in sorted(self.dir.glob("*.json")):
                self._ingest(read_json(f))
        self._loaded = True

    def _ingest(self, saved: dict):
        mapping = {}
        for resp in saved["responses"]:
            q = resp.get("query", {})
            for n in q.get("normalized", []):
                mapping[n["from"]] = n["to"]
            for rd in q.get("redirects", []):
                mapping[rd["from"]] = rd["to"]
            for p in q.get("pages", []):
                t = p["title"]
                cur = self.pages.setdefault(t, {"title": t, "text": None, "wikidata": None, "missing": False})
                if p.get("missing") or p.get("invalid"):
                    cur["missing"] = True
                if p.get("pageprops", {}).get("wikibase_item"):
                    cur["wikidata"] = p["pageprops"]["wikibase_item"]
                for rev in p.get("revisions", []):
                    cur["text"] = rev.get("slots", {}).get("main", {}).get("content", rev.get("content"))
        for asked in saved["titles"]:
            t = asked
            for _ in range(5):
                if t in mapping and mapping[t] != t:
                    t = mapping[t]
                else:
                    break
            page = self.pages.get(t)
            self.resolve[asked] = t if page and not page["missing"] else None

    def get(self, title: str) -> dict | None:
        if not self._loaded:
            self.load()
        t = self.resolve.get(norm_title(title), None)
        if t is None:
            t = self.resolve.get(title)
        if t is None and norm_title(title) in self.pages and not self.pages[norm_title(title)]["missing"]:
            t = norm_title(title)  # already a canonical title
        return self.pages.get(t) if t else None

    def canonical(self, title: str) -> str | None:
        p = self.get(title)
        return p["title"] if p else None

    def fetch(self, titles, batch: int = 20) -> int:
        if not self._loaded:
            self.load()
        todo = sorted({norm_title(t) for t in titles if t and norm_title(t) not in self.resolve})
        todo = [t for t in todo if "|" not in t and len(t) < 250]
        size = batch if self.content else 50
        for i in range(0, len(todo), size):
            chunk = todo[i:i + size]
            params = {"action": "query", "titles": "|".join(chunk), "redirects": 1, "format": "json",
                      "formatversion": 2, "prop": "pageprops", "ppprop": "wikibase_item"}
            if self.content:
                params.update({"prop": "revisions|pageprops", "rvprop": "content", "rvslots": "main"})
            responses = []
            cont: dict = {}
            while True:
                r = http_get(WP_API, {**params, **cont}).json()
                responses.append(r)
                if "continue" not in r:
                    break
                cont = r["continue"]
            saved = {"titles": chunk, "responses": responses}
            write_json(self.dir / f"{digest(chunk)}.json", saved)
            self._ingest(saved)
            print(f"  {self.dir.name}: {min(i + size, len(todo))}/{len(todo)}", flush=True)
        return len(todo)


PAGES = PageStore("pages", content=True)     # season articles, biographies, reference lists
PROPS = PageStore("props", content=False)    # club articles: only the Wikidata id


class WikidataStore:
    def __init__(self):
        self.dir = RAW_WP / "wikidata"
        self.entities: dict[str, dict] | None = None

    def load(self):
        self.entities = {}
        if self.dir.exists():
            for f in sorted(self.dir.glob("*.json")):
                saved = read_json(f)
                for qid, ent in saved["response"].get("entities", {}).items():
                    self.entities[qid] = ent
                for qid in saved["ids"]:
                    self.entities.setdefault(qid, {"missing": ""})

    def get(self, qid: str | None) -> dict | None:
        if self.entities is None:
            self.load()
        e = self.entities.get(qid) if qid else None
        return None if (e is None or "missing" in e) else e

    def fetch(self, ids, props: str = "labels|aliases|claims|sitelinks") -> int:
        if self.entities is None:
            self.load()
        todo = sorted({i for i in ids if i and i not in self.entities})
        for i in range(0, len(todo), 50):
            chunk = todo[i:i + 50]
            r = http_get(WD_API, {"action": "wbgetentities", "ids": "|".join(chunk), "props": props,
                                  "languages": "en|de|fr|es|it|pt|nl", "sitefilter": "enwiki",
                                  "format": "json"}).json()
            saved = {"ids": chunk, "props": props, "response": r}
            write_json(self.dir / f"{digest(chunk)}.json", saved)
            for qid, ent in r.get("entities", {}).items():
                self.entities[qid] = ent
            print(f"  wikidata: {min(i + 50, len(todo))}/{len(todo)}", flush=True)
        return len(todo)


WIKIDATA = WikidataStore()


def search_path(query: str) -> Path:
    return RAW_WP / "search" / f"{digest([query])}.json"


def wp_search(query: str, fetch: bool) -> list[str]:
    p = search_path(query)
    if not p.exists():
        if not fetch:
            return []
        r = http_get(WP_API, {"action": "query", "list": "search", "srsearch": query, "srlimit": 5,
                              "format": "json", "formatversion": 2}).json()
        write_json(p, {"query": query, "response": r})
    saved = read_json(p)
    return [h["title"] for h in saved["response"].get("query", {}).get("search", [])]


# ---------------------------------------------------------------- wikitext helpers

MONTHS = {m: i for i, m in enumerate(["january", "february", "march", "april", "may", "june", "july", "august",
                                      "september", "october", "november", "december"], 1)}
MONTHS.update({k[:3]: v for k, v in list(MONTHS.items())})
MONTHS["sept"] = 9


def strip_noise(text: str) -> str:
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<ref\b[^>]*/\s*>", "", text, flags=re.I)
    text = re.sub(r"<ref\b[^>]*>.*?</ref\s*>", "", text, flags=re.I | re.S)
    text = re.sub(r"\{\{\s*(efn|refn|ref label|note label|cref|sfn|#tag:ref)[^{}]*(\{\{[^{}]*\}\}[^{}]*)*\}\}", "", text, flags=re.I)
    return text


def _tpl_name(t) -> str:
    return str(t.name).strip().lower().replace("_", " ")


def _param(t, key, default=""):
    try:
        return str(t.get(key).value).strip()
    except ValueError:
        return default


def _positional(t) -> list[str]:
    return [str(p.value).strip() for p in t.params if not p.showkey]


SKIP_LINK_PREFIX = ("file:", "image:", "category:", "wikt:", "wiktionary:", "commons:")
WRAP_TEMPLATES = {"small", "nowrap", "nobr", "smaller", "big", "center", "nowrap begin", "plainlist", "ubl",
                  "unbulleted list", "hlist", "bulleted list", "sup", "resize", "midsize", "nobold", "longitem",
                  "nobreak", "noitalic", "lang", "transl", "flatlist", "smalldiv", "sort", "sorted", "tooltip"}
DATE_TEMPLATES = {"dts", "date", "start date", "start date and age", "end date", "dtsx", "dates", "date table sorting",
                  "birth date", "birth date and age", "death date", "death date and age", "bda", "dob", "birth-date"}


def render(code, acc: dict) -> str:
    """Plain text of a wikicode fragment; records links, flag codes and template dates in acc."""
    out = []
    for node in code.nodes:
        cls = type(node).__name__
        if cls == "Text":
            out.append(str(node))
        elif cls == "Wikilink":
            target = str(node.title).strip()
            if target.lower().lstrip(":").startswith(SKIP_LINK_PREFIX):
                continue
            disp = render(node.text, acc).strip() if node.text is not None else target
            if not target.startswith(":") and not target.startswith("#"):
                acc.setdefault("links", []).append((norm_title(target.split("#")[0]), disp))
            out.append(disp)
        elif cls == "Template":
            name = _tpl_name(node)
            pos = _positional(node)
            if name in ("flagicon", "flag icon", "fbicon", "flagathlete", "flagdeco", "flagu", "flagcountry", "flag",
                        "fb", "fb-rt", "fbaicon"):
                if pos:
                    acc.setdefault("flags", []).append(re.sub(r"[^A-Za-z]", "", pos[0]).upper())
                if name == "flagathlete" and pos:
                    out.append(render(mwp.parse(pos[0]), acc))
            elif name.startswith("#invoke:flag"):
                if len(pos) >= 2:
                    acc.setdefault("flags", []).append(re.sub(r"[^A-Za-z]", "", pos[1]).upper())
            elif name in ("sortname", "sname"):
                first = pos[0] if pos else ""
                last = pos[1] if len(pos) > 1 else ""
                shown = f"{first} {last}".strip()
                if _param(node, "nolink") == "" or _param(node, "nolink") in ("0", "no"):
                    link = pos[2] if len(pos) > 2 and pos[2] else _param(node, "link")
                    if not link:
                        dab = _param(node, "dab")
                        link = f"{shown} ({dab})" if dab else shown
                    acc.setdefault("links", []).append((norm_title(link), shown))
                out.append(shown)
            elif name in DATE_TEMPLATES:
                nums = [p for p in pos if re.fullmatch(r"\d{1,4}", p)]
                if len(nums) >= 3:
                    y, m, d = int(nums[0]), int(nums[1]), int(nums[2])
                    if y < 100:  # dts can be given day first
                        d, m, y = int(nums[0]), int(nums[1]), int(nums[2])
                    out.append(f" {y:04d}-{m:02d}-{d:02d} ")
                elif pos:
                    out.append(" " + " ".join(pos) + " ")
            elif name == "abbr":
                out.append(render(mwp.parse(pos[0]), acc) if pos else "")
            elif name in ("sort", "sorted", "sort name"):
                out.append(render(mwp.parse(pos[-1]), acc) if pos else "")
            elif name in WRAP_TEMPLATES or name.startswith("nowrap"):
                out.append(" ".join(render(mwp.parse(p), acc) for p in pos[-1:]) if name != "lang" else
                           (render(mwp.parse(pos[1]), acc) if len(pos) > 1 else ""))
            elif name in ("caretaker", "interim"):
                out.append(" (caretaker) ")
            elif name in ("ill", "interlanguage link", "interlanguage link multi", "illm"):
                if pos:
                    out.append(pos[0])
                    acc.setdefault("links", []).append((norm_title(pos[0]), pos[0]))
            elif name in ("·", "dot", "spaced ndash", "snd", "ndash", "–"):
                out.append(" – ")
            elif name in ("efn", "refn", "sfn", "cn", "citation needed"):
                pass
        elif cls == "Tag":
            tag = str(node.tag).lower()
            if tag == "br":
                out.append("\n")
            elif tag in ("ref",):
                pass
            elif node.contents is not None:
                out.append(render(node.contents, acc))
        elif cls == "HTMLEntity":
            out.append(node.normalize())
        elif cls == "ExternalLink":
            if node.title is not None:
                out.append(render(node.title, acc))
    return "".join(out)


def parse_date(text: str | None) -> str | None:
    """First full or partial date in a text, as ISO (YYYY-MM-DD, YYYY-MM or YYYY)."""
    if not text:
        return None
    s = text.replace("\xa0", " ")
    m = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", s)
    if m:
        return m.group(0)
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b", s)
    if m and m.group(2).lower() in MONTHS:
        return f"{int(m.group(3)):04d}-{MONTHS[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
    m = re.search(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b", s)
    if m and m.group(1).lower() in MONTHS:
        return f"{int(m.group(3)):04d}-{MONTHS[m.group(1).lower()]:02d}-{int(m.group(2)):02d}"
    m = re.search(r"\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b", s)
    if m and 1 <= int(m.group(2)) <= 12:
        return f"{int(m.group(3)):04d}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    m = re.search(r"\b([A-Za-z]{3,9})\s+(\d{4})\b", s)
    if m and m.group(1).lower() in MONTHS:
        return f"{int(m.group(2)):04d}-{MONTHS[m.group(1).lower()]:02d}"
    return None


def split_top(s: str, sep: str) -> list[str]:
    """Split on sep outside [[...]] and {{...}}."""
    parts, depth_l, depth_t, buf, i = [], 0, 0, [], 0
    while i < len(s):
        if s.startswith("[[", i):
            depth_l += 1; buf.append("[["); i += 2; continue
        if s.startswith("]]", i) and depth_l:
            depth_l -= 1; buf.append("]]"); i += 2; continue
        if s.startswith("{{", i):
            depth_t += 1; buf.append("{{"); i += 2; continue
        if s.startswith("}}", i) and depth_t:
            depth_t -= 1; buf.append("}}"); i += 2; continue
        if depth_l == 0 and depth_t == 0 and s.startswith(sep, i):
            parts.append("".join(buf)); buf = []; i += len(sep); continue
        buf.append(s[i]); i += 1
    parts.append("".join(buf))
    return parts


ATTR_START = re.compile(r"^\s*(rowspan|colspan|style|align|class|data-sort-value|data-sort-type|scope|width|bgcolor|"
                        r"nowrap|valign|id|title|height|abbr|headers|lang)\b", re.I)


def split_cell(raw: str) -> tuple[dict, str]:
    parts = split_top(raw, "|")
    if len(parts) >= 2 and ATTR_START.match(parts[0]) and "[[" not in parts[0] and "{{" not in parts[0]:
        attrs = dict((k.lower(), v.strip("\"' ")) for k, v in
                     re.findall(r"([\w-]+)\s*=\s*(\"[^\"]*\"?|'[^']*'?|[^\s]+)", parts[0]))
        return attrs, "|".join(parts[1:])
    return {}, raw


def find_tables(text: str) -> list[tuple[int, str]]:
    """Top-level wikitables with their offsets."""
    out = []
    lines = text.split("\n")
    pos = 0
    stack: list[tuple[int, list[str]]] = []
    for line in lines:
        st = line.lstrip()
        if st.startswith("{|"):
            stack.append((pos, [line]))
        elif stack:
            stack[-1][1].append(line)
            if st.startswith("|}"):
                start, body = stack.pop()
                if not stack:
                    out.append((start, "\n".join(body)))
                else:  # a nested table stays inside its parent's text
                    stack[-1][1].extend(body)
        pos += len(line) + 1
    return out


def table_grid(table: str) -> tuple[list[str], list[list[dict]]]:
    """Expand a wikitable into (column headers, rows of cells) with rowspan/colspan applied."""
    rows: list[list[tuple[str, dict, str]]] = []  # (kind, attrs, raw)
    cur: list | None = None
    depth = 0
    for line in table.split("\n")[1:]:
        st = line.strip()
        if depth:
            if st.startswith("|}"):
                depth -= 1
            if cur:
                k, a, r = cur[-1]; cur[-1] = (k, a, r + "\n" + line)
            continue
        if st.startswith("{|"):
            depth += 1
            if cur:
                k, a, r = cur[-1]; cur[-1] = (k, a, r + "\n" + line)
            continue
        if st.startswith("|}"):
            break
        if st.startswith("|+"):
            continue
        if st.startswith("|-"):
            cur = []
            rows.append(cur)
            continue
        if st.startswith("!") or (st.startswith("|") and not st.startswith("|}")):
            if cur is None:
                cur = []; rows.append(cur)
            kind = "h" if st.startswith("!") else "d"
            body = st[1:]
            pieces = split_top(body, "!!" if kind == "h" else "||")
            if kind == "h" and len(pieces) == 1:
                pieces = split_top(body, "||")
            for p in pieces:
                attrs, content = split_cell(p)
                cur.append((kind, attrs, content))
        elif cur:
            k, a, r = cur[-1]
            cur[-1] = (k, a, r + "\n" + line)
    rows = [r for r in rows if r]
    # expand spans
    grid: list[list[dict]] = []
    pending: dict[int, tuple[int, dict]] = {}
    for r in rows:
        out_row: list[dict] = []
        col = 0
        cells = list(r)
        if all(k == "d" for k, _, _ in cells):  # a header's rowspan never reaches into the data rows
            pending = {c: v for c, v in pending.items() if v[1]["kind"] != "h"}
        while cells or (col in pending and pending[col][0] > 0):
            if col in pending and pending[col][0] > 0:
                n, cell = pending[col]
                out_row.append(cell)
                pending[col] = (n - 1, cell)
                col += 1
                continue
            if not cells:
                break
            kind, attrs, raw = cells.pop(0)
            try:
                rs = int(re.sub(r"\D", "", attrs.get("rowspan", "1")) or 1)
                cs = int(re.sub(r"\D", "", attrs.get("colspan", "1")) or 1)
            except ValueError:
                rs, cs = 1, 1
            cell = {"kind": kind, "raw": raw}
            for _ in range(min(cs, 20)):
                out_row.append(cell)
                if rs > 1:
                    pending[col] = (rs - 1, cell)
                col += 1
        grid.append(out_row)
    # header rows: leading rows with only header cells
    headers: list[str] = []
    n_head = 0
    for r in grid:
        if r and all(c["kind"] == "h" for c in r):
            n_head += 1
        else:
            break
    width = max((len(r) for r in grid), default=0)
    for col in range(width):
        parts = []
        for r in grid[:n_head]:
            if col < len(r):
                t = render(mwp.parse(strip_noise(r[col]["raw"])), {}).strip()
                if t and (not parts or parts[-1] != t):
                    parts.append(t)
        headers.append(" ".join(parts))
    return headers, grid[n_head:]


def cell_info(cell: dict | None) -> dict:
    if cell is None:
        return {"text": "", "links": [], "flags": [], "raw": ""}
    if "_info" not in cell:
        acc: dict = {}
        raw = strip_noise(cell["raw"])
        text = render(mwp.parse(raw), acc)
        text = re.sub(r"[ \t]+", " ", text.replace("\xa0", " ")).strip()
        cell["_info"] = {"text": text, "links": acc.get("links", []), "flags": acc.get("flags", []), "raw": raw}
    return cell["_info"]


# ---------------------------------------------------------------- season articles

CARETAKER_RE = re.compile(r"caretaker|interim|\(c\)|provisional|temporary", re.I)
NON_PERSON_LINK = re.compile(r"caretaker|interim|manager|head coach|national .*team|football club|f\.c\.|association football", re.I)


def merged_info(headers: list[str], row: list[dict], i: int | None) -> dict:
    """Cell info of column i joined with the following columns under the same (colspan) header."""
    if i is None or i >= len(row):
        return cell_info(None)
    infos, seen = [], set()
    j = i
    while j < len(row) and headers[j] == headers[i]:
        if id(row[j]) not in seen:
            seen.add(id(row[j]))
            infos.append(cell_info(row[j]))
        j += 1
    if len(infos) == 1:
        return infos[0]
    return {"text": " ".join(x["text"] for x in infos).strip(), "links": [l for x in infos for l in x["links"]],
            "flags": [f for x in infos for f in x["flags"]], "raw": "\n".join(x["raw"] for x in infos)}


def find_col(headers: list[str], *alts, exclude=()) -> int | None:
    for want in alts:
        for i, h in enumerate(headers):
            hl = h.lower()
            if all(w in hl for w in want.split("&")) and not any(x in hl for x in exclude):
                return i
    return None


def person_of(info: dict) -> dict | None:
    """Name, link and flag of the person in a table cell."""
    text = info["text"]
    if not text or text.strip("—–-? ").lower() in ("", "tba", "tbd", "vacant", "n/a", "none"):
        return None
    if re.search(r"pre-?\s?season|^\d+(st|nd|rd|th)$", text.strip(" '"), re.I) or parse_date(text):
        return None
    link = next((t for t, d in info["links"] if not NON_PERSON_LINK.search(t) or "(" in t), None)
    name = None
    if link:
        disp = next(d for t, d in info["links"] if t == link)
        name = disp or re.sub(r"\s*\(.*\)$", "", link)
    else:
        name = re.sub(r"\(.*?\)", "", text).strip(" *†‡§")
        name = re.split(r"\n|/| and |&", name)[0].strip()
    if not name or len(name) > 60:
        return None
    return {"name": re.sub(r"\s+", " ", name).strip(), "link": link,
            "flag": info["flags"][0] if info["flags"] else None,
            "caretaker": bool(CARETAKER_RE.search(text))}


SEASON_ARTICLE = re.compile(r"^\d{4}(?:[–-]\d{2,4})? (.+?) season$")


def club_of(info: dict) -> dict:
    link = info["links"][0][0] if info["links"] else None
    if link and SEASON_ARTICLE.match(link):
        link = SEASON_ARTICLE.match(link).group(1)
    text = info["text"].split("\n")[0].strip(" *")
    return {"text": text, "link": link}


def season_tables(text: str) -> tuple[list[dict], list[dict], dict[str, str]]:
    """(managerial change rows, personnel rows, club display text -> link) of one season article."""
    changes, personnel = [], []
    display_links: dict[str, str] = {}
    body = strip_noise(text)
    for _, tbl in find_tables(body):
        if "wikitable" not in tbl.split("\n")[0]:
            continue
        try:
            headers, rows = table_grid(tbl)
        except Exception as e:  # a malformed table should not stop the run
            print("  table skipped:", e)
            continue
        hl = [h.lower() for h in headers]
        team = find_col(headers, "team", "club", "squad")
        # every linked first cell is a club name usable for unlinked mentions elsewhere
        if team is not None:
            for r in rows:
                if team < len(r):
                    ci = cell_info(r[team])
                    if ci["links"]:
                        display_links.setdefault(ci["text"].split("\n")[0].strip(), ci["links"][0][0])
                        display_links.setdefault(ci["links"][0][1], ci["links"][0][0])
        if team is None:
            continue
        out_c = find_col(headers, "outgoing", exclude=("date",))
        in_c = find_col(headers, "incoming", "replaced", exclude=("date", "announced", "arrived"))
        if out_c is not None and in_c is not None:
            manner = find_col(headers, "manner", "departure", "reason", exclude=("date",))
            vac = find_col(headers, "departed", "date of vacancy", "vacan", "exit&left", "exit", "date of departure",
                           "left", exclude=("announced",))
            if vac is None:
                vac = find_col(headers, "exit", "departure&date")
            pos = find_col(headers, "position", "table", "place")
            app = find_col(headers, "arrived", "date of appointment", "appoint", "incoming date", "date of arrival",
                           exclude=("announced",))
            if app is None:
                app = find_col(headers, "incoming&date")
            if app is None:  # the last date column after the incoming one
                dates = [i for i, h in enumerate(hl) if "date" in h and i > in_c]
                app = dates[0] if dates else None
            for r in rows:
                g = lambda i: cell_info(r[i]) if i is not None and i < len(r) else cell_info(None)
                changes.append({
                    "club": club_of(g(team)), "outgoing": person_of(merged_info(headers, r, out_c)), "manner": g(manner)["text"] or None,
                    "manner_links": g(manner)["links"],
                    "vacated": parse_date(g(vac)["text"]), "position": g(pos)["text"] or None,
                    "incoming": person_of(merged_info(headers, r, in_c)), "appointed": parse_date(g(app)["text"]),
                })
            continue
        mgr = find_col(headers, "head coach", "manager", "coach", "trainer", exclude=("captain", "kit", "assistant",
                                                                                         "general", "sporting"))
        if mgr is not None and any("captain" in h or "kit" in h or "sponsor" in h for h in hl):
            for r in rows:
                if team < len(r) and mgr < len(r):
                    personnel.append({"club": club_of(cell_info(r[team])),
                                      "manager": person_of(merged_info(headers, r, mgr))})
    return changes, personnel, display_links


def season_title(league: str, y: int) -> str | None:
    for t in LEAGUE_TITLES[league]:
        title = t.format(s=season_label(y), y=y)
        if PAGES.get(title):
            return title
    return None


# ---------------------------------------------------------------- names

FOLD = str.maketrans({"ß": "ss", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "đ": "d", "Đ": "d", "ł": "l", "Ł": "l",
                      "ı": "i", "œ": "oe", "þ": "th", "ð": "d"})


def fold(s: str | None) -> str:
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s.translate(FOLD))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def slug(s: str) -> str:
    return fold(s).replace(" ", "-")


def strip_dab(title: str) -> str:
    return re.sub(r"\s*\([^)]*\)$", "", title)


def name_score(a: str, b: str) -> float:
    """How likely two spellings name the same person (1 = same)."""
    fa, fb = fold(a), fold(strip_dab(b))
    if not fa or not fb:
        return 0.0
    if fa == fb:
        return 1.0
    ta, tb = fa.split(), fb.split()
    sa, sb = set(ta), set(tb)
    if sa <= sb or sb <= sa:
        return 0.9
    if fa.replace(" ", "") == fb.replace(" ", ""):
        return 0.95
    if ta[-1] == tb[-1] and len(ta[-1]) > 2:
        if ta[0][:1] == tb[0][:1]:
            return 0.8
        return 0.6
    common = sa & sb
    if common and max(len(w) for w in common) >= 5:
        return 0.5
    return 0.0


CLUB_NOISE = {"fc", "cf", "afc", "f", "c", "sc", "ac", "as", "ss", "ssc", "us", "ud", "cd", "rcd", "sd", "rc", "sv",
              "vfb", "vfl", "tsg", "fk", "calcio", "club", "de", "futbol", "football", "1", "04", "05", "1899", "1909",
              "1907", "1913", "1846", "1860", "1898", "1919", "1900", "1910", "1926", "the", "s", "a", "d", "u", "cfc"}


def club_tokens(s: str) -> list[str]:
    return [t for t in fold(strip_dab(s)).split() if t not in CLUB_NOISE]


def club_score(a: str, b: str) -> float:
    ta, tb = club_tokens(a), club_tokens(b)
    if not ta or not tb:
        return 0.0
    if ta == tb:
        return 1.0
    ja, jb = "".join(ta), "".join(tb)
    if ja == jb:
        return 0.97
    sa, sb = set(ta), set(tb)
    if sa <= sb or sb <= sa:
        return 0.85
    # prefix agreement token by token ("Man City" vs "Manchester City", "Nottm Forest")
    short, long_ = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    if all(any(l.startswith(w[:4]) or w.startswith(l[:4]) for l in long_) for w in short):
        return 0.75
    from difflib import SequenceMatcher
    return 0.7 * SequenceMatcher(None, ja, jb).ratio()


# ---------------------------------------------------------------- tables -> rows

def all_season_rows() -> tuple[list[dict], list[dict]]:
    """Managerial changes and personnel rows of every league season, clubs resolved where linked."""
    changes, personnel = [], []
    for league in LEAGUE_TITLES:
        for y in range(FIRST_SEASON, LAST_SEASON + 1):
            title = season_title(league, y)
            if not title:
                continue
            ch, pe, disp = season_tables(PAGES.get(title)["text"])
            for row in ch + pe:
                c = row["club"]
                if not c["link"]:
                    c["link"] = disp.get(c["text"])
                    if c["link"] and SEASON_ARTICLE.match(c["link"]):
                        c["link"] = SEASON_ARTICLE.match(c["link"]).group(1)
                row["league"], row["year"], row["article"] = league, y, title
            changes.extend(ch)
            personnel.extend(pe)
    # unlinked people: borrow the link of a linked mention with the same name
    by_name: dict[str, Counter] = defaultdict(Counter)
    for row in changes + personnel:
        for k in ("outgoing", "incoming", "manager"):
            p = row.get(k)
            if p and p["link"]:
                by_name[fold(p["name"])][p["link"]] += 1
                by_name[fold(strip_dab(p["link"]))][p["link"]] += 1
    for row in changes + personnel:
        for k in ("outgoing", "incoming", "manager"):
            p = row.get(k)
            if p and not p["link"] and by_name.get(fold(p["name"])):
                p["link"] = by_name[fold(p["name"])].most_common(1)[0][0]
    return changes, personnel


# ---------------------------------------------------------------- our clubs

def load_world_clubs() -> list[dict]:
    return read_json(WORLD)["clubs"]


def match_world_clubs(clubs: list[dict], changes: list[dict], personnel: list[dict]) -> dict[str, str]:
    """Our club id -> Wikipedia club title (canonical), matched by name inside the club's league, 2026-27 article
    (then 2025-26 for clubs it doesn't show: an article without a personnel table yet lists only
    the clubs that changed manager)."""
    out: dict[str, str] = {}
    for league in LEAGUE_TITLES:
        used_c, used_l = set(), set()
        for year in (LAST_SEASON, LAST_SEASON - 1):
            cands: dict[str, set[str]] = defaultdict(set)  # link -> names shown for it
            for row in personnel + changes:
                if row["league"] == league and row["year"] == year and row["club"]["link"]:
                    # one entry per article, whatever redirect the table links through
                    cands[canon_club(row["club"]["link"])].update({row["club"]["text"], row["club"]["link"]})
            ours = [c for c in clubs if c["leagueId"] == league and c["id"] not in used_c]
            scored = []
            for c in ours:
                for link, names in cands.items():
                    sc = max(club_score(a, b) for a in (c["name"], c["shortName"]) for b in names)
                    scored.append((sc, c["id"], link))
            for sc, cid, link in sorted(scored, reverse=True):
                if cid in used_c or link in used_l or sc < 0.5:
                    continue
                out[cid] = link
                used_c.add(cid)
                used_l.add(link)
    return out


def current_candidates(club_link: str, changes: list[dict], personnel: list[dict]) -> list[dict]:
    """People shown at a club in the 2026-27 article: personnel table first, then the changes, latest first."""
    out = []
    for row in personnel:
        if row["year"] == LAST_SEASON and canon_club(row["club"]["link"]) == club_link and row["manager"]:
            out.append(row["manager"])
    rows = [r for r in changes if r["year"] == LAST_SEASON and canon_club(r["club"]["link"]) == club_link]
    rows.sort(key=lambda r: r["appointed"] or r["vacated"] or "", reverse=True)
    for r in rows:
        for k in ("incoming", "outgoing"):
            if r[k]:
                out.append(r[k])
    return out


def match_fotmob_manager(name: str | None, cands: list[dict]) -> dict | None:
    if not name:
        return None
    best = max(cands, key=lambda p: max(name_score(name, p["name"]), name_score(name, p["link"] or "")), default=None)
    if best and max(name_score(name, best["name"]), name_score(name, best["link"] or "")) >= 0.6:
        return best
    return None


# ---------------------------------------------------------------- biographies

NOT_MANAGER_ROLE = re.compile(r"assistant|director|coordinator|analyst|scout|fitness|goalkeep|advis|president|"
                              r"chairman|ambassador|consultant|technical|set[- ]piece|individual|development|"
                              r"\bcoach\b(?!.*head)|sporting", re.I)
YOUTH_NT = re.compile(r"under[- ]?\d+|\bU-?\d+\b|youth|olympic|amateur|\bB\b|futsal|beach|women|universiade|"
                      r"military|students|\bA'|reserve", re.I)
NT_LINK = re.compile(r"national.*(football|soccer) team|national team", re.I)


def find_infobox(code):
    for t in code.filter_templates(recursive=False):
        n = _tpl_name(t)
        if n.startswith("infobox football biography") or n in ("infobox footballer", "infobox football manager"):
            return t
    for t in code.filter_templates():
        if _tpl_name(t).startswith("infobox football biography"):
            return t
    return None


def years_of(text: str) -> tuple[int | None, int | None, bool]:
    """(from, to, open-ended) of an infobox years field like '2019–2021', '2023–', '2015', '2019–20'."""
    t = text.replace("\xa0", " ")
    ys = [int(y) for y in re.findall(r"(?<!\d)(1[89]\d\d|20\d\d)(?!\d)", t)]
    if not ys:
        return None, None, False
    if len(ys) >= 2:
        return ys[0], ys[-1], False
    y = ys[0]
    m = re.search(rf"{y}\s*[–—\-−]\s*(\d{{2}})(?!\d)", t)
    if m:
        return y, (y // 100) * 100 + int(m.group(1)), False
    if re.search(rf"{y}\s*[–—\-−]\s*(present|now|current)?\s*$", t.strip(), re.I) or re.search(rf"{y}\s*[–—\-−]", t):
        return y, None, True
    return y, y, False


def parse_bio(text: str) -> dict | None:
    code = mwp.parse(strip_noise(text))
    box = find_infobox(code)
    if box is None:
        return None
    fields: dict[str, object] = {}
    for p in box.params:
        k = re.sub(r"[\s_]", "", str(p.name).strip().lower())
        fields[k] = p.value

    def info(key):
        v = fields.get(key)
        if v is None:
            return {"text": "", "links": [], "flags": []}
        acc: dict = {}
        txt = render(v, acc)
        return {"text": re.sub(r"[ \t]+", " ", txt).strip(), "links": acc.get("links", []),
                "flags": acc.get("flags", [])}

    out: dict = {}
    nm = info("name")["text"].split("\n")[0].strip()
    out["name"] = nm or None
    out["birth"] = parse_date(info("birthdate")["text"])
    out["dead"] = bool(info("deathdate")["text"].strip())
    # managerial spells: numbered fields, or one field with line breaks (older boxes)
    pairs = []
    idx = sorted({int(m.group(1)) for k in fields for m in [re.fullmatch(r"managerclubs(\d+)", k)] if m})
    for i in idx:
        pairs.append((info(f"manageryears{i}"), fields.get(f"managerclubs{i}")))
    if not idx and "managerclubs" in fields:
        ys = info("manageryears")["text"].split("\n")
        cs = re.split(r"<br\s*/?>|\n", str(fields["managerclubs"]))
        for y, c in zip(ys, [c for c in cs if c.strip()]):
            pairs.append(({"text": y}, mwp.parse(c)))
    spells = []
    for yinfo, cval in pairs:
        if cval is None:
            continue
        acc: dict = {}
        ctext = re.sub(r"[ \t]+", " ", render(cval if not isinstance(cval, str) else mwp.parse(cval), acc)).strip()
        if not ctext:
            continue
        links = [l for l in acc.get("links", []) if not re.search(r"caretaker|interim|manager \(", l[0], re.I)]
        y0, y1, open_ = years_of(yinfo["text"])
        role = re.findall(r"\(([^)]*)\)", ctext)
        role_txt = " ".join(role) + " " + re.sub(r"\[\[.*?\]\]", "", ctext.split("\n")[0])
        if NOT_MANAGER_ROLE.search(" ".join(role)) and not re.search(r"head coach|manager|caretaker|interim",
                                                                    " ".join(role), re.I):
            continue
        link = links[0][0] if links else None
        disp = links[0][1] if links else re.sub(r"\(.*?\)", "", ctext).strip()
        is_nt = bool((link and NT_LINK.search(link)) or NT_LINK.search(ctext))
        spells.append({
            "club": link or disp, "clubText": disp, "linked": bool(link),
            "fromYear": y0, "toYear": y1, "open": open_,
            "caretaker": bool(re.search(r"caretaker|interim|provisional|temporary", role_txt + ctext, re.I)),
            "nationalTeam": is_nt,
            "youthTeam": bool(is_nt and YOUTH_NT.search((link or "") + " " + disp)),
        })
    out["spells"] = spells
    # playing career
    cidx = sorted({int(m.group(1)) for k in fields for m in [re.fullmatch(r"clubs(\d+)", k)] if m})
    if cidx:
        last = info(f"clubs{cidx[-1]}")
        last_club = last["links"][0][0] if last["links"] else (re.sub(r"\(.*?\)", "", last["text"]).strip() or None)
        caps = 0
        nidx = sorted({int(m.group(1)) for k in fields for m in [re.fullmatch(r"nationalteam(\d+)", k)] if m})
        senior = []
        for i in nidx:
            nt = info(f"nationalteam{i}")
            target = nt["links"][0][0] if nt["links"] else nt["text"]
            if YOUTH_NT.search(target + " " + nt["text"]):
                continue
            c = re.search(r"\d+", info(f"nationalcaps{i}")["text"])
            caps += int(c.group(0)) if c else 0
            senior.append(target)
        out["playing"] = {"lastClub": last_club, "caps": caps}
        out["seniorTeams"] = senior
    else:
        out["playing"] = None
        out["seniorTeams"] = []
    return out


# ---------------------------------------------------------------- countries

FIFA_LIST = "List of FIFA country codes"


def fifa_path() -> Path:
    return RAW_WP / "rendered" / "List_of_FIFA_country_codes.json"


def fetch_fifa_list() -> None:
    p = fifa_path()
    if not p.exists():
        r = http_get(WP_API, {"action": "parse", "page": FIFA_LIST, "prop": "text", "format": "json",
                              "formatversion": 2})
        write_json(p, r.json())


_FIFA: dict | None = None
GAME_NATIONS: set[str] = set()


def fifa_codes() -> dict[str, list[str]]:
    """Folded country name (link title and shown name) -> codes, FIFA members' section first, then the
    non-member and former codes, from the rendered list."""
    global _FIFA
    if _FIFA is None:
        html = read_json(fifa_path())["parse"]["text"]
        start = html.find('id="FIFA_member_codes"')
        member_end = html.find('id="Non-FIFA_member_codes"')
        _FIFA = defaultdict(list)
        for m in re.finditer(r"<tr>(.*?)</tr>", html[start:], flags=re.S):
            row = m.group(1)
            cells = re.findall(r"<td[^>]*>(.*?)</td>", row, flags=re.S)
            if len(cells) < 2:
                continue
            code = re.sub(r"<[^>]+>", "", cells[1]).strip()
            if not re.fullmatch(r"[A-Z]{3}", code):
                continue
            names = [re.sub(r"\s+(men's\s+)?national (association )?football team$", "", t.replace("&#39;", "'"))
                     for t in re.findall(r'title="([^"]+)"', cells[0])]
            shown = re.sub(r"<[^>]+>", "", cells[0]).replace("&#160;", " ").strip()
            for n in names + [shown]:
                if n and code not in _FIFA[fold(n)]:
                    _FIFA[fold(n)].append(code)
            if start + m.start() < member_end:
                _FIFA["__members__"].append(code)
    return _FIFA


def pick_code(codes: list[str]) -> str | None:
    """Prefer a code the game already uses (FotMob spelling), then a FIFA member's code."""
    for c in codes:
        if c in GAME_NATIONS:
            return c
    members = set(fifa_codes()["__members__"])
    for c in codes:
        if c in members:
            return c
    return None


def country_code(name: str | None) -> str | None:
    if not name:
        return None
    n = re.sub(r"\s+(men's\s+)?national (association )?(football|soccer) team$", "", strip_dab(name).strip(), flags=re.I)
    n = re.sub(r"\s+national under-\d+ (football|soccer) team$", "", n, flags=re.I)
    return pick_code(fifa_codes().get(fold(n), []))


def flag_code(flag: str | None) -> str | None:
    """A {{flagicon}} argument: a trigram (mostly the same as FIFA's) or a country name."""
    if not flag:
        return None
    if len(flag) == 3 and flag in GAME_NATIONS:
        return flag
    if len(flag) == 3 and flag in fifa_codes()["__members__"]:
        same = [c for name, codes in fifa_codes().items() if name != "__members__" and codes and codes[0] == flag
                for c in codes]  # the same country under the game's spelling, if any
        return pick_code(same) or flag
    return country_code(flag)


# ---------------------------------------------------------------- ClubElo

def elo_months() -> list[str]:
    out = []
    y, m = ELO_FIRST
    while (y, m) <= ELO_LAST:
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def fetch_clubelo() -> None:
    failures = 0
    todo = [m for m in elo_months() if not (RAW_ELO / f"{m}-01.csv").exists()]
    for i, month in enumerate(todo):
        try:
            r = http_get(ELO_API + f"{month}-01", timeout=30)
        except requests.RequestException as e:
            failures += 1
            print(f"  clubelo {month}: {type(e).__name__}", flush=True)
            if failures >= 3:
                print("  clubelo unreachable; stopping this stage (run fetch again later)")
                return
            continue
        failures = 0
        if r.text.startswith("Rank,Club"):
            RAW_ELO.mkdir(parents=True, exist_ok=True)
            (RAW_ELO / f"{month}-01.csv").write_text(r.text, encoding="utf-8")
        print(f"  clubelo: {i + 1}/{len(todo)}", flush=True)


def load_elo() -> dict[str, dict[str, dict]]:
    """month 'YYYY-MM' -> ClubElo club name -> {country, level, elo}."""
    out: dict[str, dict[str, dict]] = {}
    for month in elo_months():
        p = RAW_ELO / f"{month}-01.csv"
        if not p.exists():
            continue
        snap = {}
        for row in csv.DictReader(io.StringIO(p.read_text(encoding="utf-8"))):
            try:
                lvl = int(row["Level"]) if row.get("Level", "").strip() not in ("", "None") else None
                snap[row["Club"]] = {"country": row["Country"], "level": lvl, "elo": float(row["Elo"])}
            except (KeyError, ValueError):
                continue
        out[month] = snap
    return out



# ---------------------------------------------------------------- Elo rebuilt from results
# api.clubelo.com does not answer from here, so the monthly snapshots load_elo() reads are rebuilt:
# match results from football-data.co.uk, rated with ClubElo's method, then put on ClubElo's scale
# with the ratings shown on the clubelo.com home page (today's rating of every club).

RAW_FD = DATA / "raw" / "footballdata"
FD_URL = "https://www.football-data.co.uk/mmz4281/{season}/{div}.csv"
FD_DIVS = {"E0": ("ENG", 1), "E1": ("ENG", 2), "SP1": ("ESP", 1), "SP2": ("ESP", 2), "D1": ("GER", 1),
           "D2": ("GER", 2), "I1": ("ITA", 1), "I2": ("ITA", 2), "F1": ("FRA", 1), "F2": ("FRA", 2),
           "N1": ("NED", 1), "P1": ("POR", 1), "T1": ("TUR", 1), "B1": ("BEL", 1)}
FD_FIRST, FD_LAST = 1999, 2026  # seasons 1999-00 .. 2026-27
ELO_K, ELO_HOME = 20.0, 65.0
CLUBELO_HOME = RAW_ELO / "current.html"


def fd_code(y: int) -> str:
    return f"{y % 100:02d}{(y + 1) % 100:02d}"


def fetch_footballdata() -> None:
    for y in range(FD_FIRST, FD_LAST + 1):
        for div in FD_DIVS:
            p = RAW_FD / fd_code(y) / f"{div}.csv"
            miss = p.with_suffix(".missing")
            if p.exists() or miss.exists():
                continue
            p.parent.mkdir(parents=True, exist_ok=True)
            try:
                r = http_get(FD_URL.format(season=fd_code(y), div=div), timeout=60)
                body = r.content
                if b"HomeTeam" in body[:400] or b"FTHG" in body[:600]:
                    p.write_bytes(body)
                else:
                    miss.write_text("not a results file", encoding="utf-8")
            except requests.HTTPError as e:
                miss.write_text(str(e), encoding="utf-8")
            print(f"  football-data {fd_code(y)} {div}", flush=True)


def fetch_clubelo_home() -> None:
    if not CLUBELO_HOME.exists():
        r = http_get("https://clubelo.com/", timeout=60)
        RAW_ELO.mkdir(parents=True, exist_ok=True)
        CLUBELO_HOME.write_text(r.text, encoding="utf-8")


def clubelo_current() -> tuple[list[dict], dict[tuple, float]]:
    """Today's ClubElo ratings from the saved home page: clubs (name, country, level, elo) and
    ClubElo's own league averages by (country, level)."""
    h = CLUBELO_HOME.read_text(encoding="utf-8")
    clubs, avgs = [], {}
    level, pending_avg = None, None
    for row in re.findall(r"<tr>(.*?)</tr>", h, flags=re.S):
        m = re.search(r"Level (\d+) \((\d+) teams\).*?⌀\s*(\d+)", row, flags=re.S)
        if m:
            level, pending_avg = int(m.group(1)), float(m.group(3))
            continue
        m = re.search(r'href="/([A-Z]{3})".*?<a href="/([^"]+)"><span class="NonAst">[^<]*</span>'
                      r'<span class="Ast">([^<]+)</span></a></td><td class="r">(\d+)', row, flags=re.S)
        if not m or level is None:
            continue
        country, slug_, shown, elo = m.group(1), m.group(2), m.group(3), float(m.group(4))
        name = shown if slug_.startswith("lsapi") else re.sub(r"(?<=[a-z])(?=[A-Z0-9])", " ", slug_)
        clubs.append({"name": name, "shown": shown, "country": country, "level": level, "elo": elo})
        if pending_avg is not None:
            avgs[(country, level)] = pending_avg
            pending_avg = None
    return clubs, avgs


def read_results() -> list[tuple]:
    """(date, country, tier, season, home, away, home goals, away goals) of every saved match."""
    out = []
    for y in range(FD_FIRST, FD_LAST + 1):
        for div, (country, tier) in FD_DIVS.items():
            p = RAW_FD / fd_code(y) / f"{div}.csv"
            if not p.exists():
                continue
            raw = p.read_bytes()
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw.decode("latin-1")
            for r in csv.DictReader(io.StringIO(text)):
                home, away = (r.get("HomeTeam") or r.get("HT") or "").strip(), (r.get("AwayTeam") or r.get("AT") or "").strip()
                try:
                    hg, ag = int(r["FTHG"]), int(r["FTAG"])
                    d, mo, yy = (r.get("Date") or "").strip().split("/")
                except (KeyError, ValueError, TypeError):
                    continue
                yy = int(yy)
                if yy < 100:
                    yy += 2000 if yy < 50 else 1900
                if not home or not away:
                    continue
                out.append((f"{yy:04d}-{int(mo):02d}-{int(d):02d}", country, tier, y, home, away, hg, ag))
    out.sort()
    return out


def gd_multiplier(gd: int) -> float:
    """More points change hands for wider margins (1 goal: x1, 2: x1.5, n >= 3: x(11+n)/8)."""
    gd = abs(gd)
    return 1.0 if gd <= 1 else 1.5 if gd == 2 else (11 + gd) / 8


def rate_history(matches: list[tuple]):
    """Ratings by country, one pool for both tiers. Returns per-country ratings timeline and season rosters."""
    rosters: dict[tuple, set] = defaultdict(set)  # (country, tier, season) -> clubs
    for _, c, t, y, h, a, *_ in matches:
        rosters[(c, t, y)].update((h, a))
    rating: dict[tuple, float] = {}               # (country, club) -> rating
    history: dict[tuple, list] = defaultdict(list)  # (country, club) -> [(date, rating after the day)]
    started: set[tuple] = set()

    def seed(c, t, y):
        if (c, t, y) in started:
            return
        started.add((c, t, y))
        prev = rosters.get((c, t, y - 1), set())
        cur = rosters[(c, t, y)]
        left = [rating[(c, x)] for x in prev - cur if (c, x) in rating]
        known = [rating[(c, x)] for x in cur if (c, x) in rating]
        base = (sum(left) / len(left) if left else sum(known) / len(known) if known else 1500.0)
        for x in cur:
            if (c, x) not in rating:
                rating[(c, x)] = base
                history[(c, x)].append(("", base))  # the starting rating, before any match

    for day, c, t, y, h, a, hg, ag in matches:
        seed(c, t, y)
        rh, ra = rating[(c, h)], rating[(c, a)]
        exp = 1 / (1 + 10 ** ((ra - rh - ELO_HOME) / 400))
        res = 1.0 if hg > ag else 0.5 if hg == ag else 0.0
        delta = ELO_K * gd_multiplier(hg - ag) * (res - exp)
        rating[(c, h)] = rh + delta
        rating[(c, a)] = ra - delta
        history[(c, h)].append((day, rating[(c, h)]))
        history[(c, a)].append((day, rating[(c, a)]))
    return history, rosters


def rating_on(hist: list, day: str) -> float | None:
    """Rating at the start of a day (after every earlier match)."""
    lo, hi = 0, len(hist)
    while lo < hi:
        mid = (lo + hi) // 2
        if hist[mid][0] < day:
            lo = mid + 1
        else:
            hi = mid
    return hist[lo - 1][1] if lo else None


FD_ALIASES = {"ESP": {"Ath Madrid": "atletico", "Ath Bilbao": "athletic-club", "La Coruna": "Depor"}}


def build_elo_snapshots() -> None:
    matches = read_results()
    if not matches:
        print("no football-data results on disk; run fetch first")
        return
    history, rosters = rate_history(matches)
    current, ce_avgs = clubelo_current()
    last_season = max(y for (_, _, y) in rosters)
    # football-data name -> ClubElo name, inside a country: names first, then a lone leftover per level
    names: dict[tuple, str] = {}
    for c in sorted({c for c, _, _ in rosters}):
        ce = [x for x in current if x["country"] == c]
        fd = sorted({x for (cc, t, y), cl in rosters.items() if cc == c and y == last_season for x in cl})
        scored = []
        for f in fd:
            for x in ce:
                sc = max(elo_score(x["name"], f), elo_score(f, x["name"]), elo_score(x["shown"], f),
                         elo_score(f, x["shown"]))
                if sc >= 0.7:
                    scored.append((sc, f, x["name"]))
        used_f, used_c = set(), set()
        # football-data's abbreviations that no name score can see through.
        for f, n in FD_ALIASES.get(c, {}).items():
            if f in fd and any(x["name"] == n for x in ce):
                names[(c, f)] = n
                used_f.add(f); used_c.add(n)
        for sc, f, n in sorted(scored, reverse=True):
            if f not in used_f and n not in used_c:
                names[(c, f)] = n
                used_f.add(f); used_c.add(n)
        for t in (1, 2):
            left_f = [f for f in rosters.get((c, t, last_season), ()) if f not in used_f]
            left_c = [x["name"] for x in ce if x["level"] == t and x["name"] not in used_c]
            if len(left_f) == 1 and len(left_c) == 1:
                names[(c, left_f[0])] = left_c[0]
                used_f.add(left_f[0]); used_c.add(left_c[0])
    # anchor: per country and tier, mean of ours on the latest day vs ClubElo's mean today
    last_day = max(m[0] for m in matches)
    ce_by = {(x["country"], x["name"]): x for x in current}
    shifts: dict[tuple, float] = {}
    print("shifts (ours -> ClubElo scale), per country and tier, matched clubs only:")
    for (c, t, y), cl in sorted(rosters.items()):
        if y != last_season:
            continue
        pairs = [(rating_on(history[(c, f)], "9999"), ce_by[(c, names[(c, f)])]["elo"])
                 for f in cl if (c, f) in names and (c, names[(c, f)]) in ce_by]
        if not pairs:
            continue
        ours = sum(p[0] for p in pairs) / len(pairs)
        theirs = sum(p[1] for p in pairs) / len(pairs)
        shifts[(c, t)] = theirs - ours
        print(f"  {c} {t}: {len(pairs)}/{len(cl)} clubs matched, ours {ours:.0f}, ClubElo {theirs:.0f} "
              f"(ClubElo league average {ce_avgs.get((c, t), float('nan')):.0f}), shift {theirs - ours:+.0f}")
    unmatched_now = sorted(f"{c}:{f}" for (c, t, y), cl in rosters.items() if y == last_season
                           for f in cl if (c, f) not in names)
    print("  current clubs without a ClubElo name:", ", ".join(unmatched_now) or "none")
    # monthly files in the API format
    RAW_ELO.mkdir(parents=True, exist_ok=True)
    written = 0
    for month in elo_months():
        day = f"{month}-01"
        y = int(month[:4]) if int(month[5:7]) >= 7 else int(month[:4]) - 1
        rows = []
        for (c, t, yy), cl in rosters.items():
            shift = shifts.get((c, t), shifts.get((c, 1)))
            if yy != y or shift is None:
                continue
            for f in cl:
                r = rating_on(history[(c, f)], day)
                if r is not None:
                    rows.append((r + shift, names.get((c, f), f), c, t))
        if not rows:
            continue
        rows.sort(key=lambda x: -x[0])
        lines = ["Rank,Club,Country,Level,Elo,From,To"]
        for i, (e, n, c, t) in enumerate(rows, 1):
            lines.append(f"{i},{n},{c},{t},{e:.2f},{day},{day}")
        (RAW_ELO / f"{month}-01.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")
        written += 1
    print(f"wrote {written} monthly snapshots to {RAW_ELO}")

# ---------------------------------------------------------------- people in the tables

def canon_person(link: str | None) -> str | None:
    if not link:
        return None
    p = PROPS.get(link)
    return p["title"] if p else None


def canon_club(link: str | None) -> str | None:
    if not link:
        return None
    p = PROPS.get(link)
    return p["title"] if p else link


def is_caretaker_appearance(row: dict, role: str) -> bool:
    p = row[role]
    if p["caretaker"]:
        return True
    if role == "outgoing" and row["manner"] and re.search(r"caretaker|interim", row["manner"], re.I):
        return True
    return False


def resolve_current(clubs, club_titles, changes, personnel, fetch: bool) -> dict[str, dict]:
    """Our club id -> the person in charge on 11 Dec 2026: FotMob's name matched to a Wikipedia
    article; for clubs without a FotMob name, the latest 2026-27 change in Wikipedia."""
    out = {}
    for c in clubs:
        link_club = club_titles.get(c["id"])
        cands = current_candidates(link_club, changes, personnel) if link_club else []
        name = c.get("managerName")
        rec = {"name": name, "link": None, "source": "fotmob", "caretaker": False}
        if name:
            hit = match_fotmob_manager(name, cands)
            if hit:
                rec.update(link=hit["link"], caretaker=hit["caretaker"], wikiName=hit["name"], flag=hit["flag"])
            if not rec["link"]:
                titles = wp_search(f"{name} football manager", fetch) or []
                if fetch and titles:
                    PAGES.fetch(titles)
                best = None
                for t in titles:
                    pg = PAGES.get(t)
                    if not pg or not pg["text"]:
                        continue
                    bio = parse_bio(pg["text"])
                    if not bio:
                        continue
                    sc = max(name_score(name, pg["title"]), name_score(name, bio.get("name") or ""))
                    at_club = any(link_club and (s["club"] == link_club or club_score(s["clubText"], c["name"]) >= 0.85)
                                  for s in bio["spells"])
                    if sc >= 0.6 and (at_club or sc >= 0.9):
                        best = (at_club, sc, pg["title"]) if best is None or (at_club, sc) > best[:2] else best
                if best:
                    rec["link"] = best[2]
                    rec["searched"] = True
        else:
            rec["source"] = "wikipedia"
            rows = [r for r in changes if r["year"] == LAST_SEASON and r["club"]["link"] == link_club]
            rows.sort(key=lambda r: max(r["appointed"] or "", r["vacated"] or ""))
            if rows:
                last = rows[-1]
                if last["incoming"]:
                    rec.update(name=last["incoming"]["name"], link=last["incoming"]["link"],
                               caretaker=last["incoming"]["caretaker"], flag=last["incoming"]["flag"])
            else:
                pm = next((r["manager"] for r in personnel if r["year"] == LAST_SEASON
                           and r["club"]["link"] == link_club and r["manager"]), None)
                if pm:
                    rec.update(name=pm["name"], link=pm["link"], caretaker=pm["caretaker"], flag=pm["flag"])
        out[c["id"]] = rec
    return out


def table_people(changes, personnel, since: int) -> set[str]:
    out = set()
    for r in changes:
        if r["year"] >= since:
            for k in ("outgoing", "incoming"):
                if r[k] and r[k]["link"]:
                    out.add(r[k]["link"])
    for r in personnel:
        if r["year"] >= since and r["manager"] and r["manager"]["link"]:
            out.add(r["manager"]["link"])
    return out


# ---------------------------------------------------------------- fetch

def fetch() -> None:
    print("ClubElo snapshots")
    fetch_clubelo()
    print("football-data results and the clubelo.com home page (for `elo` when the API is down)")
    fetch_clubelo_home()
    fetch_footballdata()
    print("season articles")
    titles = [t.format(s=season_label(y), y=y) for y in range(FIRST_SEASON, LAST_SEASON + 1)
              for ts in LEAGUE_TITLES.values() for t in ts[:1]]
    PAGES.fetch(titles, batch=10)
    PAGES.fetch([t.format(s=season_label(y), y=y) for y in range(FIRST_SEASON, LAST_SEASON + 1)
                 for lg, ts in LEAGUE_TITLES.items() for t in ts[1:] if not season_title(lg, y)], batch=10)
    fetch_fifa_list()
    changes, personnel = all_season_rows()
    clubs = load_world_clubs()
    club_titles = match_world_clubs(clubs, changes, personnel)
    print("current managers")
    current = resolve_current(clubs, club_titles, changes, personnel, fetch=True)
    print("redirects of every person and club in the tables")
    PROPS.fetch(table_people(changes, personnel, FIRST_SEASON))
    PROPS.fetch({r["club"]["link"] for r in changes + personnel if r["club"]["link"]} | set(club_titles.values()))
    print("biographies")
    people = table_people(changes, personnel, POOL_FROM) | {c["link"] for c in current.values() if c["link"]}
    PAGES.fetch(people, batch=40)
    bios = {}
    for t in people:
        pg = PAGES.get(t)
        if pg and pg["text"]:
            b = parse_bio(pg["text"])
            if b:
                bios[pg["title"]] = (pg, b)
    print("clubs of the spells")
    PROPS.fetch({s["club"] for _, b in bios.values() for s in b["spells"] if s["linked"]})
    print("wikidata")
    club_q = {PROPS.get(s["club"])["wikidata"] for _, b in bios.values() for s in b["spells"]
              if s["linked"] and PROPS.get(s["club"])}
    WIKIDATA.fetch({pg["wikidata"] for pg, _ in bios.values()} | club_q)
    countries = set()
    for q in {pg["wikidata"] for pg, _ in bios.values()} | club_q:
        e = WIKIDATA.get(q)
        if e:
            for prop in ("P27", "P1532", "P17"):
                countries.update(claim_ids(e, prop))
    WIKIDATA.fetch(countries, props="labels|sitelinks")
    print("done")


def claim_ids(ent: dict, prop: str) -> list[str]:
    out = []
    for c in ent.get("claims", {}).get(prop, []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("id"):
            out.append(v["id"])
    return out


def _qual_time(claim: dict, prop: str) -> str | None:
    for q in claim.get("qualifiers", {}).get(prop, []):
        v = q.get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("time"):
            m = re.match(r"[+-](\d{4})-(\d{2})-(\d{2})", v["time"])
            prec = v.get("precision", 11)
            if m:
                return (f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if prec >= 11 else
                        f"{m.group(1)}-{m.group(2)}" if prec == 10 else m.group(1))
    return None


def wd_periods(person: dict | None, person_q: str | None, club_q: str | None) -> list[tuple]:
    """(start, end) of head-coach periods linking a person and a club in Wikidata: the person's
    'coach of sports team' (P6087) and the club's 'head coach' (P286) statements."""
    out = []
    if not club_q:
        return out
    for c in (person or {}).get("claims", {}).get("P6087", []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("id") == club_q:
            out.append((_qual_time(c, "P580"), _qual_time(c, "P582")))
    club = WIKIDATA.get(club_q)
    for c in (club or {}).get("claims", {}).get("P286", []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("id") == person_q:
            out.append((_qual_time(c, "P580"), _qual_time(c, "P582")))
    return out


def claim_time(ent: dict, prop: str) -> str | None:
    for c in ent.get("claims", {}).get(prop, []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("time"):
            t, prec = v["time"], v.get("precision", 11)
            m = re.match(r"[+-](\d{4})-(\d{2})-(\d{2})", t)
            if m:
                return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if prec >= 11 else (
                    f"{m.group(1)}-{m.group(2)}" if prec == 10 else m.group(1))
    if ent.get("claims", {}).get(prop):
        return "unknown"  # the claim exists (e.g. somevalue) without a usable date
    return None



# ---------------------------------------------------------------- ClubElo name matching

NOT_FIRST_TEAM = re.compile(r"youth|academy|juvenil|women|femen|frauen", re.I)
RESERVE = {"ii", "b", "c", "u23", "u21", "u19", "u18", "castilla", "reserves", "reserve", "primavera", "atletic",
           "youth", "academy", "women", "femenino", "feminine", "feminin", "frauen", "ladies", "w", "juvenil",
           "under", "21", "23", "19", "mestalla", "fortuna", "promesas", "deportivo aragon"}
UK = {"ENG", "SCO", "WAL", "NIR"}


def translit_de(s: str) -> str:
    return s.replace("ö", "oe").replace("ü", "ue").replace("ä", "ae").replace("Ö", "Oe").replace("Ü", "Ue") \
        .replace("Ä", "Ae")


def elo_tokens(name: str) -> list[str]:
    spaced = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name)
    return fold(spaced).split()


def _subseq(t: str, w: str) -> bool:
    if not t or not w or t[0] != w[0]:
        return False
    it = iter(w)
    return all(ch in it for ch in t)


def elo_score(elo_name: str, wiki_name: str) -> float:
    te = elo_tokens(elo_name)
    tn = club_tokens(wiki_name)
    if not te or not tn:
        return 0.0
    if any(t in RESERVE for t in tn) and not any(t in RESERVE for t in te):
        return 0.0
    je, jn = "".join(te), "".join(tn)
    if je == jn:
        return 1.0
    j, used = 0, set()
    ok = True
    for t in te:
        found = False
        while j < len(tn):
            w = tn[j]
            if w == t or (len(t) >= 3 and w.startswith(t)) or (len(t) >= 2 and _subseq(t, w)):
                used.add(j); j += 1; found = True
                break
            k = len(t)  # initials of consecutive words ("SG" = Saint-Germain)
            if 2 <= k <= 4 and j + k <= len(tn) and "".join(x[0] for x in tn[j:j + k]) == t:
                used.update(range(j, j + k)); j += k; found = True
                break
            j += 1
        if not found:
            ok = False
            break
    if ok:
        return max(0.6, 0.92 - 0.04 * (len(tn) - len(used)))
    if len(je) >= 5 and je in jn:
        return 0.8
    return 0.0


def club_names(title: str, ent: dict | None, shown: set[str]) -> list[str]:
    names = {title, strip_dab(title)} | {s for s in shown if s}
    if ent:
        for lab in ent.get("labels", {}).values():
            names.add(lab["value"])
        for al in ent.get("aliases", {}).values():
            for a in al:
                names.add(a["value"])
    out = set()
    for n in names:
        out.add(n)
        out.add(translit_de(n))
    return sorted(out)


def club_countries(ent: dict | None) -> set[str]:
    out = set()
    for q in claim_ids(ent or {}, "P17"):
        c = WIKIDATA.get(q)
        title = (c or {}).get("sitelinks", {}).get("enwiki", {}).get("title")
        label = (c or {}).get("labels", {}).get("en", {}).get("value")
        if title == "United Kingdom" or label == "United Kingdom":
            out |= UK
        code = country_code(title) or country_code(label)
        if code:
            out.add(code)
    return out


def match_elo(titles: dict[str, set[str]], elo: dict) -> tuple[dict[str, str | None], dict]:
    """Wikipedia club title -> ClubElo club name (None when not found). Also returns notes."""
    by_country: dict[str, Counter] = defaultdict(Counter)
    for snap in elo.values():
        for name, row in snap.items():
            by_country[row["country"]][name] += 1
    elo_countries = set(by_country)
    out, notes = {}, {"outside": [], "unmatched": []}
    top_of: dict[str, float] = {}
    for title, shown in titles.items():
        pg = PROPS.get(title)
        ent = WIKIDATA.get(pg["wikidata"]) if pg else None
        countries = club_countries(ent)
        names = club_names(title, ent, shown)
        # youth and women's sides have no first-team Elo (Benfica's youth is not Benfica)
        if NOT_FIRST_TEAM.search(title) or any(NOT_FIRST_TEAM.search(s) for s in shown if s):
            out[title] = None
            continue
        if countries and not countries & elo_countries:
            if not countries & {"MON", "AND", "LIE", "SMR"}:  # tiny states play in neighbours' leagues
                out[title] = None
                notes["outside"].append(title)
                continue
        reserve = any(t in RESERVE for t in club_tokens(title))  # B teams only match a ClubElo B team
        pool = [(c, n) for c in (countries & elo_countries or elo_countries) for n in by_country[c]
                if not reserve or any(t in RESERVE for t in elo_tokens(n))]
        need = 0.7 if countries & elo_countries else 0.95
        best = None
        for country, en in pool:
            scores = [elo_score(en, n) for n in names]
            top = max(scores)
            if top < need:
                continue
            key = (top, sum(scores) / len(scores), by_country[country][en])
            if best is None or key > best[0]:
                best = (key, en)
        out[title] = best[1] if best else None
        if best:
            top_of[title] = best[0][0]
        else:
            notes["unmatched"].append(title)
    # one ClubElo club, several articles: keep the best fits (and exact names, e.g. refounded clubs)
    groups: dict[str, list[str]] = defaultdict(list)
    for t, en in out.items():
        if en:
            groups[en].append(t)
    for en, ts in groups.items():
        hi = max(top_of[t] for t in ts)
        for t in ts:
            if top_of[t] < hi - 1e-6 and top_of[t] < 0.97:
                out[t] = None
                notes["unmatched"].append(t)
    return out, notes


# ---------------------------------------------------------------- build

def month_of(d: str) -> str:
    return d[:7]


def add_months(ym: str, n: int) -> str:
    y, m = int(ym[:4]), int(ym[5:7]) + n
    while m > 12:
        y, m = y + 1, m - 12
    while m < 1:
        y, m = y - 1, m + 12
    return f"{y:04d}-{m:02d}"


def spell_bounds(s: dict) -> tuple[str | None, str | None]:
    """Comparable start and end dates; a year alone counts as 1 July (start) or 30 June (end)."""
    a = s["from"]
    if a and len(a) == 4:
        a = f"{a}-07-01"
    elif a and len(a) == 7:
        a = f"{a}-01"
    b = s["to"]
    if b and len(b) == 4:
        b = f"{b}-06-30" if b != (s["from"] or "")[:4] else f"{b}-07-01"
    elif b and len(b) == 7:
        b = f"{b}-28"
    if a and b and a > b:  # a bare year on one side, a full date in the same year on the other
        if len(s["from"]) == 4:
            a = f"{s['from']}-01-01"
        elif len(s["to"]) == 4:
            b = f"{s['to']}-12-31"
    return a, b


def days_between(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def build() -> None:
    world = read_json(WORLD)
    GAME_NATIONS.update(p["nationality"] for p in world["players"] if p.get("nationality"))
    clubs = world["clubs"]
    changes, personnel = all_season_rows()
    club_titles = match_world_clubs(clubs, changes, personnel)
    current = resolve_current(clubs, club_titles, changes, personnel, fetch=False)
    title_to_id = {canon_club(t): cid for cid, t in club_titles.items()}
    report: dict = {"unresolved": []}

    # people seen in the tables, by canonical article
    flags: dict[str, Counter] = defaultdict(Counter)
    non_caretaker_rows: set[str] = set()
    rows_in: dict[tuple, list] = defaultdict(list)
    rows_out: dict[tuple, list] = defaultdict(list)
    for r in changes:
        r["clubCanon"] = canon_club(r["club"]["link"])
        for role in ("outgoing", "incoming"):
            p = r[role]
            if not p:
                continue
            p["canon"] = canon_person(p["link"])
            if p["canon"]:
                if p["flag"]:
                    flags[p["canon"]][p["flag"]] += 1
                if not is_caretaker_appearance(r, role):
                    non_caretaker_rows.add(p["canon"])
                (rows_in if role == "incoming" else rows_out)[(p["canon"], r["clubCanon"])].append(r)
    for r in personnel:
        r["clubCanon"] = canon_club(r["club"]["link"])
        p = r["manager"]
        if p:
            p["canon"] = canon_person(p["link"])
            if p["canon"]:
                if p["flag"]:
                    flags[p["canon"]][p["flag"]] += 1
                if not p["caretaker"]:
                    non_caretaker_rows.add(p["canon"])

    current_canon = {}
    for cid, rec in current.items():
        t = None
        if rec["link"]:
            pg = PAGES.get(rec["link"])
            t = pg["title"] if pg else canon_person(rec["link"])
        rec["canon"] = t
        current_canon[cid] = t

    # the pool
    cand = {canon_person(l) or l for l in table_people(changes, personnel, POOL_FROM)}
    cand |= {t for t in current_canon.values() if t}
    managers: dict[str, dict] = {}
    skipped = Counter()
    for t in sorted(c for c in cand if c):
        pg = PAGES.get(t)
        if not pg or not pg["text"]:
            skipped["no article fetched"] += 1
            continue
        bio = parse_bio(pg["text"])
        if not bio:
            skipped["no football infobox"] += 1
            continue
        ent = WIKIDATA.get(pg["wikidata"])
        death = claim_time(ent, "P570") if ent else None
        if death or bio["dead"]:
            skipped["dead"] += 1
            continue
        is_current = pg["title"] in current_canon.values()
        senior_real = any(not s["caretaker"] and not s["youthTeam"] and not YOUTH_CLUB.search(s["club"])
                          for s in bio["spells"])
        if not is_current and pg["title"] not in non_caretaker_rows and not senior_real:
            skipped["caretaker only"] += 1
            continue
        managers[pg["title"]] = {"page": pg, "bio": bio, "ent": ent}

    # unlinked names in the tables: a pool manager with the same name and a spell at that club
    by_fold: dict[str, list[str]] = defaultdict(list)
    for t, m in managers.items():
        for n in {m["bio"]["name"] or "", strip_dab(t)}:
            if n:
                by_fold[fold(n)].append(t)
    for r in changes:
        for role in ("outgoing", "incoming"):
            p = r[role]
            if not p or p.get("canon"):
                continue
            hits = [t for t in by_fold.get(fold(p["name"]), [])
                    if any(canon_club(s["club"]) == r["clubCanon"] for s in managers[t]["bio"]["spells"])]
            if len(hits) == 1:
                p["canon"] = hits[0]
                if p["flag"]:
                    flags[hits[0]][p["flag"]] += 1
                (rows_in if role == "incoming" else rows_out)[(hits[0], r["clubCanon"])].append(r)

    # spells, refined with the tables
    elo = load_elo()
    for t, m in managers.items():
        spells = []
        for s in m["bio"]["spells"]:
            club = canon_club(s["club"]) if s["linked"] else s["club"]
            sp = {"club": club, "clubId": title_to_id.get(club) if not s["nationalTeam"] else None,
                  "eloClub": None, "from": str(s["fromYear"]) if s["fromYear"] else None,
                  "to": None if s["open"] else (str(s["toYear"]) if s["toYear"] else None),
                  "caretaker": s["caretaker"], "nationalTeam": s["nationalTeam"],
                  "_youth": s["youthTeam"], "_shown": s["clubText"], "_linked": s["linked"]}
            if s["fromYear"]:
                cands_in = [r for r in rows_in.get((t, club), []) if (r["appointed"] or r["vacated"]) and
                            abs(int((r["appointed"] or r["vacated"])[:4]) - s["fromYear"]) <= 1]
                if cands_in:
                    r = min(cands_in, key=lambda r: (r["incoming"]["caretaker"] != s["caretaker"],
                                                     abs(int((r["appointed"] or r["vacated"])[:4]) - s["fromYear"]),
                                                     r["appointed"] or r["vacated"]))
                    sp["from"] = r["appointed"] or r["vacated"]
            if s["toYear"] and not s["open"]:
                cands_out = [r for r in rows_out.get((t, club), []) if r["vacated"] and
                             abs(int(r["vacated"][:4]) - s["toYear"]) <= 1 and
                             (not sp["from"] or r["vacated"] >= sp["from"][:4])]
                if cands_out:
                    r = min(cands_out, key=lambda r: (abs(int(r["vacated"][:4]) - s["toYear"]), r["vacated"]))
                    sp["to"] = r["vacated"]
            # a year alone: Wikidata's head-coach statements may hold the day or month
            pg_club = PROPS.get(club) if s["linked"] else None
            if pg_club and ((sp["from"] and len(sp["from"]) == 4) or (sp["to"] and len(sp["to"]) == 4)):
                for ws, we in wd_periods(m["ent"], m["page"]["wikidata"], pg_club["wikidata"]):
                    if sp["from"] and len(sp["from"]) == 4 and ws and len(ws) >= 7 and ws[:4] == sp["from"]:
                        sp["from"] = ws
                    if sp["to"] and len(sp["to"]) == 4 and we and len(we) >= 7 and we[:4] == sp["to"] and \
                            (not ws or not sp["from"] or ws[:4] == sp["from"][:4]):
                        sp["to"] = we
            spells.append(sp)
        m["spells"] = spells

    # ClubElo
    need: dict[str, set[str]] = defaultdict(set)
    for m in managers.values():
        for sp in m["spells"]:
            if not sp["nationalTeam"] and sp["_linked"]:
                need[sp["club"]].add(sp["_shown"])
    elo_map, elo_notes = match_elo(need, elo) if elo else ({}, {"outside": [], "unmatched": list(need)})
    months_all = sorted(elo)
    for m in managers.values():
        for sp in m["spells"]:
            sp.update(eloStart=None, eloEnd=None, eloMax=None, eloMin=None, months=None, level=None, leagueElo=None)
            a, b = spell_bounds(sp)
            if a and not (len(sp["from"]) == 4 and sp["to"] and len(sp["to"]) == 4 and sp["from"] == sp["to"]):
                sp["months"] = max(0, round(days_between(a, b or TODAY) / 30.44))
            if sp["nationalTeam"]:
                continue
            en = elo_map.get(sp["club"])
            sp["eloClub"] = en
            if not en or not a:
                continue
            m0, m1 = month_of(a), month_of(b or TODAY)
            vals = [(mo, elo[mo][en]) for mo in months_all if m0 <= mo <= m1 and en in elo[mo]]
            if vals:
                sp["eloMax"] = round(max(v["elo"] for _, v in vals))
                sp["eloMin"] = round(min(v["elo"] for _, v in vals))
            if m0 in elo and en in elo[m0]:
                row = elo[m0][en]
                sp["eloStart"] = round(row["elo"])
                sp["level"] = row["level"]
                top = [v["elo"] for v in elo[m0].values() if v["country"] == row["country"] and v["level"] == 1]
                sp["leagueElo"] = round(sum(top) / len(top)) if top else None
            if m1 in elo and en in elo[m1]:
                sp["eloEnd"] = round(elo[m1][en]["elo"])

    # was the club in a top-five league's first division during the spell? (tables, else ClubElo)
    top_years: dict[str, set[int]] = defaultdict(set)
    for r in changes + personnel:
        if r["league"].endswith("1") and r.get("clubCanon"):
            top_years[r["clubCanon"]].add(r["year"])
    for m in managers.values():
        for sp in m["spells"]:
            sp["_top5"] = False
            a, b = spell_bounds(sp)
            if sp["nationalTeam"] or not a:
                continue
            b = b or TODAY
            if any(a <= f"{y + 1}-06-30" and b >= f"{y}-07-01" for y in top_years.get(sp["club"], ())):
                sp["_top5"] = True
            elif sp.get("eloClub") and sp.get("level") == 1 and elo.get(month_of(a), {}).get(sp["eloClub"], {}) \
                    .get("country") in TOP5:
                sp["_top5"] = True

    # identity, nationality, jobs
    used_ids: set[str] = set()
    out_managers = []
    by_title: dict[str, str] = {}
    nat_missing, birth_missing = 0, 0
    for t, m in sorted(managers.items(), key=lambda kv: fold(kv[1]["bio"]["name"] or kv[0])):
        bio, ent = m["bio"], m["ent"]
        name = bio["name"] or strip_dab(t)
        if not re.search(r"[A-Za-zÀ-ÿ]", name) or len(name) > 50:
            name = strip_dab(t)
        mid = "m-" + slug(name)
        if mid in used_ids:
            mid = "m-" + slug(t)
        if mid in used_ids:
            mid = f"{mid}-{(bio['birth'] or '')[:4]}"
        used_ids.add(mid)
        by_title[t] = mid
        birth = claim_time(ent, "P569") if ent else None
        if not birth or birth == "unknown":
            birth = bio["birth"]
        nat = None
        if flags.get(t):
            for f, _ in flags[t].most_common():
                nat = flag_code(f)
                if nat:
                    break
        if not nat and ent:
            for q in claim_ids(ent, "P1532"):
                c = WIKIDATA.get(q) or {}
                nat = country_code(c.get("sitelinks", {}).get("enwiki", {}).get("title")) or \
                      country_code(c.get("labels", {}).get("en", {}).get("value"))
                if nat:
                    break
        if not nat:
            for st in bio["seniorTeams"]:
                nat = country_code(st)
                if nat:
                    break
        if not nat and ent:
            for q in claim_ids(ent, "P27"):
                c = WIKIDATA.get(q) or {}
                nat = country_code(c.get("sitelinks", {}).get("enwiki", {}).get("title")) or \
                      country_code(c.get("labels", {}).get("en", {}).get("value"))
                if nat:
                    break
        nat_missing += nat is None
        birth_missing += birth is None
        spells = [{k: v for k, v in sp.items() if not k.startswith("_")} for sp in m["spells"]]
        out_managers.append({
            "id": mid, "name": name, "wikiTitle": t, "wikidata": m["page"]["wikidata"], "birthDate": birth,
            "nationality": nat, "spells": spells, "playing": bio["playing"],
            "jobAug2026": job_on(m["spells"], AUG), "jobDec2026": job_on(m["spells"], TODAY),
        })
        m["out"] = out_managers[-1]

    # people in charge of our clubs without a usable Wikipedia biography
    no_article = []
    for cid, rec in current.items():
        if rec["canon"] in by_title or not rec["name"]:
            continue
        mid = "m-" + slug(rec["name"])
        if mid not in used_ids:
            used_ids.add(mid)
            out_managers.append({"id": mid, "name": rec["name"], "wikiTitle": None, "wikidata": None,
                                 "birthDate": None, "nationality": flag_code(rec.get("flag")), "spells": [],
                                 "playing": None, "jobAug2026": None, "jobDec2026": cid})
        rec["mid"] = mid
        no_article.append((cid, rec["name"]))

    # clubs: who was in charge in August and now
    out_clubs = {}
    for c in clubs:
        cid = c["id"]
        rec = current[cid]
        dec = by_title.get(rec["canon"]) if rec["canon"] else rec.get("mid")
        aug = aug_manager(cid, club_titles.get(cid), changes, by_title, out_managers, dec)
        out_clubs[cid] = {"managerAug2026": aug, "managerDec2026": dec}
    # our clubs' tables and FotMob outrank an infobox: someone else in charge there means he was not
    mid_index = {m["id"]: m for m in out_managers}
    for t, m in managers.items():
        o = m.get("out")
        if not o:
            continue
        for key, ckey, day in (("jobAug2026", "managerAug2026", AUG), ("jobDec2026", "managerDec2026", TODAY)):
            cid = o[key]
            if cid in out_clubs and out_clubs[cid][ckey] not in (None, o["id"]):
                o[key] = job_on([sp for sp in m["spells"] if sp["clubId"] != cid], day)
    # a current manager's job is his club even if his infobox lags behind
    for cid, v in out_clubs.items():
        if v["managerDec2026"]:
            mid_index[v["managerDec2026"]]["jobDec2026"] = cid
        if v["managerAug2026"]:
            mid_index[v["managerAug2026"]]["jobAug2026"] = cid

    out_changes = []
    for r in changes:
        o, i = r["outgoing"], r["incoming"]
        out_changes.append({
            "league": r["league"], "season": season_key(r["year"]), "club": r["club"]["text"],
            "clubId": title_to_id.get(r["clubCanon"]),
            "outgoing": o["name"] if o else None, "outgoingId": by_title.get(o.get("canon")) if o else None,
            "manner": r["manner"], "vacated": r["vacated"], "position": r["position"],
            "incoming": i["name"] if i else None, "incomingId": by_title.get(i.get("canon")) if i else None,
            "appointed": r["appointed"], "caretaker": bool(i and i["caretaker"]),
            "outgoingCaretaker": bool(o and is_caretaker_appearance(r, "outgoing")),
        })

    result = {"generatedAt": date.today().isoformat(), "managers": out_managers, "clubs": out_clubs,
              "changes": out_changes}
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print_report(result, skipped, elo_map, elo_notes, nat_missing, birth_missing, no_article, current, managers)


YOUTH_CLUB = re.compile(r"( II$| B$| C$|\bU-?\d\d\b|under-\d+|youth|academy|reserves|castilla|primavera|juvenil|"
                        r"atlètic|women|femen|frauen)", re.I)


def job_on(spells: list[dict], day: str):
    hits = []
    for sp in spells:
        a, b = spell_bounds(sp)
        if a and a <= day and (b is None or b >= day):
            hits.append(sp)
    if not hits:
        return None
    hits.sort(key=lambda sp: (sp["nationalTeam"], sp["caretaker"], -(int(spell_bounds(sp)[0][:4]))))
    sp = hits[0]
    if sp["nationalTeam"]:
        code = country_code(sp["club"])
        u = re.search(r"under-?(\d+)|U-?(\d+)", sp["club"] + " " + sp.get("_shown", ""), re.I)
        tag = f"nt:{code or strip_dab(sp['club'])}"
        return tag + (f"-U{u.group(1) or u.group(2)}" if u else "")
    return sp["clubId"] or sp["club"]


def aug_manager(cid, club_link, changes, by_title, out_managers, dec):
    # A club without a matched article has no rows (an unlinked row must not match every such club).
    rows = [r for r in changes if r["year"] == LAST_SEASON and club_link and canon_club(r["club"]["link"]) == club_link]
    after = [r for r in rows if (r["vacated"] and r["vacated"] > AUG) or
             (not r["vacated"] and r["appointed"] and r["appointed"] > AUG and r["position"] and
              "pre" not in r["position"].lower())]
    if after:
        r = min(after, key=lambda r: r["vacated"] or r["appointed"])
        if r["outgoing"]:
            return by_title.get(r["outgoing"].get("canon"))
        return None
    before = [r for r in rows if r["incoming"] and max(r["appointed"] or "", r["vacated"] or "") <= AUG]
    if before:  # nobody left after 7 August: the last man appointed before it
        r = max(before, key=lambda r: max(r["appointed"] or "", r["vacated"] or ""))
        mid = by_title.get(r["incoming"].get("canon"))
        if mid:
            return mid
    if any(m["id"] == dec and m["jobAug2026"] == cid for m in out_managers):
        return dec
    covering = [m for m in out_managers if m["jobAug2026"] == cid]
    if len(covering) == 1:
        return covering[0]["id"]
    return dec


def print_report(result, skipped, elo_map, elo_notes, nat_missing, birth_missing, no_article, current, managers):
    ms = result["managers"]
    spells = [sp for m in ms for sp in m["spells"]]
    print(f"managers: {len(ms)}  (skipped: {dict(skipped)})")
    print(f"spells: {len(spells)}  club spells: {sum(not s['nationalTeam'] for s in spells)}")
    print(f"nationality missing: {nat_missing}  birth date missing: {birth_missing}")
    per = Counter((c["league"], c["season"]) for c in result["changes"])
    for lg in LEAGUE_TITLES:
        print(f"  {lg}: " + " ".join(f"{per[(lg, season_key(y))]}" for y in range(FIRST_SEASON, LAST_SEASON + 1)))
    if not elo_map:
        print("ClubElo: no snapshots on disk; Elo fields are null (run fetch when api.clubelo.com answers)")
    eu = [t for t, v in elo_map.items() if t not in elo_notes["outside"]]
    hit = [t for t in eu if elo_map.get(t)]
    if elo_map:
        print(f"ClubElo: {len(hit)}/{len(eu)} European clubs matched; {len(elo_notes['outside'])} clubs outside ClubElo's countries")
        print("  unmatched:", "; ".join(sorted(elo_notes["unmatched"])[:80]))
    cl = result["clubs"]
    print(f"clubs filled: Aug {sum(1 for v in cl.values() if v['managerAug2026'])}/{len(cl)}, "
          f"Dec {sum(1 for v in cl.values() if v['managerDec2026'])}/{len(cl)}")
    print("  missing Aug:", [k for k, v in cl.items() if not v["managerAug2026"]])
    print("  missing Dec:", [k for k, v in cl.items() if not v["managerDec2026"]])
    print("  current managers without a Wikipedia biography:", no_article)
    vague = [m["out"]["name"] for m in managers.values() if "out" in m for sp in m["spells"]
             if sp["from"] in ("2025", "2026") and (sp["to"] is None or sp["to"][:4] == "2026")]
    print(f"spells starting 2025/2026 known only by year (job dates approximate): {len(vague)}")
    for day, key, years_back in ((AUG, "jobAug2026", "2020-08-07"), (TODAY, "jobDec2026", "2020-12-11")):
        print(f"out of work on {day}, managed a top-five-league club since {years_back}:")
        rows = []
        for t, m in managers.items():
            if "out" not in m or m["out"][key] is not None:
                continue
            past = []
            for sp in m["spells"]:
                a, b = spell_bounds(sp)
                if sp["_top5"] and not sp["caretaker"] and b and years_back <= b <= day:
                    past.append((b, sp))
            if past:
                b, sp = max(past, key=lambda x: x[0])
                last = max((x for x in m["spells"] if spell_bounds(x)[1] and spell_bounds(x)[1] <= day),
                           key=lambda x: spell_bounds(x)[1])
                rows.append((m["out"]["name"], last["club"], last["to"], sp["club"], sp["to"]))
        for r in sorted(rows, key=lambda r: r[2] or "", reverse=True):
            print(f"  {r[0]} | last job {r[1]} until {r[2]}" + ("" if r[1] == r[3] else f" | top-five: {r[3]} until {r[4]}"))

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch":
        fetch()
    elif cmd == "build":
        build()
    elif cmd == "elo":
        build_elo_snapshots()
    elif cmd == "weekly":
        # What the world build and international.py need from this module, for the weekly refresh
        # (which doesn't keep raw files): today's ClubElo ratings and the FIFA country codes.
        fetch_clubelo_home()
        fetch_fifa_list()
    else:
        print(__doc__)
