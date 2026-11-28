import { NotFoundError, RuleViolationError, UpstreamError } from '../shared/domain-error.js';

export class InvalidPercentageError extends RuleViolationError {
  readonly code = 'INVALID_PERCENTAGE';

  constructor(value: number) {
    super(`${value} is not a percentage between 0 and 100`);
  }
}

export class InvalidCoverageCountError extends RuleViolationError {
  readonly code = 'INVALID_COVERAGE_COUNT';

  constructor(covered: number, total: number) {
    super(`${covered} of ${total} is not a valid coverage count`);
  }
}

export class InvalidLineRangesError extends RuleViolationError {
  readonly code = 'INVALID_LINE_RANGES';

  constructor() {
    super('Uncovered lines must be ascending, non-overlapping ranges of line numbers');
  }
}

export class InvalidCoveragePathError extends RuleViolationError {
  readonly code = 'INVALID_COVERAGE_PATH';

  constructor(path: string) {
    super(`"${path}" is not a relative path inside the repository`);
  }
}

export class ScanNotFoundError extends NotFoundError {
  readonly code = 'SCAN_NOT_FOUND';

  constructor(repositoryId: string) {
    super(`Repository ${repositoryId} has not been scanned yet`);
  }
}

export class NotSyncedError extends RuleViolationError {
  readonly code = 'NOT_SYNCED';

  constructor(repositoryId: string) {
    super(`Repository ${repositoryId} has no completed sync to scan`);
  }
}

export class NoTestRunnerError extends RuleViolationError {
  readonly code = 'NO_TEST_RUNNER';

  constructor() {
    super('No Jest test setup was found in the repository or its npm workspace packages');
  }
}

export class DependencyInstallFailedError extends RuleViolationError {
  readonly code = 'INSTALL_FAILED';

  constructor(reason: string) {
    super(`Installing the repository dependencies failed: ${reason}`);
  }
}

export class CoverageNotProducedError extends RuleViolationError {
  readonly code = 'COVERAGE_NOT_PRODUCED';

  constructor(reason: string) {
    super(`The test run produced no coverage: ${reason}`);
  }
}

export class ScanTimedOutError extends RuleViolationError {
  readonly code = 'SCAN_TIMED_OUT';

  constructor(step: string, minutes: number) {
    super(`The ${step} step did not finish within ${minutes} minutes`);
  }
}

export class SandboxUnavailableError extends UpstreamError {
  readonly code = 'SANDBOX_UNAVAILABLE';

  constructor(reason: string) {
    super(`The isolated sandbox is not available: ${reason}`);
  }
}

export class SyncedFilesMissingError extends RuleViolationError {
  readonly code = 'SYNCED_FILES_MISSING';

  constructor() {
    super('The synced files are missing; sync the repository again');
  }
}

export class UnsafeInstallConfigError extends RuleViolationError {
  readonly code = 'UNSAFE_INSTALL_CONFIG';

  constructor(reason: string) {
    super(`Dependencies were not installed: ${reason}`);
  }
}

export class UnsupportedPackageManagerError extends RuleViolationError {
  readonly code = 'UNSUPPORTED_PACKAGE_MANAGER';

  constructor(reason: string) {
    super(`The repository cannot be installed with npm: ${reason}`);
  }
}

export class TestsNotRunError extends RuleViolationError {
  readonly code = 'TESTS_NOT_RUN';

  constructor(failedTestFiles: number) {
    super(
      failedTestFiles > 0
        ? `No tests ran: ${failedTestFiles} test files failed to load`
        : 'No tests ran: no test files were found',
      { failedTestFiles: String(failedTestFiles) },
    );
  }
}
