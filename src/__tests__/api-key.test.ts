import type { NextFunction, Request, Response } from "express";
import { apiKeyMiddleware } from "../middlewares/api-key";

// ─── helpers ──────────────────────────────────────────────────────────────────

function mockReq(headers: Record<string, string> = {}): Request {
  return { headers } as unknown as Request;
}

function mockRes(): { status: jest.Mock; json: jest.Mock } {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

// ─── testes ───────────────────────────────────────────────────────────────────

const KEY = "test-secret-key";

describe("apiKeyMiddleware", () => {
  let next: jest.Mock<NextFunction>;

  beforeEach(() => {
    next = jest.fn();
  });

  it("chama next() quando X-Api-Key está correto", () => {
    const mw = apiKeyMiddleware(KEY);
    const res = mockRes();
    mw(mockReq({ "x-api-key": KEY }), res as unknown as Response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("retorna 401 quando header está ausente", () => {
    const mw = apiKeyMiddleware(KEY);
    const res = mockRes();
    mw(mockReq(), res as unknown as Response, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("retorna 401 quando header está incorreto", () => {
    const mw = apiKeyMiddleware(KEY);
    const res = mockRes();
    mw(mockReq({ "x-api-key": "wrong-key" }), res as unknown as Response, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("retorna 401 quando header está vazio", () => {
    const mw = apiKeyMiddleware(KEY);
    const res = mockRes();
    mw(mockReq({ "x-api-key": "" }), res as unknown as Response, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("chaves diferentes geram middlewares independentes", () => {
    const mwA = apiKeyMiddleware("key-a");
    const mwB = apiKeyMiddleware("key-b");
    const res = mockRes();

    mwA(mockReq({ "x-api-key": "key-a" }), res as unknown as Response, next);
    expect(next).toHaveBeenCalledTimes(1);

    next.mockClear();
    mwB(mockReq({ "x-api-key": "key-a" }), res as unknown as Response, next);
    expect(next).not.toHaveBeenCalled();
  });
});
