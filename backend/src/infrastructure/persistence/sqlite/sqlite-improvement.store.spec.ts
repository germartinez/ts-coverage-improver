import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  Percentage,
} from '../../../domain/coverage/coverage.js';
import {
  Candidate,
  CandidateFile,
  DEFAULT_CANDIDATE_LIMITS,
} from '../../../domain/improvement/candidate.js';
import { Improvement } from '../../../domain/improvement/improvement.js';
import { ImprovementTarget } from '../../../domain/improvement/improvement-target.js';
import { PullRequest } from '../../../domain/improvement/pull-request.js';
import { Job } from '../../../domain/job/job.js';
import { JobAlreadyActiveError } from '../../../domain/job/job.errors.js';
import { CommitSha } from '../../../domain/repository/commit-sha.js';
import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { openSqlite, runMigrations, type SqliteHandle } from './database.js';
import { SqliteImprovementStore } from './sqlite-improvement.store.js';
import { SqliteJobStore } from './sqlite-job.store.js';
import { SqliteRepositoryStore } from './sqlite-repository.store.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));
const SHA = CommitSha.parse('b'.repeat(40));

describe('SqliteImprovementStore', () => {
  let sqlite: SqliteHandle;
  let store: SqliteImprovementStore;
  let jobs: SqliteJobStore;
  let repositories: SqliteRepositoryStore;
  let repository: Repository;

  beforeEach(async () => {
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    store = new SqliteImprovementStore(sqlite);
    jobs = new SqliteJobStore(sqlite);
    repositories = new SqliteRepositoryStore(sqlite);
    repository = Repository.register(crypto.randomUUID(), RepositoryName.parse('owner/a'), at(0));
    await repositories.add(repository);
  });

  afterEach(() => sqlite.close());

  const requested = async (path: string, second: number) => {
    const job = Job.queue(crypto.randomUUID(), repository.id, 'improve', at(second), path);
    const improvement = Improvement.request(
      job.id,
      repository.id,
      ImprovementTarget.parse(path),
      at(second),
    );
    await store.addWithJob(improvement, job);
    return improvement;
  };

  it('saves the improvement and its running job together, or neither once the job stopped running', async () => {
    const improvement = await requested('src/a.ts', 1);
    const job = (await jobs.claimNext(at(2))) as Job;
    expect(job.id).toBe(improvement.id);
    improvement.recordUnmeasuredBaseline(CommitSha.parse('c'.repeat(40)), false);
    job.complete(null, at(3));

    expect(await store.saveWithRunningJob(improvement, job)).toBe(true);
    expect((await jobs.findById(job.id))?.status).toBe('completed');
    expect((await store.findById(improvement.id))?.baseline?.testRunner).toBe(false);

    const stale = (await store.findById(improvement.id)) as Improvement;
    stale.recordUnmeasuredBaseline(CommitSha.parse('d'.repeat(40)), true);
    expect(await store.saveWithRunningJob(stale, job)).toBe(false);
    expect((await store.findById(improvement.id))?.baseline?.commitSha.value).toBe('c'.repeat(40));
  });

  it('stores the improvement together with its queued job', async () => {
    const improvement = await requested('src/a.ts', 1);

    const job = await jobs.findById(improvement.id);

    expect([job?.type, job?.target, job?.status]).toEqual(['improve', 'src/a.ts', 'queued']);
  });

  it('keeps no job when the improvement cannot be stored', async () => {
    const job = Job.queue(crypto.randomUUID(), repository.id, 'improve', at(1), 'src/a.ts');
    const orphan = Improvement.request(
      'missing-job',
      repository.id,
      ImprovementTarget.parse('src/a.ts'),
      at(1),
    );

    await expect(store.addWithJob(orphan, job)).rejects.toThrow();

    expect(await jobs.findById(job.id)).toBeUndefined();
  });

  it('refuses a second active improvement for the same file and keeps only the first', async () => {
    const first = await requested('src/a.ts', 1);

    const rejected = requested('src/a.ts', 2);

    await expect(rejected).rejects.toBeInstanceOf(JobAlreadyActiveError);
    await expect(rejected).rejects.toMatchObject({ details: { existingId: first.id } });
    const stored = await store.findByRepository(repository.id, undefined, 10);
    expect(stored.map((item) => item.id)).toEqual([first.id]);
  });

  it('round-trips an improvement and its baseline counts', async () => {
    const improvement = await requested('src/a.ts', 1);
    const counts = (covered: number, total: number) => ({
      statements: CoverageCount.of(covered, total),
      branches: CoverageCount.of(covered, total),
      functions: CoverageCount.of(covered, total),
      lines: CoverageCount.of(covered, total),
    });
    improvement.recordBaseline(
      CoverageReport.create(
        repository.id,
        SHA,
        [FileCoverage.of('src/a.ts', counts(70, 100))],
        at(2),
        'env',
        { total: 9, failed: 0, failedSuites: 0 },
      ),
    );
    const test = "test('a', () => expect(1).toBe(1));\n";
    improvement.recordCandidate(
      Candidate.of([CandidateFile.created('src/a.test.ts', test)], DEFAULT_CANDIDATE_LIMITS),
    );
    await store.save(improvement);

    const loaded = await store.findById(improvement.id);

    expect(loaded?.candidate?.files.map((file) => [file.path, file.content])).toEqual([
      ['src/a.test.ts', test],
    ]);
    expect(loaded?.target.path).toBe('src/a.ts');
    expect(loaded?.baseline?.commitSha.equals(SHA)).toBe(true);
    expect([
      loaded?.baseline?.target?.lines.covered,
      loaded?.baseline?.target?.lines.total,
    ]).toEqual([70, 100]);
    expect(loaded?.baseline?.tests).toEqual({ total: 9, failed: 0, failedSuites: 0 });
    expect(loaded?.baseline?.files.map((file) => [file.path, file.metrics.lines.covered])).toEqual([
      ['src/a.ts', 70],
    ]);
  });

  it('round-trips the validation counts and the pull request', async () => {
    const improvement = await requested('src/a.ts', 1);
    const metrics = (covered: number) => ({
      statements: CoverageCount.of(covered, 100),
      branches: CoverageCount.of(covered, 100),
      functions: CoverageCount.of(covered, 100),
      lines: CoverageCount.of(covered, 100),
    });
    improvement.recordBaseline(
      CoverageReport.create(
        repository.id,
        SHA,
        [FileCoverage.of('src/a.ts', metrics(70))],
        at(2),
        'env',
        { total: 9, failed: 0, failedSuites: 0 },
      ),
    );
    const test = "test('a', () => expect(1).toBe(1));\n";
    improvement.recordCandidate(
      Candidate.of([CandidateFile.created('src/a.test.ts', test)], DEFAULT_CANDIDATE_LIMITS),
    );
    improvement.accept(
      {
        files: [FileCoverage.of('src/a.ts', metrics(85))],
        tests: { total: 12, failed: 0, failedSuites: 0 },
        testFiles: [{ path: 'src/a.test.ts', tests: 3, failed: 0, suiteFailed: false }],
      },
      { coverageThreshold: Percentage.of(80), minGain: Percentage.of(5) },
    );
    improvement.recordPullRequest(
      PullRequest.of(
        3,
        'https://github.com/owner/a/pull/3',
        'ts-coverage-improver/a',
        'test: improve coverage of the file',
      ),
    );
    await store.save(improvement);

    const loaded = await store.findById(improvement.id);

    const validation = loaded?.validation;
    expect([validation?.target?.lines.covered, validation?.target?.lines.total]).toEqual([85, 100]);
    expect(validation?.totals.branches.covered).toBe(85);
    expect(validation?.tests).toEqual({ total: 12, failed: 0, failedSuites: 0 });
    expect(loaded?.pullRequest?.equals(improvement.pullRequest as PullRequest)).toBe(true);
    expect(loaded?.pullRequest?.number).toBe(3);
    expect(loaded?.pullRequest?.title).toBe('test: improve coverage of the file');

    sqlite.connection.prepare('update improvements set pull_request = ? where job_id = ?').run(
      JSON.stringify({
        number: 3,
        url: 'https://github.com/owner/a/pull/3',
        branch: 'ts-coverage-improver/a',
      }),
      improvement.id,
    );
    const older = await store.findById(improvement.id);
    expect(older?.pullRequest?.title).toBe(`test: improve coverage of ${improvement.target.path}`);
  });

  it('keeps a baseline measured without a test runner', async () => {
    const improvement = await requested('src/a.ts', 1);
    improvement.recordUnmeasuredBaseline(SHA, false);
    await store.save(improvement);

    expect((await store.findById(improvement.id))?.baseline?.testRunner).toBe(false);
  });

  it('lists the newest improvements of a repository, optionally for one file', async () => {
    await requested('src/a.ts', 1);
    await requested('src/b.ts', 2);

    const all = await store.findByRepository(repository.id, undefined, 10);
    const forA = await store.findByRepository(repository.id, 'src/a.ts', 10);

    expect(all.map((item) => item.target.path)).toEqual(['src/b.ts', 'src/a.ts']);
    expect(forA.map((item) => item.target.path)).toEqual(['src/a.ts']);
  });

  it('is removed with its repository', async () => {
    const improvement = await requested('src/a.ts', 1);

    await repositories.remove(repository.id);

    expect(await store.findById(improvement.id)).toBeUndefined();
  });
});
