# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev           # nodemon hot-reload (ts-node)
npm run build         # rm -rf dist && tsc
npm start             # node dist/server.js
npm test              # jest (src/__tests__/**/*.test.ts)
npm run db:migrate    # prisma migrate dev
npm run db:generate   # regenerate Prisma client after schema changes
npm run db:studio     # Prisma Studio UI
npm run registry:build       # rebuild ANAC registry from CSV
npm run registry:build-json  # rebuild ANAC registry from dados_aeronaves.json (extrai owner + operator)
```

## Architecture

Express + TypeScript backend. Polls up to three live flight data sources in parallel, filters results to Brazilian helicopter registrations (matched against the ANAC registry), persists São Paulo positions to PostgreSQL via Prisma, and serves a live in-memory cache plus historical queries.

### Data flow

1. `src/utils/scheduler.ts` runs `SaveAircraftUseCase` on startup and every `POLL_INTERVAL_MS` (default 30s), with a skip-if-running guard and 25s fetch timeout.
2. All configured sources (`DUMP1090_HOST`, `DUMP1090_HOST_2`, `DUMP1090_HOST_3`) are fetched in parallel. Results are merged by `mergeAircraft()` — when the same ICAO hex appears in multiple sources, the entry with more ADS-B messages wins.
3. `scheduler.ts` normalizes each source's response before merging:
   - **FR24 format** (`{ data: [...] }`) — detected via `Array.isArray(data.data)`, converted by `normalizeFR24()`. Uses `reg` (aircraft registration) as `flight` so ANAC registry matching works. Units already in ft/kt/ft-per-min.
   - **dump1090 / adsb.fi format** (`{ aircraft: [...] }` or `{ ac: [...] }`) — passed through as-is.
4. `SaveAircraftUseCase` (`src/use-cases.ts/save-aircrafts.ts`):
   - Accepts the unified `AircraftRaw[]` shape.
   - Discards aircraft that are on ground, missing hex/lat/lon, or with fewer than 1 ADS-B message.
   - **Classification**: looks up normalized callsign (uppercased, hyphens stripped) in `helicopterRegistry` (ANAC registry). Only aircraft whose registration matches a registry entry, or with ADS-B category `A7`, are kept.
   - Police aircraft and entries in `BLOCKED_CALLSIGNS` are silently dropped.
   - **Geographic filter (two levels)**:
     - `BR_BOUNDS` (lat −33.75…5.27, lon −73.99…−28.85) — aircraft outside Brazil are discarded; they never reach the live cache.
     - `SP_BOUNDS` (lat −24.01…−23.356, lon −46.826…−46.365) — only São Paulo aircraft are written to DB (`savePosition` + `saveDailyFlight` + `saveAircraft` in parallel).
   - All aircraft that pass the Brazil filter are added to the in-memory live cache (`src/lib/aircraft-cache.ts`), regardless of SP bounds. `GET /aircrafts` then filters the cache by `city === 'SP'` before returning (see `get-helicopters-use-case.ts`).
5. `src/utils/cleanup.ts` deletes positions older than the current BRT day at UTC 03:00 (BRT midnight) via a self-rescheduling `setTimeout`.

### ANAC registry

Loaded at startup from the `anac_registry` table in the database. Maps normalized registration (uppercased, no hyphens) → `{ owner, model, operator }`. Populated via `npm run registry:build` from the official ANAC CSV. Tests inject a small in-memory fixture instead.

### API routes

| Route | Rate limit | Description |
|---|---|---|
| `GET /aircrafts` | 10 req/10s | Live helicopters (in-memory cache) — returns only aircraft with `city='SP'` (São Paulo municipality) |
| `GET /aircrafts/today` | 30 req/60s | All aircraft seen today (BRT day) |
| `GET /aircrafts/history?date=YYYY-MM-DD` | 30 req/60s | Aircraft seen on a given BRT day |
| `GET /aircrafts/export?date=YYYY-MM-DD` | 30 req/60s | Same as history with last known position |
| `GET /aircrafts/:icao/route` | 30 req/60s | Position trail since BRT midnight |

All routes use `express-rate-limit`. The app sets `trust proxy 1` for the Render reverse proxy.

### Database (Prisma)

Schema in `prisma/schema.prisma`. Key models:
- **`aircraft`** — one row per ICAO hex. PK: `icao_hex`. Index on `last_seen DESC`.
- **`positions`** — append-only position trail. Cleaned nightly (older than current BRT day).
- **`daily_flights`** — one row per aircraft per BRT day per city. Gap > 15 min creates a new record. Used for history/export queries.
- **`anac_registry`** — ANAC helicopter registry. Loaded once at startup.

All timezone math: BRT = UTC−3. BRT midnight = UTC 03:00.

### Layer structure

```
src/
  app.ts                         # Express: helmet, CORS, rate limiters, routes
  server.ts                      # listen + Slow Loris guards (headersTimeout/requestTimeout)
  env/index.ts                   # Typed env — all process.env access goes here
  config/database.ts             # Prisma client singleton
  entities/models/               # TypeScript interfaces: AircraftRaw, AircraftDB, Dump1090Response
  repositories/
    aircrafts.repository.interface.ts
    db/aircrafts.ts              # Prisma implementation
  use-cases.ts/                  # Business logic (directory name ends in .ts — do not rename)
    save-aircrafts.ts            # Main ingest pipeline
    factory/                     # Wires use cases with repository + registry
  lib/
    aircraft-cache.ts            # In-memory LiveAircraft[] (updateCache / getCache)
    helicopter-registry.ts       # Loads ANAC registry from DB at startup
  utils/
    scheduler.ts                 # Polling loop + response normalizers (normalizeFR24, normalizeResponse — exported)
    cleanup.ts                   # Nightly position cleanup
    brt.ts                       # BRT timezone helpers (brtDateString, brtMidnightCutoff)
  __tests__/
    save-aircrafts.test.ts       # SaveAircraftUseCase unit tests (mocks repo + registry)
    scheduler-normalizers.test.ts # normalizeFR24 + normalizeResponse unit tests
    aircrafts-repository.test.ts  # BRT helpers + repository query tests (mocks Prisma)
worker/
  adsb-proxy.js                  # Cloudflare Worker — not currently used in production
  wrangler.toml
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — | Prisma pooled connection URL (required) |
| `DIRECT_URL` | — | Direct DB URL for Prisma migrations (required) |
| `PORT` | `3000` | Express listen port |
| `DUMP1090_HOST` | — | Primary ADS-B source URL (required) |
| `DUMP1090_HOST_2` | `""` | Secondary ADS-B source URL (optional) |
| `DUMP1090_HOST_3` | `""` | Tertiary ADS-B source URL (optional) |
| `POLL_INTERVAL_MS` | `5000` | Polling interval in ms (production: 30000) |
| `CORS_ORIGIN` | `""` | Allowed CORS origin (must match frontend URL exactly) |
| `FR24_TOKEN` | `""` | Bearer token for FlightRadar24 API |
| `ADSB_LOL_KEY` | `""` | Bearer token for adsb.lol API (optional — works without key) |
| `BLOCKED_CALLSIGNS` | `""` | CSV of registrations to suppress (e.g. `PRPUB,PSGER`) |
| `OPENSKY_USER` | `""` | OpenSky Network username (fallback, not used in production) |
| `OPENSKY_PASS` | `""` | OpenSky Network password (fallback, not used in production) |

### Recommended free sources for production (SP center: −23.5505, −46.6333, 60 nm)

| Source | URL pattern |
|---|---|
| adsb.fi | `https://opendata.adsb.fi/api/v2/lat/-23.5505/lon/-46.6333/dist/60` |
| airplanes.live | `https://api.airplanes.live/v2/point/-23.5505/-46.6333/60` |
| adsb.lol | `https://api.adsb.lol/v2/lat/-23.5505/lon/-46.6333/dist/60` |

All three are free, require no key, and cover the São Paulo metro area with minimal wasted data. Set them as `DUMP1090_HOST`, `DUMP1090_HOST_2`, `DUMP1090_HOST_3` respectively.

## Security notes

- Body size capped at 10 kb (`express.json({ limit: '10kb' })`).
- `BLOCKED_CALLSIGNS` and credentials must never be committed — set via platform env vars only.
- `trust proxy 1` is required on Render; remove it if deploying without a reverse proxy.
