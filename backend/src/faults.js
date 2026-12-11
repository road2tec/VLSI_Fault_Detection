export const CLASSES = ['HEALTHY', 'OPEN_CIRCUIT', 'SHORT_CIRCUIT', 'VOLTAGE_DROP', 'LOOSE_CONNECTION', 'OVER_CURRENT', 'OVER_TEMPERATURE', 'SENSOR_FAILURE'];

export const FAULTS = {
  HEALTHY: { name: 'Healthy circuit', severity: 'healthy', cause: 'Voltage, current and temperature match normal operation.', solution: 'No action required.' },
  OPEN_CIRCUIT: { name: 'Open circuit', severity: 'warning', cause: 'Broken conductor, open switch, disconnected load or burnt-out component.', solution: 'Switch off the supply, check continuity from the relay to the load and repair the break.' },
  SHORT_CIRCUIT: { name: 'Short circuit', severity: 'critical', cause: 'Low-resistance path across the load: solder bridge, damaged component or touching leads.', solution: 'Keep the supply off, find and remove the bridge, measure load resistance, then press the local reset button.' },
  VOLTAGE_DROP: { name: 'Voltage drop', severity: 'warning', cause: 'Extra series resistance (corroded contact, thin or long wire) or a sagging supply.', solution: 'Measure the voltage across each series connection and replace the one dropping voltage; check the supply setting.' },
  LOOSE_CONNECTION: { name: 'Loose connection', severity: 'warning', cause: 'Intermittent contact in a terminal, breadboard row, jumper or solder joint.', solution: 'Reseat jumpers, tighten terminals and re-solder suspect joints.' },
  OVER_CURRENT: { name: 'Over-current', severity: 'critical', cause: 'Load resistance too low or an extra load connected in parallel.', solution: 'Remove the extra load, verify load resistor values, then press the local reset button.' },
  OVER_TEMPERATURE: { name: 'Over-temperature', severity: 'critical', cause: 'Excess dissipation, blocked airflow or an external heat source.', solution: 'Let the circuit cool below 50 °C, restore cooling, then press the local reset button.' },
  SENSOR_FAILURE: { name: 'Sensor failure', severity: 'critical', cause: 'A sensing lead is disconnected or shorted, or a sensor output is outside its possible range.', solution: 'Check sensor wiring and supply, run the hardware test sketches, then press the local reset button.' },
};

export const isCritical = (code) => FAULTS[code]?.severity === 'critical';

export function healthScore(code, confidence) {
  const sev = FAULTS[code].severity;
  if (sev === 'healthy') return Math.round(100 - (1 - confidence) * 40);
  return sev === 'warning' ? Math.round(65 - confidence * 20) : Math.round(30 - confidence * 20);
}
