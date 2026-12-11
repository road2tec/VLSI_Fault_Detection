"""Flask inference service (localhost only)."""
import json
import os
from pathlib import Path

import joblib
import numpy as np
from flask import Flask, jsonify, request

import simulator
from feature_extraction import (CLASS_NAMES, FEATURE_NAMES, SENSOR_FAILURE, WINDOW,
                                extract_features, sensors_valid)

MODELS = Path(__file__).parent / "models"
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 256 * 1024

META = json.loads((MODELS / "model_metadata.json").read_text())
METRICS = json.loads((MODELS / "model_metrics.json").read_text())
CONFIG = json.loads((MODELS / "feature_config.json").read_text())
LOADED = {n: joblib.load(MODELS / f"{n}.joblib") for n in ("random_forest", "decision_tree")}
for m in LOADED.values():
    if hasattr(m, "n_jobs"):
        m.n_jobs = 1


def classify(features, model_name=None):
    name = model_name or META["selected_model"]
    proba = LOADED[name].predict_proba(np.asarray(features, float).reshape(1, -1))[0]
    k = int(np.argmax(proba))
    return dict(classIndex=k, label=CLASS_NAMES[k], confidence=float(proba[k]), model=name,
                source="ml_model", probabilities={CLASS_NAMES[j]: float(p) for j, p in enumerate(proba)})


def predict_window(v, i, t, t_amb, model_name=None):
    """Validity rule first (section 3.11), then the classifier."""
    features = extract_features(v, i, t, t_amb)
    if not sensors_valid(v, i, t):
        result = dict(classIndex=SENSOR_FAILURE, label=CLASS_NAMES[SENSOR_FAILURE], confidence=1.0,
                      model="validity_rule", source="validity_rule", probabilities={})
    else:
        result = classify(features, model_name)
    return features, result


@app.errorhandler(ValueError)
@app.errorhandler(KeyError)
def bad_request(err):
    return jsonify(error=str(err)), 400


@app.get("/health")
def health():
    return jsonify(status="ok", models=list(LOADED), selected=META["selected_model"], version=META["version"])


@app.get("/model/info")
def info():
    return jsonify(metadata=META, config=CONFIG)


@app.get("/model/metrics")
def metrics():
    return jsonify(METRICS)


@app.post("/predict")
def predict():
    body = request.get_json(force=True)
    model = body.get("model")
    if model is not None and model not in LOADED:
        raise ValueError("unknown model")
    if "features" in body:
        f = body["features"]
        if len(f) != len(FEATURE_NAMES) or not np.isfinite(np.asarray(f, float)).all():
            raise ValueError("18 finite features required")
        return jsonify(prediction=classify(f, model), features=f)
    f, res = predict_window(body["voltage"], body["current"], body["temperature"],
                            float(body.get("ambient", 28.0)), model)
    return jsonify(prediction=res, features=f.tolist())


@app.post("/simulate")
def simulate():
    body = request.get_json(force=True)
    condition = body["condition"]
    if condition not in CLASS_NAMES:
        raise ValueError("unknown condition")
    scenario = simulator.make_scenario(condition, int(body["seed"]) % (2**31))
    relay_open = bool(body.get("relayOpen"))
    offset = max(0, int(body.get("offset", 0)))
    v, i, t = simulator.generate(scenario, WINDOW, offset=offset, relay_open=relay_open)
    features, res = predict_window(v, i, t, scenario["tamb"])
    return jsonify(ambient=scenario["tamb"], features=features.tolist(), prediction=res,
                   samples=dict(voltage=v.tolist(), current=i.tolist(), temperature=t.tolist()))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("ML_PORT", 8000)), threaded=True)
