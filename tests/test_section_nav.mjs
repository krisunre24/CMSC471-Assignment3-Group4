/**
 * Unit tests for choosing the active section in the sidebar.
 *
 * Run with: node --test tests/test_section_nav.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { findActiveId } from "../js/sectionNav.js";

// Sections as measured from the top of the window, in page order.
const sections = (...tops) => tops.map((top, i) => ({
    id: `s${i}`,
    top,
    hidden: false
}));

test("the last section above the reading line is active", () => {
    assert.equal(findActiveId(sections(-900, -300, 200, 900), 300), "s2");
});

test("a section is active as soon as its top reaches the line", () => {
    assert.equal(findActiveId(sections(-500, 300, 900), 300), "s1");
    assert.equal(findActiveId(sections(-500, 301, 900), 300), "s0");
});

test("the first section is active before any has reached the line", () => {
    assert.equal(findActiveId(sections(120, 800, 1600), 300), "s0");
    assert.equal(findActiveId(sections(500, 800, 1600), 300), "s0");
});

test("hidden sections are skipped", () => {
    const list = sections(-900, -300, 200);

    list[2].hidden = true;

    assert.equal(findActiveId(list, 300), "s1");
});

test("a hidden first section does not become the default", () => {
    const list = sections(0, 600, 1200);

    list[0].hidden = true;

    assert.equal(findActiveId(list, 300), "s1");
});

test("the last visible section wins at the bottom of the page", () => {
    // The final section is short, so its top never reaches the line.
    assert.equal(findActiveId(sections(-900, -300, 700), 300, true), "s2");
});

test("returns null when nothing is visible", () => {
    const list = sections(0, 100);

    list.forEach(section => { section.hidden = true; });

    assert.equal(findActiveId(list, 300), null);
    assert.equal(findActiveId([], 300), null);
});
