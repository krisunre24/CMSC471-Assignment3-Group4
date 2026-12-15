/**
 * Unit tests for the chemistry scoring module.
 *
 * Run with: node --test tests/test_chemistry.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    createFamiliarityIndex,
    describeLink,
    scoreLink,
    scoreSquad
} from "../js/squad/chemistry.js";

const index = createFamiliarityIndex({
    full_familiarity_starts: 20,
    players_with_starts: [1, 2, 3],
    pairs: [[1, 2, 40]]
});

const player = (id, club, league, nationality) => ({
    player_id: id,
    short_name: `Player ${id}`,
    club_team_id: club,
    league_id: league,
    nationality_id: nationality
});

test("finds pairs in either order and separates zero from unknown", () => {
    assert.equal(index.getSharedStarts(2, 1), 40);
    assert.equal(index.getSharedStarts(1, 3), 0);
    assert.equal(index.getSharedStarts(1, 4), null);
});

test("caps familiarity and adds the shared factors", () => {
    const link = scoreLink(player(1, 5, 6, 7), player(2, 5, 6, 7), index);

    assert.equal(link.score, 100);
    assert.match(describeLink(link), /40 shared starts, same club/);
});

test("does not treat two missing values as a match", () => {
    const link = scoreLink(
        player(1, null, null, null),
        player(4, null, null, null),
        index
    );

    assert.equal(link.score, 0);
    assert.equal(describeLink(link), "unknown history");
});

test("handles the empty placeholder dataset", () => {
    const empty = createFamiliarityIndex({});

    assert.equal(empty.hasData, false);
    assert.equal(empty.getSharedStarts(1, 2), null);
});

test("averages only the links with both players picked", () => {
    const formation = { links: [["A", "B"], ["B", "C"], ["C", "D"]] };
    const squad = new Map([
        ["A", player(1, 5, 6, 7)],
        ["B", player(2, 5, 6, 7)],
        ["C", player(3, 8, 9, 10)]
    ]);
    const result = scoreSquad(formation, squad, index);

    assert.equal(result.links.length, 2);
    assert.equal(result.possibleLinks, 3);
    assert.equal(result.teamScore, 50);
    assert.equal(scoreSquad(formation, new Map(), index).teamScore, null);
});
