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

1. `src/utils/scheduler.ts` runs `SaveAircraftUseCase` on startup and every `POLL_INTERVAL_MS` (default 5 s; production: 30 s), with a skip-if-running guard and 25 s fetch timeout.
2. `DUMP1090_HOST` is the **primary** source; `DUMP1090_HOST_2` and `DUMP1090_HOST_3` are backups. The primary is fetched first. Backups are only activated (in parallel, then merged by `mergeAircraft()`) when the primary returns zero results — e.g. when it is rate-limited, offline, or in backoff. `mergeAircraft()` deduplicates by ICAO hex (lowercase) and keeps the entry with more ADS-B messages.
3. `scheduler.ts` normalizes each source's response before merging:
   - **FR24 format** (`{ data: [...] }`) — detected via `Array.isArray(data.data)`, converted by `normalizeFR24()`. Uses `f.reg?.trim() || f.callsign?.trim()` as `flight` so ANAC registry matching works. Units already in ft/kt/ft-per-min.
   - **dump1090 / adsb.fi format** (`{ aircraft: [...] }` or `{ ac: [...] }`) — passed through as-is.
4. `SaveAircraftUseCase` (`src/use-cases.ts/save-aircrafts.ts`):
   - Accepts a `Dump1090Response` (scheduler extracts `response.aircraft ?? response.ac`).
   - Discards aircraft missing `hex` or `lat/lon` (no identity / no position to render).
   - Aircraft on ground (`ground=true` / `on_ground=true`) are **kept** — transponder active means engine running; they appear on the map with `on_ground=1` and contribute to noise calculations.
   - **Classification** (any one signal suffices):
     1. Callsign or `r` field matches a registration in `helicopterRegistry` (ANAC registry — `Set<string>` loaded from DB at startup).
     2. ICAO type code (`t` field) is in `HELICOPTER_TYPE_CODES` (`src/lib/helicopter-types.ts` — ICAO Doc 8643 designators).
     3. ADS-B category field equals `A7`.
   - For aircraft identified only by type code or `A7` (no ANAC match), fewer than 1 ADS-B message triggers discard to avoid ghost detections.
   - Entries in `BLOCKED_CALLSIGNS` are silently dropped.
   - **Geographic filter (three levels)**:
     - `BR_BOUNDS` (lat −33.75…5.27, lon −73.99…−28.85) — aircraft outside Brazil are discarded entirely.
     - `SP_STATE_BOUNDS` (lat −25.32…−19.78, lon −53.11…−44.16) — aircraft outside the state of São Paulo are discarded; they never reach the cache.
     - `SP_CITY_BOUNDS` (lat −24.01…−23.356, lon −46.826…−46.365) — São Paulo municipality aircraft are written to DB (`savePosition` + `saveDailyFlight` + `saveAircraft` in parallel) and tagged `city='SP'`. Aircraft that pass BR + SP_STATE but fail SP_CITY get `savePosition` only (no `daily_flight`) and are cached with `city='SP_STATE'`.
   - `GET /aircrafts` returns the full cache (both `city='SP'` and `city='SP_STATE'`); no additional city filter is applied by `GetHelicoptersUseCase`.
5. `src/utils/cleanup.ts` runs nightly at BRT midnight (UTC 03:00) via a self-rescheduling `setTimeout`. Each run deletes: (a) `Position` records older than the current BRT day, (b) `DailyFlight` records whose `flight_date` falls before the first day of the current BRT month, and (c) `NoiseDailyDistrict` records before the same BRT month start. History is therefore limited to the current calendar month.

### ANAC registry

Loaded at startup from the `anac_registry` table in the database into a `Set<string>` of normalized registrations (uppercased, hyphens stripped). Used as a membership test in `SaveAircraftUseCase`. Populated via `npm run registry:build` from the official ANAC CSV. Tests inject a small in-memory `Set` fixture instead.

### API routes

| Route | Rate limit | Description |
|---|---|---|
| `GET /aircrafts` | 10 req/10s | Live helicopters (in-memory cache) — returns all aircraft (both `city='SP'` and `city='SP_STATE'`) |
| `GET /aircrafts/today` | 30 req/60s | All aircraft seen today (BRT day) |
| `GET /aircrafts/history?date=YYYY-MM-DD` | 30 req/60s | Aircraft seen on a given BRT day |
| `GET /aircrafts/noise/districts?date=YYYY-MM-DD` | 30 req/60s | Noise exposure by district (default: current BRT day), ordered by `max_residents70 DESC` |
| `GET /aircrafts/:icao/route` | 30 req/60s | Position trail since BRT midnight |

All routes use `express-rate-limit`. Optional `API_KEY` env var enables `X-Api-Key` authentication on all routes. The app sets `trust proxy 1` for the Render reverse proxy.

### Database (Prisma)

Schema in `prisma/schema.prisma`. Key models:
- **`Aircraft`** — one row per ICAO hex. PK: `icao_hex`. Index on `last_seen DESC`.
- **`Position`** — append-only position trail. Cleaned nightly (older than current BRT day). Written for all SP_STATE aircraft (not just municipality).
- **`DailyFlight`** (table: `daily_flights`) — one row per aircraft per BRT day per city. Stores `first_seen`, `last_seen`, `last_lat/lon/alt`. Gap > 15 min creates a new record. Cleaned monthly (previous months deleted). Used for history queries. Written only for `city='SP'` aircraft.
- **`AnacRegistry`** — ANAC helicopter registry. Loaded once at startup into a `Set<string>`.
- **`NoiseDailyDistrict`** (table: `noise_daily_districts`) — cumulative noise exposure per district per BRT day. PK: `(flight_date, district_code)`. Also stores `district_name`, `sec60/70/80`, `person_sec70`, `updated_at`. `max_residents60/70/80` updated via `GREATEST` — never decreases.

All timezone math: BRT = UTC−3. BRT midnight = UTC 03:00.

### Layer structure

```
src/
  app.ts                         # Express: helmet, CORS, rate limiters, routes
  server.ts                      # listen + Slow Loris guards (headersTimeout/requestTimeout)
  env/index.ts                   # Typed env — all process.env access goes here
  config/database.ts             # Prisma client singleton
  entities/models/               # TypeScript interfaces: AircraftRaw, AircraftDB, Dump1090Response
  middlewares/
    api-key.ts                   # X-Api-Key auth (enabled only when API_KEY env var is set)
  repositories/
    aircrafts.repository.interface.ts            # IAircraftsRepository = union of the three below
    read-aircrafts.repository.interface.ts       # IReadAircraftsRepository (findToday, findByDate, findRoute)
    write-aircrafts.repository.interface.ts      # IWriteAircraftsRepository (savePosition, saveDailyFlight, saveAircraft)
    cleanup.repository.interface.ts             # ICleanupAircraftsRepository (deleteOldPositions, deleteOldDailyFlights)
    noise-districts.repository.interface.ts     # INoiseDistrictsRepository (increment, getByDate, deleteOldNoise)
    db/
      aircrafts.ts               # Prisma implementation; implements IAircraftsRepository
      noise-districts.ts         # INSERT … ON CONFLICT DO UPDATE SET max_residents = GREATEST(…); deleteOldNoise
  use-cases.ts/                  # Business logic (directory name ends in .ts — do not rename)
    save-aircrafts.ts            # Main ingest pipeline; injects cacheUpdate + ComputeExposureFn; noise extracted to persistNoiseExposure()
    get-helicopters-use-case.ts
    get-today-aircrafts-use-case.ts
    get-aircraft-history-use-case.ts
    get-aircraft-route-use-case.ts
    get-noise-districts-use-case.ts
    factory/                     # Wires use cases with repository + registry
  lib/
    aircraft-cache.ts            # In-memory LiveAircraft[] (updateCache / getCache)
    helicopter-registry.ts       # Loads ANAC registry from DB at startup → Set<string>
    helicopter-types.ts          # HELICOPTER_TYPE_CODES — ICAO Doc 8643 type designators for helicopters
    noise-model.ts               # ISO 9613-2: noiseRadiusM, overlapFraction, effectiveAltFt, SECTOR_R
    sector-grid.ts               # 26 889-sector grid + computeDistrictExposure + loadSectorGrid
  utils/
    scheduler.ts                 # Polling loop + response normalizers (normalizeFR24, normalizeResponse, mergeAircraft — exported); AUTH_PROVIDERS extensible map for per-source headers
    cleanup.ts                   # Nightly cleanup via ICleanupAircraftsRepository + INoiseDistrictsRepository.deleteOldNoise
    brt.ts                       # BRT timezone helpers (brtDateString, brtMidnightCutoff, brtMonthStart)
  __tests__/
    save-aircrafts.test.ts       # SaveAircraftUseCase unit tests (mocks repo + registry)
    noise-districts-use-case.test.ts  # SaveAircraftUseCase + noiseRepo integration
    get-noise-districts-use-case.test.ts
    sector-grid.test.ts          # computeDistrictExposure invariants
    noise-model.test.ts          # noiseRadiusM, effectiveAltFt, overlapFraction
    controllers.test.ts          # All HTTP controllers
    validators.test.ts           # parseDateParam, parseCityParam, ICAO_RE, DATE_RE
    scheduler-normalizers.test.ts # normalizeFR24 + normalizeResponse unit tests
    scheduler-guardrails.test.ts  # fetchSource: 403 backoff, 429, network errors
    aircrafts-repository.test.ts  # BRT helpers + repository query tests (mocks Prisma)
    use-cases.test.ts            # Query use cases: delegation + default params
    api-key.test.ts              # apiKeyMiddleware: missing key, wrong key, correct key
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
| `API_KEY` | `""` | If set, all routes require `X-Api-Key: <value>` header |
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
- `helmet` sets security headers on all responses.
- `API_KEY`, `BLOCKED_CALLSIGNS`, and all credentials must never be committed — set via platform env vars only.
- `trust proxy 1` is required on Render; remove it if deploying without a reverse proxy.
