"""Club legacy: matching clubs to the honours record, and how honours and standing fade."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import legacy as LG  # noqa: E402


def test_names_match_within_the_country_only():
    honours, standing = LG.load()
    known = set(honours) | set(standing)
    assert LG.match("Manchester United", "ENG", known) == ("ENG", "manchester united")
    assert LG.match("Deportivo A Coruña", "ESP", known) == ("ESP", "deportivo la coruna")
    # Red Star of Paris is not Red Star Belgrade, and a reserve side has no legacy of its own.
    assert LG.match("Red Star FC", "FRA", known) is None
    assert LG.match("Real Sociedad B", "ESP", known) is None


def test_old_honours_fade_slowly_and_old_finishes_fast():
    h_now, s_now = LG.load(2025)
    h_later, s_later = LG.load(2045)
    k = ("ENG", "manchester united")
    # 20 years on with no new trophies, honours keep most of their weight (60-year half-life)...
    assert 0.6 < h_later[k] / h_now[k] < 0.85
    # ...while standing from finishes up to 2025 has almost gone (3-year half-life).
    assert s_later.get(k, 0) < 0.05 * s_now[k]


def test_prestige_ranks_history_onto_the_reputation_scale():
    clubs = [
        {"id": "a", "name": "Real Madrid", "country": "ESP", "reputation": 70},
        {"id": "b", "name": "Como", "country": "ITA", "reputation": 90},
        {"id": "c", "name": "Elversberg", "country": "GER", "reputation": 60},
    ]
    p = LG.prestige(clubs)
    assert [p[i]["prestige"] for i in "abc"] == [90, 70, 60]
    assert p["c"]["honours"] == 0 and p["c"]["standing"] == 0


def test_modern_clubs_dont_inherit_a_namesakes_titles():
    honours, standing = LG.load()
    assert LG.parts("Paris FC", "FRA", honours, standing)[0] == 0
    assert LG.parts("Union Berlin", "GER", honours, standing)[0] == 0
    # Spelled differently in the two records, Leeds still gets both parts.
    h, s = LG.parts("Leeds United", "ENG", honours, standing)
    assert h > 0 and s > 0
