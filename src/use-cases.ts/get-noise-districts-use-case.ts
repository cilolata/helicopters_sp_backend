import { INoiseDistrictsRepository } from '../repositories/noise-districts.repository.interface'
import { getDistricts } from '../lib/sector-grid'
import { brtDateString } from '../utils/brt'

export interface NoiseDistrictRow {
  code:           string
  name:           string
  lat:            number | null
  lon:            number | null
  maxResidents60: number
  maxResidents70: number
  maxResidents80: number
  leq:            number   // Leq helicópteros normalizado em 24 h, dB(A)
}

/**
 * Leq(helicopter, 24h) calculado a partir do acúmulo diário de exposição por banda.
 *
 * Usa os tempos binários de exposição (sec60/70/80) com níveis representativos
 * de ponto médio de cada banda (65 / 75 / 85 dB), normalizado sobre 86400 s.
 * A imprecisão introduzida pelo ponto médio é ≤ 5 dB por banda e aceitável para
 * uma ferramenta de conscientização comunitária.
 *
 * Leq = 10·log₁₀((Σ Δt_banda × 10^(Lp_banda/10)) / T_dia)
 */
function leqFromSecs(sec60: number, sec70: number, sec80: number): number {
  const T = 86_400
  const energy =
    Math.max(0, sec60 - sec70) * 10 ** (65 / 10) +
    Math.max(0, sec70 - sec80) * 10 ** (75 / 10) +
    sec80                      * 10 ** (85 / 10)
  if (energy <= 0) return 0
  return Math.round(10 * Math.log10(energy / T) * 10) / 10
}

export class GetNoiseDistrictsUseCase {
  constructor(private noiseRepo: INoiseDistrictsRepository) {}

  async execute(date?: string): Promise<{ date: string; districts: NoiseDistrictRow[] }> {
    const targetDate = date ?? brtDateString(new Date())
    const rows = await this.noiseRepo.getByDate(targetDate)

    const districtMap = new Map(getDistricts().map((d) => [d.code, d]))

    const districts: NoiseDistrictRow[] = rows.map((r) => {
      const info = districtMap.get(r.district_code)
      return {
        code:           r.district_code,
        name:           r.district_name,
        lat:            info?.lat ?? null,
        lon:            info?.lon ?? null,
        maxResidents60: r.max_residents60,
        maxResidents70: r.max_residents70,
        maxResidents80: r.max_residents80,
        leq:            leqFromSecs(r.sec60, r.sec70, r.sec80),
      }
    })

    return { date: targetDate, districts }
  }
}
