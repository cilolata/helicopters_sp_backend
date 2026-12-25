import type { Request, Response } from "express";
import { makeGetAircraftHistoryUseCase } from "../use-cases.ts/factory/make-get-aircraft-history";
import { asyncHandler } from "./async-handler";
import { parseCityParam, parseDateParam } from "./validators";

export const aircraftsHistory = asyncHandler(async (req: Request, res: Response) => {
  const date = parseDateParam(req);
  if (!date) {
    res.status(400).json({ error: "Parâmetro date inválido. Use YYYY-MM-DD." });
    return;
  }
  const city = parseCityParam(req);
  const result = await makeGetAircraftHistoryUseCase().execute(date, city);
  res.json(result);
});
