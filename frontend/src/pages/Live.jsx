import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { TimeChart } from '../components/charts.jsx';
import { Badge, Card, Page, Table, clock, fmt, pct, title } from '../components/ui.jsx';
import { circuitState, useApp } from '../store.jsx';

const CHARTS = [
  ['Voltage vs time', 'voltage', 'Voltage', 'V', '#06b6d4'],
  ['Current vs time', 'current', 'Current', 'A', '#8b5cf6'],
  ['Temperature vs time', 'temperature', 'Temperature', '°C', '#f97316'],
  ['Power vs time', 'power', 'Power', 'W', '#22c55e'],
  ['Circuit health trend', 'health', 'Health', '/100', '#10b981'],
  ['Prediction confidence', 'confidence', 'Confidence', '', '#eab308'],
];
const DOMAINS = { health: [0, 100], confidence: [0, 1] };

export default function Live() {
  const { live, mode } = useApp();
  const [frozen, setFrozen] = useState(null);
  const s = circuitState(live, mode);
  const current = s.connected ? live.history : [];
  const paused = frozen?.mode === mode;
  const data = paused ? frozen.data : current;

  return (
    <Page heading="Live Monitoring" sub="Last 120 analysis windows, updated over Socket.IO"
      actions={(
        <button className="btn" onClick={() => setFrozen(paused ? null : { mode, data: current })}>
          {paused ? <><Play size={16} /> Resume</> : <><Pause size={16} /> Pause charts</>}
        </button>
      )}>
      <div className="grid gap-3 lg:grid-cols-2">
        {CHARTS.map(([heading, key, name, unit, color]) => (
          <Card key={key} heading={heading}>
            <TimeChart data={data} dataKey={key} name={name} unit={unit} color={color} domain={DOMAINS[key]} />
          </Card>
        ))}
      </div>
      <Card heading="Recent windows">
        <Table rows={data.slice(-12).reverse()} columns={[
          { label: 'Time', render: (r) => clock(r.timestamp) },
          { label: 'V', render: (r) => fmt(r.voltage) },
          { label: 'A', render: (r) => fmt(r.current, 3) },
          { label: '°C', render: (r) => fmt(r.temperature, 1) },
          { label: 'Window verdict', render: (r) => title(r.predicted) },
          { label: 'Confidence', render: (r) => pct(r.confidence) },
          { label: 'Confirmed state', render: (r) => <Badge tone={live.faultCatalogue[r.confirmed].severity}>{title(r.confirmed)}</Badge> },
          { label: 'Relay', render: (r) => (r.relayClosed ? 'Closed' : 'Open') },
        ]} />
      </Card>
    </Page>
  );
}
