import { HELIPAD_ALT_FT, noiseRadiusM } from "../lib/noise-model";
import type { SectorGrid } from "../lib/sector-grid";
import { computeDistrictExposure, setSectorGrid } from "../lib/sector-grid";

// ---- Fixture ----------------------------------------------------------------
// 2 distritos: d0 (index 0), d1 (index 1)
// 3 setores:
//   setor 0 (d0): lat=-23.55, lon=-46.63  (centro de SP)
//   setor 1 (d0): lat=-23.56, lon=-46.64
//   setor 2 (d1): lat=-23.70, lon=-46.70  (distante)

const SCALE = 100_000;
const lat0 = -24.0;
const lon0 = -47.0;

function enc(v: number, base: number): number {
  return Math.round((v - base) * SCALE);
}

const fixture: SectorGrid = {
  lat0,
  lon0,
  scale: SCALE,
  lat: [enc(-23.55, lat0), enc(-23.56, lat0), enc(-23.7, lat0)],
  lon: [enc(-46.63, lon0), enc(-46.64, lon0), enc(-46.7, lon0)],
  pop: [1000, 500, 800],
  dist: [0, 0, 1],
  districts: [
    { code: "D0", name: "Distrito Zero", lat: -23.55, lon: -46.63 },
    { code: "D1", name: "Distrito Um", lat: -23.7, lon: -46.7 },
  ],
};

beforeEach(() => {
  setSectorGrid(fixture);
});

afterAll(() => {
  setSectorGrid(null);
});

// ---- Testes -----------------------------------------------------------------

describe("computeDistrictExposure", () => {
  const POLL = 30; // seconds

  it("aeronave sobre setor de d0 → d0 tem sec70>0 e personSec70>0, d1 tem sec70=0", () => {
    // Aeronave em cima do setor 0 de d0
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    const R70 = noiseRadiusM(HELIPAD_ALT_FT, 70);
    // R70 ≈ 848 m >> distância ao setor 0 (=0), setor 1 (pequena), setor 2 (longe)
    expect(R70).toBeGreaterThan(0);

    const result = computeDistrictExposure([ac], POLL);

    const d0 = result.get(0);
    expect(d0).toBeDefined();
    expect(d0?.sec70).toBe(POLL);
    expect(d0?.personSec70).toBeGreaterThan(0);

    // d1 está a ~17 km — fora do raio R70 ≈ 848 m
    const d1 = result.get(1);
    expect(d1?.sec70 ?? 0).toBe(0);
  });

  it("aeronave muito longe de todos os setores → resultado vazio", () => {
    // Aeronave no Rio de Janeiro — fora de qualquer raio R60
    const ac = { lat: -22.9, lon: -43.17, altitude: undefined };
    const result = computeDistrictExposure([ac], POLL);
    expect(result.size).toBe(0);
  });

  it("sem aeronaves → resultado vazio", () => {
    const result = computeDistrictExposure([], POLL);
    expect(result.size).toBe(0);
  });

  it("aeronave sem altitude usa HELIPAD_ALT_FT e ainda gera exposição", () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: null };
    const result = computeDistrictExposure([ac], POLL);
    const d0 = result.get(0);
    expect(d0).toBeDefined();
    expect(d0?.sec60).toBe(POLL);
  });
});

// ---- peakResidents60/70/80 --------------------------------------------------
//
// Pico instantâneo de moradores expostos em cada banda. Para cada setor, a
// fração de sobreposição (círculo do setor × isólinha) é calculada e somada
// por distrito. Dois helicópteros sobre o MESMO setor não duplicam — prevalece
// a maior fração (max por setor, sum por distrito).

describe("computeDistrictExposure — peakResidents60/70/80", () => {
  const POLL = 30;

  it("aeronave diretamente sobre o setor: groundM=0 → overlapFraction=1 → peakResidents70 ≈ pop", () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    const d0 = computeDistrictExposure([ac], POLL).get(0)!;
    // Setor 0 (pop=1000) exatamente abaixo — overlapFraction=1 → peakRes70 = 1000
    expect(d0.peakResidents70).toBeGreaterThan(900);
    expect(d0.peakResidents70).toBeLessThanOrEqual(1000);
  });

  it("invariante de banda: peakResidents60 ≥ peakResidents70 ≥ peakResidents80 ≥ 0", () => {
    // Com os parâmetros atuais (L_REF=86, α=3.5) os três raios (R60≈1253 m,
    // R70≈530 m, R80≈190 m) abrangem o setor 0 (groundM=0) completamente —
    // overlapFraction=1 nas três bandas → peaks iguais. O invariante ≥ sempre vale.
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    const d0 = computeDistrictExposure([ac], POLL).get(0)!;
    expect(d0.peakResidents60).toBeGreaterThanOrEqual(d0.peakResidents70);
    expect(d0.peakResidents70).toBeGreaterThanOrEqual(d0.peakResidents80);
    expect(d0.peakResidents80).toBeGreaterThan(0);
  });

  it("dois helicópteros idênticos sobre o mesmo ponto: peakResidents não duplica", () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    const single = computeDistrictExposure([ac], POLL);
    const double = computeDistrictExposure([ac, ac], POLL);
    expect(double.get(0)?.peakResidents70).toBe(single.get(0)?.peakResidents70);
    expect(double.get(0)?.peakResidents60).toBe(single.get(0)?.peakResidents60);
  });

  it("dois helicópteros em setores distintos do mesmo distrito: peakResidents ≥ qualquer um sozinho", () => {
    const ac0 = { lat: -23.55, lon: -46.63, altitude: undefined }; // perto setor 0 (pop=1000)
    const ac1 = { lat: -23.56, lon: -46.64, altitude: undefined }; // perto setor 1 (pop=500)
    const r0 = computeDistrictExposure([ac0], POLL);
    const r1 = computeDistrictExposure([ac1], POLL);
    const rBoth = computeDistrictExposure([ac0, ac1], POLL);
    const best = Math.max(r0.get(0)?.peakResidents70 ?? 0, r1.get(0)?.peakResidents70 ?? 0);
    expect(rBoth.get(0)?.peakResidents70).toBeGreaterThanOrEqual(best);
  });

  it("aeronave muito alta (10 000 ft) não alcança 70 dB no solo → peakResidents70 = 0", () => {
    // noiseRadiusM(10000, 70): aglM ≈ 2288 m → slantLp(2288) < 70 dB → retorna 0
    const ac = { lat: -23.55, lon: -46.63, altitude: 10000 };
    expect(computeDistrictExposure([ac], POLL).get(0)?.peakResidents70 ?? 0).toBe(0);
  });

  it("d1 (longe de d0) não recebe peakResidents quando só d0 é coberto", () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    expect(computeDistrictExposure([ac], POLL).get(1)?.peakResidents70 ?? 0).toBe(0);
  });

  it("peakResidents são inteiros (Math.round aplicado no agregado)", () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined };
    const d0 = computeDistrictExposure([ac], POLL).get(0)!;
    expect(Number.isInteger(d0.peakResidents60)).toBe(true);
    expect(Number.isInteger(d0.peakResidents70)).toBe(true);
    expect(Number.isInteger(d0.peakResidents80)).toBe(true);
  });

  it("sem aeronaves → mapa vazio (peakResidents implicitamente 0)", () => {
    expect(computeDistrictExposure([], POLL).size).toBe(0);
  });
});
