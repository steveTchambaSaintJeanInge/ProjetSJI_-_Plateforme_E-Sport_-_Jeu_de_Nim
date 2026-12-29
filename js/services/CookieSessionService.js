import { Utilisateur } from "../models/Utilisateur.js";
import { StorageService } from "./StorageService.js";

//ici ont vas design le authentication logic du jeu (document.cookie + sessionStorage + comptes)
export class CookieSessionService extends EventTarget {
    static SESSION_KEY = "nim_p2p_active_session";
    static COOKIE_NAME = "nim_p2p_remember_cookie";

    constructor({ cookieDays = 30, storage = new StorageService() } = {}) {
        super();
        this.cookieDays = cookieDays;
        this.storage = storage;
        this.currentUser = null;
        this._seedDefaultsIfEmpty();
        this._restoreSession();
    }

    getProfiles() {
        return this.storage.getProfiles();
    }

    _fallbackHash(pin) {
        let startSeedValue_or_hashing_value = 2166136261; //a large base number

        //loop through each xter- of the pin
        for (let i = 0; i < pin.length; i++) {
            const charCode = pin.charCodeAt(i); //the code for a specific character

            //mix the character code into the hash and multiply with a prime number
            startSeedValue_or_hashing_value = startSeedValue_or_hashing_value ^ charCode;
            startSeedValue_or_hashing_value = Math.imul(startSeedValue_or_hashing_value, 16777619);
        }

        //now making sure the final answer is positive
        if (startSeedValue_or_hashing_value < 0) {
            startSeedValue_or_hashing_value = startSeedValue_or_hashing_value + 4294967296;
        }

        //conver to hexadecimal with suffix "fb_"
        const hexString = startSeedValue_or_hashing_value.toString(16);
        const hexStringWithPrefix = "fb_" + hexString;

        return hexStringWithPrefix;
    }

    async _hashPin(pin) {
        //check if website is secure and supports crypto (the standard built-in SHA-256 cryptography)
        const hasCrypto = Boolean(window.crypto && window.crypto.subtle);
        const isSecure = window.isSecureContext;

        if (hasCrypto && isSecure) {
            //add prefix "nim:" to pin and convert to raw bytes
            const textToHash = "nim:" + pin;
            const encoder = new TextEncoder();
            const encodedData = encoder.encode(textToHash);

            //generate the SHA-256 hash and returns it (an array buffer of raw bytes)
            const hashBuffer = await crypto.subtle.digest("SHA-256", encodedData);

            //convert to readable data
            const byteArray = new Uint8Array(hashBuffer);

            //convert each byte to a 2-character hexadecimal string
            let hexHash = "";

            for (let i = 0; i < byteArray.length; i++) {
                let hexByte = byteArray[i].toString(16);

                //ensure single-digit hex numbers have a leading zero
                if (hexByte.length < 2) {
                    hexByte = "0" + hexByte;
                }

                hexHash = hexHash + hexByte;
            }

            return hexHash;
        } else {
            //fall on home made crypto since not available
            return this._fallbackHash(pin);
        }
    }

    _setCookie(name, value, days) {
        //convert the days to seconds
        const secondsPerDay = 86400;
        const maxAge = days * secondsPerDay;

        //encode the name such that special xters- don't break the cookie
        const safeName = encodeURIComponent(name);
        const safeValue = encodeURIComponent(value);

        //build the base cookie string
        let cookieString = safeName + "=" + safeValue;

        cookieString = cookieString + "; Max-Age=" + maxAge;
        cookieString = cookieString + "; Path=/";
        cookieString = cookieString + "; SameSite=Lax";

        //add the 'Secure' flag if site is running over https
        if (location.protocol === "https:") {
            cookieString = cookieString + "; Secure";
        }

        //now we save the created cookie in the browser
        document.cookie = cookieString;
    }

    _getCookie(name) {
        //if no cookie, return just null
        if (!document.cookie) {
            return null;
        }

        //encode cookie name and we add "=" to match how cookies are stored
        const safeName = encodeURIComponent(name);
        const prefix = safeName + "=";

        //split cookie string intoarray of individual "name=value" strings
        const cookieList = document.cookie.split("; ");

        //loopthrough each cookie one by one
        for (let i = 0; i < cookieList.length; i++) {
            const currentCookie = cookieList[i];

            //does cookie starts with name we are looking for
            if (currentCookie.startsWith(prefix)) {
                const encodeValue = currentCookie.slice(prefix.length);
                return decodeURIComponent(encodeValue);
            }
        }

        //if the loop finishes without findinga match, return null
        return null;
    }

    _deleteCookie(name) {
        //encode the cooki name to match how it was saved
        const safeName = encodeURIComponent(name);

        //Build a cookie string with an empty value and Max-Age=0 to expire it immediately
        let cookieString = safeName + "=";
        cookieString = cookieString + "; Max-Age=0";
        cookieString = cookieString + "; Path=/";
        cookieString = cookieString + "; SameSite=Lax";

        //overwrite cookie in browser for it to get deleted
        document.cookie = cookieString;
    }

    _emit(type, detail) {
        //creat a standard object to handle custom event data
        const eventOptions = {
            detail: detail
        };

        //Create a new CustomEvent with the event name (type) and data
        const event = new CustomEvent(type, eventOptions);

        //Broadcast the event so other parts of your app can listen for it
        this.dispatchEvent(event);
    }

    getUser() {
        //if nobody is logged in, return null
        if (!(this.currentUser)) {
            return null;
        }

        return new Utilisateur(this.currentUser).toPublicJSON();
    }

    logout() {
        //reset current user in memory
        this.currentUser = null;

        //cleanUp localStorage, sessionStorage, and the session cookie
        this.storage.clearActivePlayer();
        sessionStorage.removeItem(CookieSessionService.SESSION_KEY);
        this._deleteCookie(CookieSessionService.COOKIE_NAME);

        //notify the app that the user logged out
        this._emit("auth:logout", null);
    }

    _seedDefaultsIfEmpty() {
        // check if profiles already exist
        const existingProfiles = this.storage.getProfiles();
        if (existingProfiles.length > 0) {
            return;
        }

        //defining default accounts
        const defaultAccounts = [
            { id: "player_1", name: "TchambaMSK", displayName: "TchambaMSK (Lead)", avatar: "falcon", pin: "0000", elo: 1200 },
            { id: "player_2", name: "Kyang Nicolas", displayName: "Kyang Nicolas", avatar: "owl", pin: "4321", elo: 2560 },
            { id: "player_3", name: "Baak", displayName: "Baak", avatar: "challenger", pin: "1185", elo: 1185 }
        ];

        const profilesToSave = [];

        //hashing each default PIN and build the profile objects
        for (let i = 0; i < defaultAccounts.length; i++) {
            const account = defaultAccounts[i];
            const hashedPin = this._fallbackHash(account.pin);

            const profile = new Utilisateur({
                id: account.id,
                name: account.name,
                displayName: account.displayName,
                avatar: account.avatar,
                elo: account.elo ?? Utilisateur.DEFAULT_ELO,
                pinHash: hashedPin
            });

            profilesToSave.push(profile);
        }

        //save initial profiles
        this.storage.saveProfiles(profilesToSave);
    }

    _restoreSession() {
        //read the session ID from the cookie first, then fall back to localStorage
        let activeId = this._getCookie(CookieSessionService.COOKIE_NAME);

        if (!activeId) {
            activeId = this.storage.getActivePlayerId();
        }

        //if an ID was found, search for the matching profile
        if (activeId) {
            const profiles = this.storage.getProfiles();

            for (let i = 0; i < profiles.length; i++) {
                const profile = profiles[i];

                if (profile.id === activeId || profile.name.toLowerCase() === String(activeId).toLowerCase()) {
                    this.currentUser = profile;

                    //populate sessionStorage with the user (without pinHashing)
                    const cleanUser = this.getUser();
                    sessionStorage.setItem(CookieSessionService.SESSION_KEY, JSON.stringify(cleanUser));
                    break;
                }
            }
        }

        //Emit 'auth:ready' with the restored user (or null if nobody was logged in)
        this._emit("auth:ready", this.getUser());
    }

    _activateSession(profile, rememberMe) {
        //set active session in memory and storages
        this.currentUser = profile;
        const cleanUser = this.getUser();

        this.storage.saveActivePlayer(cleanUser);
        sessionStorage.setItem(CookieSessionService.SESSION_KEY, JSON.stringify(cleanUser));

        if (rememberMe) {
            this._setCookie(CookieSessionService.COOKIE_NAME, profile.id, this.cookieDays);
        } else {
            this._deleteCookie(CookieSessionService.COOKIE_NAME);
        }

        return cleanUser;
    }

    async register({ name, displayName, avatar = "falcon", pin, rememberMe = true }) {
        const cleanName = String(name || "").trim();
        const cleanPin = String(pin || "").trim();

        if (!cleanName) {
            throw new Error("Player name is required.");
        }

        if (!/^\d{4}$/.test(cleanPin)) {
            throw new Error("PIN must be exactly 4 digits.");
        }

        //check if playyer is already taken
        const profiles = this.storage.getProfiles();
        for (let i = 0; i < profiles.length; i++) {
            if (profiles[i].name.toLowerCase() === cleanName.toLowerCase()) {
                throw new Error("This player is already taken");
            }
        }

        //hash the pin and build the new profile
        const hashedPin = await this._hashPin(cleanPin);
        let finalDisplayName = cleanName;

        if (displayName && String(displayName).trim()) {
            finalDisplayName = String(displayName).trim();
        }

        const newProfile = new Utilisateur({
            id: "player_" + Date.now(),
            name: cleanName,
            displayName: finalDisplayName,
            avatar: avatar,
            elo: Utilisateur.DEFAULT_ELO,
            pinHash: hashedPin
        });

        //save updated profiles list to local storage
        profiles.push(newProfile);
        this.storage.saveProfiles(profiles);

        //set active session
        const cleanUser = this._activateSession(newProfile, rememberMe);

        this._emit("auth:login", cleanUser);
        return cleanUser;
    }

    async login({ name, pin, rememberMe = true } = {}) {
        const cleanName = String(name || "").trim();
        const cleanPin = String(pin || "").trim();
        const profiles = this.storage.getProfiles();
        let foundProfile = null;

        //find matching profile
        for (let i = 0; i < profiles.length; i++) {
            if (profiles[i].name.toLowerCase() === cleanName.toLowerCase()) {
                foundProfile = profiles[i];
                break;
            }
        }

        if (!foundProfile) {
            throw new Error("Player not found.");
        }

        //verify PIN against either fallback hash or SHA-256 hash
        let isValid = false;
        if (foundProfile.pinHash.startsWith("fb_")) {
            const fallbackInput = this._fallbackHash(cleanPin);
            if (fallbackInput === foundProfile.pinHash) {
                isValid = true;
            }
        } else {
            const shaInput = await this._hashPin(cleanPin);
            if (shaInput === foundProfile.pinHash) {
                isValid = true;
            }
        }

        if (!isValid) {
            throw new Error("Invalid PIN.");
        }

        //persist session across storage and cookie
        const cleanUser = this._activateSession(foundProfile, rememberMe);

        this._emit("auth:login", cleanUser);
        return cleanUser;
    }
}