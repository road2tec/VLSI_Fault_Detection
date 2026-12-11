import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RUN_DIR = path.join(ROOT, '.run');
export const PID_FILE = path.join(RUN_DIR, 'pids.json');
export const dir = (...p) => path.join(ROOT, ...p);
export const venvPython = dir('ml-service', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

export function readEnv() {
  const file = dir('.env');
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
}

/** Stop the processes recorded by start.mjs. */
export function stopAll() {
  if (!fs.existsSync(PID_FILE)) return 0;
  let stopped = 0;
  for (const { pid, name } of JSON.parse(fs.readFileSync(PID_FILE, 'utf8'))) {
    if (process.platform === 'win32') {
      // After a reboot a PID can belong to another program: only stop our own kinds.
      const list = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' }).stdout || '';
      if (!/"(node|python)\.exe"/i.test(list)) continue;
    }
    const r = process.platform === 'win32'
      ? spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'])
      : spawnSync('kill', [String(pid)]);
    if (r.status === 0) { stopped += 1; console.log(`Stopped ${name} (PID ${pid})`); }
  }
  fs.rmSync(PID_FILE);
  return stopped;
}
