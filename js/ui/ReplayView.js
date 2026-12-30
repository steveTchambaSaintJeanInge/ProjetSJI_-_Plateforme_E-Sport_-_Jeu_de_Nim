/**
 * js/replays.js — Moteur et contrôleur UI de la page Replays (Vanilla JS ES6+)
 *
 * Compatible avec :
 * - Format natif PlateauNim.exportReplayJSON() (version, config.rows, config.mode, players[], actions[], result)
 * - Format historique moves[] (initialBoard, modeInitial, players{A,B}, moves[])
 * - Intégration optionnelle avec StorageService.js, CookieSessionService.js, PeerService.js et ArenaJoueur.js
 */

export const REPLAYS_STORAGE_KEY = "nim_p2p_replays_v1";
export const REPLAYS_CHANNEL_NAME = "nim-p2p-replays-sync";

/**
 * Normalise un objet replay (natif PlateauNim ou legacy moves[]) vers une structure interne uniforme.
 * @param {object} raw
 * @returns {object}
 */
export function normalizeReplayData(raw = {}) {
  if (!raw || typeof raw !== "object") {
    return {
      matchId: "REPLAY-VIDE",
      playedAt: new Date().toISOString(),
      modeInitial: "MBOUTMAN",
      players: [],
      playerLabels: { A: "Joueur A", B: "Joueur B" },
      initialBoard: [],
      moves: [],
      result: null
    };
  }

  // Cas 1 : format natif PlateauNim.exportReplayJSON()
  if (Array.isArray(raw.actions)) {
    const playersArr = Array.isArray(raw.players) ? raw.players : [];
    const playerById = new Map(playersArr.map((p) => [String(p.id), p.name]));
    const initialBoard = Array.isArray(raw.config?.rows) ? [...raw.config.rows] : [];
    const modeInitial = raw.config?.mode || raw.modeInitial || "MBOUTMAN";

    const moves = raw.actions.map((act, idx) => {
      const actorName =
        act.playerName ||
        playerById.get(String(act.playerId)) ||
        act.actor ||
        `Joueur ${idx + 1}`;
      const boardAfter = Array.isArray(act.rowsAfter)
        ? [...act.rowsAfter]
        : Array.isArray(act.boardAfter)
          ? [...act.boardAfter]
          : [...initialBoard];

      return {
        index: Number(act.step ?? act.index ?? idx + 1),
        actor: actorName,
        playerId: act.playerId ?? null,
        type: act.type === "MOVE" ? "TAKE" : (act.type || "TAKE"),
        rawType: act.type || "MOVE",
        count: Number(act.amount ?? act.count ?? 0),
        decisionMs:
          act.decisionMs === undefined || act.decisionMs === null
            ? null
            : Number(act.decisionMs),
        modeAfter: act.modeAfter || modeInitial,
        boardBefore: Array.isArray(act.rowsBefore) ? [...act.rowsBefore] : [],
        boardAfter,
        prevHash: act.prevHash || "",
        hash: act.hash || "",
        timestamp: act.timestamp || null
      };
    });

    return {
      version: raw.version || "1.0",
      matchId: raw.matchId || `match-${Date.now()}`,
      matchType: raw.matchType || "local",
      tournamentId: raw.tournamentId ?? null,
      playedAt: raw.completedAt || raw.createdAt || raw.playedAt || new Date().toISOString(),
      modeInitial,
      players: playersArr,
      playerLabels: {
        A: playersArr[0]?.name || "Joueur A",
        B: playersArr[1]?.name || "Joueur B"
      },
      initialBoard,
      moves,
      result: raw.result || null
    };
  }

  // Cas 2 : format legacy moves[]
  const playersObj = raw.players && !Array.isArray(raw.players) ? raw.players : {};
  return {
    version: raw.version || "1.0",
    matchId: raw.matchId || `match-${Date.now()}`,
    matchType: raw.matchType || "local",
    tournamentId: raw.tournamentId ?? null,
    playedAt: raw.playedAt || new Date().toISOString(),
    modeInitial: raw.modeInitial || "MBOUTMAN",
    players: Array.isArray(raw.players) ? raw.players : [],
    playerLabels: {
      A: playersObj.A || "Joueur A",
      B: playersObj.B || "Joueur B"
    },
    initialBoard: Array.isArray(raw.initialBoard) ? [...raw.initialBoard] : [],
    moves: Array.isArray(raw.moves) ? [...raw.moves] : [],
    result: raw.result || null
  };
}

/**
 * Sauvegarde un replay dans localStorage (anti-doublon / mise à jour par matchId)
 * et notifie les autres onglets via BroadcastChannel.
 */
export function persistMatchReplay(
  replayOrArena,
  storageKey = REPLAYS_STORAGE_KEY,
  channelName = REPLAYS_CHANNEL_NAME
) {
  const rawReplay =
    typeof replayOrArena?.exportReplayJSON === "function"
      ? replayOrArena.exportReplayJSON()
      : replayOrArena;
  if (!rawReplay || !rawReplay.matchId) return null;

  const existing = readSavedReplays(storageKey);
  const idx = existing.findIndex((r) => r.matchId === rawReplay.matchId);
  if (idx >= 0) {
    existing[idx] = rawReplay;
  } else {
    existing.unshift(rawReplay);
  }
  writeSavedReplays(existing, storageKey);

  if (typeof BroadcastChannel !== "undefined") {
    const ch = new BroadcastChannel(channelName);
    ch.postMessage({ type: "REPLAY_IMPORTED", payload: rawReplay });
    ch.close();
  }
  return rawReplay;
}

/**
 * Branche automatiquement l'enregistrement d'un replay sur l'événement `arena:end`
 * d'une instance ArenaJoueur. Retourne une fonction de nettoyage.
 */
export function attachArenaReplayPersistence(
  arenaJoueur,
  storageKey = REPLAYS_STORAGE_KEY,
  channelName = REPLAYS_CHANNEL_NAME
) {
  if (!arenaJoueur || typeof arenaJoueur.addEventListener !== "function") {
    return () => {};
  }
  const handler = () => {
    persistMatchReplay(arenaJoueur, storageKey, channelName);
  };
  arenaJoueur.addEventListener("arena:end", handler);
  return () => arenaJoueur.removeEventListener("arena:end", handler);
}

/**
 * Affiche le plateau du jeu de Nim en mode lecture seule pour une diapositive (slide).
 */
export function renderReplayBoard(
  container,
  rows = [],
  activeRowIndex = -1,
  selectedCount = 0
) {
  if (!container) return;
  container.innerHTML = "";

  rows.forEach((count, rowIdx) => {
    const rowDiv = document.createElement("div");
    rowDiv.className = `nim-row ${rowIdx === activeRowIndex ? "active-row" : ""}`;

    const header = document.createElement("div");
    header.className = "nim-row-header";
    header.textContent = `Ligne ${rowIdx + 1} · ${count} bâtonnet(s)`;

    const sticksWrap = document.createElement("div");
    sticksWrap.className = "sticks-wrap";

    for (let i = 0; i < count; i++) {
      const stick = document.createElement("span");
      stick.className = "stick readonly";
      if (rowIdx === activeRowIndex && i >= count - selectedCount) {
        stick.classList.add("removed-preview");
      }
      sticksWrap.appendChild(stick);
    }

    rowDiv.append(header, sticksWrap);
    container.appendChild(rowDiv);
  });
}

/**
 * Calcule une empreinte SHA-256 hexadécimale via Web Crypto API.
 */
async function sha256Hex(text) {
  if (!window.crypto?.subtle || !window.isSecureContext) {
    return null;
  }
  const buf = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hashBuf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Moteur de lecture coup par coup (slides) et de vérification cryptographique.
 */
export class ReplayEngine {
  constructor(replayData) {
    this.rawData = replayData;
    this.data = normalizeReplayData(replayData);
    this.stepIndex = 0;
  }

  get totalSlides() {
    return (this.data?.moves?.length ?? 0) + 1;
  }

  next() {
    if (this.stepIndex < this.totalSlides - 1) this.stepIndex += 1;
    return this.getCurrentSlide();
  }

  prev() {
    if (this.stepIndex > 0) this.stepIndex -= 1;
    return this.getCurrentSlide();
  }

  goTo(index) {
    this.stepIndex = Math.max(0, Math.min(index, this.totalSlides - 1));
    return this.getCurrentSlide();
  }

  getCurrentSlide() {
    const moves = this.data?.moves ?? [];
    if (this.stepIndex === 0) {
      const initialBoard = [...(this.data?.initialBoard ?? [])];
      return {
        slide: 1,
        total: this.totalSlides,
        label: "Début de partie",
        actor: "—",
        type: "INIT",
        count: 0,
        activeRowIndex: initialBoard.findIndex((n) => n > 0),
        board: initialBoard,
        mode: this.data?.modeInitial ?? "MBOUTMAN",
        decisionMs: null,
        suspect: false,
        hash: "GENESIS",
        prevHash: null
      };
    }

    const move = moves[this.stepIndex - 1];
    const boardAfter = [...(move.boardAfter ?? [])];
    const decisionMs = move.decisionMs == null ? null : Number(move.decisionMs);

    return {
      slide: this.stepIndex + 1,
      total: this.totalSlides,
      label: `Coup #${move.index} — ${move.actor} (${move.type})`,
      actor: move.actor ?? "?",
      type: move.type ?? "TAKE",
      count: Number(move.count ?? 0),
      activeRowIndex: boardAfter.findIndex((n) => n > 0),
      board: boardAfter,
      mode: move.modeAfter ?? this.data?.modeInitial ?? "MBOUTMAN",
      decisionMs,
      suspect: decisionMs !== null && decisionMs < 150,
      hash: move.hash ?? "",
      prevHash: move.prevHash ?? ""
    };
  }

  async verifyChain() {
    const moves = this.data?.moves ?? [];
    if (moves.length === 0) {
      return { valid: true, reason: "Aucun coup à vérifier" };
    }

    const hasAnyHash = moves.some((m) => Boolean(m.hash));
    if (!hasAnyHash) {
      return {
        valid: true,
        partial: true,
        reason: "Empreintes SHA-256 absentes (export brut)"
      };
    }

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (i > 0 && m.prevHash && m.prevHash !== moves[i - 1].hash) {
        return {
          valid: false,
          brokenAt: m.index ?? i + 1,
          reason: "Chaînage SHA-256 rompu"
        };
      }

      if (m.hash) {
        const payload = JSON.stringify({
          index: m.index,
          actor: m.actor,
          type: m.type,
          count: m.count,
          modeAfter: m.modeAfter,
          boardAfter: m.boardAfter,
          prevHash: m.prevHash
        });
        const digest = await sha256Hex(payload);
        if (digest && digest !== m.hash) {
          return {
            valid: false,
            brokenAt: m.index ?? i + 1,
            reason: "Empreinte SHA-256 non concordante"
          };
        }
      }
    }

    return { valid: true, reason: "Chaîne SHA-256 valide" };
  }
}

export function replayToCsv(replayData) {
  const norm = normalizeReplayData(replayData);
  const headers = [
    "matchId",
    "index",
    "actor",
    "type",
    "count",
    "decisionMs",
    "modeAfter",
    "boardAfter",
    "prevHash",
    "hash"
  ];

  const escape = (val) => {
    const s = String(val ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = (norm.moves ?? []).map((m) =>
    [
      norm.matchId ?? "",
      m.index ?? "",
      m.actor ?? "",
      m.type ?? "",
      m.count ?? 0,
      m.decisionMs ?? "",
      m.modeAfter ?? "",
      JSON.stringify(m.boardAfter ?? []),
      m.prevHash ?? "",
      m.hash ?? ""
    ]
      .map(escape)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\n");
}

export function csvToReplay(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("CSV de replay vide ou invalide.");
  }

  const splitCsvLine = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };

  const moves = [];
  let matchId = "IMPORT-CSV";
  let modeInitial = "MBOUTMAN";

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (i === 1 && cols[0]) matchId = cols[0];
    if (i === 1 && cols[6]) modeInitial = cols[6];

    let boardAfter = [];
    try {
      boardAfter = JSON.parse(cols[7] || "[]");
    } catch {
      boardAfter = [];
    }

    moves.push({
      index: Number(cols[1] || i),
      actor: cols[2] || "Joueur",
      type: cols[3] || "TAKE",
      count: Number(cols[4] || 0),
      decisionMs: cols[5] === "" ? null : Number(cols[5]),
      modeAfter: cols[6] || modeInitial,
      boardAfter,
      prevHash: cols[8] || "",
      hash: cols[9] || ""
    });
  }

  return {
    matchId,
    playedAt: new Date().toISOString(),
    modeInitial,
    players: { A: "Joueur A", B: "Joueur B" },
    initialBoard: moves[0]?.boardAfter ? [...moves[0].boardAfter] : [5, 4, 3],
    moves,
    result: null
  };
}

function triggerDownload(filename, mimeType, content) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readSavedReplays(storageKey = REPLAYS_STORAGE_KEY) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSavedReplays(replays, storageKey = REPLAYS_STORAGE_KEY) {
  localStorage.setItem(storageKey, JSON.stringify(replays));
}

const DEFAULT_DEMO_REPLAY = {
  version: "1.0",
  matchId: "MATCH-2026-DEMO",
  playedAt: "2026-12-30T13:00:00Z",
  config: {
    mode: "MBOUTMAN",
    rows: [6, 5, 4, 3],
    maxRemovePerTurn: 4,
    jokersEnabled: true,
    turnDuration: 15
  },
  players: [
    { id: "player_1", name: "TchambaMSK" },
    { id: "player_3", name: "Baak" }
  ],
  actions: [
    {
      step: 1,
      turn: 1,
      type: "MOVE",
      playerId: "player_1",
      playerName: "TchambaMSK",
      rowIndex: 0,
      amount: 2,
      modeBefore: "MBOUTMAN",
      modeAfter: "MBOUTMAN",
      rowsBefore: [6, 5, 4, 3],
      rowsAfter: [4, 5, 4, 3],
      decisionMs: 3100
    },
    {
      step: 2,
      turn: 2,
      type: "JOKER",
      playerId: "player_3",
      playerName: "Baak",
      rowIndex: null,
      amount: 0,
      modeBefore: "MBOUTMAN",
      modeAfter: "DONMAN",
      rowsBefore: [4, 5, 4, 3],
      rowsAfter: [4, 5, 4, 3],
      decisionMs: 140
    }
  ],
  result: { winnerId: "player_1", loserId: "player_3", mode: "DONMAN", reason: "last_stick_taken" }
};

export class ReplaysController {
  constructor(root = document, options = {}) {
    this.root = root;
    this.storage = options.storage || null;
    this.sessionService = options.sessionService || null;
    this.peerService = options.peerService || null;

    this.channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(options.channelName || REPLAYS_CHANNEL_NAME)
        : null;

    const saved = readSavedReplays();
    const requestedMatchId = new URLSearchParams(window.location?.search || "").get("matchId");
    const matchedSaved = requestedMatchId
      ? saved.find((r) => r.matchId === requestedMatchId)
      : null;

    this.engine = new ReplayEngine(
      options.initialReplay || matchedSaved || saved[0] || DEFAULT_DEMO_REPLAY
    );

    this.cacheDom();
    this.bindEvents();
    this.renderSessionHeader();
    this.render();
  }

  $(sel) {
    return this.root.querySelector(sel);
  }

  cacheDom() {
    this.dom = {
      fileInput: this.$("#replay-file-input"),
      exportJsonBtn: this.$("#export-replay-json"),
      exportCsvBtn: this.$("#export-replay-csv"),
      importStatsBtn: this.$("#import-replay-stats"),
      prevBtn: this.$("#replay-prev"),
      nextBtn: this.$("#replay-next"),
      slideIndicator: this.$("#replay-slide-indicator"),
      matchMeta: this.$("#replay-match-meta"),
      modeBadge: this.$("#replay-mode-badge"),
      timingBadge: this.$("#replay-timing-badge"),
      integrityBadge: this.$("#replay-integrity-badge"),
      board: this.$("#replay-board"),
      moveSummary: this.$("#replay-move-summary"),
      hashText: this.$("#replay-hash-text"),
      peerStatus: this.$("[role='status']")
    };
  }

  getActiveUser() {
    if (this.sessionService?.getUser) {
      return this.sessionService.getUser();
    }
    if (this.storage?.getActivePlayerId) {
      const activeId = this.storage.getActivePlayerId();
      const profiles = this.storage.getProfiles ? this.storage.getProfiles() : [];
      return profiles.find((p) => p.id === activeId || p.name === activeId) || null;
    }
    return null;
  }

  renderSessionHeader() {
    if (!this.dom.peerStatus) return;
    const user = this.getActiveUser();
    const peerId = this.peerService?.peerId || "NIM-892F";
    const statusLabel = this.peerService?.isConnected ? "En ligne" : "Local";
    const userPart = user
      ? ` · Joueur: ${user.displayName || user.name} (${user.elo ?? 1200} pts)`
      : "";
    this.dom.peerStatus.textContent = `P2P: ${statusLabel} · Peer ID: ${peerId}${userPart}`;
  }

  bindEvents() {
    this.onFileChange = async () => {
      const file = this.dom.fileInput?.files?.[0];
      if (!file) return;
      const text = await file.text();

      try {
        const data = file.name.toLowerCase().endsWith(".csv")
          ? csvToReplay(text)
          : JSON.parse(text);
        this.engine = new ReplayEngine(data);
        await this.render();
      } catch (err) {
        if (this.dom.integrityBadge) {
          this.dom.integrityBadge.textContent = `Erreur import : ${err.message}`;
        }
      }
    };

    this.onPrev = () => {
      this.engine.prev();
      this.render();
    };

    this.onNext = () => {
      this.engine.next();
      this.render();
    };

    this.onExportJson = () => {
      const id = this.engine.data?.matchId || "replay";
      triggerDownload(
        `${id}.json`,
        "application/json",
        JSON.stringify(this.engine.rawData || this.engine.data, null, 2)
      );
    };

    this.onExportCsv = () => {
      const id = this.engine.data?.matchId || "replay";
      triggerDownload(`${id}.csv`, "text/csv;charset=utf-8", replayToCsv(this.engine.data));
    };

    this.onImportStats = () => {
      const rawMatch = this.engine.rawData || this.engine.data;
      const normMatch = this.engine.data;
      if (!normMatch?.matchId) return;

      const saved = readSavedReplays();
      if (saved.some((m) => m.matchId === normMatch.matchId)) {
        if (this.dom.integrityBadge) {
          this.dom.integrityBadge.textContent = `Déjà enregistré (${normMatch.matchId})`;
        }
        return;
      }

      saved.unshift(rawMatch);
      writeSavedReplays(saved);

      if (this.storage?.getProfiles && this.storage?.saveProfiles && normMatch.result) {
        const activeUser = this.getActiveUser();
        if (activeUser) {
          const profiles = this.storage.getProfiles();
          const idx = profiles.findIndex(
            (p) => p.id === activeUser.id || p.name === activeUser.name
          );
          if (idx >= 0) {
            const profile = profiles[idx];
            const winnerId = normMatch.result.winnerId;
            const winnerName = normMatch.result.winner;
            const isWin =
              (winnerId && String(winnerId) === String(profile.id)) ||
              (winnerName && winnerName === profile.name);
            const delta = Number(normMatch.result.delta ?? (isWin ? 5 : -5));
            profile.elo = Number(profile.elo ?? 1200) + delta;
            profile.stats = profile.stats || { wins: 0, losses: 0, draws: 0, gamesPlayed: 0 };
            profile.stats.gamesPlayed += 1;
            if (isWin) profile.stats.wins += 1;
            else profile.stats.losses += 1;
            this.storage.saveProfiles(profiles);
          }
        }
      }

      this.channel?.postMessage({ type: "REPLAY_IMPORTED", payload: rawMatch });
      this.renderSessionHeader();

      if (this.dom.integrityBadge) {
        this.dom.integrityBadge.textContent = `Importé et synchronisé (${normMatch.matchId})`;
      }
    };

    this.onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowLeft") {
        this.engine.prev();
        this.render();
      } else if (e.key === "ArrowRight") {
        this.engine.next();
        this.render();
      }
    };

    this.onAuthChange = () => this.renderSessionHeader();
    this.onPeerChange = () => this.renderSessionHeader();

    this.onChannelMessage = (event) => {
      if (event.data?.type === "REPLAY_IMPORTED" && event.data.payload?.matchId) {
        const incoming = event.data.payload;
        const saved = readSavedReplays();
        if (!saved.some((m) => m.matchId === incoming.matchId)) {
          saved.unshift(incoming);
          writeSavedReplays(saved);
        }
      }
    };

    this.dom.fileInput?.addEventListener("change", this.onFileChange);
    this.dom.prevBtn?.addEventListener("click", this.onPrev);
    this.dom.nextBtn?.addEventListener("click", this.onNext);
    this.dom.exportJsonBtn?.addEventListener("click", this.onExportJson);
    this.dom.exportCsvBtn?.addEventListener("click", this.onExportCsv);
    this.dom.importStatsBtn?.addEventListener("click", this.onImportStats);
    document.addEventListener("keydown", this.onKeyDown);
    this.channel?.addEventListener("message", this.onChannelMessage);

    this.sessionService?.addEventListener?.("auth:ready", this.onAuthChange);
    this.sessionService?.addEventListener?.("auth:login", this.onAuthChange);
    this.sessionService?.addEventListener?.("auth:logout", this.onAuthChange);
    this.peerService?.addEventListener?.("peer:open", this.onPeerChange);
    this.peerService?.addEventListener?.("peer:disconnected", this.onPeerChange);
    this.peerService?.addEventListener?.("peer:close", this.onPeerChange);
  }

  async render() {
    const slide = this.engine.getCurrentSlide();
    const data = this.engine.data || {};

    if (this.dom.slideIndicator) {
      this.dom.slideIndicator.textContent = `Slide ${slide.slide} / ${slide.total}`;
    }
    if (this.dom.prevBtn) this.dom.prevBtn.disabled = this.engine.stepIndex <= 0;
    if (this.dom.nextBtn) {
      this.dom.nextBtn.disabled = this.engine.stepIndex >= this.engine.totalSlides - 1;
    }

    if (this.dom.matchMeta) {
      this.dom.matchMeta.textContent = `${data.matchId || "MATCH"} · ${data.playerLabels?.A || "A"} vs ${data.playerLabels?.B || "B"}`;
    }
    if (this.dom.modeBadge) {
      this.dom.modeBadge.textContent = `Mode : ${slide.mode}`;
    }
    if (this.dom.timingBadge) {
      if (slide.decisionMs === null) {
        this.dom.timingBadge.textContent = "Temps : —";
      } else if (slide.suspect) {
        this.dom.timingBadge.textContent = `Comportement suspect détecté (${slide.decisionMs} ms < 150 ms)`;
      } else {
        this.dom.timingBadge.textContent = `Temps : ${slide.decisionMs} ms`;
      }
    }
    if (this.dom.moveSummary) {
      this.dom.moveSummary.textContent =
        slide.type === "INIT"
          ? "État initial du plateau"
          : `${slide.label} — ${slide.count} bâtonnet(s)`;
    }
    if (this.dom.hashText) {
      this.dom.hashText.textContent = slide.hash || "Non renseigné";
    }

    renderReplayBoard(
      this.dom.board,
      slide.board,
      slide.activeRowIndex,
      slide.type === "TAKE" ? slide.count : 0
    );

    const check = await this.engine.verifyChain();
    if (this.dom.integrityBadge) {
      this.dom.integrityBadge.textContent = check.valid
        ? check.partial
          ? `Intégrité : ${check.reason}`
          : "Intégrité : OK"
        : `Intégrité : ${check.reason} (coup #${check.brokenAt})`;
    }
  }

  destroy() {
    this.dom.fileInput?.removeEventListener("change", this.onFileChange);
    this.dom.prevBtn?.removeEventListener("click", this.onPrev);
    this.dom.nextBtn?.removeEventListener("click", this.onNext);
    this.dom.exportJsonBtn?.removeEventListener("click", this.onExportJson);
    this.dom.exportCsvBtn?.removeEventListener("click", this.onExportCsv);
    this.dom.importStatsBtn?.removeEventListener("click", this.onImportStats);
    document.removeEventListener("keydown", this.onKeyDown);
    this.channel?.removeEventListener("message", this.onChannelMessage);

    this.sessionService?.removeEventListener?.("auth:ready", this.onAuthChange);
    this.sessionService?.removeEventListener?.("auth:login", this.onAuthChange);
    this.sessionService?.removeEventListener?.("auth:logout", this.onAuthChange);
    this.peerService?.removeEventListener?.("peer:open", this.onPeerChange);
    this.peerService?.removeEventListener?.("peer:disconnected", this.onPeerChange);
    this.peerService?.removeEventListener?.("peer:close", this.onPeerChange);
    this.channel?.close();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (document.querySelector("#replay-board")) {
    window.__nimReplaysController = new ReplaysController(document);
  }
});
