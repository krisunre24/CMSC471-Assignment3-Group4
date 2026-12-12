"""
Unit tests for FC26 and Transfermarkt player identity matching.

Tests normalization, matching rules, duplicate protection,
data integrity, and output generation using synthetic fixtures.

Usage: python -m pytest tests/test_match_players.py -v
"""

import json

import pandas as pd
import pytest

from scripts.preprocessing.match_players import (
    FC_REQUIRED_COLUMNS,
    MATCH_COLUMNS,
    UNMATCHED_COLUMNS,
    clean_height,
    create_matching_report,
    export_results,
    latin_name,
    match_players,
    normalize_club,
    normalize_name,
    normalize_nationality,
    strong_name_aliases,
    validate_input,
    validate_matches,
    weak_name_aliases,
)

# ------------------------------------------------------------------
# Test fixtures
# ------------------------------------------------------------------


def fc_player(
    player_id=1,
    name="Alexander James Smith",
    short_name="A. Smith",
    dob="2000-01-15",
    nationality="England",
    height=180,
    club="Example FC",
):
    """Construct a minimal FC26 player record."""
    return {
        "player_id": player_id,
        "long_name": name,
        "short_name": short_name,
        "dob": dob,
        "nationality_name": nationality,
        "height_cm": height,
        "club_name": club,
    }


def tm_player(
    player_id=101,
    name="Alexander James Smith",
    dob="2000-01-15",
    nationality="England",
    height=180,
    club="Example FC",
):
    """Construct a minimal Transfermarkt player record."""
    return {
        "player_id": player_id,
        "name": name,
        "date_of_birth": dob,
        "country_of_citizenship": nationality,
        "height_in_cm": height,
        "current_club_name": club,
    }


@pytest.fixture
def exact_datasets():
    """Provide two datasets containing one matching identity."""
    fc = pd.DataFrame([fc_player()])
    tm = pd.DataFrame([tm_player()])

    return fc, tm


# ------------------------------------------------------------------
# Name and attribute normalization
# ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("original", "expected"),
    [
        ("José Luís García", "jose luis garcia"),
        ("  JOHN   SMITH  ", "john smith"),
        ("Jean-Pierre", "jean pierre"),
        ("Łukasz", "lukasz"),
        ("Søren", "soren"),
        ("Þór", "thor"),
        ("O'Connor", "o connor"),
        (None, ""),
        ("", ""),
    ],
)
def test_normalize_name(original, expected):
    assert normalize_name(original) == expected


@pytest.mark.parametrize(
    ("original", "expected"),
    [
        ("Ahmed Aliأحمد علي", "ahmed ali"),
        ("Kim Min Jae김민재", "kim min jae"),
        ("José García", "jose garcia"),
        ("김민재", ""),
        (None, ""),
    ],
)
def test_latin_name(original, expected):
    assert latin_name(original) == expected


@pytest.mark.parametrize(
    ("original", "expected"),
    [
        ("Türkiye", "turkey"),
        ("Czechia", "czech republic"),
        ("Korea Republic", "south korea"),
        ("USA", "united states"),
        ("Ivory Coast", "cote d ivoire"),
        ("Republic of Ireland", "ireland"),
    ],
)
def test_normalize_nationality(original, expected):
    assert normalize_nationality(original) == expected


def test_different_nationalities_remain_distinct():
    assert normalize_nationality("England") != normalize_nationality("Scotland")


def test_normalize_club():
    assert normalize_club("FC Barcelona") == normalize_club("Barcelona FC")


def test_strong_name_aliases():
    aliases = strong_name_aliases("Alexander James Smith")

    assert "alexander james smith" in aliases
    assert "alexander smith" in aliases
    assert "alexander james" in aliases

    # Strong aliases must not reduce names to isolated surnames.
    assert "smith" not in aliases
    assert "a smith" not in aliases


def test_reordered_name_aliases():
    first = strong_name_aliases("Kim Min Jae")
    second = strong_name_aliases("Min Jae Kim")

    assert first.intersection(second)


def test_weak_name_aliases():
    aliases = weak_name_aliases("Alexander James Smith")

    assert "a smith" in aliases
    assert "a james smith" in aliases


def test_invalid_heights_are_missing():
    values = pd.Series([180, 140, 230, 139, 231, "invalid", None])

    cleaned = clean_height(values)

    # Boundary values remain valid.
    assert cleaned.iloc[:3].tolist() == [
        180,
        140,
        230,
    ]

    assert cleaned.iloc[3:].isna().all()


# ------------------------------------------------------------------
# Input validation
# ------------------------------------------------------------------


def test_missing_required_column(exact_datasets):
    fc, _ = exact_datasets

    invalid = fc.drop(columns=["dob"])

    with pytest.raises(
        ValueError,
        match="missing required columns",
    ):
        validate_input(
            invalid,
            FC_REQUIRED_COLUMNS,
            "FC26",
        )


def test_empty_dataset(exact_datasets):
    fc, _ = exact_datasets

    with pytest.raises(
        ValueError,
        match="no player records",
    ):
        validate_input(
            fc.iloc[:0],
            FC_REQUIRED_COLUMNS,
            "FC26",
        )


def test_duplicate_input_ids(exact_datasets):
    fc, _ = exact_datasets

    duplicated = pd.concat(
        [fc, fc],
        ignore_index=True,
    )

    with pytest.raises(
        ValueError,
        match="duplicate player IDs",
    ):
        validate_input(
            duplicated,
            FC_REQUIRED_COLUMNS,
            "FC26",
        )


def test_missing_input_id(exact_datasets):
    fc, _ = exact_datasets

    fc["player_id"] = None

    with pytest.raises(
        ValueError,
        match="missing player IDs",
    ):
        validate_input(
            fc,
            FC_REQUIRED_COLUMNS,
            "FC26",
        )


# ------------------------------------------------------------------
# Exact identity matching
# ------------------------------------------------------------------


def test_exact_match(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert unmatched.empty

    result = matches.iloc[0]

    # Transfermarkt IDs must remain canonical.
    assert result["player_id"] == 101
    assert result["fc26_player_id"] == 1
    assert result["match_method"] == "exact"
    assert result["name_similarity"] == 100
    assert not result["review_required"]


def test_exact_match_with_conflicting_attributes():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame(
        [
            tm_player(
                nationality="Scotland",
                height=190,
            )
        ]
    )

    matches, unmatched = match_players(fc, tm)

    # Exact identities are preserved but flagged for review.
    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["review_required"]
    assert not matches.iloc[0]["nationality_match"]
    assert matches.iloc[0]["height_difference"] == 10


def test_ambiguous_exact_match():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame(
        [
            tm_player(player_id=101),
            tm_player(player_id=102),
        ]
    )

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("ambiguous_exact_match")


# ------------------------------------------------------------------
# Strong and weak alias matching
# ------------------------------------------------------------------


def test_strong_alias_match():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame([tm_player(name="Alexander Smith")])

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["match_method"] == ("strong_alias")


def test_reordered_name_match():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Kim Min Jae",
                short_name="K. Min Jae",
            )
        ]
    )

    tm = pd.DataFrame([tm_player(name="Min Jae Kim")])

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["match_method"] == ("strong_alias")


def test_strong_alias_with_height_disagreement():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame(
        [
            tm_player(
                name="Alexander Smith",
                height=188,
            )
        ]
    )

    matches, unmatched = match_players(fc, tm)

    # Club and nationality agreement permit a strong alias
    # despite a height discrepancy, but trigger review.
    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["club_match"]
    assert matches.iloc[0]["review_required"]
    assert not matches.iloc[0]["height_match"]


def test_strong_alias_without_supporting_evidence():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame(
        [
            tm_player(
                name="Alexander Smith",
                nationality="Scotland",
                height=190,
                club="Different FC",
            )
        ]
    )

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert len(unmatched) == 1


def test_weak_alias_match():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Alexander Smith",
                short_name="A. Smith",
            )
        ]
    )

    tm = pd.DataFrame([tm_player(name="A. Smith")])

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["match_method"] == ("weak_alias")


def test_weak_alias_requires_height_agreement():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Alexander Smith",
                short_name="A. Smith",
            )
        ]
    )

    tm = pd.DataFrame(
        [
            tm_player(
                name="A. Smith",
                height=190,
            )
        ]
    )

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert len(unmatched) == 1


def test_ambiguous_strong_alias():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame(
        [
            tm_player(
                player_id=101,
                name="Alexander Smith",
            ),
            tm_player(
                player_id=102,
                name="Alexander James",
            ),
        ]
    )

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("ambiguous_strong_alias_match")


def test_ambiguous_weak_alias():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Alexander Smith",
                short_name="A. Smith",
            )
        ]
    )

    tm = pd.DataFrame(
        [
            tm_player(
                player_id=101,
                name="Andrew Smith",
            ),
            tm_player(
                player_id=102,
                name="Anthony Smith",
            ),
        ]
    )

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("ambiguous_weak_alias_match")


# ------------------------------------------------------------------
# Fuzzy matching
# ------------------------------------------------------------------


def test_fuzzy_match():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Alexander Richardson",
                short_name="Alexander Richardson",
            )
        ]
    )

    tm = pd.DataFrame([tm_player(name="Alexandre Richerdson")])

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert unmatched.empty
    assert matches.iloc[0]["match_method"] == "fuzzy"
    assert matches.iloc[0]["name_similarity"] >= 90


def test_low_similarity_rejected():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame([tm_player(name="Benjamin Williams")])

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("low_name_similarity")


def test_ambiguous_fuzzy_match():
    fc = pd.DataFrame(
        [
            fc_player(
                name="Alexander Richardson",
                short_name="Alexander Richardson",
            )
        ]
    )

    tm = pd.DataFrame(
        [
            tm_player(
                player_id=101,
                name="Alexandre Richerdson",
            ),
            tm_player(
                player_id=102,
                name="Alexandar Richerdson",
            ),
        ]
    )

    matches, unmatched = match_players(fc, tm)

    # Similar candidates must not be selected arbitrarily.
    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("ambiguous_fuzzy_match")


# ------------------------------------------------------------------
# Birth-date and duplicate identity protection
# ------------------------------------------------------------------


def test_different_birth_dates_rejected():
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame([tm_player(dob="2000-01-16")])

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("no_birth_date_candidate")


def test_missing_birth_date_rejected():
    fc = pd.DataFrame([fc_player(dob=None)])

    tm = pd.DataFrame([tm_player()])

    matches, unmatched = match_players(fc, tm)

    assert matches.empty
    assert unmatched.iloc[0]["reason"] == ("missing_birth_date")


def test_duplicate_identity_conflict():
    # Reproduce the structure of the Murphy twins conflict
    # using synthetic players with the same birth date.
    fc = pd.DataFrame(
        [
            fc_player(
                player_id=1,
                name="Jacob Kai Example",
                short_name="J. Example",
            ),
            fc_player(
                player_id=2,
                name="Joshua Example",
                short_name="J. Example",
            ),
        ]
    )

    tm = pd.DataFrame([tm_player(name="Jacob Example")])

    matches, unmatched = match_players(fc, tm)

    # Both conflicting mappings must be rejected.
    assert matches.empty
    assert len(unmatched) == 2

    assert set(unmatched["reason"]) == {"duplicate_transfermarkt_match"}

    validate_matches(matches, unmatched, fc, tm)


def test_complete_player_accounting():
    fc = pd.DataFrame(
        [
            fc_player(player_id=1),
            fc_player(
                player_id=2,
                name="Unrelated Player",
                short_name="U. Player",
                dob="2002-01-01",
            ),
        ]
    )

    tm = pd.DataFrame([tm_player()])

    matches, unmatched = match_players(fc, tm)

    assert len(matches) == 1
    assert len(unmatched) == 1

    validate_matches(matches, unmatched, fc, tm)

    assert set(matches["fc26_player_id"]) | set(unmatched["fc26_player_id"]) == {1, 2}


# ------------------------------------------------------------------
# Mapping integrity validation
# ------------------------------------------------------------------


def test_invalid_exported_birth_date(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    matches.loc[0, "date_of_birth"] = "1999-01-01"

    with pytest.raises(
        ValueError,
        match="Exported birth dates",
    ):
        validate_matches(matches, unmatched, fc, tm)


def test_duplicate_accepted_mapping(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    duplicated = pd.concat(
        [matches, matches],
        ignore_index=True,
    )

    with pytest.raises(
        ValueError,
        match="Duplicate accepted Transfermarkt IDs",
    ):
        validate_matches(
            duplicated,
            unmatched,
            fc,
            tm,
        )


def test_missing_player_accounting(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    with pytest.raises(
        ValueError,
        match="player accounting validation failed",
    ):
        validate_matches(
            matches.iloc[:0],
            unmatched,
            fc,
            tm,
        )


def test_unknown_transfermarkt_id(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    matches.loc[0, "player_id"] = 999999

    with pytest.raises(
        ValueError,
        match="Unknown Transfermarkt IDs",
    ):
        validate_matches(matches, unmatched, fc, tm)


def test_output_schema(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    assert list(matches.columns) == MATCH_COLUMNS
    assert list(unmatched.columns) == UNMATCHED_COLUMNS


# ------------------------------------------------------------------
# Reporting and file exports
# ------------------------------------------------------------------


def test_matching_report(exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    report = create_matching_report(
        matches,
        unmatched,
        len(fc),
        len(tm),
    )

    assert report["fc26_players"] == 1
    assert report["transfermarkt_players"] == 1
    assert report["matched_players"] == 1
    assert report["unmatched_players"] == 0
    assert report["match_rate_percent"] == 100.0
    assert report["matches_by_method"] == {"exact": 1}
    assert report["identity_review"]["flagged_matches"] == 0


def test_export_results(tmp_path, exact_datasets):
    fc, tm = exact_datasets

    matches, unmatched = match_players(fc, tm)

    report = create_matching_report(
        matches,
        unmatched,
        len(fc),
        len(tm),
    )

    # pytest's temporary directory prevents tests from
    # overwriting actual project data.
    export_results(
        matches,
        unmatched,
        report,
        tmp_path,
    )

    expected_files = {
        "matched_players.csv",
        "unmatched_players.csv",
        "matches_requiring_review.csv",
        "matching_report.json",
    }

    assert {path.name for path in tmp_path.iterdir()} == expected_files

    exported_matches = pd.read_csv(tmp_path / "matched_players.csv")

    assert len(exported_matches) == 1
    assert exported_matches.iloc[0]["player_id"] == 101

    exported_report = json.loads(
        (tmp_path / "matching_report.json").read_text(encoding="utf-8")
    )

    assert exported_report == report


def test_flagged_matches_export(tmp_path):
    fc = pd.DataFrame([fc_player()])

    tm = pd.DataFrame([tm_player(height=190)])

    matches, unmatched = match_players(fc, tm)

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
        tmp_path,
    )

    flagged = pd.read_csv(tmp_path / "matches_requiring_review.csv")

    assert len(flagged) == 1
    assert flagged.iloc[0]["fc26_player_id"] == 1
    assert report["identity_review"]["flagged_matches"] == 1
