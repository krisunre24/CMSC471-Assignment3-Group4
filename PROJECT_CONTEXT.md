# CMSC471 Assignment 3 — Group 4 Project Context

**Team:** Kiran Manoj and Trenton  
**Course:** CMSC471 Introduction to Information Visualization, UMD, Fall 2026  
**Instructor:** Leo Zhicheng Liu  
**Repository:** https://github.com/krisunre24/CMSC471-Assignment3-Group4  
**Status:** December 9, 2026 — foundation merged; implementation pending.

## 1. Project purpose

Working title: **Building the Best XI: The Trade-offs Behind Soccer Squad Construction**.

Build an interactive educational visualization explaining constrained optimization and resource allocation through soccer squad construction. The central question is how a club can construct a strong starting XI under a limited transfer budget while balancing player ability, positional suitability, formation, market valuation and teammate compatibility.

This is not a FIFA game or match simulator. The squad builder is an interactive teaching mechanism. Users should understand why individually attractive purchases do not necessarily produce the strongest collective team, why position and formation matter, and how coordinated decisions can improve budget efficiency.

Target audience: soccer fans, students and nonexperts. Explain unfamiliar terms and provide a guided narrative rather than an unexplained dashboard.

## 2. Assignment alignment

The assignment calls for interactive diagrams linked to explanatory text and annotations, real data, original group implementation and a highly visual, engaging experience. Use HTML/CSS/JavaScript and D3.js, with a static GitHub Pages deployment. Python runs offline for preprocessing and ML; no server is required.

Rubric discussed in planning (180 points):

| Criterion | Points |
|---|---:|
| Problem and scope | 30 |
| Dataset | 20 |
| Visual encodings and layout | 45 |
| Interaction | 35 |
| Polish and engagement | 25 |
| Code quality | 25 |

Creativity bonus: up to 18 points. Visual encoding, interaction and polish account for 105/180 points. ML supports the explanation; it must not displace visualization work.

Submission plan: one PDF with title, team members/group, concrete visualization problem and importance, dataset sources/transformations/size/schema/sample records, live demo and repository URLs. Repository should contain title, description, team members, source code, setup instructions and acknowledgments. Credit datasets and inspiration on the website. Verify exact requirements against the original assignment before submission; this file summarizes prior planning, not an official rubric copy.

## 3. Scope

Required planned features:

1. Guided educational narrative and annotations.
2. Interactive market value versus overall rating scatterplot.
3. Budget selection.
4. Formation selection.
5. Interactive starting XI on a soccer pitch.
6. Position-specific player ratings.
7. Player filtering and sorting.
8. Computer-recommended XI under the same constraints.
9. Explanatory user-versus-computer team comparison.
10. Budget efficiency comparison.
11. Player attribute radar chart.
12. ML market-value estimation and value-gap visualization.
13. Advanced chemistry incorporating historical teammate familiarity where available.

Out of scope for this deadline: match simulation, manager modeling, substitutes, leaderboard, bot difficulty levels, multiplayer, offline 1v1 and win/loss tracking. Do not add features until the core explainer works.

Suggested narrative: introduce the budget problem; explore price versus ability; investigate model-estimated value; explain position, formation and chemistry; build a squad; compare with a recommended XI; explain the trade-offs. Use linked selections and dynamically updated explanations throughout.

## 4. Data sources and local setup

- FC26: https://www.kaggle.com/datasets/rovnez/fc-26-fifa-26-player-data
- Transfermarkt: https://www.kaggle.com/datasets/davidcariboo/player-scores

Kiran's local copies contain one FC26 CSV and twelve Transfermarkt CSVs. Nine files are selected for development:

| File | Role | Proposed owner |
|---|---|---|
| FC26_20250921.csv | Ratings, attributes, positions, player metadata | Kiran |
| players.csv | Transfermarkt identity and matching | Kiran |
| player_valuations.csv | Historical market-value targets | Kiran |
| transfers.csv | Supporting transfer context | Kiran |
| appearances.csv | Historical performance features | Trenton |
| game_lineups.csv | Historical teammate familiarity | Trenton |
| competitions.csv | Competition context | Trenton |
| games.csv | Historical formation context | Trenton |
| clubs.csv | Supporting club metadata | Trenton |

The five core Transfermarkt files are players, player_valuations, appearances, game_lineups and competitions. Games, transfers and clubs are supporting files and should not block core implementation. Excluded: club_games.csv, countries.csv, game_events.csv, national_teams.csv.

Earlier inspection of Kiran's copies found FC26: 18,405 rows, 110 columns; Transfermarkt players: 50,149 rows, 26 columns; valuations: 656,301 rows, 6 columns. FC26's actual update date is 2025-09-19 despite the filename. Recheck counts and dates on both computers; Kaggle versions can change.

Raw and intermediate files are intentionally ignored by Git. GitHub only contains processed JSON placeholders. Trenton must download the same dataset versions and extract locally. Do not upload raw files or remove ignore rules. Dataset redistribution permissions remain unverified, including for derived public JSON; check before publishing data.

```text
data/
  raw/
    fc26/FC26_20250921.csv
    transfermarkt/  (12 original CSVs)
  intermediate/     (local generated files)
  processed/
    players.json
    chemistry.json
    formations.json
    transfer_history.json
```

Windows PowerShell setup (if not already cloned):

```powershell
git clone https://github.com/krisunre24/CMSC471-Assignment3-Group4.git
cd CMSC471-Assignment3-Group4
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
New-Item -ItemType Directory -Force data/raw/fc26, data/raw/transfermarkt, data/intermediate
```

Download the archives, extract into the corresponding folders (not nested archive directories), and verify `tree data /F`. If already cloned, use `git switch main` and `git pull origin main` with a clean working tree. On macOS/Linux use `python3.11 -m venv .venv` and `source .venv/bin/activate`. Select the project interpreter in VS Code. Pinned requirements and a lock snapshot are committed; cross-platform compatibility has not been tested.

## 5. Data processing and shared contract

Proposed conventions to agree before coding:

- Canonical player ID: Transfermarkt player ID; retain FC26 ID separately. Never directly join the two datasets on their numeric player IDs.
- Normalize names (case, accents, punctuation, whitespace), match name plus date of birth, then controlled fuzzy matching among DOB candidates. Verify ambiguous matches with other attributes; reject unresolved matches. Report coverage and match-quality audit.
- Snapshot cutoff: September 19, 2025. Use latest known valuation on or before that date. Historical performance/lineups: proposed preceding 12 months, ending at cutoff. Avoid future leakage and undated current metadata masquerading as historical data.
- Monetary values stored in full EUR; display as €K/€M. Missing values are JSON null, not zero. Use stable IDs consistently across outputs.
- FC26 positional ratings contain strings such as `89+3`; verify suffix semantics before choosing a conversion. Base rating is a conservative provisional option. Goalkeeper attributes require separate handling.
- Aggregate appearances, minutes, goals, assists, per-90 measures and cards as appropriate. Handle minimum minutes and missing coverage explicitly. No appearance records does not necessarily mean no performance.
- Group historical starting lineups by game and club to calculate pair co-starts and normalized familiarity. Keep missing historical coverage distinguishable from observed lack of shared starts.

Proposed player JSON fields (not finalized): `player_id`, `fc26_id`, `name`, `age`, `club`, `league`, `nationality`, `positions`, `overall`, `position_ratings`, `attributes`, `market_value_eur`, `predicted_value_eur`, `value_gap_eur`, `performance`, `valuation_date`. Agree exact names/types in docs/data_dictionary.md. Chemistry should use sparse pair records keyed by canonical IDs, not a dense all-player matrix. Formations should define unique slots, role codes, pitch coordinates and adjacent links. Transfer history should use dated records keyed by player ID. Avoid committing incompatible schema changes without coordinating.

## 6. ML methodology

Goal: estimate Transfermarkt market valuation from player characteristics, not predict actual transfer fees or future market prices.

Compare six experiments on the same matched cohort and reproducible splits:

| Features | Linear Regression | Random Forest | XGBoost |
|---|---|---|---|
| FC26 attributes only | Kiran | Trenton | Kiran |
| FC26 + historical performance | Kiran | Trenton | Kiran |

Use seed 42, common train/test split, MAE, RMSE and R²; fit preprocessing only on training data. Consider log target transformation, evaluate on original EUR scale. Handle missing data consistently and report coverage. Use out-of-fold predictions for displayed player-level gaps where feasible, not in-sample fitted values. Exclude FC26 value_eur, release_clause_eur, initially wage_eur, Transfermarkt highest_market_value_in_eur and direct valuation/fee proxies from model inputs. Check all features for leakage. Document errors by position and price band. Choose model based on measured performance, not assumed superiority.

Value gap = predicted valuation minus listed valuation. Positive means potentially undervalued relative to this model, not proof of a bargain. Use listed market valuation as simulated acquisition cost; actual transfer fees and estimated valuations are distinct. Export predictions offline to JSON. No live Python backend.

## 7. Squad scoring and optimization

Proposed formations: 4-3-3, 4-4-2, 4-2-3-1, 3-5-2, 3-4-3, 4-1-4-1. Users select formation and budget. Exactly 11 distinct players, one per slot, total listed value within budget. Computer uses same pool, budget, formation and scoring rules by default.

Provisional team score: 80% position-adjusted ability, 15% chemistry, 5% formation suitability, each on 0–100 scale. If formation suitability cannot be independently defined without double-counting positional fit, omit it and use 85% ability + 15% chemistry. No intrinsic bonus for a particular formation. Budget efficiency is displayed separately; spending less does not automatically make a squad stronger.

Provisional chemistry: 50% historical teammate familiarity, 25% shared club, 15% shared league, 10% shared nationality. This is a starting proposal, not a validated measure; check double counting, missing data, normalization and adjacency. Use tactically adjacent links on pitch, with clear legend and explanations. Never imply nationality predicts real interpersonal compatibility. Explain the metric as a simplified familiarity heuristic.

Optimizer must respect all constraints and avoid duplicates. Use a feasible heuristic or constrained solver approach appropriate for browser performance. If not proven globally optimal, call it a recommended XI, not the best possible XI. Show actual differences in cost, position fit, chemistry and quality. Handle infeasible budgets explicitly. Do not promise the computer always wins.

## 8. Proposed fair work split

Both partners want Python/ML and frontend work. This division is a proposal pending mutual agreement; rebalance based on actual difficulty.

| Area | Kiran | Trenton |
|---|---|---|
| Python data | Matching, FC26, valuations, transfers | Performance, lineups, chemistry, formations, club/competition context |
| ML | Linear Regression, XGBoost, common evaluation pipeline | Random Forest, error analysis |
| Frontend | Scatterplot, filters, profiles, radar, valuation visualizations | Pitch, formation/budget controls, squad state, chemistry links |
| Optimization | Budget-constrained recommendation logic, efficiency comparison | Formation/chemistry integration, dynamic team scoring and comparison interaction |

Shared: schema, scoring conventions, feature sets/splits, model selection/export, narrative, integration, review, tests, design consistency, deployment and submission. Agree ownership of shared files (main.js, state.js, index.html, main.css) before simultaneous edits. Trenton can process Transfermarkt IDs independently while Kiran works on matching. Use real sample data for frontend development; do not invent final dataset records.

## 9. Repository structure

```text
index.html
README.md
requirements.txt
requirements-lock.txt
css/ (main.css, scouting.css, squad.css)
js/
  main.js, state.js
  scouting/ (scatterplot.js, playerFilters.js, playerProfile.js, radarChart.js)
  squad/ (budget.js, chemistry.js, formations.js, pitch.js, teamBuilder.js)
  comparison/ (optimizer.js, teamComparison.js, teamScore.js)
scripts/
  preprocessing/ (match_players.py, merge_features.py, prepare_valuations.py,
    prepare_performance.py, prepare_chemistry.py, prepare_formations.py, prepare_transfers.py)
  ml/ (prepare_features.py, linear_regression.py, random_forest.py,
    xgboost_model.py, evaluate_models.py, export_predictions.py)
data/processed/ (four JSON files)
docs/ (data_dictionary.md, methodology.md, model_results.md)
tests/
```

Use course-aligned D3 techniques: SVG, scales, axes, data joins, transitions, tooltips, highlights, event listeners and straightforward function-based modules. Keep responsive layout, consistent colors, readable legends, accessible controls and explanatory annotations. Use relative paths for GitHub Pages. Test through a local HTTP server (`python -m http.server 8000`), not file://.

## 10. Git workflow and implementation order

Start from synchronized main. Create focused branches, e.g. `feature/player-data-matching`, `feature/performance-processing`, `feature/market-value-models`, `feature/random-forest-model`, `feature/player-scouting`, `feature/squad-builder`. Commit meaningful changes and open PRs. Coordinate overlapping edits and review before merging. Never commit .venv, raw data, intermediate data or model binaries.

Priority order (parallelize wherever possible): agree schema and scope; implement data matching and historical aggregates; build frontend prototypes; train/evaluate models; export compact data; integrate squad state and chemistry; implement recommendation and comparison; polish educational narrative; test and deploy; finish submission PDF. Do not wait for all ML work before building visualizations.

## 11. Verified status and outstanding risks

Kiran's local environment: Python 3.11.4, pinned nine direct dependencies, pip check and imports passed. Linear Regression, Random Forest and XGBoost trained successfully on a small unrelated smoke-test dataset; those metrics are not soccer results. All 13 raw CSVs verified locally. Git ignore checks passed. Foundation changes (42 files, mostly placeholders) are on main, synchronized at commit 33c1da4 in Kiran's last reported terminal output. Working tree was clean.

Not yet implemented or verified: player matching, merged coverage, actual soccer ML results, chemistry, scoring, optimizer, interactive website, tests, deployment, dataset redistribution permissions and Trenton's environment. Most code and documentation files are empty. No claim of completed project functionality or instructor approval is justified. The exact assignment deadline and Trenton's final agreement are not established in this context.

## 12. Instructions for coding assistants

Treat this as project context, not proof of implemented functionality. Inspect actual repository files before modifying them. Preserve the educational visualization focus, avoid scope creep, use real data, distinguish proposals from decisions, avoid leakage, report limitations and coordinate shared interfaces. Do not overwrite partner work or commit/push without the user's direction. Prefer small testable changes and clear explanations. Update this context and the data dictionary as the team agrees on decisions.
