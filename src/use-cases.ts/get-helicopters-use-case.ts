import type { LiveAircraft } from "../lib/aircraft-cache";

export class GetHelicoptersUseCase {
  constructor(private readonly getCacheFn: () => LiveAircraft[]) {}

  execute() {
    return this.getCacheFn();
  }
}
