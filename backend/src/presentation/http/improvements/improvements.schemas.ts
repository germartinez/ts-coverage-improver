import { z } from 'zod';
import type {
  CoverageCountsResponse,
  ImprovementListResponse,
  ImprovementResponse,
} from '@ts-coverage-improver/api-types';
import type { ImprovementWithJob } from '../../../application/improvement/request-improvement.js';
import type { CoverageCount, CoverageMetrics } from '../../../domain/coverage/coverage.js';
import { toJobResponse } from '../repositories/jobs.schemas.js';

export const requestImprovementSchema = z.strictObject({ path: z.string().min(1).max(1024) });
export type RequestImprovementBody = z.infer<typeof requestImprovementSchema>;

export const listImprovementsQuerySchema = z.strictObject({
  path: z.string().min(1).max(1024).optional(),
});
export type ListImprovementsQuery = z.infer<typeof listImprovementsQuerySchema>;

const toCount = (count: CoverageCount) => ({
  covered: count.covered,
  total: count.total,
  percentage: count.percentage.value,
});

function toCounts(metrics: CoverageMetrics): CoverageCountsResponse {
  return {
    statements: toCount(metrics.statements),
    branches: toCount(metrics.branches),
    functions: toCount(metrics.functions),
    lines: toCount(metrics.lines),
  };
}

export function toImprovementResponse({
  improvement,
  job,
}: ImprovementWithJob): ImprovementResponse {
  const baseline = improvement.baseline;
  return {
    id: improvement.id,
    repositoryId: improvement.repositoryId,
    path: improvement.target.path,
    job: toJobResponse(job),
    baseline: baseline && {
      commitSha: baseline.commitSha.value,
      target: baseline.target && toCounts(baseline.target),
      totals: toCounts(baseline.totals),
      tests: { ...baseline.tests },
      testRunner: baseline.testRunner,
    },
    candidate: improvement.candidate && {
      files: improvement.candidate.files.map((file) => ({
        path: file.path,
        bytes: file.bytes,
        change: file.change,
      })),
    },
    validation: improvement.validation && {
      target: improvement.validation.target && toCounts(improvement.validation.target),
      totals: toCounts(improvement.validation.totals),
      tests: { ...improvement.validation.tests },
    },
    pullRequest: improvement.pullRequest && {
      number: improvement.pullRequest.number,
      url: improvement.pullRequest.url,
      branch: improvement.pullRequest.branch,
      title: improvement.pullRequest.title,
    },
    createdAt: improvement.createdAt.toISOString(),
  };
}

export function toImprovementListResponse(
  items: readonly ImprovementWithJob[],
): ImprovementListResponse {
  return { items: items.map(toImprovementResponse) };
}
