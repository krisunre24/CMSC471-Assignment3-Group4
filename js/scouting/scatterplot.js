/**
 * Interactive player rating versus market valuation scatterplot.
 *
 * Uses D3 scales, axes, SVG marks, keyed data joins, and shared state
 * to support player exploration and selection.
 */

import {
    formatCurrency,
    getPositionGroup
} from "../state.js";

const GROUP_COLORS = {
    Forward: "var(--color-forward)",
    Midfielder: "var(--color-midfielder)",
    Defender: "var(--color-defender)",
    Goalkeeper: "var(--color-goalkeeper)",
    Unknown: "var(--color-unknown)"
};

const CHART_WIDTH = 1000;
const CHART_HEIGHT = 520;

const MARGIN = {
    top: 24,
    right: 30,
    bottom: 65,
    left: 90
};

/**
 * Build the categorical legend using the same colors as the chart.
 */
function renderLegend(container, players) {
    const groups = [
        "Forward",
        "Midfielder",
        "Defender",
        "Goalkeeper"
    ];

    if (players.some(player =>
        getPositionGroup(player.primary_position) === "Unknown"
    )) {
        groups.push("Unknown");
    }

    const items = d3.select(container)
        .selectAll(".legend-item")
        .data(groups)
        .join("div")
        .attr("class", "legend-item");

    items.selectAll(".legend-marker")
        .data(group => [group])
        .join("span")
        .attr("class", "legend-marker")
        .style("background-color", group => GROUP_COLORS[group]);

    items.selectAll(".legend-label")
        .data(group => [group])
        .join("span")
        .attr("class", "legend-label")
        .text(group => group);
}

/**
 * Initialize a reusable scatterplot connected to shared application state.
 */
export function createScatterplot(container, legendContainer, appState) {
    const initialState = appState.getState();

    const width = CHART_WIDTH - MARGIN.left - MARGIN.right;
    const height = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;

    const root = d3.select(container);

    root.selectAll("*").remove();

    const svg = root.append("svg")
        .attr("viewBox", `0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`)
        .attr("role", "group")
        .attr("aria-label", "Player rating versus listed market valuation");

    const chart = svg.append("g")
        .attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

    // Keep the axis domains stable when filters change.
    // This preserves meaningful comparisons across different subsets.
    const ratingExtent = d3.extent(
        initialState.players,
        player => player.overall
    );

    const valuationExtent = d3.extent(
        initialState.players,
        player => player.market_value_in_eur
    );

    const xScale = d3.scaleLinear()
        .domain([
            ratingExtent[0] - 1,
            ratingExtent[1] + 1
        ])
        .nice()
        .range([0, width]);

    // Valuations span several orders of magnitude.
    // A logarithmic scale makes lower-valued players distinguishable.
    const yScale = d3.scaleLog()
        .domain([
            valuationExtent[0] / 1.15,
            valuationExtent[1] * 1.25
        ])
        .range([height, 0]);

    // Intermediate valuation ticks improve readability while preserving
    // the logarithmic scale and consistent monetary comparisons.
    const valuationTicks = [
        10000,
        50000,
        200000,
        1000000,
        5000000,
        20000000,
        100000000,
        200000000
    ].filter(value =>
        value >= yScale.domain()[0] &&
        value <= yScale.domain()[1]
    );

    // Draw the grid before the marks so it stays in the background.
    chart.append("g")
        .attr("class", "chart-grid")
        .call(
            d3.axisLeft(yScale)
                .tickValues(valuationTicks)
                .tickSize(-width)
                .tickFormat("")
        );

    chart.append("g")
        .attr("class", "chart-axis")
        .attr("transform", `translate(0,${height})`)
        .call(
            d3.axisBottom(xScale)
                .ticks(10)
                .tickFormat(d3.format("d"))
        );

    chart.append("g")
        .attr("class", "chart-axis")
        .call(
            d3.axisLeft(yScale)
                .tickValues(valuationTicks)
                .tickFormat(formatCurrency)
        );

    chart.append("text")
        .attr("class", "axis-label")
        .attr("x", width / 2)
        .attr("y", height + 48)
        .attr("text-anchor", "middle")
        .text("Overall player rating (FC26)");

    chart.append("text")
        .attr("class", "axis-label")
        .attr("transform", "rotate(-90)")
        .attr("x", -height / 2)
        .attr("y", -65)
        .attr("text-anchor", "middle")
        .text("Listed market valuation (EUR, log scale)");

    const pointsLayer = chart.append("g")
        .attr("class", "points-layer");

    // A separate layer keeps selection visible above dense point clusters.
    const selectionLayer = chart.append("g")
        .attr("class", "selection-layer");

    const tooltip = root.append("div")
        .attr("class", "chart-tooltip")
        .attr("role", "tooltip")
        .attr("hidden", true);

    renderLegend(legendContainer, initialState.players);

    /**
     * Keep the tooltip within the available chart container.
     */
    function positionTooltip(event) {
        const [pointerX, pointerY] = d3.pointer(event, container);

        const tooltipNode = tooltip.node();

        const maximumX = Math.max(
            0,
            container.clientWidth - tooltipNode.offsetWidth - 8
        );

        const maximumY = Math.max(
            0,
            container.clientHeight - tooltipNode.offsetHeight - 8
        );

        const left = Math.max(
            0,
            Math.min(pointerX + 14, maximumX)
        );

        const top = Math.max(
            0,
            Math.min(pointerY + 14, maximumY)
        );

        tooltip
            .style("left", `${left}px`)
            .style("top", `${top}px`);
    }

    /**
     * Fill the tooltip with the hovered player's details and show it next to
     * the pointer.
     */
    function showTooltip(event, player) {
        tooltip.selectAll("*").remove();

        // Use text rather than HTML interpolation for dataset values.
        tooltip.append("div")
            .attr("class", "tooltip-name")
            .text(player.short_name);

        tooltip.append("div")
            .attr("class", "tooltip-context")
            .text(
                `${player.club_name ?? "Unknown club"} · ` +
                `${player.primary_position}`
            );

        tooltip.append("div")
            .text(`Overall rating: ${player.overall}`);

        tooltip.append("div")
            .text(
                `Listed valuation: ${
                    formatCurrency(player.market_value_in_eur)
                }`
            );

        tooltip.append("div")
            .text(`Age: ${player.age}`);

        tooltip.attr("hidden", null);

        positionTooltip(event);
    }

    /** Hide the tooltip. */
    function hideTooltip() {
        tooltip.attr("hidden", true);
    }

    /**
     * Update selection styling without rebuilding every SVG mark.
     */
    function updateSelection(state) {
        const selectedId = state.selectedPlayerId;

        const visibleSelection = selectedId !== null &&
            state.filteredPlayers.some(
                player => player.player_id === selectedId
            );

        pointsLayer.selectAll(".player-point")
            .classed(
                "is-selected",
                player => player.player_id === selectedId
            )
            .classed(
                "is-dimmed",
                player =>
                    visibleSelection &&
                    player.player_id !== selectedId
            )
            .attr(
                "r",
                player => player.player_id === selectedId ? 5 : 3
            );

        const selectedData = visibleSelection
            ? [state.selectedPlayer]
            : [];

        selectionLayer.selectAll(".selection-marker")
            .data(selectedData, player => player.player_id)
            .join("circle")
            .attr("class", "selection-marker")
            .attr("cx", player => xScale(player.overall))
            .attr(
                "cy",
                player => yScale(player.market_value_in_eur)
            )
            .attr("r", 8);
    }

    /**
     * Update player marks using a keyed D3 data join.
     */
    function render(state) {
        hideTooltip();

        pointsLayer.selectAll(".player-point")
            .data(
                state.filteredPlayers,
                player => player.player_id
            )
            .join(
                enter => enter.append("circle")
                    .attr("class", "player-point")
                    .attr("r", 3)
                    .on("pointerenter", showTooltip)
                    .on("pointermove", positionTooltip)
                    .on("pointerleave", hideTooltip)
                    .on("click", (event, player) => {
                        event.stopPropagation();

                        const currentId =
                            appState.getState().selectedPlayerId;

                        // Clicking the selected player again clears selection.
                        appState.selectPlayer(
                            currentId === player.player_id
                                ? null
                                : player.player_id
                        );
                    }),

                update => update,

                exit => exit.remove()
            )
            .attr("cx", player => xScale(player.overall))
            .attr(
                "cy",
                player => yScale(player.market_value_in_eur)
            )
            .attr(
                "fill",
                player => GROUP_COLORS[
                    getPositionGroup(player.primary_position)
                ]
            );

        updateSelection(state);
    }

    // Clicking empty chart space clears the current player selection.
    svg.on("click", () => {
        appState.selectPlayer(null);
        hideTooltip();
    });

    const unsubscribe = appState.subscribe((state, changeType) => {
        if (changeType === "filters") {
            render(state);
        } else if (changeType === "selection") {
            updateSelection(state);
        }
    });

    render(initialState);

    // Allow the component to be removed cleanly during future integration.
    return {
        render,

        destroy() {
            unsubscribe();
            root.selectAll("*").remove();
        }
    };
}