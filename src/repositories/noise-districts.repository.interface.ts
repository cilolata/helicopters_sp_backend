export interface INoiseDistrictsRepository {
  increment(
    date: string,
    rows: Array<{
      code:        string
      name:        string
      sec60:       number
      sec70:       number
      sec80:       number
      personSec70: number
    }>,
  ): Promise<void>

  getByDate(date: string): Promise<Array<{
    district_code: string
    district_name: string
    sec60:         number
    sec70:         number
    sec80:         number
    person_sec70:  number
  }>>
}
