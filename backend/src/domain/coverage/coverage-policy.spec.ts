import { CoveragePolicy } from './coverage-policy.js';
import { CoverageCount, FileCoverage, Percentage } from './coverage.js';

const policy = new CoveragePolicy(Percentage.of(80));

const withLines = (path: string, lines: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(200, 200),
    branches: CoverageCount.of(200, 200),
    functions: CoverageCount.of(200, 200),
    lines: CoverageCount.of(Math.round(lines * 10), 1000),
  });

describe('CoveragePolicy', () => {
  it('flags files whose line coverage is below the threshold', () => {
    expect(policy.needsImprovement(withLines('src/a.ts', 79.9))).toBe(true);
    expect(policy.needsImprovement(withLines('src/a.ts', 80))).toBe(false);
  });

  it('flags a file just below the threshold even when its percentage rounds up to it', () => {
    const almost = FileCoverage.of('src/a.ts', {
      statements: CoverageCount.of(200, 200),
      branches: CoverageCount.of(200, 200),
      functions: CoverageCount.of(200, 200),
      lines: CoverageCount.of(79_996, 100_000),
    });

    expect(policy.needsImprovement(almost)).toBe(true);
  });

  it('flags untested files unless the threshold is 0 %', () => {
    expect(policy.untestedNeedsImprovement()).toBe(true);
    expect(new CoveragePolicy(Percentage.of(0)).untestedNeedsImprovement()).toBe(false);
  });

  it('keeps only the measured files that are coverable sources', () => {
    const files = policy.coverableFiles([
      withLines('src/a.ts', 90),
      withLines('src/b.ts', 0),
      withLines('src/a.test.ts', 100),
      withLines('src/types.d.ts', 100),
      withLines('vite.config.js', 100),
    ]);

    expect(files.map((file) => [file.path, file.metrics.lines.percentage.value])).toEqual([
      ['src/a.ts', 90],
      ['src/b.ts', 0],
    ]);
  });
});
