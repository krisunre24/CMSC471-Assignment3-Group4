/**
 * Interactive player market valuation analysis.
 *
 * Compares listed and model-predicted valuations to support
 * informed scouting and squad construction decisions.
 */

import {
    formatCurrency
} from "../state.js";

const VALUATION_CATEGORIES = Object.freeze({
    above: {
        label: "Predicted above listed",
        color: "#64d9a0"
    },
    below: {
        label: "Predicted below listed",
        color: "#72a7e9"
    },
    equal: {
        label: "Equal valuation",
        color: "#a6b7c7"
    }
});

const PREDICTION_SOURCES = Object.freeze({
    training_cv: {
        label: "Cross-validation prediction",
        description:
            "Generated for this player using a model trained " +
            "without their record in the corresponding fold. " +
            "Cross-validation also informed model selection."
    },
    holdout: {
        label: "Held-out test prediction",
        description:
            "Generated for a player reserved for held-out " +
            "evaluation rather than model training."
    }
});

/**
 * Check whether a value is a finite positive number.
 */
export function isPositiveValuation(value) {
    return Number.isFinite(value) && value > 0;
}

/**
 * Validate listed and predicted valuations for logarithmic plotting.
 */
export function hasValidValuationPair(player) {
    return Boolean(
        player &&
        isPositiveValuation(player.market_value_in_eur) &&
        isPositiveValuation(player.predicted_market_value_eur)
    );
}

/**
 * Calculate absolute and percentage valuation differences.
 */
export function getValuationComparison(player) {
    if (!hasValidValuationPair(player)) {
        return null;
    }

    const listed = player.market_value_in_eur;
    const predicted = player.predicted_market_value_eur;

    // Derive the gap from the original values to avoid stale calculations.
    const gap = predicted - listed;
    const percentageGap = (gap / listed) * 100;

    if (!Number.isFinite(gap) ||
        !Number.isFinite(percentageGap)) {
        return null;
    }

    return {
        listed,
        predicted,
        gap,
        percentageGap,
        category: getValuationCategory(gap)
    };
}

/**
 * Classify the direction of a valuation difference.
 */
export function getValuationCategory(gap) {
    if (!Number.isFinite(gap)) {
        return null;
    }

    if (gap > 0) {
        return "above";
    }

    if (gap < 0) {
        return "below";
    }

    return "equal";
}

/**
 * Retrieve the visual encoding for a valuation category.
 */
export function getValuationCategoryStyle(category) {
    if (!Object.hasOwn(VALUATION_CATEGORIES, category)) {
        return null;
    }

    return {
        ...VALUATION_CATEGORIES[category]
    };
}

/**
 * Prepare valid player records for the valuation scatterplot.
 */
export function getValuationPoints(players) {
    if (!Array.isArray(players)) {
        return [];
    }

    return players.flatMap(player => {
        const comparison = getValuationComparison(player);

        if (!comparison) {
            return [];
        }

        return [{
            player,
            ...comparison
        }];
    });
}

/**
 * Summarize valuation directions across the displayed population.
 */
export function getValuationDistribution(players) {
    const points = getValuationPoints(players);

    const distribution = {
        total: points.length,
        above: 0,
        below: 0,
        equal: 0,
        unavailable: Array.isArray(players)
            ? players.length - points.length
            : 0
    };

    for (const point of points) {
        distribution[point.category]++;
    }

    // Percentages use only players with valid valuation pairs.
    distribution.abovePercentage = distribution.total > 0
        ? distribution.above / distribution.total * 100
        : 0;

    distribution.belowPercentage = distribution.total > 0
        ? distribution.below / distribution.total * 100
        : 0;

    distribution.equalPercentage = distribution.total > 0
        ? distribution.equal / distribution.total * 100
        : 0;

    return distribution;
}

/**
 * Calculate a shared logarithmic domain from the complete dataset.
 */
export function getValuationDomain(players) {
    const points = getValuationPoints(players);

    if (points.length === 0) {
        return null;
    }

    let minimum = Infinity;
    let maximum = -Infinity;

    // Both axes must cover the same monetary range.
    for (const point of points) {
        minimum = Math.min(
            minimum,
            point.listed,
            point.predicted
        );

        maximum = Math.max(
            maximum,
            point.listed,
            point.predicted
        );
    }

    // Add proportional padding to prevent clipped edge points.
    const lowerBound = minimum / 1.2;
    const upperBound = maximum * 1.2;

    if (!isPositiveValuation(lowerBound) ||
        !isPositiveValuation(upperBound) ||
        lowerBound >= upperBound) {
        return null;
    }

    return [
        lowerBound,
        upperBound
    ];
}

/**
 * Generate readable logarithmic ticks for a valuation domain.
 */
export function getValuationTicks(domain) {
    if (!Array.isArray(domain) ||
        domain.length !== 2 ||
        !isPositiveValuation(domain[0]) ||
        !isPositiveValuation(domain[1]) ||
        domain[0] >= domain[1]) {
        return [];
    }

    const [minimum, maximum] = domain;
    const ticks = [];

    const firstExponent = Math.floor(Math.log10(minimum));
    const lastExponent = Math.ceil(Math.log10(maximum));

    // Powers of ten and selected intermediate values
    // provide readable monetary reference points.
    for (
        let exponent = firstExponent;
        exponent <= lastExponent;
        exponent++
    ) {
        const base = 10 ** exponent;

        for (const multiplier of [1, 2, 5]) {
            const value = base * multiplier;

            if (value >= minimum && value <= maximum) {
                ticks.push(value);
            }
        }
    }

    // Avoid overcrowding when the domain spans many orders of magnitude.
    if (ticks.length > 10) {
        return ticks.filter(value => {
            const exponent = Math.log10(value);

            return Math.abs(
                exponent - Math.round(exponent)
            ) < 1e-10;
        });
    }

    return ticks;
}

/**
 * Format a signed monetary difference.
 */
export function formatValuationGap(gap) {
    if (!Number.isFinite(gap)) {
        return "Unknown";
    }

    if (gap > 0) {
        return `+${formatCurrency(gap)}`;
    }

    if (gap < 0) {
        return `−${formatCurrency(Math.abs(gap))}`;
    }

    return formatCurrency(0);
}

/**
 * Format a signed percentage difference.
 */
export function formatValuationPercentage(value) {
    if (!Number.isFinite(value)) {
        return "Unknown";
    }

    const magnitude = Math.abs(value);

    // Preserve the direction of very small nonzero differences.
    if (magnitude > 0 && magnitude < 0.01) {
        return value > 0
            ? "+<0.01%"
            : "−<0.01%";
    }

    const formatted = magnitude.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
    });

    if (value > 0) {
        return `+${formatted}%`;
    }

    if (value < 0) {
        return `−${formatted}%`;
    }

    return "0%";
}

/**
 * Retrieve an explanation of the player's prediction source.
 */
export function getPredictionSourceInfo(source) {
    if (!Object.hasOwn(PREDICTION_SOURCES, source)) {
        return {
            label: "Unknown prediction source",
            description:
                "The origin of this prediction is unavailable."
        };
    }

    return {
        ...PREDICTION_SOURCES[source]
    };
}

/**
 * Prepare individual valuation bars using a shared zero-based scale.
 */
export function getValuationBars(player) {
    const comparison = getValuationComparison(player);

    if (!comparison) {
        return [];
    }

    const maximum = Math.max(
        comparison.listed,
        comparison.predicted
    );

    return [
        {
            key: "listed",
            label: "Listed valuation",
            value: comparison.listed,
            percentage: comparison.listed / maximum * 100
        },
        {
            key: "predicted",
            label: "Model-predicted valuation",
            value: comparison.predicted,
            percentage: comparison.predicted / maximum * 100
        }
    ];
}

/**
 * Generate a contextual explanation of an individual valuation gap.
 */
export function getValuationInsight(player) {
    const comparison = getValuationComparison(player);

    if (!comparison) {
        return null;
    }

    const name =
        player.short_name ||
        player.long_name ||
        "This player";

    const difference = formatCurrency(
        Math.abs(comparison.gap)
    );

    const percentage = formatValuationPercentage(
        comparison.percentageGap
    );

    let explanation;

    if (comparison.category === "above") {
        explanation =
            `The model estimates ${name}'s valuation to be ` +
            `${difference} higher than the listed valuation ` +
            `(${percentage}). This difference may justify ` +
            "further scouting, but it does not establish " +
            "that the player is undervalued.";
    } else if (comparison.category === "below") {
        explanation =
            `The model estimates ${name}'s valuation to be ` +
            `${difference} lower than the listed valuation ` +
            `(${percentage}). This difference may reflect ` +
            "limitations in the model or factors not captured " +
            "by its input features. It does not establish " +
            "that the player is overpriced.";
    } else {
        explanation =
            `The model's estimate for ${name} matches the ` +
            "listed valuation. Agreement does not establish " +
            "that the valuation is accurate or that the " +
            "player is the best signing.";
    }

    return explanation;
}

/**
 * Prepare a budget explanation using the listed valuation.
 */
export function getValuationBudgetNote(player) {
    if (!player ||
        !isPositiveValuation(player.market_value_in_eur)) {
        return null;
    }

    return (
        "Squad budget calculations use the listed valuation of " +
        `${formatCurrency(player.market_value_in_eur)}, ` +
        "not the model-predicted valuation."
    );
}

/**
 * Extract model information without assuming a particular experiment.
 */
export function getValuationModelInfo(metadata) {
    const model = metadata?.prediction_model;

    if (!model || typeof model !== "object") {
        return null;
    }

    const metrics = model.holdout_metrics ?? {};

    const configurationLabels = {
        A: "FC26 player attributes",
        B: "FC26 attributes and historical performance"
    };

    const configuration = Object.hasOwn(
        configurationLabels,
        model.configuration
    )
        ? configurationLabels[model.configuration]
        : "Model configuration unavailable";

    return {
        experimentId: model.experiment_id ?? "Unknown",
        modelName: model.model_name ?? "Unknown model",
        configuration,
        targetTransformation:
            model.target_transformation ?? "Unknown",
        selectionMetric:
            model.selection_metric ?? "Unknown",
        status: model.status ?? "Unknown",
        snapshotDate: metadata.snapshot_date ?? null,
        metrics: {
            mae: Number.isFinite(metrics.mae) &&
                metrics.mae >= 0
                ? metrics.mae
                : null,

            rmse: Number.isFinite(metrics.rmse) &&
                metrics.rmse >= 0
                ? metrics.rmse
                : null,

            r2: Number.isFinite(metrics.r2) &&
                metrics.r2 <= 1
                ? metrics.r2
                : null
        }
    };
}

const VALUATION_CHART_LAYOUT = Object.freeze({
    width: 1000,
    height: 620,
    margin: {
        top: 35,
        right: 35,
        bottom: 75,
        left: 100
    },
    pointRadius: 3,
    selectedRadius: 5,
    selectionRingRadius: 8,
    pointOpacity: 0.45,
    dimmedOpacity: 0.16
});

/**
 * Render the valuation direction legend.
 */
function renderValuationLegend(container) {
    const legendItems = [
        {
            key: "above",
            ...getValuationCategoryStyle("above")
        },
        {
            key: "below",
            ...getValuationCategoryStyle("below")
        },
        {
            key: "equal",
            ...getValuationCategoryStyle("equal")
        },
        {
            key: "reference",
            label: "Equal valuation reference line"
        }
    ];

    const items = d3.select(container)
        .selectAll(".valuation-legend-item")
        .data(legendItems, item => item.key)
        .join("div")
        .attr("class", "valuation-legend-item");

    items.selectAll("*").remove();

    items.append("span")
        .attr("class", item =>
            item.key === "reference"
                ? "valuation-legend-reference"
                : "valuation-legend-marker"
        )
        .attr("aria-hidden", "true")
        .style("background-color", item =>
            item.key === "reference"
                ? null
                : item.color
        );

    items.append("span")
        .text(item => item.label);
}

/**
 * Create a readable tooltip description for a valuation point.
 */
function getValuationTooltipRows(point) {
    return [
        {
            label: "Club",
            value: point.player.club_name ?? "Unknown"
        },
        {
            label: "Position",
            value: point.player.primary_position ?? "Unknown"
        },
        {
            label: "Overall rating",
            value: point.player.overall ?? "Unknown"
        },
        {
            label: "Listed valuation",
            value: formatCurrency(point.listed)
        },
        {
            label: "Predicted valuation",
            value: formatCurrency(point.predicted)
        },
        {
            label: "Valuation gap",
            value: formatValuationGap(point.gap)
        },
        {
            label: "Percentage difference",
            value: formatValuationPercentage(
                point.percentageGap
            )
        }
    ];
}

/**
 * Create the valuation scatterplot and its interaction handlers.
 *
 * The parent component supplies filtered players and shared
 * selection state through the render and updateSelection methods.
 */
export function createValuationScatterplot(
    container,
    legendContainer,
    appState
) {
    if (!container || !legendContainer || !appState) {
        throw new Error(
            "Required valuation scatterplot elements are missing."
        );
    }

    const root = d3.select(container);
    const initialState = appState.getState();

    // Calculate the domain once using the complete player population.
    const domain = getValuationDomain(initialState.players);

    renderValuationLegend(legendContainer);

    // An unavailable prediction dataset should not prevent
    // the rest of the scouting interface from functioning.
    if (!domain) {
        return {
            render() {},
            updateSelection() {},
            destroy() {
                root.selectAll("*").remove();

                d3.select(legendContainer)
                    .selectAll("*")
                    .remove();
            }
        };
    }

    const layout = VALUATION_CHART_LAYOUT;

    const innerWidth =
        layout.width -
        layout.margin.left -
        layout.margin.right;

    const innerHeight =
        layout.height -
        layout.margin.top -
        layout.margin.bottom;

    const ticks = getValuationTicks(domain);

    // Identical monetary domains make the equality line meaningful.
    const xScale = d3.scaleLog()
        .domain(domain)
        .range([0, innerWidth]);

    const yScale = d3.scaleLog()
        .domain(domain)
        .range([innerHeight, 0]);

    const svg = root.append("svg")
        .attr(
            "viewBox",
            `0 0 ${layout.width} ${layout.height}`
        )
        .attr("role", "group")
        .attr(
            "aria-label",
            "Scatterplot comparing listed and predicted " +
            "player market valuations"
        )
        .attr("class", "valuation-chart-svg");

    svg.append("desc")
        .text(
            "Each point represents a player. Both axes use " +
            "logarithmic scales. Points above the equality " +
            "line have predictions higher than their listed " +
            "valuations. Players can also be selected using " +
            "the scouting results table."
        );

    const plot = svg.append("g")
        .attr(
            "transform",
            `translate(${layout.margin.left},` +
            `${layout.margin.top})`
        );

    // The transparent background supports deselection.
    plot.append("rect")
        .attr("class", "valuation-plot-background")
        .attr("width", innerWidth)
        .attr("height", innerHeight)
        .attr("fill", "transparent")
        .on("click", () => {
            appState.selectPlayer(null);
        });

    // Grid lines provide monetary reference points.
    const xGrid = d3.axisBottom(xScale)
        .tickValues(ticks)
        .tickSize(-innerHeight)
        .tickFormat(() => "");

    const yGrid = d3.axisLeft(yScale)
        .tickValues(ticks)
        .tickSize(-innerWidth)
        .tickFormat(() => "");

    plot.append("g")
        .attr("class", "valuation-grid")
        .attr(
            "transform",
            `translate(0,${innerHeight})`
        )
        .attr("pointer-events", "none")
        .call(xGrid);

    plot.append("g")
        .attr("class", "valuation-grid")
        .attr("pointer-events", "none")
        .call(yGrid);

    // The reference line represents predicted = listed.
    plot.append("line")
        .attr("class", "valuation-equality-line")
        .attr("x1", xScale(domain[0]))
        .attr("y1", yScale(domain[0]))
        .attr("x2", xScale(domain[1]))
        .attr("y2", yScale(domain[1]))
        .attr("pointer-events", "none");

    const xAxis = d3.axisBottom(xScale)
        .tickValues(ticks)
        .tickFormat(formatCurrency)
        .tickSizeOuter(0);

    const yAxis = d3.axisLeft(yScale)
        .tickValues(ticks)
        .tickFormat(formatCurrency)
        .tickSizeOuter(0);

    plot.append("g")
        .attr("class", "valuation-axis")
        .attr(
            "transform",
            `translate(0,${innerHeight})`
        )
        .call(xAxis);

    plot.append("g")
        .attr("class", "valuation-axis")
        .call(yAxis);

    // Axis titles identify the two different valuation sources.
    plot.append("text")
        .attr("class", "valuation-axis-label")
        .attr("x", innerWidth / 2)
        .attr("y", innerHeight + 55)
        .attr("text-anchor", "middle")
        .text("Listed market valuation (€)");

    plot.append("text")
        .attr("class", "valuation-axis-label")
        .attr(
            "transform",
            `translate(-75,${innerHeight / 2}) rotate(-90)`
        )
        .attr("text-anchor", "middle")
        .text("Predicted market valuation (€)");

    // Region labels reinforce the meaning of the point colors.
    plot.append("text")
        .attr(
            "class",
            "valuation-region-label valuation-region-above"
        )
        .attr("x", 15)
        .attr("y", 20)
        .attr("pointer-events", "none")
        .text("Predicted above listed");

    plot.append("text")
        .attr(
            "class",
            "valuation-region-label valuation-region-below"
        )
        .attr("x", innerWidth - 15)
        .attr("y", innerHeight - 15)
        .attr("text-anchor", "end")
        .attr("pointer-events", "none")
        .text("Predicted below listed");

    const pointLayer = plot.append("g")
        .attr("class", "valuation-point-layer");

    // Keep the selected-player outline above all other points.
    const selectionLayer = plot.append("g")
        .attr("class", "valuation-selection-layer")
        .attr("pointer-events", "none");

    const selectionRing = selectionLayer.append("circle")
        .attr("class", "valuation-selection-ring")
        .attr("r", layout.selectionRingRadius)
        .attr("fill", "none")
        .attr("display", "none");

    const selectionPoint = selectionLayer.append("circle")
        .attr("class", "valuation-selected-point")
        .attr("r", layout.selectedRadius)
        .attr("display", "none");

    const tooltip = root.append("div")
        .attr("class", "valuation-tooltip")
        .attr("role", "tooltip")
        .property("hidden", true);

    const tooltipTitle = tooltip.append("strong")
        .attr("class", "valuation-tooltip-title");

    const tooltipDetails = tooltip.append("div")
        .attr("class", "valuation-tooltip-details");

    let visiblePoints = [];

    /**
     * Keep the tooltip within the chart's available width.
     */
    function positionTooltip(event) {
        const bounds = container.getBoundingClientRect();
        const tooltipNode = tooltip.node();

        const offset = 14;

        const pointerX =
            event.clientX - bounds.left;

        const pointerY =
            event.clientY - bounds.top;

        let left = pointerX + offset;
        let top = pointerY + offset;

        if (
            left + tooltipNode.offsetWidth >
            container.clientWidth
        ) {
            left =
                pointerX -
                tooltipNode.offsetWidth -
                offset;
        }

        if (
            top + tooltipNode.offsetHeight >
            container.clientHeight
        ) {
            top =
                pointerY -
                tooltipNode.offsetHeight -
                offset;
        }

        const maximumLeft = Math.max(
            0,
            container.clientWidth -
            tooltipNode.offsetWidth
        );

        const maximumTop = Math.max(
            0,
            container.clientHeight -
            tooltipNode.offsetHeight
        );

        tooltip
            .style(
                "left",
                `${Math.max(0, Math.min(left, maximumLeft))}px`
            )
            .style(
                "top",
                `${Math.max(0, Math.min(top, maximumTop))}px`
            );
    }

    /**
     * Display player details using safe text-based DOM updates.
     */
    function showTooltip(event, point) {
        tooltipTitle.text(
            point.player.long_name ||
            point.player.short_name
        );

        const rows = tooltipDetails
            .selectAll(".valuation-tooltip-row")
            .data(
                getValuationTooltipRows(point),
                row => row.label
            )
            .join("div")
            .attr("class", "valuation-tooltip-row");

        rows.selectAll("*").remove();

        rows.append("span")
            .attr("class", "valuation-tooltip-label")
            .text(row => row.label);

        rows.append("strong")
            .text(row => row.value);

        tooltip.property("hidden", false);

        positionTooltip(event);
    }

    /**
     * Hide the tooltip when the pointer leaves a point.
     */
    function hideTooltip() {
        tooltip.property("hidden", true);
    }

    /**
     * Update selection without rebuilding the scatterplot.
     */
    function updateSelection(state) {
        const selectedId = state.selectedPlayerId;

        const selectedPoint = visiblePoints.find(
            point => point.player.player_id === selectedId
        );

        const hasSelection = Boolean(selectedPoint);

        pointLayer.selectAll(".valuation-point")
            .classed(
                "is-selected",
                point =>
                    point.player.player_id === selectedId
            )
            .attr("opacity", point => {
                if (!hasSelection) {
                    return layout.pointOpacity;
                }

                return point.player.player_id === selectedId
                    ? 1
                    : layout.dimmedOpacity;
            });

        if (!selectedPoint) {
            selectionRing.attr("display", "none");
            selectionPoint.attr("display", "none");

            return;
        }

        const x = xScale(selectedPoint.listed);
        const y = yScale(selectedPoint.predicted);

        const style = getValuationCategoryStyle(
            selectedPoint.category
        );

        selectionRing
            .attr("display", null)
            .attr("cx", x)
            .attr("cy", y);

        selectionPoint
            .attr("display", null)
            .attr("cx", x)
            .attr("cy", y)
            .attr("fill", style.color);
    }

    /**
     * Render the currently filtered player population.
     */
    function render(state) {
        hideTooltip();

        visiblePoints = getValuationPoints(
            state.filteredPlayers
        );

        // Key points by canonical player ID to preserve identity
        // when filters or sorting change.
        pointLayer.selectAll(".valuation-point")
            .data(
                visiblePoints,
                point => point.player.player_id
            )
            .join(
                enter => enter.append("circle")
                    .attr("class", "valuation-point")
                    .attr("r", layout.pointRadius)
                    .on("pointerenter", showTooltip)
                    .on("pointermove", positionTooltip)
                    .on("pointerleave", hideTooltip)
                    .on("click", (event, point) => {
                        event.stopPropagation();

                        const currentId =
                            appState.getState()
                                .selectedPlayerId;

                        const nextId =
                            currentId === point.player.player_id
                                ? null
                                : point.player.player_id;

                        appState.selectPlayer(nextId);
                    }),

                update => update,

                exit => exit.remove()
            )
            .attr("cx", point => xScale(point.listed))
            .attr("cy", point => yScale(point.predicted))
            .attr("fill", point =>
                VALUATION_CATEGORIES[point.category].color
            );

        updateSelection(state);
    }

    /**
     * Remove generated elements and their associated listeners.
     */
    function destroy() {
        root.selectAll("*").remove();

        d3.select(legendContainer)
            .selectAll("*")
            .remove();

        visiblePoints = [];
    }

    return {
        render,
        updateSelection,
        destroy
    };
}

/**
 * Format a snapshot or valuation date for display.
 */
function formatValuationDate(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return "Unknown date";
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (!Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value) {
        return "Unknown date";
    }

    return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: "UTC"
    });
}

/**
 * Format a model evaluation metric.
 */
function formatModelMetric(value, currency = false) {
    if (!Number.isFinite(value)) {
        return "Unavailable";
    }

    return currency
        ? formatCurrency(value)
        : value.toFixed(3);
}

/**
 * Render a reusable collection of labeled valuation metrics.
 */
function renderValuationMetrics(container, metrics) {
    const cards = d3.select(container)
        .selectAll(".valuation-metric-card")
        .data(metrics, metric => metric.key)
        .join("div")
        .attr("class", "valuation-metric-card")
        .attr(
            "data-category",
            metric => metric.category ?? null
        );

    cards.selectAll("*").remove();

    cards.append("span")
        .attr("class", "valuation-metric-label")
        .text(metric => metric.label);

    cards.append("strong")
        .attr("class", "valuation-metric-value")
        .text(metric => metric.value);

    cards.filter(metric => Boolean(metric.description))
        .append("span")
        .attr("class", "valuation-metric-description")
        .text(metric => metric.description);
}

/**
 * Display the current model and its held-out evaluation results.
 */
function renderValuationModel(elements, metadata) {
    const model = getValuationModelInfo(metadata);

    if (!model) {
        elements.modelName.textContent =
            "Valuation model information unavailable";

        elements.modelDescription.textContent =
            "Model metadata was not provided.";

        elements.modelStatus.textContent = "Unavailable";

        elements.modelStatus.dataset.status = "unknown";

        renderValuationMetrics(
            elements.modelMetrics,
            []
        );

        elements.modelNote.textContent =
            "Prediction reliability cannot be assessed " +
            "from the available metadata.";

        return;
    }

    elements.modelName.textContent =
        `${model.modelName} — Experiment ${model.experimentId}`;

    elements.modelDescription.textContent =
        `${model.configuration} · Snapshot: ` +
        formatValuationDate(model.snapshotDate);

    const status = String(model.status);

    elements.modelStatus.textContent =
        status.charAt(0).toUpperCase() +
        status.slice(1);

    elements.modelStatus.dataset.status =
        status.toLowerCase();

    renderValuationMetrics(
        elements.modelMetrics,
        [
            {
                key: "mae",
                label: "Test MAE",
                value: formatModelMetric(
                    model.metrics.mae,
                    true
                ),
                description:
                    "Average absolute prediction error"
            },
            {
                key: "rmse",
                label: "Test RMSE",
                value: formatModelMetric(
                    model.metrics.rmse,
                    true
                ),
                description:
                    "More sensitive to large errors"
            },
            {
                key: "r2",
                label: "Test R²",
                value: formatModelMetric(
                    model.metrics.r2
                ),
                description:
                    "Fit relative to a mean-value baseline"
            }
        ]
    );

    const transformationLabels = {
        raw: "Original monetary values",
        log1p: "Log-transformed monetary values"
    };

    const selectionLabels = {
        pooled_cv_mae:
            "Cross-validation mean absolute error"
    };

    const transformation =
        transformationLabels[model.targetTransformation] ??
        model.targetTransformation;

    const selection =
        selectionLabels[model.selectionMetric] ??
        model.selectionMetric;

    const provisionalNote =
        status.toLowerCase() === "provisional"
            ? " Model selection is provisional."
            : "";

    elements.modelNote.textContent =
        `Training target: ${transformation}. ` +
        `Selection criterion: ${selection}. ` +
        "The displayed metrics describe held-out " +
        "evaluation, not guaranteed accuracy for an " +
        "individual player." +
        provisionalNote;
}

/**
 * Display the valuation distribution for the filtered population.
 */
function renderValuationDistribution(
    container,
    distribution
) {
    const categories = [
        {
            key: "above",
            label: "Predicted above listed",
            count: distribution.above,
            percentage: distribution.abovePercentage
        },
        {
            key: "below",
            label: "Predicted below listed",
            count: distribution.below,
            percentage: distribution.belowPercentage
        },
        {
            key: "equal",
            label: "Equal valuation",
            count: distribution.equal,
            percentage: distribution.equalPercentage
        }
    ];

    const root = d3.select(container);

    root.selectAll("*").remove();

    const summary = root.append("div")
        .attr("class", "valuation-distribution-summary");

    const items = summary.selectAll(
        ".valuation-distribution-item"
    )
        .data(categories, category => category.key)
        .join("div")
        .attr(
            "class",
            "valuation-distribution-item"
        )
        .attr(
            "data-category",
            category => category.key
        );

    items.append("span")
        .attr(
            "class",
            "valuation-distribution-label"
        )
        .text(category => category.label);

    items.append("strong")
        .attr(
            "class",
            "valuation-distribution-count"
        )
        .text(category =>
            category.count.toLocaleString("en-US")
        );

    items.append("span")
        .attr(
            "class",
            "valuation-distribution-percentage"
        )
        .text(category =>
            `${category.percentage.toFixed(2)}%`
        );

    // A proportional bar summarizes the direction of predictions.
    const bar = root.append("div")
        .attr("class", "valuation-distribution-bar")
        .attr("role", "img")
        .attr(
            "aria-label",
            categories.map(category =>
                `${category.label}: ` +
                `${category.percentage.toFixed(2)}%`
            ).join("; ")
        )
        .property("hidden", distribution.total === 0);

    bar.selectAll(".valuation-distribution-segment")
        .data(
            categories.filter(
                category => category.count > 0
            ),
            category => category.key
        )
        .join("div")
        .attr(
            "class",
            "valuation-distribution-segment"
        )
        .style(
            "width",
            category => `${category.percentage}%`
        )
        .style(
            "background-color",
            category =>
                VALUATION_CATEGORIES[category.key].color
        )
        .attr("aria-hidden", "true");

    root.append("p")
        .attr("class", "valuation-muted")
        .text(
            distribution.total > 0
                ? "Percentages describe players with valid " +
                  "valuation pairs in the current filtered population."
                : "No valid valuation pairs are available " +
                  "for the current filtered population."
        );
}

/**
 * Update the chart count and unavailable-data message.
 */
function renderValuationPopulation(elements, state) {
    const distribution = getValuationDistribution(
        state.filteredPlayers
    );

    const visibleCount =
        distribution.total.toLocaleString("en-US");

    const totalCount =
        state.players.length.toLocaleString("en-US");

    elements.playerCount.textContent =
        distribution.total === state.players.length
            ? `${totalCount} players`
            : `${visibleCount} of ${totalCount} players`;

    renderValuationDistribution(
        elements.distribution,
        distribution
    );

    let message = "";

    if (state.filteredPlayers.length === 0) {
        message =
            "No players match the current scouting filters.";
    } else if (distribution.total === 0) {
        message =
            "No valid positive valuation pairs are " +
            "available for the matching players.";
    } else if (distribution.unavailable > 0) {
        const count =
            distribution.unavailable.toLocaleString("en-US");

        message =
            `${count} matching player(s) cannot be plotted ` +
            "because their listed or predicted valuation " +
            "is missing or invalid for a logarithmic scale.";
    }

    elements.chartStatus.textContent = message;

    elements.chartStatus.hidden =
        message.length === 0;
}

/**
 * Display the identity of the selected player.
 */
function renderValuationPlayerSummary(container, player) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    const identity = root.append("div")
        .attr("class", "valuation-player-identity");

    identity.append("h4")
        .text(
            player.long_name ||
            player.short_name ||
            "Unknown player"
        );

    identity.append("p")
        .attr("class", "valuation-muted")
        .text(
            `${player.club_name ?? "Unknown club"} · ` +
            `${player.primary_position ?? "Unknown position"}`
        );

    identity.append("p")
        .attr("class", "valuation-muted")
        .text(
            "Listed valuation date: " +
            formatValuationDate(player.valuation_date)
        );

    const rating = root.append("div")
        .attr("class", "valuation-player-rating");

    rating.append("span")
        .text("Overall");

    rating.append("strong")
        .text(
            Number.isFinite(player.overall)
                ? player.overall
                : "Unknown"
        );
}

/**
 * Render listed valuation, predicted valuation and their gap.
 */
function renderValuationSummary(container, comparison) {
    renderValuationMetrics(
        container,
        [
            {
                key: "listed",
                label: "Listed valuation",
                value: formatCurrency(comparison.listed),
                description: "Squad budget cost"
            },
            {
                key: "predicted",
                label: "Predicted valuation",
                value: formatCurrency(comparison.predicted),
                description: "Machine learning estimate"
            },
            {
                key: "gap",
                label: "Valuation gap",
                value: formatValuationGap(comparison.gap),
                description: formatValuationPercentage(
                    comparison.percentageGap
                ),
                category: comparison.category
            }
        ]
    );
}

/**
 * Render two monetary bars using the same linear scale.
 */
function renderValuationBars(container, player) {
    const bars = getValuationBars(player);

    const root = d3.select(container);

    root.selectAll("*").remove();

    root.append("p")
        .attr("class", "valuation-bars-heading")
        .text("Compare monetary magnitudes");

    const rows = root.selectAll(".valuation-bar-row")
        .data(bars, bar => bar.key)
        .join("div")
        .attr("class", "valuation-bar-row")
        .attr("data-series", bar => bar.key);

    const labels = rows.append("div")
        .attr("class", "valuation-bar-label");

    labels.append("span")
        .text(bar => bar.label);

    labels.append("strong")
        .text(bar => formatCurrency(bar.value));

    const tracks = rows.append("div")
        .attr("class", "valuation-bar-track")
        .attr("aria-hidden", "true");

    tracks.append("div")
        .attr("class", "valuation-bar-fill")
        .style(
            "width",
            bar => `${bar.percentage}%`
        );

    root.append("p")
        .attr("class", "valuation-muted")
        .text(
            "Both bars start at zero and use the same " +
            "linear monetary scale for this player."
        );
}

/**
 * Render the educational interpretation of a selected valuation.
 */
function renderValuationExplanation(
    elements,
    player,
    comparison
) {
    const insight = d3.select(elements.insight);

    insight.selectAll("*").remove();

    insight.attr(
        "data-category",
        comparison.category
    );

    const headings = {
        above: "Prediction exceeds listed valuation",
        below: "Prediction falls below listed valuation",
        equal: "Prediction matches listed valuation"
    };

    insight.append("strong")
        .text(headings[comparison.category]);

    insight.append("p")
        .text(getValuationInsight(player));

    const source = getPredictionSourceInfo(
        player.prediction_source
    );

    const sourceContainer = d3.select(
        elements.predictionSource
    );

    sourceContainer.selectAll("*").remove();

    // Clear any previous text nodes before adding the new source.
    sourceContainer.text("");

    sourceContainer.append("strong")
        .text(`${source.label}: `);

    sourceContainer.append("span")
        .text(source.description);

    elements.budgetNote.textContent =
        getValuationBudgetNote(player) ?? "";
}

/**
 * Update the selected-player valuation panel.
 */
function renderSelectedValuation(elements, state) {
    const player = state.selectedPlayer;

    elements.empty.hidden = Boolean(player);
    elements.content.hidden = !player;

    // Reset conditional content before displaying a new player.
    elements.analysis.hidden = true;
    elements.dataStatus.hidden = true;
    elements.dataStatus.textContent = "";

    if (!player) {
        return;
    }

    renderValuationPlayerSummary(
        elements.playerSummary,
        player
    );

    const comparison = getValuationComparison(player);

    if (!comparison) {
        elements.dataStatus.textContent =
            "A valid listed and predicted valuation pair " +
            "is unavailable for this player. A comparison " +
            "cannot be displayed.";

        elements.dataStatus.hidden = false;

        return;
    }

    renderValuationSummary(
        elements.summary,
        comparison
    );

    renderValuationBars(
        elements.bars,
        player
    );

    renderValuationExplanation(
        elements,
        player,
        comparison
    );

    elements.analysis.hidden = false;
}

/**
 * Connect the valuation visualization to shared application state.
 *
 * Coordinates model information, filtered valuation points,
 * population statistics, and selected-player analysis.
 */
export function createPlayerValuation(container, appState) {
    if (!container || !appState) {
        throw new Error(
            "Required player valuation component inputs are missing."
        );
    }

    // Collect the required elements within the valuation section.
    const selectors = {
        modelName: "#valuation-model-name",
        modelDescription: "#valuation-model-description",
        modelStatus: "#valuation-model-status",
        modelMetrics: "#valuation-model-metrics",
        modelNote: "#valuation-model-note",
        playerCount: "#valuation-player-count",
        distribution: "#valuation-distribution",
        legend: "#valuation-legend",
        scatterplot: "#valuation-scatterplot",
        chartStatus: "#valuation-chart-status",
        empty: "#valuation-empty",
        content: "#valuation-content",
        playerSummary: "#valuation-player-summary",
        dataStatus: "#valuation-data-status",
        analysis: "#valuation-analysis",
        summary: "#valuation-summary",
        bars: "#valuation-bars",
        insight: "#valuation-insight",
        predictionSource: "#valuation-prediction-source",
        budgetNote: "#valuation-budget-note"
    };

    const elements = {};

    for (const [key, selector] of Object.entries(selectors)) {
        const element = container.querySelector(selector);

        if (!element) {
            throw new Error(
                `Required valuation element missing: ${selector}`
            );
        }

        elements[key] = element;
    }

    const scatterplot = createValuationScatterplot(
        elements.scatterplot,
        elements.legend,
        appState
    );

    const initialState = appState.getState();

    // Model metadata remains constant during the current session.
    renderValuationModel(
        elements,
        initialState.metadata
    );

    // Populate the chart and individual analysis on initialization.
    scatterplot.render(initialState);

    renderValuationPopulation(
        elements,
        initialState
    );

    renderSelectedValuation(
        elements,
        initialState
    );

    /**
     * Update only the components affected by a state change.
     */
    function handleStateChange(state, changeType) {
        if (changeType === "filters") {
            scatterplot.render(state);

            renderValuationPopulation(
                elements,
                state
            );

            return;
        }

        if (changeType === "selection") {
            scatterplot.updateSelection(state);

            renderSelectedValuation(
                elements,
                state
            );
        }

        // Radar comparison changes do not affect primary valuation.
    }

    const unsubscribe = appState.subscribe(
        handleStateChange
    );

    /**
     * Remove the valuation component and its state subscription.
     */
    function destroy() {
        unsubscribe();

        scatterplot.destroy();

        const generatedContainers = [
            elements.modelMetrics,
            elements.distribution,
            elements.playerSummary,
            elements.summary,
            elements.bars,
            elements.insight,
            elements.predictionSource,
            elements.budgetNote
        ];

        for (const element of generatedContainers) {
            element.textContent = "";
        }

        elements.modelName.textContent =
            "Valuation prediction model";

        elements.modelDescription.textContent = "";
        elements.modelStatus.textContent = "";
        elements.modelNote.textContent = "";
        elements.playerCount.textContent = "";
        elements.chartStatus.textContent = "";
        elements.dataStatus.textContent = "";

        delete elements.modelStatus.dataset.status;
        delete elements.insight.dataset.category;

        elements.empty.hidden = false;
        elements.content.hidden = true;
        elements.analysis.hidden = true;
        elements.chartStatus.hidden = true;
        elements.dataStatus.hidden = true;
    }

    return {
        destroy
    };
}