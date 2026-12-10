"""Tests for the weekly world refresh: the season rule and the world gate."""
from __future__ import annotations

import copy
import json
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import check_world  # noqa: E402
import fetch  # noqa: E402

WORLD = Path(__file__).resolve().parent.parent.parent / "public" / "data" / "world.json"


def test_seasons_follow_the_date():
    assert fetch.seasons_for(date(2026, 12, 10)) == ["2026/2027", "2025/2026"]
    assert fetch.seasons_for(date(2027, 6, 30)) == ["2026/2027", "2025/2026"]
    assert fetch.seasons_for(date(2027, 7, 1)) == ["2027/2028", "2026/2027"]


@pytest.fixture(scope="module")
def world() -> dict:
    return json.loads(WORLD.read_text(encoding="utf-8"))


def test_the_published_world_passes(world):
    assert check_world.problems(world) == []


def test_a_missing_league_fails(world):
    w = copy.deepcopy(world)
    w["leagues"] = [l for l in w["leagues"] if l["id"] != "ita2"]
    assert any("ita2 is missing" in p for p in check_world.problems(w))


def test_a_half_scraped_squad_fails(world):
    w = copy.deepcopy(world)
    club = w["leagues"][0]["clubIds"][0]
    w["players"] = [p for p in w["players"] if p["clubId"] != club or "GK" not in p["positions"][:1]]
    found = check_world.problems(w)
    assert any("no goalkeeper" in p for p in found)


def test_bad_attributes_and_fixtures_fail(world):
    w = copy.deepcopy(world)
    w["players"][0]["attrs"]["pace"] = 140
    w["fixtures"] = w["fixtures"][10:]
    found = check_world.problems(w)
    assert any("out-of-range" in p for p in found)
    assert any("fixtures, expected" in p for p in found)
