import { Card, Page, TONES, fmt, pct } from '../components/ui.jsx';
import { circuitState, useApp } from '../store.jsx';

function Block({ x, y, w = 118, h = 58, name, value, color }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="10" className="fill-white dark:fill-slate-900" stroke={color} strokeWidth="2" />
      <text x={x + w / 2} y={y + 22} textAnchor="middle" className="fill-slate-800 text-[12px] font-semibold dark:fill-slate-100">{name}</text>
      <text x={x + w / 2} y={y + 42} textAnchor="middle" className="fill-slate-500 text-[12px]">{value}</text>
    </g>
  );
}

export default function Circuit() {
  const { live, mode } = useApp();
  const s = circuitState(live, mode);
  const r = s.latest;
  const color = TONES[s.tone].hex;
  const closed = r?.relayClosed ?? false;
  const flowing = closed && r.current > 0.02;
  const speed = flowing ? `${Math.max(0.25, Math.min(2, 0.3 / r.current))}s` : '0s';

  const wire = (d, energised) => (
    <>
      <path d={d} fill="none" stroke={energised ? color : '#64748b'} strokeWidth="4" opacity={energised ? 0.45 : 0.3} />
      {energised && flowing && <path d={d} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" className="flow" style={{ animationDuration: speed }} />}
    </>
  );
  const signal = (d) => <path d={d} fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 4" />;

  return (
    <Page heading="Circuit Visualization" sub={`${s.label}${r ? ` · confidence ${r.latched ? 'latched' : pct(r.confidence)}` : ''}`}>
      <Card>
        <div className="overflow-x-auto">
          <svg viewBox="0 0 880 440" className="min-w-[640px]" role="img"
            aria-label={`Circuit diagram. State: ${s.label}. Relay ${r ? (closed ? 'closed' : 'open') : 'unknown'}.`}>
            {wire('M138 90 H220', Boolean(r))}
            {wire('M338 90 H420', Boolean(r))}
            {wire('M538 90 H670', closed)}
            {wire('M729 119 V200', closed)}
            {wire('M670 232 H79 V119', closed)}

            {signal('M279 119 V325 H380')}
            {signal('M600 96 V180 H450 V300')}
            {signal('M729 264 V330 H658')}
            {signal('M540 345 H520')}
            {signal('M479 119 V160 H410 V300')}

            <Block x={20} y={61} name="Power supply" value="12 V, 1.5 A limit" color={color} />
            <Block x={220} y={61} name="Current sensor" value={r ? `${fmt(r.current, 3)} A` : 'ACS712'} color={color} />
            <Block x={420} y={61} name="Relay" value={r ? (closed ? 'CLOSED' : 'OPEN') : '—'} color={r && !closed ? TONES.critical.hex : color} />
            <g>
              <circle cx="600" cy="90" r="6" fill={color} />
              <text x="600" y="55" textAnchor="middle" className="fill-slate-800 text-[12px] font-semibold dark:fill-slate-100">Voltage sensor</text>
              <text x="600" y="72" textAnchor="middle" className="fill-slate-500 text-[12px]">{r ? `${fmt(r.voltage)} V` : 'divider'}</text>
            </g>
            <Block x={670} y={61} name="Fault switches" value="injection network" color={color} />
            <Block x={670} y={200} h={64} name="Circuit under test" value={r ? `${fmt(r.power)} W` : 'load bank'} color={color} />
            <Block x={540} y={301} name="Temperature" value={r ? `${fmt(r.temperature, 1)} °C` : 'LM35'} color={color} />
            <Block x={380} y={300} w={140} h={80} name="ESP32" value={mode === 'simulation' ? 'simulated' : s.connected ? 'online' : 'offline'} color={color} />

            <text x="440" y="415" textAnchor="middle" fill={color} className="text-[16px] font-bold">{s.label.toUpperCase()}</text>
            <text x="440" y="435" textAnchor="middle" className="fill-slate-500 text-[11px]">Solid: load current path · Dashed: sensing and control signals</text>
          </svg>
        </div>
      </Card>
      {s.info && (
        <Card heading="What this means">
          <p className="text-sm">{s.info.cause}</p>
          <p className="mt-1 text-sm text-slate-500">{s.info.solution}</p>
        </Card>
      )}
    </Page>
  );
}
