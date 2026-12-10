"""
Tests for XGBoost configuration and model parameter serialization.

Uses small synthetic datasets to verify compatibility with the
shared regression evaluation and strict JSON export infrastructure.

Usage: python -m pytest tests/test_xgboost_model.py -v
"""

import json

import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LinearRegression
from xgboost import XGBRegressor

from scripts.ml.evaluate_models import (
    build_model_pipeline,
    export_model_results,
    run_regression_experiment,
    serialize_model_parameters,
)
from scripts.ml.prepare_features import (
    NUMERIC_FEATURES,
    RANDOM_STATE,
    TARGET_COLUMN,
)
from scripts.ml.xgboost_model import create_model


@pytest.fixture
def model_data():
    """Create a small dataset with fixed evaluation assignments."""

    rng = np.random.default_rng(RANDOM_STATE)
    count = 40

    data = pd.DataFrame(
        {feature: rng.uniform(40, 90, count) for feature in NUMERIC_FEATURES}
    )

    data["primary_position"] = np.resize(
        ["CM", "CB", "ST", "GK"],
        count,
    )
    data["preferred_foot"] = np.resize(
        ["Right", "Left"],
        count,
    )
    data["league_name"] = np.resize(
        ["League A", "League B"],
        count,
    )
    data["body_type"] = "Normal"

    data["age"] = rng.integers(18, 36, count)
    data["league_level"] = 1.0

    data["player_id"] = np.arange(1000, 1000 + count)
    data["fc26_player_id"] = np.arange(2000, 2000 + count)

    # Positive targets with a nonlinear relationship.
    data[TARGET_COLUMN] = 100_000 + data["overall"] ** 3

    data["split"] = "train"
    data["cv_fold"] = np.arange(count) % 5

    # Keep the final ten players outside training.
    data.loc[30:, "split"] = "test"
    data.loc[30:, "cv_fold"] = -1

    return data


class ParameterFixture:
    """Provide representative nested parameter metadata."""

    def get_params(self, deep=False):
        return {
            "missing": np.nan,
            "positive_infinity": np.inf,
            "negative_infinity": -np.inf,
            "integer": np.int64(42),
            "float": np.float32(0.5),
            "boolean": np.bool_(True),
            "array": np.array([1, 2, 3]),
            "nested": {
                "values": (np.nan, np.int64(7)),
            },
            "none": None,
        }


def test_xgboost_model_type():
    assert isinstance(create_model(), XGBRegressor)


def test_xgboost_fixed_configuration():
    parameters = create_model().get_params(deep=False)

    expected = {
        "n_estimators": 300,
        "max_depth": 4,
        "learning_rate": 0.05,
        "subsample": 0.8,
        "colsample_bytree": 0.8,
        "min_child_weight": 5,
        "reg_alpha": 0.0,
        "reg_lambda": 1.0,
        "objective": "reg:squarederror",
        "tree_method": "hist",
        "random_state": RANDOM_STATE,
        "n_jobs": 4,
        "verbosity": 0,
    }

    for name, value in expected.items():
        assert parameters[name] == value


def test_xgboost_parameters_support_strict_json():
    parameters = serialize_model_parameters(create_model())

    encoded = json.dumps(
        parameters,
        allow_nan=False,
    )

    assert json.loads(encoded) == parameters
    assert parameters["missing"] == "NaN"


def test_serialization_preserves_original_estimator():
    model = create_model()

    serialize_model_parameters(model)

    # Metadata conversion must not change model behavior.
    assert np.isnan(model.get_params(deep=False)["missing"])


def test_serialization_preserves_linear_regression():
    model = LinearRegression(fit_intercept=True)

    assert serialize_model_parameters(model) == (model.get_params(deep=False))


def test_serialization_handles_nested_numpy_values():
    parameters = serialize_model_parameters(ParameterFixture())

    assert parameters == {
        "missing": "NaN",
        "positive_infinity": "Infinity",
        "negative_infinity": "-Infinity",
        "integer": 42,
        "float": 0.5,
        "boolean": True,
        "array": [1, 2, 3],
        "nested": {
            "values": ["NaN", 7],
        },
        "none": None,
    }

    json.dumps(parameters, allow_nan=False)


@pytest.mark.parametrize(
    "transformation",
    ["raw", "log1p"],
)
def test_xgboost_pipeline_supports_target_transformations(
    transformation,
):
    # Use a lightweight estimator for software testing.
    model = create_model().set_params(
        n_estimators=5,
        n_jobs=1,
    )

    pipeline = build_model_pipeline(
        model,
        target_transformation=transformation,
        scale_numeric=False,
        numeric_features=["rating"],
        categorical_features=["position"],
    )

    X = pd.DataFrame(
        {
            "rating": [60, 65, 70, 75, 80, 85],
            "position": ["CM", "CB", "ST"] * 2,
        }
    )

    y = np.array([100_000, 200_000, 400_000, 800_000, 1_600_000, 3_200_000])

    pipeline.fit(X, y)

    predictions = pipeline.predict(X)

    assert predictions.shape == (6,)
    assert np.isfinite(predictions).all()
    assert (predictions >= 0).all()


def test_xgboost_complete_experiment_and_export(
    model_data,
    tmp_path,
):
    # The production model remains unchanged. A small number
    # of trees keeps this integration test inexpensive.
    model = create_model().set_params(
        n_estimators=5,
        n_jobs=1,
    )

    results, predictions = run_regression_experiment(
        data=model_data,
        estimator=model,
        experiment_id="A3",
        model_name="XGBoost",
        configuration="A",
        scale_numeric=False,
    )

    assert results["experiment_id"] == "A3"
    assert results["training_players"] == 30
    assert results["testing_players"] == 10
    assert results["total_feature_count"] == 47

    assert results["selection_metric"] == "pooled_cv_mae"

    assert results["selected_target_transformation"] in {
        "raw",
        "log1p",
    }

    assert results["model_parameters"]["missing"] == "NaN"

    assert predictions.shape == (40, 7)
    assert predictions["player_id"].is_unique

    assert predictions["prediction_source"].eq("training_cv").sum() == 30

    assert predictions["prediction_source"].eq("holdout").sum() == 10

    estimated = predictions["predicted_market_value_eur"]

    assert np.isfinite(estimated).all()
    assert estimated.ge(0).all()

    # Verify that actual XGBoost results can be exported
    # without relaxing strict JSON validation.
    results_path, predictions_path = export_model_results(
        results,
        predictions,
        output_dir=tmp_path,
    )

    saved_results = json.loads(results_path.read_text(encoding="utf-8"))

    assert saved_results == results
    assert predictions_path.is_file()

    saved_predictions = pd.read_csv(predictions_path)

    pd.testing.assert_frame_equal(
        saved_predictions,
        predictions,
        check_dtype=False,
    )


def test_export_still_rejects_nonfinite_metrics(tmp_path):
    results = {
        "experiment_id": "A3",
        "holdout": {
            "metrics": {
                "mae": np.nan,
                "rmse": 100.0,
                "r2": 0.5,
            }
        },
    }

    predictions = pd.DataFrame(
        {
            "player_id": [101],
            "predicted_market_value_eur": [100.0],
        }
    )

    # Parameter serialization must not hide invalid metrics.
    with pytest.raises(ValueError):
        export_model_results(
            results,
            predictions,
            output_dir=tmp_path,
        )
