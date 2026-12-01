import { CommitSha } from '../repository/commit-sha.js';
import {
  InvalidCoverageCountError,
  InvalidCoveragePathError,
  InvalidLineRangesError,
  InvalidPercentageError,
} from './coverage.errors.js';
import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  MAX_UNCOVERED_RANGES,
  Percentage,
} from './coverage.js';

const SHA = CommitSha.parse('b'.repeat(40));

const covered = (path: string, lines: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(Math.round(lines * 10), 1000),
    branches: CoverageCount.of(Math.round(lines * 10), 1000),
    functions: CoverageCount.of(Math.round(lines * 10), 1000),
    lines: CoverageCount.of(Math.round(lines * 10), 1000),
  });

describe('Percentage', () => {
  it.each([-1, 100.01, Number.NaN, Number.POSITIVE_INFINITY])('rejects %s', (value) => {
    expect(() => Percentage.of(value)).toThrow(InvalidPercentageError);
  });

});

describe('CoverageCount', () => {
  it('counts nothing to cover as fully covered', () => {
    expect(CoverageCount.of(0, 0).percentage.value).toBe(100);
    expect(CoverageCount.of(0, 0).isBelow(Percentage.of(100))).toBe(false);
  });

  it('compares the exact ratio with a threshold, not the rounded percentage', () => {
    const almost = CoverageCount.of(79_996, 100_000);

    expect(almost.percentage.value).toBe(80);
    expect(almost.isBelow(Percentage.of(80))).toBe(true);
    expect(CoverageCount.of(80, 100).isBelow(Percentage.of(80))).toBe(false);
    expect(CoverageCount.of(7_999, 10_000).isBelow(Percentage.of(80))).toBe(true);
  });

  it('compares with fractional and boundary thresholds', () => {
    expect(CoverageCount.of(804, 1000).isBelow(Percentage.of(80.5))).toBe(true);
    expect(CoverageCount.of(805, 1000).isBelow(Percentage.of(80.5))).toBe(false);
    expect(CoverageCount.of(0, 10).isBelow(Percentage.of(0))).toBe(false);
    expect(CoverageCount.of(999_999_999, 1_000_000_000).isBelow(Percentage.of(100))).toBe(true);
  });

  it.each([
    [-1, 10],
    [11, 10],
    [1.5, 10],
    [Number.NaN, 10],
    [1, 2_000_000_000],
  ])('rejects %s of %s', (covered, total) => {
    expect(() => CoverageCount.of(covered, total)).toThrow(InvalidCoverageCountError);
  });

});

describe('FileCoverage', () => {
  it.each(['', '/etc/passwd', '../outside.ts', 'src/../../x.ts'])('rejects the path %j', (path) => {
    expect(() => covered(path, 0)).toThrow(InvalidCoveragePathError);
  });

  const withRanges = (ranges: { start: number; end: number }[] | null) =>
    FileCoverage.of('src/a.ts', covered('src/a.ts', 50).metrics, ranges);

  it('keeps ascending uncovered line ranges, or null when the run did not report them', () => {
    expect(withRanges(null).uncoveredLines).toBeNull();
    expect(withRanges([]).uncoveredLines).toEqual([]);
    expect(
      withRanges([
        { start: 3, end: 4 },
        { start: 6, end: 6 },
      ]).uncoveredLines,
    ).toEqual([
      { start: 3, end: 4 },
      { start: 6, end: 6 },
    ]);
  });

  it.each([
    [[{ start: 0, end: 1 }]],
    [[{ start: 5, end: 4 }]],
    [[{ start: 1.5, end: 2 }]],
    [
      [
        { start: 5, end: 6 },
        { start: 1, end: 2 },
      ],
    ],
    [
      [
        { start: 1, end: 5 },
        { start: 5, end: 6 },
      ],
    ],
  ])('rejects the uncovered ranges %j', (ranges) => {
    expect(() => withRanges(ranges)).toThrow(InvalidLineRangesError);
  });

  it('caps the number of uncovered ranges', () => {
    const many = Array.from({ length: MAX_UNCOVERED_RANGES + 1 }, (_, index) => ({
      start: index * 2 + 1,
      end: index * 2 + 1,
    }));
    expect(() => withRanges(many)).toThrow(InvalidLineRangesError);
  });
});

describe('CoverageReport', () => {
  it('sorts files by path and keeps one entry per path', () => {
    const report = CoverageReport.create(
      'repo',
      SHA,
      [covered('src/b.ts', 10), covered('src/a.ts', 20), covered('src/b.ts', 30)],
      new Date(),
      'env-1',
      { total: 1, failed: 0, failedSuites: 0 },
    );

    expect(report.files.map((file) => file.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(report.fileAt('src/b.ts')?.metrics.lines.percentage.value).toBe(30);
    expect(report.fileAt('src/missing.ts')).toBeUndefined();
  });
});

describe('CoverageReport totals and test results', () => {
  const sha = CommitSha.parse('c'.repeat(40));
  const file = (path: string, covered: number, total: number) =>
    FileCoverage.of(path, {
      statements: CoverageCount.of(covered, total),
      branches: CoverageCount.of(covered, total),
      functions: CoverageCount.of(covered, total),
      lines: CoverageCount.of(covered, total),
    });

  it('sums raw counts across files instead of averaging percentages', () => {
    const report = CoverageReport.create(
      'repo',
      sha,
      [file('a.ts', 1, 1), file('b.ts', 0, 99)],
      new Date(),
      'env',
      { total: 1, failed: 0, failedSuites: 0 },
    );

    const totals = report.totals();
    expect([totals.lines.covered, totals.lines.total, totals.lines.percentage.value]).toEqual([
      1, 100, 1,
    ]);
  });

  it.each([
    [{ total: 5, failed: 0, failedSuites: 0 }, true],
    [{ total: 5, failed: 1, failedSuites: 0 }, false],
    [{ total: 5, failed: 0, failedSuites: 1 }, false],
    [{ total: 0, failed: 0, failedSuites: 0 }, false],
  ])('treats %o as passed: %s', (tests, passed) => {
    expect(CoverageReport.create('repo', sha, [], new Date(), 'env', tests).passed).toBe(passed);
  });
});
