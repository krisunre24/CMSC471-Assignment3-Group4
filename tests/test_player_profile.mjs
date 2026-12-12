/**
 * Unit tests for player scouting profile utilities.
 *
 * Run: node --test tests/test_player_profile.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
    formatProfileValue,
    formatProfileDate,
    getPositionRatings,
    getProfileAttributes,
    getProfileFacts,
    getTransferSummary,
    getPlayerTransferRecords,
    createTransferHistoryLoader
} from "../js/scouting/playerProfile.js";


// Synthetic fixtures keep tests independent of generated datasets.
const outfieldPlayer = {
    player_id: 101,
    short_name: "Test Forward",
    long_name: "Example Forward",
    primary_position: "ST",
    positions: ["ST", "CF"],
    is_goalkeeper: false,
    overall: 85,
    potential: 89,
    age: 25,
    height_cm: 182,
    weight_kg: 76,
    preferred_foot: "Right",
    weak_foot: 4,
    skill_moves: 5,
    market_value_in_eur: 25000000,
    valuation_date: "2025-06-12",

    position_ratings: {
        ST: { base: 85, modifier: 3, raw: "85+3" },
        CF: { base: 83, modifier: 2, raw: "83+2" },
        LW: { base: 80, modifier: 0, raw: "80" },
        CM: { base: 70, modifier: -2, raw: "70+-2" },
        CB: { base: 45, modifier: 0, raw: "45" },
        GK: { base: 12, modifier: 0, raw: "12" }
    },

    additional_attributes: {
        acceleration: 90,
        sprint_speed: 88,
        stamina: 80,
        strength: 75,
        vision: 78,
        finishing: 92,
        crossing: 70,
        short_passing: 82,
        long_passing: 65,
        interceptions: 35,
        standing_tackle: 30,
        marking: 28,
        composure: 85,
        ball_control: 87,
        heading: 76
    },

    radar_attributes: {
        pace: 89,
        shooting: 90,
        passing: 78,
        dribbling: 87,
        defending: 32,
        physical: 76
    },

    transfer_count: 3,
    known_fee_count: 2,
    latest_transfer_date: "2024-07-01",
    latest_transfer_fee_eur: 0,
    latest_transfer_fee_ambiguous: false
};


const goalkeeper = {
    ...outfieldPlayer,
    player_id: 202,
    short_name: "Test Goalkeeper",
    primary_position: "GK",
    positions: ["GK"],
    is_goalkeeper: true,

    position_ratings: {
        GK: { base: 88, modifier: 2, raw: "88+2" },
        ST: { base: 20, modifier: 0, raw: "20" }
    },

    radar_attributes: {
        diving: 89,
        handling: 85,
        kicking: 80,
        reflexes: 92,
        speed: 55,
        positioning: 88
    }
};


const transferHistory = {
    "101": [
        {
            transfer_date: "2020-07-01",
            transfer_fee_eur: 5000000,
            from_club_name: "Club A",
            to_club_name: "Club B"
        },
        {
            transfer_date: "2024-07-01",
            transfer_fee_eur: 0,
            from_club_name: "Club C",
            to_club_name: "Club D"
        },
        {
            transfer_date: "2022-07-01",
            transfer_fee_eur: null,
            from_club_name: "Club B",
            to_club_name: "Club C"
        }
    ],

    "202": [
        {
            transfer_date: "2023-08-01",
            transfer_fee_eur: 10000000,
            from_club_name: "Club E",
            to_club_name: "Club F"
        }
    ]
};


/**
 * Convert labeled facts into an object for direct assertions.
 */
function factsByLabel(facts) {
    return Object.fromEntries(
        facts.map(fact => [fact.label, fact.value])
    );
}


// --------------------------------------------------
// Profile value formatting
// --------------------------------------------------

test("formats ordinary text", () => {
    assert.equal(formatProfileValue("Right"), "Right");
});

test("formats numerical values as text", () => {
    assert.equal(formatProfileValue(85), "85");
});

test("appends a measurement suffix", () => {
    assert.equal(formatProfileValue(182, " cm"), "182 cm");
});

test("preserves zero values", () => {
    assert.equal(formatProfileValue(0), "0");
});

test("preserves zero values with suffixes", () => {
    assert.equal(formatProfileValue(0, "/5"), "0/5");
});

test("handles null values", () => {
    assert.equal(formatProfileValue(null), "Unknown");
});

test("handles undefined values", () => {
    assert.equal(formatProfileValue(undefined), "Unknown");
});

test("handles empty strings", () => {
    assert.equal(formatProfileValue(""), "Unknown");
});

test("handles whitespace-only strings", () => {
    assert.equal(formatProfileValue("   "), "Unknown");
});

test("handles NaN values", () => {
    assert.equal(formatProfileValue(NaN), "Unknown");
});

test("handles positive infinity", () => {
    assert.equal(formatProfileValue(Infinity), "Unknown");
});

test("handles negative infinity", () => {
    assert.equal(formatProfileValue(-Infinity), "Unknown");
});

test("does not append suffixes to missing values", () => {
    assert.equal(formatProfileValue(null, " kg"), "Unknown");
});


// --------------------------------------------------
// Historical date formatting
// --------------------------------------------------

test("formats valid historical dates", () => {
    assert.equal(
        formatProfileDate("2025-06-12"),
        "Jun 12, 2025"
    );
});

test("preserves the correct calendar day", () => {
    assert.equal(
        formatProfileDate("2025-01-01"),
        "Jan 1, 2025"
    );
});

test("formats valid leap-year dates", () => {
    assert.equal(
        formatProfileDate("2024-02-29"),
        "Feb 29, 2024"
    );
});

test("rejects invalid leap-year dates", () => {
    assert.equal(
        formatProfileDate("2025-02-29"),
        "Unknown"
    );
});

test("rejects impossible calendar dates", () => {
    assert.equal(
        formatProfileDate("2025-04-31"),
        "Unknown"
    );
});

test("rejects invalid months", () => {
    assert.equal(
        formatProfileDate("2025-13-01"),
        "Unknown"
    );
});

test("rejects invalid date strings", () => {
    assert.equal(formatProfileDate("invalid"), "Unknown");
});

test("rejects incorrectly formatted dates", () => {
    assert.equal(formatProfileDate("06/12/2025"), "Unknown");
});

test("rejects timestamps instead of date-only strings", () => {
    assert.equal(
        formatProfileDate("2025-06-12T00:00:00Z"),
        "Unknown"
    );
});

test("handles missing dates", () => {
    assert.equal(formatProfileDate(null), "Unknown");
    assert.equal(formatProfileDate(undefined), "Unknown");
    assert.equal(formatProfileDate(""), "Unknown");
});

test("rejects numerical dates", () => {
    assert.equal(formatProfileDate(20250612), "Unknown");
});


// --------------------------------------------------
// Position suitability
// --------------------------------------------------

test("extracts valid outfield position ratings", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.deepEqual(
        ratings.map(rating => rating.label),
        ["ST", "CF", "LW", "CM", "CB"]
    );
});

test("uses base ratings instead of position modifiers", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.equal(ratings[0].value, 85);
    assert.equal(ratings[1].value, 83);
});

test("does not subtract negative position modifiers", () => {
    const ratings = getPositionRatings(outfieldPlayer);
    const midfielder = ratings.find(rating => rating.label === "CM");

    assert.equal(midfielder.value, 70);
});

test("identifies the primary position", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.equal(ratings[0].isPrimary, true);
    assert.equal(ratings[1].isPrimary, false);
});

test("identifies additional listed positions", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.equal(ratings[1].isListed, true);
    assert.equal(ratings[2].isListed, false);
});

test("assigns appropriate positional groups", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.deepEqual(
        ratings.map(rating => rating.group),
        [
            "Forward",
            "Forward",
            "Forward",
            "Midfielder",
            "Defender"
        ]
    );
});

test("excludes goalkeeper ratings for outfield players", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.equal(
        ratings.some(rating => rating.label === "GK"),
        false
    );
});

test("displays only goalkeeper suitability for goalkeepers", () => {
    assert.deepEqual(
        getPositionRatings(goalkeeper),
        [{
            label: "GK",
            value: 88,
            group: "Goalkeeper",
            isPrimary: true,
            isListed: true
        }]
    );
});

test("sorts position ratings from highest to lowest", () => {
    const ratings = getPositionRatings(outfieldPlayer);

    assert.deepEqual(
        ratings.map(rating => rating.value),
        [85, 83, 80, 70, 45]
    );
});

test("prioritizes the primary position when ratings are tied", () => {
    const player = {
        ...outfieldPlayer,
        position_ratings: {
            ST: { base: 85 },
            CF: { base: 85 }
        }
    };

    assert.deepEqual(
        getPositionRatings(player).map(rating => rating.label),
        ["ST", "CF"]
    );
});

test("sorts other tied positions alphabetically", () => {
    const player = {
        ...outfieldPlayer,
        position_ratings: {
            ST: { base: 85 },
            RW: { base: 80 },
            LW: { base: 80 }
        }
    };

    assert.deepEqual(
        getPositionRatings(player).map(rating => rating.label),
        ["ST", "LW", "RW"]
    );
});

test("includes listed tactical position variants", () => {
    const player = {
        ...outfieldPlayer,
        positions: ["ST", "LS"],
        position_ratings: {
            ST: { base: 85 },
            LS: { base: 84 }
        }
    };

    assert.deepEqual(
        getPositionRatings(player).map(rating => rating.label),
        ["ST", "LS"]
    );
});

test("does not duplicate listed positions", () => {
    const player = {
        ...outfieldPlayer,
        positions: ["ST", "ST", "CF", "CF"]
    };

    const labels = getPositionRatings(player)
        .map(rating => rating.label);

    assert.equal(labels.length, new Set(labels).size);
});

test("handles missing listed positions", () => {
    const player = {
        ...outfieldPlayer,
        positions: null
    };

    assert.equal(getPositionRatings(player).length, 5);
});

test("handles missing position rating data", () => {
    const player = {
        ...outfieldPlayer,
        position_ratings: null
    };

    assert.deepEqual(getPositionRatings(player), []);
});

test("excludes invalid position ratings", () => {
    const player = {
        ...outfieldPlayer,
        position_ratings: {
            ST: { base: 85 },
            CF: { base: -1 },
            LW: { base: 101 },
            RW: { base: NaN },
            CM: { base: Infinity },
            CB: { base: "75" },
            LB: { base: null }
        }
    };

    assert.deepEqual(
        getPositionRatings(player).map(rating => rating.label),
        ["ST"]
    );
});

test("accepts position rating scale boundaries", () => {
    const player = {
        ...outfieldPlayer,
        position_ratings: {
            ST: { base: 100 },
            CF: { base: 0 }
        }
    };

    assert.deepEqual(
        getPositionRatings(player).map(rating => rating.value),
        [100, 0]
    );
});

test("does not mutate original position ratings", () => {
    const player = structuredClone(outfieldPlayer);
    const original = structuredClone(player);

    getPositionRatings(player);

    assert.deepEqual(player, original);
});


// --------------------------------------------------
// Detailed player attributes
// --------------------------------------------------

test("extracts all 15 supported outfield attributes", () => {
    assert.equal(
        getProfileAttributes(outfieldPlayer).length,
        15
    );
});

test("sorts outfield attributes by descending rating", () => {
    const attributes = getProfileAttributes(outfieldPlayer);

    assert.equal(attributes[0].label, "Finishing");
    assert.equal(attributes[0].value, 92);
    assert.equal(attributes.at(-1).label, "Marking");
});

test("returns only six goalkeeper attributes", () => {
    const attributes = getProfileAttributes(goalkeeper);

    assert.equal(attributes.length, 6);

    assert.deepEqual(
        attributes.map(attribute => attribute.label),
        [
            "Reflexes",
            "Diving",
            "Positioning",
            "Handling",
            "Kicking",
            "Speed"
        ]
    );
});

test("excludes outfield attributes from goalkeeper profiles", () => {
    const attributes = getProfileAttributes(goalkeeper);

    assert.equal(
        attributes.some(attribute => attribute.label === "Finishing"),
        false
    );
});

test("excludes aggregate radar attributes from outfield details", () => {
    const attributes = getProfileAttributes(outfieldPlayer);

    assert.equal(
        attributes.some(attribute => attribute.label === "Pace"),
        false
    );
});

test("handles missing outfield attributes", () => {
    const player = {
        ...outfieldPlayer,
        additional_attributes: null
    };

    assert.deepEqual(getProfileAttributes(player), []);
});

test("handles missing goalkeeper attributes", () => {
    const player = {
        ...goalkeeper,
        radar_attributes: null
    };

    assert.deepEqual(getProfileAttributes(player), []);
});

test("excludes invalid individual attribute values", () => {
    const player = {
        ...outfieldPlayer,
        additional_attributes: {
            finishing: 90,
            strength: -5,
            stamina: 105,
            vision: null,
            heading: "80",
            crossing: NaN,
            marking: Infinity
        }
    };

    assert.deepEqual(
        getProfileAttributes(player),
        [{ label: "Finishing", value: 90 }]
    );
});

test("preserves valid zero and maximum attribute ratings", () => {
    const player = {
        ...outfieldPlayer,
        additional_attributes: {
            finishing: 100,
            marking: 0
        }
    };

    assert.deepEqual(
        getProfileAttributes(player),
        [
            { label: "Finishing", value: 100 },
            { label: "Marking", value: 0 }
        ]
    );
});

test("sorts tied attributes alphabetically", () => {
    const player = {
        ...outfieldPlayer,
        additional_attributes: {
            finishing: 80,
            acceleration: 80,
            crossing: 80
        }
    };

    assert.deepEqual(
        getProfileAttributes(player).map(attribute => attribute.label),
        ["Acceleration", "Crossing", "Finishing"]
    );
});

test("ignores unsupported attribute names", () => {
    const player = {
        ...outfieldPlayer,
        additional_attributes: {
            finishing: 90,
            unsupported_attribute: 99
        }
    };

    assert.equal(getProfileAttributes(player).length, 1);
});

test("does not mutate original player attributes", () => {
    const player = structuredClone(outfieldPlayer);
    const original = structuredClone(player);

    getProfileAttributes(player);

    assert.deepEqual(player, original);
});


// --------------------------------------------------
// Descriptive player facts
// --------------------------------------------------

test("returns all nine descriptive profile facts", () => {
    assert.equal(getProfileFacts(outfieldPlayer).length, 9);
});

test("formats potential ratings correctly", () => {
    const facts = factsByLabel(getProfileFacts(outfieldPlayer));

    assert.equal(facts["Potential rating"], "89");
});

test("formats listed market valuations correctly", () => {
    const facts = factsByLabel(getProfileFacts(outfieldPlayer));

    assert.equal(facts["Listed market valuation"], "€25M");
});

test("formats valuation dates correctly", () => {
    const facts = factsByLabel(getProfileFacts(outfieldPlayer));

    assert.equal(facts["Valuation date"], "Jun 12, 2025");
});

test("formats age and physical measurements", () => {
    const facts = factsByLabel(getProfileFacts(outfieldPlayer));

    assert.equal(facts["Age"], "25 years");
    assert.equal(facts["Height"], "182 cm");
    assert.equal(facts["Weight"], "76 kg");
});

test("formats preferred foot and skill ratings", () => {
    const facts = factsByLabel(getProfileFacts(outfieldPlayer));

    assert.equal(facts["Preferred foot"], "Right");
    assert.equal(facts["Weak foot"], "4/5");
    assert.equal(facts["Skill moves"], "5/5");
});

test("handles missing descriptive profile facts", () => {
    const facts = getProfileFacts({});

    assert.equal(facts.length, 9);

    for (const fact of facts) {
        assert.equal(fact.value, "Unknown");
    }
});

test("preserves zero skill ratings", () => {
    const player = {
        ...outfieldPlayer,
        weak_foot: 0,
        skill_moves: 0
    };

    const facts = factsByLabel(getProfileFacts(player));

    assert.equal(facts["Weak foot"], "0/5");
    assert.equal(facts["Skill moves"], "0/5");
});

test("keeps listed valuation separate from model predictions", () => {
    const player = {
        ...outfieldPlayer,
        predicted_market_value_eur: 40000000
    };

    const facts = factsByLabel(getProfileFacts(player));

    assert.equal(facts["Listed market valuation"], "€25M");
});


// --------------------------------------------------
// Historical transfer summaries
// --------------------------------------------------

test("returns all four transfer summary fields", () => {
    assert.equal(getTransferSummary(outfieldPlayer).length, 4);
});

test("formats recorded and known transfer counts", () => {
    const facts = factsByLabel(getTransferSummary(outfieldPlayer));

    assert.equal(facts["Recorded transfers"], "3");
    assert.equal(facts["Transfers with known fees"], "2");
});

test("formats the latest recorded transfer date", () => {
    const facts = factsByLabel(getTransferSummary(outfieldPlayer));

    assert.equal(facts["Latest recorded transfer"], "Jul 1, 2024");
});

test("preserves a recorded zero transfer fee", () => {
    const facts = factsByLabel(getTransferSummary(outfieldPlayer));

    assert.equal(facts["Latest recorded fee"], "€0");
});

test("formats positive transfer fees", () => {
    const player = {
        ...outfieldPlayer,
        latest_transfer_fee_eur: 5000000
    };

    const facts = factsByLabel(getTransferSummary(player));

    assert.equal(facts["Latest recorded fee"], "€5M");
});

test("distinguishes missing fees from zero fees", () => {
    const player = {
        ...outfieldPlayer,
        latest_transfer_fee_eur: null
    };

    const facts = factsByLabel(getTransferSummary(player));

    assert.equal(facts["Latest recorded fee"], "Unknown");
});

test("identifies ambiguous latest transfer fees", () => {
    const player = {
        ...outfieldPlayer,
        latest_transfer_fee_ambiguous: true,
        latest_transfer_fee_eur: null
    };

    const facts = factsByLabel(getTransferSummary(player));

    assert.equal(facts["Latest recorded fee"], "Ambiguous");
});

test("prioritizes ambiguity over a numerical fee", () => {
    const player = {
        ...outfieldPlayer,
        latest_transfer_fee_ambiguous: true,
        latest_transfer_fee_eur: 5000000
    };

    const facts = factsByLabel(getTransferSummary(player));

    assert.equal(facts["Latest recorded fee"], "Ambiguous");
});

test("handles players with no recorded transfers", () => {
    const player = {
        transfer_count: 0,
        known_fee_count: 0,
        latest_transfer_date: null,
        latest_transfer_fee_eur: null
    };

    const facts = factsByLabel(getTransferSummary(player));

    assert.equal(facts["Recorded transfers"], "0");
    assert.equal(facts["Transfers with known fees"], "0");
    assert.equal(facts["Latest recorded transfer"], "Unknown");
    assert.equal(facts["Latest recorded fee"], "Unknown");
});

test("handles missing transfer summary information", () => {
    for (const fact of getTransferSummary({})) {
        assert.equal(fact.value, "Unknown");
    }
});


// --------------------------------------------------
// Individual transfer records
// --------------------------------------------------

test("retrieves records using a numerical canonical player ID", () => {
    assert.equal(
        getPlayerTransferRecords(transferHistory, 101).length,
        3
    );
});

test("retrieves records using a string canonical player ID", () => {
    assert.deepEqual(
        getPlayerTransferRecords(transferHistory, "101"),
        getPlayerTransferRecords(transferHistory, 101)
    );
});

test("retrieves only the requested player's history", () => {
    const records = getPlayerTransferRecords(transferHistory, 202);

    assert.equal(records.length, 1);
    assert.equal(records[0].from_club_name, "Club E");
});

test("sorts transfer records from newest to oldest", () => {
    const records = getPlayerTransferRecords(transferHistory, 101);

    assert.deepEqual(
        records.map(record => record.transfer_date),
        ["2024-07-01", "2022-07-01", "2020-07-01"]
    );
});

test("preserves zero, missing, and positive transfer fees", () => {
    const records = getPlayerTransferRecords(transferHistory, 101);

    assert.deepEqual(
        records.map(record => record.transfer_fee_eur),
        [0, null, 5000000]
    );
});

test("returns an empty array for an unknown player", () => {
    assert.deepEqual(
        getPlayerTransferRecords(transferHistory, 999),
        []
    );
});

test("handles an empty transfer history dataset", () => {
    assert.deepEqual(getPlayerTransferRecords({}, 101), []);
});

test("handles an explicitly empty player history", () => {
    assert.deepEqual(
        getPlayerTransferRecords({ "101": [] }, 101),
        []
    );
});

test("rejects null transfer history datasets", () => {
    assert.throws(
        () => getPlayerTransferRecords(null, 101),
        /Invalid transfer history dataset/
    );
});

test("rejects array-based transfer history datasets", () => {
    assert.throws(
        () => getPlayerTransferRecords([], 101),
        /Invalid transfer history dataset/
    );
});

test("rejects primitive transfer history datasets", () => {
    assert.throws(
        () => getPlayerTransferRecords("invalid", 101),
        /Invalid transfer history dataset/
    );
});

test("rejects invalid player transfer records", () => {
    assert.throws(
        () => getPlayerTransferRecords({ "101": {} }, 101),
        /Invalid player transfer records/
    );
});

test("rejects null player transfer records", () => {
    assert.throws(
        () => getPlayerTransferRecords({ "101": null }, 101),
        /Invalid player transfer records/
    );
});

test("places records with missing dates after dated records", () => {
    const history = {
        "101": [
            { transfer_date: null },
            { transfer_date: "2024-07-01" },
            { transfer_date: "2020-07-01" }
        ]
    };

    assert.deepEqual(
        getPlayerTransferRecords(history, 101)
            .map(record => record.transfer_date),
        ["2024-07-01", "2020-07-01", null]
    );
});

test("preserves distinct transfers occurring on the same date", () => {
    const history = {
        "101": [
            { transfer_date: "2024-07-01", to_club_name: "Club A" },
            { transfer_date: "2024-07-01", to_club_name: "Club B" }
        ]
    };

    assert.equal(getPlayerTransferRecords(history, 101).length, 2);
});

test("does not mutate the original transfer history", () => {
    const history = structuredClone(transferHistory);
    const original = structuredClone(history);

    getPlayerTransferRecords(history, 101);

    assert.deepEqual(history, original);
});

test("returns a separate array from the original records", () => {
    const records = getPlayerTransferRecords(transferHistory, 101);

    assert.notStrictEqual(records, transferHistory["101"]);
});


// --------------------------------------------------
// Lazy loading, caching, and error recovery
// --------------------------------------------------

test("does not load history when the loader is created", () => {
    let calls = 0;

    createTransferHistoryLoader(() => {
        calls += 1;
        return transferHistory;
    });

    assert.equal(calls, 0);
});

test("loads history when explicitly requested", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(() => {
        calls += 1;
        return transferHistory;
    });

    assert.deepEqual(await getHistory(), transferHistory);
    assert.equal(calls, 1);
});

test("caches successful history requests", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(() => {
        calls += 1;
        return transferHistory;
    });

    await getHistory();
    await getHistory();
    await getHistory();

    assert.equal(calls, 1);
});

test("shares a single promise between concurrent requests", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(async () => {
        calls += 1;
        return transferHistory;
    });

    const firstRequest = getHistory();
    const secondRequest = getHistory();

    assert.strictEqual(firstRequest, secondRequest);

    await Promise.all([firstRequest, secondRequest]);

    assert.equal(calls, 1);
});

test("returns the cached dataset without copying it", async () => {
    const getHistory = createTransferHistoryLoader(
        () => transferHistory
    );

    const first = await getHistory();
    const second = await getHistory();

    assert.strictEqual(first, second);
});

test("supports asynchronous data loading", async () => {
    const getHistory = createTransferHistoryLoader(
        async () => transferHistory
    );

    assert.deepEqual(await getHistory(), transferHistory);
});

test("propagates failed network requests", async () => {
    const getHistory = createTransferHistoryLoader(async () => {
        throw new Error("Network unavailable");
    });

    await assert.rejects(
        getHistory(),
        /Network unavailable/
    );
});

test("allows retrying after a failed network request", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(async () => {
        calls += 1;

        if (calls === 1) {
            throw new Error("Network unavailable");
        }

        return transferHistory;
    });

    await assert.rejects(getHistory(), /Network unavailable/);

    assert.deepEqual(await getHistory(), transferHistory);
    assert.equal(calls, 2);
});

test("caches a successful retry", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(async () => {
        calls += 1;

        if (calls === 1) {
            throw new Error("Temporary failure");
        }

        return transferHistory;
    });

    await assert.rejects(getHistory(), /Temporary failure/);

    await getHistory();
    await getHistory();

    assert.equal(calls, 2);
});

test("handles synchronous loading errors", async () => {
    const getHistory = createTransferHistoryLoader(() => {
        throw new Error("Loading failed");
    });

    await assert.rejects(getHistory(), /Loading failed/);
});

test("rejects null loaded datasets", async () => {
    const getHistory = createTransferHistoryLoader(() => null);

    await assert.rejects(
        getHistory(),
        /Invalid transfer history dataset/
    );
});

test("rejects array-based loaded datasets", async () => {
    const getHistory = createTransferHistoryLoader(() => []);

    await assert.rejects(
        getHistory(),
        /Invalid transfer history dataset/
    );
});

test("rejects primitive loaded datasets", async () => {
    const getHistory = createTransferHistoryLoader(
        () => "invalid"
    );

    await assert.rejects(
        getHistory(),
        /Invalid transfer history dataset/
    );
});

test("allows retrying after an invalid dataset response", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(() => {
        calls += 1;

        return calls === 1 ? null : transferHistory;
    });

    await assert.rejects(
        getHistory(),
        /Invalid transfer history dataset/
    );

    assert.deepEqual(await getHistory(), transferHistory);
    assert.equal(calls, 2);
});

test("accepts an empty but valid history dataset", async () => {
    const getHistory = createTransferHistoryLoader(() => ({}));

    assert.deepEqual(await getHistory(), {});
});

test("maintains independent caches for separate loader instances", async () => {
    let calls = 0;

    const loadHistory = () => {
        calls += 1;
        return transferHistory;
    };

    const firstLoader = createTransferHistoryLoader(loadHistory);
    const secondLoader = createTransferHistoryLoader(loadHistory);

    await firstLoader();
    await secondLoader();

    assert.equal(calls, 2);
});

test("shares failed requests and permits a subsequent retry", async () => {
    let calls = 0;

    const getHistory = createTransferHistoryLoader(async () => {
        calls += 1;

        if (calls === 1) {
            throw new Error("Temporary failure");
        }

        return transferHistory;
    });

    const results = await Promise.allSettled([
        getHistory(),
        getHistory()
    ]);

    assert.equal(results[0].status, "rejected");
    assert.equal(results[1].status, "rejected");
    assert.equal(calls, 1);

    assert.deepEqual(await getHistory(), transferHistory);
    assert.equal(calls, 2);
});