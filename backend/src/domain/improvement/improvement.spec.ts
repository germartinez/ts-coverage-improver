import { CoverageCount, CoverageReport, FileCoverage } from '../coverage/coverage.js';
import { CommitSha } from '../repository/commit-sha.js';
import { Candidate, CandidateFile, DEFAULT_CANDIDATE_LIMITS } from './candidate.js';
import { BaselineFailedError, InvalidImprovementTargetError } from './improvement.errors.js';
import { Improvement } from './improvement.js';
import { ImprovementTarget } from './improvement-target.js';

const SHA = CommitSha.parse('a'.repeat(40));
const file = (path: string, covered: number, total: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(covered, total),
    branches: CoverageCount.of(covered, total),
    functions: CoverageCount.of(covered, total),
    lines: CoverageCount.of(covered, total),
  });
const report = (tests: { total: number; failed: number; failedSuites: number }) =>
  CoverageReport.create(
    'repo',
    SHA,
    [file('src/a.ts', 7, 10), file('src/b.ts', 3, 10)],
    new Date(),
    'env',
    tests,
  );

describe('ImprovementTarget', () => {
  it('accepts a TypeScript source file', () => {
    expect(ImprovementTarget.parse('src/services/wallet.ts').path).toBe('src/services/wallet.ts');
  });

  it.each([
    '',
    '/etc/passwd.ts',
    '../outside.ts',
    'src/../x.ts',
    'src//a.ts',
    './src/a.ts',
    'src\\a.ts',
    'src/a.ts\n',
  ])('rejects the unsafe path %j', (path) => {
    expect(() => ImprovementTarget.parse(path)).toThrow(/relative path/);
  });

  it.each(['src/a.test.ts', 'src/a.spec.ts', 'types/a.d.ts', 'README.md', 'src/a.js'])(
    'rejects %s, which is not a source file to improve',
    (path) => {
      expect(() => ImprovementTarget.parse(path)).toThrow(InvalidImprovementTargetError);
    },
  );
});

describe('Improvement', () => {
  const target = ImprovementTarget.parse('src/a.ts');

  it('records the target file and repository totals of a passing baseline', () => {
    const improvement = Improvement.request('job-1', 'repo', target, new Date());

    improvement.recordBaseline(report({ total: 4, failed: 0, failedSuites: 0 }));

    const baseline = improvement.baseline;
    expect(baseline?.commitSha.equals(SHA)).toBe(true);
    expect([baseline?.target?.lines.covered, baseline?.target?.lines.total]).toEqual([7, 10]);
    expect([baseline?.totals.lines.covered, baseline?.totals.lines.total]).toEqual([10, 20]);
    expect(baseline?.files.map((file) => file.path)).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('records no target coverage when the tool did not measure the file', () => {
    const improvement = Improvement.request(
      'job-1',
      'repo',
      ImprovementTarget.parse('src/c.ts'),
      new Date(),
    );

    improvement.recordBaseline(report({ total: 4, failed: 0, failedSuites: 0 }));

    expect(improvement.baseline?.target).toBeNull();
  });

  it('records a broken baseline instead of refusing it, so the AI can still add tests', () => {
    const improvement = Improvement.request('job-1', 'repo', target, new Date());

    improvement.recordBaseline(report({ total: 4, failed: 1, failedSuites: 2 }));

    expect(improvement.baseline?.tests).toEqual({ total: 4, failed: 1, failedSuites: 2 });
    expect(improvement.baseline?.testRunner).toBe(true);
  });

  it('records a baseline without measurements as 0%, noting whether a runner exists', () => {
    const improvement = Improvement.request('job-1', 'repo', target, new Date());

    improvement.recordUnmeasuredBaseline(SHA, false);

    expect(improvement.baseline).toMatchObject({
      target: null,
      tests: { total: 0, failed: 0, failedSuites: 0 },
      testRunner: false,
    });
    expect(improvement.baseline?.totals.lines.total).toBe(0);
  });

  it('accepts a candidate only after the baseline is recorded', () => {
    const improvement = Improvement.request('job-1', 'repo', target, new Date());
    const candidate = Candidate.of(
      [CandidateFile.created('src/a.test.ts', "test('a', () => expect(1).toBe(1));")],
      DEFAULT_CANDIDATE_LIMITS,
    );

    expect(() => improvement.recordCandidate(candidate)).toThrow(BaselineFailedError);
    improvement.recordBaseline(report({ total: 4, failed: 0, failedSuites: 0 }));
    improvement.recordCandidate(candidate);

    expect(improvement.candidate).toBe(candidate);
  });
});
