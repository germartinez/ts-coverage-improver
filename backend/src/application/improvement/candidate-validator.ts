import {
  DependencyInstallFailedError,
  NoTestRunnerError,
} from '../../domain/coverage/coverage.errors.js';
import type { Candidate } from '../../domain/improvement/candidate.js';
import {
  SetupFailedError,
  ValidationFailedError,
} from '../../domain/improvement/improvement.errors.js';
import type { ValidationRun } from '../../domain/improvement/validation.js';
import { DomainError } from '../../domain/shared/domain-error.js';
import type { CoverageRunner, TestRun } from '../coverage/coverage-runner.js';
import type { TestEnvironment } from '../repository/test-variable.store.js';

export interface ValidatedRun {
  readonly run: TestRun;
  readonly result: ValidationRun;
}

export class CandidateValidator {
  constructor(private readonly runner: CoverageRunner) {}

  async validate(
    jobId: string,
    snapshotId: string,
    candidate: Candidate,
    environment: TestEnvironment,
    signal: AbortSignal,
  ): Promise<ValidatedRun> {
    const overlay = candidate.files.map(({ path, content }) => ({ path, content }));
    try {
      const sandbox = await this.runner.open(jobId, snapshotId, signal, overlay, {
        key: snapshotId,
      });
      try {
        const { lockfile } = await sandbox.install(signal);
        const run = await sandbox.test(environment.values, signal);
        return {
          run,
          result: {
            lockfile,
            files: run.files,
            tests: {
              total: run.testCount,
              failed: run.failedTests,
              failedSuites: run.failedSuites,
            },
            testFiles: run.testFiles,
          },
        };
      } finally {
        await sandbox.close();
      }
    } catch (error) {
      if (signal.aborted || !(error instanceof DomainError)) throw error;
      if (error instanceof NoTestRunnerError) {
        throw new SetupFailedError(
          'no Jest setup runs the tests of the package that contains the target file',
        );
      }
      if (error instanceof DependencyInstallFailedError && candidate.setupFiles.length > 0) {
        throw new SetupFailedError(`installing the dependencies failed (${error.message})`);
      }
      throw new ValidationFailedError(error.message);
    }
  }

  release(snapshotId: string): Promise<void> {
    return this.runner.release({ key: snapshotId });
  }
}
