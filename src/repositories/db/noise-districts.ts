import prisma from '../../config/database'
import { INoiseDistrictsRepository } from '../noise-districts.repository.interface'

export class NoiseDistrictsRepository implements INoiseDistrictsRepository {
  async increment(
    date: string,
    rows: Array<{
      code:        string
      name:        string
      sec60:       number
      sec70:       number
      sec80:       number
      personSec70: number
    }>,
  ): Promise<void> {
    if (rows.length === 0) return
    await prisma.$transaction(
      rows.map((row) =>
        prisma.noiseDailyDistrict.upsert({
          where: {
            flight_date_district_code: {
              flight_date:   date,
              district_code: row.code,
            },
          },
          create: {
            flight_date:   date,
            district_code: row.code,
            district_name: row.name,
            sec60:         row.sec60,
            sec70:         row.sec70,
            sec80:         row.sec80,
            person_sec70:  row.personSec70,
          },
          update: {
            sec60:        { increment: row.sec60 },
            sec70:        { increment: row.sec70 },
            sec80:        { increment: row.sec80 },
            person_sec70: { increment: row.personSec70 },
          },
        }),
      ),
    )
  }

  async getByDate(date: string) {
    return prisma.noiseDailyDistrict.findMany({
      where:   { flight_date: date },
      select: {
        district_code: true,
        district_name: true,
        sec60:         true,
        sec70:         true,
        sec80:         true,
        person_sec70:  true,
      },
      orderBy: [{ person_sec70: 'desc' }, { sec70: 'desc' }],
    })
  }
}
