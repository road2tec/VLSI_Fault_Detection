"""Development-time training. End users do NOT need to run this: the outputs are
already in models/. Re-run only after recording a real hardware dataset.

    python train.py                      # synthetic dataset
    python train.py --csv serial_log.txt # recorded on the ESP32 (see circuit_diagrams)
"""
import argparse
import csv
import json
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.metrics import (accuracy_score, auc, cohen_kappa_score, confusion_matrix,
                             f1_score, precision_recall_fscore_support, roc_curve)
from sklearn.model_selection import GridSearchCV, StratifiedGroupKFold
from sklearn.tree import DecisionTreeClassifier

import simulator
from feature_extraction import (CLASS_NAMES, FEATURE_NAMES, LIMITS, SAMPLING_HZ, STRIDE,
                                WINDOW, extract_features, sensors_valid, threshold_baseline)

HERE = Path(__file__).parent
MODELS = HERE / "models"
SEED = 42
VERSION = "1.0.0"
CONFIRM = 3
# Dissertation Table 4.4 window counts per class
TARGETS = [1440, 600, 360, 600, 720, 600, 600, 1080]
PER_SESSION = 10


def build_dataset():
    X, y, g = [], [], []
    session = 0
    rng = np.random.default_rng(SEED)
    for cls, total in enumerate(TARGETS):
        for _ in range(total // PER_SESSION):
            s = simulator.make_scenario(CLASS_NAMES[cls], int(rng.integers(1, 2**31)))
            v, i, t = simulator.generate(s, WINDOW + STRIDE * (PER_SESSION - 1),
                                         offset=int(rng.integers(0, 1000)))
            for w in range(PER_SESSION):
                a = w * STRIDE
                X.append(extract_features(v[a:a + WINDOW], i[a:a + WINDOW], t[a:a + WINDOW], s["tamb"]))
                y.append(cls)
                g.append(session)
            session += 1
    return np.array(X), np.array(y), np.array(g)


def load_csv(path):
    """Accepts a CSV with a header, or a saved ESP32 serial log ('CSV,...' lines)."""
    with open(path, newline="", errors="ignore") as fh:
        lines = fh.read().splitlines()
    serial = [ln[4:] for ln in lines if ln.startswith("CSV,")]
    if serial:
        lines = [",".join(["session", "label", *FEATURE_NAMES]), *serial]
    rows = list(csv.DictReader(lines))
    X = np.array([[float(r[n]) for n in FEATURE_NAMES] for r in rows])
    y = np.array([CLASS_NAMES.index(r["label"]) for r in rows])
    g = np.unique([r["session"] for r in rows], return_inverse=True)[1]
    return X, y, g


def split_by_session(y, g):
    """70/15/15 split with whole sessions kept together, stratified by class."""
    rng = np.random.default_rng(SEED)
    part = np.empty(len(y), "<U5")
    for cls in np.unique(y):
        sessions = rng.permutation(np.unique(g[y == cls]))
        a, b = int(round(len(sessions) * 0.70)), int(round(len(sessions) * 0.85))
        for name, chunk in (("train", sessions[:a]), ("val", sessions[a:b]), ("test", sessions[b:])):
            part[np.isin(g, chunk)] = name
    return part == "train", part == "val", part == "test"


def evaluate(name, y_true, y_pred):
    p, r, f, s = precision_recall_fscore_support(y_true, y_pred, labels=range(8), zero_division=0)
    return dict(
        name=name,
        accuracy=float(accuracy_score(y_true, y_pred)),
        precision=float(p.mean()), recall=float(r.mean()), f1=float(f.mean()),
        weighted_f1=float(f1_score(y_true, y_pred, average="weighted")),
        cohen_kappa=float(cohen_kappa_score(y_true, y_pred)),
        confusion_matrix=confusion_matrix(y_true, y_pred, labels=range(8)).tolist(),
        per_class=[dict(label=CLASS_NAMES[k], precision=float(p[k]), recall=float(r[k]),
                        f1=float(f[k]), support=int(s[k])) for k in range(8)])


def roc_data(model, X, y):
    proba = model.predict_proba(X)
    out = []
    for k in range(8):
        fpr, tpr, _ = roc_curve(y == k, proba[:, k])
        idx = np.unique(np.linspace(0, len(fpr) - 1, min(60, len(fpr))).astype(int))
        out.append(dict(label=CLASS_NAMES[k], auc=float(auc(fpr, tpr)),
                        points=[[round(float(fpr[j]), 4), round(float(tpr[j]), 4)] for j in idx]))
    return out


def single_latency_ms(model, X):
    times = []
    for row in X[:200]:
        t0 = time.perf_counter()
        model.predict_proba(row.reshape(1, -1))
        times.append((time.perf_counter() - t0) * 1000)
    return float(np.median(times))


def detection_latency(model):
    """Healthy -> fault transition streamed sample by sample; time until the same
    fault verdict is confirmed CONFIRM windows in a row. Simulated signals."""
    rng = np.random.default_rng(SEED + 1)
    out = []
    for cls in range(1, 8):
        times, missed = [], 0
        for _ in range(40):
            seed = int(rng.integers(1, 2**31))
            fault = simulator.make_scenario(CLASS_NAMES[cls], seed)
            healthy = dict(fault, cls=0)
            onset = 200
            a = simulator.generate(healthy, onset)
            b = simulator.generate(fault, 600, offset=onset)
            v, i, t = (np.concatenate([x, z]) for x, z in zip(a, b))
            run, hit = 0, None
            for end in range(WINDOW, len(v) + 1, STRIDE):
                w = slice(end - WINDOW, end)
                if not sensors_valid(v[w], i[w], t[w]):
                    pred = 7
                else:
                    pred = int(model.predict(extract_features(v[w], i[w], t[w], fault["tamb"]).reshape(1, -1))[0])
                run = run + 1 if (end > onset and pred == cls) else 0
                if run >= CONFIRM:
                    hit = (end - onset) / SAMPLING_HZ * 1000
                    break
            if hit is None:
                missed += 1
            else:
                times.append(hit)
        out.append(dict(label=CLASS_NAMES[cls], trials=40, missed=missed,
                        mean_ms=float(np.mean(times)) if times else None,
                        max_ms=float(np.max(times)) if times else None))
    return out


def float_floor(x):
    """Largest float32 <= x, so that (f32 <= thr) matches scikit-learn exactly."""
    f = np.float32(x)
    if float(f) > x:
        f = np.nextafter(f, np.float32(-np.inf))
    return float(f)


def export_header(model, path, label):
    trees = [e.tree_ for e in model.estimators_] if hasattr(model, "estimators_") else [model.tree_]
    feat, thr, left, right, roots, leaves = [], [], [], [], [], []
    leaf_index = {}
    for tr in trees:
        base = len(feat)
        roots.append(base)
        for n in range(tr.node_count):
            if tr.children_left[n] < 0:
                val = tr.value[n][0]
                dist = tuple(int(round(p * 65535)) for p in val / val.sum())
                if dist not in leaf_index:
                    leaf_index[dist] = len(leaves)
                    leaves.append(dist)
                feat.append(-1); thr.append(0.0); left.append(leaf_index[dist]); right.append(0)
            else:
                feat.append(int(tr.feature[n])); thr.append(float_floor(tr.threshold[n]))
                left.append(base + int(tr.children_left[n])); right.append(base + int(tr.children_right[n]))

    def arr(ctype, name, values, fmt=str, per=12):
        rows = ",\n".join("  " + ",".join(fmt(v) for v in values[k:k + per]) for k in range(0, len(values), per))
        return f"static const {ctype} {name}[] = {{\n{rows}\n}};\n"

    text = (f"// GENERATED by ml-service/train.py - do not edit. {label}, model version {VERSION}\n"
            "#pragma once\n#include <stdint.h>\n\n"
            f"#define MODEL_TREES {len(trees)}\n#define MODEL_CLASSES 8\n#define MODEL_FEATURES 18\n\n"
            + arr("int32_t", "MODEL_ROOT", roots)
            + arr("int8_t", "MODEL_FEATURE", feat, per=24)
            + arr("float", "MODEL_THRESHOLD", thr, lambda v: f"{v:.9e}f", 6)
            + arr("int32_t", "MODEL_LEFT", left)
            + arr("int32_t", "MODEL_RIGHT", right)
            + "static const uint16_t MODEL_LEAF[][8] = {\n"
            + ",\n".join("  {" + ",".join(map(str, d)) + "}" for d in leaves) + "\n};\n\n"
            """// Returns the class index; *confidence receives the mean class probability.
static inline int modelPredict(const float *x, float *confidence) {
  float sum[MODEL_CLASSES] = {0};
  for (int t = 0; t < MODEL_TREES; t++) {
    int32_t n = MODEL_ROOT[t];
    while (MODEL_FEATURE[n] >= 0)
      n = (x[MODEL_FEATURE[n]] <= MODEL_THRESHOLD[n]) ? MODEL_LEFT[n] : MODEL_RIGHT[n];
    for (int c = 0; c < MODEL_CLASSES; c++) sum[c] += MODEL_LEAF[MODEL_LEFT[n]][c] / 65535.0f;
  }
  int best = 0;
  for (int c = 1; c < MODEL_CLASSES; c++)
    if (sum[c] > sum[best]) best = c;
  if (confidence) *confidence = sum[best] / MODEL_TREES;
  return best;
}
""")
    path.write_text(text, encoding="utf-8")
    return dict(trees=len(trees), nodes=len(feat), leaf_vectors=len(leaves),
                flash_bytes=len(feat) * 13 + len(leaves) * 16 + len(roots) * 4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv")
    args = ap.parse_args()
    X, y, g = load_csv(args.csv) if args.csv else build_dataset()
    data_type = "hardware recording" if args.csv else "synthetic (physics-based simulator)"
    tr, va, te = split_by_session(y, g)
    cv = list(StratifiedGroupKFold(5, shuffle=True, random_state=SEED).split(X[tr], y[tr], g[tr]))

    searches = {
        "decision_tree": (DecisionTreeClassifier(random_state=SEED), dict(
            criterion=["gini", "entropy"], max_depth=[4, 6, 8, 10, None],
            min_samples_leaf=[1, 5, 10, 20], class_weight=[None, "balanced"])),
        "random_forest": (RandomForestClassifier(random_state=SEED), dict(
            n_estimators=[25, 50, 100], max_depth=[8, 10, 12], min_samples_leaf=[1, 2, 5],
            max_features=["sqrt"], class_weight=["balanced_subsample"])),
    }
    MODELS.mkdir(exist_ok=True)
    results, fitted, val_f1 = {}, {}, {}
    for name, (est, grid) in searches.items():
        gs = GridSearchCV(est, grid, scoring="f1_macro", cv=cv, n_jobs=-1).fit(X[tr], y[tr])
        val_f1[name] = float(f1_score(y[va], gs.best_estimator_.predict(X[va]), average="macro"))
        model = sklearn.base.clone(gs.best_estimator_).fit(X[tr | va], y[tr | va])
        fitted[name] = model
        res = evaluate(name, y[te], model.predict(X[te]))
        res.update(best_params=gs.best_params_, cv_f1=float(gs.best_score_), validation_f1=val_f1[name],
                   host_inference_ms=single_latency_ms(model, X[te]), roc=roc_data(model, X[te], y[te]))
        results[name] = res
        joblib.dump(model, MODELS / f"{name}.joblib", compress=3)
        print(name, "val F1 %.4f  test acc %.4f  F1 %.4f" % (val_f1[name], res["accuracy"], res["f1"]), gs.best_params_)

    # Selection uses validation data only; the test set is not consulted.
    best = max(val_f1, key=lambda k: (round(val_f1[k], 4), k == "random_forest"))
    model = fitted[best]
    perm = permutation_importance(model, X[te], y[te], n_repeats=5, random_state=SEED, scoring="f1_macro")
    importance = sorted(({"feature": n, "permutation": float(m), "impurity": float(k)}
                         for n, m, k in zip(FEATURE_NAMES, perm.importances_mean, model.feature_importances_)),
                        key=lambda d: -d["impurity"])
    embedded = export_header(model, MODELS / "model.h", best)
    firmware = HERE.parent / "firmware" / "VLSI_Fault_Detection"
    if firmware.is_dir():
        shutil.copyfile(MODELS / "model.h", firmware / "model.h")

    metrics = dict(
        data_type=data_type,
        notice=("Measured on a held-out test split of SYNTHETIC data. These are not hardware "
                "test results.") if not args.csv else "Measured on a held-out split of the recorded CSV.",
        selected_model=best, models=results,
        threshold_baseline=evaluate("fixed_threshold", y[te], np.array([
            threshold_baseline(x) for x in X[te]])),
        feature_importance=importance, detection_latency=detection_latency(model),
        embedded=embedded)
    # The baseline has no validity rule of its own, so say so.
    metrics["threshold_baseline"]["note"] = "Single-window fixed thresholds, no sensor validity rule."
    (MODELS / "model_metrics.json").write_text(json.dumps(metrics, indent=1))
    (MODELS / "model_metadata.json").write_text(json.dumps(dict(
        version=VERSION, selected_model=best, trained_at=datetime.now(timezone.utc).isoformat(),
        source="Trained for this project. No public pretrained model matching the 18-feature, "
               "8-class specification was found.",
        license="Part of this project; no third-party model weights.",
        training_data=data_type, samples=int(len(y)), train=int(tr.sum()), validation=int(va.sum()),
        test=int(te.sum()), split="by recording session", seed=SEED,
        sklearn_version=sklearn.__version__, numpy_version=np.__version__,
        classes=CLASS_NAMES), indent=1))
    (MODELS / "feature_config.json").write_text(json.dumps(dict(
        sampling_hz=SAMPLING_HZ, window=WINDOW, stride=STRIDE, confirm_windows=CONFIRM,
        features=FEATURE_NAMES, classes=CLASS_NAMES, validation_limits=LIMITS), indent=1))

    if not args.csv:   # sample datasets shipped with the project
        out = HERE.parent / "datasets"
        out.mkdir(exist_ok=True)
        with open(out / "synthetic_feature_dataset.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["session", "label", *FEATURE_NAMES])
            for row, lab, ses in zip(X, y, g):
                w.writerow([ses, CLASS_NAMES[lab], *np.round(row, 6)])
        with open(out / "sample_simulation_signals.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["condition", "mode", "time_s", "voltage_V", "current_A", "temperature_C"])
            for k, name in enumerate(CLASS_NAMES):
                v, i, t = simulator.generate(simulator.make_scenario(name, 100 + k), 100)
                for n in range(100):
                    w.writerow([name, "simulation", n / SAMPLING_HZ, round(v[n], 3), round(i[n], 3), round(t[n], 2)])
    print("selected:", best, embedded)


if __name__ == "__main__":
    main()
