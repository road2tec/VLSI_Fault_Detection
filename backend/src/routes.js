import os from 'node:os';
import mongoose from 'mongoose';
import { Router } from 'express';
import { Alert, Calibration, Device, FaultEvent, ModelMetric, Prediction, Reading, RelayLog, Setting, TestSession } from './models.js';
import { CLASSES, FAULTS } from './faults.js';
import { config } from './config.js';
import { ml } from './ml.js';
import { mailFault } from './mail.js';
import { authRouter, httpError, requireAdmin, requireDevice, requireUser, userRouter } from './auth.js';
import { emit, forgetStreams, processReading, raiseAlert } from './engine.js';
import { SIM_DEVICE, resetSimRelay, simStatus, startSimulation, stopSimulation } from './simulation.js';

export const api = Router();

// ------------------------------------------------------------------ public
api.get('/health', async (_req, res) => {
  let mlOk = false;
  try { await ml('/health'); mlOk = true; } catch { /* reported below */ }
  const mongoOk = mongoose.connection.readyState === 1;
  res.status(mongoOk && mlOk ? 200 : 503).json({ api: true, mongo: mongoOk, ml: mlOk, uptime: Math.round(process.uptime()) });
});
api.use('/auth', authRouter);

// ------------------------------------------------------------------ ESP32
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const deviceIdOk = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(id);
const classIdx = (v) => Number.isInteger(v) && v >= 0 && v < 8;

api.post('/device/telemetry', requireDevice, async (req, res) => {
  const b = req.body || {};
  const ok = deviceIdOk(b.deviceId) && b.deviceId !== SIM_DEVICE && num(b.voltage, -50, 50) && num(b.current, -200, 200)
    && num(b.temperature, -60, 200) && classIdx(b.prediction) && classIdx(b.confirmed) && num(b.confidence, 0, 1)
    && Array.isArray(b.features) && b.features.length === 18 && b.features.every((x) => num(x, -1e6, 1e6))
    && num(b.bootId, 0, 2 ** 32) && num(b.seq, 0, 2 ** 32) && typeof b.relayClosed === 'boolean' && typeof b.latched === 'boolean';
  if (!ok) throw httpError(400, 'Invalid telemetry record');

  const before = await Device.findOne({ deviceId: b.deviceId });
  const device = await Device.findOneAndUpdate({ deviceId: b.deviceId }, {
    $set: {
      lastSeen: new Date(), online: true, ip: String(b.ip || '').slice(0, 45), rssi: Number(b.rssi) || 0,
      relayClosed: b.relayClosed, latched: b.latched, confirmed: CLASSES[b.confirmed],
    },
    $setOnInsert: { name: b.deviceId },
  }, { upsert: true, new: true });
  emit('device', device.toObject());
  if (!before?.online) await raiseAlert('hardware', b.deviceId, 'info', 'ESP32 connected', `${b.deviceId} is reporting from ${device.ip}.`);

  const calibration = await Calibration.findOne({ deviceId: b.deviceId }).lean();
  const reply = { ok: true, calibrationVersion: calibration?.version ?? 0 };
  if (await Reading.exists({ mode: 'hardware', deviceId: b.deviceId, bootId: b.bootId, seq: b.seq })) {
    return res.json({ ...reply, duplicate: true });
  }

  // Second opinion from the server model; the ESP32 verdict stays authoritative.
  let host;
  if (!b.latched && !b.ruleBased) {
    try { host = (await ml('/predict', { features: b.features })).prediction; } catch { /* optional */ }
  }
  const session = await TestSession.findOne({ mode: 'hardware', deviceId: b.deviceId, endedAt: null });
  await processReading({
    mode: 'hardware', deviceId: b.deviceId, voltage: b.voltage, current: b.current, temperature: b.temperature,
    ambient: b.ambient, features: b.features, predicted: CLASSES[b.prediction], confidence: b.confidence,
    confirmed: CLASSES[b.confirmed], relayClosed: b.relayClosed, latched: b.latched, ruleBased: Boolean(b.ruleBased),
    source: b.latched ? 'protection_latch' : b.ruleBased ? 'validity_rule' : 'esp32_model',
    hostPredicted: host?.label, hostConfidence: host?.confidence, bootId: b.bootId, seq: b.seq,
    sessionId: session?._id, sessionCondition: session?.condition,
  });
  res.status(201).json(reply);
});

api.get('/device/config', requireDevice, async (req, res) => {
  const deviceId = String(req.query.deviceId || '');
  if (!deviceIdOk(deviceId)) throw httpError(400, 'deviceId required');
  const c = (await Calibration.findOne({ deviceId })) ?? new Calibration({ deviceId });
  res.type('text/plain').send(['version', 'vGain', 'vOffset', 'iSens', 'tGain', 'tOffset'].map((k) => `${k}=${c[k]}`).join('\n') + '\n');
});

// Switch demo: the ESP32's push-button and toggle choose a SIMULATED scenario and its
// relay follows the simulated protection. No sensor data is involved. Acts only when
// the switches change, so the Fault Simulation Lab page keeps working as well.
let switchChoice = null;
api.post('/device/switch', requireDevice, async (req, res) => {
  const { condition, reset } = req.body || {};
  if (!classIdx(condition)) throw httpError(400, 'Invalid condition');
  const wanted = CLASSES[condition];
  if (reset === true) resetSimRelay();
  if (wanted !== switchChoice || !simStatus().running) {
    // A newly selected fault starts from a closed relay; returning to healthy
    // keeps a trip latched until the button is held.
    if (wanted !== 'HEALTHY') resetSimRelay();
    await startSimulation(wanted);
    switchChoice = wanted;
  }
  // List the board on the Devices page under its own ID, so it is never mistaken for
  // a sensor node: this one reports switches only.
  const { relayClosed, latched, confirmed } = simStatus();
  const device = await Device.findOneAndUpdate({ deviceId: 'esp32-switch' }, {
    $set: { lastSeen: new Date(), online: true, ip: (req.socket.remoteAddress || '').replace('::ffff:', ''), relayClosed, latched, confirmed },
    $setOnInsert: { name: 'ESP32 switch demo (simulated data)' },
  }, { upsert: true, new: true });
  emit('device', device.toObject());
  res.json(simStatus());
});

// Live circuit test: real line states from the ESP32, judged by fixed rules on the board.
const lines = { latest: null, seen: 0, events: [] };
const LINE_STATES = ['HEALTHY', 'OPEN_CIRCUIT', 'LOOSE_CONNECTION', 'SHORT_CIRCUIT', 'SENSOR_FAILURE'];
api.post('/device/lines', requireDevice, async (req, res) => {
  const b = req.body || {};
  if (!LINE_STATES.includes(b.state) || !num(b.sensorMv, 0, 5000)) throw httpError(400, 'Invalid line report');
  const latest = { state: b.state, lineOk: b.lineOk === true, shorted: b.shorted === true, sensorMv: b.sensorMv, relayClosed: b.relayClosed === true };
  const changed = lines.latest?.state !== latest.state;
  Object.assign(lines, { latest, seen: Date.now() });
  const device = await Device.findOneAndUpdate({ deviceId: 'esp32-lines' }, {
    $set: { lastSeen: new Date(), online: true, ip: (req.socket.remoteAddress || '').replace('::ffff:', ''), relayClosed: latest.relayClosed, confirmed: latest.state },
    $setOnInsert: { name: 'ESP32 live circuit test' },
  }, { upsert: true, new: true });
  emit('device', device.toObject());
  if (changed) {
    lines.events = [{ at: Date.now(), state: latest.state }, ...lines.events].slice(0, 10);
    if (latest.state !== 'HEALTHY') {
      const f = FAULTS[latest.state];
      await raiseAlert('hardware', 'esp32-lines', f.severity, f.name, 'Detected on the live test circuit by a fixed rule.');
      mailFault(latest.state);
    }
  }
  res.json({ ok: true });
});

// ------------------------------------------------------------------ signed-in users
api.use(requireUser);
api.use('/users', userRouter);
api.get('/lines', (_req, res) => res.json({ latest: lines.latest, online: Date.now() - lines.seen < 4000, events: lines.events }));

const modeOf = (q) => (q.mode === 'hardware' ? 'hardware' : 'simulation');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const parseDate = (value, endOfDay) => {
  if (!value) return null;
  const s = String(value);
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T${endOfDay ? '23:59:59.999' : '00:00:00'}` : s);
  if (Number.isNaN(d.getTime())) throw httpError(400, 'Invalid date');
  return d;
};

function filterFor(q, timeField, faultField) {
  const filter = { mode: modeOf(q) };
  const from = parseDate(q.from, false);
  const to = parseDate(q.to, true);
  if (from || to) filter[timeField] = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  if (q.deviceId) filter.deviceId = String(q.deviceId);
  if (faultField && CLASSES.includes(q.fault)) filter[faultField] = q.fault;
  return filter;
}

const COLLECTIONS = {
  readings: { model: Reading, time: 'timestamp', fault: 'confirmed', search: ['deviceId', 'predicted', 'confirmed'], columns: ['timestamp', 'mode', 'deviceId', 'voltage', 'current', 'temperature', 'power', 'resistance', 'health', 'predicted', 'confidence', 'confirmed', 'relayClosed'] },
  faults: { model: FaultEvent, time: 'detectedAt', fault: 'code', severity: 'severity', search: ['name', 'cause', 'solution', 'deviceId'], columns: ['detectedAt', 'resolvedAt', 'mode', 'deviceId', 'name', 'severity', 'confidence', 'detectionMs', 'relayTripped', 'cause', 'solution'] },
  alerts: { model: Alert, time: 'createdAt', severity: 'level', search: ['title', 'message', 'deviceId'], columns: ['createdAt', 'mode', 'deviceId', 'level', 'title', 'message', 'acknowledged', 'acknowledgedBy'] },
  relay: { model: RelayLog, time: 'createdAt', search: ['reason', 'deviceId'], columns: ['createdAt', 'mode', 'deviceId', 'closed', 'reason', 'source'] },
  predictions: { model: Prediction, time: 'timestamp', fault: 'predicted', search: ['predicted', 'source'], columns: ['timestamp', 'mode', 'deviceId', 'predicted', 'confidence', 'source', 'hostPredicted', 'hostConfidence'] },
};

function queryFor(name, q) {
  const spec = COLLECTIONS[name];
  if (!spec) throw httpError(404, 'Unknown collection');
  const filter = filterFor(q, spec.time, spec.fault);
  if (spec.severity && ['warning', 'critical', 'info'].includes(q.severity)) filter[spec.severity] = q.severity;
  const search = String(q.search || '').trim().slice(0, 60);
  if (search) filter.$or = spec.search.map((f) => ({ [f]: { $regex: escapeRegex(search), $options: 'i' } }));
  return { spec, filter };
}

for (const name of Object.keys(COLLECTIONS)) {
  api.get(`/${name}`, async (req, res) => {
    const { spec, filter } = queryFor(name, req.query);
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const limit = Math.min(500, Math.max(1, Math.floor(Number(req.query.limit)) || 20));
    const [items, total] = await Promise.all([
      spec.model.find(filter).sort({ [spec.time]: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      spec.model.countDocuments(filter),
    ]);
    res.json({ items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
  });
}

const csvCell = (v) => {
  if (v === undefined || v === null) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`; // spreadsheet formula guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

api.get('/export/:name', async (req, res) => {
  const { spec, filter } = queryFor(req.params.name, req.query);
  res.type('text/csv').attachment(`${req.params.name}_${modeOf(req.query)}.csv`);
  res.write(`${spec.columns.join(',')}\n`);
  for await (const doc of spec.model.find(filter).sort({ [spec.time]: -1 }).limit(100_000).lean().cursor()) {
    res.write(`${spec.columns.map((c) => csvCell(doc[c])).join(',')}\n`);
  }
  res.end();
});

api.get('/live', async (req, res) => {
  const mode = modeOf(req.query);
  const latest = await Reading.findOne({ mode }).sort({ timestamp: -1 }).lean();
  const scope = latest ? { mode, deviceId: latest.deviceId } : { mode };
  const [history, devices, totalFaults, criticalAlerts, alerts] = await Promise.all([
    Reading.find(scope).sort({ timestamp: -1 }).limit(120).select('-features').lean(),
    Device.find().lean(),
    FaultEvent.countDocuments({ mode }),
    Alert.countDocuments({ mode, level: 'critical', acknowledged: false }),
    Alert.find({ mode, acknowledged: false }).sort({ createdAt: -1 }).limit(8).lean(),
  ]);
  res.json({
    mode, latest, history: history.reverse(), devices, totalFaults, criticalAlerts, alerts,
    simulation: simStatus(), mongo: mongoose.connection.readyState === 1, faultCatalogue: FAULTS,
  });
});

api.post('/alerts/:id/ack', async (req, res) => {
  const alert = await Alert.findByIdAndUpdate(req.params.id, { acknowledged: true, acknowledgedBy: req.user.username }, { new: true });
  if (!alert) throw httpError(404, 'Alert not found');
  emit('alert_ack', { _id: alert._id });
  res.json(alert);
});

api.post('/alerts-ack-all', async (req, res) => {
  const r = await Alert.updateMany({ mode: modeOf(req.body || {}), acknowledged: false }, { acknowledged: true, acknowledgedBy: req.user.username });
  emit('alert_ack', {});
  res.json({ updated: r.modifiedCount });
});

// ------------------------------------------------------------------ simulation
api.get('/simulation', (_req, res) => res.json(simStatus()));
api.post('/simulation/start', async (req, res) => res.json(await startSimulation(String(req.body?.condition || ''))));
api.post('/simulation/stop', async (_req, res) => res.json(await stopSimulation()));
api.post('/simulation/reset-relay', (_req, res) => res.json(resetSimRelay()));

// One window of every condition through the model, saved as test sessions.
api.post('/simulation/self-test', async (_req, res) => {
  const results = [];
  for (const condition of CLASSES) {
    const out = await ml('/simulate', { condition, seed: Math.floor(Math.random() * 2 ** 31), offset: 0 });
    const correct = out.prediction.label === condition;
    await TestSession.create({ mode: 'simulation', deviceId: SIM_DEVICE, condition, startedAt: new Date(), endedAt: new Date(), windows: 1, correct: correct ? 1 : 0, note: 'self-test' });
    results.push({ condition, predicted: out.prediction.label, confidence: out.prediction.confidence, source: out.prediction.source, correct });
  }
  res.json(results);
});

// ------------------------------------------------------------------ models
api.post('/predict', async (req, res) => res.json(await ml('/predict', req.body || {})));
api.get('/model/info', async (_req, res) => res.json(await ml('/model/info')));
api.get('/model/metrics', async (_req, res) => {
  const latest = await ModelMetric.findOne().sort({ updatedAt: -1 }).lean();
  if (latest) return res.json(latest);
  const [info, metrics] = await Promise.all([ml('/model/info'), ml('/model/metrics')]);
  res.json({ version: info.metadata.version, metadata: info.metadata, metrics });
});

// ------------------------------------------------------------------ test sessions
api.get('/sessions', async (req, res) => res.json(await TestSession.find({ mode: modeOf(req.query) }).sort({ startedAt: -1 }).limit(50).lean()));

api.post('/sessions', async (req, res) => {
  const { deviceId, condition, note } = req.body || {};
  if (!CLASSES.includes(condition)) throw httpError(400, 'Choose the condition you are injecting');
  const device = await Device.findOne({ deviceId: String(deviceId || '') });
  if (!device?.online) throw httpError(409, 'The ESP32 must be connected to record a hardware test');
  await TestSession.updateMany({ mode: 'hardware', deviceId: device.deviceId, endedAt: null }, { endedAt: new Date() });
  res.status(201).json(await TestSession.create({ mode: 'hardware', deviceId: device.deviceId, condition, startedAt: new Date(), note: String(note || '').slice(0, 120) }));
});

api.post('/sessions/:id/stop', async (req, res) => {
  const s = await TestSession.findByIdAndUpdate(req.params.id, { endedAt: new Date() }, { new: true });
  if (!s) throw httpError(404, 'Session not found');
  res.json(s);
});

// ------------------------------------------------------------------ devices
api.get('/devices', async (_req, res) => res.json(await Device.find().sort({ lastSeen: -1 }).lean()));

api.post('/devices', async (req, res) => {
  const { deviceId, name, location } = req.body || {};
  if (!deviceIdOk(deviceId) || deviceId === SIM_DEVICE) throw httpError(400, 'Device ID: letters, digits, - and _ only');
  if (await Device.exists({ deviceId })) throw httpError(409, 'Device already registered');
  res.status(201).json(await Device.create({ deviceId, name: name || deviceId, location, online: false }));
});

api.patch('/devices/:id', async (req, res) => {
  const set = {};
  for (const k of ['name', 'location']) if (typeof req.body?.[k] === 'string') set[k] = req.body[k];
  const d = await Device.findByIdAndUpdate(req.params.id, set, { new: true, runValidators: true });
  if (!d) throw httpError(404, 'Device not found');
  res.json(d);
});

api.delete('/devices/:id', requireAdmin, async (req, res) => {
  await Device.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

api.get('/connection-info', (_req, res) => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);
  res.json({ addresses, port: config.port });
});

api.get('/device-key', requireAdmin, (_req, res) => res.json({ key: config.deviceKey }));

// ------------------------------------------------------------------ calibration
const calibrationOf = async (deviceId) => {
  if (!deviceIdOk(deviceId)) throw httpError(400, 'Choose a device');
  return (await Calibration.findOne({ deviceId })) ?? new Calibration({ deviceId });
};

api.get('/calibration/:deviceId', async (req, res) => res.json(await calibrationOf(req.params.deviceId)));

function linearFit(points) {
  if (points.length === 1) return [1, points[0].reference - points[0].measured];
  const mx = points.reduce((a, p) => a + p.measured, 0) / points.length;
  const my = points.reduce((a, p) => a + p.reference, 0) / points.length;
  const den = points.reduce((a, p) => a + (p.measured - mx) ** 2, 0);
  if (den < 1e-6) throw httpError(400, 'Use clearly different measurement points');
  const slope = points.reduce((a, p) => a + (p.measured - mx) * (p.reference - my), 0) / den;
  return [slope, my - slope * mx];
}

api.post('/calibration/:deviceId', async (req, res) => {
  const c = await calibrationOf(req.params.deviceId);
  const channel = req.body?.channel;
  const points = (Array.isArray(req.body?.points) ? req.body.points : []).slice(0, 20)
    .filter((p) => p && p.measured !== '' && p.reference !== '')
    .map((p) => ({ measured: Number(p.measured), reference: Number(p.reference) }))
    .filter((p) => Number.isFinite(p.measured) && Number.isFinite(p.reference));
  if (!points.length) throw httpError(400, 'Enter at least one measured/reference pair');
  if (channel === 'voltage' || channel === 'temperature') {
    const [a, b] = linearFit(points);
    const [g, o] = channel === 'voltage' ? ['vGain', 'vOffset'] : ['tGain', 'tOffset'];
    c[o] = a * c[o] + b;
    c[g] *= a;
  } else if (channel === 'current') {
    if (points.some((p) => p.reference < 0.1 || p.measured < 0.1)) throw httpError(400, 'Current points must be at least 0.1 A');
    c.iSens *= points.reduce((a, p) => a + p.measured / p.reference, 0) / points.length;
  } else {
    throw httpError(400, 'Unknown channel');
  }
  c.version += 1;
  c.history.push({ at: new Date(), by: req.user.username, channel, points });
  if (c.history.length > 30) c.history.shift();
  if (c.validateSync()) throw httpError(400, 'Result is outside safe limits. Check wiring and reference readings.');
  await c.save();
  res.json(c);
});

api.post('/calibration/:deviceId/reset', async (req, res) => {
  const c = await calibrationOf(req.params.deviceId);
  Object.assign(c, { vGain: 1, vOffset: 0, iSens: 0.185, tGain: 1, tOffset: 0 });
  c.version += 1;
  await c.save();
  res.json(c);
});

// ------------------------------------------------------------------ reports
api.get('/reports', async (req, res) => {
  const readingFilter = filterFor(req.query, 'timestamp', 'confirmed');
  const faultFilter = filterFor(req.query, 'detectedAt', 'code');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [stats, distribution, daily, confidence, trend] = await Promise.all([
    Reading.aggregate([{ $match: readingFilter }, { $group: {
      _id: null, count: { $sum: 1 }, health: { $avg: '$health' },
      vAvg: { $avg: '$voltage' }, vMin: { $min: '$voltage' }, vMax: { $max: '$voltage' },
      iAvg: { $avg: '$current' }, iMin: { $min: '$current' }, iMax: { $max: '$current' },
      tAvg: { $avg: '$temperature' }, tMin: { $min: '$temperature' }, tMax: { $max: '$temperature' },
    } }]),
    FaultEvent.aggregate([{ $match: faultFilter }, { $group: { _id: '$code', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    FaultEvent.aggregate([{ $match: faultFilter }, { $group: {
      _id: { $dateToString: { format: '%Y-%m-%d', date: '$detectedAt', timezone: tz } },
      total: { $sum: 1 }, critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
    } }, { $sort: { _id: 1 } }]),
    Reading.aggregate([{ $match: readingFilter }, { $group: { _id: '$predicted', confidence: { $avg: '$confidence' }, count: { $sum: 1 } } }]),
    Reading.aggregate([{ $match: readingFilter },
      { $bucketAuto: { groupBy: '$timestamp', buckets: 60, output: { health: { $avg: '$health' }, confidence: { $avg: '$confidence' } } } }],
    { allowDiskUse: true }),
  ]);
  res.json({
    stats: stats[0] ?? null,
    distribution: distribution.map((d) => ({ code: d._id, name: FAULTS[d._id].name, count: d.count })),
    daily: daily.map((d) => ({ day: d._id, total: d.total, critical: d.critical })),
    confidence: confidence.map((c) => ({ code: c._id, name: FAULTS[c._id].name, confidence: c.confidence, count: c.count })),
    trend: trend.map((t) => ({ time: t._id.min, health: t.health, confidence: t.confidence })),
  });
});

// ------------------------------------------------------------------ settings & system
api.get('/settings', async (_req, res) => res.json(await Setting.findOne({ key: 'app' }).lean()));

api.put('/settings', requireAdmin, async (req, res) => {
  const set = {};
  for (const k of ['simulationIntervalMs', 'offlineTimeoutSec', 'retentionDays']) if (req.body?.[k] !== undefined) set[k] = Number(req.body[k]);
  res.json(await Setting.findOneAndUpdate({ key: 'app' }, set, { new: true, runValidators: true }).lean());
});

api.post('/maintenance/clear', requireAdmin, async (req, res) => {
  const mode = req.body?.mode;
  if (!['simulation', 'hardware'].includes(mode)) throw httpError(400, 'Choose which records to clear');
  if (mode === 'simulation') {
    await stopSimulation();
    resetSimRelay();
  }
  const models = [Reading, Prediction, FaultEvent, Alert, RelayLog, TestSession];
  const counts = await Promise.all(models.map((m) => m.deleteMany({ mode })));
  forgetStreams();
  res.json({ deleted: counts.reduce((a, c) => a + c.deletedCount, 0) });
});

api.get('/system', async (_req, res) => {
  let mlStatus = null;
  try { mlStatus = await ml('/health'); } catch { /* shown as offline */ }
  const counts = {};
  for (const m of Object.values(mongoose.models)) counts[m.collection.name] = await m.estimatedDocumentCount();
  res.json({ mongo: { connected: mongoose.connection.readyState === 1, database: mongoose.connection.name, host: mongoose.connection.host }, ml: mlStatus, collections: counts });
});
