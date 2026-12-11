"""Regenerates circuit_diagram.svg and system_architecture.svg."""
from pathlib import Path

HERE = Path(__file__).parent


class Svg:
    def __init__(self, w, h):
        self.parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
                      'font-family="Segoe UI, Arial, sans-serif" font-size="13">',
                      f'<rect width="{w}" height="{h}" fill="white"/>']

    def line(self, *pts, color="#111", width=2, dash=""):
        d = " ".join(f"{x},{y}" for x, y in pts)
        extra = f' stroke-dasharray="{dash}"' if dash else ""
        self.parts.append(f'<polyline points="{d}" fill="none" stroke="{color}" stroke-width="{width}"{extra}/>')

    def box(self, x, y, w, h, *lines, fill="#f8fafc"):
        self.parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="{fill}" stroke="#111" stroke-width="1.5"/>')
        top = y + h / 2 - (len(lines) - 1) * 8 + 4
        for k, t in enumerate(lines):
            self.text(x + w / 2, top + k * 16, t, "middle", bold=k == 0)

    def text(self, x, y, t, anchor="start", bold=False, color="#111", size=13):
        weight = ' font-weight="600"' if bold else ""
        self.parts.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" fill="{color}" font-size="{size}"{weight}>{t}</text>')

    def dot(self, x, y):
        self.parts.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#111"/>')

    def gnd(self, x, y):
        self.line((x, y), (x, y + 8))
        for k, half in enumerate((12, 8, 4)):
            self.line((x - half, y + 8 + k * 5), (x + half, y + 8 + k * 5))

    def save(self, name):
        (HERE / name).write_text("\n".join(self.parts + ["</svg>"]), encoding="utf-8")


def circuit():
    s = Svg(1500, 900)
    red, blue = "#b91c1c", "#1d4ed8"
    s.text(20, 28, "Circuit diagram: low-voltage DC only. Matches firmware/VLSI_Fault_Detection/config.h", bold=True, size=16)

    # power path
    y = 110
    s.box(20, y - 35, 120, 70, "DC supply", "12.0 V", "limit 1.5 A")
    s.line((140, y), (170, y), color=red, width=3)
    s.box(170, y - 18, 80, 36, "F1 2 A")
    s.line((250, y), (290, y), color=red, width=3)
    s.box(290, y - 35, 150, 70, "ACS712-05B", "IP+  →  IP−", "VCC 5 V")
    s.line((440, y), (500, y), color=red, width=3)
    s.box(500, y - 35, 140, 70, "Relay module", "COM  →  NO", "(open = off)")
    s.line((640, y), (690, y), color=red, width=3)
    s.box(690, y - 24, 140, 48, "Rd 4.7 Ω 10 W", "S3 across (closed)")
    s.line((830, y), (870, y), color=red, width=3)
    s.box(870, y - 24, 150, 48, "Rc 0–50 Ω rheostat", "S4 across (closed)")
    s.line((1020, y), (1130, y), color=red, width=3)
    s.dot(1080, y)
    s.text(1080, y - 14, "LOAD NODE", "middle", bold=True)
    s.box(1130, y - 20, 100, 40, "S1 (closed)")
    s.line((1230, y), (1420, y), color=red, width=3)

    for x, labels in ((1260, ("Load RL", "100 / 47", "/ 22 Ω")),
                      (1340, ("S2 +", "0.5 Ω", "5 W")),
                      (1420, ("S5 +", "15 Ω", "25 W"))):
        s.dot(x, y)
        s.line((x, y), (x, 170), color=red, width=3)
        s.box(x - 38, 170, 76, 90, *labels)
        s.line((x, 260), (x, 300))
    s.line((80, 300), (1420, 300), width=3)
    s.line((80, 145), (80, 300), width=3)
    s.gnd(80, 300)
    s.text(100, 325, "STAR GROUND: every return wire comes to this one point")
    s.text(1420, 325, "S2 short, S5 over-current: normally OPEN", "end", color="#475569")

    # ESP32
    ex, ey = 640, 440
    s.box(ex, ey, 220, 400, "ESP32 DevKit", "(powered by USB)", fill="#eef2ff")
    pins = {"GPIO34": 470, "GPIO35": 550, "GPIO33": 630, "GPIO32": 710, "GPIO25": 500, "GPIO13": 600}
    for name in ("GPIO34", "GPIO35", "GPIO33", "GPIO32"):
        s.text(ex + 8, pins[name] + 5, name, bold=True)
    for name in ("GPIO25", "GPIO13"):
        s.text(ex + 212, pins[name] + 5, name, "end", bold=True)
    s.text(ex + 110, 822, "VIN = 5 V out, GND", "middle")

    # voltage divider
    p = pins["GPIO34"]
    s.line((1080, y), (1080, 380), (180, 380), (180, p), (210, p), color=blue)
    s.box(210, p - 15, 100, 30, "30 kΩ 1%")
    s.line((310, p), (ex, p), color=blue)
    s.dot(380, p)
    s.line((380, p), (380, p + 10), color=blue)
    s.box(340, p + 10, 80, 30, "7.5 kΩ")
    s.gnd(380, p + 40)
    s.dot(480, p)
    s.line((480, p), (480, p + 10), color=blue)
    s.box(445, p + 10, 70, 30, "100 nF")
    s.gnd(480, p + 40)

    def sense(pin, source, series, shunt1, shunt2=None):
        p = pins[pin]
        s.box(30, p - 18, 150, 36, source)
        s.line((180, p), (210, p), color=blue)
        s.box(210, p - 15, 100, 30, series)
        s.line((310, p), (ex, p), color=blue)
        for x, label in ((380, shunt1), (480, shunt2)):
            if label:
                s.dot(x, p)
                s.line((x, p), (x, p + 10), color=blue)
                s.box(x - 40, p + 10, 80, 30, label)
                s.gnd(x, p + 40)

    sense("GPIO35", "ACS712 OUT", "10 kΩ", "18 kΩ", "100 nF")
    sense("GPIO33", "5 V (VIN)", "10 kΩ", "10 kΩ")
    sense("GPIO32", "LM35 OUT (VS 5 V)", "1 kΩ", "100 nF", "100 kΩ")

    p = pins["GPIO25"]
    s.line((ex + 220, p), (1000, p), color=blue)
    s.box(1000, p - 30, 170, 60, "Relay module IN", "VCC 5 V, GND")
    s.dot(930, p)
    s.line((930, p), (930, p + 10), color=blue)
    s.box(895, p + 10, 70, 30, "10 kΩ")
    s.gnd(930, p + 40)
    p = pins["GPIO13"]
    s.line((ex + 220, p), (1000, p), color=blue)
    s.box(1000, p - 20, 170, 40, "Reset push-button")
    s.line((1170, p), (1200, p))
    s.gnd(1200, p)

    s.text(1000, 700, "Decoupling: 10 µF across 5 V and GND near the sensors.", color="#475569")
    s.text(1000, 722, "LM35 body fixed to the load resistor heatsink.", color="#475569")
    s.text(1000, 744, "Sensor-failure test: unplug a sense wire at the SOURCE end,", color="#475569")
    s.text(1000, 762, "so the pull-down resistors stay on the ESP32 pin.", color="#475569")
    s.text(1000, 790, "Red: load current. Blue: signals. Black: ground.", color="#475569")
    s.save("circuit_diagram.svg")


def architecture():
    s = Svg(1100, 520)
    s.text(20, 28, "System architecture", bold=True, size=16)
    s.box(20, 70, 200, 90, "Circuit under test", "12 V load bank", "+ fault switches")
    s.box(20, 220, 200, 90, "Sensors", "divider, ACS712,", "LM35")
    s.box(290, 150, 220, 160, "ESP32", "100 Hz sampling", "18 features / window", "on-board model.h", "trip + latch", fill="#eef2ff")
    s.box(290, 380, 220, 70, "Relay + reset button", "works without Wi-Fi")
    s.box(600, 150, 200, 160, "Express backend", ":5000", "REST + Socket.IO", "JWT / device key", fill="#ecfdf5")
    s.box(880, 70, 200, 90, "Flask ML service", "127.0.0.1:8000", "scikit-learn models")
    s.box(880, 220, 200, 90, "MongoDB", "local or Atlas", "11 collections")
    s.box(600, 380, 200, 70, "React dashboard", "localhost:3000")
    arrow = "#334155"
    s.line((120, 160), (120, 220), color=arrow)
    s.line((220, 265), (290, 265), color=arrow)
    s.line((400, 310), (400, 380), color=arrow)
    s.line((290, 415), (240, 415), (240, 130), (220, 130), color=arrow)
    s.line((510, 230), (600, 230), color=arrow, dash="6 4")
    s.text(555, 222, "Wi-Fi HTTP", "middle", size=12)
    s.line((800, 190), (840, 190), (840, 115), (880, 115), color=arrow)
    s.line((800, 265), (880, 265), color=arrow)
    s.line((700, 310), (700, 380), color=arrow)
    s.text(710, 350, "live updates", size=12)
    s.text(20, 490, "Simulation mode replaces the ESP32 and circuit with simulator.py inside the ML service; records are stored with mode = simulation.")
    s.save("system_architecture.svg")


if __name__ == "__main__":
    circuit()
    architecture()
