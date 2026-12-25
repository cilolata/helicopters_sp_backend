import { updateCache } from "../../lib/aircraft-cache";
import { computeDistrictExposure, getDistricts } from "../../lib/sector-grid";
import { loadHelicopterRegistry } from "../../lib/helicopter-registry";
import { AircraftsRepository } from "../../repositories/db/aircrafts";
import { NoiseDistrictsRepository } from "../../repositories/db/noise-districts";
import { type ComputeExposureFn, SaveAircraftUseCase } from "../save-aircrafts";

function makeComputeExposure(): ComputeExposureFn {
  return (accepted, pollSeconds) => {
    const exposure = computeDistrictExposure(accepted, pollSeconds);
    if (exposure.size === 0) return [];
    const districts = getDistricts();
    return Array.from(exposure.entries()).map(([di, e]) => ({
      code: districts[di]?.code ?? String(di),
      name: districts[di]?.name ?? String(di),
      sec60: e.sec60,
      sec70: e.sec70,
      sec80: e.sec80,
      personSec70: e.personSec70,
      peakResidents60: e.peakResidents60,
      peakResidents70: e.peakResidents70,
      peakResidents80: e.peakResidents80,
    }));
  };
}

export async function makeSaveAircraftUseCase(): Promise<SaveAircraftUseCase> {
  const registry = await loadHelicopterRegistry();
  return new SaveAircraftUseCase(
    new AircraftsRepository(),
    registry,
    new NoiseDistrictsRepository(),
    updateCache,
    makeComputeExposure(),
  );
}
