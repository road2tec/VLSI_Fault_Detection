import { Activity, BarChart3, BrainCircuit, Cpu, FlaskConical, History, LayoutDashboard, LogOut, Menu, Moon, Network, Settings, SlidersHorizontal, Sun, Usb, X } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { circuitState, useApp } from '../store.jsx';
import { Badge, Message } from './ui.jsx';

export const NAV = [
  ['/', 'Dashboard', LayoutDashboard],
  ['/circuit-test', 'Live Circuit Test', Cpu],
  ['/live', 'Live Monitoring', Activity],
  ['/simulation', 'Fault Simulation Lab', FlaskConical],
  ['/circuit', 'Circuit Visualization', Network],
  ['/hardware', 'Hardware Connection', Usb],
  ['/analysis', 'ML Analysis', BrainCircuit],
  ['/history', 'Fault History', History],
  ['/calibration', 'Sensor Calibration', SlidersHorizontal],
  ['/reports', 'Reports & Analytics', BarChart3],
  ['/devices', 'Device Management', Cpu],
  ['/settings', 'Settings', Settings],
];

export default function Layout({ children }) {
  const { user, logout, theme, setTheme, mode, setMode, live, online, error } = useApp();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const state = circuitState(live, mode);
  // The switch-demo board is really connected, but it has no sensors: say both.
  const board = (live?.devices ?? []).some((d) => ['esp32-switch', 'esp32-lines'].includes(d.deviceId) && d.online);

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-3">
      {NAV.map(([to, label, Icon]) => (
        <NavLink key={to} to={to} end onClick={() => setOpen(false)}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${isActive ? 'bg-cyan-600 text-white' : 'hover:bg-slate-200 dark:hover:bg-slate-800'}`}>
          <Icon size={17} /> {label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen">
      {open && <div className="fixed inset-0 z-20 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-950 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
          <div>
            <div className="font-semibold text-cyan-600 dark:text-cyan-400">VLSI Fault Monitor</div>
            <div className="text-xs text-slate-500">ML-based fault detection</div>
          </div>
          <button className="lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X size={20} /></button>
        </div>
        {nav}
        <div className="border-t border-slate-200 p-3 text-sm dark:border-slate-800">
          <div className="mb-2 truncate text-slate-500">{user.username} · {user.role}</div>
          <button className="btn w-full" onClick={logout}><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
          <button className="lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={22} /></button>
          <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm dark:border-slate-700" role="group" aria-label="Operating mode">
            {['simulation', 'hardware'].map((m) => (
              <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
                className={`px-3 py-1.5 capitalize ${mode === m ? 'bg-cyan-600 text-white' : ''}`}>{m}</button>
            ))}
          </div>
          {board && !(mode === 'hardware' && state.connected)
            ? <>
                <Badge tone="healthy">ESP32 connected</Badge>
                {mode === 'simulation' && pathname !== '/circuit-test' && <Badge tone={state.tone}>{state.label}</Badge>}
              </>
            : <Badge tone={state.tone}>{state.label}</Badge>}
          <div className="ml-auto flex items-center gap-3">
            {!online && <Badge tone="critical">Server offline</Badge>}
            <button className="btn !p-2" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>
        <main className="space-y-3 p-4">
          <Message error={error} />
          {children}
        </main>
      </div>
    </div>
  );
}
