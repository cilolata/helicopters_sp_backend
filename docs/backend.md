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
       │  filtra: solo, sem matrícula, fora do Brasil
       │  classifica: registro ANAC ou categoria A7
       │  distribui por região geográfica
       ├─► cache em memória (todos que passaram pelo filtro Brasil)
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
  repositories/
    aircrafts.repository.interface.ts
    db/aircrafts.ts             # implementação Prisma
  use-cases.ts/
    save-aircrafts.ts           # pipeline principal de ingestão
    get-aircraft-history-use-case.ts
    get-today-aircrafts-use-case.ts
    get-aircraft-export-use-case.ts
    get-aircraft-route-use-case.ts
    get-helicopters-use-case.ts
    factory/                    # wiring: use cases ↔ repositório ↔ registro
  lib/
    aircraft-cache.ts           # cache em memória: updateCache / getCache
    helicopter-registry.ts      # carrega registro ANAC do banco na inicialização
  utils/
    scheduler.ts                # loop de polling + normalizadores de formato
    cleanup.ts                  # limpeza noturna de posições antigas
    brt.ts                      # helpers de fuso horário BRT (UTC-3)
    csv.ts                      # serialização CSV com BOM UTF-8
  __tests__/                    # testes Jest
worker/
  adsb-proxy.js                 # Cloudflare Worker (não usado em produção)
```

---

## Endpoints da API

Todos os endpoints usam `express-rate-limit`. O app configura `trust proxy 1` para o reverse proxy do Render.

| Método | Rota | Rate limit | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/aircrafts` | 10 req / 10 s | Helicópteros ao vivo (cache em memória, apenas município SP) |
| `GET` | `/aircrafts/today` | 30 req / 60 s | Aeronaves vistas hoje (dia BRT) |
| `GET` | `/aircrafts/history` | 30 req / 60 s | Aeronaves vistas em uma data BRT |
| `GET` | `/aircrafts/export` | 30 req / 60 s | Histórico com última posição conhecida |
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

**Fuso horário:** todo cálculo usa BRT = UTC−3. Meia-noite BRT = 03:00 UTC.

---

## Fluxo de dados detalhado

1. `scheduler.ts` executa `SaveAircraftUseCase` ao iniciar e a cada `POLL_INTERVAL_MS`, com guarda skip-if-running e timeout de 25 s.
2. Até três fontes ADS-B são buscadas em paralelo. Resultados são mesclados por `mergeAircraft()`: quando o mesmo ICAO hex aparece em múltiplas fontes, vence a entrada com mais mensagens ADS-B.
3. Normalização por formato:
   - **FR24** (`{ data: [...] }`) → `normalizeFR24()`: usa `reg` como `flight` para match no ANAC.
   - **dump1090/adsb.fi** (`{ aircraft: [...] }` ou `{ ac: [...] }`) → passagem direta.
4. `SaveAircraftUseCase` descarta: em solo, sem hex/lat/lon, < 1 mensagem ADS-B, não listado no ANAC (a menos que categoria `A7`), bloqueado por `BLOCKED_CALLSIGNS`.
5. Filtro geográfico em dois níveis:
   - `BR_BOUNDS` — fora do Brasil → descartado.
   - `SP_BOUNDS` — dentro do município de SP → salvo no banco (`savePosition` + `saveDailyFlight` + `saveAircraft` em paralelo).
   - Estado SP fora do município → apenas cache em memória (`city = 'SP_STATE'`).
6. `cleanup.ts` deleta posições anteriores ao dia BRT atual, agendando-se via `setTimeout` para a próxima meia-noite BRT.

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

## Testes

```bash
npm test              # Jest (src/__tests__/**/*.test.ts)
```

Cobertura por arquivo de teste:

| Arquivo | Escopo |
|---------|--------|
| `save-aircrafts.test.ts` | Filtragem, geolocalização, cache em memória |
| `controllers.test.ts` | Todos os controllers HTTP (validação, erros, delegação) |
| `validators.test.ts` | Helpers de validação: `parseDateParam`, `parseCityParam`, `ICAO_RE`, `DATE_RE` |
| `aircrafts-repository.test.ts` | BRT helpers + queries do repositório (Prisma mockado) |
| `scheduler-normalizers.test.ts` | `normalizeFR24` e `normalizeResponse` |
| `scheduler-guardrails.test.ts` | `fetchSource`: 403 permanente, 429 backoff, erros de rede, sucesso |
| `use-cases.test.ts` | Use cases de consulta: delegação e parâmetros padrão |
| `csv.test.ts` | `escapeCSV` e `buildExportCSV` |

---

## Segurança

- Tamanho do body limitado a 10 KB.
- `helmet` configura headers HTTP de segurança.
- `BLOCKED_CALLSIGNS` e credenciais nunca devem ser commitados.
- `trust proxy 1` é necessário no Render; remova em deploy sem reverse proxy.
