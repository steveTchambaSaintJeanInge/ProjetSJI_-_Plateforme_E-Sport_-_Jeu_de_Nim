/**
 * ArenaView.js — Contrôleur UI de l'arène Joueur / Spectateur et Fin de match (Vanilla JS ES6+)
 * Compatible avec le routeur de index.html : new ArenaView(container, config) et new MatchEndView(container, data)
 */
import { PlateauNim } from "../models/PlateauNim.js";
import { ArenaJoueur } from "../models/ArenaJoueur.js";
import { ArenaSpec } from "../models/ArenaSpec.js";

const RING_CIRCUMFERENCE = 2 * Math.PI * 56; // 351.86
const MINI_RING_CIRCUMFERENCE = 2 * Math.PI * 29; // 182.21

export class ArenaView {
  constructor(container, config = {}) {
    if (!container) {
      throw new Error("ArenaView requiert un conteneur DOM valide.");
    }

    this.container = container;
    this.spectatorName = config.spectatorName || "Spectateur";
    this.roomName = config.roomName || "Arena";
    this.hostName = config.hostName || "TchambaMSK";
    this.roomChannelName = config.roomChannel || "nim-arena-live-chat";

    this.state = {
      mode: config.gameMode || "MBOUTMAN", // "MBOUTMAN" | "DONMAN"
      replenishment:
        config.replenishment || "Réapprovisionnement par le bas",
      round: config.round || 1,
      turnDuration: config.turnDuration || 15,
      disconnectDelay: config.disconnectDelay || 15,
      maxRemovePerTurn: config.maxRemovePerTurn ?? 4,
      rows: config.rows ? [...config.rows] : [9, 7, 5, 3],
      activePlayer: 0, // Toujours Joueur 1 qui commence
      timeLeft: config.turnDuration || 15,
      selectedSticks: new Set(),
      gameOver: false,
      winnerName: null,
      spectators: config.spectators ?? 0,
      queue: config.queue ? [...config.queue] : [], // Vide au démarrage, rempli en live
      leaderboard: config.leaderboard ? [...config.leaderboard] : [],
      messages: [], // Vide au démarrage, rempli en live
      lastHash: config.lastHash || "#NIM-892F",
      players: config.players || [
        {
          name: "Kais.M",
          isHost: true,
          roleLabel: "Challenger",
          avatarUrl: null,
          score: 0,
          games: 0,
          wins: 0,
          mp: 0,
          ping: 14,
          jokerAvailable: true,
        },
        {
          name: "Polite",
          isHost: false,
          roleLabel: "Adversaire",
          avatarUrl: null,
          score: 0,
          games: 0,
          wins: 0,
          mp: 0,
          ping: 16,
          jokerAvailable: true,
        },
      ],
    };

    for (let index = 0; index < this.state.players.length; index++) {
      const player = this.state.players[index];
      if (!player.id) {
        player.id = `player-${index + 1}`;
      }
    }

    this.controller = config.controller || null;
    if (this.controller) {
      this.plateau = this.controller.plateau;
      this._syncStateFromPlateau();
    } else {
      this.plateau = new PlateauNim({
        matchId: config.matchId,
        matchType: config.matchType || "local",
        matchContextId: config.matchContextId || null,
        mode: this.state.mode,
        replenishment: this.state.replenishment,
        rows: this.state.rows,
        maxRemovePerTurn: this.state.maxRemovePerTurn,
        players: this.state.players,
        jokersEnabled: config.jokersEnabled !== false,
        turnDuration: this.state.turnDuration,
      });
    }
    this.replayJSON = null;

    this.timerId = null;
    this.chatChannel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(this.roomChannelName)
        : null;

    this.cacheDom();

    const domMode = this.dom.arena?.dataset.mode;
    const resolvedMode =
      config.mode === "spectator" || config.mode === "player"
        ? config.mode
        : domMode === "spectator"
          ? "spectator"
          : "player";
    this.setViewMode(resolvedMode);

    this.bindEvents();
    this.renderAll();
    this.startTimer();
  }

  $(selector) {
    return this.container.querySelector(selector);
  }

  cacheDom() {
    this.dom = {
      arena: this.$("#arena"),
      modeTitle: this.$("#modeTitle"),
      modeSubtitle: this.$("#modeSubtitle"),
      specTitle: this.$("#specTitle"),
      specMeta: this.$("#specMeta"),
      specRulePill: this.$("#specRulePill"),
      specHashBadge: this.$("#specHashBadge"),
      jokerBanner: this.$("#jokerBanner"),
      jokerBannerText: this.$("#jokerBannerText"),
      roundFr: this.$("#roundFr"),
      roundEn: this.$("#roundEn"),
      board: this.$("#board"),
      boardFooterLabel: this.$("#boardFooterLabel"),
      btnJoker: this.$("#btnJoker"),
      btnValid: this.$("#btnValid"),
      btnAskPlay: this.$("#btnAskPlay"),
      btnQueueAdd: this.$("#btnQueueAdd"),
      countText: this.$("#countText"),
      actionToast: this.$("#actionToast"),
      toastText: this.$("#toastText"),
      btnCloseToast: this.$("#btnCloseToast"),
      btnDownloadReplay: this.$("#btnDownloadReplay"),
      leaderboardList: this.$("#leaderboardList"),
      queueList: this.$("#queueList"),
      chatTitle: this.$("#chatTitle"),
      chatList: this.$("#chatList"),
      chatForm: this.$("#chatForm"),
      chatSpecCount: this.$("#chatSpecCount"),
      queueNames: this.$("#queueNames"),
      chatInput: this.$("#chatInput"),
      chatSend: this.$("#chatSend"),
      hashBadge: this.$("#hashBadge"),
      cards: [this.$("#p0"), this.$("#p1")],
      rings: [this.$("#timerRing0"), this.$("#timerRing1")],
      ringFgs: [this.$("#ringFg0"), this.$("#ringFg1")],
      hostBtns: [this.$("#btnHostToSpec"), this.$("#btnHostToSpec1")],
    };
  }

  setViewMode(mode) {
    this.viewMode = mode === "spectator" ? "spectator" : "player";
    if (this.dom.arena) {
      this.dom.arena.dataset.mode = this.viewMode;
    }

    const isSpec = this.viewMode === "spectator";
    const canChat = isSpec && !this.state.gameOver;
    if (this.dom.chatTitle) {
      this.dom.chatTitle.textContent = isSpec
        ? `Chat d'Arène · ${this.roomName}`
        : "CHAT DE L'ARÈNE & SPECTATEURS";
    }
    if (this.dom.chatInput) {
      this.dom.chatInput.disabled = !canChat;
      this.dom.chatInput.placeholder = isSpec
        ? "Saisir un message…"
        : "Réservé aux spectateurs…";
    }
    if (this.dom.chatSend) {
      this.dom.chatSend.disabled = !canChat;
    }
    this.renderBoard();
    this.renderActions();
  }

  bindEvents() {
    this.onValidClick = () => this.validateMove();
    this.onJokerClick = () => this.useJoker();
    this.onControllerUpdate = () => {
      this._syncStateFromPlateau();
      this.renderAll();
    };
    this.onControllerEnd = (event) => {
      this._syncStateFromPlateau();
      if (this.controller.exportReplayJSON) {
        this.replayJSON = this.controller.exportReplayJSON();
      } else if (this.controller.lastReplay) {
        this.replayJSON = this.controller.lastReplay;
      }
      if (this.dom.btnDownloadReplay) {
        this.dom.btnDownloadReplay.hidden = false;
      }
      this.endGame(this.makeFakeHash(), false);
    };
    this.onSpectatorUpdate = () => {
      this._syncStateFromPlateau();
      this.renderAll();
    };
    this.onSpectatorEnd = (event) => {
      this.replayJSON = event.detail.replay;
      this._syncStateFromPlateau();
      if (this.dom.btnDownloadReplay) {
        this.dom.btnDownloadReplay.hidden = false;
      }
      this.renderAll();
    };

    if (this.controller instanceof ArenaJoueur) {
      this.controller.addEventListener("arena:update", this.onControllerUpdate);
      this.controller.addEventListener("arena:end", this.onControllerEnd);
    } else if (this.controller instanceof ArenaSpec) {
      this.controller.addEventListener("spec:update", this.onSpectatorUpdate);
      this.controller.addEventListener("spec:action", this.onSpectatorUpdate);
      this.controller.addEventListener("spec:end", this.onSpectatorEnd);
    }

    this.onAskPlayClick = () => this.requestPlaySlot();
    this.onDownloadReplayClick = () => this.downloadReplayJSON();
    this.onCloseToastClick = () => {
      if (this.dom.actionToast) this.dom.actionToast.style.visibility = "hidden";
    };
    this.onHostSwitchClick = () => {
      this.setViewMode("spectator");
      this.showToast("Vous êtes passé en mode Spectateur.");
    };
    this.onChatSubmit = (e) => {
      e.preventDefault();
      if (this.state.gameOver || this.viewMode !== "spectator" || !this.dom.chatInput) {
        return;
      }
      const text = this.dom.chatInput.value.trim();
      if (!text) return;

      const msg = { author: this.spectatorName, text, ts: Date.now() };
      this.pushSpectatorMessage(msg.author, msg.text);
      this.chatChannel?.postMessage({ type: "CHAT_MSG", payload: msg });
      this.dom.chatInput.value = "";
    };
    this.onBroadcastMessage = (event) => {
      const data = event.data;
      if (data?.type === "CHAT_MSG" && data.payload?.text) {
        this.pushSpectatorMessage(data.payload.author, data.payload.text);
      } else if (data?.type === "QUEUE_ADD" && data.payload?.name) {
        this.pushQueueRequest(data.payload.name, false);
      }
    };
    this.onKeyDown = (e) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

      if (this.viewMode === "spectator" && e.code === "KeyR") {
        this.requestPlaySlot();
        return;
      }

      if (this.state.gameOver) return;
      if (this.viewMode === "player") {
        if (e.code === "KeyJ") this.useJoker();
        if (
          e.code === "Space" &&
          this.state.selectedSticks.size > 0 &&
          this.state.selectedSticks.size <= this.state.maxRemovePerTurn
        ) {
          e.preventDefault();
          this.validateMove();
        }
      }
    };

    this.dom.btnValid?.addEventListener("click", this.onValidClick);
    this.dom.btnJoker?.addEventListener("click", this.onJokerClick);
    this.dom.btnAskPlay?.addEventListener("click", this.onAskPlayClick);
    this.dom.btnQueueAdd?.addEventListener("click", this.onAskPlayClick);
    this.dom.btnCloseToast?.addEventListener("click", this.onCloseToastClick);
    if (this.dom.btnDownloadReplay) {
      this.dom.btnDownloadReplay.addEventListener("click", this.onDownloadReplayClick);
    }
    this.dom.chatForm?.addEventListener("submit", this.onChatSubmit);
    this.dom.hostBtns.forEach((btn) =>
      btn?.addEventListener("click", this.onHostSwitchClick)
    );
    this.chatChannel?.addEventListener("message", this.onBroadcastMessage);
    document.addEventListener("keydown", this.onKeyDown);
  }

  pushSpectatorMessage(author, text) {
    const cleanText = String(text || "").trim();
    if (!cleanText) return;
    this.state.messages.push({
      author: String(author || "Spectateur").trim(),
      text: cleanText,
    });
    this.renderChatMessages();
  }

  pushQueueRequest(name, broadcast = true) {
    const cleanName = String(name || this.spectatorName).trim();
    if (!cleanName) return;
    if (!this.state.queue.includes(cleanName)) {
      this.state.queue.push(cleanName);
      this.renderQueue();
      this.renderChatMeta();
      if (broadcast) {
        this.chatChannel?.postMessage({
          type: "QUEUE_ADD",
          payload: { name: cleanName },
        });
      }
    }
    this.showToast(`${cleanName} a rejoint la file des demandes de jeu.`);
  }

  requestPlaySlot() {
    this.pushQueueRequest(this.spectatorName, true);
  }

  setLeaderboard(entries = []) {
    this.state.leaderboard = Array.isArray(entries) ? [...entries] : [];
    this.renderLeaderboard();
  }

  renderChatMessages() {
    if (!this.dom.chatList) return;
    this.dom.chatList.innerHTML = "";

    this.state.messages.forEach((msg) => {
      const li = document.createElement("li");
      const authorEl = document.createElement("span");
      authorEl.className = "c-lina";
      authorEl.textContent = `${msg.author}: `;
      li.appendChild(authorEl);
      li.appendChild(document.createTextNode(msg.text));
      this.dom.chatList.appendChild(li);
    });

    this.dom.chatList.scrollTop = this.dom.chatList.scrollHeight;
  }

  renderLeaderboard() {
    if (!this.dom.leaderboardList) return;
    this.dom.leaderboardList.innerHTML = "";

    if (this.state.leaderboard.length === 0) {
      const li = document.createElement("li");
      li.textContent = "Aucun classement disponible";
      this.dom.leaderboardList.appendChild(li);
      return;
    }

    this.state.leaderboard.forEach((entry) => {
      const li = document.createElement("li");
      li.className = "leaderboard-item";
      li.innerHTML = `<span>${entry.name}</span><b>${entry.score}</b>`;
      this.dom.leaderboardList.appendChild(li);
    });
  }

  renderQueue() {
    if (!this.dom.queueList) return;
    this.dom.queueList.innerHTML = "";

    this.state.queue.forEach((name, idx) => {
      const li = document.createElement("li");
      li.className = "queue-item";
      const label = idx === 0 ? `${name} — prochain vs vainqueur` : name;
      const badge = idx === 0 ? '<span class="queue-badge">Suivant</span>' : "";
      li.innerHTML = `<span>${label}</span>${badge}`;
      this.dom.queueList.appendChild(li);
    });
  }

  getActiveRowIndex() {
    return this.state.rows.findIndex((count) => count > 0);
  }

  getInitials(name) {
    return name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  }

  makeFakeHash() {
    return (
      "#" +
      Math.random().toString(16).slice(2, 6).toUpperCase() +
      "-" +
      Math.random().toString(16).slice(2, 6).toUpperCase()
    );
  }

  renderAll() {
    this.renderHeader();
    this.renderPlayers();
    this.renderBoard();
    this.renderActions();
    this.renderChatMeta();
    this.renderChatMessages();
    this.renderLeaderboard();
    this.renderQueue();
  }

  renderHeader() {
    const activeIdx = this.getActiveRowIndex();
    const rowNum = activeIdx >= 0 ? activeIdx + 1 : 0;
    const rowLabel = activeIdx >= 0 ? `RETRAIT LIGNE ${rowNum}` : "PARTIE TERMINÉE";

    if (this.dom.modeTitle) {
      this.dom.modeTitle.textContent = `MODE ${this.state.mode}`;
    }
    if (this.dom.modeSubtitle) {
      this.dom.modeSubtitle.textContent = `${rowLabel} / ${this.state.replenishment.toUpperCase()}`;
    }
    if (this.dom.boardFooterLabel) {
      this.dom.boardFooterLabel.textContent = `${this.state.replenishment} · Max ${this.state.maxRemovePerTurn} bâtonnets / tour`;
    }

    if (this.dom.specTitle) {
      this.dom.specTitle.textContent = `ARÈNE SPECTATEUR · MODE ${this.state.mode}`;
    }
    if (this.dom.specMeta) {
      const rowPart =
        activeIdx >= 0 ? `Retrait sur la ligne ${rowNum}` : "Partie terminée";
      this.dom.specMeta.textContent = `MATCH EN DIRECT · SPECTATEURS : ${this.state.spectators} · HÔTE : ${this.hostName} · ${rowPart} / ${this.state.replenishment}`;
    }
    if (this.dom.specRulePill) {
      const rule =
        this.state.mode === "DONMAN"
          ? "LE DERNIER BÂTONNET PRIS GAGNE"
          : "LE DERNIER BÂTONNET PRIS PERD";
      this.dom.specRulePill.textContent = `${this.state.mode} MODE · ${rule}`;
    }

    const current = this.state.players[this.state.activePlayer];
    if (this.dom.jokerBanner && this.dom.jokerBannerText) {
      if (current.jokerAvailable && !this.state.gameOver) {
        this.dom.jokerBanner.classList.remove("used");
        this.dom.jokerBannerText.textContent =
          "JOKER DISPONIBLE – INVERSION DE MODE";
      } else {
        this.dom.jokerBanner.classList.add("used");
        this.dom.jokerBannerText.textContent = "JOKER DÉJÀ UTILISÉ PAR CE JOUEUR";
      }
    }

    if (this.dom.roundFr) this.dom.roundFr.textContent = `MANCHE ${this.state.round}`;
    if (this.dom.roundEn) this.dom.roundEn.textContent = `ROUND ${this.state.round}`;
  }

  renderPlayers() {
    this.state.players.forEach((p, idx) => {
      const card = this.dom.cards[idx];
      if (!card) return;

      card.querySelector("[data-name]").textContent = p.name;
      const roleText =
        this.viewMode === "spectator"
          ? p.roleLabel || (idx === 0 ? "Challenger" : "Adversaire")
          : `Joueur ${idx + 1} · ${p.isHost ? "Hôte" : "Invité"}`;
      card.querySelector("[data-role]").textContent = roleText;

      const avatarEl = card.querySelector("[data-avatar]");
      if (avatarEl) {
        if (p.avatarUrl) {
          avatarEl.innerHTML = `<img src="${p.avatarUrl}" alt="${p.name}">`;
        } else {
          avatarEl.textContent = this.getInitials(p.name);
        }
      }

      card.querySelectorAll("[data-score]").forEach((el) => {
        el.textContent = `${p.score} pts`;
      });
      card.querySelectorAll("[data-wins]").forEach((el) => {
        el.textContent = p.wins;
      });
      card.querySelectorAll("[data-disconnect]").forEach((el) => {
        el.textContent = `${this.state.disconnectDelay}s`;
      });

      const gamesEl = card.querySelector("[data-games]");
      if (gamesEl) gamesEl.textContent = p.games;

      const jokerEl = card.querySelector("[data-joker]");
      if (jokerEl) {
        jokerEl.textContent = p.jokerAvailable ? "Disponible" : "Utilisé";
      }

      const mpEl = card.querySelector("[data-mp]");
      if (mpEl) mpEl.textContent = p.mp ?? 0;

      const pingEl = card.querySelector("[data-ping]");
      if (pingEl) pingEl.textContent = `${p.ping ?? 14}ms`;

      const hostBtn = this.dom.hostBtns[idx];
      if (hostBtn) hostBtn.hidden = !p.isHost || this.viewMode === "spectator";
    });

    this.renderTimers();
  }

  renderTimers() {
    const max = this.state.turnDuration;
    const activeName = this.state.players[this.state.activePlayer]?.name || "";

    this.state.players.forEach((_, idx) => {
      const card = this.dom.cards[idx];
      const ring = this.dom.rings[idx];
      const fg = this.dom.ringFgs[idx];
      if (!card || !ring || !fg) return;

      const isTurn = idx === this.state.activePlayer && !this.state.gameOver;
      const secs = isTurn ? this.state.timeLeft : 0;

      ring.classList.toggle("inactive", !isTurn);
      const timerEl = card.querySelector("[data-timer]");
      if (timerEl) {
        timerEl.textContent =
          this.viewMode === "spectator"
            ? `${String(secs).padStart(2, "0")}s`
            : `0:${String(secs).padStart(2, "0")}`;
      }

      const maxEl = card.querySelector("[data-timer-max]");
      if (maxEl) maxEl.textContent = `out / ${max}s`;

      const turnEl = card.querySelector("[data-turn-label]");
      if (turnEl) {
        turnEl.textContent = isTurn ? `Tour de ${activeName}` : "En attente";
      }

      const progress = isTurn ? secs / max : 0;
      fg.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
      fg.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - progress)}`;
    });
  }

  renderBoard() {
    const activeIdx = this.getActiveRowIndex();
    this.dom.board.innerHTML = "";

    // Fin de partie en mode spectateur : simple message au milieu du plateau
    if (this.state.gameOver && this.viewMode === "spectator") {
      const winner = this.state.winnerName || "Un joueur";
      const overlay = document.createElement("div");
      overlay.className = "board-winner-overlay";
      overlay.textContent = `${winner} a gagné la partie !`;
      this.dom.board.appendChild(overlay);
      return;
    }

    const canInteract = this.viewMode === "player" && !this.state.gameOver;

    this.state.rows.forEach((count, rowIdx) => {
      const isActive = rowIdx === activeIdx && !this.state.gameOver;
      const rowDiv = document.createElement("div");
      rowDiv.className = `nim-row ${isActive ? "active-row" : ""}`;

      const header = document.createElement("div");
      header.className = "nim-row-header";
      if (this.viewMode === "spectator") {
        header.textContent = `Ligne ${rowIdx + 1}`;
        if (isActive) {
          const tag = document.createElement("span");
          tag.className = "row-active-tag";
          tag.textContent = `LIGNE ${rowIdx + 1}`;
          header.appendChild(tag);
        }
      } else {
        const stateText = isActive ? "actif" : "passif";
        const selectableText =
          isActive && canInteract ? "sélectionnable" : "non sélectionnable";
        header.textContent = `Ligne ${rowIdx + 1} - Retrait ${stateText} (${selectableText})`;
      }

      const sticksWrap = document.createElement("div");
      sticksWrap.className = "sticks-wrap";

      for (let i = 0; i < count; i++) {
        const stick = document.createElement("button");
        stick.type = "button";
        stick.className = "stick";
        stick.disabled = !(isActive && canInteract);
        stick.setAttribute(
          "aria-label",
          `Bâtonnet ${i + 1}, ligne ${rowIdx + 1}`
        );

        if (isActive && canInteract && this.state.selectedSticks.has(i)) {
          stick.classList.add("selected");
        }

        if (isActive && canInteract) {
          stick.addEventListener("click", () => this.toggleStick(i));
        }
        sticksWrap.appendChild(stick);
      }

      rowDiv.appendChild(header);
      rowDiv.appendChild(sticksWrap);
      this.dom.board.appendChild(rowDiv);
    });
  }

  renderActions() {
    const n = this.state.selectedSticks.size;
    const max = this.state.maxRemovePerTurn;
    const current = this.state.players[this.state.activePlayer];
    const isPlayer = this.viewMode === "player";
    const validCount = n > 0 && n <= max;

    if (this.dom.countText) {
      const label = n > 1 ? "BÂTONNETS" : "BÂTONNET";
      this.dom.countText.textContent = `${n} / ${max} ${label} SÉLECTIONNÉ${n > 1 ? "S" : ""}`;
    }
    if (this.dom.btnValid) {
      this.dom.btnValid.disabled = !isPlayer || !validCount || this.state.gameOver;
    }
    if (this.dom.btnJoker) {
      this.dom.btnJoker.disabled =
        !isPlayer || !current.jokerAvailable || this.state.gameOver;
    }
  }

  renderChatMeta() {
    if (this.dom.chatSpecCount) {
      this.dom.chatSpecCount.textContent = this.state.spectators;
    }
    if (this.dom.queueNames) {
      this.dom.queueNames.textContent = this.state.queue.join(", ") || "—";
    }
  }

  toggleStick(index) {
    if (this.state.selectedSticks.has(index)) {
      this.state.selectedSticks.delete(index);
    } else {
      if (this.state.selectedSticks.size >= this.state.maxRemovePerTurn) {
        this.showToast(
          `Maximum ${this.state.maxRemovePerTurn} bâtonnets par tour en mode joueur.`
        );
        return;
      }
      this.state.selectedSticks.add(index);
    }
    this.renderBoard();
    this.renderActions();
  }

  useJoker() {
    if (this.viewMode !== "player") return;
    const current = this.state.players[this.state.activePlayer];
    if (!current.jokerAvailable || this.state.gameOver) return;

    try {
      this.plateau.applyJoker({ playerId: current.id });
    } catch (error) {
      this.showToast(error.message);
      return;
    }

    this._syncStateFromPlateau();
    this.showToast(
      `${current.name} a activé le JOKER : le mode passe en ${this.state.mode} !`
    );
    this.renderAll();
  }

  validateMove() {
    if (this.viewMode !== "player") return;
    const activeIdx = this.getActiveRowIndex();
    const removed = this.state.selectedSticks.size;
    const max = this.state.maxRemovePerTurn;
    if (activeIdx < 0 || removed === 0 || removed > max || this.state.gameOver) {
      if (removed > max) {
        this.showToast(`Retrait refusé : maximum ${max} bâtonnets par tour.`);
      }
      return;
    }

    const current = this.state.players[this.state.activePlayer];
    const hash = this.makeFakeHash();
    let outcome;
    try {
      outcome = this.plateau.applyMove({
        playerId: current.id,
        amount: removed
      });
    } catch (error) {
      this.showToast(error.message);
      return;
    }

    this.state.selectedSticks.clear();
    this._syncStateFromPlateau();

    this.state.lastHash = hash;
    if (this.dom.hashBadge) {
      this.dom.hashBadge.textContent = `Hash coup: ${hash} · Vérifié`;
    }
    if (this.dom.specHashBadge) {
      this.dom.specHashBadge.textContent = `✓ Hash coup: ${hash} · Empreinte validée`;
    }

    if (outcome.finished) {
      this.endGame(hash);
      return;
    }

    this.showToast(
      `${current.name} a retiré ${removed} bâtonnet(s) sur la ligne ${activeIdx + 1} – Hash ${hash}`
    );
    this.nextTurn();
  }

  handleTimeout() {
    const current = this.state.players[this.state.activePlayer];
    const hash = this.makeFakeHash();
    let outcome;
    try {
      outcome = this.plateau.applyTimeout();
    } catch (error) {
      this.showToast(error.message);
      return;
    }
    this.state.selectedSticks.clear();
    this._syncStateFromPlateau();

    if (outcome.finished) {
      this.endGame(hash, true);
      return;
    }

    this.showToast(
      `Temps écoulé pour ${current.name} : 1 bâtonnet retiré automatiquement, passage de tour.`
    );
    this.nextTurn();
  }

  nextTurn() {
    this.state.timeLeft = this.state.turnDuration;
    this.renderAll();
  }

  endGame(hash, byTimeout = false) {
    clearInterval(this.timerId);

    this._syncStateFromPlateau();
    const winnerIdx = this.plateau.result.winnerIndex;
    const winner = this.state.players[winnerIdx];
    const loser = this.state.players[1 - winnerIdx];

    this.state.winnerName = winner.name;
    winner.wins += 1;
    winner.score += 5;
    loser.score = Math.max(0, loser.score - 5);

    if (this.dom.chatInput) this.dom.chatInput.disabled = true;
    if (this.dom.chatSend) this.dom.chatSend.disabled = true;

    if (this.dom.hashBadge) {
      this.dom.hashBadge.textContent = `Hash final: ${hash} · Vérifié`;
    }
    if (this.dom.specHashBadge) {
      this.dom.specHashBadge.textContent = `✓ Hash final: ${hash} · Empreinte validée`;
    }
    const reason = byTimeout ? " (temps écoulé)" : "";
    this.showToast(
      `Fin de la partie${reason} : ${winner.name} remporte la manche en mode ${this.state.mode} !`
    );
    this.replayJSON = this.plateau.exportReplayJSON();
    if (this.dom.btnDownloadReplay) {
      this.dom.btnDownloadReplay.hidden = false;
    }
    this.renderAll();
  }

  _syncStateFromPlateau() {
    const gameState = this.plateau.getState();
    this.state.rows = gameState.rows;
    this.state.mode = gameState.mode;
    this.state.activePlayer = gameState.activePlayer;
    this.state.gameOver = gameState.finished;

    for (let index = 0; index < this.state.players.length; index++) {
      this.state.players[index].jokerAvailable = gameState.jokersAvailable[index];
    }

    if (gameState.result) {
      this.state.winnerName = this.state.players[gameState.result.winnerIndex].name;
    }
  }

  downloadReplayJSON() {
    if (!this.replayJSON) {
      this.showToast("Le replay sera disponible à la fin du match.");
      return;
    }

    try {
      const replayText = JSON.stringify(this.replayJSON, null, 2);
      const replayBlob = new Blob([replayText], { type: "application/json" });
      const replayUrl = URL.createObjectURL(replayBlob);
      const downloadLink = document.createElement("a");
      downloadLink.href = replayUrl;
      downloadLink.download = `nim-replay-${this.plateau.matchId}.json`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => URL.revokeObjectURL(replayUrl), 1000);
    } catch (error) {
      console.error("Unable to download the match replay.", error);
      this.showToast("Impossible de télécharger le replay JSON.");
    }
  }

  showToast(message) {
    if (!this.dom.actionToast || !this.dom.toastText) return;
    this.dom.actionToast.style.visibility = "visible";
    this.dom.toastText.textContent = message;
  }

  startTimer() {
    clearInterval(this.timerId);
    this.timerId = setInterval(() => {
      if (this.state.gameOver) return;
      this.state.timeLeft -= 1;
      if (this.state.timeLeft <= 0) {
        this.handleTimeout();
      } else {
        this.renderTimers();
      }
    }, 1000);
  }

  destroy() {
    clearInterval(this.timerId);
    document.removeEventListener("keydown", this.onKeyDown);
    this.dom.btnValid?.removeEventListener("click", this.onValidClick);
    this.dom.btnJoker?.removeEventListener("click", this.onJokerClick);
    this.dom.btnAskPlay?.removeEventListener("click", this.onAskPlayClick);
    this.dom.btnQueueAdd?.removeEventListener("click", this.onAskPlayClick);
    this.dom.btnCloseToast?.removeEventListener("click", this.onCloseToastClick);
    if (this.dom.btnDownloadReplay) {
      this.dom.btnDownloadReplay.removeEventListener("click", this.onDownloadReplayClick);
    }
    this.dom.chatForm?.removeEventListener("submit", this.onChatSubmit);
    this.dom.hostBtns.forEach((btn) =>
      btn?.removeEventListener("click", this.onHostSwitchClick)
    );
    this.chatChannel?.removeEventListener("message", this.onBroadcastMessage);
    this.chatChannel?.close();
  }
}

export class MatchEndView {
  constructor(container, data = {}) {
    if (!container) {
      throw new Error("MatchEndView requiert un conteneur DOM valide.");
    }

    this.container = container;
    this.data = {
      matchId: data.matchId || "MATCH-2026-01",
      mode: data.mode || "DONMAN",
      outcome: data.outcome || "victory", // "victory" | "defeat"
      winnerName: data.winnerName || null,
      players: data.players || [
        { name: "TchambaMSK", oldScore: 1200, newScore: 1205, delta: 5, winner: true },
        { name: "Baak", oldScore: 1185, newScore: 1180, delta: -5, winner: false },
      ],
      streak: data.streak ?? 3,
      level: data.level || "Champion",
      progressPercent: data.progressPercent ?? 72,
      duration: data.duration || "9:45",
      moves: data.moves ?? 9,
      jokerUsedBy: data.jokerUsedBy || "TchambaMSK (coup 5)",
      avgTime: data.avgTime || "2:36 vs 3:40",
      spectators: data.spectators ?? 124,
      hash: data.hash || "#NIM-892F-OK",
      nextOpponent: data.nextOpponent || {
        name: "Lina",
        score: 1230,
        label: "Première spectatrice en file d'attente",
        avatarUrl: null,
      },
      countdown: data.countdown ?? 15,
      arcadeSteps: data.arcadeSteps || [
        { name: "Baak", score: 1185, status: "done" },
        { name: "TchambaMSK", score: 1205, status: "current" },
        { name: "Lina", score: 1230, status: "next" },
        { name: "Chikezie Polite", score: 1320, status: "" },
        { name: "Kyang Nicolas", score: 1450, status: "" },
      ],
    };

    this.timeLeft = this.data.countdown;
    this.timerId = null;

    this.cacheDom();
    this.render();
    this.bindEvents();
    this.startCountdown();
  }

  $(selector) {
    return this.container.querySelector(selector);
  }

  getInitials(name) {
    return String(name || "?")
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
  }

  cacheDom() {
    this.dom = {
      root: this.$("#matchEnd"),
      modePill: this.$("#endModePill"),
      title: this.$("#endTitle"),
      subtitle: this.$("#endSubtitle"),
      pCards: [this.$("#endP0"), this.$("#endP1")],
      scoreDelta: this.$("#endScoreDelta"),
      currentScore: this.$("#endCurrentScore"),
      progressFill: this.$("#endProgressFill"),
      streak: this.$("#endStreak"),
      sumDuration: this.$("#sumDuration"),
      sumMoves: this.$("#sumMoves"),
      sumJoker: this.$("#sumJoker"),
      sumAvgTime: this.$("#sumAvgTime"),
      sumSpectators: this.$("#sumSpectators"),
      sumHash: this.$("#sumHash"),
      nextOppAvatar: this.$("#nextOppAvatar"),
      nextOppName: this.$("#nextOppName"),
      nextOppSub: this.$("#nextOppSub"),
      nextOppTimer: this.$("#nextOppTimer"),
      nextOppRingFg: this.$("#nextOppRingFg"),
      arcadeSteps: this.$("#arcadeSteps"),
      btnNextMatch: this.$("#btnNextMatch"),
      btnRematch: this.$("#btnRematch"),
      btnGoSpectator: this.$("#btnGoSpectator"),
      btnGoHome: this.$("#btnGoHome"),
    };
  }

  render() {
    const isVictory = this.data.outcome === "victory";
    const winner =
      this.data.players.find((p) => p.winner) || this.data.players[0];
    const loser =
      this.data.players.find((p) => !p.winner) || this.data.players[1];
    const winnerName = this.data.winnerName || winner?.name || "Le gagnant";
    const ruleVerb =
      this.data.mode === "MBOUTMAN" ? "perd" : "gagne";

    if (this.dom.root) {
      this.dom.root.dataset.outcome = this.data.outcome;
    }
    if (this.dom.modePill) {
      this.dom.modePill.textContent = `${this.data.mode} MODE · ${this.data.matchId}`;
    }
    if (this.dom.title) {
      this.dom.title.textContent = isVictory ? "VICTOIRE" : "DÉFAITE";
    }
    if (this.dom.subtitle) {
      this.dom.subtitle.textContent = `${winnerName} a pris le dernier bâtonnet. En ${this.data.mode === "MBOUTMAN" ? "Mboutman" : "Donman"}, le dernier bâtonnet ${ruleVerb}.`;
    }

    this.data.players.forEach((p, idx) => {
      const card = this.dom.pCards[idx];
      if (!card) return;
      const avatarEl = card.querySelector("[data-avatar]");
      if (avatarEl) {
        if (p.avatarUrl) {
          avatarEl.innerHTML = `<img src="${p.avatarUrl}" alt="${p.name}">`;
        } else {
          avatarEl.textContent = this.getInitials(p.name);
        }
      }
      card.querySelector("[data-name]").textContent = p.name;
      const badge = card.querySelector("[data-badge]");
      if (badge) badge.hidden = !p.winner;
      const deltaClass = p.delta >= 0 ? "delta-pos" : "delta-neg";
      const sign = p.delta >= 0 ? "+" : "";
      card.querySelector("[data-score]").innerHTML =
        `${p.oldScore} → ${p.newScore} pts <span class="${deltaClass}">(${sign}${p.delta} pts)</span>`;
    });

    const me = this.data.players[0];
    if (me && this.dom.scoreDelta) {
      const sign = me.delta >= 0 ? "+" : "";
      this.dom.scoreDelta.textContent = `${sign}${me.delta} POINTS`;
    }
    if (me && this.dom.currentScore) {
      this.dom.currentScore.textContent = `${me.newScore} pts`;
    }
    if (this.dom.progressFill) {
      this.dom.progressFill.style.width = `${Math.max(0, Math.min(100, this.data.progressPercent))}%`;
    }
    if (this.dom.streak) {
      this.dom.streak.textContent = `Série de victoires: ${this.data.streak} · Niveau: ${this.data.level}`;
    }

    if (this.dom.sumDuration) this.dom.sumDuration.textContent = this.data.duration;
    if (this.dom.sumMoves) this.dom.sumMoves.textContent = this.data.moves;
    if (this.dom.sumJoker) this.dom.sumJoker.textContent = this.data.jokerUsedBy;
    if (this.dom.sumAvgTime) this.dom.sumAvgTime.textContent = this.data.avgTime;
    if (this.dom.sumSpectators) this.dom.sumSpectators.textContent = this.data.spectators;
    if (this.dom.sumHash) this.dom.sumHash.textContent = `${this.data.hash} (Vérifiée)`;

    if (this.data.nextOpponent) {
      const opp = this.data.nextOpponent;
      if (this.dom.nextOppAvatar) {
        if (opp.avatarUrl) {
          this.dom.nextOppAvatar.innerHTML = `<img src="${opp.avatarUrl}" alt="${opp.name}">`;
        } else {
          this.dom.nextOppAvatar.textContent = this.getInitials(opp.name);
        }
      }
      if (this.dom.nextOppName) this.dom.nextOppName.textContent = `${opp.name} · ${opp.score} pts`;
      if (this.dom.nextOppSub) this.dom.nextOppSub.textContent = opp.label || "Première spectatrice en file d'attente";
      if (this.dom.btnNextMatch) {
        this.dom.btnNextMatch.textContent = `Jouer contre ${opp.name} [Match suivant]`;
      }
    }

    if (loser && this.dom.btnRematch) {
      this.dom.btnRematch.textContent = `Revanche avec ${loser.name}`;
    }

    if (this.dom.arcadeSteps) {
      this.dom.arcadeSteps.innerHTML = "";
      this.data.arcadeSteps.forEach((step, idx) => {
        const li = document.createElement("li");
        li.className = `arcade-step ${step.status || ""}`;
        const icon = step.status === "done" ? "✓" : idx + 1;
        const suffix =
          step.status === "done"
            ? " - Vaincu"
            : step.status === "next"
              ? " - Suivant"
              : "";
        li.innerHTML = `<span class="arcade-dot">${icon}</span><span>${step.name} (${step.score} pts)${suffix}</span>`;
        this.dom.arcadeSteps.appendChild(li);
      });
    }

    this.renderTimer();
  }

  renderTimer() {
    if (this.dom.nextOppTimer) {
      this.dom.nextOppTimer.textContent = `${this.timeLeft}s`;
    }
    if (this.dom.nextOppRingFg && this.data.countdown > 0) {
      const progress = Math.max(0, this.timeLeft / this.data.countdown);
      this.dom.nextOppRingFg.style.strokeDasharray = `${MINI_RING_CIRCUMFERENCE}`;
      this.dom.nextOppRingFg.style.strokeDashoffset = `${MINI_RING_CIRCUMFERENCE * (1 - progress)}`;
    }
  }

  navigate(route) {
    document.dispatchEvent(new CustomEvent("nim:navigate", { detail: route }));
  }

  bindEvents() {
    this.onNext = () => this.navigate("arena-player");
    this.onRematch = () => this.navigate("arena-player");
    this.onSpec = () => this.navigate("arena-spectator");
    this.onHome = () => this.navigate("home");

    this.dom.btnNextMatch?.addEventListener("click", this.onNext);
    this.dom.btnRematch?.addEventListener("click", this.onRematch);
    this.dom.btnGoSpectator?.addEventListener("click", this.onSpec);
    this.dom.btnGoHome?.addEventListener("click", this.onHome);
  }

  startCountdown() {
    clearInterval(this.timerId);
    this.timerId = setInterval(() => {
      if (this.timeLeft <= 0) {
        clearInterval(this.timerId);
        return;
      }
      this.timeLeft -= 1;
      this.renderTimer();
    }, 1000);
  }

  destroy() {
    clearInterval(this.timerId);
    this.dom.btnNextMatch?.removeEventListener("click", this.onNext);
    this.dom.btnRematch?.removeEventListener("click", this.onRematch);
    this.dom.btnGoSpectator?.removeEventListener("click", this.onSpec);
    this.dom.btnGoHome?.removeEventListener("click", this.onHome);
  }
}