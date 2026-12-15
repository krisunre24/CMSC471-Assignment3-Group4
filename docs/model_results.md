# Player Market Valuation — Model Results

## 1. Experimental Objective

The machine learning component estimates historical soccer player
market valuations using player attributes and, in a separate
experimental configuration, historical performance information.

These estimates support the interactive scouting visualization
by helping users investigate differences between listed market
valuations and model-estimated valuations.

The models are not intended to predict actual transfer fees,
guarantee future market valuations, or establish a player's
objective financial worth.

## 2. Experimental Configurations

Two feature configurations are evaluated to investigate whether
historical performance information improves valuation estimation
beyond FC26 player attributes alone.

| Experiment | Model | Feature Configuration | Status |
|---|---|---|---|
| A1 | Linear Regression | FC26 attributes | Completed |
| A2 | Random Forest | FC26 attributes | Completed |
| A3 | XGBoost | FC26 attributes | Completed |
| B1 | Linear Regression | FC26 + historical performance | Pending |
| B2 | Random Forest | FC26 + historical performance | Completed |
| B3 | XGBoost | FC26 + historical performance | Pending |

Configuration B requires historical performance integration
and validation before its experiments can be conducted.

## 3. Shared Evaluation Methodology

### Modeling Population

Configuration A uses 9,086 players with eligible historical
market valuations and unflagged cross-dataset identity matches.

The prediction target is the latest eligible Transfermarkt
market valuation on or before September 19, 2025, subject
to the established valuation recency requirements.

The FC26 attributes correspond to the September 19, 2025
dataset snapshot.

### Data Splitting

All Configuration A models use the same saved player-level
training, testing, and cross-validation assignments.

| Setting | Value |
|---|---:|
| Total players | 9,086 |
| Training players | 7,268 |
| Held-out testing players | 1,818 |
| Raw numerical features | 43 |
| Raw categorical features | 4 |
| Total raw features | 47 |
| Random seed | 42 |
| Training CV folds | 5 |

The held-out testing population is excluded from model fitting
and target transformation selection.

Preprocessing is fitted independently within each training
cross-validation fold to avoid incorporating information from
the corresponding validation observations.

### Evaluation Metrics

Three regression metrics are used:

- Mean Absolute Error (MAE): average absolute difference
  between predicted and listed market valuations.
- Root Mean Squared Error (RMSE): prediction error with
  greater sensitivity to large individual errors.
- Coefficient of Determination (R²): predictive performance
  relative to a constant mean-target benchmark.

MAE and RMSE are reported in euros. R² is dimensionless.

Pooled training cross-validation MAE is the primary model
selection metric. RMSE and R² provide complementary
performance information.

### Baseline

A median valuation predictor provides a simple reference
benchmark.

Within cross-validation, the baseline predicts the median
target of the corresponding training fold.

For held-out evaluation, it predicts the median valuation
of the complete training population, which is EUR 1,000,000.

### Target Transformations

Each model compares two target representations:

1. Original market valuations in euros.
2. Market valuations transformed using log1p.

Logarithmic predictions are converted back into euros using
expm1 before evaluation.

The target transformation with the lowest pooled training
cross-validation MAE is selected.

The selected approach is then fitted using the complete
training population and evaluated on the held-out test set.

Negative valuation predictions are clipped to zero.
Nonfinite predictions are rejected.

## 4. Experiment A1 — Linear Regression

### Model Configuration

Experiment A1 uses ordinary least-squares Linear Regression
with an intercept and the 47 approved Configuration A
input features.

Numerical features undergo median imputation and standardization.
Categorical features undergo missing-value handling and one-hot
encoding.

All preprocessing is fitted using the relevant training
observations only.

The implementation uses the shared evaluation infrastructure
in `scripts/ml/evaluate_models.py`.

### Cross-Validation Results

| Target Transformation | MAE (EUR) | RMSE (EUR) | R² |
|---|---:|---:|---:|
| Raw | 3,029,882.65 | 6,637,609.50 | 0.6287 |
| Log1p | 1,672,103.60 | 5,227,977.09 | 0.7696 |

The logarithmic target transformation was selected because
it achieved the lowest pooled training cross-validation MAE.

Compared with the raw target approach, the logarithmic
approach reduced cross-validation MAE by approximately
44.81%.

The logarithmic approach also achieved lower RMSE and
higher R².

### Held-Out Test Results

| Model | MAE (EUR) | RMSE (EUR) | R² |
|---|---:|---:|---:|
| Median baseline | 3,835,376.79 | 11,611,287.78 | -0.0856 |
| Linear Regression (log1p) | 1,488,100.20 | 5,407,798.38 | 0.7645 |

Linear Regression reduced held-out MAE by approximately
61.20% relative to the median baseline.

The selected model achieved a held-out R² of approximately
0.7645. This indicates substantial predictive improvement
relative to a constant mean-target benchmark, but does not
represent classification accuracy.

The similarity between pooled cross-validation R² (0.7696)
and held-out R² (0.7645) provides preliminary evidence of
consistent predictive performance across the two evaluation
procedures.

It does not establish the absence of overfitting or other
forms of modeling bias.

No negative held-out predictions required clipping.

### Performance by Market Valuation Range

The following diagnostic summarizes performance across
listed valuation ranges within the 1,818 held-out players.

Ranges are lower-inclusive and upper-exclusive, except
for the final open-ended range.

Signed error is calculated as predicted valuation minus
listed valuation.

| Listed Valuation | Players | MAE (EUR) | Mean Signed Error (EUR) |
|---|---:|---:|---:|
| Under EUR 500K | 554 | 185,450.06 | +128,588.92 |
| EUR 500K–1M | 326 | 319,584.70 | +190,239.77 |
| EUR 1M–5M | 593 | 845,936.45 | -133,450.08 |
| EUR 5M–10M | 154 | 2,401,907.11 | -1,020,326.65 |
| EUR 10M–25M | 120 | 5,282,562.37 | -3,017,572.81 |
| EUR 25M–50M | 53 | 9,390,166.05 | -7,772,673.53 |
| EUR 50M+ | 18 | 27,517,884.50 | +9,564,982.35 |

The held-out median absolute error was EUR 349,318.12.

Absolute prediction errors generally increased with
listed market valuation.

The model overestimated players valued below EUR 1 million
on average and underestimated players valued between
EUR 1 million and EUR 50 million on average.

The highest valuation group exhibited average overestimation,
although this group contained only 18 held-out players.

These observations describe the evaluated sample and should
not be interpreted as universal player valuation rules.

The diagnostic was used for interpretation rather than
additional model selection or test-set-driven tuning.

### Exported Predictions

The experiment generated predictions for all 9,086 primary
modeling players.

| Prediction Source | Players |
|---|---:|
| Training cross-validation | 7,268 |
| Held-out evaluation | 1,818 |
| Total | 9,086 |

Training observations receive predictions from their
corresponding validation folds. Held-out observations
receive predictions from the model fitted using the
complete training population.

The selected target transformation was chosen using the
same training cross-validation folds. Therefore, the
training out-of-fold predictions are not fully independent
of the transformation selection process.

### Prediction Distribution

Across all exported predictions:

| Statistic | Predicted Valuation (EUR) |
|---|---:|
| Minimum | 13,012.13 |
| First quartile | 468,828.10 |
| Median | 1,093,447.25 |
| Mean | 4,094,387.32 |
| Third quartile | 3,098,926.52 |
| Maximum | 343,734,148.83 |

No exported predictions were negative, zero, missing,
or nonfinite.

The maximum predicted valuation exceeded the maximum
observed target valuation of EUR 200 million.

This illustrates the potential for extrapolation and
extreme predictions when using logarithmic Linear Regression.

No additional upper prediction cap was introduced after
examining the evaluation results.

### Generated Outputs

The following files are generated locally:

- `data/intermediate/model_results/a1_results.json`
- `data/intermediate/model_results/a1_predictions.csv`

The prediction table contains 9,086 rows and seven columns:

- `player_id`
- `fc26_player_id`
- `market_value_in_eur`
- `predicted_market_value_eur`
- `valuation_gap_eur`
- `absolute_error_eur`
- `prediction_source`

These intermediate files are excluded from version control
and can be regenerated using the documented training command.

### Implementation Validation

Experiment A1 and the shared evaluation infrastructure
were validated through:

- Successful execution on the prepared player dataset.
- Verification of unique player identities.
- Verification of original split assignments.
- Verification of prediction and valuation-gap calculations.
- Recalculation of held-out metrics from exported predictions.
- Ruff linting and formatting checks.
- Python compilation checks.
- 39 passing focused automated tests.
- 234 passing automated tests across the repository.

### Reproduction

Run from the repository root after completing the required
data preprocessing and ML feature preparation steps:

```bash
python -m scripts.ml.linear_regression
```

Run the focused evaluation tests:

```bash
python -m pytest tests/test_evaluate_models.py -v
```

Run the complete repository test suite:

```bash
python -m pytest tests/ -q
```

## 5. Configuration A Model Comparison

This table will be updated as the remaining models
are evaluated using the shared Configuration A protocol.

| Model | Selected Target | Pooled CV MAE (EUR) | Test MAE (EUR) | Test RMSE (EUR) | Test R² |
|---|---|---:|---:|---:|---:|
| Linear Regression | Log1p | 1,672,103.60 | 1,488,100.20 | 5,407,798.38 | 0.7645 |
| Random Forest | Log1p | 1,492,079.42 | 1,355,684.51 | 3,610,000.69 | 0.8951 |
| XGBoost | Log1p | 1,411,014.30 | 1,293,704.25 | 4,037,700.50 | 0.8687 |

The final model recommendation will be based primarily on
training cross-validation MAE rather than repeated
selection using held-out test results.

## 6. Configuration B Model Comparison

Pending historical performance integration and validation.

Comparisons between Configurations A and B should use
equivalent player populations and split assignments.

If historical performance coverage requires a reduced
population, Configuration A should also be evaluated on
that common population before attributing performance
differences to additional features.

## 7. Limitations and Visualization Implications

The current experiments estimate historical listed market
valuations rather than forecasting future transfer fees.

FC26 attributes are game-derived representations of player
ability and should not be treated as objective measurements
of real-world performance.

Transfermarkt valuations are estimates and do not necessarily
represent actual negotiated transfer prices.

Cross-dataset identity matching, valuation eligibility,
and historical coverage restrictions may introduce
population selection bias.

Individual predictions may contain substantial errors,
particularly for some high-value players. Relative errors
can also be substantial for inexpensive players.

Logarithmic target transformation does not automatically
eliminate retransformation bias.

A positive valuation gap indicates that the model's estimate
exceeds the listed valuation. It does not establish that
a player is genuinely undervalued.

The interactive scouting interface should clearly distinguish:

- Listed market valuation.
- Model-estimated market valuation.
- Estimated valuation gap.
- Historical transfer fee, when available.

The squad construction system uses listed market valuations
as simulated purchasing costs, rather than model predictions.

The final model selection and visualization integration
remain pending completion of the remaining experiments.


---

## Experiment A3: XGBoost — Configuration A

### Objective

Experiment A3 evaluates whether gradient-boosted decision
trees can improve player market valuation estimation relative
to the Linear Regression model evaluated in Experiment A1.

XGBoost can represent nonlinear relationships and interactions
between player attributes, including age, overall ability,
potential, technical skills, and league context.

### Experimental Configuration

A3 uses the same prepared Configuration A dataset, player
identities, target valuations, input features, training
assignments, testing assignments, and cross-validation folds
as A1.

| Experimental setting | Value |
|---|---|
| Model | XGBoost Regressor |
| Configuration | A: FC26 attributes only |
| Total players | 9,086 |
| Training players | 7,268 |
| Held-out players | 1,818 |
| Numerical features | 43 |
| Categorical features | 4 |
| Total raw features | 47 |
| Cross-validation folds | 5 |
| Random seed | 42 |
| Numerical standardization | No |
| Target transformations | Raw and log1p |
| Selection metric | Pooled training CV MAE |
| Baseline | Training median valuation |

All preprocessing is fitted within the relevant training
partition. Held-out players are excluded from model fitting
and target transformation selection.

### Model Hyperparameters

| Hyperparameter | Value |
|---|---|
| n_estimators | 300 |
| max_depth | 4 |
| learning_rate | 0.05 |
| subsample | 0.8 |
| colsample_bytree | 0.8 |
| min_child_weight | 5 |
| reg_alpha | 0.0 |
| reg_lambda | 1.0 |
| objective | reg:squarederror |
| tree_method | hist |
| random_state | 42 |
| n_jobs | 4 |
| verbosity | 0 |

These fixed hyperparameters were selected before training
as a moderately conservative initial configuration.

An extensive hyperparameter search was intentionally not
performed because the primary project objective is an
interactive educational visualization rather than maximizing
predictive performance alone.

### Target Transformation Comparison

Both target transformations were evaluated using the same
five predetermined training cross-validation folds.

All reported MAE and RMSE values are expressed in euros.
R² is dimensionless.

| Target transformation | Pooled CV MAE | Pooled CV RMSE | Pooled CV R² |
|---|---:|---:|---:|
| Raw | €1,493,199.69 | €3,656,114.29 | 0.8873 |
| Log1p | €1,411,014.30 | €3,842,994.04 | 0.8755 |

The logarithmic target transformation was selected because
it achieved the lowest pooled training CV MAE, consistent
with the predetermined model selection methodology.

Compared with the raw target, log1p reduced MAE by
approximately 5.50%, but increased RMSE by approximately
5.11%. The raw transformation also achieved a higher R².

This demonstrates that the preferred target transformation
depends on the evaluation objective. Log1p was not superior
under every evaluation metric.

### Held-Out Evaluation

The selected XGBoost configuration was fitted on all 7,268
training players and evaluated on the 1,818 held-out players.

| Metric | Median baseline | XGBoost A3 |
|---|---:|---:|
| MAE | €3,835,376.79 | €1,293,704.25 |
| RMSE | €11,611,287.78 | €4,037,700.50 |
| R² | -0.0856 | 0.8687 |

Additional results:

- MAE improvement over median baseline: 66.27%.
- Median absolute error: €307,455.41.
- Negative held-out predictions clipped: 0.
- Total exported predictions: 9,086.

The selected model achieved reasonably consistent
cross-validation and held-out performance.

Pooled cross-validation R² was 0.8755, compared with
held-out R² of 0.8687. These aggregate results do not
indicate an obvious severe generalization gap, but they
do not establish the absence of overfitting or selection
bias.

### Comparison with Linear Regression A1

A1 and A3 were evaluated using identical player populations,
target valuations, raw feature columns, split assignments,
and baseline metrics.

Numerical standardization was applied to Linear Regression
but was not required for the tree-based XGBoost model.

| Metric | Linear Regression A1 | XGBoost A3 |
|---|---:|---:|
| Selected transformation | Log1p | Log1p |
| Pooled CV MAE | €1,672,103.60 | €1,411,014.30 |
| Pooled CV RMSE | €5,227,977.09 | €3,842,994.04 |
| Pooled CV R² | 0.7696 | 0.8755 |
| Held-out MAE | €1,488,100.20 | €1,293,704.25 |
| Held-out RMSE | €5,407,798.38 | €4,037,700.50 |
| Held-out R² | 0.7645 | 0.8687 |
| Median absolute error | €349,318.12 | €307,455.41 |
| MAE improvement over baseline | 61.20% | 66.27% |

Relative to Linear Regression, XGBoost achieved:

- Approximately 15.61% lower pooled CV MAE.
- Approximately 26.49% lower pooled CV RMSE.
- Approximately 13.06% lower held-out MAE.
- Approximately 25.34% lower held-out RMSE.
- Approximately 11.98% lower median absolute error.
- An increase of approximately 0.1042 in held-out R².

XGBoost is the strongest model among A1 and A3 under the
predetermined primary selection metric. Final model
selection remains pending the remaining experiments.

### Individual Player Comparison

The held-out predictions from A1 and A3 were joined using
both Transfermarkt and FC26 player identifiers.

| Comparison outcome | Players | Percentage |
|---|---:|---:|
| XGBoost smaller absolute error | 1,039 | 57.15% |
| Linear Regression smaller absolute error | 779 | 42.85% |
| Identical absolute errors | 0 | 0.00% |
| Total | 1,818 | 100.00% |

Although XGBoost improves aggregate performance, Linear
Regression remains more accurate for a substantial portion
of individual players.

Aggregate model superiority does not imply superior
predictions for every player.

### Performance by Market Valuation Range

Held-out players were grouped using their listed market
valuations to examine differences in prediction reliability.

| Valuation range | Players | A1 MAE | A3 MAE | A3 mean signed error |
|---|---:|---:|---:|---:|
| Under €500K | 554 | €185,450.06 | €139,984.23 | +€100,155.00 |
| €500K–1M | 326 | €319,584.70 | €266,046.38 | +€109,466.51 |
| €1M–5M | 593 | €845,936.45 | €875,858.69 | -€173,012.81 |
| €5M–10M | 154 | €2,401,907.11 | €2,245,648.42 | -€521,116.19 |
| €10M–25M | 120 | €5,282,562.37 | €4,175,015.25 | -€1,718,245.74 |
| €25M–50M | 53 | €9,390,166.05 | €7,712,471.25 | -€4,661,011.33 |
| €50M+ | 18 | €27,517,884.50 | €22,927,504.00 | -€20,489,101.33 |

Signed error is calculated as predicted market valuation
minus listed market valuation.

Positive values indicate average overestimation, while
negative values indicate average underestimation.

XGBoost achieved lower MAE in six of the seven valuation
ranges. Linear Regression performed slightly better in
the €1M–5M range.

XGBoost tended to overestimate lower-valued players and
underestimate higher-valued players.

The highest valuation range contains only 18 held-out
players, limiting the strength of conclusions about that
subgroup.

These diagnostics describe observed held-out performance
and were not used to modify model hyperparameters or
target transformation selection.

### Prediction Exports

Generated files:

- data/intermediate/model_results/a3_results.json
- data/intermediate/model_results/a3_predictions.csv

The prediction table contains 9,086 rows and seven columns:

- player_id
- fc26_player_id
- market_value_in_eur
- predicted_market_value_eur
- valuation_gap_eur
- absolute_error_eur
- prediction_source

Prediction source distribution:

| Prediction source | Players |
|---|---:|
| Training cross-validation | 7,268 |
| Held-out testing | 1,818 |
| Total | 9,086 |

Training-player predictions are generated out of fold,
while held-out predictions are generated using the model
fitted on the full training partition.

The training cross-validation predictions are not fully
independent of target transformation selection because
the same folds are used to select the transformation.

### Exported Prediction Distribution

| Statistic | Predicted valuation |
|---|---:|
| Count | 9,086 |
| Mean | €4,060,766.12 |
| Standard deviation | €9,256,398.52 |
| Minimum | €49,961.83 |
| First quartile | €425,047.40 |
| Median | €979,579.28 |
| Third quartile | €3,168,212.75 |
| Maximum | €120,705,680.00 |
| Zero-valued predictions | 0 |

All exported predictions were finite and nonnegative.

### Shared Evaluation Infrastructure

A3 reuses the shared regression evaluation infrastructure
implemented during A1.

A model parameter serialization helper was introduced
to support XGBoost's default NaN missing-value parameter.

Special floating-point parameter values are represented
using descriptive strings in exported metadata without
modifying the original estimator.

Strict JSON validation remains enabled for evaluation
results, preventing invalid nonfinite metrics from being
silently exported.

### Validation and Automated Testing

Output validation confirmed:

- Exactly 9,086 unique player predictions.
- Correct player identity alignment.
- Correct training and held-out prediction assignments.
- Consistent original target valuations.
- Finite and nonnegative predicted valuations.
- Correct valuation gap and absolute error calculations.
- Identical A1 and A3 player populations and feature columns.
- Identical A1 and A3 median baseline metrics.
- Successful strict JSON serialization.
- Independently recalculated held-out evaluation metrics.

Ten additional automated tests were introduced to verify
XGBoost configuration, model parameter serialization,
target transformation compatibility, shared evaluator
integration, and strict JSON export behavior.

All ten focused tests passed.

The complete repository test suite passed with 244 tests.

### Implications for the Interactive Visualization

The model provides a data-driven reference estimate that
can support player exploration and scouting comparisons.

Predicted market valuation should not be interpreted as
objective player worth or a guaranteed achievable transfer
fee.

A positive valuation gap identifies a difference between
the model estimate and the listed market valuation, not
conclusive evidence that a player is undervalued.

The observed systematic valuation biases should be
communicated when interpreting scouting opportunities.

Listed Transfermarkt valuations remain the simulated
acquisition costs used for squad budget constraints.

### Limitations and Remaining Experiments

The experiment estimates historical market valuations
using a common FC26 attribute snapshot. It does not
establish prospective forecasting performance.

The evaluation uses a selected population of matched
players with eligible historical valuations and excludes
identities requiring review. Results may not generalize
to all professional soccer players.

The fixed hyperparameter configuration has not been
established as optimal.

Random Forest A2 and the combined-feature Configuration B
experiments remain necessary before final model selection.

Final model selection should primarily use pooled training
cross-validation MAE rather than repeatedly selecting
models based on held-out results.

### Reproduction

From the repository root, with the prepared Configuration A
features and split assignments available:

```bash
python -m scripts.ml.xgboost_model
```

Run focused automated tests:

```bash
python -m pytest tests/test_xgboost_model.py -v
```

Run the complete repository test suite:

```bash
python -m pytest tests/ -q
```

---

## Experiment A2: Random Forest, Configuration A

A2 uses the same players, 47 features, train/test split, CV folds, target
options and selection metric as A1 and A3.

### Hyperparameter Search

A grid search of 72 combinations was scored by pooled training CV MAE. The
held-out players were not used.

| Hyperparameter | Values tried | Selected |
|---|---|---|
| n_estimators | 200, 300, 400 | 300 |
| max_depth | 10, 20, None | 20 |
| min_samples_leaf | 1, 5 | 1 |
| max_features | sqrt, 0.33, 0.5, 1.0 | 0.5 |

A1 and A3 used fixed settings without a search, so Random Forest had more
opportunity to fit this dataset.

### Results

| Target | Pooled CV MAE (EUR) | Pooled CV RMSE (EUR) | Pooled CV R² |
|---|---:|---:|---:|
| Raw | 1,544,135.19 | 3,837,256.12 | 0.8759 |
| Log1p (selected) | 1,492,079.42 | 3,938,383.68 | 0.8693 |

| Held-out metric | Median baseline | Random Forest A2 |
|---|---:|---:|
| MAE (EUR) | 3,835,376.79 | 1,355,684.51 |
| RMSE (EUR) | 11,611,287.78 | 3,610,000.69 |
| R² | -0.0856 | 0.8951 |

The median absolute error was EUR 323,278. MAE improved 64.65% over the
baseline.

### Comparison

- XGBoost has the lower CV MAE, the primary selection metric (Random Forest
  is about 5.7% higher), and the lower held-out MAE (about 4.8% higher for
  Random Forest). **XGBoost remains the selected model.**
- Random Forest has the lower held-out RMSE (about 10.6% lower) and higher
  R², which suggests fewer very large misses.
- A local rerun of A3 differed from the documented values by up to about
  1.5%, so small gaps between models should not be over-interpreted. Against
  that local run, XGBoost was closer for 961 held-out players and Random
  Forest for 857.

### Errors by Listed Valuation

| Listed valuation | Players | MAE (EUR) | Mean signed error (EUR) |
|---|---:|---:|---:|
| Under 500K | 554 | 155,991 | +120,969 |
| 500K-1M | 326 | 289,012 | +133,549 |
| 1M-5M | 593 | 875,607 | -202,917 |
| 5M-10M | 154 | 2,305,967 | -711,211 |
| 10M-25M | 120 | 4,528,314 | -2,592,261 |
| 25M-50M | 53 | 8,773,264 | -7,048,299 |
| 50M+ | 18 | 22,292,380 | -15,990,800 |

Signed error is predicted minus listed. The model overestimates cheap players
and increasingly underestimates expensive ones. The top band has only 18
players.

### Errors by Primary Position

| Position | Players | MAE (EUR) | Mean signed error (EUR) |
|---|---:|---:|---:|
| GK | 198 | 551,930 | -233,330 |
| CB | 319 | 1,174,584 | -388,183 |
| LB | 123 | 1,259,185 | -629,007 |
| RB | 139 | 1,147,430 | -215,269 |
| CDM | 159 | 1,422,625 | -512,377 |
| CM | 200 | 1,662,279 | -566,357 |
| CAM | 111 | 2,960,681 | -2,132,975 |
| LM | 117 | 1,336,836 | -735,792 |
| RM | 119 | 1,230,134 | -382,569 |
| LW | 53 | 1,943,392 | -1,597,326 |
| RW | 39 | 1,246,270 | -772,981 |
| ST | 241 | 1,346,883 | -566,515 |

Errors are smallest for goalkeepers and largest for attacking midfielders.
These differences partly reflect how valuable players in each group are, so
they are not evidence of the model being worse at a position by itself.

### Reproduction

```bash
python -m scripts.ml.random_forest --tune
python -m scripts.ml.random_forest
python -m scripts.ml.error_analysis a2
python -m pytest tests/test_random_forest.py -q
```

---

## Experiment B2: Random Forest with Historical Performance

B2 tests whether appearance statistics from the 12 months before the snapshot
improve on FC26 attributes. It adds eight features to the 47 from A2:
appearances, minutes, goals, assists, yellow cards, red cards, goals per 90
and assists per 90.

Only players with appearance records are used: 5,475 players (4,402 training,
1,073 held out), keeping their original split and CV folds. FC26 features
alone are rerun on this population, so these figures should not be compared
with A2 results on all 9,086 players.

Both feature sets received the same grid search of 18 combinations
(n_estimators 300; max_depth 10, 20, None; min_samples_leaf 1, 5;
max_features 0.33, 0.5, 1.0), scored by training CV MAE.

| Features | Selected settings | CV MAE (EUR) | Test MAE (EUR) | Test RMSE (EUR) | Test R² |
|---|---|---:|---:|---:|---:|
| FC26 only | depth None, features 0.5, leaf 1 | 2,141,851 | 2,011,999 | 4,418,930 | 0.9004 |
| FC26 + performance | depth 20, features 0.5, leaf 1 | 2,146,769 | 2,021,448 | 4,623,104 | 0.8910 |

Both used the log1p target.

**Performance features did not improve the model.** Cross-validation MAE was
about 0.2% higher with them. With the earlier fixed A2 settings the result was
also about 0.2% higher.

A possible explanation, not tested here, is that FC26 ratings already reflect
recent performance.

### Limitations

- Only eight simple features, one model type and a 12-month window were tried.
- The result applies to players with records, who come mostly from better
  covered leagues.
- Held-out results for the fixed settings had been viewed before tuning, so
  cross-validation is the primary comparison.
- B1 and B3 were not run.

### Reproduction

```bash
python -m scripts.preprocessing.prepare_performance
python -m scripts.ml.random_forest_b
python -m scripts.ml.random_forest_b --tune
```
