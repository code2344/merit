import { createContext } from 'react';
import type { User } from './api';
export type Auth = { user: User | null; loading: boolean; login: (email: string, password: string) => Promise<void>; logout: () => Promise<void>; refresh: () => Promise<void> };
export const AuthContext = createContext<Auth | null>(null);
