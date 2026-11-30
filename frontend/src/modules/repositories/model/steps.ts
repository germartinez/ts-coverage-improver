import type { Job, JobStage } from '../api/api';

export const IMPROVEMENT_STEPS = [
  { id: 'scan', title: 'Scan', description: 'Measure this file’s coverage in a sandbox' },
  { id: 'generate', title: 'Generate', description: 'An AI CLI writes tests for uncovered code' },
  {
    id: 'validate',
    title: 'Validate',
    description: 'Keep the tests only if they pass and add coverage',
  },
  { id: 'pull-request', title: 'Pull request', description: 'Open a pull request with the tests' },
] as const;

export type ImprovementStepId = (typeof IMPROVEMENT_STEPS)[number]['id'];

export type StepState = 'pending' | 'active' | 'done' | 'failed';

const STEP_OF_STAGE: Record<JobStage, ImprovementStepId> = {
  resolving: 'scan',
  downloading: 'scan',
  installing: 'scan',
  testing: 'scan',
  syncing: 'scan',
  baselining: 'scan',
  generating: 'generate',
  validating: 'validate',
  repairing: 'validate',
  publishing: 'pull-request',
};

export const STAGE_LABELS: Record<JobStage, string> = {
  resolving: 'Resolving the latest commit',
  downloading: 'Downloading the repository',
  installing: 'Installing dependencies',
  testing: 'Running the tests',
  syncing: 'Syncing the latest commit',
  baselining: 'Measuring the baseline coverage',
  generating: 'Writing tests',
  validating: 'Running the new tests',
  repairing: 'Fixing the new tests',
  publishing: 'Opening the pull request',
};

export function improvementStepStates(
  job: Job | null | undefined,
  published = false,
): Record<ImprovementStepId, StepState> {
  const { index: current, state } = position(job, published);
  const entries = IMPROVEMENT_STEPS.map(({ id }, index): [ImprovementStepId, StepState] => [
    id,
    index < current ? 'done' : index === current ? state : 'pending',
  ]);
  return Object.fromEntries(entries) as Record<ImprovementStepId, StepState>;
}

function position(
  job: Job | null | undefined,
  published: boolean,
): { index: number; state: StepState } {
  if (!job || job.status === 'queued') return { index: -1, state: 'pending' };
  if (job.status === 'completed') {
    return published
      ? { index: IMPROVEMENT_STEPS.length, state: 'done' }
      : { index: IMPROVEMENT_STEPS.length - 1, state: 'pending' };
  }
  const step = job.stage ? STEP_OF_STAGE[job.stage] : 'scan';
  return {
    index: IMPROVEMENT_STEPS.findIndex(({ id }) => id === step),
    state: job.status === 'failed' ? 'failed' : 'active',
  };
}

export function currentRepositoryJob(
  sync: Job | null | undefined,
  scan: Job | null | undefined,
): Job | null {
  if (!sync) return null;
  if (sync.status !== 'completed') return sync;
  return scan && scan.createdAt >= sync.createdAt ? scan : sync;
}
