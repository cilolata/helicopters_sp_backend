import { NextFunction, type Request, type Response } from "express";

// ─── mocks de factory ────────────────────────────────────────────────────────

const mockHistoryExecute = jest.fn().mockResolvedValue([]);
const mockTodayExecute = jest.fn().mockResolvedValue([]);
const mockRouteExecute = jest.fn().mockResolvedValue([]);
const mockNoiseExecute = jest.fn().mockResolvedValue({ date: "2026-12-24", districts: [] });

jest.mock("../use-cases.ts/factory/make-get-aircraft-history", () => ({
  makeGetAircraftHistoryUseCase: jest.fn(() => ({ execute: mockHistoryExecute })),
}));
jest.mock("../use-cases.ts/factory/make-get-today-aircrafts", () => ({
  makeGetTodayAircraftsUseCase: jest.fn(() => ({ execute: mockTodayExecute })),
}));
jest.mock("../use-cases.ts/factory/make-get-aircraft-route", () => ({
  makeGetAircraftRouteUseCase: jest.fn(() => ({ execute: mockRouteExecute })),
}));
jest.mock("../use-cases.ts/factory/make-save-helicopters", () => ({
  makeGetHelicoptersUseCase: jest.fn(() => ({ execute: jest.fn().mockReturnValue([]) })),
}));
jest.mock("../use-cases.ts/factory/make-get-noise-districts", () => ({
  makeGetNoiseDistrictsUseCase: jest.fn(() => ({ execute: mockNoiseExecute })),
}));

import { aircraftsHistory } from "../controllers/get-aircraft-history";
import { aircraftRoute } from "../controllers/get-aircraft-route";
import { aircrafts } from "../controllers/get-helicopters";
import { noiseDistricts } from "../controllers/get-noise-districts";
import { aircraftsToday } from "../controllers/get-today-aircrafts";

// ─── helpers ─────────────────────────────────────────────────────────────────

function mockReq(query: Record<string, string> = {}, params: Record<string, string> = {}): Request {
  return { query, params } as unknown as Request;
}

function mockRes(): { status: jest.Mock; json: jest.Mock } {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

let mockNext: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockNext = jest.fn();
});

// ─── GET /aircrafts/history ───────────────────────────────────────────────────

describe("aircraftsHistory", () => {
  it("retorna 400 quando date está ausente", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq(), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
  });

  it("retorna 400 para formato de data inválido", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "15/07/2025" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("retorna 400 para data com texto arbitrário", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "invalid" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("retorna 200 com data válida", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "2025-07-15" }), res as unknown as Response, mockNext);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it("passa date e city corretos ao use case", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "2025-07-15", city: "SP" }), res as unknown as Response, mockNext);
    expect(mockHistoryExecute).toHaveBeenCalledWith("2025-07-15", "SP");
  });

  it("usa SP como cidade padrão quando city ausente", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "2025-07-15" }), res as unknown as Response, mockNext);
    expect(mockHistoryExecute).toHaveBeenCalledWith("2025-07-15", "SP");
  });

  it("usa SP quando city desconhecida é informada", async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "2025-07-15", city: "XX" }), res as unknown as Response, mockNext);
    expect(mockHistoryExecute).toHaveBeenCalledWith("2025-07-15", "SP");
  });

  it("delega erro ao Express quando use case lança exceção", async () => {
    mockHistoryExecute.mockRejectedValueOnce(new Error("DB offline"));
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: "2025-07-15" }), res as unknown as Response, mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    expect(res.status).not.toHaveBeenCalled();
  });
});

// ─── GET /aircrafts/:icao/route ───────────────────────────────────────────────

describe("aircraftRoute", () => {
  it("retorna 400 para ICAO com 5 caracteres", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "e4883" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "ICAO inválido" });
  });

  it("retorna 400 para ICAO com 7 caracteres", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "e488321" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("retorna 400 para ICAO com caracteres não-hex", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "gg8832" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("retorna 400 para ICAO vazio", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("retorna 200 para ICAO válido minúsculo", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "e48832" }), res as unknown as Response, mockNext);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it("normaliza ICAO para maiúsculo antes de passar ao use case", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "e48832" }), res as unknown as Response, mockNext);
    expect(mockRouteExecute).toHaveBeenCalledWith("E48832");
  });

  it("aceita ICAO já maiúsculo", async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "E48832" }), res as unknown as Response, mockNext);
    expect(mockRouteExecute).toHaveBeenCalledWith("E48832");
  });

  it("delega erro ao Express quando use case lança exceção", async () => {
    mockRouteExecute.mockRejectedValueOnce(new Error("DB offline"));
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: "e48832" }), res as unknown as Response, mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    expect(res.status).not.toHaveBeenCalled();
  });
});

// ─── GET /aircrafts/today ─────────────────────────────────────────────────────

describe("aircraftsToday", () => {
  it("retorna 200 e chama use case com SP por padrão", async () => {
    const res = mockRes();
    await aircraftsToday(mockReq(), res as unknown as Response, mockNext);
    expect(mockTodayExecute).toHaveBeenCalledWith("SP");
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it("ignora city desconhecida e usa SP", async () => {
    const res = mockRes();
    await aircraftsToday(mockReq({ city: "BH" }), res as unknown as Response, mockNext);
    expect(mockTodayExecute).toHaveBeenCalledWith("SP");
  });

  it("delega erro ao Express quando use case lança exceção", async () => {
    mockTodayExecute.mockRejectedValueOnce(new Error("timeout"));
    const res = mockRes();
    await aircraftsToday(mockReq(), res as unknown as Response, mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    expect(res.status).not.toHaveBeenCalled();
  });
});

// ─── GET /aircrafts/noise/districts ──────────────────────────────────────────

describe("noiseDistricts", () => {
  it("retorna 200 com shape correto quando date válida é informada", async () => {
    mockNoiseExecute.mockResolvedValueOnce({
      date: "2026-12-24",
      districts: [
        {
          code: "355030885",
          name: "MOEMA",
          lat: -23.605,
          lon: -46.665,
          min60: 2.1,
          min70: 0.5,
          min80: 0.0,
          personMin70: 1240,
        },
      ],
    });
    const res = mockRes();
    await noiseDistricts(mockReq({ date: "2026-12-24" }), res as unknown as Response, mockNext);
    expect(res.status).not.toHaveBeenCalled();
    const payload = res.json.mock.calls[0][0];
    expect(payload.date).toBe("2026-12-24");
    expect(payload.districts).toHaveLength(1);
    expect(payload.districts[0]).toMatchObject({ code: "355030885", name: "MOEMA" });
  });

  it("retorna 200 com data BRT atual quando date não informada", async () => {
    const res = mockRes();
    await noiseDistricts(mockReq(), res as unknown as Response, mockNext);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ date: expect.any(String), districts: [] }));
  });

  it("retorna 400 para formato de data inválido", async () => {
    const res = mockRes();
    await noiseDistricts(mockReq({ date: "24/12/2026" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "invalid date" });
  });

  it("retorna 400 para data com texto arbitrário", async () => {
    const res = mockRes();
    await noiseDistricts(mockReq({ date: "invalid" }), res as unknown as Response, mockNext);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "invalid date" });
  });

  it("delega erro ao Express quando use case lança exceção", async () => {
    mockNoiseExecute.mockRejectedValueOnce(new Error("DB offline"));
    const res = mockRes();
    await noiseDistricts(mockReq({ date: "2026-12-24" }), res as unknown as Response, mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    expect(res.status).not.toHaveBeenCalled();
  });
});

// ─── GET /aircrafts ───────────────────────────────────────────────────────────

describe("aircrafts (live cache)", () => {
  it("retorna 200 com array de aeronaves", async () => {
    const res = mockRes();
    await aircrafts(mockReq(), res as unknown as Response, mockNext);
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it("delega erro ao Express quando use case lança exceção", async () => {
    const { makeGetHelicoptersUseCase } = require("../use-cases.ts/factory/make-save-helicopters");
    makeGetHelicoptersUseCase.mockReturnValueOnce({
      execute: jest.fn().mockImplementation(() => {
        throw new Error("cache error");
      }),
    });
    const res = mockRes();
    await aircrafts(mockReq(), res as unknown as Response, mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.any(Error));
    expect(res.status).not.toHaveBeenCalled();
  });
});
