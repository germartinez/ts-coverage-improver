import type { Job } from '../api/api';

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

export function currentRepositoryJob(
  sync: Job | null | undefined,
  scan: Job | null | undefined,
): Job | null {
  if (!sync) return null;
  if (sync.status !== 'completed') return sync;
  return scan && scan.createdAt >= sync.createdAt ? scan : sync;
}
