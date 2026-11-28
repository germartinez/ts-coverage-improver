import type { FileCoverage } from '../../domain/coverage/coverage.js';

export const COVERAGE_RUNNER = Symbol('CoverageRunner');

export interface TestFileResult {
  readonly path: string;
  readonly tests: number;
  readonly failed: number;
  readonly suiteFailed: boolean;
  readonly failures: readonly string[];
}

export interface TestRun {
  readonly testCount: number;
  readonly failedTests: number;
  readonly failedSuites: number;
  readonly files: FileCoverage[];
  readonly testFiles: readonly TestFileResult[];
}

export interface OverlayFile {
  readonly path: string;
  readonly content: string;
}

export interface InstallResult {
  readonly lockfile: OverlayFile | null;
}

export interface ScanSandbox {
  install(signal: AbortSignal): Promise<InstallResult>;

  test(variables: Readonly<Record<string, string>>, signal: AbortSignal): Promise<TestRun>;

  close(): Promise<void>;
}

export interface InstallReuse {
  readonly key: string;
}

export interface CoverageRunner {
  readonly fingerprint: string;

  removeLeftovers(): Promise<number>;

  open(
    scanId: string,
    sourceWorkspaceId: string,
    signal: AbortSignal,
    overlay?: readonly OverlayFile[],
    reuse?: InstallReuse,
  ): Promise<ScanSandbox>;

  release(reuse: InstallReuse): Promise<void>;
}
