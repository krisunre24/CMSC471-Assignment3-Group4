/**
 * Unit tests for the budget module.
 *
 * Run with: node --test tests/test_budget.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    BUDGET_STEPS,
    DEFAULT_BUDGET,
    describeBudget,
    summarizeBudget
} from "../js/squad/budget.js";

const player = value => ({ market_value_in_eur: value });

test("offers increasing budgets that include the default", () => {
    assert.ok(BUDGET_STEPS.includes(DEFAULT_BUDGET));
    assert.deepEqual(
        BUDGET_STEPS,
        [...BUDGET_STEPS].sort((a, b) => a - b)
    );
});

test("splits an untouched budget across eleven positions", () => {
    const summary = summarizeBudget(110_000_000);

    assert.equal(summary.spent, 0);
    assert.equal(summary.openSlots, 11);
    assert.equal(summary.averagePerOpenSlot, 10_000_000);
    assert.match(describeBudget(summary), /11 positions.*€10M each/);
});

test("allows spending exactly the budget", () => {
    const summary = summarizeBudget(20_000_000, [player(20_000_000)]);

    assert.equal(summary.remaining, 0);
    assert.equal(summary.isOverBudget, false);
    assert.equal(summary.usedShare, 1);
});

test("reports how far a squad is over budget", () => {
    const summary = summarizeBudget(10_000_000, [player(12_500_000)]);

    assert.equal(summary.isOverBudget, true);
    assert.equal(summary.averagePerOpenSlot, 0);
    assert.equal(summary.usedShare, 1);
    assert.match(describeBudget(summary), /Over budget by €2.5M/);
});

test("confirms a complete squad within budget", () => {
    const summary = summarizeBudget(
        DEFAULT_BUDGET,
        Array.from({ length: 11 }, () => player(1_000_000))
    );

    assert.equal(summary.averagePerOpenSlot, null);
    assert.match(describeBudget(summary), /fits within the budget/);
});
