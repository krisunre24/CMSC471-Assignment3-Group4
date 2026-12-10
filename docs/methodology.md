# Data Processing and Methodology

## Cross-Dataset Player Identity Matching

The FC26 and Transfermarkt datasets use different player identifiers, preventing a direct merge using their original player IDs. A custom identity-matching pipeline was developed to establish one-to-one mappings between the datasets, with Transfermarkt player IDs serving as the canonical identifiers for subsequent historical data processing.

### Matching Approach

Player names are standardized through Unicode normalization, accent removal, character transliteration, punctuation normalization, and Latin-script extraction from multilingual names. Nationality and club names are also normalized, while implausible height measurements are treated as missing.

Candidate comparisons are restricted to players with identical dates of birth. Matching proceeds through four stages:

1. **Exact matching:** Identical normalized full names.
2. **Strong alias matching:** Full-name variants, compound names, and reordered names supported by nationality and either height or club agreement. Single-token aliases require nationality and height agreement.
3. **Weak alias matching:** Initials and abbreviated names supported by nationality and height agreement.
4. **Fuzzy matching:** Remaining spelling variations evaluated using RapidFuzz, requiring a minimum similarity score of 90, an eight-point margin over the next candidate, and nationality and height agreement.

Height measurements within three centimeters are considered consistent. Measurements outside the range of 140–230 centimeters are treated as missing.

Ambiguous candidates and conflicting mappings are rejected rather than resolved arbitrarily. Accepted matches with missing or inconsistent supporting identity attributes are flagged for review.

### Matching Results

| Metric | Result |
|---|---:|
| Original FC26 players | 18,405 |
| Original Transfermarkt players | 50,149 |
| Successfully matched players | 12,941 |
| Unmatched players | 5,464 |
| Overall matching coverage | 70.31% |
| Exact matches | 5,550 |
| Strong alias matches | 6,601 |
| Weak alias matches | 777 |
| Fuzzy matches | 13 |
| Matches requiring review | 997 |

The revised matching pipeline increased coverage from 64.62% to 70.31%, recovering 1,049 additional identities while retaining 11,892 previously accepted mappings. One previously accepted mapping was rejected because of a duplicate identity conflict. No previously accepted identities were reassigned to different Transfermarkt IDs.

### Validation and Reproducibility

The matching pipeline verifies identifier uniqueness, one-to-one mapping integrity, complete FC26 player accounting, and birth-date consistency across source datasets and exported records.

The implementation passed 56 automated unit tests covering normalization, matching strategies, ambiguity rejection, duplicate protection, data validation, reporting, and file exports.

To reproduce the matching results:

`python scripts/preprocessing/match_players.py`

To execute the unit tests:

`python -m pytest tests/test_match_players.py -v`

### Limitations

The matching procedure is heuristic and does not guarantee that every accepted mapping represents the correct real-world identity. Differences in naming conventions, incomplete attributes, inconsistent height measurements, and changes in club affiliation can affect matching outcomes.

Matching coverage varies across leagues and player rating categories, with higher-rated players generally having greater representation. This introduces potential selection bias into downstream analyses.

The pipeline prioritizes identity reliability over maximum coverage. Unresolved identities are excluded from cross-dataset analyses, while flagged identities are retained separately for additional eligibility screening.