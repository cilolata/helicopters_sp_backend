export interface ICleanupAircraftsRepository {
  deleteOldPositions(): Promise<number>;
  deleteOldDailyFlights(): Promise<number>;
}
