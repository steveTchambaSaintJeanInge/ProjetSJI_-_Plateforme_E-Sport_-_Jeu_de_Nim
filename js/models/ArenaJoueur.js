export class ArenaJoueur extends EventTarget {
    constructor({
        matchId,
        tournamentId = null,
        plateau,
        peerConnections = [],
        localPlayer,
        opponent
    } = {}) {
        super();
        if (!plateau || !localPlayer || !opponent) {
            throw new Error("ArenaJoueur requires a plateau and two players.");
        }

        this.matchId = matchId || plateau.matchId;
        this.tournamentId = tournamentId;
        this.plateau = plateau;
        this.peerConnections = peerConnections;
        this.localPlayer = localPlayer;
        this.opponent = opponent;
        this.status = "waiting";
        this.result = null;
        this.lastReplay = null;
    }

    setPeerConnections(peerConnections) {
        this.peerConnections = peerConnections;
    }

    addPeerConnection(connection) {
        if (!connection) {
            return;
        }
        for (let index = 0; index < this.peerConnections.length; index++) {
            if (this.peerConnections[index] === connection) {
                return;
            }
        }
        this.peerConnections.push(connection);
    }

    start() {
        this.status = "live";
        this._emit("arena:status", { status: this.status });
        this.sendSnapshot();
    }

    isMyTurn() {
        if (this.status !== "live" || this.plateau.finished) {
            return false;
        }
        const activePlayer = this.plateau.players[this.plateau.activePlayer];
        if (!activePlayer) {
            return false;
        }
        return activePlayer.id === this.localPlayer.id;
    }

    playMove(amount) {
        if (!this.isMyTurn()) {
            throw new Error("Ce n'est pas votre tour.");
        }

        const outcome = this.plateau.applyMove({
            playerId: this.localPlayer.id,
            amount
        });
        this._sendAction(outcome.action);
        this._checkEnd(outcome);
        this._emit("arena:update", outcome.state);
        return outcome;
    }

    useJoker() {
        if (!this.isMyTurn()) {
            throw new Error("Impossible d'utiliser un joker hors de votre tour.");
        }

        const outcome = this.plateau.applyJoker({
            playerId: this.localPlayer.id
        });
        this._sendAction(outcome.action);
        this._emit("arena:update", outcome.state);
        return outcome;
    }

    handleTimeout() {
        if (!this.isMyTurn()) {
            return null;
        }

        const outcome = this.plateau.applyTimeout();
        this._sendAction(outcome.action);
        this._checkEnd(outcome);
        this._emit("arena:update", outcome.state);
        return outcome;
    }

    receiveRemoteAction(action) {
        if (this.status !== "live" || !action) {
            return null;
        }
        if (action.matchId && action.matchId !== this.matchId) {
            return null;
        }

        const remoteAction = action.action || action;
        const outcome = this.plateau.applyRemoteAction(remoteAction);
        this._checkEnd(outcome);
        this._emit("arena:update", outcome.state);
        return outcome;
    }

    receiveRemoteSnapshot(snapshot) {
        if (!snapshot) {
            return;
        }
        this.plateau.loadSnapshot(snapshot);
        this.status = snapshot.status || "live";
        this._emit("arena:update", this.plateau.getState());
    }

    sendSnapshot() {
        const snapshot = this._createSnapshot();
        this._sendToPeers({
            type: "NIM_SNAPSHOT",
            matchId: this.matchId,
            tournamentId: this.tournamentId,
            snapshot
        });
    }

    _sendAction(action) {
        this._sendToPeers({
            type: "NIM_ACTION",
            matchId: this.matchId,
            tournamentId: this.tournamentId,
            action
        });
    }

    _checkEnd(outcome) {
        if (!outcome.finished) {
            return;
        }

        this.status = "finished";
        this.result = outcome.result;
        this.lastReplay = this.plateau.exportReplayJSON();
        this.lastReplay.tournamentId = this.tournamentId;
        this._sendToPeers({
            type: "NIM_GAME_END",
            matchId: this.matchId,
            tournamentId: this.tournamentId,
            result: this.result,
            replay: this.lastReplay
        });
        this._emit("arena:end", this.result);
    }

    _createSnapshot() {
        const state = this.plateau.getState();
        return {
            status: this.status,
            config: {
                mode: this.plateau.initialMode,
                replenishment: this.plateau.replenishment,
                rows: this.plateau.initialRows,
                maxRemovePerTurn: this.plateau.maxRemovePerTurn,
                jokersEnabled: this.plateau.jokersEnabled,
                turnDuration: this.plateau.turnDuration
            },
            players: this.plateau.players,
            rows: state.rows,
            mode: state.mode,
            turn: state.turn,
            activePlayer: state.activePlayer,
            actions: this.plateau.actions,
            jokersAvailable: state.jokersAvailable,
            finished: state.finished,
            result: state.result
        };
    }

    exportReplayJSON() {
        const replay = this.plateau.exportReplayJSON();
        replay.tournamentId = this.tournamentId;
        return replay;
    }

    _sendToPeers(message) {
        for (let index = 0; index < this.peerConnections.length; index++) {
            const connection = this.peerConnections[index];
            if (connection.open) {
                connection.send(message);
            }
        }
    }

    _emit(type, detail) {
        this.dispatchEvent(new CustomEvent(type, { detail }));
    }
}
