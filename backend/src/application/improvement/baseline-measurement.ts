import {
  CoverageNotProducedError,
  NoTestRunnerError,
} from '../../domain/coverage/coverage.errors.js';
import type { CoverageReport } from '../../domain/coverage/coverage.js';
import { BaselineFailedError } from '../../domain/improvement/improvement.errors.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import { DomainError } from '../../domain/shared/domain-error.js';
import type { CoverageMeasurement, MeasuredSnapshot } from '../coverage/coverage-measurement.js';
import type { TestEnvironment } from '../repository/test-variable.store.js';

export interface MeasuredBaseline {
  readonly commitSha: CommitSha;
  readonly report: CoverageReport | null;
  readonly testRunner: boolean;
}

export class BaselineMeasurement {
  constructor(private readonly measurement: CoverageMeasurement) {}

  async measure(
    runId: string,
    snapshot: MeasuredSnapshot,
    environment: TestEnvironment,
    signal: AbortSignal,
  ): Promise<MeasuredBaseline> {
    const { commitSha } = snapshot;
    const stored = await this.measurement.stored(snapshot, environment);
    if (stored) return { commitSha, report: stored, testRunner: true };
    try {
      const report = await this.measurement.measure(runId, snapshot, environment, signal, {
        keepInstall: true,
      });
      return { commitSha, report, testRunner: true };
    } catch (error) {
      if (signal.aborted || !(error instanceof DomainError)) throw error;
      if (error instanceof NoTestRunnerError) return { commitSha, report: null, testRunner: false };
      if (error instanceof CoverageNotProducedError) {
        return { commitSha, report: null, testRunner: true };
      }
      throw new BaselineFailedError(error.message);
    }
  }
}
