import { useEffect, useState } from 'react';

export const TONES = {
  healthy: { text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500', soft: 'border-emerald-500/50 bg-emerald-500/10', hex: '#10b981', label: 'Healthy' },
  warning: { text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500', soft: 'border-amber-500/50 bg-amber-500/10', hex: '#f59e0b', label: 'Warning' },
  critical: { text: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-500', soft: 'border-rose-500/50 bg-rose-500/10', hex: '#f43f5e', label: 'Critical' },
  offline: { text: 'text-slate-500', bg: 'bg-slate-400', soft: 'border-slate-400/50 bg-slate-500/10', hex: '#94a3b8', label: 'Disconnected' },
  info: { text: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500', soft: 'border-cyan-500/50 bg-cyan-500/10', hex: '#06b6d4', label: 'Info' },
};

export const fmt = (v, digits = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : Number(v).toFixed(digits));
export const pct = (v, digits = 1) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(digits)}%`);
export const when = (d) => (d ? new Date(d).toLocaleString() : '—');
export const clock = (d) => new Date(d).toLocaleTimeString([], { hour12: false });
export const title = (code) => (code ? code.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : '—');

export function Page({ heading, sub, actions, children }) {
  return (
    <div className="fade-in space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{heading}</h1>
          {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Card({ heading, right, className = '', children }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {(heading || right) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{heading}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, unit, icon: Icon, tone, hint }) {
  return (
    <div className="card min-w-0" title={hint}>
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>{label}</span>
        {Icon && <Icon size={16} />}
      </div>
      <div className={`mt-2 break-words text-2xl font-semibold tabular-nums ${tone ? TONES[tone].text : ''}`}>
        {value}
        {unit && value !== '—' && <span className="ml-1 text-sm font-normal text-slate-500">{unit}</span>}
      </div>
    </div>
  );
}

export function Badge({ tone, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone].soft} ${TONES[tone].text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${TONES[tone].bg}`} />
      {children}
    </span>
  );
}

export const Empty = ({ children = 'No data yet.' }) => <p className="py-8 text-center text-sm text-slate-500">{children}</p>;

export function Message({ error, ok }) {
  if (!error && !ok) return null;
  return <div role="status" className={`rounded-lg border px-3 py-2 text-sm ${error ? `${TONES.critical.soft} ${TONES.critical.text}` : `${TONES.healthy.soft} ${TONES.healthy.text}`}`}>{error || ok}</div>;
}

export function Table({ columns, rows, empty }) {
  if (!rows?.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr>{columns.map((c) => <th key={c.label} className="th">{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r._id ?? i}>{columns.map((c) => <td key={c.label} className="td">{c.render(r)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Load data from an async function; `reload()` runs it again. */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => alive && setState({ data, error: '', loading: false }),
      (e) => alive && setState({ data: null, error: e.message, loading: false }),
    );
    return () => { alive = false; };
  }, [...deps, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => setTick((t) => t + 1) };
}
