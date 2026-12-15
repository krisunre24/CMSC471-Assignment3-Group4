/**
 * Compare squad recommendation methods on the website's data.
 *
 * Usage: node scripts/research/benchmark.mjs
 * Writes data/intermediate/optimization_benchmark.json
 */

import { readFileSync, writeFileSync } from "node:fs";

import { createFamiliarityIndex } from "../../js/squad/chemistry.js";
import {
    annealing,
    beamSearch,
    beamThenLocalSearch,
    clubSeededSearch,
    createProblem,
    greedy,
    isFeasible,
    localSearch
} from "./optimizers.mjs";

/** Read a generated JSON file from data/processed. */
const read = path => JSON.parse(
    readFileSync(new URL(`../../data/processed/${path}`, import.meta.url))
);

const players = read("players.json");
const index = createFamiliarityIndex(read("chemistry.json"));
const { formations } = read("formations.json");

const BUDGETS = [25, 100, 200, 500, 1000];
const methods = {
    "Greedy": problem => greedy(problem),
    "Local search (single swaps)": problem =>
        localSearch(problem, greedy(problem), { pairs: false }),
    "Local search (single + pair swaps)": problem =>
        localSearch(problem, greedy(problem)),
    "Club-seeded local search": problem => clubSeededSearch(problem),
    "Simulated annealing": problem => annealing(problem),
    "Beam search": problem => beamSearch(problem),
    "Beam search + local search": problem => beamThenLocalSearch(problem)
};

const rows = [];

for (const formation of formations) {
    for (const millions of BUDGETS) {
        const budget = millions * 1e6;
        /**
         * Build a search problem for this formation and budget, optionally
         * overriding the problem options.
         */
        const make = options =>
            createProblem(players, formation, budget, index, options);
        const scored = make();
        const entries = Object.entries(methods).concat([[
            // Optimize rating alone, then score it like the others.
            "Ignoring chemistry",
            () => localSearch(make({ chemistryWeight: 0 }),
                greedy(make({ chemistryWeight: 0 })))
        ]]);

        for (const [method, run] of entries) {
            const problem = make();
            const start = performance.now();
            const team = run(problem);
            const milliseconds = performance.now() - start;

            if (!isFeasible(scored, team)) {
                throw new Error(`${method} broke a constraint.`);
            }

            rows.push({
                formation: formation.id,
                budget: millions,
                method,
                score: scored.score(team),
                spent: team.reduce((s, p) => s + p.market_value_in_eur, 0),
                milliseconds,
                players: team.map(p => p.player_id)
            });
        }

        console.log(`done ${formation.id} €${millions}M`);
    }
}

writeFileSync(
    new URL("../../data/intermediate/optimization_benchmark.json",
        import.meta.url),
    JSON.stringify(rows)
);

// Compare each method with the best squad any method found in a scenario.
const best = new Map();

for (const row of rows) {
    const key = `${row.formation}|${row.budget}`;
    best.set(key, Math.max(best.get(key) ?? 0, row.score));
}

const names = [...new Set(rows.map(row => row.method))];

console.table(names.map(method => {
    const own = rows.filter(row => row.method === method);
    const gaps = own.map(row =>
        best.get(`${row.formation}|${row.budget}`) - row.score);
    const times = own.map(row => row.milliseconds).sort((a, b) => a - b);
    /** Arithmetic mean of a list of numbers. */
    const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

    return {
        method,
        meanScore: mean(own.map(row => row.score)).toFixed(2),
        meanGap: mean(gaps).toFixed(2),
        worstGap: Math.max(...gaps).toFixed(2),
        wins: gaps.filter(gap => gap < 1e-6).length,
        medianMs: Math.round(times[Math.floor(times.length / 2)]),
        maxMs: Math.round(times.at(-1))
    };
}));
