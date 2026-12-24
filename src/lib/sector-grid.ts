/**
 * Grid espacial de setores censitários com mapeamento para distritos.
 * Usado para o agregado diário de exposição a ruído por distrito.
 *
 * O arquivo de dados (data/sp-sectors.json) é gerado pelo script
 * frontend/scripts/build-blocks.py e deve ser recriado após atualizar
 * os dados do IBGE.
 */

import * as fs from 'fs'
import * as path from 'path'
import { noiseRadiusM, overlapFraction, effectiveAltFt, SECTOR_R } from './noise-model'

// ---- Tipos públicos -------------------------------------------------------

export interface SectorGrid {
  lat0:      number
  lon0:      number
  scale:     number
  lat:       number[]    // encoded integer offsets
  lon:       number[]
  pop:       number[]
  dist:      number[]    // index into districts[]
  districts: Array<{ code: string; name: string; lat: number; lon: number }>
}

export interface DistrictExposure {
  sec60:            number
  sec70:            number
  sec80:            number
  personSec70:      number
  peakResidents60:  number
  peakResidents70:  number
  peakResidents80:  number
}

// ---- Estado interno -------------------------------------------------------

const CELL_DEG  = 0.009
const M_PER_DEG = 111_320

function cellKey(lat: number, lon: number): number {
  return Math.trunc(lat / CELL_DEG) * 100_000 + Math.trunc(lon / CELL_DEG)
}

interface InternalGrid {
  lat:   Float64Array
  lon:   Float64Array
  pop:   Int32Array
  dist:  Int32Array
  grid:  Map<number, number[]>
  districts: Array<{ code: string; name: string; lat: number; lon: number }>
}

let _grid: InternalGrid | null = null

/** Carrega sp-sectors.json em startup. Loga warn se ausente. */
export async function loadSectorGrid(): Promise<void> {
  const filePath = path.resolve(__dirname, '../../data/sp-sectors.json')
  if (!fs.existsSync(filePath)) {
    console.warn('[sector-grid] data/sp-sectors.json não encontrado — exposição por distrito desabilitada')
    return
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as SectorGrid
    _grid = buildInternalGrid(raw)
    console.log(`[sector-grid] ${_grid.lat.length} setores, ${_grid.districts.length} distritos carregados`)
  } catch (err) {
    console.warn('[sector-grid] Erro ao carregar sp-sectors.json:', err)
  }
}

/** Injeta fixture em memória (para testes). */
export function setSectorGrid(raw: SectorGrid | null): void {
  _grid = raw ? buildInternalGrid(raw) : null
}

function buildInternalGrid(raw: SectorGrid): InternalGrid {
  const n   = raw.pop.length
  const lat = new Float64Array(n)
  const lon = new Float64Array(n)
  const pop = new Int32Array(n)
  const dist = new Int32Array(n)

  for (let i = 0; i < n; i++) {
    lat[i]  = raw.lat0 + raw.lat[i] / raw.scale
    lon[i]  = raw.lon0 + raw.lon[i] / raw.scale
    pop[i]  = raw.pop[i]
    dist[i] = raw.dist[i]
  }

  const grid = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const key  = cellKey(lat[i], lon[i])
    const cell = grid.get(key)
    if (cell) cell.push(i)
    else      grid.set(key, [i])
  }

  return { lat, lon, pop, dist, grid, districts: raw.districts }
}

// ---- Cálculo de exposição -------------------------------------------------

/**
 * Calcula exposição a ruído por distrito para uma lista de aeronaves.
 *
 * Retorna Map keyed por índice de distrito.
 * Para cada banda (60/70/80): o distrito recebe +pollSeconds em secX UMA VEZ
 * por poll se QUALQUER setor habitado dele tem centróide com groundM < RX de
 * QUALQUER aeronave.
 *
 * personSec70: para cada setor, fração máxima entre aeronaves via
 * overlapFraction(groundM, SECTOR_R, R70) × pop[i]; soma por distrito × pollSeconds.
 */
export function computeDistrictExposure(
  aircrafts: Array<{ lat: number; lon: number; altitude?: number | null }>,
  pollSeconds: number,
): Map<number, DistrictExposure> {
  const result = new Map<number, DistrictExposure>()
  if (!_grid || aircrafts.length === 0) return result

  const g = _grid
  const n = g.lat.length

  // Per-sector max fraction per band
  const maxF60Sector = new Float64Array(n)
  const maxF70Sector = new Float64Array(n)
  const maxF80Sector = new Float64Array(n)
  // Per-district flags for binary exposure bands (sec60/70/80)
  const distHit60 = new Set<number>()
  const distHit70 = new Set<number>()
  const distHit80 = new Set<number>()

  const SP_LAT_COS = Math.cos(-23.55 * Math.PI / 180)

  for (const ac of aircrafts) {
    const altFt = effectiveAltFt(ac.altitude)
    const R60   = noiseRadiusM(altFt, 60)
    if (R60 <= 0) continue
    const R70 = noiseRadiusM(altFt, 70)
    const R80 = noiseRadiusM(altFt, 80)

    const searchR = R60 + SECTOR_R
    const span    = Math.ceil(searchR / (CELL_DEG * M_PER_DEG)) + 1
    const ci      = Math.trunc(ac.lat / CELL_DEG)
    const cj      = Math.trunc(ac.lon / CELL_DEG)

    for (let gi = ci - span; gi <= ci + span; gi++) {
      for (let gj = cj - span; gj <= cj + span; gj++) {
        const list = g.grid.get(gi * 100_000 + gj)
        if (!list) continue

        for (const b of list) {
          const dy      = (g.lat[b] - ac.lat) * M_PER_DEG
          const dx      = (g.lon[b] - ac.lon) * M_PER_DEG * SP_LAT_COS
          const groundM = Math.sqrt(dx * dx + dy * dy)

          if (groundM > searchR) continue

          const di = g.dist[b]

          if (groundM < R60) distHit60.add(di)
          if (R70 > 0 && groundM < R70) distHit70.add(di)
          if (R80 > 0 && groundM < R80) distHit80.add(di)

          const f60 = overlapFraction(groundM, SECTOR_R, R60)
          if (f60 > maxF60Sector[b]) maxF60Sector[b] = f60

          if (R70 > 0) {
            const f70 = overlapFraction(groundM, SECTOR_R, R70)
            if (f70 > maxF70Sector[b]) maxF70Sector[b] = f70
          }

          if (R80 > 0) {
            const f80 = overlapFraction(groundM, SECTOR_R, R80)
            if (f80 > maxF80Sector[b]) maxF80Sector[b] = f80
          }
        }
      }
    }
  }

  // Aggregate per-district metrics; reset sector arrays for next call
  const personSec70Map    = new Map<number, number>()
  const peakRes60Map      = new Map<number, number>()
  const peakRes70Map      = new Map<number, number>()
  const peakRes80Map      = new Map<number, number>()
  for (let b = 0; b < n; b++) {
    const di = g.dist[b]
    if (maxF60Sector[b] > 0) {
      peakRes60Map.set(di, (peakRes60Map.get(di) ?? 0) + maxF60Sector[b] * g.pop[b])
      maxF60Sector[b] = 0
    }
    if (maxF70Sector[b] > 0) {
      personSec70Map.set(di, (personSec70Map.get(di) ?? 0) + maxF70Sector[b] * g.pop[b] * pollSeconds)
      peakRes70Map.set(di, (peakRes70Map.get(di) ?? 0) + maxF70Sector[b] * g.pop[b])
      maxF70Sector[b] = 0
    }
    if (maxF80Sector[b] > 0) {
      peakRes80Map.set(di, (peakRes80Map.get(di) ?? 0) + maxF80Sector[b] * g.pop[b])
      maxF80Sector[b] = 0
    }
  }

  // Build result for every district that had any exposure
  const allTouched = new Set([...distHit60, ...distHit70, ...distHit80, ...personSec70Map.keys()])
  for (const di of allTouched) {
    result.set(di, {
      sec60:           distHit60.has(di) ? pollSeconds : 0,
      sec70:           distHit70.has(di) ? pollSeconds : 0,
      sec80:           distHit80.has(di) ? pollSeconds : 0,
      personSec70:     personSec70Map.get(di) ?? 0,
      peakResidents60: Math.round(peakRes60Map.get(di) ?? 0),
      peakResidents70: Math.round(peakRes70Map.get(di) ?? 0),
      peakResidents80: Math.round(peakRes80Map.get(di) ?? 0),
    })
  }

  return result
}

/** Retorna a lista de distritos (para enriquecer a resposta do endpoint). */
export function getDistricts(): Array<{ code: string; name: string; lat: number; lon: number }> {
  return _grid?.districts ?? []
}
