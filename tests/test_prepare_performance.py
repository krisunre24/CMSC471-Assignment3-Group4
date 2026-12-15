"""Tests for historical performance aggregation.

Usage:
    python -m pytest tests/test_prepare_performance.py -v
"""

import pandas as pd
import pytest

from scripts.preprocessing.prepare_performance import (
    aggregate_performance,
    select_window,
)


def appearance(identifier, player_id, date, minutes=90, goals=0, assists=0):
    return {
        "appearance_id": identifier,
        "player_id": player_id,
        "date": date,
        "minutes_played": minutes,
        "goals": goals,
        "assists": assists,
        "yellow_cards": 0,
        "red_cards": 0,
    }


def test_window_excludes_future_and_old_matches():
    data = pd.DataFrame(
        [
            appearance("old", 1, "2024-09-19"),
            appearance("first", 1, "2024-09-20"),
            appearance("last", 1, "2025-09-19"),
            appearance("future", 1, "2025-09-20"),
        ]
    )

    assert list(select_window(data)["appearance_id"]) == ["first", "last"]


@pytest.mark.parametrize(
    ("rows", "message"),
    [
        ([appearance("a", 1, "not a date")], "invalid dates"),
        ([appearance("a", 1, "2025-01-01")] * 2, "duplicate"),
        ([appearance("a", 1, "2025-01-01", goals=-1)], "negative"),
    ],
)
def test_rejects_bad_records(rows, message):
    with pytest.raises(ValueError, match=message):
        select_window(pd.DataFrame(rows))


def test_totals_and_per_90_rates():
    window = pd.DataFrame(
        [appearance(str(number), 1, "2025-01-01", goals=1) for number in range(5)]
    )

    result = aggregate_performance(window, [1]).iloc[0]

    assert result["perf_appearances"] == 5
    assert result["perf_minutes"] == 450
    assert result["perf_goals_per_90"] == 1
    assert result["perf_assists_per_90"] == 0


def test_short_playing_time_has_no_rates():
    window = pd.DataFrame([appearance("a", 1, "2025-01-01", goals=1)])
    result = aggregate_performance(window, [1]).iloc[0]

    assert result["perf_goals"] == 1
    assert pd.isna(result["perf_goals_per_90"])


def test_players_without_records_are_not_filled_with_zeros():
    window = pd.DataFrame(
        [
            appearance("a", 1, "2025-01-01"),
            appearance("b", 9, "2025-01-01"),
        ]
    )

    assert list(aggregate_performance(window, [1, 2])["player_id"]) == [1]
