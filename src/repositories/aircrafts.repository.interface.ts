import { AircraftDB } from "../entities/models/aircraft.interface";

export interface IAircraftsRepository {
  findToday(city?: string): Promise<{ icao_hex: string; last_callsign: string | null; first_seen: Date; last_seen: Date }[]>;
  findByDate(dateStr: string, city?: string): Promise<{ icao_hex: string; last_callsign: string | null; first_seen: Date; last_seen: Date }[]>;
  findForExport(dateStr: string, city?: string): Promise<{ icao_hex: string; last_callsign: string | null; owner: string | null; model: string | null; operator: string | null; first_seen: Date; last_seen: Date; lat: number | null; lon: number | null; altitude: number | null }[]>;
  saveAircraft(aircraft: AircraftDB): Promise<void>;
  savePosition(icao_hex: string, lat: number, lon: number, altitude: number | null): Promise<void>;
  saveDailyFlight(icao_hex: string, flight_date: string, now: Date, lat: number, lon: number, altitude: number | null, city?: string): Promise<void>;
  findRoute(icao_hex: string): Promise<{ lat: number; lon: number; captured_at: Date }[]>;
  deleteOldPositions(): Promise<number>;
}
