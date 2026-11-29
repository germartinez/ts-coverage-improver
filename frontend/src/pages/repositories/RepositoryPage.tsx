import { RepositorySection } from '@/modules/repositories';
import { useParams } from 'react-router';

export function RepositoryPage() {
  const { id = '' } = useParams<'id'>();
  return (
    <div className="flex flex-col gap-6">
      <RepositorySection id={id} tab="files" />
    </div>
  );
}
