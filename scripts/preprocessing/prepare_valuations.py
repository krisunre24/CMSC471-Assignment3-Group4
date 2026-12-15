"""
Prepare historical Transfermarkt market valuations for matched FC26 players.

Selects the latest valuation available at the FC26 snapshot date,
checks valuation eligibility, and exports reproducible results.

Usage: python scripts/preprocessing/prepare_valuations.py
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

# Project paths and historical eligibility requirements.
ROOT = Path(__file__).resolve().parents[2]

MATCH_PATH = ROOT / "data/intermediate/matched_players.csv"
VALUATION_PATH = ROOT / "data/raw/transfermarkt/player_valuations.csv"
OUTPUT_DIR = ROOT / "data/intermediate"

SNAPSHOT_DATE = pd.Timestamp("2025-09-19")
MAX_VALUATION_AGE_DAYS = 180

MATCH_REQUIRED_COLUMNS = {
    "player_id",
    "fc26_player_id",
    "review_required",
}

VALUATION_REQUIRED_COLUMNS = {
    "player_id",
    "date",
    "market_value_in_eur",
}

OUTPUT_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "market_value_in_eur",
    "valuation_date",
    "valuation_age_days",
    "review_required",
]

EXCLUSION_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "review_required",
    "market_value_in_eur",
    "valuation_date",
    "valuation_age_days",
    "exclusion_reason",
]


def validate_inputs(matches, valuations):
    """Check required columns and player identifier integrity."""
    datasets = [
        (
            matches,
            MATCH_REQUIRED_COLUMNS,
            "Matched players",
        ),
        (
            valuations,
            VALUATION_REQUIRED_COLUMNS,
            "Historical valuations",
        ),
    ]

    for data, required, label in datasets:
        missing = required - set(data.columns)

        if missing:
            raise ValueError(f"{label} missing required columns: {sorted(missing)}")

        if data.empty:
            raise ValueError(f"{label} contains no records.")

        if data["player_id"].isna().any():
            raise ValueError(f"{label} contains missing player IDs.")

    # Matching results must preserve one-to-one identities.
    for column in ["player_id", "fc26_player_id"]:
        if matches[column].isna().any():
            raise ValueError(f"Missing matched identifier: {column}")

        if matches[column].duplicated().any():
            raise ValueError(f"Duplicate matched identifier: {column}")

    if not matches["review_required"].isin([True, False]).all():
        raise ValueError("Invalid or missing identity review flags.")


def prepare_valuation_history(valuations):
    """Standardize dates and monetary values."""
    history = valuations[
        [
            "player_id",
            "date",
            "market_value_in_eur",
        ]
    ].copy()

    history["date"] = pd.to_datetime(
        history["date"],
        errors="coerce",
    ).dt.normalize()

    history["market_value_in_eur"] = pd.to_numeric(
        history["market_value_in_eur"],
        errors="coerce",
    )

    # Infinite values are invalid monetary observations.
    history["market_value_in_eur"] = history["market_value_in_eur"].replace(
        [np.inf, -np.inf], np.nan
    )

    return history


def select_latest_valuations(
    history,
    snapshot_date=SNAPSHOT_DATE,
):
    """Select each player's latest historical valuation."""
    # Future records must never influence snapshot valuations.
    historical = history.loc[
        history["date"].notna() & (history["date"] <= snapshot_date)
    ].copy()

    # Identical repeated observations contain no new information.
    historical = historical.drop_duplicates(
        subset=[
            "player_id",
            "date",
            "market_value_in_eur",
        ]
    )

    latest_dates = historical.groupby("player_id")["date"].transform("max")

    latest = historical.loc[historical["date"] == latest_dates].copy()

    # Different valuations on the same latest date cannot
    # be resolved reliably without additional information.
    conflicting_ids = set(
        latest.loc[
            latest["player_id"].duplicated(keep=False),
            "player_id",
        ]
    )

    latest = latest.loc[~latest["player_id"].isin(conflicting_ids)].copy()

    latest = latest.rename(columns={"date": "valuation_date"})

    return latest, conflicting_ids


def classify_valuations(
    matches,
    latest,
    conflicting_ids,
    snapshot_date=SNAPSHOT_DATE,
    max_age_days=MAX_VALUATION_AGE_DAYS,
):
    """Separate eligible valuations from excluded records."""
    if max_age_days < 0:
        raise ValueError("Maximum valuation age cannot be negative.")

    # A left join preserves every accepted player identity,
    # including players without historical valuations.
    combined = matches[
        [
            "player_id",
            "fc26_player_id",
            "review_required",
        ]
    ].merge(
        latest,
        on="player_id",
        how="left",
        validate="one_to_one",
    )

    combined["valuation_age_days"] = (
        snapshot_date - combined["valuation_date"]
    ).dt.days.astype("Int64")

    combined["exclusion_reason"] = ""

    conflict_mask = combined["player_id"].isin(conflicting_ids)

    combined.loc[
        conflict_mask,
        "exclusion_reason",
    ] = "conflicting_latest_valuations"

    # Apply exclusion rules in priority order so every
    # excluded player receives one primary explanation.
    missing_date = (
        combined["exclusion_reason"].eq("") & combined["valuation_date"].isna()
    )

    combined.loc[
        missing_date,
        "exclusion_reason",
    ] = "no_historical_valuation"

    invalid_value = combined["exclusion_reason"].eq("") & (
        combined["market_value_in_eur"].isna() | combined["market_value_in_eur"].le(0)
    )

    combined.loc[
        invalid_value,
        "exclusion_reason",
    ] = "invalid_or_nonpositive_valuation"

    stale_value = combined["exclusion_reason"].eq("") & combined[
        "valuation_age_days"
    ].gt(max_age_days)

    combined.loc[
        stale_value,
        "exclusion_reason",
    ] = "outdated_valuation"

    eligible_mask = combined["exclusion_reason"].eq("")

    eligible = combined.loc[
        eligible_mask,
        OUTPUT_COLUMNS,
    ].copy()

    excluded = combined.loc[
        ~eligible_mask,
        EXCLUSION_COLUMNS,
    ].copy()

    return eligible, excluded


def validate_results(
    eligible,
    excluded,
    matches,
    snapshot_date=SNAPSHOT_DATE,
    max_age_days=MAX_VALUATION_AGE_DAYS,
):
    """Verify eligibility rules and complete player accounting."""
    for data in [eligible, excluded]:
        for column in ["player_id", "fc26_player_id"]:
            if data[column].duplicated().any():
                raise ValueError(f"Duplicate output identifier: {column}")

    eligible_ids = set(eligible["player_id"])
    excluded_ids = set(excluded["player_id"])
    original_ids = set(matches["player_id"])

    if eligible_ids & excluded_ids:
        raise ValueError("Eligible and excluded player IDs overlap.")

    if eligible_ids | excluded_ids != original_ids:
        raise ValueError("Player accounting validation failed.")

    # Verify that canonical IDs, FC26 IDs, and review flags
    # remain consistent with the original matching results.
    output_identities = pd.concat(
        [
            eligible[MATCH_REQUIRED_COLUMNS_LIST],
            excluded[MATCH_REQUIRED_COLUMNS_LIST],
        ],
        ignore_index=True,
    )

    identity_check = output_identities.merge(
        matches[MATCH_REQUIRED_COLUMNS_LIST],
        on="player_id",
        suffixes=("_output", "_source"),
        validate="one_to_one",
    )

    if (
        not identity_check["fc26_player_id_output"]
        .eq(identity_check["fc26_player_id_source"])
        .all()
    ):
        raise ValueError("FC26 identity mapping changed.")

    if (
        not identity_check["review_required_output"]
        .eq(identity_check["review_required_source"])
        .all()
    ):
        raise ValueError("Identity review flags changed.")

    values = eligible["market_value_in_eur"]

    if values.isna().any() or not np.isfinite(values).all() or values.le(0).any():
        raise ValueError("Eligible records contain invalid valuations.")

    dates = eligible["valuation_date"]

    if dates.isna().any():
        raise ValueError("Eligible records contain missing dates.")

    if dates.gt(snapshot_date).any():
        raise ValueError("Future valuation leakage detected.")

    ages = eligible["valuation_age_days"]

    if ages.isna().any() or ages.lt(0).any() or ages.gt(max_age_days).any():
        raise ValueError("Eligible records violate valuation age limits.")

    expected_ages = (snapshot_date - dates).dt.days

    if not ages.eq(expected_ages).all():
        raise ValueError("Incorrect valuation age calculations.")

    if excluded["exclusion_reason"].eq("").any():
        raise ValueError("Excluded records require an explanation.")


# Stable column order for identity integrity comparisons.
MATCH_REQUIRED_COLUMNS_LIST = [
    "player_id",
    "fc26_player_id",
    "review_required",
]


def prepare_valuations(
    matches,
    valuations,
    snapshot_date=SNAPSHOT_DATE,
    max_age_days=MAX_VALUATION_AGE_DAYS,
):
    """Run the historical valuation preprocessing pipeline."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    validate_inputs(matches, valuations)

    history = prepare_valuation_history(valuations)

    latest, conflicting_ids = select_latest_valuations(
        history,
        snapshot_date,
    )

    eligible, excluded = classify_valuations(
        matches,
        latest,
        conflicting_ids,
        snapshot_date,
        max_age_days,
    )

    validate_results(
        eligible,
        excluded,
        matches,
        snapshot_date,
        max_age_days,
    )

    return eligible, excluded


def create_valuation_report(
    matches,
    valuations,
    eligible,
    excluded,
    snapshot_date=SNAPSHOT_DATE,
    max_age_days=MAX_VALUATION_AGE_DAYS,
):
    """Summarize coverage, exclusions, and valuation quality."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    history = prepare_valuation_history(valuations)

    total_matches = len(matches)
    eligible_count = len(eligible)

    flagged_total = int(matches["review_required"].sum())

    flagged_eligible = int(eligible["review_required"].sum())

    unflagged_total = total_matches - flagged_total
    unflagged_eligible = eligible_count - flagged_eligible

    def percentage(numerator, denominator):
        """Percentage rounded to two decimals, or 0.0 when the denominator is zero."""
        if denominator == 0:
            return 0.0

        return round(
            100 * numerator / denominator,
            2,
        )

    def summarize_numeric(series):
        """Minimum, median, mean and maximum of a series; all None when it is empty."""
        # Empty datasets must still produce valid JSON.
        if series.empty:
            return {
                "minimum": None,
                "median": None,
                "mean": None,
                "maximum": None,
            }

        return {
            "minimum": float(series.min()),
            "median": float(series.median()),
            "mean": round(float(series.mean()), 2),
            "maximum": float(series.max()),
        }

    return {
        "snapshot_date": snapshot_date.strftime("%Y-%m-%d"),
        "maximum_valuation_age_days": max_age_days,
        "raw_valuation_records": len(history),
        "invalid_valuation_dates": int(history["date"].isna().sum()),
        "future_valuation_records": int(history["date"].gt(snapshot_date).sum()),
        "historical_valuation_records": int(history["date"].le(snapshot_date).sum()),
        "matched_players": total_matches,
        "eligible_players": eligible_count,
        "excluded_players": len(excluded),
        "eligibility_rate_percent": percentage(
            eligible_count,
            total_matches,
        ),
        "exclusions_by_reason": {
            str(reason): int(count)
            for reason, count in excluded["exclusion_reason"].value_counts().items()
        },
        "identity_review": {
            "flagged_matched_players": flagged_total,
            "flagged_eligible_players": flagged_eligible,
            "flagged_eligibility_percent": percentage(
                flagged_eligible,
                flagged_total,
            ),
            "unflagged_matched_players": unflagged_total,
            "unflagged_eligible_players": unflagged_eligible,
            "unflagged_eligibility_percent": percentage(
                unflagged_eligible,
                unflagged_total,
            ),
        },
        "market_value_eur": summarize_numeric(eligible["market_value_in_eur"]),
        "valuation_age_days": summarize_numeric(eligible["valuation_age_days"]),
    }


def export_results(
    eligible,
    excluded,
    report,
    output_dir=OUTPUT_DIR,
):
    """Export deterministic intermediate files and report."""
    output_dir = Path(output_dir)

    output_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    eligible.sort_values("player_id").to_csv(
        output_dir / "market_valuations.csv",
        index=False,
        date_format="%Y-%m-%d",
    )

    excluded.sort_values("player_id").to_csv(
        output_dir / "excluded_valuations.csv",
        index=False,
        date_format="%Y-%m-%d",
    )

    report_path = output_dir / "valuation_report.json"

    report_path.write_text(
        json.dumps(
            report,
            indent=4,
            allow_nan=False,
        )
        + "\n",
        encoding="utf-8",
    )


def main():
    """Load project data, process valuations, and export results."""
    print("Loading matched players and valuation history...")

    matches = pd.read_csv(MATCH_PATH)

    valuations = pd.read_csv(
        VALUATION_PATH,
        usecols=sorted(VALUATION_REQUIRED_COLUMNS),
        low_memory=False,
    )

    print(f"Matched players: {len(matches):,}")
    print(f"Raw valuation records: {len(valuations):,}")

    print(f"Snapshot date: {SNAPSHOT_DATE.strftime('%Y-%m-%d')}")

    print(f"Maximum valuation age: {MAX_VALUATION_AGE_DAYS} days")

    print("\nPreparing historical market valuations...")

    eligible, excluded = prepare_valuations(
        matches,
        valuations,
    )

    report = create_valuation_report(
        matches,
        valuations,
        eligible,
        excluded,
    )

    export_results(
        eligible,
        excluded,
        report,
    )

    print("\nValuation preprocessing results:")
    print(json.dumps(report, indent=4))

    print("\nOutput files:")

    for filename in [
        "market_valuations.csv",
        "excluded_valuations.csv",
        "valuation_report.json",
    ]:
        print(OUTPUT_DIR / filename)

    print("\nValuation integrity validation passed.")


if __name__ == "__main__":
    main()
