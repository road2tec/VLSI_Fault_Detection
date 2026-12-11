import { Download, Printer } from 'lucide-react';
import { useState } from 'react';
import { api, downloadCsv, query } from '../api.js';
import { Bars, TimeChart } from '../components/charts.jsx';
import { Card, Message, Page, Stat, fmt, pct, useLoad } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

export default function Reports() {
  const { mode, live } = useApp();
  const [filters, setFilters] = useState({ from: '', to: '', fault: '' });
  const [exportError, setError] = useState('');
  const params = { mode, ...filters };
  const key = query(params);
  const { data, error, reload } = useLoad(() => api.get(`/reports?${key}`), [key]);
  const s = data?.stats;
  const set = (k, v) => setFilters({ ...filters, [k]: v });
  const csv = (name) => downloadCsv(name, params).catch((e) => setError(e.message));

  return (
    <Page heading="Reports & Analytics" sub={`${mode === 'simulation' ? 'Simulated' : 'Hardware'} records only`}
      actions={(
        <>
          <button className="btn" onClick={reload}>Refresh</button>
          <button className="btn" onClick={() => csv('readings')}><Download size={16} /> Readings CSV</button>
          <button className="btn" onClick={() => csv('faults')}><Download size={16} /> Faults CSV</button>
          <button className="btn" onClick={() => window.print()}><Printer size={16} /> Print</button>
        </>
      )}>
      <Message error={error || exportError} />
      <Card>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-500">From<input type="date" className="input ml-1" value={filters.from} onChange={(e) => set('from', e.target.value)} /></label>
          <label className="text-xs text-slate-500">To<input type="date" className="input ml-1" value={filters.to} onChange={(e) => set('to', e.target.value)} /></label>
          <select className="input" aria-label="Fault category" value={filters.fault} onChange={(e) => set('fault', e.target.value)}>
            <option value="">All categories</option>
            {Object.entries(live?.faultCatalogue ?? {}).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
          </select>
          <button className="btn" onClick={() => setFilters({ from: '', to: '', fault: '' })}>Clear</button>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Readings" value={s?.count ?? 0} />
        <Stat label="Average health" value={fmt(s?.health, 0)} unit="/100" />
        <Stat label={`Voltage avg (${fmt(s?.vMin, 1)} to ${fmt(s?.vMax, 1)})`} value={fmt(s?.vAvg)} unit="V" />
        <Stat label={`Current avg (${fmt(s?.iMin, 2)} to ${fmt(s?.iMax, 2)})`} value={fmt(s?.iAvg, 3)} unit="A" />
        <Stat label={`Temp avg (${fmt(s?.tMin, 0)} to ${fmt(s?.tMax, 0)})`} value={fmt(s?.tAvg, 1)} unit="°C" />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading="Fault distribution (events)">
          <Bars data={data?.distribution} xKey="name" horizontal bars={[{ key: 'count', name: 'Events', color: '#06b6d4' }]}
            colorOf={(d) => (live?.faultCatalogue[d.code]?.severity === 'critical' ? '#f43f5e' : '#f59e0b')} />
        </Card>
        <Card heading="Daily fault count">
          <Bars data={data?.daily} xKey="day" bars={[{ key: 'total', name: 'All faults', color: '#06b6d4' }, { key: 'critical', name: 'Critical', color: '#f43f5e' }]} />
        </Card>
        <Card heading="Circuit health trend">
          <TimeChart data={data?.trend} timeKey="time" dataKey="health" name="Health" unit="/100" color="#10b981" domain={[0, 100]} height={240} />
        </Card>
        <Card heading="Average prediction confidence by class">
          <Bars data={data?.confidence} xKey="name" horizontal domain={[0, 1]} format={(v) => pct(v, 0)}
            bars={[{ key: 'confidence', name: 'Confidence', color: '#8b5cf6' }]} />
        </Card>
      </div>
    </Page>
  );
}
