import type { CommitSha } from '../repository/commit-sha.js';
import {
  InvalidCoverageCountError,
  InvalidCoveragePathError,
  InvalidLineRangesError,
  InvalidPercentageError,
} from './coverage.errors.js';

export class Percentage {
  private constructor(readonly value: number) {}

  static of(value: number): Percentage {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new InvalidPercentageError(value);
    }
    return new Percentage(Math.round(value * 100) / 100);
  }

  get hundredths(): number {
    return Math.round(this.value * 100);
  }
}

const MAX_COUNT = 1_000_000_000;

export class CoverageCount {
  private constructor(
    readonly covered: number,
    readonly total: number,
  ) {}

  static of(covered: number, total: number): CoverageCount {
    const valid = (value: number) =>
      Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT;
    if (!valid(covered) || !valid(total) || covered > total) {
      throw new InvalidCoverageCountError(covered, total);
    }
    return new CoverageCount(covered, total);
  }

  get percentage(): Percentage {
    return Percentage.of(this.total === 0 ? 100 : (this.covered / this.total) * 100);
  }

  isBelow(threshold: Percentage): boolean {
    return this.covered * 10_000 < threshold.hundredths * this.total;
  }

  plus(other: CoverageCount): CoverageCount {
    return CoverageCount.of(this.covered + other.covered, this.total + other.total);
  }
}

export const COVERAGE_METRICS = ['statements', 'branches', 'functions', 'lines'] as const;
export type CoverageMetric = (typeof COVERAGE_METRICS)[number];
export type CoverageMetrics = Readonly<Record<CoverageMetric, CoverageCount>>;
export type CoveragePercentages = Readonly<Record<CoverageMetric, Percentage>>;

export function percentagesOf(metrics: CoverageMetrics): CoveragePercentages {
  return {
    statements: metrics.statements.percentage,
    branches: metrics.branches.percentage,
    functions: metrics.functions.percentage,
    lines: metrics.lines.percentage,
  };
}

export const UNTESTED_COVERAGE: CoveragePercentages = {
  statements: Percentage.of(0),
  branches: Percentage.of(0),
  functions: Percentage.of(0),
  lines: Percentage.of(0),
};

export interface TestTotals {
  readonly total: number;
  readonly failed: number;
  readonly failedSuites: number;
}

const EMPTY = CoverageCount.of(0, 0);

export interface LineRange {
  readonly start: number;
  readonly end: number;
}

export const MAX_UNCOVERED_RANGES = 2_000;

export class FileCoverage {
  private constructor(
    readonly path: string,
    readonly metrics: CoverageMetrics,
    readonly uncoveredLines: readonly LineRange[] | null,
  ) {}

  static of(
    path: string,
    metrics: CoverageMetrics,
    uncoveredLines: readonly LineRange[] | null = null,
  ): FileCoverage {
    if (path === '' || path.startsWith('/') || path.split('/').includes('..')) {
      throw new InvalidCoveragePathError(path);
    }
    if (uncoveredLines && !areLineRanges(uncoveredLines)) throw new InvalidLineRangesError();
    return new FileCoverage(
      path,
      metrics,
      uncoveredLines && uncoveredLines.map(({ start, end }) => ({ start, end })),
    );
  }
}

function areLineRanges(ranges: readonly LineRange[]): boolean {
  if (ranges.length > MAX_UNCOVERED_RANGES) return false;
  let previousEnd = 0;
  for (const { start, end } of ranges) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return false;
    if (start <= previousEnd || end < start) return false;
    previousEnd = end;
  }
  return true;
}

export class CoverageReport {
  private readonly byPath: ReadonlyMap<string, FileCoverage>;

  private constructor(
    readonly repositoryId: string,
    readonly commitSha: CommitSha,
    readonly files: readonly FileCoverage[],
    readonly createdAt: Date,
    readonly environmentFingerprint: string,
    readonly tests: TestTotals,
  ) {
    this.byPath = new Map(files.map((file) => [file.path, file]));
  }

  static create(
    repositoryId: string,
    commitSha: CommitSha,
    files: readonly FileCoverage[],
    createdAt: Date,
    environmentFingerprint: string,
    tests: TestTotals,
  ): CoverageReport {
    const byPath = new Map(files.map((file) => [file.path, file]));
    const sorted = [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
    return new CoverageReport(
      repositoryId,
      commitSha,
      sorted,
      createdAt,
      environmentFingerprint,
      tests,
    );
  }

  get passed(): boolean {
    return this.testsRan && this.tests.failed === 0 && this.tests.failedSuites === 0;
  }

  get testsRan(): boolean {
    return this.tests.total > 0;
  }

  fileAt(path: string): FileCoverage | undefined {
    return this.byPath.get(path);
  }

  totals(): CoverageMetrics {
    return totalCoverage(this.files);
  }
}

export function totalCoverage(files: readonly FileCoverage[]): CoverageMetrics {
  const sum = (metric: CoverageMetric) =>
    files.reduce((total, file) => total.plus(file.metrics[metric]), EMPTY);
  return {
    statements: sum('statements'),
    branches: sum('branches'),
    functions: sum('functions'),
    lines: sum('lines'),
  };
}
