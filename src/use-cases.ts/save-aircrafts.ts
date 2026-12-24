import { IAircraftsRepository } from "../repositories/aircrafts.repository.interface";
import { INoiseDistrictsRepository } from "../repositories/noise-districts.repository.interface";
import {
  AircraftRaw,
  Dump1090Response,
} from "../entities/models/aircraft.interface";
import { updateCache, LiveAircraft } from "../lib/aircraft-cache";
import { brtDateString } from "../utils/brt";
import { env } from "../env";
import { computeDistrictExposure, getDistricts } from "../lib/sector-grid";

function parseAltitude(raw: number | string | null | undefined): number | null {
  if (raw == null || raw === "ground") return null;
  return typeof raw === "number" ? raw : null;
}

function normalizeCallsign(flight: string): string {
  return flight.trim().replace(/-/g, "").toUpperCase();
}

export class SaveAircraftUseCase {
  constructor(
    private repository: IAircraftsRepository,
    private registry: Set<string>,
    private noiseRepo?: INoiseDistrictsRepository,
  ) {}

  private static readonly BR_BOUNDS = {
    minLat: -33.75, maxLat: 5.27, minLon: -73.99, maxLon: -28.85,
  };

  private static readonly SP_STATE_BOUNDS = {
    minLat: -25.32, maxLat: -19.78, minLon: -53.11, maxLon: -44.16,
  };

  private static readonly SP_CITY_BOUNDS = {
    minLat: -24.01, maxLat: -23.356, minLon: -46.826, maxLon: -46.365,
  };

  private static readonly BLOCKED_CALLSIGNS = env.blockedCallsigns;

  private isInBounds(ac: AircraftRaw, bounds: typeof SaveAircraftUseCase.BR_BOUNDS): boolean {
    return (
      ac.lat! >= bounds.minLat && ac.lat! <= bounds.maxLat &&
      ac.lon! >= bounds.minLon && ac.lon! <= bounds.maxLon
    );
  }

  private isValid(ac: AircraftRaw): boolean {
    return !!ac.hex && ac.lat != null && ac.lon != null && (ac.messages ?? 0) >= 1;
  }

  async execute(response: Dump1090Response): Promise<void> {
    const now = new Date();
    const brtDate = brtDateString(now);
    const live: LiveAircraft[] = [];
    // All aircraft that passed SP_STATE filter (for noise computation)
    const accepted: Array<{ lat: number; lon: number; altitude: number | null }> = [];

    const list = response.aircraft ?? response.ac ?? [];
    for (const ac of list) {
      if (ac.on_ground != null && ac.ground == null) ac.ground = ac.on_ground;
      if (!this.isValid(ac)) continue;
      if (ac.ground) continue;

      const callsign = ac.flight ? normalizeCallsign(ac.flight) : "";
      const isKnownHeli = callsign ? this.registry.has(callsign) : false;
      const isHelicopter = isKnownHeli || ac.category === "A7";
      if (!isHelicopter) continue;
      if (SaveAircraftUseCase.BLOCKED_CALLSIGNS.has(callsign)) continue;

      if (!this.isInBounds(ac, SaveAircraftUseCase.BR_BOUNDS)) continue;
      if (!this.isInBounds(ac, SaveAircraftUseCase.SP_STATE_BOUNDS)) continue;

      const inSPCity = this.isInBounds(ac, SaveAircraftUseCase.SP_CITY_BOUNDS);
      const icao = ac.hex.toUpperCase().padStart(6, "0");
      const alt = parseAltitude(ac.alt_geom) ?? parseAltitude(ac.alt_baro) ?? null;

      // Collect for noise computation (all SP_STATE aircraft)
      accepted.push({ lat: ac.lat!, lon: ac.lon!, altitude: alt });

      live.push({
        icao_hex:     icao,
        callsign:     ac.flight?.trim() ?? null,
        altitude:     alt,
        ground_speed: ac.gs ?? null,
        track:        ac.track ?? null,
        vert_rate:    ac.baro_rate ?? ac.vert_rate ?? null,
        lat:          ac.lat!,
        lon:          ac.lon!,
        on_ground:    ac.ground ? 1 : 0,
        captured_at:  now.toISOString(),
        type:         "helicopter",
        city:         inSPCity ? "SP" : "SP_STATE",
        model:        ac.t?.trim().toUpperCase() ?? null,
      });

      await this.repository.savePosition(icao, ac.lat!, ac.lon!, alt);

      if (inSPCity) {
        await Promise.all([
          this.repository.saveDailyFlight(icao, brtDate, now, ac.lat!, ac.lon!, alt, "SP"),
          this.repository.saveAircraft({
            icao_hex:      icao,
            first_seen:    now,
            last_seen:     now,
            last_callsign: ac.flight?.trim().slice(0, 10) ?? null,
            last_squawk:   ac.squawk?.slice(0, 4) ?? null,
          }),
        ]);
      }
    }

    updateCache(live);

    // Noise exposure aggregation — independent, errors must not affect main save
    if (this.noiseRepo && accepted.length > 0) {
      try {
        const pollSeconds = env.pollIntervalMs / 1000;
        const exposure = computeDistrictExposure(accepted, pollSeconds);
        if (exposure.size > 0) {
          const districts = getDistricts();
          const rows = Array.from(exposure.entries()).map(([di, e]) => ({
            code:            districts[di]?.code ?? String(di),
            name:            districts[di]?.name ?? String(di),
            sec60:           e.sec60,
            sec70:           e.sec70,
            sec80:           e.sec80,
            personSec70:     e.personSec70,
            peakResidents60: e.peakResidents60,
            peakResidents70: e.peakResidents70,
            peakResidents80: e.peakResidents80,
          }));
          await this.noiseRepo.increment(brtDate, rows);
        }
      } catch (err) {
        console.error('[save-aircrafts] Erro ao persistir exposição a ruído:', err);
      }
    }
  }
}
