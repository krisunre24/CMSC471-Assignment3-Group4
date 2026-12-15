"""
Shared regression training and evaluation utilities.

Provides reproducible cross-validation, target transformation
comparison, baseline evaluation, and held-out predictions.

Imported by individual model training scripts.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import TransformedTargetRegressor
from sklearn.dummy import DummyRegressor
from sklearn.metrics import (
    mean_absolute_error,
    r2_score,
    root_mean_squared_error,
)
from sklearn.pipeline import Pipeline

from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    CV_FOLDS,
    FEATURE_COLUMNS,
    ID_COLUMNS,
    INTERMEDIATE_DIR,
    NUMERIC_FEATURES,
    TARGET_COLUMN,
    build_preprocessor,
)

RESULTS_DIR = INTERMEDIATE_DIR / "model_results"

TARGET_TRANSFORMATIONS = ("raw", "log1p")


def validate_predictions(y_true, y_pred):
    """Validate actual valuations and model predictions."""
    actual = np.asarray(y_true, dtype=float)
    predicted = np.asarray(y_pred, dtype=float)

    if actual.ndim != 1 or predicted.ndim != 1:
        raise ValueError("Targets and predictions must be one-dimensional.")

    if actual.shape != predicted.shape:
        raise ValueError("Targets and predictions have different shapes.")

    if len(actual) < 2:
        raise ValueError("At least two observations are required.")

    if not np.isfinite(actual).all():
        raise ValueError("Actual valuations contain nonfinite values.")

    if not np.isfinite(predicted).all():
        raise ValueError("Predictions contain nonfinite values.")

    if (actual <= 0).any():
        raise ValueError("Actual valuations must be positive.")

    return actual, predicted


def clip_predictions(predictions):
    """Prevent economically invalid negative market valuations."""
    predictions = np.asarray(predictions, dtype=float)

    if not np.isfinite(predictions).all():
        raise ValueError("Model generated nonfinite predictions.")

    return np.maximum(predictions, 0.0)


def calculate_metrics(y_true, y_pred):
    """Calculate regression metrics using original euro valuations."""
    actual, predicted = validate_predictions(y_true, y_pred)

    return {
        "mae": float(mean_absolute_error(actual, predicted)),
        "rmse": float(root_mean_squared_error(actual, predicted)),
        "r2": float(r2_score(actual, predicted)),
    }


def build_model_pipeline(
    estimator,
    target_transformation="raw",
    scale_numeric=False,
    numeric_features=None,
    categorical_features=None,
):
    """Construct an unfitted preprocessing and regression pipeline."""
    if target_transformation not in TARGET_TRANSFORMATIONS:
        raise ValueError(f"Unsupported target transformation: {target_transformation}")

    preprocessor = build_preprocessor(
        scale_numeric=scale_numeric,
        numeric_features=numeric_features,
        categorical_features=categorical_features,
    )

    pipeline = Pipeline(
        [
            ("preprocessor", preprocessor),
            ("regressor", clone(estimator)),
        ]
    )

    # Transform only the target. Predictions are automatically
    # converted back into euros before evaluation.
    if target_transformation == "log1p":
        return TransformedTargetRegressor(
            regressor=pipeline,
            func=np.log1p,
            inverse_func=np.expm1,
        )

    return pipeline


def validate_cv_inputs(X, y, folds):
    """Check alignment and completeness of fixed training folds."""
    if not (len(X) == len(y) == len(folds)):
        raise ValueError("Features, targets, and folds are misaligned.")

    if not X.index.equals(y.index):
        raise ValueError("Feature and target indices are misaligned.")

    if isinstance(folds, pd.Series) and not X.index.equals(folds.index):
        raise ValueError("Feature and fold indices are misaligned.")

    folds = np.asarray(folds)

    if folds.ndim != 1:
        raise ValueError("CV fold assignments must be one-dimensional.")

    if set(folds) != set(range(CV_FOLDS)):
        raise ValueError("Invalid or incomplete training CV folds.")

    return folds


def evaluate_cross_validation(pipeline, X, y, folds):
    """Evaluate a model using the saved training-only CV folds."""
    folds = validate_cv_inputs(X, y, folds)

    fold_results = []
    oof_predictions = np.full(len(y), np.nan)

    for fold in range(CV_FOLDS):
        train_indices = np.flatnonzero(folds != fold)
        validation_indices = np.flatnonzero(folds == fold)

        X_fold_train = X.iloc[train_indices]
        y_fold_train = y.iloc[train_indices]

        X_fold_validation = X.iloc[validation_indices]
        y_fold_validation = y.iloc[validation_indices]

        # Clone the complete pipeline so preprocessing is fitted
        # independently inside every training fold.
        fold_model = clone(pipeline)
        fold_model.fit(X_fold_train, y_fold_train)

        predictions = clip_predictions(fold_model.predict(X_fold_validation))

        metrics = calculate_metrics(
            y_fold_validation,
            predictions,
        )

        oof_predictions[validation_indices] = predictions

        fold_results.append(
            {
                "fold": fold,
                "training_players": len(train_indices),
                "validation_players": len(validation_indices),
                **metrics,
            }
        )

    if not np.isfinite(oof_predictions).all():
        raise ValueError("Incomplete out-of-fold predictions.")

    # Pooled metrics evaluate every training observation using
    # a prediction from a model that did not train on that player.
    pooled_metrics = calculate_metrics(y, oof_predictions)

    mean_metrics = {}
    std_metrics = {}

    for metric in ("mae", "rmse", "r2"):
        values = [result[metric] for result in fold_results]

        mean_metrics[metric] = float(np.mean(values))
        std_metrics[metric] = float(np.std(values))

    return {
        "fold_results": fold_results,
        "mean_metrics": mean_metrics,
        "std_metrics": std_metrics,
        "pooled_metrics": pooled_metrics,
    }, oof_predictions


def compare_target_transformations(
    estimator,
    X_train,
    y_train,
    folds,
    scale_numeric=False,
    numeric_features=None,
    categorical_features=None,
):
    """Select raw or log targets using training CV MAE only."""
    results = {}
    predictions = {}

    for transformation in TARGET_TRANSFORMATIONS:
        print(f"Evaluating target transformation: {transformation}")

        pipeline = build_model_pipeline(
            estimator=estimator,
            target_transformation=transformation,
            scale_numeric=scale_numeric,
            numeric_features=numeric_features,
            categorical_features=categorical_features,
        )

        cv_results, oof_predictions = evaluate_cross_validation(
            pipeline,
            X_train,
            y_train,
            folds,
        )

        results[transformation] = cv_results
        predictions[transformation] = oof_predictions

        print(f"  Pooled CV MAE: EUR {cv_results['pooled_metrics']['mae']:,.2f}")

    # The held-out testing population is not involved in selection.
    selected = min(
        TARGET_TRANSFORMATIONS,
        key=lambda name: results[name]["pooled_metrics"]["mae"],
    )

    return selected, results, predictions[selected]


def evaluate_baseline(X_train, X_test, y_train, y_test, folds):
    """Evaluate a training-median benchmark using identical splits."""
    # The dummy model does not require actual player attributes.
    # Constant inputs avoid unnecessary preprocessing.
    baseline_train = pd.DataFrame(
        {"constant": np.zeros(len(X_train))},
        index=X_train.index,
    )

    baseline_test = pd.DataFrame(
        {"constant": np.zeros(len(X_test))},
        index=X_test.index,
    )

    baseline = DummyRegressor(strategy="median")

    cv_results, _ = evaluate_cross_validation(
        baseline,
        baseline_train,
        y_train,
        folds,
    )

    baseline.fit(baseline_train, y_train)

    predictions = clip_predictions(baseline.predict(baseline_test))

    return {
        "strategy": "training_median",
        "training_median_eur": float(y_train.median()),
        "cross_validation": cv_results,
        "holdout_metrics": calculate_metrics(y_test, predictions),
    }


def evaluate_holdout(
    pipeline,
    X_train,
    X_test,
    y_train,
    y_test,
):
    """Fit the selected model and evaluate the reserved test set."""
    model = clone(pipeline)
    model.fit(X_train, y_train)

    raw_predictions = np.asarray(
        model.predict(X_test),
        dtype=float,
    )

    predictions = clip_predictions(raw_predictions)

    return (
        model,
        {
            "metrics": calculate_metrics(y_test, predictions),
            "negative_predictions_clipped": int((raw_predictions < 0).sum()),
        },
        predictions,
    )


def create_prediction_table(
    players,
    predictions,
    prediction_source,
):
    """Associate predictions with their original player identities."""
    required = [*ID_COLUMNS, TARGET_COLUMN]

    if not set(required).issubset(players.columns):
        raise ValueError("Missing prediction identity or target columns.")

    predictions = clip_predictions(predictions)

    if len(players) != len(predictions):
        raise ValueError("Players and predictions are misaligned.")

    if not players["player_id"].is_unique:
        raise ValueError("Duplicate player IDs in predictions.")

    table = players[required].copy().reset_index(drop=True)

    table["predicted_market_value_eur"] = predictions

    # Positive gaps indicate estimates above listed valuations.
    table["valuation_gap_eur"] = (
        table["predicted_market_value_eur"] - table[TARGET_COLUMN]
    )

    table["absolute_error_eur"] = table["valuation_gap_eur"].abs()

    table["prediction_source"] = prediction_source

    return table


def serialize_model_parameters(estimator):
    """Convert estimator parameters into JSON-compatible metadata."""

    def normalize(value):
        """Recursively convert NumPy values and special floats into plain, strict-
        JSON-safe Python values.
        """
        # Convert NumPy scalars into ordinary Python values.
        if isinstance(value, np.generic):
            return normalize(value.item())

        # Preserve the meaning of special floating-point settings
        # without introducing invalid values into strict JSON.
        if isinstance(value, float):
            if np.isnan(value):
                return "NaN"

            if np.isposinf(value):
                return "Infinity"

            if np.isneginf(value):
                return "-Infinity"

            return value

        # Recursively normalize nested parameter structures.
        if isinstance(value, dict):
            return {str(key): normalize(item) for key, item in value.items()}

        if isinstance(value, (list, tuple)):
            return [normalize(item) for item in value]

        if isinstance(value, np.ndarray):
            return normalize(value.tolist())

        return value

    parameters = estimator.get_params(deep=False)

    return normalize(parameters)


def run_regression_experiment(
    data,
    estimator,
    experiment_id,
    model_name,
    configuration="A",
    scale_numeric=False,
    numeric_features=None,
    categorical_features=None,
):
    """Run the shared training, selection, and evaluation procedure."""
    numeric_features = (
        NUMERIC_FEATURES if numeric_features is None else list(numeric_features)
    )

    categorical_features = (
        CATEGORICAL_FEATURES
        if categorical_features is None
        else list(categorical_features)
    )

    feature_columns = numeric_features + categorical_features

    if configuration == "A" and feature_columns != FEATURE_COLUMNS:
        raise ValueError("Configuration A feature schema mismatch.")

    if len(feature_columns) != len(set(feature_columns)):
        raise ValueError("Duplicate model feature columns.")

    if set(feature_columns) & {
        *ID_COLUMNS,
        TARGET_COLUMN,
        "split",
        "cv_fold",
        "review_required",
    }:
        raise ValueError("Identity, target, or split leakage detected.")

    train = data.loc[data["split"].eq("train")].copy()
    test = data.loc[data["split"].eq("test")].copy()

    if train.empty or test.empty:
        raise ValueError("Training and testing populations are required.")

    if not data["player_id"].is_unique:
        raise ValueError("Duplicate player IDs in experiment data.")

    if not data["fc26_player_id"].is_unique:
        raise ValueError("Duplicate FC26 IDs in experiment data.")

    if len(train) + len(test) != len(data):
        raise ValueError("Invalid experiment split assignments.")

    X_train = train[feature_columns]
    X_test = test[feature_columns]

    y_train = train[TARGET_COLUMN]
    y_test = test[TARGET_COLUMN]

    folds = train["cv_fold"]

    if not test["cv_fold"].eq(-1).all():
        raise ValueError("Testing players cannot belong to CV folds.")

    print(f"\nExperiment: {experiment_id} — {model_name}")
    print(f"Training players: {len(train):,}")
    print(f"Testing players: {len(test):,}")
    print(f"Raw features: {len(feature_columns)}")

    print("\nComparing target transformations...")

    selected, cv_results, oof_predictions = compare_target_transformations(
        estimator=estimator,
        X_train=X_train,
        y_train=y_train,
        folds=folds,
        scale_numeric=scale_numeric,
        numeric_features=numeric_features,
        categorical_features=categorical_features,
    )

    print(f"\nSelected target transformation: {selected}")

    selected_pipeline = build_model_pipeline(
        estimator=estimator,
        target_transformation=selected,
        scale_numeric=scale_numeric,
        numeric_features=numeric_features,
        categorical_features=categorical_features,
    )

    print("Evaluating median baseline...")

    baseline = evaluate_baseline(
        X_train,
        X_test,
        y_train,
        y_test,
        folds,
    )

    print("Training selected model and evaluating holdout...")

    _, holdout_results, holdout_predictions = evaluate_holdout(
        selected_pipeline,
        X_train,
        X_test,
        y_train,
        y_test,
    )

    baseline_mae = baseline["holdout_metrics"]["mae"]
    model_mae = holdout_results["metrics"]["mae"]

    improvement = (
        100 * (baseline_mae - model_mae) / baseline_mae if baseline_mae > 0 else None
    )

    results = {
        "experiment_id": experiment_id,
        "model_name": model_name,
        "configuration": configuration,
        "training_players": len(train),
        "testing_players": len(test),
        "numeric_feature_count": len(numeric_features),
        "categorical_feature_count": len(categorical_features),
        "total_feature_count": len(feature_columns),
        "feature_columns": feature_columns,
        "numerical_scaling": scale_numeric,
        "model_parameters": serialize_model_parameters(estimator),
        "selection_metric": "pooled_cv_mae",
        "selected_target_transformation": selected,
        "cross_validation": cv_results,
        "baseline": baseline,
        "holdout": holdout_results,
        "holdout_mae_improvement_over_baseline_pct": improvement,
    }

    # Preserve the distinction between training CV predictions
    # and predictions from the reserved testing population.
    training_predictions = create_prediction_table(
        train,
        oof_predictions,
        "training_cv",
    )

    testing_predictions = create_prediction_table(
        test,
        holdout_predictions,
        "holdout",
    )

    prediction_table = pd.concat(
        [training_predictions, testing_predictions],
        ignore_index=True,
    )

    prediction_table = prediction_table.sort_values("player_id").reset_index(drop=True)

    return results, prediction_table


def export_model_results(
    results,
    predictions,
    output_dir=RESULTS_DIR,
):
    """Save experiment metrics and player-level predictions locally."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    experiment_id = results["experiment_id"].lower()

    results_path = output_dir / f"{experiment_id}_results.json"
    predictions_path = output_dir / f"{experiment_id}_predictions.csv"

    results_path.write_text(
        json.dumps(
            results,
            indent=4,
            allow_nan=False,
        )
        + "\n",
        encoding="utf-8",
    )

    predictions.to_csv(predictions_path, index=False)

    return results_path, predictions_path


def print_experiment_summary(results):
    """Display concise experimental results in the terminal."""
    print("\n" + "=" * 70)
    print("CROSS-VALIDATION RESULTS")
    print("=" * 70)

    for transformation, cv in results["cross_validation"].items():
        metrics = cv["pooled_metrics"]

        print(f"\nTarget transformation: {transformation}")
        print(f"  MAE:  EUR {metrics['mae']:,.2f}")
        print(f"  RMSE: EUR {metrics['rmse']:,.2f}")
        print(f"  R2:   {metrics['r2']:.4f}")

    print(f"\nSelected transformation: {results['selected_target_transformation']}")

    print("\n" + "=" * 70)
    print("HELD-OUT TEST RESULTS")
    print("=" * 70)

    comparisons = {
        "Median baseline": results["baseline"]["holdout_metrics"],
        results["model_name"]: results["holdout"]["metrics"],
    }

    for name, metrics in comparisons.items():
        print(f"\n{name}")
        print(f"  MAE:  EUR {metrics['mae']:,.2f}")
        print(f"  RMSE: EUR {metrics['rmse']:,.2f}")
        print(f"  R2:   {metrics['r2']:.4f}")

    improvement = results["holdout_mae_improvement_over_baseline_pct"]

    if improvement is not None:
        print(f"\nMAE improvement over baseline: {improvement:.2f}%")

    print(
        "Negative holdout predictions clipped: "
        f"{results['holdout']['negative_predictions_clipped']}"
    )
