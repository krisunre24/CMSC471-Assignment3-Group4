"""
Test whether historical performance improves Random Forest valuations.

Runs the model twice on the players who have performance records: once on
FC26 attributes only, and once with the performance features added (B2).

Usage:
    python -m scripts.ml.random_forest_b          # reuse the A2 settings
    python -m scripts.ml.random_forest_b --tune   # grid search both runs
"""

import argparse
import contextlib
import io

import pandas as pd
from sklearn.model_selection import ParameterGrid

from scripts.ml.evaluate_models import (
    compare_target_transformations,
    export_model_results,
    print_experiment_summary,
    run_regression_experiment,
)
from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    INTERMEDIATE_DIR,
    NUMERIC_FEATURES,
    TARGET_COLUMN,
    load_model_data,
)
from scripts.ml.random_forest import create_model

PERFORMANCE_PATH = INTERMEDIATE_DIR / "performance_features.csv"

# A smaller grid around the A2 winners, used for both runs.
PARAM_GRID = {
    "n_estimators": [300],
    "max_depth": [10, 20, None],
    "min_samples_leaf": [1, 5],
    "max_features": [0.33, 0.5, 1.0],
}


def load_common_data():
    """
    Return the players with performance records and the new column names.
    """
    data = load_model_data()
    performance = pd.read_csv(PERFORMANCE_PATH)
    common = data.merge(performance, on="player_id", how="inner")
    perf_columns = [c for c in performance.columns if c != "player_id"]
    return common, perf_columns


def tune_settings(data, numeric_features):
    """Return the grid setting with the lowest training CV MAE."""
    train = data[data["split"] == "train"]
    X = train[numeric_features + CATEGORICAL_FEATURES]
    best_score, best_params = float("inf"), None

    for params in ParameterGrid(PARAM_GRID):
        # Hide the per-target messages so there is one line per setting.
        with contextlib.redirect_stdout(io.StringIO()):
            selected, results, _ = compare_target_transformations(
                create_model(**params),
                X,
                train[TARGET_COLUMN],
                train["cv_fold"],
                numeric_features=numeric_features,
            )

        mae = results[selected]["pooled_metrics"]["mae"]
        print(f"  {params} -> EUR {mae:,.0f} ({selected})", flush=True)

        if mae < best_score:
            best_score, best_params = mae, params

    print(f"Best: {best_params} (CV MAE EUR {best_score:,.0f})")

    return best_params


def run_experiment(
    data, experiment_id, configuration, numeric_features=None, params=None
):
    """Train, evaluate and export one experiment."""
    results, predictions = run_regression_experiment(
        data=data,
        estimator=create_model(**(params or {})),
        experiment_id=experiment_id,
        model_name="Random Forest",
        configuration=configuration,
        scale_numeric=False,
        numeric_features=numeric_features,
    )

    print_experiment_summary(results)

    for path in export_model_results(results, predictions):
        print(path)


def main():
    """Compare both feature sets on the same players."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--tune", action="store_true")
    tune = parser.parse_args().tune

    data, perf_columns = load_common_data()
    print(f"Players with performance records: {len(data):,}")

    experiments = [
        ("A2_common", "A", NUMERIC_FEATURES),
        ("B2", "B", NUMERIC_FEATURES + perf_columns),
    ]

    for experiment_id, configuration, numeric_features in experiments:
        params = None

        if tune:
            print(f"\nTuning {experiment_id}...")
            params = tune_settings(data, numeric_features)
            experiment_id = f"{experiment_id}_tuned"

        run_experiment(data, experiment_id, configuration, numeric_features, params)


if __name__ == "__main__":
    main()
