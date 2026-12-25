import type { Request, Response } from "express";
import { makeGetNoiseDistrictsUseCase } from "../use-cases.ts/factory/make-get-noise-districts";
import { brtDateString } from "../utils/brt";
import { asyncHandler } from "./async-handler";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const noiseDistricts = asyncHandler(async (req: Request, res: Response) => {
  const rawDate = req.query.date;

  let date: string;
  if (rawDate == null || rawDate === "") {
    date = brtDateString(new Date());
  } else {
    if (Array.isArray(rawDate) || !DATE_RE.test(String(rawDate))) {
      res.status(400).json({ error: "invalid date" });
      return;
    }
    date = String(rawDate);
  }

  const result = await makeGetNoiseDistrictsUseCase().execute(date);
  res.json(result);
});
