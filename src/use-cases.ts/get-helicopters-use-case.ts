import { getCache } from "../lib/aircraft-cache";

export class GetHelicoptersUseCase {
  execute() {
    return getCache().filter(ac => ac.city === 'SP');
  }
}
