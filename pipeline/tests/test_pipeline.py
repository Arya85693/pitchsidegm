"""Offline tests for the parsing and rating code. Run from the project root: python -m pytest pipeline/tests -q"""
from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import fetch  # noqa: E402
import parse  # noqa: E402
import ratings as R  # noqa: E402


@pytest.fixture(autouse=True)
def use_fixtures(monkeypatch):
    """Point the raw-data folder at tests/fixtures so no test touches real downloads or the network."""
    monkeypatch.setattr(fetch, "RAW", HERE / "fixtures")


# ---------------------------------------------------------------- parsing

def test_map_positions_translates_and_dedupes():
    assert parse.map_positions("CDM,CM,CDM", "midfielders") == ["DM", "CM"]
    assert parse.map_positions("CAM", "midfielders") == ["AM"]
    assert parse.map_positions(None, "defenders") == ["CB"]
    assert parse.map_positions("", "keepers") == ["GK"]


def test_injury_until_reads_month_text():
    today = date(2026, 12, 10)
    assert parse.injury_until("Early January 2027", today) == "2027-01-05"
    assert parse.injury_until("Late March 2027", today) == "2027-03-25"
    assert parse.injury_until("Doubtful", today) == "2027-01-07"  # unknown text -> 4 weeks
    assert parse.injury_until(None, today) == "2027-01-07"


def test_parse_team_reads_club_and_squad():
    t = parse.parse_team(1)
    assert t["name"] == "Testford United"
    assert t["stadium"] == "Test Park" and t["capacity"] == 40000
    assert t["coach"] == "Ann Coach"
    assert t["formation"] == "4-2-3-1"
    assert t["color"] == "#C8102E"
    ids = [m["fotmobId"] for m in t["members"]]
    assert ids == [10, 11, 12]  # the coach is not a squad member
    mid = t["members"][1]
    assert mid["positions"] == ["DM", "CM"]
    assert mid["value"] == 30_000_000
    assert mid["injury"]["expectedReturn"] == "Late January 2027"
    assert t["members"][2]["positions"] == ["CM"] and t["members"][2]["value"] == 0


def test_parse_player_reads_contract_career_and_injury():
    p = parse.parse_player(11)
    assert p["contractEnd"] == "2029-06-30"
    assert p["captain"] is True
    assert p["foot"] == "left"
    assert p["joined"] == "2022-07-01"
    assert p["academy"] is True  # youth spell at the same club
    assert p["appsForClub"] == 150
    assert p["traits"]["aerials_won"] == 0.8
    assert p["injuryDesc"] == "Hamstring injury"
    assert p["positions"] == ["DM", "CM"]  # main position first


def test_parse_player_recent_signing_is_not_academy():
    p = parse.parse_player(10)
    assert p["academy"] is False  # youth spell was at another club
    assert p["joined"] == "2025-08-30"
    assert p["contractEnd"] is None and p["captain"] is False
    assert p["injuryDesc"] is None


def test_parse_team_finds_captain_from_lineup():
    assert parse.parse_team(1)["captainId"] == 11


def test_parse_player_missing_page_returns_none():
    assert parse.parse_player(999_999) is None


# ---------------------------------------------------------------- rating model

def test_value_level_rises_with_value_and_marks_down_youth():
    assert R.value_level(10e6, 26, "esp1") < R.value_level(50e6, 26, "esp1") < R.value_level(150e6, 26, "esp1")
    assert R.value_level(50e6, 19, "esp1") < R.value_level(50e6, 26, "esp1")
    # The same value is worth less ability in the Premier League (inflated market).
    assert R.value_level(50e6, 26, "eng1") < R.value_level(50e6, 26, "esp1")


def test_perf_level_is_bounded_and_monotonic():
    lv = [R.perf_level(r, 2000, "fra1") for r in (5.5, 6.3, 6.75, 7.3, 8.0, 9.5)]
    assert lv == sorted(lv)
    assert lv[-1] < 95  # very high ratings cannot run away
    assert R.perf_level(None, 2000, "fra1") is None


def test_blend_trusts_performance_more_with_minutes():
    low = R.blend_level(70, 80, 100)
    high = R.blend_level(70, 80, 3000)
    assert 70 < low < high < 80
    assert R.blend_level(70, None, 3000) == 70


def test_percentiles():
    pc = R.Percentiles()
    for v in range(100):
        pc.add("MID", "tackles", float(v))
    pc.freeze()
    assert pc.pct("MID", "tackles", 0.0) == pytest.approx(0.005, abs=0.01)
    assert pc.pct("MID", "tackles", 99.0) == pytest.approx(0.995, abs=0.01)
    assert pc.pct("MID", "tackles", 49.5) == pytest.approx(0.5, abs=0.01)
    assert pc.pct("DEF", "tackles", 10.0) is None  # no pool


@pytest.mark.parametrize("position", ["GK", "CB", "LB", "DM", "CM", "AM", "RW", "ST"])
@pytest.mark.parametrize("level", [55, 70, 85])
def test_build_attributes_lands_on_level(position, level):
    pct = {a: 0.5 for a in R.ATTRS}
    attrs = R.build_attributes(level, position, pct, "p1")
    assert set(attrs) == set(R.ATTRS)
    assert all(1 <= v <= 99 for v in attrs.values())
    # Physical attributes sit on their own scale, and the skills move at most a few points to
    # make up the difference, so a very good player can land a little under his level.
    assert abs(R.overall_at(attrs, position) - level) <= 1.5


def test_shape_moves_the_right_attribute():
    flat = R.build_attributes(75, "ST", {a: 0.5 for a in R.ATTRS}, "p2")
    sharp = R.build_attributes(75, "ST", {**{a: 0.5 for a in R.ATTRS}, "finishing": 0.95}, "p2")
    assert sharp["finishing"] > flat["finishing"] + 8


def test_outfield_players_cannot_keep_goal():
    attrs = R.build_attributes(85, "CB", {a: 0.5 for a in R.ATTRS}, "p3")
    assert attrs["goalkeeping"] <= 20


def test_weights_sum_to_one():
    for pos, w in R.WEIGHTS.items():
        assert sum(w.values()) == pytest.approx(1.0, abs=1e-6), pos


def test_potential_never_below_overall_and_higher_for_youth():
    assert R.potential(70, 31, 70, "a") >= 70
    assert R.potential(70, 18, 75, "a") > R.potential(70, 27, 75, "a")
    # The game shows 66.5 as 67 (halves round up); potential must not come out at 66.
    assert all(R.potential(66.5, 31, 60, k) >= 67 for k in "abcdefgh")


def test_personality_ranges_and_loyalty_drivers():
    base = R.personality("x", 1, False, False, 20, 26, 75, 75)
    legend = R.personality("x", 12, True, True, 400, 26, 75, 75)
    for d in (base, legend):
        assert all(1 <= v <= 20 for v in d.values())
    assert legend["loyalty"] > base["loyalty"] + 6


def test_wage_floor_and_cap():
    assert R.weekly_wage(100_000, 19, "eng1", 50, 50) == 15_000
    assert R.weekly_wage(100_000, 19, "fra1", 50, 50) == 7_000
    assert R.weekly_wage(500_000_000, 30, "eng1", 99, 95) == 650_000


def test_wage_targets_for_a_72_rated_regular():
    # Calibration targets for a 72-rated 26-year-old at a typical club of each league
    # (typical reputation: about 75 in England, about 63 elsewhere).
    assert 45_000 <= R.weekly_wage(0, 26, "eng1", 75, 72) <= 60_000
    assert 20_000 <= R.weekly_wage(0, 26, "esp1", 63, 72) <= 30_000
    assert 20_000 <= R.weekly_wage(0, 26, "ger1", 63, 72) <= 30_000
    assert 18_000 <= R.weekly_wage(0, 26, "ita1", 63, 72) <= 25_000
    assert 12_000 <= R.weekly_wage(0, 26, "fra1", 63, 72) <= 20_000
    # Richer clubs pay more for the same player; keepers earn less.
    assert R.weekly_wage(0, 26, "esp1", 95, 80) > 1.5 * R.weekly_wage(0, 26, "esp1", 60, 80)
    assert R.weekly_wage(0, 26, "eng1", 60, 80, is_gk=True) < R.weekly_wage(0, 26, "eng1", 60, 80)


def test_minutes_share_counts_europe_and_league_length():
    rows = {"mins_played": {"value": 2000, "minutes": 2000}, "rating": {"value": 7.2, "minutes": 2000}}
    league_only, _, _ = R.per90_profile([(rows, 1.0, 0.0, 3420.0)], 180, 25, {})
    rotated, _, _ = R.per90_profile([(rows, 1.0, 1000.0, 3060.0)], 180, 25, {})
    assert league_only["minutes_share"] == pytest.approx(2000 / 3420)
    assert rotated["minutes_share"] == pytest.approx(3000 / 3060)
    default, _, _ = R.per90_profile([(rows, 1.0)], 180, 25, {})
    assert default["minutes_share"] == pytest.approx(2000 / 3000)


def test_defender_ratings_widened_and_not_team_corrected():
    # Centre-backs' ratings bunch tighter than strikers', so theirs are widened and strikers' narrowed.
    cb = [6.9 + 0.2 * ((i % 5) - 2) / 2 for i in range(20)]
    st = [6.9 + 0.4 * ((i % 5) - 2) / 2 for i in range(20)]
    gk = [6.9 + 0.1 * ((i % 5) - 2) / 2 for i in range(20)]
    k = R.rating_spreads({"CB": cb, "ST": st, "GK": gk})
    assert k["CB"] > 1 > k["ST"] and "GK" not in k
    assert R.team_rating_share("CB") == R.team_rating_share("LWB") == R.TEAM_RATING_SHARE_DEFENDER
    assert R.team_rating_share("ST") == R.TEAM_RATING_SHARE and R.team_rating_share("GK") == R.TEAM_RATING_SHARE_GK


def test_stretch_level_keeps_median_and_spreads_top():
    assert R.stretch_level(60) == 60 and R.stretch_level(70) == 70
    assert R.stretch_level(80) == pytest.approx(84.3, abs=0.01)
    assert R.stretch_level(80) - R.stretch_level(76) > 4  # top band spread out
    assert R.stretch_level(93) <= 94


def test_stable_noise_is_deterministic():
    assert R.stable_noise("p1", "x", 3) == R.stable_noise("p1", "x", 3)
    assert -3 <= R.stable_noise("p1", "x", 3) <= 3


# ---------------------------------------------------------------- second tiers (Phase 12)

def test_second_tier_metadata_is_complete():
    for lid in fetch.SECOND_TIER:
        meta = parse.LEAGUE_META[lid]
        assert meta["tier"] == 2 and meta["id"].endswith("2")
        # Every league id has the constants the rating, wage and revenue models need.
        assert meta["id"] in R.LEAGUE_PERF_BONUS and meta["id"] in R.LEAGUE_VALUE_DEFLATOR
        assert meta["id"] in R.WAGE_AT_72 and meta["id"] in R.WAGE_FLOOR
    assert set(fetch.SECOND_TIER).isdisjoint(fetch.LEAGUES)
    assert {parse.LEAGUE_META[l]["tier"] for l in fetch.LEAGUES} == {1}


def test_more_top_leagues_are_complete():
    """The seven smaller leagues: closed top flights, each with the money constants the build
    indexes directly, and placed on the ClubElo line instead of a fitted rating bonus."""
    import build_world as B
    import legacy as L
    for lid in fetch.MORE_TOP:
        meta = parse.LEAGUE_META[lid]
        assert meta["tier"] == 1 and meta.get("closed")
        assert meta["id"] in B.LEAGUE_TV and meta["id"] in B.TICKET
        assert meta["id"] in R.WAGE_AT_72 and meta["id"] in R.WAGE_FLOOR and meta["id"] in R.LEAGUE_PERF_TRUST
        assert meta["country"] in L.LEAGUE_WEIGHT
    assert set(fetch.MORE_TOP).isdisjoint(fetch.OTHER_TOP) and set(fetch.MORE_TOP).isdisjoint(fetch.LEAGUES)


def test_second_tier_league_has_no_europe_or_relegation():
    lg = parse.parse_league(48)
    assert lg["tier"] == 2
    assert lg["europe"] == {"ucl": [], "uel": [], "uecl": []}
    assert lg["relegation"] == []
    assert [t["deduction"] for t in lg["table"]] == [None, -4]
    assert lg["fixtures"][0]["result"] == {"homeGoals": 2, "awayGoals": 1}
    assert lg["fixtures"][1]["result"] is None


def test_top_tier_league_still_reads_legend():
    lg = parse.parse_league(47)
    assert lg["tier"] == 1 and lg["europe"]["ucl"] == [1] and lg["relegation"] == [2]


def test_club_stat_files_are_keyed_by_club():
    assert parse.season_team_ids(47, "2025/2026") == {1, 3}
    assert parse.season_team_ids(47, "1999/2000") == set()


def test_second_tier_levels_sit_below_top_tier():
    # Same rating and minutes: a second-tier performance is worth clearly less.
    top = R.perf_level(7.0, 2500, "eng1")
    for lg in ("eng2", "esp2", "ger2", "ita2", "fra2"):
        assert R.perf_level(7.0, 2500, lg) < top - 8
    assert R.perf_level(7.0, 2500, "eng2") > R.perf_level(7.0, 2500, "fra2")


def test_second_tier_revenue_ranges_and_parachute():
    import build_world as B
    champ = B.club_revenue("eng2", 55, 25_000)
    assert 20e6 <= champ <= 60e6
    assert B.club_revenue("eng2", 55, 25_000, parachute=True) == pytest.approx(champ + B.PARACHUTE)
    for lg in ("esp2", "ger2", "ita2", "fra2"):
        assert 5e6 <= B.club_revenue(lg, 50, 15_000) <= 25e6


def test_pace_is_one_scale_from_top_speed_for_every_position():
    fast_cb = R.pace_rating("CB", 26, {"top_speed": 35.5, "height": 190}, 3000)
    slow_winger = R.pace_rating("RW", 26, {"top_speed": 31.5, "height": 175}, 3000)
    assert fast_cb > slow_winger + 25
    assert abs(R.pace_rating("ST", 27, {"top_speed": R.PACE_AT_KMH}, 1e9) - R.PACE_BASE) < 0.1


def test_pace_estimate_without_tracking_data_stays_near_the_middle_and_falls_with_age():
    young = R.pace_rating("LW", 22, {"height": 178, "dribbles": 2.5}, 2500)
    old = R.pace_rating("ST", 34, {"height": 188, "dribbles": 0.8}, 2500)
    assert 70 < young < 85
    assert old < young - 5
    # A few minutes of tracking barely move the estimate; a full season settles it.
    est = R.pace_rating("LW", 22, {"height": 178, "dribbles": 2.5}, 200)
    short = R.pace_rating("LW", 22, {"height": 178, "dribbles": 2.5, "top_speed": 36.5}, 200)
    full = R.pace_rating("LW", 22, {"height": 178, "dribbles": 2.5, "top_speed": 36.5}, 3000)
    assert est < short < full


def test_physical_attributes_are_not_tied_to_the_level():
    pct = {a: 0.5 for a in R.ATTRS}
    good = R.build_attributes(90, "CM", pct, "p4", pace=70)
    poor = R.build_attributes(60, "CM", pct, "p4", pace=70)
    assert good["pace"] == poor["pace"]
    assert good["passing"] - poor["passing"] > 25
    assert good["strength"] - poor["strength"] < 15


def test_a_slow_elite_striker_keeps_his_level_without_every_skill_at_99():
    pct = {**{a: 0.5 for a in R.ATTRS}, "finishing": 0.75, "vision": 0.75, "dribbling": 0.45}
    attrs = R.build_attributes(92, "ST", pct, "p5", pace=72)
    # Finishing is capped at 99 and the skill shift is capped, so he lands a couple of points
    # under his level rather than being a 97 dribbler with 45th-percentile take-ons.
    assert abs(R.overall_at(attrs, "ST") - 92) <= 2.5
    assert attrs["dribbling"] <= 92 and attrs["dribbling"] < attrs["finishing"]


def _row(value, sub=None, minutes=2700):
    return {"value": value, "sub": sub, "minutes": minutes, "matches": 30}


def test_penalties_are_taken_out_of_the_shooting_numbers():
    base = {"expected_goals": _row(20.0), "total_scoring_att": _row(4.0), "mins_played": _row(2700)}
    taker = {**base, "goals": _row(25.0, sub=8.0)}
    other = {**base, "goals": _row(25.0, sub=0.0)}
    p_taker = R.per90_profile([(taker, 1.0)], 185, 28, {})[0]
    p_other = R.per90_profile([(other, 1.0)], 185, 28, {})[0]
    # 8 penalty goals ~ 10.3 penalties ~ 7.8 xG and 10 shots removed
    assert p_taker["goals_p90"] == pytest.approx(17 / 30)
    assert p_taker["xg_p90"] == pytest.approx((20 - 0.76 * 8 / 0.78) / 30)
    assert p_taker["shots_p90"] < p_other["shots_p90"]
    assert p_taker["long_shots"] > p_other["long_shots"]  # his open-play shots are from further out


def test_speed_lists_match_names_in_any_order_and_prefer_league_tracking(tmp_path):
    f = tmp_path / "speeds.csv"
    f.write_text("name,club,league,kmh,period,source\n"
                 "Kim Min-jae,Bayern,Bundesliga,33.5,2025/26,x\n"
                 "Kim Min-jae,Bayern,Bundesliga,34.9,2026/27 UCL so far (UEFA official),x\n"
                 "A Winger,Club,Bundesliga,35.0,2026/27 to MD13,x\n"
                 "Joe Scally,Gladbach,Bundesliga,34.0,2026/27 UCL so far (UEFA official),x\n"
                 "Joe Scally,Gladbach,Bundesliga,34.6,2025/26 UCL league stage only (CIES/Gradient),x\n",
                 encoding="utf-8")
    speeds = R.load_top_speeds(f)
    assert R.speed_name("Min-Jae Kim") == R.speed_name("Kim Min-jae")
    assert speeds[(R.speed_name("Min-Jae Kim"), "ger1")] == (33.5, 0.9)  # full season beats a cup list
    assert speeds[(R.speed_name("A Winger"), "ger1")] == (35.0 + R.PART_SEASON_GAP, 0.8)
    # Cup figures are raised to the league-season scale; the fastest of the lists counts.
    assert speeds[(R.speed_name("Joseph Scally"), "ger1")] == (34.6 + R.INTERNATIONAL_GAP, 0.7)


def test_short_international_spells_are_left_out():
    assert R.speed_tier("UEFA Champions League 2025/26, max over all 4 apps/92 min, team X") is None
    assert R.speed_tier("FIFA World Cup 2026, max over 1 match(es) (4.0 km total distance)") is None
    assert R.speed_tier("UEFA Nations League, max over all 6 apps/540 min") == (2, R.INTERNATIONAL_GAP)
    assert R.speed_tier("2. Bundesliga 2025/26 full season (to matchday 34)")[0] == 0


def test_a_listed_speed_moves_pace_most_of_the_way():
    guess = R.pace_rating("RW", 24, {}, 0)
    fast = R.pace_rating("RW", 24, {"listed_speed": 36.5, "listed_speed_trust": 0.9}, 0)
    assert fast > guess + 15


def test_veterans_still_playing_are_slow_agers():
    # Being a regular late in a career is the evidence; nobody is set by hand.
    k = "p1"
    assert R.longevity(38, "CM", 2000, k) > R.longevity(34, "CM", 2000, k) > R.longevity(31, "CM", 2000, k)
    assert R.longevity(38, "CM", 2000, k) > R.longevity(38, "CM", 300, k)  # no longer playing: no evidence
    # Keepers age later, so a 36-year-old keeper is less unusual than a 36-year-old winger.
    assert R.longevity(36, "GK", 2000, k) < R.longevity(36, "LW", 2000, k)
    assert -4 <= R.longevity(22, "ST", 0, "p2") <= 6


def test_big_games_count_in_the_performance_level():
    league_only, mins = R.with_europe(80.0, 1000, [])
    assert (league_only, mins) == (80.0, 1000)
    # A strong Champions League run lifts the level; a European minute counts more than a league one.
    lifted, mins = R.with_europe(80.0, 1000, [(42, 7.6, 500)])
    assert lifted > 80.0 and mins == 1000 + 500 * R.EUROPE_MINUTE_WEIGHT
    # The same rating is worth more in the Champions League than in the Conference League.
    ucl, _ = R.with_europe(80.0, 1000, [(42, 7.2, 500)])
    uecl, _ = R.with_europe(80.0, 1000, [(10216, 7.2, 500)])
    assert ucl > uecl


def test_youth_discount_shrinks_for_teenagers_already_at_the_top():
    prospect = R.value_level(50e6, 19, "esp1", "RW", p_level=72.0)
    star = R.value_level(50e6, 19, "esp1", "RW", p_level=88.0)
    assert star > prospect  # less of a star's value can be growth premium
    assert R.value_level(50e6, 28, "esp1", "RW", p_level=88.0) == R.value_level(50e6, 28, "esp1", "RW")


def test_skills_above_the_ceiling_still_land_on_the_level():
    pct = {a: 0.5 for a in R.ATTRS}
    pct["goalkeeping"] = 0.95  # stats that put goalkeeping far above 99 before the shift
    attrs = R.build_attributes(86.0, "GK", pct, "p-test", None)
    assert abs(R.overall_at(attrs, "GK") - 86.0) < 1.0


def test_young_starting_keeper_not_marked_down_as_a_bet_on_growth():
    starter = R.value_level(40e6, 25, "esp1", "GK", p_level=82.0, minutes=5000)
    backup = R.value_level(40e6, 25, "esp1", "GK", p_level=82.0, minutes=1000)
    prime = R.value_level(40e6, 29, "esp1", "GK", p_level=82.0, minutes=5000)
    assert backup < starter
    assert prime - starter <= 1 - R.GK_MIN_AGE_ADJ + 0.01


def test_academy_credit_rules():
    import academy as A
    clubs = [{"id": "c9847", "name": "Paris Saint-Germain"}, {"id": "c6379", "name": "Paris FC"},
             {"id": "c8560", "name": "Real Sociedad"}, {"id": "c161744", "name": "Real Sociedad B"},
             {"id": "c9825", "name": "Arsenal"}]
    fotmob = {9847: "c9847", 6379: "c6379", 8560: "c8560", 161744: "c8560", 9825: "c9825"}
    careers = [[["Paris Saint-Germain", 9847, "2012-07-01"], ["Real Sociedad", 8560, "2015-07-01"]]]
    alias = A.build_aliases(clubs, fotmob, careers)
    # Youth sides are matched to the senior club, the longest name winning ("Paris" is Paris FC).
    assert A.match_club("Paris Saint Germain U19", alias) == "c9847"
    assert A.match_club("Real Sociedad B", alias) == "c8560"  # reserves count for the parent
    assert A.match_club("Ajax U19", alias) is None
    # The last youth club joined by 18 counts; an under-23 spell at 23 does not.
    rabiot = {"youthClubs": [["Paris Saint Germain U19", "2012-08-01"]], "seniorClubs": []}
    assert A.academy_of(rabiot, "1995-04-03", alias) == "c9847"
    gabriel = {"youthClubs": [["Arsenal U23", "2021-08-26"]], "seniorClubs": [["Avaí", 104822, "2016-01-01"]]}
    assert A.academy_of(gabriel, "1997-12-19", alias) is None
    # With no youth spell, a first senior club joined by 19 counts.
    early = {"youthClubs": [], "seniorClubs": [["Arsenal", 9825, "2015-07-01"], ["Paris Saint Germain B", None, "2012-07-01"]]}
    assert A.academy_of(early, "1994-01-01", alias, fotmob) == "c9847"


def test_academy_rating_grows_with_graduates():
    import academy as A
    clubs = [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}, {"id": "a2", "name": "A B"}]
    out = A.academies(clubs, {"a": [("p1", 88.0), ("p2", 80.0), ("p3", 60.0)]})
    assert out["a"]["rating"] > out["b"]["rating"]
    assert out["a"]["graduates"] == ["p1", "p2", "p3"]
    assert out["a2"] == out["a"]  # a reserve side shares its parent's academy
    assert 30 <= out["b"]["rating"] <= 40


def test_wages_fit_published_staff_costs_and_league_median_fills_gaps():
    import build_world as B
    players = [{"clubId": c, "contract": {"wage": 10_000}} for c in ("a", "a", "b", "b", "c", "c", "d", "d")]
    league = {"a": "x", "b": "x", "c": "x", "d": "x"}
    # Two players on 10k a week = 1.04m a year; staff costs of 2m, 4m and 4m.
    real = {"a": {"wages": 2_000_000}, "b": {"wages": 4_000_000}, "c": {"wages": 4_000_000}}
    f = B.fit_wages_to_accounts(players, league, real)
    bill = lambda c: sum(p["contract"]["wage"] for p in players if p["clubId"] == c) * 52
    assert abs(bill("b") - 4_000_000 * B.PLAYER_SHARE_OF_STAFF) < 60_000
    assert f["d"] == sorted([f["a"], f["b"], f["c"]])[1]  # no accounts: the league's median


def test_clubs_without_accounts_share_the_rest_of_their_league_total():
    import build_world as B
    players = [{"clubId": c, "contract": {"wage": 10_000}} for c in ("a", "b", "c", "d", "e")]
    league = {c: "x" for c in "abcde"}
    # Each bill is 520k; a, b and c publish first-team wages of 1m, so their factor is about 1.92.
    real = {c: {"playerWages": 1_000_000} for c in "abc"}
    # Staff costs of 6.5m across the league: d and e share 6.5m x 0.78 - 3m = about 2.07m.
    f = B.fit_wages_to_accounts(players, league, real, {"x": {"wages": 6_500_000}})
    assert abs(f["a"] - 1_000_000 / 520_000) < 1e-9
    assert abs(f["d"] - (6_500_000 * B.PLAYER_SHARE_OF_STAFF - 3_000_000) / 1_040_000) < 1e-9
    # Small clubs can pay far less than the published giants.
    g = B.fit_wages_to_accounts([{"clubId": c, "contract": {"wage": 10_000}} for c in "abcde"], league, real,
                                {"x": {"wages": 4_000_000}})
    assert g["d"] == 0.25  # 0.12m left over for 1.04m of modelled wages, raised to the floor
    # A total smaller than the published clubs' own (an older season): the median instead.
    h = B.fit_wages_to_accounts([{"clubId": c, "contract": {"wage": 10_000}} for c in "abcde"], league, real,
                                {"x": {"wages": 3_000_000}})
    assert h["d"] == h["a"]
    # With only one club in five unpublished, the total is not used.
    real4 = {c: {"playerWages": 1_000_000} for c in "abcd"}
    k = B.fit_wages_to_accounts([{"clubId": c, "contract": {"wage": 10_000}} for c in "abcde"], league, real4,
                                {"x": {"wages": 50_000_000}})
    assert k["e"] == k["a"]


def test_accounts_from_another_division_are_set_aside(tmp_path, monkeypatch):
    import json
    import build_world as B
    p = tmp_path / "f.json"
    p.write_text(json.dumps({"clubs": [{"id": "a", "revenue": 1e8}, {"id": "b", "revenue": 3e7, "setAside": "other division"}]}))
    monkeypatch.setattr(B, "FINANCES_FILE", p)
    assert set(B.load_real_finances()) == {"a"}


def test_real_loans_inside_the_game_only():
    import build_world as B
    today = date(2026, 12, 14)
    game = {8650, 8634, 9831}
    # Araujo: on loan at Liverpool, back at Barcelona on 1 July 2027 (FotMob lists the return).
    araujo = {"onLoan": True, "teamId": 8650, "seniorClubs": [["Barcelona", 8634, "2027-07-01"], ["Liverpool", 8650, "2026-08-10"], ["Barcelona", 8634, "2019-07-20"]]}
    assert B.real_loan(araujo, 8650, today, game) == (8634, "2027-06-30")
    # No return listed: the club before the loan.
    plain = {"onLoan": True, "teamId": 8650, "seniorClubs": [["Liverpool", 8650, "2026-08-10"], ["Nice", 9831, "2021-07-16"]]}
    assert B.real_loan(plain, 8650, today, game) == (9831, None)
    # From a club outside the game's leagues, or not on loan: nothing.
    outside = {"onLoan": True, "teamId": 8650, "seniorClubs": [["Elsewhere", 1, "2027-07-01"], ["Liverpool", 8650, "2026-08-10"]]}
    assert B.real_loan(outside, 8650, today, game) is None
    assert B.real_loan({**araujo, "onLoan": False}, 8650, today, game) is None


def test_a_loanees_wage_is_split_between_the_clubs():
    import build_world as B
    p = {"clubId": "a", "loanFrom": "b", "loan": {"until": "2027-06-30", "wageShare": 0.75}, "contract": {"wage": 100_000}}
    assert B.wage_paid(p, "a") == 75_000
    assert B.wage_paid(p, "b") == 25_000
    assert B.wage_paid(p, "c") == 0
    players = [p, {"clubId": "a", "contract": {"wage": 100_000}}, {"clubId": "b", "contract": {"wage": 100_000}}]
    f = B.fit_wages_to_accounts(players, {"a": "x", "b": "x"}, {"b": {"playerWages": 125_000 * 52 * 2}})
    assert abs(f["b"] - 2.0) < 1e-9  # b's bill is its own player and a quarter of the loanee's
    assert p["contract"]["wage"] == 200_000  # the parent's accounts set the loanee's wage


def test_loans_from_the_clubs_transfers():
    import build_world as B
    team = {"transfers": {"data": {"Players in": [
        {"playerId": 5, "fromClubId": 9788, "onLoan": True, "fromDate": "2026-08-26T22:00:00Z", "toDate": "2027-06-29T22:00:00Z"},
        {"playerId": 6, "fromClubId": 9788, "onLoan": True, "fromDate": "2025-08-01T22:00:00Z", "toDate": "2026-06-29T22:00:00Z"},
        {"playerId": 7, "fromClubId": 1, "onLoan": True, "fromDate": "2026-08-01T22:00:00Z", "toDate": None},
        {"playerId": 8, "fromClubId": 9788, "onLoan": False, "fromDate": "2026-08-01T22:00:00Z", "toDate": None},
    ]}}}
    team["loansIn"] = parse.loans_in(team)
    today, game = date(2026, 12, 14), {10000, 9788}
    assert B.team_loan(team, 5, 10000, today, game) == (9788, "2027-06-30", "2026-08-27")
    assert B.team_loan(team, 6, 10000, today, game) is None  # last season's loan is over
    assert B.team_loan(team, 7, 10000, today, game) is None  # from a club outside the game
    assert B.team_loan(team, 8, 10000, today, game) is None  # a transfer, not a loan
