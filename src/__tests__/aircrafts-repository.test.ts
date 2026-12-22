jest.mock('../config/database', () => ({
  __esModule: true,
  default: {
    $queryRaw:  jest.fn().mockResolvedValue([]),
    aircraft: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert:   jest.fn().mockResolvedValue({}),
    },
    position: {
      create:     jest.fn().mockResolvedValue({}),
      findMany:   jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    dailyFlight: {
      findFirst:  jest.fn().mockResolvedValue(null),
      create:     jest.fn().mockResolvedValue({}),
      update:     jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  },
}));

import prisma from '../config/database';
import { AircraftsRepository } from '../repositories/db/aircrafts';
import { brtDateString, brtMidnightCutoff, brtMonthStart, msUntilNextBRTMidnight } from '../utils/brt';

const queryRaw      = prisma.$queryRaw        as jest.Mock;
const positionFindMany = prisma.position.findMany as jest.Mock;

describe('brtDateString — conversão UTC → BRT', () => {
  it('subtrai 3 horas e retorna YYYY-MM-DD', () => {
    // 2025-07-07T02:00:00Z = 2025-07-06T23:00 BRT → data BRT = 2025-07-06
    expect(brtDateString(new Date('2025-07-07T02:00:00Z'))).toBe('2025-07-06');
  });

  it('após 03:00 UTC é o mesmo dia BRT', () => {
    // 2025-07-07T04:00:00Z = 2025-07-07T01:00 BRT → data BRT = 2025-07-07
    expect(brtDateString(new Date('2025-07-07T04:00:00Z'))).toBe('2025-07-07');
  });

  it('exatamente às 03:00 UTC é o mesmo dia BRT (meia-noite BRT)', () => {
    expect(brtDateString(new Date('2025-07-07T03:00:00Z'))).toBe('2025-07-07');
  });

  it('trata virada de mês corretamente', () => {
    // 2025-08-01T02:00Z = 2025-07-31T23:00 BRT → 2025-07-31
    expect(brtDateString(new Date('2025-08-01T02:00:00Z'))).toBe('2025-07-31');
  });

  it('trata virada de ano corretamente', () => {
    // 2026-01-01T02:00Z = 2025-12-31T23:00 BRT → 2025-12-31
    expect(brtDateString(new Date('2026-01-01T02:00:00Z'))).toBe('2025-12-31');
  });
});

describe('brtMidnightCutoff — início do dia BRT em UTC', () => {
  it('retorna 03:00 UTC do mesmo dia quando agora > 03:00 UTC', () => {
    const now = new Date('2025-07-07T10:00:00Z');
    const cutoff = brtMidnightCutoff(now);
    expect(cutoff.getUTCHours()).toBe(3);
    expect(cutoff.getUTCMinutes()).toBe(0);
    expect(cutoff.getUTCDate()).toBe(7);
  });

  it('retorna 03:00 UTC do dia anterior quando agora < 03:00 UTC', () => {
    // 2025-07-07T01:00Z = 2025-07-06T22:00 BRT → meia-noite BRT foi 2025-07-07T03:00Z no dia anterior
    const now = new Date('2025-07-07T01:00:00Z');
    const cutoff = brtMidnightCutoff(now);
    expect(cutoff.getUTCDate()).toBe(6);
    expect(cutoff.getUTCHours()).toBe(3);
  });

  it('retorna exatamente 03:00:00.000 UTC', () => {
    const cutoff = brtMidnightCutoff(new Date('2025-07-07T10:00:00Z'));
    expect(cutoff.getUTCMinutes()).toBe(0);
    expect(cutoff.getUTCSeconds()).toBe(0);
    expect(cutoff.getUTCMilliseconds()).toBe(0);
  });
});

// ─── msUntilNextBRTMidnight ──────────────────────────────────────────────────

describe('msUntilNextBRTMidnight — ms até próxima meia-noite BRT', () => {
  afterEach(() => jest.useRealTimers());

  it('retorna valor positivo', () => {
    expect(msUntilNextBRTMidnight()).toBeGreaterThan(0);
  });

  it('quando agora < 03:00 UTC aponta para 03:00 UTC do mesmo dia', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-07-07T01:00:00Z'));
    const ms = msUntilNextBRTMidnight();
    // 03:00 UTC - 01:00 UTC = 2 horas = 7200000 ms
    expect(ms).toBeCloseTo(2 * 60 * 60 * 1000, -3);
  });

  it('quando agora > 03:00 UTC aponta para 03:00 UTC do dia seguinte', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-07-07T10:00:00Z'));
    const ms = msUntilNextBRTMidnight();
    // 03:00 UTC amanhã (2025-07-08T03:00) - 10:00 UTC hoje = 17 horas
    expect(ms).toBeCloseTo(17 * 60 * 60 * 1000, -3);
  });

  it('exatamente em 03:00 UTC aponta para 03:00 UTC do dia seguinte', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2025-07-07T03:00:00.000Z'));
    const ms = msUntilNextBRTMidnight();
    expect(ms).toBeCloseTo(24 * 60 * 60 * 1000, -3);
  });
});

// ─── AircraftsRepository — findByDate ───────────────────────────────────────

describe('AircraftsRepository — findByDate', () => {
  beforeEach(() => jest.clearAllMocks());

  it('chama $queryRaw com a data passada', async () => {
    const repo = new AircraftsRepository();
    await repo.findByDate('2025-07-07');
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('usa city SP por padrão', async () => {
    const repo = new AircraftsRepository();
    await repo.findByDate('2025-07-07');
    // Verifica que o segundo argumento do template tag inclui 'SP'
    const args = queryRaw.mock.calls[0];
    expect(args).toContain('SP');
  });

  it('aceita city customizada', async () => {
    const repo = new AircraftsRepository();
    await repo.findByDate('2025-07-07', 'RJ');
    const args = queryRaw.mock.calls[0];
    expect(args).toContain('RJ');
  });
});

describe('AircraftsRepository — findRoute', () => {
  beforeEach(() => jest.clearAllMocks());

  it('busca posições a partir da meia-noite BRT (03:00 UTC)', async () => {
    const repo = new AircraftsRepository();
    await repo.findRoute('AABBCC');

    const { where } = positionFindMany.mock.calls[0][0];
    const start: Date = where.captured_at.gte;

    expect(start.getUTCHours()).toBe(3);
    expect(start.getUTCMinutes()).toBe(0);
    expect(start.getUTCSeconds()).toBe(0);
  });

  it('ordena posições por captured_at ascendente', async () => {
    const repo = new AircraftsRepository();
    await repo.findRoute('AABBCC');
    const { orderBy } = positionFindMany.mock.calls[0][0];
    expect(orderBy).toEqual({ captured_at: 'asc' });
  });

  it('limita a 2000 posições', async () => {
    const repo = new AircraftsRepository();
    await repo.findRoute('AABBCC');
    const { take } = positionFindMany.mock.calls[0][0];
    expect(take).toBe(2000);
  });

  it('filtra pelo icao_hex correto', async () => {
    const repo = new AircraftsRepository();
    await repo.findRoute('E48832');
    const { where } = positionFindMany.mock.calls[0][0];
    expect(where.icao_hex).toBe('E48832');
  });
});

// ─── AircraftsRepository — saveDailyFlight ──────────────────────────────────

describe('AircraftsRepository — saveDailyFlight', () => {
  const dailyFlightFindFirst = (prisma.dailyFlight as any).findFirst as jest.Mock;
  const dailyFlightCreate    = (prisma.dailyFlight as any).create    as jest.Mock;
  const dailyFlightUpdate    = (prisma.dailyFlight as any).update    as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('cria novo registro quando não há voo ativo (findFirst retorna null)', async () => {
    dailyFlightFindFirst.mockResolvedValueOnce(null);
    const repo = new AircraftsRepository();
    await repo.saveDailyFlight('E48832', '2025-07-07', new Date(), -23.55, -46.63, 800, 'SP');
    expect(dailyFlightCreate).toHaveBeenCalledTimes(1);
    expect(dailyFlightUpdate).not.toHaveBeenCalled();
  });

  it('atualiza registro existente quando voo ativo encontrado (gap < 15 min)', async () => {
    const existing = { id: 42, icao_hex: 'E48832', flight_date: '2025-07-07' };
    dailyFlightFindFirst.mockResolvedValueOnce(existing);
    const repo = new AircraftsRepository();
    await repo.saveDailyFlight('E48832', '2025-07-07', new Date(), -23.55, -46.63, 800, 'SP');
    expect(dailyFlightUpdate).toHaveBeenCalledTimes(1);
    expect(dailyFlightUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 42 } }));
    expect(dailyFlightCreate).not.toHaveBeenCalled();
  });

  it('usa janela exata de 15 minutos para buscar voo ativo', async () => {
    const now = new Date('2025-07-07T12:00:00Z');
    dailyFlightFindFirst.mockResolvedValueOnce(null);
    const repo = new AircraftsRepository();
    await repo.saveDailyFlight('E48832', '2025-07-07', now, -23.55, -46.63, 800, 'SP');
    const { where } = dailyFlightFindFirst.mock.calls[0][0];
    const gapMs = now.getTime() - (where.last_seen.gte as Date).getTime();
    expect(gapMs).toBe(15 * 60 * 1000);
  });

  it('cria registro com city SP por padrão', async () => {
    dailyFlightFindFirst.mockResolvedValueOnce(null);
    const repo = new AircraftsRepository();
    await repo.saveDailyFlight('E48832', '2025-07-07', new Date(), -23.55, -46.63, 800);
    const { data } = dailyFlightCreate.mock.calls[0][0];
    expect(data.city).toBe('SP');
  });
});

// ─── brtMonthStart ───────────────────────────────────────────────────────────

describe('brtMonthStart — primeiro dia do mês BRT', () => {
  it('retorna YYYY-MM-01 do mês BRT corrente', () => {
    // 2025-07-07T04:00Z = 2025-07-07T01:00 BRT → mês BRT = julho → 2025-07-01
    expect(brtMonthStart(new Date('2025-07-07T04:00:00Z'))).toBe('2025-07-01');
  });

  it('antes das 03:00 UTC usa o mês do dia BRT anterior', () => {
    // 2025-08-01T02:00Z = 2025-07-31T23:00 BRT → mês BRT = julho → 2025-07-01
    expect(brtMonthStart(new Date('2025-08-01T02:00:00Z'))).toBe('2025-07-01');
  });

  it('após virada de mês BRT usa o mês novo', () => {
    // 2025-08-01T04:00Z = 2025-08-01T01:00 BRT → mês BRT = agosto → 2025-08-01
    expect(brtMonthStart(new Date('2025-08-01T04:00:00Z'))).toBe('2025-08-01');
  });

  it('trata virada de ano corretamente', () => {
    // 2026-01-01T02:00Z = 2025-12-31T23:00 BRT → mês BRT = dezembro → 2025-12-01
    expect(brtMonthStart(new Date('2026-01-01T02:00:00Z'))).toBe('2025-12-01');
  });
});

// ─── AircraftsRepository — deleteOldDailyFlights ─────────────────────────────

describe('AircraftsRepository — deleteOldDailyFlights', () => {
  const dailyFlightDeleteMany = (prisma.dailyFlight as any).deleteMany as jest.Mock;

  beforeEach(() => jest.clearAllMocks());

  it('chama dailyFlight.deleteMany com flight_date lt mês atual', async () => {
    const repo = new AircraftsRepository();
    await repo.deleteOldDailyFlights();
    expect(dailyFlightDeleteMany).toHaveBeenCalledTimes(1);
    const { where } = dailyFlightDeleteMany.mock.calls[0][0];
    expect(where.flight_date.lt).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('retorna o count do deleteMany', async () => {
    dailyFlightDeleteMany.mockResolvedValueOnce({ count: 42 });
    const repo = new AircraftsRepository();
    const count = await repo.deleteOldDailyFlights();
    expect(count).toBe(42);
  });
});
