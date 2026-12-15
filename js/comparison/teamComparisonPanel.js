/**
 * Building the Best XI | CMSC471 Assignment 3
 *
 * Renders paired scores, weighted contributions, financial metrics
 * and educational explanations from existing comparison results.
 */

import {
    buildComparisonInsights
} from "./teamComparison.js";

import { formatCurrency } from "../state.js";

const RATING_METRICS = Object.freeze([
    { key: "quality", label: "Overall quality" },
    { key: "ability", label: "Position-adjusted ability" },
    { key: "chemistry", label: "Team chemistry" }
]);

const TEAMS = Object.freeze([
    {
        key: "user",
        label: "Your XI",
        className: "comparison-user"
    },
    {
        key: "recommended",
        label: "Recommended XI",
        className: "comparison-recommended"
    }
]);

/** Format quantitative values consistently across the comparison. */
export function formatComparisonNumber(value) {
    return Number.isFinite(value)
        ? value.toFixed(2)
        : "\u2013";
}

/** Preserve the sign of a weighted contribution. */
export function formatSignedContribution(value) {
    if (!Number.isFinite(value)) {
        return "\u2013";
    }

    if (value === 0) {
        return "0.00";
    }

    const magnitude = Math.abs(value);
    const sign = value > 0 ? "+" : "\u2212";

    return magnitude < 0.01
        ? `${sign}<0.01`
        : `${sign}${magnitude.toFixed(2)}`;
}

/** Keep bounded rating and utilization bars within their tracks. */
export function getComparisonBarWidth(value) {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(100, value))
        : 0;
}

/** Prepare paired rating values without recalculating team scores. */
export function buildRatingRows(comparison) {
    return RATING_METRICS.map(metric => ({
        key: metric.key,
        label: metric.label,

        teams: TEAMS.map(team => ({
            ...team,
            value: comparison[team.key][metric.key]
        }))
    }));
}

/** Prepare weighted contribution values for a diverging chart. */
export function buildContributionRows(comparison) {
    return [
        {
            key: "ability",
            label: "Weighted ability contribution",
            value: comparison.contributions.ability
        },
        {
            key: "chemistry",
            label: "Weighted chemistry contribution",
            value: comparison.contributions.chemistry
        },
        {
            key: "total",
            label: "Net quality difference",
            value: comparison.contributions.total
        }
    ];
}

/**
 * Select a symmetric contribution domain with readable tick values.
 * A minimum domain of +/- 5 avoids exaggerating tiny differences.
 */
export function getContributionDomain(rows) {
    const maximum = Math.max(
        5,
        ...rows.map(row =>
            Number.isFinite(row.value)
                ? Math.abs(row.value)
                : 0
        )
    );

    return Math.ceil(maximum / 5) * 5;
}

/** Convert a signed contribution into a position and width. */
export function getContributionGeometry(value, domain) {
    if (
        !Number.isFinite(value) ||
        !Number.isFinite(domain) ||
        domain <= 0
    ) {
        return { left: 50, width: 0 };
    }

    const width = Math.min(
        50,
        Math.abs(value) / domain * 50
    );

    return {
        left: value < 0 ? 50 - width : 50,
        width
    };
}

/** Prepare budget-relative spending bars. */
export function buildSpendingRows(comparison) {
    return TEAMS.map(team => ({
        ...team,
        spent: comparison[team.key].spent,
        budget: comparison.budget,
        utilization: comparison[team.key].utilization
    }));
}

/** Prepare exact financial values for the comparison table. */
export function buildFinancialRows(comparison) {
    const { user, recommended } = comparison;

    return [
        {
            key: "spent",
            label: "Total spending",
            user: formatCurrency(user.spent),
            recommended: formatCurrency(recommended.spent)
        },
        {
            key: "remaining",
            label: "Remaining budget",
            user: formatCurrency(user.remaining),
            recommended: formatCurrency(recommended.remaining)
        },
        {
            key: "utilization",
            label: "Budget utilization",
            user: `${formatComparisonNumber(user.utilization)}%`,
            recommended:
                `${formatComparisonNumber(recommended.utilization)}%`
        },
        {
            key: "efficiency",
            label: "Budget efficiency",
            user: formatComparisonNumber(user.efficiency),
            recommended:
                formatComparisonNumber(recommended.efficiency)
        }
    ];
}

/** Render paired horizontal bars on a fixed 0-100 rating scale. */
function renderRatings(container, comparison) {
    const rows = container
        .selectAll(".comparison-metric")
        .data(buildRatingRows(comparison), row => row.key)
        .join(enter => {
            const metric = enter.append("div")
                .attr("class", "comparison-metric");

            metric.append("p")
                .attr("class", "comparison-metric-title");

            metric.append("div")
                .attr("class", "comparison-team-bars");

            return metric;
        });

    rows.select(".comparison-metric-title")
        .text(row => row.label);

    rows.each(function (metric) {
        const bars = d3.select(this)
            .select(".comparison-team-bars")
            .selectAll(".comparison-bar-row")
            .data(metric.teams, team => team.key)
            .join(enter => {
                const row = enter.append("div")
                    .attr("class", "comparison-bar-row");

                row.append("span")
                    .attr("class", "comparison-bar-label");

                row.append("strong")
                    .attr("class", "comparison-bar-value");

                row.append("div")
                    .attr("class", "comparison-track")
                    .attr("aria-hidden", "true")
                    .append("div")
                    .attr("class", "comparison-fill");

                return row;
            });

        bars.select(".comparison-bar-label")
            .text(team => team.label);

        bars.select(".comparison-bar-value")
            .text(team => formatComparisonNumber(team.value));

        bars.select(".comparison-fill")
            .attr("class", team =>
                `comparison-fill ${team.className}`
            )
            .style("width", team =>
                `${getComparisonBarWidth(team.value)}%`
            );
    });

    container.selectAll(".comparison-scale")
        .data([null])
        .join("div")
        .attr("class", "comparison-scale")
        .selectAll("span")
        .data(["0", "50", "100 points"])
        .join("span")
        .text(value => value);
}

/** Render signed weighted contributions around a shared zero line. */
function renderContributions(container, comparison) {
    const data = buildContributionRows(comparison);
    const domain = getContributionDomain(data);

    const rows = container
        .selectAll(".comparison-contribution")
        .data(data, row => row.key)
        .join(enter => {
            const row = enter.append("div")
                .attr("class", "comparison-contribution");

            const heading = row.append("div")
                .attr("class", "comparison-contribution-heading");

            heading.append("span");
            heading.append("strong");

            const track = row.append("div")
                .attr("class", "comparison-diverging-track")
                .attr("aria-hidden", "true");

            track.append("div")
                .attr("class", "comparison-zero-line");

            track.append("div")
                .attr("class", "comparison-diverging-fill");

            return row;
        });

    rows.classed(
        "comparison-net-contribution",
        row => row.key === "total"
    );

    rows.select(".comparison-contribution-heading span")
        .text(row => row.label);

    rows.select(".comparison-contribution-heading strong")
        .text(row => formatSignedContribution(row.value));

    rows.select(".comparison-diverging-fill")
        .attr("class", row => {
            const teamClass = row.value < 0
                ? "comparison-user"
                : "comparison-recommended";

            return `comparison-diverging-fill ${teamClass}`;
        })
        .style("left", row =>
            `${getContributionGeometry(row.value, domain).left}%`
        )
        .style("width", row =>
            `${getContributionGeometry(row.value, domain).width}%`
        );

    // The domain is symmetric and shared by every contribution.
    container.selectAll(".comparison-scale")
        .data([null])
        .join("div")
        .attr("class", "comparison-scale")
        .selectAll("span")
        .data([
            `\u2212${domain}`,
            "0",
            `+${domain} points`
        ])
        .join("span")
        .text(value => value);
}

/** Render both teams' spending against the same budget. */
function renderSpending(container, comparison) {
    const rows = container
        .selectAll(".comparison-bar-row")
        .data(buildSpendingRows(comparison), row => row.key)
        .join(enter => {
            const row = enter.append("div")
                .attr("class", "comparison-bar-row");

            row.append("span")
                .attr("class", "comparison-bar-label");

            row.append("strong")
                .attr("class", "comparison-bar-value");

            row.append("div")
                .attr("class", "comparison-track")
                .attr("aria-hidden", "true")
                .append("div")
                .attr("class", "comparison-fill");

            return row;
        });

    rows.select(".comparison-bar-label")
        .text(row => row.label);

    rows.select(".comparison-bar-value")
        .text(row =>
            `${formatCurrency(row.spent)} / `
            + formatCurrency(row.budget)
        );

    rows.select(".comparison-fill")
        .attr("class", row =>
            `comparison-fill ${row.className}`
        )
        .style("width", row =>
            `${getComparisonBarWidth(row.utilization)}%`
        );

    container.selectAll(".comparison-scale")
        .data([null])
        .join("div")
        .attr("class", "comparison-scale")
        .selectAll("span")
        .data([
            formatCurrency(0),
            formatCurrency(comparison.budget / 2),
            formatCurrency(comparison.budget)
        ])
        .join("span")
        .text(value => value);
}

/** Render accessible table rows containing exact financial values. */
function renderFinancialMetrics(container, comparison) {
    const rows = container.selectAll("tr")
        .data(buildFinancialRows(comparison), row => row.key)
        .join(enter => {
            const row = enter.append("tr");

            row.append("th")
                .attr("scope", "row");

            row.append("td")
                .attr("class", "comparison-user-value");

            row.append("td")
                .attr("class", "comparison-recommended-value");

            return row;
        });

    rows.select("th")
        .text(row => row.label);

    rows.select(".comparison-user-value")
        .text(row => row.user);

    rows.select(".comparison-recommended-value")
        .text(row => row.recommended);
}

/** Render educational annotations using safe text insertion. */
function renderInsights(container, comparison) {
    const insights = container
        .selectAll(".comparison-insight")
        .data(
            buildComparisonInsights(comparison),
            insight => insight.id
        )
        .join(enter => {
            const article = enter.append("article")
                .attr("class", "comparison-insight");

            article.append("h4");
            article.append("p");

            return article;
        });

    insights.attr("data-insight", insight => insight.id);

    insights.select("h4")
        .text(insight => insight.title);

    insights.select("p")
        .text(insight => insight.message);
}

/**
 * Create a presentation-only comparison panel.
 * The caller supplies comparison results and current constraints.
 */
export function createTeamComparisonPanel(container) {
    const root = d3.select(container);

    const context = root.select('[data-comparison="context"]');
    const status = root.select('[data-comparison="status"]');
    const results = root.select('[data-comparison="results"]');

    const ratings = root.select('[data-comparison="ratings"]');

    const contributions = root.select(
        '[data-comparison="contributions"]'
    );

    const spending = root.select(
        '[data-comparison="spending"]'
    );

    const financialMetrics = root.select(
        '[data-comparison="financial-metrics"]'
    );

    const insights = root.select(
        '[data-comparison="insights"]'
    );

    /** Update the panel without modifying either squad. */
    function render(result, formation, budget) {
        context.text(
            `Formation: ${formation.id} | `
            + `Budget: ${formatCurrency(budget)}`
        );

        status.text(result.message)
            .classed("is-ready", result.ready);

        // Never display outdated or unavailable comparison results.
        if (!result.ready || !result.comparison) {
            results.property("hidden", true);
            return;
        }

        const comparison = result.comparison;

        renderRatings(ratings, comparison);
        renderContributions(contributions, comparison);
        renderSpending(spending, comparison);
        renderFinancialMetrics(financialMetrics, comparison);
        renderInsights(insights, comparison);

        results.property("hidden", false);
    }

    /** Clear generated content when the panel is released. */
    function destroy() {
        results.property("hidden", true);

        for (const selection of [
            ratings,
            contributions,
            spending,
            financialMetrics,
            insights
        ]) {
            selection.selectAll("*").remove();
        }

        context.text("");
        status.text("").classed("is-ready", false);
    }

    return { render, destroy };
}