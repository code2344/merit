import { Outlet } from 'react-router-dom';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import AppSidebar from './app-sidebar';
import AppHeader from './app-header';
export default function AppLayout() {
  return <SidebarProvider><AppSidebar /><SidebarInset><AppHeader /><main className="app-main"><Outlet /></main></SidebarInset></SidebarProvider>;
}
