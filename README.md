# Bambai Safar — Backend API

Node.js REST backend tailored specifically to **Bambai Safar** (game se maintenance, force update, push, banner aur multiplayer room jude hain; player ka save phone mein hi rehta hai).

One npm dependency (`ws`, for the multiplayer rooms); otherwise built-in Node.js modules (`node:http`, `node:sqlite`, `node:crypto`, `node:test`). Requires **Node.js >= 22.5** (tested on v24).

## Features (Game-Matched)

- **Auth & Guest Accounts**: Register, Login, instant Guest login (`driver_...`), and Guest → Registered upgrade. Passwords hashed with `scrypt` + random salt; HS256 JWT tokens.
- **Cloud Save Sync** (`/api/save`): Mirrors `localStorage['bambai-safar']` (`car`, `colors`, `time`, `wx`, `steer`, `q`, `tier`, `at`, `tasks`, `drives`, sliders, etc.). Economy fields (`money`, `due`, `challan`, `tripsCompleted`) stay **server-authoritative**.
- **Sawaari (Taxi Trips)** (`/api/sawaari/*`): Exact passengers (`Sudha aunty`, `Joshi ji`, `Raju`, `Meena`, `Kaka`, `Bansi bhai`), destinations (`Marine Drive`, `Gateway of India`, `CSMT`, etc.), and server-verified fare formula (`round((30 + (|dx| + |dz|) * 0.16) / 5) * 5`). Auto-deducts deferred challans when `money >= due + 50`.
- **Police & E-Challan** (`/api/challans/*`): All 9 offences (`red`, `wrong`, `speed`, `hit`, `kerb`, `horn`, `junk`, `cop`, `flee`) with exact fines, severity, and Hinglish havaldar lines. Supports `pay`, honest `plead` (50% cut or lecture for minor offences), and `defer` (`due`).
- **Garage & Chhotu Repair** (`/api/garage/*`): All 8 playable vehicles (`taxi`, `amby`, `maruti`, `van`, `jeep`, `auto`, `truck`, `bus`), repaint validation, and exact Chhotu Garage repair formula (`damageLevel * fix`, with partial-pay support if low on cash).
- **Places & Discovery** (`/api/places/*`): All 30 Mumbai areas/landmarks + 16 quick trip spawn spots, tracking each player's discovery progress.
- **Leaderboards** (`/api/leaderboard`): Sort by `trips`, `earnings`, `distance`, `places`, or `clean_driving`.
- **Meta & Quotes** (`/api/health`, `/api/config`, `/api/quotes`): Health check, game bootstrap config, Hinglish quotes, truck poems, and evening reminders.

## Quick Start

```bash
cd backend
npm install
cp .env.example .env   # optional; edit JWT_SECRET for persistent tokens
npm start              # starts on http://127.0.0.1:4000
```

Watch mode:

```bash
npm run dev
```

Run tests:

```bash
npm test
```

## Main Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | No | Server & DB health check |
| `GET` | `/api/config` | No | Game metadata & feature flags |
| `GET` | `/api/status` | No | Maintenance / force update (`?platform=android&build=12`) |
| `POST` | `/api/push/register`, `/api/push/unregister` | No | Save or drop a phone's push `token` |
| `WS` | `/ws` | Origin | Rooms of at most 10 players (`src/rooms.js`), in memory only |
| `GET` | `/api/banner/:id` | No | The banner picture |
| `POST` | `/api/admin/banner` | `X-Admin-Key` | Add a banner, at most 10 (`?mode=once\|always&link=https://...`, PNG/JPG/WebP up to 1 MB). `once`: a single time per phone; `always`: at every start of the game |
| `DELETE` | `/api/admin/banner/:id` | `X-Admin-Key` | Remove one banner |
| `GET` | `/api/admin/rooms` | `X-Admin-Key` | Rooms with the players in them |
| `GET` | `/admin` | Page | Admin page |
| `GET` / `PUT` | `/api/admin/live` | `X-Admin-Key` | Read / change maintenance and force update |
| `POST` | `/api/admin/push` | `X-Admin-Key` | Send a notification to every saved phone |
| `GET` | `/api/quotes` | No | Random quote, truck poem & reminders |
| `POST` | `/api/auth/register` | No | Create account (`username`, `password`, optional `displayName`) |
| `POST` | `/api/auth/login` | No | Login and get JWT token |
| `POST` | `/api/auth/guest` | No | Create instant guest account |
| `GET` | `/api/auth/me` | Yes | Current player profile |
| `PATCH` | `/api/auth/me` | Yes | Update `displayName` |
| `POST` | `/api/auth/upgrade` | Yes | Convert guest account to registered |
| `GET` | `/api/save` | Yes | Fetch cloud save |
| `PUT` / `PATCH` | `/api/save` | Yes | Sync settings, `car`, `colors`, `at`, `tasks` |
| `POST` | `/api/save/drive` | Yes | Record `distanceM`, `playSeconds`, `started`, `at` |
| `POST` | `/api/save/reset` | Yes | Reset save & history back to ₹500 start |
| `GET` | `/api/sawaari/meta` | No | Passengers & destinations |
| `POST` | `/api/sawaari/start` | Yes | Start passenger ride (`startX`, `startZ`, optional `destination`, `passengerId`) |
| `POST` | `/api/sawaari/complete` | Yes | Complete ride & award fare (auto-deducts due challans) |
| `POST` | `/api/sawaari/cancel` | Yes | Cancel active ride |
| `GET` | `/api/sawaari/history` | Yes | Recent trips |
| `GET` | `/api/challans/laws` | No | Traffic offence catalog |
| `GET` | `/api/challans` | Yes | List player challans (`?status=pending|paid|deferred|waived`) |
| `POST` | `/api/challans` | Yes | Issue challan (`offence`, optional `x`, `z`) |
| `POST` | `/api/challans/:id/pay` | Yes | Pay pending/deferred challan |
| `POST` | `/api/challans/:id/plead` | Yes | Plead once (no bribes — honest 50% cut or lecture) |
| `POST` | `/api/challans/:id/defer` | Yes | Defer fine into `due` |
| `GET` | `/api/garage/cars` | No | All 8 playable cars & repair multipliers |
| `POST` | `/api/garage/select` | Yes | Select active car (`carId`) |
| `POST` | `/api/garage/paint` | Yes | Paint supported car (`carId`, `color`) |
| `POST` | `/api/garage/repair` | Yes | Repair car at Chhotu Garage (`damageLevel`, optional `carId`) |
| `GET` | `/api/garage/repairs` | Yes | Repair history |
| `GET` | `/api/places` | No | 30 Mumbai areas/landmarks |
| `GET` | `/api/places/trips` | No | 16 quick trip locations |
| `POST` | `/api/places/visit` | Yes | Mark landmark visited (`placeName`) |
| `GET` | `/api/places/visited` | Yes | Player's visited places |
| `GET` | `/api/leaderboard` | No | `?by=trips|earnings|distance|places|clean_driving&limit=20` |

## Example Usage

```bash
# 1. Start as guest
curl -s -X POST http://127.0.0.1:4000/api/auth/guest

# 2. Fetch save
curl -s http://127.0.0.1:4000/api/save -H "Authorization: Bearer <TOKEN>"

# 3. Start a sawaari from Marine Drive to Gateway of India
curl -s -X POST http://127.0.0.1:4000/api/sawaari/start \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"startX":0,"startZ":760,"destination":"Gateway of India"}'
```

## Maintenance, force update, push

1. **Host the backend** on an HTTPS address with a disk that survives restarts (`DB_PATH`). Set `NODE_ENV=production`, `HOST=0.0.0.0`, `JWT_SECRET`, `ADMIN_KEY`, and `TRUST_PROXY=1` if the host puts a proxy in front.
2. Put that address in `frontend/.env.production` (`VITE_API=https://...`).
3. **Push (Android):** make a Firebase project, add the Android app `com.bambaisafar.assudani`, save `google-services.json` in `frontend/android/app/`. In Firebase: Project settings > Service accounts > Generate new private key; keep that file on the server only and point `FIREBASE_SERVICE_ACCOUNT` at it.
4. Raise `versionCode`, build with `npm run aab`, upload. Update the privacy policy page and the Data safety form first (`frontend/playstore/`).
5. Open `https://your-server/admin`.

Only builds made after step 2 listen to these switches. Raise the minimum build only after the new version is available to everyone on Play. If the server cannot be reached the game opens as usual.

### Hosting

`Dockerfile` runs on any host that takes a container (Railway, Render, Fly, a VPS). Give it:

- a **persistent disk mounted at `/data`** (banner, push tokens, switches);
- the variables `JWT_SECRET`, `ADMIN_KEY`, and `TRUST_PROXY=1` when the host puts HTTPS in front, which nearly all do;
- **one instance only** and no sleeping when idle.

The game uses plain WebSockets (`wss://your-server/ws`) on the same address. Socket.IO is not needed: phones have WebSocket built in, and reconnecting, rooms and heartbeats are in `frontend/src/net.js` and `src/rooms.js`.

**Rooms** need a host that allows WebSockets and keeps ONE process running: rooms live in that process, so do not start several copies. Try them with test drivers: `node tests/bots.mjs ws://127.0.0.1:4000/ws 5`.

## Notes

- SQLite database file is created automatically at `backend/data/bambai-safar.db` (configurable via `DB_PATH`).
- All economy rules (starting ₹500, taxi fare calculation, repair costs, challan fines, auto-deduct ₹50 buffer) match `frontend/src/`.
- Whenever you're ready to connect `frontend/`, you can add an optional API sync helper there pointing to `http://localhost:4000`.
