/**
 * Website entry point.
 *
 * Loads processed player datasets, initializes shared application state,
 * and connects the scouting visualization components.
 */

import {
    createAppState,
    formatCurrency
} from "./state.js";

import {
    createScatterplot
} from "./scouting/scatterplot.js";

import {
    createPlayerFilters
} from "./scouting/playerFilters.js";

import {
    createPlayerProfile
} from "./scouting/playerProfile.js";

import {
    createPlayerRadar
} from "./scouting/radarChart.js";

import {
    createPlayerValuation
} from "./scouting/valuationChart.js";

import {
    createPitch,
    getRoleName
} from "./squad/pitch.js";

import {
    DEFAULT_FORMATION_ID,
    FORMATION_NOTES,
    createFormationSelector,
    matchSlots
} from "./squad/formations.js";

import {
    createBudgetControl
} from "./squad/budget.js";

const DATA_PATHS = {
    players: "./data/processed/players.json",
    metadata: "./data/processed/metadata.json",
    transferHistory: "./data/processed/transfer_history.json",
    formations: "./data/processed/formations.json"
};

/**
 * Verify the essential fields required by the initial visualization.
 */
function validatePlayerData(players, metadata) {
    if (!Array.isArray(players) || players.length === 0) {
        throw new Error("The player dataset is empty or invalid.");
    }

    if (metadata.schema_version !== 1) {
        throw new Error("Unsupported frontend data schema.");
    }

    if (players.length !== metadata.player_count) {
        throw new Error("Player count does not match dataset metadata.");
    }

    const uniqueIds = new Set(
        players.map(player => player.player_id)
    );

    if (uniqueIds.size !== players.length) {
        throw new Error("Duplicate player identities detected.");
    }

    const invalidPlayer = players.find(player =>
        !Number.isInteger(player.player_id) ||
        typeof player.short_name !== "string" ||
        typeof player.long_name !== "string" ||
        typeof player.primary_position !== "string" ||
        !Number.isFinite(player.overall) ||
        player.overall < 0 ||
        player.overall > 100 ||
        !Number.isFinite(player.market_value_in_eur) ||
        player.market_value_in_eur <= 0
    );

    if (invalidPlayer) {
        throw new Error("Invalid player visualization data detected.");
    }
}

/**
 * Update the number of players currently represented in the chart.
 */
function updatePlayerCount(state) {
    const visibleCount = state.filteredPlayers.length;
    const totalCount = state.players.length;

    const label = visibleCount === totalCount
        ? `${totalCount.toLocaleString()} players`
        : `${visibleCount.toLocaleString()} of ` +
          `${totalCount.toLocaleString()} players`;

    document.querySelector("#player-count").textContent = label;
}

/**
 * Display a compact player summary with access to the detailed profile.
 */
function updateSelectedPlayer(state) {
    const container = d3.select("#selected-player-summary");

    // Clear the previous selection before rendering the current player.
    container.text("");

    const player = state.selectedPlayer;

    if (!player) {
        container.text(
            "Select a player to explore their rating and valuation."
        );

        return;
    }

    container.append("p")
        .append("strong")
        .text(player.long_name);

    container.append("p")
        .text(
            `${player.club_name ?? "Unknown club"} · ` +
            `${player.primary_position} · Age ${player.age ?? "Unknown"}`
        );

    container.append("p")
        .text(
            `Overall rating: ${player.overall} | ` +
            `Listed valuation: ${
                formatCurrency(player.market_value_in_eur)
            }`
        );

    // Provide direct access without interrupting chart exploration.
    container.append("a")
        .attr("href", "#player-profile")
        .attr("class", "profile-navigation-link")
        .text("View full scouting profile →");
}

/**
 * Show the budget, formation menu and pitch. They load separately so that
 * a problem here does not take down the scouting interface.
 */
async function initializePitch() {
    try {
        const { formations } = await d3.json(DATA_PATHS.formations);
        const status = document.querySelector("#pitch-status");
        const note = document.querySelector("#formation-note");

        let formation = formations.find(
            item => item.id === DEFAULT_FORMATION_ID
        );
        let selectedSlotId = null;

        const pitch = createPitch(
            document.querySelector("#squad-pitch"),
            {
                onSlotSelect(slot) {
                    // Choosing the selected slot again clears it.
                    selectedSlotId = slot.slot_id === selectedSlotId
                        ? null
                        : slot.slot_id;

                    render();
                }
            }
        );

        function render() {
            pitch.render(formation, selectedSlotId);
            note.textContent = FORMATION_NOTES[formation.id] ?? "";

            const selected = formation.slots.find(
                slot => slot.slot_id === selectedSlotId
            );

            status.textContent = selected
                ? `${getRoleName(selected.role)} selected.`
                : `${formation.id} formation.`;
        }

        createFormationSelector(
            document.querySelector("#formation-selector"),
            formations,
            {
                selectedId: formation.id,
                onChange(nextFormation) {
                    // Keep the same marker selected in its new position.
                    const matches = matchSlots(
                        formation.slots,
                        nextFormation.slots
                    );

                    selectedSlotId = [...matches].find(
                        ([, oldId]) => oldId === selectedSlotId
                    )?.[0] ?? null;

                    formation = nextFormation;
                    render();
                }
            }
        );

        // The squad builder will pass its players to update() later.
        createBudgetControl(document.querySelector("#budget-control"));

        render();
        document.querySelector("#squad-builder").hidden = false;

    } catch (error) {
        console.error("Pitch initialization failed:", error);
    }
}

/**
 * Initialize the website after its required datasets have loaded.
 */
async function initializeApp() {
    const status = document.querySelector("#app-status");
    const scoutingSection = document.querySelector("#scouting");

    try {
        if (typeof d3 === "undefined") {
            throw new Error("D3 could not be loaded.");
        }

        // Transfer history is intentionally not loaded during startup.
        // It will be requested separately when the profile requires it.
        const [players, metadata] = await Promise.all([
            d3.json(DATA_PATHS.players),
            d3.json(DATA_PATHS.metadata)
        ]);

        validatePlayerData(players, metadata);

        const appState = createAppState(players, metadata);

        scoutingSection.hidden = false;

        createScatterplot(
            document.querySelector("#player-scatterplot"),
            document.querySelector("#position-legend"),
            appState
        );

        // Connect scouting controls and results to the shared player state.
        createPlayerFilters(appState);

        // Connect the detailed profile to the same player selection.
        createPlayerProfile(
            document.querySelector("#player-profile"),
            appState,
            DATA_PATHS.transferHistory
        );

        // Compare role-specific player strengths using shared selection state.
        createPlayerRadar(
            document.querySelector("#player-radar"),
            appState
        );

        // Connect model-predicted valuations to shared scouting state.
        createPlayerValuation(
            document.querySelector("#player-valuation"),
            appState
        );

        const initialState = appState.getState();

        updatePlayerCount(initialState);
        updateSelectedPlayer(initialState);

        appState.subscribe((state, changeType) => {
            if (changeType === "filters") {
                updatePlayerCount(state);
            }

            if (changeType === "selection") {
                updateSelectedPlayer(state);
            }
        });

        status.hidden = true;

        console.info(
            `Initialized scouting interface with ${players.length} players.`
        );

        console.info("Dataset metadata:", metadata);

    } catch (error) {
        console.error("Application initialization failed:", error);

        scoutingSection.hidden = true;

        status.hidden = false;
        status.classList.add("is-error");

        status.textContent =
            `Unable to load the scouting interface: ${error.message} ` +
            "Ensure the processed datasets exist and the website " +
            "is being served through a local HTTP server.";
    }
}

initializeApp();
initializePitch();
