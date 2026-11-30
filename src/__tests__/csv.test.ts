import { escapeCSV, buildExportCSV } from '../utils/csv';

// ─── escapeCSV ────────────────────────────────────────────────────────────────

describe('escapeCSV', () => {
  it('retorna string vazia para null', () => {
    expect(escapeCSV(null)).toBe('');
  });

  it('retorna string vazia para undefined', () => {
    expect(escapeCSV(undefined)).toBe('');
  });

  it('retorna número como string sem aspas', () => {
    expect(escapeCSV(42)).toBe('42');
  });

  it('retorna string simples sem aspas', () => {
    expect(escapeCSV('Einstein')).toBe('Einstein');
  });

  it('envolve em aspas duplas quando contém vírgula', () => {
    expect(escapeCSV('São Paulo, SP')).toBe('"São Paulo, SP"');
  });

  it('envolve em aspas duplas quando contém aspas duplas', () => {
    expect(escapeCSV('diz "olá"')).toBe('"diz ""olá"""');
  });

  it('duplica aspas internas (RFC 4180)', () => {
    expect(escapeCSV('"entre aspas"')).toBe('"""entre aspas"""');
  });

  it('envolve em aspas duplas quando contém quebra de linha', () => {
    expect(escapeCSV('linha1\nlinha2')).toBe('"linha1\nlinha2"');
  });

  it('trata string com vírgula e aspas combinadas', () => {
    const v = 'Empresa, "X" Ltda';
    expect(escapeCSV(v)).toBe('"Empresa, ""X"" Ltda"');
  });

  it('zero numérico é diferente de null', () => {
    expect(escapeCSV(0)).toBe('0');
  });

  it('string vazia não recebe aspas', () => {
    expect(escapeCSV('')).toBe('');
  });
});

// ─── buildExportCSV ──────────────────────────────────────────────────────────

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    icao_hex: 'E48832',
    last_callsign: 'PPAIS',
    owner: 'PROPRIETÁRIO LTDA',
    model: 'R44',
    operator: null,
    first_seen: new Date('2025-07-15T13:00:00Z'),
    last_seen: new Date('2025-07-15T14:30:00Z'),
    lat: -23.55,
    lon: -46.63,
    altitude: 800,
    ...overrides,
  };
}

describe('buildExportCSV', () => {
  it('começa com BOM UTF-8 (para compatibilidade com Excel)', () => {
    const csv = buildExportCSV([]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
  });

  it('contém linha de cabeçalho com colunas esperadas', () => {
    const csv = buildExportCSV([]);
    const header = csv.split('\r\n')[0];
    expect(header).toContain('ICAO');
    expect(header).toContain('Callsign');
    expect(header).toContain('Owner');
    expect(header).toContain('Altitude (ft)');
  });

  it('usa CRLF como separador de linhas (RFC 4180)', () => {
    const csv = buildExportCSV([makeRow()]);
    expect(csv).toContain('\r\n');
  });

  it('uma linha de dados para uma entrada', () => {
    const csv = buildExportCSV([makeRow()]);
    const lines = csv.split('\r\n').filter(Boolean);
    // header + 1 data row
    expect(lines).toHaveLength(2);
  });

  it('inclui icao_hex na linha de dados', () => {
    const csv = buildExportCSV([makeRow()]);
    expect(csv).toContain('E48832');
  });

  it('inclui callsign na linha de dados', () => {
    const csv = buildExportCSV([makeRow()]);
    expect(csv).toContain('PPAIS');
  });

  it('trata null como campo vazio na linha de dados', () => {
    const csv = buildExportCSV([makeRow({ operator: null, last_callsign: null })]);
    // dois campos null → duas vírgulas consecutivas
    expect(csv).toContain(',,');
  });

  it('envolve em aspas campos com vírgula', () => {
    const csv = buildExportCSV([makeRow({ owner: 'Empresa, SP' })]);
    expect(csv).toContain('"Empresa, SP"');
  });

  it('lista vazia retorna só o cabeçalho', () => {
    const csv = buildExportCSV([]);
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(1);
  });

  it('múltiplas linhas geram múltiplas entradas', () => {
    const rows = [
      makeRow({ icao_hex: 'AAA111' }),
      makeRow({ icao_hex: 'BBB222' }),
      makeRow({ icao_hex: 'CCC333' }),
    ];
    const csv = buildExportCSV(rows);
    const lines = csv.split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(4); // header + 3 rows
  });
});
