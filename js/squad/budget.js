/**
 * Transfer budget selection.
 *
 * Lets the user choose a budget and shows how much of it the selected
 * squad uses. Costs are listed market valuations, not model predictions.
 */

import { formatCurrency } from "../state.js";

export const SQUAD_SIZE = 11;
export const DEFAULT_BUDGET = 200_000_000;

// Uneven steps give fine control over small budgets.
export const BUDGET_STEPS = [
    10, 25, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000
].map(millions => millions * 1_000_000);

/**
 * Compare the selected players' listed values with the budget.
 */
export function summarizeBudget(budget, players = []) {
    const spent = players.reduce(
        (total, player) => total + player.market_value_in_eur,
        0
    );
    const remaining = budget - spent;
    const openSlots = SQUAD_SIZE - players.length;

    return {
        budget,
        spent,
        remaining,
        openSlots,
        isOverBudget: remaining < 0,
        averagePerOpenSlot: openSlots > 0
            ? Math.max(remaining, 0) / openSlots
            : null,
        usedShare: Math.min(spent / budget, 1)
    };
}

/** Explain the budget position in one sentence. */
export function describeBudget(summary) {
    if (summary.isOverBudget) {
        return `Over budget by ${formatCurrency(-summary.remaining)}. `
            + "Replace a player or raise the budget.";
    }

    if (summary.openSlots === 0) {
        return "Your starting XI fits within the budget.";
    }

    const average = formatCurrency(
        Math.round(summary.averagePerOpenSlot)
    );
    const positions = summary.openSlots === 1
        ? "position"
        : "positions";

    return `${summary.openSlots} ${positions} to fill, an average of `
        + `${average} each.`;
}

/**
 * Create the budget slider and spending summary.
 *
 * Returns update(players), getBudget() and destroy().
 */
export function createBudgetControl(
    container,
    { budget = DEFAULT_BUDGET, onChange } = {}
) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    let currentBudget = budget;
    let currentPlayers = [];

    const heading = root.append("div")
        .attr("class", "budget-heading");

    heading.append("label")
        .attr("for", "budget-slider")
        .text("Transfer budget");

    const amount = heading.append("output")
        .attr("for", "budget-slider")
        .attr("class", "budget-amount");

    const slider = root.append("input")
        .attr("id", "budget-slider")
        .attr("type", "range")
        .attr("min", 0)
        .attr("max", BUDGET_STEPS.length - 1)
        .attr("step", 1)
        .property("value", BUDGET_STEPS.indexOf(budget));

    const meter = root.append("div")
        .attr("class", "budget-meter")
        .attr("aria-hidden", "true");

    const fill = meter.append("div")
        .attr("class", "budget-meter-fill");

    const totals = root.append("dl")
        .attr("class", "budget-totals");

    /** Add a labelled row to the totals list and return its value element. */
    const addTotal = label => {
        const group = totals.append("div");

        group.append("dt").text(label);

        return group.append("dd");
    };

    const spent = addTotal("Spent");
    const remaining = addTotal("Remaining");

    const message = root.append("p")
        .attr("class", "budget-message")
        .attr("aria-live", "polite");

    /**
     * Redraw the budget figures for a squad. Without an argument it reuses
     * the last squad shown, so moving the slider still works.
     */
    function update(players = currentPlayers) {
        currentPlayers = players;

        const summary = summarizeBudget(currentBudget, players);

        amount.text(formatCurrency(currentBudget));
        slider.attr("aria-valuetext", formatCurrency(currentBudget));
        spent.text(formatCurrency(summary.spent));
        remaining.text(formatCurrency(summary.remaining));
        fill.style("width", `${summary.usedShare * 100}%`);
        root.classed("is-over-budget", summary.isOverBudget);
        message.text(describeBudget(summary));
    }

    slider.on("input", event => {
        currentBudget = BUDGET_STEPS[Number(event.target.value)];
        update();
        onChange?.(currentBudget);
    });

    update();

    return {
        update,
        getBudget: () => currentBudget,
        destroy: () => root.selectAll("*").remove()
    };
}
