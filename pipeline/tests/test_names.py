"""Name data for generated players: tidying, shares and the real lists."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import names as N  # noqa: E402


def test_tidy_merges_and_scales():
    out = N.tidy([["Jack", 10], ["Jack ", 5], ["Ol1ver", 3], ["Seán", 2], ["", 4], ["Bad", -1], "x"])
    assert out[0] == ["Jack", N.SCALE]
    assert [n for n, _ in out] == ["Jack", "Seán"]


def test_nation_shares_and_native_first(tmp_path):
    names = lambda p: [[p + "abcdefghijkl"[i], 1] for i in range(12)]
    raw = {
        "code": "TST",
        "groups": [
            {"id": "other", "share": 1, "first": names("A"), "last": names("B")},
            {"id": "native", "share": 3, "first": names("C"), "last": names("D")},
            {"id": "tiny", "share": 1, "first": [["E", 1]], "last": [["F", 1]]},
        ],
    }
    (tmp_path / "TST.json").write_text(json.dumps(raw), encoding="utf-8")
    nation = N.build(tmp_path)["TST"]
    assert [g["id"] for g in nation["groups"]] == ["native", "other"]  # too-small groups dropped
    assert nation["groups"][0]["native"] and not nation["groups"][1]["native"]
    assert abs(sum(g["share"] for g in nation["groups"]) - 1) < 1e-6
    assert 0 < nation["tail"]["last"] < 1


def test_real_data_is_sound():
    data = N.build()
    for code, nation in data.items():
        assert nation["groups"][0]["native"], code
        for g in nation["groups"]:
            assert len(g["first"]) >= 10 and len(g["last"]) >= 10, (code, g["id"])
    top = lambda code: [n for n, _ in data[code]["groups"][0]["last"][:10]]
    assert "Smith" in top("ENG")
    assert "Jones" in top("WAL")
    assert "García" in top("ESP")
    assert "Rossi" in top("ITA")
    assert "Müller" in top("GER")
    assert "Martin" in top("FRA")
