# Backend — Documentação

API REST em Express + TypeScript que coleta dados ADS-B de helicópteros em tempo real, filtra pelo registro ANAC e persiste posições no estado de São Paulo via PostgreSQL/Prisma.

---

## Visão geral

```
Fontes ADS-B (1-3)
       │
       ▼
  scheduler.ts   ← polling a cada POLL_INTERVAL_MS
       │  normaliza formatos (FR24, dump1090, adsb.fi)
       ▼
SaveAircraftUseCase
       │  filtra: sem hex, sem lat/lon, fora do Brasil
       │  classifica: registro ANAC · tipo ICAO · categoria A7
       │  distribui por região geográfica
       ├─► cache em memória (todos que passaram pelo filtro SP_STATE)
       └─► banco de dados PostgreSQL (apenas município de SP)
```

---

## Arquitetura de pastas

```
src/
  app.ts                        # Express: middlewares, rate limit, rotas
  server.ts                     # listen + timeouts Slow Loris
  env/index.ts                  # todas as variáveis de ambiente tipadas
  config/database.ts            # singleton Prisma
  entities/models/              # interfaces TypeScript: AircraftRaw, AircraftDB, Dump1090Response
  middlewares/
    api-key.ts                  # autenticação por X-Api-Key (opcional; ativado se API_KEY definida)
  repositories/
    aircrafts.repository.interface.ts         # IAircraftsRepository = union dos três abaixo
    read-aircrafts.repository.interface.ts    # IReadAircraftsRepository (findToday, findByDate, findRoute)
    write-aircrafts.repository.interface.ts   # IWriteAircraftsRepository (savePosition, saveDailyFlight, saveAircraft)
    cleanup.repository.interface.ts           # ICleanupAircraftsRepository (deleteOldPositions, deleteOldDailyFlights)
    noise-districts.repository.interface.ts   # INoiseDistrictsRepository (increment, getByDate, deleteOldNoise)
    db/
      aircrafts.ts              # implementação Prisma; implements IAircraftsRepository
      noise-districts.ts        # INSERT … ON CONFLICT com GREATEST para max_residents*; deleteOldNoise
  use-cases.ts/
    save-aircrafts.ts           # pipeline principal de ingestão + disparo de ruído
    get-noise-districts-use-case.ts           # lê max_residents* ordenado por max_residents70 DESC
    get-aircraft-history-use-case.ts
    get-today-aircrafts-use-case.ts
    get-aircraft-route-use-case.ts
    get-helicopters-use-case.ts
    factory/                    # wiring: use cases ↔ repositório ↔ registro
  lib/
    aircraft-cache.ts           # cache em memória: updateCache / getCache
    helicopter-registry.ts      # carrega registro ANAC do banco na inicialização
    helicopter-types.ts         # HELICOPTER_TYPE_CODES — designadores de tipo ICAO (Doc 8643)
    noise-model.ts              # ISO 9613-2: noiseRadiusM, overlapFraction, effectiveAltFt, SECTOR_R
    sector-grid.ts              # grid de setores + computeDistrictExposure + loadSectorGrid
  utils/
    scheduler.ts                # loop de polling + normalizadores de formato
    cleanup.ts                  # limpeza noturna de posições antigas
    brt.ts                      # helpers de fuso horário BRT (UTC-3)
  __tests__/                    # testes Jest
worker/
  adsb-proxy.js                 # Cloudflare Worker (não usado em produção)
```

---

## Endpoints da API

Todos os endpoints usam `express-rate-limit`. O app configura `trust proxy 1` para o reverse proxy do Render.

| Método | Rota | Rate limit | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/aircrafts` | 10 req / 10 s | Helicópteros ao vivo (cache em memória — município SP e estado SP) |
| `GET` | `/aircrafts/today` | 30 req / 60 s | Aeronaves vistas hoje (dia BRT) |
| `GET` | `/aircrafts/history` | 30 req / 60 s | Aeronaves vistas em uma data BRT |
| `GET` | `/aircrafts/noise/districts` | 30 req / 60 s | Exposição a ruído por distrito (dia BRT atual ou `?date=YYYY-MM-DD`) |
| `GET` | `/aircrafts/:icao/route` | 30 req / 60 s | Trail de posições desde a meia-noite BRT |

### Parâmetros de query

**`/aircrafts/history` e `/aircrafts/export`**

| Parâmetro | Tipo | Obrigatório | Formato | Padrão |
|-----------|------|-------------|---------|--------|
| `date` | string | Sim | `YYYY-MM-DD` | — |
| `city` | string | Não | `SP` | `SP` |

**`/aircrafts/today`**

| Parâmetro | Tipo | Obrigatório | Padrão |
|-----------|------|-------------|--------|
| `city` | string | Não | `SP` |

**`/aircrafts/:icao/route`**

| Parâmetro | Tipo | Formato |
|-----------|------|---------|
| `icao` | path param | 6 caracteres hexadecimais (case-insensitive) |

### Respostas de erro

| Código | Situação |
|--------|----------|
| `400` | Parâmetro inválido (data, formato ICAO) |
| `429` | Rate limit excedido |
| `500` | Erro interno do servidor |

---

## Banco de dados (Prisma)

Schema em `prisma/schema.prisma`.

| Modelo | Descrição |
|--------|-----------|
| `aircraft` | Um registro por ICAO hex. PK: `icao_hex`. Índice em `last_seen DESC`. |
| `position` | Trail de posições append-only. Limpas diariamente. |
| `daily_flight` | Um registro por aeronave/dia BRT/cidade. Gap > 15 min cria novo registro. |
| `anac_registry` | Registro ANAC de helicópteros brasileiros. Carregado na inicialização. |
| `noise_daily_district` | Exposição acumulada a ruído por distrito por dia BRT. PK composta: `(flight_date, district_code)`. |

**Colunas de `noise_daily_district`:**

| Coluna | Semântica |
|--------|-----------|
| `sec60/70/80` | Segundos acumulados no dia em que qualquer setor do distrito esteve dentro da isólinha X dB |
| `person_sec70` | Dose cumulativa: Σ moradores × segundos a ≥70 dB |
| `max_residents60/70/80` | Pico histórico de moradores expostos simultaneamente — nunca regride (via `GREATEST`) |

**Fuso horário:** todo cálculo usa BRT = UTC−3. Meia-noite BRT = 03:00 UTC.

---

## Fluxo de dados detalhado

1. `scheduler.ts` executa `SaveAircraftUseCase` ao iniciar e a cada `POLL_INTERVAL_MS`, com guarda skip-if-running e timeout de 25 s.
2. Até três fontes ADS-B são buscadas em paralelo. Resultados são mesclados por `mergeAircraft()`: quando o mesmo ICAO hex aparece em múltiplas fontes, vence a entrada com mais mensagens ADS-B.
3. Normalização por formato:
   - **FR24** (`{ data: [...] }`) → `normalizeFR24()`: usa `reg` como `flight` para match no ANAC.
   - **dump1090/adsb.fi** (`{ aircraft: [...] }` ou `{ ac: [...] }`) → passagem direta.
4. `SaveAircraftUseCase` descarta: sem `hex`, sem `lat/lon`, não identificado como helicóptero, bloqueado por `BLOCKED_CALLSIGNS`. Aeronaves em solo (`on_ground=true`) são **mantidas** — transponder ativo indica motor ligado; aparecem no mapa e contribuem para o cálculo de ruído.
   - **Classificação** (qualquer sinal basta):
     1. Matrícula (`callsign` ou campo `r`) bate no registro ANAC (`helicopterRegistry`) — helicópteros brasileiros cadastrados.
     2. Código de tipo ICAO (`t`) consta em `HELICOPTER_TYPE_CODES` (ICAO Doc 8643).
     3. Categoria ADS-B = `A7` (autodeclarado pelo transponder).
   - Aeronaves sem match ANAC (identificadas só por tipo ou A7) ainda exigem `messages >= 1` para evitar fantasmas de ADS-B.
5. Filtro geográfico em três níveis:
   - `BR_BOUNDS` — fora do Brasil → descartado.
   - `SP_STATE_BOUNDS` — fora do estado de SP → descartado (não entra nem no cache).
   - `SP_CITY_BOUNDS` — município de SP → `savePosition` + `saveDailyFlight` + `saveAircraft` + cache com `city='SP'`.
   - Estado SP fora do município → `savePosition` apenas + cache com `city='SP_STATE'`.
6. `GET /aircrafts` retorna todo o cache (tanto `city='SP'` quanto `city='SP_STATE'`), sem filtro adicional por cidade.
6. `cleanup.ts` deleta posições anteriores ao dia BRT atual via `ICleanupAircraftsRepository.deleteOldPositions/deleteOldDailyFlights` e ruído do mês anterior via `INoiseDistrictsRepository.deleteOldNoise`, agendando-se via `setTimeout` para a próxima meia-noite BRT.

---

## Variáveis de ambiente

| Variável | Obrigatório | Descrição |
|----------|-------------|-----------|
| `DATABASE_URL` | Sim | URL de conexão pooled do PostgreSQL (Prisma) |
| `DIRECT_URL` | Sim | URL direta para migrations |
| `PORT` | Não (padrão `3000`) | Porta de escuta do Express |
| `DUMP1090_HOST` | Sim | URL da fonte ADS-B primária |
| `DUMP1090_HOST_2` | Não | URL da fonte ADS-B secundária |
| `DUMP1090_HOST_3` | Não | URL da fonte ADS-B terciária |
| `POLL_INTERVAL_MS` | Não (padrão `5000`) | Intervalo de polling em ms |
| `CORS_ORIGIN` | Não | Origem permitida pelo CORS (deve coincidir exatamente com a URL do frontend) |
| `FR24_TOKEN` | Não | Token Bearer para a API do FlightRadar24 |
| `ADSB_LOL_KEY` | Não | Token para adsb.lol (funciona sem chave) |
| `BLOCKED_CALLSIGNS` | Não | CSV de matrículas a suprimir |
| `API_KEY` | Não | Chave de autenticação (`X-Api-Key` header); se ausente, todas as rotas ficam abertas |

> Nunca commite os valores dessas variáveis. Configure via variáveis de ambiente da plataforma.

---

## Executando localmente

```bash
# Instalar dependências
cd backend && npm install

# Configurar banco e gerar cliente Prisma
npm run db:migrate
npm run db:generate

# Reconstruir registro ANAC (a partir do CSV oficial)
npm run registry:build

# Iniciar com hot-reload
npm run dev
```

Variáveis mínimas para desenvolvimento local: `DATABASE_URL`, `DIRECT_URL`, `DUMP1090_HOST`.

---

## Modelo de ruído e exposição por distrito

### Propagação — `src/lib/noise-model.ts`

ISO 9613-2, campo livre, fonte pontual:

| Constante | Valor | Descrição |
|-----------|-------|-----------|
| `L_REF_DB` | 86 dB(A) | Média AW109/AW139/AS350 em SP com correção de diretividade |
| `D_REF_M` | 100 m | Distância de referência (slant) |
| `ALPHA_DBK` | 3.5 dB/km | Absorção atmosférica ISO 9613-1 (25 °C, 70 % UR, faixa 500–2000 Hz) |
| `SP_MSL_M` | 760 m | Elevação média do terreno de SP acima do MSL |
| `HELIPAD_ALT_FT` | ≈ 2592 ft | Altitude de fallback (30 m AGL sobre SP) — representa operação em rooftop |
| `SECTOR_R` | 134 m | Raio médio de um setor censitário em SP: √(1,521 km² / 26 889 / π) |

**Funções exportadas:**

- `effectiveAltFt(altitude?)` — retorna a altitude ADS-B quando disponível e acima do piso de heliporto; caso contrário retorna `HELIPAD_ALT_FT`.
- `noiseRadiusM(altFt, targetDb)` — raio horizontal (metros) no solo onde o nível instantâneo = `targetDb`. Retorna 0 se a aeronave está alta demais para aquele nível atingir o solo. Usa bisseção (50 iterações → precisão sub-milimétrica).
- `overlapFraction(d, r1, r2)` — fração da área do círculo `r1` (centrado a distância `d`) que cai dentro do círculo `r2` (área de lente). Elimina falsos-zeros quando o centróide do setor está ligeiramente fora da isófona mas parte da população está dentro.

### Setores censitários — `src/lib/sector-grid.ts`

Grid espacial dos 26 889 setores censitários de SP (IBGE Censo 2022). Carregado de `data/sp-sectors.json` na inicialização via `loadSectorGrid()`. Em testes, `setSectorGrid(fixture)` injeta fixture em memória.

**`computeDistrictExposure(aircrafts, pollSeconds)`** — calcula exposição por distrito para um snapshot de aeronaves:

```
Para cada aeronave:
  Calcula R60/R70/R80 via noiseRadiusM()
  Para cada setor censitário dentro de R60+SECTOR_R:
    Calcula fração de sobreposição: overlapFraction(groundM, SECTOR_R, Rxx)
    Atualiza maxF60/70/80[setor] = max(anterior, fração atual)
    Marca distrito como atingido nas bandas binárias (distHit60/70/80)

Para cada setor:
  peakRes70[distrito] += maxF70[setor] × pop[setor]   ← soma frações máximas

Para cada distrito atingido:
  sec60/70/80 = pollSeconds se distrito foi marcado, 0 caso contrário
  personSec70 += peakRes70[distrito] × pollSeconds
  peakResidents70 = round(peakRes70[distrito])          ← pico instantâneo
```

**Semântica de `peakResidents70`:** pico de moradores expostos a ≥70 dB em qualquer momento único do poll. Dois helicópteros sobre o **mesmo** setor não duplicam — prevalece a maior fração (`max` por setor). Dois helicópteros em **setores distintos** do mesmo distrito somam. Armazenado no banco via `GREATEST(existente, novo)` para nunca regredir.

**`DistrictExposure`** (retornado por setor de distrito):

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `sec60/70/80` | `number` | Segundos acumulados com ≥X dB (flag binária × pollSeconds) |
| `personSec70` | `number` | Dose cumulativa: Σ moradores × segundos a ≥70 dB |
| `peakResidents60/70/80` | `number` | Pico de moradores expostos em qualquer poll — armazenado como máximo histórico |

### Repositório — `src/repositories/noise-districts.repository.interface.ts`

```typescript
interface INoiseDistrictsRepository {
  increment(date: string, rows: NoiseDistrictRow[]): Promise<void>
  getByDate(date: string): Promise<NoiseDistrictRecord[]>
  deleteOldNoise(beforeDate: string): Promise<number>
}
```

A implementação (`src/repositories/db/noise-districts.ts`) usa `prisma.$executeRaw` com `INSERT ... ON CONFLICT DO UPDATE SET max_residents70 = GREATEST(max_residents70, EXCLUDED.max_residents70)` para garantir que o campo de pico nunca regride, mesmo com múltiplos polls concorrentes.

### Integração no pipeline

`SaveAircraftUseCase` delega a computação de exposição a um `ComputeExposureFn` injetado (padrão: `computeDistrictExposure` + `getDistricts` via factory) e persiste via `persistNoiseExposure()` — método privado separado do fluxo principal de save. Erros de ruído são capturados internamente e não afetam a ingestão. O endpoint `GET /noise-districts?date=` delega para `GetNoiseDistrictsUseCase`, que recebe `getDistrictsFn` injetado pela factory e retorna os distritos ordenados por `max_residents70 DESC`.

---

## Testes

```bash
npm test              # Jest (src/__tests__/**/*.test.ts)
```

Cobertura por arquivo de teste:

| Arquivo | Escopo |
|---------|--------|
| `save-aircrafts.test.ts` | Filtragem, geolocalização, cache em memória |
| `noise-districts-use-case.test.ts` | `SaveAircraftUseCase` + noiseRepo: data BRT, peakResidents60/70/80 no shape dos rows, sec*/personSec70, filtros geográficos |
| `get-noise-districts-use-case.test.ts` | `GetNoiseDistrictsUseCase`: mapeamento de campos, enriquecimento lat/lon, data BRT padrão |
| `sector-grid.test.ts` | `computeDistrictExposure`: sec70, personSec70, peakResidents60/70/80, deduplicação, hierarquia de bandas, inteireza dos valores |
| `noise-model.test.ts` | `noiseRadiusM`, `effectiveAltFt`, `overlapFraction` — edge cases e invariantes físicos |
| `controllers.test.ts` | Todos os controllers HTTP (validação, erros, delegação) |
| `validators.test.ts` | Helpers de validação: `parseDateParam`, `parseCityParam`, `ICAO_RE`, `DATE_RE` |
| `aircrafts-repository.test.ts` | BRT helpers + queries do repositório (Prisma mockado) |
| `scheduler-normalizers.test.ts` | `normalizeFR24` e `normalizeResponse` |
| `scheduler-guardrails.test.ts` | `fetchSource`: 403 permanente, 429 backoff, erros de rede, sucesso |
| `use-cases.test.ts` | Use cases de consulta: delegação e parâmetros padrão |
| `api-key.test.ts` | Middleware `apiKeyMiddleware`: ausência de chave, chave inválida, chave correta |

---

## Segurança

- Tamanho do body limitado a 10 KB.
- `helmet` configura headers HTTP de segurança.
- `BLOCKED_CALLSIGNS` e credenciais nunca devem ser commitados.
- `trust proxy 1` é necessário no Render; remova em deploy sem reverse proxy.
