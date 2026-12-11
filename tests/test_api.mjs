// End-to-end test of API, MongoDB, Socket.IO, simulation and ESP32 ingestion.
// Starts its own ML service and backend on spare ports with a throwaway database.
//   node tests/test_api.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dir, venvPython } from '../scripts/common.mjs';

const require = createRequire(dir('backend', 'package.json'));
const { io } = require('socket.io-client');
const mongoose = require('mongoose');

const API = 'http://127.0.0.1:5057';
const KEY = 'test-device-key-0123456789';
const DB = 'mongodb://127.0.0.1:27017/vlsi_fault_test';
const env = { ...process.env, PORT: '5057', ML_PORT: '8057', ML_SERVICE_URL: 'http://127.0.0.1:8057', MONGODB_URI: DB, JWT_SECRET: 'x'.repeat(64), ESP32_API_KEY: KEY };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures += 1; };

await mongoose.connect(DB);
await mongoose.connection.dropDatabase();

const procs = [
  spawn(venvPython, ['app.py'], { cwd: dir('ml-service'), env, stdio: 'ignore' }),
  spawn(process.execPath, ['src/server.js'], { cwd: dir('backend'), env, stdio: ['ignore', 'ignore', 'inherit'] }),
];
let token = '';
async function call(path, { method = 'GET', body, headers = {}, raw } = {}) {
  const res = await fetch(API + path, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, data: raw || !text.startsWith('{') && !text.startsWith('[') ? text : JSON.parse(text) };
}
const post = (path, body, extra) => call(path, { method: 'POST', body: body ?? {}, ...extra });

try {
  for (let i = 0; ; i += 1) {
    try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* wait */ }
    if (i > 80) throw new Error('services did not start');
    await sleep(500);
  }
  const health = (await call('/api/health')).data;
  check(health.mongo && health.ml, 'health: MongoDB and ML service connected');

  // authentication
  check((await call('/api/live')).status === 401, 'protected route rejects anonymous request');
  check((await call('/api/auth/status')).data.needsSetup === true, 'first run asks for administrator setup');
  check((await post('/api/auth/setup', { username: 'admin', password: 'short' })).status === 400, 'weak password rejected');
  const setup = await post('/api/auth/setup', { username: 'admin', password: 'Test-pass-123' });
  check(setup.status === 201, 'administrator created');
  check((await post('/api/auth/setup', { username: 'x2', password: 'Test-pass-123' })).status === 409, 'second setup blocked');
  check((await post('/api/auth/login', { username: 'admin', password: 'wrong-pass-1' })).status === 401, 'wrong password rejected');
  check((await post('/api/auth/login', { username: { $ne: null }, password: 'Test-pass-123' })).status === 401, 'operator injection in login rejected');
  token = (await post('/api/auth/login', { username: 'admin', password: 'Test-pass-123' })).data.token;
  check(Boolean(token), 'login returns token');

  const names = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
  const wanted = ['users', 'sensor_readings', 'fault_events', 'predictions', 'devices', 'relay_logs', 'alerts', 'model_metrics', 'calibration', 'test_sessions', 'settings'];
  check(wanted.every((n) => names.includes(n)), 'all 11 collections exist');

  // real-time channel
  const events = { reading: 0, alert: 0, fault: 0, relay: 0, device: 0 };
  const socket = io(API, { auth: { token } });
  Object.keys(events).forEach((e) => socket.on(e, () => { events[e] += 1; }));
  await new Promise((res, rej) => { socket.on('connect', res); socket.on('connect_error', rej); });
  check(true, 'Socket.IO connects with token');
  await new Promise((res) => { const bad = io(API, { auth: { token: 'nope' }, reconnection: false }); bad.on('connect_error', () => { bad.close(); res(); check(true, 'Socket.IO rejects bad token'); }); });

  // eight simulation scenarios, each from a reset relay
  await call('/api/settings', { method: 'PUT', body: { simulationIntervalMs: 300 } });
  const critical = ['SHORT_CIRCUIT', 'OVER_CURRENT', 'OVER_TEMPERATURE', 'SENSOR_FAILURE'];
  for (const condition of ['HEALTHY', 'OPEN_CIRCUIT', 'SHORT_CIRCUIT', 'VOLTAGE_DROP', 'LOOSE_CONNECTION', 'OVER_CURRENT', 'OVER_TEMPERATURE', 'SENSOR_FAILURE']) {
    // A voltage drop near the supply tolerance can look healthy, so allow another draw.
    let status;
    let tries = 0;
    do {
      tries += 1;
      await post('/api/simulation/reset-relay');
      await post('/api/simulation/start', { condition });
      await sleep(2000);
      status = (await call('/api/simulation')).data;
      await post('/api/simulation/stop');
    } while (status.confirmed !== condition && tries < 3);
    const trips = critical.includes(condition);
    check(status.confirmed === condition && status.relayClosed === !trips, `simulation ${condition}: confirmed ${status.confirmed}, relay ${status.relayClosed ? 'closed' : 'open'}${tries > 1 ? ` (try ${tries})` : ''}`);
  }
  check(events.reading > 20 && events.alert > 0 && events.fault > 0 && events.relay > 0, `live events received ${JSON.stringify(events)}`);

  const self = (await post('/api/simulation/self-test')).data;
  check(self.length === 8, `self-test returned 8 results (${self.filter((r) => r.correct).length}/8 correct)`);

  // queries, filtering, pagination, export
  const page = (await call('/api/readings?mode=simulation&limit=5&page=2')).data;
  check(page.items.length === 5 && page.page === 2 && page.total > 10, 'pagination');
  const filtered = (await call('/api/faults?mode=simulation&fault=SHORT_CIRCUIT')).data;
  check(filtered.total >= 1 && filtered.items.every((f) => f.code === 'SHORT_CIRCUIT' && f.severity === 'critical' && f.solution), 'fault filter and details');
  check((await call('/api/faults?mode=simulation&severity=warning')).data.items.every((f) => f.severity === 'warning'), 'severity filter');
  check((await call('/api/faults?mode=simulation&search=loose')).data.total >= 1, 'search');
  check((await call('/api/faults?mode=simulation&search=(')).status === 200, 'search input is regex-escaped');
  check((await call('/api/readings?mode=simulation&from=2999-01-01')).data.total === 0, 'date filter');
  check((await call('/api/readings?mode=hardware')).data.total === 0, 'simulation records never appear as hardware');
  const csv = (await call('/api/export/faults?mode=simulation', { raw: true })).data;
  check(csv.startsWith('detectedAt,') && csv.split('\n').length > 3, 'CSV export');
  const report = (await call('/api/reports?mode=simulation')).data;
  check(report.stats.count > 20 && report.distribution.length >= 5 && report.daily.length >= 1 && report.trend.length > 1, 'reports aggregation');
  const live = (await call('/api/live?mode=simulation')).data;
  check(live.latest && live.history.length > 10 && live.totalFaults > 0, 'live snapshot');
  const ack = await post(`/api/alerts/${live.alerts[0]._id}/ack`);
  check(ack.data.acknowledged === true, 'alert acknowledgement');
  check((await post('/api/alerts-ack-all', { mode: 'simulation' })).status === 200, 'acknowledge all');

  // model information
  const metrics = (await call('/api/model/metrics')).data;
  check(metrics.metrics.models.random_forest.accuracy > 0.8 && metrics.metrics.data_type.startsWith('synthetic'), 'model metrics, labelled synthetic');
  check((await call('/api/model/info')).data.config.features.length === 18, 'model info');
  check((await post('/api/predict', { features: Array(18).fill(1) })).data.prediction.label !== undefined, 'predict endpoint');

  // ESP32 protocol (the test plays the device; this is NOT a hardware test)
  const features = [12, 0.03, 11.9, 12.1, 0.2, 0, 0.25, 0.01, 0.23, 0.27, 0.04, 0, 35, 0.2, 0, 48, 3, 7];
  const packet = { deviceId: 'esp32-test', bootId: 7, seq: 1, uptimeMs: 1000, voltage: 12, current: 0.25, temperature: 35, ambient: 28, prediction: 0, confidence: 0.98, confirmed: 0, ruleBased: false, relayClosed: true, latched: false, rssi: -50, ip: '192.168.1.50', features };
  const dev = { headers: { 'x-api-key': KEY } };
  check((await post('/api/device/telemetry', packet, { headers: { 'x-api-key': 'bad' } })).status === 401, 'wrong device key rejected');
  check((await post('/api/device/telemetry', { ...packet, features: [1] }, dev)).status === 400, 'malformed telemetry rejected');
  check((await post('/api/device/telemetry', packet, dev)).status === 201, 'telemetry stored');
  check((await post('/api/device/telemetry', packet, dev)).data.duplicate === true, 'retransmission ignored');
  const session = await post('/api/sessions', { deviceId: 'esp32-test', condition: 'OVER_CURRENT' });
  check(session.status === 201, 'hardware test session starts');
  await post('/api/device/telemetry', { ...packet, seq: 2, current: 1.1, prediction: 5, confirmed: 5, relayClosed: false, latched: true }, dev);
  await post(`/api/sessions/${session.data._id}/stop`);
  const hw = (await call('/api/live?mode=hardware')).data;
  check(hw.latest.relayClosed === false && hw.latest.confirmed === 'OVER_CURRENT' && hw.devices[0].online, 'relay state follows ESP32 report');
  check((await call('/api/relay?mode=hardware')).data.total === 1, 'relay log written');

  // calibration
  const cal = await post('/api/calibration/esp32-test', { channel: 'voltage', points: [{ measured: 5, reference: 5.1 }, { measured: 12, reference: 12.24 }] });
  check(cal.data.version === 1 && Math.abs(cal.data.vGain - 1.02) < 1e-6, 'two-point voltage calibration');
  check((await post('/api/calibration/esp32-test', { channel: 'voltage', points: [{ measured: 5, reference: 9 }, { measured: 12, reference: 20 }] })).status === 400, 'unsafe calibration rejected');
  const kv = (await call('/api/device/config?deviceId=esp32-test', { ...dev, raw: true })).data;
  check(kv.includes('version=1') && kv.includes('vGain=1.0'), 'device downloads calibration');
  check((await post('/api/calibration/esp32-test/reset')).data.vGain === 1, 'calibration reset');

  await call('/api/settings', { method: 'PUT', body: { offlineTimeoutSec: 3 } });
  await sleep(6000);
  check((await call('/api/devices')).data[0].online === false, 'silent ESP32 marked disconnected');

  // devices, users, settings, maintenance
  const added = await post('/api/devices', { deviceId: 'spare', name: 'Spare' });
  check(added.status === 201, 'device registered');
  check((await call(`/api/devices/${added.data._id}`, { method: 'PATCH', body: { name: 'Bench' } })).data.name === 'Bench', 'device renamed');
  check((await call(`/api/devices/${added.data._id}`, { method: 'DELETE' })).status === 200, 'device removed');
  const user = await post('/api/users', { username: 'op1', password: 'Operator-123' });
  check(user.status === 201, 'operator account created');
  check((await post('/api/users/password', { current: 'Test-pass-123', next: 'Test-pass-456' })).status === 200, 'password change');
  const adminToken = token;
  token = (await post('/api/auth/login', { username: 'op1', password: 'Operator-123' })).data.token;
  check((await post('/api/maintenance/clear', { mode: 'simulation' })).status === 403, 'operator cannot delete data');
  token = adminToken;
  check((await call(`/api/users/${user.data._id}`, { method: 'DELETE' })).status === 200, 'user removed');
  check((await call('/api/settings', { method: 'PUT', body: { retentionDays: 0 } })).status === 400, 'invalid setting rejected');
  check((await call('/api/system')).data.mongo.connected, 'system status');
  check((await post('/api/maintenance/clear', { mode: 'simulation' })).data.deleted > 0, 'clear simulation records');
  check((await call('/api/readings?mode=hardware')).data.total === 2, 'hardware records untouched by simulation clear');
  socket.close();
} catch (e) {
  check(false, `unexpected error: ${e.stack}`);
} finally {
  procs.forEach((p) => p.kill());
  await sleep(500);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
console.log(`\n${failures} failure(s)`);
process.exit(failures ? 1 : 0);
