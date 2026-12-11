import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dir, readEnv, venvPython } from './common.mjs';

const step = (t) => console.log(`\n=== ${t} ===`);
const fail = (t) => { console.error(`\nSETUP FAILED: ${t}`); process.exit(1); };
const run = (cmd, args, cwd, shell = false) => {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell });
  if (r.status !== 0) fail(`${cmd} ${args.join(' ')}`);
};
const npm = (args, cwd) => run(`npm ${args}`, [], cwd, true);

step('Checking prerequisites');
if (Number(process.versions.node.split('.')[0]) < 20) fail('Node.js 20 or newer is required');
const candidates = process.platform === 'win32'
  ? [['py', ['-3.12']], ['py', ['-3.11']], ['py', ['-3.10']], ['python', []]]
  : [['python3', []], ['python', []]];
const python = candidates.find(([cmd, pre]) => spawnSync(cmd, [...pre, '-c',
  'import sys; sys.exit(0 if (3,10) <= sys.version_info[:2] <= (3,12) else 1)']).status === 0);
if (!python) fail('Python 3.10, 3.11 or 3.12 (64-bit) is required: https://www.python.org/downloads/');
console.log(`Node ${process.versions.node}; Python: ${python[0]} ${python[1].join(' ')}`);

step('Environment file');
const envFile = dir('.env');
if (!fs.existsSync(envFile)) fs.copyFileSync(dir('.env.example'), envFile);
let text = fs.readFileSync(envFile, 'utf8');
for (const [key, bytes] of [['JWT_SECRET', 48], ['ESP32_API_KEY', 24]]) {
  const re = new RegExp(`^${key}=[ \\t]*(\\r?)$`, 'm');
  if (re.test(text)) { text = text.replace(re, `${key}=${crypto.randomBytes(bytes).toString('hex')}$1`); console.log(`Generated ${key}`); }
}
fs.writeFileSync(envFile, text);

step('Python ML service');
if (!fs.existsSync(venvPython)) run(python[0], [...python[1], '-m', 'venv', dir('ml-service', '.venv')]);
run(venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', 'requirements.txt'], dir('ml-service'));

step('Checking pretrained models');
for (const f of ['random_forest.joblib', 'decision_tree.joblib', 'model.h', 'model_metadata.json', 'model_metrics.json', 'feature_config.json']) {
  if (!fs.existsSync(dir('ml-service', 'models', f))) fail(`Missing model file: ${f}`);
}
run(venvPython, ['-c', "import app; r=app.app.test_client().post('/simulate',json={'condition':'HEALTHY','seed':1}); assert r.status_code==200; print('Models load and predict:', r.get_json()['prediction']['label'])"], dir('ml-service'));

step('Backend packages');
npm('install --no-audit --no-fund', dir('backend'));

step('Checking MongoDB');
console.log(`Using ${(readEnv().MONGODB_URI || '').replace(/\/\/[^@]*@/, '//***@')}`);
run(process.execPath, ['src/checkDb.js'], dir('backend'));

step('Frontend packages and build');
npm('install --no-audit --no-fund', dir('frontend'));
npm('run build', dir('frontend'));

console.log('\nSetup complete. Run start.bat');
