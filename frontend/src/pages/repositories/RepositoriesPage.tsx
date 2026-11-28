import { RepositoriesSection } from '@/modules/repositories';
import { PageHeader } from '@/shared/layout/PageHeader';

export function RepositoriesPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <PageHeader title="Repositories" />
      <RepositoriesSection />
    </div>
  );
}
