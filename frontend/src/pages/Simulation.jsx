import { FlaskConical, RotateCcw, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { TimeChart } from '../components/charts.jsx';
import { Badge, Card, Message, Page, TONES, Table, pct, title, useLoad, when } from '../components/ui.jsx';
import { circuitState, useApp } from '../store.jsx';

const CONDITIONS = ['HEALTHY', 'OPEN_CIRCUIT', 'SHORT_CIRCUIT', 'VOLTAGE_DROP', 'LOOSE_CONNECTION', 'OVER_CURRENT', 'OVER_TEMPERATURE', 'SENSOR_FAILURE'];

export default function Simulation() {
  const { live, mode, setMode } = useApp();
  const [error, setError] = useState('');
  const [selfTest, setSelfTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const sessions = useLoad(() => api.get('/sessions?mode=simulation'), [live?.simulation?.sessionId]);

  useEffect(() => { setMode('simulation'); }, [setMode]);

  const sim = live?.simulation;
  const s = circuitState(live, 'simulation');
  const r = mode === 'simulation' ? s.latest : null;
  const trace = r ? live.history.slice(-40) : [];
  const act = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false);
  };

  return (
    <Page heading="Fault Simulation Laboratory"
      sub="A button only chooses which signals are generated. The verdict comes from the trained model."
      actions={(
        <>
          <button className="btn" disabled={busy || !sim?.running} onClick={() => act(() => api.post('/simulation/stop'))}><Square size={15} /> Stop</button>
          <button className="btn btn-danger" disabled={busy || !sim?.latched} onClick={() => act(() => api.post('/simulation/reset-relay'))}><RotateCcw size={15} /> Reset simulated relay</button>
          <button className="btn" disabled={busy} onClick={() => act(async () => { setSelfTest(await api.post('/simulation/self-test')); sessions.reload(); })}><FlaskConical size={15} /> Test all eight</button>
        </>
      )}>
      <Message error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {CONDITIONS.map((c) => {
          const info = live?.faultCatalogue[c];
          const active = sim?.running && sim.condition === c;
          return (
            <button key={c} disabled={busy} aria-pressed={active} onClick={() => act(() => api.post('/simulation/start', { condition: c }))}
              className={`card text-left transition hover:-translate-y-0.5 hover:shadow-md ${active ? 'ring-2 ring-cyan-500' : ''}`}>
              <span className={`mb-2 block h-1.5 w-10 rounded-full ${TONES[info?.severity ?? 'offline'].bg}`} />
              <span className="block font-semibold">{info?.name ?? title(c)}</span>
              <span className="text-xs text-slate-500">{active ? 'Signals streaming…' : 'Generate signals'}</span>
            </button>
          );
        })}
      </div>

      {sim?.latched && (
        <Message error={`Simulated relay tripped (${title(sim.confirmed)}). It stays open until you press “Reset simulated relay”, as on the real board.`} />
      )}

      <div className={`rounded-xl border p-4 text-sm ${TONES[r ? s.tone : 'offline'].soft}`}>
        <div className="grid gap-3 sm:grid-cols-4">
          <div><div className="text-slate-500">Generated condition</div><div className="font-semibold">{sim?.running ? title(sim.condition) : 'Stopped'}</div></div>
          <div><div className="text-slate-500">Model verdict (this window)</div><div className="font-semibold">{r ? (r.latched ? 'Suspended (relay open)' : `${title(r.predicted)} · ${pct(r.confidence)}`) : '—'}</div></div>
          <div><div className="text-slate-500">Confirmed after 3 windows</div><div className="font-semibold">{r ? title(r.confirmed) : '—'}</div></div>
          <div><div className="text-slate-500">Simulated relay</div><div className="font-semibold">{r ? (r.relayClosed ? 'Closed' : 'Open') : '—'}</div></div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card heading="Voltage"><TimeChart data={trace} dataKey="voltage" name="Voltage" unit="V" color="#06b6d4" /></Card>
        <Card heading="Current"><TimeChart data={trace} dataKey="current" name="Current" unit="A" color="#8b5cf6" /></Card>
        <Card heading="Temperature"><TimeChart data={trace} dataKey="temperature" name="Temperature" unit="°C" color="#f97316" /></Card>
      </div>

      {selfTest && (
        <Card heading={`Self-test: ${selfTest.filter((x) => x.correct).length} of 8 single windows classified correctly`}>
          <Table rows={selfTest} columns={[
            { label: 'Generated', render: (x) => title(x.condition) },
            { label: 'Predicted', render: (x) => title(x.predicted) },
            { label: 'Confidence', render: (x) => pct(x.confidence) },
            { label: 'Decided by', render: (x) => (x.source === 'validity_rule' ? 'Sensor validity rule' : 'ML model') },
            { label: 'Result', render: (x) => <Badge tone={x.correct ? 'healthy' : 'critical'}>{x.correct ? 'Match' : 'Miss'}</Badge> },
          ]} />
        </Card>
      )}

      <Card heading="Simulation test sessions (saved in MongoDB)" right={<button className="btn !py-1" onClick={sessions.reload}>Refresh</button>}>
        <Table rows={sessions.data?.slice(0, 10)} empty="No sessions yet." columns={[
          { label: 'Started', render: (x) => when(x.startedAt) },
          { label: 'Condition', render: (x) => title(x.condition) },
          { label: 'Windows', render: (x) => x.windows },
          { label: 'Correct', render: (x) => (x.windows ? pct(x.correct / x.windows) : '—') },
          { label: 'Confirmed after', render: (x) => (x.detectionMs ? `${(x.detectionMs / 1000).toFixed(1)} s` : '—') },
        ]} />
      </Card>
    </Page>
  );
}
