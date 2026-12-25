import { NoiseDistrictsRepository } from "../../repositories/db/noise-districts";
import { GetNoiseDistrictsUseCase } from "../get-noise-districts-use-case";

export function makeGetNoiseDistrictsUseCase(): GetNoiseDistrictsUseCase {
  return new GetNoiseDistrictsUseCase(new NoiseDistrictsRepository());
}
