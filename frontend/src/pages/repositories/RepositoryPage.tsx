import { RepositorySection } from '@/modules/repositories';
import { useParams } from 'react-router';

export function RepositoryPage() {
  const { id = '' } = useParams<'id'>();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <RepositorySection id={id} />
    </div>
  );
}
