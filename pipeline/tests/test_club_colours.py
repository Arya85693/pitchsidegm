import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import club_colours as CC  # noqa: E402


def test_family():
    assert CC.family("#FFFFFF") == "white"
    assert CC.family("#111111") == "black"
    assert CC.family("#D7141A") == "red"
    assert CC.family("#1F4FA3") == "blue"
    assert CC.family("#FDE100") == "yellow"


def test_close_hues_count_as_one_colour():
    assert CC.same_colour("#FDB913", "#C9A227")  # Wolves' gold on their orange-gold
    assert not CC.same_colour("#A50044", "#1F4FA3")
    assert not CC.same_colour("#FFFFFF", "#111111")


def test_second_colour():
    barca = [("garnet", "red", "#A50044"), ("blue", "blue", "#1F4FA3")]
    assert CC.second_colour("#A50044", barca) == ("#1F4FA3", "wikidata")
    # Only colours like the main one: white or near-black, whichever stands out.
    assert CC.second_colour("#FDE100", [("yellow", "yellow", "#FDD000")]) == ("#111111", "contrast")
    assert CC.second_colour("#13294B", []) == ("#FFFFFF", "contrast")


def test_navbox_colours():
    lens = "| basestyle = background:#E00000; color:yellow; {{box-shadow border|a|black|1px}}\n"
    assert CC.navbox_colours(lens) == ["#E00000", "#111111", "#FDD000"]
    west_ham = "| basestyle = background:#7C2C3B; color:#FFFFFF; {{box-shadow border|a|#2BAEE5|2px}};\n"
    assert CC.navbox_colours(west_ham) == ["#7C2C3B", "#2BAEE5", "#FFFFFF"]
    assert CC.navbox_colours("{{Navbox|name=X|title=X}}") == []


def test_navbox_after_wikidata_and_a_real_colour_first():
    # Lens: nothing on Wikidata; the box's yellow text beats its black border.
    assert CC.second_colour("#E4001B", [], ["#E00000", "#111111", "#FDD000"]) == ("#FDD000", "navbox")
    # West Ham: Wikidata's only colour is their claret, so the box's sky blue.
    claret = [("bordeaux", "red", "#7A263A")]
    assert CC.second_colour("#7C2C3B", claret, ["#7C2C3B", "#2BAEE5", "#FFFFFF"]) == ("#2BAEE5", "navbox")
    # Celtic: green and white, nothing else in the box.
    assert CC.second_colour("#018749", [], ["#009850", "#FFFFFF"]) == ("#FFFFFF", "navbox")
    # Alavés: blue with a black border and white text, so white; grey only last (Gent).
    assert CC.second_colour("#0761AF", [], ["#0761AF", "#000000", "#FFFFFF"]) == ("#FFFFFF", "navbox")
    assert CC.second_colour("#0761AF", [], ["#0761AF", "#A7A9AC", "#FFFFFF"]) == ("#FFFFFF", "navbox")
    # Wikidata first when it has one.
    assert CC.second_colour("#A50044", [("blue", "blue", "#1F4FA3")], ["#FDD000"]) == ("#1F4FA3", "wikidata")


def test_fixed_colours_are_valid():
    for cid, (shade, note) in CC.FIXED.items():
        assert cid.startswith("c") and CC.hex_of(shade) == shade and note


def test_main_colour_fixed_by_hand():
    assert CC.main_colour("c9789", "#D8A000") == "#FDE100"  # Dortmund's yellow, not FotMob's gold
    assert CC.main_colour("c8634", "#A50044") == "#A50044"
