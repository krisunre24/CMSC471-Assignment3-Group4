/**
 * Building the Best XI | CMSC471 Assignment 3
 *
 * Compares existing squad evaluations under identical constraints.
 * Calculates metric differences and explains their weighted contributions.
 */

import {
    ABILITY_WEIGHT,
    CHEMISTRY_WEIGHT
} from "./teamScore.js";

import { SQUAD_SIZE } from "../squad/budget.js";

import { formatCurrency } from "../state.js";

const EPSILON = 1e-9;

const COMPARISON_METRICS = Object.freeze([
    "ability",
    "chemistry",
    "quality",
    "spent",
    "remaining",
    "efficiency",
    "utilization"
]);

/** Check whether a complete evaluation contains usable metrics. */
function hasValidMetrics(evaluation) {
    return COMPARISON_METRICS.every(
        metric => Number.isFinite(evaluation[metric])
    );
}

/** Remove insignificant floating-point differences. */
function normalizeDifference(value) {
    return Math.abs(value) <= EPSILON ? 0 : value;
}

/**
 * Determine whether two evaluations can be compared fairly.
 * Both squads must be feasible under the same formation and budget.
 */
export function getComparisonStatus(
    userEvaluation,
    recommendation
) {
    if (!userEvaluation) {
        return {
            ready: false,
            reason: "missing-user-evaluation",
            message: "Your squad evaluation is not available yet."
        };
    }

    if (!userEvaluation.isStructurallyValid) {
        return {
            ready: false,
            reason: "invalid-user-squad",
            message: "Resolve invalid player assignments before comparing teams."
        };
    }

    if (userEvaluation.isOverBudget) {
        return {
            ready: false,
            reason: "user-over-budget",
            message: "Reduce your squad's spending to fit the budget before comparing teams."
        };
    }

    if (
        !userEvaluation.isComplete ||
        userEvaluation.filledSlots !== SQUAD_SIZE
    ) {
        return {
            ready: false,
            reason: "incomplete-user-squad",
            message: `Complete your starting XI before comparing teams. ${
                userEvaluation.filledSlots
            } of ${SQUAD_SIZE} positions filled.`
        };
    }

    if (
        !userEvaluation.isFeasible ||
        !hasValidMetrics(userEvaluation)
    ) {
        return {
            ready: false,
            reason: "invalid-user-evaluation",
            message: "Your squad cannot be fully evaluated."
        };
    }

    if (!recommendation) {
        return {
            ready: false,
            reason: "missing-recommendation",
            message: "Generate a recommended XI using your current formation and budget."
        };
    }

    const recommendedEvaluation = recommendation.evaluation;

    if (!recommendedEvaluation) {
        return {
            ready: false,
            reason: "invalid-recommendation",
            message: "The recommended squad evaluation is unavailable."
        };
    }

    // Check both the recommendation context and its evaluation.
    if (
        recommendation.formation?.id !== userEvaluation.formationId ||
        recommendation.budget !== userEvaluation.budget ||
        recommendedEvaluation.formationId !== userEvaluation.formationId ||
        recommendedEvaluation.budget !== userEvaluation.budget
    ) {
        return {
            ready: false,
            reason: "different-constraints",
            message: "Generate a new recommendation under your current formation and budget."
        };
    }

    if (
        !recommendedEvaluation.isFeasible ||
        !recommendedEvaluation.isComplete ||
        !recommendedEvaluation.isStructurallyValid ||
        recommendedEvaluation.isOverBudget !== false ||
        recommendedEvaluation.filledSlots !== SQUAD_SIZE ||
        !hasValidMetrics(recommendedEvaluation)
    ) {
        return {
            ready: false,
            reason: "invalid-recommendation",
            message: "A feasible recommended XI is required for comparison."
        };
    }

    return {
        ready: true,
        reason: null,
        message: "Both starting XIs are feasible under identical constraints."
    };
}

/**
 * Calculate recommended-minus-user differences for every metric.
 * Existing evaluation results remain unchanged.
 */
export function calculateMetricDifferences(
    userEvaluation,
    recommendedEvaluation
) {
    return Object.fromEntries(
        COMPARISON_METRICS.map(metric => [
            metric,
            normalizeDifference(
                recommendedEvaluation[metric] -
                userEvaluation[metric]
            )
        ])
    );
}

/**
 * Decompose the quality difference using the shared scoring weights.
 * Positive contributions favor the recommendation.
 */
export function calculateQualityContributions(
    abilityDifference,
    chemistryDifference
) {
    const ability = normalizeDifference(
        ABILITY_WEIGHT * abilityDifference
    );

    const chemistry = normalizeDifference(
        CHEMISTRY_WEIGHT * chemistryDifference
    );

    return {
        ability,
        chemistry,
        total: normalizeDifference(ability + chemistry)
    };
}

/** Identify which squad has higher overall quality. */
export function getQualityOutcome(qualityDifference) {
    if (qualityDifference > EPSILON) {
        return "recommended";
    }

    if (qualityDifference < -EPSILON) {
        return "user";
    }

    return "tie";
}

/**
 * Build a comparison from existing shared squad evaluations.
 * Unavailable comparisons never expose misleading metric differences.
 */
export function compareTeams(
    userEvaluation,
    recommendation
) {
    const status = getComparisonStatus(
        userEvaluation,
        recommendation
    );

    if (!status.ready) {
        return {
            ...status,
            comparison: null
        };
    }

    const recommendedEvaluation = recommendation.evaluation;

    const differences = calculateMetricDifferences(
        userEvaluation,
        recommendedEvaluation
    );

    const contributions = calculateQualityContributions(
        differences.ability,
        differences.chemistry
    );

    return {
        ...status,

        comparison: {
            formationId: userEvaluation.formationId,
            budget: userEvaluation.budget,

            user: {
                ...userEvaluation,
                issues: [...userEvaluation.issues]
            },

            recommended: {
                ...recommendedEvaluation,
                issues: [...recommendedEvaluation.issues]
            },

            differences,
            contributions,

            outcome: getQualityOutcome(differences.quality)
        }
    };
}


/** Format a difference without hiding small nonzero values. */
function formatPointDifference(value) {
    const magnitude = Math.abs(value);

    if (magnitude > EPSILON && magnitude < 0.01) {
        return "less than 0.01";
    }

    return magnitude.toFixed(2);
}

/** Explain the overall quality outcome without favoring either team. */
export function explainQualityOutcome(comparison) {
    const { outcome, differences } = comparison;

    const gap = formatPointDifference(differences.quality);

    if (outcome === "recommended") {
        return `The recommended XI scores ${gap} points higher `
            + "under the shared scoring model.";
    }

    if (outcome === "user") {
        return `Your XI scores ${gap} points higher than the `
            + "recommended XI. The optimizer is approximate, "
            + "so a manually constructed squad can outperform it.";
    }

    return "Both starting XIs have equal overall quality "
        + "within the scoring model's numerical tolerance.";
}

/** Describe how an individual metric differs between the teams. */
function describeMetricDifference(value, metric) {
    const direction = getQualityOutcome(value);
    const magnitude = formatPointDifference(value);

    if (direction === "recommended") {
        return `The recommended XI has ${magnitude} more `
            + `${metric} points.`;
    }

    if (direction === "user") {
        return `The recommended XI has ${magnitude} fewer `
            + `${metric} points.`;
    }

    return `Both teams have equal ${metric}.`;
}

/** Explain how ability and chemistry contribute to quality differences. */
export function explainQualityTradeoff(comparison) {
    const { differences, contributions, outcome } = comparison;

    const abilityDirection = getQualityOutcome(
        contributions.ability
    );

    const chemistryDirection = getQualityOutcome(
        contributions.chemistry
    );

    const abilityDescription = describeMetricDifference(
        differences.ability,
        "position-adjusted ability"
    );

    const chemistryDescription = describeMetricDifference(
        differences.chemistry,
        "chemistry"
    );

    const description = `${abilityDescription} ${chemistryDescription}`;

    // Neither component differs.
    if (
        abilityDirection === "tie" &&
        chemistryDirection === "tie"
    ) {
        return description
            + " Neither component creates a quality advantage.";
    }

    // Both components favor the same squad.
    if (abilityDirection === chemistryDirection) {
        const team = abilityDirection === "recommended"
            ? "recommended XI"
            : "user XI";

        return description
            + ` Both weighted contributions favor the ${team}.`;
    }

    // Only one component creates a difference.
    if (abilityDirection === "tie") {
        return description
            + " Chemistry accounts for the quality difference.";
    }

    if (chemistryDirection === "tie") {
        return description
            + " Position-adjusted ability accounts for "
            + "the quality difference.";
    }

    // Opposing contributions can offset each other.
    if (outcome === "tie") {
        return description
            + " The weighted ability and chemistry differences "
            + "offset each other.";
    }

    const dominantComponent = outcome === abilityDirection
        ? "ability"
        : "chemistry";

    const otherComponent = dominantComponent === "ability"
        ? "chemistry"
        : "ability";

    const favoredTeam = outcome === "recommended"
        ? "recommended XI"
        : "user XI";

    return description
        + ` The weighted ${dominantComponent} advantage `
        + `outweighs the weighted ${otherComponent} disadvantage, `
        + `favoring the ${favoredTeam}.`;
}

/** Explain the relationship between spending and overall quality. */
export function explainFinancialTradeoff(comparison) {
    const { differences, outcome } = comparison;

    const spendingDirection = getQualityOutcome(
        differences.spent
    );

    const amount = formatCurrency(
        Math.abs(differences.spent)
    );

    if (spendingDirection === "tie") {
        if (outcome === "tie") {
            return "Both teams spend the same amount and achieve "
                + "equal overall quality.";
        }

        const strongerTeam = outcome === "recommended"
            ? "recommended XI"
            : "user XI";

        return "Both teams spend the same amount, but the "
            + `${strongerTeam} achieves higher overall quality.`;
    }

    const cheaperTeam = spendingDirection === "recommended"
        ? "user XI"
        : "recommended XI";

    const expensiveTeam = spendingDirection === "recommended"
        ? "recommended XI"
        : "user XI";

    const cheaperOutcome = spendingDirection === "recommended"
        ? "user"
        : "recommended";

    const spendingDescription =
        `The ${cheaperTeam} spends ${amount} less.`;

    if (outcome === "tie") {
        return spendingDescription
            + " Both teams achieve equal overall quality, "
            + "so the cheaper squad achieves the same score "
            + "with less spending.";
    }

    if (outcome === cheaperOutcome) {
        return spendingDescription
            + " It also achieves higher overall quality, "
            + "showing that greater spending does not "
            + "necessarily produce a stronger squad.";
    }

    return spendingDescription
        + ` However, the ${expensiveTeam} achieves higher `
        + "overall quality. This illustrates a trade-off "
        + "between team quality and financial cost.";
}

/** Explain budget efficiency separately from absolute team quality. */
export function explainBudgetEfficiency(comparison) {
    const difference = comparison.differences.efficiency;
    const direction = getQualityOutcome(difference);

    if (direction === "tie") {
        return "Both teams obtain equal quality points "
            + "per 100 million euros spent.";
    }

    const team = direction === "recommended"
        ? "recommended XI"
        : "user XI";

    return `The ${team} obtains `
        + `${formatPointDifference(difference)} more quality points `
        + "per 100 million euros spent. Higher efficiency "
        + "does not necessarily mean higher overall quality.";
}

/** Disclose differences in historical chemistry coverage. */
export function explainChemistryCoverage(comparison) {
    const { user, recommended } = comparison;

    const userUnknown = user.unknownHistoryLinks;
    const recommendedUnknown = recommended.unknownHistoryLinks;

    if (userUnknown === 0 && recommendedUnknown === 0) {
        return "Historical teammate familiarity is available "
            + "for all evaluated links in both squads. "
            + "Chemistry remains a heuristic estimate.";
    }

    return `Your XI has ${userUnknown} of ${user.possibleLinks} `
        + "links with unknown shared history, while the "
        + `recommended XI has ${recommendedUnknown} of `
        + `${recommended.possibleLinks}. Unknown history `
        + "contributes no historical familiarity points, "
        + "which may disadvantage players with incomplete coverage.";
}

/** Build educational explanations for a valid team comparison. */
export function buildComparisonInsights(comparison) {
    if (!comparison) {
        return [];
    }

    return [
        {
            id: "quality",
            title: "Overall quality",
            message: explainQualityOutcome(comparison)
        },
        {
            id: "tradeoff",
            title: "Ability versus chemistry",
            message: explainQualityTradeoff(comparison)
        },
        {
            id: "spending",
            title: "Financial trade-off",
            message: explainFinancialTradeoff(comparison)
        },
        {
            id: "efficiency",
            title: "Budget efficiency",
            message: explainBudgetEfficiency(comparison)
        },
        {
            id: "coverage",
            title: "Chemistry data coverage",
            message: explainChemistryCoverage(comparison)
        }
    ];
}