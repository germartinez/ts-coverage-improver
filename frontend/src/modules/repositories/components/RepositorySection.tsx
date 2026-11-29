import { describeError } from '@/shared/api/http';
import { PageHeader, PageHeaderSkeleton } from '@/shared/layout/PageHeader';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { repositoryQueries } from '../api/queries';
import { useSync } from '../hooks/useSync';
import { FilesTableSkeleton } from './FilesTable';
import { RemoveRepositoryButton } from './RemoveRepositoryButton';
import { RepositoryFilesSection } from './RepositoryFilesSection';
import { SyncButton } from './SyncStatus';

export function RepositorySection({ id }: { id: string }) {
  const { data: repository, error } = useQuery(repositoryQueries.detail(id));
  const sync = useSync(id);

  if (error) {
    return <ErrorAlert title="Could not load the repository" message={describeError(error)} />;
  }
  if (!repository) {
    return (
      <>
        <div className="flex flex-col gap-3">
          <PageHeaderSkeleton back="/" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-lg" />
            <Skeleton className="h-8 w-36 rounded-lg" />
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        </div>
        <Skeleton className="h-9 w-full rounded-lg sm:max-w-md" />
        <FilesTableSkeleton />
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <PageHeader back="/" title={repository.fullName} />
        <div className="flex flex-wrap items-center gap-2">
          <RemoveRepositoryButton repository={repository} />
          <Button variant="outline" size="sm" asChild>
            <a href={repository.htmlUrl} target="_blank" rel="noreferrer">
              View on GitHub
              <ExternalLink />
            </a>
          </Button>
          <SyncButton sync={sync} />
        </div>
      </div>
      <RepositoryFilesSection repository={repository} />
    </>
  );
}
