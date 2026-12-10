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
| A2 | Random Forest | FC26 attributes | Pending verification |
| A3 | XGBoost | FC26 attributes | Pending |
| B1 | Linear Regression | FC26 + historical performance | Pending |
| B2 | Random Forest | FC26 + historical performance | Pending |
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
| Random Forest | Pending | — | — | — | — |
| XGBoost | Pending | — | — | — | — |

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