# Flappy Arcade (Retro Edition)

A retro arcade Flappy Bird-style browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript** (no frameworks, external game engines, or backend dependencies).

## Features

- **Retro Arcade Styling:** CRT bezel, subtle scanline overlay, parallax clouds and skyline, scrolling ground, animated bird, and particle effects.
- **Nickname Entry & Pilot Identity:** Prompts for a pilot tag (up to 12 characters: `A-Z`, `0-9`, `_`, `-`) before launch, with a **Change Pilot** option on the Start and Game Over screens.
- **Score Tracking & Increasing Difficulty:**
  - Difficulty level increases every 5 points (`LVL 1` upward), smoothly increasing pipe speed, tightening pipe gaps, and shortening spawn intervals.
  - Milestone celebrations every 10 points.
- **Medals & Personal Best:**
  - 🥉 **Bronze:** 5+ points
  - 🥈 **Silver:** 15+ points
  - 🥇 **Gold:** 30+ points
  - 💎 **Platinum:** 50+ points
- **Retro Sound Effects:** Synthesized 8-bit audio via the browser Web Audio API (flap, score, milestone, crash, new best) with an `SFX: ON / OFF` mute toggle.
- **Local Leaderboard Panel:** Displays the top 10 runs saved locally on your device, clearly labeled **LOCAL ONLY**, with a `RESET` button.

## Controls

| Input | Action |
| --- | --- |
| `Space` / `↑` / `W` | Flap (or start/restart on menu screens) |
| `Mouse Click` / `Touch Tap` | Flap (or start/restart on canvas) |
| `Enter` | Start / Play Again from menu screens |
| `M` | Toggle sound effects (mute/unmute) |

## Architecture

```text
.
├── .gitignore
├── README.md
└── public/
    ├── index.html   # Arcade cabinet markup, overlays (Nickname, Start, Game Over), and Leaderboard panel
    ├── style.css    # Retro arcade styling, HUD, medal badges, and responsive layout
    └── game.js      # Game loop, physics, Canvas renderer, Web Audio SFX, and LocalStore adapter
```

### Cloud-Ready Storage Adapter

All persistence in `public/game.js` is isolated behind the `LocalStore` object (`getNickname`, `setNickname`, `getPersonalBest`, `setPersonalBest`, `isMuted`, `setMuted`, `getLeaderboard`, `submitScore`, `clearLeaderboard`). This keeps the game loop and rendering decoupled so a cloud backend (such as Firebase) can be plugged in later without rewriting core gameplay.

## Current `localStorage` Implementation

Right now, all player data is stored **locally in the browser** via `localStorage`:

- `flappy_arcade_nickname` — Saved pilot tag
- `flappy_arcade_best_score` — Personal best score
- `flappy_arcade_local_leaderboard` — JSON array of top 10 local runs (`id`, `nickname`, `score`, `level`, `medal`, `createdAt`)
- `flappy_arcade_muted` — Sound mute preference (`"1"` or `"0"`)

## Running Locally

Serve the `public/` directory with any static HTTP server, for example:

```bash
npx serve public
```

Then open the local URL shown in your terminal.
