import { z } from 'zod';
import type { JobResponse } from '@ts-coverage-improver/api-types';
import { type Job, JOB_STATUSES } from '../../../domain/job/job.js';

export const latestJobQuerySchema = z.strictObject({
  status: z.enum(JOB_STATUSES).optional(),
});
export type LatestJobQuery = z.infer<typeof latestJobQuerySchema>;

export function toJobResponse(job: Job): JobResponse {
  return {
    id: job.id,
    repositoryId: job.repositoryId,
    type: job.type,
    target: job.target,
    status: job.status,
    stage: job.stage,
    attempts: job.attempts,
    result: job.result && {
      commitSha: job.result.commitSha.value,
      fileCount: job.result.fileCount,
      byteCount: job.result.byteCount,
    },
    failure: job.failure,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}
