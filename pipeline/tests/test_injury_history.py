"""Injury records: matching players to them, and turning a record into fragility."""
from __future__ import annotations

import csv
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import injury_history as IH  # noqa: E402

TODAY = date(2026, 12, 1)
START = date(2026, 8, 1)


def write_records(folder: Path, profiles: list[dict], injuries: list[dict]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / "profiles.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["player_id", "player_name", "name_in_home_country", "date_of_birth", "current_club_name"])
        w.writeheader()
        w.writerows(profiles)
    with open(folder / "injuries.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["player_id", "season_name", "injury_reason", "from_date", "end_date", "days_missed", "games_missed"])
        w.writeheader()
        w.writerows(injuries)


def injury(pid: str, reason: str, start: str, days: int) -> dict:
    return {"player_id": pid, "season_name": "", "injury_reason": reason, "from_date": start, "end_date": "",
            "days_missed": days, "games_missed": 0}


def test_reasons_map_to_the_game_types():
    assert IH.injury_type("Hamstring injury") == "hamstring"
    assert IH.injury_type("Cruciate ligament tear") == "acl"
    assert IH.injury_type("Torn muscle fiber in the adductor area") == "groin"
    assert IH.injury_type("Corona virus") == "illness"
    assert IH.injury_type("Broken collarbone") == "fracture"
    assert IH.injury_type("Syndesmotic ligament tear") == "ankle"


def test_players_match_on_birth_date_and_name_with_the_club_breaking_ties():
    profiles = [
        {"player_id": "1", "player_name": "Pedri (1)", "name_in_home_country": "Pedro González López",
         "date_of_birth": "2002-11-25", "current_club_name": "FC Barcelona"},
        {"player_id": "2", "player_name": "Pedri (2)", "name_in_home_country": "", "date_of_birth": "2002-11-25",
         "current_club_name": "Some Other Club"},
        {"player_id": "3", "player_name": "Nico O'Reilly (3)", "name_in_home_country": "", "date_of_birth": "2005-03-21",
         "current_club_name": "Manchester City"},
    ]
    players = [
        {"id": "p1", "name": "Pedri", "birthDate": "2002-11-25", "clubId": "c1"},
        {"id": "p2", "name": "Nico O'Reilly", "birthDate": "2005-03-21", "clubId": "c2"},
        {"id": "p3", "name": "Nobody Known", "birthDate": "2001-01-01", "clubId": "c1"},
    ]
    matched = IH.match(players, {"c1": "Barcelona", "c2": "Manchester City"}, profiles)
    assert matched == {"p1": "1", "p2": "3"}


def test_often_injured_players_are_fragile_and_recent_seasons_count_more(tmp_path):
    raw = tmp_path / "records"
    profiles, injuries, players = [], [], []
    # Twenty ordinary players: one injury a season.
    for i in range(20):
        pid = str(100 + i)
        name = f"Plain {chr(97 + i) * 3}"
        profiles.append({"player_id": pid, "player_name": name, "name_in_home_country": "",
                         "date_of_birth": "1998-05-05", "current_club_name": "Club"})
        players.append({"id": f"n{i}", "name": name, "birthDate": "1998-05-05", "clubId": "c", "value": 1e6})
        for y in range(2017, 2026):
            injuries.append(injury(pid, "Muscle injury", f"{y}-10-01", 14))
    # Hurt all the time until 2023, fit since (a Pedri): fragile, but less than one hurt lately.
    profiles.append({"player_id": "1", "player_name": "Was Fragile", "name_in_home_country": "",
                     "date_of_birth": "1998-05-05", "current_club_name": "Club"})
    players.append({"id": "early", "name": "Was Fragile", "birthDate": "1998-05-05", "clubId": "c", "value": 1e6})
    for y in range(2017, 2023):
        for m in ("09", "12", "03"):
            injuries.append(injury("1", "Hamstring injury", f"{y if m != '03' else y + 1}-{m}-01", 20))
    profiles.append({"player_id": "2", "player_name": "Now Fragile", "name_in_home_country": "",
                     "date_of_birth": "1998-05-05", "current_club_name": "Club"})
    players.append({"id": "late", "name": "Now Fragile", "birthDate": "1998-05-05", "clubId": "c", "value": 1e6})
    for y in range(2022, 2026):
        for m in ("09", "12", "03"):
            injuries.append(injury("2", "Hamstring injury", f"{y if m != '03' else y + 1}-{m}-01", 20))
    # Never hurt: durable, but kept above the floor.
    profiles.append({"player_id": "3", "player_name": "Never Hurt", "name_in_home_country": "",
                     "date_of_birth": "1998-05-05", "current_club_name": "Club"})
    players.append({"id": "iron", "name": "Never Hurt", "birthDate": "1998-05-05", "clubId": "c", "value": 1e6})
    write_records(raw, profiles, injuries)

    med = IH.medical_for(players, {"c": "Club"}, TODAY, START, raw=raw, kaggle_path=tmp_path / "none.csv",
                         news_path=tmp_path / "none.json")
    assert 0.8 < med["n0"]["fragility"] < 1.2
    assert med["late"]["fragility"] > med["early"]["fragility"] > med["n0"]["fragility"]
    assert IH.FRAGILITY_RANGE[0] <= med["iron"]["fragility"] < 0.6
    # Recent injury days: the player hurt lately carries them, the one fit since 2023 does not.
    assert med["late"]["recent"] > 20
    assert med["early"]["recent"] == 0
    assert len(med["late"]["log"]) == IH.LOG_LENGTH
    assert med["late"]["log"][-1]["type"] == "hamstring"


def test_news_fills_in_players_missing_from_the_records(tmp_path):
    raw = tmp_path / "records"
    write_records(raw, [], [])
    news = [{"name": "Young Star", "born": "2006-02-02", "confidence": "high", "prone": True,
             "injuries": [{"type": "knee", "from": "2026-09", "days": 40, "note": "Knee injury"}]}]
    (tmp_path / "news.json").write_text(json.dumps(news), encoding="utf-8")
    players = [{"id": "y", "name": "Young Star", "birthDate": "2006-02-02", "clubId": "c", "value": 5e6}]
    med = IH.medical_for(players, {"c": "Club"}, TODAY, START, raw=raw, kaggle_path=tmp_path / "none.csv",
                         news_path=tmp_path / "news.json")
    assert med["y"]["fragility"] >= IH.PRONE_FLOOR
    assert med["y"]["log"][0]["type"] == "knee"
    # The season-start view does not know about the September injury yet.
    assert med["y"]["atSeasonStart"]["recent"] == 0
