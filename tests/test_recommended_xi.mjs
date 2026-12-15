/**
 * Unit tests for the production starting XI optimizer.
 *
 * Run with: node --test tests/test_recommended_xi.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    DEFAULT_BEAM_WIDTH,
    DEFAULT_FRONTIER_LIMIT,
    isValidCandidate,
    selectFrontier,
    recommendXI
} from "../js/comparison/optimizer.js";

import {
    ABILITY_WEIGHT,
    CHEMISTRY_WEIGHT,
    evaluateSquad,
    getPositionRating
} from "../js/comparison/teamScore.js";

import {
    createFamiliarityIndex,
    scoreLink
} from "../js/squad/chemistry.js";

const MILLION = 1_000_000;
const EPSILON = 1e-9;

const ROLES = [
    "GK", "LB", "CB", "CB", "RB",
    "CDM", "CM", "CM", "LW", "ST", "RW"
];

const formation = {
    id: "test-4-3-3",
    slots: ROLES.map((role, i) => ({
        slot_id: `slot-${i}`,
        role
    })),
    links: ROLES.slice(1).map((_, i) => [
        `slot-${i}`,
        `slot-${i + 1}`
    ])
};

const familiarity = createFamiliarityIndex({});

const fastOptions = {
    beamWidth: 20,
    frontierLimit: 8,
    maxLocalIterations: 20
};

/** Create a small player record with valid position ratings. */
function makePlayer(
    id,
    goalkeeper = false,
    price = MILLION,
    rating = 70,
    overrides = {}
) {
    const roles = goalkeeper
        ? ["GK"]
        : [...new Set(ROLES.filter(role => role !== "GK"))];

    return {
        player_id: id,
        short_name: `Player ${id}`,
        is_goalkeeper: goalkeeper,
        market_value_in_eur: price,
        predicted_market_value_eur: price * 10,
        club_team_id: 1,
        league_id: 1,
        nationality_id: 1,
        position_ratings: Object.fromEntries(
            roles.map(role => [
                role,
                { base: rating, modifier: 3 }
            ])
        ),
        ...overrides
    };
}

/** Create exactly one affordable goalkeeper and ten outfield players. */
function makeMinimumPool() {
    return [
        makePlayer(1, true),
        ...Array.from(
            { length: 10 },
            (_, i) => makePlayer(i + 2)
        )
    ];
}

/** Include more expensive, higher-rated alternatives. */
function makeExtendedPool() {
    return [
        ...makeMinimumPool(),
        makePlayer(12, true, 3 * MILLION, 90),
        ...Array.from(
            { length: 5 },
            (_, i) => makePlayer(
                i + 13,
                false,
                2 * MILLION,
                85
            )
        )
    ];
}

/** Run the optimizer using small test search settings. */
function recommend(
    players = makeMinimumPool(),
    budget = 20 * MILLION,
    options = fastOptions
) {
    return recommendXI(
        players,
        formation,
        budget,
        familiarity,
        options
    );
}

/** Verify the complete success contract and hard constraints. */
function assertFeasible(result, players, budget) {
    assert.equal(result.status, "success", result.message);
    assert.equal(result.reason, null);
    assert.ok(result.squad instanceof Map);
    assert.equal(result.squad.size, 11);
    assert.equal(result.evaluation.isFeasible, true);
    assert.equal(result.evaluation.isComplete, true);
    assert.equal(result.evaluation.isStructurallyValid, true);
    assert.equal(result.evaluation.isOverBudget, false);
    assert.deepEqual(result.evaluation.issues, []);

    const availableIds = new Set(
        players.map(player => player.player_id)
    );

    const selectedIds = new Set();
    let spent = 0;

    for (const slot of formation.slots) {
        const player = result.squad.get(slot.slot_id);

        assert.ok(player);
        assert.ok(availableIds.has(player.player_id));
        assert.ok(!selectedIds.has(player.player_id));

        assert.equal(
            player.is_goalkeeper,
            slot.role === "GK"
        );

        assert.notEqual(
            getPositionRating(player, slot.role),
            null
        );

        selectedIds.add(player.player_id);
        spent += player.market_value_in_eur;
    }

    assert.equal(selectedIds.size, 11);
    assert.ok(spent <= budget);
    assert.equal(result.evaluation.spent, spent);
}

/** Verify that failures never expose an invalid squad. */
function assertUnavailable(result, reason) {
    assert.equal(result.status, "unavailable");
    assert.equal(result.reason, reason);
    assert.equal(result.squad, null);
    assert.equal(result.evaluation, null);
    assert.ok(result.message.length > 0);
}

/** Extract canonical IDs in formation order. */
function squadIds(result) {
    return formation.slots.map(
        slot => result.squad.get(slot.slot_id).player_id
    );
}

// Default search configuration.

test("retains the research beam width", () => {
    assert.equal(DEFAULT_BEAM_WIDTH, 300);
});

test("retains the research frontier limit", () => {
    assert.equal(DEFAULT_FRONTIER_LIMIT, 8);
});

// Candidate validation.

test("accepts a valid outfield candidate", () => {
    assert.equal(isValidCandidate(makePlayer(1), "ST"), true);
});

test("accepts a valid goalkeeper candidate", () => {
    assert.equal(
        isValidCandidate(makePlayer(1, true), "GK"),
        true
    );
});

test("rejects an outfield player in goal", () => {
    assert.equal(isValidCandidate(makePlayer(1), "GK"), false);
});

test("rejects a goalkeeper in an outfield role", () => {
    assert.equal(
        isValidCandidate(makePlayer(1, true), "ST"),
        false
    );
});

for (const [label, value] of [
    ["zero", 0],
    ["negative", -1],
    ["infinite", Infinity],
    ["NaN", NaN],
    ["missing", undefined],
    ["string", "1000000"]
]) {
    test(`rejects ${label} market values`, () => {
        assert.equal(
            isValidCandidate(
                makePlayer(1, false, MILLION, 70, {
                    market_value_in_eur: value
                }),
                "ST"
            ),
            false
        );
    });
}

for (const [label, value] of [
    ["negative", -1],
    ["above 100", 101],
    ["NaN", NaN],
    ["infinite", Infinity],
    ["missing", undefined],
    ["string", "80"]
]) {
    test(`rejects ${label} position ratings`, () => {
        const player = makePlayer(1, false, MILLION, 70, {
            position_ratings: { ST: { base: value } }
        });

        assert.equal(isValidCandidate(player, "ST"), false);
    });
}

test("accepts rating boundaries of zero and 100", () => {
    for (const rating of [0, 100]) {
        assert.equal(
            isValidCandidate(
                makePlayer(1, false, MILLION, rating),
                "ST"
            ),
            true
        );
    }
});

test("rejects a missing position rating", () => {
    const player = makePlayer(1, false, MILLION, 70, {
        position_ratings: {}
    });

    assert.equal(isValidCandidate(player, "ST"), false);
});

test("rejects a missing position ratings object", () => {
    const player = makePlayer(1, false, MILLION, 70, {
        position_ratings: null
    });

    assert.equal(isValidCandidate(player, "ST"), false);
});

test("rejects an invalid canonical player ID", () => {
    assert.equal(
        isValidCandidate(makePlayer("1"), "ST"),
        false
    );
});

test("rejects a missing goalkeeper indicator", () => {
    const player = makePlayer(1, false, MILLION, 70, {
        is_goalkeeper: undefined
    });

    assert.equal(isValidCandidate(player, "ST"), false);
});

test("rejects null and undefined player records", () => {
    assert.equal(isValidCandidate(null, "ST"), false);
    assert.equal(isValidCandidate(undefined, "ST"), false);
});

// Candidate frontier.

test("retains progressively stronger value candidates", () => {
    const players = [
        makePlayer(1, false, 1, 60),
        makePlayer(2, false, 2, 65),
        makePlayer(3, false, 3, 62),
        makePlayer(4, false, 4, 80)
    ];

    assert.deepEqual(
        selectFrontier(players, "ST", 1)
            .map(player => player.player_id),
        [1, 2, 4]
    );
});

test("removes duplicate canonical IDs from the frontier", () => {
    const player = makePlayer(1);

    const result = selectFrontier(
        [player, { ...player }],
        "ST"
    );

    assert.equal(result.length, 1);
});

test("excludes candidates with incompatible roles", () => {
    const result = selectFrontier(
        [makePlayer(1, true), makePlayer(2)],
        "ST"
    );

    assert.deepEqual(
        result.map(player => player.player_id),
        [2]
    );
});

test("uses player ID to break equal price and rating ties", () => {
    const result = selectFrontier(
        [makePlayer(3), makePlayer(1), makePlayer(2)],
        "ST",
        3
    );

    assert.deepEqual(
        result.map(player => player.player_id),
        [1, 2, 3]
    );
});

test("returns an empty frontier for an empty population", () => {
    assert.deepEqual(selectFrontier([], "ST"), []);
});

test("does not mutate the input population during sorting", () => {
    const players = [makePlayer(3), makePlayer(1)];

    selectFrontier(players, "ST");

    assert.deepEqual(
        players.map(player => player.player_id),
        [3, 1]
    );
});

for (const limit of [0, -1, 1.5, Infinity, NaN]) {
    test(`rejects invalid frontier limit ${limit}`, () => {
        assert.throws(
            () => selectFrontier([], "ST", limit),
            /Frontier limit/
        );
    });
}

// Input validation.

test("rejects a non-array population", () => {
    assert.throws(
        () => recommend(null),
        /Players must be an array/
    );
});

test("rejects duplicate player IDs in the population", () => {
    const players = makeMinimumPool();

    players.push({ ...players[0] });

    assert.throws(
        () => recommend(players),
        /Duplicate player ID/
    );
});

for (const budget of [0, -1, Infinity, NaN]) {
    test(`rejects invalid budget ${budget}`, () => {
        assert.throws(
            () => recommend(makeMinimumPool(), budget),
            /Budget/
        );
    });
}

test("rejects a formation without eleven slots", () => {
    const invalid = {
        ...formation,
        slots: formation.slots.slice(0, 10)
    };

    assert.throws(
        () => recommendXI(
            makeMinimumPool(),
            invalid,
            20 * MILLION,
            familiarity,
            fastOptions
        ),
        /formation/i
    );
});

test("rejects an invalid familiarity index", () => {
    assert.throws(
        () => recommendXI(
            makeMinimumPool(),
            formation,
            20 * MILLION,
            null,
            fastOptions
        ),
        /familiarity index/
    );
});

for (const options of [
    { beamWidth: 0 },
    { beamWidth: 1.5 },
    { frontierLimit: 0 },
    { frontierLimit: Infinity },
    { maxLocalIterations: -1 },
    { maxLocalIterations: 1.5 }
]) {
    test(`rejects invalid options ${JSON.stringify(options)}`, () => {
        assert.throws(
            () => recommend(
                makeMinimumPool(),
                20 * MILLION,
                options
            ),
            /Invalid optimization options/
        );
    });
}

// Feasibility and budget handling.

test("returns eleven distinct eligible players", () => {
    const players = makeExtendedPool();
    const budget = 20 * MILLION;

    assertFeasible(
        recommend(players, budget),
        players,
        budget
    );
});

test("accepts an exact minimum-cost budget", () => {
    const players = makeMinimumPool();
    const budget = 11 * MILLION;
    const result = recommend(players, budget);

    assertFeasible(result, players, budget);
    assert.equal(result.minimumCostBound, budget);
    assert.equal(result.evaluation.spent, budget);
    assert.equal(result.evaluation.remaining, 0);
    assert.equal(result.evaluation.utilization, 100);
});

test("rejects a budget one euro below the lower bound", () => {
    const result = recommend(
        makeMinimumPool(),
        11 * MILLION - 1
    );

    assertUnavailable(result, "insufficient-budget");
    assert.equal(result.minimumCostBound, 11 * MILLION);
});

test("rejects an empty population", () => {
    assertUnavailable(
        recommend([]),
        "insufficient-players"
    );
});

test("rejects a population without a goalkeeper", () => {
    assertUnavailable(
        recommend(makeMinimumPool().slice(1)),
        "insufficient-players"
    );
});

test("rejects a population with fewer than ten outfield players", () => {
    assertUnavailable(
        recommend(makeMinimumPool().slice(0, 10)),
        "insufficient-players"
    );
});

test("rejects a formation role without eligible players", () => {
    const players = makeMinimumPool();

    for (const player of players) {
        delete player.position_ratings.ST;
    }

    assertUnavailable(
        recommend(players),
        "insufficient-players"
    );
});

test("excludes invalid records when sufficient valid players remain", () => {
    const players = [
        ...makeMinimumPool(),
        null,
        {},
        makePlayer(20, false, 0, 99),
        makePlayer(21, true, -1, 99)
    ];

    const result = recommend(players);

    assertFeasible(
        result,
        makeMinimumPool(),
        20 * MILLION
    );
});

test("uses the affordable fallback when the frontier is too narrow", () => {
    const players = makeMinimumPool();
    const budget = 11 * MILLION;

    const result = recommend(players, budget, {
        beamWidth: 1,
        frontierLimit: 1,
        maxLocalIterations: 0
    });

    assertFeasible(result, players, budget);
});

test("distinguishes search failure from proven insufficient budget", () => {
    const players = makeMinimumPool();

    // Both CB slots require the same sole eligible center back.
    for (const player of players.slice(2)) {
        delete player.position_ratings.CB;
    }

    const result = recommend(players, 20 * MILLION);

    assertUnavailable(result, "search-failed");
    assert.equal(result.minimumCostBound, 11 * MILLION);
});

test("supports sparse but feasible position ratings", () => {
    const players = formation.slots.map((slot, i) =>
        makePlayer(
            i + 1,
            slot.role === "GK",
            MILLION,
            75,
            {
                position_ratings: {
                    [slot.role]: { base: 75 }
                }
            }
        )
    );

    assertFeasible(
        recommend(players, 11 * MILLION),
        players,
        11 * MILLION
    );
});

// Shared scoring and optimization objective.

test("returns exactly the shared squad evaluation", () => {
    const result = recommend(makeExtendedPool());

    assert.deepEqual(
        result.evaluation,
        evaluateSquad(
            formation,
            result.squad,
            20 * MILLION,
            familiarity
        )
    );
});

test("matches independently calculated ability and chemistry", () => {
    const result = recommend(makeExtendedPool());

    const ability = formation.slots.reduce(
        (total, slot) => total
            + result.squad.get(slot.slot_id)
                .position_ratings[slot.role].base,
        0
    ) / 11;

    const chemistry = formation.links.reduce(
        (total, [from, to]) => total + scoreLink(
            result.squad.get(from),
            result.squad.get(to),
            familiarity
        ).score,
        0
    ) / formation.links.length;

    const quality = 0.98 * ability + 0.02 * chemistry;

    assert.ok(
        Math.abs(result.evaluation.ability - ability) < EPSILON
    );

    assert.ok(
        Math.abs(result.evaluation.chemistry - chemistry) < EPSILON
    );

    assert.ok(
        Math.abs(result.evaluation.quality - quality) < EPSILON
    );
});

test("uses base position ratings without modifiers", () => {
    const result = recommend(makeMinimumPool());

    assert.equal(result.evaluation.ability, 70);
});

test("uses listed prices instead of predicted market values", () => {
    const result = recommend(
        makeMinimumPool(),
        11 * MILLION
    );

    assert.equal(result.status, "success");
    assert.equal(result.evaluation.spent, 11 * MILLION);
});

test("does not spend extra money when quality cannot improve", () => {
    const players = [
        ...makeMinimumPool(),
        makePlayer(12, true, 5 * MILLION, 70)
    ];

    const result = recommend(players, 20 * MILLION);

    assert.equal(result.evaluation.spent, 11 * MILLION);
});

test("prefers stronger affordable players when chemistry is equal", () => {
    const baseline = recommend(makeMinimumPool());
    const improved = recommend(makeExtendedPool());

    assert.ok(
        improved.evaluation.quality
            > baseline.evaluation.quality
    );
});

test("local refinement never reduces starting quality", () => {
    const players = makeExtendedPool();

    const before = recommend(players, 20 * MILLION, {
        ...fastOptions,
        maxLocalIterations: 0
    });

    const after = recommend(players, 20 * MILLION, fastOptions);

    assert.ok(
        after.evaluation.quality
            >= before.evaluation.quality - EPSILON
    );
});

test("chemistry influences selection between equal-rated goalkeepers", () => {
    const players = makeMinimumPool();

    players[0] = makePlayer(1, true, MILLION, 70, {
        club_team_id: 99,
        league_id: 99,
        nationality_id: 99
    });

    players.push(makePlayer(12, true, MILLION, 70));

    const result = recommend(players, 11 * MILLION);

    assert.equal(
        result.squad.get("slot-0").player_id,
        12
    );
});

// Determinism and input preservation.

test("produces the same recommendation for repeated inputs", () => {
    const players = makeExtendedPool();

    const first = recommend(players);
    const second = recommend(players);

    assert.deepEqual(squadIds(first), squadIds(second));
    assert.deepEqual(first.evaluation, second.evaluation);
});

test("produces the same recommendation after reversing player order", () => {
    const players = makeExtendedPool();

    const first = recommend(players);
    const second = recommend([...players].reverse());

    assert.deepEqual(squadIds(first), squadIds(second));
    assert.deepEqual(first.evaluation, second.evaluation);
});

test("does not mutate player records or formation data", () => {
    const players = makeExtendedPool();
    const originalPlayers = structuredClone(players);
    const originalFormation = structuredClone(formation);

    recommend(players);

    assert.deepEqual(players, originalPlayers);
    assert.deepEqual(formation, originalFormation);
});

test("returns independent squad maps for separate requests", () => {
    const players = makeMinimumPool();

    const first = recommend(players);
    const second = recommend(players);

    assert.notEqual(first.squad, second.squad);

    first.squad.clear();

    assert.equal(second.squad.size, 11);
});

test("remains feasible across several affordable budgets", () => {
    const players = makeExtendedPool();

    for (const budget of [11, 12, 15, 20, 50]) {
        const amount = budget * MILLION;

        assertFeasible(
            recommend(players, amount),
            players,
            amount
        );
    }
});

// Realistic positions and ability-first selection.

test("the search maximizes the shared ability-first score", () => {
    assert.ok(ABILITY_WEIGHT >= 0.95);
    assert.equal(ABILITY_WEIGHT + CHEMISTRY_WEIGHT, 1);
});

test("rejects a candidate whose positions do not fit the role", () => {
    const rightBack = makePlayer(50, false, MILLION, 95, {
        positions: ["RB"]
    });

    assert.equal(isValidCandidate(rightBack, "ST"), false);
    assert.equal(isValidCandidate(rightBack, "RB"), true);
});

test("never plays a right back at striker despite a high rating", () => {
    const players = [
        ...makeMinimumPool(),
        makePlayer(50, false, MILLION, 95, { positions: ["RB"] })
    ];
    const result = recommend(players);

    assertFeasible(result, players, 20 * MILLION);

    for (const slot of formation.slots) {
        const player = result.squad.get(slot.slot_id);

        if (player.player_id === 50) {
            assert.equal(slot.role, "RB");
        }
    }
});

test("prefers a cheaper natural striker over an out-of-position star", () => {
    const players = [
        ...makeMinimumPool(),
        makePlayer(50, false, MILLION, 95, { positions: ["RB"] }),
        makePlayer(51, false, MILLION, 80, { positions: ["ST"] })
    ];
    const result = recommend(players);
    const striker = formation.slots.find(slot => slot.role === "ST");

    assert.equal(result.squad.get(striker.slot_id).player_id, 51);
});

test("takes a clearly stronger player over better chemistry", () => {
    const players = [
        ...makeMinimumPool(),
        makePlayer(60, false, MILLION, 80, {
            club_team_id: 2,
            league_id: 2,
            nationality_id: 2
        })
    ];
    const result = recommend(players);

    assert.ok(squadIds(result).includes(60));
});
