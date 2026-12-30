export class PlateauNim {
    constructor({
        matchId,
        matchType = "local",
        matchContextId = null,
        mode = "MBOUTMAN",
        replenishment = "Réapprovisionnement par le bas",
        rows = [9, 7, 5, 3],
        maxRemovePerTurn = 4,
        players = [],
        jokersEnabled = true,
        turnDuration = 15
    } = {}) {
        if (!Array.isArray(rows) || rows.length === 0) {
            throw new Error("Le plateau doit contenir au moins une ligne.");
        }
        let hasRemainingSticks = false;
        for (let index = 0; index < rows.length; index++) {
            if (!Number.isInteger(rows[index]) || rows[index] < 0) {
                throw new Error("Chaque ligne doit contenir un nombre entier de bâtonnets positif ou nul.");
            }
            if (rows[index] > 0) {
                hasRemainingSticks = true;
            }
        }
        if (!hasRemainingSticks) {
            throw new Error("Le plateau doit commencer avec au moins un bâtonnet.");
        }
        if (!Number.isInteger(maxRemovePerTurn) || maxRemovePerTurn < 1) {
            throw new Error("Le nombre maximum de bâtonnets par tour doit être supérieur à zéro.");
        }
        if (!Array.isArray(players) || players.length !== 2) {
            throw new Error("Une partie doit contenir exactement deux joueurs.");
        }
        if (mode !== "MBOUTMAN" && mode !== "DONMAN") {
            throw new Error("Le mode doit être MBOUTMAN ou DONMAN.");
        }

        this.matchId = matchId || this._createMatchId();
        this.matchType = matchType;
        this.matchContextId = matchContextId;
        this.initialMode = mode;
        this.mode = mode;
        this.replenishment = replenishment;
        this.initialRows = this._copyRows(rows);
        this.rows = this._copyRows(rows);
        this.maxRemovePerTurn = maxRemovePerTurn;
        this.players = this._copyPlayers(players);
        this.jokersEnabled = Boolean(jokersEnabled);
        this.jokersAvailable = [];
        for (let index = 0; index < this.players.length; index++) {
            let available = this.jokersEnabled;
            if (players[index].jokerAvailable !== undefined) {
                available = Boolean(players[index].jokerAvailable);
            }
            this.jokersAvailable.push(this.jokersEnabled && available);
        }
        this.turnDuration = Number(turnDuration);
        this.turn = 1;
        this.activePlayer = 0;
        this.actions = [];
        this.finished = false;
        this.result = null;
        this.createdAt = new Date().toISOString();
    }

    _createMatchId() {
        if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
            return globalThis.crypto.randomUUID();
        }
        return `match-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    }

    _copyRows(rows) {
        const copiedRows = [];
        for (let index = 0; index < rows.length; index++) {
            copiedRows.push(rows[index]);
        }
        return copiedRows;
    }

    _copyPlayers(players) {
        const copiedPlayers = [];
        for (let index = 0; index < players.length; index++) {
            const player = players[index];
            copiedPlayers.push({
                id: String(player.id),
                name: String(player.name),
                avatarUrl: player.avatarUrl || null
            });
        }
        return copiedPlayers;
    }

    getActiveRowIndex() {
        for (let index = 0; index < this.rows.length; index++) {
            if (this.rows[index] > 0) {
                return index;
            }
        }
        return -1;
    }

    getState() {
        return {
            rows: this._copyRows(this.rows),
            mode: this.mode,
            turn: this.turn,
            activePlayer: this.activePlayer,
            activePlayerId: this.players[this.activePlayer].id,
            activeRowIndex: this.getActiveRowIndex(),
            finished: this.finished,
            result: this._copyResult(),
            jokersAvailable: [
                this.jokersAvailable[0],
                this.jokersAvailable[1]
            ]
        };
    }

    _copyResult() {
        if (!this.result) {
            return null;
        }
        return {
            winnerId: this.result.winnerId,
            loserId: this.result.loserId,
            winnerIndex: this.result.winnerIndex,
            loserIndex: this.result.loserIndex,
            mode: this.result.mode,
            reason: this.result.reason,
            endedAt: this.result.endedAt
        };
    }

    applyMove({ playerId, amount }) {
        this._assertCanAct(playerId);

        if (!Number.isInteger(amount) || amount < 1 || amount > this.maxRemovePerTurn) {
            throw new Error(`Un coup doit retirer entre 1 et ${this.maxRemovePerTurn} bâtonnets.`);
        }

        const rowIndex = this.getActiveRowIndex();
        if (rowIndex < 0) {
            throw new Error("Il ne reste plus de bâtonnet à retirer.");
        }
        if (amount > this.rows[rowIndex]) {
            throw new Error("Le coup ne peut pas retirer plus de bâtonnets que la ligne active.");
        }

        const playerIndex = this.activePlayer;
        const rowsBefore = this._copyRows(this.rows);
        const modeAtMove = this.mode;
        this.rows[rowIndex] -= amount;

        const action = this._createAction({
            type: "MOVE",
            playerIndex,
            rowIndex,
            amount,
            modeBefore: modeAtMove,
            modeAfter: modeAtMove,
            rowsBefore
        });
        this.actions.push(action);

        if (this.getActiveRowIndex() < 0) {
            this._finish(playerIndex, modeAtMove, "last_stick_taken");
        } else {
            this._advanceTurn();
        }

        return {
            action,
            finished: this.finished,
            result: this._copyResult(),
            state: this.getState()
        };
    }

    applyJoker({ playerId }) {
        this._assertCanAct(playerId);
        if (!this.jokersEnabled) {
            throw new Error("Les jokers sont désactivés pour cette partie.");
        }

        const playerIndex = this.activePlayer;
        if (!this.jokersAvailable[playerIndex]) {
            throw new Error("Ce joueur a déjà utilisé son joker.");
        }

        const rowsBefore = this._copyRows(this.rows);
        const modeBefore = this.mode;
        this.jokersAvailable[playerIndex] = false;
        if (this.mode === "MBOUTMAN") {
            this.mode = "DONMAN";
        } else {
            this.mode = "MBOUTMAN";
        }

        const action = this._createAction({
            type: "JOKER",
            jokerType: "mode_switch",
            playerIndex,
            rowIndex: null,
            amount: 0,
            modeBefore,
            modeAfter: this.mode,
            rowsBefore
        });
        this.actions.push(action);

        return {
            action,
            finished: false,
            result: null,
            state: this.getState()
        };
    }

    applyTimeout() {
        if (this.finished) {
            throw new Error("La partie est déjà terminée.");
        }

        const playerIndex = this.activePlayer;
        const rowIndex = this.getActiveRowIndex();
        if (rowIndex < 0) {
            throw new Error("Il ne reste plus de bâtonnet à retirer.");
        }

        const rowsBefore = this._copyRows(this.rows);
        const modeAtMove = this.mode;
        this.rows[rowIndex] -= 1;

        const action = this._createAction({
            type: "TIMEOUT",
            playerIndex,
            rowIndex,
            amount: 1,
            modeBefore: modeAtMove,
            modeAfter: modeAtMove,
            rowsBefore
        });
        this.actions.push(action);

        if (this.getActiveRowIndex() < 0) {
            this._finish(playerIndex, modeAtMove, "timeout");
        } else {
            this._advanceTurn();
        }

        return {
            action,
            finished: this.finished,
            result: this._copyResult(),
            state: this.getState()
        };
    }

    applyRemoteAction(action) {
        if (!action || typeof action !== "object") {
            throw new Error("Une action PeerJS valide est requise.");
        }
        if (this.finished) {
            return {
                action,
                finished: true,
                result: this._copyResult(),
                state: this.getState()
            };
        }

        if (action.type === "MOVE" || action.type === "TIMEOUT") {
            const remotePlayer = this._findPlayerIndex(action.playerId);
            if (remotePlayer < 0) {
                throw new Error("Le joueur de l'action distante est inconnu.");
            }
            if (remotePlayer !== this.activePlayer) {
                throw new Error("L'action distante ne correspond pas au tour actif.");
            }

            const rowIndex = this.getActiveRowIndex();
            if (!Number.isInteger(action.rowIndex) || action.rowIndex !== rowIndex) {
                throw new Error("La ligne de l'action distante est invalide.");
            }
            if (!Number.isInteger(action.amount) || action.amount < 1) {
                throw new Error("Le retrait de l'action distante est invalide.");
            }
            if (action.amount > this.rows[rowIndex]) {
                throw new Error("Le retrait distant dépasse la ligne active.");
            }

            this.rows[rowIndex] -= action.amount;
            const copiedAction = this._copyAction(action);
            copiedAction.rowsBefore = this._copyRows(action.rowsBefore);
            copiedAction.rowsAfter = this._copyRows(this.rows);
            this.actions.push(copiedAction);

            if (this.getActiveRowIndex() < 0) {
                this._finish(remotePlayer, this.mode, action.type === "TIMEOUT" ? "timeout" : "last_stick_taken");
            } else {
                this._advanceTurn();
            }

            return {
                action: copiedAction,
                finished: this.finished,
                result: this._copyResult(),
                state: this.getState()
            };
        }

        if (action.type === "JOKER") {
            const remotePlayer = this._findPlayerIndex(action.playerId);
            if (remotePlayer < 0) {
                throw new Error("Le joueur du joker distant est inconnu.");
            }
            if (remotePlayer !== this.activePlayer) {
                throw new Error("Le joker distant ne correspond pas au tour actif.");
            }
            if (!this.jokersAvailable[remotePlayer]) {
                throw new Error("Le joueur distant a déjà utilisé son joker.");
            }

            this.jokersAvailable[remotePlayer] = false;
            if (this.mode === "MBOUTMAN") {
                this.mode = "DONMAN";
            } else {
                this.mode = "MBOUTMAN";
            }

            const copiedAction = this._copyAction(action);
            copiedAction.rowsBefore = this._copyRows(this.rows);
            copiedAction.rowsAfter = this._copyRows(this.rows);
            this.actions.push(copiedAction);

            return {
                action: copiedAction,
                finished: false,
                result: null,
                state: this.getState()
            };
        }

        throw new Error("Type d'action P2P inconnu.");
    }

    loadSnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== "object") {
            throw new Error("Le snapshot P2P est invalide.");
        }
        if (snapshot.config) {
            this.initialMode = snapshot.config.mode || this.initialMode;
            this.mode = snapshot.config.mode || this.mode;
            this.replenishment = snapshot.config.replenishment || this.replenishment;
            this.initialRows = this._copyRows(snapshot.config.rows || this.initialRows);
            this.maxRemovePerTurn = Number(snapshot.config.maxRemovePerTurn || this.maxRemovePerTurn);
            this.jokersEnabled = Boolean(snapshot.config.jokersEnabled);
            this.turnDuration = Number(snapshot.config.turnDuration || this.turnDuration);
        }
        if (Array.isArray(snapshot.rows)) {
            this.rows = this._copyRows(snapshot.rows);
        }
        if (Array.isArray(snapshot.players)) {
            this.players = this._copyPlayers(snapshot.players);
        }
        if (Number.isInteger(snapshot.turn)) {
            this.turn = snapshot.turn;
        }
        if (Number.isInteger(snapshot.activePlayer)) {
            this.activePlayer = snapshot.activePlayer;
        }
        if (Array.isArray(snapshot.actions)) {
            this.actions = [];
            for (let index = 0; index < snapshot.actions.length; index++) {
                this.actions.push(this._copyAction(snapshot.actions[index]));
            }
        }
        if (Array.isArray(snapshot.jokersAvailable)) {
            this.jokersAvailable = [
                Boolean(snapshot.jokersAvailable[0]),
                Boolean(snapshot.jokersAvailable[1])
            ];
        }
        this.finished = Boolean(snapshot.finished);
        this.result = snapshot.result ? this._copyObjectResult(snapshot.result) : null;
    }

    _findPlayerIndex(playerId) {
        for (let index = 0; index < this.players.length; index++) {
            if (this.players[index].id === playerId) {
                return index;
            }
        }
        return -1;
    }

    _copyAction(action) {
        return {
            step: action.step,
            turn: action.turn,
            type: action.type,
            jokerType: action.jokerType || null,
            playerId: action.playerId,
            playerName: action.playerName,
            rowIndex: action.rowIndex,
            amount: action.amount,
            modeBefore: action.modeBefore,
            modeAfter: action.modeAfter,
            rowsBefore: this._copyRows(action.rowsBefore || this.rows),
            rowsAfter: this._copyRows(action.rowsAfter || this.rows),
            timestamp: action.timestamp
        };
    }

    _copyObjectResult(result) {
        return {
            winnerId: result.winnerId,
            loserId: result.loserId,
            winnerIndex: result.winnerIndex,
            loserIndex: result.loserIndex,
            mode: result.mode,
            reason: result.reason,
            endedAt: result.endedAt
        };
    }

    _assertCanAct(playerId) {
        if (this.finished) {
            throw new Error("La partie est déjà terminée.");
        }

        const activePlayer = this.players[this.activePlayer];
        if (!activePlayer || playerId !== activePlayer.id) {
            throw new Error("Ce n'est pas le tour de ce joueur.");
        }
    }

    _createAction({
        type,
        jokerType = null,
        playerIndex,
        rowIndex,
        amount,
        modeBefore,
        modeAfter,
        rowsBefore
    }) {
        const player = this.players[playerIndex];
        return {
            step: this.actions.length + 1,
            turn: this.turn,
            type,
            jokerType,
            playerId: player.id,
            playerName: player.name,
            rowIndex,
            amount,
            modeBefore,
            modeAfter,
            rowsBefore,
            rowsAfter: this._copyRows(this.rows),
            timestamp: new Date().toISOString()
        };
    }

    _advanceTurn() {
        this.turn += 1;
        if (this.activePlayer === 0) {
            this.activePlayer = 1;
        } else {
            this.activePlayer = 0;
        }
    }

    _finish(lastPlayerIndex, mode, reason) {
        let winnerIndex = 1 - lastPlayerIndex;
        if (mode === "DONMAN") {
            winnerIndex = lastPlayerIndex;
        }

        const loserIndex = 1 - winnerIndex;
        this.finished = true;
        this.result = {
            winnerId: this.players[winnerIndex].id,
            loserId: this.players[loserIndex].id,
            winnerIndex,
            loserIndex,
            mode,
            reason,
            endedAt: new Date().toISOString()
        };
    }

    exportReplayJSON() {
        const replayPlayers = this._copyPlayers(this.players);
        const replayActions = [];
        for (let index = 0; index < this.actions.length; index++) {
            const action = this.actions[index];
            replayActions.push({
                step: action.step,
                turn: action.turn,
                type: action.type,
                jokerType: action.jokerType,
                playerId: action.playerId,
                playerName: action.playerName,
                rowIndex: action.rowIndex,
                amount: action.amount,
                modeBefore: action.modeBefore,
                modeAfter: action.modeAfter,
                rowsBefore: this._copyRows(action.rowsBefore),
                rowsAfter: this._copyRows(action.rowsAfter),
                timestamp: action.timestamp
            });
        }

        return {
            version: "1.0",
            matchId: this.matchId,
            matchType: this.matchType,
            matchContextId: this.matchContextId,
            createdAt: this.createdAt,
            completedAt: this.result ? this.result.endedAt : null,
            config: {
                mode: this.initialMode,
                replenishment: this.replenishment,
                rows: this._copyRows(this.initialRows),
                maxRemovePerTurn: this.maxRemovePerTurn,
                jokersEnabled: this.jokersEnabled,
                turnDuration: this.turnDuration
            },
            players: replayPlayers,
            actions: replayActions,
            result: this._copyResult()
        };
    }
}
