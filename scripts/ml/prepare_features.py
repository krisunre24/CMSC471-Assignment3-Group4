"""
Prepare reproducible player features for market valuation models.

Selects approved FC26 inputs, preserves player identifiers separately,
and creates shared training and testing assignments.

Preprocessing pipelines are fitted downstream using training data only.

Usage: python scripts/ml/prepare_features.py
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.model_selection import KFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

# Shared paths and experimental settings.
ROOT = Path(__file__).resolve().parents[2]
INTERMEDIATE_DIR = ROOT / "data/intermediate"
MERGED_PATH = INTERMEDIATE_DIR / "merged_features.csv"

RANDOM_STATE = 42
TEST_SIZE = 0.20
CV_FOLDS = 5

TARGET_COLUMN = "market_value_in_eur"

ID_COLUMNS = [
    "player_id",
    "fc26_player_id",
]

# Explicit allowlists prevent accidental inclusion of financial
# estimates, player identifiers, and unrelated metadata.
NUMERIC_FEATURES = [
    "age",
    "overall",
    "potential",
    "height_cm",
    "weight_kg",
    "weak_foot",
    "skill_moves",
    "international_reputation",
    "league_level",
    "attacking_crossing",
    "attacking_finishing",
    "attacking_heading_accuracy",
    "attacking_short_passing",
    "attacking_volleys",
    "skill_dribbling",
    "skill_curve",
    "skill_fk_accuracy",
    "skill_long_passing",
    "skill_ball_control",
    "movement_acceleration",
    "movement_sprint_speed",
    "movement_agility",
    "movement_reactions",
    "movement_balance",
    "power_shot_power",
    "power_jumping",
    "power_stamina",
    "power_strength",
    "power_long_shots",
    "mentality_aggression",
    "mentality_interceptions",
    "mentality_positioning",
    "mentality_vision",
    "mentality_penalties",
    "mentality_composure",
    "defending_marking_awareness",
    "defending_standing_tackle",
    "defending_sliding_tackle",
    "goalkeeping_diving",
    "goalkeeping_handling",
    "goalkeeping_kicking",
    "goalkeeping_positioning",
    "goalkeeping_reflexes",
]

CATEGORICAL_FEATURES = [
    "primary_position",
    "preferred_foot",
    "league_name",
    "body_type",
]

FEATURE_COLUMNS = NUMERIC_FEATURES + CATEGORICAL_FEATURES

REQUIRED_COLUMNS = [
    *ID_COLUMNS,
    "review_required",
    TARGET_COLUMN,
    *NUMERIC_FEATURES,
    "player_positions",
    "preferred_foot",
    "league_name",
    "body_type",
]

VALID_PRIMARY_POSITIONS = {
    "GK",
    "CB",
    "LB",
    "RB",
    "LWB",
    "RWB",
    "CDM",
    "CM",
    "CAM",
    "LM",
    "RM",
    "LW",
    "RW",
    "CF",
    "ST",
}

# These fields may be retained for scouting or auditing, but must
# never enter the primary FC26-only model feature matrix.
EXCLUDED_MODEL_COLUMNS = {
    *ID_COLUMNS,
    TARGET_COLUMN,
    "review_required",
    "short_name",
    "long_name",
    "transfermarkt_name",
    "fc26_value_eur",
    "fc26_wage_eur",
    "fc26_release_clause_eur",
    "value_eur",
    "wage_eur",
    "release_clause_eur",
    "transfer_count",
    "known_fee_count",
    "missing_fee_count",
    "zero_fee_count",
    "positive_fee_count",
    "total_known_transfer_fees_eur",
    "highest_known_transfer_fee_eur",
    "latest_transfer_fee_eur",
    "market_value_at_transfer_eur",
    "valuation_date",
    "valuation_age_days",
    "match_method",
    "name_similarity",
    "has_performance_data",
}


def validate_input(data):
    """Validate the integrated dataset before feature selection."""
    if data.empty:
        raise ValueError("Merged player dataset is empty.")

    if data.columns.duplicated().any():
        raise ValueError("Merged dataset contains duplicate columns.")

    missing = set(REQUIRED_COLUMNS) - set(data.columns)

    if missing:
        raise ValueError(f"Missing required feature columns: {sorted(missing)}")

    for column in ID_COLUMNS:
        if data[column].isna().any():
            raise ValueError(f"Missing player identifiers: {column}")

        if data[column].duplicated().any():
            raise ValueError(f"Duplicate player identifiers: {column}")

    if not pd.api.types.is_bool_dtype(data["review_required"]):
        raise ValueError("Identity review flags must be Boolean.")

    if data["review_required"].isna().any():
        raise ValueError("Missing identity review flags.")


def select_primary_population(data):
    """Select eligible players without identity review flags."""
    primary = data.loc[~data["review_required"]].copy()

    if primary.empty:
        raise ValueError("No unflagged players are available.")

    # Sorting makes split generation independent of CSV row order.
    return primary.sort_values("player_id").reset_index(drop=True)


def prepare_target(data):
    """Return validated positive market valuations in euros."""
    target = pd.to_numeric(
        data[TARGET_COLUMN],
        errors="coerce",
    ).astype(float)

    if target.isna().any() or not np.isfinite(target).all() or target.le(0).any():
        raise ValueError("Market valuation targets must be finite and positive.")

    return target


def prepare_numeric_features(data):
    """Convert approved numerical attributes to numeric values."""
    numeric = (
        data[NUMERIC_FEATURES]
        .apply(
            pd.to_numeric,
            errors="coerce",
        )
        .astype(float)
    )

    # Reject malformed observed values rather than silently treating
    # them as legitimate missing observations.
    invalid = data[NUMERIC_FEATURES].notna() & numeric.isna()

    if invalid.any().any():
        columns = invalid.columns[invalid.any()].tolist()

        raise ValueError(f"Invalid numerical feature values: {columns}")

    if np.isinf(numeric.to_numpy()).any():
        raise ValueError("Numerical features contain infinity.")

    # Missing values remain missing until a model's training
    # preprocessing pipeline is fitted.
    return numeric


def prepare_categorical_features(data):
    """Create consistent categorical inputs without fitting encoders."""
    categorical = pd.DataFrame(index=data.index)

    # The first listed FC26 position is treated as the primary role.
    primary_position = (
        data["player_positions"]
        .astype("string")
        .str.split(",")
        .str[0]
        .str.strip()
        .str.upper()
    )

    invalid_positions = primary_position.notna() & ~primary_position.isin(
        VALID_PRIMARY_POSITIONS
    )

    if invalid_positions.any():
        invalid = sorted(primary_position.loc[invalid_positions].unique())

        raise ValueError(f"Unrecognized primary positions: {invalid}")

    if primary_position.isna().any():
        raise ValueError("Missing primary player positions.")

    categorical["primary_position"] = primary_position

    for column in [
        "preferred_foot",
        "league_name",
        "body_type",
    ]:
        values = data[column].astype("string").str.strip()
        categorical[column] = values.replace("", pd.NA)

    # Use ordinary object columns and np.nan for compatibility
    # with scikit-learn categorical preprocessing.
    categorical = categorical.astype(object)

    return categorical.where(categorical.notna(), np.nan)


def validate_feature_columns(features):
    """Enforce the exact approved Configuration A feature schema."""
    if features.columns.duplicated().any():
        raise ValueError("Feature matrix contains duplicate columns.")

    forbidden = set(features.columns) & EXCLUDED_MODEL_COLUMNS

    if forbidden:
        raise ValueError(
            f"Excluded columns entered the feature matrix: {sorted(forbidden)}"
        )

    if features.columns.tolist() != FEATURE_COLUMNS:
        raise ValueError("Feature matrix does not match the approved allowlist.")


def prepare_features(data):
    """Build the primary FC26-only player feature dataset."""
    validate_input(data)

    primary = select_primary_population(data)

    identifiers = primary[ID_COLUMNS].copy()
    target = prepare_target(primary)

    numeric = prepare_numeric_features(primary)
    categorical = prepare_categorical_features(primary)

    features = pd.concat(
        [numeric, categorical],
        axis=1,
    )

    validate_feature_columns(features)

    # IDs and targets are retained for evaluation and website
    # exports, but are not part of the model feature allowlist.
    prepared = pd.concat(
        [identifiers, features, target],
        axis=1,
    )

    if len(prepared) != len(primary):
        raise ValueError("Feature preparation changed the player population.")

    return prepared.reset_index(drop=True)


def create_split_assignments(
    prepared,
    test_size=TEST_SIZE,
    random_state=RANDOM_STATE,
):
    """Generate reproducible player-level train/test assignments."""
    if prepared["player_id"].duplicated().any():
        raise ValueError("Cannot split duplicate player identifiers.")

    player_ids = np.sort(prepared["player_id"].to_numpy())

    train_ids, test_ids = train_test_split(
        player_ids,
        test_size=test_size,
        random_state=random_state,
        shuffle=True,
    )

    assignments = prepared[ID_COLUMNS].copy()

    assignments["split"] = np.where(
        assignments["player_id"].isin(test_ids),
        "test",
        "train",
    )

    # Persist cross-validation folds so every model can use
    # exactly the same training and validation players.
    assignments["cv_fold"] = -1

    sorted_train_ids = np.sort(train_ids)

    if len(sorted_train_ids) < CV_FOLDS:
        raise ValueError("Training population is too small for cross-validation.")

    splitter = KFold(
        n_splits=CV_FOLDS,
        shuffle=True,
        random_state=random_state,
    )

    for fold, (_, validation_indices) in enumerate(splitter.split(sorted_train_ids)):
        validation_ids = sorted_train_ids[validation_indices]

        assignments.loc[
            assignments["player_id"].isin(validation_ids),
            "cv_fold",
        ] = fold

    assignments = assignments.sort_values("player_id").reset_index(drop=True)

    validate_split_assignments(prepared, assignments)

    return assignments


def validate_split_assignments(prepared, assignments):
    """Check population coverage and split/fold consistency."""
    if assignments["player_id"].duplicated().any():
        raise ValueError("Duplicate split assignments.")

    if set(assignments["player_id"]) != set(prepared["player_id"]):
        raise ValueError("Split assignments do not cover the prepared population.")

    identity_check = assignments[ID_COLUMNS].merge(
        prepared[ID_COLUMNS],
        on="player_id",
        suffixes=("_assigned", "_prepared"),
        validate="one_to_one",
    )

    if (
        not identity_check["fc26_player_id_assigned"]
        .eq(identity_check["fc26_player_id_prepared"])
        .all()
    ):
        raise ValueError("Split assignment identity mismatch.")

    if not assignments["split"].isin(["train", "test"]).all():
        raise ValueError("Invalid train/test assignment.")

    train = assignments.loc[assignments["split"].eq("train")]
    test = assignments.loc[assignments["split"].eq("test")]

    if train.empty or test.empty:
        raise ValueError("Training and testing sets must be nonempty.")

    if set(train["player_id"]) & set(test["player_id"]):
        raise ValueError("Training and testing players overlap.")

    if not train["cv_fold"].isin(range(CV_FOLDS)).all():
        raise ValueError("Invalid training cross-validation folds.")

    if set(train["cv_fold"]) != set(range(CV_FOLDS)):
        raise ValueError("Missing cross-validation folds.")

    if not test["cv_fold"].eq(-1).all():
        raise ValueError("Testing players cannot belong to training CV folds.")


def build_preprocessor(
    scale_numeric=False,
    numeric_features=None,
    categorical_features=None,
):
    """Create an unfitted, reusable model preprocessing pipeline."""
    if numeric_features is None:
        numeric_features = NUMERIC_FEATURES

    if categorical_features is None:
        categorical_features = CATEGORICAL_FEATURES

    numeric_steps = [
        (
            "imputer",
            SimpleImputer(
                strategy="median",
                keep_empty_features=True,
            ),
        )
    ]

    # Linear Regression can use standardized numerical inputs.
    # Tree-based models do not require numerical scaling.
    if scale_numeric:
        numeric_steps.append(("scaler", StandardScaler()))

    numeric_pipeline = Pipeline(numeric_steps)

    categorical_pipeline = Pipeline(
        [
            (
                "imputer",
                SimpleImputer(
                    strategy="constant",
                    fill_value="__MISSING__",
                ),
            ),
            (
                "encoder",
                OneHotEncoder(
                    handle_unknown="ignore",
                    sparse_output=False,
                ),
            ),
        ]
    )

    # Returning an unfitted transformer allows the entire
    # preprocessing/model pipeline to be fitted inside each CV fold.
    return ColumnTransformer(
        transformers=[
            (
                "numeric",
                numeric_pipeline,
                numeric_features,
            ),
            (
                "categorical",
                categorical_pipeline,
                categorical_features,
            ),
        ],
        remainder="drop",
    )


def load_model_data(
    feature_path=None,
    split_path=None,
):
    """Load prepared features with their saved split assignments."""
    if feature_path is None:
        feature_path = INTERMEDIATE_DIR / "ml_features_a.csv"

    if split_path is None:
        split_path = INTERMEDIATE_DIR / "ml_split_assignments.csv"

    prepared = pd.read_csv(feature_path)
    assignments = pd.read_csv(split_path)

    validate_feature_columns(prepared.drop(columns=[*ID_COLUMNS, TARGET_COLUMN]))

    validate_split_assignments(prepared, assignments)
    prepare_target(prepared)

    # Normalize categorical missing values after CSV loading.
    for column in CATEGORICAL_FEATURES:
        values = prepared[column].astype(object)

        prepared[column] = values.where(
            values.notna(),
            np.nan,
        )

    return prepared.merge(
        assignments[["player_id", "split", "cv_fold"]],
        on="player_id",
        how="inner",
        validate="one_to_one",
    )


def get_train_test_data(data):
    """Return model inputs and targets without identifiers."""
    train = data.loc[data["split"].eq("train")]
    test = data.loc[data["split"].eq("test")]

    if train.empty or test.empty:
        raise ValueError("Missing training or testing population.")

    return (
        train[FEATURE_COLUMNS].copy(),
        test[FEATURE_COLUMNS].copy(),
        train[TARGET_COLUMN].copy(),
        test[TARGET_COLUMN].copy(),
    )


def create_feature_report(
    original,
    prepared,
    assignments,
):
    """Summarize feature selection and reproducible data splits."""
    target = prepared[TARGET_COLUMN]

    train = assignments.loc[assignments["split"].eq("train")]
    test = assignments.loc[assignments["split"].eq("test")]

    missing_counts = prepared[FEATURE_COLUMNS].isna().sum()

    return {
        "configuration": "A",
        "description": "FC26-only player attributes",
        "random_state": RANDOM_STATE,
        "test_size": TEST_SIZE,
        "cv_folds": CV_FOLDS,
        "original_players": len(original),
        "primary_players": len(prepared),
        "excluded_flagged_players": (len(original) - len(prepared)),
        "numeric_feature_count": len(NUMERIC_FEATURES),
        "categorical_feature_count": len(CATEGORICAL_FEATURES),
        "total_feature_count": len(FEATURE_COLUMNS),
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "target_column": TARGET_COLUMN,
        "training_players": len(train),
        "testing_players": len(test),
        "training_cv_fold_counts": {
            str(fold): int(count)
            for fold, count in train["cv_fold"].value_counts().sort_index().items()
        },
        "missing_feature_values": {
            column: int(count) for column, count in missing_counts.items() if count > 0
        },
        "target_statistics_eur": {
            "minimum": float(target.min()),
            "median": float(target.median()),
            "mean": round(float(target.mean()), 2),
            "maximum": float(target.max()),
            "skewness": (
                round(float(target.skew()), 4) if pd.notna(target.skew()) else None
            ),
        },
        "preprocessing_fitted": False,
        "historical_performance_included": False,
    }


def export_results(
    prepared,
    assignments,
    report,
    output_dir=INTERMEDIATE_DIR,
):
    """Export prepared features, shared splits, and diagnostics."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    prepared.sort_values("player_id").to_csv(
        output_dir / "ml_features_a.csv",
        index=False,
    )

    assignments.sort_values("player_id").to_csv(
        output_dir / "ml_split_assignments.csv",
        index=False,
    )

    report_path = output_dir / "ml_feature_report.json"

    report_path.write_text(
        json.dumps(report, indent=4, allow_nan=False) + "\n",
        encoding="utf-8",
    )


def main():
    """Prepare and export the primary FC26-only ML dataset."""
    print("Loading integrated player features...")

    original = pd.read_csv(
        MERGED_PATH,
        low_memory=False,
    )

    print(f"Integrated players: {len(original):,}")
    print("\nPreparing approved FC26 features...")

    prepared = prepare_features(original)
    assignments = create_split_assignments(prepared)

    report = create_feature_report(
        original,
        prepared,
        assignments,
    )

    export_results(
        prepared,
        assignments,
        report,
    )

    print("\nML feature preparation results:")
    print(json.dumps(report, indent=4))

    print("\nOutput files:")
    print(INTERMEDIATE_DIR / "ml_features_a.csv")
    print(INTERMEDIATE_DIR / "ml_split_assignments.csv")
    print(INTERMEDIATE_DIR / "ml_feature_report.json")

    print("\nML feature preparation validation passed.")


if __name__ == "__main__":
    main()
