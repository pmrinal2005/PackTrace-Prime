import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { installSignalHandlers } from './shared/kafka';
import { log } from './shared/util';
import { logEnvReport } from './shared/preflight';

// local dev: load .env from services/ or the repo root (Condense injects real env vars instead)
for (const p of [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../.env'), path.resolve(__dirname, '../../.env'), path.resolve(__dirname, '../.env')]) {
  if (fs.existsSync(p)) dotenv.config({ path: p });
}

const SERVICES = ['producer', 'kinematics', 'custody', 'attribution', 'sinkbridge'] as const;
type ServiceName = (typeof SERVICES)[number];

async function main() {
  const name = (process.env.SERVICE_NAME ?? '').toLowerCase() as ServiceName;
  if (!SERVICES.includes(name)) {
    console.error(`SERVICE_NAME must be one of ${SERVICES.join(' | ')} (got "${process.env.SERVICE_NAME ?? ''}")`);
    process.exit(1);
  }
  installSignalHandlers(name);

  // liveness probe for Condense / Kubernetes — starts BEFORE Kafka so a slow broker never fails the probe
  const port = Number(process.env.PORT ?? 8080);
  const startedAt = Date.now();
  http
    .createServer((req, res) => {
      if (req.url === '/health' || req.url === '/') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: name, uptime_s: Math.round((Date.now() - startedAt) / 1000) }));
      } else {
        res.writeHead(404);
        res.end();
      }
    })
    .listen(port, '0.0.0.0', () => log(name, `health probe listening on 0.0.0.0:${port}/health`));

  log(name, `starting (node ${process.version})`);
  logEnvReport(name);
  // each service keeps retrying internally; a failed start is retried with backoff instead of crash-looping
  let attempt = 0;
  for (;;) {
    try {
      switch (name) {
        case 'producer': await (await import('./producer')).startProducer(); break;
        case 'kinematics': await (await import('./kinematics')).startKinematics(); break;
        case 'custody': await (await import('./custody')).startCustody(); break;
        case 'attribution': await (await import('./attribution')).startAttribution(); break;
        case 'sinkbridge': await (await import('./sinkbridge')).startSinkbridge(); break;
      }
      return;
    } catch (e) {
      const wait = Math.min(30_000, 1000 * 2 ** attempt++);
      log(name, `startup failed: ${(e as Error).message} — retrying in ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}
void main();
