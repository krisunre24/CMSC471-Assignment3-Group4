"""
Unit tests for historical market valuation preprocessing.

Covers temporal filtering, valuation eligibility, identity integrity,
conflicting observations, reporting, and reproducible exports.

Usage: python -m pytest tests/test_prepare_valuations.py -v
"""

import json

import numpy as np
import pandas as pd
import pytest

from scripts.preprocessing.prepare_valuations import (
    EXCLUSION_COLUMNS,
    OUTPUT_COLUMNS,
    SNAPSHOT_DATE,
    create_valuation_report,
    export_results,
    prepare_valuations,
    validate_results,
)

# ------------------------------------------------------------------
# Reusable synthetic test data
# ------------------------------------------------------------------


def matched_player(player_id=1, review_required=False):
    """Construct a minimal accepted player identity."""
    return {
        "player_id": player_id,
        "fc26_player_id": player_id + 1000,
        "review_required": review_required,
    }


def valuation(
    player_id=1,
    date="2025-09-01",
    value=1_000_000,
):
    """Construct a historical market valuation record."""
    return {
        "player_id": player_id,
        "date": date,
        "market_value_in_eur": value,
    }


@pytest.fixture
def matched_players():
    """Provide a single accepted player identity."""
    return pd.DataFrame([matched_player()])


@pytest.fixture
def valuation_history():
    """Provide a single eligible historical valuation."""
    return pd.DataFrame([valuation()])


# ------------------------------------------------------------------
# Historical valuation selection
# ------------------------------------------------------------------


def test_valid_valuation(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    assert len(eligible) == 1
    assert excluded.empty

    result = eligible.iloc[0]

    assert result["player_id"] == 1
    assert result["fc26_player_id"] == 1001
    assert result["market_value_in_eur"] == 1_000_000
    assert result["valuation_age_days"] == 18


def test_latest_historical_valuation(matched_players):
    history = pd.DataFrame(
        [
            valuation(date="2025-08-01", value=800_000),
            valuation(date="2025-09-01", value=1_000_000),
            valuation(date="2025-07-01", value=600_000),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert excluded.empty
    assert len(eligible) == 1
    assert eligible.iloc[0]["market_value_in_eur"] == 1_000_000


def test_future_valuation_excluded(matched_players):
    history = pd.DataFrame(
        [
            valuation(date="2025-09-01", value=1_000_000),
            valuation(date="2025-09-20", value=2_000_000),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    # The future valuation must not replace the historical value.
    assert excluded.empty
    assert eligible.iloc[0]["market_value_in_eur"] == 1_000_000


def test_snapshot_date_is_inclusive(matched_players):
    history = pd.DataFrame([valuation(date="2025-09-19")])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert excluded.empty
    assert eligible.iloc[0]["valuation_age_days"] == 0


def test_only_future_valuations(matched_players):
    history = pd.DataFrame([valuation(date="2025-10-01")])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert eligible.empty
    assert excluded.iloc[0]["exclusion_reason"] == ("no_historical_valuation")


# ------------------------------------------------------------------
# Valuation eligibility
# ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("age_days", "expected_eligible"),
    [
        (0, True),
        (179, True),
        (180, True),
        (181, False),
        (365, False),
    ],
)
def test_valuation_age_boundary(
    matched_players,
    age_days,
    expected_eligible,
):
    date = SNAPSHOT_DATE - pd.Timedelta(days=age_days)

    history = pd.DataFrame([valuation(date=date)])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    if expected_eligible:
        assert len(eligible) == 1
        assert excluded.empty
        assert eligible.iloc[0]["valuation_age_days"] == age_days
    else:
        assert eligible.empty
        assert excluded.iloc[0]["exclusion_reason"] == ("outdated_valuation")


@pytest.mark.parametrize(
    "invalid_value",
    [0, -100, None, np.inf, -np.inf, "invalid"],
)
def test_invalid_valuations_rejected(
    matched_players,
    invalid_value,
):
    history = pd.DataFrame([valuation(value=invalid_value)])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert eligible.empty
    assert excluded.iloc[0]["exclusion_reason"] == ("invalid_or_nonpositive_valuation")


def test_invalid_latest_value_no_fallback(matched_players):
    history = pd.DataFrame(
        [
            valuation(date="2025-08-01", value=1_000_000),
            valuation(date="2025-09-01", value=0),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    # Do not silently resurrect an older positive valuation.
    assert eligible.empty
    assert excluded.iloc[0]["exclusion_reason"] == ("invalid_or_nonpositive_valuation")


def test_invalid_date(matched_players):
    history = pd.DataFrame([valuation(date="invalid-date")])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert eligible.empty
    assert excluded.iloc[0]["exclusion_reason"] == ("no_historical_valuation")


def test_missing_player_valuation(matched_players):
    history = pd.DataFrame([valuation(player_id=999)])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert eligible.empty
    assert len(excluded) == 1
    assert excluded.iloc[0]["exclusion_reason"] == ("no_historical_valuation")


# ------------------------------------------------------------------
# Duplicate and conflicting valuations
# ------------------------------------------------------------------


def test_identical_duplicate_valuations(matched_players):
    history = pd.DataFrame(
        [
            valuation(),
            valuation(),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert len(eligible) == 1
    assert excluded.empty


def test_conflicting_latest_valuations(matched_players):
    history = pd.DataFrame(
        [
            valuation(value=1_000_000),
            valuation(value=2_000_000),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    # Conflicting values on the same latest date are ambiguous.
    assert eligible.empty
    assert excluded.iloc[0]["exclusion_reason"] == ("conflicting_latest_valuations")


def test_older_conflict_does_not_exclude_player(matched_players):
    history = pd.DataFrame(
        [
            valuation(date="2025-08-01", value=500_000),
            valuation(date="2025-08-01", value=600_000),
            valuation(date="2025-09-01", value=1_000_000),
        ]
    )

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    assert excluded.empty
    assert eligible.iloc[0]["market_value_in_eur"] == 1_000_000


# ------------------------------------------------------------------
# Identity preservation and input validation
# ------------------------------------------------------------------


def test_review_flags_preserved():
    matches = pd.DataFrame(
        [
            matched_player(player_id=1),
            matched_player(player_id=2, review_required=True),
        ]
    )

    history = pd.DataFrame(
        [
            valuation(player_id=1),
            valuation(player_id=2),
        ]
    )

    eligible, excluded = prepare_valuations(
        matches,
        history,
    )

    assert excluded.empty
    assert len(eligible) == 2

    flags = eligible.set_index("player_id")["review_required"]

    assert not flags.loc[1]
    assert flags.loc[2]


@pytest.mark.parametrize(
    "column",
    ["player_id", "fc26_player_id", "review_required"],
)
def test_missing_required_match_column(
    matched_players,
    valuation_history,
    column,
):
    invalid = matched_players.drop(columns=[column])

    with pytest.raises(
        ValueError,
        match="missing required columns",
    ):
        prepare_valuations(
            invalid,
            valuation_history,
        )


def test_missing_required_valuation_column(
    matched_players,
    valuation_history,
):
    invalid = valuation_history.drop(columns=["market_value_in_eur"])

    with pytest.raises(
        ValueError,
        match="missing required columns",
    ):
        prepare_valuations(
            matched_players,
            invalid,
        )


def test_duplicate_matched_ids(
    matched_players,
    valuation_history,
):
    duplicates = pd.concat(
        [matched_players, matched_players],
        ignore_index=True,
    )

    with pytest.raises(
        ValueError,
        match="Duplicate matched identifier",
    ):
        prepare_valuations(
            duplicates,
            valuation_history,
        )


def test_invalid_review_flag(
    matched_players,
    valuation_history,
):
    invalid = matched_players.assign(review_required="unknown")

    with pytest.raises(
        ValueError,
        match="Invalid or missing identity review flags",
    ):
        prepare_valuations(
            invalid,
            valuation_history,
        )


def test_negative_maximum_age(
    matched_players,
    valuation_history,
):
    with pytest.raises(
        ValueError,
        match="Maximum valuation age cannot be negative",
    ):
        prepare_valuations(
            matched_players,
            valuation_history,
            max_age_days=-1,
        )


# ------------------------------------------------------------------
# Output integrity
# ------------------------------------------------------------------


def test_complete_player_accounting():
    matches = pd.DataFrame(
        [
            matched_player(player_id=1),
            matched_player(player_id=2),
            matched_player(player_id=3),
        ]
    )

    history = pd.DataFrame(
        [
            valuation(player_id=1),
            valuation(player_id=2, date="2024-01-01"),
        ]
    )

    eligible, excluded = prepare_valuations(
        matches,
        history,
    )

    eligible_ids = set(eligible["player_id"])
    excluded_ids = set(excluded["player_id"])

    assert eligible_ids == {1}
    assert excluded_ids == {2, 3}
    assert not eligible_ids.intersection(excluded_ids)

    assert eligible_ids.union(excluded_ids) == {1, 2, 3}


def test_output_schema(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    assert list(eligible.columns) == OUTPUT_COLUMNS
    assert list(excluded.columns) == EXCLUSION_COLUMNS


def test_changed_fc26_id_rejected(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    eligible.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(
        ValueError,
        match="FC26 identity mapping changed",
    ):
        validate_results(
            eligible,
            excluded,
            matched_players,
        )


def test_changed_review_flag_rejected(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    eligible.loc[0, "review_required"] = True

    with pytest.raises(
        ValueError,
        match="Identity review flags changed",
    ):
        validate_results(
            eligible,
            excluded,
            matched_players,
        )


def test_future_date_validation(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    eligible.loc[0, "valuation_date"] = pd.Timestamp("2025-09-20")

    with pytest.raises(
        ValueError,
        match="Future valuation leakage detected",
    ):
        validate_results(
            eligible,
            excluded,
            matched_players,
        )


def test_incorrect_valuation_age_rejected(
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    eligible.loc[0, "valuation_age_days"] = 10

    with pytest.raises(
        ValueError,
        match="Incorrect valuation age calculations",
    ):
        validate_results(
            eligible,
            excluded,
            matched_players,
        )


# ------------------------------------------------------------------
# Reporting and reproducible exports
# ------------------------------------------------------------------


def test_valuation_report():
    matches = pd.DataFrame(
        [
            matched_player(player_id=1),
            matched_player(player_id=2, review_required=True),
            matched_player(player_id=3),
        ]
    )

    history = pd.DataFrame(
        [
            valuation(player_id=1),
            valuation(player_id=2),
            valuation(player_id=1, date="2025-10-01"),
        ]
    )

    eligible, excluded = prepare_valuations(
        matches,
        history,
    )

    report = create_valuation_report(
        matches,
        history,
        eligible,
        excluded,
    )

    assert report["matched_players"] == 3
    assert report["eligible_players"] == 2
    assert report["excluded_players"] == 1
    assert report["eligibility_rate_percent"] == 66.67
    assert report["future_valuation_records"] == 1
    assert report["historical_valuation_records"] == 2

    assert report["identity_review"]["flagged_eligible_players"] == 1
    assert report["identity_review"]["unflagged_eligible_players"] == 1

    assert report["exclusions_by_reason"] == {
        "no_historical_valuation": 1,
    }


def test_empty_eligible_report(matched_players):
    history = pd.DataFrame([valuation(date="2024-01-01")])

    eligible, excluded = prepare_valuations(
        matched_players,
        history,
    )

    report = create_valuation_report(
        matched_players,
        history,
        eligible,
        excluded,
    )

    assert report["eligible_players"] == 0
    assert report["market_value_eur"]["median"] is None
    assert report["valuation_age_days"]["mean"] is None

    # Reports must remain valid JSON even with no eligible players.
    json.dumps(report, allow_nan=False)


def test_export_results(
    tmp_path,
    matched_players,
    valuation_history,
):
    eligible, excluded = prepare_valuations(
        matched_players,
        valuation_history,
    )

    report = create_valuation_report(
        matched_players,
        valuation_history,
        eligible,
        excluded,
    )

    # Temporary paths prevent overwriting real project data.
    export_results(
        eligible,
        excluded,
        report,
        tmp_path,
    )

    assert {path.name for path in tmp_path.iterdir()} == {
        "market_valuations.csv",
        "excluded_valuations.csv",
        "valuation_report.json",
    }

    exported = pd.read_csv(tmp_path / "market_valuations.csv")

    assert len(exported) == 1
    assert exported.iloc[0]["player_id"] == 1
    assert exported.iloc[0]["market_value_in_eur"] == 1_000_000
    assert exported.iloc[0]["valuation_date"] == "2025-09-01"

    exported_report = json.loads(
        (tmp_path / "valuation_report.json").read_text(encoding="utf-8")
    )

    assert exported_report == report
