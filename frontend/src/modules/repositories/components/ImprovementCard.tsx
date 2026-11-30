import { describeError } from '@/shared/api/http';
import { formatKilobytes, formatPercent } from '@/shared/lib/format';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';
import { FlaskConical, GitPullRequest, type LucideIcon, ScanSearch, Sparkles } from 'lucide-react';
import type { Improvement } from '../api/api';
import { type ImprovementProgress, useImprovement } from '../hooks/useImprovement';
import { COVERAGE_METRICS, coverageTone } from '../model/files';
import { useCoverageThreshold } from '../hooks/useCoverageThreshold';
import { isActive } from '../model/job';
import {
  IMPROVEMENT_STEPS,
  type ImprovementStepId,
  improvementStepStates,
  type StepState,
} from '../model/steps';
import { ImproveCoverageButton } from './ImproveCoverageButton';
import { ActiveStage, FailedStep, JobSummary, StepResult, StepTimeline } from './StepTimeline';

const STEP_ICONS: Record<ImprovementStepId, LucideIcon> = {
  scan: ScanSearch,
  generate: Sparkles,
  validate: FlaskConical,
  'pull-request': GitPullRequest,
};

export function ImprovementCard({ repositoryId, path }: { repositoryId: string; path: string }) {
  const progress = useImprovement(repositoryId, path);
  const { latest, start } = progress;
  const improvement = latest.data ?? null;
  const active = isActive(improvement?.job);
  const states = improvementStepStates(improvement?.job, !!improvement?.pullRequest);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Progress</CardTitle>
        <CardDescription>
          <ImprovementSummary progress={progress} />
        </CardDescription>
        <CardAction>
          <ImproveCoverageButton
            path={path}
            size="sm"
            disabled={latest.isPending}
            busy={start.isPending || active}
            error={start.error ? describeError(start.error) : null}
            onClick={() => start.mutate()}
          />
        </CardAction>
      </CardHeader>
      <CardContent>
        <StepTimeline
          steps={IMPROVEMENT_STEPS.map((step) => ({
            ...step,
            icon: STEP_ICONS[step.id],
            state: states[step.id],
            detail: improvement && stepDetail(step.id, states[step.id], improvement),
          }))}
        />
      </CardContent>
    </Card>
  );
}

function ImprovementSummary({ progress: { latest } }: { progress: ImprovementProgress }) {
  if (latest.isPending) return <Skeleton className="h-4 w-40" />;
  if (latest.isError) return <>Status unavailable: {describeError(latest.error)}</>;
  const job = latest.data?.job;
  return job ? <JobSummary job={job} /> : <>Not started</>;
}

function stepDetail(step: ImprovementStepId, state: StepState, improvement: Improvement) {
  const { job, baseline, candidate } = improvement;
  if (state === 'failed' && job.failure) return <FailedStep failure={job.failure} />;
  if (state === 'active') return <ActiveStage job={job} />;
  if (step === 'scan' && baseline) {
    return <StepResult>{baselineText(baseline)}</StepResult>;
  }
  if (step === 'validate' && improvement.validation?.target) {
    return (
      <MergedCoverage before={baseline?.target ?? null} after={improvement.validation.target} />
    );
  }
  if (step === 'pull-request' && improvement.pullRequest) {
    return (
      <StepResult>
        <a
          href={improvement.pullRequest.url}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {improvement.pullRequest.title}
        </a>{' '}
        <span className="text-muted-foreground">#{improvement.pullRequest.number}</span>
      </StepResult>
    );
  }
  if (step === 'pull-request' && job.status === 'completed') {
    return (
      <StepResult>
        <span className="text-muted-foreground">No pull request was opened for these tests</span>
      </StepResult>
    );
  }
  if (step === 'generate' && candidate) {
    return (
      <ul
        className="mt-2 divide-y rounded-lg border bg-muted/40 text-sm"
        aria-label="Generated test files"
      >
        {candidate.files.map((file) => (
          <li key={file.path} className="flex min-w-0 justify-between gap-2 px-4 py-3">
            <span className="truncate font-mono" title={file.path}>
              {file.path}
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {formatKilobytes(file.bytes)}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return null;
}

type CoverageCounts = NonNullable<NonNullable<Improvement['validation']>['target']>;

function MergedCoverage({
  before,
  after,
}: {
  before: CoverageCounts | null;
  after: CoverageCounts;
}) {
  const threshold = useCoverageThreshold();
  return (
    <ul
      className="mt-2 divide-y rounded-lg border bg-muted/40 text-sm"
      aria-label="Coverage once the pull request is merged"
    >
      {COVERAGE_METRICS.map(({ key, label }) => {
        const from = before?.[key] ?? { covered: 0, total: after[key].total, percentage: 0 };
        const to = after[key];
        return (
          <li key={key} className="flex min-w-0 justify-between gap-2 px-4 py-3">
            <span>{label}</span>
            <span className="flex shrink-0 items-center gap-2 tabular-nums">
              <span>
                <span className={coverageTone(from.percentage, threshold)}>
                  {formatPercent(from.percentage)}
                </span>{' '}
                <span className="text-muted-foreground">
                  ({from.covered}/{from.total})
                </span>
              </span>
              <span aria-label="becomes" className="text-muted-foreground">
                →
              </span>
              <span className="font-medium">
                <span className={coverageTone(to.percentage, threshold)}>
                  {formatPercent(to.percentage)}
                </span>{' '}
                <span className="font-normal text-muted-foreground">
                  ({to.covered}/{to.total})
                </span>
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function baselineText(baseline: NonNullable<Improvement['baseline']>): string {
  if (!baseline.testRunner) {
    return 'No Vitest or Jest setup was found, so it starts from 0% and the AI sets one up';
  }
  const { total, failed, failedSuites } = baseline.tests;
  const lines = baseline.target?.lines;
  const coverage = lines
    ? `${lines.covered} of ${lines.total} lines covered (${formatPercent(lines.percentage)})`
    : 'this file was not measured, so it starts from 0%';
  if (failed > 0 || failedSuites > 0) {
    return `The existing tests are broken (${failed} of ${total} failed, ${failedSuites} files did not load); ${coverage}`;
  }
  return `Baseline: ${coverage}`;
}
