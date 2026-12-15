/**
 * Unit tests for explanatory comparison presentation helpers.
 *
 * Run with: node --test tests/test_team_comparison_panel.mjs
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    formatComparisonNumber,
    formatSignedContribution,
    getComparisonBarWidth,
    buildRatingRows,
    buildContributionRows,
    getContributionDomain,
    getContributionGeometry,
    buildSpendingRows,
    buildFinancialRows
} from "../js/comparison/teamComparisonPanel.js";

/** Create a predictable comparison for presentation tests. */
function makeComparison() {
    return {
        formationId: "4-3-3",
        budget: 200_000_000,

        user: {
            quality: 76.2,
            ability: 84,
            chemistry: 32,
            spent: 195_000_000,
            remaining: 5_000_000,
            utilization: 97.5,
            efficiency: 76.2 / 1.95
        },

        recommended: {
            quality: 80.8,
            ability: 82,
            chemistry: 74,
            spent: 177_500_000,
            remaining: 22_500_000,
            utilization: 88.75,
            efficiency: 80.8 / 1.775
        },

        contributions: {
            ability: -1.7,
            chemistry: 6.3,
            total: 4.6
        }
    };
}

/** Compare floating-point geometry with a small tolerance. */
function assertClose(actual, expected) {
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `Expected ${expected}, received ${actual}`
    );
}

const INVALID_VALUES = [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "80"
];

// Quantitative value formatting.

test("comparison numbers display two decimal places", () => {
    assert.equal(formatComparisonNumber(76.2), "76.20");
    assert.equal(formatComparisonNumber(84), "84.00");
});

test("comparison formatting preserves zero", () => {
    assert.equal(formatComparisonNumber(0), "0.00");
});

test("comparison formatting supports maximum ratings", () => {
    assert.equal(formatComparisonNumber(100), "100.00");
});

test("comparison formatting supports efficiency above 100", () => {
    assert.equal(formatComparisonNumber(145.678), "145.68");
});

test("comparison formatting supports negative values", () => {
    assert.equal(formatComparisonNumber(-4.6), "-4.60");
});

for (const value of INVALID_VALUES) {
    test(`comparison formatting handles invalid value ${value}`, () => {
        assert.equal(formatComparisonNumber(value), "\u2013");
    });
}

// Signed contribution formatting.

test("positive contribution includes an explicit plus sign", () => {
    assert.equal(formatSignedContribution(6.3), "+6.30");
});

test("negative contribution includes a minus sign", () => {
    assert.equal(formatSignedContribution(-1.7), "\u22121.70");
});

test("zero contribution has no positive or negative sign", () => {
    assert.equal(formatSignedContribution(0), "0.00");
    assert.equal(formatSignedContribution(-0), "0.00");
});

test("tiny positive contribution is not displayed as zero", () => {
    assert.equal(formatSignedContribution(0.001), "+<0.01");
});

test("tiny negative contribution is not displayed as zero", () => {
    assert.equal(
        formatSignedContribution(-0.001),
        "\u2212<0.01"
    );
});

test("contribution of exactly one hundredth is formatted normally", () => {
    assert.equal(formatSignedContribution(0.01), "+0.01");
    assert.equal(formatSignedContribution(-0.01), "\u22120.01");
});

for (const value of INVALID_VALUES) {
    test(`signed contribution handles invalid value ${value}`, () => {
        assert.equal(formatSignedContribution(value), "\u2013");
    });
}

// Bounded rating and spending bar widths.

test("bar width preserves valid quantitative values", () => {
    assert.equal(getComparisonBarWidth(84), 84);
    assert.equal(getComparisonBarWidth(97.5), 97.5);
});

test("bar width supports zero", () => {
    assert.equal(getComparisonBarWidth(0), 0);
});

test("bar width supports 100", () => {
    assert.equal(getComparisonBarWidth(100), 100);
});

test("bar width clamps values above 100", () => {
    assert.equal(getComparisonBarWidth(150), 100);
});

test("bar width clamps negative values", () => {
    assert.equal(getComparisonBarWidth(-10), 0);
});

for (const value of INVALID_VALUES) {
    test(`bar width handles invalid value ${value}`, () => {
        assert.equal(getComparisonBarWidth(value), 0);
    });
}

// Paired rating visualization data.

test("rating rows contain the three bounded scoring metrics", () => {
    const rows = buildRatingRows(makeComparison());

    assert.deepEqual(
        rows.map(row => row.key),
        ["quality", "ability", "chemistry"]
    );
});

test("each rating row contains both teams", () => {
    const rows = buildRatingRows(makeComparison());

    for (const row of rows) {
        assert.equal(row.teams.length, 2);

        assert.deepEqual(
            row.teams.map(team => team.key),
            ["user", "recommended"]
        );
    }
});

test("rating rows preserve overall quality values", () => {
    const rows = buildRatingRows(makeComparison());

    assert.equal(rows[0].teams[0].value, 76.2);
    assert.equal(rows[0].teams[1].value, 80.8);
});

test("rating rows preserve position-adjusted ability values", () => {
    const rows = buildRatingRows(makeComparison());

    assert.equal(rows[1].teams[0].value, 84);
    assert.equal(rows[1].teams[1].value, 82);
});

test("rating rows preserve chemistry values", () => {
    const rows = buildRatingRows(makeComparison());

    assert.equal(rows[2].teams[0].value, 32);
    assert.equal(rows[2].teams[1].value, 74);
});

test("rating rows use consistent team identity classes", () => {
    const rows = buildRatingRows(makeComparison());

    for (const row of rows) {
        assert.equal(
            row.teams[0].className,
            "comparison-user"
        );

        assert.equal(
            row.teams[1].className,
            "comparison-recommended"
        );
    }
});

test("rating rows use readable team labels", () => {
    const rows = buildRatingRows(makeComparison());

    for (const row of rows) {
        assert.equal(row.teams[0].label, "Your XI");
        assert.equal(row.teams[1].label, "Recommended XI");
    }
});

test("rating rows preserve zero-valued scores", () => {
    const comparison = makeComparison();
    comparison.user.chemistry = 0;

    const rows = buildRatingRows(comparison);

    assert.equal(rows[2].teams[0].value, 0);
});

test("rating data preparation does not mutate its input", () => {
    const comparison = makeComparison();
    const original = structuredClone(comparison);

    buildRatingRows(comparison);

    assert.deepEqual(comparison, original);
});

// Weighted contribution visualization data.

test("contribution rows contain ability, chemistry and total", () => {
    const rows = buildContributionRows(makeComparison());

    assert.deepEqual(
        rows.map(row => row.key),
        ["ability", "chemistry", "total"]
    );
});

test("contribution rows preserve signed values", () => {
    const rows = buildContributionRows(makeComparison());

    assert.equal(rows[0].value, -1.7);
    assert.equal(rows[1].value, 6.3);
    assert.equal(rows[2].value, 4.6);
});

test("contribution rows preserve zero", () => {
    const comparison = makeComparison();
    comparison.contributions.total = 0;

    const rows = buildContributionRows(comparison);

    assert.equal(rows[2].value, 0);
});

test("contribution data preparation does not mutate its input", () => {
    const comparison = makeComparison();
    const original = structuredClone(comparison);

    buildContributionRows(comparison);

    assert.deepEqual(comparison, original);
});

// Shared symmetric contribution domain.

test("contribution domain covers the largest absolute value", () => {
    const rows = buildContributionRows(makeComparison());

    assert.equal(getContributionDomain(rows), 10);
});

test("contribution domain considers negative magnitudes", () => {
    assert.equal(
        getContributionDomain([
            { value: -16 },
            { value: 2 }
        ]),
        20
    );
});

test("contribution domain has a minimum magnitude of five", () => {
    assert.equal(
        getContributionDomain([{ value: 0.01 }]),
        5
    );
});

test("zero contributions retain a usable domain", () => {
    assert.equal(
        getContributionDomain([{ value: 0 }]),
        5
    );
});

test("empty contribution data retains a usable domain", () => {
    assert.equal(getContributionDomain([]), 5);
});

test("exact domain multiples are not unnecessarily expanded", () => {
    assert.equal(
        getContributionDomain([{ value: 15 }]),
        15
    );
});

test("domain expands when a value exceeds the current boundary", () => {
    assert.equal(
        getContributionDomain([{ value: 15.01 }]),
        20
    );
});

test("domain ignores invalid contribution values", () => {
    assert.equal(
        getContributionDomain([
            { value: NaN },
            { value: Infinity },
            { value: null },
            { value: 6 }
        ]),
        10
    );
});

test("domain supports the maximum theoretical quality difference", () => {
    assert.equal(
        getContributionDomain([{ value: 100 }]),
        100
    );
});

// Diverging contribution bar geometry.

test("positive contributions extend right from zero", () => {
    const geometry = getContributionGeometry(6.3, 10);

    assert.equal(geometry.left, 50);
    assertClose(geometry.width, 31.5);
});

test("negative contributions extend left toward zero", () => {
    const geometry = getContributionGeometry(-1.7, 10);

    assertClose(geometry.left, 41.5);
    assertClose(geometry.width, 8.5);
});

test("negative contribution ends exactly at zero", () => {
    const geometry = getContributionGeometry(-6.3, 10);

    assertClose(geometry.left + geometry.width, 50);
});

test("equal absolute contributions have equal widths", () => {
    const positive = getContributionGeometry(4, 10);
    const negative = getContributionGeometry(-4, 10);

    assertClose(positive.width, negative.width);
});

test("zero contribution has no visible width", () => {
    assert.deepEqual(
        getContributionGeometry(0, 10),
        { left: 50, width: 0 }
    );
});

test("maximum positive contribution fills the right half", () => {
    assert.deepEqual(
        getContributionGeometry(10, 10),
        { left: 50, width: 50 }
    );
});

test("maximum negative contribution fills the left half", () => {
    assert.deepEqual(
        getContributionGeometry(-10, 10),
        { left: 0, width: 50 }
    );
});

test("positive out-of-domain values cannot overflow the track", () => {
    assert.deepEqual(
        getContributionGeometry(20, 10),
        { left: 50, width: 50 }
    );
});

test("negative out-of-domain values cannot overflow the track", () => {
    assert.deepEqual(
        getContributionGeometry(-20, 10),
        { left: 0, width: 50 }
    );
});

test("tiny meaningful contributions retain nonzero geometry", () => {
    const geometry = getContributionGeometry(0.001, 5);

    assert.ok(geometry.width > 0);
});

for (const value of INVALID_VALUES) {
    test(`geometry handles invalid contribution ${value}`, () => {
        assert.deepEqual(
            getContributionGeometry(value, 10),
            { left: 50, width: 0 }
        );
    });
}

for (const domain of [0, -10, ...INVALID_VALUES]) {
    test(`geometry handles invalid domain ${domain}`, () => {
        assert.deepEqual(
            getContributionGeometry(5, domain),
            { left: 50, width: 0 }
        );
    });
}

// Budget-relative spending visualization.

test("spending rows contain both teams in consistent order", () => {
    const rows = buildSpendingRows(makeComparison());

    assert.deepEqual(
        rows.map(row => row.key),
        ["user", "recommended"]
    );
});

test("spending rows preserve listed spending values", () => {
    const rows = buildSpendingRows(makeComparison());

    assert.equal(rows[0].spent, 195_000_000);
    assert.equal(rows[1].spent, 177_500_000);
});

test("both spending bars share the same budget", () => {
    const rows = buildSpendingRows(makeComparison());

    assert.equal(rows[0].budget, 200_000_000);
    assert.equal(rows[1].budget, 200_000_000);
});

test("spending rows preserve utilization percentages", () => {
    const rows = buildSpendingRows(makeComparison());

    assert.equal(rows[0].utilization, 97.5);
    assert.equal(rows[1].utilization, 88.75);
});

test("spending rows use consistent team identity classes", () => {
    const rows = buildSpendingRows(makeComparison());

    assert.equal(rows[0].className, "comparison-user");
    assert.equal(rows[1].className, "comparison-recommended");
});

test("exact-budget spending produces a full-width bar", () => {
    const comparison = makeComparison();

    comparison.user.spent = comparison.budget;
    comparison.user.utilization = 100;

    const rows = buildSpendingRows(comparison);

    assert.equal(getComparisonBarWidth(rows[0].utilization), 100);
});

test("spending data preparation does not mutate its input", () => {
    const comparison = makeComparison();
    const original = structuredClone(comparison);

    buildSpendingRows(comparison);

    assert.deepEqual(comparison, original);
});

// Financial comparison table.

test("financial table contains four distinct metrics", () => {
    const rows = buildFinancialRows(makeComparison());

    assert.deepEqual(
        rows.map(row => row.key),
        ["spent", "remaining", "utilization", "efficiency"]
    );
});

test("financial table formats both spending values", () => {
    const rows = buildFinancialRows(makeComparison());

    assert.equal(rows[0].user, "\u20ac195M");
    assert.equal(rows[0].recommended, "\u20ac177.5M");
});

test("financial table formats remaining budgets", () => {
    const rows = buildFinancialRows(makeComparison());

    assert.equal(rows[1].user, "\u20ac5M");
    assert.equal(rows[1].recommended, "\u20ac22.5M");
});

test("financial table displays utilization as percentages", () => {
    const rows = buildFinancialRows(makeComparison());

    assert.equal(rows[2].user, "97.50%");
    assert.equal(rows[2].recommended, "88.75%");
});

test("financial table displays efficiency without percentage units", () => {
    const rows = buildFinancialRows(makeComparison());

    assert.equal(rows[3].user, "39.08");
    assert.equal(rows[3].recommended, "45.52");
});

test("financial table preserves zero remaining budget", () => {
    const comparison = makeComparison();
    comparison.user.remaining = 0;

    const rows = buildFinancialRows(comparison);

    assert.equal(rows[1].user, "\u20ac0");
});

test("financial table does not cap efficiency at 100", () => {
    const comparison = makeComparison();
    comparison.user.efficiency = 145.678;

    const rows = buildFinancialRows(comparison);

    assert.equal(rows[3].user, "145.68");
});

test("financial table preparation does not mutate its input", () => {
    const comparison = makeComparison();
    const original = structuredClone(comparison);

    buildFinancialRows(comparison);

    assert.deepEqual(comparison, original);
});

test("all presentation helpers produce deterministic data", () => {
    const comparison = makeComparison();

    for (const buildRows of [
        buildRatingRows,
        buildContributionRows,
        buildSpendingRows,
        buildFinancialRows
    ]) {
        assert.deepEqual(
            buildRows(comparison),
            buildRows(comparison)
        );
    }
});