"""
Tests for player data integration.

Covers identifier alignment, population preservation, snapshot
validation, optional performance integration, and output exports.

Usage: python -m pytest tests/test_merge_features.py -q
"""

import json

import pandas as pd
import pytest

from scripts.preprocessing.merge_features import (
    create_integration_report,
    export_results,
    merge_features,
    validate_results,
)


@pytest.fixture
def datasets():
    """Create small datasets with separate FC26 and Transfermarkt IDs."""

    fc26 = pd.DataFrame(
        {
            "player_id": [1001, 1002, 1003],
            "fifa_update_date": ["2025-09-19"] * 3,
            "short_name": ["Player A", "Player B", "Player C"],
            "long_name": ["Player A", "Player B", "Player C"],
            "player_positions": ["CM", "ST", "CB"],
            "overall": [80, 85, 75],
            "potential": [85, 90, 80],
            "age": [24, 26, 23],
            "value_eur": [10_000_000, 20_000_000, 5_000_000],
            "wage_eur": [30_000, 50_000, 15_000],
            "release_clause_eur": [
                15_000_000,
                30_000_000,
                8_000_000,
            ],
            "pace": [75, 85, None],
            "cm": ["80+2", "70+1", "65+1"],
        }
    )

    matches = pd.DataFrame(
        {
            "player_id": [1, 2, 3],
            "fc26_player_id": [1001, 1002, 1003],
            "review_required": [False, True, False],
            "match_method": ["exact", "strong_alias", "exact"],
            "transfermarkt_name": [
                "Player A",
                "Player B",
                "Player C",
            ],
        }
    )

    # Player 3 has a matched identity but no eligible valuation.
    valuations = pd.DataFrame(
        {
            "player_id": [1, 2],
            "fc26_player_id": [1001, 1002],
            "review_required": [False, True],
            "market_value_in_eur": [12_000_000, 25_000_000],
            "valuation_date": ["2025-09-01", "2025-09-19"],
            "valuation_age_days": [18, 0],
        }
    )

    transfers = pd.DataFrame(
        {
            "player_id": [1, 2, 3],
            "fc26_player_id": [1001, 1002, 1003],
            "review_required": [False, True, False],
            "transfer_count": [2, 1, 0],
            "known_fee_count": [1, 0, 0],
            "missing_fee_count": [1, 1, 0],
            "zero_fee_count": [0, 0, 0],
            "positive_fee_count": [1, 0, 0],
            "total_known_transfer_fees_eur": [
                5_000_000,
                None,
                None,
            ],
            "highest_known_transfer_fee_eur": [
                5_000_000,
                None,
                None,
            ],
            "first_transfer_date": [
                "2020-07-01",
                "2022-07-01",
                None,
            ],
            "latest_transfer_date": [
                "2024-07-01",
                "2022-07-01",
                None,
            ],
            "latest_transfer_fee_eur": [
                5_000_000,
                None,
                None,
            ],
            "latest_transfer_fee_ambiguous": [
                False,
                False,
                False,
            ],
        }
    )

    return fc26, matches, valuations, transfers


# Base integration and population preservation.


def test_base_integration_preserves_eligible_players(datasets):
    merged = merge_features(*datasets)

    assert len(merged) == 2
    assert merged["player_id"].tolist() == [1, 2]
    assert merged["fc26_player_id"].tolist() == [1001, 1002]
    assert merged["player_id"].is_unique
    assert merged["fc26_player_id"].is_unique


def test_correct_player_attributes_are_joined(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert merged.loc[1, "overall"] == 80
    assert merged.loc[2, "overall"] == 85
    assert merged.loc[1, "player_positions"] == "CM"
    assert merged.loc[2, "player_positions"] == "ST"
    assert merged.loc[1, "transfer_count"] == 2
    assert merged.loc[2, "transfer_count"] == 1


def test_market_valuation_targets_are_preserved(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert merged.loc[1, "market_value_in_eur"] == 12_000_000
    assert merged.loc[2, "market_value_in_eur"] == 25_000_000


def test_fc26_financial_columns_are_renamed(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert merged.loc[1, "fc26_value_eur"] == 10_000_000
    assert merged.loc[1, "fc26_wage_eur"] == 30_000
    assert merged.loc[1, "fc26_release_clause_eur"] == 15_000_000

    assert "value_eur" not in merged.columns
    assert "wage_eur" not in merged.columns
    assert "release_clause_eur" not in merged.columns


def test_review_flags_are_preserved(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert not merged.loc[1, "review_required"]
    assert merged.loc[2, "review_required"]


def test_missing_financial_information_is_preserved(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert pd.isna(merged.loc[2, "total_known_transfer_fees_eur"])
    assert pd.isna(merged.loc[2, "latest_transfer_fee_eur"])


def test_position_rating_strings_are_preserved(datasets):
    merged = merge_features(*datasets).set_index("player_id")

    assert merged.loc[1, "cm"] == "80+2"
    assert merged.loc[2, "cm"] == "70+1"


# Input validation and identifier integrity.


@pytest.mark.parametrize("table_index", [0, 1, 2, 3])
def test_duplicate_player_ids_are_rejected(
    datasets,
    table_index,
):
    tables = list(datasets)

    tables[table_index] = pd.concat(
        [
            tables[table_index],
            tables[table_index].iloc[[0]],
        ],
        ignore_index=True,
    )

    with pytest.raises(ValueError, match="duplicate identifiers"):
        merge_features(*tables)


def test_missing_required_column_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    fc26 = fc26.drop(columns=["overall"])

    with pytest.raises(ValueError, match="missing required columns"):
        merge_features(fc26, matches, valuations, transfers)


def test_missing_identifier_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    matches["player_id"] = matches["player_id"].astype(float)
    matches.loc[0, "player_id"] = float("nan")

    with pytest.raises(ValueError, match="missing identifiers"):
        merge_features(fc26, matches, valuations, transfers)


def test_missing_fc26_match_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    matches.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(
        ValueError,
        match="Matched FC26 identifiers are missing",
    ):
        merge_features(fc26, matches, valuations, transfers)


def test_valuation_identity_mismatch_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    valuations.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(ValueError, match="identity mismatch"):
        merge_features(fc26, matches, valuations, transfers)


def test_transfer_review_mismatch_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    transfers.loc[0, "review_required"] = True

    with pytest.raises(ValueError, match="identity mismatch"):
        merge_features(fc26, matches, valuations, transfers)


def test_missing_transfer_summary_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    transfers = transfers.iloc[:2].copy()

    with pytest.raises(
        ValueError,
        match="do not cover all matched players",
    ):
        merge_features(fc26, matches, valuations, transfers)


# Temporal consistency and valuation eligibility.


def test_incorrect_fc26_snapshot_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    fc26.loc[0, "fifa_update_date"] = "2025-09-20"

    with pytest.raises(ValueError, match="expected snapshot date"):
        merge_features(fc26, matches, valuations, transfers)


@pytest.mark.parametrize(
    "date",
    ["2025-09-20", "2024-01-01"],
)
def test_ineligible_valuation_dates_are_rejected(
    datasets,
    date,
):
    fc26, matches, valuations, transfers = datasets

    valuations.loc[0, "valuation_date"] = date

    with pytest.raises(
        ValueError,
        match="historical eligibility rules",
    ):
        merge_features(fc26, matches, valuations, transfers)


def test_incorrect_valuation_age_is_rejected(datasets):
    fc26, matches, valuations, transfers = datasets

    valuations.loc[0, "valuation_age_days"] = 100

    with pytest.raises(ValueError, match="age values are inconsistent"):
        merge_features(fc26, matches, valuations, transfers)


@pytest.mark.parametrize("value", [0, -100, float("inf")])
def test_invalid_market_valuation_is_rejected(datasets, value):
    fc26, matches, valuations, transfers = datasets

    valuations["market_value_in_eur"] = valuations["market_value_in_eur"].astype(float)

    valuations.loc[0, "market_value_in_eur"] = value

    with pytest.raises(ValueError, match="Invalid eligible market"):
        merge_features(fc26, matches, valuations, transfers)


# Optional historical performance integration.


def test_base_integration_without_performance(datasets):
    merged = merge_features(*datasets)

    assert not merged["has_performance_data"].any()


def test_optional_performance_integration(datasets):
    performance = pd.DataFrame(
        {
            "player_id": [1, 3],
            "minutes_played": [1800, 900],
            "goals": [5, 1],
        }
    )

    merged = merge_features(
        *datasets,
        performance=performance,
    ).set_index("player_id")

    assert len(merged) == 2
    assert merged.loc[1, "minutes_played"] == 1800
    assert merged.loc[1, "goals"] == 5
    assert merged.loc[1, "has_performance_data"]

    # Missing historical observations must not become zero.
    assert pd.isna(merged.loc[2, "minutes_played"])
    assert not merged.loc[2, "has_performance_data"]


def test_duplicate_performance_ids_are_rejected(datasets):
    performance = pd.DataFrame(
        {
            "player_id": [1, 1],
            "minutes_played": [900, 1800],
        }
    )

    with pytest.raises(ValueError, match="duplicate identifiers"):
        merge_features(*datasets, performance=performance)


def test_overlapping_performance_columns_are_rejected(datasets):
    performance = pd.DataFrame(
        {
            "player_id": [1],
            "overall": [90],
        }
    )

    with pytest.raises(ValueError, match="overlapping columns"):
        merge_features(*datasets, performance=performance)


# Output integrity and reproducible exports.


def test_validation_detects_changed_market_target(datasets):
    _, _, valuations, _ = datasets

    merged = merge_features(*datasets)

    merged.loc[0, "market_value_in_eur"] = 999

    with pytest.raises(
        ValueError,
        match="targets changed during integration",
    ):
        validate_results(merged, valuations)


def test_integration_report(datasets):
    fc26, matches, valuations, _ = datasets

    merged = merge_features(*datasets)

    report = create_integration_report(
        fc26,
        matches,
        valuations,
        merged,
    )

    assert report["original_fc26_players"] == 3
    assert report["matched_players"] == 3
    assert report["eligible_valuation_players"] == 2
    assert report["merged_players"] == 2
    assert report["duplicate_player_ids"] == 0
    assert report["missing_market_valuations"] == 0
    assert not report["historical_performance_included"]

    assert report["all_eligible_players"]["players"] == 2
    assert report["unflagged_eligible_players"]["players"] == 1
    assert report["flagged_eligible_players"]["players"] == 1

    assert report["all_eligible_players"]["transfer_coverage_percent"] == 100.0

    json.dumps(report, allow_nan=False)


def test_export_results(datasets, tmp_path):
    fc26, matches, valuations, _ = datasets

    merged = merge_features(*datasets)

    report = create_integration_report(
        fc26,
        matches,
        valuations,
        merged,
    )

    export_results(merged, report, tmp_path)

    csv_path = tmp_path / "merged_features.csv"
    report_path = tmp_path / "integration_report.json"

    assert csv_path.exists()
    assert report_path.exists()

    exported = pd.read_csv(csv_path)

    assert len(exported) == len(merged)
    assert exported.columns.tolist() == merged.columns.tolist()
    assert exported["player_id"].tolist() == [1, 2]

    exported_report = json.loads(report_path.read_text(encoding="utf-8"))

    assert exported_report == report
