import { IAircraftsRepository } from "../repositories/aircrafts.repository.interface";
import {
  AircraftRaw,
  Dump1090Response,
} from "../entities/models/aircraft.interface";
import { updateCache, LiveAircraft } from "../lib/aircraft-cache";
import { brtDateString } from "../utils/brt";
import { AnacEntry } from "../lib/helicopter-registry";

export type { AnacEntry };

function toAlt(v: number | string | null | undefined): number | null {
  if (v == null || v === "ground") return null;
  return typeof v === "number" ? v : null;
}

function normalizeCallsign(flight: string): string {
  return flight.trim().replace(/-/g, "").toUpperCase();
}

export class SaveAircraftUseCase {
  constructor(
    private repository: IAircraftsRepository,
    private registry: Map<string, AnacEntry>,
  ) {}

  private static readonly BR_BOUNDS = {
    minLat: -33.75,
    maxLat: 5.27,
    minLon: -73.99,
    maxLon: -28.85,
  };

  // Bounding box do estado de SP — gate para o cache ao vivo
  private static readonly SP_STATE_BOUNDS = {
    minLat: -25.32,
    maxLat: -19.78,
    minLon: -53.11,
    maxLon: -44.16,
  };

  // Bounding box do município de SP — gate para gravação em banco
  private static readonly SP_CITY_BOUNDS = {
    minLat: -24.01,
    maxLat: -23.356,
    minLon: -46.826,
    maxLon: -46.365,
  };

  // Matrículas bloqueadas: carregadas da env var BLOCKED_CALLSIGNS (CSV, ex: "PRPUB,PSGER").
  // Comparadas já normalizadas (maiúsculas, sem hífens).
  private static readonly BLOCKED_CALLSIGNS = new Set(
    (process.env.BLOCKED_CALLSIGNS ?? "")
      .split(",")
      .map((s) => s.trim().replace(/-/g, "").toUpperCase())
      .filter(Boolean),
  );

  private isInBounds(
    ac: AircraftRaw,
    bounds: typeof SaveAircraftUseCase.BR_BOUNDS,
  ): boolean {
    return (
      ac.lat! >= bounds.minLat &&
      ac.lat! <= bounds.maxLat &&
      ac.lon! >= bounds.minLon &&
      ac.lon! <= bounds.maxLon
    );
  }

  private isValid(ac: AircraftRaw): boolean {
    return (
      !!ac.hex && ac.lat != null && ac.lon != null && (ac.messages ?? 0) >= 1
    );
  }

  private isPolice(entry: AnacEntry | undefined): boolean {
    const owner = `${entry?.owner ?? ""}`;
    const operator = `${entry?.operator ?? ""}`;
    return (
      owner.includes("polici") ||
      owner.includes("POLÍCIA") ||
      operator.includes("polici") ||
      operator.includes("POLÍCIA")
    );
  }

  async execute(response: Dump1090Response): Promise<void> {
    const now = new Date();
    const brtDate = brtDateString(now);
    const live: LiveAircraft[] = [];

    const list = response.aircraft ?? response.ac ?? [];
    for (const ac of list) {
      if (ac.on_ground != null && ac.ground == null) ac.ground = ac.on_ground;
      if (!this.isValid(ac)) continue;
      if (ac.ground) continue;

      const callsign = ac.flight ? normalizeCallsign(ac.flight) : "";
      const entry = callsign ? this.registry.get(callsign) : undefined;
      const isHelicopter = !!entry || ac.category === "A7";
      if (!isHelicopter) continue;
      if (
        this.isPolice(entry) ||
        SaveAircraftUseCase.BLOCKED_CALLSIGNS.has(callsign)
      )
        continue;

      const inBR = this.isInBounds(ac, SaveAircraftUseCase.BR_BOUNDS);
      if (!inBR) continue;
      const inSPState = this.isInBounds(ac, SaveAircraftUseCase.SP_STATE_BOUNDS);
      if (!inSPState) continue;
      const inSPCity = this.isInBounds(ac, SaveAircraftUseCase.SP_CITY_BOUNDS);
      const icao = ac.hex.toUpperCase().padStart(6, "0");
      const alt = toAlt(ac.alt_geom) ?? toAlt(ac.alt_baro) ?? null;

      live.push({
        icao_hex: icao,
        callsign: ac.flight?.trim() ?? null,
        owner: entry?.owner ?? null,
        model: entry?.model ?? null,
        operator: entry?.operator ?? null,
        altitude: alt,
        ground_speed: ac.gs ?? null,
        track: ac.track ?? null,
        vert_rate: ac.baro_rate ?? ac.vert_rate ?? null,
        lat: ac.lat!,
        lon: ac.lon!,
        on_ground: ac.ground ? 1 : 0,
        captured_at: now.toISOString(),
        type: "helicopter",
        city: inSPCity ? "SP" : "SP_STATE",
      });

      // Save position trail for all SP-state aircraft so the route track
      // follows the helicopter even when it flies outside the municipality.
      await this.repository.savePosition(icao, ac.lat!, ac.lon!, alt)

      if (inSPCity) {
        await Promise.all([
          this.repository.saveDailyFlight(
            icao,
            brtDate,
            now,
            ac.lat!,
            ac.lon!,
            alt,
            "SP",
          ),
          this.repository.saveAircraft({
            icao_hex: icao,
            first_seen: now,
            last_seen: now,
            last_callsign: ac.flight?.trim().slice(0, 10) ?? null,
            last_squawk: ac.squawk?.slice(0, 4) ?? null,
            operator: entry?.operator ?? null,
            owner: entry?.owner ?? null,
            model: entry?.model ?? null,
          }),
        ]);
      }
    }

    updateCache(live);
  }
}
