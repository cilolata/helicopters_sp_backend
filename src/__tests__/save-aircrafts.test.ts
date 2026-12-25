import type { Dump1090Response } from "../entities/models/aircraft.interface";
import { env } from "../env";
import { getCache, updateCache } from "../lib/aircraft-cache";
import type { IWriteAircraftsRepository } from "../repositories/write-aircrafts.repository.interface";
import { SaveAircraftUseCase } from "../use-cases.ts/save-aircrafts";

const testRegistry = new Set(["PPAIS", "PPDUM", "PRAEL"]);

const mockRepo: IWriteAircraftsRepository = {
  savePosition: jest.fn().mockResolvedValue(undefined),
  saveAircraft: jest.fn().mockResolvedValue(undefined),
  saveDailyFlight: jest.fn().mockResolvedValue(undefined),
};

const validHelicopter = {
  hex: "e48832",
  flight: "PP-AIS",
  lat: -23.55,
  lon: -46.63,
  messages: 5,
  gs: 60,
  alt_baro: 800,
  track: 90,
};

function makeResponse(overrides = {}): Dump1090Response {
  return { aircraft: [{ ...validHelicopter, ...overrides }] };
}

describe("SaveAircraftUseCase — filtragem de helicópteros", () => {
  let useCase: SaveAircraftUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    useCase = new SaveAircraftUseCase(mockRepo, testRegistry, undefined, updateCache);
  });

  it("aceita aeronave com matrícula ANAC de helicóptero (PP-AIS → PPAIS)", async () => {
    await useCase.execute(makeResponse());
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(mockRepo.saveAircraft).toHaveBeenCalledTimes(1);
  });

  it("normaliza matrícula com hífen (PP-AIS = PPAIS)", async () => {
    await useCase.execute(makeResponse({ flight: "PP-AIS" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("normaliza matrícula em minúsculo (ppais = PPAIS)", async () => {
    await useCase.execute(makeResponse({ flight: "ppais" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("rejeita aeronave cuja matrícula não está no registro ANAC", async () => {
    await useCase.execute(makeResponse({ flight: "GOLTESTE" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("rejeita aeronave sem callsign/matrícula", async () => {
    await useCase.execute(makeResponse({ flight: "" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("aceita aeronave sem matrícula ANAC mas com tipo ICAO de helicóptero (ex: A139)", async () => {
    await useCase.execute(makeResponse({ flight: "DESCONHECIDO", t: "A139" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("aceita aeronave sem matrícula ANAC mas com tipo ICAO em minúsculo (ex: ec35)", async () => {
    await useCase.execute(makeResponse({ flight: "DESCONHECIDO", t: "ec35" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("rejeita aeronave com tipo ICAO de avião (ex: B738)", async () => {
    await useCase.execute(makeResponse({ flight: "DESCONHECIDO", t: "B738", category: undefined }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("aceita helicóptero em solo (ground = true) e marca on_ground=1", async () => {
    await useCase.execute(makeResponse({ ground: true }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(getCache()[0].on_ground).toBe(1);
  });

  it("aceita helicóptero em solo (on_ground = true) e marca on_ground=1", async () => {
    await useCase.execute(makeResponse({ on_ground: true }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(getCache()[0].on_ground).toBe(1);
  });

  it("rejeita aeronave sem lat/lon", async () => {
    await useCase.execute(makeResponse({ lat: null, lon: null }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("rejeita aeronave sem hex", async () => {
    await useCase.execute(makeResponse({ hex: "" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("aceita helicóptero do registro ANAC com 0 mensagens ADS-B", async () => {
    await useCase.execute(makeResponse({ messages: 0 }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("rejeita aeronave apenas A7 (desconhecida) com 0 mensagens ADS-B", async () => {
    await useCase.execute(makeResponse({ flight: null, r: null, category: "A7", messages: 0 }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("salva posição para aeronave no estado SP fora do município (Campinas) e NÃO chama saveDailyFlight", async () => {
    await useCase.execute(makeResponse({ lat: -22.9, lon: -47.06 }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(mockRepo.saveDailyFlight).not.toHaveBeenCalled();
    expect(getCache()).toHaveLength(1);
    expect(getCache()[0].city).toBe("SP_STATE");
  });

  it("salva posição para aeronave no estado SP fora do município (São José dos Campos) e NÃO chama saveDailyFlight", async () => {
    await useCase.execute(makeResponse({ lat: -23.19, lon: -45.88 }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(mockRepo.saveDailyFlight).not.toHaveBeenCalled();
    expect(getCache()[0].city).toBe("SP_STATE");
  });

  it("rejeita aeronave fora do estado de SP (outro estado)", async () => {
    await useCase.execute(makeResponse({ lat: -25.43, lon: -49.27 }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
    expect(getCache()).toHaveLength(0);
  });

  it("salva no banco aeronave no município de SP e marca city=SP", async () => {
    await useCase.execute(makeResponse({ lat: -23.99, lon: -46.8 }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(getCache()[0].city).toBe("SP");
  });

  it("padeia ICAO hex para 6 caracteres", async () => {
    await useCase.execute(makeResponse({ hex: "1a2" }));
    expect(mockRepo.savePosition).toHaveBeenCalledWith(
      "0001A2",
      expect.any(Number),
      expect.any(Number),
      expect.anything(),
    );
  });

  it("processa múltiplas aeronaves e filtra corretamente", async () => {
    const response: Dump1090Response = {
      aircraft: [
        { ...validHelicopter, flight: "PPAIS", hex: "aaa111" },
        { ...validHelicopter, flight: "DESCONHECIDO", hex: "bbb222" },
        { ...validHelicopter, flight: "PP-DUM", hex: "ccc333" },
        { ...validHelicopter, flight: "PPAIS", ground: true, hex: "ddd444" },
      ],
    };
    await useCase.execute(response);
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(3);
    expect(getCache()).toHaveLength(3);
  });

  it('usa fonte alternativa "ac" (formato adsb.fi)', async () => {
    const response: Dump1090Response = { ac: [{ ...validHelicopter }] };
    await useCase.execute(response);
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("aceita dados normalizados do FR24 — reg vira flight para match ANAC", async () => {
    const response: Dump1090Response = { ac: [{ ...validHelicopter, flight: "PP-AIS" }] };
    await useCase.execute(response);
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("aceita dados FR24 com on_ground=true e marca on_ground=1", async () => {
    const response: Dump1090Response = { ac: [{ ...validHelicopter, on_ground: true }] };
    await useCase.execute(response);
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
    expect(getCache()[0].on_ground).toBe(1);
  });
});

describe("SaveAircraftUseCase — BLOCKED_CALLSIGNS", () => {
  let useCase: SaveAircraftUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    env.blockedCallsigns.add("PPAIS");
    useCase = new SaveAircraftUseCase(mockRepo, testRegistry);
  });

  afterEach(() => {
    env.blockedCallsigns.delete("PPAIS");
  });

  it("descarta aeronave cujo callsign normalizado está na lista de bloqueio", async () => {
    await useCase.execute(makeResponse({ flight: "PP-AIS" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("descarta mesmo com casing diferente (pp-ais → PPAIS)", async () => {
    await useCase.execute(makeResponse({ flight: "pp-ais" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("aceita aeronave com callsign diferente (não bloqueada)", async () => {
    await useCase.execute(makeResponse({ flight: "PP-DUM" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });
});

describe("SaveAircraftUseCase — categoria ADS-B A7", () => {
  let useCase: SaveAircraftUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    useCase = new SaveAircraftUseCase(mockRepo, testRegistry);
  });

  it("aceita aeronave A7 cuja matrícula não está no registro ANAC", async () => {
    await useCase.execute(makeResponse({ flight: "NAOCONHECIDO", category: "A7" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("aceita aeronave A7 sem callsign", async () => {
    await useCase.execute(makeResponse({ flight: "", category: "A7" }));
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("descarta aeronave A7 cujo callsign está na lista de bloqueio", async () => {
    env.blockedCallsigns.add("NAOCONHECIDO");
    await useCase.execute(makeResponse({ flight: "NAOCONHECIDO", category: "A7" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
    env.blockedCallsigns.delete("NAOCONHECIDO");
  });

  it("rejeita aeronave categoria não-A7 sem matrícula ANAC", async () => {
    await useCase.execute(makeResponse({ flight: "NAOCONHECIDO", category: "A1" }));
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });
});

describe("SaveAircraftUseCase — campo `r` (matrícula enriquecida)", () => {
  let useCase: SaveAircraftUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    useCase = new SaveAircraftUseCase(mockRepo, testRegistry, undefined, updateCache);
  });

  it("aceita aeronave com matrícula ANAC no campo r quando flight está ausente", async () => {
    await useCase.execute({ ac: [{ ...validHelicopter, flight: null, r: "PP-AIS" }] });
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("aceita aeronave com matrícula ANAC no campo r quando flight é callsign de operadora desconhecido", async () => {
    await useCase.execute({ ac: [{ ...validHelicopter, flight: "HYB002", r: "PP-DUM" }] });
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("normaliza campo r com hífen (PP-AIS = PPAIS)", async () => {
    await useCase.execute({ ac: [{ ...validHelicopter, flight: null, r: "PP-AIS" }] });
    expect(mockRepo.savePosition).toHaveBeenCalledTimes(1);
  });

  it("rejeita aeronave com r fora do registro ANAC e flight também fora", async () => {
    await useCase.execute({ ac: [{ ...validHelicopter, flight: "DESCONHECIDO", r: "PS-XYZ" }] });
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });

  it("rejeita aeronave sem flight e sem r", async () => {
    await useCase.execute({ ac: [{ ...validHelicopter, flight: null, r: null }] });
    expect(mockRepo.savePosition).not.toHaveBeenCalled();
  });
});

describe("SaveAircraftUseCase — injeção de cacheUpdate", () => {
  it("chama a função cacheUpdate injetada com o array de aeronaves ao vivo", async () => {
    const cacheUpdate = jest.fn();
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, undefined, cacheUpdate);
    await useCase.execute(makeResponse());
    expect(cacheUpdate).toHaveBeenCalledTimes(1);
    const [live] = cacheUpdate.mock.calls[0];
    expect(live).toHaveLength(1);
    expect(live[0].icao_hex).toBe("E48832");
  });

  it("chama cacheUpdate com array vazio quando nenhuma aeronave passa nos filtros", async () => {
    const cacheUpdate = jest.fn();
    const useCase = new SaveAircraftUseCase(mockRepo, testRegistry, undefined, cacheUpdate);
    await useCase.execute(makeResponse({ flight: "DESCONHECIDO" }));
    expect(cacheUpdate).toHaveBeenCalledTimes(1);
    expect(cacheUpdate.mock.calls[0][0]).toHaveLength(0);
  });
});

describe("SaveAircraftUseCase — integridade dos dados salvos", () => {
  let useCase: SaveAircraftUseCase;

  beforeEach(() => {
    jest.clearAllMocks();
    useCase = new SaveAircraftUseCase(mockRepo, testRegistry);
  });

  it("salva posição com lat/lon/altitude corretos", async () => {
    await useCase.execute(makeResponse({ alt_geom: 1200 }));
    expect(mockRepo.savePosition).toHaveBeenCalledWith(expect.any(String), -23.55, -46.63, 1200);
  });

  it("usa alt_baro quando alt_geom está ausente", async () => {
    await useCase.execute(makeResponse({ alt_geom: undefined, alt_baro: 900 }));
    expect(mockRepo.savePosition).toHaveBeenCalledWith(expect.any(String), expect.any(Number), expect.any(Number), 900);
  });

  it('salva altitude null quando aeronave reporta "ground"', async () => {
    await useCase.execute(makeResponse({ alt_baro: "ground", alt_geom: "ground" }));
    expect(mockRepo.savePosition).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Number),
      expect.any(Number),
      null,
    );
  });
});
