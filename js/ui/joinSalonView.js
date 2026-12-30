export class JoinSalonView {
    constructor(peerService, authService, root = document) {
        this.peerService = peerService;
        this.authService = authService;
        this.root = root;
        this.joinForm = null;
        this.invitationInput = null;
        this.messageElement = null;
        this.invitation = null;
        this.connection = null;
        this.messageTimeout = null;
        this._bound = false;
    }

    init() {
        if (!this.peerService || typeof this.peerService.connectToPeer !== "function"){
            throw new Error("Peer Service is missing");
        }

        if (!this.authService || typeof this.authService.getUser !== "function") {
            throw new Error("Authentication service is missing.");
        }

        this.joinForm = this.root.querySelector("#join_room_form");
        this.invitationInput = this.root.querySelector("#join_room_invitation");
        this.messageElement = this.root.querySelector("#join_room_message");

        if (!this.joinForm || !this.invitationInput || !this.messageElement) {
            throw new Error("Salon join form elements are missing.");
        }

        this._bindEvents();
    }

    _bindEvents() {
        if (this._bound) {
            return;
        }

        this._bound = true;
        const self = this;

        this.joinForm.addEventListener("submit", function (event) {
            self._handleSubmit(event);
        });
    }

    _handleSubmit(event) {
        event.preventDefault();
        this.invitation = null;

        let invitationUrl;

        try {
            invitationUrl = new URL(this.invitationInput.value.trim());
        } catch (error) {
            this._showPopupMessage("Collez un lien d’invitation valide.");
            return;
        }

        const parameters = new URLSearchParams(invitationUrl.hash.slice(1));
        const roomId = parameters.get("join");
        const hostPeerId = parameters.get("host");

        if (!roomId || !roomId.trim() || !hostPeerId || !hostPeerId.trim()) {
            this._showMessage(
                "Ce lien ne contient pas les informations nécessaires pour rejoindre le salon."
            );
            return;
        }

        this.invitation = {
            roomId: roomId.trim(),
            hostPeerId: hostPeerId.trim()
        };

        this._connectToHost();
    }

    _connectToHost() {
        if (this.connection) {
            this._showMessage("Une connexion à un salon est déjà en cours.");
            return;
        }

        if (!this.peerService.isConnected) {
            this._showMessage(
                "La connexion P2P n’est pas encore prête. Réessayez dans un instant."
            );
            return;
        }

        let connection;

        try {
            connection = this.peerService.connectToPeer(this.invitation.hostPeerId);
        } catch (error) {
            this._showMessage("Impossible de démarrer la connexion : " + error.message);
            return;
        }

        this.connection = connection;
        this._showMessage("Connexion à l’hôte du salon en cours...");

        const self = this;

        connection.on("open", function () {
            if (self.connection !== connection) {
                return;
            }

            self._showMessage(
                "Connexion P2P établie. La demande d’entrée sera envoyée à l’étape suivante."
            );
        });

        connection.on("error", function (error) {
            if (self.connection !== connection) {
                return;
            }

            self.connection = null;
            self._showMessage(
                "La connexion au salon a échoué : " +
                (error && error.message ? error.message : "erreur réseau.")
            );
        });

        connection.on("close", function () {
            if (self.connection !== connection) {
                return;
            }

            self.connection = null;
            self._showMessage("La connexion au salon a été fermée.");
        });
    }

    _showMessage(message) {
        if (this.messageTimeout !== null) {
            window.clearTimeout(this.messageTimeout);
            this.messageTimeout = null;
        }

        this.messageElement.classList.remove("is-popup");
        this.messageElement.textContent = message;
    }

    _showPopupMessage(message) {
        this._showMessage(message);
        this.messageElement.classList.add("is-popup");

        this.messageTimeout = window.setTimeout(() => {
            this.messageElement.textContent = "";
            this.messageElement.classList.remove("is-popup");
            this.messageTimeout = null;
        }, 3000);
    }
}