# CMSC471-Assignment3-Group4
Interactive soccer team builder using EA FC 26 player attributes, Transfermarkt market values, machine learning, and squad optimization.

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
| **Shared stats** | Integer | Number of historical matches started together by two players | 44 (Mbappé and Federico Valverde) |

The processed data is organized into separate player, transfer history, chemistry, and formation files. This structure allows the application to access the information needed for each visualization without requiring a server-side database.

All underlying player and historical records originate from the two real datasets. Predicted valuations, chemistry scores, and overall team scores are calculated analytical outputs rather than artificially generated source data.

## Data files in this repository

The processed datasets the website loads are in `data/processed/`, and the intermediate files produced by the processing scripts are in `data/intermediate/`. The original Kaggle files (883 MB, several above GitHub's 100 MB limit) are not stored here. To rerun the processing pipeline, download them from the two sources listed above into `data/raw/fc26/` and `data/raw/transfermarkt/`. The processing steps are described in `docs/methodology.md`.
