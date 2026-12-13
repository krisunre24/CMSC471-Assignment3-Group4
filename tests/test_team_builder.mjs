import { test } from "node:test";
import assert from "node:assert/strict";

import { fitName } from "../js/squad/pitch.js";
import {
    assignPlayer,
    findCandidates,
    getSlotRating,
    remapSquad,
    removePlayer
} from "../js/squad/teamBuilder.js";

const player = (id, positions, value, rating) => ({
    player_id: id,
    short_name: `Player ${id}`,
    long_name: id === 1 ? "José Álvarez" : `Full Name ${id}`,
    positions,
    is_goalkeeper: positions[0] === "GK",
    market_value_in_eur: value,
    position_ratings: { ST: { base: rating }, CB: { base: 50 },
        GK: { base: 70 } }
});

const striker = player(1, ["ST"], 10, 80);
const cheap = player(2, ["ST"], 5, 70);
const defender = player(3, ["CB"], 8, 40);
const keeper = player(4, ["GK"], 3, 20);
const everyone = [striker, cheap, defender, keeper];

const slot = (slotId, role = slotId) => ({ slot_id: slotId, role });
const ids = results => results.map(item => item.player.player_id);

test("moves a player instead of duplicating them", () => {
    const first = assignPlayer(new Map(), slot("LST", "ST"), striker);
    const second = assignPlayer(first, slot("RST", "ST"), striker);

    assert.deepEqual([...second.keys()], ["RST"]);
    assert.deepEqual([...first.keys()], ["LST"]);
});

test("replaces and removes players", () => {
    const squad = assignPlayer(new Map(), slot("ST"), striker);
    const replaced = assignPlayer(squad, slot("ST"), cheap);

    assert.equal(replaced.get("ST"), cheap);
    assert.equal(removePlayer(replaced, "ST").size, 0);
});

test("keeps goalkeepers and outfield players apart", () => {
    assert.throws(() => assignPlayer(new Map(), slot("GK"), striker));
    assert.throws(() => assignPlayer(new Map(), slot("ST"), keeper));
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "GK" })),
        [4]
    );
});

test("filters candidates by position, cost, name and squad", () => {
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "ST" })),
        [1, 2]
    );
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "ST", naturalOnly: false })),
        [1, 2, 3]
    );
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "ST", maxCost: 5 })),
        [2]
    );
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "ST", search: "alvarez jose" })),
        [1]
    );
    assert.deepEqual(
        ids(findCandidates(everyone, {
            role: "ST",
            squad: new Map([["ST", striker]])
        })),
        [2]
    );
});

test("sorts by price when asked", () => {
    assert.deepEqual(
        ids(findCandidates(everyone, { role: "ST", sortBy: "price" })),
        [2, 1]
    );
});

test("carries players into new slots after a formation change", () => {
    const squad = new Map([["ST", striker]]);
    const matches = new Map([["LST", "ST"], ["RST", "RW"]]);

    assert.deepEqual([...remapSquad(squad, matches)], [["LST", striker]]);
});

test("reads slot ratings and shortens long names", () => {
    assert.equal(getSlotRating(striker, "ST"), 80);
    assert.equal(fitName("L. Messi"), "L. Messi");
    assert.equal(fitName("T. Alexander-Arnold"), "T. Alexander…");
});
