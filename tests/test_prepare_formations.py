"""Tests for the formation definitions.

Usage:
    python -m pytest tests/test_prepare_formations.py -v
"""

import json
from itertools import combinations
from math import dist

import pytest

from scripts.preprocessing.export_frontend_data import POSITION_COLUMNS
from scripts.preprocessing.prepare_formations import (
    ALLOWED_ROLES,
    OUTPUT_PATH,
    build_formations,
    validate_formation,
)

FORMATIONS = build_formations()["formations"]


def test_includes_the_planned_formations():
    assert [formation["id"] for formation in FORMATIONS] == [
        "4-3-3",
        "4-4-2",
        "4-2-3-1",
        "3-5-2",
        "3-4-3",
        "4-1-4-1",
    ]


def test_every_role_has_a_player_position_rating():
    assert ALLOWED_ROLES <= {column.upper() for column in POSITION_COLUMNS}


@pytest.mark.parametrize("formation", FORMATIONS, ids=lambda f: f["id"])
def test_slots_do_not_overlap(formation):
    for first, second in combinations(formation["slots"], 2):
        distance = dist(
            (first["x"], first["y"]),
            (second["x"], second["y"]),
        )

        assert distance >= 14, (first["slot_id"], second["slot_id"])


@pytest.mark.parametrize("formation", FORMATIONS, ids=lambda f: f["id"])
def test_shape_is_left_right_symmetric(formation):
    points = {(slot["x"], slot["y"]) for slot in formation["slots"]}

    assert points == {(100 - x, y) for x, y in points}


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda f: f["slots"].pop(), "11 slots"),
        (lambda f: f["slots"][1].update(slot_id="GK"), "unique"),
        (lambda f: f["slots"][1].update(role="GK"), "goalkeeper"),
        (lambda f: f["slots"][1].update(role="SW"), "unknown role"),
        (lambda f: f["slots"][1].update(x=101), "off the pitch"),
        (lambda f: f["links"].append(["GK", "XX"]), "unknown"),
        (lambda f: f["links"].append(["LCB", "GK"]), "invalid link"),
        (lambda f: f["links"].clear(), "disconnected"),
    ],
)
def test_rejects_broken_formations(change, message):
    formation = build_formations()["formations"][0]
    change(formation)

    with pytest.raises(ValueError, match=message):
        validate_formation(formation)


def test_committed_file_matches_the_script():
    saved = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))

    assert saved == build_formations()
