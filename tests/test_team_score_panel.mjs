/**
 * Unit tests for team scoring presentation helpers.
 *
 * Verifies score formatting, visual bar boundaries and squad status
 * messages independently of the browser and D3.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    formatScore,
    getScoreWidth,
    getScoreStatus
} from "../js/comparison/teamScorePanel.js";

/** Create a valid complete evaluation for status tests. */
function makeEvaluation(overrides = {}) {
    return {
        isStructurallyValid: true,
        isOverBudget: false,
        isComplete: true,
        isFeasible: true,
        filledSlots: 11,
        openSlots: 0,
        remaining: 50_000_000,
        ...overrides
    };
}

// Score formatting.

test("formatScore displays one decimal place", () => {
    assert.equal(formatScore(81.25), "81.3");
    assert.equal(formatScore(80), "80.0");
});

test("formatScore preserves zero", () => {
    assert.equal(formatScore(0), "0.0");
});

test("formatScore supports maximum ratings", () => {
    assert.equal(formatScore(100), "100.0");
});

test("formatScore supports efficiency above 100", () => {
    assert.equal(formatScore(145.67), "145.7");
});

for (const value of [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "80"
]) {
    test(`formatScore handles missing or invalid value ${value}`, () => {
        assert.equal(formatScore(value), "–");
    });
}

// Visual bar widths.

test("getScoreWidth preserves valid ratings", () => {
    assert.equal(getScoreWidth(72.5), 72.5);
});

test("getScoreWidth supports zero", () => {
    assert.equal(getScoreWidth(0), 0);
});

test("getScoreWidth supports 100", () => {
    assert.equal(getScoreWidth(100), 100);
});

test("getScoreWidth clamps negative values", () => {
    assert.equal(getScoreWidth(-10), 0);
});

test("getScoreWidth clamps values above 100", () => {
    assert.equal(getScoreWidth(150), 100);
});

for (const value of [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "80"
]) {
    test(`getScoreWidth handles invalid value ${value}`, () => {
        assert.equal(getScoreWidth(value), 0);
    });
}

// Squad status messages.

test("empty squad prompts the user to select players", () => {
    const result = getScoreStatus(makeEvaluation({
        isComplete: false,
        isFeasible: false,
        filledSlots: 0,
        openSlots: 11
    }));

    assert.equal(result.type, "neutral");
    assert.match(result.message, /select players/i);
});

test("partial squad reports remaining positions", () => {
    const result = getScoreStatus(makeEvaluation({
        isComplete: false,
        isFeasible: false,
        filledSlots: 5,
        openSlots: 6
    }));

    assert.equal(result.type, "neutral");
    assert.match(result.message, /fill 6 more positions/i);
});

test("one remaining position uses singular wording", () => {
    const result = getScoreStatus(makeEvaluation({
        isComplete: false,
        isFeasible: false,
        filledSlots: 10,
        openSlots: 1
    }));

    assert.equal(result.type, "neutral");
    assert.match(result.message, /fill 1 more position to/i);
});

test("complete feasible squad reports success", () => {
    const result = getScoreStatus(makeEvaluation());

    assert.equal(result.type, "success");
    assert.match(result.message, /complete starting XI within budget/i);
});

test("exact-budget squad reports success", () => {
    const result = getScoreStatus(makeEvaluation({
        remaining: 0
    }));

    assert.equal(result.type, "success");
});

test("over-budget squad reports the overspending amount", () => {
    const result = getScoreStatus(makeEvaluation({
        isOverBudget: true,
        isFeasible: false,
        remaining: -25_000_000
    }));

    assert.equal(result.type, "error");
    assert.match(result.message, /over budget by €25M/i);
});

test("over-budget warning takes precedence over incompleteness", () => {
    const result = getScoreStatus(makeEvaluation({
        isOverBudget: true,
        isComplete: false,
        isFeasible: false,
        filledSlots: 5,
        openSlots: 6,
        remaining: -10_000_000
    }));

    assert.equal(result.type, "error");
    assert.match(result.message, /over budget/i);
});

test("invalid assignments produce an error", () => {
    const result = getScoreStatus(makeEvaluation({
        isStructurallyValid: false,
        isFeasible: false
    }));

    assert.equal(result.type, "error");
    assert.match(result.message, /invalid assignments/i);
});

test("invalid assignments take precedence over budget warnings", () => {
    const result = getScoreStatus(makeEvaluation({
        isStructurallyValid: false,
        isOverBudget: true,
        isFeasible: false,
        remaining: -10_000_000
    }));

    assert.equal(result.type, "error");
    assert.match(result.message, /invalid assignments/i);
});

test("complete but unevaluable squad reports an error", () => {
    const result = getScoreStatus(makeEvaluation({
        isFeasible: false
    }));

    assert.equal(result.type, "error");
    assert.match(result.message, /cannot be fully evaluated/i);
});

test("status evaluation does not mutate its input", () => {
    const evaluation = makeEvaluation();
    const original = { ...evaluation };

    getScoreStatus(evaluation);

    assert.deepEqual(evaluation, original);
});

test("repeated status evaluation is deterministic", () => {
    const evaluation = makeEvaluation();

    assert.deepEqual(
        getScoreStatus(evaluation),
        getScoreStatus(evaluation)
    );
});
