import { Request, Response } from 'express';

// ─── mocks de factory ────────────────────────────────────────────────────────

const mockHistoryExecute  = jest.fn().mockResolvedValue([]);
const mockTodayExecute    = jest.fn().mockResolvedValue([]);
const mockExportExecute   = jest.fn().mockResolvedValue([]);
const mockRouteExecute    = jest.fn().mockResolvedValue([]);

jest.mock('../use-cases.ts/factory/make-get-aircraft-history', () => ({
  makeGetAircraftHistoryUseCase: jest.fn(() => ({ execute: mockHistoryExecute })),
}));
jest.mock('../use-cases.ts/factory/make-get-today-aircrafts', () => ({
  makeGetTodayAircraftsUseCase: jest.fn(() => ({ execute: mockTodayExecute })),
}));
jest.mock('../use-cases.ts/factory/make-get-aircraft-export', () => ({
  makeGetAircraftExportUseCase: jest.fn(() => ({ execute: mockExportExecute })),
}));
jest.mock('../use-cases.ts/factory/make-get-aircraft-route', () => ({
  makeGetAircraftRouteUseCase: jest.fn(() => ({ execute: mockRouteExecute })),
}));
jest.mock('../use-cases.ts/factory/make-save-helicopters', () => ({
  makeGetHelicoptersUseCase: jest.fn(() => ({ execute: jest.fn().mockReturnValue([]) })),
}));

import { aircraftsHistory }  from '../controllers/get-aircraft-history';
import { aircraftsToday }    from '../controllers/get-today-aircrafts';
import { aircraftsExport }   from '../controllers/get-aircraft-export';
import { aircraftRoute }     from '../controllers/get-aircraft-route';
import { aircrafts }         from '../controllers/get-helicopters';

// ─── helpers ─────────────────────────────────────────────────────────────────

function mockReq(query: Record<string, string> = {}, params: Record<string, string> = {}): Request {
  return { query, params } as unknown as Request;
}

function mockRes(): { status: jest.Mock; json: jest.Mock } {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => jest.clearAllMocks());

// ─── GET /aircrafts/history ───────────────────────────────────────────────────

describe('aircraftsHistory', () => {
  it('retorna 400 quando date está ausente', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq(), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
  });

  it('retorna 400 para formato de data inválido', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '15/07/2025' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 400 para data com texto arbitrário', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: 'invalid' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 200 com data válida', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '2025-07-15' }), res as unknown as Response);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('passa date e city corretos ao use case', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '2025-07-15', city: 'SP' }), res as unknown as Response);
    expect(mockHistoryExecute).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('usa SP como cidade padrão quando city ausente', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '2025-07-15' }), res as unknown as Response);
    expect(mockHistoryExecute).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('usa SP quando city desconhecida é informada', async () => {
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '2025-07-15', city: 'XX' }), res as unknown as Response);
    expect(mockHistoryExecute).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('retorna 500 quando use case lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockHistoryExecute.mockRejectedValueOnce(new Error('DB offline'));
    const res = mockRes();
    await aircraftsHistory(mockReq({ date: '2025-07-15' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
  });
});

// ─── GET /aircrafts/:icao/route ───────────────────────────────────────────────

describe('aircraftRoute', () => {
  it('retorna 400 para ICAO com 5 caracteres', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'e4883' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'ICAO inválido' });
  });

  it('retorna 400 para ICAO com 7 caracteres', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'e488321' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 400 para ICAO com caracteres não-hex', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'gg8832' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 400 para ICAO vazio', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: '' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 200 para ICAO válido minúsculo', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'e48832' }), res as unknown as Response);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('normaliza ICAO para maiúsculo antes de passar ao use case', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'e48832' }), res as unknown as Response);
    expect(mockRouteExecute).toHaveBeenCalledWith('E48832');
  });

  it('aceita ICAO já maiúsculo', async () => {
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'E48832' }), res as unknown as Response);
    expect(mockRouteExecute).toHaveBeenCalledWith('E48832');
  });

  it('retorna 500 quando use case lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRouteExecute.mockRejectedValueOnce(new Error('DB offline'));
    const res = mockRes();
    await aircraftRoute(mockReq({}, { icao: 'e48832' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ─── GET /aircrafts/today ─────────────────────────────────────────────────────

describe('aircraftsToday', () => {
  it('retorna 200 e chama use case com SP por padrão', async () => {
    const res = mockRes();
    await aircraftsToday(mockReq(), res as unknown as Response);
    expect(mockTodayExecute).toHaveBeenCalledWith('SP');
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('ignora city desconhecida e usa SP', async () => {
    const res = mockRes();
    await aircraftsToday(mockReq({ city: 'BH' }), res as unknown as Response);
    expect(mockTodayExecute).toHaveBeenCalledWith('SP');
  });

  it('retorna 500 quando use case lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockTodayExecute.mockRejectedValueOnce(new Error('timeout'));
    const res = mockRes();
    await aircraftsToday(mockReq(), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ─── GET /aircrafts/export ────────────────────────────────────────────────────

describe('aircraftsExport', () => {
  it('retorna 400 quando date está ausente', async () => {
    const res = mockRes();
    await aircraftsExport(mockReq(), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 400 para formato de data inválido', async () => {
    const res = mockRes();
    await aircraftsExport(mockReq({ date: '2025/07/15' }), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('retorna 200 e passa date + city ao use case', async () => {
    const res = mockRes();
    await aircraftsExport(mockReq({ date: '2025-07-15' }), res as unknown as Response);
    expect(mockExportExecute).toHaveBeenCalledWith('2025-07-15', 'SP');
    expect(res.json).toHaveBeenCalledWith([]);
  });
});

// ─── GET /aircrafts ───────────────────────────────────────────────────────────

describe('aircrafts (live cache)', () => {
  it('retorna 200 com array de aeronaves', async () => {
    const res = mockRes();
    await aircrafts(mockReq(), res as unknown as Response);
    expect(res.json).toHaveBeenCalledWith([]);
  });

  it('retorna 500 quando use case lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { makeGetHelicoptersUseCase } = require('../use-cases.ts/factory/make-save-helicopters');
    makeGetHelicoptersUseCase.mockReturnValueOnce({ execute: jest.fn().mockImplementation(() => { throw new Error('cache error'); }) });
    const res = mockRes();
    await aircrafts(mockReq(), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(500);
  });
});
