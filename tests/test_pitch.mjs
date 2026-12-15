/**
 * Unit tests for the pitch geometry and role names.
 *
 * Run with: node --test tests/test_pitch.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
    PITCH_LENGTH,
    PITCH_WIDTH,
    getRoleName,
    toPitchPoint
} from "../js/squad/pitch.js";

const { formations } = JSON.parse(
    readFileSync(
        new URL("../data/processed/formations.json", import.meta.url),
        "utf8"
    )
);

test("maps the team's own goal to the bottom of the pitch", () => {
    assert.deepEqual(toPitchPoint({ x: 0, y: 0 }), {
        x: 0,
        y: PITCH_LENGTH
    });
    assert.deepEqual(toPitchPoint({ x: 100, y: 100 }), {
        x: PITCH_WIDTH,
        y: 0
    });
});

test("places every formation slot on the pitch with a role name", () => {
    for (const formation of formations) {
        for (const slot of formation.slots) {
            const { x, y } = toPitchPoint(slot);

            assert.ok(x >= 0 && x <= PITCH_WIDTH);
            assert.ok(y >= 0 && y <= PITCH_LENGTH);
            assert.notEqual(getRoleName(slot.role), slot.role);
        }
    }
});

test("falls back to the position code for unknown roles", () => {
    assert.equal(getRoleName("XYZ"), "XYZ");
});
