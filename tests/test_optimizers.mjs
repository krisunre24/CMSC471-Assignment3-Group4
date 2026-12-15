/**
 * Unit tests for the research optimizers.
 *
 * Run with: node --test tests/test_optimizers.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { createFamiliarityIndex } from "../js/squad/chemistry.js";
import {
    beamThenLocalSearch,
    createProblem,
    frontier,
    isFeasible
} from "../scripts/research/optimizers.mjs";

const player = (id, goalkeeper, value, rating) => ({
    player_id: id,
    is_goalkeeper: goalkeeper,
    market_value_in_eur: value,
    club_team_id: id % 3,
    league_id: 1,
    nationality_id: id % 2,
    position_ratings: { GK: { base: rating }, ST: { base: rating } }
});

const players = [
    player(1, true, 1, 60),
    player(2, true, 9, 80),
    player(3, false, 1, 60),
    player(4, false, 2, 65),
    player(5, false, 9, 85),
    player(6, false, 9, 70)
];

const formation = {
    slots: [
        { slot_id: "GK", role: "GK" },
        { slot_id: "LST", role: "ST" },
        { slot_id: "RST", role: "ST" }
    ],
    links: [["GK", "LST"], ["LST", "RST"]]
};

const problem = budget => createProblem(
    players, formation, budget, createFamiliarityIndex({})
);

test("drops players beaten on both rating and cost", () => {
    const kept = frontier(players.slice(2), "ST", 1);

    assert.deepEqual(kept.map(item => item.player_id), [3, 4, 5]);
});

test("recommends distinct players within budget", () => {
    for (const budget of [4, 12, 30]) {
        const task = problem(budget);

        assert.ok(isFeasible(task, beamThenLocalSearch(task)), `${budget}`);
    }
});

test("reports an impossible budget as infeasible", () => {
    const task = problem(2);

    assert.equal(isFeasible(task, beamThenLocalSearch(task)), false);
});
