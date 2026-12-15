"""Regression tests for the website-ready player data exporter.

Usage:
    python -m pytest tests/test_export_frontend_data.py -v
"""

import json

import pandas as pd
import pytest

from scripts.preprocessing.export_frontend_data import (
    ADDITIONAL_ATTRIBUTES,
    GOALKEEPER_ATTRIBUTES,
    OUTFIELD_ATTRIBUTES,
    POSITION_COLUMNS,
    build_metadata,
    build_player_record,
    build_transfer_history,
    optional_date,
    optional_number,
    optional_text,
    parse_boolean,
    parse_position_rating,
    parse_positions,
    prepare_player_data,
    validate_exports,
    write_json,
)


@pytest.fixture
def player_row():
    """Create a synthetic outfield player for isolated unit tests."""
    row = {
        "player_id": 1001,
        "fc26_player_id": 2001,
        "review_required": False,
        "short_name": "Test Player",
        "long_name": "Example Test Player",
        "age": 25,
        "height_cm": 180,
        "weight_kg": 75,
        "nationality_id": 18,
        "nationality_name": "France",
        "club_team_id": 10,
        "club_name": "Example Club",
        "league_id": 20,
        "league_name": "Example League",
        "league_level": 1,
        "overall": 80,
        "potential": 85,
        "player_positions": "ST, LW",
        "preferred_foot": "Right",
        "weak_foot": 4,
        "skill_moves": 4,
        "market_value_in_eur": 10000000,
        "valuation_date": "2025-09-01",
        "valuation_age_days": 18,
        "fifa_update_date": "2025-09-19",
        "predicted_market_value_eur": 12000000,
        "valuation_gap_eur": 2000000,
        "prediction_source": "training_cv",
        "transfer_count": 2,
        "known_fee_count": 1,
        "latest_transfer_date": "2025-07-01",
        "latest_transfer_fee_eur": 0,
        "latest_transfer_fee_ambiguous": False,
        "player_face_url": None,
    }

    # Populate all required positional and technical attributes.
    row.update(dict.fromkeys(POSITION_COLUMNS, "75+2"))
    row.update(dict.fromkeys(OUTFIELD_ATTRIBUTES.values(), 80))
    row.update(dict.fromkeys(GOALKEEPER_ATTRIBUTES.values(), 15))
    row.update(dict.fromkeys(ADDITIONAL_ATTRIBUTES.values(), 70))

    # Goalkeeper speed is structurally missing for outfield players.
    row["goalkeeping_speed"] = None

    return row


@pytest.fixture
def prediction_data(player_row):
    """Create a prediction matching the synthetic player's identity."""
    return pd.DataFrame(
        [
            {
                "player_id": player_row["player_id"],
                "fc26_player_id": player_row["fc26_player_id"],
                "market_value_in_eur": 10000000,
                "predicted_market_value_eur": 12000000,
                "valuation_gap_eur": 2000000,
                "prediction_source": "training_cv",
            }
        ]
    )


@pytest.fixture
def integrated_players(player_row):
    """Represent integrated data before predictions are joined."""
    prediction_columns = [
        "predicted_market_value_eur",
        "valuation_gap_eur",
        "prediction_source",
    ]

    return pd.DataFrame([player_row]).drop(columns=prediction_columns)


@pytest.fixture
def transfer_data():
    """Include both a recorded zero fee and an unknown fee."""
    return pd.DataFrame(
        [
            {
                "player_id": 1001,
                "fc26_player_id": 2001,
                "transfer_date": "2023-07-01",
                "transfer_season": "23/24",
                "from_club_name": "Club A",
                "to_club_name": "Club B",
                "transfer_fee_eur": None,
                "market_value_at_transfer_eur": 5000000,
            },
            {
                "player_id": 1001,
                "fc26_player_id": 2001,
                "transfer_date": "2025-07-01",
                "transfer_season": "25/26",
                "from_club_name": "Club B",
                "to_club_name": "Club C",
                "transfer_fee_eur": 0,
                "market_value_at_transfer_eur": 10000000,
            },
        ]
    )


# Position rating parsing and basic data conversions.


@pytest.mark.parametrize(
    ("raw", "base", "modifier"),
    [
        ("90+3", 90, 3),
        ("79+-2", 79, -2),
        ("90+0", 90, 0),
        ("75", 75, 0),
        ("79-2", 79, -2),
    ],
)
def test_parse_position_rating(raw, base, modifier):
    assert parse_position_rating(raw) == {
        "base": base,
        "modifier": modifier,
        "raw": raw,
    }


@pytest.mark.parametrize(
    "value",
    [None, "invalid", "90+abc", "101+2"],
)
def test_invalid_position_rating(value):
    with pytest.raises(ValueError):
        parse_position_rating(value)


def test_parse_positions_preserves_order():
    assert parse_positions("ST, LW, ST, cm") == [
        "ST",
        "LW",
        "CM",
    ]


def test_missing_positions_are_rejected():
    with pytest.raises(ValueError):
        parse_positions(None)


def test_optional_values_preserve_missingness():
    assert optional_number(None) is None
    assert optional_number(float("nan")) is None
    assert optional_number(0) == 0
    assert optional_number(12.5) == 12.5

    assert optional_text(None) is None
    assert optional_text("   ") is None
    assert optional_text(" Example ") == "Example"

    assert optional_date(None) is None
    assert optional_date("2025-09-19 00:00:00") == "2025-09-19"


def test_nonfinite_number_is_rejected():
    with pytest.raises(ValueError):
        optional_number(float("inf"))


def test_boolean_conversion():
    assert parse_boolean(True) is True
    assert parse_boolean(False) is False
    assert parse_boolean("True") is True
    assert parse_boolean("False") is False

    with pytest.raises(ValueError):
        parse_boolean("unknown")


# Player identity and prediction alignment.


def test_prepare_player_data(
    integrated_players,
    prediction_data,
):
    merged = prepare_player_data(
        integrated_players,
        prediction_data,
    )

    assert len(merged) == 1
    assert merged.iloc[0]["player_id"] == 1001
    assert merged.iloc[0]["predicted_market_value_eur"] == 12000000


def test_flagged_players_are_excluded(
    integrated_players,
    prediction_data,
):
    flagged = integrated_players.copy()

    flagged["player_id"] = 1002
    flagged["fc26_player_id"] = 2002
    flagged["review_required"] = True

    players = pd.concat(
        [integrated_players, flagged],
        ignore_index=True,
    )

    merged = prepare_player_data(players, prediction_data)

    assert merged["player_id"].tolist() == [1001]


def test_duplicate_prediction_identity_is_rejected(
    integrated_players,
    prediction_data,
):
    duplicates = pd.concat(
        [prediction_data, prediction_data],
        ignore_index=True,
    )

    with pytest.raises(ValueError):
        prepare_player_data(integrated_players, duplicates)


def test_mismatched_fc26_identity_is_rejected(
    integrated_players,
    prediction_data,
):
    prediction_data["fc26_player_id"] = 9999

    with pytest.raises(ValueError):
        prepare_player_data(
            integrated_players,
            prediction_data,
        )


def test_inconsistent_listed_valuation_is_rejected(
    integrated_players,
    prediction_data,
):
    prediction_data["market_value_in_eur"] = 999999

    with pytest.raises(ValueError):
        prepare_player_data(
            integrated_players,
            prediction_data,
        )


def test_invalid_prediction_source_is_rejected(
    integrated_players,
    prediction_data,
):
    prediction_data["prediction_source"] = "in_sample"

    with pytest.raises(ValueError):
        prepare_player_data(
            integrated_players,
            prediction_data,
        )


# Role-specific player records and valuation validation.


def test_outfield_player_record(player_row):
    record = build_player_record(player_row)

    assert record["player_id"] == 1001
    assert record["primary_position"] == "ST"
    assert record["positions"] == ["ST", "LW"]
    assert record["is_goalkeeper"] is False

    assert len(record["position_ratings"]) == 27

    assert record["position_ratings"]["ST"] == {
        "base": 75,
        "modifier": 2,
        "raw": "75+2",
    }

    assert set(record["radar_attributes"]) == set(OUTFIELD_ATTRIBUTES)

    assert record["radar_attributes"]["pace"] == 80
    assert record["radar_attributes"]["physical"] == 80
    assert record["valuation_gap_eur"] == 2000000


def test_goalkeeper_record(player_row):
    player_row["player_positions"] = "GK"

    # Missing outfield attributes must not invalidate a goalkeeper.
    for column in OUTFIELD_ATTRIBUTES.values():
        player_row[column] = None

    for column in GOALKEEPER_ATTRIBUTES.values():
        player_row[column] = 85

    record = build_player_record(player_row)

    assert record["is_goalkeeper"] is True
    assert record["primary_position"] == "GK"

    assert set(record["radar_attributes"]) == set(GOALKEEPER_ATTRIBUTES)

    assert record["radar_attributes"]["speed"] == 85
    assert "pace" not in record["radar_attributes"]


def test_missing_required_radar_attribute_is_rejected(
    player_row,
):
    player_row["pace"] = None

    with pytest.raises(ValueError):
        build_player_record(player_row)


@pytest.mark.parametrize(
    ("column", "value"),
    [
        ("market_value_in_eur", 0),
        ("predicted_market_value_eur", -100),
        ("valuation_gap_eur", 999),
        ("valuation_date", "2025-09-20"),
        ("fifa_update_date", "2025-09-20"),
        ("pace", 101),
    ],
)
def test_invalid_player_values_are_rejected(
    player_row,
    column,
    value,
):
    player_row[column] = value

    with pytest.raises(ValueError):
        build_player_record(player_row)


# Transfer history and cross-file consistency.


def test_transfer_history_preserves_zero_and_missing_fees(
    transfer_data,
    integrated_players,
):
    history = build_transfer_history(
        transfer_data,
        integrated_players,
    )

    records = history["1001"]

    assert len(records) == 2

    # Transfers should appear in reverse chronological order.
    assert records[0]["transfer_date"] == "2025-07-01"
    assert records[0]["transfer_fee_eur"] == 0
    assert records[1]["transfer_fee_eur"] is None


def test_future_transfer_is_rejected(
    transfer_data,
    integrated_players,
):
    transfer_data.loc[0, "transfer_date"] = "2025-09-20"

    with pytest.raises(ValueError):
        build_transfer_history(
            transfer_data,
            integrated_players,
        )


def test_transfer_identity_mismatch_is_rejected(
    transfer_data,
    integrated_players,
):
    transfer_data.loc[0, "fc26_player_id"] = 9999

    with pytest.raises(ValueError):
        build_transfer_history(
            transfer_data,
            integrated_players,
        )


def test_consistent_exports_pass_validation(
    player_row,
    transfer_data,
    integrated_players,
):
    players = [build_player_record(player_row)]

    history = build_transfer_history(
        transfer_data,
        integrated_players,
    )

    validate_exports(players, history)


def test_inconsistent_transfer_count_is_rejected(
    player_row,
    transfer_data,
    integrated_players,
):
    players = [build_player_record(player_row)]

    history = build_transfer_history(
        transfer_data,
        integrated_players,
    )

    history["1001"].pop()

    with pytest.raises(ValueError):
        validate_exports(players, history)


# Metadata and browser-compatible JSON serialization.


@pytest.mark.parametrize(
    "experiment_id, model_name, configuration, expected_status",
    [
        ("A1", "Linear Regression", "A", "provisional"),
        ("A2", "Random Forest", "A", "provisional"),
        ("A3", "XGBoost", "A", "final"),
        ("B1", "Linear Regression", "B", "provisional"),
        ("B2", "Random Forest", "B", "provisional"),
        ("B3", "XGBoost", "B", "provisional"),
    ],
)
def test_model_metadata(
    player_row,
    transfer_data,
    integrated_players,
    experiment_id,
    model_name,
    configuration,
    expected_status,
):
    players = [build_player_record(player_row)]

    history = build_transfer_history(
        transfer_data,
        integrated_players,
    )

    model_results = {
        "experiment_id": experiment_id,
        "model_name": model_name,
        "configuration": configuration,
        "selected_target_transformation": "log1p",
        "selection_metric": "pooled_cv_mae",
        "holdout": {
            "metrics": {
                "mae": 1000000,
                "rmse": 2000000,
                "r2": 0.8,
            }
        },
    }

    metadata = build_metadata(
        players,
        history,
        model_results,
    )

    assert metadata["schema_version"] == 1
    assert metadata["snapshot_date"] == "2025-09-19"
    assert metadata["currency"] == "EUR"
    assert metadata["player_count"] == 1
    assert metadata["goalkeeper_count"] == 0
    assert metadata["outfield_count"] == 1
    assert metadata["transfer_record_count"] == 2

    prediction_model = metadata["prediction_model"]

    assert prediction_model["experiment_id"] == experiment_id
    assert prediction_model["model_name"] == model_name
    assert prediction_model["configuration"] == configuration
    assert prediction_model["status"] == expected_status
    assert prediction_model["target_transformation"] == "log1p"
    assert prediction_model["selection_metric"] == "pooled_cv_mae"
    assert prediction_model["holdout_metrics"] == (model_results["holdout"]["metrics"])


def test_json_serialization_preserves_unicode_and_null(
    tmp_path,
):
    path = tmp_path / "players.json"

    data = {
        "name": "Mbappé",
        "missing_fee": None,
        "recorded_fee": 0,
    }

    write_json(path, data)

    content = path.read_text(encoding="utf-8")

    assert "Mbappé" in content
    assert json.loads(content) == data


def test_json_serialization_rejects_nonfinite_values(
    tmp_path,
):
    path = tmp_path / "invalid.json"

    with pytest.raises(ValueError):
        write_json(path, {"value": float("nan")})

    assert not path.exists()
