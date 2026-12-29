export class Salon {
    constructor({
        id,
        hostPeerId,
        hostPlayerId,
        visibility = "public",
        spectatorCapacity = 10,
        status = "waiting",
        settings = {}
    } = {}) {
        this.id = id;
        this.hostPeerId = hostPeerId;
        this.hostPlayerId = hostPlayerId;
        this.visibility = visibility;
        this.spectatorCapacity = spectatorCapacity;
        this.status = status;

        this.participants = [];
        this.spectators = [];
        this.settings = {
            turnTimerSeconds:
                settings.turnTimerSeconds === undefined
                    ? 15
                    : settings.turnTimerSeconds,
            disconnectGraceSeconds:
                settings.disconnectGraceSeconds === undefined
                    ? 15
                    : settings.disconnectGraceSeconds,
            startingMode: "random",
            boardRowCountRange: {
                minimum: 3,
                maximum: 5
            }
        };
        this.playQueue = [];
    }

    _togglePlayerRequest(playerId) {
        if (typeof playerId !== "string" || !playerId.trim()) {
        throw new Error("A valid player ID is required.");
        }

        if (!this.spectators.includes(playerId)) {
            throw new Error("Only a spectator can request to play.");
        }

        const queueIndex = this.playQueue.indexOf(playerId);

        if (queueIndex !== -1) {
            this.playQueue.splice(queueIndex, 1);
            return false;
        }

        this.playQueue.push(playerId);
        return true;
    }

    finishMatchAndAdvanceQueue(winnerId, loserId) {
       if (
            winnerId === loserId ||
            !this.participants.includes(winnerId) ||
            !this.participants.includes(loserId)
        ) {
            throw new Error("The winner and loser must be different current participants.");
        }

        const nextChallengerId = this.playQueue[0] || null;

        if (nextChallengerId && !this.spectators.includes(nextChallengerId)) {
            throw new Error("The next queued player must be a spectator.");
        }

        this.participants = [winnerId];

        if (!this.spectators.includes(loserId)) {
            this.spectators.push(loserId);
        }

        if (nextChallengerId) {
            this.playQueue.shift();

            const spectatorIndex = this.spectators.indexOf(nextChallengerId);
            this.spectators.splice(spectatorIndex, 1);
            this.participants.push(nextChallengerId);
        }

        this.status = "waiting";
        return nextChallengerId;
    }
}