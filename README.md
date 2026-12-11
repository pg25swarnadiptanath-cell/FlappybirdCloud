# Flappy Arcade (Retro Edition)

A retro arcade Flappy Bird-style browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript**, connected to **Firebase Anonymous Authentication** and **Cloud Firestore** for a shared real-time global leaderboard.

**Live Website:** https://flappybird-c7bf7.web.app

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
- **Shared Global Leaderboard (Real-Time):**
  - Displays the top 10 players from Cloud Firestore (`leaderboard` collection) using a real-time `onSnapshot` listener.
  - Shows a live **`CLOUD`** or **`OFFLINE`** connection status badge and seamlessly retains local gameplay if offline.

## Controls

| Input | Action |
| --- | --- |
| `Space` / `↑` / `W` | Flap (or start/restart on menu screens) |
| `Mouse Click` / `Touch Tap` | Flap (or start/restart on canvas) |
| `Enter` | Start / Play Again from menu screens |
| `M` | Toggle sound effects (mute/unmute) |

## Cloud Architecture

```text
.
├── .firebaserc        # Default Firebase project alias (flappybird-c7bf7)
├── firebase.json      # Firebase configuration (Firestore rules & public dir)
├── firestore.rules    # Strict Firestore security rules for /leaderboard/{userId}
├── .gitignore
├── README.md
└── public/
    ├── index.html     # Arcade cabinet markup, overlays, HUD, and Global Leaderboard panel
    ├── style.css      # Retro arcade styling, CLOUD/OFFLINE badges, and responsive layout
    └── game.js        # Game loop, Canvas renderer, Web Audio SFX, Firebase Auth & Firestore
```

### Firebase Integration Details

- **Authentication:** Uses **Firebase Anonymous Authentication** (`signInAnonymously`) so each player receives a persistent `uid` without a login wall.
- **Firestore Schema (`/leaderboard/{uid}`):**
  - Document ID: the authenticated player's `uid`
  - Fields: `playerName` (string, 1–12 chars), `bestScore` (integer > 0), `updatedAt` (`serverTimestamp()`)
- **Transaction-Safe Updates:** Cloud writes only trigger when the player beats their personal best, using `runTransaction` so a lower or equal score can never overwrite a higher score.
- **Real-Time Listener:** Uses `onSnapshot` on `query(collection(db, "leaderboard"), orderBy("bestScore", "desc"), limit(10))` to push updates automatically without polling.
- **Security Rules (`firestore.rules`):**
  - Authenticated users can read the leaderboard.
  - Users can only create or update their own `uid` document with valid field names/types, `updatedAt == request.time`, and strictly increasing `bestScore`.
  - Deletions and all other paths are denied.
- **Local Preferences (`localStorage`):** Pilot nickname (`flappy_arcade_nickname`), local personal best (`flappy_arcade_best_score`), and mute state (`flappy_arcade_muted`) are persisted locally for instant startup and offline play.

## Running Locally

Serve the `public/` directory with any static HTTP server, for example:

```bash
npx serve public
```

Then open the local URL shown in your terminal.

## Deploying to Firebase (Spark Plan)

1. Sign in to the Firebase CLI:
   ```bash
   firebase login
   ```
2. Deploy Firestore security rules and Firebase Hosting to `flappybird-c7bf7`:
   ```bash
   firebase deploy --only firestore:rules,hosting --project flappybird-c7bf7
   ```
3. Open the live site at https://flappybird-c7bf7.web.app.
