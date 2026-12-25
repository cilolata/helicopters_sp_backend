# Helicopters Radar SP — Backend

API Node.js/Express que consome até três feeds ADS-B em paralelo, filtra helicópteros pelo registro ANAC, persiste posições em PostgreSQL, calcula exposição a ruído por distrito censitário e serve os dados para o frontend.

---

## Fluxo de dados

```
Fontes ADS-B (1–3)
        │
        │  HTTP GET a cada POLL_INTERVAL_MS (scheduler.ts)
        │  normaliza formatos (FR24, dump1090, adsb.fi)
        │  mergeAircraft() — deduplicação por ICAO hex
        ▼
SaveAircraftUseCase
  ├─ descarta: em solo, sem hex/lat/lon, < 1 msg ADS-B
  ├─ classifica: match no registro ANAC (DB) ou categoria A7
  ├─ descarta: policiais + BLOCKED_CALLSIGNS
  ├─ filtro geográfico (3 níveis):
  │     BR_BOUNDS         → fora do Brasil → descarta
  │     SP_STATE_BOUNDS   → fora do estado SP → descarta
  │     SP_CITY_BOUNDS    → município SP → salva no banco (positions + daily_flight + aircraft)
  │                        estado SP fora do município → só cache (city='SP_STATE')
  ├─ computeDistrictExposure → noiseRepo.increment (por poll)
  └─ atualiza cache em memória
        │
        ▼
GET /aircrafts → retorna cache filtrado city === 'SP' (sem hit no banco por requisição)
```

---

## Registro ANAC

Carregado na inicialização da tabela `anac_registry` (PostgreSQL) em um `Set<string>` de matrículas normalizadas (uppercase, sem hífens). Usado como teste de pertencimento em `SaveAircraftUseCase`. Populado via `npm run registry:build` a partir do CSV oficial ANAC. Atualizar o banco e reiniciar o servidor é suficiente para incluir novas matrículas.

---

## Multi-fonte ADS-B

`DUMP1090_HOST` é a fonte primária. `DUMP1090_HOST_2` e `DUMP1090_HOST_3` são backups — ativados apenas quando a primária retorna zero resultados (rate limit, offline). `mergeAircraft()` deduplicação por ICAO hex (lowercase), mantém a entrada com mais mensagens ADS-B.

Normalização por formato:
- **FR24** (`{ data: [...] }`) → `normalizeFR24()`: usa `reg` como `flight` para match no ANAC. Unidades já em ft/kt.
- **dump1090 / adsb.fi** (`{ aircraft: [...] }` ou `{ ac: [...] }`) → passagem direta.

---

## API

| Método | Rota | Rate limit | Descrição |
|---|---|---|---|
| GET | `/aircrafts` | 10 req / 10 s | Helicópteros ao vivo (cache) — só município SP |
| GET | `/aircrafts/today` | 30 req / 60 s | Voos do dia (BRT) |
| GET | `/aircrafts/history?date=YYYY-MM-DD` | 30 req / 60 s | Voos de uma data BRT |
| GET | `/aircrafts/noise/districts?date=YYYY-MM-DD` | 30 req / 60 s | Exposição a ruído por distrito (padrão: dia BRT atual), ordenado por `max_residents70 DESC` |
| GET | `/aircrafts/:icao/route` | 30 req / 60 s | Trail do dia do ICAO (até 2 000 pontos) |

---

## Banco de dados

```
aircraft                               positions
──────────────────────────────         ──────────────────────────────
icao_hex      VARCHAR(6)   PK          id          SERIAL  PK
first_seen    TIMESTAMPTZ              icao_hex    VARCHAR(6)
last_seen     TIMESTAMPTZ  ← índice    lat         FLOAT
last_callsign VARCHAR(10)?             lon         FLOAT
last_squawk   VARCHAR(4)?              altitude    INT?
                                       captured_at TIMESTAMPTZ ← índice
                                                   (icao_hex, captured_at DESC)

anac_registry                          daily_flights
──────────────────────────────         ──────────────────────────────
registration  VARCHAR(8)   PK          id          SERIAL  PK
                                       icao_hex    VARCHAR(6)
                                       flight_date VARCHAR(10)
                                       city        VARCHAR(2)  default 'SP'
                                       first_seen  TIMESTAMPTZ
                                       last_seen   TIMESTAMPTZ
                                       last_lat    FLOAT?
                                       last_lon    FLOAT?
                                       last_alt    INT?

noise_daily_districts  — PK (flight_date, district_code)
──────────────────────────────────────────────────────────
flight_date      VARCHAR(10)
district_code    VARCHAR(16)
district_name    TEXT
sec60/70/80      INT   default 0   (segundos acumulados na banda)
person_sec70     FLOAT default 0   (dose cumulativa)
max_residents60/70/80  INT default 0   (pico histórico — via GREATEST, nunca regride)
updated_at       TIMESTAMPTZ @updatedAt
```

`positions` é append-only; limpa diariamente (anterior ao dia BRT atual). `daily_flights` é limpo mensalmente (meses anteriores). `noise_daily_districts.max_residents*` nunca regride — atualizado via `INSERT ... ON CONFLICT DO UPDATE SET max_residents70 = GREATEST(...)`.

### Timezone BRT

Todas as queries por data convertem para UTC: `BRT 00:00` = `UTC 03:00` do mesmo dia.

---

## Modelo de ruído

ISO 9613-2, `L_REF = 86 dB(A)` a 100 m (média AW109/AW139/AS350), `α = 3,5 dB/km` (ISO 9613-1, condições SP). Em `src/lib/noise-model.ts`:

- `noiseRadiusM(altFt, targetDb)` — raio horizontal (m) por bisseção (50 iter.).
- `overlapFraction(d, r1, r2)` — fração de área de lente; elimina falsos-zeros nos bordos do setor.
- `effectiveAltFt(altitude?)` — altitude ADS-B ou fallback `HELIPAD_ALT_FT`.

`src/lib/sector-grid.ts` — grid dos 26 889 setores censitários de SP (IBGE 2022). `computeDistrictExposure(aircrafts, pollSeconds)` calcula `sec60/70/80`, `personSec70` e `peakResidents60/70/80` por distrito a cada poll. Chamado em `SaveAircraftUseCase` e persistido via `noiseRepo.increment()`.

---

## Estrutura

```
src/
  app.ts                        Express + rotas + middlewares
  server.ts                     Ponto de entrada (listen + Slow Loris guards)
  env/index.ts                  Variáveis de ambiente validadas
  config/database.ts            Singleton Prisma
  entities/models/              Interfaces: AircraftRaw, AircraftDB, Dump1090Response
  repositories/db/
    aircrafts.ts                Queries Prisma de aeronaves
    noise-districts.ts          INSERT … ON CONFLICT GREATEST para max_residents
  use-cases.ts/
    save-aircrafts.ts           Pipeline principal de ingestão + disparo de ruído
    get-noise-districts-use-case.ts
    get-helicopters-use-case.ts
    get-today-aircrafts-use-case.ts
    get-aircraft-history-use-case.ts
    get-aircraft-export-use-case.ts
    get-aircraft-route-use-case.ts
    factory/                    Wiring de dependências
  lib/
    aircraft-cache.ts           Cache in-memory (LiveAircraft[])
    helicopter-registry.ts      Carrega anac_registry do banco na inicialização
    noise-model.ts              ISO 9613-2: noiseRadiusM, overlapFraction, effectiveAltFt
    sector-grid.ts              Grid de setores + computeDistrictExposure + loadSectorGrid
  utils/
    scheduler.ts                Loop de polling + normalizadores (normalizeFR24, mergeAircraft)
    cleanup.ts                  Limpeza diária de positions; mensal de daily_flight
    brt.ts                      Helpers BRT (brtDateString, brtMidnightCutoff, brtMonthStart)
    csv.ts                      Serialização CSV com BOM UTF-8
  controllers/                  Um arquivo por rota
  __tests__/                    Testes Jest
worker/
  adsb-proxy.js                 Cloudflare Worker (não usado em produção)
```

---

## Variáveis de ambiente

Copie `backend/.env.example` para `backend/.env`:

| Variável | Padrão | Descrição |
|---|---|---|
| `DATABASE_URL` | — | Connection string Prisma (pooler) |
| `DIRECT_URL` | — | Connection string direta (migrations) |
| `PORT` | `3000` | Porta do servidor Express |
| `DUMP1090_HOST` | — | URL da fonte ADS-B primária |
| `DUMP1090_HOST_2` | `""` | URL da fonte ADS-B secundária (opcional) |
| `DUMP1090_HOST_3` | `""` | URL da fonte ADS-B terciária (opcional) |
| `POLL_INTERVAL_MS` | `5000` | Intervalo de coleta em ms (produção: `30000`) |
| `CORS_ORIGIN` | `""` | Origem permitida pelo CORS |
| `FR24_TOKEN` | `""` | Token Bearer para a API FlightRadar24 |
| `ADSB_LOL_KEY` | `""` | Token para adsb.lol (opcional) |
| `BLOCKED_CALLSIGNS` | `""` | CSV de matrículas a suprimir (ex.: `PRPUB,PSGER`) |
| `API_KEY` | `""` | Chave de autenticação obrigatória para todas as rotas (opcional; se ausente, sem autenticação) |

Credenciais nunca devem ser commitadas — configure via variáveis de ambiente da plataforma.

---

## Comandos

```bash
npm run dev              # nodemon com hot-reload
npm run build            # tsc → dist/
npm start                # node dist/server.js
npm test                 # jest
npm run db:migrate       # prisma migrate dev
npm run db:generate      # regenera Prisma client após mudanças no schema
npm run registry:build   # reconstrói registro ANAC a partir do CSV
```
