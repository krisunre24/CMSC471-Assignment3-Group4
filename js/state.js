/**
 * Shared application state.
 *
 * Stores player data, active filters, and player selections.
 * Components subscribe to changes instead of depending on each other.
 */

export const POSITION_GROUPS = {
    Forward: ["ST", "CF", "LW", "RW", "LS", "RS", "LF", "RF"],

    Midfielder: [
        "CM", "CAM", "CDM", "LM", "RM",
        "LCM", "RCM", "LAM", "RAM", "LDM", "RDM"
    ],

    Defender: [
        "CB", "LB", "RB", "LWB", "RWB", "LCB", "RCB"
    ],

    Goalkeeper: ["GK"]
};

const DEFAULT_FILTERS = Object.freeze({
    search: "",
    positionGroup: "All",
    league: "All",
    minimumRating: 0,
    maximumValuation: Infinity,
    sortBy: "rating"
});

/**
 * Map a detailed position abbreviation to a broader visual category.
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
 * Format monetary values without changing their underlying euro amounts.
 */
export function formatCurrency(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return "Unknown";
    }

    const absoluteValue = Math.abs(value);
    const sign = value < 0 ? "−" : "";

    if (absoluteValue >= 1000000) {
        return `${sign}€${Number((absoluteValue / 1000000).toFixed(2))}M`;
    }

    if (absoluteValue >= 1000) {
        return `${sign}€${Number((absoluteValue / 1000).toFixed(1))}K`;
    }

    return `${sign}€${absoluteValue.toLocaleString("en-US")}`;
}

/**
 * Create an independent state store shared by frontend components.
 */
export function createAppState(players, metadata) {
    const playerById = new Map(
        players.map(player => [player.player_id, player])
    );

    const subscribers = new Set();

    let selectedPlayerId = null;
    let comparisonPlayerId = null;
    let filters = { ...DEFAULT_FILTERS };

    /**
     * Apply the current filters without modifying the original dataset.
     */
    function getFilteredPlayers() {
        const search = filters.search.trim().toLowerCase();

        const filtered = players.filter(player => {
            const matchesSearch =
                !search ||
                player.short_name.toLowerCase().includes(search) ||
                player.long_name.toLowerCase().includes(search);

            const matchesPosition =
                filters.positionGroup === "All" ||
                getPositionGroup(player.primary_position) ===
                    filters.positionGroup;

            const matchesLeague =
                filters.league === "All" ||
                player.league_name === filters.league;

            const matchesRating =
                player.overall >= filters.minimumRating;

            const matchesValuation =
                player.market_value_in_eur <= filters.maximumValuation;

            return (
                matchesSearch &&
                matchesPosition &&
                matchesLeague &&
                matchesRating &&
                matchesValuation
            );
        });

        // Sorting a filtered copy preserves the original player ordering.
        switch (filters.sortBy) {
            case "price":
                filtered.sort(
                    (a, b) => a.market_value_in_eur - b.market_value_in_eur
                );
                break;

            case "valuationGap":
                filtered.sort(
                    (a, b) => b.valuation_gap_eur - a.valuation_gap_eur
                );
                break;

            case "potential":
                filtered.sort((a, b) => b.potential - a.potential);
                break;

            default:
                filtered.sort((a, b) => b.overall - a.overall);
        }

        return filtered;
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

    function notifySubscribers(changeType) {
        const currentState = getState();

        subscribers.forEach(callback => {
            callback(currentState, changeType);
        });
    }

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

    function updateFilters(updates) {
        filters = { ...filters, ...updates };

        notifySubscribers("filters");
    }

    function resetFilters() {
        filters = { ...DEFAULT_FILTERS };

        notifySubscribers("filters");
    }

    /**
     * Subscribe to future changes and return an unsubscribe function.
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