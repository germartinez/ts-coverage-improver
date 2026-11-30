import { describeError } from '@/shared/api/http';
import { cn } from '@/shared/lib/cn';
import { PageHeader, PageHeaderSkeleton } from '@/shared/layout/PageHeader';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { Fragment } from 'react';
import { repositoryQueries } from '../api/queries';
import { fileUrl } from '../lib/paths';
import { COVERAGE_METRICS, coverageTone } from '../model/files';
import { useCoverageThreshold } from '../hooks/useCoverageThreshold';
import { CoverageValue } from './CoverageCounts';
import { ImprovementCard } from './ImprovementCard';

export function FileSection({ repositoryId, path }: { repositoryId: string; path: string }) {
  const { data: repository, error } = useQuery(repositoryQueries.detail(repositoryId));
  const commitSha = useQuery(repositoryQueries.file(repositoryId, path)).data?.commitSha ?? null;

  if (error) {
    return <ErrorAlert title="Could not load the repository" message={describeError(error)} />;
  }
  if (!repository) {
    return (
      <>
        <PageHeaderSkeleton back={`/repositories/${repositoryId}`} actions />
        <div className="space-y-6">
          <FileDetails repositoryId={repositoryId} path={path} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        back={`/repositories/${repository.id}`}
        title={<span className="whitespace-normal">{breakAfterSlashes(repository.fullName)}</span>}
        subtitle={<span className="whitespace-normal">{breakAfterSlashes(path)}</span>}
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href={fileUrl(repository, path, commitSha)} target="_blank" rel="noreferrer">
              View on GitHub
              <ExternalLink />
            </a>
          </Button>
        }
      />
      <div className="space-y-6">
        <FileDetails repositoryId={repository.id} path={path} />
      </div>
    </>
  );
}

function breakAfterSlashes(text: string) {
  return text.split('/').map((part, index, parts) => (
    <Fragment key={index}>
      {part}
      {index < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </Fragment>
  ));
}

function FileDetails({ repositoryId, path }: { repositoryId: string; path: string }) {
  return (
    <>
      <CoverageMetrics repositoryId={repositoryId} path={path} />
      <ImprovementCard repositoryId={repositoryId} path={path} />
    </>
  );
}

function CoverageMetrics({ repositoryId, path }: { repositoryId: string; path: string }) {
  const { data, isPending } = useQuery(repositoryQueries.file(repositoryId, path));
  const threshold = useCoverageThreshold();
  const file = data?.file;
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {COVERAGE_METRICS.map(({ key, label }) => (
        <div key={key} className="rounded-lg border p-4">
          <p className="text-sm text-muted-foreground">{label}</p>
          {isPending ? (
            <Skeleton className="mt-2 h-7 w-16" />
          ) : file?.coverage ? (
            <CoverageValue
              percent={file.coverage[key]}
              count={file.counts?.[key]}
              className="mt-1 items-start"
              percentClassName={cn(
                'text-2xl font-semibold',
                coverageTone(file.coverage[key], threshold),
              )}
            />
          ) : (
            <p className="mt-1 text-2xl font-semibold text-muted-foreground" title="Not measured">
              —
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
