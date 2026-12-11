import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Card, Message, Page, Table, fmt, title, useLoad, when } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

const CHANNELS = {
  voltage: { unit: 'V', how: 'Set the supply to two values (for example 9 V and 12 V). Enter the dashboard reading and the multimeter reading at the load node.' },
  current: { unit: 'A', how: 'With the 100 Ω, 47 Ω and 22 Ω loads, enter the dashboard current and the series ammeter reading. The zero offset is captured automatically at every ESP32 boot.' },
  temperature: { unit: '°C', how: 'Compare with a reference thermometer touching the same resistor, once at room temperature and once warm.' },
};
const blank = () => [{ measured: '', reference: '' }, { measured: '', reference: '' }];

export default function Calibration() {
  const { live } = useApp();
  const devices = live?.devices ?? [];
  const first = devices[0]?.deviceId;
  const [deviceId, setDeviceId] = useState('');
  const [channel, setChannel] = useState('voltage');
  const [points, setPoints] = useState(blank);
  const [msg, setMsg] = useState({});
  const cal = useLoad(() => (deviceId ? api.get(`/calibration/${deviceId}`) : Promise.resolve(null)), [deviceId]);
  const stored = useLoad(() => (deviceId ? api.get(`/readings?mode=hardware&limit=1&deviceId=${deviceId}`) : Promise.resolve(null)), [deviceId]);

  useEffect(() => { if (first) setDeviceId((d) => d || first); }, [first]);

  const device = devices.find((d) => d.deviceId === deviceId);
  const latest = live?.mode === 'hardware' && live.latest?.deviceId === deviceId ? live.latest : stored.data?.items[0];
  const setPoint = (i, k, v) => setPoints(points.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const act = async (fn, ok) => {
    setMsg({});
    try { await fn(); setMsg({ ok }); cal.reload(); } catch (e) { setMsg({ error: e.message }); }
  };
  const constants = cal.data && [
    ['Version', cal.data.version], ['Voltage gain', fmt(cal.data.vGain, 4)], ['Voltage offset (V)', fmt(cal.data.vOffset, 4)],
    ['Current sensitivity (V/A)', fmt(cal.data.iSens, 4)], ['Temperature gain', fmt(cal.data.tGain, 4)], ['Temperature offset (°C)', fmt(cal.data.tOffset, 3)],
  ];

  return (
    <Page heading="Sensor Calibration" sub="Corrections are stored in MongoDB and downloaded by the ESP32">
      <Message {...msg} />
      {live && !devices.length && <Message error="No device registered yet. Connect the ESP32, or add one on Device Management." />}
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input" aria-label="Device" value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
            <option value="">Choose device…</option>
            {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.name || d.deviceId}</option>)}
          </select>
          {Object.keys(CHANNELS).map((c) => (
            <button key={c} className={`btn ${channel === c ? 'btn-primary' : ''}`} onClick={() => { setChannel(c); setPoints(blank()); }}>{title(c.toUpperCase())}</button>
          ))}
          <span className="text-sm text-slate-500">
            {device?.online ? 'Live' : 'Last'} reading: {latest ? `${fmt(latest[channel], 3)} ${CHANNELS[channel].unit}` : 'none'}
          </span>
        </div>
      </Card>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading="Reference points">
          <p className="mb-3 text-sm text-slate-500">{CHANNELS[channel].how}</p>
          {points.map((p, i) => (
            <div key={i} className="mb-2 flex flex-wrap gap-2">
              <input className="input w-36" type="number" step="any" placeholder="Dashboard" aria-label={`Measured ${i + 1}`} value={p.measured} onChange={(e) => setPoint(i, 'measured', e.target.value)} />
              <input className="input w-36" type="number" step="any" placeholder="Reference meter" aria-label={`Reference ${i + 1}`} value={p.reference} onChange={(e) => setPoint(i, 'reference', e.target.value)} />
              <button className="btn" disabled={!latest} onClick={() => setPoint(i, 'measured', Number(latest[channel].toFixed(3)))}>Use reading</button>
            </div>
          ))}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn" onClick={() => setPoints([...points, { measured: '', reference: '' }])}>Add point</button>
            <button className="btn btn-primary" disabled={!deviceId} onClick={() => act(() => api.post(`/calibration/${deviceId}`, { channel, points }), 'Calibration saved. The ESP32 applies it with its next report.')}>Compute and save</button>
            <button className="btn btn-danger" disabled={!deviceId} onClick={() => act(() => api.post(`/calibration/${deviceId}/reset`), 'Calibration reset to nominal values.')}>Reset to nominal</button>
          </div>
        </Card>
        <Card heading="Current constants">
          {constants ? (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {constants.map(([k, v]) => <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-mono">{v}</dd></div>)}
            </dl>
          ) : <p className="text-sm text-slate-500">Choose a device.</p>}
        </Card>
      </div>
      <Card heading="Calibration history">
        <Table rows={cal.data?.history.slice().reverse()} empty="No calibrations yet." columns={[
          { label: 'Time', render: (h) => when(h.at) },
          { label: 'Channel', render: (h) => h.channel },
          { label: 'By', render: (h) => h.by },
          { label: 'Points (dashboard → meter)', render: (h) => h.points.map((p) => `${p.measured} → ${p.reference}`).join(', ') },
        ]} />
      </Card>
    </Page>
  );
}
