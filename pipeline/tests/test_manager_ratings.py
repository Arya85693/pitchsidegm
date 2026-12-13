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
