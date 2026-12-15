/**
 * Building the Best XI | CMSC471 Assignment 3
 * Runs squad optimization outside the browser's main thread.
 * Receives player data, chemistry data, formations, and budgets.
 * Returns recommended player IDs without modifying the user's squad.
 */

import { recommendXI } from "./optimizer.js";
import { createFamiliarityIndex } from "../squad/chemistry.js";

let players = null;
let familiarityIndex = null;

/** Store the dataset and prepare chemistry information once. */
function initialize(data) {
    if (!Array.isArray(data.players) || data.players.length === 0) {
        throw new Error("A nonempty player dataset is required.");
    }

    if (!data.chemistryData) {
        throw new Error("Chemistry data is required.");
    }

    const index = createFamiliarityIndex(data.chemistryData);

    players = data.players;
    familiarityIndex = index;

    self.postMessage({
        type: "ready",
        playerCount: players.length
    });
}

/** Generate a recommended XI using the shared production optimizer. */
function generateRecommendation(data) {
    if (!players || !familiarityIndex) {
        throw new Error("The optimizer worker has not been initialized.");
    }

    const result = recommendXI(
        players,
        data.formation,
        data.budget,
        familiarityIndex
    );

    // Report unsuccessful searches without inventing a recommendation.
    if (result.status !== "success") {
        self.postMessage({
            type: "result",
            requestId: data.requestId,
            status: result.status,
            reason: result.reason,
            message: result.message,
            minimumCostBound: result.minimumCostBound,
            assignments: null
        });

        return;
    }

    // Return IDs rather than copying complete player records.
    const assignments = Array.from(
        result.squad,
        ([slotId, player]) => ({
            slotId,
            playerId: player.player_id
        })
    );

    self.postMessage({
        type: "result",
        requestId: data.requestId,
        status: "success",
        reason: null,
        message: result.message,
        minimumCostBound: result.minimumCostBound,
        assignments
    });
}

/** Handle initialization and recommendation requests from the main thread. */
self.addEventListener("message", (event) => {
    const data = event.data;

    try {
        switch (data?.type) {
            case "initialize":
                initialize(data);
                break;

            case "recommend":
                generateRecommendation(data);
                break;

            default:
                throw new Error("Unknown optimizer worker request.");
        }
    } catch (error) {
        self.postMessage({
            type: "error",
            requestId: data?.requestId ?? null,
            message: error instanceof Error
                ? error.message
                : String(error)
        });
    }
});