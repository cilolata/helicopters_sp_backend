import 'dotenv/config';
import { app } from "./app";
import { env } from "./env";
import { loadSectorGrid } from "./lib/sector-grid";

loadSectorGrid().catch((err) => console.error('[sector-grid] startup error:', err));

const server = app.listen(env.port, () => console.log(`server running on port ${env.port}`));

// Protege contra Slow Loris: fecha conexões inativas após 30s
server.headersTimeout  = 30_000;
server.requestTimeout  = 30_000;