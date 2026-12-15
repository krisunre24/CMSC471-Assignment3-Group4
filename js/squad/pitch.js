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
// How close, in pitch units, a dragged marker must be to a slot to land.
const DROP_DISTANCE = SLOT_RADIUS * 1.8;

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
 * Return the slot nearest a dragged marker, or null if none is within
 * reach. The slot being dragged from is ignored.
 */
export function findDropSlot(slots, point, fromSlotId) {
    let nearest = null;
    let best = DROP_DISTANCE;

    for (const slot of slots) {
        const target = toPitchPoint(slot);
        const distance = Math.hypot(target.x - point.x, target.y - point.y);

        if (slot.slot_id !== fromSlotId && distance <= best) {
            nearest = slot;
            best = distance;
        }
    }

    return nearest;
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
 * Returns render(formation, selectedSlotId, squad, links) and destroy(),
 * where squad maps slot IDs to players and links are scored chemistry
 * links. Choosing a slot calls onSlotSelect(slot) and choosing a link calls
 * onLinkSelect(key); the caller decides what those change.
 *
 * Filled markers can be dragged. canDrop(from, to) says whether a drop is
 * allowed, and onDrop(from, to) is called when a marker lands on a slot.
 * Set readOnly to true to display a squad without editing interactions.
 */
export function createPitch(
    container,
    {
        onSlotSelect,
        onLinkSelect,
        canDrop,
        onDrop,
        readOnly = false
    } = {}
) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    const svg = root.append("svg")
        .attr("class", "pitch-svg")
        .classed("is-read-only", readOnly)
        .attr("viewBox", [
            -PITCH_PADDING,
            -PITCH_PADDING,
            PITCH_WIDTH + 2 * PITCH_PADDING,
            PITCH_LENGTH + 2 * PITCH_PADDING
        ].join(" "))
        .attr("role", "group");

    drawMarkings(svg);

    // Lines sit underneath the player markers.
    const linkLayer = svg.append("g");
    const slotLayer = svg.append("g");

    // Each marker keeps a token as formations change, so it can slide to
    // its new position instead of being redrawn.
    let previousSlots = [];
    let tokens = new Map();

    const getTransform = slot => {
        const point = toPitchPoint(slot);

        return `translate(${point.x}, ${point.y})`;
    };

    let currentSquad = new Map();
    let dragged = null;

    function markDropTarget(target, allowed) {
        slotLayer.selectAll(".pitch-slot")
            .classed("is-drop-target", slot => slot === target && allowed)
            .classed("is-drop-blocked", slot => slot === target && !allowed);
    }

    const drag = d3.drag()
        .filter((event, slot) =>
            !event.ctrlKey && !event.button
            && currentSquad.has(slot.slot_id))
        // Small pointer movements still count as a click.
        .clickDistance(6)
        .subject((event, slot) => toPitchPoint(slot))
        .on("start", (event, slot) => {
            dragged = { slot, start: toPitchPoint(slot), moved: false };
        })
        .on("drag", function (event) {
            const { slot, start } = dragged;

            if (!dragged.moved) {
                if (Math.hypot(event.x - start.x, event.y - start.y) < 12) {
                    return;
                }

                dragged.moved = true;
                d3.select(this).raise().classed("is-dragging", true);
            }

            d3.select(this)
                .interrupt()
                .attr("transform", `translate(${event.x}, ${event.y})`);

            const target = findDropSlot(previousSlots, event, slot.slot_id);

            markDropTarget(target, target && canDrop?.(slot, target));
        })
        .on("end", function (event) {
            const { slot, moved } = dragged;
            dragged = null;

            if (!moved) {
                return;
            }

            const node = d3.select(this).classed("is-dragging", false);
            const target = findDropSlot(previousSlots, event, slot.slot_id);

            markDropTarget(null);

            if (!target) {
                node.transition().attr("transform", getTransform(slot));
                return;
            }

            if (canDrop?.(slot, target)) {
                // Trade markers so each one slides with its player.
                const moving = tokens.get(slot.slot_id);
                tokens.set(slot.slot_id, tokens.get(target.slot_id));
                tokens.set(target.slot_id, moving);
            } else {
                node.transition().attr("transform", getTransform(slot));
            }

            onDrop?.(slot, target);
        });

    // Weak links are thin and pale; strong links are thick and gold.
    const linkColor = score =>
        d3.interpolateRgb("#dfe7ec", "#ffc93c")(score / 100);

    function renderLinks(formation, links, activeKey, duration) {
        const scored = new Map(links.map(link => [link.key, link]));
        const points = new Map(formation.slots.map(
            slot => [slot.slot_id, toPitchPoint(slot)]
        ));
        const setEnds = selection => selection
            .attr("x1", item => points.get(item.from).x)
            .attr("y1", item => points.get(item.from).y)
            .attr("x2", item => points.get(item.to).x)
            .attr("y2", item => points.get(item.to).y);

        const groups = linkLayer.selectAll(".pitch-link")
            .data(
                formation.links.map(([from, to]) => ({
                    from,
                    to,
                    key: `${from}-${to}`,
                    link: scored.get(`${from}-${to}`)
                })),
                item => item.key
            )
            .join(enter => {
                const group = enter.append("g").attr("class", "pitch-link");

                setEnds(group.append("line").attr("class", "link-line"));
                setEnds(group.append("line").attr("class", "link-hit"));
                group.select(".link-hit").append("title");

                return group;
            });

        groups
            .classed("is-scored", item => Boolean(item.link))
            .classed("is-unknown", item => item.link?.sharedStarts === null)
            .classed("is-active", item => item.key === activeKey);

        setEnds(groups.select(".link-line")
            .style("stroke", item =>
                item.link ? linkColor(item.link.score) : null)
            .style("stroke-width", item =>
                item.link ? 4 + (item.link.score / 100) * 12 : null)
            .transition()
            .duration(duration));

        const hits = groups.select(".link-hit");

        setEnds(hits);
        hits.on("click", readOnly ? null : (event, item) => {
            if (item.link) {
                onLinkSelect?.(item.key);
            }
        });
        hits.select("title").text(item => item.link
            ? `Chemistry ${Math.round(item.link.score)} of 100`
            : "");
    }

    function render(
        formation,
        selectedSlotId = null,
        squad = new Map(),
        links = [],
        activeKey = null
    ) {
        svg.attr(
            "aria-label",
            `${formation.id} formation, attacking toward the top`
        );

        // A redraw of the same formation keeps each marker where it is.
        const matches = matchSlots(previousSlots, formation.slots);
        currentSquad = squad;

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
                    .attr("role", readOnly ? "img" : "button")
                    .attr("tabindex", readOnly ? null : 0)
                    .attr("transform", getTransform);

                // Only the editable pitch supports dragging players.
                if (!readOnly) {
                    group.call(drag);
                }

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
            .attr("aria-pressed", slot =>
                readOnly ? null : slot.slot_id === selectedSlotId
            )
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
            .on("click", readOnly ? null : (event, slot) => {
                onSlotSelect?.(slot);
            })
            .on("keydown", readOnly ? null : (event, slot) => {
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

        const duration = reduceMotion ? 0 : MOVE_DURATION;

        slots.transition()
            .duration(duration)
            .attr("transform", getTransform);

        renderLinks(formation, links, activeKey, duration);
    }

    return {
        render,
        destroy: () => root.selectAll("*").remove()
    };
}
