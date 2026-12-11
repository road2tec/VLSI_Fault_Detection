import { Download } from 'lucide-react';
import { useState } from 'react';
import { api, downloadCsv, query } from '../api.js';
import { Badge, Card, Message, Page, Table, fmt, pct, title, useLoad, when } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

const TABS = { faults: 'Fault events', readings: 'Sensor readings', alerts: 'Alerts', relay: 'Relay log', predictions: 'Predictions' };
const NO_FILTERS = { search: '', fault: '', severity: '', from: '', to: '' };

export default function History() {
  const { mode, live } = useApp();
  const [tab, setTab] = useState('faults');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const hasFault = ['faults', 'readings', 'predictions'].includes(tab);
  const hasSeverity = ['faults', 'alerts'].includes(tab);
  const params = { mode, ...filters, fault: hasFault ? filters.fault : '', severity: hasSeverity ? filters.severity : '' };
  const key = query({ ...params, page, limit: 15 });
  const { data, error: loadError, loading, reload } = useLoad(
    () => api.get(`/${tab}?${key}`).then((d) => ({ ...d, tab })), [tab, key],
  );

  const set = (k, v) => { setFilters({ ...filters, [k]: v }); setPage(1); };
  const severity = (v) => <Badge tone={v}>{v}</Badge>;
  const columns = {
    faults: [
      { label: 'Detected', render: (r) => when(r.detectedAt) },
      { label: 'Fault', render: (r) => <span className="font-medium">{r.name}</span> },
      { label: 'Severity', render: (r) => severity(r.severity) },
      { label: 'Confidence', render: (r) => pct(r.confidence) },
      { label: 'Possible cause', render: (r) => <div className="min-w-[14rem]">{r.cause}</div> },
      { label: 'Recommended solution', render: (r) => <div className="min-w-[16rem]">{r.solution}</div> },
      { label: 'Resolved', render: (r) => when(r.resolvedAt) },
    ],
    readings: [
      { label: 'Time', render: (r) => when(r.timestamp) },
      { label: 'Device', render: (r) => r.deviceId },
      { label: 'V', render: (r) => fmt(r.voltage) },
      { label: 'A', render: (r) => fmt(r.current, 3) },
      { label: '°C', render: (r) => fmt(r.temperature, 1) },
      { label: 'W', render: (r) => fmt(r.power) },
      { label: 'State', render: (r) => title(r.confirmed) },
      { label: 'Relay', render: (r) => (r.relayClosed ? 'Closed' : 'Open') },
    ],
    alerts: [
      { label: 'Time', render: (r) => when(r.createdAt) },
      { label: 'Level', render: (r) => severity(r.level) },
      { label: 'Alert', render: (r) => r.title },
      { label: 'Message', render: (r) => <div className="min-w-[18rem]">{r.message}</div> },
      { label: 'Acknowledged', render: (r) => (r.acknowledged ? r.acknowledgedBy : (
        <button className="btn !py-1" onClick={() => api.post(`/alerts/${r._id}/ack`).then(reload, (e) => setError(e.message))}>Acknowledge</button>
      )) },
    ],
    relay: [
      { label: 'Time', render: (r) => when(r.createdAt) },
      { label: 'Device', render: (r) => r.deviceId },
      { label: 'Contact', render: (r) => <Badge tone={r.closed ? 'healthy' : 'critical'}>{r.closed ? 'Closed' : 'Open'}</Badge> },
      { label: 'Reason', render: (r) => r.reason },
      { label: 'Reported by', render: (r) => r.source },
    ],
    predictions: [
      { label: 'Time', render: (r) => when(r.timestamp) },
      { label: 'Prediction', render: (r) => title(r.predicted) },
      { label: 'Confidence', render: (r) => pct(r.confidence) },
      { label: 'Decided by', render: (r) => title(r.source?.toUpperCase()) },
      { label: 'Server cross-check', render: (r) => (r.hostPredicted ? `${title(r.hostPredicted)} (${pct(r.hostConfidence)})` : '—') },
    ],
  };

  return (
    <Page heading="Fault History" sub={`${mode === 'simulation' ? 'Simulated' : 'Hardware'} records only`}
      actions={<button className="btn" onClick={() => downloadCsv(tab, params).catch((e) => setError(e.message))}><Download size={16} /> Export CSV</button>}>
      <Message error={error || loadError} />
      <div className="flex flex-wrap gap-1">
        {Object.entries(TABS).map(([k, label]) => (
          <button key={k} className={`btn !py-1.5 ${tab === k ? 'btn-primary' : ''}`} onClick={() => { setTab(k); setPage(1); }}>{label}</button>
        ))}
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <input className="input" placeholder="Search…" aria-label="Search" value={filters.search} onChange={(e) => set('search', e.target.value)} />
          {hasFault && (
            <select className="input" aria-label="Fault category" value={filters.fault} onChange={(e) => set('fault', e.target.value)}>
              <option value="">All categories</option>
              {Object.entries(live?.faultCatalogue ?? {}).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}
            </select>
          )}
          {hasSeverity && (
            <select className="input" aria-label="Severity" value={filters.severity} onChange={(e) => set('severity', e.target.value)}>
              <option value="">All severities</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
            </select>
          )}
          <label className="text-xs text-slate-500">From<input type="date" className="input ml-1" value={filters.from} onChange={(e) => set('from', e.target.value)} /></label>
          <label className="text-xs text-slate-500">To<input type="date" className="input ml-1" value={filters.to} onChange={(e) => set('to', e.target.value)} /></label>
          <button className="btn" onClick={() => { setFilters(NO_FILTERS); setPage(1); }}>Clear</button>
          <button className="btn" onClick={reload}>Refresh</button>
        </div>
        {/* data.tab guards against rendering one tab's rows with another's columns */}
        <Table rows={data?.tab === tab ? data.items : []} columns={columns[tab]} empty={loading ? 'Loading…' : 'No matching records.'} />
        {data && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-slate-500">{data.total} records · page {data.page} of {data.pages}</span>
            <div className="flex gap-2">
              <button className="btn !py-1" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <button className="btn !py-1" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </div>
        )}
      </Card>
    </Page>
  );
}
