import { NotFoundPage } from '@/pages/NotFoundPage';
import { RepositoriesPage } from '@/pages/repositories/RepositoriesPage';
import { RepositoryPage } from '@/pages/repositories/RepositoryPage';
import { Route, Routes } from 'react-router';
import { AppLayout } from './AppLayout';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<RepositoriesPage />} />
        <Route path="repositories/:id" element={<RepositoryPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
