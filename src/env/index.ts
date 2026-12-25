const isProduction = process.env.NODE_ENV === 'production';

const corsOrigin = process.env.CORS_ORIGIN ?? "";
if (isProduction && !corsOrigin) {
  throw new Error("CORS_ORIGIN must be set in production");
}

export const env = {
  port:           parseInt(process.env.PORT             || "3000"),
  apiKey:         process.env.API_KEY ?? "",
  pollIntervalMs: parseInt(process.env.POLL_INTERVAL_MS || "5000"),
  dump1090Urls: [
    process.env.DUMP1090_HOST,
    process.env.DUMP1090_HOST_2,
    process.env.DUMP1090_HOST_3,
  ].filter((u): u is string => !!u),
  corsOrigin,
  openSkyUser: process.env.OPENSKY_USER ?? "",
  openSkyPass: process.env.OPENSKY_PASS ?? "",
  fr24Token:   process.env.FR24_TOKEN    ?? "",
  adsbLolKey:  process.env.ADSB_LOL_KEY ?? "",
  blockedCallsigns: new Set(
    (process.env.BLOCKED_CALLSIGNS ?? "")
      .split(",")
      .map((s) => s.trim().replace(/-/g, "").toUpperCase())
      .filter(Boolean),
  ),
};
