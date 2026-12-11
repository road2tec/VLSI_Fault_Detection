"""ML pipeline tests plus Python <-> firmware parity.
Run:  ml-service/.venv/Scripts/python tests/test_ml.py
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ml-service"))
import app as ml  # noqa: E402
import simulator  # noqa: E402
from feature_extraction import CLASS_NAMES, WINDOW, extract_features, sensors_valid  # noqa: E402

failures = 0


def check(ok, name):
    global failures
    failures += not ok
    print("PASS" if ok else "FAIL", "", name)


# 1. every condition through the real API
client = ml.app.test_client()
print("Eight conditions, 200 unseen simulated windows each:")
for k, name in enumerate(CLASS_NAMES):
    hits = 0
    for n in range(200):
        r = client.post("/simulate", json=dict(condition=name, seed=900000 + n * 17 + k, offset=n * 3))
        hits += r.get_json()["prediction"]["label"] == name
    check(hits / 200 >= 0.6, f"{name:17s} {hits / 2:5.1f}% classified correctly")

check(client.post("/predict", json=dict(features=[1, 2])).status_code == 400, "short feature vector rejected")
check(client.post("/simulate", json=dict(condition="NOPE", seed=1)).status_code == 400, "unknown condition rejected")
ramp = np.arange(WINDOW) / 100.0
f = extract_features(2 * ramp, np.zeros(WINDOW), np.full(WINDOW, 30.0), 25.0)
check(abs(f[5] - 2) < 1e-9 and f[15] == 10000 and abs(f[17] - 5) < 1e-9, "slope, R_eq guard and thermal rise")

# 2. firmware parity
gxx = shutil.which("g++")
if not gxx:
    print("SKIP  firmware parity (g++ not installed)")
else:
    exe = Path(tempfile.mkdtemp()) / "fw_host.exe"
    subprocess.run([gxx, "-std=c++11", "-O2", "-msse2", "-mfpmath=sse", "-static",
                    str(ROOT / "tests/firmware_host.cpp"), "-o", str(exe)], check=True)
    rows, expected = [], []
    for n in range(2000):
        s = simulator.make_scenario(CLASS_NAMES[n % 8], 5000 + n)
        v, i, t = (a.astype(np.float32) for a in simulator.generate(s, WINDOW, offset=n % 97))
        amb = np.float32(s["tamb"])
        rows.append(" ".join(f"{x:.9g}" for x in [amb, *v, *i, *t]))
        feats = extract_features(v, i, t, float(amb)).astype(np.float32)
        pred = ml.classify(feats)
        expected.append((sensors_valid(v, i, t), pred["classIndex"], pred["confidence"], feats))
    out = subprocess.run([str(exe)], input="\n".join(rows), capture_output=True, text=True, check=True).stdout.split("\n")
    valid_diff = class_diff = 0
    max_feat = max_conf = 0.0
    for line, (valid, cls, conf, feats) in zip(out, expected):
        p = line.split()
        valid_diff += int(p[0]) != int(valid)
        class_diff += int(p[1]) != cls
        max_conf = max(max_conf, abs(float(p[2]) - conf))
        got = np.array(p[3:], np.float32)
        max_feat = max(max_feat, float(np.max(np.abs(got - feats) / (1 + np.abs(feats)))))
    check(max_feat < 1e-5, f"features identical on 2000 windows (max rel diff {max_feat:.1e})")
    check(valid_diff == 0, "sensor validity rule identical")
    check(class_diff == 0, f"model.h and scikit-learn agree on class ({class_diff} mismatches)")
    check(max_conf < 1e-3, f"confidence matches (max diff {max_conf:.1e})")
    print("\nRelay protection logic (firmware/protection.h):")
    r = subprocess.run([str(exe), "protection"], capture_output=True, text=True)
    print(r.stdout.strip())
    failures += r.returncode

print(f"\n{failures} failure(s)")
sys.exit(1 if failures else 0)
