export const env = {
  port:           parseInt(process.env.PORT             || "3000"),
  pollIntervalMs: parseInt(process.env.POLL_INTERVAL_MS || "5000"),
  dump1090Url:    process.env.DUMP1090_HOST              ?? "",
  dump1090Url2:   process.env.DUMP1090_HOST_2            ?? "",
  corsOrigin:     process.env.CORS_ORIGIN                ?? "",
  openSkyUser:    process.env.OPENSKY_USER               ?? "",
  openSkyPass:    process.env.OPENSKY_PASS               ?? "",
};
