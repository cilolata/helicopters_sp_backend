import type { SectorGrid } from "../lib/sector-grid";
import { getDistricts, setSectorGrid } from "../lib/sector-grid";
import type { INoiseDistrictsRepository } from "../repositories/noise-districts.repository.interface";
import { GetNoiseDistrictsUseCase } from "../use-cases.ts/get-noise-districts-use-case";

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
  lat: [enc(-23.55, lat0), enc(-23.6, lat0)],
  lon: [enc(-46.63, lon0), enc(-46.68, lon0)],
  pop: [5000, 3000],
  dist: [0, 1],
  districts: [
    { code: "355030885", name: "MOEMA", lat: -23.55, lon: -46.63 },
    { code: "355030886", name: "SAÚDE", lat: -23.6, lon: -46.68 },
  ],
};

// ---- Mock repo ---------------------------------------------------------------

const mockRows = [
  {
    district_code: "355030885",
    district_name: "MOEMA",
    sec60: 300,
    sec70: 240,
    sec80: 90,
    person_sec70: 7200,
    max_residents60: 4200,
    max_residents70: 3100,
    max_residents80: 500,
  },
  {
    district_code: "355030886",
    district_name: "SAÚDE",
    sec60: 120,
    sec70: 60,
    sec80: 0,
    person_sec70: 1800,
    max_residents60: 1500,
    max_residents70: 800,
    max_residents80: 0,
  },
];

const mockRepo: INoiseDistrictsRepository = {
  increment: jest.fn(),
  getByDate: jest.fn().mockResolvedValue(mockRows),
  deleteOldNoise: jest.fn().mockResolvedValue(0),
};

// ---- Tests ------------------------------------------------------------------

describe("GetNoiseDistrictsUseCase", () => {
  beforeEach(() => {
    setSectorGrid(sectorFixture);
    jest.clearAllMocks();
    (mockRepo.getByDate as jest.Mock).mockResolvedValue(mockRows);
  });

  afterAll(() => {
    setSectorGrid(null);
  });

  it("retorna a data passada como parâmetro", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const result = await uc.execute("2025-01-15");
    expect(result.date).toBe("2025-01-15");
  });

  it("usa data BRT atual quando não passada", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const result = await uc.execute();
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mockRepo.getByDate).toHaveBeenCalledWith(result.date);
  });

  it("mapeia max_residents60/70/80 para maxResidents60/70/80 sem divisão", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const { districts } = await uc.execute("2025-01-15");
    const d = districts.find((r) => r.code === "355030885")!;
    expect(d.maxResidents60).toBe(4200);
    expect(d.maxResidents70).toBe(3100);
    expect(d.maxResidents80).toBe(500);
  });

  it("enriquece lat/lon a partir do grid de setores", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const { districts } = await uc.execute("2025-01-15");
    const moema = districts.find((r) => r.code === "355030885")!;
    expect(moema.lat).toBe(-23.55);
    expect(moema.lon).toBe(-46.63);
  });

  it("retorna lat/lon nulos quando o distrito não está no grid", async () => {
    setSectorGrid(null);
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const { districts } = await uc.execute("2025-01-15");
    for (const d of districts) {
      expect(d.lat).toBeNull();
      expect(d.lon).toBeNull();
    }
  });

  it("retorna lista vazia quando não há dados para a data", async () => {
    (mockRepo.getByDate as jest.Mock).mockResolvedValueOnce([]);
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const { districts } = await uc.execute("2025-01-15");
    expect(districts).toEqual([]);
  });

  it("processa múltiplos distritos corretamente", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    const { districts } = await uc.execute("2025-01-15");
    expect(districts).toHaveLength(2);
    const saude = districts.find((r) => r.code === "355030886")!;
    expect(saude.maxResidents70).toBe(800);
    expect(saude.maxResidents80).toBe(0);
  });

  it("chama getByDate com a data correta", async () => {
    const uc = new GetNoiseDistrictsUseCase(mockRepo, getDistricts);
    await uc.execute("2025-06-30");
    expect(mockRepo.getByDate).toHaveBeenCalledWith("2025-06-30");
  });
});
