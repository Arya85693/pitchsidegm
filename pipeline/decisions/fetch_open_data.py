"""
Download the free football event data the decision model learns from, into pipeline/data/raw/
(kept locally, never committed). Every file is stored gzipped as it came.

  StatsBomb open data   events (and 360 player positions where released) for the men's
                        competitions picked below: github.com/statsbomb/open-data
  Wyscout public data   every event of the 2017/18 top-five league seasons, World Cup 2018 and
                        Euro 2016 (Pappalardo et al., Scientific Data 2019), from figshare
  Metrica sample data   three anonymised matches with tracking and events: github.com/metrica-sports/sample-data
  SkillCorner open data 20 A-League 2024/25 matches: tracking (every player ten times a second),
                        labelled on-ball events and phases of play: github.com/SkillCorner/opendata

Run: python -I pipeline/decisions/fetch_open_data.py [statsbomb|wyscout|metrica|skillcorner ...]
Files already on disk are skipped, so it can be stopped and run again.
"""
from __future__ import annotations

import gzip
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
UA = {"User-Agent": "pitchsidegm-data/1.0"}
SB = "https://raw.githubusercontent.com/statsbomb/open-data/master/data"

# Men's competitions from the modern game: five full league seasons (2015/16), and every
# competition with 360 positions, plus two recent tournaments. (competition_id, season_id)
STATSBOMB = [
    (2, 27), (11, 27), (9, 27), (12, 27), (7, 27),          # top five leagues 2015/16
    (43, 106), (55, 43), (55, 282), (9, 281), (7, 108),     # 360: WC 2022, Euro 2020/24, Bundesliga 23/24, Ligue 1 21/22
    (7, 235), (11, 90), (44, 107), (1267, 107),             # 360: Ligue 1 22/23, La Liga 20/21, MLS 2023, AFCON 2023
    (43, 3), (223, 282),                                    # World Cup 2018, Copa América 2024
]


def get(url: str, tries: int = 4) -> bytes | None:
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(2 * (i + 1))
        except Exception:
            time.sleep(2 * (i + 1))
    raise RuntimeError(f"could not fetch {url}")


def save(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_bytes(gzip.compress(data, 6))
    tmp.replace(path)


def statsbomb() -> None:
    root = RAW / "statsbomb"
    jobs: list[tuple[str, Path]] = []
    for comp, season in STATSBOMB:
        mpath = root / "matches" / f"{comp}_{season}.json.gz"
        if not mpath.exists():
            data = get(f"{SB}/matches/{comp}/{season}.json")
            if data is None:
                print(f"no matches for {comp}/{season}")
                continue
            save(mpath, data)
        matches = json.loads(gzip.decompress(mpath.read_bytes()))
        for m in matches:
            mid = m["match_id"]
            jobs.append((f"{SB}/events/{mid}.json", root / "events" / f"{mid}.json.gz"))
            jobs.append((f"{SB}/lineups/{mid}.json", root / "lineups" / f"{mid}.json.gz"))
            if m.get("match_status_360") == "available":
                jobs.append((f"{SB}/three-sixty/{mid}.json", root / "three-sixty" / f"{mid}.json.gz"))
    todo = [(u, p) for u, p in jobs if not p.exists()]
    print(f"statsbomb: {len(jobs)} files, {len(todo)} to fetch")

    def one(job: tuple[str, Path]) -> None:
        url, path = job
        data = get(url)
        if data is not None:
            save(path, data)

    done = 0
    with ThreadPoolExecutor(6) as pool:
        for _ in pool.map(one, todo):
            done += 1
            if done % 200 == 0:
                print(f"  {done}/{len(todo)}", flush=True)
    print("statsbomb: done")


def wyscout() -> None:
    """The figshare collection's files, found through figshare's public API."""
    root = RAW / "wyscout"
    arts = json.loads(get("https://api.figshare.com/v2/collections/4415000/articles?page_size=100") or b"[]")
    for a in arts:
        detail = json.loads(get(f"https://api.figshare.com/v2/articles/{a['id']}") or b"{}")
        for f in detail.get("files", []):
            path = root / (f["name"] + ".gz")
            if path.exists():
                continue
            print(f"wyscout: {f['name']} ({f['size'] / 1e6:.0f} MB)", flush=True)
            data = get(f["download_url"])
            if data is not None:
                save(path, data)
    print("wyscout: done")


def metrica() -> None:
    root = RAW / "metrica"
    base = "https://raw.githubusercontent.com/metrica-sports/sample-data/master/data"
    files = [
        "Sample_Game_1/Sample_Game_1_RawEventsData.csv",
        "Sample_Game_1/Sample_Game_1_RawTrackingData_Home_Team.csv",
        "Sample_Game_1/Sample_Game_1_RawTrackingData_Away_Team.csv",
        "Sample_Game_2/Sample_Game_2_RawEventsData.csv",
        "Sample_Game_2/Sample_Game_2_RawTrackingData_Home_Team.csv",
        "Sample_Game_2/Sample_Game_2_RawTrackingData_Away_Team.csv",
        "Sample_Game_3/Sample_Game_3_events.json",
        "Sample_Game_3/Sample_Game_3_tracking.txt",
    ]
    for f in files:
        path = root / (f.replace("/", "_") + ".gz")
        if not path.exists():
            data = get(f"{base}/{f}")
            if data is None:
                print(f"metrica: missing {f}")
                continue
            save(path, data)
    print("metrica: done")


def skillcorner() -> None:
    """Every match in the repo: match sheet, labelled events, phases of play and tracking (Git LFS, so
    the tracking comes from GitHub's media host)."""
    root = RAW / "skillcorner"
    listing = json.loads(get("https://api.github.com/repos/SkillCorner/opendata/contents/data/matches") or b"[]")
    raw = "https://raw.githubusercontent.com/SkillCorner/opendata/master/data/matches"
    media = "https://media.githubusercontent.com/media/SkillCorner/opendata/master/data/matches"
    for m in listing:
        mid = m["name"]
        for name, base in [(f"{mid}_match.json", raw), (f"{mid}_dynamic_events.csv", raw), (f"{mid}_phases_of_play.csv", raw), (f"{mid}_tracking_extrapolated.jsonl", media)]:
            path = root / (name + ".gz")
            if path.exists():
                continue
            data = get(f"{base}/{mid}/{name}")
            if data is None:
                print(f"skillcorner: missing {name}")
                continue
            save(path, data)
        print(f"skillcorner: {mid}", flush=True)
    print("skillcorner: done")


if __name__ == "__main__":
    which = sys.argv[1:] or ["statsbomb", "wyscout", "metrica", "skillcorner"]
    for w in which:
        {"statsbomb": statsbomb, "wyscout": wyscout, "metrica": metrica, "skillcorner": skillcorner}[w]()
