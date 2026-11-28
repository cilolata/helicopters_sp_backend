import { env } from "../env";
import { makeSaveAircraftUseCase } from "../use-cases.ts/factory/make-save-aircrafts";
import { AircraftRaw, Dump1090Response } from "../entities/models/aircraft.interface";

const FETCH_TIMEOUT_MS = 25_000;

// --- OpenSky OAuth2 token cache ---
let openSkyToken: string | null = null;
let openSkyTokenExpiry = 0;

async function getOpenSkyToken(): Promise<string | null> {
  if (!env.openSkyClientId || !env.openSkyClientSecret) return null;
  if (openSkyToken && Date.now() < openSkyTokenExpiry) return openSkyToken;

  try {
    const res = await fetch('https://opensky-network.org/api/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type:    'client_credentials',
        client_id:     env.openSkyClientId,
        client_secret: env.openSkyClientSecret,
      }),
    });
    if (!res.ok) {
      console.error(`❌ OpenSky token: HTTP ${res.status}`);
      return null;
    }
    const data = await res.json() as { access_token: string; expires_in: number };
    openSkyToken = data.access_token;
    // Renew 60s before actual expiry
    openSkyTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
    return openSkyToken;
  } catch (err: any) {
    console.error('❌ OpenSky token:', err?.message ?? err);
    return null;
  }
}

// --- OpenSky response normalizer ---
// State vector positions:
// [hex, callsign, country, time_pos, last_contact, lon, lat, baro_alt_m,
//  on_ground, velocity_ms, track, vert_rate_ms, sensors, geo_alt_m, squawk, spi, source]
function normalizeOpenSky(data: { states: any[][] | null }): AircraftRaw[] {
  if (!data.states) return [];
  return data.states
    .filter(s => s[5] != null && s[6] != null)
    .map(s => ({
      hex:       String(s[0]),
      flight:    (s[1] as string)?.trim() || null,
      lon:       s[5]  as number,
      lat:       s[6]  as number,
      alt_baro:  s[7]  != null ? Math.round((s[7]  as number) * 3.28084)  : null, // m → ft
      on_ground: s[8]  as boolean,
      gs:        s[9]  != null ? Math.round((s[9]  as number) * 1.94384)  : null, // m/s → kt
      track:     s[10] as number | null,
      vert_rate: s[11] != null ? Math.round((s[11] as number) * 196.85)   : null, // m/s → ft/min
      squawk:    s[14] as string | null,
      messages:  1,
      category:  null,
    }));
}

function normalizeResponse(data: any): AircraftRaw[] {
  if (data.states !== undefined) return normalizeOpenSky(data);
  return (data as Dump1090Response).aircraft ?? (data as Dump1090Response).ac ?? [];
}

async function buildHeaders(url: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'User-Agent': 'helicopters-radar/1.0',
    'Accept':     'application/json',
  };
  if (url.includes('opensky-network.org')) {
    const token = await getOpenSkyToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    } else if (env.openSkyUser && env.openSkyPass) {
      // Fallback: Basic Auth (legacy accounts)
      const b64 = Buffer.from(`${env.openSkyUser}:${env.openSkyPass}`).toString('base64');
      headers['Authorization'] = `Basic ${b64}`;
    }
  }
  return headers;
}

async function fetchSource(url: string, label: string): Promise<AircraftRaw[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: await buildHeaders(url) });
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
    { url: env.dump1090Url,  label: 'fonte-1' },
    ...(env.dump1090Url2 ? [{ url: env.dump1090Url2, label: 'fonte-2' }] : []),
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
