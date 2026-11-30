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
      findFirst: jest.fn().mockResolvedValue(null),
      create:    jest.fn().mockResolvedValue({}),
      update:    jest.fn().mockResolvedValue({}),
    },
  },
}));

import prisma from '../config/database';
import { AircraftsRepository } from '../repositories/db/aircrafts';
import { brtDateString, brtMidnightCutoff, msUntilNextBRTMidnight } from '../utils/brt';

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
