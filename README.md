# Solitaire | MobilityWare Klondike PWA

A fast, touch-optimized, offline-capable **MobilityWare-style Klondike Solitaire** clone built as a Progressive Web Application (PWA), live at [solitaire.beechem.dev](https://solitaire.beechem.dev) (alias: [solitare.beechem.dev](https://solitare.beechem.dev)). Features 3D card flip animations, realistic card foley & ascending foundation chimes, Winning Deals, Daily Challenges, monthly Jigsaw Puzzle events, Rank progression, customizable card decks/backs/backgrounds, and Google & GitHub sign-in with cloud stats sync.

![Solitaire PWA Icon](/public/icons/icon-192.png)

## Highlights

- **Klondike Gameplay & Animations**:
  - **3D Card Flip Animations** (`rotateY` 3D perspective turn) and staggered **Deal Riffle** animations
  - **Play Menu**: *Winning Deal* (guaranteed-solvable generator), *Random Shuffle*, *Replay Current Deal*, and *Daily Challenge*
  - **Turn 1 & Turn 3** draw modes + **Standard** and **Vegas** (`-$52` buy-in) scoring modes
  - Multi-card drag-and-drop, tap / double-click / keyboard auto-move, Left-Handed mode, Undo/Redo, Hint solver, and Auto Complete
  - Iconic cascading card bounce victory celebration + confetti
- **Keyboard Controls**:
  | Shortcut | Action |
  | --- | --- |
  | `Ctrl/Cmd+Z` | Undo last move |
  | `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` | Redo last undone move |
  | `H` | Show Hint — highlights the suggested source card(s) (`.hint-source`) and destination pile (`.hint-dest`) for 1600 ms; if no move exists but stock/waste cards remain, the stock glows instead |
  | `Enter` / `Space` on a focused card | Auto-move that card (`tryAutoMove`: best foundation, else best tableau column) |
  | Double-click a card | Same auto-move as above |
  | `Enter` / `Space` on the focused stock pile | Draw from stock (or recycle the waste pile) |

  Shortcuts are ignored while typing in an input/textarea/select, while composing (IME), or while a modal is open. Undo/Redo toolbar buttons are enabled/disabled to match `canUndo()` / `canRedo()`; any new move clears the redo stack.
- **Sound Effects**:
  - Web Audio paper-friction card flip & placement foley
  - Staggered 7-column deal riffle and stock recycle shuffle sounds
  - **13-Rank Ascending Foundation Chimes** (Ace through King musical progression)
- **Daily Challenges, Jigsaw Puzzles & Ranks**:
  - **Daily Crown Calendar**: Deterministic daily deals (Mulberry32-seeded per date) with monthly Bronze (5 days), Silver (10 days), and Gold (20 days) Trophies
  - **Monthly Jigsaw Puzzle Events**: A rotating catalog of **8 puzzles per month**, each a **12-piece (4×3)** board; winning a game unlocks 4 pieces, and a bonus piece can be claimed from the Puzzles modal. Theme sets rotate across the year (e.g. *Snowy Cabin*, *Tropical Cove*, *Autumn Cabin*, *Christmas Village*), with puzzle ids namespaced by year-month
  - **Rank Progression**: Player XP/Stars leveling and Rank Titles (*Apprentice* → *Grandmaster*, including *Solitaire Royalty*)
  - **Stats-modal Leaderboard**: A local, demo-seeded leaderboard — fixed rival entries with your own best score inserted — not a live online ranking
- **Card Designs & Table Backgrounds**:
  - **9 Card Deck Packs**: High Fantasy (default oil-painting court portraits), Greek Lovers, Vintage Pin-Up, Hentai Waifu, Kamasutra, Mushroom Waifus, Classic, Big Index (Modern), and Midnight
  - **7 Card Back Designs**: Blue Lattice, Red Lattice, Royal Crown, Fantasy Royalty, Ocean Wave, Emerald Crest, and Starlight Galaxy
  - **8 Table Backgrounds**: Classic Green Felt, Royal Blue Velvet, Casino Crimson, Mahogany Wood, Tropical Ocean, Starlight Sky, Royal Amethyst, and Midnight Obsidian
- **Authentication & Cloud Save Sync**: See [Authentication, Cloud Sync & Security](#authentication-cloud-sync--security) below.
  - Verified GitHub/Google OAuth (when OAuth apps are configured on the server), optional Firebase Auth, and clearly-labelled **unverified instant-profile** quick sign-ins
  - Local stats in `localStorage` plus per-user-token cloud sync (`/api/cloud/sync`)
  - **MobilityWare Save Importer**: Import stats directly from Android `.xml`, iOS `.plist`, `.sqlite`, or `.json` backups; export a JSON backup from the Stats modal

---

## Getting Started

Prerequisite: Node `^20.19.0 || >=22.12.0` (see `engines` in `package.json`), or Docker.

### Local Development

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure OAuth / admin token
cp .env.example .env   # set SOLITAIRE_ADMIN_TOKEN (openssl rand -hex 32)

# 3. Build production bundle (tsc && vite build)
npm run build

# 4. Start production server (http://127.0.0.1:3333, HOST/PORT env-overridable)
npm start

# Or run Vite dev server (http://localhost:3000, proxies /api to :3333)
npm run dev

# Run the test suite (34 tests: engine + server API, node:test via tsx)
npm test
npm audit --audit-level=high
```

| Command | What it runs |
| --- | --- |
| `npm run dev` | `vite` dev server on port 3000 (proxies `/api` → `http://127.0.0.1:3333`) |
| `npm run build` | `tsc && vite build` → `dist/` |
| `npm start` | `node server.js` — production Node API + static server (default `127.0.0.1:3333`) |
| `npm test` | `node --import tsx --test test/*.test.ts` — 34 tests (`test/engine.test.ts`, `test/server.test.ts`) |
| `npm run preview` | `vite preview` |

CI (`.github/workflows/ci.yml`) runs build + test + `npm audit --audit-level=high` on Node 22 for pushes/PRs to `main`. **Note:** GitHub Actions is currently blocked by an account-level billing lock — recent runs fail after ~3 s before any step executes ("log not found"), which is external to this repo. Local `npm run build`, `npm test`, and `npm audit --audit-level=high` are green and are the source of truth until billing is restored.

### Environment Variables

Copy `.env.example` to `.env` (`server.js` loads it manually) and set:

| Variable | Required | Purpose |
| --- | --- | --- |
| `SOLITAIRE_ADMIN_TOKEN` | Yes for OAuth setup | Required `X-Admin-Token` header for `POST /api/auth/configure`; also the fallback per-user sync secret |
| `SOLITAIRE_SYNC_SECRET` | No | Dedicated HMAC-SHA256 secret for per-user cloud-sync tokens; falls back to `SOLITAIRE_ADMIN_TOKEN` when unset |
| `GITHUB_API_BASE` | No | GitHub API base override for the instant-profile lookup (mainly for tests); defaults to `https://api.github.com` |
| `TRUST_PROXY` | No | Set to `1` **only** behind a trusted reverse proxy, so forwarded `Host`/`Proto` headers are honored for OAuth callback URLs |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | For verified GitHub OAuth | Server-side GitHub OAuth app credentials |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | For verified Google OAuth | Server-side Google OAuth app credentials |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | No | Optional Firebase Auth configuration (used only when configured; the working placeholder values in `.env.example` leave Firebase disabled) |
| `HOST` / `PORT` | No | Bind address/port for `node server.js` (defaults `127.0.0.1:3333`) |

---

## Authentication, Cloud Sync & Security

### Sign-in modes

- **Verified OAuth** — when `GITHUB_*` / `GOOGLE_*` credentials are configured, sign-in redirects through the provider (`/api/auth/github`, `/api/auth/google` + callbacks) and the returned profile is trusted. Optional Firebase Auth (popup) is used instead when `VITE_FIREBASE_*` is configured.
- **Unverified instant profiles** — when OAuth credentials are *not* configured, quick sign-in looks up a **public** GitHub profile by username (`GET /api/auth/github/profile`) or accepts a typed Google email (`POST /api/auth/google/profile`). **These do not prove ownership of the account** — anyone who knows a username/email can appear as that user. They are labelled everywhere: warning banners on the server-rendered popup pages, an "unverified instant profile" note and "(unverified)" titles in the auth modal, and a `GITHUB/GOOGLE UNVERIFIED` provider badge (vs `VERIFIED`) in the UI. Responses carry `unverified: true`.

### Cloud stats sync (`/api/cloud/sync`)

Stats are stored locally (`localStorage`, key `solitaire_stats_v1`) and merged with the cloud copy on sign-in (highest progress wins per field).

- Non-guest users authenticate with a **per-user sync token**: `HMAC-SHA256(uid)` under `SOLITAIRE_SYNC_SECRET` (falling back to `SOLITAIRE_ADMIN_TOKEN`). The server derives and attaches `syncToken` to verified/unverified sign-in responses; the client sends it as `Authorization: Bearer <token>` (an `X-Sync-Token` header is also accepted; `?token=` is a GET-only fallback).
- **Missing token → `401`** ("sync token required"); **token for a different uid → `403`**. If no sync secret is configured on the server, non-guest sync returns `401`.
- Guest uids (`guest`, `guest_*`, `guest-*`) remain unauthenticated for backward compatibility.
- A token for one user never authorizes another user's stats.

### GitHub instant-profile endpoint errors

`GET /api/auth/github/profile?username=…` proxies the GitHub API (base overridable via `GITHUB_API_BASE`):

- Success → `200` with `{ user: { …, unverified: true, syncToken? } }`
- Upstream `404` → `404` unchanged ("GitHub user not found")
- Any other upstream failure (including `403`/`429` rate limits) → **`502`**, with `upstreamStatus` / `Retry-After` surfaced when present — the server never fabricates a user on upstream error. Network failures also return `502`.

### Hardening

- `POST /api/auth/configure` (writes OAuth secrets to `.env`) requires the `X-Admin-Token` header matching `SOLITAIRE_ADMIN_TOKEN`; unauthenticated calls return `401`. Only allowlisted env keys are writable, values are sanitized against newline/key injection (`escapeForEnvFile`), and `.env` is written with mode `0600`.
- OAuth popup `postMessage` results are accepted only from the app's own origin with the expected message type, on both the server-rendered popup pages and the client listener; user objects are sanitized (length caps, provider whitelist, `http(s)`-only photo URLs) before use.
- Server-rendered HTML/JSON escapes user data (`escapeHtml`, `safeJsonForScript`); the static file server rejects path traversal outside `dist/`; responses set `X-Content-Type-Options: nosniff` and `X-Frame-Options: SAMEORIGIN`.
- Set `TRUST_PROXY=1` only behind a trusted reverse proxy (nginx/Cloudflare).

---

## PWA & Deployment

- **PWA**: `public/manifest.webmanifest` (standalone display, 192/512 icons) + `public/sw.js` service worker precache for offline play. The production server serves `index.html`, the manifest, and `sw.js` with revalidation-friendly cache headers and long-lived immutable caching for hashed assets.
- **Docker**: Multi-stage `Dockerfile` (Node 22 Alpine) builds the app, then runs `server.js` plus nginx (self-contained, non-root config in `nginx-main.conf`) on port 80, proxying `/api/` to `127.0.0.1:3333`. `docker-compose.yml` publishes `8085:80`, mounts a `solitaire-data` volume at `/app/data` (cloud saves), and runs read-only. `.dockerignore` excludes `.env`, `node_modules`, `dist`, `data/`, and `Images/` from images.
- **Bare metal**: `nginx.conf` is a standalone nginx config serving the built `dist/` and proxying `/api` to `:3333` for hosts `solitaire.beechem.dev` / `solitare.beechem.dev`.

---

## Project Structure

```
17_Solitaire/
├── .env.example            # Env template (admin/sync secrets, OAuth, optional Firebase)
├── .gitignore
├── GEMINI.md               # Project context guide (ignored by git)
├── README.md               # This document
├── package.json            # Node dependencies & build scripts (build = tsc && vite build)
├── server.js               # Production HTTP server: static dist/, GitHub/Google OAuth, instant profiles, /api/cloud/sync
├── tsconfig.json           # TypeScript configuration
├── vite.config.ts          # Vite dev server (:3000) with /api proxy to :3333
├── nginx.conf              # Bare-metal Nginx config (static + /api proxy to :3333)
├── nginx-main.conf         # Docker Nginx main config (self-contained, non-root)
├── Dockerfile              # Container: Node API (server.js) + Nginx on :80
├── docker-compose.yml      # Docker compose (8085:80, solitaire-data volume, read-only)
├── .dockerignore           # Excludes .env, node_modules, dist, data/, Images/ from images
├── .github/workflows/ci.yml# CI: build + test + audit on Node 22 (see billing-lock note above)
├── test/                   # node:test suites via tsx (34 tests)
│   ├── engine.test.ts      # Deck/engine: undo/redo, hints, tryAutoMove, daily, winning deals
│   └── server.test.ts      # Server API: auth configure, cloud-sync tokens, GitHub profile 502s, traversal, popup hardening
├── index.html              # PWA HTML shell, HUD, toolbar (Undo/Redo/Hint) & modals
├── public/
│   ├── manifest.webmanifest# PWA manifest
│   ├── sw.js               # Offline service worker (precache)
│   ├── robots.txt
│   ├── cards/              # Court-card artwork packs (fantasy, greek, pinup, hentai, kamasutra, mario-waifu, …)
│   └── icons/              # Vector SVG & PNG PWA icons (192, 512)
└── src/
    ├── main.ts             # Application controller, modals, keyboard shortcuts, hint highlight, state sync
    ├── style.css           # Table themes, 3D animations, card faces & backs, hint highlights
    ├── cardDeckMario.ts    # Mushroom Waifus deck artwork data
    ├── vite-env.d.ts       # Vite environment types
    ├── auth/
    │   ├── authService.ts  # Firebase + backend OAuth, unverified instant profiles, origin-checked postMessage
    │   ├── statsSync.ts    # Local stats, ranks, monthly puzzles, cloud sync with per-user Bearer token
    │   └── importer.ts     # MobilityWare XML/Plist/SQLite/JSON save importer
    ├── game/
    │   ├── types.ts        # Card, GameState (history + redoStack), Animation, and Progression types
    │   ├── deck.ts         # Deck generator, shuffler & Winning Deal generator
    │   ├── dailyChallenge.ts # Deterministic Mulberry32 daily challenge dealer
    │   ├── engine.ts       # Klondike & Vegas rules, tryAutoMove, findAllHints/getHint, undo/redo, auto-finish
    │   ├── dragDrop.ts     # Pointer/touch drag-and-drop, tap & double-click auto-move, keyboard activation
    │   ├── puzzleArt.ts    # Procedural jigsaw puzzle artwork
    │   ├── sound.ts        # Synthesized paper foley & ascending chimes
    │   └── animator.ts     # Cascading card bounce physics & confetti
    └── ui/
        └── cardRenderer.ts # 3D card flipper & court-card renderer (9 deck packs)
```

---

## License

MIT © [Evan Beechem](https://beechem.dev)
