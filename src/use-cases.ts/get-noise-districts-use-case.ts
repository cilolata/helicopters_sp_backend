import { INoiseDistrictsRepository } from '../repositories/noise-districts.repository.interface'
import { getDistricts } from '../lib/sector-grid'
import { brtDateString } from '../utils/brt'

export interface NoiseDistrictRow {
  code:       string
  name:       string
  lat:        number | null
  lon:        number | null
  min60:      number
  min70:      number
  min80:      number
  personMin70: number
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
        code:        r.district_code,
        name:        r.district_name,
        lat:         info?.lat ?? null,
        lon:         info?.lon ?? null,
        min60:       Math.round(r.sec60 / 60 * 10) / 10,
        min70:       Math.round(r.sec70 / 60 * 10) / 10,
        min80:       Math.round(r.sec80 / 60 * 10) / 10,
        personMin70: Math.round(r.person_sec70 / 60),
      }
    })

    return { date: targetDate, districts }
  }
}
