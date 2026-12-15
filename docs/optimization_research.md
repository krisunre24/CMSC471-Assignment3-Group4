# Recommended XI: Optimization Research

## Recommendation

Use **beam search (width 300) followed by local search**
(`beamThenLocalSearch` in `scripts/research/optimizers.mjs`). It was closest
to the best squads found, needs no extra library and ran in about 0.2 seconds
in Node. Label its result a **recommended XI**, not the best possible XI.

## Problem

Choose 11 distinct players, one per formation slot, to get the highest

    team score = 0.98 x average position rating + 0.02 x average link chemistry


subject to total listed value within the budget, goalkeepers only in goal and
outfield players only outfield. Leftover budget earns nothing. Chemistry is
the website's own `scoreLink()`.

The team score weights started at the proposal's 85/15 fallback and are now
98/2, so the score and the search are the same thing. They are a choice, not
a validated measure of team quality. Ability is weighted heavily on purpose:
squads can play well together without long shared history, so the score treats
chemistry as a tiebreaker.

## Update: ability first, realistic positions

The first version of the search produced squads that looked unrealistic: a
right back at striker, and ten players from one club. Two causes, two fixes.

1. **Position fit.** EA rates every outfield player at every position, and
   those ratings are generous away from home (Dumfries, a right back, is
   rated 79 at striker). Players may now only fill roles that fit their
   listed positions (`ROLE_POSITIONS` and `isSuitableForRole` in
   `js/comparison/teamScore.js`). Neighbouring roles are allowed: a left
   back or left midfielder can play left wing back, a central midfielder can
   play defensive midfield, a left midfielder can play left wing. Players
   without position data are not restricted. Building a squad by hand is
   unchanged: the user may still play anyone out of position.
2. **Chemistry weight.** Chemistry is on a 0-100 scale and varies far more
   between squads than ratings do, so at 15% (the original weight) it
   outweighed real quality differences and pulled whole squads from one club.
   At 10%, 3-5-2 at EUR 1000M became an XI of 11 players from one club and
   left EUR 544M unspent. The team score is now 98% ability and 2% chemistry
   (`ABILITY_WEIGHT` and `CHEMISTRY_WEIGHT` in `js/comparison/teamScore.js`),
   used by the squad builder, the comparison view and the search alike, so
   the optimizer maximizes exactly the score shown. Chemistry only separates
   squads of near-equal ability.

   Across 18 cases (6 formations x 3 budgets), searching at 2% scored 84.05
   on the 98/2 score against 82.63 for a 10% search, and a five times wider
   beam found nothing better. Each search wins under its own score, so this
   shows the optimizer is consistent with the score, not that 2% is the
   correct weight.

Effect on the 4-3-3 recommendation, average ability and the most players
from one club:

| Budget | Before | After |
|---|---|---|
| EUR 50M | 79.8, 6 from one club | 82.8, 5 |
| EUR 200M | 82.2, 10 | 85.2, 4 |
| EUR 1000M | 85.6, 10 | 87.8, 4 |

Production and research methods still tie in all 30 benchmark cases. The
benchmark numbers and exact-solver check below were measured with the earlier
85/15 objective and unrestricted positions, and have not been rerun.

## Methods compared

Six formations x budgets of EUR 25M, 100M, 200M, 500M and 1000M (30 cases).
"Gap" is score points below the best squad any method found in that case.

| Method | Mean gap | Worst gap | Median time |
|---|---:|---:|---:|
| Beam search + local search | 0.15 | 1.31 | 0.18 s |
| Beam search | 0.17 | 1.31 | 0.17 s |
| Simulated annealing | 0.25 | 1.07 | 0.28 s |
| Club-seeded local search | 0.83 | 2.22 | 0.18 s |
| Local search, single and pair swaps | 2.10 | 4.86 | 0.03 s |
| Local search, single swaps | 2.26 | 4.86 | 0.01 s |
| Greedy | 7.19 | 10.10 | under 1 ms |
| Rating only, ignoring chemistry | 6.96 | 10.06 | 0.07 s |

"Rating only" optimizes without chemistry and is then scored with it, so its
gap reflects the chosen formula as much as the method.

## Check against an exact solver

An integer program (`scripts/research/exact.py`, SciPy HiGHS, 120 s limit)
solved 15 of the cases (4-3-3, 4-4-2, 3-5-2) over a reduced player pool per
slot.

- 9 of 15 cases were proven optimal within that pool.
- In those 9, beam search + local search averaged 0.16 points below the
  optimum, 0.64 at worst.
- The other 6 are unproven. The solver's upper bounds there were up to about
  2.4 points above the best method, so a larger gap cannot be ruled out.

The solver is too slow and too large for the browser. It is only a reference.

## Why chemistry makes this hard

Chemistry depends on pairs, so the best player for a slot depends on the
neighbors. Single swaps get stuck: replacing one member of a connected group
lowers the score even when replacing the group would raise it. Beam search
and annealing handle this much better.

## Using it in the website

```js
const problem = createProblem(players, formation, budget, familiarityIndex);
const team = beamThenLocalSearch(problem); // same order as formation.slots

if (!isFeasible(problem, team)) {
    // Tell the user the budget is too small.
}
```

- Always call `isFeasible`: a squad is returned even when the budget is too
  small.
- `problem.score(team)` is the team score. Use the same function for the
  user's XI so the comparison is fair.
- The search takes long enough to notice, so show a loading state, or move it
  to a Web Worker if the page stutters.

## Limitations

- Times were measured in Node on one Mac, not in a browser or on a phone.
- The search only considers strong value players and clubmates of neighbors,
  not every player.
- Methods were developed and compared on the same 30 cases.
- Sensitivity to the chemistry weight has not been tested.
- A recommended XI will not always beat the user's squad.

## Reproduction

```bash
node scripts/research/benchmark.mjs
python -m scripts.research.exact
node --test tests/test_optimizers.mjs
```

Both need the generated `players.json` and `chemistry.json`.


## Production Implementation and Validation

The recommended beam-search and local-search approach was
implemented in `js/comparison/optimizer.js`.

The production implementation adds input validation, deterministic
candidate ordering, explicit failure reporting, minimum-cost
bounds, bounded local search, and final feasibility validation
through the shared squad evaluation function.

The default production configuration uses a beam width of 300,
a frontier limit of 8, and a maximum of 100 local-search
iterations.

### Production Benchmark Design

The production implementation was compared with the original
research implementation using the same eligible player population,
formations, budgets, chemistry data, and optimization objective.

The benchmark includes 9,086 eligible players and the following
six formations:

- 4-3-3
- 4-4-2
- 4-2-3-1
- 3-5-2
- 3-4-3
- 4-1-4-1

Each formation was evaluated at budgets of EUR 25M, 100M, 200M,
500M, and 1B, producing 30 benchmark scenarios.

### Production Team Quality Results

All values represent overall team quality on the shared
0-100 scale.

| Formation | EUR 25M | EUR 100M | EUR 200M | EUR 500M | EUR 1B |
|---|---:|---:|---:|---:|---:|
| 4-3-3 | 75.518 | 78.664 | 80.875 | 84.847 | 85.833 |
| 4-4-2 | 75.355 | 78.182 | 80.365 | 84.955 | 85.342 |
| 4-2-3-1 | 74.807 | 78.230 | 80.978 | 84.732 | 85.239 |
| 3-5-2 | 76.063 | 78.844 | 80.924 | 85.411 | 85.411 |
| 3-4-3 | 75.505 | 78.359 | 80.791 | 85.095 | 85.069 |
| 4-1-4-1 | 75.363 | 78.120 | 80.439 | 84.862 | 85.595 |

### Research and Production Comparison

| Metric | Research implementation | Production implementation |
|---|---:|---:|
| Feasible recommendations | 30/30 | 30/30 |
| Mean team quality | 80.9923 | 80.9923 |
| Median runtime | 368.2 ms | 657.4 ms |
| Mean runtime | 370.5 ms | 668.2 ms |
| Maximum runtime | 458.3 ms | 841.3 ms |

The production implementation matched the research implementation's
team quality in all 30 scenarios. The observed mean and maximum
quality differences were zero.

The production implementation had approximately 1.79 times the
median runtime of the research implementation.

Both timing measurements include problem construction. Production
timing additionally includes its internal final evaluation,
whereas independent external validation is excluded from the
research timing.

The measurements are therefore useful as an implementation-level
comparison but are not perfectly symmetric algorithm-only timings.
The individual sources of runtime overhead were not separately
profiled.

### Additional Validation

Independent benchmark checks verified:

- Eleven distinct eligible players in every successful result.
- Correct goalkeeper and outfield eligibility.
- Valid assigned-position ratings.
- Spending within the selected budget.
- Agreement with independently calculated ability, chemistry,
  quality, efficiency, and utilization.
- Agreement with the shared squad evaluation function.
- Rejection of budgets below the calculated lower bound.
- Feasibility at the EUR 230,000 minimum-cost bound for all six
  formations in the evaluated dataset.
- Feasibility at the supported EUR 10M and EUR 2B budget endpoints.
- Deterministic behavior when the input player order is reversed.

### Interpretation

The production implementation preserves the observed solution
quality of the research implementation while adding application
validation and integration safeguards.

Matching the research implementation does not establish global
optimality. Both implementations use approximate search methods.

For example, the 3-4-3 formation produced a slightly lower quality
score at EUR 1B than at EUR 500M. This behavior reflects heuristic
search limitations rather than a reduction in the underlying
feasible solution space.

The production optimizer runs in a browser Web Worker to avoid
blocking the main interface during optimization. Node.js benchmark
measurements should not be treated as guaranteed browser execution
times.

### Production Benchmark Reproduction

With the processed player, formation, and chemistry datasets
available, run:

```bash
node scripts/research/benchmark_production.mjs
```

Focused production tests can be reproduced with:

```bash
node --test tests/test_recommended_xi.mjs
node --test tests/test_recommendation_controller.mjs
```

See [methodology.md](methodology.md) for the production frontend
architecture, interaction design, regression testing, and
implementation limitations.