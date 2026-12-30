import { Tournoi } from "../models/Tournoi.js";

export class TournamentView {
    constructor(container, { peerService, auth, storage }) {
        if (!container || !peerService || !auth || !storage) {
            throw new Error("TournamentView requires a container, peer service, auth, and storage.");
        }

        this.container = container;
        this.peerService = peerService;
        this.auth = auth;
        this.storage = storage;
        this.tournament = null;
        this.isHost = false;
        this.connections = new Map();
        this.joiningConnection = null;
        this.copyFeedbackTimer = null;

        this.onSubmit = this._onSubmit.bind(this);
        this.onClick = this._onClick.bind(this);
        this.onChange = this._onChange.bind(this);
        this.onPeerConnection = this._onPeerConnection.bind(this);
        this.onPeerOpen = this._onPeerOpen.bind(this);

        this.container.addEventListener("submit", this.onSubmit);
        this.container.addEventListener("click", this.onClick);
        this.container.addEventListener("change", this.onChange);
        this.peerService.addEventListener("peer:connection", this.onPeerConnection);
        this.peerService.addEventListener("peer:open", this.onPeerOpen);
    }

    mount() {
        const user = this.auth.getUser();
        const page = this.container.querySelector(".tournaments-page");
        if (!page) {
            return;
        }
        if (!user) {
            this._setMessage("#tournament-create-message", "Connectez-vous avant de créer ou rejoindre un tournoi.");
            return;
        }

        const badge = page.querySelector("#tournament-player-badge");
        badge.textContent = `${user.displayName || user.name} · ${user.elo} ELO`;
        this._updatePlayerLimitOptions();
        this._updateVisibilityFields();
        this._updatePeerStatus();
        try {
            this._restoreTournament(user);
            this._readInviteParameters();
            this._render();
        } catch (error) {
            console.error("Unable to restore tournament data.", error);
            this._setMessage("#tournament-create-message", "Les données de tournoi enregistrées sont invalides.");
        }
    }

    _onSubmit(event) {
        if (!(event.target instanceof HTMLFormElement)) {
            return;
        }
        if (event.target.id === "tournament-create-form") {
            event.preventDefault();
            this._createTournament(event.target);
        } else if (event.target.id === "tournament-join-form") {
            event.preventDefault();
            this._joinTournament(event.target);
        }
    }

    _onClick(event) {
        if (!(event.target instanceof Element)) {
            return;
        }
        const button = event.target.closest("[data-tournament-copy-code], [data-tournament-copy-link], [data-tournament-open], #tournament-start-button");
        if (!button || !this.container.contains(button)) {
            return;
        }

        if (button.matches("[data-tournament-copy-code]")) {
            let code = "";
            if (this.tournament) {
                code = this.tournament.code;
            }
            this._copyText(code, "Copié !");
        } else if (button.matches("[data-tournament-copy-link]")) {
            this._copyText(this._createInviteLink(), "Lien copié !");
        } else if (button.matches("[data-tournament-open]")) {
            this._openSavedTournament(button.dataset.tournamentOpen);
        } else if (button.id === "tournament-start-button") {
            this._startTournament();
        }
    }

    _onChange(event) {
        if (!(event.target instanceof HTMLSelectElement)) {
            return;
        }
        if (event.target.id === "tournament-format") {
            this._updatePlayerLimitOptions();
        } else if (event.target.id === "tournament-visibility") {
            this._updateVisibilityFields();
        }
    }

    _onPeerConnection(event) {
        let connection = null;
        if (event.detail) {
            connection = event.detail.connection;
        }
        if (!connection) {
            return;
        }

        connection.on("open", () => {
            this.connections.set(connection.peer, connection);
        });
        connection.on("data", (message) => {
            this._handlePeerMessage(connection, message).catch((error) => {
                console.error("Unable to process tournament message.", error);
                this._sendPeerError(connection, error);
            });
        });
        connection.on("close", () => this._handlePeerClose(connection));
        connection.on("error", (error) => {
            console.error("Tournament peer connection failed.", error);
            this._setMessage("#tournament-lobby-message", "La connexion avec un joueur a été interrompue.");
        });
    }

    _onPeerOpen() {
        this._updatePeerStatus();
        const user = this.auth.getUser();
        if (!this.tournament || !this.isHost || !user || this.tournament.hostId !== user.id) {
            return;
        }

        this.tournament.hostPeerId = this.peerService.peerId;
        let host = null;
        for (let index = 0; index < this.tournament.participants.length; index++) {
            const participant = this.tournament.participants[index];
            if (participant.isHost) {
                host = participant;
                break;
            }
        }
        if (host) {
            host.peerId = this.peerService.peerId;
            host.connected = true;
        }
        this._saveTournament();
        this._render();
    }

    async _createTournament(form) {
        const message = this.container.querySelector("#tournament-create-message");
        message.textContent = "";

        try {
            const user = this.auth.getUser();
            if (!user) {
                throw new Error("Connectez-vous avant de créer un tournoi.");
            }
            if (!this.peerService.isConnected) {
                throw new Error("La connexion P2P doit être en ligne pour créer un tournoi.");
            }
            if (!this.peerService.peerId) {
                throw new Error("L'ID PeerJS de l'organisateur n'est pas disponible.");
            }

            const values = new FormData(form);
            const heapValues = String(values.get("heaps") || "").split(",");
            const heaps = [];
            for (let index = 0; index < heapValues.length; index++) {
                heaps.push(Number(heapValues[index].trim()));
            }
            const visibility = String(values.get("visibility"));
            const pin = String(values.get("pin") || "").trim();
            if (visibility === "protected") {
                const validPin = /^\d{4}$/.test(pin);
                if (!validPin) {
                    throw new Error("Le PIN du tournoi doit contenir exactement 4 chiffres.");
                }
            }

            const savedTournaments = this.storage.getTournaments();
            const savedCodes = [];
            for (let index = 0; index < savedTournaments.length; index++) {
                savedCodes.push(savedTournaments[index].code);
            }
            const code = Tournoi.generateCode(savedCodes);

            let pinHash = null;
            if (visibility === "protected") {
                pinHash = await this._hashPin(pin);
            }

            const tournament = new Tournoi({
                id: crypto.randomUUID(),
                code,
                name: values.get("name"),
                format: values.get("format"),
                maxPlayers: Number(values.get("maxPlayers")),
                matchConfig: {
                    heaps,
                    maxTake: Number(values.get("maxTake")),
                    rule: values.get("rule")
                },
                timeControl: Number(values.get("timeControl")),
                allowSimultaneousMatches: values.has("allowSimultaneousMatches"),
                allowSpectators: values.has("allowSpectators"),
                visibility,
                pinHash,
                hostPeerId: this.peerService.peerId,
                hostUser: user,
                includeHost: !values.has("organizerOnly")
            });

            this.tournament = tournament;
            this.isHost = true;
            this._saveTournament();
            this._render();
            this._setMessage("#tournament-lobby-message", "Tournoi créé. Partagez le lien d'invitation avec les joueurs.");
        } catch (error) {
            console.error("Unable to create tournament.", error);
            message.textContent = this._getErrorMessage(error, "Impossible de créer le tournoi.");
        }
    }

    async _joinTournament(form) {
        const message = this.container.querySelector("#tournament-join-message");
        message.textContent = "";

        try {
            if (!this.auth.getUser()) {
                throw new Error("Connectez-vous avant de rejoindre un tournoi.");
            }
            if (!this.peerService.isConnected) {
                throw new Error("La connexion P2P doit être en ligne pour rejoindre un tournoi.");
            }
            if (this.joiningConnection) {
                throw new Error("Une connexion à un tournoi est déjà en cours.");
            }

            const values = new FormData(form);
            const invite = this._parseInvite(String(values.get("code") || ""));
            let hostPeerId = invite.hostPeerId;
            if (!hostPeerId) {
                hostPeerId = String(values.get("hostPeerId") || "").trim();
            }
            let code = invite.code;
            if (!code) {
                code = String(values.get("code") || "").trim().toUpperCase();
            }
            if (!/^SJI-[A-Z0-9]{4}$/.test(code)) {
                throw new Error("Entrez un code SJI-XXXX valide ou ouvrez le lien d'invitation.");
            }
            if (!hostPeerId) {
                throw new Error("L'ID PeerJS de l'hôte est nécessaire. Ouvrez le lien d'invitation complet.");
            }

            const pin = String(values.get("pin") || "").trim();
            const connection = this.peerService.connectToPeer(hostPeerId);
            this.joiningConnection = connection;
            message.textContent = "Connexion à l'organisateur…";

            connection.on("open", () => {
                connection.send({
                    type: "tournament:join",
                    code,
                    player: this.auth.getUser(),
                    pin
                });
            });
            connection.on("data", (data) => {
                this._handlePeerMessage(connection, data).catch((error) => {
                    console.error("Unable to process tournament invitation.", error);
                    message.textContent = this._getErrorMessage(error, "Impossible de rejoindre le tournoi.");
                });
            });
            connection.on("close", () => {
                this.joiningConnection = null;
                if (this.tournament && !this.isHost) {
                    this._setMessage("#tournament-lobby-message", "La connexion avec l'organisateur a été fermée.");
                }
            });
            connection.on("error", (error) => {
                console.error("Unable to connect to tournament host.", error);
                this.joiningConnection = null;
                message.textContent = "Connexion impossible. Vérifiez le lien et l'ID PeerJS de l'hôte.";
            });
        } catch (error) {
            console.error("Unable to join tournament.", error);
            message.textContent = this._getErrorMessage(error, "Impossible de rejoindre le tournoi.");
        }
    }

    async _handlePeerMessage(connection, message) {
        if (!message || typeof message !== "object") {
            return;
        }

        if (message.type === "tournament:join") {
            await this._acceptPlayer(connection, message);
            return;
        }
        if (message.type === "tournament:snapshot" && message.tournament) {
            const tournament = Tournoi.fromJSON(message.tournament);
            this.tournament = tournament;
            const user = this.auth.getUser();
            this.isHost = Boolean(user && tournament.hostId === user.id);
            this.joiningConnection = connection;
            this._saveTournament();
            this._render();
            this._setMessage("#tournament-join-message", "Vous avez rejoint le tournoi.");
            return;
        }
        if (message.type === "tournament:error") {
            this._setMessage("#tournament-join-message", String(message.message || "L'organisateur a refusé la connexion."));
            return;
        }
        if (message.type === "tournament:update" && this.isHost) {
            this._setParticipantConnection(connection.peer, true);
        }
    }

    async _acceptPlayer(connection, message) {
        try {
            if (!this.isHost || !this.tournament || this.tournament.status !== "waiting") {
                throw new Error("L'organisateur n'accepte pas de joueurs pour le moment.");
            }
            if (message.code !== this.tournament.code) {
                throw new Error("Ce lien ne correspond pas au tournoi ouvert.");
            }
            if (this.tournament.visibility === "protected") {
                if (!message.pin) {
                    throw new Error("PIN de tournoi incorrect.");
                }
                const submittedPinHash = await this._hashPin(message.pin);
                if (submittedPinHash !== this.tournament.pinHash) {
                    throw new Error("PIN de tournoi incorrect.");
                }
            }

            this.tournament.addParticipant(message.player, connection.peer);
            this.connections.set(connection.peer, connection);
            this._saveTournament();
            this._broadcastTournament();
            this._render();
        } catch (error) {
            this._sendPeerError(connection, error);
        }
    }

    _handlePeerClose(connection) {
        this.connections.delete(connection.peer);
        if (this.joiningConnection === connection) {
            this.joiningConnection = null;
        }
        if (this.isHost) {
            this._setParticipantConnection(connection.peer, false);
        } else if (this.tournament) {
            this._setMessage("#tournament-lobby-message", "Connexion à l'organisateur perdue. Le bracket enregistré reste consultable.");
        }
    }

    _setParticipantConnection(peerId, connected) {
        if (!this.tournament) {
            return;
        }

        let participant = null;
        for (let index = 0; index < this.tournament.participants.length; index++) {
            const currentParticipant = this.tournament.participants[index];
            if (currentParticipant.peerId === peerId) {
                participant = currentParticipant;
                break;
            }
        }
        if (!participant) {
            return;
        }
        participant.connected = connected;
        this._saveTournament();
        this._broadcastTournament();
        this._render();
    }

    _broadcastTournament() {
        if (!this.isHost || !this.tournament) {
            return;
        }
        const snapshot = this.tournament.toJSON();
        snapshot.pinHash = null;
        const message = { type: "tournament:snapshot", tournament: snapshot };
        for (const connection of this.connections.values()) {
            if (connection.open) {
                connection.send(message);
            }
        }
    }

    _sendPeerError(connection, error) {
        const message = this._getErrorMessage(error, "La demande a été refusée.");
        if (connection.open) {
            connection.send({ type: "tournament:error", message });
        }
    }

    _startTournament() {
        try {
            if (!this.isHost || !this.tournament) {
                throw new Error("Seul l'organisateur peut lancer le tournoi.");
            }
            this.tournament.start();
            this._saveTournament();
            this._broadcastTournament();
            this._render();
        } catch (error) {
            this._setMessage("#tournament-lobby-message", this._getErrorMessage(error, "Impossible de lancer le tournoi."));
        }
    }

    _render() {
        const page = this.container.querySelector(".tournaments-page");
        if (!page) {
            return;
        }
        this._updatePeerStatus();
        this._renderHistory();

        const emptyState = page.querySelector("#tournament-empty-state");
        const lobby = page.querySelector("#tournament-lobby");
        emptyState.hidden = Boolean(this.tournament);
        lobby.hidden = !this.tournament;
        if (!this.tournament) {
            return;
        }

        const tournament = this.tournament;
        page.querySelector("#active-tournament-name").textContent = tournament.name;
        page.querySelector("#active-tournament-code").textContent = tournament.code;
        let timeControlLabel = "sans limite";
        if (tournament.timeControl > 0) {
            timeControlLabel = `${tournament.timeControl}s`;
        }
        const tournamentDetails = [
            this._formatLabel(tournament.format),
            tournament.matchConfig.heaps.join(" - "),
            `${tournament.matchConfig.maxTake} maximum par tour`,
            timeControlLabel
        ];
        page.querySelector("#active-tournament-meta").textContent = tournamentDetails.join(" · ");
        page.querySelector("#active-tournament-status").textContent = this._statusLabel(tournament.status);
        let hostConnectionLabel = "hors ligne";
        if (tournament.hostPeerId) {
            hostConnectionLabel = "hôte P2P";
        }
        page.querySelector("#tournament-capacity").textContent =
            `${tournament.participants.length} / ${tournament.maxPlayers} joueurs · ${hostConnectionLabel}`;

        let rosterCountLabel = `${tournament.participants.length} joueurs`;
        if (tournament.participants.length === 1) {
            rosterCountLabel = "1 joueur";
        }
        page.querySelector("#tournament-roster-count").textContent = rosterCountLabel;

        let roundLabel = "En attente du lancement";
        const currentRound = tournament.getCurrentRound();
        if (currentRound) {
            roundLabel = `Manche ${currentRound.number}`;
        } else if (tournament.status === "completed") {
            roundLabel = "Tournoi terminé";
        }
        page.querySelector("#tournament-round-label").textContent = roundLabel;

        this._renderRoster(page);
        this._renderBracket(page);
        const startButton = page.querySelector("#tournament-start-button");
        startButton.hidden = !this.isHost || tournament.status !== "waiting";
        startButton.disabled = tournament.participants.length < 2;
    }

    _renderRoster(page) {
        const roster = page.querySelector("#tournament-roster");
        roster.replaceChildren();
        for (let index = 0; index < this.tournament.participants.length; index++) {
            const player = this.tournament.participants[index];
            const item = document.createElement("li");
            const identity = document.createElement("span");
            identity.textContent = player.displayName;
            const details = document.createElement("small");
            let connectionLabel = "Hors ligne";
            if (player.connected) {
                connectionLabel = "En ligne";
            }
            details.textContent = `${player.elo} ELO · ${connectionLabel}`;
            item.append(identity, details);
            roster.appendChild(item);
        }
    }

    _renderBracket(page) {
        const bracket = page.querySelector("#tournament-bracket");
        bracket.replaceChildren();
        const currentRound = this.tournament.getCurrentRound();
        if (!currentRound) {
            const empty = document.createElement("p");
            empty.textContent = "Le bracket apparaîtra lorsque l'organisateur lancera le tournoi.";
            bracket.appendChild(empty);
            return;
        }

        for (let index = 0; index < currentRound.matches.length; index++) {
            const match = currentRound.matches[index];
            const card = document.createElement("article");
            card.className = "tournament-match-card";
            const pairing = document.createElement("span");
            pairing.textContent = `${this._playerName(match.player1Id)} vs ${this._playerName(match.player2Id)}`;
            const status = document.createElement("span");
            status.className = `tournament-match-status ${match.status}`;
            if (match.isBye) {
                status.textContent = "Exempté";
            } else {
                status.textContent = this._statusLabel(match.status);
            }
            card.append(pairing, status);
            bracket.appendChild(card);
        }
    }

    _renderHistory() {
        const list = this.container.querySelector("#tournament-history-list");
        if (!list) {
            return;
        }
        list.replaceChildren();
        const tournaments = this.storage.getTournaments();
        tournaments.sort((first, second) => {
            const firstDate = String(first.createdAt);
            const secondDate = String(second.createdAt);
            return secondDate.localeCompare(firstDate);
        });

        const visibleCount = Math.min(tournaments.length, 5);
        for (let index = 0; index < visibleCount; index++) {
            const tournament = tournaments[index];
            const item = document.createElement("li");
            const name = document.createElement("span");
            name.textContent = `${tournament.name} · ${tournament.code}`;
            const openButton = document.createElement("button");
            openButton.type = "button";
            openButton.className = "tournament-button secondary";
            openButton.dataset.tournamentOpen = tournament.code;
            openButton.textContent = "Ouvrir";
            item.append(name, openButton);
            list.appendChild(item);
        }
    }

    _restoreTournament(user) {
        const savedTournaments = this.storage.getTournaments();
        let saved = null;
        for (let index = 0; index < savedTournaments.length; index++) {
            const candidate = savedTournaments[index];
            if (candidate.status === "completed") {
                continue;
            }

            let belongsToUser = candidate.hostId === user.id;
            const participants = candidate.participants || [];
            for (let playerIndex = 0; playerIndex < participants.length; playerIndex++) {
                if (participants[playerIndex].id === user.id) {
                    belongsToUser = true;
                    break;
                }
            }
            if (!belongsToUser) {
                continue;
            }

            if (!saved || String(candidate.createdAt).localeCompare(String(saved.createdAt)) > 0) {
                saved = candidate;
            }
        }
        if (!saved) {
            return;
        }

        this.tournament = Tournoi.fromJSON(saved);
        this.isHost = this.tournament.hostId === user.id;
        if (this.isHost && this.peerService.isConnected && this.peerService.peerId) {
            this.tournament.hostPeerId = this.peerService.peerId;
            let host = null;
            for (let index = 0; index < this.tournament.participants.length; index++) {
                const participant = this.tournament.participants[index];
                if (participant.isHost) {
                    host = participant;
                    break;
                }
            }
            if (host) {
                host.peerId = this.peerService.peerId;
                host.connected = true;
            }
            this._saveTournament();
        }
    }

    _openSavedTournament(code) {
        const savedTournaments = this.storage.getTournaments();
        let saved = null;
        for (let index = 0; index < savedTournaments.length; index++) {
            if (savedTournaments[index].code === code) {
                saved = savedTournaments[index];
                break;
            }
        }
        if (!saved) {
            this._setMessage("#tournament-join-message", "Ce tournoi enregistré est introuvable.");
            return;
        }
        this.tournament = Tournoi.fromJSON(saved);
        const user = this.auth.getUser();
        this.isHost = Boolean(user && this.tournament.hostId === user.id);
        this._render();
    }

    _readInviteParameters() {
        const params = new URLSearchParams(window.location.search);
        if (params.get("view") !== "tournaments" && params.get("view") !== "tournament") {
            return;
        }
        const code = params.get("code");
        const hostPeerId = params.get("host");
        if (code) {
            this.container.querySelector("#tournament-join-code").value = code.toUpperCase();
        }
        if (hostPeerId) {
            this.container.querySelector("#tournament-join-host").value = hostPeerId;
        }
        if (code && hostPeerId) {
            this._setMessage("#tournament-join-message", "Invitation détectée. Confirmez pour rejoindre le tournoi.");
        }
    }

    _parseInvite(value) {
        const trimmed = value.trim();
        if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith("?")) {
            return { code: trimmed.toUpperCase(), hostPeerId: "" };
        }
        const inviteUrl = new URL(trimmed, window.location.origin);
        return {
            code: String(inviteUrl.searchParams.get("code") || "").toUpperCase(),
            hostPeerId: String(inviteUrl.searchParams.get("host") || "")
        };
    }

    _createInviteLink() {
        if (!this.tournament) {
            throw new Error("Aucun tournoi à partager.");
        }
        const inviteUrl = new URL(window.location.href);
        inviteUrl.search = "";
        inviteUrl.hash = "";
        inviteUrl.searchParams.set("view", "tournaments");
        inviteUrl.searchParams.set("code", this.tournament.code);
        inviteUrl.searchParams.set("host", this.tournament.hostPeerId);
        return inviteUrl.toString();
    }

    async _copyText(text, confirmation) {
        if (!text) {
            this._setMessage("#tournament-lobby-message", "Aucun tournoi à copier.");
            return;
        }
        try {
            try {
                await navigator.clipboard.writeText(text);
            } catch {
                this._copyTextWithFallback(text);
            }
            const status = this.container.querySelector("#tournament-copy-status");
            status.textContent = confirmation;
            window.clearTimeout(this.copyFeedbackTimer);
            this.copyFeedbackTimer = window.setTimeout(() => {
                status.textContent = "";
            }, 2000);
        } catch (error) {
            console.error("Unable to copy tournament invitation.", error);
            this._setMessage("#tournament-lobby-message", this._getErrorMessage(error, "Impossible de copier l'invitation."));
        }
    }

    _copyTextWithFallback(text) {
        const input = document.createElement("textarea");
        input.value = text;
        input.setAttribute("readonly", "");
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();

        const copied = document.execCommand("copy");
        input.remove();
        if (!copied) {
            throw new Error("Le navigateur n'a pas autorisé la copie.");
        }
    }

    async _hashPin(pin) {
        if (!window.crypto || !window.crypto.subtle) {
            throw new Error("Le navigateur doit prendre en charge le chiffrement sécurisé pour utiliser un PIN.");
        }
        const data = new TextEncoder().encode(pin);
        const digest = await window.crypto.subtle.digest("SHA-256", data);
        const bytes = new Uint8Array(digest);
        let hash = "";
        for (let index = 0; index < bytes.length; index++) {
            const byteAsHex = bytes[index].toString(16).padStart(2, "0");
            hash += byteAsHex;
        }
        return hash;
    }

    _saveTournament() {
        if (!this.tournament) {
            return;
        }
        const tournaments = this.storage.getTournaments();
        let index = -1;
        for (let itemIndex = 0; itemIndex < tournaments.length; itemIndex++) {
            if (tournaments[itemIndex].code === this.tournament.code) {
                index = itemIndex;
                break;
            }
        }
        if (index === -1) {
            tournaments.push(this.tournament.toJSON());
        } else {
            tournaments[index] = this.tournament.toJSON();
        }
        this.storage.saveTournaments(tournaments);
    }

    _updatePlayerLimitOptions() {
        const format = this.container.querySelector("#tournament-format");
        const limit = this.container.querySelector("#tournament-max-players");
        if (!format || !limit) {
            return;
        }
        let options = [4, 8, 16];
        if (format.value === Tournoi.FORMATS.ROUND_ROBIN) {
            options = [3, 4, 5, 6, 7, 8];
        }
        const previousValue = Number(limit.value);
        limit.replaceChildren();
        let keepPreviousValue = false;
        for (let index = 0; index < options.length; index++) {
            const count = options[index];
            const option = document.createElement("option");
            option.value = String(count);
            option.textContent = `${count} joueurs`;
            limit.appendChild(option);
            if (count === previousValue) {
                keepPreviousValue = true;
            }
        }
        if (keepPreviousValue) {
            limit.value = String(previousValue);
        } else {
            limit.value = String(options[0]);
        }
    }

    _updateVisibilityFields() {
        const visibility = this.container.querySelector("#tournament-visibility");
        const pinField = this.container.querySelector("#tournament-pin-field");
        let pinInput = null;
        if (pinField) {
            pinInput = pinField.querySelector("input");
        }
        if (!visibility || !pinField || !pinInput) {
            return;
        }
        const protectedAccess = visibility.value === "protected";
        pinField.hidden = !protectedAccess;
        pinInput.required = protectedAccess;
    }

    _updatePeerStatus() {
        const status = this.container.querySelector("#tournament-peer-status");
        const createButton = this.container.querySelector("#tournament-create-button");
        if (!status || !createButton) {
            return;
        }
        let peerStatusText = "P2P hors ligne";
        if (this.peerService.isConnected) {
            peerStatusText = "P2P en ligne";
        }
        status.textContent = peerStatusText;
        status.classList.toggle("is-online", this.peerService.isConnected);
        createButton.disabled = !this.peerService.isConnected;
    }

    _playerName(playerId) {
        if (!playerId) {
            return "Exempté";
        }
        for (let index = 0; index < this.tournament.participants.length; index++) {
            const player = this.tournament.participants[index];
            if (player.id === playerId) {
                return player.displayName;
            }
        }
        return "Joueur";
    }

    _formatLabel(format) {
        if (format === Tournoi.FORMATS.ROUND_ROBIN) {
            return "Round-robin";
        }
        return "Élimination directe";
    }

    _statusLabel(status) {
        const labels = {
            waiting: "En attente",
            pending: "En attente",
            "in-progress": "En cours",
            active: "En cours",
            completed: "Terminé"
        };
        return labels[status] || status;
    }

    _setMessage(selector, text) {
        const message = this.container.querySelector(selector);
        if (message) {
            message.textContent = text;
        }
    }

    _getErrorMessage(error, fallbackMessage) {
        if (error instanceof Error) {
            return error.message;
        }
        return fallbackMessage;
    }
}
