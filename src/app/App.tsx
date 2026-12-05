import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthProvider';
import { LoginPage } from '../features/auth/LoginPage';
import { PasswordPage } from '../features/auth/PasswordPage';
import { HomePage } from '../features/home/HomePage';
import { ActivityFormPage } from '../features/activities/ActivityFormPage';
import { AttendancePage } from '../features/attendance/AttendancePage';
import { SyncPage } from '../features/sync/SyncPage';
import { CurriculumHomePage } from '../features/curriculum/CurriculumHomePage';
import { ScoutCurriculumPage } from '../features/curriculum/ScoutCurriculumPage';
import { SignChecklistPage } from '../features/curriculum/SignChecklistPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { ScoutListPage } from '../features/scouts/ScoutListPage';
import { ScoutFormPage } from '../features/scouts/ScoutFormPage';
import { DenAssignmentPage } from '../features/dens/DenAssignmentPage';
import { MemberAdminPage } from '../features/members/MemberAdminPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { AboutPage } from '../features/about/AboutPage';
import { RequireAuth } from './Layout';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/password" element={<PasswordPage />} />
            <Route path="/sync" element={<SyncPage />} />
            <Route path="/activities/new" element={<ActivityFormPage />} />
            <Route path="/activities/:id/edit" element={<ActivityFormPage />} />
            <Route path="/activities/:id/attendance" element={<AttendancePage />} />
            <Route path="/curriculum" element={<CurriculumHomePage />} />
            <Route path="/curriculum/scouts/:scoutId" element={<ScoutCurriculumPage />} />
            <Route path="/curriculum/check" element={<SignChecklistPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/admin/scouts" element={<ScoutListPage />} />
            <Route path="/admin/scouts/new" element={<ScoutFormPage />} />
            <Route path="/admin/scouts/:id" element={<ScoutFormPage />} />
            <Route path="/admin/dens" element={<DenAssignmentPage />} />
            <Route path="/admin/members" element={<MemberAdminPage />} />
            <Route path="/admin/settings" element={<SettingsPage />} />
            <Route path="/about" element={<AboutPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
