/**
 * Compare the production recommended XI optimizer with the research method.
 *
 * Run from the project root:
 * node scripts/research/benchmark_production.mjs
 *
 * Requires the generated player, formation and chemistry datasets.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

import {
    recommendXI
} from "../../js/comparison/optimizer.js";

import {
    evaluateSquad
} from "../../js/comparison/teamScore.js";

import {
    createFamiliarityIndex,
    scoreLink
} from "../../js/squad/chemistry.js";

import {
    ABILITY_WEIGHT,
    CHEMISTRY_WEIGHT,
    createProblem,
    beamThenLocalSearch,
    isFeasible
} from "./optimizers.mjs";

const MILLION = 1_000_000;
const EPSILON = 1e-9;

const BUDGETS = [25, 100, 200, 500, 1000]
    .map(value => value * MILLION);

/** Load generated JSON relative to the project root. */
function loadJson(filename) {
    return JSON.parse(
        readFileSync(`data/processed/${filename}`, "utf8")
    );
}

const players = loadJson("players.json");
const { formations } = loadJson("formations.json");
const chemistryData = loadJson("chemistry.json");

const familiarity = createFamiliarityIndex(chemistryData);

const playerIds = new Set(
    players.map(player => player.player_id)
);

/** Calculate a median without modifying the original values. */
function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Calculate the arithmetic mean. */
function mean(values) {
    return values.reduce((total, value) => total + value, 0)
        / values.length;
}

/** Independently verify the recommended squad and its metrics. */
function validateRecommendation(
    result,
    formation,
    budget
) {
    assert.equal(result.status, "success", result.message);
    assert.ok(result.squad instanceof Map);
    assert.equal(result.squad.size, 11);

    const selectedIds = new Set();

    let abilityTotal = 0;
    let spent = 0;

    for (const slot of formation.slots) {
        const player = result.squad.get(slot.slot_id);

        assert.ok(player);
        assert.ok(playerIds.has(player.player_id));
        assert.ok(!selectedIds.has(player.player_id));

        assert.equal(
            player.is_goalkeeper,
            slot.role === "GK"
        );

        const rating = player.position_ratings[slot.role].base;

        assert.ok(Number.isFinite(rating));
        assert.ok(rating >= 0 && rating <= 100);

        selectedIds.add(player.player_id);
        abilityTotal += rating;
        spent += player.market_value_in_eur;
    }

    assert.equal(selectedIds.size, 11);
    assert.ok(spent <= budget);

    const ability = abilityTotal / 11;

    const chemistry = formation.links.reduce(
        (total, [from, to]) => total + scoreLink(
            result.squad.get(from),
            result.squad.get(to),
            familiarity
        ).score,
        0
    ) / formation.links.length;

    const quality = 0.98 * ability + 0.02 * chemistry;
    const efficiency = quality / (spent / (100 * MILLION));
    const utilization = 100 * spent / budget;

    const evaluation = result.evaluation;

    assert.equal(evaluation.isFeasible, true);
    assert.equal(evaluation.spent, spent);
    assert.equal(evaluation.remaining, budget - spent);

    for (const [actual, expected] of [
        [evaluation.ability, ability],
        [evaluation.chemistry, chemistry],
        [evaluation.quality, quality],
        [evaluation.efficiency, efficiency],
        [evaluation.utilization, utilization]
    ]) {
        assert.ok(
            Math.abs(actual - expected) < EPSILON,
            `Expected ${expected}, received ${actual}`
        );
    }

    assert.deepEqual(
        evaluation,
        evaluateSquad(
            formation,
            result.squad,
            budget,
            familiarity
        )
    );
}

/** Run both algorithms on one identical formation-budget case. */
function benchmarkCase(formation, budget) {
    // Include problem preprocessing in both runtime measurements.
    const productionStart = performance.now();

    const production = recommendXI(
        players,
        formation,
        budget,
        familiarity
    );

    const productionMs = performance.now() - productionStart;

    validateRecommendation(production, formation, budget);

    const researchStart = performance.now();

    const problem = createProblem(
        players,
        formation,
        budget,
        familiarity
    );

    const researchTeam = beamThenLocalSearch(problem);

    const researchMs = performance.now() - researchStart;

    assert.ok(
        isFeasible(problem, researchTeam),
        "Research method returned an infeasible squad."
    );

    const researchSquad = new Map(
        formation.slots.map((slot, i) => [
            slot.slot_id,
            researchTeam[i]
        ])
    );

    // Evaluate both results using the production scoring engine.
    const researchEvaluation = evaluateSquad(
        formation,
        researchSquad,
        budget,
        familiarity
    );

    assert.equal(researchEvaluation.isFeasible, true);

    // The research search score must equal the shared quality.
    assert.ok(
        Math.abs(
            ABILITY_WEIGHT * researchEvaluation.ability
                + CHEMISTRY_WEIGHT * researchEvaluation.chemistry
                - problem.score(researchTeam)
        ) < EPSILON
    );

    const evaluation = production.evaluation;

    return {
        formation: formation.id,
        budget_M: budget / MILLION,
        production_quality: evaluation.quality,
        research_quality: researchEvaluation.quality,
        quality_difference:
            evaluation.quality - researchEvaluation.quality,
        ability: evaluation.ability,
        chemistry: evaluation.chemistry,
        spent_M: evaluation.spent / MILLION,
        efficiency: evaluation.efficiency,
        utilization: evaluation.utilization,
        production_ms: productionMs,
        research_ms: researchMs
    };
}

console.log("PRODUCTION OPTIMIZER BENCHMARK");
console.log("--------------------------------");
console.log(`Players: ${players.length}`);
console.log(`Formations: ${formations.length}`);
console.log(`Budgets: ${BUDGETS.length}`);
console.log(`Node: ${process.version}`);
console.log("");

assert.equal(players.length, 9086);
assert.equal(playerIds.size, players.length);
assert.equal(formations.length, 6);

// Warm up both algorithms before collecting measurements.
console.log("Warming up both optimizers...");

benchmarkCase(formations[0], 200 * MILLION);

const results = [];

for (const formation of formations) {
    for (const budget of BUDGETS) {
        const result = benchmarkCase(formation, budget);

        results.push(result);

        console.log(
            `${formation.id} | EUR ${budget / MILLION}M`
            + ` | production ${result.production_quality.toFixed(3)}`
            + ` | research ${result.research_quality.toFixed(3)}`
            + ` | ${result.production_ms.toFixed(1)} ms`
        );
    }
}

assert.equal(results.length, 30);

console.log("");
console.log("DETAILED RESULTS");

console.table(
    results.map(result => ({
        formation: result.formation,
        budget_M: result.budget_M,
        production_Q: result.production_quality.toFixed(3),
        research_Q: result.research_quality.toFixed(3),
        difference: result.quality_difference.toFixed(3),
        spent_M: result.spent_M.toFixed(2),
        production_ms: result.production_ms.toFixed(1),
        research_ms: result.research_ms.toFixed(1)
    }))
);

const differences = results.map(
    result => result.quality_difference
);

const productionTimes = results.map(
    result => result.production_ms
);

const researchTimes = results.map(
    result => result.research_ms
);

const summary = {
    cases: results.length,
    feasible_production_squads: results.length,
    feasible_research_squads: results.length,

    production_mean_quality: mean(
        results.map(result => result.production_quality)
    ),

    research_mean_quality: mean(
        results.map(result => result.research_quality)
    ),

    mean_quality_difference: mean(differences),
    mean_absolute_quality_difference: mean(
        differences.map(Math.abs)
    ),

    worst_quality_difference: Math.min(...differences),
    best_quality_difference: Math.max(...differences),

    production_wins: differences.filter(
        value => value > EPSILON
    ).length,

    ties: differences.filter(
        value => Math.abs(value) <= EPSILON
    ).length,

    research_wins: differences.filter(
        value => value < -EPSILON
    ).length,

    production_median_ms: median(productionTimes),
    production_mean_ms: mean(productionTimes),
    production_max_ms: Math.max(...productionTimes),

    research_median_ms: median(researchTimes),
    research_mean_ms: mean(researchTimes),
    research_max_ms: Math.max(...researchTimes)
};

console.log("");
console.log("BENCHMARK SUMMARY");
console.log(JSON.stringify(summary, null, 2));

console.log("");
console.log("TESTING REAL-DATA BUDGET BOUNDARIES");

for (const formation of formations) {
    const impossible = recommendXI(
        players,
        formation,
        1,
        familiarity
    );

    assert.equal(impossible.status, "unavailable");
    assert.equal(impossible.reason, "insufficient-budget");
    assert.equal(impossible.squad, null);

    const bound = impossible.minimumCostBound;

    assert.ok(Number.isFinite(bound));
    assert.ok(bound > 1);

    const belowBound = recommendXI(
        players,
        formation,
        bound - 1,
        familiarity
    );

    assert.equal(belowBound.status, "unavailable");
    assert.equal(belowBound.reason, "insufficient-budget");

    const atBound = recommendXI(
        players,
        formation,
        bound,
        familiarity
    );

    // A lower bound is not necessarily an attainable minimum.
    if (atBound.status === "success") {
        validateRecommendation(atBound, formation, bound);

        console.log(
            `${formation.id}: EUR ${bound} lower bound attained.`
        );
    } else {
        assert.equal(atBound.squad, null);
        assert.equal(atBound.evaluation, null);

        console.log(
            `${formation.id}: EUR ${bound} lower bound`
            + ` not attained (${atBound.reason}).`
        );
    }

    const minimumSliderBudget = 10 * MILLION;

    const minimumSliderResult = recommendXI(
        players,
        formation,
        minimumSliderBudget,
        familiarity
    );

    validateRecommendation(
        minimumSliderResult,
        formation,
        minimumSliderBudget
    );

    const maximumSliderBudget = 2000 * MILLION;

    const maximumSliderResult = recommendXI(
        players,
        formation,
        maximumSliderBudget,
        familiarity
    );

    validateRecommendation(
        maximumSliderResult,
        formation,
        maximumSliderBudget
    );

    console.log(
        `${formation.id}: minimum and maximum slider budgets passed.`
    );
}

console.log("");
console.log("TESTING REAL-DATA DETERMINISM");

const referenceFormation = formations.find(
    formation => formation.id === "4-3-3"
);

assert.ok(referenceFormation);

const first = recommendXI(
    players,
    referenceFormation,
    200 * MILLION,
    familiarity
);

const second = recommendXI(
    [...players].reverse(),
    referenceFormation,
    200 * MILLION,
    familiarity
);

assert.equal(first.status, "success");
assert.equal(second.status, "success");

assert.deepEqual(
    [...first.squad.values()].map(player => player.player_id),
    [...second.squad.values()].map(player => player.player_id)
);

assert.deepEqual(first.evaluation, second.evaluation);

console.log("Real-data determinism passed.");
console.log("");
console.log("All production benchmark assertions passed.");
