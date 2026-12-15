"""The 3D match demos: each fixture's team identities, starting XIs and player tendencies from the
pipeline's saved FotMob stat lists (local files only), put into demo/page.html with demo/sim.js.
Also writes demo/player-tendencies.json: the same tendencies for every player the stat lists cover.

  python demo/build.py
"""
import json, shutil, subprocess, sys
from datetime import date
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent
REPO = HERE.parent
STATS = REPO / "pipeline/data/raw/stats"
SEASONS = ["2026-2027", "2025-2026"]
MIN_MINS = 270
LEAGUE_IDS = {"eng1": 47, "esp1": 87, "ger1": 54, "ita1": 55, "fra1": 53, "eng2": 48, "esp2": 140, "ger2": 146,
              "ita2": 86, "fra2": 110, "ned1": 57, "por1": 61, "tur1": 71, "bel1": 40, "sco1": 64, "aut1": 38,
              "sui1": 69, "gre1": 135, "nor1": 59, "cze1": 122, "den1": 46}
LEAGUE_NAMES = {"eng1": "Premier League", "esp1": "La Liga", "ger1": "Bundesliga", "ita1": "Serie A", "fra1": "Ligue 1"}
# Home fixture first, then the away side; the file name of the page.
MATCHES = [("c10260", "c8456", "united-vs-city"), ("c8633", "c8634", "real-madrid-vs-barcelona")]
# Shirts where the club's first colour isn't the shirt: Real Madrid play in white.
SHIRTS = {"c8633": ("#FFFFFF", "#FFFFFF")}

def lists(league, season):
    out = {}
    for f in (STATS / str(league) / season).glob("*.json"):
        if f.name == "topstats.json": continue
        t = json.loads(f.read_text(encoding="utf-8"))["TopLists"][0]
        key = "TeamId" if f.stem.endswith("_team") else "ParticiantId"
        out[f.stem] = {r[key]: r for r in t["StatList"]}
    return out

L = {}
for lid in set(LEAGUE_IDS.values()):
    for s in SEASONS:
        if (STATS / str(lid) / s).is_dir(): L[(lid, s)] = lists(lid, s)

world = json.loads((REPO / "public/data/world.json").read_text(encoding="utf-8"))
players = world["players"] if isinstance(world["players"], list) else list(world["players"].values())
clubs = {c["id"]: c for c in world["clubs"]}
mdata = json.loads((REPO / "public/data/managers.json").read_text(encoding="utf-8"))
mgr_by_name = {m["name"]: m for m in mdata["managers"]}
club_styles = mdata.get("clubStyles", {})
calib_path = HERE / "calibration.json"
CALIB = json.loads(calib_path.read_text(encoding="utf-8")) if calib_path.exists() else {}
# The website engine's own numbers (demo/engine-numbers.ts): home advantage, morale, tiredness, cards,
# saves, injuries and substitutions work the same way in the demo.
ENGINE = json.loads(subprocess.run([shutil.which("npx"), "tsx", str(HERE / "engine-numbers.ts")], cwd=REPO,
                                   capture_output=True, text=True, encoding="utf-8", check=True).stdout)
TODAY = date.fromisoformat(world["version"])

def group(pos):
    p = pos[0] if pos else "CM"
    if p == "GK": return "GK"
    if p == "CB": return "CB"
    if p in ("LB", "RB", "LWB", "RWB"): return "FB"
    if p in ("DM", "CM"): return "CM"
    if p in ("AM",): return "AM"
    if p in ("LW", "RW", "LM", "RM"): return "W"
    return "ST"

# Per-90 tendencies: (name, stat file, how to read it). Stat values in the lists are per 90.
def per90(r): return r["StatValue"]
def sub(r): return r.get("SubStatValue") or 0
TEND = {
    "shoot":     ("total_scoring_att", per90),
    "dribble":   ("won_contest", lambda r: r["StatValue"] / max(sub(r), 20) * 100),  # attempts per 90
    "dribbleWin":("won_contest", sub),
    "create":    ("total_att_assist", sub),           # chances created per 90
    "longBall":  ("accurate_long_balls", per90),
    "lineBreak": ("lbp_total", per90),
    "passVolume":("accurate_pass", per90),
    "passSafe":  ("accurate_pass", sub),               # pass success %
    "tackle":    ("total_tackle", per90),
    "intercept": ("interception", per90),
    "press":     ("poss_won_att_3rd", per90),
    "recover":   ("ball_recovery", per90),
    "foul":      ("fouls", per90),
    "sprint":    ("phys_sprints_per_90", per90),
    "xg":        ("expected_goals_per_90", per90),
}
fid = lambda p: int(p["id"][1:])
pos_of = {fid(p): p.get("positions") or [] for p in players}

def raw_tend(key, pid):
    """Per-90 values; None where the player isn't in that stat list (lists leave out some players)."""
    l = L[key]; mins = (l.get("mins_played", {}).get(pid) or {}).get("StatValue", 0)
    vals = {}
    for k, (f, read) in TEND.items():
        r = l.get(f, {}).get(pid)
        vals[k] = read(r) if r else None
    # Range: how far out he shoots from. Little xG per shot = shots from distance (Valverde ~.05,
    # a poacher ~.2). Only for men who shoot enough to tell.
    sh, xg = vals["shoot"], vals["xg"]
    vals["range"] = (0.25 - xg / sh) if sh and sh >= 0.5 and xg is not None else None
    return mins, vals

# Where each player has league minutes, by season.
seen = {}
for (lid, s), l in L.items():
    for pid, r in l.get("mins_played", {}).items():
        if r["StatValue"] >= MIN_MINS: seen.setdefault(pid, []).append((lid, s))

def season_for(pid, prefer=None):
    """This season if he's in most lists, else last season; a value missing there is filled from the
    other season. His current league first."""
    picks = []
    for key in seen.get(pid, []):
        mins, vals = raw_tend(key, pid)
        picks.append((key, mins, vals))
    if not picks: return None, 0, None
    key, mins, vals = max(picks, key=lambda x: (sum(v is not None for v in x[2].values()) >= 12, x[0][0] == prefer, x[0][1]))
    for _, _, other in picks:
        for k, v in other.items():
            if vals[k] is None and v is not None: vals[k] = v
    return key, mins, vals

# Peer pools per league, season and position group, for percentiles.
pools = {}
for (lid, s), l in L.items():
    for pid, r in l.get("mins_played", {}).items():
        if r["StatValue"] < MIN_MINS or pid not in pos_of: continue
        _, vals = raw_tend((lid, s), pid)
        vals = {k: (v if v is not None else (None if k == "range" else 0.0)) for k, v in vals.items()}
        pools.setdefault((lid, s, group(pos_of[pid])), []).append(vals)

def pct(key, g, k, v):
    pool = [x[k] for x in pools.get((*key, g), []) if x.get(k) is not None]
    return round(sum(1 for x in pool if x < v) / len(pool), 2) if pool else 0.5

def tendencies(p):
    pid = fid(p); g = group(p.get("positions")); club = clubs.get(p.get("clubId")) or {}
    key, mins, vals = season_for(pid, LEAGUE_IDS.get(club.get("leagueId")))
    if not vals: return None
    return {"season": key[1], "league": key[0], "minutes": mins, "group": g,
            "raw": {k: round(v, 2) for k, v in vals.items() if v is not None},
            "tend": {k: (pct(key, g, k, v) if v is not None else 0.5) for k, v in vals.items()},
            "missing": [k for k, v in vals.items() if v is None]}

FORMS = {
    "4-3-3":   [("GK", ["GK"]), ("RB", ["RB", "RWB"]), ("RCB", ["CB"]), ("LCB", ["CB"]), ("LB", ["LB", "LWB"]),
                ("DM", ["DM", "CM"]), ("RCM", ["CM", "AM", "DM"]), ("LCM", ["CM", "AM", "DM"]),
                ("RW", ["RW", "RM"]), ("ST", ["ST"]), ("LW", ["LW", "LM"])],
    "4-2-3-1": [("GK", ["GK"]), ("RB", ["RB", "RWB"]), ("RCB", ["CB"]), ("LCB", ["CB"]), ("LB", ["LB", "LWB"]),
                ("RDM", ["DM", "CM"]), ("LDM", ["DM", "CM"]), ("RW", ["RW", "RM"]), ("AM", ["AM"]),
                ("LW", ["LW", "LM"]), ("ST", ["ST"])],
}
ORDER = ["GK", "ST", "AM", "DM", "RCB", "LCB", "RB", "LB", "RW", "LW", "RDM", "LDM", "RCM", "LCM"]

# The game's own rating in a position (src/engine/ratings.ts): weighted attributes, 8% off in an
# unlisted position of the same group, 25% off in another group.
PW = json.loads((REPO / "src/engine/position-weights.json").read_text(encoding="utf-8"))
SLOT_POS = {"GK": "GK", "RB": "RB", "LB": "LB", "RCB": "CB", "LCB": "CB", "DM": "DM", "RDM": "DM", "LDM": "DM",
            "RCM": "CM", "LCM": "CM", "AM": "AM", "RW": "RW", "LW": "LW", "ST": "ST"}
def grp(pos):
    if pos == "GK": return "GK"
    if pos in ("RB", "CB", "LB", "RWB", "LWB"): return "DEF"
    if pos in ("DM", "CM", "AM", "RM", "LM"): return "MID"
    return "ATT"
def rating(p, pos):
    w = PW[pos]; a = p["attrs"]
    base = round(sum(wt * a[k] for k, wt in w.items()) / sum(w.values()))
    ps = p.get("positions") or []
    if pos in ps: return base
    if (ps[:1] == ["GK"]) != (pos == "GK"): return round(base * 0.35)
    return round(base * (0.92 if any(grp(x) == grp(pos) for x in ps) else 0.75))

def assign(cost):
    """Rows to distinct columns at the least total cost (rows <= columns): the Hungarian method."""
    n, m, INF = len(cost), len(cost[0]), float("inf")
    u, v, p, way = [0] * (n + 1), [0] * (m + 1), [0] * (m + 1), [0] * (m + 1)
    for i in range(1, n + 1):
        p[0] = i; j0 = 0; minv = [INF] * (m + 1); used = [False] * (m + 1)
        while True:
            used[j0] = True; i0 = p[j0]; delta = INF; j1 = 0
            for j in range(1, m + 1):
                if not used[j]:
                    cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]: minv[j] = cur; way[j] = j0
                    if minv[j] < delta: delta = minv[j]; j1 = j
            for j in range(m + 1):
                if used[j]: u[p[j]] += delta; v[j] -= delta
                else: minv[j] -= delta
            j0 = j1
            if p[j0] == 0: break
        while j0:
            j1 = way[j0]; p[j0] = p[j1]; j0 = j1
    out = [0] * n
    for j in range(1, m + 1):
        if p[j]: out[p[j] - 1] = j - 1
    return out

def xi(cid, form, name):
    # The best XI the game would pick: every fit player against every slot, best rating first (as the
    # engine re-seats a side after a change of formation).
    squad = [p for p in players if p.get("clubId") == cid and not p.get("injury")]
    pairs = sorted(((rating(p, SLOT_POS[slot]), i, slot, p) for i, p in enumerate(squad) for slot, _ in FORMS[form]),
                   key=lambda x: (-x[0], x[1]))
    picked, used = {}, set()
    for r, i, slot, p in pairs:
        if slot in picked or i in used: continue
        picked[slot] = p; used.add(i)
    # Then the best XI as a whole, exactly: the assignment of players to slots with the highest total
    # (Hungarian method). A player's first-listed position counts a point extra (Mbappé leads the line).
    val = lambda p, slot: rating(p, SLOT_POS[slot]) + (1 if (p.get("positions") or [None])[0] == SLOT_POS[slot] else 0)
    slots_ = [sl for sl, _ in FORMS[form]]
    best = assign([[-val(p, sl) for p in squad] for sl in slots_])
    picked = {sl: squad[j] for sl, j in zip(slots_, best)}
    xi_ = [entry(picked[slot], slot, name) for slot, _ in FORMS[form]]
    return xi_, bench(squad, {p["id"] for p in picked.values()}, name)

def age_on(p):
    b = date.fromisoformat(p["birthDate"]) if p.get("birthDate") else None
    return (TODAY - b).days / 365.25 if b else 27

def risk(p):
    """Injury risk as the website works it out (src/engine/injuries.ts injuryRisk): how injury-prone he
    is, his recent injuries and his age."""
    m = p.get("medical") or {}; t = ENGINE["injury"]; f = m.get("fragility", 1)
    recent = 1 + t["recentWeight"] * min(t["recentCap"], (m.get("recent") or 0) / 100)
    return {"contact": round(f ** 0.5, 3), "muscle": round(f * recent * (1 + t["agePerYear"] * max(0, age_on(p) - 29)), 3),
            "layoff": round(1 + t["ageLayoffPerYear"] * max(0, age_on(p) - 28), 3)}

def entry(p, slot, name):
    t = tendencies(p) or {}
    nm = p["name"].split()
    if len(nm) > 1 and nm[-1] in ("Júnior", "Junior", "Jr.", "Filho", "Neto"): nm = nm[:1]
    pos = p.get("positions") or ["CM"]
    return {"slot": slot, "id": p["id"], "rating": rating(p, SLOT_POS[slot] if slot else pos[0]), "name": p["name"], "short": (nm[-2] + " " + nm[-1] if len(nm) > 2 and nm[-2] in ("de", "van", "da", "dos", "di", "le", "ten") else nm[-1]) if len(nm) > 1 else nm[0],
            "num": p.get("shirtNumber"), "group": t.get("group", group(pos)), "season": t.get("season"),
            "minutes": t.get("minutes", 0), "raw": t.get("raw"), "tend": t.get("tend"), "missing": t.get("missing", []),
            "attrs": p.get("attrs"), "positions": pos, "cond": p.get("condition", 100), "risk": risk(p),
            "calib": CALIB.get(name, {}).get(p["id"])}

def bench(squad, used, name):
    """Nine on the bench as the website picks them (src/engine/match/lineup.ts): a spare keeper, then the
    best of the rest in their own positions."""
    rest = sorted((p for p in squad if p["id"] not in used), key=lambda p: -rating(p, (p.get("positions") or ["CM"])[0]))
    keeper = next((p for p in rest if (p.get("positions") or [""])[0] == "GK"), None)
    out = [keeper] if keeper else []
    for p in rest:
        if len(out) >= 9: break
        if p is keeper or (p.get("positions") or [""])[0] == "GK": continue
        out.append(p)
    rows = [entry(p, None, name) for p in out]
    for r, p in zip(rows, out): r["ratings"] = {pos: rating(p, pos) for pos in set(SLOT_POS.values())}
    return rows

# Team identity: totals summed from the player lists, per match, ranked against the league.
def team_stats(key):
    l = L[key]; teams = {}
    for pid, r in l.get("mins_played", {}).items():
        t = teams.setdefault(r["TeamId"], {"mins": 0, "name": r["TeamName"], "passes": 0, "long": 0, "lbp": 0, "drib": 0,
                                           "shots": 0, "chances": 0, "high": 0, "mid": 0, "tackles": 0, "inter": 0, "fouls": 0, "xg": 0, "att": 0})
        t["mins"] = max(t["mins"], r["StatValue"])
        m = r["StatValue"] / 90
        g = lambda f, read=per90: read(l[f][pid]) * m if pid in l.get(f, {}) else 0
        t["passes"] += g("accurate_pass"); t["long"] += g("accurate_long_balls"); t["lbp"] += g("lbp_total")
        t["drib"] += g("won_contest"); t["shots"] += g("total_scoring_att"); t["chances"] += g("total_att_assist", sub)
        t["high"] += g("poss_won_att_3rd"); t["mid"] += g("poss_won_att_3rd", sub)
        t["tackles"] += g("total_tackle"); t["inter"] += g("interception"); t["fouls"] += g("fouls"); t["xg"] += g("expected_goals_per_90")
        t["att"] += g("accurate_pass", lambda r: r["StatValue"] / (sub(r) / 100) if sub(r) else 0)
    for f, k in (("yellow_card", "yellows"), ("red_card", "reds")):
        for r in l.get(f, {}).values():
            if r["TeamId"] in teams: teams[r["TeamId"]][k] = teams[r["TeamId"]].get(k, 0) + r["StatValue"]
    poss = {r["TeamId"]: r["StatValue"] for r in l["possession_percentage_team"].values()}
    xgc = {r["TeamId"]: r["StatValue"] / max(r.get("MatchesPlayed") or 1, 1) for r in l.get("expected_goals_conceded_team", {}).values()}
    played = {r["TeamId"]: r.get("MatchesPlayed") for r in l.get("expected_goals_conceded_team", {}).values()}
    rows = {}
    for tid, t in teams.items():
        if tid not in poss: continue
        games = played.get(tid) or t["mins"] / 90  # the table's matches played; else the busiest player's minutes
        rows[tid] = {"name": t["name"], "possession": poss[tid], "passes": t["passes"] / games, "longShare": t["long"] / max(t["passes"], 1),
                     "lineBreaks": t["lbp"] / games, "dribbles": t["drib"] / games, "shots": t["shots"] / games, "chances": t["chances"] / games,
                     "highRegains": t["high"] / games, "midRegains": t["mid"] / games, "tacklesInts": (t["tackles"] + t["inter"]) / games,
                     "fouls": t["fouls"] / games, "yellows": t.get("yellows", 0) / games, "reds": t.get("reds", 0) / games, "xgFor": t["xg"] / games, "passAttempts": t["att"] / games, "passAcc": t["passes"] / max(t["att"], 1), "xgAgainst": xgc.get(tid, 0)}
    keys = [k for k in next(iter(rows.values())) if k != "name"]
    for tid, r in rows.items():
        r["pct"] = {k: round(sum(1 for o in rows.values() if o[k] < r[k]) / (len(rows) - 1), 2) for k in keys}
    return rows

def ink(hexc):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    return "#0b2545" if 0.299 * r + 0.587 * g + 0.114 * b > 150 else "#ffffff"

def team(cid, name):
    c = clubs[cid]; lid = LEAGUE_IDS[c["leagueId"]]
    m = mgr_by_name.get(c["managerName"])
    style = (m or {}).get("style") or club_styles.get(cid)
    form = (style or {}).get("formation") or c["tactics"]["formation"]
    if form not in FORMS: form = "4-2-3-1"
    shirt, shorts = SHIRTS.get(cid, (c["colors"]["primary"], c["colors"].get("secondary") or "#FFFFFF"))
    ident = team_stats((lid, SEASONS[0]))[int(cid[1:])]
    # Form: the last five real league results. Morale moves with results as on the website
    # (src/engine/season.ts: +3 a win, -3 a defeat, from 65).
    res = sorted((f for f in world["fixtures"] if f.get("result") and f.get("competitionId") == c["leagueId"] and cid in (f["homeId"], f["awayId"])), key=lambda f: f["date"])
    def wdl(f):
        us, them = (f["result"]["homeGoals"], f["result"]["awayGoals"]) if f["homeId"] == cid else (f["result"]["awayGoals"], f["result"]["homeGoals"])
        return "W" if us > them else "D" if us == them else "L"
    last5 = [wdl(f) for f in res[-5:]]
    mo = ENGINE["morale"]
    morale = max(0, min(100, 65 + sum(mo["win"] if r == "W" else mo["loss"] if r == "L" else mo["draw"] for r in last5)))
    # The manager's tactics as the website sets them (src/engine/managers.ts managerTactics).
    tac = dict(c["tactics"])
    if style:
        tac["pressing"] = "high" if style["pressing"] >= .65 else "low" if style["pressing"] <= .3 else "medium"
        tac["tempo"] = "fast" if style["directness"] >= .65 else "slow" if style["possession"] >= .65 and style["directness"] <= .45 else "normal"
    xi_, bench_ = xi(cid, form, name)
    return {"id": cid, "name": c["name"], "short": c["shortName"], "colors": c["colors"],
            "kit": {"shirt": shirt, "shorts": shorts, "number": ink(shirt)},
            "manager": c["managerName"], "managerStyle": style, "formation": form,
            "identity": {k: (round(v, 3) if isinstance(v, float) else v) for k, v in ident.items()}, "xi": xi_, "bench": bench_,
            "form": last5, "morale": morale, "tactics": tac, "fouls": CALIB.get(name, {}).get("_fouls", {}).get(cid, 1),
            "patience": CALIB.get(name, {}).get("_teams", {}).get(cid, 1),
            "cover": CALIB.get(name, {}).get("_cover", {}).get(cid, 1)}

def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;").replace('"', "&quot;")

page = (HERE / "page.html").read_text(encoding="utf-8")
sim = (HERE / "sim.js").read_text(encoding="utf-8")
# Or one fixture from the command line: python demo/build.py <home club id> <away club id> <name>
for home, away, name in ([tuple(sys.argv[1:4])] if len(sys.argv) == 4 else MATCHES):
    lg = clubs[home]["leagueId"]
    data = {"season": "2026/27", "league": LEAGUE_NAMES.get(lg, lg), "match": name, "teams": [team(home, name), team(away, name)], "engine": ENGINE}
    h, a = data["teams"]
    fixture = f"{h['name']} v {a['name']}"
    html = (page.replace("/*SIM*/", sim.replace("/*DATA*/null", json.dumps(data, ensure_ascii=False, separators=(",", ":"))))
            .replace("%%TITLE%%", esc(f"{fixture}: 3D match demo")).replace("%%H1%%", esc(fixture))
            .replace("%%SEARCH%%", esc(f"A 3D match demo for a football manager game: {fixture}, played from this season's {data['league']} data. "
                                       "Each side plays its real style and each starter his real tendencies, with broadcast, tactical, "
                                       "behind-the-goal and top-down cameras and a full-screen view."))
            .replace("%%S0%%", esc(h["short"].upper())).replace("%%S1%%", esc(a["short"].upper()))
            .replace("%%K0%%", h["kit"]["shirt"]).replace("%%K1%%", a["kit"]["shirt"])
            .replace("%%NOTE%%", esc(f"{h['name']} against {a['name']}, with the players the game's data has at each club. Both sides play "
                                     f"from this season's {data['league']} data: each club's style and each starter's tendencies, shown below, "
                                     "and each player is calibrated so his shots, take-ons, passes and tackles come out like his real numbers. "
                                     "A stand-in for the match engine plays it; 90 minutes take about fifteen at normal speed.")))
    (HERE / f"{name}.html").write_text(html, encoding="utf-8")
    print(name, "|", fixture, "|", data["league"])
    for t in data["teams"]:
        print(f"  {t['name']}: {t['manager']}, {t['formation']}, {t['tactics']['pressing']} press, {t['tactics']['tempo']} tempo, form {''.join(t['form'])} (morale {t['morale']}), fouls {t['identity']['fouls']:.1f} yellows {t['identity']['yellows']:.2f} a game")
        print("    bench:", ", ".join(f"{p['positions'][0]} {p['short']}" for p in t["bench"]))
        print("   ", ", ".join(f"{p['slot']} {p['short']}" for p in t["xi"]))

# Every player's tendencies, for the engine to use later: one row per player, the percentiles
# (0-100, against his position group in his league) in the order of "keys".
KEYS = list(TEND) + ["range"]
allp = {}
for p in players:
    t = tendencies(p)
    if t: allp[p["id"]] = [t["season"][:4], t["group"], round(t["minutes"])] + [round(t["tend"][k] * 100) for k in KEYS]
(HERE / "player-tendencies.json").write_text(
    json.dumps({"columns": ["season", "group", "minutes"] + KEYS, "players": allp}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("player tendencies:", len(allp), "of", len(players), "players")
