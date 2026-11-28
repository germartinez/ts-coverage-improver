import { describeError } from '@/shared/api/http';
import { PageHeader, PageHeaderSkeleton } from '@/shared/layout/PageHeader';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { repositoryQueries } from '../api/queries';
import { FilesTableSkeleton } from './FilesTable';
import { RepositoryFilesSection } from './RepositoryFilesSection';

export function RepositorySection({ id }: { id: string }) {
  const { data: repository, error } = useQuery(repositoryQueries.detail(id));

  if (error) {
    return <ErrorAlert title="Could not load the repository" message={describeError(error)} />;
  }
  if (!repository) {
    return (
      <>
        <PageHeaderSkeleton back="/" actions />
        <Skeleton className="h-8 w-full rounded-lg sm:max-w-md" />
        <FilesTableSkeleton />
      </>
    );
  }

  return (
    <>
      <PageHeader
        back="/"
        title={repository.fullName}
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href={repository.htmlUrl} target="_blank" rel="noreferrer">
              View on GitHub
              <ExternalLink />
            </a>
          </Button>
        }
      />
      <RepositoryFilesSection repository={repository} />
    </>
  );
}
