/**
 * Unit tests for player market valuation analysis.
 *
 * Run: node --test tests/test_valuation_chart.mjs
 *
 * Uses deterministic fixtures without requiring generated datasets
 * or browser-specific dependencies.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    isPositiveValuation,
    hasValidValuationPair,
    getValuationComparison,
    getValuationCategory,
    getValuationCategoryStyle,
    getValuationPoints,
    getValuationDistribution,
    getValuationDomain,
    getValuationTicks,
    formatValuationGap,
    formatValuationPercentage,
    getPredictionSourceInfo,
    getValuationBars,
    getValuationInsight,
    getValuationBudgetNote,
    getValuationModelInfo
} from "../js/scouting/valuationChart.js";


// ============================================================
// TEST FIXTURES
// ============================================================

/**
 * Create a minimal player record with configurable valuations.
 */
function createPlayer(listed, predicted, overrides = {}) {
    return {
        player_id: 1,
        short_name: "Test Player",
        long_name: "Example Test Player",
        market_value_in_eur: listed,
        predicted_market_value_eur: predicted,
        prediction_source: "training_cv",
        ...overrides
    };
}


/**
 * Compare floating-point results within a numerical tolerance.
 */
function assertClose(actual, expected, tolerance = 1e-8) {
    assert.ok(
        Number.isFinite(actual) &&
        Math.abs(actual - expected) <= tolerance,
        `Expected ${actual} to be within ${tolerance} of ${expected}`
    );
}


const ABOVE_PLAYER = Object.freeze(
    createPlayer(1000000, 1500000, {
        player_id: 1
    })
);

const BELOW_PLAYER = Object.freeze(
    createPlayer(2000000, 1000000, {
        player_id: 2
    })
);

const EQUAL_PLAYER = Object.freeze(
    createPlayer(3000000, 3000000, {
        player_id: 3
    })
);

const INVALID_PLAYER = Object.freeze(
    createPlayer(1000000, null, {
        player_id: 4
    })
);

const VAN_DIJK = Object.freeze(
    createPlayer(23000000, 36581400, {
        player_id: 139208,
        short_name: "V. van Dijk",
        long_name: "Virgil van Dijk",
        prediction_source: "holdout"
    })
);

const SALAH = Object.freeze(
    createPlayer(50000000, 39481792, {
        player_id: 148455,
        short_name: "M. Salah",
        long_name: "Mohamed Salah"
    })
);

const MBAPPE = Object.freeze(
    createPlayer(180000000, 87575144, {
        player_id: 342229,
        short_name: "K. Mbappé",
        long_name: "Kylian Mbappé"
    })
);

const ALISSON = Object.freeze(
    createPlayer(20000000, 27350792, {
        player_id: 105470,
        short_name: "Alisson"
    })
);


/**
 * Create independent model metadata for each test.
 */
function createMetadata() {
    return {
        snapshot_date: "2025-09-19",
        prediction_model: {
            experiment_id: "A3",
            model_name: "XGBoost",
            configuration: "A",
            target_transformation: "log1p",
            selection_metric: "pooled_cv_mae",
            status: "provisional",
            holdout_metrics: {
                mae: 1293704.2479695235,
                rmse: 4037700.4994595144,
                r2: 0.8687282560476492
            }
        }
    };
}


const INVALID_VALUATIONS = [
    ["zero", 0],
    ["negative zero", -0],
    ["negative number", -100],
    ["null", null],
    ["undefined", undefined],
    ["NaN", NaN],
    ["positive infinity", Infinity],
    ["negative infinity", -Infinity],
    ["numeric string", "1000000"],
    ["empty string", ""],
    ["true", true],
    ["false", false],
    ["object", {}],
    ["array", [1000000]]
];


// ============================================================
// 1. POSITIVE VALUATION VALIDATION
// ============================================================

test("accepts a positive monetary valuation", () => {
    assert.equal(isPositiveValuation(1000000), true);
});

test("accepts a fractional positive valuation", () => {
    assert.equal(isPositiveValuation(0.5), true);
});

test("accepts a large finite valuation", () => {
    assert.equal(
        isPositiveValuation(Number.MAX_VALUE),
        true
    );
});

for (const [label, value] of INVALID_VALUATIONS) {
    test(`rejects ${label} as a positive valuation`, () => {
        assert.equal(isPositiveValuation(value), false);
    });
}


// ============================================================
// 2. VALUATION PAIR VALIDATION
// ============================================================

test("accepts a valid listed and predicted valuation pair", () => {
    assert.equal(hasValidValuationPair(ABOVE_PLAYER), true);
});

test("accepts equal positive valuations", () => {
    assert.equal(hasValidValuationPair(EQUAL_PLAYER), true);
});

test("rejects a missing player", () => {
    assert.equal(hasValidValuationPair(null), false);
    assert.equal(hasValidValuationPair(undefined), false);
});

test("rejects a player without valuation fields", () => {
    assert.equal(hasValidValuationPair({}), false);
});

for (const [label, value] of INVALID_VALUATIONS) {
    test(`rejects ${label} as a listed valuation`, () => {
        assert.equal(
            hasValidValuationPair(
                createPlayer(value, 1000000)
            ),
            false
        );
    });

    test(`rejects ${label} as a predicted valuation`, () => {
        assert.equal(
            hasValidValuationPair(
                createPlayer(1000000, value)
            ),
            false
        );
    });
}


// ============================================================
// 3. VALUATION COMPARISONS
// ============================================================

test("calculates a positive valuation gap", () => {
    assert.deepEqual(
        getValuationComparison(ABOVE_PLAYER),
        {
            listed: 1000000,
            predicted: 1500000,
            gap: 500000,
            percentageGap: 50,
            category: "above"
        }
    );
});

test("calculates a negative valuation gap", () => {
    assert.deepEqual(
        getValuationComparison(BELOW_PLAYER),
        {
            listed: 2000000,
            predicted: 1000000,
            gap: -1000000,
            percentageGap: -50,
            category: "below"
        }
    );
});

test("calculates an equal valuation comparison", () => {
    assert.deepEqual(
        getValuationComparison(EQUAL_PLAYER),
        {
            listed: 3000000,
            predicted: 3000000,
            gap: 0,
            percentageGap: 0,
            category: "equal"
        }
    );
});

test("calculates percentage differences relative to listed value", () => {
    const result = getValuationComparison(
        createPlayer(2000000, 3000000)
    );

    assert.equal(result.percentageGap, 50);
});

test("supports percentage increases greater than 100 percent", () => {
    const result = getValuationComparison(
        createPlayer(1000000, 4000000)
    );

    assert.equal(result.percentageGap, 300);
});

test("recalculates gaps instead of trusting stored values", () => {
    const player = createPlayer(1000000, 1500000, {
        valuation_gap_eur: -999999
    });

    assert.equal(
        getValuationComparison(player).gap,
        500000
    );
});

test("preserves fractional monetary differences", () => {
    const result = getValuationComparison(
        createPlayer(100.25, 150.75)
    );

    assert.equal(result.gap, 50.5);
});

test("returns null for an unavailable valuation pair", () => {
    assert.equal(
        getValuationComparison(INVALID_PLAYER),
        null
    );
});

test("returns null for a missing player comparison", () => {
    assert.equal(getValuationComparison(null), null);
});

test("rejects a non-finite calculated percentage", () => {
    const player = createPlayer(
        Number.MIN_VALUE,
        Number.MAX_VALUE
    );

    assert.equal(getValuationComparison(player), null);
});

test("does not mutate the original player during comparison", () => {
    const player = createPlayer(1000000, 1500000);
    const original = structuredClone(player);

    getValuationComparison(player);

    assert.deepEqual(player, original);
});


// ============================================================
// 4. REALISTIC PLAYER VALUATION EXAMPLES
// ============================================================

const REAL_PLAYER_CASES = [
    {
        player: VAN_DIJK,
        gap: 13581400,
        percentage: 59.04956521739131,
        category: "above",
        formattedGap: "+€13.58M",
        formattedPercentage: "+59.05%"
    },
    {
        player: SALAH,
        gap: -10518208,
        percentage: -21.036416,
        category: "below",
        formattedGap: "−€10.52M",
        formattedPercentage: "−21.04%"
    },
    {
        player: MBAPPE,
        gap: -92424856,
        percentage: -51.34714222222222,
        category: "below",
        formattedGap: "−€92.42M",
        formattedPercentage: "−51.35%"
    },
    {
        player: ALISSON,
        gap: 7350792,
        percentage: 36.75396,
        category: "above",
        formattedGap: "+€7.35M",
        formattedPercentage: "+36.75%"
    }
];

for (const example of REAL_PLAYER_CASES) {
    const name = example.player.short_name;

    test(`calculates ${name}'s exact valuation gap`, () => {
        const result = getValuationComparison(
            example.player
        );

        assert.equal(result.gap, example.gap);
    });

    test(`calculates ${name}'s percentage difference`, () => {
        const result = getValuationComparison(
            example.player
        );

        assertClose(
            result.percentageGap,
            example.percentage
        );
    });

    test(`classifies ${name}'s valuation direction`, () => {
        assert.equal(
            getValuationComparison(example.player).category,
            example.category
        );
    });

    test(`formats ${name}'s monetary difference`, () => {
        assert.equal(
            formatValuationGap(example.gap),
            example.formattedGap
        );
    });

    test(`formats ${name}'s percentage difference`, () => {
        assert.equal(
            formatValuationPercentage(example.percentage),
            example.formattedPercentage
        );
    });
}


// ============================================================
// 5. VALUATION CATEGORIES AND VISUAL ENCODINGS
// ============================================================

test("classifies positive gaps as above", () => {
    assert.equal(getValuationCategory(100), "above");
});

test("classifies negative gaps as below", () => {
    assert.equal(getValuationCategory(-100), "below");
});

test("classifies zero gaps as equal", () => {
    assert.equal(getValuationCategory(0), "equal");
});

test("classifies negative zero as equal", () => {
    assert.equal(getValuationCategory(-0), "equal");
});

const INVALID_NUMBERS = [
    ["null", null],
    ["undefined", undefined],
    ["NaN", NaN],
    ["positive infinity", Infinity],
    ["negative infinity", -Infinity],
    ["numeric string", "100"],
    ["boolean", true]
];

for (const [label, value] of INVALID_NUMBERS) {
    test(`rejects ${label} as a valuation gap category`, () => {
        assert.equal(getValuationCategory(value), null);
    });
}

test("uses green for predictions above listed valuations", () => {
    assert.deepEqual(
        getValuationCategoryStyle("above"),
        {
            label: "Predicted above listed",
            color: "#64d9a0"
        }
    );
});

test("uses blue for predictions below listed valuations", () => {
    assert.deepEqual(
        getValuationCategoryStyle("below"),
        {
            label: "Predicted below listed",
            color: "#72a7e9"
        }
    );
});

test("uses gray for equal valuations", () => {
    assert.deepEqual(
        getValuationCategoryStyle("equal"),
        {
            label: "Equal valuation",
            color: "#a6b7c7"
        }
    );
});

test("rejects unsupported valuation categories", () => {
    assert.equal(
        getValuationCategoryStyle("unknown"),
        null
    );
});

test("rejects inherited category property names", () => {
    assert.equal(
        getValuationCategoryStyle("constructor"),
        null
    );

    assert.equal(
        getValuationCategoryStyle("__proto__"),
        null
    );
});

test("returns independent category style objects", () => {
    const style = getValuationCategoryStyle("above");

    style.color = "red";

    assert.equal(
        getValuationCategoryStyle("above").color,
        "#64d9a0"
    );
});


// ============================================================
// 6. SCATTERPLOT POINT PREPARATION
// ============================================================

test("prepares one point for each valid player", () => {
    const points = getValuationPoints([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ]);

    assert.equal(points.length, 3);
});

test("excludes players with unavailable valuations", () => {
    const points = getValuationPoints([
        ABOVE_PLAYER,
        INVALID_PLAYER,
        BELOW_PLAYER
    ]);

    assert.equal(points.length, 2);
});

test("preserves the original player reference", () => {
    const points = getValuationPoints([ABOVE_PLAYER]);

    assert.equal(points[0].player, ABOVE_PLAYER);
});

test("includes the calculated comparison in each point", () => {
    const [point] = getValuationPoints([ABOVE_PLAYER]);

    assert.equal(point.listed, 1000000);
    assert.equal(point.predicted, 1500000);
    assert.equal(point.gap, 500000);
    assert.equal(point.percentageGap, 50);
    assert.equal(point.category, "above");
});

test("preserves the order of valid players", () => {
    const points = getValuationPoints([
        BELOW_PLAYER,
        INVALID_PLAYER,
        EQUAL_PLAYER,
        ABOVE_PLAYER
    ]);

    assert.deepEqual(
        points.map(point => point.player.player_id),
        [2, 3, 1]
    );
});

test("returns no points for an empty dataset", () => {
    assert.deepEqual(getValuationPoints([]), []);
});

test("returns no points for an invalid dataset", () => {
    assert.deepEqual(getValuationPoints(null), []);
    assert.deepEqual(getValuationPoints({}), []);
    assert.deepEqual(getValuationPoints("players"), []);
});

test("returns no points when every valuation is invalid", () => {
    assert.deepEqual(
        getValuationPoints([
            INVALID_PLAYER,
            null,
            createPlayer(0, 1000000)
        ]),
        []
    );
});

test("does not mutate the original player population", () => {
    const players = [
        createPlayer(1000000, 1500000),
        createPlayer(2000000, 1000000)
    ];

    const original = structuredClone(players);

    getValuationPoints(players);

    assert.deepEqual(players, original);
});


// ============================================================
// 7. VALUATION DISTRIBUTION
// ============================================================

test("counts all three valuation categories correctly", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ]);

    assert.equal(result.total, 3);
    assert.equal(result.above, 1);
    assert.equal(result.below, 1);
    assert.equal(result.equal, 1);
    assert.equal(result.unavailable, 0);
});

test("calculates category percentages correctly", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ]);

    assert.equal(result.abovePercentage, 50);
    assert.equal(result.belowPercentage, 25);
    assert.equal(result.equalPercentage, 25);
});

test("uses valid valuation pairs as the percentage denominator", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        INVALID_PLAYER
    ]);

    assert.equal(result.total, 2);
    assert.equal(result.unavailable, 1);
    assert.equal(result.abovePercentage, 50);
    assert.equal(result.belowPercentage, 50);
});

test("counts unavailable valuation records separately", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        INVALID_PLAYER,
        null,
        createPlayer(0, 1000000)
    ]);

    assert.equal(result.total, 1);
    assert.equal(result.unavailable, 3);
});

test("valid category counts sum to the plotted population", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER,
        INVALID_PLAYER
    ]);

    assert.equal(
        result.above + result.below + result.equal,
        result.total
    );
});

test("valid category percentages sum to 100 percent", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ]);

    assertClose(
        result.abovePercentage +
        result.belowPercentage +
        result.equalPercentage,
        100
    );
});

test("handles a population entirely above listed valuations", () => {
    const result = getValuationDistribution([
        ABOVE_PLAYER
    ]);

    assert.equal(result.abovePercentage, 100);
    assert.equal(result.belowPercentage, 0);
    assert.equal(result.equalPercentage, 0);
});

test("handles a population entirely below listed valuations", () => {
    const result = getValuationDistribution([
        BELOW_PLAYER
    ]);

    assert.equal(result.belowPercentage, 100);
});

test("handles a population entirely equal to listed valuations", () => {
    const result = getValuationDistribution([
        EQUAL_PLAYER
    ]);

    assert.equal(result.equalPercentage, 100);
});

test("returns zero counts and percentages for an empty population", () => {
    assert.deepEqual(
        getValuationDistribution([]),
        {
            total: 0,
            above: 0,
            below: 0,
            equal: 0,
            unavailable: 0,
            abovePercentage: 0,
            belowPercentage: 0,
            equalPercentage: 0
        }
    );
});

test("handles populations containing only unavailable valuations", () => {
    const result = getValuationDistribution([
        INVALID_PLAYER,
        null
    ]);

    assert.equal(result.total, 0);
    assert.equal(result.unavailable, 2);
    assert.equal(result.abovePercentage, 0);
    assert.equal(result.belowPercentage, 0);
    assert.equal(result.equalPercentage, 0);
});

test("handles a missing population", () => {
    assert.deepEqual(
        getValuationDistribution(null),
        getValuationDistribution([])
    );
});

test("does not mutate the original distribution population", () => {
    const players = [
        createPlayer(1000000, 1500000),
        createPlayer(2000000, 1000000)
    ];

    const original = structuredClone(players);

    getValuationDistribution(players);

    assert.deepEqual(players, original);
});


// ============================================================
// 8. SHARED LOGARITHMIC DOMAIN
// ============================================================

test("uses both listed and predicted valuations for domain bounds", () => {
    const domain = getValuationDomain([
        createPlayer(1000000, 500000),
        createPlayer(2000000, 5000000)
    ]);

    assertClose(domain[0], 500000 / 1.2);
    assertClose(domain[1], 5000000 * 1.2);
});

test("adds proportional padding below the minimum", () => {
    const domain = getValuationDomain([ABOVE_PLAYER]);

    assertClose(domain[0], 1000000 / 1.2);
});

test("adds proportional padding above the maximum", () => {
    const domain = getValuationDomain([ABOVE_PLAYER]);

    assertClose(domain[1], 1500000 * 1.2);
});

test("supports a population with identical valuations", () => {
    const domain = getValuationDomain([EQUAL_PLAYER]);

    assert.ok(domain[0] < 3000000);
    assert.ok(domain[1] > 3000000);
});

test("ignores unavailable valuation pairs when calculating bounds", () => {
    assert.deepEqual(
        getValuationDomain([
            ABOVE_PLAYER,
            INVALID_PLAYER
        ]),
        getValuationDomain([ABOVE_PLAYER])
    );
});

test("produces positive and increasing logarithmic bounds", () => {
    const [minimum, maximum] = getValuationDomain([
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ]);

    assert.ok(minimum > 0);
    assert.ok(maximum > minimum);
    assert.ok(Number.isFinite(minimum));
    assert.ok(Number.isFinite(maximum));
});

test("contains every valid listed and predicted valuation", () => {
    const players = [
        VAN_DIJK,
        SALAH,
        MBAPPE,
        ALISSON
    ];

    const [minimum, maximum] = getValuationDomain(players);

    for (const player of players) {
        assert.ok(player.market_value_in_eur >= minimum);
        assert.ok(player.market_value_in_eur <= maximum);

        assert.ok(
            player.predicted_market_value_eur >= minimum
        );

        assert.ok(
            player.predicted_market_value_eur <= maximum
        );
    }
});

test("returns null for an empty domain population", () => {
    assert.equal(getValuationDomain([]), null);
});

test("returns null for a missing domain population", () => {
    assert.equal(getValuationDomain(null), null);
});

test("returns null when no valid valuation pairs exist", () => {
    assert.equal(
        getValuationDomain([INVALID_PLAYER]),
        null
    );
});

test("rejects non-finite padded domain bounds", () => {
    const player = createPlayer(
        Number.MAX_VALUE,
        Number.MAX_VALUE
    );

    assert.equal(getValuationDomain([player]), null);
});

test("does not depend on player ordering", () => {
    const players = [
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER
    ];

    assert.deepEqual(
        getValuationDomain(players),
        getValuationDomain([...players].reverse())
    );
});


// ============================================================
// 9. LOGARITHMIC AXIS TICKS
// ============================================================

test("generates powers of ten and intermediate ticks", () => {
    assert.deepEqual(
        getValuationTicks([10000, 100000]),
        [10000, 20000, 50000, 100000]
    );
});

test("includes ticks at valid domain boundaries", () => {
    assert.deepEqual(
        getValuationTicks([20000, 50000]),
        [20000, 50000]
    );
});

test("excludes ticks outside the supplied domain", () => {
    assert.deepEqual(
        getValuationTicks([15000, 80000]),
        [20000, 50000]
    );
});

test("reduces tick density across a wide monetary range", () => {
    assert.deepEqual(
        getValuationTicks([10000, 200000000]),
        [
            10000,
            100000,
            1000000,
            10000000,
            100000000
        ]
    );
});

test("produces the expected ticks for the current dataset domain", () => {
    assert.deepEqual(
        getValuationTicks([
            8333.333333333334,
            240000000
        ]),
        [
            10000,
            100000,
            1000000,
            10000000,
            100000000
        ]
    );
});

test("returns positive ticks in ascending order", () => {
    const ticks = getValuationTicks([1000, 1000000]);

    for (let index = 0; index < ticks.length; index++) {
        assert.ok(ticks[index] > 0);

        if (index > 0) {
            assert.ok(ticks[index] > ticks[index - 1]);
        }
    }
});

test("does not produce duplicate ticks", () => {
    const ticks = getValuationTicks([1000, 1000000]);

    assert.equal(
        new Set(ticks).size,
        ticks.length
    );
});

test("handles a narrow domain without conventional ticks", () => {
    assert.deepEqual(
        getValuationTicks([11000, 12000]),
        []
    );
});

const INVALID_DOMAINS = [
    ["null", null],
    ["undefined", undefined],
    ["empty array", []],
    ["single bound", [10000]],
    ["three bounds", [10000, 20000, 30000]],
    ["zero lower bound", [0, 10000]],
    ["negative lower bound", [-100, 10000]],
    ["equal bounds", [10000, 10000]],
    ["reversed bounds", [100000, 10000]],
    ["infinite bound", [10000, Infinity]],
    ["NaN bound", [NaN, 10000]],
    ["string bound", ["10000", 100000]]
];

for (const [label, domain] of INVALID_DOMAINS) {
    test(`rejects ${label} as a logarithmic domain`, () => {
        assert.deepEqual(getValuationTicks(domain), []);
    });
}


// ============================================================
// 10. SIGNED MONETARY FORMATTING
// ============================================================

test("formats a positive monetary gap with a plus sign", () => {
    assert.equal(
        formatValuationGap(1500000),
        "+€1.5M"
    );
});

test("formats a negative monetary gap with a Unicode minus sign", () => {
    assert.equal(
        formatValuationGap(-1500000),
        "−€1.5M"
    );
});

test("formats monetary gaps in thousands", () => {
    assert.equal(
        formatValuationGap(250000),
        "+€250K"
    );
});

test("formats zero without a directional sign", () => {
    assert.equal(formatValuationGap(0), "€0");
});

test("formats negative zero as zero", () => {
    assert.equal(formatValuationGap(-0), "€0");
});

for (const [label, value] of INVALID_NUMBERS) {
    test(`formats ${label} monetary gap as Unknown`, () => {
        assert.equal(
            formatValuationGap(value),
            "Unknown"
        );
    });
}


// ============================================================
// 11. SIGNED PERCENTAGE FORMATTING
// ============================================================

test("formats positive percentages with a plus sign", () => {
    assert.equal(
        formatValuationPercentage(50),
        "+50%"
    );
});

test("formats negative percentages with a Unicode minus sign", () => {
    assert.equal(
        formatValuationPercentage(-50),
        "−50%"
    );
});

test("rounds percentages to two decimal places", () => {
    assert.equal(
        formatValuationPercentage(12.3456),
        "+12.35%"
    );
});

test("does not add unnecessary trailing decimal zeros", () => {
    assert.equal(
        formatValuationPercentage(12.5),
        "+12.5%"
    );
});

test("formats zero percentage without a directional sign", () => {
    assert.equal(
        formatValuationPercentage(0),
        "0%"
    );
});

test("formats negative zero percentage as zero", () => {
    assert.equal(
        formatValuationPercentage(-0),
        "0%"
    );
});

test("preserves the direction of very small positive percentages", () => {
    assert.equal(
        formatValuationPercentage(0.001),
        "+<0.01%"
    );
});

test("preserves the direction of very small negative percentages", () => {
    assert.equal(
        formatValuationPercentage(-0.001),
        "−<0.01%"
    );
});

test("formats the positive small-percentage boundary correctly", () => {
    assert.equal(
        formatValuationPercentage(0.01),
        "+0.01%"
    );
});

test("formats the negative small-percentage boundary correctly", () => {
    assert.equal(
        formatValuationPercentage(-0.01),
        "−0.01%"
    );
});

test("formats large percentages with grouping separators", () => {
    assert.equal(
        formatValuationPercentage(1250.5),
        "+1,250.5%"
    );
});

for (const [label, value] of INVALID_NUMBERS) {
    test(`formats ${label} percentage as Unknown`, () => {
        assert.equal(
            formatValuationPercentage(value),
            "Unknown"
        );
    });
}


// ============================================================
// 12. PREDICTION SOURCE INFORMATION
// ============================================================

test("identifies cross-validation predictions", () => {
    const source = getPredictionSourceInfo("training_cv");

    assert.equal(
        source.label,
        "Cross-validation prediction"
    );
});

test("explains exclusion from the corresponding training fold", () => {
    const source = getPredictionSourceInfo("training_cv");

    assert.match(
        source.description,
        /without their record/
    );
});

test("discloses that cross-validation informed model selection", () => {
    const source = getPredictionSourceInfo("training_cv");

    assert.match(
        source.description,
        /informed model selection/
    );
});

test("identifies held-out test predictions", () => {
    const source = getPredictionSourceInfo("holdout");

    assert.equal(
        source.label,
        "Held-out test prediction"
    );
});

test("explains held-out evaluation rather than model training", () => {
    const source = getPredictionSourceInfo("holdout");

    assert.match(
        source.description,
        /held-out evaluation/
    );

    assert.match(
        source.description,
        /rather than model training/
    );
});

test("handles an unsupported prediction source", () => {
    assert.equal(
        getPredictionSourceInfo("unknown").label,
        "Unknown prediction source"
    );
});

test("handles a missing prediction source", () => {
    assert.equal(
        getPredictionSourceInfo(null).label,
        "Unknown prediction source"
    );

    assert.equal(
        getPredictionSourceInfo(undefined).label,
        "Unknown prediction source"
    );
});

test("rejects inherited prediction source property names", () => {
    assert.equal(
        getPredictionSourceInfo("constructor").label,
        "Unknown prediction source"
    );
});

test("returns independent prediction source information", () => {
    const source = getPredictionSourceInfo("holdout");

    source.label = "Modified";

    assert.equal(
        getPredictionSourceInfo("holdout").label,
        "Held-out test prediction"
    );
});


// ============================================================
// 13. INDIVIDUAL VALUATION BARS
// ============================================================

test("returns two monetary comparison bars", () => {
    assert.equal(
        getValuationBars(ABOVE_PLAYER).length,
        2
    );
});

test("preserves listed and predicted bar order", () => {
    const bars = getValuationBars(ABOVE_PLAYER);

    assert.deepEqual(
        bars.map(bar => bar.key),
        ["listed", "predicted"]
    );
});

test("uses descriptive monetary comparison labels", () => {
    const bars = getValuationBars(ABOVE_PLAYER);

    assert.deepEqual(
        bars.map(bar => bar.label),
        [
            "Listed valuation",
            "Model-predicted valuation"
        ]
    );
});

test("preserves the exact monetary bar values", () => {
    const bars = getValuationBars(ABOVE_PLAYER);

    assert.equal(bars[0].value, 1000000);
    assert.equal(bars[1].value, 1500000);
});

test("scales the larger predicted valuation to 100 percent", () => {
    const bars = getValuationBars(ABOVE_PLAYER);

    assertClose(bars[0].percentage, 100 / 1.5);
    assert.equal(bars[1].percentage, 100);
});

test("scales the larger listed valuation to 100 percent", () => {
    const bars = getValuationBars(BELOW_PLAYER);

    assert.equal(bars[0].percentage, 100);
    assert.equal(bars[1].percentage, 50);
});

test("uses equal bar lengths for equal valuations", () => {
    const bars = getValuationBars(EQUAL_PLAYER);

    assert.equal(bars[0].percentage, 100);
    assert.equal(bars[1].percentage, 100);
});

test("calculates Van Dijk's proportional monetary bars", () => {
    const bars = getValuationBars(VAN_DIJK);

    assertClose(
        bars[0].percentage,
        62.873482152131956
    );

    assert.equal(bars[1].percentage, 100);
});

test("calculates Mbappe's proportional monetary bars", () => {
    const bars = getValuationBars(MBAPPE);

    assert.equal(bars[0].percentage, 100);

    assertClose(
        bars[1].percentage,
        48.65285777777778
    );
});

test("keeps every bar percentage within the valid range", () => {
    for (const player of [
        ABOVE_PLAYER,
        BELOW_PLAYER,
        EQUAL_PLAYER,
        VAN_DIJK,
        SALAH,
        MBAPPE,
        ALISSON
    ]) {
        for (const bar of getValuationBars(player)) {
            assert.ok(bar.percentage >= 0);
            assert.ok(bar.percentage <= 100);
        }
    }
});

test("returns no bars for unavailable valuations", () => {
    assert.deepEqual(
        getValuationBars(INVALID_PLAYER),
        []
    );
});

test("returns no bars for a missing player", () => {
    assert.deepEqual(getValuationBars(null), []);
});

test("does not mutate the original player when preparing bars", () => {
    const player = createPlayer(1000000, 1500000);
    const original = structuredClone(player);

    getValuationBars(player);

    assert.deepEqual(player, original);
});


// ============================================================
// 14. EDUCATIONAL VALUATION INSIGHTS
// ============================================================

test("explains a prediction above the listed valuation", () => {
    const insight = getValuationInsight(ABOVE_PLAYER);

    assert.match(insight, /higher than the listed valuation/);
    assert.match(insight, /€500K/);
    assert.match(insight, /\+50%/);
});

test("explains a prediction below the listed valuation", () => {
    const insight = getValuationInsight(BELOW_PLAYER);

    assert.match(insight, /lower than the listed valuation/);
    assert.match(insight, /€1M/);
    assert.match(insight, /−50%/);
});

test("explains agreement between equal valuations", () => {
    const insight = getValuationInsight(EQUAL_PLAYER);

    assert.match(insight, /matches the listed valuation/);
});

test("does not establish undervaluation from a positive gap", () => {
    const insight = getValuationInsight(ABOVE_PLAYER);

    assert.match(
        insight,
        /does not establish that the player is undervalued/
    );
});

test("does not establish overpricing from a negative gap", () => {
    const insight = getValuationInsight(BELOW_PLAYER);

    assert.match(
        insight,
        /does not establish that the player is overpriced/
    );
});

test("acknowledges missing factors and model limitations", () => {
    const insight = getValuationInsight(BELOW_PLAYER);

    assert.match(insight, /limitations in the model/);
    assert.match(insight, /not captured by its input features/);
});

test("does not interpret equal valuations as proof of accuracy", () => {
    const insight = getValuationInsight(EQUAL_PLAYER);

    assert.match(
        insight,
        /does not establish that the valuation is accurate/
    );
});

test("does not declare an equal-valuation player the best signing", () => {
    const insight = getValuationInsight(EQUAL_PLAYER);

    assert.match(
        insight,
        /does not establish.*best signing/
    );
});

test("uses the player's short name when available", () => {
    const insight = getValuationInsight(VAN_DIJK);

    assert.ok(insight.includes("V. van Dijk"));
});

test("uses the full name when the short name is unavailable", () => {
    const player = createPlayer(1000000, 1500000, {
        short_name: null,
        long_name: "Example Full Name"
    });

    assert.ok(
        getValuationInsight(player).includes(
            "Example Full Name"
        )
    );
});

test("handles players without either name", () => {
    const player = createPlayer(1000000, 1500000, {
        short_name: null,
        long_name: null
    });

    assert.match(
        getValuationInsight(player),
        /This player/
    );
});

test("returns no insight for unavailable valuations", () => {
    assert.equal(
        getValuationInsight(INVALID_PLAYER),
        null
    );
});

test("returns no insight for a missing player", () => {
    assert.equal(getValuationInsight(null), null);
});

test("does not mutate players when generating insight", () => {
    const player = createPlayer(1000000, 1500000);
    const original = structuredClone(player);

    getValuationInsight(player);

    assert.deepEqual(player, original);
});


// ============================================================
// 15. SQUAD BUDGET EXPLANATIONS
// ============================================================

test("uses listed valuation as the squad budget cost", () => {
    const note = getValuationBudgetNote(VAN_DIJK);

    assert.match(note, /listed valuation of €23M/);
});

test("does not use a higher predicted valuation as budget cost", () => {
    const note = getValuationBudgetNote(VAN_DIJK);

    assert.ok(!note.includes("€36.58M"));
});

test("does not use a lower predicted valuation as budget cost", () => {
    const note = getValuationBudgetNote(MBAPPE);

    assert.match(note, /listed valuation of €180M/);
    assert.ok(!note.includes("€87.58M"));
});

test("explicitly distinguishes listed and predicted valuations", () => {
    const note = getValuationBudgetNote(ABOVE_PLAYER);

    assert.match(
        note,
        /not the model-predicted valuation/
    );
});

test("provides budget information even without a model prediction", () => {
    const note = getValuationBudgetNote(INVALID_PLAYER);

    assert.match(note, /listed valuation of €1M/);
});

test("returns no budget explanation for a missing player", () => {
    assert.equal(getValuationBudgetNote(null), null);
});

for (const [label, value] of INVALID_VALUATIONS) {
    test(`rejects ${label} as a squad budget valuation`, () => {
        assert.equal(
            getValuationBudgetNote(
                createPlayer(value, 1000000)
            ),
            null
        );
    });
}


// ============================================================
// 16. MODEL METADATA AND EVALUATION METRICS
// ============================================================

test("extracts the current model experiment identifier", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.experimentId, "A3");
});

test("extracts the model name dynamically", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.modelName, "XGBoost");
});

test("describes configuration A correctly", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(
        info.configuration,
        "FC26 player attributes"
    );
});

test("describes configuration B correctly", () => {
    const metadata = createMetadata();

    metadata.prediction_model.configuration = "B";

    assert.equal(
        getValuationModelInfo(metadata).configuration,
        "FC26 attributes and historical performance"
    );
});

test("supports a different model without hardcoded experiment names", () => {
    const metadata = createMetadata();

    metadata.prediction_model.experiment_id = "B2";
    metadata.prediction_model.model_name = "Random Forest";
    metadata.prediction_model.configuration = "B";

    const info = getValuationModelInfo(metadata);

    assert.equal(info.experimentId, "B2");
    assert.equal(info.modelName, "Random Forest");
});

test("extracts the target transformation", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.targetTransformation, "log1p");
});

test("extracts the model selection metric", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.selectionMetric, "pooled_cv_mae");
});

test("extracts the provisional model status", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.status, "provisional");
});

test("supports an updated model status", () => {
    const metadata = createMetadata();

    metadata.prediction_model.status = "final";

    assert.equal(
        getValuationModelInfo(metadata).status,
        "final"
    );
});

test("extracts the dataset snapshot date", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.equal(info.snapshotDate, "2025-09-19");
});

test("preserves exact held-out evaluation metrics", () => {
    const info = getValuationModelInfo(createMetadata());

    assert.deepEqual(
        info.metrics,
        {
            mae: 1293704.2479695235,
            rmse: 4037700.4994595144,
            r2: 0.8687282560476492
        }
    );
});

test("preserves valid zero evaluation metrics", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics = {
        mae: 0,
        rmse: 0,
        r2: 0
    };

    assert.deepEqual(
        getValuationModelInfo(metadata).metrics,
        {
            mae: 0,
            rmse: 0,
            r2: 0
        }
    );
});

test("accepts a perfect R-squared value", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics.r2 = 1;

    assert.equal(
        getValuationModelInfo(metadata).metrics.r2,
        1
    );
});

test("preserves valid negative R-squared values", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics.r2 = -0.5;

    assert.equal(
        getValuationModelInfo(metadata).metrics.r2,
        -0.5
    );
});

test("preserves R-squared values below negative one", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics.r2 = -2;

    assert.equal(
        getValuationModelInfo(metadata).metrics.r2,
        -2
    );
});

test("rejects R-squared values greater than one", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics.r2 = 1.1;

    assert.equal(
        getValuationModelInfo(metadata).metrics.r2,
        null
    );
});

test("rejects negative monetary error metrics", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics.mae = -100;
    metadata.prediction_model.holdout_metrics.rmse = -200;

    const info = getValuationModelInfo(metadata);

    assert.equal(info.metrics.mae, null);
    assert.equal(info.metrics.rmse, null);
});

for (const [label, value] of INVALID_NUMBERS) {
    test(`rejects ${label} as an evaluation metric`, () => {
        const metadata = createMetadata();

        metadata.prediction_model.holdout_metrics = {
            mae: value,
            rmse: value,
            r2: value
        };

        assert.deepEqual(
            getValuationModelInfo(metadata).metrics,
            {
                mae: null,
                rmse: null,
                r2: null
            }
        );
    });
}

test("handles unavailable held-out evaluation metrics", () => {
    const metadata = createMetadata();

    delete metadata.prediction_model.holdout_metrics;

    assert.deepEqual(
        getValuationModelInfo(metadata).metrics,
        {
            mae: null,
            rmse: null,
            r2: null
        }
    );
});

test("handles partially available evaluation metrics", () => {
    const metadata = createMetadata();

    metadata.prediction_model.holdout_metrics = {
        mae: 1000000
    };

    assert.deepEqual(
        getValuationModelInfo(metadata).metrics,
        {
            mae: 1000000,
            rmse: null,
            r2: null
        }
    );
});

test("handles an unknown model configuration", () => {
    const metadata = createMetadata();

    metadata.prediction_model.configuration = "C";

    assert.equal(
        getValuationModelInfo(metadata).configuration,
        "Model configuration unavailable"
    );
});

test("rejects inherited configuration property names", () => {
    const metadata = createMetadata();

    metadata.prediction_model.configuration = "constructor";

    assert.equal(
        getValuationModelInfo(metadata).configuration,
        "Model configuration unavailable"
    );
});

test("provides fallback labels for incomplete model metadata", () => {
    const info = getValuationModelInfo({
        prediction_model: {}
    });

    assert.deepEqual(info, {
        experimentId: "Unknown",
        modelName: "Unknown model",
        configuration: "Model configuration unavailable",
        targetTransformation: "Unknown",
        selectionMetric: "Unknown",
        status: "Unknown",
        snapshotDate: null,
        metrics: {
            mae: null,
            rmse: null,
            r2: null
        }
    });
});

test("returns null when prediction metadata is missing", () => {
    assert.equal(
        getValuationModelInfo({}),
        null
    );
});

test("returns null when all metadata is missing", () => {
    assert.equal(getValuationModelInfo(null), null);
    assert.equal(getValuationModelInfo(undefined), null);
});

test("rejects primitive prediction model metadata", () => {
    assert.equal(
        getValuationModelInfo({
            prediction_model: "XGBoost"
        }),
        null
    );

    assert.equal(
        getValuationModelInfo({
            prediction_model: 123
        }),
        null
    );
});

test("does not mutate original model metadata", () => {
    const metadata = createMetadata();
    const original = structuredClone(metadata);

    getValuationModelInfo(metadata);

    assert.deepEqual(metadata, original);
});