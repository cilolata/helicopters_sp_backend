import type { AircraftRaw, Dump1090Response } from "../entities/models/aircraft.interface";
import { env } from "../env";
import { makeSaveAircraftUseCase } from "../use-cases.ts/factory/make-save-aircrafts";

const FETCH_TIMEOUT_MS = 25_000;
const BACKOFF_DEFAULT_MS = 60_000; // fallback when no reset header present
const LOW_QUOTA_THRESHOLD = 20; // warn when x-ratelimit-remaining drops below this
const NET_ERR_BACKOFFS_MS = [2 * 60_000, 5 * 60_000, 15 * 60_000]; // escalating network-error delays

// per-source transient state — all reset on process restart
const sourceDisabled = new Map<string, string>(); // label → reason  (permanent this session)
const sourceBackoffUntil = new Map<string, number>(); // label → epoch ms (temporary)
const sourceNetErrCount = new Map<string, number>(); // label → consecutive network errors
const sourceWasHealthy = new Set<string>(); // sources that had at least one success

// FR24 response: { data: [...] }
// Fields already in correct units: alt=ft, gspeed=kt, vspeed=ft/min
// Uses reg (aircraft registration) as flight so ANAC registry lookup works.
export function normalizeFR24(data: { data: any[] }): AircraftRaw[] {
  if (!Array.isArray(data.data)) return [];
  return data.data
    .filter((f) => f.lat != null && f.lon != null && f.hex)
    .map((f) => ({
      hex: String(f.hex),
      flight: f.reg?.trim() || f.callsign?.trim() || null,
      lat: f.lat as number,
      lon: f.lon as number,
      alt_baro: f.alt ?? null,
      on_ground: f.alt == null || f.alt === 0,
      gs: f.gspeed ?? null,
      track: f.track ?? null,
      vert_rate: f.vspeed ?? null,
      squawk: f.squawk ?? null,
      messages: 1,
      category: null,
    }));
}

export function normalizeResponse(data: any): AircraftRaw[] {
  if (Array.isArray(data?.data)) return normalizeFR24(data);
  return (data as Dump1090Response).aircraft ?? (data as Dump1090Response).ac ?? [];
}

const AUTH_PROVIDERS: Array<{
  matches: (url: string) => boolean;
  headers: () => Record<string, string>;
}> = [
  {
    matches: (url) => url.includes("adsb.lol") && !!env.adsbLolKey,
    headers: () => ({ Authorization: `Bearer ${env.adsbLolKey}` }),
  },
  {
    matches: (url) => url.includes("fr24api.flightradar24.com") && !!env.fr24Token,
    headers: () => ({ Authorization: `Bearer ${env.fr24Token}`, "Accept-Version": "v1" }),
  },
  {
    matches: (url) => url.includes("opensky-network.org") && !!env.openSkyUser && !!env.openSkyPass,
    headers: () => ({
      Authorization: `Basic ${Buffer.from(`${env.openSkyUser}:${env.openSkyPass}`).toString("base64")}`,
    }),
  },
];

function buildHeaders(url: string): Record<string, string> {
  const base: Record<string, string> = {
    "User-Agent": "helicopters-radar/1.0",
    Accept: "application/json",
  };
  const provider = AUTH_PROVIDERS.find((p) => p.matches(url));
  return provider ? { ...base, ...provider.headers() } : base;
}

function resolveBackoffMs(res: Response): number {
  const retryAfter = parseInt(res.headers.get("Retry-After") ?? "", 10);
  const rlReset = parseInt(res.headers.get("x-ratelimit-reset") ?? "", 10);
  if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000;
  if (Number.isFinite(rlReset) && rlReset > 0) return rlReset * 1000;
  return BACKOFF_DEFAULT_MS;
}

async function fetchSource(url: string, label: string): Promise<AircraftRaw[]> {
  // 1 — permanently disabled this session (403 or irrecoverable)
  const disableReason = sourceDisabled.get(label);
  if (disableReason) return [];

  // 2 — temporary backoff window (429 / network errors)
  if (Date.now() < (sourceBackoffUntil.get(label) ?? 0)) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: buildHeaders(url) });

    // ── 403: access denied — disable permanently this session, log once ──────
    if (res.status === 403) {
      sourceDisabled.set(label, "403 Forbidden");
      console.error(`❌ ${label}: acesso negado (403) — fonte desativada até reinício. Verifique credenciais.`);
      return [];
    }

    // ── 429: rate limited — back off for the exact window the API reports ─────
    if (res.status === 429) {
      const delayMs = resolveBackoffMs(res);
      const resumeAt = new Date(Date.now() + delayMs).toLocaleTimeString("pt-BR");
      sourceBackoffUntil.set(label, Date.now() + delayMs);
      console.warn(
        `⚠️  ${label}: limite atingido (429) — pausado por ${Math.round(delayMs / 60_000)}min (retoma ~${resumeAt})`,
      );
      return [];
    }

    // ── other HTTP errors — log and return empty, do not disable ─────────────
    if (!res.ok) {
      console.error(`❌ ${label}: HTTP ${res.status} ${res.statusText}`);
      return [];
    }

    // ── success path ──────────────────────────────────────────────────────────
    sourceNetErrCount.delete(label);
    sourceBackoffUntil.delete(label);

    // proactive quota warning
    const remaining = parseInt(res.headers.get("x-ratelimit-remaining") ?? "", 10);
    if (Number.isFinite(remaining) && remaining <= LOW_QUOTA_THRESHOLD && remaining > 0) {
      console.warn(`⚠️  ${label}: cota diária baixa — ${remaining} requisições restantes`);
    }

    if (!sourceWasHealthy.has(label)) {
      sourceWasHealthy.add(label);
    } else if (sourceBackoffUntil.has(label)) {
      console.info(`✅ ${label}: fonte recuperada`);
    }

    const data = await res.json();
    return normalizeResponse(data);
  } catch (err: any) {
    if (err?.name === "AbortError") {
      console.error(`❌ ${label}: timeout após ${FETCH_TIMEOUT_MS / 1000}s`);
    } else {
      console.error(`❌ ${label}:`, err?.message ?? String(err));
    }

    // exponential backoff on consecutive network errors
    const count = (sourceNetErrCount.get(label) ?? 0) + 1;
    sourceNetErrCount.set(label, count);
    const delayMs = NET_ERR_BACKOFFS_MS[Math.min(count - 1, NET_ERR_BACKOFFS_MS.length - 1)];
    sourceBackoffUntil.set(label, Date.now() + delayMs);

    return [];
  } finally {
    clearTimeout(timer);
  }
}

function mergeAircraft(lists: AircraftRaw[][]): AircraftRaw[] {
  const map = new Map<string, AircraftRaw>();
  for (const list of lists) {
    for (const ac of list) {
      if (!ac.hex) continue;
      const key = ac.hex.toLowerCase();
      const existing = map.get(key);
      if (!existing || (ac.messages ?? 0) > (existing.messages ?? 0)) {
        map.set(key, ac);
      }
    }
  }
  return Array.from(map.values());
}

async function init(): Promise<void> {
  const useCase = await makeSaveAircraftUseCase();

  const sources = env.dump1090Urls.map((url, i) => ({ url, label: `fonte-${i + 1}` }));

  // first source is primary; the rest are backups activated only when primary yields nothing
  const [primary, ...backups] = sources;

  let running = false;

  async function collect(): Promise<void> {
    if (running) return;
    running = true;
    try {
      let merged: AircraftRaw[] = [];

      if (primary) {
        merged = await fetchSource(primary.url, primary.label);
      }

      // activate backups only when primary is silent (down, rate-limited, or no data)
      if (merged.length === 0 && backups.length > 0) {
        const lists = await Promise.all(backups.map((s) => fetchSource(s.url, s.label)));
        merged = mergeAircraft(lists);
        if (merged.length > 0) {
          console.info(`ℹ️  usando fonte(s) de backup (primária sem dados)`);
        }
      }

      if (merged.length > 0) await useCase.execute({ ac: merged });
    } finally {
      running = false;
    }
  }

  collect();
  setInterval(collect, env.pollIntervalMs).unref();
}

init().catch((err) => {
  console.error("❌ Falha ao inicializar scheduler:", err);
  process.exit(1);
});

// exported for unit tests only — not part of the public API
export { fetchSource, mergeAircraft, sourceBackoffUntil, sourceDisabled, sourceNetErrCount, sourceWasHealthy };
