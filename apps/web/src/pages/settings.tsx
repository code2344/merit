import { useState, type FormEvent } from 'react';
import { api, send, setSession } from '@/lib/api';
import { useAuth } from '@/lib/use-auth';
import { Notice, PageHead } from '@/components/page-parts';
import GradingScales from '@/components/grading-scales';
export function PasswordForm({ required = false }: { required?: boolean }) {
  const [current, setCurrent] = useState(''); const [next, setNext] = useState(''); const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); if (next !== confirm) { setError('New passwords do not match'); return; }
    setBusy(true); setError('');
    try { await send('/auth/change-password', 'POST', { current_password: current, new_password: next }); setSession(null); window.location.assign('/login'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not change password'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="form-stack narrow-form"><h2>{required ? 'Set a new password' : 'Change password'}</h2>{required && <p>Set your own password to continue.</p>}
    <label>Current password<input required type="password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} /></label>
    <label>New password<input required type="password" autoComplete="new-password" minLength={12} value={next} onChange={event => setNext(event.target.value)} /></label>
    <label>Confirm new password<input required type="password" autoComplete="new-password" minLength={12} value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></form>;
}
export function RequiredPasswordChange() { return <div className="login-screen"><div className="login-panel"><div className="brand">merit</div><PasswordForm required /></div></div>; }
export default function Settings() {
  const { user, refresh, logout } = useAuth();
  const [name, setName] = useState(user?.display_name ?? ''); const [username, setUsername] = useState(user?.username ?? '');
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await send('/me', 'PATCH', { display_name: name.trim(), username: username.trim() }); await refresh(); setMessage('Profile saved'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save profile'); }
    finally { setBusy(false); }
  }
  async function exportData() {
    try { const data = await api<unknown>('/me/export'); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'merit-export.json'; link.click(); URL.revokeObjectURL(url); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not export data'); }
  }
  return <div className="page-stack"><PageHead title="Settings" description="Your profile and account." />{error && <Notice message={error} />}{message && <p className="success-note" role="status">{message}</p>}
    <section className="detail-section"><form onSubmit={save} className="form-stack narrow-form"><h2>Profile</h2><label>Display name<input required value={name} onChange={event => setName(event.target.value)} /></label><label>Username<input required value={username} onChange={event => setUsername(event.target.value)} /></label><label>Email<input disabled value={user?.email ?? ''} /></label><button className="button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></form></section>
    <section className="detail-section"><PasswordForm /></section>
    <section className="detail-section"><GradingScales /></section>
    <section className="detail-section"><h2>Your data</h2><p className="muted">Download your classes, assessments, results and file records as JSON.</p><button className="button" onClick={() => void exportData()}>Download export</button></section>
    <button className="text-button" onClick={() => void logout()}>Sign out</button>
  </div>;
}
