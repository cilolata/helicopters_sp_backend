import { GetAircraftHistoryUseCase } from '../use-cases.ts/get-aircraft-history-use-case';
import { GetTodayAircraftsUseCase } from '../use-cases.ts/get-today-aircrafts-use-case';
import { GetAircraftExportUseCase } from '../use-cases.ts/get-aircraft-export-use-case';
import { GetAircraftRouteUseCase }  from '../use-cases.ts/get-aircraft-route-use-case';
import { GetHelicoptersUseCase }    from '../use-cases.ts/get-helicopters-use-case';
import { IAircraftsRepository }     from '../repositories/aircrafts.repository.interface';

jest.mock('../lib/aircraft-cache', () => ({
  getCache: jest.fn().mockReturnValue([]),
}));

import { getCache } from '../lib/aircraft-cache';

function makeRepo(): jest.Mocked<IAircraftsRepository> {
  return {
    savePosition:       jest.fn(),
    saveAircraft:       jest.fn(),
    saveDailyFlight:    jest.fn(),
    findToday:          jest.fn().mockResolvedValue([]),
    findByDate:         jest.fn().mockResolvedValue([]),
    findForExport:      jest.fn().mockResolvedValue([]),
    findRoute:          jest.fn().mockResolvedValue([]),
    deleteOldPositions: jest.fn().mockResolvedValue(0),
  };
}

// ─── GetAircraftHistoryUseCase ───────────────────────────────────────────────

describe('GetAircraftHistoryUseCase', () => {
  it('delega ao repositório com date e city', async () => {
    const repo = makeRepo();
    const uc = new GetAircraftHistoryUseCase(repo);
    await uc.execute('2025-07-15', 'SP');
    expect(repo.findByDate).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('usa SP como cidade padrão quando city não é passado', async () => {
    const repo = makeRepo();
    const uc = new GetAircraftHistoryUseCase(repo);
    await uc.execute('2025-07-15');
    expect(repo.findByDate).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('repassa o retorno do repositório', async () => {
    const data = [{ icao_hex: 'E48832' }];
    const repo = makeRepo();
    repo.findByDate.mockResolvedValue(data as any);
    const uc = new GetAircraftHistoryUseCase(repo);
    expect(await uc.execute('2025-07-15')).toBe(data);
  });
});

// ─── GetTodayAircraftsUseCase ────────────────────────────────────────────────

describe('GetTodayAircraftsUseCase', () => {
  it('delega ao repositório com city', async () => {
    const repo = makeRepo();
    const uc = new GetTodayAircraftsUseCase(repo);
    await uc.execute('SP');
    expect(repo.findToday).toHaveBeenCalledWith('SP');
  });

  it('usa SP como cidade padrão', async () => {
    const repo = makeRepo();
    const uc = new GetTodayAircraftsUseCase(repo);
    await uc.execute();
    expect(repo.findToday).toHaveBeenCalledWith('SP');
  });

  it('repassa o retorno do repositório', async () => {
    const data = [{ icao_hex: 'ABC123' }];
    const repo = makeRepo();
    repo.findToday.mockResolvedValue(data as any);
    const uc = new GetTodayAircraftsUseCase(repo);
    expect(await uc.execute()).toBe(data);
  });
});

// ─── GetAircraftExportUseCase ────────────────────────────────────────────────

describe('GetAircraftExportUseCase', () => {
  it('delega ao repositório com date e city', async () => {
    const repo = makeRepo();
    const uc = new GetAircraftExportUseCase(repo);
    await uc.execute('2025-07-15', 'SP');
    expect(repo.findForExport).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('usa SP como cidade padrão', async () => {
    const repo = makeRepo();
    const uc = new GetAircraftExportUseCase(repo);
    await uc.execute('2025-07-15');
    expect(repo.findForExport).toHaveBeenCalledWith('2025-07-15', 'SP');
  });

  it('repassa o retorno do repositório', async () => {
    const data = [{ icao_hex: 'E48832' }];
    const repo = makeRepo();
    repo.findForExport.mockResolvedValue(data as any);
    const uc = new GetAircraftExportUseCase(repo);
    expect(await uc.execute('2025-07-15')).toBe(data);
  });
});

// ─── GetAircraftRouteUseCase ─────────────────────────────────────────────────

describe('GetAircraftRouteUseCase', () => {
  it('delega ao repositório com icao_hex', async () => {
    const repo = makeRepo();
    const uc = new GetAircraftRouteUseCase(repo);
    await uc.execute('E48832');
    expect(repo.findRoute).toHaveBeenCalledWith('E48832');
  });

  it('repassa o retorno do repositório', async () => {
    const data = [{ lat: -23.55, lon: -46.63 }];
    const repo = makeRepo();
    repo.findRoute.mockResolvedValue(data as any);
    const uc = new GetAircraftRouteUseCase(repo);
    expect(await uc.execute('E48832')).toBe(data);
  });
});

// ─── GetHelicoptersUseCase ───────────────────────────────────────────────────

describe('GetHelicoptersUseCase', () => {
  it('retorna o conteúdo do cache em memória', () => {
    const uc = new GetHelicoptersUseCase();
    uc.execute();
    expect(getCache).toHaveBeenCalled();
  });

  it('repassa o array retornado por getCache', () => {
    const mockData = [{ icao_hex: 'E48832', callsign: 'PPAIS' }];
    (getCache as jest.Mock).mockReturnValue(mockData);
    const uc = new GetHelicoptersUseCase();
    expect(uc.execute()).toBe(mockData);
  });
});
