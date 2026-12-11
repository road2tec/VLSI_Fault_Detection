import { Activity, AlertTriangle, Brain, Database, Gauge, HeartPulse, Power, Siren, Thermometer, ToggleRight, Waves, Wifi, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { TimeChart } from '../components/charts.jsx';
import { Badge, Card, Empty, Page, Stat, TONES, clock, fmt, pct, when } from '../components/ui.jsx';
import { circuitState, useApp } from '../store.jsx';

export default function Dashboard() {
  const { live, mode, setError, refresh } = useApp();
  const s = circuitState(live, mode);
  const r = s.latest;
  const history = s.connected ? live.history : [];
  const relayTone = !r ? 'offline' : r.relayClosed ? 'healthy' : 'critical';
  const ack = (path, body) => api.post(path, body).then(refresh, (e) => setError(e.message));

  return (
    <Page heading="Dashboard" sub={r ? `${r.deviceId} · last window ${clock(r.timestamp)}` : 'Waiting for data'}>
      <div className={`rounded-xl border p-4 ${TONES[s.tone].soft}`} aria-live="polite">
        <div className={`text-lg font-semibold ${TONES[s.tone].text}`}>{s.label}</div>
        {s.info ? (
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-slate-500">Possible cause: </dt><dd className="inline">{s.info.cause}</dd></div>
            <div><dt className="inline text-slate-500">Recommended solution: </dt><dd className="inline">{s.info.solution}</dd></div>
            <div><dt className="inline text-slate-500">Severity: </dt><dd className="inline">{TONES[s.tone].label}</dd></div>
            <div><dt className="inline text-slate-500">{r.latched ? 'Protection' : 'Confidence'}: </dt><dd className="inline">{r.latched ? 'Load disconnected, manual reset required' : pct(r.confidence)}</dd></div>
          </dl>
        ) : (
          <p className="mt-1 text-sm">
            {mode === 'simulation'
              ? <>Start a scenario in the <Link className="underline" to="/simulation">Fault Simulation Lab</Link>.</>
              : <>No live data from an ESP32. See <Link className="underline" to="/hardware">Hardware Connection</Link>.</>}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Live voltage" value={fmt(r?.voltage)} unit="V" icon={Zap} />
        <Stat label="Live current" value={fmt(r?.current, 3)} unit="A" icon={Activity} />
        <Stat label="Live temperature" value={fmt(r?.temperature, 1)} unit="°C" icon={Thermometer} />
        <Stat label="Power consumption" value={fmt(r?.power)} unit="W" icon={Power} />
        <Stat label="Equivalent resistance" value={fmt(r?.resistance, 1)} unit="Ω" icon={Waves} hint="Voltage ÷ current. Blank when current is near zero." />
        <Stat label="Circuit health" value={r ? r.health : '—'} unit="/100" icon={HeartPulse} tone={r ? s.tone : undefined} hint="Score derived from fault severity and model confidence" />
        <Stat label="Detected fault" value={s.code ? (s.code === 'HEALTHY' ? 'None' : s.label) : '—'} icon={AlertTriangle} tone={s.tone} />
        <Stat label="ML confidence" value={r ? (r.latched ? 'Latched' : pct(r.confidence)) : '—'} icon={Brain} />
        <Stat label={mode === 'simulation' ? 'Relay (simulated)' : 'Relay status'} value={r ? (r.relayClosed ? 'Closed' : 'Open') : '—'} icon={ToggleRight} tone={relayTone} />
        <Stat label="ESP32 connection" value={s.anyOnline ? 'Connected' : 'Disconnected'} icon={Wifi} tone={s.anyOnline ? 'healthy' : 'offline'} />
        <Stat label="MongoDB" value={live?.mongo ? 'Connected' : 'Disconnected'} icon={Database} tone={live?.mongo ? 'healthy' : 'critical'} />
        <Stat label="Total detected faults" value={live?.totalFaults ?? '—'} icon={Gauge} />
        <Stat label="Critical alerts (open)" value={live?.criticalAlerts ?? '—'} icon={Siren} tone={live?.criticalAlerts ? 'critical' : undefined} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading="Voltage vs time"><TimeChart data={history} dataKey="voltage" name="Voltage" unit="V" color="#06b6d4" /></Card>
        <Card heading="Current vs time"><TimeChart data={history} dataKey="current" name="Current" unit="A" color="#8b5cf6" /></Card>
      </div>

      <Card heading="Active alerts" right={live?.alerts.length > 0 && (
        <button className="btn !py-1" onClick={() => ack('/alerts-ack-all', { mode })}>Acknowledge all</button>
      )}>
        {live?.alerts.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {live.alerts.map((a) => (
              <li key={a._id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <Badge tone={a.level}>{a.level}</Badge>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{a.title}</div>
                  <div className="text-slate-500">{a.message} · {when(a.createdAt)}</div>
                </div>
                <button className="btn !py-1" onClick={() => ack(`/alerts/${a._id}/ack`)}>Acknowledge</button>
              </li>
            ))}
          </ul>
        ) : <Empty>No open alerts.</Empty>}
      </Card>
    </Page>
  );
}
