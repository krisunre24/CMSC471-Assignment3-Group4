/**
 * Candidate methods for recommending a starting XI under a budget.
 *
 * Research code: it reuses the website's chemistry scoring so results match
 * what the squad builder would show.
 *
 * Team score = 98% average slot rating + 2% average link chemistry, the same
 * weights as the website. Chemistry only separates squads of near-equal
 * ability.
 *
 * Players only fill roles that fit their listed positions (a right back is
 * never a striker), using the same rule as the website optimizer.
 */

import { scoreLink } from "../../js/squad/chemistry.js";
import { isSuitableForRole } from "../../js/comparison/teamScore.js";

export const ABILITY_WEIGHT = 0.98;
export const CHEMISTRY_WEIGHT = 0.02;

/** Position-adjusted rating of a player in the given role. */
const rating = (player, role) => player.position_ratings[role].base;
/** Listed market value in euros. */
const cost = player => player.market_value_in_eur;
/**
 * Whether a player can fill a role: goalkeepers only in goal, and outfield
 * players only where their listed positions fit.
 */
const fits = (player, role) =>
    player.is_goalkeeper === (role === "GK") && isSuitableForRole(player, role);

/**
 * Keep players that fewer than `limit` others beat on both rating and cost.
 */
export function frontier(players, role, limit) {
    const sorted = [...players].sort((a, b) =>
        cost(a) - cost(b) || rating(b, role) - rating(a, role));
    const best = [];
    const kept = [];

    for (const player of sorted) {
        const value = rating(player, role);

        if (best.length < limit || value > best[0]) {
            kept.push(player);
            best.push(value);
            best.sort((a, b) => a - b);

            if (best.length > limit) {
                best.shift();
            }
        }
    }

    return kept;
}

/** Precompute everything the search methods share. */
export function createProblem(players, formation, budget, index, options = {}) {
    const { chemistryWeight = CHEMISTRY_WEIGHT, limit = 8 } = options;
    const slots = formation.slots;
    const position = new Map(slots.map((slot, i) => [slot.slot_id, i]));
    const links = formation.links.map(([a, b]) =>
        [position.get(a), position.get(b)]);
    const neighbours = slots.map((_, i) => links
        .filter(link => link.includes(i))
        .map(([a, b]) => (a === i ? b : a)));

    const byRole = new Map();
    const general = slots.map(slot => {
        if (!byRole.has(slot.role)) {
            const eligible = players.filter(player =>
                fits(player, slot.role));

            byRole.set(slot.role, frontier(eligible, slot.role, limit));
        }

        return byRole.get(slot.role);
    });

    const clubs = new Map();

    for (const player of players) {
        if (player.club_team_id !== null) {
            if (!clubs.has(player.club_team_id)) {
                clubs.set(player.club_team_id, []);
            }

            clubs.get(player.club_team_id).push(player);
        }
    }

    const cache = new Map();
    /**
     * Chemistry score of a pair, cached under an order-independent numeric
     * key.
     */
    const link = (first, second) => {
        const key = first.player_id < second.player_id
            ? first.player_id * 1e7 + second.player_id
            : second.player_id * 1e7 + first.player_id;
        let value = cache.get(key);

        if (value === undefined) {
            value = scoreLink(first, second, index).score;
            cache.set(key, value);
        }

        return value;
    };

    /**
     * Team score: weighted average slot rating plus weighted average link
     * chemistry.
     */
    const score = team => {
        let ability = 0;
        let chemistry = 0;

        for (let i = 0; i < team.length; i += 1) {
            ability += rating(team[i], slots[i].role);
        }

        for (const [a, b] of links) {
            chemistry += link(team[a], team[b]);
        }

        return (1 - chemistryWeight) * ability / team.length
            + chemistryWeight * chemistry / links.length;
    };

    return {
        slots, links, neighbours, general, clubs, budget, link, score,
        chemistryWeight
    };
}

/** Total listed value of a team. */
const spend = team => team.reduce((total, player) => total + cost(player), 0);

/**
 * Whether a team is a valid answer: one fitting player per slot, no
 * duplicates, and within budget.
 */
export function isFeasible(problem, team) {
    return team.length === problem.slots.length
        && spend(team) <= problem.budget
        && new Set(team.map(player => player.player_id)).size === team.length
        && team.every((player, i) => fits(player, problem.slots[i].role));
}

/**
 * Candidates for one slot: the value frontier, plus clubmates of the
 * neighbouring players so chemistry can be found.
 */
function candidates(problem, team, i) {
    const pool = new Set(problem.general[i]);
    const { role } = problem.slots[i];

    for (const j of problem.neighbours[i]) {
        for (const player of problem.clubs.get(team[j]?.club_team_id) ?? []) {
            if (fits(player, role)) {
                pool.add(player);
            }
        }
    }

    return [...pool];
}

/**
 * Fill slots in order with the best rating that still leaves enough money
 * to fill the remaining slots cheaply.
 */
export function greedy(problem) {
    const { slots, general, budget } = problem;
    const cheapest = general.map(pool => Math.min(...pool.map(cost)));
    const team = [];
    let money = budget;

    for (let i = 0; i < slots.length; i += 1) {
        const reserve = cheapest.slice(i + 1).reduce((a, b) => a + b, 0);
        // Leave room for a fair share of the budget for later slots.
        const cap = Math.min(money - reserve, 2 * money / (slots.length - i));
        const options = general[i].filter(player => !team.includes(player));
        const affordable = options.filter(player => cost(player) <= cap);
        const pick = (affordable.length ? affordable : options)
            .reduce((best, player) => {
                if (!affordable.length) {
                    return cost(player) < cost(best) ? player : best;
                }

                return rating(player, slots[i].role)
                    > rating(best, slots[i].role) ? player : best;
            });

        team.push(pick);
        money -= cost(pick);
    }

    return team;
}

/**
 * Repeatedly apply the best single replacement. When none helps, try
 * changing two slots at once, so money can move between positions.
 */
export function localSearch(problem, start, { pairs = true } = {}) {
    const team = [...start];
    let best = problem.score(team);
    let money = problem.budget - spend(team);

    /**
     * Find the best single replacement that improves the score within the
     * remaining money, or null if none does.
     */
    const singles = () => {
        let move = null;

        for (let i = 0; i < team.length; i += 1) {
            const current = team[i];

            for (const player of candidates(problem, team, i)) {
                if (cost(player) - cost(current) > money
                    || team.includes(player)) {
                    continue;
                }

                team[i] = player;
                const value = problem.score(team);
                team[i] = current;

                if (value > best + 1e-9) {
                    best = value;
                    move = [[i, player]];
                }
            }
        }

        return move;
    };

    /**
     * Find an improving swap of two slots at once, using only the most
     * promising candidates for each, or null if none exists.
     */
    const doubles = () => {
        const short = team.map((current, i) => {
            const role = problem.slots[i].role;
            const pool = candidates(problem, team, i);

            // Upgrades and savings most likely to combine well.
            return frontier(pool, role, 2);
        });

        for (let i = 0; i < team.length; i += 1) {
            for (let j = i + 1; j < team.length; j += 1) {
                const [first, second] = [team[i], team[j]];
                let move = null;

                for (const a of short[i]) {
                    for (const b of short[j]) {
                        if (a === b
                            || cost(a) + cost(b) - cost(first) - cost(second)
                                > money
                            || (team.includes(a) && a !== first && a !== second)
                            || (team.includes(b) && b !== first
                                && b !== second)) {
                            continue;
                        }

                        team[i] = a;
                        team[j] = b;
                        const value = problem.score(team);

                        if (value > best + 1e-9) {
                            best = value;
                            move = [[i, a], [j, b]];
                        }

                        team[i] = first;
                        team[j] = second;
                    }
                }

                if (move) {
                    return move;
                }
            }
        }

        return null;
    };

    for (;;) {
        const move = singles() ?? (pairs ? doubles() : null);

        if (!move) {
            return team;
        }

        for (const [i, player] of move) {
            team[i] = player;
        }

        money = problem.budget - spend(team);
    }
}

/** An affordable starting squad built mainly from one club. */
function clubStart(problem, squad, fallback) {
    const team = [...fallback];
    const used = new Set(team.map(player => player.player_id));

    for (let i = 0; i < team.length; i += 1) {
        const { role } = problem.slots[i];
        const money = problem.budget - spend(team) + cost(team[i]);
        const options = squad.filter(player =>
            fits(player, role)
            && !used.has(player.player_id)
            && cost(player) <= money);

        if (options.length) {
            const pick = options.reduce((a, b) =>
                rating(b, role) > rating(a, role) ? b : a);

            used.delete(team[i].player_id);
            used.add(pick.player_id);
            team[i] = pick;
        }
    }

    return team;
}

/**
 * Local search from the greedy squad and from the most promising
 * single-club squads; keep the best.
 */
export function clubSeededSearch(problem, { seeds = 8 } = {}) {
    const base = greedy(problem);
    // Cheap fallback so club squads can spend the budget on clubmates.
    const cheap = [];

    problem.general.forEach(pool => {
        cheap.push([...pool]
            .sort((a, b) => cost(a) - cost(b))
            .find(player => !cheap.includes(player)));
    });

    const starts = [...problem.clubs.values()]
        .filter(squad => squad.length >= 11)
        .map(squad => clubStart(problem, squad, cheap))
        .filter(team => isFeasible(problem, team))
        .sort((a, b) => problem.score(b) - problem.score(a))
        .slice(0, seeds);

    return [base, ...starts]
        .map(start => localSearch(problem, start))
        .reduce((best, team) =>
            problem.score(team) > problem.score(best) ? team : best);
}

/** Small seeded generator so results are repeatable. */
function random(seed) {
    return () => {
        seed = (seed * 16807) % 2147483647;

        return (seed - 1) / 2147483646;
    };
}

/**
 * Simulated annealing from the greedy squad. Random single-slot replacements
 * are accepted if they help, or with a probability that shrinks as the
 * temperature cools.
 */
export function annealing(problem, { steps = 300000, seed = 42 } = {}) {
    const next = random(seed);
    const team = greedy(problem);
    let value = problem.score(team);
    let money = problem.budget - spend(team);
    let best = [...team];
    let bestValue = value;

    for (let step = 0; step < steps; step += 1) {
        const temperature = 1.5 * (0.02 / 1.5) ** (step / steps);
        const i = Math.floor(next() * team.length);
        const neighbour = team[problem.neighbours[i][
            Math.floor(next() * problem.neighbours[i].length)]];
        const clubmates = problem.clubs.get(neighbour?.club_team_id);
        const pool = clubmates && next() < 0.4
            ? clubmates
            : problem.general[i];
        const player = pool[Math.floor(next() * pool.length)];
        const current = team[i];

        if (!fits(player, problem.slots[i].role)
            || cost(player) - cost(current) > money
            || team.includes(player)) {
            continue;
        }

        team[i] = player;
        const trial = problem.score(team);

        if (trial >= value
            || next() < Math.exp((trial - value) / temperature)) {
            value = trial;
            money -= cost(player) - cost(current);

            if (value > bestValue) {
                bestValue = value;
                best = [...team];
            }
        } else {
            team[i] = current;
        }
    }

    return best;
}

/** The recommended method: beam search, then refine its answer. */
export function beamThenLocalSearch(problem, options) {
    return localSearch(problem, beamSearch(problem, options));
}

/** Build the XI slot by slot, keeping the most promising partial squads. */
export function beamSearch(problem, { width = 300 } = {}) {
    const { slots, general, budget, links, chemistryWeight } = problem;
    const cheapest = general.map(pool => Math.min(...pool.map(cost)));
    let beam = [{ team: [], money: budget, points: 0, rank: 0 }];

    for (let i = 0; i < slots.length; i += 1) {
        const reserve = cheapest.slice(i + 1).reduce((a, b) => a + b, 0);
        const joined = links.filter(([a, b]) => Math.max(a, b) === i);
        const grown = [];

        for (const partial of beam) {
            for (const player of candidates(problem, partial.team, i)) {
                const money = partial.money - cost(player);

                if (money < reserve || partial.team.includes(player)) {
                    continue;
                }

                let points = partial.points + (1 - chemistryWeight)
                    * rating(player, slots[i].role) / slots.length;

                for (const [a, b] of joined) {
                    points += chemistryWeight / links.length
                        * problem.link(partial.team[Math.min(a, b)], player);
                }

                // Rank partial squads by points so far plus a bonus for money
                // kept for the empty slots, so a cheap early pick is not
                // dropped just because it scores a little lower. The bonus
                // grows with the share of slots still to fill, and is at its
                // full size once the money left covers an even share of the
                // budget for each of them. 12 is a tuning constant. It only
                // orders the beam; it is never part of a squad's score.
                const rank = points + (i < slots.length - 1
                    ? 12 * (slots.length - i - 1) / slots.length
                        * Math.min(1, money / budget
                            * slots.length / (slots.length - i - 1))
                    : 0);

                grown.push({
                    team: [...partial.team, player], money, points, rank
                });
            }
        }

        beam = grown.sort((a, b) => b.rank - a.rank).slice(0, width);
    }

    return beam[0]?.team ?? greedy(problem);
}
