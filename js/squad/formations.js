/**
 * Formation selection.
 *
 * Renders the formation menu and works out where each position goes when
 * the shape changes.
 */

export const DEFAULT_FORMATION_ID = "4-3-3";

// Plain-language trade-offs. These are general tendencies, not rankings.
export const FORMATION_NOTES = {
    "4-3-3": "Three forwards keep the pitch wide, with one midfielder "
        + "holding back to protect the defense.",
    "4-4-2": "Two banks of four and a strike pair. Simple and balanced, "
        + "but the two central midfielders cover a lot of ground.",
    "4-2-3-1": "Two defensive midfielders give security behind three "
        + "creators and a lone striker.",
    "3-5-2": "Wing backs supply all the width, so they must both attack "
        + "and defend. Three center backs cover behind them.",
    "3-4-3": "An attacking shape with three forwards. The back three can "
        + "be exposed out wide.",
    "4-1-4-1": "A single holding midfielder screens the defense behind a "
        + "line of four, leaving one striker up front."
};

// Extra cost, in the same units as the squared pitch distance, for moving a
// player between defense, midfield and attack. It is multiplied by the
// squared number of lines crossed, so a striker becoming a defender costs
// four times as much as becoming a midfielder.
const LINE_PENALTY = 3000;
// Extra cost for sending a player to a slot with a different ID when their
// own slot ID still exists in the new formation, so players stay put where
// they can.
const RENAME_PENALTY = 2000;

/**
 * 0 for defense, 1 for midfield and 2 for attack, from the slot's depth on
 * the pitch (y is 0 at its own goal and 100 at the opponent's).
 */
function getLine({ y }) {
    if (y < 35) {
        return 0;
    }

    return y < 70 ? 1 : 2;
}

/**
 * Cost of moving from one slot to another. Sideways moves cost more, so
 * players tend to stay on their side. Changing lines costs extra, so a
 * striker does not become a defender.
 */
function moveCost(from, to) {
    const distance = (2 * (from.x - to.x)) ** 2 + (from.y - to.y) ** 2;

    const lineChange = LINE_PENALTY * (getLine(from) - getLine(to)) ** 2;

    return (from.role === to.role ? distance / 2 : distance) + lineChange;
}

/**
 * Pair every slot of one formation with a slot of another, returning a
 * Map from new slot ID to old slot ID.
 *
 * Finds the pairing with the lowest total cost, strongly preferring to
 * keep slot IDs found in both formations. With eleven slots, every subset
 * of new slots can be checked quickly.
 */
export function matchSlots(fromSlots, toSlots) {
    const fromIds = new Set(fromSlots.map(slot => slot.slot_id));
    const shared = new Set(
        toSlots.map(slot => slot.slot_id).filter(id => fromIds.has(id))
    );

    // best maps a bit mask of used new slots to its cheapest pairing.
    let best = new Map([[0, { cost: 0, pairs: [] }]]);

    for (const from of fromSlots) {
        const next = new Map();

        for (const [used, state] of best) {
            toSlots.forEach((to, index) => {
                const bit = 1 << index;

                if (used & bit) {
                    return;
                }

                let cost = state.cost;

                if (from.slot_id !== to.slot_id) {
                    cost += moveCost(from, to);

                    if (shared.has(from.slot_id)) {
                        cost += RENAME_PENALTY;
                    }
                }

                const current = next.get(used | bit);

                if (!current || cost < current.cost) {
                    next.set(used | bit, {
                        cost,
                        pairs: [...state.pairs, [to.slot_id, from.slot_id]]
                    });
                }
            });
        }

        best = next;
    }

    const [result] = best.values();

    return new Map(result.pairs);
}

/**
 * Render one radio button per formation. Native radios provide arrow-key
 * navigation without extra code.
 */
export function createFormationSelector(
    container,
    formations,
    { selectedId = DEFAULT_FORMATION_ID, onChange } = {}
) {
    const root = d3.select(container);

    const options = root.selectAll(".formation-option")
        .data(formations, formation => formation.id)
        .join("label")
        .attr("class", "formation-option");

    options.append("input")
        .attr("type", "radio")
        .attr("name", "formation")
        .attr("value", formation => formation.id)
        .property("checked", formation => formation.id === selectedId)
        .on("change", (event, formation) => onChange?.(formation));

    options.append("span")
        .text(formation => formation.id);

    return {
        destroy: () => root.selectAll(".formation-option").remove()
    };
}
