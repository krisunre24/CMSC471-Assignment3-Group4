"""
Train Linear Regression for player market valuation estimation.

Experiment A1 uses FC26 attributes only and compares raw
and logarithmic targets using fixed training CV folds.

Usage: python -m scripts.ml.linear_regression
"""

from sklearn.linear_model import LinearRegression

from scripts.ml.evaluate_models import (
    export_model_results,
    print_experiment_summary,
    run_regression_experiment,
)
from scripts.ml.prepare_features import load_model_data


def create_model():
    """Create the ordinary least-squares regression estimator."""
    return LinearRegression(
        fit_intercept=True,
    )


def main():
    """Execute and export Configuration A Linear Regression."""
    print("Loading prepared Configuration A player features...")

    data = load_model_data()

    print(f"Available players: {len(data):,}")

    estimator = create_model()

    results, predictions = run_regression_experiment(
        data=data,
        estimator=estimator,
        experiment_id="A1",
        model_name="Linear Regression",
        configuration="A",
        scale_numeric=True,
    )

    print_experiment_summary(results)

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
    print("Linear Regression experiment A1 completed.")


if __name__ == "__main__":
    main()
