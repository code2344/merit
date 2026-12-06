import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/lib/use-auth';

export default function Login() {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (user) return <Navigate to={user.must_change_password ? '/change-password' : '/'} replace />;
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try { await login(email, password); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not sign in'); }
    finally { setBusy(false); }
  }
  return <div className="login-screen"><div className="login-panel">
    <div className="brand">merit</div>
    <h1>Your work, in view.</h1>
    <p>Sign in to see your classes, assessments and results.</p>
    <form onSubmit={submit} className="form-stack">
      <label>Email<input autoComplete="email" type="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
      <label>Password<input autoComplete="current-password" type="password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </div></div>;
}
