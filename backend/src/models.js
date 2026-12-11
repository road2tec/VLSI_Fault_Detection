import mongoose from 'mongoose';
import { CLASSES } from './faults.js';

const { Schema } = mongoose;
const mode = { type: String, enum: ['simulation', 'hardware'], required: true };
const fault = { type: String, enum: CLASSES };
const opts = (collection) => ({ collection, timestamps: true, versionKey: false });
const model = (name, schema) => mongoose.model(name, schema);

export const User = model('User', new Schema({
  username: { type: String, required: true, unique: true, trim: true, minlength: 3, maxlength: 32, match: /^[A-Za-z0-9_.-]+$/ },
  passwordHash: { type: String, required: true },
  email: { type: String, trim: true, lowercase: true, maxlength: 120, match: /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/ },
  role: { type: String, enum: ['admin', 'operator'], default: 'operator' },
  lastLoginAt: Date,
}, opts('users')));

const readingSchema = new Schema({
  mode, deviceId: { type: String, required: true }, timestamp: { type: Date, required: true },
  voltage: { type: Number, required: true }, current: { type: Number, required: true },
  temperature: { type: Number, required: true }, ambient: Number,
  power: Number, resistance: Number, health: { type: Number, min: 0, max: 100 },
  features: { type: [Number], validate: (v) => v.length === 18 },
  predicted: fault, confidence: { type: Number, min: 0, max: 1 }, confirmed: fault,
  relayClosed: Boolean, latched: Boolean, ruleBased: Boolean,
  sessionId: Schema.Types.ObjectId, bootId: Number, seq: Number,
}, opts('sensor_readings'));
readingSchema.index({ mode: 1, timestamp: -1 });
readingSchema.index({ mode: 1, confirmed: 1, timestamp: -1 });
readingSchema.index({ deviceId: 1, bootId: 1, seq: 1 }, { unique: true, partialFilterExpression: { mode: 'hardware' } });
export const Reading = model('Reading', readingSchema);

const predictionSchema = new Schema({
  mode, deviceId: String, readingId: Schema.Types.ObjectId, timestamp: Date,
  predicted: fault, confidence: Number, source: { type: String, enum: ['server_model', 'esp32_model', 'validity_rule', 'protection_latch'] },
  hostPredicted: fault, hostConfidence: Number,
}, opts('predictions'));
predictionSchema.index({ mode: 1, timestamp: -1 });
export const Prediction = model('Prediction', predictionSchema);

const faultSchema = new Schema({
  mode, deviceId: String, code: { ...fault, required: true }, name: String, cause: String, solution: String,
  severity: { type: String, enum: ['warning', 'critical'] }, confidence: Number,
  detectedAt: { type: Date, required: true }, resolvedAt: Date, detectionMs: Number, relayTripped: Boolean,
}, opts('fault_events'));
faultSchema.index({ mode: 1, detectedAt: -1 });
faultSchema.index({ code: 1, detectedAt: -1 });
export const FaultEvent = model('FaultEvent', faultSchema);

const alertSchema = new Schema({
  mode, deviceId: String, level: { type: String, enum: ['warning', 'critical', 'info'] },
  title: String, message: String, acknowledged: { type: Boolean, default: false }, acknowledgedBy: String,
}, opts('alerts'));
alertSchema.index({ mode: 1, createdAt: -1 });
alertSchema.index({ acknowledged: 1, level: 1 });
export const Alert = model('Alert', alertSchema);

const relaySchema = new Schema({ mode, deviceId: String, closed: Boolean, reason: String, source: String }, opts('relay_logs'));
relaySchema.index({ mode: 1, createdAt: -1 });
export const RelayLog = model('RelayLog', relaySchema);

export const Device = model('Device', new Schema({
  deviceId: { type: String, required: true, unique: true, maxlength: 40 },
  name: { type: String, maxlength: 60 }, location: { type: String, maxlength: 80 },
  ip: String, rssi: Number, lastSeen: Date, online: Boolean, relayClosed: Boolean, latched: Boolean, confirmed: fault,
}, opts('devices')));

export const ModelMetric = model('ModelMetric', new Schema({
  version: { type: String, required: true, unique: true }, metadata: Object, metrics: Object,
}, { ...opts('model_metrics'), minimize: false }));

export const Calibration = model('Calibration', new Schema({
  deviceId: { type: String, required: true, unique: true }, version: { type: Number, default: 0 },
  vGain: { type: Number, default: 1, min: 0.8, max: 1.2 }, vOffset: { type: Number, default: 0, min: -1, max: 1 },
  iSens: { type: Number, default: 0.185, min: 0.15, max: 0.22 },
  tGain: { type: Number, default: 1, min: 0.8, max: 1.2 }, tOffset: { type: Number, default: 0, min: -10, max: 10 },
  history: [{ at: Date, by: String, channel: String, points: [{ _id: false, measured: Number, reference: Number }] }],
}, opts('calibration')));

const sessionSchema = new Schema({
  mode, deviceId: String, condition: { ...fault, required: true }, startedAt: Date, endedAt: Date,
  windows: { type: Number, default: 0 }, correct: { type: Number, default: 0 }, detectionMs: Number, note: String,
}, opts('test_sessions'));
sessionSchema.index({ mode: 1, startedAt: -1 });
export const TestSession = model('TestSession', sessionSchema);

export const Setting = model('Setting', new Schema({
  key: { type: String, unique: true, default: 'app' },
  simulationIntervalMs: { type: Number, default: 800, min: 300, max: 5000 },
  offlineTimeoutSec: { type: Number, default: 6, min: 3, max: 120 },
  retentionDays: { type: Number, default: 30, min: 1, max: 3650 },
}, opts('settings')));

export const ALL_MODELS = [User, Reading, Prediction, FaultEvent, Alert, RelayLog, Device, ModelMetric, Calibration, TestSession, Setting];

export async function initDatabase() {
  for (const m of ALL_MODELS) {
    await m.createCollection().catch((e) => { if (e.codeName !== 'NamespaceExists') throw e; });
    await m.createIndexes();
  }
  await Setting.updateOne({ key: 'app' }, { $setOnInsert: { key: 'app' } }, { upsert: true });
}
