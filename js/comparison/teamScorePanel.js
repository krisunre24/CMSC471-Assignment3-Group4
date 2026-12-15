/**
 * Team scoring visualization.
 *
 * Displays shared squad evaluation results without changing squad state
 * or duplicating the scoring calculations.
 */

import { formatCurrency } from "../state.js";

/** Format a score while distinguishing missing values from zero. */
export function formatScore(value) {
    return Number.isFinite(value) ? value.toFixed(1) : "–";
}

/** Convert a rating into a safe percentage width for a visual bar. */
export function getScoreWidth(value) {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(100, value))
        : 0;
}

/** Explain the squad's current completion and feasibility status. */
export function getScoreStatus(result) {
    if (!result.isStructurallyValid) {
        return {
            type: "error",
            message: "The squad contains invalid assignments."
        };
    }

    if (result.isOverBudget) {
        return {
            type: "error",
            message: "Over budget by "
                + formatCurrency(-result.remaining)
                + ". Reduce spending to make this squad feasible."
        };
    }

    if (result.filledSlots === 0) {
        return {
            type: "neutral",
            message: "Select players to begin evaluating your squad."
        };
    }

    if (!result.isComplete) {
        return {
            type: "neutral",
            message: `Fill ${result.openSlots} more `
                + (result.openSlots === 1 ? "position" : "positions")
                + " to unlock complete-team scores."
        };
    }

    if (!result.isFeasible) {
        return {
            type: "error",
            message: "This squad cannot be fully evaluated."
        };
    }

    return {
        type: "success",
        message: "Complete starting XI within budget."
    };
}

/** Connect evaluation results to the scoring panel. */
export function createTeamScorePanel(container) {
    const root = d3.select(container);

    const status = root.select("#team-score-status");
    const completion = root.select("#team-score-completion");
    const spending = root.select("#team-score-spending");

    const metrics = [
        ["quality", "#team-quality-value", "#team-quality-bar"],
        ["ability", "#team-ability-value", "#team-ability-bar"],
        ["chemistry", "#team-chemistry-value", "#team-chemistry-bar"]
    ];

    function render(result) {
        const state = getScoreStatus(result);

        completion.text(
            `${result.formationId} · ${result.filledSlots} of 11 positions filled`
        );

        status.text(state.message)
            .classed("is-error", state.type === "error")
            .classed("is-success", state.type === "success");

        // All three rating bars share the same fixed 0-100 scale.
        for (const [key, valueSelector, barSelector] of metrics) {
            root.select(valueSelector).text(formatScore(result[key]));

            root.select(barSelector)
                .style("width", `${getScoreWidth(result[key])}%`);
        }

        // Efficiency is a ratio, not a percentage or bounded rating.
        root.select("#team-efficiency-value")
            .text(formatScore(result.efficiency));

        root.select("#team-utilization-value")
            .text(Number.isFinite(result.utilization)
                ? `${formatScore(result.utilization)}%`
                : "–");

        spending.text(
            `${formatCurrency(result.spent)} of `
            + formatCurrency(result.budget)
        );

        root.select("#team-score-coverage")
            .text(
                `${result.filledLinks} of ${result.possibleLinks} `
                + "chemistry links evaluated. "
                + `${result.unknownHistoryLinks} with unknown shared history.`
            );
    }

    return { render };
}
