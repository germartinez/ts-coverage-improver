import { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  Percentage,
} from '../../domain/coverage/coverage.js';
import {
  CoverageNotProducedError,
  DependencyInstallFailedError,
  TestsNotRunError,
  NotSyncedError,
} from '../../domain/coverage/coverage.errors.js';
import { Job } from '../../domain/job/job.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { CoverageRunner, ScanSandbox } from '../coverage/coverage-runner.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestVariableStore } from '../repository/test-variable.store.js';
import type { JobStore } from './job.store.js';
import { CoverageMeasurement } from '../coverage/coverage-measurement.js';
import { RunScanUseCase } from './run-scan.js';

const SHA = CommitSha.parse('c'.repeat(40));
const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('acme/lib'),
  new Date(),
);

function completedSync(): Job {
  return Job.restore({
    id: 'sync-1',
    repositoryId: repository.id,
    type: 'sync',
    target: null,
    status: 'completed',
    stage: null,
    attempts: 1,
    result: { commitSha: SHA, fileCount: 3, byteCount: 30 },
    failure: null,
    createdAt: new Date('2000-01-01T00:00:00Z'),
    startedAt: null,
    finishedAt: null,
  });
}

const measuredFile = (path: string, lines: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(180, 200),
    branches: CoverageCount.of(160, 200),
    functions: CoverageCount.of(200, 200),
    lines: CoverageCount.of(Math.round(lines * 10), 1000),
  });

function setup(
  options: {
    synced?: Job;
    existing?: CoverageReport;
    installFails?: boolean;
    measured?: FileCoverage[];
    testCount?: number;
    fingerprint?: string;
  } = {},
) {
  const job = Job.queue(crypto.randomUUID(), repository.id, 'scan', new Date());
  job.start(new Date());
  const saved: string[] = [];
  const jobs = {
    saveRunning: vi.fn<JobStore['saveRunning']>((j) => {
      saved.push(`${j.status}${j.stage ? `:${j.stage}` : ''}`);
      return Promise.resolve(true);
    }),
    findLatest: vi.fn<JobStore['findLatest']>().mockResolvedValue(options.synced),
  } as unknown as JobStore;
  const reports = {
    save: vi.fn<CoverageReportStore['save']>().mockResolvedValue(undefined),
    findByCommit: vi.fn<CoverageReportStore['findByCommit']>().mockResolvedValue(options.existing),
  };
  const sandbox = {
    install: vi.fn<ScanSandbox['install']>(() =>
      options.installFails
        ? Promise.reject(new DependencyInstallFailedError('exit code 1'))
        : Promise.resolve({ lockfile: null }),
    ),
    test: vi.fn<ScanSandbox['test']>().mockResolvedValue({
      testCount: options.testCount ?? 3,
      failedTests: 0,
      failedSuites: options.testCount === 0 ? 2 : 0,
      files: options.measured ?? [
        measuredFile('src/a.ts', 92.5),
        measuredFile('src/b.ts', 0),
        measuredFile('src/a.test.ts', 100),
      ],
      testFiles: [],
    }),
    close: vi.fn<ScanSandbox['close']>().mockResolvedValue(undefined),
  };
  const runner = {
    fingerprint: 'fake-runner',
    removeLeftovers: vi.fn<CoverageRunner['removeLeftovers']>().mockResolvedValue(0),
    open: vi.fn<CoverageRunner['open']>().mockResolvedValue(sandbox),
    release: vi.fn<CoverageRunner['release']>().mockResolvedValue(undefined),
  };
  const repositories = {
    findById: vi.fn<RepositoryStore['findById']>().mockResolvedValue(repository),
  } as unknown as RepositoryStore;
  const environment = vi.fn<TestVariableStore['environment']>().mockResolvedValue({
    values: { API_KEY: 'test-key' },
    fingerprint: options.fingerprint ?? 'env-1',
  });
  const variables = { environment } as unknown as TestVariableStore;
  const useCase = new RunScanUseCase(
    repositories,
    jobs,
    new CoverageMeasurement(reports, runner, new CoveragePolicy(Percentage.of(80))),
    variables,
  );
  return { job, saved, reports, runner, sandbox, environment, useCase };
}

describe('RunScanUseCase', () => {
  it('measures the synced copy and stores the measured source files', async () => {
    const { job, saved, reports, runner, sandbox, useCase } = setup({ synced: completedSync() });

    await useCase.execute(job, new AbortController().signal);

    expect(runner.open).toHaveBeenCalledWith(
      job.id,
      'sync-1',
      expect.any(AbortSignal),
      [],
      undefined,
    );
    expect(sandbox.install).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(sandbox.test).toHaveBeenCalledWith({ API_KEY: 'test-key' }, expect.any(AbortSignal));
    expect(saved).toEqual(['running:installing', 'running:testing', 'completed']);
    const report = reports.save.mock.calls[0]?.[0];
    expect(report?.commitSha.equals(SHA)).toBe(true);
    expect(report?.files.map((file) => [file.path, file.metrics.lines.percentage.value])).toEqual([
      ['src/a.ts', 92.5],
      ['src/b.ts', 0],
    ]);
    expect(sandbox.close).toHaveBeenCalledOnce();
  });

  it('skips the sandbox when the commit was already scanned', async () => {
    const existing = CoverageReport.create(
      repository.id,
      SHA,
      [],
      new Date(),
      'fake-runner|env-1',
      {
        total: 1,
        failed: 0,
        failedSuites: 0,
      },
    );
    const { job, saved, runner, useCase } = setup({
      synced: completedSync(),
      existing,
    });

    await useCase.execute(job, new AbortController().signal);

    expect(saved).toEqual(['completed']);
    expect(runner.open).not.toHaveBeenCalled();
  });

  it('scans the commit again when its test variables changed', async () => {
    const existing = CoverageReport.create(
      repository.id,
      SHA,
      [],
      new Date(),
      'fake-runner|env-1',
      {
        total: 1,
        failed: 0,
        failedSuites: 0,
      },
    );
    const { job, reports, sandbox, useCase } = setup({
      synced: completedSync(),
      existing,
      fingerprint: 'env-2',
    });

    await useCase.execute(job, new AbortController().signal);

    expect(sandbox.test).toHaveBeenCalledOnce();
    expect(reports.save.mock.calls[0]?.[0].environmentFingerprint).toBe('fake-runner|env-2');
  });

  it.each([
    ['a test failed', { total: 3, failed: 1, failedSuites: 0 }],
    ['a test file failed to load', { total: 3, failed: 0, failedSuites: 1 }],
  ])('scans the commit again when its stored report did not pass (%s)', async (_, tests) => {
    const existing = CoverageReport.create(
      repository.id,
      SHA,
      [],
      new Date(),
      'fake-runner|env-1',
      tests,
    );
    const { job, saved, reports, sandbox, useCase } = setup({
      synced: completedSync(),
      existing,
    });

    await useCase.execute(job, new AbortController().signal);

    expect(sandbox.test).toHaveBeenCalledOnce();
    expect(saved).toEqual(['running:installing', 'running:testing', 'completed']);
    expect(reports.save.mock.calls[0]?.[0].passed).toBe(true);
  });

  it('fails instead of storing a report when the tests measured nothing', async () => {
    const { job, reports, useCase } = setup({ synced: completedSync(), measured: [] });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      CoverageNotProducedError,
    );

    expect(job.failure?.code).toBe('COVERAGE_NOT_PRODUCED');
    expect(job.failure?.message).toContain('measured no files');
    expect(reports.save).not.toHaveBeenCalled();
  });

  it('fails with a message of its own, not test output, when no test ran', async () => {
    const { job, reports, useCase } = setup({ synced: completedSync(), testCount: 0 });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      TestsNotRunError,
    );

    expect(job.failure).toEqual({
      code: 'TESTS_NOT_RUN',
      message: 'No tests ran: 2 test files failed to load',
    });
    const report = reports.save.mock.calls[0]?.[0];
    expect(report?.testsRan).toBe(false);
    expect(report?.passed).toBe(false);
  });

  it('records a run with no tests even when nothing was measured', async () => {
    const { job, reports, useCase } = setup({
      synced: completedSync(),
      testCount: 0,
      measured: [],
    });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      TestsNotRunError,
    );

    expect(reports.save.mock.calls[0]?.[0].files).toEqual([]);
  });

  it('fails when the tests measured only non-source files', async () => {
    const { job, useCase } = setup({
      synced: completedSync(),
      measured: [measuredFile('src/a.test.ts', 100)],
    });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      CoverageNotProducedError,
    );
  });

  it('fails when the repository was never synced', async () => {
    const { job, useCase } = setup();

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      NotSyncedError,
    );

    expect(job.status).toBe('failed');
    expect(job.failure?.code).toBe('NOT_SYNCED');
  });

  it('fails the job and closes its sandbox when the install fails', async () => {
    const { job, saved, reports, sandbox, useCase } = setup({
      synced: completedSync(),
      installFails: true,
    });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      DependencyInstallFailedError,
    );

    expect(saved.at(-1)).toBe('failed:installing');
    expect(job.failure?.code).toBe('INSTALL_FAILED');
    expect(reports.save).not.toHaveBeenCalled();
    expect(sandbox.close).toHaveBeenCalledOnce();
  });
});
