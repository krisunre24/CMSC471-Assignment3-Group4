/**
 * Chemistry between neighboring players.
 *
 * A simplified familiarity heuristic built from shared starts, club, league
 * and nationality. It does not measure real interpersonal compatibility.
 */

// Points each factor contributes to a link scored out of 100.
export const CHEMISTRY_WEIGHTS = {
    familiarity: 50,
    club: 25,
    league: 15,
    nationality: 10
};

/** Order-independent key for a pair of player IDs. */
const pairKey = (first, second) =>
    first < second ? `${first}-${second}` : `${second}-${first}`;

/**
 * Index the sparse chemistry dataset for fast lookups. An empty dataset is
 * accepted, in which case every pair's history is unknown.
 */
export function createFamiliarityIndex(data) {
    const covered = new Set(data?.players_with_starts ?? []);
    const shared = new Map(
        (data?.pairs ?? []).map(
            ([first, second, starts]) => [pairKey(first, second), starts]
        )
    );
    const fullStarts = data?.full_familiarity_starts ?? 20;

    return {
        hasData: covered.size > 0,
        fullStarts,

        /** Shared starts, or null when either player has no records. */
        getSharedStarts(first, second) {
            if (!covered.has(first) || !covered.has(second)) {
                return null;
            }

            return shared.get(pairKey(first, second)) ?? 0;
        }
    };
}

/**
 * Score one pair of players out of 100. Unknown history adds no points, so
 * such a score is a lower bound.
 */
export function scoreLink(first, second, index) {
    const sharedStarts = index.getSharedStarts(
        first.player_id,
        second.player_id
    );
    /**
     * Whether both players have the same known value for a field. An unknown
     * value never matches, so missing data adds no chemistry.
     */
    const same = field =>
        first[field] !== null
        && first[field] !== undefined
        && first[field] === second[field];

    const points = {
        familiarity: CHEMISTRY_WEIGHTS.familiarity
            * Math.min((sharedStarts ?? 0) / index.fullStarts, 1),
        club: same("club_team_id") ? CHEMISTRY_WEIGHTS.club : 0,
        league: same("league_id") ? CHEMISTRY_WEIGHTS.league : 0,
        nationality: same("nationality_id")
            ? CHEMISTRY_WEIGHTS.nationality
            : 0
    };

    return {
        sharedStarts,
        points,
        score: Object.values(points).reduce((total, value) => total + value, 0)
    };
}

/**
 * Score every formation link whose two slots are filled. The team score is
 * the average of those links, or null when there are none.
 */
export function scoreSquad(formation, squad, index) {
    const links = formation.links
        .filter(([from, to]) => squad.has(from) && squad.has(to))
        .map(([from, to]) => ({
            key: `${from}-${to}`,
            from,
            to,
            players: [squad.get(from), squad.get(to)],
            ...scoreLink(squad.get(from), squad.get(to), index)
        }));

    return {
        links,
        possibleLinks: formation.links.length,
        teamScore: links.length
            ? links.reduce((total, link) => total + link.score, 0)
                / links.length
            : null
    };
}

/** List the reasons behind a link's score. */
export function describeLink(link) {
    const reasons = [];

    if (link.sharedStarts === null) {
        reasons.push("unknown history");
    } else {
        reasons.push(
            `${link.sharedStarts} shared `
            + (link.sharedStarts === 1 ? "start" : "starts")
        );
    }

    if (link.points.club) {
        reasons.push("same club");
    }

    if (link.points.league) {
        reasons.push("same league");
    }

    if (link.points.nationality) {
        reasons.push("same nationality");
    }

    return reasons.join(", ");
}

const FACTOR_LABELS = {
    familiarity: "Shared starts",
    club: "Same club",
    league: "Same league",
    nationality: "Same nationality"
};

/**
 * Render the team chemistry score and the list of links.
 *
 * Returns render(result, selectedSlotId, activeKey). Choosing a link calls
 * onLinkSelect(key).
 */
export function createChemistryPanel(container, { index, onLinkSelect }) {
    const root = d3.select(container);
    const score = root.select("#chemistry-score");
    const message = root.select("#chemistry-message");
    const list = root.select("#chemistry-links");

    /**
     * Redraw the team score and link list. A selected position narrows the
     * list to its own links; activeKey marks the link whose explanation is
     * open.
     */
    function render(result, selectedSlotId, activeKey) {
        score.text(
            result.teamScore === null ? "–" : Math.round(result.teamScore)
        );

        // With a filled position selected, show only that player's links.
        const own = result.links.filter(
            link => link.from === selectedSlotId
                || link.to === selectedSlotId
        );
        const shown = own.length ? own : result.links;

        const summary = result.links.length
            ? `Average of ${result.links.length} of `
              + `${result.possibleLinks} neighboring links.`
            : "Pick two neighboring players to start a link.";

        message.text(
            index.hasData
                ? summary
                : `${summary} Shared-start history is not available.`
        );

        const rows = list.selectAll("li")
            .data(
                [...shown].sort((a, b) => b.score - a.score),
                link => link.key
            )
            .join(enter => {
                const row = enter.append("li");
                const button = row.append("button").attr("type", "button");

                button.append("span").attr("class", "chemistry-value");

                const text = button.append("span")
                    .attr("class", "picker-details");

                text.append("strong");
                text.append("small");
                row.append("ul").attr("class", "chemistry-breakdown");

                return row;
            })
            .order();

        rows.select("button")
            .attr("aria-expanded", link => link.key === activeKey)
            .on("click", (event, link) => onLinkSelect(link.key));

        rows.select(".chemistry-value")
            .text(link => Math.round(link.score));
        rows.select("strong")
            .text(link => link.players
                .map(player => player.short_name)
                .join(" and "));
        rows.select("small").text(describeLink);

        rows.select(".chemistry-breakdown")
            .property("hidden", link => link.key !== activeKey)
            .selectAll("li")
            .data(link => Object.entries(link.points).map(
                ([factor, points]) => ({
                    factor,
                    points,
                    unknown: factor === "familiarity"
                        && link.sharedStarts === null
                })
            ))
            .join("li")
            .text(item =>
                `${FACTOR_LABELS[item.factor]}: `
                + (item.unknown ? "unknown" : Math.round(item.points))
                + ` of ${CHEMISTRY_WEIGHTS[item.factor]}`
            );
    }

    return { render };
}
