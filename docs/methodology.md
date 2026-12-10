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

## Historical Market Valuation Preprocessing

### Approach

Historical Transfermarkt market valuations are aligned with the FC26 dataset snapshot of September 19, 2025. For each matched player, the pipeline selects the most recent recorded valuation on or before the snapshot date.

Valuations must be positive, finite, and no more than 180 days old. Records dated after the snapshot are excluded to prevent future valuation information from entering the dataset.

Identical duplicate observations are consolidated, while conflicting valuations recorded on the same latest date are rejected. Invalid latest valuations are not replaced with older positive observations.

Canonical Transfermarkt identifiers, original FC26 identifiers, and identity review flags are preserved throughout preprocessing.

### Results

| Metric | Result |
|---|---:|
| Raw historical valuation records | 656,301 |
| Records on or before snapshot | 613,753 |
| Future records excluded | 42,548 |
| Invalid valuation dates | 0 |
| Matched players | 12,941 |
| Eligible player valuations | 9,712 |
| Excluded players | 3,229 |
| Eligibility rate | 75.05% |
| Excluded due to outdated valuations | 1,858 |
| Excluded due to missing historical valuations | 1,371 |
| Eligible unflagged identities | 9,086 |
| Eligible flagged identities | 626 |
| Median market valuation | €1,000,000 |
| Mean market valuation | €4,379,733.83 |
| Median valuation age | 105 days |
| Maximum eligible valuation age | 172 days |

### Validation and Reproducibility

The pipeline verifies identifier uniqueness, complete player accounting, identity preservation, positive monetary values, historical cutoff compliance, and valuation age calculations.

All 39 valuation preprocessing unit tests passed. The combined project test suite passed all 95 tests.

To reproduce valuation preprocessing:

`python scripts/preprocessing/prepare_valuations.py`

To execute the valuation unit tests:

`python -m pytest tests/test_prepare_valuations.py -q`

### Limitations

Transfermarkt market valuations are estimated player values rather than actual transfer fees. The 180-day recency threshold balances data availability against temporal consistency but does not guarantee that every valuation precisely represents a player's value on the snapshot date.

Identity review flags are retained for downstream eligibility screening. Excluding flagged identities or players without recent valuations may introduce selection bias.

The resulting dataset supports contemporaneous market value estimation rather than forecasting future transfer prices.

## Historical Transfer History Preprocessing

### Approach

Historical Transfermarkt transfer records are aligned with the FC26 dataset snapshot of September 19, 2025. All available transfer records on or before the snapshot date are considered for players with accepted cross-dataset identities.

Unlike market valuation preprocessing, transfer history does not impose a recency threshold because older transactions remain relevant to a player's career history.

Transfer fees and market valuations associated with transfers are maintained as separate financial measures. Recorded zero fees are preserved, while missing, negative, nonnumeric, and nonfinite monetary values are represented as missing.

Identical standardized records are consolidated without removing distinct transfers occurring on the same date. When multiple transfers on a player's latest recorded transfer date contain different fee values, the latest fee is marked as ambiguous rather than arbitrarily selecting an amount.

Canonical Transfermarkt identifiers, original FC26 identifiers, and identity review flags are preserved throughout preprocessing.

### Results

| Metric | Result |
|---|---:|
| Raw transfer records | 175,165 |
| Historical transfer records | 165,815 |
| Future records excluded | 9,350 |
| Invalid transfer dates | 0 |
| Historical records associated with unmatched players | 84,494 |
| Duplicate records removed | 0 |
| Retained transfer records | 81,321 |
| Matched players | 12,941 |
| Players with recorded transfer history | 10,739 |
| Players without recorded transfer history | 2,202 |
| Transfer history coverage | 82.98% |
| Known transfer fees | 53,160 |
| Missing transfer fees | 28,161 |
| Missing transfer fee percentage | 34.63% |
| Recorded zero fees | 42,381 |
| Positive transfer fees | 10,779 |
| Players with at least one known fee | 9,778 |
| Players with history but no known fees | 961 |
| Players with ambiguous latest fees | 1 |
| Median known transfer fee | €0 |
| Mean known transfer fee | €1,179,802.86 |
| Maximum known transfer fee | €180,000,000 |
| Earliest retained transfer | July 1, 1994 |
| Latest retained transfer | September 19, 2025 |

### Generated Outputs

- `transfer_history.csv`: Individual historical transfer records for matched players.
- `transfer_summary.csv`: Player-level transfer statistics, including players without recorded transfer histories.
- `transfer_report.json`: Transfer coverage, financial data availability, temporal filtering, and data quality statistics.

Player-level summaries include recorded transfer counts, known and missing fee counts, total known fees, highest known fees, and first and latest recorded transfer dates.

All generated files are stored in the local intermediate data directory and excluded from version control.

### Validation and Reproducibility

The pipeline verifies historical cutoff compliance, identifier preservation, monetary value integrity, duplicate handling, complete player accounting, and consistency between individual transfer records and player-level summaries.

All 38 transfer preprocessing unit tests passed. The combined project test suite passed all 133 tests.

To reproduce transfer preprocessing:

`python scripts/preprocessing/prepare_transfers.py`

To execute the transfer preprocessing unit tests:

`python -m pytest tests/test_prepare_transfers.py -q`

### Limitations

Transfermarkt records may contain incomplete historical information and undisclosed transfer fees. Missing transfer histories do not establish that a player has never transferred, and recorded zero fees do not necessarily establish the nature of a transaction.

Total known transfer fees represent the sum of available recorded amounts rather than a guaranteed complete career transfer expenditure.

Transfer fees, historical market valuations, and model-predicted market valuations represent distinct financial concepts and should not be treated as interchangeable.

Exact duplicate removal does not guarantee that every possible duplicate real-world transaction has been identified.

Transfer history is primarily intended to provide historical context for interactive player scouting profiles. Transfer fees and transfer-associated market valuations are excluded from the primary market value prediction experiments to reduce potential target leakage.