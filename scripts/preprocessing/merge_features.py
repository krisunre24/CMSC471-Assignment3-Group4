"""
Integrate FC26 attributes and processed Transfermarkt player data.

Produces one row per player with an eligible historical market valuation.
Historical performance data can be incorporated when available.

Usage: python scripts/preprocessing/merge_features.py
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

# Project paths and shared historical snapshot.
ROOT = Path(__file__).resolve().parents[2]

INTERMEDIATE_DIR = ROOT / "data/intermediate"

FC26_PATH = ROOT / "data/raw/fc26/FC26_20250921.csv"
MATCH_PATH = INTERMEDIATE_DIR / "matched_players.csv"
VALUATION_PATH = INTERMEDIATE_DIR / "market_valuations.csv"
TRANSFER_PATH = INTERMEDIATE_DIR / "transfer_summary.csv"
PERFORMANCE_PATH = INTERMEDIATE_DIR / "performance_features.csv"

SNAPSHOT_DATE = pd.Timestamp("2025-09-19")
MAX_VALUATION_AGE_DAYS = 180

IDENTITY_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "review_required",
]

FC26_REQUIRED_COLUMNS = [
    "player_id",
    "fifa_update_date",
    "short_name",
    "long_name",
    "player_positions",
    "overall",
    "potential",
    "age",
]

MATCH_REQUIRED_COLUMNS = [
    *IDENTITY_COLUMNS,
    "match_method",
    "transfermarkt_name",
]

VALUATION_REQUIRED_COLUMNS = [
    *IDENTITY_COLUMNS,
    "market_value_in_eur",
    "valuation_date",
    "valuation_age_days",
]

TRANSFER_REQUIRED_COLUMNS = [
    *IDENTITY_COLUMNS,
    "transfer_count",
    "known_fee_count",
    "missing_fee_count",
    "zero_fee_count",
    "positive_fee_count",
    "total_known_transfer_fees_eur",
    "highest_known_transfer_fee_eur",
    "first_transfer_date",
    "latest_transfer_date",
    "latest_transfer_fee_eur",
    "latest_transfer_fee_ambiguous",
]


def validate_table(data, required_columns, unique_columns, label):
    """Validate required columns and unique player identifiers."""
    missing = set(required_columns) - set(data.columns)

    if missing:
        raise ValueError(f"{label} missing required columns: {sorted(missing)}")

    if data.empty:
        raise ValueError(f"{label} contains no records.")

    if data.columns.duplicated().any():
        raise ValueError(f"{label} contains duplicate column names.")

    for column in unique_columns:
        if data[column].isna().any():
            raise ValueError(f"{label} contains missing identifiers: {column}")

        if data[column].duplicated().any():
            raise ValueError(f"{label} contains duplicate identifiers: {column}")

    if (
        "review_required" in data.columns
        and not data["review_required"].isin([True, False]).all()
    ):
        raise ValueError(f"{label} contains invalid review flags.")


def validate_identity_alignment(matches, data, label):
    """Verify that canonical IDs, FC26 IDs and review flags agree."""
    comparison = data[IDENTITY_COLUMNS].merge(
        matches[IDENTITY_COLUMNS],
        on="player_id",
        how="left",
        suffixes=("_input", "_match"),
        indicator=True,
        validate="one_to_one",
    )

    if not comparison["_merge"].eq("both").all():
        raise ValueError(f"{label} contains unmatched player IDs.")

    for column in ["fc26_player_id", "review_required"]:
        consistent = comparison[f"{column}_input"].eq(comparison[f"{column}_match"])

        if not consistent.all():
            raise ValueError(f"{label} identity mismatch: {column}")


def validate_inputs(fc26, matches, valuations, transfers):
    """Validate all four base integration datasets."""
    datasets = [
        (
            fc26,
            FC26_REQUIRED_COLUMNS,
            ["player_id"],
            "FC26",
        ),
        (
            matches,
            MATCH_REQUIRED_COLUMNS,
            ["player_id", "fc26_player_id"],
            "Matched players",
        ),
        (
            valuations,
            VALUATION_REQUIRED_COLUMNS,
            ["player_id", "fc26_player_id"],
            "Market valuations",
        ),
        (
            transfers,
            TRANSFER_REQUIRED_COLUMNS,
            ["player_id", "fc26_player_id"],
            "Transfer summaries",
        ),
    ]

    for data, required, unique, label in datasets:
        validate_table(data, required, unique, label)

    if not matches["fc26_player_id"].isin(fc26["player_id"]).all():
        raise ValueError("Matched FC26 identifiers are missing from FC26.")

    validate_identity_alignment(
        matches,
        valuations,
        "Market valuations",
    )

    validate_identity_alignment(
        matches,
        transfers,
        "Transfer summaries",
    )

    # Transfer preprocessing produces one summary for every match.
    if set(transfers["player_id"]) != set(matches["player_id"]):
        raise ValueError("Transfer summaries do not cover all matched players.")


def validate_snapshot(fc26, valuations, snapshot_date):
    """Verify snapshot alignment and historical valuation eligibility."""
    fc26_dates = pd.to_datetime(
        fc26["fifa_update_date"],
        errors="coerce",
    ).dt.normalize()

    if not fc26_dates.eq(snapshot_date).all():
        raise ValueError("FC26 records do not match the expected snapshot date.")

    valuation_dates = pd.to_datetime(
        valuations["valuation_date"],
        errors="coerce",
    ).dt.normalize()

    valuation_values = pd.to_numeric(
        valuations["market_value_in_eur"],
        errors="coerce",
    )

    if (
        valuation_values.isna().any()
        or not np.isfinite(valuation_values).all()
        or valuation_values.le(0).any()
    ):
        raise ValueError("Invalid eligible market valuations.")

    if valuation_dates.isna().any():
        raise ValueError("Invalid valuation dates.")

    calculated_ages = (snapshot_date - valuation_dates).dt.days

    if not calculated_ages.between(
        0,
        MAX_VALUATION_AGE_DAYS,
    ).all():
        raise ValueError("Valuation dates violate historical eligibility rules.")

    if not calculated_ages.eq(valuations["valuation_age_days"]).all():
        raise ValueError("Valuation age values are inconsistent.")


def merge_unique_columns(base, additional, key, label):
    """Merge one-to-one datasets without silently renaming columns."""
    overlapping = (set(base.columns) & set(additional.columns)) - {key}

    if overlapping:
        raise ValueError(f"{label} contains overlapping columns: {sorted(overlapping)}")

    merged = base.merge(
        additional,
        on=key,
        how="left",
        validate="one_to_one",
    )

    if len(merged) != len(base):
        raise ValueError(f"{label} changed the base player population.")

    return merged


def merge_base_features(fc26, matches, valuations, transfers):
    """Combine eligible identities with player and financial data."""
    # Eligible valuations determine the base player population.
    base = valuations.copy()

    # Identity alignment has already been validated, so redundant
    # identifiers and review flags can safely be removed before joins.
    match_features = matches.drop(columns=["fc26_player_id", "review_required"])

    base = merge_unique_columns(
        base,
        match_features,
        "player_id",
        "Matched player integration",
    )

    # FC26 and Transfermarkt IDs belong to different namespaces.
    fc26_features = fc26.rename(columns={"player_id": "fc26_player_id"})

    # Explicit names distinguish FC26 financial estimates from
    # historical Transfermarkt valuations and recorded transfer fees.
    fc26_features = fc26_features.rename(
        columns={
            "value_eur": "fc26_value_eur",
            "wage_eur": "fc26_wage_eur",
            "release_clause_eur": "fc26_release_clause_eur",
        }
    )

    base = merge_unique_columns(
        base,
        fc26_features,
        "fc26_player_id",
        "FC26 integration",
    )

    transfer_features = transfers.drop(columns=["fc26_player_id", "review_required"])

    base = merge_unique_columns(
        base,
        transfer_features,
        "player_id",
        "Transfer summary integration",
    )

    return base


def merge_performance_features(base, performance):
    """Attach optional player-level historical performance features."""
    validate_table(
        performance,
        ["player_id"],
        ["player_id"],
        "Historical performance",
    )

    if len(performance.columns) == 1:
        raise ValueError("Historical performance contains no feature columns.")

    if "has_performance_data" in performance.columns:
        raise ValueError("Historical performance uses a reserved column name.")

    # Preserve eligible players without performance records.
    # Missing historical observations are not automatically zero.
    merged = merge_unique_columns(
        base,
        performance,
        "player_id",
        "Historical performance integration",
    )

    merged["has_performance_data"] = merged["player_id"].isin(performance["player_id"])

    return merged


def validate_results(merged, valuations):
    """Ensure integration preserves eligible players and their targets."""
    validate_table(
        merged,
        [
            *IDENTITY_COLUMNS,
            "market_value_in_eur",
            "overall",
            "transfer_count",
        ],
        ["player_id", "fc26_player_id"],
        "Merged player features",
    )

    if set(merged["player_id"]) != set(valuations["player_id"]):
        raise ValueError("Merged dataset does not preserve eligible players.")

    validate_identity_alignment(
        valuations,
        merged,
        "Merged player features",
    )

    # Verify that the prediction target was not altered by integration.
    expected = valuations.set_index("player_id")["market_value_in_eur"]

    actual = merged.set_index("player_id")["market_value_in_eur"]

    if not actual.eq(expected.reindex(actual.index)).all():
        raise ValueError("Market valuation targets changed during integration.")

    if merged["overall"].isna().any():
        raise ValueError("Merged players are missing FC26 overall ratings.")

    if merged["transfer_count"].isna().any():
        raise ValueError("Merged players are missing transfer summaries.")


def merge_features(
    fc26,
    matches,
    valuations,
    transfers,
    performance=None,
    snapshot_date=SNAPSHOT_DATE,
):
    """Execute validated base and optional performance integration."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    validate_inputs(fc26, matches, valuations, transfers)
    validate_snapshot(fc26, valuations, snapshot_date)

    merged = merge_base_features(
        fc26,
        matches,
        valuations,
        transfers,
    )

    if performance is not None:
        merged = merge_performance_features(
            merged,
            performance,
        )
    else:
        merged["has_performance_data"] = False

    validate_results(merged, valuations)

    return merged.sort_values("player_id").reset_index(drop=True)


def create_integration_report(
    fc26,
    matches,
    valuations,
    merged,
    performance_included=False,
    snapshot_date=SNAPSHOT_DATE,
):
    """Report player coverage and available feature information."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    unflagged = merged.loc[~merged["review_required"]]
    flagged = merged.loc[merged["review_required"]]

    def coverage(subset):
        """Count how many players in the subset have transfer, fee and performance
        data.
        """
        total = len(subset)
        with_history = int(subset["transfer_count"].gt(0).sum())
        with_known_fees = int(subset["known_fee_count"].gt(0).sum())
        with_performance = int(subset["has_performance_data"].sum())

        return {
            "players": total,
            "players_with_transfer_history": with_history,
            "players_with_known_transfer_fees": with_known_fees,
            "players_with_performance_data": with_performance,
            "transfer_coverage_percent": (
                round(100 * with_history / total, 2) if total else 0.0
            ),
        }

    return {
        "snapshot_date": snapshot_date.strftime("%Y-%m-%d"),
        "original_fc26_players": len(fc26),
        "matched_players": len(matches),
        "eligible_valuation_players": len(valuations),
        "merged_players": len(merged),
        "merged_columns": len(merged.columns),
        "duplicate_player_ids": int(merged["player_id"].duplicated().sum()),
        "duplicate_fc26_player_ids": int(merged["fc26_player_id"].duplicated().sum()),
        "missing_market_valuations": int(merged["market_value_in_eur"].isna().sum()),
        "historical_performance_included": performance_included,
        "all_eligible_players": coverage(merged),
        "unflagged_eligible_players": coverage(unflagged),
        "flagged_eligible_players": coverage(flagged),
    }


def export_results(
    merged,
    report,
    output_dir=INTERMEDIATE_DIR,
):
    """Export the unified player dataset and integration report."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    merged.sort_values("player_id").to_csv(
        output_dir / "merged_features.csv",
        index=False,
    )

    report_path = output_dir / "integration_report.json"

    report_path.write_text(
        json.dumps(report, indent=4, allow_nan=False) + "\n",
        encoding="utf-8",
    )


def main():
    """Load project datasets and execute base player integration."""
    print("Loading player integration datasets...")

    fc26 = pd.read_csv(FC26_PATH, low_memory=False)
    matches = pd.read_csv(MATCH_PATH)
    valuations = pd.read_csv(VALUATION_PATH)
    transfers = pd.read_csv(TRANSFER_PATH)

    print(f"FC26 players: {len(fc26):,}")
    print(f"Matched players: {len(matches):,}")
    print(f"Eligible valuations: {len(valuations):,}")
    print(f"Transfer summaries: {len(transfers):,}")

    # Performance features are optional; run prepare_performance to add them.
    performance = pd.read_csv(PERFORMANCE_PATH) if PERFORMANCE_PATH.exists() else None
    print(f"Performance features found: {performance is not None}")

    print("\nIntegrating base player features...")

    merged = merge_features(
        fc26,
        matches,
        valuations,
        transfers,
        performance=performance,
    )

    report = create_integration_report(
        fc26,
        matches,
        valuations,
        merged,
        performance_included=performance is not None,
    )

    export_results(merged, report)

    print("\nPlayer integration results:")
    print(json.dumps(report, indent=4))

    print("\nOutput files:")
    print(INTERMEDIATE_DIR / "merged_features.csv")
    print(INTERMEDIATE_DIR / "integration_report.json")

    print("\nPlayer integration integrity validation passed.")


if __name__ == "__main__":
    main()
