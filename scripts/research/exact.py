"""
Exact reference for the optimization benchmark, using integer programming.

The solver only considers a reduced pool for each slot (the best value
players plus everyone any method selected, and their most used clubs), so
"optimal" means optimal within that pool.

Usage: python -m scripts.research.exact   (after benchmark.mjs)

Reads the benchmark's results, so rerun benchmark.mjs first. Pools are built
without the position-fit rule used by the website optimizer, so compare its
output with benchmark.mjs results produced under the same setup.
"""

import json
from collections import Counter
from itertools import product
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import csr_array

ROOT = Path(__file__).resolve().parents[2]
PROCESSED = ROOT / "data/processed"
BENCHMARK = ROOT / "data/intermediate/optimization_benchmark.json"

FORMATION_IDS = ["4-3-3", "4-4-2", "3-5-2"]
TIME_LIMIT = 120  # seconds the solver may spend per case

# Team score weights; keep these equal to ABILITY_WEIGHT and
# CHEMISTRY_WEIGHT in js/comparison/teamScore.js.
ABILITY_WEIGHT = 0.98
CHEMISTRY_WEIGHT = 0.02


def load(name):
    """Read a generated JSON file from data/processed."""
    return json.loads((PROCESSED / name).read_text(encoding="utf-8"))


def make_link_score(chemistry):
    """Python copy of scoreLink() in js/squad/chemistry.js."""
    covered = set(chemistry["players_with_starts"])
    shared = {(a, b): n for a, b, n in chemistry["pairs"]}
    full = chemistry["full_familiarity_starts"]

    def score(first, second):
        """Chemistry score of a pair of players, with the same weights as the
        website.
        """
        a, b = sorted((first["player_id"], second["player_id"]))
        starts = shared.get((a, b), 0) if a in covered and b in covered else 0
        total = 50 * min(starts / full, 1)

        for field, points in (
            ("club_team_id", 25),
            ("league_id", 15),
            ("nationality_id", 10),
        ):
            if first[field] is not None and first[field] == second[field]:
                total += points

        return total

    return score


def frontier(players, role, limit):
    """Players that fewer than `limit` others beat on rating and cost."""
    kept, best = [], []

    for player in sorted(
        players,
        key=lambda p: (p["market_value_in_eur"], -p["position_ratings"][role]["base"]),
    ):
        value = player["position_ratings"][role]["base"]

        if len(best) < limit or value > best[0]:
            kept.append(player)
            best = sorted([*best, value])[-limit:]

    return kept


def solve(formation, budget, pools, link_score):
    """Choose one player per slot to maximize the team score."""
    slots = formation["slots"]
    position = {slot["slot_id"]: i for i, slot in enumerate(slots)}
    links = [(position[a], position[b]) for a, b in formation["links"]]

    offsets = np.cumsum([0] + [len(pool) for pool in pools])
    x_count = offsets[-1]
    gain = []

    for slot, pool in zip(slots, pools):
        for player in pool:
            rating = player["position_ratings"][slot["role"]]["base"]
            gain.append(ABILITY_WEIGHT * rating / len(slots))

    rows, columns, values, upper = [], [], [], []
    row = 0

    def add(entries, limit):
        """Append one constraint row (sum of coefficient x variable <= limit) to the
        sparse matrix.
        """
        nonlocal row

        for column, value in entries:
            rows.append(row)
            columns.append(column)
            values.append(value)

        upper.append(limit)
        row += 1

    variable = x_count

    # y variables reward a linked pair; each needs both players chosen.
    for a, b in links:
        by_first, by_second = {}, {}

        for i, j in product(range(len(pools[a])), range(len(pools[b]))):
            first, second = pools[a][i], pools[b][j]
            points = link_score(first, second)

            if points and first["player_id"] != second["player_id"]:
                gain.append(CHEMISTRY_WEIGHT * points / len(links))
                by_first.setdefault(i, []).append(variable)
                by_second.setdefault(j, []).append(variable)
                variable += 1

        for slot_index, grouped in ((a, by_first), (b, by_second)):
            for i, ys in grouped.items():
                add([(y, 1) for y in ys] + [(offsets[slot_index] + i, -1)], 0)

    equal_from = row

    for i in range(len(slots)):
        add([(v, 1) for v in range(offsets[i], offsets[i + 1])], 1)

    equal_to = row
    cost_entries, appearances = [], {}

    for i, pool in enumerate(pools):
        for k, player in enumerate(pool):
            column = offsets[i] + k
            cost_entries.append((column, player["market_value_in_eur"] / 1e6))
            appearances.setdefault(player["player_id"], []).append(column)

    add(cost_entries, budget / 1e6)

    for chosen in appearances.values():
        if len(chosen) > 1:
            add([(column, 1) for column in chosen], 1)

    matrix = csr_array((values, (rows, columns)), shape=(row, variable))
    lower = np.full(row, -np.inf)
    lower[equal_from:equal_to] = 1
    integrality = np.zeros(variable)
    integrality[:x_count] = 1

    result = milp(
        -np.array(gain),
        constraints=LinearConstraint(matrix, lower, upper),
        bounds=Bounds(0, 1),
        integrality=integrality,
        options={"time_limit": TIME_LIMIT, "mip_rel_gap": 1e-4},
    )

    return result, variable


def main():
    """Solve each benchmark case exactly within its reduced pool and report how far
    each method falls short.
    """
    players = load("players.json")
    by_id = {p["player_id"]: p for p in players}
    formations = {f["id"]: f for f in load("formations.json")["formations"]}
    link_score = make_link_score(load("chemistry.json"))
    rows = json.loads(BENCHMARK.read_text(encoding="utf-8"))
    methods = list(dict.fromkeys(row["method"] for row in rows))
    gaps = {method: [] for method in methods}
    report = []

    for formation_id, budget in product(FORMATION_IDS, [25, 100, 200, 500, 1000]):
        formation = formations[formation_id]
        scenario = [
            r for r in rows if r["formation"] == formation_id and r["budget"] == budget
        ]
        used = {pid for r in scenario for pid in r["players"]}
        clubs = Counter(
            by_id[pid]["club_team_id"] for r in scenario for pid in r["players"]
        )
        popular = {club for club, _ in clubs.most_common(4)}
        pools = []

        for slot in formation["slots"]:
            keeper = slot["role"] == "GK"
            eligible = [p for p in players if p["is_goalkeeper"] == keeper]
            pool = {p["player_id"]: p for p in frontier(eligible, slot["role"], 3)}
            pool.update(
                (p["player_id"], p)
                for p in eligible
                if p["player_id"] in used or p["club_team_id"] in popular
            )
            pools.append(list(pool.values()))

        result, size = solve(formation, budget * 1e6, pools, link_score)

        if result.x is None:
            print(formation_id, budget, "no solution found:", result.message)
            continue

        exact = -result.fun
        best = max(r["score"] for r in scenario)
        proven = result.status == 0
        bound = -result.mip_dual_bound
        print(
            f"{formation_id} EUR {budget}M: solver {exact:.2f} "
            f"({'proven' if proven else f'unproven, bound {bound:.2f}'}), "
            f"best method {best:.2f}, variables {size:,}",
            flush=True,
        )
        target = max(exact, best)
        report.append((proven, exact - best))

        for row in scenario:
            gaps[row["method"]].append(target - row["score"])

    print(f"\nProven optimal: {sum(p for p, _ in report)} of {len(report)}")
    print("Largest amount the solver beat every method by:", end=" ")
    print(f"{max(d for _, d in report):.2f}")

    for method, values in gaps.items():
        print(f"{method:36} mean gap {np.mean(values):.2f} max {max(values):.2f}")


if __name__ == "__main__":
    main()
