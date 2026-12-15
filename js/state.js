/**
 * Shared application state.
 *
 * Stores player data, filters, sorting preferences, and selections.
 * Components subscribe to changes through createAppState().
 */

export const POSITION_GROUPS = {
    Forward: [
        "ST", "CF", "LW", "RW", "LS", "RS", "LF", "RF"
    ],

    Midfielder: [
        "CM", "CAM", "CDM", "LM", "RM",
        "LCM", "RCM", "LAM", "RAM", "LDM", "RDM"
    ],

    Defender: [
        "CB", "LB", "RB", "LWB", "RWB", "LCB", "RCB"
    ],

    Goalkeeper: ["GK"]
};


export const DEFAULT_FILTERS = Object.freeze({
    search: "",
    positionGroup: "All",
    position: "All",
    league: "All",
    club: "All",
    nationality: "All",
    minimumRating: 0,
    maximumRating: 100,
    minimumValuation: 0,
    maximumValuation: Infinity,
    sortBy: "rating"
});


/**
 * Map a detailed position to its broader visual category.
 */
export function getPositionGroup(position) {
    for (const [group, positions] of Object.entries(POSITION_GROUPS)) {
        if (positions.includes(position)) {
            return group;
        }
    }

    return "Unknown";
}


/**
 * Normalize names for case-insensitive and accent-insensitive search.
 */
export function normalizeSearchText(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()
        .replace(/\s+/g, " ");
}


/**
 * Format monetary values while preserving their underlying euro amounts.
 */
export function formatCurrency(value) {
    if (
        value === null ||
        value === undefined ||
        !Number.isFinite(value)
    ) {
        return "Unknown";
    }

    const absoluteValue = Math.abs(value);
    const sign = value < 0 ? "\u2212" : "";
    const currency = "\u20AC";

    if (absoluteValue >= 1000000) {
        return `${sign}${currency}${
            Number((absoluteValue / 1000000).toFixed(2))
        }M`;
    }

    if (absoluteValue >= 1000) {
        return `${sign}${currency}${
            Number((absoluteValue / 1000).toFixed(1))
        }K`;
    }

    return `${sign}${currency}${
        absoluteValue.toLocaleString("en-US")
    }`;
}


/**
 * Supported sorting rules for the scouting results.
 */
const SORT_COMPARATORS = {
    rating: (a, b) => b.overall - a.overall,

    ratingAscending: (a, b) => a.overall - b.overall,

    price: (a, b) =>
        a.market_value_in_eur - b.market_value_in_eur,

    priceDescending: (a, b) =>
        b.market_value_in_eur - a.market_value_in_eur,

    potential: (a, b) => b.potential - a.potential,

    ageAscending: (a, b) => a.age - b.age,

    ageDescending: (a, b) => b.age - a.age,

    valuationGap: (a, b) =>
        b.valuation_gap_eur - a.valuation_gap_eur,

    name: (a, b) =>
        a.short_name.localeCompare(b.short_name)
};


/**
 * Create an independent state store shared by frontend components.
 */
export function createAppState(players, metadata) {
    const playerById = new Map(
        players.map(player => [player.player_id, player])
    );

    // Normalize names once instead of repeating this work on every search.
    const searchIndex = new Map(
        players.map(player => [
            player.player_id,
            normalizeSearchText(
                `${player.short_name} ${player.long_name}`
            )
        ])
    );

    const subscribers = new Set();

    let selectedPlayerId = null;
    let comparisonPlayerId = null;
    let filters = { ...DEFAULT_FILTERS };

    // Cached results are invalidated only when filters change.
    let filteredPlayersCache = null;


    /**
     * Apply all active filters without modifying the original dataset.
     */
    function getFilteredPlayers() {
        if (filteredPlayersCache !== null) {
            return filteredPlayersCache;
        }

        const search = normalizeSearchText(filters.search);

        const searchTerms = search
            ? search.split(" ")
            : [];

        const filtered = players.filter(player => {
            const searchableName = searchIndex.get(player.player_id);

            const matchesSearch = searchTerms.every(
                term => searchableName.includes(term)
            );

            const matchesPositionGroup =
                filters.positionGroup === "All" ||
                getPositionGroup(player.primary_position) ===
                    filters.positionGroup;

            // Specific position filtering uses the player's primary position.
            const matchesPosition =
                filters.position === "All" ||
                player.primary_position === filters.position;

            const matchesLeague =
                filters.league === "All" ||
                player.league_name === filters.league;

            const matchesClub =
                filters.club === "All" ||
                player.club_name === filters.club;

            const matchesNationality =
                filters.nationality === "All" ||
                player.nationality_name === filters.nationality;

            const matchesRating =
                player.overall >= filters.minimumRating &&
                player.overall <= filters.maximumRating;

            const matchesValuation =
                player.market_value_in_eur >=
                    filters.minimumValuation &&
                player.market_value_in_eur <=
                    filters.maximumValuation;

            return (
                matchesSearch &&
                matchesPositionGroup &&
                matchesPosition &&
                matchesLeague &&
                matchesClub &&
                matchesNationality &&
                matchesRating &&
                matchesValuation
            );
        });

        const comparator = SORT_COMPARATORS[filters.sortBy];

        // Player IDs provide deterministic ordering when values are tied.
        filtered.sort((a, b) =>
            comparator(a, b) || a.player_id - b.player_id
        );

        filteredPlayersCache = Object.freeze(filtered);

        return filteredPlayersCache;
    }


    /**
     * Return a consistent view of the current application state.
     */
    function getState() {
        return {
            players,
            metadata,
            filters: { ...filters },
            selectedPlayerId,
            comparisonPlayerId,
            selectedPlayer: playerById.get(selectedPlayerId) ?? null,
            comparisonPlayer: playerById.get(comparisonPlayerId) ?? null,
            filteredPlayers: getFilteredPlayers()
        };
    }


    /**
     * Call every subscriber with a snapshot of the state and the kind of
     * change.
     */
    function notifySubscribers(changeType) {
        const currentState = getState();

        subscribers.forEach(callback => {
            callback(currentState, changeType);
        });
    }


    /**
     * Select a player by ID, or pass null to clear. Unknown IDs throw, and
     * selecting the current player does nothing.
     */
    function selectPlayer(playerId) {
        if (playerId !== null && !playerById.has(playerId)) {
            throw new Error(`Unknown player ID: ${playerId}`);
        }

        if (selectedPlayerId === playerId) {
            return;
        }

        selectedPlayerId = playerId;

        notifySubscribers("selection");
    }


    /**
     * Choose the second player to compare against, or pass null to
     * clear. Unknown IDs throw.
     */
    function selectComparisonPlayer(playerId) {
        if (playerId !== null && !playerById.has(playerId)) {
            throw new Error(`Unknown comparison player ID: ${playerId}`);
        }

        if (comparisonPlayerId === playerId) {
            return;
        }

        comparisonPlayerId = playerId;

        notifySubscribers("comparison");
    }


    /**
     * Reject invalid filter settings before updating shared state.
     */
    function validateFilters(candidate) {
        const {
            minimumRating,
            maximumRating,
            minimumValuation,
            maximumValuation
        } = candidate;

        if (
            !Number.isFinite(minimumRating) ||
            !Number.isFinite(maximumRating) ||
            minimumRating < 0 ||
            maximumRating > 100 ||
            minimumRating > maximumRating
        ) {
            throw new Error("Invalid player rating range.");
        }

        if (
            !Number.isFinite(minimumValuation) ||
            minimumValuation < 0 ||
            (
                !Number.isFinite(maximumValuation) &&
                maximumValuation !== Infinity
            ) ||
            maximumValuation < minimumValuation
        ) {
            throw new Error("Invalid market valuation range.");
        }

        if (!Object.hasOwn(SORT_COMPARATORS, candidate.sortBy)) {
            throw new Error(
                `Unsupported sorting option: ${candidate.sortBy}`
            );
        }
    }


    /**
     * Clear a primary selection if it is excluded by the active filters.
     */
    function clearHiddenSelection() {
        if (selectedPlayerId === null) {
            return;
        }

        const selectionIsVisible = getFilteredPlayers().some(
            player => player.player_id === selectedPlayerId
        );

        if (!selectionIsVisible) {
            selectedPlayerId = null;
        }
    }


    /**
     * Merge filter changes, validate them and notify subscribers only if a
     * value actually changed.
     */
    function updateFilters(updates) {
        const nextFilters = { ...filters, ...updates };

        validateFilters(nextFilters);

        // Avoid unnecessary rendering when no filter value has changed.
        const hasChanged = Object.keys(nextFilters).some(
            key => nextFilters[key] !== filters[key]
        );

        if (!hasChanged) {
            return;
        }

        const previousSelection = selectedPlayerId;

        filters = nextFilters;
        filteredPlayersCache = null;

        clearHiddenSelection();

        notifySubscribers("filters");

        // Keep existing selection-dependent components synchronized.
        if (selectedPlayerId !== previousSelection) {
            notifySubscribers("selection");
        }
    }


    /** Restore every filter to its default value. */
    function resetFilters() {
        updateFilters({ ...DEFAULT_FILTERS });
    }


    /**
     * Subscribe to state changes and return an unsubscribe function.
     */
    function subscribe(callback) {
        subscribers.add(callback);

        return () => subscribers.delete(callback);
    }


    return {
        getState,
        getFilteredPlayers,
        getPlayerById: playerId => playerById.get(playerId) ?? null,
        selectPlayer,
        selectComparisonPlayer,
        updateFilters,
        resetFilters,
        subscribe
    };
}