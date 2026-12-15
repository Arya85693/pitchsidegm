"""Manager ratings: whose job a spell really was."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import manager_ratings as MR  # noqa: E402


def _m(mid: str, club: str, start: str, end: str | None) -> dict:
    return {"id": mid, "name": mid, "spells": [{"club": "Club", "clubId": club, "from": start, "to": end}]}


def test_an_assistant_listed_like_a_head_coach_is_not_rated_on_the_head_coachs_years():
    head = _m("m-head", "c1", "2013-07-01", "2018-06-30")
    assistant = _m("m-assistant", "c1", "2014-07-01", "2018-06-30")
    changes = [{"clubId": "c1", "incomingId": "m-head", "appointed": "2013-07-01", "outgoingId": None, "vacated": None}]
    assert MR.mark_not_in_charge([head, assistant], changes) == 1
    assert assistant["spells"][0].get("notInCharge") is True
    assert not head["spells"][0].get("notInCharge")


def test_a_head_coach_before_the_tables_is_not_overruled_by_a_man_named_years_later():
    # The tables start in 2010/11: a 2006-08 head coach stays his own man, even though the other
    # spell's man was named at the club in 2011.
    head = _m("m-head", "c1", "2006-07-01", "2008-06-30")
    other = _m("m-other", "c1", "2006-07-01", "2011-06-30")
    changes = [{"clubId": "c1", "incomingId": "m-other", "appointed": "2011-03-15", "outgoingId": None, "vacated": None}]
    assert MR.mark_not_in_charge([head, other], changes) == 0


def _row(club: str, league: str, season: str, games: int, pct: float) -> dict:
    return {"club": club, "league": league, "season": season, "games": games,
            "high_pct": pct, "possession_pct": pct, "long_pct": 1 - pct, "youth_pct": 0.5}


def test_a_manager_is_measured_on_this_seasons_games_too_and_weighted_by_the_games_he_had():
    rows = [_row("c1", "eng1", "2025-2026", 38, 0.2), _row("c2", "eng1", "2026-2027", 15, 0.9)]
    m = _m("m-new", "c2", "2026-07-01", None)
    m["spells"].insert(0, {"club": "Old", "clubId": "c1", "from": "2026-01-15", "to": "2026-05-30"})
    world = {"clubs": [{"id": "c1"}, {"id": "c2", "tactics": {"formation": "4-3-3"}}]}
    MR.styles([m], rows, world)
    # Half a season at c1 (about 17 of its games) and all of this one at c2 (15 games).
    assert m["style"]["basis"] == "manager" and m["style"]["known"]
    assert 0.5 < m["style"]["possession"] < 0.6
    assert m["style"]["formation"] == "4-3-3"


def test_a_manager_with_no_games_of_his_own_plays_his_clubs_way_found_by_its_job_record():
    rows = [_row("c3", "eng1", "2025-2026", 38, 0.3), _row("c3", "eng1", "2026-2027", 15, 0.7)]
    m = {"id": "m-unknown", "name": "No Career", "spells": []}
    MR.styles([m], rows, {"clubs": [{"id": "c3"}]}, {"m-unknown": "c3"})
    assert m["style"]["basis"] == "club" and m["style"]["known"]
    # Weighted by games, with this season's counting more per game: above the plain games-weighted 0.41.
    assert 0.42 < m["style"]["possession"] < 0.5


def test_norways_season_runs_through_the_calendar_year():
    assert MR.season_window("nor1", "2025-2026")[0].month == 3
    assert MR.season_window("eng1", "2025-2026")[0].month == 8
