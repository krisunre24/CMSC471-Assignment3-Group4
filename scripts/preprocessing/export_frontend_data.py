"""Export cleaned player data for the D3 scouting and squad-building interface.

Usage:
    python -m scripts.preprocessing.export_frontend_data
"""

import argparse
import json
import math
import re
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
INTERMEDIATE_DIR = ROOT / "data" / "intermediate"
PROCESSED_DIR = ROOT / "data" / "processed"

SNAPSHOT_DATE = "2025-09-19"

POSITION_COLUMNS = [
    "ls",
    "st",
    "rs",
    "lw",
    "lf",
    "cf",
    "rf",
    "rw",
    "lam",
    "cam",
    "ram",
    "lm",
    "lcm",
    "cm",
    "rcm",
    "rm",
    "lwb",
    "ldm",
    "cdm",
    "rdm",
    "rwb",
    "lb",
    "lcb",
    "cb",
    "rcb",
    "rb",
    "gk",
]

OUTFIELD_ATTRIBUTES = {
    "pace": "pace",
    "shooting": "shooting",
    "passing": "passing",
    "dribbling": "dribbling",
    "defending": "defending",
    "physical": "physic",
}

GOALKEEPER_ATTRIBUTES = {
    "diving": "goalkeeping_diving",
    "handling": "goalkeeping_handling",
    "kicking": "goalkeeping_kicking",
    "reflexes": "goalkeeping_reflexes",
    "speed": "goalkeeping_speed",
    "positioning": "goalkeeping_positioning",
}

ADDITIONAL_ATTRIBUTES = {
    "acceleration": "movement_acceleration",
    "sprint_speed": "movement_sprint_speed",
    "stamina": "power_stamina",
    "strength": "power_strength",
    "vision": "mentality_vision",
    "finishing": "attacking_finishing",
    "crossing": "attacking_crossing",
    "short_passing": "attacking_short_passing",
    "long_passing": "skill_long_passing",
    "interceptions": "mentality_interceptions",
    "standing_tackle": "defending_standing_tackle",
    "marking": "defending_marking_awareness",
    "composure": "mentality_composure",
    "ball_control": "skill_ball_control",
    "heading": "attacking_heading_accuracy",
}

PLAYER_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "review_required",
    "short_name",
    "long_name",
    "age",
    "height_cm",
    "weight_kg",
    "nationality_id",
    "nationality_name",
    "club_team_id",
    "club_name",
    "league_id",
    "league_name",
    "league_level",
    "overall",
    "potential",
    "player_positions",
    "preferred_foot",
    "weak_foot",
    "skill_moves",
    "market_value_in_eur",
    "valuation_date",
    "valuation_age_days",
    "fifa_update_date",
    "transfer_count",
    "latest_transfer_date",
    "latest_transfer_fee_eur",
    "latest_transfer_fee_ambiguous",
    "known_fee_count",
    "player_face_url",
    *POSITION_COLUMNS,
    *OUTFIELD_ATTRIBUTES.values(),
    *GOALKEEPER_ATTRIBUTES.values(),
    *ADDITIONAL_ATTRIBUTES.values(),
]

PREDICTION_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "market_value_in_eur",
    "predicted_market_value_eur",
    "valuation_gap_eur",
    "prediction_source",
]

TRANSFER_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "transfer_date",
    "transfer_season",
    "from_club_name",
    "to_club_name",
    "transfer_fee_eur",
    "market_value_at_transfer_eur",
]


def validate_columns(data, required_columns, name):
    """Reject inputs that do not satisfy the expected schema."""
    missing = set(required_columns) - set(data.columns)

    if missing:
        raise ValueError(f"{name} is missing required columns: {sorted(missing)}")


def optional_text(value):
    """Preserve missing text as JSON null."""
    if pd.isna(value):
        return None

    text = str(value).strip()
    return text if text else None


def optional_number(value):
    """Convert pandas values into finite JSON-compatible numbers."""
    if pd.isna(value):
        return None

    number = float(value)

    if not math.isfinite(number):
        raise ValueError(f"Nonfinite numeric value: {value}")

    return int(number) if number.is_integer() else number


def optional_date(value):
    """Return a date without unnecessary timestamp information."""
    if pd.isna(value):
        return None

    return pd.Timestamp(value).strftime("%Y-%m-%d")


def required_integer(value):
    """Validate required integer-valued identifiers and ratings."""
    number = optional_number(value)

    if number is None or not isinstance(number, int):
        raise ValueError(f"Expected an integer, received: {value}")

    return number


def parse_boolean(value):
    """Avoid treating the string 'False' as a true value."""
    normalized = str(value).strip().lower()

    if normalized == "true":
        return True

    if normalized == "false":
        return False

    raise ValueError(f"Invalid boolean value: {value}")


def parse_position_rating(value):
    """Preserve the base rating and its original modifier."""
    if pd.isna(value):
        raise ValueError("Missing position-specific rating.")

    raw = str(value).strip()

    # The source contains values such as 90+3 and 79+-2.
    match = re.fullmatch(r"(\d+)(?:\+(-?\d+)|(-\d+))?", raw)

    if match is None:
        raise ValueError(f"Invalid position rating: {raw}")

    base = int(match.group(1))
    modifier = int(match.group(2) or match.group(3) or 0)

    if not 0 <= base <= 100:
        raise ValueError(f"Position rating outside expected range: {raw}")

    return {
        "base": base,
        "modifier": modifier,
        "raw": raw,
    }


def parse_positions(value):
    """Convert comma-separated positions into an ordered list."""
    if pd.isna(value):
        raise ValueError("Missing player positions.")

    positions = [
        position.strip().upper()
        for position in str(value).split(",")
        if position.strip()
    ]

    if not positions:
        raise ValueError("Player has no listed positions.")

    return list(dict.fromkeys(positions))


def prepare_player_data(players, predictions):
    """Join the primary player population with model predictions."""
    validate_columns(players, PLAYER_COLUMNS, "Integrated player data")
    validate_columns(predictions, PREDICTION_COLUMNS, "Predictions")

    # Exclude uncertain identities from the primary frontend population.
    review_flags = players["review_required"].map(parse_boolean)
    selected = players.loc[~review_flags].copy()

    for name, data in [
        ("Selected players", selected),
        ("Predictions", predictions),
    ]:
        for column in ["player_id", "fc26_player_id"]:
            if data[column].isna().any():
                raise ValueError(f"{name} contains missing {column}.")

            if not data[column].is_unique:
                raise ValueError(f"{name} contains duplicate {column}.")

    if selected.empty:
        raise ValueError("No eligible frontend players.")

    # Join using both identifiers to protect against identity mismatches.
    merged = selected.merge(
        predictions[PREDICTION_COLUMNS],
        on=["player_id", "fc26_player_id"],
        how="left",
        suffixes=("", "_prediction"),
        validate="one_to_one",
        indicator=True,
    )

    if not merged["_merge"].eq("both").all():
        raise ValueError("Some frontend players lack matching predictions.")

    if len(predictions) != len(selected):
        raise ValueError("Prediction population differs from player population.")

    if (
        not merged["market_value_in_eur"]
        .eq(merged["market_value_in_eur_prediction"])
        .all()
    ):
        raise ValueError("Listed valuations disagree with prediction targets.")

    valid_sources = {"training_cv", "holdout"}

    if not merged["prediction_source"].isin(valid_sources).all():
        raise ValueError("Unexpected prediction source.")

    return merged.sort_values("player_id")


def build_player_record(row):
    """Convert one integrated player into the shared frontend schema."""
    positions = parse_positions(row["player_positions"])
    primary_position = positions[0]
    is_goalkeeper = primary_position == "GK"

    listed_value = optional_number(row["market_value_in_eur"])
    predicted_value = optional_number(row["predicted_market_value_eur"])
    valuation_gap = optional_number(row["valuation_gap_eur"])

    if listed_value is None or listed_value <= 0:
        raise ValueError("Listed valuation must be positive.")

    if predicted_value is None or predicted_value < 0:
        raise ValueError("Predicted valuation must be nonnegative.")

    if valuation_gap is None or not math.isclose(
        valuation_gap,
        predicted_value - listed_value,
        rel_tol=1e-9,
        abs_tol=1e-5,
    ):
        raise ValueError("Incorrect valuation gap.")

    position_ratings = {
        position.upper(): parse_position_rating(row[position])
        for position in POSITION_COLUMNS
    }

    # Goalkeepers and outfield players use different radar dimensions.
    radar_columns = GOALKEEPER_ATTRIBUTES if is_goalkeeper else OUTFIELD_ATTRIBUTES

    radar_attributes = {
        name: optional_number(row[column]) for name, column in radar_columns.items()
    }

    if any(value is None for value in radar_attributes.values()):
        raise ValueError(f"Incomplete radar attributes for player {row['player_id']}.")

    if any(not 0 <= value <= 100 for value in radar_attributes.values()):
        raise ValueError("Radar attribute outside expected range.")

    valuation_date = optional_date(row["valuation_date"])
    snapshot_date = optional_date(row["fifa_update_date"])

    if snapshot_date != SNAPSHOT_DATE:
        raise ValueError("Unexpected FC26 snapshot date.")

    if valuation_date is None or valuation_date > SNAPSHOT_DATE:
        raise ValueError("Invalid historical valuation date.")

    return {
        "player_id": required_integer(row["player_id"]),
        "fc26_player_id": required_integer(row["fc26_player_id"]),
        "short_name": optional_text(row["short_name"]),
        "long_name": optional_text(row["long_name"]),
        "age": required_integer(row["age"]),
        "height_cm": optional_number(row["height_cm"]),
        "weight_kg": optional_number(row["weight_kg"]),
        "nationality_id": optional_number(row["nationality_id"]),
        "nationality_name": optional_text(row["nationality_name"]),
        "club_team_id": optional_number(row["club_team_id"]),
        "club_name": optional_text(row["club_name"]),
        "league_id": optional_number(row["league_id"]),
        "league_name": optional_text(row["league_name"]),
        "league_level": optional_number(row["league_level"]),
        "overall": required_integer(row["overall"]),
        "potential": required_integer(row["potential"]),
        "primary_position": primary_position,
        "positions": positions,
        "is_goalkeeper": is_goalkeeper,
        "preferred_foot": optional_text(row["preferred_foot"]),
        "weak_foot": optional_number(row["weak_foot"]),
        "skill_moves": optional_number(row["skill_moves"]),
        "market_value_in_eur": listed_value,
        "valuation_date": valuation_date,
        "valuation_age_days": required_integer(row["valuation_age_days"]),
        "predicted_market_value_eur": predicted_value,
        "valuation_gap_eur": valuation_gap,
        "prediction_source": row["prediction_source"],
        "position_ratings": position_ratings,
        "radar_attributes": radar_attributes,
        "additional_attributes": {
            name: optional_number(row[column])
            for name, column in ADDITIONAL_ATTRIBUTES.items()
        },
        "transfer_count": required_integer(row["transfer_count"]),
        "known_fee_count": required_integer(row["known_fee_count"]),
        "latest_transfer_date": optional_date(row["latest_transfer_date"]),
        "latest_transfer_fee_eur": optional_number(row["latest_transfer_fee_eur"]),
        "latest_transfer_fee_ambiguous": parse_boolean(
            row["latest_transfer_fee_ambiguous"]
        ),
        "player_face_url": optional_text(row["player_face_url"]),
    }


def build_transfer_history(transfers, players):
    """Group historical transfers by canonical player identifier."""
    validate_columns(transfers, TRANSFER_COLUMNS, "Transfer history")

    identities = players[["player_id", "fc26_player_id"]]

    # Keep only transfers belonging to the selected frontend players.
    selected = transfers.loc[
        transfers["player_id"].isin(identities["player_id"])
    ].copy()

    selected = selected.merge(
        identities,
        on=["player_id", "fc26_player_id"],
        how="left",
        validate="many_to_one",
        indicator=True,
    )

    if not selected["_merge"].eq("both").all():
        raise ValueError("Transfer history contains mismatched identities.")

    selected["transfer_date"] = pd.to_datetime(
        selected["transfer_date"],
        errors="raise",
    )

    if selected["transfer_date"].isna().any():
        raise ValueError("Transfer history contains missing dates.")

    if selected["transfer_date"].gt(pd.Timestamp(SNAPSHOT_DATE)).any():
        raise ValueError("Transfer history contains future records.")

    selected = selected.sort_values(
        ["player_id", "transfer_date"],
        ascending=[True, False],
    )

    history = {str(player_id): [] for player_id in identities["player_id"]}

    for row in selected.to_dict("records"):
        player_id = str(required_integer(row["player_id"]))

        fee = optional_number(row["transfer_fee_eur"])
        market_value = optional_number(row["market_value_at_transfer_eur"])

        if fee is not None and fee < 0:
            raise ValueError("Negative historical transfer fee.")

        history[player_id].append(
            {
                "transfer_date": optional_date(row["transfer_date"]),
                "transfer_season": optional_text(row["transfer_season"]),
                "from_club_name": optional_text(row["from_club_name"]),
                "to_club_name": optional_text(row["to_club_name"]),
                "transfer_fee_eur": fee,
                "market_value_at_transfer_eur": market_value,
            }
        )

    return history


def validate_exports(players, history):
    """Check consistency across the generated frontend datasets."""
    player_ids = {str(player["player_id"]) for player in players}

    if len(player_ids) != len(players):
        raise ValueError("Duplicate exported player IDs.")

    if player_ids != set(history):
        raise ValueError("Player and transfer history IDs disagree.")

    for player in players:
        records = history[str(player["player_id"])]

        if len(records) != player["transfer_count"]:
            raise ValueError(f"Transfer count mismatch for {player['player_id']}.")

        known_fees = sum(record["transfer_fee_eur"] is not None for record in records)

        if known_fees != player["known_fee_count"]:
            raise ValueError("Known transfer fee count mismatch.")

        if len(player["position_ratings"]) != len(POSITION_COLUMNS):
            raise ValueError("Incomplete positional ratings.")

        if len(player["radar_attributes"]) != 6:
            raise ValueError("Incomplete radar dimensions.")


def build_metadata(players, history, model_results):
    """Describe the exported data and prediction model."""
    goalkeeper_count = sum(player["is_goalkeeper"] for player in players)

    return {
        "schema_version": 1,
        "snapshot_date": SNAPSHOT_DATE,
        "currency": "EUR",
        "player_count": len(players),
        "goalkeeper_count": goalkeeper_count,
        "outfield_count": len(players) - goalkeeper_count,
        "transfer_record_count": sum(len(records) for records in history.values()),
        "population": "eligible_unflagged_matched_players",
        "position_rating_policy": "base_rating_provisional",
        "prediction_model": {
            "experiment_id": model_results["experiment_id"],
            "model_name": model_results["model_name"],
            "configuration": model_results["configuration"],
            "target_transformation": model_results["selected_target_transformation"],
            "selection_metric": model_results["selection_metric"],
            "holdout_metrics": model_results["holdout"]["metrics"],
            "status": (
                "final" if model_results["experiment_id"] == "A3" else "provisional"
            ),
        },
        "sources": [
            {
                "name": "FC26 Player Data",
                "url": (
                    "https://www.kaggle.com/datasets/rovnez/fc-26-fifa-26-player-data"
                ),
            },
            {
                "name": "Transfermarkt Player Scores",
                "url": ("https://www.kaggle.com/datasets/davidcariboo/player-scores"),
            },
        ],
    }


def write_json(path, data):
    """Write compact, strict JSON suitable for browser loading."""
    path.parent.mkdir(parents=True, exist_ok=True)

    content = json.dumps(
        data,
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    )

    path.write_text(content + "\n", encoding="utf-8")


def export_frontend_data(
    player_path,
    prediction_path,
    transfer_path,
    model_results_path,
    output_dir,
):
    """Generate the complete frontend player data package."""
    players = pd.read_csv(player_path, low_memory=False)
    predictions = pd.read_csv(prediction_path)
    transfers = pd.read_csv(transfer_path, low_memory=False)

    model_results = json.loads(model_results_path.read_text(encoding="utf-8"))

    merged = prepare_player_data(players, predictions)

    player_records = [build_player_record(row) for row in merged.to_dict("records")]

    history = build_transfer_history(transfers, merged)

    validate_exports(player_records, history)

    metadata = build_metadata(
        player_records,
        history,
        model_results,
    )

    # Validate JSON serialization before writing any output files.
    for dataset in [player_records, history, metadata]:
        json.dumps(dataset, allow_nan=False)

    outputs = {
        "players.json": player_records,
        "transfer_history.json": history,
        "metadata.json": metadata,
    }

    for filename, dataset in outputs.items():
        path = output_dir / filename
        write_json(path, dataset)

        print(f"Exported {filename}: {path.stat().st_size:,} bytes")

    return metadata


def main():
    """Load command-line options and export frontend datasets."""
    parser = argparse.ArgumentParser(
        description="Export website-ready soccer player data."
    )

    parser.add_argument(
        "--experiment",
        default="a3",
        help="Model experiment identifier, such as a1 or a3.",
    )

    parser.add_argument(
        "--output-dir",
        type=Path,
        default=PROCESSED_DIR,
        help="Destination directory for generated JSON files.",
    )

    args = parser.parse_args()
    experiment = args.experiment.lower()
    results_dir = INTERMEDIATE_DIR / "model_results"

    print("=" * 70)
    print("FRONTEND DATA EXPORT")
    print("=" * 70)

    metadata = export_frontend_data(
        player_path=INTERMEDIATE_DIR / "merged_features.csv",
        prediction_path=results_dir / f"{experiment}_predictions.csv",
        transfer_path=INTERMEDIATE_DIR / "transfer_history.csv",
        model_results_path=results_dir / f"{experiment}_results.json",
        output_dir=args.output_dir,
    )

    print("\nExport summary:")
    print(f"Players: {metadata['player_count']:,}")
    print(f"Goalkeepers: {metadata['goalkeeper_count']:,}")
    print(f"Outfield players: {metadata['outfield_count']:,}")
    print(f"Transfer records: {metadata['transfer_record_count']:,}")

    print(
        "Prediction model: "
        f"{metadata['prediction_model']['model_name']} "
        f"({metadata['prediction_model']['experiment_id']})"
    )

    print("\nFrontend data export completed successfully.")


if __name__ == "__main__":
    main()
