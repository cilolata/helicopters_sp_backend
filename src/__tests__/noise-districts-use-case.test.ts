import type { Dump1090Response } from "../entities/models/aircraft.interface";
import { HELIPAD_ALT_FT } from "../lib/noise-model";
import type { SectorGrid } from "../lib/sector-grid";
import { setSectorGrid } from "../lib/sector-grid";
import type { IAircraftsRepository } from "../repositories/aircrafts.repository.interface";
import type { INoiseDistrictsRepository } from "../repositories/noise-districts.repository.interface";
import { SaveAircraftUseCase } from "../use-cases.ts/save-aircrafts";

// ---- Fixtures ---------------------------------------------------------------

const SCALE = 100_000;
const lat0 = -24.0;
const lon0 = -47.0;

function enc(v: number, base: number): number {
  return Math.round((v - base) * SCALE);
}

const sectorFixture: SectorGrid = {
  lat0,
  lon0,
  scale: SCALE,
  lat: [enc(-23.55, lat0)],
  lon: [enc(-46.63, lon0)],
  pop: [5000],
  dist: [0],
  districts: [{ code: "355030885", name: "MOEMA", lat: -23.55, lon: -46.63 }],
};

// ---- Mocks ------------------------------------------------------------------

const testRegistry = new Set(["PPAIS", "PPDUM"]);

const mockRepo: IAircraftsRepository = {
  savePosition: jest.fn().mockResolvedValue(undefined),
  saveAircraft: jest.fn().mockResolvedValue(undefined),
  saveDailyFlight: jest.fn().mockResolvedValue(undefined),
  findToday: jest.fn().mockResolvedValue([]),
  findByDate: jest.fn().mockResolvedValue([]),
  findRoute: jest.fn().mockResolvedValue([]),
  deleteOldPositions: jest.fn().mockResolvedValue(0),
  deleteOldDailyFlights: jest.fn().mockResolvedValue(0),
};

const mockNoiseRepo: INoiseDistrictsRepository = {
  increment: jest.fn().mockResolvedValue(undefined),
  getByDate: jest.fn().mockResolvedValue([]),
};

// ---- Helpers ----------------------------------------------------------------

function makeResponse(overrides = {}): Dump1090Response {
  return {
    aircraft: [
      {
        hex: "e48832",
        flight: "PP-AIS",
        lat: -23.55,
        lon: -46.63,
        messages: 5,
        gs: 60,
        alt_baro: HELIPAD_ALT_FT + 500,
        track: 90,
        ...overrides,
      },
    ],
  };
}

// ---- Tests ------------------------------------------------------------------

describe("SaveAircraftUseCase — noise repo integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setSectorGrid(sectorFixture);
  });

  afterAll(() => {
    setSectorGrid(null);
  });

  it("chama noiseRepo.increment com date BRT e rows não-vazias quando há aeronave no SP_STATE", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, mockNoiseRepo);
    await useCase.execute(makeResponse());

    expect(mockNoiseRepo.increment).toHaveBeenCalledTimes(1);
    const [date, rows] = (mockNoiseRepo.increment as jest.Mock).mock.calls[0];
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({
      code: "355030885",
      name: "MOEMA",
    });
  });

  it("NÃO chama noiseRepo.increment quando não há aeronaves", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, mockNoiseRepo);
    await useCase.execute({ aircraft: [] });
    expect(mockNoiseRepo.increment).not.toHaveBeenCalled();
  });

  it("funciona sem noiseRepo (parâmetro opcional) — testes existentes não quebram", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry);
    await expect(useCase.execute(makeResponse())).resolves.not.toThrow();
    expect(mockNoiseRepo.increment).not.toHaveBeenCalled();
  });

  it("aeronave fora do SP_STATE não gera chamada ao noiseRepo", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, mockNoiseRepo);
    // Curitiba — fora do SP_STATE_BOUNDS
    await useCase.execute(makeResponse({ lat: -25.43, lon: -49.27 }));
    expect(mockNoiseRepo.increment).not.toHaveBeenCalled();
  });

  it("rows passadas ao noiseRepo contêm peakResidents60/70/80 como números", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, mockNoiseRepo);
    await useCase.execute(makeResponse());

    expect(mockNoiseRepo.increment).toHaveBeenCalledTimes(1);
    const [, rows] = (mockNoiseRepo.increment as jest.Mock).mock.calls[0];
    expect(rows.length).toBeGreaterThan(0);
    const row = rows[0];
    expect(typeof row.peakResidents60).toBe("number");
    expect(typeof row.peakResidents70).toBe("number");
    expect(typeof row.peakResidents80).toBe("number");
    // Invariante: 60 dB range ≥ 70 dB range ≥ 80 dB range
    expect(row.peakResidents60).toBeGreaterThanOrEqual(row.peakResidents70);
    expect(row.peakResidents70).toBeGreaterThanOrEqual(row.peakResidents80);
  });

  it("rows contêm sec60/sec70/sec80 e personSec70 como números", async () => {
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, mockNoiseRepo);
    await useCase.execute(makeResponse());

    const [, rows] = (mockNoiseRepo.increment as jest.Mock).mock.calls[0];
    const row = rows[0];
    expect(typeof row.sec60).toBe("number");
    expect(typeof row.sec70).toBe("number");
    expect(typeof row.sec80).toBe("number");
    expect(typeof row.personSec70).toBe("number");
    expect(row.sec60).toBeGreaterThanOrEqual(row.sec70);
    expect(row.sec70).toBeGreaterThanOrEqual(row.sec80);
  });
});
