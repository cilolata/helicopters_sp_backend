import type { IReadAircraftsRepository } from "../repositories/read-aircrafts.repository.interface";

export class GetAircraftHistoryUseCase {
  constructor(private repository: IReadAircraftsRepository) {}

  async execute(date: string, city = "SP") {
    return this.repository.findByDate(date, city);
  }
}
