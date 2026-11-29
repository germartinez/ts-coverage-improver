import type { CoverageMetrics, LineRange, TestTotals } from '../../domain/coverage/coverage.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';

export const TEST_GENERATOR = Symbol('TestGenerator');

export interface TestGenerationRequest {
  readonly improvementId: string;
  readonly repositoryId: string;
  readonly snapshotId: string;
  readonly commitSha: CommitSha;
  readonly targetFile: string;
  readonly coverageThreshold: number;
  readonly baselineCoverage: CoverageMetrics | null;
  readonly baselineTests: TestTotals;
  readonly uncoveredLines: readonly LineRange[] | null;
  readonly maxFiles: number;
  readonly previous: PreviousAttempt | null;
}

export interface GeneratedFile {
  readonly path: string;
  readonly content: string;
}

export interface TestFileFeedback {
  readonly path: string;
  readonly ran: boolean;
  readonly tests: number;
  readonly failed: number;
  readonly failures: readonly string[];
}

export interface RepairFeedback {
  readonly problem: string;
  readonly targetLines: { readonly covered: number; readonly total: number } | null;
  readonly files: readonly TestFileFeedback[];
}

export interface PreviousAttempt {
  readonly files: readonly GeneratedFile[];
  readonly feedback: RepairFeedback;
}

export interface TestGenerationResult {
  readonly files: readonly GeneratedFile[];
  readonly discardedChanges: number;
}

export interface TestGenerator {
  generate(request: TestGenerationRequest, signal: AbortSignal): Promise<TestGenerationResult>;
}
