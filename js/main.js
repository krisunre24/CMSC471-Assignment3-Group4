/**
 * Website entry point.
 *
 * Loads processed player datasets, initializes shared application state,
 * and connects the scouting visualization components.
 */

import {
    initializeDataNotice
} from "./dataNotice.js";

import {
    initializeSectionNav
} from "./sectionNav.js";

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
    createTeamBuilder
} from "./squad/teamBuilder.js";

import {
    createRecommendationController
} from "./comparison/recommendationController.js";

import {
    compareTeams
} from "./comparison/teamComparison.js";

import {
    createTeamComparisonPanel
} from "./comparison/teamComparisonPanel.js";

const DATA_PATHS = {
    players: "./data/processed/players.json",
    metadata: "./data/processed/metadata.json",
    transferHistory: "./data/processed/transfer_history.json",
    formations: "./data/processed/formations.json",
    chemistry: "./data/processed/chemistry.json"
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
 * Keep the explanatory comparison synchronized with both starting XIs.
 * Comparison updates reuse existing evaluations without rerunning
 * the optimizer or modifying either squad.
 */
function initializeTeamComparison(teamBuilder, recommendationController) {
    const section = document.querySelector("#team-comparison");

    const panel = createTeamComparisonPanel(section);

    /** Read the latest evaluations and refresh the comparison. */
    function updateComparison() {
        const formation = teamBuilder.getFormation();
        const budget = teamBuilder.getBudget();

        const userEvaluation = teamBuilder.getEvaluation();

        const recommendation =
            recommendationController.getRecommendation();

        const result = compareTeams(
            userEvaluation,
            recommendation
        );

        panel.render(result, formation, budget);
    }

    // Render the initial state before revealing the section.
    updateComparison();

    // Refresh whenever either squad's evaluation changes.
    teamBuilder.subscribe(updateComparison);
    recommendationController.subscribe(updateComparison);

    section.hidden = false;
}

/**
 * Show the squad builder. A problem here must not take down the scouting
 * interface.
 */
async function initializeSquadBuilder(players) {
    const section = document.querySelector("#squad-builder");

    try {
        const [{ formations }, chemistry] = await Promise.all([
            d3.json(DATA_PATHS.formations),
            d3.json(DATA_PATHS.chemistry)
        ]);

        // Retain the team builder to share its formation and budget.
        const teamBuilder = createTeamBuilder(
            section,
            players,
            formations,
            chemistry
        );

        section.hidden = false;

        // Initialize recommendations using the already-loaded datasets.
        const recommendationSection = document.querySelector(
            "#recommended-xi"
        );

        try {
            const recommendationController =
                createRecommendationController(
                    recommendationSection,
                    players,
                    chemistry,
                    teamBuilder
                );

            recommendationSection.hidden = false;

            // Keep comparison failures isolated from the existing interfaces.
            try {
                initializeTeamComparison(
                    teamBuilder,
                    recommendationController
                );

            } catch (error) {
                console.error(
                    "Team comparison initialization failed:",
                    error
                );
            }

        } catch (error) {
            console.error(
                "Recommendation initialization failed:",
                error
            );
        }

    } catch (error) {
        console.error("Squad builder initialization failed:", error);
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

        initializeSquadBuilder(players);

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

// Show the data notice first, even if the datasets fail to load below.
initializeDataNotice(document.querySelector("#data-notice"));

// Highlight the section being read in the sidebar.
initializeSectionNav(document.querySelector(".site-sidebar"));

initializeApp();
