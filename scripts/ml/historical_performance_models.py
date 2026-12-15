"""
Compare FC26-only and historical performance valuation models.

Experiments use identical players, saved splits, and model settings.

Usage:
    python -m scripts.ml.historical_performance_models
    python -m scripts.ml.historical_performance_models --model linear
    python -m scripts.ml.historical_performance_models --model xgboost
"""

import argparse

import numpy as np
import pandas as pd

from scripts.ml.evaluate_models import (
    export_model_results,
    print_experiment_summary,
    run_regression_experiment,
)
from scripts.ml.linear_regression import (
    create_model as create_linear_model,
)
from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    CV_FOLDS,
    INTERMEDIATE_DIR,
    NUMERIC_FEATURES,
    load_model_data,
)
from scripts.ml.xgboost_model import (
    create_model as create_xgboost_model,
)

PERFORMANCE_PATH = INTERMEDIATE_DIR / "performance_features.csv"

# Explicit feature selection prevents unrelated columns from
# accidentally entering the historical performance experiments.
PERFORMANCE_FEATURES = [
    "perf_appearances",
    "perf_minutes",
    "perf_goals",
    "perf_assists",
    "perf_yellow_cards",
    "perf_red_cards",
    "perf_goals_per_90",
    "perf_assists_per_90",
]

RATE_FEATURES = [
    "perf_goals_per_90",
    "perf_assists_per_90",
]

COUNT_FEATURES = [
    feature for feature in PERFORMANCE_FEATURES if feature not in RATE_FEATURES
]


def validate_performance_data(performance):
    """Validate historical identifiers and approved feature values."""
    required = ["player_id", *PERFORMANCE_FEATURES]

    if performance.empty:
        raise ValueError("Historical performance dataset is empty.")

    if performance.columns.duplicated().any():
        raise ValueError("Duplicate historical performance columns.")

    missing = set(required) - set(performance.columns)

    if missing:
        raise ValueError(f"Missing historical performance columns: {sorted(missing)}")

    if performance["player_id"].isna().any():
        raise ValueError("Missing historical player identifiers.")

    if performance["player_id"].duplicated().any():
        raise ValueError("Duplicate historical player identifiers.")

    # Ignore unrelated columns rather than include them as inputs.
    validated = performance[required].copy()

    for feature in PERFORMANCE_FEATURES:
        values = pd.to_numeric(
            validated[feature],
            errors="raise",
        ).astype(float)

        observed = values.dropna()

        if not np.isfinite(observed).all():
            raise ValueError(f"Nonfinite historical feature: {feature}")

        if observed.lt(0).any():
            raise ValueError(f"Negative historical feature: {feature}")

        if feature in COUNT_FEATURES and values.isna().any():
            raise ValueError(f"Missing historical count feature: {feature}")

        # Missing per-90 rates are intentional and are handled
        # by the existing training-fitted preprocessing pipeline.
        validated[feature] = values

    return validated


def create_common_population(data, performance):
    """Join historical features without changing saved assignments."""
    required = {"player_id", "split", "cv_fold"}

    if not required.issubset(data.columns):
        raise ValueError("Missing player identifiers or split assignments.")

    if data["player_id"].isna().any():
        raise ValueError("Missing modeling player identifiers.")

    if data["player_id"].duplicated().any():
        raise ValueError("Duplicate modeling player identifiers.")

    if set(PERFORMANCE_FEATURES) & set(data.columns):
        raise ValueError("Historical features already exist in model data.")

    performance = validate_performance_data(performance)

    # Restrict both configurations to players with historical records.
    # The original train/test and CV assignments remain unchanged.
    common = data.merge(
        performance,
        on="player_id",
        how="inner",
        validate="one_to_one",
        sort=False,
    )

    if common.empty:
        raise ValueError("No players have matching historical records.")

    if set(common["split"]) != {"train", "test"}:
        raise ValueError("Common population requires train and test splits.")

    train = common.loc[common["split"].eq("train")]
    test = common.loc[common["split"].eq("test")]

    if set(train["cv_fold"]) != set(range(CV_FOLDS)):
        raise ValueError("Common population must retain every CV fold.")

    if not test["cv_fold"].eq(-1).all():
        raise ValueError("Held-out players cannot belong to CV folds.")

    return common.reset_index(drop=True)


def load_common_data(performance_path=None):
    """Load prepared player features and historical performance data."""
    if performance_path is None:
        performance_path = PERFORMANCE_PATH

    data = load_model_data()
    performance = pd.read_csv(performance_path)

    return create_common_population(data, performance)


def get_numeric_features(configuration):
    """Return approved numeric inputs for a model configuration."""
    if configuration == "A":
        return list(NUMERIC_FEATURES)

    if configuration == "B":
        return [*NUMERIC_FEATURES, *PERFORMANCE_FEATURES]

    raise ValueError(f"Unsupported model configuration: {configuration}")


def get_experiment_specs(model="all"):
    """Define paired experiments using existing model constructors."""
    linear = [
        {
            "experiment_id": "A1_common",
            "model_name": "Linear Regression",
            "configuration": "A",
            "model_factory": create_linear_model,
            "scale_numeric": True,
        },
        {
            "experiment_id": "B1",
            "model_name": "Linear Regression",
            "configuration": "B",
            "model_factory": create_linear_model,
            "scale_numeric": True,
        },
    ]

    xgboost = [
        {
            "experiment_id": "A3_common",
            "model_name": "XGBoost",
            "configuration": "A",
            "model_factory": create_xgboost_model,
            "scale_numeric": False,
        },
        {
            "experiment_id": "B3",
            "model_name": "XGBoost",
            "configuration": "B",
            "model_factory": create_xgboost_model,
            "scale_numeric": False,
        },
    ]

    if model == "linear":
        return linear

    if model == "xgboost":
        return xgboost

    if model == "all":
        return linear + xgboost

    raise ValueError(f"Unsupported model selection: {model}")


def run_experiment(data, specification):
    """Evaluate and export one common-population experiment."""
    configuration = specification["configuration"]
    numeric_features = get_numeric_features(configuration)

    print("\n" + "=" * 70)
    print(f"EXPERIMENT {specification['experiment_id']}")
    print("=" * 70)
    print(f"Model: {specification['model_name']}")
    print(f"Players: {len(data):,}")
    print(f"Raw features: {len(numeric_features) + len(CATEGORICAL_FEATURES)}")

    # Reuse the original model settings and shared evaluation protocol.
    results, predictions = run_regression_experiment(
        data=data,
        estimator=specification["model_factory"](),
        experiment_id=specification["experiment_id"],
        model_name=specification["model_name"],
        configuration=configuration,
        scale_numeric=specification["scale_numeric"],
        numeric_features=numeric_features,
        categorical_features=CATEGORICAL_FEATURES,
    )

    print_experiment_summary(results)

    # Distinct experiment IDs preserve the original full-population
    # A1/A3 results and Trenton's Random Forest experiments.
    for path in export_model_results(results, predictions):
        print(path)

    print(f"Exported player predictions: {len(predictions):,}")

    return results, predictions


def main():
    """Run the requested paired historical performance experiments."""
    parser = argparse.ArgumentParser(
        description="Evaluate historical performance valuation features."
    )

    parser.add_argument(
        "--model",
        choices=["all", "linear", "xgboost"],
        default="all",
        help="Select the model family to evaluate.",
    )

    args = parser.parse_args()

    data = load_common_data()

    print(f"Common modeling population: {len(data):,}")
    print(f"Training players: {data['split'].eq('train').sum():,}")
    print(f"Held-out players: {data['split'].eq('test').sum():,}")

    for specification in get_experiment_specs(args.model):
        run_experiment(data, specification)

    print("\nHistorical performance experiments completed.")


if __name__ == "__main__":
    main()
