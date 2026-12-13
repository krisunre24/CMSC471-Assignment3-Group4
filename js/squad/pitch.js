/**
 * Interactive soccer pitch.
 *
 * Draws a vertical pitch in SVG and places one selectable slot for each
 * position in a formation. Formation selection and player assignment are
 * handled by other modules.
 */

import { matchSlots } from "./formations.js";

// A 68 m x 105 m pitch at ten SVG units per meter.
export const PITCH_WIDTH = 680;
export const PITCH_LENGTH = 1050;

const PITCH_PADDING = 12;
const SLOT_RADIUS = 40;
const MOVE_DURATION = 600;
const NAME_LIMIT = 13;

const ROLE_NAMES = {
    GK: "Goalkeeper",
    CB: "Center back",
    LB: "Left back",
    RB: "Right back",
    LWB: "Left wing back",
    RWB: "Right wing back",
    CDM: "Defensive midfielder",
    CM: "Central midfielder",
    CAM: "Attacking midfielder",
    LM: "Left midfielder",
    RM: "Right midfielder",
    LW: "Left winger",
    RW: "Right winger",
    CF: "Center forward",
    ST: "Striker"
};

/**
 * Convert formation percentages to SVG coordinates. Formation y values
 * increase toward the opponent's goal, which is drawn at the top.
 */
export function toPitchPoint({ x, y }) {
    return {
        x: (x / 100) * PITCH_WIDTH,
        y: ((100 - y) / 100) * PITCH_LENGTH
    };
}

/** Return the readable name of a position code. */
export function getRoleName(role) {
    return ROLE_NAMES[role] ?? role;
}

/** Shorten long names so neighbouring labels do not collide. */
export function fitName(name) {
    return name.length > NAME_LIMIT
        ? `${name.slice(0, NAME_LIMIT - 1).trimEnd()}…`
        : name;
}

/**
 * Draw the grass, boundary, halfway line, center circle and both ends.
 */
function drawMarkings(svg) {
    const markings = svg.append("g")
        .attr("class", "pitch-markings")
        .attr("aria-hidden", "true");

    const addRect = (x, y, width, height) => markings.append("rect")
        .attr("x", x)
        .attr("y", y)
        .attr("width", width)
        .attr("height", height);

    const stripeLength = PITCH_LENGTH / 10;

    for (let stripe = 0; stripe < 10; stripe += 2) {
        addRect(0, stripe * stripeLength, PITCH_WIDTH, stripeLength)
            .attr("class", "pitch-stripe");
    }

    addRect(0, 0, PITCH_WIDTH, PITCH_LENGTH);

    markings.append("line")
        .attr("x1", 0)
        .attr("x2", PITCH_WIDTH)
        .attr("y1", PITCH_LENGTH / 2)
        .attr("y2", PITCH_LENGTH / 2);

    markings.append("circle")
        .attr("cx", PITCH_WIDTH / 2)
        .attr("cy", PITCH_LENGTH / 2)
        .attr("r", 91.5);

    // Penalty area, goal area and penalty arc at each end.
    [false, true].forEach(isBottom => {
        const end = markings.append("g")
            .attr(
                "transform",
                isBottom
                    ? `rotate(180 ${PITCH_WIDTH / 2} ${PITCH_LENGTH / 2})`
                    : null
            );

        [[403.2, 165], [183.2, 55]].forEach(([width, depth]) => {
            end.append("rect")
                .attr("x", (PITCH_WIDTH - width) / 2)
                .attr("y", 0)
                .attr("width", width)
                .attr("height", depth);
        });

        end.append("path")
            .attr("d", "M 266.9 165 A 91.5 91.5 0 0 0 413.1 165");
    });
}

/**
 * Create a pitch inside a container.
 *
 * Returns render(formation, selectedSlotId, squad) and destroy(), where
 * squad maps slot IDs to players. Choosing a slot calls
 * onSlotSelect(slot); the caller decides what that changes.
 */
export function createPitch(container, { onSlotSelect } = {}) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    const svg = root.append("svg")
        .attr("class", "pitch-svg")
        .attr("viewBox", [
            -PITCH_PADDING,
            -PITCH_PADDING,
            PITCH_WIDTH + 2 * PITCH_PADDING,
            PITCH_LENGTH + 2 * PITCH_PADDING
        ].join(" "))
        .attr("role", "group");

    drawMarkings(svg);

    const slotLayer = svg.append("g");

    // Each marker keeps a token as formations change, so it can slide to
    // its new position instead of being redrawn.
    let previousSlots = [];
    let tokens = new Map();

    const getTransform = slot => {
        const point = toPitchPoint(slot);

        return `translate(${point.x}, ${point.y})`;
    };

    function render(formation, selectedSlotId = null, squad = new Map()) {
        svg.attr(
            "aria-label",
            `${formation.id} formation, attacking toward the top`
        );

        const matches = matchSlots(previousSlots, formation.slots);

        tokens = new Map(formation.slots.map((slot, index) => [
            slot.slot_id,
            tokens.get(matches.get(slot.slot_id)) ?? index
        ]));
        previousSlots = formation.slots;

        const slots = slotLayer.selectAll(".pitch-slot")
            .data(formation.slots, slot => tokens.get(slot.slot_id))
            .join(enter => {
                const group = enter.append("g")
                    .attr("class", "pitch-slot")
                    .attr("role", "button")
                    .attr("tabindex", 0)
                    .attr("transform", getTransform);

                group.append("circle")
                    .attr("r", SLOT_RADIUS);

                group.append("text")
                    .attr("class", "slot-label")
                    .attr("dy", "0.35em");

                group.append("text")
                    .attr("class", "slot-name")
                    .attr("y", SLOT_RADIUS + 26);

                return group;
            });

        const isOutOfPosition = slot =>
            squad.has(slot.slot_id)
            && !squad.get(slot.slot_id).positions.includes(slot.role);

        slots
            .classed("is-selected", slot => slot.slot_id === selectedSlotId)
            .classed("is-filled", slot => squad.has(slot.slot_id))
            .classed("is-out-of-position", isOutOfPosition)
            .attr("aria-pressed", slot => slot.slot_id === selectedSlotId)
            .attr("aria-label", slot => {
                const player = squad.get(slot.slot_id);
                const position =
                    `${getRoleName(slot.role)} (${slot.slot_id})`;

                if (!player) {
                    return `${position}, empty`;
                }

                return `${position}, ${player.short_name}`
                    + (isOutOfPosition(slot) ? ", out of position" : "");
            })
            .on("click", (event, slot) => onSlotSelect?.(slot))
            .on("keydown", (event, slot) => {
                if (event.key === "Enter" || event.key === " ") {
                    // Stop the space bar from scrolling the page.
                    event.preventDefault();
                    onSlotSelect?.(slot);
                }
            });

        // A filled slot shows the player's rating in that position.
        slots.select(".slot-label")
            .text(slot =>
                squad.get(slot.slot_id)?.position_ratings[slot.role].base
                ?? slot.role
            );

        slots.select(".slot-name")
            .text(slot => {
                const player = squad.get(slot.slot_id);

                return player ? fitName(player.short_name) : "";
            });

        const reduceMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches;

        slots.transition()
            .duration(reduceMotion ? 0 : MOVE_DURATION)
            .attr("transform", getTransform);
    }

    return {
        render,
        destroy: () => root.selectAll("*").remove()
    };
}
