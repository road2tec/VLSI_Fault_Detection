import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Badge, Card, Message, Page } from '../components/ui.jsx';

const STATES = {
  HEALTHY: ['Healthy circuit', 'healthy'],
  OPEN_CIRCUIT: ['Open circuit', 'warning'],
  LOOSE_CONNECTION: ['Loose connection', 'warning'],
  SHORT_CIRCUIT: ['Short circuit', 'critical'],
  SENSOR_FAILURE: ['Sensor failure', 'critical'],
};

export default function CircuitTest() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stop = false;
    let timer;
    const poll = async () => {
      try { const d = await api.get('/lines'); if (!stop) { setData(d); setError(''); } } catch (e) { if (!stop) setError(e.message); }
      if (!stop) timer = setTimeout(poll, 500);
    };
    poll();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  const now = data?.online ? data.latest : null;
  const [label, tone] = now ? STATES[now.state] : ['ESP32 not connected', 'offline'];
  const row = (name, value) => (
    <div className="flex justify-between border-b border-slate-200 py-2 text-sm dark:border-slate-800"><span>{name}</span><b>{value}</b></div>
  );

  return (
    <Page heading="Live Circuit Test" sub="Real signals from the ESP32, checked by fixed rules (not by the ML model)">
      <Message error={error} />
      <Card heading="Circuit state">
        <div className="py-4 text-center text-3xl font-bold"><Badge tone={tone}>{label}</Badge></div>
        {row('Test line (toggle / wire)', now ? (now.lineOk ? 'Continuous' : 'Broken') : '—')}
        {row('Short-to-ground', now ? (now.shorted ? 'SHORTED' : 'No') : '—')}
        {row('Current sensor signal', now ? `${(now.sensorMv / 1000).toFixed(2)} V` : '—')}
        {row('Relay', now ? (now.relayClosed ? 'Closed (on)' : 'Open (tripped)') : '—')}
      </Card>
      <Card heading="Recent changes">
        {data?.events?.length
          ? data.events.map((e) => row(new Date(e.at).toLocaleTimeString(), STATES[e.state][0]))
          : <p className="text-sm text-slate-500">Nothing yet.</p>}
      </Card>
    </Page>
  );
}
