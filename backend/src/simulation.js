// Simulation Mode: signals and classification come from the ML service; this
// module only mirrors the firmware's confirmation counter and relay latch.
import { Setting, TestSession } from './models.js';
import { CLASSES, isCritical } from './faults.js';
import { ml } from './ml.js';
import { emit, processReading } from './engine.js';

export const SIM_DEVICE = 'sim-01';
const CONFIRM = 3;
const INSTANT_TRIP_AMPS = 1.35;

const sim = { running: false, condition: 'HEALTHY', seed: 1, offset: 0, session: null, timer: null, startedAt: 0, generation: 0 };
const guard = { last: null, run: 0, confirmed: 'HEALTHY', latched: false };

export const simStatus = () => ({
  running: sim.running, condition: sim.condition, latched: guard.latched, confirmed: guard.confirmed,
  relayClosed: !guard.latched, sessionId: sim.session?._id ?? null,
});

const endSession = async () => {
  if (sim.session) await TestSession.updateOne({ _id: sim.session._id }, { endedAt: new Date() });
  sim.session = null;
};

async function tick(generation) {
  const out = await ml('/simulate', { condition: sim.condition, seed: sim.seed, offset: sim.offset, relayOpen: guard.latched });
  if (generation !== sim.generation) return;
  sim.offset += 50;
  const { features, prediction, ambient, samples } = out;
  const [voltage, current, temperature] = [features[0], features[6], features[12]];

  let predicted = prediction.label;
  let { confidence } = prediction;
  let source = prediction.source === 'validity_rule' ? 'validity_rule' : 'server_model';
  const before = `${guard.confirmed}:${guard.latched}`;

  if (guard.latched) {
    predicted = guard.confirmed;
    confidence = 1;
    source = 'protection_latch';
  } else {
    guard.run = predicted === guard.last ? guard.run + 1 : 1;
    guard.last = predicted;
    const tail = samples.current.slice(-5).reduce((a, b) => a + b, 0) / 5;
    if (tail > INSTANT_TRIP_AMPS && tail <= 3.5) {
      guard.confirmed = voltage < 6 ? 'SHORT_CIRCUIT' : 'OVER_CURRENT';
      guard.latched = true;
    } else if (guard.run >= CONFIRM) {
      guard.confirmed = predicted;
      guard.latched = isCritical(predicted);
    }
  }

  // Tell open pages as soon as the confirmed state or the latch changes.
  if (before !== `${guard.confirmed}:${guard.latched}`) emit('simulation', simStatus());

  let detectionMs;
  if (sim.session && !sim.session.detected && guard.confirmed === sim.condition) {
    sim.session.detected = true;
    detectionMs = Date.now() - sim.startedAt;
    await TestSession.updateOne({ _id: sim.session._id }, { detectionMs });
  }

  await processReading({
    mode: 'simulation', deviceId: SIM_DEVICE, voltage, current, temperature, ambient, features,
    predicted, confidence, confirmed: guard.confirmed, relayClosed: !guard.latched, latched: guard.latched,
    ruleBased: source !== 'server_model', source, detectionMs,
    sessionId: sim.session?._id, sessionCondition: sim.condition,
  });
}

async function loop(generation) {
  if (!sim.running || generation !== sim.generation) return;
  try {
    await tick(generation);
  } catch (e) {
    emit('simulation_error', { message: e.message });
  }
  if (!sim.running || generation !== sim.generation) return;
  const settings = await Setting.findOne({ key: 'app' }).lean();
  sim.timer = setTimeout(() => loop(generation), settings?.simulationIntervalMs ?? 800);
}

export async function startSimulation(condition) {
  if (!CLASSES.includes(condition)) throw Object.assign(new Error('Unknown condition'), { status: 400 });
  await ml('/health');
  clearTimeout(sim.timer);
  sim.generation += 1;
  await endSession();
  Object.assign(sim, { running: true, condition, seed: Math.floor(Math.random() * 2 ** 31), offset: 0, startedAt: Date.now() });
  const doc = await TestSession.create({ mode: 'simulation', deviceId: SIM_DEVICE, condition, startedAt: new Date() });
  sim.session = { _id: doc._id, detected: false };
  emit('simulation', simStatus());
  loop(sim.generation);
  return simStatus();
}

export async function stopSimulation() {
  sim.running = false;
  sim.generation += 1;
  clearTimeout(sim.timer);
  await endSession();
  emit('simulation', simStatus());
  return simStatus();
}

export function resetSimRelay() {
  if (!guard.latched) return simStatus();
  Object.assign(guard, { last: null, run: 0, confirmed: 'HEALTHY', latched: false });
  sim.startedAt = Date.now();
  emit('simulation', simStatus());
  return simStatus();
}
