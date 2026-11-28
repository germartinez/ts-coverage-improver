import { describeError } from '@/shared/api/http';
import { PageHeader, PageHeaderSkeleton } from '@/shared/layout/PageHeader';
import { ErrorAlert } from '@/shared/ui-kit/ErrorAlert';
import { Button } from '@/shared/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import {
  ExternalLink,
  FlaskConical,
  GitPullRequest,
  type LucideIcon,
  ScanSearch,
  Sparkles,
} from 'lucide-react';
import { repositoryQueries } from '../api/queries';
import { fileUrl } from '../lib/paths';
import { COVERAGE_METRICS } from '../model/files';
import { IMPROVEMENT_STEPS, type ImprovementStepId } from '../model/steps';
import { ImproveCoverageButton } from './ImproveCoverageButton';

export function FileSection({ repositoryId, path }: { repositoryId: string; path: string }) {
  const { data: repository, error } = useQuery(repositoryQueries.detail(repositoryId));

  if (error) {
    return <ErrorAlert title="Could not load the repository" message={describeError(error)} />;
  }
  if (!repository) {
    return (
      <>
        <PageHeaderSkeleton back={`/repositories/${repositoryId}`} actions />
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto">
          <FileDetails path={path} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        back={`/repositories/${repository.id}`}
        title={
          <span className="whitespace-normal">
            <span className="text-muted-foreground">
              {breakAfterSlashes(`${repository.fullName}/`)}
            </span>
            <span>{breakAfterSlashes(path)}</span>
          </span>
        }
        actions={
          <Button variant="outline" size="sm" asChild>
            <a href={fileUrl(repository, path)} target="_blank" rel="noreferrer">
              View on GitHub
              <ExternalLink />
            </a>
          </Button>
        }
      />
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto">
        <FileDetails path={path} />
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

function FileDetails({ path }: { path: string }) {
  return (
    <>
      <CoverageMetrics />
      <StepsCard path={path} />
    </>
  );
}

function CoverageMetrics() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {COVERAGE_METRICS.map((metric) => (
        <div key={metric} className="rounded-lg border p-4">
          <p className="text-sm text-muted-foreground">{metric}</p>
          <p className="mt-1 text-2xl font-semibold text-muted-foreground" title="Not scanned yet">
            —
          </p>
        </div>
      ))}
    </div>
  );
}

const STEP_ICONS: Record<ImprovementStepId, LucideIcon> = {
  scan: ScanSearch,
  generate: Sparkles,
  validate: FlaskConical,
  'pull-request': GitPullRequest,
};

function StepsCard({ path }: { path: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Progress</CardTitle>
        <CardAction>
          <ImproveCoverageButton path={path} size="sm" />
        </CardAction>
      </CardHeader>
      <CardContent>
        <ol>
          {IMPROVEMENT_STEPS.map((step, index) => {
            const Icon = STEP_ICONS[step.id];
            const last = index === IMPROVEMENT_STEPS.length - 1;
            return (
              <li key={step.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground">
                    <Icon className="size-4" />
                  </span>
                  {!last && <span aria-hidden className="w-px flex-1 bg-border" />}
                </div>
                <div className={last ? 'min-w-0' : 'min-w-0 pb-5'}>
                  <p className="text-sm leading-5 font-medium">{step.title}</p>
                  <p className="text-xs leading-4 text-muted-foreground">{step.description}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
