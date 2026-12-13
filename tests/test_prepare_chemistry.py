"""Tests for teammate familiarity processing.

Usage:
    python -m pytest tests/test_prepare_chemistry.py -v
"""

import json

import pandas as pd
import pytest

from scripts.preprocessing.prepare_chemistry import (
    build_chemistry,
    select_starts,
)


def start(game, player, club=10, date="2025-01-01", kind="starting_lineup"):
    return {
        "date": date,
        "game_id": game,
        "club_id": club,
        "player_id": player,
        "type": kind,
    }


def build(rows, player_ids=(1, 2, 3)):
    return build_chemistry(select_starts(pd.DataFrame(rows), player_ids))


def test_counts_each_pair_once_across_games():
    data = build([start(1, 2), start(1, 1), start(2, 1), start(2, 2)])

    assert data["pairs"] == [[1, 2, 2]]
    assert data["players_with_starts"] == [1, 2]
    json.dumps(data)


def test_opponents_are_not_teammates():
    data = build([start(1, 1, club=10), start(1, 2, club=20)])

    assert data["pairs"] == []
    assert data["players_with_starts"] == [1, 2]


def test_ignores_substitutes_other_players_and_other_dates():
    data = build(
        [
            start(1, 1),
            start(1, 2, kind="substitutes"),
            start(1, 99),
            start(2, 3, date="2025-09-20"),
            start(3, 3, date="2024-09-19"),
        ]
    )

    assert data["players_with_starts"] == [1]
    assert data["pairs"] == []


def test_rejects_duplicate_starts():
    with pytest.raises(ValueError, match="twice"):
        build([start(1, 1), start(1, 1)])
