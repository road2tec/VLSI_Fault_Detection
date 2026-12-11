import dgram from 'node:dgram';
import http from 'node:http';
import os from 'node:os';
import cors from 'cors';
import express from 'express';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { assertSecrets, config } from './config.js';
import { initDatabase, ModelMetric, Prediction, Reading, Setting } from './models.js';
import { api } from './routes.js';
import { verifyToken } from './auth.js';
import { checkDevices, setIo } from './engine.js';
import { ml } from './ml.js';

assertSecrets();
const localOrigins = [config.frontendUrl, config.frontendUrl.replace('localhost', '127.0.0.1')];
// Also allow the website opened by one of this PC's own IP addresses (phone on the same network).
// Looked up per request, so a new IP from the router needs no restart.
const origins = (origin, done) => {
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n.family === 'IPv4')
    .map((n) => config.frontendUrl.replace('localhost', n.address));
  done(null, !origin || localOrigins.includes(origin) || lan.includes(origin));
};

const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: origins }));
app.use(express.json({ limit: '64kb' }));
app.use((_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use('/api', api);
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  const status = err.status ?? (['ValidationError', 'CastError'].includes(err.name) ? 400 : 500);
  if (status >= 500) console.error(err.message);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: origins } });
io.use((socket, next) => {
  try { verifyToken(socket.handshake.auth?.token); next(); } catch { next(new Error('unauthorized')); }
});
setIo(io);

mongoose.connection.on('disconnected', () => io.emit('system', { mongo: false }));
mongoose.connection.on('reconnected', () => io.emit('system', { mongo: true }));

async function syncModelMetrics() {
  try {
    const [info, metrics] = await Promise.all([ml('/model/info'), ml('/model/metrics')]);
    await ModelMetric.updateOne({ version: info.metadata.version }, { metadata: info.metadata, metrics }, { upsert: true });
  } catch {
    setTimeout(syncModelMetrics, 3000);
  }
}

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  await initDatabase();
} catch (e) {
  console.error('Cannot connect to MongoDB:', e.message);
  process.exit(1);
}

setInterval(async () => {
  try {
    const s = await Setting.findOne({ key: 'app' }).lean();
    await checkDevices(s?.offlineTimeoutSec ?? 6);
  } catch { /* database temporarily unavailable */ }
}, 2000);

setInterval(async () => {
  try {
    const s = await Setting.findOne({ key: 'app' }).lean();
    const cutoff = new Date(Date.now() - s.retentionDays * 86_400_000);
    await Promise.all([Reading.deleteMany({ timestamp: { $lt: cutoff } }), Prediction.deleteMany({ timestamp: { $lt: cutoff } })]);
  } catch { /* retried on the next pass */ }
}, 3_600_000);

// Lets the ESP32 find this PC on any network, so no IP address is written into the firmware.
const finder = dgram.createSocket('udp4');
finder.on('message', (msg, from) => {
  if (msg.toString() === 'VLSI-DISCOVER') finder.send(`VLSI-SERVER:${config.port}`, from.port, from.address);
});
finder.on('error', (e) => console.error('Discovery unavailable:', e.message));
finder.bind(41234);

server.listen(config.port, '0.0.0.0', () => {
  console.log(`API listening on http://localhost:${config.port}`);
  syncModelMetrics();
});
