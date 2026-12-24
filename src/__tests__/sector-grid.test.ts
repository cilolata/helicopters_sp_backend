import { setSectorGrid, computeDistrictExposure } from '../lib/sector-grid'
import type { SectorGrid } from '../lib/sector-grid'
import { noiseRadiusM, HELIPAD_ALT_FT } from '../lib/noise-model'

// ---- Fixture ----------------------------------------------------------------
// 2 distritos: d0 (index 0), d1 (index 1)
// 3 setores:
//   setor 0 (d0): lat=-23.55, lon=-46.63  (centro de SP)
//   setor 1 (d0): lat=-23.56, lon=-46.64
//   setor 2 (d1): lat=-23.70, lon=-46.70  (distante)

const SCALE = 100_000
const lat0  = -24.0
const lon0  = -47.0

function enc(v: number, base: number): number {
  return Math.round((v - base) * SCALE)
}

const fixture: SectorGrid = {
  lat0,
  lon0,
  scale: SCALE,
  lat:  [enc(-23.55, lat0), enc(-23.56, lat0), enc(-23.70, lat0)],
  lon:  [enc(-46.63, lon0), enc(-46.64, lon0), enc(-46.70, lon0)],
  pop:  [1000, 500, 800],
  dist: [0, 0, 1],
  districts: [
    { code: 'D0', name: 'Distrito Zero', lat: -23.55, lon: -46.63 },
    { code: 'D1', name: 'Distrito Um',   lat: -23.70, lon: -46.70 },
  ],
}

beforeEach(() => {
  setSectorGrid(fixture)
})

afterAll(() => {
  setSectorGrid(null)
})

// ---- Testes -----------------------------------------------------------------

describe('computeDistrictExposure', () => {
  const POLL = 30  // seconds

  it('aeronave sobre setor de d0 → d0 tem sec70>0 e personSec70>0, d1 tem sec70=0', () => {
    // Aeronave em cima do setor 0 de d0
    const ac = { lat: -23.55, lon: -46.63, altitude: undefined }
    const R70 = noiseRadiusM(HELIPAD_ALT_FT, 70)
    // R70 ≈ 848 m >> distância ao setor 0 (=0), setor 1 (pequena), setor 2 (longe)
    expect(R70).toBeGreaterThan(0)

    const result = computeDistrictExposure([ac], POLL)

    const d0 = result.get(0)
    expect(d0).toBeDefined()
    expect(d0!.sec70).toBe(POLL)
    expect(d0!.personSec70).toBeGreaterThan(0)

    // d1 está a ~17 km — fora do raio R70 ≈ 848 m
    const d1 = result.get(1)
    expect(d1?.sec70 ?? 0).toBe(0)
  })

  it('aeronave muito longe de todos os setores → resultado vazio', () => {
    // Aeronave no Rio de Janeiro — fora de qualquer raio R60
    const ac = { lat: -22.90, lon: -43.17, altitude: undefined }
    const result = computeDistrictExposure([ac], POLL)
    expect(result.size).toBe(0)
  })

  it('sem aeronaves → resultado vazio', () => {
    const result = computeDistrictExposure([], POLL)
    expect(result.size).toBe(0)
  })

  it('aeronave sem altitude usa HELIPAD_ALT_FT e ainda gera exposição', () => {
    const ac = { lat: -23.55, lon: -46.63, altitude: null }
    const result = computeDistrictExposure([ac], POLL)
    const d0 = result.get(0)
    expect(d0).toBeDefined()
    expect(d0!.sec60).toBe(POLL)
  })
})
