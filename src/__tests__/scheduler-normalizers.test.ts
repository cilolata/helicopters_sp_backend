import { mergeAircraft, normalizeFR24, normalizeResponse } from "../utils/scheduler";

const validFR24Entry = {
  fr24_id: "321a0cc3",
  flight: "TEST123",
  callsign: "TEST123",
  reg: "PP-TST",
  lat: -23.55,
  lon: -46.63,
  track: 90,
  alt: 1500,
  gspeed: 80,
  vspeed: 200,
  squawk: "1234",
  hex: "E48832",
  type: "EC35",
  source: "ADSB",
};

describe("normalizeFR24", () => {
  it("converte entrada válida para AircraftRaw", () => {
    const result = normalizeFR24({ data: [validFR24Entry] });
    expect(result).toHaveLength(1);
    const ac = result[0];
    expect(ac.hex).toBe("E48832");
    expect(ac.flight).toBe("PP-TST");
    expect(ac.lat).toBe(-23.55);
    expect(ac.lon).toBe(-46.63);
    expect(ac.alt_baro).toBe(1500);
    expect(ac.gs).toBe(80);
    expect(ac.track).toBe(90);
    expect(ac.vert_rate).toBe(200);
    expect(ac.squawk).toBe("1234");
    expect(ac.on_ground).toBe(false);
    expect(ac.messages).toBe(1);
    expect(ac.category).toBeNull();
  });

  it("usa reg como flight (para match no registro ANAC)", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, reg: "PR-XYZ", callsign: "GLO1234" }] });
    expect(result[0].flight).toBe("PR-XYZ");
  });

  it("usa callsign como fallback quando reg está ausente", () => {
    const { reg: _, ...noReg } = validFR24Entry;
    const result = normalizeFR24({ data: [{ ...noReg, callsign: "AFR001" }] });
    expect(result[0].flight).toBe("AFR001");
  });

  it("não marca on_ground=true quando alt é 0 (altitude válida)", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, alt: 0 }] });
    expect(result[0].on_ground).toBe(false);
  });

  it("marca on_ground=true quando alt é null", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, alt: null }] });
    expect(result[0].on_ground).toBe(true);
    expect(result[0].alt_baro).toBeNull();
  });

  it("filtra entrada sem lat", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, lat: null }] });
    expect(result).toHaveLength(0);
  });

  it("filtra entrada sem lon", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, lon: null }] });
    expect(result).toHaveLength(0);
  });

  it("filtra entrada sem hex", () => {
    const result = normalizeFR24({ data: [{ ...validFR24Entry, hex: null }] });
    expect(result).toHaveLength(0);
  });

  it("retorna vazio quando data é array vazio", () => {
    expect(normalizeFR24({ data: [] })).toHaveLength(0);
  });

  it("retorna vazio quando data não é array", () => {
    expect(normalizeFR24({ data: null as any })).toHaveLength(0);
  });

  it("processa múltiplas entradas e filtra inválidas", () => {
    const result = normalizeFR24({
      data: [
        validFR24Entry,
        { ...validFR24Entry, hex: "ABC001", lat: null },
        { ...validFR24Entry, hex: "ABC002", alt: null },
      ],
    });
    expect(result).toHaveLength(2);
    expect(result[1].on_ground).toBe(true);
  });

  it("trata campos opcionais ausentes como null", () => {
    const minimal = { hex: "E48832", lat: -23.55, lon: -46.63, alt: 800 };
    const result = normalizeFR24({ data: [minimal] });
    expect(result[0].squawk).toBeNull();
    expect(result[0].track).toBeNull();
    expect(result[0].gs).toBeNull();
    expect(result[0].vert_rate).toBeNull();
    expect(result[0].flight).toBeNull();
  });
});

describe("normalizeResponse — detecção de formato", () => {
  it("detecta formato FR24 (data array)", () => {
    const result = normalizeResponse({ data: [validFR24Entry] });
    expect(result).toHaveLength(1);
    expect(result[0].flight).toBe("PP-TST");
  });

  it("detecta formato dump1090 (aircraft array)", () => {
    const ac = { hex: "abc", lat: -23.5, lon: -46.6, messages: 1 };
    const result = normalizeResponse({ aircraft: [ac] });
    expect(result).toHaveLength(1);
    expect(result[0].hex).toBe("abc");
  });

  it("detecta formato adsb.fi (ac array)", () => {
    const ac = { hex: "xyz", lat: -23.5, lon: -46.6, messages: 1 };
    const result = normalizeResponse({ ac: [ac] });
    expect(result).toHaveLength(1);
    expect(result[0].hex).toBe("xyz");
  });

  it("retorna vazio para payload sem aeronaves conhecido", () => {
    expect(normalizeResponse({})).toHaveLength(0);
  });

  it("não confunde data não-array como FR24", () => {
    const result = normalizeResponse({ data: "texto" });
    expect(result).toHaveLength(0);
  });

  it("trata FR24 data array vazio", () => {
    expect(normalizeResponse({ data: [] })).toHaveLength(0);
  });
});

// ─── mergeAircraft ──────────────────────────────────────────────────────────

const ac = (hex: string, messages: number) => ({
  hex,
  messages,
  lat: -23.5,
  lon: -46.6,
  flight: null,
  alt_baro: null,
  on_ground: false,
  gs: null,
  track: null,
  vert_rate: null,
  squawk: null,
  category: null,
});

describe("mergeAircraft", () => {
  it("retorna todas as aeronaves quando hexes são distintos", () => {
    const result = mergeAircraft([[ac("aaa", 3), ac("bbb", 2)]]);
    expect(result).toHaveLength(2);
  });

  it("deduplica por hex e mantém a entrada com mais mensagens", () => {
    const result = mergeAircraft([[ac("aaa", 2)], [ac("aaa", 5)]]);
    expect(result).toHaveLength(1);
    expect(result[0].messages).toBe(5);
  });

  it("mantém a primeira entrada quando mensagens são iguais", () => {
    const first = { ...ac("aaa", 3), lat: -23.5 };
    const second = { ...ac("aaa", 3), lat: -99.0 };
    const result = mergeAircraft([[first], [second]]);
    expect(result[0].lat).toBe(-23.5);
  });

  it("compara hex sem distinção de maiúsculas/minúsculas", () => {
    const result = mergeAircraft([[ac("E48832", 1)], [ac("e48832", 10)]]);
    expect(result).toHaveLength(1);
    expect(result[0].messages).toBe(10);
  });

  it("ignora entradas sem hex", () => {
    const noHex = { ...ac("", 5), hex: "" };
    const result = mergeAircraft([[noHex, ac("bbb", 1)]]);
    expect(result).toHaveLength(1);
    expect(result[0].hex).toBe("bbb");
  });

  it("retorna vazio para listas vazias", () => {
    expect(mergeAircraft([[]])).toHaveLength(0);
    expect(mergeAircraft([])).toHaveLength(0);
  });
});
