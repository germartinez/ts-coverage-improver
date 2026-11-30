import {
  CoverageNotProducedError,
  NoTestRunnerError,
  NotSyncedError,
  TestsNotRunError,
} from '../../domain/coverage/coverage.errors.js';
import type { CoverageReport } from '../../domain/coverage/coverage.js';
import { BaselineFailedError } from '../../domain/improvement/improvement.errors.js';
import type { Job } from '../../domain/job/job.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import { DomainError } from '../../domain/shared/domain-error.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { CoverageRunner } from '../coverage/coverage-runner.js';
import { baselineFingerprint } from '../coverage/baseline-fingerprint.js';
import type { InlineJobs } from '../job/inline-jobs.js';
import type { JobRunner } from '../job/job-runner.js';
import type { TestEnvironment } from '../repository/test-variable.store.js';

export interface InlineScanRunner {
  execute(
    job: Job,
    signal: AbortSignal,
    environment: TestEnvironment,
    options: { readonly reuseFailing: boolean; readonly keepInstall: boolean },
  ): Promise<void>;
}

export interface MeasuredBaseline {
  readonly commitSha: CommitSha;
  readonly report: CoverageReport | null;
  readonly testRunner: boolean;
}

export class BaselineMeasurement {
  constructor(
    private readonly inline: InlineJobs,
    private readonly scan: InlineScanRunner,
    private readonly reports: CoverageReportStore,
    private readonly runner: CoverageRunner,
  ) {}

  async measure(
    repositoryId: string,
    sync: Job,
    environment: TestEnvironment,
    signal: AbortSignal,
  ): Promise<MeasuredBaseline> {
    const commitSha = sync.result?.commitSha;
    if (!commitSha) throw new NotSyncedError(repositoryId);
    const scan: JobRunner = {
      execute: (inline, inlineSignal) =>
        this.scan.execute(inline, inlineSignal, environment, {
          reuseFailing: true,
          keepInstall: true,
        }),
    };
    let unusable = false;
    try {
      await this.inline.run(repositoryId, 'scan', scan, signal);
    } catch (error) {
      if (signal.aborted || !(error instanceof DomainError)) throw error;
      if (error instanceof NoTestRunnerError) {
        return { commitSha, report: null, testRunner: false };
      }
      if (!(error instanceof TestsNotRunError || error instanceof CoverageNotProducedError)) {
        throw new BaselineFailedError(error.message);
      }
      unusable = true;
    }
    const report = await this.reports.findByCommit(repositoryId, commitSha);
    if (report?.environmentFingerprint === baselineFingerprint(this.runner, environment)) {
      return { commitSha, report, testRunner: true };
    }
    if (unusable) return { commitSha, report: null, testRunner: true };
    throw new BaselineFailedError('no coverage report matches the synced commit and settings');
  }
}
