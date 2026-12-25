import type { Request, Response } from "express";
import { makeGetTodayAircraftsUseCase } from "../use-cases.ts/factory/make-get-today-aircrafts";
import { asyncHandler } from "./async-handler";
import { parseCityParam } from "./validators";

export const aircraftsToday = asyncHandler(async (req: Request, res: Response) => {
  const city = parseCityParam(req);
  const result = await makeGetTodayAircraftsUseCase().execute(city);
  res.json(result);
});
