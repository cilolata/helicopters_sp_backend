import { AircraftsRepository } from "../repositories/db/aircrafts";
import { NoiseDistrictsRepository } from "../repositories/db/noise-districts";
import type { ICleanupAircraftsRepository } from "../repositories/cleanup.repository.interface";
import type { INoiseDistrictsRepository } from "../repositories/noise-districts.repository.interface";
import { brtMonthStart, msUntilNextBRTMidnight } from "./brt";

async function runCleanup(
  repo: ICleanupAircraftsRepository,
  noiseRepo: INoiseDistrictsRepository,
): Promise<void> {
  try {
    const [deletedPos, deletedFlights] = await Promise.all([repo.deleteOldPositions(), repo.deleteOldDailyFlights()]);
    console.log(`[cleanup] ${deletedPos} posições antigas removidas`);
    console.log(`[cleanup] ${deletedFlights} voos de meses anteriores removidos`);
  } catch (err) {
    console.error("[cleanup] Erro ao limpar posições/voos:", err);
  }

  try {
    const deleted = await noiseRepo.deleteOldNoise(brtMonthStart());
    console.log(`[cleanup] ${deleted} registros de ruído de meses anteriores removidos`);
  } catch (err) {
    console.error("[cleanup] Erro ao limpar ruído:", err);
  }

  setTimeout(() => runCleanup(repo, noiseRepo), msUntilNextBRTMidnight());
}

const repo = new AircraftsRepository();
const noiseRepo = new NoiseDistrictsRepository();
setTimeout(() => runCleanup(repo, noiseRepo), msUntilNextBRTMidnight());
