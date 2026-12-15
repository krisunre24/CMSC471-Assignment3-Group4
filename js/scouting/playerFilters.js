/**
 * Interactive player filtering and scouting results.
 *
 * Connects filter controls, sorting, pagination, and player selection
 * to the shared application state through createPlayerFilters().
 */

import {
    DEFAULT_FILTERS,
    POSITION_GROUPS,
    formatCurrency
} from "../state.js";

const PAGE_SIZE = 20;
const EUROS_PER_MILLION = 1000000;
const SEARCH_DELAY_MS = 150;


/**
 * Return unique, nonempty dataset values in alphabetical order.
 */
function getUniqueValues(players, accessor) {
    return [...new Set(
        players
            .map(accessor)
            .filter(value =>
                typeof value === "string" &&
                value.trim() !== ""
            )
    )].sort((a, b) => a.localeCompare(b));
}

/**
 * Populate a dropdown while preserving its existing selection.
 */
function populateSelect(element, values, defaultLabel) {
    const previousValue = element.value;

    const options = [
        { value: "All", label: defaultLabel },
        ...values.map(value => ({
            value,
            label: value
        }))
    ];

    // Existing HTML options may not have D3-bound data.
    // Fall back to their native value when matching options.
    d3.select(element)
        .selectAll("option")
        .data(options, function(option) {
            return option?.value ?? this.value;
        })
        .join("option")
        .attr("value", option => option.value)
        .text(option => option.label);

    // Preserve the previous selection if it remains available.
    element.value = values.includes(previousValue)
        ? previousValue
        : "All";
}

/**
 * Read a numerical input, using a default for empty fields.
 */
function readNumber(element, defaultValue) {
    if (element.validity.badInput) {
        throw new Error("Enter a valid numerical value.");
    }

    if (element.value.trim() === "") {
        return defaultValue;
    }

    const value = Number(element.value);

    if (!Number.isFinite(value)) {
        throw new Error("Enter a valid numerical value.");
    }

    return value;
}


/**
 * Convert valuation inputs from millions to full euro amounts.
 */
function readValuation(element, defaultValue) {
    const value = readNumber(element, defaultValue);

    return value === Infinity
        ? Infinity
        : Math.round(value * EUROS_PER_MILLION);
}


/**
 * Initialize the scouting controls and paginated results table.
 */
export function createPlayerFilters(appState) {
    const initialState = appState.getState();
    const players = initialState.players;

    const controls = {
        search: document.querySelector("#player-search"),
        positionGroup: document.querySelector(
            "#position-group-filter"
        ),
        position: document.querySelector("#position-filter"),
        league: document.querySelector("#league-filter"),
        club: document.querySelector("#club-filter"),
        nationality: document.querySelector(
            "#nationality-filter"
        ),
        minimumRating: document.querySelector(
            "#minimum-rating"
        ),
        maximumRating: document.querySelector(
            "#maximum-rating"
        ),
        minimumValuation: document.querySelector(
            "#minimum-valuation"
        ),
        maximumValuation: document.querySelector(
            "#maximum-valuation"
        ),
        sortBy: document.querySelector("#player-sort"),
        reset: document.querySelector("#reset-filters")
    };

    const elements = {
        resultCount: document.querySelector(
            "#filter-result-count"
        ),
        error: document.querySelector("#filter-error"),
        tableBody: document.querySelector(
            "#player-results-body"
        ),
        emptyResults: document.querySelector(
            "#no-player-results"
        ),
        pageSummary: document.querySelector(
            "#results-page-summary"
        ),
        currentPage: document.querySelector("#current-page"),
        previousPage: document.querySelector("#previous-page"),
        nextPage: document.querySelector("#next-page")
    };

    let currentPage = 1;
    let searchTimer = null;

    // Store event cleanup functions for future component removal.
    const cleanupFunctions = [];


    /**
     * Attach an event listener and remember how to remove it, so destroy()
     * can clean up.
     */
    function addListener(element, eventType, callback) {
        element.addEventListener(eventType, callback);

        cleanupFunctions.push(() =>
            element.removeEventListener(eventType, callback)
        );
    }


    /**
     * Populate categorical filters from the actual player population.
     */
    function initializeOptions() {
        populateSelect(
            controls.positionGroup,
            Object.keys(POSITION_GROUPS),
            "All groups"
        );

        populateSelect(
            controls.position,
            getUniqueValues(
                players,
                player => player.primary_position
            ),
            "All positions"
        );

        populateSelect(
            controls.league,
            getUniqueValues(
                players,
                player => player.league_name
            ),
            "All leagues"
        );

        populateSelect(
            controls.club,
            getUniqueValues(
                players,
                player => player.club_name
            ),
            "All clubs"
        );

        populateSelect(
            controls.nationality,
            getUniqueValues(
                players,
                player => player.nationality_name
            ),
            "All nationalities"
        );
    }


    /** Show a validation message in the filter error area. */
    function showError(message) {
        elements.error.textContent = message;
        elements.error.hidden = false;
    }


    /** Hide the validation message. */
    function clearError() {
        elements.error.textContent = "";
        elements.error.hidden = true;
    }


    /**
     * Restrict specific positions to the selected positional group.
     */
    function updatePositionOptions(group) {
        const eligiblePlayers = group === "All"
            ? players
            : players.filter(player =>
                (POSITION_GROUPS[group] ?? [])
                    .includes(player.primary_position)
            );

        populateSelect(
            controls.position,
            getUniqueValues(
                eligiblePlayers,
                player => player.primary_position
            ),
            "All positions"
        );
    }


    /**
     * Restrict available clubs to the selected league.
     */
    function updateClubOptions(league) {
        const eligiblePlayers = league === "All"
            ? players
            : players.filter(player =>
                player.league_name === league
            );

        populateSelect(
            controls.club,
            getUniqueValues(
                eligiblePlayers,
                player => player.club_name
            ),
            "All clubs"
        );
    }


    /**
     * Read and validate all active controls before updating state.
     */
    function applyFilters() {
        try {
            const minimumRating = readNumber(
                controls.minimumRating,
                DEFAULT_FILTERS.minimumRating
            );

            const maximumRating = readNumber(
                controls.maximumRating,
                DEFAULT_FILTERS.maximumRating
            );

            const minimumValuation = readValuation(
                controls.minimumValuation,
                DEFAULT_FILTERS.minimumValuation
            );

            const maximumValuation = readValuation(
                controls.maximumValuation,
                DEFAULT_FILTERS.maximumValuation
            );

            if (
                !Number.isInteger(minimumRating) ||
                !Number.isInteger(maximumRating)
            ) {
                throw new Error(
                    "Overall ratings must be whole numbers."
                );
            }

            appState.updateFilters({
                search: controls.search.value,
                positionGroup: controls.positionGroup.value,
                position: controls.position.value,
                league: controls.league.value,
                club: controls.club.value,
                nationality: controls.nationality.value,
                minimumRating,
                maximumRating,
                minimumValuation,
                maximumValuation,
                sortBy: controls.sortBy.value
            });

            clearError();

        } catch (error) {
            showError(error.message);
        }
    }


    /**
     * Keep visible controls consistent with shared application state.
     */
    function synchronizeControls(filters) {
        controls.search.value = filters.search;

        controls.positionGroup.value = filters.positionGroup;
        updatePositionOptions(filters.positionGroup);
        controls.position.value = filters.position;

        controls.league.value = filters.league;
        updateClubOptions(filters.league);
        controls.club.value = filters.club;

        controls.nationality.value = filters.nationality;

        controls.minimumRating.value = filters.minimumRating;
        controls.maximumRating.value = filters.maximumRating;

        controls.minimumValuation.value =
            filters.minimumValuation / EUROS_PER_MILLION;

        controls.maximumValuation.value =
            filters.maximumValuation === Infinity
                ? ""
                : filters.maximumValuation / EUROS_PER_MILLION;

        controls.sortBy.value = filters.sortBy;
    }


    /**
     * Highlight the selected player in the results table.
     */
    function updateRowSelection(state) {
        d3.select(elements.tableBody)
            .selectAll(".player-result-row")
            .classed(
                "is-selected",
                player =>
                    player.player_id === state.selectedPlayerId
            )
            .select(".player-select-button")
            .attr(
                "aria-pressed",
                player =>
                    player.player_id === state.selectedPlayerId
            );
    }


    /**
     * Render only the current page of matching players.
     */
    function renderResults(state) {
        const matchingPlayers = state.filteredPlayers;
        const totalMatches = matchingPlayers.length;

        const totalPages = Math.max(
            1,
            Math.ceil(totalMatches / PAGE_SIZE)
        );

        currentPage = Math.min(
            Math.max(currentPage, 1),
            totalPages
        );

        const startIndex = (currentPage - 1) * PAGE_SIZE;
        const endIndex = Math.min(
            startIndex + PAGE_SIZE,
            totalMatches
        );

        const visiblePlayers = matchingPlayers.slice(
            startIndex,
            endIndex
        );

        const rows = d3.select(elements.tableBody)
            .selectAll(".player-result-row")
            .data(
                visiblePlayers,
                player => player.player_id
            )
            .join("tr")
            .attr("class", "player-result-row");

        // Rebuild only the cells belonging to the current page.
        rows.each(function(player) {
            const row = d3.select(this);

            row.selectAll("*").remove();

            row.append("td")
                .append("button")
                .attr("type", "button")
                .attr("class", "player-select-button")
                .attr(
                    "aria-label",
                    `Select ${player.long_name}`
                )
                .text(player.short_name)
                .on("click", event => {
                    event.stopPropagation();

                    togglePlayerSelection(player.player_id);
                });

            const values = [
                player.primary_position,
                player.club_name ?? "Unknown club",
                player.age,
                player.overall,
                player.potential,
                formatCurrency(player.market_value_in_eur)
            ];

            values.forEach(value => {
                row.append("td").text(value);
            });
        });

        rows.on("click", (event, player) => {
            togglePlayerSelection(player.player_id);
        });

        updateRowSelection(state);

        elements.emptyResults.hidden = totalMatches !== 0;

        elements.resultCount.textContent =
            `${totalMatches.toLocaleString()} of ` +
            `${state.players.length.toLocaleString()} ` +
            "players match your filters";

        elements.pageSummary.textContent = totalMatches === 0
            ? "Showing 0 players"
            : `Showing ${(startIndex + 1).toLocaleString()} ` +
              `\u2013 ${endIndex.toLocaleString()} of ` +
              `${totalMatches.toLocaleString()} players`;

        elements.currentPage.textContent =
            `Page ${currentPage} of ${totalPages}`;

        elements.previousPage.disabled = currentPage <= 1;

        elements.nextPage.disabled =
            currentPage >= totalPages;
    }


    /** Select a player, or deselect them if they are already selected. */
    function togglePlayerSelection(playerId) {
        const selectedId =
            appState.getState().selectedPlayerId;

        appState.selectPlayer(
            selectedId === playerId
                ? null
                : playerId
        );
    }


    /**
     * Navigate to the selected player's page when chosen on the chart.
     */
    function revealSelectedPlayer(state) {
        if (state.selectedPlayerId === null) {
            updateRowSelection(state);
            return;
        }

        const selectedIndex = state.filteredPlayers.findIndex(
            player =>
                player.player_id === state.selectedPlayerId
        );

        if (selectedIndex === -1) {
            updateRowSelection(state);
            return;
        }

        const selectedPage =
            Math.floor(selectedIndex / PAGE_SIZE) + 1;

        if (selectedPage !== currentPage) {
            currentPage = selectedPage;
            renderResults(state);
        } else {
            updateRowSelection(state);
        }
    }


    /**
     * Restore the default filters and clear pending search events.
     */
    function resetFilters() {
        clearTimeout(searchTimer);

        currentPage = 1;

        appState.resetFilters();
        appState.selectPlayer(null);

        const state = appState.getState();

        synchronizeControls(state.filters);
        renderResults(state);

        clearError();
    }


    /**
     * Register input, selection, and pagination interactions.
     */
    function bindEvents() {
        // A short debounce prevents repeated chart rendering
        // while the user is typing a player name.
        addListener(controls.search, "input", () => {
            clearTimeout(searchTimer);

            searchTimer = setTimeout(
                applyFilters,
                SEARCH_DELAY_MS
            );
        });

        addListener(
            controls.positionGroup,
            "change",
            () => {
                updatePositionOptions(
                    controls.positionGroup.value
                );

                applyFilters();
            }
        );

        addListener(controls.league, "change", () => {
            updateClubOptions(controls.league.value);

            applyFilters();
        });

        const remainingControls = [
            controls.position,
            controls.club,
            controls.nationality,
            controls.minimumRating,
            controls.maximumRating,
            controls.minimumValuation,
            controls.maximumValuation,
            controls.sortBy
        ];

        remainingControls.forEach(element => {
            addListener(element, "change", applyFilters);
        });

        addListener(
            controls.reset,
            "click",
            resetFilters
        );

        addListener(
            elements.previousPage,
            "click",
            () => {
                currentPage -= 1;

                renderResults(appState.getState());
            }
        );

        addListener(
            elements.nextPage,
            "click",
            () => {
                currentPage += 1;

                renderResults(appState.getState());
            }
        );
    }


    initializeOptions();
    synchronizeControls(initialState.filters);
    bindEvents();
    renderResults(initialState);

    const unsubscribe = appState.subscribe(
        (state, changeType) => {
            if (changeType === "filters") {
                currentPage = 1;

                synchronizeControls(state.filters);
                renderResults(state);

                clearError();

            } else if (changeType === "selection") {
                revealSelectedPlayer(state);
            }
        }
    );


    return {
        destroy() {
            clearTimeout(searchTimer);

            unsubscribe();

            cleanupFunctions.forEach(cleanup => cleanup());

            d3.select(elements.tableBody)
                .selectAll("*")
                .remove();
        }
    };
}