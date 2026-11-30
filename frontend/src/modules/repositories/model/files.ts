import type { RepositoryFile } from '../api/api';

type Metric = keyof NonNullable<RepositoryFile['coverage']>;

export const COVERAGE_METRICS: readonly { key: Metric; label: string }[] = [
  { key: 'statements', label: 'Statements' },
  { key: 'branches', label: 'Branches' },
  { key: 'functions', label: 'Functions' },
  { key: 'lines', label: 'Lines' },
];

export const THRESHOLD_TONES = {
  below: 'text-destructive',
  meets: 'text-emerald-700 dark:text-emerald-400',
};

export function coverageTone(percent: number, threshold: number | undefined): string {
  if (threshold === undefined) return '';
  return percent >= threshold ? THRESHOLD_TONES.meets : THRESHOLD_TONES.below;
}
