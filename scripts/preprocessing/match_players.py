"""
Match FC26 and Transfermarkt players using normalized names,
birth dates, and supporting identity attributes.

Exports validated player mappings, unmatched records, identity
review flags, and matching statistics for downstream processing.

Usage: python scripts/preprocessing/match_players.py
"""

import json
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import pandas as pd
from rapidfuzz import fuzz

# Resolve paths relative to the project root so the script can
# be executed from different working directories.
ROOT = Path(__file__).resolve().parents[2]

FC_PATH = ROOT / "data/raw/fc26/FC26_20250921.csv"
TM_PATH = ROOT / "data/raw/transfermarkt/players.csv"
OUTPUT_DIR = ROOT / "data/intermediate"


# Centralized matching thresholds allow controlled adjustments
# after evaluating matching accuracy and coverage.
FUZZY_THRESHOLD = 90
MIN_SCORE_MARGIN = 8
HEIGHT_TOLERANCE = 3

MIN_VALID_HEIGHT = 140
MAX_VALID_HEIGHT = 230


# Some Latin characters are not converted by Unicode decomposition.
CHARACTER_TRANSLATIONS = str.maketrans(
    {
        "ł": "l",
        "ø": "o",
        "ð": "d",
        "æ": "ae",
        "œ": "oe",
        "đ": "d",
        "þ": "th",
        "ı": "i",
    }
)


# Standardize equivalent country names without treating
# different nationalities as interchangeable.
NATIONALITY_ALIASES = {
    "turkiye": "turkey",
    "czechia": "czech republic",
    "korea republic": "south korea",
    "korea south": "south korea",
    "republic of korea": "south korea",
    "united states of america": "united states",
    "usa": "united states",
    "ivory coast": "cote d ivoire",
    "bosnia herzegovina": "bosnia and herzegovina",
    "republic of ireland": "ireland",
    "the gambia": "gambia",
    "congo dr": "dr congo",
    "democratic republic of the congo": "dr congo",
    "cape verde": "cabo verde",
}


# Only identity-related fields are required during matching.
# Other attributes are incorporated during feature preparation.
FC_REQUIRED_COLUMNS = {
    "player_id",
    "long_name",
    "short_name",
    "dob",
    "nationality_name",
    "height_cm",
}

TM_REQUIRED_COLUMNS = {
    "player_id",
    "name",
    "date_of_birth",
    "country_of_citizenship",
    "height_in_cm",
}


# Preserve the original output fields while adding supplementary
# identity evidence and review flags.
MATCH_COLUMNS = [
    "player_id",
    "fc26_player_id",
    "fc26_name",
    "fc26_short_name",
    "transfermarkt_name",
    "date_of_birth",
    "match_method",
    "name_similarity",
    "nationality_match",
    "height_match",
    "height_difference",
    "club_match",
    "review_required",
]

UNMATCHED_COLUMNS = [
    "fc26_player_id",
    "fc26_name",
    "reason",
]

PlayerRecord = dict[str, Any]


def validate_input(
    df: pd.DataFrame,
    required_columns: set[str],
    dataset_name: str,
) -> None:
    """Check that a player dataset contains valid identity fields."""
    missing_columns = required_columns - set(df.columns)

    if missing_columns:
        raise ValueError(
            f"{dataset_name} is missing required columns: {sorted(missing_columns)}"
        )

    if df.empty:
        raise ValueError(f"{dataset_name} contains no player records.")

    if df["player_id"].isna().any():
        raise ValueError(f"{dataset_name} contains missing player IDs.")

    if not df["player_id"].is_unique:
        raise ValueError(f"{dataset_name} contains duplicate player IDs.")


def normalize_name(value: Any) -> str:
    """Normalize capitalization, accents, punctuation, and whitespace."""
    if pd.isna(value):
        return ""

    text = str(value).casefold().translate(CHARACTER_TRANSLATIONS)

    # Unicode decomposition separates accent marks from letters,
    # allowing accented and unaccented names to be compared.
    normalized = unicodedata.normalize("NFKD", text)

    normalized = "".join(
        character for character in normalized if not unicodedata.combining(character)
    )

    # Preserve letters and numbers from different writing systems
    # while standardizing punctuation and whitespace.
    normalized = "".join(
        character if character.isalnum() else " " for character in normalized
    )

    return " ".join(normalized.split())


def latin_name(value: Any) -> str:
    """Extract a Latin-script name from multilingual representations."""
    if pd.isna(value):
        return ""

    characters = []

    # Some FC26 names append Arabic, Korean, or Chinese spellings
    # directly after the player's Latin-script name.
    for character in str(value):
        if character.isalpha():
            if "LATIN" in unicodedata.name(character, ""):
                characters.append(character)
            else:
                characters.append(" ")
        else:
            characters.append(character)

    return normalize_name("".join(characters))


def normalize_nationality(value: Any) -> str:
    """Standardize equivalent nationality names."""
    normalized = normalize_name(value)

    return NATIONALITY_ALIASES.get(
        normalized,
        normalized,
    )


def strong_name_aliases(value: Any) -> set[str]:
    """Generate meaningful full-name and compound-name variants."""
    names = {
        normalize_name(value),
        latin_name(value),
    }

    aliases = set()

    for name in names:
        if not name:
            continue

        tokens = name.split()

        # Preserve complete names without abbreviated initials.
        if all(len(token) > 1 for token in tokens):
            aliases.add(name)

        if len(tokens) < 2:
            continue

        # Account for differences in name order, such as
        # Min-jae Kim and Kim Min Jae.
        if all(len(token) > 1 for token in tokens):
            aliases.add(" ".join(sorted(tokens)))

        # Recover commonly used first-name and surname combinations
        # when a legal name contains additional middle names.
        first_name = tokens[0]

        if len(first_name) > 1:
            for surname in tokens[1:]:
                if len(surname) > 1:
                    aliases.add(f"{first_name} {surname}")

    return aliases


def weak_name_aliases(value: Any) -> set[str]:
    """Generate abbreviated names requiring stricter corroboration."""
    names = {
        normalize_name(value),
        latin_name(value),
    }

    aliases = set()

    for name in names:
        if not name:
            continue

        tokens = name.split()

        if len(tokens) < 2:
            continue

        first_initial = tokens[0][0]

        # Initial-and-surname combinations are less distinctive
        # than complete names and require stronger identity evidence.
        for surname in tokens[1:]:
            if len(surname) > 1:
                aliases.add(f"{first_initial} {surname}")

        # Preserve abbreviated compound surnames as well.
        aliases.add(f"{first_initial} {' '.join(tokens[1:])}")

    return aliases


def name_aliases(value: Any) -> set[str]:
    """Return all supported name variants for matching diagnostics."""
    return strong_name_aliases(value) | weak_name_aliases(value)


def clean_height(values: pd.Series) -> pd.Series:
    """Convert heights to numbers and remove implausible measurements."""
    heights = pd.to_numeric(
        values,
        errors="coerce",
    )

    # Invalid measurements are treated as missing rather than
    # being used as artificial evidence for or against a match.
    return heights.where(
        heights.between(
            MIN_VALID_HEIGHT,
            MAX_VALID_HEIGHT,
        )
    )


def normalize_club(value: Any) -> str:
    """Normalize club names for supplementary identity comparisons."""
    name = normalize_name(value)

    ignored_tokens = {
        "fc",
        "cf",
        "sc",
        "afc",
        "club",
        "football",
        "futbol",
    }

    tokens = [token for token in name.split() if token not in ignored_tokens]

    return " ".join(tokens)


def prepare_fc_players(df: pd.DataFrame) -> pd.DataFrame:
    """Prepare normalized FC26 identity attributes."""
    df = df.copy()

    df["birth_date"] = pd.to_datetime(
        df["dob"],
        errors="coerce",
    ).dt.normalize()

    df["normalized_full_name"] = df["long_name"].map(normalize_name)

    df["normalized_short_name"] = df["short_name"].map(normalize_name)

    df["normalized_nationality"] = df["nationality_name"].map(normalize_nationality)

    df["height_cm"] = clean_height(df["height_cm"])

    # Club information is optional because it may be unavailable
    # or represent a different point in a player's career.
    df["normalized_club"] = df.get(
        "club_name",
        pd.Series("", index=df.index),
    ).map(normalize_club)

    # Precompute normalized Latin names and aliases once rather
    # than regenerating them during every candidate comparison.
    df["latin_full_name"] = df["long_name"].map(latin_name)
    df["latin_short_name"] = df["short_name"].map(latin_name)

    df["strong_aliases"] = [
        strong_name_aliases(full_name) | strong_name_aliases(short_name)
        for full_name, short_name in zip(
            df["long_name"],
            df["short_name"],
        )
    ]

    df["weak_aliases"] = [
        weak_name_aliases(full_name) | weak_name_aliases(short_name)
        for full_name, short_name in zip(
            df["long_name"],
            df["short_name"],
        )
    ]

    return df


def prepare_tm_players(df: pd.DataFrame) -> pd.DataFrame:
    """Prepare normalized Transfermarkt identity attributes."""
    df = df.copy()

    df["birth_date"] = pd.to_datetime(
        df["date_of_birth"],
        errors="coerce",
    ).dt.normalize()

    df["normalized_name"] = df["name"].map(normalize_name)

    df["normalized_nationality"] = df["country_of_citizenship"].map(
        normalize_nationality
    )

    df["height_in_cm"] = clean_height(df["height_in_cm"])

    df["normalized_club"] = df.get(
        "current_club_name",
        pd.Series("", index=df.index),
    ).map(normalize_club)

    df["latin_name"] = df["name"].map(latin_name)

    df["strong_aliases"] = df["name"].map(strong_name_aliases)

    df["weak_aliases"] = df["name"].map(weak_name_aliases)

    return df


def build_birth_date_index(
    players: pd.DataFrame,
) -> dict[pd.Timestamp, list[PlayerRecord]]:
    """Group Transfermarkt players by their normalized birth dates."""
    candidates_by_birth_date = defaultdict(list)

    # Restrict comparisons to identical birth dates to reduce
    # false matches and avoid comparing every possible player pair.
    for player in players.to_dict("records"):
        birth_date = player["birth_date"]

        if pd.notna(birth_date):
            candidates_by_birth_date[birth_date].append(player)

    return dict(candidates_by_birth_date)


def identity_evidence(
    fc_player: PlayerRecord,
    tm_player: PlayerRecord,
) -> PlayerRecord:
    """Compare nationality, height, and club identity attributes."""
    fc_nationality = fc_player["normalized_nationality"]
    tm_nationality = tm_player["normalized_nationality"]

    nationality_match = bool(
        fc_nationality and tm_nationality and fc_nationality == tm_nationality
    )

    fc_height = fc_player["height_cm"]
    tm_height = tm_player["height_in_cm"]

    height_difference = None

    if pd.notna(fc_height) and pd.notna(tm_height):
        height_difference = abs(float(fc_height) - float(tm_height))

    height_match = (
        height_difference is not None and height_difference <= HEIGHT_TOLERANCE
    )

    fc_club = fc_player.get("normalized_club", "")
    tm_club = tm_player.get("normalized_club", "")

    # Club agreement provides supplementary corroboration.
    # Disagreement is not necessarily an identity conflict,
    # since the player may have transferred between snapshots.
    club_match = bool(fc_club and tm_club and fc_club == tm_club)

    # Preserve potentially credible matches with conflicting
    # attributes while identifying them for additional review.
    review_required = bool(
        not nationality_match
        or height_difference is None
        or height_difference > HEIGHT_TOLERANCE
    )

    return {
        "nationality_match": nationality_match,
        "height_match": height_match,
        "height_difference": height_difference,
        "club_match": club_match,
        "review_required": review_required,
    }


def has_supporting_evidence(
    fc_player: PlayerRecord,
    tm_player: PlayerRecord,
) -> bool:
    """Require nationality and height agreement for weaker names."""
    evidence = identity_evidence(
        fc_player,
        tm_player,
    )

    return bool(evidence["nationality_match"] and evidence["height_match"])


def has_strong_alias_evidence(
    fc_player: PlayerRecord,
    tm_player: PlayerRecord,
) -> bool:
    """Require corroborating attributes for strong name variants."""
    evidence = identity_evidence(
        fc_player,
        tm_player,
    )

    # Strong name variants can tolerate height discrepancies
    # when nationality and club both agree.
    return bool(
        evidence["nationality_match"]
        and (evidence["height_match"] or evidence["club_match"])
    )


def calculate_name_similarity(
    fc_player: PlayerRecord,
    tm_player: PlayerRecord,
) -> float:
    """Calculate the strongest similarity between observed names."""
    fc_names = {
        fc_player["normalized_full_name"],
        fc_player["normalized_short_name"],
        fc_player["latin_full_name"],
        fc_player["latin_short_name"],
    }

    tm_names = {
        tm_player["normalized_name"],
        tm_player["latin_name"],
    }

    scores = []

    # Compare observed names rather than generated aliases
    # to avoid artificially inflating fuzzy similarity scores.
    for fc_name in fc_names:
        for tm_name in tm_names:
            if not fc_name or not tm_name:
                continue

            scores.append(fuzz.ratio(fc_name, tm_name))

            # Token sorting also handles differences in name order.
            scores.append(fuzz.token_sort_ratio(fc_name, tm_name))

    return float(max(scores, default=0.0))


def build_match(
    fc_player: PlayerRecord,
    tm_player: PlayerRecord,
    method: str,
    score: float,
) -> PlayerRecord:
    """Construct an auditable mapping between the two player IDs."""
    evidence = identity_evidence(
        fc_player,
        tm_player,
    )

    # Transfermarkt IDs are canonical because historical
    # valuations, appearances, and lineups use these identifiers.
    return {
        "player_id": int(tm_player["player_id"]),
        "fc26_player_id": int(fc_player["player_id"]),
        "fc26_name": fc_player["long_name"],
        "fc26_short_name": fc_player["short_name"],
        "transfermarkt_name": tm_player["name"],
        "date_of_birth": fc_player["birth_date"].strftime("%Y-%m-%d"),
        "match_method": method,
        "name_similarity": round(float(score), 2),
        **evidence,
    }


def build_unmatched(
    fc_player: PlayerRecord,
    reason: str,
) -> PlayerRecord:
    """Record an unresolved player and the reason for rejection."""
    return {
        "fc26_player_id": int(fc_player["player_id"]),
        "fc26_name": fc_player["long_name"],
        "reason": reason,
    }


def find_exact_matches(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> list[PlayerRecord]:
    """Identify candidates with identical normalized full names."""
    full_name = fc_player["normalized_full_name"]

    if not full_name:
        return []

    return [
        candidate
        for candidate in candidates
        if candidate["normalized_name"] == full_name
    ]


def find_strong_alias_matches(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> list[PlayerRecord]:
    """Find supported full-name and compound-name variants."""
    matches = []

    for candidate in candidates:
        shared_aliases = fc_player["strong_aliases"].intersection(
            candidate["strong_aliases"]
        )

        if not shared_aliases:
            continue

        # Single-token aliases can be ambiguous. Require the
        # original observed names to agree or share a stronger
        # multi-token alias before using relaxed height evidence.
        has_multi_token_alias = any(len(alias.split()) >= 2 for alias in shared_aliases)

        observed_name_match = bool(
            {
                fc_player["normalized_full_name"],
                fc_player["normalized_short_name"],
                fc_player["latin_full_name"],
                fc_player["latin_short_name"],
            }.intersection(
                {
                    candidate["normalized_name"],
                    candidate["latin_name"],
                }
            )
            - {""}
        )

        if not has_multi_token_alias and not observed_name_match:
            continue

        if has_multi_token_alias:
            supported = has_strong_alias_evidence(
                fc_player,
                candidate,
            )
        else:
            # Mononyms and single-token short names retain
            # the stricter nationality and height requirements.
            supported = has_supporting_evidence(
                fc_player,
                candidate,
            )

        if supported:
            matches.append(candidate)

    return matches


def find_weak_alias_matches(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> list[PlayerRecord]:
    """Find abbreviated names with stricter identity evidence."""
    matches = []

    for candidate in candidates:
        shared_aliases = fc_player["weak_aliases"].intersection(
            candidate["weak_aliases"]
        )

        if not shared_aliases:
            continue

        if has_supporting_evidence(
            fc_player,
            candidate,
        ):
            matches.append(candidate)

    return matches


def find_alias_matches(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> list[PlayerRecord]:
    """Return supported aliases, prioritizing stronger name variants."""
    strong_matches = find_strong_alias_matches(
        fc_player,
        candidates,
    )

    if strong_matches:
        return strong_matches

    return find_weak_alias_matches(
        fc_player,
        candidates,
    )


def find_fuzzy_match(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> tuple[PlayerRecord | None, str | None]:
    """Select a strong fuzzy match or return a rejection reason."""
    if not candidates:
        return None, "no_birth_date_candidate"

    ranked_candidates = sorted(
        [
            (
                calculate_name_similarity(
                    fc_player,
                    candidate,
                ),
                candidate,
            )
            for candidate in candidates
        ],
        key=lambda item: item[0],
        reverse=True,
    )

    best_score, best_candidate = ranked_candidates[0]

    second_score = ranked_candidates[1][0] if len(ranked_candidates) > 1 else 0.0

    if best_score < FUZZY_THRESHOLD:
        return None, "low_name_similarity"

    # A high similarity score alone is insufficient when another
    # candidate has an almost equally similar name.
    if best_score - second_score < MIN_SCORE_MARGIN:
        return None, "ambiguous_fuzzy_match"

    if not has_supporting_evidence(
        fc_player,
        best_candidate,
    ):
        return None, "insufficient_identity_evidence"

    return (
        build_match(
            fc_player,
            best_candidate,
            "fuzzy",
            best_score,
        ),
        None,
    )


def find_match(
    fc_player: PlayerRecord,
    candidates: list[PlayerRecord],
) -> tuple[PlayerRecord | None, str | None]:
    """Attempt exact, strong alias, weak alias, and fuzzy matching."""
    if not candidates:
        return None, "no_birth_date_candidate"

    # Stage 1: Exact full-name agreement with an identical birth date.
    exact_matches = find_exact_matches(
        fc_player,
        candidates,
    )

    if len(exact_matches) == 1:
        return (
            build_match(
                fc_player,
                exact_matches[0],
                "exact",
                100.0,
            ),
            None,
        )

    if len(exact_matches) > 1:
        return None, "ambiguous_exact_match"

    # Stage 2: Meaningful full-name and compound-name variants.
    strong_matches = find_strong_alias_matches(
        fc_player,
        candidates,
    )

    if len(strong_matches) == 1:
        candidate = strong_matches[0]

        return (
            build_match(
                fc_player,
                candidate,
                "strong_alias",
                calculate_name_similarity(
                    fc_player,
                    candidate,
                ),
            ),
            None,
        )

    if len(strong_matches) > 1:
        return None, "ambiguous_strong_alias_match"

    # Stage 3: Initials and abbreviated names require stricter
    # nationality and height agreement.
    weak_matches = find_weak_alias_matches(
        fc_player,
        candidates,
    )

    if len(weak_matches) == 1:
        candidate = weak_matches[0]

        return (
            build_match(
                fc_player,
                candidate,
                "weak_alias",
                calculate_name_similarity(
                    fc_player,
                    candidate,
                ),
            ),
            None,
        )

    if len(weak_matches) > 1:
        return None, "ambiguous_weak_alias_match"

    # Stage 4: Recover remaining spelling differences without
    # relaxing the existing fuzzy similarity thresholds.
    return find_fuzzy_match(
        fc_player,
        candidates,
    )


def resolve_conflicting_matches(
    matches: list[PlayerRecord],
    unmatched: list[PlayerRecord],
) -> tuple[list[PlayerRecord], list[PlayerRecord]]:
    """Reject mappings assigning multiple FC26 players to one TM ID."""
    match_counts = Counter(match["player_id"] for match in matches)

    accepted_matches = []
    unresolved_matches = unmatched.copy()

    for match in matches:
        if match_counts[match["player_id"]] == 1:
            accepted_matches.append(match)
        else:
            # Reject conflicting mappings rather than choosing
            # an identity arbitrarily or relying on input row order.
            unresolved_matches.append(
                {
                    "fc26_player_id": match["fc26_player_id"],
                    "fc26_name": match["fc26_name"],
                    "reason": "duplicate_transfermarkt_match",
                }
            )

    return accepted_matches, unresolved_matches


def match_players(
    fc: pd.DataFrame,
    tm: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Generate one-to-one player mappings and unresolved records."""
    validate_input(
        fc,
        FC_REQUIRED_COLUMNS,
        "FC26",
    )

    validate_input(
        tm,
        TM_REQUIRED_COLUMNS,
        "Transfermarkt",
    )

    fc_players = prepare_fc_players(fc)
    tm_players = prepare_tm_players(tm)

    candidates_by_birth_date = build_birth_date_index(tm_players)

    matches = []
    unmatched = []

    for player in fc_players.to_dict("records"):
        birth_date = player["birth_date"]

        if pd.isna(birth_date):
            unmatched.append(
                build_unmatched(
                    player,
                    "missing_birth_date",
                )
            )
            continue

        candidates = candidates_by_birth_date.get(
            birth_date,
            [],
        )

        match, reason = find_match(
            player,
            candidates,
        )

        if match is not None:
            matches.append(match)
        else:
            unmatched.append(
                build_unmatched(
                    player,
                    reason or "unknown_matching_failure",
                )
            )

    matches, unmatched = resolve_conflicting_matches(
        matches,
        unmatched,
    )

    # Explicit columns preserve the output schema even if no
    # records are accepted or rejected during a particular run.
    matched_df = pd.DataFrame(
        matches,
        columns=MATCH_COLUMNS,
    )

    unmatched_df = pd.DataFrame(
        unmatched,
        columns=UNMATCHED_COLUMNS,
    )

    return matched_df, unmatched_df


def validate_matches(
    matches: pd.DataFrame,
    unmatched: pd.DataFrame,
    fc: pd.DataFrame,
    tm: pd.DataFrame,
) -> None:
    """Verify mapping uniqueness, completeness, and birth-date integrity."""
    if not matches["player_id"].is_unique:
        raise ValueError("Duplicate accepted Transfermarkt IDs detected.")

    if not matches["fc26_player_id"].is_unique:
        raise ValueError("Duplicate accepted FC26 IDs detected.")

    if not unmatched["fc26_player_id"].is_unique:
        raise ValueError("Duplicate unmatched FC26 IDs detected.")

    matched_ids = set(matches["fc26_player_id"])
    unmatched_ids = set(unmatched["fc26_player_id"])

    if matched_ids.intersection(unmatched_ids):
        raise ValueError("Players appear in both matched and unmatched outputs.")

    # Every original FC26 player must be accounted for exactly once.
    if matched_ids | unmatched_ids != set(fc["player_id"]):
        raise ValueError("FC26 player accounting validation failed.")

    if not set(matches["player_id"]).issubset(set(tm["player_id"])):
        raise ValueError("Unknown Transfermarkt IDs detected.")

    # Independently verify birth dates using the original datasets
    # instead of relying only on the generated matching records.
    fc_birth_dates = pd.to_datetime(
        fc.set_index("player_id")["dob"],
        errors="coerce",
    ).dt.normalize()

    tm_birth_dates = pd.to_datetime(
        tm.set_index("player_id")["date_of_birth"],
        errors="coerce",
    ).dt.normalize()

    matched_fc_dates = matches["fc26_player_id"].map(fc_birth_dates)

    matched_tm_dates = matches["player_id"].map(tm_birth_dates)

    if matched_fc_dates.isna().any() or matched_tm_dates.isna().any():
        raise ValueError("Accepted matches contain invalid birth dates.")

    if not matched_fc_dates.eq(matched_tm_dates).all():
        raise ValueError("Accepted matches contain different birth dates.")

    # Verify that the exported birth date also agrees with
    # both source datasets.
    exported_birth_dates = pd.to_datetime(
        matches["date_of_birth"],
        errors="coerce",
    ).dt.normalize()

    if not exported_birth_dates.eq(matched_fc_dates).all():
        raise ValueError("Exported birth dates do not match the source records.")


def create_matching_report(
    matches: pd.DataFrame,
    unmatched: pd.DataFrame,
    fc_count: int,
    tm_count: int,
) -> PlayerRecord:
    """Summarize matching coverage, methods, and review flags."""
    match_rate = 100 * len(matches) / fc_count if fc_count else 0.0

    return {
        "fc26_players": fc_count,
        "transfermarkt_players": tm_count,
        "matched_players": len(matches),
        "unmatched_players": len(unmatched),
        "match_rate_percent": round(match_rate, 2),
        "matches_by_method": {
            str(method): int(count)
            for method, count in (matches["match_method"].value_counts().items())
        },
        "unmatched_by_reason": {
            str(reason): int(count)
            for reason, count in (unmatched["reason"].value_counts().items())
        },
        "identity_review": {
            "flagged_matches": int(matches["review_required"].sum()),
            "nationality_disagreements_or_missing": int(
                (~matches["nationality_match"].astype(bool)).sum()
            ),
            "height_disagreements": int(
                (matches["height_difference"] > HEIGHT_TOLERANCE).sum()
            ),
            "missing_or_invalid_height": int(matches["height_difference"].isna().sum()),
            "club_agreements": int(matches["club_match"].sum()),
        },
        "matching_parameters": {
            "fuzzy_threshold": FUZZY_THRESHOLD,
            "minimum_score_margin": MIN_SCORE_MARGIN,
            "height_tolerance_cm": HEIGHT_TOLERANCE,
            "minimum_valid_height_cm": MIN_VALID_HEIGHT,
            "maximum_valid_height_cm": MAX_VALID_HEIGHT,
        },
    }


def export_results(
    matches: pd.DataFrame,
    unmatched: pd.DataFrame,
    report: PlayerRecord,
    output_dir: Path,
) -> None:
    """Export intermediate matching results and audit statistics."""
    output_dir.mkdir(
        parents=True,
        exist_ok=True,
    )

    # Stable output ordering makes repeated runs easier to compare.
    matches.sort_values("fc26_player_id").to_csv(
        output_dir / "matched_players.csv",
        index=False,
        encoding="utf-8",
    )

    unmatched.sort_values("fc26_player_id").to_csv(
        output_dir / "unmatched_players.csv",
        index=False,
        encoding="utf-8",
    )

    # Keep potentially conflicting identity attributes available
    # for review without discarding otherwise credible matches.
    review_matches = matches.loc[matches["review_required"].astype(bool)]

    review_matches.sort_values("fc26_player_id").to_csv(
        output_dir / "matches_requiring_review.csv",
        index=False,
        encoding="utf-8",
    )

    report_path = output_dir / "matching_report.json"

    report_path.write_text(
        json.dumps(report, indent=4),
        encoding="utf-8",
    )


def main() -> None:
    """Load player data, execute matching, validate, and export results."""
    print("Loading player datasets...")

    fc = pd.read_csv(
        FC_PATH,
        low_memory=False,
    )

    tm = pd.read_csv(
        TM_PATH,
        low_memory=False,
    )

    print(f"FC26 players: {len(fc):,}")
    print(f"Transfermarkt players: {len(tm):,}")

    print("\nStarting player identity matching...")

    matches, unmatched = match_players(
        fc,
        tm,
    )

    print("Validating player mappings...")

    validate_matches(
        matches,
        unmatched,
        fc,
        tm,
    )

    report = create_matching_report(
        matches,
        unmatched,
        len(fc),
        len(tm),
    )

    export_results(
        matches,
        unmatched,
        report,
        OUTPUT_DIR,
    )

    print("\nMatching results:")
    print(json.dumps(report, indent=4))

    print("\nOutput files:")
    print(OUTPUT_DIR / "matched_players.csv")
    print(OUTPUT_DIR / "unmatched_players.csv")
    print(OUTPUT_DIR / "matches_requiring_review.csv")
    print(OUTPUT_DIR / "matching_report.json")

    print("\nIdentity integrity validation passed.")


if __name__ == "__main__":
    main()
