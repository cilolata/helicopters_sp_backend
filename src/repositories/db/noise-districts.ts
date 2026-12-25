import prisma from "../../config/database";
import type { INoiseDistrictsRepository } from "../noise-districts.repository.interface";

export class NoiseDistrictsRepository implements INoiseDistrictsRepository {
  async increment(
    date: string,
    rows: Array<{
      code: string;
      name: string;
      sec60: number;
      sec70: number;
      sec80: number;
      personSec70: number;
      peakResidents60: number;
      peakResidents70: number;
      peakResidents80: number;
    }>,
  ): Promise<void> {
    if (rows.length === 0) return;
    await prisma.$transaction(
      rows.map(
        (row) =>
          prisma.$executeRaw`
          INSERT INTO noise_daily_districts
            (flight_date, district_code, district_name,
             sec60, sec70, sec80, person_sec70,
             max_residents60, max_residents70, max_residents80,
             updated_at)
          VALUES (
            ${date}, ${row.code}, ${row.name},
            ${row.sec60}, ${row.sec70}, ${row.sec80}, ${row.personSec70},
            ${row.peakResidents60}, ${row.peakResidents70}, ${row.peakResidents80},
            NOW()
          )
          ON CONFLICT (flight_date, district_code) DO UPDATE SET
            sec60            = noise_daily_districts.sec60 + EXCLUDED.sec60,
            sec70            = noise_daily_districts.sec70 + EXCLUDED.sec70,
            sec80            = noise_daily_districts.sec80 + EXCLUDED.sec80,
            person_sec70     = noise_daily_districts.person_sec70 + EXCLUDED.person_sec70,
            max_residents60  = GREATEST(noise_daily_districts.max_residents60, EXCLUDED.max_residents60),
            max_residents70  = GREATEST(noise_daily_districts.max_residents70, EXCLUDED.max_residents70),
            max_residents80  = GREATEST(noise_daily_districts.max_residents80, EXCLUDED.max_residents80),
            updated_at       = NOW()
        `,
      ),
    );
  }

  async getByDate(date: string) {
    return prisma.noiseDailyDistrict.findMany({
      where: { flight_date: date },
      select: {
        district_code: true,
        district_name: true,
        sec60: true,
        sec70: true,
        sec80: true,
        person_sec70: true,
        max_residents60: true,
        max_residents70: true,
        max_residents80: true,
      },
      orderBy: [{ max_residents70: "desc" }, { sec70: "desc" }],
    });
  }

  async deleteOldNoise(beforeDate: string): Promise<number> {
    const result = await prisma.noiseDailyDistrict.deleteMany({
      where: { flight_date: { lt: beforeDate } },
    });
    return result.count;
  }
}
