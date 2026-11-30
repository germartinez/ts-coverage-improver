import { CoverageNotProducedError } from '../../domain/coverage/coverage.errors.js';
import { CoverageReport } from '../../domain/coverage/coverage.js';
import type { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { TestEnvironment } from '../repository/test-variable.store.js';
import { baselineFingerprint } from './baseline-fingerprint.js';
import type { CoverageReportStore } from './coverage-report.store.js';
import type { CoverageRunner } from './coverage-runner.js';

export type MeasurementStage = 'installing' | 'testing';

export interface MeasuredSnapshot {
  readonly repositoryId: string;
  readonly snapshotId: string;
  readonly commitSha: CommitSha;
}

export interface MeasureOptions {
  readonly keepInstall?: boolean;
  readonly onStage?: (stage: MeasurementStage) => Promise<void>;
}

export class CoverageMeasurement {
  constructor(
    private readonly reports: CoverageReportStore,
    private readonly runner: CoverageRunner,
    private readonly policy: CoveragePolicy,
  ) {}

  async stored(
    snapshot: MeasuredSnapshot,
    environment: TestEnvironment,
  ): Promise<CoverageReport | undefined> {
    const report = await this.reports.findByCommit(snapshot.repositoryId, snapshot.commitSha);
    return report?.environmentFingerprint === baselineFingerprint(this.runner, environment)
      ? report
      : undefined;
  }

  async measure(
    runId: string,
    snapshot: MeasuredSnapshot,
    environment: TestEnvironment,
    signal: AbortSignal,
    options: MeasureOptions = {},
  ): Promise<CoverageReport> {
    const sandbox = await this.runner.open(
      runId,
      snapshot.snapshotId,
      signal,
      [],
      options.keepInstall ? { key: snapshot.snapshotId } : undefined,
    );
    try {
      await options.onStage?.('installing');
      await sandbox.install(signal);
      await options.onStage?.('testing');
      const run = await sandbox.test(environment.values, signal);
      const files = this.policy.coverableFiles(run.files);
      if (run.testCount > 0 && run.files.length === 0) {
        throw new CoverageNotProducedError('the tests measured no files');
      }
      if (run.testCount > 0 && files.length === 0) {
        throw new CoverageNotProducedError('the tests measured no TypeScript source files');
      }
      const report = CoverageReport.create(
        snapshot.repositoryId,
        snapshot.commitSha,
        files,
        new Date(),
        baselineFingerprint(this.runner, environment),
        { total: run.testCount, failed: run.failedTests, failedSuites: run.failedSuites },
      );
      await this.reports.save(report);
      return report;
    } finally {
      await sandbox.close();
    }
  }
}
