// Turns one classified window into stored records, events, alerts and live updates.
import { Alert, Device, FaultEvent, Prediction, Reading, RelayLog, TestSession } from './models.js';
import { FAULTS, healthScore } from './faults.js';

let io = { emit: () => {} };
export const setIo = (server) => { io = server; };
export const emit = (event, data) => io.emit(event, data);

const streams = new Map(); // "mode:device" -> last confirmed state

async function streamState(mode, deviceId) {
  const key = `${mode}:${deviceId}`;
  if (!streams.has(key)) {
    const last = await Reading.findOne({ mode, deviceId }).sort({ timestamp: -1 }).lean();
    streams.set(key, { confirmed: last?.confirmed ?? 'HEALTHY', relayClosed: last?.relayClosed ?? true });
  }
  return streams.get(key);
}
export const forgetStreams = () => streams.clear();

export async function raiseAlert(mode, deviceId, level, title, message) {
  const alert = await Alert.create({ mode, deviceId, level, title, message });
  emit('alert', alert.toObject());
}

/** r: {mode, deviceId, features, predicted, confidence, confirmed, relayClosed, latched, ruleBased, source, ...} */
export async function processReading(r) {
  const timestamp = r.timestamp ?? new Date();
  const power = r.voltage * r.current;
  const resistance = r.current > 0.02 ? r.voltage / r.current : null;
  const shown = r.latched ? r.confirmed : r.predicted;
  const health = healthScore(shown, r.latched ? 1 : r.confidence);
  const state = await streamState(r.mode, r.deviceId);

  const reading = (await Reading.create({ ...r, timestamp, power, resistance, health })).toObject();
  await Prediction.create({
    mode: r.mode, deviceId: r.deviceId, readingId: reading._id, timestamp, predicted: r.predicted,
    confidence: r.confidence, source: r.source, hostPredicted: r.hostPredicted, hostConfidence: r.hostConfidence,
  });

  if (state.relayClosed !== r.relayClosed) {
    const reason = r.relayClosed ? 'Manual reset' : `Tripped: ${FAULTS[r.confirmed].name}`;
    const log = await RelayLog.create({ mode: r.mode, deviceId: r.deviceId, closed: r.relayClosed, reason, source: r.mode === 'hardware' ? 'esp32' : 'simulator' });
    emit('relay', log.toObject());
  }

  if (state.confirmed !== r.confirmed) {
    await FaultEvent.updateMany({ mode: r.mode, deviceId: r.deviceId, resolvedAt: null }, { resolvedAt: timestamp });
    if (r.confirmed !== 'HEALTHY') {
      const f = FAULTS[r.confirmed];
      const event = await FaultEvent.create({
        mode: r.mode, deviceId: r.deviceId, code: r.confirmed, name: f.name, cause: f.cause, solution: f.solution,
        severity: f.severity, confidence: r.confidence, detectedAt: timestamp, detectionMs: r.detectionMs, relayTripped: !r.relayClosed,
      });
      emit('fault', event.toObject());
      await raiseAlert(r.mode, r.deviceId, f.severity, `${f.name} detected`,
        `${f.solution}${r.relayClosed ? '' : ' Relay has disconnected the load.'}`);
    }
  }
  state.confirmed = r.confirmed;
  state.relayClosed = r.relayClosed;

  if (r.sessionId && !r.latched) {
    await TestSession.updateOne({ _id: r.sessionId }, { $inc: { windows: 1, correct: r.predicted === r.sessionCondition ? 1 : 0 } });
  }
  emit('reading', reading);
  return reading;
}

export async function checkDevices(timeoutSec) {
  const cutoff = new Date(Date.now() - timeoutSec * 1000);
  for (const d of await Device.find({ online: true, lastSeen: { $lt: cutoff } })) {
    d.online = false;
    await d.save();
    emit('device', d.toObject());
    await raiseAlert('hardware', d.deviceId, 'warning', 'ESP32 disconnected', `No data from ${d.deviceId} for ${timeoutSec} s.`);
  }
}
