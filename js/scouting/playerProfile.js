/**
 * Interactive player scouting profiles.
 *
 * Displays player characteristics, position ratings, attributes,
 * and historical transfers using shared application state.
 */

import {
    formatCurrency,
    getPositionGroup
} from "../state.js";


// Use common tactical positions to avoid repetitive left/right variants.
const OUTFIELD_POSITIONS = [
    "ST", "CF", "LW", "RW",
    "CAM", "LM", "CM", "RM", "CDM",
    "LWB", "RWB", "LB", "CB", "RB"
];

const OUTFIELD_ATTRIBUTES = [
    ["acceleration", "Acceleration"],
    ["sprint_speed", "Sprint speed"],
    ["stamina", "Stamina"],
    ["strength", "Strength"],
    ["vision", "Vision"],
    ["finishing", "Finishing"],
    ["crossing", "Crossing"],
    ["short_passing", "Short passing"],
    ["long_passing", "Long passing"],
    ["interceptions", "Interceptions"],
    ["standing_tackle", "Standing tackle"],
    ["marking", "Marking"],
    ["composure", "Composure"],
    ["ball_control", "Ball control"],
    ["heading", "Heading"]
];

const GOALKEEPER_ATTRIBUTES = [
    ["diving", "Diving"],
    ["handling", "Handling"],
    ["kicking", "Kicking"],
    ["reflexes", "Reflexes"],
    ["speed", "Speed"],
    ["positioning", "Positioning"]
];

const POSITION_COLORS = {
    Forward: "var(--color-forward)",
    Midfielder: "var(--color-midfielder)",
    Defender: "var(--color-defender)",
    Goalkeeper: "var(--color-goalkeeper)",
    Unknown: "var(--color-unknown)"
};


/**
 * Display missing text without replacing valid zero values.
 */
export function formatProfileValue(value, suffix = "") {
    if (
        value === null ||
        value === undefined ||
        (typeof value === "string" && value.trim() === "") ||
        (typeof value === "number" && !Number.isFinite(value))
    ) {
        return "Unknown";
    }

    return `${value}${suffix}`;
}


/**
 * Format historical dates consistently across browser time zones.
 */
export function formatProfileDate(value) {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
        return "Unknown";
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
    ) {
        return "Unknown";
    }

    return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC"
    });
}


/**
 * Determine whether a value is a valid rating on a 0–100 scale.
 */
function isValidRating(value) {
    return (
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100
    );
}


/**
 * Extract base position ratings appropriate to the player's role.
 */
export function getPositionRatings(player) {
    const ratings = player.position_ratings ?? {};

    const positions = player.is_goalkeeper
        ? ["GK"]
        : [
            ...new Set([
                ...OUTFIELD_POSITIONS,
                ...(Array.isArray(player.positions)
                    ? player.positions.filter(position => position !== "GK")
                    : []),
                player.primary_position
            ])
        ].filter(position => position && position !== "GK");

    const listedPositions = new Set(
        Array.isArray(player.positions) ? player.positions : []
    );

    return positions
        .map(position => ({
            label: position,
            value: ratings[position]?.base,
            group: getPositionGroup(position),
            isPrimary: position === player.primary_position,
            isListed: listedPositions.has(position)
        }))
        .filter(rating => isValidRating(rating.value))
        .sort((a, b) =>
            b.value - a.value ||
            Number(b.isPrimary) - Number(a.isPrimary) ||
            a.label.localeCompare(b.label)
        );
}


/**
 * Select meaningful individual attributes for each player role.
 */
export function getProfileAttributes(player) {
    const definitions = player.is_goalkeeper
        ? GOALKEEPER_ATTRIBUTES
        : OUTFIELD_ATTRIBUTES;

    const attributes = player.is_goalkeeper
        ? player.radar_attributes ?? {}
        : player.additional_attributes ?? {};

    return definitions
        .map(([key, label]) => ({
            label,
            value: attributes[key]
        }))
        .filter(attribute => isValidRating(attribute.value))
        .sort((a, b) =>
            b.value - a.value ||
            a.label.localeCompare(b.label)
        );
}


/**
 * Prepare the player's descriptive and financial characteristics.
 */
export function getProfileFacts(player) {
    return [
        {
            label: "Potential rating",
            value: formatProfileValue(player.potential)
        },
        {
            label: "Listed market valuation",
            value: formatCurrency(player.market_value_in_eur)
        },
        {
            label: "Valuation date",
            value: formatProfileDate(player.valuation_date)
        },
        {
            label: "Age",
            value: formatProfileValue(player.age, " years")
        },
        {
            label: "Height",
            value: formatProfileValue(player.height_cm, " cm")
        },
        {
            label: "Weight",
            value: formatProfileValue(player.weight_kg, " kg")
        },
        {
            label: "Preferred foot",
            value: formatProfileValue(player.preferred_foot)
        },
        {
            label: "Weak foot",
            value: formatProfileValue(player.weak_foot, "/5")
        },
        {
            label: "Skill moves",
            value: formatProfileValue(player.skill_moves, "/5")
        }
    ];
}


/**
 * Summarize available transfer information without loading full history.
 */
export function getTransferSummary(player) {
    const latestFee = player.latest_transfer_fee_ambiguous
        ? "Ambiguous"
        : formatCurrency(player.latest_transfer_fee_eur);

    return [
        {
            label: "Recorded transfers",
            value: formatProfileValue(player.transfer_count)
        },
        {
            label: "Transfers with known fees",
            value: formatProfileValue(player.known_fee_count)
        },
        {
            label: "Latest recorded transfer",
            value: formatProfileDate(player.latest_transfer_date)
        },
        {
            label: "Latest recorded fee",
            value: latestFee
        }
    ];
}


/**
 * Retrieve a player's historical records using their canonical ID.
 */
export function getPlayerTransferRecords(history, playerId) {
    if (
        !history ||
        typeof history !== "object" ||
        Array.isArray(history)
    ) {
        throw new Error("Invalid transfer history dataset.");
    }

    const records = history[String(playerId)];

    if (records === undefined) {
        return [];
    }

    if (!Array.isArray(records)) {
        throw new Error("Invalid player transfer records.");
    }

    // Sort a copy to preserve the original dataset.
    return [...records].sort((a, b) =>
        String(b.transfer_date ?? "").localeCompare(
            String(a.transfer_date ?? "")
        )
    );
}


/**
 * Create a lazy loader that shares pending requests and caches successes.
 */
export function createTransferHistoryLoader(loadHistory) {
    let historyPromise = null;

    return function getHistory() {
        if (historyPromise === null) {
            historyPromise = Promise.resolve()
                .then(loadHistory)
                .then(history => {
                    if (
                        !history ||
                        typeof history !== "object" ||
                        Array.isArray(history)
                    ) {
                        throw new Error(
                            "Invalid transfer history dataset."
                        );
                    }

                    return history;
                })
                .catch(error => {
                    // Allow another attempt after a failed request.
                    historyPromise = null;
                    throw error;
                });
        }

        return historyPromise;
    };
}


/**
 * Render labeled values using a reusable description-list layout.
 */
function renderFacts(container, facts) {
    const items = d3.select(container)
        .selectAll(".profile-fact")
        .data(facts, fact => fact.label)
        .join("div")
        .attr("class", "profile-fact");

    items.each(function (fact) {
        const item = d3.select(this);

        item.selectAll("*").remove();

        item.append("dt")
            .text(fact.label);

        item.append("dd")
            .text(fact.value);
    });
}


/**
 * Render the selected player's identity and primary rating.
 */
function renderIdentity(container, player) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    const identity = root.append("div")
        .attr("class", "profile-identity-details");

    identity.append("h4")
        .attr("class", "profile-player-name")
        .text(player.short_name);

    identity.append("p")
        .attr("class", "profile-full-name")
        .text(player.long_name);

    identity.append("p")
        .attr("class", "profile-player-context")
        .text([
            player.club_name ?? "Unknown club",
            player.league_name ?? "Unknown league",
            player.nationality_name ?? "Unknown nationality"
        ].join(" · "));

    const positions = Array.isArray(player.positions)
        ? player.positions.join(", ")
        : "";

    identity.append("p")
        .attr("class", "profile-player-context")
        .text(
            `Primary position: ${
                formatProfileValue(player.primary_position)
            } | Listed positions: ${
                formatProfileValue(positions)
            }`
        );

    const rating = root.append("div")
        .attr("class", "profile-overall-rating");

    rating.append("strong")
        .text(formatProfileValue(player.overall));

    rating.append("span")
        .text("Overall rating");
}


/**
 * Draw horizontal rating bars using a consistent 0–100 scale.
 */
function renderRatingBars(container, ratings, positionRatings = false) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    if (ratings.length === 0) {
        root.append("p")
            .attr("class", "profile-description")
            .text("No valid ratings are available.");

        return;
    }

    const scale = d3.scaleLinear()
        .domain([0, 100])
        .range([0, 100]);

    const rows = root.selectAll(".profile-rating-row")
        .data(ratings, rating => rating.label)
        .join("div")
        .attr("class", "profile-rating-row")
        .classed(
            "is-primary-position",
            rating => positionRatings && rating.isPrimary
        );

    rows.each(function (rating) {
        const row = d3.select(this);

        const label = row.append("span")
            .attr("class", "profile-rating-label")
            .text(rating.label);

        if (positionRatings && rating.isPrimary) {
            label.append("small")
                .text("Primary");
        } else if (positionRatings && rating.isListed) {
            label.append("small")
                .text("Listed");
        }

        const track = row.append("div")
            .attr("class", "profile-rating-track")
            .attr("aria-hidden", "true");

        track.append("div")
            .attr("class", "profile-rating-fill")
            .style("width", `${scale(rating.value)}%`)
            .style(
                "background-color",
                positionRatings
                    ? POSITION_COLORS[rating.group]
                    : "var(--color-defender)"
            );

        row.append("span")
            .attr("class", "profile-rating-value")
            .text(rating.value);
    });
}


/**
 * Render historical club movements and their recorded financial values.
 */
function renderTransferRecords(container, records) {
    const root = d3.select(container);

    root.selectAll("*").remove();

    const entries = root.selectAll(".profile-transfer-record")
        .data(records)
        .join("article")
        .attr("class", "profile-transfer-record");

    entries.each(function (record) {
        const entry = d3.select(this);

        entry.append("p")
            .attr("class", "profile-transfer-date")
            .text(
                `${formatProfileDate(record.transfer_date)} · ` +
                `Season ${formatProfileValue(record.transfer_season)}`
            );

        entry.append("h5")
            .attr("class", "profile-transfer-clubs")
            .text(
                `${record.from_club_name ?? "Unknown club"} → ` +
                `${record.to_club_name ?? "Unknown club"}`
            );

        const financials = entry.append("dl")
            .attr("class", "profile-transfer-financials");

        renderFacts(financials.node(), [
            {
                label: "Recorded transfer fee",
                value: formatCurrency(record.transfer_fee_eur)
            },
            {
                label: "Market value at transfer",
                value: formatCurrency(
                    record.market_value_at_transfer_eur
                )
            }
        ]);
    });
}


/**
 * Connect the detailed scouting profile to shared application state.
 *
 * Transfer history is loaded only when explicitly requested.
 */
export function createPlayerProfile(
    container,
    appState,
    transferHistoryPath
) {
    const elements = {
        empty: container.querySelector("#profile-empty"),
        content: container.querySelector("#profile-content"),
        identity: container.querySelector("#profile-identity"),
        facts: container.querySelector("#profile-facts"),
        positions: container.querySelector("#profile-position-ratings"),
        attributes: container.querySelector("#profile-attributes"),
        attributeDescription: container.querySelector(
            "#profile-attribute-description"
        ),
        transferSummary: container.querySelector(
            "#profile-transfer-summary"
        ),
        transferButton: container.querySelector(
            "#toggle-transfer-history"
        ),
        transferHistory: container.querySelector(
            "#profile-transfer-history"
        ),
        transferStatus: container.querySelector(
            "#transfer-history-status"
        ),
        transferRecords: container.querySelector(
            "#transfer-history-records"
        ),
        sourceNote: container.querySelector("#profile-source-note")
    };

    const getHistory = createTransferHistoryLoader(
        () => d3.json(transferHistoryPath)
    );

    let selectedPlayer = null;
    let historyExpanded = false;

    // Invalidate outdated asynchronous responses after selection changes.
    let requestVersion = 0;


    /**
     * Show or hide the transfer history and keep the button's aria-expanded
     * attribute in sync.
     */
    function setHistoryExpanded(expanded) {
        historyExpanded = expanded;

        elements.transferHistory.hidden = !expanded;

        elements.transferButton.setAttribute(
            "aria-expanded",
            String(expanded)
        );

        elements.transferButton.textContent = expanded
            ? "Hide transfer history"
            : "View transfer history";
    }


    /**
     * Collapse and clear the transfer history. Incrementing requestVersion
     * makes any load still in flight discard its result.
     */
    function resetTransferHistory() {
        requestVersion += 1;

        setHistoryExpanded(false);

        elements.transferStatus.textContent = "";

        d3.select(elements.transferRecords)
            .selectAll("*")
            .remove();
    }


    /**
     * Load and display history for the currently selected player.
     */
    async function showTransferHistory() {
        if (!selectedPlayer) {
            return;
        }

        const playerId = selectedPlayer.player_id;
        const currentRequest = ++requestVersion;

        setHistoryExpanded(true);

        elements.transferStatus.textContent =
            "Loading historical transfer records...";

        d3.select(elements.transferRecords)
            .selectAll("*")
            .remove();

        try {
            const history = await getHistory();

            // Ignore results belonging to an older selection or request.
            if (
                currentRequest !== requestVersion ||
                !historyExpanded ||
                selectedPlayer?.player_id !== playerId
            ) {
                return;
            }

            const records = getPlayerTransferRecords(
                history,
                playerId
            );

            if (records.length === 0) {
                elements.transferStatus.textContent =
                    "No historical transfer records are available.";

                return;
            }

            elements.transferStatus.textContent =
                `${records.length} recorded ${
                    records.length === 1 ? "transfer" : "transfers"
                }, most recent first.`;

            renderTransferRecords(
                elements.transferRecords,
                records
            );

        } catch (error) {
            if (currentRequest !== requestVersion) {
                return;
            }

            elements.transferStatus.textContent =
                "Unable to load transfer history. " +
                "Close and reopen the history to try again.";

            console.error("Transfer history loading failed:", error);
        }
    }


    /**
     * Collapse the transfer history if it is open, otherwise load and show
     * it.
     */
    function toggleTransferHistory() {
        if (historyExpanded) {
            resetTransferHistory();
        } else {
            showTransferHistory();
        }
    }


    /**
     * Refresh all profile sections when player selection changes.
     */
    function render(state) {
        resetTransferHistory();

        selectedPlayer = state.selectedPlayer;

        elements.empty.hidden = selectedPlayer !== null;
        elements.content.hidden = selectedPlayer === null;

        if (!selectedPlayer) {
            return;
        }

        const player = selectedPlayer;

        renderIdentity(elements.identity, player);

        renderFacts(
            elements.facts,
            getProfileFacts(player)
        );

        renderRatingBars(
            elements.positions,
            getPositionRatings(player),
            true
        );

        renderRatingBars(
            elements.attributes,
            getProfileAttributes(player)
        );

        elements.attributeDescription.textContent =
            player.is_goalkeeper
                ? "Goalkeeping attributes on a 0–100 scale."
                : "Technical and physical attributes on a 0–100 scale.";

        renderFacts(
            elements.transferSummary,
            getTransferSummary(player)
        );

        elements.transferButton.disabled =
            player.transfer_count === 0;

        elements.sourceNote.textContent =
            "Sources: FC26 player ratings and historical " +
            "Transfermarkt records. Reference snapshot: " +
            `${formatProfileDate(state.metadata?.snapshot_date)}. ` +
            "Listed market valuations are estimates, not guaranteed fees.";
    }


    elements.transferButton.addEventListener(
        "click",
        toggleTransferHistory
    );

    const unsubscribe = appState.subscribe((state, changeType) => {
        if (changeType === "selection") {
            render(state);
        }
    });

    render(appState.getState());

    return {
        render,

        destroy() {
            resetTransferHistory();

            unsubscribe();

            elements.transferButton.removeEventListener(
                "click",
                toggleTransferHistory
            );
        }
    };
}