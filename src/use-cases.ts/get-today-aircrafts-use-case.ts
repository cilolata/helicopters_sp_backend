import type { IReadAircraftsRepository } from "../repositories/read-aircrafts.repository.interface";

export class GetTodayAircraftsUseCase {
  constructor(private repository: IReadAircraftsRepository) {}

  async execute(city = "SP") {
    return this.repository.findToday(city);
  }
}
