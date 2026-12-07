import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from '@/components/layout/app-layout';
import { AuthProvider } from '@/lib/auth';
import { useAuth } from '@/lib/use-auth';
import Overview from '@/pages/overview';
import Courses from '@/pages/courses';
import CourseDetail from '@/pages/course-detail';
import Assessments from '@/pages/assessments';
import AssessmentDetail from '@/pages/assessment-detail';
import Evidence from '@/pages/evidence';
import Analysis from '@/pages/analysis';
import Settings, { RequiredPasswordChange } from '@/pages/settings';
import Login from '@/pages/login';
import ResetPassword from '@/pages/reset-password';

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading-screen">Opening merit…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_change_password) return <Navigate to="/change-password" replace />;
  return <AppLayout />;
}
function PasswordGate() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!user.must_change_password) return <Navigate to="/" replace />;
  return <RequiredPasswordChange />;
}
export default function App() {
  return <AuthProvider><BrowserRouter><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/change-password" element={<PasswordGate />} />
    <Route element={<Protected />}>
      <Route index element={<Overview />} />
      <Route path="courses" element={<Courses />} />
      <Route path="courses/:id" element={<CourseDetail />} />
      <Route path="assessments" element={<Assessments />} />
      <Route path="assessments/:id" element={<AssessmentDetail />} />
      <Route path="evidence" element={<Evidence />} />
      <Route path="analysis" element={<Analysis />} />
      <Route path="settings" element={<Settings />} />
    </Route>
  </Routes></BrowserRouter></AuthProvider>;
}
