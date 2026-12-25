import type { NextFunction, Request, Response } from "express";

/**
 * Rejeita requisições sem o header `X-Api-Key` correto com 401.
 * Instancie com a chave esperada; não registre no app quando a chave for vazia
 * (permite rodar sem autenticação em desenvolvimento).
 */
export function apiKeyMiddleware(apiKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.headers["x-api-key"] !== apiKey) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  };
}
