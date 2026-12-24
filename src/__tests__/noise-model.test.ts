import {
  noiseRadiusM,
  effectiveAltFt,
  overlapFraction,
  HELIPAD_ALT_FT,
  SECTOR_R,
} from '../lib/noise-model'

describe('noiseRadiusM', () => {
  it('noiseRadiusM(HELIPAD_ALT_FT, 60) ≈ 2060 m (±10 m)', () => {
    const r = noiseRadiusM(HELIPAD_ALT_FT, 60)
    expect(r).toBeGreaterThan(2050)
    expect(r).toBeLessThan(2070)
  })

  it('noiseRadiusM(HELIPAD_ALT_FT, 70) ≈ 848 m (±10 m)', () => {
    const r = noiseRadiusM(HELIPAD_ALT_FT, 70)
    expect(r).toBeGreaterThan(838)
    expect(r).toBeLessThan(858)
  })

  it('noiseRadiusM(3500, 80) === 0 (aeronave alta demais para 80 dB chegar ao solo)', () => {
    expect(noiseRadiusM(3500, 80)).toBe(0)
  })
})

describe('effectiveAltFt', () => {
  it('effectiveAltFt(undefined) === HELIPAD_ALT_FT', () => {
    expect(effectiveAltFt(undefined)).toBe(HELIPAD_ALT_FT)
  })

  it('effectiveAltFt(null) === HELIPAD_ALT_FT', () => {
    expect(effectiveAltFt(null)).toBe(HELIPAD_ALT_FT)
  })

  it('effectiveAltFt(9999) === 9999 (altitude acima do piso de heliporto)', () => {
    expect(effectiveAltFt(9999)).toBe(9999)
  })

  it('effectiveAltFt(HELIPAD_ALT_FT - 1) === HELIPAD_ALT_FT (abaixo do piso)', () => {
    expect(effectiveAltFt(HELIPAD_ALT_FT - 1)).toBe(HELIPAD_ALT_FT)
  })
})

describe('overlapFraction', () => {
  it('overlapFraction(0, SECTOR_R, 500) === 1 (setor totalmente dentro do anel)', () => {
    // d=0, r1=SECTOR_R=134, r2=500 → d + r1 <= r2 → 0+134 <= 500 → returns 1
    expect(overlapFraction(0, SECTOR_R, 500)).toBe(1)
  })

  it('sem sobreposição quando d >= r1 + r2', () => {
    expect(overlapFraction(300, 100, 100)).toBe(0)
  })

  it('retorna 0 quando r2 <= 0', () => {
    expect(overlapFraction(50, SECTOR_R, 0)).toBe(0)
  })

  it('retorna 0 quando r1 <= 0', () => {
    expect(overlapFraction(50, 0, 500)).toBe(0)
  })

  it('anel totalmente dentro do setor — retorna proporção de áreas', () => {
    // d + r2 <= r1 → 0 + 50 <= 500 → (r2/r1)^2 = (50/500)^2 = 0.01
    const frac = overlapFraction(0, 500, 50)
    expect(frac).toBeCloseTo(0.01, 5)
  })

  it('caso geral: interseção parcial retorna valor entre 0 e 1', () => {
    const frac = overlapFraction(200, 134, 300)
    expect(frac).toBeGreaterThan(0)
    expect(frac).toBeLessThanOrEqual(1)
  })
})
