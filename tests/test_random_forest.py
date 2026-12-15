"""
Tests for Random Forest and the error analysis.

Usage: python -m pytest tests/test_random_forest.py -v
"""

import pandas as pd
from sklearn.ensemble import RandomForestRegressor

from scripts.ml.error_analysis import errors_by_position, errors_by_price_band
from scripts.ml.prepare_features import RANDOM_STATE
from scripts.ml.random_forest import create_model


def holdout_rows(*rows):
    """Build holdout predictions from (listed, predicted, position)."""
    return pd.DataFrame(
        [
            {
                "player_id": number,
                "market_value_in_eur": listed,
                "valuation_gap_eur": predicted - listed,
                "absolute_error_eur": abs(predicted - listed),
                "primary_position": position,
            }
            for number, (listed, predicted, position) in enumerate(rows)
        ]
    )


def test_model_is_a_reproducible_random_forest():
    model = create_model()

    assert isinstance(model, RandomForestRegressor)
    assert model.random_state == RANDOM_STATE


def test_overrides_replace_only_the_named_defaults():
    default = create_model()
    changed = create_model(max_depth=3)

    assert changed.max_depth == 3
    assert changed.n_estimators == default.n_estimators


def test_price_bands_include_their_lower_edge():
    bands = errors_by_price_band(holdout_rows((500_000, 600_000, "ST")))

    assert bands.loc["500K-1M", "players"] == 1
    assert bands.loc["Under 500K", "players"] == 0


def test_position_errors_keep_direction_and_size():
    result = errors_by_position(
        holdout_rows((100, 150, "ST"), (100, 70, "ST"), (100, 100, "GK"))
    )

    assert result.loc["ST", "mae"] == 40
    assert result.loc["ST", "mean_signed_error"] == 10
    assert result.loc["GK", "players"] == 1
