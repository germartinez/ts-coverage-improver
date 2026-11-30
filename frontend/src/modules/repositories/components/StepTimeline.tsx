import { cn } from '@/shared/lib/cn';
import { formatDateTime } from '@/shared/lib/format';
import { Check, Loader2, type LucideIcon, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Job } from '../api/api';
import { STAGE_LABELS, type StepState } from '../model/steps';
import { STATUS_TONES } from '../model/tones';

export interface TimelineStep {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly state: StepState;
  readonly detail?: ReactNode;
}

const STATE_ICONS: Partial<Record<StepState, LucideIcon>> = { done: Check, failed: X };

const STATE_TONES: Record<StepState, string> = {
  pending: 'bg-card text-muted-foreground',
  active: STATUS_TONES.running,
  done: STATUS_TONES.done,
  failed: 'border-destructive/30 bg-destructive/10 text-destructive',
};

export function StepTimeline({ steps }: { steps: readonly TimelineStep[] }) {
  return (
    <ol>
      {steps.map((step, index) => {
        const Icon = step.state === 'active' ? Loader2 : (STATE_ICONS[step.state] ?? step.icon);
        const last = index === steps.length - 1;
        return (
          <li
            key={step.id}
            className="flex gap-3"
            aria-current={step.state === 'active' || undefined}
          >
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-full border',
                  STATE_TONES[step.state],
                )}
              >
                <Icon className={cn('size-4', step.state === 'active' && 'animate-spin')} />
              </span>
              {!last && <span aria-hidden className="w-px flex-1 bg-border" />}
            </div>
            <div className={cn('min-w-0 flex-1', !last && 'pb-5')}>
              <p className="text-sm leading-5 font-medium">{step.title}</p>
              <p className="text-sm text-muted-foreground">{step.description}</p>
              {step.detail}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function StepResult({
  tone = 'default',
  children,
}: {
  tone?: 'default' | 'failed';
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'mt-2 rounded-lg border p-4 text-sm',
        tone === 'failed'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'bg-muted/40',
      )}
    >
      {children}
    </div>
  );
}

export function FailedStep({ failure }: { failure: NonNullable<Job['failure']> }) {
  return (
    <StepResult tone="failed">
      {failure.message} <code className="font-mono">{failure.code}</code>
    </StepResult>
  );
}

export function ActiveStage({ job }: { job: Job }) {
  return (
    <p className="mt-1 text-sm text-blue-700 dark:text-blue-400">
      {job.stage ? STAGE_LABELS[job.stage] : 'Starting'}…
    </p>
  );
}

export function JobSummary({ job }: { job: Job }) {
  switch (job.status) {
    case 'queued':
      return <>Queued {formatDateTime(job.createdAt)}</>;
    case 'running':
      return <>Running since {formatDateTime(job.startedAt ?? job.createdAt)}</>;
    case 'completed':
      return <>Finished {formatDateTime(job.finishedAt ?? job.createdAt)}</>;
    case 'failed':
      return <>Failed {formatDateTime(job.finishedAt ?? job.createdAt)}</>;
  }
}
