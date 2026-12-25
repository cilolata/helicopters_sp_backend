import type { Request, Response } from "express";
import { makeGetHelicoptersUseCase } from "../use-cases.ts/factory/make-save-helicopters";
import { asyncHandler } from "./async-handler";

export const aircrafts = asyncHandler(async (_req: Request, res: Response) => {
  const result = makeGetHelicoptersUseCase().execute();
  res.json(result);
});
