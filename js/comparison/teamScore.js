/**
 * Shared starting XI scoring and budget efficiency.
 *
 * Evaluates squads using position-adjusted ability, neighboring chemistry
 * and listed market values. Used by the builder, optimizer and comparison.
 */

import { scoreSquad } from "../squad/chemistry.js";
import {
    SQUAD_SIZE,
    summarizeBudget
} from "../squad/budget.js";

export const ABILITY_WEIGHT = 0.98;
export const CHEMISTRY_WEIGHT = 0.02;
export const EFFICIENCY_COST_UNIT = 100_000_000;

/** Check whether a value is a valid rating on the 0-100 scale. */
function isValidRating(value) {
    return Number.isFinite(value)
        && value >= 0
        && value <= 100;
}

/** Retrieve the base rating for an assigned role, ignoring modifiers. */
export function getPositionRating(player, role) {
    const rating = player?.position_ratings?.[role]?.base;

    return isValidRating(rating) ? rating : null;
}

/** Check whether a player is eligible for the assigned role. */
export function isEligibleForRole(player, role) {
    return typeof player?.is_goalkeeper === "boolean"
        && player.is_goalkeeper === (role === "GK");
}

/**
 * FC26 positions a coach would realistically use in each formation role.
 * EA still rates a right back around 79 at striker, so ratings alone cannot
 * be trusted outside a player's real position.
 */
export const ROLE_POSITIONS = {
    GK: ["GK"],
    CB: ["CB"],
    LB: ["LB"],
    RB: ["RB"],
    LWB: ["LB", "LM"],
    RWB: ["RB", "RM"],
    CDM: ["CDM", "CM"],
    CM: ["CM", "CDM", "CAM"],
    CAM: ["CAM", "CM"],
    LM: ["LM", "LW"],
    RM: ["RM", "RW"],
    LW: ["LW", "LM"],
    RW: ["RW", "RM"],
    ST: ["ST"]
};

/**
 * Whether a player's listed positions fit the role. Records without
 * position data are not restricted.
 */
export function isSuitableForRole(player, role) {
    if (!Array.isArray(player?.positions) || player.positions.length === 0) {
        return true;
    }

    const fits = ROLE_POSITIONS[role] ?? [role];

    return player.positions.some(position => fits.includes(position));
}

/**
 * Average the position ratings of occupied slots.
 * Empty slots are excluded rather than treated as zero-rated players.
 */
export function calculateTeamAbility(formation, squad) {
    const ratings = [];

    for (const slot of formation.slots) {
        if (!squad.has(slot.slot_id)) {
            continue;
        }

        const player = squad.get(slot.slot_id);
        const rating = getPositionRating(player, slot.role);

        if (!isEligibleForRole(player, slot.role) || rating === null) {
            return null;
        }

        ratings.push(rating);
    }

    return ratings.length
        ? ratings.reduce((total, rating) => total + rating, 0)
            / ratings.length
        : null;
}

/** Combine ability and chemistry using the shared scoring weights. */
export function calculateTeamQuality(ability, chemistry) {
    if (!isValidRating(ability) || !isValidRating(chemistry)) {
        return null;
    }

    return ABILITY_WEIGHT * ability
        + CHEMISTRY_WEIGHT * chemistry;
}

/** Calculate quality points obtained per 100 million euros spent. */
export function calculateBudgetEfficiency(quality, spent) {
    if (
        !isValidRating(quality)
        || !Number.isFinite(spent)
        || spent <= 0
    ) {
        return null;
    }

    return quality / (spent / EFFICIENCY_COST_UNIT);
}

/** Calculate actual budget utilization without capping it at 100%. */
export function calculateBudgetUtilization(spent, budget) {
    if (
        !Number.isFinite(spent)
        || spent < 0
        || !Number.isFinite(budget)
        || budget <= 0
    ) {
        return null;
    }

    return 100 * spent / budget;
}

/**
 * Validate the formation structure before evaluating its assignments.
 * Each starting XI must contain eleven unique slots and one goalkeeper.
 */
function validateFormation(formation) {
    if (
        !Array.isArray(formation?.slots)
        || formation.slots.length !== SQUAD_SIZE
        || !Array.isArray(formation.links)
        || formation.links.length === 0
    ) {
        throw new Error("Invalid starting XI formation.");
    }

    const slotIds = new Set();

    for (const slot of formation.slots) {
        if (
            typeof slot.slot_id !== "string"
            || !slot.slot_id
            || typeof slot.role !== "string"
            || !slot.role
            || slotIds.has(slot.slot_id)
        ) {
            throw new Error("Invalid or duplicate formation slot.");
        }

        slotIds.add(slot.slot_id);
    }

    const goalkeeperCount = formation.slots.filter(
        slot => slot.role === "GK"
    ).length;

    if (goalkeeperCount !== 1) {
        throw new Error("A formation must contain one goalkeeper.");
    }

    const seenLinks = new Set();

    for (const link of formation.links) {
        if (!Array.isArray(link) || link.length !== 2) {
            throw new Error("Invalid formation chemistry link.");
        }

        const [from, to] = link;

        if (
            !slotIds.has(from)
            || !slotIds.has(to)
            || from === to
        ) {
            throw new Error("Invalid formation chemistry link.");
        }

        const key = JSON.stringify([from, to].sort());

        if (seenLinks.has(key)) {
            throw new Error("Duplicate formation chemistry link.");
        }

        seenLinks.add(key);
    }
}

/** Identify invalid assignments without modifying the squad. */
function validateAssignments(formation, squad) {
    const slots = new Map(
        formation.slots.map(slot => [slot.slot_id, slot])
    );

    const playerIds = new Set();
    const issues = [];

    for (const [slotId, player] of squad) {
        const slot = slots.get(slotId);

        if (!slot) {
            issues.push(`Unknown formation slot: ${slotId}.`);
            continue;
        }

        if (!Number.isSafeInteger(player?.player_id)) {
            issues.push(`Invalid player in ${slotId}.`);
            continue;
        }

        if (playerIds.has(player.player_id)) {
            issues.push(`Duplicate player: ${player.player_id}.`);
        }

        playerIds.add(player.player_id);

        if (!isEligibleForRole(player, slot.role)) {
            issues.push(`Ineligible player in ${slotId}.`);
        }

        if (getPositionRating(player, slot.role) === null) {
            issues.push(`Missing or invalid rating in ${slotId}.`);
        }

        if (
            !Number.isFinite(player.market_value_in_eur)
            || player.market_value_in_eur <= 0
        ) {
            issues.push(`Invalid market value in ${slotId}.`);
        }
    }

    return issues;
}

/**
 * Evaluate a squad using one consistent set of scoring rules.
 *
 * Partial squads expose ability and available chemistry, but only a
 * complete, structurally valid XI receives quality and efficiency scores.
 * Over-budget squads retain their scores for exploratory feedback.
 */
export function evaluateSquad(
    formation,
    squad,
    budget,
    familiarityIndex
) {
    validateFormation(formation);

    if (!(squad instanceof Map)) {
        throw new TypeError("Squad must be a Map of slot IDs to players.");
    }

    if (!Number.isFinite(budget) || budget <= 0) {
        throw new Error("Budget must be a positive finite number.");
    }

    if (
        typeof familiarityIndex?.getSharedStarts !== "function"
        || !Number.isFinite(familiarityIndex.fullStarts)
        || familiarityIndex.fullStarts <= 0
    ) {
        throw new Error("Invalid chemistry familiarity index.");
    }

    const issues = validateAssignments(formation, squad);
    const isStructurallyValid = issues.length === 0;

    const filledSlots = formation.slots.filter(
        slot => squad.has(slot.slot_id)
    ).length;

    const openSlots = SQUAD_SIZE - filledSlots;
    const isComplete = filledSlots === SQUAD_SIZE;

    // Invalid assignments must not contribute misleading scores or costs.
    const ability = isStructurallyValid
        ? calculateTeamAbility(formation, squad)
        : null;

    const chemistryResult = isStructurallyValid
        ? scoreSquad(formation, squad, familiarityIndex)
        : null;

    const chemistry = chemistryResult?.teamScore ?? null;

    const budgetSummary = isStructurallyValid
        ? summarizeBudget(budget, [...squad.values()])
        : null;

    const spent = budgetSummary?.spent ?? null;
    const remaining = budgetSummary?.remaining ?? null;
    const isOverBudget = budgetSummary?.isOverBudget ?? null;

    // A partial XI cannot be fairly compared with a completed XI.
    const quality = isComplete && isStructurallyValid
        ? calculateTeamQuality(ability, chemistry)
        : null;

    const efficiency = calculateBudgetEfficiency(quality, spent);
    const utilization = calculateBudgetUtilization(spent, budget);

    const isFeasible = isComplete
        && isStructurallyValid
        && isOverBudget === false
        && quality !== null;

    return {
        formationId: formation.id,
        filledSlots,
        openSlots,
        isComplete,
        isStructurallyValid,
        isOverBudget,
        isFeasible,
        issues,
        ability,
        chemistry,
        quality,
        efficiency,
        budget,
        spent,
        remaining,
        utilization,
        filledLinks: chemistryResult?.links.length ?? 0,
        possibleLinks: formation.links.length,
        unknownHistoryLinks: chemistryResult?.links.filter(
            link => link.sharedStarts === null
        ).length ?? 0
    };
}
