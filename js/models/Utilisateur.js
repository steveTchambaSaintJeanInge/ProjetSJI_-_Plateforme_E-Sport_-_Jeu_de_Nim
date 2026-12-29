//ici ont vas design le modele Utilisateur du jeu
export class Utilisateur {
    static DEFAULT_ELO = 1200; //dafault points

    constructor({ id, name, displayName, avatar = "falcon", elo = Utilisateur.DEFAULT_ELO, pinHash = null, stats = null } = {}) {
        this.id = id;
        this.name = name;
        this.displayName = displayName || name;
        this.avatar = avatar;
        this.elo = elo;
        this.pinHash = pinHash;
        this.stats = stats ? {
            wins: stats.wins || 0,
            losses: stats.losses || 0,
            draws: stats.draws || 0,
            gamesPlayed: stats.gamesPlayed || 0
        } : {
            wins: 0,
            losses: 0,
            draws: 0,
            gamesPlayed: 0
        };
    }

    toPublicJSON() {
        //clean copy of user but without pinHash
        const cleanUser = {};
        const keys = Object.keys(this);

        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];

            //copy every property except pinHash
            if (key === "pinHash") {
                continue;
            }

            if (key === "stats" && this.stats) {
                cleanUser.stats = {
                    wins: this.stats.wins,
                    losses: this.stats.losses,
                    draws: this.stats.draws,
                    gamesPlayed: this.stats.gamesPlayed
                };
            } else {
                cleanUser[key] = this[key];
            }
        }

        return cleanUser;
    }
}