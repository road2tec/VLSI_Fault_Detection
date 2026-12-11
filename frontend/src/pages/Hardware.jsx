import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Badge, Card, Message, Page, Table, pct, title, useLoad, when } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

// Must match firmware/VLSI_Fault_Detection/config.h and circuit_diagrams/
const PINS = [
  ['GPIO34', 'Bus voltage', '30 kΩ from load node, 7.5 kΩ to GND, 100 nF to GND'],
  ['GPIO35', 'Current (ACS712 OUT)', '10 kΩ series, 18 kΩ and 100 nF to GND'],
  ['GPIO32', 'Temperature (LM35 OUT)', '1 kΩ series, 100 nF and 100 kΩ to GND'],
  ['GPIO33', '5 V rail monitor', '10 kΩ from 5 V, 10 kΩ to GND'],
  ['GPIO25', 'Relay module IN', '10 kΩ pull-down for active-high modules'],
  ['GPIO13', 'Manual reset button', 'Button to GND (internal pull-up)'],
  ['VIN (5 V) / GND', 'ACS712, LM35, relay supply', 'ESP32 powered by USB; grounds joined at one point'],
];

export default function Hardware() {
  const { user, live } = useApp();
  const info = useLoad(() => api.get('/connection-info'), []);
  const sessions = useLoad(() => api.get('/sessions?mode=hardware'), []);
  const [key, setKey] = useState('');
  const [form, setForm] = useState({ deviceId: '', condition: 'HEALTHY', note: '' });
  const [error, setError] = useState('');
  const devices = live?.devices ?? [];
  const online = devices.filter((d) => d.online);
  const first = online[0]?.deviceId;
  const running = sessions.data?.find((s) => !s.endedAt);

  useEffect(() => {
    if (first) setForm((f) => (f.deviceId ? f : { ...f, deviceId: first }));
  }, [first]);

  const act = (promise) => { setError(''); promise.then(sessions.reload, (e) => setError(e.message)); };
  const toggleKey = () => (key ? setKey('') : api.get('/device-key').then((r) => setKey(r.key), (e) => setError(e.message)));

  return (
    <Page heading="Hardware Connection" sub="Connect the ESP32 node to this dashboard over Wi-Fi"
      actions={<button className="btn" onClick={() => { info.reload(); sessions.reload(); }}>Refresh</button>}>
      <Message error={error} />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading="Devices">
          <Table rows={devices} empty="No ESP32 has reported yet." columns={[
            { label: 'Device', render: (d) => d.deviceId },
            { label: 'Status', render: (d) => <Badge tone={d.online ? 'healthy' : 'offline'}>{d.online ? 'Connected' : 'Disconnected'}</Badge> },
            { label: 'IP', render: (d) => d.ip || '—' },
            { label: 'Signal', render: (d) => (d.online ? `${d.rssi} dBm` : '—') },
            { label: 'Last seen', render: (d) => when(d.lastSeen) },
          ]} />
        </Card>
        <Card heading="Values for firmware secrets.h">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-slate-500">SERVER_URL (use the address on the same Wi-Fi as the ESP32)</dt>
              <dd className="font-mono">{info.data?.addresses.length ? info.data.addresses.map((a) => <div key={a}>http://{a}:{info.data.port}</div>) : 'No network address found'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">DEVICE_API_KEY</dt>
              <dd className="break-all font-mono">{key || '••••••••••••••••'}</dd>
              {user.role === 'admin'
                ? <button className="btn mt-1 !py-1" onClick={toggleKey}>{key ? 'Hide key' : 'Show key'}</button>
                : <p className="text-slate-500">Ask an administrator.</p>}
            </div>
            <p className="text-slate-500">Allow Node.js through Windows Firewall on private networks. The ESP32 supports 2.4 GHz Wi-Fi only.</p>
          </dl>
        </Card>
      </div>

      <Card heading="Pin connections">
        <Table rows={PINS} columns={[
          { label: 'ESP32 pin', render: (p) => <span className="font-mono">{p[0]}</span> },
          { label: 'Signal', render: (p) => p[1] },
          { label: 'Circuit', render: (p) => p[2] },
        ]} />
        <p className="mt-2 text-xs text-slate-500">Full schematic and assembly steps are in the circuit_diagrams folder. Low-voltage DC only, never mains.</p>
      </Card>

      <Card heading="Record a hardware test">
        <p className="mb-3 text-sm text-slate-500">Inject a condition with the fault switches, select it here, and every ESP32 verdict is compared with it. Results appear on the ML Analysis page.</p>
        {running ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge tone="info">Recording {title(running.condition)} on {running.deviceId}</Badge>
            <button className="btn btn-danger" onClick={() => act(api.post(`/sessions/${running._id}/stop`))}>Stop recording</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <select className="input" aria-label="Device" value={form.deviceId} onChange={(e) => setForm({ ...form, deviceId: e.target.value })}>
              <option value="">Connected device…</option>
              {online.map((d) => <option key={d.deviceId}>{d.deviceId}</option>)}
            </select>
            <select className="input" aria-label="Injected condition" value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>
              {Object.entries(live?.faultCatalogue ?? {}).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
            </select>
            <input className="input" placeholder="Note (load, supply…)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <button className="btn btn-primary" disabled={!online.length} onClick={() => act(api.post('/sessions', form))}>Start recording</button>
          </div>
        )}
        <div className="mt-3">
          <Table rows={sessions.data?.slice(0, 8)} empty="No hardware test sessions." columns={[
            { label: 'Started', render: (s) => when(s.startedAt) },
            { label: 'Condition', render: (s) => title(s.condition) },
            { label: 'Windows', render: (s) => s.windows },
            { label: 'Correct', render: (s) => (s.windows ? pct(s.correct / s.windows) : '—') },
            { label: 'Note', render: (s) => s.note || '—' },
          ]} />
        </div>
      </Card>
    </Page>
  );
}
