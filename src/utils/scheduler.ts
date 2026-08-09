import { env } from "../env";
import { makeSaveAircraftUseCase } from "../use-cases.ts/factory/make-save-aircrafts";

const FETCH_TIMEOUT_MS = 25_000;

async function poll(url: string, label: string, useCase: Awaited<ReturnType<typeof makeSaveAircraftUseCase>>): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      console.error(`❌ Erro na coleta ${label}: HTTP ${res.status} ${res.statusText}`);
      return;
    }
    const data = await res.json();
    await useCase.execute(data);
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      console.error(`❌ Erro na coleta ${label}: timeout após ${FETCH_TIMEOUT_MS}ms`);
    } else {
      console.error(`❌ Erro na coleta ${label}:`, err?.cause ?? err?.message ?? err);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function init(): Promise<void> {
  const useCase = await makeSaveAircraftUseCase();

  let runningSP = false;
  let runningRJ = false;

  async function collectSP(): Promise<void> {
    if (runningSP) return;
    runningSP = true;
    try { await poll(env.dump1090Url, "SP", useCase); } finally { runningSP = false; }
  }

  async function collectRJ(): Promise<void> {
    if (!env.dump1090UrlRJ) return;
    if (runningRJ) return;
    runningRJ = true;
    try { await poll(env.dump1090UrlRJ, "RJ", useCase); } finally { runningRJ = false; }
  }

  // Stagger RJ by half the interval so SP and RJ never fire simultaneously,
  // keeping total request rate within adsb.lol's ~15 req/min limit.
  const halfInterval = Math.floor(env.pollIntervalMs / 2);
  collectSP();
  setTimeout(() => {
    collectRJ();
    setInterval(collectRJ, env.pollIntervalMs);
  }, halfInterval);
  setInterval(collectSP, env.pollIntervalMs);
}

init().catch(err => {
  console.error('❌ Falha ao inicializar scheduler:', err);
  process.exit(1);
});
