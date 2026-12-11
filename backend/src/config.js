import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

export const config = {
  port: Number(process.env.PORT || 5000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vlsi_fault_detection',
  mlUrl: process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  jwtSecret: process.env.JWT_SECRET,
  deviceKey: process.env.ESP32_API_KEY,
};

export function assertSecrets() {
  if (!config.jwtSecret || config.jwtSecret.length < 32 || !config.deviceKey || config.deviceKey.length < 16) {
    throw new Error('JWT_SECRET / ESP32_API_KEY missing in .env. Run setup.bat first.');
  }
}
