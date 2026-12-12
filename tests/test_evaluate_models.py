"""
Tests for shared regression evaluation and Linear Regression.

Uses small synthetic datasets to verify evaluation behavior,
split isolation, prediction alignment, and result exports.

Usage: python -m pytest tests/test_evaluate_models.py -v
"""

import json

import numpy as np
import pandas as pd
import pytest
from sklearn.base import BaseEstimator, RegressorMixin
from sklearn.compose import TransformedTargetRegressor
from sklearn.dummy import DummyRegressor
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import Pipeline

from scripts.ml.evaluate_models import (
    build_model_pipeline,
    calculate_metrics,
    clip_predictions,
    compare_target_transformations,
    create_prediction_table,
    evaluate_baseline,
    evaluate_cross_validation,
    evaluate_holdout,
    export_model_results,
    run_regression_experiment,
    validate_cv_inputs,
    validate_predictions,
)
from scripts.ml.linear_regression import create_model
from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    FEATURE_COLUMNS,
    NUMERIC_FEATURES,
    TARGET_COLUMN,
)


@pytest.fixture
def model_data():
    """Create a small dataset with fixed training and test folds."""
    rng = np.random.default_rng(42)
    count = 40

    data = pd.DataFrame(
        {feature: rng.uniform(40, 90, count) for feature in NUMERIC_FEATURES}
    )

    # Supply valid representative categorical values.
    data["primary_position"] = np.resize(["CM", "CB", "ST", "GK"], count)
    data["preferred_foot"] = np.resize(["Right", "Left"], count)
    data["league_name"] = np.resize(["League A", "League B"], count)
    data["body_type"] = "Normal"

    data["age"] = rng.integers(18, 36, count)
    data["league_level"] = 1.0

    data["player_id"] = np.arange(1000, 1000 + count)
    data["fc26_player_id"] = np.arange(2000, 2000 + count)

    # Positive targets with a learnable relationship.
    data[TARGET_COLUMN] = np.exp(10 + 0.05 * data["overall"])

    data["split"] = "train"
    data["cv_fold"] = np.arange(count) % 5

    # Reserve the final ten players for held-out evaluation.
    data.loc[30:, "split"] = "test"
    data.loc[30:, "cv_fold"] = -1

    return data


@pytest.fixture
def split_data(model_data):
    """Return aligned training and testing inputs."""
    train = model_data.loc[model_data["split"].eq("train")]

    test = model_data.loc[model_data["split"].eq("test")]

    return (
        train[FEATURE_COLUMNS],
        test[FEATURE_COLUMNS],
        train[TARGET_COLUMN],
        test[TARGET_COLUMN],
        train["cv_fold"],
    )


class FoldIsolationRegressor(RegressorMixin, BaseEstimator):
    """Reject predictions for rows previously observed during fit."""

    def fit(self, X, y):
        self.training_rows_ = set(X.index)
        self.median_ = float(np.median(y))
        return self

    def predict(self, X):
        if self.training_rows_.intersection(X.index):
            raise AssertionError("Evaluation rows appeared in training data.")

        return np.full(len(X), self.median_)


def test_validate_predictions_accepts_valid_values():
    actual, predicted = validate_predictions(
        [100, 200],
        [110, 180],
    )

    np.testing.assert_array_equal(actual, [100, 200])
    np.testing.assert_array_equal(predicted, [110, 180])


@pytest.mark.parametrize(
    ("actual", "predicted"),
    [
        ([100, 200], [100]),
        ([100], [100]),
        ([[100], [200]], [100, 200]),
        ([100, np.nan], [100, 200]),
        ([100, 200], [100, np.inf]),
        ([0, 200], [100, 200]),
        ([-100, 200], [100, 200]),
    ],
)
def test_validate_predictions_rejects_invalid_values(
    actual,
    predicted,
):
    with pytest.raises(ValueError):
        validate_predictions(actual, predicted)


def test_clip_predictions_removes_negative_values():
    predictions = clip_predictions([-100, 0, 250])

    np.testing.assert_array_equal(
        predictions,
        [0, 0, 250],
    )


@pytest.mark.parametrize(
    "predictions",
    [
        [100, np.nan],
        [100, np.inf],
        [100, -np.inf],
    ],
)
def test_clip_predictions_rejects_nonfinite_values(
    predictions,
):
    with pytest.raises(ValueError):
        clip_predictions(predictions)


def test_calculate_metrics_matches_known_values():
    metrics = calculate_metrics(
        [100, 200, 300],
        [110, 180, 330],
    )

    assert metrics["mae"] == pytest.approx(20)

    assert metrics["rmse"] == pytest.approx(np.sqrt(1400 / 3))

    assert metrics["r2"] == pytest.approx(0.93)


def test_perfect_predictions_have_zero_error():
    metrics = calculate_metrics(
        [100, 200, 300],
        [100, 200, 300],
    )

    assert metrics["mae"] == 0
    assert metrics["rmse"] == 0
    assert metrics["r2"] == 1


def test_raw_pipeline_is_untransformed():
    pipeline = build_model_pipeline(
        LinearRegression(),
        target_transformation="raw",
        scale_numeric=True,
    )

    assert isinstance(pipeline, Pipeline)
    assert "preprocessor" in pipeline.named_steps
    assert "regressor" in pipeline.named_steps


def test_log_pipeline_returns_original_currency():
    pipeline = build_model_pipeline(
        LinearRegression(),
        target_transformation="log1p",
        numeric_features=["rating"],
        categorical_features=["position"],
    )

    assert isinstance(
        pipeline,
        TransformedTargetRegressor,
    )

    X = pd.DataFrame(
        {
            "rating": [1, 2, 3, 4, 5],
            "position": ["CM"] * 5,
        }
    )

    y = np.expm1(10 + 0.5 * X["rating"])

    pipeline.fit(X, y)

    # Predictions must be in euros, not logarithmic units.
    np.testing.assert_allclose(
        pipeline.predict(X),
        y,
        rtol=1e-8,
    )


def test_invalid_target_transformation_is_rejected():
    with pytest.raises(
        ValueError,
        match="Unsupported target transformation",
    ):
        build_model_pipeline(
            LinearRegression(),
            target_transformation="invalid",
        )


def test_validate_cv_inputs_accepts_fixed_folds(split_data):
    X_train, _, y_train, _, folds = split_data

    validated = validate_cv_inputs(
        X_train,
        y_train,
        folds,
    )

    np.testing.assert_array_equal(
        validated,
        folds.to_numpy(),
    )


def test_validate_cv_inputs_rejects_length_mismatch(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    with pytest.raises(ValueError, match="misaligned"):
        validate_cv_inputs(
            X_train,
            y_train.iloc[:-1],
            folds,
        )


def test_validate_cv_inputs_rejects_target_index_mismatch(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    with pytest.raises(ValueError, match="indices"):
        validate_cv_inputs(
            X_train,
            y_train.iloc[::-1],
            folds,
        )


def test_validate_cv_inputs_rejects_fold_index_mismatch(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    with pytest.raises(ValueError, match="indices"):
        validate_cv_inputs(
            X_train,
            y_train,
            folds.iloc[::-1],
        )


def test_validate_cv_inputs_rejects_missing_folds(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    invalid_folds = folds.replace(4, 3)

    with pytest.raises(
        ValueError,
        match="Invalid or incomplete",
    ):
        validate_cv_inputs(
            X_train,
            y_train,
            invalid_folds,
        )


def test_validate_cv_inputs_rejects_test_fold(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    invalid_folds = folds.copy()
    invalid_folds.iloc[0] = -1

    with pytest.raises(ValueError):
        validate_cv_inputs(
            X_train,
            y_train,
            invalid_folds,
        )


def test_cross_validation_predicts_every_training_player(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    results, predictions = evaluate_cross_validation(
        DummyRegressor(strategy="median"),
        X_train,
        y_train,
        folds,
    )

    assert len(results["fold_results"]) == 5
    assert len(predictions) == len(y_train)
    assert np.isfinite(predictions).all()

    assert sum(fold["validation_players"] for fold in results["fold_results"]) == len(
        y_train
    )


def test_cross_validation_keeps_validation_rows_unseen(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    # The custom estimator fails if a validation row
    # was previously included in its training data.
    _, predictions = evaluate_cross_validation(
        FoldIsolationRegressor(),
        X_train,
        y_train,
        folds,
    )

    assert len(predictions) == len(y_train)


def test_cross_validation_pooled_metrics_are_reproducible(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    results, predictions = evaluate_cross_validation(
        DummyRegressor(strategy="median"),
        X_train,
        y_train,
        folds,
    )

    recalculated = calculate_metrics(
        y_train,
        predictions,
    )

    assert results["pooled_metrics"] == pytest.approx(recalculated)


def test_target_selection_uses_lowest_cv_mae(
    split_data,
):
    X_train, _, y_train, _, folds = split_data

    selected, results, predictions = compare_target_transformations(
        LinearRegression(),
        X_train,
        y_train,
        folds,
        scale_numeric=True,
    )

    assert set(results) == {"raw", "log1p"}

    expected = min(
        results,
        key=lambda name: results[name]["pooled_metrics"]["mae"],
    )

    assert selected == expected
    assert len(predictions) == len(y_train)


def test_baseline_uses_training_median(split_data):
    X_train, X_test, y_train, y_test, folds = split_data

    results = evaluate_baseline(
        X_train,
        X_test,
        y_train,
        y_test,
        folds,
    )

    expected_predictions = np.full(
        len(y_test),
        y_train.median(),
    )

    assert results["training_median_eur"] == pytest.approx(y_train.median())

    assert results["holdout_metrics"] == pytest.approx(
        calculate_metrics(
            y_test,
            expected_predictions,
        )
    )


def test_holdout_keeps_testing_rows_unseen(split_data):
    X_train, X_test, y_train, y_test, _ = split_data

    _, results, predictions = evaluate_holdout(
        FoldIsolationRegressor(),
        X_train,
        X_test,
        y_train,
        y_test,
    )

    assert len(predictions) == len(y_test)
    assert results["metrics"] == pytest.approx(calculate_metrics(y_test, predictions))


def test_holdout_clips_negative_predictions(split_data):
    X_train, X_test, y_train, y_test, _ = split_data

    estimator = DummyRegressor(
        strategy="constant",
        constant=-100,
    )

    _, results, predictions = evaluate_holdout(
        estimator,
        X_train,
        X_test,
        y_train,
        y_test,
    )

    assert (predictions == 0).all()

    assert results["negative_predictions_clipped"] == len(y_test)


def test_prediction_table_preserves_identity_and_errors():
    players = pd.DataFrame(
        {
            "player_id": [101, 102],
            "fc26_player_id": [201, 202],
            TARGET_COLUMN: [100, 200],
        }
    )

    table = create_prediction_table(
        players,
        [120, 150],
        "holdout",
    )

    assert table["player_id"].tolist() == [101, 102]

    assert table["fc26_player_id"].tolist() == [201, 202]

    assert table["valuation_gap_eur"].tolist() == [
        20,
        -50,
    ]

    assert table["absolute_error_eur"].tolist() == [
        20,
        50,
    ]

    assert table["prediction_source"].eq("holdout").all()


def test_prediction_table_rejects_mismatched_lengths(
    model_data,
):
    with pytest.raises(ValueError, match="misaligned"):
        create_prediction_table(
            model_data,
            [100, 200],
            "holdout",
        )


def test_prediction_table_rejects_duplicate_players(
    model_data,
):
    duplicate = model_data.copy()

    duplicate.loc[1, "player_id"] = duplicate.loc[0, "player_id"]

    with pytest.raises(ValueError, match="Duplicate"):
        create_prediction_table(
            duplicate,
            np.full(len(duplicate), 100),
            "holdout",
        )


def test_linear_regression_model_configuration():
    estimator = create_model()

    assert isinstance(estimator, LinearRegression)
    assert estimator.fit_intercept is True


def test_complete_regression_experiment(model_data):
    results, predictions = run_regression_experiment(
        data=model_data,
        estimator=create_model(),
        experiment_id="A1",
        model_name="Linear Regression",
        scale_numeric=True,
    )

    assert results["experiment_id"] == "A1"
    assert results["training_players"] == 30
    assert results["testing_players"] == 10

    assert results["total_feature_count"] == len(FEATURE_COLUMNS)

    assert results["selection_metric"] == "pooled_cv_mae"

    assert predictions.shape == (40, 7)
    assert predictions["player_id"].is_unique

    assert predictions["prediction_source"].eq("training_cv").sum() == 30

    assert predictions["prediction_source"].eq("holdout").sum() == 10

    assert predictions["predicted_market_value_eur"].ge(0).all()


def test_experiment_rejects_invalid_test_folds(model_data):
    invalid = model_data.copy()

    invalid.loc[
        invalid["split"].eq("test"),
        "cv_fold",
    ] = 0

    with pytest.raises(
        ValueError,
        match="Testing players cannot belong",
    ):
        run_regression_experiment(
            data=invalid,
            estimator=create_model(),
            experiment_id="A1",
            model_name="Linear Regression",
        )


def test_experiment_rejects_duplicate_player_ids(model_data):
    invalid = model_data.copy()

    invalid.loc[1, "player_id"] = invalid.loc[0, "player_id"]

    with pytest.raises(
        ValueError,
        match="Duplicate player IDs",
    ):
        run_regression_experiment(
            data=invalid,
            estimator=create_model(),
            experiment_id="A1",
            model_name="Linear Regression",
        )


def test_experiment_rejects_target_leakage(model_data):
    with pytest.raises(
        ValueError,
        match="leakage",
    ):
        run_regression_experiment(
            data=model_data,
            estimator=create_model(),
            experiment_id="B1",
            model_name="Linear Regression",
            configuration="B",
            numeric_features=[
                *NUMERIC_FEATURES,
                TARGET_COLUMN,
            ],
            categorical_features=CATEGORICAL_FEATURES,
        )


def test_export_model_results_creates_valid_files(tmp_path):
    results = {
        "experiment_id": "A1",
        "holdout": {
            "metrics": {
                "mae": 100.0,
                "rmse": 150.0,
                "r2": 0.75,
            }
        },
    }

    predictions = pd.DataFrame(
        {
            "player_id": [101, 102],
            "predicted_market_value_eur": [100, 200],
        }
    )

    results_path, predictions_path = export_model_results(
        results,
        predictions,
        output_dir=tmp_path,
    )

    assert results_path.name == "a1_results.json"

    assert predictions_path.name == "a1_predictions.csv"

    saved_results = json.loads(results_path.read_text(encoding="utf-8"))

    assert saved_results == results

    pd.testing.assert_frame_equal(
        pd.read_csv(predictions_path),
        predictions,
    )
