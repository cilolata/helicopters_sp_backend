import type { Request, Response } from "express";
import { makeGetAircraftRouteUseCase } from "../use-cases.ts/factory/make-get-aircraft-route";
import { asyncHandler } from "./async-handler";
import { ICAO_RE } from "./validators";

export const aircraftRoute = asyncHandler(async (req: Request, res: Response) => {
  const icao = String(req.params.icao);
  if (!ICAO_RE.test(icao)) {
    res.status(400).json({ error: "ICAO inválido" });
    return;
  }
  const result = await makeGetAircraftRouteUseCase().execute(icao.toUpperCase());
  res.json(result);
});
