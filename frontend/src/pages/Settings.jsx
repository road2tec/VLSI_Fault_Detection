import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Badge, Card, Message, Page, Table, useLoad, when } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

const FIELDS = [
  ['simulationIntervalMs', 'Simulation update interval (ms)', 300, 5000],
  ['offlineTimeoutSec', 'ESP32 disconnect timeout (s)', 3, 120],
  ['retentionDays', 'Keep sensor readings for (days)', 1, 3650],
];
const NEW_USER = { username: '', password: '', role: 'operator' };

export default function Settings() {
  const { user, theme, setTheme, refresh } = useApp();
  const admin = user.role === 'admin';
  const settings = useLoad(() => api.get('/settings'), []);
  const system = useLoad(() => api.get('/system'), []);
  const users = useLoad(() => (admin ? api.get('/users') : Promise.resolve([])), []);
  const [form, setForm] = useState({});
  const [pw, setPw] = useState({ current: '', next: '' });
  const [newUser, setNewUser] = useState(NEW_USER);
  const [confirming, setConfirming] = useState('');
  const [msg, setMsg] = useState({});

  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const act = async (fn, ok) => {
    setMsg({});
    try {
      const r = await fn();
      setMsg({ ok: typeof ok === 'function' ? ok(r) : ok });
      return true;
    } catch (e) {
      setMsg({ error: e.message });
      return false;
    }
  };
  const clearData = async (m) => {
    setConfirming('');
    await act(() => api.post('/maintenance/clear', { mode: m }), (r) => `Deleted ${r.deleted} ${m} records.`);
    system.reload();
    refresh();
  };
  const removeUser = async (u) => {
    if (confirming !== u._id) return setConfirming(u._id);
    setConfirming('');
    if (await act(() => api.del(`/users/${u._id}`), 'Account removed.')) users.reload();
  };

  return (
    <Page heading="Settings">
      <Message {...msg} />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card heading="Application">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act(() => api.put('/settings', form), 'Settings saved.'); }}>
            {FIELDS.map(([k, label, min, max]) => (
              <label key={k} className="flex items-center justify-between gap-3 text-sm">
                {label}
                <input className="input w-28" type="number" min={min} max={max} required disabled={!admin} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </label>
            ))}
            <button className="btn btn-primary" disabled={!admin}>Save settings</button>
          </form>
          <div className="mt-4 flex items-center justify-between text-sm">
            Theme
            <button className="btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Switch to light' : 'Switch to dark'}</button>
          </div>
        </Card>

        <Card heading="System status" right={<button className="btn !py-1" onClick={system.reload}>Refresh</button>}>
          {system.data ? (
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge tone={system.data.mongo.connected ? 'healthy' : 'critical'}>MongoDB {system.data.mongo.database} @ {system.data.mongo.host}</Badge>
                <Badge tone={system.data.ml ? 'healthy' : 'critical'}>ML service {system.data.ml ? `v${system.data.ml.version}` : 'offline'}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-x-4">
                {Object.entries(system.data.collections).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-100 py-1 dark:border-slate-800"><span className="font-mono text-xs">{k}</span><span>{v}</span></div>
                ))}
              </div>
            </div>
          ) : <Message error={system.error} />}
        </Card>

        <Card heading="Change password">
          <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api.post('/users/password', pw), 'Password changed.')) setPw({ current: '', next: '' });
          }}>
            <input className="input" type="password" autoComplete="current-password" placeholder="Current password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            <input className="input" type="password" autoComplete="new-password" placeholder="New password (8+)" required minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            <button className="btn btn-primary">Update</button>
          </form>
        </Card>

        {admin && (
          <Card heading="Delete stored records">
            <p className="mb-2 text-sm text-slate-500">Removes readings, predictions, faults, alerts, relay logs and test sessions of one mode. This cannot be undone.</p>
            <div className="flex flex-wrap gap-2">
              {['simulation', 'hardware'].map((m) => (confirming === m
                ? <button key={m} className="btn btn-danger" onClick={() => clearData(m)}>Confirm: delete all {m} data</button>
                : <button key={m} className="btn" onClick={() => setConfirming(m)}>Clear {m} data</button>))}
              {confirming && <button className="btn" onClick={() => setConfirming('')}>Cancel</button>}
            </div>
          </Card>
        )}
      </div>

      {admin && (
        <Card heading="User accounts">
          <form className="mb-3 flex flex-wrap gap-2" onSubmit={async (e) => {
            e.preventDefault();
            if (await act(() => api.post('/users', newUser), 'Account created.')) { setNewUser(NEW_USER); users.reload(); }
          }}>
            <input className="input" placeholder="Username" autoComplete="off" required minLength={3} value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} />
            <input className="input" type="password" autoComplete="new-password" placeholder="Password (8+)" required minLength={8} value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
            <select className="input" aria-label="Role" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
              <option value="operator">Operator</option>
              <option value="admin">Administrator</option>
            </select>
            <button className="btn btn-primary">Add user</button>
          </form>
          <Table rows={users.data} columns={[
            { label: 'Username', render: (u) => u.username },
            { label: 'Role', render: (u) => u.role },
            { label: 'Last sign-in', render: (u) => when(u.lastLoginAt) },
            { label: 'Action', render: (u) => (u.username === user.username ? 'You'
              : <button className="btn !py-1" onClick={() => removeUser(u)}>{confirming === u._id ? 'Confirm remove' : 'Remove'}</button>) },
          ]} />
        </Card>
      )}
    </Page>
  );
}
