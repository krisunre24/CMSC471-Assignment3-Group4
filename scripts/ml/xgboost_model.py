"""
Train and evaluate XGBoost using FC26 player attributes.

Experiment A3 estimates historical player market valuations
using the shared Configuration A evaluation protocol.

Usage: python -m scripts.ml.xgboost_model
"""

from xgboost import XGBRegressor

from scripts.ml.evaluate_models import (
    export_model_results,
    print_experiment_summary,
    run_regression_experiment,
)
from scripts.ml.prepare_features import (
    RANDOM_STATE,
    load_model_data,
)


def create_model():
    """Create the fixed XGBoost regression configuration."""

    # Moderately shallow trees and a conservative learning
    # rate balance model flexibility with regularization.
    return XGBRegressor(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        min_child_weight=5,
        reg_alpha=0.0,
        reg_lambda=1.0,
        objective="reg:squarederror",
        tree_method="hist",
        random_state=RANDOM_STATE,
        n_jobs=4,
        verbosity=0,
    )


def main():
    """Execute and export Configuration A experiment A3."""

    print("Loading prepared Configuration A player features...")

    data = load_model_data()

    print(f"Available players: {len(data):,}")

    # Reuse the shared evaluation protocol so that A3 can
    # be compared directly with Linear Regression and
    # Random Forest on identical player assignments.
    results, predictions = run_regression_experiment(
        data=data,
        estimator=create_model(),
        experiment_id="A3",
        model_name="XGBoost",
        configuration="A",
        scale_numeric=False,
    )

    print_experiment_summary(results)

    # Export experimental metrics and player-level
    # predictions for later scouting visualization use.
    results_path, predictions_path = export_model_results(
        results,
        predictions,
    )

    print("\n" + "=" * 70)
    print("OUTPUT FILES")
    print("=" * 70)

    print(results_path)
    print(predictions_path)

    print(f"\nExported player predictions: {len(predictions):,}")
    print("XGBoost experiment A3 completed.")


if __name__ == "__main__":
    main()
