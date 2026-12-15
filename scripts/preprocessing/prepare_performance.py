"""
Aggregate each matched player's appearances in the year before the snapshot.

Players with no recorded appearances are left out, not filled with zeros:
the source only covers some competitions, so a missing record does not mean
the player did not play.

Usage: python -m scripts.preprocessing.prepare_performance
"""

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
INTERMEDIATE_DIR = ROOT / "data/intermediate"

APPEARANCES_PATH = ROOT / "data/raw/transfermarkt/appearances.csv"
MATCH_PATH = INTERMEDIATE_DIR / "matched_players.csv"

SNAPSHOT_DATE = pd.Timestamp("2025-09-19")

# Per-90 rates from very little playing time are too noisy to report.
MIN_MINUTES_FOR_RATES = 450

COUNT_COLUMNS = {
    "minutes_played": "perf_minutes",
    "goals": "perf_goals",
    "assists": "perf_assists",
    "yellow_cards": "perf_yellow_cards",
    "red_cards": "perf_red_cards",
}

REQUIRED_COLUMNS = ["appearance_id", "player_id", "date", *COUNT_COLUMNS]


def select_window(appearances, snapshot_date=SNAPSHOT_DATE):
    """Keep appearances from the 12 months ending on the snapshot date."""
    missing = set(REQUIRED_COLUMNS) - set(appearances.columns)

    if missing:
        raise ValueError(f"Appearances missing columns: {sorted(missing)}")

    dates = pd.to_datetime(appearances["date"], errors="coerce")

    if dates.isna().any():
        raise ValueError("Appearances contain invalid dates.")

    start = snapshot_date - pd.DateOffset(years=1)
    window = appearances.loc[(dates > start) & (dates <= snapshot_date)]

    if window["appearance_id"].duplicated().any():
        raise ValueError("Appearances contain duplicate records.")

    counts = window[list(COUNT_COLUMNS)]

    if counts.isna().any().any() or counts.lt(0).any().any():
        raise ValueError("Appearances contain missing or negative counts.")

    return window


def aggregate_performance(window, player_ids):
    """Total each listed player's appearances and calculate per-90 rates."""
    grouped = window.loc[window["player_id"].isin(player_ids)].groupby("player_id")

    totals = grouped[list(COUNT_COLUMNS)].sum().rename(columns=COUNT_COLUMNS)
    totals.insert(0, "perf_appearances", grouped.size())

    enough = totals["perf_minutes"].where(
        totals["perf_minutes"] >= MIN_MINUTES_FOR_RATES
    )

    for name in ("goals", "assists"):
        totals[f"perf_{name}_per_90"] = (90 * totals[f"perf_{name}"] / enough).round(4)

    return totals.reset_index().sort_values("player_id", ignore_index=True)


def create_report(appearances, window, matches, performance):
    """Summarize the time window and how many players it covers."""
    covered = matches["player_id"].isin(performance["player_id"])

    return {
        "snapshot_date": SNAPSHOT_DATE.strftime("%Y-%m-%d"),
        "first_date_in_window": str(window["date"].min()),
        "last_date_in_window": str(window["date"].max()),
        "raw_appearances": len(appearances),
        "appearances_after_snapshot_excluded": int(
            pd.to_datetime(appearances["date"]).gt(SNAPSHOT_DATE).sum()
        ),
        "appearances_in_window": len(window),
        "matched_players": len(matches),
        "players_with_appearances": len(performance),
        "coverage_percent": round(100 * covered.mean(), 2),
        "players_below_rate_minimum": int(
            performance["perf_goals_per_90"].isna().sum()
        ),
        "minimum_minutes_for_rates": MIN_MINUTES_FOR_RATES,
    }


def main():
    """Build the historical performance features."""
    print("Loading appearances...")

    appearances = pd.read_csv(APPEARANCES_PATH, usecols=REQUIRED_COLUMNS)
    matches = pd.read_csv(MATCH_PATH, usecols=["player_id"])

    window = select_window(appearances)
    performance = aggregate_performance(window, matches["player_id"])
    report = create_report(appearances, window, matches, performance)

    performance.to_csv(INTERMEDIATE_DIR / "performance_features.csv", index=False)

    (INTERMEDIATE_DIR / "performance_report.json").write_text(
        json.dumps(report, indent=4, allow_nan=False) + "\n",
        encoding="utf-8",
    )

    print(json.dumps(report, indent=4))


if __name__ == "__main__":
    main()
