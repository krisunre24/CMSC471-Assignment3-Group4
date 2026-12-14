"""
Train and evaluate Random Forest for player market valuation estimation.

Experiment A2 uses FC26 attributes only, on the same players, split and CV
folds as Linear Regression (A1) and XGBoost (A3).

Usage:
    python -m scripts.ml.random_forest --tune   # compare settings, CV only
    python -m scripts.ml.random_forest          # final run with test set
"""

import argparse

from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import ParameterGrid

from scripts.ml.evaluate_models import (
    compare_target_transformations,
    export_model_results,
    print_experiment_summary,
    run_regression_experiment,
)
from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    NUMERIC_FEATURES,
    RANDOM_STATE,
    TARGET_COLUMN,
    load_model_data,
)


def create_model(**overrides):
    """
    Create the Random Forest with the settings chosen by tune().

    Keyword arguments replace individual settings.
    """
    params = {
        "max_depth": 20,
        "max_features": 0.5,
        "min_samples_leaf": 1,
        "n_estimators": 300,
    }
    params.update(overrides)

    return RandomForestRegressor(**params, random_state=RANDOM_STATE, n_jobs=4)


def tune(data):
    """
    Grid search using the training players and saved CV folds only.

    Each setting is scored by its pooled CV MAE, using whichever of the raw
    or log target does better. The test players are never used.
    """
    best_score, best_params = float("inf"), None
    train = data[data["split"] == "train"]
    X = train[NUMERIC_FEATURES + CATEGORICAL_FEATURES]
    y = train[TARGET_COLUMN]
    rf_param_grid = {
        "n_estimators": [200, 300, 400],
        "max_depth": [10, 20, None],
        "min_samples_leaf": [1, 5],
        "max_features": ["sqrt", 0.33, 0.5, 1.0],
    }
    for params in ParameterGrid(rf_param_grid):
        selected, results, _ = compare_target_transformations(
            create_model(**params), X, y, folds=train["cv_fold"]
        )
        # Keep the setting with the lowest error.
        mae = results[selected]["pooled_metrics"]["mae"]
        if mae < best_score:
            best_score = mae
            best_params = params
    print(f"Best MAE: {best_score}")
    print(f"Best params: {best_params}")
    return best_params


def main():
    """Tune the model, or run the final experiment and export it."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--tune", action="store_true")
    arguments = parser.parse_args()

    data = load_model_data()
    print(f"Available players: {len(data):,}")

    if arguments.tune:
        tune(data)
        return

    results, predictions = run_regression_experiment(
        data=data,
        estimator=create_model(),
        experiment_id="A2",
        model_name="Random Forest",
        configuration="A",
        scale_numeric=False,
    )

    print_experiment_summary(results)

    for path in export_model_results(results, predictions):
        print(path)


if __name__ == "__main__":
    main()
