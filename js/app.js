import {StorageService} from "./services/StorageService.js";
import {CookieSessionService} from "./services/CookieSessionService.js"
import {AuthView} from "./ui/AuthView.js";
import {JoinSalonView} from "./joinSalonView.js";
import { ViewLoader } from "./services/ViewLoader.js";
import { PeerService } from "./services/PeerService.js";
import { ArenaView } from "./ui/ArenaView.js";
import { TournamentView } from "./ui/TournamentView.js";

//home popUps
import { initArcadeMode } from "./arcadeMode.js";
import { initSalonPopUp } from "./salonPopUp.js";

//salon generation
import { Salon } from "./models/Salon.js";

class NimApp {
    constructor(){
        this.storage = new StorageService();
        this.auth = new CookieSessionService({
            cookieDays: 30,
            storage: this.storage
        });
        this.authView = null;
        this.viewLoader = null;
        this.peerService = new PeerService();
        this.p2pConnected = false;
        this.p2pStartupTimer = null;
        this.p2pStartupTimeout = 5000;
        this.salons = new Map();
        this.tournamentView = null;
        this.arenaView = null;
    }

    init() {
        const self = this;
        self.viewLoader = new ViewLoader("main");
        self._bindGlobalAuthEvents();
        self._bindKeyboardShortcuts();
        self._renderPlayerInfo(self.auth.getUser());
        self._renderP2PStatus(false);

        self.peerService.addEventListener("peer:open", function (event) {
            self.p2pConnected = true;
            self._clearP2PStartupTimer();
            self._renderP2PStatus(true, event.detail.peerId);
        });

        self.peerService.addEventListener("peer:disconnected", function () {
            self.p2pConnected = false;
            self._renderP2PStatus(false);

            if (self.auth.getUser() && self.viewLoader.currentView === "home") {
                self._scheduleP2PStartupFallback();
            }
        });

        self.peerService.addEventListener("peer:close", function () {
            self.p2pConnected = false;
            self._renderP2PStatus(false);

            if (self.auth.getUser() && self.viewLoader.currentView === "home") {
                self._scheduleP2PStartupFallback();
            }
        });

        self.peerService.addEventListener("peer:error", function (event) {
            console.error("PeerJS error.", event.detail);
        });

        //if auth.html est deja present au chargement initial
        let authContainer = document.querySelector("[data_view='auth']");
        
        if(!authContainer) {
            authContainer = document;
        }

        if(authContainer.querySelector("[data_auth_login_form]")) {
            self.mountAuthView(authContainer);
        }

        document.addEventListener("view:loaded", function (event) {
            if (self.arenaView) {
                self.arenaView.destroy();
                self.arenaView = null;
            }

            if(event.detail && event.detail.viewName === "auth") {
                let targetContainer = document;

                if(event.detail.container) {
                    targetContainer = event.detail.container;
                }
                self.mountAuthView(targetContainer);
            }
            //for home if the view home is loaded, verify the below
            if (event.detail && event.detail.viewName === "home") {
                initArcadeMode(event.detail.container);
                new JoinSalonView(self.peerService, self.auth, event.detail.container).init();
                const tournamentButton = event.detail.container.querySelector("#creer_rejoindre_un_tournoi");
                if (tournamentButton) {
                    tournamentButton.addEventListener("click", function () {
                        self._navigateTo("tournaments");
                    });
                }
                //initSalonPopUp(event.detail.container);we have to initialise peerservise too to the salon pop up so as to pass the peer ID too.
                initSalonPopUp(
                    event.detail.container, 
                    self.peerService,
                    function(settings) {
                        return self._createSalon(settings);
                    }
                );
            }
            const isTournamentView = event.detail &&
                (event.detail.viewName === "tournament" || event.detail.viewName === "tournaments");
            if (isTournamentView) {
                if (!self.tournamentView) {
                    self.tournamentView = new TournamentView(event.detail.container, {
                        peerService: self.peerService,
                        auth: self.auth,
                        storage: self.storage
                    });
                }
                self.tournamentView.mount();
            }

            if (event.detail && event.detail.viewName === "arena-player") {
                self.arenaView = new ArenaView(event.detail.container, {
                    mode: "player"
                });
            }
            if (event.detail && event.detail.viewName === "arena-spectator") {
                self.arenaView = new ArenaView(event.detail.container, {
                    mode: "spectator"
                });
            }
        });

        //to connect events to navigation
        document.addEventListener("app:navigate", function (event) {
            const viewName = event.detail && event.detail.view;

            if(!viewName) {
                console.error('Received "app:navigate" without a view name.');
                return;
            }

            self._navigateTo(viewName);
        });

        document.addEventListener("nim:navigate", function (event) {
            const viewName = event.detail;
            if (typeof viewName !== "string" || viewName.length === 0) {
                console.error('Received "nim:navigate" without a view name.');
                return;
            }

            self._navigateTo(viewName);
        });

        //adding click handler for links
        const navLinks = document.querySelector("#nav_links");

        if (!navLinks) {
            throw new Error('Navigation element "#nav_links" was not found.');
        }

        navLinks.addEventListener("click", function(event) {
            const target = event.target;

            if (!(target instanceof Element)) {
                return;
            }

            const link = target.closest("a[data-view]");
            if (!link || !navLinks.contains(link)) {
                return;
            }

            event.preventDefault();
            self._navigateTo(link.dataset.view);
        });

        const currentUser = self.auth.getUser();
        const requestedView = new URLSearchParams(window.location.search).get("view");
        const inviteView = self._getTournamentInviteView(requestedView);
        if (currentUser) {
            const peerStarted = self._startP2PForUser();
            if (inviteView) {
                self._navigateTo(inviteView);
            } else if (peerStarted) {
                self._navigateTo("home");
            } else {
                self._navigateTo("replays");
            }
        } else {
            self._navigateTo("auth");
        }
    }

    _startP2PForUser() {
        try {
            this.peerService.start();
        } catch (error) {
            console.error("Unable to start PeerJS; opening replays.", error);
            this.p2pConnected = false;
            this._renderP2PStatus(false);
            this._clearP2PStartupTimer();
            return false;
        }

        if (!this.p2pConnected) {
            this._scheduleP2PStartupFallback();
        }

        return true;
    }

    _scheduleP2PStartupFallback() {
        this._clearP2PStartupTimer();
        this.p2pStartupTimer = window.setTimeout(() => {
            this.p2pStartupTimer = null;

            if (
                this.p2pConnected ||
                !this.auth.getUser() ||
                this.viewLoader.currentView !== "home"
            ) {
                return;
            }

            this._navigateTo("replays");
        }, this.p2pStartupTimeout);
    }

    _clearP2PStartupTimer() {
        if (this.p2pStartupTimer === null) {
            return;
        }

        window.clearTimeout(this.p2pStartupTimer);
        this.p2pStartupTimer = null;
    }

    _bindKeyboardShortcuts() {
        document.addEventListener("keydown", function(event) {
            if (
                !event.altKey ||
                event.shiftKey ||
                event.metaKey ||
                event.ctrlKey ||
                event.repeat ||
                event.key.toLowerCase() !== "n"
            ){
                return;
            }

            const target = event.target;
            const isEditingText = target instanceof HTMLElement && (
                target.isContentEditable ||
                target instanceof HTMLTextAreaElement ||
                target instanceof HTMLSelectElement ||
                (
                    target instanceof HTMLInputElement &&
                    !["button", "submit", "reset"].includes(target.type)
                )
            );

            if (isEditingText) {
                return;
            }

            const createSalonButton = document.querySelector("#creer_un_salon");
            if (!createSalonButton || createSalonButton.disabled) {
                return;
            }

            event.preventDefault();
            createSalonButton.click();
        });
    }

    _navigateTo(viewName) {
        // //TO BE COMMENTED AT THE END
        // const self = this;
        // let destination = "auth";
        // const currentUser = self.auth.getUser();

        // if (viewName === "auth" || currentUser) {
        //     destination = viewName;
        // }

        // self.viewLoader.load(destination).catch(function (error){
        //     console.error('Unable to load view "' + destination + '".', error);
        // });

        //TO BE DECOMMENTED AT THE END OF ALL THE WORK
        const currentUser = this.auth.getUser();
        let destination = "auth";

        if (currentUser) {
            if (
                viewName === "auth" ||
                viewName === "home" ||
                this.p2pConnected ||
                viewName === "stats" ||
                viewName === "replays" ||
                viewName === "pdfDocs" ||
                viewName === "credits" ||
                viewName === "community" ||
                viewName === "tournament" ||
                viewName === "tournaments" ||
                viewName === "arena-player" ||
                viewName === "arena-spectator"
            ) {
                destination = viewName;
            } else {
                destination = "stats";
            }
        }

        this.viewLoader.load(destination).catch(function (error) {
            console.error('Unable to load view "' + destination + '".', error);
        });
    }

    _renderPlayerInfo(user) {
        const target = document.querySelector("#player_info");

        if (!target) {
            throw new Error("NavBar element for player info wasn't found");
        }

        target.replaceChildren();
        target.hidden = !user;

        if (!user) {
            return;
        }

        let avatarSource = AuthView.PRESET_AVATARS[0].src;

        if(typeof user.avatar === "string" && user.avatar.startsWith("data:image/")) {
            avatarSource = user.avatar;
        } else {
            let preset = null;
            const avatars = AuthView.PRESET_AVATARS;

            for (let i = 0; i < avatars.length; i++) {
                if (avatars[i].id === user.avatar) {
                    preset = avatars[i];
                    break;
                }
            }

            if (preset) {
                avatarSource = preset.src;
            }
        }

        const wrapper = document.createElement("div");
        wrapper.className = "nav_player_wrapper";

        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "nav_player_toggle";
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-controls", "nav_player_details");

        const avatar = document.createElement("img");
        avatar.className = "nav_player_avatar";
        avatar.src = avatarSource;
        avatar.alt = "";

        const summary = document.createElement("span");
        summary.className = "nav_player_summary";

        const primary = document.createElement("span");
        primary.className = "nav_player_primary";

        const name = document.createElement("span");
        name.className = "nav_player_name";
        name.textContent = user.name;

        const points = document.createElement("span");
        points.className = "nav_player_points";
        points.textContent = user.elo + " pts";

        primary.append(name, points);
        summary.appendChild(primary);

        if (user.displayName && user.displayName !== user.name) {
            const subtitle = document.createElement("span");
            subtitle.className = "nav_player_subtitle";
            subtitle.textContent = user.displayName;
            summary.appendChild(subtitle);
        }

        toggle.append(avatar, summary);

        const details = document.createElement("div");
        details.id = "nav_player_details";
        details.className = "nav_player_details";
        details.hidden = true;

        const stats = user.stats || {};
        const detailRows = [
            ["Name", user.name],
            ["Display name", user.displayName || user.name],
            ["Points", String(user.elo)],
            ["Games played", String(stats.gamesPlayed || 0)],
            ["Wins", String(stats.wins || 0)],
            ["Losses", String(stats.losses || 0)],
            ["Draws", String(stats.draws || 0)]
        ];

        for (let i = 0; i < detailRows.length; i++) {
            const row = document.createElement("p");
            row.textContent = detailRows[i][0] + ": " + detailRows[i][1];
            details.appendChild(row);
        }

        const logoutButton = document.createElement("button");
        logoutButton.type = "button";
        logoutButton.className = "nav_player_logout";
        logoutButton.textContent = "Déconnexion";
        logoutButton.addEventListener("click", () => this.auth.logout());
        details.appendChild(logoutButton);

        toggle.addEventListener("click", () => {
            details.hidden = !details.hidden;
            toggle.setAttribute("aria-expanded", String(!details.hidden));
        });

        wrapper.append(toggle, details);
        target.appendChild(wrapper);
    }

    _renderP2PStatus(isConnected, peerId = null) {
        const target = document.querySelector("#p2p_status");

        if (!target) {
            throw new Error('Navbar element "#p2p_status" was not found.');
        }

        target.replaceChildren();

        const pill = document.createElement("div");
        pill.className = "p2p_status_pill " + (isConnected ? "is_online" : "is_offline");

        const dot = document.createElement("span");
        dot.className = "p2p_status_dot";
        dot.setAttribute("aria-hidden", "true");

        const label = document.createElement("span");
        label.className = "p2p_status_text";
        label.textContent = isConnected ? "P2P: En ligne" : "P2P: Offline";

        const peer = document.createElement("span");
        peer.className = "p2p_peer_id";
        peer.textContent = "Peer ID: " + (isConnected && peerId ? peerId : "—");

        pill.append(dot, label, peer);
        target.appendChild(pill);
    }

    mountAuthView(container = document) {
        const self = this;
        self.authView = new AuthView(self.auth, container);
        self.authView.init();
    }

    _getTournamentInviteView(requestedView) {
        if (requestedView === "tournament" || requestedView === "tournaments") {
            return "tournaments";
        }
        return null;
    }

    _bindGlobalAuthEvents() {
        const self = this;
        self.auth.addEventListener("auth:login", function (event) {
            const user = event.detail;

            self._renderPlayerInfo(user);
            const peerStarted = self._startP2PForUser();
            const requestedView = new URLSearchParams(window.location.search).get("view");
            const inviteView = self._getTournamentInviteView(requestedView);

            let destination = "replays";
            if (peerStarted) {
                destination = "home";
            }
            if (inviteView) {
                destination = inviteView;
            }

            const customEvent = new CustomEvent("app:navigate", {
                detail: {
                    view: destination,
                    user: user
                }
            });
            document.dispatchEvent(customEvent);
        });

        self.auth.addEventListener("auth:logout", function () {
            self._clearP2PStartupTimer();
            self.peerService.stop();
            const customEvent = new CustomEvent("app:navigate", {
                detail: {
                    view: "auth"
                }
            });
            self._renderPlayerInfo(null);
            document.dispatchEvent(customEvent);
        });
    }

    _createSalon(settings = {}) {
        const user = this.auth.getUser();

        if(!this.peerService.isConnected || !this.peerService.peerId) {
            throw new Error("PeerJS is not ready.");
        }

        if (!user) {
            throw new Error("A logged-in player is required.");
        }

        const salon = new Salon({
            id: "nim-" + crypto.randomUUID().slice(0, 8),
            hostPeerId: this.peerService.peerId,
            hostPlayerId: user.id,
            visibility: "public",
            spectatorCapacity: 10,
            status: "waiting",
            settings: settings
        });

        this.salons.set(salon.id, salon);

        console.log("Salon created:", salon);

        return salon;
    }
}

const app = new NimApp();
window.nimApp = app; // Utile pour inspecter l'état en console pendant les tests

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
        app.init();
    });
} else {
    app.init();
}