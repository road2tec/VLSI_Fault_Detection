import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import { config } from './config.js';
import { User } from './models.js';

export const httpError = (status, message) => Object.assign(new Error(message), { status });

const sign = (u) => jwt.sign({ sub: String(u._id), username: u.username, role: u.role }, config.jwtSecret, { expiresIn: '12h' });
const publicUser = (u) => ({ _id: u._id, username: u.username, role: u.role, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt });
export const verifyToken = (token) => jwt.verify(token, config.jwtSecret);

export function requireUser(req, res, next) {
  try {
    req.user = verifyToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  } catch {
    return res.status(401).json({ error: 'Please sign in again' });
  }
  next();
}

export const requireAdmin = (req, res, next) =>
  (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator only' }));

export function requireDevice(req, res, next) {
  const given = Buffer.from(String(req.headers['x-api-key'] || ''));
  const want = Buffer.from(config.deviceKey);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return res.status(401).json({ error: 'Invalid device key' });
  }
  next();
}

async function createUser(body, role) {
  const username = String(body?.username || '').trim();
  const password = String(body?.password || '');
  if (password.length < 8 || password.length > 72) throw httpError(400, 'Password must be 8 to 72 characters');
  if (await User.exists({ username })) throw httpError(409, 'Username already exists');
  const email = String(body?.email || '').trim() || undefined;
  return User.create({ username, email, passwordHash: await bcrypt.hash(password, 11), role });
}

const attempts = new Map();
export const authRouter = Router();

authRouter.get('/status', async (_req, res) => res.json({ needsSetup: (await User.countDocuments()) === 0 }));

authRouter.post('/setup', async (req, res) => {
  // The API listens on the LAN for the ESP32, so the first account is local only.
  const ip = req.socket.remoteAddress || '';
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) throw httpError(403, 'Create the first account on the server PC');
  if (await User.countDocuments()) throw httpError(409, 'Setup already completed');
  const user = await createUser(req.body, 'admin');
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

// Self-registration for fault e-mails. Always an ordinary user, never an administrator.
authRouter.post('/register', async (req, res) => {
  if (!(await User.countDocuments())) throw httpError(409, 'Create the administrator account first');
  if (!String(req.body?.email || '').trim()) throw httpError(400, 'E-mail is required');
  if (await User.countDocuments() >= 20) throw httpError(403, 'User limit reached');
  const user = await createUser(req.body, 'operator');
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

authRouter.post('/login', async (req, res) => {
  const key = req.socket.remoteAddress;
  const now = Date.now();
  const recent = (attempts.get(key) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 10) throw httpError(429, 'Too many attempts, wait a minute');
  const user = await User.findOne({ username: String(req.body?.username || '').trim() });
  if (!user || !(await bcrypt.compare(String(req.body?.password || ''), user.passwordHash))) {
    attempts.set(key, [...recent, now]);
    throw httpError(401, 'Wrong username or password');
  }
  attempts.delete(key);
  user.lastLoginAt = new Date();
  await user.save();
  res.json({ token: sign(user), user: publicUser(user) });
});

export const userRouter = Router();

userRouter.get('/', requireAdmin, async (_req, res) => res.json((await User.find().sort({ createdAt: 1 })).map(publicUser)));

userRouter.post('/', requireAdmin, async (req, res) => {
  const role = req.body?.role === 'admin' ? 'admin' : 'operator';
  res.status(201).json(publicUser(await createUser(req.body, role)));
});

userRouter.delete('/:id', requireAdmin, async (req, res) => {
  if (req.params.id === req.user.sub) throw httpError(400, 'You cannot delete your own account');
  await User.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

userRouter.post('/password', async (req, res) => {
  const user = await User.findById(req.user.sub);
  if (!user || !(await bcrypt.compare(String(req.body?.current || ''), user.passwordHash))) throw httpError(400, 'Current password is wrong');
  const next = String(req.body?.next || '');
  if (next.length < 8 || next.length > 72) throw httpError(400, 'Password must be 8 to 72 characters');
  user.passwordHash = await bcrypt.hash(next, 11);
  await user.save();
  res.json({ ok: true });
});
