/**
 * Computer-recommended starting XI.
 *
 * Adapts the beam and local search methods from scripts/research/optimizers.mjs
 * for production use with shared scoring and feasibility validation.
 */

import { scoreLink } from "../squad/chemistry.js";
import {
    ABILITY_WEIGHT,
    CHEMISTRY_WEIGHT,
    getPositionRating,
    isEligibleForRole,
    isSuitableForRole,
    evaluateSquad
} from "./teamScore.js";

export const DEFAULT_BEAM_WIDTH = 300;
export const DEFAULT_FRONTIER_LIMIT = 8;

const EPSILON = 1e-9;

/**
 * Listed market value in euros: the price each player costs against the
 * budget.
 */
const cost = player => player.market_value_in_eur;

/**
 * Check whether a player has the data required for optimization and
 * realistically fits the role (a right back is not a striker).
 */
export function isValidCandidate(player, role) {
    return Number.isSafeInteger(player?.player_id)
        && Number.isFinite(player.market_value_in_eur)
        && player.market_value_in_eur > 0
        && isEligibleForRole(player, role)
        && isSuitableForRole(player, role)
        && getPositionRating(player, role) !== null;
}

/** Sort by price, then rating and ID for repeatable results. */
function compareCandidates(first, second, role) {
    return cost(first) - cost(second)
        || getPositionRating(second, role)
            - getPositionRating(first, role)
        || first.player_id - second.player_id;
}

/**
 * Retain promising players across different price and rating levels.
 * Adapted from the research candidate frontier.
 */
export function selectFrontier(
    players,
    role,
    limit = DEFAULT_FRONTIER_LIMIT
) {
    if (!Number.isInteger(limit) || limit < 1) {
        throw new Error("Frontier limit must be a positive integer.");
    }

    const sorted = players
        .filter(player => isValidCandidate(player, role))
        .sort((a, b) => compareCandidates(a, b, role));

    const best = [];
    const kept = [];
    const seen = new Set();

    for (const player of sorted) {
        if (seen.has(player.player_id)) {
            continue;
        }

        seen.add(player.player_id);

        const rating = getPositionRating(player, role);

        if (best.length < limit || rating > best[0]) {
            kept.push(player);
            best.push(rating);
            best.sort((a, b) => a - b);

            if (best.length > limit) {
                best.shift();
            }
        }
    }

    return kept;
}

/** Calculate total listed market value. */
function calculateSpending(team) {
    return team.reduce((total, player) => total + cost(player), 0);
}

/** Convert a slot-ordered team into the shared squad representation. */
function toSquad(formation, team) {
    return new Map(
        formation.slots.map((slot, i) => [slot.slot_id, team[i]])
    );
}

/** Prepare candidate pools, formation links and cached chemistry. */
function createProblem(
    players,
    formation,
    budget,
    familiarityIndex,
    frontierLimit
) {
    const slots = formation.slots;

    const positions = new Map(
        slots.map((slot, i) => [slot.slot_id, i])
    );

    const links = formation.links.map(([from, to]) => [
        positions.get(from),
        positions.get(to)
    ]);

    const neighbours = slots.map((_, i) =>
        links.filter(link => link.includes(i))
            .map(([a, b]) => a === i ? b : a)
    );

    const eligibleByRole = new Map();
    const frontierByRole = new Map();

    // Repeated formation roles share the same candidate pools.
    for (const { role } of slots) {
        if (eligibleByRole.has(role)) {
            continue;
        }

        const eligible = players
            .filter(player => isValidCandidate(player, role))
            .sort((a, b) => compareCandidates(a, b, role));

        eligibleByRole.set(role, eligible);

        frontierByRole.set(
            role,
            selectFrontier(eligible, role, frontierLimit)
        );
    }

    const eligible = slots.map(slot =>
        eligibleByRole.get(slot.role)
    );

    const general = slots.map(slot =>
        frontierByRole.get(slot.role)
    );

    const clubs = new Map();

    for (const player of players) {
        const club = player.club_team_id;

        if (club === null || club === undefined) {
            continue;
        }

        if (!clubs.has(club)) {
            clubs.set(club, []);
        }

        clubs.get(club).push(player);
    }

    const chemistryCache = new Map();

    /**
     * Chemistry score of a pair. Cached under an order-independent key
     * because the search scores the same pairs many times.
     */
    function link(first, second) {
        const low = Math.min(first.player_id, second.player_id);
        const high = Math.max(first.player_id, second.player_id);
        const key = `${low}:${high}`;

        if (!chemistryCache.has(key)) {
            chemistryCache.set(
                key,
                scoreLink(first, second, familiarityIndex).score
            );
        }

        return chemistryCache.get(key);
    }

    /** Score a complete team with the shared scoring weights. */
    function score(team) {
        const ability = team.reduce(
            (total, player, i) =>
                total + getPositionRating(player, slots[i].role),
            0
        ) / slots.length;

        const chemistry = links.reduce(
            (total, [a, b]) => total + link(team[a], team[b]),
            0
        ) / links.length;

        return ABILITY_WEIGHT * ability
            + CHEMISTRY_WEIGHT * chemistry;
    }

    return {
        slots,
        links,
        neighbours,
        eligible,
        general,
        clubs,
        budget,
        link,
        score
    };
}

/** Include promising players and eligible clubmates of neighbors. */
function getCandidates(problem, team, slotIndex) {
    const role = problem.slots[slotIndex].role;

    const pool = new Map(
        problem.general[slotIndex].map(player => [
            player.player_id,
            player
        ])
    );

    for (const neighbour of problem.neighbours[slotIndex]) {
        const club = team[neighbour]?.club_team_id;

        for (const player of problem.clubs.get(club) ?? []) {
            if (isValidCandidate(player, role)) {
                pool.set(player.player_id, player);
            }
        }
    }

    return [...pool.values()];
}

/**
 * Establish a lower bound using distinct inexpensive players.
 * Ignoring detailed position restrictions makes this a lower bound,
 * not necessarily the cost of an assignable squad.
 */
function getMinimumCostBound(problem) {
    const goalkeepers = new Map();
    const outfield = new Map();

    for (let i = 0; i < problem.slots.length; i += 1) {
        const pool = problem.slots[i].role === "GK"
            ? goalkeepers
            : outfield;

        for (const player of problem.eligible[i]) {
            pool.set(player.player_id, player);
        }
    }

    const goalkeeperCosts = [...goalkeepers.values()]
        .map(cost)
        .sort((a, b) => a - b);

    const outfieldCosts = [...outfield.values()]
        .map(cost)
        .sort((a, b) => a - b);

    const outfieldCount = problem.slots.length - 1;

    if (
        goalkeeperCosts.length === 0
        || outfieldCosts.length < outfieldCount
    ) {
        return null;
    }

    return goalkeeperCosts[0]
        + outfieldCosts.slice(0, outfieldCount)
            .reduce((total, value) => total + value, 0);
}

/**
 * Construct an inexpensive starting XI using the full eligible pools.
 * Fill positions with fewer candidates first.
 */
function createAffordableStart(problem) {
    const order = problem.slots.map((_, i) => i)
        .sort((a, b) =>
            problem.eligible[a].length - problem.eligible[b].length
            || a - b
        );

    const team = new Array(problem.slots.length);
    const used = new Set();

    let spent = 0;

    for (const i of order) {
        const player = problem.eligible[i].find(
            candidate => !used.has(candidate.player_id)
        );

        if (!player) {
            return null;
        }

        spent += cost(player);

        if (spent > problem.budget) {
            return null;
        }

        team[i] = player;
        used.add(player.player_id);
    }

    return team;
}

/**
 * Build the squad one position at a time while retaining multiple
 * promising partial solutions.
 */
function beamSearch(problem, width) {
    const { slots, links, budget, eligible } = problem;

    const cheapest = eligible.map(pool =>
        pool.length ? cost(pool[0]) : Infinity
    );

    let beam = [{
        team: [],
        used: new Set(),
        money: budget,
        points: 0,
        rank: 0
    }];

    for (let i = 0; i < slots.length; i += 1) {
        const reserve = cheapest.slice(i + 1)
            .reduce((total, value) => total + value, 0);

        const joined = links.filter(
            ([a, b]) => Math.max(a, b) === i
        );

        const grown = [];

        for (const partial of beam) {
            const candidates = getCandidates(
                problem,
                partial.team,
                i
            );

            for (const player of candidates) {
                const money = partial.money - cost(player);

                if (
                    money < reserve
                    || partial.used.has(player.player_id)
                ) {
                    continue;
                }

                let points = partial.points
                    + ABILITY_WEIGHT
                    * getPositionRating(player, slots[i].role)
                    / slots.length;

                // Add chemistry only when both endpoints are assigned.
                for (const [a, b] of joined) {
                    points += CHEMISTRY_WEIGHT
                        * problem.link(
                            partial.team[Math.min(a, b)],
                            player
                        )
                        / links.length;
                }

                const remaining = slots.length - i - 1;

                // Rank partial squads by points so far plus a bonus for money
                // kept for the empty slots, so a cheap early pick is not
                // dropped just because it scores a little lower. The bonus
                // grows with the share of slots still to fill, and is at its
                // full size once the money left covers an even share of the
                // budget for each of them. 12 is a tuning constant. It only
                // orders the beam; it is never part of a squad's score.
                const rank = points + (remaining > 0
                    ? 12 * remaining / slots.length
                        * Math.min(
                            1,
                            money / budget * slots.length / remaining
                        )
                    : 0);

                grown.push({
                    team: [...partial.team, player],
                    used: new Set([
                        ...partial.used,
                        player.player_id
                    ]),
                    money,
                    points,
                    rank
                });
            }
        }

        if (!grown.length) {
            return null;
        }

        beam = grown
            .sort((a, b) => b.rank - a.rank || b.money - a.money)
            .slice(0, width);
    }

    return beam[0]?.team ?? null;
}

/** Find the best affordable single-player improvement. */
function findSingleImprovement(problem, team, currentScore) {
    const used = new Set(team.map(player => player.player_id));
    const money = problem.budget - calculateSpending(team);

    let bestScore = currentScore;
    let move = null;

    for (let i = 0; i < team.length; i += 1) {
        const current = team[i];

        for (const player of getCandidates(problem, team, i)) {
            if (
                used.has(player.player_id)
                || cost(player) - cost(current) > money
            ) {
                continue;
            }

            team[i] = player;
            const value = problem.score(team);
            team[i] = current;

            if (value > bestScore + EPSILON) {
                bestScore = value;
                move = [[i, player]];
            }
        }
    }

    return move;
}

/** Find an affordable improvement involving two positions. */
function findPairImprovement(problem, team, currentScore) {
    const money = problem.budget - calculateSpending(team);

    const shortlists = team.map((_, i) =>
        selectFrontier(
            getCandidates(problem, team, i),
            problem.slots[i].role,
            2
        )
    );

    for (let i = 0; i < team.length; i += 1) {
        for (let j = i + 1; j < team.length; j += 1) {
            const first = team[i];
            const second = team[j];

            const occupied = new Set(
                team.filter((_, k) => k !== i && k !== j)
                    .map(player => player.player_id)
            );

            let bestScore = currentScore;
            let move = null;

            for (const a of shortlists[i]) {
                for (const b of shortlists[j]) {
                    if (
                        a.player_id === b.player_id
                        || occupied.has(a.player_id)
                        || occupied.has(b.player_id)
                        || cost(a) + cost(b)
                            - cost(first) - cost(second) > money
                    ) {
                        continue;
                    }

                    team[i] = a;
                    team[j] = b;

                    const value = problem.score(team);

                    team[i] = first;
                    team[j] = second;

                    if (value > bestScore + EPSILON) {
                        bestScore = value;
                        move = [[i, a], [j, b]];
                    }
                }
            }

            if (move) {
                return move;
            }
        }
    }

    return null;
}

/** Refine a complete team through strictly improving replacements. */
function localSearch(problem, start, maxIterations) {
    const team = [...start];

    for (let i = 0; i < maxIterations; i += 1) {
        const score = problem.score(team);

        const move = findSingleImprovement(problem, team, score)
            ?? findPairImprovement(problem, team, score);

        if (!move) {
            break;
        }

        for (const [slotIndex, player] of move) {
            team[slotIndex] = player;
        }
    }

    return team;
}

/** Create a consistent unsuccessful recommendation result. */
function failure(reason, message, minimumCostBound = null) {
    return {
        status: "unavailable",
        reason,
        message,
        minimumCostBound,
        squad: null,
        evaluation: null
    };
}

/**
 * Recommend a feasible starting XI for the selected formation and budget.
 *
 * The result is approximate, not a guaranteed global optimum.
 * Every successful recommendation passes the shared squad evaluator.
 */
export function recommendXI(
    players,
    formation,
    budget,
    familiarityIndex,
    options = {}
) {
    const {
        beamWidth = DEFAULT_BEAM_WIDTH,
        frontierLimit = DEFAULT_FRONTIER_LIMIT,
        maxLocalIterations = 100
    } = options;

    if (!Array.isArray(players)) {
        throw new TypeError("Players must be an array.");
    }

    if (
        !Number.isInteger(beamWidth) || beamWidth < 1
        || !Number.isInteger(frontierLimit) || frontierLimit < 1
        || !Number.isInteger(maxLocalIterations)
        || maxLocalIterations < 0
    ) {
        throw new Error("Invalid optimization options.");
    }

    // Reuse shared validation for formation, budget and familiarity.
    evaluateSquad(
        formation,
        new Map(),
        budget,
        familiarityIndex
    );

    // Canonical IDs prevent duplicate records from entering the search.
    const unique = new Map();

    for (const player of players) {
        if (!Number.isSafeInteger(player?.player_id)) {
            continue;
        }

        if (unique.has(player.player_id)) {
            throw new Error(
                `Duplicate player ID: ${player.player_id}.`
            );
        }

        unique.set(player.player_id, player);
    }

    const population = [...unique.values()]
        .sort((a, b) => a.player_id - b.player_id);

    const problem = createProblem(
        population,
        formation,
        budget,
        familiarityIndex,
        frontierLimit
    );

    const minimumCostBound = getMinimumCostBound(problem);

    if (
        problem.eligible.some(pool => pool.length === 0)
        || minimumCostBound === null
    ) {
        return failure(
            "insufficient-players",
            "There are not enough eligible players for this formation."
        );
    }

    if (budget < minimumCostBound) {
        return failure(
            "insufficient-budget",
            "The budget is too small to afford eleven eligible players.",
            minimumCostBound
        );
    }

    const affordable = createAffordableStart(problem);
    const beam = beamSearch(problem, beamWidth);

    // Keep the stronger feasible starting solution.
    const starts = [affordable, beam].filter(team => {
        if (!team) {
            return false;
        }

        return evaluateSquad(
            formation,
            toSquad(formation, team),
            budget,
            familiarityIndex
        ).isFeasible;
    });

    if (!starts.length) {
        return failure(
            "search-failed",
            "No feasible starting XI was found. Try increasing the budget.",
            minimumCostBound
        );
    }

    const start = starts.reduce((best, team) =>
        problem.score(team) > problem.score(best) ? team : best
    );

    const improved = localSearch(
        problem,
        start,
        maxLocalIterations
    );

    const squad = toSquad(formation, improved);

    const evaluation = evaluateSquad(
        formation,
        squad,
        budget,
        familiarityIndex
    );

    // Never expose an invalid recommendation to the interface.
    if (!evaluation.isFeasible) {
        return failure(
            "invalid-result",
            "The recommended squad could not be validated.",
            minimumCostBound
        );
    }

    return {
        status: "success",
        reason: null,
        message: "Recommended starting XI generated.",
        minimumCostBound,
        squad,
        evaluation
    };
}
