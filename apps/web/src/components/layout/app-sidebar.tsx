import { BarChart3, BookOpen, ClipboardList, FolderOpen, LayoutDashboard, Settings } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { Sidebar, SidebarContent, SidebarHeader, SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
const navigation = [
  { title: 'Overview', url: '/', icon: LayoutDashboard },
  { title: 'Classes', url: '/courses', icon: BookOpen },
  { title: 'Assessments', url: '/assessments', icon: ClipboardList },
  { title: 'Evidence', url: '/evidence', icon: FolderOpen },
  { title: 'Analysis', url: '/analysis', icon: BarChart3 },
  { title: 'Settings', url: '/settings', icon: Settings },
];
export default function AppSidebar() {
  return <Sidebar collapsible="icon"><SidebarHeader><NavLink to="/" className="brand sidebar-brand">merit</NavLink></SidebarHeader>
    <SidebarContent><SidebarGroup><SidebarMenu>{navigation.map(item => <SidebarMenuItem key={item.url}>
      <NavLink to={item.url} end={item.url === '/'} className="block">{({ isActive }) => <SidebarMenuButton isActive={isActive} tooltip={item.title}><item.icon /><span>{item.title}</span></SidebarMenuButton>}</NavLink>
    </SidebarMenuItem>)}</SidebarMenu></SidebarGroup></SidebarContent>
  </Sidebar>;
}
