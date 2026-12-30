/**
 * js/stats.js — Tableau de bord statistique et courbe des Cories/ELO (Vanilla JS ES6+)
 *
 * Compatible avec les replays au format natif PlateauNim (actions[] + players[])
 * et au format legacy (moves[] + players{A,B}).
 */

import { StorageService } from "./StorageService.js";
import { normalizeReplayData, REPLAYS_STORAGE_KEY, REPLAYS_CHANNEL_NAME } from "./replays.js";

export function computePlayerStats(profile, replays = []) {
  const baseStats = profile?.stats || {
    wins: 0,
    losses: 0,
    draws: 0,
    gamesPlayed: 0
  };

  const wins = Number(baseStats.wins || 0);
  const losses = Number(baseStats.losses || 0);
  const gamesPlayed = Number(
    baseStats.gamesPlayed || wins + losses + Number(baseStats.draws || 0)
  );
  const winRate = gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 1000) / 10 : 0;
  const elo = Number(profile?.elo ?? 1200);

  const playerId = profile?.id ? String(profile.id) : "";
  const playerName = profile?.name || profile?.displayName || "";
  const durations = [];

  const normalizedReplays = replays.map((r) => normalizeReplayData(r));

  for (const match of normalizedReplays) {
    for (const move of match?.moves || []) {
      const matchesActor =
        (!playerId && !playerName) ||
        (playerId && move.playerId && String(move.playerId) === playerId) ||
        (playerName && move.actor === playerName);
      if (matchesActor && typeof move.decisionMs === "number" && !Number.isNaN(move.decisionMs)) {
        durations.push(move.decisionMs);
      }
    }
  }

  const avgDecisionMs =
    durations.length > 0
      ? Math.round(durations.reduce((acc, v) => acc + v, 0) / durations.length)
      : null;

  const relevantMatches = normalizedReplays.filter((m) => {
    if (!playerId && !playerName) return true;
    if (Array.isArray(m.players) && m.players.length > 0) {
      return m.players.some(
        (p) =>
          (playerId && String(p.id) === playerId) ||
          (playerName && p.name === playerName)
      );
    }
    return m?.playerLabels?.A === playerName || m?.playerLabels?.B === playerName;
  });

  const series = [];
  if (relevantMatches.length > 0) {
    const deltas = relevantMatches.map((m) => Number(m?.result?.delta ?? 0));
    const totalDelta = deltas.reduce((a, b) => a + b, 0);
    let cursor = elo - totalDelta;
    series.push({ label: "Début", score: cursor });
    relevantMatches.forEach((m, idx) => {
      cursor += Number(m?.result?.delta ?? 0);
      series.push({
        label: m.matchId || `Match ${idx + 1}`,
        score: cursor
      });
    });
  } else {
    series.push({ label: "Initial", score: 1200 });
    series.push({ label: "Actuel", score: elo });
  }

  return {
    elo,
    wins,
    losses,
    gamesPlayed,
    winRate,
    avgDecisionMs,
    series
  };
}

export function renderScoreChart(canvas, series = []) {
  if (!canvas || typeof canvas.getContext !== "function") return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.width || canvas.clientWidth || 640;
  const height = canvas.height || canvas.clientHeight || 240;
  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, width, height);

  const pad = { top: 24, right: 20, bottom: 34, left: 52 };
  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = Math.max(10, height - pad.top - pad.bottom);

  const scores = series.map((s) => Number(s.score ?? 1200));
  const minVal = Math.min(...scores, 0);
  const maxVal = Math.max(...scores, 1250);
  const span = Math.max(1, maxVal - minVal);

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top);
  ctx.lineTo(pad.left, pad.top + plotH);
  ctx.lineTo(pad.left + plotW, pad.top + plotH);
  ctx.stroke();

  ctx.strokeStyle = "#0284c7";
  ctx.lineWidth = 2.5;
  ctx.beginPath();

  series.forEach((pt, i) => {
    const x =
      series.length === 1
        ? pad.left + plotW / 2
        : pad.left + (i / (series.length - 1)) * plotW;
    const y = pad.top + plotH - ((Number(pt.score) - minVal) / span) * plotH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = "12px sans-serif";
  series.forEach((pt, i) => {
    const x =
      series.length === 1
        ? pad.left + plotW / 2
        : pad.left + (i / (series.length - 1)) * plotW;
    const y = pad.top + plotH - ((Number(pt.score) - minVal) / span) * plotH;

    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillText(String(pt.score), Math.max(4, x - 14), Math.max(14, y - 8));
    ctx.fillText(String(pt.label).slice(0, 10), Math.max(4, x - 18), height - 10);
  });
}

export class StatsController {
  constructor(root = document, options = {}) {
    this.root = root;
    this.storage = options.storage || new StorageService();
    this.sessionService = options.sessionService || null;
    this.channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(options.channelName || REPLAYS_CHANNEL_NAME)
        : null;

    this.cacheDom();
    this.bindEvents();
    this.render();
  }

  $(sel) {
    return this.root.querySelector(sel);
  }

  cacheDom() {
    this.dom = {
      playerSelect: this.$("#stats-player-select"),
      playerName: this.$("#stats-player-name"),
      eloValue: this.$("#stats-elo"),
      winRateValue: this.$("#stats-winrate"),
      avgTimeValue: this.$("#stats-avg-time"),
      gamesValue: this.$("#stats-games"),
      arcadeStatus: this.$("#stats-arcade-status"),
      leaderboardBody: this.$("#stats-leaderboard-body"),
      chartCanvas: this.$("#stats-score-chart")
    };
  }

  readReplays() {
    try {
      const raw = localStorage.getItem(REPLAYS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  resolveSelectedProfile(profiles) {
    const selectedId = this.dom.playerSelect?.value;
    if (selectedId) {
      const match = profiles.find((p) => p.id === selectedId);
      if (match) return match;
    }

    const activeId =
      this.sessionService?.getUser?.()?.id || this.storage.getActivePlayerId();
    if (activeId) {
      const active = profiles.find((p) => p.id === activeId || p.name === activeId);
      if (active) return active;
    }

    return profiles[0] || null;
  }

  populatePlayerSelect(profiles, currentProfile) {
    if (!this.dom.playerSelect) return;
    this.dom.playerSelect.innerHTML = "";
    profiles.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = `${p.displayName || p.name} (${p.elo ?? 1200} pts)`;
      if (currentProfile && p.id === currentProfile.id) {
        opt.selected = true;
      }
      this.dom.playerSelect.appendChild(opt);
    });
  }

  renderLeaderboard(profiles) {
    if (!this.dom.leaderboardBody) return;
    this.dom.leaderboardBody.innerHTML = "";

    const sorted = [...profiles].sort(
      (a, b) => Number(b.elo ?? 1200) - Number(a.elo ?? 1200)
    );

    sorted.forEach((p, idx) => {
      const tr = document.createElement("tr");
      const wins = Number(p.stats?.wins ?? 0);
      const losses = Number(p.stats?.losses ?? 0);
      tr.innerHTML = `
        <td>${idx + 1}</td>
        <td>${p.displayName || p.name}</td>
        <td>${p.elo ?? 1200}</td>
        <td>${wins}V / ${losses}D</td>
      `;
      this.dom.leaderboardBody.appendChild(tr);
    });
  }

  render() {
    const profiles = this.storage.getProfiles();
    const replays = this.readReplays();
    const current = this.resolveSelectedProfile(profiles);

    this.populatePlayerSelect(profiles, current);
    this.renderLeaderboard(profiles);

    const metrics = computePlayerStats(current, replays);

    if (this.dom.playerName) {
      this.dom.playerName.textContent = current
        ? current.displayName || current.name
        : "Aucun profil";
    }
    if (this.dom.eloValue) {
      this.dom.eloValue.textContent = `${metrics.elo} Cories`;
    }
    if (this.dom.winRateValue) {
      this.dom.winRateValue.textContent = `${metrics.winRate}%`;
    }
    if (this.dom.avgTimeValue) {
      this.dom.avgTimeValue.textContent =
        metrics.avgDecisionMs !== null ? `${metrics.avgDecisionMs} ms` : "—";
    }
    if (this.dom.gamesValue) {
      this.dom.gamesValue.textContent = String(metrics.gamesPlayed);
    }
    if (this.dom.arcadeStatus) {
      if (metrics.elo < 0) {
        this.dom.arcadeStatus.textContent = "Exclu (< 0 Corie — réinitialisation Organisateur)";
      } else if (metrics.elo <= 500) {
        this.dom.arcadeStatus.textContent = "Verrouillé Mboutman (<= 500 Cories)";
      } else {
        this.dom.arcadeStatus.textContent = "Éligible Mode Arcade";
      }
    }

    renderScoreChart(this.dom.chartCanvas, metrics.series);
  }

  bindEvents() {
    this.onSelectChange = () => this.render();
    this.onAuthChange = () => this.render();
    this.onStorageEvent = (e) => {
      if (
        e.key === StorageService.PROFILES_KEY ||
        e.key === StorageService.ACTIVE_PLAYER_KEY ||
        e.key === REPLAYS_STORAGE_KEY
      ) {
        this.render();
      }
    };
    this.onChannelMessage = (event) => {
      if (event.data?.type === "REPLAY_IMPORTED") {
        this.render();
      }
    };

    this.dom.playerSelect?.addEventListener("change", this.onSelectChange);
    window.addEventListener("storage", this.onStorageEvent);
    this.channel?.addEventListener("message", this.onChannelMessage);

    this.sessionService?.addEventListener?.("auth:ready", this.onAuthChange);
    this.sessionService?.addEventListener?.("auth:login", this.onAuthChange);
    this.sessionService?.addEventListener?.("auth:logout", this.onAuthChange);
  }

  destroy() {
    this.dom.playerSelect?.removeEventListener("change", this.onSelectChange);
    window.removeEventListener("storage", this.onStorageEvent);
    this.channel?.removeEventListener("message", this.onChannelMessage);

    this.sessionService?.removeEventListener?.("auth:ready", this.onAuthChange);
    this.sessionService?.removeEventListener?.("auth:login", this.onAuthChange);
    this.sessionService?.removeEventListener?.("auth:logout", this.onAuthChange);
    this.channel?.close();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (document.querySelector("#stats-score-chart") || document.querySelector("#stats-leaderboard-body")) {
    window.__nimStatsController = new StatsController(document);
  }
});
