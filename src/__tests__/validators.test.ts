import type { Request } from "express";
import { DATE_RE, ICAO_RE, parseCityParam, parseDateParam } from "../controllers/validators";

function req(query: Record<string, string> = {}): Request {
  return { query } as unknown as Request;
}

// ─── parseDateParam ──────────────────────────────────────────────────────────

describe("parseDateParam", () => {
  it("aceita formato YYYY-MM-DD válido", () => {
    expect(parseDateParam(req({ date: "2025-07-15" }))).toBe("2025-07-15");
  });

  it("aceita datas de início/fim de ano", () => {
    expect(parseDateParam(req({ date: "2025-01-01" }))).toBe("2025-01-01");
    expect(parseDateParam(req({ date: "2025-12-31" }))).toBe("2025-12-31");
  });

  it("retorna null quando date está ausente", () => {
    expect(parseDateParam(req({}))).toBeNull();
  });

  it("retorna null para formato DD/MM/YYYY", () => {
    expect(parseDateParam(req({ date: "15/07/2025" }))).toBeNull();
  });

  it("retorna null para formato YYYY-M-D (sem zero à esquerda)", () => {
    expect(parseDateParam(req({ date: "2025-7-5" }))).toBeNull();
  });

  it("retorna null para string vazia", () => {
    expect(parseDateParam(req({ date: "" }))).toBeNull();
  });

  it("retorna null para texto arbitrário", () => {
    expect(parseDateParam(req({ date: "ontem" }))).toBeNull();
  });

  it("retorna null para tentativa de SQL injection", () => {
    expect(parseDateParam(req({ date: "' OR 1=1 --" }))).toBeNull();
  });

  it("retorna null para data com caracteres extras", () => {
    expect(parseDateParam(req({ date: "2025-07-15T00:00:00Z" }))).toBeNull();
  });
});

// ─── parseCityParam ──────────────────────────────────────────────────────────

describe("parseCityParam", () => {
  it("aceita SP maiúsculo", () => {
    expect(parseCityParam(req({ city: "SP" }))).toBe("SP");
  });

  it("normaliza SP minúsculo para maiúsculo", () => {
    expect(parseCityParam(req({ city: "sp" }))).toBe("SP");
  });

  it("usa SP como padrão quando parâmetro está ausente", () => {
    expect(parseCityParam(req({}))).toBe("SP");
  });

  it("retorna SP para cidade desconhecida", () => {
    expect(parseCityParam(req({ city: "RJ" }))).toBe("SP");
  });

  it("retorna SP para string vazia", () => {
    expect(parseCityParam(req({ city: "" }))).toBe("SP");
  });

  it("retorna SP para tentativa de injeção", () => {
    expect(parseCityParam(req({ city: "'; DROP TABLE aircraft; --" }))).toBe("SP");
  });
});

// ─── ICAO_RE ─────────────────────────────────────────────────────────────────

describe("ICAO_RE", () => {
  it("aceita exatamente 6 hex minúsculos", () => {
    expect(ICAO_RE.test("e48832")).toBe(true);
  });

  it("aceita exatamente 6 hex maiúsculos", () => {
    expect(ICAO_RE.test("E48832")).toBe(true);
  });

  it("aceita mix de maiúsculas e minúsculas", () => {
    expect(ICAO_RE.test("aAbBcC")).toBe(true);
  });

  it("aceita só dígitos", () => {
    expect(ICAO_RE.test("123456")).toBe(true);
  });

  it("rejeita 5 caracteres", () => {
    expect(ICAO_RE.test("e4883")).toBe(false);
  });

  it("rejeita 7 caracteres", () => {
    expect(ICAO_RE.test("e488321")).toBe(false);
  });

  it("rejeita caractere não-hex (G-Z)", () => {
    expect(ICAO_RE.test("e4883g")).toBe(false);
  });

  it("rejeita string vazia", () => {
    expect(ICAO_RE.test("")).toBe(false);
  });

  it("rejeita hífens", () => {
    expect(ICAO_RE.test("e4-832")).toBe(false);
  });
});

// ─── DATE_RE ─────────────────────────────────────────────────────────────────

describe("DATE_RE", () => {
  it("aceita YYYY-MM-DD válido", () => {
    expect(DATE_RE.test("2025-07-15")).toBe(true);
  });

  it("rejeita YYYY-M-D", () => {
    expect(DATE_RE.test("2025-7-5")).toBe(false);
  });

  it("rejeita formato com barra", () => {
    expect(DATE_RE.test("2025/07/15")).toBe(false);
  });

  it("rejeita string vazia", () => {
    expect(DATE_RE.test("")).toBe(false);
  });
});
