/**
 * Unit tests for explanatory team comparison.
 *
 * Run with: node --test tests/test_team_comparison.mjs
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
    getComparisonStatus,
    calculateMetricDifferences,
    calculateQualityContributions,
    getQualityOutcome,
    compareTeams,
    explainQualityOutcome,
    explainQualityTradeoff,
    explainFinancialTradeoff,
    explainBudgetEfficiency,
    explainChemistryCoverage,
    buildComparisonInsights
} from "../js/comparison/teamComparison.js";

import {
    calculateTeamQuality,
    calculateBudgetEfficiency,
    calculateBudgetUtilization
} from "../js/comparison/teamScore.js";

const BUDGET = 200_000_000;
const FORMATION_ID = "4-3-3";

/** Create a predictable evaluation using the shared scoring rules. */
function makeEvaluation(
    ability = 84,
    chemistry = 32,
    spent = 195_000_000,
    overrides = {}
) {
    const quality = calculateTeamQuality(ability, chemistry);

    return {
        formationId: FORMATION_ID,
        budget: BUDGET,
        filledSlots: 11,
        openSlots: 0,
        isComplete: true,
        isStructurallyValid: true,
        isOverBudget: false,
        isFeasible: true,
        issues: [],
        ability,
        chemistry,
        quality,
        spent,
        remaining: BUDGET - spent,
        efficiency: calculateBudgetEfficiency(quality, spent),
        utilization: calculateBudgetUtilization(spent, BUDGET),
        filledLinks: 18,
        possibleLinks: 18,
        unknownHistoryLinks: 0,
        ...overrides
    };
}

/** Wrap an evaluation in the recommendation controller's format. */
function makeRecommendation(
    evaluation = makeEvaluation(86, 74, 177_500_000),
    overrides = {}
) {
    return {
        formation: { id: FORMATION_ID },
        budget: BUDGET,
        evaluation,
        ...overrides
    };
}

/** Create a valid comparison for mathematical and explanation tests. */
function makeComparison(
    user = makeEvaluation(),
    recommended = makeEvaluation(86, 74, 177_500_000)
) {
    const result = compareTeams(
        user,
        makeRecommendation(recommended)
    );

    assert.equal(result.ready, true);

    return result.comparison;
}

/** Compare floating-point values without rounding intermediate results. */
function assertClose(actual, expected) {
    assert.ok(
        Math.abs(actual - expected) < 1e-9,
        `Expected ${expected}, received ${actual}`
    );
}

/** Verify that unavailable comparisons never expose comparison data. */
function assertUnavailable(user, recommendation, reason) {
    const result = compareTeams(user, recommendation);

    assert.equal(result.ready, false);
    assert.equal(result.reason, reason);
    assert.equal(result.comparison, null);
    assert.ok(result.message.length > 0);
}

// Comparison eligibility.

test("two feasible squads under identical constraints can be compared", () => {
    const result = getComparisonStatus(
        makeEvaluation(),
        makeRecommendation()
    );

    assert.equal(result.ready, true);
    assert.equal(result.reason, null);
});

test("missing user evaluation prevents comparison", () => {
    assertUnavailable(
        null,
        makeRecommendation(),
        "missing-user-evaluation"
    );
});

test("structurally invalid user squad prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(84, 32, 195_000_000, {
            isStructurallyValid: false
        }),
        makeRecommendation(),
        "invalid-user-squad"
    );
});

test("over-budget user squad prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(84, 32, 210_000_000, {
            isOverBudget: true,
            isFeasible: false
        }),
        makeRecommendation(),
        "user-over-budget"
    );
});

for (const filledSlots of [0, 1, 5, 10]) {
    test(`incomplete squad with ${filledSlots} players cannot be compared`, () => {
        assertUnavailable(
            makeEvaluation(84, 32, 195_000_000, {
                filledSlots,
                openSlots: 11 - filledSlots,
                isComplete: false,
                isFeasible: false
            }),
            makeRecommendation(),
            "incomplete-user-squad"
        );
    });
}

test("complete flag alone cannot bypass the eleven-player requirement", () => {
    assertUnavailable(
        makeEvaluation(84, 32, 195_000_000, {
            filledSlots: 10
        }),
        makeRecommendation(),
        "incomplete-user-squad"
    );
});

test("infeasible user evaluation prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(84, 32, 195_000_000, {
            isFeasible: false
        }),
        makeRecommendation(),
        "invalid-user-evaluation"
    );
});

const REQUIRED_METRICS = [
    "ability",
    "chemistry",
    "quality",
    "spent",
    "remaining",
    "efficiency",
    "utilization"
];

for (const metric of REQUIRED_METRICS) {
    test(`missing user ${metric} prevents comparison`, () => {
        assertUnavailable(
            makeEvaluation(84, 32, 195_000_000, {
                [metric]: null
            }),
            makeRecommendation(),
            "invalid-user-evaluation"
        );
    });

    test(`nonfinite recommended ${metric} prevents comparison`, () => {
        assertUnavailable(
            makeEvaluation(),
            makeRecommendation(
                makeEvaluation(82, 74, 177_500_000, {
                    [metric]: Infinity
                })
            ),
            "invalid-recommendation"
        );
    });
}

test("missing recommendation prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        null,
        "missing-recommendation"
    );
});

test("missing recommended evaluation prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        makeRecommendation(null),
        "invalid-recommendation"
    );
});

test("different recommendation formation prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        makeRecommendation(undefined, {
            formation: { id: "4-4-2" }
        }),
        "different-constraints"
    );
});

test("different recommendation budget prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        makeRecommendation(undefined, {
            budget: 100_000_000
        }),
        "different-constraints"
    );
});

test("different evaluated formation prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        makeRecommendation(
            makeEvaluation(82, 74, 177_500_000, {
                formationId: "3-5-2"
            })
        ),
        "different-constraints"
    );
});

test("different evaluated budget prevents comparison", () => {
    assertUnavailable(
        makeEvaluation(),
        makeRecommendation(
            makeEvaluation(82, 74, 177_500_000, {
                budget: 500_000_000
            })
        ),
        "different-constraints"
    );
});

for (const [flag, value] of [
    ["isFeasible", false],
    ["isComplete", false],
    ["isStructurallyValid", false],
    ["isOverBudget", true],
    ["filledSlots", 10]
]) {
    test(`invalid recommended ${flag} prevents comparison`, () => {
        assertUnavailable(
            makeEvaluation(),
            makeRecommendation(
                makeEvaluation(82, 74, 177_500_000, {
                    [flag]: value
                })
            ),
            "invalid-recommendation"
        );
    });
}

test("squads spending exactly the budget remain comparable", () => {
    const comparison = makeComparison(
        makeEvaluation(84, 32, BUDGET),
        makeEvaluation(82, 74, BUDGET)
    );

    assert.equal(comparison.user.remaining, 0);
    assert.equal(comparison.recommended.remaining, 0);
});

// Metric differences and weighted contributions.

test("metric differences use recommended minus user", () => {
    const differences = calculateMetricDifferences(
        makeEvaluation(),
        makeEvaluation(86, 74, 177_500_000)
    );

    assert.equal(differences.ability, 2);
    assert.equal(differences.chemistry, 42);
    assertClose(differences.quality, 2.8);
    assert.equal(differences.spent, -17_500_000);
    assert.equal(differences.remaining, 17_500_000);
    assertClose(differences.utilization, -8.75);
});

test("efficiency difference uses unrounded evaluation values", () => {
    const user = makeEvaluation();
    const recommended = makeEvaluation(86, 74, 177_500_000);

    const differences = calculateMetricDifferences(
        user,
        recommended
    );

    assertClose(
        differences.efficiency,
        recommended.efficiency - user.efficiency
    );
});

test("identical evaluations have zero differences", () => {
    const evaluation = makeEvaluation();

    const differences = calculateMetricDifferences(
        evaluation,
        evaluation
    );

    for (const metric of REQUIRED_METRICS) {
        assert.equal(differences[metric], 0);
    }
});

test("reversing the teams reverses all metric differences", () => {
    const user = makeEvaluation();
    const recommended = makeEvaluation(86, 74, 177_500_000);

    const forward = calculateMetricDifferences(user, recommended);
    const reverse = calculateMetricDifferences(recommended, user);

    for (const metric of REQUIRED_METRICS) {
        assertClose(forward[metric], -reverse[metric]);
    }
});

test("ability contribution uses the 98 percent weight", () => {
    const result = calculateQualityContributions(10, 0);

    assertClose(result.ability, 9.8);
    assert.equal(result.chemistry, 0);
    assertClose(result.total, 9.8);
});

test("chemistry contribution uses the 2 percent weight", () => {
    const result = calculateQualityContributions(0, 10);

    assert.equal(result.ability, 0);
    assertClose(result.chemistry, 0.2);
    assertClose(result.total, 0.2);
});

test("opposing contributions combine correctly", () => {
    const result = calculateQualityContributions(-2, 42);

    assertClose(result.ability, -1.96);
    assertClose(result.chemistry, 0.84);
    assertClose(result.total, -1.12);
});

test("opposing contributions can cancel exactly", () => {
    const result = calculateQualityContributions(1, -49);

    assertClose(result.ability, 0.98);
    assertClose(result.chemistry, -0.98);
    assert.equal(result.total, 0);
});

test("zero component differences produce zero contributions", () => {
    assert.deepEqual(
        calculateQualityContributions(0, 0),
        { ability: 0, chemistry: 0, total: 0 }
    );
});

test("maximum component differences produce 100 quality points", () => {
    const result = calculateQualityContributions(100, 100);

    assertClose(result.total, 100);
});

test("minimum component differences produce negative 100 quality points", () => {
    const result = calculateQualityContributions(-100, -100);

    assertClose(result.total, -100);
});

test("weighted contributions equal the full-precision quality difference", () => {
    const comparison = makeComparison(
        makeEvaluation(82.272727, 15.138889),
        makeEvaluation(82.181818, 73.472222, 177_500_000)
    );

    assertClose(
        comparison.contributions.total,
        comparison.differences.quality
    );
});

// Overall comparison outcomes.

test("positive quality difference favors the recommendation", () => {
    assert.equal(getQualityOutcome(4.6), "recommended");
});

test("negative quality difference favors the user", () => {
    assert.equal(getQualityOutcome(-4.6), "user");
});

test("zero quality difference produces a tie", () => {
    assert.equal(getQualityOutcome(0), "tie");
});

test("tiny floating-point differences are treated as ties", () => {
    assert.equal(getQualityOutcome(1e-12), "tie");
    assert.equal(getQualityOutcome(-1e-12), "tie");
});

test("small meaningful differences are not treated as ties", () => {
    assert.equal(getQualityOutcome(0.001), "recommended");
    assert.equal(getQualityOutcome(-0.001), "user");
});

test("recommended squad can outperform the user", () => {
    assert.equal(makeComparison().outcome, "recommended");
});

test("user squad can outperform the recommendation", () => {
    const comparison = makeComparison(
        makeEvaluation(86, 74, 177_500_000),
        makeEvaluation()
    );

    assert.equal(comparison.outcome, "user");
});

test("identical squads produce a tie", () => {
    const evaluation = makeEvaluation();

    assert.equal(
        makeComparison(evaluation, evaluation).outcome,
        "tie"
    );
});

test("equal quality does not require equal component scores", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 60),
        makeEvaluation(81, 11)
    );

    assert.equal(comparison.outcome, "tie");
    assert.equal(comparison.differences.ability, 1);
    assert.equal(comparison.differences.chemistry, -49);
});

test("comparison preserves the shared formation and budget", () => {
    const comparison = makeComparison();

    assert.equal(comparison.formationId, FORMATION_ID);
    assert.equal(comparison.budget, BUDGET);
});

test("comparison does not mutate either input evaluation", () => {
    const user = makeEvaluation();
    const recommendation = makeRecommendation();

    const originalUser = structuredClone(user);
    const originalRecommendation = structuredClone(recommendation);

    compareTeams(user, recommendation);

    assert.deepEqual(user, originalUser);
    assert.deepEqual(recommendation, originalRecommendation);
});

test("comparison returns independent evaluation snapshots", () => {
    const user = makeEvaluation();
    const recommendation = makeRecommendation();

    const { comparison } = compareTeams(user, recommendation);

    assert.notEqual(comparison.user, user);
    assert.notEqual(comparison.user.issues, user.issues);

    assert.notEqual(
        comparison.recommended,
        recommendation.evaluation
    );

    assert.notEqual(
        comparison.recommended.issues,
        recommendation.evaluation.issues
    );
});

// Overall quality explanations.

test("quality explanation reports the recommendation advantage", () => {
    assert.match(
        explainQualityOutcome(makeComparison()),
        /2\.80 points higher/
    );
});

test("quality explanation acknowledges user superiority", () => {
    const comparison = makeComparison(
        makeEvaluation(86, 74, 177_500_000),
        makeEvaluation()
    );

    const message = explainQualityOutcome(comparison);

    assert.match(message, /Your XI scores/);
    assert.match(message, /optimizer is approximate/);
});

test("quality explanation reports equal quality accurately", () => {
    const evaluation = makeEvaluation();

    assert.match(
        explainQualityOutcome(
            makeComparison(evaluation, evaluation)
        ),
        /equal overall quality/
    );
});

test("quality explanation preserves tiny meaningful advantages", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 40),
        makeEvaluation(80.001, 40)
    );

    assert.match(
        explainQualityOutcome(comparison),
        /less than 0\.01/
    );
});

// Ability and chemistry trade-off explanations.

test("chemistry can outweigh a lower ability score", () => {
    const message = explainQualityTradeoff(makeComparison(
        makeEvaluation(84, 10),
        makeEvaluation(83, 90, 177_500_000)
    ));

    assert.match(message, /1\.00 fewer/);
    assert.match(message, /80\.00 more chemistry/);
    assert.match(message, /weighted chemistry advantage/);
    assert.match(message, /favoring the recommended XI/);
});

test("ability can outweigh a lower chemistry score", () => {
    const comparison = makeComparison(
        makeEvaluation(70, 60),
        makeEvaluation(90, 40)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /weighted ability advantage/
    );
});

test("opposing components can favor the user", () => {
    const comparison = makeComparison(
        makeEvaluation(86, 30),
        makeEvaluation(84, 70, 177_500_000)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /favoring the user XI/
    );
});

test("equal components create no quality advantage", () => {
    const evaluation = makeEvaluation();

    assert.match(
        explainQualityTradeoff(
            makeComparison(evaluation, evaluation)
        ),
        /Neither component/
    );
});

test("ability-only difference is explained independently", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 40),
        makeEvaluation(85, 40)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /Position-adjusted ability accounts/
    );
});

test("chemistry-only difference is explained independently", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 40),
        makeEvaluation(80, 60)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /Chemistry accounts/
    );
});

test("both components can favor the recommendation", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 40),
        makeEvaluation(85, 60)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /Both weighted contributions favor the recommended XI/
    );
});

test("both components can favor the user", () => {
    const comparison = makeComparison(
        makeEvaluation(85, 60),
        makeEvaluation(80, 40)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /Both weighted contributions favor the user XI/
    );
});

test("offsetting component differences are explained as a tie", () => {
    const comparison = makeComparison(
        makeEvaluation(80, 60),
        makeEvaluation(81, 11)
    );

    assert.match(
        explainQualityTradeoff(comparison),
        /offset each other/
    );
});

// Financial trade-off explanations.

test("recommendation can achieve higher quality while spending less", () => {
    const message = explainFinancialTradeoff(makeComparison());

    assert.match(message, /recommended XI spends/);
    assert.match(message, /\u20ac17\.5M less/);
    assert.match(message, /also achieves higher overall quality/);
});

test("user can achieve higher quality while spending less", () => {
    const comparison = makeComparison(
        makeEvaluation(86, 74, 177_500_000),
        makeEvaluation()
    );

    const message = explainFinancialTradeoff(comparison);

    assert.match(message, /user XI spends/);
    assert.match(message, /also achieves higher overall quality/);
});

test("higher recommendation quality can require higher spending", () => {
    const comparison = makeComparison(
        makeEvaluation(75, 30, 100_000_000),
        makeEvaluation(85, 50, 190_000_000)
    );

    assert.match(
        explainFinancialTradeoff(comparison),
        /trade-off between team quality and financial cost/
    );
});

test("higher user quality can require higher spending", () => {
    const comparison = makeComparison(
        makeEvaluation(85, 50, 190_000_000),
        makeEvaluation(75, 30, 100_000_000)
    );

    const message = explainFinancialTradeoff(comparison);

    assert.match(message, /recommended XI spends/);
    assert.match(message, /user XI achieves higher/);
});

test("equal quality can be achieved with lower recommendation spending", () => {
    const comparison = makeComparison(
        makeEvaluation(84, 32, 195_000_000),
        makeEvaluation(84, 32, 150_000_000)
    );

    assert.match(
        explainFinancialTradeoff(comparison),
        /same score with less spending/
    );
});

test("equal quality can be achieved with lower user spending", () => {
    const comparison = makeComparison(
        makeEvaluation(84, 32, 150_000_000),
        makeEvaluation(84, 32, 195_000_000)
    );

    assert.match(
        explainFinancialTradeoff(comparison),
        /user XI spends/
    );
});

test("equal spending and equal quality are reported accurately", () => {
    const evaluation = makeEvaluation();

    assert.match(
        explainFinancialTradeoff(
            makeComparison(evaluation, evaluation)
        ),
        /same amount and achieve equal overall quality/
    );
});

test("equal spending can produce higher recommendation quality", () => {
    const comparison = makeComparison(
        makeEvaluation(75, 30, 150_000_000),
        makeEvaluation(85, 50, 150_000_000)
    );

    assert.match(
        explainFinancialTradeoff(comparison),
        /recommended XI achieves higher/
    );
});

test("equal spending can produce higher user quality", () => {
    const comparison = makeComparison(
        makeEvaluation(85, 50, 150_000_000),
        makeEvaluation(75, 30, 150_000_000)
    );

    assert.match(
        explainFinancialTradeoff(comparison),
        /user XI achieves higher/
    );
});

// Budget efficiency explanations.

test("higher recommendation efficiency is explained", () => {
    assert.match(
        explainBudgetEfficiency(makeComparison()),
        /recommended XI obtains/
    );
});

test("higher user efficiency is explained", () => {
    const comparison = makeComparison(
        makeEvaluation(86, 74, 177_500_000),
        makeEvaluation()
    );

    assert.match(
        explainBudgetEfficiency(comparison),
        /user XI obtains/
    );
});

test("equal efficiency is explained without inventing a winner", () => {
    const evaluation = makeEvaluation();

    assert.match(
        explainBudgetEfficiency(
            makeComparison(evaluation, evaluation)
        ),
        /equal quality points/
    );
});

test("efficiency is distinguished from absolute team quality", () => {
    const comparison = makeComparison(
        makeEvaluation(75, 30, 50_000_000),
        makeEvaluation(85, 50, 190_000_000)
    );

    assert.equal(comparison.outcome, "recommended");
    assert.ok(comparison.differences.efficiency < 0);

    const message = explainBudgetEfficiency(comparison);

    assert.match(message, /user XI obtains/);
    assert.match(message, /does not necessarily mean higher/);
});

// Chemistry coverage explanations.

test("complete historical coverage is reported", () => {
    assert.match(
        explainChemistryCoverage(makeComparison()),
        /all evaluated links/
    );
});

test("complete historical coverage does not imply validated chemistry", () => {
    assert.match(
        explainChemistryCoverage(makeComparison()),
        /heuristic estimate/
    );
});

test("unknown historical coverage is reported for both squads", () => {
    const comparison = makeComparison(
        makeEvaluation(84, 32, 195_000_000, {
            unknownHistoryLinks: 5
        }),
        makeEvaluation(82, 74, 177_500_000, {
            unknownHistoryLinks: 2
        })
    );

    const message = explainChemistryCoverage(comparison);

    assert.match(message, /5 of 18/);
    assert.match(message, /2 of 18/);
    assert.match(message, /incomplete coverage/);
});

test("unknown history is not presented as known zero shared starts", () => {
    const comparison = makeComparison(
        makeEvaluation(84, 32, 195_000_000, {
            unknownHistoryLinks: 18
        }),
        makeEvaluation(86, 74, 177_500_000)
    );

    const message = explainChemistryCoverage(comparison);

    assert.match(message, /18 of 18/);
    assert.match(message, /Unknown history/);
    assert.match(message, /no historical familiarity points/);
});

// Complete educational insight collection.

test("valid comparison produces five educational insights", () => {
    const insights = buildComparisonInsights(makeComparison());

    assert.equal(insights.length, 5);
});

test("educational insight identifiers are unique and stable", () => {
    const insights = buildComparisonInsights(makeComparison());

    assert.deepEqual(
        insights.map(insight => insight.id),
        ["quality", "tradeoff", "spending", "efficiency", "coverage"]
    );
});

test("every educational insight contains a title and message", () => {
    const insights = buildComparisonInsights(makeComparison());

    for (const insight of insights) {
        assert.equal(typeof insight.title, "string");
        assert.equal(typeof insight.message, "string");
        assert.ok(insight.title.length > 0);
        assert.ok(insight.message.length > 0);
    }
});

test("unavailable comparison produces no educational insights", () => {
    assert.deepEqual(buildComparisonInsights(null), []);
    assert.deepEqual(buildComparisonInsights(undefined), []);
});

test("educational explanations are deterministic", () => {
    const comparison = makeComparison();

    assert.deepEqual(
        buildComparisonInsights(comparison),
        buildComparisonInsights(comparison)
    );
});

test("educational explanations do not mutate comparison data", () => {
    const comparison = makeComparison();
    const original = structuredClone(comparison);

    buildComparisonInsights(comparison);

    assert.deepEqual(comparison, original);
});