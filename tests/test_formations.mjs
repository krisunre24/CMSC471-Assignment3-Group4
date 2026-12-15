/**
 * Unit tests for formation notes and slot matching.
 *
 * Run with: node --test tests/test_formations.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
    DEFAULT_FORMATION_ID,
    FORMATION_NOTES,
    matchSlots
} from "../js/squad/formations.js";

const { formations } = JSON.parse(
    readFileSync(
        new URL("../data/processed/formations.json", import.meta.url),
        "utf8"
    )
);

const byId = id => formations.find(formation => formation.id === id);

test("has a note for every formation and a valid default", () => {
    assert.deepEqual(
        Object.keys(FORMATION_NOTES),
        formations.map(formation => formation.id)
    );
    assert.ok(byId(DEFAULT_FORMATION_ID));
});

test("pairs all eleven slots one to one between any two formations", () => {
    for (const from of formations) {
        for (const to of formations) {
            const matches = matchSlots(from.slots, to.slots);

            assert.equal(matches.size, 11);
            assert.equal(new Set(matches.values()).size, 11);
            assert.equal(matches.get("GK"), "GK");
        }
    }
});

test("keeps shared slot IDs and pairs the rest sensibly", () => {
    const matches = matchSlots(byId("4-3-3").slots, byId("4-4-2").slots);

    assert.equal(matches.get("LCB"), "LCB");
    assert.equal(matches.get("LCM"), "LCM");
    assert.equal(matches.get("LM"), "LW");
    assert.equal(matches.get("RST"), "RW");
    assert.equal(matches.get("RCM"), "CDM");
});

test("never moves a player between defense and attack", () => {
    for (const from of formations) {
        for (const to of formations) {
            const matches = matchSlots(from.slots, to.slots);

            for (const slot of to.slots) {
                const old = from.slots.find(
                    item => item.slot_id === matches.get(slot.slot_id)
                );

                assert.ok(
                    !(old.y < 35 && slot.y >= 70)
                        && !(old.y >= 70 && slot.y < 35),
                    `${from.id} to ${to.id}: ${old.slot_id} to `
                        + slot.slot_id
                );
            }
        }
    }
});

test("returns no pairs when there is no earlier formation", () => {
    assert.equal(matchSlots([], byId("4-3-3").slots).size, 0);
});
