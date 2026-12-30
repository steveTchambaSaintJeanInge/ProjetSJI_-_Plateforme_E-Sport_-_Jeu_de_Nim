// Loads modular HTML fragments from views/*.html into index.html and notifies view controllers.
export class ViewLoader {
    static ROUTES = {
    home: "views/home.html",
    auth: "views/authPage.html",
    tournament: "views/tournaments.html",
    tournaments: "views/tournaments.html",
    "arena-player": "views/arenajoueur.html",
    "arena-spectator": "views/arenaspec.html",
    stats: "views/stats.html",
    replays: "views/replays.html",
    community: "views/community.html",
    credits: "views/credits.html",
    pdfDocs: "views/pdfDocs.html"
};

        constructor(container, { cache = true, basePath = "" } = {}) {
        if (typeof container === "string") {
            this.container = document.querySelector(container);
        } else {
            this.container = container;
        }

        if (!this.container) {
            throw new Error("ViewLoader requires a valid target container.");
        }

        this.cacheEnabled = cache;
        this.basePath = basePath;
        this._htmlCache = new Map();
        this._activeToken = 0;
        this.currentView = null;
    }

    async load(viewName, { forceReload = false } = {}) {
        this._activeToken = this._activeToken + 1;
        const token = this._activeToken;

        let normalizedName = "not-found";
        if (ViewLoader.ROUTES[viewName]) {
            normalizedName = viewName;
        }

        const routePath = ViewLoader.ROUTES[normalizedName];
        const url = this._resolveUrl(routePath);

        this.container.setAttribute("aria-busy", "true");

        try {
            const html = await this._fetchFragment(normalizedName, url, forceReload);

            // Ignore stale responses if the user navigated again while fetching
            if (token !== this._activeToken) {
                return null;
            }

            this.container.innerHTML = html;
            this.currentView = normalizedName;
            this.container.dataset.activeView = normalizedName;

            const loadedEvent = new CustomEvent("view:loaded", {
                detail: {
                    viewName: normalizedName,
                    container: this.container
                }
            });
            document.dispatchEvent(loadedEvent);

            return this.container;
        } catch (err) {
            if (token !== this._activeToken) {
                return null;
            }

            if (normalizedName !== "not-found") {
                return this.load("not-found", { forceReload: true });
            }

            this.container.innerHTML = '<section class="container py-5"><h1>404</h1><p>View not found.</p></section>';
            this.currentView = "not-found";
            return this.container;
        } finally {
            if (token === this._activeToken) {
                this.container.removeAttribute("aria-busy");
            }
        }
    }

    clearCache(viewName = null) {
        if (viewName) {
            this._htmlCache.delete(viewName);
        } else {
            this._htmlCache.clear();
        }
    }

    _resolveUrl(path) {
        if (!this.basePath) {
            return path;
        }

        const cleanBase = this.basePath.replace(/\/+$/, "");
        const cleanPath = path.replace(/^\/+/, "");
        return cleanBase + "/" + cleanPath;
    }

    async _fetchFragment(viewName, url, forceReload) {
        if (this.cacheEnabled && !forceReload && this._htmlCache.has(viewName)) {
            return this._htmlCache.get(viewName);
        }

        let cacheMode = "default";
        if (forceReload) {
            cacheMode = "reload";
        }

        const fetchOptions = {
            cache: cacheMode
        };

        const response = await fetch(url, fetchOptions);
        if (!response.ok) {
            throw new Error('Failed to load view "' + viewName + '" (' + response.status + ')');
        }

        const html = await response.text();
        if (this.cacheEnabled) {
            this._htmlCache.set(viewName, html);
        }
        return html;
    }

}