import type { AircraftDB } from "../entities/models/aircraft.interface";

export interface IWriteAircraftsRepository {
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
}
