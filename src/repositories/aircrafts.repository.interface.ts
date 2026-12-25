import type { ICleanupAircraftsRepository } from "./cleanup.repository.interface";
import type { IReadAircraftsRepository } from "./read-aircrafts.repository.interface";
import type { IWriteAircraftsRepository } from "./write-aircrafts.repository.interface";

export type { ICleanupAircraftsRepository } from "./cleanup.repository.interface";
export type { IReadAircraftsRepository } from "./read-aircrafts.repository.interface";
export type { IWriteAircraftsRepository } from "./write-aircrafts.repository.interface";

export type IAircraftsRepository = IReadAircraftsRepository &
  IWriteAircraftsRepository &
  ICleanupAircraftsRepository;
