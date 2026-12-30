//ici ont vas gerer la persistance localStorage
export class StorageService {
    static PROFILES_KEY = "nim_p2p_profiles_v1";
    static ACTIVE_PLAYER_KEY = "nim_p2p_active_player";
    static TOURNAMENTS_KEY = "nim_p2p_tournaments_v1";

    getProfiles() {
        try {
            //obtain raw text from localStorage
            const data = localStorage.getItem(StorageService.PROFILES_KEY);

            //if nothing saved yet, return empty array
            if (!data) {
                return [];
            }

            //make it readable by JS
            const parsed = JSON.parse(data);

            //make sure result is an array
            if (Array.isArray(parsed)) {
                return parsed;
            } else {
                return [];
            }
        } catch (error) {
            //If JSON.parse fails due to broken data, return an empty array
            return [];
        }
    }

    saveProfiles(profiles) {
        //save updated profiles list to local storage
        localStorage.setItem(StorageService.PROFILES_KEY, JSON.stringify(profiles));
    }

    getActivePlayerId() {
        const rawActive = localStorage.getItem(StorageService.ACTIVE_PLAYER_KEY);
        if (!rawActive) {
            return null;
        }
        try {
            const parsed = JSON.parse(rawActive);
            return parsed.id || parsed.name;
        } catch (error) {
            return rawActive;
        }
    }

    saveActivePlayer(cleanUser) {
        localStorage.setItem(StorageService.ACTIVE_PLAYER_KEY, JSON.stringify(cleanUser));
    }

    clearActivePlayer() {
        localStorage.removeItem(StorageService.ACTIVE_PLAYER_KEY);
    }

    getTournaments() {
        const data = localStorage.getItem(StorageService.TOURNAMENTS_KEY);
        if (!data) {
            return [];
        }

        const parsed = JSON.parse(data);
        if (!Array.isArray(parsed)) {
            throw new Error("Saved tournaments must be an array.");
        }
        return parsed;
    }

    saveTournaments(tournaments) {
        if (!Array.isArray(tournaments)) {
            throw new Error("Tournaments must be saved as an array.");
        }
        localStorage.setItem(StorageService.TOURNAMENTS_KEY, JSON.stringify(tournaments));
    }
}