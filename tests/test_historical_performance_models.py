"""
Unit tests for paired historical performance valuation experiments.

Usage: python -m pytest tests/test_historical_performance_models.py -v
"""

import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LinearRegression
from xgboost import XGBRegressor

from scripts.ml import historical_performance_models as models
from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    CV_FOLDS,
    NUMERIC_FEATURES,
)


@pytest.fixture
def model_data():
    """Create players with fixed training and held-out assignments."""
    return pd.DataFrame(
        {
            "player_id": list(range(1, 9)),
            "split": ["train"] * 6 + ["test"] * 2,
            "cv_fold": [0, 1, 2, 3, 4, 0, -1, -1],
            "overall": [70, 71, 72, 73, 74, 75, 76, 77],
        }
    )


@pytest.fixture
def performance_data():
    """Create historical records with intentional missing rates."""
    return pd.DataFrame(
        {
            "player_id": [1, 2, 3, 4, 5, 7, 8, 99],
            "perf_appearances": [10] * 8,
            "perf_minutes": [900, 300, 900, 900, 900, 900, 900, 900],
            "perf_goals": [2, 0, 3, 4, 1, 2, 3, 1],
            "perf_assists": [1, 0, 2, 3, 1, 2, 1, 0],
            "perf_yellow_cards": [1] * 8,
            "perf_red_cards": [0] * 8,
            "perf_goals_per_90": [0.2, np.nan, 0.3, 0.4, 0.1, 0.2, 0.3, 0.1],
            "perf_assists_per_90": [0.1, np.nan, 0.2, 0.3, 0.1, 0.2, 0.1, 0.0],
        }
    )


# Historical feature validation


def test_valid_performance_data(performance_data):
    """Valid records retain the approved historical feature schema."""
    result = models.validate_performance_data(performance_data)

    assert len(result) == len(performance_data)
    assert result.columns.tolist() == [
        "player_id",
        *models.PERFORMANCE_FEATURES,
    ]


def test_missing_rates_preserved(performance_data):
    """Unavailable per-90 rates must remain missing."""
    result = models.validate_performance_data(performance_data)

    for feature in models.RATE_FEATURES:
        assert result[feature].isna().sum() == 1


def test_zero_counts_preserved(performance_data):
    """A recorded zero must not be treated as missing."""
    result = models.validate_performance_data(performance_data)

    assert result["perf_red_cards"].eq(0).all()
    assert result["perf_red_cards"].notna().all()


def test_unrelated_columns_excluded(performance_data):
    """Unapproved financial and metadata columns cannot enter the model."""
    performance_data["market_value_in_eur"] = 1000000
    performance_data["unapproved_feature"] = 42

    result = models.validate_performance_data(performance_data)

    assert "market_value_in_eur" not in result.columns
    assert "unapproved_feature" not in result.columns


def test_numeric_strings_converted(performance_data):
    """Numeric historical values are converted consistently."""
    performance_data["perf_minutes"] = performance_data["perf_minutes"].astype(str)

    result = models.validate_performance_data(performance_data)

    assert pd.api.types.is_numeric_dtype(result["perf_minutes"])
    assert result["perf_minutes"].iloc[0] == 900


def test_validation_does_not_modify_input(performance_data):
    """Validation must not mutate the original dataset."""
    original = performance_data.copy(deep=True)

    models.validate_performance_data(performance_data)

    pd.testing.assert_frame_equal(performance_data, original)


def test_empty_performance_data_rejected(performance_data):
    with pytest.raises(ValueError, match="empty"):
        models.validate_performance_data(performance_data.iloc[:0])


@pytest.mark.parametrize(
    "column",
    ["player_id", *models.PERFORMANCE_FEATURES],
)
def test_missing_required_column_rejected(performance_data, column):
    invalid = performance_data.drop(columns=column)

    with pytest.raises(ValueError, match="Missing historical"):
        models.validate_performance_data(invalid)


def test_duplicate_columns_rejected(performance_data):
    invalid = pd.concat(
        [performance_data, performance_data[["perf_goals"]]],
        axis=1,
    )

    with pytest.raises(ValueError, match="Duplicate historical"):
        models.validate_performance_data(invalid)


def test_duplicate_performance_ids_rejected(performance_data):
    invalid = pd.concat(
        [performance_data, performance_data.iloc[[0]]],
        ignore_index=True,
    )

    with pytest.raises(ValueError, match="Duplicate historical player"):
        models.validate_performance_data(invalid)


def test_missing_performance_id_rejected(performance_data):
    performance_data["player_id"] = performance_data["player_id"].astype(float)
    performance_data.loc[0, "player_id"] = np.nan

    with pytest.raises(ValueError, match="Missing historical player"):
        models.validate_performance_data(performance_data)


@pytest.mark.parametrize("feature", models.PERFORMANCE_FEATURES)
def test_negative_performance_values_rejected(performance_data, feature):
    performance_data.loc[0, feature] = -1

    with pytest.raises(ValueError, match="Negative historical"):
        models.validate_performance_data(performance_data)


@pytest.mark.parametrize("value", [np.inf, -np.inf])
def test_nonfinite_values_rejected(performance_data, value):
    performance_data.loc[0, "perf_goals_per_90"] = value

    with pytest.raises(ValueError, match="Nonfinite historical"):
        models.validate_performance_data(performance_data)


@pytest.mark.parametrize("feature", models.COUNT_FEATURES)
def test_missing_count_values_rejected(performance_data, feature):
    performance_data[feature] = performance_data[feature].astype(float)
    performance_data.loc[0, feature] = np.nan

    with pytest.raises(ValueError, match="Missing historical count"):
        models.validate_performance_data(performance_data)


def test_nonnumeric_values_rejected(performance_data):
    performance_data["perf_goals"] = performance_data["perf_goals"].astype(object)
    performance_data.loc[0, "perf_goals"] = "invalid"

    with pytest.raises(ValueError):
        models.validate_performance_data(performance_data)


# Common modeling population


def test_common_population_contains_only_matched_players(model_data, performance_data):
    result = models.create_common_population(
        model_data,
        performance_data,
    )

    assert set(result["player_id"]) == {1, 2, 3, 4, 5, 7, 8}
    assert result["player_id"].is_unique
    assert len(result) == 7


def test_original_split_assignments_preserved(model_data, performance_data):
    result = models.create_common_population(
        model_data,
        performance_data,
    )

    columns = ["player_id", "split", "cv_fold"]

    expected = (
        model_data.loc[
            model_data["player_id"].isin(result["player_id"]),
            columns,
        ]
        .sort_values("player_id")
        .reset_index(drop=True)
    )

    actual = result[columns].sort_values("player_id").reset_index(drop=True)

    pd.testing.assert_frame_equal(actual, expected)


def test_all_training_folds_retained(model_data, performance_data):
    result = models.create_common_population(
        model_data,
        performance_data,
    )

    train = result.loc[result["split"].eq("train")]

    assert set(train["cv_fold"]) == set(range(CV_FOLDS))


def test_heldout_players_excluded_from_cv(model_data, performance_data):
    result = models.create_common_population(
        model_data,
        performance_data,
    )

    test = result.loc[result["split"].eq("test")]

    assert len(test) == 2
    assert test["cv_fold"].eq(-1).all()


def test_common_population_preserves_missing_rates(model_data, performance_data):
    result = models.create_common_population(
        model_data,
        performance_data,
    )

    player = result.loc[result["player_id"].eq(2)].iloc[0]

    assert pd.isna(player["perf_goals_per_90"])
    assert pd.isna(player["perf_assists_per_90"])


def test_common_population_does_not_modify_inputs(model_data, performance_data):
    original_model = model_data.copy(deep=True)
    original_performance = performance_data.copy(deep=True)

    models.create_common_population(model_data, performance_data)

    pd.testing.assert_frame_equal(model_data, original_model)
    pd.testing.assert_frame_equal(
        performance_data,
        original_performance,
    )


@pytest.mark.parametrize("column", ["player_id", "split", "cv_fold"])
def test_missing_model_columns_rejected(model_data, performance_data, column):
    invalid = model_data.drop(columns=column)

    with pytest.raises(ValueError, match="Missing player"):
        models.create_common_population(invalid, performance_data)


def test_duplicate_model_ids_rejected(model_data, performance_data):
    invalid = pd.concat(
        [model_data, model_data.iloc[[0]]],
        ignore_index=True,
    )

    with pytest.raises(ValueError, match="Duplicate modeling"):
        models.create_common_population(invalid, performance_data)


def test_missing_model_id_rejected(model_data, performance_data):
    model_data["player_id"] = model_data["player_id"].astype(float)
    model_data.loc[0, "player_id"] = np.nan

    with pytest.raises(ValueError, match="Missing modeling"):
        models.create_common_population(model_data, performance_data)


def test_existing_historical_columns_rejected(model_data, performance_data):
    model_data["perf_goals"] = 0

    with pytest.raises(ValueError, match="already exist"):
        models.create_common_population(model_data, performance_data)


def test_no_matching_players_rejected(model_data, performance_data):
    performance_data["player_id"] += 1000

    with pytest.raises(ValueError, match="No players"):
        models.create_common_population(model_data, performance_data)


@pytest.mark.parametrize("split", ["train", "test"])
def test_missing_split_rejected(model_data, performance_data, split):
    invalid = model_data.loc[model_data["split"].ne(split)]

    with pytest.raises(ValueError, match="requires train and test"):
        models.create_common_population(invalid, performance_data)


def test_unknown_split_rejected(model_data, performance_data):
    model_data.loc[0, "split"] = "validation"

    with pytest.raises(ValueError, match="requires train and test"):
        models.create_common_population(model_data, performance_data)


def test_missing_training_fold_rejected(model_data, performance_data):
    invalid = performance_data.loc[performance_data["player_id"].ne(5)]

    with pytest.raises(ValueError, match="every CV fold"):
        models.create_common_population(model_data, invalid)


def test_invalid_training_fold_rejected(model_data, performance_data):
    model_data.loc[0, "cv_fold"] = 9

    with pytest.raises(ValueError, match="every CV fold"):
        models.create_common_population(model_data, performance_data)


def test_invalid_heldout_fold_rejected(model_data, performance_data):
    model_data.loc[model_data["player_id"].eq(7), "cv_fold"] = 0

    with pytest.raises(ValueError, match="Held-out players"):
        models.create_common_population(model_data, performance_data)


def test_load_common_data(monkeypatch, tmp_path, model_data, performance_data):
    """The loader should reuse prepared features and saved splits."""
    path = tmp_path / "performance.csv"
    performance_data.to_csv(path, index=False)

    monkeypatch.setattr(
        models,
        "load_model_data",
        lambda: model_data.copy(),
    )

    result = models.load_common_data(path)

    assert len(result) == 7
    assert result["player_id"].is_unique


# Feature selection and experiment configuration


def test_configuration_a_uses_original_features():
    assert models.get_numeric_features("A") == NUMERIC_FEATURES


def test_configuration_b_adds_exactly_eight_features():
    result = models.get_numeric_features("B")

    assert result == [
        *NUMERIC_FEATURES,
        *models.PERFORMANCE_FEATURES,
    ]
    assert len(result) == len(set(result))


@pytest.mark.parametrize(
    ("configuration", "expected"),
    [("A", 47), ("B", 55)],
)
def test_total_raw_feature_count(configuration, expected):
    numeric = models.get_numeric_features(configuration)

    assert len(numeric) + len(CATEGORICAL_FEATURES) == expected


def test_feature_selection_returns_independent_list():
    features = models.get_numeric_features("A")
    features.append("unapproved_feature")

    assert "unapproved_feature" not in NUMERIC_FEATURES


def test_unknown_configuration_rejected():
    with pytest.raises(ValueError, match="Unsupported model configuration"):
        models.get_numeric_features("C")


@pytest.mark.parametrize(
    ("selection", "expected"),
    [
        ("linear", ["A1_common", "B1"]),
        ("xgboost", ["A3_common", "B3"]),
        ("all", ["A1_common", "B1", "A3_common", "B3"]),
    ],
)
def test_experiment_selection(selection, expected):
    specifications = models.get_experiment_specs(selection)

    assert [spec["experiment_id"] for spec in specifications] == expected


def test_default_selection_runs_all_experiments():
    assert len(models.get_experiment_specs()) == 4


def test_unknown_model_selection_rejected():
    with pytest.raises(ValueError, match="Unsupported model selection"):
        models.get_experiment_specs("unknown")


@pytest.mark.parametrize("selection", ["linear", "xgboost"])
def test_paired_experiments_share_model_settings(selection):
    first, second = models.get_experiment_specs(selection)

    assert first["configuration"] == "A"
    assert second["configuration"] == "B"
    assert first["model_name"] == second["model_name"]
    assert first["scale_numeric"] == second["scale_numeric"]

    first_model = first["model_factory"]()
    second_model = second["model_factory"]()

    assert first_model.get_params() == second_model.get_params()


def test_linear_model_configuration():
    for spec in models.get_experiment_specs("linear"):
        assert spec["scale_numeric"] is True
        assert isinstance(spec["model_factory"](), LinearRegression)


def test_xgboost_model_configuration():
    for spec in models.get_experiment_specs("xgboost"):
        assert spec["scale_numeric"] is False
        assert isinstance(spec["model_factory"](), XGBRegressor)


def test_experiment_ids_do_not_overwrite_existing_results():
    existing = {
        "A1",
        "A2",
        "A3",
        "A2_common",
        "B2",
        "A2_common_tuned",
        "B2_tuned",
    }

    identifiers = [spec["experiment_id"] for spec in models.get_experiment_specs()]

    assert len(identifiers) == len(set(identifiers))
    assert not set(identifiers) & existing


# Shared evaluation and export integration


@pytest.mark.parametrize(
    "experiment_id",
    ["A1_common", "B1", "A3_common", "B3"],
)
def test_run_experiment_reuses_shared_evaluator(monkeypatch, model_data, experiment_id):
    specification = next(
        spec
        for spec in models.get_experiment_specs()
        if spec["experiment_id"] == experiment_id
    )

    calls = {}

    fake_results = {"experiment_id": experiment_id}
    fake_predictions = pd.DataFrame({"player_id": [1]})

    def fake_evaluator(**kwargs):
        calls["evaluation"] = kwargs
        return fake_results, fake_predictions

    def fake_export(results, predictions):
        calls["export"] = (results, predictions)
        return ["results.json", "predictions.csv"]

    monkeypatch.setattr(
        models,
        "run_regression_experiment",
        fake_evaluator,
    )
    monkeypatch.setattr(
        models,
        "export_model_results",
        fake_export,
    )
    monkeypatch.setattr(
        models,
        "print_experiment_summary",
        lambda results: None,
    )

    results, predictions = models.run_experiment(
        model_data,
        specification,
    )

    evaluation = calls["evaluation"]

    assert evaluation["data"] is model_data
    assert evaluation["experiment_id"] == experiment_id
    assert evaluation["configuration"] == specification["configuration"]
    assert evaluation["scale_numeric"] == specification["scale_numeric"]
    assert evaluation["numeric_features"] == models.get_numeric_features(
        specification["configuration"]
    )
    assert evaluation["categorical_features"] == CATEGORICAL_FEATURES

    assert calls["export"][0] is fake_results
    assert calls["export"][1] is fake_predictions
    assert results is fake_results
    assert predictions is fake_predictions
