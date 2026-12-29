export class PeerService extends EventTarget {
    constructor() {
        super();
        this.peer = null;
        this.peerId = null;
        this.isConnected = false;
    }

    //a method that will set isConnected when PeerJS assigns an ID and dispatches peer:open
    start() {
        if(this.peer) {
            return this.peer;
        }

        if (typeof window.Peer !== "function") {
            throw new Error("PeerJS client was not loaded.");
        }

        const peer = new window.Peer();

        this.peer = peer;

       const self = this;

        peer.on("open", function (peerId) {
            if (self.peer !== peer) {
                return;
            }

            self.peerId = peerId;
            self.isConnected = true;

            const openEvent = new CustomEvent("peer:open", {
                detail: {
                    peerId: peerId
                }
            });
            self.dispatchEvent(openEvent);
        });

        peer.on("connection", function (connection) {
            if (self.peer !== peer) {
                return;
            }

            self.dispatchEvent(
                new CustomEvent("peer:connection", {
                    detail: { connection: connection }
                })
            );
        });

        peer.on("disconnected", function (){
            if (self.peer !== peer) {
                return;
            }
            
            self.peerId = null;
            self.isConnected = false;

            const disconnectedEvent = new CustomEvent("peer:disconnected", {
                detail: null
            });

            self.dispatchEvent(disconnectedEvent);
        });

        //This reports PeerJS errors to listeners. It doesn’t automatically mark the service offline, because some errors may only affect one peer connection
        peer.on("error", function (error) {
            if(self.peer !== peer) {
                return;
            }

            const errorEvent = new CustomEvent("peer:error", {
                detail: error
            });

            self.dispatchEvent(errorEvent);
        });

        peer.on("close", function (){
            if(self.peer !== peer) {
                return;
            }

            self.peer = null;
            self.peerId = null;
            self.isConnected = false;

            const closeEvent = new CustomEvent("peer:close", {
                detail: null
            });

            self.dispatchEvent(closeEvent);
        });

        return peer;
    }

    connectToPeer(remotePeerId) {
        if (!this.peer || !this.isConnected) {
            throw new Error("PeerJS is not ready to connect.");
        }

        if (typeof remotePeerId !== "string" || !remotePeerId.trim()) {
            throw new Error("A peer ID is required.");
        }

        return this.peer.connect(remotePeerId.trim());
    }

    stop() {
        const peer = this.peer;

        if (!peer){
            return;
        }

        this.peer = null;
        this.peerId = null;
        this.isConnected = false;

        peer.destroy();
        
        this.dispatchEvent(
            new CustomEvent("peer:close", {
                detail: null
            })
        );
    }
}