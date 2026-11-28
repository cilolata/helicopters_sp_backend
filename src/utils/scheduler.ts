import { env } from "../env";
import { makeSaveAircraftUseCase } from "../use-cases.ts/factory/make-save-aircrafts";
import { AircraftRaw, Dump1090Response } from "../entities/models/aircraft.interface";

const FETCH_TIMEOUT_MS = 25_000;


// FR24 response: { data: [...] }
// Fields already in correct units: alt=ft, gspeed=kt, vspeed=ft/min
// Uses reg (aircraft registration) as flight so ANAC registry lookup works.
export function normalizeFR24(data: { data: any[] }): AircraftRaw[] {
  if (!Array.isArray(data.data)) return [];
  return data.data
    .filter(f => f.lat != null && f.lon != null && f.hex)
    .map(f => ({
      hex:       String(f.hex),
      flight:    f.reg?.trim() || f.callsign?.trim() || null,
      lat:       f.lat     as number,
      lon:       f.lon     as number,
      alt_baro:  f.alt     ?? null,
      on_ground: f.alt == null || f.alt === 0,
      gs:        f.gspeed  ?? null,
      track:     f.track   ?? null,
      vert_rate: f.vspeed  ?? null,
      squawk:    f.squawk  ?? null,
      messages:  1,
      category:  null,
    }));
}

export function normalizeResponse(data: any): AircraftRaw[] {
  if (Array.isArray(data?.data)) return normalizeFR24(data);
  return (data as Dump1090Response).aircraft ?? (data as Dump1090Response).ac ?? [];
}

function buildHeaders(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'helicopters-radar/1.0',
    'Accept':     'application/json',
  };
  if (url.includes('adsb.lol') && env.adsbLolKey) {
    headers['Authorization'] = `Bearer ${env.adsbLolKey}`;
  } else if (url.includes('fr24api.flightradar24.com') && env.fr24Token) {
    headers['Authorization']  = `Bearer ${env.fr24Token}`;
    headers['Accept-Version'] = 'v1';
  } else if (url.includes('opensky-network.org') && env.openSkyUser && env.openSkyPass) {
    const b64 = Buffer.from(`${env.openSkyUser}:${env.openSkyPass}`).toString('base64');
    headers['Authorization'] = `Basic ${b64}`;
  }
  return headers;
}

async function fetchSource(url: string, label: string): Promise<AircraftRaw[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: buildHeaders(url) });
    if (!res.ok) {
      console.error(`❌ Erro na coleta ${label}: HTTP ${res.status} ${res.statusText}`);
      return [];
    }
    const data = await res.json();
    return normalizeResponse(data);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      console.error(`❌ Erro na coleta ${label}: timeout após ${FETCH_TIMEOUT_MS}ms`);
    } else {
      console.error(`❌ Erro na coleta ${label}:`, err?.cause ?? err?.message ?? err);
    }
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

  const sources: { url: string; label: string }[] = [
    { url: env.dump1090Url, label: 'fonte-1' },
  ];

  let running = false;

  async function collect(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const lists  = await Promise.all(sources.map(s => fetchSource(s.url, s.label)));
      const merged = mergeAircraft(lists);
      if (merged.length > 0) await useCase.execute({ ac: merged });
    } finally {
      running = false;
    }
  }

  collect();
  setInterval(collect, env.pollIntervalMs);
}

init().catch(err => {
  console.error('❌ Falha ao inicializar scheduler:', err);
  process.exit(1);
});
