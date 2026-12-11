import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { SOCKET_URL, api, getToken, setUnauthorizedHandler } from './api.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
const stored = (k, d) => localStorage.getItem(k) ?? d;

export function AppProvider({ children }) {
  const [user, setUser] = useState(() => (getToken() ? JSON.parse(stored('user', 'null')) : null));
  const [theme, setTheme] = useState(() => stored('theme', 'dark'));
  const [mode, setMode] = useState(() => stored('mode', 'simulation'));
  const [live, setLive] = useState(null);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme', theme);
  }, [theme]);
  useEffect(() => localStorage.setItem('mode', mode), [mode]);

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
    setLive(null);
  }, []);
  useEffect(() => setUnauthorizedHandler(logout), [logout]);

  const login = (data) => {
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
  };

  const refresh = useCallback(async () => {
    try {
      setLive(await api.get(`/live?mode=${mode}`));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [mode]);

  useEffect(() => {
    if (!user) return undefined;
    setLive(null);
    refresh();
    const socket = io(SOCKET_URL, { auth: { token: getToken() } });
    const patch = (fn) => setLive((l) => (l && l.mode === mode ? { ...l, ...fn(l) } : l));
    socket.on('connect', () => { setOnline(true); refresh(); });
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', () => setOnline(false));
    socket.on('reading', (r) => {
      if (r.mode !== mode) return;
      patch((l) => ({
        latest: r,
        history: [...(l.latest && l.latest.deviceId !== r.deviceId ? [] : l.history), r].slice(-120),
      }));
    });
    socket.on('fault', (f) => f.mode === mode && patch((l) => ({ totalFaults: l.totalFaults + 1 })));
    socket.on('alert', (a) => a.mode === mode && patch((l) => ({
      alerts: [a, ...l.alerts].slice(0, 8),
      criticalAlerts: l.criticalAlerts + (a.level === 'critical' ? 1 : 0),
    })));
    socket.on('alert_ack', refresh);
    socket.on('device', (d) => patch((l) => ({ devices: [...l.devices.filter((x) => x.deviceId !== d.deviceId), d] })));
    socket.on('simulation', (s) => patch(() => ({ simulation: s })));
    socket.on('system', (s) => patch(() => ({ mongo: s.mongo })));
    socket.on('simulation_error', (e) => setError(`Simulation: ${e.message}`));
    return () => socket.close();
  }, [user, mode, refresh]);

  const value = { user, login, logout, theme, setTheme, mode, setMode, live, online, error, setError, refresh };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** One place that decides what colour and label the current circuit state gets. */
export function circuitState(live, mode) {
  const latest = live?.latest;
  const devices = live?.devices ?? [];
  const device = devices.find((d) => d.deviceId === latest?.deviceId);
  const anyOnline = devices.some((d) => d.online);
  const connected = mode === 'simulation' ? Boolean(latest) : Boolean(device?.online);
  if (!connected) {
    return { tone: 'offline', connected: false, anyOnline, label: mode === 'hardware' ? 'Hardware disconnected' : 'No data yet', code: null, latest: null, info: null, device };
  }
  // Latched or confirmed verdict wins; a single unconfirmed window never does.
  const code = latest.confirmed;
  const info = live.faultCatalogue[code];
  return { tone: info.severity, connected, anyOnline, label: info.name, code, latest, info, device };
}
