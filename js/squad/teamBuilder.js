/**
 * Starting XI builder.
 *
 * Holds the squad and connects the pitch, formation menu, budget, player
 * picker and chemistry panel. A squad maps slot IDs to players.
 */

import { formatCurrency, normalizeSearchText } from "../state.js";
import { evaluateSquad } from "../comparison/teamScore.js";
import { createTeamScorePanel } from "../comparison/teamScorePanel.js";
import { createBudgetControl, summarizeBudget } from "./budget.js";
import {
    createChemistryPanel,
    createFamiliarityIndex,
    scoreSquad
} from "./chemistry.js";
import {
    DEFAULT_FORMATION_ID,
    FORMATION_NOTES,
    createFormationSelector,
    matchSlots
} from "./formations.js";
import { createPitch, getRoleName } from "./pitch.js";

// Most candidates listed in the picker at once.
const RESULT_LIMIT = 20;

const SORTS = {
    rating: (a, b) =>
        b.rating - a.rating
        || a.player.market_value_in_eur - b.player.market_value_in_eur,
    price: (a, b) =>
        a.player.market_value_in_eur - b.player.market_value_in_eur
        || b.rating - a.rating
};

/** FC26 base rating of a player in a position, ignoring modifiers. */
export function getSlotRating(player, role) {
    return player.position_ratings[role]?.base ?? 0;
}

/** Whether FC26 lists the role among the player's positions. */
export function isNaturalPosition(player, role) {
    return player.positions.includes(role);
}

/**
 * Goalkeepers only keep goal and outfield players never do. Outfield
 * players may otherwise be used out of position.
 */
export function canPlay(player, role) {
    return player.is_goalkeeper === (role === "GK");
}

/**
 * Return a new squad with the player in the slot. A player already in
 * another slot is moved, so nobody appears twice.
 */
export function assignPlayer(squad, slot, player) {
    if (!canPlay(player, slot.role)) {
        throw new Error(`${player.short_name} cannot play ${slot.role}.`);
    }

    const next = new Map(
        [...squad].filter(
            ([, other]) => other.player_id !== player.player_id
        )
    );

    return next.set(slot.slot_id, player);
}

/** Return a new squad with the slot emptied. */
export function removePlayer(squad, slotId) {
    const next = new Map(squad);
    next.delete(slotId);

    return next;
}

/** Move players to their new slots using matchSlots() results. */
export function remapSquad(squad, matches) {
    return new Map(
        [...matches]
            .filter(([, oldId]) => squad.has(oldId))
            .map(([newId, oldId]) => [newId, squad.get(oldId)])
    );
}

/** Whether the players in two slots may trade places. */
export function canSwap(squad, from, to) {
    const moving = squad.get(from.slot_id);
    const other = squad.get(to.slot_id);

    return Boolean(moving)
        && from.slot_id !== to.slot_id
        && canPlay(moving, to.role)
        && (!other || canPlay(other, from.role));
}

/**
 * Return a new squad with two slots traded. An empty destination simply
 * receives the player.
 */
export function swapPlayers(squad, from, to) {
    if (!canSwap(squad, from, to)) {
        throw new Error(`Cannot swap ${from.slot_id} and ${to.slot_id}.`);
    }

    const next = new Map(squad);
    const other = squad.get(to.slot_id);

    next.set(to.slot_id, squad.get(from.slot_id));

    if (other) {
        next.set(from.slot_id, other);
    } else {
        next.delete(from.slot_id);
    }

    return next;
}

/**
 * List players who could fill a slot, leaving out everyone already in the
 * squad.
 */
export function findCandidates(players, {
    role,
    squad = new Map(),
    search = "",
    maxCost = Infinity,
    naturalOnly = true,
    sortBy = "rating"
}) {
    const picked = new Set(
        [...squad.values()].map(player => player.player_id)
    );
    const terms = normalizeSearchText(search).split(" ").filter(Boolean);

    return players
        .filter(player => {
            if (
                picked.has(player.player_id)
                || !canPlay(player, role)
                || player.market_value_in_eur > maxCost
                || (naturalOnly && !isNaturalPosition(player, role))
            ) {
                return false;
            }

            if (terms.length === 0) {
                return true;
            }

            const name = normalizeSearchText(
                `${player.short_name} ${player.long_name}`
            );

            return terms.every(term => name.includes(term));
        })
        .map(player => ({ player, rating: getSlotRating(player, role) }))
        .sort((a, b) =>
            SORTS[sortBy](a, b) || a.player.player_id - b.player.player_id
        );
}

/**
 * Build the squad section inside the given element.
 *
 * Exposes squad, formation, budget and evaluation getters, plus
 * subscriptions for recommendation and comparison features.
 */
export function createTeamBuilder(
    root,
    players,
    formations,
    chemistryData
) {
    /** Look up an element inside the squad builder section. */
    const find = selector => root.querySelector(selector);

    const status = find("#pitch-status");
    const note = find("#formation-note");
    const picker = d3.select(find("#player-picker"));
    const title = picker.select("#picker-title");
    const controls = picker.select("#picker-controls");
    const current = picker.select("#picker-current");
    const search = picker.select("#picker-search");
    const affordable = picker.select("#picker-affordable");
    const natural = picker.select("#picker-natural");
    const sort = picker.select("#picker-sort");
    const count = picker.select("#picker-count");
    const list = picker.select("#picker-results");
    const clear = d3.select(find("#clear-squad"));
    const swapTarget = picker.select("#picker-swap-target");
    const swapButton = picker.select("#picker-swap-button");

    let formation = formations.find(
        item => item.id === DEFAULT_FORMATION_ID
    );
    let selectedSlotId = null;
    let squad = new Map();
    let activeLinkKey = null;

    const familiarity = createFamiliarityIndex(chemistryData);
    /** Score every chemistry link of the current squad. */
    const getChemistry = () => scoreSquad(formation, squad, familiarity);

    const scorePanel = createTeamScorePanel(find("#team-score-panel"));
    const listeners = new Set();

    let lastScoredSquad = null;
    let lastScoredFormation = null;
    let lastScoredBudget = null;
    let evaluation = null;

    const budget = createBudgetControl(find("#budget-control"), {
        onChange() {
            renderPicker();
            renderScore();
        }
    });

    /**
     * Open the explanation for a chemistry link, or close it if it is already
     * open.
     */
    function selectLink(key) {
        // Choosing the open link again closes it.
        activeLinkKey = key === activeLinkKey ? null : key;
        render();
    }

    const chemistry = createChemistryPanel(find("#chemistry-panel"), {
        index: familiarity,
        onLinkSelect: selectLink
    });

    // Shared by dragging and by the picker's swap control.
    function swap(from, to) {
        if (!canSwap(squad, from, to)) {
            status.textContent = "Goalkeepers can only play in goal, and "
                + "outfield players cannot.";
            return;
        }

        const moving = squad.get(from.slot_id);
        const other = squad.get(to.slot_id);

        squad = swapPlayers(squad, from, to);

        // The selection stays with the player who was selected.
        if (selectedSlotId === from.slot_id) {
            selectedSlotId = to.slot_id;
        } else if (selectedSlotId === to.slot_id && other) {
            selectedSlotId = from.slot_id;
        }

        render();
        status.textContent = other
            ? `Swapped ${moving.short_name} and ${other.short_name}.`
            : `Moved ${moving.short_name} to ${to.slot_id}.`;
    }

    const pitch = createPitch(find("#squad-pitch"), {
        onLinkSelect: selectLink,
        canDrop: (from, to) => canSwap(squad, from, to),
        onDrop: swap,
        onSlotSelect(slot) {
            // Choosing the selected slot again closes the picker.
            selectedSlotId = slot.slot_id === selectedSlotId
                ? null
                : slot.slot_id;

            search.property("value", "");
            render();

            // On narrow screens the picker sits below the pitch.
            if (
                selectedSlotId
                && window.matchMedia("(max-width: 900px)").matches
            ) {
                picker.node().scrollIntoView({ block: "nearest" });
            }
        }
    });

    /**
     * The formation slot currently selected on the pitch, or undefined if
     * none.
     */
    const getSelectedSlot = () => formation.slots.find(
        slot => slot.slot_id === selectedSlotId
    );

    /**
     * Redraw the player picker for the selected slot: current player, swap
     * options and the list of candidates.
     */
    function renderPicker() {
        const slot = getSelectedSlot();

        controls.property("hidden", !slot);

        if (!slot) {
            title.text("Select a position on the pitch");
            return;
        }

        const roleName = getRoleName(slot.role);
        const player = squad.get(slot.slot_id);

        title.text(`${roleName} (${slot.slot_id})`);

        current.property("hidden", !player);
        current.select("p").text(player
            ? `${player.short_name}: rated ${
                getSlotRating(player, slot.role)
            } here, ${formatCurrency(player.market_value_in_eur)}`
              + (isNaturalPosition(player, slot.role)
                  ? ""
                  : ". Out of position.")
            : "");

        const targets = formation.slots.filter(
            other => canSwap(squad, slot, other)
        );

        current.select(".picker-swap").property("hidden", !targets.length);
        swapTarget.selectAll("option")
            .data(targets, other => other.slot_id)
            .join("option")
            .order()
            .attr("value", other => other.slot_id)
            .text(other =>
                `${other.slot_id}: `
                + (squad.get(other.slot_id)?.short_name ?? "empty")
            );

        // Replacing a player frees up that player's cost.
        const { remaining } = summarizeBudget(
            budget.getBudget(),
            [...squad.values()]
        );
        const available = remaining + (player?.market_value_in_eur ?? 0);

        const candidates = findCandidates(players, {
            role: slot.role,
            squad,
            search: search.property("value"),
            maxCost: affordable.property("checked") ? available : Infinity,
            naturalOnly: natural.property("checked"),
            sortBy: sort.property("value")
        });

        count.text(
            candidates.length === 0
                ? "No players match. Try loosening a filter."
                : `Showing ${Math.min(candidates.length, RESULT_LIMIT)} of `
                  + `${candidates.length.toLocaleString()} players`
        );

        const rows = list.selectAll("li")
            .data(
                candidates.slice(0, RESULT_LIMIT),
                item => item.player.player_id
            )
            .join(enter => {
                const row = enter.append("li");
                const button = row.append("button")
                    .attr("type", "button");

                button.append("span").attr("class", "picker-rating");

                const details = button.append("span")
                    .attr("class", "picker-details");

                details.append("strong");
                details.append("small");
                button.append("span").attr("class", "picker-cost");

                return row;
            })
            .order();

        rows.select(".picker-rating").text(item => item.rating);
        rows.select("strong").text(item => item.player.short_name);
        rows.select("small").text(item =>
            `${item.player.positions.join(", ")} · `
            + (item.player.club_name ?? "Unknown club")
        );
        rows.select(".picker-cost")
            .text(item =>
                formatCurrency(item.player.market_value_in_eur)
            )
            .classed("is-unaffordable", item =>
                item.player.market_value_in_eur > available
            );

        rows.select("button").on("click", (event, item) => {
            squad = assignPlayer(squad, slot, item.player);
            render();

            // The chosen row disappears, so keep keyboard focus nearby.
            current.select(".picker-remove").node().focus();
        });
    }

    /**
     * Refresh evaluation only when a scoring input changes.
     * Selecting a slot or chemistry link does not change team quality.
     */
    function renderScore() {
        const currentBudget = budget.getBudget();

        if (
            squad === lastScoredSquad
            && formation === lastScoredFormation
            && currentBudget === lastScoredBudget
        ) {
            return;
        }

        evaluation = evaluateSquad(
            formation,
            squad,
            currentBudget,
            familiarity
        );

        lastScoredSquad = squad;
        lastScoredFormation = formation;
        lastScoredBudget = currentBudget;

        scorePanel.render(evaluation);

        for (const listener of listeners) {
            listener(getEvaluation());
        }
    }

    /** Return an independent snapshot of the current evaluation. */
    function getEvaluation() {
        return evaluation
            ? { ...evaluation, issues: [...evaluation.issues] }
            : null;
    }

    /**
     * Redraw everything that depends on the squad: pitch, chemistry, budget,
     * picker and team score.
     */
    function render() {
        const result = getChemistry();

        pitch.render(
            formation,
            selectedSlotId,
            squad,
            result.links,
            activeLinkKey
        );
        chemistry.render(result, selectedSlotId, activeLinkKey);
        budget.update([...squad.values()]);
        note.textContent = FORMATION_NOTES[formation.id] ?? "";
        status.textContent =
            `${formation.id}: ${squad.size} of 11 players picked.`;
        clear.property("disabled", squad.size === 0);
        renderPicker();
        renderScore();
    }

    createFormationSelector(find("#formation-selector"), formations, {
        selectedId: formation.id,
        onChange(nextFormation) {
            const matches = matchSlots(
                formation.slots,
                nextFormation.slots
            );

            squad = remapSquad(squad, matches);
            selectedSlotId = [...matches].find(
                ([, oldId]) => oldId === selectedSlotId
            )?.[0] ?? null;
            formation = nextFormation;
            render();
        }
    });

    search.on("input", renderPicker);
    affordable.on("change", renderPicker);
    natural.on("change", renderPicker);
    sort.on("change", renderPicker);

    swapButton.on("click", () => {
        const to = formation.slots.find(
            slot => slot.slot_id === swapTarget.property("value")
        );

        swap(getSelectedSlot(), to);
    });

    current.select(".picker-remove").on("click", () => {
        squad = removePlayer(squad, selectedSlotId);
        render();
        search.node().focus();
    });

    clear.on("click", () => {
        squad = new Map();
        render();
    });

    render();

    return {
        getSquad: () => new Map(squad),
        getFormation: () => formation,
        getChemistry,
        getBudget: () => budget.getBudget(),
        getEvaluation,
        subscribe(listener) {
            if (typeof listener !== "function") {
                throw new TypeError("Listener must be a function.");
            }

            listeners.add(listener);

            return () => listeners.delete(listener);
        }
    };
}
