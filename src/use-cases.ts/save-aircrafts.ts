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

  private static readonly SP_BOUNDS = {
    minLat: -24.01,
    maxLat: -23.356,
    minLon: -46.826,
    maxLon: -46.365,
  };

  private static readonly RJ_BOUNDS = {
    minLat: -23.09,
    maxLat: -22.74,
    minLon: -43.80,
    maxLon: -43.09,
  };

  // Matrículas bloqueadas: nunca são salvas, agregadas ou enviadas ao front.
  // Comparadas já normalizadas (maiúsculas, sem hífens).
  private static readonly BLOCKED_CALLSIGNS = new Set(["PRPUB", "PSGER"]);

  private isInSaoPaulo(ac: AircraftRaw): boolean {
    const { minLat, maxLat, minLon, maxLon } = SaveAircraftUseCase.SP_BOUNDS;
    return (
      ac.lat! >= minLat &&
      ac.lat! <= maxLat &&
      ac.lon! >= minLon &&
      ac.lon! <= maxLon
    );
  }

  private isInRioDeJaneiro(ac: AircraftRaw): boolean {
    const { minLat, maxLat, minLon, maxLon } = SaveAircraftUseCase.RJ_BOUNDS;
    return (
      ac.lat! >= minLat &&
      ac.lat! <= maxLat &&
      ac.lon! >= minLon &&
      ac.lon! <= maxLon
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

      const inSP = this.isInSaoPaulo(ac);
      const inRJ = !inSP && this.isInRioDeJaneiro(ac);
      if (!inSP && !inRJ) continue;
      if (ac.ground) continue;

      const callsign = ac.flight ? normalizeCallsign(ac.flight) : "";
      const entry = callsign ? this.registry.get(callsign) : undefined;
      const isHelicopter = !!entry || ac.category === "A7";
      if (!isHelicopter) continue;
      if (
        this.isPolice(entry) ||
        callsign.includes("PRPUB") ||
        callsign.includes("PSGER")
      )
        continue;

      const icao = ac.hex.toUpperCase().padStart(6, "0");
      const alt = toAlt(ac.alt_geom) ?? toAlt(ac.alt_baro) ?? null;
      const city = inSP ? "SP" : "RJ";

      // Only push to the live cache when the aircraft is in SP
      // (the live map view is SP-centric; a separate RJ live view is not yet implemented)
      if (inSP) {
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
        });
      }

      await Promise.all([
        ...(inSP ? [this.repository.savePosition(icao, ac.lat!, ac.lon!, alt)] : []),
        this.repository.saveDailyFlight(
          icao,
          brtDate,
          now,
          ac.lat!,
          ac.lon!,
          alt,
          city,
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

    updateCache(live);
  }
}
