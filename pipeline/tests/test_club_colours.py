import club_colours as CC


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
