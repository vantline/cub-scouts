import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../features/auth/AuthProvider';
import { LoginPage } from '../features/auth/LoginPage';
import { PasswordPage } from '../features/auth/PasswordPage';
import { HomePage } from '../features/home/HomePage';
import { ActivityFormPage } from '../features/activities/ActivityFormPage';
import { AttendancePage } from '../features/attendance/AttendancePage';
import { SyncPage } from '../features/sync/SyncPage';
import { CurriculumHomePage } from '../features/curriculum/CurriculumHomePage';
import { ItemCompletionPage } from '../features/curriculum/ItemCompletionPage';
import { ScoutCurriculumPage } from '../features/curriculum/ScoutCurriculumPage';
import { ReportsPage } from '../features/reports/ReportsPage';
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
            <Route path="/curriculum/items/:itemId" element={<ItemCompletionPage />} />
            <Route path="/curriculum/scouts/:scoutId" element={<ScoutCurriculumPage />} />
            <Route path="/reports" element={<ReportsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
