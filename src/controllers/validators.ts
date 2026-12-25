import type { Request } from "express";

export const ICAO_RE = /^[0-9A-Fa-f]{6}$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const VALID_CITIES = new Set(["SP"]);

export function parseDateParam(req: Request): string | null {
  const raw = req.query.date;
  if (Array.isArray(raw)) return null;
  const date = String(raw ?? "");
  if (!DATE_RE.test(date)) return null;
  if (Number.isNaN(new Date(date).getTime())) return null;
  return date;
}

export function parseCityParam(req: Request): string {
  const raw = req.query.city;
  if (Array.isArray(raw)) return "SP";
  const city = String(raw ?? "SP").toUpperCase();
  return VALID_CITIES.has(city) ? city : "SP";
}
