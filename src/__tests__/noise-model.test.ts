import { effectiveAltFt, HELIPAD_ALT_FT, noiseRadiusM, overlapFraction, SECTOR_R } from "../lib/noise-model";

describe("noiseRadiusM", () => {
  it("noiseRadiusM(HELIPAD_ALT_FT, 60) ≈ 1253 m (±15 m)", () => {
    const r = noiseRadiusM(HELIPAD_ALT_FT, 60);
    expect(r).toBeGreaterThan(1238);
    expect(r).toBeLessThan(1268);
  });

  it("noiseRadiusM(HELIPAD_ALT_FT, 70) ≈ 530 m (±15 m)", () => {
    const r = noiseRadiusM(HELIPAD_ALT_FT, 70);
    expect(r).toBeGreaterThan(515);
    expect(r).toBeLessThan(545);
  });

  it("noiseRadiusM(HELIPAD_ALT_FT, 80) > 0 (helicóptero baixo ainda alcança 80 dB no solo)", () => {
    // HELIPAD_ALT_FT ≈ 2592 ft = ~30 m AGL; R80 ≈ 190 m
    const r = noiseRadiusM(HELIPAD_ALT_FT, 80);
    expect(r).toBeGreaterThan(175);
    expect(r).toBeLessThan(205);
  });

  it("monotônico: R80 < R70 < R60 a HELIPAD_ALT_FT", () => {
    const R60 = noiseRadiusM(HELIPAD_ALT_FT, 60);
    const R70 = noiseRadiusM(HELIPAD_ALT_FT, 70);
    const R80 = noiseRadiusM(HELIPAD_ALT_FT, 80);
    expect(R80).toBeLessThan(R70);
    expect(R70).toBeLessThan(R60);
  });

  it("noiseRadiusM(3500, 80) === 0 (aeronave alta demais para 80 dB chegar ao solo)", () => {
    expect(noiseRadiusM(3500, 80)).toBe(0);
  });

  it("noiseRadiusM(10000, 60) === 0 (~2288 m AGL — acima do alcance de 60 dB com α=3.5 dB/km)", () => {
    // aglM = 10000*0.3048 - 760 ≈ 2288 m; slantLp(2288) ≈ 51 dB < 60
    expect(noiseRadiusM(10000, 60)).toBe(0);
  });

  it("noiseRadiusM(5000, 60) > 0 (764 m AGL ainda dentro do alcance de 60 dB)", () => {
    // aglM = 5000*0.3048 - 760 ≈ 764 m; slantLp(764) ≈ 66 dB > 60
    expect(noiseRadiusM(5000, 60)).toBeGreaterThan(0);
  });

  it("altitude AGL ≤ 0 → retorna 0", () => {
    // Aeronave abaixo do terreno de SP (600 ft MSL < 760 m MSL) → aglM ≤ 0
    expect(noiseRadiusM(600, 60)).toBe(0);
  });
});

describe("effectiveAltFt", () => {
  it("effectiveAltFt(undefined) === HELIPAD_ALT_FT", () => {
    expect(effectiveAltFt(undefined)).toBe(HELIPAD_ALT_FT);
  });

  it("effectiveAltFt(null) === HELIPAD_ALT_FT", () => {
    expect(effectiveAltFt(null)).toBe(HELIPAD_ALT_FT);
  });

  it("effectiveAltFt(9999) === 9999 (altitude acima do piso de heliporto)", () => {
    expect(effectiveAltFt(9999)).toBe(9999);
  });

  it("effectiveAltFt(HELIPAD_ALT_FT - 1) === HELIPAD_ALT_FT (abaixo do piso)", () => {
    expect(effectiveAltFt(HELIPAD_ALT_FT - 1)).toBe(HELIPAD_ALT_FT);
  });
});

describe("overlapFraction", () => {
  it("overlapFraction(0, SECTOR_R, 500) === 1 (setor totalmente dentro do anel)", () => {
    // d=0, r1=SECTOR_R=134, r2=500 → d + r1 <= r2 → 0+134 <= 500 → returns 1
    expect(overlapFraction(0, SECTOR_R, 500)).toBe(1);
  });

  it("sem sobreposição quando d >= r1 + r2", () => {
    expect(overlapFraction(300, 100, 100)).toBe(0);
  });

  it("retorna 0 quando r2 <= 0", () => {
    expect(overlapFraction(50, SECTOR_R, 0)).toBe(0);
  });

  it("retorna 0 quando r1 <= 0", () => {
    expect(overlapFraction(50, 0, 500)).toBe(0);
  });

  it("anel totalmente dentro do setor — retorna proporção de áreas", () => {
    // d + r2 <= r1 → 0 + 50 <= 500 → (r2/r1)^2 = (50/500)^2 = 0.01
    const frac = overlapFraction(0, 500, 50);
    expect(frac).toBeCloseTo(0.01, 5);
  });

  it("caso geral: interseção parcial retorna valor entre 0 e 1", () => {
    const frac = overlapFraction(200, 134, 300);
    expect(frac).toBeGreaterThan(0);
    expect(frac).toBeLessThanOrEqual(1);
  });
});
