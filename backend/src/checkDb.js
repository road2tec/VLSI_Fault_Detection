import mongoose from 'mongoose';
import { config } from './config.js';
import { initDatabase } from './models.js';

try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 6000 });
  await initDatabase();
  const names = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name).sort();
  console.log(`MongoDB OK (${mongoose.connection.name}): ${names.join(', ')}`);
  await mongoose.disconnect();
} catch (e) {
  console.error('MongoDB connection FAILED:', e.message);
  console.error('Start the MongoDB service, or set MONGODB_URI in .env to your Atlas string.');
  process.exit(1);
}
