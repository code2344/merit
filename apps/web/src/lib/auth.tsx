import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, hasSession, send, setSession, type User } from './api';

import { AuthContext } from './auth-context';
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(hasSession());
  const refresh = async () => { setUser(await api<User>('/me')); };
  useEffect(() => {
    if (hasSession()) queueMicrotask(() => { void refresh().catch(reason => {
      if (reason instanceof ApiError && reason.status === 403) {
        try {
          const saved = JSON.parse(sessionStorage.getItem('merit_user') ?? 'null') as User | null;
          if (saved?.must_change_password) { setUser(saved); return; }
        } catch { /* A malformed session is treated as signed out. */ }
      }
      setUser(null);
    }).finally(() => setLoading(false)); });
    const ended = () => setUser(null);
    window.addEventListener('merit:session-ended', ended);
    return () => window.removeEventListener('merit:session-ended', ended);
  }, []);
  const login = async (email: string, password: string) => {
    const response = await send<{ access_token: string; user: User }>('/auth/login', 'POST', { email, password });
    setSession(response.access_token);
    sessionStorage.setItem('merit_user', JSON.stringify(response.user));
    setUser(response.user);
  };
  const logout = async () => {
    try { await send('/auth/logout', 'POST'); } finally { setSession(null); sessionStorage.removeItem('merit_user'); setUser(null); }
  };
  return <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>{children}</AuthContext.Provider>;
}
