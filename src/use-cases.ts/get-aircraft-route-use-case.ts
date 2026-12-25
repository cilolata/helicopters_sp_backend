import type { IReadAircraftsRepository } from "../repositories/read-aircrafts.repository.interface";

export class GetAircraftRouteUseCase {
  constructor(private repository: IReadAircraftsRepository) {}

  async execute(icao: string) {
    return this.repository.findRoute(icao);
  }
}
