jest.mock("../config/database", () => ({
  __esModule: true,
  default: {
    noiseDailyDistrict: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

import prisma from "../config/database";
import { NoiseDistrictsRepository } from "../repositories/db/noise-districts";

const noiseDailyDistrictDeleteMany = prisma.noiseDailyDistrict.deleteMany as jest.Mock;

describe("NoiseDistrictsRepository — deleteOldNoise", () => {
  beforeEach(() => jest.clearAllMocks());

  it("chama noiseDailyDistrict.deleteMany com flight_date lt beforeDate", async () => {
    const repo = new NoiseDistrictsRepository();
    await repo.deleteOldNoise("2025-07-01");
    expect(noiseDailyDistrictDeleteMany).toHaveBeenCalledTimes(1);
    expect(noiseDailyDistrictDeleteMany).toHaveBeenCalledWith({
      where: { flight_date: { lt: "2025-07-01" } },
    });
  });

  it("retorna o count do deleteMany", async () => {
    noiseDailyDistrictDeleteMany.mockResolvedValueOnce({ count: 17 });
    const repo = new NoiseDistrictsRepository();
    const count = await repo.deleteOldNoise("2025-07-01");
    expect(count).toBe(17);
  });

  it("retorna 0 quando não há registros a deletar", async () => {
    const repo = new NoiseDistrictsRepository();
    const count = await repo.deleteOldNoise("2025-07-01");
    expect(count).toBe(0);
  });
});
