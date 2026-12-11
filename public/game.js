import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-analytics.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  query,
  orderBy,
  limit,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

(() => {
  "use strict";

  // =========================================================================
  // 1. Firebase Initialization (Spark Plan Compatible)
  // =========================================================================
  const firebaseConfig = {
    apiKey: "AIzaSyAYQt9DPSHX2BiHxAiqyFkQav2PqWBZCWI",
    authDomain: "flappybird-c7bf7.firebaseapp.com",
    projectId: "flappybird-c7bf7",
    storageBucket: "flappybird-c7bf7.firebasestorage.app",
    messagingSenderId: "724521245442",
    appId: "1:724521245442:web:e0b050b8509a9afa2cc01b",
    measurementId: "G-PZQSJ6JM4V",
  };

  let app = null;
  let auth = null;
  let db = null;

  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    isAnalyticsSupported()
      .then((supported) => {
        if (supported) getAnalytics(app);
      })
      .catch(() => {});
  } catch (err) {
    console.warn("Firebase initialization failed; running in offline mode:", err);
  }

  // =========================================================================
  // 2. Local Preferences Storage (Nickname, Personal Best, Mute)
  // =========================================================================
  const STORAGE_KEYS = {
    NICKNAME: "flappy_arcade_nickname",
    BEST_SCORE: "flappy_arcade_best_score",
    MUTED: "flappy_arcade_muted",
  };

  const LocalPrefs = {
    getNickname() {
      return (localStorage.getItem(STORAGE_KEYS.NICKNAME) || "").trim();
    },

    setNickname(name) {
      const cleaned = sanitizeNickname(name);
      localStorage.setItem(STORAGE_KEYS.NICKNAME, cleaned);
      return cleaned;
    },

    getPersonalBest() {
      const val = Number.parseInt(localStorage.getItem(STORAGE_KEYS.BEST_SCORE) || "0", 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    },

    setPersonalBest(score) {
      localStorage.setItem(STORAGE_KEYS.BEST_SCORE, String(score));
    },

    isMuted() {
      return localStorage.getItem(STORAGE_KEYS.MUTED) === "1";
    },

    setMuted(muted) {
      localStorage.setItem(STORAGE_KEYS.MUTED, muted ? "1" : "0");
    },
  };

  function sanitizeNickname(raw) {
    const cleaned = String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .slice(0, 12);
    return cleaned || "ACE_PILOT";
  }

  // =========================================================================
  // 3. Cloud Leaderboard & Anonymous Auth Service
  // =========================================================================
  const MAX_LEADERBOARD_ENTRIES = 10;

  const cloudState = {
    uid: null,
    status: "OFFLINE", // "CLOUD" | "OFFLINE"
    entries: [],
    unsubscribeLeaderboard: null,
  };

  function setConnectionStatus(status) {
    cloudState.status = status;
    const isCloud = status === "CLOUD" && navigator.onLine;
    const display = isCloud ? "CLOUD" : "OFFLINE";

    els.connectionBadge.textContent = display;
    els.connectionBadge.classList.toggle("cloud", isCloud);
    els.connectionBadge.classList.toggle("offline", !isCloud);

    els.leaderboardNote.textContent = isCloud
      ? "Global Top 10 synced in real time via Cloud Firestore."
      : "Offline mode — local gameplay active. Cloud leaderboard unavailable.";
  }

  function subscribeToGlobalLeaderboard() {
    if (!db || cloudState.unsubscribeLeaderboard) return;

    const topQuery = query(
      collection(db, "leaderboard"),
      orderBy("bestScore", "desc"),
      limit(MAX_LEADERBOARD_ENTRIES)
    );

    cloudState.unsubscribeLeaderboard = onSnapshot(
      topQuery,
      (snapshot) => {
        const list = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          list.push({
            uid: docSnap.id,
            playerName: typeof data.playerName === "string" ? data.playerName : "ACE_PILOT",
            bestScore: typeof data.bestScore === "number" ? data.bestScore : 0,
          });
        });
        cloudState.entries = list;
        setConnectionStatus("CLOUD");
        renderLeaderboard();
      },
      (err) => {
        console.warn("Firestore leaderboard listener error:", err);
        setConnectionStatus("OFFLINE");
        renderLeaderboard();
      }
    );
  }

  async function submitNewBestToCloud(playerName, newBestScore) {
    if (!db || !cloudState.uid || newBestScore <= 0) return;

    const cleanName = sanitizeNickname(playerName);
    const playerRef = doc(db, "leaderboard", cloudState.uid);

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(playerRef);
        if (snap.exists()) {
          const existingScore = snap.data().bestScore;
          if (typeof existingScore === "number" && existingScore >= newBestScore) {
            // Never overwrite with a lower or equal score
            return;
          }
        }

        tx.set(playerRef, {
          playerName: cleanName,
          bestScore: newBestScore,
          updatedAt: serverTimestamp(),
        });
      });
      setConnectionStatus("CLOUD");
    } catch (err) {
      console.warn("Failed to update cloud personal best:", err);
      setConnectionStatus("OFFLINE");
    }
  }

  function initCloudSession() {
    if (!auth || !db) {
      setConnectionStatus("OFFLINE");
      return;
    }

    onAuthStateChanged(auth, (user) => {
      if (user) {
        cloudState.uid = user.uid;
        subscribeToGlobalLeaderboard();
      } else {
        cloudState.uid = null;
        signInAnonymously(auth).catch((err) => {
          console.warn("Anonymous sign-in failed; continuing offline:", err);
          setConnectionStatus("OFFLINE");
        });
      }
    });

    window.addEventListener("online", () => {
      if (cloudState.uid) {
        setConnectionStatus("CLOUD");
      }
    });
    window.addEventListener("offline", () => {
      setConnectionStatus("OFFLINE");
    });
  }

  // =========================================================================
  // 4. Retro Web Audio Synthesizer
  // =========================================================================
  class RetroSoundEngine {
    constructor(muted) {
      this.muted = muted;
      this.ctx = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    playTone(freqStart, freqEnd, duration, type = "square", volume = 0.08, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }

      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration);
    }

    flap() {
      this.playTone(280, 540, 0.09, "square", 0.06);
    }

    score() {
      this.playTone(660, 660, 0.07, "square", 0.07, 0);
      this.playTone(990, 990, 0.12, "square", 0.07, 0.06);
    }

    milestone() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => this.playTone(n, n, 0.1, "triangle", 0.09, i * 0.07));
    }

    crash() {
      this.playTone(190, 45, 0.28, "sawtooth", 0.11);
    }

    newBest() {
      const notes = [587.33, 739.99, 880, 1174.66];
      notes.forEach((n, i) => this.playTone(n, n, 0.12, "square", 0.07, i * 0.08));
    }
  }

  // =========================================================================
  // 5. Medals & Difficulty Curve
  // =========================================================================
  const MEDALS = [
    { min: 50, id: "platinum", name: "PLATINUM", icon: "💎" },
    { min: 30, id: "gold", name: "GOLD", icon: "🥇" },
    { min: 15, id: "silver", name: "SILVER", icon: "🥈" },
    { min: 5, id: "bronze", name: "BRONZE", icon: "🥉" },
  ];

  function getMedalForScore(score) {
    for (const medal of MEDALS) {
      if (score >= medal.min) return medal;
    }
    return { id: "none", name: "NO MEDAL", icon: "--" };
  }

  function getDifficultyParams(score) {
    const level = Math.floor(score / 5) + 1;
    const progress = Math.min(score, 60) / 60;
    return {
      level,
      pipeSpeed: 155 + progress * 95,
      pipeGap: 148 - progress * 34,
      spawnInterval: 1.55 - progress * 0.42,
    };
  }

  // =========================================================================
  // 6. DOM Elements
  // =========================================================================
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const els = {
    headerNickname: document.getElementById("headerNickname"),
    muteBtn: document.getElementById("muteBtn"),
    hudOverlay: document.getElementById("hudOverlay"),
    hudScore: document.getElementById("hudScore"),
    hudLevel: document.getElementById("hudLevel"),
    hudBest: document.getElementById("hudBest"),
    milestoneToast: document.getElementById("milestoneToast"),

    nicknameScreen: document.getElementById("nicknameScreen"),
    nicknameForm: document.getElementById("nicknameForm"),
    nicknameInput: document.getElementById("nicknameInput"),

    startScreen: document.getElementById("startScreen"),
    startNickname: document.getElementById("startNickname"),
    startBest: document.getElementById("startBest"),
    startBtn: document.getElementById("startBtn"),
    changeNicknameBtn: document.getElementById("changeNicknameBtn"),

    gameOverScreen: document.getElementById("gameOverScreen"),
    medalBadge: document.getElementById("medalBadge"),
    medalIcon: document.getElementById("medalIcon"),
    medalName: document.getElementById("medalName"),
    finalScore: document.getElementById("finalScore"),
    finalBest: document.getElementById("finalBest"),
    finalLevel: document.getElementById("finalLevel"),
    newBestBadge: document.getElementById("newBestBadge"),
    restartBtn: document.getElementById("restartBtn"),
    gameOverNicknameBtn: document.getElementById("gameOverNicknameBtn"),

    connectionBadge: document.getElementById("connectionBadge"),
    leaderboardNote: document.getElementById("leaderboardNote"),
    leaderboardList: document.getElementById("leaderboardList"),
  };

  // =========================================================================
  // 7. Game State & Constants
  // =========================================================================
  const GAME_W = canvas.width;
  const GAME_H = canvas.height;
  const GROUND_H = 84;
  const PLAYABLE_H = GAME_H - GROUND_H;

  const BIRD_PHYSICS = {
    x: 112,
    radius: 15,
    gravity: 1220,
    flapVelocity: -395,
    maxFallSpeed: 540,
  };

  const PIPE_WIDTH = 62;

  const STATE = {
    NICKNAME: "NICKNAME",
    START: "START",
    PLAYING: "PLAYING",
    GAME_OVER: "GAME_OVER",
  };

  const sound = new RetroSoundEngine(LocalPrefs.isMuted());

  const game = {
    mode: STATE.NICKNAME,
    nickname: LocalPrefs.getNickname(),
    personalBest: LocalPrefs.getPersonalBest(),
    score: 0,
    maxLevel: 1,
    bird: {
      y: PLAYABLE_H * 0.45,
      vy: 0,
      rotation: 0,
      wingPhase: 0,
    },
    pipes: [],
    particles: [],
    spawnTimer: 0,
    groundOffset: 0,
    cloudOffset: 0,
    cityOffset: 0,
    shakeTime: 0,
    gameOverAt: 0,
    toastTimer: 0,
    lastFrameTime: 0,
  };

  // =========================================================================
  // 8. UI & Screen Management
  // =========================================================================
  function updateMuteButton() {
    els.muteBtn.textContent = sound.muted ? "SFX: OFF" : "SFX: ON";
  }

  function toggleMute() {
    sound.muted = !sound.muted;
    LocalPrefs.setMuted(sound.muted);
    updateMuteButton();
  }

  function syncIdentityUI() {
    const name = game.nickname || "---";
    els.headerNickname.textContent = name;
    els.startNickname.textContent = name;
    els.startBest.textContent = String(game.personalBest);
    els.hudBest.textContent = `BEST ${game.personalBest}`;
  }

  function renderLeaderboard() {
    const entries = cloudState.entries;
    els.leaderboardList.innerHTML = "";

    if (entries.length === 0) {
      const empty = document.createElement("li");
      empty.className = "lb-empty";
      empty.textContent =
        cloudState.status === "CLOUD"
          ? "No cloud scores yet. Set a personal best to claim #1!"
          : "Waiting for cloud leaderboard... You can still play locally!";
      els.leaderboardList.appendChild(empty);
      return;
    }

    entries.forEach((entry, index) => {
      const li = document.createElement("li");
      li.className = "lb-row";
      if (cloudState.uid && entry.uid === cloudState.uid) {
        li.classList.add("highlight");
      }

      const rank = document.createElement("span");
      rank.className = "lb-rank";
      rank.textContent = `#${index + 1}`;

      const name = document.createElement("span");
      name.className = "lb-name";
      name.textContent = entry.playerName;

      const medal = document.createElement("span");
      medal.className = "lb-medal";
      const medalObj = getMedalForScore(entry.bestScore);
      medal.textContent = medalObj.id === "none" ? "" : medalObj.icon;
      medal.title = medalObj.name;

      const score = document.createElement("span");
      score.className = "lb-score";
      score.textContent = String(entry.bestScore);

      li.append(rank, name, medal, score);
      els.leaderboardList.appendChild(li);
    });
  }

  function showScreen(mode) {
    game.mode = mode;
    els.nicknameScreen.classList.toggle("hidden", mode !== STATE.NICKNAME);
    els.startScreen.classList.toggle("hidden", mode !== STATE.START);
    els.gameOverScreen.classList.toggle("hidden", mode !== STATE.GAME_OVER);
    els.hudOverlay.classList.toggle("hidden", mode !== STATE.PLAYING);

    if (mode === STATE.NICKNAME) {
      els.nicknameInput.value = game.nickname || "";
      setTimeout(() => els.nicknameInput.focus(), 30);
    }
  }

  function showToast(text) {
    els.milestoneToast.textContent = text;
    els.milestoneToast.classList.remove("hidden");
    game.toastTimer = 1.6;
  }

  // =========================================================================
  // 9. Gameplay Actions
  // =========================================================================
  function resetWorld() {
    game.score = 0;
    game.maxLevel = 1;
    game.pipes = [];
    game.particles = [];
    game.spawnTimer = 0.25;
    game.shakeTime = 0;
    game.bird.y = PLAYABLE_H * 0.44;
    game.bird.vy = 0;
    game.bird.rotation = 0;
    game.bird.wingPhase = 0;
    els.hudScore.textContent = "0";
    els.hudLevel.textContent = "LVL 1";
    els.hudBest.textContent = `BEST ${game.personalBest}`;
    els.milestoneToast.classList.add("hidden");
  }

  function startRun() {
    resetWorld();
    showScreen(STATE.PLAYING);
    flap();
  }

  function flap() {
    if (game.mode !== STATE.PLAYING) return;
    game.bird.vy = BIRD_PHYSICS.flapVelocity;
    sound.flap();
    spawnParticles(BIRD_PHYSICS.x - 10, game.bird.y + 6, "#ffffff", 5);
  }

  function spawnPipe() {
    const { pipeGap } = getDifficultyParams(game.score);
    const minTop = 58;
    const maxTop = PLAYABLE_H - pipeGap - 58;
    const topHeight = minTop + Math.random() * (maxTop - minTop);

    game.pipes.push({
      x: GAME_W + 10,
      topHeight,
      gap: pipeGap,
      passed: false,
    });
  }

  function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 110;
      game.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        size: 3 + Math.random() * 4,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        color,
      });
    }
  }

  function triggerGameOver() {
    if (game.mode === STATE.GAME_OVER) return;

    sound.crash();
    game.shakeTime = 0.26;
    game.gameOverAt = performance.now();
    spawnParticles(BIRD_PHYSICS.x, game.bird.y, "#ff4f6d", 18);

    const isNewBest = game.score > game.personalBest;
    if (isNewBest) {
      game.personalBest = game.score;
      LocalPrefs.setPersonalBest(game.personalBest);
      sound.newBest();
      submitNewBestToCloud(game.nickname, game.personalBest);
    }

    syncIdentityUI();

    const medal = getMedalForScore(game.score);
    els.medalBadge.className = `medal-badge ${medal.id}`;
    els.medalIcon.textContent = medal.icon;
    els.medalName.textContent = medal.name;
    els.finalScore.textContent = String(game.score);
    els.finalBest.textContent = String(game.personalBest);
    els.finalLevel.textContent = String(game.maxLevel);
    els.newBestBadge.classList.toggle("hidden", !isNewBest);

    showScreen(STATE.GAME_OVER);
  }

  // =========================================================================
  // 10. Update & Collision
  // =========================================================================
  function update(dt) {
    const bgSpeed = game.mode === STATE.PLAYING ? getDifficultyParams(game.score).pipeSpeed : 42;
    game.cloudOffset = (game.cloudOffset + bgSpeed * 0.15 * dt) % GAME_W;
    game.cityOffset = (game.cityOffset + bgSpeed * 0.32 * dt) % GAME_W;

    if (game.mode === STATE.PLAYING || game.mode === STATE.START) {
      game.groundOffset = (game.groundOffset + bgSpeed * dt) % 24;
    }

    if (game.shakeTime > 0) {
      game.shakeTime = Math.max(0, game.shakeTime - dt);
    }

    if (game.toastTimer > 0) {
      game.toastTimer -= dt;
      if (game.toastTimer <= 0) {
        els.milestoneToast.classList.add("hidden");
      }
    }

    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.life -= dt;
      if (p.life <= 0) {
        game.particles.splice(i, 1);
      }
    }

    if (game.mode === STATE.START || game.mode === STATE.NICKNAME) {
      game.bird.wingPhase += dt * 10;
      game.bird.y = PLAYABLE_H * 0.44 + Math.sin(performance.now() / 240) * 8;
      game.bird.rotation = 0;
      return;
    }

    if (game.mode !== STATE.PLAYING) {
      return;
    }

    const diff = getDifficultyParams(game.score);
    game.maxLevel = Math.max(game.maxLevel, diff.level);
    els.hudLevel.textContent = `LVL ${diff.level}`;

    game.bird.vy = Math.min(BIRD_PHYSICS.maxFallSpeed, game.bird.vy + BIRD_PHYSICS.gravity * dt);
    game.bird.y += game.bird.vy * dt;
    game.bird.wingPhase += dt * 16;

    const targetRot = Math.max(-0.48, Math.min(1.35, game.bird.vy / 380));
    game.bird.rotation += (targetRot - game.bird.rotation) * Math.min(1, dt * 12);

    if (game.bird.y - BIRD_PHYSICS.radius < 0) {
      game.bird.y = BIRD_PHYSICS.radius;
      game.bird.vy = 0;
    }
    if (game.bird.y + BIRD_PHYSICS.radius >= PLAYABLE_H) {
      game.bird.y = PLAYABLE_H - BIRD_PHYSICS.radius;
      triggerGameOver();
      return;
    }

    game.spawnTimer -= dt;
    if (game.spawnTimer <= 0) {
      spawnPipe();
      game.spawnTimer = diff.spawnInterval;
    }

    for (let i = game.pipes.length - 1; i >= 0; i--) {
      const pipe = game.pipes[i];
      pipe.x -= diff.pipeSpeed * dt;

      if (!pipe.passed && pipe.x + PIPE_WIDTH < BIRD_PHYSICS.x) {
        pipe.passed = true;
        game.score += 1;
        els.hudScore.textContent = String(game.score);

        if (game.score % 10 === 0) {
          sound.milestone();
          showToast(`MILESTONE: ${game.score} PTS!`);
          spawnParticles(BIRD_PHYSICS.x, game.bird.y - 20, "#ffd447", 14);
        } else {
          sound.score();
        }
      }

      const hitR = BIRD_PHYSICS.radius - 2;
      const inPipeX =
        BIRD_PHYSICS.x + hitR > pipe.x && BIRD_PHYSICS.x - hitR < pipe.x + PIPE_WIDTH;

      if (inPipeX) {
        const hitsTop = game.bird.y - hitR < pipe.topHeight;
        const hitsBottom = game.bird.y + hitR > pipe.topHeight + pipe.gap;
        if (hitsTop || hitsBottom) {
          triggerGameOver();
          return;
        }
      }

      if (pipe.x + PIPE_WIDTH < -10) {
        game.pipes.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // 11. Retro Canvas Rendering
  // =========================================================================
  function draw() {
    ctx.save();

    if (game.shakeTime > 0) {
      const mag = 6 * (game.shakeTime / 0.26);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    const sky = ctx.createLinearGradient(0, 0, 0, PLAYABLE_H);
    sky.addColorStop(0, "#1c3b70");
    sky.addColorStop(0.65, "#3a7bd5");
    sky.addColorStop(1, "#7cc6fe");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, GAME_W, PLAYABLE_H);

    ctx.fillStyle = "rgba(255,255,255,0.45)";
    for (let i = 0; i < 14; i++) {
      const sx = (i * 67 + 23) % GAME_W;
      const sy = (i * 31 + 14) % 130;
      ctx.fillRect(sx, sy, 2, 2);
    }

    drawClouds(game.cloudOffset);
    drawSkyline(game.cityOffset);

    for (const pipe of game.pipes) {
      drawPipe(pipe);
    }

    for (const p of game.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    drawGround(game.groundOffset);
    drawBird();

    ctx.restore();
  }

  function drawClouds(offset) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    const clouds = [
      { x: 40, y: 85, w: 64 },
      { x: 185, y: 120, w: 80 },
      { x: 320, y: 70, w: 58 },
    ];
    for (const c of clouds) {
      const x = ((c.x - offset + GAME_W) % (GAME_W + 90)) - 90;
      ctx.fillRect(x, c.y, c.w, 16);
      ctx.fillRect(x + 10, c.y - 10, c.w - 20, 12);
    }
  }

  function drawSkyline(offset) {
    const base = PLAYABLE_H;
    const buildings = [
      { w: 34, h: 68 },
      { w: 26, h: 46 },
      { w: 42, h: 86 },
      { w: 30, h: 58 },
      { w: 38, h: 74 },
      { w: 28, h: 42 },
    ];
    const patternW = buildings.reduce((sum, b) => sum + b.w + 6, 0);

    for (let rep = 0; rep < 3; rep++) {
      let cursor = rep * patternW - (offset % patternW);
      for (const b of buildings) {
        if (cursor + b.w >= 0 && cursor <= GAME_W) {
          ctx.fillStyle = "#20365c";
          ctx.fillRect(Math.round(cursor), base - b.h, b.w, b.h);
          ctx.fillStyle = "#ffd447";
          for (let wy = base - b.h + 8; wy < base - 10; wy += 12) {
            ctx.fillRect(Math.round(cursor) + 6, wy, 4, 4);
            if (b.w > 30) {
              ctx.fillRect(Math.round(cursor) + b.w - 10, wy, 4, 4);
            }
          }
        }
        cursor += b.w + 6;
      }
    }
  }

  function drawPipe(pipe) {
    const capH = 22;
    const capOverhang = 4;

    const drawSegment = (x, y, w, h, capAtBottom) => {
      if (h <= 0) return;
      ctx.fillStyle = "#2ecc51";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#7cf293";
      ctx.fillRect(x + 6, y, 8, h);
      ctx.fillStyle = "#1b8a34";
      ctx.fillRect(x + w - 12, y, 12, h);
      ctx.strokeStyle = "#0b2e13";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      const capY = capAtBottom ? y + h - capH : y;
      ctx.fillStyle = "#36d95b";
      ctx.fillRect(x - capOverhang, capY, w + capOverhang * 2, capH);
      ctx.fillStyle = "#8af7a1";
      ctx.fillRect(x - capOverhang + 6, capY + 2, 8, capH - 4);
      ctx.fillStyle = "#1b8a34";
      ctx.fillRect(x + w + capOverhang - 12, capY + 2, 10, capH - 4);
      ctx.strokeRect(x - capOverhang, capY, w + capOverhang * 2, capH);
    };

    drawSegment(pipe.x, 0, PIPE_WIDTH, pipe.topHeight, true);
    const bottomY = pipe.topHeight + pipe.gap;
    drawSegment(pipe.x, bottomY, PIPE_WIDTH, PLAYABLE_H - bottomY, false);
  }

  function drawGround(offset) {
    ctx.fillStyle = "#4de96e";
    ctx.fillRect(0, PLAYABLE_H, GAME_W, 14);

    ctx.fillStyle = "#28a745";
    for (let x = -24; x < GAME_W + 24; x += 24) {
      ctx.fillRect(Math.round(x - offset), PLAYABLE_H + 3, 12, 8);
    }

    ctx.fillStyle = "#c89b54";
    ctx.fillRect(0, PLAYABLE_H + 14, GAME_W, GROUND_H - 14);

    ctx.fillStyle = "#a67b3b";
    ctx.fillRect(0, PLAYABLE_H + 14, GAME_W, 4);

    ctx.fillStyle = "#0b2e13";
    ctx.fillRect(0, PLAYABLE_H, GAME_W, 3);
  }

  function drawBird() {
    ctx.save();
    ctx.translate(BIRD_PHYSICS.x, game.bird.y);
    ctx.rotate(game.bird.rotation);

    ctx.fillStyle = "#ffd447";
    ctx.strokeStyle = "#141414";
    ctx.lineWidth = 3;
    ctx.fillRect(-15, -13, 30, 26);
    ctx.strokeRect(-15, -13, 30, 26);

    ctx.fillStyle = "#fff1a8";
    ctx.fillRect(-10, -10, 18, 6);

    const wingY = Math.sin(game.bird.wingPhase) > 0 ? -2 : 3;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-11, wingY, 14, 9);
    ctx.strokeRect(-11, wingY, 14, 9);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(4, -9, 9, 9);
    ctx.strokeRect(4, -9, 9, 9);
    ctx.fillStyle = "#111111";
    ctx.fillRect(9, -6, 3, 4);

    ctx.fillStyle = "#ff6b35";
    ctx.fillRect(12, 0, 10, 8);
    ctx.strokeRect(12, 0, 10, 8);

    ctx.restore();
  }

  // =========================================================================
  // 12. Main Loop & Input Handlers
  // =========================================================================
  function loop(timestamp) {
    if (!game.lastFrameTime) game.lastFrameTime = timestamp;
    const rawDt = (timestamp - game.lastFrameTime) / 1000;
    game.lastFrameTime = timestamp;
    const dt = Math.min(rawDt, 0.05);

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function handlePrimaryAction() {
    if (game.mode === STATE.PLAYING) {
      flap();
    } else if (game.mode === STATE.START) {
      startRun();
    } else if (game.mode === STATE.GAME_OVER) {
      if (performance.now() - game.gameOverAt > 350) {
        startRun();
      }
    }
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handlePrimaryAction();
  });

  window.addEventListener("keydown", (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === "INPUT" || activeTag === "TEXTAREA") {
      return;
    }

    if (e.code === "KeyM") {
      e.preventDefault();
      toggleMute();
      return;
    }

    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      if (!e.repeat) {
        handlePrimaryAction();
      }
      return;
    }

    if (e.code === "Enter" && (game.mode === STATE.START || game.mode === STATE.GAME_OVER)) {
      e.preventDefault();
      handlePrimaryAction();
    }
  });

  els.muteBtn.addEventListener("click", toggleMute);

  els.nicknameForm.addEventListener("submit", (e) => {
    e.preventDefault();
    game.nickname = LocalPrefs.setNickname(els.nicknameInput.value);
    syncIdentityUI();
    showScreen(STATE.START);
  });

  els.startBtn.addEventListener("click", startRun);
  els.restartBtn.addEventListener("click", startRun);

  els.changeNicknameBtn.addEventListener("click", () => showScreen(STATE.NICKNAME));
  els.gameOverNicknameBtn.addEventListener("click", () => showScreen(STATE.NICKNAME));

  // =========================================================================
  // 13. Bootstrap
  // =========================================================================
  updateMuteButton();
  syncIdentityUI();
  renderLeaderboard();
  resetWorld();
  initCloudSession();

  if (game.nickname) {
    showScreen(STATE.START);
  } else {
    showScreen(STATE.NICKNAME);
  }

  requestAnimationFrame(loop);
})();
