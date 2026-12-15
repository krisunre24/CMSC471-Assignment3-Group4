/**
 * Tests for recommendation data preparation, reconstruction,
 * constraint tracking, and independent squad validation.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    prepareWorkerPlayers,
    reconstructRecommendation,
    validateRecommendation,
    getRecommendationKey
} from "../js/comparison/recommendationController.js";

import {
    evaluateSquad
} from "../js/comparison/teamScore.js";

const roles = [
    "GK", "LB", "CB", "CB", "RB", "CDM",
    "CM", "CM", "LW", "ST", "RW"
];

const formation = {
    id: "4-3-3",

    slots: roles.map((role, index) => ({
        slot_id: `slot-${index}`,
        role
    })),

    links: roles.slice(1).map((_, index) => [
        `slot-${index}`,
        `slot-${index + 1}`
    ])
};

const familiarityIndex = {
    fullStarts: 20,
    getSharedStarts: () => 0
};

const budget = 20_000_000;

/** Create a valid player for a synthetic formation slot. */
function makePlayer(index, role) {
    return {
        player_id: index + 1,
        short_name: `Player ${index + 1}`,
        long_name: `Example Player ${index + 1}`,
        is_goalkeeper: role === "GK",
        market_value_in_eur: 1_000_000,
        predicted_market_value_eur: 5_000_000,
        club_team_id: 10,
        league_id: 20,
        nationality_id: 30,
        positions: [role],

        position_ratings: {
            [role]: {
                base: 80,
                modifier: 3,
                raw: "80+3"
            }
        },

        radar_attributes: {
            pace: 80
        }
    };
}

const players = roles.map((role, index) =>
    makePlayer(index, role)
);

const playerIndex = new Map(
    players.map(player => [player.player_id, player])
);

/** Return fresh assignments so tests remain independent. */
function makeAssignments() {
    return formation.slots.map((slot, index) => ({
        slotId: slot.slot_id,
        playerId: players[index].player_id
    }));
}

// Worker data preparation

test("worker preparation preserves player count", () => {
    assert.equal(
        prepareWorkerPlayers(players).length,
        players.length
    );
});

test("worker preparation preserves player IDs", () => {
    assert.deepEqual(
        prepareWorkerPlayers(players).map(p => p.player_id),
        players.map(p => p.player_id)
    );
});

test("worker preparation retains goalkeeper eligibility", () => {
    const prepared = prepareWorkerPlayers(players);

    assert.equal(prepared[0].is_goalkeeper, true);
    assert.equal(prepared[1].is_goalkeeper, false);
});

test("worker preparation retains listed market values", () => {
    const prepared = prepareWorkerPlayers(players);

    assert.equal(
        prepared[0].market_value_in_eur,
        1_000_000
    );
});

test("worker preparation excludes predicted market values", () => {
    const prepared = prepareWorkerPlayers(players);

    assert.equal(
        Object.hasOwn(
            prepared[0],
            "predicted_market_value_eur"
        ),
        false
    );
});

test("worker preparation retains chemistry identifiers", () => {
    const [player] = prepareWorkerPlayers(players);

    assert.equal(player.club_team_id, 10);
    assert.equal(player.league_id, 20);
    assert.equal(player.nationality_id, 30);
});

test("worker preparation retains only base position ratings", () => {
    const [player] = prepareWorkerPlayers(players);

    assert.deepEqual(
        player.position_ratings,
        { GK: { base: 80 } }
    );
});

test("worker preparation excludes presentation attributes", () => {
    const [player] = prepareWorkerPlayers(players);

    assert.equal(Object.hasOwn(player, "short_name"), false);
    assert.equal(Object.hasOwn(player, "long_name"), false);
    assert.equal(Object.hasOwn(player, "radar_attributes"), false);
});

test("worker preparation does not mutate original players", () => {
    const original = structuredClone(players);

    prepareWorkerPlayers(players);

    assert.deepEqual(players, original);
});

test("worker preparation creates independent rating objects", () => {
    const prepared = prepareWorkerPlayers(players);

    prepared[0].position_ratings.GK.base = 10;

    assert.equal(
        players[0].position_ratings.GK.base,
        80
    );
});

test("worker preparation handles empty datasets", () => {
    assert.deepEqual(prepareWorkerPlayers([]), []);
});

test("worker preparation handles missing position ratings", () => {
    const [prepared] = prepareWorkerPlayers([
        {
            ...players[0],
            position_ratings: null
        }
    ]);

    assert.deepEqual(prepared.position_ratings, {});
});

// Recommendation reconstruction

test("reconstruction returns eleven assigned players", () => {
    const squad = reconstructRecommendation(
        makeAssignments(),
        formation,
        playerIndex
    );

    assert.ok(squad instanceof Map);
    assert.equal(squad.size, 11);
});

test("reconstruction uses original player records", () => {
    const squad = reconstructRecommendation(
        makeAssignments(),
        formation,
        playerIndex
    );

    assert.equal(squad.get("slot-0"), players[0]);
});

test("reconstruction preserves all eleven formation slots", () => {
    const squad = reconstructRecommendation(
        makeAssignments(),
        formation,
        playerIndex
    );

    assert.deepEqual(
        [...squad.keys()],
        formation.slots.map(slot => slot.slot_id)
    );
});

test("reconstruction rejects missing assignments", () => {
    assert.throws(
        () => reconstructRecommendation(
            null,
            formation,
            playerIndex
        ),
        /eleven players/
    );
});

test("reconstruction rejects incomplete squads", () => {
    assert.throws(
        () => reconstructRecommendation(
            makeAssignments().slice(0, 10),
            formation,
            playerIndex
        ),
        /eleven players/
    );
});

test("reconstruction rejects oversized squads", () => {
    const assignments = makeAssignments();

    assignments.push({
        slotId: "extra-slot",
        playerId: 99
    });

    assert.throws(
        () => reconstructRecommendation(
            assignments,
            formation,
            playerIndex
        ),
        /eleven players/
    );
});

test("reconstruction rejects unknown formation slots", () => {
    const assignments = makeAssignments();

    assignments[0].slotId = "unknown-slot";

    assert.throws(
        () => reconstructRecommendation(
            assignments,
            formation,
            playerIndex
        ),
        /Unknown formation slot/
    );
});

test("reconstruction rejects duplicate formation slots", () => {
    const assignments = makeAssignments();

    assignments[1].slotId = assignments[0].slotId;

    assert.throws(
        () => reconstructRecommendation(
            assignments,
            formation,
            playerIndex
        ),
        /Duplicate formation slot/
    );
});

test("reconstruction rejects duplicate players", () => {
    const assignments = makeAssignments();

    assignments[1].playerId = assignments[0].playerId;

    assert.throws(
        () => reconstructRecommendation(
            assignments,
            formation,
            playerIndex
        ),
        /Duplicate recommended player/
    );
});

test("reconstruction rejects unknown player IDs", () => {
    const assignments = makeAssignments();

    assignments[0].playerId = 999999;

    assert.throws(
        () => reconstructRecommendation(
            assignments,
            formation,
            playerIndex
        ),
        /Unknown recommended player/
    );
});

test("reconstruction returns independent squad maps", () => {
    const first = reconstructRecommendation(
        makeAssignments(),
        formation,
        playerIndex
    );

    const second = reconstructRecommendation(
        makeAssignments(),
        formation,
        playerIndex
    );

    first.clear();

    assert.equal(second.size, 11);
});

test("reconstruction does not mutate assignments", () => {
    const assignments = makeAssignments();
    const original = structuredClone(assignments);

    reconstructRecommendation(
        assignments,
        formation,
        playerIndex
    );

    assert.deepEqual(assignments, original);
});

// Independent recommendation validation

test("validation accepts a complete feasible recommendation", () => {
    const result = validateRecommendation(
        makeAssignments(),
        formation,
        budget,
        playerIndex,
        familiarityIndex
    );

    assert.equal(result.squad.size, 11);
    assert.equal(result.evaluation.isFeasible, true);
});

test("validation uses the shared squad evaluation", () => {
    const result = validateRecommendation(
        makeAssignments(),
        formation,
        budget,
        playerIndex,
        familiarityIndex
    );

    const expected = evaluateSquad(
        formation,
        result.squad,
        budget,
        familiarityIndex
    );

    assert.deepEqual(result.evaluation, expected);
});

test("validation uses base position ratings", () => {
    const result = validateRecommendation(
        makeAssignments(),
        formation,
        budget,
        playerIndex,
        familiarityIndex
    );

    assert.equal(result.evaluation.ability, 80);
});

test("validation uses listed rather than predicted prices", () => {
    const result = validateRecommendation(
        makeAssignments(),
        formation,
        budget,
        playerIndex,
        familiarityIndex
    );

    assert.equal(result.evaluation.spent, 11_000_000);
    assert.equal(result.evaluation.remaining, 9_000_000);
});

test("validation accepts a squad exactly at the budget", () => {
    const result = validateRecommendation(
        makeAssignments(),
        formation,
        11_000_000,
        playerIndex,
        familiarityIndex
    );

    assert.equal(result.evaluation.isFeasible, true);
    assert.equal(result.evaluation.remaining, 0);
});

test("validation rejects over-budget recommendations", () => {
    assert.throws(
        () => validateRecommendation(
            makeAssignments(),
            formation,
            10_000_000,
            playerIndex,
            familiarityIndex
        ),
        /not feasible/
    );
});

test("validation rejects goalkeeper and outfield role violations", () => {
    const assignments = makeAssignments();

    [
        assignments[0].playerId,
        assignments[1].playerId
    ] = [
        assignments[1].playerId,
        assignments[0].playerId
    ];

    assert.throws(
        () => validateRecommendation(
            assignments,
            formation,
            budget,
            playerIndex,
            familiarityIndex
        ),
        /not feasible/
    );
});

test("validation rejects missing assigned-position ratings", () => {
    const invalidIndex = new Map(playerIndex);

    invalidIndex.set(players[0].player_id, {
        ...players[0],
        position_ratings: {}
    });

    assert.throws(
        () => validateRecommendation(
            makeAssignments(),
            formation,
            budget,
            invalidIndex,
            familiarityIndex
        ),
        /not feasible/
    );
});

test("validation rejects invalid listed market values", () => {
    const invalidIndex = new Map(playerIndex);

    invalidIndex.set(players[0].player_id, {
        ...players[0],
        market_value_in_eur: -1
    });

    assert.throws(
        () => validateRecommendation(
            makeAssignments(),
            formation,
            budget,
            invalidIndex,
            familiarityIndex
        ),
        /not feasible/
    );
});

// Recommendation constraint tracking

test("recommendation key includes formation and budget", () => {
    assert.equal(
        getRecommendationKey(formation, budget),
        "4-3-3:20000000"
    );
});

test("recommendation key remains stable for identical constraints", () => {
    assert.equal(
        getRecommendationKey(formation, budget),
        getRecommendationKey({ ...formation }, budget)
    );
});

test("recommendation key changes when budget changes", () => {
    assert.notEqual(
        getRecommendationKey(formation, budget),
        getRecommendationKey(formation, 30_000_000)
    );
});

test("recommendation key changes when formation changes", () => {
    assert.notEqual(
        getRecommendationKey(formation, budget),
        getRecommendationKey(
            { ...formation, id: "4-4-2" },
            budget
        )
    );
});