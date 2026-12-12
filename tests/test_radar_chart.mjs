/**
 * Unit tests for player radar chart utilities.
 *
 * Run: node --test tests/test_radar_chart.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    getRadarRole,
    getRadarAttributes,
    hasCompleteRadarAttributes,
    canComparePlayers,
    createRadarSearchIndex,
    searchComparisonPlayers,
    getRadarComparisonRows,
    getRadarComparisonSummary,
    getRadarPoint,
    getRadarSeries,
    getRadarPolygonPoints,
    formatRadarRating,
    formatRadarDifference,
    getRadarRoleDescription,
    getRadarInsight
} from "../js/scouting/radarChart.js";


/* Synthetic fixtures keep tests independent of generated datasets. */

const forward = {
    player_id: 101,
    short_name: "Test Forward",
    long_name: "Example Forward",
    primary_position: "ST",
    club_name: "Club A",
    is_goalkeeper: false,
    overall: 91,
    market_value_in_eur: 50000000,

    radar_attributes: {
        pace: 89,
        shooting: 88,
        passing: 86,
        dribbling: 90,
        defending: 45,
        physical: 76
    }
};


const comparisonForward = {
    ...forward,
    player_id: 102,
    short_name: "K. Mbappé",
    long_name: "Kylian Mbappé",
    club_name: "Club B",
    market_value_in_eur: 180000000,

    radar_attributes: {
        pace: 97,
        shooting: 90,
        passing: 81,
        dribbling: 92,
        defending: 37,
        physical: 76
    }
};


const defender = {
    ...forward,
    player_id: 103,
    short_name: "Test Defender",
    long_name: "Example Defender",
    primary_position: "CB",
    overall: 90,
    market_value_in_eur: 23000000,

    radar_attributes: {
        pace: 73,
        shooting: 60,
        passing: 72,
        dribbling: 72,
        defending: 90,
        physical: 87
    }
};


const goalkeeper = {
    ...forward,
    player_id: 201,
    short_name: "Test Goalkeeper",
    long_name: "Example Goalkeeper",
    primary_position: "GK",
    is_goalkeeper: true,
    overall: 89,
    market_value_in_eur: 20000000,

    radar_attributes: {
        diving: 86,
        handling: 85,
        kicking: 86,
        reflexes: 89,
        speed: 56,
        positioning: 90
    }
};


const comparisonGoalkeeper = {
    ...goalkeeper,
    player_id: 202,
    short_name: "Second Goalkeeper",
    long_name: "Second Example Goalkeeper",

    radar_attributes: {
        diving: 85,
        handling: 89,
        kicking: 76,
        reflexes: 90,
        speed: 46,
        positioning: 88
    }
};


const incompletePlayer = {
    ...forward,
    player_id: 301,
    short_name: "Incomplete Player",

    radar_attributes: {
        ...forward.radar_attributes,
        pace: null
    }
};


const players = [
    forward,
    comparisonForward,
    defender,
    goalkeeper,
    comparisonGoalkeeper,
    incompletePlayer
];


const searchIndex = createRadarSearchIndex(players);


const outfieldKeys = [
    "pace",
    "shooting",
    "passing",
    "dribbling",
    "defending",
    "physical"
];


const goalkeeperKeys = [
    "diving",
    "handling",
    "kicking",
    "reflexes",
    "speed",
    "positioning"
];


/**
 * Compare floating-point coordinates using a small tolerance.
 */
function assertClose(actual, expected, tolerance = 1e-9) {
    assert.ok(
        Math.abs(actual - expected) < tolerance,
        `Expected ${actual} to be close to ${expected}`
    );
}


/**
 * Create a player with a modified radar attribute.
 */
function withRating(player, key, value) {
    return {
        ...player,

        radar_attributes: {
            ...player.radar_attributes,
            [key]: value
        }
    };
}


/**
 * Convert an SVG polygon point string into numerical coordinates.
 */
function parsePolygon(points) {
    return points.split(" ").map(vertex =>
        vertex.split(",").map(Number)
    );
}


/* Player role detection. */

test("identifies an outfield player", () => {
    assert.equal(getRadarRole(forward), "outfield");
});


test("identifies a goalkeeper", () => {
    assert.equal(getRadarRole(goalkeeper), "goalkeeper");
});


test("identifies defenders as outfield players", () => {
    assert.equal(getRadarRole(defender), "outfield");
});


test("returns null for a missing player", () => {
    assert.equal(getRadarRole(null), null);
    assert.equal(getRadarRole(undefined), null);
});


test("returns null when the goalkeeper flag is missing", () => {
    assert.equal(getRadarRole({}), null);
});


test("rejects non-boolean goalkeeper flags", () => {
    for (const value of [0, 1, "true", "false", null]) {
        assert.equal(
            getRadarRole({ is_goalkeeper: value }),
            null
        );
    }
});


/* Role-specific attribute extraction. */

test("returns six outfield attributes", () => {
    assert.equal(getRadarAttributes(forward).length, 6);
});


test("returns six goalkeeper attributes", () => {
    assert.equal(getRadarAttributes(goalkeeper).length, 6);
});


test("preserves the fixed outfield attribute order", () => {
    assert.deepEqual(
        getRadarAttributes(forward).map(item => item.key),
        outfieldKeys
    );
});


test("preserves the fixed goalkeeper attribute order", () => {
    assert.deepEqual(
        getRadarAttributes(goalkeeper).map(item => item.key),
        goalkeeperKeys
    );
});


test("returns descriptive outfield attribute labels", () => {
    assert.deepEqual(
        getRadarAttributes(forward).map(item => item.label),
        [
            "Pace",
            "Shooting",
            "Passing",
            "Dribbling",
            "Defending",
            "Physical"
        ]
    );
});


test("returns descriptive goalkeeper attribute labels", () => {
    assert.deepEqual(
        getRadarAttributes(goalkeeper).map(item => item.label),
        [
            "Diving",
            "Handling",
            "Kicking",
            "Reflexes",
            "Speed",
            "Positioning"
        ]
    );
});


test("preserves exact outfield ratings", () => {
    assert.deepEqual(
        getRadarAttributes(forward).map(item => item.value),
        [89, 88, 86, 90, 45, 76]
    );
});


test("preserves exact goalkeeper ratings", () => {
    assert.deepEqual(
        getRadarAttributes(goalkeeper).map(item => item.value),
        [86, 85, 86, 89, 56, 90]
    );
});


test("ignores goalkeeper attributes for outfield players", () => {
    const player = withRating(forward, "diving", 99);

    assert.ok(
        !getRadarAttributes(player).some(
            item => item.key === "diving"
        )
    );
});


test("ignores outfield attributes for goalkeepers", () => {
    const player = withRating(goalkeeper, "shooting", 99);

    assert.ok(
        !getRadarAttributes(player).some(
            item => item.key === "shooting"
        )
    );
});


test("returns an empty attribute array for an unknown role", () => {
    assert.deepEqual(getRadarAttributes(null), []);
    assert.deepEqual(getRadarAttributes({}), []);
});


test("represents missing attribute objects using null ratings", () => {
    const player = {
        ...forward,
        radar_attributes: null
    };

    const attributes = getRadarAttributes(player);

    assert.equal(attributes.length, 6);
    assert.ok(attributes.every(item => item.value === null));
});


test("preserves zero as a valid attribute rating", () => {
    const player = withRating(forward, "pace", 0);

    assert.equal(getRadarAttributes(player)[0].value, 0);
});


test("preserves 100 as a valid attribute rating", () => {
    const player = withRating(forward, "pace", 100);

    assert.equal(getRadarAttributes(player)[0].value, 100);
});


test("preserves valid fractional attribute ratings", () => {
    const player = withRating(forward, "pace", 89.5);

    assert.equal(getRadarAttributes(player)[0].value, 89.5);
});


for (const value of [
    null,
    undefined,
    -1,
    101,
    NaN,
    Infinity,
    -Infinity,
    "89",
    true,
    false
]) {
    test(`represents invalid rating ${String(value)} as null`, () => {
        const player = withRating(forward, "pace", value);

        assert.equal(getRadarAttributes(player)[0].value, null);
    });
}


test("does not mutate the original player during extraction", () => {
    const before = structuredClone(forward);

    getRadarAttributes(forward);

    assert.deepEqual(forward, before);
});


/* Attribute completeness. */

test("accepts complete outfield attributes", () => {
    assert.equal(hasCompleteRadarAttributes(forward), true);
});


test("accepts complete goalkeeper attributes", () => {
    assert.equal(hasCompleteRadarAttributes(goalkeeper), true);
});


test("rejects an incomplete attribute set", () => {
    assert.equal(
        hasCompleteRadarAttributes(incompletePlayer),
        false
    );
});


test("rejects a player without radar attributes", () => {
    assert.equal(
        hasCompleteRadarAttributes({
            ...forward,
            radar_attributes: {}
        }),
        false
    );
});


test("rejects a missing player as incomplete", () => {
    assert.equal(hasCompleteRadarAttributes(null), false);
});


test("accepts complete attributes containing zero", () => {
    assert.equal(
        hasCompleteRadarAttributes(
            withRating(forward, "pace", 0)
        ),
        true
    );
});


test("rejects invalid goalkeeper ratings", () => {
    assert.equal(
        hasCompleteRadarAttributes(
            withRating(goalkeeper, "diving", 101)
        ),
        false
    );
});


/* Comparison compatibility. */

test("allows comparisons between different outfield players", () => {
    assert.equal(
        canComparePlayers(forward, comparisonForward),
        true
    );
});


test("allows comparisons across different outfield positions", () => {
    assert.equal(
        canComparePlayers(forward, defender),
        true
    );
});


test("allows comparisons between different goalkeepers", () => {
    assert.equal(
        canComparePlayers(goalkeeper, comparisonGoalkeeper),
        true
    );
});


test("rejects outfield versus goalkeeper comparisons", () => {
    assert.equal(
        canComparePlayers(forward, goalkeeper),
        false
    );
});


test("rejects goalkeeper versus outfield comparisons", () => {
    assert.equal(
        canComparePlayers(goalkeeper, forward),
        false
    );
});


test("rejects comparison with the same player", () => {
    assert.equal(canComparePlayers(forward, forward), false);
});


test("rejects different objects with the same player ID", () => {
    assert.equal(
        canComparePlayers(forward, { ...forward }),
        false
    );
});


test("rejects a missing primary player", () => {
    assert.equal(canComparePlayers(null, forward), false);
});


test("rejects a missing comparison player", () => {
    assert.equal(canComparePlayers(forward, null), false);
});


test("rejects an incomplete primary player", () => {
    assert.equal(
        canComparePlayers(incompletePlayer, forward),
        false
    );
});


test("rejects an incomplete comparison player", () => {
    assert.equal(
        canComparePlayers(forward, incompletePlayer),
        false
    );
});


test("rejects non-integer primary player IDs", () => {
    for (const id of ["101", null, undefined, 1.5, NaN]) {
        assert.equal(
            canComparePlayers(
                { ...forward, player_id: id },
                comparisonForward
            ),
            false
        );
    }
});


test("rejects non-integer comparison player IDs", () => {
    assert.equal(
        canComparePlayers(
            forward,
            { ...comparisonForward, player_id: "102" }
        ),
        false
    );
});


/* Comparison search index. */

test("indexes only players with complete radar attributes", () => {
    assert.equal(searchIndex.length, 5);
});


test("excludes incomplete players from the index", () => {
    assert.ok(
        !searchIndex.some(
            entry => entry.player.player_id === 301
        )
    );
});


test("stores each player's compatible role", () => {
    const entry = searchIndex.find(
        item => item.player.player_id === 201
    );

    assert.equal(entry.role, "goalkeeper");
});


test("normalizes accented names in the search index", () => {
    const entry = searchIndex.find(
        item => item.player.player_id === 102
    );

    assert.ok(entry.searchableName.includes("mbappe"));
});


test("indexes both abbreviated and full names", () => {
    const entry = searchIndex.find(
        item => item.player.player_id === 102
    );

    assert.ok(entry.searchableName.includes("k. mbappe"));
    assert.ok(entry.searchableName.includes("kylian mbappe"));
});


test("creates an empty index for an empty dataset", () => {
    assert.deepEqual(createRadarSearchIndex([]), []);
});


test("handles missing names without failing", () => {
    const index = createRadarSearchIndex([
        {
            ...forward,
            short_name: null,
            long_name: undefined
        }
    ]);

    assert.equal(index.length, 1);
    assert.equal(index[0].searchableName, "");
});


/* Comparison player search. */

test("finds a player using an unaccented name", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Mbappe"
    );

    assert.equal(result.totalMatches, 1);
    assert.equal(result.players[0].player_id, 102);
});


test("supports accented search queries", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Mbappé"
    );

    assert.equal(result.totalMatches, 1);
});


test("supports case-insensitive search", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "MBAPPE"
    );

    assert.equal(result.totalMatches, 1);
});


test("ignores surrounding and repeated whitespace", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "  Kylian   Mbappe  "
    );

    assert.equal(result.totalMatches, 1);
});


test("supports abbreviated names", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "K. Mbappe"
    );

    assert.equal(result.totalMatches, 1);
});


test("supports partial name matches", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Mbap"
    );

    assert.equal(result.totalMatches, 1);
});


test("requires every search term to match", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Mbappe nonexistent"
    );

    assert.equal(result.totalMatches, 0);
});


test("supports search terms in a different order", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Mbappe Kylian"
    );

    assert.equal(result.totalMatches, 1);
});


test("excludes the primary player from search results", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Test Forward"
    );

    assert.equal(result.totalMatches, 0);
});


test("excludes goalkeepers from outfield comparison search", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Goalkeeper"
    );

    assert.equal(result.totalMatches, 0);
});


test("excludes outfield players from goalkeeper search", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        goalkeeper,
        "Mbappe"
    );

    assert.equal(result.totalMatches, 0);
});


test("finds compatible goalkeepers", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        goalkeeper,
        "Goalkeeper"
    );

    assert.equal(result.totalMatches, 1);
    assert.equal(result.players[0].player_id, 202);
});


test("returns no matches for an unknown name", () => {
    assert.deepEqual(
        searchComparisonPlayers(
            searchIndex,
            forward,
            "Nonexistent Player"
        ),
        { players: [], totalMatches: 0 }
    );
});


test("returns no matches for an empty search", () => {
    assert.deepEqual(
        searchComparisonPlayers(searchIndex, forward, ""),
        { players: [], totalMatches: 0 }
    );
});


test("returns no matches for whitespace-only search", () => {
    assert.deepEqual(
        searchComparisonPlayers(searchIndex, forward, "   "),
        { players: [], totalMatches: 0 }
    );
});


test("returns no matches without a primary player", () => {
    assert.deepEqual(
        searchComparisonPlayers(searchIndex, null, "Mbappe"),
        { players: [], totalMatches: 0 }
    );
});


test("returns no matches for an incomplete primary player", () => {
    assert.deepEqual(
        searchComparisonPlayers(
            searchIndex,
            incompletePlayer,
            "Mbappe"
        ),
        { players: [], totalMatches: 0 }
    );
});


test("returns no matches from an empty index", () => {
    assert.deepEqual(
        searchComparisonPlayers([], forward, "Mbappe"),
        { players: [], totalMatches: 0 }
    );
});


test("excludes incomplete comparison candidates", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        forward,
        "Incomplete"
    );

    assert.equal(result.totalMatches, 0);
});


test("sorts matching players by overall rating descending", () => {
    const candidates = [
        {
            ...defender,
            player_id: 401,
            short_name: "Silva A",
            overall: 75
        },
        {
            ...defender,
            player_id: 402,
            short_name: "Silva B",
            overall: 92
        },
        {
            ...defender,
            player_id: 403,
            short_name: "Silva C",
            overall: 83
        }
    ];

    const result = searchComparisonPlayers(
        createRadarSearchIndex(candidates),
        forward,
        "Silva"
    );

    assert.deepEqual(
        result.players.map(player => player.overall),
        [92, 83, 75]
    );
});


test("resolves equal ratings using player names", () => {
    const candidates = [
        {
            ...defender,
            player_id: 401,
            short_name: "Silva B"
        },
        {
            ...defender,
            player_id: 402,
            short_name: "Silva A"
        }
    ];

    const result = searchComparisonPlayers(
        createRadarSearchIndex(candidates),
        forward,
        "Silva"
    );

    assert.deepEqual(
        result.players.map(player => player.short_name),
        ["Silva A", "Silva B"]
    );
});


test("resolves equal names and ratings using player IDs", () => {
    const candidates = [
        {
            ...defender,
            player_id: 402,
            short_name: "Silva"
        },
        {
            ...defender,
            player_id: 401,
            short_name: "Silva"
        }
    ];

    const result = searchComparisonPlayers(
        createRadarSearchIndex(candidates),
        forward,
        "Silva"
    );

    assert.deepEqual(
        result.players.map(player => player.player_id),
        [401, 402]
    );
});


test("limits broad searches to 20 displayed players", () => {
    const candidates = Array.from(
        { length: 30 },
        (_, index) => ({
            ...defender,
            player_id: 1000 + index,
            short_name: `Silva ${index}`,
            overall: 70 + index
        })
    );

    const result = searchComparisonPlayers(
        createRadarSearchIndex(candidates),
        forward,
        "Silva"
    );

    assert.equal(result.players.length, 20);
    assert.equal(result.totalMatches, 30);
    assert.equal(result.players[0].overall, 99);
});


test("supports a custom search result limit", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        comparisonForward,
        "Example",
        1
    );

    assert.equal(result.players.length, 1);
    assert.equal(result.totalMatches, 2);
});


test("returns all matches when below the result limit", () => {
    const result = searchComparisonPlayers(
        searchIndex,
        comparisonForward,
        "Example",
        10
    );

    assert.equal(result.players.length, 2);
    assert.equal(result.totalMatches, 2);
});


for (const limit of [0, -1, 1.5, NaN, Infinity, "20"]) {
    test(`rejects invalid search limit ${String(limit)}`, () => {
        assert.throws(
            () => searchComparisonPlayers(
                searchIndex,
                forward,
                "Mbappe",
                limit
            ),
            /Invalid radar search result limit/
        );
    });
}


test("does not mutate the search index during sorting", () => {
    const before = structuredClone(searchIndex);

    searchComparisonPlayers(
        searchIndex,
        comparisonForward,
        "Example"
    );

    assert.deepEqual(searchIndex, before);
});


/* Numerical attribute comparisons. */

test("returns six comparison rows for outfield players", () => {
    assert.equal(
        getRadarComparisonRows(forward, comparisonForward).length,
        6
    );
});


test("returns six comparison rows for goalkeepers", () => {
    assert.equal(
        getRadarComparisonRows(
            goalkeeper,
            comparisonGoalkeeper
        ).length,
        6
    );
});


test("preserves attribute order in comparison rows", () => {
    const rows = getRadarComparisonRows(
        forward,
        comparisonForward
    );

    assert.deepEqual(
        rows.map(row => row.key),
        outfieldKeys
    );
});


test("preserves the primary player's exact ratings", () => {
    const rows = getRadarComparisonRows(
        forward,
        comparisonForward
    );

    assert.deepEqual(
        rows.map(row => row.primaryValue),
        [89, 88, 86, 90, 45, 76]
    );
});


test("preserves the comparison player's exact ratings", () => {
    const rows = getRadarComparisonRows(
        forward,
        comparisonForward
    );

    assert.deepEqual(
        rows.map(row => row.comparisonValue),
        [97, 90, 81, 92, 37, 76]
    );
});


test("calculates primary-minus-comparison differences", () => {
    const rows = getRadarComparisonRows(
        forward,
        comparisonForward
    );

    assert.deepEqual(
        rows.map(row => row.difference),
        [-8, -2, 5, -2, 8, 0]
    );
});


test("reverses differences when player order is reversed", () => {
    const rows = getRadarComparisonRows(
        comparisonForward,
        forward
    );

    assert.deepEqual(
        rows.map(row => row.difference),
        [8, 2, -5, 2, -8, 0]
    );
});


test("calculates goalkeeper differences correctly", () => {
    const rows = getRadarComparisonRows(
        goalkeeper,
        comparisonGoalkeeper
    );

    assert.deepEqual(
        rows.map(row => row.difference),
        [1, -4, 10, -1, 10, 2]
    );
});


test("returns null comparison values for a single player", () => {
    const rows = getRadarComparisonRows(forward);

    assert.ok(
        rows.every(row =>
            row.comparisonValue === null &&
            row.difference === null
        )
    );
});


test("excludes incompatible comparison ratings", () => {
    const rows = getRadarComparisonRows(forward, goalkeeper);

    assert.ok(
        rows.every(row => row.comparisonValue === null)
    );
});


test("excludes duplicate comparison ratings", () => {
    const rows = getRadarComparisonRows(forward, forward);

    assert.ok(
        rows.every(row => row.difference === null)
    );
});


test("preserves missing primary ratings without imputation", () => {
    const rows = getRadarComparisonRows(incompletePlayer);

    assert.equal(rows[0].primaryValue, null);
    assert.equal(rows[0].difference, null);
});


test("excludes incomplete comparison players", () => {
    const rows = getRadarComparisonRows(
        forward,
        incompletePlayer
    );

    assert.ok(
        rows.every(row => row.comparisonValue === null)
    );
});


test("returns no comparison rows without a primary player", () => {
    assert.deepEqual(getRadarComparisonRows(null), []);
});


test("preserves valid zero ratings during comparison", () => {
    const player = withRating(forward, "pace", 0);

    const rows = getRadarComparisonRows(
        player,
        comparisonForward
    );

    assert.equal(rows[0].primaryValue, 0);
    assert.equal(rows[0].difference, -97);
});


/* Attribute comparison summaries. */

test("counts primary advantages, comparison advantages and ties", () => {
    const rows = getRadarComparisonRows(
        forward,
        comparisonForward
    );

    assert.deepEqual(
        getRadarComparisonSummary(rows),
        {
            primaryHigher: 2,
            comparisonHigher: 3,
            tied: 1,
            comparableAttributes: 6
        }
    );
});


test("reverses advantage counts when player order changes", () => {
    const rows = getRadarComparisonRows(
        comparisonForward,
        forward
    );

    assert.deepEqual(
        getRadarComparisonSummary(rows),
        {
            primaryHigher: 3,
            comparisonHigher: 2,
            tied: 1,
            comparableAttributes: 6
        }
    );
});


test("counts six ties for identical attribute ratings", () => {
    const identicalPlayer = {
        ...forward,
        player_id: 999
    };

    const rows = getRadarComparisonRows(
        forward,
        identicalPlayer
    );

    assert.deepEqual(
        getRadarComparisonSummary(rows),
        {
            primaryHigher: 0,
            comparisonHigher: 0,
            tied: 6,
            comparableAttributes: 6
        }
    );
});


test("returns zero comparable attributes for a single player", () => {
    const rows = getRadarComparisonRows(forward);

    assert.deepEqual(
        getRadarComparisonSummary(rows),
        {
            primaryHigher: 0,
            comparisonHigher: 0,
            tied: 0,
            comparableAttributes: 0
        }
    );
});


test("returns an empty summary for no rows", () => {
    assert.deepEqual(
        getRadarComparisonSummary([]),
        {
            primaryHigher: 0,
            comparisonHigher: 0,
            tied: 0,
            comparableAttributes: 0
        }
    );
});


test("ignores invalid and missing comparison differences", () => {
    const rows = [
        { difference: null },
        { difference: undefined },
        { difference: NaN },
        { difference: Infinity },
        { difference: "5" },
        { difference: 4 },
        { difference: -3 },
        { difference: 0 }
    ];

    assert.deepEqual(
        getRadarComparisonSummary(rows),
        {
            primaryHigher: 1,
            comparisonHigher: 1,
            tied: 1,
            comparableAttributes: 3
        }
    );
});


/* Radar coordinate geometry. */

test("places zero ratings at the chart center", () => {
    const point = getRadarPoint(0, 0, 6, 140);

    assertClose(point.x, 0);
    assertClose(point.y, 0);
});


test("places maximum ratings at the outer boundary", () => {
    const point = getRadarPoint(100, 0, 6, 140);

    assertClose(point.x, 0);
    assertClose(point.y, -140);
});


test("places a rating of 50 halfway along an axis", () => {
    const point = getRadarPoint(50, 0, 6, 140);

    assertClose(point.x, 0);
    assertClose(point.y, -70);
});


test("places the opposite axis below the chart center", () => {
    const point = getRadarPoint(100, 3, 6, 140);

    assertClose(point.x, 0);
    assertClose(point.y, 140);
});


test("distributes radar axes clockwise", () => {
    const point = getRadarPoint(100, 1, 6, 140);

    assert.ok(point.x > 0);
    assert.ok(point.y < 0);
});


test("places the final axis above and left of the center", () => {
    const point = getRadarPoint(100, 5, 6, 140);

    assert.ok(point.x < 0);
    assert.ok(point.y < 0);
});


test("uses the same radial scale for every axis", () => {
    for (let index = 0; index < 6; index += 1) {
        const point = getRadarPoint(75, index, 6, 140);

        assertClose(
            Math.hypot(point.x, point.y),
            105
        );
    }
});


test("supports a zero-radius coordinate system", () => {
    const point = getRadarPoint(100, 2, 6, 0);

    assertClose(point.x, 0);
    assertClose(point.y, 0);
});


test("supports valid fractional ratings in radar geometry", () => {
    const point = getRadarPoint(50.5, 0, 6, 100);

    assertClose(point.y, -50.5);
});


test("supports valid non-hexagonal axis configurations", () => {
    const point = getRadarPoint(100, 1, 4, 100);

    assertClose(point.x, 100);
    assertClose(point.y, 0);
});


for (const rating of [
    -1,
    101,
    null,
    undefined,
    NaN,
    Infinity,
    "50",
    true
]) {
    test(`rejects invalid geometry rating ${String(rating)}`, () => {
        assert.throws(
            () => getRadarPoint(rating, 0, 6, 140),
            /Invalid radar rating/
        );
    });
}


test("rejects an axis count below three", () => {
    assert.throws(
        () => getRadarPoint(50, 0, 2, 140),
        /Invalid radar axis configuration/
    );
});


test("rejects a fractional axis count", () => {
    assert.throws(
        () => getRadarPoint(50, 0, 6.5, 140),
        /Invalid radar axis configuration/
    );
});


test("rejects a negative axis index", () => {
    assert.throws(
        () => getRadarPoint(50, -1, 6, 140),
        /Invalid radar axis configuration/
    );
});


test("rejects an axis index outside the available axes", () => {
    assert.throws(
        () => getRadarPoint(50, 6, 6, 140),
        /Invalid radar axis configuration/
    );
});


test("rejects a fractional axis index", () => {
    assert.throws(
        () => getRadarPoint(50, 1.5, 6, 140),
        /Invalid radar axis configuration/
    );
});


for (const radius of [-1, NaN, Infinity, null, "140"]) {
    test(`rejects invalid radar radius ${String(radius)}`, () => {
        assert.throws(
            () => getRadarPoint(50, 0, 6, radius),
            /Invalid radar radius/
        );
    });
}


/* Radar series preparation. */

test("returns no series without a primary player", () => {
    assert.deepEqual(getRadarSeries(null), []);
});


test("returns one series for a single outfield player", () => {
    const series = getRadarSeries(forward);

    assert.equal(series.length, 1);
    assert.equal(series[0].key, "primary");
    assert.equal(series[0].player.player_id, 101);
});


test("returns two series for compatible outfield players", () => {
    const series = getRadarSeries(
        forward,
        comparisonForward
    );

    assert.equal(series.length, 2);
    assert.equal(series[1].key, "comparison");
    assert.equal(series[1].player.player_id, 102);
});


test("returns two series for compatible goalkeepers", () => {
    const series = getRadarSeries(
        goalkeeper,
        comparisonGoalkeeper
    );

    assert.equal(series.length, 2);

    assert.deepEqual(
        series[0].attributes.map(item => item.key),
        goalkeeperKeys
    );
});


test("preserves six attributes in every valid series", () => {
    const series = getRadarSeries(
        forward,
        comparisonForward
    );

    assert.ok(
        series.every(item => item.attributes.length === 6)
    );
});


test("excludes incompatible comparison series", () => {
    assert.equal(
        getRadarSeries(forward, goalkeeper).length,
        1
    );
});


test("excludes duplicate comparison series", () => {
    assert.equal(
        getRadarSeries(forward, forward).length,
        1
    );
});


test("excludes incomplete primary series", () => {
    assert.deepEqual(
        getRadarSeries(incompletePlayer, forward),
        []
    );
});


test("excludes incomplete comparison series", () => {
    assert.equal(
        getRadarSeries(forward, incompletePlayer).length,
        1
    );
});


test("preserves exact ratings in prepared series", () => {
    const series = getRadarSeries(forward);

    assert.deepEqual(
        series[0].attributes,
        getRadarAttributes(forward)
    );
});


/* SVG polygon coordinates. */

test("creates six polygon vertices for an outfield player", () => {
    const points = getRadarPolygonPoints(
        getRadarAttributes(forward),
        140
    );

    assert.equal(parsePolygon(points).length, 6);
});


test("creates six polygon vertices for a goalkeeper", () => {
    const points = getRadarPolygonPoints(
        getRadarAttributes(goalkeeper),
        140
    );

    assert.equal(parsePolygon(points).length, 6);
});


test("produces finite numerical polygon coordinates", () => {
    const vertices = parsePolygon(
        getRadarPolygonPoints(
            getRadarAttributes(forward),
            140
        )
    );

    for (const vertex of vertices) {
        assert.equal(vertex.length, 2);
        assert.ok(vertex.every(Number.isFinite));
    }
});


test("places all maximum ratings on the outer boundary", () => {
    const attributes = Array.from(
        { length: 6 },
        () => ({ value: 100 })
    );

    const vertices = parsePolygon(
        getRadarPolygonPoints(attributes, 140)
    );

    for (const [x, y] of vertices) {
        assertClose(Math.hypot(x, y), 140);
    }
});


test("places all zero ratings at the center", () => {
    const attributes = Array.from(
        { length: 6 },
        () => ({ value: 0 })
    );

    const vertices = parsePolygon(
        getRadarPolygonPoints(attributes, 140)
    );

    for (const [x, y] of vertices) {
        assertClose(Math.hypot(x, y), 0);
    }
});


test("preserves the radial magnitude of each attribute", () => {
    const attributes = getRadarAttributes(forward);

    const vertices = parsePolygon(
        getRadarPolygonPoints(attributes, 140)
    );

    vertices.forEach(([x, y], index) => {
        assertClose(
            Math.hypot(x, y),
            attributes[index].value / 100 * 140
        );
    });
});


test("rejects an empty polygon attribute array", () => {
    assert.throws(
        () => getRadarPolygonPoints([], 140),
        /Invalid radar polygon attributes/
    );
});


test("rejects polygons with fewer than three attributes", () => {
    assert.throws(
        () => getRadarPolygonPoints(
            [{ value: 80 }, { value: 90 }],
            140
        ),
        /Invalid radar polygon attributes/
    );
});


test("rejects non-array polygon attributes", () => {
    assert.throws(
        () => getRadarPolygonPoints(null, 140),
        /Invalid radar polygon attributes/
    );
});


test("rejects polygons containing missing ratings", () => {
    assert.throws(
        () => getRadarPolygonPoints(
            getRadarAttributes(incompletePlayer),
            140
        ),
        /Invalid radar rating/
    );
});


test("rejects polygons containing out-of-range ratings", () => {
    assert.throws(
        () => getRadarPolygonPoints(
            [
                { value: 90 },
                { value: 101 },
                { value: 80 }
            ],
            140
        ),
        /Invalid radar rating/
    );
});


test("rejects polygons with an invalid radius", () => {
    assert.throws(
        () => getRadarPolygonPoints(
            getRadarAttributes(forward),
            -140
        ),
        /Invalid radar radius/
    );
});


/* Numerical rating formatting. */

test("formats valid ratings as strings", () => {
    assert.equal(formatRadarRating(89), "89");
});


test("formats zero without treating it as missing", () => {
    assert.equal(formatRadarRating(0), "0");
});


test("formats the maximum rating", () => {
    assert.equal(formatRadarRating(100), "100");
});


test("preserves valid fractional ratings", () => {
    assert.equal(formatRadarRating(89.5), "89.5");
});


for (const value of [
    null,
    undefined,
    -1,
    101,
    NaN,
    Infinity,
    "89",
    true
]) {
    test(`formats invalid rating ${String(value)} as Unknown`, () => {
        assert.equal(formatRadarRating(value), "Unknown");
    });
}


/* Signed difference formatting. */

test("formats positive differences with a plus sign", () => {
    assert.equal(formatRadarDifference(8), "+8");
});


test("formats negative differences with a Unicode minus sign", () => {
    assert.equal(formatRadarDifference(-8), "\u22128");
});


test("formats tied ratings as zero", () => {
    assert.equal(formatRadarDifference(0), "0");
});


test("formats negative zero as zero", () => {
    assert.equal(formatRadarDifference(-0), "0");
});


test("preserves fractional differences", () => {
    assert.equal(formatRadarDifference(2.5), "+2.5");
    assert.equal(formatRadarDifference(-2.5), "\u22122.5");
});


for (const value of [
    null,
    undefined,
    NaN,
    Infinity,
    -Infinity,
    "8",
    true
]) {
    test(`formats invalid difference ${String(value)} as missing`, () => {
        assert.equal(
            formatRadarDifference(value),
            "\u2014"
        );
    });
}


/* Educational role descriptions. */

test("describes the outfield attribute set", () => {
    const description = getRadarRoleDescription(forward);

    assert.match(description, /Outfield attributes/);

    for (const key of outfieldKeys) {
        assert.ok(description.includes(key));
    }
});


test("describes the goalkeeper attribute set", () => {
    const description = getRadarRoleDescription(goalkeeper);

    assert.match(description, /Goalkeeper attributes/);

    for (const key of goalkeeperKeys) {
        assert.ok(description.includes(key));
    }
});


test("explains compatible goalkeeper comparisons", () => {
    assert.match(
        getRadarRoleDescription(goalkeeper),
        /other goalkeepers/
    );
});


test("explains comparisons across outfield positions", () => {
    assert.match(
        getRadarRoleDescription(forward),
        /different outfield positions/
    );
});


test("handles unavailable player roles", () => {
    assert.match(
        getRadarRoleDescription(null),
        /unavailable/
    );
});


/* Educational comparison interpretations. */

test("generates educational insight for a valid comparison", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.ok(Array.isArray(insight));
    assert.equal(insight.length, 5);
});


test("reports correct attribute advantage counts", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(insight[0], /higher ratings in 2/);
    assert.match(insight[0], /leads in 3/);
    assert.match(insight[0], /tied in 1/);
});


test("identifies the primary player's largest advantage", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(insight[1], /defending/);
    assert.match(insight[1], /\+8 points/);
});


test("identifies the comparison player's largest advantage", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(insight[2], /pace/);
    assert.match(insight[2], /\+8 points/);
});


test("calculates the correct listed valuation difference", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.ok(insight[3].includes("\u20AC130M"));
    assert.match(insight[3], /higher/);
});


test("identifies the more expensive comparison player", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.ok(
        insight[3].startsWith("K. Mbappé's")
    );
});


test("identifies the more expensive primary player", () => {
    const insight = getRadarInsight(
        comparisonForward,
        forward
    );

    assert.ok(
        insight.some(paragraph =>
            paragraph.startsWith("K. Mbappé's listed")
        )
    );
});


test("explains equal listed market valuations", () => {
    const insight = getRadarInsight(
        goalkeeper,
        comparisonGoalkeeper
    );

    assert.ok(
        insight.some(paragraph =>
            paragraph.includes(
                "same listed market valuation"
            )
        )
    );
});


test("does not declare a universal winner", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(
        insight.at(-1),
        /does not automatically make a player the better signing/
    );
});


test("distinguishes listed valuations from transfer prices", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(
        insight.at(-1),
        /not guaranteed transfer prices/
    );
});


test("connects the comparison to squad requirements", () => {
    const insight = getRadarInsight(
        forward,
        comparisonForward
    );

    assert.match(
        insight.at(-1),
        /attributes and positions your squad needs/
    );
});


test("rejects incompatible educational comparisons", () => {
    assert.equal(
        getRadarInsight(forward, goalkeeper),
        null
    );
});


test("rejects duplicate educational comparisons", () => {
    assert.equal(
        getRadarInsight(forward, forward),
        null
    );
});


test("rejects missing primary players", () => {
    assert.equal(
        getRadarInsight(null, comparisonForward),
        null
    );
});


test("rejects missing comparison players", () => {
    assert.equal(
        getRadarInsight(forward, null),
        null
    );
});


test("rejects incomplete educational comparisons", () => {
    assert.equal(
        getRadarInsight(forward, incompletePlayer),
        null
    );
});


for (const value of [
    null,
    undefined,
    0,
    -100,
    NaN,
    Infinity,
    "50000000"
]) {
    test(`omits financial claims for invalid valuation ${String(value)}`, () => {
        const player = {
            ...forward,
            market_value_in_eur: value
        };

        const insight = getRadarInsight(
            player,
            comparisonForward
        );

        assert.ok(
            !insight.some(paragraph =>
                paragraph.includes("listed market valuation is")
            )
        );

        assert.ok(
            !insight.some(paragraph =>
                paragraph.includes("same listed market valuation")
            )
        );
    });
}


test("omits financial claims for missing comparison valuations", () => {
    const player = {
        ...comparisonForward,
        market_value_in_eur: null
    };

    const insight = getRadarInsight(forward, player);

    assert.ok(
        !insight.some(paragraph =>
            paragraph.includes("listed market valuation is")
        )
    );
});


test("reports six ties for identical attribute sets", () => {
    const player = {
        ...forward,
        player_id: 999,
        short_name: "Identical Player"
    };

    const insight = getRadarInsight(forward, player);

    assert.match(insight[0], /higher ratings in 0/);
    assert.match(insight[0], /leads in 0/);
    assert.match(insight[0], /tied in 6/);
});


test("omits largest-advantage claims when all ratings are tied", () => {
    const player = {
        ...forward,
        player_id: 999
    };

    const insight = getRadarInsight(forward, player);

    assert.ok(
        !insight.some(paragraph =>
            paragraph.includes("largest attribute advantage")
        )
    );
});


test("handles a player leading in all six attributes", () => {
    const strongerPlayer = {
        ...forward,
        player_id: 999,
        short_name: "Stronger Player",

        radar_attributes: Object.fromEntries(
            outfieldKeys.map(key => [key, 100])
        )
    };

    const insight = getRadarInsight(
        strongerPlayer,
        forward
    );

    assert.match(insight[0], /higher ratings in 6/);
    assert.match(insight[0], /leads in 0/);
    assert.match(insight[0], /tied in 0/);

    assert.equal(
        insight.filter(paragraph =>
            paragraph.includes("largest attribute advantage")
        ).length,
        1
    );
});


test("generates role-appropriate goalkeeper interpretations", () => {
    const insight = getRadarInsight(
        goalkeeper,
        comparisonGoalkeeper
    );

    assert.match(insight[0], /higher ratings in 4/);
    assert.match(insight[0], /leads in 2/);
    assert.match(insight[0], /tied in 0/);
});


test("does not mutate players when generating insight", () => {
    const primaryBefore = structuredClone(forward);
    const comparisonBefore = structuredClone(comparisonForward);

    getRadarInsight(forward, comparisonForward);

    assert.deepEqual(forward, primaryBefore);
    assert.deepEqual(comparisonForward, comparisonBefore);
});