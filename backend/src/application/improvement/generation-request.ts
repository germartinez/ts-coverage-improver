import type { LineRange } from '../../domain/coverage/coverage.js';
import { BaselineFailedError } from '../../domain/improvement/improvement.errors.js';
import type { Improvement } from '../../domain/improvement/improvement.js';
import type { PreviousAttempt, TestGenerationRequest } from './test-generator.js';

export interface GenerationLimits {
  readonly coverageThreshold: number;
  readonly maxFiles: number;
}

export function generationRequest(
  improvement: Improvement,
  snapshotId: string,
  uncoveredLines: readonly LineRange[] | null,
  previous: PreviousAttempt | null,
  limits: GenerationLimits,
): TestGenerationRequest {
  const baseline = improvement.baseline;
  if (!baseline) throw new BaselineFailedError('the baseline was not recorded');
  return {
    improvementId: improvement.id,
    repositoryId: improvement.repositoryId,
    snapshotId,
    commitSha: baseline.commitSha,
    targetFile: improvement.target.path,
    coverageThreshold: limits.coverageThreshold,
    baselineCoverage: baseline.target,
    baselineTests: baseline.tests,
    uncoveredLines,
    maxFiles: limits.maxFiles,
    previous,
  };
}
