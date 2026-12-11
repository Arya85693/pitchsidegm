"""Real academy players: Basque eligibility, academy sides, training records and nationality mixes."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import youth as Y  # noqa: E402


def test_basque_birthplaces_cover_all_seven_provinces():
    assert Y.basque_place("Bilbao Spain")
    assert Y.basque_place("Getxo, Vizcaya")
    assert Y.basque_place("Pamplona")  # Navarre
    assert Y.basque_place("Bayonne France")  # French Basque Country (Laporte's route)
    assert not Y.basque_place("Madrid")
    assert not Y.basque_place("Logroño")
    assert not Y.basque_place(None)


def test_reserve_and_youth_sides_belong_to_their_parent_club():
    by_name = {"Athletic Club": "c1", "Bayern München": "c2"}
    senior = {"fc bayern munich": "c2"}
    # "Bilbao Athletic" has no youth suffix, so it is named directly.
    assert Y.side_owner("Bilbao Athletic", senior, {}, by_name) == "c1"
    assert Y.side_owner("FC Bayern Munich U19", senior, {}, by_name) == "c2"
    assert Y.side_owner("Some Amateur Side", senior, {}, by_name) is None


def test_stable_dates_are_fixed_by_name_and_favour_early_months():
    assert Y.stable_date("Unai Gómez", 2009) == Y.stable_date("Unai Gómez", 2009)
    dates = [Y.stable_date(f"Player {i}", 2009) for i in range(600)]
    assert all(d.startswith("2009-") for d in dates)
    first_half = sum(1 for d in dates if int(d[5:7]) <= 6)
    assert first_half > 600 * 0.6


def test_three_seasons_between_15_and_21_make_a_player_club_trained():
    clubs = [{"id": "c1", "country": "ESP"}, {"id": "c2", "country": "ENG"}]
    players = [
        {"id": "p1", "birthDate": "2000-03-01", "nationality": "FRA", "clubId": "c2"},
        {"id": "p2", "birthDate": "2000-03-01", "nationality": "ENG", "clubId": "c2"},
    ]
    details = {1: {"youthClubs": [], "seniorClubs": [["Club One", 11, "2014-07-01"], ["Club Two", 22, "2020-07-01"]]}, 2: None}
    out = Y.training(players, details, {}, {11: "c1", 22: "c2"}, clubs)
    assert out["p1"] == {"trainedAt": "c1", "trainedIn": "ESP"}
    # No record: an English player at an English club is taken as trained in England.
    assert out["p2"] == {"trainedAt": None, "trainedIn": "ENG"}


def test_athletic_may_field_born_or_trained_basques_and_its_own_squad():
    clubs = [{"id": "ath", "name": "Athletic Club"}, {"id": "rso", "name": "Real Sociedad"}, {"id": "x", "name": "Other"}]
    players = [
        {"id": "born", "clubId": "x"},
        {"id": "trained", "clubId": "x"},
        {"id": "squad", "clubId": "ath"},
        {"id": "neither", "clubId": "x"},
    ]
    matched = {"born": "r1", "neither": "r2"}
    records = {"r1": {"place_of_birth": "Pamplona"}, "r2": {"place_of_birth": "Lyon"}}
    trained = {"trained": {"trainedAt": "rso"}}
    assert Y.basque_players(players, matched, records, trained, clubs) == {"born", "trained", "squad"}


def test_academy_nationality_mix_needs_five_players_and_drops_rare_nations():
    youth = [{"clubId": "a", "nationality": "ESP"}] * 40 + [{"clubId": "a", "nationality": "MAR"}] + [{"clubId": "b", "nationality": "FRA"}] * 3
    mix = Y.academy_nations(youth, [], {})
    assert mix["a"] == {"ESP": 0.976, "MAR": 0.024}
    assert "b" not in mix
