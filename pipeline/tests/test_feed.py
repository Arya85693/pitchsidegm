"""Offline tests for the real-world feed (Phase 11). Run: python -m pytest pipeline/tests -q"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import feed  # noqa: E402

WORLD = {
    "version": "2026-12-10",
    "clubs": [
        {"id": "c8668", "name": "Everton", "shortName": "Everton"},
        {"id": "c8455", "name": "Chelsea", "shortName": "Chelsea"},
        {"id": "c9825", "name": "Arsenal", "shortName": "Arsenal"},
        {"id": "c8636", "name": "Inter", "shortName": "Inter"},
        {"id": "c8564", "name": "Milan", "shortName": "Milan"},
        {"id": "c8586", "name": "Tottenham Hotspur", "shortName": "Tottenham"},
        {"id": "c8456", "name": "Manchester City", "shortName": "Man City"},
    ],
    "players": [
        {"id": "p1", "name": "Viktor Gyökeres", "clubId": "c9825", "value": 70_000_000},
        {"id": "p2", "name": "Cole Palmer", "clubId": "c8455", "value": 120_000_000},
        {"id": "p3", "name": "Jack Smith", "clubId": "c8668", "value": 1_000_000},
    ],
}
INDEX = feed.WorldIndex(WORLD)


def item(title: str, source: str = "BBC Sport", tier: int = 1, date: str = "2026-12-12", summary: str = "") -> feed.Item:
    return feed.Item(source, tier, title, summary, f"https://example.org/{source}/{abs(hash(title))}", date)


def test_points_deduction_needs_two_outlets():
    one = [item("Everton deducted 10 points for breaching financial rules")]
    out = feed.build(one, INDEX, None, "2026-12-12")
    assert out["events"] == []
    assert len(out["pending"]) == 1

    both = one + [item("Everton hit with 10-point deduction by Premier League", "Sky Sports", 1)]
    out = feed.build(both, INDEX, None, "2026-12-12")
    assert len(out["events"]) == 1
    e = out["events"][0]
    assert (e["type"], e["clubId"], e["points"], e["kind"]) == ("points_deduction", "c8668", 10, "hard")
    assert {s["name"] for s in e["sources"]} == {"BBC Sport", "Sky Sports"}


def test_second_outlet_on_a_later_run_publishes_once():
    day1 = feed.build([item("Everton deducted 10 points for breaching financial rules")], INDEX, None, "2026-12-12")
    assert day1["events"] == []
    day2 = feed.build([item("Everton handed 10-point deduction", "ESPN", 2, "2026-12-13")], INDEX, day1, "2026-12-13")
    assert len(day2["events"]) == 1
    eid = day2["events"][0]["id"]
    # Running again with the same stories changes nothing: still one event, same id.
    day3 = feed.build([item("Everton handed 10-point deduction", "ESPN", 2, "2026-12-13")], INDEX, day2, "2026-12-14")
    assert [e["id"] for e in day3["events"]] == [eid]


def test_same_outlet_twice_is_not_two_outlets():
    two = [
        item("Everton deducted 10 points for breaching financial rules"),
        item("Everton docked 10 points: what it means"),
    ]
    out = feed.build(two, INDEX, None, "2026-12-12")
    assert out["events"] == []


def test_speculation_is_not_a_hard_event():
    stories = [
        item("Chelsea could face points deduction over financial breaches"),
        item("Chelsea facing 10-point deduction, reports claim", "Sky Sports"),
        item("Mourinho insists Arteta lucky to avoid Arsenal sack", "Football365", 3),
    ]
    out = feed.build(stories, INDEX, None, "2026-12-12")
    assert out["events"] == [] and out["pending"] == []


def test_sacking_and_appointment():
    stories = [
        item("Tottenham sack head coach after poor run"),
        item("Tottenham Hotspur dismiss manager following defeat", "Sky Sports"),
    ]
    out = feed.build(stories, INDEX, None, "2026-12-12")
    assert [e["type"] for e in out["events"]] == ["manager_sacked"]
    assert out["events"][0]["clubId"] == "c8586"


def test_fine_converted_to_euros():
    stories = [item("Manchester City fined £2m over late kick-offs"), item("Man City fined £2m by Premier League", "ESPN", 2)]
    out = feed.build(stories, INDEX, None, "2026-12-12")
    e = out["events"][0]
    assert e["type"] == "fine" and e["amount"] == 2_340_000


def test_rumour_is_soft_and_keeps_reliability():
    out = feed.build([item("Chelsea eye move for Gyökeres", "Football365", 3)], INDEX, None, "2026-12-12")
    assert len(out["events"]) == 1
    e = out["events"][0]
    assert (e["type"], e["kind"], e["playerId"], e["clubId"], e["toClubId"], e["reliability"]) == ("rumour", "soft", "p1", "c9825", "c8455", 3)


def test_cheap_player_surname_alone_does_not_match():
    # "Smith" is not a €30M+ player, so a surname-only headline is ignored.
    out = feed.build([item("Arsenal eye Smith")], INDEX, None, "2026-12-12")
    assert out["events"] == []


def test_milan_inside_inter_milan_is_inter():
    assert INDEX.clubs_in("Inter Milan beat Napoli") == ["c8636"]
    assert INDEX.clubs_in("AC Milan and Inter draw") == ["c8564", "c8636"]


def test_reads_rss_files(tmp_path: Path):
    xml = """<?xml version="1.0" encoding="UTF-8"?><rss><channel>
      <item><title>Everton deducted 10 points</title><link>https://bbc.example/1</link>
        <description>&lt;p&gt;The club broke the rules.&lt;/p&gt;</description>
        <pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>"""
    (tmp_path / "1-BBC Sport.xml").write_text(xml, encoding="utf8")
    items = feed.read_dir(tmp_path)
    assert len(items) == 1
    assert (items[0].source, items[0].tier, items[0].published, items[0].summary) == ("BBC Sport", 1, "2026-12-12", "The club broke the rules.")


def test_cli_writes_events_file(tmp_path: Path):
    (tmp_path / "feeds").mkdir()
    for tier, name, title in [(1, "BBC Sport", "Everton deducted 10 points"), (1, "Sky Sports", "Everton hit with 10-point deduction")]:
        (tmp_path / "feeds" / f"{tier}-{name}.xml").write_text(
            f"<rss><channel><item><title>{title}</title><link>https://{tier}{name[:3]}.example/x</link>"
            "<pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>", encoding="utf8")
    world = tmp_path / "world.json"
    world.write_text(json.dumps(WORLD), encoding="utf8")
    out = tmp_path / "events.json"
    feed.main(["--from-dir", str(tmp_path / "feeds"), "--world", str(world), "--out", str(out), "--today", "2026-12-12"])
    data = json.loads(out.read_text(encoding="utf8"))
    assert len(data["events"]) == 1 and data["events"][0]["points"] == 10


def test_follow_up_reports_join_the_published_event():
    first = feed.build([item("Everton deducted 10 points"), item("Everton docked 10 points", "Sky Sports")], INDEX, None, "2026-12-12")
    eid = first["events"][0]["id"]
    # Two weeks later the first stories have left the feeds; new outlets report it again.
    later = feed.build([item("Everton handed 10-point deduction", "ESPN", 2, "2026-12-26")], INDEX, first, "2026-12-26")
    assert [e["id"] for e in later["events"]] == [eid]
    assert {s["name"] for s in later["events"][0]["sources"]} == {"BBC Sport", "Sky Sports", "ESPN"}
    # The earlier result is not changed behind the caller's back.
    assert len(first["events"][0]["sources"]) == 2


def test_new_sources_are_written_to_disk(tmp_path: Path):
    world = tmp_path / "world.json"
    world.write_text(json.dumps(WORLD), encoding="utf8")
    out = tmp_path / "events.json"
    feeds = tmp_path / "feeds"
    feeds.mkdir()

    def write(tier: int, name: str, title: str) -> None:
        (feeds / f"{tier}-{name}.xml").write_text(
            f"<rss><channel><item><title>{title}</title><link>https://{name[:3]}.example/x</link>"
            "<pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>", encoding="utf8")

    write(1, "BBC Sport", "Everton deducted 10 points")
    write(1, "Sky Sports", "Everton docked 10 points")
    feed.main(["--from-dir", str(feeds), "--world", str(world), "--out", str(out), "--today", "2026-12-12"])
    write(2, "ESPN", "Everton handed 10-point deduction")
    feed.main(["--from-dir", str(feeds), "--world", str(world), "--out", str(out), "--today", "2026-12-12"])
    data = json.loads(out.read_text(encoding="utf8"))
    assert len(data["events"][0]["sources"]) == 3


def test_different_fines_are_different_events():
    stories = [
        item("Chelsea fined £2m over breaches"), item("Chelsea fined £2m", "Sky Sports"),
        item("Chelsea fined £500k for crowd trouble", "BBC Sport", 1, "2026-12-13"), item("Chelsea fined £500k", "ESPN", 2, "2026-12-13"),
    ]
    out = feed.build(stories, INDEX, None, "2026-12-13")
    assert sorted(e["amount"] for e in out["events"]) == [585_000, 2_340_000]


def test_sacking_headline_naming_the_manager():
    stories = [item("Tottenham sack Ange Postecoglou"), item("Tottenham Hotspur sack Ange Postecoglou after season", "Sky Sports")]
    out = feed.build(stories, INDEX, None, "2026-12-12")
    assert [e["type"] for e in out["events"]] == ["manager_sacked"]
