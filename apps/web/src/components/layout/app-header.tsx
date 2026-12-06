import { SidebarTrigger } from '@/components/ui/sidebar';
import { useAuth } from '@/lib/use-auth';
export default function AppHeader() {
  const { user, logout } = useAuth();
  return <header className="app-header"><SidebarTrigger /><span className="header-label">{user?.display_name}</span><button className="text-button" onClick={() => void logout()}>Sign out</button></header>;
}
