import { isCoverable } from '../coverage/coverable.js';
import {
  COVERAGE_METRICS,
  CoverageCount,
  type CoverageMetrics,
  FileCoverage,
  type Percentage,
  type TestTotals,
  totalCoverage,
} from '../coverage/coverage.js';
import {
  NewTestsFailingError,
  NewTestsNotRunError,
  NoCoverageGainError,
  RegressionError,
  ValidationFailedError,
} from './improvement.errors.js';
import type { ImprovementBaseline } from './improvement.js';

export const NPM_LOCKFILES = ['npm-shrinkwrap.json', 'package-lock.json'] as const;
export const PNPM_LOCKFILE = 'pnpm-lock.yaml';
export const YARN_LOCKFILE = 'yarn.lock';
export const LOCKFILES: ReadonlySet<string> = new Set([
  ...NPM_LOCKFILES,
  PNPM_LOCKFILE,
  YARN_LOCKFILE,
]);

export interface RegeneratedLockfile {
  readonly path: string;
  readonly content: string;
}

export interface ImprovementValidation {
  readonly target: CoverageMetrics | null;
  readonly totals: CoverageMetrics;
  readonly tests: TestTotals;
  readonly lockfile: RegeneratedLockfile | null;
}

export interface TestFileOutcome {
  readonly path: string;
  readonly tests: number;
  readonly failed: number;
  readonly suiteFailed: boolean;
}

export interface ValidationRun {
  readonly files: readonly FileCoverage[];
  readonly tests: TestTotals;
  readonly testFiles: readonly TestFileOutcome[];
  readonly lockfile?: RegeneratedLockfile | null;
}

export interface AcceptancePolicy {
  readonly coverageThreshold: Percentage;
  readonly minGain: Percentage;
}

export function measureValidation(
  targetPath: string,
  files: readonly FileCoverage[],
  tests: TestTotals,
): ImprovementValidation {
  const coverable = files.filter((file) => isCoverable(file.path));
  return {
    target: coverable.find((file) => file.path === targetPath)?.metrics ?? null,
    totals: totalCoverage(coverable),
    tests,
    lockfile: null,
  };
}

export function assessValidation(
  targetPath: string,
  baseline: ImprovementBaseline,
  candidatePaths: readonly string[],
  run: ValidationRun,
  policy: AcceptancePolicy,
  baselineFiles: readonly FileCoverage[],
  manifestChanged = false,
): ImprovementValidation {
  const { tests } = run;
  if (run.lockfile) {
    if (!manifestChanged) {
      throw new ValidationFailedError(
        'a lockfile was regenerated although no package.json changed',
      );
    }
    if (!LOCKFILES.has(run.lockfile.path) || run.lockfile.content === '') {
      throw new ValidationFailedError(`${run.lockfile.path} is not a lockfile that can be updated`);
    }
  }
  if (tests.total === 0) throw new ValidationFailedError('no tests ran');
  const outcomes = new Map(run.testFiles.map((file) => [file.path, file]));
  for (const path of candidatePaths) {
    const outcome = outcomes.get(path);
    if (outcome?.suiteFailed) throw new NewTestsFailingError(`${path} failed to load`);
    if (outcome && outcome.failed > 0) {
      throw new NewTestsFailingError(
        `${outcome.failed} of ${outcome.tests} tests in ${path} failed`,
      );
    }
  }
  for (const path of candidatePaths) {
    const outcome = outcomes.get(path);
    if (!outcome || outcome.tests === 0) {
      throw new NewTestsNotRunError(`the test runner ran no test in ${path}`);
    }
  }
  const broken = baseline.tests;
  if (tests.failed > broken.failed || tests.failedSuites > broken.failedSuites) {
    throw new RegressionError(
      `${tests.failed} of ${tests.total} tests failed and ${tests.failedSuites} test files failed to load in files the AI did not change; the baseline had ${broken.failed} and ${broken.failedSuites}`,
    );
  }
  if (tests.total <= baseline.tests.total) {
    throw new NewTestsNotRunError(
      `${tests.total} tests ran and the baseline had ${baseline.tests.total}, so no new test ran`,
    );
  }

  const validation = measureValidation(targetPath, run.files, tests);
  const after = validation.target?.lines;
  if (!after) {
    throw new NoCoverageGainError(
      'the target file was not measured; check that the test runner covers it',
    );
  }
  const before = baseline.target?.lines ?? CoverageCount.of(0, after.total);
  if (before.total !== after.total) {
    throw new ValidationFailedError(
      `the target file had ${before.total} measurable lines and now has ${after.total}`,
    );
  }
  if (!improvesEnough(before, after, policy)) {
    throw new NoCoverageGainError(
      `line coverage of the target went from ${describe(before)} to ${describe(after)}; it must gain at least ${policy.minGain.value} points or reach ${policy.coverageThreshold.value}%`,
    );
  }
  const scope = baselineFiles.filter((file) => isCoverable(file.path));
  const measured = new Map(run.files.map((file) => [file.path, file.metrics]));
  const was = totalCoverage(scope);
  const now = totalCoverage(
    scope.map((file) => {
      const metrics = measured.get(file.path);
      return FileCoverage.of(file.path, metrics ?? unmeasured(file.metrics));
    }),
  );
  for (const metric of COVERAGE_METRICS) {
    if (now[metric].covered < was[metric].covered || isLower(now[metric], was[metric])) {
      throw new RegressionError(
        `${metric} coverage of the files the baseline measured fell from ${describe(was[metric])} to ${describe(now[metric])}`,
      );
    }
  }
  return { ...validation, lockfile: run.lockfile ?? null };
}

function unmeasured(metrics: CoverageMetrics): CoverageMetrics {
  return {
    statements: CoverageCount.of(0, metrics.statements.total),
    branches: CoverageCount.of(0, metrics.branches.total),
    functions: CoverageCount.of(0, metrics.functions.total),
    lines: CoverageCount.of(0, metrics.lines.total),
  };
}

function improvesEnough(
  before: CoverageCount,
  after: CoverageCount,
  policy: AcceptancePolicy,
): boolean {
  if (after.total === 0 || after.covered <= before.covered) return false;
  if (!after.isBelow(policy.coverageThreshold)) return true;
  const gained =
    (BigInt(after.covered) * BigInt(before.total) - BigInt(before.covered) * BigInt(after.total)) *
    10_000n;
  return gained >= BigInt(policy.minGain.hundredths) * BigInt(after.total) * BigInt(before.total);
}

function isLower(now: CoverageCount, was: CoverageCount): boolean {
  return BigInt(now.covered) * BigInt(was.total) < BigInt(was.covered) * BigInt(now.total);
}

function describe(count: CoverageCount): string {
  return `${count.percentage.value.toFixed(2)}% (${count.covered} of ${count.total})`;
}
