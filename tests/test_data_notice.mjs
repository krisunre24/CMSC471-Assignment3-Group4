/**
 * Unit tests for the data notice and its "don't show again" choice.
 *
 * Run with: node --test tests/test_data_notice.mjs
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
    HIDE_KEY,
    initializeDataNotice,
    isHidden,
    rememberHidden
} from "../js/dataNotice.js";

/** A minimal stand-in for localStorage. */
function makeStorage() {
    const values = new Map();

    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value))
    };
}

/** Storage that throws, as some browsers do when it is blocked. */
const brokenStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); }
};

/**
 * A minimal stand-in for the <dialog> element, its acknowledge controls and
 * its "don't show again" checkbox.
 */
function makeDialog() {
    const listeners = {};
    const controls = [];
    const checkbox = { checked: false };
    const dialog = {
        open: false,
        checkbox,
        showModal() { dialog.open = true; },
        close() {
            dialog.open = false;
            listeners.close?.();
        },
        addEventListener(type, handler) { listeners[type] = handler; },
        querySelectorAll: () => controls,
        querySelector: selector =>
            selector === "[data-remember]" ? checkbox : null,
        fire: (type, event = {}) => listeners[type](event),
        addControl() {
            const control = {
                handler: null,
                addEventListener(type, handler) { control.handler = handler; }
            };

            controls.push(control);

            return control;
        }
    };

    return dialog;
}

test("a new visitor has not chosen to hide the notice", () => {
    assert.equal(isHidden(makeStorage()), false);
});

test("remembers the choice to hide the notice", () => {
    const storage = makeStorage();

    rememberHidden(storage);

    assert.equal(storage.getItem(HIDE_KEY), "1");
    assert.equal(isHidden(storage), true);
});

test("tolerates missing or failing storage", () => {
    assert.equal(isHidden(null), false);
    assert.equal(isHidden(brokenStorage), false);
    assert.doesNotThrow(() => rememberHidden(null));
    assert.doesNotThrow(() => rememberHidden(brokenStorage));
});

test("shows the notice on every visit by default", () => {
    // Two page loads with nothing saved in between.
    for (let visit = 0; visit < 2; visit += 1) {
        const dialog = makeDialog();

        initializeDataNotice(dialog, makeStorage());

        assert.equal(dialog.open, true);
    }
});

test("does not show the notice to a visitor who chose to hide it", () => {
    const dialog = makeDialog();
    const storage = makeStorage();

    rememberHidden(storage);
    initializeDataNotice(dialog, storage);

    assert.equal(dialog.open, false);
});

test("acknowledging without the checkbox saves nothing", () => {
    const dialog = makeDialog();
    const storage = makeStorage();
    const control = dialog.addControl();

    initializeDataNotice(dialog, storage);
    control.handler();

    assert.equal(dialog.open, false);
    assert.equal(isHidden(storage), false);
});

test("acknowledging with the checkbox ticked saves the choice", () => {
    const dialog = makeDialog();
    const storage = makeStorage();
    const control = dialog.addControl();

    initializeDataNotice(dialog, storage);
    dialog.checkbox.checked = true;
    control.handler();

    assert.equal(dialog.open, false);
    assert.equal(isHidden(storage), true);
});

test("the next visit stays quiet after the checkbox was ticked", () => {
    const storage = makeStorage();
    const first = makeDialog();
    const control = first.addControl();

    initializeDataNotice(first, storage);
    first.checkbox.checked = true;
    control.handler();

    const second = makeDialog();

    initializeDataNotice(second, storage);

    assert.equal(second.open, false);
});

test("the next visit shows the notice again if it was left unticked", () => {
    const storage = makeStorage();
    const first = makeDialog();
    const control = first.addControl();

    initializeDataNotice(first, storage);
    control.handler();

    const second = makeDialog();

    initializeDataNotice(second, storage);

    assert.equal(second.open, true);
});

test("every acknowledge control saves a ticked checkbox", () => {
    const storage = makeStorage();
    const dialog = makeDialog();
    const first = dialog.addControl();
    const second = dialog.addControl();

    initializeDataNotice(dialog, storage);
    dialog.checkbox.checked = true;
    second.handler();

    assert.equal(isHidden(storage), true);
    assert.equal(dialog.open, false);
    assert.equal(typeof first.handler, "function");
});

test("blocks Escape so the notice cannot be skipped", () => {
    const dialog = makeDialog();
    let prevented = false;

    initializeDataNotice(dialog, makeStorage());
    dialog.fire("cancel", { preventDefault: () => { prevented = true; } });

    assert.equal(prevented, true);
    assert.equal(dialog.open, true);
});

test("reopens if a browser closes it without acknowledgment", () => {
    const dialog = makeDialog();

    initializeDataNotice(dialog, makeStorage());
    dialog.close();

    assert.equal(dialog.open, true);
});

test("stays closed after acknowledgment even if storage is blocked", () => {
    const dialog = makeDialog();
    const control = dialog.addControl();

    initializeDataNotice(dialog, brokenStorage);
    dialog.checkbox.checked = true;
    control.handler();

    assert.equal(dialog.open, false);
});

test("a control can open a collapsed section", () => {
    const dialog = makeDialog();
    const control = dialog.addControl();
    const opened = [];

    globalThis.document = {
        getElementById: id => ({
            setAttribute: (name, value) => opened.push([id, name, value])
        })
    };

    try {
        initializeDataNotice(dialog, makeStorage());
        control.handler({ currentTarget: { dataset: { open: "details" } } });
    } finally {
        delete globalThis.document;
    }

    assert.deepEqual(opened, [["details", "open", ""]]);
});

test("does nothing without a dialog element", () => {
    assert.doesNotThrow(() => initializeDataNotice(null, makeStorage()));
    assert.doesNotThrow(() => initializeDataNotice({}, makeStorage()));
});
