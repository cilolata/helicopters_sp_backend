import { AircraftDB } from "../entities/models/aircraft.interface";

export interface IAircraftsRepository {
  findToday(city?: string): Promise<unknown[]>;
  findByDate(dateStr: string, city?: string): Promise<unknown[]>;
  findForExport(dateStr: string, city?: string): Promise<unknown[]>;
  findRoute(icao_hex: string): Promise<{ lat: number; lon: number; captured_at: Date }[]>;
  savePosition(icao_hex: string, lat: number, lon: number, altitude: number | null): Promise<void>;
  saveDailyFlight(
    icao_hex: string,
    flight_date: string,
    now: Date,
    lat: number,
    lon: number,
    altitude: number | null,
    city?: string,
  ): Promise<void>;
  saveAircraft(aircraft: AircraftDB): Promise<void>;
  deleteOldPositions(): Promise<number>;
}
