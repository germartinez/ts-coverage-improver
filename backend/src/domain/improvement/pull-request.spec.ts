import { CoverageCount, CoverageReport, FileCoverage, Percentage } from '../coverage/coverage.js';
import { CommitSha } from '../repository/commit-sha.js';
import { Candidate, CandidateFile, DEFAULT_CANDIDATE_LIMITS } from './candidate.js';
import { ImprovementTransitionError, InvalidPullRequestError } from './improvement.errors.js';
import { Improvement } from './improvement.js';
import { ImprovementTarget } from './improvement-target.js';
import { PullRequest } from './pull-request.js';

const URL = 'https://github.com/acme/lib/pull/12';
const BRANCH = 'ts-coverage-improver/job-1';
const TITLE = 'test: improve coverage of src/a.ts';

describe('PullRequest', () => {
  it.each(['', '   ', 'x'.repeat(257)])('refuses the title %j', (title) => {
    expect(() => PullRequest.of(12, URL, BRANCH, title)).toThrow(InvalidPullRequestError);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects the number %s', (number) => {
    expect(() => PullRequest.of(number, URL, BRANCH, TITLE)).toThrow(InvalidPullRequestError);
  });

  it.each([
    'http://github.com/acme/lib/pull/12',
    'https://github.com.evil.test/acme/lib/pull/12',
    'https://github.com/acme/lib/pull/13',
    'https://github.com/acme/lib/issues/12',
    'https://github.com/acme/lib/pull/12/files',
    'https://github.com/-acme/lib/pull/12',
    'https://github.com/acme/../pull/12',
    'javascript:alert(1)//https://github.com/acme/lib/pull/12',
  ])('rejects the URL %s', (url) => {
    expect(() => PullRequest.of(12, url, BRANCH, TITLE)).toThrow(InvalidPullRequestError);
  });

  it.each(['', '-x', 'a..b', 'a//b', 'a/', '.hidden', 'a/.b', 'x.lock', 'a b', 'a.', 'a~1'])(
    'rejects the branch %j',
    (branch) => {
      expect(() => PullRequest.of(12, URL, branch, TITLE)).toThrow(InvalidPullRequestError);
    },
  );
});

describe('Improvement.recordPullRequest', () => {
  const SHA = CommitSha.parse('a'.repeat(40));
  const file = (path: string, covered: number) =>
    FileCoverage.of(path, {
      statements: CoverageCount.of(covered, 10),
      branches: CoverageCount.of(covered, 10),
      functions: CoverageCount.of(covered, 10),
      lines: CoverageCount.of(covered, 10),
    });
  const passing = (total: number) => ({ total, failed: 0, failedSuites: 0 });
  const candidate = () =>
    Candidate.of(
      [CandidateFile.created('src/a.test.ts', "test('a', () => expect(1).toBe(1));")],
      DEFAULT_CANDIDATE_LIMITS,
    );
  const report = () =>
    CoverageReport.create('repo', SHA, [file('src/a.ts', 4)], new Date(), 'env', passing(5));

  function validated(): Improvement {
    const improvement = Improvement.request(
      'job-1',
      'repo',
      ImprovementTarget.parse('src/a.ts'),
      new Date(),
    );
    improvement.recordBaseline(report());
    improvement.recordCandidate(candidate());
    improvement.accept(
      {
        files: [file('src/a.ts', 7)],
        tests: passing(8),
        testFiles: [{ path: 'src/a.test.ts', tests: 3, failed: 0, suiteFailed: false }],
      },
      { coverageThreshold: Percentage.of(80), minGain: Percentage.of(5) },
    );
    return improvement;
  }

  it('records the pull request of accepted tests, and the same one again', () => {
    const improvement = validated();
    const pullRequest = PullRequest.of(12, URL, BRANCH, TITLE);

    improvement.recordPullRequest(pullRequest);
    improvement.recordPullRequest(PullRequest.of(12, URL, BRANCH, TITLE));

    expect(improvement.pullRequest).toBe(pullRequest);
  });

  it('needs accepted tests first', () => {
    const improvement = Improvement.request(
      'job-1',
      'repo',
      ImprovementTarget.parse('src/a.ts'),
      new Date(),
    );
    improvement.recordBaseline(report());
    improvement.recordCandidate(candidate());

    expect(() => improvement.recordPullRequest(PullRequest.of(12, URL, BRANCH, TITLE))).toThrow(
      ImprovementTransitionError,
    );
  });

  it('refuses a second pull request and any change once one is opened', () => {
    const improvement = validated();
    improvement.recordPullRequest(PullRequest.of(12, URL, BRANCH, TITLE));

    expect(() =>
      improvement.recordPullRequest(
        PullRequest.of(13, 'https://github.com/acme/lib/pull/13', BRANCH, TITLE),
      ),
    ).toThrow('already has pull request #12');
    expect(() => improvement.recordBaseline(report())).toThrow(ImprovementTransitionError);
    expect(() => improvement.recordCandidate(candidate())).toThrow(ImprovementTransitionError);
    expect(() =>
      improvement.accept(
        { files: [file('src/a.ts', 8)], tests: passing(9), testFiles: [] },
        { coverageThreshold: Percentage.of(80), minGain: Percentage.of(5) },
      ),
    ).toThrow(ImprovementTransitionError);
  });
});
