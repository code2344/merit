import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { send } from '@/lib/api';
export default function ResetPassword() {
  const [params] = useSearchParams(); const token = params.get('token') ?? '';
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (password !== confirm) { setError('Passwords do not match'); return; }
    setBusy(true); setError('');
    try { await send('/auth/reset-password', 'POST', { reset_token: token, new_password: password }); setDone(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not set password'); }
    finally { setBusy(false); }
  }
  return <div className="login-screen"><div className="login-panel"><div className="brand">merit</div><h1>Set your password.</h1>
    {done ? <><p>Your password is ready.</p><Link className="button primary" to="/login">Sign in</Link></> : !token ? <p>This setup link is missing its token.</p> : <form className="form-stack" onSubmit={submit}><label>New password<input type="password" autoComplete="new-password" required minLength={12} value={password} onChange={event => setPassword(event.target.value)} /></label><label>Confirm password<input type="password" autoComplete="new-password" required minLength={12} value={confirm} onChange={event => setConfirm(event.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button></form>}
  </div></div>;
}
