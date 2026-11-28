import { NotFoundPage } from '@/pages/NotFoundPage';
import { Route, Routes } from 'react-router';
import { AppLayout } from './AppLayout';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
