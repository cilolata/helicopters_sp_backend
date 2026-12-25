import type { AircraftRaw, Dump1090Response } from "../entities/models/aircraft.interface";
import { env } from "../env";
import type { LiveAircraft } from "../lib/aircraft-cache";
import { HELICOPTER_TYPE_CODES } from "../lib/helicopter-types";
import { computeDistrictExposure, getDistricts } from "../lib/sector-grid";
import type { INoiseDistrictsRepository } from "../repositories/noise-districts.repository.interface";
import type { IWriteAircraftsRepository } from "../repositories/write-aircrafts.repository.interface";
import { brtDateString } from "../utils/brt";

function parseAltitude(raw: number | string | null | undefined): number | null {
  if (raw == null || raw === "ground") return null;
  return typeof raw === "number" ? raw : null;
}

function normalizeCallsign(flight: string): string {
  return flight.trim().replace(/-/g, "").toUpperCase();
}

type AcceptedAircraft = { lat: number; lon: number; altitude: number | null };

type NoiseRow = {
  code: string;
  name: string;
  sec60: number;
  sec70: number;
  sec80: number;
  personSec70: number;
  peakResidents60: number;
  peakResidents70: number;
  peakResidents80: number;
};

export type ComputeExposureFn = (accepted: AcceptedAircraft[], pollSeconds: number) => NoiseRow[];

function defaultComputeExposure(accepted: AcceptedAircraft[], pollSeconds: number): NoiseRow[] {
  const exposure = computeDistrictExposure(accepted, pollSeconds);
  if (exposure.size === 0) return [];
  const districts = getDistricts();
  return Array.from(exposure.entries()).map(([di, e]) => ({
    code: districts[di]?.code ?? String(di),
    name: districts[di]?.name ?? String(di),
    sec60: e.sec60,
    sec70: e.sec70,
    sec80: e.sec80,
    personSec70: e.personSec70,
    peakResidents60: e.peakResidents60,
    peakResidents70: e.peakResidents70,
    peakResidents80: e.peakResidents80,
  }));
}

export class SaveAircraftUseCase {
  constructor(
    private repository: IWriteAircraftsRepository,
    private registry: Set<string>,
    private noiseRepo: INoiseDistrictsRepository | undefined = undefined,
    private cacheUpdate: (live: LiveAircraft[]) => void = () => {},
    private computeExposureFn: ComputeExposureFn = defaultComputeExposure,
  ) {}

  private static readonly BR_BOUNDS = {
    minLat: -33.75,
    maxLat: 5.27,
    minLon: -73.99,
    maxLon: -28.85,
  };

  private static readonly SP_STATE_BOUNDS = {
    minLat: -25.32,
    maxLat: -19.78,
    minLon: -53.11,
    maxLon: -44.16,
  };

  private static readonly SP_CITY_BOUNDS = {
    minLat: -24.01,
    maxLat: -23.356,
    minLon: -46.826,
    maxLon: -46.365,
  };

  private static readonly BLOCKED_CALLSIGNS = env.blockedCallsigns;

  private isInBounds(ac: AircraftRaw, bounds: typeof SaveAircraftUseCase.BR_BOUNDS): boolean {
    return ac.lat! >= bounds.minLat && ac.lat! <= bounds.maxLat && ac.lon! >= bounds.minLon && ac.lon! <= bounds.maxLon;
  }

  private hasPosition(ac: AircraftRaw): boolean {
    return ac.lat != null && ac.lon != null;
  }

  private hasIdentity(ac: AircraftRaw): boolean {
    return !!ac.hex;
  }

  private async persistNoiseExposure(accepted: AcceptedAircraft[], brtDate: string): Promise<void> {
    if (!this.noiseRepo || accepted.length === 0) return;
    try {
      const rows = this.computeExposureFn(accepted, env.pollIntervalMs / 1000);
      if (rows.length > 0) await this.noiseRepo.increment(brtDate, rows);
    } catch (err) {
      console.error("[save-aircrafts] Erro ao persistir exposição a ruído:", err);
    }
  }

  async execute(response: Dump1090Response): Promise<void> {
    const now = new Date();
    const brtDate = brtDateString(now);
    const live: LiveAircraft[] = [];
    const accepted: AcceptedAircraft[] = [];

    const list = response.aircraft ?? response.ac ?? [];
    for (const ac of list) {
      if (ac.on_ground != null && ac.ground == null) ac.ground = ac.on_ground;
      if (!this.hasIdentity(ac)) continue;

      const callsign = ac.flight ? normalizeCallsign(ac.flight) : "";
      const reg = ac.r ? normalizeCallsign(ac.r) : "";
      const isKnownHeli = (callsign && this.registry.has(callsign)) || (reg && this.registry.has(reg));
      const isKnownType = !!ac.t && HELICOPTER_TYPE_CODES.has(ac.t.trim().toUpperCase());
      const isHelicopter = isKnownHeli || isKnownType || ac.category === "A7";
      if (!isHelicopter) continue;

      // Para aeronaves identificadas só por A7 ou tipo ICAO (sem matrícula ANAC),
      // exige pelo menos 1 msg para evitar fantasmas de ADS-B
      if (!isKnownHeli && (ac.messages ?? 0) < 1) continue;
      // Sem posição não há o que renderizar
      if (!this.hasPosition(ac)) continue;
      if (SaveAircraftUseCase.BLOCKED_CALLSIGNS.has(callsign)) continue;

      if (!this.isInBounds(ac, SaveAircraftUseCase.BR_BOUNDS)) continue;
      if (!this.isInBounds(ac, SaveAircraftUseCase.SP_STATE_BOUNDS)) continue;

      const inSPCity = this.isInBounds(ac, SaveAircraftUseCase.SP_CITY_BOUNDS);
      const icao = ac.hex.toUpperCase().padStart(6, "0");
      const alt = parseAltitude(ac.alt_geom) ?? parseAltitude(ac.alt_baro) ?? null;

      accepted.push({ lat: ac.lat!, lon: ac.lon!, altitude: alt });

      live.push({
        icao_hex: icao,
        callsign: ac.flight?.trim() ?? null,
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
        model: ac.t?.trim().toUpperCase() ?? null,
      });

      await this.repository.savePosition(icao, ac.lat!, ac.lon!, alt);

      if (inSPCity) {
        await Promise.all([
          this.repository.saveDailyFlight(icao, brtDate, now, ac.lat!, ac.lon!, alt, "SP"),
          this.repository.saveAircraft({
            icao_hex: icao,
            first_seen: now,
            last_seen: now,
            last_callsign: ac.flight?.trim().slice(0, 10) ?? null,
            last_squawk: ac.squawk?.slice(0, 4) ?? null,
          }),
        ]);
      }
    }

    this.cacheUpdate(live);
    await this.persistNoiseExposure(accepted, brtDate);
  }
}
