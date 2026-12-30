export class ArenaSpec extends EventTarget {
    constructor({ matchId, plateau, peerConnections = [] } = {}) {
        super();
        if (!plateau) {
            throw new Error("ArenaSpec requires a plateau.");
        }

        this.matchId = matchId || plateau.matchId;
        this.plateau = plateau;
        this.peerConnections = peerConnections;
        this.status = "waiting";
        this.result = null;
        this.lastReplay = null;
    }

    setPeerConnections(peerConnections) {
        this.peerConnections = peerConnections;
    }

    applySnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== "object") {
            return;
        }
        this.plateau.loadSnapshot(snapshot);
        this.status = snapshot.status || "live";
        this._emit("spec:update", {
            state: this.plateau.getState(),
            status: this.status
        });
    }

    onPeerMessage(message) {
        if (!message || typeof message !== "object") {
            return null;
        }
        if (message.matchId && message.matchId !== this.matchId) {
            return null;
        }

        if (message.type === "NIM_SNAPSHOT") {
            this.applySnapshot(message.snapshot);
            return null;
        }

        if (message.type === "NIM_ACTION") {
            const outcome = this.plateau.applyRemoteAction(message.action);
            this.status = "live";
            this._emit("spec:action", {
                action: message.action,
                state: outcome.state
            });
            return outcome;
        }

        if (message.type === "NIM_GAME_END") {
            this.status = "finished";
            this.result = message.result || null;
            this.lastReplay = message.replay || null;
            this.plateau.finished = true;
            this.plateau.result = this.result;
            this._emit("spec:end", {
                result: this.result,
                replay: this.lastReplay
            });
            return this.result;
        }

        return null;
    }

    _emit(type, detail) {
        this.dispatchEvent(new CustomEvent(type, { detail }));
    }
}
