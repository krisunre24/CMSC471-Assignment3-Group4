"""
Tests for historical transfer preprocessing.

Covers temporal filtering, monetary values, duplicate handling,
player summaries, identity preservation, and reproducible exports.

Usage: python -m pytest tests/test_prepare_transfers.py -q
"""

import json

import numpy as np
import pandas as pd
import pytest

from scripts.preprocessing.prepare_transfers import (
    HISTORY_COLUMNS,
    SNAPSHOT_DATE,
    SUMMARY_COLUMNS,
    create_transfer_report,
    export_results,
    prepare_transfers,
    validate_results,
)


# Small, controlled fixtures make expected results easy to verify.
def matched_player(player_id=1, review_required=False):
    """Create a synthetic matched player identity."""
    return {
        "player_id": player_id,
        "fc26_player_id": player_id + 1000,
        "review_required": review_required,
    }


def transfer(
    player_id=1,
    date="2025-09-01",
    fee=1_000_000,
    market_value=2_000_000,
    from_club_id=10,
    to_club_id=20,
):
    """Create a synthetic transfer observation."""
    return {
        "player_id": player_id,
        "transfer_date": date,
        "transfer_season": "25/26",
        "from_club_id": from_club_id,
        "to_club_id": to_club_id,
        "from_club_name": f"Club {from_club_id}",
        "to_club_name": f"Club {to_club_id}",
        "transfer_fee": fee,
        "market_value_in_eur": market_value,
        "player_name": f"Player {player_id}",
    }


@pytest.fixture
def matches():
    """Return two matched players with different review flags."""
    return pd.DataFrame(
        [
            matched_player(1),
            matched_player(2, review_required=True),
        ]
    )


@pytest.fixture
def transfers():
    """Return a basic historical transfer dataset."""
    return pd.DataFrame([transfer()])


# Historical filtering and player eligibility.


def test_valid_historical_transfer(matches, transfers):
    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert len(history) == 1
    assert len(summary) == 2
    assert statistics["retained_transfer_records"] == 1
    assert history.iloc[0]["transfer_fee_eur"] == 1_000_000


def test_snapshot_date_is_inclusive(matches):
    transfers = pd.DataFrame([transfer(date="2025-09-19")])

    history, _, _ = prepare_transfers(matches, transfers)

    assert len(history) == 1
    assert history.iloc[0]["transfer_date"] == SNAPSHOT_DATE


def test_future_transfers_are_excluded(matches):
    transfers = pd.DataFrame(
        [
            transfer(date="2025-09-18"),
            transfer(date="2025-09-20"),
            transfer(date="2030-06-30"),
        ]
    )

    history, _, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert len(history) == 1
    assert statistics["future_transfer_records"] == 2


def test_invalid_transfer_dates_are_excluded(matches):
    transfers = pd.DataFrame(
        [
            transfer(),
            transfer(date="invalid"),
            transfer(date=None),
        ]
    )

    history, _, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert len(history) == 1
    assert statistics["invalid_transfer_dates"] == 2


def test_unmatched_players_are_excluded(matches):
    transfers = pd.DataFrame(
        [
            transfer(player_id=1),
            transfer(player_id=999),
        ]
    )

    history, _, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert history["player_id"].tolist() == [1]
    assert statistics["unmatched_historical_transfer_records"] == 1


def test_old_historical_transfers_are_retained(matches):
    transfers = pd.DataFrame([transfer(date="2005-07-01")])

    history, _, _ = prepare_transfers(matches, transfers)

    assert len(history) == 1


# Monetary values must distinguish missing amounts from zero.


@pytest.mark.parametrize(
    "fee",
    [None, -100, np.inf, -np.inf, "invalid"],
)
def test_invalid_or_missing_fees_remain_missing(matches, fee):
    transfers = pd.DataFrame([transfer(fee=fee)])

    history, summary, _ = prepare_transfers(
        matches,
        transfers,
    )

    player = summary.set_index("player_id").loc[1]

    assert pd.isna(history.iloc[0]["transfer_fee_eur"])
    assert player["missing_fee_count"] == 1
    assert player["known_fee_count"] == 0
    assert pd.isna(player["total_known_transfer_fees_eur"])


def test_zero_fee_is_preserved(matches):
    transfers = pd.DataFrame([transfer(fee=0)])

    history, summary, _ = prepare_transfers(
        matches,
        transfers,
    )

    player = summary.set_index("player_id").loc[1]

    assert history.iloc[0]["transfer_fee_eur"] == 0
    assert player["zero_fee_count"] == 1
    assert player["known_fee_count"] == 1
    assert player["missing_fee_count"] == 0
    assert player["total_known_transfer_fees_eur"] == 0


def test_fee_and_market_value_are_distinct(matches):
    transfers = pd.DataFrame([transfer(fee=5_000_000, market_value=8_000_000)])

    history, _, _ = prepare_transfers(matches, transfers)

    record = history.iloc[0]

    assert record["transfer_fee_eur"] == 5_000_000
    assert record["market_value_at_transfer_eur"] == 8_000_000


def test_invalid_market_value_does_not_remove_transfer(matches):
    transfers = pd.DataFrame([transfer(market_value=-100)])

    history, _, _ = prepare_transfers(matches, transfers)

    assert len(history) == 1
    assert pd.isna(history.iloc[0]["market_value_at_transfer_eur"])


# Duplicate observations and same-day transfers.


def test_identical_duplicate_transfers_are_removed(matches):
    record = transfer()

    transfers = pd.DataFrame([record, record.copy()])

    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert len(history) == 1
    assert statistics["duplicate_records_removed"] == 1
    assert summary["transfer_count"].sum() == 1


def test_distinct_same_day_transfers_are_preserved(matches):
    transfers = pd.DataFrame(
        [
            transfer(from_club_id=10, to_club_id=20),
            transfer(from_club_id=20, to_club_id=30),
        ]
    )

    history, _, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert len(history) == 2
    assert statistics["duplicate_records_removed"] == 0


# Player-level summaries and missing history.


def test_player_without_transfer_history_is_preserved(
    matches,
    transfers,
):
    _, summary, _ = prepare_transfers(matches, transfers)

    player = summary.set_index("player_id").loc[2]

    assert player["transfer_count"] == 0
    assert player["known_fee_count"] == 0
    assert player["missing_fee_count"] == 0
    assert pd.isna(player["first_transfer_date"])
    assert pd.isna(player["latest_transfer_date"])
    assert pd.isna(player["total_known_transfer_fees_eur"])


def test_player_summary_aggregates_known_fees(matches):
    transfers = pd.DataFrame(
        [
            transfer(date="2025-01-01", fee=10_000_000),
            transfer(date="2025-02-01", fee=None),
            transfer(date="2025-03-01", fee=20_000_000),
            transfer(date="2025-04-01", fee=0),
        ]
    )

    _, summary, _ = prepare_transfers(matches, transfers)

    player = summary.set_index("player_id").loc[1]

    assert player["transfer_count"] == 4
    assert player["known_fee_count"] == 3
    assert player["missing_fee_count"] == 1
    assert player["zero_fee_count"] == 1
    assert player["positive_fee_count"] == 2
    assert player["total_known_transfer_fees_eur"] == 30_000_000
    assert player["highest_known_transfer_fee_eur"] == 20_000_000
    assert player["latest_transfer_fee_eur"] == 0
    assert player["first_transfer_date"] == pd.Timestamp("2025-01-01")
    assert player["latest_transfer_date"] == pd.Timestamp("2025-04-01")


def test_latest_unknown_fee_does_not_fall_back(matches):
    transfers = pd.DataFrame(
        [
            transfer(date="2025-01-01", fee=5_000_000),
            transfer(date="2025-02-01", fee=None),
        ]
    )

    _, summary, _ = prepare_transfers(matches, transfers)

    player = summary.set_index("player_id").loc[1]

    assert pd.isna(player["latest_transfer_fee_eur"])
    assert player["highest_known_transfer_fee_eur"] == 5_000_000
    assert not player["latest_transfer_fee_ambiguous"]


def test_conflicting_latest_fees_are_marked_ambiguous(matches):
    transfers = pd.DataFrame(
        [
            transfer(fee=1_000_000, to_club_id=20),
            transfer(fee=2_000_000, to_club_id=30),
        ]
    )

    history, summary, _ = prepare_transfers(
        matches,
        transfers,
    )

    player = summary.set_index("player_id").loc[1]

    assert len(history) == 2
    assert player["latest_transfer_fee_ambiguous"]
    assert pd.isna(player["latest_transfer_fee_eur"])


def test_agreeing_latest_fees_are_not_ambiguous(matches):
    transfers = pd.DataFrame(
        [
            transfer(fee=1_000_000, to_club_id=20),
            transfer(fee=1_000_000, to_club_id=30),
        ]
    )

    _, summary, _ = prepare_transfers(matches, transfers)

    player = summary.set_index("player_id").loc[1]

    assert not player["latest_transfer_fee_ambiguous"]
    assert player["latest_transfer_fee_eur"] == 1_000_000


def test_known_and_unknown_latest_fees_are_ambiguous(matches):
    transfers = pd.DataFrame(
        [
            transfer(fee=1_000_000, to_club_id=20),
            transfer(fee=None, to_club_id=30),
        ]
    )

    _, summary, _ = prepare_transfers(matches, transfers)

    player = summary.set_index("player_id").loc[1]

    assert player["latest_transfer_fee_ambiguous"]
    assert pd.isna(player["latest_transfer_fee_eur"])


def test_no_eligible_transfer_records(matches):
    transfers = pd.DataFrame([transfer(date="2030-01-01")])

    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    assert history.empty
    assert len(summary) == len(matches)
    assert summary["transfer_count"].eq(0).all()
    assert summary["total_known_transfer_fees_eur"].isna().all()
    assert statistics["retained_transfer_records"] == 0


# Identity integrity and input validation.


def test_identity_review_flags_are_preserved(matches):
    transfers = pd.DataFrame(
        [
            transfer(player_id=1),
            transfer(player_id=2),
        ]
    )

    history, summary, _ = prepare_transfers(
        matches,
        transfers,
    )

    for data in [history, summary]:
        players = data.set_index("player_id")

        assert players.loc[1, "fc26_player_id"] == 1001
        assert players.loc[2, "fc26_player_id"] == 1002
        assert not players.loc[1, "review_required"]
        assert players.loc[2, "review_required"]


@pytest.mark.parametrize(
    "column",
    ["player_id", "fc26_player_id", "review_required"],
)
def test_missing_match_columns_are_rejected(
    matches,
    transfers,
    column,
):
    invalid_matches = matches.drop(columns=[column])

    with pytest.raises(ValueError, match="missing required columns"):
        prepare_transfers(invalid_matches, transfers)


def test_missing_transfer_column_is_rejected(matches, transfers):
    invalid_transfers = transfers.drop(columns=["transfer_fee"])

    with pytest.raises(ValueError, match="missing required columns"):
        prepare_transfers(matches, invalid_transfers)


@pytest.mark.parametrize(
    "column",
    ["player_id", "fc26_player_id"],
)
def test_duplicate_matched_identifiers_are_rejected(
    matches,
    transfers,
    column,
):
    invalid_matches = matches.copy()

    invalid_matches.loc[1, column] = invalid_matches.loc[0, column]

    with pytest.raises(ValueError, match="Duplicate matched identifier"):
        prepare_transfers(invalid_matches, transfers)


def test_invalid_review_flag_is_rejected(matches, transfers):
    invalid_matches = matches.copy()

    invalid_matches["review_required"] = ["invalid", "invalid"]

    with pytest.raises(ValueError, match="review flags"):
        prepare_transfers(invalid_matches, transfers)


def test_output_schemas(matches, transfers):
    history, summary, _ = prepare_transfers(matches, transfers)

    assert history.columns.tolist() == HISTORY_COLUMNS
    assert summary.columns.tolist() == SUMMARY_COLUMNS


def test_validation_detects_future_transfer(matches, transfers):
    history, summary, _ = prepare_transfers(matches, transfers)

    history.loc[0, "transfer_date"] = pd.Timestamp("2030-01-01")

    with pytest.raises(ValueError, match="Future transfer leakage"):
        validate_results(matches, history, summary)


def test_validation_detects_changed_identity(matches, transfers):
    history, summary, _ = prepare_transfers(matches, transfers)

    history.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(ValueError, match="Identity preservation"):
        validate_results(matches, history, summary)


def test_validation_detects_incorrect_transfer_counts(
    matches,
    transfers,
):
    history, summary, _ = prepare_transfers(matches, transfers)

    summary.loc[0, "transfer_count"] = 999

    with pytest.raises(ValueError, match="Total transfer count"):
        validate_results(matches, history, summary)


# Reporting and reproducible file exports.


def test_transfer_report_accounting(matches):
    transfers = pd.DataFrame(
        [
            transfer(player_id=1, fee=0),
            transfer(player_id=1, fee=None, to_club_id=30),
            transfer(player_id=2, date="2030-01-01"),
            transfer(player_id=999),
        ]
    )

    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    report = create_transfer_report(
        matches,
        history,
        summary,
        statistics,
    )

    assert report["raw_transfer_records"] == 4
    assert report["future_transfer_records"] == 1
    assert report["historical_transfer_records"] == 3
    assert report["unmatched_historical_transfer_records"] == 1
    assert report["retained_transfer_records"] == 2
    assert report["players_with_transfer_history"] == 1
    assert report["players_without_transfer_history"] == 1
    assert report["transfer_history_coverage_percent"] == 50.0
    assert report["known_transfer_fees"] == 1
    assert report["missing_transfer_fees"] == 1
    assert report["recorded_zero_fees"] == 1
    assert report["missing_transfer_fee_percent"] == 50.0


def test_report_with_empty_history(matches):
    transfers = pd.DataFrame([transfer(date="2030-01-01")])

    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    report = create_transfer_report(
        matches,
        history,
        summary,
        statistics,
    )

    assert report["transfer_history_coverage_percent"] == 0.0
    assert report["missing_transfer_fee_percent"] == 0.0
    assert report["known_transfer_fee_eur"]["minimum"] is None
    assert report["known_transfer_fee_eur"]["maximum"] is None
    assert report["transfer_date_range"]["earliest"] is None

    # Ensure the report contains valid JSON rather than NaN.
    json.dumps(report, allow_nan=False)


def test_export_results(matches, transfers, tmp_path):
    history, summary, statistics = prepare_transfers(
        matches,
        transfers,
    )

    report = create_transfer_report(
        matches,
        history,
        summary,
        statistics,
    )

    export_results(history, summary, report, tmp_path)

    history_path = tmp_path / "transfer_history.csv"
    summary_path = tmp_path / "transfer_summary.csv"
    report_path = tmp_path / "transfer_report.json"

    assert history_path.exists()
    assert summary_path.exists()
    assert report_path.exists()

    exported_history = pd.read_csv(history_path)
    exported_summary = pd.read_csv(summary_path)

    exported_report = json.loads(report_path.read_text(encoding="utf-8"))

    assert len(exported_history) == len(history)
    assert len(exported_summary) == len(matches)
    assert exported_history.columns.tolist() == HISTORY_COLUMNS
    assert exported_summary.columns.tolist() == SUMMARY_COLUMNS
    assert exported_report == report
