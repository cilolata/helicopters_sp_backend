import { env } from "../env";
import { makeSaveAircraftUseCase } from "../use-cases.ts/factory/make-save-aircrafts";
import { AircraftRaw, Dump1090Response } from "../entities/models/aircraft.interface";

const FETCH_TIMEOUT_MS = 25_000;

async function fetchSource(url: string, label: string): Promise<AircraftRaw[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'helicopters-radar/1.0', 'Accept': 'application/json' },
    });
    if (!res.ok) {
      console.error(`❌ Erro na coleta ${label}: HTTP ${res.status} ${res.statusText}`);
      return [];
    }
    const data = await res.json() as Dump1090Response;
    return data.aircraft ?? data.ac ?? [];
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

// Merge multiple source arrays, deduplicating by hex.
// When the same aircraft appears in both sources, keeps the entry
// with more messages (fresher / higher-quality data).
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
    ...(env.dump1090Url2 ? [{ url: env.dump1090Url2, label: 'fonte-2' }] : []),
  ];

  let running = false;

  async function collect(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const lists = await Promise.all(sources.map(s => fetchSource(s.url, s.label)));
      const merged = mergeAircraft(lists);
      if (merged.length > 0) {
        await useCase.execute({ ac: merged });
      }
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
