/** Local orchestrator: runs all 5 services against Condense Kafka from one terminal (`npm run dev:all`). */
import { spawn } from 'child_process';

const names = ['sinkbridge', 'producer', 'kinematics', 'custody', 'attribution'] as const; // sinkbridge first → seeds baseline
names.forEach((name, i) => {
  setTimeout(() => {
    const p = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'src/index.ts'], {
      env: { ...process.env, SERVICE_NAME: name, PORT: String(8080 + i) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tag = (d: Buffer) => d.toString().split('\n').filter(Boolean).forEach((l) => console.log(l));
    p.stdout.on('data', tag);
    p.stderr.on('data', tag);
    p.on('exit', (c) => console.log(`[dev-all] ${name} exited (${c})`));
  }, i * 1500);
});
process.on('SIGINT', () => process.exit(0));
