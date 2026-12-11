import { useState } from 'react';
import { api } from '../api.js';
import { Badge, Card, Message, Page, Table, title, useLoad, when } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

const EMPTY = { deviceId: '', name: '', location: '' };

export default function Devices() {
  const { user, live, refresh } = useApp();
  const status = (live?.devices ?? []).map((d) => `${d.deviceId}${d.online}`).join();
  const { data, error, reload } = useLoad(() => api.get('/devices'), [status]);
  const [form, setForm] = useState(EMPTY);
  const [edit, setEdit] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [msg, setMsg] = useState({});

  const act = async (fn, ok) => {
    setMsg({});
    try { await fn(); setMsg({ ok }); reload(); refresh(); return true; } catch (e) { setMsg({ error: e.message }); return false; }
  };
  const editable = (d, key) => (edit?._id === d._id
    ? <input className="input w-36 !py-1" aria-label={key} value={edit[key] ?? ''} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} />
    : d[key] || '—');
  const save = async (d) => {
    if (await act(() => api.patch(`/devices/${d._id}`, { name: edit.name ?? '', location: edit.location ?? '' }), 'Saved.')) setEdit(null);
  };

  return (
    <Page heading="Device Management" actions={<button className="btn" onClick={reload}>Refresh</button>}>
      <Message error={msg.error || error} ok={msg.ok} />
      <Card heading="Register a device">
        <p className="mb-2 text-sm text-slate-500">An ESP32 also registers itself on its first report. The ID must match DEVICE_ID in secrets.h.</p>
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => api.post('/devices', form), 'Device registered.')) setForm(EMPTY);
        }}>
          <input className="input" placeholder="Device ID" required value={form.deviceId} onChange={(e) => setForm({ ...form, deviceId: e.target.value })} />
          <input className="input" placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          <button className="btn btn-primary">Register</button>
        </form>
      </Card>
      <Card heading="Devices">
        <Table rows={data} empty="No devices yet." columns={[
          { label: 'ID', render: (d) => <span className="font-mono">{d.deviceId}</span> },
          { label: 'Name', render: (d) => editable(d, 'name') },
          { label: 'Location', render: (d) => editable(d, 'location') },
          { label: 'Status', render: (d) => <Badge tone={d.online ? 'healthy' : 'offline'}>{d.online ? 'Connected' : 'Disconnected'}</Badge> },
          { label: 'Relay (last reported)', render: (d) => (d.relayClosed === undefined ? '—' : d.relayClosed ? 'Closed' : 'Open') },
          { label: 'State (last reported)', render: (d) => title(d.confirmed) },
          { label: 'Last seen', render: (d) => when(d.lastSeen) },
          { label: 'Actions', render: (d) => (
            <div className="flex gap-1">
              {edit?._id === d._id ? (
                <>
                  <button className="btn btn-primary !py-1" onClick={() => save(d)}>Save</button>
                  <button className="btn !py-1" onClick={() => setEdit(null)}>Cancel</button>
                </>
              ) : <button className="btn !py-1" onClick={() => setEdit(d)}>Edit</button>}
              {user.role === 'admin' && (confirming === d._id ? (
                <button className="btn btn-danger !py-1" onClick={() => { setConfirming(null); act(() => api.del(`/devices/${d._id}`), 'Device removed. Its history is kept.'); }}>Confirm remove</button>
              ) : <button className="btn !py-1" onClick={() => setConfirming(d._id)}>Remove</button>)}
            </div>
          ) },
        ]} />
        <p className="mt-2 text-xs text-slate-500">There is no remote relay reset: a tripped relay is reset only with the push-button on the board.</p>
      </Card>
    </Page>
  );
}
