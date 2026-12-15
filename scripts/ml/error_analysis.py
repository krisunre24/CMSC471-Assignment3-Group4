"""
Break down a model's held-out errors by price band and position.

Run the model's experiment first so its predictions exist.

Usage: python -m scripts.ml.error_analysis a2
"""

import sys

import pandas as pd

from scripts.ml.evaluate_models import RESULTS_DIR
from scripts.ml.prepare_features import INTERMEDIATE_DIR

# Lower-inclusive, upper-exclusive, matching docs/model_results.md.
BAND_EDGES = [0, 500_000, 1e6, 5e6, 10e6, 25e6, 50e6, float("inf")]
BAND_LABELS = [
    "Under 500K",
    "500K-1M",
    "1M-5M",
    "5M-10M",
    "10M-25M",
    "25M-50M",
    "50M+",
]


def load_holdout(experiment_id):
    """Load held-out predictions with each player's primary position."""
    predictions = pd.read_csv(RESULTS_DIR / f"{experiment_id}_predictions.csv")
    positions = pd.read_csv(
        INTERMEDIATE_DIR / "ml_features_a.csv",
        usecols=["player_id", "primary_position"],
    )
    holdout = predictions.loc[predictions["prediction_source"].eq("holdout")]

    return holdout.merge(positions, on="player_id", validate="one_to_one")


def summarize_errors(holdout, groups):
    """
    Count players and average their errors within each group. The signed
    error is predicted minus listed, so positive means overestimated.
    """
    return holdout.groupby(groups, observed=False).agg(
        players=("player_id", "size"),
        mae=("absolute_error_eur", "mean"),
        mean_signed_error=("valuation_gap_eur", "mean"),
    )


def errors_by_price_band(holdout):
    """Summarize errors by listed valuation range."""
    bands = pd.cut(
        holdout["market_value_in_eur"],
        bins=BAND_EDGES,
        labels=BAND_LABELS,
        right=False,
    )

    return summarize_errors(holdout, bands)


def errors_by_position(holdout):
    """Summarize errors by the player's primary position."""
    return summarize_errors(holdout, "primary_position")


def main():
    """Print holdout errors by price band and position for an experiment (default
    a2).
    """
    experiment_id = sys.argv[1] if len(sys.argv) > 1 else "a2"
    holdout = load_holdout(experiment_id.lower())

    print(errors_by_price_band(holdout).to_string())
    print()
    print(errors_by_position(holdout).to_string())


if __name__ == "__main__":
    main()
