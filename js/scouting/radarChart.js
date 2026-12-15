/**
 * Interactive player radar chart.
 *
 * Compares role-specific FC26 attributes using a fixed 0–100 scale.
 * Uses shared player selection and comparison state.
 */

import {
    normalizeSearchText,
    formatCurrency
} from "../state.js";


// Keep attribute order consistent across all player comparisons.
const RADAR_ATTRIBUTES = {
    outfield: [
        { key: "pace", label: "Pace" },
        { key: "shooting", label: "Shooting" },
        { key: "passing", label: "Passing" },
        { key: "dribbling", label: "Dribbling" },
        { key: "defending", label: "Defending" },
        { key: "physical", label: "Physical" }
    ],

    goalkeeper: [
        { key: "diving", label: "Diving" },
        { key: "handling", label: "Handling" },
        { key: "kicking", label: "Kicking" },
        { key: "reflexes", label: "Reflexes" },
        { key: "speed", label: "Speed" },
        { key: "positioning", label: "Positioning" }
    ]
};

const SEARCH_RESULT_LIMIT = 20;


/**
 * Identify the attribute set appropriate for a player.
 */
export function getRadarRole(player) {
    if (player?.is_goalkeeper === true) {
        return "goalkeeper";
    }

    if (player?.is_goalkeeper === false) {
        return "outfield";
    }

    return null;
}


/**
 * Check whether a rating is a valid number on the FC26 scale.
 */
function isValidRadarRating(value) {
    return (
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100
    );
}


/**
 * Retrieve attributes in their fixed, role-specific order.
 */
export function getRadarAttributes(player) {
    const role = getRadarRole(player);

    if (!role) {
        return [];
    }

    const attributes = player.radar_attributes ?? {};

    return RADAR_ATTRIBUTES[role].map(attribute => {
        const value = attributes[attribute.key];

        return {
            key: attribute.key,
            label: attribute.label,

            // Missing ratings must not be interpreted as zero.
            value: isValidRadarRating(value)
                ? value
                : null
        };
    });
}


/**
 * Determine whether a player has six valid radar attributes.
 */
export function hasCompleteRadarAttributes(player) {
    const attributes = getRadarAttributes(player);

    return (
        attributes.length === 6 &&
        attributes.every(attribute => attribute.value !== null)
    );
}


/**
 * Prevent duplicate, incompatible, or incomplete comparisons.
 */
export function canComparePlayers(primaryPlayer, comparisonPlayer) {
    if (!primaryPlayer || !comparisonPlayer) {
        return false;
    }

    if (
        !Number.isInteger(primaryPlayer.player_id) ||
        !Number.isInteger(comparisonPlayer.player_id)
    ) {
        return false;
    }

    return (
        primaryPlayer.player_id !== comparisonPlayer.player_id &&
        getRadarRole(primaryPlayer) === getRadarRole(comparisonPlayer) &&
        hasCompleteRadarAttributes(primaryPlayer) &&
        hasCompleteRadarAttributes(comparisonPlayer)
    );
}


/**
 * Prepare searchable names once when the radar component initializes.
 */
export function createRadarSearchIndex(players) {
    return players
        .filter(player => hasCompleteRadarAttributes(player))
        .map(player => ({
            player,
            role: getRadarRole(player),
            searchableName: normalizeSearchText(
                `${player.short_name ?? ""} ${player.long_name ?? ""}`
            )
        }));
}


/**
 * Find compatible comparison players across the full player dataset.
 */
export function searchComparisonPlayers(
    searchIndex,
    primaryPlayer,
    query,
    limit = SEARCH_RESULT_LIMIT
) {
    const search = normalizeSearchText(query);

    if (!Number.isInteger(limit) || limit < 1) {
        throw new Error("Invalid radar search result limit.");
    }

    if (
        !search ||
        !primaryPlayer ||
        !hasCompleteRadarAttributes(primaryPlayer)
    ) {
        return {
            players: [],
            totalMatches: 0
        };
    }

    const searchTerms = search.split(" ");
    const primaryRole = getRadarRole(primaryPlayer);

    const matches = searchIndex
        .filter(entry =>
            entry.role === primaryRole &&
            entry.player.player_id !== primaryPlayer.player_id &&
            searchTerms.every(term =>
                entry.searchableName.includes(term)
            )
        )
        .map(entry => entry.player);

    // Prioritize higher-rated players and resolve ties consistently.
    matches.sort((a, b) =>
        b.overall - a.overall ||
        a.short_name.localeCompare(b.short_name) ||
        a.player_id - b.player_id
    );

    return {
        players: matches.slice(0, limit),
        totalMatches: matches.length
    };
}


/**
 * Prepare exact attribute ratings and signed comparison differences.
 */
export function getRadarComparisonRows(
    primaryPlayer,
    comparisonPlayer = null
) {
    const primaryAttributes = getRadarAttributes(primaryPlayer);

    const comparisonIsValid = canComparePlayers(
        primaryPlayer,
        comparisonPlayer
    );

    const comparisonAttributes = comparisonIsValid
        ? getRadarAttributes(comparisonPlayer)
        : [];

    return primaryAttributes.map((attribute, index) => {
        const primaryValue = attribute.value;

        const comparisonValue = comparisonIsValid
            ? comparisonAttributes[index].value
            : null;

        const difference =
            primaryValue !== null &&
            comparisonValue !== null
                ? primaryValue - comparisonValue
                : null;

        return {
            key: attribute.key,
            label: attribute.label,
            primaryValue,
            comparisonValue,
            difference
        };
    });
}


/**
 * Summarize attribute advantages without declaring an overall winner.
 */
export function getRadarComparisonSummary(rows) {
    const summary = {
        primaryHigher: 0,
        comparisonHigher: 0,
        tied: 0,
        comparableAttributes: 0
    };

    rows.forEach(row => {
        if (!Number.isFinite(row.difference)) {
            return;
        }

        summary.comparableAttributes += 1;

        if (row.difference > 0) {
            summary.primaryHigher += 1;

        } else if (row.difference < 0) {
            summary.comparisonHigher += 1;

        } else {
            summary.tied += 1;
        }
    });

    return summary;
}


/**
 * Convert an attribute rating into a point on a radial axis.
 *
 * The first axis starts at the top, with subsequent axes
 * distributed clockwise around the chart.
 */
export function getRadarPoint(
    value,
    axisIndex,
    axisCount,
    radius
) {
    if (!isValidRadarRating(value)) {
        throw new Error("Invalid radar rating.");
    }

    if (
        !Number.isInteger(axisCount) ||
        axisCount < 3 ||
        !Number.isInteger(axisIndex) ||
        axisIndex < 0 ||
        axisIndex >= axisCount
    ) {
        throw new Error("Invalid radar axis configuration.");
    }

    if (!Number.isFinite(radius) || radius < 0) {
        throw new Error("Invalid radar radius.");
    }

    const angle = axisIndex * 2 * Math.PI / axisCount;
    const distance = value / 100 * radius;

    return {
        x: Math.sin(angle) * distance,
        y: -Math.cos(angle) * distance
    };
}


/* Radar chart visual rendering. */

const RADAR_LAYOUT = Object.freeze({
    width: 480,
    height: 420,
    centerX: 240,
    centerY: 210,
    radius: 140,
    labelRadius: 166
});

const RADAR_LEVELS = [20, 40, 60, 80, 100];

const RADAR_SERIES_STYLES = {
    primary: {
        color: "var(--color-accent)",
        dash: null,
        fillOpacity: 0.16
    },

    comparison: {
        color: "var(--color-defender)",
        dash: "7 4",
        fillOpacity: 0.12
    }
};


/**
 * Prepare the player series that can safely appear on the chart.
 */
export function getRadarSeries(
    primaryPlayer,
    comparisonPlayer = null
) {
    if (!hasCompleteRadarAttributes(primaryPlayer)) {
        return [];
    }

    const series = [
        {
            key: "primary",
            player: primaryPlayer,
            attributes: getRadarAttributes(primaryPlayer)
        }
    ];

    if (canComparePlayers(primaryPlayer, comparisonPlayer)) {
        series.push({
            key: "comparison",
            player: comparisonPlayer,
            attributes: getRadarAttributes(comparisonPlayer)
        });
    }

    return series;
}


/**
 * Convert a complete attribute series into SVG polygon coordinates.
 */
export function getRadarPolygonPoints(attributes, radius) {
    if (!Array.isArray(attributes) || attributes.length < 3) {
        throw new Error("Invalid radar polygon attributes.");
    }

    return attributes.map((attribute, index) => {
        const point = getRadarPoint(
            attribute.value,
            index,
            attributes.length,
            radius
        );

        return `${point.x},${point.y}`;
    }).join(" ");
}


/**
 * Position axis labels outside the outermost reference ring.
 */
function getAxisLabelPosition(index, axisCount) {
    const point = getRadarPoint(
        100,
        index,
        axisCount,
        RADAR_LAYOUT.labelRadius
    );

    let anchor = "middle";

    if (point.x > 10) {
        anchor = "start";

    } else if (point.x < -10) {
        anchor = "end";
    }

    return {
        x: point.x,
        y: point.y,
        anchor
    };
}


/**
 * Render the fixed reference rings and role-specific axes.
 */
function renderRadarAxes(gridLayer, axisLayer, attributes) {
    const axisCount = attributes.length;
    const radius = RADAR_LAYOUT.radius;

    // Each ring represents the same rating across all six axes.
    gridLayer.selectAll(".radar-grid-ring")
        .data(RADAR_LEVELS)
        .join("polygon")
        .attr("class", "radar-grid-ring")
        .attr("points", level =>
            getRadarPolygonPoints(
                attributes.map(() => ({ value: level })),
                radius
            )
        )
        .attr("fill", "none")
        .attr("stroke", "var(--color-border)")
        .attr("stroke-width", level => level === 100 ? 1.5 : 1);

    // Reference labels identify the shared numerical scale.
    gridLayer.selectAll(".radar-level-label")
        .data([0, ...RADAR_LEVELS])
        .join("text")
        .attr("class", "radar-level-label")
        .attr("x", 6)
        .attr("y", level => -(level / 100) * radius + 12)
        .attr("fill", "var(--color-text-muted)")
        .attr("font-size", 10)
        .text(level => level);

    const axes = axisLayer.selectAll(".radar-axis")
        .data(attributes, attribute => attribute.key)
        .join("g")
        .attr("class", "radar-axis");

    axes.selectAll("line")
        .data((attribute, index) => [
            { attribute, index }
        ])
        .join("line")
        .attr("x1", 0)
        .attr("y1", 0)
        .attr("x2", item =>
            getRadarPoint(
                100,
                item.index,
                axisCount,
                radius
            ).x
        )
        .attr("y2", item =>
            getRadarPoint(
                100,
                item.index,
                axisCount,
                radius
            ).y
        )
        .attr("stroke", "var(--color-border)");

    axes.selectAll("text")
        .data((attribute, index) => [
            { attribute, index }
        ])
        .join("text")
        .attr("class", "radar-axis-label")
        .attr("x", item =>
            getAxisLabelPosition(
                item.index,
                axisCount
            ).x
        )
        .attr("y", item =>
            getAxisLabelPosition(
                item.index,
                axisCount
            ).y
        )
        .attr("text-anchor", item =>
            getAxisLabelPosition(
                item.index,
                axisCount
            ).anchor
        )
        .attr("dominant-baseline", "middle")
        .attr("fill", "var(--color-text)")
        .attr("font-size", 13)
        .text(item => item.attribute.label);
}


/**
 * Render the player polygons using consistent comparison styles.
 */
function renderRadarPolygons(polygonLayer, series) {
    polygonLayer.selectAll(".radar-player-polygon")
        .data(series, item => item.key)
        .join("polygon")
        .attr("class", item =>
            `radar-player-polygon radar-${item.key}-polygon`
        )
        .attr("points", item =>
            getRadarPolygonPoints(
                item.attributes,
                RADAR_LAYOUT.radius
            )
        )
        .attr("fill", item =>
            RADAR_SERIES_STYLES[item.key].color
        )
        .attr("fill-opacity", item =>
            RADAR_SERIES_STYLES[item.key].fillOpacity
        )
        .attr("stroke", item =>
            RADAR_SERIES_STYLES[item.key].color
        )
        .attr("stroke-width", 2.5)
        .attr("stroke-dasharray", item =>
            RADAR_SERIES_STYLES[item.key].dash
        )
        .attr("stroke-linejoin", "round")
        .attr("pointer-events", "none");
}


/**
 * Position a tooltip near a marker while keeping it inside the chart.
 */
function positionRadarTooltip(container, tooltip, marker) {
    const containerBounds = container.getBoundingClientRect();
    const markerBounds = marker.getBoundingClientRect();
    const tooltipBounds = tooltip.node().getBoundingClientRect();

    const padding = 8;

    const markerX =
        markerBounds.left -
        containerBounds.left +
        markerBounds.width / 2;

    const markerY =
        markerBounds.top -
        containerBounds.top;

    const maximumLeft = Math.max(
        padding,
        containerBounds.width -
        tooltipBounds.width -
        padding
    );

    const left = Math.max(
        padding,
        Math.min(
            markerX + 12,
            maximumLeft
        )
    );

    let top = markerY - tooltipBounds.height - 12;

    if (top < padding) {
        top = markerY + markerBounds.height + 12;
    }

    const maximumTop = Math.max(
        padding,
        containerBounds.height -
        tooltipBounds.height -
        padding
    );

    top = Math.max(
        padding,
        Math.min(top, maximumTop)
    );

    tooltip
        .style("left", `${left}px`)
        .style("top", `${top}px`);
}


/**
 * Display exact ratings for mouse and keyboard interactions.
 */
function showRadarTooltip(
    container,
    tooltip,
    marker,
    item
) {
    tooltip.text("");

    tooltip.append("div")
        .attr("class", "tooltip-name")
        .text(
            item.player.long_name ??
            item.player.short_name ??
            "Unknown player"
        );

    tooltip.append("div")
        .attr("class", "tooltip-context")
        .text(
            `${item.player.club_name ?? "Unknown club"} · ` +
            `${item.player.primary_position ?? "Unknown position"}`
        );

    tooltip.append("div")
        .text(`${item.label}: ${item.value} / 100`);

    tooltip.attr("hidden", null);

    positionRadarTooltip(container, tooltip, marker);
}


/**
 * Render interactive markers at each player's attribute values.
 */
function renderRadarMarkers(
    markerLayer,
    series,
    container,
    tooltip
) {
    const markers = series.flatMap(item =>
        item.attributes.map((attribute, index) => {
            const point = getRadarPoint(
                attribute.value,
                index,
                item.attributes.length,
                RADAR_LAYOUT.radius
            );

            return {
                id: `${item.key}-${attribute.key}`,
                seriesKey: item.key,
                player: item.player,
                label: attribute.label,
                value: attribute.value,
                x: point.x,
                y: point.y
            };
        })
    );

    const markerGroups = markerLayer
        .selectAll(".radar-marker")
        .data(markers, item => item.id)
        .join("g")
        .attr("class", item =>
            `radar-marker radar-${item.seriesKey}-marker`
        )
        .attr("transform", item =>
            `translate(${item.x}, ${item.y})`
        )
        .attr("tabindex", 0)
        .attr("role", "img")
        .attr("aria-label", item =>
            `${item.player.short_name}, ` +
            `${item.label}: ${item.value} out of 100`
        );

    // A transparent hit area makes small markers easier to inspect.
    markerGroups.selectAll(".radar-marker-hit-area")
        .data(item => [item])
        .join("circle")
        .attr("class", "radar-marker-hit-area")
        .attr("r", 10)
        .attr("fill", "transparent");

    markerGroups.selectAll(".radar-marker-dot")
        .data(item => [item])
        .join("circle")
        .attr("class", "radar-marker-dot")
        .attr("r", 4)
        .attr("fill", item =>
            RADAR_SERIES_STYLES[item.seriesKey].color
        )
        .attr("stroke", "var(--color-background)")
        .attr("stroke-width", 1.5)
        .attr("pointer-events", "none");

    markerGroups
        .on("mouseenter focus", function(event, item) {
            d3.select(this)
                .classed("is-highlighted", true);

            showRadarTooltip(
                container,
                tooltip,
                this,
                item
            );
        })
        .on("mouseleave blur", function() {
            d3.select(this)
                .classed("is-highlighted", false);

            tooltip.attr("hidden", true);
        })
        .on("keydown", function(event) {
            if (event.key === "Escape") {
                tooltip.attr("hidden", true);

                d3.select(this)
                    .classed("is-highlighted", false);
            }
        });
}


/**
 * Identify each player using the same color and line style as the chart.
 */
function renderRadarLegend(legendContainer, series) {
    const items = d3.select(legendContainer)
        .selectAll(".radar-legend-item")
        .data(series, item => item.key)
        .join("div")
        .attr("class", "legend-item radar-legend-item");

    const swatches = items.selectAll("svg")
        .data(item => [item])
        .join("svg")
        .attr("width", 30)
        .attr("height", 12)
        .attr("viewBox", "0 0 30 12")
        .attr("aria-hidden", "true");

    swatches.selectAll("line")
        .data(item => [item])
        .join("line")
        .attr("x1", 1)
        .attr("x2", 29)
        .attr("y1", 6)
        .attr("y2", 6)
        .attr("stroke", item =>
            RADAR_SERIES_STYLES[item.key].color
        )
        .attr("stroke-width", 3)
        .attr("stroke-dasharray", item =>
            RADAR_SERIES_STYLES[item.key].dash
        );

    items.selectAll("span")
        .data(item => [item])
        .join("span")
        .text(item => item.player.short_name);
}


/**
 * Create the SVG renderer independently of application state.
 *
 * Call render(primaryPlayer, comparisonPlayer) to update the chart.
 * Call destroy() to remove its visual elements.
 */
export function createRadarRenderer(
    container,
    legendContainer
) {
    if (!container || !legendContainer) {
        throw new Error("Missing radar chart containers.");
    }

    const chart = d3.select(container);

    const svg = chart.append("svg")
        .attr("class", "player-radar-svg")
        .attr(
            "viewBox",
            `0 0 ${RADAR_LAYOUT.width} ${RADAR_LAYOUT.height}`
        )
        .attr("width", "100%")
        .attr("preserveAspectRatio", "xMidYMid meet")
        .attr("role", "group")
        .attr("aria-label", "Interactive player attribute radar chart");

    const root = svg.append("g")
        .attr(
            "transform",
            `translate(${RADAR_LAYOUT.centerX}, ` +
            `${RADAR_LAYOUT.centerY})`
        );

    // Keep chart layers separate so updates preserve drawing order.
    const gridLayer = root.append("g")
        .attr("class", "radar-grid-layer")
        .attr("aria-hidden", "true");

    const axisLayer = root.append("g")
        .attr("class", "radar-axis-layer")
        .attr("aria-hidden", "true");

    const polygonLayer = root.append("g")
        .attr("class", "radar-polygon-layer")
        .attr("aria-hidden", "true");

    const markerLayer = root.append("g")
        .attr("class", "radar-marker-layer");

    const tooltip = chart.append("div")
        .attr("class", "chart-tooltip radar-tooltip")
        .attr("role", "tooltip")
        .attr("hidden", true);


    /**
     * Update all chart layers using the current player selection.
     */
    function render(primaryPlayer, comparisonPlayer = null) {
        tooltip.attr("hidden", true);

        const series = getRadarSeries(
            primaryPlayer,
            comparisonPlayer
        );

        renderRadarLegend(legendContainer, series);

        if (series.length === 0) {
            svg.attr("hidden", true);

            gridLayer.selectAll("*").remove();
            axisLayer.selectAll("*").remove();
            polygonLayer.selectAll("*").remove();
            markerLayer.selectAll("*").remove();

            return;
        }

        svg.attr("hidden", null);

        svg.attr(
            "aria-label",
            series.length === 2
                ? `Attribute comparison: ${
                    series[0].player.short_name
                } and ${
                    series[1].player.short_name
                }`
                : `Player attributes: ${
                    series[0].player.short_name
                }`
        );

        renderRadarAxes(
            gridLayer,
            axisLayer,
            series[0].attributes
        );

        renderRadarPolygons(polygonLayer, series);

        renderRadarMarkers(
            markerLayer,
            series,
            container,
            tooltip
        );
    }


    /** Remove the chart, its tooltip and its legend entries from the page. */
    function destroy() {
        svg.remove();
        tooltip.remove();

        d3.select(legendContainer)
            .selectAll(".radar-legend-item")
            .remove();
    }

    return {
        render,
        destroy
    };
}


/* Radar comparison interface. */


/**
 * Format an attribute rating without replacing missing values with zero.
 */
export function formatRadarRating(value) {
    return isValidRadarRating(value)
        ? String(value)
        : "Unknown";
}


/**
 * Format a signed difference between two attribute ratings.
 */
export function formatRadarDifference(value) {
    if (!Number.isFinite(value)) {
        return "—";
    }

    if (value > 0) {
        return `+${value}`;
    }

    if (value < 0) {
        return `−${Math.abs(value)}`;
    }

    return "0";
}


/**
 * Explain the attribute set used by the selected player.
 */
export function getRadarRoleDescription(player) {
    const role = getRadarRole(player);

    if (role === "goalkeeper") {
        return (
            "Goalkeeper attributes: diving, handling, kicking, " +
            "reflexes, speed, and positioning. Compare this player " +
            "with other goalkeepers."
        );
    }

    if (role === "outfield") {
        return (
            "Outfield attributes: pace, shooting, passing, " +
            "dribbling, defending, and physical ability. Compare " +
            "these strengths across different outfield positions."
        );
    }

    return "The player's attribute type is unavailable.";
}


/**
 * Generate an educational interpretation of a valid comparison.
 */
export function getRadarInsight(
    primaryPlayer,
    comparisonPlayer
) {
    if (!canComparePlayers(primaryPlayer, comparisonPlayer)) {
        return null;
    }

    const rows = getRadarComparisonRows(
        primaryPlayer,
        comparisonPlayer
    );

    const summary = getRadarComparisonSummary(rows);

    const primaryName = primaryPlayer.short_name;
    const comparisonName = comparisonPlayer.short_name;

    const paragraphs = [
        `${primaryName} has higher ratings in ` +
        `${summary.primaryHigher} of the six attributes, while ` +
        `${comparisonName} leads in ` +
        `${summary.comparisonHigher}. They are tied in ` +
        `${summary.tied}.`
    ];

    // Identify the largest advantage for each player.
    const primaryAdvantages = rows
        .filter(row => row.difference > 0)
        .sort((a, b) => b.difference - a.difference);

    const comparisonAdvantages = rows
        .filter(row => row.difference < 0)
        .sort((a, b) => a.difference - b.difference);

    if (primaryAdvantages.length > 0) {
        const strongest = primaryAdvantages[0];

        paragraphs.push(
            `${primaryName}'s largest attribute advantage is ` +
            `${strongest.label.toLowerCase()} ` +
            `(${formatRadarDifference(strongest.difference)} points).`
        );
    }

    if (comparisonAdvantages.length > 0) {
        const strongest = comparisonAdvantages[0];

        paragraphs.push(
            `${comparisonName}'s largest attribute advantage is ` +
            `${strongest.label.toLowerCase()} ` +
            `(+${Math.abs(strongest.difference)} points).`
        );
    }

    // Connect attribute differences to the financial trade-off.
    const primaryValue = primaryPlayer.market_value_in_eur;
    const comparisonValue = comparisonPlayer.market_value_in_eur;

    if (
        Number.isFinite(primaryValue) &&
        Number.isFinite(comparisonValue) &&
        primaryValue > 0 &&
        comparisonValue > 0
    ) {
        const difference = Math.abs(
            primaryValue - comparisonValue
        );

        if (difference === 0) {
            paragraphs.push(
                "Both players have the same listed market valuation."
            );

        } else {
            const moreExpensive =
                primaryValue > comparisonValue
                    ? primaryName
                    : comparisonName;

            paragraphs.push(
                `${moreExpensive}'s listed market valuation is ` +
                `${formatCurrency(difference)} higher.`
            );
        }
    }

    paragraphs.push(
        "Consider which attributes and positions your squad needs. " +
        "Leading in more attributes does not automatically make " +
        "a player the better signing, and listed valuations are " +
        "not guaranteed transfer prices."
    );

    return paragraphs;
}


/**
 * Render a bounded set of eligible comparison search results.
 */
function renderRadarSearchResults(
    container,
    results,
    selectedComparisonId,
    onSelect
) {
    const resultContainer = d3.select(container);

    resultContainer.attr(
        "hidden",
        results.length === 0 ? true : null
    );

    const buttons = resultContainer
        .selectAll(".radar-search-result")
        .data(results, player => player.player_id)
        .join("button")
        .attr("class", "radar-search-result")
        .attr("type", "button")
        .attr("aria-pressed", player =>
            String(player.player_id === selectedComparisonId)
        )
        .classed("is-selected", player =>
            player.player_id === selectedComparisonId
        )
        .attr("aria-label", player =>
            `Compare with ${player.long_name}, ` +
            `${player.club_name ?? "Unknown club"}, ` +
            `${player.primary_position}, ` +
            `overall rating ${player.overall}`
        )
        .on("click", (event, player) => {
            onSelect(player.player_id);
        });

    const details = buttons
        .selectAll(".radar-result-details")
        .data(player => [player])
        .join("span")
        .attr("class", "radar-result-details");

    details.selectAll(".radar-result-name")
        .data(player => [player])
        .join("strong")
        .attr("class", "radar-result-name")
        .text(player => player.short_name);

    details.selectAll(".radar-result-context")
        .data(player => [player])
        .join("span")
        .attr("class", "radar-result-context")
        .text(player =>
            `${player.club_name ?? "Unknown club"} · ` +
            `${player.primary_position}`
        );

    buttons.selectAll(".radar-result-rating")
        .data(player => [player])
        .join("span")
        .attr("class", "radar-result-rating")
        .text(player => `${player.overall} OVR`);
}


/**
 * Render player identities and financial context above the radar.
 */
function renderRadarPlayerSummary(
    container,
    primaryPlayer,
    comparisonPlayer
) {
    const players = [];

    if (primaryPlayer) {
        players.push({
            key: "primary",
            label: "Primary player",
            player: primaryPlayer
        });
    }

    if (canComparePlayers(primaryPlayer, comparisonPlayer)) {
        players.push({
            key: "comparison",
            label: "Comparison player",
            player: comparisonPlayer
        });
    }

    const cards = d3.select(container)
        .selectAll(".radar-player-card")
        .data(players, item => item.key)
        .join("div")
        .attr("class", item =>
            `radar-player-card radar-${item.key}-card`
        );

    cards.selectAll(".radar-player-label")
        .data(item => [item])
        .join("p")
        .attr("class", "radar-player-label")
        .text(item => item.label);

    cards.selectAll(".radar-player-name")
        .data(item => [item])
        .join("h4")
        .attr("class", "radar-player-name")
        .text(item => item.player.short_name);

    cards.selectAll(".radar-player-context")
        .data(item => [item])
        .join("p")
        .attr("class", "radar-player-context")
        .text(item =>
            `${item.player.club_name ?? "Unknown club"} · ` +
            `${item.player.primary_position ?? "Unknown position"}`
        );

    const metrics = cards.selectAll(".radar-player-metrics")
        .data(item => [item])
        .join("dl")
        .attr("class", "radar-player-metrics");

    const facts = metrics.selectAll(".radar-player-fact")
        .data(item => [
            {
                key: "overall",
                label: "Overall rating",
                value: formatRadarRating(item.player.overall)
            },
            {
                key: "potential",
                label: "Potential rating",
                value: formatRadarRating(item.player.potential)
            },
            {
                key: "valuation",
                label: "Listed valuation",
                value: formatCurrency(
                    item.player.market_value_in_eur
                )
            }
        ], fact => fact.key)
        .join("div")
        .attr("class", "radar-player-fact");

    facts.selectAll("dt")
        .data(fact => [fact])
        .join("dt")
        .text(fact => fact.label);

    facts.selectAll("dd")
        .data(fact => [fact])
        .join("dd")
        .text(fact => fact.value);
}


/**
 * Render exact attribute ratings and signed differences.
 */
function renderRadarComparisonTable(
    head,
    body,
    primaryPlayer,
    comparisonPlayer
) {
    const comparisonIsValid = canComparePlayers(
        primaryPlayer,
        comparisonPlayer
    );

    const headers = [
        {
            key: "attribute",
            label: "Attribute"
        },
        {
            key: "primary",
            label: primaryPlayer.short_name
        }
    ];

    if (comparisonIsValid) {
        headers.push(
            {
                key: "comparison",
                label: comparisonPlayer.short_name
            },
            {
                key: "difference",
                label: "A − B"
            }
        );
    }

    const headerRow = d3.select(head)
        .selectAll("tr")
        .data([headers])
        .join("tr");

    headerRow.selectAll("th")
        .data(items => items, item => item.key)
        .join("th")
        .attr("scope", "col")
        .attr("class", item =>
            `radar-table-${item.key}`
        )
        .attr("title", item =>
            item.key === "difference"
                ? "Primary rating minus comparison rating"
                : null
        )
        .text(item => item.label);

    const rows = getRadarComparisonRows(
        primaryPlayer,
        comparisonPlayer
    );

    const tableRows = d3.select(body)
        .selectAll("tr")
        .data(rows, row => row.key)
        .join("tr");

    tableRows.selectAll("th")
        .data(row => [row])
        .join("th")
        .attr("scope", "row")
        .text(row => row.label);

    tableRows.selectAll("td")
        .data(row => {
            const cells = [
                {
                    key: "primary",
                    value: formatRadarRating(row.primaryValue),
                    higher: row.difference > 0
                }
            ];

            if (comparisonIsValid) {
                cells.push(
                    {
                        key: "comparison",
                        value: formatRadarRating(
                            row.comparisonValue
                        ),
                        higher: row.difference < 0
                    },
                    {
                        key: "difference",
                        value: formatRadarDifference(
                            row.difference
                        ),
                        difference: row.difference
                    }
                );
            }

            return cells;
        }, cell => cell.key)
        .join("td")
        .attr("class", cell => {
            const classes = [
                `radar-table-${cell.key}`
            ];

            if (cell.higher) {
                classes.push("is-higher-rating");
            }

            if (cell.key === "difference") {
                if (cell.difference > 0) {
                    classes.push("is-positive-difference");

                } else if (cell.difference < 0) {
                    classes.push("is-negative-difference");
                }
            }

            return classes.join(" ");
        })
        .text(cell => cell.value);
}


/**
 * Display educational guidance beneath the comparison.
 */
function renderRadarInsight(
    container,
    primaryPlayer,
    comparisonPlayer
) {
    const paragraphs = getRadarInsight(
        primaryPlayer,
        comparisonPlayer
    );

    const insight = d3.select(container);

    insight.attr(
        "hidden",
        paragraphs ? null : true
    );

    insight.selectAll("h4")
        .data(paragraphs ? ["Understanding the trade-off"] : [])
        .join("h4")
        .text(text => text);

    insight.selectAll("p")
        .data(paragraphs ?? [])
        .join("p")
        .text(text => text);
}


/* Radar component and shared state integration. */


/**
 * Connect radar rendering, comparison controls, and application state.
 */
export function createPlayerRadar(container, appState) {
    if (!container || !appState) {
        throw new Error("Missing radar component dependencies.");
    }

    // Locate the interface elements within the radar section.
    const elements = {
        empty: container.querySelector("#radar-empty"),
        content: container.querySelector("#radar-content"),
        search: container.querySelector("#radar-player-search"),
        searchHelp: container.querySelector("#radar-search-help"),
        searchStatus: container.querySelector("#radar-search-status"),
        searchResults: container.querySelector("#radar-search-results"),
        clearComparison: container.querySelector("#clear-radar-comparison"),
        summary: container.querySelector("#radar-player-summary"),
        roleDescription: container.querySelector("#radar-role-description"),
        dataStatus: container.querySelector("#radar-data-status"),
        analysis: container.querySelector("#radar-analysis"),
        chart: container.querySelector("#radar-chart"),
        legend: container.querySelector("#radar-legend"),
        tableHead: container.querySelector("#radar-table-head"),
        tableBody: container.querySelector("#radar-table-body"),
        insight: container.querySelector("#radar-insight")
    };

    // Fail early if the required HTML structure is incomplete.
    for (const [name, element] of Object.entries(elements)) {
        if (!element) {
            throw new Error(`Missing radar interface element: ${name}`);
        }
    }

    const renderer = createRadarRenderer(
        elements.chart,
        elements.legend
    );

    // Search the full dataset rather than the filtered scouting results.
    const searchIndex = createRadarSearchIndex(
        appState.getState().players
    );

    let previousPrimaryId = null;
    let isRendering = false;


    /**
     * Clear the comparison search without changing player selections.
     */
    function resetSearch() {
        elements.search.value = "";
        elements.searchStatus.textContent = "";

        renderRadarSearchResults(
            elements.searchResults,
            [],
            null,
            selectComparison
        );
    }


    /**
     * Update comparison search results for the current primary player.
     */
    function updateSearchResults() {
        const {
            selectedPlayer,
            comparisonPlayerId
        } = appState.getState();

        const query = elements.search.value;

        if (
            !selectedPlayer ||
            !hasCompleteRadarAttributes(selectedPlayer) ||
            !normalizeSearchText(query)
        ) {
            elements.searchStatus.textContent = "";

            renderRadarSearchResults(
                elements.searchResults,
                [],
                comparisonPlayerId,
                selectComparison
            );

            return;
        }

        const results = searchComparisonPlayers(
            searchIndex,
            selectedPlayer,
            query
        );

        if (results.totalMatches === 0) {
            elements.searchStatus.textContent =
                "No compatible players match your search.";

        } else if (results.totalMatches > results.players.length) {
            elements.searchStatus.textContent =
                `Showing ${results.players.length} of ` +
                `${results.totalMatches} compatible players. ` +
                "Refine your search to find a specific player.";

        } else {
            const label = results.totalMatches === 1
                ? "compatible player"
                : "compatible players";

            elements.searchStatus.textContent =
                `${results.totalMatches} ${label} found.`;
        }

        renderRadarSearchResults(
            elements.searchResults,
            results.players,
            comparisonPlayerId,
            selectComparison
        );
    }


    /**
     * Select a compatible comparison without changing the primary player.
     */
    function selectComparison(playerId) {
        const { selectedPlayer } = appState.getState();

        const comparisonPlayer = appState.getPlayerById(playerId);

        if (!canComparePlayers(selectedPlayer, comparisonPlayer)) {
            return;
        }

        resetSearch();

        appState.selectComparisonPlayer(playerId);

        // Return keyboard focus to a persistent control.
        elements.clearComparison.focus();
    }


    /**
     * Remove the comparison while preserving the primary selection.
     */
    function clearComparison() {
        resetSearch();

        appState.selectComparisonPlayer(null);

        elements.search.focus();
    }


    /**
     * Remove visual content when no primary player is selected.
     */
    function renderEmptyState() {
        elements.empty.hidden = false;
        elements.content.hidden = true;

        elements.search.disabled = true;
        elements.clearComparison.disabled = true;

        elements.roleDescription.textContent = "";
        elements.dataStatus.textContent = "";
        elements.dataStatus.hidden = true;

        elements.analysis.hidden = true;

        resetSearch();

        renderer.render(null);

        renderRadarPlayerSummary(
            elements.summary,
            null,
            null
        );

        d3.select(elements.tableHead)
            .selectAll("*")
            .remove();

        d3.select(elements.tableBody)
            .selectAll("*")
            .remove();

        renderRadarInsight(
            elements.insight,
            null,
            null
        );
    }


    /**
     * Synchronize all radar elements with the current player selections.
     */
    function render() {
        // Clearing an invalid comparison can trigger another state event.
        // Prevent nested rendering and read the updated state afterward.
        if (isRendering) {
            return;
        }

        isRendering = true;

        try {
            let state = appState.getState();

            if (
                state.comparisonPlayerId !== null &&
                !canComparePlayers(
                    state.selectedPlayer,
                    state.comparisonPlayer
                )
            ) {
                appState.selectComparisonPlayer(null);

                state = appState.getState();
            }

            const {
                selectedPlayer,
                selectedPlayerId,
                comparisonPlayer
            } = state;

            // Reset outdated search results when the primary player changes.
            if (selectedPlayerId !== previousPrimaryId) {
                resetSearch();

                previousPrimaryId = selectedPlayerId;
            }

            if (!selectedPlayer) {
                renderEmptyState();

                return;
            }

            elements.empty.hidden = true;
            elements.content.hidden = false;

            const hasCompleteAttributes =
                hasCompleteRadarAttributes(selectedPlayer);

            elements.search.disabled = !hasCompleteAttributes;

            elements.clearComparison.disabled = !comparisonPlayer;

            elements.roleDescription.textContent =
                getRadarRoleDescription(selectedPlayer);

            const role = getRadarRole(selectedPlayer);

            if (role === "goalkeeper") {
                elements.searchHelp.textContent =
                    "Search across the full dataset for another goalkeeper. " +
                    "Scouting filters do not restrict this search.";

            } else if (role === "outfield") {
                elements.searchHelp.textContent =
                    "Search across the full dataset for another outfield " +
                    "player. Scouting filters do not restrict this search.";

            } else {
                elements.searchHelp.textContent =
                    "Comparison search is unavailable for this player.";
            }

            renderRadarPlayerSummary(
                elements.summary,
                selectedPlayer,
                comparisonPlayer
            );

            // Do not draw a polygon when required attributes are missing.
            elements.dataStatus.hidden = hasCompleteAttributes;

            elements.dataStatus.textContent = hasCompleteAttributes
                ? ""
                : "Complete radar attributes are unavailable for this player.";

            elements.analysis.hidden = !hasCompleteAttributes;

            renderer.render(
                selectedPlayer,
                comparisonPlayer
            );

            renderRadarComparisonTable(
                elements.tableHead,
                elements.tableBody,
                selectedPlayer,
                comparisonPlayer
            );

            renderRadarInsight(
                elements.insight,
                selectedPlayer,
                comparisonPlayer
            );

            updateSearchResults();

        } finally {
            isRendering = false;
        }
    }


    /**
     * Respond only to state changes that affect radar selections.
     */
    function handleStateChange(_state, changeType) {
        if (
            changeType === "selection" ||
            changeType === "comparison"
        ) {
            render();
        }
    }

    elements.search.addEventListener(
        "input",
        updateSearchResults
    );

    elements.clearComparison.addEventListener(
        "click",
        clearComparison
    );

    const unsubscribe = appState.subscribe(handleStateChange);

    render();


    /**
     * Remove listeners and generated elements when the component is removed.
     */
    function destroy() {
        unsubscribe();

        elements.search.removeEventListener(
            "input",
            updateSearchResults
        );

        elements.clearComparison.removeEventListener(
            "click",
            clearComparison
        );

        renderEmptyState();

        renderer.destroy();
    }

    return {
        render,
        destroy
    };
}