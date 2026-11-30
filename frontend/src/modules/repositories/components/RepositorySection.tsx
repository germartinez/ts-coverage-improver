import { describeError } from '@/shared/api/http';
import { PageHeader, PageHeaderSkeleton } from '@/shared/layout/PageHeader';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { TabLinks } from '@/shared/ui-kit/TabLinks';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { repositoryQueries } from '../api/queries';
import { useScan } from '../hooks/useScan';
import { useSync } from '../hooks/useSync';
import { isActive } from '../model/job';
import { currentRepositoryJob } from '../model/steps';
import { FilesTableSkeleton } from './FilesTable';
import { RemoveRepositoryButton } from './RemoveRepositoryButton';
import { RepositoryFilesSection } from './RepositoryFilesSection';
import { SyncButton } from './SyncStatus';
import { TestVariablesPanel } from './TestVariablesPanel';

export type RepositoryTab = 'files' | 'test-variables';

export function RepositorySection({ id, tab }: { id: string; tab: RepositoryTab }) {
  const { data: repository, error } = useQuery(repositoryQueries.detail(id));
  const sync = useSync(id);
  const scan = useScan(id);
  const base = `/repositories/${id}`;
  const running = isActive(currentRepositoryJob(sync.latest.data, scan.data));

  if (error) {
    return <ErrorAlert title="Could not load the repository" message={describeError(error)} />;
  }

  return (
    <>
      {repository ? (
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
            <SyncButton sync={sync} running={running} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <PageHeaderSkeleton back="/" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-lg" />
            <Skeleton className="h-8 w-36 rounded-lg" />
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        </div>
      )}
      <TabLinks
        label="Repository sections"
        tabs={[
          { to: base, end: true, label: 'Files' },
          { to: `${base}/test-variables`, label: 'Test variables' },
        ]}
      />
      {tab === 'test-variables' ? (
        <TestVariablesPanel repositoryId={id} />
      ) : repository ? (
        <RepositoryFilesSection repository={repository} />
      ) : (
        <>
          <Skeleton className="h-9 w-full rounded-lg sm:max-w-md" />
          <FilesTableSkeleton />
        </>
      )}
    </>
  );
}
