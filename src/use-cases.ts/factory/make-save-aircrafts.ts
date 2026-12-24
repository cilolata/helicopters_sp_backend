import { AircraftsRepository } from "../../repositories/db/aircrafts";
import { NoiseDistrictsRepository } from "../../repositories/db/noise-districts";
import { SaveAircraftUseCase } from "../save-aircrafts";
import { loadHelicopterRegistry } from "../../lib/helicopter-registry";

export async function makeSaveAircraftUseCase(): Promise<SaveAircraftUseCase> {
  const registry = await loadHelicopterRegistry();
  return new SaveAircraftUseCase(
    new AircraftsRepository(),
    registry,
    new NoiseDistrictsRepository(),
  );
}
