import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  Percentage,
  type TestTotals,
} from '../coverage/coverage.js';
import { CommitSha } from '../repository/commit-sha.js';
import { Candidate, CandidateFile, DEFAULT_CANDIDATE_LIMITS } from './candidate.js';
import {
  ImprovementTransitionError,
  NewTestsFailingError,
  NewTestsNotRunError,
  NoCoverageGainError,
  RegressionError,
  RepairableRejectionError,
  ValidationFailedError,
} from './improvement.errors.js';
import { Improvement, type ImprovementBaseline } from './improvement.js';
import { ImprovementTarget } from './improvement-target.js';
import {
  type AcceptancePolicy,
  assessValidation,
  type TestFileOutcome,
  type ValidationRun,
} from './validation.js';

const SHA = CommitSha.parse('a'.repeat(40));
const POLICY: AcceptancePolicy = {
  coverageThreshold: Percentage.of(80),
  minGain: Percentage.of(5),
};
const metrics = (covered: number, total: number) => ({
  statements: CoverageCount.of(covered, total),
  branches: CoverageCount.of(covered, total),
  functions: CoverageCount.of(covered, total),
  lines: CoverageCount.of(covered, total),
});
const file = (path: string, covered: number, total: number) =>
  FileCoverage.of(path, metrics(covered, total));
const passing = (total: number): TestTotals => ({ total, failed: 0, failedSuites: 0 });
const ran = (path: string, tests = 3, failed = 0, suiteFailed = false): TestFileOutcome => ({
  path,
  tests,
  failed,
  suiteFailed,
});
const run = (
  files: readonly FileCoverage[],
  tests: TestTotals = passing(8),
  testFiles: readonly TestFileOutcome[] = [ran('src/a.test.ts')],
): ValidationRun => ({ files, tests, testFiles });
const candidate = () =>
  Candidate.of(
    [CandidateFile.created('src/a.test.ts', "test('a', () => expect(1).toBe(1));")],
    DEFAULT_CANDIDATE_LIMITS,
  );

function requested(): Improvement {
  const improvement = Improvement.request(
    'job-1',
    'repo',
    ImprovementTarget.parse('src/a.ts'),
    new Date(),
  );
  improvement.recordBaseline(
    CoverageReport.create(
      'repo',
      SHA,
      [file('src/a.ts', 4, 10), file('src/b.ts', 6, 10)],
      new Date(),
      'env',
      passing(5),
    ),
  );
  return improvement;
}

function withCandidate(): Improvement {
  const improvement = requested();
  improvement.recordCandidate(candidate());
  return improvement;
}

describe('Improvement.accept', () => {
  it('records the measured counts when the target gains enough and nothing is lost', () => {
    const improvement = withCandidate();

    improvement.accept(
      run([file('src/a.ts', 7, 10), file('src/b.ts', 6, 10), file('src/a.test.ts', 30, 30)]),
      POLICY,
    );

    const validation = improvement.validation;
    expect([validation?.target?.lines.covered, validation?.target?.lines.total]).toEqual([7, 10]);
    expect([validation?.totals.lines.covered, validation?.totals.lines.total]).toEqual([13, 20]);
    expect(validation?.tests).toEqual(passing(8));
  });

  it.each([
    [
      'no test ran at all',
      run([file('src/a.ts', 7, 10)], passing(0)),
      ValidationFailedError,
      'no tests ran',
    ],
    [
      'a new test fails',
      run(
        [file('src/a.ts', 7, 10), file('src/b.ts', 6, 10)],
        { total: 8, failed: 1, failedSuites: 0 },
        [ran('src/a.test.ts', 3, 1)],
      ),
      NewTestsFailingError,
      '1 of 3 tests in src/a.test.ts failed',
    ],
    [
      'the new test file fails to load',
      run(
        [file('src/a.ts', 4, 10), file('src/b.ts', 6, 10)],
        { total: 5, failed: 0, failedSuites: 1 },
        [ran('src/a.test.ts', 0, 0, true)],
      ),
      NewTestsFailingError,
      'src/a.test.ts failed to load',
    ],
    [
      'no test ran because the runner never loaded the new file',
      run([file('src/a.ts', 4, 10)], passing(0), []),
      NewTestsNotRunError,
      'the test runner ran no test in src/a.test.ts',
    ],
    [
      'the runner never ran the new file',
      run([file('src/a.ts', 7, 10), file('src/b.ts', 6, 10)], passing(8), []),
      NewTestsNotRunError,
      'the test runner ran no test in src/a.test.ts',
    ],
    [
      'an existing test breaks',
      run(
        [file('src/a.ts', 7, 10), file('src/b.ts', 6, 10)],
        { total: 8, failed: 1, failedSuites: 0 },
        [ran('src/a.test.ts'), ran('src/b.test.ts', 5, 1)],
      ),
      RegressionError,
      '1 of 8 tests failed and 0 test files failed to load in files the AI did not change; the baseline had 0 and 0',
    ],
    [
      'no test was added',
      run([file('src/a.ts', 7, 10), file('src/b.ts', 6, 10)], passing(5)),
      NewTestsNotRunError,
      '5 tests ran and the baseline had 5, so no new test ran',
    ],
    [
      'the target was not measured',
      run([file('src/b.ts', 6, 10)]),
      NoCoverageGainError,
      'the target file was not measured',
    ],
    [
      'the target has a different number of lines',
      run([file('src/a.ts', 7, 12), file('src/b.ts', 6, 10)]),
      ValidationFailedError,
      'the target file had 10 measurable lines and now has 12',
    ],
    [
      'the target gains no covered line',
      run([file('src/a.ts', 4, 10), file('src/b.ts', 7, 10)]),
      NoCoverageGainError,
      'line coverage of the target went from 40.00% (4 of 10) to 40.00% (4 of 10); it must gain at least 5 points or reach 80%',
    ],
    [
      'another file loses coverage',
      run([file('src/a.ts', 6, 10), file('src/b.ts', 3, 10)]),
      RegressionError,
      'statements coverage of the files the baseline measured fell from 50.00% (10 of 20) to 45.00% (9 of 20)',
    ],
  ])('rejects the tests when %s', (_case, validationRun, type, reason) => {
    const improvement = withCandidate();

    expect(() => improvement.accept(validationRun, POLICY)).toThrow(type);
    expect(() => improvement.accept(validationRun, POLICY)).toThrow(reason);
    expect(improvement.validation).toBeNull();
  });

  it('lets the AI repair rejected tests but not an unmeasurable run', () => {
    expect(new NoCoverageGainError('x')).toBeInstanceOf(RepairableRejectionError);
    expect(new RegressionError('x')).toBeInstanceOf(RepairableRejectionError);
    expect(new ValidationFailedError('x')).not.toBeInstanceOf(RepairableRejectionError);
  });

  it('needs a baseline and a candidate first', () => {
    const fresh = Improvement.request(
      'job-1',
      'repo',
      ImprovementTarget.parse('src/a.ts'),
      new Date(),
    );
    const validationRun = run([file('src/a.ts', 7, 10)]);

    expect(() => fresh.accept(validationRun, POLICY)).toThrow(ImprovementTransitionError);
    expect(() => requested().accept(validationRun, POLICY)).toThrow(ImprovementTransitionError);
  });

  it('forgets the validation when a new candidate or baseline is recorded', () => {
    const improvement = withCandidate();
    const validationRun = run([file('src/a.ts', 7, 10), file('src/b.ts', 6, 10)]);
    improvement.accept(validationRun, POLICY);

    improvement.recordCandidate(candidate());
    expect(improvement.validation).toBeNull();

    improvement.accept(validationRun, POLICY);
    improvement.recordBaseline(
      CoverageReport.create('repo', SHA, [file('src/a.ts', 4, 10)], new Date(), 'env', passing(5)),
    );
    expect(improvement.candidate).toBeNull();
    expect(improvement.validation).toBeNull();
  });
});

describe('assessValidation', () => {
  const baseline = (
    target: ReturnType<typeof metrics> | null,
    tests: TestTotals = passing(5),
  ): ImprovementBaseline => ({
    commitSha: SHA,
    target,
    totals: metrics(0, 0),
    tests,
    testRunner: true,
    files: [],
  });
  const assess = (
    before: ImprovementBaseline,
    measured: FileCoverage[],
    baselineFiles: FileCoverage[] = [],
    validationRun: Partial<ValidationRun> = {},
  ) =>
    assessValidation(
      'src/a.ts',
      before,
      ['src/a.test.ts'],
      { ...run(measured), ...validationRun },
      POLICY,
      baselineFiles,
    );

  it('compares raw counts: 4.99 points is not enough even though it rounds to 5', () => {
    const before = baseline(metrics(0, 10_000));

    expect(() => assess(before, [file('src/a.ts', 499, 10_000)])).toThrow(NoCoverageGainError);
    expect(assess(before, [file('src/a.ts', 500, 10_000)]).target?.lines.covered).toBe(500);
  });

  it('accepts a smaller gain that reaches the threshold', () => {
    const before = baseline(metrics(78, 100));

    expect(assess(before, [file('src/a.ts', 80, 100)]).target?.lines.covered).toBe(80);
    expect(() => assess(before, [file('src/a.ts', 79, 100)])).toThrow(NoCoverageGainError);
  });

  it('starts from 0% when the baseline had no runner or did not measure the target', () => {
    const before: ImprovementBaseline = {
      ...baseline(null, passing(0)),
      testRunner: false,
    };

    expect(assess(before, [file('src/a.ts', 1, 10)]).target?.lines.covered).toBe(1);
    expect(() => assess(before, [file('src/a.ts', 0, 10)])).toThrow(NoCoverageGainError);
  });

  it('tolerates failures the baseline already had, but not new ones', () => {
    const before = baseline(null, { total: 5, failed: 2, failedSuites: 1 });
    const broken = (failed: number, failedSuites: number) => ({
      tests: { total: 8, failed, failedSuites },
    });

    expect(assess(before, [file('src/a.ts', 9, 10)], [], broken(2, 1)).tests.failed).toBe(2);
    expect(() => assess(before, [file('src/a.ts', 9, 10)], [], broken(3, 1))).toThrow(
      RegressionError,
    );
    expect(() => assess(before, [file('src/a.ts', 9, 10)], [], broken(2, 2))).toThrow(
      'the baseline had 2 and 1',
    );
  });

  it('checks regressions only on the files the baseline measured', () => {
    const before = baseline(null);
    const measuredBefore = [file('src/b.ts', 90, 100)];

    expect(
      assess(before, [file('src/a.ts', 5, 10), file('src/b.ts', 90, 100)], measuredBefore).totals
        .lines.covered,
    ).toBe(95);
    expect(() => assess(before, [file('src/a.ts', 5, 10)], measuredBefore)).toThrow(
      'statements coverage of the files the baseline measured fell from 90.00% (90 of 100) to 0.00% (0 of 100)',
    );
    expect(() =>
      assess(before, [file('src/a.ts', 5, 10), file('src/b.ts', 89, 100)], measuredBefore),
    ).toThrow(RegressionError);
  });

  it('keeps a regenerated lockfile only with a package.json change', () => {
    const lockfile = { path: 'package-lock.json', content: '{}' };
    const withLockfile = (path = 'package-lock.json') =>
      assessValidation(
        'src/a.ts',
        baseline(null),
        ['src/a.test.ts'],
        { ...run([file('src/a.ts', 9, 10)]), lockfile: { ...lockfile, path } },
        POLICY,
        [],
        true,
      );

    expect(withLockfile().lockfile).toEqual(lockfile);
    for (const path of ['npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock']) {
      expect(withLockfile(path).lockfile?.path).toBe(path);
    }
    expect(() => withLockfile('src/evil.ts')).toThrow('is not a lockfile');
    expect(() =>
      assessValidation(
        'src/a.ts',
        baseline(null),
        ['src/a.test.ts'],
        { ...run([file('src/a.ts', 9, 10)]), lockfile },
        POLICY,
        [],
      ),
    ).toThrow('no package.json changed');
  });
});
