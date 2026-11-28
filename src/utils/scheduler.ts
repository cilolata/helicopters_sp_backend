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

  async function collectSP(): Promise<void> {
    if (runningSP) return;
    runningSP = true;
    try { await poll(env.dump1090Url, "SP", useCase); } finally { runningSP = false; }
  }

  collectSP();
  setInterval(collectSP, env.pollIntervalMs);
}

init().catch(err => {
  console.error('❌ Falha ao inicializar scheduler:', err);
  process.exit(1);
});
