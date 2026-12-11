"""Lumped-circuit simulator (dissertation section 3.14) for a 12 V load bank.

Used for the dataset and for Simulation Mode. It produces SIGNALS only; the
class shown on the dashboard always comes from the trained model.
"""
import numpy as np
from feature_extraction import SAMPLING_HZ, CLASS_NAMES

SENSOR_FAULT_KINDS = ["v_open_lead", "i_open_lead", "i_stuck_high", "t_open_lead",
                      "t_stuck_high", "v_stuck_high", "v_floating"]


def make_scenario(condition, seed):
    r = np.random.default_rng(seed)
    cls = CLASS_NAMES.index(condition)
    s = dict(cls=cls, seed=int(seed),
             vs=r.uniform(11.55, 12.35), rs=r.uniform(0.08, 0.45),
             rl=float(r.choice([22.0, 47.0, 100.0])) * r.uniform(0.88, 1.12),
             tamb=r.uniform(20, 36), kth=r.uniform(2.0, 3.5),
             nv=r.uniform(0.015, 0.09), ni=r.uniform(0.008, 0.035), nt=r.uniform(0.15, 0.7))
    s["glitch"] = r.uniform(0.0, 0.012)   # chance of an EMI/contact spike per sample
    s["upstream"] = bool(r.random() < 0.2)
    s["rf"] = r.uniform(0.35, 2.0)
    s["ilim"] = r.uniform(1.42, 1.58)
    s["rd"] = r.uniform(1.8, 9.0)
    s["rc"] = r.uniform(1.5, 50.0)
    s["duty"] = r.uniform(0.35, 0.96)
    s["roc"] = r.uniform(9.5, 18.0)
    s["t_hot"] = r.uniform(56.0, 88.0)
    s["t_rate"] = r.uniform(0.0, 0.8)
    s["sfault"] = str(r.choice(SENSOR_FAULT_KINDS))
    s["warm"] = r.uniform(0.0, 1.0)   # how far the load had warmed up
    return s


def _ohm(s, rl, series=0.0):
    i = s["vs"] / (s["rs"] + series + rl)
    i = min(i, s["ilim"])
    return i * rl, i


def generate(s, n, offset=0, relay_open=False):
    """Return (v, i, t) arrays of n samples starting `offset` samples in."""
    r = np.random.default_rng([s["seed"], offset, int(relay_open)])
    tt = (offset + np.arange(n)) / SAMPLING_HZ
    cls = s["cls"]
    p_nom = s["vs"] ** 2 / s["rl"]
    t_base = s["tamb"] + s["kth"] * p_nom * (0.4 + 0.6 * s["warm"])
    v0, i0 = _ohm(s, s["rl"])
    v = np.full(n, v0)
    i = np.full(n, i0)
    t = np.full(n, t_base)

    if relay_open:
        v[:] = 0.02
        i[:] = 0.0
        t = s["tamb"] + (t_base - s["tamb"]) * np.exp(-tt / 90)
    elif cls == 1:
        v[:] = 0.03 if s["upstream"] else s["vs"]
        i[:] = 0.0003
        t = s["tamb"] + (t_base - s["tamb"]) * np.exp(-tt / 60)
    elif cls == 2:
        iv = min(s["vs"] / (s["rs"] + s["rf"]), s["ilim"])
        v[:] = iv * s["rf"]
        i[:] = iv
        t = t_base + (0.3 + s["t_rate"]) * tt.clip(0, 20)
    elif cls == 3:
        vd, idr = _ohm(s, s["rl"], s["rd"])
        v[:] = vd
        i[:] = idr
    elif cls == 4:
        made = np.empty(n, bool)
        state, k = True, 0
        while k < n:
            mean_len = 8 * (s["duty"] if state else 1 - s["duty"]) + 1
            length = 1 + int(r.exponential(mean_len))
            made[k:k + length] = state
            k += length
            state = not state
        vb, ib = _ohm(s, s["rl"], s["rc"])
        v = np.where(made, v0, vb)
        i = np.where(made, i0, ib)
    elif cls == 5:
        vo, io = _ohm(s, s["roc"])
        v[:] = vo
        i[:] = io
        t = t_base + (0.05 + 0.3 * s["t_rate"]) * tt.clip(0, 30)
    elif cls == 6:
        t = s["t_hot"] + s["t_rate"] * 0.3 * tt.clip(0, 30)

    v = v + r.normal(0, s["nv"], n)
    i = i + r.normal(0, s["ni"], n)
    t = t + r.normal(0, s["nt"], n)

    if cls == 7 and not relay_open:
        k = s["sfault"]
        if k == "v_open_lead":
            v = np.abs(r.normal(0.02, 0.015, n))
        elif k == "i_open_lead":      # ADC reads ~0 V -> about -13 A
            i = r.normal(-13.4, 0.1, n)
        elif k == "i_stuck_high":
            i = r.normal(12.5, 0.1, n)
        elif k == "t_open_lead":
            t = np.abs(r.normal(7.0, 1.5, n))
        elif k == "t_stuck_high":
            t = r.normal(110.0, 0.4, n)
        elif k == "v_stuck_high":
            v = r.normal(16.2, 0.05, n)
        elif k == "v_floating":
            v = r.uniform(0.5, 14.0, n)

    if not relay_open and cls != 7:
        hit = r.random(n) < s["glitch"]
        v = np.where(hit, v - r.uniform(0.1, 1.2, n), v)

    # 12-bit converter quantisation in engineering units
    v = np.round(v / 0.004) * 0.004
    i = np.round(i / 0.007) * 0.007
    t = np.round(t / 0.25) * 0.25
    return v, i, t
