# Machine Learning-Based Fault Detection in VLSI Circuits

ESP32 monitoring, an on-board and server-side classifier for eight circuit conditions, and a MERN dashboard.

## Run it

Install once: [Node.js 20+](https://nodejs.org), [Python 3.10 to 3.12](https://www.python.org/downloads/),
[MongoDB Community Server](https://www.mongodb.com/try/download/community) (as a service) or an Atlas URI.

1. `setup.bat` (needs internet; installs packages, creates `.env` with new secrets, checks MongoDB and models)
2. `start.bat` (opens http://localhost:3000)
3. Create the administrator account, then open **Fault Simulation Lab**
4. `stop.bat` when finished

No training step is needed. Logs are in `.run/`.

## What is real and what is simulated

* **Models:** no public pretrained model matched the 18-feature, 8-class design, so the Random Forest and
  Decision Tree were trained once for this project on **synthetic** signals from a circuit simulator.
* **Metrics** on the ML Analysis page come from a held-out synthetic test split. They say nothing about
  accuracy on a physical circuit. The values printed in Chapter 5 of the dissertation are marked
  "illustrative" there and are not reproduced by this software; do not mix the two.
* **Hardware:** not built or tested. See `circuit_diagrams/HARDWARE_GUIDE.md`.

## How a verdict is made

100 Hz sampling → 50-sample window, stride 25 → 18 features → sensor validity rule → model →
3 agreeing windows → critical faults (short circuit, over-current, over-temperature, sensor failure)
open the relay and latch. Open circuit, voltage drop and loose connection raise yellow warnings.

Window verdicts can differ for a moment while a signal changes; the confirmed state is what counts.
Mild voltage drops on a light load are the hardest case and are sometimes read as healthy.

## Folders

| Folder | Contents |
|---|---|
| `frontend/` | React, Vite, Tailwind, Recharts (12 pages) |
| `backend/` | Express, Mongoose, Socket.IO |
| `ml-service/` | Flask, feature extraction, simulator, `train.py`, `models/` |
| `firmware/` | ESP32 sketch and one test sketch per part |
| `circuit_diagrams/` | schematic, architecture, pins, assembly guide |
| `datasets/` | synthetic feature dataset and sample signals |
| `tests/`, `results/` | automated tests and their output |

## API (all under http://localhost:5000/api)

| Area | Endpoints |
|---|---|
| Health, auth | `GET /health` · `GET /auth/status` · `POST /auth/setup`, `/auth/login` |
| ESP32 (`x-api-key`) | `POST /device/telemetry` · `GET /device/config` |
| Data (`Bearer` token) | `GET /live`, `/readings`, `/faults`, `/alerts`, `/relay`, `/predictions`, `/reports`, `/export/:name` |
| Simulation | `GET /simulation` · `POST /simulation/start`, `/stop`, `/reset-relay`, `/self-test` |
| Model | `POST /predict` · `GET /model/info`, `/model/metrics` |
| Management | `/devices`, `/calibration/:deviceId`, `/sessions`, `/settings`, `/users`, `/system`, `/maintenance/clear` |

List endpoints accept `mode`, `from`, `to`, `fault`, `severity`, `search`, `page`, `limit`.

## Tests

```
ml-service\.venv\Scripts\python tests\test_ml.py     ML + firmware parity (parity needs g++)
node tests\test_api.mjs                              API, database, Socket.IO, simulation
npm i --no-save --prefix tests playwright-core
node tests\test_ui.mjs                               every page and button (needs Edge; run stop.bat first)
```

## Network note

The API listens on your local network so the ESP32 can reach it; it uses plain HTTP. Use it on a trusted
Wi-Fi only. The first account can only be created from this PC.
