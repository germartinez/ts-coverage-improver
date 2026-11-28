import { FileSection } from '@/modules/repositories';
import { useParams } from 'react-router';

export function FilePage() {
  const { id = '', '*': path = '' } = useParams();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <FileSection repositoryId={id} path={path} />
    </div>
  );
}
