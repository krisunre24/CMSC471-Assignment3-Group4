# Recommended XI: Optimization Research

## Recommendation

Use **beam search (width 300) followed by local search**
(`beamThenLocalSearch` in `scripts/research/optimizers.mjs`). It was closest
to the best squads found, needs no extra library and ran in about 0.2 seconds
in Node. Label its result a **recommended XI**, not the best possible XI.

## Problem

Choose 11 distinct players, one per formation slot, to maximize

    team score = 0.85 x average position rating + 0.15 x average link chemistry

subject to total listed value within the budget, goalkeepers only in goal and
outfield players only outfield. Leftover budget earns nothing. Chemistry is
the website's own `scoreLink()`.

The 85/15 weights are the proposal's fallback without formation suitability.
They are a choice, not a validated measure of team quality.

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
