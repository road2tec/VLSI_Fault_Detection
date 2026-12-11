import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { PID_FILE, RUN_DIR, dir, readEnv, stopAll, venvPython } from './common.mjs';

const env = readEnv();
const fail = (t) => { console.error(`\nSTART FAILED: ${t}`); stopAll(); process.exit(1); };
if (!env.JWT_SECRET || !fs.existsSync(venvPython) || !fs.existsSync(dir('frontend', 'dist', 'index.html'))) fail('Run setup.bat first.');

stopAll();
const apiPort = Number(env.PORT || 5000);
const mlPort = Number(new URL(env.ML_SERVICE_URL || 'http://127.0.0.1:8000').port || 8000);
const webPort = Number(new URL(env.FRONTEND_URL || 'http://localhost:3000').port || 3000);
const busy = (port) => new Promise((res) => {
  const s = net.connect({ port, host: '127.0.0.1' }, () => { s.destroy(); res(true); });
  s.on('error', () => res(false));
});
for (const p of [mlPort, apiPort, webPort]) if (await busy(p)) fail(`Port ${p} is already used by another program.`);

console.log('Checking MongoDB...');
if (spawnSync(process.execPath, ['src/checkDb.js'], { cwd: dir('backend'), stdio: 'inherit' }).status !== 0) fail('MongoDB is not reachable.');

fs.mkdirSync(RUN_DIR, { recursive: true });
const pids = [];
function launch(name, cmd, args, cwd, extra = {}) {
  const log = fs.openSync(dir('.run', `${name}.log`), 'w');
  const child = spawn(cmd, args, { cwd, detached: true, windowsHide: true, stdio: ['ignore', log, log], env: { ...process.env, ...extra } });
  child.unref();
  pids.push({ name, pid: child.pid });
  fs.writeFileSync(PID_FILE, JSON.stringify(pids));
}
async function waitFor(name, url) {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(url)).ok) return console.log(`${name} ready`); } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`${name} did not start. See .run/*.log`);
}

launch('ml-service', venvPython, ['app.py'], dir('ml-service'), { ML_PORT: String(mlPort) });
await waitFor('ML service', `http://127.0.0.1:${mlPort}/health`);
launch('backend', process.execPath, ['src/server.js'], dir('backend'));
await waitFor('Backend', `http://127.0.0.1:${apiPort}/api/health`);
launch('frontend', process.execPath, [dir('frontend', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(webPort), '--strictPort'], dir('frontend'));
await waitFor('Frontend', `http://localhost:${webPort}`);

const url = `http://localhost:${webPort}`;
console.log(`\nRunning at ${url}   (stop.bat to stop)`);
for (const n of Object.values(os.networkInterfaces()).flat()) {
  if (n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.')) console.log(`On a phone (same Wi-Fi): http://${n.address}:${webPort}`);
}
if (!process.env.NO_BROWSER && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
process.exit(0);
