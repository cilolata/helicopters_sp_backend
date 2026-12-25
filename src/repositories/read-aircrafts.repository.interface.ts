export interface IReadAircraftsRepository {
  findToday(city?: string): Promise<unknown[]>;
  findByDate(dateStr: string, city?: string): Promise<unknown[]>;
  findRoute(icao_hex: string): Promise<{ lat: number; lon: number; captured_at: Date }[]>;
}
