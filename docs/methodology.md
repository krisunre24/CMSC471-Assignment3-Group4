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

## Base Player Data Integration

### Approach

The base integration combines FC26 player attributes, matched Transfermarkt identities, eligible historical market valuations, and historical transfer summaries into a unified player-level dataset.

The integration uses September 19, 2025, as the common historical snapshot. Eligible Transfermarkt market valuations determine the base player population, ensuring that every retained player has a valid, positive market valuation recorded within 180 days of the snapshot.

Transfermarkt `player_id` serves as the canonical player identifier, while `fc26_player_id` preserves the corresponding FC26 identity. One-to-one joins and explicit identifier validation prevent accidental player duplication, population changes, and inconsistent identity assignments.

All eligible players are retained, including identities requiring additional review. The `review_required` flag is preserved to support conservative downstream population selection.

FC26 financial attributes are renamed to distinguish them from Transfermarkt financial information:

- `value_eur` becomes `fc26_value_eur`.
- `wage_eur` becomes `fc26_wage_eur`.
- `release_clause_eur` becomes `fc26_release_clause_eur`.

Transfermarkt `market_value_in_eur` remains the prediction target for subsequent machine learning experiments.

Missing information and original position-specific rating strings are preserved during integration. Feature transformations and machine learning input selection are handled separately.

### Integration Results

| Metric | Result |
|---|---:|
| Original FC26 players | 18,405 |
| Matched player identities | 12,941 |
| Eligible historical valuations | 9,712 |
| Successfully integrated players | 9,712 |
| Integrated columns | 137 |
| Unflagged eligible identities | 9,086 |
| Flagged eligible identities | 626 |
| Duplicate Transfermarkt player IDs | 0 |
| Duplicate FC26 player IDs | 0 |
| Missing market valuations | 0 |
| Eligible players with recorded transfer history | 9,712 |
| Eligible players with known transfer fees | 9,000 |
| Transfer history coverage among eligible players | 100% |

All eligible players were successfully preserved during integration. The resulting dataset contains one row per eligible player.

### Generated Outputs

- `data/intermediate/merged_features.csv`: Unified player-level dataset containing identity information, FC26 attributes, eligible market valuations, transfer summaries, and a historical performance availability indicator.
- `data/intermediate/integration_report.json`: Summary of integration results, population coverage, identifier integrity, and historical performance availability.

Both files are generated locally and excluded from version control.

### Validation and Reproducibility

The integration validates required input columns, unique identifiers, identity alignment, historical snapshot consistency, valuation eligibility, population preservation, and prediction target integrity.

The implementation also supports optional historical performance integration through validated one-to-one joins while preserving players without historical observations.

Run the integration using:

```bash
python scripts/preprocessing/merge_features.py
```

Run the integration-specific tests using:

```bash
python -m pytest tests/test_merge_features.py -q
```

Run the complete project test suite using:

```bash
python -m pytest -q
```

All 31 integration-specific tests and all 164 project-wide tests passed at the completion of base integration.

### Limitations and Downstream Considerations

The implementation integrates the four base datasets and the validated historical player performance features. Historical performance is joined by canonical player identifier without excluding players who lack appearance records.

The `has_performance_data` indicator identifies players with available historical appearance records. Historical performance is available for 5,829 of the 9,712 eligible merged players, including 5,475 of the 9,086 unflagged modeling players. Missing records indicate incomplete dataset coverage rather than an absence of real-world performance.

The primary machine learning population consists of the 9,086 unflagged eligible identities. Flagged identities remain available for potential sensitivity analyses, subject to downstream validation and agreement.

The merged population represents approximately 52.77% of the original FC26 dataset. Matching and valuation eligibility requirements may introduce selection bias toward better-documented players.

Although every eligible player has recorded transfer history, individual transfer fees and historical records may remain incomplete.

The merged dataset is not itself a finalized machine learning feature matrix. Player identifiers, names, financial estimates, transfer fees, prediction targets, and other inappropriate input variables must be excluded through explicit downstream feature selection.

Market valuation estimation is treated as a snapshot-based estimation task rather than a strictly prospective forecasting task because individual valuation dates may precede the FC26 snapshot.

Historical chemistry relationships, formation statistics, and individual transfer records remain separate datasets because their structures differ from the one-row-per-player integration format.

## Machine Learning Feature Preparation

### Objective

Prepare a consistent, reproducible feature dataset for estimating Transfermarkt player market valuations using FC26 attributes. The shared preparation pipeline supports Linear Regression, Random Forest, and XGBoost while preventing direct target and preprocessing leakage.

### Primary Modeling Population

The integrated dataset contains 9,712 players with eligible historical market valuations. The primary modeling population excludes 626 identities requiring additional review, leaving 9,086 players. Flagged identities remain available in the original integrated dataset for potential sensitivity analysis.

### Feature Selection

Configuration A uses 47 explicitly approved FC26 features:

- 43 numerical features covering general player characteristics, physical attributes, technical abilities, attacking, defending, movement, mentality, and goalkeeping skills.
- Four categorical features: primary position, preferred foot, league name, and body type.

The primary position is derived from the first listed FC26 position.

Player identifiers, financial estimates, transfer fees, valuation metadata, and identity-matching diagnostics are excluded from model inputs.

Aggregate outfield ratings and goalkeeper speed are excluded from the initial modeling configuration because of their structurally different availability across player roles. Detailed underlying attributes remain included. All original ratings remain available for downstream scouting visualizations.

Position-specific rating strings are excluded until their suffix interpretation is established.

### Prediction Target

The prediction target is `market_value_in_eur`, representing the historical Transfermarkt market valuation associated with each eligible player.

The task estimates market valuations rather than predicting future transfer fees.

The target distribution is strongly right-skewed. Raw and logarithmically transformed targets will be compared using training cross-validation, with final evaluation performed in euros.

### Reproducible Data Splitting

All models use the same player-level training and testing assignments.

- Training proportion: 80%.
- Testing proportion: 20%.
- Random seed: 42.
- Cross-validation: five fixed folds within the training population.
- Player identifiers are sorted before splitting to ensure reproducibility independent of input row order.

The held-out testing population is excluded from model development and cross-validation.

### Preprocessing

Reusable scikit-learn preprocessing pipelines provide:

- Median imputation for numerical features.
- Explicit missing categories for categorical features.
- One-hot encoding with safe handling of previously unseen categories.
- Optional numerical standardization for Linear Regression.

Preprocessing transformations are fitted exclusively on the relevant training population, including within individual cross-validation folds.

### Feature Preparation Results

| Metric | Result |
|---|---:|
| Integrated players | 9,712 |
| Primary modeling population | 9,086 |
| Excluded flagged identities | 626 |
| Numerical features | 43 |
| Categorical features | 4 |
| Total raw model features | 47 |
| Encoded features after full training-set preprocessing | 109 |
| Training players | 7,268 |
| Testing players | 1,818 |
| Overlapping training/testing identities | 0 |
| Missing league-level observations | 70 |
| Missing league-name observations | 70 |
| Missing values after preprocessing | 0 |
| Minimum market valuation | €10,000 |
| Median market valuation | €1,000,000 |
| Mean market valuation | €4,505,676.87 |
| Maximum market valuation | €200,000,000 |
| Target skewness | 6.6886 |

### Validation

The implementation was validated against the actual integrated dataset. Training and testing populations demonstrated reasonably comparable valuation and positional distributions.

Additional validation confirmed:

- Complete and unique player assignments.
- Reproducible training, testing, and cross-validation splits.
- Exclusion of prohibited model inputs.
- Successful handling of missing numerical values and unseen categorical values.
- Finite transformed feature matrices.
- Successful export and reloading of prepared datasets.

All 31 feature preparation tests passed, bringing the complete project test suite to 195 passing tests at this development milestone.

### Generated Outputs

Run the feature preparation pipeline from the repository root:

`python scripts/ml/prepare_features.py`

Generated files:

- `data/intermediate/ml_features_a.csv`
- `data/intermediate/ml_split_assignments.csv`
- `data/intermediate/ml_feature_report.json`

These intermediate outputs are generated locally and excluded from version control.

### Limitations and Remaining Work

Configuration A uses FC26 attributes only. Configuration B adds eight validated historical performance features. Both configurations have been evaluated across Linear Regression, Random Forest, and XGBoost using controlled common-population comparisons.

The selected feature set represents an initial modeling configuration rather than an empirically established optimal feature combination. Excluding flagged identities reduces potential matching errors but does not guarantee perfect identity accuracy or eliminate population selection bias.

Historical valuation dates may precede the FC26 snapshot date. Consequently, the modeling task should be interpreted as cross-sectional market valuation estimation rather than prospective forecasting.

Predictive model training, target transformation comparisons, held-out evaluation, and website prediction exports have been completed. Detailed experimental results are documented in `docs/model_results.md`.

## Historical Performance Model Evaluation

### Objective

The historical performance experiments investigate whether recent
appearance statistics provide additional predictive information beyond
FC26 player attributes.

### Controlled Experimental Population

Historical performance records are available for 5,475 of the 9,086
primary modeling players, representing approximately 60.3% coverage.

All paired Configuration A and Configuration B experiments use the same
5,475 player identities and preserve their original training, held-out,
and cross-validation assignments.

| Setting | Value |
|---|---:|
| Common modeling population | 5,475 |
| Training players | 4,402 |
| Held-out players | 1,073 |
| Training cross-validation folds | 5 |
| Configuration A raw features | 47 |
| Configuration B raw features | 55 |
| Additional historical features | 8 |

The additional features include appearances, minutes played, goals,
assists, yellow cards, red cards, goals per 90 minutes, and assists
per 90 minutes.

The per-90 features remain missing for players below the minimum
450-minute threshold. Within the common population, 1,954 players
have missing values for each per-90 feature. Missing numerical
values are handled through training-fitted median imputation.

### Evaluation Approach

Linear Regression, Random Forest, and XGBoost are evaluated using
FC26-only and combined-feature configurations.

The paired Linear Regression and XGBoost experiments reuse their
original model settings. Random Forest additionally evaluates
hyperparameter-tuned configurations using training cross-validation.

Both raw and log1p target transformations are evaluated. Pooled
training cross-validation MAE remains the primary selection metric,
with held-out MAE, RMSE, and R-squared providing complementary
evaluation information.

The shared evaluation infrastructure ensures consistent preprocessing,
prediction export, baseline calculation, and metric definitions.

### Findings and Final Model Selection

Historical performance features reduced Linear Regression cross-validation
MAE by approximately 1.29% and held-out RMSE by approximately 10.14%,
while held-out MAE remained nearly unchanged.

The additional features did not improve the primary selection metric
for Random Forest or XGBoost under the evaluated configurations.

These findings indicate that the additional historical features did
not consistently improve market valuation estimation.

Full-population XGBoost (Experiment A3) is selected for the website
because it achieved the lowest pooled training cross-validation MAE
among the evaluated full-population models and provides predictions
for all 9,086 eligible players.

Random Forest achieved better held-out RMSE and R-squared, demonstrating
that model preference depends on the evaluation objective.

### Implementation and Reproduction

The paired Linear Regression and XGBoost experiments are implemented in
`scripts/ml/historical_performance_models.py`.

Run the experiments after preparing the original ML features and
historical performance features:

```bash
python -m scripts.ml.historical_performance_models --model all
```

Individual model families can be evaluated using `--model linear`
or `--model xgboost`.

Each experiment exports its metrics and player predictions to
`data/intermediate/model_results/` without replacing the original
full-population A1 and A3 outputs.

### Validation

The implementation passed 76 focused automated tests covering data
validation, population alignment, split preservation, feature
selection, model configuration, and shared evaluator integration.

All four experiments exported exactly 5,475 unique player predictions,
including 4,402 training cross-validation predictions and 1,073
held-out predictions.

Exact player and prediction-source alignment was verified across
all four exports.

### Limitations

Historical appearance coverage varies substantially across leagues,
restricting the common-population findings to players with available
records.

The common-population metrics should not be directly compared with
full-population metrics to isolate the effect of additional features.

Historical performance statistics are limited to eight aggregate
features and may omit important tactical, positional, and contextual
information.

The snapshot cutoff excludes later records but does not guarantee
that all input features precede each individual historical valuation
date. The task remains cross-sectional estimation rather than
prospective forecasting.

Different hyperparameter search budgets limit conclusions about the
relative capabilities of the model families.

Small performance differences have not been evaluated for statistical
significance.

Detailed numerical results are available in `docs/model_results.md`.

## Interactive Player Rating and Market Valuation Scatterplot

### Purpose

The scatterplot introduces the financial trade-offs involved in soccer squad construction. It allows users to explore the relationship between individual player ratings and listed market valuations before constructing a starting XI under a limited budget.

### Dataset

The visualization uses 9,086 eligible, unflagged players from the integrated FC26 and Transfermarkt datasets, using September 19, 2025, as the reference snapshot date.

### Visual Encodings

- **Mark:** Each circle represents one player.
- **Horizontal position:** FC26 overall player rating, represented using a linear scale.
- **Vertical position:** Listed market valuation in euros, represented using a logarithmic scale.
- **Color:** Primary positional group (forward, midfielder, defender, or goalkeeper).
- **Highlighting:** The selected player is visually emphasized while other players are de-emphasized.

The logarithmic valuation scale improves readability across several orders of magnitude. Intermediate currency tick labels provide additional reference points without altering the underlying scale.

### Interaction

Users can hover over player points to inspect their name, club, primary position, age, overall rating, and listed market valuation.

Clicking a player highlights the corresponding point and updates the selected-player summary. Selecting another player replaces the previous selection. Clicking the selected player again or clicking empty chart space clears the selection.

### Implementation

The visualization uses HTML, CSS, JavaScript, and D3.js. Data loading, shared application state, visualization rendering, and styling are organized into separate files to support maintainability and integration with subsequent scouting and squad construction components.

Player data and metadata are loaded during initialization. Transfer history is not loaded during initial scatterplot rendering.

### Validation

Manual desktop browser testing confirmed:

- Successful rendering of all 9,086 player points.
- Correct hover tooltips and selected-player highlighting.
- Correct selected-player summary updates.
- Successful selection replacement and clearing.
- Smooth hovering, clicking, and scrolling during local testing.
- No application-specific JavaScript errors observed during console inspection.

The existing Python regression suite also passed all 281 tests following frontend implementation.

### Limitations

Players with identical ratings and valuations may overlap. Subsequent filtering and sorting functionality will improve access to individual players within dense regions.

FC26 ratings are game-derived assessments rather than objective measurements of real-world performance. Transfermarkt valuations are estimated market values rather than guaranteed transfer fees.

Local browser performance does not establish public deployment performance. Mobile responsiveness, keyboard accessibility, and final deployment testing remain necessary.


## Interactive Player Filtering and Sorting

### Purpose

The filtering and sorting interface allows users to narrow the player population according to specific scouting requirements. It supports identifying players who satisfy positional, financial, and ability constraints before constructing a starting XI.

The interface complements the rating and market valuation scatterplot by providing structured access to individual players, including those whose points overlap within dense chart regions.

### Filtering and Sorting

Users can filter the player population using:

- Short or full player names.
- Primary positional group.
- Specific primary position.
- League.
- Club.
- Nationality.
- Minimum and maximum overall rating.
- Minimum and maximum listed market valuation.

Name searching is case-insensitive and accent-insensitive. Multiple search terms can appear in different orders.

All active filtering conditions are applied together. Rating and valuation boundaries are inclusive. Market valuation inputs are expressed in millions of euros and converted to full euro amounts internally.

Specific position options depend on the selected positional group, while available club options depend on the selected league.

Nine sorting options are supported:

- Overall rating: highest or lowest first.
- Listed market valuation: lowest or highest first.
- Potential: highest first.
- Age: youngest or oldest first.
- Model valuation gap: highest first.
- Player name: alphabetical order.

Canonical player identifiers provide deterministic ordering when sorting values are identical.

### Visual Design and Interaction

The results table displays player names, primary positions, clubs, ages, overall ratings, potential ratings, and listed market valuations.

The scatterplot and results table share the same filtered player population. Selecting a player in either component highlights the corresponding player in both components and updates the selected-player summary.

Selecting a player on the scatterplot automatically navigates the results table to the corresponding page. A primary selection is cleared when the active filters exclude that player.

The interface includes result counts, pagination, empty-result feedback, invalid-input messages, and a reset control.

The results table displays 20 players per page to maintain readability and reduce unnecessary rendering.

### Implementation

The implementation uses HTML, CSS, JavaScript, and D3.js without introducing additional frontend dependencies.

Shared application state manages filtering, sorting, player selection, comparison selection, and component subscriptions.

Normalized player names are indexed during initialization. Filtered and sorted results are cached until filter settings change. Search input uses a 150-millisecond debounce to reduce unnecessary rendering during typing.

Invalid numerical ranges and unsupported sorting options are rejected before shared application state is modified.

The interface uses responsive CSS layouts that adapt to desktop, tablet, and mobile viewport widths. The results table supports horizontal scrolling on narrower screens to preserve column readability.

### Validation

Manual browser testing covered:

- Individual and combined filtering conditions.
- Case-insensitive and accent-insensitive name searching.
- Dependent position and club dropdowns.
- All nine sorting options.
- Pagination and result counts.
- Bidirectional scatterplot and table selection.
- Invalid numerical ranges and empty results.
- Filter reset behavior.
- Desktop, tablet, and mobile layouts.

All 31 desktop browser checks passed. Additional responsive layout verification was completed using browser device emulation.

The shared application state passed all 97 automated JavaScript tests covering utility functions, filtering, sorting, validation, selection, caching, state isolation, and subscription behavior.

The existing Python regression suite passed all 281 tests, bringing the combined automated test count to 378 passing tests.

Run the JavaScript tests from the repository root:

```bash
node --test tests/test_player_state.mjs
```

Run the Python regression suite using:

```bash
python -m pytest -q
```

### Limitations

Position filtering uses each player's primary FC26 position rather than every position the player can potentially occupy.

Model valuation gaps represent differences between estimated and listed market valuations. Positive gaps do not establish that a player is undervalued or available at the listed price.

Automated JavaScript tests validate shared application state rather than browser-specific rendering and DOM interactions. These interactions were evaluated through manual browser testing.

Responsive testing was performed using browser device emulation rather than physical mobile and tablet devices. Comprehensive accessibility and public deployment testing remain necessary.

## Interactive Player Scouting Profiles

### Purpose

The player scouting profile extends the rating and market valuation scatterplot and filtered player results by providing a detailed view of an individual player. It helps users understand why players with similar overall ratings may differ in positional suitability, technical ability, physical characteristics, and financial history.

Rather than relying exclusively on overall ratings, users can inspect the characteristics that may influence squad construction decisions.

### Player Information

Each profile presents the selected player's:

- Short and full name, club, league, and nationality.
- Primary and additional listed positions.
- Overall and potential ratings.
- Age, height, and weight.
- Preferred foot, weak foot rating, and skill moves rating.
- Listed market valuation and valuation date.
- Position-specific ratings and individual attributes.
- Historical transfer summary and detailed transfer records.

Unavailable information is displayed as unknown rather than being replaced with misleading numerical values.

### Position Suitability

Position suitability is visualized using horizontal bars on a consistent 0–100 scale. Outfield players are evaluated across common tactical positions, with additional listed tactical variants included when available.

The bars are sorted from highest to lowest rating. Colors follow the positional group encoding established in the scatterplot:

- Green: forwards.
- Gold: midfielders.
- Blue: defenders.
- Purple: goalkeepers.

Primary and additional listed positions are explicitly identified. Goalkeepers display their goalkeeper-specific position rating rather than irrelevant outfield suitability ratings.

The visualization uses the base FC26 position ratings without applying their associated modifiers. This provides a consistent, provisional measure of positional suitability while avoiding unsupported assumptions about the meaning of the modifiers.

### Individual Player Attributes

Individual attributes are displayed using horizontal bars with numerical labels and a consistent 0–100 scale.

Outfield profiles include 15 technical and physical attributes covering acceleration, sprint speed, stamina, strength, vision, finishing, crossing, passing, interceptions, tackling, marking, composure, ball control, and heading.

Goalkeeper profiles instead display six role-specific attributes: diving, handling, kicking, reflexes, speed, and positioning.

Attributes are sorted by rating to make individual strengths and weaknesses easier to identify. Missing or invalid ratings are excluded rather than treated as zero.

### Historical Transfer Information

The profile initially displays a compact transfer summary containing the number of recorded transfers, number of known fees, latest recorded transfer date, and latest recorded fee.

Users can expand the detailed transfer history to inspect historical club movements, transfer dates, seasons, recorded fees, and market valuations at the time of transfer.

Records are ordered from most recent to oldest. Distinct transfers occurring on the same date are preserved.

Missing transfer fees are distinguished from recorded zero fees. Ambiguous latest transfer fees are explicitly identified instead of being presented as confirmed numerical amounts.

### Lazy Loading and Performance

The historical transfer dataset is approximately 12.7 MB and is not required for initial player exploration.

To reduce unnecessary startup requests, detailed transfer history is loaded only when explicitly requested by the user. Successful requests are cached for subsequent use, and concurrent requests share the same loading operation.

Failed requests can be retried. Outdated asynchronous responses are ignored when the user changes their selection or closes the transfer history, preventing information from a previously selected player from appearing in the current profile.

### Interaction and Shared State

The profile subscribes to the existing application state, ensuring consistent player selection across the scatterplot, filtered results table, compact selection summary, and detailed scouting profile.

Selecting a player updates all profile sections. Clearing the selection or applying filters that exclude the selected player returns the profile to its empty state.

A navigation link beneath the scatterplot provides direct access to the detailed profile without changing the selected player.

The implementation uses D3 data joins, linear scales, and event-driven updates alongside semantic HTML and responsive CSS.

### Implementation

The feature is organized across the following files:

- `index.html`: profile structure, explanatory text, and transfer history controls.
- `js/scouting/playerProfile.js`: profile rendering, data formatting, position and attribute extraction, transfer history retrieval, and lazy loading.
- `js/main.js`: integration with the shared application state and existing scouting components.
- `css/scouting.css`: profile layout, rating bars, transfer records, responsive styling, and visual consistency.
- `tests/test_player_profile.mjs`: automated unit tests for profile logic and transfer history loading.

Reusable helper functions separate data processing from visual rendering, allowing the underlying logic to be tested independently of the browser.

### Validation

The feature was evaluated through manual browser testing and automated unit and regression tests.

Manual testing covered player selection synchronization, profile navigation, switching between players, goalkeeper-specific displays, deselection, filtering, transfer history expansion, request caching, missing transfer fees, and network failure recovery.

The automated testing results were:

| Test category | Passed | Failed |
|---|---:|---:|
| Player scouting profile tests | 107 | 0 |
| Existing JavaScript state tests | 97 | 0 |
| Python preprocessing and machine learning tests | 281 | 0 |
| Total | 485 | 0 |

JavaScript syntax checks and Git whitespace checks also passed.

The automated profile tests cover data formatting, date validation, positional suitability, role-specific attributes, transfer summaries, historical record retrieval, asynchronous loading, caching, and error recovery. Browser interactions were evaluated separately through manual testing.

### Limitations

FC26 ratings are game-derived assessments rather than direct measurements of real-world player performance. Position ratings should therefore be interpreted as approximate indicators of suitability.

Historical transfer records may contain missing or ambiguous financial information. Listed market valuations are estimates and should not be interpreted as guaranteed transfer prices.

Although lazy loading reduces initial network requests, the complete transfer history dataset is downloaded when first requested. Further dataset optimization may be beneficial before deployment.

The profile supports individual player exploration. Dedicated radar chart comparisons and predicted-versus-listed market valuation visualizations are planned as separate features.

## Interactive Player Radar Chart

### Purpose

The radar chart helps users understand why players with similar overall ratings can offer different strengths and tactical benefits. Rather than relying exclusively on overall ratings or market valuations, users can compare individual attributes and consider which strengths best address their squad's positional and financial requirements.

### Role-Specific Attributes

The visualization uses six FC26 attributes for each player type.

| Outfield players | Goalkeepers |
|---|---|
| Pace | Diving |
| Shooting | Handling |
| Passing | Kicking |
| Dribbling | Reflexes |
| Defending | Speed |
| Physical | Positioning |

Outfield players can be compared across different outfield positions. Goalkeepers can only be compared with other goalkeepers because their attribute sets measure different abilities.

All six attributes must contain valid numerical ratings between 0 and 100. Missing or invalid ratings are not replaced with zero, and incomplete attribute sets are excluded from polygon rendering and comparison search.

### Visual Encoding

The radar chart uses six equally spaced radial axes with a fixed 0–100 rating scale. Reference rings appear at 20-point intervals, allowing users to compare attribute magnitudes consistently across players.

The primary player is represented by a solid green polygon, while the comparison player is represented by a dashed blue polygon. Transparent fills help distinguish overlapping shapes without completely obscuring either player's attributes.

Individual markers support hover and keyboard-focus tooltips that display the player's name, attribute, and exact rating.

The accompanying numerical table provides precise values and signed differences, calculated as:

`Attribute difference = Primary player rating - Comparison player rating`

Positive differences favor the primary player, negative differences favor the comparison player, and zero indicates a tie. Higher ratings are highlighted using the corresponding player's color.

Polygon area is not used as an overall player quality score.

### Comparison Search and Interaction

The primary player is selected through the existing scouting scatterplot or results table. The radar chart and scouting profile use the same shared player selection state.

The comparison search operates independently of the main scouting filters, allowing users to search across the full eligible player dataset.

Search supports abbreviated and full names, partial matches, case-insensitive matching, accent normalization, and multiple search terms. Results are ranked by overall rating, followed by player name and player ID for deterministic ordering.

A maximum of 20 results is displayed at a time. When additional matches exist, users are encouraged to refine their search.

The comparison interface prevents:

- Comparing a player against themselves.
- Comparing goalkeepers with outfield players.
- Comparing players with incomplete or invalid radar attributes.

Users can replace or clear the comparison player without changing the primary selection. When the primary player changes, an existing compatible comparison is retained. Duplicate or incompatible comparisons are cleared automatically.

Deselecting or filtering out the primary player returns the radar chart to its empty state and clears the comparison.

### Educational Interpretation

The comparison generates an accompanying explanation that identifies:

- The number of attributes in which each player has a higher rating.
- The number of tied attributes.
- Each player's largest attribute advantage, when applicable.
- Differences in listed market valuation, when both valuations are valid.

These explanations connect individual player strengths to the broader squad construction problem. Leading in more attributes does not necessarily make a player the better signing because positional needs, tactical suitability, and financial constraints influence the decision.

Listed market valuations are estimates rather than guaranteed transfer prices.

### Implementation

The radar feature is implemented in `js/scouting/radarChart.js` using JavaScript, D3.js, and SVG. The HTML structure is defined in `index.html`, with styling and responsive layouts in `css/scouting.css`.

The implementation separates attribute validation, comparison eligibility, search indexing, numerical comparisons, coordinate calculations, visual rendering, educational interpretation, and application state integration.

The component subscribes to shared selection and comparison state changes. Rendering guards prevent nested updates when invalid comparisons are cleared. Event listeners, subscriptions, and generated visual elements are removed through the component's cleanup function.

The responsive layout supports desktop, tablet, and mobile screen sizes.

### Validation and Testing

The dedicated radar test suite is located in `tests/test_radar_chart.mjs`.

Run the radar tests using:

`node --test tests/test_radar_chart.mjs`

The suite contains 220 passing unit tests covering 15 independently testable exported functions, including role detection, attribute validation, comparison eligibility, search behavior, numerical differences, radar geometry, polygon coordinates, formatting, and educational interpretations.

Manual browser testing verified 25 interaction scenarios, including player selection, comparison replacement, incompatible comparison prevention, goalkeeper comparisons, filtering, tooltips, keyboard navigation, and search result limits.

Responsive layouts were verified at the following viewport sizes:

- Desktop: 1440 × 900
- Tablet: 768 × 1024
- Mobile: 390 × 844

Regression testing also confirmed that all 204 existing JavaScript tests and 281 Python tests continued to pass, resulting in 705 passing automated tests across the project at the time of implementation.

### Limitations

FC26 attributes are game-derived estimates of player abilities rather than direct measurements of real-world performance. The radar chart provides descriptive comparisons and should not be interpreted as a definitive ranking of players.

The visualization does not account directly for every aspect of tactical suitability, chemistry, historical performance, or squad-level optimization. These considerations are addressed separately within the broader squad construction workflow.

The radar unit tests validate computational behavior, while DOM interactions and responsive layouts are evaluated through manual browser testing.


## Interactive Player Market Valuation Analysis

### Purpose

The market valuation visualization helps users investigate differences between listed player valuations and machine learning estimates. It introduces model-based scouting as an additional source of information when evaluating players under financial constraints.

A positive valuation gap may identify a player worth investigating further, but it does not establish that the player is undervalued. Similarly, a negative gap does not establish that a player is overpriced.

### Valuation Data

The visualization uses the listed and model-predicted valuations exported to `data/processed/players.json`. All monetary values are expressed in euros.

The final selected website model is XGBoost from Experiment A3, which estimates market valuation using FC26 player attributes and the log1p target transformation. The visualization retrieves model information and held-out evaluation metrics dynamically from `data/processed/metadata.json`, allowing the prediction model to be replaced without redesigning the interface.

The current dataset contains 9,086 eligible, unflagged matched players, including 8,056 outfield players and 1,030 goalkeepers.

### Valuation Gap Calculation

The absolute valuation gap is calculated as:

`Valuation gap = Predicted valuation - Listed valuation`

The relative valuation gap is calculated as:

`Percentage gap = (Valuation gap / Listed valuation) * 100`

Both quantities are calculated from the original monetary values rather than relying on previously stored differences.

Players are classified into three categories:

- **Above:** Predicted valuation exceeds listed valuation.
- **Below:** Predicted valuation is lower than listed valuation.
- **Equal:** Predicted and listed valuations are identical.

### Population-Level Visual Encoding

The interactive scatterplot represents each eligible player as a point, with listed valuation on the horizontal axis and predicted valuation on the vertical axis.

Both axes use logarithmic scales because player valuations span several orders of magnitude. A shared monetary domain is calculated from the complete dataset, with proportional padding to prevent points from being clipped at the chart boundaries.

The axis domains remain fixed when users filter the player population, preserving a consistent visual reference for comparisons.

A dashed equality line represents identical listed and predicted valuations. The point colors encode the direction of the valuation difference:

- **Green:** Predictions above listed valuations.
- **Blue:** Predictions below listed valuations.
- **Gray:** Equal valuations.

Population statistics summarize the number and percentage of valid players in each category. Players with unavailable or invalid valuation pairs are excluded from the plotted population and reported separately.

### Individual Player Comparison

Selecting a player displays their listed valuation, predicted valuation, absolute valuation gap, and percentage difference.

Two horizontal bars compare the monetary values using a shared zero-based linear scale. The larger valuation determines the maximum bar length, preserving the proportional relationship between the two values.

The accompanying explanation describes the direction and magnitude of the difference without presenting the model prediction as proof of a player's true market value.

### Interaction and Shared State

The valuation visualization uses the existing shared application state rather than maintaining independent player selections or filters.

Users can select players directly from the valuation scatterplot, the rating-versus-valuation scatterplot, or the player results table. The selected player is synchronized across the scouting visualizations.

Hovering over a point reveals detailed valuation information. Selecting the same point again or clicking empty chart space clears the primary selection.

Existing scouting filters update the plotted population and its distribution statistics. If a filter excludes the selected player, the individual valuation comparison is cleared.

Changes to the radar comparison player do not affect the primary player's valuation analysis.

### Prediction Sources and Model Evaluation

Predictions are identified as either cross-validation predictions or held-out test predictions.

- **Cross-validation predictions:** Generated using models trained without the corresponding player's record in that fold. Cross-validation also informs model selection, so these predictions should not be interpreted as an entirely independent evaluation of the selected modeling procedure.
- **Held-out test predictions:** Generated for players reserved for test evaluation rather than model training.

The selected A3 model achieved the following held-out evaluation results:

| Metric | Result |
| --- | ---: |
| Mean Absolute Error (MAE) | €1.29 million |
| Root Mean Squared Error (RMSE) | €4.04 million |
| R-squared | 0.869 |

These metrics describe aggregate predictive performance and do not guarantee the accuracy of individual estimates.

### Implementation

The visualization is implemented using JavaScript, D3.js, SVG, HTML, and CSS.

The `js/scouting/valuationChart.js` module separates valuation validation, comparison calculations, population summaries, scale construction, formatting, model metadata processing, educational explanations, and rendering.

The module integrates with the existing application state and reuses the shared currency formatting utility. No additional frontend dependencies or backend services are required.

### Validation and Testing

The valuation module is tested using 270 automated unit tests in `tests/test_valuation_chart.mjs`.

The tests cover all 16 computational exports, including:

- Valuation input validation and invalid data handling.
- Absolute and percentage valuation gap calculations.
- Valuation category classification and visual encodings.
- Scatterplot point preparation and population statistics.
- Shared logarithmic domains and axis ticks.
- Monetary and percentage formatting.
- Individual proportional valuation bars.
- Prediction source identification.
- Educational explanations and budget interpretation.
- Dynamic model metadata and evaluation metrics.
- Preservation of original player records and metadata.

Deterministic fixtures allow the tests to run independently of the generated datasets.

Manual browser testing verified selection synchronization, tooltip behavior, filtering, empty results, reset behavior, sorting, individual comparisons, and independence from radar comparison selections.

Responsive behavior was verified at the following viewport sizes:

| Device | Width | Height |
| --- | ---: | ---: |
| Desktop | 1440 px | 900 px |
| Tablet | 768 px | 1024 px |
| Mobile | 390 px | 844 px |

At the completion of this feature, the automated regression testing results were:

| Test Suite | Passed | Failed |
| --- | ---: | ---: |
| Player state | 97 | 0 |
| Player scouting profiles | 107 | 0 |
| Player radar chart | 220 | 0 |
| Market valuation visualization | 270 | 0 |
| Python backend | 281 | 0 |
| **Total** | **975** | **0** |

All JavaScript syntax checks and the Git whitespace check also passed.

### Limitations

- The model estimates historical snapshot valuations rather than forecasting future transfer prices.
- Listed valuations are estimates and may differ substantially from actual negotiated transfer fees.
- The prediction model may omit relevant financial, contractual, tactical, and contextual factors.
- Large valuation differences can reflect model error rather than genuine market inefficiency. In particular, predictions for exceptionally expensive players may underestimate their listed valuations.
- The logarithmic visualization and individual comparison currently require strictly positive listed and predicted valuations. Zero, negative, missing, and non-finite valuation pairs are treated as unavailable. All players in the current exported dataset have valid positive valuation pairs.
- The selected model achieved the lowest pooled training cross-validation MAE among the evaluated full-population configurations. This does not establish that it is universally superior or that individual valuation estimates are reliable.

Squad budget calculations use listed valuations rather than model predictions, ensuring that estimated valuation differences do not artificially increase the available squad budget.


## Scouting Interface Polish and Accessibility

### Purpose

The final scouting interface review focused on improving visual
consistency, navigation, responsiveness, readability, and accessibility
across the existing player exploration features.

These improvements preserve the underlying data, visual encodings,
application state, and analytical functionality.

### Section Navigation

A responsive section navigation panel provides direct access to:

- Player filtering controls
- Player rating versus market valuation scatterplot
- Player scouting results
- Individual player profiles
- Player attribute comparisons
- Machine learning valuation analysis

The navigation uses native HTML anchor links and descriptive section
identifiers. This reduces unnecessary scrolling and allows users to
move directly between related analytical tasks.

The navigation adapts to narrower screens, including a two-column
layout on mobile devices.

### Visual Consistency and Information Density

Targeted CSS improvements reduce unnecessary vertical spacing while
preserving readability and information hierarchy.

The improvements include:

- More compact empty states for player profiles, radar comparisons,
  and individual valuation comparisons.
- Reduced spacing between historical transfer records.
- Reduced internal padding within transfer record cards.
- More compact spacing between transfer dates, club names, and
  financial information.

Existing font sizes, visual encodings, financial values, and
interaction behavior remain unchanged.

Recorded zero transfer fees remain distinguishable from unknown fees.

### Responsive Design Validation

The scouting interface was manually evaluated using the following
viewport dimensions:

| Device category | Viewport | Horizontal overflow |
| --- | --- | --- |
| Desktop | 1440 x 900 | None |
| Tablet | 768 x 1024 | None |
| Mobile | 390 x 844 | None |

Responsive validation included:

- Introduction and filtering controls.
- Player rating versus valuation scatterplot.
- Results table and pagination.
- Individual player profiles and attribute bars.
- Expanded historical transfer records.
- Interactive radar comparisons.
- Machine learning valuation scatterplot and model metrics.
- Individual valuation comparisons.

Document-level horizontal overflow was checked by comparing the
document scroll width against the viewport client width.

The results table retains its internal scrolling behavior where
necessary to preserve readable columns on smaller screens.

### Accessibility Validation

Manual keyboard navigation checks included:

- Tab and Shift+Tab navigation.
- Enter activation of links and supported interactive elements.
- Space activation of buttons.
- Arrow-key navigation within native dropdown controls.
- Visible keyboard focus indicators.
- Keyboard selection of players from the results table.
- Keyboard activation of transfer history controls.
- Keyboard inspection of radar attribute markers.
- Keyboard navigation through the section navigation links.

Additional document structure checks confirmed:

- A descriptive document title.
- An English document language declaration.
- One main content landmark.
- One primary heading.
- No unlabeled inputs identified by the inspection script.
- No unnamed buttons identified by the inspection script.

No keyboard traps were observed during manual testing.

These checks represent targeted accessibility validation rather than
a comprehensive WCAG compliance audit.

### Regression Testing

The existing automated test suites were rerun after the final HTML
and CSS improvements.

| Test suite | Tests passed |
| --- | ---: |
| Player state and filtering | 97 |
| Player scouting profiles | 107 |
| Interactive radar chart | 220 |
| Machine learning valuation analysis | 270 |
| Python preprocessing and machine learning | 281 |
| **Total** | **975** |

All JavaScript syntax checks and Git whitespace checks passed.

Manual verification also confirmed that the updated navigation,
compact empty states, and historical transfer cards preserve the
previously implemented scouting interactions.

### Implementation Scope

The interface improvements are implemented in:

- `index.html`
- `css/scouting.css`

No changes were required to the underlying JavaScript application
logic, Python preprocessing pipeline, machine learning models, or
generated player datasets.

### Limitations

Responsive and keyboard accessibility checks were performed manually
at selected viewport dimensions.

The validation does not establish compatibility with every browser,
device, assistive technology, or accessibility standard.

Further integration testing will be required after the scouting
interface is connected to the squad construction and team comparison
components.

## Historical Performance Preprocessing

### Approach

Appearance records are aggregated for each matched player over the 12 months
ending at the September 19, 2025 snapshot (September 20, 2024 onward). Later
matches are excluded to prevent leakage.

| Feature | Description |
|---|---|
| perf_appearances | Recorded matches |
| perf_minutes, perf_goals, perf_assists | Totals |
| perf_yellow_cards, perf_red_cards | Totals |
| perf_goals_per_90, perf_assists_per_90 | Rates, missing below 450 minutes |

Players with no records in the window have missing values, not zeros.
`merge_features.py` attaches these features when
`data/intermediate/performance_features.csv` exists and sets
`has_performance_data`.

### Results

| Metric | Result |
|---|---:|
| Raw appearance records | 1,894,350 |
| Records after the snapshot, excluded | 128,391 |
| Records in the 12-month window | 151,064 |
| Matched players with records | 6,282 of 12,941 (48.54%) |
| Of those, players below 450 minutes | 2,474 |
| Modeling population with records | 5,475 of 9,086 (60.3%) |

The Configuration A feature file and split assignments were unchanged after
rerunning integration.

### Reproduction

```bash
python -m scripts.preprocessing.prepare_performance
python -m scripts.preprocessing.merge_features
python -m pytest tests/test_prepare_performance.py -q
```

### Limitations

Coverage depends heavily on the player's league. Among modeling players it is
about 95% for the Premier League and La Liga but under 10% for Major League
Soccer and the Argentine league (leagues as listed at the snapshot). Any
comparison between Configurations A and B must use the same player population,
and results should not be generalized to poorly covered leagues. Records cover
only competitions present in the source.


## Historical Teammate Familiarity

### Approach

For the 9,086 website players, starting lineups from the 12 months ending at
the September 19, 2025 snapshot are grouped by game and club. Every two
players in a group gain one shared start. Substitute appearances are not
counted. Club and national team matches both count.

### Output: chemistry.json

| Field | Description |
|---|---|
| schema_version | Currently 1 |
| snapshot_date | End of the window |
| full_familiarity_starts | Shared starts treated as fully familiar (20) |
| players_with_starts | IDs of players with at least one recorded start |
| pairs | `[lower player_id, higher player_id, shared starts]` |

Familiarity between two players is
`min(shared starts / full_familiarity_starts, 1)`. If both players are in
`players_with_starts` and have no pair, familiarity is an observed zero. If
either is absent from that list, it is unknown.

The cap of 20 is a simple, explainable choice, not a fitted or validated
value.

### Results

| Metric | Result |
|---|---:|
| Website players with recorded starts | 7,669 of 9,086 (84.4%) |
| Pairs with at least one shared start | 65,966 |
| Fully familiar pairs | 4,910 |
| File size | 1.26 MB |

### Reproduction

```bash
python -m scripts.preprocessing.prepare_chemistry
python -m pytest tests/test_prepare_chemistry.py -q
```

### Limitations

Only competitions present in the source are covered, and coverage differs by
league. Shared starts do not measure how well two players actually combine.
A player who recently changed club can appear unfamiliar with current
teammates.


## Chemistry Visualization

Lines join tactically neighboring positions. Each link between two picked
players is scored out of 100: 50 points for shared starts (scaled to the
familiarity cap), 25 for the same club, 15 for the same league and 10 for the
same nationality. Team chemistry is the average over filled links.

Score is encoded by line width and color. A dashed line marks a pair whose
shared-start history is unknown; it earns no familiarity points, so its score
is a lower bound.

The weights are the team's provisional proposal, not fitted or validated.
The factors overlap: players who start together usually share a club and a
league. Team chemistry is not adjusted for how many links are filled.

## Team scoring and budget efficiency

The squad builder evaluates player assignments using a shared scoring
engine in `js/comparison/teamScore.js`. The scoring panel presents
these results without duplicating the underlying calculations.

### Position-adjusted ability

Team ability is the arithmetic mean of the base FC26 position ratings
for the players' assigned formation roles.

- Assigned-position ratings are used instead of overall ratings.
- Position rating modifiers are excluded.
- Outfield players may occupy non-listed outfield positions.
- Goalkeepers and outfield players cannot exchange roles.
- Missing position ratings are not replaced with overall ratings or zero.

This approach allows the same players to produce different ability
scores when their positional assignments change.

### Team chemistry

Team chemistry is the arithmetic mean of the chemistry scores across
occupied neighboring-player links defined by the selected formation.

Each link combines:

- Historical shared starts: up to 50 points.
- Same club: 25 points.
- Same league: 15 points.
- Same nationality: 10 points.

Unknown historical familiarity contributes no historical points.
The interface reports evaluated links and unknown-history coverage.

### Overall team quality

Overall team quality is calculated as:

    Quality = 0.85 * Ability + 0.15 * Chemistry

Ability and chemistry are measured on a 0-100 scale.

The weights prioritize individual positional ability while retaining
a meaningful contribution from teammate familiarity.

These weights are design choices rather than empirically validated
predictors of soccer match performance.

### Budget efficiency and utilization

Budget efficiency measures team quality relative to actual spending:

    Efficiency = Quality / (Spending / 100,000,000)

The result represents quality points per EUR 100 million spent.
Efficiency is not a percentage and is not bounded by 100.

Budget utilization is calculated separately:

    Utilization = 100 * Spending / Budget

Utilization may exceed 100 percent when a squad exceeds its budget.

Spending uses listed historical market valuations rather than
machine-learning valuation predictions.

Efficiency is a descriptive comparison metric, not the optimization
objective. The recommended XI should maximize overall team quality
subject to the available budget and assignment constraints.

### Completion and feasibility

Partial squads display available ability, chemistry, spending and
budget utilization.

Overall quality and efficiency require a complete, structurally valid
starting XI containing eleven unique players.

Complete squads exceeding the budget retain their diagnostic quality
and efficiency scores but are explicitly marked as infeasible.

Changing only the budget does not change the quality or efficiency
of an otherwise unchanged squad.

### Frontend integration

The squad builder refreshes its evaluation when player assignments,
formation or budget changes.

Selecting a position or chemistry link without modifying the squad
does not trigger an unnecessary scoring recalculation.

The scoring panel uses fixed 0-100 visual scales for quality, ability
and chemistry. Efficiency and utilization are displayed separately
because they are not bounded ratings.

The squad builder exposes evaluation, squad, formation and budget
getters, together with change subscriptions, for later recommendation
and comparison features.

### Validation

The scoring implementation was validated through:

- 93 scoring-engine unit tests.
- 33 scoring-presentation unit tests.
- 851 passing JavaScript tests across the complete existing suite.
- Real-data validation using 9,086 players, six formations and
  65,966 historical chemistry pairs.
- Independent calculations of ability, chemistry, quality,
  spending, efficiency and utilization.
- Empty, partial, complete, exact-budget and over-budget states.
- Browser checks covering player assignments, position swapping,
  formation changes, budget changes, player removal, squad clearing
  and responsive presentation.

### Limitations

The scoring system is an educational approximation of squad quality,
not a prediction of match results.

Historical familiarity is an imperfect proxy for teammate compatibility,
and incomplete historical coverage may disadvantage some players.

Position ratings do not fully capture tactical systems, coaching
strategies, playing styles or player-specific tactical responsibilities.

More sophisticated tactical compatibility modeling is reserved for
future work.


## Computer-Recommended Starting XI

### Purpose

The recommended XI provides an alternative solution to the squad
construction problem. It demonstrates how individual player ability,
positional suitability, team chemistry, and financial constraints
interact when constructing a complete starting lineup.

The recommendation uses the same formation, budget, eligible player
population, and scoring rules as the user's manually constructed squad.

### Optimization Objective and Constraints

The optimizer maximizes overall team quality:

Q = 0.85A + 0.15C

where A is mean position-adjusted ability and C is mean chemistry
across the formation's neighboring position links.

The optimization problem is subject to the following constraints:

- Exactly eleven distinct players must be assigned.
- Every formation slot must contain one eligible player.
- Goalkeepers may only occupy goalkeeper positions.
- Outfield players may only occupy outfield positions.
- Each player must have a valid base rating for the assigned position.
- Total listed market valuation must not exceed the selected budget.
- All candidates must belong to the eligible frontend player population.

Listed market valuations determine squad costs. Machine learning
predictions are not used as transfer prices.

Budget efficiency is reported separately and is not part of the
optimization objective. The optimizer does not receive additional
points for spending the entire budget or retaining unused funds.

### Optimization Algorithm

The production optimizer implements beam search followed by local
search, based on the experiments described in
[optimization_research.md](optimization_research.md).

The main search procedure consists of the following stages:

1. Construct eligible candidate pools for each formation position.
2. Reduce candidate pools using price-rating frontier selection.
3. Include eligible clubmates of neighboring assigned players to
   preserve potentially valuable chemistry combinations.
4. Calculate a lower bound on the minimum required squad cost.
5. Construct an inexpensive feasible starting squad when possible.
6. Use beam search to explore promising partial lineups.
7. Select the stronger feasible starting solution.
8. Improve the lineup through single-player and two-player
   replacements.
9. Independently validate the final recommendation using the shared
   squad evaluation function.

The default beam width is 300, the default frontier limit is 8,
and local search is limited to 100 iterations.

Candidate ordering and tie handling are deterministic. Repeated
execution with identical inputs produces the same recommendation.

The optimizer distinguishes between insufficient players,
insufficient budget, unsuccessful search, and invalid results.
An unsuccessful heuristic search is not presented as proof that
no feasible squad exists.

### Shared Scoring and Validation

The recommendation uses the same evaluation implementation as the
manual squad builder.

The final evaluation reports:

- Overall team quality.
- Position-adjusted ability.
- Team chemistry.
- Budget efficiency.
- Budget utilization.
- Total spending and remaining budget.
- Formation completion and feasibility.
- Chemistry link coverage and unknown historical familiarity.

Using a shared evaluation function prevents inconsistent scoring
between manually constructed and computer-generated squads.

### Web Worker Architecture

Optimization runs in a separate browser Web Worker rather than
blocking the main application thread.

The recommendation controller prepares a reduced player dataset
containing only the attributes required by the optimizer:

- Canonical player ID.
- Goalkeeper eligibility.
- Listed market valuation.
- Base position ratings.
- Club, league, and nationality identifiers.

The worker also receives historical chemistry data and constructs
its familiarity index during initialization.

Each optimization request includes the current formation, budget,
and a request identifier. Successful responses contain formation
slot IDs and recommended player IDs rather than complete player
records.

The main application reconstructs the recommendation using the
original player records and independently checks its feasibility
before displaying the result.

Request identifiers and constraint tracking prevent outdated
recommendations from being displayed after the formation or budget
changes.

### Visual Design and Interaction

The recommendation interface includes:

- Current formation and budget information.
- An explicit recommendation generation button.
- Loading, success, and failure messages.
- A read-only formation pitch.
- Chemistry links between neighboring positions.
- Position-adjusted player ratings.
- Dashed outlines for non-natural position assignments.
- Overall quality, ability, and chemistry rating bars.
- Budget efficiency, utilization, and spending information.
- Explanatory notes describing the optimization procedure and its
  limitations.

The interface reuses the existing pitch and scoring components.
Both scoring panels use container-scoped data attributes so that
their visualizations remain independent.

The recommended lineup and scoring panel appear side by side on
larger screens and stack vertically on smaller screens.

### State and Constraint Synchronization

Recommendations are generated explicitly rather than automatically
after every interaction.

Changing the formation or budget invalidates the existing
recommendation. The user can then generate a new lineup under
the updated constraints.

Changes to the user's manually constructed squad do not modify
the recommended lineup when the formation and budget remain
unchanged.

Scouting filters do not restrict the optimizer. Recommendations
always search the full eligible player population.

### Implementation

The primary implementation files are:

- `js/comparison/optimizer.js`: Production optimization algorithm.
- `js/comparison/optimizerWorker.js`: Background optimization.
- `js/comparison/recommendationController.js`: Request management,
  constraint synchronization, result validation, and visualization.
- `js/comparison/teamScore.js`: Shared squad evaluation.
- `js/comparison/teamScorePanel.js`: Reusable scoring visualization.
- `js/squad/pitch.js`: Editable and read-only pitch rendering.
- `js/main.js`: Application initialization and component integration.
- `index.html`: Recommendation interface structure.
- `css/squad.css`: Recommendation layout and responsive styling.

The implementation uses JavaScript, D3.js, HTML, CSS, and native
browser Web Workers. No additional runtime dependency or backend
service is required.

### Production Benchmark Results

The production optimizer was evaluated using 9,086 eligible
players, six formations, and five budget levels.

| Benchmark characteristic | Result |
|---|---:|
| Eligible players | 9,086 |
| Formations | 6 |
| Budget levels | 5 |
| Benchmark scenarios | 30 |
| Feasible recommendations | 30/30 |
| Quality matches against research implementation | 30/30 |
| Mean overall team quality | 80.9923 |
| Median production runtime | 657.4 ms |
| Maximum observed production runtime | 841.3 ms |

Runtime measurements were collected locally using Node.js and
include production optimizer preprocessing and final evaluation.
They should not be interpreted as guaranteed browser runtimes.

Additional benchmark checks covered insufficient budgets,
minimum-cost feasibility, supported budget endpoints, and
deterministic behavior.

### Validation and Testing

Focused automated testing includes:

- 73 production optimizer tests.
- 37 recommendation controller helper-function tests.
- Independent verification of squad feasibility and scoring.
- Candidate eligibility and frontier selection.
- Budget and formation validation.
- Duplicate player prevention.
- Deterministic recommendations.
- Preservation of original player data.
- Recommendation reconstruction and constraint tracking.

The complete repository regression checks produced the following
results:

| Validation | Result |
|---|---:|
| JavaScript tests | 961/961 passed |
| Python tests | 400/400 passed |
| Combined automated tests | 1,361 passed |
| JavaScript source syntax checks | 18/18 passed |
| Python linting | Passed |
| Python formatting | 37/37 files formatted |
| Production benchmark scenarios | 30/30 passed |
| Manual browser checks | 21/21 passed |

Manual browser validation covered recommendation generation,
read-only pitch behavior, user squad independence, deterministic
results, budget and formation synchronization, scouting filter
independence, loading states, rapid interactions, stale request
handling, and supported budget endpoints.

Responsive testing covered desktop (1440 x 900), tablet
(768 x 1024), and mobile (390 x 844) layouts.

Targeted accessibility testing covered keyboard navigation,
visible focus, read-only marker behavior, and reduced-motion
preferences.

### Reproduction

Run the focused recommendation tests from the repository root:

```bash
node --test tests/test_recommended_xi.mjs
node --test tests/test_recommendation_controller.mjs
```

Run the complete automated test suites:

```bash
node --test tests/*.mjs
python -m pytest -q
```

With the required processed datasets available, reproduce the
production optimization benchmark:

```bash
node scripts/research/benchmark_production.mjs
```

Serve the website locally:

```bash
python -m http.server 8000
```

Open `http://localhost:8000`, select a formation and budget,
and generate a recommended starting XI.

### Limitations

- Beam search and local search are approximate optimization
  methods and do not guarantee a globally optimal lineup.
- Candidate reduction and bounded search can exclude potentially
  stronger feasible combinations.
- Increasing the available budget does not guarantee a higher
  quality result from the heuristic search.
- The minimum-cost bound is a lower bound and may not represent
  an attainable assignment for every possible candidate dataset.
- The scoring weights are modeling assumptions rather than
  empirically validated predictors of match performance.
- Players may occupy non-natural outfield positions when they
  have valid ratings for those positions.
- Missing historical familiarity contributes no familiarity
  points, potentially disadvantaging players with limited
  historical coverage.
- Listed market valuations are estimates rather than guaranteed
  transfer prices.
- Local benchmark runtimes may differ across browsers, devices,
  and hardware configurations.
- Automated controller tests cover core helper functions;
  browser lifecycle behavior was evaluated through manual testing.
- Accessibility testing is targeted and does not establish
  comprehensive accessibility compliance.

The recommendation should therefore be interpreted as a strong
feasible alternative under the project's simplified model,
rather than a definitive prediction of the best real-world team.


---

## Explanatory Team Comparison

### Purpose

The explanatory team comparison helps users understand why
different starting XIs can achieve different outcomes under
identical financial and positional constraints.

Rather than simply declaring one squad stronger than another,
the interface explains how position-adjusted ability, team
chemistry and spending contribute to the observed differences.

This supports the project's central educational objective:
individual player quality does not necessarily translate
into collective team quality.

### Comparison Eligibility

A comparison is available only when:

- Both starting XIs contain eleven distinct players.
- Both squads satisfy the shared structural and positional
  eligibility requirements.
- Both squads remain within the selected budget.
- Both squads use the same formation.
- Both squads use the same budget.
- All required evaluation metrics are available and finite.

Incomplete, structurally invalid or over-budget squads cannot
participate in the final comparison.

The interface provides explanatory status messages when a
comparison is unavailable.

Changing the formation or budget invalidates the previous
recommendation. Users must generate a new recommendation
under the updated constraints.

Changing the user's player assignments does not require
regenerating the recommendation when the formation and
budget remain unchanged.

### Shared Scoring Rules

Both squads are evaluated using the existing shared scoring
implementation in `js/comparison/teamScore.js`.

Overall team quality is calculated as:

Q = 0.85A + 0.15C

where:

- A is mean position-adjusted ability.
- C is mean chemistry across the formation's evaluated links.
- Q is overall team quality.

The comparison does not introduce an alternative scoring
model or modify the existing optimization objective.

Both squads use listed market valuations as their financial
costs. Machine-learning-predicted valuations remain
informational and do not determine budget feasibility.

### Metric Differences

All comparison differences are calculated as:

Difference = Recommended XI - User XI

The comparison evaluates differences in:

- Overall team quality.
- Position-adjusted ability.
- Team chemistry.
- Total spending.
- Remaining budget.
- Budget utilization.
- Budget efficiency.

Calculations retain full numerical precision until values
are formatted for presentation.

A numerical tolerance of 1e-9 prevents negligible
floating-point differences from creating artificial winners.

Small meaningful differences are preserved rather than
incorrectly presented as exact ties.

### Weighted Quality Decomposition

The difference in overall team quality is decomposed into
its two weighted components:

Delta A = A_recommended - A_user

Delta C = C_recommended - C_user

Ability contribution = 0.85 * Delta A

Chemistry contribution = 0.15 * Delta C

Delta Q = (0.85 * Delta A) + (0.15 * Delta C)

This decomposition explains how differences in individual
ability and chemistry contribute to the final quality
difference under the shared scoring model.

A squad with lower position-adjusted ability may achieve
higher overall quality when its weighted chemistry
advantage outweighs its weighted ability disadvantage.

Conversely, a sufficiently large ability advantage may
outweigh a chemistry disadvantage.

Opposing contributions may also cancel, producing equal
overall quality despite different component scores.

### Visual Encodings

The comparison uses coordinated quantitative visualizations
and explanatory annotations.

#### Paired Rating Bars

Overall quality, position-adjusted ability and chemistry
are displayed using paired horizontal bars.

All three metrics use a common zero-based scale from
0 to 100.

The user XI is consistently represented in blue, while the
recommended XI is represented in green.

Direct numerical labels and team names supplement color,
allowing comparisons without relying solely on color.

#### Diverging Contribution Bars

Weighted ability and chemistry contributions are displayed
using horizontal diverging bars centered at zero.

Negative contributions favor the user XI.

Positive contributions favor the recommended XI.

The net quality difference is displayed alongside the
individual contributions.

All contribution bars share a symmetric quantitative
domain determined by the largest absolute contribution.

Equal absolute values therefore produce equal bar lengths,
regardless of direction.

#### Budget-Relative Spending Bars

Spending is visualized relative to the common selected
budget.

Both squads share the same financial reference scale,
allowing users to compare budget utilization directly.

The financial comparison table provides numerical values
for spending, remaining budget, utilization and efficiency.

Budget efficiency is measured as overall quality points
per 100 million euros spent.

Efficiency remains separate from overall team quality
and is not included in the optimizer's objective.

A more efficient squad is not necessarily the squad with
the highest overall quality.

### Dynamic Educational Explanations

The comparison generates five explanatory insights:

1. Overall quality.
2. Ability versus chemistry.
3. Financial trade-off.
4. Budget efficiency.
5. Chemistry data coverage.

The explanations are generated from the actual comparison
results rather than fixed example text.

They account for situations in which:

- The recommended XI achieves higher overall quality.
- The user XI achieves higher overall quality.
- Both squads achieve equal overall quality.
- Ability and chemistry favor different squads.
- Both scoring components favor the same squad.
- Opposing weighted contributions cancel.
- Higher quality is achieved with lower spending.
- Higher quality requires higher spending.
- Equal quality is achieved at different costs.
- Budget efficiency and overall quality favor different
  squads.
- Historical teammate familiarity data is incomplete.

The recommendation is not automatically treated as superior.

When the user constructs a higher-scoring squad, the
interface acknowledges that result and explains that the
optimizer is approximate.

### Chemistry Coverage

The comparison reports historical teammate familiarity
coverage for both squads.

Unknown historical familiarity contributes no familiarity
points under the existing chemistry model.

However, unknown history is distinguished from confirmed
zero shared starts.

Incomplete historical coverage may influence the comparison
and should be considered when interpreting chemistry scores.

Even complete historical coverage does not establish that
the chemistry heuristic accurately measures real-world
team compatibility.

### Interactive Integration

The comparison subscribes to the existing squad builder
and recommendation controller.

Whenever either evaluation changes, the comparison reads
the latest available results and updates its visualizations
and explanatory text.

The comparison does not:

- Modify either starting XI.
- Rerun the optimizer when only the user squad changes.
- Introduce a separate scoring implementation.
- Depend on the current scouting filters.
- Require additional datasets or external services.

The existing recommendation remains available while users
experiment with alternative player assignments under the
same formation and budget.

### Implementation Structure

The comparison is organized into separate calculation,
presentation and integration responsibilities.

`js/comparison/teamComparison.js`

- Determines whether comparisons are available.
- Calculates metric differences.
- Calculates weighted quality contributions.
- Determines the quality outcome.
- Generates educational explanations.

`js/comparison/teamComparisonPanel.js`

- Formats numerical comparison values.
- Prepares visualization data.
- Calculates quantitative bar geometry.
- Renders comparison charts and financial metrics.
- Renders explanatory insights and availability messages.

`js/main.js`

- Initializes the comparison interface.
- Connects existing squad and recommendation subscriptions.
- Refreshes the comparison when evaluations change.

`index.html`

- Defines the comparison chapter and semantic containers.

`css/squad.css`

- Defines comparison styling, visual encodings and
  responsive layouts.

This separation allows the mathematical and explanatory
functions to be tested independently of the browser
and visualization rendering.

### Example Comparison

During browser validation, two feasible starting XIs
were evaluated using a 4-3-3 formation and a budget of
200 million euros.

| Metric | User XI | Recommended XI |
|---|---:|---:|
| Overall quality | 72.20 | 80.88 |
| Position-adjusted ability | 82.27 | 82.18 |
| Team chemistry | 15.14 | 73.47 |
| Spending | EUR 194.25M | EUR 177.50M |
| Remaining budget | EUR 5.75M | EUR 22.50M |
| Budget utilization | 97.13% | 88.75% |
| Budget efficiency | 37.17 | 45.56 |

The recommended XI had slightly lower position-adjusted
ability but substantially higher chemistry.

The weighted contributions were approximately:

- Ability contribution: -0.08 points.
- Chemistry contribution: +8.75 points.
- Net quality difference: +8.67 points.

The recommended XI also spent 16.75 million euros less.

This example demonstrates that maximizing individual
ability or spending more money does not necessarily
maximize overall quality under the project's scoring model.

Displayed values are rounded independently. Consequently,
subtracting displayed scores may differ slightly from
differences calculated using full-precision values.

This is an illustrative comparison, not evidence that
the recommended XI would outperform the user XI in a
real soccer match.

### Automated Testing

Two dedicated unit test files were added:

`tests/test_team_comparison.mjs`

- 96 passing tests.
- Covers comparison eligibility, metric differences,
  weighted contributions, quality outcomes, educational
  explanations, chemistry coverage and input immutability.

`tests/test_team_comparison_panel.mjs`

- 96 passing tests.
- Covers numerical formatting, bounded bar widths,
  visualization data, symmetric contribution domains,
  diverging bar geometry, financial formatting and
  input immutability.

All 192 new comparison unit tests passed.

The combined scoring, recommendation and comparison
regression suite passed all 428 tests.

The complete repository-wide regression suite also passed:

- 1,153 JavaScript tests.
- 400 Python tests.
- 1,553 automated tests in total.
- Zero reported failures.

All 19 JavaScript source files passed syntax validation.

Python linting and formatting checks passed, with all
37 Python files already formatted.

### Browser Validation

Manual browser testing verified:

- Correct rendering for two feasible starting XIs.
- Appropriate messages for incomplete and over-budget squads.
- Automatic comparison updates after player replacement.
- Hidden comparison results after player removal.
- Restoration of comparison results after feasibility
  is restored.
- Recommendation invalidation after formation or budget
  changes.
- Deterministic recommendation regeneration.
- Independence from scouting filters.
- Correct ties when both squads contain identical players
  in identical positions.
- No duplicated charts, financial rows or explanations
  after repeated updates.

Responsive layouts were checked at:

- Desktop: 1440 x 900.
- Tablet: 768 x 1024.
- Mobile: 390 x 844.

Manual checks also confirmed readable visualizations,
accessible financial tables, visible keyboard focus,
normal keyboard navigation and understandable encodings
without relying solely on color.

No horizontal page overflow, duplicate HTML IDs or
unexpected browser console errors were reported.

These checks constitute practical functional and
accessibility validation rather than comprehensive
cross-browser or accessibility certification.

### Limitations

The explanatory comparison inherits the limitations of
the underlying data, scoring model and optimization method.

- FC26 ratings are game-derived assessments rather than
  independently validated measures of real-world ability.
- Listed market valuations are estimates rather than
  guaranteed transfer prices.
- The 85% ability and 15% chemistry weights are simplified
  modeling assumptions.
- Chemistry is a heuristic estimate of compatibility.
- Historical teammate familiarity coverage is incomplete
  for some players.
- Budget efficiency may favor inexpensive squads and
  should not be interpreted as absolute team quality.
- The optimizer is approximate and does not guarantee
  a globally optimal starting XI.
- Tactical systems, managerial decisions, injuries,
  substitutes and match-specific conditions are not
  explicitly modeled.

The weighted decomposition is an explanation of the
project's mathematical scoring model, not a causal
analysis of real-world soccer performance.

The comparison is intended to communicate constrained
optimization and squad-construction trade-offs rather
than predict match outcomes.