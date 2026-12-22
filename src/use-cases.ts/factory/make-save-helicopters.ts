import { getCache } from "../../lib/aircraft-cache";
import { GetHelicoptersUseCase } from "../get-helicopters-use-case";

export function makeGetHelicoptersUseCase(): GetHelicoptersUseCase {
  return new GetHelicoptersUseCase(getCache);
}
