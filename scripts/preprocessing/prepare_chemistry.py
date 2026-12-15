"""
Count how often pairs of players started matches together.

Covers the 12 months ending on the snapshot date, for the players shown on
the website. Pairs are sparse: a pair of players who both have recorded
starts but are not listed never started together in the window. A player
without recorded starts is unknown, not unfamiliar.

Usage: python -m scripts.preprocessing.prepare_chemistry
"""

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
INTERMEDIATE_DIR = ROOT / "data/intermediate"

LINEUPS_PATH = ROOT / "data/raw/transfermarkt/game_lineups.csv"
PLAYERS_PATH = INTERMEDIATE_DIR / "merged_features.csv"
OUTPUT_PATH = ROOT / "data/processed/chemistry.json"

SCHEMA_VERSION = 1
SNAPSHOT_DATE = pd.Timestamp("2025-09-19")

# Shared starts at which two players count as fully familiar.
FULL_FAMILIARITY_STARTS = 20

REQUIRED_COLUMNS = ["date", "game_id", "club_id", "player_id", "type"]


def select_starts(lineups, player_ids, snapshot_date=SNAPSHOT_DATE):
    """Keep the listed players' starts from the year before the snapshot."""
    missing = set(REQUIRED_COLUMNS) - set(lineups.columns)

    if missing:
        raise ValueError(f"Lineups missing columns: {sorted(missing)}")

    dates = pd.to_datetime(lineups["date"], errors="coerce")

    if dates.isna().any():
        raise ValueError("Lineups contain invalid dates.")

    starts = lineups.loc[
        lineups["type"].eq("starting_lineup")
        & (dates > snapshot_date - pd.DateOffset(years=1))
        & (dates <= snapshot_date)
        & lineups["player_id"].isin(player_ids),
        ["game_id", "club_id", "player_id"],
    ]

    if starts.duplicated(["game_id", "player_id"]).any():
        raise ValueError("A player starts twice in the same game.")

    return starts


def count_pairs(starts):
    """Count shared starts for every pair on the same team in a game."""
    pairs = starts.merge(starts, on=["game_id", "club_id"], suffixes=("_a", "_b"))

    # Keep each pair once, with the lower ID first.
    pairs = pairs.loc[pairs["player_id_a"] < pairs["player_id_b"]]

    return (
        pairs.groupby(["player_id_a", "player_id_b"])
        .size()
        .reset_index(name="co_starts")
    )


def build_chemistry(starts):
    """Assemble the website's chemistry dataset."""
    return {
        "schema_version": SCHEMA_VERSION,
        "snapshot_date": SNAPSHOT_DATE.strftime("%Y-%m-%d"),
        "full_familiarity_starts": FULL_FAMILIARITY_STARTS,
        "players_with_starts": sorted(starts["player_id"].unique().tolist()),
        "pairs": count_pairs(starts).to_numpy().tolist(),
    }


def main():
    """Build and export the teammate familiarity data."""
    print("Loading lineups...")

    lineups = pd.read_csv(LINEUPS_PATH, usecols=REQUIRED_COLUMNS)
    players = pd.read_csv(PLAYERS_PATH, usecols=["player_id", "review_required"])
    player_ids = players.loc[~players["review_required"], "player_id"]

    dataset = build_chemistry(select_starts(lineups, player_ids))

    OUTPUT_PATH.write_text(
        json.dumps(dataset, separators=(",", ":"), allow_nan=False) + "\n",
        encoding="utf-8",
    )

    covered = len(dataset["players_with_starts"])
    familiar = sum(n >= FULL_FAMILIARITY_STARTS for _, _, n in dataset["pairs"])

    print(f"Website players: {len(player_ids):,}")
    print(f"Players with starts: {covered:,} ({covered / len(player_ids):.1%})")
    print(f"Pairs with a shared start: {len(dataset['pairs']):,}")
    print(f"Fully familiar pairs: {familiar:,}")
    print(f"Wrote {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
