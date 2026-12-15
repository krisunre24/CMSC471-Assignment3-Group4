/**
 * Building the Best XI | CMSC471 Assignment 3
 * Connects the optimizer worker to the recommendation interface.
 * Manages requests, validates results, and preserves the user's squad.
 */

import { createPitch } from "../squad/pitch.js";
import {
    createFamiliarityIndex,
    scoreSquad
} from "../squad/chemistry.js";
import { evaluateSquad } from "./teamScore.js";
import { createTeamScorePanel } from "./teamScorePanel.js";

/**
 * Keep only the player attributes required by the optimizer.
 * Full player records remain available in the main application.
 */
export function prepareWorkerPlayers(players) {
    return players.map(player => ({
        player_id: player.player_id,
        is_goalkeeper: player.is_goalkeeper,
        market_value_in_eur: player.market_value_in_eur,
        club_team_id: player.club_team_id,
        league_id: player.league_id,
        nationality_id: player.nationality_id,

        position_ratings: Object.fromEntries(
            Object.entries(player.position_ratings ?? {}).map(
                ([role, rating]) => [
                    role,
                    { base: rating?.base ?? null }
                ]
            )
        )
    }));
}

/**
 * Reconstruct a recommended squad using original player records.
 * Reject unknown players, invalid slots, and duplicate assignments.
 */
export function reconstructRecommendation(
    assignments,
    formation,
    playerIndex
) {
    if (!Array.isArray(assignments) || assignments.length !== 11) {
        throw new Error("A recommendation must contain eleven players.");
    }

    const validSlots = new Set(
        formation.slots.map(slot => slot.slot_id)
    );

    const usedPlayers = new Set();
    const squad = new Map();

    for (const assignment of assignments) {
        const { slotId, playerId } = assignment;

        if (!validSlots.has(slotId)) {
            throw new Error(`Unknown formation slot: ${slotId}`);
        }

        if (squad.has(slotId)) {
            throw new Error(`Duplicate formation slot: ${slotId}`);
        }

        if (usedPlayers.has(playerId)) {
            throw new Error(`Duplicate recommended player: ${playerId}`);
        }

        const player = playerIndex.get(playerId);

        if (!player) {
            throw new Error(`Unknown recommended player: ${playerId}`);
        }

        squad.set(slotId, player);
        usedPlayers.add(playerId);
    }

    return squad;
}

/** Independently validate and evaluate a worker recommendation. */
export function validateRecommendation(
    assignments,
    formation,
    budget,
    playerIndex,
    familiarityIndex
) {
    const squad = reconstructRecommendation(
        assignments,
        formation,
        playerIndex
    );

    const evaluation = evaluateSquad(
        formation,
        squad,
        budget,
        familiarityIndex
    );

    if (!evaluation.isFeasible) {
        throw new Error("The recommended squad is not feasible.");
    }

    return {
        squad,
        evaluation
    };
}

/** Identify the constraints associated with a recommendation. */
export function getRecommendationKey(formation, budget) {
    return `${formation.id}:${budget}`;
}

/**
 * Manage recommendation requests and render the computer's starting XI.
 * The user's squad remains independent of the recommended squad.
 */
export function createRecommendationController(
    container,
    players,
    chemistryData,
    teamBuilder
) {
    const root = d3.select(container);

    const generateButton = root.select(
        '[data-recommendation="generate"]'
    );

    const status = root.select(
        '[data-recommendation="status"]'
    );

    const context = root.select(
        '[data-recommendation="context"]'
    );

    const results = root.select(
        '[data-recommendation="results"]'
    );

    const pitch = createPitch(
        root.select('[data-recommendation="pitch"]').node(),
        { readOnly: true }
    );

    const scorePanel = createTeamScorePanel(
        root.select('[data-recommendation="score"]').node()
    );

    const playerIndex = new Map(
        players.map(player => [player.player_id, player])
    );

    const familiarityIndex = createFamiliarityIndex(chemistryData);
    const listeners = new Set();

    let worker = null;
    let workerReady = false;
    let workerBusy = false;
    let requestCounter = 0;
    let activeRequest = null;
    let recommendation = null;
    let destroyed = false;

    let currentKey = getRecommendationKey(
        teamBuilder.getFormation(),
        teamBuilder.getBudget()
    );

    /** Return a separate snapshot for downstream comparison. */
    function getRecommendation() {
        if (!recommendation) {
            return null;
        }

        return {
            formation: recommendation.formation,
            budget: recommendation.budget,
            squad: new Map(recommendation.squad),
            evaluation: {
                ...recommendation.evaluation,
                issues: [...recommendation.evaluation.issues]
            }
        };
    }

    /** Notify other components when a recommendation changes. */
    function notify() {
        for (const listener of listeners) {
            listener(getRecommendation());
        }
    }

    /** Display the current generation status. */
    function setStatus(message, type = "neutral") {
        status
            .text(message)
            .classed("is-error", type === "error")
            .classed("is-success", type === "success");
    }

    /** Keep the button consistent with the worker's availability. */
    function updateButton() {
        generateButton
            .property("disabled", workerBusy || destroyed)
            .text(workerBusy
                ? "Generating recommended XI..."
                : "Generate recommended XI");
    }

    /** Display the constraints used by the recommendation. */
    function updateContext() {
        const formation = teamBuilder.getFormation();
        const budget = teamBuilder.getBudget();

        const formattedBudget = new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "EUR",
            maximumFractionDigits: 0
        }).format(budget);

        context.text(
            `Formation: ${formation.id} | Budget: ${formattedBudget}`
        );
    }

    /** Remove outdated results without changing the user's squad. */
    function clearRecommendation() {
        const hadRecommendation = recommendation !== null;

        recommendation = null;
        results.property("hidden", true);

        if (hadRecommendation) {
            notify();
        }
    }

    /** Render a validated recommendation using shared components. */
    function renderRecommendation(result, request) {
        recommendation = {
            formation: request.formation,
            budget: request.budget,
            squad: result.squad,
            evaluation: result.evaluation
        };

        const chemistry = scoreSquad(
            request.formation,
            result.squad,
            familiarityIndex
        );

        results.property("hidden", false);

        pitch.render(
            request.formation,
            null,
            result.squad,
            chemistry.links
        );

        scorePanel.render(result.evaluation);

        setStatus(
            "Recommended starting XI generated successfully.",
            "success"
        );

        notify();
    }

    /** Release a failed or unused worker. */
    function terminateWorker() {
        if (worker) {
            worker.terminate();
        }

        worker = null;
        workerReady = false;
        workerBusy = false;
        activeRequest = null;

        updateButton();
    }

    /** Handle worker failures and allow the user to retry. */
    function handleWorkerError(message) {
        terminateWorker();
        clearRecommendation();

        setStatus(
            `Unable to generate a recommendation. ${message}`,
            "error"
        );
    }

    /** Send the current request after initialization. */
    function sendActiveRequest() {
        if (!worker || !workerReady || !activeRequest) {
            return;
        }

        worker.postMessage({
            type: "recommend",
            requestId: activeRequest.id,
            formation: activeRequest.formation,
            budget: activeRequest.budget
        });
    }

    /** Process worker responses and reject outdated results. */
    function handleWorkerMessage(event) {
        const message = event.data;

        if (message.type === "ready") {
            workerReady = true;
            sendActiveRequest();
            return;
        }

        if (
            message.type === "error" &&
            message.requestId === null
        ) {
            handleWorkerError(message.message);
            return;
        }

        // Ignore responses belonging to invalidated requests.
        if (
            !activeRequest ||
            message.requestId !== activeRequest.id
        ) {
            return;
        }

        const request = activeRequest;

        activeRequest = null;
        workerBusy = false;

        updateButton();

        if (request.key !== currentKey) {
            return;
        }

        if (message.type === "error") {
            handleWorkerError(message.message);
            return;
        }

        if (message.type !== "result") {
            handleWorkerError("Unexpected worker response.");
            return;
        }

        if (message.status !== "success") {
            clearRecommendation();
            setStatus(message.message, "error");
            return;
        }

        try {
            const result = validateRecommendation(
                message.assignments,
                request.formation,
                request.budget,
                playerIndex,
                familiarityIndex
            );

            renderRecommendation(result, request);
        } catch (error) {
            handleWorkerError(error.message);
        }
    }

    /** Initialize the worker only when a recommendation is requested. */
    function initializeWorker() {
        const instance = new Worker(
            new URL("./optimizerWorker.js", import.meta.url),
            { type: "module" }
        );

        worker = instance;

        instance.addEventListener("message", event => {
            if (worker === instance && !destroyed) {
                handleWorkerMessage(event);
            }
        });

        instance.addEventListener("error", event => {
            if (worker === instance && !destroyed) {
                handleWorkerError(
                    event.message || "Worker execution failed."
                );
            }
        });

        instance.addEventListener("messageerror", () => {
            if (worker === instance && !destroyed) {
                handleWorkerError("Worker response could not be read.");
            }
        });

        instance.postMessage({
            type: "initialize",
            players: prepareWorkerPlayers(players),
            chemistryData
        });
    }

    /** Generate an XI under the user's current constraints. */
    function generate() {
        if (workerBusy || destroyed) {
            return;
        }

        const formation = teamBuilder.getFormation();
        const budget = teamBuilder.getBudget();

        currentKey = getRecommendationKey(formation, budget);

        clearRecommendation();

        activeRequest = {
            id: ++requestCounter,
            key: currentKey,
            formation,
            budget
        };

        workerBusy = true;

        updateContext();
        updateButton();

        setStatus(
            "Searching for a strong XI within your budget..."
        );

        try {
            if (!worker) {
                initializeWorker();
            } else {
                sendActiveRequest();
            }
        } catch (error) {
            handleWorkerError(error.message);
        }
    }

    /** Invalidate results only when formation or budget changes. */
    function handleConstraintsChange() {
        const nextKey = getRecommendationKey(
            teamBuilder.getFormation(),
            teamBuilder.getBudget()
        );

        if (nextKey === currentKey) {
            return;
        }

        currentKey = nextKey;

        // Cancel an obsolete search instead of queuing another one.
        if (workerBusy) {
            terminateWorker();
        }

        clearRecommendation();
        updateContext();
        updateButton();

        setStatus(
            "Formation or budget changed. Generate a new recommendation."
        );
    }

    const unsubscribe = teamBuilder.subscribe(
        handleConstraintsChange
    );

    generateButton.on("click", generate);

    results.property("hidden", true);

    updateContext();
    updateButton();

    setStatus(
        "Generate a recommended XI using your current formation and budget."
    );

    return {
        getRecommendation,

        subscribe(listener) {
            if (typeof listener !== "function") {
                throw new TypeError("Listener must be a function.");
            }

            listeners.add(listener);

            return () => listeners.delete(listener);
        },

        destroy() {
            destroyed = true;

            unsubscribe();
            terminateWorker();

            generateButton.on("click", null);

            pitch.destroy();
            listeners.clear();

            recommendation = null;
        }
    };
}