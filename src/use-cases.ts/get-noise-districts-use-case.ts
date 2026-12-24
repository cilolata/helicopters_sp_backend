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
      }
    })

    return { date: targetDate, districts }
  }
}
