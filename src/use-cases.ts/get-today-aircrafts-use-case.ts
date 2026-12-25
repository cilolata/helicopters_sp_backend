import type { IAircraftsRepository } from "../repositories/aircrafts.repository.interface";

export class GetTodayAircraftsUseCase {
  constructor(private repository: IAircraftsRepository) {}

  async execute(city = "SP") {
    return this.repository.findToday(city);
  }
}
