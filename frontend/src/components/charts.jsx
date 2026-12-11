import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../store.jsx';
import { Empty, clock } from './ui.jsx';

export function useChartTheme() {
  const { theme } = useApp();
  const dark = theme === 'dark';
  return {
    grid: dark ? '#1e293b' : '#e2e8f0',
    axis: { stroke: '#64748b', fontSize: 11, tickLine: false },
    tooltip: { contentStyle: { background: dark ? '#0f172a' : '#fff', border: `1px solid ${dark ? '#334155' : '#cbd5e1'}`, borderRadius: 8, fontSize: 12 } },
  };
}

export function TimeChart({ data, dataKey, color, unit, name, height = 180, domain = ['auto', 'auto'], timeKey = 'timestamp' }) {
  const t = useChartTheme();
  if (!data?.length) return <Empty />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey={timeKey} tickFormatter={clock} minTickGap={48} {...t.axis} />
        <YAxis domain={domain} width={48} tickFormatter={(v) => Number(v.toFixed(2))} {...t.axis} />
        <Tooltip {...t.tooltip} labelFormatter={clock} formatter={(v) => [`${Number(v).toFixed(3)} ${unit}`, name]} />
        <Area type="monotone" dataKey={dataKey} stroke={color} fill={color} fillOpacity={0.12} strokeWidth={2} isAnimationActive={false} dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, xKey, bars, height = 240, horizontal = false, colorOf, domain, format }) {
  const t = useChartTheme();
  if (!data?.length) return <Empty />;
  const category = { dataKey: xKey, type: 'category', interval: 0, ...t.axis };
  const value = { type: 'number', domain, tickFormatter: format, allowDecimals: true, ...t.axis };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 4, right: 8, left: horizontal ? 8 : -12, bottom: 0 }}>
        <CartesianGrid stroke={t.grid} horizontal={!horizontal} vertical={horizontal} />
        {horizontal ? <XAxis {...value} /> : <XAxis {...category} />}
        {horizontal ? <YAxis width={118} {...category} /> : <YAxis width={48} {...value} />}
        <Tooltip {...t.tooltip} cursor={{ fillOpacity: 0.06 }} formatter={format ? (v) => format(v) : undefined} />
        {bars.map((b) => (
          <Bar key={b.key} dataKey={b.key} name={b.name} fill={b.color} radius={3} isAnimationActive={false}>
            {colorOf && data.map((d, i) => <Cell key={i} fill={colorOf(d)} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
