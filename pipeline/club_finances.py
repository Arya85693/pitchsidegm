"""Real club accounts for the game: revenue without player sales, its split, staff costs.

Research files (one per group of leagues, gathered from club accounts, league reports, the DNCG,
LaLiga, UEFA's club finance report, Deloitte and the press; every figure carries its source URLs)
are merged here into pipeline/data/club_finances.json, which build_world.py reads.

Rules:
- Revenue is operating revenue without player sales. A figure that includes transfer income is
  only used once the transfer part is taken off; otherwise the club has wages only.
- Accounts from a season the club spent in another division (a promoted or relegated club) are
  set aside: they say little about the club where it plays now. Divisions come from the saved
  FotMob season tables (2024/25 and 2025/26); older accounts are taken as they are.
- Owner money booked as income (Lugano, Servette, FC Zürich) is left out: the game's owners put
  money in on their own (finance.ts ownerInvestment).
- Estimates are used only where a published source gives them: UEFA prize money, a first-team
  wage bill (Serie B, then compared to the players directly, not to all staff), a stated budget.

    python pipeline/club_finances.py merge <folder with real-*.json>
    python pipeline/club_finances.py balance <folder with bs-*.json and owners.json>

`balance` writes pipeline/data/club_balance.json: each club's cash and bank debt from its latest
balance sheet (owner loans are noted but not charged: owners rarely call them in), and who owns it
with how much they can and will put in (wealth 1 to 5, the game's ownerWealth).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from parse import LEAGUE_META, season_team_ids  # noqa: E402

OUT = ROOT / "data" / "club_finances.json"
WORLD = ROOT.parent / "public" / "data" / "world.json"
M = 1_000_000
GBP = 1.17

# Fixes from the research notes. Swiss revenue without the owners' contributions ("other
# operating income"); Falkirk's first Premiership season (2025/26) instead of its Championship one.
NAME_OVERRIDES: dict[str, dict] = {
    "Lugano": {"revenue": 17.5 * M, "commercial": None, "note": "Lugano: CHF 28.7m of owner money left out"},
    "Servette": {"revenue": 15.4 * M, "commercial": None, "note": "Servette: CHF 24.3m of owner money left out"},
    "FC Zürich": {"revenue": 20.5 * M, "commercial": None, "note": "FC Zürich: CHF 12.4m of owner money left out"},
    "Falkirk": {"season": "2025/26", "revenue": round(8.5 * GBP * M), "wages": round(4.3 * GBP * M),
                "matchday": None, "broadcast": None, "commercial": None, "uefa": None, "europe": None,
                "note": "Falkirk: first Premiership season (2025/26) from the club's results statement"},
    "1. FC Nürnberg": {"revenue": 52.9 * M, "note": "Nürnberg: total income less EUR 52.4m of transfers"},
}


def season_years(label: str | None, league: str) -> list[str] | None:
    """The game seasons ("2024/2025") an accounts period covers, or None if it can't be read."""
    if not label:
        return None
    s = str(label)
    m = re.search(r"(20\d\d)\s*/\s*(\d\d)(?!\d)", s) or re.search(r"(20\d\d)\s*/\s*20(\d\d)", s)
    if m:
        y = int(m.group(1))
        return [f"{y}/{y + 1}"]
    m = re.search(r"(?:FY|GJ|calendar|^)\s*(20\d\d)", s) or re.search(r"(20\d\d)", s)
    if m:
        y = int(m.group(1))
        if league == "nor1":  # a calendar-year league files 2025 as 2025/2026
            return [f"{y}/{y + 1}"]
        return [f"{y - 1}/{y}", f"{y}/{y + 1}"]
    return None


def division_ok(club_id: str, league: str, seasons: list[str] | None) -> bool | None:
    """Was the club in its current league in every season its accounts cover? None if unknown."""
    if not seasons:
        return None
    lid = next((k for k, v in LEAGUE_META.items() if v["id"] == league), None)
    if lid is None:
        return None
    tid = int(club_id[1:])
    known = []
    for s in seasons:
        teams = season_team_ids(lid, s)
        if teams:
            known.append(tid in teams)
    return all(known) if known else None


def num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and v > 0 else None


def normal(name: str) -> str:
    import unicodedata
    n = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", n)


def merge(folder: Path) -> None:
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    current = {c["id"]: c["leagueId"] for c in world["clubs"]}
    by_name = {normal(c["name"]): c["id"] for c in world["clubs"]}
    recs: dict[str, dict] = {}
    # The gap-filling pass (real-zgaps.json) comes last: it fills what the first pass left empty.
    for f in sorted(folder.glob("real-*.json")):
        for r in json.loads(f.read_text(encoding="utf-8")):
            cid = r.get("id") if str(r.get("id", "")).startswith("c") and r.get("id") in current else by_name.get(normal(r["name"]))
            if not cid:
                print(f"  no club for {r['name']} ({f.name})")
                continue
            league = current[cid]
            est = r.get("estimate") if isinstance(r.get("estimate"), dict) else {}
            revenue = num(r.get("revenue"))
            if not revenue and num(r.get("revenueInclTransfers")) and num(r.get("transferIncome")):
                revenue = num(r["revenueInclTransfers"]) - num(r["transferIncome"])
            rec = {
                "id": cid, "name": r["name"], "league": league, "season": r.get("season"),
                "revenue": revenue, "matchday": num(r.get("matchday")),
                "broadcast": num(r.get("broadcast")), "commercial": num(r.get("commercial")),
                "uefa": num(r.get("uefa")) or num(est.get("uefa")), "parachute": num(r.get("parachute")) or num(est.get("parachute")),
                "europe": r.get("europe") if r.get("europe") in ("ucl", "uel", "uecl") else None,
                "wages": num(r.get("wages")), "playerWages": None,
                "squadCostLimit": num(r.get("squadCostLimit")),
                "sources": (r.get("sources") or [])[:3],
            }
            if not rec["revenue"] and num(est.get("revenue")):
                rec["revenue"] = num(est["revenue"])
                rec["estimated"] = True
            if not rec["wages"] and num(est.get("wages")):
                basis = str(est.get("basis", "")).lower()
                key = "playerWages" if "first-team" in basis or "first team" in basis else "wages"
                rec[key] = num(est["wages"])
                rec["estimated"] = True
            old = recs.get(cid)
            if old:
                # A second source: it fills what is missing. Revenue and its split go together, so
                # a new revenue figure brings its own split and season.
                if rec["revenue"] and not old["revenue"]:
                    for k in ("season", "revenue", "matchday", "broadcast", "commercial", "uefa", "europe", "sources"):
                        old[k] = rec[k]
                if (rec["wages"] or rec["playerWages"]) and not (old["wages"] or old["playerWages"]):
                    old["wages"], old["playerWages"] = rec["wages"], rec["playerWages"]
                    if not old["revenue"]:
                        old["season"] = rec["season"]
                rec = old
            recs[cid] = rec
    out, report = [], []
    for cid, rec in recs.items():
        league = rec["league"]
        fix = NAME_OVERRIDES.get(rec["name"])
        if fix:
            rec.update({k: v for k, v in fix.items() if k != "note"})
            rec["note"] = fix["note"]
        years = season_years(rec["season"], league)
        ok = division_ok(cid, league, years)
        if ok is False:
            rec["setAside"] = "accounts from a season in another division"
        elif not years and rec.get("estimated") and rec.get("revenue"):
            rec["setAside"] = "an estimate with no season"
        out.append(rec)
        report.append((league, rec))
    OUT.write_text(json.dumps({
        "about": "Real club accounts, euros a year: revenue without player sales, its split (broadcast "
                 "includes UEFA prize money), all staff costs. Merged by pipeline/club_finances.py; "
                 "each club lists its sources.",
        "clubs": out,
    }, ensure_ascii=False, indent=1), encoding="utf-8")

    used = [r for _, r in report if not r.get("setAside")]
    print(f"{len(out)} clubs: revenue {sum(1 for r in used if r['revenue'])}, wages "
          f"{sum(1 for r in used if r['wages'] or r['playerWages'])}, set aside {len(out) - len(used)}")
    by: dict[str, list] = {}
    for lg, r in report:
        by.setdefault(lg, []).append(r)
    for lg in sorted(by):
        rs = by[lg]
        ok = [r for r in rs if not r.get("setAside")]
        print(f"  {lg}: {len(rs)} clubs, revenue {sum(1 for r in ok if r['revenue'])}, split "
              f"{sum(1 for r in ok if r['matchday'] and r['broadcast'] and r['commercial'])}, wages "
              f"{sum(1 for r in ok if r['wages'] or r['playerWages'])}; set aside: "
              + (", ".join(r["name"] for r in rs if r.get("setAside")) or "none"))


BALANCE_OUT = ROOT / "data" / "club_balance.json"
# Euros per unit, 2025 averages (the accounts' year ends).
TO_EUR = {"EUR": 1.0, "GBP": GBP, "CHF": 1.06, "DKK": 0.134, "NOK": 0.085, "SEK": 0.087, "CZK": 0.040, "TRY": 0.024}
# Balance sheets that cover more than the football club are left out.
BALANCE_SET_ASIDE = {"FC København": "Parken group figures, with its property business and the Lalandia resorts"}
OWNER_TYPES = {"state", "billionaire", "corporate", "multi-club", "investment-fund", "members", "local-owner", "public-listed"}


def money(v, rate: float) -> int | None:
    return int(round(v * rate)) if isinstance(v, (int, float)) and v >= 0 else None


def balance(folder: Path) -> None:
    world = json.loads(WORLD.read_text(encoding="utf-8"))
    current = {c["id"]: c for c in world["clubs"]}
    out: dict[str, dict] = {}
    for f in sorted(folder.glob("bs-*.json")):
        for r in json.loads(f.read_text(encoding="utf-8")):
            cid = r.get("id")
            if cid not in current:
                print(f"  no club for {r.get('name')} ({f.name})")
                continue
            cur = str(r.get("currency") or "EUR").upper()
            rate = TO_EUR.get(cur)
            if rate is None:
                print(f"  {r['name']}: unknown currency {cur}, left out")
                continue
            rec = {"id": cid, "name": current[cid]["name"], "season": r.get("season"),
                   "cash": money(r.get("cash"), rate), "borrowings": money(r.get("borrowings"), rate),
                   "ownerLoans": money(r.get("ownerLoans"), rate), "sources": (r.get("sources") or [])[:3]}
            if rec["cash"] is None and rec["borrowings"] is None:
                continue
            if rec["name"] in BALANCE_SET_ASIDE:
                print(f"  {rec['name']}: set aside ({BALANCE_SET_ASIDE[rec['name']]})")
                continue
            out[cid] = rec
    owners = folder / "owners.json"
    if owners.exists():
        for r in json.loads(owners.read_text(encoding="utf-8")):
            cid = r.get("id")
            if cid not in current:
                continue
            w = r.get("wealth")
            rec = out.setdefault(cid, {"id": cid, "name": current[cid]["name"]})
            rec["owner"] = r.get("owner")
            rec["ownerType"] = r.get("type") if r.get("type") in OWNER_TYPES else None
            # A troubled owner (unpaid wages, takeover chaos) can't put money in, whatever his wealth.
            rec["wealth"] = 1 if r.get("troubled") else (int(w) if isinstance(w, (int, float)) and 1 <= w <= 5 else 2)
            rec["troubled"] = bool(r.get("troubled"))
            rec.setdefault("sources", [])
            rec["sources"] = (rec["sources"] + (r.get("sources") or [])[:2])[:5]
    BALANCE_OUT.write_text(json.dumps({
        "about": "Each club's cash and bank debt (loans and bonds, not owner loans) from its latest balance "
                 "sheet, euros, and its owners: type and wealth 1 (none) to 5 (state-backed). Built by "
                 "pipeline/club_finances.py balance; each club lists its sources.",
        "clubs": sorted(out.values(), key=lambda r: r["id"]),
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    rs = list(out.values())
    print(f"{len(rs)} clubs: cash {sum(1 for r in rs if r.get('cash') is not None)}, bank debt "
          f"{sum(1 for r in rs if r.get('borrowings'))}, owners {sum(1 for r in rs if 'wealth' in r)}")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "merge":
        merge(Path(sys.argv[2]))
    elif len(sys.argv) >= 3 and sys.argv[1] == "balance":
        balance(Path(sys.argv[2]))
    else:
        print(__doc__)
