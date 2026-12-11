# Database

MongoDB is the only database. Schemas, validation and indexes are defined once, in
`backend/src/models.js`; setup and start create them automatically (`npm run check-db` in `backend/`).

| Collection | Contents | Main indexes |
|---|---|---|
| users | accounts (bcrypt hashes) | username (unique) |
| sensor_readings | V, I, T, features, verdict, relay | mode+timestamp; mode+confirmed; device+boot+seq (unique, hardware) |
| predictions | model output per window | mode+timestamp |
| fault_events | detected faults with cause and solution | mode+detectedAt; code+detectedAt |
| alerts | dashboard alerts | mode+createdAt; acknowledged+level |
| relay_logs | contact changes | mode+createdAt |
| devices | ESP32 registry and status | deviceId (unique) |
| calibration | per-device constants and history | deviceId (unique) |
| model_metrics | evaluation results shown on the website | version (unique) |
| test_sessions | simulation runs and hardware tests | mode+startedAt |
| settings | application settings | key (unique) |

Every record that holds data has `mode: "simulation" | "hardware"`; queries always filter by it.

## MongoDB Atlas

Set `MONGODB_URI` in `.env` to your connection string
(`mongodb+srv://USER:PASSWORD@cluster.mongodb.net/vlsi_fault_detection`), allow your IP in Atlas
Network Access, and run `setup.bat` again. Atlas support uses the standard driver but has not been
tested against a live cluster here.
