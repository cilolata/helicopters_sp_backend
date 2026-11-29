// Mocks must be declared before any import that triggers the module
jest.mock('../use-cases.ts/factory/make-save-aircrafts', () => ({
  makeSaveAircraftUseCase: jest.fn().mockResolvedValue({ execute: jest.fn() }),
}));
jest.mock('../config/database', () => ({ default: {} }));
jest.mock('../lib/helicopter-registry', () => ({
  loadHelicopterRegistry: jest.fn().mockResolvedValue(new Map()),
}));

// Fake timers prevent setInterval (started by init()) from firing and control Date.now()
jest.useFakeTimers();

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

import {
  fetchSource,
  sourceDisabled,
  sourceBackoffUntil,
  sourceNetErrCount,
  sourceWasHealthy,
} from '../utils/scheduler';

// ─── helpers ────────────────────────────────────────────────────────────────

function makeResponse(
  status: number,
  body: unknown = { ac: [] },
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `HTTP ${status}`,
    headers: { get: (key: string) => headers[key.toLowerCase()] ?? null },
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

function ok(body: unknown = { ac: [] }): Response {
  return makeResponse(200, body);
}

// ─── setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  sourceDisabled.clear();
  sourceBackoffUntil.clear();
  sourceNetErrCount.clear();
  sourceWasHealthy.clear();
  jest.setSystemTime(0);
  mockFetch.mockReset();
});

afterAll(() => {
  jest.useRealTimers();
});

// ─── 403 — permanent disable ────────────────────────────────────────────────

describe('403 — desativa fonte permanentemente', () => {
  it('registra fonte como desativada após primeiro 403', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(403));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceDisabled.get('fonte-1')).toBe('403 Forbidden');
  });

  it('não chama fetch novamente após 403', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(403));
    await fetchSource('http://test.com', 'fonte-1');
    mockFetch.mockClear();
    await fetchSource('http://test.com', 'fonte-1');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('retorna [] sem chamar fetch quando fonte está desativada', async () => {
    sourceDisabled.set('fonte-1', '403 Forbidden');
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it('loga erro exatamente uma vez (na primeira ocorrência)', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch.mockResolvedValue(makeResponse(403));
    await fetchSource('http://test.com', 'fonte-1'); // 1ª chamada → fetch+log
    await fetchSource('http://test.com', 'fonte-1'); // 2ª chamada → bloqueado, sem log
    await fetchSource('http://test.com', 'fonte-1'); // 3ª chamada → bloqueado, sem log
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

// ─── 429 — backoff preciso ───────────────────────────────────────────────────

describe('429 — backoff via Retry-After', () => {
  it('usa Retry-After quando presente', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(429, {}, { 'retry-after': '90' }));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.get('fonte-1')).toBe(90_000); // Date.now()=0 + 90s
  });

  it('usa x-ratelimit-reset como fallback quando Retry-After ausente', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(429, {}, { 'x-ratelimit-reset': '120' }));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.get('fonte-1')).toBe(120_000);
  });

  it('usa Retry-After em vez de x-ratelimit-reset quando ambos presentes', async () => {
    mockFetch.mockResolvedValueOnce(
      makeResponse(429, {}, { 'retry-after': '30', 'x-ratelimit-reset': '999' }),
    );
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.get('fonte-1')).toBe(30_000);
  });

  it('usa backoff padrão de 60s quando nenhum header está presente', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse(429));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.get('fonte-1')).toBe(60_000);
  });

  it('retorna [] sem chamar fetch enquanto fonte está em backoff', async () => {
    sourceBackoffUntil.set('fonte-1', 50_000); // em backoff até ms 50000
    jest.setSystemTime(30_000);                 // agora = ms 30000, ainda em backoff
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  it('chama fetch novamente após backoff expirar', async () => {
    sourceBackoffUntil.set('fonte-1', 60_000);
    jest.setSystemTime(60_001); // 1ms após expirar
    mockFetch.mockResolvedValueOnce(ok());
    await fetchSource('http://test.com', 'fonte-1');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('limpa backoff e netErrCount após sucesso', async () => {
    sourceBackoffUntil.set('fonte-1', 60_000);
    sourceNetErrCount.set('fonte-1', 2);
    jest.setSystemTime(60_001);
    mockFetch.mockResolvedValueOnce(ok());
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.has('fonte-1')).toBe(false);
    expect(sourceNetErrCount.has('fonte-1')).toBe(false);
  });
});

// ─── Cota baixa — aviso proativo ────────────────────────────────────────────

describe('x-ratelimit-remaining — aviso proativo de cota', () => {
  it('emite warn quando remaining está abaixo do threshold (≤ 20)', async () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(
      makeResponse(200, { ac: [] }, { 'x-ratelimit-remaining': '5' }),
    );
    await fetchSource('http://test.com', 'fonte-1');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('cota diária baixa'));
    spy.mockRestore();
  });

  it('não emite warn quando remaining está acima do threshold', async () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(
      makeResponse(200, { ac: [] }, { 'x-ratelimit-remaining': '100' }),
    );
    await fetchSource('http://test.com', 'fonte-1');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('não emite warn quando remaining é 0 (próximo 429 vai lidar)', async () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(
      makeResponse(200, { ac: [] }, { 'x-ratelimit-remaining': '0' }),
    );
    await fetchSource('http://test.com', 'fonte-1');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('não emite warn quando header está ausente', async () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(ok());
    await fetchSource('http://test.com', 'fonte-1');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

// ─── Erros de rede — backoff exponencial ────────────────────────────────────

describe('erros de rede — backoff exponencial', () => {
  it('1º erro de rede → backoff de 2 minutos', async () => {
    mockFetch.mockRejectedValueOnce(new Error('connection refused'));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceNetErrCount.get('fonte-1')).toBe(1);
    expect(sourceBackoffUntil.get('fonte-1')).toBe(2 * 60_000);
  });

  it('2º erro de rede → backoff de 5 minutos', async () => {
    sourceNetErrCount.set('fonte-1', 1); // simula 1 erro anterior
    mockFetch.mockRejectedValueOnce(new Error('connection refused'));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceNetErrCount.get('fonte-1')).toBe(2);
    expect(sourceBackoffUntil.get('fonte-1')).toBe(5 * 60_000);
  });

  it('3º erro de rede → backoff de 15 minutos', async () => {
    sourceNetErrCount.set('fonte-1', 2);
    mockFetch.mockRejectedValueOnce(new Error('connection refused'));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceNetErrCount.get('fonte-1')).toBe(3);
    expect(sourceBackoffUntil.get('fonte-1')).toBe(15 * 60_000);
  });

  it('4º+ erro de rede mantém backoff máximo de 15 minutos', async () => {
    sourceNetErrCount.set('fonte-1', 5); // muitos erros
    mockFetch.mockRejectedValueOnce(new Error('connection refused'));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceBackoffUntil.get('fonte-1')).toBe(15 * 60_000);
  });

  it('AbortError loga mensagem de timeout', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    mockFetch.mockRejectedValueOnce(abortErr);
    await fetchSource('http://test.com', 'fonte-1');
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('timeout'));
    spy.mockRestore();
  });

  it('recupera contador após sucesso subsequente', async () => {
    sourceNetErrCount.set('fonte-1', 3);
    sourceBackoffUntil.set('fonte-1', 60_000);
    jest.setSystemTime(60_001);
    mockFetch.mockResolvedValueOnce(ok());
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceNetErrCount.has('fonte-1')).toBe(false);
  });
});

// ─── Outros erros HTTP ───────────────────────────────────────────────────────

describe('outros erros HTTP', () => {
  it('500 — loga erro mas não desativa a fonte', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(makeResponse(500));
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceDisabled.has('fonte-1')).toBe(false);
    spy.mockRestore();
  });

  it('503 — retorna [] sem desativar a fonte', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce(makeResponse(503));
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(result).toEqual([]);
    expect(sourceDisabled.has('fonte-1')).toBe(false);
  });
});

// ─── Sucesso — dados normalizados ───────────────────────────────────────────

describe('200 — normalização de resposta', () => {
  it('retorna aeronaves do formato adsb.fi (ac array)', async () => {
    const body = { ac: [{ hex: 'e48832', lat: -23.55, lon: -46.63, messages: 3 }] };
    mockFetch.mockResolvedValueOnce(ok(body));
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(result).toHaveLength(1);
    expect(result[0].hex).toBe('e48832');
  });

  it('retorna aeronaves do formato dump1090 (aircraft array)', async () => {
    const body = { aircraft: [{ hex: 'abc123', lat: -23.5, lon: -46.6, messages: 1 }] };
    mockFetch.mockResolvedValueOnce(ok(body));
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(result).toHaveLength(1);
  });

  it('retorna [] para payload sem aeronaves reconhecido', async () => {
    mockFetch.mockResolvedValueOnce(ok({}));
    const result = await fetchSource('http://test.com', 'fonte-1');
    expect(result).toEqual([]);
  });

  it('marca sourceWasHealthy após primeiro sucesso', async () => {
    mockFetch.mockResolvedValueOnce(ok());
    await fetchSource('http://test.com', 'fonte-1');
    expect(sourceWasHealthy.has('fonte-1')).toBe(true);
  });
});
