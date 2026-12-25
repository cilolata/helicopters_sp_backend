import type { IAircraftsRepository } from "../repositories/aircrafts.repository.interface";

export class GetAircraftHistoryUseCase {
  constructor(private repository: IAircraftsRepository) {}

  async execute(date: string, city = "SP") {
    return this.repository.findByDate(date, city);
  }
}
