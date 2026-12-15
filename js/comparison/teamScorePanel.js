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

/**
 * Connect evaluation results to a reusable scoring panel.
 * Data attributes allow multiple independent panels on the same page.
 */
export function createTeamScorePanel(container) {
    const root = d3.select(container);

    const status = root.select('[data-score="status"]');
    const completion = root.select('[data-score="completion"]');
    const spending = root.select('[data-score="spending"]');

    const metrics = [
        ["quality", "quality-value", "quality-bar"],
        ["ability", "ability-value", "ability-bar"],
        ["chemistry", "chemistry-value", "chemistry-bar"]
    ];

    /**
     * Redraw the panel from an evaluateSquad() result, including its status
     * message, rating bars and chemistry coverage.
     */
    function render(result) {
        const state = getScoreStatus(result);

        completion.text(
            `${result.formationId} · ${result.filledSlots} of 11 positions filled`
        );

        status.text(state.message)
            .classed("is-error", state.type === "error")
            .classed("is-success", state.type === "success");

        // All three rating bars share the same fixed 0-100 scale.
        for (const [key, valueField, barField] of metrics) {
            root.select(`[data-score="${valueField}"]`)
                .text(formatScore(result[key]));

            root.select(`[data-score="${barField}"]`)
                .style("width", `${getScoreWidth(result[key])}%`);
        }

        // Efficiency is a ratio, not a percentage or bounded rating.
        root.select('[data-score="efficiency-value"]')
            .text(formatScore(result.efficiency));

        root.select('[data-score="utilization-value"]')
            .text(Number.isFinite(result.utilization)
                ? `${formatScore(result.utilization)}%`
                : "–");

        spending.text(
            `${formatCurrency(result.spent)} of `
            + formatCurrency(result.budget)
        );

        root.select('[data-score="coverage"]')
            .text(
                `${result.filledLinks} of ${result.possibleLinks} `
                + "chemistry links evaluated. "
                + `${result.unknownHistoryLinks} with unknown shared history.`
            );
    }

    return { render };
}