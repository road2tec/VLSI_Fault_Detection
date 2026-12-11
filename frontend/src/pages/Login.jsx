import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Message } from '../components/ui.jsx';
import { useApp } from '../store.jsx';

export default function Login() {
  const { login } = useApp();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' });
  const [registering, setRegistering] = useState(false);
  const creating = needsSetup || registering;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/auth/status').then((s) => setNeedsSetup(s.needsSetup), (e) => setError(e.message));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (creating && form.password !== form.confirm) return setError('Passwords do not match');
    setBusy(true);
    setError('');
    try {
      login(await api.post(needsSetup ? '/auth/setup' : registering ? '/auth/register' : '/auth/login', form));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const field = (key, label, type, autoComplete) => (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-500">{label}</span>
      <input className="input w-full" type={type} autoComplete={autoComplete} required value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 to-cyan-100 p-4 dark:from-slate-950 dark:to-cyan-950">
      <form onSubmit={submit} className="card fade-in w-full max-w-sm space-y-4 !p-6">
        <div>
          <h1 className="text-xl font-semibold">VLSI Fault Monitor</h1>
          <p className="text-sm text-slate-500">
            {needsSetup ? 'First run: create the administrator account.' : registering ? 'Register to receive fault e-mails.' : 'Sign in to continue.'}
          </p>
        </div>
        <Message error={error} />
        {field('username', 'Username', 'text', 'username')}
        {registering && field('email', 'E-mail', 'email', 'email')}
        {field('password', creating ? 'Password (at least 8 characters)' : 'Password', 'password', creating ? 'new-password' : 'current-password')}
        {creating && field('confirm', 'Confirm password', 'password', 'new-password')}
        <button className="btn btn-primary w-full" disabled={busy}>{needsSetup ? 'Create account' : registering ? 'Register' : 'Sign in'}</button>
        {!needsSetup && (
          <button type="button" className="w-full text-sm text-cyan-600 underline" onClick={() => { setRegistering(!registering); setError(''); }}>
            {registering ? 'Already registered? Sign in' : 'New user? Register'}
          </button>
        )}
      </form>
    </div>
  );
}
