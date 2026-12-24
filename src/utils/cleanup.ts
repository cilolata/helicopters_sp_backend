import { AircraftsRepository } from "../repositories/db/aircrafts";
import { msUntilNextBRTMidnight, brtMonthStart } from "./brt";
import prisma from "../config/database";

const repo = new AircraftsRepository();

async function runCleanup() {
  try {
    const [deletedPos, deletedFlights] = await Promise.all([
      repo.deleteOldPositions(),
      repo.deleteOldDailyFlights(),
    ]);
    console.log(`[cleanup] ${deletedPos} posições antigas removidas`);
    console.log(`[cleanup] ${deletedFlights} voos de meses anteriores removidos`);
  } catch (err) {
    console.error('[cleanup] Erro ao limpar posições/voos:', err);
  }

  try {
    const result = await prisma.noiseDailyDistrict.deleteMany({
      where: { flight_date: { lt: brtMonthStart() } },
    });
    console.log(`[cleanup] ${result.count} registros de ruído de meses anteriores removidos`);
  } catch (err) {
    console.error('[cleanup] Erro ao limpar ruído:', err);
  }

  setTimeout(runCleanup, msUntilNextBRTMidnight());
}

setTimeout(runCleanup, msUntilNextBRTMidnight());
