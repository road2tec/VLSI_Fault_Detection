"""18-feature window extraction (dissertation Table 3.2, Eq. 3.4-3.11).

The ESP32 implementation in firmware/VLSI_Fault_Detection/features.h must stay
identical to this file; tests/test_firmware_parity.py verifies that.
"""
import numpy as np

SAMPLING_HZ = 100
WINDOW = 50
STRIDE = 25
I_LEAK = 0.02          # A, guard for equivalent resistance
R_EQ_SENTINEL = 10000.0

FEATURE_NAMES = [
    "v_mean", "v_std", "v_min", "v_max", "v_range", "v_slope",
    "i_mean", "i_std", "i_min", "i_max", "i_range", "i_slope",
    "t_mean", "t_std", "t_slope", "r_eq", "power", "delta_t",
]
CLASS_NAMES = [
    "HEALTHY", "OPEN_CIRCUIT", "SHORT_CIRCUIT", "VOLTAGE_DROP",
    "LOOSE_CONNECTION", "OVER_CURRENT", "OVER_TEMPERATURE", "SENSOR_FAILURE",
]
SENSOR_FAILURE = 7

# Sensor admissible limits (validation predicate, section 3.11)
LIMITS = dict(v_min=-0.2, v_max=15.8, i_min=-0.4, i_max=3.5, t_min=12.0, t_max=105.0,
              xv_collapse=0.3, xi_low=0.08, xi_high=0.8, bad_samples=5)


def invalid_sample_count(v, i, t):
    v, i, t = np.asarray(v), np.asarray(i), np.asarray(t)
    L = LIMITS
    bad = ((v < L["v_min"]) | (v > L["v_max"]) | (i < L["i_min"]) | (i > L["i_max"])
           | (t < L["t_min"]) | (t > L["t_max"])
           | ((v < L["xv_collapse"]) & (i > L["xi_low"]) & (i < L["xi_high"])))
    return int(bad.sum())


def sensors_valid(v, i, t):
    return invalid_sample_count(v, i, t) < LIMITS["bad_samples"]


def _stats(x):
    n = len(x)
    mean = x.mean()
    std = x.std(ddof=1)
    tt = np.arange(n) / SAMPLING_HZ
    tc = tt - tt.mean()
    slope = float((tc * (x - mean)).sum() / (tc * tc).sum())
    return mean, std, x.min(), x.max(), slope


def extract_features(v, i, t, t_ambient):
    v, i, t = (np.asarray(a, dtype=float) for a in (v, i, t))
    if not (len(v) == len(i) == len(t) == WINDOW):
        raise ValueError(f"each channel needs exactly {WINDOW} samples")
    vm, vs, vlo, vhi, vsl = _stats(v)
    im, is_, ilo, ihi, isl = _stats(i)
    tm, ts, _, _, tsl = _stats(t)
    r_eq = min(max(vm / im, 0.0), R_EQ_SENTINEL) if im > I_LEAK else R_EQ_SENTINEL
    return np.array([vm, vs, vlo, vhi, vhi - vlo, vsl,
                     im, is_, ilo, ihi, ihi - ilo, isl,
                     tm, ts, tsl, r_eq, vm * im, tm - t_ambient], dtype=float)


def threshold_baseline(f):
    """Hand-written fixed-threshold protection, used only for comparison."""
    d = dict(zip(FEATURE_NAMES, f))
    if d["t_mean"] > 60:
        return 6
    if d["i_mean"] > 1.35 and d["v_mean"] < 6:
        return 2
    if d["i_mean"] > 0.75:
        return 5
    if d["v_std"] > 0.25:
        return 4
    if d["i_mean"] < 0.03:
        return 1
    if d["v_mean"] < 11.4:
        return 3
    return 0
