"""
Tests for ML feature preparation and shared data splits.

Covers feature selection, leakage prevention, reproducibility,
training-only preprocessing, and generated file integrity.

Usage: python -m pytest tests/test_prepare_features.py -q
"""

import json

import numpy as np
import pandas as pd
import pytest

from scripts.ml.prepare_features import (
    CATEGORICAL_FEATURES,
    EXCLUDED_MODEL_COLUMNS,
    FEATURE_COLUMNS,
    ID_COLUMNS,
    NUMERIC_FEATURES,
    TARGET_COLUMN,
    build_preprocessor,
    create_feature_report,
    create_split_assignments,
    export_results,
    get_train_test_data,
    load_model_data,
    prepare_features,
    validate_feature_columns,
    validate_split_assignments,
)


@pytest.fixture
def merged_players():
    """Create synthetic player records for isolated unit tests."""
    count = 30

    data = pd.DataFrame({column: np.full(count, 70.0) for column in NUMERIC_FEATURES})

    data["player_id"] = np.arange(1, count + 1)
    data["fc26_player_id"] = np.arange(1001, 1001 + count)

    data["review_required"] = False
    data.loc[29, "review_required"] = True

    data["age"] = 25
    data["height_cm"] = 180
    data["weight_kg"] = 75
    data["weak_foot"] = 3
    data["skill_moves"] = 3
    data["international_reputation"] = 2
    data["league_level"] = 1.0

    data["player_positions"] = "CM, CDM"
    data.loc[1, "player_positions"] = "GK"

    data["preferred_foot"] = "Right"
    data["league_name"] = "League A"
    data["body_type"] = "Normal"

    data[TARGET_COLUMN] = np.arange(1, count + 1) * 100_000.0

    # Include excluded financial and identity fields to verify
    # that they never enter the model feature matrix.
    data["short_name"] = "Example Player"
    data["fc26_value_eur"] = 5_000_000
    data["fc26_wage_eur"] = 50_000
    data["fc26_release_clause_eur"] = 10_000_000
    data["transfer_count"] = 3
    data["latest_transfer_fee_eur"] = 2_000_000

    return data


# Population selection and feature allowlist.


def test_primary_population_excludes_flagged_players(
    merged_players,
):
    prepared = prepare_features(merged_players)

    assert len(prepared) == 29
    assert 30 not in prepared["player_id"].values
    assert len(merged_players) == 30


def test_expected_feature_schema(merged_players):
    prepared = prepare_features(merged_players)

    assert len(NUMERIC_FEATURES) == 43
    assert len(CATEGORICAL_FEATURES) == 4
    assert len(FEATURE_COLUMNS) == 47

    assert prepared.columns.tolist() == [
        *ID_COLUMNS,
        *FEATURE_COLUMNS,
        TARGET_COLUMN,
    ]


def test_excluded_features_do_not_enter_model(
    merged_players,
):
    prepared = prepare_features(merged_players)
    features = prepared[FEATURE_COLUMNS]

    assert not (set(features.columns) & EXCLUDED_MODEL_COLUMNS)


def test_target_and_identifiers_are_preserved(
    merged_players,
):
    prepared = prepare_features(merged_players)

    expected = merged_players.loc[~merged_players["review_required"]].reset_index(
        drop=True
    )

    for column in [*ID_COLUMNS, TARGET_COLUMN]:
        pd.testing.assert_series_equal(
            prepared[column],
            expected[column],
        )


def test_primary_position_extraction(merged_players):
    prepared = prepare_features(merged_players)

    assert prepared.loc[0, "primary_position"] == "CM"
    assert prepared.loc[1, "primary_position"] == "GK"


def test_missing_values_remain_unfitted(merged_players):
    merged_players.loc[0, "league_level"] = np.nan
    merged_players.loc[0, "league_name"] = None

    prepared = prepare_features(merged_players)

    assert pd.isna(prepared.loc[0, "league_level"])
    assert pd.isna(prepared.loc[0, "league_name"])


# Input validation and malformed observations.


def test_missing_required_feature_is_rejected(
    merged_players,
):
    data = merged_players.drop(columns=["overall"])

    with pytest.raises(
        ValueError,
        match="Missing required feature columns",
    ):
        prepare_features(data)


@pytest.mark.parametrize("column", ID_COLUMNS)
def test_duplicate_identifiers_are_rejected(
    merged_players,
    column,
):
    merged_players.loc[1, column] = merged_players.loc[0, column]

    with pytest.raises(
        ValueError,
        match="Duplicate player identifiers",
    ):
        prepare_features(merged_players)


def test_invalid_review_flags_are_rejected(
    merged_players,
):
    merged_players["review_required"] = "False"

    with pytest.raises(ValueError, match="must be Boolean"):
        prepare_features(merged_players)


def test_empty_primary_population_is_rejected(
    merged_players,
):
    merged_players["review_required"] = True

    with pytest.raises(
        ValueError,
        match="No unflagged players",
    ):
        prepare_features(merged_players)


@pytest.mark.parametrize(
    "value",
    [0, -100, np.inf, np.nan],
)
def test_invalid_market_targets_are_rejected(
    merged_players,
    value,
):
    merged_players.loc[0, TARGET_COLUMN] = value

    with pytest.raises(
        ValueError,
        match="must be finite and positive",
    ):
        prepare_features(merged_players)


def test_invalid_numeric_feature_is_rejected(
    merged_players,
):
    merged_players["overall"] = merged_players["overall"].astype(object)

    merged_players.loc[0, "overall"] = "invalid"

    with pytest.raises(
        ValueError,
        match="Invalid numerical feature values",
    ):
        prepare_features(merged_players)


def test_invalid_primary_position_is_rejected(
    merged_players,
):
    merged_players.loc[0, "player_positions"] = "UNKNOWN"

    with pytest.raises(
        ValueError,
        match="Unrecognized primary positions",
    ):
        prepare_features(merged_players)


def test_forbidden_feature_is_rejected(
    merged_players,
):
    prepared = prepare_features(merged_players)
    features = prepared[FEATURE_COLUMNS].copy()

    features["fc26_value_eur"] = 5_000_000

    with pytest.raises(
        ValueError,
        match="Excluded columns entered",
    ):
        validate_feature_columns(features)


# Reproducible training, testing, and validation assignments.


def test_split_assignments_are_disjoint(merged_players):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    train = assignments.loc[assignments["split"].eq("train")]

    test = assignments.loc[assignments["split"].eq("test")]

    assert len(train) == 23
    assert len(test) == 6

    assert not (set(train["player_id"]) & set(test["player_id"]))

    assert len(assignments) == len(prepared)


def test_splits_are_reproducible(merged_players):
    prepared = prepare_features(merged_players)

    first = create_split_assignments(prepared)
    second = create_split_assignments(prepared)

    pd.testing.assert_frame_equal(first, second)


def test_splits_are_independent_of_row_order(
    merged_players,
):
    prepared = prepare_features(merged_players)

    shuffled = prepared.sample(
        frac=1,
        random_state=99,
    )

    first = create_split_assignments(prepared)
    second = create_split_assignments(shuffled)

    pd.testing.assert_frame_equal(first, second)


def test_cross_validation_folds(merged_players):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    train = assignments.loc[assignments["split"].eq("train")]

    test = assignments.loc[assignments["split"].eq("test")]

    assert set(train["cv_fold"]) == {0, 1, 2, 3, 4}
    assert test["cv_fold"].eq(-1).all()

    counts = train["cv_fold"].value_counts()

    assert counts.max() - counts.min() <= 1


def test_missing_split_assignment_is_rejected(
    merged_players,
):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    with pytest.raises(
        ValueError,
        match="do not cover the prepared population",
    ):
        validate_split_assignments(
            prepared,
            assignments.iloc[1:],
        )


def test_split_identity_mismatch_is_rejected(
    merged_players,
):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    assignments.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(
        ValueError,
        match="identity mismatch",
    ):
        validate_split_assignments(
            prepared,
            assignments,
        )


def test_test_player_cannot_have_training_fold(
    merged_players,
):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    test_index = assignments.index[assignments["split"].eq("test")][0]

    assignments.loc[test_index, "cv_fold"] = 0

    with pytest.raises(
        ValueError,
        match="cannot belong to training CV folds",
    ):
        validate_split_assignments(
            prepared,
            assignments,
        )


# Training-only preprocessing behavior.


@pytest.mark.parametrize("scale_numeric", [False, True])
def test_preprocessor_handles_missing_and_unknown_values(
    merged_players,
    scale_numeric,
):
    prepared = prepare_features(merged_players)

    train = prepared[FEATURE_COLUMNS].iloc[:20].copy()
    test = prepared[FEATURE_COLUMNS].iloc[20:].copy()

    test["league_name"] = "Unseen League"
    test["league_level"] = np.nan

    preprocessor = build_preprocessor(scale_numeric=scale_numeric)

    transformed_train = preprocessor.fit_transform(train)
    transformed_test = preprocessor.transform(test)

    assert np.isfinite(transformed_train).all()
    assert np.isfinite(transformed_test).all()

    assert transformed_train.shape[1] == transformed_test.shape[1]


def test_numeric_imputation_uses_training_median():
    train = pd.DataFrame(
        {
            "age": [20.0, 24.0, 28.0],
            "league_name": ["A", "A", "B"],
        }
    )

    test = pd.DataFrame(
        {
            "age": [np.nan, 100.0],
            "league_name": ["A", "Unseen"],
        }
    )

    preprocessor = build_preprocessor(
        numeric_features=["age"],
        categorical_features=["league_name"],
    )

    preprocessor.fit(train)

    transformed = preprocessor.transform(test)

    # The training median is 24. The extreme test observation
    # must not influence the fitted imputation statistic.
    assert transformed[0, 0] == pytest.approx(24.0)

    imputer = preprocessor.named_transformers_["numeric"].named_steps["imputer"]

    assert imputer.statistics_[0] == pytest.approx(24.0)


def test_scaling_uses_training_statistics():
    train = pd.DataFrame(
        {
            "age": [20.0, 24.0, 28.0],
            "league_name": ["A", "A", "B"],
        }
    )

    preprocessor = build_preprocessor(
        scale_numeric=True,
        numeric_features=["age"],
        categorical_features=["league_name"],
    )

    transformed = preprocessor.fit_transform(train)

    assert transformed[:, 0].mean() == pytest.approx(0.0)
    assert transformed[:, 0].std() == pytest.approx(1.0)


# Generated files and downstream model loading.


def test_feature_report(merged_players):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    report = create_feature_report(
        merged_players,
        prepared,
        assignments,
    )

    assert report["configuration"] == "A"
    assert report["original_players"] == 30
    assert report["primary_players"] == 29
    assert report["excluded_flagged_players"] == 1
    assert report["total_feature_count"] == 47
    assert report["training_players"] == 23
    assert report["testing_players"] == 6
    assert not report["preprocessing_fitted"]
    assert not report["historical_performance_included"]

    json.dumps(report, allow_nan=False)


def test_export_and_load_model_data(
    merged_players,
    tmp_path,
):
    prepared = prepare_features(merged_players)
    assignments = create_split_assignments(prepared)

    report = create_feature_report(
        merged_players,
        prepared,
        assignments,
    )

    export_results(
        prepared,
        assignments,
        report,
        tmp_path,
    )

    feature_path = tmp_path / "ml_features_a.csv"
    split_path = tmp_path / "ml_split_assignments.csv"
    report_path = tmp_path / "ml_feature_report.json"

    assert feature_path.exists()
    assert split_path.exists()
    assert report_path.exists()

    loaded = load_model_data(
        feature_path=feature_path,
        split_path=split_path,
    )

    assert len(loaded) == len(prepared)
    assert loaded["player_id"].is_unique

    exported_report = json.loads(report_path.read_text(encoding="utf-8"))

    assert exported_report == report

    X_train, X_test, y_train, y_test = get_train_test_data(loaded)

    assert X_train.shape == (23, 47)
    assert X_test.shape == (6, 47)
    assert len(y_train) == 23
    assert len(y_test) == 6

    assert X_train.columns.tolist() == FEATURE_COLUMNS
    assert X_test.columns.tolist() == FEATURE_COLUMNS
