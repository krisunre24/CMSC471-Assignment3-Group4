/**
 * Unit tests for shared team scoring and budget efficiency.
 *
 * Run with: node --test tests/test_team_score.mjs
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    ABILITY_WEIGHT,
    CHEMISTRY_WEIGHT,
    EFFICIENCY_COST_UNIT,
    getPositionRating,
    isEligibleForRole,
    isSuitableForRole,
    calculateTeamAbility,
    calculateTeamQuality,
    calculateBudgetEfficiency,
    calculateBudgetUtilization,
    evaluateSquad
} from "../js/comparison/teamScore.js";

import {
    createFamiliarityIndex,
    scoreSquad
} from "../js/squad/chemistry.js";

import { summarizeBudget } from "../js/squad/budget.js";

const BUDGET = 200_000_000;

const formation = {
    id: "4-3-3",
    slots: [
        { slot_id: "GK", role: "GK" },
        { slot_id: "LB", role: "LB" },
        { slot_id: "LCB", role: "CB" },
        { slot_id: "RCB", role: "CB" },
        { slot_id: "RB", role: "RB" },
        { slot_id: "CDM", role: "CDM" },
        { slot_id: "LCM", role: "CM" },
        { slot_id: "RCM", role: "CM" },
        { slot_id: "LW", role: "LW" },
        { slot_id: "ST", role: "ST" },
        { slot_id: "RW", role: "RW" }
    ],
    links: [
        ["GK", "LCB"],
        ["GK", "RCB"],
        ["LB", "LCB"],
        ["LCB", "RCB"],
        ["RCB", "RB"],
        ["LCB", "CDM"],
        ["RCB", "CDM"],
        ["LB", "LCM"],
        ["RB", "RCM"],
        ["CDM", "LCM"],
        ["CDM", "RCM"],
        ["LCM", "RCM"],
        ["LCM", "LW"],
        ["LCM", "ST"],
        ["RCM", "ST"],
        ["RCM", "RW"],
        ["LW", "ST"],
        ["ST", "RW"]
    ]
};

/** Create a synthetic player with predictable ratings and cost. */
function makePlayer(id, role, overrides = {}) {
    return {
        player_id: id,
        short_name: `Player ${id}`,
        overall: 90,
        positions: [role],
        is_goalkeeper: role === "GK",
        market_value_in_eur: 10_000_000,
        predicted_market_value_eur: 50_000_000,
        club_team_id: 1,
        league_id: 1,
        nationality_id: 1,
        position_ratings: {
            [role]: {
                base: 80,
                modifier: 3,
                raw: "80+3"
            }
        },
        ...overrides
    };
}

/** Create eleven distinct players in their assigned roles. */
function makeSquad() {
    return new Map(
        formation.slots.map((slot, index) => [
            slot.slot_id,
            makePlayer(index + 1, slot.role)
        ])
    );
}

/** Create an index with known coverage but no shared starts. */
function makeIndex() {
    return createFamiliarityIndex({
        players_with_starts: Array.from(
            { length: 11 },
            (_, index) => index + 1
        ),
        pairs: [],
        full_familiarity_starts: 20
    });
}

/** Compare floating-point calculations with a small tolerance. */
function assertClose(actual, expected) {
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `Expected ${expected}, received ${actual}`
    );
}

// Scoring constants and mathematical calculations.

test("scoring weights sum to one", () => {
    assert.equal(ABILITY_WEIGHT, 0.98);
    assert.equal(CHEMISTRY_WEIGHT, 0.02);
    assert.equal(ABILITY_WEIGHT + CHEMISTRY_WEIGHT, 1);
    assert.equal(EFFICIENCY_COST_UNIT, 100_000_000);
});

test("quality combines ability and chemistry", () => {
    assertClose(calculateTeamQuality(85, 60), 84.5);
});

test("quality supports minimum and maximum ratings", () => {
    assert.equal(calculateTeamQuality(0, 0), 0);
    assert.equal(calculateTeamQuality(100, 100), 100);
});

test("ability has greater influence than chemistry", () => {
    const baseline = calculateTeamQuality(70, 50);

    assertClose(
        calculateTeamQuality(80, 50) - baseline,
        9.8
    );

    assertClose(
        calculateTeamQuality(70, 60) - baseline,
        0.2
    );
});

for (const invalid of [null, undefined, NaN, Infinity, -1, 101, "80"]) {
    test(`quality rejects invalid rating ${String(invalid)}`, () => {
        assert.equal(calculateTeamQuality(invalid, 50), null);
        assert.equal(calculateTeamQuality(80, invalid), null);
    });
}

test("efficiency uses quality points per 100 million euros", () => {
    assert.equal(
        calculateBudgetEfficiency(80, 100_000_000),
        80
    );

    assert.equal(
        calculateBudgetEfficiency(80, 200_000_000),
        40
    );
});

test("efficiency can exceed 100", () => {
    assert.equal(
        calculateBudgetEfficiency(80, 25_000_000),
        320
    );
});

test("zero quality produces zero efficiency", () => {
    assert.equal(
        calculateBudgetEfficiency(0, 100_000_000),
        0
    );
});

for (const invalid of [0, -1, null, undefined, NaN, Infinity, "100"]) {
    test(`efficiency rejects invalid cost ${String(invalid)}`, () => {
        assert.equal(
            calculateBudgetEfficiency(80, invalid),
            null
        );
    });
}

test("efficiency rejects missing or invalid quality", () => {
    for (const invalid of [null, -1, 101, NaN]) {
        assert.equal(
            calculateBudgetEfficiency(invalid, 100_000_000),
            null
        );
    }
});

test("utilization supports empty, exact and exceeded budgets", () => {
    assert.equal(calculateBudgetUtilization(0, BUDGET), 0);

    assert.equal(
        calculateBudgetUtilization(150_000_000, BUDGET),
        75
    );

    assert.equal(
        calculateBudgetUtilization(BUDGET, BUDGET),
        100
    );

    assert.equal(
        calculateBudgetUtilization(250_000_000, BUDGET),
        125
    );
});

for (const invalid of [0, -1, null, undefined, NaN, Infinity]) {
    test(`utilization rejects invalid budget ${String(invalid)}`, () => {
        assert.equal(
            calculateBudgetUtilization(100, invalid),
            null
        );
    });
}

test("utilization rejects invalid spending", () => {
    for (const invalid of [-1, null, undefined, NaN, Infinity]) {
        assert.equal(
            calculateBudgetUtilization(invalid, BUDGET),
            null
        );
    }
});

// Position ratings and role eligibility.

test("position rating uses base rather than overall or modifier", () => {
    const player = makePlayer(1, "ST");

    assert.equal(getPositionRating(player, "ST"), 80);
});

test("missing position rating returns null", () => {
    assert.equal(
        getPositionRating(makePlayer(1, "ST"), "CB"),
        null
    );

    assert.equal(getPositionRating(null, "ST"), null);
});

for (const invalid of [null, undefined, -1, 101, NaN, Infinity, "80"]) {
    test(`position rating rejects ${String(invalid)}`, () => {
        const player = makePlayer(1, "ST", {
            position_ratings: {
                ST: { base: invalid }
            }
        });

        assert.equal(getPositionRating(player, "ST"), null);
    });
}

test("position rating accepts zero and 100", () => {
    for (const base of [0, 100]) {
        const player = makePlayer(1, "ST", {
            position_ratings: { ST: { base } }
        });

        assert.equal(getPositionRating(player, "ST"), base);
    }
});

test("goalkeepers are eligible only for goalkeeper slots", () => {
    const player = makePlayer(1, "GK");

    assert.equal(isEligibleForRole(player, "GK"), true);
    assert.equal(isEligibleForRole(player, "ST"), false);
});

test("outfield players may play any outfield role", () => {
    const player = makePlayer(1, "ST");

    assert.equal(isEligibleForRole(player, "ST"), true);
    assert.equal(isEligibleForRole(player, "CB"), true);
    assert.equal(isEligibleForRole(player, "GK"), false);
});

test("missing goalkeeper classification is invalid", () => {
    assert.equal(isEligibleForRole({}, "ST"), false);
    assert.equal(isEligibleForRole(null, "GK"), false);
});

test("ability uses the assigned role rather than the slot ID", () => {
    const squad = new Map([
        ["LCB", makePlayer(1, "CB")]
    ]);

    assert.equal(calculateTeamAbility(formation, squad), 80);
});

test("ability averages occupied positions only", () => {
    const squad = new Map([
        ["ST", makePlayer(1, "ST")],
        ["LCB", makePlayer(2, "CB", {
            position_ratings: { CB: { base: 60 } }
        })]
    ]);

    assert.equal(calculateTeamAbility(formation, squad), 70);
});

test("empty squad has no ability score", () => {
    assert.equal(
        calculateTeamAbility(formation, new Map()),
        null
    );
});

test("ability rejects an ineligible assignment", () => {
    const squad = new Map([
        ["GK", makePlayer(1, "ST")]
    ]);

    assert.equal(calculateTeamAbility(formation, squad), null);
});

test("ability rejects a missing assigned-position rating", () => {
    const squad = new Map([
        ["ST", makePlayer(1, "CB")]
    ]);

    assert.equal(calculateTeamAbility(formation, squad), null);
});

// Complete, partial and empty squad evaluation.

test("empty squad reports no quality or efficiency", () => {
    const result = evaluateSquad(
        formation, new Map(), BUDGET, makeIndex()
    );

    assert.equal(result.filledSlots, 0);
    assert.equal(result.openSlots, 11);
    assert.equal(result.ability, null);
    assert.equal(result.chemistry, null);
    assert.equal(result.quality, null);
    assert.equal(result.efficiency, null);
    assert.equal(result.spent, 0);
    assert.equal(result.remaining, BUDGET);
    assert.equal(result.utilization, 0);
    assert.equal(result.isComplete, false);
    assert.equal(result.isFeasible, false);
    assert.equal(result.isStructurallyValid, true);
});

test("single-player squad reports ability but no chemistry", () => {
    const squad = new Map([
        ["ST", makePlayer(1, "ST")]
    ]);

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.filledSlots, 1);
    assert.equal(result.openSlots, 10);
    assert.equal(result.ability, 80);
    assert.equal(result.chemistry, null);
    assert.equal(result.quality, null);
    assert.equal(result.efficiency, null);
    assert.equal(result.isFeasible, false);
});

test("partial squad reports available neighboring chemistry", () => {
    const squad = new Map([
        ["LCB", makePlayer(1, "CB")],
        ["RCB", makePlayer(2, "CB")]
    ]);

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.ability, 80);
    assert.equal(result.chemistry, 50);
    assert.equal(result.filledLinks, 1);
    assert.equal(result.quality, null);
    assert.equal(result.efficiency, null);
});

test("complete squad receives all scoring metrics", () => {
    const result = evaluateSquad(
        formation, makeSquad(), BUDGET, makeIndex()
    );

    assert.equal(result.formationId, "4-3-3");
    assert.equal(result.filledSlots, 11);
    assert.equal(result.openSlots, 0);
    assert.equal(result.ability, 80);
    assert.equal(result.chemistry, 50);
    assertClose(result.quality, 79.4);
    assertClose(result.efficiency, 79.4 / 1.1);
    assert.equal(result.spent, 110_000_000);
    assert.equal(result.remaining, 90_000_000);
    assertClose(result.utilization, 55);
    assert.equal(result.filledLinks, formation.links.length);
    assert.equal(result.possibleLinks, formation.links.length);
    assert.equal(result.unknownHistoryLinks, 0);
    assert.equal(result.isComplete, true);
    assert.equal(result.isStructurallyValid, true);
    assert.equal(result.isFeasible, true);
    assert.deepEqual(result.issues, []);
});

test("exact-budget squad is feasible", () => {
    const result = evaluateSquad(
        formation, makeSquad(), 110_000_000, makeIndex()
    );

    assert.equal(result.remaining, 0);
    assert.equal(result.utilization, 100);
    assert.equal(result.isOverBudget, false);
    assert.equal(result.isFeasible, true);
});

test("over-budget squad retains scores but is not feasible", () => {
    const result = evaluateSquad(
        formation, makeSquad(), 100_000_000, makeIndex()
    );

    assert.equal(result.isOverBudget, true);
    assert.equal(result.isFeasible, false);
    assert.equal(result.remaining, -10_000_000);
    assertClose(result.utilization, 110);
    assertClose(result.quality, 79.4);
    assert.ok(result.efficiency > 0);
});

test("changing budget does not change quality or efficiency", () => {
    const squad = makeSquad();

    const first = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    const second = evaluateSquad(
        formation, squad, 500_000_000, makeIndex()
    );

    assert.equal(first.quality, second.quality);
    assert.equal(first.efficiency, second.efficiency);
    assert.notEqual(first.utilization, second.utilization);
});

test("removing a player removes complete-team scores", () => {
    const squad = makeSquad();
    squad.delete("ST");

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.filledSlots, 10);
    assert.equal(result.ability, 80);
    assert.equal(result.quality, null);
    assert.equal(result.efficiency, null);
    assert.equal(result.isFeasible, false);
});

// Chemistry and budget consistency.

test("chemistry agrees with the existing squad chemistry module", () => {
    const squad = makeSquad();
    const index = makeIndex();

    const result = evaluateSquad(
        formation, squad, BUDGET, index
    );

    const expected = scoreSquad(formation, squad, index);

    assert.equal(result.chemistry, expected.teamScore);
    assert.equal(result.filledLinks, expected.links.length);
});

test("shared starts increase chemistry and team quality", () => {
    const squad = makeSquad();

    const familiarIndex = createFamiliarityIndex({
        players_with_starts: Array.from(
            { length: 11 },
            (_, index) => index + 1
        ),
        pairs: [[1, 3, 20]],
        full_familiarity_starts: 20
    });

    const baseline = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    const familiar = evaluateSquad(
        formation, squad, BUDGET, familiarIndex
    );

    assertClose(
        familiar.chemistry,
        50 + 50 / formation.links.length
    );

    assert.ok(familiar.quality > baseline.quality);
});

test("unknown history is counted without inventing shared starts", () => {
    const result = evaluateSquad(
        formation,
        makeSquad(),
        BUDGET,
        createFamiliarityIndex({})
    );

    assert.equal(
        result.unknownHistoryLinks,
        formation.links.length
    );

    assert.equal(result.chemistry, 50);
    assert.equal(result.isFeasible, true);
});

test("zero chemistry is a valid score", () => {
    const squad = makeSquad();

    for (const player of squad.values()) {
        player.club_team_id = player.player_id;
        player.league_id = player.player_id;
        player.nationality_id = player.player_id;
    }

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.chemistry, 0);
    assertClose(result.quality, 78.4);
    assert.equal(result.isFeasible, true);
});

test("budget totals agree with the existing budget module", () => {
    const squad = makeSquad();

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    const expected = summarizeBudget(
        BUDGET, [...squad.values()]
    );

    assert.equal(result.spent, expected.spent);
    assert.equal(result.remaining, expected.remaining);
    assert.equal(result.isOverBudget, expected.isOverBudget);
});

test("spending uses listed rather than predicted market values", () => {
    const result = evaluateSquad(
        formation, makeSquad(), BUDGET, makeIndex()
    );

    assert.equal(result.spent, 110_000_000);
    assert.notEqual(result.spent, 550_000_000);
});

// Invalid squads and malformed inputs.

test("duplicate player IDs invalidate a squad", () => {
    const squad = makeSquad();

    squad.set("RW", makePlayer(
        squad.get("ST").player_id, "RW"
    ));

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.isFeasible, false);
    assert.equal(result.quality, null);
    assert.equal(result.efficiency, null);
    assert.ok(result.issues.some(
        issue => issue.includes("Duplicate player")
    ));
});

test("unknown slot invalidates a squad", () => {
    const squad = makeSquad();
    squad.set("UNKNOWN", makePlayer(99, "ST"));

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.isFeasible, false);
    assert.ok(result.issues.some(
        issue => issue.includes("Unknown formation slot")
    ));
});

test("goalkeeper assigned to outfield invalidates squad", () => {
    const squad = makeSquad();
    squad.set("ST", makePlayer(99, "GK"));

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.quality, null);
});

test("outfield player assigned to goal invalidates squad", () => {
    const squad = makeSquad();
    squad.set("GK", makePlayer(99, "ST"));

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.isFeasible, false);
});

test("missing position rating invalidates squad", () => {
    const squad = makeSquad();
    squad.get("ST").position_ratings = {};

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.ability, null);
    assert.equal(result.quality, null);
});

for (const invalid of [0, -1, null, undefined, NaN, Infinity, "100"]) {
    test(`invalid market value ${String(invalid)} invalidates squad`, () => {
        const squad = makeSquad();
        squad.get("ST").market_value_in_eur = invalid;

        const result = evaluateSquad(
            formation, squad, BUDGET, makeIndex()
        );

        assert.equal(result.isStructurallyValid, false);
        assert.equal(result.isFeasible, false);
        assert.equal(result.spent, null);
        assert.equal(result.quality, null);
    });
}

test("invalid player identity invalidates squad", () => {
    const squad = makeSquad();
    squad.get("ST").player_id = "invalid";

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
});

test("null player invalidates squad without crashing", () => {
    const squad = makeSquad();
    squad.set("ST", null);

    const result = evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.equal(result.isStructurallyValid, false);
    assert.equal(result.isFeasible, false);
});

test("non-Map squad is rejected", () => {
    assert.throws(
        () => evaluateSquad(
            formation, [], BUDGET, makeIndex()
        ),
        /Squad must be a Map/
    );
});

for (const invalid of [0, -1, null, NaN, Infinity]) {
    test(`evaluateSquad rejects invalid budget ${String(invalid)}`, () => {
        assert.throws(
            () => evaluateSquad(
                formation, makeSquad(), invalid, makeIndex()
            ),
            /Budget must be/
        );
    });
}

test("invalid familiarity index is rejected", () => {
    assert.throws(
        () => evaluateSquad(
            formation, makeSquad(), BUDGET, {}
        ),
        /Invalid chemistry familiarity index/
    );
});

test("formation with fewer than eleven slots is rejected", () => {
    const invalid = {
        ...formation,
        slots: formation.slots.slice(0, 10)
    };

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Invalid starting XI formation/
    );
});

test("duplicate formation slot is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.slots[1].slot_id = invalid.slots[0].slot_id;

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Invalid or duplicate formation slot/
    );
});

test("formation without a goalkeeper is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.slots[0].role = "CB";

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /one goalkeeper/
    );
});

test("formation with two goalkeepers is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.slots[1].role = "GK";

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /one goalkeeper/
    );
});

test("formation with unknown chemistry endpoint is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.links.push(["ST", "UNKNOWN"]);

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Invalid formation chemistry link/
    );
});

test("self-referencing chemistry link is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.links.push(["ST", "ST"]);

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Invalid formation chemistry link/
    );
});

test("reversed duplicate chemistry link is rejected", () => {
    const invalid = structuredClone(formation);
    invalid.links.push(["LCB", "GK"]);

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Duplicate formation chemistry link/
    );
});

test("formation without chemistry links is rejected", () => {
    const invalid = {
        ...formation,
        links: []
    };

    assert.throws(
        () => evaluateSquad(
            invalid, makeSquad(), BUDGET, makeIndex()
        ),
        /Invalid starting XI formation/
    );
});

test("evaluation does not mutate its input squad or formation", () => {
    const squad = makeSquad();
    const originalSquad = structuredClone(squad);
    const originalFormation = structuredClone(formation);

    evaluateSquad(
        formation, squad, BUDGET, makeIndex()
    );

    assert.deepEqual(squad, originalSquad);
    assert.deepEqual(formation, originalFormation);
});

test("repeated evaluation produces identical results", () => {
    const squad = makeSquad();
    const index = makeIndex();

    assert.deepEqual(
        evaluateSquad(formation, squad, BUDGET, index),
        evaluateSquad(formation, squad, BUDGET, index)
    );
});

// Realistic position fit used by the recommended XI.

test("a right back does not suit striker or the left side", () => {
    const rightBack = { positions: ["RB"] };

    assert.equal(isSuitableForRole(rightBack, "RB"), true);
    assert.equal(isSuitableForRole(rightBack, "RWB"), true);
    assert.equal(isSuitableForRole(rightBack, "ST"), false);
    assert.equal(isSuitableForRole(rightBack, "LB"), false);
    assert.equal(isSuitableForRole(rightBack, "CAM"), false);
});

test("neighbouring positions are allowed", () => {
    assert.equal(isSuitableForRole({ positions: ["CM"] }, "CDM"), true);
    assert.equal(isSuitableForRole({ positions: ["CDM"] }, "CM"), true);
    assert.equal(isSuitableForRole({ positions: ["LM"] }, "LW"), true);
    assert.equal(isSuitableForRole({ positions: ["LB"] }, "LWB"), true);
    assert.equal(isSuitableForRole({ positions: ["LW"] }, "ST"), false);
});

test("any listed position can qualify a player", () => {
    const winger = { positions: ["LW", "ST"] };

    assert.equal(isSuitableForRole(winger, "ST"), true);
    assert.equal(isSuitableForRole(winger, "RW"), false);
});

test("players without position data are not restricted", () => {
    assert.equal(isSuitableForRole({}, "ST"), true);
    assert.equal(isSuitableForRole({ positions: [] }, "ST"), true);
});

test("a role outside the table must match exactly", () => {
    assert.equal(isSuitableForRole({ positions: ["SW"] }, "SW"), true);
    assert.equal(isSuitableForRole({ positions: ["CB"] }, "SW"), false);
});

test("manual squads may still use players out of position", () => {
    assert.equal(
        isEligibleForRole({ is_goalkeeper: false, positions: ["RB"] }, "ST"),
        true
    );
});
