/**
 * Automated tests for shared scouting application state.
 *
 * Run: node --test tests/test_player_state.mjs
 *
 * Uses synthetic fixtures to verify filtering, sorting,
 * selection, validation, and state synchronization.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    createAppState,
    DEFAULT_FILTERS,
    getPositionGroup,
    normalizeSearchText,
    formatCurrency
} from "../js/state.js";


/**
 * Create independent fixtures for each test.
 * Monetary values are stored in full euros.
 */
function createFixtures() {
    return [
        {
            player_id: 1,
            short_name: "K. Mbappé",
            long_name: "Kylian Mbappé",
            primary_position: "ST",
            positions: ["ST", "LW"],
            league_name: "La Liga",
            club_name: "Real Madrid",
            nationality_name: "France",
            overall: 91,
            potential: 94,
            age: 26,
            market_value_in_eur: 180000000,
            valuation_gap_eur: -50000000
        },
        {
            player_id: 2,
            short_name: "E. Mbappé",
            long_name: "Ethan Mbappé",
            primary_position: "CM",
            positions: ["CM"],
            league_name: "Ligue 1",
            club_name: "Lille",
            nationality_name: "France",
            overall: 65,
            potential: 82,
            age: 18,
            market_value_in_eur: 5000000,
            valuation_gap_eur: 2000000
        },
        {
            player_id: 3,
            short_name: "V. van Dijk",
            long_name: "Virgil van Dijk",
            primary_position: "CB",
            positions: ["CB"],
            league_name: "Premier League",
            club_name: "Liverpool",
            nationality_name: "Netherlands",
            overall: 90,
            potential: 90,
            age: 33,
            market_value_in_eur: 23000000,
            valuation_gap_eur: 5000000
        },
        {
            player_id: 4,
            short_name: "Alisson",
            long_name: "Alisson Becker",
            primary_position: "GK",
            positions: ["GK"],
            league_name: "Premier League",
            club_name: "Liverpool",
            nationality_name: "Brazil",
            overall: 89,
            potential: 89,
            age: 32,
            market_value_in_eur: 20000000,
            valuation_gap_eur: 7000000
        },
        {
            player_id: 5,
            short_name: "R. Lewandowski",
            long_name: "Robert Lewandowski",
            primary_position: "ST",
            positions: ["ST"],
            league_name: "La Liga",
            club_name: "FC Barcelona",
            nationality_name: "Poland",
            overall: 88,
            potential: 88,
            age: 36,
            market_value_in_eur: 12000000,
            valuation_gap_eur: 3000000
        },
        {
            player_id: 6,
            short_name: "M. Salah",
            long_name: "Mohamed Salah",
            primary_position: "RM",
            positions: ["RM", "RW"],
            league_name: "Premier League",
            club_name: "Liverpool",
            nationality_name: "Egypt",
            overall: 91,
            potential: 91,
            age: 33,
            market_value_in_eur: 50000000,
            valuation_gap_eur: -10000000
        },
        {
            player_id: 7,
            short_name: "Test Defender",
            long_name: "Test Defender",
            primary_position: "RB",
            positions: ["RB"],
            league_name: null,
            club_name: null,
            nationality_name: "France",
            overall: 75,
            potential: 80,
            age: 22,
            market_value_in_eur: 1000000,
            valuation_gap_eur: 0
        }
    ];
}


function createTestState() {
    const players = createFixtures();

    return createAppState(players, {
        schema_version: 1,
        player_count: players.length
    });
}


function getIds(state) {
    return state.getFilteredPlayers()
        .map(player => player.player_id);
}


// --------------------------------------------------
// Utility functions
// --------------------------------------------------

test("maps positions to the correct positional groups", () => {
    assert.equal(getPositionGroup("ST"), "Forward");
    assert.equal(getPositionGroup("LW"), "Forward");
    assert.equal(getPositionGroup("CAM"), "Midfielder");
    assert.equal(getPositionGroup("CDM"), "Midfielder");
    assert.equal(getPositionGroup("CB"), "Defender");
    assert.equal(getPositionGroup("RWB"), "Defender");
    assert.equal(getPositionGroup("GK"), "Goalkeeper");
});


test("returns Unknown for an unsupported position", () => {
    assert.equal(getPositionGroup("INVALID"), "Unknown");
    assert.equal(getPositionGroup(null), "Unknown");
});


test("normalizes accents and capitalization", () => {
    assert.equal(
        normalizeSearchText("MBAPPÉ"),
        "mbappe"
    );
});


test("normalizes surrounding and repeated whitespace", () => {
    assert.equal(
        normalizeSearchText("  Kylian   Mbappé  "),
        "kylian mbappe"
    );
});


test("handles missing search text", () => {
    assert.equal(normalizeSearchText(null), "");
    assert.equal(normalizeSearchText(undefined), "");
});


test("formats euro values in millions", () => {
    assert.equal(formatCurrency(180000000), "€180M");
    assert.equal(formatCurrency(1250000), "€1.25M");
});


test("formats euro values in thousands", () => {
    assert.equal(formatCurrency(50000), "€50K");
    assert.equal(formatCurrency(12500), "€12.5K");
});


test("formats small and zero monetary values", () => {
    assert.equal(formatCurrency(500), "€500");
    assert.equal(formatCurrency(0), "€0");
});


test("formats negative valuation gaps", () => {
    assert.equal(formatCurrency(-5000000), "−€5M");
});


test("handles unavailable monetary values", () => {
    assert.equal(formatCurrency(null), "Unknown");
    assert.equal(formatCurrency(undefined), "Unknown");
    assert.equal(formatCurrency(NaN), "Unknown");
    assert.equal(formatCurrency(Infinity), "Unknown");
});


// --------------------------------------------------
// Initial state and player lookup
// --------------------------------------------------

test("initial state contains all players", () => {
    const state = createTestState();

    assert.equal(state.getFilteredPlayers().length, 7);
});


test("initial filters match the default configuration", () => {
    const state = createTestState();

    assert.deepEqual(
        state.getState().filters,
        DEFAULT_FILTERS
    );
});


test("initial selections are empty", () => {
    const state = createTestState().getState();

    assert.equal(state.selectedPlayerId, null);
    assert.equal(state.comparisonPlayerId, null);
    assert.equal(state.selectedPlayer, null);
    assert.equal(state.comparisonPlayer, null);
});


test("retrieves players using canonical player IDs", () => {
    const state = createTestState();

    assert.equal(
        state.getPlayerById(1).long_name,
        "Kylian Mbappé"
    );

    assert.equal(state.getPlayerById(999), null);
});


// --------------------------------------------------
// Name searching
// --------------------------------------------------

test("finds accented names without requiring accents", () => {
    const state = createTestState();

    state.updateFilters({ search: "Mbappe" });

    assert.deepEqual(getIds(state), [1, 2]);
});


test("search is case insensitive", () => {
    const state = createTestState();

    state.updateFilters({ search: "MBAPPE" });

    assert.deepEqual(getIds(state), [1, 2]);
});


test("search supports full player names", () => {
    const state = createTestState();

    state.updateFilters({ search: "Kylian Mbappe" });

    assert.deepEqual(getIds(state), [1]);
});


test("search supports terms in different orders", () => {
    const state = createTestState();

    state.updateFilters({ search: "Mbappe Kylian" });

    assert.deepEqual(getIds(state), [1]);
});


test("search ignores surrounding and repeated whitespace", () => {
    const state = createTestState();

    state.updateFilters({
        search: "  Virgil   Dijk  "
    });

    assert.deepEqual(getIds(state), [3]);
});


test("empty search returns all players", () => {
    const state = createTestState();

    state.updateFilters({ search: "   " });

    assert.equal(getIds(state).length, 7);
});


test("unmatched search returns an empty result", () => {
    const state = createTestState();

    state.updateFilters({ search: "zzzzzzzzz" });

    assert.deepEqual(getIds(state), []);
});


// --------------------------------------------------
// Categorical filtering
// --------------------------------------------------

test("filters forwards by primary positional group", () => {
    const state = createTestState();

    state.updateFilters({ positionGroup: "Forward" });

    assert.deepEqual(getIds(state), [1, 5]);
});


test("filters midfielders by primary positional group", () => {
    const state = createTestState();

    state.updateFilters({
        positionGroup: "Midfielder"
    });

    assert.deepEqual(getIds(state), [6, 2]);
});


test("filters defenders by primary positional group", () => {
    const state = createTestState();

    state.updateFilters({ positionGroup: "Defender" });

    assert.deepEqual(getIds(state), [3, 7]);
});


test("filters goalkeepers by primary positional group", () => {
    const state = createTestState();

    state.updateFilters({
        positionGroup: "Goalkeeper"
    });

    assert.deepEqual(getIds(state), [4]);
});


test("filters specific primary positions", () => {
    const state = createTestState();

    state.updateFilters({ position: "ST" });

    assert.deepEqual(getIds(state), [1, 5]);
});


test("specific position filter excludes secondary positions", () => {
    const state = createTestState();

    state.updateFilters({ position: "LW" });

    assert.deepEqual(getIds(state), []);
});


test("filters players by league", () => {
    const state = createTestState();

    state.updateFilters({ league: "Premier League" });

    assert.deepEqual(getIds(state), [6, 3, 4]);
});


test("filters players by club", () => {
    const state = createTestState();

    state.updateFilters({ club: "Liverpool" });

    assert.deepEqual(getIds(state), [6, 3, 4]);
});


test("filters players by nationality", () => {
    const state = createTestState();

    state.updateFilters({ nationality: "France" });

    assert.deepEqual(getIds(state), [1, 7, 2]);
});


test("missing club and league values do not break filtering", () => {
    const state = createTestState();

    assert.ok(getIds(state).includes(7));

    state.updateFilters({ league: "Premier League" });

    assert.ok(!getIds(state).includes(7));
});


// --------------------------------------------------
// Numerical and combined filtering
// --------------------------------------------------

test("applies minimum overall rating", () => {
    const state = createTestState();

    state.updateFilters({ minimumRating: 90 });

    assert.deepEqual(getIds(state), [1, 6, 3]);
});


test("applies maximum overall rating", () => {
    const state = createTestState();

    state.updateFilters({ maximumRating: 75 });

    assert.deepEqual(getIds(state), [7, 2]);
});


test("includes both rating range boundaries", () => {
    const state = createTestState();

    state.updateFilters({
        minimumRating: 88,
        maximumRating: 90
    });

    assert.deepEqual(getIds(state), [3, 4, 5]);
});


test("applies minimum market valuation", () => {
    const state = createTestState();

    state.updateFilters({
        minimumValuation: 50000000
    });

    assert.deepEqual(getIds(state), [1, 6]);
});


test("applies maximum market valuation", () => {
    const state = createTestState();

    state.updateFilters({
        maximumValuation: 20000000
    });

    assert.deepEqual(getIds(state), [4, 5, 7, 2]);
});


test("includes both valuation range boundaries", () => {
    const state = createTestState();

    state.updateFilters({
        minimumValuation: 12000000,
        maximumValuation: 20000000
    });

    assert.deepEqual(getIds(state), [4, 5]);
});


test("combines rating and valuation requirements", () => {
    const state = createTestState();

    state.updateFilters({
        minimumRating: 85,
        maximumValuation: 20000000
    });

    assert.deepEqual(getIds(state), [4, 5]);
});


test("combines positional group and specific position", () => {
    const state = createTestState();

    state.updateFilters({
        positionGroup: "Defender",
        position: "RB"
    });

    assert.deepEqual(getIds(state), [7]);
});


test("combines league, club, and nationality", () => {
    const state = createTestState();

    state.updateFilters({
        league: "Premier League",
        club: "Liverpool",
        nationality: "Brazil"
    });

    assert.deepEqual(getIds(state), [4]);
});


test("combines name search and categorical filters", () => {
    const state = createTestState();

    state.updateFilters({
        search: "Mbappe",
        league: "Ligue 1"
    });

    assert.deepEqual(getIds(state), [2]);
});


test("incompatible filters return no matching players", () => {
    const state = createTestState();

    state.updateFilters({
        positionGroup: "Goalkeeper",
        position: "ST"
    });

    assert.deepEqual(getIds(state), []);
});


test("partial filter updates preserve existing conditions", () => {
    const state = createTestState();

    state.updateFilters({
        league: "Premier League"
    });

    state.updateFilters({
        minimumRating: 90
    });

    assert.deepEqual(getIds(state), [6, 3]);
});


// --------------------------------------------------
// All nine sorting options
// --------------------------------------------------

const sortingCases = [
    ["rating", [1, 6, 3, 4, 5, 7, 2]],
    ["ratingAscending", [2, 7, 5, 4, 3, 1, 6]],
    ["price", [7, 2, 5, 4, 3, 6, 1]],
    ["priceDescending", [1, 6, 3, 4, 5, 2, 7]],
    ["potential", [1, 6, 3, 4, 5, 2, 7]],
    ["ageAscending", [2, 7, 1, 4, 3, 6, 5]],
    ["ageDescending", [5, 3, 6, 4, 1, 7, 2]],
    ["valuationGap", [4, 3, 5, 2, 7, 6, 1]],
    ["name", [4, 2, 1, 6, 5, 7, 3]]
];


for (const [sortBy, expectedIds] of sortingCases) {
    test(`sorts correctly using ${sortBy}`, () => {
        const state = createTestState();

        state.updateFilters({ sortBy });

        assert.deepEqual(getIds(state), expectedIds);
    });
}


test("sorting works with active filters", () => {
    const state = createTestState();

    state.updateFilters({
        league: "Premier League",
        sortBy: "price"
    });

    assert.deepEqual(getIds(state), [4, 3, 6]);
});


test("uses player IDs to resolve sorting ties", () => {
    const players = createFixtures().reverse();
    const state = createAppState(players, {});

    assert.deepEqual(
        getIds(state).slice(0, 2),
        [1, 6]
    );
});


test("sorting does not mutate the original dataset", () => {
    const players = createFixtures();

    const originalOrder = players.map(
        player => player.player_id
    );

    const state = createAppState(players, {});

    state.updateFilters({
        sortBy: "priceDescending"
    });

    assert.deepEqual(
        players.map(player => player.player_id),
        originalOrder
    );
});


// --------------------------------------------------
// Filter validation
// --------------------------------------------------

const invalidRatingCases = [
    { minimumRating: -1 },
    { maximumRating: 101 },
    { minimumRating: 90, maximumRating: 70 },
    { minimumRating: NaN },
    { maximumRating: Infinity },
    { minimumRating: "85" }
];


for (const [index, filters] of invalidRatingCases.entries()) {
    test(`rejects invalid rating range ${index + 1}`, () => {
        const state = createTestState();

        assert.throws(
            () => state.updateFilters(filters),
            /Invalid player rating range/
        );
    });
}


const invalidValuationCases = [
    { minimumValuation: -1 },
    { maximumValuation: -1 },
    {
        minimumValuation: 20000000,
        maximumValuation: 10000000
    },
    { minimumValuation: Infinity },
    { maximumValuation: NaN },
    { maximumValuation: -Infinity }
];


for (const [index, filters] of invalidValuationCases.entries()) {
    test(`rejects invalid valuation range ${index + 1}`, () => {
        const state = createTestState();

        assert.throws(
            () => state.updateFilters(filters),
            /Invalid market valuation range/
        );
    });
}


test("accepts an unlimited maximum valuation", () => {
    const state = createTestState();

    state.updateFilters({
        maximumValuation: Infinity
    });

    assert.equal(getIds(state).length, 7);
});


test("rejects unsupported sorting options", () => {
    const state = createTestState();

    assert.throws(
        () => state.updateFilters({
            sortBy: "invalidSort"
        }),
        /Unsupported sorting option/
    );
});


test("rejects inherited sorting property names", () => {
    const state = createTestState();

    assert.throws(
        () => state.updateFilters({
            sortBy: "toString"
        }),
        /Unsupported sorting option/
    );
});


test("invalid updates preserve previous valid filters", () => {
    const state = createTestState();

    state.updateFilters({ minimumRating: 85 });

    const previous = state.getState().filters;

    assert.throws(() => {
        state.updateFilters({ maximumRating: 70 });
    });

    assert.deepEqual(
        state.getState().filters,
        previous
    );
});


// --------------------------------------------------
// Player selection
// --------------------------------------------------

test("selects a valid player", () => {
    const state = createTestState();

    state.selectPlayer(1);

    assert.equal(state.getState().selectedPlayerId, 1);

    assert.equal(
        state.getState().selectedPlayer.long_name,
        "Kylian Mbappé"
    );
});


test("replaces an existing player selection", () => {
    const state = createTestState();

    state.selectPlayer(1);
    state.selectPlayer(4);

    assert.equal(state.getState().selectedPlayerId, 4);
});


test("clears the primary player selection", () => {
    const state = createTestState();

    state.selectPlayer(1);
    state.selectPlayer(null);

    assert.equal(state.getState().selectedPlayerId, null);
    assert.equal(state.getState().selectedPlayer, null);
});


test("rejects an unknown primary player ID", () => {
    const state = createTestState();

    assert.throws(
        () => state.selectPlayer(999),
        /Unknown player ID/
    );
});


test("selects a comparison player independently", () => {
    const state = createTestState();

    state.selectPlayer(1);
    state.selectComparisonPlayer(5);

    assert.equal(state.getState().selectedPlayerId, 1);
    assert.equal(state.getState().comparisonPlayerId, 5);
    assert.equal(
        state.getState().comparisonPlayer.player_id,
        5
    );
});


test("clears the comparison player independently", () => {
    const state = createTestState();

    state.selectPlayer(1);
    state.selectComparisonPlayer(5);
    state.selectComparisonPlayer(null);

    assert.equal(state.getState().selectedPlayerId, 1);
    assert.equal(state.getState().comparisonPlayer, null);
});


test("rejects an unknown comparison player ID", () => {
    const state = createTestState();

    assert.throws(
        () => state.selectComparisonPlayer(999),
        /Unknown comparison player ID/
    );
});


test("clears primary selection when filters exclude it", () => {
    const state = createTestState();

    state.selectPlayer(1);

    state.updateFilters({
        positionGroup: "Goalkeeper"
    });

    assert.equal(state.getState().selectedPlayer, null);
});


test("preserves primary selection when still visible", () => {
    const state = createTestState();

    state.selectPlayer(1);

    state.updateFilters({
        nationality: "France"
    });

    assert.equal(state.getState().selectedPlayerId, 1);
});


test("sorting preserves the selected player", () => {
    const state = createTestState();

    state.selectPlayer(1);

    state.updateFilters({ sortBy: "price" });

    assert.equal(state.getState().selectedPlayerId, 1);
});


// --------------------------------------------------
// Reset, caching, and state isolation
// --------------------------------------------------

test("reset restores default filters and all players", () => {
    const state = createTestState();

    state.updateFilters({
        search: "Mbappe",
        nationality: "France",
        sortBy: "price",
        minimumRating: 80
    });

    state.resetFilters();

    assert.deepEqual(
        state.getState().filters,
        DEFAULT_FILTERS
    );

    assert.equal(getIds(state).length, 7);
});


test("reuses cached results when filters are unchanged", () => {
    const state = createTestState();

    assert.strictEqual(
        state.getFilteredPlayers(),
        state.getFilteredPlayers()
    );
});


test("invalidates cached results after a filter change", () => {
    const state = createTestState();

    const previous = state.getFilteredPlayers();

    state.updateFilters({
        minimumRating: 85
    });

    assert.notStrictEqual(
        state.getFilteredPlayers(),
        previous
    );
});


test("selection changes preserve cached filter results", () => {
    const state = createTestState();

    const previous = state.getFilteredPlayers();

    state.selectPlayer(1);

    assert.strictEqual(
        state.getFilteredPlayers(),
        previous
    );
});


test("filtered result arrays cannot be mutated", () => {
    const state = createTestState();

    assert.ok(
        Object.isFrozen(state.getFilteredPlayers())
    );

    assert.throws(
        () => state.getFilteredPlayers().pop(),
        TypeError
    );
});


test("returned filter snapshots cannot modify internal filters", () => {
    const state = createTestState();

    const snapshot = state.getState();

    snapshot.filters.minimumRating = 99;

    assert.equal(
        state.getState().filters.minimumRating,
        0
    );
});


test("independent state stores do not share filter settings", () => {
    const first = createTestState();
    const second = createTestState();

    first.updateFilters({
        minimumRating: 90
    });

    assert.equal(getIds(first).length, 3);
    assert.equal(getIds(second).length, 7);
});


// --------------------------------------------------
// Subscription and component synchronization
// --------------------------------------------------

test("notifies subscribers when filters change", () => {
    const state = createTestState();
    const events = [];

    state.subscribe((snapshot, type) => {
        events.push({
            type,
            count: snapshot.filteredPlayers.length
        });
    });

    state.updateFilters({
        minimumRating: 90
    });

    assert.deepEqual(events, [
        { type: "filters", count: 3 }
    ]);
});


test("notifies subscribers when primary selection changes", () => {
    const state = createTestState();
    const events = [];

    state.subscribe((snapshot, type) => {
        events.push([
            type,
            snapshot.selectedPlayerId
        ]);
    });

    state.selectPlayer(1);

    assert.deepEqual(events, [
        ["selection", 1]
    ]);
});


test("notifies subscribers when comparison selection changes", () => {
    const state = createTestState();
    const events = [];

    state.subscribe((snapshot, type) => {
        events.push([
            type,
            snapshot.comparisonPlayerId
        ]);
    });

    state.selectComparisonPlayer(5);

    assert.deepEqual(events, [
        ["comparison", 5]
    ]);
});


test("notifies both filter and selection components when needed", () => {
    const state = createTestState();

    state.selectPlayer(1);

    const events = [];

    state.subscribe((snapshot, type) => {
        events.push([
            type,
            snapshot.selectedPlayerId
        ]);
    });

    state.updateFilters({
        positionGroup: "Goalkeeper"
    });

    assert.deepEqual(events, [
        ["filters", null],
        ["selection", null]
    ]);
});


test("does not notify subscribers for unchanged filters", () => {
    const state = createTestState();
    let notifications = 0;

    state.subscribe(() => {
        notifications += 1;
    });

    state.updateFilters({
        minimumRating: 0
    });

    assert.equal(notifications, 0);
});


test("does not notify subscribers for repeated selections", () => {
    const state = createTestState();
    let notifications = 0;

    state.subscribe(() => {
        notifications += 1;
    });

    state.selectPlayer(1);
    state.selectPlayer(1);

    assert.equal(notifications, 1);
});


test("invalid filter updates do not notify subscribers", () => {
    const state = createTestState();
    let notifications = 0;

    state.subscribe(() => {
        notifications += 1;
    });

    assert.throws(() => {
        state.updateFilters({
            minimumRating: 95,
            maximumRating: 70
        });
    });

    assert.equal(notifications, 0);
});


test("supports multiple independent subscribers", () => {
    const state = createTestState();

    let first = 0;
    let second = 0;

    state.subscribe(() => {
        first += 1;
    });

    state.subscribe(() => {
        second += 1;
    });

    state.selectPlayer(1);

    assert.equal(first, 1);
    assert.equal(second, 1);
});


test("unsubscribe prevents future notifications", () => {
    const state = createTestState();
    let notifications = 0;

    const unsubscribe = state.subscribe(() => {
        notifications += 1;
    });

    state.selectPlayer(1);

    unsubscribe();

    state.selectPlayer(2);

    assert.equal(notifications, 1);
});