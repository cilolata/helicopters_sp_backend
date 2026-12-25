import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { env } from "./env";
import "./utils/scheduler";
import "./utils/cleanup";
import { aircraftsHistory } from "./controllers/get-aircraft-history";
import { aircraftRoute } from "./controllers/get-aircraft-route";
import { aircrafts } from "./controllers/get-helicopters";
import { noiseDistricts } from "./controllers/get-noise-districts";
import { aircraftsToday } from "./controllers/get-today-aircrafts";
import { apiKeyMiddleware } from "./middlewares/api-key";

const app = express();

// Render (and most PaaS) sit behind a reverse proxy that sets X-Forwarded-For.
// Without this, express-rate-limit throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https://*.tile.openstreetmap.org"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
  }),
);

app.use(cors({ origin: env.corsOrigin || false, methods: ["GET"], allowedHeaders: ["Content-Type", "X-Api-Key"] }));

if (env.apiKey) {
  app.use(apiKeyMiddleware(env.apiKey));
}
app.use(express.json({ limit: "10kb" }));

const globalLimit = rateLimit({
  windowMs: 60_000,
  limit: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
const liveLimit = rateLimit({
  windowMs: 10_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
const historyLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(globalLimit);

app.get("/aircrafts", liveLimit, aircrafts);
app.get("/aircrafts/today", historyLimit, aircraftsToday);
app.get("/aircrafts/history", historyLimit, aircraftsHistory);
app.get("/aircrafts/noise/districts", historyLimit, noiseDistricts);
app.get("/aircrafts/:icao/route", historyLimit, aircraftRoute);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  console.error(`[${req.path}]`, err);
  res.status(500).json({ error: "Erro interno do servidor" });
});

export { app };
