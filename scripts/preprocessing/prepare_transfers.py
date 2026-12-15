"""
Prepare historical Transfermarkt transfer records for matched players.

Filters transfers to the FC26 snapshot date, preserves missing fees,
and produces individual transfer histories and player-level summaries.

Usage: python scripts/preprocessing/prepare_transfers.py
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

# Project paths and historical cutoff.
ROOT = Path(__file__).resolve().parents[2]

MATCH_PATH = ROOT / "data/intermediate/matched_players.csv"
TRANSFER_PATH = ROOT / "data/raw/transfermarkt/transfers.csv"
OUTPUT_DIR = ROOT / "data/intermediate"

SNAPSHOT_DATE = pd.Timestamp("2025-09-19")

MATCH_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "review_required",
]

TRANSFER_COLUMNS = [
    "player_id",
    "transfer_date",
    "transfer_season",
    "from_club_id",
    "to_club_id",
    "from_club_name",
    "to_club_name",
    "transfer_fee",
    "market_value_in_eur",
    "player_name",
]

HISTORY_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "player_name",
    "transfer_date",
    "transfer_season",
    "from_club_id",
    "to_club_id",
    "from_club_name",
    "to_club_name",
    "transfer_fee_eur",
    "market_value_at_transfer_eur",
    "review_required",
]

SUMMARY_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "review_required",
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


def validate_inputs(matches, transfers):
    """Check required columns and identifier integrity."""
    datasets = [
        (matches, MATCH_COLUMNS, "Matched players"),
        (transfers, TRANSFER_COLUMNS, "Transfer history"),
    ]

    for data, required, label in datasets:
        missing = set(required) - set(data.columns)

        if missing:
            raise ValueError(f"{label} missing required columns: {sorted(missing)}")

        if data.empty:
            raise ValueError(f"{label} contains no records.")

        if data["player_id"].isna().any():
            raise ValueError(f"{label} contains missing player IDs.")

    # Accepted identities must remain one-to-one.
    for column in ["player_id", "fc26_player_id"]:
        if matches[column].isna().any():
            raise ValueError(f"Missing matched identifier: {column}")

        if matches[column].duplicated().any():
            raise ValueError(f"Duplicate matched identifier: {column}")

    if not matches["review_required"].isin([True, False]).all():
        raise ValueError("Invalid or missing identity review flags.")


def clean_monetary_values(values):
    """Convert monetary values to nonnegative finite numbers."""
    cleaned = pd.to_numeric(values, errors="coerce")

    cleaned = cleaned.replace(
        [np.inf, -np.inf],
        np.nan,
    )

    # Zero is a recorded amount, not a missing value.
    return cleaned.where(cleaned.ge(0))


def standardize_transfers(transfers):
    """Normalize transfer dates and monetary columns."""
    history = transfers[TRANSFER_COLUMNS].copy()

    history["transfer_date"] = pd.to_datetime(
        history["transfer_date"],
        errors="coerce",
    ).dt.normalize()

    history["transfer_fee"] = clean_monetary_values(history["transfer_fee"])

    history["market_value_in_eur"] = clean_monetary_values(
        history["market_value_in_eur"]
    )

    # Distinguish historical transfer fees from market estimates.
    history = history.rename(
        columns={
            "transfer_fee": "transfer_fee_eur",
            "market_value_in_eur": ("market_value_at_transfer_eur"),
        }
    )

    return history


def select_transfer_history(
    matches,
    transfers,
    snapshot_date=SNAPSHOT_DATE,
):
    """Select historical transfers belonging to matched players."""
    history = standardize_transfers(transfers)

    valid_dates = history["transfer_date"].notna()

    historical_dates = valid_dates & history["transfer_date"].le(snapshot_date)

    historical = history.loc[historical_dates].copy()

    matched_history = historical.loc[
        historical["player_id"].isin(matches["player_id"])
    ].copy()

    records_before_deduplication = len(matched_history)

    # Remove identical observations without collapsing distinct
    # transfers that happen to occur on the same date.
    matched_history = matched_history.drop_duplicates()

    duplicate_records_removed = records_before_deduplication - len(matched_history)

    # Each transfer belongs to one canonical matched identity.
    matched_history = matched_history.merge(
        matches[MATCH_COLUMNS],
        on="player_id",
        how="inner",
        validate="many_to_one",
    )

    matched_history = matched_history[HISTORY_COLUMNS]

    statistics = {
        "raw_transfer_records": len(history),
        "invalid_transfer_dates": int((~valid_dates).sum()),
        "future_transfer_records": int(
            history["transfer_date"].gt(snapshot_date).sum()
        ),
        "historical_transfer_records": len(historical),
        "unmatched_historical_transfer_records": (
            len(historical) - records_before_deduplication
        ),
        "matched_records_before_deduplication": (records_before_deduplication),
        "duplicate_records_removed": (duplicate_records_removed),
        "retained_transfer_records": len(matched_history),
    }

    return matched_history, statistics


def summarize_latest_transfer_fees(history):
    """Identify latest recorded fees without arbitrary tie-breaking."""
    latest_dates = history.groupby("player_id")["transfer_date"].transform("max")

    latest_records = history.loc[history["transfer_date"].eq(latest_dates)]

    latest_summaries = []

    for player_id, records in latest_records.groupby("player_id"):
        fees = records["transfer_fee_eur"]

        # Multiple distinct transfers may occur on the latest date.
        # Only report a fee when the recorded amounts agree.
        distinct_fees = fees.drop_duplicates()

        ambiguous = len(distinct_fees) > 1

        latest_fee = np.nan if ambiguous else distinct_fees.iloc[0]

        latest_summaries.append(
            {
                "player_id": player_id,
                "latest_transfer_fee_eur": latest_fee,
                "latest_transfer_fee_ambiguous": ambiguous,
            }
        )

    return pd.DataFrame(
        latest_summaries,
        columns=[
            "player_id",
            "latest_transfer_fee_eur",
            "latest_transfer_fee_ambiguous",
        ],
    )


def summarize_player_transfers(matches, history):
    """Build one transfer summary per accepted player identity."""
    working = history.copy()

    working["known_fee"] = working["transfer_fee_eur"].notna()

    working["missing_fee"] = working["transfer_fee_eur"].isna()

    working["zero_fee"] = working["transfer_fee_eur"].eq(0)

    working["positive_fee"] = working["transfer_fee_eur"].gt(0)

    grouped = working.groupby("player_id")

    aggregates = grouped.agg(
        transfer_count=("transfer_date", "size"),
        known_fee_count=("known_fee", "sum"),
        missing_fee_count=("missing_fee", "sum"),
        zero_fee_count=("zero_fee", "sum"),
        positive_fee_count=("positive_fee", "sum"),
        highest_known_transfer_fee_eur=(
            "transfer_fee_eur",
            "max",
        ),
        first_transfer_date=("transfer_date", "min"),
        latest_transfer_date=("transfer_date", "max"),
    )

    # min_count=1 prevents an entirely unknown fee history
    # from incorrectly appearing to have a total cost of zero.
    aggregates["total_known_transfer_fees_eur"] = grouped["transfer_fee_eur"].sum(
        min_count=1
    )

    aggregates = aggregates.reset_index()

    latest_fees = summarize_latest_transfer_fees(history)

    aggregates = aggregates.merge(
        latest_fees,
        on="player_id",
        how="left",
        validate="one_to_one",
    )

    # Preserve players without recorded transfers.
    summary = matches[MATCH_COLUMNS].merge(
        aggregates,
        on="player_id",
        how="left",
        validate="one_to_one",
    )

    count_columns = [
        "transfer_count",
        "known_fee_count",
        "missing_fee_count",
        "zero_fee_count",
        "positive_fee_count",
    ]

    for column in count_columns:
        summary[column] = summary[column].fillna(0).astype("int64")

    summary["latest_transfer_fee_ambiguous"] = summary[
        "latest_transfer_fee_ambiguous"
    ].eq(True)

    return summary[SUMMARY_COLUMNS]


def validate_results(
    matches,
    history,
    summary,
    snapshot_date=SNAPSHOT_DATE,
):
    """Verify historical filtering and summary consistency."""
    if summary["player_id"].duplicated().any():
        raise ValueError("Duplicate player IDs in transfer summaries.")

    if set(summary["player_id"]) != set(matches["player_id"]):
        raise ValueError("Transfer summary player accounting failed.")

    if not set(history["player_id"]).issubset(set(matches["player_id"])):
        raise ValueError("Transfer history contains unmatched players.")

    if history["transfer_date"].isna().any():
        raise ValueError("Transfer history contains invalid dates.")

    if history["transfer_date"].gt(snapshot_date).any():
        raise ValueError("Future transfer leakage detected.")

    if history.duplicated().any():
        raise ValueError("Duplicate transfer records remain.")

    # Verify monetary observations without rejecting missing fees.
    for column in [
        "transfer_fee_eur",
        "market_value_at_transfer_eur",
    ]:
        known_values = history[column].dropna()

        if known_values.lt(0).any() or not np.isfinite(known_values).all():
            raise ValueError(f"Invalid monetary values in {column}.")

    # Check identity preservation in both generated datasets.
    for data in [history, summary]:
        identity_check = data[MATCH_COLUMNS].merge(
            matches[MATCH_COLUMNS],
            on="player_id",
            suffixes=("_output", "_source"),
            validate="many_to_one",
        )

        for column in [
            "fc26_player_id",
            "review_required",
        ]:
            if (
                not identity_check[f"{column}_output"]
                .eq(identity_check[f"{column}_source"])
                .all()
            ):
                raise ValueError(f"Identity preservation failed: {column}")

    if summary["transfer_count"].sum() != len(history):
        raise ValueError("Total transfer count does not match history.")

    if (
        not summary["transfer_count"]
        .eq(summary["known_fee_count"] + summary["missing_fee_count"])
        .all()
    ):
        raise ValueError("Known and missing fee counts are inconsistent.")

    if (
        not summary["known_fee_count"]
        .eq(summary["zero_fee_count"] + summary["positive_fee_count"])
        .all()
    ):
        raise ValueError("Zero and positive fee counts are inconsistent.")

    # Independently verify per-player transfer counts.
    expected_counts = history.groupby("player_id").size()

    actual_counts = summary.set_index("player_id")["transfer_count"]

    expected_counts = expected_counts.reindex(
        actual_counts.index,
        fill_value=0,
    )

    if not actual_counts.eq(expected_counts).all():
        raise ValueError("Individual player transfer counts are inconsistent.")

    unknown_fees = summary["known_fee_count"].eq(0)

    if (
        summary.loc[
            unknown_fees,
            "total_known_transfer_fees_eur",
        ]
        .notna()
        .any()
    ):
        raise ValueError("Unknown transfer totals were assigned numeric values.")

    ambiguous_latest = summary["latest_transfer_fee_ambiguous"]

    if (
        summary.loc[
            ambiguous_latest,
            "latest_transfer_fee_eur",
        ]
        .notna()
        .any()
    ):
        raise ValueError("Ambiguous latest fees must remain missing.")

    for column in [
        "first_transfer_date",
        "latest_transfer_date",
    ]:
        if summary[column].gt(snapshot_date).any():
            raise ValueError(f"Future date detected in {column}.")


def prepare_transfers(
    matches,
    transfers,
    snapshot_date=SNAPSHOT_DATE,
):
    """Run the complete transfer preprocessing pipeline."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    validate_inputs(matches, transfers)

    history, statistics = select_transfer_history(
        matches,
        transfers,
        snapshot_date,
    )

    summary = summarize_player_transfers(
        matches,
        history,
    )

    validate_results(
        matches,
        history,
        summary,
        snapshot_date,
    )

    return history, summary, statistics


def create_transfer_report(
    matches,
    history,
    summary,
    statistics,
    snapshot_date=SNAPSHOT_DATE,
):
    """Summarize transfer coverage and financial data quality."""
    snapshot_date = pd.Timestamp(snapshot_date).normalize()

    players_with_history = summary["transfer_count"].gt(0)

    players_with_known_fees = summary["known_fee_count"].gt(0)

    flagged_players = summary["review_required"]

    known_fees = history["transfer_fee_eur"].dropna()

    def percentage(numerator, denominator):
        """Percentage rounded to two decimals, or 0.0 when the denominator is zero."""
        return round(100 * numerator / denominator, 2) if denominator else 0.0

    def format_date(date):
        """Format a date as YYYY-MM-DD, or None when it is missing."""
        return date.strftime("%Y-%m-%d") if pd.notna(date) else None

    return {
        "snapshot_date": snapshot_date.strftime("%Y-%m-%d"),
        **statistics,
        "matched_players": len(matches),
        "players_with_transfer_history": int(players_with_history.sum()),
        "players_without_transfer_history": int((~players_with_history).sum()),
        "transfer_history_coverage_percent": percentage(
            int(players_with_history.sum()),
            len(matches),
        ),
        "players_with_known_transfer_fees": int(players_with_known_fees.sum()),
        "players_with_history_but_no_known_fees": int(
            (players_with_history & ~players_with_known_fees).sum()
        ),
        "known_transfer_fees": len(known_fees),
        "missing_transfer_fees": int(history["transfer_fee_eur"].isna().sum()),
        "missing_transfer_fee_percent": percentage(
            int(history["transfer_fee_eur"].isna().sum()),
            len(history),
        ),
        "recorded_zero_fees": int(known_fees.eq(0).sum()),
        "positive_transfer_fees": int(known_fees.gt(0).sum()),
        "players_with_ambiguous_latest_fees": int(
            summary["latest_transfer_fee_ambiguous"].sum()
        ),
        "identity_review": {
            "flagged_players_with_history": int(
                (flagged_players & players_with_history).sum()
            ),
            "unflagged_players_with_history": int(
                (~flagged_players & players_with_history).sum()
            ),
        },
        "transfer_date_range": {
            "earliest": format_date(history["transfer_date"].min()),
            "latest": format_date(history["transfer_date"].max()),
        },
        "known_transfer_fee_eur": {
            "minimum": (float(known_fees.min()) if not known_fees.empty else None),
            "median": (float(known_fees.median()) if not known_fees.empty else None),
            "mean": (
                round(float(known_fees.mean()), 2) if not known_fees.empty else None
            ),
            "maximum": (float(known_fees.max()) if not known_fees.empty else None),
        },
    }


def export_results(
    history,
    summary,
    report,
    output_dir=OUTPUT_DIR,
):
    """Export reproducible transfer histories and summaries."""
    output_dir = Path(output_dir)

    output_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    # Stable sorting makes exports easier to compare and reproduce.
    history.sort_values(
        [
            "player_id",
            "transfer_date",
            "from_club_id",
            "to_club_id",
            "transfer_fee_eur",
            "market_value_at_transfer_eur",
            "transfer_season",
            "from_club_name",
            "to_club_name",
            "player_name",
        ],
        kind="stable",
    ).to_csv(
        output_dir / "transfer_history.csv",
        index=False,
        date_format="%Y-%m-%d",
    )

    summary.sort_values("player_id").to_csv(
        output_dir / "transfer_summary.csv",
        index=False,
        date_format="%Y-%m-%d",
    )

    report_path = output_dir / "transfer_report.json"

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
    """Load project data and execute transfer preprocessing."""
    print("Loading matched players and transfer history...")

    matches = pd.read_csv(MATCH_PATH)

    transfers = pd.read_csv(
        TRANSFER_PATH,
        usecols=TRANSFER_COLUMNS,
        low_memory=False,
    )

    print(f"Matched players: {len(matches):,}")
    print(f"Raw transfer records: {len(transfers):,}")

    print(f"Snapshot date: {SNAPSHOT_DATE.strftime('%Y-%m-%d')}")

    print("\nPreparing historical transfer records...")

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

    export_results(
        history,
        summary,
        report,
    )

    print("\nTransfer preprocessing results:")
    print(json.dumps(report, indent=4))

    print("\nOutput files:")

    for filename in [
        "transfer_history.csv",
        "transfer_summary.csv",
        "transfer_report.json",
    ]:
        print(OUTPUT_DIR / filename)

    print("\nTransfer integrity validation passed.")


if __name__ == "__main__":
    main()
