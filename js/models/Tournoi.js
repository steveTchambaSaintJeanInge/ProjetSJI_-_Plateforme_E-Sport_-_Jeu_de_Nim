export class Tournoi {
    static FORMATS = {
        SINGLE_ELIMINATION: "single-elimination",
        ROUND_ROBIN: "round-robin"
    };

    static TIME_CONTROLS = [0, 15, 30, 60];

    constructor({
        id,
        code,
        name,
        format = Tournoi.FORMATS.SINGLE_ELIMINATION,
        maxPlayers = 4,
        matchConfig = {},
        timeControl = 15,
        allowSimultaneousMatches = false,
        allowSpectators = true,
        visibility = "public",
        pinHash = null,
        hostPeerId,
        hostId = null,
        hostName = null,
        hostDisplayName = null,
        hostElo = null,
        hostAvatar = null,
        hostUser = null,
        includeHost = true,
        participants = [],
        status = "waiting",
        rounds = [],
        currentRound = 0,
        wins = {},
        championId = null,
        createdAt = new Date().toISOString(),
        completedAt = null
    } = {}) {
        const settings = Tournoi.validateConfig({
            name,
            format,
            maxPlayers,
            matchConfig,
            timeControl,
            visibility
        });

        if (typeof hostPeerId !== "string" || !hostPeerId.trim()) {
            throw new Error("A tournament host Peer ID is required.");
        }

        if (typeof code !== "string" || !/^SJI-[A-Z0-9]{4}$/.test(code)) {
            throw new Error("Tournament code must use the format SJI-XXXX.");
        }

        this.id = code;
        if (id) {
            this.id = id;
        }
        this.code = code;
        this.name = settings.name;
        this.format = settings.format;
        this.maxPlayers = settings.maxPlayers;
        this.matchConfig = settings.matchConfig;
        this.timeControl = settings.timeControl;
        this.allowSimultaneousMatches = Boolean(allowSimultaneousMatches);
        this.allowSpectators = Boolean(allowSpectators);
        this.visibility = settings.visibility;
        this.pinHash = pinHash;
        this.hostPeerId = hostPeerId.trim();
        const firstParticipant = participants[0] || null;

        this.hostId = null;
        if (firstParticipant && firstParticipant.id) {
            this.hostId = firstParticipant.id;
        }
        if (hostId) {
            this.hostId = hostId;
        }
        if (hostUser && hostUser.id) {
            this.hostId = hostUser.id;
        }

        this.hostName = "Organisateur";
        if (firstParticipant && firstParticipant.name) {
            this.hostName = firstParticipant.name;
        }
        if (hostName) {
            this.hostName = hostName;
        }
        if (hostUser && hostUser.name) {
            this.hostName = hostUser.name;
        }

        this.hostDisplayName = this.hostName;
        if (hostDisplayName) {
            this.hostDisplayName = hostDisplayName;
        }
        if (hostUser && hostUser.displayName) {
            this.hostDisplayName = hostUser.displayName;
        }

        this.hostElo = 1200;
        if (firstParticipant && firstParticipant.elo !== undefined && firstParticipant.elo !== null) {
            this.hostElo = Number(firstParticipant.elo);
        }
        if (hostElo !== undefined && hostElo !== null) {
            this.hostElo = Number(hostElo);
        }
        if (hostUser && hostUser.elo !== undefined && hostUser.elo !== null) {
            this.hostElo = Number(hostUser.elo);
        }

        this.hostAvatar = "falcon";
        if (firstParticipant && firstParticipant.avatar) {
            this.hostAvatar = firstParticipant.avatar;
        }
        if (hostAvatar) {
            this.hostAvatar = hostAvatar;
        }
        if (hostUser && hostUser.avatar) {
            this.hostAvatar = hostUser.avatar;
        }

        this.participants = [];
        for (let index = 0; index < participants.length; index++) {
            const participant = participants[index];
            this.participants.push(this._copyParticipant(participant));
        }

        if (this.participants.length === 0 && hostUser && includeHost === true) {
            this.participants.push(this._makeParticipant(hostUser, hostPeerId, true));
        }
        if (this.participants.length > this.maxPlayers) {
            throw new Error("Tournament participants cannot exceed the player limit.");
        }

        this.status = status;
        this.rounds = [];
        for (let roundIndex = 0; roundIndex < rounds.length; roundIndex++) {
            const savedRound = rounds[roundIndex];
            const copiedMatches = [];
            for (let matchIndex = 0; matchIndex < savedRound.matches.length; matchIndex++) {
                const savedMatch = savedRound.matches[matchIndex];
                copiedMatches.push({
                    id: savedMatch.id,
                    number: savedMatch.number,
                    player1Id: savedMatch.player1Id,
                    player2Id: savedMatch.player2Id,
                    status: savedMatch.status,
                    winnerId: savedMatch.winnerId,
                    loserId: savedMatch.loserId,
                    isBye: savedMatch.isBye
                });
            }
            this.rounds.push({
                number: Number(savedRound.number),
                matches: copiedMatches
            });
        }
        this.currentRound = Number(currentRound);
        this.wins = {};
        const savedPlayerIds = Object.keys(wins);
        for (let index = 0; index < savedPlayerIds.length; index++) {
            const playerId = savedPlayerIds[index];
            this.wins[playerId] = wins[playerId];
        }
        this.championId = championId;
        this.createdAt = createdAt;
        this.completedAt = completedAt;
    }

    static validateConfig({
        name,
        format = Tournoi.FORMATS.SINGLE_ELIMINATION,
        maxPlayers = 4,
        matchConfig = {},
        timeControl = 15,
        visibility = "public"
    } = {}) {
        let cleanName = "";
        if (name) {
            cleanName = String(name).trim();
        }
        if (cleanName.length === 0 || cleanName.length > 50) {
            throw new Error("Tournament name must contain 1 to 50 characters.");
        }

        const isSingleElimination = format === Tournoi.FORMATS.SINGLE_ELIMINATION;
        const isRoundRobin = format === Tournoi.FORMATS.ROUND_ROBIN;
        if (!isSingleElimination && !isRoundRobin) {
            throw new Error("Choose single elimination or round-robin format.");
        }

        const capacity = Number(maxPlayers);
        let validCapacity = false;
        if (isSingleElimination) {
            if (capacity === 4 || capacity === 8 || capacity === 16) {
                validCapacity = true;
            }
        } else if (Number.isInteger(capacity) && capacity >= 3 && capacity <= 8) {
            validCapacity = true;
        }
        if (!validCapacity) {
            throw new Error("Player count is not valid for this tournament format.");
        }

        let heaps = [1, 3, 5, 7];
        if (Array.isArray(matchConfig.heaps)) {
            heaps = [];
            for (let index = 0; index < matchConfig.heaps.length; index++) {
                heaps.push(Number(matchConfig.heaps[index]));
            }
        }
        if (heaps.length === 0) {
            throw new Error("Each Nim heap must contain at least one matchstick.");
        }

        let totalMatches = 0;
        for (let index = 0; index < heaps.length; index++) {
            const heap = heaps[index];
            if (!Number.isInteger(heap) || heap < 1) {
                throw new Error("Each Nim heap must contain at least one matchstick.");
            }
            totalMatches += heap;
        }

        let maxTake = 3;
        if (matchConfig.maxTake !== undefined && matchConfig.maxTake !== null) {
            maxTake = Number(matchConfig.maxTake);
        }
        if (!Number.isInteger(maxTake) || maxTake < 1 || maxTake >= totalMatches) {
            throw new Error("Maximum take must be at least one and less than the starting match count.");
        }

        let rule = "normal";
        if (matchConfig.rule) {
            rule = matchConfig.rule;
        }
        if (rule !== "normal" && rule !== "misere") {
            throw new Error("Choose normal or misère Nim rules.");
        }

        const timer = Number(timeControl);
        let validTimer = false;
        for (let index = 0; index < Tournoi.TIME_CONTROLS.length; index++) {
            if (Tournoi.TIME_CONTROLS[index] === timer) {
                validTimer = true;
                break;
            }
        }
        if (!validTimer) {
            throw new Error("Choose no timer, 15, 30, or 60 seconds per turn.");
        }

        if (visibility !== "public" && visibility !== "protected") {
            throw new Error("Tournament visibility must be public or protected.");
        }

        return {
            name: cleanName,
            format,
            maxPlayers: capacity,
            matchConfig: { heaps, maxTake, rule },
            timeControl: timer,
            visibility
        };
    }

    static generateCode(existingCodes = []) {
        const usedCodes = new Set();
        for (let index = 0; index < existingCodes.length; index++) {
            usedCodes.add(existingCodes[index]);
        }
        const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        const randomValues = new Uint8Array(4);

        for (let attempt = 0; attempt < 100; attempt++) {
            crypto.getRandomValues(randomValues);
            let suffix = "";
            for (let index = 0; index < randomValues.length; index++) {
                const alphabetIndex = randomValues[index] % alphabet.length;
                suffix += alphabet.charAt(alphabetIndex);
            }
            const code = "SJI-" + suffix;
            if (!usedCodes.has(code)) {
                return code;
            }
        }
        throw new Error("Unable to generate a unique tournament code.");
    }

    static fromJSON(data) {
        if (!data || typeof data !== "object") {
            throw new Error("Tournament data must be an object.");
        }
        return new Tournoi(data);
    }

    _copyParticipant(participant) {
        const copiedParticipant = {
            id: String(participant.id),
            peerId: String(participant.peerId),
            name: String(participant.name),
            displayName: String(participant.displayName || participant.name),
            elo: 1200,
            avatar: "falcon",
            isHost: Boolean(participant.isHost),
            connected: true
        };

        if (participant.elo !== undefined && participant.elo !== null) {
            copiedParticipant.elo = Number(participant.elo);
        }
        if (participant.avatar) {
            copiedParticipant.avatar = String(participant.avatar);
        }
        if (participant.connected === false) {
            copiedParticipant.connected = false;
        }
        return copiedParticipant;
    }

    _makeParticipant(user, peerId, isHost = false) {
        if (!user || !user.id || !peerId) {
            throw new Error("Tournament participants need a user ID and Peer ID.");
        }

        let playerName = "Joueur";
        if (user.name) {
            playerName = String(user.name);
        } else if (user.displayName) {
            playerName = String(user.displayName);
        }

        let displayName = playerName;
        if (user.displayName) {
            displayName = String(user.displayName);
        }

        let elo = 1200;
        if (user.elo !== undefined && user.elo !== null) {
            elo = Number(user.elo);
        }

        let avatar = "falcon";
        if (user.avatar) {
            avatar = String(user.avatar);
        }

        return {
            id: String(user.id),
            peerId: String(peerId),
            name: playerName,
            displayName,
            elo,
            avatar,
            isHost,
            connected: true
        };
    }

    addParticipant(user, peerId) {
        if (this.status !== "waiting") {
            throw new Error("Players can only join a tournament lobby.");
        }

        const participant = this._makeParticipant(user, peerId);
        let existing = null;
        for (let index = 0; index < this.participants.length; index++) {
            if (this.participants[index].id === participant.id) {
                existing = this.participants[index];
                break;
            }
        }
        if (existing) {
            existing.peerId = participant.peerId;
            existing.connected = true;
            return existing;
        }
        if (this.participants.length >= this.maxPlayers) {
            throw new Error("This tournament is full.");
        }

        this.participants.push(participant);
        this.wins[participant.id] = 0;
        return participant;
    }

    start() {
        if (this.status !== "waiting") {
            throw new Error("This tournament has already started.");
        }
        if (this.participants.length < 2) {
            throw new Error("At least two players are required to start.");
        }

        this.status = "active";
        this.wins = {};
        for (let index = 0; index < this.participants.length; index++) {
            const player = this.participants[index];
            this.wins[player.id] = 0;
        }
        this.currentRound = 0;
        this.rounds = [];
        if (this.format === Tournoi.FORMATS.SINGLE_ELIMINATION) {
            const firstRound = this._createEliminationRound(this.participants, 1);
            this.rounds.push(firstRound);
        } else {
            this.rounds = this._createRoundRobinRounds();
        }

        if (this.rounds.length === 0) {
            throw new Error("Unable to create tournament pairings.");
        }
        this._advanceCompletedRounds();
        return this.getCurrentRound();
    }

    getCurrentRound() {
        if (this.currentRound < 0 || this.currentRound >= this.rounds.length) {
            return null;
        }
        return this.rounds[this.currentRound];
    }

    getMatchesReadyToStart() {
        const round = this.getCurrentRound();
        if (!round || this.status !== "active") {
            return [];
        }

        const pendingMatches = [];
        let matchInProgress = false;
        for (let index = 0; index < round.matches.length; index++) {
            const match = round.matches[index];
            if (match.status === "pending") {
                pendingMatches.push(match);
            }
            if (match.status === "in-progress") {
                matchInProgress = true;
            }
        }

        if (this.allowSimultaneousMatches) {
            return pendingMatches;
        }
        if (matchInProgress) {
            return [];
        }
        if (pendingMatches.length === 0) {
            return [];
        }
        return [pendingMatches[0]];
    }

    startMatch(matchId) {
        const round = this.getCurrentRound();
        if (!round) {
            throw new Error("There is no current tournament round.");
        }

        let match = null;
        let matchInProgress = false;
        for (let index = 0; index < round.matches.length; index++) {
            const currentMatch = round.matches[index];
            if (currentMatch.id === matchId) {
                match = currentMatch;
            }
            if (currentMatch.status === "in-progress") {
                matchInProgress = true;
            }
        }

        if (!match || match.status !== "pending") {
            throw new Error("This match is not ready to start.");
        }
        if (!this.allowSimultaneousMatches && matchInProgress) {
            throw new Error("Finish the current match before starting another.");
        }
        match.status = "in-progress";
        return match;
    }

    completeMatch(matchId, winnerId) {
        const round = this.getCurrentRound();
        if (!round) {
            throw new Error("There is no current tournament round.");
        }

        let match = null;
        for (let index = 0; index < round.matches.length; index++) {
            if (round.matches[index].id === matchId) {
                match = round.matches[index];
                break;
            }
        }

        if (!match || (match.status !== "pending" && match.status !== "in-progress")) {
            throw new Error("This match is not awaiting a result.");
        }
        if (winnerId !== match.player1Id && winnerId !== match.player2Id) {
            throw new Error("The winner must be one of the players in this match.");
        }

        match.status = "completed";
        match.winnerId = winnerId;
        if (winnerId === match.player1Id) {
            match.loserId = match.player2Id;
        } else {
            match.loserId = match.player1Id;
        }
        this.wins[winnerId] = (this.wins[winnerId] || 0) + 1;
        this._advanceCompletedRounds();
        return match;
    }

    _createEliminationRound(players, number) {
        const seeded = [];
        for (let index = 0; index < players.length; index++) {
            seeded.push(players[index]);
        }
        seeded.sort((firstPlayer, secondPlayer) => {
            if (firstPlayer.elo !== secondPlayer.elo) {
                return secondPlayer.elo - firstPlayer.elo;
            }
            return firstPlayer.name.localeCompare(secondPlayer.name);
        });

        let bracketSize = 1;
        while (bracketSize < seeded.length) {
            bracketSize *= 2;
        }
        const byeCount = bracketSize - seeded.length;
        const matches = [];

        for (let index = 0; index < byeCount; index++) {
            matches.push({
                id: `round-${number}-match-${matches.length + 1}`,
                number: matches.length + 1,
                player1Id: seeded[index].id,
                player2Id: null,
                status: "completed",
                winnerId: seeded[index].id,
                loserId: null,
                isBye: true
            });
        }

        const remaining = seeded.slice(byeCount);
        for (let index = 0; index < remaining.length; index += 2) {
            const firstPlayer = remaining[index];
            const secondPlayer = remaining[index + 1];
            matches.push({
                id: `round-${number}-match-${matches.length + 1}`,
                number: matches.length + 1,
                player1Id: firstPlayer.id,
                player2Id: secondPlayer.id,
                status: "pending",
                winnerId: null,
                loserId: null,
                isBye: false
            });
        }
        return { number, matches };
    }

    _createRoundRobinRounds() {
        const playerIds = [];
        for (let index = 0; index < this.participants.length; index++) {
            playerIds.push(this.participants[index].id);
        }
        if (playerIds.length % 2 === 1) {
            playerIds.push(null);
        }

        const rounds = [];
        const rotation = [];
        for (let index = 0; index < playerIds.length; index++) {
            rotation.push(playerIds[index]);
        }
        const roundCount = rotation.length - 1;
        const matchesPerRound = rotation.length / 2;

        for (let roundIndex = 0; roundIndex < roundCount; roundIndex++) {
            const matches = [];
            for (let index = 0; index < matchesPerRound; index++) {
                const player1Id = rotation[index];
                const player2Id = rotation[rotation.length - 1 - index];
                if (player1Id !== null && player2Id !== null) {
                    matches.push({
                        id: `round-${roundIndex + 1}-match-${matches.length + 1}`,
                        number: matches.length + 1,
                        player1Id,
                        player2Id,
                        status: "pending",
                        winnerId: null,
                        loserId: null,
                        isBye: false
                    });
                }
            }
            rounds.push({ number: roundIndex + 1, matches });

            // Keep the first player fixed and move the last player into the second slot.
            const lastPlayer = rotation[rotation.length - 1];
            for (let index = rotation.length - 1; index > 1; index--) {
                rotation[index] = rotation[index - 1];
            }
            rotation[1] = lastPlayer;
        }
        return rounds;
    }

    _advanceCompletedRounds() {
        while (this.status === "active") {
            const round = this.getCurrentRound();
            if (!round) {
                return;
            }

            let allMatchesCompleted = true;
            for (let index = 0; index < round.matches.length; index++) {
                if (round.matches[index].status !== "completed") {
                    allMatchesCompleted = false;
                    break;
                }
            }
            if (!allMatchesCompleted) {
                return;
            }

            if (this.format === Tournoi.FORMATS.ROUND_ROBIN) {
                if (this.currentRound + 1 < this.rounds.length) {
                    this.currentRound += 1;
                    continue;
                }
                const rankedPlayers = [];
                for (let index = 0; index < this.participants.length; index++) {
                    rankedPlayers.push(this.participants[index]);
                }
                rankedPlayers.sort((firstPlayer, secondPlayer) => {
                    const firstWins = this.wins[firstPlayer.id] || 0;
                    const secondWins = this.wins[secondPlayer.id] || 0;
                    if (firstWins !== secondWins) {
                        return secondWins - firstWins;
                    }
                    return secondPlayer.elo - firstPlayer.elo;
                });
                let championId = null;
                if (rankedPlayers.length > 0) {
                    championId = rankedPlayers[0].id;
                }
                this._finish(championId);
                return;
            }

            const winners = [];
            for (let matchIndex = 0; matchIndex < round.matches.length; matchIndex++) {
                const winnerId = round.matches[matchIndex].winnerId;
                for (let playerIndex = 0; playerIndex < this.participants.length; playerIndex++) {
                    const player = this.participants[playerIndex];
                    if (player.id === winnerId) {
                        winners.push(player);
                        break;
                    }
                }
            }

            if (winners.length <= 1) {
                let championId = null;
                if (winners.length === 1) {
                    championId = winners[0].id;
                }
                this._finish(championId);
                return;
            }

            this.currentRound += 1;
            this.rounds.push(this._createEliminationRound(winners, round.number + 1));
        }
    }

    _finish(championId) {
        this.status = "completed";
        this.championId = championId;
        this.completedAt = new Date().toISOString();
    }

    toJSON() {
        const copiedHeaps = [];
        for (let index = 0; index < this.matchConfig.heaps.length; index++) {
            copiedHeaps.push(this.matchConfig.heaps[index]);
        }

        const copiedParticipants = [];
        for (let index = 0; index < this.participants.length; index++) {
            const participant = this.participants[index];
            copiedParticipants.push({
                id: participant.id,
                peerId: participant.peerId,
                name: participant.name,
                displayName: participant.displayName,
                elo: participant.elo,
                avatar: participant.avatar,
                isHost: participant.isHost,
                connected: participant.connected
            });
        }

        const copiedRounds = [];
        for (let roundIndex = 0; roundIndex < this.rounds.length; roundIndex++) {
            const round = this.rounds[roundIndex];
            const copiedMatches = [];
            for (let matchIndex = 0; matchIndex < round.matches.length; matchIndex++) {
                const match = round.matches[matchIndex];
                copiedMatches.push({
                    id: match.id,
                    number: match.number,
                    player1Id: match.player1Id,
                    player2Id: match.player2Id,
                    status: match.status,
                    winnerId: match.winnerId,
                    loserId: match.loserId,
                    isBye: match.isBye
                });
            }
            copiedRounds.push({
                number: round.number,
                matches: copiedMatches
            });
        }

        const copiedWins = {};
        const playerIds = Object.keys(this.wins);
        for (let index = 0; index < playerIds.length; index++) {
            const playerId = playerIds[index];
            copiedWins[playerId] = this.wins[playerId];
        }

        return {
            id: this.id,
            code: this.code,
            name: this.name,
            format: this.format,
            maxPlayers: this.maxPlayers,
            matchConfig: {
                heaps: copiedHeaps,
                maxTake: this.matchConfig.maxTake,
                rule: this.matchConfig.rule
            },
            timeControl: this.timeControl,
            allowSimultaneousMatches: this.allowSimultaneousMatches,
            allowSpectators: this.allowSpectators,
            visibility: this.visibility,
            pinHash: this.pinHash,
            hostPeerId: this.hostPeerId,
            hostId: this.hostId,
            hostName: this.hostName,
            hostDisplayName: this.hostDisplayName,
            hostElo: this.hostElo,
            hostAvatar: this.hostAvatar,
            participants: copiedParticipants,
            status: this.status,
            rounds: copiedRounds,
            currentRound: this.currentRound,
            wins: copiedWins,
            championId: this.championId,
            createdAt: this.createdAt,
            completedAt: this.completedAt
        };
    }
}
