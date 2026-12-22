import { Request, Response } from 'express';
import { makeGetTodayAircraftsUseCase } from '../use-cases.ts/factory/make-get-today-aircrafts';
import { parseCityParam } from './validators';
import { asyncHandler } from './async-handler';

export const aircraftsToday = asyncHandler(async (req: Request, res: Response) => {
  const city = parseCityParam(req);
  const result = await makeGetTodayAircraftsUseCase().execute(city);
  res.json(result);
});
