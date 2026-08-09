import { Request, Response } from 'express';
import { makeGetTodayAircraftsUseCase } from '../use-cases.ts/factory/make-get-today-aircrafts';
import { parseCityParam } from './validators';

export const aircraftsToday = async (req: Request, res: Response) => {
  try {
    const city = parseCityParam(req);
    const result = await makeGetTodayAircraftsUseCase().execute(city);
    res.json(result);
  } catch (err) {
    console.error('[aircrafts/today]', err);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
};
