# Building the Best XI 
Interactive soccer team builder using EA FC 26 player attributes, Transfermarkt market values, machine learning, and squad optimization.

**CMSC471 Assignment 3 - Group 4**
- Kiran Manoj
- Trenton Regis

## Table of contents

- [Running the project](#running-the-project)
  - [What you need](#what-you-need)
  - [1. Get the code](#1-get-the-code)
  - [2. Run the website](#2-run-the-website)
  - [3. Set up Python (data pipeline, models and Python tests)](#3-set-up-python-data-pipeline-models-and-python-tests)
    - [macOS](#macos)
    - [Linux](#linux)
    - [Windows (PowerShell)](#windows-powershell)
  - [4. Run the tests](#4-run-the-tests)
  - [5. Rebuild the data (optional)](#5-rebuild-the-data-optional)
- [Visualization Problem](#visualization-problem)
- [Dataset Description](#dataset-description)
  - [Data Sources](#data-sources)
  - [Data Transformations](#data-transformations)
  - [Dataset Size and Schema](#dataset-size-and-schema)

## Running the project

### What you need

| Tool | Version | Needed for |
|---|---|---|
| A modern web browser | Current Chrome, Edge, Firefox or Safari | Viewing the website |
| Python | 3.11 or newer | Serving the website; the data pipeline and machine learning |
| Node.js | 22 or newer | Running the JavaScript tests only |
| Git | Any | Cloning the repository |

The website loads D3 from a CDN, so it needs an internet connection. There is nothing to install for the website itself, and the processed data it reads is already in the repository.

### 1. Get the code

```bash
git clone https://github.com/krisunre24/CMSC471-Assignment3-Group4.git
cd CMSC471-Assignment3-Group4
```

### 2. Run the website

Serve the folder from the project root, then open <http://localhost:8000>. The page must be served over HTTP: opening `index.html` directly from the file system will not work, because the browser blocks loading the data files.

| | Command |
|---|---|
| **macOS / Linux** | `python3 -m http.server 8000` |
| **Windows** | `python -m http.server 8000` (or `py -m http.server 8000`) |

Press Ctrl+C in the terminal to stop the server.

### 3. Set up Python (data pipeline, models and Python tests)

Skip this section if you only want to run the website.

#### macOS

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

If importing XGBoost fails with an error mentioning `libomp`, run `brew install libomp`.

#### Linux

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

On Debian or Ubuntu you may first need `sudo apt install python3-venv`.

#### Windows (PowerShell)

```powershell
py -m venv venv
venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell refuses to run the activation script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use Command Prompt and activate with `venv\Scripts\activate.bat` instead.

`requirements.txt` lists the direct dependencies at pinned versions. `requirements-lock.txt` pins every package, including indirect ones, if you need an exact reproduction.

### 4. Run the tests

From the project root, on any operating system:

```bash
node --test "tests/*.mjs"      # JavaScript tests (Node.js 22 or newer)
python -m pytest -q            # Python tests (virtual environment active)
ruff check scripts tests       # Python lint
```

Keep the quotes around `"tests/*.mjs"` so that Node, not your shell, expands the pattern. That is what makes the command work on Windows.

### 5. Rebuild the data (optional)

The repository already contains the processed data in `data/processed/` and the intermediate files in `data/intermediate/`. You only need this section to regenerate them.

The original Kaggle files are not stored here (they total 883 MB, and several exceed GitHub's 100 MB file limit). Download them from the sources listed below and place them like this:

```text
data/raw/fc26/FC26_20250921.csv
data/raw/transfermarkt/players.csv
data/raw/transfermarkt/player_valuations.csv
data/raw/transfermarkt/transfers.csv
data/raw/transfermarkt/appearances.csv
data/raw/transfermarkt/game_lineups.csv
```

The other files in the Transfermarkt download are not used. With the virtual environment active, run these from the project root, in this order. The commands are the same on every operating system:

```bash
python -m scripts.preprocessing.match_players
python -m scripts.preprocessing.prepare_valuations
python -m scripts.preprocessing.prepare_transfers
python -m scripts.preprocessing.prepare_performance
python -m scripts.preprocessing.merge_features
python -m scripts.ml.prepare_features
python -m scripts.ml.xgboost_model
python -m scripts.preprocessing.export_frontend_data
python -m scripts.preprocessing.prepare_chemistry
python -m scripts.preprocessing.prepare_formations
```

The whole sequence takes under a minute on a laptop. Most scripts print a validation message when they finish. Run them as modules with `python -m`, as shown, and not as `python scripts/...`, or the imports between scripts fail. The steps are described in `docs/methodology.md`.

## Visualization Problem

When building a soccer team, clubs have to make difficult decisions about which players to sign and how to spend their money. Signing the highest-rated players might seem like the obvious choice, but clubs also need to stay within their budget, find players who fit their formation, and consider how well those players work together. This raises an interesting question: how can clubs build the strongest possible team with the resources they have?

The goal of our visualization is to help users understand the reasoning behind these decisions by putting them in the position of building their own team. Users can explore player ratings and market values, compare players, choose a formation, and build a starting XI within a budget. They can then compare their team with a computer-recommended team to see how their decisions affect individual ability, chemistry, spending, and overall team quality. Through this experience, we want users to understand why spending more money or signing better individual players does not always lead to a stronger team.

## Dataset Description

### Data Sources

Our project combines two publicly available datasets obtained from Kaggle:

- **FC26 FIFA 26 Player Data:** Contains player attributes such as overall rating, potential, age, nationality, club, preferred positions, position-specific ratings, and technical and physical abilities. Source: <https://www.kaggle.com/datasets/rovnez/fc-26-fifa-26-player-data>
- **Transfermarkt Player Scores:** Contains historical player market valuations, transfer records, match appearances, lineups, club information, and competition data. Source: <https://www.kaggle.com/datasets/davidcariboo/player-scores>

The FC26 dataset provides detailed player ability and positional information, while the Transfermarkt dataset provides financial and historical information. Combining these sources allows us to examine squad construction from both a sporting and financial perspective.

### Data Transformations

Since the two datasets use different player identifiers, we first matched players using their names, dates of birth, and supporting information such as nationality, height, and club affiliation. We standardized player names, handled duplicate and missing records, and excluded uncertain matches from the final visualization dataset.

We used September 19, 2025, as a common reference date to maintain consistency across the datasets. For each matched player, we selected the most recent valid market valuation available on or before this date and excluded valuations that were more than 180 days old. We also processed historical transfers and aggregated match appearances, minutes played, goals, assists, and other performance statistics.

To estimate player familiarity, we used historical lineup records to identify players who had previously started matches together. This information was combined with shared club, league, and nationality information to construct a simplified team chemistry measure.

We also trained Linear Regression, Random Forest, and XGBoost models to estimate player market valuations from their attributes. The final visualization uses XGBoost predictions to help users identify differences between estimated and listed market values. Listed market values, rather than predicted values, are used when calculating squad costs.

Finally, we converted the processed data into JSON files so that the visualizations and interactive team-building tools could access the data directly in the browser.

### Dataset Size and Schema

The original FC26 dataset contains 18,405 players, while the Transfermarkt player dataset contains 50,149 player records. After matching the datasets, we identified 12,941 corresponding players. Following valuation filtering and match-quality checks, the final visualization dataset contains 9,086 eligible players, including 8,056 outfield players and 1,030 goalkeepers.

The processed data also contains 71,387 historical transfer records associated with the eligible players and 65,966 historical teammate relationships used by the chemistry system.

The main data fields used in our visualization are summarized below, with Kylian Mbappé's record shown as an example.

| Attribute | Data Type | Description | Example |
|---|---|---|---|
| **Player ID** | Integer | Unique identifier for each player | 342229 |
| **Player name** | String | Player's name | Kylian Mbappé Lottin |
| **Age** | Integer | Player's age | 26 |
| **Nationality** | Categorical | Player's nationality | France |
| **Club and league** | Categorical | Player's club and league | Real Madrid, La Liga |
| **Primary position** | Categorical | Player's main playing position | ST (striker) |
| **Overall rating** | Numerical | General player ability rating | 91 |
| **Potential** | Numerical | Estimated potential ability | 94 |
| **Position ratings** | Object | Ability ratings for different playing positions | ST 90, LW 90, CAM 89, CM 81, CB 55 (27 positions in total) |
| **Player attributes** | Object | Technical, physical, or goalkeeping attributes | Pace 97, shooting 90, passing 81, dribbling 92, defending 37, physical 76 |
| **Market valuation** | Numerical | Listed market value in euros | €180,000,000 |
| **Predicted valuation** | Numerical | Market value estimated by the XGBoost model | €89,432,800 |
| **Valuation gap** | Numerical | Difference between predicted and listed market values | −€90,567,200 (predicted is below listed) |
| **Transfer history** | Array | Historical transfers, dates, clubs, and available fees | 8 records; most recent: 1 July 2024, PSG → Real Madrid, free transfer (€0 fee) |
| **Shared starts** | Integer | Number of historical matches started together by two players | 44 (Mbappé and Federico Valverde) |

The processed data is organized into separate player, transfer history, chemistry, and formation files. This structure allows the application to access the information needed for each visualization without requiring a server-side database.

All underlying player and historical records originate from the two real datasets. Predicted valuations, chemistry scores, and overall team scores are calculated analytical outputs rather than artificially generated source data.
